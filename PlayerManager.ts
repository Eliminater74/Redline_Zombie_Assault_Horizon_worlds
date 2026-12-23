import * as hz from 'horizon/core';
import { Events } from 'Events';
import { zombieAttackSFXs, zombieDeathSFXs, zombieMoanSFXs, playZombieDeath, playZombieMoan, playZombieHit } from 'ZombieSoundManager';
import { GameConfig } from 'GameConfig';

import {
  alivePlayers,
  alivePlayerIds,
  playerHealthMap,
  ignoredPlayerIds,
  playedThisMatch,
  playerLookupMap,
  setAlivePlayers,
  setMatchPlaying,
  updatePlayerSnapshot,
  removePlayerSnapshot,
  clearPlayerSnapshots,
} from 'GameState';
import { PersistenceManager } from 'PersistenceManager';
import { getBossTrait } from 'BossTraits';
import { showCallout, showCalloutEveryone, CalloutKind } from 'Callouts';
import { AccessControl, ADMINS } from 'AccessControl';
import { bossNameForWave } from 'WaveManager';


class PlayerManager extends hz.Component<typeof PlayerManager> {
  static propsDefinition = {
    startButton: { type: hz.PropTypes.Entity },
    spawnPoint1: { type: hz.PropTypes.Entity },
    spawnPoint2: { type: hz.PropTypes.Entity },
    spawnPoint3: { type: hz.PropTypes.Entity },
    spawnPoint4: { type: hz.PropTypes.Entity },
    spawnPoint5: { type: hz.PropTypes.Entity },
    spawnPoint6: { type: hz.PropTypes.Entity },
    spawnPoint7: { type: hz.PropTypes.Entity },
    spawnPoint8: { type: hz.PropTypes.Entity },
    spawnPoint9: { type: hz.PropTypes.Entity },
    spawnPoint10: { type: hz.PropTypes.Entity },
    deadSpawn: { type: hz.PropTypes.Entity },
    lobbySpawn: { type: hz.PropTypes.Entity }, // New Lobby Spawn
    HUD: { type: hz.PropTypes.Entity },
    // Optional. The separate Admin Menu Custom UI. The joke list is sent here too.
    adminMenuPanel: { type: hz.PropTypes.Entity },
    startText: { type: hz.PropTypes.Entity },
    welcomeText: { type: hz.PropTypes.Entity }, 
    
    // NOTE: All zombie sounds (attack, death, moan, hitSFX) moved to ZombieSoundManager
    
    // Quit trigger - players step on this to leave the game voluntarily
    quitTrigger: { type: hz.PropTypes.Entity },

    // Joke targets: these players can be shot by others during a game.
    // Type names separated by commas, for example: bummertownbum, TestGuy, Sam.
    // Upper/lower case and extra spaces are ignored. Leave it empty to turn it off.
    jokeTargetNames: { type: hz.PropTypes.String, default: '' },
    // Hits needed to put the joke target down.
    jokeHitsToKill: { type: hz.PropTypes.Number, default: 5 },
  };

  // --- STATE ---
  private initialPlayers: hz.Player[] = [];
  // HORIZON BUG WORKAROUND: Player wrappers can differ across events/respawns.
  // Key health by player ID instead of hz.Player object identity so damage/heal never misses.
  private playerHealth = new Map<number, number>();
  // LAST STAND: players who already used their one second wind this game.
  private secondWindUsed = new Set<number>();
  /** Session kick. Cleared when that player leaves the world. */
  private kickedIds = new Set<number>();
  private holdTimer: number | null = null;
  private warnedMissingHoldSpawn = false;
  private jailHoldSpawn: hz.Entity | undefined;
  private bannedHoldSpawn: hz.Entity | undefined;
  private playerKills = new Map<number, number>(); // Track kills by ID
  private playerBestStreak = new Map<number, number>();
  private playerWavesSurvived = new Map<number, number>();
  private playerHeadshots = new Map<number, number>(); // Track headshots by ID
  /** Kills and headshots in the current wave, for the clear recap. */
  private waveKills = new Map<number, number>();
  private waveHeadshots = new Map<number, number>();
  /** Snapshot taken if the next wave starts before the clear recap is shown. */
  private recapKills = new Map<number, number>();
  private recapHeadshots = new Map<number, number>();
  private recapReady = false;
  /** Wave number the snapshot belongs to. Skip/reset must not feed a later recap. */
  private recapWave = 0;
  private playerAmmo = new Map<number, number>(); // Track lifetime ammo pickups by ID
  private countedAmmoBoxes = new Set<string>();
  private playerVisits = new Map<number, number>(); // Track visits by ID
  private playerHighestWave = new Map<number, number>(); // Track highest wave by ID
  private processedZombieDeathSeq = new Map<string, number>();
  /** Last wave's seqs. Kept one wave so a late duplicate cannot award a second kill. */
  private previousWaveDeathSeq = new Map<string, number>();
  // NOTE: Sound arrays now imported from ZombieSoundManager
  private aliveSpawnPoints: hz.Entity[] = []; // Array for random spawns
  
  private playing: boolean = false;
  private currentWave = 1; 
  private forceEndTimer: number | null = null;
  
  // PERSISTENCE KEYS (Managed by GameConfig)
  private get KILLS_KEY() { return GameConfig.KILLS_KEY; } 
  private get HEADSHOTS_KEY() { return GameConfig.HEADSHOTS_KEY; }

  // AFK DETECTION
  // private afkExemptUsers removed - use GameConfig.MODERATOR_LIST instead
  private playerLastPos = new Map<number, hz.Vec3>();
  private playerLastRot = new Map<number, hz.Quaternion>(); // Track rotation too
  private playerIdleTime = new Map<number, number>();
  private afkCheckTimer: number | null = null;
  private playerListTimer: number | null = null;
  private playerSnapshotTimer: number | null = null;
  /** Players whose kills, headshots, or ammo still need a profile write. */
  private dirtyStatIds = new Set<number>();
  private statFlushTimer: number | null = null;

  // COMBO SYSTEM (Restored)
  private playerLastKillTime = new Map<number, number>();
  private playerComboCount = new Map<number, number>();

  // HORIZON BUG WORKAROUND: Timer/Interval race conditions — track ALL one-shot timers so
  // cleanup() can cancel them if the component is destroyed while they're still pending.
  private pendingTimers: number[] = [];
  /** Active speed boost timers, keyed by player id. */
  private speedTimers = new Map<number, number>();
  /** When each player's speed boost ends (ms since epoch), so the HUD gets the real time left. */
  private speedBoostEnds = new Map<number, number>();
  /** Countdown before an admin speed boost, so the teleport back into the game does not wipe it. */
  private speedArmTimers = new Map<number, number>();
  private readonly normalMoveSpeed = 4.5;
  private readonly boostedMoveSpeed = 8;
  /** Length of a speed boost in seconds. Sent to the HUD for the countdown. */
  private readonly speedBoostSeconds = 120;

  // JOKE TARGET
  private readonly jokeXpReward = 500;
  /** Banner time for the joke kill. 5 seconds so players can read the name. */
  private readonly jokeBannerSeconds = 5;
  /** Hits left per joke target id. Missing or 0 means a fresh round for that player. */
  private jokeHp = new Map<number, number>();
  /** Last shot seq seen per shooter, to drop duplicate or stale hit packets. */
  private lastJokeHitSeq = new Map<number, number>();
  /** Mods who currently have the joke list menu open. Edits are ignored unless the id is in this set. */
  private jokeMenuOpenIds = new Set<number>();

  private isServer(): boolean {
    return this.entity.owner.get().id === this.world.getServerPlayer().id;
  }

  private getPlayerHealth(player: hz.Player): number | undefined {
    return this.playerHealth.get(player.id);
  }

  private setPlayerHealth(player: hz.Player, health: number): void {
    this.playerHealth.set(player.id, health);
    playerHealthMap.set(player.id, health);
  }

  private clearPlayerState(player: hz.Player): void {
    this.playerHealth.delete(player.id);
    playerHealthMap.delete(player.id);
  }

  // HORIZON BUG WORKAROUND: Timer/Interval race conditions after destroy — cancel all timers in cleanup().
  cleanup(): void {
    if (this.forceEndTimer !== null) {
      this.async.clearInterval(this.forceEndTimer);
      this.forceEndTimer = null;
    }
    if (this.playerListTimer !== null) {
      this.async.clearInterval(this.playerListTimer);
      this.playerListTimer = null;
    }
    if (this.playerSnapshotTimer !== null) {
      this.async.clearInterval(this.playerSnapshotTimer);
      this.playerSnapshotTimer = null;
    }
    if (this.statFlushTimer !== null) {
      this.async.clearInterval(this.statFlushTimer);
      this.statFlushTimer = null;
    }
    if (this.holdTimer !== null) {
      this.async.clearInterval(this.holdTimer);
      this.holdTimer = null;
    }
    this.pendingTimers.forEach(t => this.async.clearTimeout(t));
    this.pendingTimers = [];
    this.speedArmTimers.forEach(timer => this.async.clearInterval(timer));
    this.speedArmTimers.clear();
    this.clearAllSpeedTimers();
    clearPlayerSnapshots();
  }

// ...
    // onWaveComplete removed (BestWaveTime leaderboard deleted)

  start(): void {
    const props = this.props;

    // NOTE: Sound arrays (attack, death, moan) now initialized by ZombieSoundManager

    // Init Spawn Points
    const spawns = [
      props.spawnPoint1, props.spawnPoint2, props.spawnPoint3, props.spawnPoint4, props.spawnPoint5,
      props.spawnPoint6, props.spawnPoint7, props.spawnPoint8, props.spawnPoint9, props.spawnPoint10
    ];
    this.aliveSpawnPoints = spawns.filter((s): s is hz.Entity => !!s);

    if (this.isServer()) {
        this.initialPlayers = this.world.getPlayers();
        this.refreshPlayerSnapshots();
        this.startPlayerSnapshotPolling();
        this.startPlayerListBroadcast();
        this.startStatFlush();
        this.loadModList();
        this.async.setTimeout(() => this.sendModList(), 2000);
        this.startHoldTimer();
        this.findHoldSpawns();
        this.async.setTimeout(() => this.findHoldSpawns(), 2000);
    }
    
    this.setupEvents();
  }

  // HORIZON BUG WORKAROUND: Cache player wrappers/positions once on the server so
  // HUD proximity and zombie AI don't each call world.getPlayers()/position.get() on their own timers.
  private startStatFlush(): void {
    if (this.statFlushTimer !== null) this.async.clearInterval(this.statFlushTimer);
    this.statFlushTimer = this.async.setInterval(() => this.flushDirtyStats(), 8000);
  }

  private flushDirtyStats(): void {
    if (!this.isServer() || this.dirtyStatIds.size === 0) return;
    const ids: number[] = [];
    this.dirtyStatIds.forEach(id => ids.push(id));
    this.dirtyStatIds.clear();
    const players = this.world.getPlayers();
    for (let i = 0; i < ids.length; i++) {
      const player = players.find(p => p.id === ids[i]);
      if (!player || !player.isValidReference.get()) continue;
      this.writeStoredStats(player);
    }
  }

  private writeStoredStats(player: hz.Player): void {
    const kills = this.playerKills.get(player.id);
    if (kills !== undefined) PersistenceManager.saveKills(this.world, player, kills);
    const streak = this.playerBestStreak.get(player.id);
    if (streak !== undefined) PersistenceManager.saveBestStreak(this.world, player, streak);
    const waves = this.playerWavesSurvived.get(player.id);
    if (waves !== undefined) PersistenceManager.saveWavesSurvived(this.world, player, waves);
    const headshots = this.playerHeadshots.get(player.id);
    if (headshots !== undefined) PersistenceManager.saveHeadshots(this.world, player, headshots);
    const ammo = this.playerAmmo.get(player.id);
    if (ammo !== undefined) {
      const storedAmmo = PersistenceManager.readAmmo(this.world, player);
      const keepAmmo = Math.max(ammo, storedAmmo);
      this.playerAmmo.set(player.id, keepAmmo);
      PersistenceManager.saveAmmo(this.world, player, keepAmmo);
    }
    this.dirtyStatIds.delete(player.id);
  }

  private markStatsDirty(player: hz.Player): void {
    this.dirtyStatIds.add(player.id);
  }

