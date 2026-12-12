// TV mode: a shared screen (laptop on the TV) that watches the room without a
// seat, like a Jackbox main screen. Everyone plays on their phones; the TV
// shows the room code, teaches each game to the whole room at once, plays the
// music and the crowd, and runs the results drama. It never sees a secret.
import { h, btn, setText, tickWhileMounted } from './dom.js';
import { icon } from './icons.js';
import { send } from '../net.js';
import { unlockAudio, audioReady, music, crowd, sfx } from '../audio.js';
import { muteButton } from './screens-entry.js';
import { face } from './screens-match.js';
import { inviteUrl } from './screens-lobby.js';
import { GAMES } from '../../../shared/games.js';
import { TEACH } from '../../../shared/teach.js';

const fmt = (n) => Math.round(n).toLocaleString('en-US');

function soundButton(app) {
  const b = h('button', { class: 'tvm-sound', type: 'button' }, icon('sound'), h('span', { text: 'CLICK FOR MUSIC + SOUND' }));
  b.addEventListener('click', () => {
    unlockAudio();
    if (app.s) music.set(app.musicFor(app.s));
    setTimeout(() => b.classList.toggle('gone', audioReady()), 300);
  });
  b.classList.toggle('gone', audioReady());
  return b;
}

function tvBar(app) {
  const code = h('span', { class: 'chip tvm-code-chip' });
  const round = h('span', { class: 'chip' });
  const el = h('header', { class: 'topbar tvm-bar' }, h('div', { class: 'topbar-l' }, code, round), h('div', { class: 'topbar-r' }, muteButton()));
  return {
    el,
    update() {
      const s = app.s;
      if (!s) return;
      setText(code, `Join: ${s.code}`);
      const m = s.match;
      if (m && s.phase.name !== 'lobby') {
        const g = GAMES[m.game];
        setText(round, g?.finale ? 'THE FINALE' : `Game ${m.round + 1} of ${m.order.filter((id) => !GAMES[id]?.finale).length} · ${g?.short || ''}`);
        round.style.display = '';
      } else round.style.display = 'none';
    },
  };
}

function clockText(app) {
  const left = app.remaining();
  if (left == null) return '';
  const s = Math.ceil(left);
  return s >= 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : String(s);
}

// ───── no room yet: pick the show ─────
export function tvHomeScreen(app) {
  let creating = false;
  const create = (kind) => {
    if (creating) return;
    creating = true;
    unlockAudio();
    send({ t: 'create', kind });
    setTimeout(() => (creating = false), 2500);
  };
  const el = h(
    'section',
    { class: 'tvm-home' },
    h('header', { class: 'topbar' }, h('span', { class: 'chip', text: 'TV mode' }), muteButton()),
    h(
      'div',
      { class: 'tvm-home-card sheet' },
      h('p', { class: 'eyebrow', text: 'This screen is the stage' }),
      h('h1', { class: 'display tvm-home-title', text: 'EVERYONE PLAYS ON THEIR PHONE.' }),
      h('p', { class: 'tvm-home-sub', text: 'Put this on the TV. Phones scan the code to join. Music and the crowd play from here.' }),
      btn(`START THE SHOW: ${(app.giftStarName || 'Brennan').toUpperCase()} IS THE STAR`, { variant: 'coral', big: true, block: true, icon: icon('crown'), onClick: () => create('gift') }),
      btn('NEW GROUP (ANYONE CAN BE THE STAR)', { variant: 'ink', block: true, onClick: () => create('group') }),
    ),
  );
  return { el };
}

