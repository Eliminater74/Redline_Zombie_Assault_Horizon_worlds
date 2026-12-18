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
            "=== REDLINE v26.1.52 ===\n" +
            "December 18, 2026\n" +
            "TypeScript 4.7.4\n\n" +
            "WHAT'S NEW\n" +
            "• Whoever fells the boss\n" +
            "  is named for everyone.\n" +
            "  They get 3 minutes\n" +
            "  of speed\n" +
            "• Speed balls start on\n" +
            "  wave 1 and land apart.\n" +
            "  A kill has a 20% chance\n" +
            "  to drop another\n" +
            "• Zombies come out of\n" +
            "  the doors. One stuck in\n" +
            "  a door still steps onto\n" +
            "  the floor by that door\n" +
            "• Boss health sits under\n" +
            "  the wave sign. It leaves\n" +
            "  when the boss dies\n" +
            "• Joining puts you on the\n" +
            "  moving lobby. The floor\n" +
            "  waits so you do not fall\n" +
            "  onto the roof\n" +
            "• Admin speed counts down\n" +
            "  from 10 in your headset.\n" +
            "  The boost starts after,\n" +
            "  so it survives the trip\n" +
            "  back into the game\n" +
            "• Admin saved-wave reset\n" +
            "  clears only the person\n" +
            "  who walks into it\n" +
            "• Clearing a wave gives\n" +
            "  back a bit more health\n" +
            "• The fight stays the same\n" +
            "  speed. Far zombies just\n" +
            "  do less busywork\n" +
            "• The fight is back up to pace\n" +
            "  A few zombies come in\n" +
            "  together, not one long line\n" +
            "  A new one waits 3 seconds,\n" +
            "  then it can chase you\n" +
            "• A grabbed speed ball is\n" +
            "  removed the same way a\n" +
            "  zombie is, collider and all\n" +
            "• Banners are colored now\n" +
            "  Gold for a wave clear\n" +
            "  Red for a boss\n" +
            "  Cyan for speed\n" +
            "  Green for ammo and health\n" +
            "• Clearing a wave gives you\n" +
            "  a little health back\n" +
            "• A boss wave calls out\n" +
            "  its name\n" +
            "• The counter says LAST ONE\n" +
            "  when one zombie is left\n" +
            "• Ammo pickups say +100\n" +
            "• If you go down, you come\n" +
            "  back on the next wave\n" +
            "• The game does less work\n" +
            "  each moment, so a slow\n" +
            "  server can keep up\n" +
            "• A new zombie waits\n" +
            "  3 seconds, then it can chase\n" +
            "• A few zombies come in\n" +
            "  at a time\n" +
            "• Gold speed balls drop near\n" +
            "  you on the zombie floor\n" +
            "  Walk into one, same as ammo\n" +
            "  Faster for 2 minutes\n" +
            "  Popup says SPEED 2:00\n" +
            "  Another grab refreshes it\n" +
            "  Touching one removes the ball\n" +
            "  from your screen and everyone\n" +
            "  else's\n" +
            "• Killing a boss restores\n" +
            "  your health to full,\n" +
            "  gives 2 minutes of speed,\n" +
            "  and adds 10,000 XP\n" +
            "• Your level no longer resets\n" +
            "  to 0 when you join\n" +
            "• White damage numbers are gone\n" +
            "• Zombies walk toward you\n" +
            "  Ones stuck in a door or wall\n" +
            "  are pulled back to the floor\n" +
            "• Every 5th wave is one boss\n" +
            "  A random zombie, twice as tall\n" +
            "  Slow, and hard to kill\n" +
            "• Wave 5 is THE BUTCHER\n" +
            "  Then Graveking, Hollow Saint,\n" +
            "  Red Warden, Bone Choir\n" +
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
            "  the health bar\n\n" +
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