  private onFlushPlayerStats(data: { player: hz.Player }): void {
    if (!this.isServer() || !data.player) return;
    try {
      if (!data.player.isValidReference.get()) return;
    } catch { return; }
    this.writeStoredStats(data.player);
  }

  private onGlobalStatsReset(): void {
    if (!this.isServer()) return;
    const serverId = this.world.getServerPlayer().id;
    this.world.getPlayers().forEach(player => {
      if (player.id === serverId) return;
      this.playerKills.set(player.id, 0);
      this.playerBestStreak.set(player.id, 0);
      this.playerWavesSurvived.set(player.id, 0);
      this.playerHeadshots.set(player.id, 0);
      this.playerAmmo.set(player.id, 0);
      this.playerHighestWave.set(player.id, 0);
      this.dirtyStatIds.delete(player.id);
      this.sendPlayerStats(player);
      this.sendNetworkBroadcastEvent(Events.updateKillCount, { count: 0, player });
    });
  }

  private startPlayerSnapshotPolling(): void {
    if (this.playerSnapshotTimer !== null) {
      this.async.clearInterval(this.playerSnapshotTimer);
    }
    this.playerSnapshotTimer = this.async.setInterval(() => {
      this.refreshPlayerSnapshots();
    }, 250);
  }

  private refreshPlayerSnapshots(): void {
    for (const player of this.world.getPlayers()) {
      try {
        if (!player.isValidReference.get()) continue;
        updatePlayerSnapshot(player, player.position.get());
      } catch (e) {
        // Ignore transient invalid references; the next poll will correct the cache.
      }
    }
  }

  private setupEvents() {
    if (this.props.startButton) {
      this.connectCodeBlockEvent(
        this.props.startButton,
        hz.CodeBlockEvents.OnPlayerEnterTrigger,
        (player: hz.Player) => {
             if (this.isBlockedFromMatch(player)) {
               this.sendBlockedPlayerToHold(player, this.blockedReason(player));
               return;
             }
             // Any player hitting start triggers game for everyone on platform
             this.sendNetworkBroadcastEvent(Events.requestStart, {});
        }
      );
    }

    this.connectNetworkBroadcastEvent(Events.requestStart, this.onRequestStart.bind(this));
    this.connectLocalBroadcastEvent(Events.requestGameReset, this.onRequestGameReset.bind(this));
    this.connectNetworkBroadcastEvent(Events.startGame, this.onStartGame.bind(this));
    this.connectNetworkBroadcastEvent(Events.endGame, this.onEndGame.bind(this));
    
    this.connectLocalBroadcastEvent(Events.hitPlayer, this.hitPlayer.bind(this));
    this.connectLocalBroadcastEvent(Events.attackSFX, this.attackSFX.bind(this));
    this.connectLocalBroadcastEvent(Events.newWave, this.newWave.bind(this));
    this.connectNetworkBroadcastEvent(Events.waveComplete, this.onWaveCleared.bind(this));
    this.connectLocalBroadcastEvent(Events.clearSavedWaves, this.onClearSavedWaves.bind(this));
    this.connectLocalBroadcastEvent(Events.healPlayer, this.healPlayer.bind(this));
    this.connectNetworkBroadcastEvent(Events.requestHeal, this.onRequestHeal.bind(this));
    this.connectLocalBroadcastEvent(Events.adminHeal, this.onAdminHeal.bind(this));
    
    this.connectNetworkBroadcastEvent(Events.syncState, this.onSyncState.bind(this));

    // NEW: Listen for zombie deaths to track kills
    this.connectNetworkBroadcastEvent(Events.zombieDeath, this.onZombieDeath.bind(this));
    
    // NEW: Listen for AFK Watchdog kill commands
    this.connectLocalBroadcastEvent(Events.killPlayer, this.onKillPlayerCommand.bind(this));

    // FREEZE RECOVERY: AFKWatchdog fires this after recoverySeconds of zero movement/rotation.
    // We fire a native SpawnPointGizmo.teleportPlayer() which bypasses the client scripting
    // layer and reaches the Horizon engine directly — may unstick a frozen client without
    // removing them from the game or changing their state.
    this.connectNetworkBroadcastEvent(Events.freezeRecovery, this.onFreezeRecovery.bind(this));

    this.connectCodeBlockEvent(this.entity, hz.CodeBlockEvents.OnPlayerEnterWorld, this.playerEnter.bind(this));
    this.connectCodeBlockEvent(this.entity, hz.CodeBlockEvents.OnPlayerExitWorld, this.playerExit.bind(this));

    this.connectLocalBroadcastEvent(Events.requestForceEnd, this.onRequestForceEnd.bind(this));
    
    // NEW: Listen for Headshots
    this.connectLocalBroadcastEvent(Events.playerHeadshot, this.onPlayerHeadshot.bind(this));
    this.connectLocalBroadcastEvent(Events.flushPlayerStats, this.onFlushPlayerStats.bind(this));
    this.connectLocalBroadcastEvent(Events.globalStatsReset, this.onGlobalStatsReset.bind(this));

    // NEW: Listen for ammo pickups for the MostAmmo leaderboard
    this.connectNetworkBroadcastEvent(Events.requestAmmoPickup, this.onAmmoPickedUp.bind(this));
    this.connectLocalBroadcastEvent(Events.speedPickedUp, this.onSpeedPickedUp.bind(this));
    this.connectNetworkBroadcastEvent(Events.requestSpeedBoost, this.onSpeedPickedUp.bind(this));
    this.connectLocalBroadcastEvent(Events.adminSpeedArm, this.onAdminSpeedArm.bind(this));
    this.connectNetworkBroadcastEvent(Events.hitJokeTarget, this.onJokeTargetHit.bind(this));
    this.connectLocalBroadcastEvent(Events.jokeMenuOpen, this.onJokeMenuOpen.bind(this));
    this.connectLocalBroadcastEvent(Events.jokeListEdit, this.onJokeListEdit.bind(this));
    this.connectLocalBroadcastEvent(Events.adminPlayerBlock, this.onAdminPlayerBlock.bind(this));
    this.connectLocalBroadcastEvent(Events.adminBanListRequest, this.onAdminBanListRequest.bind(this));
    this.connectLocalBroadcastEvent(Events.adminModListRequest, this.onAdminModListRequest.bind(this));
    this.connectLocalBroadcastEvent(Events.adminModListEdit, this.onAdminModListEdit.bind(this));
    
    // NEW: Listen for zombie moans (ambient sounds)
    this.connectLocalBroadcastEvent(Events.zombieMoan, this.onZombieMoan.bind(this));
    
    // NEW: Quit trigger - allows players to leave game voluntarily
    if (this.props.quitTrigger) {
        this.connectCodeBlockEvent(
            this.props.quitTrigger,
            hz.CodeBlockEvents.OnPlayerEnterTrigger,
            (player: hz.Player) => this.onPlayerQuit(player)
        );
    }
    
    // NEW: Listen for welcome message to capture visit count
    this.connectNetworkBroadcastEvent(Events.showWelcome, this.onShowWelcome.bind(this));
  }

  // --- ZOMBIE MOAN (Ambient Sounds) ---
  // OPTIMIZATION: Only play if zombie is within hearing range (50m)
  // NOTE: Uses imported zombieMoanSFXs from ZombieSoundManager
  onZombieMoan(data: { pos: hz.Vec3 }) {
    if (zombieMoanSFXs.length === 0) return;
    
    // AUDIO CULLING: Skip sounds from very distant zombies to reduce audio load
    try {
      const localPlayer = this.world.getLocalPlayer();
      if (localPlayer) {
        const playerPos = localPlayer.position.get();
        // HORIZON BUG WORKAROUND: Vec3.distance()/distanceSquared() broken in HW — use manual dot product.
        const _mnDx = data.pos.x - playerPos.x, _mnDy = data.pos.y - playerPos.y, _mnDz = data.pos.z - playerPos.z;
        const dist = Math.sqrt(_mnDx * _mnDx + _mnDy * _mnDy + _mnDz * _mnDz);
        if (dist > 50) return; // Don't play sounds beyond 50 meters
      }
    } catch {
      // Player may have disconnected - play sound anyway
    }
    
    // Use imported helper function (handles random selection)
    playZombieMoan(data.pos);
  }

  // Capture visit count from the welcome message broadcast
  onShowWelcome(data: { playerId: number, name: string, visits: number }) {
    if (!this.isServer()) return;
    
    const player = this.world.getPlayers().find(p => p.id === data.playerId) ??
      this.world.getPlayers().find(p => p.name.get() === data.name);
    if (player) {
        this.playerVisits.set(player.id, data.visits);
        // Refresh stats display
        this.sendPlayerStats(player);
    }
  }

  // Sends all stats to the player's HUD
  sendPlayerStats(player: hz.Player) {
      if (!this.isServer()) return;

      const visits = this.playerVisits.get(player.id) ?? 1;
      const kills = this.playerKills.get(player.id) ?? 0;
      const headshots = this.playerHeadshots.get(player.id) ?? 0;
      const highestWave = this.playerHighestWave.get(player.id) ?? 0;
      const ammo = this.playerAmmo.get(player.id) ?? 0;
      const bestStreak = this.playerBestStreak.get(player.id) ?? 0;
      const wavesSurvived = this.playerWavesSurvived.get(player.id) ?? 0;

      // SYNC: Ensure Leaderboard reflects Persistence (Fixes blank boards after reset)
      // We use 'false' to only update if our local record is higher than the board's record
      if (highestWave > 0) {
          this.sendLocalBroadcastEvent(Events.updateLeaderboard, {
              player,
              stat: 'wave',
              value: highestWave
          });
          // this.world.leaderboards.setScoreForPlayer(GameConfig.LEADERBOARD_WAVE, player, highestWave, false);
      }
      if (bestStreak > 0) {
          this.sendLocalBroadcastEvent(Events.updateLeaderboard, {
              player,
              stat: 'streak',
              value: bestStreak
          });
      }

      // console.log(`[PlayerManager] Sending Stats to ${player.name.get()}: Visits=${visits}, Wave=${highestWave}, Kills=${kills}, HS=${headshots}`);

      this.sendNetworkEvent(player, Events.viewPlayerStats, {
          visits,
          highestWave,
          kills,
          headshots,
          ammo,
          bestStreak,
          wavesSurvived,
      });
  }

