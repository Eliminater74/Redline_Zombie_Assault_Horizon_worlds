import * as hz from 'horizon/core';
import { GameConfig } from 'GameConfig';
import { Events } from 'Events';

/**
 * PERSISTENCE MANAGER
 * 
 * Central static library for all Persistent Storage and Leaderboard operations.
 * Use this class instead of calling world.persistentStorage directly.
 * 
 * PREVENTS:
 * - Distributed key names (uses GameConfig)
 * - Inconsistent logic (e.g. one script resetting wave but not leaderboard)
 * - Race conditions
 */
export class PersistenceManager {
  /** After an admin wipe, do not write the wave they were already on back over the 0. */
  private static waveSaveBlocked = new Set<number>();

  static blockWaveSave(playerId: number): void {
    this.waveSaveBlocked.add(playerId);
  }

  static allowWaveSave(playerId: number): void {
    this.waveSaveBlocked.delete(playerId);
  }

  // ===========================================================================
  // SAVE OPERATIONS
  // ===========================================================================

  /**
   * Saves the player's highest wave.
   * Updates BOTH Persistent Storage and 'HighestWave' Leaderboard.
   * Only updates if the new wave is higher than previous validation (Leaderboard handles this check automatically for score, but we double check for persistence).
   */
  static saveWave(world: hz.World, player: hz.Player, wave: number) {
    if (!player || !player.isValidReference.get()) return;
    if (this.waveSaveBlocked.has(player.id)) {
      console.log(`[Persistence] Kept wiped wave for ${player.name.get()}. Refused to save ${wave}`);
      return;
    }

    try {
      // 1. Leaderboard (Auto-Max check)
      if (world.leaderboards) {
         world.leaderboards.setScoreForPlayer(GameConfig.LEADERBOARD_WAVE, player, wave, false);
      }

      // 2. Persistent Storage (Manual Max check)
      const currentHigh = world.persistentStorage.getPlayerVariable<number>(player, GameConfig.WAVE_KEY) ?? 0;
      console.log(`[Persistence] Checking Wave for ${player.name.get()}: New=${wave}, OldBest=${currentHigh}`);
      
      if (wave > currentHigh) {
         world.persistentStorage.setPlayerVariable(player, GameConfig.WAVE_KEY, wave);
         console.log(`[Persistence] Saved new Best Wave for ${player.name.get()}: ${wave}`);
      }
    } catch (e) {
      console.error(`[Persistence] Error saving wave for ${player.name.get()}:`, e);
    }
  }

  /**
   * Saves/Updates Kills.
   * Typically called when a player leaves or periodically.
   * NOTE: For live kill counting, we often blindly overwrite with the accurate tracked value from PlayerManager.
   */
  static saveKills(world: hz.World, player: hz.Player, totalKills: number) {
    if (!player || !player.isValidReference.get()) return;

    try {
      const stored = world.persistentStorage.getPlayerVariable<number>(player, GameConfig.KILLS_KEY) ?? 0;
      if (totalKills < stored) {
        console.warn(`[Persistence] Kept kills for ${player.name.get()}: stored ${stored}, refused ${totalKills}`);
        return;
      }
      if (world.leaderboards) {
        world.leaderboards.setScoreForPlayer(GameConfig.LEADERBOARD_KILLS, player, totalKills, true);
      }
      world.persistentStorage.setPlayerVariable(player, GameConfig.KILLS_KEY, totalKills);
    } catch (e) {
      console.error(`[Persistence] Error saving kills for ${player.name.get()}:`, e);
    }
  }

  /** Saves the best kill streak. A lower value is ignored. Also writes the BestStreak leaderboard. */
  static saveBestStreak(world: hz.World, player: hz.Player, streak: number) {
    if (!player || !player.isValidReference.get()) return;
    try {
      const stored = world.persistentStorage.getPlayerVariable<number>(player, GameConfig.STREAK_KEY) ?? 0;
      if (streak < stored) return;
      world.persistentStorage.setPlayerVariable(player, GameConfig.STREAK_KEY, streak);
      if (world.leaderboards) {
        world.leaderboards.setScoreForPlayer(GameConfig.LEADERBOARD_STREAK, player, streak, false);
      }
    } catch (e) {
      console.error(`[Persistence] Error saving streak for ${player.name.get()}:`, e);
    }
  }

  /** Saves lifetime waves survived. A lower value is ignored. */
  static saveWavesSurvived(world: hz.World, player: hz.Player, waves: number) {
    if (!player || !player.isValidReference.get()) return;
    try {
      const stored = world.persistentStorage.getPlayerVariable<number>(player, GameConfig.WAVES_SURVIVED_KEY) ?? 0;
      if (waves < stored) return;
      world.persistentStorage.setPlayerVariable(player, GameConfig.WAVES_SURVIVED_KEY, waves);
    } catch (e) {
      console.error(`[Persistence] Error saving waves survived for ${player.name.get()}:`, e);
    }
  }

