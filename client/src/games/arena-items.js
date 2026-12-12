// Arena item models. Every blueprint shape is a small sculpted toy built from
// shared primitives, held at the origin and extending along +Y (the hand
// socket points +Y out of the fist). A model-designed "custom" item is
// assembled from its validated primitive parts. Nothing here executes text.
import * as THREE from 'three';
import { G, M, mesh, canvasTexture } from '../render/kit.js';

const SIZE = [0.7, 0.85, 1, 1.18, 1.42];
const INK = '#1B1147';

function mat(c, o = {}) {
  return M(c, { rough: 0.42, ...o });
}

function glowMat(c) {
  return M(c, { rough: 0.3, emissive: c, ei: 0.9 });
}

function starShape(r1, r2, n = 5) {
  const s = new THREE.Shape();
  for (let i = 0; i < n * 2; i++) {
    const a = (i / (n * 2)) * Math.PI * 2 + Math.PI / 2;
    const r = i % 2 ? r2 : r1;
    if (i === 0) s.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else s.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  return s;
}
const starGeoCache = new Map();
function starGeo(r1, r2) {
  const k = `${r1}_${r2}`;
  if (!starGeoCache.has(k)) starGeoCache.set(k, new THREE.ExtrudeGeometry(starShape(r1, r2), { depth: 0.03, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.012, bevelSegments: 2 }));
  return starGeoCache.get(k);
}

function eyes(g, x, y, z, r = 0.022, angry = false) {
  for (const s of [-1, 1]) {
    g.add(mesh(G.sphere(12), mat('#FFFFFF', { rough: 0.2 }), { x: x + s * r * 1.6, y, z, sx: r * 1.15 }));
    g.add(mesh(G.sphere(10), mat(INK, { rough: 0.2 }), { x: x + s * r * 1.6, y, z: z + r * 0.75, sx: r * 0.6 }));
    if (angry) g.add(mesh(G.box(r * 2.2, r * 0.5, r * 0.5), mat(INK), { x: x + s * r * 1.6, y: y + r * 1.25, z: z + r * 0.4, rz: s * 0.55 }));
  }
}

// ───── archetypes ─────
const SHAPES = {
  pan(p) {
    const g = new THREE.Group();
    g.add(mesh(G.cyl(0.026, 0.03, 0.34, 12), mat(p[1], { rough: 0.6 }), { y: 0.17 }));
    g.add(mesh(G.cyl(0.2, 0.17, 0.05, 32), mat(p[0], { rough: 0.32, metal: 0.55 }), { y: 0.52, rx: Math.PI / 2 }));
    g.add(mesh(G.torus(0.19, 0.022, Math.PI * 2, 32), mat(p[0], { rough: 0.32, metal: 0.55 }), { y: 0.52, z: 0.024 }));
    g.add(mesh(G.circle(0.155, 28), mat(p[2], { rough: 0.25, metal: 0.4 }), { y: 0.52, z: 0.027 }));
    return g;
  },
  sword(p, bp) {
    const g = new THREE.Group();
    g.add(mesh(G.cyl(0.025, 0.025, 0.15, 10), mat(p[1], { rough: 0.7 }), { y: 0.06 }));
    g.add(mesh(G.sphere(12), mat(p[2], { metal: 0.5, rough: 0.3 }), { y: -0.03, sx: 0.035 }));
    g.add(mesh(G.rbox(0.24, 0.035, 0.05, 0.015), mat(p[2], { metal: 0.5, rough: 0.3 }), { y: 0.15 }));
    const blade = bp.glow ? glowMat(p[0]) : mat(p[0], { metal: 0.65, rough: 0.2 });
    g.add(mesh(G.rbox(0.07, 0.58, 0.018, 0.008), blade, { y: 0.46 }));
    g.add(mesh(G.cone(0.05, 0.1, 4), blade, { y: 0.8, sz: 0.25, ry: Math.PI / 4 }));
    return g;
  },
  bat(p) {
    const g = new THREE.Group();
    g.add(mesh(G.cyl(0.072, 0.03, 0.7, 16), mat(p[0], { rough: 0.55 }), { y: 0.36 }));
    g.add(mesh(G.sphere(16), mat(p[0], { rough: 0.55 }), { y: 0.71, sx: 0.072, sy: 0.04 }));
    g.add(mesh(G.cyl(0.034, 0.034, 0.12, 12), mat(p[2], { rough: 0.8 }), { y: 0.04 }));
    g.add(mesh(G.torus(0.074, 0.008, Math.PI * 2, 20), mat(p[1]), { y: 0.55, rx: Math.PI / 2 }));
    return g;
  },
  hammer(p) {
    const g = new THREE.Group();
    g.add(mesh(G.cyl(0.026, 0.03, 0.52, 12), mat(p[1], { rough: 0.6 }), { y: 0.26 }));
    g.add(mesh(G.rbox(0.3, 0.15, 0.15, 0.03), mat(p[0], { metal: 0.45, rough: 0.35 }), { y: 0.56 }));
    g.add(mesh(G.cyl(0.08, 0.08, 0.04, 20), mat(p[2], { metal: 0.5 }), { x: 0.16, y: 0.56, rz: Math.PI / 2 }));
    g.add(mesh(G.cyl(0.08, 0.08, 0.04, 20), mat(p[2], { metal: 0.5 }), { x: -0.16, y: 0.56, rz: Math.PI / 2 }));
    return g;
  },
  roll(p) {
    const g = new THREE.Group();
    g.add(mesh(G.cyl(0.11, 0.11, 0.15, 24), mat(p[0], { rough: 0.85 }), { y: 0.14, rz: Math.PI / 2 }));
    g.add(mesh(G.cyl(0.035, 0.035, 0.152, 16), mat('#C9B48A', { rough: 0.9 }), { y: 0.14, rz: Math.PI / 2 }));
    const tail = mesh(G.plane(0.14, 0.32), new THREE.MeshStandardMaterial({ color: p[0], roughness: 0.9, side: THREE.DoubleSide }), { y: 0.0, z: 0.1, rx: 0.4 });
    g.add(tail);
    g.add(mesh(G.torus(0.111, 0.006, Math.PI * 2, 24), mat(p[2]), { y: 0.14, ry: Math.PI / 2 }));
    return g;
  },
  goose(p, bp) {
    const g = new THREE.Group();
    g.add(mesh(G.sphere(20), mat(p[0], { rough: 0.6 }), { y: 0.13, sx: 0.13, sy: 0.11, sz: 0.17 }));
    g.add(mesh(G.cone(0.07, 0.12, 12), mat(p[0], { rough: 0.6 }), { y: 0.16, z: -0.17, rx: -1.9 }));
    g.add(mesh(G.cyl(0.032, 0.04, 0.22, 12), mat(p[0], { rough: 0.6 }), { y: 0.3, z: 0.1, rx: 0.25 }));
    const head = new THREE.Group();
    head.position.set(0, 0.42, 0.14);
    head.add(mesh(G.sphere(16), mat(p[0], { rough: 0.6 }), { sx: 0.06, sy: 0.055, sz: 0.07 }));
    head.add(mesh(G.cone(0.03, 0.09, 10), mat(p[2], { rough: 0.4 }), { z: 0.08, rx: Math.PI / 2, sz: 0.6 }));
    eyes(head, 0, 0.018, 0.045, 0.014, bp.angry !== false);
    g.add(head);
    g.add(mesh(G.sphere(14), mat(p[1], { rough: 0.6 }), { y: 0.2, z: 0.12, sx: 0.06, sy: 0.04, sz: 0.04 }));
    return g;
  },
  creature(p, bp) {
    const g = new THREE.Group();
    g.add(mesh(G.sphere(20), mat(p[0], { rough: 0.6 }), { y: 0.15, sx: 0.13, sy: 0.11, sz: 0.17 }));
    g.add(mesh(G.sphere(18), mat(p[0], { rough: 0.6 }), { y: 0.25, z: 0.15, sx: 0.1 }));
    g.add(mesh(G.sphere(12), mat(p[2], { rough: 0.6 }), { y: 0.22, z: 0.24, sx: 0.045, sy: 0.035, sz: 0.035 }));
    for (const s of [-1, 1]) {
      g.add(mesh(G.cone(0.035, 0.07, 10), mat(p[1], { rough: 0.6 }), { x: s * 0.06, y: 0.35, z: 0.13, rz: -s * 0.3 }));
      for (const z of [-0.09, 0.09]) g.add(mesh(G.cyl(0.024, 0.02, 0.09, 8), mat(p[1], { rough: 0.6 }), { x: s * 0.07, y: 0.05, z }));
    }
    g.add(mesh(G.cyl(0.015, 0.025, 0.14, 8), mat(p[1], { rough: 0.6 }), { y: 0.2, z: -0.18, rx: -0.9 }));
    eyes(g, 0, 0.28, 0.23, 0.018, bp.angry);
    return g;
  },
  bees(p) {
    const g = new THREE.Group();
    g.userData.spin = 4;
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      const b = new THREE.Group();
      b.position.set(Math.cos(a) * 0.17, 0.2 + Math.sin(i * 2.1) * 0.08, Math.sin(a) * 0.17);
      b.add(mesh(G.sphere(12), mat(p[0], { rough: 0.5 }), { sx: 0.045, sy: 0.038, sz: 0.06 }));
      b.add(mesh(G.torus(0.04, 0.012, Math.PI * 2, 14), mat(p[1]), { z: -0.005 }));
      for (const s of [-1, 1]) b.add(mesh(G.sphere(8), mat('#FFFFFF', { opacity: 0.7, rough: 0.2 }), { x: s * 0.035, y: 0.035, sx: 0.035, sy: 0.012, sz: 0.024 }));
      g.add(b);
    }
    return g;
  },
  cart(p) {
    // pushed in front of the character, on the floor
    const g = new THREE.Group();
    const wire = mat(p[0], { metal: 0.6, rough: 0.3 });
    const W = 0.56;
    const D = 0.46;
    const H = 0.34;
    const y0 = 0.22;
    for (const x of [-W / 2, W / 2]) for (const z of [-D / 2, D / 2]) g.add(mesh(G.cyl(0.012, 0.012, H, 6), wire, { x, y: y0 + H / 2, z }));
    for (const y of [y0, y0 + H * 0.5, y0 + H]) {
      g.add(mesh(G.box(W, 0.014, 0.014), wire, { y, z: D / 2 }));
      g.add(mesh(G.box(W, 0.014, 0.014), wire, { y, z: -D / 2 }));
      g.add(mesh(G.box(0.014, 0.014, D), wire, { x: W / 2, y }));
      g.add(mesh(G.box(0.014, 0.014, D), wire, { x: -W / 2, y }));
    }
    for (let i = 1; i < 5; i++) g.add(mesh(G.box(0.01, H, 0.01), wire, { x: -W / 2 + (W * i) / 5, y: y0 + H / 2, z: D / 2 }));
    g.add(mesh(G.box(W - 0.02, 0.02, D - 0.02), wire, { y: y0 + 0.005 }));
    g.add(mesh(G.cyl(0.022, 0.022, W + 0.1, 10), mat(p[1], { rough: 0.4 }), { y: y0 + H + 0.1, z: -D / 2 - 0.12, rz: Math.PI / 2 }));
    g.add(mesh(G.box(0.012, 0.16, 0.012), wire, { x: -W / 2, y: y0 + H + 0.03, z: -D / 2 - 0.06, rx: -0.6 }));
    g.add(mesh(G.box(0.012, 0.16, 0.012), wire, { x: W / 2, y: y0 + H + 0.03, z: -D / 2 - 0.06, rx: -0.6 }));
    for (const x of [-W / 2 + 0.05, W / 2 - 0.05]) for (const z of [-D / 2 + 0.04, D / 2 - 0.04]) {
      g.add(mesh(G.cyl(0.05, 0.05, 0.035, 14), mat(p[2], { rough: 0.6 }), { x, y: 0.05, z, rz: Math.PI / 2 }));
      g.add(mesh(G.box(0.01, 0.17, 0.01), wire, { x, y: 0.13, z }));
    }
    g.add(mesh(G.rbox(0.18, 0.08, 0.02, 0.01), mat(p[1]), { y: y0 + H * 0.75, z: D / 2 + 0.012 }));
    g.userData.ground = true;
    return g;
  },
  gauntlet(p, bp) {
    const g = new THREE.Group();
    const gold = mat(p[0], { metal: 0.55, rough: 0.28 });
    g.add(mesh(G.cyl(0.1, 0.085, 0.16, 20), gold, { y: -0.04 }));
    g.add(mesh(G.sphere(20), gold, { y: 0.1, sx: 0.12, sy: 0.11, sz: 0.09 }));
    for (let i = 0; i < 4; i++) g.add(mesh(G.capsule(0.03, 0.08, 8), gold, { x: -0.07 + i * 0.047, y: 0.23, z: 0.02, rx: 0.2 }));
    g.add(mesh(G.capsule(0.032, 0.06, 8), gold, { x: 0.12, y: 0.12, z: 0.03, rz: -0.8 }));
    const gems = [p[1], p[2], '#FF6B57', '#C5F23A', '#FF8FB8'];
    gems.forEach((c, i) => g.add(mesh(G.sphere(12), glowMat(c), { x: -0.075 + i * 0.037, y: 0.2, z: 0.06, sx: 0.02 })));
    g.add(mesh(G.sphere(16), glowMat(p[1]), { y: 0.08, z: 0.085, sx: 0.04 }));
    if (bp.glow !== false) g.userData.pulse = true;
    return g;
  },
  shield(p) {
    const g = new THREE.Group();
    g.add(mesh(G.cyl(0.27, 0.27, 0.04, 36), mat(p[0], { metal: 0.45, rough: 0.35 }), { y: 0.18, z: 0.06, rx: Math.PI / 2 }));
    g.add(mesh(G.torus(0.27, 0.025, Math.PI * 2, 36), mat(p[1], { metal: 0.4, rough: 0.35 }), { y: 0.18, z: 0.06 }));
    g.add(mesh(G.torus(0.17, 0.01, Math.PI * 2, 30), mat(p[1], { metal: 0.4, rough: 0.35 }), { y: 0.18, z: 0.083 }));
    g.add(mesh(G.sphere(14), mat(p[2], { metal: 0.3 }), { y: 0.18, z: 0.09, sx: 0.06, sz: 0.035 }));
    return g;
  },
  umbrella(p) {
    const g = new THREE.Group();
    g.add(mesh(G.cyl(0.014, 0.014, 0.82, 8), mat(INK), { y: 0.4 }));
    g.add(mesh(G.torus(0.05, 0.014, Math.PI, 12), mat(p[2]), { x: 0.05, y: -0.0, rz: Math.PI }));
    g.add(mesh(G.cone(0.36, 0.18, 8), mat(p[0], { rough: 0.5 }), { y: 0.74 }));
    for (let i = 0; i < 8; i += 2) g.add(mesh(G.box(0.012, 0.012, 0.36), mat(p[1]), { y: 0.67, ry: (i / 8) * Math.PI * 2 + Math.PI / 8, rx: 0.42 }));
    g.add(mesh(G.sphere(8), mat(p[2]), { y: 0.84, sx: 0.025 }));
    return g;
  },
  ball(p) {
    const g = new THREE.Group();
    g.add(mesh(G.sphere(24), mat(p[0], { rough: 0.35 }), { y: 0.13, sx: 0.13 }));
    g.add(mesh(G.torus(0.131, 0.012, Math.PI * 2, 28), mat(p[1]), { y: 0.13, rx: 0.4 }));
    g.add(mesh(G.sphere(8), mat('#FFFFFF', { rough: 0.1 }), { x: -0.05, y: 0.19, z: 0.08, sx: 0.025 }));
    return g;
  },
  wand(p, bp) {
    const g = new THREE.Group();
    g.add(mesh(G.cyl(0.016, 0.02, 0.5, 10), mat(p[1], { rough: 0.5 }), { y: 0.25 }));
    const star = new THREE.Mesh(starGeo(0.1, 0.045), glowMat(p[2]));
    star.position.set(0, 0.58, -0.015);
    g.add(star);
    g.add(mesh(G.sphere(12), glowMat(p[0]), { y: 0.58, sx: 0.03 }));
    g.userData.twinkle = star;
    if (bp.effect === 'ice') g.add(mesh(G.cone(0.04, 0.16, 6), mat('#BDEBFF', { rough: 0.1, opacity: 0.8 }), { y: 0.7 }));
    return g;
  },
  pillow(p) {
    const g = new THREE.Group();
    g.add(mesh(G.rbox(0.36, 0.26, 0.11, 0.05), mat(p[0], { rough: 0.85 }), { y: 0.2 }));
    for (const x of [-0.18, 0.18]) for (const y of [0.07, 0.33]) g.add(mesh(G.sphere(8), mat(p[1], { rough: 0.85 }), { x, y, sx: 0.03 }));
    g.add(mesh(G.torus(0.05, 0.012, Math.PI * 2, 16), mat(p[2]), { y: 0.2, z: 0.056 }));
    return g;
  },
  fish(p) {
    const g = new THREE.Group();
    g.add(mesh(G.sphere(20), mat(p[0], { rough: 0.35, metal: 0.15 }), { y: 0.36, sx: 0.08, sy: 0.24, sz: 0.11 }));
    g.add(mesh(G.cone(0.1, 0.13, 4), mat(p[1], { rough: 0.4 }), { y: 0.09, rx: Math.PI, sx: 0.25 }));
    g.add(mesh(G.cone(0.05, 0.1, 4), mat(p[1], { rough: 0.4 }), { y: 0.42, z: -0.11, rx: -0.6, sx: 0.2 }));
    for (const s of [-1, 1]) {
      g.add(mesh(G.sphere(10), mat('#FFFFFF', { rough: 0.2 }), { x: s * 0.07, y: 0.5, z: 0.04, sx: 0.025 }));
      g.add(mesh(G.sphere(8), mat(INK, { rough: 0.2 }), { x: s * 0.085, y: 0.5, z: 0.05, sx: 0.013 }));
    }
    g.add(mesh(G.torus(0.025, 0.008, Math.PI, 10), mat(INK), { y: 0.57, z: 0.08, rx: -0.3 }));
    return g;
  },
  blaster(p, bp) {
    const g = new THREE.Group();
    g.add(mesh(G.rbox(0.09, 0.08, 0.16, 0.025), mat(p[1], { rough: 0.4 }), { y: 0.0, z: -0.02, rx: 0.3 }));
    g.add(mesh(G.rbox(0.11, 0.34, 0.12, 0.04), mat(p[0], { rough: 0.35 }), { y: 0.2 }));
    g.add(mesh(G.cyl(0.07, 0.07, 0.2, 18), mat(p[1], { rough: 0.2, opacity: 0.85 }), { y: 0.2, z: -0.1 }));
    g.add(mesh(G.cyl(0.026, 0.03, 0.14, 12), mat(p[2], { rough: 0.3 }), { y: 0.42 }));
    g.add(mesh(G.torus(0.03, 0.01, Math.PI * 2, 12), mat(p[2]), { y: 0.49, rx: Math.PI / 2 }));
    if (bp.effect === 'heat') g.add(mesh(G.cone(0.04, 0.09, 10), glowMat('#FFC23D'), { y: 0.54 }));
    return g;
  },
  broom(p) {
    const g = new THREE.Group();
    g.add(mesh(G.cyl(0.02, 0.02, 0.82, 10), mat(p[0], { rough: 0.6 }), { y: 0.36 }));
    g.add(mesh(G.cyl(0.04, 0.13, 0.24, 14), mat(p[1], { rough: 0.95 }), { y: 0.88 }));
    g.add(mesh(G.torus(0.05, 0.012, Math.PI * 2, 14), mat(p[2]), { y: 0.77, rx: Math.PI / 2 }));
    return g;
  },
  guitar(p) {
    const g = new THREE.Group();
    g.add(mesh(G.rbox(0.05, 0.4, 0.03, 0.01), mat(p[1], { rough: 0.5 }), { y: 0.2 }));
    g.add(mesh(G.rbox(0.07, 0.08, 0.03, 0.01), mat(p[1], { rough: 0.5 }), { y: -0.02 }));
    g.add(mesh(G.sphere(20), mat(p[0], { rough: 0.35 }), { y: 0.48, sx: 0.15, sy: 0.12, sz: 0.05 }));
    g.add(mesh(G.sphere(20), mat(p[0], { rough: 0.35 }), { y: 0.64, sx: 0.12, sy: 0.1, sz: 0.05 }));
    g.add(mesh(G.circle(0.04, 20), mat(INK), { y: 0.56, z: 0.051 }));
    g.add(mesh(G.box(0.06, 0.012, 0.01), mat(p[2]), { y: 0.44, z: 0.055 }));
    return g;
  },
  pie(p) {
    const g = new THREE.Group();
    g.add(mesh(G.cyl(0.16, 0.12, 0.05, 28), mat(p[1], { rough: 0.6 }), { y: 0.1 }));
    g.add(mesh(G.hemi(), mat(p[0], { rough: 0.7 }), { y: 0.125, sx: 0.15, sy: 0.08, sz: 0.15 }));
    g.add(mesh(G.sphere(12), mat(p[2], { rough: 0.25 }), { y: 0.21, sx: 0.035 }));
    return g;
  },
  banana(p) {
    const g = new THREE.Group();
    g.add(mesh(G.torus(0.22, 0.045, 1.6, 18), mat(p[0], { rough: 0.5 }), { x: -0.2, y: 0.12, rz: -0.5 }));
    g.add(mesh(G.cone(0.02, 0.05, 8), mat(p[1]), { x: -0.08, y: 0.0, rz: 2.2 }));
    return g;
  },
  magnet(p) {
    const g = new THREE.Group();
    // a horseshoe magnet opening toward the target
    g.add(mesh(G.cyl(0.024, 0.024, 0.18, 10), mat(INK), { y: 0.08 }));
    g.add(mesh(G.torus(0.13, 0.055, Math.PI, 20), mat(p[0], { rough: 0.35 }), { y: 0.3, rz: Math.PI }));
    for (const s of [-1, 1]) g.add(mesh(G.rbox(0.115, 0.1, 0.115, 0.02), mat(p[1], { metal: 0.6, rough: 0.25 }), { x: s * 0.13, y: 0.35 }));
    return g;
  },
  horn(p) {
    const g = new THREE.Group();
    g.add(mesh(G.cyl(0.05, 0.05, 0.16, 16), mat(p[2], { rough: 0.4 }), { y: 0.06 }));
    g.add(mesh(G.cyl(0.025, 0.025, 0.2, 10), mat(p[1], { metal: 0.6, rough: 0.3 }), { y: 0.22 }));
    g.add(mesh(G.cyl(0.17, 0.03, 0.26, 24, 1), mat(p[0], { metal: 0.6, rough: 0.25 }), { y: 0.44 }));
    g.add(mesh(G.torus(0.17, 0.015, Math.PI * 2, 24), mat(p[0], { metal: 0.6, rough: 0.25 }), { y: 0.57, rx: Math.PI / 2 }));
    return g;
  },
  noodle(p) {
    const g = new THREE.Group();
    const m = mat(p[0], { rough: 0.8 });
    g.add(mesh(G.cyl(0.055, 0.055, 0.36, 12), m, { y: 0.18 }));
    g.add(mesh(G.cyl(0.055, 0.055, 0.36, 12), m, { y: 0.52, z: 0.03, rx: 0.15 }));
    g.add(mesh(G.cyl(0.055, 0.055, 0.32, 12), m, { y: 0.84, z: 0.1, rx: 0.32 }));
    g.add(mesh(G.cyl(0.02, 0.02, 1.0, 8), mat(p[1]), { y: 0.5, z: 0.04, rx: 0.16 }));
    return g;
  },
  book(p) {
    const g = new THREE.Group();
    g.add(mesh(G.rbox(0.26, 0.32, 0.07, 0.012), mat(p[0], { rough: 0.6 }), { y: 0.18 }));
    g.add(mesh(G.box(0.24, 0.3, 0.06), mat(p[1], { rough: 0.9 }), { x: 0.012, y: 0.18 }));
    g.add(mesh(G.box(0.12, 0.03, 0.002), mat(p[2]), { y: 0.25, z: 0.036 }));
    return g;
  },
  boot(p) {
    const g = new THREE.Group();
    g.add(mesh(G.rbox(0.13, 0.22, 0.13, 0.04), mat(p[0], { rough: 0.6 }), { y: 0.14 }));
    g.add(mesh(G.rbox(0.14, 0.1, 0.26, 0.05), mat(p[0], { rough: 0.6 }), { y: 0.3, z: 0.06 }));
    g.add(mesh(G.rbox(0.15, 0.03, 0.28, 0.012), mat(p[2], { rough: 0.8 }), { y: 0.36, z: 0.06 }));
    g.add(mesh(G.box(0.1, 0.012, 0.012), mat(p[1]), { y: 0.16, z: 0.066 }));
    g.add(mesh(G.box(0.1, 0.012, 0.012), mat(p[1]), { y: 0.11, z: 0.066 }));
    return g;
  },
  baguette(p) {
    const g = new THREE.Group();
    g.add(mesh(G.capsule(0.055, 0.7, 12), mat(p[0], { rough: 0.75 }), { y: 0.38 }));
    for (let i = 0; i < 4; i++) g.add(mesh(G.box(0.07, 0.014, 0.02), mat(p[1], { rough: 0.8 }), { y: 0.2 + i * 0.15, z: 0.048, rz: 0.6 }));
    return g;
  },
  sign(p, bp) {
    const g = new THREE.Group();
    g.add(mesh(G.cyl(0.018, 0.018, 0.62, 8), mat('#C9914F', { rough: 0.7 }), { y: 0.3 }));
    const tex = canvasTexture(256, 160, (c, w, hh) => {
      c.fillStyle = p[0];
      c.fillRect(0, 0, w, hh);
      c.strokeStyle = p[2];
      c.lineWidth = 12;
      c.strokeRect(8, 8, w - 16, hh - 16);
      c.fillStyle = INK;
      c.font = '900 40px "Lilita One", system-ui';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      const words = (bp.name || 'BONK').toUpperCase().split(' ');
      const lines = [];
      let line = '';
      for (const w2 of words) {
        if ((line + ' ' + w2).trim().length > 10 && line) {
          lines.push(line);
          line = w2;
        } else line = (line + ' ' + w2).trim();
      }
      if (line) lines.push(line);
      lines.slice(0, 3).forEach((ln, i, arr) => c.fillText(ln, w / 2, hh / 2 + (i - (arr.length - 1) / 2) * 42));
    });
    const board = new THREE.Mesh(G.rbox(0.42, 0.26, 0.03, 0.01), [mat(p[1]), mat(p[1]), mat(p[1]), mat(p[1]), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.7 }), mat(p[1])]);
    board.position.y = 0.68;
    g.add(board);
    return g;
  },
  cactus(p) {
    const g = new THREE.Group();
    g.add(mesh(G.cyl(0.06, 0.07, 0.1, 12), mat('#C0603A', { rough: 0.8 }), { y: 0.05 }));
    g.add(mesh(G.capsule(0.07, 0.42, 12), mat(p[0], { rough: 0.6 }), { y: 0.36 }));
    g.add(mesh(G.capsule(0.04, 0.12, 10), mat(p[0], { rough: 0.6 }), { x: 0.1, y: 0.42, rz: -0.5 }));
    g.add(mesh(G.capsule(0.04, 0.1, 10), mat(p[0], { rough: 0.6 }), { x: -0.1, y: 0.32, rz: 0.6 }));
    for (let i = 0; i < 10; i++) {
      const a = i * 2.4;
      g.add(mesh(G.cone(0.008, 0.04, 4), mat('#FFF4E0'), { x: Math.cos(a) * 0.072, y: 0.2 + (i % 5) * 0.08, z: Math.sin(a) * 0.072, rz: -Math.cos(a) * 1.5, rx: Math.sin(a) * 1.5 }));
    }
    g.add(mesh(G.sphere(10), mat(p[2], { rough: 0.5 }), { y: 0.63, sx: 0.04 }));
    return g;
  },
  trophy(p) {
    const g = new THREE.Group();
    const gold = mat(p[0], { metal: 0.65, rough: 0.22 });
    g.add(mesh(G.rbox(0.16, 0.06, 0.16, 0.015), mat(INK), { y: 0.03 }));
    g.add(mesh(G.cyl(0.02, 0.04, 0.16, 10), gold, { y: 0.14 }));
    g.add(mesh(G.cyl(0.13, 0.05, 0.2, 24), gold, { y: 0.32 }));
    for (const s of [-1, 1]) g.add(mesh(G.torus(0.05, 0.012, Math.PI * 2, 14), gold, { x: s * 0.13, y: 0.34, ry: Math.PI / 2 }));
    const star = new THREE.Mesh(starGeo(0.045, 0.02), M(p[2], { emissive: p[2], ei: 0.4 }));
    star.position.set(0, 0.32, 0.105);
    g.add(star);
    return g;
  },
  prop(p, bp) {
    // improvised item: a sculpted head on a grip, chosen by its name
    const g = new THREE.Group();
    let hsh = 0;
    for (const ch of bp.name || '') hsh = (hsh * 31 + ch.charCodeAt(0)) >>> 0;
    g.add(mesh(G.cyl(0.024, 0.028, 0.36, 10), mat(p[1], { rough: 0.6 }), { y: 0.18 }));
    g.add(mesh(G.torus(0.03, 0.01, Math.PI * 2, 12), mat(p[2]), { y: 0.33, rx: Math.PI / 2 }));
    const head = hsh % 6;
    const hm = bp.glow ? glowMat(p[0]) : mat(p[0], { rough: 0.35 });
    if (head === 0) g.add(mesh(G.sphere(20), hm, { y: 0.5, sx: 0.15 }));
    else if (head === 1) g.add(mesh(G.rbox(0.26, 0.22, 0.22, 0.05), hm, { y: 0.5 }));
    else if (head === 2) {
      const s = new THREE.Mesh(starGeo(0.17, 0.08), hm);
      s.position.set(0, 0.52, -0.02);
      g.add(s);
    } else if (head === 3) g.add(mesh(G.cone(0.13, 0.32, 16), hm, { y: 0.55 }));
    else if (head === 4) g.add(mesh(G.torus(0.12, 0.045, Math.PI * 2, 24), hm, { y: 0.5 }));
    else g.add(mesh(G.cyl(0.16, 0.16, 0.08, 24), hm, { y: 0.5, rx: Math.PI / 2 }));
    eyes(g, 0, 0.53, head === 5 ? 0.045 : 0.13, 0.02, bp.angry);
    return g;
  },
  custom(p, bp) {
    const g = new THREE.Group();
    for (const part of bp.parts || []) {
      const c = p[part.c] || p[0];
      const m = bp.glow && part.c === 2 ? glowMat(c) : mat(c, { rough: 0.4 });
      let o;
      switch (part.prim) {
        case 'sphere':
          o = mesh(G.sphere(18), m, { sx: part.sx / 2, sy: part.sy / 2, sz: part.sz / 2 });
          break;
        case 'cyl':
          o = mesh(G.cyl(0.5, 0.5, 1, 18), m, { sx: part.sx, sy: part.sy, sz: part.sz });
          break;
        case 'cone':
          o = mesh(G.cone(0.5, 1, 18), m, { sx: part.sx, sy: part.sy, sz: part.sz });
          break;
        case 'torus':
          o = mesh(G.torus(0.38, 0.12, Math.PI * 2, 24), m, { sx: part.sx, sy: part.sy, sz: part.sz });
          break;
        case 'disc':
          o = mesh(G.cyl(0.5, 0.5, 0.12, 24), m, { sx: part.sx, sy: part.sy, sz: part.sz });
          break;
        case 'capsule':
          o = mesh(G.capsule(0.25, 0.5, 10), m, { sx: part.sx, sy: part.sy, sz: part.sz });
          break;
        default:
          o = mesh(G.rbox(1, 1, 1, 0.08), m, { sx: part.sx, sy: part.sy, sz: part.sz });
      }
      o.position.set(part.x, part.y, part.z);
      o.rotation.set(part.rx, part.ry, part.rz);
      o.castShadow = true;
      g.add(o);
    }
    return g;
  },
};

