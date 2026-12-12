// Elevator Pitch: one shared platform per team, single-owner grabs, a golden
// suitcase that pays its corner's owner once, and a shove deal that only
// counts luggage the recipient let go of right before it went over.
import test from 'node:test';
import assert from 'node:assert/strict';
import Matter from 'matter-js';
import { ElevatorGame } from '../server/games/elevator.js';
import { ELEV, dropSchedule, zonesFor, zoneAt, toDeck, fromDeck } from '../shared/elevator.js';
import { makeRng } from '../shared/rng.js';
import { Ledger } from '../server/ledger.js';

const { Body } = Matter;

function make(ids = ['a', 'b'], deal = null, seed = 7) {
  const players = new Map(ids.map((id) => [id, { id, connected: true }]));
  const sent = [];
  const room = { players, sent, sendTo(p, m) { sent.push([p?.id, m]); } };
  const g = new ElevatorGame(room, { roster: ids, groups: [ids], seed, deal, starId: 'a', fast: false });
  const t = g.teams[0];
  // Tests place luggage by hand: hold the hatch shut.
  for (const it of t.items) it.def.at = 1e9;
  g.begin(0);
  return { g, room, t, now: 0 };
}

function run(ctx, ms) {
  const end = ctx.now + ms;
  while (ctx.now < end) ctx.g.tick((ctx.now += 33));
  return ctx.now;
}

/** Drop the item with this kind in at a deck position (deck-frame x, resting on the deck). */
function put(ctx, kind, lx) {
  const it = ctx.t.items.find((x) => x.def.kind === kind && !x.spawned);
  assert.ok(it, `schedule has a ${kind}`);
  it.def.at = ctx.now;
  ctx.g.tick((ctx.now += 33));
  const hh = it.def.shape === 'circle' ? it.def.r * 2 : it.def.h;
  const p = fromDeck(lx, hh / 2 + 1, ctx.t.deck.angle);
  Body.setPosition(it.body, p);
  Body.setAngle(it.body, ctx.t.deck.angle);
  Body.setVelocity(it.body, { x: 0, y: 0 });
  return it;
}

/** Grab an item and move the hand along a straight line, a frame at a time. */
function carry(ctx, id, it, to, frames = 30) {
  const b = it.body;
  ctx.g.input(id, { k: 'grab', id: it.i, x: b.position.x, y: b.position.y }, ctx.now);
  const from = { ...b.position };
  for (let k = 1; k <= frames; k++) {
    const f = k / frames;
    ctx.g.input(id, { k: 'drag', x: from.x + (to.x - from.x) * f, y: from.y + (to.y - from.y) * f }, ctx.now);
    ctx.g.tick((ctx.now += 33));
  }
}

test('drop schedules are seeded, identical across teams and carry one golden suitcase', () => {
  const a = dropSchedule(makeRng(5), 60, false);
  assert.deepEqual(a, dropSchedule(makeRng(5), 60, false));
  assert.equal(a.filter((d) => d.golden).length, 1);
  const golden = a.find((d) => d.golden);
  assert.ok(Math.abs(golden.at - 24000) < 4500, `golden drops near 40% (${golden.at} ms)`);
  // every team of the same size gets the same luggage
  const ids = ['a', 'b', 'c', 'd'];
  const room = { players: new Map(ids.map((id) => [id, { id, connected: true }])), sendTo() {} };
  const g = new ElevatorGame(room, { roster: ids, groups: [['a', 'b'], ['c', 'd']], seed: 3, starId: 'a' });
  assert.deepEqual(g.teams[0].items.map((it) => it.def), g.teams[1].items.map((it) => it.def));
});

