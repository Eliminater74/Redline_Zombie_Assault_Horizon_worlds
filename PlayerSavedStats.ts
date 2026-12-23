import * as hz from 'horizon/core';
import { PersistenceManager } from 'PersistenceManager';

/** Lifetime kills, headshots, ammo, streak, and wave totals kept in memory. */
export class PlayerSavedStats {
  kills = new Map<number, number>();
  bestStreak = new Map<number, number>();
  wavesSurvived = new Map<number, number>();
  headshots = new Map<number, number>();
  ammo = new Map<number, number>();
  highestWave = new Map<number, number>();
  countedAmmoBoxes = new Set<string>();
  dirtyIds = new Set<number>();

  markDirty(player: hz.Player): void {
    this.dirtyIds.add(player.id);
  }

  write(world: hz.World, player: hz.Player): void {
    const kills = this.kills.get(player.id);
    if (kills !== undefined) PersistenceManager.saveKills(world, player, kills);
    const streak = this.bestStreak.get(player.id);
    if (streak !== undefined) PersistenceManager.saveBestStreak(world, player, streak);
    const waves = this.wavesSurvived.get(player.id);
    if (waves !== undefined) PersistenceManager.saveWavesSurvived(world, player, waves);
    const headshots = this.headshots.get(player.id);
    if (headshots !== undefined) PersistenceManager.saveHeadshots(world, player, headshots);
    const ammo = this.ammo.get(player.id);
    if (ammo !== undefined) {
      const storedAmmo = PersistenceManager.readAmmo(world, player);
      const keepAmmo = Math.max(ammo, storedAmmo);
      this.ammo.set(player.id, keepAmmo);
      PersistenceManager.saveAmmo(world, player, keepAmmo);
    }
    this.dirtyIds.delete(player.id);
  }

  flush(world: hz.World): void {
    if (this.dirtyIds.size === 0) return;
    const ids: number[] = [];
    this.dirtyIds.forEach(id => ids.push(id));
    this.dirtyIds.clear();
    const players = world.getPlayers();
    for (let i = 0; i < ids.length; i++) {
      const player = players.find(p => p.id === ids[i]);
      if (!player) continue;
      try {
        if (!player.isValidReference.get()) continue;
      } catch { continue; }
      this.write(world, player);
    }
  }

  resetPlayer(player: hz.Player): void {
    this.kills.set(player.id, 0);
    this.bestStreak.set(player.id, 0);
    this.wavesSurvived.set(player.id, 0);
    this.headshots.set(player.id, 0);
    this.ammo.set(player.id, 0);
    this.highestWave.set(player.id, 0);
    this.dirtyIds.delete(player.id);
  }

  clearPlayer(playerId: number): void {
    this.kills.delete(playerId);
    this.bestStreak.delete(playerId);
    this.wavesSurvived.delete(playerId);
    this.headshots.delete(playerId);
    this.ammo.delete(playerId);
    this.dirtyIds.delete(playerId);
  }
}
