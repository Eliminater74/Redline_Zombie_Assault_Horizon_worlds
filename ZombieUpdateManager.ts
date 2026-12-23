import * as hz from 'horizon/core';
import { Events } from 'Events';

/**
 * ============================================================================
 * ZOMBIE UPDATE MANAGER
 * ============================================================================
 *
 * OPTIMIZATION: Centralizes the frame update loop for all zombies.
 *
 * PROBLEM SOLVED:
 * Previously, each zombie registered its own hz.World.onUpdate listener.
 * With 15 zombies at 60 FPS, that's 900+ function calls per second just
 * for the entry check, even with internal throttling.
 *
 * SOLUTION:
 * This manager holds a SINGLE onUpdate hook and iterates all registered
 * zombies in one loop. Reduces 900+ calls/sec down to ~60 calls/sec.
 *
 * USAGE:
 * - Zombies call ZombieUpdateManager.register(zombie) on revive
 * - Zombies call ZombieUpdateManager.unregister(zombie) on death
 * - The manager calls zombie.update() each frame
 */

/**
 * Interface for objects that can be updated by the manager.
 * Zombies must implement this interface to be registered.
 */
export interface IUpdatable {
    /** Called each frame by the manager */
    update(): void;
    /** Unique identifier for deduplication (bigint for Horizon entity IDs) */
    getId(): bigint;
    /** Optional chest aim point for mobile aim assist. Null when dead or gone. */
    getAimPoint?(): hz.Vec3 | null;
    /** Optional check: true when the id is this zombie body or one of its colliders. */
    ownsEntity?(id: bigint): boolean;
    /** Optional gunshot hearing. The manager fans one server shot out to live zombies. */
    hearGunshot?(data: { pos: hz.Vec3, seq?: number }): void;
}

// ============================================================================
// MODULE-LEVEL REGISTRY (Avoids static property conflicts with hz.Component)
// ============================================================================

// ============================================================================
// MODULE-LEVEL REGISTRY (Avoids static property conflicts with hz.Component)
// ============================================================================

/** Map of all registered updatable zombies (Key: Entity ID) */
const zombieRegistry: Map<bigint, IUpdatable> = new Map();

/** Flag to prevent duplicate initialization */
let isInitialized: boolean = false;

// ============================================================================
// PUBLIC API (Called by Zombie.ts)
// ============================================================================

/**
 * Registers a zombie to receive update() calls each frame.
 * Call this when a zombie is revived/spawned.
 *
 * @param updatable - The zombie implementing IUpdatable interface
 */
export function registerZombie(updatable: IUpdatable): void {
    // Deduplication by Entity ID
    const id = updatable.getId();
    if (zombieRegistry.has(id)) {
        // console.warn(`[ZombieUpdateManager] Zombie ${id} already registered. Overwriting.`);
    }
    zombieRegistry.set(id, updatable);
}

/**
 * Unregisters a zombie from the update loop.
 * Call this when a zombie dies or is unloaded.
 *
 * @param updatable - The zombie to remove from updates
 */
export function unregisterZombie(updatable: IUpdatable): void {
    // Robust unregistration by ID
    try {
        const id = updatable.getId();
        zombieRegistry.delete(id);
    } catch (e) {
        // Fallback or ignore if ID access fails
    }
}

/**
 * Returns the current number of registered zombies.
 * Useful for debugging/monitoring.
 */
export function getRegisteredCount(): number {
    return zombieRegistry.size;
}

/**
 * True when this entity id belongs to a live, registered zombie.
 * The knife uses this so it only damages zombies, not players or pickups.
 */
export function isZombieRegistered(id: bigint): boolean {
    if (zombieRegistry.has(id)) return true;
    // Bullets hit child colliders. Check those too.
    let found = false;
    zombieRegistry.forEach((zombie) => {
        if (found) return;
        try {
            if (zombie.ownsEntity && zombie.ownsEntity(id)) found = true;
        } catch (e) { /* skip broken zombie */ }
    });
    return found;
}