test('trio normalization: same luggage, equal-leverage corners, kept luggage scored as a fraction', () => {
  // trios get the trio knob's rhythm (today: the same luggage as a pair, see shared/elevator.js)
  for (let s = 1; s <= 30; s++) {
    const pair = dropSchedule(makeRng(s), 60, false);
    const trio = dropSchedule(makeRng(s), 60, true);
    assert.equal(trio.filter((d) => d.golden).length, 1);
    if (ELEV.dropEveryTrio === ELEV.dropEvery) assert.deepEqual(trio, pair, `seed ${s}: identical luggage`);
    else assert.ok(Math.sign(pair.length - trio.length) === Math.sign(ELEV.dropEveryTrio - ELEV.dropEvery) || trio.length === pair.length);
  }
  const z = zonesFor(3);
  assert.deepEqual(z.map((q) => q.owner).sort(), [0, 1, 2, 2]);
  // every corner sits the same distance from the piston
  for (const q of z) assert.equal(Math.min(Math.abs(q.x0), Math.abs(q.x1)), ELEV.zoneIn);
  // low corners on the deck, the third player's corners above them
  const owner = (x, hh) => z[zoneAt(z, x, hh)]?.owner;
  assert.equal(owner(-120, 19), 0);
  assert.equal(owner(120, 19), 1);
  assert.equal(owner(-120, 60), 2);
  assert.equal(owner(120, 60), 2);
  assert.equal(zoneAt(z, 0, 19), -1);
  // same floors and same share kept = same score, whatever the team size
  const p = make(['a', 'b']);
  const q = make(['a', 'b', 'c']);
  p.t.floors = q.t.floors = 10;
  assert.equal(p.g.score(p.t), q.g.score(q.t));
});

test('the deck frame round-trips', () => {
  for (const a of [0, 0.2, -0.35]) {
    const w = fromDeck(-90, 25, a);
    const d = toDeck(w.x, w.y, a);
    assert.ok(Math.abs(d.x + 90) < 1e-6 && Math.abs(d.h - 25) < 1e-6);
  }
});

test('off-centre weight tips the deck; past the red line the car stalls instead of rising', () => {
  const ctx = make();
  run(ctx, 1000);
  assert.ok(ctx.t.floors > 0.3, 'an empty, level car rises');
  put(ctx, 'trunk', 100);
  run(ctx, 1500);
  assert.ok(ctx.t.deck.angle > ELEV.redLine, `tipped right (${ctx.t.deck.angle.toFixed(3)} rad)`);
  const f = ctx.t.floors;
  run(ctx, 1500);
  assert.ok(ctx.t.stalled);
  assert.ok(Math.abs(ctx.t.floors - f) < 1e-9, 'no climbing while stalled');
  assert.ok(ctx.t.stalls >= 1);
});

test('the end rails stop a sliding bag; only lifting it over sends it down', () => {
  const ctx = make();
  // a carry-on resting near the right end, with the deck held at the hard stop
  const it = put(ctx, 'carryon', 110);
  for (let k = 0; k < 90; k++) {
    Body.setAngle(ctx.t.deck, ELEV.maxTilt);
    Body.setAngularVelocity(ctx.t.deck, 0);
    ctx.g.tick((ctx.now += 33));
  }
  assert.equal(it.lost, false, 'the rail caught it');
  const d = toDeck(it.body.position.x, it.body.position.y, ctx.t.deck.angle);
  assert.ok(d.x < ELEV.half, `still on the deck (x ${d.x.toFixed(0)})`);
  // lifted over the rail and let go, it falls
  carry(ctx, 'a', it, fromDeck(ELEV.half + 40, 50, ctx.t.deck.angle), 20);
  ctx.g.input('a', { k: 'drop' }, ctx.now);
  run(ctx, 2500);
  assert.equal(it.lost, true);
});

test('the golden suitcase floats down under a parachute until it touches something', () => {
  const ctx = make();
  const gold = ctx.t.items.find((x) => x.def.golden);
  const bag = ctx.t.items.find((x) => x.def.kind === 'carryon');
  gold.def.at = ctx.now;
  bag.def.at = ctx.now;
  bag.def.x = 60; // clear of the gold, both from the same hatch height
  gold.def.x = 300;
  ctx.g.tick((ctx.now += 33));
  assert.equal(gold.chute, true);
  run(ctx, 600);
  assert.ok(gold.body.position.y < bag.body.position.y - 60, `the gold lags behind (${gold.body.position.y.toFixed(0)} vs ${bag.body.position.y.toFixed(0)})`);
  // the snapshot tells clients to draw the parachute
  const row = ctx.g.snapshotFor('a', ctx.now).team.it.find((r) => r[0] === gold.i);
  assert.equal(row[5] & 4, 4);
  run(ctx, 5000);
  assert.equal(gold.chute, false, 'chute packed away once it landed');
  assert.ok(gold.body.frictionAir < 0.02);
});