/** The held (or pushed) model for a blueprint. */
export function buildItem(bp) {
  const make = SHAPES[bp.shape] || SHAPES.prop;
  const g = make(bp.palette, bp);
  const k = SIZE[(bp.scale || 3) - 1] ?? 1;
  g.scale.setScalar(k);
  g.traverse((o) => {
    if (o.isMesh) o.castShadow = true;
  });
  g.userData.k = k;
  return g;
}

/** What flies through the air for projectile/tether/pull/spray items. */
export function buildProjectile(bp, kind) {
  const p = bp.palette;
  if (kind === 'spray') {
    const g = new THREE.Group();
    const c = bp.effect === 'heat' ? '#FFB23D' : bp.effect === 'ice' ? '#BDEBFF' : p[0];
    g.add(mesh(G.sphere(12), glowMat(c), { sx: 0.13, sy: 0.13, sz: 0.2 }));
    g.add(mesh(G.sphere(10), basicAdd(c), { sx: 0.22 }));
    return g;
  }
  if (kind === 'pull') {
    const g = new THREE.Group();
    g.add(mesh(G.torus(0.13, 0.05, Math.PI, 16), mat(p[0]), { rz: Math.PI }));
    for (const s of [-1, 1]) g.add(mesh(G.rbox(0.1, 0.09, 0.1, 0.02), mat(p[1], { metal: 0.5 }), { x: s * 0.13, y: 0.04 }));
    g.userData.spin = 0;
    return g;
  }
  const holdable = ['ball', 'pie', 'book', 'boot', 'banana', 'roll', 'wand', 'prop', 'custom', 'magnet', 'creature', 'goose', 'baguette'];
  if (bp.shape === 'wand' || bp.effect === 'cosmic' || bp.effect === 'spark' || bp.effect === 'ice') {
    const g = new THREE.Group();
    const c = bp.effect === 'ice' ? '#BDEBFF' : p[2];
    g.add(mesh(G.sphere(16), glowMat(c), { sx: 0.17 }));
    g.add(mesh(G.sphere(12), basicAdd(c), { sx: 0.32 }));
    const s = new THREE.Mesh(starGeo(0.14, 0.06), glowMat(p[0]));
    g.add(s);
    g.userData.spin = 9;
    return g;
  }
  const shape = holdable.includes(bp.shape) ? bp.shape : 'ball';
  const g = new THREE.Group();
  const inner = buildItem({ ...bp, shape, scale: 3 });
  inner.position.y = -0.18;
  g.add(inner);
  g.userData.spin = shape === 'pie' ? 0 : 11;
  g.scale.setScalar(1.25);
  return g;
}

