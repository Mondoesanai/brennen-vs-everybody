// Pack for Disaster — authoritative. Every team has ONE matter-js world that
// all of its members touch. Grabs are single-owner constraints with bounded
// stiffness; the rotating Tilt Captain steers one shared gravity vector.
import Matter from 'matter-js';
import { GAMES } from '../../shared/games.js';
import { PACK, itemsFor, inBag, gravityFor, wrapAngle, MAX_VALUE } from '../../shared/pack.js';
import { makeRng } from '../../shared/rng.js';

const { Engine, Bodies, Body, Composite, Constraint, Vertices } = Matter;
const STEP = 1000 / 60;
// How far (world px) outside an object's box a press still grabs it. Phones show
// the pile small, so a thumb that lands next to the flashlight still gets it.
const GRAB_PAD = 48;

export class PackGame {
  constructor(room, { roster, groups, seed, deal, starId, fast }) {
    this.room = room;
    this.roster = roster;
    this.deal = deal;
    this.starId = starId;
    this.duration = fast ? 15 : GAMES.pack.duration;
    this.snapHz = 20;
    this.startAt = null;
    this.present = new Set();
    const teamsIds = (groups || [roster]).map((g) => g.filter((id) => roster.includes(id))).filter((g) => g.length);
    for (const id of roster) if (!teamsIds.some((g) => g.includes(id))) teamsIds.push([id]);
    this.teams = teamsIds.map((ids, ti) => this.makeTeam(ids, ti, seed));
  }

  makeTeam(ids, ti, seed) {
    const engine = Engine.create({ enableSleeping: false, positionIterations: 10, velocityIterations: 8 });
    engine.gravity.x = 0;
    engine.gravity.y = PACK.gravity;
    engine.gravity.scale = 0.001;
    const world = engine.world;
    const { W, H, wallT: T, chute, bag } = PACK;
    const wall = (x, y, w, h) => Bodies.rectangle(x, y, w, h, { isStatic: true, friction: 0.5, label: 'wall' });
    const statics = [
      wall(W / 2, H + T / 2, W + T * 2, T), // floor
      wall(W / 2, -T / 2, W + T * 2, T), // ceiling
      wall(-T / 2, (chute.y0 - T) / 2, T, chute.y0 + T), // left, above the chute
      wall(W + T / 2, (chute.y0 - T) / 2, T, chute.y0 + T), // right, above the chute
    ];
    // below each chute: a wall whose top slopes outward so nothing can rest in the gap
    const lowL = Vertices.create([{ x: 0, y: chute.y1 }, { x: 0, y: H + T }, { x: -T, y: H + T }, { x: -T, y: chute.y1 + 34 }]);
    const lowR = Vertices.create([{ x: W, y: chute.y1 }, { x: W + T, y: chute.y1 + 34 }, { x: W + T, y: H + T }, { x: W, y: H + T }]);
    for (const v of [lowL, lowR]) {
      const c = Vertices.centre(v);
      statics.push(Bodies.fromVertices(c.x, c.y, [v], { isStatic: true, friction: 0.2, label: 'wall' }));
    }
    // the suitcase: an open box fixed near the top
    const bw = bag.x1 - bag.x0;
    statics.push(
      wall((bag.x0 + bag.x1) / 2, bag.y1 + bag.t / 2, bw + bag.t * 2, bag.t),
      wall(bag.x0 - bag.t / 2, (bag.y0 + bag.y1 + bag.t) / 2, bag.t, bag.y1 - bag.y0 + bag.t),
      wall(bag.x1 + bag.t / 2, (bag.y0 + bag.y1 + bag.t) / 2, bag.t, bag.y1 - bag.y0 + bag.t),
    );
    Composite.add(world, statics);

    const trio = ids.length >= 3;
    const rng = makeRng((seed ^ 0x9ac4) >>> 0);
    const defs = itemsFor(trio);
    const order = rng.shuffle(defs.map((d, i) => i));
    const items = defs.map((d, i) => ({ i, def: d, body: null, holder: null, lastHolder: null, packed: false, stableSince: null, lost: false, everPacked: false }));
    // drop the pile in from above the floor, biggest pieces near the bottom
    order.sort((a, b) => size(defs[b]) - size(defs[a]));
    let y = H - 70;
    let row = [];
    const place = () => {
      const totalW = row.reduce((a, k) => a + width(defs[k]) + 10, 0);
      let x = W / 2 - totalW / 2 + rng.range(-18, 18);
      const rowH = Math.max(...row.map((k) => height(defs[k])));
      for (const k of row) {
        const d = defs[k];
        const bx = x + width(d) / 2;
        const opts = { density: d.density, friction: 0.62, frictionStatic: 0.9, frictionAir: 0.012, restitution: d.shape === 'circle' ? 0.18 : 0.06, label: d.kind };
        const body = d.shape === 'circle' ? Bodies.circle(bx, y - rowH / 2, d.r, opts) : Bodies.rectangle(bx, y - rowH / 2, d.w, d.h, { ...opts, chamfer: { radius: d.chamfer ?? 6 } });
        Body.setAngle(body, rng.range(-0.25, 0.25));
        items[k].body = body;
        x += width(d) + 10;
      }
      y -= rowH + 12;
      row = [];
    };
    for (const k of order) {
      const rowW = row.reduce((a, j) => a + width(defs[j]) + 10, 0);
      if (row.length && rowW + width(defs[k]) > W - 90) place();
      row.push(k);
    }
    if (row.length) place();
    Composite.add(world, items.map((it) => it.body));
    // settle the pile before anyone sees it
    for (let i = 0; i < 150; i++) Engine.update(engine, STEP);
    for (const it of items) Body.setVelocity(it.body, { x: 0, y: 0 });
    return {
      key: `t${ti}`,
      ti,
      ids,
      trio,
      engine,
      items,
      holds: {},
      angle: 0,
      target: 0,
      acc: 0,
      lost: 0,
      events: [],
      captain: ids[0],
      captainSeg: -1,
      lastTiltAt: {},
    };
  }

