// Pass the Problem — authoritative. Clients send intents ("throw to X",
// "catch"); the server owns the secret fuses, flights, catches, blame and
// the final buzzer. Fuse times are never sent to anyone.
import { GAMES } from '../../shared/games.js';
import { PASS, SKINS } from '../../shared/pass.js';
import { makeRng } from '../../shared/rng.js';

export class PassGame {
  constructor(room, { roster, seed, deal, starId, fast }) {
    this.room = room;
    this.roster = roster.slice();
    this.deal = deal;
    this.starId = starId;
    this.rng = makeRng(seed ^ 0x9a55);
    this.duration = fast ? 16 : GAMES.pass.duration;
    this.snapHz = 15;
    this.startAt = null;
    this.T = 0;
    this.present = new Set();
    // Seats: a stable shuffled ring so the star isn't always in the same spot.
    this.seats = this.rng.shuffle(this.roster);
    this.stats = new Map(this.roster.map((id) => [id, { caught: 0, holdMs: 0, clean: 0, fumbles: 0, throws: 0, passesTo: {}, lastCaughtAt: -1 }]));
    this.problems = [];
    this.nextId = 1;
    this.bursts = []; // {t, id, who, inFlight, from, skin}
    this.spawnQueue = [];
    this.finalDone = false;
  }

  initFor(id) {
    return {
      duration: this.duration,
      startAt: this.startAt,
      seats: this.seats,
      me: id,
      max: PASS.maxProblems(this.roster.length),
      flightMs: PASS.flightMs,
      catchMs: PASS.catchMs,
    };
  }

  connected(id) {
    return Boolean(this.room.players.get(id)?.connected);
  }

  begin(now) {
    this.startAt = now;
    const n = PASS.maxProblems(this.roster.length);
    for (let i = 0; i < n; i++) this.spawnQueue.push(PASS.firstAtMs + i * 2200);
  }

  nowMs(now) {
    return this.startAt != null ? Math.min(this.duration * 1000, now - this.startAt) : 0;
  }

  busy(id) {
    return this.problems.some((p) => p.holder === id || (p.state === 'fly' && p.to === id));
  }

  /** Seat order rotated so `from` is excluded and so is whoever just passed to them. */
  validTarget(p, from, to) {
    if (to === from || !this.roster.includes(to)) return false;
    if (!this.connected(to)) return false;
    if (this.busy(to)) return false;
    // No instant returns to whoever just threw it to you (unless nobody else is free).
    if (to === p.lastFrom) {
      const others = this.roster.filter((x) => x !== from && x !== p.lastFrom && this.connected(x) && !this.busy(x));
      if (others.length) return false;
    }
    return true;
  }

  spawn(T) {
    const free = this.roster.filter((id) => this.connected(id) && !this.busy(id));
    if (!free.length) return false;
    // Favour whoever has held it least so everybody gets a turn.
    const minHold = Math.min(...free.map((id) => this.stats.get(id).holdMs));
    const pool = free.filter((id) => this.stats.get(id).holdMs <= minHold + 1500);
    const holder = this.rng.pick(pool);
    const p = {
      id: this.nextId++,
      skin: this.rng.int(0, SKINS.length - 1),
      state: 'drop', // drops from the dispenser onto the holder
      holder: null,
      from: null,
      to: holder,
      lastFrom: null,
      t0: T,
      arriveAt: T + PASS.flightMs + 200,
      spawnAt: T,
      burstAt: T + this.rng.range(PASS.fuseMinMs, PASS.fuseMaxMs),
      catchUntil: 0,
      canThrowAt: 0,
      caught: false,
      holdSince: 0,
    };
    this.problems.push(p);
    this.room.broadcastEvent({ e: 'pp_spawn', id: p.id, to: holder, skin: p.skin });
    return true;
  }

  input(id, msg, now) {
    if (!this.roster.includes(id)) return;
    this.present.add(id);
    const T = this.nowMs(now);
    if (T >= this.duration * 1000) return;
    if (msg.k === 'catch') {
      const p = this.problems.find((q) => q.holder === id && q.state === 'land');
      if (!p || p.caught) return;
      if (T > p.catchUntil) return;
      p.caught = true;
      p.state = 'hold';
      p.canThrowAt = T + PASS.minHoldMs;
      this.stats.get(id).clean += 1;
      this.room.broadcastEvent({ e: 'pp_catch', id: p.id, who: id, clean: 1 });
    } else if (msg.k === 'throw') {
      const to = this.seats[msg.c];
      if (to == null) return;
      const p = this.problems.find((q) => q.holder === id && (q.state === 'hold' || q.state === 'land'));
      if (!p) return;
      if (p.state === 'land') {
        // Throwing straight away counts as a clean catch and throws in one tap
        // (the hold delay only applies to a separate CATCH press).
        if (T <= p.catchUntil && !p.caught) {
          if (!this.validTarget(p, id, to)) return;
          p.caught = true;
          this.stats.get(id).clean += 1;
          p.canThrowAt = T;
          p.state = 'hold';
          this.room.broadcastEvent({ e: 'pp_catch', id: p.id, who: id, clean: 1 });
        } else return;
      }
      if (T < p.canThrowAt) return;
      if (!this.validTarget(p, id, to)) return;
      this.throwTo(p, id, to, T);
    }
  }

