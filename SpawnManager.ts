import * as hz from 'horizon/core';
import { Events } from 'Events';
import { spawnLocations } from 'ZombieSpawnPoint';
import { getBossTrait } from 'BossTraits';
import { alivePlayers, playerPositionCache } from 'GameState';

/**
 * SPAWN MANAGER
 * Handles zombie pooling, spawning logic (LRU), and recycling.
 * Decoupled from WaveManager to reduce complexity.
 */

// POOL CONFIG
const MAX_CONCURRENT_ZOMBIES = 15;
const ZOMBIE_REMOVAL_DELAY = 4.0; // Seconds — allow death animation to finish before vanish
const SPAWN_STAGGER_MS = 400;
const MAX_SPAWNING = 3;
const JANITOR_STUCK_MS = 150000;
// SAFE SPAWN: do not spawn a zombie within this distance of a living player.
const SAFE_SPAWN_DIST = 7;
const SAFE_SPAWN_DIST_SQ = SAFE_SPAWN_DIST * SAFE_SPAWN_DIST;
// If every door is close to a player, wait 1s and retry. After this many retries,
// spawn at the door farthest from players so the wave never stalls.
const UNSAFE_RETRY_LIMIT = 4;

export class SpawnManager {
  // CONFIG
  private world: hz.World;
  private component: hz.Component<any>;
  private async: any;
  private props: any; // Reference to WaveManager props (for assets)

  // STATE
  private controllers: hz.SpawnController[] = [];
  private controllerTimestamps: Map<hz.SpawnController, number> = new Map();
  /** Prefab kind for each pool controller, so later waves can rebuild a tougher mix. */
  private controllerKind = new Map<hz.SpawnController, string>();
  private reservedControllers = new Set<hz.SpawnController>();
  private zombieToController = new Map<bigint, hz.SpawnController>();
  private dyingZombies = new Set<hz.Entity>();
  // BUG FIX: Track dying zombies by ID (bigint) instead of object reference.
  // hz.Entity wrappers from different call sites (rootEntities.get() vs Events.zombieDeath data)
  // are different JS objects for the same entity, so Set.has() by reference always returns false.
  // Using IDs ensures dying zombies are properly excluded from getActiveCount().
  private dyingZombieIds = new Set<bigint>();
  
  // WAVE STATE
  public zombiesRemainingToSpawn = 0;
  public waveTotalZombies = 0;
  private currentHealth = 100;
  private currentSpeed = 1.0;
  private currentWave = 1;
  // One lich (or fallback) on every 5th wave. bossLeft stays 1 until that spawn is queued.
  private bossLeft = 0;
  private bossController: hz.SpawnController | null = null;
  private bossHealth = 100;
  private bossSpeed = 1.0;
  private bossName = '';
  /** Prefab rolled for this boss wave. A failed spawn rebuilds the same one. */
  private bossPrefab: hz.Asset | null = null;
  /** Asset id of the last boss model, so the next boss wave can pick a different one. */
  private lastBossAssetId = '';
  private isClearing = false;
  private pendingSpawnCount = 0;
  private killedZombiesCount = 0;
  // BUG FIX: Generation counter — incremented on every clearControllers()/startWave() so that
  // delayed death-cleanup timers from the previous wave silently discard themselves instead of
  // calling unload() on already-disposed SpawnControllers.
  private waveGeneration = 0;
  // HORIZON BUG WORKAROUND: Timer/Interval race conditions after destroy — use number, not any.
  private spawnRetryTimer: number | null = null;
  // Stagger and 90s spawn-timeout handles. Reset/skip must cancel these. A callback
  // that outlives the wave will otherwise decrement the next wave's remaining count
  // and call spawn() on a controller startWave already disposed.
  private pendingSpawnTimers: number[] = [];
  /** Consecutive waits because every spawn point was too close to a player. */
  private unsafeSpawnRetries = 0;

  constructor(world: hz.World, component: hz.Component<any>, async: any, props: any) {
    this.world = world;
    this.component = component;
    this.async = async;
    this.props = props;
  }

