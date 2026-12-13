// Pass the Problem — client. A ring of contestants on a turntable, a
// dispenser in the middle, and a ticking problem nobody wants. The server
// owns the secret fuse; phones draw the arcs, the ticking and the blame.
import * as THREE from 'three';
import { BaseScene, setScene, onFrame } from '../render/engine.js';
import { G, M, basic, mesh, canvasTexture } from '../render/kit.js';
import { Character } from '../render/character.js';
import { Labels } from '../render/labels.js';
import { Sparks } from '../render/sparks.js';
import { PASS, SKINS, seatAngle } from '../../../shared/pass.js';
import { designById } from '../../../shared/characters.js';
import { send, serverNow } from '../net.js';
import { h, setText } from '../ui/dom.js';
import { sfx, haptic, crowd } from '../audio.js';
import { clock } from '../ui/util.js';
import { Coach } from '../ui/coach.js';

const ST_DROP = 0;
const ST_FLY = 1;
const ST_LAND = 2;
const ST_HOLD = 3;

class PassScene extends BaseScene {
  constructor() {
    super();
    const sc = this.scene;
    sc.background = new THREE.Color('#1A0F57');
    sc.fog = new THREE.Fog('#1A0F57', 22, 46);
    sc.add(new THREE.HemisphereLight('#E2D6FF', '#2A1670', 0.95));
    const sun = new THREE.DirectionalLight('#FFE9D2', 2.3);
    sun.position.set(-5, 14, 8);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    Object.assign(sun.shadow.camera, { left: -7, right: 7, top: 7, bottom: -7, near: 2, far: 40 });
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.03;
    sc.add(sun, sun.target);
    const rim = new THREE.DirectionalLight('#FF9DBE', 0.7);
    rim.position.set(7, 6, -9);
    sc.add(rim);
    this.sun = sun;
    this.camera.fov = 34;
    this.labels = new Labels('pass');
    this.labels.offsetY = 0.45;
    this.labels.mode = 'fade';
  }
  enter() {
    this.labels.show(true);
  }
  exit() {
    this.labels.show(false);
  }
  onQuality(q) {
    if (q === 'low') this.sun.castShadow = false;
  }
}

function signTexture() {
  return canvasTexture(1024, 200, (g, w, hh) => {
    g.fillStyle = '#FF6B57';
    g.beginPath();
    g.roundRect(8, 8, w - 16, hh - 16, 40);
    g.fill();
    g.fillStyle = '#FFF4E0';
    g.font = '400 112px "Lilita One", system-ui';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('PASS THE PROBLEM', w / 2, hh / 2 + 6);
  });
}

/** Procedural problems: one silhouette per skin, all hand-sized. */
function buildProblem(skin) {
  const s = SKINS[skin] || SKINS[0];
  const [a, b, c] = s.colors;
  const g = new THREE.Group();
  const body = new THREE.Group();
  g.add(body);
  g.scale.setScalar(1.35);
  const shiny = { rough: 0.35 };
  switch (s.key) {
    case 'gift': {
      body.add(mesh(G.rbox(0.42, 0.36, 0.42, 0.05), M(a, shiny), { y: 0.18, cast: true }));
      body.add(mesh(G.box(0.08, 0.37, 0.43), M(b, shiny), { y: 0.18 }));
      body.add(mesh(G.box(0.43, 0.37, 0.08), M(b, shiny), { y: 0.18 }));
      body.add(mesh(G.torus(0.08, 0.03, Math.PI * 2, 16), M(b, shiny), { y: 0.4, x: -0.07, ry: 0.6, rx: Math.PI / 2 - 0.3 }));
      body.add(mesh(G.torus(0.08, 0.03, Math.PI * 2, 16), M(b, shiny), { y: 0.4, x: 0.07, ry: -0.6, rx: Math.PI / 2 - 0.3 }));
      break;
    }
    case 'clock': {
      body.add(mesh(G.cyl(0.22, 0.22, 0.14, 28), M(a, shiny), { y: 0.24, rx: Math.PI / 2, cast: true }));
      body.add(mesh(G.circle(0.18, 28), M(b, { rough: 0.5 }), { y: 0.24, z: 0.071 }));
      body.add(mesh(G.box(0.02, 0.12, 0.01), M(c), { y: 0.28, z: 0.075 }));
      body.add(mesh(G.box(0.09, 0.02, 0.01), M(c), { y: 0.24, x: 0.04, z: 0.075 }));
      for (const x of [-0.13, 0.13]) body.add(mesh(G.hemi(), M('#FFC23D', shiny), { x, y: 0.42, sx: 0.09, sy: 0.07, sz: 0.09, rz: -x * 2 }));
      for (const x of [-0.12, 0.12]) body.add(mesh(G.cyl(0.02, 0.03, 0.08, 8), M(c), { x, y: 0.06 }));
      break;
    }
    case 'jelly': {
      const m = new THREE.MeshPhysicalMaterial({ color: a, roughness: 0.15, transmission: 0.35, thickness: 0.4, clearcoat: 1, transparent: true, opacity: 0.92 });
      body.add(mesh(G.hemi(), m, { y: 0.02, sx: 0.26, sy: 0.34, sz: 0.26, cast: true }));
      body.add(mesh(G.cyl(0.3, 0.3, 0.03, 28), M(c, { rough: 0.2 }), { y: 0.01 }));
      body.add(mesh(G.sphere(12), M('#FF4B6B', shiny), { y: 0.38, sx: 0.05 }));
      break;
    }
    case 'casserole': {
      body.add(mesh(G.cyl(0.26, 0.22, 0.16, 28), M(a, shiny), { y: 0.1, cast: true }));
      body.add(mesh(G.cyl(0.27, 0.27, 0.04, 28), M(b, shiny), { y: 0.2 }));
      body.add(mesh(G.sphere(12), M(c, shiny), { y: 0.25, sx: 0.05 }));
      for (const x of [-0.3, 0.3]) body.add(mesh(G.torus(0.05, 0.015, Math.PI * 2, 12), M(b), { x, y: 0.13, ry: Math.PI / 2 }));
      break;
    }
    case 'balloon': {
      const m = new THREE.MeshPhysicalMaterial({ color: a, roughness: 0.1, clearcoat: 1, transparent: true, opacity: 0.9 });
      body.add(mesh(G.sphere(24), m, { y: 0.24, sx: 0.24, sy: 0.27, sz: 0.24, cast: true }));
      body.add(mesh(G.cone(0.05, 0.08, 10), M(a, shiny), { y: -0.04, rx: Math.PI }));
      break;
    }
    default: {
      // piñata: a five-point star of cones around a ball
      body.add(mesh(G.sphere(18), M(a, { rough: 0.6 }), { y: 0.24, sx: 0.17, cast: true }));
      for (let i = 0; i < 5; i++) {
        const ang = (i / 5) * Math.PI * 2;
        const cone = mesh(G.cone(0.08, 0.22, 10), M([a, b, c][i % 3], { rough: 0.6 }), { x: Math.sin(ang) * 0.2, y: 0.24 + Math.cos(ang) * 0.2, rz: -ang });
        body.add(cone);
      }
    }
  }
  // fuse spark: a glowing bead that flickers faster as time goes on
  const spark = mesh(G.sphere(10), basic('#FFE08A'), { y: 0.5, sx: 0.05 });
  const glow = mesh(G.sphere(12), basic('#FFB800', { opacity: 0.35, add: true }), { y: 0.5, sx: 0.12 });
  g.add(spark, glow);
  g.userData = { body, spark, glow };
  return g;
}

