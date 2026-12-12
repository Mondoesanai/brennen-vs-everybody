// Contestant rig: rounded toy characters assembled from primitives on one
// shared skeleton, animated by procedural poses with blending, squash-and-
// stretch springs, blinking, and facial expressions that sell the events.
import * as THREE from 'three';
import { G, M, mesh, blobShadow, shade } from './kit.js';
import { designById } from '../../../shared/characters.js';

const HIP = 0.36;
const HEAD_R = 0.38;
const INK = '#1B1147';

const BUILDS = {
  bean: { r: 0.3, len: 0.28, scale: 1 },
  round: { r: 0.35, len: 0.16, scale: 0.97 },
  tall: { r: 0.27, len: 0.4, scale: 1.03 },
};

const DEFAULT_POSE = {
  y: 0, sq: 1, lean: 0, tilt: 0, twist: 0,
  hx: 0, hy: 0, hz: 0,
  aLx: 0, aLz: 0.16, aRx: 0, aRz: 0.16, eL: 0.25, eR: 0.25,
  lL: 0, lR: 0, kL: 0, kR: 0,
  eye: 1, pup: 1, lx: 0, ly: 0,
  bL: 0, bR: 0, bY: 0,
  mouth: 'smile', sweat: 0, blush: 0.55, dizzy: 0,
};

const FACES = {
  neutral: { mouth: 'smile' },
  happy: { mouth: 'grin', eye: 0.9, bY: 0.01 },
  joy: { mouth: 'grin', eye: 0.28, bY: 0.03, blush: 0.9 },
  surprised: { mouth: 'o', eye: 1.15, pup: 0.75, bY: 0.05, bL: -0.25, bR: 0.25 },
  guilty: { mouth: 'flat', eye: 0.8, lx: 0.85, ly: -0.1, bL: 0.35, bR: -0.35, sweat: 1 },
  smug: { mouth: 'smirk', eye: 0.5, lx: -0.4, bL: -0.25, bR: 0.1, bY: 0.015 },
  sad: { mouth: 'frown', eye: 0.75, ly: -0.5, bL: 0.4, bR: -0.4 },
  angry: { mouth: 'frown', eye: 0.85, bL: -0.45, bR: 0.45, bY: -0.02 },
  focused: { mouth: 'flat', eye: 0.78, bL: -0.2, bR: 0.2, bY: -0.01 },
  hurt: { mouth: 'o', eye: 0.3, bL: 0.4, bR: -0.4, dizzy: 1 },
  determined: { mouth: 'grit', eye: 0.85, bL: -0.3, bR: 0.3 },
};

const sin = Math.sin;
const cos = Math.cos;

