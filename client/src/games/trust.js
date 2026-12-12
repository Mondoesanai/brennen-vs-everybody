// The Trust Account — client. A toy vault on stage, the star and his chosen
// partner on pedestals with face-down cards over their heads, and everyone
// else on the bleachers. Choices only exist on the server until the reveal;
// this file draws locks, flips cards and throws coins.
import * as THREE from 'three';
import { BaseScene, setScene } from '../render/engine.js';
import { G, M, basic, mesh, canvasTexture } from '../render/kit.js';
import { Character } from '../render/character.js';
import { Labels } from '../render/labels.js';
import { Sparks } from '../render/sparks.js';
import { setPortrait } from '../render/portraits.js';
import { TRUST, trustPayoff } from '../../../shared/trust.js';
import { fmtPoints } from '../../../shared/scoring.js';
import { send, serverNow } from '../net.js';
import { h, btn, setText } from '../ui/dom.js';
import { sfx, haptic } from '../audio.js';
import { clock } from '../ui/util.js';

const fmt = fmtPoints;
const signed = (n) => (n > 0 ? `+${fmt(n)}` : n < 0 ? `−${fmt(-n)}` : '±0');
const STAR_POS = new THREE.Vector3(-1.75, 0, 0.95);
const PART_POS = new THREE.Vector3(1.75, 0, 0.95);
const CHOICE = {
  trust: { label: 'TRUST', bg: '#FFC23D', ink: '#1B1147', icon: 'heart' },
  protect: { label: 'PROTECT', bg: '#47B5FF', ink: '#1B1147', icon: 'shield' },
  help: { label: 'HELP', bg: '#C5F23A', ink: '#1B1147', icon: 'hands' },
  steal: { label: 'STEAL', bg: '#FF6B57', ink: '#FFF4E0', icon: 'bag' },
};

