// Button Custody — authoritative. Clients only say "I'm holding RUN" or
// "I'm holding the button"; the server owns grip, gate travel, runner
// movement, flattenings and their recorded cause (a deliberate release or a
// grip slip), which is what the secret deal is verified against.
import { GAMES } from '../../shared/games.js';
import { CUSTODY, makeCourse, rotationsFor, runnerIndex } from '../../shared/custody.js';

export class CustodyGame {
  constructor(room, { roster, groups, seed, deal, fast }) {
    this.room = room;
    this.roster = roster;
    this.deal = deal;
    this.duration = fast ? 16 : GAMES.custody.duration;
    this.snapHz = 20;
    this.course = makeCourse(seed);
    this.startAt = null;
    this.T = 0;
    this.present = new Set();
    const teamsIds = (groups || [roster]).map((g) => g.filter((id) => roster.includes(id))).filter((g) => g.length);
    for (const id of roster) if (!teamsIds.some((g) => g.includes(id))) teamsIds.push([id]);
    this.teams = teamsIds.map((ids, ti) => ({
      key: `t${ti}`,
      ti,
      ids,
      rot: 0,
      rots: rotationsFor(ids.length),
      swapPending: false,
      swapUntil: 0,
      x: 0,
      v: 0,
      runIn: {}, // id -> bool (only the current runner's counts)
      holdIn: {}, // id -> bool
      grip: Object.fromEntries(ids.map((id) => [id, 1])),
      slip: {}, // id -> locked after a slip
      gateH: 0,
      open: false,
      closeBy: null,
      closeCause: null,
      flatUntil: 0,
      swapAskedAt: 0,
      squashes: [], // {t, runner, keeper, cause, gate}
      slips: Object.fromEntries(ids.map((id) => [id, 0])),
      bonks: 0,
      best: 0,
      finishedAt: null,
      lastBonk: -1e9,
    }));
  }

  teamOf(id) {
    return this.teams.find((t) => t.ids.includes(id));
  }

  connected(id) {
    return Boolean(this.room.players.get(id)?.connected);
  }

  runner(t) {
    return t.ids[runnerIndex(t.ids.length, t.rot)];
  }

  keepers(t) {
    const r = this.runner(t);
    return t.ids.length === 1 ? [] : t.ids.filter((id) => id !== r);
  }

  initFor(id) {
    const t = this.teamOf(id);
    return {
      duration: this.duration,
      startAt: this.startAt,
      course: this.course,
      team: t ? t.ids : [],
      teams: this.teams.map((x) => x.ids),
      trio: Boolean(t && t.ids.length >= 3),
      rots: t ? t.rots : 1,
    };
  }

  begin(now) {
    this.startAt = now;
  }

  nowMs(now) {
    return this.startAt != null ? Math.min(this.duration * 1000, now - this.startAt) : 0;
  }

  input(id, msg, now) {
    const t = this.teamOf(id);
    if (!t) return;
    this.present.add(id);
    if (msg.k === 'run') t.runIn[id] = Boolean(msg.on);
    else if (msg.k === 'hold') t.holdIn[id] = Boolean(msg.on);
  }

  teamEvent(t, ev) {
    this.room.broadcastEvent({ ...ev, team: t.key });
  }

  gateAt(x0, x1) {
    for (const g of this.course.gates) if (x1 > g.x && x0 < g.x + g.w) return g;
    return null;
  }