  /**
   * Initializes the zombie pool for a new wave.
   */
  public startWave(totalZombies: number, health: number, speed: number, waveNum: number, bossName: string = ''): void {
     // Drop any spawn attempt still in flight from the previous wave before counters reset.
     this.waveGeneration++;
     this.clearPendingSpawnTimers();
     this.currentHealth = health;
     this.currentSpeed = speed;
     this.currentWave = waveNum;
     this.bossName = bossName;
     
      this.zombiesRemainingToSpawn = totalZombies;
      this.waveTotalZombies = totalZombies;
      this.pendingSpawnCount = 0;
      this.killedZombiesCount = 0;
      this.unsafeSpawnRetries = 0;
      this.zombieToController.clear();
      this.reservedControllers.clear();
      this.clearSpawnRetry();
     
     const targetPoolSize = Math.min(totalZombies, MAX_CONCURRENT_ZOMBIES);

     // Keep controllers that are already Loaded or Loading — their bundles are cached/in-progress.
     // Disposing a Loading controller cancels the download so the cache never populates, which
     // was the root cause of the infinite spawn-timeout loop on first visit.
     this.controllers = this.controllers.filter(sc => {
         const state = sc.currentState.get();
         if (state === hz.SpawnState.Loaded || state === hz.SpawnState.Loading) return true;
         // Unload before disposing so the entity is properly despawned.
         // dispose() alone on an Active controller orphans the entity — body stays in the world.
         if (state === hz.SpawnState.Active || state === hz.SpawnState.Unloading) {
             try { sc.unload(); } catch {}
         }
         try { sc.dispose(); } catch {}
         this.controllerKind.delete(sc);
         return false;
     });
     this.controllerTimestamps.clear();

     // Drop idle controllers whose type should not appear this wave, then refill
     // with the current wave mix. Keep Loading so a bundle download is not cancelled.
     this.controllers = this.controllers.filter(sc => {
         if (sc === this.bossController) return true;
         let state = hz.SpawnState.Unloaded;
         try { state = sc.currentState.get(); } catch { return true; }
         if (state === hz.SpawnState.Loading) return true;
         const kind = this.controllerKind.get(sc) ?? '';
         if (kind && this.weightFor(kind, this.currentWave) > 0) return true;
         this.disposePoolController(sc);
         return false;
     });

     // Fill remaining slots with fresh Unloaded controllers.
     // spawnNextBatch() handles load() with a 90s timeout — pre-loading here has
     // no timeout and hangs permanently if Horizon is syncing a mid-wave player join.
     while (this.controllers.length < targetPoolSize) {
         const sc = this.createFreshController();
         if (!sc) break;
         this.controllers.push(sc);
     }

    this.prepareBoss();

    // Kickstart
    this.spawnNextBatch();
    this.startWatchdog(); 
  }

  /** Every 5th wave, one pool slot is a random assigned zombie with boss health. */
  private prepareBoss(): void {
      this.bossLeft = 0;
      this.bossController = null;
      this.bossPrefab = null;
      this.bossHealth = this.currentHealth;
      this.bossSpeed = this.currentSpeed;
      if (this.currentWave <= 0 || this.currentWave % 5 !== 0) return;

      const choices = this.bossChoices();
      if (choices.length === 0) {
          console.warn(`[SpawnManager] Wave ${this.currentWave} is a boss wave but no zombie asset is assigned.`);
          return;
      }
      const pick = this.rollBossChoice(choices);
      this.bossPrefab = pick.asset;
      this.lastBossAssetId = pick.asset.id.toString();
      const sc = this.createBossController();
      if (!sc) return;
      this.bossController = sc;
      this.bossLeft = 1;
      // Wave 5 normals are about 150 HP. 8x of that died in a few headshots.
      // 5000 HP plus the damage cut in Zombie.hitZombie is a real fight.
      this.bossHealth = Math.min(Math.max(5000, Math.round(this.currentHealth * 20)), 15000);
      this.bossSpeed = Math.max(0.55, this.currentSpeed * 0.55);
      // Boss trait: each boss name has its own health and speed multiplier.
      const trait = getBossTrait(this.bossName);
      this.bossHealth = Math.round(this.bossHealth * trait.healthMultiplier);
      this.bossSpeed = this.bossSpeed * trait.speedMultiplier;
      this.controllers.push(sc);
      if (choices.length < 2) {
          console.warn('[SpawnManager] Only one zombie prefab is assigned on Wave Manager, so every boss uses that model.');
      }
  }

  /** One entry per assigned prefab. The same asset in two slots counts once. */
  private bossChoices(): { name: string, asset: hz.Asset }[] {
      const choices: { name: string, asset: hz.Asset }[] = [];
      const seen = new Set<string>();
      const add = (name: string, asset: hz.Asset | undefined) => {
          if (!asset) return;
          const key = asset.id.toString();
          if (seen.has(key)) return;
          seen.add(key);
          choices.push({ name, asset });
      };
      add('FEMALE', this.props.femaleZombie);
      add('MALE', this.props.maleZombie);
      add('SKELETON', this.props.skeletonZombie);
      add('LICH', this.props.lichZombie);
      add('HENCHMAN', this.props.henchmanZombie);
      add('SAMURAI', this.props.samuraiZombie);
      return choices;
  }

  /** Pick a model, skipping the one used for the previous boss when another exists. */
  private rollBossChoice(choices: { name: string, asset: hz.Asset }[]): { name: string, asset: hz.Asset } {
      let pool = choices;
      if (choices.length > 1 && this.lastBossAssetId) {
          const others = choices.filter(choice => choice.asset.id.toString() !== this.lastBossAssetId);
          if (others.length > 0) pool = others;
      }
      return pool[Math.floor(Math.random() * pool.length)];
  }

  private assignedZombiePrefabs(): hz.Asset[] {
      return this.assignedZombieChoices().map(choice => choice.asset);
  }

  private assignedZombieChoices(): { kind: string, asset: hz.Asset }[] {
      const choices: { kind: string, asset: hz.Asset }[] = [];
      if (this.props.femaleZombie) choices.push({ kind: 'FEMALE', asset: this.props.femaleZombie });
      if (this.props.maleZombie) choices.push({ kind: 'MALE', asset: this.props.maleZombie });
      if (this.props.skeletonZombie) choices.push({ kind: 'SKELETON', asset: this.props.skeletonZombie });
      if (this.props.lichZombie) choices.push({ kind: 'LICH', asset: this.props.lichZombie });
      if (this.props.henchmanZombie) choices.push({ kind: 'HENCHMAN', asset: this.props.henchmanZombie });
      if (this.props.samuraiZombie) choices.push({ kind: 'SAMURAI', asset: this.props.samuraiZombie });
      return choices;
  }