  onZombieDeath(data: { zombie: hz.Entity, killer?: hz.Player, seq?: number, isBoss?: boolean, bossName?: string }) {
      // 1. Play Sound (Run on Client & Server) - always play, don't check playing flag
      try {
          const pos = data.zombie?.position?.get() ?? hz.Vec3.zero;
          this.playDeathSound(pos);
      } catch (e) {
          // Fallback if position fails
          this.playDeathSound(hz.Vec3.zero);
      }

      if (!this.isServer()) return;
      if (!this.playing) return;
      const deathKey = data.zombie?.id?.toString?.() ?? '';
      if (deathKey && data.seq !== undefined) {
          const lastSeq = this.processedZombieDeathSeq.get(deathKey) ?? this.previousWaveDeathSeq.get(deathKey) ?? 0;
          if (data.seq <= lastSeq) return;
          this.processedZombieDeathSeq.set(deathKey, data.seq);
      }
      
      if (!data.killer) return;

      // 1. Increment Kill Count
      const pid = data.killer.id;
      const currentKills = this.playerKills.get(pid) ?? 0;
      const newKills = currentKills + 1;
      this.playerKills.set(pid, newKills);
      this.waveKills.set(pid, (this.waveKills.get(pid) ?? 0) + 1);
      
      // --- COMBO LOGIC (Restored from TEMP) ---
      const now = Date.now();
      const lastTime = this.playerLastKillTime.get(pid) ?? 0;
      let combo = this.playerComboCount.get(pid) ?? 0;
  
      // Check time since last kill (4 seconds window)
      if (now - lastTime < 4000) {
          combo++;
      } else {
          combo = 1; // Reset or start new
      }
  
      // Update tracking
      this.playerLastKillTime.set(pid, now);
      this.playerComboCount.set(pid, combo);
      const best = this.playerBestStreak.get(pid) ?? 0;
      if (combo > best) {
          this.playerBestStreak.set(pid, combo);
          this.markStatsDirty(data.killer);
          this.sendLocalBroadcastEvent(Events.updateLeaderboard, {
              player: data.killer,
              stat: 'streak',
              value: combo
          });
      }
  
      // Calculate Multiplier (2x, 3x, 4x)
      let multiplier = 1;
      if (combo >= 7) {
          multiplier = 4;
      } else if (combo >= 4) {
          multiplier = 3;
      } else if (combo >= 2) {
          multiplier = 2;
      }
  
      // Send Combo Event to Player (Visuals)
      if (multiplier > 1) {
          this.sendNetworkEvent(data.killer, Events.playerCombo, { multiplier, count: combo });
      }

      // KILL STREAK callout: at 3 kills, then at every 5 after that.
      if (combo === 3) {
          this.popup(data.killer, "3 KILL STREAK!", 2, 'wave');
      } else if (combo >= 5 && combo % 5 === 0) {
          this.popup(data.killer, combo + " KILL STREAK!", 2, 'crown');
      }
      
      // Reset AFK timer - player is actively playing!
      this.playerIdleTime.set(pid, 0);
      
      // 2. Notify HUD (Private update logic is on HUD, but we broadcast the event)
      this.sendNetworkBroadcastEvent(Events.updateKillCount, { 
          count: newKills, 
          player: data.killer 
      });

      // 3. Keep the kill board live. Persistence is batched.
      this.sendLocalBroadcastEvent(Events.updateLeaderboard, {
          player: data.killer,
          stat: 'kills',
          value: newKills,
      });
      this.markStatsDirty(data.killer);
      
      // Update HUD Stats
      this.sendPlayerStats(data.killer);

      if (data.isBoss === true) {
          // The death packet's player wrapper can miss that player's own popup.
          const killer = this.world.getPlayers().find(p => p.id === data.killer!.id) ?? data.killer;
          this.setPlayerHealth(killer, 20);
          if (this.props.HUD) {
              this.sendNetworkEvent(this.props.HUD, Events.viewHealth, { health: 20, player: killer });
          }
          const bossTitle = data.bossName ? data.bossName : "THE BOSS";
          let winner = "A PLAYER";
          try { winner = killer.name.get(); } catch {}
          const banner = "★  " + winner + "  FELLED " + bossTitle + "  ★";
          showCalloutEveryone(this.world, banner, 4, 'crown');
          // Show the winner their own banner. The speed line waits so it does not wipe this one.
          showCallout(this.world, killer, banner, 4, 'crown');
          this.startSpeedBoost(killer, "SPEED  3:00", 180000, false);
          this.pendingTimers.push(this.async.setTimeout(() => {
              showCallout(this.world, killer, "SPEED  3:00", 3, 'speed');
          }, 4000));
          console.log(`[PlayerManager] Boss reward for ${winner}`);
      }
  }

  onAmmoPickedUp(data: { player: hz.Player, id?: string }): void {
      if (!this.isServer()) return;
      const player = AccessControl.resolvePlayer(this.world, data.player);
      if (!player) return;
      const boxId = (data.id ?? '').trim();
      if (boxId) {
        if (this.countedAmmoBoxes.has(boxId)) return;
        this.countedAmmoBoxes.add(boxId);
      }
      const stored = PersistenceManager.readAmmo(this.world, player);
      const current = Math.max(this.playerAmmo.get(player.id) ?? 0, stored);
      const newCount = current + 1;
      this.playerAmmo.set(player.id, newCount);
      this.markStatsDirty(player);
      this.sendLocalBroadcastEvent(Events.updateLeaderboard, {
          player,
          stat: 'ammo',
          value: newCount,
      });
      // Refresh this player's HUD stats panel immediately.
      this.sendPlayerStats(player);
  }

  private loadAmmoStat(player: hz.Player): void {
    const savedAmmo = PersistenceManager.readAmmo(this.world, player);
    const current = this.playerAmmo.get(player.id) ?? 0;
    const keep = Math.max(current, savedAmmo);
    this.playerAmmo.set(player.id, keep);
    if (keep > 0) {
      this.sendLocalBroadcastEvent(Events.updateLeaderboard, {
        player,
        stat: 'ammo',
        value: keep,
      });
    }
  }

  /**
   * JOKE TARGET
   * A shot hit a player. If that player's name is the joke target, count the hit.
   * At the last hit, everyone sees a banner with the killer's name and the
   * killer gets 500 XP, 20% health, +100 ammo with a full magazine and a 2 minute speed boost.
   * Real health, score and death are not changed for the target.
   */
  private onJokeTargetHit(data: { shooter: hz.Player, target: hz.Player, seq: number }): void {
    if (!this.isServer()) return;
    if (!this.playing) return;
    // Read the comma list: "bummertownbum, TestGuy" -> ['bummertownbum', 'testguy'].
    const wantedNames = (this.props.jokeTargetNames ?? '')
      .split(',')
      .map(s => s.trim().toLowerCase())
      .filter(s => s.length > 0);
    // Merge the saved world list that admins and mods edit with the joke tool.
    try {
      const saved = this.readJokeList();
      saved.forEach(n => {
        if (wantedNames.indexOf(n) === -1) wantedNames.push(n);
      });
    } catch {}
    if (wantedNames.length === 0) return;
    const shooterLive = AccessControl.resolvePlayer(this.world, data.shooter);
    const targetLive = AccessControl.resolvePlayer(this.world, data.target);
    if (!shooterLive || !targetLive) return;
    if (shooterLive.id === targetLive.id) return;
    if (!alivePlayerIds.has(shooterLive.id)) return;
    this.sendLocalBroadcastEvent(Events.playerActivity, { player: shooterLive });

    let targetName = '';
    try { targetName = targetLive.name.get().trim(); } catch { return; }
    if (wantedNames.indexOf(targetName.toLowerCase()) === -1) return;

    // Drop duplicate or out-of-order packets (same pattern as zombie hits).
    const prevSeq = this.lastJokeHitSeq.get(data.shooter.id) ?? 0;
    if (data.seq <= prevSeq) return;
    this.lastJokeHitSeq.set(data.shooter.id, data.seq);

    const needed = Math.max(1, Math.round(this.props.jokeHitsToKill ?? 5));
    const currentHp = this.jokeHp.get(targetLive.id) ?? needed;
    const left = Math.max(0, currentHp - 1);
    this.jokeHp.set(targetLive.id, left);
    const shooter = shooterLive;
    const target = targetLive;
    try { playZombieHit(target.position.get()); } catch {}

    let shooterName = 'A PLAYER';
    try { shooterName = shooter.name.get(); } catch {}

    if (left > 0) {
      showCallout(this.world, shooter, "HIT " + targetName.toUpperCase() + "  " + (needed - left) + "/" + needed, 1, 'jokeHit');
      showCallout(this.world, target, "SHOT BY " + shooterName, 1, 'warn');
      return;
    }

    // Last hit: banner for everyone (and again for the killer, since the
    // broadcast popup can miss the killer's own headset).
    const banner = "★  " + shooterName + " PUT DOWN " + targetName + "  ★";
    showCalloutEveryone(this.world, banner, this.jokeBannerSeconds, 'joke');
    showCallout(this.world, shooter, banner, this.jokeBannerSeconds, 'joke');
    showCallout(this.world, target, "YOU WERE KILLED BY " + shooterName, this.jokeBannerSeconds, 'warn');

    // Put down: move the target to another alive spawn point (not the one they stand on).
    // Only for a living player in a running game. Real health and score stay untouched.
    // The move notice waits so it does not replace the killer's name.
    if (this.teleportJokeTarget(target)) {
      this.pendingTimers.push(this.async.setTimeout(() => {
        try {
          if (target.isValidReference.get()) {
            showCallout(this.world, target, "MOVED TO A NEW SPOT", 2, 'info');
          }
        } catch {}
      }, this.jokeBannerSeconds * 1000));
    }

    // Reward the killer.
    // 1. 500 XP: LevelManager listens to jokeTargetKill on the broadcast.
    this.sendLocalBroadcastEvent(Events.jokeTargetKill, { killer: shooter });
    // 2. 20% health (max health is 20, so +4 HP).
    const hp = this.getPlayerHealth(shooter);
    if (hp !== undefined && hp > 0) {
      const newHP = Math.min(20, hp + 4);
      this.setPlayerHealth(shooter, newHP);
      if (this.props.HUD) this.sendNetworkEvent(this.props.HUD, Events.viewHealth, { health: newHP, player: shooter });
    }
    // 3. Ammo: +100 reserve and a full magazine. The current reserve is kept.
    this.sendNetworkEvent(shooter, Events.refillGun, {});
    // 4. Speed for 2 minutes. The summary line waits so it does not wipe the banner.
    this.startSpeedBoost(shooter, "SPEED  2:00", 120000, false);
    this.pendingTimers.push(this.async.setTimeout(() => {
      showCallout(this.world, shooter, "+" + this.jokeXpReward + " XP   +20% HEALTH   +100 AMMO   SPEED 2:00", this.jokeBannerSeconds, 'jokeHit');
    }, this.jokeBannerSeconds * 1000));
    console.log(`[PlayerManager] Joke target: ${shooterName} put down ${targetName}`);
    this.jokeHp.delete(targetLive.id);
  }

  /** Saved world joke list (lowercase, no duplicates). World variables are JSON objects. */
  private readJokeList(): string[] {
    try {
      const raw = this.world.persistentStorageWorld.getWorldVariable<string[] | { names?: string[] }>(GameConfig.JOKE_LIST_KEY);
      const list = Array.isArray(raw) ? raw : (raw && Array.isArray(raw.names) ? raw.names : []);
      const out: string[] = [];
      list.forEach(n => {
        const s = String(n).trim().toLowerCase();
        if (s.length > 0 && out.indexOf(s) === -1) out.push(s);
      });
      return out;
    } catch { return []; }
  }

  private saveJokeList(list: string[]): void {
    try {
      this.world.persistentStorageWorld.setWorldVariableAcrossAllInstancesAsync<{ names: string[] }>(GameConfig.JOKE_LIST_KEY, { names: list })
        .catch(e => console.warn("[PlayerManager] Could not save joke list: " + e));
    } catch (e) {
      console.warn("[PlayerManager] Could not save joke list: " + e);
    }
  }

  /**
   * HUD joke menu request (admins and mods only).
   * action: 'refresh' sends the saved list, 'add' and 'remove' change it.
   */
  private onJokeMenuOpen(data: { player: hz.Player, open: boolean }): void {
    if (!this.isServer()) return;
    const admin = AccessControl.resolvePlayer(this.world, data.player);
    if (!admin) return;
    let allowed = false;
    try { allowed = AccessControl.canRunAdminTools(this.world, admin); } catch { allowed = false; }
    if (!allowed) {
      this.jokeMenuOpenIds.delete(admin.id);
      return;
    }
    if (data.open) this.jokeMenuOpenIds.add(admin.id);
    else this.jokeMenuOpenIds.delete(admin.id);
  }

  private onJokeListEdit(data: { action: string, name: string, player: hz.Player }): void {
    if (!this.isServer()) return;
    const admin = AccessControl.resolvePlayer(this.world, data.player);
    if (!admin) return;
    let allowed = false;
    try { allowed = AccessControl.canRunAdminTools(this.world, admin); } catch { allowed = false; }
    if (!allowed) return;
    if (!this.jokeMenuOpenIds.has(admin.id)) return;

    const action = data.action;
    let list = this.readJokeList();
    if (action === 'refresh') {
      this.sendJokeList(list);
      return;
    }

    const shownName = (data.name ?? '').trim();
    const key = shownName.toLowerCase();
    if (!key) return;

    if (action === 'add') {
      if (list.indexOf(key) === -1) {
        list.push(key);
        this.saveJokeList(list);
        showCallout(this.world, admin, "ADDED " + shownName + " TO JOKE LIST", 3, 'info');
      } else {
        showCallout(this.world, admin, shownName + " IS ALREADY ON THE JOKE LIST", 2, 'warn');
      }
    } else if (action === 'remove') {
      const idx = list.indexOf(key);
      if (idx !== -1) {
        list.splice(idx, 1);
        this.saveJokeList(list);
        showCallout(this.world, admin, "REMOVED " + shownName + " FROM JOKE LIST", 3, 'info');
      } else {
        showCallout(this.world, admin, shownName + " IS NOT ON THE JOKE LIST", 2, 'warn');
      }
    } else if (action === 'lobby' || action === 'down') {
      this.moderateJokeTarget(admin, action, shownName);
      return;
    }
    this.sendJokeList(list);
  }

