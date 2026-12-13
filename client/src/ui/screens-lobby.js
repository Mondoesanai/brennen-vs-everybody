// Lobby: the stage fills the screen, the room panel holds invite, roster and
// host controls. On PC the panel docks to the right.
import { h, btn, setText, toast } from './dom.js';
import { icon } from './icons.js';
import { send } from '../net.js';
import { setPortrait } from '../render/portraits.js';
import { sfx, isMuted, setMuted, isSpeaker, setSpeaker, soundCredits } from '../audio.js';
import { muteButton } from './screens-entry.js';
import { GAMES, FIRST_MATCH_ORDER } from '../../../shared/games.js';

/** The games the next match will play, as short names (null = a surprise mix). */
function plannedLineup(s) {
  const picks = s.settings?.lineup;
  if (picks?.length) return [...picks, 'arena'];
  if (!s.matchCount) return FIRST_MATCH_ORDER.slice();
  return null;
}

function lineupStrip(app) {
  const s = app.s;
  const plan = plannedLineup(s);
  const chips = plan ? plan.map((g) => h('span', { class: 'lu-chip' + (g === 'arena' ? ' arena' : ''), text: g === 'arena' ? 'Arena · boss fight' : GAMES[g]?.short || g })) : [h('span', { class: 'lu-chip mix', text: '4 surprise games + Arena' })];
  if (s.settings?.trust !== false) chips.push(h('span', { class: 'lu-chip twist', text: '+ Trust finale' }));
  return h(
    'div',
    { class: 'lineup' },
    h('div', { class: 'lu-head' }, h('span', { class: 'eyebrow', text: "Tonight's games" }), app.isHost ? h('button', { class: 'linkbtn tiny', type: 'button', text: 'Choose games', onclick: () => lineupSheet(app) }) : null),
    h('div', { class: 'lu-chips' }, ...chips),
  );
}

/** Host picks 1-4 games from the library; the arena always closes the show. */
export function lineupSheet(app) {
  const s = app.s;
  const lib = s.library || [];
  let sel = (s.settings?.lineup || []).slice();
  const close = () => wrap.remove();
  const grid = h('div', { class: 'lu-grid' });
  const save = btn('USE THESE GAMES', { variant: 'lime', block: true, onClick: () => { send({ t: 'host', a: 'lineup', games: sel }); sfx.click(); close(); } });
  const paintGrid = () => {
    grid.replaceChildren(
      ...lib.map((g) => {
        const i = sel.indexOf(g);
        const on = i >= 0;
        const b = h('button', { class: 'lu-tile' + (on ? ' on' : ''), type: 'button', 'aria-pressed': String(on) }, h('span', { class: 'lu-n display', text: on ? String(i + 1) : '' }), h('span', { class: 'lu-t display', text: GAMES[g]?.title || g }), h('span', { class: 'lu-d', text: GAMES[g]?.howto?.goal || '' }));
        b.addEventListener('click', () => {
          if (on) sel.splice(i, 1);
          else if (sel.length < 4) sel.push(g);
          else toast('Four games at most. The arena is always fifth.');
          sfx.click();
          paintGrid();
        });
        return b;
      }),
      h('div', { class: 'lu-tile arena', 'aria-hidden': 'true' }, h('span', { class: 'lu-n display', text: sel.length ? String(sel.length + 1) : '★' }), h('span', { class: 'lu-t display', text: GAMES.arena.title }), h('span', { class: 'lu-d', text: 'Always the finale.' })),
    );
    save.disabled = !sel.length;
  };
  paintGrid();
  const panel = h(
    'div',
    { class: 'lineup-sheet sheet', role: 'dialog', 'aria-label': 'Choose games' },
    h('div', { class: 'sheet-head' }, h('h2', { class: 'h-m', text: 'Choose games' }), h('button', { class: 'iconbtn', 'aria-label': 'Close', onclick: close }, icon('x'))),
    h('p', { class: 'muted small', text: 'Tap up to four, in the order you want them. The arena always closes the show.' }),
    grid,
    save,
    btn('AUTO (LET THE SHOW DECIDE)', { variant: 'ink', small: true, block: true, onClick: () => { send({ t: 'host', a: 'lineup', games: [] }); close(); } }),
  );
  function creditsBlock() {
    const list = h('ul', { class: 'credits-list' });
    const d = h('details', { class: 'credits' }, h('summary', { text: 'Music & sound credits' }), list);
    d.addEventListener('toggle', async () => {
      if (!d.open || list.childElementCount) return;
      const credits = await soundCredits();
      // one line per creator + licence; titles listed under it
      const groups = new Map();
      for (const c of credits) {
        const k = `${c.creator || 'Unknown'}|${c.license || ''}`;
        if (!groups.has(k)) groups.set(k, { creator: c.creator || 'Unknown', license: c.license || '', url: c.source_url, titles: [] });
        if (c.title) groups.get(k).titles.push(c.title);
      }
      if (!groups.size) list.append(h('li', { text: 'Built-in sounds.' }));
      for (const g of groups.values()) list.append(h('li', {}, h('b', { text: g.creator }), ` · ${g.license}`, g.titles.length ? h('span', { class: 'credits-titles', text: g.titles.slice(0, 12).join(', ') + (g.titles.length > 12 ? '…' : '') }) : null));
    });
    return d;
  }
  const wrap = h('div', { class: 'modal-wrap', onclick: (e) => { if (e.target === wrap) close(); } }, panel);
  wrap.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') close();
  });
  document.getElementById('overlay').appendChild(wrap);
  panel.querySelector('.iconbtn').focus();
}

