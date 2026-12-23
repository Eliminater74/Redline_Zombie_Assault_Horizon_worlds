import * as hz from 'horizon/core';
import * as nav from 'horizon/navmesh';
import NavMeshManager from 'horizon/navmesh';
import { Events } from 'Events';
import { GameConfig } from 'GameConfig';
import { SpawnManager } from 'SpawnManager';
import { PersistenceManager } from 'PersistenceManager';
import { spawnLocations } from 'ZombieSpawnPoint';
import { alivePlayers, playedThisMatch } from 'GameState';
import { AccessControl } from 'AccessControl';

// ============================================================================
// WAVE MANAGER
// ============================================================================
// Handles zombie spawning, wave progression, and difficulty scaling.
// Uses object pooling via SpawnController for Quest performance.
// ============================================================================

/**
 * Current wave number (exported for other scripts to read).
 */
export let wave: number = 1;

/** Name shown on the HUD for every 5th wave. Empty on a normal wave. */
export function bossNameForWave(waveNum: number): string {
  if (waveNum <= 0 || waveNum % 5 !== 0) return '';
  const names = [
    'THE BUTCHER',
    'THE GRAVEKING',
    'THE HOLLOW SAINT',
    'THE RED WARDEN',
    'THE BONE CHOIR',
  ];
  const index = Math.floor(waveNum / 5) - 1;
  return names[((index % names.length) + names.length) % names.length];
}

// ============================================================================
// DIFFICULTY SCALING CONSTANTS
// ============================================================================

/** Starting health for zombies on wave 1 */
const initHealth = 100;

/** 
 * Starting speed for zombies on wave 1.
 * BALANCE CHANGE: Reduced from 1.5 to 1.2 based on player feedback
 * (zombies were moving too fast)
 */
const initSpeed = 1.2;

/** Health multiplier applied each wave (10% increase) */
const healthIncrease = 1.1;

/** 
 * Speed multiplier applied each wave.
 * BALANCE CHANGE: Reduced from 1.05 to 1.03 for gentler scaling
 */
const SpeedIncrease = 1.03;

/** 
 * Maximum zombie speed (capped to prevent impossible gameplay).
 * BALANCE CHANGE: Reduced from 7.0 to 4.5 based on player feedback
 */
const maxSpeed = 4.5;

/** Maximum zombie health (prevents bullet-sponge zombies) */
const maxHealth = 450;

/** Additional zombies spawned per wave (base = wave * spawnIncrease) */
const spawnIncrease = 3;

/** 
 * Maximum concurrent active zombies.
 * This is the pool size - we never have more than this many zombies loaded.
 * Keeps Quest performance stable.
 */
const MAX_CONCURRENT_ZOMBIES = 15;


/**
 * Maximum ammo pickups allowed on the ground at once.
 * Prevents memory accumulation over long sessions (wave 40+).
 * Oldest ammo is deleted when this limit is exceeded.
 */
const MAX_AMMO_ON_GROUND = 60; // REVERTED: User prefers 60 (relies on wave cleanup)
const AMMO_WAVE_CARRYOVER = 5; // Strict limit between waves (cleanup)
/** Ready ammo controllers kept loaded. Same fresh-controller rule as the zombie pool. */
const AMMO_POOL_READY = 8;
const AMMO_HIDE_POS = new hz.Vec3(0, -1500, 0);

// ============================================================================
// EXPORTED STATS (Read by Zombie.ts)
// ============================================================================

/** Current zombie health (scales with wave) */
export let health = initHealth;

/** Current zombie speed (scales with wave) */
export let speed = initSpeed;



/** Probability (0-1) of spawning ammo on zombie death. Wave 1 uses this value. */
const ammoChance = 0.416;

/** Extra ammo drop chance for each wave after wave 1. */
const AMMO_DROP_WAVE_STEP = 0.015;

/** Ammo drop chance never goes above this. */
const AMMO_DROP_MAX_CHANCE = 0.65;

/** Extra zombies per extra living player (co-op scaling). */
const COOP_ZOMBIE_BONUS_PER_PLAYER = 0.25;

/** Co-op zombie count never goes above this many times the solo count. */
const COOP_ZOMBIE_MAX_MULTIPLIER = 2.5;

/** Probability (0-1) of spawning a speed pickup on zombie death. */
const speedDropChance = 0.20;

/** Speed pickups left on the ground between waves. */
const SPEED_WAVE_CARRYOVER = 2;

/** How far above the door floor a speed ball is spawned. */
const SPEED_DROP_LIFT = 0.5;

/** Where the visible ball should sit above the door floor after spawn. */
const SPEED_DROP_SIT = 0.5;

/** A nav point higher than this above a door is a roof or ledge, not the play floor. */
const SPEED_FLOOR_SLACK = 0.8;

/** Seconds to wait before unloading dead zombie (for death animation) */
const zombieRemovalDelay = 2.5;

// ============================================================================
// WAVE MANAGER COMPONENT
// ============================================================================

class WaveManager extends hz.Component<typeof WaveManager> {
  static propsDefinition = {
    /** Female zombie prefab asset */
    femaleZombie: { type: hz.PropTypes.Asset },
    /** Male zombie prefab asset */
    maleZombie: { type: hz.PropTypes.Asset },
    /** Skeleton zombie prefab asset (New Variant) */
    skeletonZombie: { type: hz.PropTypes.Asset },
    /** Lich/Boss zombie prefab asset (New Variant) */
    lichZombie: { type: hz.PropTypes.Asset },
    /** Henchman/Brute zombie prefab asset (New Variant) */
    henchmanZombie: { type: hz.PropTypes.Asset },
    /** Samurai zombie prefab asset (New Variant) */
    samuraiZombie: { type: hz.PropTypes.Asset },

    /** Ammo pickup prefab asset */
    ammo: { type: hz.PropTypes.Asset },
    /** Speed pickup prefab. Attach SpeedPickup.ts to the object, then assign it here. */
    speedDrop: { type: hz.PropTypes.Asset },
    /** Reference to the HUD entity for UI updates */
    HUD: { type: hz.PropTypes.Entity },
    /** Sound effect played when a new wave starts */
    newWaveSFX: { type: hz.PropTypes.Entity },
    /** Optional sound effect played when a wave is cleared. Assign in the editor. */
    waveClearSFX: { type: hz.PropTypes.Entity },
  };

  // -------------------------------------------------------------------------
  // STATE
  // -------------------------------------------------------------------------

