// Pack for Disaster — client. A backstage packing wall seen head-on: the open
// suitcase hangs upper left, the pile sits on the floor, holes on both sides.
// Everyone on the team touches the same server-owned pile. Whoever has the
// tilt turns the one shared gravity with ◀ ▶ (Q / E), the dial or the phone.
//
// The HUD teaches by itself: every item wears a price tag (+150 / JUNK), one
// big line at the bottom says what to do right now, and every pack, spill and
// near miss gets a word, a sound and the crew reacting.
import * as THREE from 'three';
import Matter from 'matter-js';
import { BaseScene, setScene, onFrame } from '../render/engine.js';
import { G, M, basic, mesh, canvasTexture, shade } from '../render/kit.js';
import { Character } from '../render/character.js';
import { Labels } from '../render/labels.js';
import { portrait } from '../render/portraits.js';
import { designById } from '../../../shared/characters.js';
import { PACK, inBag, wrapAngle, tiltAngleFromMotion } from '../../../shared/pack.js';
import { send, serverNow } from '../net.js';
import { h, setText } from '../ui/dom.js';
import { sfx, crowd, haptic } from '../audio.js';
import { clock, ordinal } from '../ui/util.js';
import { Coach } from '../ui/coach.js';

const S = 1 / 40; // px → world units
const X = (x) => (x - PACK.W / 2) * S;
const Y = (y) => (PACK.H - y) * S;
const DEPTH = 0.8;
const area = (d) => (d.w || d.r * 2) * (d.h || d.r * 2);
const _v = new THREE.Vector3();

// World px around an item that still grabs it: [first try, fallback when nothing
// is that close]. The server accepts up to 48 past the item's box.
const PAD = { phone: [30, 44], pc: [12, 22] };
const TILT_SPEED = 1.8; // rad/s while ◀ ▶ or Q / E is held
const SOFT_DROP_MS = 240; // let go over the bag: hold still this long so it drops straight in
const NAMES = {
  water: 'WATER',
  cooler: 'FOOD COOLER',
  tent: 'TENT',
  flashlight: 'FLASHLIGHT',
  blanket: 'BLANKET',
  firstaid: 'FIRST AID KIT',
  marshmallows: 'MARSHMALLOWS',
  bowling: 'BOWLING BALL',
  fog: 'FOG MACHINE',
  flamingo: 'FLAMINGO',
  disco: 'DISCO BALL',
};
const PACK_WORDS = ['NAILED IT!', 'IN THE BAG!', 'PERFECT FIT!', 'CHA-CHING!', 'BEAUTIFUL!'];
const JUNK_WORDS = ['WHY?!', 'THAT’S JUNK!', 'USELESS!', 'BOLD CHOICE!'];
const FELL_WORDS = ['IT FELL OUT!', 'OOF!', 'NOOO!'];
const pickOne = (a) => a[Math.floor(Math.random() * a.length)];

class PackScene extends BaseScene {
  constructor() {
    super();
    const sc = this.scene;
    sc.background = new THREE.Color('#1D1160');
    sc.add(new THREE.HemisphereLight('#DCD0FF', '#2A1670', 1.0));
    const key = new THREE.DirectionalLight('#FFE9D2', 2.2);
    key.position.set(-5, 14, 12);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    const c = key.shadow.camera;
    c.left = -8;
    c.right = 8;
    c.top = 10;
    c.bottom = -10;
    c.near = 2;
    c.far = 50;
    key.shadow.bias = -0.0006;
    key.shadow.normalBias = 0.03;
    key.target.position.set(0, 8, 0);
    sc.add(key, key.target);
    this.key = key;
    const rim = new THREE.DirectionalLight('#8EA2FF', 0.8);
    rim.position.set(8, 6, -6);
    sc.add(rim);
    this.camera.fov = 30;
    this.labels = new Labels('pack');
    this.labels.offsetY = 0.45;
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

function wallTexture() {
  return canvasTexture(400, 640, (g, w, hh) => {
    const grd = g.createLinearGradient(0, 0, 0, hh);
    grd.addColorStop(0, '#2B1C8E');
    grd.addColorStop(1, '#22157A');
    g.fillStyle = grd;
    g.fillRect(0, 0, w, hh);
    // pegboard dots
    g.fillStyle = 'rgba(255,244,224,0.08)';
    for (let y = 20; y < hh; y += 26) for (let x = 14; x < w; x += 26) {
      g.beginPath();
      g.arc(x, y, 2.4, 0, Math.PI * 2);
      g.fill();
    }
    // carrying lane hint on the right
    g.strokeStyle = 'rgba(197,242,58,0.18)';
    g.setLineDash([10, 12]);
    g.lineWidth = 4;
    const lx = PACK.bag.x1 + 96;
    g.beginPath();
    g.moveTo(lx, 470);
    g.lineTo(lx, 110);
    g.stroke();
    g.setLineDash([]);
    g.fillStyle = 'rgba(197,242,58,0.22)';
    g.beginPath();
    g.moveTo(lx - 16, 120);
    g.lineTo(lx, 96);
    g.lineTo(lx + 16, 120);
    g.fill();
  });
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
  return t;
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
    g.fillText(text, w / 2, hh / 2 + 4);
  });
}

function plaidTexture(a, b) {
  return canvasTexture(128, 64, (g, w, hh) => {
    g.fillStyle = a;
    g.fillRect(0, 0, w, hh);
    g.fillStyle = b;
    g.globalAlpha = 0.55;
    for (let x = 8; x < w; x += 32) g.fillRect(x, 0, 10, hh);
    for (let y = 6; y < hh; y += 24) g.fillRect(0, y, w, 8);
    g.globalAlpha = 1;
  });
}

// ───── item models (sized to their colliders) ─────
function face(tex, w, hh, z) {
  const m = new THREE.Mesh(G.plane(w, hh), new THREE.MeshBasicMaterial({ map: tex, transparent: true, toneMapped: false }));
  m.position.z = z;
  return m;
}

function buildItem(def, starDesign, starName) {
  const g = new THREE.Group();
  const w = (def.w || def.r * 2) * S;
  const hh = (def.h || def.r * 2) * S;
  const d = DEPTH;
  const cast = (o) => {
    o.traverse((m) => {
      if (m.isMesh) m.castShadow = true;
    });
    return o;
  };
  switch (def.kind) {
    case 'water': {
      g.add(mesh(G.cyl(w * 0.46, w * 0.46, hh * 0.78, 24), new THREE.MeshPhysicalMaterial({ color: '#7FD4FF', roughness: 0.08, transmission: 0.0, transparent: true, opacity: 0.88, clearcoat: 1 }), { y: -hh * 0.08 }));
      g.add(mesh(G.cyl(w * 0.47, w * 0.47, hh * 0.24, 24), M('#FFF4E0'), { y: -hh * 0.06 }));
      g.add(mesh(G.cyl(w * 0.22, w * 0.3, hh * 0.12, 16), M('#7FD4FF', { rough: 0.1 }), { y: hh * 0.36 }));
      g.add(mesh(G.cyl(w * 0.24, w * 0.24, hh * 0.08, 16), M('#FF6B57'), { y: hh * 0.46 }));
      break;
    }
    case 'cooler': {
      g.add(mesh(G.rbox(w, hh * 0.8, d, 0.08), M('#47B5FF', { rough: 0.4 }), { y: -hh * 0.1 }));
      g.add(mesh(G.rbox(w * 1.02, hh * 0.24, d * 1.02, 0.06), M('#FFF4E0', { rough: 0.4 }), { y: hh * 0.38 }));
      g.add(mesh(G.rbox(w * 0.36, hh * 0.08, 0.1, 0.03), M('#1B1147'), { y: hh * 0.54 }));
      g.add(face(labelTex('FOOD', null, '#FFF4E0', 256, 96, 70), w * 0.6, hh * 0.32, d / 2 + 0.01));
      break;
    }
    case 'tent': {
      const roll = mesh(G.cyl(hh / 2, hh / 2, w * 0.9, 24), M('#9BE15D', { rough: 0.55 }), { rz: Math.PI / 2 });
      g.add(roll);
      for (const sx of [-0.26, 0.26]) g.add(mesh(G.cyl(hh / 2 + 0.02, hh / 2 + 0.02, 0.1, 24), M('#1B1147'), { x: sx * w, rz: Math.PI / 2 }));
      for (const sx of [-0.45, 0.45]) g.add(mesh(G.circle(hh / 2, 24), M('#7EB543'), { x: sx * w, ry: sx > 0 ? Math.PI / 2 : -Math.PI / 2 }));
      break;
    }
    case 'flashlight': {
      g.add(mesh(G.cyl(hh * 0.38, hh * 0.38, w * 0.66, 18), M('#1B1147', { rough: 0.35 }), { x: -w * 0.12, rz: Math.PI / 2 }));
      g.add(mesh(G.cyl(hh * 0.5, hh * 0.38, w * 0.24, 18), M('#FFC23D', { rough: 0.3, metal: 0.3 }), { x: w * 0.32, rz: Math.PI / 2 }));
      g.add(mesh(G.circle(hh * 0.42, 18), M('#FFF4E0', { emissive: '#FFF0B8', ei: 1.2 }), { x: w * 0.445, ry: Math.PI / 2 }));
      break;
    }
    case 'blanket': {
      const tex = plaidTexture('#FF6B57', '#FFF4E0');
      g.add(mesh(G.rbox(w, hh, d, 0.14), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85 })));
      g.add(mesh(G.rbox(w * 0.98, hh * 0.18, d * 1.02, 0.06), M('#C9473A', { rough: 0.85 }), { y: hh * 0.05 }));
      break;
    }
    case 'firstaid': {
      g.add(mesh(G.rbox(w, hh, d, 0.08), M('#FFF4E0', { rough: 0.4 })));
      g.add(mesh(G.rbox(w * 0.16, hh * 0.56, 0.06, 0.02), M('#FF3B30'), { z: d / 2 + 0.02 }));
      g.add(mesh(G.rbox(w * 0.5, hh * 0.18, 0.06, 0.02), M('#FF3B30'), { z: d / 2 + 0.02 }));
      g.add(mesh(G.rbox(w * 0.34, hh * 0.1, 0.12, 0.03), M('#1B1147'), { y: hh * 0.55 }));
      break;
    }
    case 'marshmallows': {
      g.add(mesh(G.rbox(w, hh, d * 0.7, 0.16), M('#FFD6E6', { rough: 0.6 })));
      g.add(face(labelTex('MALLOWS', '#FF8FB8', '#FFF4E0', 256, 96, 46), w * 0.86, hh * 0.4, d * 0.35 + 0.01));
      break;
    }
    case 'bowling': {
      const r = def.r * S;
      g.add(mesh(G.sphere(32), new THREE.MeshPhysicalMaterial({ color: '#3A1E9E', roughness: 0.15, clearcoat: 1, clearcoatRoughness: 0.05 }), { sx: r }));
      for (const [hx, hy] of [[-0.18, 0.3], [0.14, 0.32], [-0.02, 0.06]]) g.add(mesh(G.circle(r * 0.13, 14), basic('#0B0526'), { x: hx * r, y: hy * r, z: r * 0.94 }));
      break;
    }
    case 'fog': {
      g.add(mesh(G.rbox(w, hh * 0.8, d, 0.06), M('#3B3566', { rough: 0.5 }), { y: -hh * 0.1 }));
      g.add(mesh(G.cyl(hh * 0.12, hh * 0.18, w * 0.24, 14), M('#1B1147'), { x: w * 0.5, y: hh * 0.08, rz: Math.PI / 2 }));
      g.add(face(labelTex('FOG 3000', null, '#C5F23A', 256, 96, 52), w * 0.8, hh * 0.32, d / 2 + 0.01));
      for (const lx of [-0.3, -0.15]) g.add(mesh(G.sphere(10), M('#FF6B57', { emissive: '#FF6B57', ei: 1.4 }), { x: lx * w, y: hh * 0.3, z: d / 2, sx: 0.04 }));
      break;
    }
    case 'portrait': {
      g.add(mesh(G.rbox(w, hh, 0.22, 0.05), M('#FFC23D', { rough: 0.3, metal: 0.35 })));
      g.add(mesh(G.rbox(w * 0.84, hh * 0.8, 0.24, 0.02), M('#FFF4E0', { rough: 0.6 })));
      const canvas = document.createElement('canvas');
      canvas.width = 256;
      canvas.height = 196;
      const ctx = canvas.getContext('2d');
      const grd = ctx.createLinearGradient(0, 0, 0, 196);
      grd.addColorStop(0, '#FF8FB8');
      grd.addColorStop(1, '#FF6B57');
      ctx.fillStyle = grd;
      ctx.fillRect(0, 0, 256, 196);
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      const pic = face(tex, w * 0.78, hh * 0.74, 0.125);
      pic.material.transparent = false;
      g.add(pic);
      const plate = face(labelTex((starName || 'THE STAR').toUpperCase(), '#1B1147', '#FFC23D', 256, 64, 40), w * 0.42, hh * 0.14, 0.13);
      plate.position.y = -hh * 0.32;
      g.add(plate);
      // the star's actual face, rendered by the same rig as everyone else
      requestAnimationFrame(() => {
        const url = portrait(starDesign || 'star', 'happy', 'idle');
        if (!url) return;
        const img = new Image();
        img.onload = () => {
          ctx.drawImage(img, 18, -8, 220, 220);
          tex.needsUpdate = true;
        };
        img.src = url;
      });
      break;
    }
    case 'flamingo': {
      g.add(mesh(G.torus(Math.min(w, hh) * 0.32, Math.min(w, hh) * 0.15, Math.PI * 2, 28), M('#FF8FB8', { rough: 0.3 })));
      g.add(mesh(G.capsule(0.06, hh * 0.36), M('#FF8FB8', { rough: 0.3 }), { x: w * 0.28, y: hh * 0.2, rz: -0.3 }));
      g.add(mesh(G.sphere(14), M('#FF8FB8', { rough: 0.3 }), { x: w * 0.36, y: hh * 0.42, sx: 0.11 }));
      break;
    }
    case 'disco': {
      const r = def.r * S;
      g.add(mesh(new THREE.IcosahedronGeometry(1, 2), new THREE.MeshStandardMaterial({ color: '#E6E8FF', roughness: 0.1, metalness: 0.9, flatShading: true }), { sx: r }));
      break;
    }
    default:
      g.add(mesh(G.rbox(w, hh, d, 0.06), M('#FFF4E0')));
  }
  return cast(g);
}

