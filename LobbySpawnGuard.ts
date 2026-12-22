import * as hz from 'horizon/core';
import { AccessControl } from 'AccessControl';
import { Events } from 'Events';
import { matchPlaying } from 'GameState';
import { holdMovingDecks, movingDecks } from 'MovingPlatform';

/**
 * LOBBY SPAWN GUARD
 * Ensures players spawn on the lobby platform correctly.
 *
 * The moving lobby can leave its start position before a joining avatar
 * has collision. Horizon then drops them on the roof under the platform,
 * and it does that again several seconds later. This script holds the
 * deck still and places them on it through that whole window.
 * A spawn gizmo parented to the deck is left alone. Moving one by hand
 * throws it off the platform.
 *
 * Editors are still placed on join. The catch zone below the platform
 * does not pull editors back, so they can walk the lower world.
 *
 * Join placement is for the lobby only. A match start cancels those
 * retries so a player who already spawned into the fight is not pulled
 * back onto the deck. A player who joins during a match is left for
 * PlayerManager, which holds them at dead spawn until the next wave.
 */
class LobbySpawnGuard extends hz.Component<typeof LobbySpawnGuard> {
  static propsDefinition = {
    // 6 spawn points on the floating lobby platform
    lobbySpawn1: { type: hz.PropTypes.Entity },
    lobbySpawn2: { type: hz.PropTypes.Entity },
    lobbySpawn3: { type: hz.PropTypes.Entity },
    lobbySpawn4: { type: hz.PropTypes.Entity },
    lobbySpawn5: { type: hz.PropTypes.Entity },
    lobbySpawn6: { type: hz.PropTypes.Entity },
    
    // Optional: A trigger zone BELOW the platform to catch fallen players
    catchZone: { type: hz.PropTypes.Entity },
    
    // Delay before teleporting (allows physics to settle)
    spawnDelay: { type: hz.PropTypes.Number, default: 1.5 },
  };

  //--------------------------------------------------
  // EDITORS/CREATORS - Now uses shared AccessControl module
  //--------------------------------------------------

  private lobbySpawns: hz.Entity[] = [];
  /** Where each lobby spawn was when the world opened. */
  private spawnHome: hz.Vec3[] = [];
  private spawnIndex = 0; // Round-robin counter
  /** Spawn chosen for this player. Retries use the same one. */
  private assignedSpawn = new Map<number, hz.Entity>();
  // BUG FIX: Track per-player spawn-delay timers so cleanup() can cancel them
  // and players who leave during the delay window don't get teleported.
  private pendingSpawns = new Map<number, number[]>();

  start(): void {}

  preStart(): void {
    // Build list of available spawn points
    if (this.props.lobbySpawn1) this.lobbySpawns.push(this.props.lobbySpawn1);
    if (this.props.lobbySpawn2) this.lobbySpawns.push(this.props.lobbySpawn2);
    if (this.props.lobbySpawn3) this.lobbySpawns.push(this.props.lobbySpawn3);
    if (this.props.lobbySpawn4) this.lobbySpawns.push(this.props.lobbySpawn4);
    if (this.props.lobbySpawn5) this.lobbySpawns.push(this.props.lobbySpawn5);
    if (this.props.lobbySpawn6) this.lobbySpawns.push(this.props.lobbySpawn6);
    this.spawnHome = this.lobbySpawns.map(spawn => {
      const p = spawn.position.get();
      return new hz.Vec3(p.x, p.y, p.z);
    });

    // 1. Teleport players to lobby when they join
    this.connectCodeBlockEvent(
      this.entity,
      hz.CodeBlockEvents.OnPlayerEnterWorld,
      (player: hz.Player) => this.onPlayerJoin(player)
    );

    // Track players leaving so we can cancel their pending spawn timer.
    this.connectCodeBlockEvent(
      this.entity,
      hz.CodeBlockEvents.OnPlayerExitWorld,
      (player: hz.Player) => {
        this.clearPending(player.id);
        this.assignedSpawn.delete(player.id);
      }
    );

    // Match start moves everyone into the arena. Stop lobby retries first.
    this.connectNetworkBroadcastEvent(Events.startGame, () => this.clearAllPending());
    this.connectNetworkBroadcastEvent(Events.endGame, () => this.clearAllPending());

    // 2. Catch zone for fallen players
    if (this.props.catchZone) {
      this.connectCodeBlockEvent(
        this.props.catchZone,
        hz.CodeBlockEvents.OnPlayerEnterTrigger,
        (player: hz.Player) => this.rescuePlayer(player)
      );
    }

  }

  // HORIZON BUG WORKAROUND: Timer/Interval race conditions after destroy — cancel all timers in cleanup().
  cleanup(): void {
    this.pendingSpawns.forEach((_timers, playerId) => this.clearPending(playerId));
    this.pendingSpawns.clear();
    this.assignedSpawn.clear();
  }

