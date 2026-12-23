import * as hz from 'horizon/core';
import * as ui from 'horizon/ui';
import { playerPositionCache } from 'GameState';

type ProximityState = {
  lastProximityDist: number;
  isVisible: boolean;
  lastThreatPos: hz.Vec3 | null;
  // HORIZON BUG WORKAROUND: Timer/Interval race conditions — use number, not any.
  sensorInterval: number | null; // Timer ID
  playerCheckInterval: number | null; // Timer ID
  currentThreatId: string;
  proximityTimeoutId: number | null; // Timer ID
  // Recent zombie positions. The compass points at the group, not one stale id.
  threats: Map<string, { x: number, y: number, z: number, seenAt: number }>;
  
  // PLAYER PROXIMITY
  nearestPlayerDist: number;
  nearestPlayerPos: hz.Vec3 | null;
  isTrackingPlayer: boolean;
  
  currentHealth: number;
  player: hz.Player;
  nextHeartbeatAt: number;
  heartbeatOn: boolean;
  lastDistWrite: number;
  lastAngleWrite: number;
  lastUpWrite: number;
  lastDownWrite: number;
  lastLeftWrite: number;
  lastRightWrite: number;
};

/**
 * Handles the Proximity Radar / Sensor logic for the HUD.
 * Detects nearby zombies (Yellow) and friendly players (Blue).
 * REFACTORED: Now uses per-player state for Server-Side execution.
 */
export class HUD_ProximitySensor {
  
  // ---------------------------------------------------------
  // UI BINDINGS
  // ---------------------------------------------------------
  proximityDist = new ui.Binding<number>(999);
  proximityVisible = new ui.Binding<boolean>(false);
  proximityAngle = new ui.Binding<number>(0); 
  
  sensorUp = new ui.Binding<number>(0.05);
  sensorDown = new ui.Binding<number>(0.05);
  sensorLeft = new ui.Binding<number>(0.05);
  sensorRight = new ui.Binding<number>(0.05);
  
  sensorColor = new ui.Binding<string>('#FFFF00');
  warningText = new ui.Binding<string>('⚠ DANGER');
  
  // ---------------------------------------------------------
  // STATE STORE (Per Player ID)
  // ---------------------------------------------------------
  private playerStates = new Map<number, ProximityState>();

  // PARENT CONTEXT
  constructor(private parent: { 
      world: hz.World, 
      async: any, 
      getLocalPlayer: () => hz.Player | null,
      props?: { heartbeatSFX?: hz.Entity },
  }) {}

  /** Shared pulse loop. One AudioGizmo cannot keep a separate clip per player. */
  private heartbeatInterval: number | null = null;

  private getState(player: hz.Player): ProximityState {
    if (!this.playerStates.has(player.id)) {
      this.playerStates.set(player.id, {
        lastProximityDist: 999,
        isVisible: false,
        lastThreatPos: null,
        sensorInterval: null,
        playerCheckInterval: null,
        currentThreatId: "",
        proximityTimeoutId: null,
        threats: new Map(),
        nearestPlayerDist: 999,
        nearestPlayerPos: null,
        isTrackingPlayer: false,
        currentHealth: 10,
        player,
        nextHeartbeatAt: 0,
        heartbeatOn: false,
        lastDistWrite: Number.NaN,
        lastAngleWrite: Number.NaN,
        lastUpWrite: Number.NaN,
        lastDownWrite: Number.NaN,
        lastLeftWrite: Number.NaN,
        lastRightWrite: Number.NaN,
      });
    }
    const state = this.playerStates.get(player.id)!;
    state.player = player;
    return state;
  }

