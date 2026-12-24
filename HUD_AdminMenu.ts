import * as hz from 'horizon/core';
import * as ui from 'horizon/ui';

export type AdminMenuRow = { name: string; onList: boolean; selected: boolean; isMod: boolean };
export type AdminModRow = { name: string; saved: boolean };
export type AdminHoldRow = { name: string; kind: string; label: string };
export type AdminMenuTab = 'match' | 'self' | 'players' | 'hold' | 'jokes' | 'mods' | 'move' | 'tools';
export type AdminMenuList = 'online' | 'saved' | 'mods' | 'held';

/**
 * In-game staff menu.
 *
 * Opened by putting the left hand behind the head.
 * Mods get match flow and moderation. Admins also get player boosts, gravity, move tools, and stat tools.
 * Every binding is per player. Button presses call back into the panel script.
 */
export class HUD_AdminMenu {

  visible = new ui.Binding<boolean>(false);
  aiming = new ui.Binding<boolean>(false);
  tab = new ui.Binding<string>('match');
  role = new ui.Binding<string>('mod');
  admin = new ui.Binding<boolean>(false);
  online = new ui.Binding<AdminMenuRow[]>([]);
  saved = new ui.Binding<string[]>([]);
  banned = new ui.Binding<AdminHoldRow[]>([]);
  holdDuration = new ui.Binding<string>('15m');
  mods = new ui.Binding<AdminModRow[]>([]);
  selectedName = new ui.Binding<string>('');
  status = new ui.Binding<string>('');
  matchLine = new ui.Binding<string>('Wave 1');
  debugLabel = new ui.Binding<string>('DEBUG OFF');
  title = new ui.Binding<string>('MOD MENU');
  onlinePage = new ui.Binding<string>('1 / 1');
  savedPage = new ui.Binding<string>('1 / 1');
  modsPage = new ui.Binding<string>('1 / 1');
  heldPage = new ui.Binding<string>('1 / 1');

  constructor(private parent: any) {}

  private buttonStyle(bg: string): ui.ViewStyle {
    return {
      paddingLeft: 12, paddingRight: 12, paddingTop: 8, paddingBottom: 8,
      minHeight: 32, borderRadius: 6, backgroundColor: bg, marginLeft: 4, marginBottom: 4,
    };
  }

  private wideButtonStyle(bg: string): ui.ViewStyle {
    return {
      paddingLeft: 12, paddingRight: 12, paddingTop: 10, paddingBottom: 10,
      minHeight: 36, borderRadius: 6, backgroundColor: bg, marginBottom: 6,
    };
  }

  /** VR ray hits are easier on a larger pad. onPress covers devices that skip onClick. */
  private press(handler: (c: hz.Player) => void) {
    return {
      onClick: handler,
      onPress: handler,
    };
  }

  private rowStyle(): ui.ViewStyle {
    return {
      flexDirection: 'row', alignItems: 'center', padding: 6, marginBottom: 4,
      backgroundColor: 'rgba(255,255,255,0.06)', borderRadius: 6,
    };
  }

  private tabButton(id: AdminMenuTab, label: string, adminOnly: boolean = false): ui.UINode {
    return ui.Pressable({
      ...this.press((c: hz.Player) => this.parent.adminMenuSetTab(c, id)),
      style: {
        paddingLeft: 8, paddingRight: 8, paddingTop: 8, paddingBottom: 8,
        minHeight: 32, borderRadius: 6, marginRight: 4, marginBottom: 4,
        display: adminOnly ? this.admin.derive(v => v ? 'flex' : 'none') : 'flex',
        backgroundColor: this.tab.derive(t => t === id ? 'rgba(255,233,160,0.28)' : 'rgba(255,255,255,0.08)'),
      },
      children: [ui.Text({
        text: label,
        style: {
          color: this.tab.derive(t => t === id ? '#ffe9a0' : '#ffffff'),
          fontSize: 11,
          fontWeight: 'bold',
        },
      })],
    });
  }

