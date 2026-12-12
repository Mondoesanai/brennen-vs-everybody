// Animated control demonstrations for instruction cards. Each is a small
// looping illustration (CSS transform/opacity only) of the real input.
import { h } from './dom.js';

const FINGER = '<svg viewBox="0 0 40 52" class="finger"><path d="M14 22V8a4 4 0 018 0v10l9.5 2.3c3 .7 4.8 3.7 4 6.6L32 42c-.8 3-3.5 5-6.6 5H19c-2 0-3.9-.9-5.1-2.5L5 33c-1.6-2.2.7-5.1 3.2-4l5.8 2.4z" fill="#FFE2C8" stroke="#1B1147" stroke-width="2.5" stroke-linejoin="round"/></svg>';

// A chunky chevron that stays visible so a still frame still reads as "swipe".
const CHEV = '<svg viewBox="0 0 24 24"><path d="M5 15l7-7 7 7" fill="none" stroke="#C5F23A" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/></svg>';

export function demo(kind, opts = {}) {
  switch (kind) {
    case 'tap':
      return h('div', { class: 'demo demo-tap', html: `<span class="ripple"></span><span class="ripple r2"></span>${FINGER}` });
    case 'swipeUp':
      return h('div', { class: 'demo demo-swipe up', html: `<span class="chev">${CHEV}</span><span class="trail"></span>${FINGER}` });
    case 'swipeDown':
      return h('div', { class: 'demo demo-swipe down', html: `<span class="chev">${CHEV}</span><span class="trail"></span>${FINGER}` });
    case 'key':
      return h('div', { class: 'demo demo-key' }, h('span', { class: 'keycap', text: opts.key || 'Space' }));
    case 'mouse':
      return h('div', { class: 'demo demo-mouse', html: '<svg viewBox="0 0 40 56"><rect x="4" y="4" width="32" height="48" rx="16" fill="#FFF4E0" stroke="#1B1147" stroke-width="3"/><path d="M20 4v18M4 22h32" stroke="#1B1147" stroke-width="3"/><path class="lmb" d="M7 20V18A13 13 0 0118 6.5V20z" fill="#FF6B57"/></svg>' });
    case 'eye':
      return h('div', { class: 'demo demo-eye', html: '<svg viewBox="0 0 64 40"><path d="M2 20C12 6 22 2 32 2s20 4 30 18C52 34 42 38 32 38S12 34 2 20z" fill="#FFF4E0" stroke="#1B1147" stroke-width="3"/><circle class="iris" cx="32" cy="20" r="10" fill="#2E3FE0"/><circle cx="32" cy="20" r="4.5" fill="#1B1147"/></svg>' });
    case 'dragX':
      return h('div', { class: 'demo demo-drag x', html: `<span class="track"></span>${FINGER}` });
    case 'dragY':
      return h('div', { class: 'demo demo-drag y', html: `<span class="track"></span>${FINGER}` });
    case 'hold':
      return h('div', { class: 'demo demo-hold', html: `<span class="box"></span>${FINGER}` });
    case 'press':
      return h('div', { class: 'demo demo-press', html: `<span class="ring"></span><span class="btn"></span>${FINGER}` });
    case 'flick':
      return h('div', { class: 'demo demo-flick', html: `<span class="box"></span><span class="trail"></span>` });
    case 'tilt':
      return h('div', { class: 'demo demo-tilt', html: '<svg viewBox="0 0 36 60"><rect x="3" y="3" width="30" height="54" rx="7" fill="#FFF4E0" stroke="#1B1147" stroke-width="3"/><rect x="8" y="10" width="20" height="38" rx="3" fill="#2E3FE0"/><circle cx="18" cy="52" r="2" fill="#1B1147"/></svg>' });
    case 'dial':
      return h('div', { class: 'demo demo-dial', html: '<svg viewBox="0 0 56 56"><circle cx="28" cy="28" r="24" fill="#FFF4E0" stroke="#1B1147" stroke-width="3"/><g class="needle"><path d="M28 28V8" stroke="#FF6B57" stroke-width="5" stroke-linecap="round"/></g><circle cx="28" cy="28" r="5" fill="#1B1147"/></svg>' });
    case 'stick':
      return h('div', { class: 'demo demo-stick', html: '<span class="ring"></span><span class="knob"></span>' });
    default:
      return h('div', { class: 'demo' });
  }
}
