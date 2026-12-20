import * as hz from 'horizon/core';
import { Events } from 'Events';
import { AccessControl } from 'AccessControl';
import { GameConfig } from 'GameConfig';
import { PersistenceManager } from 'PersistenceManager';
import { showCallout } from 'Callouts';

/**
 * GAME ADMIN
 * One script for every admin button. Attach it once.
 * AdminPanel, AdminPortal, and KillBooster are retired.
 *
 * Anyone can use player quit and the two portal exits.
 * Every other trigger checks the access list.
 */
class GameAdmin extends hz.Component<typeof GameAdmin> {
  static propsDefinition = {
    statusDisplay: { type: hz.PropTypes.Entity },

    // Hold 10 seconds. Restarts the match.
    resetGameTrigger: { type: hz.PropTypes.Entity },
    extraResetTrigger: { type: hz.PropTypes.Entity },

    // Live match controls.
    endGameTrigger: { type: hz.PropTypes.Entity },
    playerQuitTrigger: { type: hz.PropTypes.Entity },
    resetWaveTrigger: { type: hz.PropTypes.Entity },
    skipWaveTrigger: { type: hz.PropTypes.Entity },
    // Optional trigger: jumps straight to skipToWaveNumber.
    skipToWaveTrigger: { type: hz.PropTypes.Entity },
    skipToWaveNumber: { type: hz.PropTypes.Number, default: 10 },

    // Saved stats for the person who walks in, except the wipes noted below.
    resetSavedWaveTrigger: { type: hz.PropTypes.Entity },
    resetKillsTrigger: { type: hz.PropTypes.Entity },
    resetHeadshotsTrigger: { type: hz.PropTypes.Entity },
    globalResetTrigger: { type: hz.PropTypes.Entity },
    boostKillsTrigger: { type: hz.PropTypes.Entity },
    boostHeadshotsTrigger: { type: hz.PropTypes.Entity },
    boostAmmoTrigger: { type: hz.PropTypes.Entity },
    boostHealthTrigger: { type: hz.PropTypes.Entity },
    boostSpeedTrigger: { type: hz.PropTypes.Entity },

    // Door into the admin room, and the ways back out.
    entryTrigger: { type: hz.PropTypes.Entity },
    exitGameTrigger: { type: hz.PropTypes.Entity },
    exitLobbyTrigger: { type: hz.PropTypes.Entity },
    adminSpawn: { type: hz.PropTypes.Entity },
    gameSpawn: { type: hz.PropTypes.Entity },
    lobbySpawn: { type: hz.PropTypes.Entity },
    deniedSFX: { type: hz.PropTypes.Entity },
    grantedSFX: { type: hz.PropTypes.Entity },

    // Joke target list tool (admins and mods only).
    // Step on next to pick an online player, then add or remove that player.
    jokeNextTrigger: { type: hz.PropTypes.Entity },
    jokeAddTrigger: { type: hz.PropTypes.Entity },
    jokeRemoveTrigger: { type: hz.PropTypes.Entity },
    jokeListDisplay: { type: hz.PropTypes.Entity },
  };

  private isHolding = false;
  private holdTime = 0;
  private readonly holdDuration = 10;
  private holdTimer: number | null = null;
  private statusClearTimer: number | null = null;
  /** Name picked with the NEXT trigger (last online player shown to an admin). */
  private jokeSelectionName = '';

  start() {}

  cleanup(): void {
    if (this.holdTimer !== null) {
      this.async.clearInterval(this.holdTimer);
      this.holdTimer = null;
    }
    if (this.statusClearTimer !== null) {
      this.async.clearTimeout(this.statusClearTimer);
      this.statusClearTimer = null;
    }
  }

  preStart() {
    this.setupTriggers();
    this.setupJokeTool();
    this.updateJokeDisplay();
    this.connectNetworkBroadcastEvent(Events.statusReport, this.onStatusReport.bind(this));
  }