  createView() {
    return ui.View({
        style: {
          position: 'absolute', top: 150, width: '100%', alignItems: 'center',
          display: this.proximityVisible.derive(v => v ? 'flex' : 'none'),
        },
        children: [
          ui.View({
            style: {
              flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
            },
            children: [
              // WARNING BOX (LEFT)
              ui.View({
                style: {
                  padding: 10, borderRadius: 10, marginRight: 40,
                  backgroundColor: this.sensorColor.derive(c => {
                    // Yellow = danger (red bg), Blue = ally (blue bg)
                    if (c === '#00AAFF') {
                      return 'rgba(0, 100, 200, 0.6)';
                    }
                    // For danger, we can't derive intensity easily without per-player Binding or hacking it.
                    // Simplified: just return static red/blue background for now to avoid complexity
                    return 'rgba(255, 0, 0, 0.4)';
                  })
                },
                children: [
                  ui.Text({
                    text: this.warningText,
                    style: {
                      fontSize: 32, fontWeight: 'bold', fontFamily: 'Roboto-Mono',
                      color: '#ffffff', 
                      textShadowColor: '#000', textShadowOffset: [2, 2], textShadowRadius: 2,
                    }
                  }),
                ]
              }),
  
              // RADAR COMPASS (RIGHT)
              ui.View({
                style: {
                  width: 140, height: 140,
                  alignItems: 'center', justifyContent: 'center',
                },
                children: [
                  ui.View({ style: { position: 'absolute', top: 0 }, children: [this.radarDiamond(this.sensorUp)] }),
                  ui.View({ style: { position: 'absolute', bottom: 0 }, children: [this.radarDiamond(this.sensorDown)] }),
                  ui.View({ style: { position: 'absolute', left: 0 }, children: [this.radarDiamond(this.sensorLeft)] }),
                  ui.View({ style: { position: 'absolute', right: 0 }, children: [this.radarDiamond(this.sensorRight)] }),
                  
                  // CENTER DISTANCE TEXT
                  ui.Text({
                    text: this.proximityDist.derive(d => `${d.toFixed(1)}m`),
                    style: {
                      fontSize: 28, fontFamily: 'Roboto-Mono', color: '#ffcc00',
                      fontWeight: 'bold', textAlign: 'center',
                      textShadowColor: '#000', textShadowOffset: [1, 1], textShadowRadius: 2,
                      zIndex: 10,
                    }
                  }),
                ]
              })
            ]
          })
        ]
      });
  }

  private radarDiamond(binding: ui.Binding<number>) {
    return ui.View({
      style: {
        width: 30, height: 30,
        backgroundColor: this.sensorColor, 
        transform: [{ rotate: '45deg' }],
        borderWidth: 2, borderColor: '#FFFFFF',
        opacity: binding, 
      }
    });
  }

  dispose() {
    this.playerStates.forEach((state) => {
        if (state.sensorInterval) this.parent.async.clearInterval(state.sensorInterval);
        if (state.playerCheckInterval) this.parent.async.clearInterval(state.playerCheckInterval);
        if (state.proximityTimeoutId) this.parent.async.clearTimeout(state.proximityTimeoutId);
        this.stopHeartbeat(state);
    });
    this.playerStates.clear();
    this.stopHeartbeatLoop();
  }

  onHealthChanged(newHealth: number, player: hz.Player) {
      const state = this.getState(player);
      state.currentHealth = newHealth;
      this.updateVisibility(player, state);
      this.syncHeartbeat(player, state);
  }

  onZombieProximity(data: { dist: number, pos: { x: number, y: number, z: number }, id?: string, targetId?: string }, player: hz.Player) {
    if (!player) return;
    const state = this.getState(player);
    const myId = String(player.id);
    
    if (data.targetId && data.targetId !== myId) return;

    const threatId = data.id && data.id.length > 0 ? data.id : `${data.pos.x.toFixed(1)}:${data.pos.z.toFixed(1)}`;
    state.threats.set(threatId, {
      x: data.pos.x,
      y: data.pos.y,
      z: data.pos.z,
      seenAt: Date.now(),
    });

    state.isTrackingPlayer = false;
    this.sensorColor.set('#FFFF00', [player]);
    this.warningText.set('⚠ DANGER', [player]);

    state.currentThreatId = threatId;
    this.proximityDist.set(data.dist, [player]);
    state.lastProximityDist = data.dist;
    state.lastThreatPos = new hz.Vec3(data.pos.x, data.pos.y, data.pos.z);
    
    this.updateVisibility(player, state);
    this.syncHeartbeat(player, state);
    this.startSensorLoop(player, state); 
    
    if (state.proximityTimeoutId !== null) {
      this.parent.async.clearTimeout(state.proximityTimeoutId);
    }
    
    const capturedId = state.currentThreatId;
    state.proximityTimeoutId = this.parent.async.setTimeout(() => {
      state.threats.delete(capturedId);
      if (state.threats.size === 0 && state.currentThreatId === capturedId) {
        this.proximityDist.set(999, [player]);
        state.lastProximityDist = 999;
        state.lastThreatPos = null;
        state.currentThreatId = "";
        this.updateVisibility(player, state);
        this.syncHeartbeat(player, state);
        this.checkPlayerProximity(player, state);
      }
    }, 1000); 
  }

