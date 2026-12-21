import * as hz from 'horizon/core';
import { Events } from 'Events';
import { GameConfig } from 'GameConfig';
import { alivePlayerIds } from 'GameState';
import { PersistenceManager } from 'PersistenceManager';

/**
 * ============================================================================
 * LEVEL MANAGER
 * ============================================================================
 *
 * Tracks player XP and levels. Awards XP for kills, headshots, and wave clears.
 * Levels are calculated using: XP needed for level N = 100 * N^2
 *
 * XP AWARDS:
 * - Kill: 10 XP
 * - Headshot Bonus: +25 XP (on top of kill)
 * - Wave Clear: 50 * wave number
 * - Wave Survival: 5 * wave number (if player survived the wave)
 *
 * SETUP:
 * 1. Attach this script to a Gizmo/Object logic holder.
 * 2. XP and Level are stored persistently per player.
 */
class LevelManager extends hz.Component<typeof LevelManager> {
  static propsDefinition = {};

  // XP Award Values
  private static readonly XP_PER_KILL = 10;
  private static readonly XP_PER_HEADSHOT_BONUS = 25;
  // Phone players aim with the camera only. They get a bigger headshot bonus.
  private static readonly XP_PER_HEADSHOT_BONUS_MOBILE = 40;
  private static readonly XP_PER_WAVE_BASE = 50;      // Multiplied by wave number
  private static readonly XP_PER_SURVIVAL_BASE = 5;   // Multiplied by wave number
  private static readonly XP_PER_VISIT = 100;         // Award for visiting (showWelcome)
  // BALANCE: was 10000. One boss kill used to skip many levels at once.
  private static readonly XP_PER_BOSS = 1500;
  // Joke target: the player who puts the joke target down gets this much XP.
  private static readonly XP_PER_JOKE_TARGET = 500;

  // Persistence Keys (from GameConfig)
  private get XP_KEY(): string { return GameConfig.XP_KEY; }
  private get LEVEL_KEY(): string { return GameConfig.LEVEL_KEY; }

  // Runtime State
  private playerXP = new Map<number, number>();
  private playerLevel = new Map<number, number>();
  private playersInGame = new Set<number>(); // Track who is in the current game
  private processedZombieDeathSeq = new Map<string, number>();
  /** Last wave's seqs. Kept one wave so a late duplicate cannot award XP twice. */
  private previousWaveDeathSeq = new Map<string, number>();
  // HORIZON BUG WORKAROUND: Track one-shot join timers so cleanup() can cancel them.
  private pendingJoinTimers: number[] = [];
  // Current wave, kept in step by the server-side newWave local event. Used for DOUBLE XP rounds.
  private currentWave = 1;
  /** XP is counted in memory and written on a timer. A write per headshot stalls wave 30. */
  private dirtyXpIds = new Set<number>();
  private xpFlushTimer: number | null = null;
  /** False until persistent XP has been read. Awards wait, so a 0 default cannot overwrite a save. */
  private xpLoaded = new Set<number>();
  private xpLoadPending = new Set<number>();
  private xpLoadAttempts = new Map<number, number>();
  private pendingXP = new Map<number, number>();

  private isServer(): boolean {
    return this.entity.owner.get().id === this.world.getServerPlayer().id;
  }

  start() {
    if (!this.isServer()) return;

    // Listen for XP-granting events
    this.connectNetworkBroadcastEvent(Events.zombieDeath, this.onZombieDeath.bind(this));
    this.connectLocalBroadcastEvent(Events.jokeTargetKill, this.onJokeTargetKill.bind(this));
    this.connectLocalBroadcastEvent(Events.playerHeadshot, this.onHeadshot.bind(this));
    this.connectNetworkBroadcastEvent(Events.waveComplete, this.onWaveComplete.bind(this));

    // Track the live wave for DOUBLE XP rounds.
    this.connectLocalBroadcastEvent(Events.newWave, (data: { wave: number, bossName: string }) => {
      this.currentWave = data.wave;
      this.previousWaveDeathSeq = this.processedZombieDeathSeq;
      this.processedZombieDeathSeq = new Map<string, number>();
    });

    // Track game state for survival bonus
    this.connectNetworkBroadcastEvent(Events.startGame, this.onStartGame.bind(this));
    this.connectNetworkBroadcastEvent(Events.endGame, this.onEndGame.bind(this));

    // Listen for Visit XP (from VisitorLeaderboard)
    this.connectNetworkBroadcastEvent(Events.showWelcome, this.onShowWelcome.bind(this));
    this.connectLocalBroadcastEvent(Events.globalStatsReset, this.onGlobalStatsReset.bind(this));

    // Load XP when players join
    this.connectCodeBlockEvent(this.entity, hz.CodeBlockEvents.OnPlayerEnterWorld, this.onPlayerEnter.bind(this));
    this.connectCodeBlockEvent(this.entity, hz.CodeBlockEvents.OnPlayerExitWorld, this.onPlayerExit.bind(this));
    const serverId = this.world.getServerPlayer().id;
    this.world.getPlayers().forEach(p => {
      if (p.id !== serverId) this.scheduleXPLoad(p, 2000);
    });
    this.xpFlushTimer = this.async.setInterval(() => this.flushDirtyXP(), 8000);

    console.log("[LevelManager] Initialized. Tracking XP and Levels.");
  }

