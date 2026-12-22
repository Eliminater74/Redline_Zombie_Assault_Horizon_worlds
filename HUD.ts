import * as hz from 'horizon/core';
import * as ui from 'horizon/ui';
import { Events } from 'Events';
import { GameConfig } from 'GameConfig';
import { CLOCK_ZONES, clockZoneAt, formatZoneTime, nextClockZone, zoneOffsetMinutes } from 'PlayerClock';
import { playerLookupMap } from 'GameState';
import { HUD_ProximitySensor } from './HUD_ProximitySensor';
import { HUD_KillFeed } from './HUD_KillFeed';
import { HUD_PlayerList } from './HUD_PlayerList';
import { HUD_PlayerStats } from './HUD_PlayerStats';
import { showCallout } from 'Callouts';
import { getBossTrait } from 'BossTraits';
import { HUD_AdminMenu, AdminMenuRow, AdminMenuTab } from 'HUD_AdminMenu';
import { AccessControl } from 'AccessControl';
import { bossNameForWave } from 'WaveManager';

/**
 * HUD COMPONENT (Optimized v2.1)
 *
 * Handles all UI rendering for the player including Health, Ammo, Wave info,
 * and notifications (Kill feed, Level ups).
 *
 * OPTIMIZATION NOTES:
 * - Uses strict subscription management to prevent memory leaks.
 * - Validates player references before async callbacks.
 * - Throttles frequent UI updates where applicable.
 */
export class HUD extends ui.UIComponent<typeof HUD> {

  static propsDefinition = {
    heart: { type: hz.PropTypes.Asset },
    bullet: { type: hz.PropTypes.Asset },
    // Optional. Plays a heartbeat for a player while a zombie is within 20 m.
    // Leave unassigned to keep the proximity sensor visual only.
    heartbeatSFX: { type: hz.PropTypes.Entity },
  };

  // ---------------------------------------------------------
  // UI BINDINGS
  // ---------------------------------------------------------
  health = new ui.Binding<number>(20);
  
  // Damage Flash Opacity (0 = invisible, 0.6 = red screen)
  damageAlpha = new ui.Binding<number>(0);
  lowHealthAlpha = new ui.Binding<number>(0); // Persistent tint for < 30% health

  totalAmmo = new ui.Binding<number>(180);
  magAmmo = new ui.Binding<number>(30);
  maxMag = new ui.Binding<number>(30);
  ammoWidth = new ui.Binding<string>('100%');
  
  wave = new ui.Binding<number>(1);
  waveScale = new ui.Binding<number>(1);
  waveLabel = new ui.Binding<string>('WAVE');
  bossName = new ui.Binding<string>('');
  // Short trait text under the boss name, for example HITS HARD.
  bossTrait = new ui.Binding<string>('');
  secondWindText = new ui.Binding<string>('');
  bossBarVisible = new ui.Binding<boolean>(false);
  bossHealthWidth = new ui.Binding<string>('100%');
  bossHealthLabel = new ui.Binding<string>('100%');
  bossHealthColor = new ui.Binding<string>('#55ff55');
  waveBorder = new ui.Binding<string>('#00e5ff');
  introVisible = new ui.Binding<boolean>(false);
  introTitle = new ui.Binding<string>('');
  introSub = new ui.Binding<string>('');
  introTrait = new ui.Binding<string>('');
  introBorder = new ui.Binding<string>('#00e5ff');

  // Game End Notification
  gameEndVisible = new ui.Binding<boolean>(false);
  gameEndTimer = new ui.Binding<number>(10);
  gameEndTriggeredBy = new ui.Binding<string>(''); 
  
  // Join Notification
  joinMsg = new ui.Binding<string>('');
  joinMsgVisible = new ui.Binding<boolean>(false);

  // Zombie Counter
  zombieCount = new ui.Binding<number>(0);
  zombieTotal = new ui.Binding<number>(1);
  zombiePercent = new ui.Binding<number>(0);
  waveTotal = new ui.Binding<number>(0); // Total zombies for this wave
  zombieText = new ui.Binding<string>('Zombies: 0 / 0'); // Combined display text
  zombieTextColor = new ui.Binding<string>('#ff6b6b');
  adminDebugText = new ui.Binding<string>('');
  adminDebugVisible = new ui.Binding<boolean>(false);
  /** Mods who turned the spawn overlay on from the admin menu. Default is off. */
  private adminDebugOnIds = new Set<number>();
  private adminCounts = { active: 0, loading: 0, pending: 0, toSpawn: 0 };
  // HEADSHOT INDICATOR - Shows "HEADSHOT! 3x" when landing a headshot
  headshotVisible = new ui.Binding<boolean>(false);
  headshotMultiplier = new ui.Binding<string>('2x');
  headshotScale = new ui.Binding<number>(1);
  headshotOpacity = new ui.Binding<number>(0); // For smooth visibility

  // COMBO INDICATOR - Shows "COMBO 3x!"
  comboVisible = new ui.Binding<boolean>(false);
  comboText = new ui.Binding<string>('');
  comboScale = new ui.Binding<number>(1);

  // TIMERS - time in the current wave and time since the HUD started.
  waveTimerText = new ui.Binding<string>('0:00');
  sessionTimerText = new ui.Binding<string>('0:00');
  // Speed boost countdown. Empty when no boost is active.
  speedTimerText = new ui.Binding<string>('');
  private waveStartedAt = Date.now();
  private lastWaveSeen = 0;
  private sessionStartedAt = new Map<number, number>();


  // PER-PLAYER STATE MAPS (Server Support)
  private lastHealthMap = new Map<number, number>();
  private maxMagMap = new Map<number, number>();
  // Speed boost end time per player (ms since epoch) and last text shown.
  private speedBoostEndsAt = new Map<number, number>();
  private lastSpeedText = new Map<number, string>();

  // MEMORY LEAK FIX: Track subscriptions per player
  // Stores cleanup functions for event listeners to ensure they are removed on player exit
  private playerSubs = new Map<number, { disconnect: () => void }[]>();

  // ---------------------------------------------------------
  // SUB-COMPONENTS
  // ---------------------------------------------------------
  private proximitySensor!: HUD_ProximitySensor;
  private killFeed!: HUD_KillFeed;
  private playerList!: HUD_PlayerList;
  private playerStats!: HUD_PlayerStats;

  // Clock. Each player has a zone index. 0 is US Eastern.
  clockTime = new ui.Binding<string>('');
  clockZone = new ui.Binding<string>('EASTERN');
  playerZones = new Map<number, number>();
  tzSaveWarned = false;
  private clockInterval: number | null = null;
  // HUD FREEZE DETECTION: Track last clock tick to detect stalled intervals.
  // If more than 3s pass without a tick, the interval has silently stalled —
  // the watchdog restarts it so the player doesn't have to leave and rejoin.
  private lastClockTick = 0;
  private clockWatchdog: number | null = null;

  // ADMIN MENU: opened by putting the left hand behind the head.
  private jokeMenu: HUD_AdminMenu | null = null;
  private jokeGestureInterval: number | null = null;
  /** Last hand-up state per player id, for edge detection. */
  private jokeGestureWasActive = new Map<number, boolean>();
  /** Last hand-up toggle time per player id (1 s debounce). */
  private lastJokeGestureToggle = new Map<number, number>();
  /** Player ids that have the admin menu open on their headset. */
  private jokeMenuOpenIds: number[] = [];
  /** First tap of a dangerous admin button, waiting for a confirm tap. */
  private adminMenuConfirm = new Map<number, { action: string, until: number }>();
  /** Last saved joke names from the server (lowercase). */
  private jokeSavedNames: string[] = [];

  // WAVE STATE (for headshot multiplier - Global is fine for Wave)
  private currentWave = 1;
  // HORIZON BUG WORKAROUND: Timer/Interval race conditions after destroy — store handle to cancel in dispose().
  private gameEndInterval: number | null = null;
  // Short HUD timers (damage flash, combo, headshot, join, wave pop). Cleared in dispose().
  private shortTimers: number[] = [];

  /** Tracked short timeout. Cancelled if the HUD is disposed before it fires. */
  private runLater(ms: number, fn: () => void): void {
    const t = this.async.setTimeout(() => {
      const idx = this.shortTimers.indexOf(t);
      if (idx > -1) this.shortTimers.splice(idx, 1);
      fn();
    }, ms);
    this.shortTimers.push(t);
  }

