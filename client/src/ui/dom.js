// Tiny DOM helpers. All user-provided text goes through textContent.

export function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
    else if (k === 'html') el.innerHTML = v; // only for trusted static markup (icons)
    else if (k === 'style' && typeof v === 'object') {
      // Custom properties (--x) only work through setProperty.
      for (const [sk, sv] of Object.entries(v)) {
        if (sk.startsWith('--')) el.style.setProperty(sk, sv);
        else el.style[sk] = sv;
      }
    }
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, v);
  }
  for (const kid of kids.flat()) {
    if (kid == null || kid === false) continue;
    el.appendChild(typeof kid === 'string' || typeof kid === 'number' ? document.createTextNode(String(kid)) : kid);
  }
  return el;
}

/** Toy button: base slab + springy face. */
export function btn(label, opts = {}) {
  const b = h('button', {
    class: `btn ${opts.variant ? 'btn-' + opts.variant : ''} ${opts.big ? 'big' : ''} ${opts.small ? 'small' : ''} ${opts.block ? 'block' : ''} ${opts.cls || ''}`,
    type: opts.type || 'button',
    'aria-label': opts.aria,
    disabled: opts.disabled,
  });
  const face = h('span', { class: 'face' });
  if (opts.icon) face.appendChild(opts.icon);
  if (label != null) face.appendChild(typeof label === 'string' ? document.createTextNode(label) : label);
  b.appendChild(face);
  if (opts.onClick) {
    let last = 0;
    b.addEventListener('click', (e) => {
      const now = performance.now();
      if (now - last < (opts.debounce ?? 350)) return; // debounce double submits
      last = now;
      opts.onClick(e);
    });
  }
  return b;
}

export function setText(el, text) {
  if (el && el.textContent !== String(text)) el.textContent = String(text);
}

export function clear(el) {
  while (el.firstChild) el.removeChild(el.firstChild);
}

export function toast(text, opts = {}) {
  const root = document.getElementById('toasts');
  if (!root) return;
  const t = h('div', { class: 'toast' }, opts.icon || null, h('span', { text }));
  root.appendChild(t);
  while (root.children.length > 3) root.firstChild.remove();
  setTimeout(() => {
    t.classList.add('out');
    setTimeout(() => t.remove(), 260);
  }, opts.ms || 2200);
}

/** Re-run fn every few hundred ms while el is on screen. Countdowns need this:
 *  the server only sends state when something changes, and nothing changes
 *  while everyone waits out a timer. */
const ticking = new WeakSet();
export function tickWhileMounted(el, fn, ms = 250) {
  if (!el || ticking.has(el)) return;
  ticking.add(el);
  const id = setInterval(() => {
    if (!el.isConnected) {
      clearInterval(id);
      ticking.delete(el);
      return;
    }
    fn();
  }, ms);
}

export function countdownText(endsAt, now) {
  if (!endsAt) return '';
  return String(Math.max(0, Math.ceil((endsAt - now) / 1000)));
}