  private actionButton(label: string, action: string, bg: string, color: string, adminOnly: boolean = false): ui.UINode {
    return ui.View({
      style: { display: adminOnly ? this.admin.derive(v => v ? 'flex' : 'none') : 'flex' },
      children: [
        ui.Pressable({
          ...this.press((c: hz.Player) => this.parent.adminMenuAction(c, action)),
          style: this.wideButtonStyle(bg),
          children: [ui.Text({ text: label, style: { color, fontSize: 13, fontWeight: 'bold' } })],
        }),
      ],
    });
  }

  private targetWideButton(label: string, action: string, bg: string, color: string): ui.UINode {
    return ui.Pressable({
      ...this.press((c: hz.Player) => this.parent.adminMenuTargetAction(c, action)),
      style: this.wideButtonStyle(bg),
      children: [ui.Text({ text: label, style: { color, fontSize: 13, fontWeight: 'bold' } })],
    });
  }

  private targetButton(label: string, action: string, bg: string, color: string, adminOnly: boolean = false): ui.UINode {
    return ui.View({
      style: { display: adminOnly ? this.admin.derive(v => v ? 'flex' : 'none') : 'flex' },
      children: [
        ui.Pressable({
          ...this.press((c: hz.Player) => this.parent.adminMenuTargetAction(c, action)),
          style: this.buttonStyle(bg),
          children: [ui.Text({ text: label, style: { color, fontSize: 11, fontWeight: 'bold' } })],
        }),
      ],
    });
  }

  private pageBar(list: AdminMenuList, label: ui.Binding<string>): ui.UINode {
    return ui.View({
      style: { flexDirection: 'row', alignItems: 'center', marginBottom: 6 },
      children: [
        ui.Pressable({
          ...this.press((c: hz.Player) => this.parent.adminMenuPage(c, list, -1)),
          style: this.buttonStyle('rgba(255,255,255,0.12)'),
          children: [ui.Text({ text: 'PREV', style: { color: '#fff', fontSize: 11, fontWeight: 'bold' } })],
        }),
        ui.Text({
          text: label,
          style: { color: '#ffe9a0', fontSize: 12, fontWeight: 'bold', marginLeft: 8, marginRight: 8, flexGrow: 1 },
        }),
        ui.Pressable({
          ...this.press((c: hz.Player) => this.parent.adminMenuPage(c, list, 1)),
          style: this.buttonStyle('rgba(255,255,255,0.12)'),
          children: [ui.Text({ text: 'NEXT', style: { color: '#fff', fontSize: 11, fontWeight: 'bold' } })],
        }),
      ],
    });
  }

  createView(): ui.UINode {
    return ui.View({
      style: { width: '100%', height: '100%' },
      children: [
        this.aimView(),
        this.menuView(),
      ],
    });
  }

  private aimView(): ui.UINode {
    return ui.View({
      style: {
        position: 'absolute',
        right: 8,
        top: 12,
        width: 480,
        display: this.aiming.derive(v => v ? 'flex' : 'none'),
        opacity: this.aiming.derive(v => v ? 1 : 0),
        flexDirection: 'column',
        backgroundColor: 'rgba(22,16,6,0.94)',
        borderColor: '#67e8ff',
        borderWidth: 2,
        borderRadius: 12,
        padding: 12,
      },
      children: [
        ui.Text({
          text: 'POINT AT A PLAYER',
          style: { color: '#67e8ff', fontSize: 16, fontWeight: 'bold', marginBottom: 8 },
        }),
        ui.Text({
          text: 'Look at a player and hold still. The menu stays closed until someone is picked.',
          style: { color: '#fff', fontSize: 13, marginBottom: 10 },
        }),
        ui.Pressable({
          ...this.press((c: hz.Player) => this.parent.adminMenuCancelAim(c)),
          style: this.wideButtonStyle('rgba(255,107,107,0.22)'),
          children: [ui.Text({ text: 'CANCEL', style: { color: '#ff6b6b', fontSize: 13, fontWeight: 'bold' } })],
        }),
      ],
    });
  }

