// The TV live board for Signal, Maze, Pack and Pass: never throws on any
// state (empty roster, before GO, mid-game, after the bell), rows come best
// first in the game's own ranking order, values read cleanly, and nothing a
// game keeps secret (fuses, which items, colors) leaks onto the board.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SignalGame } from '../server/games/signal.js';
import { MazeGame } from '../server/games/maze.js';
import { PackGame } from '../server/games/pack.js';
import { PassGame } from '../server/games/pass.js';
import { teamScore } from '../shared/signal.js';
import { makeRng } from '../shared/rng.js';

function fakeRoom(ids) {
  const players = new Map(ids.map((id) => [id, { id, connected: true }]));
  return { players, sendTo() {}, broadcastEvent() {}, events: [] };
}

const IDS5 = ['a', 'b', 'c', 'd', 'e'];
const GROUPS5 = [['a', 'b'], ['c', 'd', 'e']];

function checkShape(d, label) {
  if (d === null) return;
  assert.ok(d && Array.isArray(d.rows), `${label}: rows array`);
  assert.deepEqual(Object.keys(d).sort(), ['callout', 'rows', 'title'], `${label}: only title/callout/rows`);
  const json = JSON.stringify(d);
  assert.ok(!/undefined|NaN|"pct":null|Infinity/.test(json), `${label}: clean values ${json}`);
  for (const r of d.rows) {
    assert.ok(Array.isArray(r.ids) && r.ids.length, `${label}: row ids`);
    assert.equal(typeof r.text, 'string');
    assert.ok(r.pct >= 0 && r.pct <= 1, `${label}: pct in range (${r.pct})`);
    for (const k of Object.keys(r)) assert.ok(['ids', 'text', 'pct', 'tag'].includes(k), `${label}: row key ${k}`);
  }
  if (d.callout) {
    assert.ok(Array.isArray(d.callout.ids) && typeof d.callout.text === 'string' && d.callout.text.length, `${label}: callout`);
  }
}

test('every board survives an empty roster and the moment before GO', () => {
  for (const [G, extra] of [[SignalGame, {}], [MazeGame, {}], [PackGame, { starId: null }], [PassGame, { starId: null }]]) {
    const empty = new G(fakeRoom([]), { roster: [], groups: [], seed: 7, deal: null, ...extra });
    assert.doesNotThrow(() => empty.liveBoard(1000), G.name);
    assert.equal(empty.liveBoard(1000), null, `${G.name}: empty roster has no board`);
    const g = new G(fakeRoom(IDS5), { roster: IDS5, groups: GROUPS5, seed: 7, deal: null, ...extra });
    const d = g.liveBoard(1000);
    checkShape(d, `${G.name} pre-start`);
  }
});

test('signal: teams ranked by score, rounds as text, no colors on the board', () => {
  const room = fakeRoom(IDS5);
  const g = new SignalGame(room, { roster: IDS5, groups: GROUPS5, seed: 3, deal: null, fast: false });
  const B = 1000; // nowMs() treats startAt 0 as not started
  g.begin(B);
  const rng = makeRng(99);
  for (let ms = 0; ms <= 62000; ms += 50) {
    g.tick(B + ms);
    for (const t of g.teams) {
      if (t.st !== 'input') continue;
      // team 0 is perfect, team 1 guesses
      const want = t.rev ? t.seq[t.len - 1 - t.pos] : t.seq[t.pos];
      if (ms % 400 === 0) g.input(t.ex[0], { k: 'press', id: t.ti === 0 ? want : rng.int(0, 5) }, B + ms);
    }
    if (ms % 250 === 0) {
      const d = g.liveBoard(B + ms);
      checkShape(d, `signal@${ms}`);
      assert.equal(d.rows.length, 2);
      const scores = d.rows.map((r) => teamScore(g.teams.find((t) => t.ids.join() === r.ids.join())));
      for (let i = 1; i < scores.length; i++) assert.ok(scores[i - 1] >= scores[i], 'best first');
      assert.match(d.rows[0].text, /^\d+ right$/);
      // no team's sequence ever appears in the payload
      for (const t of g.teams) assert.ok(!JSON.stringify(d).includes(JSON.stringify(t.seq)));
    }
  }
  const end = g.liveBoard(B + 63000);
  assert.deepEqual(end.rows[0].ids, ['a', 'b'], 'the perfect team leads');
  assert.ok(g.teams[0].stagesDone >= 2);
});