  /** Find an online player by the name shown on the joke menu. */
  private findPlayerByName(name: string): hz.Player | null {
    const key = name.trim().toLowerCase();
    if (!key) return null;
    let serverId = -1;
    try { serverId = this.world.getServerPlayer().id; } catch {}
    try {
      const players = this.world.getPlayers();
      for (let i = 0; i < players.length; i++) {
        const p = players[i];
        try {
          if (!p || p.id === serverId) continue;
          if (p.name.get().trim().toLowerCase() === key) return p;
        } catch {}
      }
    } catch {}
    return null;
  }

  /**
   * Joke menu LOBBY / DOWN. Mods can act on regular players.
   * The admin can act on mods. Nobody can act on themselves or the admin.
   */
  private moderateJokeTarget(admin: hz.Player, action: string, shownName: string): void {
    const target = this.findPlayerByName(shownName);
    if (!target) {
      showCallout(this.world, admin, shownName + " IS NOT IN THE WORLD", 2, 'warn');
      return;
    }
    if (target.id === admin.id && action !== 'lobby') {
      showCallout(this.world, admin, "YOU CANNOT MODERATE YOURSELF", 2, 'warn');
      return;
    }
    let targetIsAdmin = false;
    let targetIsMod = false;
    try { targetIsAdmin = AccessControl.isAdmin(target); } catch {}
    try { targetIsMod = AccessControl.isModOrHigher(target); } catch {}
    if (targetIsAdmin) {
      showCallout(this.world, admin, "YOU CANNOT MODERATE THE ADMIN", 2, 'warn');
      return;
    }
    let actorIsAdmin = false;
    try { actorIsAdmin = AccessControl.isAdmin(admin); } catch {}
    if (targetIsMod && !actorIsAdmin) {
      showCallout(this.world, admin, "ONLY THE ADMIN CAN MODERATE A MOD", 2, 'warn');
      return;
    }

    if (action === 'lobby') {
      if (this.playing && alivePlayerIds.has(target.id)) this.onPlayerQuit(target);
      else {
        try { this.props.lobbySpawn?.as(hz.SpawnPointGizmo)?.teleportPlayer(target); } catch {}
      }
      showCallout(this.world, admin, "SENT " + shownName + " TO LOBBY", 2, 'info');
      showCallout(this.world, target, "A MOD SENT YOU TO LOBBY", 3, 'warn');
      return;
    }

    if (!this.playing || !alivePlayerIds.has(target.id)) {
      showCallout(this.world, admin, shownName + " IS NOT IN THE MATCH", 2, 'warn');
      return;
    }
    this.killPlayer(target, true);
    showCallout(this.world, admin, "DOWNED " + shownName, 2, 'info');
  }

  private startHoldTimer(): void {
    if (this.holdTimer !== null) this.async.clearInterval(this.holdTimer);
    this.holdTimer = this.async.setInterval(() => this.tickHolds(), 5000);
  }

  private tickHolds(): void {
    if (!this.isServer()) return;
    const released = this.pruneExpiredHolds();
    released.forEach(name => {
      const player = this.findPlayerByName(name);
      if (!player) return;
      try { this.props.lobbySpawn?.as(hz.SpawnPointGizmo)?.teleportPlayer(player); } catch {}
      showCallout(this.world, player, "YOUR HOLD IS OVER. YOU CAN PLAY AGAIN.", 4, 'info');
    });
    if (released.length > 0) this.sendBanList();
    try {
      this.world.getPlayers().forEach(p => {
        try {
          if (!p || !this.isBlockedFromMatch(p)) return;
          if (this.isNearHoldCell(p)) return;
          this.sendBlockedPlayerToHold(p, this.blockedReason(p), false);
        } catch {}
      });
    } catch {}
  }

  private readHoldList(): { name: string, kind: string, until: number }[] {
    const out: { name: string, kind: string, until: number }[] = [];
    const add = (name: string, kind: string, until: number) => {
      const key = String(name).trim().toLowerCase();
      if (!key) return;
      const existing = out.findIndex(row => row.name === key);
      const next = { name: key, kind: kind === 'jail' ? 'jail' : 'ban', until: until > 0 ? until : 0 };
      if (existing === -1) out.push(next);
      else out[existing] = next;
    };
    try {
      const raw = this.world.persistentStorageWorld.getWorldVariable<any>(GameConfig.BAN_LIST_KEY);
      if (Array.isArray(raw)) {
        raw.forEach(n => add(String(n), 'ban', 0));
      } else if (raw && typeof raw === 'object') {
        if (Array.isArray(raw.names)) raw.names.forEach((n: string) => add(String(n), 'ban', 0));
        if (Array.isArray(raw.entries)) {
          raw.entries.forEach((row: { name?: string, kind?: string, until?: number }) => {
            if (!row) return;
            add(String(row.name ?? ''), String(row.kind ?? 'ban'), Number(row.until ?? 0));
          });
        }
      }
    } catch {}
    return out;
  }

  private saveHoldList(list: { name: string, kind: string, until: number }[]): void {
    try {
      this.world.persistentStorageWorld.setWorldVariableAcrossAllInstancesAsync<{ entries: { name: string, kind: string, until: number }[] }>(
        GameConfig.BAN_LIST_KEY,
        { entries: list }
      ).catch(e => console.warn("[PlayerManager] Could not save ban list: " + e));
    } catch (e) {
      console.warn("[PlayerManager] Could not save ban list: " + e);
    }
  }

  private pruneExpiredHolds(): string[] {
    const now = Date.now();
    const list = this.readHoldList();
    const keep: { name: string, kind: string, until: number }[] = [];
    const released: string[] = [];
    list.forEach(row => {
      if (row.until > 0 && row.until <= now) released.push(row.name);
      else keep.push(row);
    });
    if (released.length > 0) this.saveHoldList(keep);
    return released;
  }

  private holdUntil(duration: string): number {
    const key = (duration || 'perm').trim().toLowerCase();
    const now = Date.now();
    if (key === '15m') return now + 15 * 60 * 1000;
    if (key === '30m') return now + 30 * 60 * 1000;
    if (key === '1h') return now + 60 * 60 * 1000;
    if (key === '3d') return now + 3 * 24 * 60 * 60 * 1000;
    if (key === 'day') return this.nextEasternMidnight(now);
    return 0;
  }

  private nextEasternMidnight(now: number): number {
    const offsetHours = this.isEasternDst(now) ? -4 : -5;
    const local = now + offsetHours * 60 * 60 * 1000;
    const dayMs = 24 * 60 * 60 * 1000;
    const nextLocalMidnight = Math.floor(local / dayMs) * dayMs + dayMs;
    return nextLocalMidnight - offsetHours * 60 * 60 * 1000;
  }

  private isEasternDst(now: number): boolean {
    const year = new Date(now).getUTCFullYear();
    const start = this.nthSundayUtc(year, 2, 2) + 7 * 60 * 60 * 1000;
    const end = this.nthSundayUtc(year, 10, 1) + 6 * 60 * 60 * 1000;
    return now >= start && now < end;
  }

  private nthSundayUtc(year: number, month: number, nth: number): number {
    const first = Date.UTC(year, month, 1);
    const weekday = new Date(first).getUTCDay();
    const day = 1 + ((7 - weekday) % 7) + (nth - 1) * 7;
    return Date.UTC(year, month, day);
  }

  private holdLabel(until: number): string {
    if (!until) return 'PERM';
    const left = until - Date.now();
    if (left <= 0) return '0m';
    const mins = Math.ceil(left / 60000);
    if (mins < 60) return mins + 'm';
    const hours = Math.ceil(mins / 60);
    if (hours < 48) return hours + 'h';
    return Math.ceil(hours / 24) + 'd';
  }

  private sendBanList(): void {
    this.pruneExpiredHolds();
    const holds = this.readHoldList().map(row => ({
      name: row.name,
      kind: row.kind,
      label: (row.kind === 'jail' ? 'JAIL ' : 'BAN ') + this.holdLabel(row.until),
    }));
    try { this.sendLocalBroadcastEvent(Events.adminBanListState, { holds }); } catch {}
  }

  private activeHold(player: hz.Player): { name: string, kind: string, until: number } | null {
    try {
      const key = player.name.get().trim().toLowerCase();
      const now = Date.now();
      const list = this.readHoldList();
      for (let i = 0; i < list.length; i++) {
        const row = list[i];
        if (row.name !== key) continue;
        if (row.until > 0 && row.until <= now) return null;
        return row;
      }
    } catch {}
    return null;
  }

  private blockedReason(player: hz.Player): string {
    if (this.kickedIds.has(player.id)) return "YOU WERE KICKED FROM THE MATCH";
    const hold = this.activeHold(player);
    if (hold && hold.kind === 'jail') return "YOU ARE IN JAIL";
    return "YOU ARE BANNED FROM THIS WORLD";
  }

  private findHoldSpawns(): void {
    this.jailHoldSpawn = this.findNamedHoldSpawn(true);
    this.bannedHoldSpawn = this.findNamedHoldSpawn(false);
    if (this.jailHoldSpawn) console.log("[PlayerManager] Jail Time spawn found");
    else console.warn("[PlayerManager] Could not find Admin: Spawn_Jail");
    if (this.bannedHoldSpawn) console.log("[PlayerManager] Banned spawn found");
    else console.warn("[PlayerManager] Could not find Admin: Spawn_Banned");
  }

  private findNamedHoldSpawn(jail: boolean): hz.Entity | undefined {
    const tags = jail
      ? ['Spawn_Jail', 'Admin: Spawn_Jail', 'jailSpawn']
      : ['Spawn_Banned', 'Admin: Spawn_Banned', 'bannedSpawn'];
    for (let i = 0; i < tags.length; i++) {
      try {
        const hits = this.world.getEntitiesWithTags([tags[i]]);
        if (hits && hits.length > 0) return hits[0];
      } catch {}
    }
    const needles = jail ? ['spawn_jail', 'jailspawn'] : ['spawn_banned', 'bannedspawn'];
    const seen: string[] = [];
    const seeds: (hz.Entity | undefined)[] = [
      this.entity, this.props.lobbySpawn, this.props.deadSpawn, this.props.HUD, this.props.adminMenuPanel,
      this.props.startButton, this.props.spawnPoint1, this.props.quitTrigger,
    ];
    for (let i = 0; i < seeds.length; i++) {
      const found = this.searchHoldSpawnTree(seeds[i], needles, seen);
      if (found) return found;
    }
    return undefined;
  }

  private searchHoldSpawnTree(seed: hz.Entity | undefined, needles: string[], seen: string[]): hz.Entity | undefined {
    if (!seed) return undefined;
    let root = seed;
    try {
      let parent = root.parent.get();
      let guard = 0;
      while (parent && guard < 32) {
        root = parent;
        parent = root.parent.get();
        guard++;
      }
    } catch {}
    return this.walkHoldSpawn(root, needles, seen, 0);
  }

  private walkHoldSpawn(entity: hz.Entity, needles: string[], seen: string[], depth: number): hz.Entity | undefined {
    if (!entity || depth > 40) return undefined;
    let id = '';
    try { id = String(entity.id); } catch { return undefined; }
    if (seen.indexOf(id) !== -1) return undefined;
    seen.push(id);
    try {
      const name = (entity.name.get() || '').toLowerCase().replace(/\s+/g, '');
      for (let i = 0; i < needles.length; i++) {
        if (name.indexOf(needles[i]) !== -1) return entity;
      }
    } catch {}
    try {
      const kids = entity.children.get() || [];
      for (let i = 0; i < kids.length; i++) {
        const found = this.walkHoldSpawn(kids[i], needles, seen, depth + 1);
        if (found) return found;
      }
    } catch {}
    return undefined;
  }

  private holdSpawnFor(player: hz.Player): hz.Entity | undefined {
    if (!this.jailHoldSpawn || !this.bannedHoldSpawn) this.findHoldSpawns();
    const hold = this.activeHold(player);
    const jail = this.kickedIds.has(player.id) || (hold !== null && hold.kind === 'jail');
    const first = jail ? this.jailHoldSpawn : this.bannedHoldSpawn;
    const second = jail ? this.bannedHoldSpawn : this.jailHoldSpawn;
    if (first) return first;
    if (second) {
      if (!this.warnedMissingHoldSpawn) {
        console.warn("[PlayerManager] Hold spawn is empty. Using the other cell.");
        this.warnedMissingHoldSpawn = true;
      }
      return second;
    }
    if (!this.warnedMissingHoldSpawn) {
      console.warn("[PlayerManager] Could not find Spawn_Jail or Spawn_Banned. Falling back to lobby.");
      this.warnedMissingHoldSpawn = true;
    }
    return this.props.lobbySpawn;
  }