  private menuView(): ui.UINode {
    return ui.View({
      style: {
        position: 'absolute',
        right: 8,
        top: 12,
        width: 480,
        display: this.visible.derive(v => v ? 'flex' : 'none'),
        opacity: this.visible.derive(v => v ? 1 : 0),
        flexDirection: 'column',
        backgroundColor: 'rgba(22,16,6,0.94)',
        borderColor: '#ffe9a0',
        borderWidth: 2,
        borderRadius: 12,
        padding: 12,
      },
      children: [
        ui.View({
          style: { flexDirection: 'row', alignItems: 'center', marginBottom: 6 },
          children: [
            ui.Text({
              text: this.title,
              style: { color: '#ffe9a0', fontSize: 16, fontWeight: 'bold', flexGrow: 1 },
            }),
            ui.Pressable({
              ...this.press((c: hz.Player) => this.parent.jokeMenuToggleDebug(c)),
              style: this.buttonStyle('rgba(103,232,255,0.18)'),
              children: [ui.Text({ text: this.debugLabel, style: { color: '#67e8ff', fontSize: 11, fontWeight: 'bold' } })],
            }),
            ui.Pressable({
              ...this.press((c: hz.Player) => this.parent.jokeMenuClose(c)),
              style: this.buttonStyle('rgba(255,255,255,0.12)'),
              children: [ui.Text({ text: 'CLOSE', style: { color: '#fff', fontSize: 12, fontWeight: 'bold' } })],
            }),
          ],
        }),
        ui.View({
          style: { flexDirection: 'row', flexWrap: 'wrap', marginBottom: 6 },
          children: [
            this.tabButton('match', 'MATCH'),
            this.tabButton('self', 'ME', true),
            this.tabButton('players', 'PLAYERS'),
            this.tabButton('hold', 'HOLD'),
            this.tabButton('jokes', 'JOKES'),
            this.tabButton('mods', 'MODS', true),
            this.tabButton('move', 'MOVE', true),
            this.tabButton('tools', 'TOOLS', true),
          ],
        }),
        ui.Text({
          text: this.status,
          style: { color: '#ffe08a', fontSize: 12, minHeight: 16, marginBottom: 6 },
        }),
        ui.ScrollView({
          style: { height: 340 },
          children: [
        ui.View({
          style: { display: this.tab.derive(t => t === 'match' ? 'flex' : 'none'), flexDirection: 'column' },
          children: [
            ui.Text({ text: this.matchLine, style: { color: '#fff', fontSize: 13, marginBottom: 8 } }),
            ui.View({
              style: { display: this.admin.derive(v => v ? 'flex' : 'none'), flexDirection: 'column' },
              children: [
                this.targetWideButton('SPEED 2:00', 'speed', 'rgba(103,232,255,0.18)', '#67e8ff'),
                this.targetWideButton('FULL HEALTH', 'heal', 'rgba(125,255,166,0.2)', '#7dffa6'),
                this.targetWideButton('+1000 AMMO', 'ammo', 'rgba(125,255,166,0.2)', '#7dffa6'),
                ui.View({
                  style: { flexDirection: 'row', flexWrap: 'wrap' },
                  children: [
                    this.targetButton('LOW GRAV', 'gravLow', 'rgba(103,232,255,0.18)', '#67e8ff', true),
                    this.targetButton('HIGH GRAV', 'gravHigh', 'rgba(103,232,255,0.18)', '#67e8ff', true),
                    this.targetButton('RESET GRAV', 'gravReset', 'rgba(255,255,255,0.12)', '#fff', true),
                  ],
                }),
              ],
            }),
            this.actionButton('RESTART WAVE', 'restartWave', 'rgba(255,233,160,0.16)', '#ffe9a0'),
            this.actionButton('SKIP WAVE', 'skipWave', 'rgba(255,233,160,0.16)', '#ffe9a0'),
            this.actionButton('END GAME', 'endGame', 'rgba(255,107,107,0.22)', '#ff6b6b', true),
            ui.View({
              style: { display: this.admin.derive(v => v ? 'flex' : 'none') },
              children: [
                ui.Text({ text: 'JUMP TO WAVE', style: { color: '#ffe9a0', fontSize: 12, fontWeight: 'bold', marginBottom: 4, marginTop: 4 } }),
                ui.View({
                  style: { flexDirection: 'row', flexWrap: 'wrap' },
                  children: [
                    this.waveJump(5), this.waveJump(10), this.waveJump(15),
                    this.waveJump(20), this.waveJump(25), this.waveJump(30),
                  ],
                }),
              ],
            }),
            this.actionButton('RESTART MATCH', 'resetMatch', 'rgba(255,107,107,0.22)', '#ff6b6b', true),
          ],
        }),
        ui.View({
          style: { display: this.tab.derive(t => t === 'self' ? 'flex' : 'none'), flexDirection: 'column' },
          children: [
            this.actionButton('FULL HEALTH', 'heal', 'rgba(125,255,166,0.2)', '#7dffa6', true),
            this.actionButton('+1000 AMMO', 'ammo', 'rgba(125,255,166,0.2)', '#7dffa6', true),
            this.actionButton('SPEED 2:00', 'speed', 'rgba(103,232,255,0.18)', '#67e8ff', true),
            this.actionButton('LOW GRAV', 'gravLow', 'rgba(103,232,255,0.18)', '#67e8ff', true),
            this.actionButton('HIGH GRAV', 'gravHigh', 'rgba(103,232,255,0.18)', '#67e8ff', true),
            this.actionButton('RESET GRAV', 'gravReset', 'rgba(255,255,255,0.12)', '#fff', true),
            this.actionButton('+1000 KILLS', 'boostKills', 'rgba(255,233,160,0.16)', '#ffe9a0', true),
            this.actionButton('+1000 HEADSHOTS', 'boostHeadshots', 'rgba(255,233,160,0.16)', '#ffe9a0', true),
            this.actionButton('GO TO LOBBY', 'goLobby', 'rgba(103,232,255,0.18)', '#67e8ff', true),
            this.actionButton('GO TO GAME', 'goGame', 'rgba(103,232,255,0.18)', '#67e8ff', true),
          ],
        }),
        ui.View({
          style: { display: this.tab.derive(t => t === 'players' ? 'flex' : 'none'), flexDirection: 'column' },
          children: [
            ui.Text({
              text: this.selectedName.derive(n => n ? 'SELECTED: ' + n : 'Tap a player, including yourself'),
              style: { color: '#fff', fontSize: 12, marginBottom: 6 },
            }),
            ui.Text({
              text: 'Tap a name. Kick, jail, and ban are on HOLD.',
              style: { color: 'rgba(255,255,255,0.55)', fontSize: 11, marginBottom: 6 },
            }),
            ui.Text({
              text: 'PLAYERS ONLINE',
              style: { color: '#ffe9a0', fontSize: 14, fontWeight: 'bold', marginBottom: 4 },
            }),
            ui.DynamicList({
              data: this.online,
              renderItem: (row: AdminMenuRow) => this.playerRow(row),
            }),
            this.pageBar('online', this.onlinePage),
            ui.View({
              style: {
                display: this.admin.derive(v => v ? 'flex' : 'none'),
                flexDirection: 'column',
                marginTop: 4,
              },
              children: [
                ui.Text({
                  text: 'SELECTED PLAYER',
                  style: { color: '#ffe9a0', fontSize: 12, fontWeight: 'bold', marginBottom: 4 },
                }),
                ui.View({
                  style: { flexDirection: 'row', flexWrap: 'wrap' },
                  children: [
                    this.targetButton('+KILLS', 'boostKills', 'rgba(255,233,160,0.16)', '#ffe9a0', true),
                    this.targetButton('+HEADS', 'boostHeadshots', 'rgba(255,233,160,0.16)', '#ffe9a0', true),
                    this.targetButton('GO LOBBY', 'goLobby', 'rgba(103,232,255,0.18)', '#67e8ff', true),
                    this.targetButton('GO GAME', 'goGame', 'rgba(103,232,255,0.18)', '#67e8ff', true),
                    this.targetButton('RESET WAVE', 'resetSavedWave', 'rgba(255,176,32,0.2)', '#ffb020', true),
                    this.targetButton('RESET KILLS', 'resetKills', 'rgba(255,176,32,0.2)', '#ffb020', true),
                    this.targetButton('RESET HEADS', 'resetHeadshots', 'rgba(255,176,32,0.2)', '#ffb020', true),
                  ],
                }),
              ],
            }),
          ],
        }),
        ui.View({
          style: { display: this.tab.derive(t => t === 'hold' ? 'flex' : 'none'), flexDirection: 'column' },
          children: [
            ui.Text({
              text: this.selectedName.derive(n => n ? 'SELECTED: ' + n : 'Pick a player on PLAYERS first'),
              style: { color: '#fff', fontSize: 12, marginBottom: 6 },
            }),
            ui.Text({
              text: this.holdDuration.derive(d => 'HOLD TIME: ' + this.durationLabel(d)),
              style: { color: '#ffe9a0', fontSize: 12, fontWeight: 'bold', marginBottom: 4 },
            }),
            ui.View({
              style: { flexDirection: 'row', flexWrap: 'wrap', marginBottom: 4 },
              children: [
                this.durationButton('15M', '15m'),
                this.durationButton('30M', '30m'),
                this.durationButton('1H', '1h'),
                this.durationButton('DAY', 'day'),
                this.durationButton('3D', '3d'),
                this.durationButton('PERM', 'perm'),
              ],
            }),
            ui.View({
              style: { flexDirection: 'row', flexWrap: 'wrap', marginBottom: 6 },
              children: [
                this.targetButton('LOBBY', 'lobby', 'rgba(103,232,255,0.18)', '#67e8ff'),
                this.targetButton('DOWN', 'down', 'rgba(255,176,32,0.2)', '#ffb020'),
                this.targetButton('KICK', 'kick', 'rgba(255,107,107,0.22)', '#ff6b6b'),
                this.targetButton('JAIL', 'jail', 'rgba(255,107,107,0.22)', '#ff6b6b'),
                this.targetButton('BAN', 'ban', 'rgba(255,107,107,0.22)', '#ff6b6b'),
              ],
            }),
            ui.Text({
              text: 'HELD',
              style: { color: '#ffe9a0', fontSize: 13, fontWeight: 'bold', marginTop: 6, marginBottom: 4 },
            }),
            ui.Text({
              text: this.banned.derive(list => list.length === 0 ? '(none)' : ''),
              style: { color: 'rgba(255,255,255,0.5)', fontSize: 12, marginBottom: 4 },
            }),
            ui.DynamicList({
              data: this.banned,
              renderItem: (row: AdminHoldRow) => this.bannedRow(row),
            }),
            this.pageBar('held', this.heldPage),
          ],
        }),
        ui.View({
          style: { display: this.tab.derive(t => t === 'jokes' ? 'flex' : 'none'), flexDirection: 'column' },
          children: [
            ui.Text({
              text: 'PLAYERS ONLINE',
              style: { color: '#ffe9a0', fontSize: 14, fontWeight: 'bold', marginBottom: 4 },
            }),
            ui.DynamicList({
              data: this.online,
              renderItem: (row: AdminMenuRow) => this.jokeOnlineRow(row),
            }),
            this.pageBar('online', this.onlinePage),
            ui.Text({
              text: 'JOKE LIST',
              style: { color: '#ffe9a0', fontSize: 14, fontWeight: 'bold', marginBottom: 4 },
            }),
            ui.Text({
              text: this.saved.derive(list => list.length === 0 ? '(empty)' : ''),
              style: { color: 'rgba(255,255,255,0.5)', fontSize: 12, marginBottom: 4 },
            }),
            ui.DynamicList({
              data: this.saved,
              renderItem: (name: string) => this.savedRow(name),
            }),
            this.pageBar('saved', this.savedPage),
          ],
        }),
        ui.View({
          style: { display: this.tab.derive(t => t === 'mods' ? 'flex' : 'none'), flexDirection: 'column' },
          children: [
            ui.Text({
              text: 'PLAYERS ONLINE',
              style: { color: '#ffe9a0', fontSize: 14, fontWeight: 'bold', marginBottom: 4 },
            }),
            ui.DynamicList({
              data: this.online,
              renderItem: (row: AdminMenuRow) => this.modOnlineRow(row),
            }),
            this.pageBar('online', this.onlinePage),
            ui.Text({
              text: 'MODS',
              style: { color: '#ffe9a0', fontSize: 14, fontWeight: 'bold', marginBottom: 4 },
            }),
            ui.Text({
              text: this.mods.derive(list => list.length === 0 ? '(none)' : ''),
              style: { color: 'rgba(255,255,255,0.5)', fontSize: 12, marginBottom: 4 },
            }),
            ui.DynamicList({
              data: this.mods,
              renderItem: (row: AdminModRow) => this.modRow(row),
            }),
            this.pageBar('mods', this.modsPage),
          ],
        }),
        ui.View({
          style: { display: this.tab.derive(t => t === 'move' ? 'flex' : 'none'), flexDirection: 'column' },
          children: [
            ui.Text({
              text: this.selectedName.derive(n => n ? 'SELECTED: ' + n : 'Tap a player, or use RAY PICK'),
              style: { color: '#fff', fontSize: 12, marginBottom: 6 },
            }),
            this.targetWideButton('BRING HERE', 'bringHere', 'rgba(103,232,255,0.18)', '#67e8ff'),
            this.targetWideButton('SEND BACK', 'sendBack', 'rgba(125,255,166,0.2)', '#7dffa6'),
            ui.View({
              style: { flexDirection: 'row', flexWrap: 'wrap', marginBottom: 4 },
              children: [
                this.targetButton('SHRINK', 'shrink', 'rgba(255,233,160,0.16)', '#ffe9a0', true),
                this.targetButton('GROW', 'grow', 'rgba(255,233,160,0.16)', '#ffe9a0', true),
                this.targetButton('RESET SIZE', 'resetSize', 'rgba(255,255,255,0.12)', '#fff', true),
              ],
            }),
            this.targetWideButton('SPEED 2:00', 'speed', 'rgba(103,232,255,0.18)', '#67e8ff'),
            ui.View({
              style: { flexDirection: 'row', flexWrap: 'wrap', marginBottom: 4 },
              children: [
                this.targetButton('LOW GRAV', 'gravLow', 'rgba(103,232,255,0.18)', '#67e8ff', true),
                this.targetButton('HIGH GRAV', 'gravHigh', 'rgba(103,232,255,0.18)', '#67e8ff', true),
                this.targetButton('RESET GRAV', 'gravReset', 'rgba(255,255,255,0.12)', '#fff', true),
              ],
            }),
            ui.View({
              style: { flexDirection: 'row', flexWrap: 'wrap', marginBottom: 4 },
              children: [
                this.targetButton('UP', 'nudgeUp', 'rgba(125,255,166,0.2)', '#7dffa6', true),
                this.targetButton('DOWN', 'nudgeDown', 'rgba(125,255,166,0.2)', '#7dffa6', true),
                this.targetButton('LEFT', 'nudgeLeft', 'rgba(125,255,166,0.2)', '#7dffa6', true),
                this.targetButton('RIGHT', 'nudgeRight', 'rgba(125,255,166,0.2)', '#7dffa6', true),
                this.targetButton('FORWARD', 'nudgeForward', 'rgba(125,255,166,0.2)', '#7dffa6', true),
                this.targetButton('BACK', 'nudgeBack', 'rgba(125,255,166,0.2)', '#7dffa6', true),
              ],
            }),
            this.actionButton('RAY PICK', 'rayPick', 'rgba(103,232,255,0.18)', '#67e8ff', true),
            this.targetWideButton('GRAB', 'grab', 'rgba(255,176,32,0.2)', '#ffb020'),
            this.actionButton('RAY GRAB', 'rayGrab', 'rgba(255,176,32,0.2)', '#ffb020', true),
            this.actionButton('DROP', 'dropGrab', 'rgba(255,107,107,0.22)', '#ff6b6b', true),
            ui.Text({
              text: 'RAY PICK and RAY GRAB hide the buttons so you can look at a player. CANCEL stops the aim. Open the menu to drop a grab.',
              style: { color: 'rgba(255,255,255,0.55)', fontSize: 11, marginBottom: 6 },
            }),
            ui.Text({
              text: 'PLAYERS ONLINE',
              style: { color: '#ffe9a0', fontSize: 14, fontWeight: 'bold', marginBottom: 4 },
            }),
            ui.DynamicList({
              data: this.online,
              renderItem: (row: AdminMenuRow) => this.playerRow(row),
            }),
            this.pageBar('online', this.onlinePage),
          ],
        }),
        ui.View({
          style: {
            display: this.tab.derive(t => t === 'tools' ? 'flex' : 'none'),
            flexDirection: 'column',
          },
          children: [
            this.actionButton('GLOBAL STATS RESET', 'globalReset', 'rgba(255,107,107,0.22)', '#ff6b6b', true),
            ui.Text({
              text: 'Dangerous buttons ask for a second tap.',
              style: { color: 'rgba(255,255,255,0.55)', fontSize: 11, marginTop: 4 },
            }),
          ],
        }),
          ],
        }),
      ],
    });
  }

