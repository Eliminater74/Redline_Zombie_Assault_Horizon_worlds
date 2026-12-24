import * as hz from 'horizon/core';
import { Events } from 'Events';
import LocalCamera from 'horizon/camera';
import { WeaponConfig, DefaultWeapon, WeaponData } from 'WeaponConfig';
import { showCallout } from 'Callouts';
import { getZombieAimPoints, isZombieRegistered } from 'ZombieUpdateManager';

// ----------------------------
// INTERNAL TYPES
// ----------------------------
type GunState = {
  ammo: number;
};

const hideLine = new hz.CodeBlockEvent<[]>('hideLine', []);

// ----------------------------
//  GUN CONTROLLER
// ----------------------------
export class GunController extends hz.Component<typeof GunController> {
  static propsDefinition = {
    weaponId: { type: hz.PropTypes.Number, default: 3 },

    rayBullet:  { type: hz.PropTypes.Entity },
    shootSFX:   { type: hz.PropTypes.Entity },
    dryFireSFX: { type: hz.PropTypes.Entity },
    reloadSFX:  { type: hz.PropTypes.Entity },
    muzzleFlare:{ type: hz.PropTypes.Entity },
    bulletLine: { type: hz.PropTypes.Entity },
    hitVFX:     { type: hz.PropTypes.Entity },
    shellEject: { type: hz.PropTypes.Entity },
    pickupSFX:  { type: hz.PropTypes.Entity },

    knife:      { type: hz.PropTypes.Entity },
  };

  // -----------------------------------
  owner!: hz.Player;
  private ownerValid = false; // Track if owner is still in world
  // HORIZON BUG WORKAROUND: Timer/Interval race conditions after destroy — store handle to cancel in cleanup().
  private handshakeTimer: number | null = null;
  private reloadTimer: number | null = null;
  private autoFireInterval: number | null = null;
  private equipTimers: number[] = [];
  private shotSeq = 0;
  // Ammo in the magazine before a reload starts (ammo becomes -1 during reload).
  private ammoBeforeReload = 0;
  // Throttle for the OUT OF AMMO callout.
  private outOfAmmoWarnAt = 0;
  // Throttle for the low ammo callout at wave clear.
  private lowAmmoWarnAt = 0;
  // Accuracy tracking for the stats panel.
  private shotsFired = 0;
  private shotsHit = 0;

  ammo = 0;
  totalAmmo = 0;

  firing = false;
  holding = false;
  // True only while a VR hand is actually gripping the gun.
  // Mobile and desktop stay armed without this, so attach retries can finish.
  private physicallyHeld = false;
  private shootConnected = false;
  private reloadConnected = false;
  private nextShotAllowedAt = 0;
  private aimLocked = false;

  handedness = true;
  weapon!: WeaponData;

  shootButton!: hz.PlayerInput;
  reloadButton!: hz.PlayerInput;

  // -----------------------------------
  receiveOwnership(state: GunState | null, from: hz.Player) {
    if (from.id === this.world.getServerPlayer().id) return;
    this.totalAmmo = state?.ammo ?? this.weapon.totalAmmo;
  }

  transferOwnership(): GunState {
    return { ammo: this.totalAmmo };
  }

  // -----------------------------------
  preStart() {
    this.owner = this.entity.owner.get();

    this.connectCodeBlockEvent(this.entity, hz.CodeBlockEvents.OnGrabStart, this.grab.bind(this));
    this.connectCodeBlockEvent(this.entity, hz.CodeBlockEvents.OnGrabEnd,   this.letGo.bind(this));

    this.connectCodeBlockEvent(this.entity, hideLine, this.hideLine.bind(this));

    // ❗ DO NOT connect network events here (owner not yet valid)
    // They are moved into start()
    this.weapon = WeaponConfig.get(this.props.weaponId) ?? DefaultWeapon;
  }

