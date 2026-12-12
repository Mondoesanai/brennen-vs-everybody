// The narrator. Dry, bright, short. Every line is produced from recorded
// events and explicit conditions (the event ledger), never from guesses about
// people. A few strongest receipts are shown per round, and no player is the
// subject of more than one, so attention is spread around.
import { GAMES } from '../shared/games.js';
import { fmtPoints } from '../shared/scoring.js';
import { fmtMetres } from '../shared/stack.js';

const pick = (arr, seed) => arr[Math.abs(seed) % arr.length];
/** "A", "A and B", "A, B and C" */
const listNames = (xs) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`);

export function introLine(room, gid) {
  const star = room.starName();
  const m = room.match;
  const lines = {
    race: [
      `Pick a partner. Choose wisely. Or don't. We'll handle it.`,
      `Grab someone you trust. That's adorable.`,
      `It's a race. ${star} has been stretching since Tuesday.`,
    ],
    signal: [
      `Six colors. Two people. One of them might be on ${star}'s payroll.`,
      `Say it with colors. Words are for people who trust each other.`,
      `A test of friendship. Most friendships will not pass.`,
    ],
    maze: [
      `Two people. Half a steering wheel each. Good luck, honestly.`,
      `You drive together. Like a couple in a parking lot. Arguing.`,
      `There's a pit. It's very funny. For everyone watching.`,
    ],
    pack: [
      `It's a camping trip. ${star} packed his feelings. Leave room.`,
      `Fill the suitcase. Do not let ${star} sit on it.`,
      `Pack smart. One wrong sock and it's over.`,
    ],
    arena: [
      `Everybody versus ${star}. Finally, some justice.`,
      `${star} has been powered up. HR has been notified.`,
      `It's ${star} against the world. The world brought snacks.`,
    ],
    trust: [
      `One last thing. ${star} has to trust somebody. Yikes.`,
      `The Trust Account is open. Friendship now has a price tag.`,
      `${star} picks a partner. That partner picks: help him, or rob him.`,
    ],
    pass: [
      `It's going to pop. Make sure it's on somebody else's phone.`,
      `Pass it fast. Do not be the one holding it. Please.`,
      `Hot potato, but the potato has a grudge.`,
    ],
    stack: [
      `Build a tower. Keep your story straight. Do NOT touch the vase.`,
      `If it falls, blame ${star}. Everyone else is.`,
      `Teamwork! Also there's a vase. It's very expensive. Don't.`,
    ],
    custody: [
      `One of you runs. One of you holds the gate. Hold it. HOLD IT.`,
      `Your life is in your partner's thumb. Hope they ate breakfast.`,
      `Hold that gate like it owes you money.`,
    ],
    elevator: [
      `Going up. Keep it level. Your friendships, too.`,
      `Balance the elevator. Grab the golden suitcase. Don't fall. Easy.`,
      `Elevator rules: stand still, face forward, betray nobody. Ha.`,
    ],
  };
  const arr = lines[gid] || ['Next challenge.'];
  return pick(arr, (m?.n || 1) * 7 + (m?.round || 0) + (m?.seed || 0));
}