function checkBadge(useful = true) {
  // junk in the bag gets a grey 0, not a tick: it counts for nothing
  const tex = useful ? labelTex('✓', '#C5F23A', '#1B1147', 96, 96, 70) : labelTex('0', '#5B4F8F', '#FFF4E0', 96, 96, 62);
  const m = new THREE.Mesh(G.circle(0.2, 24), new THREE.MeshBasicMaterial({ map: tex, transparent: true, toneMapped: false, depthTest: false }));
  m.renderOrder = 5;
  return m;
}

function glove(color) {
  const g = new THREE.Group();
  g.add(mesh(G.sphere(18), M(color, { rough: 0.45 }), { sx: 0.34, sy: 0.3, sz: 0.26 }));
  g.add(mesh(G.sphere(12), M(shade(color, 0.08), { rough: 0.45 }), { x: -0.27, y: 0.08, sx: 0.12 }));
  g.add(mesh(G.cyl(0.2, 0.23, 0.2, 16), M('#FFF4E0', { rough: 0.4 }), { y: -0.32 }));
  g.add(mesh(G.torus(0.21, 0.04, Math.PI * 2, 20), M(shade(color, -0.15)), { y: -0.22, rx: Math.PI / 2 }));
  g.traverse((m) => {
    if (m.isMesh) m.castShadow = true;
  });
  return g;
}

export class PackClient {
  constructor(app) {
    this.id = 'pack';
    this.app = app;
    this.sc = new PackScene();
    this.scene = this.sc.scene;
    this.hud = null;
    this.items = new Map(); // i -> view
    this.hands = new Map(); // team index -> {glove, band}
    this.my = { holding: null, px: 0, py: 0, pid: null, lastSent: 0, timer: 0, soft: 0 };
    this.tilt = { target: 0, sent: 0, sentAt: 0, keys: 0, hold: 0, sensor: false, invert: null, raw: null };
    this.shake = 0;
    this.camBase = null;
    this.lastBy = new Map(); // item -> whoever last let go of it (for the blame line)
    this.streak = 0;
    this.prevBoard = null;
    this.flipped = false;
    this.lastNear = 0;
    this.lastNudge = 0;
    this.target = null; // the item my prompt points at
    this.danger = null; // an item sliding toward a hole
    this.ray = new THREE.Raycaster();
    this.plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
    this.onKey = this.onKey.bind(this);
    this.onKeyUp = this.onKeyUp.bind(this);
    this.onMotion = this.onMotion.bind(this);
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
    this.starId = d.starId;
    this.dealPortrait = d.dealPortrait;
    this.buildWorld();
    this.fitCamera();
  }

