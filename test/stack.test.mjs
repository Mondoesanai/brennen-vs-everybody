// Stack Your Alibi: one shared tower per team, honest measuring after the
// hands come off, private alibis that are judged once, and a vase deal that
// only pays the person who actually broke it.
import test from 'node:test';
import assert from 'node:assert/strict';
import Matter from 'matter-js';
import { StackGame } from '../server/games/stack.js';
import { STACK, ALIBIS, ALIBI_KEYS, assignAlibis, propSize } from '../shared/stack.js';
import { makeRng } from '../shared/rng.js';
import { Ledger } from '../server/ledger.js';

function setup(groups = [['a', 'b']], { seed = 777, deal = null } = {}) {
  const ids = groups.flat();
  const sent = [];
  const room = {
    players: new Map(ids.map((id) => [id, { id, connected: true }])),
    sendTo(p, m) {
      sent.push({ to: p?.id, ...m });
    },
    broadcastEvent() {},
  };
  const g = new StackGame(room, { roster: ids, groups, seed, deal, starId: ids[0] });
  const clock = { now: 1000 };
  g.begin(clock.now);
  const run = (ms) => {
    const end = clock.now + ms;
    while (clock.now < end) {
      clock.now += 33;
      g.tick(clock.now);
    }
  };
  return { g, room, sent, t: g.teams[0], clock, run };
}

const item = (t, kind) => t.items.find((it) => it.def.kind === kind);

/** Carries a prop the way a player would: out sideways, over, down, let go. */
function carry(env, who, kind, tx, ty, { slow = 22 } = {}) {
  const { g, t, clock, run } = env;
  const it = item(t, kind);
  let { x, y } = it.body.position;
  g.input(who, { k: 'grab', id: it.i, x, y }, clock.now);
  assert.equal(it.holder, who, `${who} should hold the ${kind}`);
  const hy = Math.min(y - 16, ty - 40);
  for (const [px, py] of [[x, y - 16], [tx, y - 16], [tx, hy], [tx, ty]]) {
    const sx = x;
    const sy = y;
    for (let k = 1; k <= slow; k++) {
      x = sx + ((px - sx) * k) / slow;
      y = sy + ((py - sy) * k) / slow;
      g.input(who, { k: 'drag', x, y }, clock.now);
      run(33);
    }
  }
  run(600);
  g.input(who, { k: 'drop' }, clock.now);
  run(1500);
  return it;
}

/** A real three-prop tower: pizza box, office chair, the vase on its seat. */
function buildTower(env, who = 'a') {
  const top = () => STACK.plinth.top - env.t.height;
  carry(env, who, 'pizza', 200, STACK.plinth.top - 10);
  const chair = carry(env, who, 'chair', 200, top() - 46);
  // the seat is the chair's second collider part; aim the vase's foot just above it
  const seatTop = chair.body.parts[2].bounds.min.y;
  const v = item(env.t, 'vase');
  const foot = propSize(v.def).y1 - (v.body.position.y - (v.body.bounds.min.y - propSize(v.def).y0));
  carry(env, who, 'vase', chair.body.position.x + 16, seatTop - foot - 6);
}

test('every prop starts on a shelf, seeded identically for every team', () => {
  const a = setup([['a', 'b'], ['c', 'd']]);
  const b = setup([['a', 'b'], ['c', 'd']]);
  const [t0, t1] = a.g.teams;
  assert.equal(t0.items.length, 8);
  for (const it of t0.items) {
    const twin = t1.items[it.i].body.position;
    assert.ok(Math.abs(it.body.position.x - twin.x) < 0.01 && Math.abs(it.body.position.y - twin.y) < 0.01, `${it.def.kind} same in both teams`);
    assert.ok(Math.abs(it.body.position.x - b.t.items[it.i].body.position.x) < 0.01, `${it.def.kind} same across runs`);
    const bottom = it.body.bounds.max.y;
    const onShelf = STACK.shelves.some((s) => Math.abs(bottom - s.y) < 6 && it.body.position.x > s.x0 - 4 && it.body.position.x < s.x1 + 4);
    assert.ok(onShelf, `${it.def.kind} rests on a shelf (bottom ${bottom.toFixed(1)})`);
  }
  assert.equal(a.t.height, 0, 'no tower before anyone builds');
});

