// Match screens: the stage wrapper around every round.
import { h, btn, setText, toast } from './dom.js';
import { icon } from './icons.js';
import { send, serverNow } from '../net.js';
import { setPortrait } from '../render/portraits.js';
import { sfx, haptic, crowd } from '../audio.js';
import { muteButton } from './screens-entry.js';
import { gearButton } from './screens-lobby.js';
import { demo } from './demos.js';
import { GAMES, PRODUCER } from '../../../shared/games.js';
import { TEACH } from '../../../shared/teach.js';
import { fmtPoints } from '../../../shared/scoring.js';
import { practiceFor } from '../games/index.js';
import { alibiSummary } from '../games/stack.js';

const fmt = fmtPoints;
const signed = (n) => (n < 0 ? `−${fmt(-n)}` : `+${fmt(n)}`);
/** "3/5" for the games; the finale twist is labelled on its own. */
function roundLabel(m) {
  const g = GAMES[m.game];
  if (g?.finale) return 'Final twist';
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
      const mine = m.totals[app.s.you] ?? 0;
      setText(score, fmt(mine));
      if (app.isStar) {
        const ahead = m.roster.filter((id) => (m.totals[id] ?? 0) > mine).length;
        setText(gap, ahead ? `${ahead} ahead of you` : 'Nobody ahead');
        tokens.style.display = '';
        tokens.replaceChildren(...Array.from({ length: PRODUCER.startTokens }, (_, i) => h('span', { class: 'tok' + (i < m.tokens ? ' on' : '') })));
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
  const t = TEACH[g.id];
  const total = s.match.order.filter((id) => !GAMES[id]?.finale).length;
  const pool = Object.values(GAMES).filter((x) => x.id !== g.id && !x.finale).map((x) => x.title.toUpperCase());
  // a short reel: shuffled decoys, then the real title last
  const reel = [];
  for (let i = 0; i < 9; i++) reel.push(pool[(i * 7 + s.match.round * 3) % pool.length]);
  reel.push(g.title.toUpperCase());
  const strip = h('div', { class: 'slot-strip' }, ...reel.map((txt) => h('div', { class: 'slot-item display', text: txt })));
  const verb = h('p', { class: 'slot-verb display', text: app.sub(t?.verb || '') });
  const el = h(
    'section',
    { class: 'intro intro-slot' + (app.reduced ? ' reduced' : '') },
    h(
      'div',
      { class: 'slot-card' },
      h('p', { class: 'slot-round display', text: g.finale ? 'ONE MORE THING…' : `GAME ${s.match.round + 1} OF ${total}` }),
      h('div', { class: 'slot-window' }, strip),
      verb,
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
  const t = TEACH[g.id] || { verb: g.title, phone: '', pc: '', win: '' };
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
    practice = practiceFor(g.id, app);
    // With no hands-on practice, the animated control demos teach instead.
    const demos = practice
      ? null
      : h('ul', { class: 'ctl-list' }, ...(isPc() ? hw.pc : hw.phone).slice(0, 3).map((c) => h('li', { class: 'ctl' }, demo(c.icon, c), h('span', { class: 'ctl-txt', text: app.sub(c.text) }))));
    const rules = h('details', { class: 'ht-more' }, h('summary', { text: 'Exact rules' }), h('p', {}, app.sub(hw.goal), ' ', app.sub(hw.penalty)), h('p', {}, app.sub(hw.scoring)));
    card.replaceChildren(
      h('div', { class: 'ht-head' }, h('p', { class: 'ht-name', text: g.finale ? 'The final twist' : `Game ${app.s.match.round + 1} · ${g.title}` }), timer.el),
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
      readyBtn.querySelector('.face').lastChild.textContent = me?.ready ? 'READY!' : "I'M READY";
      readyInfo.replaceChildren(
        h('span', { text: `${ready} of ${roster.length} ready` }),
        ...roster.filter((p) => !p.ready).slice(0, 5).map((p) => h('span', { class: 'mini', text: p.connected ? p.name : `${p.name} (away)` })),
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
function bumper(app, extra) {
  return h(
    'div',
    { class: 'bumper' },
    h('div', { class: 'tv' }, h('div', { class: 'tv-screen' }, h('span', { class: 'tv-bars' }), h('p', { class: 'tv-text display', text: 'PRODUCTION BREAK' }), h('p', { class: 'tv-sub', text: 'The producers are making some calls.' }))),
    extra || null,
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
      h('p', { class: 'eyebrow', text: `Promise ${partners.map((id) => app.name(id)).join(' & ')} something` }),
      mine
        ? h('p', { class: 'pledge-done', text: `You said: “${mine}”` })
        : h(
            'div',
            { class: 'pledge-row' },
            ...['TRUST ME', 'I WOULD NEVER', 'NO PROMISES'].map((t) => btn(t, { variant: t === 'NO PROMISES' ? 'ink' : 'cream', small: true, onClick: () => { send({ t: 'pledge', text: t }); sfx.pop(); } })),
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
  let picked = null;
  let tier = null;
  let pledge = null;
  const body = h('div', { class: 'prod-body', 'data-occlude': '' });
  el.appendChild(body);

  function paintStar() {
    const pv = app.s.producer;
    if (!pv) return;
    if (pv.decided) {
      body.replaceChildren(h('div', { class: 'booth sheet' }, h('p', { class: 'eyebrow', text: 'Producer booth' }), h('h2', { class: 'h-m', text: 'Done. Act natural.' }), h('p', { class: 'muted', text: 'Everyone else is staring at a production break.' })));
      return;
    }
    const offer = pv.offers.find((o) => o.tier === tier) || pv.offers[0];
    tier = offer.tier;
    const affordable = pv.tokens - pv.reserved >= offer.cost;
    const people = h(
      'div',
      { class: 'target-grid' },
      ...pv.eligible.map((id) => {
        const b = h('button', { class: 'target' + (picked === id ? ' on' : ''), 'aria-pressed': String(picked === id) }, face(app, id, 52), h('span', { text: app.name(id) }));
        b.addEventListener('click', () => {
          picked = id;
          sfx.click();
          paintStar();
        });
        return b;
      }),
    );
    body.replaceChildren(
      h(
        'div',
        { class: 'booth sheet' },
        h('div', { class: 'pick-head' }, h('div', {}, h('p', { class: 'eyebrow gold', text: 'Producer booth · only you see this' }), h('h2', { class: 'h-m', text: 'Fund a secret deal?' })), timer.el),
        h('div', { class: 'tokens-row' }, h('span', { class: 'muted', text: 'Your budget' }), ...Array.from({ length: PRODUCER.startTokens }, (_, i) => h('span', { class: 'tok big' + (i < pv.tokens - pv.reserved ? ' on' : '') }))),
        h(
          'div',
          { class: 'deal-card' },
          h('div', { class: 'deal-amt display', text: `${fmt(offer.reward)}` }),
          h('div', {}, h('p', { class: 'deal-short display', text: offer.short }), h('p', { class: 'deal-txt', text: offer.text }), h('p', { class: 'deal-cost', text: `Costs ${offer.cost} token${offer.cost > 1 ? 's' : ''}. Paid by the show, only if they really do it.` })),
        ),
        h('p', { class: 'eyebrow', text: 'Offer it to' }),
        people,
        h(
          'div',
          { class: 'booth-actions' },
          btn(picked ? `OFFER IT TO ${app.name(picked).toUpperCase()}` : 'PICK SOMEONE', { variant: 'gold', block: true, disabled: !picked || !affordable, onClick: () => { send({ t: 'producer', a: 'offer', target: picked, tier }); sfx.cash(); } }),
          btn('NO DEAL THIS ROUND', { variant: 'ink', small: true, block: true, onClick: () => send({ t: 'producer', a: 'pass' }) }),
        ),
      ),
    );
  }

  function paintOther() {
    if (mode === 'other') {
      pledge?.paint?.();
      return;
    }
    mode = 'other';
    pledge = pledgeBlock(app);
    body.replaceChildren(bumper(app, pledge));
  }

  return {
    el,
    update() {
      bar.update();
      timer.update(app);
      if (app.isStar) {
        const sig = JSON.stringify([app.s.producer, picked, tier]);
        if (sig !== mode) {
          mode = sig;
          paintStar();
        }
      } else paintOther();
    },
  };
}

export function offerScreen(app) {
  const bar = matchBar(app);
  const timer = timerRing();
  const el = h('section', { class: 'offerscr' }, bar.el);
  const body = h('div', { class: 'prod-body', 'data-occlude': '' });
  el.appendChild(body);
  let mode = null;
  let pledge = null;
  return {
    el,
    update() {
      bar.update();
      timer.update(app);
      const s = app.s;
      if (s.offer) {
        if (mode !== 'offer:' + s.offer.status) {
          mode = 'offer:' + s.offer.status;
          const o = s.offer;
          const decided = o.status !== 'offered';
          body.replaceChildren(
            h(
              'div',
              { class: 'offer-card glitch-in' },
              h('p', { class: 'offer-eyebrow', text: 'PRIVATE OFFER · ONLY YOU CAN SEE THIS' }),
              h('h2', { class: 'offer-amt display', text: `${fmt(o.reward)} POINTS.` }),
              h('h3', { class: 'offer-short display', text: o.short }),
              h('p', { class: 'offer-txt', text: o.text }),
              o.flavor ? h('p', { class: 'offer-flavor', text: o.flavor }) : null,
              h('p', { class: 'offer-fine', text: `From ${app.starName}'s producer budget. Paid only if you actually do it. Your normal points still count.` }),
              decided
                ? h('p', { class: 'offer-done display', text: o.status === 'accepted' ? 'DEAL. ACT NATURAL.' : 'DECLINED.' })
                : h('div', { class: 'offer-actions' }, btn('TAKE THE DEAL', { variant: 'gold', big: true, block: true, onClick: () => { send({ t: 'offer', accept: true }); sfx.cash(); haptic(30); } }), btn('NO THANKS', { variant: 'ink', block: true, onClick: () => { send({ t: 'offer', accept: false }); sfx.click(); } })),
              h('div', { class: 'offer-timer' }, timer.el),
            ),
          );
        }
      } else if (app.isStar && s.myOffer) {
        if (mode !== 'star:' + s.myOffer.status) {
          mode = 'star:' + s.myOffer.status;
          body.replaceChildren(h('div', { class: 'booth sheet' }, h('p', { class: 'eyebrow gold', text: 'Producer booth' }), h('h2', { class: 'h-m', text: s.myOffer.status === 'waiting' ? `Waiting on ${app.name(s.myOffer.recipientId)}…` : s.myOffer.status === 'accepted' ? `${app.name(s.myOffer.recipientId)} took the deal.` : `${app.name(s.myOffer.recipientId)} said no.` }), h('p', { class: 'muted', text: 'Keep a straight face.' })));
        }
      } else {
        if (mode !== 'bumper') {
          mode = 'bumper';
          pledge = pledgeBlock(app);
          body.replaceChildren(bumper(app, pledge));
        } else pledge?.paint?.();
      }
    },
  };
}

// ───────────────────────── reveal (race) ─────────────────────────
export function revealScreen(app) {
  const g = app.gameDef();
  const [a, b] = (g.reveal || 'GOOD CHOICE. NOW BEAT THEM.').split('. ');
  const el = h('section', { class: 'reveal' }, h('div', { class: 'stamp s1 display', text: a + '.' }), h('div', { class: 'stamp s2 display extrude', text: b }));
  sfx.boing();
  setTimeout(() => sfx.thud(), 900);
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
    h('p', { class: 'you-detail' }, myRow?.rank ? `${ordinal(myRow.rank)} place` : myRow && !myRow.valid ? 'No result recorded' : '', mine.deal ? h('span', { class: 'deal-tag', text: ` +${fmt(mine.deal)} secret deal` }) : null, mine.bonus ? h('span', { class: 'bonus-tag' + (mine.bonus < 0 ? ' neg' : ''), text: ` ${signed(mine.bonus)} ${r.game === 'trust' ? 'Trust Account' : r.game === 'stack' ? 'secret alibi' : 'bonus'}` }) : null),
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
  if (app.isStar) {
    const ahead = r.standings.filter((x) => x.total > myTotal).length;
    gapText = ahead ? `${ahead} ${ahead === 1 ? 'PERSON IS' : 'PEOPLE ARE'} AHEAD OF YOU.` : 'NOBODY HAS PASSED YOU. YET.';
  } else {
    const d = myTotal - starTotal;
    gapText = d < 0 ? `YOU'RE ${fmt(-d)} POINTS BEHIND ${app.starName.toUpperCase()}.` : d > 0 ? `YOU'RE ${fmt(d)} POINTS AHEAD OF ${app.starName.toUpperCase()}.` : `YOU'RE TIED WITH ${app.starName.toUpperCase()}.`;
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

  const reactBar = reactions(app);
  const hostNext = app.isHost ? h('button', { class: 'linkbtn tiny host-next', text: 'Next →', onclick: () => send({ t: 'host', a: 'skip' }) }) : null;

  const roundPanel = r.game === 'trust' ? trustSummary(app, r) : r.game === 'stack' ? h('div', {}, rows, alibiSummary(app, r)) : rows;
  body.append(youCard, gap, receipts, h('div', { class: 'results-cols' }, h('div', { class: 'panel results-panel' }, h('p', { class: 'eyebrow', text: 'This round' }), roundPanel), h('div', { class: 'panel results-panel' }, h('p', { class: 'eyebrow', text: 'Overall' }), board)), reactBar, hostNext);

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
  const stamp = winnerStamp(app, r);
  if (stamp) el.appendChild(stamp.el);
  // count up my payout once the stamp has landed
  const pts = youCard.querySelector('.you-pts');
  pts.textContent = signed(0);
  const t0 = app.reduced || !stamp ? 0 : STAMP_MS;
  setTimeout(() => countUp(pts, mine.total, app.reduced ? 0 : 900, signed), t0);
  if (r.deal?.status === 'paid' && r.deal.recipientId === s.you) setTimeout(() => sfx.cash(), t0 + 1100);
  // dead last gets the trombone, on their own phone and on the big screen
  const lastIds = r.game !== 'trust' && r.rows.length > 2 ? r.rows.filter((x) => x.rank === lastRank && x.valid).flatMap((x) => x.ids) : [];
  if (lastIds.length && lastRank > 1) {
    setTimeout(() => {
      if (lastIds.includes(s.you)) {
        sfx.sad();
        haptic([40, 60, 40]);
      } else crowd.sad();
      const dl = h('div', { class: 'dead-last display', role: 'status' }, h('span', { class: 'dl-eye', text: 'DEAD LAST' }), h('span', { text: lastIds.map((id) => app.name(id).toUpperCase()).join(' & ') }));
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
function winnerStamp(app, r) {
  const s = app.s;
  let line;
  let ids;
  let mood = 'win';
  if (r.game === 'trust') {
    const t = r.highlights?.trust;
    if (!t?.partner) return null;
    ids = [t.partner];
    if (t.choice === 'steal') {
      line = `${app.name(t.partner).toUpperCase()} STOLE IT!`;
      mood = 'steal';
    } else line = `${app.name(t.partner).toUpperCase()} KEPT THE FAITH`;
  } else {
    const top = r.rows.filter((x) => x.rank === 1 && x.valid);
    if (!top.length) return null;
    ids = top.flatMap((x) => x.ids);
    const names = ids.map((id) => app.name(id).toUpperCase());
    line = `${names.length > 2 ? names.slice(0, -1).join(', ') + ' & ' + names.at(-1) : names.join(' & ')} ${names.length === 1 ? 'WINS' : 'WIN'}!`;
  }
  const iWon = ids.includes(s.you);
  const big = h('div', { class: 'ws-big display' }, h('div', { class: 'ws-faces' }, ...ids.slice(0, 4).map((id) => face(app, id, 64, mood === 'steal' ? 'smug' : 'joy'))), h('div', { class: 'ws-line', text: line }));
  const el = h('div', { class: `win-stamp ${mood}` + (iWon ? ' mine' : ''), 'aria-live': 'polite' }, h('p', { class: 'ws-tease display', text: r.game === 'trust' ? 'THE ENVELOPE SAYS…' : 'AND THE WINNER IS…' }), big);
  if (app.reduced) {
    el.classList.add('landed');
    setTimeout(() => el.classList.add('gone'), 1800);
  } else {
    crowd.drumroll();
    setTimeout(() => {
      el.classList.add('landed');
      haptic(iWon ? [30, 40, 30, 40, 60] : 20);
      if (mood === 'steal') {
        crowd.ooh();
        crowd.scratch({ gain: 0.8 });
      } else {
        crowd.airhorn();
        crowd.applause(true, { at: 0.1 });
      }
      if (iWon) sfx.fanfare();
      else sfx.thud();
    }, 1500);
    setTimeout(() => el.classList.add('gone'), STAMP_MS + 900);
  }
  setTimeout(() => el.remove(), STAMP_MS + 1600);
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
      body.replaceChildren(h('div', { class: 'booth sheet' }, h('p', { class: 'eyebrow gold', text: 'Meanwhile' }), h('h2', { class: 'h-m', text: `${app.starName} is in the producer booth.` }), h('p', { class: 'muted', text: `Up next: ${next?.title || 'the next game'}. Something is being decided. Possibly about you.` }), timer.el));
      return;
    }
    const b = s.booth;
    if (!b) return;
    const sig = JSON.stringify([b, sel, line]);
    if (sig === lastSig) return;
    lastSig = sig;
    const parts = [h('div', { class: 'pick-head' }, h('div', {}, h('p', { class: 'eyebrow gold', text: 'Producer booth · only you see this' }), h('h2', { class: 'h-m', text: `Next: ${next?.title}` })), timer.el), h('div', { class: 'tokens-row' }, h('span', { class: 'muted', text: 'Budget' }), ...Array.from({ length: PRODUCER.startTokens }, (_, i) => h('span', { class: 'tok big' + (i < b.tokens ? ' on' : '') })))];
    if (b.forced) parts.push(h('p', { class: 'ok', text: `Done: ${b.forced.ids.map((id) => app.name(id)).join(' + ')} are partners next round.` }));
    else if (b.canForce && b.tokens >= 1) {
      const people = s.match.roster.filter((id) => id !== s.you);
      parts.push(
        h('p', { class: 'eyebrow', text: 'Force a pairing · 1 token' }),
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
        h('div', { class: 'line-pick' }, ...b.lines.map((l, i) => h('button', { class: 'line-opt' + (i === line ? ' on' : ''), text: `“${l}”`, onclick: () => { line = i; paint(); } }))),
        btn(sel.length === 2 ? `PAIR ${app.name(sel[0]).toUpperCase()} + ${app.name(sel[1]).toUpperCase()}` : 'PICK TWO PEOPLE', { variant: 'gold', block: true, disabled: sel.length !== 2, onClick: () => { send({ t: 'producer', a: 'force', a1: sel[0], a2: sel[1], line }); sfx.cash(); } }),
      );
    }
    if (b.canChoose && b.tokens >= 1 && b.options.length > 1) {
      parts.push(h('p', { class: 'eyebrow', text: 'Or choose the next game · 1 token' }), h('div', { class: 'game-opts' }, ...b.options.map((gid) => btn(GAMES[gid].title, { variant: gid === s.nextGame ? 'lime' : 'cream', small: true, onClick: () => send({ t: 'producer', a: 'game', game: gid }) }))));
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
  const el = h('section', { class: 'final' });
  const top = h('header', { class: 'topbar' }, h('span', { class: 'chip', text: `Match ${s.match.n} · final` }), h('div', { class: 'topbar-r' }, gearButton(app), muteButton()));
  const hero = h('div', { class: 'final-hero', 'data-topbar': '' }, h('p', { class: 'eyebrow', text: 'Winner' }), h('h1', { class: 'h-xl extrude', text: app.name(winner.id).toUpperCase() }), h('p', { class: 'final-pts display', text: `${fmt(winner.total)} points` }));
  const aboveTxt = above.length ? `Finished above ${app.starName}: ${above.map((x) => app.name(x.id)).join(', ')}` : `Nobody finished above ${app.starName}.`;
  const board = h('ol', { class: 'board final-board' }, ...st.map((x, i) => h('li', { class: 'b-row' + (x.id === s.you ? ' me' : '') + (x.id === s.starId ? ' star' : '') }, h('span', { class: 'b-rank', text: String(i + 1) }), face(app, x.id, 30), h('span', { class: 'b-name', text: app.name(x.id) }), h('span', {}), h('span', { class: 'b-delta', text: x.id !== s.starId && x.total > starTotal ? `beat ${app.starName}` : '' }), h('span', { class: 'b-total', text: fmt(x.total) }))));
  const actions = h('div', { class: 'final-actions' });
  if (app.isHost) actions.append(btn('REMATCH', { variant: 'lime', big: true, block: true, icon: icon('replay'), onClick: () => send({ t: 'host', a: 'rematch' }) }), btn('BACK TO LOBBY', { variant: 'ink', block: true, onClick: () => send({ t: 'host', a: 'lobby' }) }));
  else actions.append(h('p', { class: 'cta-wait' }, h('span', { class: 'dots' }), 'Waiting for the host to call a rematch'));
  el.append(top, h('div', { class: 'final-body' }, hero, h('div', { class: 'panel final-panel', 'data-occlude': '' }, h('p', { class: 'above', text: aboveTxt }), board, actions)));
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
  sfx.fanfare();
  setTimeout(() => sfx.crowd(true), 300);
  return {
    el,
    unmount() {
      wide.removeEventListener?.('change', paintSign);
      app.stage.setSignWinner(null);
    },
  };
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