  /** Whether we're currently spawning zombies for this wave */
  private isSpawning = false;
  /** Timestamp when current wave started (for duration tracking) */
  private waveStartTime: number = 0;

  /** Ammo boxes currently on the ground. One record per spawned box, with its spawn controller. */
  private ammoDrops: { controller: hz.SpawnController | null, entities: hz.Entity[], ready: boolean, x: number, y: number, z: number }[] = [];
  /** Fresh loaded ammo controllers waiting for the next drop. Never reused after unload. */
  private ammoPool: hz.SpawnController[] = [];
  /** False after game end so a late unload cannot refill the pool. */
  private ammoPoolOpen = true;
  /** One controller per ball. Position is kept even if the root is not ready yet. */
  private speedDrops: { controller: hz.SpawnController | null, root: hz.Entity | null, x: number, y: number, z: number }[] = [];
  /** The nav mesh the zombies walk. Speed pickups are snapped onto it. */
  private speedNavMesh: nav.NavMesh | null = null;
  private processedZombieDeathSeq = new Map<string, number>();
  /** Last wave's seqs. Kept one wave so a late duplicate cannot count again after the live map rolls. */
  private previousWaveDeathSeq = new Map<string, number>();

  
  // -------------------------------------------------------------------------
  // OPTIMIZATION: THROTTLED ZOMBIE COUNT BROADCASTS
  // -------------------------------------------------------------------------
  
  /** Timestamp of last zombie count broadcast */
  private lastCountBroadcastTime = 0;
  /** Minimum interval between broadcasts (250ms) */
  private readonly countBroadcastInterval = 250;
  /** Flag indicating a broadcast is pending */
  private countBroadcastPending = false;
  /** Handle for the pending deferred broadcast timeout — stored so cleanup() can cancel it. */
  private countBroadcastTimer: number | null = null;

  /** Watchdog State — resets wave if a small number of zombies stall for too long */
  private lastActiveCount = -1;
  private lastCountChangeTime = 0;
  private readonly WATCHDOG_TIMEOUT_MS = 420000; // 7 Minutes
  private readonly WATCHDOG_MIN_WAVE = 4;        // Skip early waves
  private readonly WATCHDOG_MIN_ZOMBIES = 1;
  private readonly WATCHDOG_MAX_ZOMBIES = 3;

  /** Flag to prevent multiple win condition checks from stacking */
  private winConditionPending = false;
  /** Handle for the 1-second win-condition confirmation timer — stored so onWaveReset/Skip can cancel it. */
  private winConditionTimer: number | null = null;
  /** startGame can arrive before start() builds the spawner. */
  private pendingStart = false;
  /** Handle for the 1-second delay before newWave() in reset/skip — stored to prevent double-fire. */
  private waveTransitionTimer: number | null = null;

  // Kept alive so Horizon's bundle cache stays warm — makes every ammo spawnAsset() call near-instant.
  private ammoPreloader: hz.SpawnController | null = null;

  private spawner!: SpawnManager;

  // -------------------------------------------------------------------------
  // UTILITY
  // -------------------------------------------------------------------------

  /**
   * Checks if this script instance is running on the server.
   * Spawning and state management should only happen on the server.
   */
  private isServer(): boolean {
    return this.world.getServerPlayer().id === this.entity.owner.get().id;
  }

  private bossNameFor(waveNum: number): string {
    return bossNameForWave(waveNum);
  }

  private sendWaveToHud(): void {
    if (!this.props.HUD) return;
    this.sendNetworkEvent(this.props.HUD, Events.viewWave, {
      wave,
      bossName: this.bossNameFor(wave),
    });
  }

  // -------------------------------------------------------------------------
  // LIFECYCLE
  // -------------------------------------------------------------------------

  preStart(): void {
    // Connect to game loop events
    this.connectNetworkBroadcastEvent(Events.startGame, this.startGame.bind(this));
    this.connectNetworkBroadcastEvent(Events.zombieDeath, this.zombieDeath.bind(this));
    this.connectNetworkBroadcastEvent(Events.endGame, this.endGame.bind(this));
    this.connectNetworkBroadcastEvent(Events.requestStatus, this.onRequestStatus.bind(this));
    
    // NEW: Wave Control Events (from GameAdmin)
    this.connectLocalBroadcastEvent(Events.requestWaveReset, this.onWaveReset.bind(this));
    this.connectLocalBroadcastEvent(Events.requestWaveSkip, this.onWaveSkip.bind(this));
    this.connectLocalBroadcastEvent(Events.modListState, (data: { names: string[] }) => {
      AccessControl.setSavedMods(Array.isArray(data.names) ? data.names : []);
    });
    this.connectNetworkBroadcastEvent(Events.despawnSpeed, this.onDespawnSpeed.bind(this));
    this.connectNetworkBroadcastEvent(Events.despawnAmmo, this.onDespawnAmmo.bind(this));
  }

  start(): void {
    if (!this.isServer()) return;
    
    // Initialize Spawn Manager
    this.spawner = new SpawnManager(this.world, this, this.async, this.props);
    
    // Subscribe to updates
    this.spawner.onUpdate = (active, total, waveTotal, remaining, dying, inFlight, pending, killed) => {
        this.scheduleCountUpdate(active, total, waveTotal, remaining, dying, inFlight, pending, killed);
    };

    // Clean up any leftover controllers then immediately start loading all zombie
    // bundles so they're cached before wave 1 starts (downloads during lobby time).
    this.spawner.clearControllers();
    this.spawner.preloadPool();
    if (this.pendingStart) {
      this.pendingStart = false;
      this.startGame();
    }

    // Preload the ammo asset so the bundle is cached — eliminates the spawn delay on first zombie drop.
    if (this.props.ammo) {
      this.ammoPreloader = new hz.SpawnController(this.props.ammo, hz.Vec3.zero, hz.Quaternion.one, hz.Vec3.one);
      this.ammoPreloader.load().catch(() => {});
      this.fillAmmoPool();
    }
  }

  // -------------------------------------------------------------------------
  // WAVE MANAGEMENT
  // -------------------------------------------------------------------------