/**
 * Chest points of all live zombies. Used by mobile aim assist in Gun.ts.
 * Keys do not matter here. Only valid points are returned.
 */
export function getZombieAimPoints(): hz.Vec3[] {
    const points: hz.Vec3[] = [];
    zombieRegistry.forEach((zombie) => {
        try {
            const point = zombie.getAimPoint ? zombie.getAimPoint() : null;
            if (point) points.push(point);
        } catch (e) { /* skip broken zombie */ }
    });
    return points;
}

/**
 * Clears all registered zombies.
 * Call this on game end to ensure clean state.
 */
export function clearAllZombies(): void {
    zombieRegistry.clear();
}

// ============================================================================
// ZOMBIE UPDATE MANAGER COMPONENT
// ============================================================================

/**
 * Component that drives the centralized zombie update loop.
 * Attach this script to any persistent object in the world (e.g., GameManager).
 * Only ONE instance should exist in the world.
 */
class ZombieUpdateManager extends hz.Component<typeof ZombieUpdateManager> {
    static propsDefinition = {};

    // =========================================================================
    // LIFECYCLE
    // =========================================================================

    /**
     * Called when the component starts.
     * Connects the single onUpdate hook that drives all zombie updates.
     */
    start(): void {
        // Prevent duplicate managers from running
        if (isInitialized) {
            console.warn("[ZombieUpdateManager] Duplicate instance detected, skipping initialization.");
            return;
        }

        isInitialized = true;

        // Clients still keep the live-zombie registry for gun hits, knife hits, and phone aim.
        // Only the server runs the AI tick.
        let onServer = false;
        try {
            onServer = this.world.getLocalPlayer().id === this.world.getServerPlayer().id;
        } catch (e) {
            onServer = false;
        }
        if (!onServer) return;

        // One gunshot listener for the whole pack. Each zombie used to subscribe on its own.
        this.connectNetworkBroadcastEvent(Events.gunshot, this.onGunshot.bind(this));

        // Connect the SINGLE frame update hook
        // This replaces 15+ individual hooks with just one
        this.connectLocalBroadcastEvent(hz.World.onUpdate, this.onFrameUpdate.bind(this));

        console.log("[ZombieUpdateManager] Initialized - Centralized update loop active.");
    }

    // BUG FIX: Without cleanup(), isInitialized stays true across script reloads,
    // preventing the new instance from connecting its update loop and silently killing all zombie AI.
    cleanup(): void {
        isInitialized = false;
        zombieRegistry.clear();
    }

    // =========================================================================
    // FRAME UPDATE LOOP
    // =========================================================================

    /**
     * Called every frame by hz.World.onUpdate.
     * Iterates all registered zombies and calls their update() method.
     *
     * PERFORMANCE NOTE:
     * This single loop replaces N separate onUpdate listeners.
     * The overhead of iterating a Map is negligible compared to
     * the cost of N separate event dispatches.
     */
    private onGunshot(data: { pos: hz.Vec3, seq?: number }): void {
        zombieRegistry.forEach((zombie) => {
            try {
                if (zombie.hearGunshot) zombie.hearGunshot(data);
            } catch (e) { /* skip broken zombie */ }
        });
    }

    private onFrameUpdate(): void {
        // Collect IDs to evict after iteration (can't mutate Map during forEach)
        const toEvict: bigint[] = [];

        zombieRegistry.forEach((updatable, id) => {
            try {
                updatable.update();
            } catch (e) {
                // Auto-evict zombies whose update() throws — prevents endless error spam
                // each frame for a zombie that is in a broken state.
                console.error("[ZombieUpdateManager] Auto-evicting broken zombie:", id, e);
                toEvict.push(id);
            }
        });

        toEvict.forEach(id => zombieRegistry.delete(id));
    }
}

// Register the component with Horizon
hz.Component.register(ZombieUpdateManager);
