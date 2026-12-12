// Signal Lost — shared rules. The server owns sequences, progress and scoring;
// clients use the same deterministic button field so the instructor's mirror
// view and the executor's pad show the same drifting buttons.
import { makeRng } from './rng.js';

export const SIGNAL = {
  stepMs: 600, // each color fills the screen this long
  gapMs: 150, // dark beat between colors so repeats stay readable
  leadMs: 900, // "WATCH" beat before the first color
  // Sequence length per stage. Trios get +1 (two executors share the pad).
  lengths: [4, 5, 5, 6, 6, 7, 7, 8, 8],
  // Stages that must be entered backwards (shown on both phones as a twist).
  reversed: new Set([4, 7]),
  // Drift speed of the executor's buttons per stage (field units / second).
  speeds: [0.025, 0.06, 0.09, 0.12, 0.15, 0.17, 0.19, 0.2, 0.21],
  freezeMs: 1000, // wrong button: pad locks briefly
  betweenMs: 1500, // celebrate + swap roles
  maxReplays: 2,
  points: { correct: 100, stage: 150, mistake: 35, replay: 25 },
  field: { w: 1, h: 1.2, r: 0.155 },
};

export function stageLength(stage, trio) {
  const L = SIGNAL.lengths[Math.min(stage, SIGNAL.lengths.length - 1)];
  return L + (trio ? 1 : 0);
}

export function isReversed(stage) {
  return SIGNAL.reversed.has(stage);
}

export function showDurationMs(len) {
  return SIGNAL.leadMs + len * (SIGNAL.stepMs + SIGNAL.gapMs);
}

/** The color index on screen `ms` into a show, or -1 for a dark beat. */
export function showColorAt(seq, ms) {
  const t = ms - SIGNAL.leadMs;
  if (t < 0) return { i: -1, c: -1 };
  const per = SIGNAL.stepMs + SIGNAL.gapMs;
  const i = Math.floor(t / per);
  if (i >= seq.length) return { i: seq.length, c: -1 };
  return { i, c: t - i * per < SIGNAL.stepMs ? seq[i] : -1 };
}

/** No color twice in a row: repeats are hard to read even with a gap. */
export function makeSequence(seed, team, stage, len) {
  const rng = makeRng((seed ^ (team * 7919) ^ (stage * 104729)) >>> 0);
  const out = [];
  while (out.length < len) {
    const c = rng.int(0, 5);
    if (c === out[out.length - 1]) continue;
    out.push(c);
  }
  return out;
}

/**
 * Deterministic bouncing-button field. Bodies drift, bounce off the walls
 * and each other, and never overlap. Same seed + same elapsed time = same
 * positions on every device, at any frame rate (fixed 120 Hz substeps).
 */
export class ButtonField {
  constructor(seed, speed) {
    const { w, h, r } = SIGNAL.field;
    this.w = w;
    this.h = h;
    this.r = r;
    this.t = 0;
    const rng = makeRng(seed >>> 0);
    // Start on a loose grid so nothing begins overlapped, then jitter.
    const order = rng.shuffle([0, 1, 2, 3, 4, 5]);
    const cols = 2;
    const rows = 3;
    this.b = order.map((color, i) => {
      const cx = ((i % cols) + 0.5) * (w / cols) + rng.range(-0.05, 0.05);
      const cy = (Math.floor(i / cols) + 0.5) * (h / rows) + rng.range(-0.04, 0.04);
      const a = rng.range(0, Math.PI * 2);
      return { color, x: cx, y: cy, vx: Math.cos(a) * speed, vy: Math.sin(a) * speed };
    });
    this.speed = speed;
  }

  advanceTo(t) {
    const step = 1 / 120;
    // Cap catch-up work after a long background pause.
    if (t - this.t > 20) this.t = t - 20;
    while (this.t + step <= t) {
      this.step(step);
      this.t += step;
    }
  }

  step(dt) {
    const { w, h, r } = this;
    const b = this.b;
    for (const p of b) {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.x < r) { p.x = r; p.vx = Math.abs(p.vx); }
      if (p.x > w - r) { p.x = w - r; p.vx = -Math.abs(p.vx); }
      if (p.y < r) { p.y = r; p.vy = Math.abs(p.vy); }
      if (p.y > h - r) { p.y = h - r; p.vy = -Math.abs(p.vy); }
    }
    const min = r * 2;
    for (let i = 0; i < b.length; i++) {
      for (let j = i + 1; j < b.length; j++) {
        const p = b[i];
        const q = b[j];
        const dx = q.x - p.x;
        const dy = q.y - p.y;
        const d2 = dx * dx + dy * dy;
        if (d2 >= min * min || d2 === 0) continue;
        const d = Math.sqrt(d2);
        const nx = dx / d;
        const ny = dy / d;
        // separate
        const push = (min - d) / 2;
        p.x -= nx * push;
        p.y -= ny * push;
        q.x += nx * push;
        q.y += ny * push;
        // equal-mass elastic bounce along the normal
        const rel = (q.vx - p.vx) * nx + (q.vy - p.vy) * ny;
        if (rel < 0) {
          p.vx += rel * nx;
          p.vy += rel * ny;
          q.vx -= rel * nx;
          q.vy -= rel * ny;
        }
      }
    }
    // keep a constant drift speed (bounces never speed things up or stall them)
    for (const p of b) {
      const s = Math.hypot(p.vx, p.vy) || 1;
      p.vx = (p.vx / s) * this.speed;
      p.vy = (p.vy / s) * this.speed;
    }
  }

  /** Button under a field-space point, nearest centre wins. */
  hit(x, y, slop = 0.02) {
    let best = null;
    let bd = Infinity;
    for (const p of this.b) {
      const d = Math.hypot(p.x - x, p.y - y);
      if (d <= this.r + slop && d < bd) {
        bd = d;
        best = p;
      }
    }
    return best;
  }
}

export function teamScore(t) {
  const P = SIGNAL.points;
  return t.correct * P.correct + t.stagesDone * P.stage - t.mistakes * P.mistake - t.replays * P.replay;
}
