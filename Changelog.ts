import * as hz from 'horizon/core';

/**
 * CHANGELOG DISPLAY
 * Attaches to a Text Gizmo. One full line per note so the sign
 * stays wide and short instead of a few words stacked for fifty feet.
 */
class Changelog extends hz.Component<typeof Changelog> {
  static propsDefinition = {};

  start() {
    const textGizmo = this.entity.as(hz.TextGizmo);
    if (textGizmo) {
        textGizmo.text.set(
            "=== REDLINE v26.1.55 ===\n" +
            "December 18, 2026\n\n" +
            "• Speed balls sit on the zombie floor, at the same height as the doors.\n" +
            "• Whoever kills the boss is named on every headset and gets 3 minutes of speed.\n" +
            "• Speed balls start on wave 1, land apart, and a kill has a 20% chance to drop one.\n" +
            "• Zombies spawn from the doors. One stuck in a door steps out beside that door.\n" +
            "• Boss health sits under the wave sign and goes away when the boss dies.\n" +
            "• Joining places you on the moving lobby so you do not drop onto the roof.\n" +
            "• Admin speed counts down from 10 in your headset, then starts after you return.\n" +
            "• Clearing a wave gives a little health back. One zombie left says LAST ONE.\n" +
            "• Phone: aim with the camera. Main button fires. Second button reloads.\n" +
            "• VR: grab the gun. Weapons can take a few seconds to show up.\n\n" +
            "HOLD THE LINE."
        );
    }
  }
}

hz.Component.register(Changelog);
