import * as hz from 'horizon/core';
import * as ui from 'horizon/ui';
import { Events } from 'Events';
import { GameConfig } from 'GameConfig';
import { AccessControl } from 'AccessControl';
import { showCallout } from 'Callouts';
import { HUD_AdminMenu, AdminMenuRow, AdminMenuTab, AdminModRow, AdminHoldRow, AdminMenuList } from 'HUD_AdminMenu';
import { playerLookupMap } from 'GameState';

/**
 * ADMIN MENU PANEL
 * Attach this to its own Custom UI gizmo.
 * Display mode: Screen Overlay.
 * Input mode: Interactive, Blocking.
 *
 * The gameplay HUD stays No Interaction so the gun and movement keep working.
 * This panel stays hidden until an admin or mod opens the menu, and it is
 * shown only to the people who have it open.
 */
class HUD_AdminMenuPanel extends ui.UIComponent<typeof HUD_AdminMenuPanel> {
  static propsDefinition = {};

  // Keep the panel on the default Custom UI size. A taller ScrollView than the panel
  // leaves only the black title bar on screen.
  readonly panelWidth = 500;
  readonly panelHeight = 500;

  private menu: HUD_AdminMenu | null = null;
  private gestureInterval: number | null = null;
  private gestureWasActive = new Map<number, boolean>();
  private lastGestureToggle = new Map<number, number>();
  private openIds: number[] = [];
  private confirm = new Map<number, { action: string, until: number }>();
  private lastPress = new Map<number, number>();
  private savedNames: string[] = [];
  private debugOnIds = new Set<number>();
  private currentWave = 1;
  private adminCounts = { active: 0, toSpawn: 0 };
  private selectedNames = new Map<number, string>();
  private aimingIds: number[] = [];
  private bannedNames: AdminHoldRow[] = [];
  private holdDurations = new Map<number, string>();
  private savedModNames: string[] = [];
  /** Players who can open the staff menu. Gesture poll only checks these ids. */
  private staffIds = new Set<number>();
  private onlineRows = new Map<number, AdminMenuRow[]>();
  private onlinePage = new Map<number, number>();
  private savedPage = new Map<number, number>();
  private modsPage = new Map<number, number>();
  private heldPage = new Map<number, number>();
  private readonly listPageSize = 5;

  preStart(): void {
    if (!this.menu) this.menu = new HUD_AdminMenu(this);
    this.matchGameplayHudScale();
    this.hideFromEveryone();

    this.connectCodeBlockEvent(this.entity, hz.CodeBlockEvents.OnPlayerEnterWorld, (player) => {
      this.hideFromPlayer(player);
      this.applyMenuRole(player);
      this.refreshStaffIds();
      this.async.setTimeout(() => this.refreshStaffIds(), 1000);
    });
    this.connectCodeBlockEvent(this.entity, hz.CodeBlockEvents.OnPlayerExitWorld, (player) => {
      this.gestureWasActive.delete(player.id);
      this.lastGestureToggle.delete(player.id);
      this.debugOnIds.delete(player.id);
      this.lastPress.delete(player.id);
      this.staffIds.delete(player.id);
      this.clearAim(player.id);
      if (this.openIds.indexOf(player.id) !== -1) this.closeAdminMenu(player);
    });

    this.connectNetworkEvent(this.entity, Events.jokeListState, this.onJokeListState.bind(this));
    this.connectNetworkEvent(this.entity, Events.viewWave, this.onViewWave.bind(this));
    this.connectNetworkBroadcastEvent(Events.updateZombieCount, this.onUpdateZombieCount.bind(this));
    this.connectNetworkBroadcastEvent(Events.viewWave, this.onViewWave.bind(this));
    this.connectNetworkBroadcastEvent(Events.syncState, this.onSyncState.bind(this));
    this.connectLocalBroadcastEvent(Events.adminMenuResult, this.onAdminMenuResult.bind(this));
    this.connectLocalBroadcastEvent(Events.adminMenuPicked, this.onAdminMenuPicked.bind(this));
    this.connectLocalBroadcastEvent(Events.adminBanListState, this.onBanListState.bind(this));
    this.connectLocalBroadcastEvent(Events.modListState, this.onModListState.bind(this));
    this.connectNetworkBroadcastEvent(Events.updatePlayerList, () => this.refreshOpenLists());

    this.startGesturePoll();
  }

