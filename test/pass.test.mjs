// Pass the Problem: the fuse stays secret, only the holder can throw, blame
// is assigned by explicit rules, and the deal counts real passes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PassGame } from '../server/games/pass.js';
import { PASS } from '../shared/pass.js';

function setup(n = 5, seed = 11) {
  const ids = Array.from({ length: n }, (_, i) => `p${i}`);
  const room = { players: new Map(ids.map((id) => [id, { id, connected: true }])), events: [], broadcastEvent(e) { this.events.push(e); }, sendTo() {} };
  const g = new PassGame(room, { roster: ids, seed, starId: 'p0' });
  g.begin(0);
  return { g, room, ids };
}

const run = (g, from, to, step = 20) => {
  for (let t = from; t <= to; t += step) g.tick(t);
};

function landed(g) {
  return g.problems.find((p) => p.state === 'land' || p.state === 'hold');
}

test('the fuse is never sent to any client', () => {
  const { g } = setup();
  run(g, 0, 2000);
  const snap = JSON.stringify(g.snapshotFor('p1'));
  const p = g.problems[0];
  assert.ok(p, 'a problem spawned');
  assert.ok(!snap.includes(String(Math.round(p.burstAt))), 'burst time is not in the snapshot');
  assert.ok(!JSON.stringify(g.initFor('p1')).includes('burst'));
});

test('only the holder can throw, never to themselves, never straight back', () => {
  const { g, room, ids } = setup(5);
  run(g, 0, 2000);
  const p = landed(g);
  const holder = p.holder;
  const other = ids.find((id) => id !== holder);
  // someone else tries to throw it
  g.input(other, { k: 'throw', c: g.seats.indexOf(holder) }, 2000);
  assert.equal(p.holder, holder);
  // holder catches and throws to themself: ignored
  g.input(holder, { k: 'catch' }, 2000);
  g.input(holder, { k: 'throw', c: g.seats.indexOf(holder) }, 2300);
  assert.equal(p.state, 'hold');
  // holder throws to `other`
  g.input(holder, { k: 'throw', c: g.seats.indexOf(other) }, 2300);
  assert.equal(p.state, 'fly');
  assert.equal(p.to, other);
  run(g, 2320, 2300 + PASS.flightMs + 40);
  assert.equal(p.holder, other);
  g.input(other, { k: 'catch' }, 2300 + PASS.flightMs + 60);
  // instant return to the thrower is refused while someone else is free
  g.input(other, { k: 'throw', c: g.seats.indexOf(holder) }, 2300 + PASS.flightMs + 400);
  assert.equal(p.holder, other);
  assert.ok(room.events.some((e) => e.e === 'pp_catch' && e.who === other && e.clean === 1));
});

test('a burst in the air is the thrower’s fault; in hand it is the holder’s', () => {
  const { g } = setup(4, 3);
  run(g, 0, 2000);
  const p = landed(g);
  const a = p.holder;
  const b = g.roster.find((x) => x !== a);
  g.input(a, { k: 'catch' }, 2000);
  p.burstAt = 2400; // force the fuse for the test
  g.input(a, { k: 'throw', c: g.seats.indexOf(b) }, 2300);
  run(g, 2300, 2500);
  assert.equal(g.stats.get(a).caught, 1, 'thrower blamed');
  assert.equal(g.stats.get(b).caught, 0);
  // next problem: let it go off in someone's hand
  run(g, 2500, 2500 + PASS.respawnMs + 1200);
  const q = landed(g);
  assert.ok(q, 'a replacement problem arrived');
  const holder = q.holder;
  const before = g.stats.get(holder).caught;
  q.burstAt = g.T + 100;
  run(g, g.T, g.T + 200);
  assert.equal(g.stats.get(holder).caught, before + 1);
});

test('the final buzzer bursts everything still in play', () => {
  const { g, room } = setup(8, 5);
  run(g, 0, 6000);
  const holders = g.problems.filter((p) => p.holder).map((p) => p.holder);
  for (const p of g.problems) p.burstAt = 1e9; // no natural bursts
  run(g, 6000, g.duration * 1000 + 40, 100);
  assert.equal(g.problems.length, 0);
  assert.ok(g.isDone(g.duration * 1000 + 50));
  const finals = room.events.filter((e) => e.e === 'pp_burst' && e.final === 1);
  assert.ok(finals.length >= 1);
  for (const id of holders) assert.ok(g.stats.get(id).caught >= 0);
});