  // =========================================================================
  // LEVEL CALCULATION
  // =========================================================================

  /**
   * Calculate level from total XP
   * Level formula: XP needed for level N = 100 * N^2
   * Level 1 = 100 XP, Level 2 = 400 XP total, Level 3 = 900 XP total, etc.
   */
  private calculateLevel(totalXP: number): number {
    // Solve for N: totalXP >= 100 * N^2
    // N = floor(sqrt(totalXP / 100))
    if (totalXP < 100) return 0;
    return Math.floor(Math.sqrt(totalXP / 100));
  }

  /**
   * Calculate total XP needed for a specific level
   */
  private xpForLevel(level: number): number {
    return 100 * level * level;
  }

  /**
   * Get XP progress within current level (0-1)
   */
  private getLevelProgress(totalXP: number): number {
    const currentLevel = this.calculateLevel(totalXP);
    const currentLevelXP = this.xpForLevel(currentLevel);
    const nextLevelXP = this.xpForLevel(currentLevel + 1);
    const progressXP = totalXP - currentLevelXP;
    const neededXP = nextLevelXP - currentLevelXP;
    return neededXP > 0 ? progressXP / neededXP : 0;
  }

  // =========================================================================
  // XP AWARDING
  // =========================================================================

  private awardXP(player: hz.Player, amount: number, reason: string) {
    if (!player) return;

    const pid = player.id;
    if (!this.xpLoaded.has(pid)) {
      this.pendingXP.set(pid, (this.pendingXP.get(pid) ?? 0) + amount);
      console.log(`[LevelManager] Queued ${amount} XP (${reason}) for ${player.name.get()} until the save loads`);
      return;
    }
    const currentXP = this.playerXP.get(pid) ?? 0;
    const oldLevel = this.calculateLevel(currentXP);

    const newXP = currentXP + amount;
    const newLevel = this.calculateLevel(newXP);

    this.playerXP.set(pid, newXP);

    this.dirtyXpIds.add(pid);

    // Send XP gain notification to player
    this.sendNetworkEvent(player, Events.xpGain, {
      amount,
      reason,
      totalXP: newXP,
      level: newLevel,
      progress: this.getLevelProgress(newXP)
    });

    // Check for level up
    if (newLevel > oldLevel) {
      this.playerLevel.set(pid, newLevel);
      PersistenceManager.saveXP(this.world, player, newXP, newLevel);
      this.dirtyXpIds.delete(pid);
      console.log(`[LevelManager] ${player.name.get()} leveled up to ${newLevel}!`);

      this.sendNetworkEvent(player, Events.levelUp, {
        oldLevel,
        newLevel,
        totalXP: newXP
      });
      this.sendLocalBroadcastEvent(Events.flushPlayerStats, { player });
    }
  }

  private onShowWelcome(data: { playerId: number, name: string, visits: number }) {
    if (!this.isServer()) return;

    // Award XP for the visit
    const player = this.world.getPlayers().find(p => p.id === data.playerId) ??
      this.world.getPlayers().find(p => p.name.get() === data.name);
    if (player) {
        console.log(`[LevelManager] Awarding Visit XP to ${data.name}`);
        this.awardXP(player, LevelManager.XP_PER_VISIT, "Visit Bonus");
    }
  }

  // =========================================================================
  // EVENT HANDLERS
  // =========================================================================

  private onZombieDeath(data: { zombie: hz.Entity, killer?: hz.Player, seq?: number, isBoss?: boolean }) {
    const deathKey = data.zombie?.id?.toString?.() ?? '';
    if (deathKey && data.seq !== undefined) {
      const lastSeq = this.processedZombieDeathSeq.get(deathKey) ?? this.previousWaveDeathSeq.get(deathKey) ?? 0;
      if (data.seq <= lastSeq) return;
      this.processedZombieDeathSeq.set(deathKey, data.seq);
    }
    if (!data.killer) return;
    const killer = this.world.getPlayers().find(p => p.id === data.killer!.id) ?? data.killer;
    const double = GameConfig.isDoubleXpWave(this.currentWave) ? 2 : 1;
    this.awardXP(killer, LevelManager.XP_PER_KILL * double, double > 1 ? "Kill x2" : "Kill");
    if (data.isBoss === true) {
      this.awardXP(killer, LevelManager.XP_PER_BOSS, "Boss");
    }
  }

