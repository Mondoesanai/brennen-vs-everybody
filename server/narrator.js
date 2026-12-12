// The narrator. Dry, bright, short. Every line is produced from recorded
// events and explicit conditions (the event ledger), never from guesses about
// people. A few strongest receipts are shown per round, and no player is the
// subject of more than one, so attention is spread around.
import { GAMES } from '../shared/games.js';
import { fmtPoints } from '../shared/scoring.js';

const pick = (arr, seed) => arr[Math.abs(seed) % arr.length];

export function introLine(room, gid) {
  const star = room.starName();
  const m = room.match;
  const lines = {
    race: [`Round one. Choose your friends wisely.`, `Pick someone. You will understand why shortly.`],
    signal: [`Communication is the foundation of every relationship. Let's test yours.`, `Six colors. Two people. One of them might be on the payroll.`],
    maze: [`Two people. One brain. Statistically, that is not enough brain.`, `You each get half a steering wheel.`],
    pack: [`It's a camping trip. ${star} sent luggage.`, `Pack for the outdoors. Leave room for regret.`],
    arena: [`Everybody versus ${star}. Bring something.`, `${star} has been powered up. This was not a fair decision.`],
  };
  const arr = lines[gid] || ['Next challenge.'];
  return pick(arr, (m?.n || 1) + (m?.round || 0));
}

