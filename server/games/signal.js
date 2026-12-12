// Signal Lost — authoritative. Each team runs its own stage clock: the
// instructor privately watches a color sequence, then talks the executor
// through it on a pad of drifting buttons. Roles rotate every stage.
// The executor never receives the sequence; the instructor receives it only
// while it is being shown (or replayed).
import { GAMES } from '../../shared/games.js';
import { SIGNAL, stageLength, isReversed, showDurationMs, makeSequence, teamScore } from '../../shared/signal.js';

// Timing forgiveness for first-timers (timing only; sequences and scoring are untouched).
// The first colors wait until the 3-2-1 "YOUR JOB" card has left the screen
// (it stays up ~2.6 s into play); later stages give the new Watcher a beat
// after the swap; and the swap screen stays up long enough to read.
const FIRST_SHOW_DELAY_MS = 2400;
const SHOW_DELAY_MS = 500;
const BETWEEN_MS = 2200; // was SIGNAL.betweenMs (1500)

export class SignalGame {
  constructor(room, { roster, groups, seed, deal, fast }) {
    this.room = room;
    this.roster = roster;
    this.seed = seed;
    this.deal = deal;
    this.duration = fast ? 14 : GAMES.signal.duration;
    this.snapHz = 10;
    this.startAt = null;
    this.tMs = 0;
    this.present = new Set();
    const teamsIds = (groups || [roster]).map((g) => g.filter((id) => roster.includes(id))).filter((g) => g.length);
    for (const id of roster) if (!teamsIds.some((g) => g.includes(id))) teamsIds.push([id]);
    this.teams = teamsIds.map((ids, ti) => ({
      key: `t${ti}`,
      ti,
      ids,
      trio: ids.length >= 3,
      stage: -1,
      st: 'wait',
      stT: 0,
      seq: [],
      len: 0,
      rev: false,
      pos: 0,
      mistakes: 0,
      correct: 0,
      replays: 0,
      stageReplays: 0,
      replayUntil: 0,
      freezeUntil: 0,
      stagesDone: 0,
      lastDoneT: 0,
      maxLenDone: 0,
      inst: null,
      ex: [],
      fieldSeed: 0,
      exGoneSince: null,
      instReplays: {},
      dealWrong: 0,
      wrongBy: {},
    }));
    this.lastPress = new Map();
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
    };
  }

  begin(now) {
    this.startAt = now;
    for (const t of this.teams) this.nextStage(t, 0);
  }

  nowMs(now) {
    return this.startAt ? now - this.startAt : 0;
  }

  nextStage(t, at) {
    t.stage += 1;
    const n = t.ids.length;
    // Rotate the instructor; skip people who are not connected when possible.
    let inst = t.ids[t.stage % n];
    for (let k = 0; k < n && !this.connected(inst); k++) inst = t.ids[(t.stage + k + 1) % n];
    t.inst = inst;
    t.ex = n === 1 ? [inst] : t.ids.filter((id) => id !== inst);
    t.len = stageLength(t.stage, t.trio);
    t.rev = isReversed(t.stage);
    t.seq = makeSequence(this.seed, t.ti, t.stage, t.len);
    t.pos = 0;
    t.stageReplays = 0;
    t.replayUntil = 0;
    t.freezeUntil = 0;
    t.fieldSeed = (this.seed ^ (t.ti * 2654435761) ^ (t.stage * 40503)) >>> 0;
    t.st = 'show';
    // stT may sit a moment in the future: clients show "GET READY" until then.
    t.stT = at + (t.stage === 0 ? FIRST_SHOW_DELAY_MS : SHOW_DELAY_MS);
    t.stageAt = at;
    t.exGoneSince = null;
    this.teamEvent(t, { e: 'sig_stage', stage: t.stage, inst: t.inst, ex: t.ex, len: t.len, rev: t.rev });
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
    const ms = this.nowMs(now);
    this.present.add(id);
    if (msg.k === 'press') {
      const c = Number(msg.id);
      if (!Number.isInteger(c) || c < 0 || c > 5) return;
      if (t.st !== 'input' || !t.ex.includes(id)) return;
      if (ms < t.freezeUntil || ms < t.replayUntil) return;
      // A resting finger or a double-fired click cannot press twice.
      const last = this.lastPress.get(id) || -1e9;
      if (ms - last < 110) return;
      this.lastPress.set(id, ms);
      const want = t.rev ? t.seq[t.len - 1 - t.pos] : t.seq[t.pos];
      if (c === want) {
        t.pos += 1;
        t.correct += 1;
        if (t.pos >= t.len) {
          t.stagesDone += 1;
          t.maxLenDone = Math.max(t.maxLenDone, t.len);
          t.lastDoneT = ms;
          t.st = 'between';
          t.stT = ms;
          this.teamEvent(t, { e: 'sig_done', by: id, c, stage: t.stage });
        } else this.teamEvent(t, { e: 'sig_ok', by: id, c, pos: t.pos });
      } else {
        t.mistakes += 1;
        t.wrongBy[id] = (t.wrongBy[id] || 0) + 1;
        t.freezeUntil = ms + SIGNAL.freezeMs;
        if (this.deal && this.deal.recipientId === id) t.dealWrong += 1;
        this.teamEvent(t, { e: 'sig_wrong', by: id, c, pos: t.pos });
      }
    } else if (msg.k === 'replay') {
      if (t.st !== 'input' || id !== t.inst) return;
      if (t.stageReplays >= SIGNAL.maxReplays || ms < t.replayUntil) return;
      t.stageReplays += 1;
      t.replays += 1;
      t.instReplays[id] = (t.instReplays[id] || 0) + 1;
      t.replayUntil = ms + showDurationMs(t.len);
      this.teamEvent(t, { e: 'sig_replay', by: id });
    }
  }

  tick(now) {
    const ms = this.nowMs(now);
    this.tMs = ms;
    for (const id of this.roster) if (this.connected(id)) this.present.add(id);
    for (const t of this.teams) {
      if (t.st === 'show' && ms >= t.stT + showDurationMs(t.len)) {
        t.st = 'input';
        t.stT = ms;
      } else if (t.st === 'between' && ms >= t.stT + BETWEEN_MS) {
        this.nextStage(t, ms);
      } else if (t.st === 'input') {
        // Dropped executor: after a short grace the instructor, who saw the
        // colors, enters them alone rather than the team stalling.
        const live = t.ex.filter((id) => this.connected(id));
        if (!live.length && t.inst && this.connected(t.inst) && !t.ex.includes(t.inst)) {
          t.exGoneSince ??= ms;
          if (ms - t.exGoneSince > 3000) {
            t.ex = [t.inst];
            t.exGoneSince = null;
            this.teamEvent(t, { e: 'sig_solo', id: t.inst });
          }
        } else t.exGoneSince = null;
      }
    }
  }

  isDone(now) {
    return this.nowMs(now) >= this.duration * 1000;
  }

  snapshotFor(id, now) {
    const ms = this.nowMs(now);
    const t = this.teamOf(id);
    const snap = { g: 'signal', t: ms, board: this.teams.map((x) => [x.key, x.stagesDone, teamScore(x)]) };
    if (!t) return snap;
    snap.team = {
      key: t.key,
      st: t.st,
      stage: t.stage,
      len: t.len,
      rev: t.rev,
      pos: t.pos,
      stT: t.stT,
      s0: t.stageAt,
      inst: t.inst,
      ex: t.ex,
      mistakes: t.mistakes,
      correct: t.correct,
      stagesDone: t.stagesDone,
      freezeUntil: t.freezeUntil,
      replayUntil: t.replayUntil,
      replaysLeft: SIGNAL.maxReplays - t.stageReplays,
      fieldSeed: t.fieldSeed,
      score: teamScore(t),
    };
    // Private: only the instructor, and only while the colors are on screen.
    const showing = t.st === 'show' || ms < t.replayUntil;
    if (id === t.inst && showing) snap.seq = t.seq;
    return snap;
  }

  /**
   * The TV's live board. Public facts only: the same team totals every phone's
   * scoreboard already shows (rounds cleared, score order), plus how far each
   * team is through its current round. Never the colors, never who is Watcher.
   * Ranked exactly like results(): score, then who finished their last round first.
   */
  liveBoard(now) {
    if (!this.teams.length) return null;
    const ms = this.nowMs(now);
    const tb = (t) => (t.stagesDone ? t.lastDoneT : 1e9);
    const order = this.teams.map((t) => ({ t, score: teamScore(t) })).sort((a, b) => b.score - a.score || tb(a.t) - tb(b.t));
    const top = Math.max(1, order[0].score);
    const rows = order.map(({ t, score }) => ({
      ids: t.ids,
      text: `${t.stagesDone} round${t.stagesDone === 1 ? '' : 's'}`,
      pct: Math.max(0, Math.min(1, score / top)),
      tag: t.st === 'between' ? 'CLEARED!' : t.st === 'input' ? `${t.pos}/${t.len}` : t.st === 'show' ? (t.rev ? 'BACKWARDS' : 'WATCHING') : '',
    }));
    const are = (ids) => (ids.length > 1 ? 'ARE' : 'IS');
    let callout = null;
    // The moment to yell: a team just cleared a round (the swap screen is up).
    const fresh = this.teams.filter((t) => t.st === 'between' && ms - t.stT < BETWEEN_MS).sort((a, b) => b.stT - a.stT)[0];
    if (fresh) callout = { ids: fresh.ids, text: `CLEARED ROUND ${fresh.stagesDone}!` };
    else if (order.length > 1 && order[0].score > 0 && order[0].score > order[1].score) callout = { ids: order[0].t.ids, text: `${are(order[0].t.ids)} IN FRONT!` };
    return { title: 'MOST ROUNDS CLEARED', callout, rows };
  }

  results() {
    const absent = this.roster.filter((id) => !this.present.has(id));
    const entries = this.teams.map((t) => ({
      id: t.key,
      score: teamScore(t),
      valid: t.ids.some((id) => this.present.has(id)),
      tiebreak: t.stagesDone ? t.lastDoneT : 1e9,
      meta: {
        members: t.ids,
        label: `${t.stagesDone} round${t.stagesDone === 1 ? '' : 's'} · ${t.mistakes} miss${t.mistakes === 1 ? '' : 'es'}`,
        solo: t.ids.length === 1,
      },
    }));
    const perfect = this.teams.find((t) => t.mistakes === 0 && t.stagesDone >= 2);
    let replays = null;
    for (const t of this.teams) for (const [pid, n] of Object.entries(t.instReplays)) if (!replays || n > replays.count) replays = { id: pid, count: n };
    const dealTeam = this.deal ? this.teamOf(this.deal.recipientId) : null;
    const maxLen = (dealTeam || this.teams.slice().sort((a, b) => b.maxLenDone - a.maxLenDone)[0])?.maxLenDone || 0;
    return {
      kind: 'team',
      entries,
      absent,
      highlights: { perfect: perfect ? perfect.ids : null, replays, maxLen: maxLen || null, teamStats: Object.fromEntries(this.teams.map((t) => [t.key, { ids: t.ids, done: t.stagesDone, misses: t.mistakes }])) },
      events: [],
    };
  }

  dealMet(deal) {
    if (deal.predicate !== 'signal_wrong_press') return { met: false };
    const t = this.teamOf(deal.recipientId);
    if (!t) return { met: false };
    return { met: t.dealWrong >= 1, detail: { wrongPresses: t.dealWrong } };
  }

  onDisconnect() {}
  stop() {}
}