  stepTeam(t, T, dt) {
    if (t.finishedAt != null) return;
    const solo = t.ids.length === 1;
    const runner = this.runner(t);
    const keepers = this.keepers(t);
    // ── role rotation: swap at each share of the course OR of the clock,
    // whichever comes first, so a quick team still plays both jobs and a
    // stuck team still lets the keeper run. Wait until the runner is clear.
    const nextAt = ((t.rot + 1) / t.rots) * this.duration * 1000;
    const nextX = ((t.rot + 1) / t.rots) * this.course.length;
    if (t.rot + 1 < t.rots && (T >= nextAt || t.x >= nextX) && !t.swapPending) {
      t.swapPending = true;
      t.swapAskedAt = T;
    }
    if (t.swapPending) {
      const clear = !this.gateAt(t.x - CUSTODY.rw, t.x + CUSTODY.rw);
      if ((clear && T >= t.flatUntil) || T >= t.swapAskedAt + CUSTODY.swapGraceMs) {
        t.swapPending = false;
        t.rot += 1;
        // a forced swap never leaves anyone standing under a crusher
        const under = this.gateAt(t.x - CUSTODY.rw, t.x + CUSTODY.rw);
        if (under) t.x = Math.min(this.course.length, under.x + under.w + CUSTODY.rw + 0.05);
        t.swapUntil = T + CUSTODY.swapPauseMs;
        t.v = 0;
        t.runIn = {};
        t.holdIn = {};
        this.teamEvent(t, { e: 'cu_swap', runner: this.runner(t), keepers: this.keepers(t), rot: t.rot });
      }
    }
    const pausing = T < t.swapUntil;
    // ── keepers: grip drains while holding; a slip forces a release
    const drain = keepers.length >= 2 ? CUSTODY.trioDrain : CUSTODY.drain;
    let slipped = null;
    const holding = {};
    for (const k of keepers) {
      const gone = !this.connected(k);
      if (gone) {
        // A missing keeper never traps the team: the producers hold for them.
        holding[k] = true;
        continue;
      }
      const want = Boolean(t.holdIn[k]) && !t.slip[k] && !pausing;
      if (want) {
        t.grip[k] = Math.max(0, t.grip[k] - drain * dt);
        if (t.grip[k] <= 0) {
          t.slip[k] = true;
          t.slips[k] += 1;
          slipped = k;
          this.teamEvent(t, { e: 'cu_slip', who: k });
        }
      } else {
        t.grip[k] = Math.min(1, t.grip[k] + CUSTODY.recover * dt);
        if (t.slip[k] && t.grip[k] >= CUSTODY.relock && !t.holdIn[k]) t.slip[k] = false;
      }
      holding[k] = want && !t.slip[k];
    }
    // ── gates: one shared height per lane (frozen while the roles swap)
    if (!pausing) {
      const open = solo ? true : keepers.length > 0 && keepers.every((k) => holding[k]);
      if (t.open && !open) {
        // record why the gates are coming down, for the ledger and receipts
        t.closeCause = slipped ? 'slip' : 'release';
        t.closeBy = slipped || keepers.find((k) => !holding[k]) || null;
      }
      t.open = open;
      t.gateH = Math.max(0, Math.min(1, t.gateH + (open ? dt / CUSTODY.riseS : -dt / CUSTODY.fallS)));
    }
    // ── runner
    const flat = T < t.flatUntil;
    const wantRun = !pausing && !flat && Boolean(t.runIn[runner]) && this.connected(runner);
    t.v = wantRun ? Math.min(CUSTODY.runMax, t.v + CUSTODY.accel * dt) : Math.max(0, t.v - CUSTODY.decel * dt);
    if (flat) t.v = 0;
    const rw = CUSTODY.rw;
    const low = t.gateH < CUSTODY.hitBelow;
    const inside = this.gateAt(t.x - rw, t.x + rw);
    if (low && inside && !flat) {
      // the gate came down on the runner
      t.squashes.push({ t: T, runner, keeper: t.closeBy, cause: t.closeCause || 'release', gate: this.course.gates.indexOf(inside) });
      t.flatUntil = T + CUSTODY.flatMs;
      t.v = 0;
      this.teamEvent(t, { e: 'cu_squash', runner, keeper: t.closeBy, cause: t.closeCause || 'release', x: t.x });
      t.x = Math.max(0, inside.x - rw - CUSTODY.backOff);
      return;
    }
    let nx = t.x + t.v * dt;
    if (low) {
      const ahead = this.gateAt(nx - rw, nx + rw);
      if (ahead && !inside) {
        // walking into a gate that is already down just stops you
        nx = Math.max(t.x, ahead.x - rw - 0.001);
        if (t.v > 2 && T - t.lastBonk > 600) {
          t.lastBonk = T;
          t.bonks += 1;
          this.teamEvent(t, { e: 'cu_bonk', runner });
        }
        t.v = 0;
      }
    }
    t.x = nx;
    t.best = Math.max(t.best, t.x);
    if (t.x >= this.course.length) {
      t.x = this.course.length;
      t.finishedAt = T;
      this.teamEvent(t, { e: 'cu_finish', t: T });
    }
  }

  tick(now) {
    if (this.startAt == null) return;
    const T = this.nowMs(now);
    const dt = Math.min(0.05, Math.max(0, (T - this.T) / 1000));
    this.T = T;
    if (dt <= 0) return;
    for (const t of this.teams) this.stepTeam(t, T, dt);
  }

  isDone(now) {
    if (this.startAt == null) return false;
    return this.nowMs(now) >= this.duration * 1000 || this.teams.every((t) => t.finishedAt != null);
  }

