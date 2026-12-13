// App controller: owns client state, routes server phases to screens, swaps
// 3D scenes, and hosts the per-game clients.
import { connect, on, send, net, serverNow } from '../net.js';
import { setScene } from '../render/engine.js';
import { StageScene } from '../render/stage.js';
import { h, toast, setText } from './dom.js';
import { unlockAudio, sfx, speak, haptic, music, crowd, setHostHint } from '../audio.js';
import { SCREENS } from './screens.js';
import { createGameClient } from '../games/index.js';
import { GAMES, sub, HECKLES } from '../../../shared/games.js';
import { TEACH, jobFor } from '../../../shared/teach.js';
import { transitionIn } from './transition.js';

export class App {
  constructor() {
    this.ui = document.getElementById('ui');
    this.overlay = document.getElementById('overlay');
    this.device = detectDevice();
    this.s = null;
    this.preview = null;
    this.joined = false;
    this.route = parseRoute();
    this.draftName = localStorage.getItem('bve_name') || '';
    this.joinError = null;
    this.screenKey = null;
    this.screen = null;
    this.game = null;
    this.stage = new StageScene();
    this.reduced = localStorage.getItem('bve_reduced') === '1' || matchMedia('(prefers-reduced-motion: reduce)').matches;
    document.body.classList.toggle('reduced', this.reduced);
    document.body.classList.toggle('pc', this.device === 'pc');
    document.body.classList.toggle('phone', this.device === 'phone');
    // TV mode: a shared screen that watches without a seat (Jackbox-style)
    this.tv = this.route.tv;
    document.body.classList.toggle('tvmode', this.tv);
    this.lastPhaseKey = null;
    this.giftDone = false;
    this.hype = { key: null, sec: null, banner: false };
  }

