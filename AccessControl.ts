import * as hz from 'horizon/core';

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
];

/** Creators and moderators. Keep this in sync with GameConfig.MODERATOR_LIST. */
export const MODS: string[] = [
  "EliminatorPK",
  "bummertownbum",
  "SouthernRebelTX",
  "Crowe.775",
];

/** World editors (can edit but limited powers) */
export const EDITORS: string[] = [
  "bummertownbum",
];

/** Testers (limited access for testing) */
export const TESTERS: string[] = [];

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

    return false;
  },

  /**
   * Check if a player is an admin
   */
  isAdmin(player: hz.Player): boolean {
    const name = player.name.get().toLowerCase();
    return ADMINS.some(u => u.trim().length > 0 && u.toLowerCase() === name);
  },

  /**
   * Check if a player is a mod or higher
   */
  isModOrHigher(player: hz.Player): boolean {
    const name = player.name.get().toLowerCase();
    const listed = (list: string[]) => list.some(u => u.trim().length > 0 && u.toLowerCase() === name);
    return listed(ADMINS) || listed(MODS);
  },

  /**
   * Check if a player is an editor or higher
   */
  isEditorOrHigher(player: hz.Player): boolean {
    const name = player.name.get().toLowerCase();
    const listed = (list: string[]) => list.some(u => u.trim().length > 0 && u.toLowerCase() === name);
    return listed(ADMINS) || listed(MODS) || listed(EDITORS);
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
};