  buildWorld() {
    const sc = this.scene;
    const { W, H, wallT, chute, bag } = PACK;
    const w = W * S;
    const hh = H * S;
    // back wall + floor
    sc.add(mesh(G.plane(w, hh), new THREE.MeshStandardMaterial({ map: wallTexture(), roughness: 0.8 }), { y: hh / 2, z: -DEPTH / 2 - 0.02, recv: true }));
    sc.add(mesh(G.rbox(w + 2.2, 0.5, DEPTH + 2.4, 0.12), M('#FFF4E0', { rough: 0.6 }), { y: -0.25, recv: true }));
    sc.add(mesh(G.rbox(w + 2.2, 0.14, DEPTH + 2.42, 0.05), M('#FF6B57', { rough: 0.5 }), { y: -0.04 }));
    // ceiling beam with bulbs
    sc.add(mesh(G.rbox(w + 2.2, 0.5, DEPTH + 1.4, 0.14), M('#FF6B57', { rough: 0.45 }), { y: hh + 0.25, cast: true }));
    const bulbs = new THREE.InstancedMesh(G.sphere(10), M('#FFF4E0', { emissive: '#FFD98A', ei: 1.8 }), 13);
    const m4 = new THREE.Matrix4();
    for (let i = 0; i < 13; i++) {
      m4.compose(new THREE.Vector3(-w / 2 - 0.6 + (i / 12) * (w + 1.2), hh + 0.25, DEPTH / 2 + 0.72), new THREE.Quaternion(), new THREE.Vector3(0.1, 0.1, 0.1));
      bulbs.setMatrixAt(i, m4);
    }
    bulbs.instanceMatrix.needsUpdate = true;
    sc.add(bulbs);
    // side walls with their chute gaps (matching the server's colliders)
    const pillar = M('#3A22A8', { rough: 0.5 });
    const T = wallT * S;
    for (const side of [-1, 1]) {
      const x = side * (w / 2 + T / 2);
      const upperH = chute.y0 * S;
      sc.add(mesh(G.rbox(T, upperH, DEPTH + 0.4, 0.08), pillar, { x, y: hh - upperH / 2, cast: true, recv: true }));
      const lowerTop = (H - chute.y1) * S;
      sc.add(mesh(G.rbox(T, lowerTop - 0.4, DEPTH + 0.4, 0.08), pillar, { x, y: (lowerTop - 0.4) / 2, cast: true, recv: true }));
      // the outward ramp under the gap
      const ramp = mesh(G.box(T * 1.15, 0.12, DEPTH + 0.4), M('#FFC23D', { rough: 0.4 }), { x: x + side * 0.02, y: lowerTop - 0.42, rz: side * -0.7 });
      sc.add(ramp);
      // hazard frame + sign
      const hz = new THREE.MeshStandardMaterial({ map: hazardTexture(), roughness: 0.5 });
      const gapH = (chute.y1 - chute.y0) * S;
      sc.add(mesh(G.box(0.12, gapH + 0.3, DEPTH + 0.46), hz, { x: side * (w / 2 + 0.02), y: (H - (chute.y0 + chute.y1) / 2) * S }));
      const sign = new THREE.Mesh(G.plane(1.3, 0.5), new THREE.MeshBasicMaterial({ map: labelTex('−60 HOLE', '#FFC23D', '#1B1147', 256, 96, 46), transparent: true, toneMapped: false }));
      sign.position.set(side * (w / 2 - 0.75), (H - chute.y0) * S + 0.4, -DEPTH / 2 + 0.02);
      sc.add(sign);
      // dark void beyond the gap
      const tunnel = canvasTexture(128, 128, (g2, tw, th) => {
        const grd = g2.createLinearGradient(side < 0 ? tw : 0, 0, side < 0 ? 0 : tw, 0);
        grd.addColorStop(0, '#2A1A7A');
        grd.addColorStop(1, '#05020F');
        g2.fillStyle = grd;
        g2.fillRect(0, 0, tw, th);
        g2.fillStyle = 'rgba(255,194,61,0.55)';
        g2.beginPath();
        const ax = side < 0 ? 34 : tw - 34;
        g2.moveTo(ax + side * 26, th / 2);
        g2.lineTo(ax - side * 6, th / 2 - 22);
        g2.lineTo(ax - side * 6, th / 2 + 22);
        g2.fill();
      });
      sc.add(mesh(G.plane(1.7, gapH + 0.1), new THREE.MeshBasicMaterial({ map: tunnel }), { x: side * (w / 2 + T * 0.5 + 0.6), y: (H - (chute.y0 + chute.y1) / 2) * S, z: -DEPTH / 2 - 0.03 }));
    }
    // the suitcase (matches the server's three static walls)
    const bagG = new THREE.Group();
    const bx0 = X(bag.x0);
    const bx1 = X(bag.x1);
    const by0 = Y(bag.y0);
    const by1 = Y(bag.y1);
    const t = bag.t * S;
    const shell = M('#FF6B57', { rough: 0.38 });
    const trim = M('#FFF4E0', { rough: 0.4 });
    bagG.add(mesh(G.rbox(bx1 - bx0 + t * 2, t, DEPTH + 0.3, 0.06), shell, { x: (bx0 + bx1) / 2, y: by1 - t / 2, cast: true, recv: true }));
    bagG.add(mesh(G.rbox(t, by0 - by1 + t, DEPTH + 0.3, 0.06), shell, { x: bx0 - t / 2, y: (by0 + by1 - t) / 2, cast: true, recv: true }));
    bagG.add(mesh(G.rbox(t, by0 - by1 + t, DEPTH + 0.3, 0.06), shell, { x: bx1 + t / 2, y: (by0 + by1 - t) / 2, cast: true, recv: true }));
    // lining (back panel) glows lime as things get packed
    this.lining = new THREE.MeshStandardMaterial({ color: '#5B2A9A', roughness: 0.9, emissive: new THREE.Color('#C5F23A'), emissiveIntensity: 0 });
    bagG.add(mesh(G.plane(bx1 - bx0, by0 - by1), this.lining, { x: (bx0 + bx1) / 2, y: (by0 + by1) / 2, z: -DEPTH / 2 - 0.01 }));
    // stitching rims + corner caps + handle + open lid leaning back
    for (const [x, y, sx, sy] of [[bx0 - t / 2, by0, t * 1.4, 0.08], [bx1 + t / 2, by0, t * 1.4, 0.08]]) bagG.add(mesh(G.rbox(sx, sy, DEPTH + 0.34, 0.03), trim, { x, y }));
    bagG.add(mesh(G.torus(0.32, 0.06, Math.PI, 16), M('#1B1147'), { x: bx1 + t / 2 + 0.02, y: (by0 + by1) / 2, ry: Math.PI / 2, rz: -Math.PI / 2 }));
    const lid = mesh(G.rbox(bx1 - bx0 + t * 2, 0.16, DEPTH + 0.3, 0.06), shell, { x: (bx0 + bx1) / 2, y: by0 + 0.06, z: -DEPTH / 2 - 0.3, rx: -1.25, cast: true });
    lid.geometry.translate(0, 0, 0);
    bagG.add(lid);
    const sticker = new THREE.Mesh(G.plane(1.2, 0.5), new THREE.MeshBasicMaterial({ map: labelTex('PACK ME', '#C5F23A', '#1B1147', 256, 96, 52), transparent: true, toneMapped: false }));
    sticker.position.set((bx0 + bx1) / 2, by1 - t / 2, DEPTH / 2 + 0.16);
    bagG.add(sticker);
    sc.add(bagG);
    this.bag = bagG;

    // items
    const star = this.app.player(this.starId);
    for (const def of this.defs) {
      const grp = buildItem(def, star?.design, star?.name);
      grp.visible = false;
      sc.add(grp);
      const badge = checkBadge(def.value > 0 || (def.portrait && this.dealPortrait));
      badge.visible = false;
      sc.add(badge);
      // the deal recipient sees their target marked with a gold ring
      let ring = null;
      if (def.portrait && this.dealPortrait) {
        ring = mesh(G.torus(1.25, 0.05, Math.PI * 2, 48), M('#FFC23D', { emissive: '#FFB020', ei: 1.2 }), { sx: 1, sy: 0.8 });
        sc.add(ring);
      }
      this.items.set(def.i, { def, grp, badge, ring, x: 0, y: 0, a: 0, tx: 0, ty: 0, ta: 0, holder: -1, packed: false, lost: false, init: false, gone: 0, pop: 0 });
    }

    // crew sitting on the beam
    this.crew = new Map();
    const n = this.team.length;
    this.team.forEach((id, k) => {
      const p = this.app.player(id);
      if (!p) return;
      const ch = new Character(p.design || 'coral', { scale: 0.62 });
      ch.root.position.set((k - (n - 1) / 2) * 1.5, hh + 0.5, 0.5);
      ch.setState('sit');
      sc.add(ch.root);
      this.sc.labels.set(id, ch.head, p.name, { you: id === this.me, star: p.isStar && id !== this.me, small: true });
      this.crew.set(id, ch);
    });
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
    const box = { l: fr.l + 6, t: fr.t + 6 + 26, r: fr.r - 6, b: fr.b - 6 };
    if (box.r - box.l < 80 || box.b - box.t < 80) return;
    const w = PACK.W * S;
    const hh = PACK.H * S;
    const pts = [];
    for (const x of [-w / 2 - 1.0, w / 2 + 1.0]) for (const y of [-0.3, hh + 1.6]) pts.push(new THREE.Vector3(x, y, 0.4));
    const elev = THREE.MathUtils.degToRad(6);
    const dir = new THREE.Vector3(0, Math.sin(elev), Math.cos(elev));
    const target = new THREE.Vector3(0, hh / 2 + 0.6, 0);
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
      let hi = 120;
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
    this.camBase = cam.position.clone(); // screen shake wobbles around this
    this.sc.labels.setClip({ top: fr.t + 2, right: W - fr.r, bottom: H - fr.b });
  }

  /** Screen point → world px (y down), on the items' plane. */
  toWorld(cx, cy) {
    const W = window.innerWidth;
    const H = window.innerHeight;
    const ndc = new THREE.Vector2((cx / W) * 2 - 1, -(cy / H) * 2 + 1);
    this.ray.setFromCamera(ndc, this.sc.camera);
    const p = new THREE.Vector3();
    if (!this.ray.ray.intersectPlane(this.plane, p)) return null;
    return { x: p.x / S + PACK.W / 2, y: PACK.H - p.y / S };
  }

  // ───── network ─────
  onSnap(s) {
    if (s.g !== 'pack') return;
    this.snap = s;
    this.crowdFromBoard(s.board);
    const t = s.team;
    if (!t) return;
    for (const row of t.it) {
      const [i, x, y, a, holder, flags, ax, ay] = row;
      const v = this.items.get(i);
      if (!v) continue;
      if (flags & 2) {
        if (!v.lost) {
          v.lost = true;
          v.gone = 0.0001;
        }
        continue;
      }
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
      const packed = Boolean(flags & 1);
      if (packed && !v.packed) v.pop = 1;
      v.packed = packed;
    }
    // my hold ended on the server (taken away, lost, round end)
    if (this.my.holding != null) {
      const v = this.items.get(this.my.holding);
      const myIdx = this.team.indexOf(this.me);
      if (!v || v.lost || (v.holder !== myIdx && performance.now() - this.my.grabAt > 400)) this.my.holding = null;
    }
    this.updateHud();
  }

  /**
   * The audience reacts to every team's packing, not just mine: the board in
   * each snapshot carries all teams' scores and packed counts. crowd.* only
   * makes sound on the one speaker device and rate-limits itself.
   */
  crowdFromBoard(board) {
    if (!board) return;
    const next = new Map(board.map(([k, score, n]) => [k, [score, n]]));
    const prev = this.prevBoard;
    this.prevBoard = next;
    if (!prev || !this.playing()) return;
    for (const [k, [score, n]] of next) {
      const p = prev.get(k);
      if (!p) continue;
      const dn = n - p[1];
      const ds = score - p[0];
      if (dn > 0) ds > 0 ? crowd.cheer() : crowd.laugh(); // packed something (junk gets a laugh)
      else if (dn < 0) ds < 0 ? crowd.aww() : crowd.ooh(); // it fell out of the bag
      else if (ds <= -PACK.lostPenalty + 1) crowd.laugh(); // gone down a hole
    }
  }

  /** Names for prompts and toasts: short, upper case, the star's portrait by name. */
  itemName(def) {
    if (def.portrait) return `${(this.app.starName || 'THE STAR').toUpperCase()}’S PORTRAIT`;
    return NAMES[def.kind] || def.name.toUpperCase();
  }

  /** Worth packing for me: useful stuff, plus the portrait if it is my secret job. */
  worth(def) {
    return def.value > 0 || Boolean(def.portrait && this.dealPortrait);
  }

  crewDo(state, face, ms = 1100, special = null) {
    for (const [id, ch] of this.crew) {
      const sp = special?.[id];
      ch.setState(sp?.[0] || state);
      if (sp?.[1] || face) ch.express(sp?.[1] || face, ms / 1000 + 0.4);
      clearTimeout(ch.pkT);
      ch.pkT = setTimeout(() => ch.setState('sit'), ms);
    }
  }