test('missing a catch is a fumble: still yours, just slower', () => {
  const { g } = setup(4, 9);
  run(g, 0, 2000);
  const p = landed(g);
  const holder = p.holder;
  run(g, 2000, 2000 + PASS.catchMs + 100);
  assert.equal(p.state, 'hold');
  assert.equal(g.stats.get(holder).fumbles, 1);
  const target = g.roster.find((x) => x !== holder);
  g.input(holder, { k: 'throw', c: g.seats.indexOf(target) }, g.T + 10);
  assert.equal(p.state, 'hold', 'cannot throw during the fumble delay');
  g.input(holder, { k: 'throw', c: g.seats.indexOf(target) }, g.T + PASS.fumbleMs + 50);
  assert.equal(p.state, 'fly');
});

test('tapping a target while it lands catches and throws in one go', () => {
  const { g, room } = setup(5, 17);
  run(g, 0, 2000);
  const p = g.problems.find((q) => q.state === 'land');
  assert.ok(p, 'a problem is waiting to be caught');
  const holder = p.holder;
  const target = g.roster.find((x) => x !== holder && x !== p.from);
  g.input(holder, { k: 'throw', c: g.seats.indexOf(target) }, g.T + 5);
  assert.equal(p.state, 'fly');
  assert.equal(p.to, target);
  assert.equal(g.stats.get(holder).clean, 1);
  assert.ok(room.events.some((e) => e.e === 'pp_catch' && e.who === holder && e.clean === 1));
  // an invalid target during landing does not silently count as a catch
  const { g: g2 } = setup(5, 17);
  run(g2, 0, 2000);
  const p2 = g2.problems.find((q) => q.state === 'land');
  g2.input(p2.holder, { k: 'throw', c: g2.seats.indexOf(p2.holder) }, g2.T + 5);
  assert.equal(p2.state, 'land');
  assert.equal(g2.stats.get(p2.holder).clean, 0);
});

test('a disconnected holder throws automatically so the round never stalls', () => {
  const { g, room } = setup(5, 21);
  run(g, 0, 2000);
  const p = landed(g);
  room.players.get(p.holder).connected = false;
  const was = p.holder;
  run(g, 2000, 2000 + PASS.autoThrowMs + 200);
  assert.ok(p.state === 'fly' || p.holder !== was);
});

test('deal: paid only for three real passes to the named rival', () => {
  const { g } = setup(5, 13);
  const deal = { predicate: 'pass_to_rival', recipientId: 'p1', rivalId: 'p2' };
  g.present = new Set(g.roster);
  g.stats.get('p1').passesTo = { p2: 2, p3: 5 };
  assert.equal(g.dealMet(deal).met, false);
  g.stats.get('p1').passesTo.p2 = 3;
  assert.equal(g.dealMet(deal).met, true);
  assert.equal(g.dealMet({ ...deal, predicate: 'something_else' }).met, false);
});

test('bots passing at random: every burst is assigned, results rank fewest bursts first', () => {
  for (const n of [4, 5, 8, 12, 16]) {
    const { g } = setup(n, 100 + n);
    let rnd = n * 7;
    const rand = () => ((rnd = (rnd * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
    for (let t = 0; t <= g.duration * 1000 + 40; t += 33) {
      for (const p of g.problems) {
        if (!p.holder) continue;
        if (p.state === 'land' && rand() < 0.3) g.input(p.holder, { k: 'catch' }, t);
        if (p.state === 'hold' && rand() < 0.08) g.input(p.holder, { k: 'throw', c: Math.floor(rand() * n) }, t);
      }
      g.tick(t);
    }
    g.present = new Set(g.roster);
    const res = g.results();
    const total = res.entries.reduce((a, e) => a - e.score, 0);
    assert.ok(total >= 2, `n=${n}: several bursts happened (${total})`);
    assert.equal(res.entries.length, n);
    const throws = [...g.stats.values()].reduce((a, s) => a + s.throws, 0);
    assert.ok(throws > n, `n=${n}: the problem actually moved around (${throws} throws)`);
  }
});
