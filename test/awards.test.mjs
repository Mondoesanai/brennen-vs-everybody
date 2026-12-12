import test from 'node:test';
import assert from 'node:assert/strict';
import { buildAwards } from '../server/awards.js';

const roster = ['star', 'a', 'b', 'c', 'd'];
const row = (ids, rank) => ({ ids, rank, valid: true });

test('awards come only from real facts, one per person, star closes', () => {
  const results = [
    { rows: [row(['a'], 1), row(['star'], 2), row(['b'], 3), row(['c'], 4), row(['d'], 5)], deal: { recipientId: 'b', status: 'paid' }, standings: [] },
    { rows: [row(['a'], 1), row(['c'], 2), row(['star'], 3), row(['b'], 4), row(['d'], 5)], deal: { recipientId: 'c', status: 'rejected' }, standings: [{ id: 'c', rank: 2, prevRank: 4 }] },
    { rows: [], standings: [] }, // finale
  ];
  const events = [{ type: 'trust', partner: 'd', choice: 'steal' }];
  const standings = [{ id: 'a', total: 2000 }, { id: 'star', total: 1500 }, { id: 'c', total: 1200 }, { id: 'b', total: 900 }, { id: 'd', total: 400 }];
  const awards = buildAwards({ starId: 'star', roster, results, events, standings });
  const keys = awards.map((x) => `${x.key}:${x.id}`);
  assert.deepEqual(keys.slice(0, 4), ['backstab:d', 'puppet:b', 'incorruptible:c', 'nemesis:a']);
  assert.equal(awards.at(-1).key, 'star_mid');
  assert.equal(awards.at(-1).n, 2);
  const ids = awards.slice(0, -1).map((x) => x.id);
  assert.equal(new Set(ids).size, ids.length, 'nobody gets two awards');
  assert.ok(awards.length <= 5);
});

test('quiet match still gives the star an award and nothing invented', () => {
  const standings = [{ id: 'star', total: 1000 }, { id: 'a', total: 500 }];
  const awards = buildAwards({ starId: 'star', roster: ['star', 'a'], results: [], events: [], standings });
  assert.deepEqual(awards, [{ key: 'star_won', id: 'star', n: 1, of: 2 }]);
});