  // -----------------------------------
  start() {
    this.owner = this.entity.owner.get(); // Now it's the REAL player

    // Safety: Don't initialize if owner is server (Wait for Event)
    if (this.owner.id === this.world.getServerPlayer().id) {
       // 1. Listen for the response
       this.connectNetworkEvent(this.entity, Events.initializeWeapon, (data: { player: hz.Player }) => {
           this.owner = data.player; // Force update owner
           this.initializeForPlayer();
       });

       // 2. Request ownership (Retry every 1s until initialized)
       this.handshakeTimer = this.async.setInterval(() => {
           if (this.ownerValid) {
               if (this.handshakeTimer !== null) {
                   this.async.clearInterval(this.handshakeTimer);
                   this.handshakeTimer = null;
               }
               return;
           }
           this.sendNetworkEvent(this.world.getServerPlayer(), Events.requestWeaponInit, { requestor: this.world.getLocalPlayer() });
       }, 1000);
       
       return;
    }

    // Server-Side: Listen for requests from clients (or if local on server)
    this.connectNetworkEvent(this.entity, Events.requestWeaponInit, this.checkOwnershipAndInit.bind(this));

    this.initializeForPlayer();
  }

  // SERVER: Responds to client handshake
  private checkOwnershipAndInit(data: { requestor: hz.Player }) {
      // If WE (the server script) know the owner is the requestor, tell them!
      if (this.owner && this.owner.id === data.requestor.id) {
          this.sendNetworkEvent(data.requestor, Events.initializeWeapon, { player: this.owner });
      }
  }

  // Core initialization logic
  private initializeForPlayer(): void {
    // Mark owner as valid
    this.ownerValid = true;

    // Now it's safe to bind network events
    this.connectNetworkEvent(this.owner, Events.giveAmmo, this.giveAmmo.bind(this));
    this.connectNetworkEvent(this.owner, Events.fillGun, this.adminBoostAmmo.bind(this));
    this.connectNetworkEvent(this.owner, Events.refillGun, this.refillAmmo.bind(this));
    this.connectNetworkBroadcastEvent(Events.adminAiming, this.onAdminAiming.bind(this));
    this.connectNetworkEvent(this.owner, Events.applySpeedBoost, (data: { boosted: boolean, seconds?: number }) => {
      try {
        this.owner.locomotionSpeed.set(data.boosted ? 8 : 4.5);
        this.owner.sprintMultiplier.set(data.boosted ? 1.8 : 1);
      } catch (e) {
        console.warn("[Gun] Speed boost failed", e);
      }
    });
    this.connectNetworkBroadcastEvent(Events.startGame, this.fullAmmo.bind(this));
    // Low ammo reminder when a wave is cleared and the next one is about to start.
    this.connectNetworkBroadcastEvent(Events.waveComplete, this.warnLowAmmoForNextWave.bind(this));

    this.ammo = this.weapon.magSize;
    this.totalAmmo = this.weapon.totalAmmo;

    this.ownership(this.owner);

    if (this.isLocal()) {
      this.tryAttachToOwner(1);
      this.sendHUD();
      // Phones and desktop have no hand grab. Arm fire and reload immediately.
      if (this.webAndMobile()) this.armScreenControls();
    }
  }

  private armScreenControls(): void {
    if (!this.webAndMobile() || !this.isOwnerValid()) return;
    this.holding = true;
    this.handedness = true;
    this.connectShoot();
    this.connectReload();
    // Phones have no melee button, so the knife is not attached on touch.
    // A held knife with no swing is dead weight on a phone.
  }

  // HORIZON BUG WORKAROUND: attachToPlayer (Force Hold) fails intermittently on
  // player spawn in published sessions, and .as() can return null. Retry a few
  // times. Stop if the player has already grabbed the gun so a late retry
  // cannot pull it back to the torso.
  private tryAttachToOwner(attempt: number): void {
    if (!this.isLocal() || !this.isOwnerValid() || this.physicallyHeld) return;
    let ok = false;
    try {
      const grabbable = this.entity.as(hz.GrabbableEntity);
      const attachable = this.entity.as(hz.AttachableEntity);
      if (grabbable && attachable) {
        grabbable.setWhoCanGrab(this.aimLocked ? [] : [this.owner]);
        attachable.attachToPlayer(this.owner, hz.AttachablePlayerAnchor.Torso);
        ok = true;
      }
    } catch (e) {
      console.warn(`[Gun] Attach attempt ${attempt} failed: ${e}`);
    }
    // Force Hold often fails without throwing. Keep trying until the player
    // grabs the gun or the attempts run out.
    if (this.physicallyHeld) return;
    if (attempt < 5) {
      const timer = this.async.setTimeout(() => {
        const idx = this.equipTimers.indexOf(timer);
        if (idx > -1) this.equipTimers.splice(idx, 1);
        this.tryAttachToOwner(attempt + 1);
      }, 300);
      this.equipTimers.push(timer);
      return;
    }
    if (!ok) {
      console.warn('[Gun] Attach failed after 5 tries; weapon stays grabbable.');
    }
  }