  teamOf(id) {
    return this.teams.find((t) => t.ids.includes(id));
  }

  connected(id) {
    return Boolean(this.room.players.get(id)?.connected);
  }

  initFor(id) {
    const t = this.teamOf(id);
    return {
      duration: this.duration,
      startAt: this.startAt,
      team: t ? t.ids : [],
      teams: this.teams.map((x) => x.ids),
      trio: Boolean(t?.trio),
      starId: this.starId,
      items: t ? t.items.map((it) => ({ i: it.i, ...it.def })) : [],
      // only the deal recipient sees the portrait marked as their job
      dealPortrait: Boolean(this.deal && this.deal.recipientId === id && this.deal.predicate === 'pack_portrait'),
    };
  }

  begin(now) {
    this.startAt = now;
    this.lastNow = now;
  }

  ms(now) {
    return this.startAt != null ? now - this.startAt : 0;
  }

  teamEvent(t, ev) {
    for (const id of t.ids) {
      const p = this.room.players.get(id);
      if (p) this.room.sendTo(p, { t: 'ev', ...ev, team: t.key });
    }
  }

  input(id, msg, now) {
    const t = this.teamOf(id);
    if (!t) return;
    this.present.add(id);
    const clampX = (x) => Math.max(6, Math.min(PACK.W - 6, Number.isFinite(x) ? x : PACK.W / 2));
    const clampY = (y) => Math.max(6, Math.min(PACK.H - 6, Number.isFinite(y) ? y : PACK.H / 2));
    switch (msg.k) {
      case 'grab': {
        this.release(t, id);
        const it = t.items[msg.id];
        if (!it || it.lost || it.holder) {
          if (it?.holder && it.holder !== id) this.room.sendTo(this.room.players.get(id), { t: 'ev', e: 'pk_taken', item: it.i, by: it.holder, team: t.key });
          return;
        }
        const x = clampX(msg.x);
        const y = clampY(msg.y);
        const b = it.body;
        // the pointer must actually be on (or right next to) the object
        const near = Matter.Bounds.contains(padBounds(b.bounds, GRAB_PAD), { x, y });
        if (!near) return;
        // grab point in the body's frame, clamped inside its outline
        const off = { x: Math.max(b.bounds.min.x, Math.min(b.bounds.max.x, x)) - b.position.x, y: Math.max(b.bounds.min.y, Math.min(b.bounds.max.y, y)) - b.position.y };
        const stiff = Math.max(0.045, Math.min(0.22, PACK.dragStiff * Math.sqrt(3 / b.mass)));
        const c = Constraint.create({ pointA: { x, y }, bodyB: b, pointB: off, stiffness: stiff, damping: 0.08, length: 0 });
        Composite.add(t.engine.world, c);
        it.holder = id;
        it.stableSince = null;
        it.packed = false;
        t.holds[id] = { it, c };
        this.teamEvent(t, { e: 'pk_grab', item: it.i, by: id });
        break;
      }
      case 'drag': {
        const h = t.holds[id];
        if (!h) return;
        h.c.pointA = { x: clampX(msg.x), y: clampY(msg.y) };
        break;
      }
      case 'drop':
        this.release(t, id);
        break;
      case 'tilt': {
        if (t.captain !== id || this.inHandover(now)) return;
        if (!Number.isFinite(msg.a)) return;
        t.target = wrapAngle(msg.a);
        break;
      }
      default:
    }
  }

