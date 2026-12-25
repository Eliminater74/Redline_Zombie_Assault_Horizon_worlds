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

  private readonly version = 'v27.1.5';
  private readonly date = 'December 24, 2026';

  /** One user-friendly note per line. The sign groups these into pages. */
  private readonly notes: string[] = [
    "• Some building designs changed. Look around if a room or path feels different.",
    "• Moving platforms ease in and out of each stop.",
    "• Later waves should run smoother. Wave size and ammo drops stay the same.",
    "• The proximity radar still points at nearby zombies and pulses the same way.",
    "• The gun fires only while you hold it. Walking is free again.",
    "• YOUR STATS and the clock sit clear of the lobby signs.",
    "• A heartbeat plays when a zombie is close. It gets louder as the zombie gets nearer.",
    "• Ammo pickups stay on your stats and the Most Ammo leaderboard.",
    "• Each wave starts with a WAVE card. Boss waves also show the name and trait.",
    "• A cleared wave shows the time, your kills, and your headshots.",
    "• Any player can step on the start pad to begin. Join during a match and you enter next wave.",
    "• The lobby keeps moving. A join is placed on it once.",
    "• Downed players return next wave. The last living player gets one second wind.",
    "• Every wave can spawn male, female, skeleton, lich, henchman, and samurai zombies.",
    "• Waves no longer sit at 0 / 0. Zombies start walking shortly after they appear.",
    "• Best kill streaks can now show on a Best Streak leaderboard.",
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
