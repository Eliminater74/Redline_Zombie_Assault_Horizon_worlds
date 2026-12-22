import * as hz from 'horizon/core';

/**
 * GAME CONFIGURATION
 * Centralizes constants and specific game settings.
 * 
 * GLOBAL RESET SYSTEM:
 * To reset ALL players (offline and online) effectively:
 * 1. We use a "Data Version" number.
 * 2. All storage keys include this version (e.g., "PlayerData:wave_v1").
 * 3. To reset, we simply increment the version (v1 -> v2).
 * 4. Use the derived keys below for all storage/leaderboard operations.
 *
 * NOTE: DATA_VERSION=1 preserves legacy unsuffixed keys for backward compatibility.
 * Version suffixing starts at DATA_VERSION >= 2.
 */

export class GameConfig {
  // INCREMENT THIS MANUALLY OR VIA ADMIN PANEL TO WIPE ALL DATA
  public static readonly DATA_VERSION = 1;

  // Base Keys
  private static readonly BASE_WAVE_KEY = "PlayerData:wave";
  private static readonly BASE_KILLS_KEY = "PlayerData:kills";
  private static readonly BASE_STREAK_KEY = "PlayerData:bestStreak";
  private static readonly BASE_WAVES_SURVIVED_KEY = "PlayerData:wavesSurvived";
  private static readonly BASE_HEADSHOTS_KEY = "PlayerData:headshots";
  private static readonly BASE_XP_KEY = "PlayerData:levelxp";
  private static readonly BASE_LEVEL_KEY = "PlayerData:plevel";
  private static readonly BASE_AMMO_KEY = "PlayerData:ammo";
  private static readonly BASE_TZ_KEY = "PlayerData:tz";
  private static readonly BASE_STATS_EPOCH_KEY = "PlayerData:statsEpoch";
  /** World Number, start at 0. Bumped by a global reset so offline players wipe on next join. */
  static readonly WORLD_STATS_EPOCH_KEY = "WorldData:statsEpoch";
  // Shared world list of joke target names, edited by the admin tool. World Object (string list).
  private static readonly BASE_JOKE_LIST_KEY = "WorldData:jokeTargetList";
  // Shared world list of banned player names (lowercase).
  private static readonly BASE_BAN_LIST_KEY = "WorldData:banList";
  // Extra mods added from the admin menu. World Object.
  private static readonly BASE_MOD_LIST_KEY = "WorldData:modList";

  private static withVersion(baseKey: string): string {
    if (this.DATA_VERSION <= 1) return baseKey;
    return `${baseKey}_v${this.DATA_VERSION}`;
  }

  // Dynamic Keys (Getters to ensure they always reflect current version)
  static get WAVE_KEY(): string { 
    return this.withVersion(this.BASE_WAVE_KEY); 
  }

  static get KILLS_KEY(): string { 
    return this.withVersion(this.BASE_KILLS_KEY); 
  }

  static get STREAK_KEY(): string {
    return this.withVersion(this.BASE_STREAK_KEY);
  }

  static get WAVES_SURVIVED_KEY(): string {
    return this.withVersion(this.BASE_WAVES_SURVIVED_KEY);
  }

  static get HEADSHOTS_KEY(): string {
    return this.withVersion(this.BASE_HEADSHOTS_KEY);
  }

  static get XP_KEY(): string {
    return this.withVersion(this.BASE_XP_KEY);
  }

  static get LEVEL_KEY(): string {
    return this.withVersion(this.BASE_LEVEL_KEY);
  }

  static get AMMO_KEY(): string {
    return this.withVersion(this.BASE_AMMO_KEY);
  }

  /** Zone index for the HUD clock. 0 is US Eastern. Number variable `tz` in the PlayerData group. */
  static get TZ_KEY(): string {
    return this.withVersion(this.BASE_TZ_KEY);
  }

  static get STATS_EPOCH_KEY(): string {
    return this.withVersion(this.BASE_STATS_EPOCH_KEY);
  }

  /** World variable with the saved joke target names (lowercase, added by admins/mods). */
  static get JOKE_LIST_KEY(): string {
    return this.BASE_JOKE_LIST_KEY;
  }

  /** World variable with banned player names. */
  static get BAN_LIST_KEY(): string {
    return this.BASE_BAN_LIST_KEY;
  }

  /** World variable with extra mod names added from the admin menu. */
  static get MOD_LIST_KEY(): string {
    return this.BASE_MOD_LIST_KEY;
  }

  // Leaderboard Names (Match these in the World Editor!)
  static get LEADERBOARD_WAVE(): string {
    return "HighestWave";
  }

  static get LEADERBOARD_KILLS(): string {
    return "MostKills";
  }

  static get LEADERBOARD_HEADSHOTS(): string {
    return "MostHeadshots";
  }

  static get LEADERBOARD_LEVEL(): string {
    return "ExperienceLevel";
  }

  static get LEADERBOARD_AMMO(): string {
    return "MostAmmo";
  }

  static get LEADERBOARD_STREAK(): string {
    return "BestStreak";
  }

  // ========================================================================
  // MODERATION
  // ========================================================================
  // List of player names who have Moderator privileges (Kick, Ban, AFK Exempt)
  // Add new moderators here.
  public static readonly MODERATOR_LIST = [
    "Eliminater74", 
    "EliminatorPK", 
    "bummertownbum",
    "SouthernRebelTX",
    "Crowe.775"
  ];

  /** Every 4th wave that is not a boss wave is a DOUBLE XP round. */
  static isDoubleXpWave(waveNum: number): boolean {
    return waveNum > 0 && waveNum % 4 === 0 && waveNum % 5 !== 0;
  }

  static isModerator(playerName: string): boolean {
      if (!playerName) return false;
      return this.MODERATOR_LIST.some(mod => mod.trim().length > 0 && mod.toLowerCase() === playerName.toLowerCase());
  }
}
