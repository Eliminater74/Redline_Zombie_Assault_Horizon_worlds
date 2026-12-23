import * as hz from 'horizon/core';
import { GameConfig } from 'GameConfig';
import { AccessControl } from 'AccessControl';
import { showCallout } from 'Callouts';
import { alivePlayerIds } from 'GameState';
import { findPlayerByName, moderateBlockReason } from 'PlayerLists';

export type HoldRecord = { name: string, kind: string, until: number };

export type HoldHost = {
  world: hz.World;
  entity: hz.Entity;
  props: {
    lobbySpawn?: hz.Entity;
    deadSpawn?: hz.Entity;
    HUD?: hz.Entity;
    adminMenuPanel?: hz.Entity;
    startButton?: hz.Entity;
    spawnPoint1?: hz.Entity;
    quitTrigger?: hz.Entity;
  };
  async: {
    setInterval(fn: () => void, ms: number): number;
    clearInterval(id: number): void;
    setTimeout(fn: () => void, ms: number): number;
  };
  pendingTimers: number[];
  isServer(): boolean;
  isPlaying(): boolean;
  livePlayer(player: hz.Player): hz.Player | null;
  pullFromMatch(player: hz.Player): void;
  menuOpen(id: number): boolean;
  moderate(actor: hz.Player, action: string, name: string): void;
  broadcastHolds(holds: { name: string, kind: string, label: string }[]): void;
  menuResult(player: hz.Player, text: string): void;
};

/** Kick, jail, and ban holds, including room lookup and timed release. */
export class PlayerHold {
  private kickedIds = new Set<number>();
  private holdTimer: number | null = null;
  private warnedMissingHoldSpawn = false;
  private jailHoldSpawn: hz.Entity | undefined;
  private bannedHoldSpawn: hz.Entity | undefined;

  constructor(private host: HoldHost) {}

  start(): void {
    if (this.holdTimer !== null) this.host.async.clearInterval(this.holdTimer);
    this.holdTimer = this.host.async.setInterval(() => this.tick(), 5000);
    this.findHoldSpawns();
    this.host.pendingTimers.push(this.host.async.setTimeout(() => this.findHoldSpawns(), 2000));
  }

  stop(): void {
    if (this.holdTimer !== null) {
      this.host.async.clearInterval(this.holdTimer);
      this.holdTimer = null;
    }
  }

  clearKick(playerId: number): void {
    this.kickedIds.delete(playerId);
  }

  isBlocked(player: hz.Player): boolean {
    if (this.kickedIds.has(player.id)) return true;
    return this.activeHold(player) !== null;
  }

  blockedReason(player: hz.Player): string {
    if (this.kickedIds.has(player.id)) return "YOU WERE KICKED FROM THE MATCH";
    const hold = this.activeHold(player);
    if (hold && hold.kind === 'jail') return "YOU ARE IN JAIL";
    return "YOU ARE BANNED FROM THIS WORLD";
  }

  sendToHold(player: hz.Player, reason: string, announce: boolean = true): void {
    if (this.host.isPlaying() && alivePlayerIds.has(player.id)) this.host.pullFromMatch(player);
    const spawn = this.holdSpawnFor(player);
    try { spawn?.as(hz.SpawnPointGizmo)?.teleportPlayer(player); } catch {}
    if (announce) showCallout(this.host.world, player, reason, 4, 'warn');
  }

  holdBlockedJoiner(player: hz.Player): void {
    const delays = [800, 2000, 4000];
    for (let i = 0; i < delays.length; i++) {
      this.host.pendingTimers.push(this.host.async.setTimeout(() => {
        const live = this.host.livePlayer(player);
        if (!live || !this.isBlocked(live)) return;
        this.sendToHold(live, this.blockedReason(live), false);
      }, delays[i]));
    }
  }

  sendBanList(): void {
    this.pruneExpiredHolds();
    const holds = this.readHoldList().map(row => ({
      name: row.name,
      kind: row.kind,
      label: (row.kind === 'jail' ? 'JAIL ' : 'BAN ') + this.holdLabel(row.until),
    }));
    this.host.broadcastHolds(holds);
  }

