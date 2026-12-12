// Anything Goes Arena: item safety, interpretation, normalisation, and the
// authoritative combat rules (one hit per action, armor cycle, timeout
// boundary, respawn, scoring) plus a bot balance simulation.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ArenaGame } from '../server/games/arena.js';
import { screenItem, interpretItem, sanitizeBlueprint, statsFor, FAMILIES, PICKS, bossNumbers, challengerPoints, bossPoints, ARENA, dirOf } from '../shared/arena.js';

process.env.BVE_AI = '0'; // tests never call a provider

function fakeRoom(ids, phase = 'equip') {
  const events = [];
  const sent = [];
  const room = {
    players: new Map(ids.map((id) => [id, { id, connected: true }])),
    phase: { name: phase },
    events,
    sent,
    game: null,
    advanced: 0,
    sendTo(p, msg) {
      sent.push({ to: p.id, msg });
    },
    broadcastEvent(ev) {
      events.push(ev);
    },
    advance() {
      this.advanced += 1;
    },
  };
  return room;
}

function makeGame(n = 4, opts = {}) {
  const ids = Array.from({ length: n }, (_, i) => (i === 0 ? 'star' : `p${i}`));
  const room = fakeRoom(ids);
  const g = new ArenaGame(room, { roster: ids, seed: opts.seed ?? 42, starId: 'star', fast: false });
  room.game = g;
  return { g, room, ids };
}

function lockWith(g, items) {
  g.players.forEach((p, i) => {
    p.bp = interpretItem(items[i % items.length]);
    p.locked = true;
  });
  g.lockAll();
}

test('family-safe filter blocks the obvious and allows cartoon slapstick', () => {
  for (const bad of ['gun', 'a real gun', 'knife', 'beer', 'b33r', 'f u c k', 'shit stick', 'bomb', 'weed', 'cocaine', 'nazi flag', 'http://x.com', '', '  ', '!!']) {
    assert.equal(screenItem(bad).ok, false, `should block: ${bad}`);
  }
  for (const ok of ['water gun', 'angry goose', 'toilet paper', 'frying pan', 'bath bomb', 'cosmic gauntlet', 'shopping cart', 'sword', 'pillow', 'bass guitar', 'shell', 'spicy taco']) {
    assert.equal(screenItem(ok).ok, true, `should allow: ${ok}`);
  }
});

test('known items map to the right behaviours and verbs', () => {
  const expect = {
    'toilet paper': ['tether', 'WRAP', 'roll'],
    'giant frying pan': ['melee', 'BONK', 'pan'],
    'angry goose': ['companion', 'RELEASE', 'goose'],
    sword: ['melee', 'SLICE', 'sword'],
    'shopping cart': ['dash', 'RAM', 'cart'],
    'cosmic gauntlet': ['pulse', 'SNAP', 'gauntlet'],
    'water balloon': ['projectile', 'SPLASH', 'ball'],
    'trash can lid': ['shield', 'BASH', 'shield'],
    magnet: ['pull', 'YANK', 'magnet'],
    'super soaker': ['spray', 'SPRAY', 'blaster'],
  };
  for (const [text, [family, verb, shape]] of Object.entries(expect)) {
    const bp = interpretItem(text);
    assert.equal(bp.family, family, text);
    assert.equal(bp.verb, verb, text);
    assert.equal(bp.shape, shape, text);
  }
  assert.equal(interpretItem('toilet paper').article, 'toilet paper');
  assert.equal(interpretItem('angry goose').article, 'an angry goose');
  assert.equal(interpretItem('giant frying pan').scale, 5);
  // unknown ideas still get a deterministic, valid blueprint
  const a = interpretItem('the concept of tuesday');
  const b = interpretItem('the concept of tuesday');
  assert.deepEqual(a, b);
  assert.ok(FAMILIES[a.family]);
  assert.equal(a.name, 'concept of tuesday');
  for (const pick of PICKS) assert.equal(screenItem(pick).ok, true, pick);
});

