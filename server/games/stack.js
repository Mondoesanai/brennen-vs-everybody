// Stack Your Alibi — authoritative. Every team has ONE matter-js world that
// all of its members touch, exactly like Pack: single-owner grab constraints
// with bounded stiffness, server release on pointer loss or disconnect. At the
// buzzer every hand lets go, the tower gets two seconds to prove it can stand,
// and only then is it measured. Each player also carries a private alibi.
import Matter from 'matter-js';
import { STACK, PROPS, propSize, assignAlibis, alibiHolds, ALIBIS, wrapAngle, fmtMetres } from '../../shared/stack.js';
import { makeRng } from '../../shared/rng.js';

const { Engine, Bodies, Body, Composite, Constraint, Vertices, Events } = Matter;
const STEP = 1000 / 60;
const MEASURE_EVERY = 6; // steps between live tower measurements (10 Hz)

/** Builds one prop's compound body with its origin (prop frame 0,0) at x,y. */
export function makePropBody(def, x, y, extra = {}) {
  const parts = def.parts.map((p) => {
    const px = x + p.x;
    const py = y + p.y;
    if (p.t === 'circle') return Bodies.circle(px, py, p.r);
    if (p.t === 'trap') {
      // convex quad, narrow end up unless flipped; placed by its box centre
      const top = p.flip ? p.w : p.top;
      const bot = p.flip ? p.top : p.w;
      const v = [
        { x: -top / 2, y: -p.h / 2 },
        { x: top / 2, y: -p.h / 2 },
        { x: bot / 2, y: p.h / 2 },
        { x: -bot / 2, y: p.h / 2 },
      ];
      const c = Vertices.centre(v);
      return Bodies.fromVertices(px + c.x, py + c.y, [v]);
    }
    return Bodies.rectangle(px, py, p.w, p.h, p.r ? { chamfer: { radius: p.r } } : {});
  });
  const body = parts.length === 1 ? parts[0] : Body.create({ parts });
  Body.set(body, {
    friction: 0.8,
    frictionStatic: 1.0,
    frictionAir: 0.014,
    restitution: 0.04,
    label: def.kind,
    ...extra,
  });
  Body.setDensity(body, def.density);
  return body;
}

/** Centre of mass in the prop's own frame (what the client offsets its model by). */
export function propCom(def) {
  const b = makePropBody(def, 0, 0);
  return { x: Math.round(b.position.x * 100) / 100, y: Math.round(b.position.y * 100) / 100 };
}
const COMS = Object.fromEntries(PROPS.map((d) => [d.kind, propCom(d)]));

export class StackGame {
  constructor(room, { roster, groups, seed, deal, starId, fast }) {
    this.room = room;
    this.roster = roster;
    this.deal = deal;
    this.starId = starId;
    this.buildSecs = fast ? 15 : STACK.buildSecs;
    this.duration = this.buildSecs + STACK.settleSecs;
    this.snapHz = 20;
    this.startAt = null;
    this.present = new Set();
    this.step = 'build';
    const teamsIds = (groups || [roster]).map((g) => g.filter((id) => roster.includes(id))).filter((g) => g.length);
    for (const id of roster) if (!teamsIds.some((g) => g.includes(id))) teamsIds.push([id]);
    this.teams = teamsIds.map((ids, ti) => this.makeTeam(ids, ti, seed));
    this.alibi = {};
    const rng = makeRng((seed ^ 0x5a11b1) >>> 0);
    for (const t of this.teams) Object.assign(this.alibi, assignAlibis(t.ids, rng));
  }