  throwTo(p, from, to, T) {
    const st = this.stats.get(from);
    st.holdMs += Math.max(0, T - p.holdSince);
    st.throws += 1;
    st.passesTo[to] = (st.passesTo[to] || 0) + 1;
    p.state = 'fly';
    p.from = from;
    p.to = to;
    p.holder = null;
    p.t0 = T;
    p.arriveAt = T + PASS.flightMs;
    this.room.broadcastEvent({ e: 'pp_throw', id: p.id, from, to, t: T });
  }

  burst(p, T, reason) {
    const blame = p.state === 'fly' || p.state === 'drop' ? (p.state === 'fly' ? p.from : null) : p.holder;
    if (p.holder) this.stats.get(p.holder).holdMs += Math.max(0, T - p.holdSince);
    if (blame) {
      const st = this.stats.get(blame);
      st.caught += 1;
      st.lastCaughtAt = T;
    }
    this.bursts.push({ t: T, id: p.id, who: blame, inFlight: p.state === 'fly', from: p.from, skin: p.skin, reason });
    this.room.broadcastEvent({ e: 'pp_burst', id: p.id, who: blame, air: p.state === 'fly' ? 1 : 0, skin: p.skin, final: reason === 'buzzer' ? 1 : 0 });
    this.problems = this.problems.filter((q) => q !== p);
  }

  tick(now) {
    const T = this.nowMs(now);
    this.T = T;
    for (const id of this.roster) if (this.connected(id)) this.present.add(id);
    const end = this.duration * 1000;
    if (T >= end) {
      if (!this.finalDone) {
        this.finalDone = true;
        for (const p of this.problems.slice()) this.burst(p, end, 'buzzer');
      }
      return;
    }
    // spawns
    this.spawnQueue = this.spawnQueue.filter((at) => {
      if (T < at) return true;
      if (end - T < 2500) return false; // too late for a fresh one
      return !this.spawn(T);
    });
    for (const p of this.problems.slice()) {
      if (T >= p.burstAt) {
        this.burst(p, T, 'fuse');
        if (this.problems.length + this.spawnQueue.length < PASS.maxProblems(this.roster.length)) this.spawnQueue.push(T + PASS.respawnMs);
        continue;
      }
      if ((p.state === 'fly' || p.state === 'drop') && T >= p.arriveAt) {
        if (!this.connected(p.to)) {
          // receiver vanished mid-flight: it rolls back to the thrower
          p.to = p.from && this.connected(p.from) ? p.from : this.roster.find((x) => this.connected(x) && !this.busy(x)) || p.to;
        }
        p.lastFrom = p.from;
        p.holder = p.to;
        p.state = 'land';
        p.caught = false;
        p.holdSince = T;
        p.catchUntil = T + PASS.catchMs;
        p.canThrowAt = T + PASS.minHoldMs;
        this.room.broadcastEvent({ e: 'pp_land', id: p.id, who: p.holder });
      } else if (p.state === 'land' && T > p.catchUntil) {
        // fumbled: it's still yours, you just lose a moment
        p.state = 'hold';
        p.canThrowAt = T + PASS.fumbleMs;
        this.stats.get(p.holder).fumbles += 1;
        this.room.broadcastEvent({ e: 'pp_catch', id: p.id, who: p.holder, clean: 0 });
      }
      // Producers step in for a holder who dropped off.
      if ((p.state === 'hold' || p.state === 'land') && !this.connected(p.holder) && T - p.holdSince > PASS.autoThrowMs) {
        const to = this.rng.pick(this.roster.filter((x) => this.validTarget(p, p.holder, x)) || []);
        if (to) this.throwTo(p, p.holder, to, T);
      }
    }
  }

  isDone(now) {
    return this.nowMs(now) >= this.duration * 1000 && this.finalDone;
  }

  snapshotFor() {
    const T = this.T;
    return {
      g: 'pass',
      t: T,
      pr: this.problems.map((p) => [p.id, p.skin, p.state === 'drop' ? 0 : p.state === 'fly' ? 1 : p.state === 'land' ? 2 : 3, p.holder, p.from, p.to, p.t0, p.arriveAt, p.spawnAt, p.canThrowAt, p.catchUntil]),
      sc: this.seats.map((id) => this.stats.get(id).caught),
      on: this.seats.map((id) => (this.connected(id) ? 1 : 0)),
    };
  }