  /** Joke target kill reward: flat 500 XP to the killer. */
  private onJokeTargetKill(data: { killer: hz.Player }) {
    if (!this.isServer()) return;
    if (!data.killer) return;
    const killer = this.world.getPlayers().find(p => p.id === data.killer!.id) ?? data.killer;
    this.awardXP(killer, LevelManager.XP_PER_JOKE_TARGET, "Joke Target");
  }

  private onHeadshot(data: { player: hz.Player }) {
    if (!data.player) return;
    let bonus = LevelManager.XP_PER_HEADSHOT_BONUS;
    try {
      if (data.player.deviceType.get() === hz.PlayerDeviceType.Mobile) {
        bonus = LevelManager.XP_PER_HEADSHOT_BONUS_MOBILE;
      }
    } catch (e) { /* keep the default bonus */ }
    const double = GameConfig.isDoubleXpWave(this.currentWave) ? 2 : 1;
    this.awardXP(data.player, bonus * double, double > 1 ? "Headshot x2" : "Headshot");
  }

  private onWaveComplete(data: { wave: number, duration: number }) {
    // Award XP to all players who are alive (survived the wave)
    const serverPlayerId = this.world.getServerPlayer().id;
    const allPlayers = this.world.getPlayers().filter(p => p.id !== serverPlayerId);

    const double = GameConfig.isDoubleXpWave(data.wave) ? 2 : 1;
    const waveXP = LevelManager.XP_PER_WAVE_BASE * data.wave * double;
    const survivalXP = LevelManager.XP_PER_SURVIVAL_BASE * data.wave * double;

    for (const player of allPlayers) {
      // Only award if player was in the game. alivePlayerIds also covers a late
      // joiner who is alive in the match but was not in the first wave.
      if (this.playersInGame.has(player.id) || alivePlayerIds.has(player.id)) {
        // Wave completion bonus (everyone who was in the match gets this)
        this.awardXP(player, waveXP, `Wave ${data.wave}`);

        // Survival bonus only for players still alive when the wave clears.
        // Dead players respawn on the next wave and should not get this.
        if (alivePlayerIds.has(player.id)) {
          this.awardXP(player, survivalXP, "Survival");
        }
      }
    }
  }

  private onStartGame() {
    // Track all players in the current game
    this.playersInGame.clear();
    this.currentWave = 1;
    const serverPlayerId = this.world.getServerPlayer().id;
    const allPlayers = this.world.getPlayers().filter(p => p.id !== serverPlayerId);

    for (const player of allPlayers) {
      this.playersInGame.add(player.id);
    }
  }

  private onEndGame() {
    this.flushDirtyXP();
    this.playersInGame.clear();
  }

  private flushDirtyXP(): void {
    if (this.dirtyXpIds.size === 0) return;
    const ids: number[] = [];
    this.dirtyXpIds.forEach(id => ids.push(id));
    this.dirtyXpIds.clear();
    const players = this.world.getPlayers();
    for (let i = 0; i < ids.length; i++) {
      const player = players.find(p => p.id === ids[i]);
      if (!player || !player.isValidReference.get()) continue;
      const xp = this.playerXP.get(player.id) ?? 0;
      const level = this.calculateLevel(xp);
      PersistenceManager.saveXP(this.world, player, xp, level);
    }
  }

  private onGlobalStatsReset(): void {
    if (!this.isServer()) return;
    const serverId = this.world.getServerPlayer().id;
    this.world.getPlayers().forEach(player => {
      if (player.id === serverId) return;
      this.playerXP.set(player.id, 0);
      this.playerLevel.set(player.id, 0);
      this.pendingXP.delete(player.id);
      this.dirtyXpIds.delete(player.id);
      this.xpLoaded.add(player.id);
      this.sendNetworkEvent(player, Events.levelSync, {
        level: 0,
        totalXP: 0,
        progress: 0,
        xpToNext: this.xpForLevel(1)
      });
    });
  }