  makeTeam(ids, ti, seed) {
    const engine = Engine.create({ enableSleeping: false, positionIterations: 12, velocityIterations: 10 });
    engine.gravity.x = 0;
    engine.gravity.y = 1;
    engine.gravity.scale = 0.001;
    const world = engine.world;
    const { W, H, wallT: T, plinth, shelves, shelfT } = STACK;
    const st = (x, y, w, h, label, opts = {}) => Bodies.rectangle(x, y, w, h, { isStatic: true, friction: 0.8, frictionStatic: 1, label, ...opts });
    const statics = [
      st(W / 2, H + T / 2, W + T * 2, T, 'floor'),
      st(W / 2, STACK.ceil - T / 2, W + T * 2, T, 'wall'),
      st(-T / 2, H / 2, T, H + T * 2, 'wall'),
      st(W + T / 2, H / 2, T, H + T * 2, 'wall'),
      st((plinth.x0 + plinth.x1) / 2, (plinth.top + H) / 2, plinth.x1 - plinth.x0, H - plinth.top, 'plinth', { chamfer: { radius: 4 } }),
    ];
    for (const s of shelves) {
      statics.push(st((s.x0 + s.x1) / 2, s.y + shelfT / 2, s.x1 - s.x0, shelfT, 'shelf'));
      // a lip on the open end so round things don't roll off by themselves
      const lx = s.x0 === 0 ? s.x1 - 3 : s.x0 + 3;
      statics.push(st(lx, s.y - 5, 6, 10, 'shelf'));
    }
    Composite.add(world, statics);

    // props on the shelves, seeded; anything that doesn't fit waits on the floor
    const rng = makeRng((seed ^ 0x57ac4) >>> 0);
    // widest first into whichever (seeded) shelf has the most room left
    const order = rng.shuffle(PROPS.map((d, i) => i)).sort((p, q) => propSize(PROPS[q]).w - propSize(PROPS[p]).w);
    const items = PROPS.map((def, i) => ({ i, def, body: null, holder: null, lastHolder: null, releasedAt: 0, broken: false, inTower: false, toucher: null, touchAt: 0 }));
    const slots = rng.shuffle(shelves.map((s) => ({ s, used: 4 })));
    const floorL = { x: 12, y: H };
    const floorR = { x: W - 12, y: H };
    for (const k of order) {
      const def = PROPS[k];
      const sz = propSize(def);
      const fits = slots.filter((q) => q.used + sz.w <= q.s.x1 - q.s.x0 - 4);
      const slot = fits.sort((p, q) => p.used - q.used)[0];
      let x;
      let y;
      if (slot) {
        const fromWall = slot.used + 4 - sz.x0;
        x = slot.s.x0 === 0 ? slot.s.x0 + fromWall : slot.s.x1 - fromWall - (sz.x1 + sz.x0);
        y = slot.s.y - sz.y1 - 1;
        slot.used += sz.w + 6;
      } else {
        const side = floorL.x - 12 <= W - floorR.x - 12 ? floorL : floorR;
        if (side === floorL) {
          x = floorL.x - sz.x0;
          floorL.x += sz.w + 6;
        } else {
          x = floorR.x - sz.x1;
          floorR.x -= sz.w + 6;
        }
        y = H - sz.y1 - 1;
      }
      items[k].body = makePropBody(def, x, y);
      items[k].body.plugin = { item: k };
    }
    Composite.add(world, items.map((it) => it.body));
    for (let i = 0; i < 120; i++) Engine.update(engine, STEP);
    for (const it of items) {
      Body.setVelocity(it.body, { x: 0, y: 0 });
      Body.setAngularVelocity(it.body, 0);
    }
    const t = {
      key: `t${ti}`,
      ti,
      ids,
      trio: ids.length >= 3,
      engine,
      items,
      holds: {},
      acc: 0,
      steps: 0,
      now: 0,
      tower: emptyTower(),
      height: 0,
      best: 0,
      stableSince: null,
      collapses: 0,
      buzzer: null,
      final: null,
      vase: null,
    };
    // impacts: the vase breaks on a hard enough hit; touches are remembered
    Events.on(engine, 'collisionStart', (ev) => {
      if (!this.live) return;
      for (const pair of ev.pairs) this.onImpact(t, pair);
    });
    return t;
  }

  itemOf(t, body) {
    const k = body?.plugin?.item;
    return k != null ? t.items[k] : null;
  }