  // ---------------------------------------------------------
  // PRESTART
  // ---------------------------------------------------------
  preStart(): void {
    console.log("[HUD] Script Loaded v27.1.1");
    
    // Initialize Sub-Components if not already done
    if (!this.proximitySensor) this.proximitySensor = new HUD_ProximitySensor(this);
    if (!this.killFeed) this.killFeed = new HUD_KillFeed(this);
    if (!this.playerList) this.playerList = new HUD_PlayerList(this);
    if (!this.playerStats) this.playerStats = new HUD_PlayerStats(this);
    if (!this.jokeMenu) this.jokeMenu = new HUD_AdminMenu(this);

    // Global Events (Not player-specific)
    this.connectCodeBlockEvent(
      this.entity,
      hz.CodeBlockEvents.OnPlayerEnterWorld,
      player => this.onPlayerJoin(player)
    );

    // Network Events (Self-targeted usually, but good to have)
    this.connectNetworkEvent(this.entity, Events.viewHealth, this.viewHealth.bind(this));
    this.connectNetworkEvent(this.entity, Events.viewWave, this.viewWave.bind(this));
    this.connectNetworkBroadcastEvent(Events.viewBossHealth, this.viewBossHealth.bind(this));
    this.connectNetworkEvent(this.entity, Events.viewAmmo, this.viewAmmo.bind(this));
    
    this.killFeed.refreshKillCount();
    
    // Broadcast Events
    this.connectNetworkBroadcastEvent(Events.gameEnding, this.onGameEnding.bind(this));
    this.connectNetworkBroadcastEvent(Events.playerDied, this.onPlayerDied.bind(this));
    this.connectNetworkBroadcastEvent(Events.playerJoined, this.onPlayerJoined.bind(this));
    this.connectNetworkBroadcastEvent(Events.updateZombieCount, this.onUpdateZombieCount.bind(this));
    this.connectNetworkBroadcastEvent(Events.updatePlayerList, this.onUpdatePlayerList.bind(this));
    this.connectNetworkEvent(this.entity, Events.jokeListState, this.onJokeListState.bind(this));
    this.connectNetworkBroadcastEvent(Events.syncState, this.onSyncState.bind(this));
    this.connectNetworkEvent(this.entity, Events.viewSecondWind, this.viewSecondWind.bind(this));
    
    // Local Broadcasts (From other scripts on same client/server)
    this.connectLocalBroadcastEvent(Events.zombieProximity, this.onZombieProximity.bind(this));
    this.connectLocalBroadcastEvent(Events.playerHeadshot, (data) => this.onPlayerHeadshot(data.player));
    this.connectLocalBroadcastEvent(Events.cycleClockZone, (data) => this.cycleTimeZone(data.player));
    this.connectLocalBroadcastEvent(Events.adminMenuResult, this.onAdminMenuResult.bind(this));

    // HUD HEALTH: Listen for a refresh request (from player trigger, admin, or server watchdog).
    // Re-requests current state from the server to unstick stale HUD data without the
    // player having to leave and rejoin the world.

    // Important Cleanup Hook
    this.connectCodeBlockEvent(this.entity, hz.CodeBlockEvents.OnPlayerExitWorld, this.onPlayerExitWorld.bind(this));

    // Start the gesture poll here as well as in start(). A Custom UI script
    // still gets preStart even if a later start step fails.
    this.startJokeGesturePoll();
  }

  // ---------------------------------------------------------
  // START - Begin proximity checks automatically
  // ---------------------------------------------------------
  start(): void {
    // SAFETY: Attach listeners for all players already in the world (including self)
    // This fixes edge cases where script reloads or players join before script is ready.
    const players = this.world.getPlayers();
    players.forEach(p => this.onPlayerJoin(p));

    // HUD FREEZE DETECTION: Tick callback that tracks the last update time.
    // If the watchdog detects no tick for >3s it restarts the interval.
    // Each player sees the server clock shifted into their saved zone.
    const tick = () => {
      const now = Date.now();
      const players = this.world.getPlayers();
      for (let i = 0; i < players.length; i++) {
        const player = players[i];
        if (!player.isValidReference.get()) continue;
        this.pushClock(player, now);
        // Wave timer and session timer (throttled to this 1s tick).
        this.waveTimerText.set(this.formatElapsed(now - this.waveStartedAt), [player]);
        const sessionStart = this.sessionStartedAt.get(player.id) ?? now;
        this.sessionTimerText.set(this.formatElapsed(now - sessionStart), [player]);
        this.pushSpeedTimer(player, now);
      }
      this.lastClockTick = now;
      // Backup poll: Horizon can drop a setInterval, and the menu must still open.
      this.checkJokeGesture();
    };
    tick();
    this.clockInterval = this.async.setInterval(tick, 1000);

    // Watchdog: check every 5s that the clock is still ticking.
    // If the Horizon async scheduler silently drops the interval, this restarts it
    // so the player never needs to leave the world to fix a frozen HUD clock.
    this.clockWatchdog = this.async.setInterval(() => {
      if (Date.now() - this.lastClockTick > 3000) {
        console.warn("[HUD] Clock watchdog: interval stalled, restarting.");
        if (this.clockInterval !== null) {
          this.async.clearInterval(this.clockInterval);
          this.clockInterval = null;
        }
        tick();
        this.clockInterval = this.async.setInterval(tick, 1000);
      }
    }, 5000);

    // Joke list admin menu gesture: left hand behind the head.
    this.startJokeGesturePoll();
  }

  /** Poll the joke-menu gesture once. Safe to call from preStart and start. */
  private startJokeGesturePoll(): void {
    if (this.jokeGestureInterval !== null) return;
    this.jokeGestureInterval = this.async.setInterval(() => this.checkJokeGesture(), 100);
  }

  // ---------------------------------------------------------
  // CLEANUP
  // ---------------------------------------------------------
  dispose(): void {
    // HORIZON BUG WORKAROUND: Timer/Interval race conditions after destroy — cancel all timers in dispose().
    if (this.clockInterval !== null) {
      this.async.clearInterval(this.clockInterval);
      this.clockInterval = null;
    }
    if (this.clockWatchdog !== null) {
      this.async.clearInterval(this.clockWatchdog);
      this.clockWatchdog = null;
    }
    if (this.jokeGestureInterval !== null) {
      this.async.clearInterval(this.jokeGestureInterval);
      this.jokeGestureInterval = null;
    }
    if (this.gameEndInterval !== null) {
      this.async.clearInterval(this.gameEndInterval);
      this.gameEndInterval = null;
    }
    // Cancel short HUD timers so a disposed HUD cannot write to dead bindings.
    for (let i = 0; i < this.shortTimers.length; i++) {
      this.async.clearTimeout(this.shortTimers[i]);
    }
    this.shortTimers = [];

    // Clean up sub-components
    this.proximitySensor?.dispose();
    this.killFeed?.dispose();
    this.playerList?.dispose();
    this.playerStats?.dispose();

    // Clean up all player subscriptions
    this.playerSubs.forEach(subs => subs.forEach(s => s.disconnect()));
    this.playerSubs.clear();
  }

  // ---------------------------------------------------------
  // DELEGATES & HELPERS
  // ---------------------------------------------------------

  /**
   * Updates kill count for local player if applicable.
   * Delegated to HUD_KillFeed.
   */
  onUpdateKillCount(data: { count: number, player: hz.Player }) {
    const localPlayer = this.getLocalPlayer();
    if (localPlayer) {
        // Check ID match OR Name match (fallback for simulation ID shifts)
        const idMatch = String(localPlayer.id) === String(data.player.id);
        const nameMatch = localPlayer.name.get() === data.player.name.get();
        
        if (idMatch || nameMatch) {
            this.killFeed.onUpdateKillCount(data);
        }
    }
  }

  refreshKillCount() {
    if (this.killFeed) this.killFeed.refreshKillCount();
  }

  onUpdatePlayerList(data: { players: Array<{ name: string, status: string }> }) {
    this.playerList.onUpdatePlayerList(data);
    if (this.jokeMenuOpenIds.length === 0) return;
    let players: hz.Player[] = [];
    try { players = this.world.getPlayers(); } catch { return; }
    for (let i = 0; i < this.jokeMenuOpenIds.length; i++) {
      const id = this.jokeMenuOpenIds[i];
      for (let j = 0; j < players.length; j++) {
        try {
          if (players[j].id === id) {
            this.refreshJokeOnline(players[j]);
            break;
          }
        } catch {}
      }
    }
  }