test('maze: rows follow the real score (holes cost), escape times read in seconds', () => {
  const room = fakeRoom(IDS5);
  const g = new MazeGame(room, { roster: IDS5, groups: GROUPS5, seed: 5, deal: null, fast: false });
  g.begin(0);
  const rng = makeRng(5);
  for (let ms = 0; ms <= 52000; ms += 50) {
    if (ms % 500 === 0) for (const id of IDS5) {
      g.input(id, { k: 'mx', a: rng.range(-1, 1) }, ms);
      g.input(id, { k: 'my', a: rng.range(-1, 1) }, ms);
    }
    g.tick(ms);
    if (ms % 250 === 0) {
      const d = g.liveBoard(ms);
      checkShape(d, `maze@${ms}`);
      const sc = d.rows.map((r) => g.score(g.teams.find((t) => t.ids.join() === r.ids.join())));
      for (let i = 1; i < sc.length; i++) assert.ok(sc[i - 1] >= sc[i], 'best first');
      for (const r of d.rows) assert.match(r.text, /^(\d+%|\d+\.\ds)$/);
    }
  }
  // force an escape and check the board says so
  g.teams[1].finishedAt = 40000;
  const d = g.liveBoard(41000);
  assert.deepEqual(d.rows[0].ids, GROUPS5[1]);
  assert.equal(d.rows[0].text, '40.0s');
  assert.equal(d.callout.text, 'ESCAPED FIRST!');
});

test('pack: score order, item counts, and no item names on the board', () => {
  const room = fakeRoom(IDS5);
  const g = new PackGame(room, { roster: IDS5, groups: GROUPS5, seed: 4242, deal: null, starId: 'a', fast: false });
  g.begin(0);
  const rng = makeRng(8);
  for (let ms = 0; ms <= 20000; ms += 33) {
    if (ms % 330 === 0) for (const t of g.teams) {
      const id = t.ids[rng.int(0, t.ids.length - 1)];
      const it = t.items[rng.int(0, t.items.length - 1)];
      if (!it.lost) g.input(id, { k: 'grab', id: it.i, x: it.body.position.x, y: it.body.position.y }, ms);
      g.input(id, { k: 'drag', x: rng.range(0, 400), y: rng.range(0, 640) }, ms);
      if (rng.chance(0.3)) g.input(id, { k: 'drop' }, ms);
      g.input(t.captain, { k: 'tilt', a: rng.range(-1.2, 1.2) }, ms);
    }
    g.tick(ms);
    if (ms % 264 === 0) {
      const d = g.liveBoard(ms);
      checkShape(d, `pack@${ms}`);
      const sc = d.rows.map((r) => g.score(g.teams.find((t) => t.ids.join() === r.ids.join())));
      for (let i = 1; i < sc.length; i++) assert.ok(sc[i - 1] >= sc[i], 'best first');
      assert.ok(!/portrait|bowling|fog|tent|water|cooler/i.test(JSON.stringify(d)), 'no item names');
      for (const r of d.rows) assert.match(r.text, /^BAG -?[\d,]+$/);
    }
  }
  g.stop();
});

test('pass: fewest bursts first, the holder is tagged, the fuse never shows', () => {
  const room = fakeRoom(IDS5);
  const g = new PassGame(room, { roster: IDS5, seed: 11, deal: null, starId: 'a', fast: false });
  g.begin(0);
  const rng = makeRng(12);
  let sawHolder = false;
  let sawBlame = false;
  for (let ms = 0; ms <= 46000; ms += 20) {
    g.tick(ms);
    for (const p of g.problems) {
      if ((p.state === 'land' || p.state === 'hold') && rng.chance(0.02)) g.input(p.holder, { k: 'throw', c: rng.int(0, IDS5.length - 1) }, ms);
    }
    if (ms % 250 === 0) {
      const d = g.liveBoard(ms);
      checkShape(d, `pass@${ms}`);
      const n = d.rows.map((r) => g.stats.get(r.ids[0]).caught);
      for (let i = 1; i < n.length; i++) assert.ok(n[i - 1] <= n[i], 'fewest bursts first');
      const json = JSON.stringify(d);
      for (const p of g.problems) assert.ok(!json.includes(String(Math.round(p.burstAt))) && !json.includes(String(p.burstAt)), 'no fuse');
      if (d.rows.some((r) => r.tag === 'HAS IT!')) sawHolder = true;
      if (d.callout && /CAUGHT|TOO LATE/.test(d.callout.text)) sawBlame = true;
    }
  }
  assert.ok(sawHolder, 'the holder was tagged at some point');
  assert.ok(sawBlame, 'a burst got a callout');
  checkShape(g.liveBoard(47000), 'pass after');
});
