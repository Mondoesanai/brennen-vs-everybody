// "Tap a face": wherever someone picks a person, the whole phone becomes a grid
// of big faces with names. One tap picks. Up to 16 fit a small phone: the grid
// picks 2, 3 or 4 columns and the faces size themselves to the space left.
import { h } from './dom.js';
import { setPortrait } from '../render/portraits.js';
import { sfx, haptic } from '../audio.js';

/**
 * @param app      the client app (names + portraits)
 * @param o.people [{ id, tag?, tone? ('good'|'bad'), off? (reason: shown greyed, not tappable), key? (PC hint) }]
 * @param o.onPick (id) => false to say "that didn't take, let them tap again"
 * @param o.eyebrow, o.title, o.sub   the three lines up top
 * @param o.corner an element for the top-right (timer, skip)
 * @param o.extra  an element between the title and the faces (the deal on offer)
 */
export function facePicker(app, o) {
  const people = o.people || [];
  const n = Math.max(1, people.length);
  const cols = n <= 4 ? 2 : n <= 9 ? 3 : 4;
  const rows = Math.ceil(n / cols);
  const grid = h('div', { class: 'fp-grid', style: { '--cols': String(cols), '--rows': String(rows), '--fmax': cols === 2 ? '128px' : cols === 3 ? '100px' : '84px' } });
  let busy = false;
  const el = h(
    'div',
    { class: 'facepick' + (o.tone ? ` ${o.tone}` : ''), role: 'dialog', 'aria-label': o.title },
    h('div', { class: 'fp-head' }, h('div', { class: 'fp-titles' }, o.eyebrow ? h('p', { class: 'fp-eyebrow', text: o.eyebrow }) : null, h('h2', { class: 'fp-title display', text: o.title }), o.sub ? h('p', { class: 'fp-sub', text: o.sub }) : null), o.corner ? h('div', { class: 'fp-corner' }, o.corner) : null),
    o.extra || null,
    grid,
  );
  for (const p of people) {
    const img = h('img', { class: 'fp-face', alt: '', width: '96', height: '96', draggable: 'false' });
    const P = app.player(p.id);
    if (P) setPortrait(img, P.design, p.off ? 'smug' : 'neutral');
    const kids = [p.key ? h('span', { class: 'fp-key', text: p.key }) : null, img, h('span', { class: 'fp-name', text: app.name(p.id) }), p.off || p.tag ? h('span', { class: 'fp-tag' + (p.off ? ' off' : p.tone ? ` ${p.tone}` : ''), text: p.off || p.tag }) : null];
    if (p.off) {
      grid.appendChild(h('div', { class: 'fp-cell has-tag off', 'aria-disabled': 'true' }, ...kids));
      continue;
    }
    const b = h('button', { class: 'fp-cell' + (p.tag ? ' has-tag' : ''), type: 'button', 'data-id': p.id, 'aria-label': `Pick ${app.name(p.id)}` }, ...kids);
    b.addEventListener('click', () => {
      if (busy) return;
      busy = true;
      b.classList.add('picked');
      el.classList.add('chosen');
      sfx.click();
      haptic(15);
      if (o.onPick(p.id) === false) {
        busy = false;
        b.classList.remove('picked');
        el.classList.remove('chosen');
      }
    });
    grid.appendChild(b);
  }
  return el;
}
