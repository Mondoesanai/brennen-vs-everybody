// Pick Someone Fast: one seeded course, identical in every lane. The server
// runs this simulation authoritatively; clients run the same code to predict
// their own runner so taps feel instant.
import { makeRng } from './rng.js';

export const RACE = {
  length: 250,
  vmax: 10.5,
  tapGain: 1.25,
  drag: 0.9,
  maxTapsPerSec: 11,
  tapBurst: 3,
  jumpT: 0.62,
  duckT: 0.7,
  stunT: 0.85,
  judgeDelay: 0.16,
  maxRewind: 0.2,
  cueLead: 1.5, // seconds of warning at current speed
};

export function makeCourse(seed) {
  const rng = makeRng(seed ^ 0x5eed);
  const obstacles = [];
  let d = 24;
  let lastType = null;
  let streak = 0;
  while (d < RACE.length - 14) {
    let type = rng.chance(0.5) ? 'low' : 'high';
    if (type === lastType) streak++;
    else streak = 0;
    if (streak >= 2) { type = type === 'low' ? 'high' : 'low'; streak = 0; }
    // Occasional quick double so it isn't a metronome.
    obstacles.push({ i: obstacles.length, d: Math.round(d * 10) / 10, type });
    lastType = type;
    d += rng.chance(0.18) ? rng.range(9, 11) : rng.range(15, 23);
  }
  return { seed, length: RACE.length, obstacles };
}

export function newRunner() {
  return {
    d: 0,
    v: 0,
    airStart: -9,
    duckStart: -9,
    stunUntil: -9,
    finishedAt: null,
    nextObstacle: 0,
    pending: [], // crossings awaiting judgment {i, t}
    hits: 0,
    clears: 0,
    bucket: RACE.tapBurst,
    bucketT: 0,
    actions: [], // {kind:'jump'|'duck', t}
  };
}

export function isAir(r, t) { return t >= r.airStart && t < r.airStart + RACE.jumpT; }
export function isDuck(r, t) { return t >= r.duckStart && t < r.duckStart + RACE.duckT; }
export function isStunned(r, t) { return t < r.stunUntil; }

/** Rate-limited tap. Returns true if accepted. */
export function applyTap(r, t) {
  if (r.finishedAt != null) return false;
  // refill token bucket
  const dt = Math.max(0, t - r.bucketT);
  r.bucket = Math.min(RACE.tapBurst, r.bucket + dt * RACE.maxTapsPerSec);
  r.bucketT = t;
  if (r.bucket < 1) return false;
  r.bucket -= 1;
  if (isStunned(r, t)) return true; // accepted but no speed while stumbling
  const room = Math.max(0, 1 - r.v / RACE.vmax);
  r.v = Math.min(RACE.vmax, r.v + RACE.tapGain * Math.sqrt(room));
  return true;
}

export function applyAction(r, kind, t) {
  if (r.finishedAt != null) return false;
  if (isStunned(r, t)) return false;
  if (kind === 'jump') {
    if (isAir(r, t)) return false;
    r.airStart = t;
    r.duckStart = -9;
  } else if (kind === 'duck') {
    if (isAir(r, t)) return false;
    if (isDuck(r, t)) return false;
    r.duckStart = t;
  } else return false;
  r.actions.push({ kind, t });
  if (r.actions.length > 24) r.actions.shift();
  return true;
}

function clearedAt(r, ob, tc) {
  for (const a of r.actions) {
    if (ob.type === 'low' && a.kind === 'jump' && a.t <= tc && tc < a.t + RACE.jumpT) return true;
    if (ob.type === 'high' && a.kind === 'duck' && a.t <= tc && tc < a.t + RACE.duckT) return true;
  }
  return false;
}

/**
 * Advance a runner. Calls onEvent({type:'hit'|'clear'|'finish', ...}).
 * judgeDelay lets late-arriving (lag compensated) jumps count; clients pass 0.
 */
export function stepRunner(r, course, t, dt, onEvent, judgeDelay = RACE.judgeDelay) {
  if (r.finishedAt == null) {
    if (isStunned(r, t)) {
      r.v = 0;
    } else {
      r.v = Math.max(0, r.v - r.v * RACE.drag * dt);
      const prev = r.d;
      r.d += r.v * dt;
      // crossings
      while (r.nextObstacle < course.obstacles.length && course.obstacles[r.nextObstacle].d <= r.d) {
        const ob = course.obstacles[r.nextObstacle];
        const frac = r.v > 0 ? (ob.d - prev) / (r.d - prev || 1) : 1;
        const tc = t - dt + dt * Math.min(1, Math.max(0, frac));
        r.pending.push({ i: ob.i, t: tc });
        r.nextObstacle++;
      }
      if (r.d >= course.length) {
        // Interpolate the exact crossing inside this tick so two runners in
        // the same 33 ms step are not recorded as a tie.
        const frac = r.d > prev ? (course.length - prev) / (r.d - prev) : 1;
        const tf = t - dt + dt * Math.min(1, Math.max(0, frac));
        r.d = course.length;
        r.finishedAt = Math.round(tf * 1000) / 1000;
        onEvent?.({ type: 'finish', t: r.finishedAt });
      }
    }
  }
  // judge crossings once the rewind window has passed
  while (r.pending.length && t >= r.pending[0].t + judgeDelay) {
    const p = r.pending.shift();
    const ob = course.obstacles[p.i];
    if (clearedAt(r, ob, p.t)) {
      r.clears++;
      onEvent?.({ type: 'clear', i: p.i, obType: ob.type, t: p.t });
    } else if (r.finishedAt == null || p.t < r.finishedAt) {
      r.hits++;
      r.stunUntil = Math.max(r.stunUntil, t + RACE.stunT);
      r.v = 0;
      onEvent?.({ type: 'hit', i: p.i, obType: ob.type, t });
    }
  }
}

export function nextObstacleAhead(r, course) {
  for (let i = r.nextObstacle; i < course.obstacles.length; i++) {
    const ob = course.obstacles[i];
    if (ob.d > r.d - 0.2) return ob;
  }
  return null;
}