  start(): void {
    this.startGesturePoll();
    this.matchGameplayHudScale();
    this.hideFromEveryone();
    try {
      this.world.getPlayers().forEach(p => {
        this.hideFromPlayer(p);
        this.applyMenuRole(p);
      });
    } catch {}
    this.refreshStaffIds();
  }

  /** Gameplay HUD in this world is scaled to 0.53, 0.50, 0.39. Match that so the overlay does not cover the other panels. */
  private matchGameplayHudScale(): void {
    try { this.entity.scale.set(new hz.Vec3(0.53, 0.50, 0.39)); } catch {}
  }

  dispose(): void {
    if (this.gestureInterval !== null) {
      this.async.clearInterval(this.gestureInterval);
      this.gestureInterval = null;
    }
  }

  initializeUI(): ui.UINode {
    if (!this.menu) this.menu = new HUD_AdminMenu(this);
    return ui.View({
      style: { width: '100%', height: '100%' },
      children: [this.menu.createView()],
    });
  }

  private startGesturePoll(): void {
    if (this.gestureInterval !== null) return;
    this.gestureInterval = this.async.setInterval(() => this.checkGesture(), 100);
  }

  private canUseAdminMenu(player: hz.Player): boolean {
    try {
      if (AccessControl.hasAccess(player, this.entity)) return true;
    } catch {}
    try {
      if (GameConfig.isModerator(player.name.get())) return true;
    } catch {}
    try {
      return AccessControl.isSavedModName(player.name.get());
    } catch {
      return false;
    }
  }

  private isAdminPlayer(player: hz.Player): boolean {
    try {
      if (AccessControl.isAdmin(player)) return true;
    } catch {}
    try {
      const owner = this.entity.owner.get();
      let serverId = -1;
      try { serverId = this.world.getServerPlayer().id; } catch {}
      if (owner && owner.id !== serverId && owner.id === player.id) return true;
    } catch {}
    try {
      return AccessControl.canRunAdminCommands(this.world, player, this.entity);
    } catch {
      return false;
    }
  }

  private applyMenuRole(player: hz.Player): void {
    if (!this.menu) return;
    const admin = this.isAdminPlayer(player);
    this.menu.admin.set(admin, [player]);
    this.menu.role.set(admin ? 'admin' : 'mod', [player]);
    this.menu.title.set(admin ? 'ADMIN MENU' : 'MOD MENU', [player]);
  }

  private pressOnce(player: hz.Player): boolean {
    const now = Date.now();
    const last = this.lastPress.get(player.id) ?? 0;
    if (now - last < 250) return false;
    this.lastPress.set(player.id, now);
    return true;
  }

  private refreshStaffIds(): void {
    this.staffIds.clear();
    let players: hz.Player[] = [];
    try { players = this.world.getPlayers(); } catch { return; }
    let serverId = -1;
    try { serverId = this.world.getServerPlayer().id; } catch {}
    for (let i = 0; i < players.length; i++) {
      const p = players[i];
      try { if (!p || p.id === serverId || !p.isValidReference.get()) continue; } catch { continue; }
      if (this.canUseAdminMenu(p)) this.staffIds.add(p.id);
    }
  }

  private staffPlayer(id: number): hz.Player | null {
    const cached = playerLookupMap.get(id);
    if (cached) {
      try { if (cached.isValidReference.get()) return cached; } catch {}
    }
    try {
      return this.world.getPlayers().find(p => p.id === id) ?? null;
    } catch {
      return null;
    }
  }

