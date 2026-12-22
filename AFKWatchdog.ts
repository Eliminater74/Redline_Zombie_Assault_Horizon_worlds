import * as hz from 'horizon/core';
import { Events } from 'Events';
import { GameConfig } from 'GameConfig';
import { alivePlayers, ignoredPlayerIds } from 'GameState';
import { showCallout } from 'Callouts';
import { AccessControl } from 'AccessControl';

/**
 * AFKWatchdog
 * Monitors player activity and handles "Soft AFK" (Iteraction) and "Hard Kick".
 * Can be attached to any empty object.
 */
class AFKWatchdog extends hz.Component<typeof AFKWatchdog> {
  static propsDefinition = {
    softAfkSeconds: { type: hz.PropTypes.Number, default: 20 },  // Ignore by Zombies
    recoverySeconds: { type: hz.PropTypes.Number, default: 35 }, // Freeze recovery teleport attempt
    kickSeconds: { type: hz.PropTypes.Number, default: 90 },     // Kill/Respawn
    adminOnly: { type: hz.PropTypes.Boolean, default: true },    // Only runs on server
  };

  private playerLastPos = new Map<number, hz.Vec3>();
  private playerLastRot = new Map<number, hz.Quaternion>();
  private playerLastHead = new Map<number, hz.Vec3>();
  private playerLastLeft = new Map<number, hz.Vec3>();
  private playerLastRight = new Map<number, hz.Vec3>();
  private playerIdleTime = new Map<number, number>();
  private warnedIds = new Set<number>();
  // Track which players have already had a freeze recovery attempt this idle window
  // so we don't spam the event every second after recoverySeconds.
  private recoveryAttempted = new Set<number>();
  private checkTimer: number | null = null;

  start() {
    // Only run on Server (owner of this object must be server player for it to work correctly universally)
    // Or we explicitly check isServer().
    if (this.props.adminOnly && !this.isServer()) return;

    this.connectNetworkBroadcastEvent(Events.gunshot, this.onGunshot.bind(this));
    this.connectLocalBroadcastEvent(Events.playerActivity, this.onPlayerActivity.bind(this));
    this.connectLocalBroadcastEvent(Events.modListState, (data: { names: string[] }) => {
      AccessControl.setSavedMods(Array.isArray(data.names) ? data.names : []);
    });
    this.startWatchdog();
  }

  private onGunshot(data: { pos: hz.Vec3, seq?: number, shooter?: hz.Player }): void {
    if (!this.isServer() || !data.shooter) return;
    const shooter = AccessControl.resolvePlayer(this.world, data.shooter);
    if (!shooter) return;
    this.markActive(shooter.id);
  }

  private onPlayerActivity(data: { player: hz.Player }): void {
    if (!this.isServer() || !data.player) return;
    const player = AccessControl.resolvePlayer(this.world, data.player) ?? data.player;
    this.markActive(player.id);
  }

  private markActive(id: number): void {
    this.playerIdleTime.set(id, 0);
    this.recoveryAttempted.delete(id);
    ignoredPlayerIds.delete(id);
    this.warnedIds.delete(id);
  }

  // HORIZON BUG WORKAROUND: Timer/Interval race conditions after destroy — cancel all timers in cleanup().
  cleanup(): void {
    if (this.checkTimer !== null) {
      this.async.clearInterval(this.checkTimer);
      this.checkTimer = null;
    }
  }

  private isServer(): boolean {
    return this.world.getServerPlayer().id === this.entity.owner.get().id;
  }

  private startWatchdog() {
    // Loop every 1 second
    this.checkTimer = this.async.setInterval(() => {
        this.checkLoop();
    }, 1000);
  }

