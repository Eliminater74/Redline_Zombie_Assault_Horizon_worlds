import * as hz from 'horizon/core';
import { showCallout, CalloutKind } from 'Callouts';

export type SpeedHost = {
  world: hz.World;
  async: {
    setTimeout(fn: () => void, ms: number): number;
    clearTimeout(id: number): void;
    setInterval(fn: () => void, ms: number): number;
    clearInterval(id: number): void;
  };
  pendingTimers: number[];
  sendSpeed(player: hz.Player, boosted: boolean, seconds: number): void;
};

/** Walk-speed boosts, including the admin countdown before the boost starts. */
export class PlayerSpeed {
  private speedTimers = new Map<number, number>();
  private speedBoostEnds = new Map<number, number>();
  private speedArmTimers = new Map<number, number>();
  private readonly normalMoveSpeed = 4.5;
  private readonly boostedMoveSpeed = 8;
  private readonly speedBoostSeconds = 120;

  constructor(private host: SpeedHost) {}

  startBoost(player: hz.Player, popup: string, durationMs: number = this.speedBoostSeconds * 1000, announce: boolean = true): void {
    try {
      if (!player.isValidReference.get()) return;
    } catch { return; }
    this.speedBoostEnds.set(player.id, Date.now() + durationMs);
    this.applyMoveSpeed(player, true);
    const kind: CalloutKind = popup.indexOf('BOSS') === 0 ? 'boss' : 'speed';
    if (announce) showCallout(this.host.world, player, popup, 3, kind);
    try { console.log(`[PlayerManager] Speed boost on for ${player.name.get()}`); } catch {}
    const existing = this.speedTimers.get(player.id);
    if (existing !== undefined) this.host.async.clearTimeout(existing);
    const timer = this.host.async.setTimeout(() => {
      this.speedTimers.delete(player.id);
      this.speedBoostEnds.delete(player.id);
      try {
        if (player.isValidReference.get()) {
          this.applyMoveSpeed(player, false);
          showCallout(this.host.world, player, "Speed wore off", 2, 'info');
        }
      } catch {}
    }, durationMs);
    this.speedTimers.set(player.id, timer);
  }

  armAdminBoost(player: hz.Player, immediate: boolean): void {
    if (immediate) {
      this.clearArm(player.id);
      this.startBoost(player, "SPEED  2:00");
      this.reapplySoon(player);
      return;
    }
    this.clearArm(player.id);
    let left = 10;
    showCallout(this.host.world, player, "SPEED IN 10", 1, 'info');
    const timer = this.host.async.setInterval(() => {
      try {
        if (!player.isValidReference.get()) {
          this.clearArm(player.id);
          return;
        }
      } catch {
        this.clearArm(player.id);
        return;
      }
      left--;
      if (left > 0) {
        showCallout(this.host.world, player, "SPEED IN " + left, 1, 'info');
        return;
      }
      this.clearArm(player.id);
      this.startBoost(player, "SPEED  2:00");
      this.reapplySoon(player);
    }, 1000);
    this.speedArmTimers.set(player.id, timer);
  }

  applyMoveSpeed(player: hz.Player, boosted: boolean): void {
    const walk = boosted ? this.boostedMoveSpeed : this.normalMoveSpeed;
    const sprint = boosted ? 1.8 : 1;
    try {
      player.locomotionSpeed.set(walk);
      player.sprintMultiplier.set(sprint);
    } catch (e) {
      console.warn("[PlayerManager] Speed boost failed", e);
    }
    let seconds = 0;
    if (boosted) {
      const endsAt = this.speedBoostEnds.get(player.id);
      const leftMs = endsAt !== undefined ? endsAt - Date.now() : this.speedBoostSeconds * 1000;
      seconds = Math.max(1, Math.ceil(leftMs / 1000));
    }
    try {
      this.host.sendSpeed(player, boosted, seconds);
    } catch (e) {
      console.warn("[PlayerManager] Speed boost event failed", e);
    }
  }

  clearArm(playerId: number): void {
    const timer = this.speedArmTimers.get(playerId);
    if (timer === undefined) return;
    this.host.async.clearInterval(timer);
    this.speedArmTimers.delete(playerId);
  }

  clearTimer(playerId: number): void {
    const timer = this.speedTimers.get(playerId);
    if (timer !== undefined) this.host.async.clearTimeout(timer);
    this.speedTimers.delete(playerId);
    this.speedBoostEnds.delete(playerId);
  }

  clearAll(): void {
    this.speedArmTimers.forEach(timer => this.host.async.clearInterval(timer));
    this.speedArmTimers.clear();
    this.speedTimers.forEach(timer => this.host.async.clearTimeout(timer));
    this.speedTimers.clear();
    this.speedBoostEnds.clear();
  }

  private reapplySoon(player: hz.Player): void {
    this.host.pendingTimers.push(this.host.async.setTimeout(() => this.applyMoveSpeed(player, true), 2000));
    this.host.pendingTimers.push(this.host.async.setTimeout(() => this.applyMoveSpeed(player, true), 4000));
  }
}
