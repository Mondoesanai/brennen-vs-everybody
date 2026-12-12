// Placement payouts. The published schedule is 1000, 800, 650, 500, 400,
// 300, then a 200 participation floor. With seven or fewer ranked entries the
// schedule is read top-down (two teams: 1000 / 800). With more entries the
// schedule is stretched so last place still lands on the 200 floor instead of
// a long flat tail of identical payouts.

export const SCHEDULE = [1000, 800, 650, 500, 400, 300, 200];
export const FLOOR = 200;

export function payoutForRank(rank, count) {
  if (count <= 0) return 0;
  const step = count - 1 <= 6 ? 1 : 6 / (count - 1);
  const idx = Math.min(6, (rank - 1) * step);
  const lo = Math.floor(idx);
  const hi = Math.min(6, lo + 1);
  const t = idx - lo;
  const raw = SCHEDULE[lo] + (SCHEDULE[hi] - SCHEDULE[lo]) * t;
  return Math.max(FLOOR, Math.round(raw / 10) * 10);
}

/**
 * Rank entries by score (higher is better) with standard competition ranking
 * (1, 2, 2, 4). Entries with valid:false are not ranked and get no payout.
 * @param {{id:string, score:number, valid?:boolean, tiebreak?:number}[]} entries
 *   tiebreak: lower is better (e.g. finish time). Only breaks exact score ties.
 * @returns {{id, score, rank, payout, valid}[]}
 */
export function rankAndPay(entries) {
  const valid = entries.filter((e) => e.valid !== false);
  const sorted = valid.slice().sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return (a.tiebreak ?? 0) - (b.tiebreak ?? 0);
  });
  const out = [];
  let prev = null;
  let prevRank = 0;
  sorted.forEach((e, i) => {
    const tied = prev && prev.score === e.score && (prev.tiebreak ?? 0) === (e.tiebreak ?? 0);
    const rank = tied ? prevRank : i + 1;
    out.push({ id: e.id, score: e.score, rank, payout: payoutForRank(rank, sorted.length), valid: true, meta: e.meta });
    prev = e;
    prevRank = rank;
  });
  for (const e of entries) if (e.valid === false) out.push({ id: e.id, score: e.score ?? 0, rank: null, payout: 0, valid: false, meta: e.meta });
  return out;
}

/**
 * Direct scoring (the arena): each entry's score already IS its payout,
 * computed from real contribution and capped at 1,000. Ranking is for the
 * results list only; ties share a rank.
 */
export function rankDirect(entries) {
  const valid = entries.filter((e) => e.valid !== false);
  const sorted = valid.slice().sort((a, b) => b.score - a.score || (a.tiebreak ?? 0) - (b.tiebreak ?? 0));
  const out = [];
  let prevScore = null;
  let prevRank = 0;
  sorted.forEach((e, i) => {
    const rank = prevScore === e.score ? prevRank : i + 1;
    out.push({ id: e.id, score: e.score, rank, payout: Math.max(0, Math.min(1000, Math.round(e.score / 10) * 10)), valid: true, meta: e.meta });
    prevScore = e.score;
    prevRank = rank;
  });
  for (const e of entries) if (e.valid === false) out.push({ id: e.id, score: e.score ?? 0, rank: null, payout: 0, valid: false, meta: e.meta });
  return out;
}

export function fmtPoints(n) {
  return Math.round(n).toLocaleString('en-US');
}
