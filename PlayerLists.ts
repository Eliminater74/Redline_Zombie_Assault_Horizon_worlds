import * as hz from 'horizon/core';
import { AccessControl } from 'AccessControl';

/** Read a world Object list stored as a bare array or `{ names: [] }`. */
export function readNameList(world: hz.World, key: string): string[] {
  try {
    const raw = world.persistentStorageWorld.getWorldVariable<string[] | { names?: string[] }>(key);
    const list = Array.isArray(raw) ? raw : (raw && Array.isArray(raw.names) ? raw.names : []);
    const out: string[] = [];
    list.forEach(n => {
      const s = String(n).trim().toLowerCase();
      if (s.length > 0 && out.indexOf(s) === -1) out.push(s);
    });
    return out;
  } catch {
    return [];
  }
}

export function saveNameList(world: hz.World, key: string, list: string[], label: string): void {
  try {
    world.persistentStorageWorld.setWorldVariableAcrossAllInstancesAsync<{ names: string[] }>(key, { names: list })
      .catch(e => console.warn("[PlayerManager] Could not save " + label + ": " + e));
  } catch (e) {
    console.warn("[PlayerManager] Could not save " + label + ": " + e);
  }
}

export function findPlayerByName(world: hz.World, name: string): hz.Player | null {
  const key = name.trim().toLowerCase();
  if (!key) return null;
  let serverId = -1;
  try { serverId = world.getServerPlayer().id; } catch {}
  try {
    const players = world.getPlayers();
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

/** Returns a callout if this staff member cannot act on the target. */
export function moderateBlockReason(actor: hz.Player, target: hz.Player, action: string): string | null {
  if (target.id === actor.id && action !== 'lobby') {
    return "YOU CANNOT MODERATE YOURSELF";
  }
  let targetIsAdmin = false;
  let targetIsMod = false;
  try { targetIsAdmin = AccessControl.isAdmin(target); } catch {}
  try { targetIsMod = AccessControl.isModOrHigher(target); } catch {}
  if (targetIsAdmin) return "YOU CANNOT MODERATE THE ADMIN";
  let actorIsAdmin = false;
  try { actorIsAdmin = AccessControl.isAdmin(actor); } catch {}
  if (targetIsMod && !actorIsAdmin) return "ONLY THE ADMIN CAN MODERATE A MOD";
  return null;
}
