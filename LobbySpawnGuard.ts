import * as hz from 'horizon/core';
import { AccessControl } from 'AccessControl';
import { movingDecks } from 'MovingPlatform';

/**
 * LOBBY SPAWN GUARD
 * Ensures players spawn on the lobby platform correctly.
 *
 * The moving lobby can leave its start position before a joining avatar
 * has collision. Horizon then drops them on the roof under the platform.
 * This script places them on the deck several times during that window,
 * and slides the spawn gizmo along with the deck if the deck has moved.
 *
 * Editors are still placed on join. The catch zone below the platform
 * does not pull editors back, so they can walk the lower world.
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

    // The engine often places the body AFTER the first teleport, back at the
    // spot the platform has already left. Repeat through the collision window.
    // Editors are included. They are the ones who test this, and the catch
    // zone below still lets them walk off on purpose.
    this.clearPending(player.id);
    const gap = Math.max(0.4, this.props.spawnDelay ?? 1.5) * 1000;
    const delays = [0, gap, gap * 2, gap * 3, gap * 4];
    const timers: number[] = [];
    for (let i = 0; i < delays.length; i++) {
      const pick = i === 0;
      const timer = this.async.setTimeout(() => {
        if (!player.isValidReference.get()) return;
        this.teleportToLobby(player, pick);
      }, delays[i]);
      timers.push(timer);
    }
    this.pendingSpawns.set(player.id, timers);
  }

  private clearPending(playerId: number) {
    const timers = this.pendingSpawns.get(playerId);
    if (!timers) return;
    for (const timer of timers) this.async.clearTimeout(timer);
    this.pendingSpawns.delete(playerId);
  }

  private rescuePlayer(player: hz.Player) {
    if (this.isEditor(player)) return; // Editors can go anywhere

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

    this.alignSpawnWithDeck(spawn);
    spawn.as(hz.SpawnPointGizmo)?.teleportPlayer(player);
  }

  /**
   * If the lobby deck has traveled, move this spawn by the same amount.
   * A spawn gizmo left at the start position drops the player onto the roof.
   * A gizmo that is already a child of the deck is already in the right place.
   */
  private alignSpawnWithDeck(spawn: hz.Entity) {
    const index = this.lobbySpawns.indexOf(spawn);
    const origin = this.spawnHome[index];
    if (!origin) return;

    const deck = this.deckNear(origin);
    if (!deck) return;

    const now = deck.entity.position.get();
    const dx = now.x - deck.home.x;
    const dy = now.y - deck.home.y;
    const dz = now.z - deck.home.z;
    if (dx * dx + dy * dy + dz * dz < 0.04) return;

    spawn.position.set(new hz.Vec3(origin.x + dx, origin.y + dy, origin.z + dz));
  }

  /** The moving platform this spawn was built on, if one started nearby. */
  private deckNear(origin: hz.Vec3) {
    let best: (typeof movingDecks)[number] | null = null;
    let bestSq = 40 * 40;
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

