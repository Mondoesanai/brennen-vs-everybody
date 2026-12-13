// Stack Your Alibi — client. A police-lineup height chart on the back wall,
// an EXHIBIT A plinth in the middle, supply shelves on both sides. Everyone on
// the team touches the same server-owned pile of awkward props; each player
// privately carries an alibi the others can't see until the results.
import * as THREE from 'three';
import Matter from 'matter-js';
import { BaseScene, setScene, onFrame } from '../render/engine.js';
import { G, M, basic, mesh, canvasTexture, shade } from '../render/kit.js';
import { Character } from '../render/character.js';
import { Labels } from '../render/labels.js';
import { Sparks } from '../render/sparks.js';
import { setPortrait } from '../render/portraits.js';
import { designById } from '../../../shared/characters.js';
import { STACK, propSize, wrapAngle, fmtMetres } from '../../../shared/stack.js';
import { send, serverNow } from '../net.js';
import { h, setText } from '../ui/dom.js';
import { sfx, haptic, crowd } from '../audio.js';
import { clock, ordinal } from '../ui/util.js';
import { Coach } from '../ui/coach.js';

const S = 1 / 40; // px → world units
const X = (x) => (x - STACK.W / 2) * S;
const Y = (y) => (STACK.H - y) * S;
const DEPTH = 0.72;