  onImpact(t, pair) {
    const a = pair.collision.parentA;
    const b = pair.collision.parentB;
    const ia = this.itemOf(t, a);
    const ib = this.itemOf(t, b);
    for (const [it, other, otherIt] of [[ia, b, ib], [ib, a, ia]]) {
      if (!it || !it.def.fragile || it.broken) continue;
      // who touched it: a hand holding the other prop, or a prop they just
      // flung. Blame follows whoever moved into whom: a carried prop that the
      // vase merely fell onto doesn't take it off the hands that dropped it.
      if (otherIt) {
        const by = otherIt.holder || (otherIt.lastHolder && t.now - otherIt.releasedAt < 1000 ? otherIt.lastHolder : null);
        if (by && otherIt.body.speed >= it.body.speed) {
          it.toucher = by;
          it.touchAt = t.now;
        }
      }
      const n = pair.collision.normal;
      const rel = (it.body.velocity.x - other.velocity.x) * n.x + (it.body.velocity.y - other.velocity.y) * n.y;
      const impact = Math.abs(rel);
      if (impact >= STACK.vaseBreak) t.breakPending = { it, impact: Math.round(impact * 10) / 10 };
    }
  }

  teamOf(id) {
    return this.teams.find((t) => t.ids.includes(id));
  }

  connected(id) {
    return Boolean(this.room.players.get(id)?.connected);
  }

  initFor(id) {
    const t = this.teamOf(id);
    const key = this.alibi[id];
    return {
      duration: this.duration,
      buildSecs: this.buildSecs,
      startAt: this.startAt,
      team: t ? t.ids : [],
      teams: this.teams.map((x) => x.ids),
      trio: Boolean(t?.trio),
      starId: this.starId,
      items: t ? t.items.map((it) => ({ i: it.i, kind: it.def.kind, name: it.def.name, parts: it.def.parts, com: COMS[it.def.kind], fragile: Boolean(it.def.fragile) })) : [],
      // your own alibi only; nobody else's is ever sent before the results
      alibi: key ? { key, short: ALIBIS[key].short, text: ALIBIS[key].text } : null,
      dealVase: Boolean(this.deal && this.deal.recipientId === id && this.deal.predicate === 'stack_vase'),
    };
  }

  begin(now) {
    this.startAt = now;
    this.lastNow = now;
    this.live = true;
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
    if (this.step !== 'build') return; // hands off during the settle
    const clampX = (x) => Math.max(6, Math.min(STACK.W - 6, Number.isFinite(x) ? x : STACK.W / 2));
    const clampY = (y) => Math.max(STACK.ceil + 6, Math.min(STACK.H - 6, Number.isFinite(y) ? y : STACK.H / 2));
    switch (msg.k) {
      case 'grab': {
        this.release(t, id, now);
        const it = t.items[msg.id];
        if (!it || it.broken || it.holder) {
          if (it?.holder && it.holder !== id) this.room.sendTo(this.room.players.get(id), { t: 'ev', e: 'st_taken', item: it.i, by: it.holder, team: t.key });
          return;
        }
        const x = clampX(msg.x);
        const y = clampY(msg.y);
        const b = it.body;
        if (!Matter.Bounds.contains(padBounds(b.bounds, 22), { x, y })) return;
        // held mostly by its middle, so a placed prop goes where you put it
        const off = { x: (Math.max(b.bounds.min.x, Math.min(b.bounds.max.x, x)) - b.position.x) * 0.35, y: (Math.max(b.bounds.min.y, Math.min(b.bounds.max.y, y)) - b.position.y) * 0.35 };
        const stiff = Math.max(0.04, Math.min(0.2, STACK.dragStiff * Math.sqrt(3 / b.mass)));
        const c = Constraint.create({ pointA: { x, y }, bodyB: b, pointB: off, stiffness: stiff, damping: 0.1, length: 0 });
        Composite.add(t.engine.world, c);
        it.holder = id;
        if (it.def.fragile) {
          it.toucher = id;
          it.touchAt = now;
        }
        t.holds[id] = { it, c, spin: 0, aim: b.angle };
        this.teamEvent(t, { e: 'st_grab', item: it.i, by: id });
        break;
      }
      case 'drag': {
        const h = t.holds[id];
        if (!h) return;
        h.c.pointA = { x: clampX(msg.x), y: clampY(msg.y) };
        break;
      }
      case 'rot': {
        const h = t.holds[id];
        if (!h) return;
        const c = Number(msg.c);
        h.spin = c > 0 ? 1 : c < 0 ? -1 : 0; // 1 clockwise, -1 counter, 0 stop
        break;
      }
      case 'drop':
        this.release(t, id, now);
        break;
      default:
    }
  }

