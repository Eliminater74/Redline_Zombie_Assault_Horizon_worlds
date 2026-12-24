import * as hz from 'horizon/core';
import { Events } from 'Events';
import { isZombieRegistered } from 'ZombieUpdateManager';

const damage: number = 100
const hitDelay: number = 1

class Knife extends hz.Component<typeof Knife> {
  static propsDefinition = {
    trigger: {type: hz.PropTypes.Entity},
    hitSFX: {type: hz.PropTypes.Entity}
  };

  owner!: hz.Player;
  canHit: boolean = true;
  private hitSeq = 0;
  // BUG FIX: Store handle so cleanup() can cancel an in-flight cooldown when the knife is despawned.
  private hitCooldownTimer: number | null = null;
  private equipTimers: number[] = [];
  private released = false;
  private aimLocked = false;

  preStart(): void {
    // Safety check for owner
    const owner = this.entity.owner.get();
    if (owner) this.owner = owner;

    this.connectCodeBlockEvent(this.entity, hz.CodeBlockEvents.OnGrabEnd, this.letGo.bind(this));
    
    if(this.props.trigger)
      this.connectCodeBlockEvent(this.props.trigger, hz.CodeBlockEvents.OnEntityEnterTrigger, this.hitZombie.bind(this))
  }

  // HORIZON BUG WORKAROUND: Timer/Interval race conditions after destroy — cancel all timers in cleanup().
  cleanup(): void {
    if (this.hitCooldownTimer !== null) {
      this.async.clearTimeout(this.hitCooldownTimer);
      this.hitCooldownTimer = null;
    }
    this.equipTimers.forEach(timer => this.async.clearTimeout(timer));
    this.equipTimers = [];
  }

  start() {
    if (!this.owner) return;

    // --- SAFETY FIX START ---
    // Prevents crash if the knife is sitting in the world (owned by Server)
    const serverId = this.world.getServerPlayer().id;
    if (this.owner.id === serverId) return; 
    // --- SAFETY FIX END ---

    this.ownership(this.owner);
    this.connectNetworkBroadcastEvent(Events.adminAiming, this.onAdminAiming.bind(this));
    
    if (this.isLocal()) {
      this.tryForceHold(1);
    }
  }

  private onAdminAiming(data: { playerId: number, aiming: boolean }): void {
    if (!this.owner || data.playerId !== this.owner.id) return;
    this.aimLocked = !!data.aiming;
    try {
      const grabbable = this.entity.as(hz.GrabbableEntity);
      if (!grabbable) return;
      if (this.aimLocked) grabbable.setWhoCanGrab([]);
      else grabbable.setWhoCanGrab([this.owner]);
    } catch {}
  }

  // HORIZON BUG WORKAROUND: forceHold fails intermittently when the player
  // spawns, and .as(GrabbableEntity) can return null. Retry, then leave the
  // knife grabbable. Stop once the player has let go so a retry cannot
  // yank it back into the hand.
  private tryForceHold(attempt: number): void {
    if (!this.isLocal() || this.released || !this.owner || this.aimLocked) return;
    let ok = false;
    try {
      const grabbable = this.entity.as(hz.GrabbableEntity);
      if (grabbable) {
        grabbable.setWhoCanGrab([this.owner]);
        grabbable.forceHold(this.owner, hz.Handedness.Left, true);
        ok = true;
      }
    } catch (e) {
      console.warn(`[Knife] forceHold attempt ${attempt} failed: ${e}`);
    }
    // forceHold often fails without throwing on player spawn. Keep trying
    // until the player lets go or the attempts run out.
    if (this.released) return;
    if (attempt < 5) {
      const timer = this.async.setTimeout(() => {
        const idx = this.equipTimers.indexOf(timer);
        if (idx > -1) this.equipTimers.splice(idx, 1);
        this.tryForceHold(attempt + 1);
      }, 300);
      this.equipTimers.push(timer);
      return;
    }
    if (!ok) {
      console.warn('[Knife] forceHold failed after 5 tries; knife stays grabbable.');
    }
  }

  ownership(owner: hz.Player){ 
    this.props.trigger?.owner.set(owner)
  }

  letGo(){
    this.released = true;
    if (!this.owner) return;
    const attachable = this.entity.as(hz.AttachableEntity);
    if (!attachable) return;
    try {
      attachable.attachToPlayer(this.owner, hz.AttachablePlayerAnchor.Torso);
    } catch (e) {
      console.warn(`[Knife] Reattach failed: ${e}`);
    }
  }

  hitZombie(zombie: hz.Entity){ 
    if(!this.canHit) return
    // BUG FIX: The trigger fires for players, pickups and props too.
    // Only send damage to a live zombie in the shared zombie registry.
    try {
      if (!zombie || !isZombieRegistered(zombie.id)) return;
    } catch (e) { return; }

    if (!this.owner) return;
    let hitPos: hz.Vec3 | undefined;
    try { hitPos = zombie.position.get(); } catch { hitPos = undefined; }
    this.sendNetworkEvent(zombie, Events.hitZombie, {
      damage,
      instigator: this.owner,
      hitPos,
      seq: ++this.hitSeq,
      source: 'knife',
    })
    
    if(this.props.hitSFX) {
      const hitAudio = this.props.hitSFX.as(hz.AudioGizmo);
      if (hitAudio) {
        // HORIZON BUG WORKAROUND: Audio double-play — always stop before play on AudioGizmo.
        hitAudio.stop();
        hitAudio.play();
      }
    }
    
    this.canHit = false;

    this.hitCooldownTimer = this.async.setTimeout(() => {
      this.hitCooldownTimer = null;
      this.canHit = true;
    }, hitDelay * 1000);
  }

  isLocal(): boolean { 
    if (!this.owner) return false;
    return (this.owner.id != this.world.getServerPlayer().id);
  }

  webAndMobile(): boolean { 
    if (!this.isLocal())
      return false
    return this.owner.deviceType.get() !== hz.PlayerDeviceType.VR
  }
}
hz.Component.register(Knife);