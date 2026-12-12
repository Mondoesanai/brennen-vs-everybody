// Pass the Problem: shared rules. Everyone stands in a ring. A ticking
// problem lands on somebody; they throw it to someone else before it goes
// off. The fuse is secret (server only). If it bursts in the air, the thrower
// takes the blame. At the final buzzer, everything still around bursts.

export const PASS = {
  duration: 45,
  ringR: 3.3, // world units, ring of contestants
  flightMs: 560, // throw travel time
  catchMs: 850, // window to tap CATCH after it lands
  fumbleMs: 650, // can't throw for this long after a missed catch
  minHoldMs: 140, // no instant flick-backs
  fuseMinMs: 5200,
  fuseMaxMs: 10800,
  respawnMs: 1700, // a new problem after a burst
  firstAtMs: 900,
  autoThrowMs: 1600, // a disconnected holder throws automatically
  maxProblems: (n) => (n <= 6 ? 1 : 2),
  dangerMs: 5200, // after this the ticking audibly speeds up (public: from spawn time only)
};

// Problems are cosmetic skins, chosen by seed per spawn.
export const SKINS = [
  { key: 'gift', name: 'a suspicious gift', burst: 'confetti', colors: ['#FF6B57', '#FFC23D', '#FFF4E0'] },
  { key: 'clock', name: 'a very loud alarm clock', burst: 'springs', colors: ['#47B5FF', '#FFF4E0', '#1B1147'] },
  { key: 'jelly', name: 'a nervous jelly', burst: 'splat', colors: ['#C5F23A', '#7EA514', '#FFFFFF'] },
  { key: 'casserole', name: 'a ticking casserole', burst: 'steam', colors: ['#FFA26B', '#F3E2C4', '#C13F2C'] },
  { key: 'balloon', name: 'an overfilled water balloon', burst: 'splash', colors: ['#47B5FF', '#BDEBFF', '#FFFFFF'] },
  { key: 'pinata', name: 'a piñata with a timer', burst: 'confetti', colors: ['#FF8FB8', '#A66BFF', '#FFC23D'] },
];

/** Seats around the ring: index i of n, angle 0 = nearest the camera. */
export function seatAngle(i, n) {
  return (i / n) * Math.PI * 2;
}

/**
 * Score for ranking: fewer bursts is better; ties break on less total time
 * holding it (lower tiebreak is better).
 */
export function passScore(p) {
  return -p.caught;
}