  private checkGesture(): void {
    if (!this.menu) return;
    if (this.staffIds.size === 0) this.refreshStaffIds();
    const now = Date.now();
    this.staffIds.forEach(id => {
      const p = this.staffPlayer(id);
      if (!p) return;
      if (!this.canUseAdminMenu(p)) {
        this.staffIds.delete(id);
        this.gestureWasActive.delete(id);
        return;
      }
      let active = false;
      try { active = this.isGesture(p); } catch { active = false; }
      const wasActive = this.gestureWasActive.get(id) ?? false;
      const lastToggle = this.lastGestureToggle.get(id) ?? 0;
      // Aiming hides the buttons. A hand near the head must not reopen the menu.
      if (this.aimingIds.indexOf(id) !== -1) {
        this.gestureWasActive.set(id, active);
        return;
      }
      if (active && !wasActive && now - lastToggle >= 800) {
        this.lastGestureToggle.set(id, now);
        this.toggleMenu(p);
      }
      this.gestureWasActive.set(id, active);
    });
  }

  private isGesture(p: hz.Player): boolean {
    const head = p.head.position.get();
    const hand = p.leftHand.position.get();
    const dx = hand.x - head.x;
    const dy = hand.y - head.y;
    const dz = hand.z - head.z;
    const distSq = dx * dx + dy * dy + dz * dz;
    if (distSq < 0.04 * 0.04 || distSq > 0.75 * 0.75) return false;

    let forward = p.forward.get();
    let up = p.up.get();
    try {
      const headFwd = p.head.forward.get();
      const headUp = p.head.up.get();
      const fwdLenSq = headFwd.x * headFwd.x + headFwd.y * headFwd.y + headFwd.z * headFwd.z;
      if (fwdLenSq > 0.01) {
        forward = headFwd;
        up = headUp;
      }
    } catch {}

    const behind = -(dx * forward.x + dy * forward.y + dz * forward.z);
    if (behind < 0.04) return false;
    const alongUp = dx * up.x + dy * up.y + dz * up.z;
    if (alongUp < -0.32 || alongUp > 0.30) return false;

    const leftX = forward.y * up.z - forward.z * up.y;
    const leftY = forward.z * up.x - forward.x * up.z;
    const leftZ = forward.x * up.y - forward.y * up.x;
    const left = dx * leftX + dy * leftY + dz * leftZ;
    return left >= -0.12;
  }

  private toggleMenu(player: hz.Player): void {
    if (!this.menu) return;
    if (this.openIds.indexOf(player.id) !== -1) {
      this.closeAdminMenu(player);
      return;
    }
    this.openIds.push(player.id);
    const admin = this.isAdminPlayer(player);
    this.applyMenuRole(player);
    this.menu.tab.set('match', [player]);
    this.menu.visible.set(true, [player]);
    this.menu.aiming.set(false, [player]);
    this.menu.status.set('', [player]);
    this.menu.debugLabel.set(this.debugOnIds.has(player.id) ? 'DEBUG ON' : 'DEBUG OFF', [player]);
    this.menu.saved.set([], [player]);
    this.menu.banned.set(this.bannedNames.slice(), [player]);
    this.menu.holdDuration.set(this.holdDurations.get(player.id) ?? '15m', [player]);
    this.menu.online.set([], [player]);
    try {
      this.selectedNames.set(player.id, player.name.get());
      this.menu.selectedName.set(player.name.get(), [player]);
    } catch {}
    this.refreshMatchLine(player);
    this.refreshOnline(player);
    this.showForOpenPlayers();
    try { showCallout(this.world, player, admin ? "ADMIN MENU" : "MOD MENU", 2, 'info'); } catch {}
    try { this.sendLocalBroadcastEvent(Events.jokeMenuOpen, { player, open: true }); } catch {}
    try { this.sendLocalBroadcastEvent(Events.jokeListEdit, { action: 'refresh', name: '', player }); } catch {}
    try { this.sendLocalBroadcastEvent(Events.adminBanListRequest, { player }); } catch {}
    try { this.sendLocalBroadcastEvent(Events.adminModListRequest, { player }); } catch {}
  }

