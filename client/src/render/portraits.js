// Character portraits for menus: rendered once per design + expression with a
// small offscreen renderer and cached as data URLs.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Character } from './character.js';

let r = null;
let scene = null;
let cam = null;
const cache = new Map();
const waiting = new Map();

function setup() {
  if (r) return;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  r = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, preserveDrawingBuffer: true });
  r.setPixelRatio(1);
  r.setSize(256, 256, false);
  r.outputColorSpace = THREE.SRGBColorSpace;
  r.toneMapping = THREE.NeutralToneMapping;
  scene = new THREE.Scene();
  const pm = new THREE.PMREMGenerator(r);
  scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.add(new THREE.HemisphereLight('#D8CCFF', '#3A1E80', 1.1));
  const key = new THREE.DirectionalLight('#FFE9D2', 2.2);
  key.position.set(2, 3, 4);
  scene.add(key);
  const rim = new THREE.DirectionalLight('#8FB0FF', 1.4);
  rim.position.set(-3, 2, -3);
  scene.add(rim);
  cam = new THREE.PerspectiveCamera(26, 1, 0.1, 30);
}

/** Returns a data URL (sync if cached; otherwise renders now). */
export function portrait(designId, face = 'neutral', pose = 'idle') {
  const key = `${designId}|${face}|${pose}`;
  if (cache.has(key)) return cache.get(key);
  try {
    setup();
    const ch = new Character(designId);
    ch.shadow.visible = false;
    scene.add(ch.root);
    ch.setState(pose);
    ch.blend = null;
    for (let i = 0; i < 4; i++) ch.update(0.05);
    if (face !== 'neutral') ch.express(face, 10);
    ch.update(0.01);
    ch.blinkT = 10;
    ch.blinkK = 1;
    ch.update(0.001);
    const headY = 1.48 * ch.baseScale;
    cam.position.set(0.55, headY + 0.05, 3.1);
    cam.lookAt(0, headY - 0.22, 0);
    r.setClearColor(0x000000, 0);
    r.render(scene, cam);
    const url = r.domElement.toDataURL('image/png');
    scene.remove(ch.root);
    cache.set(key, url);
    return url;
  } catch (e) {
    return '';
  }
}

/** Fill an <img> with a portrait without blocking the frame that mounts it. */
export function setPortrait(img, designId, face, pose) {
  const key = `${designId}|${face || 'neutral'}|${pose || 'idle'}`;
  if (cache.has(key)) {
    img.src = cache.get(key);
    return;
  }
  img.dataset.pkey = key;
  if (!waiting.has(key)) {
    waiting.set(key, []);
    requestAnimationFrame(() => {
      const url = portrait(designId, face, pose);
      for (const el of waiting.get(key)) if (el.dataset.pkey === key) el.src = url;
      waiting.delete(key);
    });
  }
  waiting.get(key).push(img);
}
