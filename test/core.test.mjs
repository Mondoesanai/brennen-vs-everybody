// Core rules that every round depends on: payouts, the ledger, pairing,
// gesture classification, private Signal data, and real separate socket
// clients racing for the one Brennan seat.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import { rankAndPay, rankDirect, payoutForRank } from '../shared/scoring.js';
import { Ledger } from '../server/ledger.js';
import { Pairing } from '../server/pairing.js';
import { GestureClassifier } from '../shared/gesture.js';
import { SignalGame } from '../server/games/signal.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// ───────────── scoring + ledger ─────────────
test('placement payouts follow the published schedule and ties share a payout', () => {
  const r = rankAndPay([
    { id: 'a', score: 9 },
    { id: 'b', score: 7 },
    { id: 'c', score: 7 },
    { id: 'd', score: 3 },
    { id: 'e', score: 0, valid: false },
  ]);
  const by = Object.fromEntries(r.map((x) => [x.id, x]));
  assert.equal(by.a.payout, 1000);
  assert.equal(by.b.rank, 2);
  assert.equal(by.c.rank, 2);
  assert.equal(by.b.payout, by.c.payout);
  assert.equal(by.b.payout, 800);
  assert.equal(by.d.rank, 4);
  assert.equal(by.d.payout, 500);
  assert.equal(by.e.payout, 0, 'a missing submission gets no fake result');
  assert.equal(by.e.rank, null);
});

test('payouts stay between the 200 floor and 1,000 for every room size', () => {
  for (let n = 1; n <= 16; n++) {
    let prev = Infinity;
    for (let rank = 1; rank <= n; rank++) {
      const p = payoutForRank(rank, n);
      assert.ok(p <= 1000 && p >= 200, `n=${n} rank=${rank} -> ${p}`);
      assert.ok(p <= prev, 'lower places never pay more');
      prev = p;
    }
  }
  assert.equal(payoutForRank(12, 12), 200);
  assert.deepEqual(
    rankDirect([{ id: 'x', score: 1234 }, { id: 'y', score: -5 }]).map((e) => e.payout),
    [1000, 0],
  );
});

test('the ledger pays each key once, however often a result is replayed', () => {
  const L = new Ledger();
  const award = () => L.award({ key: 'r1:place:a', playerId: 'a', amount: 800, kind: 'place', round: 1 });
  assert.equal(award(), true);
  for (let i = 0; i < 5; i++) assert.equal(award(), false);
  assert.equal(L.award({ key: 'r1:deal:a', playerId: 'a', amount: 300, kind: 'deal', round: 1 }), true);
  assert.equal(L.award({ key: 'r1:bad', playerId: 'a', amount: NaN, kind: 'x', round: 1 }), false);
  assert.throws(() => L.award({ playerId: 'a', amount: 5 }));
  assert.equal(L.total('a'), 1100);
  assert.deepEqual(L.totals(['a', 'b']), { a: 1100, b: 0 });
});

// ───────────── pairing ─────────────
test('pairs form only by mutual choice while the clock runs', () => {
  const p = new Pairing(['a', 'b', 'c', 'd'], 1);
  assert.equal(p.request('a', 'b'), 'requested');
  assert.equal(p.partnerOf('a'), null, 'a one-way request does not grab someone still choosing');
  assert.equal(p.request('c', 'b'), 'requested');
  assert.equal(p.request('b', 'c'), 'paired');
  assert.deepEqual(p.partnerOf('b').sort(), ['b', 'c']);
  // a's request to b was rejected when b chose c
  assert.ok(p.log.some((e) => e.type === 'rejected' && e.from === 'a' && e.to === 'b'));
  assert.equal(p.request('a', 'c'), 'invalid', 'cannot request someone already paired');
  assert.equal(p.request('a', 'a'), 'invalid');
});