  // ---------------------------------------------------------
  // PLAYER JOIN (Subscription Management)
  // ---------------------------------------------------------
  onPlayerJoin(player: hz.Player) {
    if (!player) return;

    // OPTIMIZATION: Idempotency Check
    // If we already have subs for this player, clean them up first to avoid duplicates.
    // This handles the case where start() calls this on existing players who might also
    // trigger OnPlayerEnterWorld.
    if (this.playerSubs.has(player.id)) {
        this.onPlayerExitWorld(player);
    }

    // Start proximity check loop for this player
    this.proximitySensor.startPlayerProximityCheck(player);
    this.playerZones.set(player.id, this.loadTimeZone(player));
    this.sessionStartedAt.set(player.id, Date.now());
    this.pushClock(player, Date.now());
    this.pushAdminOverlay(player);

    // Register all network event listeners for this specific player
    // These will be automatically cleaned up on exit via registerPlayerSubscription

    // 1. Ammo Update
    const sub1 = this.connectNetworkEvent(
      player,
      Events.viewAmmo,
      (data: { ammo: number; totalAmmo: number; maxMag?: number }) => {
        this.viewAmmo({ ammo: data.ammo, totalAmmo: data.totalAmmo, maxMag: data.maxMag, player });
      }
    );
    this.registerPlayerSubscription(player, sub1);

    // 2. Health Update
    const sub2 = this.connectNetworkEvent(
      player,
      Events.viewHealth,
      (data: { health: number }) => {
        this.viewHealth({ health: data.health, player });
      }
    );
    this.registerPlayerSubscription(player, sub2);

    // 3. Wave Update
    const sub3 = this.connectNetworkEvent(
      player,
      Events.viewWave,
      (data: { wave: number, bossName: string }) => {
        this.viewWave(data);
      }
    );
    this.registerPlayerSubscription(player, sub3);
    
    // 4. Combo Update
    const sub4 = this.connectNetworkEvent(
      player,
      Events.playerCombo,
      (data: { multiplier: number, count: number }) => {
        this.onPlayerCombo(data, player);
      }
    );
    this.registerPlayerSubscription(player, sub4);
    
    // 5. Stats Panel Update
    const sub5 = this.connectNetworkEvent(
      player,
      Events.viewPlayerStats,
      (data: { visits: number, highestWave: number, kills: number, headshots: number, ammo: number, bestStreak: number, wavesSurvived: number }) => {
         this.playerStats.onUpdatePlayerStats(data, player);
         // Sync legacy kill counter
         this.killFeed.onUpdateKillCount({ count: data.kills, player: player });
      }
    );
    this.registerPlayerSubscription(player, sub5);

    // 6. Level System Events (Delegated)
    this.playerStats.setupPlayerLevelEvents(player);

    // 7. Accuracy Update (this game's shots and hits)
    const sub6 = this.connectNetworkEvent(
      player,
      Events.viewAccuracy,
      (data: { shots: number, hits: number, player: hz.Player }) => {
        this.playerStats.onUpdateAccuracy(data.shots, data.hits, player);
      }
    );
    this.registerPlayerSubscription(player, sub6);

    // 8. Speed boost timer (server says when a boost starts and how long it lasts)
    const sub7 = this.connectNetworkEvent(
      player,
      Events.applySpeedBoost,
      (data: { boosted: boolean, seconds?: number }) => {
        if (data.boosted && data.seconds && data.seconds > 0) {
          this.speedBoostEndsAt.set(player.id, Date.now() + data.seconds * 1000);
        } else {
          this.speedBoostEndsAt.delete(player.id);
        }
        this.pushSpeedTimer(player, Date.now());
      }
    );
    this.registerPlayerSubscription(player, sub7);

    // 9. Joke list, sent only to this player when they are a mod with the menu open.
    const sub8 = this.connectNetworkEvent(
      player,
      Events.jokeListState,
      (data: { names: string[] }) => {
        this.onJokeListState(data);
      }
    );
    this.registerPlayerSubscription(player, sub8);
  }

  /** Shows SPEED m:ss over the HUD clock while a boost is active. */
  private pushSpeedTimer(player: hz.Player, now: number): void {
    const endsAt = this.speedBoostEndsAt.get(player.id);
    let text = '';
    if (endsAt !== undefined) {
      const left = Math.ceil((endsAt - now) / 1000);
      if (left > 0) {
        const m = Math.floor(left / 60);
        const s = left % 60;
        text = 'SPEED ' + m + ':' + (s < 10 ? '0' + s : s);
      } else {
        this.speedBoostEndsAt.delete(player.id);
      }
    }
    if (this.lastSpeedText.get(player.id) === text) return;
    this.lastSpeedText.set(player.id, text);
    this.speedTimerText.set(text, [player]);
  }

  // ---------------------------------------------------------
  // PLAYER EXIT (Cleanup)
  // ---------------------------------------------------------
  onPlayerExitWorld(player: hz.Player) {
    if (!player) return;
    
    // 1. Stop Proximity Check
    this.proximitySensor.stopPlayerProximityCheck(player);
    this.playerStats?.clearPlayerTimers(player);

    // 2. Disconnect all events
    this.jokeGestureWasActive.delete(player.id);
    this.lastJokeGestureToggle.delete(player.id);
    this.adminDebugOnIds.delete(player.id);
    const jokeIdx = this.jokeMenuOpenIds.indexOf(player.id);
    if (jokeIdx !== -1) this.closeAdminMenu(player);
    this.adminMenuConfirm.delete(player.id);
    this.lastJokeMenuPress.delete(player.id);
    const subs = this.playerSubs.get(player.id);
    if (subs) {
        subs.forEach(s => s.disconnect());
        this.playerSubs.delete(player.id);
    }

    // 3. Clear State Maps
    this.lastHealthMap.delete(player.id);
    this.maxMagMap.delete(player.id);
    this.playerZones.delete(player.id);
    this.sessionStartedAt.delete(player.id);
    this.speedBoostEndsAt.delete(player.id);
    this.lastSpeedText.delete(player.id);
  }

  /**
   * Registers a subscription to be cleaned up when the player leaves.
   */
  registerPlayerSubscription(player: hz.Player, sub: { disconnect: () => void }) {
      if (!sub) return;
      if (!this.playerSubs.has(player.id)) {
          this.playerSubs.set(player.id, []);
      }
      this.playerSubs.get(player.id)!.push(sub);
  }

  // ---------------------------------------------------------
  // HEALTH UPDATE (With Damage Flash!)
  // ---------------------------------------------------------
  viewHealth(data: { health: number; player: hz.Player }) {
    // Validate player exists before updating
    if (!data.player || !data.player.isValidReference.get()) return;

    const lastHealth = this.lastHealthMap.get(data.player.id) ?? 20;
    
    // Trigger flash if taking damage
    if (data.health < lastHealth) {
      this.triggerDamageFlash(data.player);
    }
    
    // Low Health Warning Tint. Max health is 20. 30% of that is 6 HP.
    // The old check used <= 30, which is above the max, so the red tint never turned off.
    if (data.health <= 6) {
        this.lowHealthAlpha.set(0.3, [data.player]);
    } else {
        this.lowHealthAlpha.set(0.0, [data.player]);
    }

    this.lastHealthMap.set(data.player.id, data.health);
    this.health.set(data.health, [data.player]);
    
    // Update Proximity Sensor visibility based on health
    this.proximitySensor.onHealthChanged(data.health, data.player);
  }

  triggerDamageFlash(player: hz.Player) {
    // Validate reference for async safety
    if (!player.isValidReference.get()) return;

    this.damageAlpha.set(0.6, [player]);
    this.runLater(150, () => {
      // Re-validate inside timeout
      if (player && player.isValidReference.get()) {
        this.damageAlpha.set(0.0, [player]);
      }
    });
  }

  // ---------------------------------------------------------
  // AMMO UPDATE
  // ---------------------------------------------------------
  viewAmmo(data: { ammo: number; totalAmmo: number; maxMag?: number; player: hz.Player }) {
    if (!data.player || !data.player.isValidReference.get()) return;

    this.magAmmo.set(data.ammo, [data.player]);
    this.totalAmmo.set(data.totalAmmo, [data.player]);

    let maxMag = this.maxMagMap.get(data.player.id) ?? 30;
    if (data.maxMag !== undefined) {
      maxMag = data.maxMag;
      this.maxMagMap.set(data.player.id, maxMag);
      this.maxMag.set(data.maxMag, [data.player]);
    }

    // Calculate percentage for progress bar
    const percent = Math.max(0, Math.min(100, (data.ammo / maxMag) * 100));
    this.ammoWidth.set(`${percent}%`, [data.player]);
  }

  // ---------------------------------------------------------
  // WAVE UPDATE (With "Pop" Animation!)
  // ---------------------------------------------------------
  onSyncState(data: { wave: number, isPlaying: boolean }) {
    if (!data.isPlaying) {
      this.introVisible.set(false);
      return;
    }
    this.viewWave({ wave: data.wave, bossName: bossNameForWave(data.wave) });
  }

  viewWave(data: { wave: number, bossName: string }) {
    this.currentWave = data.wave; // Synced with server
    if (data.wave !== this.lastWaveSeen) {
      this.lastWaveSeen = data.wave;
      this.waveStartedAt = Date.now();
      this.showWaveIntro(data.wave, data.bossName);
    }
    this.wave.set(data.wave);
    const boss = data.bossName;
    this.bossName.set(boss);
    this.bossTrait.set(boss ? getBossTrait(boss).label : '');
    this.waveLabel.set(boss ? 'BOSS' : 'WAVE');
    this.refreshAdminOverlay();
    this.refreshOpenAdminMatchLines();
    this.waveBorder.set(boss ? '#ff4444' : '#00e5ff');
    if (!boss) this.bossBarVisible.set(false);
    this.waveScale.set(1.5);
    this.runLater(300, () => {
      this.waveScale.set(1.0);
    });
  }

