// Inline SVG icons (static, trusted markup).
import { h } from './dom.js';

const P = {
  crown: '<path d="M3 8l4.5 4L12 5l4.5 7L21 8l-2 11H5L3 8z" fill="currentColor"/>',
  users: '<circle cx="9" cy="8" r="3.5" fill="currentColor"/><path d="M2.5 20c.6-4 3.3-6 6.5-6s5.9 2 6.5 6z" fill="currentColor"/><circle cx="17" cy="9" r="2.8" fill="currentColor" opacity=".7"/><path d="M15.5 14.3c3 .1 5.3 2 5.9 5.7h-4.4" fill="currentColor" opacity=".7"/>',
  sound: '<path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor"/><path d="M16 8.5c1.3 1 2 2.2 2 3.5s-.7 2.5-2 3.5M18.5 6c2 1.6 3 3.6 3 6s-1 4.4-3 6" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round"/>',
  mute: '<path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor"/><path d="M17 9l5 6M22 9l-5 6" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>',
  gear: '<path d="M12 8.5a3.5 3.5 0 100 7 3.5 3.5 0 000-7zm8.6 2.2l-1.9-.4a7 7 0 00-.8-1.9l1.1-1.6-1.8-1.8-1.6 1.1a7 7 0 00-1.9-.8l-.4-1.9h-2.6l-.4 1.9a7 7 0 00-1.9.8L6.8 4.9 5 6.7l1.1 1.6a7 7 0 00-.8 1.9l-1.9.4v2.6l1.9.4c.2.7.5 1.3.8 1.9L5 17.1l1.8 1.8 1.6-1.1c.6.4 1.2.6 1.9.8l.4 1.9h2.6l.4-1.9c.7-.2 1.3-.5 1.9-.8l1.6 1.1 1.8-1.8-1.1-1.6c.4-.6.6-1.2.8-1.9l1.9-.4z" fill="currentColor"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="3" fill="currentColor"/><path d="M5 15V6a2 2 0 012-2h9" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5" stroke="currentColor" stroke-width="3" fill="none" stroke-linecap="round" stroke-linejoin="round"/>',
  x: '<path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="3" stroke-linecap="round"/>',
  star: '<path d="M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.3l-5.9 3.3 1.3-6.6L2.5 9.4l6.6-.8z" fill="currentColor"/>',
  token: '<circle cx="12" cy="12" r="9" fill="currentColor"/><circle cx="12" cy="12" r="5.5" fill="none" stroke="#1B1147" stroke-width="2" opacity=".35"/><path d="M12 8.5l1.1 2.3 2.5.3-1.8 1.7.5 2.5-2.3-1.3-2.3 1.3.5-2.5-1.8-1.7 2.5-.3z" fill="#1B1147" opacity=".45"/>',
  phone: '<rect x="6.5" y="2" width="11" height="20" rx="3" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="18.5" r="1.2" fill="currentColor"/>',
  pc: '<rect x="2.5" y="4" width="19" height="12.5" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M8 20h8M12 16.5V20" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
  play: '<path d="M7 4.5v15l12.5-7.5z" fill="currentColor"/>',
  replay: '<path d="M4 12a8 8 0 108-8H8" stroke="currentColor" stroke-width="2.5" fill="none" stroke-linecap="round"/><path d="M9 1l-3 3 3 3" stroke="currentColor" stroke-width="2.5" fill="none" stroke-linecap="round" stroke-linejoin="round"/>',
  qr: '<path d="M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3z" fill="none" stroke="currentColor" stroke-width="2"/><path d="M14 14h3v3h-3zM18 18h3v3h-3zM18 14h3M14 18v3" stroke="currentColor" stroke-width="2"/>',
  gift: '<rect x="3" y="9" width="18" height="12" rx="2" fill="currentColor"/><rect x="2" y="6" width="20" height="4" rx="1.5" fill="currentColor"/><path d="M12 6v15" stroke="#1B1147" stroke-width="2.2" opacity=".35"/><path d="M12 6c-2-4-6-4-6-1.5S9.5 6 12 6zm0 0c2-4 6-4 6-1.5S14.5 6 12 6z" fill="currentColor"/>',
  door: '<path d="M6 3h9a2 2 0 012 2v16H6z" fill="currentColor"/><circle cx="14" cy="13" r="1.2" fill="#1B1147"/>',
  hand: '<path d="M8 11V5.5a1.5 1.5 0 013 0V10m0-5.5V4a1.5 1.5 0 013 0v6m0-4.5a1.5 1.5 0 013 0V12m0-3.5a1.5 1.5 0 013 0V15c0 4-3 7-7 7-3 0-5-1.6-6.5-4L4 14c-.7-1.3.9-2.6 2-1.6L8 14z" fill="currentColor"/>',
};

export function icon(name, cls = '') {
  return h('span', { class: `ico ${cls}`, html: `<svg viewBox="0 0 24 24" aria-hidden="true">${P[name] || ''}</svg>` });
}

export function iconSvg(name) {
  return `<svg viewBox="0 0 24 24" aria-hidden="true">${P[name] || ''}</svg>`;
}