class TrustScene extends BaseScene {
  constructor() {
    super();
    const sc = this.scene;
    sc.background = new THREE.Color('#170D4F');
    sc.fog = new THREE.Fog('#170D4F', 18, 42);
    sc.add(new THREE.HemisphereLight('#E2D6FF', '#2A1670', 0.9));
    const sun = new THREE.DirectionalLight('#FFE9D2', 2.2);
    sun.position.set(-4, 10, 9);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    Object.assign(sun.shadow.camera, { left: -6, right: 6, top: 6, bottom: -6, near: 2, far: 40 });
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.03;
    sc.add(sun, sun.target);
    const rim = new THREE.DirectionalLight('#FFB86B', 0.8);
    rim.position.set(6, 5, -8);
    sc.add(rim);
    this.sun = sun;
    this.camera.fov = 32;
    this.labels = new Labels('trust');
    this.labels.offsetY = 0.5;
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

// ───── card art ─────
function drawIcon(g, kind, x, y, s, color) {
  g.save();
  g.translate(x, y);
  g.fillStyle = color;
  g.strokeStyle = color;
  g.lineWidth = s * 0.1;
  g.lineJoin = 'round';
  g.beginPath();
  if (kind === 'heart') {
    g.moveTo(0, s * 0.42);
    g.bezierCurveTo(-s * 0.9, -s * 0.1, -s * 0.45, -s * 0.75, 0, -s * 0.28);
    g.bezierCurveTo(s * 0.45, -s * 0.75, s * 0.9, -s * 0.1, 0, s * 0.42);
    g.fill();
  } else if (kind === 'shield') {
    g.moveTo(0, -s * 0.5);
    g.lineTo(s * 0.42, -s * 0.34);
    g.quadraticCurveTo(s * 0.42, s * 0.25, 0, s * 0.52);
    g.quadraticCurveTo(-s * 0.42, s * 0.25, -s * 0.42, -s * 0.34);
    g.closePath();
    g.fill();
  } else if (kind === 'hands') {
    // two coins stacked: sharing
    for (const [dx, dy] of [[-0.2, 0.12], [0.2, -0.06]]) {
      g.beginPath();
      g.ellipse(dx * s, dy * s, s * 0.3, s * 0.3, 0, 0, Math.PI * 2);
      g.fill();
    }
  } else if (kind === 'bag') {
    g.ellipse(0, s * 0.12, s * 0.42, s * 0.38, 0, 0, Math.PI * 2);
    g.fill();
    g.beginPath();
    g.moveTo(-s * 0.16, -s * 0.22);
    g.lineTo(-s * 0.26, -s * 0.5);
    g.lineTo(s * 0.26, -s * 0.5);
    g.lineTo(s * 0.16, -s * 0.22);
    g.closePath();
    g.fill();
  } else if (kind === 'lock') {
    g.lineWidth = s * 0.12;
    g.beginPath();
    g.arc(0, -s * 0.12, s * 0.24, Math.PI, 0);
    g.stroke();
    g.beginPath();
    g.roundRect(-s * 0.38, -s * 0.12, s * 0.76, s * 0.56, s * 0.08);
    g.fill();
  }
  g.restore();
}

function drawCard(g, w, hh, kind) {
  g.clearRect(0, 0, w, hh);
  const pad = 10;
  const r = 44;
  let bg = '#FFF4E0';
  let ink = '#1B1147';
  let title = '?';
  let icon = null;
  if (kind === 'lock') {
    bg = '#1B1147';
    ink = '#C5F23A';
    title = 'LOCKED';
    icon = 'lock';
  } else if (CHOICE[kind]) {
    ({ bg, ink, label: title, icon } = CHOICE[kind]);
  }
  g.fillStyle = 'rgba(10,3,46,0.35)';
  g.beginPath();
  g.roundRect(pad, pad + 10, w - pad * 2, hh - pad * 2, r);
  g.fill();
  g.fillStyle = bg;
  g.beginPath();
  g.roundRect(pad, pad, w - pad * 2, hh - pad * 2 - 6, r);
  g.fill();
  g.strokeStyle = kind === 'q' ? '#CDB48A' : 'rgba(255,255,255,0.45)';
  g.lineWidth = 8;
  g.beginPath();
  g.roundRect(pad + 14, pad + 14, w - pad * 2 - 28, hh - pad * 2 - 34, r - 14);
  g.stroke();
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  if (kind === 'q') {
    g.fillStyle = '#4B22C9';
    g.font = '300px "Lilita One", system-ui';
    g.fillText('?', w / 2, hh / 2 + 10);
    return;
  }
  if (icon) drawIcon(g, icon, w / 2, hh * 0.38, 180, ink);
  let size = 96;
  g.font = `${size}px "Lilita One", system-ui`;
  while (g.measureText(title).width > w - 70 && size > 40) {
    size -= 4;
    g.font = `${size}px "Lilita One", system-ui`;
  }
  g.fillStyle = ink;
  g.fillText(title, w / 2, hh * 0.76);
}

class FlipCard {
  constructor() {
    this.front = canvasTexture(400, 520, (g, w, hh) => drawCard(g, w, hh, 'q'));
    this.back = canvasTexture(400, 520, (g, w, hh) => drawCard(g, w, hh, 'q'));
    const mat = (t) => new THREE.MeshBasicMaterial({ map: t, transparent: true, toneMapped: false, fog: false });
    this.group = new THREE.Group();
    const f = mesh(G.plane(0.82, 1.066), mat(this.front));
    const b = mesh(G.plane(0.82, 1.066), mat(this.back), { ry: Math.PI });
    this.group.add(f, b);
    this.kind = 'q';
    this.flip = 0; // 0 front, 1 back
    this.flipV = 0;
    this.target = 0;
    this.pop = 0;
    this.group.visible = false;
  }
  setFront(kind) {
    if (this.kind === kind) return;
    this.kind = kind;
    drawCard(this.front.image.getContext('2d'), 400, 520, kind);
    this.front.needsUpdate = true;
    this.pop = 1;
  }
  reveal(kind, instant) {
    drawCard(this.back.image.getContext('2d'), 400, 520, kind);
    this.back.needsUpdate = true;
    this.target = 1;
    if (instant) this.flip = 1;
  }
  update(dt, t) {
    // springy flip with a little overshoot
    const k = 90;
    const d = 11;
    this.flipV += ((this.target - this.flip) * k - this.flipV * d) * dt;
    this.flip += this.flipV * dt;
    this.pop = Math.max(0, this.pop - dt * 3);
    this.group.rotation.y = this.flip * Math.PI;
    this.group.rotation.z = Math.sin(t * 1.6) * 0.03;
    const s = 1 + this.pop * 0.18 + Math.max(0, Math.sin(this.flip * Math.PI)) * 0.12;
    this.group.scale.setScalar(s);
  }
}

export class TrustClient {
  constructor(app) {
    this.id = 'trust';
    this.app = app;
    this.sc = new TrustScene();
    this.scene = this.sc.scene;
    this.ents = new Map();
    this.snap = null;
    this.partner = null;
    this.sel = null;
    this.pickSel = null;
    this.lockedWho = new Set();
    this.reveal = null;
    this.coins = [];
    this.floaters = [];
    this.sparks = new Sparks(this.scene, 300);
    this.onKey = this.onKey.bind(this);
    window.addEventListener('keydown', this.onKey);
    this.onResize = () => requestAnimationFrame(() => this.fitCamera());
    window.addEventListener('resize', this.onResize);
    this.sc.update = (dt) => this.frame(dt);
    this.buildStage();
    setScene(this.sc);
  }

  get me() {
    return this.app.s.you;
  }
  get starId() {
    return this.app.s.starId;
  }
  phase() {
    return this.app.s?.phase?.name;
  }
  role() {
    if (this.me === this.starId) return 'star';
    if (this.me === this.partner) return 'partner';
    if (this.contestants?.includes(this.me)) return 'jury';
    return 'watch';
  }
  step() {
    return this.snap?.step || 'pick';
  }

  // ───── setup ─────
  onInit(d) {
    this.stake = d.stake;
    this.contestants = d.contestants;
    this.facts = d.facts || this.facts || null;
    this.ms = d.ms;
    if (!this.ents.size) this.buildCast();
    this.drawPlaque();
    this.fitCamera();
    this.renderSheet(true);
  }

  buildStage() {
    const sc = this.scene;
    sc.add(mesh(G.plane(120, 120), M('#140B45', { rough: 0.95 }), { y: -0.02, rx: -Math.PI / 2, recv: true }));
    sc.add(mesh(G.cyl(4.2, 4.5, 0.36, 72), M('#3A22A8', { rough: 0.55 }), { y: -0.18, z: 0.2, recv: true }));
    const floorTex = canvasTexture(512, 512, (g, w) => {
      const c = w / 2;
      for (let i = 0; i < 16; i++) {
        g.fillStyle = i % 2 ? '#3446E8' : '#2B38C9';
        g.beginPath();
        g.moveTo(c, c);
        g.arc(c, c, c, (i / 16) * Math.PI * 2, ((i + 1) / 16) * Math.PI * 2);
        g.closePath();
        g.fill();
      }
      g.strokeStyle = 'rgba(255,194,61,0.5)';
      g.lineWidth = 6;
      g.beginPath();
      g.arc(c, c, c * 0.42, 0, Math.PI * 2);
      g.stroke();
    });
    sc.add(mesh(G.circle(4.1, 72), new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.45 }), { y: 0.005, z: 0.2, rx: -Math.PI / 2, recv: true }));
    sc.add(mesh(G.torus(4.2, 0.1, Math.PI * 2, 96), M('#FFF4E0', { rough: 0.3 }), { y: 0.01, z: 0.2, rx: Math.PI / 2 }));
    // pedestals
    this.starPad = mesh(G.cyl(0.6, 0.66, 0.26, 36), M('#FFC23D', { rough: 0.35 }), { x: STAR_POS.x, y: 0.13, z: STAR_POS.z, cast: true, recv: true });
    this.partPad = mesh(G.cyl(0.6, 0.66, 0.26, 36), M('#FF6B57', { rough: 0.35 }), { x: PART_POS.x, y: 0.13, z: PART_POS.z, cast: true, recv: true });
    sc.add(this.starPad, this.partPad);
    // spotlight cones
    this.cones = [STAR_POS, PART_POS].map((p, i) => {
      const c = mesh(G.cone(1.0, 6, 28), basic(i ? '#FF8FB8' : '#FFD98A', { opacity: 0.07, add: true }), { x: p.x, y: 3.1, z: p.z });
      sc.add(c);
      return c;
    });
    this.buildVault();
    // the cards
    this.starCard = new FlipCard();
    this.partCard = new FlipCard();
    sc.add(this.starCard.group, this.partCard.group);
    this.starCard.group.visible = true;
    // back wall bulbs
    const bulbs = new THREE.InstancedMesh(G.sphere(10), M('#FFF4E0', { emissive: '#FFD98A', ei: 1.6 }), 48);
    const m4 = new THREE.Matrix4();
    for (let i = 0; i < 48; i++) {
      const a = (i / 48) * Math.PI * 2;
      m4.compose(new THREE.Vector3(Math.cos(a) * 4.3, 0.04, 0.2 + Math.sin(a) * 4.3), new THREE.Quaternion(), new THREE.Vector3(0.08, 0.08, 0.08));
      bulbs.setMatrixAt(i, m4);
    }
    bulbs.instanceMatrix.needsUpdate = true;
    sc.add(bulbs);
  }