// Body states. Each returns pose overrides for time t (seconds in state).
const STATES = {
  idle(t, c) {
    const b = sin(t * 2.1 + c.phase);
    return {
      y: b * 0.008, sq: 1 + b * 0.012, tilt: sin(t * 0.7 + c.phase) * 0.035,
      hx: sin(t * 0.9 + c.phase) * 0.04, hy: sin(t * 0.45 + c.phase * 2) * 0.22,
      aLz: 0.16 + b * 0.03, aRz: 0.16 + b * 0.03, aLx: sin(t * 0.7) * 0.05, aRx: -sin(t * 0.7) * 0.05,
      lx: sin(t * 0.45 + c.phase * 2) * 0.35,
    };
  },
  run(t, c) {
    const s = c.speed ?? 0.7;
    const f = (2.6 + s * 2.4) * Math.PI * 2;
    const ph = t * f * 0.5;
    const sw = sin(ph);
    const amp = 0.45 + s * 0.6;
    return {
      y: Math.abs(cos(ph)) * (0.05 + s * 0.05), sq: 1 - Math.abs(sin(ph)) * 0.04,
      lean: 0.12 + s * 0.22, tilt: sw * 0.05, twist: sw * 0.12,
      hx: -0.08 - s * 0.1, hy: -sw * 0.08,
      aLx: sw * amp * 1.1, aRx: -sw * amp * 1.1, aLz: 0.22, aRz: 0.22, eL: 1.25, eR: 1.25,
      lL: -sw * amp, lR: sw * amp, kL: Math.max(0, sw) * 0.9, kR: Math.max(0, -sw) * 0.9,
      mouth: s > 0.75 ? 'grit' : 'smile', eye: 0.9,
    };
  },
  jump(t, c) {
    const air = Math.min(1, t / (c.dur || 0.62));
    const arc = sin(air * Math.PI);
    return {
      y: arc * 1.05, sq: 1 + (air < 0.4 ? 0.14 * (1 - air / 0.4) : 0), lean: 0.1,
      aLx: -2.5 + arc * 0.4, aRx: -2.5 + arc * 0.4, aLz: 0.55, aRz: 0.55, eL: 0.2, eR: 0.2,
      lL: 0.55, lR: -0.15, kL: 1.2, kR: 0.6, mouth: 'grin', eye: 1, bY: 0.03,
    };
  },
  slide(t, c) {
    const k = Math.min(1, t / 0.08);
    return {
      y: -0.18 * k, sq: 0.98, lean: -1.05 * k, hx: 0.55 * k,
      aLx: 0.9, aRx: 0.9, aLz: 0.5, aRz: 0.5, eL: 0.4, eR: 0.4,
      lL: 1.25 * k, lR: 1.05 * k, mouth: 'o', eye: 1, bY: 0.04,
    };
  },
  stumble(t, c) {
    const k = Math.exp(-t * 3);
    return {
      y: 0, lean: -0.35 * k + 0.1, tilt: sin(t * 13) * 0.18 * k,
      hx: -0.3 * k, hz: sin(t * 9) * 0.2,
      aLx: -2.2 + sin(t * 18) * 0.5, aRx: -2.0 + cos(t * 17) * 0.5, aLz: 0.9, aRz: 0.9,
      lL: 0.3, lR: -0.3, mouth: 'o', eye: 0.35, dizzy: 1, bL: 0.4, bR: -0.4,
    };
  },
  carry(t, c) {
    const b = sin(t * 3);
    return { y: b * 0.01, lean: 0.08, aLx: -1.35, aRx: -1.35, aLz: 0.15, aRz: 0.15, eL: 0.5, eR: 0.5, mouth: 'grit', eye: 0.85, hx: 0.1 };
  },
  hoist(t, c) {
    // holding something overhead with both hands, nervously
    const j = sin(t * 11) * 0.05;
    return {
      y: Math.abs(sin(t * 6)) * 0.012, lean: -0.05, aLx: -2.85, aRx: -2.85, aLz: 0.3 + j, aRz: 0.3 - j, eL: 0.4, eR: 0.4,
      lL: 0.05, lR: -0.05, mouth: 'grit', eye: 0.95, sweat: 1, bL: -0.25, bR: 0.25,
    };
  },
  victory(t, c) {
    const hop = Math.max(0, sin(t * 7));
    return {
      y: hop * 0.32, sq: 1 + hop * 0.06,
      aLx: -2.7, aRx: -2.7, aLz: 0.75 + sin(t * 14) * 0.15, aRz: 0.75 + cos(t * 14) * 0.15, eL: 0.1, eR: 0.1,
      lL: hop * 0.35, lR: -hop * 0.2, kL: hop * 0.8, kR: hop * 0.5,
      hx: -0.2, mouth: 'grin', eye: 0.28, blush: 0.95, bY: 0.03,
    };
  },
  defeat(t, c) {
    // Slumped but readable: the face stays visible from a raised camera.
    const b = sin(t * 1.2);
    const sigh = Math.max(0, sin(t * 0.9)) ** 6;
    return {
      y: -0.03 - sigh * 0.03, sq: 0.95 + b * 0.01 - sigh * 0.03, lean: 0.07 + sigh * 0.05, hx: 0.04 + sigh * 0.08, hz: 0.18,
      aLx: 0.12, aRx: 0.12, aLz: 0.05, aRz: 0.05, eL: 0.1, eR: 0.1,
      mouth: 'frown', eye: 0.6, ly: -0.35, bL: 0.45, bR: -0.45,
    };
  },
  surprised(t, c) {
    const k = Math.min(1, t / 0.12);
    const e = Math.exp(-t * 2);
    return {
      y: 0.12 * e, lean: -0.28 * k, sq: 1 + 0.12 * e,
      aLx: -0.4, aRx: -0.4, aLz: 1.2 * k, aRz: 1.2 * k, eL: 1.3, eR: 1.3,
      lL: 0.1, lR: -0.1, mouth: 'o', eye: 1.2, pup: 0.7, bY: 0.05, bL: -0.25, bR: 0.25,
    };
  },
  guilty(t, c) {
    return {
      y: sin(t * 2) * 0.005, sq: 0.97, lean: 0.05, tilt: -0.08, hy: 0.35 + sin(t * 1.3) * 0.08, hx: 0.12,
      aLx: -0.5, aRx: -0.5, aLz: -0.25, aRz: -0.25, eL: 1.6, eR: 1.6,
      mouth: 'flat', eye: 0.75, lx: 0.9, sweat: 1, bL: 0.35, bR: -0.35,
    };
  },
  smug(t, c) {
    return {
      y: sin(t * 1.6) * 0.006, lean: -0.08, hx: -0.18, hz: 0.08, hy: -0.15,
      aLx: -1.0, aRx: -1.0, aLz: -0.75, aRz: -0.75, eL: 1.95, eR: 1.95,
      mouth: 'smirk', eye: 0.48, lx: -0.5, bL: -0.25, bR: 0.15, bY: 0.015,
    };
  },
  wave(t, c) {
    return {
      ...STATES.idle(t, c), aRx: -0.2, aRz: 2.5 + sin(t * 10) * 0.35, eR: 0.5 + sin(t * 10) * 0.2,
      mouth: 'grin', eye: 0.9, hz: 0.06,
    };
  },
  cheer(t, c) {
    const p = sin(t * 9);
    return {
      y: Math.max(0, p) * 0.08, aLx: -2.3 - p * 0.4, aRx: -2.3 + p * 0.4, aLz: 0.5, aRz: 0.5, eL: 0.6, eR: 0.6,
      mouth: 'grin', eye: 0.3, blush: 0.9,
    };
  },
  fistbump(t, c) {
    const k = Math.min(1, t / 0.18);
    const hit = t > 0.3 ? Math.exp(-(t - 0.3) * 6) : 0;
    return {
      lean: 0.12 * k, aRx: -1.55 * k, aRz: 0.05, eR: 0.15, aLz: 0.2, y: hit * 0.03, mouth: 'grin', eye: 0.85,
    };
  },
  think(t, c) {
    return {
      ...STATES.idle(t, c), aRx: -1.1, aRz: -0.35, eR: 2.3, hz: 0.12, hx: -0.06, mouth: 'flat', lx: 0.4, ly: 0.5, eye: 0.85,
    };
  },
  attack(t, c) {
    // windup -> strike -> recover; motif changes the arm path
    const wind = 0.12;
    const strike = 0.14;
    const m = c.motif || 'swing';
    let k;
    if (t < wind) k = -(t / wind);
    else if (t < wind + strike) k = -1 + 2.2 * ((t - wind) / strike);
    else k = 1.2 - Math.min(1.2, (t - wind - strike) * 4);
    const base = { lean: 0.15 + k * 0.08, mouth: 'grit', eye: 0.85, bL: -0.3, bR: 0.3, sq: 1 + (k > 0.9 ? 0.04 : 0) };
    if (m === 'thrust') return { ...base, aRx: -1.4 - k * 0.2, aRz: 0.1, eR: 0.9 - Math.max(0, k) * 0.9, twist: -k * 0.35, aLx: 0.3 };
    if (m === 'throw') return { ...base, aRx: -2.6 + k * 2.2, aRz: 0.15, eR: 0.6, twist: -k * 0.3, aLx: -0.8 };
    if (m === 'raise') return { ...base, aRx: -2.9 + Math.max(0, k) * 0.3, aRz: 0.3, aLx: -2.9, aLz: 0.3, eR: 0.1, eL: 0.1, y: Math.max(0, k) * 0.12 };
    if (m === 'push') return { ...base, aRx: -1.45, aLx: -1.45, eR: 1 - Math.max(0, k), eL: 1 - Math.max(0, k), lean: 0.3 + k * 0.1 };
    // swing
    return { ...base, aRx: -1.6, aRz: 1.4 - k * 1.6, eR: 0.35, twist: -k * 0.55, aLx: 0.25 };
  },
  hit(t, c) {
    const k = Math.exp(-t * 5);
    return {
      lean: -0.45 * k, tilt: 0.2 * k, hx: -0.4 * k, aLx: -1.2 * k, aRx: -1.2 * k, aLz: 0.8 * k + 0.16, aRz: 0.8 * k + 0.16,
      sq: 1 - 0.1 * k, mouth: 'o', eye: 0.3 + (1 - k) * 0.6, bL: 0.4, bR: -0.4,
    };
  },
  ko(t, c) {
    const k = Math.min(1, t / 0.35);
    return {
      y: -0.2 * k, lean: -1.4 * k, hx: -0.3, aLx: -2.6 * k, aRx: -2.6 * k, aLz: 0.9, aRz: 0.9, lL: 0.6, lR: 0.3,
      mouth: 'o', eye: 0.15, dizzy: 1,
    };
  },
  sit(t, c) {
    return { ...STATES.idle(t, c), y: -0.24, lL: 1.5, lR: 1.5, kL: 1.5, kR: 1.5, aLx: -0.6, aRx: -0.6, eL: 0.6, eR: 0.6 };
  },
  steer(t, c) {
    const s = c.steer || 0;
    return { ...STATES.idle(t, c), lean: 0.12, tilt: s * 0.15, aLx: -1.2, aRx: -1.2, eL: 0.6, eR: 0.6, aLz: 0.1 - s * 0.2, aRz: 0.1 + s * 0.2, mouth: 'flat', eye: 0.85, bL: -0.2, bR: 0.2 };
  },
};