  /**
   * Saves/Updates Headshots.
   */
  static saveHeadshots(world: hz.World, player: hz.Player, totalHeadshots: number) {
    if (!player || !player.isValidReference.get()) return;

    try {
      const stored = world.persistentStorage.getPlayerVariable<number>(player, GameConfig.HEADSHOTS_KEY) ?? 0;
      if (totalHeadshots < stored) {
        console.warn(`[Persistence] Kept headshots for ${player.name.get()}: stored ${stored}, refused ${totalHeadshots}`);
        return;
      }
      if (world.leaderboards) {
        world.leaderboards.setScoreForPlayer(GameConfig.LEADERBOARD_HEADSHOTS, player, totalHeadshots, true);
      }
      world.persistentStorage.setPlayerVariable(player, GameConfig.HEADSHOTS_KEY, totalHeadshots);
    } catch (e) {
      console.error(`[Persistence] Error saving headshots for ${player.name.get()}:`, e);
    }
  }

  /**
   * Saves/Updates XP and Level.
   */
  static saveXP(world: hz.World, player: hz.Player, xp: number, level: number) {
    if (!player || !player.isValidReference.get()) return;

    try {
       const stored = world.persistentStorage.getPlayerVariable<number>(player, GameConfig.XP_KEY);
       if (typeof stored === 'number' && stored > xp) {
         console.warn(`[Persistence] Kept XP ${stored} for ${player.name.get()}. Refused to save ${xp}.`);
         return;
       }
       // 1. Leaderboard (Level Sync)
       if (world.leaderboards) {
         world.leaderboards.setScoreForPlayer(GameConfig.LEADERBOARD_LEVEL, player, level, true);
       }

       // 2. Persistent Storage
       world.persistentStorage.setPlayerVariable(player, GameConfig.XP_KEY, xp);
       world.persistentStorage.setPlayerVariable(player, GameConfig.LEVEL_KEY, level);
    } catch (e) {
       console.error(`[Persistence] Error saving XP for ${player.name.get()}:`, e);
    }
  }


  // ===========================================================================
  // RESET OPERATIONS (Admin Tools)
  // ===========================================================================

  /** World Number is the editor default. Accept `{ epoch }` too if an Object save was used. */
  private static readEpochValue(value: unknown): number {
    if (typeof value === 'number' && value > 0) return value;
    if (value && typeof value === 'object') {
      const record = value as { epoch?: unknown, value?: unknown };
      const nested = typeof record.epoch === 'number' ? record.epoch : record.value;
      if (typeof nested === 'number' && nested > 0) return nested;
    }
    return 0;
  }

  static getWorldStatsEpoch(world: hz.World): number {
    try {
      const value = world.persistentStorageWorld.getWorldVariable<number | { epoch: number }>(GameConfig.WORLD_STATS_EPOCH_KEY);
      return this.readEpochValue(value);
    } catch {
      return 0;
    }
  }

  static bumpWorldStatsEpoch(world: hz.World): number {
    const next = this.getWorldStatsEpoch(world) + 1;
    try {
      world.persistentStorageWorld.setWorldVariableAcrossAllInstancesAsync<number>(GameConfig.WORLD_STATS_EPOCH_KEY, next)
        .catch(e => console.error('[Persistence] Failed to bump stats epoch', e));
    } catch (e) {
      console.error('[Persistence] Failed to bump stats epoch', e);
    }
    return next;
  }

  static stampStatsEpoch(world: hz.World, player: hz.Player, epoch: number): void {
    try {
      world.persistentStorage.setPlayerVariable(player, GameConfig.STATS_EPOCH_KEY, epoch);
    } catch {}
  }

  /** Wipe a returning player if a global reset happened while they were away. */
  static applyPendingGlobalReset(world: hz.World, player: hz.Player): boolean {
    if (!player || !player.isValidReference.get()) return false;
    const worldEpoch = this.getWorldStatsEpoch(world);
    if (worldEpoch <= 0) return false;
    let playerEpoch = 0;
    try {
      const saved = world.persistentStorage.getPlayerVariable<number>(player, GameConfig.STATS_EPOCH_KEY);
      if (typeof saved === 'number') playerEpoch = saved;
    } catch {}
    if (playerEpoch >= worldEpoch) return false;
    this.resetAllStats(world, player);
    this.stampStatsEpoch(world, player, worldEpoch);
    return true;
  }

