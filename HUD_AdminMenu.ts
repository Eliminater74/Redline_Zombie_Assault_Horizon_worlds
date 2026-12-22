import * as hz from 'horizon/core';
import * as ui from 'horizon/ui';

export type AdminMenuRow = { name: string; onList: boolean };
export type AdminMenuTab = 'match' | 'self' | 'players' | 'jokes' | 'tools';

/**
 * In-game Admin Menu for admins and mods.
 *
 * Opened by putting the left hand behind the head.
 * Tabs keep match tools, self boosts, player moderation, and the joke list
 * on its own Blocking Custom UI, so the gameplay HUD can stay Non Blocking.
 * Every binding is per player. Button presses call back into the panel script.
 */
export class HUD_AdminMenu {

  visible = new ui.Binding<boolean>(false);
  tab = new ui.Binding<string>('match');
  online = new ui.Binding<AdminMenuRow[]>([]);
  saved = new ui.Binding<string[]>([]);
  status = new ui.Binding<string>('');
  matchLine = new ui.Binding<string>('Wave 1');
  debugLabel = new ui.Binding<string>('DEBUG OFF');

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

  private tabButton(id: AdminMenuTab, label: string): ui.UINode {
    return ui.Pressable({
      ...this.press((c: hz.Player) => this.parent.adminMenuSetTab(c, id)),
      style: {
        paddingLeft: 8, paddingRight: 8, paddingTop: 8, paddingBottom: 8,
        minHeight: 32, borderRadius: 6, marginRight: 4, marginBottom: 4,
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

  private actionButton(label: string, action: string, bg: string, color: string): ui.UINode {
    return ui.Pressable({
      ...this.press((c: hz.Player) => this.parent.adminMenuAction(c, action)),
      style: this.wideButtonStyle(bg),
      children: [ui.Text({ text: label, style: { color, fontSize: 13, fontWeight: 'bold' } })],
    });
  }

  createView(): ui.UINode {
    return ui.View({
      style: {
        position: 'absolute',
        right: 16,
        top: 88,
        width: 500,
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
              text: 'ADMIN MENU',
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
            this.tabButton('self', 'ME'),
            this.tabButton('players', 'PLAYERS'),
            this.tabButton('jokes', 'JOKES'),
            this.tabButton('tools', 'TOOLS'),
          ],
        }),
        ui.Text({
          text: this.status,
          style: { color: '#ffe08a', fontSize: 12, minHeight: 16, marginBottom: 6 },
        }),
        ui.View({
          style: { display: this.tab.derive(t => t === 'match' ? 'flex' : 'none'), flexDirection: 'column' },
          children: [
            ui.Text({ text: this.matchLine, style: { color: '#fff', fontSize: 13, marginBottom: 8 } }),
            this.actionButton('END GAME', 'endGame', 'rgba(255,107,107,0.22)', '#ff6b6b'),
            this.actionButton('RESTART WAVE', 'restartWave', 'rgba(255,233,160,0.16)', '#ffe9a0'),
            this.actionButton('SKIP WAVE', 'skipWave', 'rgba(255,233,160,0.16)', '#ffe9a0'),
            ui.Text({ text: 'JUMP TO WAVE', style: { color: '#ffe9a0', fontSize: 12, fontWeight: 'bold', marginBottom: 4, marginTop: 4 } }),
            ui.View({
              style: { flexDirection: 'row', flexWrap: 'wrap' },
              children: [
                this.waveJump(5), this.waveJump(10), this.waveJump(15),
                this.waveJump(20), this.waveJump(25), this.waveJump(30),
              ],
            }),
            this.actionButton('RESTART MATCH', 'resetMatch', 'rgba(255,107,107,0.22)', '#ff6b6b'),
          ],
        }),
        ui.View({
          style: { display: this.tab.derive(t => t === 'self' ? 'flex' : 'none'), flexDirection: 'column' },
          children: [
            this.actionButton('FULL HEALTH', 'heal', 'rgba(125,255,166,0.2)', '#7dffa6'),
            this.actionButton('+1000 AMMO', 'ammo', 'rgba(125,255,166,0.2)', '#7dffa6'),
            this.actionButton('SPEED 2:00', 'speed', 'rgba(103,232,255,0.18)', '#67e8ff'),
            this.actionButton('+1000 KILLS', 'boostKills', 'rgba(255,233,160,0.16)', '#ffe9a0'),
            this.actionButton('+1000 HEADSHOTS', 'boostHeadshots', 'rgba(255,233,160,0.16)', '#ffe9a0'),
            this.actionButton('GO TO LOBBY', 'goLobby', 'rgba(103,232,255,0.18)', '#67e8ff'),
            this.actionButton('GO TO GAME', 'goGame', 'rgba(103,232,255,0.18)', '#67e8ff'),
          ],
        }),
        ui.View({
          style: { display: this.tab.derive(t => t === 'players' ? 'flex' : 'none'), flexDirection: 'column' },
          children: [
            ui.Text({
              text: 'PLAYERS ONLINE',
              style: { color: '#ffe9a0', fontSize: 14, fontWeight: 'bold', marginBottom: 4 },
            }),
            ui.ScrollView({
              style: { height: 280 },
              children: [
                ui.DynamicList({
                  data: this.online,
                  renderItem: (row: AdminMenuRow) => this.playerRow(row),
                }),
              ],
            }),
          ],
        }),
        ui.View({
          style: { display: this.tab.derive(t => t === 'jokes' ? 'flex' : 'none'), flexDirection: 'column' },
          children: [
            ui.Text({
              text: 'PLAYERS ONLINE',
              style: { color: '#ffe9a0', fontSize: 14, fontWeight: 'bold', marginBottom: 4 },
            }),
            ui.ScrollView({
              style: { height: 180, marginBottom: 8 },
              children: [
                ui.DynamicList({
                  data: this.online,
                  renderItem: (row: AdminMenuRow) => this.jokeOnlineRow(row),
                }),
              ],
            }),
            ui.Text({
              text: 'JOKE LIST',
              style: { color: '#ffe9a0', fontSize: 14, fontWeight: 'bold', marginBottom: 4 },
            }),
            ui.Text({
              text: this.saved.derive(list => list.length === 0 ? '(empty)' : ''),
              style: { color: 'rgba(255,255,255,0.5)', fontSize: 12, marginBottom: 4 },
            }),
            ui.ScrollView({
              style: { height: 120 },
              children: [
                ui.DynamicList({
                  data: this.saved,
                  renderItem: (name: string) => this.savedRow(name),
                }),
              ],
            }),
          ],
        }),
        ui.View({
          style: { display: this.tab.derive(t => t === 'tools' ? 'flex' : 'none'), flexDirection: 'column' },
          children: [
            this.actionButton('RESET MY SAVED WAVE', 'resetSavedWave', 'rgba(255,176,32,0.2)', '#ffb020'),
            this.actionButton('RESET MY KILLS', 'resetKills', 'rgba(255,176,32,0.2)', '#ffb020'),
            this.actionButton('RESET MY HEADSHOTS', 'resetHeadshots', 'rgba(255,176,32,0.2)', '#ffb020'),
            this.actionButton('GLOBAL STATS RESET', 'globalReset', 'rgba(255,107,107,0.22)', '#ff6b6b'),
            ui.Text({
              text: 'Dangerous buttons ask for a second tap.',
              style: { color: 'rgba(255,255,255,0.55)', fontSize: 11, marginTop: 4 },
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
    return ui.View({
      style: {
        flexDirection: 'column', padding: 6, marginBottom: 4,
        backgroundColor: 'rgba(255,255,255,0.06)', borderRadius: 6,
      },
      children: [
        ui.Text({ text: row.name, style: { color: '#fff', fontSize: 13, marginBottom: 4 } }),
        ui.View({
          style: { flexDirection: 'row', alignItems: 'center' },
          children: [
            ui.Pressable({
              ...this.press((c: hz.Player) => this.parent.jokeMenuRequest(c, 'lobby', row.name)),
              style: this.buttonStyle('rgba(103,232,255,0.18)'),
              children: [ui.Text({ text: 'LOBBY', style: { color: '#67e8ff', fontSize: 11, fontWeight: 'bold' } })],
            }),
            ui.Pressable({
              ...this.press((c: hz.Player) => this.parent.jokeMenuRequest(c, 'down', row.name)),
              style: this.buttonStyle('rgba(255,176,32,0.2)'),
              children: [ui.Text({ text: 'DOWN', style: { color: '#ffb020', fontSize: 11, fontWeight: 'bold' } })],
            }),
          ],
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
