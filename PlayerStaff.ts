import * as hz from 'horizon/core';
import { GameConfig } from 'GameConfig';
import { AccessControl, ADMINS } from 'AccessControl';
import { showCallout } from 'Callouts';
import { alivePlayerIds } from 'GameState';
import { findPlayerByName, moderateBlockReason, readNameList, saveNameList } from 'PlayerLists';

export type StaffHost = {
  world: hz.World;
  props: {
    HUD?: hz.Entity;
    adminMenuPanel?: hz.Entity;
    lobbySpawn?: hz.Entity;
  };
  isServer(): boolean;
  isPlaying(): boolean;
  sendJokeListToHud(list: string[]): void;
  sendJokeListToPanel(list: string[]): void;
  sendJokeListToPlayer(player: hz.Player, list: string[]): void;
  sendModListState(names: string[]): void;
  menuResult(player: hz.Player, text: string): void;
  pullFromMatch(player: hz.Player): void;
  downPlayer(player: hz.Player): void;
};

/** Joke list, saved mods, and lobby/down moderation. */
export class PlayerStaff {
  jokeMenuOpenIds = new Set<number>();

  constructor(private host: StaffHost) {}

  readJokeList(): string[] {
    return readNameList(this.host.world, GameConfig.JOKE_LIST_KEY);
  }

  sendJokeList(list: string[]): void {
    this.host.sendJokeListToHud(list);
    this.host.sendJokeListToPanel(list);
    const players = this.host.world.getPlayers();
    this.jokeMenuOpenIds.forEach(id => {
      const player = players.find(p => p.id === id);
      if (!player) return;
      this.host.sendJokeListToPlayer(player, list);
    });
  }

  onJokeMenuOpen(data: { player: hz.Player, open: boolean }): void {
    if (!this.host.isServer()) return;
    const admin = AccessControl.resolvePlayer(this.host.world, data.player);
    if (!admin) return;
    let allowed = false;
    try { allowed = AccessControl.canRunAdminTools(this.host.world, admin); } catch { allowed = false; }
    if (!allowed) {
      this.jokeMenuOpenIds.delete(admin.id);
      return;
    }
    if (data.open) this.jokeMenuOpenIds.add(admin.id);
    else this.jokeMenuOpenIds.delete(admin.id);
  }