  private setupTriggers() {
    this.setupHoldTrigger(this.props.resetGameTrigger);
    this.setupHoldTrigger(this.props.extraResetTrigger);

    this.setupProtectedTrigger(this.props.endGameTrigger, "ENDING GAME...", (p) => {
      this.sendNetworkBroadcastEvent(Events.requestForceEnd, { playerName: p.name.get() });
    });

    if (this.props.playerQuitTrigger) {
      this.connectCodeBlockEvent(
        this.props.playerQuitTrigger,
        hz.CodeBlockEvents.OnPlayerEnterTrigger,
        (player: hz.Player) => {
          this.showStatus(`Goodbye ${player.name.get()}!`);
          this.sendNetworkBroadcastEvent(Events.killPlayer, { player, reason: "Quit Game" });
        }
      );
    }

    this.setupProtectedTrigger(this.props.resetWaveTrigger, "RESTARTING WAVE...", () => {
      this.sendNetworkBroadcastEvent(Events.requestWaveReset, {});
    });
    this.setupProtectedTrigger(this.props.skipWaveTrigger, "SKIPPING WAVE...", () => {
      this.sendNetworkBroadcastEvent(Events.requestWaveSkip, { targetWave: 0 });
    });
    this.setupProtectedTrigger(this.props.skipToWaveTrigger, "JUMPING TO WAVE...", () => {
      this.sendNetworkBroadcastEvent(Events.requestWaveSkip, { targetWave: this.props.skipToWaveNumber });
    });

    this.setupProtectedTrigger(this.props.resetSavedWaveTrigger, "WIPING SAVED WAVE...", (p) => this.resetSavedWave(p));
    this.setupProtectedTrigger(this.props.resetKillsTrigger, "RESET KILLS", (p) => this.resetKills(p));
    this.setupProtectedTrigger(this.props.resetHeadshotsTrigger, "RESET HEADSHOTS", (p) => this.resetHeadshots(p));
    this.setupProtectedTrigger(this.props.globalResetTrigger, "GLOBAL RESET", (p) => this.globalReset(p));
    this.setupProtectedTrigger(this.props.boostKillsTrigger, "ADD 1000 KILLS", (p) => this.boostKills(p));
    this.setupProtectedTrigger(this.props.boostHeadshotsTrigger, "ADD 1000 HEADSHOTS", (p) => this.boostHeadshots(p));
    this.setupProtectedTrigger(this.props.boostAmmoTrigger, "ADD 1000 AMMO", (p) => this.boostAmmo(p));
    this.setupProtectedTrigger(this.props.boostHealthTrigger, "FULL HEALTH", (p) => this.boostHealth(p));
    this.setupProtectedTrigger(this.props.boostSpeedTrigger, "SPEED 2:00", (p) => this.boostSpeed(p));

    if (this.props.entryTrigger) {
      this.connectCodeBlockEvent(
        this.props.entryTrigger,
        hz.CodeBlockEvents.OnPlayerEnterTrigger,
        (player: hz.Player) => this.tryTeleport(player, this.props.adminSpawn, true)
      );
    }
    if (this.props.exitGameTrigger) {
      this.connectCodeBlockEvent(
        this.props.exitGameTrigger,
        hz.CodeBlockEvents.OnPlayerEnterTrigger,
        (player: hz.Player) => this.tryTeleport(player, this.props.gameSpawn, false)
      );
    }
    if (this.props.exitLobbyTrigger) {
      this.connectCodeBlockEvent(
        this.props.exitLobbyTrigger,
        hz.CodeBlockEvents.OnPlayerEnterTrigger,
        (player: hz.Player) => this.tryTeleport(player, this.props.lobbySpawn, false)
      );
    }
  }

  private setupProtectedTrigger(trigger: hz.Entity | undefined, msg: string, action: (p: hz.Player) => void) {
    if (!trigger) return;
    this.connectCodeBlockEvent(trigger, hz.CodeBlockEvents.OnPlayerEnterTrigger, (player: hz.Player) => {
      if (!this.checkAccess(player)) {
        this.showStatus("❌ ACCESS DENIED");
        return;
      }
      this.showStatus(msg);
      action(player);
    });
  }

  private setupHoldTrigger(trigger: hz.Entity | undefined) {
    if (!trigger) return;

    this.connectCodeBlockEvent(trigger, hz.CodeBlockEvents.OnPlayerEnterTrigger, (player: hz.Player) => {
      if (this.isHolding) return;
      this.sendNetworkBroadcastEvent(Events.requestStatus, {});
      if (!this.checkAccess(player)) {
        this.showStatus("❌ ACCESS DENIED");
        return;
      }
      this.isHolding = true;
      this.holdTime = 0;
      this.startHoldLoop();
    });

    this.connectCodeBlockEvent(trigger, hz.CodeBlockEvents.OnPlayerExitTrigger, () => {
      this.stopHoldLoop();
    });
  }

  private checkAccess(player: hz.Player): boolean {
    return AccessControl.hasAccess(player, this.entity);
  }