  release(t, id) {
    const h = t.holds[id];
    if (!h) return;
    Composite.remove(t.engine.world, h.c);
    const b = h.it.body;
    // a fling keeps its momentum, up to a cap
    const sp = Math.hypot(b.velocity.x, b.velocity.y);
    if (sp > PACK.throwMax) Body.setVelocity(b, { x: (b.velocity.x / sp) * PACK.throwMax, y: (b.velocity.y / sp) * PACK.throwMax });
    h.it.holder = null;
    h.it.lastHolder = id;
    delete t.holds[id];
    this.teamEvent(t, { e: 'pk_drop', item: h.it.i, by: id });
  }

  inHandover(now) {
    const ms = this.ms(now);
    return ms % PACK.captainMs > PACK.captainMs - PACK.handoverMs;
  }

  updateCaptain(t, ms) {
    const seg = Math.floor(ms / PACK.captainMs);
    if (seg === t.captainSeg && this.connected(t.captain)) return;
    const live = t.ids.filter((id) => this.connected(id));
    if (!live.length) return;
    const next = live[seg % live.length];
    t.captainSeg = seg;
    if (next !== t.captain) {
      t.captain = next;
      t.target = t.angle; // the new captain picks up where the last one left it
      this.teamEvent(t, { e: 'pk_captain', id: next });
    }
  }

  tick(now) {
    const ms = this.ms(now);
    const dt = Math.min(0.1, Math.max(0, (now - (this.lastNow ?? now)) / 1000));
    this.lastNow = now;
    for (const id of this.roster) if (this.connected(id)) this.present.add(id);
    for (const t of this.teams) {
      this.updateCaptain(t, ms);
      // hands of players who dropped are released by the server
      for (const id of Object.keys(t.holds)) if (!this.connected(id)) this.release(t, id);
      // shared gravity turns toward the captain's angle at a bounded rate
      const d = wrapAngle(t.target - t.angle);
      const maxStep = PACK.tiltRate * dt;
      t.angle = wrapAngle(t.angle + Math.max(-maxStep, Math.min(maxStep, d)));
      const g = gravityFor(t.angle);
      t.engine.gravity.x = g.x;
      t.engine.gravity.y = g.y;
      t.acc += dt * 1000;
      let n = 0;
      while (t.acc >= STEP && n < 4) {
        Engine.update(t.engine, STEP);
        this.capSpeeds(t);
        t.acc -= STEP;
        n++;
      }
      if (n === 4) t.acc = 0;
      this.judge(t, ms);
    }
  }

  capSpeeds(t) {
    for (const it of t.items) {
      if (it.lost) continue;
      const v = it.body.velocity;
      const sp = Math.hypot(v.x, v.y);
      if (sp > 30) Body.setVelocity(it.body, { x: (v.x / sp) * 30, y: (v.y / sp) * 30 });
      if (Math.abs(it.body.angularVelocity) > 0.5) Body.setAngularVelocity(it.body, Math.sign(it.body.angularVelocity) * 0.5);
    }
  }