  jokeMenuClose(player: hz.Player): void {
    if (!this.pressOnce(player)) return;
    this.closeAdminMenu(player);
  }

  private closeAdminMenu(player: hz.Player): void {
    const idx = this.openIds.indexOf(player.id);
    if (idx !== -1) this.openIds.splice(idx, 1);
    this.clearAim(player.id);
    this.confirm.delete(player.id);
    this.selectedNames.delete(player.id);
    this.holdDurations.delete(player.id);
    this.onlineRows.delete(player.id);
    this.onlinePage.delete(player.id);
    this.savedPage.delete(player.id);
    this.modsPage.delete(player.id);
    this.heldPage.delete(player.id);
    this.setAimLock(player, false);
    if (this.menu) {
      this.menu.visible.set(false, [player]);
      this.menu.aiming.set(false, [player]);
      this.menu.online.set([], [player]);
      this.menu.saved.set([], [player]);
      this.menu.banned.set([], [player]);
      this.menu.mods.set([], [player]);
      this.menu.selectedName.set('', [player]);
      this.menu.status.set('', [player]);
    }
    this.showForOpenPlayers();
    try { this.sendLocalBroadcastEvent(Events.jokeMenuOpen, { player, open: false }); } catch {}
  }

  adminMenuSetTab(player: hz.Player, tab: AdminMenuTab): void {
    if (!this.pressOnce(player)) return;
    if (!this.canUseAdminMenu(player) || !this.menu) return;
    if (this.openIds.indexOf(player.id) === -1) return;
    if (this.aimingIds.indexOf(player.id) !== -1) return;
    if ((tab === 'tools' || tab === 'self' || tab === 'mods' || tab === 'move') && !this.isAdminPlayer(player)) return;
    this.menu.tab.set(tab, [player]);
    this.menu.status.set('', [player]);
    if (tab === 'players' || tab === 'hold' || tab === 'jokes' || tab === 'mods' || tab === 'move') this.refreshOnline(player);
    if (tab === 'match') this.refreshMatchLine(player);
  }

  adminMenuPage(player: hz.Player, list: AdminMenuList, dir: number): void {
    if (!this.pressOnce(player)) return;
    if (!this.canUseAdminMenu(player) || !this.menu) return;
    if (this.openIds.indexOf(player.id) === -1) return;
    if (this.aimingIds.indexOf(player.id) !== -1) return;
    if (list === 'online') this.onlinePage.set(player.id, (this.onlinePage.get(player.id) ?? 0) + dir);
    else if (list === 'saved') this.savedPage.set(player.id, (this.savedPage.get(player.id) ?? 0) + dir);
    else if (list === 'mods') this.modsPage.set(player.id, (this.modsPage.get(player.id) ?? 0) + dir);
    else this.heldPage.set(player.id, (this.heldPage.get(player.id) ?? 0) + dir);
    this.pushPagedLists(player);
  }

  adminMenuSelectPlayer(player: hz.Player, name: string): void {
    if (!this.pressOnce(player)) return;
    if (!this.canUseAdminMenu(player) || !this.menu) return;
    if (this.openIds.indexOf(player.id) === -1) return;
    if (this.aimingIds.indexOf(player.id) !== -1) return;
    this.selectedNames.set(player.id, name);
    this.menu.selectedName.set(name, [player]);
    this.menu.status.set('Selected ' + name, [player]);
    this.refreshOnline(player);
  }

  adminMenuTargetAction(player: hz.Player, action: string): void {
    const targetName = this.selectedNames.get(player.id) ?? '';
    if (!targetName) {
      if (this.menu) this.menu.status.set('Select a player first', [player]);
      return;
    }
    this.adminMenuAction(player, action, 0, targetName);
  }

  adminMenuUnban(player: hz.Player, name: string): void {
    this.adminMenuAction(player, 'unban', 0, name);
  }

  adminMenuRelease(player: hz.Player, name: string, kind: string): void {
    this.adminMenuAction(player, kind === 'jail' ? 'unjail' : 'unban', 0, name);
  }

