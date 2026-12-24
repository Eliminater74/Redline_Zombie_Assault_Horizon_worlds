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

const TICK_MS = 25;
const MAX_DT = 0.1;
const EASE_SECONDS = 0.55;
const ARRIVE_EPS = 0.02;

/**
 * MOVING PLATFORM
 * Moves an entity between waypoints or randomly.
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

    // Left on the script so an old editor value does not break the object.
    // The lobby no longer freezes after a join.
    spawnHold: { type: hz.PropTypes.Number, default: 12 },
  };

  private waypoints: hz.Vec3[] = [];
  private currentTargetIndex = 0;
  private isPaused = false;
  private updateInterval: number | null = null;
  private pauseTimer: number | null = null;
  private startPos: hz.Vec3 = hz.Vec3.zero;
  private targetPos: hz.Vec3 | null = null;
  private currentSpeed = 0;
  private lastTickMs = 0;

  preStart() {}

  start() {
    const here = this.entity.position.get();
    this.startPos = new hz.Vec3(here.x, here.y, here.z);
    this.rememberDeck(this.startPos);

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

    if (this.waypoints.length > 0) {
      this.currentTargetIndex = 0;
      this.targetPos = this.copyPos(this.waypoints[this.currentTargetIndex]);
    } else if (this.props.randomMode > 0) {
      this.pickRandomTarget();
    } else {
      console.log("[MovingPlatform] No waypoints & Random Mode OFF. Stay put.");
      return;
    }

    this.lastTickMs = Date.now();
    this.updateInterval = this.async.setInterval(this.onUpdate.bind(this), TICK_MS);
  }

  onUpdate() {
    if (this.isPaused || !this.targetPos) return;

    const now = Date.now();
    let dt = this.lastTickMs > 0 ? (now - this.lastTickMs) / 1000 : TICK_MS / 1000;
    this.lastTickMs = now;
    if (dt <= 0) return;
    if (dt > MAX_DT) dt = MAX_DT;

    if (this.waypoints.length > 0) {
      this.targetPos = this.copyPos(this.waypoints[this.currentTargetIndex]);
    }

    const currentPos = this.entity.position.get();
    const dx = this.targetPos.x - currentPos.x;
    const dy = this.targetPos.y - currentPos.y;
    const dz = this.targetPos.z - currentPos.z;
    const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);

    if (dist <= ARRIVE_EPS) {
      this.arrive();
      return;
    }

    const cruise = this.cruiseSpeed();
    const accel = cruise / EASE_SECONDS;
    const brakeSpeed = Math.sqrt(2 * accel * dist);
    const wanted = Math.min(cruise, brakeSpeed);

    if (this.currentSpeed < wanted) {
      this.currentSpeed = Math.min(wanted, this.currentSpeed + accel * dt);
    } else {
      this.currentSpeed = Math.max(wanted, this.currentSpeed - accel * dt);
    }
    if (this.currentSpeed < 0.05) this.currentSpeed = 0.05;

    const step = Math.min(dist, this.currentSpeed * dt);
    if (step >= dist - ARRIVE_EPS) {
      this.arrive();
      return;
    }

    const inv = 1 / dist;
    this.entity.position.set(new hz.Vec3(
      currentPos.x + dx * inv * step,
      currentPos.y + dy * inv * step,
      currentPos.z + dz * inv * step
    ));
  }

  rememberDeck(home: hz.Vec3) {
    const existing = movingDecks.findIndex(deck => deck.entity.id === this.entity.id);
    if (existing >= 0) {
      movingDecks[existing].home = home;
      return;
    }
    movingDecks.push({ entity: this.entity, home });
  }

  private arrive(): void {
    if (this.targetPos) {
      this.entity.position.set(this.copyPos(this.targetPos));
    }
    this.currentSpeed = 0;
    this.startPause();
  }

  startPause() {
    this.isPaused = true;
    if (this.pauseTimer !== null) this.async.clearTimeout(this.pauseTimer);
    const wait = Math.max(0, this.props.pauseTime) * 1000;
    this.pauseTimer = this.async.setTimeout(() => {
      this.pauseTimer = null;
      this.isPaused = false;
      this.currentSpeed = 0;
      this.lastTickMs = Date.now();

      if (this.waypoints.length > 0) {
        this.currentTargetIndex = (this.currentTargetIndex + 1) % this.waypoints.length;
        this.targetPos = this.copyPos(this.waypoints[this.currentTargetIndex]);
      } else if (this.props.randomMode > 0) {
        this.pickRandomTarget();
      }
    }, wait);
  }

  pickRandomTarget() {
    const angle = Math.random() * Math.PI * 2;
    const radius = Math.random() * Math.max(0, this.props.randomRadius);
    const minH = this.props.randomMinHeight;
    const maxH = this.props.randomMaxHeight;
    const height = minH + Math.random() * (maxH - minH);
    const newY = (this.props.randomMode === 1)
      ? this.startPos.y + height
      : this.startPos.y;

    this.targetPos = new hz.Vec3(
      this.startPos.x + Math.cos(angle) * radius,
      newY,
      this.startPos.z + Math.sin(angle) * radius
    );
  }

  private cruiseSpeed(): number {
    const speed = this.props.speed;
    if (typeof speed !== 'number' || !(speed > 0)) return 2;
    return speed;
  }

  private copyPos(pos: hz.Vec3): hz.Vec3 {
    return new hz.Vec3(pos.x, pos.y, pos.z);
  }

  cleanup() {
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