test('model output is bounded: names, numbers, parts and verbs are sanitised', () => {
  const evil = sanitizeBlueprint({
    name: '<script>alert(1)</script> Mega Sword of Doom!!!!!',
    family: 'nuke',
    shape: 'death-star',
    verb: 'OBLITERATE EVERYONE',
    palette: ['red', '#12345', '#ABCDEF'],
    scale: 99,
    heft: -4,
    reach: 7,
    damage: 99999,
    parts: Array.from({ length: 20 }, () => ({ prim: 'tesseract', c: 9, x: 50, y: -50, z: 0, sx: 30, sy: 0, sz: 1, rx: 99, ry: 0, rz: 0 })),
  });
  assert.equal(evil.family, 'melee');
  assert.ok(!/[<>]/.test(evil.name));
  assert.ok(evil.name.length <= 22);
  assert.equal(evil.verb.length <= 9, true);
  assert.equal(evil.palette[0], '#FF6B57');
  assert.equal(evil.palette[2], '#ABCDEF');
  assert.equal(evil.scale, 5);
  assert.equal(evil.heft, 1);
  assert.equal(evil.reach, 3);
  assert.equal(evil.damage, undefined);
  assert.equal(evil.parts.length, 8);
  for (const p of evil.parts) {
    assert.equal(p.prim, 'box');
    assert.ok(p.x <= 0.5 && p.y >= -0.2 && p.sx <= 0.7 && p.sy >= 0.02 && Math.abs(p.rx) <= 3.2);
  }
});

test('no item is strictly better: sustained output stays in a narrow band', () => {
  const words = ['sword', 'giant frying pan', 'tiny sword', 'angry goose', 'cosmic gauntlet', 'toilet paper', 'magnet', 'shopping cart', 'trash can lid', 'super soaker', 'water balloon', 'pool noodle', 'giant sledgehammer', 'the infinity gauntlet of ultimate power'];
  for (const w of words) {
    const st = statsFor(interpretItem(w));
    const dps = (st.dmg * st.count) / (st.cd / 1000);
    assert.ok(dps <= 18, `${w}: ${dps.toFixed(1)} dps too high`);
    assert.ok(dps >= 5, `${w}: ${dps.toFixed(1)} dps too low`);
    assert.ok(st.dmg <= 40, `${w}: single hit ${st.dmg}`);
  }
  // the star's version is stronger, but the same rules
  const pan = interpretItem('frying pan');
  assert.ok(statsFor(pan, true).dmg > statsFor(pan).dmg);
});

test('boss health and plot armor scale with the number of challengers', () => {
  const a = bossNumbers(3);
  const b = bossNumbers(11);
  assert.ok(b.hp > a.hp * 2.5);
  assert.ok(b.armor > a.armor);
});

test('equip: rejects bad items, previews good ones privately, locks, auto-fills the rest', () => {
  const { g, room } = makeGame(4);
  g.onItemMsg('p1', { t: 'item', text: 'a gun' });
  const rej = room.sent.find((s) => s.to === 'p1' && s.msg.e === 'ar_item');
  assert.equal(rej.msg.ok, false);
  assert.match(rej.msg.msg, /producers rejected this equipment/);
  g.players[1].itemAt = 0; // skip the per-player rate limit
  g.onItemMsg('p1', { t: 'item', text: 'angry goose' });
  const ok = room.sent.filter((s) => s.to === 'p1' && s.msg.e === 'ar_item').pop();
  assert.equal(ok.msg.ok, true);
  assert.equal(ok.msg.bp.family, 'companion');
  assert.ok(ok.msg.desc.includes('buddy'));
  // only the owner received the preview
  assert.ok(!room.sent.some((s) => s.to !== 'p1' && s.msg.e === 'ar_item'));
  // other players cannot see unlocked items in the init payload
  assert.equal(g.initFor('p2').players[1].bp, null);
  g.onItemMsg('p1', { t: 'itemLock' });
  assert.ok(room.events.some((e) => e.e === 'ar_lock' && e.id === 'p1'));
  g.lockAll();
  for (const p of g.players) {
    assert.ok(p.locked && p.bp && p.st, p.id);
  }
  assert.equal(g.players[1].bp.family, 'companion');
  assert.equal(g.initFor('p2').players[1].bp.family, 'companion');
});

test('all players locking in ends the equip window early', async () => {
  const { g, room, ids } = makeGame(3);
  for (const id of ids) {
    g.onItemMsg(id, { t: 'itemPick', key: 'sword' });
    g.onItemMsg(id, { t: 'itemLock' });
  }
  await new Promise((r) => setTimeout(r, 1000));
  assert.equal(room.advanced, 1);
});