export function buildReceipts(room, { gid, res, ranked, dealOutcome, dealEvidence, before, after }) {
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
        race: () => pick([`${name(rec)} finished behind ${name(d?.rivalId)}. ${star}'s plan worked.`, `${name(rec)} ran like their shoes were full of soup. On purpose. For money.`, `${name(rec)} lost to ${name(d?.rivalId)} on purpose. Oscar-worthy.`], seed),
        pass: () => `${name(rec)} threw the problem at ${name(d?.rivalId)} ${numberWord(dealEvidence?.passes) || 'several'} times. ${star} ordered every throw.`,
        elevator: () => `${name(rec)} let go of the ${(dealEvidence?.item || 'luggage').toLowerCase()} right at the edge. ${star} ordered the trip down.`,
        stack: () => `The vase was worth $40,000. The last hands on it belonged to ${name(dealEvidence?.by || rec)}. ${star} asked for this.`,
        custody: () => `The gate was in ${name(rec)}'s custody. ${name(dealEvidence?.victim || partner)} was under it. ${name(rec)}'s grip was fine.`,
      };
      add(100, [rec, ...partners], (lines[gid] || (() => `${name(rec)} took ${fmtPoints(dealOutcome.reward)} points from ${star}.`))(), 'betrayal');
      if (pledge === 'I WOULD NEVER' || pledge === 'PINKY PROMISE') add(95, [rec], `Before the round, ${name(rec)} said “${pledge}.” Receipt attached.`, 'betrayal');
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
    if (hl.perfect) add(50, hl.perfect, `${listNames(hl.perfect.map(name))} made zero mistakes. An honest team. Somebody check the settings.`, 'praise');
    if (hl.replays && hl.replays.count >= 3) add(30, [hl.replays.id], `${name(hl.replays.id)} asked for ${hl.replays.count} replays. Management authorized every one.`);
    // Always have something true to say about the winners and the messiest team.
    const top = ranked.find((r) => r.rank === 1 && r.valid);
    const topIds = top?.meta?.members || [];
    if (top && topIds.length) add(18, topIds, `${listNames(topIds.map(name))} received ${numberWord(hl.teamStats?.[top.id]?.done) || 'the most'} signals. Clear communication. Rare.`, 'praise');
    const messy = Object.entries(hl.teamStats || {}).sort((a, b) => b[1].misses - a[1].misses)[0];
    if (messy && messy[1].misses >= 3) {
      const won = topIds.length && messy[1].ids.every((id) => topIds.includes(id));
      add(26, messy[1].ids, won ? `${listNames(messy[1].ids.map(name))} pressed ${messy[1].misses} wrong buttons and STILL won.` : `${listNames(messy[1].ids.map(name))} pressed ${messy[1].misses} wrong buttons. The buttons were moving. That’s the official excuse.`, won ? 'praise' : undefined);
    }
  }
  if (gid === 'maze') {
    if (hl.fastest) add(45, hl.fastest, `${listNames(hl.fastest.map(name))} escaped first. One brain was enough.`, 'praise');
    if (hl.pits && hl.pits.count >= 2) add(32, hl.pits.ids, `${listNames(hl.pits.ids.map(name))} found the same hole ${hl.pits.count} times. Consistency.`);
  }
  if (gid === 'pack') {
    for (const t of hl.teams || []) {
      if (t.portrait && !t.food && !t.tent) add(75, t.ids, `No food. No shelter. ${star} is attending in landscape orientation.`);
      else if (t.bowling && !t.water) add(42, t.ids, `${listNames(t.ids.map(name))} packed a bowling ball and no water. Priorities.`);
      else if (t.lost >= 3) add(38, t.ids, `${listNames(t.ids.map(name))} lost ${t.lost} items down the holes. Packing is hard.`);
      const paidPortrait = dealOutcome?.status === 'paid' && t.ids.includes(dealOutcome.recipientId);
      if (t.portrait && !paidPortrait && !(t.portrait && !t.food && !t.tent)) add(58, t.ids, `${listNames(t.ids.map(name))} packed ${star}'s portrait for free. Loyalty, or a mistake.`);
      if (t.packed?.includes('fog')) add(34, t.ids, `${listNames(t.ids.map(name))} packed a fog machine. For atmosphere.`);
    }
    const best = (hl.teams || []).slice().sort((a, b) => b.value - a.value)[0];
    if (best && best.value > 0) add(18, best.ids, `${listNames(best.ids.map(name))} packed ${fmtPoints(best.value)} points of real survival gear. Suspicious.`, 'praise');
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

  if (gid === 'pass') {
    const buzzer = hl.buzzer || [];
    for (const id of buzzer.slice(0, 2)) add(62, [id], `${name(id)} was holding it when the buzzer went. Timing is a skill.`);
    if (hl.most) add(56, [hl.most.id], `${name(hl.most.id)} was caught holding it ${numberWord(hl.most.n) || hl.most.n} times. The problem has chosen a favorite.`);
    const airCounts = {};
    for (const id of hl.air || []) airCounts[id] = (airCounts[id] || 0) + 1;
    const airTop = Object.entries(airCounts).sort((a, b) => b[1] - a[1])[0];
    if (airTop) add(46, [airTop[0]], airTop[1] >= 2 ? `${name(airTop[0])} threw ${numberWord(airTop[1])} problems that went off mid-air. Blame travels with the throw.` : `${name(airTop[0])} threw it a little too late. It went off mid-air.`);
    const paidPass = dealOutcome?.status === 'paid' && hl.fav && dealOutcome.recipientId === hl.fav.id;
    if (hl.fav && !paidPass) add(40, [hl.fav.id, hl.fav.to], `${name(hl.fav.id)} threw it to ${name(hl.fav.to)} ${numberWord(hl.fav.n) || hl.fav.n} times. Unpaid. Just personal.`);
    const clean = hl.clean || [];
    if (clean.length === 1) add(50, clean, `${name(clean[0])} never got caught. Not once.`, 'praise');
    else if (clean.length > 1) add(22, clean.slice(0, 3), `${listNames(clean.slice(0, 3).map(name))} never got caught. Quick hands.`, 'praise');
  }

  if (gid === 'elevator') {
    // every team has its own golden suitcase: one strong line for the best claim,
    // then the other winners in one roll call instead of the same line twice
    const claims = (hl.golden || []).map((c) => ({ ...c, team: (hl.teams || []).find((x) => x.ids.includes(c.id)) })).sort((a, b) => (b.team?.floors || 0) - (a.team?.floors || 0));
    const [top, ...rest] = claims;
    if (top) {
      const mates = (top.team?.ids || []).filter((id) => id !== top.id);
      add(72, [top.id, ...mates], top.team && top.team.floors >= 8 ? (mates.length ? `The golden suitcase landed in ${name(top.id)}'s corner. ${name(top.id)}: +300. ${listNames(mates.map(name))}: a lovely view.` : `The golden suitcase landed in ${name(top.id)}'s corner, ${top.team.floors} floors up. +300.`) : `The golden suitcase ended up in ${name(top.id)}'s corner. ${name(top.id)} is 300 points richer. The elevator is ${top.team ? top.team.floors : 'a few'} floors up.`);
    }
    if (rest.length) {
      const who = rest.map((c) => name(c.id));
      const list = who.length > 1 ? `${who.slice(0, -1).join(', ')} and ${who[who.length - 1]}` : who[0];
      add(50, rest.map((c) => c.id), who.length > 1 ? `${list} also ended up with golden suitcases in their corners. Plus 300 each.` : `${list}'s corner got a golden suitcase too. Plus 300.`);
    }
    for (const t of hl.teams || []) {
      if (t.goldenLost) add(60, t.ids, `${listNames(t.ids.map(name))} lost the golden suitcase down the shaft. Nobody gets the 300.`);
      else if (t.lost >= 4) add(40, t.ids, `${listNames(t.ids.map(name))} dropped ${numberWord(t.lost) || t.lost} bags down the shaft. Each one cost a floor.`);
      else if (t.dropped >= 6 && t.lost === 0) add(44, t.ids, `${listNames(t.ids.map(name))} kept every single bag on board. Careful people.`, 'praise');
      if (t.stallSec >= 20) add(30, t.ids, `${listNames(t.ids.map(name))} spent ${t.stallSec} seconds stalled between floors. Cosy.`);
    }
    if (hl.highest && hl.highest.floors >= 5) add(46, hl.highest.ids, `${listNames(hl.highest.ids.map(name))} rode it up ${hl.highest.floors} floors. Level heads.`, 'praise');
  }

  if (gid === 'custody') {
    const paidRec = dealOutcome?.status === 'paid' ? dealOutcome.recipientId : null;
    const flat = Object.entries(hl.flattened || {}).sort((a, b) => b[1].n - a[1].n);
    for (const [runner, f] of flat.slice(0, 2)) {
      const top = Object.entries(f.by).sort((a, b) => b[1] - a[1])[0];
      if (!top || top[0] === paidRec) continue;
      if (f.n >= 2) add(54, [runner, top[0]], `${name(runner)} was flattened ${numberWord(f.n) || f.n} times. The gate was in ${name(top[0])}'s custody.`);
      else add(34, [runner, top[0]], `${name(runner)} got flattened once. ${name(top[0])} would like to talk about grip strength.`);
    }
    const slipTop = Object.entries(hl.slips || {}).sort((a, b) => b[1] - a[1])[0];
    if (slipTop && slipTop[1] >= 2) add(30, [slipTop[0]], `${name(slipTop[0])}'s grip gave out ${numberWord(slipTop[1]) || slipTop[1]} times. Hold less, more often.`);
    if (hl.fastest) add(46, hl.fastest, `${listNames(hl.fastest.map(name))} made it to the end first. Excellent custody.`, 'praise');
    for (const ids of (hl.clean || []).slice(0, 1)) if (!hl.fastest || ids.join() !== hl.fastest.join()) add(40, ids, `${listNames(ids.map(name))} got through without a single flattening. An honest team. Somebody check the settings.`, 'praise');
  }

  if (gid === 'stack') {
    const paidRec = dealOutcome?.status === 'paid' ? dealOutcome.recipientId : null;
    const names = (ids) => listNames(ids.map(name));
    const alibis = hl.alibis || [];
    for (const t of hl.teams || []) {
      // a vase break nobody was paid for is an accident until proven otherwise
      if (t.vase && !(paidRec && t.ids.includes(paidRec))) {
        if (t.vase.by) add(52, [t.vase.by], pick([`${name(t.vase.by)} was the last to touch the vase. It was an accident. Probably.`, `The vase did not survive ${name(t.vase.by)}. Nobody paid for that one.`], seed), 'roast');
        else add(30, t.ids, `The vase fell on its own. Nobody is under suspicion. Officially.`, 'info');
      }
      if (t.buzzer != null && t.buzzer - t.height >= 60) add(60, t.ids, `${names(t.ids)} had ${fmtMetres(t.buzzer)} at the buzzer. Two seconds later: ${fmtMetres(t.height)}.`);
      else if (t.collapses >= 2) add(30, t.ids, `${names(t.ids)}'s tower fell ${numberWord(t.collapses) || t.collapses} times. Every alibi has a few holes.`);
      if (t.count < 2) add(28, t.ids, `${names(t.ids)} brought nothing to Exhibit A. No tower, no alibi.`);
      const mine = alibis.filter((a) => t.ids.includes(a.id));
      const held = mine.filter((a) => a.ok);
      const failed = mine.filter((a) => !a.ok);
      if (held.length && failed.length) {
        const [a, b] = [held[0], failed[0]];
        add(56, [a.id, b.id], `${name(a.id)}'s story: ${a.short}. ${name(b.id)}'s story: ${b.short}. Same tower. Only one story held up.`);
      } else if (mine.length >= 2 && held.length === mine.length) add(44, t.ids, `${names(t.ids)} kept every story straight. Same tower, different alibis.`, 'praise');
    }
    if (hl.tallest) {
      const t = (hl.teams || []).find((x) => x.ids.join() === hl.tallest.join());
      if (t) add(20, t.ids, `${names(t.ids)} built ${fmtMetres(t.height)} on Exhibit A. The tallest alibi in the room.`, 'praise');
    }
  }

  if (gid === 'trust' && hl.trust?.partner) {
    const t = hl.trust;
    const p = name(t.partner);
    const pts = fmtPoints(Math.abs(t.pay.partner || t.stake));
    const lines = {
      split: [`${star} trusted ${p}. ${p} helped. They split the money. Friendship: confirmed, for now.`, `${p} could have taken ${fmtPoints(t.stake)} points. ${p} helped instead.`],
      stolen: [`${star} trusted ${p}. ${p} took ${pts} points.`, `${p} took the money. ${star} would like a moment.`],
      safe: [`${p} helped. ${star} protected the account anyway. Trust issues, professionally managed.`],
      caught: [`${p} tried to steal. ${star} saw it coming.`, `${p} reached for the money. The vault was locked.`],
    };
    add(100, [t.partner, room.starId], pick(lines[t.key] || [`${p} and ${star} made their choices.`], seed), t.choice === 'steal' ? 'betrayal' : 'loyal');
    if (t.choice === 'steal' && t.facts?.paid) add(90, [t.partner], `${p} accepted ${numberWord(t.facts.paid)} sabotage ${t.facts.paid === 1 ? 'payment' : 'payments'} earlier tonight. This was not a surprise.`, 'betrayal');
    else if (t.choice === 'help' && t.facts?.paid) add(70, [t.partner], `${p} took ${numberWord(t.facts.paid)} secret ${t.facts.paid === 1 ? 'deal' : 'deals'} tonight and still helped. Character growth.`, 'loyal');
    if (t.defaulted?.partner) add(60, [t.partner], `${p} didn't choose in time. The producers recorded it as HELP.`, 'info');
    const jurors = (t.jury?.help?.length || 0) + (t.jury?.steal?.length || 0);
    if (jurors >= 2) {
      const right = t.right?.length || 0;
      if (right === 0) add(50, [], t.choice === 'steal' ? `The jury went 0 for ${jurors}. Nobody saw ${p} turning.` : `The jury went 0 for ${jurors}. Everyone expected a betrayal. Cynics.`, 'info');
      else if (right === jurors) add(45, t.right, `Everybody called it. ${p} is very predictable.`, 'info');
      else add(30, t.right.slice(0, 3), `${t.right.slice(0, 3).map(name).join(', ')} called it.`, 'praise');
    }
  }

  // ── forced pairing payoff ──
  if (forced) {
    const ids = forced.ids;
    const row = ranked.find((r) => (r.meta?.members || [r.id]).includes(ids[0]));
    if (row) add(48, ids, `${star} said: “${forced.line}” ${listNames(ids.map(name))} finished ${ordinal(row.rank)}.`);
  }

  // ── scoreboard: passing the star, recruits ──
  const passed = roundEvents.filter((e) => e.type === 'passed_star');
  if (passed.length > 1) {
    const ids = passed.slice(0, 3).map((e) => e.id);
    const paid = ids.some((id) => m.deals.some((d) => d.recipientId === id && d.status === 'paid'));
    add(paid ? 85 : 80, ids, paid ? `${listNames(ids.map(name))} just passed ${star}. ${star} built this monster.` : `${listNames(ids.map(name))} just passed ${star}. ${star} has been notified.`, 'roast');
  }
  for (const e of passed.length > 1 ? [] : passed.slice(0, 1)) {
    const paidBefore = m.deals.some((d) => d.recipientId === e.id && d.status === 'paid');
    if (paidBefore) add(85, [e.id], pick([`${name(e.id)} just passed ${star} on the scoreboard. Using ${star}'s bribes.`, `${name(e.id)} just passed ${star}. ${star} built this monster.`, `${name(e.id)} just passed ${star}. Somewhere, ${star}'s bribe budget is crying.`], seed + e.id.length), 'roast');
    else add(80, [e.id], pick([`${name(e.id)} just passed ${star} on the scoreboard. ${star} has been notified.`, `${name(e.id)} is now ahead of ${star}. On ${star}'s own show.`, `${name(e.id)} just passed ${star}. Somebody get ${star} a chair.`], seed + e.id.length), 'roast');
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