  // ------------------------------------------------------------------
  // JOKE TARGET LIST TOOL (admins and mods only)
  // ------------------------------------------------------------------

  private setupJokeTool(): void {
    const guard = (player: hz.Player): boolean => {
      let allowed = false;
      try { allowed = AccessControl.isModOrHigher(player); } catch { allowed = false; }
      if (!allowed) {
        this.playSfx(this.props.deniedSFX);
        this.showStatus("❌ ACCESS DENIED");
        try { showCallout(this.world, player, "ACCESS DENIED", 2, 'warn'); } catch {}
      }
      return allowed;
    };

    if (this.props.jokeNextTrigger) {
      this.connectCodeBlockEvent(this.props.jokeNextTrigger, hz.CodeBlockEvents.OnPlayerEnterTrigger, (player: hz.Player) => {
        if (!guard(player)) return;
        this.jokeNextPlayer(player);
      });
    }
    if (this.props.jokeAddTrigger) {
      this.connectCodeBlockEvent(this.props.jokeAddTrigger, hz.CodeBlockEvents.OnPlayerEnterTrigger, (player: hz.Player) => {
        if (!guard(player)) return;
        this.jokeAddPlayer(player);
      });
    }
    if (this.props.jokeRemoveTrigger) {
      this.connectCodeBlockEvent(this.props.jokeRemoveTrigger, hz.CodeBlockEvents.OnPlayerEnterTrigger, (player: hz.Player) => {
        if (!guard(player)) return;
        this.jokeRemovePlayer(player);
      });
    }
  }

  /** All real players online now, sorted by name. */
  private getOnlinePlayers(): hz.Player[] {
    let serverId = -1;
    try { serverId = this.world.getServerPlayer().id; } catch {}
    const players: hz.Player[] = [];
    try {
      this.world.getPlayers().forEach(p => {
        if (p && p.id !== serverId) players.push(p);
      });
    } catch {}
    players.sort((a, b) => {
      try { return a.name.get().toLowerCase().localeCompare(b.name.get().toLowerCase()); } catch { return 0; }
    });
    return players;
  }

  /** Pick the next online player and popup that name to the admin only. */
  private jokeNextPlayer(admin: hz.Player): void {
    const players = this.getOnlinePlayers();
    if (players.length === 0) {
      try { showCallout(this.world, admin, "NO PLAYERS ONLINE", 2, 'warn'); } catch {}
      return;
    }
    const want = admin.name.get();
    // First press picks the admin's own name (or the first player), then goes down the list.
    let nextName = '';
    if (this.jokeSelectionName === '') {
      let first = players[0];
      for (let i = 0; i < players.length; i++) {
        try { if (players[i].name.get() === want) { first = players[i]; break; } } catch {}
      }
      try { nextName = first.name.get(); } catch {}
    } else {
      let cur = -1;
      for (let i = 0; i < players.length; i++) {
        try { if (players[i].name.get() === this.jokeSelectionName) { cur = i; break; } } catch {}
      }
      const next = players[(cur + 1 + players.length) % players.length];
      try { nextName = next.name.get(); } catch {}
    }
    this.jokeSelectionName = nextName;
    const onList = this.readJokeList().indexOf(nextName.toLowerCase()) !== -1;
    try {
      showCallout(this.world, admin, "JOKE PICK: " + nextName + (onList ? "  [ON LIST]" : "") + "  (NEXT FOR NEXT)", 3, 'info');
    } catch {}
    this.updateJokeDisplay();
  }

  /** The picked player still online? Returns their name, else ''. */
  private getSelectedJokeName(): string {
    if (!this.jokeSelectionName) return '';
    const players = this.getOnlinePlayers();
    for (let i = 0; i < players.length; i++) {
      try {
        if (players[i].name.get() === this.jokeSelectionName) return this.jokeSelectionName;
      } catch {}
    }
    return '';
  }

  private readJokeList(): string[] {
    try {
      const raw = this.world.persistentStorageWorld.getWorldVariable<string[]>(GameConfig.JOKE_LIST_KEY);
      if (!Array.isArray(raw)) return [];
      const out: string[] = [];
      raw.forEach(n => {
        const s = String(n).trim().toLowerCase();
        if (s.length > 0 && out.indexOf(s) === -1) out.push(s);
      });
      return out;
    } catch { return []; }
  }

