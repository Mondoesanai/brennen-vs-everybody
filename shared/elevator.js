// Elevator Pitch — shared rules. A portrait world (px units, y down): a glass
// platform balanced on one piston in the middle of an elevator car. Luggage
// drops in through the ceiling hatch; weight off-centre tips the platform.
// Level enough and the car rises; past the red line it stalls; tip it far
// enough and things slide off the ends and fall down the shaft.
// The server runs the physics (matter-js); clients draw it and send intent.

export const ELEV = {
  W: 400,
  H: 640,
  wallT: 40,
  // the car's upper walls stop at wallBottom so the platform ends are open
  wallBottom: 330,
  pivot: { x: 200, y: 440 },
  half: 150, // platform half-length
  thick: 18,
  // low guard rails at both ends: luggage that SLIDES stops; luggage that is
  // stacked high, flung, or lifted over still goes down the shaft
  railH: 14,
  railW: 8,
  // drop rhythm (seconds between drops): pairs vs trios, see dropSchedule
  dropEvery: 5.0,
  dropEveryTrio: 5.0, // kept separate so it can be tuned after a human trio playtest
  // arms get tired: a held bag carries no weight on the deck, so unlimited
  // holding would let a team hover its heaviest luggage all round
  holdMaxMs: 5000,
  // the golden suitcase arrives under a little parachute: slow enough to grab mid-air
  chuteAir: 0.14, // ≈100 px/s terminal: about 3 s from the hatch to the pile
  // balance: torsion spring on the piston (matter torque units)
  spring: 3.3,
  damp: 52,
  redLine: 0.16, // rad (~9°): beyond this the car stalls
  maxTilt: 0.44, // rad (~25°): hard stop; things slide off at this angle
  riseRate: 0.4, // floors per second while level
  lostFloors: 1, // every bag that goes down the shaft sends the car down a floor
  // VIP corners: the outer part of each end, measured along the platform
  zoneIn: 78, // |local x| from here…
  zoneOut: 150, // …to the end
  highAt: 34, // centre height above the deck that counts as "stacked high"
  highTop: 170,
  stableMs: 1000, // the golden suitcase must sit still in a corner this long
  stableSpeed: 0.9, // px per 16 ms step
  goldenBonus: 300,
  goldenAt: 0.4, // fraction of the round when the golden suitcase drops
  shoveWindowMs: 1000, // a release this close before going over counts as a shove
  lostY: 700, // below this the item is gone
  lostX: 70, // this far past either side wall is gone
  dragStiff: 0.16,
  throwMax: 22,
  // scoring: floors are the game; keeping luggage aboard is the tiebreak-ish bonus
  floorPts: 100,
  aboardPts: 300, // × fraction of dropped luggage still aboard at the bell
};

// The luggage. Shapes drive the colliders; kind drives the 3D model.
// Passenger dummies are tall and tip over; the hatbox rolls.
export const LUGGAGE = {
  carryon: { kind: 'carryon', name: 'Carry-on', shape: 'rect', w: 54, h: 40, density: 0.0016, chamfer: 6 },
  duffel: { kind: 'duffel', name: 'Duffel bag', shape: 'rect', w: 74, h: 32, density: 0.0011, chamfer: 14 },
  trunk: { kind: 'trunk', name: 'Steamer trunk', shape: 'rect', w: 80, h: 48, density: 0.002, chamfer: 5 },
  hatbox: { kind: 'hatbox', name: 'Hatbox', shape: 'circle', r: 21, density: 0.0014 },
  skis: { kind: 'skis', name: 'Ski bag', shape: 'rect', w: 112, h: 20, density: 0.0012, chamfer: 8 },
  guitar: { kind: 'guitar', name: 'Guitar case', shape: 'rect', w: 96, h: 30, density: 0.0012, chamfer: 12 },
  carrier: { kind: 'carrier', name: 'Cat carrier', shape: 'rect', w: 50, h: 40, density: 0.0015, chamfer: 8 },
  passenger: { kind: 'passenger', name: 'Passenger', shape: 'rect', w: 28, h: 58, density: 0.0019, chamfer: 10 },
  golden: { kind: 'golden', name: 'Golden suitcase', shape: 'rect', w: 54, h: 38, density: 0.0048, chamfer: 6, golden: true },
};

const POOL = ['carryon', 'duffel', 'trunk', 'hatbox', 'skis', 'guitar', 'carrier', 'passenger', 'carryon', 'passenger'];