export class Character {
  constructor(designId, opts = {}) {
    this.design = typeof designId === 'string' ? designById(designId) : designId;
    const d = this.design;
    this.build = BUILDS[d.build] || BUILDS.bean;
    this.phase = Math.random() * 10;
    this.root = new THREE.Group();
    this.body = new THREE.Group();
    this.root.add(this.body);
    this.shadow = blobShadow(1.05);
    this.root.add(this.shadow);
    this.state = 'idle';
    this.stateT = 0;
    this.params = { phase: this.phase };
    this.face = null;
    this.faceUntil = 0;
    this.t = 0;
    this.blend = null;
    this.pose = { ...DEFAULT_POSE };
    this.sq = 1;
    this.sqV = 0;
    this.blinkT = 2 + Math.random() * 3;
    this.blinkK = 1;
    this.baseScale = (opts.scale ?? 1) * this.build.scale;
    this.root.scale.setScalar(this.baseScale);
    this.assemble();
  }

  assemble() {
    const d = this.design;
    const B = this.build;
    const outfit = M(d.outfit, { rough: 0.42 });
    const outfitDark = M(shade(d.outfit, -0.12), { rough: 0.5 });
    const trim = M(d.trim, { rough: 0.45 });
    const skin = M(d.skin, { rough: 0.55 });
    const hair = M(d.hairColor, { rough: 0.6 });
    const shoe = M(d.shoe, { rough: 0.38 });
    this.mats = { outfit, skin, hair };

    this.hips = new THREE.Group();
    this.hips.position.y = HIP;
    this.body.add(this.hips);

    // legs
    const mkLeg = (side) => {
      const g = new THREE.Group();
      g.position.set(side * 0.13, 0.02, 0);
      const thigh = mesh(G.capsule(0.1, 0.08), outfitDark, { y: -0.08 });
      g.add(thigh);
      const knee = new THREE.Group();
      knee.position.y = -0.14;
      const shin = mesh(G.capsule(0.095, 0.06), outfitDark, { y: -0.05 });
      const foot = mesh(G.sphere(20), shoe, { y: -0.17, z: 0.05, sx: 0.125, sy: 0.085, sz: 0.18 });
      const sole = mesh(G.sphere(16), M(shade(d.shoe, 0.25)), { y: -0.215, z: 0.055, sx: 0.12, sy: 0.03, sz: 0.17 });
      knee.add(shin, foot, sole);
      g.add(knee);
      g.userData.knee = knee;
      this.hips.add(g);
      return g;
    };
    this.legL = mkLeg(-1);
    this.legR = mkLeg(1);

    // torso
    this.torso = new THREE.Group();
    this.hips.add(this.torso);
    const tc = B.len / 2 + B.r - 0.02;
    this.torso.add(mesh(G.capsule(B.r, B.len, 18), outfit, { y: tc }));
    // belly panel + belt + collar: toy-like trim details
    const belly = M(shade(d.outfit, 0.13), { rough: 0.5 });
    this.torso.add(mesh(G.sphere(24), belly, { y: tc - 0.04, z: B.r * 0.55, sx: B.r * 0.62, sy: (B.len / 2 + B.r) * 0.62, sz: B.r * 0.5 }));
    this.torso.add(mesh(G.torus(B.r * 0.98, 0.035), outfitDark, { y: 0.07, rx: Math.PI / 2 }));
    const topY = tc + B.len / 2 + B.r;
    this.torso.add(mesh(G.torus(0.17, 0.05), trim, { y: topY - 0.04, rx: Math.PI / 2 }));
    if (d.star) {
      this.torso.add(starMesh(0.07, M('#FFF4E0', { rough: 0.3, metal: 0.2, emissive: '#FFE8A0', ei: 0.4 }), { x: -B.r * 0.5, y: tc + 0.12, z: B.r * 0.86, ry: -0.35 }));
    }

    // arms
    const shoulderY = topY - 0.16;
    const mkArm = (side) => {
      const s = new THREE.Group();
      s.position.set(side * (B.r + 0.02), shoulderY, 0);
      s.add(mesh(G.sphere(16), outfit, { sx: 0.095 }));
      s.add(mesh(G.capsule(0.078, 0.12), outfit, { y: -0.1 }));
      const e = new THREE.Group();
      e.position.y = -0.2;
      e.add(mesh(G.capsule(0.07, 0.1), outfit, { y: -0.07 }));
      e.add(mesh(G.torus(0.068, 0.022), trim, { y: -0.14, rx: Math.PI / 2 }));
      const hand = new THREE.Group();
      hand.position.y = -0.2;
      hand.add(mesh(G.sphere(18), skin, { sx: 0.092 }));
      hand.add(mesh(G.sphere(12), skin, { x: side * -0.06, y: 0.02, z: 0.04, sx: 0.04 }));
      e.add(hand);
      s.add(e);
      s.userData.elbow = e;
      s.userData.hand = hand;
      this.torso.add(s);
      return s;
    };
    this.armL = mkArm(-1);
    this.armR = mkArm(1);
    this.socket = new THREE.Group();
    this.socket.rotation.x = Math.PI / 2; // items point forward out of the fist
    this.armR.userData.hand.add(this.socket);

    // head
    this.neck = new THREE.Group();
    this.neck.position.y = topY - 0.02;
    this.torso.add(this.neck);
    this.head = new THREE.Group();
    this.head.position.y = HEAD_R * 0.82;
    this.neck.add(this.head);
    this.head.add(mesh(G.sphere(36), skin, { sx: HEAD_R, sy: HEAD_R * 0.96, sz: HEAD_R * 0.98 }));
    this.buildFace();
    buildHair(this.head, d, hair, trim, outfit);
    buildAccessory(this, d, trim);

    // dizzy stars + sweat drop
    this.dizzy = new THREE.Group();
    this.dizzy.position.y = HEAD_R + 0.18;
    const starMat = M('#FFD84A', { emissive: '#FFB800', ei: 0.6, rough: 0.3 });
    for (let i = 0; i < 3; i++) {
      const s = starMesh(0.06, starMat, {});
      s.userData.a = (i / 3) * Math.PI * 2;
      this.dizzy.add(s);
    }
    this.dizzy.visible = false;
    this.head.add(this.dizzy);
    this.sweat = new THREE.Group();
    const dropMat = M('#8FE3FF', { rough: 0.15, emissive: '#3FB6FF', ei: 0.2 });
    this.sweat.add(mesh(G.sphere(14), dropMat, { sx: 0.05 }));
    this.sweat.add(mesh(G.cone(0.05, 0.08, 12), dropMat, { y: 0.06 }));
    this.sweat.position.set(HEAD_R * 0.78, HEAD_R * 0.45, HEAD_R * 0.3);
    this.sweat.visible = false;
    this.head.add(this.sweat);

    this.root.traverse((o) => {
      if (o.isMesh && o !== this.shadow) o.castShadow = true;
    });
  }

