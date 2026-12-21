import * as hz from 'horizon/core';

/**
 * CHANGELOG DISPLAY
 * Attach this script to the backboard. Then put the Text Gizmo in the
 * textGizmo slot on the script.
 * (If textGizmo is empty, it still works when the script is on the Text Gizmo itself.)
 *
 * The sign shows a few lines at a time: hold, next page, hold, next page,
 * then back to the first page. It loops like a short video.
 *
 * TO ADD A NOTE: add one string to NOTES below. Lines are grouped into
 * pages automatically. Keep one note per line.
 */
class Changelog extends hz.Component<typeof Changelog> {
  static propsDefinition = {
    /** The Text Gizmo that shows the notes. Assign it on the backboard. */
    textGizmo: { type: hz.PropTypes.Entity },
    /** Seconds each page stays on the sign. */
    holdSeconds: { type: hz.PropTypes.Number, default: 8 },
  };

  private readonly version = 'v27.0.0';
  private readonly date = 'December 21, 2026';

  /** One user-friendly note per line. */
  private readonly notes: string[] = [
    "• Phone: center crosshair, phone aim assist, and no knife in the hand.",
    "• Reload now uses reserve ammo. OUT OF AMMO warns when you run dry.",
    "• Health pickups heal 4 HP and work on every device.",
    "• The last living player gets one SECOND WIND at half health.",
    "• Boss XP is 1,500. Phone headshots pay 40 XP. Ammo drops rise with the wave.",
    "• Bosses now have traits: THE BUTCHER hits harder, THE GRAVEKING has more health, and more.",
    "• Boss kill speed now counts down the full 3:00.",
    "• Try to put down BUMMERTOWN in a game: 500 XP, +100 ammo, and 2 minutes of speed.",
    "• Admins and mods: put your left hand behind the left side of your head to open the Joke List menu.",
    "• Fixed: the Joke List menu now opens for every admin and mod, not just one.",
    "• Speed boost shows a countdown under the clock.",
    "• Low ammo warning when a wave is cleared.",
    "• Headshots now land true on every zombie model and on slopes.",
    "• Kill streaks call out at 3 kills and every 5 after that.",
    "• Wave and session timers sit under the clock. Accuracy shows on your stats.",
    "• Every 4th non-boss wave is a DOUBLE XP ROUND.",
    "• Admin can jump straight to a chosen wave.",
    "• This sign now plays in pages, so every note gets time to read.",
    "• Zombies no longer spawn close to players, so they do not pop up in your face.",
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
      if (!gizmo) console.warn("[Changelog] The textGizmo slot is not a Text Gizmo.");
    }
    if (!gizmo) gizmo = this.entity.as(hz.TextGizmo);
    if (!gizmo) {
      console.warn("[Changelog] Assign a Text Gizmo to the textGizmo slot on this script.");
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

    const header = "=== REDLINE " + this.version + " ===\n" + this.date;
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
      console.warn("[Changelog] Could not update the sign text", e);
    }
  }
}

hz.Component.register(Changelog);