/**
 * The drop schedule for one team: the same seed gives every team the same
 * luggage at the same moments in the same spots, so teams are comparable.
 * Trio normalization: a trio gets the SAME luggage at the same moments as a
 * pair (dropEveryTrio, kept as its own knob), luggage kept aboard is scored as
 * a FRACTION of what dropped (no winning on volume), every corner has the same
 * leverage, and holds time out (holdMaxMs) so a third hand cannot hover a
 * heavy bag off the deck all round. Why not "more drops for more hands":
 * measured with a scripted balancer over 6 seeds (not a human playtest),
 * pairs reached 13-15 floors; trios 11-14 on the same schedule, 9-12.5 with
 * 25% more drops and ~11 with 9% more. Three people on one small platform
 * mostly get in each other's way; extra luggage would punish them twice.
 */
export function dropSchedule(rng, durationSec, trio = false) {
  const out = [];
  const every = trio ? ELEV.dropEveryTrio : ELEV.dropEvery;
  const goldenAt = Math.round(durationSec * ELEV.goldenAt * 1000);
  let t = 1.2;
  let k = 0;
  const bag = rng.shuffle(POOL);
  while (t < durationSec - 3) {
    const at = Math.round(t * 1000);
    // the golden suitcase replaces the drop nearest its moment
    out.push({ at, kind: bag[k % bag.length], x: Math.round(rng.range(118, 282)) });
    k++;
    t += every * rng.range(0.85, 1.15);
  }
  let gi = 0;
  for (let i = 1; i < out.length; i++) if (Math.abs(out[i].at - goldenAt) < Math.abs(out[gi].at - goldenAt)) gi = i;
  if (out.length) {
    out[gi].kind = 'golden';
    out[gi].x = Math.round(rng.range(170, 230)); // lands near the middle: claiming it is a choice
  }
  return out.map((d, i) => ({ i, ...d, ...LUGGAGE[d.kind] }));
}

/** World point → platform frame (x along the deck, h = height above the deck). */
export function toDeck(x, y, angle) {
  const { pivot, thick } = ELEV;
  const dx = x - pivot.x;
  const dy = y - pivot.y;
  const c = Math.cos(-angle);
  const s = Math.sin(-angle);
  const lx = dx * c - dy * s;
  const ly = dx * s + dy * c;
  return { x: lx, h: -ly - thick / 2 };
}

/** Platform frame → world point. */
export function fromDeck(lx, h, angle) {
  const { pivot, thick } = ELEV;
  const ly = -(h + thick / 2);
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return { x: pivot.x + lx * c - ly * s, y: pivot.y + lx * s + ly * c };
}

/**
 * VIP corners. Pairs: player 0 owns the left end, player 1 the right end.
 * Trios: players 0 and 1 own the ends at deck level; player 2 owns the space
 * ABOVE both ends (the golden suitcase has to sit on other luggage there).
 * Every corner is the same distance from the piston, so parking the heavy
 * suitcase in anyone's corner costs the team the same amount of balance.
 */
export function zonesFor(n) {
  const { zoneIn, zoneOut, highAt, highTop } = ELEV;
  if (n <= 1) return [{ owner: 0, x0: -zoneOut, x1: -zoneIn, h0: -10, h1: highTop }, { owner: 0, x0: zoneIn, x1: zoneOut, h0: -10, h1: highTop }];
  if (n === 2) return [{ owner: 0, x0: -zoneOut, x1: -zoneIn, h0: -10, h1: highTop }, { owner: 1, x0: zoneIn, x1: zoneOut, h0: -10, h1: highTop }];
  return [
    { owner: 0, x0: -zoneOut, x1: -zoneIn, h0: -10, h1: highAt },
    { owner: 1, x0: zoneIn, x1: zoneOut, h0: -10, h1: highAt },
    { owner: 2, x0: -zoneOut, x1: -zoneIn, h0: highAt, h1: highTop },
    { owner: 2, x0: zoneIn, x1: zoneOut, h0: highAt, h1: highTop },
  ];
}

/** Which zone (index into zonesFor) a deck-frame point is in, or -1. */
export function zoneAt(zones, lx, h) {
  for (let i = 0; i < zones.length; i++) {
    const z = zones[i];
    if (lx >= z.x0 && lx <= z.x1 && h >= z.h0 && h < z.h1) return i;
  }
  return -1;
}

export const floorsOf = (f) => Math.floor(f + 1e-6);