export function inviteUrl(app) {
  const code = app.s?.code || app.route.code;
  const local = /^(localhost|127\.|\[::1\])/.test(location.hostname);
  const origin = local && app.lanOrigin ? app.lanOrigin : location.origin;
  return `${origin}/r/${code}`;
}

export function settingsSheet(app) {
  const close = () => wrap.remove();
  const row = (label, desc, on, onChange) => {
    const sw = h('button', { class: 'switch' + (on ? ' on' : ''), role: 'switch', 'aria-checked': String(on), 'aria-label': label });
    sw.addEventListener('click', () => {
      const v = !sw.classList.contains('on');
      sw.classList.toggle('on', v);
      sw.setAttribute('aria-checked', String(v));
      onChange(v);
      sfx.click();
    });
    return h('div', { class: 'set-row' }, h('div', {}, h('div', { class: 'set-label', text: label }), desc ? h('div', { class: 'set-desc', text: desc }) : null), sw);
  };
  const s = app.s;
  const rows = [
    row('Sound', 'Taps and buzzers on this device.', !isMuted(), (v) => setMuted(!v)),
    row('Music + crowd here', 'Turn on for the device everyone can hear. Host screen by default.', isSpeaker(), (v) => setSpeaker(v)),
    row('Reduced motion', 'Calmer feedback, no camera shake.', app.reduced, (v) => app.setReduced(v)),
  ];
  if (app.isHost && s) {
    rows.push(row('Extended timers', 'More time to read and decide.', s.settings.extended, (v) => send({ t: 'host', a: 'extended', on: v })));
    rows.push(row('Narrator voice', 'Spoken lines from THIS device only.', s.settings.narration, (v) => send({ t: 'host', a: 'narration', on: v })));
    if (s.phase.name === 'lobby' || s.phase.name === 'final') rows.push(row('Trust Account finale', `After the arena, ${app.starName} trusts one person with a quarter of their points.`, s.settings.trust !== false, (v) => send({ t: 'host', a: 'trust', on: v })));
  }
  const panel = h(
    'div',
    { class: 'settings sheet', role: 'dialog', 'aria-label': 'Settings' },
    h('div', { class: 'sheet-head' }, h('h2', { class: 'h-m', text: 'Settings' }), h('button', { class: 'iconbtn', 'aria-label': 'Close', onclick: close }, icon('x'))),
    ...rows,
    s && s.phase.name !== 'lobby' && app.isHost ? btn('END MATCH, BACK TO LOBBY', { variant: 'ink', small: true, block: true, onClick: () => { if (confirm('End this match for everyone?')) { send({ t: 'host', a: 'lobby' }); close(); } } }) : null,
    s ? btn('LEAVE ROOM', { variant: 'ink', small: true, block: true, onClick: () => { send({ t: 'leave' }); close(); } }) : null,
    creditsBlock(),
  );
  const wrap = h('div', { class: 'modal-wrap', onclick: (e) => { if (e.target === wrap) close(); } }, panel);
  wrap.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') close();
  });
  document.getElementById('overlay').appendChild(wrap);
  panel.querySelector('button')?.focus();
}