  private isNearHoldCell(player: hz.Player): boolean {
    const spawn = this.holdSpawnFor(player);
    if (!spawn) return false;
    try {
      const a = player.position.get();
      const b = spawn.position.get();
      const dx = a.x - b.x, dy = a.y - b.y, dz = a.z - b.z;
      return (dx * dx + dy * dy + dz * dz) <= 64;
    } catch {
      return false;
    }
  }

  private holdBlockedJoiner(player: hz.Player): void {
    const delays = [800, 2000, 4000];
    for (let i = 0; i < delays.length; i++) {
      this.pendingTimers.push(this.async.setTimeout(() => {
        const live = this.livePlayer(player);
        if (!live || !this.isBlockedFromMatch(live)) return;
        this.sendBlockedPlayerToHold(live, this.blockedReason(live), false);
      }, delays[i]));
    }
  }

  private readModList(): string[] {
    try {
      // GameConfig.MOD_LIST_KEY is WorldData:modList.
      const raw = this.world.persistentStorageWorld.getWorldVariable<string[] | { names?: string[] }>(GameConfig.MOD_LIST_KEY);
      const list = Array.isArray(raw) ? raw : (raw && Array.isArray(raw.names) ? raw.names : []);
      const out: string[] = [];
      list.forEach(n => {
        const s = String(n).trim().toLowerCase();
        if (s.length > 0 && out.indexOf(s) === -1) out.push(s);
      });
      return out;
    } catch { return []; }
  }

  private saveModList(list: string[]): void {
    try {
      this.world.persistentStorageWorld.setWorldVariableAcrossAllInstancesAsync<{ names: string[] }>(GameConfig.MOD_LIST_KEY, { names: list })
        .catch(e => console.warn("[PlayerManager] Could not save mod list: " + e));
    } catch (e) {
      console.warn("[PlayerManager] Could not save mod list: " + e);
    }
  }

  private loadModList(): void {
    const names = this.readModList();
    AccessControl.setSavedMods(names);
    this.sendModList(names);
  }

  private sendModList(names?: string[]): void {
    const list = names ?? this.readModList();
    AccessControl.setSavedMods(list);
    try { this.sendLocalBroadcastEvent(Events.modListState, { names: list }); } catch {}
  }

  private onAdminModListRequest(data: { player: hz.Player }): void {
    if (!this.isServer()) return;
    const actor = AccessControl.resolvePlayer(this.world, data.player);
    if (!actor || !AccessControl.canRunModCommands(this.world, actor)) return;
    this.sendModList();
  }

  private onAdminModListEdit(data: { player: hz.Player, action: string, name: string }): void {
    if (!this.isServer()) return;
    const actor = AccessControl.resolvePlayer(this.world, data.player);
    if (!actor || !AccessControl.canRunAdminCommands(this.world, actor)) return;
    if (!this.jokeMenuOpenIds.has(actor.id)) return;
    const shownName = (data.name ?? '').trim();
    const key = shownName.toLowerCase();
    if (!key) return;

    let targetIsAdmin = ADMINS.some(u => u.trim().toLowerCase() === key);
    try {
      const target = this.findPlayerByName(shownName);
      if (target && AccessControl.isAdmin(target)) targetIsAdmin = true;
    } catch {}
    if (targetIsAdmin) {
      showCallout(this.world, actor, shownName + " IS ALREADY AN ADMIN", 2, 'warn');
      try { this.sendLocalBroadcastEvent(Events.adminMenuResult, { player: actor, text: shownName + ' is already an admin' }); } catch {}
      return;
    }

    const list = this.readModList();
    if (data.action === 'add') {
      if (AccessControl.isBuiltInModName(shownName) || list.indexOf(key) !== -1) {
        showCallout(this.world, actor, shownName + " IS ALREADY A MOD", 2, 'warn');
        try { this.sendLocalBroadcastEvent(Events.adminMenuResult, { player: actor, text: shownName + ' is already a mod' }); } catch {}
      } else {
        list.push(key);
        this.saveModList(list);
        showCallout(this.world, actor, "ADDED MOD " + shownName, 2, 'info');
        try { this.sendLocalBroadcastEvent(Events.adminMenuResult, { player: actor, text: 'Added mod ' + shownName }); } catch {}
      }
    } else if (data.action === 'remove') {
      const idx = list.indexOf(key);
      if (idx === -1) {
        showCallout(this.world, actor, shownName + " IS NOT A SAVED MOD", 2, 'warn');
        try { this.sendLocalBroadcastEvent(Events.adminMenuResult, { player: actor, text: shownName + ' is not a saved mod' }); } catch {}
      } else {
        list.splice(idx, 1);
        this.saveModList(list);
        showCallout(this.world, actor, "REMOVED MOD " + shownName, 2, 'info');
        try { this.sendLocalBroadcastEvent(Events.adminMenuResult, { player: actor, text: 'Removed mod ' + shownName }); } catch {}
      }
    }
    this.sendModList(list);
  }

  private isBlockedFromMatch(player: hz.Player): boolean {
    if (this.kickedIds.has(player.id)) return true;
    return this.activeHold(player) !== null;
  }

  private sendBlockedPlayerToHold(player: hz.Player, reason: string, announce: boolean = true): void {
    if (this.playing && alivePlayerIds.has(player.id)) this.onPlayerQuit(player);
    const spawn = this.holdSpawnFor(player);
    try { spawn?.as(hz.SpawnPointGizmo)?.teleportPlayer(player); } catch {}
    if (announce) showCallout(this.world, player, reason, 4, 'warn');
  }

  private onAdminBanListRequest(data: { player: hz.Player }): void {
    if (!this.isServer()) return;
    const actor = AccessControl.resolvePlayer(this.world, data.player);
    if (!actor || !AccessControl.canRunModCommands(this.world, actor)) return;
    this.sendBanList();
  }

  private onAdminPlayerBlock(data: { actor: hz.Player, name: string, action: string, duration?: string }): void {
    if (!this.isServer()) return;
    const actor = AccessControl.resolvePlayer(this.world, data.actor);
    if (!actor || !AccessControl.canRunModCommands(this.world, actor)) return;
    if (!this.jokeMenuOpenIds.has(actor.id)) return;
    const action = data.action;
    const shownName = (data.name ?? '').trim();
    if (!shownName) return;

    if (action === 'unban' || action === 'unjail') {
      const key = shownName.toLowerCase();
      const want = action === 'unjail' ? 'jail' : 'ban';
      const list = this.readHoldList();
      const idx = list.findIndex(row => row.name === key && row.kind === want);
      if (idx === -1) {
        showCallout(this.world, actor, shownName + (want === 'jail' ? " IS NOT IN JAIL" : " IS NOT BANNED"), 2, 'warn');
      } else {
        list.splice(idx, 1);
        this.saveHoldList(list);
        const online = this.findPlayerByName(shownName);
        if (online && !this.isBlockedFromMatch(online)) {
          try { this.props.lobbySpawn?.as(hz.SpawnPointGizmo)?.teleportPlayer(online); } catch {}
        }
        showCallout(this.world, actor, (want === 'jail' ? "UNJAILED " : "UNBANNED ") + shownName, 2, 'info');
      }
      this.sendBanList();
      try { this.sendLocalBroadcastEvent(Events.adminMenuResult, { player: actor, text: idx === -1 ? shownName + ' is not held' : (want === 'jail' ? 'Unjailed ' : 'Unbanned ') + shownName }); } catch {}
      return;
    }

    if (action === 'lobby' || action === 'down') {
      this.moderateJokeTarget(actor, action, shownName);
      return;
    }

    if (action !== 'kick' && action !== 'ban' && action !== 'jail') return;
    const target = this.findPlayerByName(shownName);
    if (action === 'kick' && !target) {
      showCallout(this.world, actor, shownName + " IS NOT IN THE WORLD", 2, 'warn');
      return;
    }
    if (target) {
      if (target.id === actor.id) {
        showCallout(this.world, actor, "YOU CANNOT MODERATE YOURSELF", 2, 'warn');
        return;
      }
      let targetIsAdmin = false;
      let targetIsMod = false;
      try { targetIsAdmin = AccessControl.isAdmin(target); } catch {}
      try { targetIsMod = AccessControl.isModOrHigher(target); } catch {}
      if (targetIsAdmin) {
        showCallout(this.world, actor, "YOU CANNOT MODERATE THE ADMIN", 2, 'warn');
        return;
      }
      let actorIsAdmin = false;
      try { actorIsAdmin = AccessControl.isAdmin(actor); } catch {}
      if (targetIsMod && !actorIsAdmin) {
        showCallout(this.world, actor, "ONLY THE ADMIN CAN MODERATE A MOD", 2, 'warn');
        return;
      }
    }

    if (action === 'ban' || action === 'jail') {
      const key = shownName.toLowerCase();
      const list = this.readHoldList().filter(row => row.name !== key);
      list.push({ name: key, kind: action === 'jail' ? 'jail' : 'ban', until: this.holdUntil(data.duration || 'perm') });
      this.saveHoldList(list);
      this.sendBanList();
    }

    if (target) {
      if (action === 'kick') this.kickedIds.add(target.id);
      this.sendBlockedPlayerToHold(target, this.blockedReason(target));
    }
    const text = action === 'ban' ? 'Banned ' + shownName : (action === 'jail' ? 'Jailed ' + shownName : 'Kicked ' + shownName);
    showCallout(this.world, actor, text.toUpperCase(), 2, 'info');
    try { this.sendLocalBroadcastEvent(Events.adminMenuResult, { player: actor, text }); } catch {}
  }

  /** Send the joke list only to the HUD and to mods who currently have the menu open. */
  private sendJokeList(list: string[]): void {
    if (this.props.HUD) {
      this.sendNetworkEvent(this.props.HUD, Events.jokeListState, { names: list });
    }
    if (this.props.adminMenuPanel) {
      this.sendNetworkEvent(this.props.adminMenuPanel, Events.jokeListState, { names: list });
    }
    const players = this.world.getPlayers();
    this.jokeMenuOpenIds.forEach(id => {
      const player = players.find(p => p.id === id);
      if (!player) return;
      this.sendNetworkEvent(player, Events.jokeListState, { names: list });
    });
  }

  /**
   * Teleport the joke target to a random alive spawn point that is at least 2 m
   * from where they stand now. Returns true when the player was moved.
   */
  private teleportJokeTarget(target: hz.Player): boolean {
    if (!this.playing) return false;
    if (this.aliveSpawnPoints.length === 0) return false;
    let isAliveInGame = false;
    for (let i = 0; i < alivePlayers.length; i++) {
      if (alivePlayers[i] && alivePlayers[i].id === target.id) { isAliveInGame = true; break; }
    }
    if (!isAliveInGame) return false;
    let pos: hz.Vec3;
    try { pos = target.position.get(); } catch { return false; }
    const farSpots = this.aliveSpawnPoints.filter(sp => {
      try {
        const spPos = sp.position.get();
        const dx = spPos.x - pos.x, dy = spPos.y - pos.y, dz = spPos.z - pos.z;
        return dx * dx + dy * dy + dz * dz > 4; // more than 2 m away = another spot
      } catch { return false; }
    });
    const spots = farSpots.length > 0 ? farSpots : this.aliveSpawnPoints;
    const chosen = spots[Math.floor(Math.random() * spots.length)];
    try {
      const gizmo = chosen.as(hz.SpawnPointGizmo);
      if (!gizmo) return false;
      gizmo.teleportPlayer(target);
      return true;
    } catch { return false; }
  }

  /** Walk speed 4.5 -> 8 for 2 minutes. Another pickup refreshes the timer. */
  onSpeedPickedUp(data: { player: hz.Player }): void {
      if (!this.isServer()) return;
      const player = AccessControl.resolvePlayer(this.world, data.player);
      if (!player) return;
      if (!alivePlayerIds.has(player.id)) return;
      this.startSpeedBoost(player, "SPEED  2:00");
  }