  /**
   * Early waves stay mostly male and female. Later waves raise skeleton,
   * henchman, samurai, and lich odds. Weight 0 keeps that type out until its wave.
   */
  private weightFor(kind: string, wave: number): number {
      if (kind === 'FEMALE' || kind === 'MALE') {
          if (wave <= 2) return 10;
          if (wave <= 5) return 6;
          if (wave <= 8) return 3;
          return 2;
      }
      if (kind === 'SKELETON') {
          if (wave <= 2) return 2;
          if (wave <= 5) return 5;
          return 6;
      }
      if (kind === 'HENCHMAN' || kind === 'SAMURAI') {
          if (wave <= 3) return 0;
          if (wave <= 6) return 3;
          if (wave <= 9) return 6;
          return 8;
      }
      if (kind === 'LICH') {
          if (wave <= 4) return 0;
          if (wave <= 7) return 2;
          return 4;
      }
      return 1;
  }

  private pickWeightedPrefab(wave: number): { kind: string, asset: hz.Asset } | null {
      const choices = this.assignedZombieChoices();
      if (choices.length === 0) return null;
      let total = 0;
      const weights: number[] = [];
      for (let i = 0; i < choices.length; i++) {
          const w = Math.max(0, this.weightFor(choices[i].kind, wave));
          weights.push(w);
          total += w;
      }
      if (total <= 0) {
          const fallback = choices[Math.floor(Math.random() * choices.length)];
          return fallback;
      }
      let roll = Math.random() * total;
      for (let i = 0; i < choices.length; i++) {
          roll -= weights[i];
          if (roll <= 0) return choices[i];
      }
      return choices[choices.length - 1];
  }

  private makeController(choice: { kind: string, asset: hz.Asset }): hz.SpawnController {
      const sc = new hz.SpawnController(choice.asset, new hz.Vec3(0, -1500, 0), hz.Quaternion.one, hz.Vec3.one);
      this.controllerKind.set(sc, choice.kind);
      return sc;
  }

  private disposePoolController(sc: hz.SpawnController): void {
      try {
          const state = sc.currentState.get();
          if (state === hz.SpawnState.Active || state === hz.SpawnState.Loading || state === hz.SpawnState.Unloading) {
              try { sc.unload(); } catch {}
          }
      } catch {}
      try { sc.dispose(); } catch {}
      this.controllerKind.delete(sc);
      this.controllerTimestamps.delete(sc);
  }

  private createBossController(): hz.SpawnController | null {
      const prefab = this.bossPrefab;
      if (!prefab) return null;
      return new hz.SpawnController(prefab, new hz.Vec3(0, -1500, 0), hz.Quaternion.one, hz.Vec3.one);
  }

  private claimBoss(sc: hz.SpawnController): boolean {
      if (this.bossLeft <= 0 || sc !== this.bossController) return false;
      this.bossLeft = 0;
      return true;
  }

  /** Put the boss back in the queue. If its controller was disposed, rebuild the same model. */
  private restoreBoss(sc: hz.SpawnController, disposed: boolean): void {
      this.bossLeft = 1;
      if (!disposed) return;
      const fresh = this.createBossController();
      if (!fresh) return;
      this.bossController = fresh;
      const idx = this.controllers.indexOf(sc);
      if (idx > -1) this.controllers[idx] = fresh;
      else this.controllers.push(fresh);
  }

  /**
   * One extra zombie for a stuck or failsafe death.
   * WaveManager used to call this directly. handleZombieDeath now owns that
   * path, but this method stays so the call still typechecks.
   */
  public refundZombie(): void {
      if (this.isClearing) return;
      this.zombiesRemainingToSpawn++;
  }

  public clearControllers(): void {
      // Advance generation so any in-flight death timers discard themselves.
      this.waveGeneration++;
      this.stopWatchdog();
      this.clearSpawnRetry();
      this.clearPendingSpawnTimers();
      if (this.controllers) {
           this.controllers.forEach(sc => {
             try {
               const s = sc.currentState.get();
               if (s === hz.SpawnState.Active || s === hz.SpawnState.Loading) {
                 sc.unload();
               }
             } catch (e) { /* ignore stale controllers */ }
             try { sc.dispose(); } catch (e) { /* ignore */ }
           });
      }
      this.controllers = [];
      this.dyingZombies.clear();
      this.dyingZombieIds.clear();
      this.reservedControllers.clear();
      this.zombieToController.clear();
      this.controllerTimestamps.clear();
      this.controllerKind.clear();
      this.pendingSpawnCount = 0;
      this.bossLeft = 0;
      this.bossController = null;
  }

