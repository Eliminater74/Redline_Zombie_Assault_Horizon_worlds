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
import { AccessControl } from 'AccessControl';
import { bossNameForWave } from 'WaveManager';
import { PlayerHold } from 'PlayerHold';
import { PlayerStaff } from 'PlayerStaff';
import { PlayerSpeed } from 'PlayerSpeed';
import { PlayerSavedStats } from 'PlayerSavedStats';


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
  private savedStats = new PlayerSavedStats();
  private hold: PlayerHold | null = null;
  private staff: PlayerStaff | null = null;
  private speed: PlayerSpeed | null = null;
  /** Kills and headshots in the current wave, for the clear recap. */
  private waveKills = new Map<number, number>();
  private waveHeadshots = new Map<number, number>();
  /** Snapshot taken if the next wave starts before the clear recap is shown. */
  private recapKills = new Map<number, number>();
  private recapHeadshots = new Map<number, number>();
  private recapReady = false;
  /** Wave number the snapshot belongs to. Skip/reset must not feed a later recap. */
  private recapWave = 0;
  private playerVisits = new Map<number, number>(); // Track visits by ID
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
  private statFlushTimer: number | null = null;

  // COMBO SYSTEM (Restored)
  private playerLastKillTime = new Map<number, number>();
  private playerComboCount = new Map<number, number>();

  // HORIZON BUG WORKAROUND: Timer/Interval race conditions — track ALL one-shot timers so
  // cleanup() can cancel them if the component is destroyed while they're still pending.
  private pendingTimers: number[] = [];

  // JOKE TARGET
  private readonly jokeXpReward = 500;
  /** Banner time for the joke kill. 5 seconds so players can read the name. */
  private readonly jokeBannerSeconds = 5;
  /** Hits left per joke target id. Missing or 0 means a fresh round for that player. */
  private jokeHp = new Map<number, number>();
  /** Last shot seq seen per shooter, to drop duplicate or stale hit packets. */
  private lastJokeHitSeq = new Map<number, number>();

  private isServer(): boolean {
    return this.entity.owner.get().id === this.world.getServerPlayer().id;
  }

  private bindHelpers(): void {
    const self = this;
    this.staff = new PlayerStaff({
      world: this.world,
      props: this.props,
      isServer: () => self.isServer(),
      isPlaying: () => self.playing,
      sendJokeListToHud: (list: string[]) => {
        if (self.props.HUD) self.sendNetworkEvent(self.props.HUD, Events.jokeListState, { names: list });
      },
      sendJokeListToPanel: (list: string[]) => {
        if (self.props.adminMenuPanel) self.sendNetworkEvent(self.props.adminMenuPanel, Events.jokeListState, { names: list });
      },
      sendJokeListToPlayer: (player: hz.Player, list: string[]) => {
        self.sendNetworkEvent(player, Events.jokeListState, { names: list });
      },
      sendModListState: (names: string[]) => {
        try { self.sendLocalBroadcastEvent(Events.modListState, { names }); } catch {}
      },
      menuResult: (player: hz.Player, text: string) => {
        try { self.sendLocalBroadcastEvent(Events.adminMenuResult, { player, text }); } catch {}
      },
      pullFromMatch: (player: hz.Player) => self.onPlayerQuit(player),
      downPlayer: (player: hz.Player) => self.killPlayer(player, true),
    });
    this.hold = new PlayerHold({
      world: this.world,
      entity: this.entity,
      props: this.props,
      async: this.async,
      get pendingTimers() { return self.pendingTimers; },
      isServer: () => self.isServer(),
      isPlaying: () => self.playing,
      livePlayer: (player: hz.Player) => self.livePlayer(player),
      pullFromMatch: (player: hz.Player) => self.onPlayerQuit(player),
      menuOpen: (id: number) => self.staffOrThrow().menuOpen(id),
      moderate: (actor: hz.Player, action: string, name: string) => self.staffOrThrow().moderate(actor, action, name),
      broadcastHolds: (holds: { name: string, kind: string, label: string }[]) => {
        try { self.sendLocalBroadcastEvent(Events.adminBanListState, { holds }); } catch {}
      },
      menuResult: (player: hz.Player, text: string) => {
        try { self.sendLocalBroadcastEvent(Events.adminMenuResult, { player, text }); } catch {}
      },
    });
    this.speed = new PlayerSpeed({
      world: this.world,
      async: this.async,
      get pendingTimers() { return self.pendingTimers; },
      sendSpeed: (player: hz.Player, boosted: boolean, seconds: number) => {
        self.sendNetworkEvent(player, Events.applySpeedBoost, { boosted, seconds });
      },
    });
  }

  private holdOrThrow(): PlayerHold {
    if (!this.hold) this.bindHelpers();
    return this.hold as PlayerHold;
  }

  private staffOrThrow(): PlayerStaff {
    if (!this.staff) this.bindHelpers();
    return this.staff as PlayerStaff;
  }

  private speedOrThrow(): PlayerSpeed {
    if (!this.speed) this.bindHelpers();
    return this.speed as PlayerSpeed;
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
    if (this.hold) this.hold.stop();
    this.pendingTimers.forEach(t => this.async.clearTimeout(t));
    this.pendingTimers = [];
    if (this.speed) this.speed.clearAll();
    clearPlayerSnapshots();
  }