  // HORIZON BUG WORKAROUND: Timer/Interval race conditions after destroy — cancel all timers in cleanup().
  cleanup(): void {
    if (this.handshakeTimer !== null) {
      this.async.clearInterval(this.handshakeTimer);
      this.handshakeTimer = null;
    }
    if (this.reloadTimer !== null) {
      this.async.clearTimeout(this.reloadTimer);
      this.reloadTimer = null;
    }
    this.stopAutoFireLoop();
    this.equipTimers.forEach(timer => this.async.clearTimeout(timer));
    this.equipTimers = [];
  }

  // Check if owner is still valid
  private isOwnerValid(): boolean {
    if (!this.ownerValid) return false;
    if (!this.owner) return false;
    try {
      // Accessing properties on invalid player throws
      return this.owner.isValidReference?.get() ?? true;
    } catch {
      this.ownerValid = false;
      return false;
    }
  }

  // -----------------------------------
  private sendHUD() {
    if (!this.isLocal()) return;

    this.sendNetworkEvent(this.owner, Events.viewAmmo, {
      ammo: this.ammo,
      totalAmmo: this.totalAmmo,
      maxMag: this.weapon.magSize
    });
  }

  private onAdminAiming(data: { playerId: number, aiming: boolean }): void {
    if (!this.owner || data.playerId !== this.owner.id) return;
    this.aimLocked = !!data.aiming;
    this.applyGrabLock();
    if (this.aimLocked && this.physicallyHeld) this.letGo();
  }

  private applyGrabLock(): void {
    try {
      const grabbable = this.entity.as(hz.GrabbableEntity);
      if (!grabbable) return;
      if (this.aimLocked) grabbable.setWhoCanGrab([]);
      else if (this.isOwnerValid()) grabbable.setWhoCanGrab([this.owner]);
    } catch {}
  }

  // -----------------------------------
  ownership(player: hz.Player) {
    this.props.rayBullet?.owner.set(player);
    this.props.shootSFX?.owner.set(player);
    this.props.dryFireSFX?.owner.set(player);
    this.props.reloadSFX?.owner.set(player);
    this.props.muzzleFlare?.owner.set(player);
    this.props.hitVFX?.owner.set(player);
    this.props.bulletLine?.owner.set(player);
  }

  // -----------------------------------
  grab(isRight: boolean) {
    if (this.aimLocked) {
      this.letGo();
      return;
    }
    this.physicallyHeld = true;
    const attachable = this.entity.as(hz.AttachableEntity);
    if (attachable) {
      try { attachable.detach(); } catch (e) { console.warn(`[Gun] detach failed: ${e}`); }
    }
    this.handedness = isRight;
    this.holding = true;

    if (this.props.knife && this.isLocal() && this.owner.deviceType.get() === hz.PlayerDeviceType.Desktop) {
      const knife = this.props.knife.as(hz.GrabbableEntity);
      if (knife) {
        try { knife.forceHold(this.owner, hz.Handedness.Left, false); }
        catch (e) { console.warn(`[Gun] Knife forceHold failed: ${e}`); }
      }
    }

    this.connectShoot();
    this.connectReload();
  }

