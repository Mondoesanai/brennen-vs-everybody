// TV live boards for Custody, Elevator, Stack and Arena: never throw on any
// state, rows best first, game units (no NaN / undefined), and nothing a game
// keeps from some players (keepers behind a flattening, alibis, the vase).
import test from 'node:test';
import assert from 'node:assert/strict';
import { CustodyGame } from '../server/games/custody.js';
import { ElevatorGame } from '../server/games/elevator.js';
import { StackGame } from '../server/games/stack.js';
import { ArenaGame } from '../server/games/arena.js';
import { ARENA } from '../shared/arena.js';
import { CUSTODY } from '../shared/custody.js';

process.env.BVE_AI = '0'; // tests never call a provider

function fakeRoom(ids, names = {}) {
  return {
    players: new Map(ids.map((id) => [id, { id, name: names[id] || id, connected: true }])),
    phase: { name: 'play' },
    game: null,
    sendTo() {},
    broadcastEvent() {},
    advance() {},
  };
}

/** Shape check: rows carry ids, a real text, a pct in 0..1; nothing reads "undefined" or "NaN". */
function checkBoard(d, label) {
  if (d == null) return;
  assert.ok(Array.isArray(d.rows), `${label}: rows`);
  const json = JSON.stringify(d);
  assert.ok(!/undefined|NaN|null,"text"/.test(json), `${label}: ${json}`);
  for (const r of d.rows) {
    assert.ok(Array.isArray(r.ids) && r.ids.length, `${label}: ids`);
    assert.equal(typeof r.text, 'string', `${label}: text`);
    assert.ok(Number.isFinite(r.pct) && r.pct >= 0 && r.pct <= 1, `${label}: pct ${r.pct}`);
  }
  if (d.callout) {
    assert.ok(Array.isArray(d.callout.ids) && d.callout.text, `${label}: callout`);
  }
}

const GAMES = {
  custody: (ids, groups) => new CustodyGame(fakeRoom(ids), { roster: ids, groups, seed: 5 }),
  elevator: (ids, groups) => new ElevatorGame(fakeRoom(ids), { roster: ids, groups, seed: 7, starId: ids[0] }),
  stack: (ids, groups) => new StackGame(fakeRoom(ids), { roster: ids, groups, seed: 777, starId: ids[0] }),
  arena: (ids) => new ArenaGame(fakeRoom(ids), { roster: ids, seed: 42, starId: ids[0] }),
};

test('every board survives an empty roster, the pre-start, the play and the finish', () => {
  for (const [name, make] of Object.entries(GAMES)) {
    // empty roster
    const empty = make([], []);
    assert.doesNotThrow(() => checkBoard(empty.liveBoard(1000), `${name} empty`), name);
    // before begin
    const ids = ['a', 'b', 'c', 'd', 'e'];
    const groups = [['a', 'b'], ['c', 'd'], ['e']];
    const g = make(ids, groups);
    g.room.game = g;
    checkBoard(g.liveBoard(1000), `${name} pre`);
    g.begin(1000);
    let now = 1000;
    for (let i = 0; i < 90; i++) {
      now += 33;
      g.tick(now, 0.033);
      if (i % 8 === 0) checkBoard(g.liveBoard(now), `${name} play`);
    }
    g.end?.(now);
    checkBoard(g.liveBoard(now), `${name} after end`);
    g.stop();
    checkBoard(g.liveBoard(now), `${name} after stop`);
  }
});

test('custody ranks by progress and names only the flattened runner, never the keeper', () => {
  const ids = ['a', 'b', 'c', 'd'];
  const g = GAMES.custody(ids, [['a', 'b'], ['c', 'd']]);
  g.begin(0);
  const [t0, t1] = g.teams;
  t0.best = t0.x = 30;
  t1.best = t1.x = 50;
  g.T = 10000;
  let d = g.liveBoard(10000);
  assert.deepEqual(d.rows.map((r) => r.ids), [['c', 'd'], ['a', 'b']]);
  assert.equal(d.rows[0].text, `${Math.floor((50 / CUSTODY.length) * 100)}%`);
  assert.deepEqual(d.callout, { ids: ['c', 'd'], text: 'ARE IN FRONT!' });
  // a deliberate drop: the board calls the runner, not the keeper or the cause
  t0.squashes.push({ t: 9500, runner: 'a', keeper: 'b', cause: 'release', gate: 2 });
  t0.flatUntil = 9500 + CUSTODY.flatMs;
  d = g.liveBoard(10000);
  assert.deepEqual(d.callout, { ids: ['a'], text: 'GOT FLATTENED!' });
  assert.ok(!d.callout.ids.includes('b'), 'the keeper is never called out');
  const json = JSON.stringify(d);
  assert.ok(!/release|slip|LET GO|DROP/i.test(json), json);
  g.T = 13000;
  assert.equal(g.liveBoard(13000).callout.text, 'ARE IN FRONT!', 'the flattening call fades');
  // a lead the board can't show (same whole percent) is not called
  t0.best = 50.2;
  d = g.liveBoard(13000);
  assert.equal(d.rows[0].text, d.rows[1].text);
  assert.equal(d.callout, null);
});

