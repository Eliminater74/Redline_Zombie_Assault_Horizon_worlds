import * as hz from 'horizon/core';
import { Events } from 'Events';
import { AccessControl } from 'AccessControl';
import { GameConfig } from 'GameConfig';
import { PersistenceManager } from 'PersistenceManager';

/**
 * GAME ADMIN
 * One script for every admin button. Attach it once.
 * AdminPanel, AdminPortal, and KillBooster are retired.
 *
 * Anyone can use player quit and the two portal exits.
 * Every other trigger checks the access list.
 */
class GameAdmin extends hz.Component<typeof GameAdmin> {
  static propsDefinition = {
    statusDisplay: { type: hz.PropTypes.Entity },

    // Hold 10 seconds. Restarts the match.
    resetGameTrigger: { type: hz.PropTypes.Entity },
    extraResetTrigger: { type: hz.PropTypes.Entity },

    // Live match controls.
    endGameTrigger: { type: hz.PropTypes.Entity },
    playerQuitTrigger: { type: hz.PropTypes.Entity },
    resetWaveTrigger: { type: hz.PropTypes.Entity },
    skipWaveTrigger: { type: hz.PropTypes.Entity },
    // Optional trigger: jumps straight to skipToWaveNumber.
    skipToWaveTrigger: { type: hz.PropTypes.Entity },
    skipToWaveNumber: { type: hz.PropTypes.Number, default: 10 },

    // Saved stats for the person who walks in, except the wipes noted below.
    resetSavedWaveTrigger: { type: hz.PropTypes.Entity },
    resetKillsTrigger: { type: hz.PropTypes.Entity },
    resetHeadshotsTrigger: { type: hz.PropTypes.Entity },
    globalResetTrigger: { type: hz.PropTypes.Entity },
    boostKillsTrigger: { type: hz.PropTypes.Entity },
    boostHeadshotsTrigger: { type: hz.PropTypes.Entity },
    boostAmmoTrigger: { type: hz.PropTypes.Entity },
    boostHealthTrigger: { type: hz.PropTypes.Entity },
    boostSpeedTrigger: { type: hz.PropTypes.Entity },

    // Door into the admin room, and the ways back out.
    entryTrigger: { type: hz.PropTypes.Entity },
    exitGameTrigger: { type: hz.PropTypes.Entity },
    exitLobbyTrigger: { type: hz.PropTypes.Entity },
    adminSpawn: { type: hz.PropTypes.Entity },
    gameSpawn: { type: hz.PropTypes.Entity },
    lobbySpawn: { type: hz.PropTypes.Entity },
    deniedSFX: { type: hz.PropTypes.Entity },
    grantedSFX: { type: hz.PropTypes.Entity },
  };

  private isHolding = false;
  private holdTime = 0;
  private readonly holdDuration = 10;
  private holdTimer: number | null = null;
  private statusClearTimer: number | null = null;
  private holdPlayer: hz.Player | null = null;

  private isServer(): boolean {
    try {
      return this.entity.owner.get().id === this.world.getServerPlayer().id;
    } catch {
      return false;
    }
  }

  start() {}

  cleanup(): void {
    if (this.holdTimer !== null) {
      this.async.clearInterval(this.holdTimer);
      this.holdTimer = null;
    }
    if (this.statusClearTimer !== null) {
      this.async.clearTimeout(this.statusClearTimer);
      this.statusClearTimer = null;
    }
  }

  preStart() {
    this.setupTriggers();
    this.connectNetworkBroadcastEvent(Events.statusReport, this.onStatusReport.bind(this));
    this.connectLocalBroadcastEvent(Events.adminMenuAction, this.onAdminMenuAction.bind(this));
  }