  private async saveJokeList(list: string[]): Promise<void> {
    try {
      await this.world.persistentStorageWorld.setWorldVariableAcrossAllInstancesAsync<string[]>(GameConfig.JOKE_LIST_KEY, list);
    } catch (e) {
      console.warn("[GameAdmin] Could not save joke list: " + e);
    }
  }

  private jokeAddPlayer(admin: hz.Player): void {
    const name = this.getSelectedJokeName();
    if (!name) {
      try { showCallout(this.world, admin, "PRESS NEXT TO PICK A PLAYER", 2, 'warn'); } catch {}
      return;
    }
    const key = name.trim().toLowerCase();
    const list = this.readJokeList();
    if (list.indexOf(key) === -1) {
      list.push(key);
      this.saveJokeList(list);
      this.playSfx(this.props.grantedSFX);
      try { showCallout(this.world, admin, "ADDED " + name + " TO JOKE LIST", 3, 'info'); } catch {}
    } else {
      try { showCallout(this.world, admin, name + " IS ALREADY ON THE JOKE LIST", 2, 'warn'); } catch {}
    }
    this.updateJokeDisplay();
  }

  private jokeRemovePlayer(admin: hz.Player): void {
    const name = this.getSelectedJokeName();
    if (!name) {
      try { showCallout(this.world, admin, "PRESS NEXT TO PICK A PLAYER", 2, 'warn'); } catch {}
      return;
    }
    const key = name.trim().toLowerCase();
    const list = this.readJokeList();
    const idx = list.indexOf(key);
    if (idx !== -1) {
      list.splice(idx, 1);
      this.saveJokeList(list);
      this.playSfx(this.props.grantedSFX);
      try { showCallout(this.world, admin, "REMOVED " + name + " FROM JOKE LIST", 3, 'info'); } catch {}
    } else {
      try { showCallout(this.world, admin, name + " IS NOT ON THE JOKE LIST", 2, 'warn'); } catch {}
    }
    this.updateJokeDisplay();
  }

  /** Redraw the joke list panel: saved names + the picked player. */
  private updateJokeDisplay(): void {
    const display = this.props.jokeListDisplay?.as(hz.TextGizmo);
    if (!display) return;
    const list = this.readJokeList();
    let text = "JOKE LIST\n";
    if (list.length === 0) text += "(empty)\n";
    else list.forEach((n, i) => { text += (i + 1) + ". " + n + "\n"; });
    text += this.jokeSelectionName ? "PICKED: " + this.jokeSelectionName : "PICKED: (press NEXT)";
    display.text.set(text);
  }

  private startHoldLoop() {
    if (this.holdTimer) return;
    const text = this.props.statusDisplay?.as(hz.TextGizmo);
    this.holdTimer = this.async.setInterval(() => {
      this.holdTime++;
      const remaining = this.holdDuration - this.holdTime;
      if (text) text.text.set(`Hold to Reset: ${remaining}s`);
      if (this.holdTime >= this.holdDuration) this.triggerGameReset();
    }, 1000);
  }

  private stopHoldLoop() {
    if (this.holdTimer) {
      this.async.clearInterval(this.holdTimer);
      this.holdTimer = null;
    }
    this.isHolding = false;
    this.holdTime = 0;
    this.showStatus("");
  }

  private triggerGameReset() {
    this.stopHoldLoop();
    this.showStatus("GAME RESETTING...");
    const localPlayer = this.world.getLocalPlayer();
    const playerName = localPlayer?.name.get() ?? "Admin";
    this.sendNetworkBroadcastEvent(Events.requestGameReset, { playerName });
  }

  private resetSavedWave(player: hz.Player) {
    this.sendNetworkBroadcastEvent(Events.clearSavedWaves, { player });
    this.showStatus(`Saved wave wiped for ${player.name.get()}`);
    console.log(`[GameAdmin] Saved wave wipe requested for ${player.name.get()}`);
  }

  private resetKills(player: hz.Player) {
    try {
      PersistenceManager.resetKillsOnly(this.world, player);
      this.sendNetworkBroadcastEvent(Events.updateKillCount, { count: 0, player });
      this.showStatus(`Kills reset for ${player.name.get()}`);
    } catch (e) {
      this.showStatus("Error resetting kills");
    }
  }

  private resetHeadshots(player: hz.Player) {
    try {
      PersistenceManager.resetHeadshotsOnly(this.world, player);
      this.showStatus(`Headshots reset for ${player.name.get()}`);
    } catch (e) {
      this.showStatus("Error resetting headshots");
    }
  }

