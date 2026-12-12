// Shared geometry/material caches so a room of twelve contestants and a pile
// of props doesn't allocate thousands of GPU buffers.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const geoCache = new Map();
const matCache = new Map();

export const PALETTE = {
  night: '#120B33',
  ink: '#1B1147',
  violet: '#4B22C9',
  cobalt: '#2E3FE0',
  cream: '#FFF4E0',
  coral: '#FF6B57',
  lime: '#C5F23A',
  gold: '#FFC23D',
  sky: '#47B5FF',
  pink: '#FF8FB8',
};

function cached(key, make) {
  let g = geoCache.get(key);
  if (!g) {
    g = make();
    geoCache.set(key, g);
  }
  return g;
}

export const G = {
  sphere: (seg = 28) => cached('s' + seg, () => new THREE.SphereGeometry(1, seg, Math.round(seg * 0.75))),
  hemi: () => cached('hemi', () => new THREE.SphereGeometry(1, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2)),
  capsule: (r, len, seg = 12) => cached(`c${r}_${len}_${seg}`, () => new THREE.CapsuleGeometry(r, len, 6, seg)),
  cyl: (rt, rb, h, seg = 24) => cached(`y${rt}_${rb}_${h}_${seg}`, () => new THREE.CylinderGeometry(rt, rb, h, seg)),
  cone: (r, h, seg = 16) => cached(`k${r}_${h}_${seg}`, () => new THREE.ConeGeometry(r, h, seg)),
  torus: (r, t, arc = Math.PI * 2, seg = 24) => cached(`t${r}_${t}_${arc.toFixed(3)}_${seg}`, () => new THREE.TorusGeometry(r, t, 10, seg, arc)),
  rbox: (w, h, d, r = 0.06) => cached(`b${w}_${h}_${d}_${r}`, () => new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2, h / 2, d / 2))),
  box: (w, h, d) => cached(`x${w}_${h}_${d}`, () => new THREE.BoxGeometry(w, h, d)),
  plane: (w, h) => cached(`p${w}_${h}`, () => new THREE.PlaneGeometry(w, h)),
  circle: (r, seg = 32) => cached(`o${r}_${seg}`, () => new THREE.CircleGeometry(r, seg)),
};

/** Toy plastic by default; pass {rough, metal, emissive} for variants. */
export function M(color, opts = {}) {
  const key = `${color}|${opts.rough ?? 0.48}|${opts.metal ?? 0}|${opts.emissive ?? ''}|${opts.ei ?? 0}|${opts.opacity ?? 1}|${opts.flat ?? 0}`;
  let m = matCache.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({
      color,
      roughness: opts.rough ?? 0.48,
      metalness: opts.metal ?? 0,
      envMapIntensity: opts.env ?? 0.9,
    });
    if (opts.emissive) {
      m.emissive = new THREE.Color(opts.emissive);
      m.emissiveIntensity = opts.ei ?? 1;
    }
    if (opts.opacity != null && opts.opacity < 1) {
      m.transparent = true;
      m.opacity = opts.opacity;
      m.depthWrite = false;
    }
    if (opts.flat) m.flatShading = true;
    matCache.set(key, m);
  }
  return m;
}

export function basic(color, opts = {}) {
  const key = `basic|${color}|${opts.opacity ?? 1}|${opts.add ? 1 : 0}`;
  let m = matCache.get(key);
  if (!m) {
    const transparent = Boolean((opts.opacity ?? 1) < 1 || opts.add);
    m = new THREE.MeshBasicMaterial({ color, transparent, opacity: opts.opacity ?? 1, depthWrite: !transparent });
    if (opts.add) m.blending = THREE.AdditiveBlending;
    matCache.set(key, m);
  }
  return m;
}

export function mesh(geo, mat, { x = 0, y = 0, z = 0, sx = 1, sy, sz, rx = 0, ry = 0, rz = 0, cast = false, recv = false } = {}) {
  const o = new THREE.Mesh(geo, mat);
  o.position.set(x, y, z);
  o.scale.set(sx, sy ?? sx, sz ?? sx);
  o.rotation.set(rx, ry, rz);
  o.castShadow = cast;
  o.receiveShadow = recv;
  return o;
}

let shadowTex = null;
export function blobShadowTexture() {
  if (shadowTex) return shadowTex;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(64, 64, 4, 64, 64, 62);
  grd.addColorStop(0, 'rgba(10,4,40,0.55)');
  grd.addColorStop(0.55, 'rgba(10,4,40,0.28)');
  grd.addColorStop(1, 'rgba(10,4,40,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  shadowTex = new THREE.CanvasTexture(c);
  shadowTex.colorSpace = THREE.SRGBColorSpace;
  return shadowTex;
}

let shadowMat = null;
export function blobShadow(size = 1) {
  if (!shadowMat) shadowMat = new THREE.MeshBasicMaterial({ map: blobShadowTexture(), transparent: true, depthWrite: false });
  const m = new THREE.Mesh(G.plane(1, 1), shadowMat);
  m.rotation.x = -Math.PI / 2;
  m.scale.set(size, size, 1);
  m.position.y = 0.012;
  m.renderOrder = -1;
  return m;
}

/** Canvas texture helper for signs and labels in-world. */
export function canvasTexture(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export function shade(hex, amt) {
  const c = new THREE.Color(hex);
  const hsl = {};
  c.getHSL(hsl);
  c.setHSL(hsl.h, hsl.s, Math.max(0, Math.min(1, hsl.l + amt)));
  return '#' + c.getHexString();
}