  release(t, id, now = t.now) {
    const h = t.holds[id];
    if (!h) return;
    Composite.remove(t.engine.world, h.c);
    const b = h.it.body;
    const sp = Math.hypot(b.velocity.x, b.velocity.y);
    if (sp > STACK.throwMax) Body.setVelocity(b, { x: (b.velocity.x / sp) * STACK.throwMax, y: (b.velocity.y / sp) * STACK.throwMax });
    h.it.holder = null;
    h.it.lastHolder = id;
    h.it.releasedAt = now;
    if (h.it.def.fragile) {
      h.it.toucher = id;
      h.it.touchAt = now;
    }
    delete t.holds[id];
    this.teamEvent(t, { e: 'st_drop', item: h.it.i, by: id });
  }

  tick(now) {
    const ms = this.ms(now);
    const dt = Math.min(0.1, Math.max(0, (now - (this.lastNow ?? now)) / 1000));
    this.lastNow = now;
    for (const id of this.roster) if (this.connected(id)) this.present.add(id);
    if (this.step === 'build' && ms >= this.buildSecs * 1000) this.toSettle(now);
    for (const t of this.teams) {
      for (const id of Object.keys(t.holds)) if (!this.connected(id)) this.release(t, id, now);
      t.acc += dt * 1000;
      let n = 0;
      while (t.acc >= STEP && n < 4) {
        t.now = now;
        this.applyHands(t, now);
        Engine.update(t.engine, STEP);
        this.capSpeeds(t);
        if (t.breakPending) this.breakItem(t, t.breakPending.it, t.breakPending.impact, now);
        t.acc -= STEP;
        t.steps += 1;
        if (t.steps % MEASURE_EVERY === 0) this.measure(t, now);
        n++;
      }
      if (n === 4) t.acc = 0;
    }
  }

  applyHands(t, now) {
    for (const [id, h] of Object.entries(t.holds)) {
      const b = h.it.body;
      // a steady grip: the prop keeps the angle it was picked up at; rotating turns that aim
      if (h.spin) h.aim += h.spin * STACK.spinRate;
      const err = wrapAngle(h.aim - b.angle);
      const w = Math.max(-STACK.gripTurn, Math.min(STACK.gripTurn, err * STACK.gripGain));
      Body.setAngularVelocity(b, b.angularVelocity * (1 - STACK.heldDamp) + w * STACK.heldDamp);
      if (h.it.def.fragile) {
        h.it.toucher = id;
        h.it.touchAt = now;
      }
    }
  }

  capSpeeds(t) {
    for (const it of t.items) {
      if (it.broken) continue;
      const v = it.body.velocity;
      const sp = Math.hypot(v.x, v.y);
      if (sp > 30) Body.setVelocity(it.body, { x: (v.x / sp) * 30, y: (v.y / sp) * 30 });
      if (Math.abs(it.body.angularVelocity) > 0.4) Body.setAngularVelocity(it.body, Math.sign(it.body.angularVelocity) * 0.4);
    }
  }