  /** HUD Admin Menu. Re-check access, then run the same action as the matching pad. */
  private onAdminMenuAction(data: { player: hz.Player, action: string, targetWave: number }): void {
    if (!this.isServer()) return;
    const player = AccessControl.resolvePlayer(this.world, data.player);
    if (!player || !AccessControl.canRunAdminTools(this.world, player)) {
      this.report(data.player, 'ACCESS DENIED');
      return;
    }
    const action = data.action;
    if (action === 'endGame') {
      this.report(player, 'ENDING GAME...');
      this.sendLocalBroadcastEvent(Events.requestForceEnd, { player, playerName: player.name.get() });
      return;
    }
    if (action === 'restartWave') {
      this.report(player, 'RESTARTING WAVE...');
      this.sendLocalBroadcastEvent(Events.requestWaveReset, { player });
      return;
    }
    if (action === 'skipWave') {
      this.report(player, 'SKIPPING WAVE...');
      this.sendLocalBroadcastEvent(Events.requestWaveSkip, { player, targetWave: 0 });
      return;
    }
    if (action === 'skipToWave') {
      const wave = Math.max(1, Math.floor(data.targetWave || 0));
      this.report(player, 'JUMPING TO WAVE ' + wave + '...');
      this.sendLocalBroadcastEvent(Events.requestWaveSkip, { player, targetWave: wave });
      return;
    }
    if (action === 'resetMatch') {
      this.report(player, 'GAME RESETTING...');
      this.sendLocalBroadcastEvent(Events.requestGameReset, { player, playerName: player.name.get() });
      return;
    }
    if (action === 'heal') { this.boostHealth(player); return; }
    if (action === 'ammo') { this.boostAmmo(player); return; }
    if (action === 'speed') { this.boostSpeed(player); return; }
    if (action === 'boostKills') { this.boostKills(player); return; }
    if (action === 'boostHeadshots') { this.boostHeadshots(player); return; }
    if (action === 'resetSavedWave') { this.resetSavedWave(player); return; }
    if (action === 'resetKills') { this.resetKills(player); return; }
    if (action === 'resetHeadshots') { this.resetHeadshots(player); return; }
    if (action === 'globalReset') { this.globalReset(player); return; }
    if (action === 'goLobby') {
      this.tryTeleport(player, this.props.lobbySpawn, false);
      this.report(player, this.props.lobbySpawn ? 'SENT TO LOBBY' : 'Lobby spawn is not assigned');
      return;
    }
    if (action === 'goGame') {
      this.tryTeleport(player, this.props.gameSpawn, false);
      this.report(player, this.props.gameSpawn ? 'SENT TO GAME' : 'Game spawn is not assigned');
    }
  }

  private report(player: hz.Player | null, msg: string): void {
    this.showStatus(msg);
    if (!player) return;
    try { this.sendLocalBroadcastEvent(Events.adminMenuResult, { player, text: msg }); } catch {}
  }

  private setupTriggers() {
    this.setupHoldTrigger(this.props.resetGameTrigger);
    this.setupHoldTrigger(this.props.extraResetTrigger);

    this.setupProtectedTrigger(this.props.endGameTrigger, "ENDING GAME...", (p) => {
      if (!this.isServer()) return;
      this.sendLocalBroadcastEvent(Events.requestForceEnd, { player: p, playerName: p.name.get() });
    });

    if (this.props.playerQuitTrigger) {
      this.connectCodeBlockEvent(
        this.props.playerQuitTrigger,
        hz.CodeBlockEvents.OnPlayerEnterTrigger,
        (player: hz.Player) => {
          this.showStatus(`Goodbye ${player.name.get()}!`);
          if (!this.isServer()) return;
          this.sendLocalBroadcastEvent(Events.killPlayer, { player, reason: "Quit Game" });
        }
      );
    }

    this.setupProtectedTrigger(this.props.resetWaveTrigger, "RESTARTING WAVE...", (p) => {
      if (!this.isServer()) return;
      this.sendLocalBroadcastEvent(Events.requestWaveReset, { player: p });
    });
    this.setupProtectedTrigger(this.props.skipWaveTrigger, "SKIPPING WAVE...", (p) => {
      if (!this.isServer()) return;
      this.sendLocalBroadcastEvent(Events.requestWaveSkip, { player: p, targetWave: 0 });
    });
    this.setupProtectedTrigger(this.props.skipToWaveTrigger, "JUMPING TO WAVE...", (p) => {
      if (!this.isServer()) return;
      this.sendLocalBroadcastEvent(Events.requestWaveSkip, { player: p, targetWave: this.props.skipToWaveNumber });
    });

    this.setupProtectedTrigger(this.props.resetSavedWaveTrigger, "WIPING SAVED WAVE...", (p) => this.resetSavedWave(p));
    this.setupProtectedTrigger(this.props.resetKillsTrigger, "RESET KILLS", (p) => this.resetKills(p));
    this.setupProtectedTrigger(this.props.resetHeadshotsTrigger, "RESET HEADSHOTS", (p) => this.resetHeadshots(p));
    this.setupProtectedTrigger(this.props.globalResetTrigger, "GLOBAL RESET", (p) => this.globalReset(p));
    this.setupProtectedTrigger(this.props.boostKillsTrigger, "ADD 1000 KILLS", (p) => this.boostKills(p));
    this.setupProtectedTrigger(this.props.boostHeadshotsTrigger, "ADD 1000 HEADSHOTS", (p) => this.boostHeadshots(p));
    this.setupProtectedTrigger(this.props.boostAmmoTrigger, "ADD 1000 AMMO", (p) => this.boostAmmo(p));
    this.setupProtectedTrigger(this.props.boostHealthTrigger, "FULL HEALTH", (p) => this.boostHealth(p));
    this.setupProtectedTrigger(this.props.boostSpeedTrigger, "SPEED 2:00", (p) => this.boostSpeed(p));

    if (this.props.entryTrigger) {
      this.connectCodeBlockEvent(
        this.props.entryTrigger,
        hz.CodeBlockEvents.OnPlayerEnterTrigger,
        (player: hz.Player) => this.tryTeleport(player, this.props.adminSpawn, true)
      );
    }
    if (this.props.exitGameTrigger) {
      this.connectCodeBlockEvent(
        this.props.exitGameTrigger,
        hz.CodeBlockEvents.OnPlayerEnterTrigger,
        (player: hz.Player) => this.tryTeleport(player, this.props.gameSpawn, false)
      );
    }
    if (this.props.exitLobbyTrigger) {
      this.connectCodeBlockEvent(
        this.props.exitLobbyTrigger,
        hz.CodeBlockEvents.OnPlayerEnterTrigger,
        (player: hz.Player) => this.tryTeleport(player, this.props.lobbySpawn, false)
      );
    }
  }