test('alibis are private: you only ever receive your own', () => {
  const { g } = setup([['a', 'b', 'c']]);
  const keys = ['a', 'b', 'c'].map((id) => g.alibi[id]);
  assert.equal(new Set(keys).size, 3, 'teammates get different alibis');
  for (const id of ['a', 'b', 'c']) {
    const init = g.initFor(id);
    assert.equal(init.alibi.key, g.alibi[id]);
    const snap = g.snapshotFor(id, 2000);
    assert.equal(snap.team.mine.key, g.alibi[id]);
    const wire = JSON.stringify(init) + JSON.stringify(snap);
    for (const other of ['a', 'b', 'c'].filter((x) => x !== id)) {
      assert.ok(!wire.includes(`"${g.alibi[other]}"`), `${id}'s messages must not carry ${other}'s alibi`);
      assert.ok(!wire.includes(ALIBIS[g.alibi[other]].short), `${id}'s messages must not carry ${other}'s alibi text`);
    }
  }
});

test('teammates are dealt alibis that pull against each other', () => {
  for (let s = 1; s <= 40; s++) {
    const out = assignAlibis(['a', 'b'], makeRng(s));
    assert.ok(ALIBIS[out.a].rivals.includes(out.b), `seed ${s}: ${out.a} vs ${out.b}`);
    const trio = assignAlibis(['a', 'b', 'c'], makeRng(s));
    assert.equal(new Set(Object.values(trio)).size, 3);
  }
});

test('a real tower is measured after the settle, and every alibi is judged against it', () => {
  const env = setup();
  const { g, t, run } = env;
  buildTower(env);
  assert.ok(t.height > 90, `tower stands ${t.height}px`);
  run(STACK.buildSecs * 1000); // to the buzzer and through the settle
  g.end(env.clock.now);
  const tw = t.final.tower;
  assert.deepEqual([...tw.kinds].sort(), ['chair', 'pizza', 'vase']);
  assert.equal(tw.top, 'vase');
  const expect = { vase_top: true, chair_in: true, pizza_under: true, duck_off: true, no_cactus: true, cone_flip: false, pin_up: false, tall: t.final.height >= STACK.tallGoal };
  for (const key of ALIBI_KEYS) {
    g.alibi.a = key;
    const row = g.alibiResults().find((r) => r.id === 'a');
    assert.equal(row.ok, expect[key], `${key} on a pizza/chair/vase tower`);
  }
  const res = g.results();
  assert.equal(res.entries[0].score, t.final.height);
  assert.equal(res.entries[0].tiebreak, -3, 'more props wins a height tie');
});

test('alibi bonuses: one per player who earned it, nothing for an absentee, paid once', () => {
  const env = setup([['a', 'b'], ['c', 'd']]);
  const { g } = env;
  buildTower(env);
  env.run(STACK.buildSecs * 1000);
  g.end(env.clock.now);
  g.alibi.a = 'vase_top';
  g.alibi.b = 'chair_in';
  g.alibi.c = 'duck_off'; // team two built nothing: no tower, no alibi
  g.present.delete('d');
  g.alibi.d = 'no_cactus';
  const res = g.results();
  const got = res.bonuses.map((b) => b.playerId).sort();
  assert.deepEqual(got, ['a', 'b']);
  for (const b of res.bonuses) assert.equal(b.amount, STACK.objectiveBonus);
  assert.ok(res.absent.includes('d'));
  // the room's key makes a replayed result harmless
  const ledger = new Ledger();
  for (let pass = 0; pass < 2; pass++) for (const b of res.bonuses) ledger.award({ key: `m:r3:bonus:${b.kind}:${b.playerId}`, playerId: b.playerId, amount: b.amount, kind: b.kind, label: b.label, round: 3 });
  assert.equal(ledger.entries.length, 2);
  // results are revealed to everyone only now
  assert.equal(res.highlights.alibis.length, 4);
});