  breakItem(t, it, impact, now) {
    t.breakPending = null;
    if (it.broken) return;
    if (it.holder) this.release(t, it.holder, now);
    const fresh = it.toucher && now - it.touchAt <= STACK.touchWindowMs;
    const { x, y } = it.body.position;
    it.broken = true;
    it.inTower = false;
    Composite.remove(t.engine.world, it.body);
    t.vase = { by: fresh ? it.toucher : null, impact, at: Math.round(this.ms(now)), x: Math.round(x), y: Math.round(y) };
    this.teamEvent(t, { e: 'st_break', item: it.i, by: t.vase.by, x: t.vase.x, y: t.vase.y });
  }

  /** Which props form the tower right now, how tall it is, and what's where. */
  towerOf(t, now = t.now) {
    const { plinth } = STACK;
    const adj = new Map();
    const onPlinth = new Set();
    const onFloor = new Set();
    const link = (a, b) => {
      if (!adj.has(a)) adj.set(a, new Set());
      adj.get(a).add(b);
    };
    for (const pair of t.engine.pairs.list) {
      if (!pair.isActive) continue;
      const A = pair.collision.parentA;
      const B = pair.collision.parentB;
      const ia = this.itemOf(t, A);
      const ib = this.itemOf(t, B);
      if (ia && ib) {
        link(ia.i, ib.i);
        link(ib.i, ia.i);
        continue;
      }
      const it = ia || ib;
      const other = ia ? B : A;
      if (!it) continue;
      if (other.label === 'plinth') {
        // standing ON the plinth, not leaning on its side
        const sup = pair.collision.supports;
        let top = false;
        for (let k = 0; k < pair.collision.supportCount; k++) if (sup[k] && sup[k].y <= plinth.top + 3) top = true;
        if (top) onPlinth.add(it.i);
      } else if (other.label === 'floor') onFloor.add(it.i);
    }
    const inTower = new Set();
    const queue = [...onPlinth].filter((i) => !onFloor.has(i) && !t.items[i].holder && !t.items[i].broken);
    for (const i of queue) inTower.add(i);
    while (queue.length) {
      const i = queue.shift();
      for (const j of adj.get(i) || []) {
        const it = t.items[j];
        if (inTower.has(j) || onFloor.has(j) || it.holder || it.broken) continue;
        inTower.add(j);
        queue.push(j);
      }
    }
    // contacts blink for a step now and then: a prop that was in the tower a
    // moment ago and has not gone anywhere still counts
    for (const it of t.items) {
      if (inTower.has(it.i)) it.seenAt = now;
      else if (it.seenAt != null && now - it.seenAt < 400 && !onFloor.has(it.i) && !it.holder && !it.broken && it.body.speed < 2.5) inTower.add(it.i);
    }
    const tw = emptyTower();
    let topY = Infinity;
    for (const i of inTower) {
      const it = t.items[i];
      const b = it.body;
      tw.kinds.add(it.def.kind);
      tw.angle[it.def.kind] = wrapAngle(b.angle);
      if (b.bounds.min.y < topY) {
        topY = b.bounds.min.y;
        tw.top = it.def.kind;
      }
      // anything in the tower resting on this one (its centre above, touching)
      for (const j of adj.get(i) || []) if (inTower.has(j) && t.items[j].body.position.y < b.position.y - 4) tw.under.add(it.def.kind);
      tw.maxSpeed = Math.max(tw.maxSpeed, b.speed);
    }
    for (const it of t.items) if (it.broken) tw.broken.add(it.def.kind);
    tw.count = inTower.size;
    tw.height = inTower.size ? Math.max(0, Math.round(plinth.top - topY)) : 0;
    tw.set = inTower;
    return tw;
  }

  measure(t, now) {
    const tw = this.towerOf(t);
    for (const it of t.items) it.inTower = tw.set.has(it.i);
    t.tower = tw;
    t.height = tw.height;
    // a collapse: once things stop moving, the tower stands much lower than it did
    if (tw.maxSpeed < STACK.stableSpeed * 2) {
      if (this.step === 'build' && (t.lastStable ?? 0) - tw.height >= 60) {
        t.collapses += 1;
        this.teamEvent(t, { e: 'st_collapse', from: t.lastStable, to: tw.height });
      }
      t.lastStable = tw.height;
    }
    // the best line only counts a tower that is actually standing still
    if (tw.count && tw.maxSpeed < STACK.stableSpeed) {
      t.stableSince ??= now;
      if (now - t.stableSince >= 600 && tw.height > t.best + 2) {
        const first = t.best === 0;
        t.best = tw.height;
        if (!first) this.teamEvent(t, { e: 'st_best', h: t.best });
      }
    } else t.stableSince = null;
  }

