// One WebGL canvas behind the UI. Scenes plug in and out; the engine owns the
// renderer, the studio environment lighting, resizing and adaptive quality.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

let renderer = null;
let envTex = null;
let current = null;
let last = performance.now();
let frameTimes = [];
let dprCap = Math.min(window.devicePixelRatio || 1, 2);
let canvasEl = null;
const frameHooks = new Set();

export const engine = {
  get renderer() {
    return renderer;
  },
  get env() {
    return envTex;
  },
  get scene() {
    return current;
  },
  fps: 60,
  rawDt: 0.016,
  frameMs: 16.7,
  quality: 'high',
  size: { w: 1, h: 1 },
};

export function initEngine(canvas) {
  canvasEl = canvas;
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(dprCap);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const pmrem = new THREE.PMREMGenerator(renderer);
  envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  pmrem.dispose();
  window.addEventListener('resize', resize);
  window.visualViewport?.addEventListener('resize', resize);
  resize();
  requestAnimationFrame(loop);
}

export function resize() {
  if (!renderer) return;
  const w = window.innerWidth;
  const h = window.innerHeight;
  engine.size = { w, h };
  renderer.setSize(w, h, false);
  canvasEl.style.width = w + 'px';
  canvasEl.style.height = h + 'px';
  current?.resize?.(w, h);
}

export function setScene(s) {
  if (current === s) return;
  current?.exit?.();
  current = s;
  current?.enter?.();
  current?.resize?.(engine.size.w, engine.size.h);
}

export function onFrame(fn) {
  frameHooks.add(fn);
  return () => frameHooks.delete(fn);
}

// Test harness hook: bot clients render slowly at low resolution so a dozen
// software-rendered browsers can share one machine. Screenshots switch to high.
const fxParam = new URLSearchParams(location.search).get('fx');
let throttleMs = fxParam === 'low' ? 250 : 0;
if (fxParam === 'low') dprCap = 0.5;
let lastRender = 0;
window.__engine = engine;
window.__fx = (mode) => {
  if (mode === 'high') {
    throttleMs = 0;
    dprCap = Math.min(window.devicePixelRatio || 1, 2);
  } else {
    throttleMs = 250;
    dprCap = 0.5;
  }
  renderer?.setPixelRatio(dprCap);
  resize();
};

function loop(now) {
  requestAnimationFrame(loop);
  if (throttleMs && now - lastRender < throttleMs) return;
  lastRender = now;
  const raw = Math.max(0, (now - last) / 1000);
  const dt = Math.min(throttleMs ? 0.3 : 0.05, raw);
  // Wall-clock step for things that must converge in real time (walking to a
  // mark, camera moves) even when a slow device drops frames.
  engine.rawDt = Math.min(1, raw);
  last = now;
  frameTimes.push(dt);
  if (frameTimes.length >= 90) {
    const avg = frameTimes.reduce((a, b) => a + b, 0) / frameTimes.length;
    engine.frameMs = avg * 1000;
    engine.fps = 1 / avg;
    frameTimes = [];
    adapt(avg);
  }
  frameHooks.forEach((fn) => fn(dt, now));
  if (current && renderer) {
    current.update?.(dt, now / 1000);
    renderer.render(current.scene, current.camera);
  }
}

// Adaptive quality: drop pixel ratio and shadows before frame rate suffers.
function adapt(avg) {
  if (document.hidden) return;
  if (avg > 1 / 45 && dprCap > 1) {
    dprCap = Math.max(1, dprCap - 0.25);
    renderer.setPixelRatio(dprCap);
    resize();
  } else if (avg > 1 / 40 && renderer.shadowMap.enabled) {
    renderer.shadowMap.enabled = false;
    engine.quality = 'low';
    current?.onQuality?.('low');
  }
}

export class BaseScene {
  constructor() {
    this.scene = new THREE.Scene();
    this.scene.environment = envTex;
    this.camera = new THREE.PerspectiveCamera(40, 1, 0.1, 400);
  }
  resize(w, h) {
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }
}

/** Project a world position to CSS pixels. */
const _v = new THREE.Vector3();
export function toScreen(pos, camera) {
  _v.copy(pos).project(camera);
  return { x: (_v.x * 0.5 + 0.5) * engine.size.w, y: (-_v.y * 0.5 + 0.5) * engine.size.h, behind: _v.z > 1 };
}
