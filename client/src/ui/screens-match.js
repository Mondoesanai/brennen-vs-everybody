// Match screens: the stage wrapper around every round.
import { h, btn, setText, toast, tickWhileMounted } from './dom.js';
import { icon } from './icons.js';
import { send, serverNow } from '../net.js';
import { setPortrait } from '../render/portraits.js';
import { sfx, haptic, crowd } from '../audio.js';
import { muteButton } from './screens-entry.js';
import { gearButton } from './screens-lobby.js';
import { demo } from './demos.js';
import { GAMES, PRODUCER, HECKLES, excusesFor } from '../../../shared/games.js';
import { TEACH } from '../../../shared/teach.js';
import { fmtPoints } from '../../../shared/scoring.js';
import { practiceFor } from '../games/index.js';
import { alibiSummary } from '../games/stack.js';
import { facePicker } from './facepick.js';

const fmt = fmtPoints;
const signed = (n) => (n < 0 ? `−${fmt(-n)}` : n > 0 ? `+${fmt(n)}` : '0');
/** "3/5" for the games; the finale twist is labelled on its own. */
function roundLabel(m) {
  const g = GAMES[m.game];
  if (g?.finale) return 'THE FINALE';
  const games = m.order.filter((id) => !GAMES[id]?.finale).length;
  return `${m.round + 1}/${games} · ${g?.short || ''}`;
}

export function face(app, id, size = 40, faceKind = 'neutral') {
  const p = app.player(id);
  const img = h('img', { class: 'face', alt: '', width: String(size), height: String(size), style: { width: size + 'px', height: size + 'px' } });
  if (p) setPortrait(img, p.design, faceKind);
  return img;
}

function timerRing() {
  const el = h('div', { class: 'timer', role: 'timer', html: '<svg viewBox="0 0 44 44"><circle class="t-bg" cx="22" cy="22" r="19"/><circle class="t-fg" cx="22" cy="22" r="19" pathLength="100"/></svg><span class="t-num"></span>' });
  return {
    el,
    update(app) {
      tickWhileMounted(el, () => this.update(app));
      const s = app.s;
      const end = s?.phase?.endsAt;
      if (!end) {
        el.style.visibility = 'hidden';
        return;
      }
      el.style.visibility = '';
      const total = (end - s.phase.startedAt) / 1000;
      const left = Math.max(0, (end - serverNow()) / 1000);
      const fg = el.querySelector('.t-fg');
      fg.style.strokeDashoffset = String(100 - (left / Math.max(0.1, total)) * 100);
      setText(el.querySelector('.t-num'), Math.ceil(left));
      el.classList.toggle('urgent', left <= 3);
    },
  };
}

/** Persistent match bar: round, my score, my gap to the star. */
const SHORT = typeof matchMedia === 'function' ? matchMedia('(max-width: 899px) and (max-height: 760px)') : { matches: false };

export function matchBar(app) {
  const round = h('span', { class: 'chip round-chip' });
  const score = h('span', { class: 'chip score-chip' });
  const gap = h('span', { class: 'chip gap-chip' });
  const tokens = h('span', { class: 'chip token-chip', title: 'Producer tokens' });
  const el = h('header', { class: 'topbar matchbar' }, h('div', { class: 'topbar-l' }, round, score, gap, tokens), h('div', { class: 'topbar-r' }, gearButton(app), muteButton()));
  return {
    el,
    update() {
      const m = app.s?.match;
      if (!m) return;
      const g = GAMES[m.game];
      setText(round, roundLabel(m));
      if (app.tv) {
        // the TV has no score: show who's leading instead
        const lead = m.roster.slice().sort((a, b) => (m.totals[b] ?? 0) - (m.totals[a] ?? 0))[0];
        score.style.display = 'none';
        tokens.style.display = 'none';
        const top = lead ? m.roster.filter((id) => (m.totals[id] ?? 0) === (m.totals[lead] ?? 0)) : [];
        setText(gap, lead && (m.totals[lead] ?? 0) > 0 ? (top.length > 2 ? `${top.length}-way tie for 1st · ${fmt(m.totals[lead])}` : `${top.length > 1 ? 'Tied' : 'Leader'}: ${top.map((id) => app.name(id)).join(' & ')} · ${fmt(m.totals[lead])}`) : 'Room ' + app.s.code);
        return;
      }
      const mine = m.totals[app.s.you] ?? 0;
      setText(score, `${fmt(mine)} pts`);
      // nobody has scored yet: a rank or a gap would be noise
      const started = m.roster.some((id) => (m.totals[id] ?? 0) !== 0);
      gap.style.display = started && app.s.phase?.name !== 'results' ? '' : 'none';
      if (app.isStar) {
        const ahead = m.roster.filter((id) => (m.totals[id] ?? 0) > mine).length;
        setText(gap, `${ordinal(ahead + 1)} of ${m.roster.length}`);
        tokens.style.display = m.tokens > 0 ? '' : 'none';
        tokens.replaceChildren(h('span', { class: 'tok-label', text: `${m.tokens} BRIBE${m.tokens === 1 ? '' : 'S'}` }), ...Array.from({ length: PRODUCER.startTokens }, (_, i) => h('span', { class: 'tok' + (i < m.tokens ? ' on' : '') })));
      } else {
        const st = m.totals[app.s.starId] ?? 0;
        const d = mine - st;
        setText(gap, d === 0 ? `Tied with ${app.starName}` : d < 0 ? `${fmt(-d)} behind ${app.starName}` : `${fmt(d)} ahead of ${app.starName}`);
        gap.classList.toggle('good', d > 0);
        tokens.style.display = 'none';
      }
    },
  };
}

// ───────────────────────── intro: the next-game reveal ─────────────────────────
// A slot machine of game titles spins and lands on the next game, then its one big
// instruction pops in. It is the moment of anticipation between rounds.
export function introScreen(app) {
  const s = app.s;
  const g = app.gameDef();
  const t = TEACH[g.id] && app.isStar && TEACH[g.id].star ? { ...TEACH[g.id], ...TEACH[g.id].star } : TEACH[g.id];
  const total = s.match.order.filter((id) => !GAMES[id]?.finale).length;
  const pool = Object.values(GAMES).filter((x) => x.id !== g.id && !x.finale).map((x) => x.title.toUpperCase());
  // a short reel: shuffled decoys, then the real title last
  const reel = [];
  for (let i = 0; i < 9; i++) reel.push(pool[(i * 7 + s.match.round * 3) % pool.length]);
  reel.push(g.title.toUpperCase());
  const strip = h('div', { class: 'slot-strip' }, ...reel.map((txt) => h('div', { class: 'slot-item display', text: txt })));
  const verb = h('p', { class: 'slot-verb display', text: app.sub(t?.verb || '') });
  const joke = s.phase.line ? h('p', { class: 'slot-joke', text: s.phase.line }) : null;
  const el = h(
    'section',
    { class: 'intro intro-slot' + (app.reduced ? ' reduced' : '') },
    h(
      'div',
      { class: 'slot-card' },
      h('p', { class: 'slot-round display', text: g.finale ? 'ONE LAST TWIST…' : `GAME ${s.match.round + 1} OF ${total}` }),
      h('div', { class: 'slot-window' }, strip),
      verb,
      joke,
    ),
  );
  el.style.setProperty('--n', String(reel.length - 1));
  app.stage.all('idle');
  if (!app.reduced) {
    // tick as the reel passes, then land
    const ticks = [250, 330, 420, 520, 640, 780, 940, 1120];
    ticks.forEach((ms) => setTimeout(() => sfx.click(), ms));
    setTimeout(() => {
      el.classList.add('landed');
      sfx.boing();
      crowd.cheer({ gain: 0.6 });
      haptic(20);
    }, 1380);
  } else el.classList.add('landed');
  return { el };
}

