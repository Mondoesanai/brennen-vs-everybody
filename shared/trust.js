// The Trust Account — the closing twist after the arena. The star picks one
// contestant and stakes a quarter of his score. Both decide in private:
// the partner HELPs or STEALs, the star TRUSTs or PROTECTs. Everyone else
// predicts what the partner will do.
//
// Payoffs (S = stake). Chosen so neither side has a dominant choice:
//   TRUST + HELP     star +S/2   partner +S/2   (the account doubles, they split the new half)
//   TRUST + STEAL    star -S     partner +S     (the partner walks off with the stake)
//   PROTECT + HELP   star +S/5   partner +S/5   (safe, small cooperation bonus)
//   PROTECT + STEAL  star +3S/10 partner 0      (the theft fails; the star read it)
// The star should only TRUST if he is ~80% sure of a HELP; the partner is
// tempted to STEAL whenever they expect TRUST. Social pressure does the rest.

export const TRUST = {
  share: 0.25,
  minStake: 200,
  maxStake: 1000,
  pickMs: 16000,
  decideMs: 14000,
  // after both principals have locked, give the jury a short last call
  lastCallMs: 2500,
  revealMs: 11000, // two drumrolls; the server uses its own REVEAL_MS to match
  predictBonus: 100,
  defaults: { partner: 'help', star: 'protect' },
};

export function stakeFor(starTotal) {
  const raw = Math.max(0, starTotal) * TRUST.share;
  const s = Math.round(raw / 50) * 50;
  return Math.max(TRUST.minStake, Math.min(TRUST.maxStake, s));
}

const round50 = (n) => Math.round(n / 50) * 50;

/** {star, partner} point changes for a pair of choices. */
export function trustPayoff(starChoice, partnerChoice, S) {
  if (starChoice === 'trust' && partnerChoice === 'help') return { star: round50(S / 2), partner: round50(S / 2), key: 'split' };
  if (starChoice === 'trust' && partnerChoice === 'steal') return { star: -S, partner: S, key: 'stolen' };
  if (starChoice === 'protect' && partnerChoice === 'help') return { star: round50(S / 5), partner: round50(S / 5), key: 'safe' };
  return { star: round50((S * 3) / 10), partner: 0, key: 'caught' };
}

export const TRUST_STEPS = ['pick', 'decide', 'reveal', 'done'];