/** The buddy a companion item releases: bigger, with legs that waddle. */
export function buildCompanion(bp) {
  const g = new THREE.Group();
  const body = bp.shape === 'bees' ? SHAPES.bees(bp.palette, bp) : bp.shape === 'goose' ? SHAPES.goose(bp.palette, { ...bp, angry: true }) : SHAPES.creature(bp.palette, bp);
  body.scale.setScalar(2.3);
  g.add(body);
  const legs = [];
  if (bp.shape === 'goose') {
    for (const s of [-1, 1]) {
      const leg = new THREE.Group();
      leg.position.set(s * 0.09, 0.12, 0.0);
      leg.add(mesh(G.cyl(0.02, 0.02, 0.14, 8), mat(bp.palette[2]), { y: -0.07 }));
      leg.add(mesh(G.rbox(0.07, 0.02, 0.09, 0.01), mat(bp.palette[2]), { y: -0.14, z: 0.03 }));
      g.add(leg);
      legs.push(leg);
    }
    body.position.y = 0.05;
  }
  g.userData.legs = legs;
  g.userData.body = body;
  g.traverse((o) => {
    if (o.isMesh) o.castShadow = true;
  });
  return g;
}

function basicAdd(c) {
  return new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending });
}

export const EFFECT_COLORS = {
  metal: ['#FFFFFF', '#FFE27A'],
  paper: ['#FFFDF6', '#BFE6FF'],
  feather: ['#FFFFFF', '#FFE8C2'],
  splash: ['#7FD6FF', '#E5F8FF'],
  spark: ['#FFD84A', '#FF8FB8'],
  cosmic: ['#A764FF', '#47B5FF'],
  wood: ['#E2A65A', '#FFF4E0'],
  squish: ['#FF8FB8', '#FFF4E0'],
  sound: ['#FFC23D', '#FFFFFF'],
  ice: ['#BDEBFF', '#FFFFFF'],
  leaf: ['#7FD66B', '#FFF4E0'],
  heat: ['#FF6B1F', '#FFC23D'],
};