function setup(n = 4, items = ['sword']) {
  const { g, room, ids } = makeGame(n);
  lockWith(g, items);
  g.begin(1000);
  room.phase.name = 'play';
  g.present = new Set(ids);
  return { g, room, ids };
}

function placeNextToBoss(g, p, dist = 1.4) {
  const b = g.boss;
  b.x = 0;
  b.y = 0;
  p.x = 0;
  p.y = -dist;
  p.face = 0; // facing +y, toward the boss
}

test('melee: one press, one hit; spamming during the cooldown does nothing', () => {
  const { g, room } = setup(4, ['sword']);
  const p = g.players[1];
  placeNextToBoss(g, p);
  let now = 1000 + 500;
  g.tick(now);
  for (let i = 0; i < 25; i++) g.input('p1', { k: 'act' }, now + i * 10);
  for (let k = 0; k < 20; k++) {
    now += 33;
    g.tick(now);
  }
  const acts = room.events.filter((e) => e.e === 'ar_act' && e.i === 1);
  const hits = room.events.filter((e) => e.e === 'ar_hit' && e.by === 1);
  assert.equal(acts.length, 1);
  assert.equal(hits.length, 1);
  assert.equal(hits[0].armor, 1); // plot armor took it
  assert.ok(g.boss.armor < g.boss.armorMax);
  assert.equal(g.boss.hp, g.boss.maxHp);
});

test('the star cleaves at most two challengers per swing, the second for less', () => {
  const { g, room } = setup(5, ['sword']);
  const b = g.boss;
  b.x = 0;
  b.y = 0;
  b.face = 0;
  // three challengers lined up in front of the star, at slightly different distances
  [1, 2, 3].forEach((i, k) => {
    const p = g.players[i];
    p.x = (k - 1) * 0.55;
    p.y = 1.15 + k * 0.08;
    p.hp = ARENA.hp;
  });
  g.T = 4000;
  g.arcHit(b, 0, b.st.range, b.st.arc, 4000);
  const hits = room.events.filter((e) => e.e === 'ar_hit' && e.by === b.idx);
  assert.equal(hits.length, 2);
  const [first, second] = hits;
  assert.ok(second.d < first.d, 'the second target takes reduced damage');
  assert.equal(second.d, Math.round(b.st.dmg * ARENA.bossCleave[1]));
});

test('projectiles hit once and disappear', () => {
  const { g, room } = setup(3, ['water balloon']);
  const p = g.players[1];
  placeNextToBoss(g, p, 4);
  let now = 1500;
  g.tick(now);
  g.input('p1', { k: 'act' }, now);
  for (let k = 0; k < 40; k++) {
    now += 33;
    g.tick(now);
  }
  assert.equal(room.events.filter((e) => e.e === 'ar_shot').length, 1);
  assert.equal(room.events.filter((e) => e.e === 'ar_hit' && e.by === 1).length, 1);
  assert.equal(g.projectiles.length, 0);
});

test('plot armor: breaking it opens a vulnerable window, then it regrows', () => {
  const { g, room } = setup(4, ['sword']);
  const b = g.boss;
  const p = g.players[1];
  g.T = 2000;
  g.hurt(b, p, b.armorMax + 5, { x: 0, y: 0 }, 2000, 'metal');
  assert.equal(b.armorState, 'vuln');
  assert.equal(b.hp, b.maxHp); // overflow does not spill into health
  assert.ok(room.events.some((e) => e.e === 'ar_armor' && e.s === 'broken'));
  g.hurt(b, p, 10, { x: 0, y: 0 }, 2100, 'metal');
  assert.equal(b.hp, b.maxHp - 10 * ARENA.vulnDmgMul);
  g.stepArmor(2000 + ARENA.vulnMs + 1);
  assert.equal(b.armorState, 'regrow');
  g.stepArmor(2000 + ARENA.vulnMs + ARENA.regrowMs + 2);
  assert.equal(b.armorState, 'up');
  assert.equal(b.armor, b.armorMax);
});

