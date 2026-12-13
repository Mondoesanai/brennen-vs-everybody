// Elevator Pitch — client. A glass platform balanced on one chrome piston
// inside an open elevator car; the shaft scrolls past while it is level. The
// team's crew rides along at the back, standing in their own VIP corners.
// The server owns the physics; phones draw it and send grab/drag/drop intent.
import * as THREE from 'three';
import Matter from 'matter-js';
import { BaseScene, setScene, onFrame } from '../render/engine.js';
import { G, M, basic, mesh, canvasTexture, shade } from '../render/kit.js';
import { Character } from '../render/character.js';
import { Labels } from '../render/labels.js';
import { Sparks } from '../render/sparks.js';
import { designById } from '../../../shared/characters.js';
import { ELEV, toDeck, fromDeck, zonesFor, zoneAt, floorsOf } from '../../../shared/elevator.js';
import { send, serverNow } from '../net.js';
import { h, setText } from '../ui/dom.js';
import { sfx, haptic, crowd } from '../audio.js';
import { clock, ordinal } from '../ui/util.js';
import { Coach } from '../ui/coach.js';

const S = 1 / 40; // px → world units
const X = (x) => (x - ELEV.W / 2) * S;
const Y = (y) => (ELEV.H - y) * S;
const DEPTH = 0.8;
const FLOOR_H = 5; // world units of shaft per floor
const DECK_TOP = (ELEV.thick / 2) * S;
const area = (d) => (d.w || d.r * 2) * (d.h || d.r * 2);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

class ElevatorScene extends BaseScene {
  constructor() {
    super();
    const sc = this.scene;
    sc.background = new THREE.Color('#170D52');
    sc.add(new THREE.HemisphereLight('#DCD0FF', '#2A1670', 1.0));
    const key = new THREE.DirectionalLight('#FFE9D2', 2.2);
    key.position.set(-5, 16, 12);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    Object.assign(key.shadow.camera, { left: -8, right: 8, top: 18, bottom: -2, near: 2, far: 50 });
    key.shadow.bias = -0.0006;
    key.shadow.normalBias = 0.03;
    key.target.position.set(0, 8, 0);
    sc.add(key, key.target);
    this.key = key;
    const rim = new THREE.DirectionalLight('#8EA2FF', 0.8);
    rim.position.set(8, 6, -6);
    sc.add(rim);
    this.camera.fov = 30;
    this.labels = new Labels('elevator');
    this.labels.offsetY = 0.42;
  }
  enter() {
    this.labels.show(true);
  }
  exit() {
    this.labels.show(false);
  }
  onQuality(q) {
    if (q === 'low') this.key.castShadow = false;
  }
}

