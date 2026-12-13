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
            "=== UPDATE v26.1.6 (Dec 12) ===\n" +
            "BOSS WAVES\n\n" +
            "• Every 5th wave has a boss\n" +
            "• Wave 5 — THE BUTCHER\n" +
            "• Wave 10 — THE GRAVEKING\n" +
            "• Wave 15 — THE HOLLOW SAINT\n" +
            "• Then THE RED WARDEN and\n" +
            "  THE BONE CHOIR, then it repeats\n" +
            "• The boss is a lich with\n" +
            "  4x health and a slower walk\n" +
            "• The wave panel turns red\n" +
            "  and shows the boss name\n\n" +
            "Assign the Lich prefab on\n" +
            "Wave Manager or the boss uses\n" +
            "a normal model with boss health.\n\n" +
            "HOLD THE LINE. BREAK YOUR RECORD."
        );
    }
  }
}

hz.Component.register(Changelog);