  buildVault() {
    const v = new THREE.Group();
    v.position.set(0, 0, 0.35);
    const steel = M('#2E3FE0', { rough: 0.32, metal: 0.25 });
    const gold = M('#FFC23D', { rough: 0.28, metal: 0.55 });
    v.add(mesh(G.rbox(1.5, 1.4, 1.05, 0.16), steel, { y: 0.84, cast: true, recv: true }));
    v.add(mesh(G.rbox(1.6, 0.1, 1.14, 0.04), gold, { y: 1.55 }));
    v.add(mesh(G.rbox(1.6, 0.12, 1.14, 0.04), gold, { y: 0.14 }));
    for (const x of [-0.6, 0.6]) for (const z of [-0.38, 0.38]) v.add(mesh(G.cyl(0.09, 0.11, 0.1, 12), gold, { x, y: 0.05, z }));
    // door on a hinge at its left edge
    const pivot = new THREE.Group();
    pivot.position.set(-0.5, 0.86, 0.56);
    const door = new THREE.Group();
    door.position.x = 0.5;
    door.add(mesh(G.cyl(0.5, 0.5, 0.1, 40), gold, { rx: Math.PI / 2, cast: true }));
    door.add(mesh(G.torus(0.42, 0.03, Math.PI * 2, 40), M('#C4860F', { metal: 0.6, rough: 0.3 }), { z: 0.055 }));
    const dial = new THREE.Group();
    dial.position.z = 0.07;
    dial.add(mesh(G.cyl(0.15, 0.15, 0.08, 28), M('#FFF4E0', { rough: 0.3 }), { rx: Math.PI / 2 }));
    for (let i = 0; i < 3; i++) dial.add(mesh(G.box(0.62, 0.05, 0.05), M('#FFF4E0', { rough: 0.3 }), { z: 0.02, rz: (i * Math.PI) / 3 }));
    door.add(dial);
    pivot.add(door);
    v.add(pivot);
    // stake plaque
    this.plaqueTex = canvasTexture(512, 160, () => {});
    v.add(mesh(G.plane(1.12, 0.35), new THREE.MeshBasicMaterial({ map: this.plaqueTex, transparent: true, toneMapped: false }), { y: 1.82, z: 0.2 }));
    // protection bars (dropped in on PROTECT)
    const bars = new THREE.Group();
    const barMat = M('#BFE6FF', { rough: 0.2, metal: 0.7 });
    for (const x of [-0.36, 0, 0.36]) bars.add(mesh(G.cyl(0.05, 0.05, 1.2, 12), barMat, { x, cast: true }));
    bars.add(mesh(G.cyl(0.04, 0.04, 1.0, 12), barMat, { rz: Math.PI / 2, y: 0.25 }));
    bars.add(mesh(G.cyl(0.04, 0.04, 1.0, 12), barMat, { rz: Math.PI / 2, y: -0.25 }));
    bars.position.set(0, 4, 0.7);
    bars.visible = false;
    v.add(bars);
    // coin piles either side
    const coinGeo = G.cyl(0.13, 0.13, 0.045, 20);
    const pile = new THREE.InstancedMesh(coinGeo, gold, 36);
    const m4 = new THREE.Matrix4();
    let k = 0;
    for (const side of [-1, 1]) {
      for (let s = 0; s < 3; s++) {
        const h0 = 3 + ((s * 7 + (side > 0 ? 2 : 0)) % 4);
        for (let j = 0; j < h0 && k < 36; j++) {
          m4.compose(new THREE.Vector3(side * (0.95 + s * 0.24), 0.03 + j * 0.047, 0.55 - s * 0.18), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, j * 0.6, 0)), new THREE.Vector3(1, 1, 1));
          pile.setMatrixAt(k++, m4);
        }
      }
    }
    pile.count = k;
    pile.castShadow = true;
    v.add(pile);
    this.scene.add(v);
    this.vault = { v, pivot, dial, bars, open: 0, openT: 0, barsT: -1, shake: 0 };
  }

  drawPlaque() {
    const t = this.plaqueTex;
    if (!t) return;
    const g = t.image.getContext('2d');
    const w = t.image.width;
    const hh = t.image.height;
    g.clearRect(0, 0, w, hh);
    g.fillStyle = '#1B1147';
    g.beginPath();
    g.roundRect(6, 6, w - 12, hh - 12, 30);
    g.fill();
    g.strokeStyle = '#FFC23D';
    g.lineWidth = 6;
    g.stroke();
    g.fillStyle = '#FFC23D';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = '96px "Lilita One", system-ui';
    g.fillText(fmt(this.stake || 0), w / 2, hh / 2 + 4);
    t.needsUpdate = true;
  }

  /** Bleacher slots for the jury: rows of up to five behind the vault. */
  jurySlots(n) {
    const out = [];
    const perRow = n <= 5 ? n : Math.ceil(n / Math.ceil(n / 5));
    for (let i = 0; i < n; i++) {
      const row = Math.floor(i / perRow);
      const inRow = Math.min(perRow, n - row * perRow);
      const col = i - row * perRow;
      const span = Math.min(4.6, inRow * 1.0);
      const x = inRow > 1 ? -span / 2 + (span * col) / (inRow - 1) : 0;
      out.push(new THREE.Vector3(x * (row % 2 ? 0.92 : 1), 0.34 + row * 0.42, -1.55 - row * 0.8));
    }
    return out;
  }

  buildCast() {
    const sc = this.scene;
    this.bleachers = new THREE.Group();
    sc.add(this.bleachers);
    const add = (id, scale) => {
      const P = this.app.player(id);
      const ch = new Character(P?.design || 'coral', { scale });
      ch.root.traverse((o) => {
        if (o.isMesh) o.castShadow = true;
      });
      sc.add(ch.root);
      const e = { id, ch, scale, pos: new THREE.Vector3(), target: new THREE.Vector3(), face: 0, faceT: 0, moving: false };
      this.ents.set(id, e);
      return e;
    };
    const star = add(this.starId, 1.12);
    star.pos.copy(STAR_POS).setY(0.26);
    star.target.copy(star.pos);
    star.faceT = 0.38;
    this.contestants.forEach((id) => add(id, 0.86));
    this.layoutJury(true);
    for (const e of this.ents.values()) e.ch.root.position.copy(e.pos);
  }

  layoutJury(snap = false) {
    const jury = this.contestants.filter((id) => id !== this.partner);
    const slots = this.jurySlots(jury.length);
    // bleachers sized to the rows in use
    this.bleachers.clear();
    const rows = new Map();
    slots.forEach((s) => rows.set(s.z, Math.max(rows.get(s.z) || 0, Math.abs(s.x))));
    for (const [z, half] of rows) {
      const y = 0.34 + Math.round((-1.55 - z) / 0.8) * 0.42;
      this.bleachers.add(mesh(G.rbox(half * 2 + 1.1, y, 0.72, 0.06), M('#2A1878', { rough: 0.5 }), { y: y / 2, z, recv: true, cast: true }));
      this.bleachers.add(mesh(G.rbox(half * 2 + 1.14, 0.05, 0.76, 0.02), M('#FF8FB8', { rough: 0.4 }), { y, z }));
    }
    jury.forEach((id, i) => {
      const e = this.ents.get(id);
      e.target.copy(slots[i]);
      e.faceT = 0;
      if (snap) e.pos.copy(slots[i]);
    });
    if (this.partner) {
      const p = this.ents.get(this.partner);
      p.target.copy(PART_POS).setY(0.26);
      p.faceT = -0.38;
      p.scale = 1;
      p.ch.baseScale = p.ch.build.scale;
      p.ch.root.scale.setScalar(p.ch.baseScale);
    }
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

  fitCamera() {
    const cam = this.sc.camera;
    const W = window.innerWidth;
    const H = window.innerHeight;
    const fr = this.freeRect();
    const box = { l: fr.l + 8, t: fr.t + 8, r: fr.r - 8, b: fr.b - 4 };
    if (box.r - box.l < 80 || box.b - box.t < 80) return;
    const elev = THREE.MathUtils.degToRad(W / H < 0.9 ? 22 : 17);
    const dir = new THREE.Vector3(0, Math.sin(elev), Math.cos(elev));
    const n = Math.max(1, (this.contestants?.length || 4) - 1);
    const back = this.jurySlots(n).reduce((a, s) => Math.min(a, s.z), -1.6);
    const wide = n > 5 ? 2.6 : 2.4;
    const pts = [
      new THREE.Vector3(-wide, 0, 1.6), new THREE.Vector3(wide, 0, 1.6),
      new THREE.Vector3(-2.3, 3.55, 0.95), new THREE.Vector3(2.3, 3.55, 0.95),
      new THREE.Vector3(-wide, 2.1, back), new THREE.Vector3(wide, 2.1, back),
    ];
    const target = new THREE.Vector3(0, 1.3, -0.2);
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
    let D = 12;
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
    this.sc.labels.setClip({ top: fr.t + 2, right: W - fr.r, bottom: H - fr.b });
  }

  // ───── network ─────
  onSnap(s) {
    if (s.g !== 'trust') return;
    const prevStep = this.snap?.step;
    this.snap = s;
    if (s.partner && s.partner !== this.partner) this.setPartner(s.partner, null);
    for (const who of [s.locked.star ? this.starId : null, s.locked.partner ? this.partner : null, ...s.locked.jury]) if (who) this.lockedWho.add(who);
    if (s.out && !this.reveal) this.startReveal(s.out);
    if (prevStep !== s.step) this.renderSheet(true);
    else this.renderSheet();
  }

  onEvent(m) {
    switch (m.e) {
      case 'tr_pick':
        this.setPartner(m.partner, m.fact, m.by);
        break;
      case 'tr_lock':
        this.lockedWho.add(m.who);
        if (m.who === this.starId || m.who === this.partner) {
          sfx.latch();
          const e = this.ents.get(m.who);
          e?.ch.squash(0.25);
        } else sfx.click();
        this.renderSheet();
        break;
      case 'tr_reveal':
        this.startReveal(m);
        break;
      default:
        break;
    }
  }

  setPartner(id, fact, by) {
    if (this.partner === id) return;
    this.partner = id;
    this.sel = null;
    this.layoutJury(false);
    this.partCard.group.visible = true;
    this.partCard.pop = 1;
    const e = this.ents.get(id);
    e?.ch.express('surprised', 1.4);
    this.ents.get(this.starId)?.ch.express('smug', 1.2);
    sfx.ding();
    if (id === this.me) haptic([20, 40, 20]);
    const name = id === this.me ? 'YOU' : this.app.name(id).toUpperCase();
    this.banner(by === 'clock' ? `THE CLOCK PICKED ${name}` : `${this.app.starName.toUpperCase()} PICKED ${name}`, fact || '', id === this.me ? 'hot' : '', this.app.device === 'pc' ? 0 : 2600);
    this.fact = fact || this.fact;
    this.renderSheet(true);
  }

  // ───── reveal choreography ─────
  startReveal(o) {
    if (this.reveal) return;
    this.reveal = { o, t0: performance.now(), stage: 0 };
    if (o.partner && o.partner !== this.partner) this.setPartner(o.partner, o.fact);
    this.renderSheet(true);
    sfx.whoosh();
  }

  runReveal() {
    const R = this.reveal;
    if (!R) return;
    const o = R.o;
    const t = performance.now() - R.t0;
    const quick = this.app.reduced;
    const star = this.ents.get(this.starId);
    const part = this.ents.get(o.partner);
    const S = this.app.starName.toUpperCase();
    const P = o.partner === this.me ? 'YOU' : this.app.name(o.partner).toUpperCase();
    const at = (ms, stage, fn) => {
      if (R.stage < stage && t >= ms) {
        R.stage = stage;
        fn();
      }
    };
    at(0, 1, () => this.banner(`${S} CHOSE…`, '', ''));
    at(1400, 2, () => {
      this.starCard.reveal(o.star, quick);
      this.banner(`${S} CHOSE ${CHOICE[o.star].label}`, o.defaulted?.star ? 'No answer in time: PROTECT.' : '', o.star === 'trust' ? 'gold' : 'sky');
      sfx.latch();
      if (o.star === 'protect') this.vault.barsT = 0;
      else this.vault.shake = 0.6;
      star?.ch.express(o.star === 'trust' ? 'happy' : 'smug', 2);
    });
    at(2900, 3, () => this.banner(`${P} CHOSE…`, '', ''));
    at(4400, 4, () => {
      this.partCard.reveal(o.choice, quick);
      const steal = o.choice === 'steal';
      this.banner(`${P} CHOSE ${CHOICE[o.choice].label}`, o.defaulted?.partner ? 'No answer in time: counted as HELP.' : '', steal ? 'bad' : 'lime');
      if (steal) sfx.glitch();
      else sfx.good();
      part?.ch.express(steal ? 'smug' : 'joy', 2.2);
      if (steal && o.star === 'trust') star?.ch.express('surprised', 2);
      for (const e of this.ents.values()) if (e !== star && e !== part) e.ch.express(steal ? 'surprised' : 'happy', 1.6);
    });
    at(5600, 5, () => {
      const lines = {
        split: ['THE ACCOUNT DOUBLED', 'They split the bonus.'],
        stolen: [`${P} TOOK ${fmt(o.pay.partner)}`, `Straight out of ${this.app.starName}'s score.`],
        safe: ['SAFE. BORING. EFFECTIVE.', 'A small bonus each.'],
        caught: ['THE VAULT WAS LOCKED', `${this.app.starName} saw it coming.`],
      };
      const [big, sub] = lines[o.key] || ['', ''];
      this.banner(big, sub, o.key === 'stolen' ? 'bad' : o.key === 'caught' ? 'sky' : 'gold');
      if (o.key === 'split' || o.key === 'stolen') this.vault.openT = 0;
      if (o.pay.star) this.payout(star, o.pay.star);
      if (o.pay.partner) this.payout(part, o.pay.partner);
      if (o.key === 'stolen' || o.key === 'caught') sfx.crowd(false);
      else sfx.crowd(true);
      if (o.pay.star > 0 || o.pay.partner > 0) sfx.cash();
      const mine = o.partner === this.me ? o.pay.partner : this.me === this.starId ? o.pay.star : 0;
      if (mine) haptic(mine > 0 ? [20, 30, 20] : [60, 40, 60]);
    });
    at(6900, 6, () => {
      const n = (o.jury?.help?.length || 0) + (o.jury?.steal?.length || 0);
      if (n) {
        const right = o.right?.length || 0;
        this.banner(right === n ? 'EVERYBODY CALLED IT' : right ? `${right} OF ${n} CALLED IT` : 'NOBODY SAW THAT COMING', right ? `+${TRUST.predictBonus} each` : '', '');
        for (const id of o.right || []) {
          const e = this.ents.get(id);
          if (e) {
            e.ch.setState('cheer');
            e.until = performance.now() + 1400;
            this.floater(e, `+${TRUST.predictBonus}`, 'good');
          }
        }
      }
      this.renderSheet(true);
    });
  }

  payout(e, amount) {
    if (!e) return;
    this.floater(e, signed(amount), amount > 0 ? 'good' : 'bad');
    if (amount < 0) {
      e.ch.setState('defeat');
      e.until = performance.now() + 2400;
      return;
    }
    e.ch.setState('victory');
    e.until = performance.now() + 2400;
    // coins arc from the vault door to the winner
    const n = Math.min(16, 4 + Math.round(amount / 100));
    const from = new THREE.Vector3(0, 0.95, 1.0);
    for (let i = 0; i < n; i++) {
      const c = mesh(G.cyl(0.11, 0.11, 0.04, 16), M('#FFC23D', { rough: 0.28, metal: 0.55 }), {});
      c.position.copy(from);
      this.scene.add(c);
      this.coins.push({ m: c, from: from.clone(), to: e.pos.clone().setY(1.2 * e.scale + 0.3), t: -i * 0.05, dur: 0.55 + Math.random() * 0.2, spin: 6 + Math.random() * 8 });
    }
  }

  floater(e, text, kind) {
    const fx = this.hud?.fx;
    if (!fx) return;
    const el = h('span', { class: `ar-float ${kind === 'good' ? 'num' : kind === 'bad' ? 'ko' : ''}`, text });
    fx.appendChild(el);
    const f = { el, p: e.pos.clone().setY(2.2 * e.scale + 0.4), born: performance.now() };
    this.floaters.push(f);
    setTimeout(() => {
      el.remove();
      this.floaters = this.floaters.filter((q) => q !== f);
    }, 1400);
  }

  // ───── input ─────
  pick(i) {
    if (this.step() !== 'pick' || this.role() !== 'star' || this.phase() !== 'play') return;
    if (!this.contestants[i]) return;
    send({ t: 'in', k: 'pick', c: i });
    haptic(15);
  }

  lock() {
    if (this.step() !== 'decide' || this.phase() !== 'play' || this.sel == null) return;
    if (this.snap?.mine) return;
    const r = this.role();
    if (r === 'watch') return;
    send({ t: 'in', k: 'lock', c: this.sel });
    haptic([10, 30, 10]);
    sfx.latch();
  }

  choose(c) {
    if (this.step() !== 'decide' || this.snap?.mine || this.role() === 'watch') return;
    this.sel = c;
    sfx.click();
    this.renderSheet(true);
  }

  onKey(e) {
    if (['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)) return;
    if (this.phase() !== 'play') return;
    const step = this.step();
    const n = Number(e.key);
    if (step === 'pick' && this.role() === 'star') {
      if (Number.isInteger(n) && n >= 1 && n <= this.contestants.length) {
        e.preventDefault();
        this.pickSel = n - 1;
        this.renderSheet(true);
      } else if (e.key === 'Enter' && this.pickSel != null) {
        e.preventDefault();
        this.pick(this.pickSel);
      }
    } else if (step === 'decide') {
      if (n === 1 || n === 2) {
        e.preventDefault();
        this.choose(n - 1);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        this.lock();
      }
    }
  }

  // ───── HUD ─────
  mountHud(root) {
    const pc = this.app.device === 'pc';
    const time = h('span', { class: 'chip tr-time display' });
    const stake = h('span', { class: 'chip tr-stake' });
    const top = h('div', { class: 'tr-top', 'data-topbar': '' }, time, h('span', { class: 'tr-title display', text: 'THE TRUST ACCOUNT' }), stake);
    const banner = h('div', { class: 'tr-banner' }, h('p', { class: 'tb-big display' }), h('p', { class: 'tb-sub' }));
    const fx = h('div', { class: 'ar-fx' });
    const sheet = h('div', { class: 'tr-sheet', 'data-occlude': '' });
    const hud = h('div', { class: 'tr-hud' + (pc ? ' pc' : '') }, top, fx, banner, sheet);
    root.appendChild(hud);
    this.hud = { hud, time, stake, banner, fx, sheet };
    this.renderSheet(true);
    requestAnimationFrame(() => this.fitCamera());
    setTimeout(() => this.fitCamera(), 400);
  }

  unmountHud() {
    this.hud = null;
  }

  onDevice() {
    this.renderSheet(true);
    this.fitCamera();
  }

  banner(big, sub, kind, holdMs = 0) {
    const b = this.hud?.banner;
    if (!b) return;
    clearTimeout(this.bannerT);
    if (holdMs) this.bannerT = setTimeout(() => this.hud?.banner === b && b.classList.remove('on'), holdMs);
    setText(b.querySelector('.tb-big'), big);
    setText(b.querySelector('.tb-sub'), sub || '');
    b.className = `tr-banner on ${kind || ''}`;
    b.querySelector('.tb-big').classList.remove('pop');
    void b.offsetWidth;
    b.querySelector('.tb-big').classList.add('pop');
  }

  portrait(id, size = 40) {
    const P = this.app.player(id);
    const img = h('img', { class: 'face', alt: '', width: String(size), height: String(size), style: { width: `${size}px`, height: `${size}px` } });
    if (P) setPortrait(img, P.design, 'neutral');
    return img;
  }

  factShort(id) {
    const f = this.facts?.[id];
    if (!f) return '';
    if (f.paid) return `Took ${f.paid} secret ${f.paid === 1 ? 'deal' : 'deals'}`;
    if (f.rejected) return `Turned down ${f.rejected} ${f.rejected === 1 ? 'deal' : 'deals'}`;
    return 'No secret deals';
  }

  rankLine(id) {
    const f = this.facts?.[id];
    if (!f) return '';
    const ord = ['th', 'st', 'nd', 'rd'];
    const v = f.rank % 100;
    const r = f.rank + (ord[(v - 20) % 10] || ord[v] || ord[0]);
    const gap = f.gap === 0 ? 'tied with you' : f.gap > 0 ? `${fmt(f.gap)} ahead of you` : `${fmt(-f.gap)} behind you`;
    return `${r} · ${gap}`;
  }

  option(c, title, kind, lines) {
    const mine = this.snap?.mine;
    const chosen = mine ? CHOICE[mine]?.label === title : this.sel === c;
    const b = h('button', { class: `tr-opt ${kind}` + (chosen ? ' sel' : '') + (mine && !chosen ? ' dim' : ''), type: 'button', disabled: mine ? '' : null }, h('span', { class: 'to-k', text: String(c + 1) }), h('span', { class: 'to-title display', text: title }), h('span', { class: 'to-lines' }, ...lines.map((l) => h('span', { class: 'to-line' }, l))));
    b.addEventListener('click', () => this.choose(c));
    return b;
  }

  renderSheet(force = false) {
    const e = this.hud;
    if (!e) return;
    const step = this.step();
    const role = this.role();
    const mine = this.snap?.mine || null;
    const S = this.app.starName;
    const P = this.partner ? (this.partner === this.me ? 'you' : this.app.name(this.partner)) : '';
    const stake = this.stake || 0;
    const lk = this.snap?.locked;
    const key = [step, role, mine, this.sel, this.pickSel, this.partner, lk?.star, lk?.partner, lk?.jury?.length, this.reveal?.stage >= 6].join('|');
    if (!force && key === this.sheetKey) return;
    this.sheetKey = key;
    const kids = [];
    const pay = (s, p) => trustPayoff(s, p, stake);
    if (step === 'pick') {
      if (role === 'star') {
        kids.push(h('p', { class: 'eyebrow', text: `Who do you trust with ${fmt(stake)} points?` }));
        const list = h('div', { class: 'tr-cands' });
        this.contestants.forEach((id, i) => {
          const b = h('button', { class: 'tr-cand' + (this.pickSel === i ? ' sel' : ''), type: 'button' }, this.app.device === 'pc' && i < 9 ? h('span', { class: 'to-k', text: String(i + 1) }) : null, this.portrait(id, 38), h('span', { class: 'tc-txt' }, h('span', { class: 'tc-name', text: this.app.name(id) }), h('span', { class: 'tc-meta', text: this.rankLine(id) })), h('span', { class: 'tc-fact' + (this.facts?.[id]?.paid ? ' bad' : this.facts?.[id]?.rejected ? ' good' : ''), text: this.factShort(id) }));
          b.addEventListener('click', () => {
            this.pickSel = i;
            sfx.click();
            this.renderSheet(true);
          });
          list.appendChild(b);
        });
        kids.push(list);
        const who = this.pickSel != null ? this.app.name(this.contestants[this.pickSel]) : null;
        kids.push(h('p', { class: 'tr-note', text: 'Out of time? The clock picks whoever is closest to you on the scoreboard.' }));
        kids.push(btn(who ? `TRUST ${who.toUpperCase()}` : 'PICK SOMEONE', { variant: 'lime', big: true, block: true, cls: 'tr-sticky', disabled: who ? null : '', onClick: () => this.pick(this.pickSel) }));
      } else {
        kids.push(h('p', { class: 'eyebrow', text: 'The Trust Account' }));
        kids.push(h('p', { class: 'tr-lead', text: `${S} is choosing who to trust with ${fmt(stake)} points.` }));
        kids.push(this.matrix(stake));
      }
    } else if (step === 'decide' && !this.reveal) {
      if (role === 'star') {
        kids.push(h('p', { class: 'eyebrow', text: `You picked ${P}` }));
        kids.push(h('p', { class: 'tr-lead', text: `Do you trust ${P}?` }));
        kids.push(h('div', { class: 'tr-opts' }, this.option(0, 'TRUST', 'trust', [`${P} helps: you ${signed(pay('trust', 'help').star)}`, `${P} steals: you ${signed(pay('trust', 'steal').star)}`]), this.option(1, 'PROTECT', 'protect', [`${P} helps: you ${signed(pay('protect', 'help').star)}`, `${P} steals: you ${signed(pay('protect', 'steal').star)}`])));
      } else if (role === 'partner') {
        kids.push(h('p', { class: 'eyebrow', text: `${S} picked you` }));
        kids.push(h('p', { class: 'tr-lead', text: 'Help or steal?' }));
        kids.push(h('div', { class: 'tr-opts' }, this.option(0, 'HELP', 'help', [`${S} trusts: you ${signed(pay('trust', 'help').partner)}`, `${S} protects: you ${signed(pay('protect', 'help').partner)}`]), this.option(1, 'STEAL', 'steal', [`${S} trusts: you ${signed(pay('trust', 'steal').partner)}, ${S} ${signed(pay('trust', 'steal').star)}`, `${S} protects: you get nothing`])));
      } else if (role === 'jury') {
        kids.push(h('p', { class: 'eyebrow', text: 'Call it' }));
        kids.push(h('p', { class: 'tr-lead', text: `What will ${P} do?` }));
        kids.push(h('div', { class: 'tr-opts' }, this.option(0, 'HELP', 'help', [`+${TRUST.predictBonus} if you're right`]), this.option(1, 'STEAL', 'steal', [`+${TRUST.predictBonus} if you're right`])));
      } else {
        kids.push(h('p', { class: 'tr-lead', text: `${S} and ${P} are deciding.` }));
      }
      if (role !== 'watch') {
        if (mine) kids.push(h('p', { class: 'tr-locked display', text: `LOCKED IN: ${CHOICE[mine].label}` }));
        else kids.push(btn(this.sel == null ? 'CHOOSE ONE' : 'LOCK IT IN', { variant: this.sel == null ? 'ink' : 'coral', big: true, block: true, disabled: this.sel == null ? '' : null, onClick: () => this.lock() }));
      }
      if (this.fact && this.app.device !== 'pc') kids.push(h('p', { class: 'tr-fact', text: this.fact }));
      kids.push(this.lockRow());
    } else {
      // reveal / done
      const o = this.reveal?.o;
      if (o && this.reveal.stage >= 6) {
        const mineAmt = this.me === this.starId ? o.pay.star : this.me === o.partner ? o.pay.partner : o.right?.includes(this.me) ? TRUST.predictBonus : 0;
        kids.push(h('p', { class: 'eyebrow', text: 'The Trust Account' }));
        kids.push(h('p', { class: 'tr-lead', text: mineAmt ? `You: ${signed(mineAmt)}` : 'No change for you.' }));
        kids.push(h('p', { class: 'tr-note', text: `${S}: ${signed(o.pay.star)} · ${this.app.name(o.partner)}: ${signed(o.pay.partner)}` }));
      } else {
        kids.push(h('p', { class: 'eyebrow', text: 'Opening the account' }));
        kids.push(h('p', { class: 'tr-lead', text: 'Both choices are in.' }));
      }
    }
    e.sheet.replaceChildren(...kids);
    requestAnimationFrame(() => this.fitCamera());
  }

  lockRow() {
    const lk = this.snap?.locked || { star: false, partner: false, jury: [] };
    const S = this.app.starName;
    const jurors = this.contestants.filter((id) => id !== this.partner);
    const dot = (on, label) => h('span', { class: 'tr-lk' + (on ? ' on' : '') }, h('i', {}), label);
    return h('div', { class: 'tr-lkrow' }, dot(lk.star, S), dot(lk.partner, this.partner ? this.app.name(this.partner) : '—'), jurors.length ? h('span', { class: 'tr-lk jury' + (lk.jury.length === jurors.length ? ' on' : '') }, h('i', {}), `${lk.jury.length}/${jurors.length} guesses`) : null);
  }

  matrix(S) {
    const cell = (s, p) => {
      const r = trustPayoff(s, p, S);
      return h('div', { class: `tm-cell ${r.key}` }, h('span', { class: 'tm-k', text: `${CHOICE[s].label} + ${CHOICE[p].label}` }), h('span', { class: 'tm-v', text: `${this.app.starName} ${signed(r.star)} · partner ${signed(r.partner)}` }));
    };
    return h('div', { class: 'tr-matrix' }, cell('trust', 'help'), cell('trust', 'steal'), cell('protect', 'help'), cell('protect', 'steal'));
  }

  frameHud() {
    const e = this.hud;
    if (!e) return;
    const s = this.snap;
    const left = s && s.ends ? Math.max(0, (s.ends - serverNow()) / 1000) : 0;
    setText(e.time, s?.step === 'reveal' || s?.step === 'done' ? '★' : clock(left));
    e.time.classList.toggle('urgent', s?.step !== 'reveal' && left > 0 && left <= 5);
    setText(e.stake, `STAKE ${fmt(this.stake || 0)}`);
    const cam = this.sc.camera;
    const v = this.tmpP || (this.tmpP = new THREE.Vector3());
    const W = window.innerWidth;
    const H = window.innerHeight;
    for (const f of this.floaters) {
      const a = (performance.now() - f.born) / 1400;
      v.copy(f.p).setY(f.p.y + a * 0.5).project(cam);
      f.el.style.transform = `translate3d(${((v.x * 0.5 + 0.5) * W).toFixed(1)}px, ${((-v.y * 0.5 + 0.5) * H).toFixed(1)}px, 0) translate(-50%, -50%)`;
    }
  }

  // ───── frame ─────
  frame(dt) {
    if (!this.ents.size) return;
    const now = performance.now();
    const t = now / 1000;
    const step = this.step();
    this.runReveal();
    for (const en of this.ents.values()) {
      const d = en.target.clone().sub(en.pos);
      const dist = Math.hypot(d.x, d.z);
      en.moving = dist > 0.05;
      if (en.moving) {
        const sp = Math.min(dist, dt * 3.4);
        en.pos.addScaledVector(d.normalize(), sp);
        en.pos.y += (en.target.y - en.pos.y) * Math.min(1, dt * 8);
        en.face = Math.atan2(d.x, d.z);
      } else {
        en.pos.y += (en.target.y - en.pos.y) * Math.min(1, dt * 8);
        en.face += (en.faceT - en.face) * Math.min(1, dt * 6);
      }
      en.ch.root.position.copy(en.pos);
      en.ch.root.rotation.y = en.face;
      const isStar = en.id === this.starId;
      const isPart = en.id === this.partner;
      if (now < (en.until || 0)) {
        // a payout or cheer reaction is playing
      } else if (en.moving) en.ch.setState('run', { speed: 0.6 });
      else if (step === 'pick') en.ch.setState(isStar ? 'think' : 'idle');
      else if (step === 'decide') en.ch.setState((isStar || isPart) && !this.lockedWho.has(en.id) ? 'think' : isStar || isPart ? 'smug' : 'idle');
      else en.ch.setState('idle');
      en.ch.update(dt);
      // Names matter while Brennan is choosing. After that the jury is scenery: their tags
      // would only pile up on the two big cards, so only the principals (and you) keep one.
      if (step !== 'pick' && !isStar && !isPart && en.id !== this.me) this.sc.labels.remove(en.id);
      else this.sc.labels.set(en.id, en.ch.head, en.id === this.me ? 'You' : this.app.name(en.id), { star: isStar, you: en.id === this.me, small: !isStar && !isPart && this.contestants.length > 6 });
    }
    // cards ride above the two principals
    const tmp = this.tmpA || (this.tmpA = new THREE.Vector3());
    const star = this.ents.get(this.starId);
    if (star) {
      star.ch.head.getWorldPosition(tmp);
      this.starCard.group.position.set(STAR_POS.x, tmp.y + 1.15, STAR_POS.z);
      if (!this.reveal) this.starCard.setFront(this.lockedWho.has(this.starId) ? 'lock' : 'q');
    }
    if (this.partner) {
      this.partCard.group.position.set(PART_POS.x, 2.75, PART_POS.z);
      if (!this.reveal) this.partCard.setFront(this.lockedWho.has(this.partner) ? 'lock' : 'q');
    }
    this.starCard.update(dt, t);
    this.partCard.update(dt, t + 1.3);
    this.cones[1].material.opacity = this.partner ? 0.08 : 0.03 + Math.max(0, Math.sin(t * 3)) * 0.04;
    // vault: dial spins while deciding, door swings on payout, bars drop on PROTECT
    const V = this.vault;
    V.dial.rotation.z += dt * (step === 'decide' ? 2.4 : 0.4);
    if (V.openT >= 0) {
      V.openT += dt;
      const k = Math.min(1, V.openT / 0.6);
      V.pivot.rotation.y = -1.9 * (1 - Math.pow(1 - k, 3)) - Math.sin(k * Math.PI) * 0.12;
    }
    if (V.barsT >= 0) {
      V.bars.visible = true;
      V.barsT += dt;
      const k = Math.min(1, V.barsT / 0.35);
      V.bars.position.y = 4 - (4 - 0.86) * k * k;
      if (k >= 1 && !V.barsDone) {
        V.barsDone = true;
        V.shake = 0.5;
        sfx.thud();
        this.sparks.burst(0, 0.4, 1.05, ['#BFE6FF', '#FFFFFF'], 18, 3, 2);
      }
    }
    if (V.shake > 0) {
      V.shake = Math.max(0, V.shake - dt * 2.2);
      V.v.rotation.z = Math.sin(t * 40) * 0.03 * V.shake;
    }
    // flying coins
    for (const c of this.coins) {
      c.t += dt;
      const k = Math.max(0, Math.min(1, c.t / c.dur));
      c.m.position.lerpVectors(c.from, c.to, k);
      c.m.position.y += Math.sin(k * Math.PI) * 1.4;
      c.m.rotation.x += dt * c.spin;
      c.m.visible = c.t > 0;
      if (k >= 1 && !c.done) {
        c.done = true;
        c.m.removeFromParent();
        this.sparks.burst(c.to.x, c.to.y, c.to.z, ['#FFC23D', '#FFF4E0'], 3, 2, 1.5);
        sfx.tap?.();
      }
    }
    this.coins = this.coins.filter((c) => !c.done);
    this.sparks.update(dt);
    this.sc.labels.update(this.sc.camera);
    this.frameHud();
  }

  // ───── harness ─────
  bot(now) {
    if (this.phase() !== 'play') return;
    const step = this.step();
    if (step === 'pick' && this.role() === 'star') {
      if (!this.botAt) this.botAt = now + 1200 + Math.random() * 1500;
      if (now >= this.botAt) {
        this.botAt = 0;
        this.pick(Math.floor(Math.random() * this.contestants.length));
      }
      return;
    }
    if (step === 'decide' && this.role() !== 'watch' && !this.snap?.mine) {
      if (!this.botAt) this.botAt = now + 700 + Math.random() * 2600;
      if (now >= this.botAt) {
        this.botAt = 0;
        if (this.sel == null) this.choose(Math.random() < 0.5 ? 0 : 1);
        this.lock();
      }
    }
  }

  dispose() {
    clearTimeout(this.bannerT);
    window.removeEventListener('keydown', this.onKey);
    window.removeEventListener('resize', this.onResize);
    this.sc.labels.clear();
    this.sc.labels.root.remove();
  }
}

// ───── how-to practice: explore the four outcomes ─────
export function trustPractice(app) {
  const S = 1000;
  let star = null;
  let part = null;
  const seen = new Set();
  const name = app.starName;
  const out = h('div', { class: 'trp-out' });
  const chips = h('div', { class: 'p-chips' });
  const seg = (label, opts, get, set) => {
    const row = h('div', { class: 'trp-seg' }, h('span', { class: 'trp-who', text: label }));
    const btns = opts.map((o) => {
      const b = h('button', { class: `trp-b ${o}`, type: 'button', text: CHOICE[o].label });
      b.addEventListener('click', () => {
        set(o);
        sfx.click();
        paint();
      });
      return b;
    });
    row.append(...btns);
    row.paint = () => btns.forEach((b, i) => b.classList.toggle('on', get() === opts[i]));
    return row;
  };
  const a = seg(name, ['trust', 'protect'], () => star, (v) => (star = v));
  const b = seg('Partner', ['help', 'steal'], () => part, (v) => (part = v));
  const paint = () => {
    a.paint();
    b.paint();
    if (star && part) {
      const r = trustPayoff(star, part, S);
      seen.add(r.key);
      out.className = `trp-out ${r.key}`;
      out.replaceChildren(h('span', { class: 'trp-line', text: `${name} ${signed(r.star)}` }), h('span', { class: 'trp-line', text: `Partner ${signed(r.partner)}` }));
    } else {
      out.className = 'trp-out';
      out.replaceChildren(h('span', { class: 'trp-hint', text: 'Pick one on each side' }));
    }
    chips.replaceChildren(h('span', { class: 'p-chip' + (seen.size >= 4 ? ' ok' : ''), text: seen.size >= 4 ? '✓ All four outcomes' : `${seen.size}/4 outcomes` }));
  };
  const el = h('div', { class: 'practice tr-practice' }, h('p', { class: 'eyebrow', text: 'Try it: a 1,000-point stake' }), a, b, out, chips);
  paint();
  return { el, dispose() {} };
}