  private async boostKills(player: hz.Player) {
    try {
      const current = await this.world.persistentStorage.getPlayerVariable<number>(player, GameConfig.KILLS_KEY) ?? 0;
      const newKills = current + 1000;
      this.world.persistentStorage.setPlayerVariable(player, GameConfig.KILLS_KEY, newKills);
      this.world.leaderboards.setScoreForPlayer(GameConfig.LEADERBOARD_KILLS, player, newKills, true);
      this.sendNetworkBroadcastEvent(Events.updateKillCount, { count: newKills, player });
      this.showStatus(`+1000 Kills. Total: ${newKills}`);
    } catch (e) {
      this.showStatus("Error adding kills");
    }
  }

  private async boostHeadshots(player: hz.Player) {
    try {
      const current = await this.world.persistentStorage.getPlayerVariable<number>(player, GameConfig.HEADSHOTS_KEY) ?? 0;
      const newHS = current + 1000;
      this.world.persistentStorage.setPlayerVariable(player, GameConfig.HEADSHOTS_KEY, newHS);
      this.world.leaderboards.setScoreForPlayer(GameConfig.LEADERBOARD_HEADSHOTS, player, newHS, true);
      this.showStatus(`+1000 Headshots. Total: ${newHS}`);
    } catch (e) {
      this.showStatus("Error adding headshots");
    }
  }

  private boostAmmo(player: hz.Player) {
    try {
      this.sendNetworkEvent(player, Events.fillGun, {});
      this.showStatus(`+1000 Ammo for ${player.name.get()}`);
    } catch (e) {
      this.showStatus("Error adding ammo");
    }
  }

  private boostHealth(player: hz.Player) {
    try {
      this.sendNetworkBroadcastEvent(Events.adminHeal, { player });
      this.showStatus(`Full health for ${player.name.get()}`);
    } catch (e) {
      this.showStatus("Error filling health");
    }
  }

  private boostSpeed(player: hz.Player) {
    try {
      this.sendNetworkBroadcastEvent(Events.adminSpeedArm, { player });
      this.showStatus(`Speed in 10s for ${player.name.get()}`);
    } catch (e) {
      this.showStatus("Error boosting speed");
    }
  }

  private globalReset(player: hz.Player) {
    console.warn(`[GameAdmin] Global reset by ${player.name.get()}. Online players only.`);
    try {
      const players = this.world.getPlayers();
      players.forEach(p => PersistenceManager.resetAllStats(this.world, p));
      this.showStatus(`Wiped ${players.length} online players`);
    } catch (e) {
      this.showStatus("Error wiping online players");
    }
  }

  private tryTeleport(player: hz.Player, targetSpawn: hz.Entity | undefined, requireAccess: boolean) {
    if (requireAccess && !this.checkAccess(player)) {
      this.playSfx(this.props.deniedSFX);
      this.showStatus("❌ ACCESS DENIED");
      return;
    }
    if (!targetSpawn) {
      console.warn("[GameAdmin] No spawn set for this door.");
      return;
    }
    const spawn = targetSpawn.as(hz.SpawnPointGizmo);
    if (!spawn) {
      console.error("[GameAdmin] Target is not a spawn point.");
      return;
    }
    spawn.teleportPlayer(player);
    this.playSfx(this.props.grantedSFX);
    this.showStatus("✅ ACCESS GRANTED");
  }

  private playSfx(entity: hz.Entity | undefined) {
    try {
      const audio = entity?.as(hz.AudioGizmo);
      if (!audio) return;
      audio.stop();
      audio.play();
    } catch {}
  }

  private showStatus(msg: string) {
    const display = this.props.statusDisplay?.as(hz.TextGizmo);
    if (!display) return;
    display.text.set(msg);
    if (this.isHolding) return;
    if (this.statusClearTimer !== null) this.async.clearTimeout(this.statusClearTimer);
    this.statusClearTimer = this.async.setTimeout(() => {
      this.statusClearTimer = null;
      display.text.set("");
    }, 3000);
  }

  private onStatusReport(data: { wave: number, zombies: number, total: number, isSpawning: boolean, uptime: number }) {
    if (this.isHolding) return;
    const msg = `STATUS:\nWave: ${data.wave}\nZombies: ${data.zombies}/${data.total}\nSpawning: ${data.isSpawning ? "Yes" : "No"}\nUptime: ${data.uptime}s`;
    const display = this.props.statusDisplay?.as(hz.TextGizmo);
    if (display) display.text.set(msg);
  }
}

hz.Component.register(GameAdmin);