test('the vase deal pays the person who broke it, and only them', () => {
  const deal = { recipientId: 'a', predicate: 'stack_vase', reward: 300 };
  // a drops it from high over the plinth
  const env = setup([['a', 'b']], { deal });
  const vase = item(env.t, 'vase');
  let { x, y } = vase.body.position;
  env.g.input('a', { k: 'grab', id: vase.i, x, y }, env.clock.now);
  for (const [px, py] of [[x, y - 16], [200, y - 16], [200, 60]]) {
    const sx = x;
    const sy = y;
    for (let k = 1; k <= 20; k++) {
      x = sx + ((px - sx) * k) / 20;
      y = sy + ((py - sy) * k) / 20;
      env.g.input('a', { k: 'drag', x, y }, env.clock.now);
      env.run(33);
    }
  }
  env.run(500);
  env.g.input('a', { k: 'drop' }, env.clock.now);
  env.run(2000);
  assert.ok(vase.broken, 'a long drop breaks it');
  assert.equal(env.t.vase.by, 'a');
  const met = env.g.dealMet(deal);
  assert.equal(met.met, true);
  assert.equal(met.detail.by, 'a');
  assert.ok(env.sent.some((m) => m.e === 'st_break'));

  // the partner breaks it: the recipient is not paid
  const env2 = setup([['a', 'b']], { deal });
  const v2 = item(env2.t, 'vase');
  let p = { ...v2.body.position };
  env2.g.input('b', { k: 'grab', id: v2.i, x: p.x, y: p.y }, env2.clock.now);
  for (const [px, py] of [[p.x, p.y - 16], [200, p.y - 16], [200, 60]]) {
    const sx = p.x;
    const sy = p.y;
    for (let k = 1; k <= 20; k++) {
      p = { x: sx + ((px - sx) * k) / 20, y: sy + ((py - sy) * k) / 20 };
      env2.g.input('b', { k: 'drag', ...p }, env2.clock.now);
      env2.run(33);
    }
  }
  env2.run(500);
  env2.g.input('b', { k: 'drop' }, env2.clock.now);
  env2.run(2000);
  assert.ok(v2.broken);
  assert.equal(env2.g.dealMet(deal).met, false, 'someone else broke it');

  // nobody touched it for ages: gravity is not on the payroll
  const env3 = setup([['a', 'b']], { deal });
  const v3 = item(env3.t, 'vase');
  v3.toucher = 'a';
  v3.touchAt = env3.clock.now - 5000;
  Matter.Body.setPosition(v3.body, { x: 200, y: STACK.ceil + 40 });
  env3.run(2500);
  assert.ok(v3.broken, 'a fall from the ceiling breaks it');
  assert.equal(env3.g.dealMet(deal).met, false, 'an old touch does not count');
});

test('the vase lands on a partner’s carried prop: the hands that dropped it still pay', () => {
  const deal = { recipientId: 'a', predicate: 'stack_vase', reward: 300 };
  const env = setup([['a', 'b']], { deal });
  const { g, t, clock, run } = env;
  // b holds the pizza box flat over the plinth, a little above it
  const pizza = item(t, 'pizza');
  let p = { ...pizza.body.position };
  g.input('b', { k: 'grab', id: pizza.i, x: p.x, y: p.y }, clock.now);
  for (const [px, py] of [[p.x, p.y - 16], [200, p.y - 16], [200, 520]]) {
    const sx = p.x;
    const sy = p.y;
    for (let k = 1; k <= 20; k++) {
      p = { x: sx + ((px - sx) * k) / 20, y: sy + ((py - sy) * k) / 20 };
      g.input('b', { k: 'drag', ...p }, clock.now);
      run(33);
    }
  }
  run(400);
  // a lifts the vase to the ceiling right above it and lets go
  const vase = item(t, 'vase');
  let q = { ...vase.body.position };
  g.input('a', { k: 'grab', id: vase.i, x: q.x, y: q.y }, clock.now);
  for (const [px, py] of [[q.x, q.y - 16], [q.x, STACK.ceil + 30], [200, STACK.ceil + 30]]) {
    const sx = q.x;
    const sy = q.y;
    for (let k = 1; k <= 20; k++) {
      q = { x: sx + ((px - sx) * k) / 20, y: sy + ((py - sy) * k) / 20 };
      g.input('a', { k: 'drag', ...q }, clock.now);
      run(33);
    }
  }
  run(400);
  g.input('a', { k: 'drop' }, clock.now);
  for (let k = 0; k < 60 && !vase.broken; k++) run(33);
  assert.ok(vase.broken, 'it shatters on the held pizza box');
  assert.equal(pizza.holder, 'b', 'b was still holding the box when it hit');
  assert.equal(t.vase.by, 'a', 'b stood still; a dropped it');
  assert.equal(g.dealMet(deal).met, true);
});