  private updateVisibility(player: hz.Player, state: ProximityState) {
    const zombieNearby = state.threats.size > 0 || state.lastProximityDist < 20;
    const playerNearby = state.nearestPlayerDist < 15;
    const visible = (zombieNearby || playerNearby) && state.currentHealth > 0;
    
    this.proximityVisible.set(visible, [player]);
    state.isVisible = visible;
    
    if (!visible) {
      this.stopSensorLoop(state);
    }
  }

  startSensorLoop(player: hz.Player, state: ProximityState) {
    if (state.sensorInterval !== null) return;
    
    state.sensorInterval = this.parent.async.setInterval(() => {
      this.updateSensorDirection(player, state);
    }, 100); 
    
    // Auto-start player check if not running
    if (state.playerCheckInterval === null) {
         state.playerCheckInterval = this.parent.async.setInterval(() => {
            this.checkPlayerProximity(player, state);
        }, 500);
    }
  }

  stopSensorLoop(state: ProximityState) {
    if (state.sensorInterval !== null) {
      this.parent.async.clearInterval(state.sensorInterval);
      state.sensorInterval = null;
    }
    // Bindings reset only via updateSensorDirection or similar?
    // We can't easily reset bindings for one player without passing player to this method
    // But updateSensorDirection updates them every tick anyway.
  }
  
  // Public method called by HUD on join
  startPlayerProximityCheck(player: hz.Player) {
    const state = this.getState(player);
    if (state.playerCheckInterval !== null) return;
    
    state.playerCheckInterval = this.parent.async.setInterval(() => {
      this.checkPlayerProximity(player, state);
    }, 500);
  }
  
  stopPlayerProximityCheck(player: hz.Player) {
    const state = this.playerStates.get(player.id);
    if (!state) return;
    if (state.playerCheckInterval !== null) {
      this.parent.async.clearInterval(state.playerCheckInterval);
      state.playerCheckInterval = null;
    }
    this.stopSensorLoop(state);
    if (state.proximityTimeoutId !== null) {
      this.parent.async.clearTimeout(state.proximityTimeoutId);
      state.proximityTimeoutId = null;
    }
    this.stopHeartbeat(state);
    this.playerStates.delete(player.id);
    this.stopHeartbeatLoopIfIdle();
  }

  private checkPlayerProximity(player: hz.Player, state: ProximityState) {
    if (!player) return;
    try { if (!player.isValidReference.get()) return; } catch { return; }
    if (!this.playerStates.has(player.id)) return;
    
    const world = this.parent.world;
    const myPos = playerPositionCache.get(player.id) ?? player.position.get();
    const serverPlayerId = world.getServerPlayer().id;
    const hasSnapshotCache = playerPositionCache.size > 0;
    
    let closestDist = 999;
    let closestPos: hz.Vec3 | null = null;
    
    if (hasSnapshotCache) {
      playerPositionCache.forEach((pPos, otherPlayerId) => {
        if (otherPlayerId === player.id || otherPlayerId === serverPlayerId) return;
        // HORIZON BUG WORKAROUND: Vec3.distance()/distanceSquared() broken in HW — use manual dot product.
        const _dx = pPos.x - myPos.x, _dy = pPos.y - myPos.y, _dz = pPos.z - myPos.z;
        const dist = Math.sqrt(_dx * _dx + _dy * _dy + _dz * _dz);
        if (dist < closestDist) {
          closestDist = dist;
          closestPos = pPos;
        }
      });
    } else {
      for (const p of world.getPlayers()) {
        if (p.id === player.id || p.id === serverPlayerId) continue;
        const pPos = p.position.get();
        const _dx = pPos.x - myPos.x, _dy = pPos.y - myPos.y, _dz = pPos.z - myPos.z;
        const dist = Math.sqrt(_dx * _dx + _dy * _dy + _dz * _dz);
        if (dist < closestDist) {
          closestDist = dist;
          closestPos = pPos;
        }
      }
    }
    
    state.nearestPlayerDist = closestDist;
    state.nearestPlayerPos = closestPos;
    
    if (state.currentThreatId === "" && closestDist < 15 && state.currentHealth > 0) {
      state.isTrackingPlayer = true;
      this.sensorColor.set('#00AAFF', [player]);
      this.warningText.set('👥 ALLY', [player]);
      state.lastThreatPos = closestPos;
      state.lastProximityDist = closestDist;
      this.proximityDist.set(closestDist, [player]);
      this.updateVisibility(player, state);
      this.startSensorLoop(player, state);
    } else if (state.currentThreatId === "" && closestDist >= 15) {
      state.nearestPlayerPos = null;
      if (state.isTrackingPlayer) {
        state.isTrackingPlayer = false;
        state.lastProximityDist = 999;
        this.proximityDist.set(999, [player]);
        this.updateVisibility(player, state);
        this.stopSensorLoop(state);
      }
    }
  }