  /**
   * The TV's live board. Public facts only: bursts per player (every phone's
   * board shows them), who has the problem or has it flying at them (every
   * phone draws it), and the last blame (broadcast to all). Never the fuse.
   * Ranked like results(): fewest bursts, then least time spent holding it
   * (who held it, and for how long, is on every screen the whole game).
   */
  liveBoard(now) {
    if (!this.roster.length) return null;
    const T = this.nowMs(now);
    const live = new Map();
    for (const p of this.problems) {
      if ((p.state === 'land' || p.state === 'hold') && p.holder) live.set(p.holder, 'HAS IT!');
      else if ((p.state === 'fly' || p.state === 'drop') && p.to && !live.has(p.to)) live.set(p.to, 'INCOMING');
    }
    const held = (id) => {
      let ms = this.stats.get(id)?.holdMs || 0;
      for (const p of this.problems) if (p.holder === id && (p.state === 'land' || p.state === 'hold')) ms += Math.max(0, T - p.holdSince);
      return ms;
    };
    const seat = (id) => this.seats.indexOf(id);
    const caught = (id) => this.stats.get(id)?.caught || 0;
    const order = this.roster.map((id) => ({ id, n: caught(id), ms: held(id) })).sort((a, b) => a.n - b.n || a.ms - b.ms || seat(a.id) - seat(b.id));
    const rows = order.map(({ id, n }) => ({
      ids: [id],
      text: `${n} burst${n === 1 ? '' : 's'}`,
      pct: 1 / (1 + n),
      tag: live.get(id) || (this.connected(id) ? '' : 'AWAY'),
    }));
    let callout = null;
    const last = this.bursts[this.bursts.length - 1];
    if (last && T - last.t < 3000) {
      const who = last.reason === 'buzzer' ? [...new Set(this.bursts.filter((b) => b.reason === 'buzzer' && b.who).map((b) => b.who))] : last.who ? [last.who] : [];
      if (who.length) callout = { ids: who, text: last.reason === 'buzzer' ? 'GOT CAUGHT AT THE BUZZER!' : last.inFlight ? 'THREW IT TOO LATE!' : 'GOT CAUGHT!' };
    }
    if (!callout && live.size) {
      const ids = [...live.keys()];
      callout = { ids, text: ids.length > 1 ? 'HAVE PROBLEMS!' : 'HAS THE PROBLEM!' };
    }
    return { title: 'FEWEST BURSTS WINS', callout, rows };
  }

  results() {
    const active = (id) => this.present.has(id);
    const entries = this.roster.map((id) => {
      const s = this.stats.get(id);
      return {
        id,
        score: -s.caught,
        tiebreak: Math.round(s.holdMs),
        valid: active(id),
        meta: { members: [id], label: `${s.caught === 0 ? 'never caught' : `caught ${s.caught}×`} · held ${(s.holdMs / 1000).toFixed(1)}s` },
      };
    });
    const ids = this.roster.filter(active);
    const most = ids.slice().sort((a, b) => this.stats.get(b).caught - this.stats.get(a).caught)[0];
    const clean = ids.filter((id) => this.stats.get(id).caught === 0);
    const finals = this.bursts.filter((b) => b.reason === 'buzzer' && b.who).map((b) => b.who);
    const airBlame = this.bursts.filter((b) => b.inFlight && b.who).map((b) => b.who);
    // favourite target: who threw most to one person
    let fav = null;
    for (const id of ids) {
      for (const [to, n] of Object.entries(this.stats.get(id).passesTo)) if (n >= 4 && (!fav || n > fav.n)) fav = { id, to, n };
    }
    return {
      kind: 'individual',
      entries,
      absent: this.roster.filter((id) => !active(id)),
      highlights: {
        most: most && this.stats.get(most).caught >= 2 ? { id: most, n: this.stats.get(most).caught } : null,
        clean: clean.length && clean.length < ids.length ? clean : [],
        buzzer: finals,
        air: airBlame,
        fav,
        skins: [...new Set(this.bursts.map((b) => b.skin))],
      },
      events: [],
    };
  }

  dealMet(deal) {
    if (deal.predicate !== 'pass_to_rival') return { met: false };
    const st = this.stats.get(deal.recipientId);
    if (!st || !this.present.has(deal.recipientId)) return { met: false };
    const n = st.passesTo[deal.rivalId] || 0;
    return { met: n >= 3, detail: { passes: n } };
  }

  onDisconnect() {}

  stop() {}
}
