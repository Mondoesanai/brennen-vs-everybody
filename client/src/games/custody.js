// Button Custody — client. A side-on lane of heavy toy crushers that follows
// your team's runner. The keeper rides a button booth behind the lane. Phones
// send only "holding RUN" / "holding the button"; the server moves people,
// drains grip and decides who got flattened.
import * as THREE from 'three';
import { BaseScene, setScene } from '../render/engine.js';
import { G, M, basic, mesh, canvasTexture } from '../render/kit.js';
import { Character } from '../render/character.js';
import { Labels } from '../render/labels.js';
import { Sparks } from '../render/sparks.js';
import { CUSTODY, runnerIndex } from '../../../shared/custody.js';
import { send, serverNow } from '../net.js';
import { h, setText } from '../ui/dom.js';
import { sfx, haptic, crowd } from '../audio.js';
import { clock } from '../ui/util.js';
import { Coach } from '../ui/coach.js';

const OPEN_Y = 2.05; // crusher bottom when fully lifted
const BLOCK_H = 1.25;
const LANE_W = 2.0;
// the keeper's booth hovers above the crushers, a step behind the runner
const BOOTH_Y = 4.25;
const BOOTH_Z = -1.5;

class CustodyScene extends BaseScene {
  constructor() {
    super();
    const sc = this.scene;
    sc.background = new THREE.Color('#1B0F57');
    sc.fog = new THREE.Fog('#1B0F57', 16, 34);
    sc.add(new THREE.HemisphereLight('#E2D6FF', '#2A1670', 0.95));
    const sun = new THREE.DirectionalLight('#FFE9D2', 2.3);
    sun.position.set(-3, 9, 7);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    Object.assign(sun.shadow.camera, { left: -8, right: 8, top: 6, bottom: -4, near: 1, far: 30 });
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.03;
    sc.add(sun, sun.target);
    const rim = new THREE.DirectionalLight('#FF9DBE', 0.6);
    rim.position.set(6, 5, -8);
    sc.add(rim);
    this.sun = sun;
    this.camera.fov = 36;
    this.labels = new Labels('custody');
    this.labels.offsetY = 0.45;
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

function crusherTexture(n) {
  return canvasTexture(256, 256, (g, w, hh) => {
    g.fillStyle = '#FF6B57';
    g.fillRect(0, 0, w, hh);
    g.fillStyle = '#E5503C';
    for (let i = -2; i < 6; i++) {
      g.beginPath();
      g.moveTo(i * 60, hh);
      g.lineTo(i * 60 + 30, hh);
      g.lineTo(i * 60 + 30 + hh, 0);
      g.lineTo(i * 60 + hh, 0);
      g.closePath();
      g.fill();
    }
    g.fillStyle = '#FFF4E0';
    g.beginPath();
    g.roundRect(48, 70, w - 96, hh - 140, 22);
    g.fill();
    g.fillStyle = '#1B1147';
    g.font = '72px "Lilita One", system-ui';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(String(n), w / 2, hh / 2 + 4);
  });
}

export class CustodyClient {
  constructor(app) {
    this.id = 'custody';
    this.app = app;
    this.sc = new CustodyScene();
    this.scene = this.sc.scene;
    this.ents = new Map();
    this.teams = [];
    this.view = []; // per team: {x, v, h, at, ...}
    this.floaters = [];
    this.sparks = new Sparks(this.scene, 260);
    this.camX = 0;
    this.holding = { run: false, hold: false };
    this.keys = new Set();
    this.onKey = this.onKey.bind(this);
    this.onKeyUp = this.onKeyUp.bind(this);
    this.onBlur = () => this.releaseAll();
    window.addEventListener('keydown', this.onKey);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    this.onResize = () => requestAnimationFrame(() => this.fitCamera());
    window.addEventListener('resize', this.onResize);
    this.sc.update = (dt) => this.frame(dt);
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
    return start ? serverNow() - start : -1;
  }

  // ───── roles ─────
  myTeamIdx() {
    return this.teams.findIndex((t) => t.includes(this.me));
  }
  runnerOf(ti) {
    const t = this.teams[ti];
    const v = this.view[ti];
    return t ? t[runnerIndex(t.length, v?.rot || 0)] : null;
  }
  keepersOf(ti) {
    const t = this.teams[ti];
    if (!t || t.length < 2) return [];
    const r = this.runnerOf(ti);
    return t.filter((id) => id !== r);
  }
  /** Role key for the 3-2-1 job card (shared/teach.js). */
  jobRole() {
    const r = this.myRole();
    return r === 'keeper' ? 'keeper' : r === 'runner' || r === 'solo' ? 'runner' : 'all';
  }
  /** Job card names: a runner's partners are the keepers; a keeper's partner is the runner only. */
  jobVars() {
    const ti = this.myTeamIdx();
    if (ti < 0) return {};
    const runner = this.runnerOf(ti);
    const keepers = this.keepersOf(ti);
    const names = (ids) => ids.map((id) => this.app.name(id)).join(' & ');
    return runner === this.me ? { partner: names(keepers) || 'your partner' } : { partner: runner ? this.app.name(runner) : 'your runner' };
  }
  myRole() {
    const ti = this.myTeamIdx();
    if (ti < 0) return 'watch';
    if (this.teams[ti].length === 1) return 'solo';
    return this.runnerOf(ti) === this.me ? 'runner' : 'keeper';
  }

  // ───── setup ─────
  onInit(d) {
    this.duration = d.duration;
    this.startAt = d.startAt || this.startAt;
    if (!this.course) {
      this.course = d.course;
      this.teams = d.teams;
      this.view = this.teams.map(() => ({ x: 0, v: 0, h: 0, rot: 0, flat: 0, fin: null, grip: [], slip: [], hold: [], swap: 0, sq: 0, at: performance.now(), rx: 0, rh: 0 }));
      this.buildLane();
      this.buildCast();
    }
    this.fitCamera();
  }

  buildLane() {
    const sc = this.scene;
    const L = this.course.length;
    sc.add(mesh(G.plane(400, 80), M('#160C48', { rough: 0.95 }), { x: L / 2, y: -0.62, rx: -Math.PI / 2, recv: true }));
    // back wall: tall show panels with a pink rule and a string of marquee bulbs
    const wallTex = canvasTexture(512, 256, (g, w, hh) => {
      for (let i = 0; i < 4; i++) {
        g.fillStyle = i % 2 ? '#2A1888' : '#221470';
        g.fillRect((i * w) / 4, 0, w / 4, hh);
        g.fillStyle = 'rgba(255,244,224,0.07)';
        g.fillRect((i * w) / 4 + 6, 0, 4, hh);
      }
      g.fillStyle = 'rgba(255,143,184,0.35)';
      g.fillRect(0, hh * 0.7, w, 8);
      g.fillStyle = 'rgba(71,181,255,0.18)';
      g.fillRect(0, hh * 0.7 + 14, w, 3);
    });
    wallTex.wrapS = THREE.RepeatWrapping;
    wallTex.repeat.set((L + 80) / 10, 1);
    sc.add(mesh(G.plane(L + 80, 9), new THREE.MeshStandardMaterial({ map: wallTex, roughness: 0.85 }), { x: L / 2, y: 3.9, z: -6.5 }));
    const nb = Math.ceil((L + 80) / 1.3);
    const bulbs = new THREE.InstancedMesh(G.sphere(12), basic('#FFE9B0'), nb);
    const mtx = new THREE.Matrix4();
    for (let i = 0; i < nb; i++) {
      mtx.makeScale(0.09, 0.09, 0.09).setPosition(-40 + i * 1.3, 6.05, -6.4);
      bulbs.setMatrixAt(i, mtx);
    }
    sc.add(bulbs);
    const laneTex = canvasTexture(512, 64, (g, w, hh) => {
      for (let i = 0; i < 8; i++) {
        g.fillStyle = i % 2 ? '#3446E8' : '#2B38C9';
        g.fillRect((i * w) / 8, 0, w / 8, hh);
      }
      g.fillStyle = 'rgba(255,244,224,0.16)';
      g.fillRect(0, hh / 2 - 2, w, 4);
    });
    laneTex.wrapS = THREE.RepeatWrapping;
    laneTex.repeat.set((L + 12) / 4, 1);
    sc.add(mesh(G.box(L + 12, 0.62, LANE_W), new THREE.MeshStandardMaterial({ map: laneTex, roughness: 0.5 }), { x: L / 2, y: -0.31, recv: true }));
    // raised-stage front skirt: coral with a row of warm bulbs
    const skirtTex = canvasTexture(256, 64, (g, w, hh) => {
      g.fillStyle = '#E5503C';
      g.fillRect(0, 0, w, hh);
      g.fillStyle = '#FF6B57';
      g.fillRect(0, 0, w, hh * 0.18);
      for (let i = 0; i < 4; i++) {
        const cx = (i + 0.5) * (w / 4);
        const gr = g.createRadialGradient(cx, hh * 0.58, 2, cx, hh * 0.58, 16);
        gr.addColorStop(0, '#FFF4E0');
        gr.addColorStop(0.45, '#FFD27A');
        gr.addColorStop(1, 'rgba(255,194,61,0)');
        g.fillStyle = gr;
        g.fillRect(cx - 18, hh * 0.58 - 18, 36, 36);
      }
    });
    skirtTex.wrapS = THREE.RepeatWrapping;
    skirtTex.repeat.set((L + 12) / 2.4, 1);
    sc.add(mesh(G.plane(L + 12, 0.6), new THREE.MeshBasicMaterial({ map: skirtTex, toneMapped: false }), { x: L / 2, y: -0.32, z: LANE_W / 2 + 0.005 }));
    for (const z of [-LANE_W / 2 - 0.06, LANE_W / 2 + 0.06]) sc.add(mesh(G.box(L + 12, 0.14, 0.12), M('#FFF4E0', { rough: 0.35 }), { x: L / 2, y: 0.02, z }));
    // start + finish
    sc.add(mesh(G.box(0.18, 0.02, LANE_W), basic('#C5F23A'), { x: 0, y: 0.012 }));
    const flag = canvasTexture(256, 64, (g, w, hh) => {
      for (let i = 0; i < 16; i++) for (let j = 0; j < 4; j++) {
        g.fillStyle = (i + j) % 2 ? '#1B1147' : '#FFF4E0';
        g.fillRect((i * w) / 16, (j * hh) / 4, w / 16, hh / 4);
      }
    });
    const arch = new THREE.Group();
    arch.position.x = L;
    for (const z of [-1.2, 1.2]) arch.add(mesh(G.cyl(0.09, 0.09, 3.2, 12), M('#FFC23D', { rough: 0.3 }), { y: 1.6, z, cast: true }));
    arch.add(mesh(G.plane(2.4, 0.6), new THREE.MeshBasicMaterial({ map: flag, side: THREE.DoubleSide, toneMapped: false }), { y: 3.0, ry: Math.PI / 2 }));
    arch.add(mesh(G.box(0.16, 0.02, LANE_W), basic('#FFF4E0'), { y: 0.012 }));
    sc.add(arch);
    // gates: posts + beam + a chained crusher block
    const postMat = M('#FFF4E0', { rough: 0.35 });
    const chainMat = new THREE.MeshStandardMaterial({ color: '#BFE6FF', roughness: 0.25, metalness: 0.6, emissive: new THREE.Color('#C5F23A'), emissiveIntensity: 0 });
    this.chainMat = chainMat;
    this.gates = this.course.gates.map((gt, i) => {
      const g = new THREE.Group();
      g.position.x = gt.x + gt.w / 2;
      for (const sx of [-1, 1]) for (const z of [-1.18, 1.18]) g.add(mesh(G.rbox(0.18, 3.4, 0.18, 0.05), postMat, { x: (sx * gt.w) / 2 + sx * 0.12, y: 1.7, z, cast: true }));
      g.add(mesh(G.rbox(gt.w + 0.5, 0.2, 2.56, 0.06), M('#4B22C9', { rough: 0.4 }), { y: 3.45, cast: true }));
      const tex = crusherTexture(i + 1);
      const mats = [M('#E5503C', { rough: 0.45 }), M('#E5503C', { rough: 0.45 }), M('#FF6B57', { rough: 0.45 }), M('#C13F2C', { rough: 0.5 }), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.45 }), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.45 })];
      const block = new THREE.Mesh(new THREE.BoxGeometry(gt.w, BLOCK_H, 1.86), mats);
      block.castShadow = true;
      block.receiveShadow = true;
      g.add(block);
      const chains = [-0.6, 0.6].map((z) => {
        const c = mesh(G.cyl(0.035, 0.035, 1, 8), chainMat, { z });
        g.add(c);
        return c;
      });
      // danger stripe on the floor under the gate
      g.add(mesh(G.plane(gt.w, LANE_W), basic('#FFC23D', { opacity: 0.18 }), { y: 0.01, rx: -Math.PI / 2 }));
      this.scene.add(g);
      return { g, block, chains, gt, shake: 0, lastH: 0 };
    });
  }

  buildCast() {
    const ti = Math.max(0, this.myTeamIdx());
    const team = this.teams[ti] || [];
    this.showTeam = ti;
    for (const id of team) {
      const P = this.app.player(id);
      const ch = new Character(P?.design || 'coral', { scale: 0.95 });
      ch.root.traverse((o) => {
        if (o.isMesh) o.castShadow = true;
      });
      this.scene.add(ch.root);
      this.ents.set(id, { id, ch, pos: new THREE.Vector3(), flatK: 0 });
    }
    // keeper booth: a hover platform with one (or two) big buttons
    const booth = new THREE.Group();
    booth.add(mesh(G.rbox(1.9, 0.26, 1.1, 0.1), M('#2A1878', { rough: 0.45 }), { y: 0, cast: true }));
    booth.add(mesh(G.rbox(2.0, 0.06, 1.2, 0.03), M('#FF8FB8', { rough: 0.4 }), { y: 0.15 }));
    for (const x of [-0.75, 0.75]) booth.add(mesh(G.cone(0.16, 0.5, 14), basic('#C5F23A', { opacity: 0.25, add: true }), { x, y: -0.4, rx: Math.PI }));
    const keepersN = Math.max(1, team.length - 1);
    this.buttons = [];
    for (let k = 0; k < Math.min(2, keepersN); k++) {
      const bx = keepersN >= 2 ? (k ? 0.55 : -0.55) : 0.35;
      const base = mesh(G.cyl(0.36, 0.42, 0.18, 28), M('#FFF4E0', { rough: 0.3 }), { x: bx, y: 0.22, z: 0.3, cast: true });
      const cap = mesh(G.hemi(), M('#FF4B3A', { rough: 0.25, emissive: '#FF4B3A', ei: 0.25 }), { x: bx, y: 0.3, z: 0.3, sx: 0.3, sy: 0.2, sz: 0.3, cast: true });
      const ring = mesh(G.torus(0.46, 0.045, Math.PI * 2, 44), basic('#C5F23A'), { x: bx, y: 0.24, z: 0.3, rx: Math.PI / 2 });
      booth.add(base, cap, ring);
      this.buttons.push({ cap, ring, bx, press: 0 });
    }
    booth.position.set(-0.8, BOOTH_Y, BOOTH_Z);
    this.scene.add(booth);
    this.booth = booth;
  }

  // ───── camera ─────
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

  /** Fit a fixed-size window of the lane (a few metres either side of the runner). */
  fitCamera() {
    const cam = this.sc.camera;
    const W = window.innerWidth;
    const H = window.innerHeight;
    const fr = this.freeRect();
    const box = { l: fr.l + 6, t: fr.t + 6, r: fr.r - 6, b: fr.b - 6 };
    if (box.r - box.l < 80 || box.b - box.t < 80) return;
    // phones see a short stretch of lane (the next gate); PCs see two or three
    const phone = W / H < 0.9 || W < 700;
    const half = phone ? 2.7 : 6.2;
    const elev = THREE.MathUtils.degToRad(phone ? 15 : 12);
    this.camCfg = { half, elev, box, W, H };
    if (this.hud?.dock) this.hud.hud.style.setProperty('--dock-h', `${this.hud.dock.offsetHeight}px`);
    this.placeCamera(this.camX, true);
    this.sc.labels.setClip({ top: fr.t + 2, right: W - fr.r, bottom: H - fr.b });
  }

  placeCamera(cx, solve = false) {
    const c = this.camCfg;
    if (!c) return;
    const cam = this.sc.camera;
    const dir = new THREE.Vector3(0, Math.sin(c.elev), Math.cos(c.elev));
    const target = new THREE.Vector3(cx, 1.45, -0.3);
    if (solve || !this.camD) {
      const pts = [new THREE.Vector3(-c.half, -0.45, 1.2), new THREE.Vector3(c.half, -0.45, 1.2), new THREE.Vector3(-c.half, 3.6, -1.2), new THREE.Vector3(c.half, 3.6, -1.2), new THREE.Vector3(-c.half * 0.6, BOOTH_Y + 1.75, BOOTH_Z)];
      let off = { x: (c.box.l + c.box.r) / 2 - c.W / 2, y: (c.box.t + c.box.b) / 2 - c.H / 2 };
      const v = new THREE.Vector3();
      const t0 = new THREE.Vector3(0, 1.45, -0.3);
      const project = (D) => {
        cam.position.copy(t0).addScaledVector(dir, D);
        cam.lookAt(t0);
        cam.setViewOffset(c.W, c.H, -off.x, -off.y, c.W, c.H);
        cam.updateMatrixWorld();
        cam.updateProjectionMatrix();
        const q = { l: Infinity, r: -Infinity, t: Infinity, b: -Infinity };
        for (const p of pts) {
          v.copy(p).project(cam);
          const sx = (v.x * 0.5 + 0.5) * c.W;
          const sy = (-v.y * 0.5 + 0.5) * c.H;
          q.l = Math.min(q.l, sx);
          q.r = Math.max(q.r, sx);
          q.t = Math.min(q.t, sy);
          q.b = Math.max(q.b, sy);
        }
        return q;
      };
      let D = 12;
      for (let pass = 0; pass < 3; pass++) {
        let lo = 2;
        let hi = 80;
        for (let i = 0; i < 22; i++) {
          const mid = (lo + hi) / 2;
          const q = project(mid);
          if (q.r - q.l > c.box.r - c.box.l || q.b - q.t > c.box.b - c.box.t) lo = mid;
          else hi = mid;
        }
        D = hi;
        const q = project(D);
        off = { x: off.x + ((c.box.l + c.box.r) / 2 - (q.l + q.r) / 2), y: off.y + ((c.box.t + c.box.b) / 2 - (q.t + q.b) / 2) };
      }
      this.camD = D;
      this.camOff = off;
      // fog starts behind the action, whatever distance the fit chose
      this.sc.scene.fog.near = D + 4;
      this.sc.scene.fog.far = D + 30;
    }
    cam.position.copy(target).addScaledVector(dir, this.camD);
    cam.lookAt(target);
    cam.setViewOffset(c.W, c.H, -this.camOff.x, -this.camOff.y, c.W, c.H);
    cam.updateProjectionMatrix();
    this.sc.sun.position.set(cx - 3, 9, 7);
    this.sc.sun.target.position.set(cx, 0, 0);
  }

  // ───── network ─────
  onSnap(s) {
    if (s.g !== 'custody' || !this.view.length) return;
    const now = performance.now();
    s.tm.forEach((row, i) => {
      const v = this.view[i];
      if (!v) return;
      const [x, vel, gh, rot, flat, fin, grip, slip, hold, swap, sq] = row;
      if (rot !== v.rot && i === this.myTeamIdx()) this.onSwapLocal();
      Object.assign(v, { x, v: vel, h: gh, rot, flat, fin, grip, slip, hold, swap, sq, at: now });
    });
    this.updateHud();
  }

  onEvent(m) {
    const mine = this.teams[this.showTeam] && `t${this.showTeam}` === m.team;
    // the room reacts to every team (speaker device only)
    if (m.e === 'cu_squash') {
      crowd.laugh({ gap: 3 });
      crowd.ooh({ gap: 3, gain: 0.5 });
    } else if (m.e === 'cu_finish') crowd.applause(false);
    switch (m.e) {
      case 'cu_squash': {
        if (!mine) break;
        const e = this.ents.get(m.runner);
        if (e) {
          e.flatK = 1;
          e.ch.express('hurt', 1.6);
          this.sparks.burst(e.pos.x, 0.3, e.pos.z, ['#FFC23D', '#FFF4E0', '#FF8FB8'], 26, 4, 2.5);
        }
        const kn = m.keeper ? (m.keeper === this.me ? 'YOU' : this.app.name(m.keeper).toUpperCase()) : null;
        const rn = m.runner === this.me ? 'YOU' : this.app.name(m.runner).toUpperCase();
        this.toast(`${rn} GOT FLATTENED`, m.cause === 'slip' ? `${kn === 'YOU' ? 'Your' : `${this.app.name(m.keeper)}'s`} grip ran out.` : kn ? `${kn === 'YOU' ? 'You' : this.app.name(m.keeper)} let go of the button.` : '', 'bad');
        sfx.splat();
        sfx.crash();
        if (m.runner === this.me) haptic([50, 30, 80]);
        this.shake = this.app.reduced ? 0 : 0.4;
        for (const k of this.keepersOf(this.showTeam)) this.ents.get(k)?.ch.express(k === m.keeper && m.cause === 'release' ? 'guilty' : 'surprised', 1.6);
        break;
      }
      case 'cu_slip':
        if (!mine) break;
        if (m.who === this.me) {
          this.toast('GRIP GONE', 'Let go to recover.', 'warn');
          haptic([30, 30, 30]);
          sfx.buzz();
        }
        this.ents.get(m.who)?.ch.express('surprised', 1.2);
        break;
      case 'cu_bonk':
        if (!mine) break;
        this.ents.get(m.runner)?.ch.squash(-0.25);
        if (m.runner === this.me) {
          sfx.bonk();
          haptic(20);
        }
        break;
      case 'cu_swap':
        if (!mine) break;
        this.toast('SWAP!', m.runner === this.me ? 'You run now.' : m.keepers?.includes(this.me) ? 'You hold the gates now.' : '', 'gold');
        sfx.whoosh();
        sfx.whistle();
        haptic([20, 40, 20]);
        break;
      case 'cu_finish': {
        if (mine) {
          this.toast('MADE IT!', 'All the way to the end.', 'good');
          sfx.fanfare();
          for (const e of this.ents.values()) e.ch.express('joy', 2.5);
        }
        break;
      }
      default:
        break;
    }
  }

  onSwapLocal() {
    // roles changed: drop whatever we were holding so nothing carries over
    this.releaseAll();
    this.renderControls();
  }

  // ───── input ─────
  setHold(kind, on) {
    if (this.holding[kind] === on) return;
    this.holding[kind] = on;
    if (this.phase() !== 'play' && on) return;
    send({ t: 'in', k: kind, on });
    if (on) {
      haptic(8);
      this.coach?.done();
    }
  }

  releaseAll() {
    if (this.holding.run) this.setHold('run', false);
    if (this.holding.hold) this.setHold('hold', false);
    this.hud?.act?.classList.remove('down');
  }

  onKey(e) {
    if (['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)) return;
    if (this.phase() !== 'play' && this.phase() !== 'countdown') return;
    const role = this.myRole();
    const runKey = ['ArrowRight', 'd', 'D'].includes(e.key) || (role === 'runner' && e.key === ' ');
    const holdKey = e.key === ' ' && role === 'keeper';
    if (!runKey && !holdKey) return;
    e.preventDefault();
    if (e.repeat) return;
    if (role === 'runner' || role === 'solo') this.setHold('run', true);
    else if (role === 'keeper') this.setHold('hold', true);
    this.hud?.act?.classList.add('down');
  }

  onKeyUp(e) {
    if (![' ', 'ArrowRight', 'd', 'D'].includes(e.key)) return;
    this.releaseAll();
  }

  // ───── HUD ─────
  mountHud(root) {
    const pc = this.app.device === 'pc';
    const time = h('span', { class: 'chip cu-time display' });
    const role = h('span', { class: 'chip cu-role' });
    const top = h('div', { class: 'cu-top', 'data-topbar': '' }, time, h('span', { class: 'cu-title display', text: 'BUTTON CUSTODY' }), role);
    const track = h('div', { class: 'cu-track', 'data-topbar': '' }, h('div', { class: 'cu-rail' }), h('div', { class: 'cu-gates' }), h('div', { class: 'cu-dots' }));
    const status = h('div', { class: 'cu-status display' });
    const toast = h('div', { class: 'cu-toast' }, h('p', { class: 'cut-big display' }), h('p', { class: 'cut-sub' }));
    const fx = h('div', { class: 'ar-fx' });
    const count = h('div', { class: 'ar-count display' });
    const grip = h('div', { class: 'cu-grip' }, h('span', { class: 'cg-label', text: 'GRIP' }), h('div', { class: 'cg-bars' }));
    const act = h('button', { class: 'cu-act display', type: 'button' }, h('span', { class: 'ca-verb' }), h('span', { class: 'ca-sub' }));
    const legend = h('div', { class: 'cu-legend' });
    const dock = h('div', { class: 'cu-dock', 'data-occlude': '' }, grip, act, legend);
    const hud = h('div', { class: 'cu-hud' + (pc ? ' pc' : '') }, top, track, status, fx, toast, count, dock);
    root.appendChild(hud);
    this.hud = { hud, time, role, track, status, toast, fx, count, grip, act, legend, dock };
    // first seconds: a hand on the one button, in plain words
    this.coach = new Coach(this.app, root, {
      target: () => this.hud?.act,
      text: () => (this.myRole() === 'keeper' ? (this.app.device === 'pc' ? "HOLD SPACE TO LIFT THE GATE" : "HOLD TO LIFT THE GATE") : (this.app.device === 'pc' ? "HOLD → TO RUN" : "HOLD HERE TO RUN")),
      when: () => this.myRole() !== 'watch',
      move: 'hold',
    });
    // press = hold; release on up / cancel / lost capture
    const down = (ev) => {
      ev.preventDefault();
      act.setPointerCapture?.(ev.pointerId);
      act.classList.add('down');
      const r = this.myRole();
      if (r === 'runner' || r === 'solo') this.setHold('run', true);
      else if (r === 'keeper') this.setHold('hold', true);
    };
    const up = () => {
      act.classList.remove('down');
      this.releaseAll();
    };
    act.addEventListener('pointerdown', down);
    act.addEventListener('pointerup', up);
    act.addEventListener('pointercancel', up);
    act.addEventListener('lostpointercapture', up);
    act.addEventListener('contextmenu', (e) => e.preventDefault());
    this.renderControls();
    this.renderTrack();
    this.updateHud();
    requestAnimationFrame(() => this.fitCamera());
    setTimeout(() => this.fitCamera(), 400);
  }

  unmountHud() {
    this.releaseAll();
    this.hud = null;
  }

  onDevice() {
    this.renderControls();
    this.fitCamera();
  }

  renderControls() {
    const e = this.hud;
    if (!e) return;
    const role = this.myRole();
    const pc = this.app.device === 'pc';
    const ti = this.myTeamIdx();
    const partnerNames = (ids) => ids.map((id) => this.app.name(id)).join(' & ');
    e.act.className = `cu-act display ${role}`;
    const verb = e.act.querySelector('.ca-verb');
    const sub = e.act.querySelector('.ca-sub');
    if (role === 'runner' || role === 'solo') {
      setText(verb, 'RUN');
      setText(sub, pc ? 'hold → or D' : 'press & hold');
      setText(e.role, 'YOU RUN');
      setText(e.legend, role === 'solo' ? 'The producers are holding your gates.' : `${partnerNames(this.keepersOf(ti))} ${this.keepersOf(ti).length > 1 ? 'hold' : 'holds'} the gates. Tell them when.`);
    } else if (role === 'keeper') {
      setText(verb, 'HOLD');
      setText(sub, pc ? 'hold Space' : 'keeps the gates up');
      setText(e.role, 'YOU HOLD THE GATES');
      const others = this.keepersOf(ti).filter((id) => id !== this.me);
      setText(e.legend, others.length ? `You AND ${partnerNames(others)} must both hold. ${this.app.name(this.runnerOf(ti))} runs.` : `${this.app.name(this.runnerOf(ti))} runs. Lift the gates when they ask.`);
    } else {
      setText(verb, '—');
      setText(sub, '');
      setText(e.role, 'WATCHING');
      setText(e.legend, '');
    }
    e.grip.style.visibility = role === 'keeper' ? '' : 'hidden';
    e.role.className = `chip cu-role ${role}`;
  }

  renderTrack() {
    const e = this.hud;
    if (!e || !this.course) return;
    const L = this.course.length;
    e.track.querySelector('.cu-gates').replaceChildren(...this.course.gates.map((g) => h('i', { style: { left: `${(g.x / L) * 100}%`, width: `${Math.max(0.8, (g.w / L) * 100)}%` } })));
    const my = this.myTeamIdx();
    e.dots = this.teams.map((ids, i) => {
      const d = h('span', { class: 'cu-dot' + (i === my ? ' me' : '') + (ids.includes(this.app.s.starId) ? ' star' : ''), title: ids.map((id) => this.app.name(id)).join(' & ') });
      return d;
    });
    e.track.querySelector('.cu-dots').replaceChildren(...e.dots);
  }

  status(text, kind = '') {
    const s = this.hud?.status;
    if (!s) return;
    if (s.textContent !== text) setText(s, text);
    s.className = `cu-status display ${kind}`;
  }

  toast(big, sub, kind) {
    const t = this.hud?.toast;
    if (!t) return;
    setText(t.querySelector('.cut-big'), big);
    setText(t.querySelector('.cut-sub'), sub || '');
    t.className = `cu-toast on ${kind || ''}`;
    clearTimeout(this.toastT);
    this.toastT = setTimeout(() => {
      if (this.hud?.toast === t) t.className = `cu-toast ${kind || ''}`;
    }, 1800);
  }

  updateHud() {
    const e = this.hud;
    if (!e) return;
    const role = this.myRole();
    if (role !== this.lastRole) {
      this.lastRole = role;
      this.renderControls();
    }
    // grip bars: one per keeper, mine first
    const ti = this.myTeamIdx();
    const v = this.view[ti];
    if (v && role === 'keeper') {
      const ks = this.keepersOf(ti);
      const bars = e.grip.querySelector('.cg-bars');
      if (bars.children.length !== ks.length) bars.replaceChildren(...ks.map((id) => h('div', { class: 'cg-bar' + (id === this.me ? ' me' : '') }, h('i', {}), h('span', { text: id === this.me ? 'You' : this.app.name(id) }))));
      ks.forEach((id, k) => {
        const bar = bars.children[k];
        const g = v.grip?.[k] ?? 1;
        bar.querySelector('i').style.transform = `scaleX(${g.toFixed(3)})`;
        bar.classList.toggle('low', g < 0.3);
        bar.classList.toggle('slip', Boolean(v.slip?.[k]));
      });
    }
    // progress dots
    if (e.dots && this.course) this.view.forEach((tv, i) => (e.dots[i].style.left = `${Math.min(100, (tv.x / this.course.length) * 100)}%`));
  }

  /** The next gate ahead of the runner (or the one they're under). */
  nextGate(x) {
    for (const g of this.course.gates) if (g.x + g.w > x - CUSTODY.rw) return g;
    return null;
  }

  frameHud(dt) {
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
    // contextual coaching from public state
    const ti = this.myTeamIdx();
    const v = this.view[ti];
    const role = this.myRole();
    if (!v || phase !== 'play') {
      this.status(phase === 'countdown' ? (role === 'keeper' ? 'You hold the gates first' : 'You run first') : '', '');
    } else if (v.fin != null) this.status('Made it! Cheer the others on.', 'good');
    else if (v.swap) this.status('SWAPPING…', 'gold');
    else if (v.flat) this.status('FLATTENED', 'bad');
    else {
      const g = this.nextGate(v.rx);
      const dist = g ? g.x - (v.rx + CUSTODY.rw) : 99;
      const under = g && dist < 0;
      if (role === 'runner' || role === 'solo') {
        if (under) this.status(v.rh > 0.8 ? 'GO GO GO' : 'GET OUT!', 'hot');
        else if (dist < 1.4 && v.rh < 0.6) this.status(role === 'solo' ? 'Wait for it…' : `Ask ${this.app.name(this.keepersOf(ti)[0])} to lift it`, 'warn');
        else this.status(dist < 1.4 ? 'It’s up. Go!' : 'Run!', '');
      } else if (role === 'keeper') {
        const mine = this.keepersOf(ti).indexOf(this.me);
        const g2 = v.grip?.[mine] ?? 1;
        if (v.slip?.[mine]) this.status('GRIP GONE: let go', 'bad');
        else if (under && this.holding.hold) this.status('HOLD IT! They’re under it', 'hot');
        else if (under) this.status('THEY’RE UNDER IT!', 'hot');
        else if (this.holding.hold && g2 < 0.35) this.status('Grip running out…', 'warn');
        else if (dist < 1.4) this.status(`${this.app.name(this.runnerOf(ti))} is at a gate`, 'warn');
        else this.status('Rest your grip', '');
      }
    }
    // comic floaters
    const cam = this.sc.camera;
    const tv = this.tmpV || (this.tmpV = new THREE.Vector3());
    const W = window.innerWidth;
    const H = window.innerHeight;
    for (const f of this.floaters) {
      const a = (performance.now() - f.born) / 900;
      tv.copy(f.p).setY(f.p.y + a * 0.6).project(cam);
      f.el.style.transform = `translate3d(${((tv.x * 0.5 + 0.5) * W).toFixed(1)}px, ${((-tv.y * 0.5 + 0.5) * H).toFixed(1)}px, 0) translate(-50%, -50%)`;
    }
    void dt;
  }

  // ───── frame ─────
  frame(dt) {
    if (!this.course || !this.view.length) return;
    const now = performance.now();
    const t = now / 1000;
    const ti = this.showTeam;
    const v = this.view[ti];
    if (!v) return;
    // smooth toward the latest authoritative state (with a short extrapolation)
    const age = Math.min(0.12, (now - v.at) / 1000);
    const px = v.x + v.v * age;
    v.rx += (px - v.rx) * (1 - Math.exp(-18 * dt));
    if (Math.abs(px - v.rx) > 3) v.rx = px;
    v.rh += (v.h - v.rh) * (1 - Math.exp(-22 * dt));
    // gates
    for (const G0 of this.gates) {
      const y = BLOCK_H / 2 + v.rh * OPEN_Y;
      G0.block.position.y = y;
      const top = 3.35;
      const len = Math.max(0.05, top - (y + BLOCK_H / 2));
      for (const c of G0.chains) {
        c.scale.y = len;
        c.position.y = y + BLOCK_H / 2 + len / 2;
      }
      if (G0.lastH > 0.3 && v.rh <= 0.3 && Math.abs(G0.g.position.x - v.rx) < 8) {
        G0.shake = 0.35;
        this.sparks.burst(G0.g.position.x, 0.05, 1.0, ['#FFF4E0', '#CDB48A'], 8, 2.2, 1);
      }
      G0.lastH = v.rh;
      if (G0.shake > 0) {
        G0.shake = Math.max(0, G0.shake - dt * 2);
        G0.block.position.x = Math.sin(t * 60) * 0.03 * G0.shake;
      }
    }
    // the chains light up while somebody is holding the button
    const lit = (v.hold || []).some(Boolean) ? 1 : 0;
    this.chainMat.emissiveIntensity += (lit * 0.9 - this.chainMat.emissiveIntensity) * (1 - Math.exp(-14 * dt));
    if (this.gates.length && v.rh < 0.08 && v.prevH >= 0.08) sfx.thud();
    v.prevH = v.rh;
    // runner + keepers
    const runner = this.runnerOf(ti);
    const keepers = this.keepersOf(ti);
    const boothTarget = new THREE.Vector3(v.rx - 0.8, BOOTH_Y + Math.sin(t * 1.8) * 0.06, BOOTH_Z);
    this.booth.position.lerp(boothTarget, 1 - Math.exp(-6 * dt));
    for (const en of this.ents.values()) {
      const isRunner = en.id === runner;
      if (isRunner) {
        en.pos.set(v.rx, 0, 0);
        en.ch.root.rotation.y = Math.PI / 2;
        const wasFlat = en.flatK >= 1;
        en.flatK = Math.max(v.flat ? 1 : 0, en.flatK - dt * 3);
        if (wasFlat && !v.flat) en.ch.squash(0.5); // pop back into shape
        if (v.fin != null) en.ch.setState('victory');
        else if (v.flat) en.ch.setState('surprised');
        else if (v.v > 0.4) en.ch.setState('run', { speed: Math.min(1, v.v / CUSTODY.runMax) });
        else en.ch.setState('idle');
      } else {
        const k = keepers.indexOf(en.id);
        const b = this.buttons[Math.max(0, Math.min(this.buttons.length - 1, k))];
        en.pos.set(this.booth.position.x + (b ? b.bx : 0) - 0.05, this.booth.position.y + 0.13, this.booth.position.z - 0.25);
        en.ch.root.rotation.y = 0;
        const pressing = v.hold?.[k];
        const slipping = v.slip?.[k];
        if (v.fin != null) en.ch.setState('cheer');
        else if (slipping) en.ch.setState('stumble');
        else if (pressing) en.ch.setState('carry');
        else en.ch.setState(Math.abs((this.nextGate(v.rx)?.x ?? 99) - v.rx) < 1.8 ? 'surprised' : 'idle');
        if (b) {
          b.press += ((pressing ? 1 : 0) - b.press) * (1 - Math.exp(-30 * dt));
          b.cap.scale.y = 0.2 * (1 - b.press * 0.55);
          const g = v.grip?.[k] ?? 1;
          b.ring.scale.setScalar(0.55 + g * 0.45);
          b.ring.material = g < 0.3 ? basic('#FF6B57') : basic('#C5F23A');
        }
        en.flatK = 0;
      }
      en.ch.root.position.copy(en.pos);
      en.ch.update(dt);
      if (en.flatK > 0.001) {
        const f = en.flatK;
        const bs = en.ch.body.scale;
        bs.set(bs.x * (1 + f * 0.6), bs.y * (1 - f * 0.8), bs.z * (1 + f * 0.6));
      }
      this.sc.labels.set(en.id, en.ch.head, en.id === this.me ? 'You' : this.app.name(en.id), { you: en.id === this.me, star: en.id === this.app.s.starId });
    }
    // camera follows the runner, a little ahead
    const ahead = this.camCfg ? this.camCfg.half * 0.35 : 1;
    this.camX += (v.rx + ahead - this.camX) * (1 - Math.exp(-5 * dt));
    this.placeCamera(this.camX);
    if (this.shake > 0) {
      const cam = this.sc.camera;
      this.shake = Math.max(0, this.shake - dt * 1.5);
      cam.position.x += (Math.random() - 0.5) * this.shake * 0.12;
      cam.position.y += (Math.random() - 0.5) * this.shake * 0.12;
    }
    this.sparks.update(dt);
    this.sc.labels.update(this.sc.camera);
    this.frameHud(dt);
  }

  // ───── harness ─────
  bot(now, skill = 0.8) {
    if (this.phase() !== 'play') return;
    const ti = this.myTeamIdx();
    const v = this.view[ti];
    if (!v) return;
    const role = this.myRole();
    const g = this.nextGate(v.x);
    const dist = g ? g.x - (v.x + CUSTODY.rw) : 99;
    const under = g && dist < 0;
    if (role === 'runner' || role === 'solo') {
      // run unless a closed gate is close; hesitate a little like a person
      const wait = !under && dist < 0.35 + (1 - skill) * 0.3 && v.h < 0.75;
      this.setHold('run', !wait && !v.flat);
    } else if (role === 'keeper') {
      const mine = this.keepersOf(ti).indexOf(this.me);
      const grip = v.grip?.[mine] ?? 1;
      if (v.slip?.[mine]) {
        this.setHold('hold', false);
        return;
      }
      const want = (under || (dist < 1.3 && grip > 0.45)) && !v.flat;
      // a sloppy keeper lets go a beat early now and then
      if (!want || (under && skill < 0.7 && Math.random() < 0.004)) this.setHold('hold', false);
      else this.setHold('hold', true);
    }
  }

  dispose() {
    this.releaseAll();
    window.removeEventListener('keydown', this.onKey);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    window.removeEventListener('resize', this.onResize);
    clearTimeout(this.toastT);
    this.sc.labels.clear();
    this.sc.labels.root.remove();
  }
}

// ───── how-to practice: play both roles at once ─────
export function custodyPractice(app) {
  const pc = () => app.device === 'pc';
  const S = { x: 0, h: 0, grip: 1, slip: false, run: false, hold: false, flat: 0, passed: false, flattened: false, lifted: false };
  const gate = { x: 0.52, w: 0.16 };
  const runner = h('span', { class: 'cpp-runner' });
  const block = h('span', { class: 'cpp-block' });
  const gripBar = h('i', {});
  const field = h('div', { class: 'cpp-field' }, h('span', { class: 'cpp-gate', style: { left: `${gate.x * 100}%`, width: `${gate.w * 100}%` } }, block), runner, h('span', { class: 'cpp-flag' }));
  const mk = (label, kind) => {
    const b = h('button', { class: `cpp-btn ${kind}`, type: 'button' }, h('span', { class: 'display', text: label }), h('span', { class: 'cpp-k' }));
    const on = (v) => (ev) => {
      ev.preventDefault();
      if (v) b.setPointerCapture?.(ev.pointerId);
      S[kind] = v;
      b.classList.toggle('down', v);
    };
    b.addEventListener('pointerdown', on(true));
    b.addEventListener('pointerup', on(false));
    b.addEventListener('pointercancel', on(false));
    b.addEventListener('lostpointercapture', on(false));
    return b;
  };
  const holdBtn = mk('HOLD', 'hold');
  const runBtn = mk('RUN', 'run');
  const grip = h('div', { class: 'cpp-grip' }, h('span', { text: 'Grip' }), h('span', { class: 'cpp-gbar' }, gripBar));
  const prompt = h('p', { class: 'sp-prompt' });
  const chips = h('div', { class: 'p-chips' });
  const el = h('div', { class: 'practice cu-practice' }, h('p', { class: 'eyebrow', text: 'Try it: you play both jobs' }), prompt, field, grip, h('div', { class: 'cpp-ctl' }, holdBtn, runBtn), chips);
  const keyDown = (e) => {
    if (['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)) return;
    if (e.key === ' ') {
      e.preventDefault();
      S.hold = true;
      holdBtn.classList.add('down');
    } else if (['ArrowRight', 'd', 'D'].includes(e.key)) {
      e.preventDefault();
      S.run = true;
      runBtn.classList.add('down');
    }
  };
  const keyUp = (e) => {
    if (e.key === ' ') {
      S.hold = false;
      holdBtn.classList.remove('down');
    } else if (['ArrowRight', 'd', 'D'].includes(e.key)) {
      S.run = false;
      runBtn.classList.remove('down');
    }
  };
  window.addEventListener('keydown', keyDown);
  window.addEventListener('keyup', keyUp);
  let last = performance.now();
  let raf = 0;
  const loop = (now) => {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const holding = S.hold && !S.slip;
    if (holding) {
      S.grip = Math.max(0, S.grip - dt / 2.5);
      if (S.grip <= 0) S.slip = true;
    } else {
      S.grip = Math.min(1, S.grip + dt / 1.6);
      if (S.slip && S.grip > 0.3 && !S.hold) S.slip = false;
    }
    S.h = Math.max(0, Math.min(1, S.h + (holding ? dt / 0.34 : -dt / 0.2)));
    if (S.h > 0.9) S.lifted = true;
    const rw = 0.03;
    const inside = S.x + rw > gate.x && S.x - rw < gate.x + gate.w;
    if (S.flat > 0) S.flat -= dt;
    else if (inside && S.h < 0.55) {
      S.flat = 1;
      S.flattened = true;
      S.x = gate.x - 0.08;
      sfx.bonk();
    } else if (S.run) {
      let nx = S.x + dt * 0.22;
      if (S.h < 0.55 && !inside && nx + rw > gate.x && S.x + rw <= gate.x) nx = gate.x - rw - 0.001;
      S.x = nx;
    }
    if (S.x > gate.x + gate.w + 0.05 && !S.passed) {
      S.passed = true;
      sfx.good();
    }
    if (S.x > 0.94) S.x = 0.02;
    runner.style.left = `${S.x * 100}%`;
    runner.classList.toggle('flat', S.flat > 0);
    block.style.transform = `translateY(${(-S.h * 100).toFixed(1)}%)`;
    gripBar.style.transform = `scaleX(${S.grip.toFixed(3)})`;
    grip.classList.toggle('low', S.grip < 0.3);
    const txt = S.passed ? 'That’s it. In the real game, you each have ONE of these buttons.' : S.h > 0.6 ? 'Gate is up: RUN through!' : pc() ? 'Hold Space to lift the gate, → to run' : 'Hold HOLD to lift the gate, then RUN';
    if (prompt.textContent !== txt) prompt.textContent = txt;
    const key = `${S.lifted}|${S.passed}|${S.flattened}`;
    if (key !== chips.dataset.k) {
      chips.dataset.k = key;
      chips.replaceChildren(h('span', { class: 'p-chip' + (S.lifted ? ' ok' : ''), text: S.lifted ? '✓ Lift' : 'Lift' }), h('span', { class: 'p-chip' + (S.passed ? ' ok' : ''), text: S.passed ? '✓ Get through' : 'Get through' }), ...(S.flattened ? [h('span', { class: 'p-chip', text: 'Flattened once. It happens.' })] : []));
    }
    holdBtn.querySelector('.cpp-k').textContent = pc() ? 'Space' : '';
    runBtn.querySelector('.cpp-k').textContent = pc() ? '→' : '';
    raf = requestAnimationFrame(loop);
  };
  raf = requestAnimationFrame(loop);
  return {
    el,
    dispose() {
      cancelAnimationFrame(raf);
      window.removeEventListener('keydown', keyDown);
      window.removeEventListener('keyup', keyUp);
    },
  };
}
