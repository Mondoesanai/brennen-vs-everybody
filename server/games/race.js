// Pick Someone Fast — authoritative race. Clients send taps and jump/duck
// intents; the server owns speed, position, barrier judgment and finish order.
import { GAMES } from '../../shared/games.js';
import { RACE, makeCourse, newRunner, applyTap, applyAction, stepRunner, isAir, isDuck, isStunned } from '../../shared/race.js';
import { clamp } from '../../shared/rng.js';

export class RaceGame {
  constructor(room, { roster, groups, seed, deal, starId, fast }) {
    this.room = room;
    this.roster = roster;
    this.groups = groups;
    this.deal = deal;
    this.course = makeCourse(seed);
    if (fast) {
      this.course.length = 40;
      this.course.obstacles = this.course.obstacles.filter((o) => o.d < 36);
    }
    this.duration = fast ? 9 : GAMES.race.duration;
    this.snapHz = 15;
    this.runners = new Map(roster.map((id) => [id, newRunner()]));
    this.lanes = groups.flat().filter((id) => roster.includes(id));
    for (const id of roster) if (!this.lanes.includes(id)) this.lanes.push(id);
    this.startAt = null;
    this.t = 0;
    this.active = new Set();
    this.events = [];
    this.midRanks = null;
    this.finishOrder = [];
    this.tapCounts = new Map();
  }

  initFor(id) {
    return {
      course: this.course,
      lanes: this.lanes,
      groups: this.groups,
      duration: this.duration,
      startAt: this.startAt,
      rivals: (this.groups.find((g) => g.includes(id)) || []).filter((x) => x !== id),
    };
  }

  begin(now) {
    this.startAt = now;
  }

  gt(now) {
    return this.startAt ? (now - this.startAt) / 1000 : 0;
  }

  input(id, msg, now) {
    const r = this.runners.get(id);
    if (!r) return;
    const t = this.gt(now);
    if (msg.k === 'tap') {
      const n = clamp(Math.floor(msg.n ?? 1), 1, 4);
      let accepted = 0;
      for (let i = 0; i < n; i++) if (applyTap(r, t)) accepted++;
      this.tapCounts.set(id, (this.tapCounts.get(id) || 0) + accepted);
      this.active.add(id);
    } else if (msg.k === 'jump' || msg.k === 'duck') {
      // Lag compensation: the client stamps the action with its synced game
      // clock. Accept it up to RACE.maxRewind in the past, never the future.
      const at = clamp(Number.isFinite(msg.at) ? msg.at : t, t - RACE.maxRewind, t);
      applyAction(r, msg.k, at);
      this.active.add(id);
    }
  }

  tick(now, dt) {
    const t = this.gt(now);
    const step = Math.min(0.1, Math.max(0.001, t - this.t));
    this.t = t;
    for (const [id, r] of this.runners) {
      stepRunner(r, this.course, t, step, (ev) => {
        if (ev.type === 'finish') this.finishOrder.push(id);
        if (ev.type === 'hit') this.room.broadcastEvent({ e: 'race_hit', id, i: ev.i });
      }, RACE.judgeDelay);
    }
    if (!this.midRanks && t >= this.duration / 2) this.midRanks = this.rankNow();
  }

  /**
   * The TV's live board. Public facts only, best first.
   * @returns {{ title?: string, callout?: { ids: string[], text: string }, rows: { ids: string[], text: string, pct: number, tag?: string }[] }}
   */
  liveBoard() {
    const L = this.course.length;
    const order = [...this.runners].sort((a, b) => (a[1].finishedAt ?? Infinity) - (b[1].finishedAt ?? Infinity) || b[1].d - a[1].d);
    const rows = order.map(([id, r]) => ({ ids: [id], text: r.finishedAt != null ? `${r.finishedAt.toFixed(1)}s` : `${Math.round(r.d)} m`, pct: Math.min(1, r.d / L), tag: r.finishedAt != null ? 'DONE' : '' }));
    const lead = order[0];
    const second = order[1];
    // only call a leader the room can see: finished first, or ahead by at least 2 shown metres
    const clear = lead && (lead[1].finishedAt != null || (lead[1].d > 5 && (!second || Math.round(lead[1].d) - Math.round(second[1].d) >= 2)));
    const callout = clear ? { ids: [lead[0]], text: lead[1].finishedAt != null ? 'WINS THE RACE!' : 'IS IN FRONT!' } : null;
    return { title: 'FIRST TO THE FINISH', callout, rows };
  }

