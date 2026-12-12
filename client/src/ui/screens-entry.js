// Entry screens: boot, home (host / enter code) and the room join screen with
// the two dominant buttons.
import { h, btn, setText, toast } from './dom.js';
import { icon } from './icons.js';
import { send, net } from '../net.js';
import { setPortrait } from '../render/portraits.js';
import { sfx, isMuted, setMuted } from '../audio.js';

export function logo(star = 'BRENNAN', size = 'l') {
  return h(
    'h1',
    { class: `logo logo-${size}`, 'aria-label': `${star} versus Everybody` },
    h('span', { class: 'logo-name extrude', text: star.toUpperCase() }),
    h('span', { class: 'logo-row' }, h('span', { class: 'logo-vs', text: 'vs.' }), h('span', { class: 'logo-every', text: 'EVERYBODY' })),
  );
}

export function muteButton() {
  const b = h('button', { class: 'iconbtn', 'aria-label': 'Sound' });
  const paint = () => {
    b.innerHTML = '';
    b.appendChild(icon(isMuted() ? 'mute' : 'sound'));
    b.setAttribute('aria-pressed', String(!isMuted()));
  };
  b.addEventListener('click', () => {
    setMuted(!isMuted());
    paint();
    sfx.click();
  });
  paint();
  return b;
}

export function bootScreen(app) {
  const msg = h('p', { class: 'muted boot-msg', text: 'Warming up the studio…' });
  const el = h('section', { class: 'boot' }, logo('BRENNAN', 'm'), h('div', { class: 'boot-spin' }, h('span', { class: 'spinner' }), msg));
  let t0 = performance.now();
  return {
    el,
    update() {
      if (net.status === 'reconnecting' || performance.now() - t0 > 4000) setText(msg, "Can't reach the game server yet. Retrying…");
    },
  };
}

export function homeScreen(app) {
  app.stage.setDemo?.(true);
  const codeIn = h('input', { class: 'input code', maxlength: '4', placeholder: 'CODE', 'aria-label': 'Room code', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', inputmode: 'text', enterkeyhint: 'go' });
  const err = h('p', { class: 'err', role: 'status' });
  const goCode = () => {
    const c = codeIn.value.trim().toUpperCase().replace(/[^A-Z]/g, '');
    if (c.length < 4) {
      err.textContent = 'Room codes are 4 letters.';
      codeIn.focus();
      return;
    }
    app.go(`/r/${c}`);
    send({ t: 'peek', code: c });
    app.render();
  };
  codeIn.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') goCode();
  });
  codeIn.addEventListener('input', () => {
    codeIn.value = codeIn.value.toUpperCase().replace(/[^A-Z]/g, '');
    err.textContent = '';
  });
  let creating = false;
  const create = (kind) => {
    if (creating) return;
    creating = true;
    send({ t: 'create', kind });
    setTimeout(() => (creating = false), 2500);
  };
  const giftLink = h('button', { class: 'linkbtn', text: "Replay Brennan's message", onclick: () => app.showGiftReplay?.() });
  const el = h(
    'section',
    { class: 'home' },
    h('header', { class: 'topbar' }, h('span', { class: 'chip', text: 'A game show' }), muteButton()),
    h(
      'div',
      { class: 'home-card sheet', 'data-occlude': '' },
      h('div', { class: 'card-intro' }, h('p', { class: 'eyebrow', text: 'A party game show' }), h('p', { class: 'home-sub', text: 'Pick partners. Take secret deals. Beat Brennan.' })),
      btn('HOST A GAME', { variant: 'coral', big: true, block: true, icon: icon('crown'), onClick: () => create('gift') }),
      h('div', { class: 'or' }, h('span', { text: 'or join one' })),
      h('div', { class: 'code-row' }, codeIn, btn('JOIN', { variant: 'lime', onClick: goCode })),
      err,
      h('div', { class: 'home-links' }, h('button', { class: 'linkbtn', text: 'New group (anyone can be the star)', onclick: () => create('group') }), h('a', { class: 'linkbtn', href: '/tv', text: 'Put it on a TV (everyone plays on phones)' }), app.giftDone ? giftLink : null),
    ),
  );
  return {
    el,
    update() {
      if (app.giftDone && !giftLink.isConnected) el.querySelector('.home-links').appendChild(giftLink);
    },
    unmount() {
      app.stage.setDemo?.(false);
    },
  };
}