  private waveJump(wave: number): ui.UINode {
    return ui.Pressable({
      ...this.press((c: hz.Player) => this.parent.adminMenuAction(c, 'skipToWave', wave)),
      style: this.buttonStyle('rgba(255,233,160,0.16)'),
      children: [ui.Text({ text: 'WAVE ' + wave, style: { color: '#ffe9a0', fontSize: 11, fontWeight: 'bold' } })],
    });
  }

  private playerRow(row: AdminMenuRow): ui.UINode {
    return ui.Pressable({
      ...this.press((c: hz.Player) => this.parent.adminMenuSelectPlayer(c, row.name)),
      style: {
        padding: 8, marginBottom: 4, borderRadius: 6,
        backgroundColor: row.selected ? 'rgba(255,233,160,0.22)' : 'rgba(255,255,255,0.06)',
      },
      children: [
        ui.Text({
          text: row.selected ? row.name + '  •' : row.name,
          style: { color: row.selected ? '#ffe9a0' : '#fff', fontSize: 13, fontWeight: 'bold' },
        }),
      ],
    });
  }

  private durationLabel(duration: string): string {
    if (duration === '15m') return '15 MIN';
    if (duration === '30m') return '30 MIN';
    if (duration === '1h') return '1 HOUR';
    if (duration === 'day') return 'REST OF DAY';
    if (duration === '3d') return '3 DAYS';
    return 'PERM';
  }