  onBanListRequest(data: { player: hz.Player }): void {
    if (!this.host.isServer()) return;
    const actor = AccessControl.resolvePlayer(this.host.world, data.player);
    if (!actor || !AccessControl.canRunModCommands(this.host.world, actor)) return;
    this.sendBanList();
  }

  onPlayerBlock(data: { actor: hz.Player, name: string, action: string, duration?: string }): void {
    if (!this.host.isServer()) return;
    const actor = AccessControl.resolvePlayer(this.host.world, data.actor);
    if (!actor || !AccessControl.canRunModCommands(this.host.world, actor)) return;
    if (!this.host.menuOpen(actor.id)) return;
    const action = data.action;
    const shownName = (data.name ?? '').trim();
    if (!shownName) return;

    if (action === 'unban' || action === 'unjail') {
      const key = shownName.toLowerCase();
      const want = action === 'unjail' ? 'jail' : 'ban';
      const list = this.readHoldList();
      const idx = list.findIndex(row => row.name === key && row.kind === want);
      if (idx === -1) {
        showCallout(this.host.world, actor, shownName + (want === 'jail' ? " IS NOT IN JAIL" : " IS NOT BANNED"), 2, 'warn');
      } else {
        list.splice(idx, 1);
        this.saveHoldList(list);
        const online = findPlayerByName(this.host.world, shownName);
        if (online && !this.isBlocked(online)) {
          try { this.host.props.lobbySpawn?.as(hz.SpawnPointGizmo)?.teleportPlayer(online); } catch {}
        }
        showCallout(this.host.world, actor, (want === 'jail' ? "UNJAILED " : "UNBANNED ") + shownName, 2, 'info');
      }
      this.sendBanList();
      this.host.menuResult(actor, idx === -1 ? shownName + ' is not held' : (want === 'jail' ? 'Unjailed ' : 'Unbanned ') + shownName);
      return;
    }

    if (action === 'lobby' || action === 'down') {
      this.host.moderate(actor, action, shownName);
      return;
    }

    if (action !== 'kick' && action !== 'ban' && action !== 'jail') return;
    const target = findPlayerByName(this.host.world, shownName);
    if (action === 'kick' && !target) {
      showCallout(this.host.world, actor, shownName + " IS NOT IN THE WORLD", 2, 'warn');
      return;
    }
    if (target) {
      const blocked = moderateBlockReason(actor, target, action);
      if (blocked) {
        showCallout(this.host.world, actor, blocked, 2, 'warn');
        return;
      }
    }

    if (action === 'ban' || action === 'jail') {
      const key = shownName.toLowerCase();
      const list = this.readHoldList().filter(row => row.name !== key);
      list.push({ name: key, kind: action === 'jail' ? 'jail' : 'ban', until: this.holdUntil(data.duration || 'perm') });
      this.saveHoldList(list);
      this.sendBanList();
    }

    if (target) {
      if (action === 'kick') this.kickedIds.add(target.id);
      this.sendToHold(target, this.blockedReason(target));
    }
    const text = action === 'ban' ? 'Banned ' + shownName : (action === 'jail' ? 'Jailed ' + shownName : 'Kicked ' + shownName);
    showCallout(this.host.world, actor, text.toUpperCase(), 2, 'info');
    this.host.menuResult(actor, text);
  }

  private tick(): void {
    if (!this.host.isServer()) return;
    const released = this.pruneExpiredHolds();
    released.forEach(name => {
      const player = findPlayerByName(this.host.world, name);
      if (!player) return;
      try { this.host.props.lobbySpawn?.as(hz.SpawnPointGizmo)?.teleportPlayer(player); } catch {}
      showCallout(this.host.world, player, "YOUR HOLD IS OVER. YOU CAN PLAY AGAIN.", 4, 'info');
    });
    if (released.length > 0) this.sendBanList();
    try {
      this.host.world.getPlayers().forEach(p => {
        try {
          if (!p || !this.isBlocked(p)) return;
          if (this.isNearHoldCell(p)) return;
          this.sendToHold(p, this.blockedReason(p), false);
        } catch {}
      });
    } catch {}
  }