  rankNow() {
    const arr = [...this.runners].sort((a, b) => b[1].d - a[1].d).map(([id]) => id);
    return Object.fromEntries(arr.map((id, i) => [id, i + 1]));
  }

  isDone(now) {
    const t = this.gt(now);
    if (t >= this.duration) return true;
    const live = this.roster.filter((id) => this.room.players.get(id)?.connected);
    return live.length > 0 && live.every((id) => this.runners.get(id).finishedAt != null);
  }

  snapshotFor(id, now) {
    if (this.cache && this.cache.now === now) return this.cache.snap;
    const t = this.gt(now);
    const r = [];
    for (const [pid, s] of this.runners) {
      const flags = (isAir(s, t) ? 1 : 0) | (isDuck(s, t) ? 2 : 0) | (isStunned(s, t) ? 4 : 0);
      r.push([pid, Math.round(s.d * 100) / 100, Math.round(s.v * 100) / 100, flags, s.finishedAt != null ? Math.round(s.finishedAt * 100) / 100 : null, s.hits]);
    }
    const snap = { g: 'race', t: Math.round(t * 1000) / 1000, r };
    this.cache = { now, snap };
    return snap;
  }

  score(id) {
    const r = this.runners.get(id);
    return r.finishedAt != null ? 100000 - Math.round(r.finishedAt * 100) : Math.round(r.d * 10);
  }

  results() {
    const absent = this.roster.filter((id) => !this.active.has(id));
    const entries = this.roster.map((id) => {
      const r = this.runners.get(id);
      return {
        id,
        score: this.score(id),
        valid: this.active.has(id),
        tiebreak: r.hits,
        meta: { members: [id], label: r.finishedAt != null ? `${r.finishedAt.toFixed(1)}s` : `${Math.round(r.d)} m`, finished: r.finishedAt != null },
      };
    });
    // highlights for the narrator
    const valid = this.roster.filter((id) => this.active.has(id));
    const finalRank = Object.fromEntries(
      valid.slice().sort((a, b) => this.score(b) - this.score(a)).map((id, i) => [id, i + 1]),
    );
    let comeback = null;
    if (this.midRanks && valid.length >= 4) {
      const lastAtMid = valid.slice().sort((a, b) => (this.midRanks[b] ?? 0) - (this.midRanks[a] ?? 0))[0];
      if (finalRank[lastAtMid] <= Math.ceil(valid.length / 2)) comeback = lastAtMid;
    }
    const clean = valid.find((id) => this.runners.get(id).hits === 0 && this.runners.get(id).finishedAt != null) || null;
    let mostHits = null;
    for (const id of valid) {
      const h = this.runners.get(id).hits;
      if (!mostHits || h > mostHits.hits) mostHits = { id, hits: h };
    }
    return {
      kind: 'individual',
      entries,
      absent,
      highlights: { comeback, clean, mostHits, finishOrder: this.finishOrder.slice() },
      events: [],
    };
  }

  dealMet(deal) {
    // Paid only if the recipient really finished behind the rival.
    if (deal.predicate !== 'race_behind_rival') return { met: false };
    const rec = deal.recipientId;
    const rival = deal.rivalId;
    if (!this.runners.has(rec) || !this.runners.has(rival)) return { met: false };
    if (!this.active.has(rec)) return { met: false };
    const met = this.score(rec) < this.score(rival);
    return { met, detail: { rec: this.score(rec), rival: this.score(rival) } };
  }

  onDisconnect() {}
  stop() {}
}