test('plot armor wears out on its own so there is always a window', () => {
  const { g } = setup(4, ['sword']);
  g.stepArmor(ARENA.armorUpMaxMs + 10);
  assert.equal(g.boss.armorState, 'vuln');
});

test('a final hit landing exactly on the buzzer counts; one after it never resolves', () => {
  const { g, room } = setup(4, ['sword']);
  const b = g.boss;
  const p = g.players[1];
  placeNextToBoss(g, p);
  b.armorState = 'vuln';
  b.armorUntil = 1e9;
  b.hp = 3;
  const dur = g.duration * 1000;
  g.T = dur - 50;
  g.pending.push({ who: 1, at: dur, kind: 'melee', face: 0 });
  g.pending.push({ who: 2, at: dur + 1, kind: 'melee', face: 0 });
  g.tick(1000 + dur + 500); // the server clock overshoots; the game clock clamps
  assert.equal(g.defeated, true);
  assert.equal(g.finalHit, 'p1');
  assert.equal(room.events.filter((e) => e.e === 'ar_defeat').length, 1);
  const res = g.results();
  assert.equal(res.highlights.defeated, true);
  assert.equal(res.highlights.finalHit, 'p1');
  assert.ok(res.entries.find((e) => e.id === 'p1').meta.label.includes('final hit'));
  // nobody else can be hit after the defeat
  const before = room.events.length;
  g.hurt(g.players[2], b, 50, { x: 0, y: 0 }, dur, 'metal');
  assert.equal(room.events.length, before);
});

test('knocked-out challengers respawn after a short wait with brief protection', () => {
  const { g, room } = setup(4, ['sword']);
  const p = g.players[2];
  g.T = 5000;
  g.hurt(p, g.boss, 500, { x: 0, y: 0 }, 5000, 'metal');
  assert.equal(p.alive, false);
  assert.equal(g.boss.kos, 1);
  g.stepRespawns(5000 + ARENA.respawnMs - 1);
  assert.equal(p.alive, false);
  g.stepRespawns(5000 + ARENA.respawnMs);
  assert.equal(p.alive, true);
  assert.equal(p.hp, ARENA.hp);
  assert.ok(room.events.some((e) => e.e === 'ar_spawn' && e.i === 2));
  const hp = p.hp;
  g.hurt(p, g.boss, 20, { x: 0, y: 0 }, 5000 + ARENA.respawnMs + 100, 'metal');
  assert.equal(p.hp, hp); // spawn protection
});

test('crowd control on the star is capped and has a cooldown', () => {
  const { g } = setup(4, ['toilet paper']);
  const b = g.boss;
  const p = g.players[1];
  b.armorState = 'vuln';
  b.armorUntil = 1e9;
  g.hurt(b, p, 5, { x: 0, y: 0 }, 3000, 'paper', { slow: { mul: 0.2, ms: 5000 } });
  assert.ok(b.slowMul >= 0.7);
  assert.ok(b.slowUntil - 3000 <= 1000);
  const until = b.slowUntil;
  g.hurt(b, p, 5, { x: 0, y: 0 }, 3300, 'paper', { slow: { mul: 0.2, ms: 5000 } });
  assert.equal(b.slowUntil, until); // immune window
});

test('clients cannot move faster, hit harder or act for someone else', () => {
  const { g } = setup(3, ['sword']);
  const p = g.players[1];
  p.x = 0;
  p.y = -6;
  g.input('p1', { k: 'mv', x: 50, y: 0 }, 1500);
  assert.ok(Math.hypot(p.mvx, p.mvy) <= 1.0001);
  let now = 1500;
  g.tick(now);
  const x0 = p.x;
  for (let k = 0; k < 30; k++) {
    now += 33;
    g.tick(now);
  }
  const speed = (p.x - x0) / ((30 * 33) / 1000);
  assert.ok(speed <= ARENA.speed * 1.05, `speed ${speed}`);
  // unknown ids and messages do nothing
  g.input('nobody', { k: 'act' }, now);
  g.input('p1', { k: 'dmg', a: 9999 }, now);
  assert.equal(g.boss.hp, g.boss.maxHp);
});