  toSettle(now) {
    this.step = 'settle';
    for (const t of this.teams) {
      for (const id of Object.keys(t.holds)) this.release(t, id, now);
      this.measure(t, now);
      t.buzzer = { height: t.height, count: t.tower.count };
      this.teamEvent(t, { e: 'st_settle', h: t.height });
    }
  }

  isDone(now) {
    if (this.ms(now) >= this.duration * 1000) return true;
    return this.teams.every((t) => !t.ids.some((id) => this.connected(id)));
  }

  end(now = Date.now()) {
    if (this.step === 'done') return;
    if (this.step === 'build') this.toSettle(now);
    this.step = 'done';
    for (const t of this.teams) {
      this.measure(t, now);
      t.final = { height: t.height, count: t.tower.count, tower: t.tower };
    }
  }

  /** Each player's alibi against their own team's final (or current) tower. */
  alibiResults() {
    const out = [];
    for (const t of this.teams) {
      const tw = t.final?.tower || t.tower;
      for (const id of t.ids) {
        const key = this.alibi[id];
        if (!key) continue;
        const real = tw.count >= 2; // an alibi needs an actual tower to hide behind
        out.push({ id, team: t.key, key, short: ALIBIS[key].short, ok: Boolean(real && alibiHolds(key, tw) && this.present.has(id)) });
      }
    }
    return out;
  }

  /**
   * The TV's live board: every team's tower height, tallest first. Public
   * facts only: height and prop count are in every phone's standings, and a
   * collapse shows there as the height dropping. Never an alibi (not even
   * whether one holds), which props are in a tower, or the vase.
   * @returns {{ title: string, callout: { ids: string[], text: string } | null, rows: { ids: string[], text: string, pct: number, tag: string }[] } | null}
   */
  liveBoard(now = Date.now()) {
    if (!this.teams.length) return null;
    const room = Math.max(1, STACK.plinth.top - STACK.ceil);
    const hOf = (t) => (t.final ? t.final.height : t.height) || 0;
    const nOf = (t) => (t.final ? t.final.count : t.tower?.count) || 0;
    const order = this.teams.slice().sort((a, b) => hOf(b) - hOf(a) || a.ti - b.ti);
    const rows = order.map((t) => {
      const n = nOf(t);
      return { ids: t.ids.slice(), text: fmtMetres(hOf(t)), pct: Math.max(0, Math.min(1, hOf(t) / room)), tag: n ? `${n} ${n === 1 ? 'PROP' : 'PROPS'}` : '' };
    });
    // read-only memory for the callout: when each team's tower last fell
    const seen = (this.liveSeen ??= {});
    for (const t of this.teams) {
      const s = (seen[t.key] ??= { n: t.collapses, at: -1e12 });
      if (t.collapses > s.n) s.at = now;
      s.n = t.collapses;
    }
    const fell = this.teams.filter((t) => now - seen[t.key].at <= 2500).sort((a, b) => seen[b.key].at - seen[a.key].at)[0];
    const lead = order[0];
    const clearLead = lead && hOf(lead) > 0 && !(order[1] && hOf(order[1]) === hOf(lead));
    let callout = null;
    if (fell) callout = { ids: fell.ids.slice(), text: fell.ids.length > 1 ? 'LOST THEIR TOWER!' : 'LOST THE TOWER!' };
    else if (clearLead) callout = { ids: lead.ids.slice(), text: `${lead.ids.length > 1 ? 'HAVE' : 'HAS'} THE TALLEST!` };
    return { title: this.step === 'build' ? 'TALLEST TOWER WINS' : 'HANDS OFF! DOES IT STAND?', callout, rows };
  }

