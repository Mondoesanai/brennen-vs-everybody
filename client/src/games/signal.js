// Signal Lost — client. The instructor's phone becomes a private color
// monitor; the executor's phone becomes a pad of drifting gummy buttons.
// The team's characters act it out on the stage strip above the pad.
import { setScene, onFrame } from '../render/engine.js';
import { SIGNAL, ButtonField, showColorAt, showDurationMs } from '../../../shared/signal.js';
import { SIGNAL_COLORS } from '../../../shared/games.js';
import { send, serverNow } from '../net.js';
import { h, setText } from '../ui/dom.js';
import { sfx, haptic } from '../audio.js';
import { clock } from '../ui/util.js';

const SYM = {
  heart: '<path d="M20 34C8 25.5 3.5 19.5 3.5 13 3.5 8 7.3 4.5 11.8 4.5c3.4 0 6.3 2 8.2 5 1.9-3 4.8-5 8.2-5 4.5 0 8.3 3.5 8.3 8.5 0 6.5-4.5 12.5-16.5 21z"/>',
  star: '<path d="M20 3.5l4.9 10.3 11.3 1.4-8.3 7.8 2.2 11.2L20 28.7l-10.1 5.5 2.2-11.2-8.3-7.8 11.3-1.4z"/>',
  triangle: '<path d="M20 5.5L35.5 33h-31z" stroke-linejoin="round" stroke-width="3"/>',
  square: '<rect x="6.5" y="6.5" width="27" height="27" rx="4"/>',
  diamond: '<path d="M20 3.5L36 20 20 36.5 4 20z"/>',
  cross: '<path d="M14.5 4.5h11v10h10v11h-10v10h-11v-10h-10v-11h10z"/>',
};

export function symbolSvg(name, fill, stroke = 'none') {
  return `<svg viewBox="0 0 40 40" aria-hidden="true" fill="${fill}" stroke="${stroke}">${SYM[name] || ''}</svg>`;
}

const COLOR = SIGNAL_COLORS;

/** A gummy button element for one color (used by the pad and the practice). */
function gummy(c) {
  const b = h('div', { class: 'sb', style: { '--c': c.hex, '--ink': c.ink }, 'data-c': String(c.id) });
  b.innerHTML = `<span class="sb-base"></span><span class="sb-face"><span class="sb-sym">${symbolSvg(c.symbol, c.ink)}</span><span class="sb-num">${c.n}</span></span><span class="sb-ring"></span>`;
  return b;
}

/** Lays a ButtonField out inside a box element and handles pointer-down hits. */
class FieldView {
  constructor({ onPress, small = false }) {
    this.el = h('div', { class: 'sig-field' + (small ? ' small' : '') });
    this.buttons = new Map(COLOR.map((c) => [c.id, gummy(c)]));
    for (const b of this.buttons.values()) this.el.appendChild(b);
    this.field = null;
    this.scale = 100;
    this.onPress = onPress;
    this.locked = true;
    this.el.addEventListener('pointerdown', (e) => this.down(e));
  }

  setField(field) {
    this.field = field;
    this.place();
  }

  fit(boxW, boxH) {
    const { w, h: fh } = SIGNAL.field;
    const s = Math.max(60, Math.min(boxW / w, boxH / fh));
    this.scale = s;
    this.el.style.width = `${Math.round(w * s)}px`;
    this.el.style.height = `${Math.round(fh * s)}px`;
    this.el.style.setProperty('--d', `${Math.round(SIGNAL.field.r * 2 * s)}px`);
    this.place();
  }

  place() {
    if (!this.field) return;
    const s = this.scale;
    const r = SIGNAL.field.r * s;
    for (const p of this.field.b) {
      const b = this.buttons.get(p.color);
      b.style.transform = `translate3d(${(p.x * s - r).toFixed(1)}px, ${(p.y * s - r).toFixed(1)}px, 0)`;
    }
  }

