import * as hz from 'horizon/core';
import { Events } from 'Events';
import { registerTransientEntityUpdate, unregisterTransientEntityUpdate } from 'TransientEntityUpdateHub';
import { showCallout } from 'Callouts';

const SPEED_PICKUP_TICK_MS = 100;
const SPEED_PICKUP_PROXIMITY_CHECK_MS = 200;
const PICKUP_RANGE_SQ = 4;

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
    this.hideVisible(this.entity);

    this.grantSpeed(player);
    try {
      this.sendNetworkBroadcastEvent(Events.requestSpeedBoost, { player });
    } catch {}
    if (this.isServer()) {
      this.sendLocalBroadcastEvent(Events.speedPickedUp, { player });
    }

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
    this.vanish();
  }

  /** Every machine hides its own copy. The server also deletes every spawned piece. */
  private onDespawnRequest(data: { id: string }): void {
    if (!this.treeHasId(this.entity, data.id)) return;
    this.vanish();
  }

  /** The person who walked into it sets their own speed. The server popup is a backup. */
  private grantSpeed(player: hz.Player): void {
    let local: hz.Player | null = null;
    try { local = this.world.getLocalPlayer(); } catch { return; }
    if (!local || local.id !== player.id) return;
    try {
      local.locomotionSpeed.set(8);
      local.sprintMultiplier.set(1.8);
      showCallout(this.world, local, "SPEED  2:00", 2, 'speed');
      console.log("[SpeedPickup] Speed on for " + local.name.get());
    } catch (e) {
      console.warn("[SpeedPickup] Speed boost failed", e);
    }
  }

  private despawn(): void {
    this.vanish();
  }

  /** Hide the mesh on this screen. The server unloads the whole ball, collider included. */
  private vanish(): void {
    if (this.isDespawning) {
      this.hideVisible(this.entity);
      return;
    }
    this.isCollected = true;
    this.isDespawning = true;
    this.hideVisible(this.entity);
    try {
      if (this.props.trigger && this.props.trigger.isValidReference.get()) {
        this.props.trigger.collidable.set(false);
      }
    } catch {}
  }

  private hideVisible(entity: hz.Entity): void {
    if (this.isCollider(entity)) return;
    try { entity.visible.set(false); } catch {}
    let kids: hz.Entity[] = [];
    try { kids = entity.children.get(); } catch {}
    if (kids.length === 0) {
      try { entity.scale.set(new hz.Vec3(0.001, 0.001, 0.001)); } catch {}
      return;
    }
    for (let i = 0; i < kids.length; i++) this.hideVisible(kids[i]);
  }

  private isCollider(entity: hz.Entity): boolean {
    try { return entity.name.get().indexOf("UCX") === 0; } catch { return false; }
  }

  private treeHasId(entity: hz.Entity, id: string): boolean {
    try {
      if (entity.id.toString() === id) return true;
    } catch { return false; }
    try {
      const kids = entity.children.get();
      for (let i = 0; i < kids.length; i++) {
        if (this.treeHasId(kids[i], id)) return true;
      }
    } catch {}
    return false;
  }

  private onTick(): void {
    if (this.isCollected) return;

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

    let player: hz.Player | null = null;
    try { player = this.world.getLocalPlayer(); } catch { return; }
    if (!player) return;
    try {
      if (player.id === this.world.getServerPlayer().id) return;
    } catch {}
    if (this.nearPlayer(player, posB)) this.onPlayerEnter(player);
  }

  /** The gold mesh, the trigger, and the group pivot are not always the same spot. */
  private nearPlayer(player: hz.Player, rootPos: hz.Vec3): boolean {
    const spots: hz.Vec3[] = [rootPos];
    try {
      if (this.props.trigger && this.props.trigger.isValidReference.get()) {
        spots.push(this.props.trigger.position.get());
      }
    } catch {}
    try {
      const kids = this.entity.children.get();
      for (let i = 0; i < kids.length; i++) spots.push(kids[i].position.get());
    } catch {}
    let posA: hz.Vec3;
    try { posA = player.position.get(); } catch { return false; }
    for (let i = 0; i < spots.length; i++) {
      const posB = spots[i];
      const dx = posA.x - posB.x;
      const dy = posA.y - posB.y;
      const dz = posA.z - posB.z;
      if ((dx * dx + dy * dy + dz * dz) < PICKUP_RANGE_SQ) return true;
    }
    return false;
  }
}

hz.Component.register(SpeedPickup);