  private onRequestStatus(): void {
    if (!this.isServer()) return;

    let active = 0;
    let inFlight = 0;
    let pending = 0;
    let remaining = 0;
    let dying = 0;
    let total = 0;

    if (this.spawner) {
      active = this.spawner.getActiveCount();
      inFlight = this.spawner.getInFlightCount();
      pending = this.spawner.getPendingCount();
      remaining = this.spawner.zombiesRemainingToSpawn;
      dying = this.spawner.getDyingCount();
      if (this.spawner.waveTotalZombies > 0) {
        total = this.spawner.waveTotalZombies;
      }
    }

    const visibleZombies = active + inFlight + pending;
    const unresolvedZombies = visibleZombies + remaining + dying;
    const safeTotal = Math.max(total, unresolvedZombies);
    const uptime = this.waveStartTime > 0 ? Math.floor((Date.now() - this.waveStartTime) / 1000) : 0;

    this.sendNetworkBroadcastEvent(Events.statusReport, {
      wave,
      zombies: visibleZombies,
      total: safeTotal,
      isSpawning: this.isSpawning,
      uptime,
    });
  }

  /**
   * Starts a new wave of zombies.
   * SERVER ONLY: Manages spawn pool and kicks off spawning.
   */
  newWave(): void {
    if (!this.isServer()) return;

    // ASSET VALIDATION: Ensure at least one zombie type is assigned
    const hasAnyZombieAsset = !!(
      this.props.maleZombie ||
      this.props.femaleZombie ||
      this.props.skeletonZombie ||
      this.props.lichZombie ||
      this.props.henchmanZombie ||
      this.props.samuraiZombie
    );
    if (!hasAnyZombieAsset) {
        console.error("[WaveManager] FATAL ERROR: No zombie assets assigned! Spawning cannot start.");
        return;
    }
    if (!this.spawner) {
        this.pendingStart = true;
        return;
    }
    
    this.waveStartTime = Date.now();
    this.previousWaveDeathSeq = this.processedZombieDeathSeq;
    this.processedZombieDeathSeq = new Map<string, number>();
    this.sendLocalBroadcastEvent(Events.newWave, { wave, bossName: this.bossNameFor(wave) });

    // CLEANUP: Broadcast force cleanup to all ammo boxes (purge invisible/collected)
    this.sendNetworkBroadcastEvent(Events.forceCleanupAmmo, { keepCount: AMMO_WAVE_CARRYOVER });

    // CLEANUP: Delete old ammo boxes from our tracking array
    this.cleanupOldAmmo();
    this.cleanupOldSpeedDrops();
    this.placeSpeedDrops(2);

    // Reset stall watchdog
    this.lastActiveCount = -1;
    this.lastCountChangeTime = Date.now();

    // 1. START WAVE IN SPAWNER
    // CO-OP SCALING: each extra living player adds 25% more zombies (max 2.5x).
    // A solo player gets the same count as before.
    const coOpPlayers = Math.max(1, alivePlayers.length);
    const coOpBonus = Math.min(COOP_ZOMBIE_MAX_MULTIPLIER, 1 + (coOpPlayers - 1) * COOP_ZOMBIE_BONUS_PER_PLAYER);
    const totalZombies = Math.round(wave * spawnIncrease * coOpBonus);
    this.isSpawning = true;
    this.spawner.startWave(totalZombies, health, speed, wave, this.bossNameFor(wave));
    this.updateZombieCount();
  }

  /**
   * Disposes all spawn controllers and clears tracking sets.
   */
  clearControllers(): void {
     if (this.spawner) this.spawner.clearControllers();
  }

  /**
   * Cleans up old ammo boxes to prevent memory accumulation.
   * Called at the start of each wave to keep entity count low.
   * Deletes oldest ammo first if over the limit.
   */
  cleanupOldAmmo(): void {
    // 1. FILTER: Drop boxes that are gone (picked up, expired, or deleted) and free their controllers.
    this.ammoDrops = this.ammoDrops.filter(drop => {
      drop.entities = drop.entities.filter(e => {
        try { return e.isValidReference.get(); } catch { return false; }
      });
      if (drop.entities.length > 0) return true;
      if (!drop.ready) return true; // spawn still in flight
      this.releaseAmmoController(drop);
      return false;
    });

    // 2. TRIM: Delete oldest ammo boxes until we hit the 'keep' limit
    while (this.ammoDrops.length > AMMO_WAVE_CARRYOVER) {
      const oldAmmo = this.ammoDrops.shift();
      if (!oldAmmo) break;
      oldAmmo.entities.forEach(e => {
        try {
          if (e.isValidReference.get()) {
             this.world.deleteAsset(e, true);
          }
        } catch (err) { /* Ignore */ }
      });
      this.releaseAmmoController(oldAmmo);
    }
  }

  /** Server: a box was picked up or expired. Remove its record and free the spawn controller. */
  private onDespawnAmmo(data: { id: string }): void {
    if (!this.isServer()) return;
    const index = this.ammoDrops.findIndex(drop => drop.entities.some(e => this.treeHasId(e, data.id)));
    if (index < 0) return;
    const drop = this.ammoDrops[index];
    this.ammoDrops.splice(index, 1);
    this.releaseAmmoController(drop);
  }

  /** During a wave, keep the ground pile at the cap. Wave end still uses the smaller carryover. */
  private trimAmmoOnGround(): void {
    while (this.ammoDrops.length > MAX_AMMO_ON_GROUND) {
      const oldAmmo = this.ammoDrops.shift();
      if (!oldAmmo) break;
      oldAmmo.entities.forEach(e => {
        try {
          if (e.isValidReference.get()) this.world.deleteAsset(e, true);
        } catch {}
      });
      this.releaseAmmoController(oldAmmo);
    }
  }

  /** Unload and dispose an ammo spawn controller so old boxes do not leak. */
  private releaseAmmoController(drop: { controller: hz.SpawnController | null }): void {
    const sc = drop.controller;
    if (!sc) return;
    drop.controller = null;
    let finished = false;
    const done = () => {
      if (finished) return;
      finished = true;
      try { sc.dispose(); } catch (e) { /* ignore */ }
      this.fillAmmoPool();
    };
    try {
      sc.unload().then(done).catch(done);
    } catch (e) { done(); }
  }

  private ammoDropRotation(): hz.Quaternion {
    return hz.Quaternion.fromEuler(new hz.Vec3(90, 0, 90));
  }

  private makeAmmoController(): hz.SpawnController | null {
    if (!this.props.ammo) return null;
    return new hz.SpawnController(this.props.ammo, AMMO_HIDE_POS, this.ammoDropRotation(), hz.Vec3.one);
  }