  private readHoldList(): HoldRecord[] {
    const out: HoldRecord[] = [];
    const add = (name: string, kind: string, until: number) => {
      const key = String(name).trim().toLowerCase();
      if (!key) return;
      const existing = out.findIndex(row => row.name === key);
      const next = { name: key, kind: kind === 'jail' ? 'jail' : 'ban', until: until > 0 ? until : 0 };
      if (existing === -1) out.push(next);
      else out[existing] = next;
    };
    try {
      const raw = this.host.world.persistentStorageWorld.getWorldVariable<any>(GameConfig.BAN_LIST_KEY);
      if (Array.isArray(raw)) {
        raw.forEach(n => add(String(n), 'ban', 0));
      } else if (raw && typeof raw === 'object') {
        if (Array.isArray(raw.names)) raw.names.forEach((n: string) => add(String(n), 'ban', 0));
        if (Array.isArray(raw.entries)) {
          raw.entries.forEach((row: { name?: string, kind?: string, until?: number }) => {
            if (!row) return;
            add(String(row.name ?? ''), String(row.kind ?? 'ban'), Number(row.until ?? 0));
          });
        }
      }
    } catch {}
    return out;
  }

  private saveHoldList(list: HoldRecord[]): void {
    try {
      this.host.world.persistentStorageWorld.setWorldVariableAcrossAllInstancesAsync<{ entries: HoldRecord[] }>(
        GameConfig.BAN_LIST_KEY,
        { entries: list }
      ).catch(e => console.warn("[PlayerManager] Could not save ban list: " + e));
    } catch (e) {
      console.warn("[PlayerManager] Could not save ban list: " + e);
    }
  }

  private pruneExpiredHolds(): string[] {
    const now = Date.now();
    const list = this.readHoldList();
    const keep: HoldRecord[] = [];
    const released: string[] = [];
    list.forEach(row => {
      if (row.until > 0 && row.until <= now) released.push(row.name);
      else keep.push(row);
    });
    if (released.length > 0) this.saveHoldList(keep);
    return released;
  }

  private holdUntil(duration: string): number {
    const key = (duration || 'perm').trim().toLowerCase();
    const now = Date.now();
    if (key === '15m') return now + 15 * 60 * 1000;
    if (key === '30m') return now + 30 * 60 * 1000;
    if (key === '1h') return now + 60 * 60 * 1000;
    if (key === '3d') return now + 3 * 24 * 60 * 60 * 1000;
    if (key === 'day') return this.nextEasternMidnight(now);
    return 0;
  }

  private nextEasternMidnight(now: number): number {
    const offsetHours = this.isEasternDst(now) ? -4 : -5;
    const local = now + offsetHours * 60 * 60 * 1000;
    const dayMs = 24 * 60 * 60 * 1000;
    const nextLocalMidnight = Math.floor(local / dayMs) * dayMs + dayMs;
    return nextLocalMidnight - offsetHours * 60 * 60 * 1000;
  }

  private isEasternDst(now: number): boolean {
    const year = new Date(now).getUTCFullYear();
    const start = this.nthSundayUtc(year, 2, 2) + 7 * 60 * 60 * 1000;
    const end = this.nthSundayUtc(year, 10, 1) + 6 * 60 * 60 * 1000;
    return now >= start && now < end;
  }

  private nthSundayUtc(year: number, month: number, nth: number): number {
    const first = Date.UTC(year, month, 1);
    const weekday = new Date(first).getUTCDay();
    const day = 1 + ((7 - weekday) % 7) + (nth - 1) * 7;
    return Date.UTC(year, month, day);
  }

  private holdLabel(until: number): string {
    if (!until) return 'PERM';
    const left = until - Date.now();
    if (left <= 0) return '0m';
    const mins = Math.ceil(left / 60000);
    if (mins < 60) return mins + 'm';
    const hours = Math.ceil(mins / 60);
    if (hours < 48) return hours + 'h';
    return Math.ceil(hours / 24) + 'd';
  }

  private activeHold(player: hz.Player): HoldRecord | null {
    try {
      const key = player.name.get().trim().toLowerCase();
      const now = Date.now();
      const list = this.readHoldList();
      for (let i = 0; i < list.length; i++) {
        const row = list[i];
        if (row.name !== key) continue;
        if (row.until > 0 && row.until <= now) return null;
        return row;
      }
    } catch {}
    return null;
  }