test('every room size resolves to pairs plus at most one trio, nobody left out', () => {
  for (let n = 2; n <= 16; n++) {
    for (let seed = 1; seed <= 25; seed++) {
      const ids = Array.from({ length: n }, (_, i) => `p${i}`);
      const p = new Pairing(ids, seed * 31 + n);
      // a few random one-way requests left hanging when time runs out
      for (let k = 0; k < n / 2; k++) p.request(ids[(seed + k) % n], ids[(seed * 3 + k + 1) % n]);
      const groups = p.resolve();
      const flat = groups.flat();
      assert.equal(flat.length, n, `n=${n}: everyone placed exactly once`);
      assert.equal(new Set(flat).size, n);
      const trios = groups.filter((g) => g.length === 3).length;
      assert.equal(trios, n % 2, `n=${n}: one trio exactly when odd`);
      assert.ok(groups.every((g) => g.length === 2 || g.length === 3), `n=${n}: no solos or fake players`);
    }
  }
});

test('a forced pairing from the producer is honoured before anyone chooses', () => {
  const p = new Pairing(['a', 'b', 'c', 'd', 'e'], 7, [['a', 'd']]);
  assert.deepEqual(p.partnerOf('a'), ['a', 'd']);
  assert.equal(p.request('b', 'a'), 'invalid');
  const g = p.resolve();
  assert.ok(g.some((x) => x.includes('a') && x.includes('d')));
});

// ───────────── race gestures ─────────────
test('a swipe never also counts as acceleration taps', () => {
  const g = new GestureClassifier();
  g.down(1, 100, 300, 0);
  assert.deepEqual(g.poll(60), []);
  assert.deepEqual(g.move(1, 102, 288, 80), null);
  const s = g.move(1, 103, 240, 110);
  assert.deepEqual(s, { type: 'swipe', dir: 'up' });
  assert.deepEqual(g.poll(400), [], 'the swiping finger is consumed');
  assert.equal(g.up(1, 103, 200, 420), null, 'release after a swipe is not a tap');
  g.down(2, 50, 50, 1000);
  assert.deepEqual(g.move(2, 50, 95, 1080), { type: 'swipe', dir: 'down' });
});

test('a quick tap counts once, a still press commits once, a slow drag counts zero', () => {
  const g = new GestureClassifier();
  g.down(1, 10, 10, 0);
  assert.deepEqual(g.up(1, 12, 11, 70), { type: 'tap' });
  g.down(2, 10, 10, 100);
  assert.deepEqual(g.poll(260), [{ type: 'tap' }]);
  assert.deepEqual(g.poll(400), [], 'committed once');
  assert.equal(g.up(2, 10, 10, 500), null, 'release does not double it');
  g.down(3, 10, 10, 600);
  g.move(3, 60, 20, 700); // sideways drag: not a swipe, not a tap
  assert.equal(g.up(3, 70, 20, 760), null);
  g.down(4, 10, 10, 800);
  g.cancel(4);
  assert.deepEqual(g.poll(1200), [], 'a cancelled pointer never fires');
});

// ───────────── Signal Lost privacy ─────────────
test('only the instructor receives the colors, and only while they are on screen', () => {
  const ids = ['i1', 'e1', 'i2', 'e2', 'x'];
  const room = { players: new Map(ids.map((id) => [id, { id, connected: true }])), sendTo() {}, broadcastEvent() {} };
  const g = new SignalGame(room, { roster: ids, groups: [['i1', 'e1'], ['i2', 'e2', 'x']], seed: 42 });
  g.begin(1000);
  const now = 1000 + 50;
  g.tick(now);
  for (const t of g.teams) {
    assert.equal(t.st, 'show');
    const inst = t.inst;
    const snapInst = g.snapshotFor(inst, now);
    assert.ok(Array.isArray(snapInst.seq) && snapInst.seq.length === t.len, 'instructor sees the sequence while it shows');
    for (const ex of t.ids.filter((id) => id !== inst)) {
      const s = g.snapshotFor(ex, now);
      assert.equal(s.seq, undefined, 'executors never receive the hidden sequence');
      assert.ok(!JSON.stringify(s).includes(JSON.stringify(t.seq)), 'not smuggled elsewhere in the snapshot');
      assert.ok(!JSON.stringify(g.initFor(ex)).includes('seq'));
    }
  }
  // after the show, nobody gets it any more (until a paid replay)
  let later = now;
  for (let k = 0; k < 400 && g.teams.some((t) => t.st === 'show'); k++) {
    later += 50;
    g.tick(later);
  }
  for (const t of g.teams) assert.equal(g.snapshotFor(t.inst, later).seq, undefined);
});