  onJokeListEdit(data: { action: string, name: string, player: hz.Player }): void {
    if (!this.host.isServer()) return;
    const admin = AccessControl.resolvePlayer(this.host.world, data.player);
    if (!admin) return;
    let allowed = false;
    try { allowed = AccessControl.canRunAdminTools(this.host.world, admin); } catch { allowed = false; }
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
        saveNameList(this.host.world, GameConfig.JOKE_LIST_KEY, list, 'joke list');
        showCallout(this.host.world, admin, "ADDED " + shownName + " TO JOKE LIST", 3, 'info');
      } else {
        showCallout(this.host.world, admin, shownName + " IS ALREADY ON THE JOKE LIST", 2, 'warn');
      }
    } else if (action === 'remove') {
      const idx = list.indexOf(key);
      if (idx !== -1) {
        list.splice(idx, 1);
        saveNameList(this.host.world, GameConfig.JOKE_LIST_KEY, list, 'joke list');
        showCallout(this.host.world, admin, "REMOVED " + shownName + " FROM JOKE LIST", 3, 'info');
      } else {
        showCallout(this.host.world, admin, shownName + " IS NOT ON THE JOKE LIST", 2, 'warn');
      }
    } else if (action === 'lobby' || action === 'down') {
      this.moderate(admin, action, shownName);
      return;
    }
    this.sendJokeList(list);
  }

  moderate(admin: hz.Player, action: string, shownName: string): void {
    const target = findPlayerByName(this.host.world, shownName);
    if (!target) {
      showCallout(this.host.world, admin, shownName + " IS NOT IN THE WORLD", 2, 'warn');
      return;
    }
    const blocked = moderateBlockReason(admin, target, action);
    if (blocked) {
      showCallout(this.host.world, admin, blocked, 2, 'warn');
      return;
    }

    if (action === 'lobby') {
      if (this.host.isPlaying() && alivePlayerIds.has(target.id)) this.host.pullFromMatch(target);
      else {
        try { this.host.props.lobbySpawn?.as(hz.SpawnPointGizmo)?.teleportPlayer(target); } catch {}
      }
      showCallout(this.host.world, admin, "SENT " + shownName + " TO LOBBY", 2, 'info');
      showCallout(this.host.world, target, "A MOD SENT YOU TO LOBBY", 3, 'warn');
      return;
    }

    if (!this.host.isPlaying() || !alivePlayerIds.has(target.id)) {
      showCallout(this.host.world, admin, shownName + " IS NOT IN THE MATCH", 2, 'warn');
      return;
    }
    this.host.downPlayer(target);
    showCallout(this.host.world, admin, "DOWNED " + shownName, 2, 'info');
  }

  readModList(): string[] {
    return readNameList(this.host.world, GameConfig.MOD_LIST_KEY);
  }

  loadModList(): void {
    const names = this.readModList();
    AccessControl.setSavedMods(names);
    this.sendModList(names);
  }

  sendModList(names?: string[]): void {
    const list = names ?? this.readModList();
    AccessControl.setSavedMods(list);
    this.host.sendModListState(list);
  }

  onModListRequest(data: { player: hz.Player }): void {
    if (!this.host.isServer()) return;
    const actor = AccessControl.resolvePlayer(this.host.world, data.player);
    if (!actor || !AccessControl.canRunModCommands(this.host.world, actor)) return;
    this.sendModList();
  }

  onModListEdit(data: { player: hz.Player, action: string, name: string }): void {
    if (!this.host.isServer()) return;
    const actor = AccessControl.resolvePlayer(this.host.world, data.player);
    if (!actor || !AccessControl.canRunAdminCommands(this.host.world, actor)) return;
    if (!this.jokeMenuOpenIds.has(actor.id)) return;
    const shownName = (data.name ?? '').trim();
    const key = shownName.toLowerCase();
    if (!key) return;

    let targetIsAdmin = ADMINS.some(u => u.trim().toLowerCase() === key);
    try {
      const target = findPlayerByName(this.host.world, shownName);
      if (target && AccessControl.isAdmin(target)) targetIsAdmin = true;
    } catch {}
    if (targetIsAdmin) {
      showCallout(this.host.world, actor, shownName + " IS ALREADY AN ADMIN", 2, 'warn');
      this.host.menuResult(actor, shownName + ' is already an admin');
      return;
    }

    const list = this.readModList();
    if (data.action === 'add') {
      if (AccessControl.isBuiltInModName(shownName) || list.indexOf(key) !== -1) {
        showCallout(this.host.world, actor, shownName + " IS ALREADY A MOD", 2, 'warn');
        this.host.menuResult(actor, shownName + ' is already a mod');
      } else {
        list.push(key);
        saveNameList(this.host.world, GameConfig.MOD_LIST_KEY, list, 'mod list');
        showCallout(this.host.world, actor, "ADDED MOD " + shownName, 2, 'info');
        this.host.menuResult(actor, 'Added mod ' + shownName);
      }
    } else if (data.action === 'remove') {
      const idx = list.indexOf(key);
      if (idx === -1) {
        showCallout(this.host.world, actor, shownName + " IS NOT A SAVED MOD", 2, 'warn');
        this.host.menuResult(actor, shownName + ' is not a saved mod');
      } else {
        list.splice(idx, 1);
        saveNameList(this.host.world, GameConfig.MOD_LIST_KEY, list, 'mod list');
        showCallout(this.host.world, actor, "REMOVED MOD " + shownName, 2, 'info');
        this.host.menuResult(actor, 'Removed mod ' + shownName);
      }
    }
    this.sendModList(list);
  }

  menuOpen(id: number): boolean {
    return this.jokeMenuOpenIds.has(id);
  }

  clearPlayer(id: number): void {
    this.jokeMenuOpenIds.delete(id);
  }
}
