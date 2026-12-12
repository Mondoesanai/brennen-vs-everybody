// Pack for Disaster — shared rules. A portrait world (px units, y down): the
// open suitcase hangs in the upper left, a carrying lane runs up the right,
// the pile sits on the floor, and two marked side chutes eat whatever leaves.
// The server runs the physics (matter-js); clients draw it and send intent.

export const PACK = {
  W: 400,
  H: 640,
  wallT: 40,
  // the open suitcase (interior box; walls sit just outside it)
  // Against the left wall, with 150px of headroom and a wide lane on the
  // right, so even the portrait can be carried up and lowered in. Sized so
  // roughly five of the seven useful things fit: choosing is the game.
  bag: { x0: 14, x1: 164, y0: 150, y1: 260, t: 14 },
  // side chutes: gaps in the side walls; anything that leaves through one is gone
  chute: { y0: 332, y1: 404 },
  lostMargin: 34, // px past the wall line
  stableMs: 800, // inside + nearly still for this long = packed
  stableSpeed: 1.4, // px per 16 ms step
  gravity: 1.0, // matter gravity.y at rest
  tiltRate: 3.2, // max rad/s the shared gravity can turn
  captainMs: 12000,
  handoverMs: 1200,
  maxHold: 1, // bodies one player may hold
  dragStiff: 0.16,
  throwMax: 22, // px/step cap on release speed
  lostPenalty: 60,
};

// Camping trip. value = points if packed; junk is worth nothing and takes space.
// kind drives the client's 3D model; shape/size drive the collider.
export const ITEMS = [
  { kind: 'water', name: 'Water', value: 150, shape: 'rect', w: 30, h: 66, density: 0.0016, useful: true },
  { kind: 'cooler', name: 'Food cooler', value: 200, shape: 'rect', w: 76, h: 50, density: 0.0014, useful: true },
  { kind: 'tent', name: 'Tent', value: 250, shape: 'rect', w: 116, h: 38, density: 0.0011, chamfer: 16, useful: true },
  { kind: 'flashlight', name: 'Flashlight', value: 100, shape: 'rect', w: 66, h: 22, density: 0.0016, chamfer: 8, useful: true },
  { kind: 'blanket', name: 'Blanket', value: 150, shape: 'rect', w: 86, h: 34, density: 0.0008, chamfer: 10, useful: true },
  { kind: 'firstaid', name: 'First aid kit', value: 150, shape: 'rect', w: 50, h: 42, density: 0.0013, useful: true },
  { kind: 'marshmallows', name: 'Marshmallows', value: 100, shape: 'rect', w: 42, h: 34, density: 0.0006, chamfer: 8, useful: true },
  { kind: 'bowling', name: 'Bowling ball', value: 0, shape: 'circle', r: 27, density: 0.006 },
  { kind: 'fog', name: 'Fog machine', value: 0, shape: 'rect', w: 76, h: 52, density: 0.0018 },
  { kind: 'portrait', name: 'Giant portrait', value: 0, shape: 'rect', w: 140, h: 106, density: 0.0016, portrait: true },
];
// Trios have three pairs of hands, so their pile carries two more pieces of junk.
export const TRIO_EXTRA = [
  { kind: 'flamingo', name: 'Pool flamingo', value: 0, shape: 'rect', w: 70, h: 56, density: 0.0005, chamfer: 18 },
  { kind: 'disco', name: 'Disco ball', value: 0, shape: 'circle', r: 24, density: 0.003 },
];

export function itemsFor(trio) {
  return trio ? [...ITEMS, ...TRIO_EXTRA] : ITEMS.slice();
}

export const MAX_VALUE = ITEMS.reduce((a, b) => a + b.value, 0);

/** Interior test for "in the suitcase" (center inside the box). */
export function inBag(x, y) {
  const b = PACK.bag;
  return x > b.x0 + 2 && x < b.x1 - 2 && y > b.y0 + 2 && y < b.y1;
}

/** Gravity vector for an angle (0 = straight down the screen, +π/2 = right). */
export function gravityFor(angle) {
  return { x: Math.sin(angle) * PACK.gravity, y: Math.cos(angle) * PACK.gravity };
}

/** Wraps an angle to (-π, π]. */
export function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a <= -Math.PI) a += Math.PI * 2;
  return a;
}

/**
 * Screen-plane gravity angle from a device's accelerationIncludingGravity,
 * corrected for how the browser has rotated the page. Returns null when the
 * phone lies flat (no meaningful in-plane direction).
 */
export function tiltAngleFromMotion(ax, ay, screenAngleDeg = 0) {
  if (!Number.isFinite(ax) || !Number.isFinite(ay)) return null;
  if (Math.hypot(ax, ay) < 2.5) return null;
  // Device frame: +x right, +y up the screen. Spec values are the reaction
  // to gravity, so an upright phone reads y ≈ +9.8. "Down the screen" is −y.
  // screen.orientation.angle 90 = the page is drawn rotated a quarter turn
  // (phone turned counterclockwise); rotate device axes into page axes.
  const r = (screenAngleDeg * Math.PI) / 180;
  const sx = ax * Math.cos(r) - ay * Math.sin(r);
  const sy = ax * Math.sin(r) + ay * Math.cos(r);
  // gravity points toward −(sx, sy) in device coords; on screen, y grows downward
  return wrapAngle(Math.atan2(-sx, sy));
}