  onEvent(m) {
    if (m.team && this.snap?.team && m.team !== this.snap.team.key) return;
    const v = m.item != null ? this.items.get(m.item) : null;
    const nameOf = (id) => (id === this.me ? 'YOU' : this.app.name(id).toUpperCase());
    switch (m.e) {
      case 'pk_grab':
        if (m.by === this.me) {
          sfx.pop?.();
          haptic(10);
        }
        break;
      case 'pk_drop':
        if (v) this.lastBy.set(v.def.i, m.by);
        break;
      case 'pk_taken':
        this.my.holding = null;
        this.toast(`${nameOf(m.by)} HAS IT!`, 'Grab something else', 'info');
        sfx.buzz();
        break;
      case 'pk_packed': {
        if (!v) break;
        const def = v.def;
        const mine = m.by === this.me;
        const who = m.by && !mine ? this.app.name(m.by).toUpperCase() : null;
        if (def.value > 0) {
          this.streak++;
          sfx.ding();
          sfx.good(Math.min(10, this.streak * 2));
          if (mine) haptic([12, 30, 18]);
          const word = this.streak >= 3 ? `${this.streak} IN A ROW!` : pickOne(PACK_WORDS);
          this.toast(who ? `${who}: ${word}` : word, `+${def.value} ${this.itemName(def)}`, 'good');
          this.floatAt(v.x, v.y - 20, `+${def.value}`, 'good');
          this.crewDo('cheer', 'joy', 1100, m.by ? { [m.by]: ['victory', 'joy'] } : null);
        } else if (def.portrait) {
          if (mine && this.dealPortrait) {
            sfx.cash();
            haptic([20, 40, 20]);
            this.toast('SECRET JOB DONE!', 'Nobody suspects a thing', 'gold');
          } else {
            sfx.honk();
            this.toast(`${this.itemName(def)} IS IN!`, 'Worth 0. Worth it?', 'meh');
          }
          this.floatAt(v.x, v.y - 30, 'LOL', 'meh');
          this.crewDo('surprised', 'surprised', 1200, m.by ? { [m.by]: ['smug', 'smug'] } : null);
        } else {
          sfx.honk();
          this.toast(pickOne(JUNK_WORDS), `${this.itemName(def)} is worth nothing`, 'meh');
          this.floatAt(v.x, v.y - 20, '+0', 'meh');
          this.crewDo('surprised', 'surprised', 1100, m.by ? { [m.by]: ['guilty', 'guilty'] } : null);
        }
        break;
      }
      case 'pk_unpacked':
        if (v && this.worth(v.def)) {
          this.streak = 0;
          sfx.slideDown();
          haptic([20, 30, 20]);
          this.toast(pickOne(FELL_WORDS), `${this.itemName(v.def)} left the bag · its ${v.def.value} points went with it`, 'bad');
          if (v.def.value) this.floatAt(v.x, v.y - 20, `−${v.def.value}`, 'bad');
          this.bump(0.2);
          this.crewDo('defeat', 'sad', 1000);
        } else sfx.boing?.();
        break;
      case 'pk_lost': {
        this.streak = 0;
        const by = v ? this.lastBy.get(v.def.i) : null;
        const useful = Boolean(v && this.worth(v.def));
        sfx.whoosh();
        setTimeout(() => sfx.crash(), 240);
        if (useful) setTimeout(() => sfx.sad(), 600);
        haptic([30, 40, 60]);
        this.bump(0.55);
        const blame = by ? `${by === this.me ? 'Your' : `${this.app.name(by)}’s`} fault · −${PACK.lostPenalty}` : `Gone · −${PACK.lostPenalty}`;
        this.toast(v ? `BYE BYE, ${this.itemName(v.def)}!` : 'BYE BYE!', blame, 'bad');
        if (v) this.floatAt(m.side === 'l' ? 30 : PACK.W - 30, (PACK.chute.y0 + PACK.chute.y1) / 2, `−${PACK.lostPenalty}`, 'bad');
        this.crewDo('surprised', 'surprised', 1200, by ? { [by]: ['guilty', 'guilty'] } : null);
        break;
      }
      case 'pk_captain':
        if (m.id === this.me) {
          sfx.whistle();
          haptic([12, 30, 12]);
          this.toast('YOUR TURN TO TILT!', this.tilt.sensor ? 'Tilt your phone' : this.app.device === 'pc' ? 'Hold Q or E' : 'Hold ◀ or ▶', 'gold');
          this.tilt.target = this.snap?.team?.ang ?? 0;
        }
        this.tilt.hold = 0;
        this.tilt.keys = 0;
        break;
      default:
    }
  }