  /**
   * Forces all zombies to unload immediately.
   * Used for Game Reset / Wave Skip.
   */
  public forceKillAll(): void {
      this.isClearing = true;
      // HORIZON BUG WORKAROUND: Async spawn callbacks can resolve after a reset.
      // Bump generation and cancel queued timers before zeroing counters.
      this.waveGeneration++;
      this.clearPendingSpawnTimers();
      this.clearSpawnRetry();
      if (this.controllers) {
          this.controllers.forEach(sc => {
              // Only unload active ones
              const s = sc.currentState.get();
              if (s === hz.SpawnState.Active || s === hz.SpawnState.Loading) {
                  sc.unload();
              }
          });
      }
      // Reset counters immediately
      this.dyingZombies.clear();
      this.dyingZombieIds.clear();
      this.zombiesRemainingToSpawn = 0;
      this.pendingSpawnCount = 0;
      this.killedZombiesCount = 0;
      this.reservedControllers.clear();
      this.zombieToController.clear();
      this.controllerTimestamps.clear();
      this.controllerKind.clear();
      this.bossLeft = 0;
      this.bossController = null;
      this.isClearing = false;
      this.notifyUpdate();
  }

  private clearSpawnRetry(): void {
      if (this.spawnRetryTimer) {
          this.async.clearTimeout(this.spawnRetryTimer);
          this.spawnRetryTimer = null;
      }
  }

  private trackSpawnTimer(id: number): void {
      this.pendingSpawnTimers.push(id);
  }

  private untrackSpawnTimer(id: number): void {
      const idx = this.pendingSpawnTimers.indexOf(id);
      if (idx > -1) this.pendingSpawnTimers.splice(idx, 1);
  }

  private clearPendingSpawnTimers(): void {
      const timers = this.pendingSpawnTimers;
      this.pendingSpawnTimers = [];
      for (const id of timers) {
          try { this.async.clearTimeout(id); } catch { /* already fired */ }
      }
  }

  /** True when this spawn attempt belongs to a wave that has since been reset. */
  private isStaleSpawn(gen: number): boolean {
      return gen !== this.waveGeneration || this.isClearing;
  }

  private scheduleSpawnRetry(delayMs: number = 1000): void {
      if (this.spawnRetryTimer || this.isClearing) return;
      this.spawnRetryTimer = this.async.setTimeout(() => {
          this.spawnRetryTimer = null;
          this.spawnNextBatch();
      }, delayMs);
  }

  private getValidSpawnLocations(): hz.Entity[] {
      return spawnLocations.filter((location) => {
          try {
              return !!location && location.isValidReference.get();
          } catch {
              return false;
          }
      });
  }

  /** Squared distance from a spawn point to the nearest living player. Infinity if no player. */
  private nearestPlayerDistSq(location: hz.Entity): number {
      let pos: hz.Vec3;
      try { pos = location.position.get(); } catch { return Infinity; }
      const players = alivePlayers.length > 0 ? alivePlayers : this.world.getPlayers();
      let closest = Infinity;
      for (let i = 0; i < players.length; i++) {
          const p = players[i];
          try {
              if (!p || !p.isValidReference.get()) continue;
              const pPos = playerPositionCache.get(p.id) ?? p.position.get();
              const dx = pPos.x - pos.x, dy = pPos.y - pos.y, dz = pPos.z - pos.z;
              const dSq = dx * dx + dy * dy + dz * dz;
              if (dSq < closest) closest = dSq;
          } catch { /* skip bad player wrapper */ }
      }
      return closest;
  }

  /** True if at least one spawn point is far enough from every living player. */
  private hasSafeSpawnLocation(candidates: hz.Entity[]): boolean {
      for (let i = 0; i < candidates.length; i++) {
          if (this.nearestPlayerDistSq(candidates[i]) >= SAFE_SPAWN_DIST_SQ) return true;
      }
      return false;
  }

  private pickSpawnLocation(candidates: hz.Entity[]): hz.Entity {
      // Prefer a door at least SAFE_SPAWN_DIST from every player.
      const safe = candidates.filter(loc => this.nearestPlayerDistSq(loc) >= SAFE_SPAWN_DIST_SQ);
      if (safe.length > 0) return safe[Math.floor(Math.random() * safe.length)];
      // All doors are close (players are standing on them): use the farthest one.
      let best = candidates[0];
      let bestDistSq = -1;
      for (let i = 0; i < candidates.length; i++) {
          const dSq = this.nearestPlayerDistSq(candidates[i]);
          if (dSq > bestDistSq) { bestDistSq = dSq; best = candidates[i]; }
      }
      return best;
  }

  private canScheduleController(sc: hz.SpawnController): boolean {
      if (this.reservedControllers.has(sc)) return false;
      const state = sc.currentState.get();
      if (state === hz.SpawnState.Unloaded) return true;
      if (state !== hz.SpawnState.Loaded) return false;

      const roots = sc.rootEntities.get();
      return !roots || roots.length === 0;
  }

  /**
   * Pre-loads all idle controllers so they're in Loaded state when the next wave's spawn() fires.
   * Called during the win-condition confirmation window (1s between wave end and wave start),
   * hiding load latency inside the gap the player already waits through.
   */
  public preloadForNextWave(): void {
      // Rebuild the idle pool for the coming wave so the clear gap loads the tougher mix.
      this.rebuildIdlePool(this.currentWave + 1);
      this.controllers.forEach(sc => {
          try {
              if (sc.currentState.get() === hz.SpawnState.Unloaded) {
                  sc.load().catch(() => {});
              }
          } catch {}
      });
  }