class StackScene extends BaseScene {
  constructor() {
    super();
    const sc = this.scene;
    sc.background = new THREE.Color('#1D1160');
    sc.add(new THREE.HemisphereLight('#DCD0FF', '#2A1670', 1.0));
    const key = new THREE.DirectionalLight('#FFE9D2', 2.3);
    key.position.set(-5, 14, 12);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    Object.assign(key.shadow.camera, { left: -8, right: 8, top: 10, bottom: -10, near: 2, far: 50 });
    key.shadow.bias = -0.0006;
    key.shadow.normalBias = 0.03;
    key.target.position.set(0, 8, 0);
    sc.add(key, key.target);
    this.key = key;
    const rim = new THREE.DirectionalLight('#8EA2FF', 0.8);
    rim.position.set(8, 6, -6);
    sc.add(rim);
    this.camera.fov = 30;
    this.labels = new Labels('stack');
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

function labelTex(text, bg, fg, w = 256, hh = 96, size = 54) {
  return canvasTexture(w, hh, (g) => {
    if (bg) {
      g.fillStyle = bg;
      rr(g, 3, 3, w - 6, hh - 6, Math.min(24, hh / 3));
      g.fill();
    }
    g.fillStyle = fg;
    g.font = `${size}px "Lilita One", sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, w / 2, hh / 2 + 4);
  });
}

/** The back wall: a lineup height chart over the plinth, pegboard behind the shelves. */
function wallTexture() {
  const k = 2; // texture px per world px
  return canvasTexture(STACK.W * k, (STACK.H - STACK.ceil) * k, (g, w, hh) => {
    g.scale(k, k);
    g.translate(0, -STACK.ceil);
    const W = STACK.W;
    const H = STACK.H;
    const grd = g.createLinearGradient(0, 0, 0, H);
    grd.addColorStop(0, '#2B1C8E');
    grd.addColorStop(1, '#22157A');
    g.fillStyle = grd;
    g.fillRect(0, STACK.ceil, W, H - STACK.ceil);
    // pegboard behind the shelves
    g.fillStyle = 'rgba(255,244,224,0.07)';
    for (const [x0, x1] of [[0, 112], [288, W]]) for (let y = STACK.ceil + 16; y < H; y += 20) for (let x = x0 + 10; x < x1; x += 20) {
      g.beginPath();
      g.arc(x, y, 1.8, 0, Math.PI * 2);
      g.fill();
    }
    // the lineup chart: a line every 25 px (0.25 m), numbers every half metre
    const top = STACK.plinth.top;
    g.fillStyle = 'rgba(255,244,224,0.05)';
    g.fillRect(116, STACK.ceil, 168, top - STACK.ceil);
    for (let d = 25; top - d > STACK.ceil + 8; d += 25) {
      const y = top - d;
      const major = d % 50 === 0;
      g.strokeStyle = major ? 'rgba(255,244,224,0.42)' : 'rgba(255,244,224,0.16)';
      g.lineWidth = major ? 1.6 : 1;
      g.beginPath();
      g.moveTo(118, y);
      g.lineTo(282, y);
      g.stroke();
      if (major) {
        g.fillStyle = 'rgba(255,244,224,0.62)';
        g.font = '11px "Lilita One", sans-serif';
        g.textAlign = 'left';
        g.fillText(`${(d / 100).toFixed(1)}`, 120, y - 3);
        g.textAlign = 'right';
        g.fillText(`${(d / 100).toFixed(1)}`, 280, y - 3);
      }
    }
    void w;
    void hh;
  });
}

function porcelainTexture() {
  return canvasTexture(256, 256, (g, w, hh) => {
    g.fillStyle = '#FFF6E6';
    g.fillRect(0, 0, w, hh);
    g.fillStyle = '#2E3FE0';
    g.fillRect(0, hh * 0.36, w, hh * 0.04);
    g.fillRect(0, hh * 0.62, w, hh * 0.03);
    g.strokeStyle = '#2E3FE0';
    g.lineWidth = 5;
    for (let i = 0; i < 6; i++) {
      const cx = (i + 0.5) * (w / 6);
      g.beginPath();
      g.arc(cx, hh * 0.5, 13, 0.2, Math.PI * 1.7);
      g.stroke();
      g.beginPath();
      g.arc(cx + 6, hh * 0.5 + 2, 5, 0, Math.PI * 2);
      g.stroke();
    }
    g.fillStyle = '#FFC23D';
    g.fillRect(0, hh * 0.86, w, hh * 0.04);
  });
}

// ───── props (built to their colliders, in the prop's own px frame) ─────
const P = (v) => v * S;

function lathe(points, mat, seg = 32) {
  const pts = points.map(([r, y]) => new THREE.Vector2(P(r), P(y)));
  const m = new THREE.Mesh(new THREE.LatheGeometry(pts, seg), mat);
  return m;
}

function buildProp(def) {
  const g = new THREE.Group();
  const at = (o, x, y, z = 0) => {
    o.position.set(P(x), -P(y), z);
    g.add(o);
    return o;
  };
  const D = DEPTH;
  switch (def.kind) {
    case 'chair': {
      const cushion = M('#3446E8', { rough: 0.55 });
      const frame = M('#1B1147', { rough: 0.4 });
      const chrome = M('#C9D3FF', { rough: 0.22, metal: 0.65 });
      at(mesh(G.rbox(P(12), P(52), D * 0.86, 0.06), cushion), -24, -24);
      at(mesh(G.rbox(P(6), P(40), D * 0.9, 0.03), frame), -19, -18, 0);
      at(mesh(G.rbox(P(64), P(14), D, 0.06), cushion), 0, 6);
      at(mesh(G.rbox(P(64), P(3), D * 1.02, 0.02), M('#FF8FB8', { rough: 0.5 })), 0, 12);
      at(mesh(G.cyl(P(4), P(4), P(24), 14), chrome), 0, 25);
      at(mesh(G.rbox(P(58), P(4), D * 0.9, 0.02), frame), 0, 39);
      for (const wx of [-25, 0, 25]) for (const z of [-0.2, 0.2]) at(mesh(G.sphere(12), frame, { sx: P(3.6) }), wx, 42, wx === 0 ? z * 1.4 : z);
      break;
    }
    case 'duck': {
      const yellow = M('#FFD23D', { rough: 0.3 });
      at(mesh(G.sphere(28), yellow, { sx: P(18), sy: P(16), sz: P(15) }), 0, 9);
      at(mesh(G.cone(P(6), P(12), 12), yellow, { rz: 0.9 }), -15, -2);
      at(mesh(G.sphere(24), yellow, { sx: P(11) }), 9, -14);
      at(mesh(G.sphere(16), M('#FF8A1F', { rough: 0.35 }), { sx: P(6), sy: P(3), sz: P(5) }), 18, -12);
      for (const z of [-1, 1]) at(mesh(G.sphere(10), M('#1B1147', { rough: 0.2 }), { sx: P(2.2) }), 12, -17, z * P(8));
      at(mesh(G.sphere(16), M('#F2B91F', { rough: 0.35 }), { sx: P(8), sy: P(5), sz: P(10) }), -3, 6, 0);
      break;
    }
    case 'cone': {
      const orange = M('#FF7A1A', { rough: 0.45 });
      const band = M('#FFF4E0', { rough: 0.4 });
      at(mesh(G.cyl(P(7), P(20), P(54), 28), orange), 0, -4);
      const r = (y) => 7 + ((y + 31) / 54) * 13; // radius at prop-y along the body
      for (const y of [-14, 2]) at(mesh(G.cyl(r(y - 4) + 0.4, r(y + 4) + 0.4, P(8), 28), band), 0, y).scale.set(S, 1, S);
      at(mesh(G.rbox(P(52), P(8), P(44), 0.04), M('#D9520F', { rough: 0.5 })), 0, 27);
      break;
    }
    case 'vase': {
      const mat = new THREE.MeshPhysicalMaterial({ map: porcelainTexture(), roughness: 0.18, clearcoat: 1, clearcoatRoughness: 0.08 });
      const v = lathe([[0, -35], [11, -35], [12, -32], [15, -28], [18, -16], [18, -2], [15, 10], [10, 15], [8.5, 22], [9, 28], [12.5, 30], [13, 34], [10.5, 36], [0, 36]].map(([r, y]) => [r, y]), mat, 40);
      at(v, 0, 0);
      at(mesh(G.torus(P(12.5), P(1.6), Math.PI * 2, 32), M('#FFC23D', { rough: 0.25, metal: 0.6 }), { rx: Math.PI / 2 }), 0, -32);
      // the price tag on a string
      const tag = new THREE.Mesh(G.plane(P(22), P(12)), new THREE.MeshBasicMaterial({ map: labelTex('$40,000', '#FFF4E0', '#1B1147', 192, 104, 40), transparent: true, toneMapped: false, side: THREE.DoubleSide }));
      at(tag, 16, -16, P(10)).rotation.z = -0.35;
      at(mesh(G.cyl(0.008, 0.008, P(10), 6), M('#1B1147')), 11, -21, P(8)).rotation.z = 0.9;
      break;
    }
    case 'pin': {
      const white = new THREE.MeshPhysicalMaterial({ color: '#FFF4E0', roughness: 0.2, clearcoat: 1 });
      at(lathe([[0, -37], [8.5, -37], [12, -33], [15, -24], [15, -16], [12, -8], [7.5, -1], [5.6, 6], [6.5, 14], [8.6, 20], [9, 26], [6.8, 31], [3, 33], [0, 33.5]], white, 32), 0, 0);
      for (const y of [-7, -11]) at(mesh(G.torus(P(5.9), P(1.1), Math.PI * 2, 24), M('#FF3B30', { rough: 0.3 }), { rx: Math.PI / 2 }), 0, y);
      break;
    }
    case 'pizza': {
      const card = M('#E8B46A', { rough: 0.8 });
      at(mesh(G.rbox(P(98), P(12), D * 1.15, 0.02), card), 0, 0);
      at(mesh(G.rbox(P(98.4), P(2), D * 1.17, 0.01), M('#D49A4E', { rough: 0.8 })), 0, -2);
      const front = new THREE.Mesh(G.plane(P(70), P(9)), new THREE.MeshBasicMaterial({ map: labelTex('HOT PIZZA', null, '#C93A2E', 384, 48, 40), transparent: true, toneMapped: false }));
      at(front, 0, 1, (D * 1.15) / 2 + 0.005);
      break;
    }
    case 'cactus': {
      const pot = M('#E0734B', { rough: 0.6 });
      const green = M('#5FBF5A', { rough: 0.5 });
      at(mesh(G.cyl(P(19), P(15), P(24), 24), pot), 0, 22);
      at(mesh(G.torus(P(18.5), P(2.2), Math.PI * 2, 24), M('#C95E38', { rough: 0.6 }), { rx: Math.PI / 2 }), 0, 11);
      at(mesh(G.cyl(P(17), P(17), P(1), 24), M('#3A2416', { rough: 0.9 })), 0, 11.5);
      at(mesh(G.capsule(P(10), P(22), 16), green), 0, -10);
      at(mesh(G.capsule(P(4.6), P(8), 10), green, { rz: Math.PI / 2 }), 8, -6);
      at(mesh(G.capsule(P(5), P(8), 12), green), 14, -14);
      at(mesh(G.sphere(12), M('#FF8FB8', { rough: 0.4 }), { sx: P(4.5) }), 0, -31);
      const dot = M('#FFF4E0', { rough: 0.5 });
      for (const [sx, sy] of [[-6, -22], [5, -16], [-7, -6], [6, 0], [-5, 6], [3, -26], [14, -20]]) at(mesh(G.sphere(6), dot, { sx: P(1.2) }), sx, sy, P(9));
      break;
    }
    case 'lamp': {
      const coral = M('#FF6B57', { rough: 0.35 });
      at(mesh(G.cyl(P(23), P(23), P(8), 28), M('#1B1147', { rough: 0.4 })), 0, 30);
      at(mesh(G.cyl(P(3), P(3), P(46), 12), coral), -4, 4);
      at(mesh(G.sphere(12), coral, { sx: P(4.5) }), -4, -19);
      at(mesh(G.cyl(P(6), P(17), P(18), 24), coral), 10, -24);
      at(mesh(G.sphere(16), M('#FFF4E0', { emissive: '#FFE39A', ei: 1.6 }), { sx: P(6) }), 10, -15);
      break;
    }
    default:
      at(mesh(G.rbox(P(propSize(def).w), P(propSize(def).h), D, 0.05), M('#FFF4E0')), 0, 0);
  }
  g.traverse((m) => {
    if (m.isMesh) {
      m.castShadow = true;
      m.receiveShadow = true;
    }
  });
  return g;
}

function glove(color) {
  const g = new THREE.Group();
  g.add(mesh(G.sphere(18), M(color, { rough: 0.45 }), { sx: 0.32, sy: 0.28, sz: 0.24 }));
  g.add(mesh(G.sphere(12), M(shade(color, 0.08), { rough: 0.45 }), { x: -0.25, y: 0.08, sx: 0.11 }));
  g.add(mesh(G.cyl(0.19, 0.21, 0.18, 16), M('#FFF4E0', { rough: 0.4 }), { y: -0.3 }));
  g.traverse((m) => {
    if (m.isMesh) m.castShadow = true;
  });
  return g;
}

// shatter sound from the shared kit (no new audio primitives needed)
function shatter() {
  sfx.bonk();
  sfx.duck();
  setTimeout(() => sfx.zap(), 30);
  setTimeout(() => sfx.click(), 80);
  setTimeout(() => sfx.click(), 140);
  setTimeout(() => sfx.click(), 210);
}

export class StackClient {
  constructor(app) {
    this.id = 'stack';
    this.app = app;
    this.sc = new StackScene();
    this.scene = this.sc.scene;
    this.hud = null;
    this.items = new Map();
    this.hands = new Map();
    this.shards = [];
    this.sparks = new Sparks(this.scene, 160);
    this.my = { holding: null, px: 0, py: 0, pid: null, lastSent: 0, timer: 0, spin: 0 };
    this.ray = new THREE.Raycaster();
    this.plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
    this.onKey = this.onKey.bind(this);
    this.onKeyUp = this.onKeyUp.bind(this);
    this.onBlur = () => this.dropMine();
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

  onInit(d) {
    this.startAt = d.startAt || this.startAt;
    if (this.defs) return;
    this.defs = d.items;
    this.team = d.team || [];
    this.teams = d.teams || [];
    this.trio = d.trio;
    this.duration = d.duration;
    this.buildSecs = d.buildSecs;
    this.starId = d.starId;
    this.alibi = d.alibi;
    this.dealVase = d.dealVase;
    this.buildWorld();
    this.fitCamera();
    this.renderPanel();
  }

  buildWorld() {
    const sc = this.scene;
    const { W, H, plinth, shelves, shelfT } = STACK;
    const w = W * S;
    const hh = (H - STACK.ceil) * S;
    sc.add(mesh(G.plane(w, hh), new THREE.MeshStandardMaterial({ map: wallTexture(), roughness: 0.85 }), { y: hh / 2, z: -DEPTH / 2 - 0.02, recv: true }));
    // floor: a lino strip
    const lino = canvasTexture(256, 64, (g, tw, th) => {
      for (let i = 0; i < 16; i++) {
        g.fillStyle = i % 2 ? '#FFF4E0' : '#E9DCC4';
        g.fillRect((i * tw) / 16, 0, tw / 16, th);
      }
    });
    lino.wrapS = THREE.RepeatWrapping;
    sc.add(mesh(G.rbox(w + 2.2, 0.5, DEPTH + 2.4, 0.12), new THREE.MeshStandardMaterial({ map: lino, roughness: 0.6 }), { y: -0.25, recv: true }));
    sc.add(mesh(G.rbox(w + 2.2, 0.14, DEPTH + 2.42, 0.05), M('#FF6B57', { rough: 0.5 }), { y: -0.04 }));
    // side walls
    for (const side of [-1, 1]) sc.add(mesh(G.rbox(1.0, hh + 0.6, DEPTH + 0.4, 0.08), M('#3A22A8', { rough: 0.5 }), { x: side * (w / 2 + 0.5), y: hh / 2, cast: true, recv: true }));
    // header beam with bulbs
    sc.add(mesh(G.rbox(w + 2.2, 0.5, DEPTH + 1.4, 0.14), M('#FF6B57', { rough: 0.45 }), { y: hh + 0.25, cast: true }));
    const bulbs = new THREE.InstancedMesh(G.sphere(10), M('#FFF4E0', { emissive: '#FFD98A', ei: 1.8 }), 13);
    const m4 = new THREE.Matrix4();
    for (let i = 0; i < 13; i++) {
      m4.compose(new THREE.Vector3(-w / 2 - 0.6 + (i / 12) * (w + 1.2), hh + 0.25, DEPTH / 2 + 0.72), new THREE.Quaternion(), new THREE.Vector3(0.1, 0.1, 0.1));
      bulbs.setMatrixAt(i, m4);
    }
    bulbs.instanceMatrix.needsUpdate = true;
    sc.add(bulbs);
    this.bulbs = bulbs;
    // shelves (match the server's static colliders)
    const wood = M('#4B22C9', { rough: 0.45 });
    const edge = M('#FFF4E0', { rough: 0.4 });
    for (const s of shelves) {
      const cx = X((s.x0 + s.x1) / 2);
      const cy = Y(s.y + shelfT / 2);
      const sw = (s.x1 - s.x0) * S;
      sc.add(mesh(G.rbox(sw, shelfT * S, DEPTH + 0.3, 0.04), wood, { x: cx, y: cy, cast: true, recv: true }));
      sc.add(mesh(G.rbox(sw, 0.06, 0.06, 0.02), edge, { x: cx, y: cy + 0.06, z: (DEPTH + 0.3) / 2 }));
      const lx = s.x0 === 0 ? s.x1 - 3 : s.x0 + 3;
      sc.add(mesh(G.rbox(6 * S, 10 * S, DEPTH + 0.3, 0.02), edge, { x: X(lx), y: Y(s.y - 5), cast: true }));
      // a bracket under the shelf
      const bx = s.x0 === 0 ? s.x0 + 24 : s.x1 - 24;
      sc.add(mesh(G.rbox(0.1, 0.55, 0.1, 0.03), edge, { x: X(bx), y: cy - 0.32, z: -DEPTH / 2 + 0.06, rz: s.x0 === 0 ? 0.5 : -0.5 }));
    }
    // the plinth: EXHIBIT A
    const pw = (plinth.x1 - plinth.x0) * S;
    const ph = (H - plinth.top) * S;
    sc.add(mesh(G.rbox(pw, ph, DEPTH + 0.5, 0.06), M('#FFF4E0', { rough: 0.45 }), { x: X((plinth.x0 + plinth.x1) / 2), y: ph / 2, cast: true, recv: true }));
    sc.add(mesh(G.rbox(pw + 0.12, 0.16, DEPTH + 0.62, 0.05), M('#FF6B57', { rough: 0.4 }), { x: X((plinth.x0 + plinth.x1) / 2), y: ph - 0.08, cast: true, recv: true }));
    const placard = new THREE.Mesh(G.plane(pw * 0.7, 0.5), new THREE.MeshBasicMaterial({ map: labelTex('EXHIBIT A', '#1B1147', '#FFC23D', 256, 80, 46), transparent: true, toneMapped: false }));
    placard.position.set(X((plinth.x0 + plinth.x1) / 2), ph * 0.48, (DEPTH + 0.5) / 2 + 0.01);
    sc.add(placard);
    // the live height bar + the best line on the chart
    this.nowBar = mesh(G.rbox(166 * S, 0.06, 0.05, 0.02), basic('#C5F23A'), { x: 0, y: Y(plinth.top), z: -DEPTH / 2 + 0.04 });
    this.bestBar = mesh(G.rbox(166 * S, 0.05, 0.05, 0.02), basic('#FFC23D'), { x: 0, y: Y(plinth.top), z: -DEPTH / 2 + 0.03 });
    this.bestBar.visible = false;
    const tag = (text, bg, fg, x) => {
      const m = new THREE.Mesh(G.plane(0.95, 0.3), new THREE.MeshBasicMaterial({ map: labelTex(text, bg, fg, 192, 60, 34), transparent: true, toneMapped: false }));
      m.position.set(x, 0.2, 0.02);
      return m;
    };
    this.bestBar.add(tag('BEST', '#FFC23D', '#1B1147', 166 * S / 2 - 1.3));
    this.goalBar = null;
    if (this.alibi?.key === 'tall') {
      // only the SURVIVOR sees their own line
      this.goalBar = mesh(G.rbox(166 * S, 0.04, 0.04, 0.01), basic('#FF8FB8'), { x: 0, y: Y(plinth.top - STACK.tallGoal), z: -DEPTH / 2 + 0.03 });
      this.goalBar.add(tag('YOUR ALIBI', '#FF8FB8', '#1B1147', -166 * S / 2 + 1.3));
      sc.add(this.goalBar);
    }
    sc.add(this.nowBar, this.bestBar);
    this.nowH = 0;

    // props
    for (const def of this.defs) {
      const inner = buildProp(def);
      inner.position.set(-def.com.x * S, def.com.y * S, 0);
      const grp = new THREE.Group();
      grp.add(inner);
      grp.visible = false;
      sc.add(grp);
      let ring = null;
      if (def.fragile && this.dealVase) {
        ring = mesh(G.torus(1.05, 0.045, Math.PI * 2, 48), M('#FFC23D', { emissive: '#FFB020', ei: 1.2 }), { sy: 1.15 });
        sc.add(ring);
      }
      const sz = propSize(def);
      this.items.set(def.i, { def, grp, inner, ring, sz, x: 0, y: 0, a: 0, tx: 0, ty: 0, ta: 0, holder: -1, tower: false, broken: false, init: false, sway: 0 });
    }

    // the suspects: the team stands at the front corners and reacts
    this.crew = new Map();
    const spots = this.team.length >= 3 ? [[30, 1.0], [80, 1.25], [370, 1.0]] : [[36, 1.0], [364, 1.0]];
    this.team.forEach((id, k) => {
      const p = this.app.player(id);
      if (!p) return;
      const ch = new Character(p.design || 'coral', { scale: 0.78 });
      const [px, pz] = spots[k % spots.length];
      ch.root.position.set(X(px), 0, pz);
      ch.root.rotation.y = px < STACK.W / 2 ? 0.45 : -0.45;
      ch.setState('idle');
      ch.root.traverse((o) => {
        if (o.isMesh) o.castShadow = true;
      });
      sc.add(ch.root);
      this.sc.labels.set(id, ch.head, p.name, { you: id === this.me, star: p.isStar && id !== this.me, small: true });
      this.crew.set(id, { ch, mood: 'idle', until: 0 });
    });
  }

  act(id, state, secs = 1.2, face = null) {
    const c = this.crew.get(id);
    if (!c) return;
    c.ch.setState(state);
    c.mood = state;
    c.until = performance.now() + secs * 1000;
    if (face) c.ch.express(face, secs);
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
    const box = { l: fr.l + 6, t: fr.t + 6 + 20, r: fr.r - 6, b: fr.b - 6 };
    if (box.r - box.l < 80 || box.b - box.t < 80) return;
    const w = STACK.W * S;
    const hh = (STACK.H - STACK.ceil) * S;
    const pts = [];
    for (const x of [-w / 2 - 0.5, w / 2 + 0.5]) for (const y of [-0.3, hh + 0.55]) pts.push(new THREE.Vector3(x, y, 0.4));
    // the near edge of the floor and the crew standing on it project lower than the back wall
    for (const x of [-w / 2, w / 2]) pts.push(new THREE.Vector3(x, -0.5, (DEPTH + 2.4) / 2), new THREE.Vector3(x * 0.8, 1.0, 1.2));
    const elev = THREE.MathUtils.degToRad(5);
    const dir = new THREE.Vector3(0, Math.sin(elev), Math.cos(elev));
    const target = new THREE.Vector3(0, hh / 2, 0);
    let off = { x: (box.l + box.r) / 2 - W / 2, y: (box.t + box.b) / 2 - H / 2 };
    const v = new THREE.Vector3();
    const project = (Dd) => {
      cam.position.copy(target).addScaledVector(dir, Dd);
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
    let Dd = 30;
    for (let pass = 0; pass < 3; pass++) {
      let lo = 5;
      let hi = 120;
      for (let i = 0; i < 22; i++) {
        const mid = (lo + hi) / 2;
        const q = project(mid);
        if (q.r - q.l > box.r - box.l || q.b - q.t > box.b - box.t) lo = mid;
        else hi = mid;
      }
      Dd = hi;
      const q = project(Dd);
      off = { x: off.x + ((box.l + box.r) / 2 - (q.l + q.r) / 2), y: off.y + ((box.t + box.b) / 2 - (q.t + q.b) / 2) };
    }
    project(Dd);
    this.sc.labels.setClip({ top: fr.t + 2, right: W - fr.r, bottom: H - fr.b });
    // moment banners centre on the scene, not the window
    this.hud?.hud.style.setProperty('--cx', `${Math.round((box.l + box.r) / 2)}px`);
    this.hud?.hud.style.setProperty('--top', `${Math.round(box.t)}px`);
  }

  toWorld(cx, cy) {
    const W = window.innerWidth;
    const H = window.innerHeight;
    const ndc = new THREE.Vector2((cx / W) * 2 - 1, -(cy / H) * 2 + 1);
    this.ray.setFromCamera(ndc, this.sc.camera);
    const p = new THREE.Vector3();
    if (!this.ray.ray.intersectPlane(this.plane, p)) return null;
    return { x: p.x / S + STACK.W / 2, y: STACK.H - p.y / S };
  }

  /** The coach's prop: a free one on a shelf (sticky; teammates get different ones), dragged toward the plinth. */
  coachProp() {
    if (!this.playing()) return null;
    const P = STACK.plinth;
    const mid = (P.x0 + P.x1) / 2;
    const ok = (v) => v && v.init && !v.broken && !v.tower && v.holder < 0 && (v.x < P.x0 - 8 || v.x > P.x1 + 8);
    let v = this.items.get(this.coachItem);
    if (!ok(v)) {
      const d = (c) => Math.abs(c.x - mid) + Math.abs(c.y - P.top);
      const c = [...this.items.values()].filter(ok).sort((a, b) => d(a) - d(b));
      v = c[Math.max(0, this.team.indexOf(this.me)) % Math.max(1, c.length)] || null;
      this.coachItem = v ? v.def.i : null;
    }
    if (!v) return null;
    const a = this.worldToScreen(v.x, v.y);
    const b = this.worldToScreen(mid, P.top - 40);
    const L = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const k = Math.min(1, 110 / L);
    if (this.coach) Object.assign(this.coach.o, { dx: (b.x - a.x) * k, dy: (b.y - a.y) * k });
    return { x: a.x, y: a.y, r: 40 };
  }

  worldToScreen(x, y, z = 0.5) {
    const v = new THREE.Vector3(X(x), Y(y), z).project(this.sc.camera);
    return { x: (v.x * 0.5 + 0.5) * window.innerWidth, y: (-v.y * 0.5 + 0.5) * window.innerHeight };
  }

  // ───── network ─────
  onSnap(s) {
    if (s.g !== 'stack') return;
    const prevStep = this.snap?.step;
    this.snap = s;
    const t = s.team;
    if (!t) return;
    for (const row of t.it) {
      const [i, x, y, a, holder, flags, ax, ay] = row;
      const v = this.items.get(i);
      if (!v) continue;
      if (flags & 2) {
        if (!v.broken) this.breakVisual(v, x || v.x, y || v.y);
        continue;
      }
      v.sway = Math.min(3, Math.hypot(x - v.tx, y - v.ty) + Math.abs(wrapAngle(a - v.ta)) * 20);
      v.tx = x;
      v.ty = y;
      v.ta = a;
      v.holder = holder;
      v.hand = holder >= 0 ? { x: ax, y: ay } : null;
      if (!v.init) {
        v.x = x;
        v.y = y;
        v.a = a;
        v.init = true;
        v.grp.visible = true;
      }
      v.tower = Boolean(flags & 1);
    }
    if (this.my.holding != null) {
      const v = this.items.get(this.my.holding);
      const myIdx = this.team.indexOf(this.me);
      if (!v || v.broken || (v.holder !== myIdx && performance.now() - this.my.grabAt > 400)) this.releaseLocal();
    }
    if (s.step !== 'build' && prevStep === 'build') this.dropMine();
    this.updateHud();
  }

  onEvent(m) {
    if (m.team && this.snap?.team && m.team !== this.snap.team.key) return;
    const v = m.item != null ? this.items.get(m.item) : null;
    switch (m.e) {
      case 'st_grab':
        if (m.by === this.me) {
          sfx.pop?.();
          haptic(10);
        }
        if (v?.def.fragile && m.by !== this.me) for (const id of this.team) if (id !== m.by) this.act(id, 'idle', 1.4, 'surprised');
        break;
      case 'st_taken':
        this.releaseLocal();
        this.toast(`${this.app.name(m.by).toUpperCase()} HAS IT`, 'One pair of hands per prop', 'info');
        sfx.buzz();
        break;
      case 'st_break': {
        if (v && !v.broken) this.breakVisual(v, m.x, m.y);
        const who = m.by ? (m.by === this.me ? 'YOU' : this.app.name(m.by).toUpperCase()) : null;
        this.toast('THE VASE!', who ? `${who} touched it last.` : 'Nobody touched it. Gravity did.', 'bad');
        sfx.crash();
        crowd.ooh();
        crowd.laugh({ at: 0.5 });
        for (const id of this.team) this.act(id, id === m.by ? 'guilty' : 'surprised', 2.2, id === m.by ? 'guilty' : 'surprised');
        break;
      }
      case 'st_collapse':
        this.toast('TIMBER!', `${fmtMetres(m.from)} → ${fmtMetres(m.to)}`, 'bad');
        sfx.crash();
        sfx.slideDown();
        crowd.aww({ gap: 3 });
        haptic([30, 30, 30]);
        for (const id of this.team) this.act(id, 'surprised', 1.4, 'surprised');
        break;
      case 'st_best':
        this.toast(`NEW HEIGHT ${fmtMetres(m.h)}`, '', 'good');
        sfx.good?.(4);
        sfx.slideUp();
        crowd.cheer({ gap: 4, gain: 0.6 });
        for (const id of this.team) this.act(id, 'cheer', 1.2, 'joy');
        break;
      case 'st_settle':
        this.dropMine();
        this.settleAt = performance.now();
        sfx.whoosh();
        haptic([20, 40, 20]);
        for (const id of this.team) this.act(id, 'think', 2.4, 'focused');
        break;
      default:
    }
  }

  breakVisual(v, x, y) {
    v.broken = true;
    v.tower = false;
    v.grp.visible = false;
    if (v.ring) v.ring.visible = false;
    shatter();
    haptic([40, 30, 60]);
    this.sparks.burst(X(x), Y(y), 0.3, ['#FFF6E6', '#2E3FE0', '#FFC23D'], 30, 5, 3);
    const mat = new THREE.MeshPhysicalMaterial({ map: porcelainTexture(), roughness: 0.2, clearcoat: 1, side: THREE.DoubleSide });
    for (let k = 0; k < 11; k++) {
      const geo = new THREE.BufferGeometry();
      const r = 0.12 + Math.random() * 0.16;
      geo.setAttribute('position', new THREE.Float32BufferAttribute([0, r, 0, -r * 0.8, -r * 0.6, 0.02, r * 0.9, -r * 0.4, -0.02], 3));
      geo.computeVertexNormals();
      geo.setAttribute('uv', new THREE.Float32BufferAttribute([0.5, 0.6, 0.2, 0.3, 0.8, 0.4], 2));
      const m = new THREE.Mesh(geo, mat);
      m.position.set(X(x), Y(y), 0.3);
      m.castShadow = true;
      const ang = Math.random() * Math.PI;
      const sp = 2.5 + Math.random() * 3.5;
      this.scene.add(m);
      this.shards.push({ m, vx: Math.cos(ang) * sp * (Math.random() < 0.5 ? -1 : 1), vy: 2 + Math.random() * 4, vz: (Math.random() - 0.3) * 2, spin: (Math.random() - 0.5) * 14, life: 2.4 });
    }
  }

  // ───── input ─────
  playing() {
    return this.app.s?.phase?.name === 'play' && (this.snap?.step ?? 'build') === 'build';
  }

  bindWorld(surface) {
    surface.addEventListener('pointerdown', (e) => {
      if (e.target.closest('button, .sk-panel, .sk-dock, .sk-alibi, [data-topbar]')) return;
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
      send({ t: 'in', k: 'grab', id: hit.def.i, x: p.x, y: p.y });
      this.renderDock();
      // step two: where it goes
      this.coach?.set({
        target: () => {
          const P = STACK.plinth;
          let top = P.top;
          for (const v of this.items.values()) if (v.tower && v.holder < 0 && !v.broken) top = Math.min(top, v.y - 24);
          const s = this.worldToScreen((P.x0 + P.x1) / 2, top - 26);
          return { x: s.x, y: s.y, r: 46 };
        },
        text: 'LET GO ON TOP',
        move: 'none',
        dim: false,
      });
    });
    surface.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.my.pid) return;
      const p = this.toWorld(e.clientX, e.clientY);
      if (!p) return;
      this.my.px = Math.max(6, Math.min(STACK.W - 6, p.x));
      this.my.py = Math.max(STACK.ceil + 6, Math.min(STACK.H - 6, p.y));
      this.sendDrag();
    });
    const end = (e) => {
      if (e.pointerId !== this.my.pid) return;
      this.dropMine();
      this.coach?.done();
    };
    surface.addEventListener('pointerup', end);
    surface.addEventListener('pointercancel', end);
    surface.addEventListener('lostpointercapture', end);
    surface.addEventListener('wheel', (e) => {
      if (this.my.holding == null) return;
      e.preventDefault();
      this.setSpin(e.deltaY > 0 ? 1 : -1);
      clearTimeout(this.wheelT);
      this.wheelT = setTimeout(() => this.setSpin(0), 140);
    }, { passive: false });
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

  setSpin(dir) {
    if (this.my.spin === dir) return;
    this.my.spin = dir;
    if (this.my.holding == null && dir) return;
    send({ t: 'in', k: 'rot', c: dir });
    this.hud?.dock?.querySelectorAll('.sk-rot').forEach((b) => b.classList.toggle('on', Number(b.dataset.dir) === dir && dir !== 0));
  }

  releaseLocal() {
    clearTimeout(this.my.timer);
    this.my.timer = 0;
    this.my.holding = null;
    this.my.pid = null;
    this.my.spin = 0;
    this.renderDock();
  }

  dropMine() {
    if (this.my.holding != null) {
      clearTimeout(this.my.timer);
      send({ t: 'in', k: 'drag', x: this.my.px, y: this.my.py });
      send({ t: 'in', k: 'drop' });
    }
    this.releaseLocal();
  }

  /** Topmost prop under a world point, with a forgiving touch radius. */
  pick(x, y) {
    let best = null;
    let bestD = Infinity;
    const pad = this.app.device === 'pc' ? 8 : 18;
    for (const v of this.items.values()) {
      if (v.broken || !v.init) continue;
      // distance to the prop's actual collider parts, in its own frame
      const c = Math.cos(-v.a);
      const s = Math.sin(-v.a);
      const dx = x - v.x;
      const dy = y - v.y;
      const lx = dx * c - dy * s + v.def.com.x;
      const ly = dx * s + dy * c + v.def.com.y;
      let dist = Infinity;
      for (const p of v.def.parts) {
        if (p.t === 'circle') dist = Math.min(dist, Math.max(0, Math.hypot(lx - p.x, ly - p.y) - p.r));
        else dist = Math.min(dist, Math.hypot(Math.max(0, Math.abs(lx - p.x) - p.w / 2), Math.max(0, Math.abs(ly - p.y) - p.h / 2)));
      }
      if (dist > pad) continue;
      const area = v.sz.w * v.sz.h;
      if (dist < bestD - 0.01 || (dist === 0 && bestD === 0 && area < best.sz.w * best.sz.h)) {
        bestD = dist;
        best = v;
      }
    }
    return best;
  }

  onKey(e) {
    if (['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)) return;
    if (!this.playing()) return;
    if (e.key === 'q' || e.key === 'Q') {
      e.preventDefault();
      this.setSpin(-1);
    } else if (e.key === 'e' || e.key === 'E') {
      e.preventDefault();
      this.setSpin(1);
    }
  }

  onKeyUp(e) {
    if (['q', 'Q', 'e', 'E'].includes(e.key)) this.setSpin(0);
  }

  // ───── HUD ─────
  mountHud(root) {
    const pc = this.app.device === 'pc';
    const time = h('span', { class: 'chip sk-time display' });
    const height = h('span', { class: 'chip sk-height display' });
    const place = h('span', { class: 'chip sk-place' });
    const alibi = h('div', { class: 'sk-alibi', 'data-topbar': pc ? null : '' });
    const toast = h('div', { class: 'sk-toast' }, h('p', { class: 'skt-big display' }), h('p', { class: 'skt-sub' }));
    const count = h('div', { class: 'sk-count display' });
    const settle = h('div', { class: 'sk-settle' }, h('p', { class: 'sks-big display', text: 'HANDS OFF!' }), h('p', { class: 'sks-sub' }));
    const dock = h('div', { class: 'sk-dock', 'data-occlude': '' });
    const panel = h('div', { class: 'sk-panel', 'data-occlude': '' });
    const hud = h('div', { class: 'sk-hud' + (pc ? ' pc' : '') }, h('div', { class: 'sk-top', 'data-topbar': '' }, time, height, place), pc ? null : alibi, toast, count, settle, pc ? panel : dock);
    root.appendChild(hud);
    root.style.touchAction = 'none';
    this.bindWorld(root);
    this.hud = { hud, time, height, place, alibi, toast, count, settle, dock, panel };
    // first seconds: a hand on one prop, dragging it to the tower
    this.coach = new Coach(this.app, root, { target: () => this.coachProp(), text: (this.app.device === 'pc' ? "DRAG THIS ONTO THE TOWER" : "DRAG THIS ONTO THE TOWER"), move: 'drag' });
    if (pc) panel.appendChild(alibi);
    this.renderPanel();
    this.renderDock();
    this.updateHud();
    requestAnimationFrame(() => this.fitCamera());
    setTimeout(() => this.fitCamera(), 350);
    setTimeout(() => this.fitCamera(), 700);
  }

  unmountHud() {
    this.dropMine();
    this.hud = null;
  }

  onDevice() {
    this.renderPanel();
    this.renderDock();
  }

  renderAlibi() {
    const e = this.hud;
    if (!e || !this.alibi) return;
    const ok = this.snap?.team?.mine?.ok;
    const deal = this.app.s?.myDeal;
    const key = `${this.alibi.key}|${ok}|${deal?.reward || 0}`;
    if (e.alibi.dataset.k === key) return;
    const hadDeal = e.alibi.dataset.k?.split('|')[2];
    e.alibi.dataset.k = key;
    const kids = [
      h('span', { class: 'ska-row' }, h('span', { class: 'ska-eye', text: `Your secret alibi · +${STACK.objectiveBonus}` }), h('span', { class: 'ska-state' + (ok ? ' ok' : ''), text: ok ? '✓ HOLDS' : '✗ NOT YET' })),
      h('span', { class: 'ska-short display', text: this.alibi.short }),
      h('span', { class: 'ska-text', text: this.alibi.text }),
    ];
    // a secret deal is stapled to the same card (replaceChildren would print a null)
    if (deal) kids.push(h('span', { class: 'ska-deal' }, h('b', { text: 'SECRET DEAL' }), this.dealVase ? ` Fling the vase (gold ring) hard enough to break it · +${deal.reward}` : ` ${deal.text} · +${deal.reward}`));
    e.alibi.replaceChildren(...kids);
    if (String(deal?.reward || 0) !== hadDeal) requestAnimationFrame(() => this.fitCamera());
    e.alibi.classList.toggle('ok', Boolean(ok));
    if (ok && this.lastAlibiOk === false) {
      sfx.ding();
      haptic(12);
    }
    this.lastAlibiOk = Boolean(ok);
  }

  renderPanel() {
    const e = this.hud;
    if (!e || this.app.device !== 'pc') return;
    if (!e.panel.querySelector('.sk-keys')) {
      e.panel.append(
        h('div', { class: 'sk-keys' }, h('p', { class: 'eyebrow', text: 'Controls' }), h('p', {}, h('b', { text: 'Drag' }), ' to carry, fling to shove'), h('p', {}, h('b', { text: 'Q / E' }), ' or the wheel turns what you hold')),
        h('div', { class: 'sk-board' }),
      );
    }
    this.renderAlibi();
  }

  renderDock() {
    const e = this.hud;
    if (!e || this.app.device === 'pc') return;
    const holding = this.my.holding != null;
    if (e.dock.dataset.holding === String(holding) && e.dock.children.length) return;
    e.dock.dataset.holding = String(holding);
    const rot = (dir, label) => {
      const b = h('button', { class: 'sk-rot display', type: 'button', 'data-dir': String(dir), disabled: holding ? null : '', 'aria-label': dir < 0 ? 'Turn left' : 'Turn right', text: label });
      const on = (v) => (ev) => {
        ev.preventDefault();
        if (v) b.setPointerCapture?.(ev.pointerId);
        this.setSpin(v ? dir : 0);
      };
      b.addEventListener('pointerdown', on(true));
      b.addEventListener('pointerup', on(false));
      b.addEventListener('pointercancel', on(false));
      b.addEventListener('lostpointercapture', on(false));
      b.addEventListener('contextmenu', (ev) => ev.preventDefault());
      return b;
    };
    e.dock.replaceChildren(rot(-1, '↺'), h('p', { class: 'sk-hint', text: holding ? 'Other thumb: hold ↺ ↻ to turn it' : 'Drag stuff onto the tower (EXHIBIT A)' }), rot(1, '↻'));
  }

  toast(big, sub, kind) {
    const t = this.hud?.toast;
    if (!t) return;
    setText(t.querySelector('.skt-big'), big);
    setText(t.querySelector('.skt-sub'), sub || '');
    t.className = `sk-toast on ${kind || ''}`;
    clearTimeout(this.toastT);
    this.toastT = setTimeout(() => {
      if (this.hud?.toast === t) t.className = `sk-toast ${kind || ''}`;
    }, 1600);
  }

  updateHud() {
    const e = this.hud;
    if (!e) return;
    const s = this.app.s;
    const t = this.snap?.team;
    setText(e.height, t ? fmtMetres(t.h) : '0.00 m');
    e.height.classList.toggle('lime', Boolean(t && t.h > 0));
    this.renderAlibi();
    const board = this.snap?.board;
    if (board && this.teams.length) {
      const rows = board.map(([key, hgt, n, best], i) => ({ key, hgt, n, best, ids: this.teams[i] || [] })).sort((a, b) => b.hgt - a.hgt);
      const myRank = rows.findIndex((r) => r.ids.includes(this.me)) + 1;
      // everyone still level (the start): no rank yet
      const level = rows.every((r) => r.hgt === rows[0].hgt);
      setText(e.place, rows.length > 1 ? (level ? '' : `${ordinal(myRank)} of ${rows.length}`) : 'Solo');
      const bd = e.panel.querySelector('.sk-board');
      if (bd) bd.replaceChildren(h('p', { class: 'eyebrow', text: 'Towers' }), ...rows.map((r) => h('p', { class: 'skb-row' + (r.ids.includes(this.me) ? ' me' : '') }, h('span', { text: r.ids.map((id) => this.app.name(id)).join(' & ') }), h('b', { text: fmtMetres(r.hgt) }))));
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
    const t = this.snap?.team;
    const now = performance.now();
    let sway = 0;
    for (const v of this.items.values()) {
      if (!v.init || v.broken) continue;
      const k = Math.min(1, dt * 18);
      v.x += (v.tx - v.x) * k;
      v.y += (v.ty - v.y) * k;
      v.a += wrapAngle(v.ta - v.a) * k;
      v.grp.position.set(X(v.x), Y(v.y), 0);
      v.grp.rotation.z = -v.a;
      const held = v.holder >= 0;
      v.grp.position.z = held ? 0.22 : 0;
      const sc = held ? 1.04 : 1;
      v.grp.scale.setScalar(sc);
      if (v.tower && !held) sway = Math.max(sway, v.sway);
      if (v.ring) {
        v.ring.position.set(X(v.x), Y(v.y), 0.45);
        v.ring.rotation.z = now / 900;
      }
    }
    // the chart's live bar and best line
    if (t) {
      this.nowH += (t.h - this.nowH) * Math.min(1, dt * 10);
      this.nowBar.position.y = Y(STACK.plinth.top - this.nowH);
      this.nowBar.visible = t.h > 0;
      this.bestBar.visible = t.best > 0;
      this.bestBar.position.y = Y(STACK.plinth.top - t.best);
    }
    // shards
    for (let i = this.shards.length - 1; i >= 0; i--) {
      const s = this.shards[i];
      s.life -= dt;
      s.vy -= 14 * dt;
      s.m.position.x += s.vx * dt;
      s.m.position.y = Math.max(0.03, s.m.position.y + s.vy * dt);
      if (s.m.position.y <= 0.03) {
        s.vx *= 0.8;
        s.vy = Math.abs(s.vy) * 0.25;
        s.spin *= 0.6;
      }
      s.m.position.z += s.vz * dt;
      s.m.rotation.z += s.spin * dt;
      s.m.rotation.x += s.spin * 0.6 * dt;
      if (s.life <= 0) {
        this.scene.remove(s.m);
        s.m.geometry.dispose();
        this.shards.splice(i, 1);
      } else if (s.life < 0.4) s.m.scale.setScalar(s.life / 0.4);
    }
    this.sparks.update(dt);
    this.drawHands();
    // the crew: nervous when the tower sways, otherwise watching it
    for (const [id, c] of this.crew) {
      if (now > c.until) {
        const mine = this.items.get(this.my.holding);
        const holding = [...this.items.values()].some((v) => v.holder >= 0 && this.team[v.holder] === id);
        const want = this.snap?.step === 'settle' ? 'think' : sway > 0.9 ? 'surprised' : holding ? 'think' : 'idle';
        if (c.mood !== want) {
          c.ch.setState(want);
          c.mood = want;
        }
        void mine;
      }
      c.ch.update(dt);
    }
    this.sc.labels.update(this.sc.camera);
    this.frameHud();
  }

  drawHands() {
    const live = new Set();
    for (const v of this.items.values()) {
      if (v.broken || v.holder < 0) continue;
      const id = this.team[v.holder];
      if (!id) continue;
      live.add(id);
      let hand = this.hands.get(id);
      if (!hand) {
        const p = this.app.player(id);
        const color = designById(p?.design || 'coral')?.outfit || '#FF6B57';
        const gl = glove(color);
        const band = mesh(G.cyl(0.05, 0.05, 1, 10), basic(color, { opacity: 0.8 }));
        this.scene.add(gl, band);
        hand = { gl, band, x: v.x, y: v.y };
        this.hands.set(id, hand);
        if (id !== this.me) this.sc.labels.set(`hand:${id}`, gl, p?.name || 'Someone', { small: true, hidden: true });
      }
      if (id !== this.me && !hand.tagged) {
        this.sc.labels.set(`hand:${id}`, hand.gl, this.app.name(id), { small: true });
        hand.tagged = true;
      }
      const target = id === this.me && this.my.holding === v.def.i ? { x: this.my.px, y: this.my.py } : v.hand || { x: v.x, y: v.y };
      const k = id === this.me ? 1 : 0.35;
      hand.x += (target.x - hand.x) * k;
      hand.y += (target.y - hand.y) * k;
      hand.gl.visible = true;
      hand.gl.position.set(X(hand.x), Y(hand.y), 0.72);
      const a = new THREE.Vector3(X(hand.x), Y(hand.y), 0.58);
      const b = new THREE.Vector3(X(v.x), Y(v.y), 0.42);
      const len = a.distanceTo(b);
      hand.band.visible = len > 0.15;
      hand.band.position.copy(a).add(b).multiplyScalar(0.5);
      hand.band.scale.set(1, len, 1);
      hand.band.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
    }
    for (const [id, hand] of this.hands) if (!live.has(id)) {
      hand.gl.visible = false;
      hand.band.visible = false;
      if (hand.tagged) {
        this.sc.labels.set(`hand:${id}`, hand.gl, this.app.name(id), { small: true, hidden: true });
        hand.tagged = false;
      }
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
    const build = this.buildSecs || 50;
    const left = phase === 'play' ? Math.max(0, build - gt / 1000) : build;
    setText(e.time, clock(left));
    e.time.classList.toggle('urgent', phase === 'play' && left <= 10);
    const settling = phase === 'play' && this.snap?.step && this.snap.step !== 'build';
    e.settle.classList.toggle('on', Boolean(settling));
    if (settling) {
      const rem = Math.max(0, (this.duration || build + 2) - gt / 1000);
      setText(e.settle.querySelector('.sks-sub'), `The alibi must hold… ${rem.toFixed(1)}`);
    }
  }

  // ───── test-harness bot: carries props out, over and onto the tower ─────
  bot(now, skill = 0.8) {
    const t = this.snap?.team;
    if (!t || !this.playing()) return;
    const b = this.botState || (this.botState = { path: null, k: 0, at: 0, item: null, seg: 1 });
    if (now - b.at < 45) return;
    b.at = now;
    const myIdx = Math.max(0, this.team.indexOf(this.me));
    const avoid = new Set(this.alibi?.key === 'duck_off' ? ['duck'] : this.alibi?.key === 'no_cactus' ? ['cactus'] : []);
    if (b.item == null) {
      if (this.my.holding != null) return;
      // a paid vase-breaker lifts it high over the plinth and lets go
      if (this.dealVase && !b.vaseDone && this.gtMs() > 12000) {
        const vase = [...this.items.values()].find((v) => v.def.fragile && v.init && !v.broken && v.holder < 0);
        if (vase) {
          b.vaseDone = true;
          b.item = vase.def.i;
          b.path = [{ x: vase.x, y: vase.y }, { x: vase.x, y: vase.y - 18 }, { x: STACK.W / 2, y: Math.min(vase.y - 18, STACK.ceil + 60) }, { x: STACK.W / 2, y: STACK.ceil + 30 }, { x: STACK.W / 2, y: STACK.ceil + 230, fling: true }];
          b.k = 0;
          b.seg = 1;
          b.flip = false;
          this.my.holding = vase.def.i;
          this.my.grabAt = performance.now();
          this.my.px = vase.x;
          this.my.py = vase.y;
          send({ t: 'in', k: 'grab', id: vase.def.i, x: vase.x, y: vase.y });
          return;
        }
      }
      if (this.dealVase) avoid.add('vase');
      // take turns at the tower, like people do
      if ([...this.items.values()].some((v) => v.holder >= 0 && v.holder !== myIdx)) return;
      const order = ['pizza', 'chair', 'cactus', 'cone', 'lamp', 'pin', 'duck', 'vase'];
      const cands = [...this.items.values()].filter((v) => v.init && !v.broken && !v.tower && v.holder < 0 && !avoid.has(v.def.kind) && Math.abs(v.x - STACK.W / 2) > 70);
      cands.sort((p, q) => order.indexOf(p.def.kind) - order.indexOf(q.def.kind));
      const v = cands[myIdx % Math.max(1, cands.length)] || cands[0];
      if (!v) return;
      const topY = STACK.plinth.top - (t.h || 0);
      const foot = v.def.com ? propSize(v.def).y1 - v.def.com.y : v.sz.h / 2;
      const tx = STACK.W / 2 + (Math.random() - 0.5) * 16 * (1.2 - skill);
      const ty = topY - foot - 8;
      const hy = Math.min(v.y - 18, ty - 50);
      b.item = v.def.i;
      b.path = [{ x: v.x, y: v.y }, { x: v.x, y: v.y - 18 }, { x: tx, y: v.y - 18 }, { x: tx, y: hy }, { x: tx, y: ty }];
      b.k = 0;
      b.seg = 1;
      b.flip = this.alibi?.key === 'cone_flip' && v.def.kind === 'cone';
      this.my.holding = v.def.i;
      this.my.grabAt = performance.now();
      this.my.px = v.x;
      this.my.py = v.y;
      send({ t: 'in', k: 'grab', id: v.def.i, x: v.x, y: v.y });
      return;
    }
    const v = this.items.get(b.item);
    if (!v || v.broken || this.my.holding == null) {
      b.item = null;
      return;
    }
    // a cone-flipper turns the cone over on the way up
    if (b.flip && b.seg === 4) {
      const err = Math.abs(wrapAngle(v.a - Math.PI));
      if (err > 0.25) {
        this.setSpin(1);
        return;
      }
      this.setSpin(0);
      b.flip = false;
    }
    const a = b.path[b.seg - 1];
    const c = b.path[b.seg];
    b.k += c.fling ? 0.34 : 0.06 + skill * 0.05;
    const f = Math.min(1, b.k);
    this.my.px = a.x + (c.x - a.x) * f;
    this.my.py = a.y + (c.y - a.y) * f;
    send({ t: 'in', k: 'drag', x: this.my.px, y: this.my.py });
    if (f >= 1) {
      b.k = 0;
      b.seg++;
      if (c.fling) {
        // let go mid-stroke: the server keeps the throw
        this.dropMine();
        b.item = null;
        b.at = now + 900;
        return;
      }
      if (b.seg >= b.path.length) {
        b.at = now + 350; // let it settle in the hand
        b.seg = b.path.length;
        setTimeout(() => {
          if (this.my.holding === v.def.i) this.dropMine();
          b.item = null;
          b.at = performance.now() + 900;
        }, 350);
        b.path = [c, c];
        b.seg = 1;
        b.k = -100;
      }
    }
  }

  dispose() {
    this.dropMine();
    window.removeEventListener('keydown', this.onKey);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    window.removeEventListener('resize', this.onResize);
    clearTimeout(this.toastT);
    clearTimeout(this.wheelT);
    this.sc.labels.clear();
    this.sc.labels.root.remove();
    this.scene.traverse((o) => {
      if (o.isInstancedMesh) o.dispose();
    });
  }
}

/** Results: everybody's secret alibi, revealed. */
export function alibiSummary(app, r) {
  const list = r.highlights?.alibis || [];
  if (!list.length) return null;
  return h(
    'div',
    { class: 'sk-reveal' },
    h('p', { class: 'eyebrow', text: 'Secret alibis' }),
    ...list.map((a) => {
      const P0 = app.player(a.id);
      const img = h('img', { class: 'face', alt: '', width: '30', height: '30', style: { width: '30px', height: '30px' } });
      if (P0) setPortrait(img, P0.design, a.ok ? 'happy' : 'neutral');
      return h('div', { class: 'skr-row' + (a.ok ? ' ok' : '') }, img, h('span', { class: 'skr-name', text: app.name(a.id) }), h('span', { class: 'skr-short', text: a.short }), h('span', { class: 'skr-state', text: a.ok ? `+${STACK.objectiveBonus}` : '✗' }));
    }),
  );
}

// ───── how-to practice: a tiny plinth, three props, the same grab and turn ─────
export function stackPractice(app) {
  const { Engine, Bodies, Composite, Body, Constraint } = Matter;
  const Wd = 240;
  const Hd = 180;
  const canvas = h('canvas', { class: 'skp-canvas', width: Wd * 2, height: Hd * 2 });
  const prompt = h('p', { class: 'sp-prompt' });
  const mkRot = (dir, label) => h('button', { class: 'sk-rot small display', type: 'button', 'data-dir': String(dir), text: label });
  const rl = mkRot(-1, '↺');
  const rr2 = mkRot(1, '↻');
  const line = h('p', { class: 'pp-line' });
  const el = h('div', { class: 'practice sk-practice' }, h('p', { class: 'eyebrow', text: 'Try it: stack and turn' }), prompt, h('div', { class: 'skp-row' }, rl, canvas, rr2), line);
  const engine = Engine.create({ positionIterations: 10, velocityIterations: 8 });
  engine.gravity.scale = 0.001;
  const st = { isStatic: true, friction: 0.8 };
  const plinth = { x0: 90, x1: 150, top: 150 };
  Composite.add(engine.world, [
    Bodies.rectangle(Wd / 2, Hd + 10, Wd + 40, 20, st),
    Bodies.rectangle(-10, Hd / 2, 20, Hd + 40, st),
    Bodies.rectangle(Wd + 10, Hd / 2, 20, Hd + 40, st),
    Bodies.rectangle(Wd / 2, -10, Wd + 40, 20, st),
    Bodies.rectangle((plinth.x0 + plinth.x1) / 2, (plinth.top + Hd) / 2, plinth.x1 - plinth.x0, Hd - plinth.top, { ...st, label: 'plinth' }),
  ]);
  const opts = { friction: 0.8, frictionStatic: 1, frictionAir: 0.02, restitution: 0.02 };
  const pizza = Bodies.rectangle(40, 172, 52, 7, { ...opts, chamfer: { radius: 2 } });
  const cone = Bodies.trapezoid(200, 162, 24, 30, 0.55, opts);
  const duck = Bodies.circle(210, 120, 11, opts);
  Composite.add(engine.world, [pizza, cone, duck]);
  const bodies = [
    { b: pizza, fill: '#E8B46A', label: 'PIZZA' },
    { b: cone, fill: '#FF7A1A', label: '' },
    { b: duck, fill: '#FFD23D', label: '' },
  ];
  let grab = null;
  let aim = 0;
  let spin = 0;
  let stacked = false;
  let turned = false;
  let since = null;
  const toLocal = (e) => {
    const r = canvas.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * Wd, y: ((e.clientY - r.top) / r.height) * Hd };
  };
  canvas.addEventListener('pointerdown', (e) => {
    const p = toLocal(e);
    const hit = Matter.Query.point(bodies.map((x) => x.b), p)[0] || bodies.map((x) => x.b).find((b) => Math.hypot(b.position.x - p.x, b.position.y - p.y) < 24);
    if (!hit) return;
    e.preventDefault();
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {}
    grab = Constraint.create({ pointA: p, bodyB: hit, pointB: { x: 0, y: 0 }, stiffness: 0.16, damping: 0.1, length: 0 });
    aim = hit.angle;
    Composite.add(engine.world, grab);
    sfx.pop?.();
  });
  canvas.addEventListener('pointermove', (e) => {
    if (grab) grab.pointA = toLocal(e);
  });
  const letGo = () => {
    if (!grab) return;
    Composite.remove(engine.world, grab);
    grab = null;
  };
  for (const k of ['pointerup', 'pointercancel', 'lostpointercapture']) canvas.addEventListener(k, letGo);
  for (const [b, dir] of [[rl, -1], [rr2, 1]]) {
    b.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      b.setPointerCapture?.(e.pointerId);
      spin = dir;
      b.classList.add('on');
    });
    for (const k of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(k, () => {
      spin = 0;
      b.classList.remove('on');
    });
  }
  const keys = (e) => {
    if (['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)) return;
    if (e.key === 'q' || e.key === 'Q') spin = e.type === 'keydown' ? -1 : 0;
    else if (e.key === 'e' || e.key === 'E') spin = e.type === 'keydown' ? 1 : 0;
  };
  window.addEventListener('keydown', keys);
  window.addEventListener('keyup', keys);
  const ctx = canvas.getContext('2d');
  const paint = () => {
    const pc = app.device === 'pc';
    if (!stacked) prompt.textContent = pc ? 'Drag two things onto EXHIBIT A, one on top of the other.' : 'Hold a prop and drag it onto EXHIBIT A. Then another on top.';
    else if (!turned) prompt.textContent = pc ? 'Now hold something and press Q or E to turn it.' : 'Now hold something and press ↺ or ↻ with your other thumb.';
    else prompt.textContent = 'That is the game. Tallest tower wins. Your secret alibi pays you extra.';
  };
  paint();
  const off = onFrame((dt) => {
    if (grab) {
      const b = grab.bodyB;
      if (spin) {
        aim += spin * 0.06;
        if (Math.abs(wrapAngle(b.angle - grab.startAngle)) > 1.2 && !turned) {
          turned = true;
          sfx.ding();
          paint();
        }
      } else if (grab.startAngle == null) grab.startAngle = b.angle;
      grab.startAngle ??= b.angle;
      const err = wrapAngle(aim - b.angle);
      Body.setAngularVelocity(b, b.angularVelocity * 0.3 + Math.max(-0.1, Math.min(0.1, err * 0.22)) * 0.7);
    }
    Engine.update(engine, Math.min(33, dt * 1000));
    // stacked: two props resting above the plinth top, nearly still
    const onTop = bodies.filter(({ b }) => b.position.x > plinth.x0 - 6 && b.position.x < plinth.x1 + 6 && b.bounds.max.y <= plinth.top + 2 && b.speed < 0.6 && (!grab || grab.bodyB !== b));
    if (!stacked && onTop.length >= 2) {
      since ??= performance.now();
      if (performance.now() - since > 600) {
        stacked = true;
        sfx.ding();
        app.stage?.express?.(app.s.you, 'happy', 0.8);
        line.textContent = 'Two high. It held.';
        paint();
      }
    } else since = null;
    ctx.setTransform(2, 0, 0, 2, 0, 0);
    ctx.fillStyle = '#271A86';
    ctx.fillRect(0, 0, Wd, Hd);
    ctx.strokeStyle = 'rgba(255,244,224,0.18)';
    for (let y = plinth.top - 20; y > 0; y -= 20) {
      ctx.beginPath();
      ctx.moveTo(plinth.x0 - 20, y);
      ctx.lineTo(plinth.x1 + 20, y);
      ctx.stroke();
    }
    ctx.fillStyle = '#FFF4E0';
    ctx.fillRect(plinth.x0, plinth.top, plinth.x1 - plinth.x0, Hd - plinth.top);
    ctx.fillStyle = '#FF6B57';
    ctx.fillRect(plinth.x0 - 2, plinth.top, plinth.x1 - plinth.x0 + 4, 4);
    for (const { b, fill, label } of bodies) {
      ctx.save();
      ctx.fillStyle = fill;
      if (b.circleRadius) {
        ctx.beginPath();
        ctx.arc(b.position.x, b.position.y, b.circleRadius, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#FF8A1F';
        ctx.beginPath();
        ctx.arc(b.position.x + Math.cos(b.angle) * 10, b.position.y + Math.sin(b.angle) * 10, 3.5, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.beginPath();
        b.vertices.forEach((v, i) => (i ? ctx.lineTo(v.x, v.y) : ctx.moveTo(v.x, v.y)));
        ctx.closePath();
        ctx.fill();
        if (label) {
          ctx.translate(b.position.x, b.position.y);
          ctx.rotate(b.angle);
          ctx.fillStyle = '#C93A2E';
          ctx.font = '7px "Lilita One", sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText(label, 0, 2.5);
        }
      }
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
    rl.disabled = !grab;
    rr2.disabled = !grab;
  });
  return {
    el,
    dispose() {
      off();
      window.removeEventListener('keydown', keys);
      window.removeEventListener('keyup', keys);
      Engine.clear(engine);
    },
  };
}

