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
            "=== UPDATE v26.1.13 (Dec 14) ===\n" +
            "RADAR\n" +
            "• Points where you are looking\n" +
            "• Follows the nearby zombies\n" +
            "  as a group, not one stale one\n\n" +
            "HUD\n" +
            "• Ammo sits further right\n" +
            "  so it clears the health bar\n\n" +
            "TypeScript 4.7.4\n" +
            "Horizon desktop editor\n\n" +
            "DOORS AND WALLS\n" +
            "• Zombies step off the doorway\n" +
            "  when they spawn\n" +
            "• If one stops in a door or\n" +
            "  wall, it is pulled onto open\n" +
            "  floor within a few seconds\n\n" +
            "BOSS — every 5th wave\n" +
            "• The model is random\n" +
            "  Female, male, skeleton,\n" +
            "  lich, henchman, or samurai\n" +
            "• A new roll every boss wave\n" +
            "• Twice as tall, much tougher\n" +
            "• At least 5000 health\n" +
            "• Headshots hurt less\n" +
            "• About half speed\n" +
            "• Red panel says BOSS\n" +
            "• Name pops up in red\n" +
            "• Wave 5 — THE BUTCHER\n" +
            "• Wave 10 — THE GRAVEKING\n" +
            "• Wave 15 — THE HOLLOW SAINT\n" +
            "• Wave 20 — THE RED WARDEN\n" +
            "• Wave 25 — THE BONE CHOIR\n" +
            "• Then the names repeat\n\n" +
            "PHONE\n" +
            "• Shoot without grabbing\n" +
            "• Main button fires\n" +
            "• Second button reloads\n" +
            "• Aim with the camera\n" +
            "• HUD sits above the joystick\n" +
            "  and the jump button\n\n" +
            "FIXES\n" +
            "• A wave reset no longer\n" +
            "  breaks the next wave\n" +
            "• A stuck death adds one\n" +
            "  zombie, not two\n" +
            "• Red screen only when hurt\n" +
            "• Headshot callout matches\n" +
            "  the real damage\n" +
            "• Guns retry if they fail\n" +
            "  to attach\n" +
            "• Survival XP only if alive\n\n" +
            "HOLD THE LINE. BREAK YOUR RECORD."
        );
    }
  }
}

hz.Component.register(Changelog);