// ───────────── real sockets: seat race, reconnect, membership ─────────────
function startServer(env = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bve-test-'));
  const port = 4300 + Math.floor(Math.random() * 500);
  const child = spawn(process.execPath, ['server/index.js'], { cwd: root, env: { ...process.env, PORT: String(port), BVE_DATA_DIR: dir, BVE_AI: '0', ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('server did not start')), 8000);
    child.stdout.on('data', (d) => {
      if (String(d).includes('running on')) {
        clearTimeout(t);
        resolve({ port, child, stop: () => child.kill() });
      }
    });
    child.on('exit', (c) => reject(new Error(`server exited ${c}`)));
  });
}

test('odd URLs get an answer, never a crash: //, bad % escapes', async () => {
  const s = await startServer();
  try {
    const get = (p) => new Promise((resolve, reject) => http.get({ host: 'localhost', port: s.port, path: p }, (res) => { res.resume(); resolve(res.statusCode); }).on('error', reject));
    for (const p of ['//', '//evil.example/x', '/%E0%A4%A', '/%', '/a%2']) assert.ok((await get(p)) < 500, p);
    assert.equal(await get('/healthz'), 200);
    assert.equal(s.child.exitCode, null);
  } finally {
    s.stop();
  }
});

class Client {
  constructor(port, token = null) {
    this.ws = new WebSocket(`ws://localhost:${port}/ws`);
    this.msgs = [];
    this.waiters = [];
    this.ws.on('message', (raw) => {
      const m = JSON.parse(String(raw));
      this.msgs.push(m);
      for (const w of [...this.waiters]) if (w.pred(m)) {
        this.waiters.splice(this.waiters.indexOf(w), 1);
        w.resolve(m);
      }
    });
    this.ready = new Promise((r) => this.ws.on('open', r)).then(() => {
      this.send({ t: 'hello', token, device: 'phone' });
      return this.next((m) => m.t === 'hello');
    });
  }
  send(m) {
    this.ws.send(JSON.stringify(m));
  }
  next(pred, ms = 4000) {
    const hit = this.msgs.find(pred);
    if (hit) {
      this.msgs.splice(this.msgs.indexOf(hit), 1);
      return Promise.resolve(hit);
    }
    return new Promise((resolve, reject) => {
      const w = { pred, resolve };
      this.waiters.push(w);
      setTimeout(() => reject(new Error('timed out waiting for message')), ms);
    });
  }
  close() {
    this.ws.close();
  }
}

