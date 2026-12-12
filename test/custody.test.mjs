// Button Custody: one shared gate height per lane, grip that runs out, a
// clear difference between "blocked" and "flattened", and a deal that pays
// only for a deliberate release.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CustodyGame } from '../server/games/custody.js';
import { CUSTODY, makeCourse } from '../shared/custody.js';

function setup(groups = [['a', 'b']], seed = 5) {
  const ids = groups.flat();
  const room = { players: new Map(ids.map((id) => [id, { id, connected: true }])), events: [], broadcastEvent(e) { this.events.push(e); }, sendTo() {} };
  const g = new CustodyGame(room, { roster: ids, groups, seed });
  g.begin(0);
  return { g, room, t: g.teams[0] };
}

const run = (g, from, to, step = 33) => {
  let t = from;
  for (; t <= to; t += step) g.tick(t);
  return t;
};

/** Step until `cond` or timeout; returns the time reached. */
function until(g, from, cond, max = 20000, step = 33) {
  let t = from;
  for (; t < from + max; t += step) {
    g.tick(t);
    if (cond()) return t;
  }
  throw new Error('condition never met');
}

test('courses are seeded, ordered, inside the lane and never overlap', () => {
  const a = makeCourse(9);
  assert.deepEqual(a, makeCourse(9));
  assert.ok(a.gates.length >= 8, `${a.gates.length} gates`);
  for (let i = 0; i < a.gates.length; i++) {
    const g = a.gates[i];
    assert.ok(g.x > 2 && g.x + g.w < CUSTODY.length);
    if (i) assert.ok(g.x > a.gates[i - 1].x + a.gates[i - 1].w + 1, 'room to stop between gates');
  }
});

test('a closed gate blocks the runner without flattening them', () => {
  const { g, t } = setup();
  const gate = g.course.gates[0];
  g.input('a', { k: 'run', on: true }, 0);
  run(g, 0, 4000);
  assert.ok(t.x < gate.x, `stopped before the gate (${t.x.toFixed(2)} < ${gate.x})`);
  assert.ok(t.x > gate.x - 0.5);
  assert.equal(t.squashes.length, 0);
});

test('holding the button lets the runner through; letting go on them flattens them', () => {
  const { g, t, room } = setup();
  const gate = g.course.gates[0];
  g.input('a', { k: 'run', on: true }, 0);
  let T = until(g, 0, () => t.x > gate.x - 0.6);
  g.input('b', { k: 'hold', on: true }, T);
  T = until(g, T, () => t.x - CUSTODY.rw > gate.x + 0.1); // runner is under the gate
  g.input('b', { k: 'hold', on: false }, T);
  T = until(g, T, () => t.squashes.length > 0, 1000);
  const s = t.squashes[0];
  assert.equal(s.runner, 'a');
  assert.equal(s.keeper, 'b');
  assert.equal(s.cause, 'release');
  assert.ok(t.x < gate.x, 'sent back before the gate');
  assert.ok(room.events.some((e) => e.e === 'cu_squash' && e.cause === 'release'));
  assert.equal(g.dealMet({ predicate: 'custody_drop', recipientId: 'b' }).met, true);
  assert.equal(g.dealMet({ predicate: 'custody_drop', recipientId: 'a' }).met, false, 'the runner cannot earn it');
});

test('holding too long slips: the gate drops, and a slip is not a paid release', () => {
  const { g, t } = setup();
  const gate = g.course.gates[0];
  // keeper holds from the start and never lets go: grip runs out
  g.input('b', { k: 'hold', on: true }, 0);
  g.input('a', { k: 'run', on: true }, 0);
  // walk the runner to the gate and stop under it at the worst moment
  let T = until(g, 0, () => t.x - CUSTODY.rw > gate.x + 0.05);
  g.input('a', { k: 'run', on: false }, T);
  T = until(g, T, () => t.squashes.length > 0 || T > 4000, 5000);
  if (t.squashes.length) {
    assert.equal(t.squashes[0].cause, 'slip');
    assert.equal(g.dealMet({ predicate: 'custody_drop', recipientId: 'b' }).met, false);
  }
  assert.ok(t.slips.b >= 1, 'the keeper slipped');
  assert.equal(t.slip.b, true, 'locked out until the grip recovers and the button is released');
  g.input('b', { k: 'hold', on: false }, T + 10);
  run(g, T + 10, T + 1200);
  assert.equal(t.slip.b, false, 'grip back');
});

