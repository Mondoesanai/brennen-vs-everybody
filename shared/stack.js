// Stack Your Alibi — shared rules. A portrait world (px, y down): a plinth in
// the middle of the floor, supply shelves on both walls, and a tower that the
// whole team builds out of awkward props. The server runs matter-js; clients
// draw it and send intent. Heights are shown as metres: 100 px = 1 m.

export const STACK = {
  W: 400,
  H: 640,
  wallT: 40,
  // the room's ceiling: everything happens between here and the floor (H)
  ceil: 210,
  // the plinth everyone builds on
  plinth: { x0: 138, x1: 262, top: 566 },
  // wall shelves the props start on: [x0, x1, top y]
  shelves: [
    { x0: 0, x1: 112, y: 330 },
    { x0: 0, x1: 112, y: 450 },
    { x0: 0, x1: 112, y: 570 },
    { x0: 288, x1: 400, y: 330 },
    { x0: 288, x1: 400, y: 450 },
    { x0: 288, x1: 400, y: 570 },
  ],
  shelfT: 12,
  buildSecs: 50, // building time
  settleSecs: 2, // "the alibi must hold": hands off, then measure
  dragStiff: 0.14,
  throwMax: 18, // px/step cap on release speed
  spinRate: 0.055, // rad/step while a rotate key/button is held
  heldDamp: 0.7, // how firmly a held prop follows its aimed angle (0..1)
  gripGain: 0.22, // angle error to angular speed
  gripTurn: 0.1, // rad/step cap on the grip's correction
  vaseBreak: 8.5, // px/step closing speed that breaks the vase
  touchWindowMs: 1500, // "last toucher" window for the vase deal
  stableSpeed: 0.6, // px/step: resting
  floorPad: 4, // a prop within this of the floor touches the floor
  tallGoal: 160, // px, the SURVIVOR objective
  objectiveBonus: 200,
  pxPerMetre: 100,
};

export const metres = (px) => Math.max(0, px) / STACK.pxPerMetre;
export const fmtMetres = (px) => `${metres(px).toFixed(2)} m`;

// Props. `parts` are the collider pieces in the prop's own frame (px, y down,
// origin at the prop's centre); the client builds its model to the same
// outline. Shapes are approximate but honest: what you see is what collides.
export const PROPS = [
  {
    kind: 'chair',
    name: 'Office chair',
    density: 0.0012,
    parts: [
      { t: 'rect', x: -24, y: -24, w: 12, h: 52 }, // backrest
      { t: 'rect', x: 0, y: 6, w: 64, h: 14 }, // seat
      { t: 'rect', x: 0, y: 25, w: 8, h: 24 }, // gas lift
      { t: 'rect', x: 0, y: 41, w: 58, h: 8 }, // wheel base
    ],
  },
  {
    kind: 'duck',
    name: 'Rubber duck',
    density: 0.0007,
    parts: [
      { t: 'circle', x: 0, y: 8, r: 18 },
      { t: 'circle', x: 9, y: -14, r: 11 },
    ],
  },
  {
    kind: 'cone',
    name: 'Traffic cone',
    density: 0.0011,
    parts: [
      { t: 'trap', x: 0, y: -4, w: 40, h: 54, top: 14 }, // body (narrow end up)
      { t: 'rect', x: 0, y: 27, w: 52, h: 8 }, // base plate
    ],
  },
  {
    kind: 'vase',
    name: 'Expensive vase',
    density: 0.0013,
    fragile: true,
    parts: [
      { t: 'rect', x: 0, y: 8, w: 36, h: 44, r: 12 }, // belly
      { t: 'rect', x: 0, y: -22, w: 18, h: 18, r: 4 }, // neck
      { t: 'rect', x: 0, y: -33, w: 26, h: 6, r: 3 }, // lip
      { t: 'rect', x: 0, y: 32, w: 24, h: 6, r: 2 }, // foot
    ],
  },
  {
    kind: 'pin',
    name: 'Bowling pin',
    density: 0.0013,
    parts: [
      { t: 'circle', x: 0, y: 18, r: 15 }, // belly
      { t: 'rect', x: 0, y: 34, w: 18, h: 6, r: 2 }, // flat foot
      { t: 'rect', x: 0, y: -8, w: 12, h: 24, r: 5 }, // neck
      { t: 'circle', x: 0, y: -24, r: 9 }, // head
    ],
  },
  {
    kind: 'pizza',
    name: 'Pizza box',
    density: 0.0009,
    parts: [{ t: 'rect', x: 0, y: 0, w: 98, h: 12, r: 2 }],
  },
  {
    kind: 'cactus',
    name: 'Potted cactus',
    density: 0.0012,
    parts: [
      { t: 'trap', x: 0, y: 22, w: 38, h: 24, top: 30, flip: true }, // pot (wide end up)
      { t: 'rect', x: 0, y: -10, w: 20, h: 42, r: 9 }, // stem
      { t: 'rect', x: 14, y: -14, w: 10, h: 18, r: 5 }, // arm
    ],
  },
  {
    kind: 'lamp',
    name: 'Desk lamp',
    density: 0.0012,
    parts: [
      { t: 'rect', x: 0, y: 30, w: 46, h: 8, r: 3 }, // base
      { t: 'rect', x: -4, y: 4, w: 6, h: 46, r: 3 }, // arm
      { t: 'trap', x: 10, y: -24, w: 34, h: 18, top: 12 }, // shade (opens downward)
    ],
  },
];

