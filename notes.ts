import * as hz from 'horizon/core';

/**
 * NOTES DISPLAY
 * Attaches to a Text Gizmo to show important info to players.
 */
class Notes extends hz.Component<typeof Notes> {
  static propsDefinition = {};

  start() {
    const textGizmo = this.entity.as(hz.TextGizmo);
    if (textGizmo) {
        textGizmo.text.set(
            "⚠️ IMPORTANT NOTES ⚠️\n\n" +
            "1. When you join, you are placed on the moving lobby.\n" +
            "   Weapons can take up to 30 seconds to spawn. Please wait!\n\n" +
            "2. If your weapons disappear or float away, DON'T PANIC!\n" +
            "   Our 'Watchdog' system will detect it and give you new ones in about 5 seconds.\n\n" +
            "3. On a phone, aim with the camera.\n" +
            "   The main button fires. The second button reloads.\n" +
            "   You do not need to grab the gun.\n\n" +
            "4. Every 5th wave has one giant boss.\n" +
            "   The body is a random zombie each time.\n" +
            "   Wave 5 is still named THE BUTCHER.\n" +
            "   Killing it restores full health,\n" +
            "   gives a 3 minute speed boost,\n" +
            "   and adds 1,500 XP.\n" +
            "   If you go down, you come back on the next wave.\n" +
            "   The last living player gets one second wind.\n" +
            "   Clearing a wave gives you a bit more health back.\n" +
            "   Step on the start pad to ready up.\n\n" +
            "5. Zombies that catch on a door or wall are pulled back onto the floor.\n" +
            "   They walk toward you.\n" +
            "   A new one stands still for 3 seconds,\n" +
            "   then the fight is on.\n" +
            "   A few come in at a time, not the whole wave.\n\n" +
            "6. The clock starts on Eastern time.\n" +
            "   Step into the lobby clock pad to change your zone.\n" +
            "   It stays on your profile.\n\n" +
            "7. Gold speed balls sit just above the zombie floor.\n" +
            "   Walk into one the same way you pick up ammo.\n" +
            "   You move faster for 2 minutes. Popup says SPEED 2:00.\n" +
            "   Grabbing another one refreshes the 2 minutes.\n" +
            "   When someone grabs one, it disappears for everyone.\n\n" +
            "Build v27.1.1 — TypeScript 4.7.4\n" +
            "(The Horizon desktop editor compiles with 4.7.4.)\n\n" +
            "(These are known Horizon bugs being worked around. Thanks for your patience!)"
        );
    }
  }
}

hz.Component.register(Notes);