  private durationButton(label: string, duration: string): ui.UINode {
    return ui.Pressable({
      ...this.press((c: hz.Player) => this.parent.adminMenuSetDuration(c, duration)),
      style: this.buttonStyle('rgba(255,176,32,0.2)'),
      children: [ui.Text({ text: label, style: { color: '#ffb020', fontSize: 11, fontWeight: 'bold' } })],
    });
  }

  private bannedRow(row: AdminHoldRow): ui.UINode {
    const jail = row.kind === 'jail';
    return ui.View({
      style: this.rowStyle(),
      children: [
        ui.Text({ text: row.name + '  ' + row.label, style: { color: '#fff', fontSize: 12, flexGrow: 1 } }),
        ui.Pressable({
          ...this.press((c: hz.Player) => this.parent.adminMenuRelease(c, row.name, row.kind)),
          style: this.buttonStyle('rgba(125,255,166,0.25)'),
          children: [ui.Text({ text: jail ? 'UNJAIL' : 'UNBAN', style: { color: '#7dffa6', fontSize: 12, fontWeight: 'bold' } })],
        }),
      ],
    });
  }

  private jokeOnlineRow(row: AdminMenuRow): ui.UINode {
    const top: ui.UINode[] = [
      ui.Text({ text: row.name, style: { color: '#fff', fontSize: 13, flexGrow: 1 } }),
    ];
    if (row.onList) {
      top.push(ui.Text({ text: 'ON', style: { color: '#7dffa6', fontSize: 11, marginLeft: 4 } }));
    }
    top.push(ui.Pressable({
      ...this.press((c: hz.Player) => this.parent.jokeMenuRequest(c, 'add', row.name)),
      style: this.buttonStyle('rgba(125,255,166,0.25)'),
      children: [ui.Text({ text: 'ADD', style: { color: '#7dffa6', fontSize: 12, fontWeight: 'bold' } })],
    }));
    top.push(ui.Pressable({
      ...this.press((c: hz.Player) => this.parent.jokeMenuRequest(c, 'remove', row.name)),
      style: this.buttonStyle('rgba(255,107,107,0.25)'),
      children: [ui.Text({ text: 'REMOVE', style: { color: '#ff6b6b', fontSize: 12, fontWeight: 'bold' } })],
    }));
    return ui.View({
      style: this.rowStyle(),
      children: top,
    });
  }

