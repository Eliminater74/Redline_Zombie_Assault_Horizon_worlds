import * as hz from 'horizon/core';
import { GameConfig } from 'GameConfig';

/**
 * SHARED ACCESS CONTROL
 * Centralized user whitelists for admin/editor/tester access.
 * 
 * USAGE:
 * import { AccessControl } from 'AccessControl';
 * if (AccessControl.hasAccess(player, entity)) { ... }
 */

// --- USER LISTS ---
// Edit these arrays to grant access to specific users

/** Full admin access (can do everything) */
export const ADMINS: string[] = [
  "Eliminater74",
  "bummertownbum",
];

/** Creators and moderators. Keep this in sync with GameConfig.MODERATOR_LIST. */
export const MODS: string[] = [
  "EliminatorPK",
];

/** World editors (can edit but limited powers) */
export const EDITORS: string[] = [
  "bummertownbum",
];

/** Testers (limited access for testing) */
export const TESTERS: string[] = [];

/** Extra mods added from the admin menu. Lowercase names. */
let savedMods: string[] = [];

// --- ACCESS CHECK FUNCTIONS ---

export const AccessControl = {
  /**
   * Check if a player has any level of access
   */
  hasAccess(player: hz.Player, entity?: hz.Entity): boolean {
    const name = player.name.get();

    // 1. Check if player is the world owner
    if (entity) {
      const owner = entity.owner.get();
      if (owner && player.id === owner.id) return true;
    }

    // 2. Check all access lists (case-insensitive)
    const lowerName = name.toLowerCase();
    const listed = (list: string[]) => list.some(u => u.trim().length > 0 && u.toLowerCase() === lowerName);

    if (listed(ADMINS)) return true;
    if (listed(MODS)) return true;
    if (listed(EDITORS)) return true;
    if (listed(TESTERS)) return true;
    if (listed(savedMods)) return true;

    return false;
  },

  setSavedMods(names: string[]): void {
    const out: string[] = [];
    (names ?? []).forEach(n => {
      const s = String(n).trim().toLowerCase();
      if (s.length > 0 && out.indexOf(s) === -1) out.push(s);
    });
    savedMods = out;
  },

  getSavedMods(): string[] {
    return savedMods.slice();
  },

  isSavedModName(name: string): boolean {
    const key = (name ?? '').trim().toLowerCase();
    return key.length > 0 && savedMods.indexOf(key) !== -1;
  },

  isBuiltInModName(name: string): boolean {
    const key = (name ?? '').trim().toLowerCase();
    if (!key) return false;
    if (ADMINS.some(u => u.trim().toLowerCase() === key)) return false;
    if (MODS.some(u => u.trim().length > 0 && u.toLowerCase() === key)) return true;
    try {
      return GameConfig.isModerator(name) && !ADMINS.some(u => u.trim().toLowerCase() === key);
    } catch {
      return false;
    }
  },

  isModName(name: string): boolean {
    return this.isBuiltInModName(name) || this.isSavedModName(name);
  },

  listedModNames(): string[] {
    const out: string[] = [];
    const seen: string[] = [];
    const add = (name: string) => {
      const shown = name.trim();
      const key = shown.toLowerCase();
      if (!key) return;
      if (ADMINS.some(u => u.trim().toLowerCase() === key)) return;
      if (seen.indexOf(key) === -1) {
        seen.push(key);
        out.push(shown);
      }
    };
    MODS.forEach(add);
    try { GameConfig.MODERATOR_LIST.forEach(add); } catch {}
    savedMods.forEach(add);
    out.sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()));
    return out;
  },

  /**
   * Check if a player is an admin
   */
  isAdmin(player: hz.Player): boolean {
    let name = '';
    try { name = player.name.get().trim().toLowerCase(); } catch { return false; }
    if (!name) return false;
    return ADMINS.some(u => u.trim().length > 0 && u.toLowerCase() === name);
  },

  /**
   * Check if a player is a mod or higher
   */
  isModOrHigher(player: hz.Player): boolean {
    const name = player.name.get().toLowerCase();
    const listed = (list: string[]) => list.some(u => u.trim().length > 0 && u.toLowerCase() === name);
    return listed(ADMINS) || listed(MODS) || listed(savedMods);
  },

  /**
   * Check if a player is an editor or higher
   */
  isEditorOrHigher(player: hz.Player): boolean {
    const name = player.name.get().toLowerCase();
    const listed = (list: string[]) => list.some(u => u.trim().length > 0 && u.toLowerCase() === name);
    return listed(ADMINS) || listed(MODS) || listed(EDITORS) || listed(savedMods);
  },

  /** Resolve a live world player by id. Packet wrappers can be stale or forged. */
  resolvePlayer(world: hz.World, player: hz.Player | undefined | null): hz.Player | null {
    if (!player) return null;
    try {
      if (!player.isValidReference.get()) return null;
    } catch {
      return null;
    }
    try {
      return world.getPlayers().find(p => p.id === player.id) ?? null;
    } catch {
      return null;
    }
  },

  /** Server-side admin pad check. Uses the live player, not a packet wrapper. */
  hasAdminAccess(world: hz.World, player: hz.Player | undefined | null, entity?: hz.Entity): boolean {
    const resolved = this.resolvePlayer(world, player);
    if (!resolved) return false;
    try {
      return this.hasAccess(resolved, entity);
    } catch {
      return false;
    }
  },

  /**
   * In-game staff menu. Same people who can open the old joke menu:
   * access lists or GameConfig moderators.
   */
  canRunAdminTools(world: hz.World, player: hz.Player | undefined | null): boolean {
    const resolved = this.resolvePlayer(world, player);
    if (!resolved) return false;
    try {
      if (this.hasAccess(resolved)) return true;
    } catch {}
    try {
      return GameConfig.isModerator(resolved.name.get());
    } catch {
      return false;
    }
  },

  /** Full admin commands: boosts, stat edits, jump wave, end/reset match, global wipe. */
  canRunAdminCommands(world: hz.World, player: hz.Player | undefined | null, entity?: hz.Entity): boolean {
    if (!player) return false;
    try {
      if (this.isAdmin(player)) return true;
    } catch {}
    const resolved = this.resolvePlayer(world, player);
    if (resolved) {
      try {
        if (this.isAdmin(resolved)) return true;
      } catch {}
    }
    const live = resolved ?? player;
    if (entity) {
      try {
        const owner = entity.owner.get();
        let serverId = -1;
        try { serverId = world.getServerPlayer().id; } catch {}
        if (owner && owner.id !== serverId && live.id === owner.id) return true;
      } catch {}
    }
    return false;
  },

  /** Moderation and match flow: kick, ban, lobby, down, restart wave, skip wave. */
  canRunModCommands(world: hz.World, player: hz.Player | undefined | null): boolean {
    return this.canRunAdminTools(world, player);
  },
};