// ───── textures ─────
function rr(g, x, y, w, hh, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + hh, r);
  g.arcTo(x + w, y + hh, x, y + hh, r);
  g.arcTo(x, y + hh, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

function labelTex(text, bg, fg, w = 256, hh = 96, size = 54, font = '"Lilita One", sans-serif') {
  return canvasTexture(w, hh, (g) => {
    if (bg) {
      g.fillStyle = bg;
      rr(g, 3, 3, w - 6, hh - 6, Math.min(24, hh / 3));
      g.fill();
    }
    g.fillStyle = fg;
    g.font = `${size}px ${font}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    let s = size;
    while (s > 16 && g.measureText(text).width > w - 24) {
      s -= 4;
      g.font = `${s}px ${font}`;
    }
    g.fillText(text, w / 2, hh / 2 + 4);
  });
}

/** Riveted steel shaft panels; scrolls one panel per floor. */
function shaftTexture() {
  const t = canvasTexture(256, 256, (g, w, hh) => {
    const grd = g.createLinearGradient(0, 0, w, 0);
    grd.addColorStop(0, '#2A1A86');
    grd.addColorStop(0.5, '#3324A0');
    grd.addColorStop(1, '#2A1A86');
    g.fillStyle = grd;
    g.fillRect(0, 0, w, hh);
    g.strokeStyle = 'rgba(10,4,40,0.55)';
    g.lineWidth = 4;
    for (const x of [0, w / 2]) {
      g.beginPath();
      g.moveTo(x, 0);
      g.lineTo(x, hh);
      g.stroke();
    }
    g.beginPath();
    g.moveTo(0, hh / 2);
    g.lineTo(w, hh / 2);
    g.stroke();
    g.fillStyle = 'rgba(255,244,224,0.14)';
    for (const y of [10, hh / 2 - 10, hh / 2 + 10, hh - 10]) for (let x = 12; x < w; x += 28) {
      g.beginPath();
      g.arc(x, y, 3, 0, Math.PI * 2);
      g.fill();
    }
  });
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  return t;
}

function hazardTexture() {
  const t = canvasTexture(64, 256, (g, w, hh) => {
    g.fillStyle = '#FFC23D';
    g.fillRect(0, 0, w, hh);
    g.fillStyle = '#1B1147';
    for (let i = -4; i < 20; i++) {
      g.beginPath();
      g.moveTo(0, i * 24);
      g.lineTo(w, i * 24 + 22);
      g.lineTo(w, i * 24 + 34);
      g.lineTo(0, i * 24 + 12);
      g.fill();
    }
  });
  t.wrapT = THREE.RepeatWrapping;
  return t;
}

function face(tex, w, hh, z) {
  const m = new THREE.Mesh(G.plane(w, hh), new THREE.MeshBasicMaterial({ map: tex, transparent: true, toneMapped: false }));
  m.position.z = z;
  return m;
}

// Passenger dummies are strangers, never contestants: one muted commuter look
// (grey suit, briefcase) so nobody mistakes a passenger for a player.
const COMMUTER = { id: 'commuter', outfit: '#8C88A8', trim: '#FFF4E0', skin: '#E3D3C6', hair: 'flat', hairColor: '#4A4458', acc: 'glasses', build: 'tall', shoe: '#2B2357' };

/** A striped little parachute that sits above the golden suitcase while it floats down. */
function buildChute(w) {
  const g = new THREE.Group();
  const r = w * 0.85;
  const top = 0.95;
  const canopy = new THREE.Group();
  for (let k = 0; k < 6; k++) {
    const seg = new THREE.Mesh(new THREE.SphereGeometry(r, 6, 8, (k / 6) * Math.PI * 2, Math.PI / 3, 0, Math.PI / 2), M(k % 2 ? '#FFF4E0' : '#FF6B57', { rough: 0.6 }));
    seg.scale.y = 0.5;
    canopy.add(seg);
  }
  canopy.position.y = top;
  g.add(canopy);
  const cord = basic('#FFF4E0');
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const a = new THREE.Vector3(sx * r * 0.9, top, sz * r * 0.35);
    const b = new THREE.Vector3(sx * w * 0.3, 0.42, sz * 0.1);
    const len = a.distanceTo(b);
    const m = mesh(G.cyl(0.012, 0.012, 1, 4), cord);
    m.position.copy(a).add(b).multiplyScalar(0.5);
    m.scale.y = len;
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
    g.add(m);
  }
  g.visible = false;
  return g;
}

// ───── luggage models (sized to their colliders) ─────
function buildItem(def) {
  const g = new THREE.Group();
  const w = (def.w || def.r * 2) * S;
  const hh = (def.h || def.r * 2) * S;
  const d = DEPTH;
  let rig = null;
  let chute = null;
  switch (def.kind) {
    case 'carryon': {
      g.add(mesh(G.rbox(w, hh, d * 0.8, 0.08), M('#47B5FF', { rough: 0.35 })));
      g.add(mesh(G.rbox(w * 1.01, hh * 0.08, d * 0.82, 0.02), M('#1B1147'), { y: hh * 0.08 }));
      for (const sx of [-0.28, 0.28]) g.add(mesh(G.cyl(0.03, 0.03, hh * 0.5, 8), M('#C9C3E8', { metal: 0.6, rough: 0.3 }), { x: sx * w * 0.5, y: hh * 0.66 }));
      g.add(mesh(G.rbox(w * 0.36, 0.07, 0.1, 0.03), M('#1B1147'), { y: hh * 0.9 }));
      for (const sx of [-0.36, 0.36]) g.add(mesh(G.cyl(0.07, 0.07, 0.1, 12), M('#1B1147'), { x: sx * w, y: -hh * 0.5, rx: Math.PI / 2, z: d * 0.3 }));
      break;
    }
    case 'duffel': {
      g.add(mesh(G.rbox(w, hh, d * 0.8, Math.min(hh, d) * 0.45), M('#9BE15D', { rough: 0.7 })));
      g.add(mesh(G.rbox(w * 0.12, hh * 1.02, d * 0.82, 0.04), M('#1E4D2B', { rough: 0.6 }), { x: -w * 0.28 }));
      g.add(mesh(G.rbox(w * 0.12, hh * 1.02, d * 0.82, 0.04), M('#1E4D2B', { rough: 0.6 }), { x: w * 0.28 }));
      g.add(mesh(G.torus(w * 0.2, 0.035, Math.PI, 16), M('#1E4D2B'), { y: hh * 0.45 }));
      break;
    }
    case 'trunk': {
      g.add(mesh(G.rbox(w, hh, d * 0.9, 0.05), M('#7A3FB8', { rough: 0.55 })));
      g.add(mesh(G.rbox(w * 1.02, hh * 0.1, d * 0.92, 0.02), M('#FFC23D', { metal: 0.5, rough: 0.3 }), { y: hh * 0.18 }));
      for (const sx of [-0.3, 0.3]) g.add(mesh(G.rbox(w * 0.07, hh * 1.03, d * 0.93, 0.02), M('#3B2216', { rough: 0.7 }), { x: sx * w }));
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) g.add(mesh(G.sphere(10), M('#FFC23D', { metal: 0.6, rough: 0.3 }), { x: sx * w * 0.47, y: sy * hh * 0.42, z: d * 0.45, sx: 0.08 }));
      g.add(face(labelTex('FRAGILE-ISH', null, '#FFF4E0', 256, 64, 40), w * 0.6, hh * 0.22, d * 0.46));
      break;
    }
    case 'hatbox': {
      const r = def.r * S;
      g.add(mesh(G.cyl(r, r, d * 0.7, 32), M('#FF8FB8', { rough: 0.5 }), { rx: Math.PI / 2 }));
      g.add(mesh(G.cyl(r * 1.04, r * 1.04, d * 0.16, 32), M('#FFF4E0', { rough: 0.5 }), { rx: Math.PI / 2, z: d * 0.27 }));
      g.add(mesh(G.torus(r * 0.98, 0.03, Math.PI * 2, 32), M('#D64A7B'), { z: d * 0.36 }));
      g.add(mesh(G.sphere(12), M('#D64A7B'), { y: r * 0.6, z: d * 0.38, sx: 0.12, sy: 0.08 }));
      break;
    }
    case 'skis': {
      g.add(mesh(G.rbox(w, hh, d * 0.6, hh * 0.45), M('#FF6B57', { rough: 0.5 })));
      for (const sx of [-0.5, 0.5]) g.add(mesh(G.rbox(0.12, hh * 0.7, d * 0.4, 0.04), M('#FFF4E0'), { x: sx * w * 0.8 }));
      g.add(mesh(G.rbox(w * 0.2, hh * 0.5, 0.08, 0.03), M('#FFF4E0'), { x: w * 0.42, y: hh * 0.35, z: 0.05, rz: 0.3 }));
      g.add(face(labelTex('SKIS', null, '#FFF4E0', 128, 48, 36), w * 0.24, hh * 0.6, d * 0.31));
      break;
    }
    case 'guitar': {
      g.add(mesh(G.sphere(24), M('#2B2357', { rough: 0.35 }), { x: -w * 0.26, sx: hh * 0.62, sy: hh * 0.5, sz: d * 0.4 }));
      g.add(mesh(G.sphere(24), M('#2B2357', { rough: 0.35 }), { x: -w * 0.05, sx: hh * 0.5, sy: hh * 0.42, sz: d * 0.38 }));
      g.add(mesh(G.rbox(w * 0.42, hh * 0.36, d * 0.5, 0.06), M('#2B2357', { rough: 0.35 }), { x: w * 0.26 }));
      for (const sx of [-0.15, 0.05]) g.add(mesh(G.rbox(0.08, 0.06, 0.06, 0.02), M('#FFC23D', { metal: 0.6 }), { x: sx * w, y: -hh * 0.2, z: d * 0.38 }));
      break;
    }
    case 'carrier': {
      g.add(mesh(G.rbox(w, hh, d * 0.9, 0.1), M('#FFF4E0', { rough: 0.45 })));
      g.add(mesh(G.rbox(w * 0.7, hh * 0.62, 0.06, 0.04), M('#1B1147', { rough: 0.6 }), { z: d * 0.45, y: -hh * 0.04 }));
      // a cat, unimpressed
      g.add(mesh(G.sphere(18), M('#FFA26B', { rough: 0.7 }), { z: d * 0.36, y: -hh * 0.06, sx: w * 0.26, sy: hh * 0.24, sz: 0.1 }));
      for (const sx of [-1, 1]) {
        g.add(mesh(G.cone(0.08, 0.14, 4), M('#FFA26B'), { x: sx * w * 0.15, y: hh * 0.14, z: d * 0.38 }));
        g.add(mesh(G.sphere(8), basic('#1B1147'), { x: sx * w * 0.09, y: -hh * 0.02, z: d * 0.47, sx: 0.035, sy: 0.02 }));
      }
      for (let i = -2; i <= 2; i++) g.add(mesh(G.cyl(0.015, 0.015, hh * 0.62, 6), M('#C9C3E8', { metal: 0.6 }), { x: i * w * 0.13, y: -hh * 0.04, z: d * 0.5 }));
      g.add(mesh(G.torus(w * 0.18, 0.03, Math.PI, 16), M('#1B1147'), { y: hh * 0.5 }));
      break;
    }
    case 'passenger': {
      // a tiny commuter with a briefcase, stiff as a board
      const ch = new Character(COMMUTER, { scale: 1 });
      ch.shadow.visible = false;
      const brief = new THREE.Group();
      brief.add(mesh(G.rbox(0.34, 0.26, 0.1, 0.03), M('#5B3A26', { rough: 0.5 }), { y: -0.16 }));
      brief.add(mesh(G.torus(0.06, 0.015, Math.PI, 10), M('#FFC23D', { metal: 0.6 }), { y: -0.02 }));
      brief.rotation.x = -Math.PI / 2;
      ch.setItem(brief);
      ch.update(0.016);
      const box = new THREE.Box3().setFromObject(ch.root);
      const size = new THREE.Vector3();
      box.getSize(size);
      const k = (hh * 0.98) / Math.max(0.1, size.y);
      ch.baseScale = ch.root.scale.x * k;
      ch.root.scale.setScalar(ch.baseScale);
      ch.root.position.y = -hh / 2 - box.min.y * k;
      ch.setState('idle');
      g.add(ch.root);
      rig = ch;
      break;
    }
    case 'golden': {
      const gold = M('#FFC23D', { metal: 0.85, rough: 0.22, emissive: '#7A4A00', ei: 0.35 });
      g.add(mesh(G.rbox(w, hh, d * 0.85, 0.07), gold));
      g.add(mesh(G.rbox(w * 1.01, hh * 0.08, d * 0.87, 0.02), M('#C4860F', { metal: 0.7, rough: 0.3 }), { y: hh * 0.06 }));
      g.add(mesh(G.torus(w * 0.17, 0.04, Math.PI, 16), M('#C4860F', { metal: 0.7 }), { y: hh * 0.5 }));
      g.add(face(labelTex('★ VIP', '#1B1147', '#FFC23D', 192, 80, 50), w * 0.62, hh * 0.38, d * 0.43 + 0.01));
      chute = buildChute(w);
      g.add(chute);
      break;
    }
    default:
      g.add(mesh(G.rbox(w, hh, d, 0.06), M('#FFF4E0')));
  }
  g.traverse((m) => {
    if (m.isMesh && m.material !== undefined && !m.material.transparent) m.castShadow = true;
  });
  return { g, rig, chute };
}

function glove(color) {
  const g = new THREE.Group();
  g.add(mesh(G.sphere(18), M(color, { rough: 0.45 }), { sx: 0.34, sy: 0.3, sz: 0.26 }));
  g.add(mesh(G.sphere(12), M(shade(color, 0.08), { rough: 0.45 }), { x: -0.27, y: 0.08, sx: 0.12 }));
  g.add(mesh(G.cyl(0.2, 0.23, 0.2, 16), M('#FFF4E0', { rough: 0.4 }), { y: -0.32 }));
  g.traverse((m) => {
    if (m.isMesh) m.castShadow = true;
  });
  return g;
}

export class ElevatorClient {
  constructor(app) {
    this.id = 'elevator';
    this.app = app;
    this.sc = new ElevatorScene();
    this.scene = this.sc.scene;
    this.hud = null;
    this.items = new Map(); // i -> view
    this.hands = new Map();
    this.crew = new Map(); // id -> {ch, home}
    this.sparks = new Sparks(this.scene, 220);
    this.my = { holding: null, px: 0, py: 0, pid: null, lastSent: 0, timer: 0, grabAt: 0 };
    this.view = { ang: 0, angT: 0, fl: 0, flT: 0, st: 0, gz: -1, gp: 0 };
    this.ray = new THREE.Raycaster();
    this.plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
    this.onBlur = () => this.dropMine();
    window.addEventListener('blur', this.onBlur);
    this.onResize = () => requestAnimationFrame(() => this.fitCamera());
    window.addEventListener('resize', this.onResize);
    this.sc.update = (dt) => this.frame(dt);
    setScene(this.sc);
  }

  get me() {
    return this.app.s.you;
  }

  onInit(d) {
    this.startAt = d.startAt || this.startAt;
    if (this.defs) return;
    this.defs = d.items;
    this.team = d.team || [];
    this.teams = d.teams || [];
    this.trio = d.trio;
    this.duration = d.duration;
    this.starId = d.starId;
    this.zones = d.zones?.length ? d.zones : zonesFor(this.team.length);
    this.dealShove = d.dealShove;
    this.buildWorld();
    this.fitCamera();
  }

  myIdx() {
    return this.team.indexOf(this.me);
  }

  /** Corner colour for team slot k: the player's outfit unless a teammate's is too close to tell apart. */
  ownerColor(k) {
    if (!this.cornerColors) {
      const spare = ['#47B5FF', '#FF6B57', '#C5F23A', '#A66BFF', '#FF8FB8', '#3DDBB0'];
      const hsl = (c) => new THREE.Color(c).getHSL({});
      const close = (a, b) => {
        const x = hsl(a);
        const y = hsl(b);
        const dh = Math.min(Math.abs(x.h - y.h), 1 - Math.abs(x.h - y.h));
        return dh < 0.07 && Math.abs(x.l - y.l) < 0.2;
      };
      this.cornerColors = [];
      for (const id of this.team) {
        let c = designById(this.app.player(id)?.design || 'coral')?.outfit || '#FF6B57';
        if (this.cornerColors.some((o) => close(o, c))) c = spare.find((s) => !this.cornerColors.some((o) => close(o, s))) || c;
        this.cornerColors.push(c);
      }
    }
    return this.cornerColors[k] || '#FF6B57';
  }

  /** Plain-words description of a player's corner. */
  cornerWords(k) {
    const z = this.zones.filter((q) => q.owner === k);
    if (!z.length) return '';
    if (this.trio && k === 2) return 'up high, on top of the luggage at either end';
    return z[0].x0 < 0 ? 'the LEFT end' : 'the RIGHT end';
  }

  buildWorld() {
    const sc = this.scene;
    const { W, H, wallBottom, half, thick } = ELEV;
    const w = W * S;
    const hh = H * S;
    // shaft: scrolling riveted steel, wide enough to fill a monitor, with landing sills
    const SHAFT_W = 90;
    this.shaftTex = shaftTexture();
    this.shaftTex.repeat.set(SHAFT_W / 5.4, 60 / FLOOR_H);
    sc.add(mesh(G.plane(SHAFT_W, 60), new THREE.MeshStandardMaterial({ map: this.shaftTex, roughness: 0.85 }), { y: 8, z: -2.6, recv: true }));
    // a soft vignette in front of the far shaft: wide monitors see depth, not wallpaper
    const vig = canvasTexture(512, 512, (g, cw, ch) => {
      // plane is 54 units: clear inside ~6.5 units of the car, deep by ~16
      const grd = g.createRadialGradient(cw / 2, ch / 2, 0, cw / 2, ch / 2, cw * 0.3);
      grd.addColorStop(0, 'rgba(14,7,46,0)');
      grd.addColorStop(0.4, 'rgba(14,7,46,0)');
      grd.addColorStop(0.75, 'rgba(14,7,46,0.5)');
      grd.addColorStop(1, 'rgba(14,7,46,0.86)');
      g.fillStyle = grd;
      g.fillRect(0, 0, cw, ch);
    });
    sc.add(mesh(G.plane(54, 54), new THREE.MeshBasicMaterial({ map: vig, transparent: true, depthWrite: false, toneMapped: false }), { y: 8, z: -2.15 }));
    // guide rails the car rides on + hoist cables disappearing upward
    const steel = M('#1B1147', { rough: 0.5, metal: 0.3 });
    for (const side of [-1, 1]) {
      sc.add(mesh(G.box(0.22, 60, 0.3), steel, { x: side * (w / 2 + 1.35), y: 8, z: -2.2 }));
      sc.add(mesh(G.box(0.08, 60, 0.42), M('#3A2A9A', { rough: 0.4, metal: 0.4 }), { x: side * (w / 2 + 1.35), y: 8, z: -2.0 }));
    }
    for (const x of [-1.4, -1.1, 1.1, 1.4]) sc.add(mesh(G.cyl(0.035, 0.035, 30, 6), M('#C9C3E8', { metal: 0.7, rough: 0.3 }), { x, y: hh + 15, z: -0.6 }));
    this.beams = [];
    for (let k = 0; k < 4; k++) {
      const grp = new THREE.Group();
      grp.add(mesh(G.rbox(SHAFT_W, 0.34, 0.4, 0.06), M('#1B1147', { rough: 0.6 }), { z: -2.4 }));
      const hz = hazardTexture();
      hz.wrapS = THREE.RepeatWrapping;
      hz.repeat.set(1, 1);
      grp.add(mesh(G.box(SHAFT_W, 0.1, 0.02), new THREE.MeshStandardMaterial({ map: hz, roughness: 0.6 }), { z: -2.19, y: 0.1 }));
      // the floor number is painted on the shaft wall, inside the car's view
      const plate = new THREE.Mesh(G.plane(1.4, 0.5), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.55, toneMapped: false, depthWrite: false }));
      plate.position.set(-w / 2 + 0.95, 0.55, -2.38);
      grp.add(plate);
      sc.add(grp);
      this.beams.push({ grp, plate, n: null });
    }
    // car: glass upper walls, brass posts, ceiling with a hatch
    const brass = M('#FFC23D', { metal: 0.55, rough: 0.3 });
    const glass = new THREE.MeshStandardMaterial({ color: '#9FD8FF', roughness: 0.08, metalness: 0.1, transparent: true, opacity: 0.16, depthWrite: false });
    const wallH = wallBottom * S;
    for (const side of [-1, 1]) {
      const x = side * (w / 2 + 0.5);
      sc.add(mesh(G.box(0.14, wallH, DEPTH + 1.8), glass, { x, y: hh - wallH / 2, z: -0.3 }));
      for (const z of [-1.2, 0.6]) sc.add(mesh(G.rbox(0.16, wallH + 0.3, 0.16, 0.05), brass, { x: x + side * 0.02, y: hh - wallH / 2 + 0.15, z, cast: true }));
      sc.add(mesh(G.rbox(0.2, 0.18, DEPTH + 2.0, 0.05), brass, { x, y: hh - wallH, z: -0.3, cast: true }));
      // the open drop below the car walls
      const hz = new THREE.MeshStandardMaterial({ map: hazardTexture(), roughness: 0.5 });
      sc.add(mesh(G.box(0.12, hh - wallH - 0.2, 0.12), hz, { x: side * (w / 2 + 0.55), y: (hh - wallH - 0.2) / 2, z: -1.0 }));
      const sign = new THREE.Mesh(G.plane(1.4, 0.48), new THREE.MeshBasicMaterial({ map: labelTex('MIND THE GAP', '#FFC23D', '#1B1147', 320, 96, 44), transparent: true, toneMapped: false }));
      sign.position.set(side * (w / 2 - 0.1), hh - wallH - 0.6, -2.1);
      sc.add(sign);
    }
    const ceil = new THREE.Group();
    ceil.add(mesh(G.rbox(w + 1.6, 0.5, DEPTH + 2.0, 0.12), M('#FF6B57', { rough: 0.45 }), { x: 0, y: 0.25, z: -0.3, cast: true }));
    const bulbs = new THREE.InstancedMesh(G.sphere(10), M('#FFF4E0', { emissive: '#FFD98A', ei: 1.8 }), 11);
    const m4 = new THREE.Matrix4();
    for (let i = 0; i < 11; i++) {
      m4.compose(new THREE.Vector3(-w / 2 - 0.4 + (i / 10) * (w + 0.8), 0.3, DEPTH / 2 + 0.72), new THREE.Quaternion(), new THREE.Vector3(0.09, 0.09, 0.09));
      bulbs.setMatrixAt(i, m4);
    }
    bulbs.instanceMatrix.needsUpdate = true;
    ceil.add(bulbs);
    // hatch flaps
    this.flaps = [-1, 1].map((side) => {
      const pivot = new THREE.Group();
      pivot.position.set(side * 2.4, 0, 0.1);
      const flap = mesh(G.rbox(2.36, 0.12, 1.4, 0.04), M('#1B1147', { rough: 0.5 }), { x: -side * 1.18 });
      pivot.add(flap);
      ceil.add(pivot);
      return { pivot, side, open: 0 };
    });
    ceil.add(mesh(G.plane(2.6, 0.36), new THREE.MeshBasicMaterial({ map: labelTex('BAGGAGE HATCH', '#FFF4E0', '#1B1147', 512, 72, 44), transparent: true, toneMapped: false }), { y: 0.25, z: DEPTH / 2 + 0.72 }));
    ceil.position.y = hh;
    sc.add(ceil);
    // the piston
    const chrome = M('#D7DCF2', { metal: 0.85, rough: 0.18 });
    const pistonTop = Y(ELEV.pivot.y) - DECK_TOP - 0.05;
    sc.add(mesh(G.cyl(0.62, 0.72, 2.4, 32), M('#3A22A8', { rough: 0.45 }), { y: 1.2, z: -0.45, cast: true, recv: true }));
    sc.add(mesh(G.cyl(0.3, 0.3, pistonTop - 2.2, 24), chrome, { y: 2.2 + (pistonTop - 2.2) / 2, z: -0.45, cast: true }));
    sc.add(mesh(G.cyl(0.42, 0.42, 0.24, 24), brass, { y: pistonTop - 0.12, z: -0.45 }));
    // the deck: a group that pivots on the piston
    this.deck = new THREE.Group();
    this.deck.position.set(0, Y(ELEV.pivot.y), 0);
    sc.add(this.deck);
    const L = half * 2 * S;
    const T = thick * S;
    const deckZ0 = -1.7;
    const deckZ1 = 0.62;
    const dz = deckZ1 - deckZ0;
    const zc = (deckZ0 + deckZ1) / 2;
    this.deck.add(mesh(G.rbox(L, T, dz, 0.06), new THREE.MeshStandardMaterial({ color: '#BFE6FF', roughness: 0.1, metalness: 0.1, transparent: true, opacity: 0.55 }), { z: zc, cast: true, recv: true }));
    this.deck.add(mesh(G.rbox(L + 0.06, 0.08, 0.1, 0.03), brass, { y: T / 2, z: deckZ1 - 0.04 }));
    this.deck.add(mesh(G.rbox(L + 0.06, 0.08, 0.1, 0.03), brass, { y: T / 2, z: deckZ0 + 0.04 }));
    const ends = new THREE.MeshStandardMaterial({ map: hazardTexture(), roughness: 0.5 });
    for (const side of [-1, 1]) this.deck.add(mesh(G.box(0.08, T + 0.04, dz), ends, { x: side * (L / 2 + 0.02), z: zc }));
    // guard rails: exactly the collider's height, so what you see is what stops a slide
    const rH = ELEV.railH * S;
    const rW = ELEV.railW * S;
    for (const side of [-1, 1]) {
      const rx = side * (L / 2 - rW / 2);
      this.deck.add(mesh(G.rbox(rW, rH * 0.42, dz - 0.1, 0.03), brass, { x: rx, y: T / 2 + rH * 0.79, z: zc, cast: true }));
      for (const z of [deckZ0 + 0.15, zc, deckZ1 - 0.15]) this.deck.add(mesh(G.cyl(0.04, 0.04, rH, 8), brass, { x: rx, y: T / 2 + rH / 2, z }));
    }
    // level lights along the front edge
    this.lamps = new THREE.InstancedMesh(G.sphere(10), new THREE.MeshStandardMaterial({ color: '#FFF4E0', emissive: new THREE.Color('#C5F23A'), emissiveIntensity: 1.6 }), 9);
    for (let i = 0; i < 9; i++) {
      m4.compose(new THREE.Vector3(-L / 2 + 0.4 + (i / 8) * (L - 0.8), -T / 2 - 0.02, deckZ1 + 0.02), new THREE.Quaternion(), new THREE.Vector3(0.07, 0.07, 0.07));
      this.lamps.setMatrixAt(i, m4);
    }
    this.lamps.instanceMatrix.needsUpdate = true;
    this.deck.add(this.lamps);
    // VIP corners
    this.zoneViews = this.zones.map((z) => {
      const color = this.ownerColor(z.owner);
      const name = this.app.name(this.team[z.owner]) || '';
      const zw = (z.x1 - z.x0) * S;
      const cx = ((z.x0 + z.x1) / 2) * S;
      const grp = new THREE.Group();
      if (z.h0 < 0) {
        // a mat on the deck + the owner's name on the front edge
        grp.add(mesh(G.rbox(zw, 0.04, dz - 0.1, 0.02), M(color, { rough: 0.6 }), { x: cx, y: T / 2 + 0.02, z: zc }));
        grp.add(mesh(G.plane(zw, T * 0.9), new THREE.MeshBasicMaterial({ map: labelTex(`${name.toUpperCase()}’S CORNER`, color, '#1B1147', 256, 64, 40), toneMapped: false }), { x: cx, z: deckZ1 + 0.005 }));
      } else {
        // the space ABOVE the end ("on top of the pile"): a dashed shelf panel
        // behind the luggage plane, with the owner's name on top
        const zh = (Math.min(z.h1, 120) - z.h0) * S;
        const cy = T / 2 + z.h0 * S + zh / 2;
        const tex = canvasTexture(256, Math.round((256 * zh) / zw), (g, cw, ch) => {
          g.fillStyle = color;
          g.globalAlpha = 0.16;
          g.fillRect(0, 0, cw, ch);
          g.globalAlpha = 0.95;
          g.strokeStyle = color;
          g.lineWidth = 8;
          g.setLineDash([22, 14]);
          g.strokeRect(5, 5, cw - 10, ch - 10);
        });
        grp.add(mesh(G.plane(zw, zh), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false }), { x: cx, y: cy, z: -0.55 }));
        const tag = new THREE.Mesh(G.plane(zw * 0.92, 0.3), new THREE.MeshBasicMaterial({ map: labelTex(`${name.toUpperCase()}’S CORNER`, color, '#1B1147', 320, 64, 36), transparent: true, toneMapped: false }));
        tag.position.set(cx, cy + zh / 2 + 0.18, -0.5);
        grp.add(tag);
      }
      this.deck.add(grp);
      return { z, grp, color, glow: 0 };
    });
    // crew: everyone rides at the back. Pairs stand in their own corner; in a
    // trio they huddle by the piston so nobody stands inside the high shelves.
    const n = this.team.length;
    this.team.forEach((id, k) => {
      const p = this.app.player(id);
      if (!p) return;
      const ch = new Character(p.design || 'coral', { scale: 0.72 });
      ch.root.traverse((o) => {
        if (o.isMesh) o.castShadow = true;
      });
      const z = this.zones.find((q) => q.owner === k);
      const side = z ? Math.sign(z.x0 + z.x1) : 0;
      const lx = n >= 3 ? (k === 2 ? 0 : side * 56 * S) : z ? ((z.x0 + z.x1) / 2) * S : 0;
      const home = new THREE.Vector3(lx, T / 2, -1.35);
      ch.root.position.copy(home);
      this.deck.add(ch.root);
      this.sc.labels.set(id, ch.head, id === this.me ? 'You' : p.name, { you: id === this.me, star: id === this.starId && id !== this.me, small: true });
      this.crew.set(id, { ch, home, lean: 0, react: 0 });
    });
    // luggage (built up front; shown when it drops)
    for (const def of this.defs) {
      const { g, rig, chute } = buildItem(def);
      g.visible = false;
      sc.add(g);
      this.items.set(def.i, { def, grp: g, rig, chute, chuteOn: false, x: 0, y: 0, a: 0, tx: 0, ty: 0, ta: 0, holder: -1, lost: false, init: false, gone: 0, pop: 0 });
    }
  }

  // ───── camera ─────
  freeRect() {
    const W = window.innerWidth;
    const H = window.innerHeight;
    const rect = { l: 0, t: 0, r: W, b: H };
    const hud = this.hud?.hud;
    if (!hud) return rect;
    for (const el of hud.querySelectorAll('[data-topbar], [data-occlude]')) {
      if (el.offsetParent === null) continue;
      const b = el.getBoundingClientRect();
      if (!b.width || !b.height) continue;
      if (el.hasAttribute('data-topbar')) {
        rect.t = Math.max(rect.t, b.bottom);
        continue;
      }
      if (b.width > W * 0.6) {
        if (b.top + b.height / 2 > H / 2) rect.b = Math.min(rect.b, b.top);
        else rect.t = Math.max(rect.t, b.bottom);
      } else if (b.left + b.width / 2 < W / 2) rect.l = Math.max(rect.l, b.right);
      else rect.r = Math.min(rect.r, b.left);
    }
    return rect;
  }

  fitCamera() {
    if (!this.defs) return;
    const cam = this.sc.camera;
    const W = window.innerWidth;
    const H = window.innerHeight;
    const fr = this.freeRect();
    const box = { l: fr.l + 4, t: fr.t + 6, r: fr.r - 4, b: fr.b - 4 };
    if (box.r - box.l < 80 || box.b - box.t < 80) return;
    const w = ELEV.W * S;
    const hh = ELEV.H * S;
    const pts = [];
    for (const x of [-w / 2 - 0.75, w / 2 + 0.75]) for (const y of [0.9, hh + 0.55]) pts.push(new THREE.Vector3(x, y, 0.4));
    const elev = THREE.MathUtils.degToRad(7);
    const dir = new THREE.Vector3(0, Math.sin(elev), Math.cos(elev));
    const target = new THREE.Vector3(0, hh / 2 + 0.4, 0);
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
    let D = 30;
    for (let pass = 0; pass < 3; pass++) {
      let lo = 5;
      let hi = 140;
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

  /** Screen point → world px (y down), on the luggage plane. */
  toWorld(cx, cy) {
    const W = window.innerWidth;
    const H = window.innerHeight;
    const ndc = new THREE.Vector2((cx / W) * 2 - 1, -(cy / H) * 2 + 1);
    this.ray.setFromCamera(ndc, this.sc.camera);
    const p = new THREE.Vector3();
    if (!this.ray.ray.intersectPlane(this.plane, p)) return null;
    return { x: p.x / S + ELEV.W / 2, y: ELEV.H - p.y / S };
  }

  // ───── network ─────
  onSnap(s) {
    if (s.g !== 'elevator') return;
    this.snap = s;
    const t = s.team;
    if (!t) return;
    for (const row of t.it) {
      const [i, x, y, a, holder, flags, ax, ay] = row;
      const v = this.items.get(i);
      if (!v) continue;
      if (flags & 2) {
        if (!v.lost) {
          v.lost = true;
          v.gone = v.init ? 0.0001 : 1;
          if (!v.init) v.grp.visible = false;
        }
        continue;
      }
      v.tx = x;
      v.ty = y;
      v.ta = a;
      v.holder = holder;
      v.chuteOn = Boolean(flags & 4);
      v.hand = holder >= 0 ? { x: ax, y: ay } : null;
      if (!v.init) {
        v.x = x;
        v.y = y;
        v.a = a;
        v.init = true;
        v.grp.visible = true;
        v.pop = 1;
      }
    }
    this.view.angT = t.ang;
    this.view.flT = t.fl;
    this.view.st = t.st;
    this.view.gz = t.gz;
    this.view.gp = t.gp;
    // my hold ended on the server (taken away, lost, round end)
    if (this.my.holding != null) {
      const v = this.items.get(this.my.holding);
      if (!v || v.lost || (v.holder !== this.myIdx() && performance.now() - this.my.grabAt > 400)) this.my.holding = null;
    }
    this.updateHud();
  }

  react(state, secs = 1.1, only = null) {
    for (const [id, c] of this.crew) {
      if (only && !only.includes(id)) continue;
      c.ch.setState(typeof state === 'function' ? state(id) : state);
      c.react = secs;
    }
  }

  onEvent(m) {
    if (m.team && this.snap?.team && m.team !== this.snap.team.key) return;
    const v = m.item != null ? this.items.get(m.item) : null;
    switch (m.e) {
      case 'el_grab':
        if (m.by === this.me) {
          sfx.pop?.();
          haptic(10);
        }
        break;
      case 'el_spawn': {
        sfx.whoosh();
        for (const f of this.flaps) f.open = 1;
        if (v?.def.golden) {
          sfx.fanfare?.();
          crowd.ooh();
          haptic([20, 40, 20]);
          const k = this.myIdx();
          this.toast('GOLDEN SUITCASE!', k >= 0 ? `Parachuting in · +${ELEV.goldenBonus} if it lands on YOUR end (${this.cornerWords(k).includes('LEFT') ? 'left' : 'right'})` : `+${ELEV.goldenBonus} to whoever's corner it ends in`, 'gold');
          this.react((id) => (id === this.me ? 'surprised' : 'smug'), 1.4);
        }
        break;
      }
      case 'el_tired':
        this.my.holding = null;
        this.toast('ARMS TIRED', 'Five seconds per grab. Grab it again.', 'small');
        sfx.boing?.();
        haptic(12);
        break;
      case 'el_taken':
        this.my.holding = null;
        this.toast(`${this.app.name(m.by).toUpperCase()} HAS THAT ONE`, '', 'small');
        sfx.buzz();
        break;
      case 'el_lost': {
        sfx.slideDown();
        sfx.crash();
        crowd.ooh({ gap: 2.5 });
        haptic([30, 40, 30]);
        const gold = v?.def.golden;
        this.toast(gold ? 'THE GOLDEN SUITCASE!' : 'DOWN THE SHAFT', gold ? `Gone. −${ELEV.lostFloors} floor` : `${v ? (v.def.kind === 'carrier' ? 'Cat carrier (empty, relax)' : v.def.name) : 'A bag'} is gone · −${ELEV.lostFloors} floor`, 'bad');
        // whoever let go of it last glances away; everyone else stares
        this.react((id) => (id === m.last ? 'guilty' : 'surprised'), 1.3);
        break;
      }
      case 'el_stall':
        if (m.on) {
          sfx.buzz();
          haptic(16);
        } else sfx.ding?.();
        break;
      case 'el_golden': {
        const owner = m.owner >= 0 ? this.team[m.owner] : null;
        if (owner === this.me) {
          this.toast('IT’S IN YOUR CORNER', `+${ELEV.goldenBonus} if it’s still there at the bell`, 'gold');
          sfx.cash?.();
          haptic([12, 30, 12]);
        } else if (owner) {
          this.toast(`IT’S IN ${this.app.name(owner).toUpperCase()}’S CORNER`, `+${ELEV.goldenBonus} for ${this.app.name(owner)} if it stays`, 'info');
          sfx.ding?.();
        }
        if (owner) this.react((id) => (id === owner ? 'smug' : 'surprised'), 1.6);
        break;
      }
      default:
    }
  }

  // ───── input: grab / drag / drop ─────
  bindWorld(surface) {
    surface.addEventListener('pointerdown', (e) => {
      if (e.target.closest('button, .el-board, [data-topbar]')) return;
      if (this.my.pid != null || !this.playing()) return;
      const p = this.toWorld(e.clientX, e.clientY);
      if (!p) return;
      const hit = this.pick(p.x, p.y);
      if (!hit) return;
      e.preventDefault();
      try {
        surface.setPointerCapture(e.pointerId);
      } catch {}
      this.my.pid = e.pointerId;
      this.my.holding = hit.def.i;
      this.my.grabAt = performance.now();
      this.my.px = p.x;
      this.my.py = p.y;
      this.grabbedOnce = true;
      this.coach?.done();
      this.hud?.hint?.classList.add('gone');
      send({ t: 'in', k: 'grab', id: hit.def.i, x: p.x, y: p.y });
    });
    surface.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.my.pid) return;
      const p = this.toWorld(e.clientX, e.clientY);
      if (!p) return;
      this.my.px = Math.max(6, Math.min(ELEV.W - 6, p.x));
      this.my.py = Math.max(6, Math.min(ELEV.H - 6, p.y));
      this.sendDrag();
    });
    const end = (e) => {
      if (e.pointerId !== this.my.pid) return;
      this.dropMine();
    };
    surface.addEventListener('pointerup', end);
    surface.addEventListener('pointercancel', end);
    surface.addEventListener('lostpointercapture', end);
  }

  sendDrag() {
    const now = performance.now();
    const flush = () => {
      this.my.timer = 0;
      if (this.my.holding == null) return;
      this.my.lastSent = performance.now();
      send({ t: 'in', k: 'drag', x: Math.round(this.my.px * 10) / 10, y: Math.round(this.my.py * 10) / 10 });
    };
    if (now - this.my.lastSent >= 33) flush();
    else if (!this.my.timer) this.my.timer = setTimeout(flush, 33 - (now - this.my.lastSent));
  }

  dropMine() {
    if (this.my.holding != null || this.my.pid != null) {
      clearTimeout(this.my.timer);
      this.my.timer = 0;
      if (this.my.holding != null) {
        send({ t: 'in', k: 'drag', x: this.my.px, y: this.my.py });
        send({ t: 'in', k: 'drop' });
      }
    }
    this.my.holding = null;
    this.my.pid = null;
  }

  /** Topmost bag under a world point, with a forgiving touch radius. */
  pick(x, y) {
    let best = null;
    let bestD = Infinity;
    const pad = this.app.device === 'pc' ? 6 : 16;
    for (const v of this.items.values()) {
      if (v.lost || !v.init) continue;
      const d = v.def;
      const dx = x - v.x;
      const dy = y - v.y;
      let dist;
      if (d.shape === 'circle') dist = Math.max(0, Math.hypot(dx, dy) - d.r);
      else {
        const c = Math.cos(-v.a);
        const s = Math.sin(-v.a);
        const lx = dx * c - dy * s;
        const ly = dx * s + dy * c;
        dist = Math.hypot(Math.max(0, Math.abs(lx) - d.w / 2), Math.max(0, Math.abs(ly) - d.h / 2));
      }
      if (dist > pad) continue;
      if (dist < bestD - 0.01 || (dist === 0 && bestD === 0 && area(d) < area(best.def))) {
        bestD = dist;
        best = v;
      }
    }
    return best;
  }

  playing() {
    return this.app.s?.phase?.name === 'play';
  }

  // ───── HUD ─────
  mountHud(root) {
    const pc = this.app.device === 'pc';
    const time = h('span', { class: 'chip el-time display' });
    const floor = h('span', { class: 'chip el-floor display' }, h('span', { class: 'ef-arrow', text: '▲' }), h('span', { class: 'ef-n', text: 'FLOOR 0' }));
    const place = h('span', { class: 'chip el-place' });
    const needle = h('span', { class: 'em-needle' });
    const meter = h('div', { class: 'el-meter', 'data-topbar': '' }, h('span', { class: 'em-track' }, h('span', { class: 'em-ok' }), needle), h('span', { class: 'em-label' }));
    const gold = h('div', { class: 'el-gold', 'data-topbar': '' }, h('span', { class: 'eg-star', text: '★' }), h('span', { class: 'eg-txt' }), h('span', { class: 'eg-bar' }, h('i', {})));
    const deal = h('div', { class: 'el-deal', 'data-topbar': '' });
    const toast = h('div', { class: 'el-toast' }, h('p', { class: 'et-big display' }), h('p', { class: 'et-sub' }));
    const count = h('div', { class: 'el-count display' });
    const board = h('div', { class: 'el-board', 'data-occlude': '' });
    const hint = h('div', { class: 'el-hint' }, pc ? 'Drag bags to the high side. Fling one to shove.' : 'Drag bags to the high side. Flick one to shove.');
    const hud = h('div', { class: 'el-hud' + (pc ? ' pc' : '') }, h('div', { class: 'el-top', 'data-topbar': '' }, time, floor, place), meter, gold, deal, toast, count, board, hint);
    root.appendChild(hud);
    root.style.touchAction = 'none';
    this.bindWorld(root);
    this.hud = { hud, time, floor, place, meter, needle, gold, deal, toast, count, board, hint };
    // first seconds: a hand on one bag, sliding it toward the high side
    this.coach = new Coach(this.app, root, { target: () => this.coachBag(), text: 'DRAG BAGS · KEEP IT FLAT', move: 'drag' });
    if (this.grabbedOnce) hint.classList.add('gone');
    // the meter's green band is the real red line, to scale
    meter.style.setProperty('--ok', `${((ELEV.redLine / ELEV.maxTilt) * 50).toFixed(2)}%`);
    this.updateHud();
    requestAnimationFrame(() => this.fitCamera());
    setTimeout(() => this.fitCamera(), 350);
    setTimeout(() => this.fitCamera(), 700);
  }

  unmountHud() {
    this.dropMine();
    this.hud = null;
  }

  /** The coach's bag: a free one on the deck, low side first (sticky), and which way to slide it. */
  coachBag() {
    const ang = this.view.ang;
    const py = ELEV.pivot.y;
    const ok = (v) => v && v.init && !v.lost && v.holder < 0 && v.y > py - 170 && v.y < py + 30;
    let v = this.items.get(this.coachItem);
    if (!ok(v)) {
      const side = ang > 0.01 ? 1 : ang < -0.01 ? -1 : 0;
      v = null;
      let best = -Infinity;
      for (const c of this.items.values()) {
        if (!ok(c)) continue;
        const sc = side ? (c.x - ELEV.W / 2) * side : -Math.abs(c.x - ELEV.W / 2);
        if (sc > best) {
          best = sc;
          v = c;
        }
      }
      this.coachItem = v ? v.def.i : null;
    }
    if (!v) return null;
    if (this.coach) this.coach.o.dx = ang > 0.01 ? -80 : ang < -0.01 ? 80 : v.x > ELEV.W / 2 ? -70 : 70;
    const q = new THREE.Vector3(X(v.x), Y(v.y), 0).project(this.sc.camera);
    return { x: (q.x * 0.5 + 0.5) * window.innerWidth, y: (-q.y * 0.5 + 0.5) * window.innerHeight, r: 38 };
  }

  onDevice() {
    this.fitCamera();
  }

  toast(big, sub, kind) {
    const t = this.hud?.toast;
    if (!t) return;
    setText(t.querySelector('.et-big'), big);
    setText(t.querySelector('.et-sub'), sub || '');
    t.className = `el-toast on ${kind || ''}`;
    clearTimeout(this.toastT);
    this.toastT = setTimeout(() => {
      if (this.hud?.toast === t) t.className = `el-toast ${kind || ''}`;
    }, 1700);
  }

  goldItem() {
    for (const v of this.items.values()) if (v.def.golden) return v;
    return null;
  }

  updateHud() {
    const e = this.hud;
    if (!e) return;
    const s = this.app.s;
    if (s.myDeal) {
      setText(e.deal, this.dealShove ? `Deal: let a bag fall off the end yourself · +${s.myDeal.reward}` : `Deal: ${s.myDeal.text}`);
      e.deal.style.display = '';
    } else e.deal.style.display = 'none';
    e.hud.classList.toggle('has-deal', Boolean(s.myDeal));
    // golden suitcase status, from my point of view
    const k = this.myIdx();
    const gv = this.goldItem();
    const gz = this.view.gz;
    let txt;
    let cls = '';
    let prog = 0;
    if (!gv) txt = 'No golden suitcase this round.';
    else if (gz === -2 || gv.lost) {
      txt = 'The golden suitcase went down the shaft.';
      cls = 'lost';
    } else if (!gv.init) {
      const left = Math.max(0, Math.ceil((gv.def.at - Math.max(0, this.gtMs())) / 1000));
      txt = k >= 0 ? `Golden suitcase in ${left}s. Your corner: ${this.cornerWords(k)}` : `Golden suitcase in ${left}s`;
    } else if (gz >= 0) {
      const owner = this.zones[gz]?.owner;
      prog = this.view.gp;
      const set = prog >= 1 ? ' set' : '';
      if (owner === k) {
        txt = prog >= 1 ? `✓ Locked in YOUR corner: +${ELEV.goldenBonus} if it’s still there at the bell` : 'In YOUR corner… let it settle';
        cls = 'mine' + set;
      } else {
        txt = prog >= 1 ? `Locked in ${this.app.name(this.team[owner])}'s corner` : `Settling in ${this.app.name(this.team[owner])}'s corner…`;
        cls = 'theirs' + set;
      }
    } else txt = k >= 0 ? `Golden suitcase: +${ELEV.goldenBonus} if it lands on YOUR end (${this.cornerWords(k).includes('LEFT') ? 'left' : 'right'})` : 'Golden suitcase is loose';
    setText(e.gold.querySelector('.eg-txt'), txt);
    e.gold.className = `el-gold ${cls}`;
    e.gold.querySelector('.eg-bar i').style.transform = `scaleX(${prog.toFixed(3)})`;
    // standings
    const board = this.snap?.board;
    if (board && this.teams.length) {
      const rows = board.map(([key, score, fl], i) => ({ key, score, fl, ids: this.teams[i] || [] })).sort((a, b) => b.score - a.score);
      const myRank = rows.findIndex((r) => r.ids.includes(this.me)) + 1;
      // everyone still level (the start): no rank yet
      const level = rows.every((r) => r.score === rows[0].score);
      setText(e.place, rows.length > 1 ? (level ? '' : `${ordinal(myRank)} of ${rows.length}`) : 'Solo');
      const t = this.snap.team;
      e.board.replaceChildren(
        h('p', { class: 'eb-head', text: 'Highest floor' }),
        ...rows.map((r) => h('p', { class: 'eb-row' + (r.ids.includes(this.me) ? ' me' : '') }, h('span', { text: r.ids.map((id) => (id === this.me ? 'You' : this.app.name(id))).join(' & ') }), h('b', { text: String(floorsOf(r.fl)) }))),
        t ? h('p', { class: 'eb-bags', text: `${t.ab}/${t.dr} bags aboard${t.lost ? ` · ${t.lost} down the shaft` : ''}` }) : null,
        k >= 0 ? h('p', { class: 'eb-corner' }, h('i', { style: { background: this.ownerColor(k) } }), `Your corner: ${this.cornerWords(k)}`) : null,
      );
    }
  }

  gtMs() {
    const start = this.app.s?.phase?.gameStart || this.startAt;
    if (!start) return -1;
    return serverNow() - start;
  }

  // ───── frame ─────
  frame(dt) {
    if (!this.defs) return;
    const now = performance.now();
    const V = this.view;
    V.ang += wrap(V.angT - V.ang) * Math.min(1, dt * 14);
    V.fl += (V.flT - V.fl) * Math.min(1, dt * 6);
    this.deck.rotation.z = -V.ang;
    // shaft scrolls past while we climb
    this.shaftTex.offset.y = V.fl % 1;
    const base = Math.floor(V.fl);
    this.beams.forEach((b, k) => {
      const n = base - 1 + k;
      b.grp.position.y = 8 + (n - V.fl) * FLOOR_H - 3.5;
      b.grp.visible = n >= 0;
      if (b.n !== n) {
        b.n = n;
        b.plate.material.map?.dispose();
        b.plate.material.map = labelTex(n === 0 ? 'GROUND' : `FLOOR ${n}`, 'rgba(18,11,51,0.6)', '#FFF4E0', 288, 102, 56);
        b.plate.material.needsUpdate = true;
      }
    });
    // hatch flaps swing open on a drop, then close
    for (const f of this.flaps) {
      f.open = Math.max(0, f.open - dt * 1.4);
      f.pivot.rotation.z = f.side * -Math.min(1, f.open * 1.6) * 1.2;
    }
    // level lamps along the deck's front edge
    const stalled = Math.abs(V.ang) >= ELEV.redLine;
    const lampColor = stalled ? '#FF6B57' : '#C5F23A';
    if (this.lampColor !== lampColor) {
      this.lampColor = lampColor;
      this.lamps.material.emissive.set(lampColor);
    }
    this.lamps.material.emissiveIntensity = stalled ? 1.2 + Math.sin(now / 180) * 0.5 : 1.6;
    // luggage
    for (const v of this.items.values()) {
      if (!v.init) continue;
      if (v.lost) {
        if (v.gone > 0 && v.gone < 1) {
          v.gone = Math.min(1, v.gone + dt * 1.6);
          v.grp.position.y -= dt * 9;
          v.grp.rotation.z += dt * 3;
          v.grp.scale.setScalar(Math.max(0.01, 1 - v.gone * 0.7));
        }
        if (v.gone >= 1) v.grp.visible = false;
        continue;
      }
      const k = Math.min(1, dt * 18);
      v.x += (v.tx - v.x) * k;
      v.y += (v.ty - v.y) * k;
      v.a += wrap(v.ta - v.a) * k;
      v.grp.position.set(X(v.x), Y(v.y), 0);
      v.grp.rotation.z = -v.a;
      let sc = 1;
      if (v.pop > 0) {
        v.pop = Math.max(0, v.pop - dt * 2.6);
        sc = 1 + Math.sin((1 - v.pop) * Math.PI) * 0.14;
      }
      const held = v.holder >= 0;
      v.grp.scale.setScalar(sc * (held ? 1.05 : 1));
      v.grp.position.z = held ? 0.25 : 0;
      if (v.rig) {
        v.rig.setState(held ? 'surprised' : Math.abs(V.ang) > ELEV.redLine ? 'stumble' : 'idle');
        v.rig.update(dt);
      }
      if (v.chute) {
        // the parachute stays upright and sways while it floats; it packs away on touchdown
        v.chute.visible = v.chuteOn;
        // (the suitcase itself is drawn at its true angle; only the canopy sways)
        if (v.chuteOn) v.chute.rotation.z = v.a + (this.app.reduced ? 0 : Math.sin(now / 260) * 0.12);
      }
      if (v.def.golden) {
        const owner = V.gz >= 0 ? this.zones[V.gz]?.owner : -1;
        if (Math.random() < dt * (owner >= 0 ? 10 : 4)) this.sparks.burst(v.grp.position.x + (Math.random() - 0.5) * 1.2, v.grp.position.y + 0.5, 0.5, owner >= 0 ? [this.ownerColor(owner), '#FFC23D'] : ['#FFC23D', '#FFF4E0'], 2, 1.2, 1.2);
      }
    }
    // corners glow while the golden suitcase sits in them
    for (const [i, zv] of this.zoneViews.entries()) {
      const on = V.gz === i ? 1 : 0;
      zv.glow += (on - zv.glow) * Math.min(1, dt * 6);
      zv.grp.position.y = zv.glow * 0.03 * Math.sin(now / 120);
    }
    // crew lean against the tilt and react
    for (const c of this.crew.values()) {
      c.react = Math.max(0, c.react - dt);
      if (c.react <= 0) {
        const tilt = Math.abs(V.ang);
        c.ch.setState(tilt > ELEV.redLine * 1.6 ? 'surprised' : tilt > ELEV.redLine ? 'think' : 'idle');
      }
      c.lean += (V.ang * 0.8 - c.lean) * Math.min(1, dt * 5);
      c.ch.root.rotation.z = c.lean; // stays upright-ish while the deck tilts
      c.ch.update(dt);
    }
    this.drawHands();
    this.sparks.update(dt);
    this.sc.labels.update(this.sc.camera);
    this.frameHud();
  }

  drawHands() {
    const live = new Set();
    for (const v of this.items.values()) {
      if (v.lost || v.holder < 0) continue;
      const id = this.team[v.holder];
      if (!id) continue;
      live.add(id);
      let hand = this.hands.get(id);
      if (!hand) {
        const color = designById(this.app.player(id)?.design || 'coral')?.outfit || '#FF6B57';
        const gl = glove(color);
        const band = mesh(G.cyl(0.06, 0.06, 1, 10), basic(color, { opacity: 0.8 }));
        this.scene.add(gl, band);
        hand = { gl, band, x: v.x, y: v.y };
        this.hands.set(id, hand);
      }
      const target = id === this.me && this.my.holding === v.def.i ? { x: this.my.px, y: this.my.py } : v.hand || { x: v.x, y: v.y };
      const k = id === this.me ? 1 : 0.35;
      hand.x += (target.x - hand.x) * k;
      hand.y += (target.y - hand.y) * k;
      hand.gl.visible = true;
      hand.gl.position.set(X(hand.x), Y(hand.y), 0.75);
      const a = new THREE.Vector3(X(hand.x), Y(hand.y), 0.6);
      const b = new THREE.Vector3(X(v.x), Y(v.y), 0.45);
      const len = a.distanceTo(b);
      hand.band.visible = len > 0.15;
      hand.band.position.copy(a).add(b).multiplyScalar(0.5);
      hand.band.scale.set(1, len, 1);
      hand.band.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
    }
    for (const [id, hand] of this.hands) if (!live.has(id)) {
      hand.gl.visible = false;
      hand.band.visible = false;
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
      }
      e.count.style.display = '';
    } else if (phase === 'play' && this.gtMs() < 700) {
      if (e.count.textContent !== 'GO!') {
        e.count.textContent = 'GO!';
        e.count.classList.remove('pop');
        void e.count.offsetWidth;
        e.count.classList.add('pop');
        sfx.go();
      }
      e.count.style.display = '';
    } else e.count.style.display = 'none';
    const gt = this.gtMs();
    const left = phase === 'play' ? Math.max(0, this.duration - gt / 1000) : this.duration;
    setText(e.time, clock(left));
    e.time.classList.toggle('urgent', phase === 'play' && left <= 10);
    const fl = floorsOf(this.view.fl);
    const ft = fl === 0 ? 'GROUND' : `FLOOR ${fl}`;
    const fn = e.floor.querySelector('.ef-n');
    if (fn.textContent !== ft) {
      fn.textContent = ft;
      if (fl > 0) {
        e.floor.classList.remove('bump');
        void e.floor.offsetWidth;
        e.floor.classList.add('bump');
        if (fl % 5 === 0) {
          sfx.ding?.();
          this.react('cheer', 0.9);
        }
      }
    }
    const stalled = Math.abs(this.view.ang) >= ELEV.redLine;
    e.floor.classList.toggle('stalled', stalled);
    // tilt meter (to scale: ±maxTilt across the bar)
    const f = Math.max(-1, Math.min(1, this.view.ang / ELEV.maxTilt));
    e.needle.style.left = `${(50 + f * 50).toFixed(2)}%`;
    e.meter.classList.toggle('stalled', stalled);
    const lbl = stalled ? `STALLED · move weight to the ${this.view.ang > 0 ? 'LEFT' : 'RIGHT'}` : 'LEVEL · GOING UP';
    const el = e.meter.querySelector('.em-label');
    if (el.textContent !== lbl) el.textContent = lbl;
    // the golden-suitcase countdown ticks once a second (no per-frame DOM rebuilds)
    const gv = this.goldItem();
    if (gv && !gv.init) {
      const sec = Math.ceil((gv.def.at - Math.max(0, this.gtMs())) / 1000);
      if (sec !== this.goldSec) {
        this.goldSec = sec;
        this.updateHud();
      }
    }
  }

  // ───── test-harness bot: keeps it level; sometimes goes for the gold ─────
  bot(now, skill = 0.8) {
    const t = this.snap?.team;
    if (!t || !this.playing() || this.botHold) return; // botHold: the harness freezes hands to photograph a moment
    const b = this.botState || (this.botState = { path: null, k: 0, at: 0, item: null, seg: 1, greedy: Math.random() < 0.6 });
    if (now - b.at < 45) return;
    b.at = now;
    const ang = this.view.angT;
    const k = this.myIdx();
    if (b.item == null) {
      const free = [...this.items.values()].filter((v) => v.init && !v.lost && v.holder < 0);
      if (!free.length) return;
      const deck = (v) => toDeck(v.x, v.y, ang);
      let pick = null;
      let to = null;
      const gv = free.find((v) => v.def.golden);
      const mine = this.zones.filter((z) => z.owner === k);
      // greedy bots park the gold in their own corner (low corners only, to keep it simple)
      if (gv && b.greedy && mine.length && mine[0].h0 < 0 && skill > 0.6) {
        const dz = deck(gv);
        if (zoneAt(this.zones, dz.x, dz.h) < 0 || this.zones[zoneAt(this.zones, dz.x, dz.h)].owner !== k) {
          pick = gv;
          const z = mine[0];
          to = { lx: (z.x0 + z.x1) / 2, h: gv.def.h / 2 + 4 };
        }
      }
      if (!pick && Math.abs(ang) > 0.07 + (1 - skill) * 0.05) {
        // take a bag off the TOP of the low side and set it down on the high side
        // (pulling from under the pile topples it: measured worse than doing nothing)
        const heavy = Math.sign(ang);
        const live = [...this.items.values()].filter((v) => v.init && !v.lost);
        const halfW = (v) => (v.def.w || v.def.r * 2) / 2;
        const halfH = (v) => (v.def.h || v.def.r * 2) / 2;
        const onTop = (v) => {
          const d = deck(v);
          return !live.some((o) => o !== v && Math.abs(deck(o).x - d.x) < halfW(o) + halfW(v) - 4 && deck(o).h > d.h + 4);
        };
        const cands = free.filter((v) => !v.def.golden && Math.sign(deck(v).x) === heavy && onTop(v)).sort((p, q) => Math.abs(deck(q).x) - Math.abs(deck(p).x));
        pick = cands[k % Math.max(1, Math.min(2, cands.length))] || cands[0];
        if (pick) {
          const lx = -heavy * (50 + Math.random() * 60);
          const surf = Math.max(0, ...live.filter((o) => o !== pick && Math.abs(deck(o).x - lx) < halfW(o) + halfW(pick)).map((o) => deck(o).h + halfH(o)));
          to = { lx, h: surf + halfH(pick) + 6 };
        }
      }
      if (!pick || !to) return;
      b.item = pick.def.i;
      const end = fromDeck(to.lx, to.h, ang);
      const lift = Math.max(70, Math.min(pick.y, end.y) - 90);
      b.path = [{ x: pick.x, y: pick.y }, { x: pick.x, y: lift }, { x: end.x, y: lift }, { x: end.x, y: end.y }];
      b.k = 0;
      b.seg = 1;
      this.my.holding = pick.def.i;
      this.my.grabAt = performance.now();
      this.my.px = pick.x;
      this.my.py = pick.y;
      send({ t: 'in', k: 'grab', id: pick.def.i, x: pick.x, y: pick.y });
      return;
    }
    const v = this.items.get(b.item);
    if (!v || v.lost || this.my.holding == null) {
      b.item = null;
      return;
    }
    const a = b.path[b.seg - 1];
    const c = b.path[b.seg];
    b.k += 0.09 + skill * 0.06;
    const f = Math.min(1, b.k);
    this.my.px = a.x + (c.x - a.x) * f;
    this.my.py = a.y + (c.y - a.y) * f;
    send({ t: 'in', k: 'drag', x: this.my.px, y: this.my.py });
    if (f >= 1) {
      b.k = 0;
      b.seg++;
      if (b.seg >= b.path.length) {
        send({ t: 'in', k: 'drop' });
        this.my.holding = null;
        b.item = null;
        b.at = now + 350;
      }
    }
  }

  dispose() {
    this.dropMine();
    window.removeEventListener('blur', this.onBlur);
    window.removeEventListener('resize', this.onResize);
    clearTimeout(this.toastT);
    this.sc.labels.clear();
    this.sc.labels.root.remove();
    this.scene.traverse((o) => {
      if (o.isInstancedMesh) o.dispose();
    });
  }
}