  // ───── input: grab / drag / drop ─────
  bindWorld(surface) {
    surface.addEventListener('pointerdown', (e) => {
      if (e.target.closest('button, .pk-panel, .pk-board, [data-topbar]')) return;
      if (this.my.pid != null || this.my.soft || !this.playing()) return;
      const p = this.toWorld(e.clientX, e.clientY);
      if (!p) return;
      const hit = this.pick(p.x, p.y);
      if (!hit) {
        this.ripple(e.clientX, e.clientY);
        return;
      }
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
      // step two: where it goes
      this.coach?.set({
        target: () => {
          const b = PACK.bag;
          const [x, y] = this.screenAt((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2);
          return { x, y, r: 58 };
        },
        text: 'LET GO IN THE BAG',
        move: 'none',
        dim: false,
      });
    });
    surface.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.my.pid) return;
      const p = this.toWorld(e.clientX, e.clientY);
      if (!p) return;
      this.my.px = Math.max(6, Math.min(PACK.W - 6, p.x));
      this.my.py = Math.max(6, Math.min(PACK.H - 6, p.y));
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

  /**
   * Let go. Over the bag, the hand first holds still for a beat so the item
   * drops straight in instead of flying off with the finger's last flick.
   */
  dropMine(now = false) {
    if (!now && this.my.holding != null && this.my.pid != null) {
      const v = this.items.get(this.my.holding);
      if (v && !v.lost && this.overBag(v) && this.playing()) {
        this.my.pid = null;
        clearTimeout(this.my.timer);
        this.my.timer = 0;
        send({ t: 'in', k: 'drag', x: this.my.px, y: this.my.py });
        clearTimeout(this.my.soft);
        this.my.soft = setTimeout(() => {
          this.my.soft = 0;
          this.dropMine(true);
        }, SOFT_DROP_MS);
        return;
      }
    }
    clearTimeout(this.my.soft);
    this.my.soft = 0;
    if (this.my.holding != null || this.my.pid != null) {
      clearTimeout(this.my.timer);
      this.my.timer = 0;
      if (this.my.holding != null) {
        // final position first, so a fling lands where the finger left it
        send({ t: 'in', k: 'drag', x: this.my.px, y: this.my.py });
        send({ t: 'in', k: 'drop' });
      }
    }
    this.my.holding = null;
    this.my.pid = null;
  }

  /** The item is over the open bag (where letting go drops it in). */
  overBag(v) {
    const b = PACK.bag;
    return v.x > b.x0 - 4 && v.x < b.x1 + 4 && v.y < b.y1 - 6 && v.y > b.y0 - 150;
  }

  /** Half the item's height on screen, at its current angle (world px). */
  halfH(v) {
    const d = v.def;
    if (d.shape === 'circle') return d.r;
    return Math.abs((d.w / 2) * Math.sin(v.a)) + Math.abs((d.h / 2) * Math.cos(v.a));
  }

  /**
   * The item under a world point. Forgiving: a thumb near an item gets it,
   * and items a teammate is already carrying lose to free ones.
   */
  pick(x, y) {
    const [pad, wide] = PAD[this.app.device === 'pc' ? 'pc' : 'phone'];
    const myIdx = this.team.indexOf(this.me);
    const all = [...this.items.values()].filter((v) => !v.lost && v.init);
    const free = all.filter((v) => v.holder < 0 || v.holder === myIdx);
    return this.nearest(free, x, y, pad) || this.nearest(free, x, y, wide) || this.nearest(all, x, y, pad);
  }

  nearest(list, x, y, pad) {
    let best = null;
    let bestD = Infinity;
    for (const v of list) {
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
        const ox = Math.max(0, Math.abs(lx) - d.w / 2);
        const oy = Math.max(0, Math.abs(ly) - d.h / 2);
        dist = Math.hypot(ox, oy);
      }
      if (dist > pad) continue;
      // nearest wins; when the finger is inside several, the smaller one does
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

  /** Role key for the 3-2-1 job card (shared/teach.js). */
  jobRole() {
    return this.amCaptain() ? 'captain' : 'all';
  }
  amCaptain() {
    return this.snap?.team?.cap === this.me;
  }

  // ───── tilt ─────
  setTilt(a, force = false) {
    if (!this.amCaptain() || this.snap?.team?.hand) return;
    this.tilt.target = wrapAngle(a);
    const now = performance.now();
    if (!force && Math.abs(wrapAngle(this.tilt.target - this.tilt.sent)) < 0.015) return;
    if (!force && now - this.tilt.sentAt < 60) return;
    this.tilt.sent = this.tilt.target;
    this.tilt.sentAt = now;
    send({ t: 'in', k: 'tilt', a: Math.round(this.tilt.target * 1000) / 1000 });
  }

  async enableSensor() {
    const DM = window.DeviceMotionEvent;
    if (!DM) return this.sensorUnavailable('This browser has no motion sensor access.');
    if (!window.isSecureContext) return this.sensorUnavailable('Tilt needs the secure (https) link. The dial works the same.');
    try {
      if (typeof DM.requestPermission === 'function') {
        const r = await DM.requestPermission();
        if (r !== 'granted') return this.sensorUnavailable('Motion access was declined. The dial works the same.');
      }
    } catch {
      return this.sensorUnavailable('Motion access is not available. The dial works the same.');
    }
    window.addEventListener('devicemotion', this.onMotion);
    this.tilt.sensor = true;
    this.tilt.invert = null;
    this.tilt.lastMotion = performance.now();
    // no events within a second: the sensor is not really there
    setTimeout(() => {
      if (this.tilt.sensor && this.tilt.raw == null) {
        window.removeEventListener('devicemotion', this.onMotion);
        this.tilt.sensor = false;
        this.sensorUnavailable('No tilt readings from this device. Use the dial.');
      }
    }, 1500);
    this.buildPanel();
  }

  sensorUnavailable(msg) {
    this.tilt.sensor = false;
    this.tilt.noSensor = msg;
    this.buildPanel();
  }

  onMotion(e) {
    const g = e.accelerationIncludingGravity;
    if (!g) return;
    const ang = screen.orientation?.angle ?? window.orientation ?? 0;
    let a = tiltAngleFromMotion(g.x, g.y, ang);
    if (a == null) return;
    // Some browsers report the opposite sign. Players enable tilt holding the
    // phone normally, so a first reading that says "upside down" means flipped.
    if (this.tilt.invert == null) this.tilt.invert = Math.abs(a) > 2.4;
    if (this.tilt.invert) a = wrapAngle(a + Math.PI);
    this.tilt.raw = a;
    // a held ◀ ▶ button wins over the phone's own tilt
    if (this.amCaptain() && !this.tilt.hold) this.setTilt(a);
  }

  disableSensor() {
    window.removeEventListener('devicemotion', this.onMotion);
    this.tilt.sensor = false;
    this.buildPanel();
  }

  /** Someone without the tilt pressed a tilt control: say who has it. */
  nudgeNotCaptain() {
    const now = performance.now();
    if (now - this.lastNudge < 1500) return;
    this.lastNudge = now;
    const cap = this.snap?.team?.cap;
    sfx.buzz();
    this.toast(cap ? `${this.app.name(cap).toUpperCase()} IS TILTING` : 'NOT YOUR TURN', 'Your turn comes soon', 'info');
  }

  onKey(e) {
    if (['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)) return;
    if (!this.playing()) return;
    if (!this.amCaptain()) {
      if (/^[qeQE]$/.test(e.key) && !e.repeat) this.nudgeNotCaptain();
      return;
    }
    if (e.key === 'q' || e.key === 'Q') {
      e.preventDefault();
      this.tilt.keys = -1;
    } else if (e.key === 'e' || e.key === 'E') {
      e.preventDefault();
      this.tilt.keys = 1;
    } else if (e.key === 'r' || e.key === 'R') {
      e.preventDefault();
      this.setTilt(0, true);
    }
  }

  onKeyUp(e) {
    if (['q', 'Q', 'e', 'E'].includes(e.key)) this.tilt.keys = 0;
  }

  // ───── HUD ─────
  // Phone: one sheet at the bottom with the big "do this now" line and the tilt
  // controls. PC: the same sheet bottom-left, teams bottom-right. Price tags,
  // hand names and pop-up words float over the 3D scene in their own layers.
  mountHud(root) {
    const pc = this.app.device === 'pc';
    const time = h('span', { class: 'chip pk-time display' });
    const val = h('span', { class: 'chip pk-val' });
    const place = h('span', { class: 'chip pk-place' });
    const deal = h('div', { class: 'pk-deal', 'data-topbar': '' });
    const tagLayer = h('div', { class: 'pk-tags', 'aria-hidden': 'true' });
    const floats = h('div', { class: 'pk-floats', 'aria-hidden': 'true' });
    const toast = h('div', { class: 'pk-toast', role: 'status' }, h('p', { class: 'pt-big display' }), h('p', { class: 'pt-sub' }));
    const count = h('div', { class: 'pk-count display' });
    const panel = h('div', { class: 'pk-panel sheet', 'data-occlude': '' });
    const board = h('div', { class: 'pk-board', 'data-occlude': '' });
    const hud = h('div', { class: 'pk-hud' + (pc ? ' pc' : '') }, h('div', { class: 'pk-top', 'data-topbar': '' }, time, val, place), deal, tagLayer, floats, toast, count, panel, board);
    root.appendChild(hud);
    root.style.touchAction = 'none';
    this.bindWorld(root);
    this.hud = { hud, time, val, place, deal, tagLayer, floats, toast, count, panel, board, tags: new Map(), who: new Map(), here: null };
    // first seconds: a hand on one green-tag thing, dragging it up toward the bag
    this.coach = new Coach(this.app, root, {
      target: () => {
        const tg = this.pickTarget();
        if (!tg) return null;
        const [x, y] = this.screenAt(tg.x, tg.y);
        return { x, y, r: 40 };
      },
      text: 'DRAG THIS INTO THE BAG',
      move: 'drag',
      dy: -100,
    });
    // whoever has the tilt (first turn only): the ◀ ▶ buttons
    this.coachTilt = new Coach(this.app, root, {
      target: () => this.hud?.grav?.querySelector('.pk-ctl'),
      text: () => (this.tilt.sensor ? 'TILT YOUR PHONE' : (this.app.device === 'pc' ? "HOLD Q OR E TO TILT" : "HOLD ◀ ▶ TO TILT THE ROOM")),
      when: () => this.amCaptain() && this.coach.gone,
      move: 'hold',
    });
    this.buildPanel();
    this.updateHud();
    requestAnimationFrame(() => this.fitCamera());
    setTimeout(() => this.fitCamera(), 350);
    setTimeout(() => this.fitCamera(), 700);
    panel.addEventListener('animationend', (ev) => {
      if (ev.target === panel) this.fitCamera();
    });
  }

  unmountHud() {
    this.dropMine(true);
    this.tilt.hold = 0;
    this.hud = null;
  }

  onDevice() {
    this.buildPanel();
  }

  /** Built once per mount (and on device/sensor changes); frameHud keeps it live. */
  buildPanel() {
    const e = this.hud;
    if (!e) return;
    const pc = this.app.device === 'pc';
    const key = (k) => (pc ? h('span', { class: 'pk-key', text: k }) : null);
    const doEl = h('p', { class: 'pk-do display', 'aria-live': 'polite' });
    const capLine = h('span', { class: 'pk-cap display' });
    const left = h('button', { class: 'pk-tbtn', type: 'button', 'aria-label': 'Tilt left' }, h('span', { class: 'pk-arrow', text: '◀' }), key('Q'));
    const right = h('button', { class: 'pk-tbtn', type: 'button', 'aria-label': 'Tilt right' }, h('span', { class: 'pk-arrow', text: '▶' }), key('E'));
    const level = h('button', { class: 'pk-tbtn pk-level', type: 'button', 'aria-label': 'Level it' }, h('span', { class: 'pk-lv', text: 'LEVEL' }), key('R'));
    const dial = h('div', { class: 'pk-dial', role: 'img', 'aria-label': 'Which way things fall' }, h('span', { class: 'pd-ring' }), h('span', { class: 'pd-ghost' }), h('span', { class: 'pd-needle' }, h('span', { class: 'pd-tip' })), h('span', { class: 'pd-hub' }));
    this.bindHold(left, -1);
    this.bindHold(right, 1);
    level.addEventListener('pointerdown', (ev) => {
      ev.preventDefault();
      if (!this.amCaptain()) return this.nudgeNotCaptain();
      this.setTilt(0, true);
      sfx.pop();
      haptic(10);
    });
    level.addEventListener('click', (ev) => {
      // keyboard activation (Enter / Space on a focused button)
      if (ev.detail === 0 && this.amCaptain()) this.setTilt(0, true);
    });
    this.bindDial(dial);
    // real phone tilt: only offered where the browser allows it (secure link)
    let sensor = null;
    if (!pc && window.DeviceMotionEvent && window.isSecureContext && !this.tilt.noSensor) {
      sensor = h('button', { class: 'pk-sensor' + (this.tilt.sensor ? ' on' : ''), type: 'button', text: this.tilt.sensor ? 'PHONE TILT: ON' : 'USE PHONE TILT' });
      sensor.addEventListener('click', () => (this.tilt.sensor ? this.disableSensor() : this.enableSensor()));
    }
    const grav = h('div', { class: 'pk-grav' }, h('div', { class: 'pk-capRow' }, capLine, sensor), h('div', { class: 'pk-ctl' }, left, dial, right, level));
    e.panel.replaceChildren(doEl, grav);
    Object.assign(e, { doEl, capLine, grav, dial, doText: null });
    this.updateHud();
    requestAnimationFrame(() => this.fitCamera());
  }

  /** Hold-to-tilt button. Pressing it without the tilt says who has it. */
  bindHold(btn, dir) {
    let pid = null;
    btn.addEventListener('pointerdown', (ev) => {
      ev.preventDefault();
      if (!this.playing()) return;
      if (!this.amCaptain()) return this.nudgeNotCaptain();
      pid = ev.pointerId;
      try {
        btn.setPointerCapture(pid);
      } catch {}
      this.tilt.hold = dir;
      btn.classList.add('held');
      this.coachTilt?.done();
      sfx.click();
      haptic(8);
    });
    const up = (ev) => {
      if (ev.pointerId !== pid) return;
      pid = null;
      btn.classList.remove('held');
      if (this.tilt.hold === dir) {
        this.tilt.hold = 0;
        this.setTilt(this.tilt.target, true);
      }
    };
    for (const k of ['pointerup', 'pointercancel', 'lostpointercapture']) btn.addEventListener(k, up);
  }

  bindDial(dial) {
    let pid = null;
    const set = (ev) => {
      const r = dial.getBoundingClientRect();
      const dx = ev.clientX - (r.left + r.width / 2);
      const dy = ev.clientY - (r.top + r.height / 2);
      if (Math.hypot(dx, dy) < 6) return;
      this.setTilt(Math.atan2(dx, dy)); // 0 = needle straight down, +π/2 = right
    };
    dial.addEventListener('pointerdown', (ev) => {
      ev.preventDefault();
      if (!this.playing()) return;
      if (!this.amCaptain()) return this.nudgeNotCaptain();
      pid = ev.pointerId;
      try {
        dial.setPointerCapture(pid);
      } catch {}
      dial.classList.add('held');
      this.coachTilt?.done();
      set(ev);
    });
    dial.addEventListener('pointermove', (ev) => {
      if (ev.pointerId === pid) set(ev);
    });
    const up = (ev) => {
      if (ev.pointerId !== pid) return;
      pid = null;
      dial.classList.remove('held');
      this.setTilt(this.tilt.target, true);
    };
    for (const k of ['pointerup', 'pointercancel', 'lostpointercapture']) dial.addEventListener(k, up);
  }

  toast(big, sub, kind) {
    const t = this.hud?.toast;
    if (!t) return;
    // a small moment ("PHEW") never steps on a big one ("BYE BYE, TENT!") right away
    const prio = { info: 0, meh: 1, good: 2, gold: 2, bad: 3 }[kind] ?? 1;
    const now = performance.now();
    if (prio < (this.toastPrio ?? 0) && now < (this.toastHold ?? 0)) return;
    this.toastPrio = prio;
    this.toastHold = now + 900;
    setText(t.querySelector('.pt-big'), big);
    setText(t.querySelector('.pt-sub'), sub || '');
    t.className = `pk-toast ${kind || ''}`;
    void t.offsetWidth; // restart the pop even when a toast is already up
    t.className = `pk-toast on ${kind || ''}`;
    clearTimeout(this.toastT);
    this.toastT = setTimeout(() => {
      if (this.hud?.toast === t) t.className = `pk-toast ${kind || ''}`;
    }, 1600);
  }

  /** World px → screen px (CSS), on the items' plane. */
  screenAt(x, y, z = 0.5) {
    _v.set(X(x), Y(y), z).project(this.sc.camera);
    return [(_v.x * 0.5 + 0.5) * window.innerWidth, (-_v.y * 0.5 + 0.5) * window.innerHeight];
  }

  /** A goofy word that pops out of the scene and floats up ("+250", "−60"). */
  floatAt(x, y, text, kind = '') {
    const e = this.hud;
    if (!e || this.app.reduced) return;
    const [sx, sy] = this.screenAt(x, y, 0.8);
    // one at a time: a new word replaces the last, so the screen never piles up
    for (const old of e.floats.querySelectorAll('.pk-float')) old.remove();
    const el = h('span', { class: `pk-float display ${kind}`, text, style: { left: `${sx}px`, top: `${sy}px` } });
    e.floats.appendChild(el);
    const kill = () => el.remove();
    el.addEventListener('animationend', kill);
    setTimeout(kill, 1600);
  }

  /** A tap that missed everything still shows where it landed. */
  ripple(cx, cy) {
    const e = this.hud;
    if (!e || this.app.reduced) return;
    const el = h('span', { class: 'pk-ripple', style: { left: `${cx}px`, top: `${cy}px` } });
    e.floats.appendChild(el);
    el.addEventListener('animationend', () => el.remove());
    setTimeout(() => el.remove(), 700);
  }

  bump(amount) {
    if (!this.app.reduced) this.shake = Math.max(this.shake, amount);
  }

  updateHud() {
    const e = this.hud;
    if (!e) return;
    const s = this.app.s;
    if (s.myDeal) {
      setText(e.deal, this.dealPortrait ? `SECRET: YOU pack ${this.app.starName}’s portrait · +${s.myDeal.reward}` : `Secret deal: ${s.myDeal.text}`);
      e.deal.style.display = '';
    } else e.deal.style.display = 'none';
    e.hud.classList.toggle('has-deal', Boolean(s.myDeal));
    const t = this.snap?.team;
    const score = t ? t.score : 0;
    setText(e.val, `BAG ${score.toLocaleString('en-US')}`);
    e.val.classList.toggle('lime', score > 0);
    e.val.classList.toggle('neg', score < 0);
    // standings
    const board = this.snap?.board;
    if (board && this.teams.length) {
      const rows = board.map(([key, sc, n], i) => ({ key, score: sc, n, ids: this.teams[i] || [] })).sort((a, b) => b.score - a.score);
      const myRank = rows.findIndex((r) => r.ids.includes(this.me)) + 1;
      // everyone still level (the start): no rank yet
      const level = rows.every((r) => r.score === rows[0].score);
      setText(e.place, rows.length > 1 ? (level ? '' : `${ordinal(myRank)} of ${rows.length}`) : 'Solo');
      e.board.replaceChildren(h('p', { class: 'pb-head', text: 'Teams' }), ...rows.map((r) => h('p', { class: 'pb-row' + (r.ids.includes(this.me) ? ' me' : '') }, h('span', { text: r.ids.map((id) => this.app.name(id)).join(' & ') }), h('b', { text: r.score.toLocaleString('en-US') }))));
    }
  }

  /**
   * The one line that says what to do right now, for this player at this
   * moment: [text, kind]. Kinds: go (lime), warn (coral, wobbles), meh, ''.
   */
  promptFor(t, gt) {
    const phase = this.app.s?.phase?.name;
    if (phase === 'countdown') return ['GET READY…', ''];
    if (!t || phase !== 'play') return ['', ''];
    const pc = this.app.device === 'pc';
    const left = this.duration - gt / 1000;
    const held = this.my.holding != null ? this.items.get(this.my.holding) : null;
    if (held && !held.lost) {
      if (left <= 3) return ['LET GO NOW!', 'warn'];
      if (Math.abs(t.ang) > 1.9) {
        if (this.amCaptain()) return [pc ? 'LEVEL IT! PRESS R!' : 'LEVEL IT! TAP LEVEL!', 'warn'];
        return ['HOLD ON! IT’S UPSIDE DOWN!', 'warn'];
      }
      if (!this.worth(held.def)) return ['THAT’S JUNK! WORTH ZERO.', 'meh'];
      const b = PACK.bag;
      if (this.overBag(held)) return ['LET GO! DROP IT IN!', 'go'];
      if (held.y + this.halfH(held) < b.y0 + 4) return ['NOW LEFT, OVER THE BAG ←', ''];
      if (held.x < b.x1 + 30 && held.y > b.y1) return ['GO AROUND THE RIGHT SIDE ↗', ''];
      return ['LIFT IT UP HIGH ↑', ''];
    }
    if (left <= 3) return ['HANDS OFF THE BAG!', 'warn'];
    const items = [...this.items.values()];
    // upside down: nothing can be packed until it's turned back
    if (Math.abs(t.ang) > 1.9) {
      if (this.amCaptain()) return [pc ? 'LEVEL IT! PRESS R!' : 'LEVEL IT! TAP LEVEL!', 'warn'];
      return [`${this.app.name(t.cap).toUpperCase()}! TURN IT BACK!`, 'warn'];
    }
    if (this.danger) return ['IT’S SLIDING OUT! GRAB IT!', 'warn'];
    const tg = this.pickTarget();
    if (tg) return [`DRAG THE ${this.itemName(tg.def)} INTO THE BAG!`, 'go'];
    const allIn = items.filter((v) => this.worth(v.def)).every((v) => v.packed || v.lost);
    return [allIn ? 'ALL PACKED! KEEP IT LEVEL!' : 'GUARD THE BAG!', ''];
  }

  /**
   * The item my prompt points at: the most valuable free one, sticky until it
   * is packed or taken. Teammates get different picks so they don't collide.
   */
  pickTarget() {
    const ok = (v) => v && v.init && !v.lost && !v.packed && v.holder < 0 && this.worth(v.def) && !inBag(v.x, v.y);
    const cur = this.items.get(this.target);
    if (ok(cur)) return cur;
    const prio = (v) => (v.def.portrait ? 1000 : v.def.value);
    const cands = [...this.items.values()].filter(ok).sort((a, b) => prio(b) - prio(a));
    const myIdx = Math.max(0, this.team.indexOf(this.me));
    const v = cands[myIdx % Math.max(1, cands.length)] || null;
    this.target = v ? v.def.i : null;
    return v;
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
    // held ◀ ▶ buttons or Q / E (the server still limits how fast gravity turns)
    const dir = this.tilt.hold || this.tilt.keys;
    if (dir && this.amCaptain() && this.playing()) this.setTilt(this.tilt.target + dir * TILT_SPEED * dt);
    let anyPacked = false;
    const playing = this.playing();
    const myIdx = this.team.indexOf(this.me);
    this.danger = null;
    for (const v of this.items.values()) {
      if (!v.init) continue;
      // near the holes: warn while it slides, cheer if it comes back
      if (!v.lost) {
        // only something actually sliding toward a hole counts (not stuff
        // falling past it when the room flips)
        const { y0, y1 } = PACK.chute;
        const vx = (v.x - (v.lx ?? v.x)) / Math.max(dt, 1e-3);
        v.lx = v.x;
        const side = v.x < PACK.W / 2 ? -1 : 1;
        const gap = side < 0 ? v.x : PACK.W - v.x;
        const atHole = playing && v.holder < 0 && v.y > y0 - 24 && v.y < y1 + 12;
        const zone = atHole && (v.dz != null ? gap < 60 : gap < 44 && vx * side > 40);
        if (zone) {
          v.dz ??= now;
          if (now - v.dz > 120) this.danger = v;
        } else if (v.dz != null) {
          if (playing && now - v.dz > 200 && now - this.lastNear > 2500) {
            this.lastNear = now;
            const saver = v.holder >= 0 ? this.team[v.holder] : null;
            if (saver) {
              sfx.ding();
              this.toast(`${saver === this.me ? 'YOU' : this.app.name(saver).toUpperCase()} SAVED IT!`, 'Hero', 'good');
              crowd.cheer();
              if (saver === this.me) haptic([10, 20, 10]);
            } else {
              sfx.squeak();
              this.toast('PHEW!', 'So close to the hole', 'info');
              crowd.ooh();
            }
          }
          v.dz = null;
        }
      }
      if (v.lost) {
        if (v.gone > 0 && v.gone < 1) {
          v.gone = Math.min(1, v.gone + dt * 2.5);
          v.grp.scale.setScalar(1 - v.gone);
          v.grp.position.x += Math.sign(v.x - PACK.W / 2) * dt * 4;
        }
        if (v.gone >= 1) v.grp.visible = false;
        v.badge.visible = false;
        if (v.ring) v.ring.visible = false;
        continue;
      }
      const k = Math.min(1, dt * 18);
      v.x += (v.tx - v.x) * k;
      v.y += (v.ty - v.y) * k;
      v.a += wrapAngle(v.ta - v.a) * k;
      v.grp.position.set(X(v.x), Y(v.y), 0);
      v.grp.rotation.z = -v.a;
      // packed pop
      let sc = 1;
      if (v.pop > 0) {
        v.pop = Math.max(0, v.pop - dt * 2.2);
        sc = 1 + Math.sin((1 - v.pop) * Math.PI) * 0.12;
      }
      const held = v.holder >= 0;
      v.grp.scale.setScalar(sc * (held ? 1.04 : 1));
      v.grp.position.z = held ? 0.25 : 0;
      v.badge.visible = v.packed;
      if (v.packed) {
        anyPacked = true;
        const r = v.def.shape === 'circle' ? v.def.r : Math.max(v.def.w, v.def.h) / 2;
        v.badge.position.set(X(v.x) + r * S * 0.6, Y(v.y) + r * S * 0.6, 0.8);
      }
      if (v.ring) {
        v.ring.visible = !v.packed;
        v.ring.position.set(X(v.x), Y(v.y), 0.45);
        v.ring.rotation.z = now / 900;
      }
    }
    // the bag's lining breathes lime while anything is packed, and flashes
    // "here!" while I carry something worth packing
    const carrying = this.my.holding != null && this.worth(this.items.get(this.my.holding)?.def || {});
    const glow = carrying ? 0.35 + Math.sin(now / 140) * 0.15 : anyPacked ? 0.1 + Math.sin(now / 300) * 0.03 : 0;
    this.lining.emissiveIntensity += (glow - this.lining.emissiveIntensity) * Math.min(1, dt * 6);
    // upside down: everyone screams
    if (t) {
      const flip = Math.abs(t.ang) > 2.3;
      if (flip && !this.flipped && playing) {
        sfx.whoosh();
        haptic([20, 30, 20]);
        this.bump(0.3);
        crowd.ooh();
        this.toast('UPSIDE DOWN!!', [...this.items.values()].some((v) => v.packed && !v.lost) ? 'The bag is emptying!' : '', 'bad');
        this.crewDo('surprised', 'surprised', 900);
      }
      this.flipped = flip;
    }
    // screen shake (never with reduced motion)
    const cam = this.sc.camera;
    if (this.camBase) {
      if (this.shake > 0 && !this.app.reduced) {
        this.shake = Math.max(0, this.shake - dt * 1.6);
        cam.position.set(this.camBase.x + (Math.random() - 0.5) * this.shake * 0.7, this.camBase.y + (Math.random() - 0.5) * this.shake * 0.55, this.camBase.z);
      } else if (!cam.position.equals(this.camBase)) {
        this.shake = 0;
        cam.position.copy(this.camBase);
      }
    }
    this.drawHands(t);
    for (const ch of this.crew.values()) ch.update(dt);
    this.sc.labels.update(this.sc.camera);
    this.frameHud(t);
    this.frameTags(myIdx);
  }

  /** Price tags on items, names on teammates' hands, "DROP IT HERE" over the bag. */
  frameTags(myIdx) {
    const e = this.hud;
    if (!e) return;
    const playing = this.playing() || this.app.s?.phase?.name === 'countdown';
    const reward = this.app.s?.myDeal?.reward;
    const holding = this.my.holding != null;
    const tg = !holding && this.playing() ? this.target : null;
    for (const v of this.items.values()) {
      let el = e.tags.get(v.def.i);
      if (!el) {
        el = h('span', { class: 'pk-tag' });
        e.tagLayer.appendChild(el);
        e.tags.set(v.def.i, el);
      }
      const mineHeld = v.holder >= 0 && v.holder === myIdx;
      if (!playing || !v.init || v.lost || v.packed || mineHeld) {
        if (el.style.display !== 'none') el.style.display = 'none';
        continue;
      }
      if (el.style.display) el.style.display = '';
      const worth = this.worth(v.def);
      const deal = v.def.portrait && this.dealPortrait;
      const isT = tg === v.def.i;
      const danger = this.danger === v;
      let text = deal ? `SECRET +${reward || ''}` : worth ? `+${v.def.value}` : 'JUNK';
      if (isT) text = deal ? `SECRET JOB +${reward || ''}` : `${this.itemName(v.def)} +${v.def.value}`;
      if (danger) text = worth ? `HELP! +${v.def.value}` : 'BYE?';
      const cls = `pk-tag${worth ? '' : ' junk'}${deal ? ' gold' : ''}${isT ? ' hint' : ''}${danger ? ' danger' : ''}`;
      if (el.className !== cls) el.className = cls;
      setText(el, text);
      const [sx, sy] = this.screenAt(v.x, v.y - this.halfH(v) + 4);
      el.style.transform = `translate(${sx.toFixed(1)}px, ${sy.toFixed(1)}px) translate(-50%, -100%)`;
    }
    // teammates' hands carry their names, so "who has the tent" is never a question
    const live = new Set();
    for (const v of this.items.values()) {
      if (v.lost || v.holder < 0 || v.holder === myIdx) continue;
      const id = this.team[v.holder];
      const hand = id && this.hands.get(id);
      if (!hand) continue;
      live.add(id);
      let el = e.who.get(id);
      if (!el) {
        const p = this.app.player(id);
        const color = designById(p?.design || 'coral')?.outfit || '#FF6B57';
        el = h('span', { class: 'pk-who', text: this.app.name(id), style: { '--c': color } });
        e.tagLayer.appendChild(el);
        e.who.set(id, el);
      }
      const [sx, sy] = this.screenAt(hand.x, hand.y, 0.8);
      el.style.display = '';
      el.style.transform = `translate(${sx.toFixed(1)}px, ${sy.toFixed(1)}px) translate(-50%, -150%)`;
    }
    for (const [id, el] of e.who) if (!live.has(id) && el.style.display !== 'none') el.style.display = 'none';
    // "DROP IT HERE" over the bag while I carry something worth packing
    const carryingWorth = holding && this.worth(this.items.get(this.my.holding)?.def || {});
    if (!e.here) {
      e.here = h('span', { class: 'pk-here display', text: 'DROP IT HERE' });
      e.tagLayer.appendChild(e.here);
    }
    if (carryingWorth && this.playing()) {
      const b = PACK.bag;
      const [sx, sy] = this.screenAt((b.x0 + b.x1) / 2, b.y0 - 6);
      e.here.style.display = '';
      e.here.style.transform = `translate(${sx.toFixed(1)}px, ${sy.toFixed(1)}px) translate(-50%, -100%)`;
    } else if (e.here.style.display !== 'none') e.here.style.display = 'none';
  }

  drawHands(t) {
    const live = new Set();
    for (const v of this.items.values()) {
      if (v.lost || v.holder < 0) continue;
      const id = this.team[v.holder];
      if (!id) continue;
      live.add(id);
      let hand = this.hands.get(id);
      if (!hand) {
        const p = this.app.player(id);
        const color = designById(p?.design || 'coral')?.outfit || '#FF6B57';
        const gl = glove(color);
        const band = mesh(G.cyl(0.06, 0.06, 1, 10), basic(color, { opacity: 0.8 }));
        this.scene.add(gl, band);
        hand = { gl, band, x: v.x, y: v.y };
        this.hands.set(id, hand);
      }
      // my own hand follows my finger exactly; others follow the server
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
    // my hand while the grab is in flight
    if (this.my.holding != null && !live.has(this.me)) {
      // nothing to draw until the server confirms; feedback comes from the item lifting
    }
    for (const [id, hand] of this.hands) if (!live.has(id)) {
      hand.gl.visible = false;
      hand.band.visible = false;
    }
  }

  frameHud(t) {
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
    // the one big "do this now" line
    if (e.doEl) {
      const [txt, kind] = this.promptFor(t, gt);
      if (e.doText !== txt) {
        e.doText = txt;
        e.doEl.textContent = txt;
        e.doEl.className = `pk-do display ${kind}`;
        void e.doEl.offsetWidth;
        e.doEl.classList.add('pop');
      }
    }
    // who tilts the room, and the live tilt controls
    if (e.dial && t) {
      const ang = t.ang;
      const cap = t.cap === this.me;
      e.dial.style.setProperty('--a', `${(ang * 180) / Math.PI}deg`);
      e.dial.style.setProperty('--g', `${(this.tilt.target * 180) / Math.PI}deg`);
      e.dial.classList.toggle('flipped', Math.abs(ang) > 2.2);
      e.grav.classList.toggle('me', cap);
      e.grav.classList.toggle('pc', this.app.device === 'pc');
      const secs = Math.max(0, Math.ceil((t.capEnd - gt) / 1000));
      const solo = this.team.length < 2;
      const capName = this.app.name(t.cap).toUpperCase();
      // who is up next (team order, the same rotation the server uses when everyone is here)
      const seg = Math.round(t.capEnd / PACK.captainMs) - 1;
      const next = this.team[(seg + 1) % Math.max(1, this.team.length)];
      let txt;
      if (phase === 'countdown') txt = cap ? 'YOU TILT THE ROOM FIRST' : `${capName} TILTS THE ROOM FIRST`;
      else if (t.hand) txt = 'SWAPPING…';
      else if (cap && this.tilt.sensor) txt = solo ? 'TILT YOUR PHONE!' : `TILT YOUR PHONE! · ${secs}s`;
      else if (cap) txt = solo ? 'YOU TILT THE ROOM' : `YOU TILT THE ROOM · ${secs}s`;
      else if (next === this.me && secs <= 3) txt = `YOUR TURN TO TILT IN ${secs}…`;
      else txt = `${capName} TILTS THE ROOM · ${secs}s`;
      setText(e.capLine, txt);
      e.capLine.classList.toggle('soon', !cap && next === this.me && secs <= 3 && phase === 'play');
    }
  }

  // ───── test-harness bot: carries useful things up the lane into the bag ─────
  bot(now, skill = 0.8) {
    const t = this.snap?.team;
    if (!t || !this.playing()) return;
    if (this.botOff && this.amCaptain()) return;
    if (this.amCaptain() && Math.random() < 0.02) this.setTilt((Math.random() - 0.5) * 0.6 * (1.2 - skill), true);
    else if (this.amCaptain() && Math.abs(this.tilt.target) > 0.01 && Math.random() < 0.05) this.setTilt(0, true);
    const b = this.botState || (this.botState = { path: null, k: 0, at: 0, item: null });
    if (now - b.at < 45) return;
    b.at = now;
    const myIdx = this.team.indexOf(this.me);
    if (b.item == null) {
      const cands = [...this.items.values()].filter((v) => v.init && !v.lost && !v.packed && v.holder < 0 && v.def.value > 0 && !inBag(v.x, v.y));
      cands.sort((p, q) => q.def.value - p.def.value);
      const v = cands[myIdx % Math.max(1, cands.length)] || cands[0];
      if (!v) return;
      b.item = v.def.i;
      const lane = PACK.bag.x1 + 100;
      const tx = PACK.bag.x0 + 30 + Math.random() * (PACK.bag.x1 - PACK.bag.x0 - 60);
      b.path = [{ x: v.x, y: v.y }, { x: lane, y: Math.max(v.y - 30, 430) }, { x: lane, y: 90 }, { x: tx, y: 90 }, { x: tx, y: PACK.bag.y1 - 40 }];
      b.k = 0;
      b.seg = 1;
      this.my.holding = v.def.i;
      this.my.grabAt = performance.now();
      this.my.px = v.x;
      this.my.py = v.y;
      send({ t: 'in', k: 'grab', id: v.def.i, x: v.x, y: v.y });
      return;
    }
    const v = this.items.get(b.item);
    if (!v || v.lost || this.my.holding == null) {
      b.item = null;
      return;
    }
    const a = b.path[b.seg - 1];
    const c = b.path[b.seg];
    b.k += 0.07 + skill * 0.05;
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
        b.at = now + 500;
      }
    }
  }

  dispose() {
    this.dropMine(true);
    for (const ch of this.crew?.values?.() || []) clearTimeout(ch.pkT);
    window.removeEventListener('keydown', this.onKey);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('devicemotion', this.onMotion);
    clearTimeout(this.toastT);
    this.sc.labels.clear();
    this.sc.labels.root.remove();
    this.scene.traverse((o) => {
      if (o.isInstancedMesh) o.dispose();
    });
  }
}

// ───── how-to practice: the real grab and the real ◀ ▶ tilt, in a tiny room ─────
// Step 1: drag the WATER (+150) into the bag. Step 2: hold ▶ (or E) and watch
// the room tip it right back out. Two seconds each, one line of instructions.
export function packPractice(app) {
  const { Engine, Bodies, Composite, Constraint } = Matter;
  const Wd = 220;
  const Hd = 130;
  const pc = app.device === 'pc';
  const canvas = h('canvas', { class: 'pp-canvas', width: Wd * 2, height: Hd * 2 });
  const prompt = h('p', { class: 'pp-prompt display' });
  const mk = (dir) =>
    h('button', { class: 'pk-tbtn pp-tbtn', type: 'button', 'aria-label': dir < 0 ? 'Tilt left' : 'Tilt right' }, h('span', { class: 'pk-arrow', text: dir < 0 ? '◀' : '▶' }), pc ? h('span', { class: 'pk-key', text: dir < 0 ? 'Q' : 'E' }) : null);
  const left = mk(-1);
  const right = mk(1);
  const el = h('div', { class: 'practice pk-practice' }, h('p', { class: 'eyebrow', text: 'Try it: drag, then tilt' }), prompt, h('div', { class: 'pp-row' }, canvas, h('div', { class: 'pp-btns' }, left, right)));
  const engine = Engine.create();
  engine.gravity.scale = 0.001;
  const st = { isStatic: true };
  const bag = { x0: 12, x1: 92, y0: 44, y1: 96 };
  Composite.add(engine.world, [
    Bodies.rectangle(Wd / 2, Hd + 10, Wd + 40, 20, st),
    Bodies.rectangle(Wd / 2, -10, Wd + 40, 20, st),
    Bodies.rectangle(-10, Hd / 2, 20, Hd + 40, st),
    Bodies.rectangle(Wd + 10, Hd / 2, 20, Hd + 40, st),
    Bodies.rectangle((bag.x0 + bag.x1) / 2, bag.y1 + 4, bag.x1 - bag.x0 + 16, 8, st),
    Bodies.rectangle(bag.x0 - 4, (bag.y0 + bag.y1) / 2 + 4, 8, bag.y1 - bag.y0 + 8, st),
    Bodies.rectangle(bag.x1 + 4, (bag.y0 + bag.y1) / 2 + 4, 8, bag.y1 - bag.y0 + 8, st),
  ]);
  const water = Bodies.rectangle(126, 108, 16, 34, { density: 0.0016, friction: 0.6, chamfer: { radius: 4 } });
  const box = Bodies.rectangle(160, 114, 36, 26, { density: 0.0018, friction: 0.6, chamfer: { radius: 4 } });
  const ball = Bodies.circle(203, 116, 12, { density: 0.006, friction: 0.3 });
  Composite.add(engine.world, [water, ball, box]);
  const bodies = [
    { b: water, fill: '#7FD4FF', label: '', tag: '+150', good: true },
    { b: box, fill: '#3B3566', label: 'FOG', tag: 'JUNK' },
    { b: ball, fill: '#3A1E9E', label: '', tag: 'JUNK' },
  ];
  let grab = null;
  let angle = 0;
  let hold = 0;
  let step = 0; // 0 drag the water in · 1 tilt · 2 done
  let packedSince = null;
  let doneAt = 0;
  let pop = null; // { text, x, y, t }
  const paint = () => {
    prompt.classList.toggle('done', step === 2);
    el.classList.toggle('step1', step === 1);
    if (step === 0) prompt.textContent = pc ? 'Click + drag the WATER (+150) into the bag' : 'Drag the WATER (+150) into the bag';
    else if (step === 1) prompt.textContent = pc ? 'Nice! Now HOLD E to tilt the room' : 'Nice! Now HOLD ▶ to tilt the room';
    else prompt.textContent = 'SPLASH! Tilting dumps the bag. Got it!';
  };
  paint();
  const toLocal = (e) => {
    const r = canvas.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * Wd, y: ((e.clientY - r.top) / r.height) * Hd };
  };
  canvas.addEventListener('pointerdown', (e) => {
    const p = toLocal(e);
    // forgiving: the nearest item within a thumb's reach
    let hit = null;
    let best = 30;
    for (const { b } of bodies) {
      const d = Matter.Query.point([b], p).length ? 0 : Math.hypot(b.position.x - p.x, b.position.y - p.y);
      if (d < best) {
        best = d;
        hit = b;
      }
    }
    if (!hit) return;
    e.preventDefault();
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {}
    grab = Constraint.create({ pointA: p, bodyB: hit, pointB: { x: 0, y: 0 }, stiffness: 0.18, damping: 0.08, length: 0 });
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
  // the same hold-to-tilt buttons as the real game
  for (const [b, dir] of [[left, -1], [right, 1]]) {
    let pid = null;
    b.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      pid = e.pointerId;
      try {
        b.setPointerCapture(pid);
      } catch {}
      hold = dir;
      b.classList.add('held');
      sfx.click();
    });
    const up = (e) => {
      if (e.pointerId !== pid) return;
      pid = null;
      b.classList.remove('held');
      if (hold === dir) hold = 0;
    };
    for (const k of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(k, up);
  }
  const keys = (e) => {
    if (['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)) return;
    if (e.key === 'q' || e.key === 'Q') hold = -1;
    else if (e.key === 'e' || e.key === 'E') hold = 1;
    else if (e.key === 'r' || e.key === 'R') angle = 0;
  };
  const keysUp = (e) => {
    if (['q', 'Q', 'e', 'E'].includes(e.key)) hold = 0;
  };
  window.addEventListener('keydown', keys);
  window.addEventListener('keyup', keysUp);
  const ctx = canvas.getContext('2d');
  const pill = (x, y, text, bg, fg) => {
    ctx.font = '800 9px "DM Sans Variable", sans-serif';
    const w = ctx.measureText(text).width + 10;
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.roundRect?.(x - w / 2, y - 12, w, 12, 6);
    if (!ctx.roundRect) ctx.rect(x - w / 2, y - 12, w, 12);
    ctx.fill();
    ctx.fillStyle = fg;
    ctx.textAlign = 'center';
    ctx.fillText(text, x, y - 3);
  };
  const off = onFrame((dt) => {
    const now = performance.now();
    angle = wrapAngle(angle + hold * TILT_SPEED * dt);
    // after the demo dump, the room rights itself so they can play again
    if (step === 2 && now - doneAt > 2200 && !hold) angle *= Math.max(0, 1 - dt * 4);
    engine.gravity.x = Math.sin(angle);
    engine.gravity.y = Math.cos(angle);
    Engine.update(engine, Math.min(33, dt * 1000));
    const p = water.position;
    const inside = p.x > bag.x0 && p.x < bag.x1 && p.y > bag.y0 && p.y < bag.y1 && !grab;
    if (inside && water.speed < 1) {
      packedSince ??= now;
      if (step === 0 && now - packedSince > 500) {
        step = 1;
        sfx.ding();
        sfx.good(2);
        pop = { text: '+150', x: p.x, y: p.y - 20, t: now, c: '#C5F23A' };
        app.stage.express(app.s.you, 'happy', 0.8);
        paint();
      }
    } else packedSince = null;
    if (step === 1 && Math.abs(angle) > 2.2) {
      step = 2;
      doneAt = now;
      sfx.whoosh();
      setTimeout(() => sfx.splat(), 250);
      pop = { text: 'SPLASH!', x: Wd / 2, y: Hd / 2, t: now, c: '#FF6B57' };
      paint();
    }
    // draw
    ctx.setTransform(2, 0, 0, 2, 0, 0);
    ctx.fillStyle = '#271A86';
    ctx.fillRect(0, 0, Wd, Hd);
    ctx.fillStyle = '#4B1E5E';
    ctx.fillRect(bag.x0, bag.y0, bag.x1 - bag.x0, bag.y1 - bag.y0);
    ctx.fillStyle = '#FF6B57';
    ctx.fillRect(bag.x0 - 8, bag.y1, bag.x1 - bag.x0 + 16, 8);
    ctx.fillRect(bag.x0 - 8, bag.y0, 8, bag.y1 - bag.y0 + 8);
    ctx.fillRect(bag.x1, bag.y0, 8, bag.y1 - bag.y0 + 8);
    ctx.fillStyle = 'rgba(255,244,224,0.55)';
    ctx.font = '11px "Lilita One", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('BAG', (bag.x0 + bag.x1) / 2, bag.y1 - 6);
    // step 1: a bouncing arrow says "here"
    if (step === 0) {
      const bob = Math.sin(now / 160) * 3;
      ctx.fillStyle = '#C5F23A';
      ctx.beginPath();
      const ax = grab ? (bag.x0 + bag.x1) / 2 : water.position.x;
      const ay = grab ? bag.y0 - 8 + bob : water.position.y - 34 + bob;
      ctx.moveTo(ax - 6, ay - 8);
      ctx.lineTo(ax + 6, ay - 8);
      ctx.lineTo(ax, ay);
      ctx.fill();
    }
    for (const { b, fill, label } of bodies) {
      ctx.save();
      ctx.translate(b.position.x, b.position.y);
      ctx.fillStyle = fill;
      if (b.circleRadius) {
        ctx.beginPath();
        ctx.arc(0, 0, b.circleRadius, 0, Math.PI * 2);
        ctx.fill();
      } else {
        const vs = b.vertices.map((v) => ({ x: v.x - b.position.x, y: v.y - b.position.y }));
        ctx.beginPath();
        vs.forEach((v, i) => (i ? ctx.lineTo(v.x, v.y) : ctx.moveTo(v.x, v.y)));
        ctx.closePath();
        ctx.fill();
      }
      if (label) {
        ctx.rotate(b.angle);
        ctx.fillStyle = '#C5F23A';
        ctx.font = '9px "Lilita One", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(label, 0, 3);
      }
      ctx.restore();
    }
    // price tags stay upright, like the real game's
    for (const { b, tag, good } of bodies) {
      if (b === water && step > 0 && step < 2) continue;
      const top = b.bounds.min.y;
      pill(b.position.x, top - 2, tag, good ? '#C5F23A' : 'rgba(18,11,51,0.85)', good ? '#1B1147' : 'rgba(255,244,224,0.7)');
    }
    if (grab) {
      ctx.strokeStyle = 'rgba(197,242,58,0.8)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(grab.pointA.x, grab.pointA.y);
      ctx.lineTo(grab.bodyB.position.x, grab.bodyB.position.y);
      ctx.stroke();
    }
    // which way things fall
    ctx.save();
    ctx.translate(Wd - 16, 16);
    ctx.rotate(-angle);
    ctx.fillStyle = Math.abs(angle) > 1.2 ? '#FF6B57' : 'rgba(255,244,224,0.5)';
    ctx.fillRect(-2, -8, 4, 10);
    ctx.beginPath();
    ctx.moveTo(-6, 2);
    ctx.lineTo(6, 2);
    ctx.lineTo(0, 10);
    ctx.fill();
    ctx.restore();
    if (pop) {
      const k = (now - pop.t) / 900;
      if (k >= 1) pop = null;
      else {
        ctx.globalAlpha = 1 - k;
        ctx.fillStyle = pop.c;
        ctx.font = `${16 + 6 * Math.sin(Math.min(1, k * 3) * Math.PI * 0.5)}px "Lilita One", sans-serif`;
        ctx.textAlign = 'center';
        ctx.fillText(pop.text, pop.x, pop.y - k * 18);
        ctx.globalAlpha = 1;
      }
    }
  });
  return {
    el,
    dispose() {
      off();
      window.removeEventListener('keydown', keys);
      window.removeEventListener('keyup', keysUp);
      Engine.clear(engine);
    },
  };
}