  /**
   * Where the player is looking, flattened to the ground.
   * Body rotation does not match the camera, so a zombie in front of the
   * view was lighting the wrong diamond. Head look wins, then player.forward.
   * Right is derived from that look so left and right stay matched to it.
   */
  private lookAxes(player: hz.Player): { fx: number, fz: number, rx: number, rz: number } | null {
    let fwd = player.forward.get();
    try {
      const headFwd = player.head.forward.get();
      const headHoriz = headFwd.x * headFwd.x + headFwd.z * headFwd.z;
      if (headHoriz > 0.04) fwd = headFwd;
    } catch { /* head pose is not available on this machine */ }

    const horiz = fwd.x * fwd.x + fwd.z * fwd.z;
    if (horiz < 0.0001) return null;
    const inv = 1 / Math.sqrt(horiz);
    const fx = fwd.x * inv;
    const fz = fwd.z * inv;
    // Left-handed Y-up: right = cross(up, forward) = (fz, 0, -fx)
    return { fx, fz, rx: fz, rz: -fx };
  }

  private updateSensorDirection(player: hz.Player, state: ProximityState) {
    try {
      if (!this.playerStates.has(player.id)) return;
      const now = Date.now();
      const playerPos = playerPositionCache.get(player.id) ?? player.position.get();

      state.threats.forEach((threat, id) => {
        if (now - threat.seenAt > 1000) state.threats.delete(id);
      });

      let dirX = 0;
      let dirZ = 0;
      let weightSum = 0;
      let nearest = 999;
      let nearestPos: hz.Vec3 | null = null;

      state.threats.forEach((threat) => {
        const dx = threat.x - playerPos.x;
        const dy = threat.y - playerPos.y;
        const dz = threat.z - playerPos.z;
        const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (dist >= 20 || dist < 0.05) return;
        if (dist < nearest) {
          nearest = dist;
          nearestPos = new hz.Vec3(threat.x, threat.y, threat.z);
        }
        const horiz = Math.sqrt(dx * dx + dz * dz);
        if (horiz < 0.05) return;
        // Closer zombies pull the diamond harder than ones at the edge of the range.
        const weight = (20 - dist) / horiz;
        dirX += (dx / horiz) * weight;
        dirZ += (dz / horiz) * weight;
        weightSum += weight;
      });

      let dist3d = nearest;
      if (weightSum < 0.001) {
        const targetPos = state.isTrackingPlayer ? state.nearestPlayerPos : state.lastThreatPos;
        if (!targetPos || !state.isVisible) {
          state.lastUpWrite = this.writeIfChanged(this.sensorUp, state.lastUpWrite, 0.05, player);
          state.lastDownWrite = this.writeIfChanged(this.sensorDown, state.lastDownWrite, 0.05, player);
          state.lastLeftWrite = this.writeIfChanged(this.sensorLeft, state.lastLeftWrite, 0.05, player);
          state.lastRightWrite = this.writeIfChanged(this.sensorRight, state.lastRightWrite, 0.05, player);
          return;
        }
        const dx = targetPos.x - playerPos.x;
        const dy = targetPos.y - playerPos.y;
        const dz = targetPos.z - playerPos.z;
        const horizLen = Math.sqrt(dx * dx + dz * dz);
        if (horizLen < 0.05) return;
        dirX = dx / horizLen;
        dirZ = dz / horizLen;
        dist3d = Math.sqrt(dx * dx + dy * dy + dz * dz);
      } else {
        dirX /= weightSum;
        dirZ /= weightSum;
        const mag = Math.sqrt(dirX * dirX + dirZ * dirZ);
        if (mag < 0.001) return;
        dirX /= mag;
        dirZ /= mag;
        if (nearestPos) state.lastThreatPos = nearestPos;
      }

      state.lastProximityDist = dist3d;
      state.lastDistWrite = this.writeIfChanged(this.proximityDist, state.lastDistWrite, dist3d, player);

      const axes = this.lookAxes(player);
      if (!axes) return;

      const forwardDot = dirX * axes.fx + dirZ * axes.fz;
      const rightDot = dirX * axes.rx + dirZ * axes.rz;

      state.lastAngleWrite = this.writeIfChanged(
        this.proximityAngle,
        state.lastAngleWrite,
        Math.atan2(rightDot, forwardDot) * (180 / Math.PI),
        player
      );

      const fwd = Math.max(0, forwardDot);
      const bck = Math.max(0, -forwardDot);
      const rgt = Math.max(0, rightDot);
      const lft = Math.max(0, -rightDot);

      const distanceIntensity = Math.max(0, 1 - (dist3d / 20));
      const pulseSpeed = 150 - (distanceIntensity * 100);
      const pulse = (Math.sin(now / pulseSpeed) + 1) / 2;

      const getOpacity = (strength: number): number => {
        if (strength < 0.05) return 0.05;
        const base = 0.3 + (distanceIntensity * 0.3);
        return Math.min(1.0, (base + pulse * (0.4 + distanceIntensity * 0.3)) * strength);
      };

      // Top is in front of the look direction. Left and right follow that same look.
      state.lastUpWrite = this.writeIfChanged(this.sensorUp, state.lastUpWrite, getOpacity(fwd), player);
      state.lastDownWrite = this.writeIfChanged(this.sensorDown, state.lastDownWrite, getOpacity(bck), player);
      state.lastRightWrite = this.writeIfChanged(this.sensorRight, state.lastRightWrite, getOpacity(rgt), player);
      state.lastLeftWrite = this.writeIfChanged(this.sensorLeft, state.lastLeftWrite, getOpacity(lft), player);

    } catch (e) { }
  }