const BURST_FX = {
  confetti: ['#FF6B57', '#FFC23D', '#C5F23A', '#47B5FF', '#FF8FB8', '#FFF4E0'],
  springs: ['#FFC23D', '#FFF4E0', '#47B5FF'],
  splat: ['#C5F23A', '#7EA514', '#FFFFFF'],
  steam: ['#FFFFFF', '#F3E2C4', '#FFA26B'],
  splash: ['#47B5FF', '#BDEBFF', '#FFFFFF'],
};

export class PassClient {
  constructor(app) {
    this.id = 'pass';
    this.app = app;
    this.sc = new PassScene();
    this.scene = this.sc.scene;
    this.seats = [];
    this.ents = new Map();
    this.probs = new Map();
    this.floaters = [];
    this.lastTick = 0;
    this.sparks = new Sparks(this.scene, 360);
    this.ring = { m: null, t: 1 };
    this.onKey = this.onKey.bind(this);
    window.addEventListener('keydown', this.onKey);
    this.onResize = () => requestAnimationFrame(() => this.fitCamera());
    window.addEventListener('resize', this.onResize);
    this.onDown = (e) => this.pointerDown(e);
    window.addEventListener('pointerdown', this.onDown);
    this.sc.update = (dt) => this.frame(dt);
    this.buildStage();
    setScene(this.sc);
  }

  get me() {
    return this.app.s.you;
  }

  phase() {
    return this.app.s?.phase?.name;
  }

  gtMs() {
    const start = this.app.s?.phase?.gameStart || this.startAt;
    if (!start) return -1;
    return serverNow() - start;
  }

  // ───── setup ─────
  onInit(d) {
    this.duration = d.duration;
    this.startAt = d.startAt || this.startAt;
    if (!this.seats.length) {
      this.seats = d.seats;
      this.myIdx = d.seats.indexOf(this.me);
      this.buildCast();
    }
    this.fitCamera();
  }