  letGo() {
    this.firing = false;
    this.stopAutoFireLoop();
    this.physicallyHeld = false;
    if (this.isOwnerValid()) {
      const attachable = this.entity.as(hz.AttachableEntity);
      if (attachable) {
        try { attachable.attachToPlayer(this.owner, hz.AttachablePlayerAnchor.Torso); }
        catch (e) { console.warn(`[Gun] Reattach failed: ${e}`); }
      }
    }
    // A phone tap can fire OnGrabEnd. Keep the on-screen fire button armed.
    if (this.webAndMobile()) {
      this.holding = true;
      this.armScreenControls();
      return;
    }
    this.holding = false;
  }

  // -----------------------------------
  connectShoot() {
    if (!this.isLocal() || this.shootConnected) return;
    this.shootConnected = true;

    const device = this.owner.deviceType.get();
    let input = device === hz.PlayerDeviceType.Mobile
      ? hz.PlayerInputAction.RightPrimary
      : (this.handedness ? hz.PlayerInputAction.RightTrigger : hz.PlayerInputAction.LeftTrigger);

    this.shootButton = hz.PlayerControls.connectLocalInput(input, hz.ButtonIcon.Fire, this);

    this.shootButton.registerCallback((_, down) => {
      if (!down) {
        this.firing = false;
        this.stopAutoFireLoop();
        return;
      }
      this.triggerDown();
    });
  }

  triggerDown() {
    if (this.aimLocked || !this.holding) return;

    this.firing = true; // Always enable auto-fire loop

    if (this.ammo > 0 && this.canFireNow()) {
      this.fire();
    }

    if (this.weapon.auto) {
      this.startAutoFireLoop();
      return;
    }

    if (this.ammo <= 0) {
        // HORIZON BUG WORKAROUND: Audio double-play — always stop before play on AudioGizmo.
        const dryFireAudio = this.props.dryFireSFX?.as(hz.AudioGizmo);
        if (dryFireAudio) { dryFireAudio.stop(); dryFireAudio.play({ fade: 0, players: [this.owner] }); }
        this.playHandHaptic(50, hz.HapticStrength.Medium, hz.HapticSharpness.Sharp);
        if (this.totalAmmo <= 0) this.warnOutOfAmmo();
    }
  }

  // -----------------------------------
  fire() {
    if (!this.isLocal()) return;
    if (!this.canFireNow()) return;

    this.nextShotAllowedAt = Date.now() + this.weapon.shootDelayS * 1000;
    // AMMO FIX: totalAmmo is the reserve. The magazine bullet is already in ammo.
    // Taking one from each double-counted the shot and gave free bullets on reload.
    this.ammo--;

    this.shotsFired++;
    this.sendHUD();
    this.rayBullet();
    this.sendAccuracy();

    if (this.ammo === 0 && this.totalAmmo > 0) this.pressReload();
    else if (this.ammo <= 0) this.warnOutOfAmmo();

    if (this.webAndMobile()) {
      this.owner.playAvatarGripPoseAnimationByName(hz.AvatarGripPoseAnimationNames.Fire);
    }

    // HORIZON BUG WORKAROUND: Audio double-play — always stop before play on AudioGizmo.
    const shootAudio = this.props.shootSFX?.as(hz.AudioGizmo);
    if (shootAudio) { shootAudio.stop(); shootAudio.play(); }
    this.props.muzzleFlare?.as(hz.ParticleGizmo)?.play();
    this.props.shellEject?.as(hz.ParticleGizmo)?.play();

    // AI: Broadcast gunshot for zombie sound awareness
    this.sendNetworkBroadcastEvent(Events.gunshot, { 
        pos: this.props.rayBullet?.position.get() ?? this.entity.position.get(),
        // HORIZON BUG WORKAROUND: Network broadcasts can arrive out of order.
        // Tag combat-adjacent events with a monotonic sequence number so receivers can ignore stale packets.
        seq: ++this.shotSeq,
        shooter: this.owner,
    });

    this.playHandHaptic(this.weapon.shootDelayS * 500, hz.HapticStrength.Strong, hz.HapticSharpness.Coarse);
  }