  buildFace() {
    const ink = M(INK, { rough: 0.3 });
    const white = M('#FFFFFF', { rough: 0.25 });
    const onHead = (x, y) => {
      const z = Math.sqrt(Math.max(0, HEAD_R * HEAD_R - x * x - y * y));
      return new THREE.Vector3(x, y, z);
    };
    this.eyes = [];
    for (const side of [-1, 1]) {
      const p = onHead(side * 0.13, 0.03);
      const eye = new THREE.Group();
      eye.position.copy(p).multiplyScalar(0.97);
      eye.lookAt(p.clone().multiplyScalar(3));
      const ball = mesh(G.sphere(20), white, { sx: 0.085, sy: 0.1, sz: 0.05 });
      const pupil = mesh(G.sphere(16), ink, { z: 0.035, sx: 0.052, sy: 0.062, sz: 0.03 });
      const shine = mesh(G.sphere(8), white, { x: 0.018, y: 0.026, z: 0.062, sx: 0.017 });
      const pupG = new THREE.Group();
      pupG.add(pupil, shine);
      eye.add(ball, pupG);
      eye.userData = { pupG, side };
      this.head.add(eye);
      this.eyes.push(eye);
    }
    this.brows = [];
    for (const side of [-1, 1]) {
      const p = onHead(side * 0.14, 0.165);
      const b = mesh(G.capsule(0.022, 0.075, 8), M(shade(this.design.hairColor, 0.02), { rough: 0.6 }), { rz: Math.PI / 2 });
      const g = new THREE.Group();
      g.position.copy(p).multiplyScalar(1.0);
      g.lookAt(p.clone().multiplyScalar(3));
      g.add(b);
      g.userData = { side, base: g.position.clone() };
      this.head.add(g);
      this.brows.push(g);
    }
    // mouths: one visible at a time
    const mp = onHead(0, -0.13);
    this.mouthG = new THREE.Group();
    this.mouthG.position.copy(mp).multiplyScalar(0.985);
    this.mouthG.lookAt(mp.clone().multiplyScalar(3));
    this.head.add(this.mouthG);
    const mouthMat = M('#3A1030', { rough: 0.5 });
    const tongue = M('#FF7A8A', { rough: 0.5 });
    const mouths = {};
    mouths.smile = mesh(G.torus(0.07, 0.017, Math.PI, 16), ink, { rz: Math.PI, y: 0.035 });
    const grin = new THREE.Group();
    grin.add(mesh(G.sphere(20), mouthMat, { sx: 0.1, sy: 0.075, sz: 0.03, y: -0.01 }));
    grin.add(mesh(G.box(0.15, 0.06, 0.05), M('#FFFFFF'), { y: 0.04, z: -0.005 }));
    grin.add(mesh(G.sphere(12), tongue, { sx: 0.05, sy: 0.025, sz: 0.02, y: -0.045, z: 0.012 }));
    // clip the grin to a half-disc look by hiding the top half behind the face
    grin.children[0].position.z = 0;
    mouths.grin = grin;
    mouths.o = mesh(G.sphere(16), mouthMat, { sx: 0.045, sy: 0.06, sz: 0.025 });
    mouths.flat = mesh(G.capsule(0.015, 0.07, 6), ink, { rz: Math.PI / 2 });
    mouths.frown = mesh(G.torus(0.06, 0.016, Math.PI, 16), ink, { y: -0.03 });
    mouths.smirk = mesh(G.torus(0.06, 0.016, Math.PI * 0.6, 16), ink, { rz: Math.PI * 1.08, x: 0.02, y: 0.02 });
    const grit = new THREE.Group();
    grit.add(mesh(G.rbox(0.13, 0.05, 0.03, 0.02), M('#FFFFFF', { rough: 0.3 })));
    grit.add(mesh(G.box(0.004, 0.05, 0.035), ink, {}));
    mouths.grit = grit;
    for (const [k, m] of Object.entries(mouths)) {
      m.visible = k === 'smile';
      this.mouthG.add(m);
    }
    this.mouths = mouths;
    this.mouthNow = 'smile';
    // cheeks
    const blushMat = M('#FF7FA0', { rough: 0.8, opacity: 0.55 });
    this.blush = [];
    for (const side of [-1, 1]) {
      const p = onHead(side * 0.22, -0.07);
      const c = mesh(G.sphere(14), blushMat, { sx: 0.055, sy: 0.035, sz: 0.02 });
      c.position.copy(p).multiplyScalar(0.99);
      c.lookAt(p.clone().multiplyScalar(3));
      this.head.add(c);
      this.blush.push(c);
    }
  }