  adminMenuSetDuration(player: hz.Player, duration: string): void {
    if (!this.pressOnce(player)) return;
    if (!this.canUseAdminMenu(player) || !this.menu) return;
    if (this.openIds.indexOf(player.id) === -1) return;
    const key = (duration || '15m').trim().toLowerCase();
    this.holdDurations.set(player.id, key);
    this.menu.holdDuration.set(key, [player]);
    this.menu.status.set('Hold time ' + key, [player]);
  }

  adminMenuAction(player: hz.Player, action: string, targetWave: number = 0, targetName: string = ''): void {
    if (!this.pressOnce(player)) return;
    if (!this.canUseAdminMenu(player) || !this.menu) return;
    if (this.openIds.indexOf(player.id) === -1) return;
    if (this.aimingIds.indexOf(player.id) !== -1 && action !== 'cancelAim') return;

    const adminOnly = action === 'endGame' || action === 'resetMatch' || action === 'globalReset'
      || action === 'skipToWave' || action === 'heal' || action === 'ammo' || action === 'speed'
      || action === 'gravLow' || action === 'gravHigh' || action === 'gravReset'
      || action === 'boostKills' || action === 'boostHeadshots' || action === 'resetSavedWave'
      || action === 'resetKills' || action === 'resetHeadshots' || action === 'goLobby' || action === 'goGame'
      || action === 'bringHere' || action === 'sendBack' || action === 'shrink' || action === 'grow' || action === 'resetSize'
      || action === 'nudgeUp' || action === 'nudgeDown' || action === 'nudgeLeft' || action === 'nudgeRight'
      || action === 'nudgeForward' || action === 'nudgeBack' || action === 'grab' || action === 'rayGrab'
      || action === 'rayPick' || action === 'dropGrab' || action === 'cancelAim';
    if (adminOnly && !this.isAdminPlayer(player)) {
      this.menu.status.set('ADMIN ONLY', [player]);
      return;
    }

    const needsConfirm = action === 'endGame' || action === 'resetMatch' || action === 'globalReset'
      || action === 'resetSavedWave' || action === 'resetKills' || action === 'resetHeadshots'
      || action === 'kick' || action === 'ban' || action === 'jail' || action === 'unban' || action === 'unjail' || action === 'down';
    if (needsConfirm) {
      const pending = this.confirm.get(player.id);
      const now = Date.now();
      const key = action + ':' + targetName;
      if (!pending || pending.action !== key || now > pending.until) {
        this.confirm.set(player.id, { action: key, until: now + 4000 });
        this.menu.status.set('Tap again to confirm', [player]);
        return;
      }
      this.confirm.delete(player.id);
    }

    this.menu.status.set('Working...', [player]);
    try {
      this.sendLocalBroadcastEvent(Events.adminMenuAction, { player, action, targetWave, targetName, duration: this.holdDurations.get(player.id) ?? '15m' });
    } catch {}
  }

  jokeMenuToggleDebug(player: hz.Player): void {
    if (!this.pressOnce(player)) return;
    if (!this.canUseAdminMenu(player) || !this.menu) return;
    if (this.debugOnIds.has(player.id)) this.debugOnIds.delete(player.id);
    else this.debugOnIds.add(player.id);
    const on = this.debugOnIds.has(player.id);
    this.menu.debugLabel.set(on ? 'DEBUG ON' : 'DEBUG OFF', [player]);
    this.menu.status.set(on ? 'Spawn counts on' : 'Spawn counts off', [player]);
    try { this.sendLocalBroadcastEvent(Events.adminDebugSet, { player, on }); } catch {}
  }

  jokeMenuRequest(player: hz.Player, action: string, name: string): void {
    if (!this.pressOnce(player)) return;
    if (!this.canUseAdminMenu(player)) return;
    if (this.aimingIds.indexOf(player.id) !== -1) return;
    if (this.menu) {
      let status = 'Removing ' + name + '...';
      if (action === 'add') status = 'Adding ' + name + '...';
      else if (action === 'lobby') status = 'Sending ' + name + ' to lobby...';
      else if (action === 'down') status = 'Downing ' + name + '...';
      this.menu.status.set(status, [player]);
    }
    try { this.sendLocalBroadcastEvent(Events.jokeListEdit, { action, name, player }); } catch {}
  }