  /**
   * Admin speed button. Counts down on that player's headset only, then applies
   * the boost. The spawn back into the game clears a boost that was already on,
   * so the boost starts after they have had time to leave the admin room.
   */
  private onAdminSpeedArm(data: { player: hz.Player, actor?: hz.Player, immediate?: boolean }): void {
      if (!this.isServer()) return;
      const actor = AccessControl.resolvePlayer(this.world, data.actor ?? data.player);
      if (!actor || !AccessControl.canRunAdminCommands(this.world, actor)) return;
      const player = AccessControl.resolvePlayer(this.world, data.player);
      if (!player) return;
      if (data.immediate) {
          this.clearSpeedArm(player.id);
          this.startSpeedBoost(player, "SPEED  2:00");
          this.pendingTimers.push(this.async.setTimeout(() => this.applyMoveSpeed(player, true), 2000));
          this.pendingTimers.push(this.async.setTimeout(() => this.applyMoveSpeed(player, true), 4000));
          return;
      }
      this.clearSpeedArm(player.id);
      let left = 10;
      showCallout(this.world, player, "SPEED IN 10", 1, 'info');
      const timer = this.async.setInterval(() => {
          try {
              if (!player.isValidReference.get()) {
                  this.clearSpeedArm(player.id);
                  return;
              }
          } catch {
              this.clearSpeedArm(player.id);
              return;
          }
          left--;
          if (left > 0) {
              showCallout(this.world, player, "SPEED IN " + left, 1, 'info');
              return;
          }
          this.clearSpeedArm(player.id);
          this.startSpeedBoost(player, "SPEED  2:00");
          this.pendingTimers.push(this.async.setTimeout(() => this.applyMoveSpeed(player, true), 2000));
          this.pendingTimers.push(this.async.setTimeout(() => this.applyMoveSpeed(player, true), 4000));
      }, 1000);
      this.speedArmTimers.set(player.id, timer);
  }

  private clearSpeedArm(playerId: number): void {
      const timer = this.speedArmTimers.get(playerId);
      if (timer === undefined) return;
      this.async.clearInterval(timer);
      this.speedArmTimers.delete(playerId);
  }

  private clearSpeedTimer(playerId: number): void {
      const timer = this.speedTimers.get(playerId);
      if (timer !== undefined) this.async.clearTimeout(timer);
      this.speedTimers.delete(playerId);
      this.speedBoostEnds.delete(playerId);
  }

  private clearAllSpeedTimers(): void {
      this.speedTimers.forEach(timer => this.async.clearTimeout(timer));
      this.speedTimers.clear();
      this.speedBoostEnds.clear();
  }

  private startSpeedBoost(player: hz.Player, popup: string, durationMs: number = this.speedBoostSeconds * 1000, announce: boolean = true): void {
      try {
          if (!player.isValidReference.get()) return;
      } catch { return; }
      // Save the real end time first, so the HUD gets the full length (2:00 pickup, 3:00 boss).
      this.speedBoostEnds.set(player.id, Date.now() + durationMs);
      this.applyMoveSpeed(player, true);
      const kind: CalloutKind = popup.indexOf('BOSS') === 0 ? 'boss' : 'speed';
      if (announce) showCallout(this.world, player, popup, 3, kind);
      console.log(`[PlayerManager] Speed boost on for ${player.name.get()}`);
      const existing = this.speedTimers.get(player.id);
      if (existing !== undefined) this.async.clearTimeout(existing);
      const timer = this.async.setTimeout(() => {
          this.speedTimers.delete(player.id);
          this.speedBoostEnds.delete(player.id);
          try {
              if (player.isValidReference.get()) {
                  this.applyMoveSpeed(player, false);
                  showCallout(this.world, player, "Speed wore off", 2, 'info');
              }
          } catch {}
      }, durationMs);
      this.speedTimers.set(player.id, timer);
  }

  /** Join locks sprint at 1x. The owning client has to apply the real move speed. */
  private applyMoveSpeed(player: hz.Player, boosted: boolean): void {
      const walk = boosted ? this.boostedMoveSpeed : this.normalMoveSpeed;
      const sprint = boosted ? 1.8 : 1;
      try {
          player.locomotionSpeed.set(walk);
          player.sprintMultiplier.set(sprint);
      } catch (e) {
          console.warn("[PlayerManager] Speed boost failed", e);
      }
      // Seconds left in this boost. The boss boost is 180s, pickups and admin are 120s.
      // Later re-sends (admin re-apply after teleport) keep the same end time.
      let seconds = 0;
      if (boosted) {
          const endsAt = this.speedBoostEnds.get(player.id);
          const leftMs = endsAt !== undefined ? endsAt - Date.now() : this.speedBoostSeconds * 1000;
          seconds = Math.max(1, Math.ceil(leftMs / 1000));
      }
      try {
          this.sendNetworkEvent(player, Events.applySpeedBoost, {
              boosted,
              seconds,
          });
      } catch (e) {
          console.warn("[PlayerManager] Speed boost event failed", e);
      }
  }

  onPlayerHeadshot(data: { player: hz.Player }) {
      if (!this.isServer()) return;
      if (!this.playing) return;

      const pid = data.player.id;
      const current = this.playerHeadshots.get(pid) ?? 0;
      const newCount = current + 1;
      this.playerHeadshots.set(pid, newCount);
      this.waveHeadshots.set(pid, (this.waveHeadshots.get(pid) ?? 0) + 1);
      this.sendLocalBroadcastEvent(Events.updateLeaderboard, {
          player: data.player,
          stat: 'headshots',
          value: newCount,
      });
      this.markStatsDirty(data.player);
      
      // Update HUD Stats
      this.sendPlayerStats(data.player);
  }

  onRequestStart() {
      if (!this.isServer()) return;
      if (this.playing) return;
      this.sendNetworkBroadcastEvent(Events.startGame, {});
  }

  /** Latest wrapper for this player. Horizon can replace the join-time object. */
  private livePlayer(player: hz.Player): hz.Player | null {
    const cached = playerLookupMap.get(player.id);
    if (cached) {
      try { if (cached.isValidReference.get()) return cached; } catch { }
    }
    const found = this.world.getPlayers().find(p => p.id === player.id);
    if (found) {
      try { if (found.isValidReference.get()) return found; } catch { }
    }
    try { if (player.isValidReference.get()) return player; } catch { }
    return null;
  }

  /** Keep a mid-match joiner on dead spawn through Horizon's late body drop. */
  private holdLateJoiner(player: hz.Player): void {
    const delays = [0, 1500, 3000, 5000];
    for (let i = 0; i < delays.length; i++) {
      this.pendingTimers.push(this.async.setTimeout(() => {
        if (!this.playing) return;
        const live = this.livePlayer(player);
        if (!live) return;
        if (this.isBlockedFromMatch(live)) return;
        if (alivePlayerIds.has(live.id)) return;
        this.props.deadSpawn?.as(hz.SpawnPointGizmo)?.teleportPlayer(live);
      }, delays[i]));
    }
  }

  onRequestGameReset(data: { player: hz.Player, playerName: string }) {
      if (!this.isServer()) return;
      if (!AccessControl.canRunAdminCommands(this.world, data.player)) return;

      if (this.forceEndTimer) {
          this.async.clearInterval(this.forceEndTimer);
          this.forceEndTimer = null;
      }

      if (this.playing) {
          this.sendNetworkBroadcastEvent(Events.playerDied, {
              name: `Game reset by ${data.playerName}`
          });
          this.endGame();
          this.pendingTimers.push(this.async.setTimeout(() => {
              this.sendNetworkBroadcastEvent(Events.startGame, {});
          }, 300));
          return;
      }

      this.sendNetworkBroadcastEvent(Events.startGame, {});
  }

  onStartGame() {
    if (this.playing) return; 

    this.currentWave = 1;
    this.playing = true;
    setMatchPlaying(true);
    this.jokeHp.clear();
    this.lastJokeHitSeq.clear();
    
    // Reset Kills - REMOVED for Lifetime Kills
    // this.playerKills.clear();

    if (this.isServer()) {
        // Get all real players (excluding server player)
        const serverPlayerId = this.world.getServerPlayer().id;
        const present = this.world.getPlayers().filter(p => p.id !== serverPlayerId);
        present.forEach(p => {
            if (this.isBlockedFromMatch(p)) this.sendBlockedPlayerToHold(p, this.blockedReason(p));
        });
        setAlivePlayers(present.filter(p => !this.isBlockedFromMatch(p)));
        alivePlayerIds.clear();
        playerHealthMap.clear();
        playedThisMatch.clear();
        this.secondWindUsed.clear();
        this.waveKills.clear();
        this.waveHeadshots.clear();
        this.recapKills.clear();
        this.recapHeadshots.clear();
        this.recapReady = false;
        this.recapWave = 0;
        alivePlayers.forEach(p => {
            alivePlayerIds.add(p.id);
            playedThisMatch.add(p.id);
            this.setPlayerHealth(p, 20); // Full health at game start
            // console.log(`[PlayerManager] Added to alivePlayers: ${p.name.get()} (ID: ${p.id})`);
        });
        // console.log(`[PlayerManager] Total alivePlayers: ${alivePlayers.length}`);
        this.initialPlayers = alivePlayers.slice(); // Copy the filtered array

        alivePlayers.forEach(player => {
            PersistenceManager.allowWaveSave(player.id);
            this.spawnPlayerAlive(player);
            // Do NOT reset HUD kills to 0, keep them as is (or refresh from map)
            const k = this.playerKills.get(player.id) ?? 0;
            this.sendNetworkBroadcastEvent(Events.updateKillCount, { count: k, player });
            // Refresh full stats panel so ammo (and all other values) are current.
            this.sendPlayerStats(player);
            this.popup(player, "WAVE 1", 2, 'wave');
        });
        this.pendingTimers.push(this.async.setTimeout(() => {
            if (!this.playing) return;
            const serverId = this.world.getServerPlayer().id;
            for (let i = 0; i < alivePlayers.length; i++) {
                if (alivePlayers[i].id === serverId) continue;
                this.popup(alivePlayers[i], "DOWNED PLAYERS RETURN NEXT WAVE. LAST ONE STANDING GETS ONE SECOND WIND.", 4, 'info');
            }
            this.refreshSecondWindHud();
        }, 2200));
        
        // this.startAFKCheck(); // Moved to AFKWatchdog.ts
    }

    this.updateText('Wait For Next Wave');
  }

  onSyncState(data: { wave: number, isPlaying: boolean }) {
      this.currentWave = data.wave;
      this.playing = data.isPlaying;
      setMatchPlaying(data.isPlaying);

      if (this.playing) {
          this.updateText('Wait For Next Wave');
      }
  }

  spawnPlayerAlive(player: hz.Player) {
    const live = this.livePlayer(player) ?? player;
    playedThisMatch.add(live.id);
    if (this.aliveSpawnPoints.length > 0) {
        const rand = Math.floor(Math.random() * this.aliveSpawnPoints.length);
        this.aliveSpawnPoints[rand].as(hz.SpawnPointGizmo)?.teleportPlayer(live);
    }
    // this.props.aliveSpawn?.as(hz.SpawnPointGizmo)?.teleportPlayer(player); // Deprecated
    this.setPlayerHealth(live, 20);
    
    if (this.props.HUD) {
        this.sendNetworkEvent(this.props.HUD, Events.viewHealth, { health: 20, player: live });
    }
  }

  /** Clients hear endGame too, so lobby placement can start again after a match. */
  onEndGame() {
    this.playing = false;
    setMatchPlaying(false);
  }

  onFreezeRecovery(data: { player: hz.Player }): void {
    if (!this.isServer()) return;
    const player = data.player;
    if (!player.isValidReference.get()) return;
    // Only attempt recovery for players currently alive in the game.
    // Dead players are already spectating at deadSpawn; they don't need this.
    if (!alivePlayerIds.has(player.id)) return;

    console.warn(`[PlayerManager] Freeze recovery teleport for ${player.name.get()}`);
    // Teleport-only — no health reset, no state change. The goal is to fire a native
    // SpawnPointGizmo command that reaches the Horizon engine layer below the frozen
    // client scripting layer and forces a transform update that may unstick the client.
    if (this.aliveSpawnPoints.length > 0) {
      const rand = Math.floor(Math.random() * this.aliveSpawnPoints.length);
      this.aliveSpawnPoints[rand].as(hz.SpawnPointGizmo)?.teleportPlayer(player);
      return;
    }
    // No alive spawn assigned. Still fire a native teleport so recovery is not a no-op.
    const fallback = this.props.lobbySpawn ?? this.props.deadSpawn;
    if (fallback) {
      fallback.as(hz.SpawnPointGizmo)?.teleportPlayer(player);
      return;
    }
    console.warn(`[PlayerManager] Freeze recovery skipped for ${player.name.get()}: no spawn point assigned.`);
  }