// ───────────────────────── how to play: one big instruction ─────────────────────────
export function howtoScreen(app) {
  const g = app.gameDef();
  const base = TEACH[g.id] || { verb: g.title, phone: '', pc: '', win: '' };
  // the star sometimes has the opposite job (the arena): he gets his own card
  const t = app.isStar && base.star ? { ...base, ...base.star } : base;
  const bar = matchBar(app);
  const timer = timerRing();
  const isPc = () => app.device === 'pc';
  const card = h('div', { class: 'howto-card ht2 sheet', 'data-occlude': '' });
  const readyBtn = btn("I'M READY", { variant: 'lime', big: true, block: true, onClick: () => { send({ t: 'ready', on: true }); sfx.pop(); haptic(10); } });
  const readyInfo = h('p', { class: 'ready-info' });
  const hostSkip = h('button', { class: 'linkbtn tiny', text: 'Start without the stragglers', onclick: () => send({ t: 'host', a: 'skip' }) });
  const el = h('section', { class: 'howto' }, bar.el, card);
  let practice = null;
  let builtFor = null;

  function build() {
    builtFor = app.device;
    practice?.dispose?.();
    const hw = g.howto;
    practice = null; // playtest Dec 12: the try-it boards confused people; the control demos teach instead
    void practiceFor;
    // With no hands-on practice, the animated control demos teach instead.
    const demos = practice
      ? null
      : h('ul', { class: 'ctl-list' }, ...(isPc() ? hw.pc : hw.phone).slice(0, 3).map((c) => h('li', { class: 'ctl' }, demo(c.icon, c), h('span', { class: 'ctl-txt', text: app.sub(c.text) }))));
    const rules = h('details', { class: 'ht-more' }, h('summary', { text: 'Exact rules' }), h('p', {}, app.sub(hw.goal), ' ', app.sub(hw.penalty)), h('p', {}, app.sub(hw.scoring)));
    card.replaceChildren(
      h('div', { class: 'ht-head' }, h('p', { class: 'ht-name', text: g.finale ? 'The finale' : `Game ${app.s.match.round + 1} of ${app.s.match.order.filter((id) => !GAMES[id]?.finale).length} · ${g.title}` }), timer.el),
      h('h1', { class: 'ht-verb display extrude', text: app.sub(t.verb) }),
      h('p', { class: 'ht-sub', text: app.sub(isPc() ? t.pc : t.phone) }),
      h('p', { class: 'ht-win' }, icon('crown', 'ht-trophy'), app.sub(t.win)),
      practice ? h('div', { class: 'ht-try' }, practice.el) : demos,
      rules,
      h('div', { class: 'howto-foot' }, readyBtn, readyInfo),
    );
  }
  build();
  return {
    el,
    onDevice() {
      build();
    },
    update() {
      if (builtFor !== app.device) build();
      bar.update();
      timer.update(app);
      const m = app.s.match;
      const roster = app.s.players.filter((p) => m.roster.includes(p.id));
      const ready = roster.filter((p) => p.ready).length;
      const me = app.me;
      readyBtn.disabled = Boolean(me?.ready);
      // short phones drop the "who's ready" row: the count rides in the button
      readyBtn.querySelector('.face').lastChild.textContent = (me?.ready ? 'READY!' : "I'M READY") + (SHORT.matches ? ` · ${ready}/${roster.length}` : '');
      readyInfo.replaceChildren(
        h('span', { text: `${ready} of ${roster.length} ready` }),
        ...roster.filter((p) => !p.ready).slice(0, 3).map((p) => h('span', { class: 'mini', text: p.connected ? p.name : `${p.name} (away)` })),
        ...(roster.filter((p) => !p.ready).length > 3 ? [h('span', { class: 'mini', text: `+${roster.filter((p) => !p.ready).length - 3}` })] : []),
      );
      if (app.isHost && ready < roster.length && !hostSkip.isConnected) readyInfo.after(hostSkip);
    },
    unmount() {
      practice?.dispose?.();
    },
  };
}

// ───────────────────────── pairing ─────────────────────────
export function pairingScreen(app) {
  const g = app.gameDef();
  const bar = matchBar(app);
  const timer = timerRing();
  const grid = h('div', { class: 'pick-grid' });
  const status = h('div', { class: 'pick-status' });
  const forcedNote = h('div', { class: 'forced-note' });
  const el = h(
    'section',
    { class: 'pairing' },
    bar.el,
    h('div', { class: 'pick-card sheet', 'data-occlude': '' }, h('div', { class: 'pick-head' }, h('div', {}, h('p', { class: 'eyebrow', text: 'Partner selection' }), h('h2', { class: 'h-m', text: app.sub(g.pairPrompt) })), timer.el), forcedNote, grid, status),
  );
  const cards = new Map();
  function paint() {
    bar.update();
    timer.update(app);
    const s = app.s;
    const pr = s.pairing;
    if (!pr) return;
    const myGroup = pr.groups.find((gr) => gr.includes(s.you));
    const others = s.match.roster.filter((id) => id !== s.you);
    if (pr.forced) setText(forcedNote, `${app.starName} paired ${pr.forced.ids.map((id) => app.name(id)).join(' and ')}: “${pr.forced.line}”`);
    forcedNote.style.display = pr.forced ? '' : 'none';
    for (const id of others) {
      let c = cards.get(id);
      if (!c) {
        const b = h('button', { class: 'pick', 'aria-label': `Choose ${app.name(id)}` }, face(app, id, 64), h('span', { class: 'pick-name', text: app.name(id) }), h('span', { class: 'pick-badge' }));
        b.addEventListener('click', () => {
          const cur = app.s.pairing;
          if (!cur || cur.groups.some((gr) => gr.includes(app.s.you))) return;
          send({ t: 'pair', target: cur.myRequest === id ? null : id });
          sfx.click();
          haptic(8);
        });
        grid.appendChild(b);
        c = { b };
        cards.set(id, c);
      }
      const theirGroup = pr.groups.find((gr) => gr.includes(id));
      const mine = pr.myRequest === id;
      const wantsMe = pr.incoming.includes(id);
      const paired = Boolean(theirGroup);
      const withMe = myGroup && myGroup.includes(id);
      c.b.classList.toggle('mine', mine);
      c.b.classList.toggle('wants', wantsMe && !paired);
      c.b.classList.toggle('taken', paired && !withMe);
      c.b.classList.toggle('with-me', Boolean(withMe));
      c.b.classList.toggle('star', id === s.starId);
      c.b.disabled = Boolean(myGroup) || (paired && !withMe);
      const badge = c.b.querySelector('.pick-badge');
      setText(badge, withMe ? 'PARTNER' : paired ? 'TAKEN' : mine && wantsMe ? '' : mine ? 'ASKED' : wantsMe ? 'WANTS YOU' : pr.choosing.includes(id) ? 'choosing…' : '');
    }
    let msg;
    if (myGroup) {
      const partners = myGroup.filter((id) => id !== s.you).map((id) => app.name(id));
      msg = h('p', { class: 'ok' }, icon('check'), ` Paired with ${partners.join(' and ')}`);
    } else if (pr.myRequest) msg = h('p', {}, `Waiting for ${app.name(pr.myRequest)} to pick you back… `, h('span', { class: 'muted', text: 'tap again to cancel' }));
    else if (pr.incoming.length) msg = h('p', { class: 'hot', text: `${pr.incoming.map((id) => app.name(id)).join(', ')} picked you. Pick them back to lock it in.` });
    else msg = h('p', { class: 'muted', text: 'Tap someone. If they pick you too, you are partners.' });
    status.replaceChildren(msg);
  }
  return { el, update: paint, mounted: paint, onEvent: paint };
}

// ───────────────────────── production break (producer + offer) ─────────────────────────
/** Canned heckles at the star (they pop up on the star's phone and the TV). */
function heckleGrid(app) {
  const heckles = HECKLES.map((line) => h('button', { class: 'heckle', type: 'button', text: app.sub(line) }));
  heckles.forEach((b, i) =>
    b.addEventListener('click', () => {
      send({ t: 'heckle', i });
      haptic(8);
      sfx.click?.();
      heckles.forEach((x) => (x.disabled = true));
      setTimeout(() => heckles.forEach((x) => (x.disabled = false)), 2500);
    }),
  );
  return h('div', { class: 'heckle-wrap' }, h('p', { class: 'eyebrow', text: `Heckle ${app.starName}` }), h('div', { class: 'heckles' }, ...heckles));
}

function bumper(app, extra, timerEl) {
  // the star is choosing who to bribe: everyone else gets a clock and something to do
  const choosing = app.s?.phase?.name === 'producer' && !app.isStar;
  return h(
    'div',
    { class: 'bumper' + (choosing ? ' busy' : '') },
    h('div', { class: 'tv' }, h('div', { class: 'tv-screen' }, h('span', { class: 'tv-bars' }), h('p', { class: 'tv-text display', text: 'PRODUCTION BREAK' }), h('p', { class: 'tv-sub', text: choosing ? `${app.starName} is picking someone to bribe. Act innocent.` : 'The producers are making some calls.' }))),
    timerEl || null,
    extra || null,
    choosing ? heckleGrid(app) : null,
  );
}

function pledgeBlock(app) {
  const s = app.s;
  const group = s.match.myGroup || [];
  const partners = group.filter((id) => id !== s.you);
  if (!partners.length || app.isStar && s.phase.name === 'producer') return null;
  const wrap = h('div', { class: 'pledge' });
  const paint = () => {
    const mine = app.s.pledges?.[app.s.you];
    wrap.replaceChildren(
      h('p', { class: 'eyebrow', text: `Swear to ${partners.map((id) => app.name(id)).join(' & ')} you won’t take ${app.starName}’s bribe` }),
      mine
        ? h('p', { class: 'pledge-done', text: `You said: “${mine}”` })
        : h(
            'div',
            { class: 'pledge-row' },
            ...['PINKY PROMISE', 'I WOULD NEVER', 'NO COMMENT'].map((t) => btn(t, { variant: t === 'NO COMMENT' ? 'ink' : 'cream', small: true, onClick: () => { send({ t: 'pledge', text: t }); sfx.pop(); } })),
          ),
    );
  };
  paint();
  wrap.paint = paint;
  return wrap;
}

