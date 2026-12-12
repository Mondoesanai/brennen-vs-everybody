// Partner selection. Pairs form only by mutual choice while the clock runs
// (or by a producer-forced pairing). When time ends, outstanding one-way
// requests are honored if the target is still free, everyone else is paired
// at random, and an odd player out joins a pair as an explicit trio.
import { makeRng } from '../shared/rng.js';

export class Pairing {
  constructor(roster, seed, forced = []) {
    this.roster = roster.slice();
    this.rng = makeRng(seed);
    this.requests = new Map(); // from -> to
    this.groups = []; // arrays of ids
    this.forced = [];
    this.log = []; // {type, ...}
    for (const f of forced) {
      if (f.every((id) => this.roster.includes(id)) && f.every((id) => !this.partnerOf(id))) {
        this.groups.push(f.slice());
        this.forced.push(f.slice());
        this.log.push({ type: 'forced', ids: f.slice() });
      }
    }
  }

  partnerOf(id) {
    return this.groups.find((g) => g.includes(id)) || null;
  }

  unpaired() {
    return this.roster.filter((id) => !this.partnerOf(id));
  }

  /** Player `from` requests `to` (or cancels with null). Returns 'paired'|'requested'|'cancelled'|'invalid'. */
  request(from, to) {
    if (!this.roster.includes(from) || this.partnerOf(from)) return 'invalid';
    if (to == null) {
      this.requests.delete(from);
      return 'cancelled';
    }
    if (to === from || !this.roster.includes(to) || this.partnerOf(to)) return 'invalid';
    if (this.requests.get(from) === to) {
      this.requests.delete(from);
      return 'cancelled';
    }
    this.requests.set(from, to);
    this.log.push({ type: 'request', from, to });
    if (this.requests.get(to) === from) {
      this.groups.push([from, to]);
      this.requests.delete(from);
      this.requests.delete(to);
      this.log.push({ type: 'mutual', ids: [from, to] });
      this.dropRequestsTo([from, to]);
      return 'paired';
    }
    return 'requested';
  }

  dropRequestsTo(ids) {
    for (const [f, t] of [...this.requests]) {
      if (ids.includes(t)) {
        this.requests.delete(f);
        this.log.push({ type: 'rejected', from: f, to: t, by: this.partnerOf(t) });
      }
    }
  }

  isSettled() {
    return this.unpaired().length <= 1;
  }

  /** Final resolution when the timer ends. Returns groups (pairs + at most one trio). */
  resolve() {
    // 1) honor one-way requests whose target is still free, in random order
    const requesters = this.rng.shuffle([...this.requests.keys()]);
    for (const from of requesters) {
      const to = this.requests.get(from);
      if (to == null) continue;
      if (this.partnerOf(from) || this.partnerOf(to)) continue;
      this.groups.push([from, to]);
      this.log.push({ type: 'granted', ids: [from, to] });
      this.requests.delete(from);
      this.dropRequestsTo([from, to]);
    }
    // 2) random pairs for the rest
    const rest = this.rng.shuffle(this.unpaired());
    while (rest.length >= 2) {
      const a = rest.shift();
      const b = rest.shift();
      this.groups.push([a, b]);
      this.log.push({ type: 'random', ids: [a, b] });
    }
    // 3) odd player joins a pair as a trio, preferring the pair they asked for
    if (rest.length === 1) {
      const solo = rest[0];
      const wanted = this.requests.get(solo);
      let target = wanted ? this.groups.find((g) => g.length === 2 && g.includes(wanted)) : null;
      if (!target) {
        const pairs = this.groups.filter((g) => g.length === 2);
        target = pairs.length ? this.rng.pick(pairs) : null;
      }
      if (target) {
        target.push(solo);
        this.log.push({ type: 'trio', ids: target.slice(), joined: solo });
      } else {
        this.groups.push([solo]);
        this.log.push({ type: 'solo', ids: [solo] });
      }
    }
    // Any remaining outstanding requests were not granted.
    for (const [f, t] of this.requests) this.log.push({ type: 'rejected', from: f, to: t, by: this.partnerOf(t) });
    this.requests.clear();
    return this.groups.map((g) => g.slice());
  }
}

/** Pair a roster with no choice (fallback / tests). */
export function autoGroups(roster, seed) {
  const p = new Pairing(roster, seed);
  return p.resolve();
}