  /** Keep a few fresh loaded controllers ready. Reused controllers can hang on spawn(). */
  private fillAmmoPool(): void {
    if (!this.isServer() || !this.ammoPoolOpen || !this.props.ammo) return;
    while (this.ammoPool.length < AMMO_POOL_READY) {
      const sc = this.makeAmmoController();
      if (!sc) break;
      this.ammoPool.push(sc);
      sc.load().catch(() => {});
    }
  }

  private takeAmmoController(): hz.SpawnController | null {
    const sc = this.ammoPool.shift() ?? this.makeAmmoController();
    this.fillAmmoPool();
    return sc;
  }

  private clearAmmoPool(): void {
    this.ammoPoolOpen = false;
    this.ammoPool.forEach(sc => {
      try { sc.dispose(); } catch (e) { /* ignore */ }
    });
    this.ammoPool = [];
  }

  private seatAmmoDrop(entities: hz.Entity[], pos: hz.Vec3): void {
    const rot = this.ammoDropRotation();
    entities.forEach(e => {
      if (!e) return;
      try { e.position.set(pos); } catch {}
      try { e.rotation.set(rot); } catch {}
    });
  }

  // -------------------------------------------------------------------------
  // POOL MANAGER (Event-Driven Spawning)
  // -------------------------------------------------------------------------



  // -------------------------------------------------------------------------
  // OPTIMIZATION: THROTTLED COUNT UPDATES
  // -------------------------------------------------------------------------

  /**
   * Schedules a zombie count broadcast.
   * OPTIMIZATION: Broadcasts are throttled to once per 500ms to reduce network traffic.
   * Multiple death events in quick succession are batched into a single broadcast.
   */
  scheduleCountUpdate(active?: number, total?: number, waveTotal?: number, remaining?: number, dying?: number, inFlight?: number, pending?: number, killed?: number): void {
      const now = Date.now();
      
      // If we recently broadcasted, mark as pending for later
      if (now - this.lastCountBroadcastTime < this.countBroadcastInterval) {
          if (!this.countBroadcastPending) {
              this.countBroadcastPending = true;
              // BUG FIX: Store handle so cleanup() can cancel before it fires on a dead component.
              this.countBroadcastTimer = this.async.setTimeout(() => {
                  this.countBroadcastTimer = null;
                  this.countBroadcastPending = false;
                  // Fetch fresh stats from spawner
                  this.updateZombieCount();
              }, this.countBroadcastInterval);
          }
          return;
      }
      
      // Broadcast immediately
      this.updateZombieCount(active, total, waveTotal, remaining, dying, inFlight, pending, killed);
  }

  /**
   * Broadcasts current zombie count to all clients.
   * Also checks for wave completion.
   */
  updateZombieCount(active?: number, total?: number, waveTotal?: number, remaining?: number, dying?: number, inFlight?: number, pending?: number, killed?: number): void {
      const now = Date.now();
      
      this.lastCountBroadcastTime = now;
      
      // Fetch from spawner if missing
      if (this.spawner) {
          if (active === undefined) active = this.spawner.getActiveCount();
          if (remaining === undefined) remaining = this.spawner.zombiesRemainingToSpawn;
          if (waveTotal === undefined || waveTotal === 0) waveTotal = this.spawner.waveTotalZombies;
          if (inFlight === undefined) inFlight = this.spawner.getInFlightCount();
          if (pending === undefined) pending = this.spawner.getPendingCount();
          if (dying === undefined) dying = this.spawner.getDyingCount();
      }
      
      // Fallback
      if (active === undefined) active = 0;
      if (remaining === undefined) remaining = 0;
      if (waveTotal === undefined) waveTotal = 0;
      if (inFlight === undefined) inFlight = 0;
      if (pending === undefined) pending = 0;
      if (dying === undefined) dying = 0;

      // Broadcast to HUD
      // count = currently active/alive zombies in world (cap pressure)
      // remaining = zombies not active yet (toSpawn + pending handoffs)
      // NOTE: `inFlight` overlaps with `pending`, so don't add both or it inflates totals.
      // NOTE: We keep `dying` out of HUD remaining so the right-side number drops
      // immediately on kill, but still include `dying` for win-condition safety.
      const unresolvedForDisplay = remaining + pending;
      const unresolvedForCompletion = unresolvedForDisplay + dying;
      const totalRemaining = active + unresolvedForCompletion;
      
      this.sendNetworkBroadcastEvent(Events.updateZombieCount, { 
          count: active,
          total: waveTotal,
          waveTotal: waveTotal,
          remaining: unresolvedForDisplay,
          loading: inFlight,
          pending,
          toSpawn: remaining
      });

      // --- STALL WATCHDOG ---
      // If 1-3 zombies remain with nothing in flight/pending and count hasn't
      // changed for WATCHDOG_TIMEOUT_MS, force a wave reset (zombie is stuck/lost).
      const watchdogEligible =
          wave >= this.WATCHDOG_MIN_WAVE &&
          active >= this.WATCHDOG_MIN_ZOMBIES &&
          active <= this.WATCHDOG_MAX_ZOMBIES &&
          remaining === 0 &&
          inFlight === 0 &&
          pending === 0;

      if (watchdogEligible) {
          if (active !== this.lastActiveCount) {
              this.lastActiveCount = active;
              this.lastCountChangeTime = now;
          } else {
              const inactiveTime = now - this.lastCountChangeTime;

              if (inactiveTime > this.WATCHDOG_TIMEOUT_MS) {
                  console.log("[WaveManager] WATCHDOG: Wave stalled with " + active + " zombies. Resetting...");
                  this.sendNetworkBroadcastEvent(Events.playerDied, { name: "Wave reset due to zombie count" });
                  this.lastActiveCount = -1;
                  this.lastCountChangeTime = now;
                  this.resetCurrentWave();
                  return;
              }
          }
      } else {
          this.lastActiveCount = -1;
      }

      // WIN CONDITION: All zombies dead and none remaining to spawn OR in flight/pending/dying
      // Guard against multiple timeouts stacking (prevents wave skipping)
      if (this.isSpawning && active === 0 && totalRemaining === 0 && waveTotal > 0 && !this.winConditionPending) {
          this.winConditionPending = true;
          // Warm unloaded controllers during the 1s clear window, before the next wave starts.
          this.spawner.preloadForNextWave();
          // BUG FIX: Store timer handle so onWaveReset/Skip can cancel it before it fires.
          // Without this, a reset followed by a fast wave-complete could call newWave() twice.
          this.winConditionTimer = this.async.setTimeout(() => {
              this.winConditionTimer = null;
              // Fetch fresh to be absolutely sure
              const fActive = this.spawner.getActiveCount();
              const fInFlight = this.spawner.getInFlightCount();
              const fRemaining = this.spawner.zombiesRemainingToSpawn;
              const fPending = this.spawner.getPendingCount();
              const fDying = this.spawner.getDyingCount();

              if (this.isSpawning && fActive === 0 && fRemaining === 0 && fInFlight === 0 && fPending === 0 && fDying === 0) {
                  this.increaseZombieStats();
                  this.newWave();
              }
              // Reset flag after check completes (whether or not new wave started)
              this.winConditionPending = false;
          }, 1000);
      }
  }

