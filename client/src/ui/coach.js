// The first seconds of play teach themselves: a big pulsing ring and a hand on
// the ONE thing to use, plus a 3–5 word line ("HOLD HERE TO RUN"). It leaves
// after the player's first right move (done()) or ~6 s on screen. It waits for
// the 3-2-1 job card to clear and never shows on the TV.
//
//   this.coach = new Coach(app, root, {
//     target: () => this.hud?.act,              // an Element, or {x, y} in CSS px
//     text: () => (pc ? 'HOLD SPACE TO RUN' : 'HOLD HERE TO RUN'),
//     when: () => this.myRole() !== 'watch',    // optional gate (role, turn)
//     move: 'hold',                             // 'tap' | 'hold' | 'drag' (with dx, dy) | 'none'
//     // also: place 'above' | 'below', dim false, ms (time on screen)
//   });
//   …first correct input… this.coach?.done();
import { h, setText } from './dom.js';

const SHOW_MS = 6500;

export class Coach {
  constructor(app, root, o) {
    this.app = app;
    this.o = { move: 'tap', ...o };
    this.dim = h('span', { class: 'co-dim' });
    this.ring = h('span', { class: 'co-ring' });
    this.hand = h('span', { class: 'co-hand' }, h('span', { class: 'co-finger', text: '👆' }));
    this.spot = h('div', { class: 'co-spot' }, this.dim, this.ring, this.hand);
    this.pill = h('span', { class: 'co-pill display' });
    this.label = h('div', { class: 'co-label' }, this.pill);
    this.el = h('div', { class: 'coach', 'aria-hidden': 'true' }, this.spot, this.label);
    root.appendChild(this.el);
    this.shown = 0; // ms on screen during play
    this.gone = false;
    this.seen = false;
    this.text = null;
    this.last = performance.now();
    this.tick = this.tick.bind(this);
    this.raf = requestAnimationFrame(this.tick);
  }

  /** A second step ("NOW LET GO IN THE BAG"): new target/text, its own few seconds. */
  set(o) {
    if (this.gone) return;
    Object.assign(this.o, o);
    this.shown = 0;
  }

  /** The player did the right thing: get out of the way for good. */
  done() {
    if (this.gone) return;
    this.gone = true;
    this.el.classList.remove('on');
  }

  dispose() {
    this.gone = true;
    cancelAnimationFrame(this.raf);
    this.el.remove();
  }

  tick(now) {
    if (!this.el.isConnected) {
      // HUD unmounted (or not attached yet): stop once it has been on the page
      if (this.seen || now - this.last > 20000) return;
      this.raf = requestAnimationFrame(this.tick);
      return;
    }
    this.seen = true;
    this.raf = requestAnimationFrame(this.tick);
    const dt = Math.min(100, now - this.last);
    this.last = now;
    if (this.gone) return;
    const app = this.app;
    let p = null;
    if (!app.tv && app.s?.phase?.name === 'play' && !app.jobEl?.classList.contains('on') && (!this.o.when || this.o.when())) p = this.where();
    this.el.classList.toggle('on', Boolean(p));
    this.el.classList.toggle('nodim', this.o.dim === false);
    if (!p) return;
    this.shown += dt;
    if (this.shown > (this.o.ms || SHOW_MS)) return this.done();
    this.place(p);
  }

  where() {
    const t = this.o.target?.();
    if (!t) return null;
    const W = window.innerWidth;
    const H = window.innerHeight;
    if (t instanceof Element) {
      if (!t.isConnected) return null;
      const r = t.getBoundingClientRect();
      if (r.width < 4 || r.height < 4 || r.bottom < 0 || r.top > H) return null;
      return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height, box: true };
    }
    if (!Number.isFinite(t.x) || !Number.isFinite(t.y) || t.x < 0 || t.x > W || t.y < 0 || t.y > H) return null;
    const d = (t.r || 40) * 2;
    return { x: t.x, y: t.y, w: d, h: d, box: false };
  }

  place(p) {
    const W = window.innerWidth;
    const H = window.innerHeight;
    const pad = p.box ? 8 : 0;
    const rw = Math.min(W - 6, p.w + pad * 2);
    const rh = p.h + pad * 2;
    const o = this.o;
    const st = (el, k, v) => {
      if (el.style[k] !== v) el.style[k] = v;
    };
    for (const el of [this.ring, this.dim]) {
      st(el, 'width', `${rw.toFixed(0)}px`);
      st(el, 'height', `${rh.toFixed(0)}px`);
      st(el, 'borderRadius', p.box ? `${Math.min(30, rh / 2).toFixed(0)}px` : '50%');
    }
    this.spot.style.transform = `translate3d(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px, 0)`;
    // the fingertip sits on the target; on a wide button it moves off the big word
    const hx = p.box && p.w > 170 ? Math.min(p.w * 0.27, 110) : 0;
    const hy = p.box && p.h > 70 ? p.h * 0.12 : 2;
    this.hand.style.setProperty('--hx', `${hx.toFixed(0)}px`);
    this.hand.style.setProperty('--hy', `${hy.toFixed(0)}px`);
    this.hand.style.setProperty('--dx', `${(o.dx || 0).toFixed(0)}px`);
    this.hand.style.setProperty('--dy', `${(o.dy || 0).toFixed(0)}px`);
    const mv = `co-hand ${o.move || 'tap'}`;
    if (this.hand.className !== mv) this.hand.className = mv;
    // the line: above the target in the lower half, below it in the upper half
    const text = typeof o.text === 'function' ? o.text() : o.text;
    if (text !== this.text) {
      this.text = text;
      setText(this.pill, text || '');
      this.label.style.display = text ? '' : 'none'; // no words: ring + hand only
      this.lw = this.pill.offsetWidth;
      this.lh = this.pill.offsetHeight;
      this.pill.classList.remove('pop');
      void this.pill.offsetWidth;
      this.pill.classList.add('pop');
    }
    const lw = this.lw || 200;
    const lh = this.lh || 44;
    let ly = p.y - rh / 2 - 16 - lh;
    const below = o.place === 'below' || (o.place !== 'above' && (p.y < H * 0.45 || ly < 70));
    if (below) ly = Math.max(p.y + rh / 2 + 14, p.y + hy + 70);
    ly = Math.max(8, Math.min(H - lh - 8, ly));
    const lx = Math.max(10, Math.min(W - lw - 10, p.x - lw / 2));
    this.label.style.transform = `translate3d(${lx.toFixed(1)}px, ${ly.toFixed(1)}px, 0)`;
  }
}
