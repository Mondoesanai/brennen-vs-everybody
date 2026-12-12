// The Trust Account: choices stay private until the reveal, only the right
// people can act, defaults are explicit, and the payout matrix has no
// dominant strategy for the star.
import test from 'node:test';
import assert from 'node:assert/strict';
import { TrustGame } from '../server/games/trust.js';
import { TRUST, stakeFor, trustPayoff } from '../shared/trust.js';
import { Ledger } from '../server/ledger.js';

function setup({ n = 5, totals = null, deals = [] } = {}) {
  const ids = Array.from({ length: n }, (_, i) => `p${i}`);
  const ledger = new Ledger();
  const t = totals || { p0: 4000, p1: 3800, p2: 3100, p3: 4300, p4: 2000 };
  for (const id of ids) ledger.award({ key: `seed:${id}`, playerId: id, amount: t[id] ?? 1000, kind: 'place', round: 0 });
  const room = {
    players: new Map(ids.map((id) => [id, { id, name: id.toUpperCase(), connected: true }])),
    match: { roster: ids, ledger, deals },
    events: [],
    broadcastEvent(e) {
      this.events.push(e);
    },
  };
  const g = new TrustGame(room, { roster: ids, seed: 7, starId: 'p0' });
  g.begin(1000);
  return { g, room, ids };
}

test('stake is a quarter of the star score, in fifties, within bounds', () => {
  assert.equal(stakeFor(4000), 1000);
  assert.equal(stakeFor(1820), 450);
  assert.equal(stakeFor(100), TRUST.minStake);
  assert.equal(stakeFor(99999), TRUST.maxStake);
});

test('payoff matrix: no choice is always best for the star', () => {
  const S = 1000;
  const trust = { help: trustPayoff('trust', 'help', S).star, steal: trustPayoff('trust', 'steal', S).star };
  const prot = { help: trustPayoff('protect', 'help', S).star, steal: trustPayoff('protect', 'steal', S).star };
  assert.ok(trust.help > prot.help, 'trusting a helper beats protecting');
  assert.ok(prot.steal > trust.steal, 'protecting beats being robbed');
  // and for the partner, stealing only pays if the star trusts
  assert.ok(trustPayoff('trust', 'steal', S).partner > trustPayoff('trust', 'help', S).partner);
  assert.ok(trustPayoff('protect', 'help', S).partner > trustPayoff('protect', 'steal', S).partner);
  assert.equal(trustPayoff('trust', 'steal', S).star, -S);
});

test('only the star can pick, and only a contestant', () => {
  const { g, room } = setup();
  g.input('p1', { k: 'pick', c: 1 }, 1500);
  assert.equal(g.partner, null);
  g.input('p0', { k: 'pick', c: 99 }, 1500);
  assert.equal(g.partner, null);
  g.input('p0', { k: 'pick', c: 1 }, 1600);
  assert.equal(g.partner, 'p2');
  assert.equal(g.step, 'decide');
  const ev = room.events.find((e) => e.e === 'tr_pick');
  assert.equal(ev.partner, 'p2');
  assert.equal(ev.by, 'star');
});

test('the clock picks the contestant closest to the star on the scoreboard', () => {
  const { g } = setup();
  g.tick(1000 + g.ms.pick + 5);
  assert.equal(g.partner, 'p1', 'p1 (3800) is closest to the star (4000); p3 is 4300');
  assert.equal(g.pickedBy, 'clock');
});

test('choices are invisible to everyone else until the reveal', () => {
  const { g, room } = setup();
  g.input('p0', { k: 'pick', c: 0 }, 1100); // p1
  g.input('p1', { k: 'lock', c: 1 }, 1200); // STEAL
  g.input('p0', { k: 'lock', c: 0 }, 1300); // TRUST
  for (const viewer of ['p2', 'p3', 'p4', 'p0']) {
    const snap = g.snapshotFor(viewer);
    const txt = JSON.stringify({ ...snap, g: null });
    assert.equal(snap.out, null, 'no outcome before the reveal');
    assert.ok(!txt.includes('steal'), `${viewer} cannot see the partner's choice`);
    if (viewer !== 'p0') assert.ok(!txt.includes('trust'), `${viewer} cannot see the star's choice`);
  }
  assert.equal(g.snapshotFor('p1').mine, 'steal', 'you see your own choice');
  // lock events say who, never what
  for (const e of room.events.filter((x) => x.e === 'tr_lock')) assert.deepEqual(Object.keys(e).sort(), ['e', 'who']);
  // a locked choice cannot be changed
  g.input('p1', { k: 'lock', c: 0 }, 1400);
  assert.equal(g.partnerChoice, 'steal');
});