test('real clients: one Brennan seat, reconnect keeps it, bad input is ignored', { timeout: 30000 }, async (t) => {
  const srv = await startServer();
  t.after(() => srv.stop());
  const host = new Client(srv.port);
  const b1 = new Client(srv.port);
  const b2 = new Client(srv.port);
  const stranger = new Client(srv.port);
  const [, b1Hello, b2Hello] = await Promise.all([host.ready, b1.ready, b2.ready, stranger.ready]);
  host.send({ t: 'create', kind: 'gift' });
  const { code } = await host.next((m) => m.t === 'created');
  host.send({ t: 'join', code, name: 'Host', seat: 'guest' });
  await host.next((m) => m.t === 'joined');

  // two phones press JOIN AS BRENNAN in the same instant
  b1.send({ t: 'join', code, name: 'Me', seat: 'star' });
  b2.send({ t: 'join', code, name: 'Also me', seat: 'star' });
  const [r1, r2] = await Promise.all([b1.next((m) => m.t === 'joined' || m.t === 'joinErr'), b2.next((m) => m.t === 'joined' || m.t === 'joinErr')]);
  const outcomes = [r1.t, r2.t].sort();
  assert.deepEqual(outcomes, ['joinErr', 'joined'], 'exactly one claim wins');
  const loser = r1.t === 'joinErr' ? r1 : r2;
  assert.equal(loser.code, 'star_taken');
  const winner = r1.t === 'joined' ? b1 : b2;
  const winnerId = (r1.t === 'joined' ? r1 : r2).you;

  // the winning browser refreshes: same token, new socket, same seat
  const winnerToken = winner === b1 ? b1Hello.token : b2Hello.token;
  winner.close();
  const again = new Client(srv.port, winnerToken);
  await again.ready;
  again.send({ t: 'join', code, name: 'whatever', seat: 'star' });
  const rj = await again.next((m) => m.t === 'joined' || m.t === 'joinErr');
  assert.equal(rj.t, 'joined');
  assert.equal(rj.you, winnerId, 'reconnect returns the same seat');
  assert.equal(rj.rejoined, true);
  const view = (await again.next((m) => m.t === 'state')).s;
  assert.equal(view.starId, winnerId);
  assert.equal(view.players.filter((p) => p.isStar).length, 1, 'still exactly one Brennan');
  assert.equal(view.players.filter((p) => p.id === winnerId).length, 1, 'no duplicate player after refresh');
  assert.equal(view.players.find((p) => p.isStar).name, 'Brennan', 'the gift seat keeps its name');
  again.close();

  // a socket that never joined cannot act in the room
  stranger.send({ t: 'host', a: 'start' });
  stranger.send({ t: 'in', k: 'tap' });
  stranger.send({ t: 'in', k: 'act', x: 1e300 });
  stranger.send('not json at all');
  // malformed message from a member is dropped by validation, room keeps working
  host.send({ t: 'in', k: 'x'.repeat(50) });
  host.send({ t: 'pledge', text: 'I said whatever I wanted' });
  host.send({ t: 'rename', name: 'Host Two' });
  const st = await host.next((m) => m.t === 'state' && m.s.players.some((p) => p.name === 'Host Two'));
  assert.equal(st.s.phase.name, 'lobby', 'nothing the stranger sent started the show');
  assert.equal(st.s.players.length, 2, 'the losing claim did not leave a ghost player');
  for (const c of [host, b1, b2, stranger]) c.close();
});

test('the host can choose the lineup; the arena always closes it; nobody else can', { timeout: 30000 }, async (t) => {
  const srv = await startServer();
  t.after(() => srv.stop());
  const host = new Client(srv.port);
  const guests = [0, 1, 2].map(() => new Client(srv.port));
  await Promise.all([host.ready, ...guests.map((g) => g.ready)]);
  host.send({ t: 'create', kind: 'group' });
  const { code } = await host.next((m) => m.t === 'created');
  host.send({ t: 'join', code, name: 'Host', seat: 'guest' });
  await host.next((m) => m.t === 'joined');
  for (const [i, g] of guests.entries()) {
    g.send({ t: 'join', code, name: `G${i}`, seat: 'guest' });
    await g.next((m) => m.t === 'joined');
  }
  // a guest tries first: ignored
  guests[0].send({ t: 'host', a: 'lineup', games: ['pass'] });
  // the host picks two games, plus junk that must be dropped (unknown, the arena, a duplicate)
  host.send({ t: 'host', a: 'lineup', games: ['custody', 'nope', 'arena', 'custody', 'pass'] });
  const st = await host.next((m) => m.t === 'state' && m.s.settings.lineup);
  assert.deepEqual(st.s.settings.lineup, ['custody', 'pass']);
  assert.ok(st.s.library.includes('custody') && !st.s.library.includes('arena'), 'the library lists regular games only');
  host.send({ t: 'host', a: 'makeStar', target: (await guests[1].next((m) => m.t === 'state')).s.you });
  host.send({ t: 'host', a: 'start' });
  const started = await host.next((m) => m.t === 'state' && m.s.match, 6000);
  assert.deepEqual(started.s.match.order.slice(0, 3), ['custody', 'pass', 'arena'], 'chosen games, then the arena');
  // clearing the lineup returns to the automatic show (checked from the lobby)
  host.send({ t: 'host', a: 'lobby' });
  await host.next((m) => m.t === 'state' && m.s.phase.name === 'lobby');
  host.send({ t: 'host', a: 'lineup', games: [] });
  const cleared = await host.next((m) => m.t === 'state' && m.s.settings.lineup === null);
  assert.equal(cleared.s.settings.lineup, null);
  for (const c of [host, ...guests]) c.close();
});