  private setupProtectedTrigger(trigger: hz.Entity | undefined, msg: string, action: (p: hz.Player) => void) {
    if (!trigger) return;
    this.connectCodeBlockEvent(trigger, hz.CodeBlockEvents.OnPlayerEnterTrigger, (player: hz.Player) => {
      if (!this.checkAccess(player)) {
        this.showStatus("❌ ACCESS DENIED");
        return;
      }
      this.showStatus(msg);
      action(player);
    });
  }

  private setupHoldTrigger(trigger: hz.Entity | undefined) {
    if (!trigger) return;

    this.connectCodeBlockEvent(trigger, hz.CodeBlockEvents.OnPlayerEnterTrigger, (player: hz.Player) => {
      if (this.isHolding) return;
      this.sendNetworkBroadcastEvent(Events.requestStatus, {});
      if (!this.checkAccess(player)) {
        this.showStatus("❌ ACCESS DENIED");
        return;
      }
      this.isHolding = true;
      this.holdTime = 0;
      this.holdPlayer = player;
      this.startHoldLoop();
    });

    this.connectCodeBlockEvent(trigger, hz.CodeBlockEvents.OnPlayerExitTrigger, () => {
      this.stopHoldLoop();
    });
  }

  private checkAccess(player: hz.Player): boolean {
    return AccessControl.hasAccess(player, this.entity);
  }

  private startHoldLoop() {
    if (this.holdTimer) return;
    const text = this.props.statusDisplay?.as(hz.TextGizmo);
    this.holdTimer = this.async.setInterval(() => {
      this.holdTime++;
      const remaining = this.holdDuration - this.holdTime;
      if (text) text.text.set(`Hold to Reset: ${remaining}s`);
      if (this.holdTime >= this.holdDuration) this.triggerGameReset();
    }, 1000);
  }

  private stopHoldLoop() {
    if (this.holdTimer) {
      this.async.clearInterval(this.holdTimer);
      this.holdTimer = null;
    }
    this.isHolding = false;
    this.holdTime = 0;
    this.holdPlayer = null;
    this.showStatus("");
  }

  private triggerGameReset() {
    const admin = this.holdPlayer;
    this.stopHoldLoop();
    this.showStatus("GAME RESETTING...");
    if (!this.isServer() || !admin) return;
    if (!this.checkAccess(admin)) return;
    let playerName = "Admin";
    try { playerName = admin.name.get(); } catch {}
    this.sendLocalBroadcastEvent(Events.requestGameReset, { player: admin, playerName });
  }

  private resetSavedWave(player: hz.Player) {
    if (!this.isServer()) return;
    this.sendLocalBroadcastEvent(Events.clearSavedWaves, { player });
    this.report(player, `Saved wave wiped for ${player.name.get()}`);
    console.log(`[GameAdmin] Saved wave wipe requested for ${player.name.get()}`);
  }

  private resetKills(player: hz.Player) {
    try {
      PersistenceManager.resetKillsOnly(this.world, player);
      this.sendNetworkBroadcastEvent(Events.updateKillCount, { count: 0, player });
      this.report(player, `Kills reset for ${player.name.get()}`);
    } catch (e) {
      this.report(player, "Error resetting kills");
    }
  }

  private resetHeadshots(player: hz.Player) {
    try {
      PersistenceManager.resetHeadshotsOnly(this.world, player);
      this.report(player, `Headshots reset for ${player.name.get()}`);
    } catch (e) {
      this.report(player, "Error resetting headshots");
    }
  }