  // -----------------------------------
  connectReload() {
    if (!this.isLocal()) return;

    const device = this.owner.deviceType.get();
    const input =
      device === hz.PlayerDeviceType.Mobile
        ? hz.PlayerInputAction.RightSecondary
        : (device === hz.PlayerDeviceType.Desktop
            ? hz.PlayerInputAction.RightPrimary
            : (this.handedness ? hz.PlayerInputAction.RightSecondary : hz.PlayerInputAction.LeftSecondary));

    this.reloadButton = hz.PlayerControls.connectLocalInput(input, hz.ButtonIcon.Reload, this);

    this.reloadButton.registerCallback((_, down) => {
      if (down) this.pressReload();
    });
  }

  pressReload() {
    if (this.ammo < 0) return;
    if (this.totalAmmo <= 0) { this.warnOutOfAmmo(); return; }
    if (this.ammo >= this.weapon.magSize) return;

    this.firing = false;
    this.stopAutoFireLoop();
    this.ammoBeforeReload = this.ammo;
    this.ammo = -1;

    // HORIZON BUG WORKAROUND: Audio double-play — always stop before play on AudioGizmo.
    const reloadAudio = this.props.reloadSFX?.as(hz.AudioGizmo);
    if (reloadAudio) { reloadAudio.stop(); reloadAudio.play({ fade: 0, players: [this.owner] }); }

    this.playHandHaptic(50, hz.HapticStrength.Medium, hz.HapticSharpness.Soft);

    if (this.webAndMobile()) {
      this.owner.playAvatarGripPoseAnimationByName(hz.AvatarGripPoseAnimationNames.Reload);
    }

    // BUG FIX: Store timer so cleanup() can cancel it if the gun is dropped or owner leaves mid-reload.
    // Also guards against double-reload if pressReload() is somehow called twice.
    if (this.reloadTimer !== null) this.async.clearTimeout(this.reloadTimer);
    this.reloadTimer = this.async.setTimeout(() => {
      this.reloadTimer = null;
      this.reload();
    }, this.weapon.reloadTimeS * 1000);
  }

  reload() {
    // AMMO FIX: the magazine fills from reserve ammo, not for free.
    const need = this.weapon.magSize - this.ammoBeforeReload;
    const take = Math.min(need, Math.max(0, this.totalAmmo));
    this.ammo = this.ammoBeforeReload + take;
    this.totalAmmo -= take;
    this.sendHUD();
  }

  /** Wave clear popup when the reserve is below one full magazine. At most once every 10s. */
  private warnLowAmmoForNextWave(): void {
    if (!this.isLocal() || !this.isOwnerValid()) return;
    try {
      const local = this.world.getLocalPlayer();
      if (!local || local.id !== this.owner.id) return;
    } catch { return; }
    if (this.totalAmmo >= this.weapon.magSize) return;
    const now = Date.now();
    if (now - this.lowAmmoWarnAt < 10000) return;
    this.lowAmmoWarnAt = now;
    try { showCallout(this.world, this.owner, "LOW AMMO - GRAB AMMO BOXES", 3, 'warn'); } catch {}
  }

  /** Short popup when both the magazine and the reserve are empty. At most once every 2s. */
  private warnOutOfAmmo(): void {
    const now = Date.now();
    if (now - this.outOfAmmoWarnAt < 2000) return;
    this.outOfAmmoWarnAt = now;
    try { showCallout(this.world, this.owner, "OUT OF AMMO", 2, 'warn'); } catch {}
  }

  // -----------------------------------
  private canFireNow(): boolean {
    return Date.now() >= this.nextShotAllowedAt;
  }

  // HORIZON PERFORMANCE OPTIMIZATION: Avoid a per-weapon onPrePhysicsUpdate tick.
  // Only run an interval while the trigger is actively held on automatic weapons.
  private startAutoFireLoop(): void {
    if (this.autoFireInterval !== null) return;
    const intervalMs = Math.max(25, Math.floor(this.weapon.shootDelayS * 1000));
    this.autoFireInterval = this.async.setInterval(() => {
      if (!this.isOwnerValid() || !this.holding || !this.firing || !this.weapon.auto) {
        this.stopAutoFireLoop();
        return;
      }
      if (this.ammo <= 0) {
        this.stopAutoFireLoop();
        if (this.totalAmmo > 0) this.pressReload();
        else this.warnOutOfAmmo();
        return;
      }
      if (this.canFireNow()) {
        this.fire();
      }
    }, intervalMs);
  }