test('only the runner can run and only keepers can hold', () => {
  const { g, t } = setup();
  g.input('b', { k: 'run', on: true }, 0); // b is the keeper first
  g.input('a', { k: 'hold', on: true }, 0); // a is the runner first
  run(g, 0, 1500);
  assert.equal(t.x, 0);
  assert.equal(t.gateH, 0);
  g.input('stranger', { k: 'run', on: true }, 1500);
  assert.equal(t.x, 0);
});

test('roles swap at half time, but never while the runner is under a gate', () => {
  const { g, t, room } = setup();
  const half = (g.duration * 1000) / 2;
  const gate = g.course.gates.find((x) => x.w >= 1 && x.x + x.w < g.course.length / 2);
  t.x = gate.x + 0.5; // runner standing under an open gate
  room.players.get('b').connected = false; // producers hold the button: no grip limit
  t.gateH = 1;
  t.open = true;
  run(g, 0, half + 200);
  assert.equal(t.rot, 0, 'waits for the runner to be clear');
  t.x = gate.x + gate.w + 1.5;
  room.players.get('b').connected = true;
  run(g, half + 233, half + 600);
  assert.equal(t.rot, 1);
  assert.equal(g.runner(t), 'b');
  assert.deepEqual(g.keepers(t), ['a']);
  assert.ok(room.events.some((e) => e.e === 'cu_swap' && e.runner === 'b'));
});

test('a quick team swaps at the halfway point of the course, long before half time', () => {
  const { g, t, room } = setup();
  const L = g.course.length;
  // a clear spot just past halfway
  let x = L / 2 + 0.3;
  while (g.gateAt(x - CUSTODY.rw, x + CUSTODY.rw)) x += 0.5;
  t.x = x;
  run(g, 0, 300);
  assert.equal(t.rot, 1, 'swapped on distance');
  assert.equal(g.runner(t), 'b');
  void room;
});

test('a forced swap under a gate moves the runner clear and flattens nobody', () => {
  const { g, t, room } = setup();
  const half = (g.duration * 1000) / 2;
  const gate = g.course.gates.find((x) => x.w >= 1 && x.x + x.w < g.course.length / 2);
  t.x = gate.x + 0.5;
  room.players.get('b').connected = false; // the producers hold the gate up
  t.gateH = 1;
  t.open = true;
  run(g, 0, half + CUSTODY.swapGraceMs + CUSTODY.swapPauseMs + 1500);
  assert.equal(t.rot, 1);
  assert.equal(t.squashes.length, 0, 'nobody flattened by the swap');
  assert.ok(t.x - CUSTODY.rw > gate.x + gate.w, 'runner placed past the gate');
});

test('trios: the gates only lift while BOTH keepers hold', () => {
  const { g, t } = setup([['a', 'b', 'c']]);
  assert.deepEqual(g.keepers(t), ['b', 'c']);
  g.input('b', { k: 'hold', on: true }, 0);
  run(g, 0, 600);
  assert.equal(t.gateH, 0);
  g.input('c', { k: 'hold', on: true }, 633);
  run(g, 633, 1200);
  assert.ok(t.gateH > 0.99);
  assert.equal(t.rots, 3, 'everyone runs once');
});

test('a disconnected keeper never traps the runner', () => {
  const { g, t, room } = setup();
  room.players.get('b').connected = false;
  g.input('a', { k: 'run', on: true }, 0);
  run(g, 0, 6000);
  assert.ok(t.x > g.course.gates[0].x + g.course.gates[0].w, 'ran through');
  assert.equal(t.squashes.length, 0);
});

test('results: finishers first, then distance; the team shares one ranking', () => {
  const { g } = setup([['a', 'b'], ['c', 'd'], ['e', 'f']]);
  g.present = new Set(['a', 'b', 'c', 'd', 'e', 'f']);
  const [t1, t2, t3] = g.teams;
  t1.best = 30;
  t2.finishedAt = 40000;
  t2.best = CUSTODY.length;
  t3.best = 50;
  const res = g.results();
  const s = Object.fromEntries(res.entries.map((e) => [e.id, e.score]));
  assert.ok(s.t0 > 0 && s.t2 > s.t0 && s.t1 > s.t2, JSON.stringify(s));
  assert.deepEqual(res.entries.find((e) => e.id === 't1').meta.members, ['c', 'd']);
});