test('scoring: capped, absent players get nothing, the star earns for surviving', () => {
  const pool = 1000;
  assert.equal(challengerPoints({ dmg: 99999, armorDmg: 0, finalHit: true, assist: true, defeated: true, landed: true, active: true }, pool, 3), 1000);
  assert.equal(challengerPoints({ dmg: 0, armorDmg: 0, active: false }, pool, 3), 0);
  assert.equal(challengerPoints({ dmg: 0, armorDmg: 0, active: true }, pool, 3), 200);
  assert.ok(bossPoints({ defeated: false, hpFrac: 1, kos: 4, active: true }, 60000) >= 800);
  assert.ok(bossPoints({ defeated: true, defeatedAtMs: 20000, kos: 0, active: true }, 60000) < 400);
  const { g, ids } = setup(4, ['sword']);
  g.present = new Set(ids.filter((id) => id !== 'p3'));
  const res = g.results();
  assert.equal(res.kind, 'direct');
  assert.equal(res.entries.find((e) => e.id === 'p3').valid, false);
  assert.ok(res.absent.includes('p3'));
});

// ───── balance simulation: simple bots on the real server rules ─────
function simulate(n, seed, skill, items) {
  const { g, ids } = makeGame(n, { seed });
  lockWith(g, items);
  let now = 10_000;
  g.begin(now);
  g.room.phase.name = 'play';
  g.present = new Set(ids);
  let rnd = seed;
  const rand = () => ((rnd = (rnd * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  while (!g.isDone(now)) {
    now += 33;
    // challengers: approach to their range, attack when it makes sense
    for (const p of g.players) {
      if (p.boss || !p.alive) continue;
      const b = g.boss;
      const dx = b.x - p.x;
      const dy = b.y - p.y;
      const d = Math.hypot(dx, dy);
      const want = p.st.family === 'melee' || p.st.family === 'shield' || p.st.family === 'dash' || p.st.family === 'pulse' ? p.st.range * 0.8 + 0.8 : Math.min(p.st.range * 0.7, 6);
      const lazy = rand() > skill;
      if (lazy) g.input(p.id, { k: 'mv', x: rand() - 0.5, y: rand() - 0.5 }, now);
      else if (d > want) g.input(p.id, { k: 'mv', x: dx / d, y: dy / d }, now);
      else g.input(p.id, { k: 'mv', x: -dy / d * 0.6, y: dx / d * 0.6 }, now); // circle-strafe
      if (!lazy && d < want + 1.2 && rand() < 0.5) g.input(p.id, { k: 'act' }, now);
    }
    // boss: chase the nearest challenger, boost, attack
    g.botBoss(g.boss, g.nowMs(now));
    if (rand() < 0.02) g.tryBoost(g.boss, g.nowMs(now));
    g.tick(now);
  }
  return { defeated: g.defeated, at: g.defeatedAt, hpLeft: g.boss.hp / g.boss.maxHp, kos: g.boss.kos, res: g.results() };
}

test('balance: the star is beatable by a coordinated group but not by a sleepy one', () => {
  const mix = ['sword', 'angry goose', 'toilet paper', 'frying pan', 'water balloon', 'shopping cart', 'cosmic gauntlet', 'super soaker', 'magnet', 'trash can lid'];
  const rows = [];
  for (const n of [4, 5, 8, 12]) {
    let wins = 0;
    let lazyWins = 0;
    const times = [];
    for (let s = 1; s <= 6; s++) {
      const good = simulate(n, s * 7919 + n, 0.85, mix);
      if (good.defeated) {
        wins += 1;
        times.push(Math.round(good.at / 1000));
      }
      const lazy = simulate(n, s * 104729 + n, 0.25, mix);
      if (lazy.defeated) lazyWins += 1;
      for (const e of good.res.entries) assert.ok(e.score >= 0 && e.score <= 1000);
    }
    rows.push({ players: n, goodWins: `${wins}/6`, defeatAt: times.join(','), lazyWins: `${lazyWins}/6` });
    assert.ok(wins >= 3, `${n} players: good bots won only ${wins}/6`);
    assert.ok(lazyWins <= 3, `${n} players: lazy bots won ${lazyWins}/6`);
    if (times.length) assert.ok(Math.min(...times) >= 18, `${n} players: defeated too fast (${times})`);
  }
  console.log('arena balance (bot sim):', JSON.stringify(rows));
});
