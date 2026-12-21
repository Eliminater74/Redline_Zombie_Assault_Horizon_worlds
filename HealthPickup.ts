import * as hz from 'horizon/core';
import { Events } from 'Events';
import { registerTransientEntityUpdate, unregisterTransientEntityUpdate } from 'TransientEntityUpdateHub';
import { showCallout } from 'Callouts';

const HEALTH_PICKUP_TICK_MS = 100;

class HealthPickup extends hz.Component<typeof HealthPickup> {
  static propsDefinition = {
    trigger: { type: hz.PropTypes.Entity }, // Optional: Link specific trigger if needed
    pickupSFX: { type: hz.PropTypes.Entity }, 
    // BALANCE: was 2 (10% of 20 HP). 4 gives 20% health back.
    healAmount: { type: hz.PropTypes.Number, default: 4 },
  };

  private isCollected = false;
  private static readonly TICK_DT = 0.1;

  start(): void {
    const targetTrigger = this.props.trigger ?? this.entity;

    this.connectCodeBlockEvent(
      targetTrigger,
      hz.CodeBlockEvents.OnPlayerEnterTrigger,
      this.onPlayerEnter.bind(this)
    );

    // HORIZON PERFORMANCE OPTIMIZATION: Use the shared transient entity tick hub
    // so health drops don't each create their own interval.
    registerTransientEntityUpdate(this.entity.id.toString(), this, HEALTH_PICKUP_TICK_MS, this.onTick.bind(this));
  }

  // HORIZON BUG WORKAROUND: Timer/Interval race conditions after destroy — cancel in cleanup().
  cleanup(): void {
    unregisterTransientEntityUpdate(this.entity.id.toString());
  }

  private onPlayerEnter(player: hz.Player): void {
    if (this.isCollected) return;
    this.isCollected = true;

    // BUG FIX: Health is stored on the server. A local event only reached the
    // machine that owns this trigger, so phone players often missed the heal.
    // Ask the server to heal the player instead.
    const amount = Math.max(1, Math.min(4, Math.round(this.props.healAmount ?? 4)));
    let onServer = false;
    try { onServer = this.entity.owner.get().id === this.world.getServerPlayer().id; } catch {}
    if (onServer) {
      this.sendLocalBroadcastEvent(Events.healPlayer, { amount, player });
    } else {
      this.sendNetworkBroadcastEvent(Events.requestHeal, { amount, player });
    }
    try { showCallout(this.world, player, "+HEALTH", 1, 'heal'); } catch {}

    if (this.props.pickupSFX) {
        const audio = this.props.pickupSFX.as(hz.AudioGizmo);
        if (audio) {
          // HORIZON BUG WORKAROUND: Audio double-play — always stop before play on AudioGizmo.
          audio.stop();
          audio.play();
        }
    }

    this.world.deleteAsset(this.entity);
  }

  private onTick(): void {
    if (this.isCollected) return;

    try {
        if (!this.entity.isValidReference.get()) return;
    } catch (e) { return; }

    const rotChange = hz.Quaternion.fromAxisAngle(hz.Vec3.up, HealthPickup.TICK_DT * 2);
    this.entity.rotation.set(this.entity.rotation.get().mul(rotChange));
  }
}

hz.Component.register(HealthPickup);