  setState(name, params = {}) {
    if (!STATES[name]) return;
    Object.assign(this.params, params);
    if (this.state === name) return;
    this.blend = { from: { ...this.pose }, t: 0, dur: params.blend ?? 0.16 };
    this.state = name;
    this.stateT = 0;
  }

  /** Temporarily override the facial expression. */
  express(face, seconds = 1.5) {
    this.face = FACES[face] ? face : null;
    this.faceUntil = this.t + seconds;
  }

  /** Squash-and-stretch impulse: negative squashes, positive stretches. */
  squash(amount) {
    this.sqV += amount * 9;
  }

  setItem(obj) {
    while (this.socket.children.length) this.socket.remove(this.socket.children[0]);
    if (obj) this.socket.add(obj);
  }

  update(dt) {
    this.t += dt;
    this.stateT += dt;
    const fn = STATES[this.state] || STATES.idle;
    const target = { ...DEFAULT_POSE, ...fn(this.stateT, this.params) };
    if (this.face && this.t < this.faceUntil) Object.assign(target, FACES[this.face]);
    else this.face = null;
    let p = target;
    if (this.blend) {
      this.blend.t += dt;
      const k = Math.min(1, this.blend.t / this.blend.dur);
      const e = k * k * (3 - 2 * k);
      p = {};
      for (const key in target) {
        const a = this.blend.from[key];
        const b = target[key];
        p[key] = typeof b === 'number' && typeof a === 'number' ? a + (b - a) * e : k > 0.5 ? b : a;
      }
      if (k >= 1) this.blend = null;
    }
    this.pose = p;

    // blink
    this.blinkT -= dt;
    if (this.blinkT <= 0) {
      this.blinkK = 0;
      this.blinkT = 2.2 + Math.random() * 3.5;
    }
    this.blinkK = Math.min(1, this.blinkK + dt * 9);
    const blink = this.blinkK < 0.5 ? 0.12 : 1;

    // squash spring (underdamped, bounded)
    const acc = (1 - this.sq) * 260 - this.sqV * 13;
    this.sqV += acc * dt;
    this.sq += this.sqV * dt;
    this.sq = Math.min(1.3, Math.max(0.7, this.sq));
    const sy = p.sq * this.sq;
    const sxz = 1 / Math.sqrt(sy);
    this.body.scale.set(sxz, sy, sxz);
    this.body.position.y = p.y;
    const air = Math.max(0, p.y);
    this.shadow.scale.setScalar(1.05 * (1 - Math.min(0.5, air * 0.35)));
    this.shadow.material.opacity = 1;

    this.torso.rotation.set(p.lean, p.twist, p.tilt);
    this.neck.rotation.set(p.hx, p.hy, p.hz);
    this.armL.rotation.set(p.aLx, 0, -p.aLz);
    this.armR.rotation.set(p.aRx, 0, p.aRz);
    this.armL.userData.elbow.rotation.x = -p.eL;
    this.armR.userData.elbow.rotation.x = -p.eR;
    this.legL.rotation.x = -p.lL;
    this.legR.rotation.x = -p.lR;
    this.legL.userData.knee.rotation.x = p.kL;
    this.legR.userData.knee.rotation.x = p.kR;

    const eyeY = Math.max(0.08, p.eye * blink);
    for (const e of this.eyes) {
      e.scale.set(1, Math.min(1.25, eyeY), 1);
      const pg = e.userData.pupG;
      pg.position.set(p.lx * 0.025, p.ly * 0.03, 0);
      pg.scale.setScalar(p.pup);
    }
    for (const b of this.brows) {
      const s = b.userData.side;
      b.position.copy(b.userData.base);
      b.position.y += p.bY;
      b.children[0].rotation.z = Math.PI / 2 + (s < 0 ? p.bL : p.bR) * -1;
    }
    if (p.mouth !== this.mouthNow && this.mouths[p.mouth]) {
      this.mouths[this.mouthNow].visible = false;
      this.mouths[p.mouth].visible = true;
      this.mouthNow = p.mouth;
    }
    this.sweat.visible = p.sweat > 0.5;
    if (this.sweat.visible) this.sweat.position.y = HEAD_R * 0.45 - ((this.t * 0.25) % 0.12);
    this.dizzy.visible = p.dizzy > 0.5;
    if (this.dizzy.visible) {
      this.dizzy.children.forEach((s) => {
        const a = s.userData.a + this.t * 5;
        s.position.set(Math.cos(a) * 0.26, Math.sin(this.t * 7 + s.userData.a) * 0.03, Math.sin(a) * 0.26);
        s.rotation.y = a;
      });
    }
  }