  private onAdminMenuResult(data: { player: hz.Player, text: string }): void {
    if (!this.menu || !data || !data.player) return;
    const text = data.text || '';
    if (text.indexOf('GRABBING ') === 0) {
      this.closeAdminMenu(data.player);
      return;
    }
    if (text === 'POINT AT A PLAYER') {
      this.beginAim(data.player);
      return;
    }
    if (this.openIds.indexOf(data.player.id) === -1) return;
    if (this.aimingIds.indexOf(data.player.id) !== -1) this.endAim(data.player);
    this.menu.status.set(text, [data.player]);
    this.refreshMatchLine(data.player);
  }

  adminMenuCancelAim(player: hz.Player): void {
    if (!this.canUseAdminMenu(player) || !this.menu) return;
    if (this.openIds.indexOf(player.id) === -1) return;
    if (this.aimingIds.indexOf(player.id) === -1) return;
    this.adminMenuAction(player, 'cancelAim');
  }

  private beginAim(player: hz.Player): void {
    if (!this.menu || this.openIds.indexOf(player.id) === -1) return;
    if (this.aimingIds.indexOf(player.id) === -1) this.aimingIds.push(player.id);
    this.menu.visible.set(false, [player]);
    this.menu.aiming.set(true, [player]);
    this.setAimLock(player, true);
    this.showForOpenPlayers();
  }

  private endAim(player: hz.Player): void {
    this.clearAim(player.id);
    this.setAimLock(player, false);
    if (!this.menu || this.openIds.indexOf(player.id) === -1) return;
    this.menu.aiming.set(false, [player]);
    this.menu.visible.set(true, [player]);
    this.menu.tab.set('move', [player]);
    this.refreshOnline(player);
    this.showForOpenPlayers();
  }

  private setAimLock(player: hz.Player, aiming: boolean): void {
    try {
      this.sendNetworkBroadcastEvent(Events.adminAiming, { playerId: player.id, aiming });
    } catch {}
  }

  private clearAim(playerId: number): void {
    const idx = this.aimingIds.indexOf(playerId);
    if (idx !== -1) this.aimingIds.splice(idx, 1);
  }

  private onAdminMenuPicked(data: { player: hz.Player, name: string }): void {
    if (!data || !data.player || !data.name || !this.menu) return;
    if (this.openIds.indexOf(data.player.id) === -1) return;
    this.selectedNames.set(data.player.id, data.name);
    this.menu.selectedName.set(data.name, [data.player]);
    this.refreshOnline(data.player);
  }

  private onJokeListState(data: { names: string[] }): void {
    this.savedNames = Array.isArray(data.names) ? data.names.slice() : [];
    this.refreshOpenLists();
  }

  private onBanListState(data: { holds: AdminHoldRow[] }): void {
    this.bannedNames = Array.isArray(data.holds) ? data.holds.slice() : [];
    this.refreshOpenLists();
  }

  private onModListState(data: { names: string[] }): void {
    this.savedModNames = Array.isArray(data.names) ? data.names.slice() : [];
    AccessControl.setSavedMods(this.savedModNames);
    this.refreshStaffIds();
    this.refreshOpenLists();
  }

  adminModListEdit(player: hz.Player, action: string, name: string): void {
    if (!this.pressOnce(player)) return;
    if (!this.isAdminPlayer(player) || !this.menu) return;
    if (this.openIds.indexOf(player.id) === -1) return;
    if (action === 'remove') {
      const pending = this.confirm.get(player.id);
      const now = Date.now();
      const key = 'removeMod:' + name;
      if (!pending || pending.action !== key || now > pending.until) {
        this.confirm.set(player.id, { action: key, until: now + 4000 });
        this.menu.status.set('Tap again to confirm', [player]);
        return;
      }
      this.confirm.delete(player.id);
    }
    this.menu.status.set(action === 'add' ? 'Adding mod ' + name + '...' : 'Removing mod ' + name + '...', [player]);
    try { this.sendLocalBroadcastEvent(Events.adminModListEdit, { player, action, name }); } catch {}
  }

