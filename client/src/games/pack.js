// Pack for Disaster — client. A backstage packing wall seen head-on: the open
// suitcase hangs upper left, the pile sits on the floor, chutes on both sides.
// Everyone on the team touches the same server-owned pile. The Tilt Captain's
// phone (or dial) turns the one shared gravity.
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
import { sfx, haptic } from '../audio.js';
import { clock, ordinal } from '../ui/util.js';

const S = 1 / 40; // px → world units
const X = (x) => (x - PACK.W / 2) * S;
const Y = (y) => (PACK.H - y) * S;
const DEPTH = 0.8;
const area = (d) => (d.w || d.r * 2) * (d.h || d.r * 2);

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

function checkBadge() {
  const m = new THREE.Mesh(G.circle(0.2, 24), new THREE.MeshBasicMaterial({ map: labelTex('✓', '#C5F23A', '#1B1147', 96, 96, 70), transparent: true, toneMapped: false, depthTest: false }));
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
    this.my = { holding: null, px: 0, py: 0, pid: null, lastSent: 0, timer: 0 };
    this.tilt = { target: 0, sent: 0, sentAt: 0, keys: 0, sensor: false, invert: null, raw: null };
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
      const sign = new THREE.Mesh(G.plane(1.3, 0.5), new THREE.MeshBasicMaterial({ map: labelTex('CHUTE', '#FFC23D', '#1B1147', 256, 96, 56), transparent: true, toneMapped: false }));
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
      const badge = checkBadge();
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

  onEvent(m) {
    if (m.team && this.snap?.team && m.team !== this.snap.team.key) return;
    const v = m.item != null ? this.items.get(m.item) : null;
    switch (m.e) {
      case 'pk_grab':
        if (m.by === this.me) {
          sfx.pop?.();
          haptic(10);
        }
        break;
      case 'pk_drop':
        break;
      case 'pk_taken':
        this.my.holding = null;
        this.toast(`${this.app.name(m.by)} HAS IT`, 'One pair of hands per item', 'info');
        sfx.buzz();
        break;
      case 'pk_packed': {
        sfx.latch?.();
        sfx.good?.(3);
        haptic(14);
        const val = v?.def.value || 0;
        this.toast(val ? `+${val} ${v.def.name.toUpperCase()}` : `${(v?.def.name || 'IT').toUpperCase()} IS IN`, val ? 'Packed' : 'Worth nothing. Taking up space.', val ? 'good' : 'meh');
        const by = m.by && this.crew.get(m.by);
        for (const [id, ch] of this.crew) {
          ch.setState(val ? 'cheer' : id === m.by ? 'guilty' : 'surprised');
          setTimeout(() => ch.setState('sit'), 1100);
        }
        if (by && v?.def.portrait) by.express('smug', 2);
        break;
      }
      case 'pk_unpacked':
        if (v?.def.value) this.toast(`${v.def.name.toUpperCase()} FELL OUT`, '', 'bad');
        sfx.boing?.();
        break;
      case 'pk_lost':
        sfx.whoosh();
        haptic([30, 40, 30]);
        this.toast('DOWN THE CHUTE', v ? `${v.def.name} is gone · −${PACK.lostPenalty}` : '', 'bad');
        for (const ch of this.crew.values()) {
          ch.setState('surprised');
          setTimeout(() => ch.setState('sit'), 1000);
        }
        break;
      case 'pk_captain':
        if (m.id === this.me) {
          sfx.ding();
          haptic([12, 30, 12]);
          this.toast('YOU ARE TILT CAPTAIN', this.tilt.sensor ? 'Tilt your phone to move the pile' : this.app.device === 'pc' ? 'Q / E or the dial turns gravity' : 'Turn the dial to move the pile', 'gold');
          this.tilt.target = this.snap?.team?.ang ?? 0;
        } else this.toast(`${this.app.name(m.id).toUpperCase()} HAS THE TILT`, '', 'info');
        this.renderPanel();
        break;
      default:
    }
  }

  // ───── input: grab / drag / drop ─────
  bindWorld(surface) {
    surface.addEventListener('pointerdown', (e) => {
      if (e.target.closest('button, .pk-panel, .pk-board, [data-topbar]')) return;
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
        // final position first, so a fling lands where the finger left it
        send({ t: 'in', k: 'drag', x: this.my.px, y: this.my.py });
        send({ t: 'in', k: 'drop' });
      }
    }
    this.my.holding = null;
    this.my.pid = null;
  }

  /** Topmost item under a world point, with a forgiving touch radius. */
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
    this.renderPanel();
  }

  sensorUnavailable(msg) {
    this.tilt.sensor = false;
    this.tilt.noSensor = msg;
    this.renderPanel();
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
    if (this.amCaptain()) this.setTilt(a);
  }

  onKey(e) {
    if (['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)) return;
    if (!this.playing() || !this.amCaptain()) return;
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
  mountHud(root) {
    const pc = this.app.device === 'pc';
    const time = h('span', { class: 'chip pk-time display' });
    const val = h('span', { class: 'chip pk-val' });
    const place = h('span', { class: 'chip pk-place' });
    const deal = h('div', { class: 'pk-deal', 'data-topbar': '' });
    const toast = h('div', { class: 'pk-toast' }, h('p', { class: 'pt-big display' }), h('p', { class: 'pt-sub' }));
    const count = h('div', { class: 'pk-count display' });
    const panel = h('div', { class: 'pk-panel sheet', 'data-occlude': '' });
    const board = h('div', { class: 'pk-board', 'data-occlude': '' });
    const hud = h('div', { class: 'pk-hud' + (pc ? ' pc' : '') }, h('div', { class: 'pk-top', 'data-topbar': '' }, time, val, place), deal, toast, count, panel, board);
    root.appendChild(hud);
    root.style.touchAction = 'none';
    this.bindWorld(root);
    this.hud = { hud, time, val, place, deal, toast, count, panel, board };
    this.renderPanel();
    this.updateHud();
    requestAnimationFrame(() => this.fitCamera());
    setTimeout(() => this.fitCamera(), 350);
    setTimeout(() => this.fitCamera(), 700);
    panel.addEventListener('animationend', () => this.fitCamera());
  }

  unmountHud() {
    this.dropMine();
    this.hud = null;
  }

  onDevice() {
    this.renderPanel();
  }

  renderPanel() {
    const e = this.hud;
    if (!e) return;
    const pc = this.app.device === 'pc';
    const t = this.snap?.team;
    const cap = this.amCaptain();
    const capLine = h('div', { class: 'pk-cap' + (cap ? ' me' : '') });
    const dial = h('div', { class: 'pk-dial' + (cap ? ' live' : ''), role: cap ? 'slider' : 'img', 'aria-label': 'Gravity direction' }, h('span', { class: 'pd-ring' }), h('span', { class: 'pd-ghost' }), h('span', { class: 'pd-needle' }, h('span', { class: 'pd-tip' })), h('span', { class: 'pd-hub' }));
    if (cap) this.bindDial(dial);
    const side = h('div', { class: 'pk-side' });
    if (cap && !pc && !this.tilt.sensor && !this.tilt.noSensor && window.DeviceMotionEvent && !window.isSecureContext) {
      side.append(h('p', { class: 'pk-help', text: 'Phone tilt needs the secure (https) link. Drag the dial: it does the same.' }));
    } else if (cap && !pc && !this.tilt.sensor && !this.tilt.noSensor && window.DeviceMotionEvent) {
      const b = h('button', { class: 'btn btn-gold small pk-enable', type: 'button' }, h('span', { class: 'face', text: 'ENABLE TILT' }));
      b.addEventListener('click', () => this.enableSensor());
      side.append(h('p', { class: 'pk-help', text: 'Enable tilt to move the pile with your phone.' }), b);
    } else if (cap && this.tilt.sensor) side.append(h('p', { class: 'pk-help on', text: 'Tilt your phone. Upside down empties the bag.' }));
    else if (cap) side.append(h('p', { class: 'pk-help', text: pc ? 'Q / E turn gravity · R resets · or drag the dial' : (this.tilt.noSensor ? `${this.tilt.noSensor}` : 'Drag the dial to turn gravity.') }));
    else side.append(h('p', { class: 'pk-help', text: 'Everyone can grab. Only the captain tilts.' }));
    // what scores
    const list = h('div', { class: 'pk-list' }, ...(this.defs || []).filter((d) => d.value > 0).map((d) => h('span', { class: 'pk-chip', 'data-i': String(d.i) }, h('span', { class: 'pc-n', text: d.name }), h('span', { class: 'pc-v', text: String(d.value) }))), h('span', { class: 'pk-chip junk', text: 'Junk = 0' }));
    e.panel.replaceChildren(h('div', { class: 'pk-row' }, dial, h('div', { class: 'pk-col' }, capLine, side)), list);
    e.dial = dial;
    e.capLine = capLine;
    e.list = list;
    this.updateHud();
    requestAnimationFrame(() => this.fitCamera());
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
      pid = ev.pointerId;
      try {
        dial.setPointerCapture(pid);
      } catch {}
      dial.classList.add('held');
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
    setText(t.querySelector('.pt-big'), big);
    setText(t.querySelector('.pt-sub'), sub || '');
    t.className = `pk-toast on ${kind || ''}`;
    clearTimeout(this.toastT);
    this.toastT = setTimeout(() => {
      if (this.hud?.toast === t) t.className = `pk-toast ${kind || ''}`;
    }, 1500);
  }

  updateHud() {
    const e = this.hud;
    if (!e) return;
    const s = this.app.s;
    if (s.myDeal) {
      setText(e.deal, this.dealPortrait ? `Secret deal: pack the portrait YOURSELF (gold ring) · +${s.myDeal.reward}` : `Secret deal: ${s.myDeal.text}`);
      e.deal.style.display = '';
    } else e.deal.style.display = 'none';
    e.hud.classList.toggle('has-deal', Boolean(s.myDeal));
    const t = this.snap?.team;
    setText(e.val, `PACKED ${t ? t.val.toLocaleString('en-US') : 0}${t?.lost ? ` · ${t.lost} LOST` : ''}`);
    e.val.classList.toggle('lime', Boolean(t && t.val > 0));
    // checklist
    if (e.list && t) {
      for (const chip of e.list.querySelectorAll('.pk-chip[data-i]')) {
        const v = this.items.get(Number(chip.dataset.i));
        chip.classList.toggle('ok', Boolean(v?.packed));
        chip.classList.toggle('lost', Boolean(v?.lost));
      }
    }
    // standings
    const board = this.snap?.board;
    if (board && this.teams.length) {
      const rows = board.map(([key, score, n], i) => ({ key, score, n, ids: this.teams[i] || [] })).sort((a, b) => b.score - a.score);
      const myRank = rows.findIndex((r) => r.ids.includes(this.me)) + 1;
      setText(e.place, rows.length > 1 ? `${ordinal(myRank)} of ${rows.length}` : 'Solo');
      e.board.replaceChildren(h('p', { class: 'pb-head', text: 'Teams' }), ...rows.map((r) => h('p', { class: 'pb-row' + (r.ids.includes(this.me) ? ' me' : '') }, h('span', { text: r.ids.map((id) => this.app.name(id)).join(' & ') }), h('b', { text: r.score.toLocaleString('en-US') }))));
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
    // keyboard tilt for PC captains (same rate limit as everyone)
    if (this.tilt.keys && this.amCaptain()) this.setTilt(this.tilt.target + this.tilt.keys * 1.8 * dt);
    let anyPacked = false;
    for (const v of this.items.values()) {
      if (!v.init) continue;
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
    // the bag's lining breathes lime while anything is packed
    this.lining.emissiveIntensity += ((anyPacked ? 0.1 + Math.sin(now / 300) * 0.03 : 0) - this.lining.emissiveIntensity) * Math.min(1, dt * 4);
    this.drawHands(t);
    for (const ch of this.crew.values()) ch.update(dt);
    this.sc.labels.update(this.sc.camera);
    this.frameHud(t);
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
    // gravity dial + captain line
    if (e.dial && t) {
      const ang = t.ang;
      e.dial.style.setProperty('--a', `${(ang * 180) / Math.PI}deg`);
      e.dial.style.setProperty('--g', `${(this.tilt.target * 180) / Math.PI}deg`);
      e.dial.classList.toggle('flipped', Math.abs(ang) > 2.2);
      const secs = Math.max(0, Math.ceil((t.capEnd - gt) / 1000));
      const capName = t.cap === this.me ? 'YOU' : this.app.name(t.cap);
      const txt = t.hand ? `HANDING OVER…` : `${t.cap === this.me ? 'YOU ARE' : `${capName} IS`} TILT CAPTAIN · ${secs}s`;
      if (e.capLine.textContent !== txt) e.capLine.textContent = txt;
      if ((t.cap === this.me) !== e.capLine.classList.contains('me')) this.renderPanel();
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
    this.dropMine();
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

// ───── how-to practice: a real little pile, the same grab and tilt ─────
export function packPractice(app) {
  const { Engine, Bodies, Composite, Body, Constraint } = Matter;
  const Wd = 240;
  const Hd = 190;
  const canvas = h('canvas', { class: 'pp-canvas', width: Wd * 2, height: Hd * 2 });
  const prompt = h('p', { class: 'sp-prompt' });
  const dial = h('div', { class: 'pk-dial live small' }, h('span', { class: 'pd-ring' }), h('span', { class: 'pd-needle' }, h('span', { class: 'pd-tip' })), h('span', { class: 'pd-hub' }));
  const line = h('p', { class: 'pp-line' });
  const el = h('div', { class: 'practice pk-practice' }, h('p', { class: 'eyebrow', text: 'Try it: grab, carry, tilt' }), prompt, h('div', { class: 'pp-row' }, canvas, dial), line);
  const engine = Engine.create();
  engine.gravity.scale = 0.001;
  const st = { isStatic: true };
  const bag = { x0: 14, x1: 112, y0: 46, y1: 100 };
  Composite.add(engine.world, [
    Bodies.rectangle(Wd / 2, Hd + 10, Wd + 40, 20, st),
    Bodies.rectangle(Wd / 2, -10, Wd + 40, 20, st),
    Bodies.rectangle(-10, Hd / 2, 20, Hd + 40, st),
    Bodies.rectangle(Wd + 10, Hd / 2, 20, Hd + 40, st),
    Bodies.rectangle((bag.x0 + bag.x1) / 2, bag.y1 + 4, bag.x1 - bag.x0 + 16, 8, st),
    Bodies.rectangle(bag.x0 - 4, (bag.y0 + bag.y1) / 2 + 4, 8, bag.y1 - bag.y0 + 8, st),
    Bodies.rectangle(bag.x1 + 4, (bag.y0 + bag.y1) / 2 + 4, 8, bag.y1 - bag.y0 + 8, st),
  ]);
  const water = Bodies.rectangle(160, 160, 18, 38, { density: 0.0016, friction: 0.6, chamfer: { radius: 4 } });
  const ball = Bodies.circle(200, 170, 15, { density: 0.006, friction: 0.3 });
  const box = Bodies.rectangle(120, 170, 44, 30, { density: 0.0018, friction: 0.6, chamfer: { radius: 4 } });
  Composite.add(engine.world, [water, ball, box]);
  const bodies = [
    { b: water, fill: '#7FD4FF', label: 'WATER' },
    { b: box, fill: '#3B3566', label: 'FOG' },
    { b: ball, fill: '#3A1E9E', label: '' },
  ];
  let grab = null;
  let angle = 0;
  let packed = false;
  let flipped = false;
  let packedSince = null;
  const toLocal = (e) => {
    const r = canvas.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * Wd, y: ((e.clientY - r.top) / r.height) * Hd };
  };
  canvas.addEventListener('pointerdown', (e) => {
    const p = toLocal(e);
    const hit = Matter.Query.point(bodies.map((x) => x.b), p)[0] || bodies.map((x) => x.b).find((b) => Math.hypot(b.position.x - p.x, b.position.y - p.y) < 26);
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
  const let_go = () => {
    if (!grab) return;
    Composite.remove(engine.world, grab);
    grab = null;
  };
  for (const k of ['pointerup', 'pointercancel', 'lostpointercapture']) canvas.addEventListener(k, let_go);
  // the practice dial (and a real phone tilt, if allowed) turns gravity
  let dpid = null;
  dial.addEventListener('pointerdown', (e) => {
    dpid = e.pointerId;
    try {
      dial.setPointerCapture(dpid);
    } catch {}
    turn(e);
  });
  const turn = (e) => {
    if (e.pointerId !== dpid) return;
    const r = dial.getBoundingClientRect();
    angle = Math.atan2(e.clientX - (r.left + r.width / 2), e.clientY - (r.top + r.height / 2));
  };
  dial.addEventListener('pointermove', turn);
  for (const k of ['pointerup', 'pointercancel']) dial.addEventListener(k, () => (dpid = null));
  const motion = (e) => {
    const g = e.accelerationIncludingGravity;
    if (!g) return;
    const a = tiltAngleFromMotion(g.x, g.y, screen.orientation?.angle ?? 0);
    if (a != null && dpid == null) angle = a;
  };
  window.addEventListener('devicemotion', motion);
  const keys = (e) => {
    if (['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)) return;
    if (e.key === 'q' || e.key === 'Q') angle -= 0.35;
    else if (e.key === 'e' || e.key === 'E') angle += 0.35;
    else if (e.key === 'r' || e.key === 'R') angle = 0;
  };
  window.addEventListener('keydown', keys);
  const ctx = canvas.getContext('2d');
  const paint = () => {
    const pc = app.device === 'pc';
    if (!packed) prompt.textContent = pc ? 'Drag the WATER into the suitcase.' : 'Hold the WATER and drag it into the suitcase.';
    else if (!flipped) prompt.textContent = pc ? 'Now press E until it is upside down.' : 'Now turn your phone upside down. (Or spin the dial.)';
    else prompt.textContent = 'That is the game. Pack the useful stuff. Mind the chutes.';
  };
  paint();
  const off = onFrame((dt) => {
    engine.gravity.x = Math.sin(angle);
    engine.gravity.y = Math.cos(angle);
    Engine.update(engine, Math.min(33, dt * 1000));
    const p = water.position;
    const inside = p.x > bag.x0 && p.x < bag.x1 && p.y > bag.y0 && p.y < bag.y1 && !grab;
    if (inside && water.speed < 1) {
      packedSince ??= performance.now();
      if (!packed && performance.now() - packedSince > 600) {
        packed = true;
        sfx.ding();
        app.stage.express(app.s.you, 'happy', 0.8);
        paint();
      }
    } else packedSince = null;
    if (packed && !flipped && Math.abs(wrapAngle(angle)) > 2.5) {
      flipped = true;
      line.textContent = 'The producers appreciate your willingness to follow terrible instructions.';
      sfx.boing?.();
      paint();
    }
    dial.style.setProperty('--a', `${(angle * 180) / Math.PI}deg`);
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
    for (const { b, fill, label } of bodies) {
      ctx.save();
      ctx.translate(b.position.x, b.position.y);
      ctx.rotate(b.angle);
      ctx.fillStyle = fill;
      if (b.circleRadius) {
        ctx.beginPath();
        ctx.arc(0, 0, b.circleRadius, 0, Math.PI * 2);
        ctx.fill();
      } else {
        const w = b.bounds.max.x - b.bounds.min.x;
        const vs = b.vertices.map((v) => ({ x: v.x - b.position.x, y: v.y - b.position.y }));
        ctx.rotate(-b.angle);
        ctx.beginPath();
        vs.forEach((v, i) => (i ? ctx.lineTo(v.x, v.y) : ctx.moveTo(v.x, v.y)));
        ctx.closePath();
        ctx.fill();
        void w;
      }
      if (label) {
        ctx.fillStyle = '#FFF4E0';
        ctx.font = '9px "Lilita One", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(label, 0, 3);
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
  });
  return {
    el,
    dispose() {
      off();
      window.removeEventListener('devicemotion', motion);
      window.removeEventListener('keydown', keys);
      Engine.clear(engine);
    },
  };
}