export function joinScreen(app) {
  app.stage.setDemo?.(true);
  const el = h('section', { class: 'join' });
  const top = h('header', { class: 'topbar' });
  const roomChip = h('span', { class: 'chip room-chip' });
  top.append(h('button', { class: 'iconbtn', 'aria-label': 'Back', html: '<svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7" stroke="currentColor" stroke-width="3" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>', onclick: () => { app.go('/'); app.preview = null; app.joinError = null; app.render(); } }), roomChip, muteButton());
  const hero = h('div', { class: 'join-hero' });
  const card = h('div', { class: 'join-card sheet', 'data-occlude': '' });
  el.append(top, hero, card);

  let step = 'choose'; // choose | name
  let seat = 'guest';
  const nameIn = h('input', { class: 'input', maxlength: '14', placeholder: 'Your real first name', 'aria-label': 'Your first name', autocomplete: 'nickname', autocapitalize: 'words', spellcheck: 'false', enterkeyhint: 'go' });
  nameIn.value = app.draftName;
  nameIn.addEventListener('input', () => {
    app.draftName = nameIn.value;
    localStorage.setItem('bve_name', nameIn.value);
    errEl.textContent = '';
  });
  const errEl = h('p', { class: 'err', role: 'status', 'aria-live': 'polite' });
  const codeIn = h('input', { class: 'input code', maxlength: '4', placeholder: 'CODE', 'aria-label': 'Room code', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false' });

  const submit = () => {
    if (app.joinPending) return;
    const n = nameIn.value.trim();
    if (!n && !(seat === 'star' && app.preview?.kind === 'gift')) {
      errEl.textContent = 'Type a nickname first.';
      nameIn.focus({ preventScroll: true });
      return;
    }
    app.joinPending = true;
    paint();
    send({ t: 'join', code: app.route.code, name: n, seat });
    setTimeout(() => {
      if (app.joinPending && !app.joined) {
        app.joinPending = false;
        paint();
      }
    }, 5000);
  };
  nameIn.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') submit();
    if (e.key === 'Escape') {
      step = 'choose';
      paint();
    }
  });

  let lastSig = '';
  function paint() {
    const pv = app.preview;
    const code = app.route.code;
    const err = app.joinError;
    setText(roomChip, code ? `ROOM ${code}` : 'ROOM');
    const sig = JSON.stringify([step, seat, pv, err, app.joinPending]);
    if (sig === lastSig) return;
    lastSig = sig;
    hero.replaceChildren();
    card.replaceChildren();
    const star = (pv?.starName || app.giftStarName || 'Brennan').toUpperCase();

    if (!pv) {
      // Missing / not yet loaded
      if (err?.code === 'missing') {
        card.append(
          h('p', { class: 'eyebrow', text: 'Room not found' }),
          h('p', { class: 'join-msg', text: err.message }),
          h('div', { class: 'code-row' }, codeIn, btn('TRY', { variant: 'lime', onClick: () => {
            const c = codeIn.value.trim().toUpperCase();
            if (c.length < 4) return;
            app.go(`/r/${c}`, true);
            app.joinError = null;
            send({ t: 'peek', code: c });
            paint();
          } })),
          h('p', { class: 'muted small', text: app.draftName ? `We kept your nickname: ${app.draftName}` : '' }),
        );
        codeIn.value = '';
      } else {
        card.append(h('div', { class: 'boot-spin' }, h('span', { class: 'spinner' }), h('span', { class: 'muted', text: `Finding room ${code}…` })));
      }
      return;
    }

    const isGift = pv.kind === 'gift';
    hero.append(h('p', { class: 'join-kind chip', text: isGift ? `${star}’S GIFT ROOM` : 'New group' }));
    // roster preview
    const roster = h('div', { class: 'roster-preview' });
    const faces = h('div', { class: 'faces' });
    pv.players.slice(0, 12).forEach((p) => {
      const img = h('img', { class: 'face' + (p.isStar ? ' is-star' : ''), alt: p.name, title: p.name, width: '44', height: '44' });
      setPortrait(img, p.design);
      faces.appendChild(img);
    });
    const count = h('span', { class: 'count', text: pv.players.length ? `${pv.players.length} here: ${pv.players.map((p) => p.name).join(', ')}` : 'Nobody here yet. You are first.' });
    roster.append(faces, count);
    const status = pv.phase !== 'lobby' ? h('p', { class: 'join-note', text: "This match already started. Join now and you're in for the next one." }) : null;

    if (step === 'choose') {
      const starBtn = pv.starTaken
        ? seatTaken(pv, isGift ? `${star} HAS ARRIVED` : 'THE STAR IS HERE')
        : btn(isGift ? `JOIN AS ${star}` : 'TAKE THE SPOTLIGHT', {
            variant: 'gold',
            big: true,
            block: true,
            icon: icon('crown'),
            disabled: pv.full || app.joinPending,
            onClick: () => {
              seat = 'star';
              if (isGift) submit();
              else {
                step = 'name';
                paint();
                nameIn.focus({ preventScroll: true });
              }
            },
          });
      const guestBtn = btn('JOIN AS EVERYONE ELSE', {
        variant: 'coral',
        big: true,
        block: true,
        icon: icon('users'),
        disabled: pv.full || app.joinPending,
        onClick: () => {
          seat = 'guest';
          step = 'name';
          paint();
          nameIn.focus({ preventScroll: true });
        },
      });
      card.append(roster, starBtn, guestBtn);
      if (!isGift) card.append(h('p', { class: 'muted small center', text: 'The star is the featured contestant. Everybody else tries to beat them.' }));
      if (pv.full) card.append(h('p', { class: 'err', text: `This room is full (${pv.maxPlayers} players).` }));
      if (status) card.append(status);
      if (err && err.code !== 'missing') card.append(h('p', { class: 'err', text: err.message }));
    } else {
      const label = seat === 'star' ? 'Your name, star' : "What's your nickname?";
      card.append(
        roster,
        h('div', { class: 'field' }, h('label', { text: label, for: 'nick' }), nameIn),
        errEl,
        btn(app.joinPending ? 'JOINING…' : seat === 'star' ? 'TAKE THE SPOTLIGHT' : "I'M IN", { variant: seat === 'star' ? 'gold' : 'lime', big: true, block: true, disabled: app.joinPending, onClick: submit }),
        h('button', { class: 'linkbtn', text: 'Back', onclick: () => { step = 'choose'; paint(); } }),
      );
      nameIn.id = 'nick';
      if (err && err.code !== 'missing') errEl.textContent = err.message;
      if (status) card.append(status);
    }
  }

  return {
    el,
    update: paint,
    mounted() {
      paint();
    },
    unmount() {
      app.stage.setDemo?.(false);
    },
  };
}

function seatTaken(pv, text) {
  const starP = pv.players.find((p) => p.isStar);
  const img = h('img', { class: 'face', alt: '', width: '48', height: '48' });
  if (starP) setPortrait(img, starP.design, 'smug');
  return h('div', { class: 'seat-taken', role: 'status' }, img, h('div', {}, h('div', { class: 'seat-t display', text }), h('div', { class: 'seat-s', text: starP && !starP.connected ? 'Reconnecting… their seat is saved.' : 'The featured seat is taken. Join as everyone else.' })), icon('check', 'seat-check'));
}