  private findHoldSpawns(): void {
    this.jailHoldSpawn = this.findNamedHoldSpawn(true);
    this.bannedHoldSpawn = this.findNamedHoldSpawn(false);
    if (this.jailHoldSpawn) console.log("[PlayerManager] Jail Time spawn found");
    else console.warn("[PlayerManager] Could not find Admin: Spawn_Jail");
    if (this.bannedHoldSpawn) console.log("[PlayerManager] Banned spawn found");
    else console.warn("[PlayerManager] Could not find Admin: Spawn_Banned");
  }

  private findNamedHoldSpawn(jail: boolean): hz.Entity | undefined {
    const tags = jail
      ? ['Spawn_Jail', 'Admin: Spawn_Jail', 'jailSpawn']
      : ['Spawn_Banned', 'Admin: Spawn_Banned', 'bannedSpawn'];
    for (let i = 0; i < tags.length; i++) {
      try {
        const hits = this.host.world.getEntitiesWithTags([tags[i]]);
        if (hits && hits.length > 0) return hits[0];
      } catch {}
    }
    const needles = jail ? ['spawn_jail', 'jailspawn'] : ['spawn_banned', 'bannedspawn'];
    const seen: string[] = [];
    const seeds: (hz.Entity | undefined)[] = [
      this.host.entity, this.host.props.lobbySpawn, this.host.props.deadSpawn, this.host.props.HUD, this.host.props.adminMenuPanel,
      this.host.props.startButton, this.host.props.spawnPoint1, this.host.props.quitTrigger,
    ];
    for (let i = 0; i < seeds.length; i++) {
      const found = this.searchHoldSpawnTree(seeds[i], needles, seen);
      if (found) return found;
    }
    return undefined;
  }

  private searchHoldSpawnTree(seed: hz.Entity | undefined, needles: string[], seen: string[]): hz.Entity | undefined {
    if (!seed) return undefined;
    let root = seed;
    try {
      let parent = root.parent.get();
      let guard = 0;
      while (parent && guard < 32) {
        root = parent;
        parent = root.parent.get();
        guard++;
      }
    } catch {}
    return this.walkHoldSpawn(root, needles, seen, 0);
  }

  private walkHoldSpawn(entity: hz.Entity, needles: string[], seen: string[], depth: number): hz.Entity | undefined {
    if (!entity || depth > 40) return undefined;
    let id = '';
    try { id = String(entity.id); } catch { return undefined; }
    if (seen.indexOf(id) !== -1) return undefined;
    seen.push(id);
    try {
      const name = (entity.name.get() || '').toLowerCase().replace(/\s+/g, '');
      for (let i = 0; i < needles.length; i++) {
        if (name.indexOf(needles[i]) !== -1) return entity;
      }
    } catch {}
    try {
      const kids = entity.children.get() || [];
      for (let i = 0; i < kids.length; i++) {
        const found = this.walkHoldSpawn(kids[i], needles, seen, depth + 1);
        if (found) return found;
      }
    } catch {}
    return undefined;
  }

  private holdSpawnFor(player: hz.Player): hz.Entity | undefined {
    if (!this.jailHoldSpawn || !this.bannedHoldSpawn) this.findHoldSpawns();
    const hold = this.activeHold(player);
    const jail = this.kickedIds.has(player.id) || (hold !== null && hold.kind === 'jail');
    const first = jail ? this.jailHoldSpawn : this.bannedHoldSpawn;
    const second = jail ? this.bannedHoldSpawn : this.jailHoldSpawn;
    if (first) return first;
    if (second) {
      if (!this.warnedMissingHoldSpawn) {
        console.warn("[PlayerManager] Hold spawn is empty. Using the other cell.");
        this.warnedMissingHoldSpawn = true;
      }
      return second;
    }
    if (!this.warnedMissingHoldSpawn) {
      console.warn("[PlayerManager] Could not find Spawn_Jail or Spawn_Banned. Falling back to lobby.");
      this.warnedMissingHoldSpawn = true;
    }
    return this.host.props.lobbySpawn;
  }

  private isNearHoldCell(player: hz.Player): boolean {
    const spawn = this.holdSpawnFor(player);
    if (!spawn) return false;
    try {
      const a = player.position.get();
      const b = spawn.position.get();
      const dx = a.x - b.x, dy = a.y - b.y, dz = a.z - b.z;
      return (dx * dx + dy * dy + dz * dz) <= 64;
    } catch {
      return false;
    }
  }
}