  judge(t, ms) {
    const { W, H, lostMargin } = PACK;
    for (const it of t.items) {
      if (it.lost) continue;
      const { x, y } = it.body.position;
      if (x < -lostMargin || x > W + lostMargin || y > H + 120 || y < -120) {
        if (it.holder) this.release(t, it.holder);
        it.lost = true;
        it.packed = false;
        t.lost += 1;
        Composite.remove(t.engine.world, it.body);
        this.teamEvent(t, { e: 'pk_lost', item: it.i, side: x < W / 2 ? 'l' : 'r' });
        continue;
      }
      const inside = !it.holder && inBag(x, y);
      if (inside && it.body.speed < PACK.stableSpeed) {
        it.stableSince ??= ms;
        if (!it.packed && ms - it.stableSince >= PACK.stableMs) {
          it.packed = true;
          it.everPacked = true;
          this.teamEvent(t, { e: 'pk_packed', item: it.i, by: it.lastHolder });
        }
      } else if (!inside) {
        if (it.packed) this.teamEvent(t, { e: 'pk_unpacked', item: it.i });
        it.packed = false;
        it.stableSince = null;
      }
      // inside but moving: keep the packed flag until it actually leaves
    }
  }

  packedValue(t) {
    return t.items.reduce((a, it) => a + (it.packed && !it.lost ? it.def.value : 0), 0);
  }

  score(t) {
    return this.packedValue(t) - t.lost * PACK.lostPenalty;
  }

  isDone(now) {
    if (this.ms(now) >= this.duration * 1000) return true;
    return this.teams.every((t) => !t.ids.some((id) => this.connected(id)));
  }

  /**
   * The TV's live board. Public facts only: each team's score and how many
   * things sit in its suitcase (both on every phone's board), and how many
   * fell out a side hole. Never WHICH items are packed (the portrait deal).
   * Ranked exactly like results(): score, then fewer lost.
   */
  liveBoard(now) {
    if (!this.teams.length) return null;
    const ms = this.ms(now);
    // display-only memory of when each team last lost something, so the
    // callout stays up long enough to read across the room
    this.lbLost ??= new Map();
    for (const t of this.teams) {
      const seen = this.lbLost.get(t.key);
      if (!seen) this.lbLost.set(t.key, { n: t.lost, at: -1e9 });
      else if (t.lost > seen.n) this.lbLost.set(t.key, { n: t.lost, at: ms });
    }
    const order = this.teams.map((t) => ({ t, score: this.score(t), n: t.items.filter((it) => it.packed && !it.lost).length })).sort((a, b) => b.score - a.score || a.t.lost - b.t.lost);
    const rows = order.map(({ t, score, n }) => ({
      ids: t.ids,
      text: `BAG ${score.toLocaleString('en-US')}`, // the same number the phones show
      pct: Math.max(0, Math.min(1, score / MAX_VALUE)),
      tag: t.lost ? `${t.lost} LOST` : '',
    }));
    const are = (ids) => (ids.length > 1 ? 'ARE' : 'IS');
    let callout = null;
    const drop = this.teams.filter((t) => ms - (this.lbLost.get(t.key)?.at ?? -1e9) < 2500).sort((a, b) => this.lbLost.get(b.key).at - this.lbLost.get(a.key).at)[0];
    // display-only memory of tilt hand-offs: the room hears who just got the tilt
    this.lbCap ??= new Map();
    for (const t of this.teams) {
      const c = this.lbCap.get(t.key);
      if (!c) this.lbCap.set(t.key, { id: t.captain, at: -1e9 });
      else if (c.id !== t.captain) this.lbCap.set(t.key, { id: t.captain, at: ms });
    }
    const handoff = this.teams.filter((t) => t.captain && ms - this.lbCap.get(t.key).at < 2500)[0];
    const flipped = this.teams.filter((t) => t.captain && Math.abs(t.angle) > 2.2)[0];
    if (drop) callout = { ids: drop.ids, text: 'LOST ONE OUT THE SIDE!' };
    else if (flipped) callout = { ids: [flipped.captain], text: 'TURNED THE ROOM UPSIDE DOWN!' };
    else if (handoff) callout = { ids: [handoff.captain], text: 'GOT THE TILT!' };
    else if (order.length > 1 && order[0].score > 0 && order[0].score > order[1].score) callout = { ids: order[0].t.ids, text: `${are(order[0].t.ids)} IN FRONT!` };
    return { title: 'BEST-PACKED SUITCASE', callout, rows };
  }

