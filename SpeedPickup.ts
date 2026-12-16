import * as hz from 'horizon/core';
import { Events } from 'Events';
import { registerTransientEntityUpdate, unregisterTransientEntityUpdate } from 'TransientEntityUpdateHub';

const SPEED_PICKUP_TICK_MS = 100;
const SPEED_PICKUP_PROXIMITY_CHECK_MS = 200;
const PICKUP_RANGE_SQ = 2.25;

/**
 * Attach this script to the object you want players to grab.
 * Assign that object as an asset on Wave Manager → speedDrop.
 * Walking into it, the same way as ammo, grants a speed boost.
 */
class SpeedPickup extends hz.Component<typeof SpeedPickup> {
  static propsDefinition = {
    trigger: { type: hz.PropTypes.Entity },
    pickupSFX: { type: hz.PropTypes.Entity },
  };

  private waveCount = 0;
  private isCollected = false;
  private isDespawning = false;
  private lastDistanceCheck = 0;
  private visTimers: number[] = [];

  private isServer(): boolean {
    try {
      if (!this.entity.isValidReference.get()) return false;
      return this.entity.owner.get().id === this.world.getServerPlayer().id;
    } catch (e) { return false; }
  }

  start(): void {
    try { this.entity.visible.set(true); } catch {}

    const targetTrigger = this.props.trigger ?? this.entity;
    this.connectCodeBlockEvent(
      targetTrigger,
      hz.CodeBlockEvents.OnPlayerEnterTrigger,
      this.onPlayerEnter.bind(this)
    );

    this.connectNetworkBroadcastEvent(Events.endGame, this.despawn.bind(this));
    this.connectNetworkBroadcastEvent(Events.despawnSpeed, this.onDespawnRequest.bind(this));
    this.connectLocalBroadcastEvent(Events.newWave, this.onNewWave.bind(this));

    registerTransientEntityUpdate(this.entity.id.toString(), this, SPEED_PICKUP_TICK_MS, this.onTick.bind(this));
  }

  cleanup(): void {
    unregisterTransientEntityUpdate(this.entity.id.toString());
    this.visTimers.forEach(t => this.async.clearTimeout(t));
    this.visTimers = [];
  }

  private onNewWave(_data: { wave: number }): void {
    if (++this.waveCount >= 2) {
      this.despawn();
    }
  }

  private onPlayerEnter(player: hz.Player): void {
    if (this.isCollected || this.isDespawning) return;
    try {
      if (player.id === this.world.getServerPlayer().id) return;
    } catch {}
    this.isCollected = true;

    this.grantSpeed(player);
    try {
      this.sendNetworkBroadcastEvent(Events.requestSpeedBoost, { player });
    } catch {}
    if (this.isServer()) {
      this.sendLocalBroadcastEvent(Events.speedPickedUp, { player });
    }

    try {
      if (this.entity.isValidReference.get()) this.entity.visible.set(false);
    } catch {}

    try {
      if (this.props.trigger && this.props.trigger.isValidReference.get()) {
        this.props.trigger.collidable.set(false);
      }
    } catch {}

    try {
      if (this.props.pickupSFX) {
        const audio = this.props.pickupSFX.as(hz.AudioGizmo);
        if (audio) {
          audio.stop();
          audio.play();
        }
      }
    } catch {}

    let at = hz.Vec3.zero;
    try { at = this.entity.position.get(); } catch {}
    try {
      this.sendNetworkBroadcastEvent(Events.despawnSpeed, {
        id: this.entity.id.toString(),
        x: at.x,
        y: at.y,
        z: at.z,
      });
    } catch {}
    this.despawn();
  }

  /** Ammo does this too. The grabber's client was hiding the ball only for themselves. */
  private onDespawnRequest(data: { id: string }): void {
    try {
      if (!this.entity.isValidReference.get()) return;
      if (data.id !== this.entity.id.toString()) return;
    } catch { return; }
    this.despawn();
  }

  /** The person who walked into it sets their own speed. The server popup is a backup. */
  private grantSpeed(player: hz.Player): void {
    let local: hz.Player | null = null;
    try { local = this.world.getLocalPlayer(); } catch { return; }
    if (!local || local.id !== player.id) return;
    try {
      local.locomotionSpeed.set(8);
      local.sprintMultiplier.set(1.8);
      this.world.ui.showPopupForPlayer(local, "SPEED  2:00", 2);
      console.log("[SpeedPickup] Speed on for " + local.name.get());
    } catch (e) {
      console.warn("[SpeedPickup] Speed boost failed", e);
    }
  }

  private despawn(): void {
    if (this.isDespawning) return;
    this.isDespawning = true;
    this.isCollected = true;

    this.hideAll(this.entity);
  }

  private hideAll(entity: hz.Entity): void {
    try { entity.visible.set(false); } catch {}
    try {
      const kids = entity.children.get();
      for (let i = 0; i < kids.length; i++) this.hideAll(kids[i]);
    } catch {}
  }

  private onTick(): void {
    if (this.isCollected || !this.isServer()) return;

    try {
      if (!this.entity.isValidReference.get()) return;
    } catch { return; }

    const now = Date.now();
    if (now - this.lastDistanceCheck < SPEED_PICKUP_PROXIMITY_CHECK_MS) return;
    this.lastDistanceCheck = now;

    let posB: hz.Vec3;
    try {
      posB = this.entity.position.get();
    } catch { return; }

    const players = this.world.getPlayers();
    for (let i = 0; i < players.length; i++) {
      const player = players[i];
      try {
        if (player.id === this.world.getServerPlayer().id) continue;
        const posA = player.position.get();
        const dx = posA.x - posB.x;
        const dy = posA.y - posB.y;
        const dz = posA.z - posB.z;
        if ((dx * dx + dy * dy + dz * dz) < PICKUP_RANGE_SQ) {
          this.onPlayerEnter(player);
          return;
        }
      } catch {}
    }
  }
}

hz.Component.register(SpeedPickup);
