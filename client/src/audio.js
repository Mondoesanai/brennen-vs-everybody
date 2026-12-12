// Sound. Real recorded samples from /audio/manifest.json (licensed, logged in
// SFX_CACHE), with the old synthesized blips as a fallback until they load.
//
// Two kinds of sound:
//  - personal feedback (taps, dings, buzzers) plays on every phone, for its owner;
//  - the show (music, crowd, airhorns) plays on ONE device, the "speaker":
//    the host's screen by default, switchable per device in Settings. Ten phones
//    playing the same song a beat apart would be noise, not a show.
// Nothing plays until the first user gesture, and mute is one tap away.

let ctx = null;
let master = null;
let sfxBus = null;
let musicBus = null;
let muted = localStorage.getItem('bve_muted') === '1';
let noiseBuf = null;

// Measured: music files sit near -16 LUFS; at 0.6 x their manifest gain the
// loops land around -25 LUFS, about 6 dB under the crowd sounds.
const MUSIC_LEVEL = 0.6;
let kit = null; // the manifest
let kitLoading = null;
const bufs = new Map(); // key -> AudioBuffer
const pending = new Map(); // key -> Promise

// ───── speaker role ─────
let speakerMode = localStorage.getItem('bve_speaker') || 'auto'; // auto | on | off
let hostHint = false;
export function setHostHint(v) {
  if (hostHint === !!v) return;
  hostHint = !!v;
  music.refresh();
}
export function isSpeaker() {
  return speakerMode === 'on' || (speakerMode === 'auto' && hostHint);
}
export function setSpeaker(on) {
  speakerMode = on ? 'on' : 'off';
  localStorage.setItem('bve_speaker', speakerMode);
  music.refresh();
}

export function unlockAudio() {
  if (ctx) {
    if (ctx.state === 'suspended') ctx.resume();
    return;
  }
  try {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.8;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -12;
    comp.ratio.value = 4;
    master.connect(comp).connect(ctx.destination);
    sfxBus = ctx.createGain();
    sfxBus.gain.value = 0.9;
    sfxBus.connect(master);
    musicBus = ctx.createGain();
    musicBus.gain.value = MUSIC_LEVEL;
    musicBus.connect(master);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 1, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    loadKit();
  } catch {
    ctx = null;
  }
}

function loadKit() {
  if (kitLoading) return kitLoading;
  kitLoading = fetch('/audio/manifest.json', { cache: 'no-cache' })
    .then((r) => (r.ok ? r.json() : null))
    .then((m) => {
      kit = m;
      if (!m) return;
      // effects are small: fetch them all now, a few at a time
      const keys = Object.keys(m.sfx || {});
      let i = 0;
      const next = () => (i < keys.length ? loadBuf('sfx', keys[i++]).finally(next) : null);
      for (let k = 0; k < 4; k++) next();
      music.refresh();
    })
    .catch(() => {});
  return kitLoading;
}

function decode(ab) {
  return new Promise((res, rej) => {
    const p = ctx.decodeAudioData(ab, res, rej);
    if (p && p.then) p.then(res, rej);
  });
}

function loadBuf(kind, key) {
  const id = `${kind}:${key}`;
  if (bufs.has(id)) return Promise.resolve(bufs.get(id));
  if (pending.has(id)) return pending.get(id);
  const entry = kit?.[kind]?.[key];
  if (!entry || !ctx) return Promise.resolve(null);
  const p = fetch(`/audio/${entry.file}`)
    .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error('missing'))))
    .then(decode)
    .then((b) => {
      bufs.set(id, b);
      return b;
    })
    .catch(() => null)
    .finally(() => pending.delete(id));
  pending.set(id, p);
  return p;
}

/** Who made the music and sounds (from the manifest), for the credits. */
export async function soundCredits() {
  if (!kit) {
    try {
      const r = await fetch('/audio/manifest.json', { cache: 'no-cache' });
      if (r.ok) return (await r.json()).credits || [];
    } catch {}
    return [];
  }
  return kit.credits || [];
}