  private async boostKills(player: hz.Player) {
    try {
      const current = await this.world.persistentStorage.getPlayerVariable<number>(player, GameConfig.KILLS_KEY) ?? 0;
      const newKills = current + 1000;
      this.world.persistentStorage.setPlayerVariable(player, GameConfig.KILLS_KEY, newKills);
      this.world.leaderboards.setScoreForPlayer(GameConfig.LEADERBOARD_KILLS, player, newKills, true);
      this.sendNetworkBroadcastEvent(Events.updateKillCount, { count: newKills, player });
      this.report(player, `+1000 Kills. Total: ${newKills}`);
    } catch (e) {
      this.report(player, "Error adding kills");
    }
  }

  private async boostHeadshots(player: hz.Player) {
    try {
      const current = await this.world.persistentStorage.getPlayerVariable<number>(player, GameConfig.HEADSHOTS_KEY) ?? 0;
      const newHS = current + 1000;
      this.world.persistentStorage.setPlayerVariable(player, GameConfig.HEADSHOTS_KEY, newHS);
      this.world.leaderboards.setScoreForPlayer(GameConfig.LEADERBOARD_HEADSHOTS, player, newHS, true);
      this.report(player, `+1000 Headshots. Total: ${newHS}`);
    } catch (e) {
      this.report(player, "Error adding headshots");
    }
  }

  private boostAmmo(player: hz.Player) {
    try {
      this.sendNetworkEvent(player, Events.fillGun, {});
      this.showStatus(`+1000 Ammo for ${player.name.get()}`);
    } catch (e) {
      this.showStatus("Error adding ammo");
    }
  }

  private boostHealth(player: hz.Player) {
    try {
      if (!this.isServer()) return;
      this.sendLocalBroadcastEvent(Events.adminHeal, { player });
      this.showStatus(`Full health for ${player.name.get()}`);
    } catch (e) {
      this.showStatus("Error filling health");
    }
  }

  private boostSpeed(player: hz.Player) {
    try {
      if (!this.isServer()) return;
      this.sendLocalBroadcastEvent(Events.adminSpeedArm, { player });
      this.showStatus(`Speed in 10s for ${player.name.get()}`);
    } catch (e) {
      this.showStatus("Error boosting speed");
    }
  }

  private globalReset(player: hz.Player) {
    console.warn(`[GameAdmin] Global reset by ${player.name.get()}.`);
    try {
      const epoch = PersistenceManager.bumpWorldStatsEpoch(this.world);
      const serverId = this.world.getServerPlayer().id;
      const players = this.world.getPlayers();
      let wiped = 0;
      players.forEach(p => {
        if (p.id === serverId) return;
        PersistenceManager.resetAllStats(this.world, p);
        PersistenceManager.stampStatsEpoch(this.world, p, epoch);
        wiped++;
      });
      this.sendLocalBroadcastEvent(Events.globalStatsReset, {});
      this.showStatus(`Wiped ${wiped} online players. Offline players wipe on next join.`);
    } catch (e) {
      this.showStatus("Error wiping players");
    }
  }

  private tryTeleport(player: hz.Player, targetSpawn: hz.Entity | undefined, requireAccess: boolean) {
    if (requireAccess && !this.checkAccess(player)) {
      this.playSfx(this.props.deniedSFX);
      this.showStatus("❌ ACCESS DENIED");
      return;
    }
    if (!targetSpawn) {
      console.warn("[GameAdmin] No spawn set for this door.");
      return;
    }
    const spawn = targetSpawn.as(hz.SpawnPointGizmo);
    if (!spawn) {
      console.error("[GameAdmin] Target is not a spawn point.");
      return;
    }
    spawn.teleportPlayer(player);
    this.playSfx(this.props.grantedSFX);
    this.showStatus("✅ ACCESS GRANTED");
  }

  private playSfx(entity: hz.Entity | undefined) {
    try {
      const audio = entity?.as(hz.AudioGizmo);
      if (!audio) return;
      audio.stop();
      audio.play();
    } catch {}
  }

  private showStatus(msg: string) {
    const display = this.props.statusDisplay?.as(hz.TextGizmo);
    if (!display) return;
    display.text.set(msg);
    if (this.isHolding) return;
    if (this.statusClearTimer !== null) this.async.clearTimeout(this.statusClearTimer);
    this.statusClearTimer = this.async.setTimeout(() => {
      this.statusClearTimer = null;
      display.text.set("");
    }, 3000);
  }

  private onStatusReport(data: { wave: number, zombies: number, total: number, isSpawning: boolean, uptime: number }) {
    if (this.isHolding) return;
    const msg = `STATUS:\nWave: ${data.wave}\nZombies: ${data.zombies}/${data.total}\nSpawning: ${data.isSpawning ? "Yes" : "No"}\nUptime: ${data.uptime}s`;
    const display = this.props.statusDisplay?.as(hz.TextGizmo);
    if (display) display.text.set(msg);
  }
}

hz.Component.register(GameAdmin);