test('reveal pays the matrix once; jurors who called it get the bonus', () => {
  const { g } = setup();
  g.input('p0', { k: 'pick', c: 0 }, 1100); // p1
  g.input('p2', { k: 'lock', c: 1 }, 1150); // predicts STEAL
  g.input('p3', { k: 'lock', c: 0 }, 1150); // predicts HELP
  g.input('p1', { k: 'lock', c: 1 }, 1200); // STEAL
  g.input('p0', { k: 'lock', c: 0 }, 1300); // TRUST
  // p4 never predicts; both principals locked -> short last call
  g.tick(1300 + TRUST.lastCallMs + 10);
  assert.equal(g.step, 'reveal');
  assert.equal(g.outcome.key, 'stolen');
  g.tick(g.stepEnds + 1);
  assert.ok(g.isDone());
  const res = g.results();
  const by = Object.fromEntries(res.bonuses.map((b) => [`${b.playerId}:${b.kind}`, b.amount]));
  assert.equal(by['p0:trust'], -g.stake);
  assert.equal(by['p1:trust'], g.stake);
  assert.equal(by['p2:trust_call'], TRUST.predictBonus);
  assert.equal(by['p3:trust_call'], undefined);
  assert.equal(by['p4:trust_call'], undefined);
  // paying through the ledger twice changes nothing
  const ledger = new Ledger();
  for (let k = 0; k < 2; k++) for (const b of res.bonuses) ledger.award({ key: `m:r5:bonus:${b.kind}:${b.playerId}`, playerId: b.playerId, amount: b.amount, kind: b.kind, round: 5 });
  assert.equal(ledger.total('p1'), g.stake);
});

test('nobody answers: the partner HELPs, the star PROTECTs, and it says so', () => {
  const { g, room } = setup();
  g.tick(1000 + g.ms.pick + 1);
  g.tick(g.stepEnds + 1);
  assert.equal(g.outcome.choice, 'help');
  assert.equal(g.outcome.star, 'protect');
  assert.deepEqual(g.outcome.defaulted, { star: true, partner: true });
  assert.equal(g.outcome.key, 'safe');
  assert.ok(room.events.some((e) => e.e === 'tr_reveal' && e.defaulted.partner));
});

test('the partner cannot vote as a juror and outsiders cannot act', () => {
  const { g } = setup();
  g.input('p0', { k: 'pick', c: 2 }, 1100); // p3
  g.input('p3', { k: 'lock', c: 0 }, 1200);
  assert.equal(g.partnerChoice, 'help');
  assert.equal(g.preds.has('p3'), false);
  g.input('stranger', { k: 'lock', c: 1 }, 1200);
  assert.equal(g.preds.size, 0);
});

test('the evidence line comes only from verified deals', () => {
  const deals = [
    { recipientId: 'p1', status: 'paid' },
    { recipientId: 'p1', status: 'paid' },
    { recipientId: 'p2', status: 'rejected' },
    { recipientId: 'p3', status: 'unfulfilled' },
  ];
  const { g } = setup({ deals });
  assert.equal(g.factLine('p1'), 'P1 accepted two sabotage payments tonight.');
  assert.equal(g.factLine('p2'), 'P2 turned down one secret deal tonight.');
  assert.equal(g.factLine('p3'), 'P3 has not taken a single secret deal tonight.', 'an unfulfilled deal is not called sabotage');
  assert.equal(g.initFor('p2').facts, null, 'the evidence list is for the star');
  assert.ok(g.initFor('p0').facts);
});
