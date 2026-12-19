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
            "=== REDLINE v26.1.59 ===\n" +
            "December 19, 2026\n\n" +
            "• Phone: center crosshair, phone aim assist, and no knife in the hand.\n" +
            "• Reload now uses reserve ammo. OUT OF AMMO warns when you run dry.\n" +
            "• Health pickups heal 4 HP and work on every device.\n" +
            "• The last living player gets one SECOND WIND at half health.\n" +
            "• Boss XP is 1,500. Phone headshots pay 40 XP. Ammo drops rise with the wave.\n" +
            "• Kill streaks call out at 3 kills and every 5 after that.\n" +
            "• Wave and session timers sit under the clock. Accuracy shows on your stats.\n" +
            "• Every 4th non-boss wave is a DOUBLE XP ROUND.\n" +
            "• Admin can jump straight to a chosen wave.\n\n" +
            "HOLD THE LINE."
        );
    }
  }
}

hz.Component.register(Changelog);