// ───── lobby: the giant room code ─────
export function tvLobbyScreen(app) {
  const bar = tvBar(app);
  const code = h('div', { class: 'tvm-code display' });
  const url = h('p', { class: 'tvm-url' });
  const qr = h('img', { class: 'tvm-qr', alt: 'Scan to join', width: '220', height: '220' });
  const faces = h('div', { class: 'tvm-faces' });
  const status = h('p', { class: 'tvm-status display' });
  const count = h('span', { class: 'chip' });
  const el = h(
    'section',
    { class: 'tvm-lobby' },
    bar.el,
    h(
      'div',
      { class: 'tvm-col', 'data-occlude': '' },
      h(
      'div',
      { class: 'tvm-join sheet' },
      h('div', { class: 'tvm-join-l' }, h('p', { class: 'eyebrow', text: 'Join on your phone' }), code, url, h('p', { class: 'tvm-steps', text: 'Scan the code, or type the link. Pick a nickname. That’s it.' })),
      qr,
    ),
    h('div', { class: 'tvm-roster sheet' }, h('div', { class: 'tvm-roster-head' }, h('p', { class: 'eyebrow', text: 'Contestants' }), count), faces, status, soundButton(app)),
    ),
  );
  let lastUrl = '';
  return {
    el,
    update() {
      const s = app.s;
      bar.update();
      const link = inviteUrl(app);
      if (link !== lastUrl) {
        lastUrl = link;
        qr.src = `/qr.svg?u=${encodeURIComponent(link)}`;
      }
      setText(code, s.code);
      setText(url, link.replace(/^https?:\/\//, ''));
      setText(count, `${s.players.length} of ${s.maxPlayers}`);
      faces.replaceChildren(
        ...s.players.map((p) => h('div', { class: 'tvm-face' + (p.id === s.starId ? ' star' : '') + (p.connected === false ? ' away' : '') }, face(app, p.id, 72), h('span', { text: p.name }), p.id === s.hostId ? h('span', { class: 'mini', text: 'Host' }) : null)),
      );
      const host = s.players.find((p) => p.id === s.hostId);
      let line;
      if (!s.players.length) line = 'First phone in is the host.';
      else if (s.kind === 'gift' && !s.starId) line = `Waiting for ${app.starName} to take his seat…`;
      else if (!s.canStart?.ok) line = s.canStart?.message || 'Waiting for more players…';
      else line = `${host?.name || 'The host'} starts the show from their phone.`;
      setText(status, line);
    },
  };
}

// ───── how to play, for the whole room at once ─────
export function tvHowtoScreen(app) {
  const s = app.s;
  const g = app.gameDef();
  const t = TEACH[g.id] || { verb: g.title, phone: '', win: '' };
  const bar = tvBar(app);
  const clock = h('span', { class: 'tvm-clock display' });
  const ready = h('div', { class: 'tvm-ready' });
  const el = h(
    'section',
    { class: 'tvm-howto' },
    bar.el,
    h(
      'div',
      { class: 'tvm-card sheet', 'data-occlude': '' },
      h('div', { class: 'ht-head' }, h('p', { class: 'ht-name', text: g.finale ? 'The finale' : `Game ${s.match.round + 1} of ${s.match.order.filter((id) => !GAMES[id]?.finale).length} · ${g.title}` }), clock),
      h('h1', { class: 'ht-verb tvm-verb display extrude', text: app.sub(t.verb) }),
      h('p', { class: 'tvm-sub', text: app.sub(t.phone) }),
      h('p', { class: 'ht-win tvm-win' }, icon('crown', 'ht-trophy'), app.sub(t.win)),
      h('p', { class: 'eyebrow', text: 'Read it, then tap READY on your phone' }),
      ready,
    ),
  );
  return {
    el,
    update() {
      bar.update();
      setText(clock, clockText(app));
      tickWhileMounted(clock, () => setText(clock, clockText(app)));
      const m = app.s.match;
      const roster = app.s.players.filter((p) => m.roster.includes(p.id));
      ready.replaceChildren(...roster.map((p) => h('div', { class: 'tvm-face small' + (p.ready ? ' ready' : '') }, face(app, p.id, 52), h('span', { text: p.ready ? 'READY' : p.name }))));
    },
  };
}

// ───── the in-between phases: tension, never a secret ─────
export function tvWaitScreen(app) {
  const bar = tvBar(app);
  const eyebrow = h('p', { class: 'eyebrow' });
  const big = h('h1', { class: 'display tvm-big' });
  const small = h('p', { class: 'tvm-sub' });
  const extra = h('div', { class: 'tvm-extra' });
  const clock = h('span', { class: 'tvm-clock display' });
  const el = h('section', { class: 'tvm-wait' }, bar.el, h('div', { class: 'tvm-card sheet', 'data-occlude': '' }, h('div', { class: 'ht-head' }, eyebrow, clock), big, small, extra));
  return {
    el,
    update() {
      bar.update();
      const s = app.s;
      const ph = s.phase.name;
      const star = app.starName.toUpperCase();
      const g = app.gameDef();
      setText(clock, clockText(app));
      tickWhileMounted(clock, () => setText(clock, clockText(app)));
      if (ph === 'pairing') {
        setText(eyebrow, g?.title || '');
        setText(big, 'PICK A PARTNER!');
        extra.dataset.k = '';
        setText(small, 'Tap someone on your phone. Pick each other and you’re a team.');
        const groups = s.pairing?.groups || [];
        const paired = new Set(groups.flat());
        const single = (s.match?.roster || []).filter((id) => !paired.has(id));
        extra.replaceChildren(
          ...groups.map((grp) => h('div', { class: 'tvm-pair' }, ...grp.map((id) => face(app, id, 56)), h('span', { text: grp.map((id) => app.name(id)).join(' + ') }))),
          ...(single.length && groups.length ? [h('div', { class: 'tvm-single' }, h('p', { class: 'eyebrow', text: 'Still single' }), h('div', { class: 'tvm-single-row' }, ...single.map((id) => h('div', { class: 'tvm-face small suspect' }, face(app, id, 52, 'sad'), h('span', { text: app.name(id) })))))] : []),
        );
      } else if (ph === 'producer' || ph === 'offer') {
        setText(eyebrow, ph === 'producer' ? 'Secret deal' : 'Shhh');
        // a different line every round, so the break never feels like a rerun
        const n = s.match?.round ?? 0;
        const lines = ph === 'producer'
          ? [[`WHO IS ${star} BRIBING?`, `${app.starName} is picking someone right now. Watch their face.`], [`${star} IS SHOPPING FOR A TRAITOR.`, 'Somebody in this room is about to get paid. Watch the eyes.'], ['THE BRIBE BOOTH IS OPEN.', `${app.starName} is choosing who to pay off. Nobody look guilty.`], [`${star} HAS MONEY AND NO MORALS.`, 'He’s picking a target right now. Act natural. Everyone.']]
          : [['SOMEBODY JUST GOT PAID TO MESS UP.', 'Every phone says “private offer”. Only one is real.'], ['ONE OF YOU IS LYING RIGHT NOW.', 'Every phone shows an offer. Only one has money in it.'], ['CHECK YOUR NEIGHBOR’S FACE.', 'One offer is real. The rest are decoys. Who’s sweating?'], ['SOMEBODY’S POCKETS JUST GOT HEAVIER.', 'All the phones look the same. One of them is a deal.']];
        const [bigLine, smallLine] = lines[n % lines.length];
        setText(big, bigLine);
        setText(small, smallLine);
        if (extra.dataset.k !== ph) {
          extra.dataset.k = ph;
          const roster = (s.match?.roster || []).filter((id) => id !== s.starId);
          extra.replaceChildren(...roster.map((id, i) => h('div', { class: 'tvm-face suspect', style: { animationDelay: `${(i % 5) * 0.12}s` } }, face(app, id, 64, 'guilty'), h('span', { text: app.name(id) }))));
        }
      } else if (ph === 'booth') {
        setText(eyebrow, 'Next up');
        setText(big, `${star} IS PLOTTING.`);
        setText(small, s.nextGame ? `Next game: ${GAMES[s.nextGame]?.title || ''}` : '');
        extra.dataset.k = '';
        extra.replaceChildren();
      } else if (ph === 'equip') {
        setText(eyebrow, g?.title || '');
        setText(big, 'ARM YOURSELVES.');
        setText(small, 'Pick your weapon on your phone.');
        extra.dataset.k = '';
        extra.replaceChildren();
      } else {
        setText(eyebrow, '');
        setText(big, '');
        setText(small, '');
        extra.dataset.k = '';
        extra.replaceChildren();
      }
    },
  };
}

// ───── countdown + play: eyes on your phones ─────
export function tvPlayScreen(app) {
  if (app.s?.match?.game === 'trust') return tvTrustScreen(app);
  const bar = tvBar(app);
  const g = app.gameDef();
  const t = TEACH[g?.id] || {};
  const big = h('h1', { class: 'display tvm-big tvm-play-big' });
  const verb = h('p', { class: 'tvm-sub' });
  const clock = h('div', { class: 'tvm-bigclock display' });
  // who's with whom, read out on the big screen while phones count down
  const teams = h('div', { class: 'tvm-teams' });
  const groups = (app.s.match?.groups || []).filter((grp) => grp.length);
  if (g?.pairing && groups.length) {
    const rival = !!g.reveal;
    teams.append(
      h('p', { class: 'eyebrow', text: rival ? 'Tonight’s grudge matches' : 'The teams' }),
      h('div', { class: 'tvm-teams-row' }, ...groups.map((grp) => h('div', { class: 'tvm-team' + (grp.includes(app.s.starId) ? ' star' : '') }, h('div', { class: 'tvm-team-faces' }, ...grp.map((id) => face(app, id, 52))), h('span', { text: grp.length === 1 ? `${app.name(grp[0])} (solo)` : grp.map((id) => app.name(id)).join(rival ? ' vs ' : ' + ') })))),
    );
  }
  const card = h('div', { class: 'tvm-play-card', 'data-occlude': '' }, big, verb, teams, clock);
  // the live board: who's ahead right now, streamed by the game (see liveBoard)
  const lvTitle = h('p', { class: 'eyebrow' });
  const lvClock = h('span', { class: 'tvm-clock display' });
  const lvCall = h('h2', { class: 'tvl-call display' });
  const lvRows = h('ol', { class: 'tvl-rows' });
  const live = h('div', { class: 'tvm-card sheet tvl', 'data-occlude': '', hidden: true }, h('div', { class: 'ht-head' }, h('div', {}, h('p', { class: 'eyebrow tvl-verb', text: app.sub(t.verb || g?.title || '') }), lvTitle), lvClock), lvCall, lvRows);
  const el = h('section', { class: 'tvm-play' }, bar.el, card, live);
  app.stage.all('idle');
  const rowEls = new Map();
  let lastCall = '';
  return {
    el,
    update() {
      bar.update();
      const ph = app.s.phase.name;
      setText(big, ph === 'countdown' ? 'EYES ON YOUR PHONES!' : app.sub(t.verb || g?.title || ''));
      setText(verb, ph === 'countdown' ? app.sub(t.verb || '') : app.sub(t.win || ''));
      setText(clock, ph === 'play' ? clockText(app) : '');
      setText(lvClock, ph === 'play' ? clockText(app) : '');
      tickWhileMounted(lvClock, () => {
        const play = app.s?.phase?.name === 'play';
        setText(clock, play ? clockText(app) : '');
        setText(lvClock, play ? clockText(app) : '');
      });
      teams.hidden = ph !== 'countdown' || !teams.childNodes.length;
    },
    onLive(d) {
      if (!d?.rows) return;
      if (live.hidden) {
        live.hidden = false;
        card.hidden = true;
        // the board now covers the right side: reframe the cast into the open space
        requestAnimationFrame(() => app.measureInsets?.());
      }
      setText(lvTitle, d.title || app.sub(t.win || ''));
      const who = (d.callout?.ids || []).map((id) => app.name(id).toUpperCase()).join(' + ');
      const call = d.callout?.text ? (who ? `${who} ${d.callout.text}` : d.callout.text) : '';
      // the first moments of a game: everyone level, so no ranks and no leader yet
      const rows0 = d.rows.slice(0, 8);
      // the star's health bar in the arena is pinned, not ranked against damage
      const isPin = (r) => r.ids.length === 1 && r.ids[0] === app.s.starId && / HP$/.test(r.text || '');
      const ranked = rows0.filter((r) => !isPin(r));
      const level = ranked.length > 1 && ranked.every((r) => r.text === ranked[0].text && (r.pct ?? 0) === (ranked[0].pct ?? 0));
      // no news from the game: never leave a hole where the shout goes
      this.t0 ??= performance.now();
      const secs = (performance.now() - this.t0) / 1000;
      const beat = Math.floor(secs / 6);
      const filler = !call ? (level && secs < 5 ? 'AND THEY’RE OFF!' : level ? ['DEAD EVEN!', 'NOBODY’S BLINKING.', 'TOO CLOSE TO CALL!'][beat % 3] : ['NECK AND NECK!', 'ANYBODY’S GAME!', 'IT’S TIGHT!'][beat % 3]) : '';
      if (!call && lvCall.dataset.fill !== filler) {
        lvCall.dataset.fill = filler;
        if (!lastCall) (lvCall.textContent = filler), lvCall.classList.add('soft');
      }
      if (call !== lastCall) {
        lastCall = call;
        // the dolls act out the callout: bad news slumps, good news celebrates
        const ids = d.callout?.ids || [];
        const txt = d.callout?.text || '';
        const bad = /SPLAT|HOLE|FLATTEN|CAUGHT|STUCK|LATE|LOST|STALL|BUZZER/.test(txt);
        if (ids.length) {
          for (const id of ids) {
            app.stage.act(id, bad ? 'defeat' : 'victory');
            app.stage.express(id, bad ? 'sad' : 'joy', 2.2);
          }
          clearTimeout(this.actT);
          this.actT = setTimeout(() => ids.forEach((id) => app.stage.act(id, 'idle')), 2400);
          if (bad) crowd.ooh?.();
        } else if (txt) crowd.ooh?.();
        lvCall.textContent = call || filler;
        lvCall.classList.toggle('soft', !call);
        lvCall.classList.remove('pop');
        void lvCall.offsetWidth;
        if (call) lvCall.classList.add('pop');
      }
      const rows = rows0;
      const keep = new Set();
      rows.forEach((r, i) => {
        const key = r.ids.join('+');
        keep.add(key);
        let el2 = rowEls.get(key);
        if (!el2) {
          const bar2 = h('span', { class: 'tvl-fill' });
          el2 = h('li', { class: 'tvl-row' + (r.ids.includes(app.s.starId) ? ' star' : '') }, h('span', { class: 'tvl-rank display' }), h('span', { class: 'tvl-faces' }, ...r.ids.map((id) => face(app, id, 44))), h('span', { class: 'tvl-name', text: r.ids.map((id) => app.name(id)).join(' + ') }), h('span', { class: 'tvl-bar' }, bar2), h('span', { class: 'tvl-val display' }), h('span', { class: 'tvl-tag' }));
          el2.fill = bar2;
          rowEls.set(key, el2);
        }
        // equal numbers share a rank: four people on 39 m are all 1st
        const k = ranked.indexOf(r);
        const pin = k < 0;
        const shared = k > 0 && r.text === ranked[k - 1].text;
        const rank = pin ? 0 : shared ? rowEls.get(ranked[k - 1].ids.join('+')).rank : k + 1;
        el2.rank = rank;
        el2.classList.toggle('pin', pin);
        el2.querySelector('.tvl-rank').textContent = pin ? '♥' : level ? '–' : String(rank);
        el2.querySelector('.tvl-val').textContent = r.text || '';
        el2.querySelector('.tvl-tag').textContent = r.tag || '';
        el2.fill.style.transform = `scaleX(${Math.max(0.02, Math.min(1, r.pct ?? 0)).toFixed(3)})`;
        el2.classList.toggle('lead', k === 0 && !level && !(ranked[1] && ranked[1].text === r.text));
      });
      for (const [k, e2] of rowEls) if (!keep.has(k)) (e2.remove(), rowEls.delete(k));
      lvRows.replaceChildren(...rows.map((r) => rowEls.get(r.ids.join('+'))));
    },
  };
}

// ───── the finale on the TV: the pick, the locks, and the big reveal ─────
// Everything here comes from public events (tr_pick, tr_lock, tr_reveal);
// nobody's choice shows before the reveal.
function tvTrustScreen(app) {
  const bar = tvBar(app);
  const STAR = () => app.starName.toUpperCase();
  const starId = app.s.starId;
  const big = h('h1', { class: 'display tvm-big tvt-big' });
  const sub = h('p', { class: 'tvm-sub' });
  const clock = h('span', { class: 'tvm-clock display tvt-clock' });
  const duel = h('div', { class: 'tvt-duel' });
  const banner = h('div', { class: 'tvt-banner display' });
  const jury = h('p', { class: 'tvt-jury' });
  const el = h('section', { class: 'tvm-play' }, bar.el, h('div', { class: 'tvm-play-card tvt-card', 'data-occlude': '' }, clock, big, sub, duel, banner, jury));
  app.stage.all('idle');
  let partner = null;
  let revealing = false;
  const timers = [];
  const later = (fn, ms) => timers.push(setTimeout(fn, ms));
  const side = (id, label) => {
    const chip = h('span', { class: 'tvt-chip', text: '?' });
    const lock = h('span', { class: 'tvt-lock', text: '' });
    const n = h('div', { class: 'tvt-side' }, face(app, id, 120), h('span', { class: 'tvt-name display', text: app.name(id).toUpperCase() }), h('span', { class: 'tvt-role', text: label }), chip, lock);
    n.chip = chip;
    n.lock = lock;
    return n;
  };
  let starSide = null;
  let partSide = null;
  const paintPick = () => {
    setText(big, `WHO WILL ${STAR()} TRUST?`);
    setText(sub, `${app.starName} picks ONE friend. Everybody else: yell “PICK ME!”`);
    duel.replaceChildren(...(app.s.match?.roster || []).filter((id) => id !== starId).map((id) => h('div', { class: 'tvm-face small suspect' }, face(app, id, 64), h('span', { text: app.name(id) }))));
  };
  const paintPicked = () => {
    starSide = side(starId, 'TRUST or PROTECT?');
    partSide = side(partner, 'HELP or STEAL?');
    duel.replaceChildren(starSide, h('span', { class: 'vs-badge display', text: 'VS' }), partSide);
    setText(big, `${STAR()} PICKED ${app.name(partner).toUpperCase()}!`);
    setText(sub, 'They both choose in secret. Everyone else: guess on your phone. Right = +100.');
  };
  paintPick();
  const onReveal = (o) => {
    if (revealing || !o?.partner) return;
    revealing = true;
    partner = o.partner;
    if (!partSide) paintPicked();
    const P = app.name(o.partner).toUpperCase();
    banner.textContent = '';
    jury.textContent = '';
    setText(big, 'THE MOMENT OF TRUTH…');
    setText(sub, '');
    crowd.drumroll();
    music.duck?.(true);
    later(() => setText(big, `${STAR()}…`), 1600);
    later(() => {
      const trusted = o.star === 'trust';
      starSide.chip.textContent = trusted ? 'TRUSTED' : 'PROTECTED';
      starSide.chip.className = 'tvt-chip flip ' + (trusted ? 'gold' : 'blue');
      crowd.ooh();
      app.stage.express(starId, trusted ? 'happy' : 'smug', 3);
    }, 3000);
    later(() => {
      setText(big, `AND ${P}…`);
      crowd.drumroll();
    }, 4600);
    later(() => {
      const stole = o.choice === 'steal';
      partSide.chip.textContent = stole ? 'STOLE' : 'HELPED';
      partSide.chip.className = 'tvt-chip flip ' + (stole ? 'coral' : 'lime');
      const k = o.key;
      const lines = { split: 'THEY SPLIT IT!', stolen: `${P} TOOK ${fmt(o.pay?.partner || o.stake || 0)}!`, safe: 'SAFE… AND BORING.', caught: 'CAUGHT RED-HANDED!' };
      setText(big, lines[k] || '');
      banner.textContent = '';
      ({
        stolen: () => (sfx.glitch(), crowd.boo(), setTimeout(() => crowd.ooh(), 500)),
        caught: () => (sfx.bonk(), crowd.laugh(), crowd.applause()),
        split: () => (crowd.cheer(), crowd.applause(true)),
        safe: () => (crowd.aww(), setTimeout(() => crowd.laugh(), 500)),
      })[k]?.();
      const faces = { stolen: ['hurt', 'smug'], caught: ['smug', 'guilty'], split: ['joy', 'joy'], safe: ['happy', 'happy'] }[k] || ['happy', 'happy'];
      app.stage.express(starId, faces[0], 4);
      app.stage.express(o.partner, faces[1], 4);
      const pay = (n) => (n > 0 ? `+${fmt(n)}` : n < 0 ? `−${fmt(-n)}` : '0');
      setText(sub, `${app.starName} ${pay(o.pay?.star || 0)} · ${app.name(o.partner)} ${pay(o.pay?.partner || 0)}`);
      music.duck?.(false);
    }, 6400);
    later(() => {
      const right = o.right || [];
      const guessed = (o.jury?.help?.length || 0) + (o.jury?.steal?.length || 0);
      if (!guessed) return;
      jury.textContent = right.length ? `${right.length} OF ${guessed} CALLED IT: ${right.map((id) => app.name(id)).join(', ')} (+100)` : `NOBODY CALLED IT. ${guessed} WRONG GUESS${guessed === 1 ? '' : 'ES'}.`;
      if (right.length) sfx.good?.(1);
    }, 8400);
  };
  return {
    el,
    update() {
      bar.update();
      setText(clock, revealing ? '' : clockText(app));
      tickWhileMounted(clock, () => setText(clock, revealing ? '' : clockText(app)));
    },
    onGameEvent(m) {
      if (m.e === 'tr_pick' && m.partner && !revealing) {
        partner = m.partner;
        paintPicked();
        crowd.ooh();
        app.stage.express(m.partner, 'surprised', 2.5);
      } else if (m.e === 'tr_lock' && !revealing) {
        const s = m.who === starId ? starSide : m.who === partner ? partSide : null;
        if (s) {
          s.lock.textContent = 'LOCKED IN';
          sfx.click?.();
        }
      } else if (m.e === 'tr_reveal') onReveal(m);
    },
    unmount() {
      timers.forEach(clearTimeout);
      music.duck?.(false);
    },
  };
}