  // -------------------------------------------------------------------------
  // DIFFICULTY SCALING
  // -------------------------------------------------------------------------

  /**
   * Increases zombie stats for the next wave.
   * Called when all zombies in current wave are killed.
   * Also saves wave progress to persistent storage so it's not lost on crash/kick.
   */
  increaseZombieStats(): void {
    const completedWave = wave;

    wave++;
    health = Math.min(health * healthIncrease, maxHealth); 
    speed = Math.min(speed * SpeedIncrease, maxSpeed);

    this.sendWaveToHud();
    
    // Wave clear fanfare. Optional: plays only when waveClearSFX is assigned.
    const clearSFX = this.props.waveClearSFX?.as(hz.AudioGizmo);
    if (clearSFX) { clearSFX.stop(); clearSFX.play(); }

    // Play new wave sound effect
    // HORIZON BUG WORKAROUND: Audio double-play — always stop before play on AudioGizmo.
    const waveSFX = this.props.newWaveSFX?.as(hz.AudioGizmo);
    if (waveSFX) { waveSFX.stop(); waveSFX.play(); }

    // Track wave completion for stats
    if (this.waveStartTime > 0) {
        const duration = (Date.now() - this.waveStartTime) / 1000; 
        this.sendNetworkBroadcastEvent(Events.waveComplete, { wave: completedWave, duration }); 
    }
    
    // =========================================================================
    // WAVE HIGH SCORE PERSISTENCE
    // Saves highest wave reached for ALL alive players after each wave.
    // This ensures progress is saved even if players get kicked/disconnected.
    // =========================================================================
    this.saveWaveProgressForAllPlayers(completedWave);
  }
  
  /**
   * Saves wave progress to persistent storage and leaderboard for all alive players.
   * Only updates if current wave is higher than their stored high score.
   */
  private saveWaveProgressForAllPlayers(waveReached: number): void {
    if (!this.isServer()) return;
    
    const players = this.world.getPlayers();
    const serverId = this.world.getServerPlayer().id;
    
    for (const player of players) {
      if (player.id === serverId) continue;
      if (!playedThisMatch.has(player.id)) continue;
      
      // Delegate to PersistenceManager (Handles both Storage and Leaderboards)
      PersistenceManager.saveWave(this.world, player, waveReached);
    }
  }

  // -------------------------------------------------------------------------
  // ZOMBIE DEATH HANDLING
  // -------------------------------------------------------------------------

  /**
   * Handles zombie death: spawns ammo, recycles controller.
   * 
   * @param data.zombie - The zombie entity that died
   */
  zombieDeath(data: { zombie: hz.Entity, killer?: hz.Player, seq?: number }): void {
    if (!this.isServer()) return;
    const deathKey = data.zombie?.id?.toString?.() ?? '';
    if (deathKey && data.seq !== undefined) {
      const lastSeq = this.processedZombieDeathSeq.get(deathKey) ?? 0;
      if (data.seq <= lastSeq) return;
      this.processedZombieDeathSeq.set(deathKey, data.seq);
    }
    const zombie = data.zombie;

    // A death with no killer needs one replacement. handleZombieDeath owns that.
    // Do not also increment here.

    // Chance to spawn ammo pickup
    // FIX: Unlimited drops during wave (Cleanup only happens at end of wave)
    // BALANCE: the drop chance grows with the wave (41.6% on wave 1, up to 65%).
    const dropChance = Math.min(AMMO_DROP_MAX_CHANCE, ammoChance + Math.max(0, wave - 1) * AMMO_DROP_WAVE_STEP);
    if (Math.random() < dropChance && this.props.ammo) {
      const pos = zombie.position.get().add(hz.Vec3.up);
      const sc = this.takeAmmoController();
      if (sc) {
        // Track the controller with the box so it can be unloaded and freed when the box is gone.
        const drop = { controller: sc as hz.SpawnController | null, entities: [] as hz.Entity[], ready: false, x: pos.x, y: pos.y, z: pos.z };
        this.ammoDrops.push(drop);
        this.trimAmmoOnGround();
        const alreadyLoaded = (() => {
          try { return sc.currentState.get() === hz.SpawnState.Loaded; } catch { return false; }
        })();
        (alreadyLoaded ? Promise.resolve() : sc.load())
          .then(() => sc.spawn())
          .then(() => {
            let entities: hz.Entity[] = [];
            try { entities = sc.rootEntities.get() || []; } catch { entities = []; }
            if (!entities || entities.length === 0) {
              console.warn("[WaveManager] ammo spawn returned no entities.");
              drop.ready = true;
              const idx = this.ammoDrops.indexOf(drop);
              if (idx > -1) this.ammoDrops.splice(idx, 1);
              this.releaseAmmoController(drop);
              return;
            }
            this.seatAmmoDrop(entities, pos);
            entities.forEach(e => {
              if (e) {
                // Toggle false→true forces a replication packet even if AmmoBox.start()
                // already set visible=true (same-value sets are deduped by Horizon).
                try { e.visible.set(false); e.visible.set(true); } catch {}
                drop.entities.push(e);
              }
            });
            drop.ready = true;
          }).catch(e => {
            console.error("[WaveManager] Failed to spawn ammo pickup:", e);
            drop.ready = true;
            const idx = this.ammoDrops.indexOf(drop);
            if (idx > -1) this.ammoDrops.splice(idx, 1);
            this.releaseAmmoController(drop);
          });
      }
    }

    if (Math.random() < speedDropChance && this.props.speedDrop) {
      this.placeSpeedDrops(1);
    }
    
    // Hand off to Spawner. replace=true only for no-killer deaths during a live wave.
    if (this.spawner) {
        const replace = !data.killer && this.isSpawning;
        this.spawner.handleZombieDeath(zombie, replace);
    }
  }