  private checkLoop() {
    const softLimit = this.props.softAfkSeconds ?? 20;
    const recoveryLimit = this.props.recoverySeconds ?? 35;
    const kickLimit = this.props.kickSeconds ?? 90;

    // Check all ALIVE players (imported from PlayerManager)
    alivePlayers.forEach(p => {
        // Moderator check
        if (GameConfig.isModerator(p.name.get())) return;
        try {
          if (AccessControl.isAdmin(p) || AccessControl.isSavedModName(p.name.get()) || AccessControl.hasAccess(p)) return;
        } catch {}

        const currentPos = p.position.get();
        const currentRot = p.rotation.get();
        const lastPos = this.playerLastPos.get(p.id);
        const lastRot = this.playerLastRot.get(p.id);

        let isActive = false;

        if (lastPos && lastRot) {
             // 0.3m movement threshold
             // HORIZON BUG WORKAROUND: Vec3.distanceSquared() broken in HW — use manual dot product.
             const _afkDx = currentPos.x - lastPos.x, _afkDy = currentPos.y - lastPos.y, _afkDz = currentPos.z - lastPos.z;
             if ((_afkDx * _afkDx + _afkDy * _afkDy + _afkDz * _afkDz) >= 0.09) isActive = true;

             // Rotation check
             const rotDiff = Math.abs(currentRot.x - lastRot.x) +
                             Math.abs(currentRot.y - lastRot.y) +
                             Math.abs(currentRot.z - lastRot.z) +
                             Math.abs(currentRot.w - lastRot.w);
             if (rotDiff > 0.01) isActive = true;
        }

        if (!isActive) {
             isActive = this.partMoved(p.id, this.playerLastHead, () => p.head.position.get())
               || this.partMoved(p.id, this.playerLastLeft, () => p.leftHand.position.get())
               || this.partMoved(p.id, this.playerLastRight, () => p.rightHand.position.get());
        } else {
             this.storePart(p.id, this.playerLastHead, () => p.head.position.get());
             this.storePart(p.id, this.playerLastLeft, () => p.leftHand.position.get());
             this.storePart(p.id, this.playerLastRight, () => p.rightHand.position.get());
        }

        if (isActive) {
             this.markActive(p.id);
        } else if (lastPos) {
             // Increment idle time
             const idleSec = (this.playerIdleTime.get(p.id) ?? 0) + 1;
             this.playerIdleTime.set(p.id, idleSec);

             // STAGE 1: SOFT AFK — zombies ignore them
             if (idleSec >= softLimit) {
                 ignoredPlayerIds.add(p.id);
                 if (!this.warnedIds.has(p.id)) {
                     this.warnedIds.add(p.id);
                     try { showCallout(this.world, p, "MOVE OR ZOMBIES WILL IGNORE YOU", 3, 'warn'); } catch {}
                 }
             }

             // STAGE 2: FREEZE RECOVERY ATTEMPT
             // Player has been perfectly stationary (no body, head, or hand motion,
             // and no shots or damage) for recoverySeconds. This is longer than a
             // normal stumble but shorter than a true AFK. Broadcast freezeRecovery
             // so PlayerManager can fire a native
             // SpawnPointGizmo.teleportPlayer() which reaches the Horizon engine layer
             // directly and may unstick a frozen client without removing them from the game.
             if (idleSec >= recoveryLimit && !this.recoveryAttempted.has(p.id)) {
                 console.warn(`[AFKWatchdog] Freeze recovery attempt for ${p.name.get()} (${idleSec}s stationary)`);
                 this.recoveryAttempted.add(p.id);
                 this.sendNetworkBroadcastEvent(Events.freezeRecovery, { player: p });
             }

             // STAGE 3: HARD KICK
             if (idleSec >= kickLimit) {
                 console.log(`[AFKWatchdog] Kicking ${p.name.get()}`);
                 this.recoveryAttempted.delete(p.id);
                 // Tell PlayerManager to kill them via Event
                 this.sendLocalBroadcastEvent(Events.killPlayer, {
                     player: p,
                     reason: "AFK LIMIT"
                 });
                 // Reset timer so we don't spam kick events every second while they respawn
                 this.playerIdleTime.set(p.id, 0);
             }
        }

        this.playerLastPos.set(p.id, currentPos);
        this.playerLastRot.set(p.id, currentRot);
    });
  }

  private storePart(id: number, store: Map<number, hz.Vec3>, read: () => hz.Vec3): void {
    try { store.set(id, read()); } catch {}
  }

  private partMoved(id: number, store: Map<number, hz.Vec3>, read: () => hz.Vec3): boolean {
    let current: hz.Vec3;
    try { current = read(); } catch { return false; }
    const last = store.get(id);
    store.set(id, current);
    if (!last) return false;
    const dx = current.x - last.x, dy = current.y - last.y, dz = current.z - last.z;
    return (dx * dx + dy * dy + dz * dz) >= 0.04;
  }
}

hz.Component.register(AFKWatchdog);