  /** Big card at the start of a wave. Boss waves also show the name and trait. */
  private showWaveIntro(wave: number, bossName: string): void {
    const boss = bossName ?? '';
    this.introTitle.set(boss ? 'BOSS WAVE ' + wave : 'WAVE ' + wave);
    this.introSub.set(boss);
    this.introTrait.set(boss ? getBossTrait(boss).label : '');
    this.introBorder.set(boss ? '#ff4444' : '#00e5ff');
    this.introVisible.set(true);
    this.runLater(3200, () => {
      this.introVisible.set(false);
    });
  }

  viewSecondWind(data: { text: string, player: hz.Player }) {
    if (!data.player) return;
    this.secondWindText.set(data.text ?? '', [data.player]);
  }
  
  viewBossHealth(data: { percent: number, visible: boolean }) {
    if (!data.visible) {
      this.bossBarVisible.set(false);
      return;
    }
    const step = Math.max(0, Math.min(100, Math.round(data.percent / 5) * 5));
    this.bossHealthWidth.set(`${step}%`);
    this.bossHealthLabel.set(`${step}%`);
    let color = '#ff4444';
    if (step > 75) color = '#55ff55';
    else if (step > 50) color = '#d4ff55';
    else if (step > 30) color = '#ffcc55';
    else if (step > 15) color = '#ff8844';
    this.bossHealthColor.set(color);
    this.bossBarVisible.set(true);
  }

  // ---------------------------------------------------------
  onPlayerCombo(data: { multiplier: number, count: number }, player: hz.Player) {
      if (!player) return;
      
      this.comboText.set(`COMBO ${data.multiplier}x!`, [player]);
      this.comboVisible.set(true, [player]);
      this.comboScale.set(1.5, [player]);
      
      this.runLater(150, () => {
          if (player.isValidReference.get()) {
              this.comboScale.set(1.0, [player]);
          }
      });
      
      this.runLater(2000, () => {
          if (player.isValidReference.get()) {
              this.comboVisible.set(false, [player]);
          }
      });
  }

  // ---------------------------------------------------------
  // GAME ENDING NOTIFICATION
  // ---------------------------------------------------------
  onGameEnding(data: { seconds: number, triggeredBy: string }) {
    // HORIZON BUG WORKAROUND: Timer/Interval race conditions — cancel any existing interval before starting a new one.
    if (this.gameEndInterval !== null) {
      this.async.clearInterval(this.gameEndInterval);
      this.gameEndInterval = null;
    }

    this.introVisible.set(false);
    this.gameEndVisible.set(true);
    this.gameEndTriggeredBy.set(data.triggeredBy);
    this.gameEndTimer.set(data.seconds);

    let localSeconds = data.seconds;
    this.gameEndInterval = this.async.setInterval(() => {
      localSeconds--;
      this.gameEndTimer.set(localSeconds);
      if (localSeconds <= 0) {
        if (this.gameEndInterval !== null) {
          this.async.clearInterval(this.gameEndInterval);
          this.gameEndInterval = null;
        }
        this.gameEndVisible.set(false);
      }
    }, 1000);
  }

  // ---------------------------------------------------------
  // DEATH NOTIFICATION DELEGATE
  // ---------------------------------------------------------
  onPlayerDied(data: { name: string }) {
    this.killFeed.onPlayerDied(data);
  }

  // ---------------------------------------------------------
  // ZOMBIE COUNTER
  // ---------------------------------------------------------
  onUpdateZombieCount(data: { count: number, total: number, waveTotal: number, remaining: number, loading: number, pending: number, toSpawn: number }) {
    const active = Math.max(0, data.count);
    const unresolved = Math.max(0, data.remaining);
    const totalLeft = active + unresolved;
    const waveSize = Math.max(1, data.waveTotal > 0 ? data.waveTotal : Math.max(totalLeft, data.total));
    const isWaveStartSpawn = active === 0 && totalLeft > 0 && totalLeft === waveSize;
    const loading = Math.max(0, data.loading);

    this.zombieCount.set(active);
    this.zombieTotal.set(totalLeft);
    this.waveTotal.set(waveSize);
    let line = `Zombies: ${active} / ${totalLeft}`;
    let lineColor = '#ff6b6b';
    if (loading > 0 && active === 0) {
      line = 'Waking up...';
      lineColor = '#67e8ff';
    } else if (isWaveStartSpawn) {
      line = 'Waking up...';
      lineColor = '#67e8ff';
    } else if (unresolved > 0) {
      line = `Incoming: ${active} / ${totalLeft}`;
      lineColor = '#ffb020';
    } else if (active === 1 && totalLeft === 1) {
      line = 'LAST ONE';
      lineColor = '#ffe08a';
    }
    this.zombieText.set(line);
    this.zombieTextColor.set(lineColor);
    this.adminCounts = {
      active,
      loading,
      pending: Math.max(0, data.pending),
      toSpawn: Math.max(0, data.toSpawn),
    };
    this.refreshAdminOverlay();
    
    // Progress bar shows zombies left vs wave total
    this.zombiePercent.set(Math.max(0, Math.min(1, totalLeft / waveSize)));
    this.refreshOpenAdminMatchLines();
  }

  private pushAdminOverlay(player: hz.Player): void {
    let allowed = false;
    try { allowed = this.canUseAdminMenu(player); } catch { allowed = false; }
    const show = allowed && this.adminDebugOnIds.has(player.id);
    this.adminDebugVisible.set(show, [player]);
    if (!show) {
      this.adminDebugText.set('', [player]);
      return;
    }
    const c = this.adminCounts;
    this.adminDebugText.set(
      `W${this.currentWave} A:${c.active} L:${c.loading} P:${c.pending} Q:${c.toSpawn}`,
      [player]
    );
  }

  private lastJokeMenuPress = new Map<number, number>();

  /** onClick and onPress can both fire for one tap. Keep the second one from undoing the first. */
  private jokeMenuPressOnce(player: hz.Player): boolean {
    const now = Date.now();
    const last = this.lastJokeMenuPress.get(player.id) ?? 0;
    if (now - last < 250) return false;
    this.lastJokeMenuPress.set(player.id, now);
    return true;
  }

  /** Admin menu DEBUG button. Only admins and mods can turn the spawn overlay on or off. */
  jokeMenuToggleDebug(player: hz.Player): void {
    if (!this.jokeMenuPressOnce(player)) return;
    let allowed = false;
    try { allowed = this.canUseAdminMenu(player); } catch { allowed = false; }
    if (!allowed) return;
    if (this.adminDebugOnIds.has(player.id)) this.adminDebugOnIds.delete(player.id);
    else this.adminDebugOnIds.add(player.id);
    this.pushAdminOverlay(player);
    if (this.jokeMenu) {
      const on = this.adminDebugOnIds.has(player.id);
      this.jokeMenu.debugLabel.set(on ? 'DEBUG ON' : 'DEBUG OFF', [player]);
      this.jokeMenu.status.set(on ? 'Spawn counts on' : 'Spawn counts off', [player]);
    }
  }

  private refreshAdminOverlay(): void {
    const players = this.world.getPlayers();
    for (let i = 0; i < players.length; i++) {
      this.pushAdminOverlay(players[i]);
    }
  }

  // ---------------------------------------------------------
  // JOIN NOTIFICATION
  // ---------------------------------------------------------
  onPlayerJoined(data: { name: string }) {
    this.joinMsg.set(`${data.name}\nJoined the Game!`);
    this.joinMsgVisible.set(true);
    this.runLater(4000, () => {
      this.joinMsgVisible.set(false);
    });
  }

  // ---------------------------------------------------------
  // ---------------------------------------------------------
  // HEADSHOT INDICATOR
  // ---------------------------------------------------------
  // Now called via LocalBroadCast - MUST use player scope
  onPlayerHeadshot(player: hz.Player) {
    if (!player || !player.isValidReference.get()) return;
    
    // Keep this label in step with the damage multiplier in Zombie.hitZombie.
    // The old HUD stopped at 4x from wave 8, while shots were already 5x-7x.
    const currentWave = this.currentWave;
    let mult = '2x';
    if (currentWave >= 40) mult = '7x';
    else if (currentWave >= 30) mult = '6x';
    else if (currentWave >= 20) mult = '5x';
    else if (currentWave >= 10) mult = '4x';
    else if (currentWave >= 4) mult = '3x';
    
    // Show headshot indicator (Scoped to player)
    this.headshotMultiplier.set(mult, [player]);
    this.headshotVisible.set(true, [player]);
    this.headshotOpacity.set(1, [player]); // Make visible
    
    // Pop animation
    this.headshotScale.set(1.5, [player]);
    this.runLater(100, () => {
      if (player.isValidReference.get()) {
        this.headshotScale.set(1.0, [player]);
      }
    });
    
    // Hide after 1 second
    this.runLater(1000, () => {
      if (player.isValidReference.get()) {
        this.headshotVisible.set(false, [player]);
        this.headshotOpacity.set(0, [player]); // Hide
      }
    });
  }