  // -------------------------------------------------------------------------
  // GAME START/END
  // -------------------------------------------------------------------------

  /**
   * Starts the game: resets to wave 1 and begins spawning.
   */
  startGame(): void {
    if (!this.isServer()) return;
    if (!this.spawner) {
      this.pendingStart = true;
      return;
    }

    wave = 1;
    health = initHealth;
    speed = initSpeed;
    this.winConditionPending = false; // Reset flag for fresh game
    this.ammoPoolOpen = true;
    this.fillAmmoPool();
    this.newWave();
    
    this.sendWaveToHud();
    

  }

  /**
   * Ends the game: cleans up all zombies, ammo, and resets state.
   */
  endGame(): void {
    if (!this || !this.isServer()) return;
    
    // Reset stats to initial values
    health = initHealth;
    speed = initSpeed;
    this.isSpawning = false;
    this.winConditionPending = false; // Reset flag on game end
    if (this.winConditionTimer !== null) {
      this.async.clearTimeout(this.winConditionTimer);
      this.winConditionTimer = null;
    }
    if (this.countBroadcastTimer !== null) {
      this.async.clearTimeout(this.countBroadcastTimer);
      this.countBroadcastTimer = null;
    }
    if (this.waveTransitionTimer !== null) {
      this.async.clearTimeout(this.waveTransitionTimer);
      this.waveTransitionTimer = null;
    }
    this.clearControllers();
    
    // Cleanup all spawned ammo boxes and free their spawn controllers
    this.ammoDrops.forEach(drop => {
      drop.entities.forEach(ammo => {
        try {
          this.world.deleteAsset(ammo, true);
        } catch (e) { /* Ignore if already deleted */ }
      });
      this.releaseAmmoController(drop);
    });
    this.ammoDrops = [];
    this.clearAmmoPool();
    this.speedDrops.forEach(drop => this.removeSpeedDrop(drop));
    this.speedDrops = [];
  }

  /** Puts speed pickups on random spots of the zombie nav mesh. */
  private placeSpeedDrops(count: number): void {
    if (!this.isServer() || !this.props.speedDrop || count <= 0) return;
    this.randomNavPoints(count).then(points => {
      if (points.length === 0) {
        console.warn("[WaveManager] No nav point for a speed drop.");
        return;
      }
      points.forEach(pos => this.spawnSpeedDrop(pos));
    }).catch(e => {
      console.warn("[WaveManager] Speed drop nav sample failed", e);
    });
  }

  private async randomNavPoints(count: number): Promise<hz.Vec3[]> {
    const mesh = await this.zombieNavMesh();
    const anchors = spawnLocations.filter(e => {
      try { return e.isValidReference.get(); } catch { return false; }
    });
    const points: hz.Vec3[] = [];
    // Doors are on the arena. Sampling around the player put both balls at
    // their feet, and wave 1 had nobody on that floor yet.
    if (anchors.length === 0) return points;

    let tries = 0;
    while (points.length < count && tries < count * 24) {
      tries++;
      const anchor = anchors[Math.floor(Math.random() * anchors.length)];
      let origin: hz.Vec3 | null = null;
      let doorY = 0;
      try {
        const ap = anchor.position.get();
        doorY = ap.y;
        const floorGuess = new hz.Vec3(ap.x, doorY, ap.z);
        const nearDoor = mesh ? mesh.getNearestPoint(floorGuess, 6) : null;
        // Doors mark the play floor. A nav hit well above the door is the roof.
        if (nearDoor && nearDoor.y <= doorY + SPEED_FLOOR_SLACK) origin = nearDoor;
        else origin = floorGuess;
      } catch { origin = null; }
      if (!origin) continue;

      let spot = new hz.Vec3(origin.x, doorY + SPEED_DROP_LIFT, origin.z);
      if (mesh) {
        const ang = Math.random() * Math.PI * 2;
        const dir = new hz.Vec3(Math.cos(ang), 0, Math.sin(ang));
        const range = 6 + Math.random() * 10;
        let travel = 0;
        try {
          const hit = mesh.raycast(origin, dir, range);
          if (hit.hit && hit.distance < 2) continue;
          travel = hit.hit ? Math.max(4, hit.distance * 0.7) : range;
        } catch { continue; }
        const raw = new hz.Vec3(origin.x + dir.x * travel, doorY, origin.z + dir.z * travel);
        const snapped = mesh.getNearestPoint(raw, 2);
        if (!snapped) continue;
        if (snapped.y > doorY + SPEED_FLOOR_SLACK) continue;
        spot = new hz.Vec3(snapped.x, snapped.y + SPEED_DROP_LIFT, snapped.z);
      }
      if (this.tooCloseToSpeedDrop(spot, points)) continue;
      points.push(spot);
    }
    return points;
  }

  private tooCloseToSpeedDrop(spot: hz.Vec3, pending: hz.Vec3[]): boolean {
    const minSq = 8 * 8;
    const near = (other: hz.Vec3) => {
      const dx = other.x - spot.x;
      const dz = other.z - spot.z;
      return (dx * dx + dz * dz) < minSq;
    };
    if (pending.some(near)) return true;
    for (let i = 0; i < this.speedDrops.length; i++) {
      const drop = this.speedDrops[i];
      let other: hz.Vec3 | null = null;
      try {
        if (drop.root && drop.root.isValidReference.get()) other = drop.root.position.get();
      } catch {}
      if (!other) other = new hz.Vec3(drop.x, drop.y, drop.z);
      if (near(other)) return true;
    }
    return false;
  }

  private async zombieNavMesh(): Promise<nav.NavMesh | null> {
    if (this.speedNavMesh) return this.speedNavMesh;
    const meshes = await NavMeshManager.getInstance(this.world).getNavMeshes();
    // Pick the lowest mesh beside a door. The first mesh within 8m can be the roof.
    let best: nav.NavMesh | null = null;
    let bestY = Number.POSITIVE_INFINITY;
    for (let a = 0; a < spawnLocations.length; a++) {
      const anchor = spawnLocations[a];
      let door: hz.Vec3;
      try {
        if (!anchor.isValidReference.get()) continue;
        door = anchor.position.get();
      } catch { continue; }
      for (let i = 0; i < meshes.length; i++) {
        const point = meshes[i].getNearestPoint(door, 8);
        if (!point) continue;
        if (point.y > door.y + SPEED_FLOOR_SLACK) continue;
        if (point.y < bestY) {
          bestY = point.y;
          best = meshes[i];
        }
      }
    }
    this.speedNavMesh = best ?? (meshes.length > 0 ? meshes[0] : null);
    return this.speedNavMesh;
  }