test('one owner per item; the second hand is refused; a dropped connection lets go', () => {
  const ctx = make();
  const it = put(ctx, 'carryon', 0);
  run(ctx, 300);
  const b = it.body;
  ctx.g.input('a', { k: 'grab', id: it.i, x: b.position.x, y: b.position.y }, ctx.now);
  assert.equal(it.holder, 'a');
  ctx.g.input('b', { k: 'grab', id: it.i, x: b.position.x, y: b.position.y }, ctx.now);
  assert.equal(it.holder, 'a', 'still a’s');
  assert.ok(ctx.room.sent.some(([to, m]) => to === 'b' && m.e === 'el_taken'));
  // a grab far from the item does nothing
  const other = put(ctx, 'duffel', -80);
  ctx.g.input('b', { k: 'grab', id: other.i, x: 20, y: 20 }, ctx.now);
  assert.equal(other.holder, null);
  ctx.room.players.get('a').connected = false;
  ctx.g.tick((ctx.now += 33));
  assert.equal(it.holder, null);
  assert.equal(it.lastHolder, 'a');
});

test('arms get tired: a hold ends after the limit, so nobody hovers a bag off the deck all round', () => {
  const ctx = make();
  const it = put(ctx, 'trunk', -40);
  const other = put(ctx, 'carryon', 60);
  run(ctx, 300);
  ctx.g.input('a', { k: 'grab', id: it.i, x: it.body.position.x, y: it.body.position.y }, ctx.now);
  run(ctx, 2000);
  ctx.g.input('b', { k: 'grab', id: other.i, x: other.body.position.x, y: other.body.position.y }, ctx.now);
  run(ctx, ELEV.holdMaxMs - 2000 - 300);
  assert.equal(it.holder, 'a', 'still held just under the limit');
  run(ctx, 600);
  assert.equal(it.holder, null, 'released at the limit');
  assert.equal(it.lastHolder, 'a');
  assert.ok(ctx.room.sent.some(([to, m]) => to === 'a' && m.e === 'el_tired'));
  assert.equal(other.holder, 'b', 'the limit is per hold: b grabbed later and still has it');
  // grabbing again starts a fresh hold
  ctx.g.input('a', { k: 'grab', id: it.i, x: it.body.position.x, y: it.body.position.y }, ctx.now);
  assert.equal(it.holder, 'a');
});

test('luggage that falls down the shaft is gone and costs a floor', () => {
  const ctx = make();
  run(ctx, 6000);
  const before = ctx.t.floors;
  const it = put(ctx, 'carryon', 0);
  run(ctx, 200);
  carry(ctx, 'a', it, { x: 372, y: 400 });
  ctx.g.input('a', { k: 'drop' }, ctx.now);
  run(ctx, 2500);
  assert.ok(it.lost);
  assert.equal(ctx.t.lost, 1);
  assert.ok(ctx.t.floors < before + 2.5 * ELEV.riseRate + 0.5 - ELEV.lostFloors + 0.01, 'lost a floor');
});

test('deal: a bag the recipient lets go of over the edge pays', () => {
  const deal = { recipientId: 'b', predicate: 'elevator_shove' };
  const ctx = make(['a', 'b'], deal);
  const it = put(ctx, 'duffel', 20);
  run(ctx, 300);
  carry(ctx, 'b', it, { x: 380, y: 380 });
  ctx.g.input('b', { k: 'drop' }, ctx.now);
  run(ctx, 2500);
  assert.ok(it.lost);
  const met = ctx.g.dealMet(deal);
  assert.equal(met.met, true);
  assert.equal(met.detail.shoves, 1);
  assert.equal(met.detail.item, 'Duffel bag');
});