  // ---------------------------------------------------------
  // PROXIMITY WARNING SYSTEM (Forward to Sub-Component)
  // ---------------------------------------------------------
  
  /**
   * Gets the local player safely, with fallback for script reload scenarios.
   * Made public-ish (available to sub-components via 'this')
   */
  private _cachedLocalPlayer: hz.Player | null = null;

  getLocalPlayer(): hz.Player | null {
    if (this._cachedLocalPlayer && this._cachedLocalPlayer.isValidReference.get()) {
        return this._cachedLocalPlayer;
    }

    const localPlayer = this.world.getLocalPlayer();
    if (localPlayer && localPlayer.isValidReference.get()) {
        this._cachedLocalPlayer = localPlayer;
        return localPlayer;
    }
    return null;
  }

  /**
   * Handles zombie proximity events.
   * DELEGATED to HUD_ProximitySensor.ts
   */
  onZombieProximity(data: { dist: number, pos: { x: number, y: number, z: number }, id?: string, targetId?: string }) {
      // SERVER-SIDE PLAYER RESOLUTION
      if (!data.targetId) return;

      const playerId = Number(data.targetId);
      const player = Number.isNaN(playerId)
        ? null
        : (playerLookupMap.get(playerId) ?? this.world.getPlayers().find(p => p.id === playerId) ?? null);
      if (player) {
           this.proximitySensor.onZombieProximity(data, player);
      }
  }

  // ---------------------------------------------------------
  // ROOT UI
  // ---------------------------------------------------------
  private isPhone(): boolean {
    try {
      const local = this.world.getLocalPlayer();
      return !!local && local.deviceType.get() === hz.PlayerDeviceType.Mobile;
    } catch {
      return false;
    }
  }

  initializeUI(): ui.UINode {
    // FIX: Initialize sensor here just in case initUI runs first
    if (!this.proximitySensor) this.proximitySensor = new HUD_ProximitySensor(this);
    if (!this.killFeed) this.killFeed = new HUD_KillFeed(this);
    if (!this.playerList) this.playerList = new HUD_PlayerList(this);
    if (!this.playerStats) this.playerStats = new HUD_PlayerStats(this);
    if (!this.jokeMenu) this.jokeMenu = new HUD_AdminMenu(this);

    // Phone clients draw a joystick on the bottom left and action buttons on
    // the bottom right, on top of this panel. Lift those HUD pieces.
    const phone = this.isPhone();

    return ui.View({
      children: [
        this.damageOverlay(),
        this.playerList.createView(),
        this.healthView(phone),
        this.zombieCounterView(),
        this.ammoView(phone),
        this.killFeed.createKillCounterView(phone),
        this.waveView(),
        this.waveIntroCard(),
        this.proximitySensor.createView(), // DELEGATED VIEW
        this.killFeed.createDeathNotificationView(),
        this.joinNotificationOverlay(),
        this.headshotIndicatorView(),
        this.comboIndicatorView(),
        this.playerStats.createView(),
        this.clockView(phone),
        ...(phone ? [this.crosshairView()] : []),
        this.gameEndingOverlay(),
        this.jokeMenu.createView(),
      ],
      style: {
        width: '100%',
        height: '100%',
      }
    });
  }

  // =========================================================
  // ADMIN MENU (admins and mods only)
  // =========================================================

  private canUseAdminMenu(player: hz.Player): boolean {
    try {
      if (AccessControl.hasAccess(player)) return true;
    } catch {}
    try {
      return GameConfig.isModerator(player.name.get());
    } catch {
      return false;
    }
  }

  /**
   * Polls every player's left hand.
   * Left hand behind the head toggles the menu for that player only.
   * Runs on the server, so it must loop over all players, not getLocalPlayer().
   */
  private checkJokeGesture(): void {
    if (!this.jokeMenu) return;
    let players: hz.Player[] = [];
    try { players = this.world.getPlayers(); } catch { return; }
    let serverId = -1;
    try { serverId = this.world.getServerPlayer().id; } catch {}
    const now = Date.now();
    for (let i = 0; i < players.length; i++) {
      const p = players[i];
      try { if (!p || p.id === serverId || !p.isValidReference.get()) continue; } catch { continue; }
      let allowed = false;
      try { allowed = this.canUseAdminMenu(p); } catch { allowed = false; }
      if (!allowed) { this.jokeGestureWasActive.delete(p.id); continue; }
      let active = false;
      try { active = this.isJokeMenuGesture(p); } catch { active = false; }
      const wasActive = this.jokeGestureWasActive.get(p.id) ?? false;
      const lastToggle = this.lastJokeGestureToggle.get(p.id) ?? 0;
      if (active && !wasActive && now - lastToggle >= 800) {
        this.lastJokeGestureToggle.set(p.id, now);
        this.toggleJokeMenu(p);
      }
      this.jokeGestureWasActive.set(p.id, active);
    }
  }

  /**
   * True when the left hand is behind the head.
   * Uses the head axes so looking around does not break the pose.
   * Horizon is left-handed, so forward cross up is the player's left.
   */
  private isJokeMenuGesture(p: hz.Player): boolean {
    const head = p.head.position.get();
    const hand = p.leftHand.position.get();
    const dx = hand.x - head.x;
    const dy = hand.y - head.y;
    const dz = hand.z - head.z;
    const distSq = dx * dx + dy * dy + dz * dz;
    // Hand stays near the head. Resting hands sit farther away than this.
    if (distSq < 0.04 * 0.04 || distSq > 0.75 * 0.75) return false;

    let forward = p.forward.get();
    let up = p.up.get();
    try {
      const headFwd = p.head.forward.get();
      const headUp = p.head.up.get();
      const fwdLenSq = headFwd.x * headFwd.x + headFwd.y * headFwd.y + headFwd.z * headFwd.z;
      if (fwdLenSq > 0.01) {
        forward = headFwd;
        up = headUp;
      }
    } catch { /* head pose is not available on this machine */ }

    const behind = -(dx * forward.x + dy * forward.y + dz * forward.z);
    // Left hand behind the head. 4 cm past the head center is enough.
    if (behind < 0.04) return false;

    const alongUp = dx * up.x + dy * up.y + dz * up.z;
    if (alongUp < -0.32 || alongUp > 0.30) return false;

    // Left hand usually sits on the left or the center-back. Reject only a clear right-side pose.
    const leftX = forward.y * up.z - forward.z * up.y;
    const leftY = forward.z * up.x - forward.x * up.z;
    const leftZ = forward.x * up.y - forward.y * up.x;
    const left = dx * leftX + dy * leftY + dz * leftZ;
    return left >= -0.12;
  }

  private toggleJokeMenu(player: hz.Player): void {
    if (!this.jokeMenu) return;
    if (this.jokeMenuOpenIds.indexOf(player.id) !== -1) {
      this.closeAdminMenu(player);
      return;
    }
    this.jokeMenuOpenIds.push(player.id);
    this.playerStats.statsVisible.set(false, [player]);
    this.jokeMenu.visible.set(true, [player]);
    this.jokeMenu.tab.set('match', [player]);
    this.jokeMenu.status.set('', [player]);
    this.jokeMenu.debugLabel.set(this.adminDebugOnIds.has(player.id) ? 'DEBUG ON' : 'DEBUG OFF', [player]);
    this.jokeMenu.saved.set([], [player]);
    this.jokeMenu.online.set([], [player]);
    this.refreshAdminMatchLine(player);
    this.refreshJokeOnline(player);
    try { showCallout(this.world, player, "ADMIN MENU", 2, 'info'); } catch {}
    try { this.sendLocalBroadcastEvent(Events.jokeMenuOpen, { player, open: true }); } catch {}
    try { this.sendLocalBroadcastEvent(Events.jokeListEdit, { action: 'refresh', name: '', player }); } catch {}
  }

  /** Called by the menu CLOSE button. */
  jokeMenuClose(player: hz.Player): void {
    if (!this.jokeMenuPressOnce(player)) return;
    this.closeAdminMenu(player);
  }

  private closeAdminMenu(player: hz.Player): void {
    const idx = this.jokeMenuOpenIds.indexOf(player.id);
    if (idx !== -1) this.jokeMenuOpenIds.splice(idx, 1);
    this.adminMenuConfirm.delete(player.id);
    if (!this.jokeMenu) return;
    this.jokeMenu.visible.set(false, [player]);
    this.playerStats.statsVisible.set(true, [player]);
    this.jokeMenu.online.set([], [player]);
    this.jokeMenu.saved.set([], [player]);
    this.jokeMenu.status.set('', [player]);
    try { this.sendLocalBroadcastEvent(Events.jokeMenuOpen, { player, open: false }); } catch {}
  }

