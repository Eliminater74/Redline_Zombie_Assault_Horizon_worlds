import * as hz from 'horizon/core';
import { Events } from 'Events';

/**
 * CLOCK ZONE BUTTON
 * Attach this to a trigger in the lobby. Walking into it moves that
 * player's clock to the next zone and saves it on their profile.
 * The headset HUD is display-only, so the clock itself cannot be tapped.
 */
class ClockZoneButton extends hz.Component<typeof ClockZoneButton> {
  static propsDefinition = {};

  private lastUse = new Map<number, number>();

  preStart() {
    this.connectCodeBlockEvent(
      this.entity,
      hz.CodeBlockEvents.OnPlayerEnterTrigger,
      (player: hz.Player) => this.onEnter(player)
    );
    this.connectCodeBlockEvent(
      this.entity,
      hz.CodeBlockEvents.OnPlayerExitWorld,
      (player: hz.Player) => this.lastUse.delete(player.id)
    );
  }

  start() {}

  onEnter(player: hz.Player) {
    if (!player || !player.isValidReference.get()) return;
    const now = Date.now();
    const previous = this.lastUse.get(player.id) ?? 0;
    if (now - previous < 800) return;
    this.lastUse.set(player.id, now);
    this.sendLocalBroadcastEvent(Events.cycleClockZone, { player });
  }
}

hz.Component.register(ClockZoneButton);