  /** Replace idle pool slots with the mix for the given wave. Loading slots stay. */
  private rebuildIdlePool(wave: number): void {
      const target = Math.max(this.controllers.length, 1);
      this.controllers = this.controllers.filter(sc => {
          if (sc === this.bossController) return true;
          let state = hz.SpawnState.Unloaded;
          try { state = sc.currentState.get(); } catch { return true; }
          if (state === hz.SpawnState.Loading || state === hz.SpawnState.Active) return true;
          this.disposePoolController(sc);
          return false;
      });
      while (this.controllers.length < target) {
          const pick = this.pickWeightedPrefab(wave);
          if (!pick) break;
          this.controllers.push(this.makeController(pick));
      }
  }

  /**
   * Creates the full zombie pool and begins loading all controllers.
   * Call once at game-server start so wave-1 spawn() skips the load step entirely.
   */
  public preloadPool(targetSize: number = MAX_CONCURRENT_ZOMBIES): void {
      const choices = this.assignedZombieChoices();
      if (choices.length === 0) return;

      // Load one controller per variant first — guarantees all bundles get cached.
      for (const choice of choices) {
          if (this.controllers.length >= targetSize) break;
          this.controllers.push(this.makeController(choice));
      }
      // Fill remaining slots with the wave 1 mix.
      while (this.controllers.length < targetSize) {
          const pick = this.pickWeightedPrefab(1);
          if (!pick) break;
          this.controllers.push(this.makeController(pick));
      }
      this.controllers.forEach(sc => {
          try {
              if (sc.currentState.get() === hz.SpawnState.Unloaded) {
                  sc.load().catch(() => {});
              }
          } catch {}
      });
  }