  end() {
    // let go of everything; whatever is settled in the bag at the bell counts
    for (const t of this.teams) for (const id of Object.keys(t.holds)) this.release(t, id);
  }

  snapshotFor(id, now) {
    const ms = this.ms(now);
    const t = this.teamOf(id);
    const snap = {
      g: 'pack',
      t: Math.round(ms),
      board: this.teams.map((x) => [x.key, this.score(x), x.items.filter((it) => it.packed).length]),
    };
    if (t) {
      snap.team = {
        key: t.key,
        it: t.items.map((it) => {
          if (it.lost) return [it.i, 0, 0, 0, -1, 2];
          const b = it.body;
          const row = [it.i, Math.round(b.position.x * 10) / 10, Math.round(b.position.y * 10) / 10, Math.round(b.angle * 1000) / 1000, it.holder ? t.ids.indexOf(it.holder) : -1, it.packed ? 1 : 0];
          // where the holder's hand is, so every phone can draw it
          const h = it.holder && t.holds[it.holder];
          if (h) row.push(Math.round(h.c.pointA.x), Math.round(h.c.pointA.y));
          return row;
        }),
        ang: Math.round(t.angle * 1000) / 1000,
        cap: t.captain,
        capEnd: (t.captainSeg + 1) * PACK.captainMs,
        hand: this.inHandover(now) ? 1 : 0,
        val: this.packedValue(t),
        lost: t.lost,
        score: this.score(t),
      };
    }
    return snap;
  }

  results() {
    const absent = this.roster.filter((id) => !this.present.has(id));
    const entries = this.teams.map((t) => {
      const packed = t.items.filter((it) => it.packed && !it.lost);
      return {
        id: t.key,
        score: this.score(t),
        valid: t.ids.some((id) => this.present.has(id)),
        tiebreak: t.lost,
        meta: {
          members: t.ids,
          label: `${packed.length} packed · ${this.packedValue(t)} value${t.lost ? ` · ${t.lost} lost` : ''}`,
          solo: t.ids.length === 1,
        },
      };
    });
    const has = (t, kind) => t.items.some((it) => it.def.kind === kind && it.packed && !it.lost);
    return {
      kind: 'team',
      entries,
      absent,
      highlights: {
        teams: this.teams.map((t) => ({
          ids: t.ids,
          portrait: has(t, 'portrait'),
          food: has(t, 'cooler') || has(t, 'marshmallows'),
          tent: has(t, 'tent'),
          water: has(t, 'water'),
          bowling: has(t, 'bowling'),
          lost: t.lost,
          value: this.packedValue(t),
          packed: t.items.filter((it) => it.packed).map((it) => it.def.kind),
        })),
      },
      events: [],
    };
  }

  dealMet(deal) {
    if (deal.predicate !== 'pack_portrait') return { met: false };
    const t = this.teamOf(deal.recipientId);
    const p = t?.items.find((it) => it.def.portrait);
    if (!p) return { met: false };
    // Packed at the bell AND the recipient was the last to place it.
    return { met: Boolean(p.packed && !p.lost && p.lastHolder === deal.recipientId), detail: { packed: p.packed, by: p.lastHolder } };
  }

  onDisconnect(id) {
    const t = this.teamOf(id);
    if (t) this.release(t, id);
  }

  stop() {
    for (const t of this.teams) Engine.clear(t.engine);
  }
}

function width(d) {
  return d.shape === 'circle' ? d.r * 2 : d.w;
}
function height(d) {
  return d.shape === 'circle' ? d.r * 2 : d.h;
}
function size(d) {
  return width(d) * height(d);
}
function padBounds(b, p) {
  return { min: { x: b.min.x - p, y: b.min.y - p }, max: { x: b.max.x + p, y: b.max.y + p } };
}
