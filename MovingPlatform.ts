import * as hz from 'horizon/core';

/**
 * Decks other scripts can follow. `home` is where the platform was when
 * the world opened, copied so a later position.set cannot change it.
 */
export type MovingDeck = {
  entity: hz.Entity;
  home: hz.Vec3;
};

export const movingDecks: MovingDeck[] = [];

const deckHolders: Array<() => void> = [];

/** Keep every moving deck still. Used while someone is being placed on the lobby. */
export function holdMovingDecks(): void {
  for (let i = 0; i < deckHolders.length; i++) deckHolders[i]();
}

/**
 * MOVING PLATFORM
 * Moves an entity between waypoints or randomly.
 * Stays still when someone is spawning so the floor is still under them.
 */
class MovingPlatform extends hz.Component<typeof MovingPlatform> {
  static propsDefinition = {
    waypoint1: { type: hz.PropTypes.Entity },
    waypoint2: { type: hz.PropTypes.Entity },
    waypoint3: { type: hz.PropTypes.Entity },
    waypoint4: { type: hz.PropTypes.Entity },
    waypoint5: { type: hz.PropTypes.Entity },
    waypoint6: { type: hz.PropTypes.Entity },
    waypoint7: { type: hz.PropTypes.Entity },
    waypoint8: { type: hz.PropTypes.Entity },
    waypoint9: { type: hz.PropTypes.Entity },
    waypoint10: { type: hz.PropTypes.Entity },
    
    speed: { type: hz.PropTypes.Number, default: 2.0 },
    pauseTime: { type: hz.PropTypes.Number, default: 2.0 },
    
    // Random Mode: 0 = Off, 1 = Full 3D, 2 = Flat (X/Z only)
    randomMode: { type: hz.PropTypes.Number, default: 0 },
    randomRadius: { type: hz.PropTypes.Number, default: 15 }, 
    randomMinHeight: { type: hz.PropTypes.Number, default: 5 },
    randomMaxHeight: { type: hz.PropTypes.Number, default: 15 },

    // How long to stay still after the world opens and after each join.
    // Meta drops the body onto the roof well after the first teleport, so
    // the floor stays put for at least 12 seconds even if this is set lower.
    spawnHold: { type: hz.PropTypes.Number, default: 12 },
  };

  private waypoints: hz.Vec3[] = [];
  private currentTargetIndex = 0;
  private isPaused = false;
  private updateInterval: number | null = null;
  private pauseTimer: number | null = null;
  private startPos: hz.Vec3 = hz.Vec3.zero;
  private targetPos: hz.Vec3 | null = null; // Fix: Allow null for safety check
  /** World time (ms) before the platform is allowed to move. */
  private holdUntil = 0;
  private holdFn: (() => void) | null = null;

  preStart() {
    this.holdFn = () => this.extendHold();
    deckHolders.push(this.holdFn);
    // A join during play stops the deck until that player has collision.
    this.connectCodeBlockEvent(
      this.entity,
      hz.CodeBlockEvents.OnPlayerEnterWorld,
      () => this.extendHold()
    );
  }

  start() {
    const here = this.entity.position.get();
    this.startPos = new hz.Vec3(here.x, here.y, here.z);
    this.rememberDeck(this.startPos);
    // Cover players already in the world when this script starts.
    this.extendHold();

    // 1. Collect Valid Waypoints
    const wps = [
        this.props.waypoint1, this.props.waypoint2, this.props.waypoint3,
        this.props.waypoint4, this.props.waypoint5, this.props.waypoint6,
        this.props.waypoint7, this.props.waypoint8, this.props.waypoint9, this.props.waypoint10
    ];
    this.waypoints = [];
    for (const wp of wps) {
        if (!wp) continue;
        // Copy. A live Vec3 from a child waypoint would move with the deck
        // and the target would chase the platform forever.
        const p = wp.position.get();
        this.waypoints.push(new hz.Vec3(p.x, p.y, p.z));
    }

    // 2. Initialize State
    if (this.waypoints.length > 0) {
        // Stay where the world placed the platform. Snapping to waypoint 0
        // on the first frame is what slides the floor away before a player
        // finishes spawning. The first trip starts after the hold.
        this.currentTargetIndex = 0;
        this.targetPos = this.waypoints[this.currentTargetIndex];
    } else {
        // RANDOM MODE
        if (this.props.randomMode > 0) {
            this.pickRandomTarget();
        } else {
            console.log("[MovingPlatform] No waypoints & Random Mode OFF. Stay put.");
            return; 
        }
    }

    // 3. Start Update Loop (20 FPS)
    this.updateInterval = this.async.setInterval(this.onUpdate.bind(this), 50);
  }

