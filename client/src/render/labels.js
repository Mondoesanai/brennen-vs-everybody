// Name tags that follow characters' heads. HTML text stays crisp and readable
// during fast movement, unlike in-world text.
import * as THREE from 'three';
import { engine } from './engine.js';

const layer = () => document.getElementById('labels');
const _v = new THREE.Vector3();
const _s = new THREE.Vector3();

export class Labels {
  constructor(scope) {
    this.scope = scope;
    this.items = new Map();
    this.root = document.createElement('div');
    this.root.className = 'label-scope';
    this.root.dataset.scope = scope;
    this.visible = false;
    this.root.style.display = 'none';
    this.offsetY = 0.62;
    this.mode = 'stack';
    queueMicrotask(() => layer()?.appendChild(this.root));
  }

  show(on) {
    this.visible = on;
    this.root.style.display = on ? '' : 'none';
  }

  set(id, obj, text, flags = {}) {
    let it = this.items.get(id);
    if (!it) {
      const el = document.createElement('div');
      el.className = 'tag';
      el.innerHTML = '<span class="tag-name"></span>';
      this.root.appendChild(el);
      it = { el, obj, text: null };
      this.items.set(id, it);
    }
    it.obj = obj;
    if (it.text !== text) {
      it.el.querySelector('.tag-name').textContent = text;
      it.text = text;
      it.w = 0;
    }
    it.el.classList.toggle('is-star', Boolean(flags.star));
    it.el.classList.toggle('is-you', Boolean(flags.you));
    it.el.classList.toggle('is-off', Boolean(flags.off));
    it.el.classList.toggle('is-rival', Boolean(flags.rival));
    it.el.classList.toggle('is-small', Boolean(flags.small));
    it.hidden = Boolean(flags.hidden);
    it.lift = flags.lift || 0;
  }

  setText(id, text) {
    const it = this.items.get(id);
    if (!it || it.text === text) return;
    it.el.querySelector('.tag-name').textContent = text;
    it.text = text;
    it.w = 0;
  }

  /** A short speech bubble riding above the name tag (null clears it). */
  setBubble(id, text, tone = '') {
    const it = this.items.get(id);
    if (!it) return;
    const want = text ? `${tone}|${text}` : null;
    if (it.bubble === want) return;
    it.bubble = want;
    let b = it.el.querySelector('.tag-bubble');
    if (!text) b?.remove();
    else {
      if (!b) {
        b = document.createElement('span');
        it.el.prepend(b);
      }
      b.className = `tag-bubble${tone ? ' ' + tone : ''}`;
      b.textContent = text;
    }
    it.w = 0;
  }

  remove(id) {
    const it = this.items.get(id);
    if (it) {
      it.el.remove();
      this.items.delete(id);
    }
  }

  clear() {
    for (const id of [...this.items.keys()]) this.remove(id);
  }

  /**
   * Screen-space region the tags may occupy. Tags under the top HUD bar or
   * behind a docked panel fade out instead of colliding with the UI.
   */
  setClip({ top = 0, right = 0, bottom = 0 } = {}) {
    this.clip = { top, right, bottom };
  }

  update(camera) {
    if (!this.visible) return;
    const w = engine.size.w;
    const h = engine.size.h;
    const clip = this.clip || { top: 0, right: 0, bottom: 0 };
    const placed = [];
    for (const it of this.items.values()) {
      if (!it.obj || it.hidden) {
        it.el.style.opacity = '0';
        continue;
      }
      it.obj.getWorldPosition(_v);
      it.liftCur = (it.liftCur || 0) + ((it.lift || 0) - (it.liftCur || 0)) * 0.22;
      _v.y += (this.offsetY + it.liftCur) * (it.obj.parent ? it.obj.getWorldScale(_s).y / 0.95 : 1);
      _v.project(camera);
      if (_v.z > 1 || _v.x < -1.2 || _v.x > 1.2 || _v.y < -1.2 || _v.y > 1.2) {
        it.el.style.opacity = '0';
        continue;
      }
      const x = (_v.x * 0.5 + 0.5) * w;
      const y = (-_v.y * 0.5 + 0.5) * h;
      if (!it.w) {
        it.w = it.el.offsetWidth || 60;
        it.h = it.el.offsetHeight || 22;
        it.nh = it.bubble ? it.el.querySelector('.tag-name')?.offsetHeight || 22 : it.h;
      }
      placed.push({ it, x, y, depth: _v.z });
    }
    // Nearer tags win; farther tags that would overlap step up above them.
    const pri = (p) => (this.mode === 'fade' ? (p.it.el.classList.contains('is-you') ? 0 : p.it.el.classList.contains('is-star') ? 1 : 2) : 0);
    placed.sort((a, b) => pri(a) - pri(b) || a.depth - b.depth);
    const boxes = [];
    for (const p of placed) {
      let { x, y } = p;
      const hw = p.it.w / 2 + 3;
      let dim = false;
      if (this.mode === 'fade') {
        // Crowded fights: farther tags fade rather than climbing into a tower.
        dim = boxes.some((b) => Math.abs(b.x - x) < b.hw + hw && Math.abs(b.y - y) < (b.h + p.it.h) / 2 + 1);
      } else {
        for (let tries = 0; tries < 4; tries++) {
          const hit = boxes.find((b) => Math.abs(b.x - x) < b.hw + hw && y > b.y - b.h - 2 && y - p.it.h < b.y + 2);
          if (!hit) break;
          y = hit.y - hit.h - 3;
        }
      }
      boxes.push({ x, y, hw, h: p.it.h });
      const blocked = y - (p.it.nh || p.it.h) < clip.top || x > w - clip.right || y > h - clip.bottom;
      p.it.el.style.opacity = blocked ? '0' : dim ? '0.28' : '1';
      p.it.el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -100%)`;
    }
  }

  invalidate() {
    for (const it of this.items.values()) it.w = 0;
  }
}