  private onPlayerExit(player: hz.Player): void {
    this.xpLoaded.delete(player.id);
    this.xpLoadPending.delete(player.id);
    this.xpLoadAttempts.delete(player.id);
    if (!this.dirtyXpIds.has(player.id)) {
      this.pendingXP.delete(player.id);
      return;
    }
    this.dirtyXpIds.delete(player.id);
    try {
      if (!player.isValidReference.get()) return;
      const xp = this.playerXP.get(player.id) ?? 0;
      PersistenceManager.saveXP(this.world, player, xp, this.calculateLevel(xp));
    } catch (e) { /* player already gone */ }
    this.pendingXP.delete(player.id);
  }

  private onPlayerEnter(player: hz.Player) {
    this.scheduleXPLoad(player, 2000);
  }

  private scheduleXPLoad(player: hz.Player, delayMs: number): void {
    if (this.xpLoaded.has(player.id) || this.xpLoadPending.has(player.id)) return;
    this.xpLoadPending.add(player.id);
    const t = this.async.setTimeout(() => {
      this.xpLoadPending.delete(player.id);
      const idx = this.pendingJoinTimers.indexOf(t);
      if (idx > -1) this.pendingJoinTimers.splice(idx, 1);
      this.tryLoadXP(player);
    }, delayMs);
    this.pendingJoinTimers.push(t);
  }

  /**
   * A join used to read XP as 0 before Horizon finished loading the save,
   * then write that 0 back. That is the reset. Zero is only accepted after
   * three reads, and a stored level above 0 restores the XP for that level.
   */
  private tryLoadXP(player: hz.Player): void {
    try { if (!player.isValidReference.get()) return; } catch { return; }
    if (this.xpLoaded.has(player.id)) return;
    PersistenceManager.applyPendingGlobalReset(this.world, player);

    const attempt = (this.xpLoadAttempts.get(player.id) ?? 0) + 1;
    this.xpLoadAttempts.set(player.id, attempt);

    let savedXP = 0;
    let savedLevel = 0;
    let readOk = false;
    try {
      const xpValue = this.world.persistentStorage.getPlayerVariable<number>(player, this.XP_KEY);
      const levelValue = this.world.persistentStorage.getPlayerVariable<number>(player, this.LEVEL_KEY);
      if (typeof xpValue === 'number') {
        savedXP = xpValue;
        readOk = true;
      }
      if (typeof levelValue === 'number') savedLevel = levelValue;
    } catch (e) {
      console.warn("[LevelManager] XP read failed", e);
    }

    const looksUnready = !readOk || (savedXP <= 0 && savedLevel <= 0 && attempt < 3);
    if (looksUnready) {
      console.log(`[LevelManager] XP not ready for ${player.name.get()} (try ${attempt})`);
      if (attempt < 3) {
        this.scheduleXPLoad(player, attempt === 1 ? 4000 : 7000);
        return;
      }
    }

    if (savedXP <= 0 && savedLevel > 0) {
      savedXP = this.xpForLevel(savedLevel);
      console.warn(`[LevelManager] ${player.name.get()} XP was 0 with level ${savedLevel}. Restored ${savedXP}.`);
    }

    const queued = this.pendingXP.get(player.id) ?? 0;
    this.pendingXP.delete(player.id);
    const total = savedXP + queued;
    const level = Math.max(savedLevel, this.calculateLevel(total));
    this.playerXP.set(player.id, total);
    this.playerLevel.set(player.id, level);
    this.xpLoaded.add(player.id);

    console.log(`[LevelManager] Loaded ${player.name.get()}: Level ${level}, XP ${total} (saved ${savedXP}, queued ${queued})`);
    this.sendNetworkEvent(player, Events.levelSync, {
      level,
      totalXP: total,
      progress: this.getLevelProgress(total),
      xpToNext: this.xpForLevel(level + 1) - total
    });

    if (queued > 0 || (savedXP > 0 && savedLevel > 0 && this.calculateLevel(savedXP) > savedLevel)) {
      PersistenceManager.saveXP(this.world, player, total, level);
    }
  }

  // HORIZON BUG WORKAROUND: Cancel pending join timers if component is destroyed mid-game.
  cleanup(): void {
    if (this.xpFlushTimer !== null) {
      this.async.clearInterval(this.xpFlushTimer);
      this.xpFlushTimer = null;
    }
    this.pendingJoinTimers.forEach(t => this.async.clearTimeout(t));
    this.pendingJoinTimers = [];
  }

  // =========================================================================
  // PUBLIC GETTERS (For other scripts to query)
  // =========================================================================

  public getPlayerLevel(playerId: number): number {
    return this.playerLevel.get(playerId) ?? 0;
  }

  public getPlayerXP(playerId: number): number {
    return this.playerXP.get(playerId) ?? 0;
  }
}

hz.Component.register(LevelManager);
