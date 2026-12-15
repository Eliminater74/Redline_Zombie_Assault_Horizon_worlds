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
            "=== REDLINE v26.1.29 ===\n" +
            "December 15, 2026\n" +
            "TypeScript 4.7.4\n\n" +
            "WHAT'S NEW\n" +
            "• Zombies come at you again\n" +
            "  They cannot hit until they\n" +
            "  have had time to appear\n" +
            "• Speed pickups drop near you\n" +
            "  on the zombie floor\n" +
            "• A boss kill restores health,\n" +
            "  gives 2 minutes of speed,\n" +
            "  and adds 10,000 XP\n" +
            "• Your level no longer resets\n" +
            "  when you join\n" +
            "• Damage numbers are gone\n" +
            "• Zombies split up and\n" +
            "  cut off a running player\n" +
            "• Boss model changes\n" +
            "  each boss wave\n" +
            "• High waves stay playable\n" +
            "  Stats save every few seconds\n" +
            "• Clock starts on Eastern\n" +
            "  Step into the lobby clock\n" +
            "  to change your zone\n" +
            "  It stays on your profile\n" +
            "• Joining puts you on the\n" +
            "  moving lobby, not the roof\n" +
            "• Radar points where you look\n" +
            "  and follows the zombie group\n" +
            "• Ammo no longer covers\n" +
            "  the health bar\n" +
            "• Zombies are pulled out of\n" +
            "  doors and walls\n" +
            "• Every 5th wave is a boss\n" +
            "  A random zombie, twice as tall\n" +
            "  Slow, and hard to kill\n" +
            "• Wave 5 is THE BUTCHER\n" +
            "  Then Graveking, Hollow Saint,\n" +
            "  Red Warden, Bone Choir\n\n" +
            "IMPORTANT\n" +
            "• Phone: aim with the camera\n" +
            "  Main button fires\n" +
            "  Second button reloads\n" +
            "  You do not grab the gun\n" +
            "• VR: grab the gun to shoot\n" +
            "• Weapons can take a few\n" +
            "  seconds to appear. Wait.\n\n" +
            "HOLD THE LINE."
        );
    }
  }
}

hz.Component.register(Changelog);
