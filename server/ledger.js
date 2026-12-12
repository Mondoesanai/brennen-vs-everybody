// The score ledger. Every payout carries an idempotency key, so a retried
// message, reconnect or duplicate result pass can never pay twice.

export class Ledger {
  constructor() {
    this.entries = [];
    this.keys = new Set();
  }

  award({ key, playerId, amount, kind, label, round }) {
    if (!key) throw new Error('ledger award needs a key');
    if (this.keys.has(key)) return false;
    if (!Number.isFinite(amount)) return false;
    this.keys.add(key);
    this.entries.push({ key, playerId, amount: Math.round(amount), kind, label, round, at: Date.now() });
    return true;
  }

  total(playerId) {
    let s = 0;
    for (const e of this.entries) if (e.playerId === playerId) s += e.amount;
    return s;
  }

  totals(ids) {
    const out = {};
    for (const id of ids) out[id] = 0;
    for (const e of this.entries) if (e.playerId in out) out[e.playerId] += e.amount;
    return out;
  }

  roundEntries(round) {
    return this.entries.filter((e) => e.round === round);
  }
}
