// Signal Lost — client. The Watcher's phone becomes a private color screen;
// the Tapper's phone becomes a pad of slowly drifting gummy buttons. One big
// line at the top of the panel always says what to do right now, in plain
// words, with your partner's name in it.
import { setScene, onFrame } from '../render/engine.js';
import { SIGNAL, ButtonField, showColorAt, showDurationMs } from '../../../shared/signal.js';
import { SIGNAL_COLORS } from '../../../shared/games.js';
import { send, serverNow } from '../net.js';
import { h, setText } from '../ui/dom.js';
import { sfx, crowd, haptic } from '../audio.js';
import { clock } from '../ui/util.js';
import { Coach } from '../ui/coach.js';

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
// The words people actually shout. (The palette's own names, Coral/Sun/Sky…,
// are design names: nobody at a party yells "CORAL!")
const SAY = ['RED', 'YELLOW', 'GREEN', 'BLUE', 'PURPLE', 'BLACK'];

// Forgiveness. Only the color id goes to the server, so none of this changes
// what counts: the pad just drifts slower and a near-miss tap still lands.
const DRIFT = 0.55; // share of the original drift speed
const SLOP = 0.1; // extra reach around every button, in field units (nearest wins)

const YES = ['YES!', 'NICE!', 'BOOM!', 'YEP!', 'CLEAN!'];
const NOPE = ['NOPE!', 'OOF!', 'WRONG!', 'WHOOPS!', 'BONK!'];
const DONE = ['NAILED IT!', 'BOOM!', 'TEAMWORK!', 'BIG BRAIN!', 'TOO EASY!'];
const pick = (a) => a[Math.floor(Math.random() * a.length)];

const EYE = '<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M3 32C11 17 21 11 32 11s21 6 29 21c-8 15-18 21-29 21S11 47 3 32z" fill="#fff4e0"/><circle cx="32" cy="32" r="12" fill="#1b1147"/><circle cx="36.5" cy="27.5" r="4" fill="#fff"/></svg>';
const TAP = '<svg viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="27" fill="none" stroke="#ff6b57" stroke-width="5" opacity=".45"/><circle cx="32" cy="32" r="17" fill="#ff6b57"/><circle cx="27" cy="26" r="5" fill="#fff" opacity=".5"/></svg>';

/** A gummy button element for one color (used by the pad and the practice). */
function gummy(c) {
  const b = h('div', { class: 'sb', style: { '--c': c.hex, '--ink': c.ink }, 'data-c': String(c.id) });
  b.innerHTML = `<span class="sb-base"></span><span class="sb-face"><span class="sb-sym">${symbolSvg(c.symbol, c.ink)}</span><span class="sb-num">${c.n}</span></span><span class="sb-ring"></span>`;
  return b;
}

/** Lays a ButtonField out inside a box element and handles pointer-down hits. */
class FieldView {
  constructor({ onPress, onLocked, small = false }) {
    this.el = h('div', { class: 'sig-field' + (small ? ' small' : '') });
    this.buttons = new Map(COLOR.map((c) => [c.id, gummy(c)]));
    for (const b of this.buttons.values()) this.el.appendChild(b);
    this.field = null;
    this.scale = 100;
    this.box = null;
    this.onPress = onPress;
    this.onLocked = onLocked;
    this.locked = true;
    this.el.addEventListener('pointerdown', (e) => this.down(e));
  }

  dims() {
    const f = this.field || SIGNAL.field;
    return { w: f.w, h: f.h, r: f.r };
  }

  setField(field) {
    this.field = field;
    if (this.box) this.fit(...this.box);
    else this.place();
  }

  fit(boxW, boxH) {
    if (!(boxW > 0 && boxH > 0)) return;
    this.box = [boxW, boxH];
    const { w, h: fh, r } = this.dims();
    const s = Math.max(40, Math.min(boxW / w, boxH / fh));
    this.scale = s;
    this.el.style.width = `${Math.round(w * s)}px`;
    this.el.style.height = `${Math.round(fh * s)}px`;
    this.el.style.setProperty('--d', `${Math.round(r * 2 * s)}px`);
    this.place();
  }

