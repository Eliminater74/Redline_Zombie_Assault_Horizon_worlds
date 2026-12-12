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
            "=== UPDATE v26.1.5 (Dec 12) ===\n" +
            "STABILITY & BUG FIXES\n\n" +
            "• Wave reset no longer corrupts\n" +
            "  the next wave's zombie count\n" +
            "• Stuck deaths spawn one\n" +
            "  replacement, not two\n" +
            "• Low-health red tint only at\n" +
            "  30% HP, not full health\n" +
            "• Headshot popup matches real\n" +
            "  damage (up to 7x)\n" +
            "• Guns and knives retry equip\n" +
            "  if Force Hold fails on spawn\n" +
            "• Survival XP only if you are\n" +
            "  still alive at wave clear\n\n" +
            "HOLD THE LINE. BREAK YOUR RECORD."
        );
    }
  }
}

hz.Component.register(Changelog);