  /** Called by the MATCH / ME / PLAYERS / JOKES / TOOLS tabs. */
  adminMenuSetTab(player: hz.Player, tab: AdminMenuTab): void {
    if (!this.jokeMenuPressOnce(player)) return;
    if (!this.canUseAdminMenu(player) || !this.jokeMenu) return;
    if (this.jokeMenuOpenIds.indexOf(player.id) === -1) return;
    this.jokeMenu.tab.set(tab, [player]);
    this.jokeMenu.status.set('', [player]);
    if (tab === 'players' || tab === 'jokes') this.refreshJokeOnline(player);
    if (tab === 'match') this.refreshAdminMatchLine(player);
  }

  /** Called by the admin action buttons. Dangerous actions need a second tap. */
  adminMenuAction(player: hz.Player, action: string, targetWave: number = 0): void {
    if (!this.jokeMenuPressOnce(player)) return;
    if (!this.canUseAdminMenu(player) || !this.jokeMenu) return;
    if (this.jokeMenuOpenIds.indexOf(player.id) === -1) return;

    const needsConfirm = action === 'endGame' || action === 'resetMatch' || action === 'globalReset'
      || action === 'resetSavedWave' || action === 'resetKills' || action === 'resetHeadshots';
    if (needsConfirm) {
      const pending = this.adminMenuConfirm.get(player.id);
      const now = Date.now();
      if (!pending || pending.action !== action || now > pending.until) {
        this.adminMenuConfirm.set(player.id, { action, until: now + 4000 });
        this.jokeMenu.status.set('Tap again to confirm', [player]);
        return;
      }
      this.adminMenuConfirm.delete(player.id);
    }

    this.jokeMenu.status.set('Working...', [player]);
    try {
      this.sendLocalBroadcastEvent(Events.adminMenuAction, { player, action, targetWave });
    } catch {}
  }

  private onAdminMenuResult(data: { player: hz.Player, text: string }): void {
    if (!this.jokeMenu || !data || !data.player) return;
    if (this.jokeMenuOpenIds.indexOf(data.player.id) === -1) return;
    this.jokeMenu.status.set(data.text || '', [data.player]);
    this.refreshAdminMatchLine(data.player);
  }

  private refreshAdminMatchLine(player: hz.Player): void {
    if (!this.jokeMenu) return;
    const c = this.adminCounts;
    this.jokeMenu.matchLine.set(
      `Wave ${this.currentWave}   Zombies ${c.active} live, ${c.toSpawn} left to spawn`,
      [player]
    );
  }

  private refreshOpenAdminMatchLines(): void {
    if (!this.jokeMenu || this.jokeMenuOpenIds.length === 0) return;
    let players: hz.Player[] = [];
    try { players = this.world.getPlayers(); } catch { return; }
    for (let i = 0; i < this.jokeMenuOpenIds.length; i++) {
      const id = this.jokeMenuOpenIds[i];
      for (let j = 0; j < players.length; j++) {
        try {
          if (players[j].id === id) {
            this.refreshAdminMatchLine(players[j]);
            break;
          }
        } catch {}
      }
    }
  }

  /** Called by the menu ADD / REMOVE buttons. */
  jokeMenuRequest(player: hz.Player, action: string, name: string): void {
    if (!this.jokeMenuPressOnce(player)) return;
    let allowed = false;
    try { allowed = this.canUseAdminMenu(player); } catch { allowed = false; }
    if (!allowed) return;
    if (this.jokeMenu) {
      let status = 'Removing ' + name + '...';
      if (action === 'add') status = 'Adding ' + name + '...';
      else if (action === 'lobby') status = 'Sending ' + name + ' to lobby...';
      else if (action === 'down') status = 'Downing ' + name + '...';
      this.jokeMenu.status.set(status, [player]);
    }
    try { this.sendLocalBroadcastEvent(Events.jokeListEdit, { action, name, player }); } catch {}
  }

  private refreshJokeOnline(player: hz.Player): void {
    if (!this.jokeMenu) return;
    const rows: AdminMenuRow[] = [];
    let serverId = -1;
    try { serverId = this.world.getServerPlayer().id; } catch {}
    try {
      this.world.getPlayers().forEach(p => {
        try {
          if (!p || p.id === serverId) return;
          const name = p.name.get();
          if (!name) return;
          rows.push({ name, onList: this.jokeSavedNames.indexOf(name.toLowerCase()) !== -1 });
        } catch {}
      });
    } catch {}
    rows.sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
    this.jokeMenu.online.set(rows, [player]);
  }

  /** Saved joke list from the server. Redraws every open menu on this HUD. */
  private onJokeListState(data: { names: string[] }): void {
    this.jokeSavedNames = Array.isArray(data.names) ? data.names.slice() : [];
    if (!this.jokeMenu || this.jokeMenuOpenIds.length === 0) return;
    let players: hz.Player[] = [];
    try { players = this.world.getPlayers(); } catch {}
    for (let i = 0; i < this.jokeMenuOpenIds.length; i++) {
      const id = this.jokeMenuOpenIds[i];
      let p: hz.Player | null = null;
      for (let j = 0; j < players.length; j++) {
        try { if (players[j].id === id) { p = players[j]; break; } } catch {}
      }
      if (!p) continue;
      this.jokeMenu.saved.set(this.jokeSavedNames.slice(), [p]);
      this.refreshJokeOnline(p);
    }
  }

  // Red flash overlay (Fixed to avoid nested Binding type error)
  damageOverlay() {
    return ui.View({
      children: [
        ui.View({
          style: {
            position: 'absolute', width: '100%', height: '100%',
            backgroundColor: this.damageAlpha.derive(a => `rgba(255, 0, 0, ${a})`)
          }
        }),
        ui.View({
          style: {
            position: 'absolute', width: '100%', height: '100%',
            backgroundColor: this.lowHealthAlpha.derive(a => `rgba(255, 0, 0, ${a})`)
          }
        })
      ],
      style: {
        position: 'absolute',
        width: '100%',
        height: '100%',
      }
    });
  }

  // =========================================================
  // MOBILE CROSSHAIR
  // =========================================================
  // Phone players aim with the camera and have no controller pointer.
  // A small white cross in the center shows where the shot goes.
  crosshairView() {
    const bar = (style: any) => ui.View({
      style: {
        position: 'absolute',
        backgroundColor: '#ffffff',
        opacity: 0.85,
        ...style,
      }
    });
    return ui.View({
      children: [
        // Center dot
        bar({ width: 6, height: 6, left: '50%', top: '50%', marginLeft: -3, marginTop: -3, borderRadius: 3 }),
        // Top and bottom ticks
        bar({ width: 3, height: 14, left: '50%', top: '50%', marginLeft: -1.5, marginTop: -26 }),
        bar({ width: 3, height: 14, left: '50%', top: '50%', marginLeft: -1.5, marginTop: 12 }),
        // Left and right ticks
        bar({ width: 14, height: 3, left: '50%', top: '50%', marginLeft: -26, marginTop: -1.5 }),
        bar({ width: 14, height: 3, left: '50%', top: '50%', marginLeft: 12, marginTop: -1.5 }),
      ],
      style: {
        position: 'absolute',
        width: '100%',
        height: '100%',
      }
    });
  }

  // =========================================================
  // HEALTH BAR UI
  // =========================================================
  healthView(phone: boolean = false) {
    return ui.View({
      children: [this.bar(), this.heartImage()],
      style: {
        bottom: phone ? '12%' : 0,
        left: '50%',
        layoutOrigin: [0.5, 0],
        width: phone ? '46%' : '34%',
        height: 128,
        position: 'absolute',
      }
    });
  }

  heartImage() {
    return ui.Image({
      source: ui.ImageSource.fromTextureAsset(this.props.heart!),
      style: {
        width: 128,
        height: 128,
        position: 'absolute',
        left: 0
      }
    });
  }

  bar() {
    return ui.View({
      children: [this.healthBar()],
      style: {
        borderColor: '#d65959',
        backgroundColor: '#712f2f',
        borderWidth: 8,
        height: 64,
        marginLeft: 88,
        marginTop: 32,
        borderTopRightRadius: 32,
        borderBottomRightRadius: 32
      }
    });
  }

  healthBar() {
    return ui.View({
      style: {
        position: 'absolute',
        width: '100%',
        height: '100%',
        justifyContent: 'center',
        alignItems: 'center',
      },
      children: [
        ui.View({
          style: {
            position: 'absolute',
            height: '100%',
            left: 0,
            borderTopRightRadius: 24,
            borderBottomRightRadius: 24,
            width: this.health.derive(h => {
              const pct = Math.max(0, Math.min(100, h * 5));
              const step = Math.round(pct / 5) * 5;
              return `${step}%`;
            }),
            backgroundColor: this.health.derive(h => {
              const pct = Math.max(0, Math.min(100, h * 5));
              if (pct > 75) return '#55ff55';
              if (pct > 50) return '#d4ff55';
              if (pct > 30) return '#ffcc55';
              if (pct > 15) return '#ff8844';
              return '#ff4444';
            }),
          }
        }),
        ui.Text({
          text: this.health.derive(h => `${Math.max(0, Math.min(100, Math.round(h * 5)))}%`),
          style: {
            position: 'absolute', width: '100%', textAlign: 'center', fontSize: 32,
            fontFamily: 'Roboto-Mono', color: '#000000',
            textShadowColor: '#000000', textShadowOffset: [2, 2], textShadowRadius: 4,
          }
        }),
        ui.Text({
          text: this.health.derive(h => `${Math.max(0, Math.min(100, Math.round(h * 5)))}%`),
          style: {
            position: 'absolute', width: '100%', textAlign: 'center', fontSize: 32,
            fontFamily: 'Roboto-Mono', color: '#ffffff',
            textShadowColor: '#000000', textShadowOffset: [1, 1], textShadowRadius: 3,
          }
        }),
      ]
    });
  }

