// The Trust Account — authoritative. Three steps inside the play phase:
//   pick    the star chooses one contestant (or the clock chooses the
//           contestant closest to him on the scoreboard)
//   decide  star: TRUST | PROTECT, partner: HELP | STEAL, everyone else
//           predicts HELP | STEAL. Locked choices are never sent to anyone
//           else before the reveal.
//   reveal  the outcome is broadcast once and paid once (ledger keys).
import { TRUST, stakeFor, trustPayoff } from '../../shared/trust.js';
import { makeRng } from '../../shared/rng.js';

const STAR_OPTS = ['trust', 'protect'];
const PARTNER_OPTS = ['help', 'steal'];
// The reveal is the show of the night: drumroll, a beat of silence, Brennan's
// card flips, a second drumroll, the partner's card flips, the money moves,
// then the jurors who called it. The client choreographs against this length
// (REVEAL_BASE in client/src/games/trust.js); it replaces TRUST.revealMs.
const REVEAL_MS = 11000;

export class TrustGame {
  constructor(room, { roster, seed, starId, fast }) {
    this.room = room;
    this.roster = roster.slice();
    this.starId = starId;
    this.rng = makeRng(seed ^ 0x7a57);
    this.contestants = this.roster.filter((id) => id !== starId);
    const m = room.match;
    this.totals = m ? m.ledger.totals(m.roster) : {};
    this.stake = stakeFor(this.totals[starId] ?? 0);
    const k = fast ? 0.2 : 1;
    this.ms = { pick: TRUST.pickMs * k, decide: TRUST.decideMs * k, lastCall: TRUST.lastCallMs * k, reveal: REVEAL_MS * k };
    this.duration = Math.ceil((this.ms.pick + this.ms.decide + this.ms.reveal) / 1000) + 2;
    this.snapHz = 8;
    this.step = 'pick';
    this.stepEnds = 0;
    this.startAt = null;
    this.partner = null;
    this.pickedBy = null; // 'star' | 'clock'
    this.starChoice = null;
    this.partnerChoice = null;
    this.preds = new Map(); // juror -> 'help'|'steal'
    this.present = new Set();
    this.outcome = null;
    this.facts = this.buildFacts();
  }

  // ───── facts: only recorded, verified events ─────
  buildFacts() {
    const m = this.room.match;
    const out = {};
    const ranked = this.roster.slice().sort((a, b) => (this.totals[b] ?? 0) - (this.totals[a] ?? 0));
    const starTotal = this.totals[this.starId] ?? 0;
    for (const id of this.contestants) {
      const deals = (m?.deals || []).filter((d) => d.recipientId === id);
      const paid = deals.filter((d) => d.status === 'paid').length;
      const rejected = deals.filter((d) => d.status === 'rejected').length;
      const total = this.totals[id] ?? 0;
      out[id] = { rank: ranked.indexOf(id) + 1, total, gap: total - starTotal, paid, rejected };
    }
    return out;
  }

  factLine(id) {
    const f = this.facts[id];
    const name = this.room.players.get(id)?.name || 'They';
    if (!f) return '';
    const words = ['no', 'one', 'two', 'three', 'four', 'five'];
    if (f.paid) return `${name} accepted ${words[f.paid] || f.paid} sabotage ${f.paid === 1 ? 'payment' : 'payments'} tonight.`;
    if (f.rejected) return `${name} turned down ${words[f.rejected] || f.rejected} secret ${f.rejected === 1 ? 'deal' : 'deals'} tonight.`;
    return `${name} has not taken a single secret deal tonight.`;
  }

  initFor(id) {
    return {
      duration: this.duration,
      startAt: this.startAt,
      stake: this.stake,
      contestants: this.contestants,
      starId: this.starId,
      // the pick list's evidence is for the star's decision
      facts: id === this.starId ? this.facts : null,
      ms: this.ms,
    };
  }

  connected(id) {
    return Boolean(this.room.players.get(id)?.connected);
  }

  begin(now) {
    this.startAt = now;
    this.step = 'pick';
    this.stepEnds = now + this.ms.pick;
    if (!this.contestants.length) this.toReveal(now);
  }

  jurors() {
    return this.contestants.filter((id) => id !== this.partner);
  }

  setPartner(id, by, now) {
    this.partner = id;
    this.pickedBy = by;
    this.step = 'decide';
    this.stepEnds = now + this.ms.decide;
    this.room.broadcastEvent({ e: 'tr_pick', partner: id, by, fact: this.factLine(id), ends: this.stepEnds });
  }

  /** The clock picks the contestant closest to the star's score. */
  autoPick(now) {
    const starTotal = this.totals[this.starId] ?? 0;
    const pool = this.contestants.filter((id) => this.connected(id));
    const list = pool.length ? pool : this.contestants;
    const best = Math.min(...list.map((id) => Math.abs((this.totals[id] ?? 0) - starTotal)));
    const near = list.filter((id) => Math.abs((this.totals[id] ?? 0) - starTotal) === best);
    this.setPartner(this.rng.pick(near), 'clock', now);
  }

