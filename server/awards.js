// End-of-match awards. Every award is earned from something that really
// happened this match (a paid deal, a trust choice, finishing places); no
// award is invented. The client owns the jokes; the server sends facts.

/**
 * @param {{ starId: string, roster: string[], results: any[], events: any[], standings: {id:string,total:number}[] }} m
 * @returns {{ key: string, id: string, n?: number, of?: number }[]}
 */
export function buildAwards({ starId, roster, results, events, standings }) {
  const out = [];
  const taken = new Set();
  const give = (key, id, extra = {}) => {
    if (!id || taken.has(id) || !roster.includes(id)) return false;
    taken.add(id);
    out.push({ key, id, ...extra });
    return true;
  };

  // Trust: the finale's single choice is the loudest fact of the night.
  const trust = [...events].reverse().find((e) => e.type === 'trust' && e.partner);
  if (trust) give(trust.choice === 'steal' ? 'backstab' : 'loyal', trust.partner);

  // Deals: who took the star's money and actually did it.
  const paid = {};
  const refused = [];
  for (const r of results) {
    if (!r.deal) continue;
    if (r.deal.status === 'paid') paid[r.deal.recipientId] = (paid[r.deal.recipientId] || 0) + 1;
    else if (r.deal.status === 'rejected') refused.push(r.deal.recipientId);
  }
  const puppet = Object.entries(paid).sort((a, b) => b[1] - a[1])[0];
  if (puppet) give('puppet', puppet[0], { n: puppet[1] });
  for (const id of refused) if (give('incorruptible', id)) break;

  // Placing: rounds with ranked rows only (the finale has none).
  const ranked = results.filter((r) => r.rows?.some((row) => row.rank));
  const rankOf = (r, id) => r.rows.find((row) => row.ids.includes(id))?.rank ?? null;
  const wins = {};
  const aheadOfStar = {};
  for (const r of ranked) {
    const starRank = rankOf(r, starId);
    for (const row of r.rows) {
      if (!row.rank || !row.valid) continue;
      for (const id of row.ids) {
        if (id === starId) continue;
        if (row.rank === 1) wins[id] = (wins[id] || 0) + 1;
        if (starRank && row.rank < starRank) aheadOfStar[id] = (aheadOfStar[id] || 0) + 1;
      }
    }
  }
  const best = (o, min) => Object.entries(o).filter(([id, n]) => n >= min && !taken.has(id)).sort((a, b) => b[1] - a[1])[0];
  const nemesis = best(aheadOfStar, 1);
  if (nemesis) give('nemesis', nemesis[0], { n: nemesis[1], of: ranked.length });
  const shark = best(wins, 2);
  if (shark) give('shark', shark[0], { n: shark[1] });

  // Biggest single-round climb on the overall board.
  let climb = null;
  for (const r of results) {
    for (const st of r.standings || []) {
      if (st.id === starId || !st.prevRank) continue;
      const up = st.prevRank - st.rank;
      if (up >= 2 && !taken.has(st.id) && (!climb || up > climb.n)) climb = { id: st.id, n: up };
    }
  }
  if (climb) give('comeback', climb.id, { n: climb.n });

  // Dead last overall (if it isn't the star; the star gets their own).
  const last = standings[standings.length - 1];
  if (last && last.id !== starId && standings.length > 2) give('last', last.id);

  // Keep the reel short, then the star always closes it.
  const reel = out.slice(0, 4);
  const starPlace = standings.findIndex((s) => s.id === starId) + 1;
  const starKey = starPlace === 1 ? 'star_won' : starPlace === standings.length ? 'star_last' : 'star_mid';
  reel.push({ key: starKey, id: starId, n: starPlace, of: standings.length });
  return reel;
}