  /** Unload the whole ball, collider included. Do not delete the collider as its own object. */
  private onDespawnSpeed(data: { id: string, x: number, y: number, z: number }): void {
    if (!this.isServer()) return;
    let index = -1;
    for (let i = 0; i < this.speedDrops.length; i++) {
      if (this.speedDropRecordMatches(this.speedDrops[i], data)) {
        index = i;
        break;
      }
    }
    if (index < 0) {
      console.warn(`[WaveManager] Collected speed ball was not in the spawn list. id ${data.id}`);
      return;
    }
    const drop = this.speedDrops[index];
    this.speedDrops.splice(index, 1);
    this.removeSpeedDrop(drop);
  }

  private speedDropRecordMatches(drop: { root: hz.Entity | null, x: number, y: number, z: number }, data: { id: string, x: number, y: number, z: number }): boolean {
    if (drop.root && this.speedDropMatches(drop.root, data)) return true;
    const dx = drop.x - data.x;
    const dy = drop.y - data.y;
    const dz = drop.z - data.z;
    return (dx * dx + dy * dy + dz * dz) < 9;
  }

  private removeSpeedDrop(drop: { controller: hz.SpawnController | null, root: hz.Entity | null, x: number, y: number, z: number }): void {
    const sc = drop.controller;
    drop.controller = null;
    if (sc) {
      const finish = () => {
        try { sc.dispose(); } catch {}
      };
      sc.unload().then(() => {
        finish();
      }).catch(e => {
        console.warn("[WaveManager] Speed ball unload failed", e);
        this.deleteSpeedRoot(drop.root);
        finish();
      });
      return;
    }
    this.deleteSpeedRoot(drop.root);
  }

  /** One delete of the spawn root. Children, including the collider, go with it. */
  private deleteSpeedRoot(root: hz.Entity | null): void {
    if (!root) return;
    this.world.deleteAsset(root, true).catch(e => {
      console.warn("[WaveManager] Speed ball unload failed", e);
    });
  }