export function producerScreen(app) {
  const bar = matchBar(app);
  const timer = timerRing();
  const el = h('section', { class: 'producer' }, bar.el);
  let mode = null;
  let tier = null;
  let pledge = null;
  const body = h('div', { class: 'prod-body', 'data-occlude': '' });
  el.appendChild(body);

  function paintStar() {
    const pv = app.s.producer;
    if (!pv) return;
    if (pv.decided) {
      body.replaceChildren(h('div', { class: 'booth sheet' }, h('p', { class: 'eyebrow', text: 'Producer booth' }), h('h2', { class: 'h-m', text: 'Done. Act natural.' }), h('p', { class: 'muted', text: 'Put the phone down. Whistle a little.' })));
      return;
    }
    const offer = pv.offers.find((o) => o.tier === tier) || pv.offers[0];
    tier = offer.tier;
    const left = pv.tokens - pv.reserved;
    const affordable = left >= offer.cost;
    const skip = h('button', { class: 'skip-pill', type: 'button', text: 'No deal', onclick: () => send({ t: 'producer', a: 'pass' }) });
    const people = [
      ...pv.eligible.map((id) => ({ id, off: affordable ? null : 'Out of bribes' })),
      ...Object.entries(pv.offLimits || {}).map(([id, why]) => ({ id, off: { 'Already on your payroll': 'On payroll', 'Bribed last round': 'Just bribed', 'No partner to betray': 'No partner' }[why] || why })),
    ];
    body.replaceChildren(
      facePicker(app, {
        tone: 'gold',
        eyebrow: 'Secret · hide your phone',
        title: 'WHO DO YOU BRIBE?',
        corner: h('div', { class: 'fp-corner-in' }, timer.el, skip),
        extra: h(
          'div',
          { class: 'fp-deal' },
          h('span', { class: 'fp-deal-amt' }, h('small', { text: 'They get' }), h('b', { class: 'display', text: `+${fmt(offer.reward)}` })),
          h('span', { class: 'fp-deal-txt' }, h('b', { class: 'display', text: offer.short }), h('small', { text: `${offer.text} Costs ${offer.cost} of your ${left} bribe${left === 1 ? '' : 's'}.` })),
        ),
        people,
        onPick: (id) => {
          send({ t: 'producer', a: 'offer', target: id, tier });
          sfx.cash();
        },
      }),
    );
  }

  function paintOther() {
    if (mode === 'other') {
      pledge?.paint?.();
      return;
    }
    mode = 'other';
    pledge = pledgeBlock(app);
    body.replaceChildren(bumper(app, pledge, timer.el));
  }

  return {
    el,
    update() {
      bar.update();
      timer.update(app);
      if (app.isStar) {
        const sig = JSON.stringify([app.s.producer, tier]);
        if (sig !== mode) {
          mode = sig;
          paintStar();
        }
      } else paintOther();
    },
  };
}

/**
 * The secret offer takes over the whole phone. Everyone who did NOT get one sees
 * a decoy with the same layout, colours, timer and two buttons, at the same
 * moment, so from across the room you can't tell who got it.
 */
function secretCard(app, timer, o) {
  const actions = h('div', { class: 'sec-actions' });
  const paint = (done) => {
    if (done) actions.replaceChildren(h('p', { class: 'sec-done display', text: done }));
    else
      actions.replaceChildren(
        btn(o.yes, { variant: 'gold', big: true, block: true, cls: 'sec-yes', onClick: () => o.onYes(paint) }),
        btn(o.no, { variant: 'ink', big: true, block: true, cls: 'sec-no', onClick: () => o.onNo(paint) }),
      );
  };
  paint(o.done);
  return h(
    'div',
    { class: 'secret glitch-in' + (o.decoy ? ' decoy' : ''), role: 'dialog', 'aria-label': 'Secret offer' },
    h('div', { class: 'sec-tape', 'aria-hidden': 'true' }),
    h('div', { class: 'sec-top' }, h('div', {}, h('p', { class: 'sec-title display', text: '📩 SECRET OFFER' }), h('p', { class: 'sec-hide', text: 'HIDE YOUR SCREEN' })), h('div', { class: 'sec-timer' }, timer.el)),
    h(
      'div',
      { class: 'sec-mid' },
      h('p', { class: 'sec-amt display', text: o.amt }),
      h('p', { class: 'sec-if', text: o.decoy ? 'POINTS FOR YOU. INSTEAD:' : 'POINTS IF YOU…' }),
      h('h2', { class: 'sec-short display', text: o.short }),
      h('p', { class: 'sec-txt', text: o.text }),
      h('p', { class: 'sec-fine', text: o.fine }),
    ),
    actions,
  );
}

export function offerScreen(app) {
  const bar = matchBar(app);
  const timer = timerRing();
  const el = h('section', { class: 'offerscr' }, bar.el);
  const body = h('div', { class: 'prod-body', 'data-occlude': '' });
  el.appendChild(body);
  let mode = null;
  return {
    el,
    update() {
      bar.update();
      timer.update(app);
      const s = app.s;
      if (s.offer) {
        if (mode !== 'offer:' + s.offer.status) {
          const first = mode == null;
          mode = 'offer:' + s.offer.status;
          const o = s.offer;
          const done = o.status === 'offered' ? null : o.status === 'accepted' ? 'DEAL. ACT NATURAL.' : 'DECLINED. HOW NOBLE.';
          // once decided, the card stays put (no second glitch-in from across the room)
          const card = secretCard(app, timer, {
            amt: `+${fmt(o.reward)}`,
            short: o.short,
            text: o.text,
            fine: o.flavor || `${app.starName}'s idea. The show pays, only if you really do it.`,
            yes: 'YES, DEAL',
            no: 'NO WAY',
            done,
            onYes: (paint) => {
              send({ t: 'offer', accept: true });
              sfx.cash();
              haptic(30);
              paint('DEAL. ACT NATURAL.');
            },
            onNo: (paint) => {
              send({ t: 'offer', accept: false });
              sfx.click();
              paint('DECLINED. HOW NOBLE.');
            },
          });
          if (!first) card.classList.remove('glitch-in');
          body.replaceChildren(card);
        }
      } else if (app.isStar && s.myOffer) {
        if (mode !== 'star:' + s.myOffer.status) {
          mode = 'star:' + s.myOffer.status;
          body.replaceChildren(h('div', { class: 'booth sheet' }, h('p', { class: 'eyebrow gold', text: 'Producer booth' }), h('h2', { class: 'h-m', text: s.myOffer.status === 'waiting' ? `Waiting on ${app.name(s.myOffer.recipientId)}…` : s.myOffer.status === 'accepted' ? `${app.name(s.myOffer.recipientId)} took the deal.` : `${app.name(s.myOffer.recipientId)} said no.` }), h('p', { class: 'muted', text: 'Keep a straight face.' })));
        }
      } else if (mode !== 'decoy') {
        mode = 'decoy';
        const lines = ['PERFECT. NOBODY SUSPECTS YOU.', 'VERY CONVINCING. TOO CONVINCING.', 'NOW STARE AT SOMEONE ELSE.'];
        let k = 0;
        body.replaceChildren(
          secretCard(app, timer, {
            decoy: true,
            amt: '+0',
            short: 'LOOK SHIFTY ANYWAY',
            text: 'No offer for you. Somebody else got one. Act like it was you.',
            fine: 'Same screen as the real one, so nobody can tell.',
            yes: 'LOOK GUILTY',
            no: 'LOOK INNOCENT',
            onYes: (paint) => {
              sfx.squeak();
              haptic(12);
              paint(lines[k++ % lines.length]);
            },
            onNo: (paint) => {
              sfx.squeak();
              haptic(12);
              paint(lines[k++ % lines.length]);
            },
          }),
        );
      }
    },
  };
}

// ───────────────────────── reveal (race) ─────────────────────────
export function revealScreen(app) {
  const s = app.s;
  const mine = (s.match?.myGroup || []).filter((id) => id !== s.you);
  const names = mine.map((id) => app.name(id).toUpperCase());
  const who = names.length ? names.join(' & ') : 'YOUR PARTNER';
  const plural = names.length > 1;
  const vs = mine.length
    ? h('div', { class: 'vs-row' }, face(app, s.you, 96, 'surprised'), h('span', { class: 'vs-badge display', text: 'VS' }), ...mine.slice(0, 2).map((id) => face(app, id, 96, 'smug')))
    : // the TV (or anyone without a group): every grudge match, trios included
      h('div', { class: 'vs-row vs-all' }, ...(s.match?.groups || []).slice(0, 6).map((g) => h('div', { class: 'vs-pair' }, ...g.flatMap((id, i) => [...(i ? [h('span', { class: 'vs-badge small display', text: 'VS' })] : []), h('span', { class: 'vs-who' }, face(app, id, app.tv ? 88 : 56, i ? 'smug' : 'surprised'), h('span', { class: 'vs-name', text: app.name(id) }))]))));
  const el = h(
    'section',
    { class: 'reveal reveal-vs' },
    h('div', { class: 'stamp s1 display', text: 'SURPRISE!' }),
    vs,
    h('div', { class: 'stamp s2 display extrude', text: mine.length ? `${who} ${plural ? 'ARE YOUR OPPONENTS' : 'IS YOUR OPPONENT'}.` : 'YOU PICKED YOUR OPPONENT.' }),
    h('p', { class: 'vs-sub', text: mine.length ? 'You picked them. We just made it awkward.' : 'Everybody just picked who they have to beat. Awkward.' }),
  );
  sfx.glitch();
  crowd.ooh();
  setTimeout(() => {
    sfx.thud();
    crowd.laugh({ gain: 0.6 });
  }, 1100);
  return { el };
}

// ───────────────────────── play ─────────────────────────
export function playScreen(app) {
  const el = h('section', { class: 'play' });
  let mounted = null;
  const loading = h('div', { class: 'boot-spin center-abs' }, h('span', { class: 'spinner' }), h('span', { text: 'Setting the stage…' }));
  el.appendChild(loading);
  return {
    el,
    update() {
      if (app.game && mounted !== app.game) {
        el.replaceChildren();
        mounted = app.game;
        app.game.mountHud(el);
      }
      app.game?.updateHud?.();
    },
    unmount() {
      app.game?.unmountHud?.();
    },
  };
}