  headWorld(target = new THREE.Vector3()) {
    this.head.getWorldPosition(target);
    return target;
  }

  dispose() {
    this.root.removeFromParent();
  }
}

function buildHair(head, d, hair, trim, outfit) {
  const R = HEAD_R;
  const add = (m) => head.add(m);
  const cap = (s = 1.04, rx = -0.25) => mesh(G.hemi(), hair, { sx: R * s, sy: R * s * 0.92, sz: R * s, rx, y: 0.02 });
  switch (d.hair) {
    case 'swoop':
      add(cap(1.05, -0.35));
      add(mesh(G.capsule(0.11, 0.3, 10), hair, { x: 0.04, y: R * 0.72, z: R * 0.42, rz: Math.PI / 2 + 0.35, ry: -0.2, rx: 0.3 }));
      add(mesh(G.sphere(16), hair, { x: -0.18, y: R * 0.78, z: R * 0.3, sx: 0.14, sy: 0.1, sz: 0.12 }));
      break;
    case 'puff':
      add(cap(1.03, -0.3));
      add(mesh(G.sphere(24), hair, { y: R * 0.78, z: -0.04, sx: 0.36, sy: 0.3, sz: 0.34 }));
      break;
    case 'cap': {
      add(mesh(G.sphere(12), hair, { x: -R * 0.82, y: -0.02, sx: 0.08, sy: 0.12, sz: 0.1 }));
      add(mesh(G.sphere(12), hair, { x: R * 0.82, y: -0.02, sx: 0.08, sy: 0.12, sz: 0.1 }));
      const capMat = M(d.trim === '#FFF4E0' || d.trim === '#FFFFFF' ? '#FF6B57' : d.trim, { rough: 0.5 });
      add(mesh(G.hemi(), capMat, { sx: R * 1.07, sy: R * 0.85, sz: R * 1.07, y: R * 0.12, rx: -0.12 }));
      add(mesh(G.cyl(0.24, 0.24, 0.035, 24), capMat, { y: R * 0.32, z: R * 0.78, sz: 0.9, rx: 0.18 }));
      add(mesh(G.sphere(10), M('#FFF4E0'), { y: R * 1.0, sx: 0.04 }));
      break;
    }
    case 'bun':
      add(cap(1.04, -0.3));
      add(mesh(G.sphere(20), hair, { y: R * 0.98, z: -R * 0.32, sx: 0.15 }));
      add(mesh(G.torus(0.09, 0.025), M('#FF6B57'), { y: R * 0.88, z: -R * 0.28, rx: 0.9 }));
      break;
    case 'spikes': {
      add(cap(1.03, -0.28));
      const n = 7;
      for (let i = 0; i < n; i++) {
        const a = (i / (n - 1) - 0.5) * 1.8;
        const sp = mesh(G.cone(0.09, 0.24, 10), hair, { x: Math.sin(a) * R * 0.55, y: R * 0.86 + Math.cos(a) * 0.06, z: Math.cos(a) * 0.02 - 0.05, rz: -a * 0.6, rx: -0.3 });
        add(sp);
      }
      break;
    }
    case 'bob':
      add(mesh(G.hemi(), hair, { sx: R * 1.12, sy: R * 1.08, sz: R * 1.1, rx: -0.75, y: 0.02, z: -0.02 }));
      add(mesh(G.capsule(0.09, 0.34, 10), hair, { y: R * 0.62, z: R * 0.6, rz: Math.PI / 2, rx: 0.5 }));
      add(mesh(G.sphere(16), hair, { x: -R * 0.88, y: -R * 0.15, z: R * 0.05, sx: 0.12, sy: 0.2, sz: 0.16 }));
      add(mesh(G.sphere(16), hair, { x: R * 0.88, y: -R * 0.15, z: R * 0.05, sx: 0.12, sy: 0.2, sz: 0.16 }));
      break;
    case 'beanie': {
      const b = M(d.trim === '#FFF4E0' ? '#FF6B57' : shade(d.outfit, 0.08), { rough: 0.75 });
      add(mesh(G.hemi(), b, { sx: R * 1.08, sy: R * 1.02, sz: R * 1.08, y: R * 0.08, rx: -0.15 }));
      add(mesh(G.torus(R * 1.02, 0.06, Math.PI * 2, 32), M(shade(d.outfit, -0.05), { rough: 0.8 }), { y: R * 0.2, rx: Math.PI / 2 - 0.15 }));
      add(mesh(G.sphere(16), M('#FFF4E0', { rough: 0.9 }), { y: R * 1.12, z: -0.05, sx: 0.11 }));
      add(mesh(G.sphere(10), hair, { x: -R * 0.85, y: 0, sx: 0.07, sy: 0.1, sz: 0.09 }));
      add(mesh(G.sphere(10), hair, { x: R * 0.85, y: 0, sx: 0.07, sy: 0.1, sz: 0.09 }));
      break;
    }
    case 'curls': {
      add(cap(1.0, -0.3));
      const pts = [[0, 1, 0], [0.5, 0.85, 0.2], [-0.5, 0.85, 0.2], [0.7, 0.6, -0.3], [-0.7, 0.6, -0.3], [0.3, 0.75, -0.6], [-0.3, 0.75, -0.6], [0, 0.5, -0.85], [0.25, 0.92, 0.35], [-0.25, 0.92, 0.35]];
      for (const [x, y, z] of pts) add(mesh(G.sphere(14), hair, { x: x * R, y: y * R, z: z * R, sx: 0.13 }));
      break;
    }
    case 'flat':
      add(cap(1.02, -0.2));
      add(mesh(G.rbox(0.6, 0.2, 0.58, 0.07), hair, { y: R * 0.88, z: -0.02 }));
      break;
    case 'pony':
      add(cap(1.05, -0.32));
      add(mesh(G.capsule(0.08, 0.26, 10), hair, { y: R * 0.35, z: -R * 1.05, rx: 0.35 }));
      add(mesh(G.sphere(12), M('#FFC23D'), { y: R * 0.58, z: -R * 0.94, sx: 0.06 }));
      add(mesh(G.capsule(0.08, 0.3, 10), hair, { y: R * 0.64, z: R * 0.56, rz: Math.PI / 2, rx: 0.45 }));
      break;
    case 'buzz':
    default:
      add(cap(1.01, -0.2));
  }
}