export function gearButton(app) {
  return h('button', { class: 'iconbtn', 'aria-label': 'Settings', onclick: () => settingsSheet(app) }, icon('gear'));
}

export function lobbyScreen(app) {
  const el = h('section', { class: 'lobby' });
  const roomChip = h('button', { class: 'chip room-chip big', 'aria-label': 'Share room' });
  roomChip.addEventListener('click', () => shareSheet(app));
  const top = h('header', { class: 'topbar' }, roomChip, h('div', { class: 'topbar-r' }, gearButton(app), muteButton()));
  const panel = h('aside', { class: 'lobby-panel sheet', 'data-occlude': '' });
  el.append(top, panel);

  // invite block
  const qr = h('img', { class: 'qr', alt: 'Room QR code', width: '112', height: '112' });
  const linkTxt = h('span', { class: 'invite-link' });
  const copyBtn = btn('COPY LINK', {
    variant: 'cream',
    small: true,
    icon: icon('copy'),
    onClick: async () => {
      try {
        await navigator.clipboard.writeText(inviteUrl(app));
        toast('Invite link copied');
      } catch {
        shareSheet(app);
      }
    },
  });
  const invite = h('div', { class: 'invite' }, h('button', { class: 'qr-btn', 'aria-label': 'Show big QR code', onclick: () => shareSheet(app) }, qr), h('div', { class: 'invite-txt' }, h('p', { class: 'eyebrow', text: 'Invite friends' }), linkTxt, copyBtn));

  const status = h('div', { class: 'lobby-status' });
  const list = h('ul', { class: 'roster' });
  const you = h('div', { class: 'you-row' });
  const cta = h('div', { class: 'lobby-cta' });
  const lineup = h('div', { class: 'lobby-cta' });
  const listToggle = h('button', { class: 'list-toggle', 'aria-expanded': 'false' });
  listToggle.addEventListener('click', () => {
    const open = !panel.classList.contains('list-open');
    panel.classList.toggle('list-open', open);
    listToggle.setAttribute('aria-expanded', String(open));
    requestAnimationFrame(() => app.measureInsets());
  });
  // what to do next sits on top: START (host) or "you're in" (everyone else)
  panel.append(status, cta, invite, listToggle, list, you, lineup);

  let lastSig = '';
  function paint() {
    const s = app.s;
    if (!s) return;
    setText(roomChip, `ROOM ${s.code}`);
    const url = inviteUrl(app);
    setText(linkTxt, url.replace(/^https?:\/\//, ''));
    const qsrc = `/qr.svg?u=${encodeURIComponent(url)}`;
    if (qr.getAttribute('src') !== qsrc) qr.src = qsrc;
    const sig = JSON.stringify([s.players, s.hostId, s.starId, s.canStart, s.settings, s.matchCount, app.device]);
    if (sig === lastSig) return;
    lastSig = sig;
    const star = s.players.find((p) => p.isStar);
    const isGift = s.kind === 'gift';
    listToggle.textContent = `Players (${s.players.length})${app.isHost ? ' · manage' : ''}`;
    status.replaceChildren(
      h('span', { class: 'chip', text: `${s.players.length} of ${s.maxPlayers}` }),
      star
        ? h('span', { class: 'chip gold', text: isGift ? `${star.name.toUpperCase()} HAS ARRIVED` : `${star.name} is the star` })
        : h('span', { class: 'chip coral pulse', text: isGift ? `Waiting for ${s.starName}…` : 'No star yet' }),
    );
    list.replaceChildren(
      ...s.players.map((p) => {
        const img = h('img', { class: 'face', alt: '', width: '36', height: '36' });
        setPortrait(img, p.design);
        const tags = h('span', { class: 'r-tags' });
        if (p.isStar) tags.append(h('span', { class: 'mini gold', text: isGift ? 'Featured' : 'Star' }));
        if (p.isHost) tags.append(h('span', { class: 'mini', text: 'Host' }));
        if (p.id === s.you) tags.append(h('span', { class: 'mini lime', text: 'You' }));
        if (!p.connected) tags.append(h('span', { class: 'mini off', text: 'Reconnecting' }));
        tags.append(h('span', { class: 'dev', html: '', title: p.device }, icon(p.device === 'pc' ? 'pc' : 'phone')));
        const actions = h('span', { class: 'r-actions' });
        if (app.isHost && p.id !== s.you) {
          if (p.isStar && isGift) actions.append(h('button', { class: 'linkbtn tiny', text: 'Release seat', onclick: () => { if (confirm(`Release the ${s.starName} seat? They'll pick a nickname instead.`)) send({ t: 'host', a: 'releaseStar' }); } }));
          if (!isGift && !p.isStar) actions.append(h('button', { class: 'linkbtn tiny', text: 'Make star', onclick: () => send({ t: 'host', a: 'makeStar', target: p.id }) }));
          actions.append(h('button', { class: 'linkbtn tiny', text: 'Remove', onclick: () => { if (confirm(`Remove ${p.name}?`)) send({ t: 'host', a: 'kick', target: p.id }); } }));
        } else if (app.isHost && p.id === s.you && p.isStar && isGift) {
          actions.append(h('button', { class: 'linkbtn tiny', text: 'Not me', onclick: () => send({ t: 'host', a: 'releaseStar' }) }));
        }
        return h('li', { class: 'r-row' + (p.isStar ? ' is-star' : '') }, img, h('span', { class: 'r-name', text: p.name }), tags, actions);
      }),
    );
    const me = app.me;
    you.replaceChildren();
    if (me && !me.isStar) {
      you.append(btn('CHANGE MY LOOK', { variant: 'ink', small: true, onClick: () => { send({ t: 'shuffleLook' }); sfx.pop(); } }));
    } else if (me && me.isStar && !isGift) {
      you.append(h('p', { class: 'muted small', text: 'You are the star. Everybody is trying to beat you.' }));
    }
    lineup.replaceChildren(lineupStrip(app));
    cta.replaceChildren();
    if (app.isHost) {
      const ok = s.canStart?.ok;
      cta.append(
        btn('START THE SHOW', { variant: 'lime', big: true, block: true, icon: icon('play'), disabled: !ok, onClick: () => { send({ t: 'host', a: 'start' }); sfx.go(); } }),
        h('p', { class: 'cta-note', text: ok ? `${s.players.length} contestants. About ${Math.round(2 + 2.1 * (plannedLineup(s)?.length || 5))} minutes.` : s.canStart?.message || '' }),
        isSpeaker() && !isMuted() ? h('p', { class: 'cta-note speaker-note', text: 'Music + crowd play from this screen. Turn it up!' }) : null,
      );
      if (!isGift && !star) cta.append(h('p', { class: 'muted small', text: 'Tap "Make star" next to someone to choose the featured contestant.' }));
    } else {
      const host = s.players.find((p) => p.id === s.hostId);
      cta.append(h('p', { class: 'cta-wait' }, h('span', { class: 'dots' }), `You’re in! ${host?.name || 'The host'} starts the show.`));
    }
  }

  return { el, update: paint, mounted: paint };
}

export function shareSheet(app) {
  const url = inviteUrl(app);
  const close = () => wrap.remove();
  const panel = h(
    'div',
    { class: 'share sheet', role: 'dialog', 'aria-label': 'Invite' },
    h('div', { class: 'sheet-head' }, h('h2', { class: 'h-m', text: `Room ${app.s?.code || ''}` }), h('button', { class: 'iconbtn', 'aria-label': 'Close', onclick: close }, icon('x'))),
    h('img', { class: 'qr-big', alt: 'QR code to join', src: `/qr.svg?u=${encodeURIComponent(url)}` }),
    h('p', { class: 'share-url', text: url.replace(/^https?:\/\//, '') }),
    h('p', { class: 'muted small center', text: 'Scan with a phone camera, or type the code at the home screen.' }),
    btn('COPY LINK', { variant: 'lime', block: true, icon: icon('copy'), onClick: async () => { try { await navigator.clipboard.writeText(url); toast('Copied'); } catch { prompt('Copy this link', url); } } }),
    navigator.share ? btn('SHARE…', { variant: 'cream', block: true, onClick: () => navigator.share({ title: 'Brennan vs. Everybody', text: 'Join the game', url }).catch(() => {}) }) : null,
  );
  const wrap = h('div', { class: 'modal-wrap', onclick: (e) => { if (e.target === wrap) close(); } }, panel);
  wrap.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') close();
  });
  document.getElementById('overlay').appendChild(wrap);
  panel.querySelector('.iconbtn').focus();
}
