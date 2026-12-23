import * as hz from 'horizon/core';

export const Events = {
  // --- ZOMBIE EVENTS ---
  queueZombie: new hz.LocalEvent<{ zombie: hz.Entity, health?: number, speed?: number, wave?: number, isBoss: boolean, bossName: string }>('queueZombie'),
  reviveZombie: new hz.NetworkEvent<{ zombie: hz.Entity, health?: number, speed?: number, wave?: number, position?: hz.Vec3, isBoss: boolean, bossName: string }>('reviveZombie'),
  zombieDeath: new hz.NetworkEvent<{ zombie: hz.Entity, killer?: hz.Player, deathPos?: hz.Vec3, seq?: number, isBoss: boolean, bossName: string }>('zombieDeath'),
  // Client still reports the hit. The server ignores damage and uses source/weaponId.
  hitZombie: new hz.NetworkEvent<{ damage: number, instigator?: hz.Player, hitPos?: hz.Vec3, seq?: number, source?: 'gun' | 'knife', weaponId?: number }>('hitZombie'),
  // Joke target: a shotgun ray hit a player. Broadcast; the server checks the name.
  hitJokeTarget: new hz.NetworkEvent<{ shooter: hz.Player, target: hz.Player, seq: number }>('hitJokeTarget'),
  // Server tells the killer's HUD and scripts that the joke target went down.
  jokeTargetKill: new hz.LocalEvent<{ killer: hz.Player }>('jokeTargetKill'),
  // Server-only. The admin menu panel opens or closes the menu for one mod.
  jokeMenuOpen: new hz.LocalEvent<{ player: hz.Player, open: boolean }>('jokeMenuOpen'),
  // Server-only. The admin menu panel asks GameAdmin to run one command.
  adminMenuAction: new hz.LocalEvent<{ player: hz.Player, action: string, targetWave: number, targetName: string, duration?: string }>('adminMenuAction'),
  // Server-only. GameAdmin tells the menu panel what the command did.
  adminMenuResult: new hz.LocalEvent<{ player: hz.Player, text: string }>('adminMenuResult'),
  // Server-only. Ray pick tells the admin menu which player was hit.
  adminMenuPicked: new hz.LocalEvent<{ player: hz.Player, name: string }>('adminMenuPicked'),
  // Server-only. Admin menu DEBUG button. HUD shows or hides the spawn overlay.
  adminDebugSet: new hz.LocalEvent<{ player: hz.Player, on: boolean }>('adminDebugSet'),
  // Server-only. HUD asks to add/remove/refresh a name. PlayerManager checks the open-menu flag.
  jokeListEdit: new hz.LocalEvent<{ action: string, name: string, player: hz.Player }>('jokeListEdit'),
  // Server sends the saved joke list to the HUD and to mods with the menu open.
  jokeListState: new hz.NetworkEvent<{ names: string[] }>('jokeListState'),
  zombieHitAnim: new hz.NetworkEvent<{ zombie: hz.Entity }>('zombieHitAnim'),
  attackSFX: new hz.NetworkEvent<{ pos: hz.Vec3 }>('attackSFX'),
  playerHeadshot: new hz.LocalEvent<{ player: hz.Player }>("playerHeadshot"), // Server-side notification
  // Server-only. Level-up asks PlayerManager to write kills, headshots, and ammo now.
  flushPlayerStats: new hz.LocalEvent<{ player: hz.Player }>('flushPlayerStats'),
  // Server-only. Global reset already wiped storage. Clear in-memory stats too.
  globalStatsReset: new hz.LocalEvent<{}>('globalStatsReset'),
  playerCombo: new hz.NetworkEvent<{ multiplier: number, count: number }>('playerCombo'), // Targeted to specific player
  
  // OPTIMIZATION: Targeted Network Event
  // Only the targeted player receives proximity alerts.
  zombieProximity: new hz.LocalEvent<{ dist: number, pos: hz.Vec3, id: string, targetId: string }>('zombieProximity'),
  
  // --- ZOMBIE AI EVENTS ---
  gunshot: new hz.NetworkEvent<{ pos: hz.Vec3, seq?: number, shooter?: hz.Player }>('gunshot'), // Sound awareness for zombies (Network so client->server works)
  // Server-only. A shot, knife hit, or taken damage counts as AFK activity.
  playerActivity: new hz.LocalEvent<{ player: hz.Player }>('playerActivity'),
  zombieMoan: new hz.LocalEvent<{ pos: hz.Vec3 }>('zombieMoan'), // Random zombie ambient sounds

  // --- GAME LOOP EVENTS ---
  
  // 1. SAFE START (Client asks, Server decides)
  requestStart: new hz.NetworkEvent<{}>('requestStart'),

  // 2. ACTUAL START (Server tells everyone to go)
  startGame: new hz.NetworkEvent<{}>('startGame'),

  endGame: new hz.NetworkEvent<{}>('endGame'),
  // Server-only. GameAdmin fires this after the pad access check.
  clearSavedWaves: new hz.LocalEvent<{ player: hz.Player, actor?: hz.Player }>('clearSavedWaves'),
  newWave: new hz.LocalEvent<{ wave: number, bossName: string }>('newWave'),
  waveComplete: new hz.NetworkEvent<{ wave: number, duration: number }>('waveComplete'),

  // --- ZOMBIE COUNTER ---
  updateZombieCount: new hz.NetworkEvent<{
    count: number,
    total: number,
    waveTotal: number,
    remaining: number,
    loading: number,
    pending: number,
    toSpawn: number
  }>('updateZombieCount'),
  
  // --- KILL COUNTER ---
  updateKillCount: new hz.NetworkEvent<{ count: number, player: hz.Player }>('updateKillCount'),

  // 3. LATE JOINER SYNC (Server tells new player current stats)
  syncState: new hz.NetworkEvent<{ wave: number, isPlaying: boolean }>('syncState'),

  // --- PLAYER EVENTS ---
  hitPlayer: new hz.LocalEvent<{ player: hz.Player, pos: hz.Vec3, damage?: number }>('hitPlayer'),
  giveAmmo: new hz.NetworkEvent<{}>('giveAmmo'),
  // Sent to the player who used the admin ammo button. Their gun adds 1000 reserve.
  fillGun: new hz.NetworkEvent<{}>('fillGun'),
  // Joke target reward: the player's gun adds 100 reserve and fills the magazine (reserve kept).
  refillGun: new hz.NetworkEvent<{}>('refillGun'),
  // The player who used the admin health button. Server fills them to 100%.
  adminHeal: new hz.LocalEvent<{ player: hz.Player, actor?: hz.Player }>('adminHeal'),
  ammoPickedUp: new hz.LocalEvent<{ player: hz.Player }>('ammoPickedUp'),
  // Client or server. The server counts the pickup for MostAmmo and saved stats.
  requestAmmoPickup: new hz.NetworkEvent<{ player: hz.Player, id?: string }>('requestAmmoPickup'),
  speedPickedUp: new hz.LocalEvent<{ player: hz.Player }>('speedPickedUp'),
  // Client or server. The server starts the 2 minute timer.
  requestSpeedBoost: new hz.NetworkEvent<{ player: hz.Player }>('requestSpeedBoost'),
  // Admin button. The server counts down on that player's headset, then starts the boost.
  adminSpeedArm: new hz.LocalEvent<{ player: hz.Player, actor?: hz.Player, immediate?: boolean }>('adminSpeedArm'),
  // Server-only. Staff menu kick or ban. PlayerManager enforces the match block.
  adminPlayerBlock: new hz.LocalEvent<{ actor: hz.Player, name: string, action: string, duration?: string }>('adminPlayerBlock'),
  // Server-only. Staff menu asks for the saved ban and jail list.
  adminBanListRequest: new hz.LocalEvent<{ player: hz.Player }>('adminBanListRequest'),
  adminBanListState: new hz.LocalEvent<{ holds: { name: string, kind: string, label: string }[] }>('adminBanListState'),
  // Server-only. Admin menu asks to add or remove a saved mod.
  adminModListEdit: new hz.LocalEvent<{ player: hz.Player, action: string, name: string }>('adminModListEdit'),
  // Server-only. Staff menu asks for the saved mod list.
  adminModListRequest: new hz.LocalEvent<{ player: hz.Player }>('adminModListRequest'),
  // Saved extra mods. Scripts use this to refresh AccessControl.
  modListState: new hz.LocalEvent<{ names: string[] }>('modListState'),
  // Sent to the player who picked it up. Their client applies the move speed.
  // seconds is the full boost length when boosted is true, so the HUD can count down.
  applySpeedBoost: new hz.NetworkEvent<{ boosted: boolean, seconds?: number }>('applySpeedBoost'),
  
  // NEW: Reliable Initialization
  requestWeaponInit: new hz.NetworkEvent<{ requestor: hz.Player }>('requestWeaponInit'), // Client -> Server handshake
  initializeWeapon: new hz.NetworkEvent<{ player: hz.Player }>('initializeWeapon'),
  despawnAmmo: new hz.NetworkEvent<{ id: string }>('despawnAmmo'), // FIX: Server-side cleanup request
  // Same as ammo. Every client hides the ball, and the server deletes it.
  despawnSpeed: new hz.NetworkEvent<{ id: string, x: number, y: number, z: number }>('despawnSpeed'),
  forceCleanupAmmo: new hz.NetworkEvent<{ keepCount: number }>('forceCleanupAmmo'), // FIX: Broadcast to purge invisible/collected ammo
  healPlayer: new hz.LocalEvent<{ amount: number, player: hz.Player }>('healPlayer'),
  // Any client that owns a health pickup asks the server to heal the player. Health is server-side.
  requestHeal: new hz.NetworkEvent<{ player: hz.Player, amount: number }>('requestHeal'),
  // Server-only. Quit pad and AFK watchdog. Clients cannot broadcast a kill.
  killPlayer: new hz.LocalEvent<{ player: hz.Player, reason?: string }>('killPlayer'),
  playerDied: new hz.NetworkEvent<{ name: string }>('playerDied'),
  playerJoined: new hz.NetworkEvent<{ name: string }>('playerJoined'),

  // --- UI EVENTS ---
  viewAmmo: new hz.NetworkEvent<{
    ammo: number;
    totalAmmo: number;
    maxMag?: number;
    player?: hz.Player;
  }>('viewAmmo'),

  viewHealth: new hz.NetworkEvent<{ health: number, player: hz.Player }>('viewHealth'),
  // bossName is required. Horizon drops optional network-event fields, and an
  // empty string means a normal wave.
  viewWave: new hz.NetworkEvent<{ wave: number, bossName: string }>('viewWave'),
  // Per player. Empty text hides the second-wind line.
  viewSecondWind: new hz.NetworkEvent<{ text: string, player: hz.Player }>('viewSecondWind'),
  // percent is 0-100 in steps of 5. visible false hides the headset bar.
  viewBossHealth: new hz.NetworkEvent<{ percent: number, visible: boolean }>('viewBossHealth'),
  
  // STATS PANEL EVENT
  viewPlayerStats: new hz.NetworkEvent<{
    visits: number,
    highestWave: number,
    kills: number,
    headshots: number,
    ammo: number,
    bestStreak: number,
    wavesSurvived: number,
  }>('viewPlayerStats'),
  

  
  // --- END GAME EVENTS ---
  requestForceEnd: new hz.LocalEvent<{ player: hz.Player, playerName: string }>('requestForceEnd'),
  gameEnding: new hz.NetworkEvent<{ seconds: number, triggeredBy: string }>('gameEnding'),

  // --- WELCOME EVENT ---
  showWelcome: new hz.NetworkEvent<{ playerId: number, name: string, visits: number }>('showWelcome'),

  // --- GAME DOCTOR EVENTS ---
  requestStatus: new hz.NetworkEvent<{}>('requestStatus'),
  statusReport: new hz.NetworkEvent<{ 
      wave: number, 
      zombies: number, 
      total: number, 
      isSpawning: boolean, 
      uptime: number 
  }>('statusReport'),

  // --- ACCURACY (client-side shot count, shown on the stats panel) ---
  viewAccuracy: new hz.NetworkEvent<{ shots: number, hits: number, player: hz.Player }>('viewAccuracy'),

  // --- PLAYER LIST EVENTS ---
  updatePlayerList: new hz.NetworkEvent<{ 
      players: Array<{ name: string, status: string }> 
  }>('updatePlayerList'),

  // --- LEADERBOARD EVENTS ---
  updateLeaderboard: new hz.LocalEvent<{
      player: hz.Player,
      stat: 'kills' | 'headshots' | 'wave' | 'level' | 'ammo' | 'streak',
      value: number
  }>('updateLeaderboard'),

  // --- LEVEL SYSTEM EVENTS ---
  xpGain: new hz.NetworkEvent<{
      amount: number,
      reason: string,
      totalXP: number,
      level: number,
      progress: number
  }>('xpGain'),

  levelUp: new hz.NetworkEvent<{
      oldLevel: number,
      newLevel: number,
      totalXP: number
  }>('levelUp'),

  levelSync: new hz.NetworkEvent<{
      level: number,
      totalXP: number,
      progress: number,
      xpToNext: number
  }>('levelSync'),

  // --- GAME ADMIN EVENTS ---
  requestGameReset: new hz.LocalEvent<{ player: hz.Player, playerName: string }>('requestGameReset'),
  requestWaveReset: new hz.LocalEvent<{ player: hz.Player }>('requestWaveReset'),
  // targetWave 0 = next wave. targetWave N > 0 = jump to wave N.
  requestWaveSkip: new hz.LocalEvent<{ player: hz.Player, targetWave: number }>('requestWaveSkip'),

  // --- FREEZE RECOVERY ---
  // Server broadcasts this when a player has been position-and-rotation-stationary
  // for recoverySeconds during active gameplay. PlayerManager responds by calling
  // spawnPlayerAlive() (a native SpawnPointGizmo teleport) which reaches the client's
  // native engine layer and may unstick a frozen Horizon client before resorting to
  // a full AFK kill.
  freezeRecovery: new hz.NetworkEvent<{ player: hz.Player }>('freezeRecovery'),

  // Lobby trigger asks the HUD to move this player's saved clock zone.
  cycleClockZone: new hz.LocalEvent<{ player: hz.Player }>('cycleClockZone'),
};
