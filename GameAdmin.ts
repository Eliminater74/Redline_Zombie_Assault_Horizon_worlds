import * as hz from 'horizon/core';
import { Events } from 'Events';
import { AccessControl } from 'AccessControl';
import { GameConfig } from 'GameConfig';
import { PersistenceManager } from 'PersistenceManager';
import { showCallout } from 'Callouts';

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
    // Optional Raycast Gizmo. Collide With Players or Both. Used by MOVE ray grab.
    grabRay: { type: hz.PropTypes.Entity },
    // Optional thin beam. RAY PICK and RAY GRAB stretch it along the look so the aim is visible.
    aimLine: { type: hz.PropTypes.Entity },
  };

  private isHolding = false;
  private holdTime = 0;
  private readonly holdDuration = 10;
  private holdTimer: number | null = null;
  private statusClearTimer: number | null = null;
  private holdPlayer: hz.Player | null = null;
  private grabActorId = -1;
  private grabTargetId = -1;
  private grabOffset = new hz.Vec3(0, 0, 0);
  private grabTimer: number | null = null;
  private rayAimTimers = new Map<number, number>();
  private foundGrabRay: hz.Entity | undefined;
  private foundAimLine: hz.Entity | undefined;
  private aimLineOwnerId = -1;
  private warnedMissingAimLine = false;
  private playerGravity = new Map<number, number>();
  private playerJumpSpeed = new Map<number, number>();
  private returnSpots = new Map<number, hz.Vec3>();
  private readonly defaultGravity = 9.81;
  private readonly minGravity = 1.5;
  private readonly maxGravity = 19.62;
  private readonly defaultJumpSpeed = 4.3;
  private readonly maxJumpSpeed = 10;
  private readonly moveActions = [
    'bringHere', 'sendBack', 'shrink', 'grow', 'resetSize',
    'nudgeUp', 'nudgeDown', 'nudgeLeft', 'nudgeRight', 'nudgeForward', 'nudgeBack',
    'grab', 'rayGrab', 'rayPick', 'dropGrab', 'cancelAim',
  ];

  private isServer(): boolean {
    try {
      return this.entity.owner.get().id === this.world.getServerPlayer().id;
    } catch {
      return false;
    }
  }

  start() {
    this.hideAimLine();
  }

  cleanup(): void {
    if (this.holdTimer !== null) {
      this.async.clearInterval(this.holdTimer);
      this.holdTimer = null;
    }
    if (this.statusClearTimer !== null) {
      this.async.clearTimeout(this.statusClearTimer);
      this.statusClearTimer = null;
    }
    this.stopGrab();
    this.clearAllRayAims();
    this.hideAimLine();
  }

  preStart() {
    this.setupTriggers();
    this.connectNetworkBroadcastEvent(Events.statusReport, this.onStatusReport.bind(this));
    this.connectLocalBroadcastEvent(Events.adminMenuAction, this.onAdminMenuAction.bind(this));
    this.connectLocalBroadcastEvent(Events.modListState, (data: { names: string[] }) => {
      AccessControl.setSavedMods(Array.isArray(data.names) ? data.names : []);
    });
    this.connectCodeBlockEvent(this.entity, hz.CodeBlockEvents.OnPlayerExitWorld, (player) => {
      if (player.id === this.grabActorId || player.id === this.grabTargetId) this.stopGrab();
      this.clearRayAim(player.id);
      this.resetAvatarScale(player);
      this.resetPlayerGravity(player);
      this.returnSpots.delete(player.id);
    });
    this.connectLocalBroadcastEvent(Events.jokeMenuOpen, (data: { player: hz.Player, open: boolean }) => {
      if (!data || !data.open || !data.player) return;
      if (data.player.id === this.grabActorId) this.stopGrab();
    });
  }

  /** HUD staff menu. Re-check access, then run the matching command. */
  private onAdminMenuAction(data: { player: hz.Player, action: string, targetWave: number, targetName: string, duration?: string }): void {
    if (!this.isServer()) return;
    const player = AccessControl.resolvePlayer(this.world, data.player);
    if (!player || !AccessControl.canRunModCommands(this.world, player)) {
      this.report(data.player, 'ACCESS DENIED');
      return;
    }
    const action = data.action;
    const adminOnly = action === 'endGame' || action === 'resetMatch' || action === 'globalReset'
      || action === 'skipToWave' || action === 'heal' || action === 'ammo' || action === 'speed'
      || action === 'gravLow' || action === 'gravHigh' || action === 'gravReset'
      || action === 'boostKills' || action === 'boostHeadshots' || action === 'resetSavedWave'
      || action === 'resetKills' || action === 'resetHeadshots' || action === 'goLobby' || action === 'goGame'
      || this.moveActions.indexOf(action) !== -1;
    if (adminOnly && !AccessControl.canRunAdminCommands(this.world, player, this.entity)) {
      this.report(player, 'ADMIN ONLY');
      return;
    }
    if (this.moveActions.indexOf(action) !== -1) {
      this.runMoveAction(player, action, data.targetName || '');
      return;
    }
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
    if (action === 'lobby' || action === 'down' || action === 'kick' || action === 'ban' || action === 'unban'
      || action === 'jail' || action === 'unjail') {
      this.sendLocalBroadcastEvent(Events.adminPlayerBlock, { actor: player, name: data.targetName || '', action, duration: data.duration || 'perm' });
      return;
    }
    const target = this.resolveTarget(player, data.targetName);
    if (!target && (action === 'heal' || action === 'ammo' || action === 'speed' || action === 'boostKills'
      || action === 'boostHeadshots' || action === 'resetSavedWave' || action === 'resetKills'
      || action === 'resetHeadshots' || action === 'goLobby' || action === 'goGame'
      || action === 'gravLow' || action === 'gravHigh' || action === 'gravReset')) {
      this.report(player, (data.targetName || 'Player') + ' is not in the world');
      return;
    }
    if (action === 'heal') { this.boostHealth(target!, player); return; }
    if (action === 'ammo') { this.boostAmmo(target!, player); return; }
    if (action === 'speed') { this.boostSpeed(target!, player, true); return; }
    if (action === 'gravLow') { this.changeGravity(target!, player, -2); return; }
    if (action === 'gravHigh') { this.changeGravity(target!, player, 2); return; }
    if (action === 'gravReset') { this.resetPlayerGravity(target!); this.report(player, 'Gravity reset for ' + target!.name.get()); return; }
    if (action === 'boostKills') { this.boostKills(target!, player); return; }
    if (action === 'boostHeadshots') { this.boostHeadshots(target!, player); return; }
    if (action === 'resetSavedWave') { this.resetSavedWave(target!, player); return; }
    if (action === 'resetKills') { this.resetKills(target!, player); return; }
    if (action === 'resetHeadshots') { this.resetHeadshots(target!, player); return; }
    if (action === 'globalReset') { this.globalReset(player); return; }
    if (action === 'goLobby') {
      this.tryTeleport(target!, this.props.lobbySpawn, false);
      this.report(player, this.props.lobbySpawn ? 'SENT ' + target!.name.get() + ' TO LOBBY' : 'Lobby spawn is not assigned');
      return;
    }
    if (action === 'goGame') {
      this.tryTeleport(target!, this.props.gameSpawn, false);
      this.report(player, this.props.gameSpawn ? 'SENT ' + target!.name.get() + ' TO GAME' : 'Game spawn is not assigned');
    }
  }

  private runMoveAction(actor: hz.Player, action: string, targetName: string): void {
    if (action === 'dropGrab') {
      this.stopGrab();
      this.report(actor, 'Dropped');
      return;
    }
    if (action === 'cancelAim') {
      this.clearRayAim(actor.id);
      this.report(actor, 'Aim cancelled');
      return;
    }
    if (action === 'rayPick' || action === 'rayGrab') {
      this.startRayAim(actor, action);
      return;
    }

    const target = this.resolveTarget(actor, targetName);
    if (!target) {
      this.report(actor, (targetName || 'Player') + ' is not in the world');
      return;
    }
    if (action === 'bringHere') {
      this.bringHere(actor, target);
      return;
    }
    if (action === 'sendBack') {
      this.sendBack(actor, target);
      return;
    }
    if (action === 'shrink') { this.changeAvatarScale(actor, target, 0.5); return; }
    if (action === 'grow') { this.changeAvatarScale(actor, target, 2); return; }
    if (action === 'resetSize') { this.setAvatarScale(actor, target, 1); return; }
    if (action === 'nudgeUp') { this.nudgeTarget(actor, target, 0, 0.8, 0); return; }
    if (action === 'nudgeDown') { this.nudgeTarget(actor, target, 0, -0.8, 0); return; }
    if (action === 'nudgeLeft') { this.nudgeRelative(actor, target, -0.8, 0); return; }
    if (action === 'nudgeRight') { this.nudgeRelative(actor, target, 0.8, 0); return; }
    if (action === 'nudgeForward') { this.nudgeRelative(actor, target, 0, 0.8); return; }
    if (action === 'nudgeBack') { this.nudgeRelative(actor, target, 0, -0.8); return; }
    if (action === 'grab') {
      this.startGrab(actor, target);
    }
  }

  private bringHere(actor: hz.Player, target: hz.Player): void {
    if (target.id === actor.id) {
      this.report(actor, 'Pick another player to bring here');
      return;
    }
    try {
      this.rememberReturnSpot(target);
      const pos = actor.position.get();
      const fwd = actor.forward.get();
      const dest = new hz.Vec3(pos.x + fwd.x * 1.6, pos.y, pos.z + fwd.z * 1.6);
      this.movePlayer(target, dest);
      this.report(actor, 'Brought ' + target.name.get() + ' here');
    } catch {
      this.report(actor, 'Could not bring that player');
    }
  }

  private rememberReturnSpot(player: hz.Player): void {
    if (this.returnSpots.has(player.id)) return;
    try {
      const pos = player.position.get();
      this.returnSpots.set(player.id, new hz.Vec3(pos.x, pos.y, pos.z));
    } catch {}
  }

  private sendBack(actor: hz.Player, target: hz.Player): void {
    if (target.id === actor.id) {
      this.report(actor, 'Pick another player to send back');
      return;
    }
    const spot = this.returnSpots.get(target.id);
    if (!spot) {
      this.report(actor, 'No saved spot for ' + target.name.get());
      return;
    }
    if (target.id === this.grabTargetId) this.stopGrab();
    try {
      this.movePlayer(target, new hz.Vec3(spot.x, spot.y, spot.z));
      this.returnSpots.delete(target.id);
      this.report(actor, 'Sent ' + target.name.get() + ' back');
    } catch {
      this.report(actor, 'Could not send that player back');
    }
  }

  private nudgeTarget(actor: hz.Player, target: hz.Player, dx: number, dy: number, dz: number): void {
    try {
      const pos = target.position.get();
      this.movePlayer(target, new hz.Vec3(pos.x + dx, pos.y + dy, pos.z + dz));
      this.report(actor, 'Moved ' + target.name.get());
    } catch {
      this.report(actor, 'Could not move that player');
    }
  }

  private nudgeRelative(actor: hz.Player, target: hz.Player, side: number, ahead: number): void {
    try {
      const fwd = actor.forward.get();
      const flatLen = Math.sqrt(fwd.x * fwd.x + fwd.z * fwd.z);
      const fx = flatLen > 0.001 ? fwd.x / flatLen : 0;
      const fz = flatLen > 0.001 ? fwd.z / flatLen : 1;
      const rx = fz;
      const rz = -fx;
      this.nudgeTarget(actor, target, rx * side + fx * ahead, 0, rz * side + fz * ahead);
    } catch {
      this.report(actor, 'Could not move that player');
    }
  }

  private changeAvatarScale(actor: hz.Player, target: hz.Player, factor: number): void {
    const current = this.readAvatarScale(target);
    this.setAvatarScale(actor, target, current * factor);
  }

  private readAvatarScale(player: hz.Player): number {
    try {
      const scaled = player as hz.Player & { avatarScale?: { get(): number } };
      const value = scaled.avatarScale?.get();
      if (typeof value === 'number' && value > 0) return value;
    } catch {}
    return 1;
  }

  private setAvatarScale(actor: hz.Player, target: hz.Player, scale: number): void {
    const next = Math.max(0.25, Math.min(4, scale));
    try {
      const scaled = target as hz.Player & { avatarScale?: { set(value: number): void } };
      if (!scaled.avatarScale) {
        this.report(actor, 'Avatar scale is not available');
        return;
      }
      scaled.avatarScale.set(next);
      this.report(actor, target.name.get() + ' size ' + next.toFixed(2));
    } catch {
      this.report(actor, 'Could not change size');
    }
  }

  private resetAvatarScale(player: hz.Player): void {
    try {
      const scaled = player as hz.Player & { avatarScale?: { set(value: number): void } };
      scaled.avatarScale?.set(1);
    } catch {}
  }

  private startRayAim(actor: hz.Player, action: string): void {
    this.clearRayAim(actor.id);
    this.report(actor, 'POINT AT A PLAYER');
    try { showCallout(this.world, actor, 'POINT AT A PLAYER', 2, 'info'); } catch {}
    if (!this.aimLineEntity() && !this.warnedMissingAimLine) {
      this.warnedMissingAimLine = true;
      try { showCallout(this.world, actor, 'NO AIM LINE. NAME ONE Admin: Aim_Line', 3, 'warn'); } catch {}
    }
    let tries = 0;
    let lastHitId = -1;
    let lastHitCount = 0;
    this.aimLineOwnerId = actor.id;
    const timer = this.async.setInterval(() => {
      tries++;
      const live = AccessControl.resolvePlayer(this.world, actor) ?? this.playerById(actor.id);
      if (!live) {
        this.clearRayAim(actor.id);
        return;
      }
      const hit = this.raycastPlayer(live);
      this.drawAimLine(live, hit);
      // Skip the first ticks so the click pose is not used as the aim.
      if (tries < 8) return;
      if (hit) {
        if (hit.id === lastHitId) lastHitCount++;
        else {
          lastHitId = hit.id;
          lastHitCount = 1;
        }
        if (lastHitCount >= 3) {
          this.clearRayAim(actor.id);
          this.finishRayAim(live, action, hit);
        }
        return;
      }
      lastHitId = -1;
      lastHitCount = 0;
      if (tries >= 80) {
        this.clearRayAim(actor.id);
        this.report(live, 'No player in the ray');
      }
    }, 100);
    this.rayAimTimers.set(actor.id, timer);
  }

  private finishRayAim(actor: hz.Player, action: string, hit: hz.Player): void {
    try { this.sendLocalBroadcastEvent(Events.adminMenuPicked, { player: actor, name: hit.name.get() }); } catch {}
    if (action === 'rayPick') {
      this.report(actor, 'Selected ' + hit.name.get());
      return;
    }
    this.startGrab(actor, hit);
  }

  private clearRayAim(playerId: number): void {
    const timer = this.rayAimTimers.get(playerId);
    if (timer !== undefined) {
      this.async.clearInterval(timer);
      this.rayAimTimers.delete(playerId);
    }
    if (this.aimLineOwnerId === playerId || this.rayAimTimers.size === 0) this.hideAimLine();
  }

  private clearAllRayAims(): void {
    this.rayAimTimers.forEach(timer => this.async.clearInterval(timer));
    this.rayAimTimers.clear();
    this.hideAimLine();
  }

  private aimLineEntity(): hz.Entity | null {
    const assigned = this.props.aimLine ?? this.foundAimLine;
    if (assigned) {
      try { if (assigned.isValidReference.get()) return assigned; } catch { return assigned; }
    }
    const tags = ['aimLine', 'AdminAimLine', 'Admin: Aim_Line', 'Aim_Line'];
    for (let i = 0; i < tags.length; i++) {
      try {
        const hits = this.world.getEntitiesWithTags([tags[i]]);
        if (hits && hits.length > 0) {
          this.foundAimLine = hits[0];
          return hits[0];
        }
      } catch {}
    }
    const named = this.findNamedAimLine();
    if (named) {
      this.foundAimLine = named;
      return named;
    }
    return null;
  }

  private findNamedAimLine(): hz.Entity | undefined {
    const needles = ['aim_line', 'aimline', 'admin: aim_line'];
    const seen: string[] = [];
    const seeds: (hz.Entity | undefined)[] = [this.entity, this.props.grabRay, this.props.lobbySpawn, this.props.adminSpawn];
    for (let i = 0; i < seeds.length; i++) {
      const found = this.searchAimLineTree(seeds[i], needles, seen);
      if (found) return found;
    }
    return undefined;
  }

  private searchAimLineTree(seed: hz.Entity | undefined, needles: string[], seen: string[]): hz.Entity | undefined {
    if (!seed) return undefined;
    let root = seed;
    try {
      let parent = root.parent.get();
      let guard = 0;
      while (parent && guard < 32) {
        root = parent;
        parent = root.parent.get();
        guard++;
      }
    } catch {}
    return this.walkAimLine(root, needles, seen, 0);
  }

  private walkAimLine(entity: hz.Entity, needles: string[], seen: string[], depth: number): hz.Entity | undefined {
    if (depth > 24) return undefined;
    let id = '';
    try { id = String(entity.id); } catch { return undefined; }
    if (seen.indexOf(id) !== -1) return undefined;
    seen.push(id);
    try {
      const name = entity.name.get().toLowerCase();
      for (let i = 0; i < needles.length; i++) {
        if (name.indexOf(needles[i]) !== -1) return entity;
      }
    } catch {}
    try {
      const children = entity.children.get();
      for (let i = 0; i < children.length; i++) {
        const found = this.walkAimLine(children[i], needles, seen, depth + 1);
        if (found) return found;
      }
    } catch {}
    return undefined;
  }

  private drawAimLine(actor: hz.Player, hit: hz.Player | null): void {
    const line = this.aimLineEntity();
    if (!line) return;
    let origin = actor.position.get();
    let dir = actor.forward.get();
    try {
      origin = actor.head.position.get();
      const headFwd = actor.head.forward.get();
      const lenSq = headFwd.x * headFwd.x + headFwd.y * headFwd.y + headFwd.z * headFwd.z;
      if (lenSq > 0.0001) dir = headFwd.normalize();
    } catch {}
    let dist = 40;
    if (hit) {
      try {
        const pos = hit.position.get();
        const dx = pos.x - origin.x;
        const dy = (pos.y + 1.2) - origin.y;
        const dz = pos.z - origin.z;
        dist = Math.max(0.4, Math.sqrt(dx * dx + dy * dy + dz * dz));
      } catch {}
    }
    const end = new hz.Vec3(origin.x + dir.x * dist, origin.y + dir.y * dist, origin.z + dir.z * dist);
    try {
      line.collidable.set(false);
      line.visible.set(true);
      line.position.set(hz.Vec3.lerp(origin, end, 0.5));
      line.rotation.set(hz.Quaternion.lookRotation(dir.mul(-1)));
      line.scale.set(new hz.Vec3(0.05, 0.05, dist / 2));
    } catch {}
  }

  private hideAimLine(): void {
    this.aimLineOwnerId = -1;
    const line = this.aimLineEntity();
    if (!line) return;
    try {
      line.visible.set(false);
      line.position.set(new hz.Vec3(0, -1500, 0));
    } catch {}
  }

  private grabRayGizmo(): hz.RaycastGizmo | null {
    const assigned = this.props.grabRay ?? this.foundGrabRay;
    if (assigned) {
      try {
        const ray = assigned.as(hz.RaycastGizmo);
        if (ray) return ray;
      } catch {}
    }
    const tags = ['grabRay', 'GrabRay', 'AdminGrabRay'];
    for (let i = 0; i < tags.length; i++) {
      try {
        const hits = this.world.getEntitiesWithTags([tags[i]]);
        if (hits && hits.length > 0) {
          this.foundGrabRay = hits[0];
          const ray = hits[0].as(hz.RaycastGizmo);
          if (ray) return ray;
        }
      } catch {}
    }
    return null;
  }

  private raycastPlayer(actor: hz.Player): hz.Player | null {
    const rays = this.aimRays(actor);
    const gizmo = this.grabRayGizmo();
    for (let i = 0; i < rays.length; i++) {
      const origin = rays[i].origin;
      const dir = rays[i].dir;
      if (gizmo) {
        const layers = [hz.LayerType.Player, hz.LayerType.Both];
        for (let j = 0; j < layers.length; j++) {
          try {
            const hit = gizmo.raycast(origin, dir, { layerType: layers[j], maxDistance: 40, stopOnFirstHit: false });
            if (hit && hit.targetType === hz.RaycastTargetType.Player && hit.target && hit.target.id !== actor.id) {
              const resolved = AccessControl.resolvePlayer(this.world, hit.target);
              if (resolved) return resolved;
            }
          } catch {}
        }
      }
      const cone = this.playerInLookCone(actor, origin, dir);
      if (cone) return cone;
    }
    return null;
  }

  private aimRays(actor: hz.Player): { origin: hz.Vec3, dir: hz.Vec3 }[] {
    const rays: { origin: hz.Vec3, dir: hz.Vec3 }[] = [];
    const add = (origin: hz.Vec3, dir: hz.Vec3) => {
      const lenSq = dir.x * dir.x + dir.y * dir.y + dir.z * dir.z;
      if (lenSq <= 0.0001) return;
      rays.push({ origin, dir: dir.normalize() });
    };
    try {
      add(actor.head.position.get(), actor.head.forward.get());
    } catch {}
    try {
      const body = actor.position.get();
      const hand = actor.rightHand.position.get();
      const dx = hand.x - body.x, dy = hand.y - body.y, dz = hand.z - body.z;
      if (dx * dx + dy * dy + dz * dz <= 9) add(hand, actor.rightHand.forward.get());
    } catch {}
    try {
      add(actor.position.get(), actor.forward.get());
    } catch {}
    return rays;
  }

  private playerInLookCone(actor: hz.Player, origin: hz.Vec3, dir: hz.Vec3): hz.Player | null {
    let best: hz.Player | null = null;
    let bestScore = 0.88;
    let serverId = -1;
    try { serverId = this.world.getServerPlayer().id; } catch {}
    try {
      this.world.getPlayers().forEach(p => {
        try {
          if (!p || p.id === serverId || p.id === actor.id) return;
          const pos = p.position.get();
          const dx = pos.x - origin.x, dy = (pos.y + 1.2) - origin.y, dz = pos.z - origin.z;
          const distSq = dx * dx + dy * dy + dz * dz;
          if (distSq < 0.25 || distSq > 1600) return;
          const dist = Math.sqrt(distSq);
          const dot = (dx * dir.x + dy * dir.y + dz * dir.z) / dist;
          if (dot > bestScore) {
            bestScore = dot;
            best = p;
          }
        } catch {}
      });
    } catch {}
    return best;
  }

  private startGrab(actor: hz.Player, target: hz.Player): void {
    if (target.id === actor.id) {
      this.report(actor, 'Pick another player to grab');
      return;
    }
    this.stopGrab();
    try {
      const hand = actor.rightHand.position.get();
      const pos = target.position.get();
      this.grabOffset = new hz.Vec3(pos.x - hand.x, pos.y - hand.y, pos.z - hand.z);
    } catch {
      this.grabOffset = new hz.Vec3(0, 0, 0);
    }
    this.grabActorId = actor.id;
    this.grabTargetId = target.id;
    this.grabTimer = this.async.setInterval(() => this.tickGrab(), 50);
    this.report(actor, 'GRABBING ' + target.name.get() + '. Move your right hand. Open the menu to drop.');
    try { showCallout(this.world, actor, 'GRABBING ' + target.name.get().toUpperCase(), 2, 'info'); } catch {}
  }

  private tickGrab(): void {
    if (!this.isServer() || this.grabActorId < 0 || this.grabTargetId < 0) {
      this.stopGrab();
      return;
    }
    const actor = this.playerById(this.grabActorId);
    const target = this.playerById(this.grabTargetId);
    if (!actor || !target) {
      this.stopGrab();
      return;
    }
    if (!AccessControl.canRunAdminCommands(this.world, actor, this.entity)) {
      this.stopGrab();
      return;
    }
    try {
      const hand = actor.rightHand.position.get();
      this.movePlayer(target, new hz.Vec3(
        hand.x + this.grabOffset.x,
        hand.y + this.grabOffset.y,
        hand.z + this.grabOffset.z
      ));
    } catch {}
  }

  private stopGrab(): void {
    if (this.grabTimer !== null) {
      this.async.clearInterval(this.grabTimer);
      this.grabTimer = null;
    }
    this.grabActorId = -1;
    this.grabTargetId = -1;
  }

  private movePlayer(player: hz.Player, dest: hz.Vec3): void {
    try { player.position.set(dest); } catch {}
  }

  private playerById(id: number): hz.Player | null {
    try {
      return this.world.getPlayers().find(p => p.id === id) ?? null;
    } catch {
      return null;
    }
  }

  private resolveTarget(actor: hz.Player, targetName: string): hz.Player | null {
    const key = (targetName || '').trim().toLowerCase();
    if (!key) return actor;
    let serverId = -1;
    try { serverId = this.world.getServerPlayer().id; } catch {}
    try {
      const players = this.world.getPlayers();
      for (let i = 0; i < players.length; i++) {
        const p = players[i];
        try {
          if (!p || p.id === serverId) continue;
          if (p.name.get().trim().toLowerCase() === key) return p;
        } catch {}
      }
    } catch {}
    return null;
  }

  private report(player: hz.Player | null, msg: string): void {
    this.showStatus(msg);
    if (!player) return;
    try { this.sendLocalBroadcastEvent(Events.adminMenuResult, { player, text: msg }); } catch {}
  }

  private setupTriggers() {
    this.setupHoldTrigger(this.props.resetGameTrigger);
    this.setupHoldTrigger(this.props.extraResetTrigger);

    this.setupAdminTrigger(this.props.endGameTrigger, "ENDING GAME...", (p) => {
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
    this.setupAdminTrigger(this.props.skipToWaveTrigger, "JUMPING TO WAVE...", (p) => {
      if (!this.isServer()) return;
      this.sendLocalBroadcastEvent(Events.requestWaveSkip, { player: p, targetWave: this.props.skipToWaveNumber });
    });

    this.setupAdminTrigger(this.props.resetSavedWaveTrigger, "WIPING SAVED WAVE...", (p) => this.resetSavedWave(p, p));
    this.setupAdminTrigger(this.props.resetKillsTrigger, "RESET KILLS", (p) => this.resetKills(p, p));
    this.setupAdminTrigger(this.props.resetHeadshotsTrigger, "RESET HEADSHOTS", (p) => this.resetHeadshots(p, p));
    this.setupAdminTrigger(this.props.globalResetTrigger, "GLOBAL RESET", (p) => this.globalReset(p));
    this.setupAdminTrigger(this.props.boostKillsTrigger, "ADD 1000 KILLS", (p) => this.boostKills(p, p));
    this.setupAdminTrigger(this.props.boostHeadshotsTrigger, "ADD 1000 HEADSHOTS", (p) => this.boostHeadshots(p, p));
    this.setupAdminTrigger(this.props.boostAmmoTrigger, "ADD 1000 AMMO", (p) => this.boostAmmo(p, p));
    this.setupAdminTrigger(this.props.boostHealthTrigger, "FULL HEALTH", (p) => this.boostHealth(p, p));
    this.setupAdminTrigger(this.props.boostSpeedTrigger, "SPEED 2:00", (p) => this.boostSpeed(p, p, false));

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

  private setupAdminTrigger(trigger: hz.Entity | undefined, msg: string, action: (p: hz.Player) => void) {
    if (!trigger) return;
    this.connectCodeBlockEvent(trigger, hz.CodeBlockEvents.OnPlayerEnterTrigger, (player: hz.Player) => {
      if (!AccessControl.canRunAdminCommands(this.world, player, this.entity)) {
        this.showStatus("❌ ADMIN ONLY");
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
      if (!AccessControl.canRunAdminCommands(this.world, player, this.entity)) {
        this.showStatus("❌ ADMIN ONLY");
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
    if (!AccessControl.canRunAdminCommands(this.world, admin, this.entity)) return;
    let playerName = "Admin";
    try { playerName = admin.name.get(); } catch {}
    this.sendLocalBroadcastEvent(Events.requestGameReset, { player: admin, playerName });
  }

  private resetSavedWave(player: hz.Player, actor: hz.Player = player) {
    if (!this.isServer()) return;
    this.sendLocalBroadcastEvent(Events.clearSavedWaves, { player, actor });
    this.report(actor, `Saved wave wiped for ${player.name.get()}`);
    console.log(`[GameAdmin] Saved wave wipe requested for ${player.name.get()}`);
  }

  private resetKills(player: hz.Player, actor: hz.Player = player) {
    try {
      PersistenceManager.resetKillsOnly(this.world, player);
      this.report(actor, `Kills reset for ${player.name.get()}`);
    } catch (e) {
      this.report(actor, "Error resetting kills");
    }
  }

  private resetHeadshots(player: hz.Player, actor: hz.Player = player) {
    try {
      PersistenceManager.resetHeadshotsOnly(this.world, player);
      this.report(actor, `Headshots reset for ${player.name.get()}`);
    } catch (e) {
      this.report(actor, "Error resetting headshots");
    }
  }

  private async boostKills(player: hz.Player, actor: hz.Player = player) {
    try {
      const current = await this.world.persistentStorage.getPlayerVariable<number>(player, GameConfig.KILLS_KEY) ?? 0;
      const newKills = current + 1000;
      this.world.persistentStorage.setPlayerVariable(player, GameConfig.KILLS_KEY, newKills);
      this.world.leaderboards.setScoreForPlayer(GameConfig.LEADERBOARD_KILLS, player, newKills, true);
      this.report(actor, `+1000 Kills for ${player.name.get()}. Total: ${newKills}`);
    } catch (e) {
      this.report(actor, "Error adding kills");
    }
  }

  private async boostHeadshots(player: hz.Player, actor: hz.Player = player) {
    try {
      const current = await this.world.persistentStorage.getPlayerVariable<number>(player, GameConfig.HEADSHOTS_KEY) ?? 0;
      const newHS = current + 1000;
      this.world.persistentStorage.setPlayerVariable(player, GameConfig.HEADSHOTS_KEY, newHS);
      this.world.leaderboards.setScoreForPlayer(GameConfig.LEADERBOARD_HEADSHOTS, player, newHS, true);
      this.report(actor, `+1000 Headshots for ${player.name.get()}. Total: ${newHS}`);
    } catch (e) {
      this.report(actor, "Error adding headshots");
    }
  }

  private boostAmmo(player: hz.Player, actor: hz.Player = player) {
    try {
      this.sendNetworkEvent(player, Events.fillGun, {});
      this.report(actor, `+1000 Ammo for ${player.name.get()}`);
    } catch (e) {
      this.report(actor, "Error adding ammo");
    }
  }

  private boostHealth(player: hz.Player, actor: hz.Player = player) {
    try {
      if (!this.isServer()) return;
      this.sendLocalBroadcastEvent(Events.adminHeal, { player, actor });
      this.report(actor, `Full health for ${player.name.get()}`);
    } catch (e) {
      this.report(actor, "Error filling health");
    }
  }

  private readGravity(player: hz.Player): number {
    const stored = this.playerGravity.get(player.id);
    if (typeof stored === 'number' && stored > 0) return stored;
    try {
      const live = player.gravity.get();
      if (typeof live === 'number' && live > 0) return live;
    } catch {}
    return this.defaultGravity;
  }

  private readJumpSpeed(player: hz.Player): number {
    const stored = this.playerJumpSpeed.get(player.id);
    if (typeof stored === 'number' && stored > 0) return stored;
    return this.defaultJumpSpeed;
  }

  private changeGravity(player: hz.Player, actor: hz.Player, delta: number): void {
    const current = this.readGravity(player);
    const nextGrav = Math.max(this.minGravity, Math.min(this.maxGravity, current + delta));
    let nextJump = this.defaultJumpSpeed;
    if (nextGrav < this.defaultGravity - 0.05) {
      const jumpDelta = delta < 0 ? 1.2 : -1.2;
      nextJump = Math.max(this.defaultJumpSpeed, Math.min(this.maxJumpSpeed, this.readJumpSpeed(player) + jumpDelta));
    }
    if (Math.abs(nextGrav - current) < 0.05) {
      this.report(actor, (delta < 0 ? 'Gravity already low for ' : 'Gravity already high for ') + player.name.get());
      return;
    }
    try {
      player.gravity.set(nextGrav);
      player.jumpSpeed.set(nextJump);
      this.playerGravity.set(player.id, nextGrav);
      this.playerJumpSpeed.set(player.id, nextJump);
      const label = delta < 0 ? 'Low gravity' : 'Higher gravity';
      this.report(actor, label + ' for ' + player.name.get() + ' (' + nextGrav.toFixed(1) + ')');
      try { showCallout(this.world, player, delta < 0 ? 'LOW GRAVITY' : 'GRAVITY UP', 2, 'info'); } catch {}
    } catch {
      this.report(actor, 'Could not change gravity');
    }
  }

  private resetPlayerGravity(player: hz.Player): void {
    try { player.gravity.set(this.defaultGravity); } catch {}
    try { player.jumpSpeed.set(this.defaultJumpSpeed); } catch {}
    this.playerGravity.delete(player.id);
    this.playerJumpSpeed.delete(player.id);
  }

  private boostSpeed(player: hz.Player, actor: hz.Player = player, immediate: boolean = false) {
    try {
      if (!this.isServer()) return;
      this.sendLocalBroadcastEvent(Events.adminSpeedArm, { player, actor, immediate });
      this.report(actor, immediate ? `Speed for ${player.name.get()}` : `Speed in 10s for ${player.name.get()}`);
    } catch (e) {
      this.report(actor, "Error boosting speed");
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
      this.report(player, `Wiped ${wiped} online players. Offline players wipe on next join.`);
    } catch (e) {
      this.report(player, "Error wiping players");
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