function buildAccessory(ch, d, trim) {
  const head = ch.head;
  const R = HEAD_R;
  switch (d.acc) {
    case 'headphones': {
      const m = M('#22204A', { rough: 0.35 });
      const c = M('#FF6B57', { rough: 0.35 });
      head.add(mesh(G.torus(R * 1.08, 0.03, Math.PI, 24), m, { y: 0.02, rz: 0 }));
      head.add(mesh(G.cyl(0.11, 0.11, 0.08, 20), c, { x: -R * 1.02, y: 0, rz: Math.PI / 2 }));
      head.add(mesh(G.cyl(0.11, 0.11, 0.08, 20), c, { x: R * 1.02, y: 0, rz: Math.PI / 2 }));
      break;
    }
    case 'glasses': {
      const m = M('#1B1147', { rough: 0.3 });
      for (const s of [-1, 1]) head.add(mesh(G.torus(0.095, 0.016, Math.PI * 2, 20), m, { x: s * 0.13, y: 0.03, z: R * 0.93 }));
      head.add(mesh(G.capsule(0.012, 0.05, 6), m, { y: 0.05, z: R * 0.96, rz: Math.PI / 2 }));
      break;
    }
    case 'bow': {
      const m = M('#FF5A8A', { rough: 0.4 });
      const g = new THREE.Group();
      g.position.set(R * 0.55, R * 0.72, R * 0.2);
      g.rotation.z = -0.5;
      g.add(mesh(G.cone(0.08, 0.14, 12), m, { x: -0.07, rz: -Math.PI / 2 }));
      g.add(mesh(G.cone(0.08, 0.14, 12), m, { x: 0.07, rz: Math.PI / 2 }));
      g.add(mesh(G.sphere(12), m, { sx: 0.045 }));
      head.add(g);
      break;
    }
    case 'scarf': {
      const m = M(d.trim === '#0B3B33' ? '#FFC23D' : '#FF6B57', { rough: 0.85 });
      ch.neck.add(mesh(G.torus(0.2, 0.07, Math.PI * 2, 20), m, { y: 0.0, rx: Math.PI / 2 }));
      ch.neck.add(mesh(G.capsule(0.06, 0.2, 8), m, { x: 0.1, y: -0.15, z: 0.18, rz: 0.2 }));
      break;
    }
    case 'crown': {
      const gold = M('#FFC23D', { rough: 0.22, metal: 0.65, env: 1.3 });
      const g = new THREE.Group();
      g.position.set(0.04, R * 0.98, -0.02);
      g.rotation.z = -0.18;
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.15, 0.11, 24, 1, true), gold);
      band.material.side = THREE.DoubleSide;
      g.add(band);
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        g.add(mesh(G.cone(0.045, 0.11, 8), gold, { x: Math.cos(a) * 0.16, z: Math.sin(a) * 0.16, y: 0.1 }));
        g.add(mesh(G.sphere(8), gold, { x: Math.cos(a) * 0.16, z: Math.sin(a) * 0.16, y: 0.16, sx: 0.022 }));
      }
      g.add(mesh(G.sphere(12), M('#FF5A4E', { rough: 0.15, emissive: '#FF2A2A', ei: 0.2 }), { z: 0.16, y: 0.0, sx: 0.035 }));
      head.add(g);
      break;
    }
    default:
      break;
  }
}

const starGeoCache = new Map();
export function starMesh(r, mat, o) {
  let geo = starGeoCache.get(r);
  if (!geo) {
    const s = new THREE.Shape();
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 + Math.PI / 2;
      const rr = i % 2 ? r * 0.45 : r;
      const x = Math.cos(a) * rr;
      const y = Math.sin(a) * rr;
      if (i === 0) s.moveTo(x, y);
      else s.lineTo(x, y);
    }
    s.closePath();
    geo = new THREE.ExtrudeGeometry(s, { depth: r * 0.35, bevelEnabled: true, bevelSize: r * 0.12, bevelThickness: r * 0.12, bevelSegments: 2 });
    geo.center();
    starGeoCache.set(r, geo);
  }
  return mesh(geo, mat, o);
}

export const CHARACTER_STATES = Object.keys(STATES);