  // =========================================================
  // AMMO UI
  // =========================================================
  ammoView(phone: boolean = false) {
    return ui.View({
      children: [this.ammoBarContainer(), this.ammoNumbers()],
      style: {
        position: 'absolute',
        right: phone ? 4 : 8,
        bottom: phone ? '22%' : 0,
        height: 128,
        width: 240,
        flexDirection: 'column',
        alignItems: 'flex-end',
        justifyContent: 'flex-end',
      }
    });
  }

  ammoBarContainer() {
    return ui.View({
      children: [this.ammoBarFill(), this.ammoBarText()],
      style: {
        width: '100%', height: 32, backgroundColor: '#2a2a2a',
        borderColor: '#6b6b6b', borderWidth: 4, borderRadius: 8,
        marginBottom: 4, position: 'relative',
      }
    });
  }

  ammoBarFill() {
    return ui.View({
      style: {
        position: 'absolute', height: '100%', left: 0, borderRadius: 6,
        width: this.ammoWidth,
        backgroundColor: this.magAmmo.derive(m => {
          if (m <= 5) return '#ff4444';
          if (m <= 10) return '#ffcc55';
          return '#3ea2ff';
        }), 
      }
    });
  }

  ammoBarText() {
    return ui.Text({
      text: this.magAmmo.derive(m => `${m}`),
      style: {
        position: 'absolute', width: '100%', height: '100%', textAlign: 'center',
        fontSize: 20, fontFamily: 'Roboto-Mono', color: '#ffffff',
        textShadowColor: '#000000', textShadowOffset: [1, 1], textShadowRadius: 3,
        justifyContent: 'center', alignItems: 'center',
      }
    });
  }

  ammoNumbers() {
    return ui.View({
      children: [
        ui.Text({
          text: '⌖', // Tactical Crosshair (looks much less "childish" than the water gun)
          style: { fontSize: 38, marginRight: 8, color: '#ffcc00' } // Slightly larger, gold/yellow
        }),
        ui.Text({
          text: this.magAmmo.derive(m => `${m}`),
          style: { fontSize: 48, fontFamily: 'Roboto-Mono', color: hz.Color.white, textAlign: 'left' }
        }),
        ui.Text({
          text: this.totalAmmo.derive(t => `${t}`),
          style: { fontSize: 32, fontFamily: 'Roboto-Mono', color: hz.Color.white, marginLeft: 8, textAlign: 'left' }
        }),
        ui.Text({
            text: this.magAmmo.derive(m => m <= 5 ? 'LOW AMMO' : ''),
            style: { 
                fontSize: 24, 
                color: '#ff4444', 
                marginLeft: 16, 
                fontWeight: 'bold',
                fontFamily: 'Roboto-Mono'
            }
        })
      ],
      style: { flexDirection: 'row', alignItems: 'center' }
    });
  }

  // =========================================================
  // WAVE UI
  // =========================================================
  waveView() {
    return ui.View({
      children: [
        ui.Text({
          text: this.waveLabel,
          style: {
            fontSize: 13, textAlign: 'center', color: this.waveBorder,
            fontFamily: 'Roboto-Mono', fontWeight: 'bold', letterSpacing: 3,
            marginBottom: -8,
          }
        }),
        ui.Text({
          text: this.wave.derive(w => `${w}`),
          style: {
            fontSize: 60, textAlign: 'center',
            fontFamily: 'Roboto-Mono', color: '#ffffff', fontWeight: 'bold',
            textShadowColor: this.waveBorder, textShadowOffset: [0, 0], textShadowRadius: 10,
            transform: [{ scale: this.waveScale }],
          }
        }),
        ui.Text({
          text: this.bossName,
          style: {
            fontSize: 16, textAlign: 'center', color: '#ff4444',
            fontFamily: 'Roboto-Mono', fontWeight: 'bold', letterSpacing: 1,
            marginTop: 2,
            display: this.bossName.derive(name => name ? 'flex' : 'none'),
          }
        }),
        ui.Text({
          text: this.bossTrait,
          style: {
            fontSize: 11, textAlign: 'center', color: '#ffb0a0',
            fontFamily: 'Roboto-Mono', fontWeight: 'bold', letterSpacing: 1,
            marginTop: -2,
            display: this.bossTrait.derive(t => t ? 'flex' : 'none'),
          }
        }),
        ui.View({
          children: [
            ui.View({
              style: {
                width: 120,
                height: 12,
                borderRadius: 6,
                backgroundColor: '#3a1515',
                borderWidth: 1,
                borderColor: '#d65959',
                overflow: 'hidden',
              },
              children: [
                ui.View({
                  style: {
                    height: '100%',
                    width: this.bossHealthWidth,
                    backgroundColor: this.bossHealthColor,
                  }
                })
              ]
            }),
            ui.Text({
              text: this.bossHealthLabel,
              style: {
                fontSize: 12,
                marginLeft: 6,
                color: '#ffb0b0',
                fontFamily: 'Roboto-Mono',
                fontWeight: 'bold',
              }
            })
          ],
          style: {
            flexDirection: 'row',
            alignItems: 'center',
            marginTop: 6,
            display: this.bossBarVisible.derive(show => show ? 'flex' : 'none'),
          }
        }),
        ui.Text({
          text: this.secondWindText,
          style: {
            fontSize: 11, textAlign: 'center', color: '#b6ff6a',
            fontFamily: 'Roboto-Mono', fontWeight: 'bold', marginTop: 4,
            display: this.secondWindText.derive(t => t ? 'flex' : 'none'),
          }
        })
      ],
      style: {
        position: 'absolute', left: '50%', top: 8,
        layoutOrigin: [0.5, 0],
        flexDirection: 'column', alignItems: 'center',
        backgroundColor: 'rgba(0,0,0,0.75)',
        borderRadius: 12, borderWidth: 2, borderColor: this.waveBorder,
        paddingTop: 8, paddingBottom: 10, paddingLeft: 20, paddingRight: 20,
      }
    });
  }

  // =========================================================
  // ZOMBIE COUNTER UI
  // =========================================================
  zombieCounterView() {
     return ui.View({
       style: {
         position: 'absolute', top: 8, right: 20,
         padding: 12, backgroundColor: 'rgba(0,0,0,0.75)',
         borderRadius: 10, borderWidth: 2, borderColor: '#ff4444',
         flexDirection: 'column', alignItems: 'flex-end'
       },
        children: [
          ui.Text({
            text: this.zombieText,
            style: { fontSize: 24, fontFamily: 'Roboto-Mono', color: this.zombieTextColor, fontWeight: 'bold' }
          }),
          ui.Text({
            text: this.adminDebugText,
            style: {
              display: this.adminDebugVisible.derive(v => v ? 'flex' : 'none'),
              fontSize: 12,
              fontFamily: 'Roboto-Mono',
              color: '#67e8ff',
              marginTop: 4,
            }
          }),
         ui.View({
             style: {
                 width: 150, height: 8, backgroundColor: '#333', marginTop: 4, borderRadius: 4
             },
             children: [
                 ui.View({
                     style: {
                         height: '100%', borderRadius: 4,
                         width: this.zombiePercent.derive(p => `${p * 100}%`),
                         backgroundColor: '#ff4444'
                     }
                 })
              ]
          })
        ]
     });
  }

  // =========================================================
  // COMBO INDICATOR UI
  // =========================================================
  comboIndicatorView() {
      return ui.View({
          style: {
              position: 'absolute', top: 250, right: 100,
              width: 300, height: 100,
              justifyContent: 'center', alignItems: 'center',
              display: this.comboVisible.derive(v => v ? 'flex' : 'none'),
              transform: [{ scale: this.comboScale }]
          },
          children: [
              ui.Text({
                  text: this.comboText,
                  style: {
                      fontSize: 42,
                      fontFamily: 'Roboto-Mono',
                      fontWeight: 'bold',
                      color: '#ffcc00', // Gold
                      textAlign: 'center',
                      textShadowColor: '#000', textShadowOffset: [3, 3], textShadowRadius: 0
                  }
              })
          ]
      });
  }