test('elevator ranks like the phones (score) and calls a lost bag for a moment', () => {
  const ids = ['a', 'b', 'c', 'd'];
  const g = GAMES.elevator(ids, [['a', 'b'], ['c', 'd']]);
  g.begin(0);
  const [t0, t1] = g.teams;
  t0.floors = 4.6;
  t1.floors = 2.2;
  let d = g.liveBoard(1000);
  assert.deepEqual(d.rows.map((r) => [r.ids.join('+'), r.text]), [['a+b', '4 floors'], ['c+d', '2 floors']]);
  assert.deepEqual(d.callout, { ids: ['a', 'b'], text: 'ARE ON TOP!' });
  t1.lost += 1;
  d = g.liveBoard(1250);
  assert.deepEqual(d.callout, { ids: ['c', 'd'], text: 'LOST A BAG!' });
  assert.equal(g.liveBoard(4000).callout.text, 'ARE ON TOP!');
  assert.ok(!/golden|shove/i.test(JSON.stringify(d)));
  // same whole floor: ranked by score like the phones, but no "on top" call
  t1.floors = 4.1;
  assert.equal(g.liveBoard(5000).callout, null);
  g.stop();
});

test('stack shows heights only: no alibi, no tower contents, no vase', () => {
  const ids = ['a', 'b', 'c', 'd'];
  const g = GAMES.stack(ids, [['a', 'b'], ['c', 'd']]);
  g.begin(0);
  const [t0, t1] = g.teams;
  t0.height = 120;
  t1.height = 175;
  t1.vase = { by: 'c', impact: 9 };
  let d = g.liveBoard(1000);
  assert.deepEqual(d.rows.map((r) => [r.ids.join('+'), r.text]), [['c+d', '1.75 m'], ['a+b', '1.20 m']]);
  assert.deepEqual(d.callout, { ids: ['c', 'd'], text: 'HAVE THE TALLEST!' });
  const json = JSON.stringify(d);
  for (const k of Object.keys({ vase: 1, alibi: 1, SURVIVOR: 1, duck: 1, cactus: 1, chair: 1, pizza: 1, cone: 1 })) assert.ok(!json.toLowerCase().includes(k.toLowerCase()), `${k} in ${json}`);
  t1.collapses += 1;
  d = g.liveBoard(1250);
  assert.deepEqual(d.callout, { ids: ['c', 'd'], text: 'LOST THEIR TOWER!' });
  g.stop();
});

test('arena: star health on top, challengers by damage, a K.O. callout that sticks ~2.5 s', () => {
  const ids = ['star', 'p1', 'p2', 'p3'];
  const room = fakeRoom(ids, { star: 'Brennan', p1: 'Enzo', p2: 'Luke', p3: 'Mia' });
  const g = new ArenaGame(room, { roster: ids, seed: 42, starId: 'star' });
  room.game = g;
  g.begin(0);
  g.tick(100);
  const P = (id) => g.byId.get(id);
  P('p1').dmg = 40;
  P('p2').dmg = 90;
  P('p3').armorDmg = 10;
  let d = g.liveBoard();
  assert.equal(d.title, 'EVERYBODY VS BRENNAN');
  assert.deepEqual(d.rows.map((r) => r.ids[0]), ['star', 'p2', 'p1', 'p3']);
  assert.equal(d.rows[1].text, '90 DMG');
  assert.match(d.rows[0].text, /^\d+ HP$/);
  assert.deepEqual(d.callout, { ids: ['p2'], text: 'LEADS THE ATTACK!' });
  // the star knocks Enzo out
  const T = 5000;
  g.T = T;
  P('p1').alive = false;
  P('p1').respawnAt = T + ARENA.respawnMs;
  d = g.liveBoard();
  assert.deepEqual(d.callout, { ids: ['p1'], text: 'GOT SPLATTED!' });
  assert.equal(d.rows.find((r) => r.ids[0] === 'p1').tag, 'SPLATTED');
  g.T = T + 2400;
  assert.equal(g.liveBoard().callout.text, 'GOT SPLATTED!', 'still called just before the respawn');
  g.T = T + 2600;
  P('p1').alive = true; // respawned
  assert.equal(g.liveBoard().callout.text, 'LEADS THE ATTACK!');
  P('p1').dmg = 90; // level on damage: nobody leads
  assert.equal(g.liveBoard().callout, null);
  P('p1').dmg = 40;
  // the defeat: the final hitter is called; the star drops to the bottom
  g.defeated = true;
  g.finalHit = 'p3';
  g.boss.hp = 0;
  g.boss.alive = false;
  d = g.liveBoard();
  assert.deepEqual(d.callout, { ids: ['p3'], text: 'TOOK DOWN BRENNAN!' });
  assert.equal(d.rows[d.rows.length - 1].ids[0], 'star');
  assert.equal(d.rows[d.rows.length - 1].text, '0 HP');
  assert.equal(d.rows.find((r) => r.ids[0] === 'p3').tag, 'FINAL HIT');
});
