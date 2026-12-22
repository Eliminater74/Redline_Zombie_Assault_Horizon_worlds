import * as hz from 'horizon/core';
import * as ui from 'horizon/ui';

export type JokeMenuRow = { name: string; onList: boolean };

/**
 * Admin / mod joke target list menu inside the HUD.
 *
 * Opened by putting the left hand behind the head.
 * No world triggers are needed.
 * Every binding is per player, so each admin or mod gets their own menu.
 * Button presses call back into HUD.jokeMenuRequest().
 */
export class HUD_JokeMenu {

  visible = new ui.Binding<boolean>(false);
  online = new ui.Binding<JokeMenuRow[]>([]);
  saved = new ui.Binding<string[]>([]);
  status = new ui.Binding<string>('');
  debugLabel = new ui.Binding<string>('DEBUG OFF');

  constructor(private parent: any) {}

  private buttonStyle(bg: string): ui.ViewStyle {
    return {
      paddingLeft: 12, paddingRight: 12, paddingTop: 8, paddingBottom: 8,
      minHeight: 32, borderRadius: 6, backgroundColor: bg, marginLeft: 4,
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

  createView(): ui.UINode {
    return ui.View({
      style: {
        position: 'absolute',
        right: 24,
        top: 120,
        width: 420,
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
        // Header
        ui.View({
          style: { flexDirection: 'row', alignItems: 'center', marginBottom: 6 },
          children: [
            ui.Text({
              text: 'JOKE LIST TOOL',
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
        ui.Text({
          text: this.status,
          style: { color: '#ffe08a', fontSize: 12, minHeight: 16, marginBottom: 6 },
        }),

        // Online players: ADD / REMOVE each one
        ui.Text({
          text: 'PLAYERS ONLINE',
          style: { color: '#ffe9a0', fontSize: 14, fontWeight: 'bold', marginBottom: 4 },
        }),
        ui.ScrollView({
          style: { height: 220, marginBottom: 8 },
          children: [
            ui.DynamicList({
              data: this.online,
              renderItem: (row: JokeMenuRow) => this.onlineRow(row),
            }),
          ],
        }),

        // Saved joke names: REMOVE works even when the player is offline
        ui.Text({
          text: 'JOKE LIST',
          style: { color: '#ffe9a0', fontSize: 14, fontWeight: 'bold', marginBottom: 4 },
        }),
        ui.Text({
          text: this.saved.derive(list => list.length === 0 ? '(empty)' : ''),
          style: { color: 'rgba(255,255,255,0.5)', fontSize: 12, marginBottom: 4 },
        }),
        ui.ScrollView({
          style: { height: 150 },
          children: [
            ui.DynamicList({
              data: this.saved,
              renderItem: (name: string) => this.savedRow(name),
            }),
          ],
        }),
      ],
    });
  }

  private onlineRow(row: JokeMenuRow): ui.UINode {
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
      style: {
        flexDirection: 'column', padding: 6, marginBottom: 4,
        backgroundColor: 'rgba(255,255,255,0.06)', borderRadius: 6,
      },
      children: [
        ui.View({ style: { flexDirection: 'row', alignItems: 'center' }, children: top }),
        ui.View({
          style: { flexDirection: 'row', alignItems: 'center', marginTop: 4 },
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