  /**
   * FULL RESET: Wipes Kills, Headshots, Wave, XP, Level, and Ammo.
   */
  static resetAllStats(world: hz.World, player: hz.Player) {
    if (!player || !player.isValidReference.get()) return;

    console.log(`[Persistence] !!! FULL RESET for ${player.name.get()} !!!`);

    try {
      // 1. Persistent Storage
      world.persistentStorage.setPlayerVariable(player, GameConfig.WAVE_KEY, 0);
      world.persistentStorage.setPlayerVariable(player, GameConfig.KILLS_KEY, 0);
      world.persistentStorage.setPlayerVariable(player, GameConfig.STREAK_KEY, 0);
      world.persistentStorage.setPlayerVariable(player, GameConfig.WAVES_SURVIVED_KEY, 0);
      world.persistentStorage.setPlayerVariable(player, GameConfig.HEADSHOTS_KEY, 0);
      world.persistentStorage.setPlayerVariable(player, GameConfig.XP_KEY, 0);
      world.persistentStorage.setPlayerVariable(player, GameConfig.LEVEL_KEY, 0);
      world.persistentStorage.setPlayerVariable(player, GameConfig.AMMO_KEY, 0);

      // 2. Leaderboards
      if (world.leaderboards) {
        world.leaderboards.setScoreForPlayer(GameConfig.LEADERBOARD_WAVE, player, 0, true);
        world.leaderboards.setScoreForPlayer(GameConfig.LEADERBOARD_KILLS, player, 0, true);
        world.leaderboards.setScoreForPlayer(GameConfig.LEADERBOARD_HEADSHOTS, player, 0, true);
        world.leaderboards.setScoreForPlayer(GameConfig.LEADERBOARD_LEVEL, player, 0, true);
        world.leaderboards.setScoreForPlayer(GameConfig.LEADERBOARD_AMMO, player, 0, true);
        world.leaderboards.setScoreForPlayer(GameConfig.LEADERBOARD_STREAK, player, 0, true);
      }
    } catch (e) {
      console.error(`[Persistence] Error resetting stats for ${player.name.get()}:`, e);
    }
  }

  /**
   * WAVE RESET ONLY: For debugging or seasonal resets.
   */
  static resetWaveOnly(world: hz.World, player: hz.Player) {
    if (!player || !player.isValidReference.get()) return;

    try {
      world.persistentStorage.setPlayerVariable(player, GameConfig.WAVE_KEY, 0);
      if (world.leaderboards) {
        world.leaderboards.setScoreForPlayer(GameConfig.LEADERBOARD_WAVE, player, 0, true);
      }
      console.log(`[Persistence] Wave reset for ${player.name.get()}`);
    } catch (e) {
      console.error(`[Persistence] Error resetting wave for ${player.name.get()}:`, e);
    }
  }

  static resetKillsOnly(world: hz.World, player: hz.Player) {
    if (!player || !player.isValidReference.get()) return;
    try {
        world.persistentStorage.setPlayerVariable(player, GameConfig.KILLS_KEY, 0);
        if (world.leaderboards) world.leaderboards.setScoreForPlayer(GameConfig.LEADERBOARD_KILLS, player, 0, true);
    } catch(e) {}
  }

  static resetHeadshotsOnly(world: hz.World, player: hz.Player) {
    if (!player || !player.isValidReference.get()) return;
    try {
        world.persistentStorage.setPlayerVariable(player, GameConfig.HEADSHOTS_KEY, 0);
        if (world.leaderboards) world.leaderboards.setScoreForPlayer(GameConfig.LEADERBOARD_HEADSHOTS, player, 0, true);
    } catch(e) {}
  }

  static readAmmo(world: hz.World, player: hz.Player): number {
    try {
      const stored = world.persistentStorage.getPlayerVariable<number>(player, GameConfig.AMMO_KEY);
      return typeof stored === 'number' && stored > 0 ? stored : 0;
    } catch {
      return 0;
    }
  }

  static saveAmmo(world: hz.World, player: hz.Player, totalAmmo: number) {
    if (!player || !player.isValidReference.get()) return;
    try {
      const stored = this.readAmmo(world, player);
      if (totalAmmo < stored) {
        console.warn(`[Persistence] Kept ammo for ${player.name.get()}: stored ${stored}, refused ${totalAmmo}`);
        if (world.leaderboards && stored > 0) {
          world.leaderboards.setScoreForPlayer(GameConfig.LEADERBOARD_AMMO, player, stored, false);
        }
        return;
      }
      if (world.leaderboards) {
        world.leaderboards.setScoreForPlayer(GameConfig.LEADERBOARD_AMMO, player, totalAmmo, false);
      }
      world.persistentStorage.setPlayerVariable(player, GameConfig.AMMO_KEY, totalAmmo);
    } catch (e) {
      console.error(`[Persistence] Error saving ammo for ${player.name.get()}:`, e);
    }
  }

  static resetAmmoOnly(world: hz.World, player: hz.Player) {
    if (!player || !player.isValidReference.get()) return;
    try {
        world.persistentStorage.setPlayerVariable(player, GameConfig.AMMO_KEY, 0);
        if (world.leaderboards) world.leaderboards.setScoreForPlayer(GameConfig.LEADERBOARD_AMMO, player, 0, true);
    } catch(e) {}
  }
}
