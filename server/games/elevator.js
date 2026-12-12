// Elevator Pitch — authoritative. Every team rides ONE matter-js elevator:
// a platform pinned to a piston with a torsion spring. Luggage drops in on a
// seeded schedule; every member can grab (one owner per item, bounded
// stiffness), carry and fling. Level enough and the car rises.
import Matter from 'matter-js';
import { GAMES } from '../../shared/games.js';
import { ELEV, dropSchedule, toDeck, zonesFor, zoneAt, floorsOf } from '../../shared/elevator.js';
import { makeRng } from '../../shared/rng.js';

const { Engine, Bodies, Body, Composite, Constraint, Query } = Matter;
const STEP = 1000 / 60;

export class ElevatorGame {
  constructor(room, { roster, groups, seed, deal, starId, fast }) {
    this.room = room;
    this.roster = roster;
    this.deal = deal;
    this.starId = starId;
    this.duration = fast ? 15 : GAMES.elevator.duration;
    this.snapHz = 20;
    this.startAt = null;
    this.present = new Set();
    this.seed = seed >>> 0;
    const teamsIds = (groups || [roster]).map((g) => g.filter((id) => roster.includes(id))).filter((g) => g.length);
    for (const id of roster) if (!teamsIds.some((g) => g.includes(id))) teamsIds.push([id]);
    this.teams = teamsIds.map((ids, ti) => this.makeTeam(ids, ti));
  }