  input(id, msg, now) {
    if (!this.roster.includes(id)) return;
    this.present.add(id);
    if (msg.k === 'pick') {
      if (this.step !== 'pick' || id !== this.starId) return;
      const pick = this.contestants[msg.c];
      if (!Number.isInteger(msg.c) || !pick) return;
      this.setPartner(pick, 'star', now);
      return;
    }
    if (msg.k === 'lock') {
      if (this.step !== 'decide') return;
      const c = msg.c;
      if (c !== 0 && c !== 1) return;
      if (id === this.starId) {
        if (this.starChoice) return;
        this.starChoice = STAR_OPTS[c];
      } else if (id === this.partner) {
        if (this.partnerChoice) return;
        this.partnerChoice = PARTNER_OPTS[c];
      } else if (this.jurors().includes(id)) {
        if (this.preds.has(id)) return;
        this.preds.set(id, PARTNER_OPTS[c]);
      } else return;
      // Who has locked is public; what they chose is not.
      this.room.broadcastEvent({ e: 'tr_lock', who: id });
      if (this.starChoice && this.partnerChoice) {
        const everyone = this.jurors().filter((j) => this.connected(j)).every((j) => this.preds.has(j));
        this.stepEnds = Math.min(this.stepEnds, now + (everyone ? 600 : this.ms.lastCall));
      }
    }
  }

  toReveal(now) {
    const defaulted = { star: false, partner: false };
    if (!this.starChoice) {
      this.starChoice = TRUST.defaults.star;
      defaulted.star = true;
    }
    if (this.partner && !this.partnerChoice) {
      this.partnerChoice = TRUST.defaults.partner;
      defaulted.partner = true;
    }
    const pay = this.partner ? trustPayoff(this.starChoice, this.partnerChoice, this.stake) : { star: 0, partner: 0, key: 'empty' };
    const jury = { help: [], steal: [] };
    for (const [j, p] of this.preds) jury[p].push(j);
    const right = this.partner ? jury[this.partnerChoice] : [];
    this.outcome = {
      partner: this.partner,
      pickedBy: this.pickedBy,
      star: this.starChoice,
      choice: this.partnerChoice,
      key: pay.key,
      stake: this.stake,
      pay: { star: pay.star, partner: pay.partner },
      defaulted,
      jury,
      right,
      fact: this.partner ? this.factLine(this.partner) : '',
      facts: this.partner ? this.facts[this.partner] : null,
    };
    this.step = 'reveal';
    this.stepEnds = now + this.ms.reveal;
    this.room.broadcastEvent({ e: 'tr_reveal', ...this.outcome, ends: this.stepEnds });
  }

  tick(now) {
    if (this.startAt == null) return;
    if (this.step === 'pick') {
      if (now >= this.stepEnds) this.autoPick(now);
    } else if (this.step === 'decide') {
      if (now >= this.stepEnds) this.toReveal(now);
    } else if (this.step === 'reveal') {
      if (now >= this.stepEnds) this.step = 'done';
    }
  }

  isDone() {
    return this.step === 'done';
  }

  snapshotFor(id) {
    const locked = { star: Boolean(this.starChoice), partner: Boolean(this.partnerChoice), jury: this.jurors().filter((j) => this.preds.has(j)) };
    const mine = id === this.starId ? this.starChoice : id === this.partner ? this.partnerChoice : this.preds.get(id) || null;
    return {
      g: 'trust',
      step: this.step,
      ends: this.stepEnds,
      partner: this.partner,
      stake: this.stake,
      locked,
      mine: this.step === 'decide' || this.step === 'reveal' || this.step === 'done' ? mine : null,
      out: this.step === 'reveal' || this.step === 'done' ? this.outcome : null,
    };
  }

  results() {
    const o = this.outcome;
    const bonuses = [];
    if (o && o.partner) {
      if (o.pay.star) bonuses.push({ playerId: this.starId, amount: o.pay.star, kind: 'trust', label: 'Trust Account' });
      if (o.pay.partner) bonuses.push({ playerId: o.partner, amount: o.pay.partner, kind: 'trust', label: 'Trust Account' });
      for (const j of o.right) bonuses.push({ playerId: j, amount: TRUST.predictBonus, kind: 'trust_call', label: 'Called it' });
    }
    return {
      kind: 'trust',
      entries: [],
      bonuses,
      absent: [],
      highlights: { trust: o },
      events: o && o.partner ? [{ type: 'trust', partner: o.partner, star: o.star, choice: o.choice, key: o.key }] : [],
    };
  }

  dealMet() {
    return { met: false };
  }

  onDisconnect() {}

  stop() {}
}