  down(e) {
    if (!this.field) return;
    e.preventDefault();
    const rect = this.el.getBoundingClientRect();
    const x = (e.clientX - rect.left) / this.scale;
    const y = (e.clientY - rect.top) / this.scale;
    const hit = this.field.hit(x, y);
    if (!hit) return;
    const b = this.buttons.get(hit.color);
    if (this.locked) {
      b.classList.remove('nope');
      void b.offsetWidth;
      b.classList.add('nope');
      return;
    }
    // Squish starts on the same frame as the press.
    b.classList.remove('press');
    void b.offsetWidth;
    b.classList.add('press');
    this.onPress?.(hit.color, b);
  }

  flash(color, kind) {
    const b = this.buttons.get(color);
    if (!b) return;
    b.classList.remove('ok', 'bad');
    void b.offsetWidth;
    b.classList.add(kind);
  }
}

export class SignalClient {
  constructor(app) {
    this.id = 'signal';
    this.app = app;
    this.snap = null;
    this.seq = null;
    this.stageNo = -1;
    this.got = [];
    this.lastShowI = -1;
    this.mode = null;
    this.hud = null;
    this.duration = 62;
    setScene(app.stage);
    this.offFrame = onFrame(() => this.frame());
    this.onKey = this.onKey.bind(this);
    window.addEventListener('keydown', this.onKey);
    this.onResize = () => this.fit();
    window.addEventListener('resize', this.onResize);
  }

  onInit(d) {
    this.team = d.team || [];
    this.teams = d.teams || [];
    this.trio = d.trio;
    this.duration = d.duration;
    this.startAt = d.startAt || this.startAt;
    this.app.stage.setGroups(this.teams);
    this.app.stage.setFocus(this.team);
  }

  gtMs() {
    const start = this.app.s?.phase?.gameStart || this.startAt;
    if (!start) return -1;
    return serverNow() - start;
  }

  get me() {
    return this.app.s.you;
  }

  partnerNames(ids) {
    return ids.filter((id) => id !== this.me).map((id) => this.app.name(id)).join(' & ');
  }

  onSnap(s) {
    this.snap = s;
    const t = s.team;
    if (!t) return;
    if (t.stage !== this.stageNo) this.newStage(t);
    if (s.seq) this.seq = s.seq;
    this.updateHud();
  }

  newStage(t) {
    this.stageNo = t.stage;
    this.got = [];
    this.seq = null;
    this.lastShowI = -1;
    const speed = SIGNAL.speeds[Math.min(t.stage, SIGNAL.speeds.length - 1)] * (this.app.reduced ? 0.4 : 1);
    this.field = new ButtonField(t.fieldSeed, speed);
    this.fieldS0 = t.s0;
    this.fieldView?.setField(this.field);
    // stage acting: instructor studies, executor waits
    const st = this.app.stage;
    st.act(t.inst, 'think');
    for (const id of t.ex) if (id !== t.inst) {
      st.act(id, 'idle');
      st.express(id, 'focused', 4);
    }
  }

  onEvent(m) {
    const t = this.snap?.team;
    const st = this.app.stage;
    switch (m.e) {
      case 'sig_ok':
        this.got.push(m.c);
        if (t?.ex.includes(this.me) || t?.inst === this.me) sfx.good(this.got.length);
        this.fieldView?.flash(m.c, 'ok');
        st.express(m.by, 'happy', 0.8);
        this.pulseDots();
        break;
      case 'sig_done':
        this.got.push(m.c);
        this.fieldView?.flash(m.c, 'ok');
        sfx.ding();
        haptic([12, 30, 12]);
        for (const id of this.team) {
          st.act(id, 'cheer');
          setTimeout(() => st.act(id, 'idle'), 1300);
        }
        this.pulseDots();
        break;
      case 'sig_wrong':
        this.fieldView?.flash(m.c, 'bad');
        sfx.buzz();
        if (m.by === this.me) haptic([40, 30, 40]);
        st.act(m.by, 'stumble');
        setTimeout(() => st.act(m.by, 'idle'), 900);
        for (const id of this.team) if (id !== m.by) st.express(id, 'surprised', 1.2);
        this.lastWrong = { c: m.c, at: performance.now() };
        this.shake();
        break;
      case 'sig_replay':
        sfx.whoosh();
        break;
      case 'sig_stage':
        break;
      default:
    }
    this.updateHud();
  }