// ───────────────────────── results ─────────────────────────
export function resultsScreen(app) {
  const s = app.s;
  const r = s.result;
  const bar = matchBar(app);
  const g = GAMES[r.game];
  const mine = r.payouts[s.you] || { place: 0, deal: 0, bonus: 0, total: 0 };
  const myRow = r.rows.find((row) => row.ids.includes(s.you));
  const el = h('section', { class: 'results' }, bar.el);
  const body = h('div', { class: 'results-body', 'data-occlude': 'kids' });
  el.appendChild(body);

  const youCard = h(
    'div',
    { class: 'you-card paper' },
    h('p', { class: 'eyebrow ink', text: `${g.title} · results` }),
    h('div', { class: 'you-pts display' + (mine.total < 0 ? ' neg' : ''), text: signed(mine.total) }),
    h('p', { class: 'you-detail' }, myRow?.rank ? `${ordinal(myRow.rank)} place${myRow.label ? ` · ${myRow.label}` : ''}` : myRow && !myRow.valid ? 'No result recorded' : !mine.total && !mine.deal && !mine.bonus ? (r.game === 'trust' && s.you !== s.starId && s.you !== r.highlights?.trust?.partner ? 'Didn’t call it. Nothing this round.' : 'Nothing this round.') : '', mine.deal ? h('span', { class: 'deal-tag', text: ` +${fmt(mine.deal)} secret deal` }) : r.deal?.recipientId === s.you && r.deal.status === 'unfulfilled' ? h('span', { class: 'deal-tag', text: ' · secret deal missed: +0' }) : null, mine.bonus ? h('span', { class: 'bonus-tag' + (mine.bonus < 0 ? ' neg' : ''), text: ` ${signed(mine.bonus)} ${r.game === 'trust' ? (s.you === s.starId || s.you === r.highlights?.trust?.partner ? 'Trust Account' : 'you called it') : r.game === 'stack' ? 'secret alibi' : 'bonus'}` }) : null),
  );

  // ranking rows
  const rows = h(
    'ol',
    { class: 'rank-list' },
    ...r.rows.map((row, i) =>
      h(
        'li',
        { class: 'rank-row' + (row.ids.includes(s.you) ? ' me' : '') + (row.ids.includes(s.starId) ? ' star' : ''), style: { '--d': `${(app.reduced ? 0.1 : STAMP_MS / 1000) + i * 0.07}s` } },
        h('span', { class: 'rk display', text: row.rank ? String(row.rank) : '–' }),
        h('span', { class: 'rk-faces' }, ...row.ids.map((id) => face(app, id, 34))),
        h('span', { class: 'rk-names', text: row.ids.map((id) => app.name(id)).join(' & ') + (row.solo ? ' (solo)' : '') }),
        h('span', { class: 'rk-label', text: row.label }),
        h('span', { class: 'rk-pts', text: row.valid ? `+${fmt(row.payout)}` : '—' }),
      ),
    ),
  );

  const receipts = h(
    'div',
    { class: 'receipts' },
    ...r.receipts.slice(0, 2).map((rc, i) => h('div', { class: `receipt ${rc.kind}`, style: { '--d': `${(app.reduced ? 0.4 : STAMP_MS / 1000 + 0.5) + i * 0.9}s` } }, h('span', { class: 'rc-mark', text: rc.kind === 'betrayal' ? 'RECEIPT' : rc.kind === 'loyal' || rc.kind === 'praise' ? 'NOTED' : 'FOR THE RECORD' }), h('p', { text: rc.text }))),
  );

  // gap to star
  const myTotal = r.standings.find((x) => x.id === s.you)?.total ?? 0;
  const starTotal = r.standings.find((x) => x.id === s.starId)?.total ?? 0;
  let gapText;
  const STAR = app.starName.toUpperCase();
  const rot = (arr) => arr[(s.match?.round || 0) % arr.length];
  if (app.isStar) {
    const ahead = r.standings.filter((x) => x.total > myTotal).length;
    // he just won this round: say so before the overall bad news
    const wonRound = r.rows.some((x) => x.rank === 1 && x.ids.includes(s.you));
    // name names: who is on top (or right behind him), and by how much
    const rivals = r.standings.filter((x) => x.id !== s.you).sort((a, b) => b.total - a.total);
    const L = rivals[0] ? app.name(rivals[0].id).toUpperCase() : '';
    const g = rivals[0] ? fmt(Math.abs(rivals[0].total - myTotal)) : '';
    const nextId = s.match?.order?.[(s.match?.round ?? 0) + 1];
    const finaleNext = Boolean(nextId && GAMES[nextId]?.finale);
    gapText = ahead && finaleNext
      ? `ONE GAME LEFT. ${L} LEADS BY ${g}. THINK.`
      : ahead && wonRound
      ? rot([`ROUND WON. ${L} STILL UP ${g}. RUDE.`, `YOU WON THIS ONE. ${L} STILL LEADS BY ${g}.`, `NICE. NOW CATCH ${L}. ${g} TO GO.`])
      : ahead
      ? rot([
          `${L} LEADS BY ${g}. UNACCEPTABLE.`,
          `${L} IS ${g} AHEAD. ON YOUR SHOW.`,
          `YOU’RE #${ahead + 1}. ${L} IS WAVING AT YOU.`,
          `${g} BEHIND ${L}. BRIBE HARDER.`,
          `${L} IS BEATING YOU BY ${g}. THE CROWN IS SLIPPING.`,
          `${L} IS UP ${g}. IT’S YOUR SHOW. ACT LIKE IT.`,
        ])
      : rivals[0] && rivals[0].total < myTotal
      ? rot([`STILL #1. ${L} IS ${g} BEHIND YOU.`, `NOBODY HAS PASSED YOU. ${L} IS ${g} BACK. WHISPERING.`, `UNDEFEATED. FOR NOW. ${L} IS ${g} BACK.`, `TOP OF THE BOARD BY ${g}. ACT HUMBLE. (YOU CAN’T.)`])
      : rot(['STILL ON TOP. DON’T GET COMFY.', 'UNDEFEATED. FOR NOW.', 'STILL #1. THE PEOPLE ARE UPSET.']);
  } else {
    const d = myTotal - starTotal;
    gapText =
      d < 0
        ? r.rows.some((x) => x.rank === 1 && x.ids.includes(s.you))
          ? rot([`YOU WON THE ROUND. STILL ${fmt(-d)} BEHIND ${STAR}. RUDE.`, `ROUND WON. ${STAR} STILL LEADS BY ${fmt(-d)}. KEEP GOING.`])
          : rot([`${fmt(-d)} BEHIND ${STAR}. ${STAR} IS ALREADY DANCING.`, `${fmt(-d)} BEHIND ${STAR}. EMBARRASSING.`, `${STAR} IS ${fmt(-d)} AHEAD. DO SOMETHING.`, `${fmt(-d)} BEHIND ${STAR}. THEY’RE TELLING EVERYONE.`, `${fmt(-d)} POINTS FROM GLORY.`])
        : d > 0
          ? rot([`${fmt(d)} AHEAD OF ${STAR}. SCREENSHOT THIS.`, `${fmt(d)} AHEAD OF ${STAR}. SOMEBODY CHECK ON THEM.`, `YOU’RE BEATING ${STAR} BY ${fmt(d)}. ICONIC.`, `${fmt(d)} AHEAD OF ${STAR}. FRAME IT.`, `${fmt(d)} AHEAD OF ${STAR}. TELL YOUR GRANDKIDS.`, `${fmt(d)} AHEAD OF ${STAR}. PUT IT ON A MUG.`])
          : rot([`TIED WITH ${STAR}. GROSS.`, `DEAD EVEN WITH ${STAR}. AWKWARD.`]);
  }
  const gap = h('div', { class: 'gap-banner display' + (!app.isStar && myTotal > starTotal ? ' good' : ''), text: gapText });

  const board = h(
    'ol',
    { class: 'board' },
    ...r.standings.map((st) => {
      const moved = st.prevRank && st.rank < st.prevRank ? 'up' : st.prevRank && st.rank > st.prevRank ? 'down' : '';
      return h(
        'li',
        { class: 'b-row' + (st.id === s.you ? ' me' : '') + (st.id === s.starId ? ' star' : '') },
        h('span', { class: 'b-rank', text: String(st.rank) }),
        face(app, st.id, 28),
        h('span', { class: 'b-name', text: app.name(st.id) }),
        moved ? h('span', { class: `b-move ${moved}`, text: moved === 'up' ? '▲' : '▼' }) : h('span', {}),
        h('span', { class: 'b-delta' + (st.delta < 0 ? ' neg' : ''), text: st.delta ? signed(st.delta) : '' }),
        h('span', { class: 'b-total', text: fmt(st.total) }),
      );
    }),
  );

  // the overall order at a glance, above the fold: phones-only groups have no TV board
  const strip = h(
    'div',
    { class: 'stand-strip' + (r.standings.length > 10 ? ' many' : ''), style: { '--d': `${(app.reduced ? 0.2 : STAMP_MS / 1000 + 0.3)}s` } },
    h('p', { class: 'eyebrow ss-label', text: 'Overall' }),
    ...r.standings.map((st) =>
      h(
        'div',
        { class: 'ss' + (st.id === s.you ? ' me' : '') + (st.id === s.starId ? ' star' : ''), title: app.name(st.id) },
        h('span', { class: 'ss-rank', text: String(st.rank) }),
        face(app, st.id, r.standings.length > 10 ? 24 : 30),
        h('span', { class: 'ss-name', text: st.id === s.you ? 'You' : app.name(st.id) }),
        h('span', { class: 'ss-pts', text: fmt(st.total) }),
      ),
    ),
  );

  const reactBar = reactions(app);
  // The star lost this round: his phone offers one excuse, broadcast to all.
  const starRow = r.rows.find((row) => row.ids.includes(s.starId));
  const starLost = r.game !== 'trust' && starRow && starRow.rank && starRow.rank > 1;
  const excuse = h('div', { class: 'excuse' });
  if (starLost && app.isStar && !app.tv) {
    excuse.append(
      h('p', { class: 'eyebrow gold', text: 'You lost. Pick your excuse:' }),
      h('div', { class: 'excuse-row' }, ...excusesFor(r.game, s.match?.round || 0).map((t) => btn(t, { variant: 'cream', small: true, onClick: () => { send({ t: 'excuse', text: t }); sfx.pop(); excuse.replaceChildren(h('p', { class: 'excuse-said display', text: `You said: “${t}”` })); } }))),
    );
  }
  const hostNext = app.isHost ? h('button', { class: 'linkbtn tiny host-next', text: 'Next →', onclick: () => send({ t: 'host', a: 'skip' }) }) : null;

  const roundPanel = r.game === 'trust' ? trustSummary(app, r) : r.game === 'stack' ? h('div', {}, rows, alibiSummary(app, r)) : rows;
  if (app.tv) {
    youCard.style.display = 'none';
    gap.style.display = 'none';
    strip.style.display = 'none';
    reactBar.classList.add('tv-floats'); // no buttons on the TV, but the room's reactions float up big
  }
  // the excuse sits right under his score, where he'll see it without scrolling
  app.stage.setPointTags?.(Object.fromEntries(r.standings.filter((x) => x.delta).map((x) => [x.id, signed(x.delta)])));
  body.append(youCard, ...(excuse.childNodes.length ? [excuse] : []), gap, strip, reactBar, receipts, h('div', { class: 'results-cols' }, h('div', { class: 'panel results-panel' }, h('p', { class: 'eyebrow', text: 'This round' }), roundPanel), h('div', { class: 'panel results-panel' }, h('p', { class: 'eyebrow', text: 'Overall' }), board)), ...(hostNext ? [hostNext] : []));

  // stage acting from real results
  const winners = new Set(r.rows.filter((row) => row.rank === 1).flatMap((row) => row.ids));
  const lastRank = Math.max(...r.rows.filter((x) => x.rank).map((x) => x.rank));
  for (const row of r.rows) for (const id of row.ids) app.stage.act(id, winners.has(id) ? 'victory' : row.rank === lastRank && r.rows.length > 1 ? 'defeat' : 'idle');
  const tr = r.highlights?.trust;
  if (tr?.partner) {
    app.stage.act(s.starId, tr.pay.star > 0 ? 'victory' : tr.pay.star < 0 ? 'defeat' : 'idle');
    app.stage.act(tr.partner, tr.pay.partner > 0 ? (tr.choice === 'steal' ? 'smug' : 'victory') : tr.choice === 'steal' ? 'guilty' : 'idle');
  }
  if (r.deal?.status === 'paid') {
    setTimeout(() => app.stage.act(r.deal.recipientId, 'guilty'), 1200);
  }
  app.stage.setGroups(null);
  // the drama: drumroll, then the winner stamp slams down
  const receipt = receiptStamp(app, r);
  if (receipt) el.appendChild(receipt.el);
  const pre = receipt && !app.reduced ? RECEIPT_MS : 0;
  const stamp = winnerStamp(app, r, pre);
  if (stamp) el.appendChild(stamp.el);
  // count up my payout once the stamp has landed
  const pts = youCard.querySelector('.you-pts');
  pts.textContent = signed(0);
  const t0 = pre + (app.reduced || !stamp ? 0 : STAMP_MS);
  setTimeout(() => countUp(pts, mine.total, app.reduced ? 0 : 900, signed), t0);
  // nobody can scroll a TV: once the stamp is gone, glide down to the standings
  if (app.tv) {
    setTimeout(() => {
      const max = body.scrollHeight - body.clientHeight;
      if (max <= 4 || !body.isConnected) return;
      const start = performance.now();
      body.classList.add('glided'); // the top edge fades instead of chopping a card in half
      const dur = Math.min(3500, 1200 + max * 6);
      const step = (now) => {
        if (!body.isConnected) return;
        const k = Math.min(1, (now - start) / dur);
        body.scrollTop = max * (k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2);
        if (k < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    }, t0 + 1800);
  }
  if (r.deal?.status === 'paid' && r.deal.recipientId === s.you) setTimeout(() => sfx.cash(), t0 + 1100);
  // speech bubbles over whoever the receipts are about, once the stamps are gone
  const bubbles = dealBubbles(app, r);
  if (bubbles)
    setTimeout(() => {
      if (el.isConnected) app.stage.setBubbles?.(bubbles, 9000, () => el.isConnected);
    }, t0 + 500);
  // dead last gets the trombone, on their own phone and on the big screen
  const lastIds = r.game !== 'trust' && r.rows.length > 2 ? r.rows.filter((x) => x.rank === lastRank && x.valid).flatMap((x) => x.ids) : [];
  if (lastIds.length && lastRank > 1) {
    const starLast = lastIds.includes(s.starId);
    setTimeout(() => {
      if (lastIds.includes(s.you)) {
        sfx.sad();
        haptic([40, 60, 40]);
      } else if (starLast) {
        crowd.cheer();
        crowd.laugh({ at: 0.4 });
      } else crowd.sad();
      const dl = h('div', { class: 'dead-last display' + (starLast ? ' star' : ''), role: 'status' }, h('span', { class: 'dl-eye', text: starLast ? 'CAME DEAD LAST. EVERYBODY WINS!' : ['DEAD LAST · PRESIDENT OF THE BRENNAN FAN CLUB', 'DEAD LAST · PARTICIPATION TROPHY', 'DEAD LAST · EMOTIONAL SUPPORT CONTESTANT', 'DEAD LAST · BRAVE EFFORT, WRONG DIRECTION', 'DEAD LAST · STILL GETS DESSERT', 'DEAD LAST · ACCEPTING SYMPATHY HUGS', 'DEAD LAST · BRENNAN’S FAVORITE PERSON', 'DEAD LAST · IT’S AN HONOR JUST TO BE HERE', 'DEAD LAST · SPEEDRUNNING HUMILITY'][(s.match?.round || 0) % 9].replace('BRENNAN', app.starName.toUpperCase()) }), h('span', { text: lastIds.map((id) => app.name(id).toUpperCase()).join(' & ') }));
      el.appendChild(dl);
      setTimeout(() => dl.remove(), 3200);
    }, t0 + 1700);
  }

  return {
    el,
    update() {
      bar.update();
    },
    onReact(m) {
      reactBar.float?.(m);
    },
  };
}

const STAMP_MS = 2300;

/** Full-screen "AND THE WINNER IS…" then a stamp with the winners' faces. */
function winnerStamp(app, r, delay = 0) {
  const s = app.s;
  let line;
  let ids;
  let mood = 'win';
  if (r.game === 'trust') {
    const t = r.highlights?.trust;
    if (!t?.partner) return null;
    const P = app.name(t.partner).toUpperCase();
    const S = app.starName.toUpperCase();
    const outcome = {
      stolen: [[t.partner], `${P} ROBBED ${S}!`, 'steal'],
      caught: [[s.starId], `${S} CAUGHT ${P}!`, 'win'],
      split: [[s.starId, t.partner], 'THEY SPLIT IT!', 'win'],
      safe: [[s.starId, t.partner], 'BOTH PLAYED IT SAFE.', 'win'],
    }[t.key] || [[t.partner], t.choice === 'steal' ? `${P} STOLE IT!` : `${P} KEPT THE FAITH`, t.choice === 'steal' ? 'steal' : 'win'];
    [ids, line, mood] = outcome;
  } else {
    const top = r.rows.filter((x) => x.rank === 1 && x.valid);
    if (!top.length) return null;
    ids = top.flatMap((x) => x.ids);
    const names = ids.map((id) => app.name(id).toUpperCase());
    const allTied = top.length > 1 && top.length === r.rows.filter((x) => x.valid).length;
    line = allTied ? 'IT’S A TIE. EVERYBODY WINS. (UGH.)' : `${names.length > 2 ? names.slice(0, -1).join(', ') + ' & ' + names.at(-1) : names.join(' & ')} ${names.length === 1 ? 'WINS' : 'WIN'}!`;
    if (allTied) mood = 'tie';
  }
  const iWon = ids.includes(s.you);
  // Brennan vs. Everybody: the room boos the star's wins (lovingly)
  const starWon = r.game !== 'trust' && mood !== 'tie' && ids.includes(s.starId);
  // ...and cheers the star's losses (that's the whole show)
  const starPlayed = r.rows.some((x) => x.valid && x.ids.includes(s.starId));
  const starLost = r.game !== 'trust' && mood !== 'tie' && starPlayed && !ids.includes(s.starId);
  const S = app.starName.toUpperCase();
  const rnd = s.match?.round || 0;
  const lossLine = app.isStar ? ['YOU LOST. ON YOUR OWN SHOW.', 'YOUR SHOW. THEIR WIN.', 'THE CROWD IS… THRILLED, ACTUALLY.', 'THEY’RE CHEERING. NOT FOR YOU.', 'DEMAND A RECOUNT.', 'THAT ONE’S GOING IN THE BLOOPER REEL.'][rnd % 6] : [`${S} LOST. THE CROWD GOES WILD.`, `${S} HAS LEFT THE CHAT.`, `${S} NEEDS A MINUTE.`, `${S} WILL BE TALKING TO THE PRODUCERS.`, `${S} IS ALREADY ASKING FOR A REMATCH.`, `${S} LOST. NOBODY IS SAD.`][rnd % 6];
  const starWinLine = r.game === 'arena' ? 'YOU SURVIVED EVERYBODY. THEY’RE FURIOUS.' : ['THEY’RE BOOING. TAKE A BOW.', 'THE CROWD HATES THIS. PERFECT.', 'YOUR SHOW. YOUR WIN. THEIR PROBLEM.', 'SAY SOMETHING HUMBLE. (DON’T.)', 'EVERYBODY LOST TO YOU. AGAIN.', 'SOMEBODY IS TYPING AN APPEAL.'][rnd % 6];
  const contenders = r.game === 'trust' ? [] : r.rows.filter((x) => x.valid).flatMap((x) => x.ids).slice(0, 6);
  const big = h(
    'div',
    { class: 'ws-big display' },
    h('div', { class: 'ws-faces' }, ...ids.slice(0, 4).map((id) => face(app, id, 64, mood === 'steal' ? 'smug' : 'joy'))),
    h('div', { class: 'ws-line', text: line }),
    starWon ? h('div', { class: 'ws-boo', text: app.isStar ? starWinLine : ['BOOOOO! (lovingly)', 'THE JUDGES HAVE BEEN BRIBED.', 'THIS IS GOING TO BE UNBEARABLE.', 'NOBODY CLAP. NOBODY.'][rnd % 4] }) : starLost ? h('div', { class: 'ws-boo', text: lossLine }) : null,
  );
  // the drumroll has something to look at: every contender's face, flickering
  const sweep = contenders.length > 1 ? h('div', { class: 'ws-sweep' }, ...contenders.map((id, i) => {
    const f = face(app, id, 56, 'surprised');
    f.style.animationDelay = `${(i * 0.13).toFixed(2)}s`;
    return f;
  })) : null;
  const el = h('div', { class: `win-stamp ${mood}` + (iWon ? ' mine' : ''), 'aria-live': 'polite' }, h('p', { class: 'ws-tease display', text: r.game === 'trust' ? 'THE ENVELOPE SAYS…' : 'AND THE WINNER IS…' }), sweep, big);
  const later = (fn, ms) => setTimeout(fn, ms + delay);
  if (delay) {
    el.style.visibility = 'hidden';
    setTimeout(() => (el.style.visibility = ''), delay);
  }
  // The finale already did two drumrolls on stage: its stamp is a quick recap.
  const quick = r.game === 'trust';
  const goneAt = quick ? 2600 : STAMP_MS + 1400;
  if (app.reduced) {
    el.classList.add('landed');
    later(() => el.classList.add('gone'), 1800);
  } else {
    if (!quick) later(() => crowd.drumroll(), 0);
    later(() => {
      el.classList.add('landed');
      haptic(iWon ? [30, 40, 30, 40, 60] : 20);
      if (mood === 'steal') {
        crowd.ooh();
        crowd.scratch({ gain: 0.8 });
      } else {
        crowd.airhorn();
        if (starWon) setTimeout(() => crowd.boo(), 500);
        else crowd.applause(true, { at: 0.1 });
        if (starLost) setTimeout(() => crowd.laugh({ gain: 0.7 }), 700);
      }
      if (iWon) sfx.fanfare();
      else sfx.thud();
    }, quick ? 80 : 1500);
    later(() => el.classList.add('gone'), goneAt);
  }
  later(() => el.remove(), goneAt + 700);
  return { el };
}

const RECEIPT_MS = 3000;

/**
 * At most three short first-person bubbles for the stage: the secret deal first
 * (only what the receipts already made public), then whoever the receipts roast
 * or praise. Same lines on every screen.
 */
function dealBubbles(app, r) {
  const out = {};
  const seed = (r.receipts || []).reduce((n, x) => n + (x.text?.length || 0), 0);
  const add = (id, text, tone = '') => {
    if (!id || out[id] || Object.keys(out).length >= 3 || !app.player(id)) return;
    out[id] = [text, tone];
  };
  const one = (arr, k = 0) => arr[(seed + k) % arr.length];
  const d = r.deal;
  if (d?.status === 'paid') add(d.recipientId, 'I TOOK THE MONEY 💰', 'bad');
  else if (d?.status === 'rejected') add(d.recipientId, 'I SAID NO 😇', 'good');
  else if (d?.status === 'unfulfilled') add(d.recipientId, 'I FORGOT TO DO IT', 'meh');
  (r.receipts || []).forEach((rc, i) => {
    const ids = rc.ids || [];
    if (rc.kind === 'betrayal') ids.slice(1).forEach((id) => add(id, one(['WAIT, WHAT?!', 'I TRUSTED YOU!'], i), 'hot'));
    else if (rc.kind === 'loyal') add(ids[0], 'I SAID NO 😇', 'good');
    else if (rc.kind === 'praise') add(ids[0], /never|not one|zero/i.test(rc.text || '') ? 'NEVER CAUGHT 😎' : one(['NAILED IT', 'TOO EASY', 'I’M A NATURAL'], i), 'good');
    else if (rc.kind === 'roast') add(ids[0], one(['NOT MY FAULT', 'I MEANT TO DO THAT', 'NO COMMENT'], i));
  });
  return Object.keys(out).length ? out : null;
}

/** A paid bribe is the best moment of the night: it gets the whole screen. */
function receiptStamp(app, r) {
  const d = r.deal;
  if (d?.status !== 'paid' || r.game === 'trust') return null;
  const s = app.s;
  const lines = r.receipts.filter((x) => x.kind === 'betrayal').map((x) => x.text);
  const name = app.name(d.recipientId).toUpperCase();
  const me = d.recipientId === s.you;
  const el = h(
    'div',
    { class: 'win-stamp receipt-stamp' + (me ? ' mine' : ''), 'aria-live': 'polite' },
    h('p', { class: 'ws-tease display', text: 'WAIT. THERE’S A RECEIPT.' }),
    h(
      'div',
      { class: 'ws-big display' },
      h('div', { class: 'rs-tag', text: 'RECEIPT' }),
      h('div', { class: 'ws-faces' }, face(app, d.recipientId, 72, 'guilty')),
      h('div', { class: 'ws-line', text: me ? 'YOU TOOK THE BRIBE!' : app.isStar ? 'YOUR BRIBE WORKED.' : `${name} TOOK THE BRIBE!` }),
      h('div', { class: 'rs-amt', text: app.isStar && !me ? `${name} THREW IT. +${fmt(d.reward)} TO THEM.` : `+${fmt(d.reward)} BRIBE MONEY` }),
      ...lines.slice(0, 2).map((t) => h('p', { class: 'rs-line', text: t })),
    ),
  );
  if (app.reduced) el.classList.add('landed');
  else {
    sfx.glitch();
    setTimeout(() => {
      el.classList.add('landed');
      crowd.ooh();
      sfx.cash();
      haptic(me ? [40, 40, 40] : 15);
      setTimeout(() => crowd.laugh({ gain: 0.7 }), 700);
    }, 700);
  }
  setTimeout(() => el.classList.add('gone'), RECEIPT_MS - 450);
  setTimeout(() => el.remove(), RECEIPT_MS + 200);
  return { el };
}

/** The Trust Account has no ranking: show both choices and who called it. */
function trustSummary(app, r) {
  const t = r.highlights?.trust;
  if (!t?.partner) return h('p', { class: 'tr-sum-none', text: 'The account stayed closed.' });
  const label = { trust: 'TRUST', protect: 'PROTECT', help: 'HELP', steal: 'STEAL' };
  const row = (id, choice, amount) => h('div', { class: `tr-sum-row ${choice}` }, face(app, id, 34), h('span', { class: 'rk-names', text: app.name(id) }), h('span', { class: `tr-sum-choice ${choice}`, text: label[choice] }), h('span', { class: 'rk-pts' + (amount < 0 ? ' neg' : ''), text: amount ? signed(amount) : '±0' }));
  const jurors = (t.jury?.help?.length || 0) + (t.jury?.steal?.length || 0);
  return h(
    'div',
    { class: 'tr-sum' },
    row(app.s.starId, t.star, t.pay.star),
    row(t.partner, t.choice, t.pay.partner),
    jurors ? h('p', { class: 'tr-sum-jury', text: `${t.right.length} of ${jurors} called it${t.right.length ? `: ${t.right.map((id) => app.name(id)).join(', ')}` : '.'}` }) : null,
  );
}

function reactions(app) {
  const kinds = [
    ['laugh', '😂'],
    ['shock', '😱'],
    ['eyeroll', '🙄'],
    ['clap', '👏'],
    ['sus', '🤨'],
  ];
  const floatLayer = h('div', { class: 'react-float' });
  const bar = h('div', { class: 'react-bar' }, ...kinds.map(([k, e]) => h('button', { class: 'react', 'aria-label': k, text: e, onclick: () => { send({ t: 'react', r: k }); haptic(8); } })), floatLayer);
  bar.float = (m) => {
    const e = kinds.find(([k]) => k === m.r)?.[1] || '👏';
    const b = h('span', { class: 'bubble' }, h('span', { class: 'b-e', text: e }), h('span', { class: 'b-n', text: app.name(m.id) }));
    b.style.left = `${10 + Math.random() * 70}%`;
    floatLayer.appendChild(b);
    setTimeout(() => b.remove(), 2200);
  };
  return bar;
}

function countUp(el, to, ms, format = fmt) {
  if (!ms) {
    el.textContent = format(to);
    return;
  }
  const t0 = performance.now();
  const step = (now) => {
    const k = Math.min(1, (now - t0) / ms);
    const e = 1 - Math.pow(1 - k, 3);
    el.textContent = format(Math.round(to * e));
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

export function ordinal(n) {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

// ───────────────────────── gift ─────────────────────────
export function giftScreen(app) {
  const gift = app.s.gift;
  const lines = [...gift.lines, gift.signature].filter(Boolean);
  const cont = h('div', { class: 'gift-cont' });
  const el = h(
    'section',
    { class: 'gift' },
    h('div', { class: 'gift-card paper', 'data-occlude': '' }, h('span', { class: 'gift-ribbon', html: '' }, icon('gift')), ...lines.map((l, i) => h('p', { class: 'gift-line' + (i === 0 ? ' first display' : ''), style: { '--d': `${0.6 + i * 1.5}s` }, text: l })), cont),
  );
  const starId = app.s.starId;
  app.stage.setGroups(null);
  for (const p of app.s.players) app.stage.act(p.id, p.id === starId ? 'surprised' : 'cheer');
  setTimeout(() => app.stage.act(starId, 'victory'), 2500);
  // the room's part: a drumroll, applause on the first line, a cheer at the end
  crowd.drumroll();
  setTimeout(() => crowd.applause(true), 700);
  setTimeout(() => crowd.cheer(), 600 + lines.length * 1500);
  // everyone who isn't Brennan gets a confetti cannon aimed at him
  if (app.s.you !== starId && !app.tv) {
    let n = 0;
    const cannon = btn(`THROW CONFETTI AT ${app.starName.toUpperCase()}`, {
      variant: 'lime',
      block: true,
      onClick: () => {
        send({ t: 'react', r: 'clap' });
        sfx.pop({ rate: 1 + (n++ % 6) * 0.08 });
        haptic(10);
        confettiBurst(el);
      },
    });
    el.appendChild(h('div', { class: 'gift-cannon' }, cannon));
  }
  const showBtn = () => {
    cont.replaceChildren(
      gift.canContinue
        ? btn(gift.continueLabel, { variant: 'coral', big: true, block: true, onClick: () => { send({ t: 'giftContinue' }); sfx.fanfare(); } })
        : h('p', { class: 'muted center', text: `Waiting for ${app.starName}…` }),
    );
  };
  setTimeout(showBtn, app.reduced ? 300 : 600 + lines.length * 1500);
  return { el };
}

function confettiBurst(host) {
  const colors = ['#FF6B57', '#FFC23D', '#C5F23A', '#47B5FF', '#FF8FB8', '#FFF4E0'];
  for (let i = 0; i < 18; i++) {
    const p = h('span', { class: 'confetti-bit' });
    p.style.left = `${50 + (Math.random() - 0.5) * 40}%`;
    p.style.background = colors[i % colors.length];
    p.style.setProperty('--dx', `${(Math.random() - 0.5) * 340}px`);
    p.style.setProperty('--dy', `${-220 - Math.random() * 260}px`);
    p.style.setProperty('--r', `${(Math.random() - 0.5) * 720}deg`);
    host.appendChild(p);
    setTimeout(() => p.remove(), 1300);
  }
}

// ───────────────────────── booth (between rounds) ─────────────────────────
export function boothScreen(app) {
  const bar = matchBar(app);
  const timer = timerRing();
  const el = h('section', { class: 'boothscr' }, bar.el);
  const body = h('div', { class: 'prod-body', 'data-occlude': '' });
  el.appendChild(body);
  let sel = [];
  let line = 0;
  let lastSig = '';
  function paint() {
    bar.update();
    timer.update(app);
    const s = app.s;
    const next = GAMES[s.nextGame];
    if (!app.isStar) {
      if (lastSig === 'other') return;
      lastSig = 'other';
      // nothing to do while the star schemes, so the room heckles them
      body.replaceChildren(h('div', { class: 'booth sheet' }, h('div', { class: 'pick-head' }, h('div', {}, h('p', { class: 'eyebrow gold', text: 'Meanwhile' }), h('h2', { class: 'h-m', text: `${app.starName} is in the producer booth.` })), timer.el), h('p', { class: 'muted', text: `Up next: ${next ? `${next.title}${next.short && next.short !== next.title ? ` (${next.short})` : ''}` : 'the next game'}. ${['It’s probably about you.', 'Somebody in this room is about to get paid.', `${app.starName} is buying favors. Look innocent.`, `Stare at ${app.starName} until it gets weird.`][(s.match?.round || 0) % 4]}` }), heckleGrid(app)));
      return;
    }
    const b = s.booth;
    if (!b) return;
    const sig = JSON.stringify([b, sel, line]);
    if (sig === lastSig) return;
    lastSig = sig;
    const parts = [h('div', { class: 'pick-head' }, h('div', {}, h('p', { class: 'eyebrow gold', text: 'SECRET · HIDE YOUR PHONE' }), h('h2', { class: 'h-m', text: `Next: ${next?.title}${next?.short && next.short !== next.title ? ` (${next.short})` : ''}` })), h('div', { class: 'head-r' }, timer.el, h('button', { class: 'skip-pill', type: 'button', text: 'Skip', onclick: () => send({ t: 'producer', a: 'pass' }) }))), h('div', { class: 'tokens-row' }, h('span', { class: 'muted', text: 'Bribes left' }), ...Array.from({ length: PRODUCER.startTokens }, (_, i) => h('span', { class: 'tok big' + (i < b.tokens ? ' on' : '') })))];
    if (b.forced) parts.push(h('p', { class: 'ok', text: `Done: ${b.forced.ids.map((id) => app.name(id)).join(' + ')} are partners next round.` }));
    else if (b.canForce && b.tokens >= 1) {
      const people = s.match.roster.filter((id) => id !== s.you);
      parts.push(
        h('p', { class: 'eyebrow', text: 'Force two people to team up · 1 bribe' }),
        h(
          'div',
          { class: 'target-grid small' },
          ...people.map((id) => {
            const on = sel.includes(id);
            const bt = h('button', { class: 'target' + (on ? ' on' : '') }, face(app, id, 40), h('span', { text: app.name(id) }));
            bt.addEventListener('click', () => {
              sel = on ? sel.filter((x) => x !== id) : [...sel, id].slice(-2);
              sfx.click();
              paint();
            });
            return bt;
          }),
        ),
        btn(sel.length === 2 ? `PAIR ${app.name(sel[0]).toUpperCase()} + ${app.name(sel[1]).toUpperCase()}` : 'PICK TWO PEOPLE', { variant: 'gold', block: true, disabled: sel.length !== 2, onClick: () => { send({ t: 'producer', a: 'force', a1: sel[0], a2: sel[1], line }); sfx.cash(); } }),
      );
    }
    if (b.canChoose && b.tokens >= 1 && b.options.length > 1) {
      parts.push(h('p', { class: 'eyebrow', text: 'Or choose the next game · 1 bribe' }), h('div', { class: 'game-opts' }, ...b.options.map((gid) => btn(GAMES[gid].title, { variant: gid === s.nextGame ? 'lime' : 'cream', small: true, onClick: () => send({ t: 'producer', a: 'game', game: gid }) }))));
    }
    parts.push(btn('DONE', { variant: 'ink', small: true, block: true, onClick: () => send({ t: 'producer', a: 'pass' }) }));
    body.replaceChildren(h('div', { class: 'booth sheet' }, ...parts));
  }
  return { el, update: paint, mounted: paint };
}

// ───────────────────────── final ─────────────────────────
export function finalScreen(app) {
  const s = app.s;
  const f = s.final;
  const st = f.standings;
  const winner = st[0];
  const starTotal = f.starTotal;
  const above = st.filter((x) => x.id !== s.starId && x.total > starTotal);
  const margin = st[1] ? winner.total - st[1].total : 0;
  const el = h('section', { class: 'final' });
  const top = h('header', { class: 'topbar' }, h('span', { class: 'chip', text: `Match ${s.match.n} · final` }), h('div', { class: 'topbar-r' }, gearButton(app), muteButton()));
  const hero = h('div', { class: 'final-hero', 'data-topbar': '' }, h('p', { class: 'eyebrow', text: 'Winner' }), h('h1', { class: 'h-xl extrude', text: app.name(winner.id).toUpperCase() }), h('p', { class: 'final-pts display', text: `${fmt(winner.total)} points` }), margin > 0 && margin <= 100 ? h('p', { class: 'final-margin display', text: `BY ${fmt(margin)} POINTS. PHOTO FINISH.` }) : null);
  const others = st.filter((x) => x.id !== s.starId).length;
  const aboveTxt = above.length && above.length === others ? `EVERYBODY BEAT ${app.starName.toUpperCase()}. Nobody is surprised.` : above.length ? `Beat ${app.starName}: ${above.map((x) => app.name(x.id)).join(', ')}` : `Nobody beat ${app.starName}. ${app.starName} will never let you forget this.`;
  const board = h('ol', { class: 'board final-board' }, ...st.map((x, i) => h('li', { class: 'b-row' + (x.id === s.you ? ' me' : '') + (x.id === s.starId ? ' star' : '') }, h('span', { class: 'b-rank', text: String(i + 1) }), face(app, x.id, 30), h('span', { class: 'b-name', text: app.name(x.id) }), h('span', {}), h('span', { class: 'b-delta' }), h('span', { class: 'b-total', text: fmt(x.total) }))));
  const actions = h('div', { class: 'final-actions' });
  if (app.isHost) actions.append(btn('REMATCH', { variant: 'lime', big: true, block: true, icon: icon('replay'), onClick: () => send({ t: 'host', a: 'rematch' }) }), btn('BACK TO LOBBY', { variant: 'ink', block: true, onClick: () => send({ t: 'host', a: 'lobby' }) }));
  else actions.append(h('p', { class: 'cta-wait' }, h('span', { class: 'dots' }), 'Waiting for the host to call a rematch'));
  el.append(top, h('div', { class: 'final-body' }, hero, h('div', { class: 'panel final-panel', 'data-occlude': '' }, margin > 0 && margin <= 100 ? h('p', { class: 'final-margin panel-margin display', text: `${app.name(winner.id).toUpperCase()} BY ${fmt(margin)}. PHOTO FINISH.` }) : null, s.kind === 'gift' && app.isStar ? h('p', { class: 'final-xmas display', text: `MERRY CHRISTMAS, ${app.starName.toUpperCase()}. THE SHOW IS YOURS NOW. PLAY IT WITH EVERYBODY.` }) : null, h('p', { class: 'above', text: aboveTxt }), board, actions)));
  // podium acting
  app.stage.setGroups(null);
  st.forEach((x, i) => app.stage.act(x.id, i === 0 ? 'victory' : i === st.length - 1 ? 'defeat' : x.total > starTotal ? 'cheer' : 'idle'));
  if (winner.id !== s.starId) app.stage.express(s.starId, 'surprised', 4);
  // On wide screens the marquee itself becomes the winner sign (the DOM hero
  // would otherwise sit on top of the sign's own title).
  const wide = matchMedia('(min-width: 900px)');
  const paintSign = () => app.stage.setSignWinner(wide.matches ? { name: app.name(winner.id), pts: `${fmt(winner.total)} POINTS` } : null);
  paintSign();
  wide.addEventListener?.('change', paintSign);
  const timers = [];
  const celebrate = () => {
    sfx.fanfare();
    crowd.drumroll();
    timers.push(
      setTimeout(() => {
        crowd.airhorn();
        crowd.applause(true);
        sfx.crowd(true);
      }, 1600),
    );
  };
  const awards = (f.awards || []).filter((a) => AWARD_COPY[a.key]);
  const reel = awards.length ? awardReel(app, el, awards, celebrate) : (celebrate(), null);
  return {
    el,
    unmount() {
      reel?.stop();
      timers.forEach(clearTimeout);
      wide.removeEventListener?.('change', paintSign);
      app.stage.setSignWinner(null);
    },
  };
}

// The awards: every one is earned from something that really happened (the
// server decides who); the jokes live here. The star's award always closes.
const AWARD_COPY = {
  backstab: { title: () => 'BACKSTABBER OF THE YEAR', line: (S) => `Looked ${S} in the eye and took the money.`, look: 'smug', sound: () => (crowd.boo(), crowd.ooh()) },
  loyal: { title: () => 'TOO LOYAL TO FUNCTION', line: (S) => `Could have robbed ${S}. Didn’t. Suspicious.`, look: 'joy', sound: () => (crowd.aww(), crowd.applause()) },
  puppet: { title: (S) => `${S}’S PUPPET`, line: (S, a) => (a.n > 1 ? `Took ${S}’s bribe ${a.n} times. Has no shame.` : `Took ${S}’s bribe. Did the thing. No regrets.`), look: 'guilty', sound: () => (sfx.cash(), crowd.laugh()) },
  incorruptible: { title: () => 'INCORRUPTIBLE', line: (S) => `Turned down ${S}’s money. Who raised you?`, look: 'determined', sound: () => (crowd.ooh(), crowd.applause()) },
  nemesis: { title: (S) => `${S}’S NEMESIS`, line: (S, a) => `Beat ${S} in ${a.n} of ${a.of} games. ${S} will remember this.`, look: 'smug', sound: () => crowd.ooh() },
  shark: { title: () => 'MOST DANGEROUS PERSON HERE', line: (S, a) => `Won ${a.n} games. Do not turn your back.`, look: 'determined', sound: () => crowd.applause() },
  comeback: { title: () => 'COMEBACK KID', line: (S, a) => `Jumped ${a.n} places in one game. Nobody saw it coming.`, look: 'joy', sound: () => crowd.cheer() },
  last: { title: () => 'PARTICIPATION TROPHY', line: () => 'Dead last. Brought the vibes, though.', look: 'sad', sound: () => (crowd.sad(), crowd.laugh()) },
  star_won: { title: (S) => `${S}: CHAMPION (UNDER REVIEW)`, line: (S) => `Everybody vs. ${S}. ${S} won anyway. Merry Christmas, we guess.`, look: 'smug', sound: () => (crowd.boo(), crowd.applause(true)) },
  star_last: { title: (S) => `${S}: THE PEOPLE’S CHAMPION`, line: () => 'Came dead last on their own show. Honestly iconic.', look: 'hurt', sound: () => (crowd.laugh(), crowd.applause(true)) },
  star_mid: { title: (S) => `${S}: THE MAIN CHARACTER`, line: (S, a) => `Everybody vs. ${S}, and ${S} still finished #${a.n}.`, look: 'happy', sound: () => crowd.applause(true) },
};
const AWARD_MS = 3000;

function awardReel(app, host, awards, done) {
  const timers = [];
  const STAR = app.starName.toUpperCase();
  const card = h('div', { class: 'award-card paper' });
  const count = h('p', { class: 'award-n' });
  const wrap = h('div', { class: 'award-reel' }, h('p', { class: 'award-top display', text: 'THE AWARDS' }), count, card, h('p', { class: 'award-skip', text: 'tap to skip' }));
  host.appendChild(wrap);
  let i = -1;
  let over = false;
  const stop = () => {
    over = true;
    timers.forEach(clearTimeout);
  };
  const finish = () => {
    if (over) return;
    stop();
    // a clean cut, never two layers of text: the reel leaves, THEN the winner arrives
    wrap.classList.add('gone');
    setTimeout(() => {
      wrap.remove();
      done();
    }, 320);
  };
  const next = () => {
    if (over) return;
    i += 1;
    if (i >= awards.length) return finish();
    const a = awards[i];
    const c = AWARD_COPY[a.key];
    const isStar = a.id === app.s.starId;
    count.textContent = isStar ? 'AND FINALLY…' : `AWARD ${i + 1} OF ${awards.length}`;
    card.className = 'award-card paper' + (isStar ? ' star' : '') + (a.id === app.s.you ? ' me' : '');
    card.replaceChildren(h('h2', { class: 'award-title display', text: c.title(STAR) }), face(app, a.id, 104, c.look), h('p', { class: 'award-name display', text: app.name(a.id).toUpperCase() }), h('p', { class: 'award-line', text: c.line(app.starName, a) }));
    void card.offsetWidth;
    card.classList.add('in');
    sfx.whoosh();
    timers.push(setTimeout(() => !over && c.sound(), 260));
    app.stage.express(a.id, c.look, 2.6);
    if (a.id === app.s.you) haptic([20, 40, 20]);
    timers.push(setTimeout(next, isStar ? AWARD_MS + 1500 : AWARD_MS));
  };
  wrap.addEventListener('click', finish);
  crowd.drumroll();
  timers.push(setTimeout(next, 900));
  return { stop };
}

// ───────────────────────── waiting (late joiner) ─────────────────────────
export function waitingScreen(app) {
  const el = h('section', { class: 'waiting' });
  const body = h('div', { class: 'booth sheet' });
  el.append(h('header', { class: 'topbar' }, h('span', { class: 'chip', text: `ROOM ${app.s.code}` }), h('div', { class: 'topbar-r' }, gearButton(app), muteButton())), body);
  let last = '';
  return {
    el,
    update() {
      const s = app.s;
      const g = GAMES[s.match?.game];
      const sig = JSON.stringify([s.match?.round, s.phase.name]);
      if (sig === last) return;
      last = sig;
      body.replaceChildren(h('p', { class: 'eyebrow', text: 'You made it' }), h('h2', { class: 'h-m', text: "You're in for the next match." }), h('p', { class: 'muted', text: g ? `They're playing round ${s.match.round + 1}: ${g.title}. Scores and pairings are locked until the next match, so nothing gets scrambled.` : 'Hang tight.' }));
    },
  };
}