  private writeIfChanged(binding: ui.Binding<number>, last: number, next: number, player: hz.Player): number {
    if (last === next || (Number.isFinite(last) && Math.abs(last - next) < 0.001)) return last;
    binding.set(next, [player]);
    return next;
  }

  private heartbeatWarned = false;

  private heartbeatAudio(): hz.AudioGizmo | null {
    try {
      const entity = this.parent.props?.heartbeatSFX;
      if (!entity) {
        this.warnHeartbeat('HUD heartbeatSFX is empty. Assign an AudioGizmo on the gameplay HUD.');
        return null;
      }
      const audio = entity.as(hz.AudioGizmo);
      if (!audio) {
        this.warnHeartbeat('HUD heartbeatSFX is not an AudioGizmo.');
        return null;
      }
      return audio;
    } catch {
      this.warnHeartbeat('HUD heartbeatSFX could not be read.');
      return null;
    }
  }

  private warnHeartbeat(message: string): void {
    if (this.heartbeatWarned) return;
    this.heartbeatWarned = true;
    console.warn('[HUD] ' + message);
  }

  /** 20 m is quiet. Contact is full volume. */
  private heartbeatVolume(dist: number): number {
    const clamped = Math.max(0, Math.min(20, dist));
    const close = 1 - (clamped / 20);
    return 0.12 + (close * 0.88);
  }

  private threatDistance(state: ProximityState): number {
    if (state.lastProximityDist < 20) return state.lastProximityDist;
    return 20;
  }

