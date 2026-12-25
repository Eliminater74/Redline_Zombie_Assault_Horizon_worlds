import * as hz from 'horizon/core';
import * as ui from 'horizon/ui';
// Horizon hides horizon/social until the Social API is enabled on this script.
// @ts-ignore
import { Social } from 'horizon/social';
import { showCallout } from 'Callouts';

/**
 * INVITE BOARD
 * Attach this to a Custom UI gizmo in the lobby.
 * Display mode: Spatial. This editor has no Input mode row in Spatial.
 * Leave Raycast on so the INVITE FRIENDS button can be pressed.
 *
 * The INVITE FRIENDS button opens Horizon's invite-to-world list for the
 * player who pressed it. Optional: assign a trigger in front of the board
 * to inviteTrigger so walking in also opens that list.
 *
 * On the script, enable the Social API. The invite list will not open
 * until that module is on.
 */
class InviteBoard extends ui.UIComponent<typeof InviteBoard> {
  static propsDefinition = {
    inviteTrigger: { type: hz.PropTypes.Entity },
  };

  readonly panelWidth = 500;
  readonly panelHeight = 500;

  private lastOpen = new Map<number, number>();

  preStart(): void {
    this.connectCodeBlockEvent(this.entity, hz.CodeBlockEvents.OnPlayerExitWorld, (player) => {
      this.lastOpen.delete(player.id);
    });
    const trigger = this.props.inviteTrigger;
    if (!trigger) return;
    this.connectCodeBlockEvent(trigger, hz.CodeBlockEvents.OnPlayerEnterTrigger, (player) => {
      this.openInvite(player);
    });
  }

  start(): void {}

  initializeUI(): ui.UINode {
    return ui.View({
      style: {
        width: '100%',
        height: '100%',
        padding: 28,
        backgroundColor: 'rgba(12, 8, 8, 0.92)',
        justifyContent: 'center',
        alignItems: 'center',
      },
      children: [
        ui.Text({
          text: 'REDLINE',
          style: { color: '#ff5c4a', fontSize: 22, fontWeight: 'bold', marginBottom: 8 },
        }),
        ui.Text({
          text: 'INVITE FRIENDS',
          style: { color: '#ffe9a0', fontSize: 28, fontWeight: 'bold', marginBottom: 12 },
        }),
        ui.Text({
          text: 'Open the friends list and invite people into this world.',
          style: { color: 'rgba(255,255,255,0.78)', fontSize: 16, marginBottom: 22, textAlign: 'center' },
        }),
        ui.Pressable({
          onClick: (player: hz.Player) => this.openInvite(player),
          onPress: (player: hz.Player) => this.openInvite(player),
          style: {
            paddingLeft: 28,
            paddingRight: 28,
            paddingTop: 16,
            paddingBottom: 16,
            minHeight: 52,
            borderRadius: 8,
            backgroundColor: 'rgba(255, 92, 74, 0.28)',
          },
          children: [
            ui.Text({
              text: 'INVITE FRIENDS',
              style: { color: '#ffffff', fontSize: 20, fontWeight: 'bold' },
            }),
          ],
        }),
      ],
    });
  }

  private openInvite(player: hz.Player): void {
    if (!player) return;
    try {
      if (!player.isValidReference.get()) return;
    } catch {
      return;
    }
    try {
      if (player.id === this.world.getServerPlayer().id) return;
    } catch {}

    const now = Date.now();
    const previous = this.lastOpen.get(player.id) ?? 0;
    if (now - previous < 1500) return;
    this.lastOpen.set(player.id, now);

    try {
      Social.showInvitePlayerList(player);
    } catch {
      try {
        showCallout(this.world, player, 'Could not open the invite list', 3, 'warn');
      } catch {}
    }
  }
}

hz.Component.register(InviteBoard);