  private onViewWave(data: { wave: number, bossName: string }): void {
    this.currentWave = data.wave;
    this.refreshOpenMatchLines();
  }

  private onSyncState(data: { wave: number, isPlaying: boolean }): void {
    if (!data.isPlaying) return;
    this.currentWave = data.wave;
    this.refreshOpenMatchLines();
  }

  private onUpdateZombieCount(data: { count: number, remaining: number, toSpawn: number }): void {
    this.adminCounts = {
      active: Math.max(0, data.count),
      toSpawn: Math.max(0, data.toSpawn),
    };
    this.refreshOpenMatchLines();
  }

  private refreshMatchLine(player: hz.Player): void {
    if (!this.menu) return;
    const c = this.adminCounts;
    this.menu.matchLine.set(
      `Wave ${this.currentWave}   Zombies ${c.active} live, ${c.toSpawn} left to spawn`,
      [player]
    );
  }

  private refreshOnline(player: hz.Player): void {
    if (!this.menu) return;
    const rows: AdminMenuRow[] = [];
    let serverId = -1;
    try { serverId = this.world.getServerPlayer().id; } catch {}
    try {
      this.world.getPlayers().forEach(p => {
        try {
          if (!p || p.id === serverId) return;
          const name = p.name.get();
          if (!name) return;
          const selected = (this.selectedNames.get(player.id) ?? '').toLowerCase() === name.toLowerCase();
          let isMod = false;
          try { isMod = AccessControl.isAdmin(p) || AccessControl.isModName(name); } catch {}
          rows.push({ name, onList: this.savedNames.indexOf(name.toLowerCase()) !== -1, selected, isMod });
        } catch {}
      });
    } catch {}
    rows.sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
    this.onlineRows.set(player.id, rows);
    this.menu.holdDuration.set(this.holdDurations.get(player.id) ?? '15m', [player]);
    this.pushPagedLists(player);
  }

  private pageCount(total: number): number {
    return Math.max(1, Math.ceil(total / this.listPageSize));
  }

  private clampPage(page: number, total: number): number {
    const last = this.pageCount(total) - 1;
    if (page < 0) return 0;
    if (page > last) return last;
    return page;
  }

  private pageSlice<T>(rows: T[], page: number): T[] {
    const start = page * this.listPageSize;
    return rows.slice(start, start + this.listPageSize);
  }

  private pageLabel(page: number, total: number): string {
    return (page + 1) + ' / ' + this.pageCount(total);
  }

  private pushPagedLists(player: hz.Player): void {
    if (!this.menu) return;
    const online = this.onlineRows.get(player.id) ?? [];
    const onlinePage = this.clampPage(this.onlinePage.get(player.id) ?? 0, online.length);
    this.onlinePage.set(player.id, onlinePage);
    this.menu.online.set(this.pageSlice(online, onlinePage), [player]);
    this.menu.onlinePage.set(this.pageLabel(onlinePage, online.length), [player]);

    const savedPage = this.clampPage(this.savedPage.get(player.id) ?? 0, this.savedNames.length);
    this.savedPage.set(player.id, savedPage);
    this.menu.saved.set(this.pageSlice(this.savedNames, savedPage), [player]);
    this.menu.savedPage.set(this.pageLabel(savedPage, this.savedNames.length), [player]);

    const heldPage = this.clampPage(this.heldPage.get(player.id) ?? 0, this.bannedNames.length);
    this.heldPage.set(player.id, heldPage);
    this.menu.banned.set(this.pageSlice(this.bannedNames, heldPage), [player]);
    this.menu.heldPage.set(this.pageLabel(heldPage, this.bannedNames.length), [player]);

    const modRows: AdminModRow[] = AccessControl.listedModNames().map(name => ({
      name,
      saved: this.savedModNames.indexOf(name.toLowerCase()) !== -1 && !AccessControl.isBuiltInModName(name),
    }));
    const modsPage = this.clampPage(this.modsPage.get(player.id) ?? 0, modRows.length);
    this.modsPage.set(player.id, modsPage);
    this.menu.mods.set(this.pageSlice(modRows, modsPage), [player]);
    this.menu.modsPage.set(this.pageLabel(modsPage, modRows.length), [player]);
  }

