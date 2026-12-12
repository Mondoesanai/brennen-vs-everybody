// Synthesized sound effects. Nothing plays until the first user gesture, and
// mute is one tap away. Each phone plays only its own short feedback; spoken
// narration is optional and plays on the host device only.

let ctx = null;
let master = null;
let muted = localStorage.getItem('bve_muted') === '1';
let noiseBuf = null;

export function unlockAudio() {
  if (ctx) {
    if (ctx.state === 'suspended') ctx.resume();
    return;
  }
  try {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.55;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 4;
    master.connect(comp).connect(ctx.destination);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 1, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  } catch {
    ctx = null;
  }
}

export function isMuted() {
  return muted;
}

export function setMuted(m) {
  muted = m;
  localStorage.setItem('bve_muted', m ? '1' : '0');
  if (master) master.gain.setTargetAtTime(m ? 0 : 0.55, ctx.currentTime, 0.02);
  if (m && window.speechSynthesis) speechSynthesis.cancel();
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
  o.connect(g).connect(master);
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
  s.connect(fl).connect(g).connect(master);
  s.start(t0);
  s.stop(t0 + dur + 0.05);
}

export const sfx = {
  tap: () => tone({ f: 520 + Math.random() * 60, f2: 300, type: 'triangle', dur: 0.06, vol: 0.18 }),
  click: () => tone({ f: 900, f2: 600, type: 'square', dur: 0.03, vol: 0.06 }),
  pop: () => {
    tone({ f: 380, f2: 900, type: 'sine', dur: 0.09, vol: 0.25 });
  },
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
  // One pentatonic note per signal color: the sequence can be heard as well as seen.
  note: (i) => {
    const f = [392, 440, 523, 587, 659, 784][i] || 440;
    tone({ f, type: 'triangle', dur: 0.38, vol: 0.16, attack: 0.01 });
    tone({ f: f * 2, type: 'sine', dur: 0.2, vol: 0.05 });
  },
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

/** Optional spoken narration (host device only). */
export function speak(text) {
  if (muted || !window.speechSynthesis) return;
  try {
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.rate = 1.04;
    u.pitch = 0.95;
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
