// Signature reveal: the "showtime shutter". Five chunky diagonal bands sweep
// across, hold behind the title card, then sweep away. Transform-only motion.
import { h } from './dom.js';

export function transitionIn(app, s) {
  const root = document.getElementById('overlay');
  const colors = ['#FF6B57', '#FFF4E0', '#C5F23A', '#2E3FE0', '#FFC23D'];
  const el = h('div', { class: 'shutter' + (app.reduced ? ' reduced' : '') });
  colors.forEach((c, i) => el.appendChild(h('div', { class: 'band', style: { background: c, '--i': i } })));
  root.appendChild(el);
  setTimeout(() => el.classList.add('out'), app.reduced ? 500 : 1500);
  setTimeout(() => el.remove(), app.reduced ? 900 : 2400);
}

export function flash(cls = 'flash-glitch', ms = 700) {
  const root = document.getElementById('overlay');
  const el = h('div', { class: cls });
  root.appendChild(el);
  setTimeout(() => el.remove(), ms);
}