export const PROP_KINDS = PROPS.map((p) => p.kind);

/** Rough outline size of a prop (for shelf layout and the client's pick radius). */
export function propSize(def) {
  let x0 = Infinity;
  let x1 = -Infinity;
  let y0 = Infinity;
  let y1 = -Infinity;
  for (const p of def.parts) {
    const hw = p.t === 'circle' ? p.r : p.w / 2;
    const hh = p.t === 'circle' ? p.r : p.h / 2;
    x0 = Math.min(x0, p.x - hw);
    x1 = Math.max(x1, p.x + hw);
    y0 = Math.min(y0, p.y - hh);
    y1 = Math.max(y1, p.y + hh);
  }
  return { w: x1 - x0, h: y1 - y0, x0, x1, y0, y1 };
}

// Secret alibis. Each player privately gets one; +200 if it holds at the end.
// `rivals` are the alibis that pull against this one, so a team usually gets
// a pair that cannot both be easy. Every alibi is possible on its own.
export const ALIBIS = {
  vase_top: { key: 'vase_top', short: 'VASE ON TOP', text: 'The vase must be the highest thing on the tower.', rivals: ['tall', 'cone_flip', 'pin_up', 'chair_in'] },
  tall: { key: 'tall', short: 'SURVIVOR', text: 'The tower must stand at least 1.6 m at the end.', rivals: ['vase_top', 'cone_flip', 'duck_off'] },
  cone_flip: { key: 'cone_flip', short: 'CONE UPSIDE DOWN', text: 'The traffic cone must be in the tower, point down.', rivals: ['tall', 'vase_top', 'pizza_under'] },
  chair_in: { key: 'chair_in', short: 'USE THE CHAIR', text: 'The office chair must be part of the tower.', rivals: ['vase_top', 'no_cactus', 'pin_up'] },
  pizza_under: { key: 'pizza_under', short: 'PIZZA UNDERNEATH', text: 'The pizza box must be in the tower with something on top of it.', rivals: ['cone_flip', 'duck_off'] },
  duck_off: { key: 'duck_off', short: 'DUCK ON THE FLOOR', text: 'The rubber duck must NOT be part of the tower.', rivals: ['tall', 'pizza_under', 'pin_up'] },
  no_cactus: { key: 'no_cactus', short: 'NO CACTUS', text: 'The cactus must NOT be part of the tower.', rivals: ['chair_in', 'tall'] },
  pin_up: { key: 'pin_up', short: 'PIN STANDING', text: 'The bowling pin must be in the tower, standing upright.', rivals: ['vase_top', 'chair_in', 'duck_off'] },
};
export const ALIBI_KEYS = Object.keys(ALIBIS);

/**
 * Deal out one alibi per player. The first is random; each next one prefers a
 * rival of the alibis already in the team, so teammates pull against each other.
 */
export function assignAlibis(ids, rng) {
  const out = {};
  const used = [];
  for (const id of ids) {
    let pool;
    if (!used.length) pool = ALIBI_KEYS;
    else {
      const rivals = new Set(used.flatMap((k) => ALIBIS[k].rivals));
      pool = [...rivals].filter((k) => !used.includes(k));
      if (!pool.length) pool = ALIBI_KEYS.filter((k) => !used.includes(k));
    }
    const key = pool[Math.floor(rng.next() * pool.length) % pool.length];
    used.push(key);
    out[id] = key;
  }
  return out;
}

/** Wraps an angle to (-π, π]. */
export function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a <= -Math.PI) a += Math.PI * 2;
  return a;
}

/**
 * Judge one alibi against a tower summary:
 * { ids:Set of kinds in the tower, top: kind of the highest tower prop,
 *   height (px), angle: {kind: rad}, under: Set of kinds with a tower prop resting on them,
 *   broken: Set of kinds that broke }
 */
export function alibiHolds(key, tw) {
  const inT = (k) => tw.kinds.has(k) && !tw.broken.has(k);
  switch (key) {
    case 'vase_top':
      return inT('vase') && tw.top === 'vase';
    case 'tall':
      return tw.height >= STACK.tallGoal;
    case 'cone_flip':
      return inT('cone') && Math.abs(wrapAngle((tw.angle.cone ?? 0) - Math.PI)) < 0.9;
    case 'chair_in':
      return inT('chair');
    case 'pizza_under':
      return inT('pizza') && tw.under.has('pizza');
    case 'duck_off':
      return !tw.kinds.has('duck');
    case 'no_cactus':
      return !tw.kinds.has('cactus');
    case 'pin_up':
      return inT('pin') && Math.abs(wrapAngle(tw.angle.pin ?? Math.PI)) < 0.45;
    default:
      return false;
  }
}