// ...
    // onWaveComplete removed (BestWaveTime leaderboard deleted)

  start(): void {
    const props = this.props;
    this.bindHelpers();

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
        this.staffOrThrow().loadModList();
        this.async.setTimeout(() => this.staffOrThrow().sendModList(), 2000);
        this.holdOrThrow().start();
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
    if (!this.isServer()) return;
    this.savedStats.flush(this.world);
  }

  private writeStoredStats(player: hz.Player): void {
    this.savedStats.write(this.world, player);
  }

  private markStatsDirty(player: hz.Player): void {
    this.savedStats.markDirty(player);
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
      this.savedStats.resetPlayer(player);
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
      const kills = this.savedStats.kills.get(player.id) ?? 0;
      const headshots = this.savedStats.headshots.get(player.id) ?? 0;
      const highestWave = this.savedStats.highestWave.get(player.id) ?? 0;
      const ammo = this.savedStats.ammo.get(player.id) ?? 0;
      const bestStreak = this.savedStats.bestStreak.get(player.id) ?? 0;
      const wavesSurvived = this.savedStats.wavesSurvived.get(player.id) ?? 0;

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
      const currentKills = this.savedStats.kills.get(pid) ?? 0;
      const newKills = currentKills + 1;
      this.savedStats.kills.set(pid, newKills);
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
      const best = this.savedStats.bestStreak.get(pid) ?? 0;
      if (combo > best) {
          this.savedStats.bestStreak.set(pid, combo);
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
        if (this.savedStats.countedAmmoBoxes.has(boxId)) return;
        this.savedStats.countedAmmoBoxes.add(boxId);
      }
      const stored = PersistenceManager.readAmmo(this.world, player);
      const current = Math.max(this.savedStats.ammo.get(player.id) ?? 0, stored);
      const newCount = current + 1;
      this.savedStats.ammo.set(player.id, newCount);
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
    const current = this.savedStats.ammo.get(player.id) ?? 0;
    const keep = Math.max(current, savedAmmo);
    this.savedStats.ammo.set(player.id, keep);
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

  private readJokeList(): string[] {
    return this.staffOrThrow().readJokeList();
  }

  private onJokeMenuOpen(data: { player: hz.Player, open: boolean }): void {
    this.staffOrThrow().onJokeMenuOpen(data);
  }

  private onJokeListEdit(data: { action: string, name: string, player: hz.Player }): void {
    this.staffOrThrow().onJokeListEdit(data);
  }

  private sendModList(names?: string[]): void {
    this.staffOrThrow().sendModList(names);
  }

  private onAdminModListRequest(data: { player: hz.Player }): void {
    this.staffOrThrow().onModListRequest(data);
  }

  private onAdminModListEdit(data: { player: hz.Player, action: string, name: string }): void {
    this.staffOrThrow().onModListEdit(data);
  }

  private isBlockedFromMatch(player: hz.Player): boolean {
    return this.holdOrThrow().isBlocked(player);
  }

  private blockedReason(player: hz.Player): string {
    return this.holdOrThrow().blockedReason(player);
  }

  private sendBlockedPlayerToHold(player: hz.Player, reason: string, announce: boolean = true): void {
    this.holdOrThrow().sendToHold(player, reason, announce);
  }

  private holdBlockedJoiner(player: hz.Player): void {
    this.holdOrThrow().holdBlockedJoiner(player);
  }

  private onAdminBanListRequest(data: { player: hz.Player }): void {
    this.holdOrThrow().onBanListRequest(data);
  }

  private onAdminPlayerBlock(data: { actor: hz.Player, name: string, action: string, duration?: string }): void {
    this.holdOrThrow().onPlayerBlock(data);
  }

  private sendJokeList(list: string[]): void {
    this.staffOrThrow().sendJokeList(list);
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
      this.speedOrThrow().armAdminBoost(player, data.immediate === true);
  }

  private clearSpeedArm(playerId: number): void {
      this.speedOrThrow().clearArm(playerId);
  }

  private clearSpeedTimer(playerId: number): void {
      this.speedOrThrow().clearTimer(playerId);
  }

  private clearAllSpeedTimers(): void {
      this.speedOrThrow().clearAll();
  }

  private startSpeedBoost(player: hz.Player, popup: string, durationMs: number = 120000, announce: boolean = true): void {
      this.speedOrThrow().startBoost(player, popup, durationMs, announce);
  }

  private applyMoveSpeed(player: hz.Player, boosted: boolean): void {
      this.speedOrThrow().applyMoveSpeed(player, boosted);
  }

  onPlayerHeadshot(data: { player: hz.Player }) {
      if (!this.isServer()) return;
      if (!this.playing) return;

      const pid = data.player.id;
      const current = this.savedStats.headshots.get(pid) ?? 0;
      const newCount = current + 1;
      this.savedStats.headshots.set(pid, newCount);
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
    // this.savedStats.kills.clear();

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
            const k = this.savedStats.kills.get(player.id) ?? 0;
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
        const currentHigh = this.savedStats.highestWave.get(player.id) ?? 0;
        if (playedThisMatch.has(player.id) && this.currentWave > currentHigh) {
            this.savedStats.highestWave.set(player.id, this.currentWave);
            this.sendPlayerStats(player);
        }
    });
    this.sendNetworkBroadcastEvent(Events.endGame, {});
    this.savedStats.countedAmmoBoxes.clear();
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
    this.savedStats.highestWave.set(player.id, 0);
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
        const survived = (this.savedStats.wavesSurvived.get(player.id) ?? 0) + 1;
        this.savedStats.wavesSurvived.set(player.id, survived);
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
                this.savedStats.kills.set(player.id, savedKills);
                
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
                this.savedStats.bestStreak.set(player.id, savedStreak);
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
                this.savedStats.wavesSurvived.set(player.id, savedWaves);
            }
        } catch(e) { console.warn("Failed to load waves survived", e); }
        
        try {
            // Use the full group:variable key format
            const savedHeadshots = this.world.persistentStorage.getPlayerVariable<number>(player, this.HEADSHOTS_KEY);
            if (savedHeadshots !== undefined && savedHeadshots !== null) {
                this.savedStats.headshots.set(player.id, savedHeadshots);
                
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
                this.savedStats.highestWave.set(player.id, savedWave);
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
    this.holdOrThrow().clearKick(player.id);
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
    this.savedStats.clearPlayer(player.id);
    setAlivePlayers(alivePlayers.filter(p => p.id !== player.id));
    alivePlayerIds.delete(player.id);
    this.initialPlayers = this.initialPlayers.filter(p => p.id !== player.id);
    this.staffOrThrow().clearPlayer(player.id);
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