  private modOnlineRow(row: AdminMenuRow): ui.UINode {
    const top: ui.UINode[] = [
      ui.Text({ text: row.name, style: { color: '#fff', fontSize: 13, flexGrow: 1 } }),
    ];
    if (row.isMod) {
      top.push(ui.Text({ text: 'STAFF', style: { color: '#7dffa6', fontSize: 11, marginLeft: 4 } }));
    } else {
      top.push(ui.Pressable({
        ...this.press((c: hz.Player) => this.parent.adminModListEdit(c, 'add', row.name)),
        style: this.buttonStyle('rgba(125,255,166,0.25)'),
        children: [ui.Text({ text: 'ADD MOD', style: { color: '#7dffa6', fontSize: 12, fontWeight: 'bold' } })],
      }));
    }
    return ui.View({
      style: this.rowStyle(),
      children: top,
    });
  }

  private modRow(row: AdminModRow): ui.UINode {
    const children: ui.UINode[] = [
      ui.Text({ text: row.name, style: { color: '#fff', fontSize: 13, flexGrow: 1 } }),
    ];
    if (row.saved) {
      children.push(ui.Pressable({
        ...this.press((c: hz.Player) => this.parent.adminModListEdit(c, 'remove', row.name)),
        style: this.buttonStyle('rgba(255,107,107,0.25)'),
        children: [ui.Text({ text: 'REMOVE', style: { color: '#ff6b6b', fontSize: 12, fontWeight: 'bold' } })],
      }));
    } else {
      children.push(ui.Text({ text: 'BUILT-IN', style: { color: 'rgba(255,255,255,0.5)', fontSize: 11 } }));
    }
    return ui.View({
      style: this.rowStyle(),
      children,
    });
  }

  private savedRow(name: string): ui.UINode {
    return ui.View({
      style: this.rowStyle(),
      children: [
        ui.Text({ text: name, style: { color: '#fff', fontSize: 13, flexGrow: 1 } }),
        ui.Pressable({
          ...this.press((c: hz.Player) => this.parent.jokeMenuRequest(c, 'remove', name)),
          style: this.buttonStyle('rgba(255,107,107,0.25)'),
          children: [ui.Text({ text: 'REMOVE', style: { color: '#ff6b6b', fontSize: 12, fontWeight: 'bold' } })],
        }),
      ],
    });
  }
}