  /**
   * The TV's live board: how far each team has got, best first. Public facts
   * only: every lane's progress, its runner, swaps and flattenings are on every
   * phone. It never names the keeper behind a flattening, and never says
   * whether it was a slip or a release: that is what the secret deal pays for.
   * @returns {{ title: string, callout: { ids: string[], text: string } | null, rows: { ids: string[], text: string, pct: number, tag: string }[] } | null}
   */
  liveBoard() {
    if (!this.teams.length) return null;
    const L = this.course.length;
    const T = this.T;
    const order = this.teams.slice().sort((a, b) => this.score(b) - this.score(a) || a.ti - b.ti);
    const rows = order.map((t) => {
      const done = t.finishedAt != null;
      const n = t.squashes.length;
      let tag = '';
      if (done) tag = 'MADE IT';
      else if (T < t.flatUntil) tag = 'FLAT!';
      else if (t.swapPending || T < t.swapUntil) tag = 'SWAP';
      else if (n) tag = `FLAT ×${n}`;
      return {
        ids: t.ids.slice(),
        text: done ? `${(t.finishedAt / 1000).toFixed(1)} s` : `${Math.floor(Math.min(1, t.best / L) * 100)}%`,
        pct: Math.max(0, Math.min(1, t.best / L)),
        tag,
      };
    });
    // the moment: the latest flattening (2.5 s), a team reaching the end (3 s), else the leader
    let squash = null;
    for (const t of this.teams) {
      const s = t.squashes[t.squashes.length - 1];
      if (s && s.runner && T - s.t <= 2500 && (!squash || s.t > squash.t)) squash = s;
    }
    const fin = this.teams.filter((t) => t.finishedAt != null && T - t.finishedAt <= 3000).sort((a, b) => b.finishedAt - a.finishedAt)[0];
    // only call a leader the room can see: a finish, or a whole percent ahead
    const lead = order[0];
    const second = order[1];
    const clearLead = lead && lead.best > 3 && (!second || (lead.finishedAt != null ? second.finishedAt == null || lead.finishedAt < second.finishedAt : rows[0].text !== rows[1].text));
    let callout = null;
    if (squash) callout = { ids: [squash.runner], text: 'GOT FLATTENED!' };
    else if (fin) callout = { ids: fin.ids.slice(), text: 'MADE IT!' };
    else if (clearLead) callout = { ids: lead.ids.slice(), text: lead.finishedAt != null ? 'MADE IT FIRST!' : `${lead.ids.length > 1 ? 'ARE' : 'IS'} IN FRONT!` };
    return { title: 'FIRST TEAM TO THE END', callout, rows };
  }

  snapshotFor(id) {
    // every lane is public: positions, gates, roles, grip
    return {
      g: 'custody',
      t: this.T,
      tm: this.teams.map((t) => [
        Math.round(t.x * 100) / 100,
        Math.round(t.v * 100) / 100,
        Math.round(t.gateH * 1000) / 1000,
        t.rot,
        t.flatUntil > this.T ? 1 : 0,
        t.finishedAt,
        this.keepers(t).map((k) => Math.round(t.grip[k] * 100) / 100),
        this.keepers(t).map((k) => (t.slip[k] ? 1 : 0)),
        this.keepers(t).map((k) => (t.holdIn[k] && !t.slip[k] ? 1 : 0)),
        t.swapUntil > this.T || t.swapPending ? 1 : 0,
        t.squashes.length,
      ]),
    };
  }

  score(t) {
    if (t.finishedAt != null) return 2 + (1 - t.finishedAt / (this.duration * 1000));
    return Math.min(1, t.best / this.course.length);
  }

  results() {
    const absent = this.roster.filter((id) => !this.present.has(id));
    const entries = this.teams.map((t) => ({
      id: t.key,
      score: this.score(t),
      valid: t.ids.some((id) => this.present.has(id)),
      tiebreak: t.squashes.length,
      meta: {
        members: t.ids,
        label: (t.finishedAt != null ? `made it in ${(t.finishedAt / 1000).toFixed(1)}s` : `${Math.round((t.best / this.course.length) * 100)}% of the way`) + (t.squashes.length ? ` · flattened ${t.squashes.length}×` : ''),
        solo: t.ids.length === 1,
      },
    }));
    const flatTeam = this.teams.slice().sort((a, b) => b.squashes.length - a.squashes.length)[0];
    const finished = this.teams.filter((t) => t.finishedAt != null).sort((a, b) => a.finishedAt - b.finishedAt);
    // per person: how often a gate came down on them, and whose custody it was in
    const flattened = {};
    const slips = {};
    for (const t of this.teams) {
      for (const s of t.squashes) {
        flattened[s.runner] = flattened[s.runner] || { n: 0, by: {} };
        flattened[s.runner].n += 1;
        if (s.keeper) flattened[s.runner].by[s.keeper] = (flattened[s.runner].by[s.keeper] || 0) + 1;
      }
      for (const [k, n] of Object.entries(t.slips)) if (n) slips[k] = n;
    }
    return {
      kind: 'team',
      entries,
      absent,
      highlights: {
        fastest: finished[0] ? finished[0].ids : null,
        clean: this.teams.filter((t) => t.ids.length > 1 && !t.squashes.length && t.best > this.course.length * 0.5).map((t) => t.ids),
        mostFlat: flatTeam && flatTeam.squashes.length >= 2 ? { ids: flatTeam.ids, n: flatTeam.squashes.length } : null,
        flattened,
        slips,
      },
      events: [],
    };
  }

  dealMet(deal) {
    if (deal.predicate !== 'custody_drop') return { met: false };
    const t = this.teamOf(deal.recipientId);
    if (!t) return { met: false };
    // Paid only for a gate the recipient let go of on purpose while a
    // teammate was under it. A grip slip is not a release.
    const hits = t.squashes.filter((s) => s.keeper === deal.recipientId && s.cause === 'release' && s.runner !== deal.recipientId);
    return { met: hits.length > 0, detail: { drops: hits.length, victim: hits[0]?.runner || null } };
  }

  onDisconnect() {}
  stop() {}
}
