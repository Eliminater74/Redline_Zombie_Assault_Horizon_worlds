import * as hz from 'horizon/core';
import { WeaponConfig, DefaultWeapon } from 'WeaponConfig';
import { alivePlayerIds } from 'GameState';

/** Knife damage. The server uses this and ignores the client number. */
export const KNIFE_DAMAGE = 100;

const lastHitAt = new Map<number, number>();

export type HitSource = 'gun' | 'knife';

export function resolveShooter(world: hz.World, instigator: hz.Player | undefined): hz.Player | null {
  if (!instigator) return null;
  try {
    if (!instigator.isValidReference.get()) return null;
  } catch {
    return null;
  }
  let player: hz.Player | null = null;
  try {
    player = world.getPlayers().find(p => p.id === instigator.id) ?? null;
  } catch {
    return null;
  }
  if (!player) return null;
  if (!alivePlayerIds.has(player.id)) return null;
  return player;
}

export function serverDamage(source: HitSource | undefined, weaponId: number | undefined): number {
  if (source === 'knife') return KNIFE_DAMAGE;
  const weapon = WeaponConfig.get(weaponId ?? -1) ?? DefaultWeapon;
  return weapon.damage;
}

export function allowHitRate(playerId: number, source: HitSource | undefined, weaponId: number | undefined): boolean {
  const now = Date.now();
  let minGap = 50;
  if (source === 'knife') {
    minGap = 900;
  } else {
    const weapon = WeaponConfig.get(weaponId ?? -1) ?? DefaultWeapon;
    minGap = Math.max(50, Math.floor(weapon.shootDelayS * 1000) - 15);
  }
  const last = lastHitAt.get(playerId) ?? 0;
  if (now - last < minGap) return false;
  lastHitAt.set(playerId, now);
  return true;
}

export function hitPosNearZombie(hitPos: hz.Vec3 | undefined, zombiePos: hz.Vec3, isBoss: boolean): boolean {
  if (!hitPos) return false;
  const dx = hitPos.x - zombiePos.x;
  const dy = hitPos.y - zombiePos.y;
  const dz = hitPos.z - zombiePos.z;
  const maxDist = isBoss ? 8 : 3.2;
  return (dx * dx + dy * dy + dz * dz) <= (maxDist * maxDist);
}

export function shooterInRange(shooter: hz.Player, zombiePos: hz.Vec3): boolean {
  try {
    const pos = shooter.position.get();
    const dx = pos.x - zombiePos.x;
    const dy = pos.y - zombiePos.y;
    const dz = pos.z - zombiePos.z;
    return (dx * dx + dy * dy + dz * dz) <= (90 * 90);
  } catch {
    return false;
  }
}
