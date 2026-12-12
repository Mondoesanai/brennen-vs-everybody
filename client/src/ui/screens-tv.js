// TV mode: a shared screen (laptop on the TV) that watches the room without a
// seat, like a Jackbox main screen. Everyone plays on their phones; the TV
// shows the room code, teaches each game to the whole room at once, plays the
// music and the crowd, and runs the results drama. It never sees a secret.
import { h, btn, setText } from './dom.js';
import { icon } from './icons.js';
import { send } from '../net.js';
import { unlockAudio, audioReady, music } from '../audio.js';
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
        setText(round, g?.finale ? 'The final twist' : `Game ${m.round + 1} of ${m.order.length} · ${g?.short || ''}`);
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
      h('div', { class: 'ht-head' }, h('p', { class: 'ht-name', text: g.finale ? 'The final twist' : `Game ${s.match.round + 1} · ${g.title}` }), clock),
      h('h1', { class: 'ht-verb tvm-verb display extrude', text: app.sub(t.verb) }),
      h('p', { class: 'tvm-sub', text: app.sub(t.phone) }),
      h('p', { class: 'ht-win tvm-win' }, icon('crown', 'ht-trophy'), app.sub(t.win)),
      h('p', { class: 'eyebrow', text: 'Try it on your phone, then tap READY' }),
      ready,
    ),
  );
  return {
    el,
    update() {
      bar.update();
      setText(clock, clockText(app));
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
        setText(big, ph === 'producer' ? `WHO IS ${star} BRIBING?` : 'SOMEBODY JUST GOT PAID TO MESS UP.');
        setText(small, ph === 'producer' ? 'He’s picking someone right now. Watch their face.' : 'Everybody’s phone says “private offer”. Only one is real.');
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
  const bar = tvBar(app);
  const g = app.gameDef();
  const t = TEACH[g?.id] || {};
  const big = h('h1', { class: 'display tvm-big tvm-play-big' });
  const verb = h('p', { class: 'tvm-sub' });
  const clock = h('div', { class: 'tvm-bigclock display' });
  const el = h('section', { class: 'tvm-play' }, bar.el, h('div', { class: 'tvm-play-card', 'data-occlude': '' }, big, verb, clock));
  app.stage.all('idle');
  return {
    el,
    update() {
      bar.update();
      const ph = app.s.phase.name;
      setText(big, ph === 'countdown' ? 'EYES ON YOUR PHONES!' : app.sub(t.verb || g?.title || ''));
      setText(verb, ph === 'countdown' ? app.sub(t.verb || '') : app.sub(t.win || ''));
      setText(clock, ph === 'play' ? clockText(app) : '');
    },
  };
}