  /**
   * Main Spawn Loop
   */
  public spawnNextBatch(): void {
      if (this.isClearing || this.zombiesRemainingToSpawn <= 0) return;

      const validSpawnLocations = this.getValidSpawnLocations();
      if (validSpawnLocations.length === 0) {
          this.scheduleSpawnRetry(1000);
          return;
      }
      // SAFE SPAWN: never pop a zombie next to a player. Wait a second and retry.
      // After a few retries, spawn at the door farthest from players so the wave never stalls.
      if (!this.hasSafeSpawnLocation(validSpawnLocations)) {
          if (this.unsafeSpawnRetries < UNSAFE_RETRY_LIMIT) {
              this.unsafeSpawnRetries++;
              this.scheduleSpawnRetry(1000);
              return;
          }
      } else {
          this.unsafeSpawnRetries = 0;
      }

      const availableWorkers = this.controllers.filter(sc => {
          return this.canScheduleController(sc);
      });

      if (availableWorkers.length === 0 && this.zombiesRemainingToSpawn > 0) {
          // Silent console log to avoid flooding during normal recycling
          // console.log(`[SpawnManager] No available workers for ${this.zombiesRemainingToSpawn} zombies. Waiting for recycling...`);
          this.scheduleSpawnRetry(250);
          return;
      }

		// A few at a time. The whole pool at once is what drops the meshes. A single file line is what emptied the fight.
		const gen = this.waveGeneration;
		availableWorkers.sort((a, b) => (a === this.bossController ? -1 : b === this.bossController ? 1 : 0));
		const room = MAX_SPAWNING - this.reservedControllers.size;
		if (room <= 0) return;
		const batch = availableWorkers.slice(0, room);
		batch.forEach((sc, index) => {
			this.reservedControllers.add(sc);
			if (this.isClearing || this.zombiesRemainingToSpawn <= 0) return;

			const staggerId = this.async.setTimeout(() => {
				this.untrackSpawnTimer(staggerId);
				if (this.isStaleSpawn(gen) || this.zombiesRemainingToSpawn <= 0) {
					this.reservedControllers.delete(sc);
					return;
				}

				const spawningBoss = this.claimBoss(sc);
				this.zombiesRemainingToSpawn--;
				this.pendingSpawnCount++;
				this.controllerTimestamps.set(sc, Date.now());
				this.notifyUpdate();

				// 90s timeout — bundles can take 30-60s to download on first visit.
				// Aborting too early caused infinite retry loops (the download never cached).
				let spawnSettled = false;
				let timeoutId = 0;
				const abandonSpawn = () => {
					spawnSettled = true;
					try { this.async.clearTimeout(timeoutId); } catch { /* already cleared */ }
					this.untrackSpawnTimer(timeoutId);
				};
				timeoutId = this.async.setTimeout(() => {
                    this.untrackSpawnTimer(timeoutId);
                    if (this.isStaleSpawn(gen) || spawnSettled) return;
                    spawnSettled = true;
                    console.warn(`[SpawnManager] Spawn timed out (90s) wave=${this.currentWave} — replacing controller and retrying.`);
                    if (this.pendingSpawnCount > 0) this.pendingSpawnCount--;
                    this.zombiesRemainingToSpawn++;
                    this.controllerTimestamps.delete(sc);
                    this.reservedControllers.delete(sc);
                    const idx = this.controllers.indexOf(sc);
                    try { sc.dispose(); } catch {}
                    if (spawningBoss) this.restoreBoss(sc, true);
                    if (idx > -1 && this.controllers[idx] === sc) {
                        const fresh = this.createFreshController();
                        if (fresh) this.controllers[idx] = fresh;
                        else this.controllers.splice(idx, 1);
                    }
                    this.notifyUpdate();
                    this.scheduleSpawnRetry(1000);
                }, 90000);
				this.trackSpawnTimer(timeoutId);

				// Skip load() if already Loaded (preloaded during lobby) — spawn() is near-instant.
				// Otherwise call load() first; may take 30-60s on first Quest visit.
				const alreadyLoaded = sc.currentState.get() === hz.SpawnState.Loaded;
				(alreadyLoaded ? Promise.resolve() : sc.load())
					.then(() => {
						if (this.isStaleSpawn(gen)) {
							abandonSpawn();
							return Promise.reject('settled');
						}
						if (spawnSettled) return Promise.reject('settled');
						return sc.spawn();
					})
					.then(() => {
						if (this.isStaleSpawn(gen) || spawnSettled) {
							abandonSpawn();
							return;
						}
						abandonSpawn();

						// HORIZON BUG WORKAROUND: spawn() can resolve with no entities after a cross-world invite.
						const roots = sc.rootEntities.get();
						if (!roots || roots.length === 0) {
							console.warn(`[SpawnManager] Spawn returned no root entity wave=${this.currentWave} — refunding.`);
							if (this.pendingSpawnCount > 0) this.pendingSpawnCount--;
							this.controllerTimestamps.delete(sc);
							this.reservedControllers.delete(sc);
							this.zombiesRemainingToSpawn++;
							if (spawningBoss) {
								try { sc.dispose(); } catch {}
								this.restoreBoss(sc, true);
							}
							this.notifyUpdate();
							this.scheduleSpawnRetry(500);
							return;
						}

						const candidates = this.getValidSpawnLocations();
						if (candidates.length === 0) {
							console.warn("[SpawnManager] No spawn points — refunding zombie.");
							if (this.pendingSpawnCount > 0) this.pendingSpawnCount--;
							this.controllerTimestamps.delete(sc);
							this.reservedControllers.delete(sc);
							this.zombiesRemainingToSpawn++;
							if (spawningBoss) this.bossLeft = 1;
							this.notifyUpdate();
							this.scheduleSpawnRetry(500);
							return;
						}

						const location = this.pickSpawnLocation(candidates);
						const zombie = roots[0];
						this.zombieToController.set(zombie.id, sc);
						this.component.sendLocalEvent(location, Events.queueZombie, {
							zombie,
							health: spawningBoss ? this.bossHealth : this.currentHealth,
							speed: spawningBoss ? this.bossSpeed : this.currentSpeed,
							wave: this.currentWave,
							isBoss: spawningBoss,
							bossName: spawningBoss ? this.bossName : '',
						});

						this.pendingSpawnCount--;
						this.controllerTimestamps.delete(sc);
						this.reservedControllers.delete(sc);
						this.notifyUpdate();
						this.spawnNextBatch();
					})
					.catch(e => {
						if (this.isStaleSpawn(gen) || spawnSettled || e === 'settled') return;
						abandonSpawn();
						console.error(`[SpawnManager] Spawn Error wave=${this.currentWave}: ${e}`);
						if (this.pendingSpawnCount > 0) this.pendingSpawnCount--;
						this.controllerTimestamps.delete(sc);
						this.reservedControllers.delete(sc);
						this.zombiesRemainingToSpawn++;
						// A failed boss spawn must come back as the same rolled model.
						// Replacing it with a normal controller made every boss look random-or-missing.
						try { sc.dispose(); } catch {}
						if (spawningBoss) {
							this.restoreBoss(sc, true);
						} else {
							const idx = this.controllers.indexOf(sc);
							if (idx > -1) {
								const fresh = this.createFreshController();
								if (fresh) this.controllers[idx] = fresh;
								else this.controllers.splice(idx, 1);
							}
						}
						this.notifyUpdate();
						this.scheduleSpawnRetry(1000);
					});
			}, index * SPAWN_STAGGER_MS);
			this.trackSpawnTimer(staggerId);
		});
	}

  // ============================================================================
  // SAFETY WATCHDOG
  // ============================================================================
  // HORIZON BUG WORKAROUND: Timer/Interval race conditions after destroy — use number, not any.
  private watchdogTimer: number | null = null;