  makeTeam(ids, ti) {
    const engine = Engine.create({ enableSleeping: false, positionIterations: 10, velocityIterations: 8, constraintIterations: 4 });
    engine.gravity.x = 0;
    engine.gravity.y = 1;
    engine.gravity.scale = 0.001;
    const { W, wallT: T, wallBottom, pivot, half, thick } = ELEV;
    const wall = (x, y, w, h) => Bodies.rectangle(x, y, w, h, { isStatic: true, friction: 0.3, label: 'wall' });
    Composite.add(engine.world, [
      wall(W / 2, -T / 2, W + T * 2, T), // ceiling (the hatch is a cosmetic flap)
      wall(-T / 2, wallBottom / 2, T, wallBottom), // car walls stop above the deck: the ends are open
      wall(W + T / 2, wallBottom / 2, T, wallBottom),
    ]);
    // the platform + a low guard rail at each end, as one rigid body
    const { railH, railW } = ELEV;
    const surf = { density: 0.004, friction: 0.42, frictionStatic: 0.6 };
    const slab = Bodies.rectangle(pivot.x, pivot.y, half * 2, thick, { ...surf, chamfer: { radius: 5 } });
    const railY = pivot.y - thick / 2 - railH / 2 + 1;
    const rails = [-1, 1].map((s) => Bodies.rectangle(pivot.x + s * (half - railW / 2), railY, railW, railH, { ...surf, density: 0.0005, chamfer: { radius: 3 } }));
    const deck = Body.create({ parts: [slab, ...rails], label: 'deck', ...surf });
    // keep the hinge exactly where the platform's middle is (rails lift the centre of mass a hair)
    Body.setCentre(deck, { x: pivot.x, y: pivot.y }, false);
    Body.setPosition(deck, pivot);
    const pin = Constraint.create({ pointA: { ...pivot }, bodyB: deck, pointB: { x: 0, y: 0 }, stiffness: 1, length: 0 });
    Composite.add(engine.world, [deck, pin]);
    const trio = ids.length >= 3;
    // Same seed for every team of the same size: same luggage, same moments, same spots.
    const sched = dropSchedule(makeRng((this.seed ^ 0x3e1e) >>> 0), this.duration, trio);
    const items = sched.map((d) => ({ i: d.i, def: d, body: null, spawned: false, holder: null, lastHolder: null, releasedAt: null, lost: false, crossAt: null }));
    return {
      key: `t${ti}`,
      ti,
      ids,
      trio,
      engine,
      deck,
      items,
      holds: {},
      zones: zonesFor(ids.length),
      golden: { zone: -1, since: null, settled: -1, lostBy: null, lost: false },
      floors: 0,
      stalled: false,
      stalls: 0,
      stallMs: 0,
      lost: 0,
      shoves: [],
      acc: 0,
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
      items: t ? t.items.map((it) => ({ ...it.def })) : [],
      zones: t ? t.zones : [],
      // only the deal recipient is told which loss would count
      dealShove: Boolean(this.deal && this.deal.recipientId === id && this.deal.predicate === 'elevator_shove'),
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
    const clampX = (x) => Math.max(6, Math.min(ELEV.W - 6, Number.isFinite(x) ? x : ELEV.W / 2));
    const clampY = (y) => Math.max(6, Math.min(ELEV.H - 6, Number.isFinite(y) ? y : ELEV.H / 2));
    switch (msg.k) {
      case 'grab': {
        this.release(t, id, now);
        const it = t.items[msg.id];
        if (!it || !it.spawned || it.lost || it.holder) {
          if (it?.holder && it.holder !== id) this.room.sendTo(this.room.players.get(id), { t: 'ev', e: 'el_taken', item: it.i, by: it.holder, team: t.key });
          return;
        }
        const x = clampX(msg.x);
        const y = clampY(msg.y);
        const b = it.body;
        // the pointer must actually be on (or right next to) the object
        if (!Matter.Bounds.contains(padBounds(b.bounds, 22), { x, y })) return;
        const off = { x: Math.max(b.bounds.min.x, Math.min(b.bounds.max.x, x)) - b.position.x, y: Math.max(b.bounds.min.y, Math.min(b.bounds.max.y, y)) - b.position.y };
        const stiff = Math.max(0.04, Math.min(0.22, ELEV.dragStiff * Math.sqrt(3 / b.mass)));
        const c = Constraint.create({ pointA: { x, y }, bodyB: b, pointB: off, stiffness: stiff, damping: 0.08, length: 0 });
        Composite.add(t.engine.world, c);
        it.holder = id;
        it.crossAt = null;
        t.holds[id] = { it, c, at: this.ms(now) };
        this.teamEvent(t, { e: 'el_grab', item: it.i, by: id });
        break;
      }
      case 'drag': {
        const h = t.holds[id];
        if (!h) return;
        h.c.pointA = { x: clampX(msg.x), y: clampY(msg.y) };
        break;
      }
      case 'drop':
        this.release(t, id, now);
        break;
      default:
    }
  }

  release(t, id, now = this.lastNow) {
    const h = t.holds[id];
    if (!h) return;
    Composite.remove(t.engine.world, h.c);
    const b = h.it.body;
    const sp = Math.hypot(b.velocity.x, b.velocity.y);
    if (sp > ELEV.throwMax) Body.setVelocity(b, { x: (b.velocity.x / sp) * ELEV.throwMax, y: (b.velocity.y / sp) * ELEV.throwMax });
    h.it.holder = null;
    h.it.lastHolder = id;
    h.it.releasedAt = this.ms(now ?? this.lastNow ?? 0);
    delete t.holds[id];
    this.teamEvent(t, { e: 'el_rel', item: h.it.i, by: id });
  }

  /** Drops luggage whose moment has come, sliding sideways if the hatch is blocked. */
  spawnDue(t, ms) {
    for (const it of t.items) {
      if (it.spawned || it.def.at > ms) continue;
      const d = it.def;
      const w = d.shape === 'circle' ? d.r * 2 : d.w;
      const hh = d.shape === 'circle' ? d.r * 2 : d.h;
      const y = 8 + hh / 2;
      const live = t.items.filter((o) => o.spawned && !o.lost).map((o) => o.body);
      let x = null;
      for (const dx of [0, 46, -46, 92, -92, 138, -138]) {
        const cx = Math.max(w / 2 + 8, Math.min(ELEV.W - w / 2 - 8, d.x + dx));
        const region = { min: { x: cx - w / 2 - 3, y: y - hh / 2 - 3 }, max: { x: cx + w / 2 + 3, y: y + hh / 2 + 3 } };
        if (!Query.region(live, region).length) {
          x = cx;
          break;
        }
      }
      if (x == null) continue; // hatch is jammed; try again next tick
      // the golden suitcase floats down under a parachute until it touches something or somebody grabs it
      it.chute = Boolean(d.golden);
      const opts = { density: d.density, friction: 0.42, frictionStatic: 0.62, frictionAir: it.chute ? ELEV.chuteAir : 0.012, restitution: d.shape === 'circle' ? 0.2 : 0.05, label: d.kind };
      it.body = d.shape === 'circle' ? Bodies.circle(x, y, d.r, opts) : Bodies.rectangle(x, y, d.w, d.h, { ...opts, chamfer: { radius: d.chamfer ?? 6 } });
      Body.setVelocity(it.body, { x: 0, y: it.chute ? 0.5 : 2 });
      Composite.add(t.engine.world, it.body);
      it.spawned = true;
      this.teamEvent(t, { e: 'el_spawn', item: it.i, x: Math.round(x) });
    }
  }

  tick(now) {
    const ms = this.ms(now);
    const dt = Math.min(0.1, Math.max(0, (now - (this.lastNow ?? now)) / 1000));
    this.lastNow = now;
    for (const id of this.roster) if (this.connected(id)) this.present.add(id);
    for (const t of this.teams) {
      // hands of players who dropped are released by the server; so are tired arms
      for (const id of Object.keys(t.holds)) {
        if (!this.connected(id)) this.release(t, id, now);
        else if (ms - t.holds[id].at >= ELEV.holdMaxMs) {
          this.release(t, id, now);
          const p = this.room.players.get(id);
          if (p) this.room.sendTo(p, { t: 'ev', e: 'el_tired', team: t.key });
        }
      }
      this.spawnDue(t, ms);
      t.acc += dt * 1000;
      let n = 0;
      while (t.acc >= STEP && n < 4) {
        this.step(t);
        t.acc -= STEP;
        n++;
      }
      if (n === 4) t.acc = 0;
      this.judge(t, ms, dt);
    }
  }

  /** One physics step: piston spring, integrate, keep the deck on its pin, hard stop. */
  step(t) {
    const d = t.deck;
    const { pivot, spring, damp, maxTilt } = ELEV;
    d.torque = -spring * d.angle - damp * d.angularVelocity;
    Engine.update(t.engine, STEP);
    if (Math.abs(d.position.x - pivot.x) > 0.01 || Math.abs(d.position.y - pivot.y) > 0.01) Body.setPosition(d, pivot);
    Body.setVelocity(d, { x: 0, y: 0 });
    if (Math.abs(d.angle) > maxTilt) {
      const s = Math.sign(d.angle);
      Body.setAngle(d, s * maxTilt);
      if (Math.sign(d.angularVelocity) === s) Body.setAngularVelocity(d, -d.angularVelocity * 0.15);
    }
    for (const it of t.items) {
      if (!it.spawned || it.lost) continue;
      if (it.chute) {
        const others = [t.deck, ...t.items.filter((o) => o !== it && o.spawned && !o.lost).map((o) => o.body)];
        if (it.holder || Query.collides(it.body, others).length) {
          it.chute = false;
          it.body.frictionAir = 0.012;
        }
      }
      const v = it.body.velocity;
      const sp = Math.hypot(v.x, v.y);
      if (sp > 30) Body.setVelocity(it.body, { x: (v.x / sp) * 30, y: (v.y / sp) * 30 });
      if (Math.abs(it.body.angularVelocity) > 0.5) Body.setAngularVelocity(it.body, Math.sign(it.body.angularVelocity) * 0.5);
    }
  }

  judge(t, ms, dt) {
    const { W, lostX, lostY, half, redLine, riseRate, shoveWindowMs, stableSpeed, stableMs } = ELEV;
    const angle = t.deck.angle;
    for (const it of t.items) {
      if (!it.spawned || it.lost) continue;
      const { x, y } = it.body.position;
      if (y > lostY || x < -lostX || x > W + lostX) {
        if (it.holder) this.release(t, it.holder);
        it.lost = true;
        t.lost += 1;
        t.floors = Math.max(0, t.floors - ELEV.lostFloors);
        Composite.remove(t.engine.world, it.body);
        // A shove is a release followed, within the window, by the item going
        // over the side. Anything else is just gravity.
        const shoved = it.crossAt != null && it.lastHolder && it.releasedAt != null && it.crossAt - it.releasedAt <= shoveWindowMs;
        if (shoved && !it.def.golden) t.shoves.push({ by: it.lastHolder, item: it.i, kind: it.def.kind, name: it.def.name, at: ms });
        if (it.def.golden) {
          t.golden.lost = true;
          t.golden.lostBy = shoved ? it.lastHolder : null;
          t.golden.zone = -1;
          t.golden.since = null;
          if (t.golden.settled !== -1) this.teamEvent(t, { e: 'el_golden', owner: -1 });
          t.golden.settled = -1;
        }
        this.teamEvent(t, { e: 'el_lost', item: it.i, side: x < W / 2 ? 'l' : 'r', last: shoved ? it.lastHolder : null });
        continue;
      }
      const d = toDeck(x, y, angle);
      const beyond = Math.abs(d.x) > half + 2 && d.h < 60;
      if (beyond && !it.holder) it.crossAt ??= ms;
      else if (!beyond) it.crossAt = null;
      if (it.def.golden) this.judgeGolden(t, it, d, ms, stableSpeed, stableMs);
    }
    // the ride: level enough and the car climbs
    const level = Math.abs(angle) < redLine;
    if (level) t.floors += dt * riseRate;
    else t.stallMs += dt * 1000;
    if (!level && !t.stalled) {
      t.stalls += 1;
      this.teamEvent(t, { e: 'el_stall', on: 1 });
    } else if (level && t.stalled) this.teamEvent(t, { e: 'el_stall', on: 0 });
    t.stalled = !level;
  }

  judgeGolden(t, it, d, ms, stableSpeed, stableMs) {
    const g = t.golden;
    const zi = it.holder ? -1 : zoneAt(t.zones, d.x, d.h);
    const still = it.body.speed < stableSpeed;
    if (zi !== g.zone) {
      g.zone = zi;
      g.since = zi >= 0 && still ? ms : null;
    } else if (zi >= 0) {
      if (still) g.since ??= ms;
      else g.since = null;
    }
    const settled = g.zone >= 0 && g.since != null && ms - g.since >= stableMs ? g.zone : -1;
    const ownerOf = (z) => (z >= 0 ? t.zones[z].owner : -1);
    if (ownerOf(settled) !== ownerOf(g.settled)) this.teamEvent(t, { e: 'el_golden', owner: ownerOf(settled) });
    g.settled = settled;
  }

  aboard(t) {
    return t.items.filter((it) => it.spawned && !it.lost).length;
  }

  dropped(t) {
    return t.items.filter((it) => it.spawned).length;
  }

  score(t) {
    const dropped = this.dropped(t);
    const frac = dropped ? this.aboard(t) / dropped : 1;
    return Math.round(t.floors * ELEV.floorPts) + Math.round(ELEV.aboardPts * frac);
  }

  /** The player whose corner holds the settled golden suitcase, or null. */
  goldenOwner(t) {
    if (t.golden.settled < 0 || t.golden.lost) return null;
    return t.ids[t.zones[t.golden.settled].owner] ?? null;
  }

  isDone(now) {
    if (this.ms(now) >= this.duration * 1000) return true;
    return this.teams.every((t) => !t.ids.some((id) => this.connected(id)));
  }

  end() {
    // Hands off at the bell. A suitcase somebody was still holding has not settled anywhere.
    for (const t of this.teams) for (const id of Object.keys(t.holds)) this.release(t, id);
  }

  /**
   * The TV's live board: every team's floor, ranked the way every phone's
   * standings already rank them (by score). Public facts only: floors and
   * rank are on every phone; a stall or a lost bag shows there as the floor
   * count freezing or dropping. Never who let go of a bag, the golden
   * suitcase's corner, or the deal.
   * @returns {{ title: string, callout: { ids: string[], text: string } | null, rows: { ids: string[], text: string, pct: number, tag: string }[] } | null}
   */
  liveBoard(now = Date.now()) {
    if (!this.teams.length) return null;
    const top = Math.max(1, this.duration * ELEV.riseRate);
    const order = this.teams.slice().sort((a, b) => this.score(b) - this.score(a) || b.floors - a.floors || a.ti - b.ti);
    const rows = order.map((t) => {
      const f = floorsOf(t.floors);
      return { ids: t.ids.slice(), text: `${f} ${f === 1 ? 'floor' : 'floors'}`, pct: Math.max(0, Math.min(1, t.floors / top)), tag: t.stalled ? 'STALLED' : '' };
    });
    // read-only memory for the callout: when each team last lost a bag
    const seen = (this.liveSeen ??= {});
    for (const t of this.teams) {
      const s = (seen[t.key] ??= { lost: t.lost, at: -1e12 });
      if (t.lost > s.lost) s.at = now;
      s.lost = t.lost;
    }
    const drop = this.teams.filter((t) => now - seen[t.key].at <= 2500).sort((a, b) => seen[b.key].at - seen[a.key].at)[0];
    const lead = order[0];
    // only call a leader the room can see: a whole floor higher than the next team
    const clearLead = lead && floorsOf(lead.floors) >= 1 && !(order[1] && floorsOf(order[1].floors) >= floorsOf(lead.floors));
    // the golden suitcase starts falling: everybody hears it (never whose corner)
    if (seen.golden == null && this.teams.some((t) => t.items.some((o) => o.spawned && o.def?.golden))) seen.golden = now;
    const golden = seen.golden != null && now - seen.golden < 3500;
    let callout = null;
    if (drop) callout = { ids: drop.ids.slice(), text: 'LOST A BAG!' };
    else if (golden) callout = { ids: [], text: 'THE GOLDEN SUITCASE IS FALLING! +300!' };
    else if (clearLead) callout = { ids: lead.ids.slice(), text: `${lead.ids.length > 1 ? 'ARE' : 'IS'} ON TOP!` };
    return { title: 'HIGHEST FLOOR WINS', callout, rows };
  }

  snapshotFor(id, now) {
    const ms = this.ms(now);
    const t = this.teamOf(id);
    const snap = {
      g: 'elevator',
      t: Math.round(ms),
      board: this.teams.map((x) => [x.key, this.score(x), Math.round(x.floors * 100) / 100]),
    };
    if (t) {
      const g = t.golden;
      snap.team = {
        key: t.key,
        it: t.items.filter((it) => it.spawned).map((it) => {
          if (it.lost) return [it.i, 0, 0, 0, -1, 2];
          const b = it.body;
          const row = [it.i, Math.round(b.position.x * 10) / 10, Math.round(b.position.y * 10) / 10, Math.round(b.angle * 1000) / 1000, it.holder ? t.ids.indexOf(it.holder) : -1, it.chute ? 4 : 0];
          const h = it.holder && t.holds[it.holder];
          if (h) row.push(Math.round(h.c.pointA.x), Math.round(h.c.pointA.y));
          return row;
        }),
        ang: Math.round(t.deck.angle * 10000) / 10000,
        fl: Math.round(t.floors * 100) / 100,
        st: t.stalled ? 1 : 0,
        gz: g.lost ? -2 : g.zone,
        gp: g.zone >= 0 && g.since != null ? Math.min(1, (ms - g.since) / ELEV.stableMs) : 0,
        lost: t.lost,
        ab: this.aboard(t),
        dr: this.dropped(t),
        score: this.score(t),
      };
    }
    return snap;
  }

  results() {
    const absent = this.roster.filter((id) => !this.present.has(id));
    const entries = this.teams.map((t) => ({
      id: t.key,
      score: this.score(t),
      valid: t.ids.some((id) => this.present.has(id)),
      tiebreak: t.lost,
      meta: {
        members: t.ids,
        label: `${Math.floor(t.floors)} floors · ${this.aboard(t)}/${this.dropped(t)} bags aboard`,
        solo: t.ids.length === 1,
      },
    }));
    const bonuses = [];
    const claims = [];
    for (const t of this.teams) {
      const owner = this.goldenOwner(t);
      if (owner && t.ids.includes(owner) && this.present.has(owner)) {
        bonuses.push({ playerId: owner, amount: ELEV.goldenBonus, kind: 'golden', label: 'Golden suitcase' });
        claims.push({ id: owner, ids: t.ids });
      }
    }
    const top = this.teams.slice().sort((a, b) => b.floors - a.floors)[0];
    return {
      kind: 'team',
      entries,
      absent,
      bonuses,
      highlights: {
        teams: this.teams.map((t) => ({
          ids: t.ids,
          floors: Math.floor(t.floors),
          aboard: this.aboard(t),
          dropped: this.dropped(t),
          lost: t.lost,
          stalls: t.stalls,
          stallSec: Math.round(t.stallMs / 1000),
          goldenOwner: this.goldenOwner(t),
          goldenLost: t.golden.lost,
        })),
        golden: claims,
        highest: top && top.floors >= 1 ? { ids: top.ids, floors: Math.floor(top.floors) } : null,
      },
      events: claims.map((c) => ({ type: 'golden_claim', id: c.id })),
    };
  }

  dealMet(deal) {
    if (deal.predicate !== 'elevator_shove') return { met: false };
    const t = this.teamOf(deal.recipientId);
    if (!t) return { met: false };
    // Paid only for luggage that went over the side within a second of the
    // recipient letting go of it. Slides, drops and accidents by others don't count.
    const hits = t.shoves.filter((s) => s.by === deal.recipientId);
    return { met: hits.length > 0, detail: { shoves: hits.length, item: hits[0]?.name || null, kind: hits[0]?.kind || null } };
  }

  onDisconnect(id) {
    const t = this.teamOf(id);
    if (t) this.release(t, id);
  }

  stop() {
    for (const t of this.teams) Engine.clear(t.engine);
  }
}

function padBounds(b, p) {
  return { min: { x: b.min.x - p, y: b.min.y - p }, max: { x: b.max.x + p, y: b.max.y + p } };
}
