// Button Custody — shared rules. Each team gets an identical seeded lane of
// heavy crusher gates. All of a lane's gates hang on ONE button: while the
// Keeper holds it the gates stay up, but their grip drains. The Runner holds
// RUN to move. A gate that comes down on the Runner flattens them; a gate
// that is already down just blocks the way. Roles swap partway (by distance
// or by the clock, whichever comes first).
// Trios: one Runner, two Keepers who must BOTH hold (grip drains slower).
import { makeRng } from './rng.js';

export const CUSTODY = {
  duration: 50,
  length: 92, // ~21 s of pure running; with the gates a good team needs ~35-45 s
  runMax: 4.4,
  accel: 18,
  decel: 26,
  rw: 0.32, // runner half-width
  riseS: 0.34, // gate travel up, seconds
  fallS: 0.2, // gate travel down, seconds
  hitBelow: 0.55, // gate height (0 closed .. 1 open) below which it hits the runner
  drain: 1 / 2.5, // grip per second while holding (pair keeper)
  trioDrain: 1 / 3.2, // each of two trio keepers
  recover: 1 / 1.6,
  relock: 0.3, // grip needed to press again after a slip
  flatMs: 1100,
  backOff: 1.0, // respawn distance before the gate that flattened you
  swapPauseMs: 1300,
  swapGraceMs: 1800, // wait this long at most for the runner to be clear of gates
};

/** Gates as [{x, w}], wider (longer to cross) later on; a few close doubles,
 *  and in the last stretch long "tunnels" that test the keeper's grip. */
export function makeCourse(seed) {
  const rng = makeRng((seed ^ 0xc057) >>> 0);
  const gates = [];
  let x = 4.5;
  let i = 0;
  while (x < CUSTODY.length - 5) {
    const k = x / CUSTODY.length;
    const tunnel = k > 0.55 && i % 2 === 0;
    const w = Math.round((tunnel ? rng.range(3.4, 4.4) : 0.9 + k * 1.5 + rng.range(-0.2, 0.3)) * 10) / 10;
    gates.push({ x: Math.round(x * 10) / 10, w });
    // a "double" every so often after the first third: a short gap, same hold
    if (!tunnel && k > 0.33 && i % 3 === 1 && x + w + 1.6 + 1.2 < CUSTODY.length - 5) {
      const x2 = x + w + 1.6;
      const w2 = Math.round((0.8 + rng.range(0, 0.4)) * 10) / 10;
      gates.push({ x: Math.round(x2 * 10) / 10, w: w2 });
      x = x2 + w2;
    } else x += w;
    x += rng.range(4.2, 5.8);
    i++;
  }
  return { gates, length: CUSTODY.length };
}

/** Which team member runs during rotation `k` (pairs swap once, trios twice). */
export function runnerIndex(n, k) {
  return k % n;
}

export function rotationsFor(n) {
  return n >= 3 ? 3 : n === 2 ? 2 : 1;
}