  // ───── input ─────
  press(color) {
    const t = this.snap?.team;
    if (!t) return;
    send({ t: 'in', k: 'press', id: color });
    sfx.tap();
    haptic(8);
  }

  replay() {
    const t = this.snap?.team;
    if (!t || t.inst !== this.me || t.st !== 'input' || t.replaysLeft <= 0) return;
    send({ t: 'in', k: 'replay' });
  }

  onKey(e) {
    if (['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)) return;
    const t = this.snap?.team;
    if (!t || this.app.s.phase.name !== 'play') return;
    if ((e.key === 'r' || e.key === 'R') && t.inst === this.me) {
      e.preventDefault();
      this.replay();
    }
    // Accessible mode (Settings → Reduced motion): number keys press the
    // matching numbered button. Off by default so the moving target stays the game.
    if (this.app.reduced && /^[1-6]$/.test(e.key) && t.ex.includes(this.me) && !e.repeat) {
      e.preventDefault();
      const c = COLOR.find((x) => x.n === Number(e.key));
      if (c && this.fieldView && !this.fieldView.locked) {
        this.fieldView.flash(c.id, 'press');
        this.press(c.id);
      }
    }
  }

  // ───── HUD ─────
  mountHud(root) {
    const pc = this.app.device === 'pc';
    const time = h('span', { class: 'chip sig-time display' });
    const stage = h('span', { class: 'chip sig-stage' });
    const score = h('span', { class: 'chip sig-score' });
    const deal = h('div', { class: 'sig-deal' });
    const role = h('div', { class: 'sig-role' });
    const twist = h('div', { class: 'sig-twist display', text: 'BACKWARDS! Last color first.' });
    const dots = h('div', { class: 'sig-dots' });
    const view = h('div', { class: 'sig-view' });
    const count = h('div', { class: 'sig-count display' });
    // views
    const monitor = h('div', { class: 'sig-monitor' }, h('div', { class: 'mon-screen' }, h('span', { class: 'mon-sym' }), h('span', { class: 'mon-num display' }), h('span', { class: 'mon-label display' })), h('p', { class: 'mon-step' }));
    const replayBtn = h('button', { class: 'btn btn-cream sig-replay', type: 'button' }, h('span', { class: 'face' }, h('span', { class: 'rp-t', text: 'REPLAY' }), h('span', { class: 'rp-s' })));
    replayBtn.addEventListener('click', () => this.replay());
    const talk = h('div', { class: 'sig-talk' }, h('p', { class: 'talk-big display', text: 'TALK!' }), h('p', { class: 'talk-sub' }), h('p', { class: 'talk-wrong' }), replayBtn);
    this.fieldView = new FieldView({ onPress: (c) => this.press(c) });
    if (this.field) this.fieldView.setField(this.field);
    const lock = h('div', { class: 'sig-lock' }, h('span', { class: 'lock-t display' }), h('span', { class: 'lock-s' }));
    const freeze = h('div', { class: 'sig-freeze', html: '<svg viewBox="0 0 44 44"><circle cx="22" cy="22" r="19" pathLength="100"/></svg><span class="display">OOPS</span>' });
    const fieldWrap = h('div', { class: 'sig-fieldwrap' }, this.fieldView.el, lock, freeze);
    const between = h('div', { class: 'sig-between' }, h('p', { class: 'bt-big display extrude', text: 'SIGNAL RECEIVED' }), h('p', { class: 'bt-sub' }));
    view.append(monitor, talk, fieldWrap, between);
    const panel = h('div', { class: 'sig-panel sheet', 'data-occlude': '' }, h('div', { class: 'sig-head' }, role, dots), twist, view);
    const board = h('ol', { class: 'sig-board' });
    const hud = h('div', { class: 'sig-hud' + (pc ? ' pc' : '') }, h('div', { class: 'sig-top', 'data-topbar': '' }, time, stage, score), deal, panel, board, count);
    root.appendChild(hud);
    this.hud = { hud, time, stage, score, deal, role, twist, dots, view, monitor, talk, replayBtn, fieldWrap, lock, freeze, between, board, count, panel };
    requestAnimationFrame(() => this.fit());
    setTimeout(() => this.fit(), 300);
    this.updateHud();
  }

  unmountHud() {
    this.hud = null;
  }

  fit() {
    const e = this.hud;
    if (!e || !this.fieldView) return;
    const r = e.view.getBoundingClientRect();
    this.fieldView.fit(r.width - 4, r.height - 4);
  }

  pulseDots() {
    const d = this.hud?.dots;
    if (!d) return;
    d.classList.remove('pulse');
    void d.offsetWidth;
    d.classList.add('pulse');
  }

  shake() {
    const w = this.hud?.fieldWrap;
    if (!w || this.app.reduced) return;
    w.classList.remove('shake');
    void w.offsetWidth;
    w.classList.add('shake');
  }

  /** Role key for the 3-2-1 job card (shared/teach.js). */
  jobRole() {
    const t = this.snap?.team;
    if (!t) return 'all';
    return t.inst === this.me ? 'instructor' : t.ex?.includes(this.me) ? 'executor' : 'all';
  }

  /** Which view this player sees right now. */
  modeNow(gt) {
    const s = this.app.s;
    const t = this.snap?.team;
    if (s.phase.name === 'countdown' || !t || gt < 0) return 'pre';
    const isInst = t.inst === this.me;
    const replaying = gt < t.replayUntil;
    if (t.st === 'between') return 'between';
    if (t.st === 'show') return isInst ? 'monitor' : 'listen';
    if (t.st === 'input') {
      if (isInst && replaying) return 'monitor';
      if (t.ex.includes(this.me)) return replaying ? 'listen' : 'pad';
      return 'talk';
    }
    return 'pre';
  }

  updateHud() {
    const e = this.hud;
    if (!e) return;
    const s = this.app.s;
    if (s.myDeal) {
      setText(e.deal, `Secret deal: ${s.myDeal.text}`);
      e.deal.style.display = '';
    } else e.deal.style.display = 'none';
    const t = this.snap?.team;
    // role badge
    let roleKind;
    let roleTxt;
    if (!t) {
      const first = this.team[0] === this.me;
      roleKind = first ? 'inst' : 'ex';
      roleTxt = first ? 'You start as the INSTRUCTOR' : 'You start as the EXECUTOR';
    } else if (t.inst === this.me && t.ex.includes(this.me)) {
      roleKind = 'inst';
      roleTxt = 'SOLO: watch, then tap';
    } else if (t.inst === this.me) {
      roleKind = 'inst';
      roleTxt = `INSTRUCTOR · guide ${this.partnerNames(t.ex)}`;
    } else {
      roleKind = 'ex';
      roleTxt = `EXECUTOR · listen to ${this.app.name(t.inst)}`;
    }
    e.role.className = `sig-role ${roleKind}`;
    setText(e.role, roleTxt);
    setText(e.stage, t ? `SIGNAL ${t.stage + 1} · ${t.len} colors` : 'SIGNAL 1');
    setText(e.score, `Team ${t ? t.score.toLocaleString('en-US') : 0}`);
    e.twist.style.display = t?.rev && t.st !== 'between' ? '' : 'none';
    // progress dots
    const len = t?.len || 0;
    if (e.dots.childElementCount !== len) e.dots.replaceChildren(...Array.from({ length: len }, () => h('span', { class: 'dot' })));
    [...e.dots.children].forEach((d, i) => {
      const c = this.got[i];
      d.classList.toggle('on', i < (t?.pos ?? 0) || (t?.st === 'between' && i < len));
      d.style.setProperty('--c', c != null ? COLOR[c].hex : '');
    });
    // board (other teams' progress, public)
    if (this.snap?.board) {
      const rows = this.snap.board
        .map(([key, done, score], i) => ({ key, done, score, ids: this.teams[i] || [] }))
        .sort((a, b) => b.score - a.score);
      e.board.replaceChildren(
        h('li', { class: 'sb-head' }, 'Teams'),
        ...rows.map((r) => h('li', { class: r.ids.includes(this.me) ? 'me' : '' }, h('span', { class: 'bd-n', text: r.ids.map((id) => this.app.name(id)).join(' & ') }), h('span', { class: 'bd-d', text: `${r.done} ✓` }), h('span', { class: 'bd-s', text: r.score.toLocaleString('en-US') }))),
      );
    }
    if (t) {
      setText(e.replayBtn.querySelector('.rp-s'), t.replaysLeft > 0 ? `costs time · ${t.replaysLeft} left` : 'none left');
      e.replayBtn.disabled = t.replaysLeft <= 0;
      setText(e.talk.querySelector('.talk-sub'), `Tell ${this.partnerNames(t.ex) || 'them'} the ${t.len} colors${t.rev ? ', last one first' : ''}.`);
      const nextInst = this.team[(t.stage + 1) % Math.max(1, this.team.length)];
      setText(e.between.querySelector('.bt-sub'), nextInst === this.me ? 'Swap! You are the Instructor next.' : `Swap! ${this.app.name(nextInst)} watches next.`);
    }
  }

  frame() {
    const e = this.hud;
    const s = this.app.s;
    if (!s) return;
    const gt = this.gtMs();
    const t = this.snap?.team;
    // field physics (same seed + clock on every phone)
    if (this.field && t && gt >= 0) {
      this.field.advanceTo(Math.max(0, (gt - t.s0) / 1000));
      this.fieldView?.place();
    }
    if (!e) return;
    // countdown
    if (s.phase.name === 'countdown') {
      const left = Math.ceil(Math.max(0, (s.phase.endsAt - serverNow()) / 1000));
      const txt = left > 0 ? String(left) : 'GO!';
      if (e.count.textContent !== txt) {
        e.count.textContent = txt;
        e.count.classList.remove('pop');
        void e.count.offsetWidth;
        e.count.classList.add('pop');
        if (left > 0) sfx.count();
      }
      e.count.style.display = '';
    } else e.count.style.display = 'none';
    const left = s.phase.name === 'play' ? Math.max(0, this.duration - gt / 1000) : this.duration;
    setText(e.time, clock(left));
    e.time.classList.toggle('urgent', s.phase.name === 'play' && left <= 10);

    const mode = this.modeNow(gt);
    if (mode !== this.mode) {
      this.mode = mode;
      e.view.dataset.mode = mode;
      e.hud.dataset.mode = mode;
      this.fieldView.locked = mode !== 'pad';
      this.fit();
    }
    // monitor: the private color screen
    if (mode === 'monitor' && t) {
      const replaying = gt < t.replayUntil;
      const start = replaying ? t.replayUntil - showDurationMs(t.len) : t.stT;
      const seq = this.seq;
      const scr = e.monitor.querySelector('.mon-screen');
      if (!seq) {
        scr.style.setProperty('--c', '#120B33');
        setText(e.monitor.querySelector('.mon-label'), 'GET READY');
      } else {
        const { i, c } = showColorAt(seq, gt - start);
        const key = `${i}:${c}`;
        if (key !== this.lastShowKey) {
          this.lastShowKey = key;
          const sym = e.monitor.querySelector('.mon-sym');
          if (c >= 0) {
            const col = COLOR[c];
            scr.style.setProperty('--c', col.hex);
            scr.style.setProperty('--ink', col.ink);
            sym.innerHTML = symbolSvg(col.symbol, col.ink);
            setText(e.monitor.querySelector('.mon-num'), String(col.n));
            setText(e.monitor.querySelector('.mon-label'), col.name.toUpperCase());
            scr.classList.add('lit');
            scr.classList.remove('pop');
            void scr.offsetWidth;
            scr.classList.add('pop');
            sfx.note(c);
          } else {
            scr.classList.remove('lit');
            scr.style.setProperty('--c', '#120B33');
            sym.innerHTML = '';
            setText(e.monitor.querySelector('.mon-num'), '');
            setText(e.monitor.querySelector('.mon-label'), i < 0 ? (replaying ? 'REPLAY' : 'WATCH') : i >= seq.length ? 'NOW TALK' : '');
          }
          setText(e.monitor.querySelector('.mon-step'), i >= 0 && i < seq.length ? `${i + 1} of ${seq.length}` : `${seq.length} colors`);
        }
      }
    } else if (this.mode !== 'monitor' && this.seq && t && t.st !== 'show' && gt >= t.replayUntil) {
      // the colors are gone once the show ends; memory only from here
      this.seq = null;
      this.lastShowKey = null;
    }
    // listening / locked pad
    if (mode === 'listen' && t) {
      setText(e.lock.querySelector('.lock-t'), 'LISTEN');
      setText(e.lock.querySelector('.lock-s'), gt < t.replayUntil ? `${this.app.name(t.inst)} is watching a replay` : `${this.app.name(t.inst)} is watching the colors`);
    } else if (mode === 'pre') {
      const first = this.team[0];
      setText(e.lock.querySelector('.lock-t'), first === this.me ? 'YOU WATCH FIRST' : 'GET READY');
      setText(e.lock.querySelector('.lock-s'), first === this.me ? 'Then talk your partner through it' : `${this.app.name(first)} watches first`);
    }
    // freeze after a wrong press
    if (t && mode === 'pad' && gt < t.freezeUntil) {
      e.freeze.style.display = '';
      const k = (t.freezeUntil - gt) / SIGNAL.freezeMs;
      e.freeze.querySelector('circle').style.strokeDashoffset = String(100 - k * 100);
      this.fieldView.locked = true;
    } else {
      e.freeze.style.display = 'none';
      if (mode === 'pad') this.fieldView.locked = false;
    }
    // instructor sees the last wrong press for a moment, so they can correct it
    const tw = e.talk.querySelector('.talk-wrong');
    if (this.lastWrong && performance.now() - this.lastWrong.at < 1800) {
      const col = COLOR[this.lastWrong.c];
      if (tw.dataset.c !== String(col.id)) {
        tw.dataset.c = String(col.id);
        tw.innerHTML = `${symbolSvg(col.symbol, col.hex)}<span>Wrong: ${col.name}</span>`;
      }
      tw.style.display = '';
    } else {
      tw.style.display = 'none';
      tw.dataset.c = '';
    }
  }

  dispose() {
    this.offFrame?.();
    window.removeEventListener('keydown', this.onKey);
    window.removeEventListener('resize', this.onResize);
    this.app.stage.setFocus(null);
  }
}

// ───── how-to practice: tap the moving buttons in the order shown ─────
export function signalPractice(app) {
  const targets = [1, 0, 3];
  let k = 0;
  const prompt = h('p', { class: 'sp-prompt' });
  const fv = new FieldView({ small: true, onPress: (c) => {
    if (k >= targets.length) return;
    if (c === targets[k]) {
      fv.flash(c, 'ok');
      sfx.good(k);
      k++;
      app.stage.express(app.s.you, 'happy', 0.8);
    } else {
      fv.flash(c, 'bad');
      sfx.buzz();
    }
    paint();
  } });
  fv.locked = false;
  const field = new ButtonField(1234, 0.05);
  fv.setField(field);
  const chips = h('div', { class: 'p-chips' });
  const el = h('div', { class: 'practice sig-practice' }, h('p', { class: 'eyebrow', text: 'Try it: tap the moving buttons in order' }), prompt, h('div', { class: 'sp-box' }, fv.el), chips);
  function paint() {
    if (k >= targets.length) prompt.innerHTML = '<b>Nice.</b> In the game, your partner calls the colors out loud.';
    else {
      const c = COLOR[targets[k]];
      prompt.innerHTML = `Tap ${symbolSvg(c.symbol, c.hex)} <b>${c.name}</b> (${c.n})`;
    }
    chips.replaceChildren(...targets.map((tc, i) => h('span', { class: 'p-chip' + (i < k ? ' ok' : ''), text: i < k ? `✓ ${COLOR[tc].name}` : COLOR[tc].name })));
  }
  paint();
  const t0 = performance.now();
  const off = onFrame(() => {
    field.advanceTo((performance.now() - t0) / 1000);
    fv.place();
  });
  requestAnimationFrame(() => fv.fit(232, 278));
  return {
    el,
    dispose() {
      off();
    },
  };
}