  public startWatchdog(): void {
      if (this.watchdogTimer) this.async.clearInterval(this.watchdogTimer);
      
      this.watchdogTimer = this.async.setInterval(() => {
          const active = this.getActiveCount();
          const inFlight = this.getInFlightCount();
          const remaining = this.zombiesRemainingToSpawn;
          const pending = this.pendingSpawnCount;
          
          // VERIFY TOTAL INTEGRITY (RECOVERY MODE)
          // If the sum is lower than waveTotal, some zombies were "lost" (crashed/no refund)
          const dying = this.dyingZombies.size;
          const currentTotal = active + inFlight + remaining + pending + dying + this.killedZombiesCount;
          if (currentTotal < this.waveTotalZombies && !this.isClearing) {
              console.warn(`[SpawnManager] RECOVERY: Missing ${this.waveTotalZombies - currentTotal} zombies. Adjusting remaining pool.`);
              this.zombiesRemainingToSpawn += (this.waveTotalZombies - currentTotal);
              this.spawnNextBatch();
              return;
          }

          // RECOVERY: If spawning is idle but zombies remain, retry spawning.
          if (!this.isClearing && remaining > 0 && inFlight === 0 && pending === 0) {
              this.spawnNextBatch();
          }

          // 3. CONCURRENCY JANITOR (Leak Prevention)
          const now = Date.now();
          this.controllers.forEach(sc => {
              const state = sc.currentState.get();
              const startTime = this.controllerTimestamps.get(sc);

              // JANITOR: If stuck in Loading for too long or Active without entity
              if (startTime && (now - startTime > JANITOR_STUCK_MS)) {
                  const roots = sc.rootEntities.get();
                  const noRoots = !roots || roots.length === 0;

                  if (state === hz.SpawnState.Loading || (state === hz.SpawnState.Active && noRoots)) {
                      console.warn(`[SpawnManager] JANITOR: Reclaiming stuck controller (State: ${state}, NoRoots: ${noRoots})`);
                      if (roots && roots.length > 0) {
                          this.zombieToController.delete(roots[0].id);
                      }
                      sc.unload();
                      // Clear state to let them be picked up in next rotation
                      this.controllerTimestamps.delete(sc);
                      this.reservedControllers.delete(sc);

                      // Safety: Check if we need to decrement pending if it was stuck in loading
                      if (state === hz.SpawnState.Loading && this.pendingSpawnCount > 0) {
                          this.pendingSpawnCount--;
                      }

                      this.rebalanceAfterForcedRecycle();
                  }
              }
          });

          // HEARTBEAT: Always ping WaveManager so the win condition can re-check.
          // Without this, if the one-shot notifyUpdate() from the last zombie's
          // cleanup timer is missed (throttle race), the win condition never retries.
          this.notifyUpdate();
      }, 5000); // Check every 5 seconds
  }

  public stopWatchdog(): void {
      if (this.watchdogTimer) {
          this.async.clearInterval(this.watchdogTimer);
          this.watchdogTimer = null;
      }
  }

  public handleZombieDeath(zombie: hz.Entity, replace: boolean = false): void {
      let sc = this.zombieToController.get(zombie.id);
      if (!sc) {
          sc = this.controllers.find(c => {
              const roots = c.rootEntities.get();
              return roots && roots.length > 0 && roots[0].id === zombie.id;
          });
      }

      if (sc) {
        const controller = sc;
        this.zombieToController.delete(zombie.id);
        // One replacement for a no-killer death (stuck, despawn, failsafe).
        // Killer deaths must not add another zombie. The caller used to refund
        // here AND the orphan branch below refunded again, so one stray death
        // queued two extras and the wave count never matched.
        if (replace && !this.isClearing) {
          this.zombiesRemainingToSpawn++;
        }
        this.dyingZombies.add(zombie);
        // BUG FIX: Track by ID — entity wrappers from rootEntities.get() vs event data are
        // different JS objects, so Set.has() by reference returns false. ID comparison is reliable.
        try { this.dyingZombieIds.add(zombie.id); } catch {}

        this.notifyUpdate();

        // BUG FIX: Capture current generation so these timers self-discard after a
        // clearControllers() call. Without this, they call unload() on disposed controllers.
        const gen = this.waveGeneration;
        this.async.setTimeout(() => {
            if (this.waveGeneration !== gen) {
                // Wave was reset — clearControllers() already wiped dyingZombies, nothing to do.
                return;
            }
            // Hide just before unload so the death animation plays for the full delay window.
            try { if (zombie.isValidReference.get()) zombie.visible.set(false); } catch {}
            controller.unload();
            // BUG FIX: Do NOT clear dyingZombieIds here. Hand zombie to checkAndRecycle so it
            // clears the dying state only AFTER confirming the controller has exited Active/Unloading.
            // Clearing here (fixed 1s timer) races with the unload — if the controller is still
            // Unloading when dyingCount hits 0, the win condition fires and startWave() disposes
            // the Unloading controller without properly despawning the entity, leaving bodies on
            // the ground and the active count stuck > 0.
            this.async.setTimeout(() => {
                if (this.waveGeneration !== gen) {
                    this.dyingZombies.delete(zombie);
                    try { this.dyingZombieIds.delete(zombie.id); } catch {}
                    return;
                }
                this.checkAndRecycle(controller, zombie, gen);
            }, 500);
        }, ZOMBIE_REMOVAL_DELAY * 1000);
      } else if (replace && !this.isClearing) {
        // No controller for this death. Issue one replacement only when the caller
        // asked for it (no killer during a live wave). A normal kill with a missed
        // lookup must not add another zombie, and deaths during forceKillAll are dropped.
        console.warn("[SpawnManager] Zombie death received with no controller match; issuing one replacement.");
        this.zombiesRemainingToSpawn++;
        this.rebalanceAfterForcedRecycle();
      }
  }

