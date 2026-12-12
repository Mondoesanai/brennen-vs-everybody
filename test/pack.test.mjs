// Pack for Disaster: shared physics rules, checked without a browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PackGame } from '../server/games/pack.js';
import { PACK, inBag, tiltAngleFromMotion } from '../shared/pack.js';

function room(ids) {
  const players = new Map(ids.map((id) => [id, { id, connected: true }]));
  const sent = [];
  return { players, sent, sendTo(p, m) { sent.push([p?.id, m]); } };
}

function make(ids = ['a', 'b'], deal = null, seed = 4242) {
  const r = room(ids);
  const g = new PackGame(r, { roster: ids, groups: [ids], seed, deal, starId: 'a', fast: false });
  g.begin(1000);
  return { g, r, t: g.teams[0] };
}

function run(g, from, ms) {
  let now = from;
  for (; now < from + ms; now += 33) g.tick(now);
  return now;
}

/**
 * Carry an item the way a player would: grab it, drag it over to the lane on
 * the right, up past the suitcase, across above the rim, then down to the spot.
 */
function carry(g, id, item, to, from, direct = false) {
  const b = item.body;
  g.input(id, { k: 'grab', id: item.i, x: b.position.x, y: b.position.y }, from);
  let now = from;
  const start = { ...b.position };
  const lane = PACK.bag.x1 + 110;
  const pts = direct ? [start, to] : [start, { x: lane, y: Math.max(start.y - 40, 420) }, { x: lane, y: 80 }, { x: to.x, y: 80 }, to];
  for (let s = 1; s < pts.length; s++) {
    const a = pts[s - 1];
    const c = pts[s];
    for (let k = 1; k <= 24; k++) {
      const f = k / 24;
      g.input(id, { k: 'drag', x: a.x + (c.x - a.x) * f, y: a.y + (c.y - a.y) * f }, now);
      g.tick((now += 33));
    }
  }
  for (let k = 0; k < 20; k++) g.tick((now += 33));
  g.input(id, { k: 'drop' }, now);
  return now;
}

test('the settled pile starts outside the suitcase and nothing is lost', () => {
  for (const seed of [1, 2, 3, 99, 31337]) {
    const { t } = make(['a', 'b'], null, seed);
    for (const it of t.items) {
      assert.equal(it.lost, false);
      assert.equal(inBag(it.body.position.x, it.body.position.y), false, `${it.def.kind} spawned in the bag (seed ${seed})`);
      assert.ok(it.body.position.y > PACK.bag.y1, `${it.def.kind} is above the shelf`);
    }
  }
});

test('one owner per object: a second grab is refused', () => {
  const { g, t } = make();
  const it = t.items.find((x) => x.def.kind === 'cooler');
  const p = it.body.position;
  g.input('a', { k: 'grab', id: it.i, x: p.x, y: p.y }, 1100);
  g.input('b', { k: 'grab', id: it.i, x: p.x, y: p.y }, 1110);
  assert.equal(it.holder, 'a');
  assert.ok(!t.holds.b);
});

test('a grab far from the object is ignored', () => {
  const { g, t } = make();
  const it = t.items[0];
  g.input('a', { k: 'grab', id: it.i, x: 5, y: 5 }, 1100);
  assert.equal(it.holder, null);
});

test('placing water in the bag packs it only after it settles', () => {
  const { g, t } = make();
  const it = t.items.find((x) => x.def.kind === 'water');
  const target = { x: (PACK.bag.x0 + PACK.bag.x1) / 2, y: PACK.bag.y1 - 50 };
  let now = carry(g, 'a', it, target, 1100);
  assert.equal(it.packed, false, 'not packed the instant it is dropped');
  now = run(g, now, 2000);
  assert.equal(it.packed, true);
  assert.equal(g.score(t), it.def.value);
  // upside down: the open bag empties toward the ceiling
  g.input(t.captain, { k: 'tilt', a: Math.PI }, now);
  now = run(g, now, 3000);
  assert.equal(it.packed, false);
});

test('only the captain steers gravity, at a bounded rate', () => {
  const { g, t } = make();
  const other = t.ids.find((id) => id !== t.captain);
  g.tick(1033);
  g.input(other, { k: 'tilt', a: 1.2 }, 1040);
  assert.equal(t.target, 0);
  g.input(t.captain, { k: 'tilt', a: Math.PI }, 1050);
  g.tick(1100);
  assert.ok(Math.abs(t.angle) <= PACK.tiltRate * 0.1 + 1e-9, 'gravity cannot snap instantly');
});

test('captaincy rotates on a fixed interval', () => {
  const { g, t } = make();
  g.tick(1033);
  const first = t.captain;
  run(g, 1033, PACK.captainMs + 200);
  assert.notEqual(t.captain, first);
});

test('a sideways tilt can send things down a chute, and losing them costs points', () => {
  const { g, t } = make();
  // lift the fog machine to the chute mouth, then tip gravity toward it
  const it = t.items.find((x) => x.def.kind === 'fog');
  let now = carry(g, 'a', it, { x: 40, y: (PACK.chute.y0 + PACK.chute.y1) / 2 }, 1100, true);
  g.tick(now);
  g.input(t.captain, { k: 'tilt', a: -Math.PI / 2 }, now);
  now = run(g, now, 4000);
  assert.equal(it.lost, true);
  assert.ok(g.score(t) <= -PACK.lostPenalty + 0);
});

test('a dropped player lets go of what they held', () => {
  const { g, r, t } = make();
  const it = t.items.find((x) => x.def.kind === 'tent');
  const p = it.body.position;
  g.input('b', { k: 'grab', id: it.i, x: p.x, y: p.y }, 1100);
  assert.equal(it.holder, 'b');
  r.players.get('b').connected = false;
  g.tick(1133);
  assert.equal(it.holder, null);
});

test('portrait deal pays only when the recipient packed it and it stayed', () => {
  const deal = { recipientId: 'b', predicate: 'pack_portrait' };
  const { g, t } = make(['a', 'b'], deal);
  const pt = t.items.find((x) => x.def.portrait);
  assert.equal(g.dealMet(deal).met, false);
  const mid = { x: (PACK.bag.x0 + PACK.bag.x1) / 2, y: PACK.bag.y1 - 56 };
  let now = carry(g, 'b', pt, mid, 1100);
  now = run(g, now, 2500);
  assert.equal(pt.packed, true, 'portrait settles in the bag');
  assert.equal(g.dealMet(deal).met, true);
  // the partner re-packs it: no longer the recipient's work
  now = carry(g, 'a', pt, mid, now, true);
  run(g, now, 2500);
  assert.equal(g.dealMet(deal).met, false);
});

test('motion readings map to screen gravity', () => {
  const near = (a, b) => Math.abs(a - b) < 1e-6;
  assert.ok(near(tiltAngleFromMotion(0, 9.8), 0), 'upright: straight down');
  assert.ok(near(Math.abs(tiltAngleFromMotion(0, -9.8)), Math.PI), 'upside down: up the screen');
  assert.ok(near(tiltAngleFromMotion(-9.8, 0), Math.PI / 2), 'right edge down: gravity to the right');
  assert.equal(tiltAngleFromMotion(0.3, 0.2), null, 'flat on a table: no direction');
  assert.ok(near(tiltAngleFromMotion(9.8, 0, 90), 0), 'turned to landscape with the page rotated: still down the page');
});