  // =========================================================
  // HEADSHOT INDICATOR UI
  // =========================================================
  headshotIndicatorView() {
    return ui.View({
      style: {
        position: 'absolute',
        top: '40%', left: '50%', 
        width: 400, height: 100,
        layoutOrigin: [0.5, 0.5],
        justifyContent: 'center', alignItems: 'center',
        display: this.headshotVisible.derive(visible => visible ? 'flex' : 'none'),
        opacity: this.headshotOpacity, 
        transform: [{ scale: this.headshotScale }]
      },
      children: [
        ui.Text({
          text: 'HEADSHOT!',
          style: { 
            fontSize: 48, color: '#ff3333', fontWeight: 'bold', 
            fontFamily: 'Roboto-Mono',
            textShadowColor: '#000000', textShadowOffset: [2, 2], textShadowRadius: 0
          }
        }),
        ui.Text({
          text: this.headshotMultiplier,
          style: { 
            fontSize: 36, color: '#ffff00', fontWeight: 'bold', 
            fontFamily: 'Roboto-Mono', marginTop: -10,
            textShadowColor: '#000000', textShadowOffset: [2, 2], textShadowRadius: 0
          }
        })
      ]
    });
  }

  // =========================================================
  // GAME ENDING OVERLAY
  // =========================================================
  gameEndingOverlay() {
    return ui.View({
      style: {
        position: 'absolute', width: '100%', height: '100%',
        justifyContent: 'center', alignItems: 'center',
        backgroundColor: 'rgba(0,0,0,0.8)',
        display: this.gameEndVisible.derive(visible => visible ? 'flex' : 'none'),
      },
      children: [
        ui.View({
          style: {
            width: 600, height: 300, backgroundColor: '#222', borderRadius: 20,
            justifyContent: 'center', alignItems: 'center',
            borderColor: '#ff4444', borderWidth: 4,
          },
          children: [
            ui.Text({
              text: 'GAME ENDING IN...',
              style: { fontSize: 40, color: '#fff', fontFamily: 'Roboto-Mono', marginBottom: 20 }
            }),
            ui.Text({
              text: this.gameEndTimer.derive(t => `${Math.max(0, t)}s`),
              style: { fontSize: 80, color: '#ff4444', fontFamily: 'Roboto-Mono', fontWeight: 'bold' }
            }),
            ui.Text({
              text: this.gameEndTriggeredBy.derive(n => `Triggered by: ${n}`),
              style: { fontSize: 24, color: '#aaa', fontFamily: 'Roboto-Mono', marginTop: 20 }
            }),
          ]
        })
      ]
    });
  }

  // =========================================================
  // LOCAL CLOCK
  // Zone 0 is US Eastern and follows daylight saving. A lobby trigger
  // moves to the next zone and writes the index to PlayerData:tz.
  // =========================================================
  loadTimeZone(player: hz.Player): number {
    try {
      const saved = this.world.persistentStorage.getPlayerVariable<number>(player, GameConfig.TZ_KEY);
      if (typeof saved === 'number' && saved >= 0 && saved < CLOCK_ZONES.length) {
        return Math.floor(saved);
      }
    } catch (e) {
      this.warnTimezoneSave();
    }
    return 0;
  }

  cycleTimeZone(player: hz.Player) {
    if (!player || !player.isValidReference.get()) return;
    const current = this.playerZones.get(player.id) ?? 0;
    const next = nextClockZone(current);
    this.playerZones.set(player.id, next);
    this.pushClock(player, Date.now());
    const zoneName = clockZoneAt(next).name;
    showCallout(this.world, player, "Clock: " + zoneName, 2, 'info');
    try {
      this.world.persistentStorage.setPlayerVariable(player, GameConfig.TZ_KEY, next);
    } catch (e) {
      this.warnTimezoneSave();
    }
  }

  pushClock(player: hz.Player, utcMs: number) {
    const zone = clockZoneAt(this.playerZones.get(player.id) ?? 0);
    const offset = zoneOffsetMinutes(zone, utcMs);
    this.clockTime.set(formatZoneTime(utcMs, offset), [player]);
    this.clockZone.set(zone.name, [player]);
  }

  warnTimezoneSave() {
    if (this.tzSaveWarned) return;
    this.tzSaveWarned = true;
    console.warn("[HUD] Clock zone could not be saved. In the desktop editor, add a Number variable named tz to the PlayerData group.");
  }

  /** Formats milliseconds as m:ss or h:mm:ss. */
  private formatElapsed(ms: number): string {
    const total = Math.max(0, Math.floor(ms / 1000));
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    const ss = s < 10 ? '0' + s : '' + s;
    if (h > 0) return h + ':' + (m < 10 ? '0' + m : '' + m) + ':' + ss;
    return m + ':' + ss;
  }

  clockView(phone: boolean = false) {
    return ui.View({
      style: {
        position: 'absolute',
        bottom: phone ? '36%' : 148,
        right: phone ? 4 : 8,
        flexDirection: 'column',
        alignItems: 'center',
        backgroundColor: 'rgba(0,0,0,0.7)',
        borderRadius: 12,
        borderWidth: 2,
        borderColor: '#00e5ff',
        paddingTop: 6, paddingBottom: 6, paddingLeft: 14, paddingRight: 14,
      },
      children: [
        ui.Text({
          text: this.clockZone,
          style: {
            fontSize: 11,
            fontFamily: 'Roboto-Mono',
            color: '#00e5ff',
            letterSpacing: 2,
            fontWeight: 'bold',
            marginBottom: 2,
          }
        }),
        // Time
        ui.Text({
          text: this.clockTime,
          style: {
            fontSize: 22,
            fontFamily: 'Roboto-Mono',
            fontWeight: 'bold',
            color: '#ffffff',
            textShadowColor: '#00e5ff',
            textShadowOffset: [0, 0],
            textShadowRadius: 6,
          }
        }),
        // Wave timer
        ui.Text({
          text: this.waveTimerText.derive(t => 'WAVE ' + t),
          style: {
            fontSize: 12,
            fontFamily: 'Roboto-Mono',
            color: '#ffe08a',
            marginTop: 2,
          }
        }),
        // Session timer
        ui.Text({
          text: this.sessionTimerText.derive(t => 'UP ' + t),
          style: {
            fontSize: 12,
            fontFamily: 'Roboto-Mono',
            color: '#b6ff6a',
          }
        }),
        // Speed boost countdown (blank when no boost is active)
        ui.Text({
          text: this.speedTimerText,
          style: {
            fontSize: 12,
            fontFamily: 'Roboto-Mono',
            color: '#67e8ff',
            marginTop: 2,
          }
        })
      ]
    });
  }

  // =========================================================
  // JOIN NOTIFICATION UI
  // =========================================================
  waveIntroCard() {
    return ui.View({
      children: [
        ui.View({
          style: {
            minWidth: 420,
            paddingTop: 18,
            paddingBottom: 18,
            paddingLeft: 28,
            paddingRight: 28,
            backgroundColor: 'rgba(0, 12, 24, 0.88)',
            borderRadius: 16,
            borderWidth: 3,
            borderColor: this.introBorder,
            justifyContent: 'center',
            alignItems: 'center',
          },
          children: [
            ui.Text({
              text: this.introTitle,
              style: {
                fontSize: 36, color: '#ffffff', fontFamily: 'Roboto-Mono',
                textAlign: 'center', fontWeight: 'bold', letterSpacing: 2,
              }
            }),
            ui.Text({
              text: this.introSub,
              style: {
                fontSize: 22, color: '#ff6666', fontFamily: 'Roboto-Mono',
                textAlign: 'center', fontWeight: 'bold', marginTop: 6,
                display: this.introSub.derive(name => name ? 'flex' : 'none'),
              }
            }),
            ui.Text({
              text: this.introTrait,
              style: {
                fontSize: 16, color: '#ffb0a0', fontFamily: 'Roboto-Mono',
                textAlign: 'center', fontWeight: 'bold', marginTop: 4, letterSpacing: 1,
                display: this.introTrait.derive(t => t ? 'flex' : 'none'),
              }
            }),
          ]
        })
      ],
      style: {
        position: 'absolute',
        width: '100%',
        height: '100%',
        justifyContent: 'center',
        alignItems: 'center',
        display: this.introVisible.derive(v => v ? 'flex' : 'none'),
      }
    });
  }

  joinNotificationOverlay() {
    return ui.View({
      style: {
        position: 'absolute', top: 120, width: '100%', alignItems: 'center',
        display: this.joinMsgVisible.derive(v => v ? 'flex' : 'none'),
      },
      children: [
        ui.View({
          style: {
            width: 500, height: 130, backgroundColor: 'rgba(0, 20, 40, 0.9)', 
            borderRadius: 15, borderColor: '#00ccff', borderWidth: 3,
            justifyContent: 'center', alignItems: 'center',
          },
          children: [
            ui.Text({
              text: this.joinMsg,
              style: {
                fontSize: 28, color: '#ffffff', fontFamily: 'Roboto-Mono',
                textAlign: 'center', fontWeight: 'bold'
              }
            })
          ]
        })
      ]
    });
  }

}

hz.Component.register(HUD);