  buildStage() {
    const sc = this.scene;
    sc.add(mesh(G.plane(120, 120), M('#160C48', { rough: 0.95 }), { y: -0.02, rx: -Math.PI / 2, recv: true }));
    sc.add(mesh(G.cyl(5.4, 5.7, 0.4, 72), M('#3A22A8', { rough: 0.55 }), { y: -0.2, recv: true }));
    const floorTex = canvasTexture(512, 512, (g, w) => {
      const c = w / 2;
      for (let i = 0; i < 12; i++) {
        g.fillStyle = i % 2 ? '#3446E8' : '#2B38C9';
        g.beginPath();
        g.moveTo(c, c);
        g.arc(c, c, c, (i / 12) * Math.PI * 2, ((i + 1) / 12) * Math.PI * 2);
        g.closePath();
        g.fill();
      }
      g.strokeStyle = 'rgba(255,244,224,0.18)';
      g.lineWidth = 5;
      g.beginPath();
      g.arc(c, c, c * 0.62, 0, Math.PI * 2);
      g.stroke();
    });
    this.floor = mesh(G.circle(5.3, 72), new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.45 }), { y: 0.005, rx: -Math.PI / 2, recv: true });
    sc.add(this.floor);
    sc.add(mesh(G.torus(5.42, 0.11, Math.PI * 2, 96), M('#FFF4E0', { rough: 0.3 }), { y: 0.01, rx: Math.PI / 2 }));
    // the dispenser: a striped tube that drops new problems
    const disp = new THREE.Group();
    disp.add(mesh(G.cyl(0.55, 0.7, 0.35, 32), M('#FF6B57', { rough: 0.4 }), { y: 0.18, cast: true, recv: true }));
    disp.add(mesh(G.cyl(0.32, 0.32, 1.9, 24), new THREE.MeshPhysicalMaterial({ color: '#BFE6FF', roughness: 0.05, transmission: 0.6, thickness: 0.2, transparent: true, opacity: 0.45 }), { y: 1.3 }));
    disp.add(mesh(G.cyl(0.4, 0.36, 0.3, 28), M('#FFC23D', { rough: 0.35 }), { y: 2.35, cast: true }));
    disp.add(mesh(G.torus(0.34, 0.05, Math.PI * 2, 24), M('#FFF4E0'), { y: 0.65, rx: Math.PI / 2 }));
    disp.add(mesh(G.sphere(14), basic('#FFD84A'), { y: 2.6, sx: 0.12 }));
    sc.add(disp);
    this.disp = disp;
    // back sign + simple lights
    const sign = mesh(G.plane(7.2, 1.4), new THREE.MeshBasicMaterial({ map: signTexture(), transparent: true, toneMapped: false }), { y: 3.6, z: -7.4 });
    sc.add(sign);
    this.sign = sign;
    const bulbs = new THREE.InstancedMesh(G.sphere(10), M('#FFF4E0', { emissive: '#FFD98A', ei: 1.6 }), 56);
    const m4 = new THREE.Matrix4();
    for (let i = 0; i < 56; i++) {
      const a = (i / 56) * Math.PI * 2;
      m4.compose(new THREE.Vector3(Math.cos(a) * 5.55, 0.04, Math.sin(a) * 5.55), new THREE.Quaternion(), new THREE.Vector3(0.09, 0.09, 0.09));
      bulbs.setMatrixAt(i, m4);
    }
    bulbs.instanceMatrix.needsUpdate = true;
    sc.add(bulbs);
    for (const [x, c] of [[-5.5, '#FF8FB8'], [5.5, '#47B5FF']]) sc.add(mesh(G.cone(1.8, 8, 28), basic(c, { opacity: 0.06, add: true }), { x, y: 4, z: -4 }));
    // burst shockwave ring
    const r = mesh(G.torus(1, 0.05, Math.PI * 2, 64), new THREE.MeshBasicMaterial({ color: '#FFFFFF', transparent: true, opacity: 0, depthWrite: false }), { rx: Math.PI / 2, y: 0.06 });
    r.visible = false;
    sc.add(r);
    this.ring.m = r;
  }

  /** World position of a seat, rotated so this device's own seat is nearest the camera. */
  seatPos(i) {
    const n = this.seats.length;
    const a = seatAngle(i, n) - seatAngle(Math.max(0, this.myIdx), n);
    const R = this.ringR();
    return { x: Math.sin(a) * R, z: Math.cos(a) * R, a };
  }

  /** The ring grows past 12 seats so 16 people don't stand on each other. */
  ringR() {
    return Math.max(PASS.ringR, (this.seats?.length || 0) * 0.27);
  }

  buildCast() {
    this.seats.forEach((id, i) => {
      const P = this.app.player(id);
      const star = id === this.app.s.starId;
      const ch = new Character(P?.design || 'coral', { scale: star ? 1.1 : 0.92 });
      ch.root.traverse((o) => {
        if (o.isMesh) o.castShadow = true;
      });
      const { x, z, a } = this.seatPos(i);
      ch.root.position.set(x, 0, z);
      ch.root.rotation.y = a + Math.PI;
      this.scene.add(ch.root);
      // pedestal ring in the contestant's colour
      const col = star ? '#FFC23D' : id === this.me ? '#C5F23A' : designById(P?.design || 'coral').outfit;
      const pad = mesh(G.cyl(0.55, 0.6, 0.08, 32), M(col, { rough: 0.4 }), { x, y: 0.04, z, recv: true });
      this.scene.add(pad);
      const ent = { id, i, ch, pad, padMat: pad.material, litMat: basic('#FFF4E0'), x, z, a, caught: 0, hit: 0, on: true, scale: star ? 1.1 : 0.92 };
      this.ents.set(id, ent);
      this.sc.labels.set(`p${i}`, ch.head, P?.name || 'Player', { star, you: id === this.me });
    });
  }

  /** Problems are held overhead so they read from every seat and camera angle. */
  handPos(id, out) {
    const e = this.ents.get(id);
    if (!e) return out.set(0, 1, 0);
    e.ch.head.getWorldPosition(out);
    out.y += 0.62 * e.scale;
    return out;
  }

  // ───── camera: fixed, whole ring in the free part of the screen ─────
  freeRect() {
    const W = window.innerWidth;
    const H = window.innerHeight;
    const rect = { l: 0, t: 0, r: W, b: H };
    const root = this.hud?.hud;
    if (!root) return rect;
    for (const el of root.querySelectorAll('[data-topbar], [data-occlude]')) {
      if (el.offsetParent === null) continue;
      const b = el.getBoundingClientRect();
      if (!b.width || !b.height) continue;
      if (el.hasAttribute('data-topbar')) rect.t = Math.max(rect.t, b.bottom);
      else if (b.width > W * 0.6) rect.b = Math.min(rect.b, b.top);
      else if (b.left + b.width / 2 > W / 2) rect.r = Math.min(rect.r, b.left);
      else rect.l = Math.max(rect.l, b.right);
    }
    return rect;
  }

  fitCamera() {
    const cam = this.sc.camera;
    const W = window.innerWidth;
    const H = window.innerHeight;
    if (this.hud?.tray) {
      this.trayH = this.hud.tray.offsetHeight;
      this.hud.hud.style.setProperty('--tray-h', `${this.trayH}px`);
    }
    const fr = this.freeRect();
    const box = { l: fr.l + 10, t: fr.t + 34, r: fr.r - 10, b: fr.b - 8 };
    if (box.r - box.l < 80 || box.b - box.t < 80) return;
    const elev = THREE.MathUtils.degToRad(W / H < 0.9 ? 50 : 42);
    const dir = new THREE.Vector3(0, Math.sin(elev), Math.cos(elev));
    const R = this.ringR() + 0.7;
    const pts = [];
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      pts.push(new THREE.Vector3(Math.cos(a) * R, 0, Math.sin(a) * R), new THREE.Vector3(Math.cos(a) * R, 1.7, Math.sin(a) * R));
    }
    pts.push(new THREE.Vector3(0, 2.7, 0));
    const target = new THREE.Vector3(0, 0.6, 0);
    let off = { x: (box.l + box.r) / 2 - W / 2, y: (box.t + box.b) / 2 - H / 2 };
    const v = new THREE.Vector3();
    const project = (D) => {
      cam.position.copy(target).addScaledVector(dir, D);
      cam.lookAt(target);
      cam.setViewOffset(W, H, -off.x, -off.y, W, H);
      cam.updateMatrixWorld();
      cam.updateProjectionMatrix();
      const q = { l: Infinity, r: -Infinity, t: Infinity, b: -Infinity };
      for (const p of pts) {
        v.copy(p).project(cam);
        const sx = (v.x * 0.5 + 0.5) * W;
        const sy = (-v.y * 0.5 + 0.5) * H;
        q.l = Math.min(q.l, sx);
        q.r = Math.max(q.r, sx);
        q.t = Math.min(q.t, sy);
        q.b = Math.max(q.b, sy);
      }
      return q;
    };
    let D = 14;
    for (let pass = 0; pass < 3; pass++) {
      let lo = 2;
      let hi = 80;
      for (let i = 0; i < 22; i++) {
        const mid = (lo + hi) / 2;
        const q = project(mid);
        if (q.r - q.l > box.r - box.l || q.b - q.t > box.b - box.t) lo = mid;
        else hi = mid;
      }
      D = hi;
      const q = project(D);
      off = { x: off.x + ((box.l + box.r) / 2 - (q.l + q.r) / 2), y: off.y + ((box.t + box.b) / 2 - (q.t + q.b) / 2) };
    }
    project(D);
    // The back-wall sign only earns its place when all of it is visible; a sliver peeking
    // under the top bar reads as a stray red stripe (and the HUD already names the game).
    if (this.sign) {
      let top = Infinity;
      let bot = -Infinity;
      for (const [x, y] of [[-3.6, 4.3], [3.6, 4.3], [-3.6, 2.9], [3.6, 2.9]]) {
        v.set(x, y, -7.4).project(cam);
        const sy = (-v.y * 0.5 + 0.5) * H;
        top = Math.min(top, sy);
        bot = Math.max(bot, sy);
      }
      this.sign.visible = top >= fr.t + 4 && bot <= fr.b;
    }
    this.sc.sun.target.position.set(0, 0, 0);
    this.sc.labels.setClip({ top: fr.t + 2, right: W - fr.r, bottom: H - fr.b });
  }

  // ───── network ─────
  onSnap(s) {
    if (s.g !== 'pass' || !this.seats.length) return;
    this.snap = s;
    const seen = new Set();
    for (const row of s.pr) {
      const [id, skin, st, holder, from, to, t0, arriveAt, spawnAt, canThrowAt, catchUntil] = row;
      seen.add(id);
      let p = this.probs.get(id);
      if (!p) p = this.spawnProblem(id, skin, to, t0);
      Object.assign(p, { st, holder, from, to, t0, arriveAt, spawnAt, canThrowAt, catchUntil });
    }
    for (const [id, p] of this.probs) if (!seen.has(id) && !p.dying) this.removeProblem(id);
    s.sc.forEach((n, i) => {
      const e = this.ents.get(this.seats[i]);
      if (e) e.caught = n;
    });
    s.on.forEach((on, i) => {
      const e = this.ents.get(this.seats[i]);
      if (e) e.on = Boolean(on);
    });
    this.updateHud();
    this.renderTray();
  }

  spawnProblem(id, skin, to, t0) {
    const m = buildProblem(skin);
    m.position.set(0, 2.6, 0);
    this.scene.add(m);
    const p = { id, skin, m, st: ST_DROP, holder: null, from: null, to, t0, arriveAt: t0 + PASS.flightMs + 200, spawnAt: t0, canThrowAt: 0, catchUntil: 0, sq: 0 };
    this.probs.set(id, p);
    return p;
  }

  removeProblem(id) {
    const p = this.probs.get(id);
    if (!p) return;
    p.m.removeFromParent();
    this.probs.delete(id);
  }

  onEvent(m) {
    switch (m.e) {
      case 'pp_spawn': {
        if (!this.probs.has(m.id)) this.spawnProblem(m.id, m.skin, m.to, this.gtMs());
        sfx.boing();
        this.disp.scale.set(1.08, 0.9, 1.08);
        if (m.to === this.me) this.status('IT’S COMING TO YOU', 'warn');
        break;
      }
      case 'pp_throw': {
        const e = this.ents.get(m.from);
        if (e) {
          if (e.ch.state === 'attack') e.ch.stateT = 0;
          e.ch.setState('attack', { motif: 'throw', blend: 0.05 });
          e.until = performance.now() + 420;
          e.ch.squash(-0.2);
        }
        if (m.from === this.me || m.to === this.me) sfx.swoosh();
        if (m.to === this.me) {
          haptic(12);
          this.status('INCOMING!', 'warn');
        }
        const p = this.probs.get(m.id);
        if (p) Object.assign(p, { st: ST_FLY, from: m.from, to: m.to, t0: m.t, arriveAt: m.t + PASS.flightMs, holder: null });
        break;
      }
      case 'pp_land': {
        const p = this.probs.get(m.id);
        if (p) Object.assign(p, { st: ST_LAND, holder: m.who, fumbled: false });
        const e = this.ents.get(m.who);
        if (e) e.ch.squash(-0.3);
        if (m.who === this.me) {
          haptic(20);
          sfx.thud();
        }
        this.renderTray();
        break;
      }
      case 'pp_catch': {
        const e = this.ents.get(m.who);
        if (!e) break;
        if (m.clean) {
          e.ch.squash(0.3);
          this.floater(e, m.who === this.me ? 'YOURS! THROW IT!' : 'CAUGHT IT', 'good');
          if (m.who === this.me) sfx.pop();
        } else {
          e.ch.express('surprised', 0.8);
          this.floater(e, 'FUMBLE', 'bad');
          if (m.who === this.me) sfx.squeak();
          crowd.ooh({ gap: 2.5, gain: 0.6 });
        }
        const p = this.probs.get(m.id);
        if (p) Object.assign(p, { st: ST_HOLD, fumbled: !m.clean });
        this.renderTray();
        break;
      }
      case 'pp_burst':
        this.onBurst(m);
        break;
      default:
        break;
    }
  }

  onBurst(m) {
    const p = this.probs.get(m.id);
    const pos = p ? p.m.position.clone() : new THREE.Vector3();
    const skin = SKINS[m.skin] || SKINS[0];
    const cols = BURST_FX[skin.burst] || BURST_FX.confetti;
    this.sparks.burst(pos.x, pos.y, pos.z, cols, 46, 5.5, 5);
    this.sparks.burst(pos.x, pos.y, pos.z, ['#FFFFFF'], 10, 3, 2);
    const R = this.ring;
    R.t = 0;
    R.m.position.set(pos.x, 0.06, pos.z);
    R.m.visible = true;
    if (p) {
      p.dying = true;
      this.removeProblem(m.id);
    }
    const who = this.ents.get(m.who);
    const name = m.who ? (m.who === this.me ? 'YOU' : this.app.name(m.who).toUpperCase()) : null;
    if (who) {
      who.ch.setState('surprised', { blend: 0.04 });
      who.ch.express('hurt', 2.2);
      who.ch.squash(-0.6);
      who.until = performance.now() + 1600;
      who.sooty = 1;
      this.floater(who, m.air ? 'TOO LATE!' : 'STUCK WITH IT!', 'ko');
    }
    // everyone else enjoys it
    for (const e of this.ents.values()) if (e !== who && e.on) e.ch.express('joy', 1.2);
    if (m.who === this.me) {
      haptic([40, 40, 60]);
      this.shake = this.app.reduced ? 0 : 0.35;
    }
    const msg = m.final ? (name ? `${name} ${m.who === this.me ? 'WERE' : 'WAS'} HOLDING IT AT THE BUZZER` : 'THE BUZZER WENT OFF') : name ? (m.air ? `${name} THREW IT TOO LATE` : `${name} GOT STUCK WITH IT`) : 'IT WENT OFF';
    const sub = m.who ? (m.air ? 'It blew up mid-air. The thrower gets the blame.' : `with ${skin.name}`) : '';
    if (m.who && m.who !== this.me) haptic(15);
    this.toast(msg, sub, m.who === this.me ? 'bad' : '');
    sfx.crash();
    if (m.who === this.me) sfx.sad();
    crowd.laugh({ gap: 2 });
    if (m.final) crowd.airhorn();
    this.renderTray();
  }

  // ───── input ─────
  myProblem() {
    for (const p of this.probs.values()) if (p.holder === this.me && (p.st === ST_LAND || p.st === ST_HOLD)) return p;
    return null;
  }

  incoming() {
    for (const p of this.probs.values()) if ((p.st === ST_FLY || p.st === ST_DROP) && p.to === this.me) return p;
    return null;
  }

  busy(id) {
    for (const p of this.probs.values()) if (p.holder === id || ((p.st === ST_FLY || p.st === ST_DROP) && p.to === id)) return true;
    return false;
  }

  validTargets() {
    const p = this.myProblem();
    if (!p) return [];
    if (p.st === ST_HOLD && this.gtMs() < p.canThrowAt) return [];
    const free = this.seats.filter((id) => id !== this.me && this.ents.get(id)?.on && !this.busy(id));
    const noReturn = free.filter((id) => id !== p.from);
    return noReturn.length ? noReturn : free;
  }

  throwTo(id) {
    if (this.phase() !== 'play') return;
    const p = this.myProblem();
    if (!p || !this.validTargets().includes(id)) return;
    send({ t: 'in', k: 'throw', c: this.seats.indexOf(id) });
    this.coach?.done();
    haptic(10);
  }

  catchIt() {
    if (this.phase() !== 'play') return;
    const p = this.myProblem();
    if (p && p.st === ST_LAND) {
      send({ t: 'in', k: 'catch' });
      this.coachCatch?.done();
      haptic(14);
    }
  }

  pointerDown(e) {
    if (this.phase() !== 'play' || !this.myProblem()) return;
    if (e.target.closest?.('button, input, .pp-tray, .pp-board')) return;
    // tap a contestant on the stage to throw to them
    const cam = this.sc.camera;
    const v = new THREE.Vector3();
    let best = null;
    let bestD = 72;
    for (const id of this.validTargets()) {
      const en = this.ents.get(id);
      v.set(en.x, 0.7 * en.scale, en.z).project(cam);
      const sx = (v.x * 0.5 + 0.5) * window.innerWidth;
      const sy = (-v.y * 0.5 + 0.5) * window.innerHeight;
      const d = Math.hypot(sx - e.clientX, sy - e.clientY);
      if (d < bestD) {
        bestD = d;
        best = id;
      }
    }
    if (best) this.throwTo(best);
  }

  onKey(e) {
    if (['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)) return;
    if (this.phase() !== 'play') return;
    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      if (!e.repeat) this.catchIt();
      return;
    }
    const n = e.key === '0' ? 10 : Number(e.key);
    if (Number.isInteger(n) && n >= 1) {
      const order = this.trayOrder();
      const id = order[n - 1];
      if (id) {
        e.preventDefault();
        this.throwTo(id);
      }
    }
  }

  /** Everyone but me, in the order they stand around the ring from my left. */
  trayOrder() {
    const n = this.seats.length;
    const out = [];
    for (let k = 1; k < n; k++) out.push(this.seats[(this.myIdx + k) % n]);
    return out;
  }

  // ───── HUD ─────
  mountHud(root) {
    const pc = this.app.device === 'pc';
    const time = h('span', { class: 'chip pp-time display' });
    const mine = h('span', { class: 'chip pp-mine' });
    const top = h('div', { class: 'pp-top', 'data-topbar': '' }, time, h('span', { class: 'pp-title display', text: 'PASS THE PROBLEM' }), mine);
    const status = h('div', { class: 'pp-status display' });
    const toast = h('div', { class: 'pp-toast' }, h('p', { class: 'ppt-big display' }), h('p', { class: 'ppt-sub' }));
    const count = h('div', { class: 'ar-count display' });
    const fx = h('div', { class: 'ar-fx' });
    const catchBtn = h('button', { class: 'pp-catch display', type: 'button', text: 'CATCH!' });
    catchBtn.addEventListener('pointerdown', (ev) => {
      ev.preventDefault();
      this.catchIt();
    });
    const chips = h('div', { class: 'pp-chips' });
    const tray = h('div', { class: 'pp-tray', 'data-occlude': '' }, h('p', { class: 'eyebrow pp-tray-h', text: pc ? 'Throw it to… click or press a number' : 'Throw it to…' }), chips);
    const board = h('ol', { class: 'pp-board', 'data-occlude': '' });
    const hud = h('div', { class: 'pp-hud' + (pc ? ' pc' : '') }, top, fx, status, toast, count, catchBtn, tray, board);
    root.appendChild(hud);
    this.hud = { hud, time, mine, status, toast, count, fx, catchBtn, tray, chips, board };
    // the first time it lands on you: CATCH, then tap a name
    this.coachCatch = new Coach(this.app, root, { target: () => this.hud?.catchBtn, text: 'TAP TO CATCH IT!', when: () => Boolean(this.hud?.catchBtn.classList.contains('on')) });
    this.coach = new Coach(this.app, root, {
      target: () => this.hud?.chipEls?.find((b) => !b.disabled),
      text: () => (this.app.device === 'pc' ? "CLICK A NAME TO THROW IT" : "TAP A NAME TO THROW IT"),
      when: () => Boolean(this.hud?.tray.classList.contains('on')) && !this.hud.catchBtn.classList.contains('on'),
    });
    this.renderTray();
    this.updateHud();
    requestAnimationFrame(() => this.fitCamera());
    setTimeout(() => this.fitCamera(), 400);
  }

  unmountHud() {
    this.hud = null;
  }

  onDevice() {
    this.fitCamera();
  }

  status(text, kind = '') {
    const s = this.hud?.status;
    if (!s) return;
    if (s.textContent !== text) setText(s, text);
    s.className = `pp-status display ${kind}`;
  }

  toast(big, sub, kind) {
    const t = this.hud?.toast;
    if (!t) return;
    setText(t.querySelector('.ppt-big'), big);
    setText(t.querySelector('.ppt-sub'), sub || '');
    t.className = `pp-toast on ${kind || ''}`;
    clearTimeout(this.toastT);
    this.toastT = setTimeout(() => {
      if (this.hud?.toast === t) t.className = `pp-toast ${kind || ''}`;
    }, 2000);
  }

  floater(e, text, kind) {
    const fx = this.hud?.fx;
    if (!fx) return;
    const el = h('span', { class: `ar-float ${kind === 'good' ? 'num' : kind === 'bad' ? 'armor' : 'ko'}`, text });
    fx.appendChild(el);
    // my own doll stands at the front, right on top of the tray: keep my words above it
    const f = { el, x: e.x, z: e.z, y: 1.9 * e.scale, born: performance.now(), clamp: e === this.ents.get(this.me) };
    this.floaters.push(f);
    setTimeout(() => {
      el.remove();
      this.floaters = this.floaters.filter((q) => q !== f);
    }, 900);
  }

  /** The throw tray is always on screen (so the camera never re-frames);
   *  its buttons only wake up while you're holding the problem. */
  renderTray() {
    const e = this.hud;
    if (!e) return;
    const holding = Boolean(this.myProblem()) && this.phase() === 'play';
    e.tray.classList.toggle('on', holding);
    const valid = holding ? new Set(this.validTargets()) : new Set();
    const pc = this.app.device === 'pc';
    const order = this.trayOrder();
    if (!e.chipEls || e.chipEls.length !== order.length) {
      e.chipEls = order.map((id, k) => {
        const P = this.app.player(id);
        const b = h('button', { class: 'pp-chip' + (id === this.app.s.starId ? ' star' : ''), type: 'button' }, pc && k < 10 ? h('span', { class: 'pc-k', text: String((k + 1) % 10) }) : null, h('span', { class: 'pc-n', text: P?.name || '?' }), h('span', { class: 'pc-why' }));
        b.style.setProperty('--c', id === this.app.s.starId ? '#FFC23D' : designById(P?.design || 'coral').outfit);
        b.addEventListener('click', () => this.throwTo(id));
        b.dataset.id = id;
        return b;
      });
      e.chips.replaceChildren(...e.chipEls);
      e.chips.classList.toggle('many', order.length > 9);
    }
    for (const b of e.chipEls) {
      const id = b.dataset.id;
      b.disabled = !valid.has(id);
      b.classList.toggle('busy', holding && !valid.has(id));
      // say why a name can't be picked: no throwing straight back, or their hands are full
      const p = holding ? this.myProblem() : null;
      b.querySelector('.pc-why').textContent = !p || valid.has(id) ? '' : id === p.from ? 'just threw it' : this.busy(id) ? 'hands full' : '';
      b.classList.toggle('gone', !this.ents.get(id)?.on);
    }
  }

  updateHud() {
    const e = this.hud;
    if (!e) return;
    const me = this.ents.get(this.me);
    setText(e.mine, me ? (me.caught ? `Stuck ${me.caught}×` : 'Never stuck') : '');
    e.mine.classList.toggle('bad', Boolean(me?.caught));
    const rows = [...this.ents.values()].sort((a, b) => a.caught - b.caught || a.i - b.i);
    const sig = rows.map((r) => `${r.id}:${r.caught}`).join('|');
    if (sig !== this.boardSig) {
      this.boardSig = sig;
      e.board.replaceChildren(
        h('li', { class: 'pb-head', text: 'Fewest times stuck' }),
        ...rows.map((r) => h('li', { class: (r.id === this.me ? 'me' : '') + (r.id === this.app.s.starId ? ' star' : '') }, h('span', { class: 'pb-n', text: r.id === this.me ? 'You' : this.app.name(r.id) }), h('span', { class: 'pb-c', text: r.caught ? '💥'.repeat(Math.min(4, r.caught)) + (r.caught > 4 ? `×${r.caught}` : '') : '—' }))),
      );
    }
  }

  frameHud() {
    const e = this.hud;
    if (!e) return;
    const s = this.app.s;
    const phase = s.phase.name;
    if (phase === 'countdown') {
      const left = Math.ceil(Math.max(0, (s.phase.endsAt - serverNow()) / 1000));
      const txt = left > 0 ? String(left) : 'GO!';
      if (e.count.textContent !== txt) {
        e.count.textContent = txt;
        e.count.classList.remove('pop');
        void e.count.offsetWidth;
        e.count.classList.add('pop');
        if (left > 0) sfx.count();
        else sfx.go();
      }
      e.count.style.display = '';
    } else e.count.style.display = 'none';
    const gt = this.gtMs();
    const left = phase === 'play' ? Math.max(0, this.duration - gt / 1000) : this.duration;
    setText(e.time, clock(left));
    e.time.classList.toggle('urgent', phase === 'play' && left <= 8);
    const mine = this.myProblem();
    const inc = this.incoming();
    const canCatch = mine && mine.st === ST_LAND;
    e.catchBtn.classList.toggle('on', Boolean(canCatch) && phase === 'play');
    if (phase === 'play') {
      if (canCatch) this.status(this.app.device === 'pc' ? 'CATCH IT! (or throw it on)' : 'CATCH IT — OR THROW IT ON', 'hot');
      else if (mine) this.status(gt < mine.canThrowAt ? (mine.fumbled ? 'FUMBLED… HANG ON' : 'GOT IT!') : 'THROW IT!', 'hot');
      else if (inc) this.status('INCOMING!', 'warn');
      else this.status('Safe. For now.', '');
    } else if (phase === 'countdown') this.status('Get ready…', '');
    const trayKey = phase === 'play' && mine ? `${mine.id}:${mine.st}:${gt >= mine.canThrowAt ? 1 : 0}` : '';
    if (trayKey !== this.trayKey) {
      this.trayKey = trayKey;
      this.renderTray();
    }
    // comic words follow the world
    const cam = this.sc.camera;
    const v = this.tmpP || (this.tmpP = new THREE.Vector3());
    const W = window.innerWidth;
    const H = window.innerHeight;
    for (const f of this.floaters) {
      const a = (performance.now() - f.born) / 900;
      v.set(f.x, f.y + a * 0.6, f.z).project(cam);
      let sy = (-v.y * 0.5 + 0.5) * H;
      if (f.clamp) sy = Math.min(sy, H - (this.trayH || 0) - 40);
      f.el.style.transform = `translate3d(${((v.x * 0.5 + 0.5) * W).toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -50%)`;
    }
  }

  // ───── frame ─────
  frame(dt) {
    if (!this.seats.length) return;
    const now = performance.now();
    const t = now / 1000;
    const gt = this.gtMs();
    const phase = this.phase();
    const valid = this.myProblem() ? new Set(this.validTargets()) : null;
    for (const e of this.ents.values()) {
      const holds = [...this.probs.values()].some((p) => p.holder === e.id && (p.st === ST_LAND || p.st === ST_HOLD));
      if (now < (e.until || 0)) {
        // finishing a throw or a burst reaction
      } else if (phase === 'results' || (phase === 'play' && gt >= this.duration * 1000)) e.ch.setState(e.caught === 0 ? 'victory' : 'defeat');
      else if (holds) e.ch.setState('hoist');
      else if (!e.on) e.ch.setState('sit');
      else e.ch.setState(this.incomingFor(e.id) ? 'surprised' : 'idle');
      e.ch.update(dt);
      // targets light up while you hold it
      const lit = valid?.has(e.id);
      e.pad.material = lit ? e.litMat : e.padMat;
      e.pad.scale.setScalar(lit ? 1.08 + Math.sin(t * 8) * 0.04 : 1);
      this.sc.labels.set(`p${e.i}`, e.ch.head, this.app.name(e.id), { star: e.id === this.app.s.starId, you: e.id === this.me, off: !e.on, small: e.id !== this.me && this.seats.length > 8, lift: holds ? 0.62 : 0 });
    }
    // problems
    const tmp = this.tmpA || (this.tmpA = new THREE.Vector3());
    const tmpB = this.tmpB || (this.tmpB = new THREE.Vector3());
    for (const p of this.probs.values()) {
      const m = p.m;
      if (p.st === ST_FLY || p.st === ST_DROP) {
        const from = p.st === ST_DROP ? tmp.set(0, 2.6, 0) : this.handPos(p.from, tmp);
        const to = this.handPos(p.to, tmpB);
        const k = Math.max(0, Math.min(1, (gt - p.t0) / Math.max(1, p.arriveAt - p.t0)));
        const arc = p.st === ST_DROP ? 0.6 : 1.1 + from.distanceTo(to) * 0.18;
        m.position.lerpVectors(from, to, k);
        m.position.y += Math.sin(k * Math.PI) * arc;
        m.rotation.x += dt * 9;
        m.rotation.z += dt * 4;
      } else if (p.holder) {
        this.handPos(p.holder, tmp);
        m.position.lerp(tmp, 1 - Math.exp(-22 * dt));
        m.rotation.x *= 0.8;
        m.rotation.z *= 0.8;
        const holderEnt = this.ents.get(p.holder);
        if (holderEnt) m.rotation.y = holderEnt.a + Math.PI;
      }
      // ticking: faster the longer it has existed (public information only)
      const age = Math.max(0, gt - p.spawnAt);
      const hz = 1.6 + Math.min(1, age / PASS.dangerMs) * 4.5 + Math.max(0, age - PASS.dangerMs) / 1000;
      const tick = Math.max(0, Math.sin(t * hz * Math.PI * 2));
      const amp = this.app.reduced ? 0.02 : 0.07;
      m.userData.body.scale.set(1 + tick * amp, 1 - tick * amp, 1 + tick * amp);
      const danger = age > PASS.dangerMs;
      m.userData.spark.visible = Math.sin(t * hz * 9) > -0.4;
      m.userData.glow.scale.setScalar((0.1 + tick * 0.06) * (danger ? 1.6 : 1));
      if (p.holder === this.me && phase === 'play' && now - this.lastTick > 1000 / hz) {
        this.lastTick = now;
        sfx.click();
      }
    }
    // shockwave
    const R = this.ring;
    if (R.t < 1) {
      R.t = Math.min(1, R.t + dt / 0.5);
      const e2 = 1 - Math.pow(1 - R.t, 3);
      R.m.scale.set(2.6 * e2 + 0.01, 2.6 * e2 + 0.01, 1);
      R.m.material.opacity = (1 - R.t) * 0.9;
      if (R.t >= 1) R.m.visible = false;
    }
    this.disp.scale.lerp(new THREE.Vector3(1, 1, 1), 1 - Math.exp(-10 * dt));
    this.sparks.update(dt);
    if (this.shake > 0) {
      const cam = this.sc.camera;
      this.shake = Math.max(0, this.shake - dt * 1.4);
      cam.position.x += (Math.random() - 0.5) * this.shake * 0.12;
      cam.position.y += (Math.random() - 0.5) * this.shake * 0.1;
    }
    this.sc.labels.update(this.sc.camera);
    this.frameHud();
  }

  incomingFor(id) {
    for (const p of this.probs.values()) if (p.st === ST_FLY && p.to === id) return true;
    return false;
  }

  // ───── harness ─────
  bot(now, skill = 0.8) {
    if (this.phase() !== 'play') return;
    const p = this.myProblem();
    if (!p) {
      this.botHoldAt = 0;
      return;
    }
    if (p.st === ST_LAND) {
      if (!this.botSeenLand) this.botSeenLand = now;
      if (now - this.botSeenLand > 200 + (1 - skill) * 900) this.catchIt();
      return;
    }
    this.botSeenLand = 0;
    if (!this.botHoldAt) this.botHoldAt = now + 250 + Math.random() * (1400 - skill * 800);
    if (now >= this.botHoldAt) {
      const ts = this.validTargets();
      if (ts.length) this.throwTo(ts[Math.floor(Math.random() * ts.length)]);
      this.botHoldAt = 0;
    }
  }

  dispose() {
    window.removeEventListener('keydown', this.onKey);
    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('pointerdown', this.onDown);
    clearTimeout(this.toastT);
    this.sc.labels.clear();
    this.sc.labels.root.remove();
  }
}