// ───── how-to practice: a little seesaw, the same grab and drag ─────
export function elevatorPractice(app) {
  const { Engine, Bodies, Composite, Body, Constraint } = Matter;
  const Wd = 260;
  const Hd = 170;
  const canvas = h('canvas', { class: 'elp-canvas', width: Wd * 2, height: Hd * 2 });
  const prompt = h('p', { class: 'sp-prompt' });
  const chips = h('div', { class: 'p-chips' });
  const line = h('p', { class: 'elp-line' });
  const el = h('div', { class: 'practice el-practice' }, h('p', { class: 'eyebrow', text: 'Try it: level the platform' }), prompt, canvas, chips, line);
  const engine = Engine.create();
  engine.gravity.scale = 0.001;
  const pivot = { x: Wd / 2, y: 118 };
  const halfL = 100;
  // same build as the real platform: a slab with a low rail at each end, one rigid body
  const surf = { density: 0.004, friction: 0.5, frictionStatic: 0.6 };
  const slab = Bodies.rectangle(pivot.x, pivot.y, halfL * 2, 10, surf);
  const rails = [-1, 1].map((s) => Bodies.rectangle(pivot.x + s * (halfL - 3), pivot.y - 9, 6, 9, { ...surf, density: 0.0005 }));
  const deck = Body.create({ parts: [slab, ...rails], ...surf });
  Body.setCentre(deck, pivot, false);
  const pin = Constraint.create({ pointA: { ...pivot }, bodyB: deck, pointB: { x: 0, y: 0 }, stiffness: 1, length: 0 });
  // tuned so one bag near the end tips it past the red line (measured 0.20 rad)
  // and gold-in-the-corner + the bag at the far end comes back level
  const bag = Bodies.rectangle(pivot.x + 72, pivot.y - 19, 34, 26, { density: 0.0016, friction: 0.5, chamfer: { radius: 4 } });
  const gold = Bodies.rectangle(pivot.x, 20, 32, 22, { density: 0.0032, friction: 0.5, chamfer: { radius: 4 } });
  Composite.add(engine.world, [deck, pin, bag, Bodies.rectangle(Wd / 2, -10, Wd + 40, 20, { isStatic: true })]);
  // the spring is softer than the real one so the small deck reads the same
  const K = 0.5;
  const C = 22;
  const red = ELEV.redLine;
  let goldIn = false;
  let stage = 0; // 0 level it · 1 gold into your corner · 2 done
  let levelSince = null;
  let grab = null;
  let grabbed = false;
  const bodies = [bag];
  const toLocal = (ev) => {
    const r = canvas.getBoundingClientRect();
    return { x: ((ev.clientX - r.left) / r.width) * Wd, y: ((ev.clientY - r.top) / r.height) * Hd };
  };
  canvas.addEventListener('pointerdown', (ev) => {
    const p = toLocal(ev);
    const hit = bodies.find((b) => Matter.Bounds.contains({ min: { x: b.bounds.min.x - 12, y: b.bounds.min.y - 12 }, max: { x: b.bounds.max.x + 12, y: b.bounds.max.y + 12 } }, p));
    if (!hit) return;
    ev.preventDefault();
    try {
      canvas.setPointerCapture(ev.pointerId);
    } catch {}
    grab = Constraint.create({ pointA: p, bodyB: hit, pointB: { x: 0, y: 0 }, stiffness: 0.16, damping: 0.08, length: 0 });
    Composite.add(engine.world, grab);
    grabbed = true;
    sfx.pop?.();
  });
  canvas.addEventListener('pointermove', (ev) => {
    if (grab) grab.pointA = toLocal(ev);
  });
  const letGo = () => {
    if (!grab) return;
    Composite.remove(engine.world, grab);
    grab = null;
  };
  for (const k of ['pointerup', 'pointercancel', 'lostpointercapture']) canvas.addEventListener(k, letGo);
  const ctx = canvas.getContext('2d');
  const reset = (b, x, y) => {
    Body.setPosition(b, { x, y });
    Body.setVelocity(b, { x: 0, y: 0 });
    Body.setAngle(b, 0);
    Body.setAngularVelocity(b, 0);
  };
  const paint = () => {
    const pc = app.device === 'pc';
    const txt = stage === 0 ? (pc ? 'Drag the bag toward the middle until the lights go green.' : 'Hold the bag, drag it toward the middle until the lights go green.') : stage === 1 ? 'Gold into YOUR corner, then level it again.' : 'Level = going up. The gold pays whoever’s corner it ends in.';
    if (prompt.textContent !== txt) prompt.textContent = txt;
    const key = `${stage}|${grabbed}`;
    if (chips.dataset.k !== key) {
      chips.dataset.k = key;
      chips.replaceChildren(h('span', { class: 'p-chip' + (stage > 0 ? ' ok' : ''), text: stage > 0 ? '✓ Level' : 'Level it' }), h('span', { class: 'p-chip' + (stage > 1 ? ' ok' : ''), text: stage > 1 ? '✓ Gold in your corner' : 'Gold in your corner' }));
    }
  };
  paint();
  const off = onFrame((dt) => {
    deck.torque = -K * deck.angle - C * deck.angularVelocity;
    Engine.update(engine, Math.min(33, dt * 1000));
    Body.setPosition(deck, pivot);
    Body.setVelocity(deck, { x: 0, y: 0 });
    if (Math.abs(deck.angle) > ELEV.maxTilt) {
      Body.setAngle(deck, Math.sign(deck.angle) * ELEV.maxTilt);
      Body.setAngularVelocity(deck, 0);
    }
    // anything that falls off comes back from the top (it's practice)
    for (const b of bodies) if (b.position.y > Hd + 40 || b.position.x < -40 || b.position.x > Wd + 40) reset(b, pivot.x + (b === gold ? 0 : 40), 20);
    const level = Math.abs(deck.angle) < red;
    const onDeck = (b) => {
      const d = toDeckLocal(b.position, deck.angle);
      return Math.abs(d.x) < halfL && d.h > 0 && d.h < 40;
    };
    if (stage === 0) {
      if (grabbed && level && onDeck(bag) && !grab) levelSince ??= performance.now();
      else levelSince = null;
      if (levelSince && performance.now() - levelSince > 900) {
        stage = 1;
        levelSince = null;
        sfx.ding();
        Composite.add(engine.world, gold);
        bodies.push(gold);
        reset(gold, pivot.x - 10, 20);
        line.textContent = '';
      }
    } else if (stage === 1) {
      const d = toDeckLocal(gold.position, deck.angle);
      goldIn = d.x < -halfL * 0.52 && d.x > -halfL && d.h > 0 && d.h < 40;
      if (goldIn && level && !grab) levelSince ??= performance.now();
      else levelSince = null;
      if (goldIn && !level && !grab) line.textContent = 'Heavy, isn’t it? Move the bag to the other end to balance it.';
      if (levelSince && performance.now() - levelSince > 1000) {
        stage = 2;
        sfx.cash?.();
        app.stage?.express?.(app.s.you, 'happy', 0.8);
        line.textContent = 'In the real game, nobody else wants the gold in your corner.';
      }
    }
    paint();
    // draw
    ctx.setTransform(2, 0, 0, 2, 0, 0);
    ctx.fillStyle = '#241568';
    ctx.fillRect(0, 0, Wd, Hd);
    ctx.fillStyle = '#3A22A8';
    ctx.fillRect(pivot.x - 8, pivot.y, 16, Hd - pivot.y);
    ctx.save();
    ctx.translate(pivot.x, pivot.y);
    ctx.rotate(deck.angle);
    ctx.fillStyle = '#BFE6FF';
    ctx.fillRect(-halfL, -5, halfL * 2, 10);
    // your corner: the left end, in your colour, labelled right on the deck
    const mine = designById(app.player(app.s?.you)?.design || 'grape')?.outfit || '#A66BFF';
    ctx.fillStyle = mine;
    ctx.fillRect(-halfL, -5, halfL * 0.48, 10);
    ctx.fillStyle = '#1B1147';
    ctx.font = '8px "Lilita One", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('YOUR CORNER', -halfL + halfL * 0.24, 3);
    ctx.fillStyle = '#FFC23D';
    for (const s of [-1, 1]) ctx.fillRect(s * (halfL - 3) - 3, -14, 6, 9);
    ctx.fillStyle = level ? '#C5F23A' : '#FF6B57';
    for (let i = 0; i < 7; i++) ctx.fillRect(-halfL + 14 + i * 29, 6, 6, 3);
    ctx.restore();
    ctx.textAlign = 'left';
    ctx.fillStyle = level ? '#C5F23A' : '#FF6B57';
    ctx.font = '11px "Lilita One", sans-serif';
    ctx.fillText(level ? 'LEVEL · GOING UP' : 'TILTED · STALLED', 8, 16);
    for (const b of bodies) {
      ctx.save();
      ctx.translate(b.position.x, b.position.y);
      ctx.rotate(b.angle);
      const bw = b.bounds.max.x - b.bounds.min.x;
      void bw;
      const w2 = b === gold ? 32 : 34;
      const h2 = b === gold ? 22 : 26;
      ctx.fillStyle = b === gold ? '#FFC23D' : '#47B5FF';
      ctx.fillRect(-w2 / 2, -h2 / 2, w2, h2);
      ctx.fillStyle = '#1B1147';
      ctx.font = '9px "Lilita One", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(b === gold ? '★ VIP' : 'BAG', 0, 3);
      ctx.restore();
    }
    if (grab) {
      ctx.strokeStyle = 'rgba(197,242,58,0.8)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(grab.pointA.x, grab.pointA.y);
      ctx.lineTo(grab.bodyB.position.x, grab.bodyB.position.y);
      ctx.stroke();
    }
  });
  function toDeckLocal(p, angle) {
    const dx = p.x - pivot.x;
    const dy = p.y - pivot.y;
    const c = Math.cos(-angle);
    const s = Math.sin(-angle);
    return { x: dx * c - dy * s, h: -(dx * s + dy * c) - 5 };
  }
  return {
    el,
    dispose() {
      off();
      Engine.clear(engine);
    },
  };
}