  snapshotFor(id, now) {
    const ms = this.ms(now);
    const t = this.teamOf(id);
    const snap = {
      g: 'stack',
      t: Math.round(ms),
      step: this.step,
      board: this.teams.map((x) => [x.key, x.final ? x.final.height : x.height, x.tower.count, x.best]),
    };
    if (t) {
      const key = this.alibi[id];
      snap.team = {
        key: t.key,
        it: t.items.map((it) => {
          if (it.broken) return [it.i, 0, 0, 0, -1, 2];
          const b = it.body;
          const row = [it.i, Math.round(b.position.x * 10) / 10, Math.round(b.position.y * 10) / 10, Math.round(b.angle * 1000) / 1000, it.holder ? t.ids.indexOf(it.holder) : -1, it.inTower ? 1 : 0];
          const h = it.holder && t.holds[it.holder];
          if (h) row.push(Math.round(h.c.pointA.x), Math.round(h.c.pointA.y));
          return row;
        }),
        h: t.height,
        best: t.best,
        n: t.tower.count,
        // only your own alibi, judged live where it can be
        mine: key ? { key, ok: t.tower.count >= 2 && alibiHolds(key, t.tower) } : null,
      };
    }
    return snap;
  }

  results() {
    const absent = this.roster.filter((id) => !this.present.has(id));
    const entries = this.teams.map((t) => {
      const f = t.final || { height: t.height, count: t.tower.count };
      return {
        id: t.key,
        score: f.height,
        valid: t.ids.some((id) => this.present.has(id)),
        tiebreak: -f.count,
        meta: {
          members: t.ids,
          label: `${(f.height / STACK.pxPerMetre).toFixed(2)} m · ${f.count} ${f.count === 1 ? 'prop' : 'props'}${t.vase ? ' · vase broken' : ''}`,
          solo: t.ids.length === 1,
        },
      };
    });
    const alibis = this.alibiResults();
    const bonuses = alibis.filter((a) => a.ok).map((a) => ({ playerId: a.id, amount: STACK.objectiveBonus, kind: 'alibi', label: 'Secret alibi' }));
    const tallest = this.teams.slice().sort((a, b) => (b.final?.height ?? b.height) - (a.final?.height ?? a.height))[0];
    return {
      kind: 'team',
      entries,
      absent,
      bonuses,
      highlights: {
        teams: this.teams.map((t) => ({
          ids: t.ids,
          height: t.final?.height ?? t.height,
          count: t.final?.count ?? t.tower.count,
          buzzer: t.buzzer?.height ?? null,
          best: t.best,
          collapses: t.collapses,
          vase: t.vase ? { by: t.vase.by, impact: t.vase.impact } : null,
          top: (t.final?.tower || t.tower).top,
        })),
        tallest: tallest && (tallest.final?.height ?? tallest.height) > 0 ? tallest.ids : null,
        alibis,
      },
      events: [],
    };
  }

  dealMet(deal) {
    if (deal.predicate !== 'stack_vase') return { met: false };
    const t = this.teamOf(deal.recipientId);
    if (!t?.vase) return { met: false };
    // Broken, and the recipient was the last to touch it within the window.
    return { met: t.vase.by === deal.recipientId, detail: { by: t.vase.by, impact: t.vase.impact } };
  }

  onDisconnect(id) {
    const t = this.teamOf(id);
    if (t) this.release(t, id);
  }

  stop() {
    this.live = false;
    for (const t of this.teams) Engine.clear(t.engine);
  }
}

function emptyTower() {
  return { kinds: new Set(), angle: {}, under: new Set(), broken: new Set(), top: null, height: 0, count: 0, maxSpeed: 0, set: new Set() };
}

function padBounds(b, p) {
  return { min: { x: b.min.x - p, y: b.min.y - p }, max: { x: b.max.x + p, y: b.max.y + p } };
}