  /** Admin panel button. Fills the person who pressed it to 100% while they are alive. */
  onAdminHeal(data: { player: hz.Player, actor?: hz.Player }): void {
    if (!this.isServer()) return;
    const actor = AccessControl.resolvePlayer(this.world, data.actor ?? data.player);
    if (!actor || !AccessControl.canRunAdminCommands(this.world, actor)) return;
    const player = AccessControl.resolvePlayer(this.world, data.player);
    if (!player) return;
    const hp = this.getPlayerHealth(player);
    if (hp === undefined || hp <= 0) {
      console.log(`[PlayerManager] Admin heal skipped for ${player.name.get()}`);
      return;
    }
    this.setPlayerHealth(player, 20);
    if (this.props.HUD) this.sendNetworkEvent(this.props.HUD, Events.viewHealth, { health: 20, player });
    showCallout(this.world, player, "HEALTH  100%", 2, 'heal');
  }

  /** Server-side heal request from a health pickup on any client. */
  onRequestHeal(data: { amount: number; player: hz.Player }) {
    if (!this.isServer()) return;
    this.healPlayer(data);
  }

  healPlayer(data: { amount: number; player: hz.Player }) {
    if (!this.isServer()) return;
    if (!this.playing) return;
    const player = AccessControl.resolvePlayer(this.world, data.player);
    if (!player) return;
    if (!alivePlayerIds.has(player.id)) return;
    const amount = Math.max(0, Math.min(4, Math.round(data.amount ?? 0)));
    if (amount <= 0) return;
    const hp = this.getPlayerHealth(player);
    if (hp === undefined || hp <= 0) return; 
    const newHP = Math.min(20, hp + amount);
    this.setPlayerHealth(data.player, newHP);
    if (this.props.HUD) this.sendNetworkEvent(this.props.HUD, Events.viewHealth, { health: newHP, player });
  }

  hitPlayer(data: { player: hz.Player; pos: hz.Vec3; damage?: number }) {
    if (!this.playing) return; 
    const hp = this.getPlayerHealth(data.player);
    if (hp === undefined) return;
    // Boss traits can raise the hit damage (THE BUTCHER hits for 2). Normal is 1.
    const dmg = Math.max(1, Math.round(data.damage ?? 1));
    const newHP = Math.max(0, hp - dmg);
    this.setPlayerHealth(data.player, newHP);
    if (this.props.HUD) this.sendNetworkEvent(this.props.HUD, Events.viewHealth, { health: newHP, player: data.player });
    this.sendLocalBroadcastEvent(Events.playerActivity, { player: data.player });
    // Play hit sound at player position
    playZombieHit(data.player.position.get());
    if (newHP <= 0) {
      this.killPlayer(data.player, true);
      return;
    }
    if (hp > 6 && newHP <= 6) showCallout(this.world, data.player, "HEALTH LOW", 2, 'warn');
  }

  onKillPlayerCommand(data: { player: hz.Player, reason?: string }) {
      if (!this.isServer()) return;
      
      // Handle Voluntary Quit (Redirect to Quit Logic)
      if (data.reason === "Quit Game") {
          this.onPlayerQuit(data.player);
          return;
      }
      
      // Validate player matches local reference or ID
      // (Simplified: just pass to killPlayer which handles cleanup)
      if (data.reason) {
           this.sendNetworkBroadcastEvent(Events.playerDied, { name: data.player.name.get() + " (" + data.reason + ")" });
      }
      this.killPlayer(data.player);
  }

  killPlayer(player: hz.Player, showDowned: boolean = false) {
    // LAST STAND: when the last living player goes down, they get one second wind
    // per game. This keeps a solo run going and adds tension in co-op.
    const remaining = alivePlayers.filter(p => p.id !== player.id);
    if (this.isServer() && this.playing && remaining.length === 0 && !this.secondWindUsed.has(player.id)) {
      this.secondWindUsed.add(player.id);
      this.setPlayerHealth(player, 10);
      if (this.props.HUD) {
        this.sendNetworkEvent(this.props.HUD, Events.viewHealth, { health: 10, player });
      }
      showCallout(this.world, player, "SECOND WIND  HALF HEALTH  LAST LIFE", 3, 'back');
      this.refreshSecondWindHud();
      return;
    }

    if (showDowned) {
      showCallout(this.world, player, "DOWNED  WAVE " + this.currentWave + "  — YOU RETURN NEXT WAVE", 3, 'warn');
    } else if (remaining.length > 0) {
      showCallout(this.world, player, "DOWNED  WAVE " + this.currentWave + "  — YOU RETURN NEXT WAVE", 3, 'warn');
    } else if (this.secondWindUsed.has(player.id)) {
      showCallout(this.world, player, "SECOND WIND ALREADY USED", 3, 'warn');
    }
    this.props.deadSpawn?.as(hz.SpawnPointGizmo)?.teleportPlayer(player);
    
    // Notify everyone
    this.sendNetworkBroadcastEvent(Events.playerDied, { name: player.name.get() });

    setAlivePlayers(alivePlayers.filter(p => p.id !== player.id));
    alivePlayerIds.delete(player.id);
    this.clearPlayerState(player);
    this.refreshSecondWindHud();
    this.checkForEnd();
  }

  // Player voluntarily leaves the game
  onPlayerQuit(player: hz.Player) {
    if (!this.playing) return;
    if (!alivePlayerIds.has(player.id)) return; // Already out of game
    
    // Teleport to lobby (not dead spawn)
    this.props.lobbySpawn?.as(hz.SpawnPointGizmo)?.teleportPlayer(player);
    
    // Notify with different message
    this.sendNetworkBroadcastEvent(Events.playerDied, { name: player.name.get() + " left the game" });
    
    // Remove from alive players
    setAlivePlayers(alivePlayers.filter(p => p.id !== player.id));
    alivePlayerIds.delete(player.id);
    this.clearPlayerState(player);
    this.refreshSecondWindHud();
    this.checkForEnd();
  }

  onRequestForceEnd(data: { player: hz.Player, playerName: string }) {
      if (!this.isServer()) return;
      if (!AccessControl.canRunAdminCommands(this.world, data.player)) return;
      if (!this.playing) return;
      if (this.forceEndTimer) return; // Already ending

      // Broadcast to all clients to show UI
      this.sendNetworkBroadcastEvent(Events.gameEnding, { seconds: 10, triggeredBy: data.playerName });

      // Start server-side timer
      let secondsLeft = 10;
      this.forceEndTimer = this.async.setInterval(() => {
          secondsLeft--;
          if (secondsLeft <= 0) {
              if (this.forceEndTimer) {
                  this.async.clearInterval(this.forceEndTimer);
                  this.forceEndTimer = null;
              }
              this.endGame();
          }
      }, 1000);
  }

  checkForEnd() {
    if (alivePlayers.length <= 0 && this.playing) {
      this.endGame();
    }
  }

  endGame() {
    // this.stopAFKCheck(); // Moved to AFKWatchdog
    this.initialPlayers.forEach(player => {
        if (!player || !player.isValidReference.get()) return;

        // Upload Wave/Kill/Ammo through centralized persistence layer
        if (playedThisMatch.has(player.id)) {
            PersistenceManager.saveWave(this.world, player, this.currentWave);
        }
        this.writeStoredStats(player);
        
        // Update local highest wave if NEW record
        const currentHigh = this.playerHighestWave.get(player.id) ?? 0;
        if (playedThisMatch.has(player.id) && this.currentWave > currentHigh) {
            this.playerHighestWave.set(player.id, this.currentWave);
            this.sendPlayerStats(player);
        }
    });
    this.sendNetworkBroadcastEvent(Events.endGame, {});
    this.countedAmmoBoxes.clear();
    this.clearSecondWindHud();
    this.playing = false;
    setMatchPlaying(false);
    playedThisMatch.clear();
    this.clearAllSpeedTimers();

    if (this.forceEndTimer) {
        this.async.clearInterval(this.forceEndTimer);
        this.forceEndTimer = null;
    }

    this.updateText('Start Game');

    // Teleport all players to lobby
    if (this.props.lobbySpawn) {
        const spawnGizmo = this.props.lobbySpawn.as(hz.SpawnPointGizmo);
        if (spawnGizmo) {
             const allPlayers = this.world.getPlayers();
             allPlayers.forEach(p => spawnGizmo.teleportPlayer(p));
        }
    }
  }

  newWave(data: { wave: number, bossName: string }) {
    this.currentWave = data.wave;
    this.previousWaveDeathSeq = this.processedZombieDeathSeq;
    this.processedZombieDeathSeq = new Map<string, number>();
    // Next wave can start before the network wave-clear recap is handled.
    // Snapshot first so the recap still has this wave's kills and headshots.
    if (this.isServer() && data.wave > 1) {
      this.recapKills = new Map(this.waveKills);
      this.recapHeadshots = new Map(this.waveHeadshots);
      this.recapWave = data.wave - 1;
      this.recapReady = true;
    }
    this.waveKills.clear();
    this.waveHeadshots.clear();

    if (!this.isServer()) return;
    const serverPlayerId = this.world.getServerPlayer().id;

    this.initialPlayers.forEach(player => {
      const live = this.livePlayer(player);
      if (!live) return;
      if (live.id === serverPlayerId) return;
      if (!alivePlayerIds.has(live.id)) {
        const firstJoin = !playedThisMatch.has(live.id);
        this.spawnPlayerAlive(live);
        alivePlayers.push(live);
        alivePlayerIds.add(live.id);
        this.popup(live, firstJoin ? "YOU'RE IN" : "YOU'RE BACK", 2, 'back');
      }
    });
    this.refreshSecondWindHud();

    if (data.bossName) {
      const name = data.bossName;
      const waveNum = data.wave;
      this.pendingTimers.push(this.async.setTimeout(() => {
        if (!this.playing || this.currentWave !== waveNum) return;
        const trait = getBossTrait(name);
        this.popupAlive("BOSS  " + name + (trait.label ? " - " + trait.label : ""), 3, 'boss');
      }, 2200));
    }

    // DOUBLE XP ROUND: announce the 4th wave of each block (not boss waves).
    if (GameConfig.isDoubleXpWave(data.wave)) {
      const waveNum = data.wave;
      this.pendingTimers.push(this.async.setTimeout(() => {
        if (!this.playing || this.currentWave !== waveNum) return;
        this.popupAlive("DOUBLE XP ROUND", 2, 'speed');
      }, 1200));
    }
  }

  /** Wipes one player's stored best wave and keeps this session from writing that number back. */
  private onClearSavedWaves(data: { player: hz.Player, actor?: hz.Player }): void {
    if (!this.isServer()) return;
    const actor = AccessControl.resolvePlayer(this.world, data.actor ?? data.player);
    if (!actor || !AccessControl.canRunAdminCommands(this.world, actor)) return;
    const player = AccessControl.resolvePlayer(this.world, data.player);
    if (!player) return;
    if (player.id === this.world.getServerPlayer().id) return;
    PersistenceManager.resetWaveOnly(this.world, player);
    PersistenceManager.blockWaveSave(player.id);
    this.playerHighestWave.set(player.id, 0);
    this.sendPlayerStats(player);
    console.log(`[PlayerManager] Saved wave wiped for ${player.name.get()}`);
  }

  private formatWaveTime(seconds: number): string {
    const total = Math.max(0, Math.round(seconds));
    const m = Math.floor(total / 60);
    const s = total % 60;
    return m + ':' + (s < 10 ? '0' + s : '' + s);
  }