  private stopAutoFireLoop(): void {
    if (this.autoFireInterval !== null) {
      this.async.clearInterval(this.autoFireInterval);
      this.autoFireInterval = null;
    }
  }

  // -----------------------------------
  rayBullet() {
    const ray = this.props.rayBullet;
    if (!ray) return;

    const pos = ray.position.get();
    let rawDir = this.webAndMobile()
      ? LocalCamera.lookAtPosition.get().sub(pos)
      : ray.forward.get();
    // HORIZON BUG WORKAROUND: Guard .normalize() calls — check length > 0 before normalizing.
    const rawDirLenSq = rawDir.x * rawDir.x + rawDir.y * rawDir.y + rawDir.z * rawDir.z;
    let dir = rawDirLenSq > 0.0001 ? rawDir.normalize() : hz.Vec3.forward;

    const rayGizmo = ray.as(hz.RaycastGizmo);
    let result = rayGizmo?.raycast(pos, dir);

    // PHONE AIM ASSIST: touch aim is hard with only the camera. If the raw shot did
    // not hit a zombie, bend the shot a little toward the nearest zombie in a small
    // cone (about 8 degrees) and try again. VR shots are never changed.
    if (this.webAndMobile()) {
      const hitZombie = !!result && result.targetType === hz.RaycastTargetType.Entity && isZombieRegistered(result.target.id);
      if (!hitZombie) {
        const assisted = this.assistDir(pos, dir);
        if (assisted) {
          const second = rayGizmo?.raycast(pos, assisted);
          if (second && second.targetType === hz.RaycastTargetType.Entity && isZombieRegistered(second.target.id)) {
            dir = assisted;
            result = second;
          }
        }
      }
    }

    if (!result) return;

    const line = this.props.bulletLine;
    if (line) {
      line.position.set(hz.Vec3.lerp(pos, result.hitPoint, 0.5));
      line.rotation.set(hz.Quaternion.lookRotation(dir.mul(-1)));
      line.scale.set(new hz.Vec3(0.07, 0.07, result.distance / 2));
    }

    this.sendCodeBlockEvent(this.entity, hideLine);

    if (result.targetType === hz.RaycastTargetType.Entity) {
      if (isZombieRegistered(result.target.id)) this.shotsHit++;
      this.sendNetworkEvent(result.target, Events.hitZombie, { 
          damage: this.weapon.damage,
          instigator: this.owner,
          hitPos: result.hitPoint,
          // HORIZON BUG WORKAROUND: Network broadcasts/events can arrive out of order.
          // Tag each hit so Zombie.ts can ignore duplicate or stale damage packets.
          seq: ++this.shotSeq,
          source: 'gun',
          weaponId: this.props.weaponId,
      });
    } else if (result.targetType === hz.RaycastTargetType.Player) {
      // Joke target: a player can be hit by a shot. The server checks the name
      // and counts the hits, so other players are not affected.
      this.sendNetworkBroadcastEvent(Events.hitJokeTarget, {
          shooter: this.owner,
          target: result.target,
          seq: ++this.shotSeq,
      });
    }

    this.props.hitVFX?.position.set(result.hitPoint);
    this.props.hitVFX?.as(hz.ParticleGizmo)?.play();
  }

  // -----------------------------------
  /** Admin button. Adds 1000 reserve and fills the magazine. */
  adminBoostAmmo() {
    if (!this.isLocal()) return;
    this.totalAmmo += 1000;
    this.ammo = this.weapon.magSize;
    this.sendHUD();
  }

  /** Joke target reward: +100 reserve and a full magazine. Never reduces the reserve. */
  refillAmmo() {
    if (!this.isLocal()) return;
    // AMMO FIX: do not reset the reserve to the weapon default. That deleted
    // large reserves (for example 10,000 rounds) on every joke target kill.
    this.totalAmmo += 100;
    this.ammo = this.weapon.magSize;
    this.sendHUD();
    try { showCallout(this.world, this.owner, "+100 AMMO  CLIP FULL", 2, 'ammo'); } catch {}
  }

