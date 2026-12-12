// Heckles: the room can throw canned lines at the star while they're in the
// producer booth. Never the star, never outside the booth, never spam.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Room } from '../server/room.js';
import { parseClientMsg } from '../server/protocol.js';
import { HECKLES } from '../shared/games.js';

function fakeRoom(phase) {
  const sent = [];
  return { sent, match: {}, starId: 'star', phase: { name: phase }, broadcastEvent: (e) => sent.push(e) };
}

test('heckles: only in the booth or the bribe break, never from the star, one per 2.5 s each', () => {
  const r = fakeRoom('booth');
  const maya = { id: 'maya' };
  const star = { id: 'star' };
  Room.prototype.onHeckle.call(r, star, 0);
  assert.equal(r.sent.length, 0, 'the star cannot heckle themselves');
  Room.prototype.onHeckle.call(r, maya, 1);
  assert.deepEqual(r.sent, [{ e: 'heckle', id: 'maya', i: 1 }]);
  Room.prototype.onHeckle.call(r, maya, 2);
  assert.equal(r.sent.length, 1, 'rate-limited');
  maya.lastHeckle -= 3000;
  Room.prototype.onHeckle.call(r, maya, 2);
  assert.equal(r.sent.length, 2, 'allowed again after the cooldown');
  const play = fakeRoom('play');
  Room.prototype.onHeckle.call(play, { id: 'luke' }, 0);
  assert.equal(play.sent.length, 0, 'not during a game');
  const bribing = fakeRoom('producer');
  Room.prototype.onHeckle.call(bribing, { id: 'luke' }, 1);
  assert.equal(bribing.sent.length, 1, 'allowed while the star picks a bribe');
});

test('heckles: the protocol only accepts the canned lines', () => {
  assert.ok(parseClientMsg(JSON.stringify({ t: 'heckle', i: 0 })).ok);
  assert.ok(parseClientMsg(JSON.stringify({ t: 'heckle', i: HECKLES.length - 1 })).ok);
  assert.ok(!parseClientMsg(JSON.stringify({ t: 'heckle', i: HECKLES.length })).ok);
  assert.ok(!parseClientMsg(JSON.stringify({ t: 'heckle', text: 'anything I want' })).ok);
});