  private speedDropMatches(root: hz.Entity, data: { id: string, x: number, y: number, z: number }): boolean {
    if (this.treeHasId(root, data.id)) return true;
    try {
      const p = root.position.get();
      const dx = p.x - data.x;
      const dy = p.y - data.y;
      const dz = p.z - data.z;
      return (dx * dx + dy * dy + dz * dz) < 9;
    } catch { return false; }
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

  /** The group root and the ball mesh both have to be shown. The static collider is left alone. */
  private showSpeedDrop(entity: hz.Entity): void {
    if (this.isSpeedCollider(entity)) return;
    try { entity.visible.set(true); } catch {}
    try {
      const kids = entity.children.get();
      for (let i = 0; i < kids.length; i++) this.showSpeedDrop(kids[i]);
    } catch {}
  }

  private isSpeedCollider(entity: hz.Entity): boolean {
    try { return entity.name.get().indexOf("UCX") === 0; } catch { return false; }
  }

  /**
   * The spawn lift and the ball mesh are not always the same height.
   * Move the root so the visible ball sits just above the floor.
   */
  private seatSpeedDrop(root: hz.Entity | null, floorY: number): void {
    if (!root) return;
    let visualY = floorY;
    let rootPos: hz.Vec3;
    try {
      rootPos = root.position.get();
      visualY = rootPos.y;
    } catch { return; }
    try {
      const kids = root.children.get();
      for (let i = 0; i < kids.length; i++) {
        const kid = kids[i];
        if (this.isSpeedCollider(kid)) continue;
        let kp: hz.Vec3;
        try { kp = kid.position.get(); } catch { continue; }
        const dx = kp.x - rootPos.x;
        const dz = kp.z - rootPos.z;
        if ((dx * dx + dz * dz) > 4) continue;
        if (kp.y > visualY) visualY = kp.y;
      }
    } catch {}
    const shift = visualY - (floorY + SPEED_DROP_SIT);
    if (Math.abs(shift) < 0.05) return;
    try {
      root.position.set(new hz.Vec3(rootPos.x, rootPos.y - shift, rootPos.z));
    } catch (e) {
      console.warn("[WaveManager] Could not set a speed ball height", e);
    }
  }

  /** Spawns the ball the same way a zombie is spawned, so unload can take the collider with it. */
  private spawnSpeedDrop(pos: hz.Vec3): void {
    const rot = hz.Quaternion.fromEuler(new hz.Vec3(0, Math.random() * 360, 0));
    const controller = new hz.SpawnController(this.props.speedDrop!, pos, rot, hz.Vec3.one);
    const drop = { controller: controller as hz.SpawnController | null, root: null as hz.Entity | null, x: pos.x, y: pos.y, z: pos.z };
    this.speedDrops.push(drop);
    controller.spawn().then(() => {
      this.rememberSpeedRoot(drop, pos);
    }).catch(e => {
      console.warn("[WaveManager] Speed controller spawn failed, using a plain spawn", e);
      drop.controller = null;
      this.world.spawnAsset(this.props.speedDrop!, pos, rot, hz.Vec3.one).then(entities => {
        drop.root = entities && entities.length > 0 ? entities[0] : null;
        if (!drop.root) {
          console.warn("[WaveManager] speed drop returned no entities.");
          return;
        }
        this.showSpeedDrop(drop.root);
        this.finishSpeedSpawn(drop.root, pos);
      }).catch(err => {
        console.error("[WaveManager] Failed to spawn speed pickup:", err);
      });
    });
  }

  private rememberSpeedRoot(drop: { controller: hz.SpawnController | null, root: hz.Entity | null, x: number, y: number, z: number }, pos: hz.Vec3): void {
    let roots: hz.Entity[] = [];
    try {
      if (drop.controller) roots = drop.controller.rootEntities.get() || [];
    } catch {}
    drop.root = roots.length > 0 ? roots[0] : null;
    for (let i = 0; i < roots.length; i++) this.showSpeedDrop(roots[i]);
    this.finishSpeedSpawn(drop.root, pos);
    const floorY = pos.y - SPEED_DROP_LIFT;
    this.seatSpawnedBall(drop, floorY);
    this.async.setTimeout(() => this.seatSpawnedBall(drop, floorY), 250);
    this.async.setTimeout(() => this.seatSpawnedBall(drop, floorY), 800);
  }

  /** Lower every spawned piece. The gold ball is not always the first root. */
  private seatSpawnedBall(drop: { controller: hz.SpawnController | null, root: hz.Entity | null }, floorY: number): void {
    let roots: hz.Entity[] = [];
    try {
      if (drop.controller) roots = drop.controller.rootEntities.get() || [];
    } catch {}
    if (roots.length === 0 && drop.root) roots = [drop.root];
    for (let i = 0; i < roots.length; i++) this.seatSpeedDrop(roots[i], floorY);
  }

  private finishSpeedSpawn(root: hz.Entity | null, pos: hz.Vec3): void {
    this.trimSpeedDrops(8);
    this.seatSpawnedBall({ controller: null, root }, pos.y - SPEED_DROP_LIFT);
    let landed = pos;
    try { if (root) landed = root.position.get(); } catch {}
    for (let i = 0; i < this.speedDrops.length; i++) {
      const drop = this.speedDrops[i];
      if (drop.x === pos.x && drop.z === pos.z) {
        drop.y = landed.y;
        break;
      }
    }
    const dx = landed.x - pos.x;
    const dy = landed.y - pos.y;
    const dz = landed.z - pos.z;
    if ((dx * dx + dy * dy + dz * dz) > 16) {
      console.warn("[WaveManager] Speed drop did not land on the requested spot. The asset root may be offset from the ball.");
    }
  }

  private cleanupOldSpeedDrops(): void {
    this.speedDrops = this.speedDrops.filter(drop => {
      if (!drop.root) return drop.controller !== null;
      try { return drop.root.isValidReference.get(); } catch { return false; }
    });
    this.trimSpeedDrops(SPEED_WAVE_CARRYOVER);
  }

  private trimSpeedDrops(keepCount: number): void {
    while (this.speedDrops.length > keepCount) {
      const drop = this.speedDrops.shift();
      if (drop) this.removeSpeedDrop(drop);
    }
  }

  /**
   * Resets the current wave (e.g. if bugged).
   * Kills all zombies and restarts the wave logic.
   */
  private onWaveReset(data: { player: hz.Player }): void {
    if (!this.isServer()) return;
    if (!data || !AccessControl.canRunModCommands(this.world, data.player)) return;
    this.resetCurrentWave();
  }

  /** Server-only wave restart. Admin pads and the stall watchdog both use this. */
  private resetCurrentWave(): void {
    if (!this.isServer()) return;

    console.log("[WaveManager] Resetting Wave " + wave);

    // Stop current spawning
    this.isSpawning = false;

    // BUG FIX: Cancel any pending win-condition confirmation so it can't start a second wave
    // concurrently with the reset's newWave() call 1 second from now.
    if (this.winConditionTimer !== null) {
        this.async.clearTimeout(this.winConditionTimer);
        this.winConditionTimer = null;
    }
    this.winConditionPending = false;

    // Force kill connected zombies to clear the board
    this.spawner.forceKillAll();

    // BUG FIX: Store handle — rapid double-reset could queue two concurrent newWave() calls.
    if (this.waveTransitionTimer !== null) {
        this.async.clearTimeout(this.waveTransitionTimer);
    }
    this.waveTransitionTimer = this.async.setTimeout(() => {
        this.waveTransitionTimer = null;
        this.newWave();
    }, 1000);
  }

  /**
   * Skips to the next wave, or jumps to data.targetWave when it is above 0.
   * Kills all zombies and starts the new wave.
   */
  private onWaveSkip(data: { player: hz.Player, targetWave?: number }): void {
    if (!this.isServer()) return;
    if (!AccessControl.canRunModCommands(this.world, data.player)) return;

    const target = data && typeof data.targetWave === 'number' ? Math.floor(data.targetWave) : 0;
    if (target > 0 && !AccessControl.canRunAdminCommands(this.world, data.player)) return;
    console.log("[WaveManager] Skip from Wave " + wave + (target > 0 ? " to Wave " + target : " to next wave"));

    // Stop and Clear
    this.isSpawning = false;

    // BUG FIX: Cancel pending win-condition timer (same race as onWaveReset).
    if (this.winConditionTimer !== null) {
        this.async.clearTimeout(this.winConditionTimer);
        this.winConditionTimer = null;
    }
    this.winConditionPending = false;

    this.spawner.forceKillAll();

    // BUG FIX: Store handle — rapid double-skip could queue two concurrent newWave() calls.
    if (this.waveTransitionTimer !== null) {
        this.async.clearTimeout(this.waveTransitionTimer);
    }

    // Increment Wave, or jump to the target wave.
    if (target > 0) {
        wave = Math.max(1, target);
        // Rebuild health and speed for the target wave from the wave 1 base values.
        health = Math.min(initHealth * Math.pow(healthIncrease, wave - 1), maxHealth);
        speed = Math.min(initSpeed * Math.pow(SpeedIncrease, wave - 1), maxSpeed);
    } else {
        wave++;
        health = Math.min(health * healthIncrease, maxHealth);
        speed = Math.min(speed * SpeedIncrease, maxSpeed);
    }

    this.sendWaveToHud();
    
    // Restart
    this.waveTransitionTimer = this.async.setTimeout(() => {
        this.waveTransitionTimer = null;
        this.newWave();
    }, 1000);
  }

  cleanup(): void {
    if (this.winConditionTimer !== null) {
      this.async.clearTimeout(this.winConditionTimer);
      this.winConditionTimer = null;
    }
    if (this.countBroadcastTimer !== null) {
      this.async.clearTimeout(this.countBroadcastTimer);
      this.countBroadcastTimer = null;
    }
    if (this.waveTransitionTimer !== null) {
      this.async.clearTimeout(this.waveTransitionTimer);
      this.waveTransitionTimer = null;
    }
    if (this.ammoPreloader !== null) {
      try { this.ammoPreloader.dispose(); } catch (e) { /* ignore */ }
      this.ammoPreloader = null;
    }
    this.clearAmmoPool();
    // BUG FIX: Stop the spawner's watchdog interval and dispose controllers.
    // Without this, the 5s watchdog interval continues running after WaveManager is
    // destroyed, calling notifyUpdate() on a dead component and leaking controllers.
    if (this.spawner) {
      this.spawner.stopWatchdog();
      this.spawner.clearControllers();
    }
  }
}

hz.Component.register(WaveManager);