  giveAmmo() {
    if (!this.isLocal()) return;

    // HORIZON BUG WORKAROUND: Audio double-play — always stop before play on AudioGizmo.
    const pickupAudio = this.props.pickupSFX?.as(hz.AudioGizmo);
    if (pickupAudio) { pickupAudio.stop(); pickupAudio.play({ fade: 0, players: [this.owner] }); }

    this.totalAmmo += 100;
    this.sendHUD();
    try { showCallout(this.world, this.owner, "+100 AMMO", 1, 'ammo'); } catch {}
  }

  // -----------------------------------
  fullAmmo() {
    if (!this.isLocal()) return;

    this.totalAmmo = this.weapon.totalAmmo;
    this.ammo = this.weapon.magSize;
    // New game: reset accuracy.
    this.shotsFired = 0;
    this.shotsHit = 0;
    this.sendHUD();
    this.sendAccuracy();
  }

  /** Sends this player's shot and hit count to the HUD stats panel. */
  private sendAccuracy(): void {
    if (!this.isLocal() || !this.isOwnerValid()) return;
    try {
      this.sendNetworkEvent(this.owner, Events.viewAccuracy, {
        shots: this.shotsFired,
        hits: this.shotsHit,
        player: this.owner,
      });
    } catch (e) { /* owner gone */ }
  }

  // -----------------------------------
  hideLine() {
    this.props.bulletLine?.position.set(new hz.Vec3(0, -100, 0));
  }

  // Phone hands have no controller haptics. A throw here used to be able to
  // interrupt the rest of the shot on some mobile sessions.
  private playHandHaptic(duration: number, strength: hz.HapticStrength, sharpness: hz.HapticSharpness): void {
    if (!this.owner) return;
    try {
      if (this.owner.deviceType.get() === hz.PlayerDeviceType.Mobile) return;
      const hand = this.handedness ? this.owner.rightHand : this.owner.leftHand;
      hand.playHaptics(duration, strength, sharpness);
    } catch (e) { /* no controller on this device */ }
  }

  // -----------------------------------
  /**
   * Phone aim assist. Returns a normalized direction toward the zombie whose chest
   * is closest to the aim line, or null when no zombie is in the cone.
   */
  private assistDir(pos: hz.Vec3, dir: hz.Vec3): hz.Vec3 | null {
    try {
      const points = getZombieAimPoints();
      if (points.length === 0) return null;
      const MAX_RANGE_SQ = 45 * 45;
      const MIN_DOT = 0.99; // about an 8 degree cone
      let best: hz.Vec3 | null = null;
      let bestDot = MIN_DOT;
      for (let i = 0; i < points.length; i++) {
        const p = points[i];
        const dx = p.x - pos.x, dy = p.y - pos.y, dz = p.z - pos.z;
        const distSq = dx * dx + dy * dy + dz * dz;
        if (distSq > MAX_RANGE_SQ || distSq < 0.01) continue;
        const inv = 1 / Math.sqrt(distSq);
        const dot = (dx * inv) * dir.x + (dy * inv) * dir.y + (dz * inv) * dir.z;
        if (dot > bestDot) {
          bestDot = dot;
          best = p;
        }
      }
      if (!best) return null;
      const ax = best.x - pos.x, ay = best.y - pos.y, az = best.z - pos.z;
      const lenSq = ax * ax + ay * ay + az * az;
      if (lenSq < 0.0001) return null;
      return new hz.Vec3(ax, ay, az).normalize();
    } catch (e) {
      return null;
    }
  }

  // -----------------------------------
  isLocal() {
    return this.entity.owner.get().id !== this.world.getServerPlayer().id;
  }

  webAndMobile() {
    if (!this.isLocal()) return false;
    return this.owner.deviceType.get() !== hz.PlayerDeviceType.VR;
  }
}

hz.Component.register(GunController);

// ---------------------------------------------------------------------------
// WEAPONS
// ---------------------------------------------------------------------------