  onUpdate() {
    if (Date.now() < this.holdUntil) return;
    if (this.isPaused || !this.targetPos) return;

    const currentPos = this.entity.position.get();
    
    // Safety check: ensure target is valid
    // In Waypoint Mode, refresh target from array in case it changed (unlikely but safe)
    if (this.waypoints.length > 0) {
        this.targetPos = this.waypoints[this.currentTargetIndex];
    }

    // HORIZON BUG WORKAROUND: Vec3.distance()/distanceSquared() broken in HW — use manual dot product.
    const _mpDx = this.targetPos.x - currentPos.x, _mpDy = this.targetPos.y - currentPos.y, _mpDz = this.targetPos.z - currentPos.z;
    const dist = Math.sqrt(_mpDx * _mpDx + _mpDy * _mpDy + _mpDz * _mpDz);
    const moveStep = this.props.speed * 0.05; // speed * deltaTime (0.05s)

    if (dist <= moveStep) {
        // ARRIVED
        this.entity.position.set(this.targetPos);
        this.startPause();
    } else {
        // MOVE
        const rawDir = this.targetPos.sub(currentPos);
        // HORIZON BUG WORKAROUND: Guard .normalize() calls — check length > 0 before normalizing.
        const rawDirLenSq = rawDir.x * rawDir.x + rawDir.y * rawDir.y + rawDir.z * rawDir.z;
        const direction = rawDirLenSq > 0.0001 ? rawDir.normalize() : hz.Vec3.forward;
        const newPos = currentPos.add(direction.mul(moveStep));
        this.entity.position.set(newPos);
    }
  }

  holdMs(): number {
    const seconds = this.props.spawnHold ?? 12;
    return Math.max(12, seconds) * 1000;
  }

  extendHold() {
    const until = Date.now() + this.holdMs();
    if (until > this.holdUntil) this.holdUntil = until;
  }

  rememberDeck(home: hz.Vec3) {
    const existing = movingDecks.findIndex(deck => deck.entity.id === this.entity.id);
    if (existing >= 0) {
      movingDecks[existing].home = home;
      return;
    }
    movingDecks.push({ entity: this.entity, home });
  }

  startPause() {
    this.isPaused = true;
    // BUG FIX: Store handle so cleanup() can cancel an in-flight pause timer.
    if (this.pauseTimer !== null) this.async.clearTimeout(this.pauseTimer);
    this.pauseTimer = this.async.setTimeout(() => {
        this.pauseTimer = null;
        this.isPaused = false;

        if (this.waypoints.length > 0) {
            this.currentTargetIndex = (this.currentTargetIndex + 1) % this.waypoints.length;
            this.targetPos = this.waypoints[this.currentTargetIndex];
        } else if (this.props.randomMode > 0) {
            this.pickRandomTarget();
        }
    }, this.props.pauseTime * 1000);
  }

  pickRandomTarget() {
    const angle = Math.random() * Math.PI * 2;
    const radius = Math.random() * this.props.randomRadius;
    const height = this.props.randomMinHeight + 
                   Math.random() * (this.props.randomMaxHeight - this.props.randomMinHeight);
    
    // Relative to START POS height or absolute?
    // Let's keep it robust: Use absolute Y from startPos + offset?
    // User complaint implies unexpected Y. Let's assume startPos Y is "ground".
    // Random Mode 1: Full 3D (varies height)
    // Random Mode 2: Flat (keeps start height)
    const newY = (this.props.randomMode === 1) 
        ? this.startPos.y + height 
        : this.startPos.y;

    this.targetPos = new hz.Vec3(
      this.startPos.x + Math.cos(angle) * radius,
      newY,
      this.startPos.z + Math.sin(angle) * radius
    );
    
    // If they want height variation:
    // this.targetPos.y = this.startPos.y + height; 
    // Commented out height variation to prevent "diving" or "flying" logic for now. 
    // Let's stick to X/Z plane wandering for safety unless requested.
  }

  // BUG FIX: Was named dispose() — Horizon calls cleanup(), not dispose().
  // The 50ms update interval was running forever because dispose() was never invoked.
  cleanup() {
    if (this.holdFn) {
      const holdIndex = deckHolders.indexOf(this.holdFn);
      if (holdIndex >= 0) deckHolders.splice(holdIndex, 1);
      this.holdFn = null;
    }
    const deckIndex = movingDecks.findIndex(deck => deck.entity.id === this.entity.id);
    if (deckIndex >= 0) movingDecks.splice(deckIndex, 1);
    if (this.updateInterval !== null) {
      this.async.clearInterval(this.updateInterval);
      this.updateInterval = null;
    }
    if (this.pauseTimer !== null) {
      this.async.clearTimeout(this.pauseTimer);
      this.pauseTimer = null;
    }
  }
}

hz.Component.register(MovingPlatform);