  /** A cleared wave gives living players a small heal. Full health stays full. */
  private onWaveCleared(data: { wave: number, duration: number }): void {
    if (!this.isServer() || !this.playing) return;
    const serverId = this.world.getServerPlayer().id;
    const timeText = this.formatWaveTime(data.duration);
    const useSnap = this.recapReady && this.recapWave === data.wave;
    const killMap = useSnap ? this.recapKills : this.waveKills;
    const hsMap = useSnap ? this.recapHeadshots : this.waveHeadshots;
    for (let i = 0; i < alivePlayers.length; i++) {
      const player = alivePlayers[i];
      if (player.id === serverId) continue;
      if (playedThisMatch.has(player.id)) {
        const survived = (this.playerWavesSurvived.get(player.id) ?? 0) + 1;
        this.playerWavesSurvived.set(player.id, survived);
        PersistenceManager.saveWavesSurvived(this.world, player, survived);
        this.sendPlayerStats(player);
      }
      const hp = this.getPlayerHealth(player);
      if (hp === undefined || hp <= 0) continue;
      const next = Math.min(20, hp + 6);
      const gained = next - hp;
      const kills = killMap.get(player.id) ?? 0;
      const hs = hsMap.get(player.id) ?? 0;
      let recap = "WAVE " + data.wave + " CLEAR  " + timeText + "  KILLS " + kills + "  HS " + hs;
      if (gained > 0) {
        this.setPlayerHealth(player, next);
        if (this.props.HUD) this.sendNetworkEvent(this.props.HUD, Events.viewHealth, { health: next, player });
        recap += "  +" + (gained * 5) + "%";
      }
      this.popup(player, recap, 4, 'wave');
    }
    // Downed players still get the recap, without the heal.
    const players = this.world.getPlayers();
    for (let i = 0; i < players.length; i++) {
      const player = players[i];
      if (player.id === serverId) continue;
      if (!playedThisMatch.has(player.id) || alivePlayerIds.has(player.id)) continue;
      const kills = killMap.get(player.id) ?? 0;
      const hs = hsMap.get(player.id) ?? 0;
      this.popup(player, "WAVE " + data.wave + " CLEAR  " + timeText + "  KILLS " + kills + "  HS " + hs, 4, 'wave');
    }
    this.recapKills.clear();
    this.recapHeadshots.clear();
    this.recapReady = false;
    this.recapWave = 0;
  }

  private popup(player: hz.Player, text: string, seconds: number, kind: CalloutKind): void {
    showCallout(this.world, player, text, seconds, kind);
  }

  /** Show the last standing player whether their one second wind is still ready. */
  private refreshSecondWindHud(): void {
    if (!this.props.HUD) return;
    const serverId = this.world.getServerPlayer().id;
    const living = alivePlayers.filter(p => p.id !== serverId);
    const players = this.world.getPlayers();
    for (let i = 0; i < players.length; i++) {
      const player = players[i];
      if (player.id === serverId) continue;
      let text = '';
      if (this.playing && living.length === 1 && living[0].id === player.id) {
        text = this.secondWindUsed.has(player.id) ? 'SECOND WIND USED' : 'SECOND WIND READY';
      }
      try { this.sendNetworkEvent(this.props.HUD, Events.viewSecondWind, { text, player }); } catch {}
    }
  }

  private clearSecondWindHud(): void {
    if (!this.props.HUD) return;
    let serverId = -1;
    try { serverId = this.world.getServerPlayer().id; } catch {}
    const players = this.world.getPlayers();
    for (let i = 0; i < players.length; i++) {
      if (players[i].id === serverId) continue;
      try { this.sendNetworkEvent(this.props.HUD, Events.viewSecondWind, { text: '', player: players[i] }); } catch {}
    }
  }

  private popupAlive(text: string, seconds: number, kind: CalloutKind): void {
    const serverId = this.world.getServerPlayer().id;
    for (let i = 0; i < alivePlayers.length; i++) {
      if (alivePlayers[i].id === serverId) continue;
      this.popup(alivePlayers[i], text, seconds, kind);
    }
  }

  playerEnter(player: hz.Player) {
    player.sprintMultiplier.set(1);
    try {
      updatePlayerSnapshot(player, player.position.get());
    } catch (e) { /* ignore invalid early join references */ }

    if (this.isServer()) {
        if (!this.initialPlayers.some(p => p.id === player.id)) {
             this.initialPlayers.push(player);
        }
        
        // Notify HUD of new player
        this.sendNetworkBroadcastEvent(Events.playerJoined, { name: player.name.get() });
        this.sendModList();

        if (this.isBlockedFromMatch(player)) {
            this.sendBlockedPlayerToHold(player, this.blockedReason(player));
            this.holdBlockedJoiner(player);
        } else if (this.playing) {
            this.holdLateJoiner(player);
            this.popup(player, "YOU JOIN NEXT WAVE", 3, 'info');
            
            this.sendNetworkBroadcastEvent(Events.syncState, { 
                wave: this.currentWave, 
                isPlaying: true 
            });
            if (this.props.HUD) {
                this.sendNetworkEvent(this.props.HUD, Events.viewWave, {
                    wave: this.currentWave,
                    bossName: bossNameForWave(this.currentWave),
                });
            }
        }
    }
    
    if (this.props.welcomeText) {
        const name = player.name.get();
        const textGizmo = this.props.welcomeText.as(hz.TextGizmo);
        if (textGizmo) {
            textGizmo.text.set(`Welcome,\n${name}!`);
            this.pendingTimers.push(this.async.setTimeout(() => textGizmo.text.set(""), 5000));
        }
    }
    
    // LOAD LIFETIME KILLS (Server Side)
    if (this.isServer()) {
        PersistenceManager.applyPendingGlobalReset(this.world, player);
        try {
            // Use the full group:variable key format
            const savedKills = this.world.persistentStorage.getPlayerVariable<number>(player, this.KILLS_KEY);
            if (savedKills !== undefined && savedKills !== null) {
                this.playerKills.set(player.id, savedKills);
                
                // Update HUD for this player immediately
                this.pendingTimers.push(this.async.setTimeout(() => {
                    this.sendNetworkBroadcastEvent(Events.updateKillCount, {
                        count: savedKills,
                        player: player
                    });

                    // FORCE SYNC: Upload to leaderboard immediately on join
                    this.sendLocalBroadcastEvent(Events.updateLeaderboard, {
                        player,
                        stat: 'kills',
                        value: savedKills
                    });
                }, 1000)); 
            }
        } catch(e) { console.warn("Failed to load kills", e); }

        try {
            const savedStreak = this.world.persistentStorage.getPlayerVariable<number>(player, GameConfig.STREAK_KEY);
            if (savedStreak !== undefined && savedStreak !== null) {
                this.playerBestStreak.set(player.id, savedStreak);
                this.pendingTimers.push(this.async.setTimeout(() => {
                    this.sendLocalBroadcastEvent(Events.updateLeaderboard, {
                        player,
                        stat: 'streak',
                        value: savedStreak
                    });
                }, 1600));
            }
        } catch(e) { console.warn("Failed to load streak", e); }

        try {
            const savedWaves = this.world.persistentStorage.getPlayerVariable<number>(player, GameConfig.WAVES_SURVIVED_KEY);
            if (savedWaves !== undefined && savedWaves !== null) {
                this.playerWavesSurvived.set(player.id, savedWaves);
            }
        } catch(e) { console.warn("Failed to load waves survived", e); }
        
        try {
            // Use the full group:variable key format
            const savedHeadshots = this.world.persistentStorage.getPlayerVariable<number>(player, this.HEADSHOTS_KEY);
            if (savedHeadshots !== undefined && savedHeadshots !== null) {
                this.playerHeadshots.set(player.id, savedHeadshots);
                
                // FORCE SYNC: Upload to leaderboard immediately on join
                this.pendingTimers.push(this.async.setTimeout(() => {
                    this.sendLocalBroadcastEvent(Events.updateLeaderboard, {
                        player,
                        stat: 'headshots',
                        value: savedHeadshots
                    });
                }, 1200));
            }
        } catch(e) { console.warn("Failed to load headshots", e); }
        
        try {
            this.loadAmmoStat(player);
            // Horizon can return 0 before the saved ammo total is ready. Read again.
            this.pendingTimers.push(this.async.setTimeout(() => {
                this.loadAmmoStat(player);
                this.sendPlayerStats(player);
            }, 1400));
        } catch(e) { console.warn("Failed to load ammo", e); }

        try {
            // Load Highest Wave
             const savedWave = this.world.persistentStorage.getPlayerVariable<number>(player, GameConfig.WAVE_KEY);
            if (savedWave !== undefined && savedWave !== null) {
                this.playerHighestWave.set(player.id, savedWave);
            }
        } catch(e) { console.warn("Failed to load wave", e); }
        
        // Send initial stats package
        this.pendingTimers.push(this.async.setTimeout(() => {
            this.sendPlayerStats(player);
        }, 1500)); // 1.5s delay to allow visits to load from WelcomeSign event

    }
  }

  playerExit(player: hz.Player) {
    if (!this.isServer()) return;
    this.kickedIds.delete(player.id);
    removePlayerSnapshot(player.id);
    this.clearSpeedArm(player.id);
    this.clearSpeedTimer(player.id);

    // SAVE PROGRESS: Wave Leaderboard & Persistence
    try {
        if (this.playing && playedThisMatch.has(player.id)) {
            PersistenceManager.saveWave(this.world, player, this.currentWave);
        }
        this.writeStoredStats(player);
    } catch(e) { console.error("Failed to save on exit", e); }

    this.playerHealth.delete(player.id);
    this.playerKills.delete(player.id); // Clean up
    this.playerBestStreak.delete(player.id);
    this.playerWavesSurvived.delete(player.id);
    this.playerHeadshots.delete(player.id);
    this.playerAmmo.delete(player.id);
    this.dirtyStatIds.delete(player.id);
    setAlivePlayers(alivePlayers.filter(p => p.id !== player.id));
    alivePlayerIds.delete(player.id);
    this.initialPlayers = this.initialPlayers.filter(p => p.id !== player.id);
    this.jokeMenuOpenIds.delete(player.id);
    this.clearPlayerState(player);
    this.checkForEnd();
  }

  attackSFX(data: { pos: hz.Vec3 }) {
    // 1. Check distance to Local Player (Client-side spatialization)
    const localPlayer = this.world.getLocalPlayer();
    if (!localPlayer) return;

    // HORIZON BUG WORKAROUND: distanceSquared() is available on Vec3 via the platform API here,
    // but using manual dot product for consistency with the rest of the codebase.
    const lp = localPlayer.position.get();
    const dx = lp.x - data.pos.x, dy = lp.y - data.pos.y, dz = lp.z - data.pos.z;
    const distSq = dx * dx + dy * dy + dz * dz;
    // HORIZON BUG WORKAROUND: Magic numbers — 400 = 20m squared (attack sound max range).
    const ATTACK_SOUND_RANGE_SQ = 400;
    if (distSq > ATTACK_SOUND_RANGE_SQ) return;

    // Use imported helper from ZombieSoundManager
    if (zombieAttackSFXs.length === 0) return;
    const sfx = zombieAttackSFXs[Math.floor(Math.random() * zombieAttackSFXs.length)];
    if (sfx) {
        sfx.position.set(data.pos);
        // HORIZON BUG WORKAROUND: Audio double-play — always stop before play on AudioGizmo.
        const attackAudio = sfx.as(hz.AudioGizmo);
        if (attackAudio) { attackAudio.stop(); attackAudio.play(); }
    }
  }

  playDeathSound(pos: hz.Vec3) {
      // Use imported helper from ZombieSoundManager
      playZombieDeath(pos);
  }

  updateText(msg: string) {
      this.props.startText?.as(hz.TextGizmo)?.text.set(msg);
  }

  // --- PLAYER LIST BROADCAST ---
  private startPlayerListBroadcast() {
    // Broadcast player list every 2 seconds
    this.playerListTimer = this.async.setInterval(() => {
      this.broadcastPlayerList();
    }, 2000);
    
    // Initial broadcast
    this.pendingTimers.push(this.async.setTimeout(() => this.broadcastPlayerList(), 500));
  }

  private broadcastPlayerList() {
    if (!this.isServer()) return;
    
    const serverPlayerId = this.world.getServerPlayer().id;
    const allPlayers = this.world.getPlayers().filter(p => p.id !== serverPlayerId);
    
    const playerList: Array<{ name: string, status: string }> = [];
    
    for (const player of allPlayers) {
      const isInGame = alivePlayerIds.has(player.id);
      const isWaitingToRespawn = !isInGame && this.playing && this.initialPlayers.some(p => p.id === player.id);
      
      let status = 'Platform';
      if (isInGame) {
        status = 'Game';
      } else if (isWaitingToRespawn) {
        status = 'Dead';
      }
      
      playerList.push({ name: player.name.get(), status });
    }
    
    this.sendNetworkBroadcastEvent(Events.updatePlayerList, { players: playerList });
  }



  // --- AFK LOGIC MOVED TO AFKWatchdog.ts ---
}

hz.Component.register(PlayerManager);