  /** Keep the pulse on the player so a world AudioGizmo is heard even when Global is off. */
  private placeHeartbeatAt(player: hz.Player, audio: hz.AudioGizmo): void {
    try {
      const pos = playerPositionCache.get(player.id) ?? player.position.get();
      audio.position.set(pos);
    } catch { }
  }

  checkHeartbeatSetup(): void {
    this.heartbeatAudio();
  }

  private zombieThreatActive(state: ProximityState): boolean {
    return state.threats.size > 0 && state.currentHealth > 0;
  }

  /** Start or stop this player's heartbeat based on nearby zombies. */
  private syncHeartbeat(player: hz.Player, state: ProximityState): void {
    if (!this.heartbeatAudio()) return;
    if (this.zombieThreatActive(state)) {
      state.heartbeatOn = true;
      if (state.nextHeartbeatAt <= 0) state.nextHeartbeatAt = Date.now();
      this.ensureHeartbeatLoop();
    } else {
      this.stopHeartbeat(state);
      this.stopHeartbeatLoopIfIdle();
    }
  }

  private stopHeartbeat(state: ProximityState): void {
    if (!state.heartbeatOn) {
      state.nextHeartbeatAt = 0;
      return;
    }
    state.heartbeatOn = false;
    state.nextHeartbeatAt = 0;
    const audio = this.heartbeatAudio();
    if (!audio) return;
    try {
      if (state.player && state.player.isValidReference.get()) {
        audio.stop({ fade: 0.1, players: [state.player] });
      }
    } catch { }
  }

  private ensureHeartbeatLoop(): void {
    if (this.heartbeatInterval !== null) return;
    this.heartbeatInterval = this.parent.async.setInterval(() => {
      this.tickHeartbeat();
    }, 100);
  }

  private stopHeartbeatLoop(): void {
    if (this.heartbeatInterval === null) return;
    this.parent.async.clearInterval(this.heartbeatInterval);
    this.heartbeatInterval = null;
  }

  private stopHeartbeatLoopIfIdle(): void {
    let anyOn = false;
    this.playerStates.forEach(state => {
      if (state.heartbeatOn) anyOn = true;
    });
    if (!anyOn) this.stopHeartbeatLoop();
  }

  /**
   * Pulse faster and louder as the closest zombie gets nearer.
   * Players due on the same tick share one play so the gizmo does not cut itself off.
   */
  private tickHeartbeat(): void {
    const audio = this.heartbeatAudio();
    if (!audio) {
      this.stopHeartbeatLoop();
      return;
    }
    const now = Date.now();
    const due: hz.Player[] = [];
    this.playerStates.forEach(state => {
      if (!state.heartbeatOn) return;
      if (!this.zombieThreatActive(state)) {
        this.stopHeartbeat(state);
        return;
      }
      if (now < state.nextHeartbeatAt) return;
      const player = state.player;
      try {
        if (!player || !player.isValidReference.get()) {
          this.stopHeartbeat(state);
          return;
        }
      } catch {
        this.stopHeartbeat(state);
        return;
      }
      const dist = this.threatDistance(state);
      const close = 1 - (dist / 20);
      const interval = 1100 - (close * 780);
      try {
        audio.volume.set(this.heartbeatVolume(dist), { fade: 0.05, players: [player] });
      } catch { }
      due.push(player);
      state.nextHeartbeatAt = now + interval;
    });
    // Keep volume following distance between beats.
    this.playerStates.forEach(state => {
      if (!state.heartbeatOn) return;
      const player = state.player;
      try {
        if (!player || !player.isValidReference.get()) return;
        audio.volume.set(this.heartbeatVolume(this.threatDistance(state)), { fade: 0.08, players: [player] });
      } catch { }
    });
    if (due.length === 0) {
      this.stopHeartbeatLoopIfIdle();
      return;
    }
    try {
      this.placeHeartbeatAt(due[0], audio);
      // HORIZON BUG WORKAROUND: Audio double-play — always stop before play on AudioGizmo.
      audio.stop({ fade: 0, players: due });
      audio.play({ fade: 0, players: due });
    } catch (e) {
      console.warn('[HUD] Heartbeat play failed: ' + e);
    }
  }
}