// ───── how-to practice: catch it, then throw it to a dummy ─────
export function passPractice(app) {
  const pc = () => app.device === 'pc';
  let thrown = 0;
  let caught = 0;
  let state = 'hold'; // hold | fly | land | away
  let landAt = 0;
  const ball = h('span', { class: 'ppp-ball' }, h('span', { class: 'ppp-fuse' }));
  const you = h('span', { class: 'ppp-you', text: 'YOU' });
  const dummies = ['A', 'B', 'C'].map((k, i) => h('button', { class: 'ppp-dummy', type: 'button', style: { left: `${18 + i * 32}%` }, text: k }));
  const field = h('div', { class: 'ppp-field' }, ...dummies, you, ball);
  const catchBtn = h('button', { class: 'ppp-catch display', type: 'button', text: 'CATCH!' });
  const prompt = h('p', { class: 'sp-prompt' });
  const chips = h('div', { class: 'p-chips' });
  const el = h('div', { class: 'practice pp-practice' }, h('p', { class: 'eyebrow', text: 'Try it' }), prompt, field, catchBtn, chips);
  let timer = null;
  const place = (where) => {
    ball.style.left = where.left;
    ball.style.top = where.top;
  };
  const home = { left: '50%', top: '78%' };
  place(home);
  const paint = () => {
    if (state === 'hold') prompt.textContent = pc() ? 'Click a dummy to throw it' : 'Tap a dummy to throw it';
    else if (state === 'land') prompt.textContent = pc() ? 'Press Space to catch!' : 'Tap CATCH!';
    else prompt.textContent = 'Here it comes back…';
    if (thrown >= 1 && caught >= 1 && state === 'hold') prompt.innerHTML = '<b>That’s the game.</b> Don’t be holding it when it pops.';
    catchBtn.classList.toggle('on', state === 'land');
    dummies.forEach((d) => (d.disabled = state !== 'hold'));
    chips.replaceChildren(h('span', { class: 'p-chip' + (thrown ? ' ok' : ''), text: thrown ? '✓ Throw' : 'Throw' }), h('span', { class: 'p-chip' + (caught ? ' ok' : ''), text: caught ? '✓ Catch' : 'Catch' }));
  };
  const doCatch = () => {
    if (state !== 'land') return;
    state = 'hold';
    caught++;
    sfx.pop();
    haptic(12);
    ball.classList.remove('wob');
    void ball.offsetWidth;
    ball.classList.add('wob');
    paint();
  };
  dummies.forEach((d) =>
    d.addEventListener('click', () => {
      if (state !== 'hold') return;
      state = 'away';
      thrown++;
      sfx.swoosh();
      place({ left: d.style.left, top: '22%' });
      paint();
      clearTimeout(timer);
      timer = setTimeout(() => {
        state = 'fly';
        place(home);
        sfx.swoosh();
        timer = setTimeout(() => {
          state = 'land';
          landAt = performance.now();
          sfx.thud();
          paint();
          timer = setTimeout(() => {
            if (state === 'land') {
              state = 'hold';
              paint();
            }
          }, 1800);
        }, 520);
      }, 900);
    }),
  );
  catchBtn.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    doCatch();
  });
  const onKey = (e) => {
    if (['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)) return;
    if (e.key === ' ') {
      e.preventDefault();
      doCatch();
    }
  };
  window.addEventListener('keydown', onKey);
  paint();
  void landAt;
  return {
    el,
    dispose() {
      clearTimeout(timer);
      window.removeEventListener('keydown', onKey);
    },
  };
}