  private isEditor(player: hz.Player): boolean {
    return AccessControl.hasAccess(player, this.entity);
  }

  private onPlayerJoin(player: hz.Player) {
    if (this.lobbySpawns.length === 0) return;
    try {
      if (player.id === this.world.getServerPlayer().id) return;
    } catch { return; }

    // Mid-match joiners wait at dead spawn and enter on the next wave.
    // Lobby retries would yank them off that wait spot, and would also
    // yank a starter back out of the arena if they began within 11 seconds.
    if (matchPlaying) return;

    // The engine places the body again after the first teleport, onto the
    // roof, once the deck has already moved. Hold the floor and keep
    // putting them back until that second drop is over.
    holdMovingDecks();
    this.clearPending(player.id);
    const delays = [0, 1500, 3000, 5000, 8000, 11000];
    const timers: number[] = [];
    for (let i = 0; i < delays.length; i++) {
      const pick = i === 0;
      const timer = this.async.setTimeout(() => {
        if (matchPlaying) return;
        try { if (!player.isValidReference.get()) return; } catch { return; }
        this.teleportToLobby(player, pick);
      }, delays[i]);
      timers.push(timer);
    }
    this.pendingSpawns.set(player.id, timers);
    console.log(`[LobbySpawnGuard] Holding the lobby under ${player.name.get()}`);
  }

  private clearPending(playerId: number) {
    const timers = this.pendingSpawns.get(playerId);
    if (!timers) return;
    for (const timer of timers) this.async.clearTimeout(timer);
    this.pendingSpawns.delete(playerId);
  }

  private clearAllPending() {
    const ids: number[] = [];
    this.pendingSpawns.forEach((_timers, playerId) => ids.push(playerId));
    for (let i = 0; i < ids.length; i++) this.clearPending(ids[i]);
  }

  private rescuePlayer(player: hz.Player) {
    if (this.isEditor(player)) return; // Editors can go anywhere
    if (matchPlaying) return; // In-match falls are not a lobby rescue

    // Player fell into catch zone - teleport them back onto the deck.
    this.teleportToLobby(player, true);
  }

  private teleportToLobby(player: hz.Player, pickNew: boolean) {
    if (this.lobbySpawns.length === 0) return;

    let spawn = this.assignedSpawn.get(player.id);
    if (!spawn || pickNew) {
      spawn = this.lobbySpawns[this.spawnIndex % this.lobbySpawns.length];
      this.spawnIndex++;
      this.assignedSpawn.set(player.id, spawn);
    }

    this.placeOnDeck(player, spawn);
  }

  /**
   * A spawn parented to the moving lobby already rides the deck.
   * Moving that gizmo by hand throws it off the platform.
   * A loose spawn is shifted to where the deck is now, then the joining
   * player is moved there. A teleport by itself still lands on the roof.
   */
  private placeOnDeck(player: hz.Player, spawn: hz.Entity) {
    const spot = this.deckSpot(spawn);
    if (!this.hasParent(spawn)) {
      try { spawn.position.set(spot); } catch {}
    }
    try { player.position.set(spot); } catch {}
    try { spawn.as(hz.SpawnPointGizmo)?.teleportPlayer(player); } catch {}
  }

  private deckSpot(spawn: hz.Entity): hz.Vec3 {
    const live = spawn.position.get();
    if (this.hasParent(spawn)) return new hz.Vec3(live.x, live.y, live.z);

    const index = this.lobbySpawns.indexOf(spawn);
    const origin = this.spawnHome[index];
    if (!origin) return new hz.Vec3(live.x, live.y, live.z);

    const deck = this.deckNear(origin);
    if (!deck) return new hz.Vec3(live.x, live.y, live.z);

    const now = deck.entity.position.get();
    return new hz.Vec3(
      origin.x + (now.x - deck.home.x),
      origin.y + (now.y - deck.home.y),
      origin.z + (now.z - deck.home.z)
    );
  }

  private hasParent(entity: hz.Entity): boolean {
    try {
      return entity.parent.get() != null;
    } catch {
      return false;
    }
  }

  /** The moving platform this spawn was built on, if one started nearby. */
  private deckNear(origin: hz.Vec3) {
    let best: (typeof movingDecks)[number] | null = null;
    let bestSq = 120 * 120;
    for (const deck of movingDecks) {
      const dx = deck.home.x - origin.x;
      const dy = deck.home.y - origin.y;
      const dz = deck.home.z - origin.z;
      const sq = dx * dx + dy * dy + dz * dz;
      if (sq < bestSq) {
        bestSq = sq;
        best = deck;
      }
    }
    return best;
  }
}

hz.Component.register(LobbySpawnGuard);