test('a careful placement does not break the vase', () => {
  const env = setup();
  buildTower(env);
  const vase = item(env.t, 'vase');
  assert.equal(vase.broken, false);
  assert.equal(env.t.vase, null);
});

test('one pair of hands per prop; the server lets go when you disconnect', () => {
  const { g, t, sent, room, clock, run } = setup();
  const pizza = item(t, 'pizza');
  const { x, y } = pizza.body.position;
  g.input('a', { k: 'grab', id: pizza.i, x, y }, clock.now);
  g.input('b', { k: 'grab', id: pizza.i, x, y }, clock.now);
  assert.equal(pizza.holder, 'a');
  assert.ok(sent.some((m) => m.to === 'b' && m.e === 'st_taken'));
  // a grab far from the prop is refused
  const duck = item(t, 'duck');
  g.input('b', { k: 'grab', id: duck.i, x: 200, y: 620 }, clock.now);
  assert.equal(duck.holder, null);
  room.players.get('a').connected = false;
  run(100);
  assert.equal(pizza.holder, null, 'released by the server');
  assert.equal(Object.keys(t.holds).length, 0);
});

test('a held prop is not part of the tower, and the buzzer takes every hand off', () => {
  const env = setup();
  const { g, t, clock, run } = env;
  carry(env, 'a', 'pizza', 200, STACK.plinth.top - 10);
  const h0 = t.height;
  const chair = item(t, 'chair');
  const { x, y } = chair.body.position;
  g.input('b', { k: 'grab', id: chair.i, x, y }, clock.now);
  for (let k = 1; k <= 20; k++) {
    g.input('b', { k: 'drag', x: x + ((200 - x) * k) / 20, y: y - 16 + ((STACK.plinth.top - 130 - y) * k) / 20 }, clock.now);
    run(33);
  }
  run(400);
  assert.equal(chair.holder, 'b');
  assert.equal(t.height, h0, 'held in the air: not counted');
  run(STACK.buildSecs * 1000 - (clock.now - 1000) + 50);
  assert.equal(g.step, 'settle');
  assert.equal(chair.holder, null, 'buzzer released it');
  g.input('b', { k: 'grab', id: chair.i, x: chair.body.position.x, y: chair.body.position.y }, clock.now);
  assert.equal(chair.holder, null, 'no grabbing during the settle');
});

test('trios: three alibis, three pairs of hands on one pile', () => {
  const env = setup([['a', 'b', 'c']]);
  const { g, t, clock } = env;
  assert.equal(t.trio, true);
  const picks = ['pizza', 'duck', 'cone'].map((k) => item(t, k));
  ['a', 'b', 'c'].forEach((id, k) => g.input(id, { k: 'grab', id: picks[k].i, x: picks[k].body.position.x, y: picks[k].body.position.y }, clock.now));
  assert.deepEqual(picks.map((p) => p.holder), ['a', 'b', 'c']);
  const init = g.initFor('c');
  assert.deepEqual(init.team, ['a', 'b', 'c']);
  assert.equal(init.items.length, 8);
  // every prop's collider outline matches what the client is told to draw
  for (const d of init.items) assert.ok(propSize(d).w > 10 && Number.isFinite(d.com.x));
});