  private refreshOpenLists(): void {
    if (this.openIds.length === 0) return;
    let players: hz.Player[] = [];
    try { players = this.world.getPlayers(); } catch { return; }
    for (let i = 0; i < this.openIds.length; i++) {
      const id = this.openIds[i];
      for (let j = 0; j < players.length; j++) {
        try {
          if (players[j].id === id) {
            this.refreshOnline(players[j]);
            break;
          }
        } catch {}
      }
    }
  }

  private refreshOpenMatchLines(): void {
    if (this.openIds.length === 0) return;
    let players: hz.Player[] = [];
    try { players = this.world.getPlayers(); } catch { return; }
    for (let i = 0; i < this.openIds.length; i++) {
      const id = this.openIds[i];
      for (let j = 0; j < players.length; j++) {
        try {
          if (players[j].id === id) {
            this.refreshMatchLine(players[j]);
            break;
          }
        } catch {}
      }
    }
  }

  private hideFromEveryone(): void {
    // Hide the whole overlay while the menu is closed so it cannot sit on top of the gameplay HUD.
    // The script still polls the gesture while the entity is hidden.
    try { this.entity.visible.set(false); } catch {}
    try { this.entity.resetVisibilityForPlayers(); } catch {}
    let players: hz.Player[] = [];
    try { players = this.world.getPlayers(); } catch { return; }
    let serverId = -1;
    try { serverId = this.world.getServerPlayer().id; } catch {}
    const hide: hz.Player[] = [];
    for (let i = 0; i < players.length; i++) {
      try {
        if (!players[i] || players[i].id === serverId) continue;
        hide.push(players[i]);
      } catch {}
    }
    if (hide.length === 0) return;
    try {
      this.entity.setVisibilityForPlayers(hide, hz.PlayerVisibilityMode.HiddenFrom);
    } catch {}
  }

  private hideFromPlayer(player: hz.Player): void {
    if (this.openIds.indexOf(player.id) !== -1) return;
    try {
      this.entity.setVisibilityForPlayers([player], hz.PlayerVisibilityMode.HiddenFrom);
    } catch {}
  }

  /** Blocking overlay is only present for admins who currently have the menu open. */
  private showForOpenPlayers(): void {
    if (this.openIds.length === 0) {
      this.hideFromEveryone();
      return;
    }
    let players: hz.Player[] = [];
    try { players = this.world.getPlayers(); } catch { return; }
    const openPlayers: hz.Player[] = [];
    const hiddenPlayers: hz.Player[] = [];
    let serverId = -1;
    try { serverId = this.world.getServerPlayer().id; } catch {}
    for (let i = 0; i < players.length; i++) {
      const p = players[i];
      try {
        if (!p || p.id === serverId) continue;
        if (this.openIds.indexOf(p.id) !== -1) openPlayers.push(p);
        else hiddenPlayers.push(p);
      } catch {}
    }
    try { this.entity.visible.set(true); } catch {}
    try {
      if (hiddenPlayers.length > 0) {
        this.entity.setVisibilityForPlayers(hiddenPlayers, hz.PlayerVisibilityMode.HiddenFrom);
      }
      if (openPlayers.length > 0) {
        this.entity.setVisibilityForPlayers(openPlayers, hz.PlayerVisibilityMode.VisibleTo);
      }
    } catch {}
  }
}

hz.Component.register(HUD_AdminMenuPanel);