/** True once the browser lets this page make sound (after a click/tap). */
export function audioReady() {
  return Boolean(ctx && ctx.state === 'running');
}

export function isMuted() {
  return muted;
}

export function setMuted(m) {
  muted = m;
  localStorage.setItem('bve_muted', m ? '1' : '0');
  if (master) master.gain.setTargetAtTime(m ? 0 : 0.8, ctx.currentTime, 0.02);
  if (m && window.speechSynthesis) speechSynthesis.cancel();
}

/** Play a sample now. Returns false when it is not loaded (caller falls back). */
function sample(key, { rate = 1, gain = 1, at = 0, pan = 0, dur = 0 } = {}) {
  if (!ctx || muted) return true; // muted counts as handled: no fallback either
  const b = bufs.get(`sfx:${key}`);
  if (!b) return false;
  const t0 = ctx.currentTime + at;
  const s = ctx.createBufferSource();
  s.buffer = b;
  s.playbackRate.value = rate;
  const g = ctx.createGain();
  const vol = (kit.sfx[key].gain ?? 1) * gain;
  g.gain.value = vol;
  if (dur) {
    // cut a long sample short (one tick of a tick-tock) without a click
    g.gain.setValueAtTime(vol, t0 + Math.max(0, dur - 0.06));
    g.gain.linearRampToValueAtTime(0, t0 + dur);
  }
  let tail = g;
  if (pan && ctx.createStereoPanner) {
    const p = ctx.createStereoPanner();
    p.pan.value = pan;
    g.connect(p);
    tail = p;
  }
  s.connect(g);
  tail.connect(sfxBus);
  s.start(t0);
  if (dur) s.stop(t0 + dur + 0.02);
  return true;
}

function tone({ f = 440, f2 = null, type = 'sine', dur = 0.12, vol = 0.3, attack = 0.005, at = 0, detune = 0 }) {
  if (!ctx || muted) return;
  const t0 = ctx.currentTime + at;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f, t0);
  if (f2) o.frequency.exponentialRampToValueAtTime(Math.max(20, f2), t0 + dur);
  o.detune.value = detune;
  g.gain.setValueAtTime(0, t0);
  g.gain.linearRampToValueAtTime(vol, t0 + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g).connect(sfxBus);
  o.start(t0);
  o.stop(t0 + dur + 0.02);
}