test('a whole match: the gift plays once, then a rematch starts clean without it', { timeout: 120000 }, async (t) => {
  const srv = await startServer({ BVE_FAST: '1' });
  t.after(() => srv.stop());
  const host = new Client(srv.port);
  const star = new Client(srv.port);
  const others = [0, 1].map(() => new Client(srv.port));
  await Promise.all([host.ready, star.ready, ...others.map((c) => c.ready)]);
  host.send({ t: 'create', kind: 'gift' });
  const { code } = await host.next((m) => m.t === 'created');
  host.send({ t: 'join', code, name: 'Host', seat: 'guest' });
  await host.next((m) => m.t === 'joined');
  star.send({ t: 'join', code, name: 'x', seat: 'star' });
  await star.next((m) => m.t === 'joined');
  for (const [i, c] of others.entries()) {
    c.send({ t: 'join', code, name: `P${i}`, seat: 'guest' });
    await c.next((m) => m.t === 'joined');
  }
  // record every phase the host sees, in order
  const phases = [];
  host.ws.on('message', (raw) => {
    const m = JSON.parse(String(raw));
    if (m.t === 'state' && phases[phases.length - 1]?.name !== m.s.phase.name) phases.push({ name: m.s.phase.name, match: m.s.match?.n ?? null, totals: m.s.match?.totals });
  });
  const until = (pred, ms) => host.next((m) => m.t === 'state' && pred(m.s), ms);

  // keep it short: one regular game, then the arena; no trust twist
  host.send({ t: 'host', a: 'lineup', games: ['race'] });
  host.send({ t: 'host', a: 'trust', on: false });
  await until((s) => s.settings.lineup && s.settings.trust === false);
  host.send({ t: 'host', a: 'start' });
  // the gift arrives after round one; a stranger to the seat cannot skip it, the star can
  await until((s) => s.phase.name === 'gift', 60000);
  others[0].send({ t: 'giftContinue' });
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(phases[phases.length - 1].name, 'gift', 'a guest cannot dismiss Brennan\'s message');
  star.send({ t: 'giftContinue' });
  star.send({ t: 'giftContinue' }); // a double tap must not skip a second phase
  const fin = await until((s) => s.phase.name === 'final', 90000);
  const order1 = fin.s.match.order;
  assert.equal(order1[order1.length - 1] === 'trust' ? order1[order1.length - 2] : order1[order1.length - 1], 'arena', 'the arena closes the regular games');
  assert.equal(phases.filter((p) => p.name === 'gift').length, 1, 'the gift showed exactly once');
  const totals1 = fin.s.match.totals;
  for (const v of Object.values(totals1)) assert.ok(Number.isFinite(v) && v >= 0, 'every total is a real number');

  // rematch: new match number, scores back to zero, no gift this time
  const giftsBefore = phases.filter((p) => p.name === 'gift').length;
  host.send({ t: 'host', a: 'rematch' });
  host.send({ t: 'host', a: 'rematch' }); // a double press does not start two matches
  const m2 = await until((s) => s.match && s.match.n !== fin.s.match.n, 10000);
  assert.ok(Object.values(m2.s.match.totals).every((v) => v === 0), 'the rematch starts from zero');
  const fin2 = await until((s) => s.phase.name === 'final' && s.match.n === m2.s.match.n, 90000);
  assert.equal(phases.filter((p) => p.name === 'gift').length, giftsBefore, 'the rematch did not replay the gift');
  assert.equal(fin2.s.match.n, fin.s.match.n + 1, 'exactly one new match');
  for (const c of [host, star, ...others]) c.close();
});