export function buildReceipts(room, { gid, res, ranked, dealOutcome, before, after }) {
  const m = room.match;
  const star = room.starName();
  const name = (id) => room.players.get(id)?.name || 'Someone';
  const seed = m.round * 7 + m.n;
  const cands = [];
  const add = (prio, ids, text, kind = 'roast') => cands.push({ prio, ids, text, kind });
  const roundEvents = m.events.filter((e) => e.round === m.round);
  const pledges = m.pledges[m.round] || {};

  // ── secret deals: only verified, paid events become betrayal receipts ──
  if (dealOutcome) {
    const rec = dealOutcome.recipientId;
    const d = m.deals.find((x) => x.round === m.round) || m.deal;
    const partners = d?.partnerIds || [];
    const partner = partners[0];
    const pledge = pledges[rec];
    if (dealOutcome.status === 'paid') {
      const lines = {
        signal: () => `${name(partner)} remembered ${numberWord(res.highlights?.maxLen) || 'all the'} colors. ${name(rec)} remembered their financial priorities.`,
        maze: () => `${name(partner)} brought directions. ${name(rec)} brought an invoice.`,
        pack: () => `${star}'s portrait made the trip. ${name(rec)} has been paid for their packing services.`,
        race: () => `${name(rec)} finished behind ${name(d?.rivalId)}. ${star} has financed a competitor.`,
      };
      add(100, [rec, ...partners], (lines[gid] || (() => `${name(rec)} took ${fmtPoints(dealOutcome.reward)} points from ${star}.`))(), 'betrayal');
      if (pledge === 'I WOULD NEVER' || pledge === 'TRUST ME') add(95, [rec], `Before the round, ${name(rec)} said “${pledge}.” Receipt attached.`, 'betrayal');
    } else if (dealOutcome.status === 'rejected') {
      add(70, [rec], pick([`${name(rec)} was offered ${fmtPoints(dealOutcome.reward)} points to betray ${name(partner)}. ${name(rec)} said no.`, `${name(rec)} turned down ${fmtPoints(dealOutcome.reward)} points. Loyal. Suspiciously loyal.`], seed), 'loyal');
    } else if (dealOutcome.status === 'unfulfilled') {
      add(65, [rec], `${name(rec)} accepted a secret deal. The deal did not happen. Nobody gets paid.`, 'info');
    }
  }

  // ── pairing history ──
  const forced = roundEvents.find((e) => e.type === 'forced_pair');
  const rejected = roundEvents.filter((e) => e.type === 'pair_rejected');
  for (const r of rejected.slice(0, 2)) {
    add(40, [r.from], pick([`${name(r.from)}'s application was not successful.`, `${name(r.from)} asked for ${name(r.to)}. ${name(r.to)} had other plans.`], seed + r.from.length), 'roast');
  }

  // ── game-specific ──
  const hl = res.highlights || {};
  if (gid === 'race') {
    const groups = m.groupsByRound[m.round] || [];
    const reqs = roundEvents.filter((e) => e.type === 'pair_request');
    const chose = (a, b) => reqs.some((e) => e.from === a && e.to === b);
    const rankOf = Object.fromEntries(ranked.map((r) => [r.id, r.rank]));
    for (const g of groups) {
      if (g.length < 2) continue;
      const sorted = g.slice().sort((a, b) => (rankOf[a] ?? 99) - (rankOf[b] ?? 99));
      const winner = sorted[0];
      for (const loser of sorted.slice(1)) {
        if (dealOutcome?.status === 'paid' && dealOutcome.recipientId === loser) continue;
        if (chose(loser, winner)) {
          const prior = (room.raceHistory || []).filter((h) => h.winner === winner && h.loser === loser).length;
          if (prior > 0) add(60, [winner, loser], `${name(winner)} has accepted ${name(loser)}'s request for further embarrassment.`);
          else add(55, [loser, winner], `${name(loser)} personally selected this problem.`);
        }
        room.raceHistory = room.raceHistory || [];
        room.raceHistory.push({ winner, loser });
      }
    }
    if (hl.comeback) add(58, [hl.comeback], `${name(hl.comeback)} was last at the halfway mark and finished ${ordinal(rankOf[hl.comeback])}. Respect.`, 'praise');
    if (hl.clean) add(35, [hl.clean], `${name(hl.clean)} cleared every barrier. Not one stumble.`, 'praise');
    if (hl.mostHits && hl.mostHits.hits >= 4) add(30, [hl.mostHits.id], `${name(hl.mostHits.id)} hit ${hl.mostHits.hits} barriers. The barriers are fine.`);
  }
  if (gid === 'signal') {
    if (hl.perfect) add(50, hl.perfect, `${hl.perfect.map(name).join(' and ')} made zero mistakes. An honest team. Somebody check the settings.`, 'praise');
    if (hl.replays && hl.replays.count >= 3) add(30, [hl.replays.id], `${name(hl.replays.id)} asked for ${hl.replays.count} replays. Management authorized every one.`);
    // Always have something true to say about the winners and the messiest team.
    const top = ranked.find((r) => r.rank === 1 && r.valid);
    const topIds = top?.meta?.members || [];
    if (top && topIds.length) add(18, topIds, `${topIds.map(name).join(' and ')} received ${numberWord(hl.teamStats?.[top.id]?.done) || 'the most'} signals. Clear communication. Rare.`, 'praise');
    const messy = Object.entries(hl.teamStats || {}).sort((a, b) => b[1].misses - a[1].misses)[0];
    if (messy && messy[1].misses >= 3) add(26, messy[1].ids, `${messy[1].ids.map(name).join(' and ')} pressed ${messy[1].misses} wrong buttons. The buttons were moving. That is the official excuse.`);
  }
  if (gid === 'maze') {
    if (hl.fastest) add(45, hl.fastest, `${hl.fastest.map(name).join(' and ')} escaped first. One brain was enough.`, 'praise');
    if (hl.pits && hl.pits.count >= 2) add(32, hl.pits.ids, `${hl.pits.ids.map(name).join(' and ')} found the same hole ${hl.pits.count} times. Consistency.`);
  }
  if (gid === 'pack') {
    for (const t of hl.teams || []) {
      if (t.portrait && !t.food && !t.tent) add(75, t.ids, `No food. No shelter. ${star} is attending in landscape orientation.`);
      else if (t.bowling && !t.water) add(42, t.ids, `${t.ids.map(name).join(' and ')} packed a bowling ball and no water. Priorities.`);
      else if (t.lost >= 3) add(38, t.ids, `${t.ids.map(name).join(' and ')} lost ${t.lost} items down the chutes. Packing is hard.`);
      const paidPortrait = dealOutcome?.status === 'paid' && t.ids.includes(dealOutcome.recipientId);
      if (t.portrait && !paidPortrait && !(t.portrait && !t.food && !t.tent)) add(58, t.ids, `${t.ids.map(name).join(' and ')} packed ${star}'s portrait for free. Loyalty, or a mistake.`);
      if (t.packed?.includes('fog')) add(34, t.ids, `${t.ids.map(name).join(' and ')} packed a fog machine. For atmosphere.`);
    }
    const best = (hl.teams || []).slice().sort((a, b) => b.value - a.value)[0];
    if (best && best.value > 0) add(18, best.ids, `${best.ids.map(name).join(' and ')} packed ${fmtPoints(best.value)} worth of useful stuff. Somebody here has camped before.`, 'praise');
  }
  if (gid === 'arena') {
    if (hl.defeated) add(90, [hl.finalHit].filter(Boolean), hl.finalHit ? `${name(hl.finalHit)} landed the final hit. ${star} has been defeated.` : `${star} has been defeated.`, 'praise');
    else add(80, [room.starId], `${star} survived the arena. Everyone else will be thinking about this.`, 'roast');
    if (hl.items?.length >= 2) {
      const [a, b] = hl.items;
      add(52, [a.id, b.id], `${name(a.id)} brought ${a.article}. ${name(b.id)} has arrived with ${b.article}.`);
    }
    if (hl.topDmg && hl.topDmg.id !== hl.finalHit) add(44, [hl.topDmg.id], `${name(hl.topDmg.id)} did ${hl.topDmg.dmg} damage. Somebody had to do the work.`, 'praise');
    if (!hl.defeated && hl.hpLeft != null && hl.hpLeft <= 15 && !hl.autopilot) add(70, [room.starId], `${star} survived with ${Math.max(1, hl.hpLeft)}% left. Nobody breathe.`, 'info');
    if (hl.armorBreaks >= 2) add(36, [room.starId], `The plot armor broke ${hl.armorBreaks} times. The writers are concerned.`, 'info');
    if (hl.bossKos >= 5) add(40, [room.starId], `${star} handed out ${hl.bossKos} knockouts. Powered up, as advertised.`, 'praise');
    if (hl.autopilot) add(60, [room.starId], `The producers drove ${star} for part of the fight. The connection has been spoken to.`, 'info');
    else if (hl.bossItem && hl.bossKos >= 2) add(28, [room.starId], `${star} defended the title with ${hl.bossItem}.`, 'info');
  }

  // ── forced pairing payoff ──
  if (forced) {
    const ids = forced.ids;
    const row = ranked.find((r) => (r.meta?.members || [r.id]).includes(ids[0]));
    if (row) add(48, ids, `${star} said: “${forced.line}” ${ids.map(name).join(' and ')} finished ${ordinal(row.rank)}.`);
  }

  // ── scoreboard: passing the star, recruits ──
  const passed = roundEvents.filter((e) => e.type === 'passed_star');
  for (const e of passed.slice(0, 2)) {
    const paidBefore = m.deals.some((d) => d.recipientId === e.id && d.status === 'paid');
    if (paidBefore) add(85, [e.id], `${name(e.id)} just passed ${star} on the scoreboard. ${star} has financed a competitor.`, 'roast');
    else add(45, [e.id], `${name(e.id)} just passed ${star}.`, 'info');
  }

  // ── absent ──
  for (const id of res.absent || []) add(20, [id], `${name(id)}'s phone is accepting answers this round too.`, 'roast');

  // choose the strongest few, one receipt per person
  cands.sort((a, b) => b.prio - a.prio);
  const used = new Set();
  const out = [];
  for (const c of cands) {
    if (out.length >= 3) break;
    if (c.ids.some((id) => used.has(id)) && c.kind !== 'betrayal') continue;
    out.push({ text: c.text, ids: c.ids, kind: c.kind });
    c.ids.forEach((id) => used.add(id));
  }
  return out;
}

const WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
function numberWord(n) {
  return Number.isInteger(n) && n > 0 ? WORDS[n] || String(n) : null;
}

export function ordinal(n) {
  if (n == null) return '';
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}