  place() {
    if (!this.field) return;
    const s = this.scale;
    const r = this.field.r * s;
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
    const hit = this.field.hit(x, y, SLOP);
    if (!hit) return;
    const b = this.buttons.get(hit.color);
    if (this.locked) {
      b.classList.remove('nope');
      void b.offsetWidth;
      b.classList.add('nope');
      this.onLocked?.(hit.color);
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
    b.classList.remove('ok', 'bad', 'press');
    void b.offsetWidth;
    b.classList.add(kind);
  }

  /** A little word that pops off a button ("YES!", "BLUE?"). */
  floatAt(color, text, kind) {
    const p = this.field?.b.find((q) => q.color === color);
    if (!p) return;
    const el = h('span', { class: `sb-float ${kind}`, text });
    el.style.left = `${(p.x * this.scale).toFixed(0)}px`;
    el.style.top = `${Math.max(14, (p.y - this.field.r) * this.scale).toFixed(0)}px`;
    this.el.appendChild(el);
    setTimeout(() => el.remove(), 900);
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
    this.mode = null;
    this.hud = null;
    this.duration = 62;
    this.team = [];
    this.teams = [];
    this.stageMiss = 0;
    this.prevSt = null;
    this.lastBoard = null;
    this.crowdMiss = new Map();
    this.timers = new Map();
    this.lastNope = 0;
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

  nm(id) {
    return this.app.name(id);
  }

  partnerNames(ids) {
    return (ids || []).filter((id) => id !== this.me).map((id) => this.nm(id)).join(' & ');
  }

  /** Who watches first, before the server has picked (it takes the first name). */
  firstWatcher() {
    return this.snap?.team?.inst || this.team[0];
  }

  onSnap(s) {
    this.snap = s;
    this.reactBoard(s.board);
    const t = s.team;
    if (!t) return;
    if (t.stage >= 0 && t.stage !== this.stageNo) this.newStage(t);
    if (t.st !== this.prevSt) {
      this.prevSt = t.st;
      this.choreo(t);
    }
    if (s.seq) this.seq = s.seq;
    this.updateHud();
  }

  newStage(t) {
    this.stageNo = t.stage;
    this.got = [];
    this.seq = null;
    this.lastShowKey = null;
    this.lastWrong = null;
    this.stageMiss = 0;
    const speed = SIGNAL.speeds[Math.min(t.stage, SIGNAL.speeds.length - 1)] * (this.app.reduced ? 0.3 : DRIFT);
    this.field = new ButtonField(t.fieldSeed, speed);
    this.fieldS0 = t.s0;
    this.fieldView?.setField(this.field);
    if (t.rev && t.stage > 0) {
      // the twist gets its own moment
      this.pop('BACKWARDS ROUND!', 'twist');
      sfx.glitch();
      crowd.scratch();
    }
  }

  /** The characters act out whatever the team is doing right now. */
  choreo(t) {
    const st = this.app.stage;
    if (t.st === 'show') {
      st.act(t.inst, 'think');
      for (const id of t.ex) if (id !== t.inst) {
        st.act(id, 'idle');
        st.express(id, 'focused', 4);
      }
    } else if (t.st === 'input') {
      if (!t.ex.includes(t.inst)) st.act(t.inst, 'wave'); // shouting and pointing
      for (const id of t.ex) st.express(id, 'determined', 3);
    }
  }

  /** The pose someone falls back to after a reaction. */
  restPose(id) {
    const t = this.snap?.team;
    if (!t || id !== t.inst || t.ex.includes(id)) return 'idle';
    return t.st === 'input' ? 'wave' : t.st === 'show' ? 'think' : 'idle';
  }

  perform(id, state, face, ms = 900) {
    if (!id) return;
    const st = this.app.stage;
    st.act(id, state);
    if (face) st.express(id, face, ms / 1000 + 0.5);
    clearTimeout(this.timers.get(id));
    this.timers.set(id, setTimeout(() => st.act(id, this.restPose(id)), ms));
  }

  squash(id, amount) {
    this.app.stage.cast?.get(id)?.ch?.squash?.(amount);
  }

  /**
   * The audience (speaker device only) reacts to every team from the public
   * scoreboard: a stage cleared clean gets big applause, a messy one a cheer,
   * misses an "ooh" that turns into laughter, a forgotten sequence a rimshot.
   */
  reactBoard(board) {
    if (!board) return;
    if (this.app.s?.phase?.name !== 'play') {
      this.lastBoard = null;
      return;
    }
    for (const [k, done, score] of board) {
      const p = this.lastBoard?.get(k);
      if (!p) continue;
      const miss = this.crowdMiss.get(k) || 0;
      if (done > p.done) {
        if (miss === 0) crowd.applause(true);
        else crowd.cheer({ gain: 0.7 });
        this.crowdMiss.set(k, 0);
      } else if (score < p.score) {
        if (p.score - score === SIGNAL.points.replay) crowd.rimshot();
        else {
          this.crowdMiss.set(k, miss + 1);
          if (miss + 1 >= 3) crowd.laugh();
          else crowd.ooh();
        }
      }
    }
    this.lastBoard = new Map(board.map(([k, done, score]) => [k, { done, score }]));
  }

  onEvent(m) {
    const t = this.snap?.team;
    const st = this.app.stage;
    switch (m.e) {
      case 'sig_ok':
        this.got.push(m.c);
        sfx.good(this.got.length);
        this.fieldView?.flash(m.c, 'ok');
        if (m.by === this.me) this.fieldView?.floatAt(m.c, pick(YES), 'ok');
        st.express(m.by, 'happy', 0.9);
        this.squash(m.by, 0.3);
        this.pulseDots();
        break;
      case 'sig_done': {
        this.got.push(m.c);
        this.fieldView?.flash(m.c, 'ok');
        const clean = this.stageMiss === 0;
        this.doneWord = clean ? 'PERFECT!' : pick(DONE);
        sfx.ding();
        if (clean) setTimeout(() => sfx.fanfare(), 160);
        haptic([12, 30, 12, 30, 40]);
        for (const id of this.team) {
          this.perform(id, clean ? 'victory' : 'cheer', 'joy', 1600);
          this.squash(id, 0.5);
        }
        this.pulseDots();
        break;
      }
      case 'sig_wrong': {
        this.stageMiss += 1;
        const close = Boolean(t && t.len > 2 && m.pos === t.len - 1); // the very last color
        const mess = this.stageMiss >= 3;
        this.fieldView?.flash(m.c, 'bad');
        sfx.buzz();
        if (close || mess) setTimeout(() => sfx.sad(), 260);
        else setTimeout(() => sfx.bonk(), 120);
        if (close) crowd.aww();
        if (m.by === this.me) {
          haptic([40, 30, 40]);
          this.fieldView?.floatAt(m.c, `${SAY[m.c]}?`, 'bad');
        }
        this.pop(close ? 'SO CLOSE!' : mess ? 'OH NO…' : pick(NOPE), 'bad');
        this.perform(m.by, 'stumble', 'hurt', 900);
        this.squash(m.by, -0.6);
        for (const id of this.team) if (id !== m.by) this.perform(id, 'surprised', t && id === t.inst ? 'angry' : 'surprised', 800);
        this.lastWrong = { c: m.c, by: m.by, at: performance.now() };
        this.shake();
        break;
      }
      case 'sig_replay':
        sfx.whoosh();
        this.pop('INSTANT REPLAY!', 'info');
        if (t) this.perform(t.inst, 'guilty', 'guilty', 1300);
        break;
      case 'sig_solo':
        sfx.whistle();
        this.pop(m.id === this.me ? 'YOU TAP TOO!' : 'SOLO!', 'info');
        break;
      case 'sig_stage':
        this.stageMiss = 0;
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
    this.coach?.done();
    sfx.tap();
    haptic(8);
  }

  /** Tapped the pad while it is locked: say why, but not on every tap. */
  nudge() {
    const now = performance.now();
    if (now - this.lastNope < 900) return;
    this.lastNope = now;
    const t = this.snap?.team;
    const g = this.gtMs();
    sfx.squeak();
    this.pop(t && g < t.freezeUntil ? 'FROZEN!' : 'WAIT!', 'info');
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
    // Keys 1-6 press the matching numbered button (shown on screen on PC).
    if (/^[1-6]$/.test(e.key) && t.ex.includes(this.me) && !e.repeat) {
      e.preventDefault();
      const c = COLOR.find((x) => x.n === Number(e.key));
      if (!c || !this.fieldView) return;
      if (this.fieldView.locked) return this.nudge();
      this.fieldView.flash(c.id, 'press');
      this.keyFlash(c.id);
      this.press(c.id);
    }
  }

  keyFlash(c) {
    const k = this.hud?.keys?.querySelector(`[data-c="${c}"]`);
    if (!k) return;
    k.classList.remove('hit');
    void k.offsetWidth;
    k.classList.add('hit');
  }

  // ───── HUD ─────
  mountHud(root) {
    const pc = this.app.device === 'pc';
    const time = h('span', { class: 'chip sig-time display' });
    const stage = h('span', { class: 'chip sig-stage' });
    const score = h('span', { class: 'chip sig-score' });
    const deal = h('div', { class: 'sig-deal' });
    const role = h('div', { class: 'sig-role' });
    const twist = h('div', { class: 'sig-twist', text: 'BACKWARDS' });
    const dots = h('div', { class: 'sig-dots' });
    const doBig = h('p', { class: 'do-big display' });
    const doSub = h('p', { class: 'do-sub' });
    const doLine = h('div', { class: 'sig-do', role: 'status' }, doBig, doSub);
    const view = h('div', { class: 'sig-view' });
    const count = h('div', { class: 'sig-count display' });
    // before GO: a picture of your first job (the words are in the big line)
    const pre = h('div', { class: 'sig-pre' }, h('span', { class: 'pre-ico' }));
    // the Watcher's private color screen
    const monitor = h(
      'div',
      { class: 'sig-monitor' },
      h('div', { class: 'mon-screen' }, h('span', { class: 'mon-num display' }), h('span', { class: 'mon-step' }), h('span', { class: 'mon-sym' }), h('span', { class: 'mon-name display' }), h('span', { class: 'mon-label display' })),
    );
    // the Watcher's shouting view: how far the Tapper got, what comes next
    const replayBtn = h('button', { class: 'btn btn-cream sig-replay', type: 'button' }, h('span', { class: 'face' }, h('span', { class: 'rp-t', text: pc ? 'FORGOT? SEE AGAIN (R)' : 'FORGOT? SEE AGAIN' }), h('span', { class: 'rp-s' })));
    replayBtn.addEventListener('click', () => this.replay());
    const talk = h('div', { class: 'sig-talk' }, h('div', { class: 'talk-slots' }), h('p', { class: 'talk-next display' }), h('p', { class: 'talk-wrong' }), replayBtn);
    // the Tapper's pad
    this.fieldView = new FieldView({ onPress: (c) => this.press(c), onLocked: () => this.nudge() });
    if (this.field) this.fieldView.setField(this.field);
    const lock = h('div', { class: 'sig-lock' }, h('span', { class: 'lock-t display', text: 'WAIT' }));
    const freeze = h('div', { class: 'sig-freeze', html: '<svg viewBox="0 0 44 44"><circle cx="22" cy="22" r="19" pathLength="100"/></svg>' });
    const fieldWrap = h('div', { class: 'sig-fieldwrap' }, this.fieldView.el, lock, freeze);
    const between = h('div', { class: 'sig-between' }, h('p', { class: 'bt-big display extrude' }), h('p', { class: 'bt-sub display' }));
    view.append(pre, monitor, talk, fieldWrap, between);
    // PC: the keys are the buttons' numbers, shown as clickable key caps
    const keys = pc
      ? h(
          'div',
          { class: 'sig-keys' },
          ...COLOR.map((c) => {
            const k = h('button', { class: 'sig-key', type: 'button', 'data-c': String(c.id), style: { '--c': c.hex, '--ink': c.ink }, 'aria-label': `${c.n}: ${SAY[c.id]}` });
            k.innerHTML = `<kbd>${c.n}</kbd><span class="k-sym">${symbolSvg(c.symbol, c.ink)}</span><span class="k-name">${SAY[c.id]}</span>`;
            k.addEventListener('click', () => {
              if (!this.fieldView || this.fieldView.locked || !this.snap?.team?.ex.includes(this.me)) return this.nudge();
              this.fieldView.flash(c.id, 'press');
              this.keyFlash(c.id);
              this.press(c.id);
            });
            return k;
          }),
        )
      : null;
    const pops = h('div', { class: 'sig-pops', 'aria-hidden': 'true' });
    const panel = h('div', { class: 'sig-panel sheet', 'data-occlude': '' }, h('div', { class: 'sig-head' }, role, twist, dots), doLine, view, keys, pops);
    const board = h('ol', { class: 'sig-board' });
    const flash = h('div', { class: 'sig-flash' });
    const hud = h('div', { class: 'sig-hud' + (pc ? ' pc' : '') }, flash, h('div', { class: 'sig-top', 'data-topbar': '' }, time, stage, score), deal, panel, board, count);
    root.appendChild(hud);
    this.hud = { hud, time, stage, score, deal, role, twist, dots, doBig, doSub, doLine, view, pre, monitor, talk, replayBtn, fieldWrap, lock, freeze, between, board, count, panel, keys, pops, flash };
    // first seconds of each job: the watcher yells, the tapper taps
    this.coachW = new Coach(this.app, root, {
      target: () => this.hud?.monitor,
      text: () => (this.jobRole() === 'solo' ? 'REMEMBER THESE COLORS' : 'YELL THESE COLORS OUT!'),
      when: () => {
        if (this.mode === 'monitor') return (this.coachSawMon = true);
        if (this.coachSawMon) this.coachW.done();
        return false;
      },
      move: 'none',
      place: 'below',
    });
    this.coach = new Coach(this.app, root, {
      target: () => this.hud?.fieldWrap,
      text: () => (this.jobRole() === 'solo' ? 'NOW TAP THEM IN ORDER' : (this.app.device === 'pc' ? "CLICK THE COLORS THEY YELL" : "TAP THE COLORS THEY YELL")),
      when: () => this.mode === 'pad' && !this.fieldView?.locked,
      place: 'above',
    });
    // The pad always fits the space left under the prompt, however many lines it takes.
    this.ro?.disconnect();
    if (window.ResizeObserver) {
      this.ro = new ResizeObserver(() => this.fit());
      this.ro.observe(view);
    }
    requestAnimationFrame(() => this.fit());
    setTimeout(() => this.fit(), 300);
    this.updateHud();
  }

  unmountHud() {
    this.ro?.disconnect();
    this.ro = null;
    this.hud = null;
  }

  fit() {
    const e = this.hud;
    if (!e || !this.fieldView) return;
    const r = e.view.getBoundingClientRect();
    this.fieldView.fit(r.width - 4, r.height - 4);
  }

  pulseDots() {
    for (const d of [this.hud?.dots, this.hud?.talk.querySelector('.talk-slots')]) {
      if (!d) continue;
      d.classList.remove('pulse');
      void d.offsetWidth;
      d.classList.add('pulse');
    }
  }

  /** A goofy word stamped over the panel. One at a time. */
  pop(text, kind = 'info') {
    const layer = this.hud?.pops;
    if (!layer) return;
    layer.replaceChildren();
    const el = h('span', { class: `sig-pop display ${kind}`, text });
    layer.appendChild(el);
    // the centered labels underneath step aside while the word is up
    this.hud.panel.classList.add('popping');
    clearTimeout(this.popT);
    this.popT = setTimeout(() => {
      el.remove();
      this.hud?.panel.classList.remove('popping');
    }, 1100);
  }

  shake() {
    const e = this.hud;
    if (!e || this.app.reduced) return;
    for (const [el, cls] of [[e.panel, 'shake'], [e.flash, 'on']]) {
      el.classList.remove(cls);
      void el.offsetWidth;
      el.classList.add(cls);
    }
  }

  /** Role key for the 3-2-1 job card (shared/teach.js). */
  jobRole() {
    const t = this.snap?.team;
    const me = this.me;
    if (t?.inst) {
      if (t.inst === me && t.ex?.includes(me)) return 'solo';
      return t.inst === me ? 'instructor' : t.ex?.includes(me) ? 'executor' : 'all';
    }
    // The countdown runs before the server picks: the first name watches first.
    if (this.team.length === 1 && this.team[0] === me) return 'solo';
    if (this.team.includes(me)) return this.team[0] === me ? 'instructor' : 'executor';
    return 'all';
  }

  /** Which view this player sees right now. */
  modeNow(gt) {
    const s = this.app.s;
    const t = this.snap?.team;
    if (s.phase.name === 'countdown' || !t || gt < 0 || t.stage < 0) return 'pre';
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

  /** The big "do this now" line: [big, small]. Short, plain, with names. */
  promptFor(mode, t, gt) {
    const me = this.me;
    const watcher = this.firstWatcher();
    const W = this.nm(watcher);
    const tappers = (t?.inst ? this.partnerNames(t.ex) : this.partnerNames(this.team)) || 'your partner';
    const solo = t?.inst ? t.inst === me && t.ex.includes(me) : this.team.length === 1;
    const len = t?.len || 0;
    const pos = t?.pos || 0;
    switch (mode) {
      case 'pre':
        if (solo) return ['WATCH, THEN TAP!', 'Remember the colors, then tap them'];
        return watcher === me ? ['YOU WATCH FIRST', `Then shout the colors to ${tappers}`] : ['YOU TAP FIRST', `${W} watches. Tap what they shout`];
      case 'monitor':
        if (gt < t.replayUntil) return ['LOOK AGAIN, QUICK!', 'Then shout them again'];
        if (solo) return ['REMEMBER THESE!', 'Then tap them in order'];
        return ['REMEMBER THESE!', t.rev ? 'Then shout them BACKWARDS' : `Then shout them to ${tappers}`];
      case 'listen':
        if (gt < t.replayUntil) return [`${W} FORGOT!`, 'They are looking again. Wait…'];
        return [`WAIT FOR ${W}…`, 'They are memorizing. Then tap!'];
      case 'talk': {
        const w = this.lastWrong;
        if (w && performance.now() - w.at < 1800) return [`${this.nm(w.by)} HIT ${SAY[w.c]}!`, 'Wrong! Shout the right one'];
        return [t.rev ? 'SHOUT THEM BACKWARDS!' : 'SHOUT THE COLORS!', `${tappers} got ${pos} of ${len}`];
      }
      case 'pad': {
        if (gt < t.freezeUntil) {
          const w = this.lastWrong;
          return ['OOPS! WAIT…', w ? `Not ${SAY[w.c]}! Frozen for a sec` : 'Frozen for a sec'];
        }
        if (solo) return [t.rev ? 'TAP THEM BACKWARDS!' : 'TAP THEM IN ORDER!', `${pos} of ${len} done`];
        return [`TAP WHAT ${W} SHOUTS!`, t.rev ? `${W} shouts them backwards` : `${pos} of ${len} done`];
      }
      case 'between': {
        const next = this.team[(t.stage + 1) % Math.max(1, this.team.length)];
        if (solo || this.team.length < 2) return ['NEXT ONE!', 'Get ready to watch'];
        return ['SWAP JOBS!', next === me ? 'Now YOU watch the colors' : `Now ${this.nm(next)} watches. You tap`];
      }
      default:
        return ['', ''];
    }
  }

  onMode(mode, prev) {
    if (mode === 'pad' && (prev === 'listen' || prev === 'pre')) {
      sfx.go();
      haptic(30);
      this.pop('GO!', 'go');
    } else if (mode === 'talk' && prev === 'monitor') {
      sfx.whistle();
      this.pop('SHOUT!', 'go');
    } else if (mode === 'monitor' && prev !== 'monitor') {
      sfx.whoosh();
    }
  }

  updateHud() {
    const e = this.hud;
    if (!e) return;
    const s = this.app.s;
    if (s.myDeal) {
      // one line, in this game's words (the deal text says "Executor")
      const d = s.myDeal;
      setText(e.deal, d.short ? `Secret deal: ${d.short}${/Executor|Tapper/.test(d.text) ? ' while you tap' : ''} · +${d.reward}` : `Secret deal: ${d.text.replace(/Executor/g, 'Tapper')}`);
      e.deal.style.display = '';
    } else e.deal.style.display = 'none';
    const t = this.snap?.team;
    const me = this.me;
    const live = t && t.stage >= 0;
    // role chip
    const solo = live ? t.inst === me && t.ex.includes(me) : this.team.length === 1;
    // on the swap screen the chip already shows the job you are about to do
    const swapping = live && t.st === 'between' && this.team.length > 1;
    const watcher = swapping ? this.team[(t.stage + 1) % this.team.length] : this.firstWatcher();
    let roleKind = watcher === me ? 'inst' : 'ex';
    let roleTxt;
    if (solo) {
      roleKind = 'inst';
      roleTxt = 'SOLO · watch, then tap';
    } else if (watcher === me) {
      const who = (live && !swapping ? this.partnerNames(t.ex) : this.partnerNames(this.team)) || 'partner';
      roleTxt = `YOU WATCH · ${who} ${who.includes(' & ') ? 'tap' : 'taps'}`;
    }
    else roleTxt = `YOU TAP · ${this.nm(watcher)} watches`;
    e.role.className = `sig-role ${roleKind}`;
    setText(e.role, roleTxt);
    setText(e.stage, live ? `LEVEL ${t.stage + 1} · ${t.len} COLORS` : 'LEVEL 1');
    setText(e.score, `TEAM ${t ? t.score.toLocaleString('en-US') : 0}`);
    e.twist.style.display = live && t.rev && t.st !== 'between' ? '' : 'none';
    // progress dots
    const len = live ? t.len : 0;
    const pos = live ? t.pos : 0;
    const full = live && t.st === 'between';
    if (e.dots.childElementCount !== len) e.dots.replaceChildren(...Array.from({ length: len }, () => h('span', { class: 'dot' })));
    [...e.dots.children].forEach((d, i) => {
      const c = this.got[i];
      d.classList.toggle('on', i < pos || full);
      d.style.setProperty('--c', c != null ? COLOR[c].hex : '');
    });
    // the Watcher's big slots: filled colors, and a pulsing "next" slot
    const slots = e.talk.querySelector('.talk-slots');
    if (slots.childElementCount !== len) slots.replaceChildren(...Array.from({ length: len }, () => h('span', { class: 'slot' })));
    [...slots.children].forEach((d, i) => {
      const c = this.got[i];
      const done = i < pos || full;
      d.classList.toggle('on', done);
      d.classList.toggle('next', !full && i === pos);
      const want = done && c != null ? String(c) : '';
      if (d.dataset.c !== want) {
        d.dataset.c = want;
        d.innerHTML = want ? symbolSvg(COLOR[c].symbol, COLOR[c].ink) : '';
      }
      d.style.setProperty('--c', c != null ? COLOR[c].hex : '');
    });
    if (live) {
      // Backwards rounds count down (#5, #4, …) so the Watcher knows which shown color to say.
      setText(e.talk.querySelector('.talk-next'), pos >= len ? 'ALL DONE!' : `NEXT: COLOR #${t.rev ? len - pos : pos + 1} OF ${len}`);
      setText(e.replayBtn.querySelector('.rp-s'), t.replaysLeft > 0 ? `${t.replaysLeft} left · costs points` : 'none left');
      e.replayBtn.disabled = t.replaysLeft <= 0;
      const next = this.team[(t.stage + 1) % Math.max(1, this.team.length)];
      setText(e.between.querySelector('.bt-big'), this.doneWord || 'NAILED IT!');
      setText(e.between.querySelector('.bt-sub'), solo || this.team.length < 2 ? 'NEXT ONE!' : next === me ? 'NOW YOU WATCH' : 'NOW YOU TAP');
      e.between.dataset.next = next === me ? 'inst' : 'ex';
    }
    // pre-GO picture: an eye if you watch first, a big button if you tap first
    const watchFirst = solo || watcher === me;
    const ico = watchFirst ? 'eye' : 'tap';
    if (e.pre.dataset.ico !== ico) {
      e.pre.dataset.ico = ico;
      e.pre.querySelector('.pre-ico').innerHTML = watchFirst ? EYE : TAP;
    }
    // board (other teams' progress, public)
    if (this.snap?.board) {
      const rows = this.snap.board
        .map(([key, done, sc], i) => ({ key, done, score: sc, ids: this.teams[i] || [] }))
        .sort((a, b) => b.score - a.score);
      e.board.replaceChildren(
        h('li', { class: 'sb-head' }, h('span', { text: 'Teams' }), h('span', { text: 'done' }), h('span', { text: 'pts' })),
        ...rows.map((r) => h('li', { class: r.ids.includes(me) ? 'me' : '' }, h('span', { class: 'bd-n', text: r.ids.map((id) => this.nm(id)).join(' & ') }), h('span', { class: 'bd-d', text: `${r.done} ✓` }), h('span', { class: 'bd-s', text: r.score.toLocaleString('en-US') }))),
      );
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
      const prev = this.mode;
      this.mode = mode;
      e.view.dataset.mode = mode;
      e.hud.dataset.mode = mode;
      this.fieldView.locked = mode !== 'pad';
      this.fit();
      this.onMode(mode, prev);
    }
    // the big "do this now" line
    const [big, small] = this.promptFor(mode, t, gt);
    if (e.doBig.textContent !== big) {
      e.doBig.textContent = big;
      // long names: shrink rather than wrap, so the pad keeps its room
      e.doBig.classList.toggle('long', big.length > 16 && big.length <= 22);
      e.doBig.classList.toggle('longer', big.length > 22);
      e.doLine.classList.remove('new');
      void e.doLine.offsetWidth;
      e.doLine.classList.add('new');
    }
    setText(e.doSub, small);
    e.doLine.dataset.tone = mode === 'pad' && t && gt < t.freezeUntil ? 'bad' : mode === 'talk' && this.lastWrong && performance.now() - this.lastWrong.at < 1800 ? 'bad' : mode;
    // monitor: the private color screen
    if (mode === 'monitor' && t) {
      const replaying = gt < t.replayUntil;
      const start = replaying ? t.replayUntil - showDurationMs(t.len) : t.stT;
      const seq = this.seq;
      const scr = e.monitor.querySelector('.mon-screen');
      if (!seq) {
        if (this.lastShowKey !== 'wait') {
          this.lastShowKey = 'wait';
          scr.classList.remove('lit');
          setText(e.monitor.querySelector('.mon-label'), 'GET READY…');
        }
      } else {
        const into = gt - start;
        const { i, c } = showColorAt(seq, into);
        const key = `${i}:${c}:${into < 0 ? 'r' : 'w'}`;
        if (key !== this.lastShowKey) {
          this.lastShowKey = key;
          const sym = e.monitor.querySelector('.mon-sym');
          if (c >= 0) {
            const col = COLOR[c];
            scr.style.setProperty('--c', col.hex);
            scr.style.setProperty('--ink', col.ink);
            sym.innerHTML = symbolSvg(col.symbol, col.ink);
            setText(e.monitor.querySelector('.mon-num'), String(col.n));
            setText(e.monitor.querySelector('.mon-name'), SAY[c]);
            scr.classList.add('lit');
            scr.classList.remove('pop');
            void scr.offsetWidth;
            scr.classList.add('pop');
            sfx.note(c);
          } else {
            scr.classList.remove('lit');
            sym.innerHTML = '';
            setText(e.monitor.querySelector('.mon-num'), '');
            setText(e.monitor.querySelector('.mon-name'), '');
            setText(e.monitor.querySelector('.mon-label'), i < 0 ? (into < 0 ? 'GET READY…' : replaying ? 'AGAIN!' : 'WATCH!') : i >= seq.length ? 'NOW SHOUT!' : '');
          }
          setText(e.monitor.querySelector('.mon-step'), i >= 0 && i < seq.length ? `${i + 1} of ${seq.length}` : `${seq.length} colors`);
        }
      }
    } else if (this.mode !== 'monitor' && this.seq && t && t.st !== 'show' && gt >= t.replayUntil) {
      // the colors are gone once the show ends; memory only from here
      this.seq = null;
      this.lastShowKey = null;
    }
    // freeze after a wrong press
    const frozen = Boolean(t && mode === 'pad' && gt < t.freezeUntil);
    if (frozen !== (e.view.dataset.frozen === '')) {
      if (frozen) e.view.dataset.frozen = '';
      else delete e.view.dataset.frozen;
    }
    if (frozen) {
      e.freeze.style.display = '';
      const k = Math.min(1, (t.freezeUntil - gt) / SIGNAL.freezeMs);
      e.freeze.querySelector('circle').style.strokeDashoffset = String(100 - k * 100);
      this.fieldView.locked = true;
    } else {
      e.freeze.style.display = 'none';
      if (mode === 'pad') this.fieldView.locked = false;
    }
    // the Watcher sees the last wrong press for a moment, so they can correct it
    const tw = e.talk.querySelector('.talk-wrong');
    if (this.lastWrong && performance.now() - this.lastWrong.at < 1800) {
      const col = COLOR[this.lastWrong.c];
      if (tw.dataset.c !== String(col.id)) {
        tw.dataset.c = String(col.id);
        tw.innerHTML = `${symbolSvg(col.symbol, col.hex)}<span>Not ${SAY[col.id]}!</span>`;
      }
      tw.style.display = '';
    } else {
      tw.style.display = 'none';
      tw.dataset.c = '';
    }
  }

  dispose() {
    this.offFrame?.();
    this.ro?.disconnect();
    window.removeEventListener('keydown', this.onKey);
    window.removeEventListener('resize', this.onResize);
    for (const tm of this.timers.values()) clearTimeout(tm);
    clearTimeout(this.popT);
    this.app.stage.setFocus(null);
  }
}

// ───── how-to practice: your partner shouts a color, you tap it ─────
export function signalPractice(app) {
  const pc = app.device === 'pc';
  const targets = [0, 3, 1]; // RED, BLUE, YELLOW
  let k = 0;
  const say = h('p', { class: 'sp-say' });
  const fv = new FieldView({ small: true, onPress: (c) => hit(c) });
  fv.locked = false;
  // A wide, short tray so the whole practice fits on the how-to card above READY.
  const field = new ButtonField(1234, 0.07);
  field.w = 2.5;
  field.h = 0.82;
  field.r = 0.19;
  field.b.forEach((p, i) => {
    p.x = ((i % 3) + 0.5) * (field.w / 3);
    p.y = (Math.floor(i / 3) + 0.5) * (field.h / 2);
  });
  fv.setField(field);
  function hit(c) {
    if (k >= targets.length) return;
    if (c === targets[k]) {
      fv.flash(c, 'ok');
      fv.floatAt(c, pick(YES), 'ok');
      sfx.good(k);
      haptic(10);
      k++;
      app.stage.express(app.s.you, 'happy', 0.8);
      if (k >= targets.length) setTimeout(() => sfx.ding(), 120);
    } else {
      fv.flash(c, 'bad');
      fv.floatAt(c, `${SAY[c]}?`, 'bad');
      sfx.buzz();
      haptic([30, 20, 30]);
    }
    paint();
  }
  const onKey = (e) => {
    if (!/^[1-6]$/.test(e.key) || e.repeat || ['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)) return;
    const c = COLOR.find((x) => x.n === Number(e.key));
    if (!c || !el.isConnected) return;
    fv.flash(c.id, 'press');
    hit(c.id);
  };
  window.addEventListener('keydown', onKey);
  const box = h('div', { class: 'sp-box' }, fv.el);
  const el = h('div', { class: 'practice sig-practice' }, h('p', { class: 'eyebrow', text: 'Try it' }), say, box);
  function paint() {
    if (k >= targets.length) say.innerHTML = '<b>That’s it!</b> Then you swap and SHOUT.';
    else {
      const c = COLOR[targets[k]];
      say.innerHTML = `They shout <b class="sp-word" style="--c:${c.hex}">“${SAY[c.id]}!”</b> <span>${pc ? `click it or press ${c.n}` : 'tap it!'}</span> <span class="sp-n">${k + 1}/${targets.length}</span>`;
    }
  }
  paint();
  const t0 = performance.now();
  const off = onFrame(() => {
    field.advanceTo((performance.now() - t0) / 1000);
    fv.place();
  });
  const doFit = () => fv.fit(Math.min(box.clientWidth || 300, 380), pc ? 130 : 108);
  requestAnimationFrame(doFit);
  setTimeout(doFit, 350);
  return {
    el,
    dispose() {
      off();
      window.removeEventListener('keydown', onKey);
    },
  };
}