test('deal: slides, the partner’s shoves and the golden suitcase do not pay', () => {
  const deal = { recipientId: 'b', predicate: 'elevator_shove' };
  // 1. the partner shoves one: not the recipient's
  const ctx = make(['a', 'b'], deal);
  const it = put(ctx, 'duffel', 20);
  run(ctx, 300);
  carry(ctx, 'a', it, { x: 380, y: 380 });
  ctx.g.input('a', { k: 'drop' }, ctx.now);
  run(ctx, 2500);
  assert.ok(it.lost);
  assert.equal(ctx.g.dealMet(deal).met, false);
  // 2. the recipient places a bag, it slides off long after: gravity, not a shove
  const c2 = make(['a', 'b'], deal);
  const bag = put(c2, 'carryon', 0);
  run(c2, 300);
  carry(c2, 'b', bag, fromDeck(120, 30, c2.t.deck.angle), 20);
  c2.g.input('b', { k: 'drop' }, c2.now);
  run(c2, 1500);
  put(c2, 'trunk', 130);
  put(c2, 'passenger', 100);
  run(c2, 8000);
  assert.ok(c2.t.lost >= 1, `the overloaded end shed luggage (${c2.t.lost} lost)`);
  assert.equal(c2.t.shoves.length, 0, 'nothing counted as shoved');
  assert.equal(c2.g.dealMet(deal).met, false);
  // 3. the golden suitcase over the side is never a paid shove
  const c3 = make(['a', 'b'], deal);
  const gold = put(c3, 'golden', 0);
  run(c3, 300);
  carry(c3, 'b', gold, { x: 385, y: 380 }, 40);
  c3.g.input('b', { k: 'drop' }, c3.now);
  run(c3, 3000);
  assert.ok(gold.lost);
  assert.equal(c3.g.dealMet(deal).met, false);
});

test('golden suitcase: pays the corner owner once, only if it settled there before the bell', () => {
  const ctx = make();
  run(ctx, 300);
  const gold = put(ctx, 'golden', -118); // a's corner (left end)
  put(ctx, 'trunk', 128); // counterweight so it stays put
  put(ctx, 'carryon', 95);
  run(ctx, 2500);
  assert.equal(ctx.g.goldenOwner(ctx.t), 'a', `settled in a's corner (zone ${ctx.t.golden.zone})`);
  ctx.g.end(ctx.now);
  const r1 = ctx.g.results();
  const r2 = ctx.g.results();
  assert.deepEqual(r1.bonuses, [{ playerId: 'a', amount: ELEV.goldenBonus, kind: 'golden', label: 'Golden suitcase' }]);
  assert.deepEqual(r1, r2, 'results are a pure read');
  // the room keys the bonus, so a second results pass cannot pay twice
  const L = new Ledger();
  for (const r of [r1, r2]) for (const bo of r.bonuses) L.award({ key: `m:r3:bonus:${bo.kind}:${bo.playerId}`, playerId: bo.playerId, amount: bo.amount, kind: bo.kind, round: 3 });
  assert.equal(L.total('a'), ELEV.goldenBonus);
  assert.equal(L.total('b'), 0);
  void gold;
});

test('golden suitcase: still in somebody’s hand at the bell pays nobody', () => {
  const ctx = make();
  const gold = put(ctx, 'golden', 118);
  put(ctx, 'trunk', -128);
  run(ctx, 2500);
  assert.equal(ctx.g.goldenOwner(ctx.t), 'b');
  // a grabs it out of b's corner and is holding it when time runs out
  ctx.g.input('a', { k: 'grab', id: gold.i, x: gold.body.position.x, y: gold.body.position.y }, ctx.now);
  run(ctx, 200);
  ctx.g.end(ctx.now);
  assert.equal(ctx.g.results().bonuses.length, 0);
});

test('results rank teams by floors and keep the label honest', () => {
  const ids = ['a', 'b', 'c', 'd'];
  const room = { players: new Map(ids.map((id) => [id, { id, connected: true }])), sendTo() {} };
  const g = new ElevatorGame(room, { roster: ids, groups: [['a', 'b'], ['c', 'd']], seed: 3, starId: 'a' });
  g.begin(0);
  for (const id of ids) g.present.add(id);
  g.teams[0].floors = 12.6;
  g.teams[1].floors = 8.2;
  const r = g.results();
  assert.equal(r.kind, 'team');
  assert.ok(r.entries[0].score > r.entries[1].score);
  assert.match(r.entries[0].meta.label, /^12 floors/);
  assert.deepEqual(r.highlights.highest, { ids: ['a', 'b'], floors: 12 });
});
