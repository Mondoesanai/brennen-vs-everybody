// Tap vs swipe classification for the race. A swipe must never also count as
// a burst of acceleration taps, so a press is only committed as a tap once we
// know it is not turning into a swipe: on release, or after it has stayed
// still for commitMs. Swipes fire as soon as the finger travels far enough,
// without waiting for release.

export class GestureClassifier {
  constructor(opts = {}) {
    this.slop = opts.slop ?? 14; // px of movement still treated as a tap
    this.swipeDist = opts.swipeDist ?? 30; // px of vertical travel for a swipe
    this.swipeWindow = opts.swipeWindow ?? 450; // ms after press to still count as swipe
    this.commitMs = opts.commitMs ?? 150;
    this.pointers = new Map();
  }

  down(id, x, y, t) {
    this.pointers.set(id, { x0: x, y0: y, t0: t, committed: false, consumed: false, moved: 0 });
    return null;
  }

  move(id, x, y, t) {
    const p = this.pointers.get(id);
    if (!p || p.consumed) return null;
    const dx = x - p.x0;
    const dy = y - p.y0;
    p.moved = Math.max(p.moved, Math.hypot(dx, dy));
    if (t - p.t0 <= this.swipeWindow && Math.abs(dy) >= this.swipeDist && Math.abs(dy) > Math.abs(dx) * 1.1) {
      p.consumed = true;
      return { type: 'swipe', dir: dy < 0 ? 'up' : 'down' };
    }
    return null;
  }

  up(id, x, y, t) {
    const p = this.pointers.get(id);
    this.pointers.delete(id);
    if (!p || p.consumed || p.committed) return null;
    const moved = Math.max(p.moved, Math.hypot(x - p.x0, y - p.y0));
    if (moved <= this.slop * 1.6) return { type: 'tap' };
    return null;
  }

  cancel(id) {
    this.pointers.delete(id);
  }

  /** Commit long-ish still presses as a single tap. Call every frame. */
  poll(t) {
    const out = [];
    for (const p of this.pointers.values()) {
      if (!p.consumed && !p.committed && t - p.t0 >= this.commitMs && p.moved <= this.slop) {
        p.committed = true;
        out.push({ type: 'tap' });
      }
    }
    return out;
  }
}