  // BUG FIX: zombie + gen parameters let us bail safely and own the dying-state cleanup.
  // attempt caps at 100 (10s at 100ms each) to handle controllers stuck in Active/Unloading.
  private checkAndRecycle(sc: hz.SpawnController, zombie: hz.Entity, gen: number, attempt: number = 0): void {
      if (this.waveGeneration !== gen) {
          // Wave was reset mid-recycle — clearControllers() wiped dyingZombies already.
          // Still clear these defensively in case the reset happened between the two clears.
          this.dyingZombies.delete(zombie);
          try { this.dyingZombieIds.delete(zombie.id); } catch {}
          return;
      }
      const state = sc.currentState.get();
      const roots = (() => { try { return sc.rootEntities.get(); } catch { return null; } })();
      const hasRoots = !!roots && roots.length > 0;
      // Also wait when Loaded+roots: Horizon can keep the entity alive in Loaded state.
      // Disposing a Loaded+roots controller skips the entity despawn — body stays in world.
      const stillBusy =
          state === hz.SpawnState.Active ||
          state === hz.SpawnState.Loading ||
          state === hz.SpawnState.Unloading ||
          (state === hz.SpawnState.Loaded && hasRoots);
      if (stillBusy) {
          if (attempt < 100) {
              this.async.setTimeout(() => this.checkAndRecycle(sc, zombie, gen, attempt + 1), 100);
              return;
          }
          // 10s timeout: force one more unload attempt, then dispose regardless.
          console.warn(`[SpawnManager] checkAndRecycle: controller stuck (state=${state} roots=${hasRoots}) after 10s — force-unloading.`);
          try { sc.unload(); } catch {}
      }

      // Entity is despawned (or we forced past the stuck timeout).
      // NOW it is safe to clear the dying state — getDyingCount() will drop,
      // letting the win condition fire only after the entity is truly gone.
      this.dyingZombies.delete(zombie);
      try { this.dyingZombieIds.delete(zombie.id); } catch {}
      this.killedZombiesCount++;
      this.notifyUpdate();

      // Dispose recycled controller and replace with a fresh one.
      // Reused controllers silently hang on spawn() — always create fresh.
      this.reservedControllers.delete(sc);
      const idx = this.controllers.indexOf(sc);
      try { sc.dispose(); } catch {}
      if (idx > -1) {
          const fresh = this.createFreshController();
          if (fresh) this.controllers[idx] = fresh;
          else this.controllers.splice(idx, 1);
      }
      this.spawnNextBatch();
  }

  private createFreshController(): hz.SpawnController | null {
      const pick = this.pickWeightedPrefab(this.currentWave);
      if (!pick) return null;
      return this.makeController(pick);
  }

  private notifyUpdate() {
      if (this.isClearing) return;
      // Callback to WaveManager to update UI / Check Win Condition
      // We can iterate active controllers here to get the count
      const activeCount = this.getActiveCount();
      const inFlightCount = this.getInFlightCount();
      // We actually need to communicate this back. 
      // Option A: Callback function passed in constructor.
      // Option B: Event.
      // Let's use a callback set by WaveManager.
      if (this.onUpdate) this.onUpdate(activeCount, this.controllers.length, this.waveTotalZombies, this.zombiesRemainingToSpawn, this.dyingZombies.size, inFlightCount, this.pendingSpawnCount, this.killedZombiesCount);
  }
  
  public onUpdate: ((active: number, total: number, waveTotal: number, remaining: number, dying: number, inFlight: number, pending: number, killed: number) => void) | null = null;

  public getActiveCount(): number {
      return this.controllers.filter(sc => {
          const state = sc.currentState.get();

          // IMPORTANT: In Horizon, spawned entities can remain in Loaded state
          // while still being alive/usable, so count both Loaded + Active (+Paused).
          const liveState =
              state === hz.SpawnState.Active ||
              state === hz.SpawnState.Loaded ||
              state === hz.SpawnState.Paused;
          if (!liveState) return false;

          const roots = sc.rootEntities.get();
          if (!roots || roots.length === 0) return false;
          // BUG FIX: Use ID-based comparison — reference equality fails across call sites.
          try { if (this.dyingZombieIds.has(roots[0].id)) return false; } catch {}
          return true;
      }).length;
  }

  public getInFlightCount(): number {
      return this.controllers.filter(sc => {
          const state = sc.currentState.get();
          // ONLY trust the named enum for Loading state. 
          // Avoid magic numbers that vary by Horizon runtime.
          return state === hz.SpawnState.Loading;
      }).length;
  }

  public getPendingCount(): number {
      return this.pendingSpawnCount;
  }

  public getDyingCount(): number {
      return this.dyingZombies.size;
  }

  public getKilledCount(): number {
      return this.killedZombiesCount;
  }

  private rebalanceAfterForcedRecycle(): void {
      const accounted =
          this.getActiveCount() +
          this.getInFlightCount() +
          this.pendingSpawnCount +
          this.zombiesRemainingToSpawn +
          this.dyingZombies.size +
          this.killedZombiesCount;

      if (accounted < this.waveTotalZombies) {
          this.zombiesRemainingToSpawn += (this.waveTotalZombies - accounted);
      } else if (accounted > this.waveTotalZombies) {
          const overflow = accounted - this.waveTotalZombies;
          this.zombiesRemainingToSpawn = Math.max(0, this.zombiesRemainingToSpawn - overflow);
      }

      this.notifyUpdate();
      this.spawnNextBatch();
  }
}