  start() {
    setScene(this.stage);
    window.addEventListener('resize', () => requestAnimationFrame(() => this.measureInsets()));
    new ResizeObserver(() => this.measureInsets()).observe(this.ui);
    window.addEventListener('pointerdown', unlockAudio, { capture: true });
    window.addEventListener('keydown', unlockAudio, { capture: true });
    // the music starts with the first tap (browsers block audio before one)
    window.addEventListener('pointerdown', () => this.s && music.set(this.musicFor(this.s)), { capture: true });
    setInterval(() => this.hypeTick(), 200);
    // Hybrid devices: switch control hints to whatever input is actually used.
    window.addEventListener('touchstart', () => this.setDevice('phone'), { passive: true, capture: true });
    window.addEventListener('keydown', (e) => {
      if (['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)) return;
      if (e.key.length === 1 || e.key.startsWith('Arrow') || e.key === ' ') this.setDevice('pc');
    }, { capture: true });
    window.addEventListener('popstate', () => {
      this.route = parseRoute();
      this.render();
    });
    on('status', (st) => {
      this.renderConn();
      if (st === 'open') this.onOpen();
    });
    on('hello', (m) => {
      this.giftDone = m.giftDone;
      this.giftStarName = m.starName;
    });
    on('peek', (m) => this.onPeek(m));
    on('created', (m) => {
      if (this.tv) {
        history.replaceState({}, '', `/r/${m.code}?tv=1`);
        this.route = parseRoute();
        send({ t: 'watch', code: m.code });
        return;
      }
      this.go(`/r/${m.code}`);
      this.preview = m.preview;
      this.isCreator = true;
      this.render();
    });
    on('live', (m) => this.screen?.onLive?.(m.d));
    on('watching', () => {
      this.joined = true;
      this.joinError = null;
      this.render();
    });
    on('joined', (m) => {
      this.joined = true;
      this.joinError = null;
      if (this.route.code !== m.code) this.go(`/r/${m.code}`, true);
    });
    on('joinErr', (m) => {
      this.joinError = m;
      this.joinPending = false;
      if (m.code === 'missing') this.preview = null;
      this.render();
      if (m.code === 'star_taken') send({ t: 'peek', code: this.route.code });
    });
    on('released', (m) => {
      this.joined = false;
      this.s = null;
      this.joinError = { code: 'released', message: m.message };
      this.teardownGame();
      send({ t: 'peek', code: this.route.code });
      this.render();
    });
    on('left', () => {
      this.joined = false;
      this.s = null;
      this.teardownGame();
      this.go('/');
      this.render();
    });
    on('state', (m) => this.onState(m.s));
    on('gi', (m) => this.onGameInit(m));
    on('g', (m) => this.game?.onSnap?.(m.d));
    on('ev', (m) => this.onEvent(m));
    on('err', (m) => toast(m.message, { ms: 3200 }));
    connect(this.device);
    this.render();
  }

  setDevice(d) {
    if (this.device === d) return;
    this.device = d;
    document.body.classList.toggle('pc', d === 'pc');
    document.body.classList.toggle('phone', d === 'phone');
    if (this.joined) send({ t: 'device', device: d });
    this.screen?.onDevice?.(d);
    this.game?.onDevice?.(d);
  }

  onOpen() {
    if (this.tv && this.route.code) send({ t: 'watch', code: this.route.code });
    else if (this.route.code) send({ t: 'peek', code: this.route.code });
    this.render();
  }

  onPeek(m) {
    if (m.missing) {
      this.preview = null;
      this.joinError = { code: 'missing', message: `There's no room called ${m.code}. Check the code with your host.` };
    } else {
      this.preview = m.preview;
      if (this.joinError?.code === 'missing') this.joinError = null;
    }
    this.render();
  }

  go(path, replace = false) {
    if (location.pathname + location.search === path) return;
    const q = new URLSearchParams(location.search);
    const kq = new URLSearchParams();
    for (const k of ['as', 'fx', 'tv']) if (q.get(k)) kq.set(k, q.get(k));
    const keep = kq.toString() ? `?${kq}` : '';
    if (replace) history.replaceState({}, '', path + keep);
    else history.pushState({}, '', path + keep);
    this.route = parseRoute();
  }

  // ───── state helpers ─────
  get me() {
    return this.s?.players.find((p) => p.id === this.s.you) || null;
  }
  get isHost() {
    return this.s && this.s.hostId === this.s.you;
  }
  get isStar() {
    return this.s && this.s.starId === this.s.you;
  }
  get starName() {
    return this.s?.starName || this.preview?.starName || 'Brennan';
  }
  player(id) {
    return this.s?.players.find((p) => p.id === id) || null;
  }
  name(id) {
    return this.player(id)?.name || 'Someone';
  }
  remaining() {
    const e = this.s?.phase?.endsAt;
    return e ? Math.max(0, (e - serverNow()) / 1000) : null;
  }
  sub(text, vars = {}) {
    return sub(text, { star: this.starName, ...vars });
  }
  gameDef() {
    return GAMES[this.s?.match?.game] || null;
  }

  onState(s) {
    const prev = this.s;
    this.s = s;
    document.body.dataset.phase = s?.phase?.name || '';
    this.joined = true;
    this.joinPending = false;
    const phaseKey = `${s.match?.n || 0}:${s.match?.round ?? -1}:${s.phase.name}`;
    if (phaseKey !== this.lastPhaseKey) {
      this.lastPhaseKey = phaseKey;
      this.onPhaseChange(prev, s);
    }
    // one speaker per room: the TV if there is one, otherwise the host
    setHostHint(this.tv || (this.isHost && !s.tv));
    music.set(this.musicFor(s));
    this.stage.setStarName(s.starName);
    this.stage.setPlayers(s.players.filter((p) => !p.waiting || s.phase.name === 'lobby'), s.you);
    this.render();
  }

  onPhaseChange(prev, s) {
    const name = s.phase.name;
    if (['results', 'lobby', 'final'].includes(name)) this.teardownGame();
    if (name === 'intro') {
      transitionIn(this, s);
      sfx.whoosh();
      crowd.drumroll();
      if (s.settings.narration && this.isHost && s.phase.line) setTimeout(() => speak(s.phase.line), 1800);
    }
    if (name === 'reveal') crowd.sting();
    if (name === 'play') {
      crowd.airhorn();
      setTimeout(() => crowd.cheer({ gain: 0.55 }), 250);
    }
    // The job card: your role in huge type for the 3-2-1, gone shortly after GO.
    if (name === 'countdown') this.showJob();
    else if (name === 'play') this.hideJob(this.jobEl?.classList.contains('on') ? 1200 : 0); // it had the whole countdown; get out of the way fast
    else this.hideJob(0);
    // every phone but the star's buzzes, real offer or decoy: the buzz can't give anyone away
    if (name === 'offer' && !this.tv && !this.isStar) {
      sfx.glitch();
      haptic([20, 40, 20]);
    }
    if (name === 'results') {
      // the results screen runs its own drumroll and stamp
      if (s.settings.narration && this.isHost && s.result?.receipts?.[0]) setTimeout(() => speak(s.result.receipts[0].text), 3600);
    }
    if (name === 'gift') sfx.ding();
    // stage choreography per phase
    const st = this.stage;
    if (name === 'pairing') st.setGroups(null);
    if (name === 'lobby' || name === 'intro' || name === 'howto') {
      st.setGroups(null);
      st.all('idle');
    }
  }

  // ───── music + hype ─────
  musicFor(s) {
    const p = s.phase.name;
    const g = s.match?.game;
    if (p === 'lobby') return 'lobby';
    if (p === 'howto' || p === 'pairing') return 'howto';
    if (p === 'producer' || p === 'offer' || p === 'booth') return 'tense';
    if (p === 'play') {
      if (g === 'trust') return 'tense';
      return ['play_a', 'play_b', 'play_c'][(s.match?.round || 0) % 3];
    }
    if (p === 'results') return 'results';
    if (p === 'final') return 'final';
    return null; // intro, reveal, countdown, gift: silence makes the moment
  }

  /** The last ten seconds of a game: faster music, a clock, a banner. */
  hypeTick() {
    const s = this.s;
    const over = document.querySelector('.ar-hud.over'); // arena K.O.: the round is already decided
    const left = s?.phase?.name === 'play' && s.match?.game !== 'trust' && !over ? this.remaining() : null;
    const key = `${s?.match?.n}:${s?.match?.round}`;
    if (this.hype.key !== key) this.hype = { key, sec: null, banner: false };
    if (left == null || left <= 0 || left > 10.05) {
      music.hurry(false);
      return;
    }
    music.hurry(true);
    const sec = Math.ceil(left);
    if (sec !== this.hype.sec) {
      this.hype.sec = sec;
      crowd.tick();
      if (sec <= 3) haptic(15);
    }
    if (!this.hype.banner) {
      this.hype.banner = true;
      const b = h('div', { class: 'hurry', role: 'status' }, h('span', { class: 'display', text: 'LAST 10 SECONDS!' }));
      document.body.appendChild(b);
      setTimeout(() => b.remove(), 2400);
      crowd.ooh({ gain: 0.7 });
    }
  }

  // ───── the 3-2-1 job card ─────
  jobCard() {
    if (!this.jobEl) {
      this.jobEl = h('div', { class: 'jobcard', role: 'status' }, h('p', { class: 'jc-eye', text: 'YOUR JOB' }), h('p', { class: 'jc-big display' }), h('p', { class: 'jc-small' }), h('p', { class: 'jc-team' }));
      document.body.appendChild(this.jobEl);
    }
    return this.jobEl;
  }

  paintJob() {
    const s = this.s;
    const gid = s?.match?.game;
    const t = TEACH[gid];
    if (!t) return false;
    let role = this.game?.jobRole?.() || 'all';
    if (role === 'all' && this.isStar && t.jobs?.star) role = 'star';
    const j = jobFor(gid, role, this.device === 'pc');
    // a game can say who "your partner" is for this job (trios: not the whole group)
    const vars = this.game?.jobVars?.() || {};
    const partner = vars.partner || (s.match.myGroup || []).filter((id) => id !== s.you).map((id) => this.name(id)).join(' & ') || 'your partner';
    // whoever goes first in the group (the team's first watcher, in Signal)
    const lead = (s.match.myGroup || [])[0];
    const watcher = lead && lead !== s.you ? this.name(lead) : partner;
    const el = this.jobCard();
    setText(el.querySelector('.jc-big'), this.sub(j.big, { partner, watcher }));
    setText(el.querySelector('.jc-small'), this.sub(j.small || '', { partner, watcher }));
    // say out loud who you're with (or against) this round
    const gd = GAMES[gid];
    const mates = (s.match.myGroup || []).filter((id) => id !== s.you).map((id) => this.name(id).toUpperCase());
    setText(el.querySelector('.jc-team'), !gd?.pairing || !s.match.myGroup ? '' : !mates.length ? 'NO PARTNER THIS TIME. YOU’RE SOLO.' : gd.reveal ? `YOUR RIVAL: ${mates.join(' & ')}` : `YOUR TEAM: YOU + ${mates.join(' + ')}`);
    el.dataset.role = role;
    return true;
  }

  showJob() {
    if (this.tv || !this.paintJob()) return;
    const el = this.jobCard();
    clearTimeout(this.jobHideT);
    el.classList.remove('out');
    el.classList.add('on');
    clearInterval(this.jobT);
    // roles can arrive a beat after the countdown starts; keep the card in step
    this.jobT = setInterval(() => this.paintJob(), 300);
  }

  hideJob(delay = 0) {
    clearTimeout(this.jobHideT);
    this.jobHideT = setTimeout(() => {
      clearInterval(this.jobT);
      if (this.jobEl?.classList.contains('on')) {
        this.jobEl.classList.add('out');
        this.jobEl.classList.remove('on');
      }
    }, delay);
  }

  onGameInit(m) {
    if (!this.game || this.game.id !== m.game) {
      this.teardownGame();
      this.game = createGameClient(m.game, this);
    }
    this.game.onInit(m.d);
    if (this.screenKey === 'equip' && this.game.equipScreen && !this.screen?.isEquip) this.screenKey = null;
    this.render();
  }

  teardownGame() {
    if (this.game) {
      this.game.dispose?.();
      this.game = null;
      setScene(this.stage);
    }
  }

  onEvent(m) {
    const s = this.s;
    switch (m.e) {
      case 'joined':
        if (m.star && s && m.id !== s.you) {
          toast(`${(this.starName || 'BRENNAN').toUpperCase()} HAS ARRIVED`, { ms: 2600 });
          sfx.fanfare();
          crowd.cheer();
        } else {
          sfx.pop();
          // everyone else gets a little roast on the way in (lobby only)
          if (s && m.id !== s.you && s.phase?.name === 'lobby') {
            const S = this.starName;
            setTimeout(() => {
              const n = this.name(m.id);
              if (!this.player(m.id)) return;
              const lines = [`${n} is here. ${S} looks worried.`, `${n} has entered the building. Hide the snacks.`, `${n} joined. ${S} is pretending not to care.`, `${n} is here to ruin ${S}'s night.`, `${n} showed up. Bold.`, `${n} has arrived. Respectfully: oh no.`];
              toast(lines[(this.joinRoast = (this.joinRoast || 0) + 1) % lines.length], { ms: 2400 });
              crowd.applause(false);
            }, 350);
          }
        }
        break;
      case 'paired': {
        const [a, b] = m.ids;
        sfx.pop();
        if (s && m.ids.includes(s.you)) haptic(25);
        this.stage.act(a, 'fistbump');
        this.stage.act(b, 'fistbump');
        setTimeout(() => {
          this.stage.act(a, 'idle');
          this.stage.act(b, 'idle');
        }, 1100);
        this.screen?.onEvent?.(m);
        break;
      }
      case 'requested':
        haptic(15);
        sfx.click();
        this.screen?.onEvent?.(m);
        break;
      case 'groups':
        this.stage.setGroups(m.groups);
        break;
      case 'excuse': {
        // a speech bubble for the whole room; the crowd is not convinced
        const bub = document.createElement('div');
        bub.className = 'excuse-bubble';
        const who = document.createElement('span');
        who.className = 'eb-who';
        who.textContent = `${this.starName.toUpperCase()}’S EXCUSE`;
        const txt = document.createElement('span');
        txt.className = 'eb-txt display';
        txt.textContent = `“${m.text}”`;
        bub.append(who, txt);
        // never on top of the dead-last banner: wait for it to leave
        const wait = document.querySelector('.dead-last') ? 2600 : 0;
        setTimeout(() => {
          document.body.appendChild(bub);
          setTimeout(() => bub.remove(), 3500);
          crowd.boo({ gain: 0.9 });
          setTimeout(() => crowd.laugh(), 600);
        }, wait);
        this.stage.express(m.id, 'smug', 2.5);
        break;
      }
      case 'pledge':
        toast(`${this.name(m.id)}: “${m.text}”`, { ms: 2400 });
        // "no comment" is the funniest possible answer; the room reacts
        if (m.text === 'NO COMMENT') crowd.ooh();
        this.stage.express(m.id, m.text === 'NO COMMENT' ? 'smug' : 'happy', 2);
        break;
      case 'heckle': {
        const line = HECKLES[m.i];
        if (!line) break;
        toast(`${this.name(m.id)}: “${this.sub(line)}”`, { ms: 2600 });
        sfx.pop?.();
        if (this.isStar) haptic([12, 40, 12]);
        this.stage.express(m.id, 'smug', 1.8);
        this.stage.act?.(m.id, 'victory');
        clearTimeout(this.heckleT?.[m.id]);
        (this.heckleT ??= {})[m.id] = setTimeout(() => this.stage.act?.(m.id, 'idle'), 1600);
        break;
      }
      case 'react':
        this.screen?.onReact?.(m);
        // reactions are the audience: the speaker device plays the room
        ({ laugh: () => crowd.laugh(), shock: () => crowd.ooh(), eyeroll: () => crowd.boo({ gain: 0.8 }), clap: () => crowd.applause(false), sus: () => crowd.sting({ gain: 0.8 }) })[m.r]?.();
        this.stage.express(m.id, { laugh: 'joy', shock: 'surprised', eyeroll: 'smug', clap: 'happy', sus: 'guilty' }[m.r] || 'happy', 1.6);
        break;
      case 'host':
        if (s && m.id === s.you) toast('You are the host now.');
        break;
      default:
        this.game?.onEvent?.(m);
        // the TV runs no game module; its screen can still stage the big moments
        this.screen?.onGameEvent?.(m);
    }
  }

  screenFor() {
    if (this.tv) return this.tvScreenFor();
    if (!this.joined || !this.s) {
      if (net.status !== 'open' && !this.preview) return 'boot';
      return this.route.code ? 'join' : 'home';
    }
    const s = this.s;
    const me = this.me;
    if (!me) return this.route.code ? 'join' : 'home';
    const ph = s.phase.name;
    if (ph === 'lobby') return 'lobby';
    if (me.waiting) return 'waiting';
    if (ph === 'countdown' || ph === 'play') return 'play';
    if (ph === 'reveal') return 'reveal';
    return ph;
  }

  tvScreenFor() {
    if (!this.route.code) return net.status === 'open' ? 'tvHome' : 'boot';
    if (!this.joined || !this.s) return this.joinError?.code === 'missing' ? 'tvHome' : 'boot';
    const ph = this.s.phase.name;
    if (ph === 'lobby') return 'tvLobby';
    if (ph === 'howto') return 'tvHowto';
    if (['pairing', 'producer', 'offer', 'booth', 'equip'].includes(ph)) return 'tvWait';
    if (ph === 'countdown' || ph === 'play') return 'tvPlay';
    if (ph === 'reveal') return 'reveal';
    return ph; // intro, results, gift, final: the shared versions work for the TV
  }

  render() {
    const key = this.screenFor();
    if (key !== this.screenKey) {
      const old = this.screen;
      this.screenKey = key;
      const factory = SCREENS[key] || SCREENS.boot;
      this.screen = factory(this);
      const el = this.screen.el;
      el.classList.add('screen', `screen-${key}`);
      if (old) {
        old.el.classList.add('leaving');
        old.unmount?.();
        setTimeout(() => old.el.remove(), 220);
      }
      this.ui.appendChild(el);
      this.screen.mounted?.();
      // Panels slide and fade in; measure again once they have settled so the
      // stage is never framed around a half-arrived panel.
      const settle = () => {
        if (this.screen?.el !== el || this.settleQueued) return;
        this.settleQueued = true;
        requestAnimationFrame(() => {
          this.settleQueued = false;
          if (this.screen?.el === el) this.measureInsets();
        });
      };
      el.addEventListener('animationend', settle);
      el.addEventListener('transitionend', settle);
      setTimeout(() => this.measureInsets(), 560);
      setTimeout(settle, 1400);
    }
    this.screen.update?.();
    this.renderConn();
    this.stage.setFraming(key === 'home' || key === 'join' || key === 'boot' ? 'home' : 'cast');
    if (!this.insetQueued) {
      this.insetQueued = true;
      requestAnimationFrame(() => {
        this.insetQueued = false;
        this.measureInsets();
      });
    }
  }

  /** Frame the 3D stage around whatever panel the current screen shows. */
  measureInsets() {
    const W = window.innerWidth;
    const H = window.innerHeight;
    let right = 0;
    let bottom = 0;
    for (const el of this.screen?.el.querySelectorAll('[data-occlude]') || []) {
      let r = el.getBoundingClientRect();
      // A full-height scroll column occludes only where its content starts.
      if (el.dataset.occlude === 'kids' && el.firstElementChild) {
        const kids = [...el.children].map((k) => k.getBoundingClientRect()).filter((k) => k.width && k.height);
        if (kids.length) {
          const top = Math.max(r.top, Math.min(...kids.map((k) => k.top)));
          const left = Math.min(...kids.map((k) => k.left));
          r = { left, top, width: r.right - left, height: r.bottom - top };
        }
      }
      if (!r.width || !r.height) continue;
      if (r.left > W * 0.4 && r.height > H * 0.35) right = Math.max(right, W - r.left + 16);
      else if (r.top > H * 0.2) bottom = Math.max(bottom, H - r.top + 4);
    }
    let barBottom = 0;
    const bars = [...(this.screen?.el.querySelectorAll('.topbar, [data-topbar]') || [])].filter((b) => b.getBoundingClientRect().height > 2);
    for (const b of bars) barBottom = Math.max(barBottom, Math.round(b.getBoundingClientRect().bottom));
    const top = bars.length ? Math.max(56, barBottom) : 0;
    this.stage.setInsets({ right, bottom, top });
    this.stage.labels.setClip({ top: barBottom + 4, right, bottom });
  }

  renderConn() {
    const c = document.getElementById('conn');
    if (!c) return;
    const bad = net.status === 'reconnecting' || (net.status === 'connecting' && (this.joined || this.preview));
    c.classList.toggle('on', bad);
    if (bad && !c.firstChild) c.appendChild(h('div', { class: 'pill' }, h('span', { class: 'spinner' }), h('span', { text: 'Reconnecting… your seat is saved' })));
  }

  setReduced(on) {
    this.reduced = on;
    localStorage.setItem('bve_reduced', on ? '1' : '0');
    document.body.classList.toggle('reduced', on);
  }
}

function parseRoute() {
  const m = location.pathname.match(/^\/r\/([A-Za-z]{4,6})/);
  const q = new URLSearchParams(location.search);
  return { code: m ? m[1].toUpperCase() : null, path: location.pathname, group: location.pathname === '/new', gift: location.pathname === '/gift' || q.has('gift'), tv: location.pathname === '/tv' || q.has('tv') };
}

function detectDevice() {
  const coarse = matchMedia('(pointer: coarse)').matches;
  const fine = matchMedia('(pointer: fine)').matches;
  if (fine && !coarse) return 'pc';
  if (coarse && !fine) return 'phone';
  return window.innerWidth >= 900 ? 'pc' : 'phone';
}
