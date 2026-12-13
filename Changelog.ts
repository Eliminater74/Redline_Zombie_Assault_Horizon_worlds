import * as hz from 'horizon/core';

/**
 * CHANGELOG DISPLAY
 * Attaches to a Text Gizmo and displays the latest updates.
 */
class Changelog extends hz.Component<typeof Changelog> {
  static propsDefinition = {};

  start() {
    const textGizmo = this.entity.as(hz.TextGizmo);
    if (textGizmo) {
        textGizmo.text.set(
            "=== UPDATE v26.1.9 (Dec 12) ===\n" +
            "BOSS WAVES\n\n" +
            "• Every 5th wave has one giant\n" +
            "• Twice as tall as the pack\n" +
            "• Much more health, much slower\n" +
            "• The name pops up when it\n" +
            "  walks in: THE BUTCHER\n" +
            "• Wave 10 — THE GRAVEKING\n" +
            "• Wave 15 — THE HOLLOW SAINT\n" +
            "• Then THE RED WARDEN and\n" +
            "  THE BONE CHOIR, then it repeats\n" +
            "• The red panel still says BOSS\n\n" +
            "Assign the Lich prefab on\n" +
            "Wave Manager for a unique model.\n" +
            "Without it, the boss is a giant\n" +
            "version of a normal zombie.\n\n" +
            "MOBILE\n\n" +
            "• Phones can shoot without\n" +
            "  grabbing the gun\n" +
            "• Main button fires\n" +
            "• Second button reloads\n\n" +
            "HOLD THE LINE. BREAK YOUR RECORD."
        );
    }
  }
}

hz.Component.register(Changelog);