function noise({ dur = 0.2, vol = 0.2, f = 1200, q = 0.8, type = 'bandpass', at = 0, f2 = null }) {
  if (!ctx || muted || !noiseBuf) return;
  const t0 = ctx.currentTime + at;
  const s = ctx.createBufferSource();
  s.buffer = noiseBuf;
  const fl = ctx.createBiquadFilter();
  fl.type = type;
  fl.frequency.setValueAtTime(f, t0);
  if (f2) fl.frequency.exponentialRampToValueAtTime(f2, t0 + dur);
  fl.Q.value = q;
  const g = ctx.createGain();
  g.gain.setValueAtTime(vol, t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  s.connect(fl).connect(g).connect(sfxBus);
  s.start(t0);
  s.stop(t0 + dur + 0.05);
}

const jitter = (amt = 0.06) => 1 + (Math.random() * 2 - 1) * amt;

// The old synth voices, kept as the fallback.
const synth = {
  tap: () => tone({ f: 520 + Math.random() * 60, f2: 300, type: 'triangle', dur: 0.06, vol: 0.18 }),
  click: () => tone({ f: 900, f2: 600, type: 'square', dur: 0.03, vol: 0.06 }),
  pop: () => tone({ f: 380, f2: 900, type: 'sine', dur: 0.09, vol: 0.25 }),
  boing: () => tone({ f: 180, f2: 520, type: 'sine', dur: 0.22, vol: 0.28 }),
  jump: () => tone({ f: 260, f2: 780, type: 'triangle', dur: 0.18, vol: 0.22 }),
  duck: () => noise({ dur: 0.22, vol: 0.18, f: 900, f2: 300, q: 1.2 }),
  thud: () => {
    tone({ f: 120, f2: 50, type: 'sine', dur: 0.25, vol: 0.45 });
    noise({ dur: 0.12, vol: 0.18, f: 400, q: 0.6, type: 'lowpass' });
  },
  bonk: () => {
    tone({ f: 840, f2: 610, type: 'square', dur: 0.09, vol: 0.12 });
    tone({ f: 1260, f2: 900, type: 'sine', dur: 0.4, vol: 0.12, at: 0.01 });
  },
  buzz: () => {
    tone({ f: 140, type: 'sawtooth', dur: 0.28, vol: 0.18 });
    tone({ f: 147, type: 'sawtooth', dur: 0.28, vol: 0.14 });
  },
  ding: () => {
    tone({ f: 1046, type: 'sine', dur: 0.5, vol: 0.2 });
    tone({ f: 1568, type: 'sine', dur: 0.4, vol: 0.1, at: 0.02 });
  },
  good: (n = 0) => tone({ f: 523 * Math.pow(1.122, n), type: 'triangle', dur: 0.16, vol: 0.2 }),
  whoosh: () => noise({ dur: 0.35, vol: 0.22, f: 400, f2: 3000, q: 0.7 }),
  swoosh: () => noise({ dur: 0.25, vol: 0.18, f: 3000, f2: 500, q: 0.9 }),
  count: () => tone({ f: 660, type: 'square', dur: 0.12, vol: 0.12 }),
  go: () => {
    tone({ f: 880, type: 'square', dur: 0.32, vol: 0.14 });
    tone({ f: 1320, type: 'triangle', dur: 0.36, vol: 0.12 });
  },
  fanfare: () => {
    [523, 659, 784, 1046].forEach((f, i) => tone({ f, type: 'triangle', dur: 0.3, vol: 0.16, at: i * 0.09 }));
    tone({ f: 1046, type: 'sawtooth', dur: 0.6, vol: 0.06, at: 0.36 });
  },
  sad: () => [392, 370, 349, 330].forEach((f, i) => tone({ f, type: 'triangle', dur: 0.35, vol: 0.12, at: i * 0.18 })),
  glitch: () => {
    for (let i = 0; i < 5; i++) tone({ f: 200 + Math.random() * 1600, type: 'square', dur: 0.04, vol: 0.06, at: i * 0.05 });
    noise({ dur: 0.3, vol: 0.12, f: 2500, q: 3 });
  },
  cash: () => {
    tone({ f: 1318, type: 'square', dur: 0.08, vol: 0.08 });
    tone({ f: 1760, type: 'square', dur: 0.25, vol: 0.08, at: 0.08 });
    noise({ dur: 0.15, vol: 0.08, f: 6000, q: 2, at: 0.05 });
  },
  crowd: (big = false) => {
    noise({ dur: big ? 1.4 : 0.8, vol: big ? 0.16 : 0.1, f: 1100, q: 0.4 });
    noise({ dur: big ? 1.2 : 0.7, vol: big ? 0.1 : 0.06, f: 2400, q: 0.5, at: 0.05 });
  },
  latch: () => {
    tone({ f: 300, f2: 180, type: 'square', dur: 0.05, vol: 0.12 });
    tone({ f: 900, f2: 1400, type: 'triangle', dur: 0.08, vol: 0.12, at: 0.05 });
  },
  zap: () => tone({ f: 1400, f2: 180, type: 'sawtooth', dur: 0.2, vol: 0.1 }),
  honk: () => {
    tone({ f: 330, type: 'sawtooth', dur: 0.18, vol: 0.12 });
    tone({ f: 340, type: 'square', dur: 0.18, vol: 0.06 });
  },
};

/** First sample key that is loaded wins; otherwise the synth fallback. */
const play = (keys, fb, opts) => (o) => {
  for (const k of [].concat(keys)) if (sample(k, { ...opts, ...o })) return;
  fb?.();
};

// The show: crowd + stingers, speaker device only, rate-limited per key so ten
// people mashing 😂 sounds like an audience, not a glitch.
const lastShow = new Map();
let showVoices = 0;
function show(key, { gap = 1.2, gain = 1, rate = 1, at = 0, dur: cut = 0 } = {}) {
  if (!isSpeaker() || !ctx || muted) return;
  const now = performance.now();
  if (now - (lastShow.get(key) || 0) < gap * 1000) return;
  if (showVoices >= 3) return;
  if (!sample(key, { gain, rate, at, dur: cut })) return;
  lastShow.set(key, now);
  showVoices++;
  const dur = (cut || (kit?.sfx?.[key]?.dur || 2) / rate) + at;
  setTimeout(() => showVoices--, dur * 1000);
}

export const sfx = {
  // personal feedback: every device
  tap: () => (sample('click', { rate: jitter(0.12) * 1.15, gain: 0.7 }) ? null : synth.tap()),
  click: play('click', synth.click),
  pop: (o) => play('pop', synth.pop)({ rate: jitter(0.08), ...o }),
  boing: play('boing', synth.boing),
  jump: play(['slide_up', 'boing'], synth.jump, { gain: 0.7 }),
  duck: play('whoosh', synth.duck, { rate: 0.8, gain: 0.7 }),
  thud: play(['bonk', 'crash'], synth.thud),
  bonk: play('bonk', synth.bonk),
  splat: play(['splat', 'bonk'], synth.thud),
  squeak: play(['squeak', 'pop'], synth.pop),
  crash: play(['crash', 'bonk'], synth.thud),
  buzz: play('wrong_buzzer', synth.buzz, { gain: 0.8 }),
  ding: play('correct_ding', synth.ding),
  // rising coins: each step up a semitone, so a streak sounds like a streak
  good: (n = 0) => (sample('coin', { rate: Math.pow(1.0595, Math.min(12, n)) }) ? null : synth.good(n)),
  // One pentatonic note per signal color: the sequence can be heard as well as seen.
  note: (i) => {
    const f = [392, 440, 523, 587, 659, 784][i] || 440;
    tone({ f, type: 'triangle', dur: 0.38, vol: 0.16, attack: 0.01 });
    tone({ f: f * 2, type: 'sine', dur: 0.2, vol: 0.05 });
  },
  whoosh: play('whoosh', synth.whoosh),
  swoosh: play('whoosh', synth.swoosh, { rate: 1.35, gain: 0.8 }),
  count: play('countdown_beep', synth.count),
  go: play('go_horn', synth.go),
  fanfare: play('fanfare_short', synth.fanfare),
  sad: play('sad_trombone', synth.sad),
  glitch: play('record_scratch', synth.glitch),
  cash: play('cash_register', synth.cash),
  latch: play('pop', synth.latch, { rate: 0.75 }),
  zap: play('whoosh', synth.zap, { rate: 1.6, gain: 0.7 }),
  honk: play(['squeak', 'boing'], synth.honk),
  slideUp: play(['slide_up', 'boing'], synth.jump),
  slideDown: play(['slide_down'], synth.sad),
  tick: play('tick_tock', null, { gain: 0.6, dur: 0.5 }),
  whistle: play('whistle', synth.go),
  rimshot: play('rimshot', null),
  // crowd noise from the old API: now a real audience on the speaker device
  crowd: (big = false) => {
    if (isSpeaker() && sample(big ? 'cheer_crowd' : 'applause_small', { gain: big ? 0.9 : 0.7 })) return;
    if (!kit) synth.crowd(big);
  },
};

/** The audience. Speaker device only; silent elsewhere. */
export const crowd = {
  laugh: (o) => show('laugh_crowd', o),
  ooh: (o) => show('ooh_crowd', o),
  aww: (o) => show('aww_crowd', o),
  cheer: (o) => show('cheer_crowd', o),
  applause: (big = false, o) => show(big ? 'applause_big' : 'applause_small', o),
  boo: (o) => show('boo_crowd', o),
  yay: (o) => show('yay_kids', o),
  airhorn: (o) => show('airhorn', { gap: 0.6, ...o }),
  drumroll: (o) => show('drumroll', { gap: 2, ...o }),
  sting: (o) => show('suspense_sting', o),
  gong: (o) => show('gong', o),
  rimshot: (o) => show('rimshot', o),
  scratch: (o) => show('record_scratch', o),
  sad: (o) => show('sad_trombone', { gap: 3, ...o }),
  fanfare: (o) => show('fanfare_short', o),
  tick: (o) => show('tick_tock', { gap: 0.9, gain: 0.7, dur: 0.5, ...o }),
};

// ───── music director ─────
// One cue at a time, crossfaded. `want` is what the show calls for; it plays
// only on the speaker device. hurry() speeds it up for the last seconds.
export const music = {
  want: null,
  cur: null, // { key, src, gain }
  rate: 1,
  set(key) {
    this.want = key || null;
    this.refresh();
  },
  refresh() {
    if (!ctx || !musicBus) return;
    const key = isSpeaker() && !muted ? this.want : null;
    if ((this.cur?.key || null) === key) return;
    if (!key) return this.fadeOut();
    if (!kit) return; // retried when the manifest lands
    loadBuf('music', key).then((b) => {
      if (!b) return;
      const still = isSpeaker() && !muted ? this.want : null;
      if (still !== key || this.cur?.key === key) return;
      this.fadeOut(0.8);
      const src = ctx.createBufferSource();
      src.buffer = b;
      src.loop = true;
      // the manifest's dur is the exact loop length; decoders may pad the tail
      const len = kit.music[key].dur;
      if (len && len < b.duration) {
        src.loopStart = 0;
        src.loopEnd = len;
      }
      src.playbackRate.value = this.rate;
      const gain = ctx.createGain();
      const level = kit.music[key].gain ?? 1;
      gain.gain.setValueAtTime(0.0001, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(level, ctx.currentTime + 0.6);
      src.connect(gain).connect(musicBus);
      src.start();
      this.cur = { key, src, gain };
    });
    // warm the likely next cue
    for (const k of NEXT[key] || []) loadBuf('music', k);
  },
  fadeOut(sec = 0.6) {
    const c = this.cur;
    this.cur = null;
    if (!c || !ctx) return;
    const t = ctx.currentTime;
    c.gain.gain.cancelScheduledValues(t);
    c.gain.gain.setValueAtTime(Math.max(0.0001, c.gain.gain.value), t);
    c.gain.gain.exponentialRampToValueAtTime(0.0001, t + sec);
    c.src.stop(t + sec + 0.05);
  },
  hurry(on) {
    const r = on ? 1.12 : 1;
    if (r === this.rate) return;
    this.rate = r;
    if (this.cur && ctx) this.cur.src.playbackRate.setTargetAtTime(r, ctx.currentTime, 0.25);
  },
  duck(on) {
    if (!musicBus || !ctx) return;
    musicBus.gain.setTargetAtTime(on ? MUSIC_LEVEL * 0.35 : MUSIC_LEVEL, ctx.currentTime, 0.15);
  },
};
const NEXT = { lobby: ['howto'], howto: ['play_a', 'tense'], tense: ['play_a'], play_a: ['results'], play_b: ['results'], play_c: ['results'], results: ['howto'] };

/** Optional spoken narration (host device only). Music ducks under it. */
export function speak(text) {
  if (muted || !window.speechSynthesis) return;
  try {
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.rate = 1.04;
    u.pitch = 0.95;
    u.onstart = () => music.duck(true);
    u.onend = u.onerror = () => music.duck(false);
    speechSynthesis.speak(u);
  } catch {}
}

export function haptic(ms = 12) {
  if (navigator.vibrate) {
    try {
      navigator.vibrate(ms);
    } catch {}
  }
}
