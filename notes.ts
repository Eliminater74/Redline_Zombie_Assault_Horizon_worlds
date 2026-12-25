import * as hz from 'horizon/core';

/**
 * NOTES DISPLAY
 * Attach this script to the backboard. Then put the Text Gizmo in the
 * textGizmo slot on the script.
 * (If textGizmo is empty, it still works when the script is on the Text Gizmo itself.)
 *
 * The sign shows a few notes at a time: hold, next page, hold, next page,
 * then back to the first page. It loops like a short video.
 *
 * TO ADD A NOTE: add one string to the notes list below. Lines are grouped
 * into pages automatically. Keep one note per line.
 */
class Notes extends hz.Component<typeof Notes> {
  static propsDefinition = {
    /** The Text Gizmo that shows the notes. Assign it on the backboard. */
    textGizmo: { type: hz.PropTypes.Entity },
    /** Seconds each page stays on the sign. */
    holdSeconds: { type: hz.PropTypes.Number, default: 8 },
  };

  private readonly version = 'v27.1.5';

  /** One player note per line. The sign groups these into pages. */
  private readonly notes: string[] = [
    "• Some building designs changed. Look around if a room or path feels different.",
    "• Moving platforms ease in and out of each stop.",
    "• Later waves should run smoother. Wave size and ammo drops stay the same.",
    "• When you join, you are placed on the moving lobby. The lobby keeps moving.",
    "• The gun fires only while you hold it. Walking is not taken by the HUD.",
    "• Weapons can take up to 30 seconds to spawn. Please wait.",
    "• If weapons disappear or float away, wait. Watchdog gives new ones in about 5 seconds.",
    "• On a phone, aim with the camera. The main button fires. The second button reloads.",
    "• Every 5th wave has one giant boss. The body is a random zombie each time.",
    "• Wave 5 is still named THE BUTCHER. The kill restores full health, 3 minutes of speed, and 1,500 XP.",
    "• If you go down, you come back next wave. The last living player gets one second wind.",
    "• Clearing a wave gives a bit more health. Any player can step on the start pad to begin.",
    "• Join during a match and you enter on the next wave.",
    "• Zombies stuck on a door or wall are pulled back onto the floor. They walk toward you.",
    "• Zombies come in a mix of every type. A few come in at a time, then they walk.",
    "• Waves fill in without sitting at 0 / 0. A new zombie starts walking shortly after it appears.",
    "• Your best kill streak is saved. Chain kills within 4 seconds to raise it.",
    "• The clock starts on Eastern time. Step on the lobby clock pad to change your zone.",
    "• Ammo pickups stay on your stats and the Most Ammo leaderboard.",
    "• Gold speed balls sit just above the zombie floor. Walk into one the same way you pick up ammo.",
    "• A speed ball lasts 2 minutes. Grabbing another refreshes it. It disappears for everyone.",
    "• Build v27.1.5. TypeScript 4.7.4. These are known Horizon bugs being worked around.",
  ];

  /** How many notes fit on one page. */
  private readonly linesPerPage = 5;
  /** Shown at the end of every page. */
  private readonly footer = "HOLD THE LINE.";

  private textGizmo: hz.TextGizmo | null = null;
  private pages: string[] = [];
  private pageIndex = 0;
  // HORIZON BUG WORKAROUND: store the interval handle and clear it in cleanup().
  private pageTimer: number | null = null;

  start() {
    // Prefer the Text Gizmo from the slot. Fall back to the entity this script sits on.
    let gizmo: hz.TextGizmo | null = null;
    if (this.props.textGizmo) {
      try { gizmo = this.props.textGizmo.as(hz.TextGizmo); } catch (e) { gizmo = null; }
      if (!gizmo) console.warn("[Notes] The textGizmo slot is not a Text Gizmo.");
    }
    if (!gizmo) gizmo = this.entity.as(hz.TextGizmo);
    if (!gizmo) {
      console.warn("[Notes] Assign a Text Gizmo to the textGizmo slot on this script.");
      return;
    }
    this.textGizmo = gizmo;
    this.pages = this.buildPages();
    if (this.pages.length === 0) return;

    this.showPage(0);

    // One page: no timer needed.
    if (this.pages.length > 1) {
      const hold = Math.max(2, this.props.holdSeconds ?? 8) * 1000;
      this.pageTimer = this.async.setInterval(() => this.nextPage(), hold);
    }
  }

  cleanup(): void {
    if (this.pageTimer !== null) {
      this.async.clearInterval(this.pageTimer);
      this.pageTimer = null;
    }
  }

  /** Groups the notes into pages. Each page repeats the header and page number. */
  private buildPages(): string[] {
    const pages: string[] = [];
    const total = Math.ceil(this.notes.length / this.linesPerPage);
    if (total === 0) return pages;

    const header = "=== IMPORTANT NOTES " + this.version + " ===";
    for (let p = 0; p < total; p++) {
      const chunk = this.notes.slice(p * this.linesPerPage, (p + 1) * this.linesPerPage);
      let end = this.footer;
      if (total > 1) end = "PAGE " + (p + 1) + "/" + total + "   -   " + this.footer;
      pages.push(header + "\n\n" + chunk.join("\n") + "\n\n" + end);
    }
    return pages;
  }

  private nextPage(): void {
    if (this.pages.length === 0) return;
    this.pageIndex = (this.pageIndex + 1) % this.pages.length;
    this.showPage(this.pageIndex);
  }

  private showPage(index: number): void {
    if (!this.textGizmo) return;
    try {
      this.textGizmo.text.set(this.pages[index] ?? '');
    } catch (e) {
      console.warn("[Notes] Could not update the sign text", e);
    }
  }
}

hz.Component.register(Notes);
