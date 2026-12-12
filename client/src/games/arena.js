// Anything Goes Arena — client. A round toy stage under the show lights:
// everyone versus the star. The server owns the fight; phones draw it,
// smooth it, and dress it up with comic hit words, sparks and acting.
import * as THREE from 'three';
import { BaseScene, setScene, onFrame } from '../render/engine.js';
import { G, M, basic, mesh, canvasTexture, blobShadow } from '../render/kit.js';
import { Character } from '../render/character.js';
import { Labels } from '../render/labels.js';
import { ARENA, describeItem, itemBars, statsFor, PICKS } from '../../../shared/arena.js';
import { send, serverNow } from '../net.js';
import { h, setText } from '../ui/dom.js';
import { sfx, haptic } from '../audio.js';
import { clock } from '../ui/util.js';
import { buildItem, buildProjectile, buildCompanion, EFFECT_COLORS } from './arena-items.js';
import { designById } from '../../../shared/characters.js';

const F_ALIVE = 1;
const F_SLOW = 2;
const F_GUARD = 4;
const F_DASH = 8;
const F_CHARGE = 16;
const F_BOOST = 32;
const F_INVULN = 128;
const STAR_SCALE = 1.5;
const CH_SCALE = 0.92;

// game (x, y) -> world (x, 0, -y); facing a -> character rotation π - a
const wx = (x) => x;
const wz = (y) => -y;
const rotOf = (a) => Math.PI - a;

class ArenaScene extends BaseScene {
  constructor() {
    super();
    const sc = this.scene;
    sc.background = new THREE.Color('#1A0F57');
    sc.fog = new THREE.Fog('#1A0F57', 30, 70);
    sc.add(new THREE.HemisphereLight('#D9CCFF', '#2A1670', 0.9));
    const sun = new THREE.DirectionalLight('#FFE9D2', 2.4);
    sun.position.set(-6, 18, 9);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    const c = sun.shadow.camera;
    c.left = -11;
    c.right = 11;
    c.top = 11;
    c.bottom = -11;
    c.near = 2;
    c.far = 50;
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.03;
    sc.add(sun, sun.target);
    const rim = new THREE.DirectionalLight('#8EA2FF', 0.9);
    rim.position.set(8, 7, -12);
    sc.add(rim);
    this.sun = sun;
    this.camera.fov = 36;
    this.labels = new Labels('arena');
    this.labels.offsetY = 0.42;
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

function floorTexture() {
  return canvasTexture(1024, 1024, (g, w) => {
    const c = w / 2;
    const grd = g.createRadialGradient(c, c, 40, c, c, c);
    grd.addColorStop(0, '#3446E8');
    grd.addColorStop(0.7, '#2B38C9');
    grd.addColorStop(1, '#2230A8');
    g.fillStyle = grd;
    g.fillRect(0, 0, w, w);
    // concentric rings and spokes like a game-show turntable
    g.strokeStyle = 'rgba(255,244,224,0.13)';
    g.lineWidth = 6;
    for (const r of [0.22, 0.46, 0.72]) {
      g.beginPath();
      g.arc(c, c, c * r, 0, Math.PI * 2);
      g.stroke();
    }
    g.lineWidth = 3;
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      g.beginPath();
      g.moveTo(c + Math.cos(a) * c * 0.24, c + Math.sin(a) * c * 0.24);
      g.lineTo(c + Math.cos(a) * c * 0.96, c + Math.sin(a) * c * 0.96);
      g.stroke();
    }
    // centre star
    g.fillStyle = 'rgba(255,194,61,0.9)';
    g.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
      const r = i % 2 ? c * 0.08 : c * 0.19;
      g.lineTo(c + Math.cos(a) * r, c + Math.sin(a) * r);
    }
    g.closePath();
    g.fill();
    g.strokeStyle = '#1B1147';
    g.lineWidth = 8;
    g.stroke();
  });
}

function wordTexture(text, bg, fg, w = 512, hh = 128, size = 86) {
  return canvasTexture(w, hh, (g) => {
    g.fillStyle = bg;
    g.beginPath();
    g.roundRect(6, 6, w - 12, hh - 12, 26);
    g.fill();
    g.fillStyle = fg;
    g.font = `400 ${size}px "Lilita One", system-ui`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, w / 2, hh / 2 + 4);
  });
}

function starSprite() {
  return canvasTexture(64, 64, (g) => {
    g.fillStyle = '#FFFFFF';
    g.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
      const r = i % 2 ? 11 : 30;
      g.lineTo(32 + Math.cos(a) * r, 32 + Math.sin(a) * r);
    }
    g.closePath();
    g.fill();
  });
}

/** CPU particle pool drawn as one Points object. */
class Sparks {
  constructor(scene, n = 320) {
    this.n = n;
    this.pos = new Float32Array(n * 3);
    this.col = new Float32Array(n * 3);
    this.vel = new Float32Array(n * 3);
    this.life = new Float32Array(n);
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    this.geo.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    const m = new THREE.PointsMaterial({ size: 0.34, map: starSprite(), vertexColors: true, transparent: true, depthWrite: false, alphaTest: 0.05, sizeAttenuation: true });
    this.pts = new THREE.Points(this.geo, m);
    this.pts.frustumCulled = false;
    scene.add(this.pts);
    this.k = 0;
    for (let i = 0; i < n; i++) this.pos[i * 3 + 1] = -99;
  }
  burst(x, y, z, colors, count = 14, speed = 4, up = 3) {
    const c = colors.map((s) => new THREE.Color(s));
    for (let j = 0; j < count; j++) {
      const i = this.k++ % this.n;
      const a = Math.random() * Math.PI * 2;
      const s = speed * (0.4 + Math.random() * 0.8);
      this.pos.set([x, y, z], i * 3);
      this.vel.set([Math.cos(a) * s, up * (0.5 + Math.random()), Math.sin(a) * s], i * 3);
      const cc = c[j % c.length];
      this.col.set([cc.r, cc.g, cc.b], i * 3);
      this.life[i] = 0.45 + Math.random() * 0.4;
    }
  }
  update(dt) {
    for (let i = 0; i < this.n; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt;
      if (this.life[i] <= 0) {
        this.pos[i * 3 + 1] = -99;
        continue;
      }
      this.vel[i * 3 + 1] -= 9 * dt;
      this.pos[i * 3] += this.vel[i * 3] * dt;
      this.pos[i * 3 + 1] = Math.max(0.05, this.pos[i * 3 + 1] + this.vel[i * 3 + 1] * dt);
      this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.color.needsUpdate = true;
  }
}

export class ArenaClient {
  constructor(app) {
    this.id = 'arena';
    this.app = app;
    this.sc = new ArenaScene();
    this.scene = this.sc.scene;
    this.ents = [];
    this.proj = new Map();
    this.comps = new Map();
    this.rings = [];
    this.floaters = [];
    this.keys = new Set();
    this.stick = { x: 0, y: 0 };
    this.sent = { x: 0, y: 0, at: 0, timer: 0 };
    this.shake = 0;
    this.localActAt = -1e9;
    this.mine = null;
    this.equipView = null;
    this.onKey = this.onKey.bind(this);
    this.onKeyUp = this.onKeyUp.bind(this);
    this.onBlur = () => this.releaseAll();
    window.addEventListener('keydown', this.onKey);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    this.onResize = () => requestAnimationFrame(() => this.fitCamera());
    window.addEventListener('resize', this.onResize);
    this.onCanvasDown = (e) => {
      if (e.pointerType !== 'mouse' || e.button !== 0) return;
      if (e.target.closest?.('button, input, .ar-panel, .ar-equip')) return;
      if (this.inputLive()) this.act();
    };
    window.addEventListener('pointerdown', this.onCanvasDown);
    this.sc.update = (dt) => this.frame(dt);
    this.buildStage();
    setScene(this.sc);
  }

  get me() {
    return this.app.s.you;
  }

  phase() {
    return this.app.s?.phase?.name;
  }

  inputLive() {
    const ph = this.phase();
    return ph === 'play' || ph === 'countdown';
  }

  // ───── setup ─────
  onInit(d) {
    this.startAt = d.startAt || this.startAt;
    this.duration = d.duration;
    this.starId = d.starId;
    this.meIdx = d.me;
    this.isStar = d.starId === this.me;
    this.picks = d.picks || PICKS;
    this.aiOn = d.ai;
    if (d.mine) {
      this.mine = { ...(this.mine || {}), ...d.mine };
    }
    const fresh = !this.ents.length;
    if (fresh) this.buildCast(d.players);
    for (const pl of d.players) {
      const e = this.ents[pl.idx];
      if (!e) continue;
      e.locked = pl.locked;
      if (pl.bp && (!e.bp || JSON.stringify(e.bp) !== JSON.stringify(pl.bp))) this.equip(e, pl.bp);
    }
    if (this.mine?.bp && this.ents[this.meIdx] && !this.ents[this.meIdx].bp) this.equip(this.ents[this.meIdx], this.mine.bp);
    this.full = d.full;
    this.fitCamera();
    this.equipView?.paint();
    this.renderControls();
  }

  buildStage() {
    const sc = this.scene;
    const R = ARENA.R;
    sc.add(mesh(G.plane(200, 200), M('#160C48', { rough: 0.95 }), { y: -0.02, rx: -Math.PI / 2, recv: true }));
    sc.add(mesh(G.cyl(R + 0.55, R + 0.75, 0.5, 96), M('#3A22A8', { rough: 0.55 }), { y: -0.25, recv: true }));
    const floor = mesh(G.circle(R + 0.3, 96), new THREE.MeshStandardMaterial({ map: floorTexture(), roughness: 0.4 }), { y: 0.005, rx: -Math.PI / 2, recv: true });
    sc.add(floor);
    sc.add(mesh(G.torus(R + 0.42, 0.13, Math.PI * 2, 120), M('#FFF4E0', { rough: 0.3 }), { y: 0.02, rx: Math.PI / 2 }));
    sc.add(mesh(G.torus(R + 0.72, 0.07, Math.PI * 2, 120), M('#FF6B57', { rough: 0.35 }), { y: -0.02, rx: Math.PI / 2 }));
    // marquee bulbs
    const nb = 72;
    const bulbs = new THREE.InstancedMesh(G.sphere(10), M('#FFF4E0', { emissive: '#FFD98A', ei: 1.6 }), nb);
    const m4 = new THREE.Matrix4();
    for (let i = 0; i < nb; i++) {
      const a = (i / nb) * Math.PI * 2;
      m4.compose(new THREE.Vector3(Math.cos(a) * (R + 0.6), 0.03, Math.sin(a) * (R + 0.6)), new THREE.Quaternion(), new THREE.Vector3(0.1, 0.1, 0.1));
      bulbs.setMatrixAt(i, m4);
    }
    bulbs.instanceMatrix.needsUpdate = true;
    sc.add(bulbs);
    this.bulbs = bulbs;
    // gumdrop pillars
    const cols = ['#FF6B57', '#C5F23A', '#47B5FF', '#FFC23D'];
    ARENA.pillars.forEach((p, i) => {
      const g = new THREE.Group();
      g.position.set(wx(p.x), 0, wz(p.y));
      g.add(mesh(G.cyl(p.r, p.r * 1.05, 0.9, 32), M(cols[i], { rough: 0.35 }), { y: 0.45, cast: true, recv: true }));
      g.add(mesh(G.hemi(), M(cols[i], { rough: 0.3 }), { y: 0.9, sx: p.r, sy: p.r * 0.7, sz: p.r, cast: true }));
      g.add(mesh(G.torus(p.r * 1.01, 0.06, Math.PI * 2, 40), M('#FFF4E0', { rough: 0.3 }), { y: 0.3, rx: Math.PI / 2 }));
      g.add(mesh(G.torus(p.r * 1.01, 0.06, Math.PI * 2, 40), M('#FFF4E0', { rough: 0.3 }), { y: 0.62, rx: Math.PI / 2 }));
      g.add(mesh(G.sphere(12), M('#FFF4E0', { rough: 0.25, emissive: '#FFF4E0', ei: 0.3 }), { y: 0.9 + p.r * 0.7, sx: 0.12 }));
      sc.add(g);
    });
    // back wall: title board and a cheering crowd
    const sign = mesh(G.plane(9, 1.5), new THREE.MeshBasicMaterial({ map: wordTexture('ANYTHING GOES ARENA', '#FFC23D', '#1B1147', 1024, 170, 104), transparent: true, toneMapped: false }), { y: 4.3, z: -(R + 4.6) });
    sc.add(sign);
    sc.add(mesh(G.rbox(9.6, 1.9, 0.3, 0.12), M('#1B1147', { rough: 0.6 }), { y: 4.3, z: -(R + 4.8) }));
    for (let row = 0; row < 3; row++) sc.add(mesh(G.rbox(26, 0.5, 1.6, 0.1), M(row % 2 ? '#2A1878' : '#321C8E', { rough: 0.7 }), { y: 0.25 + row * 0.55, z: -(R + 1.9 + row * 1.2), recv: true }));
    const nCrowd = 54;
    const crowd = new THREE.InstancedMesh(G.capsule(0.22, 0.3, 8), M('#FFFFFF', { rough: 0.6 }), nCrowd);
    const heads = new THREE.InstancedMesh(G.sphere(12), M('#F2C4A0', { rough: 0.55 }), nCrowd);
    const tint = ['#FF6B57', '#C5F23A', '#47B5FF', '#FFC23D', '#A66BFF', '#3DDBB0', '#FF8FB8', '#FFA26B'];
    const skins = ['#F2C4A0', '#8D5A3B', '#FFD9B8', '#C88A62', '#5E3A26', '#E9B48F'];
    this.crowdData = [];
    for (let i = 0; i < nCrowd; i++) {
      const row = i % 3;
      const x = -12 + ((i * 7.3) % 24) + (row % 2) * 0.4;
      const z = -(R + 1.9 + row * 1.2);
      const y = 0.5 + row * 0.55 + 0.35;
      crowd.setColorAt(i, new THREE.Color(tint[i % tint.length]));
      heads.setColorAt(i, new THREE.Color(skins[i % skins.length]));
      this.crowdData.push({ x, y, z, ph: Math.random() * 6 });
    }
    this.crowd = crowd;
    this.heads = heads;
    this.updateCrowd(0, 0);
    sc.add(crowd, heads);
    // big spotlight pools
    for (const [x, z, c] of [[-6, -2, '#FF8FB8'], [6, -2, '#47B5FF']]) {
      const cone = mesh(G.cone(2.2, 9, 32), basic(c, { opacity: 0.06, add: true }), { x, y: 4.5, z, rx: 0 });
      cone.material = cone.material.clone();
      sc.add(cone);
    }
    this.sparks = new Sparks(sc);
    // reusable shockwave rings
    for (let i = 0; i < 6; i++) {
      const r = mesh(G.torus(1, 0.06, Math.PI * 2, 64), new THREE.MeshBasicMaterial({ color: '#FFFFFF', transparent: true, opacity: 0, depthWrite: false }), { rx: Math.PI / 2, y: 0.08 });
      r.visible = false;
      sc.add(r);
      this.rings.push({ m: r, t: 1, dur: 0.5, max: 3 });
    }
    // charge telegraphs (floor discs), one per player, created lazily
    this.teleMat = new THREE.MeshBasicMaterial({ color: '#FFC23D', transparent: true, opacity: 0.25, depthWrite: false });
  }

  updateCrowd(t, hype) {
    const m4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const s1 = new THREE.Vector3(1, 1, 1);
    const s2 = new THREE.Vector3(0.24, 0.24, 0.24);
    const v = new THREE.Vector3();
    this.crowdData.forEach((c, i) => {
      const jump = Math.max(0, Math.sin(t * (4 + hype * 6) + c.ph)) * (0.06 + hype * 0.22);
      v.set(c.x, c.y + jump, c.z);
      m4.compose(v, q, s1);
      this.crowd.setMatrixAt(i, m4);
      v.set(c.x, c.y + jump + 0.5, c.z);
      m4.compose(v, q, s2);
      this.heads.setMatrixAt(i, m4);
    });
    this.crowd.instanceMatrix.needsUpdate = true;
    this.heads.instanceMatrix.needsUpdate = true;
  }

  buildCast(players) {
    for (const pl of players) {
      const P = this.app.player(pl.id);
      const boss = pl.boss;
      const ch = new Character(P?.design || 'coral', { scale: boss ? STAR_SCALE : CH_SCALE });
      this.scene.add(ch.root);
      ch.root.traverse((o) => {
        if (o.isMesh) o.castShadow = true;
      });
      const e = {
        idx: pl.idx,
        id: pl.id,
        boss,
        ch,
        bp: null,
        st: null,
        x: 0,
        y: 0,
        tx: 0,
        ty: 0,
        vx: 0,
        vy: 0,
        face: boss ? Math.PI : 0,
        tface: boss ? Math.PI : 0,
        hp: 100,
        flags: F_ALIVE,
        alive: true,
        animUntil: 0,
        anim: null,
        koT: 0,
        init: false,
      };
      // effects attached to the character
      e.wrap = new THREE.Group();
      for (const y of [0.35, 0.6, 0.85]) e.wrap.add(mesh(G.torus(0.42, 0.06, Math.PI * 2, 24), M('#FFFDF6', { rough: 0.9 }), { y, rx: Math.PI / 2 + (y - 0.6) * 0.6 }));
      e.wrap.visible = false;
      ch.root.add(e.wrap);
      e.guard = mesh(G.sphere(24), new THREE.MeshStandardMaterial({ color: '#BFE6FF', transparent: true, opacity: 0.28, roughness: 0.1, emissive: new THREE.Color('#47B5FF'), emissiveIntensity: 0.4, depthWrite: false }), { y: 0.7, z: 0.15, sx: 0.85 });
      e.guard.visible = false;
      ch.root.add(e.guard);
      const ringCol = boss ? '#FFC23D' : pl.id === this.me ? '#C5F23A' : designById(P?.design || 'coral').outfit;
      e.ring = mesh(G.torus(0.56, pl.id === this.me ? 0.07 : 0.05, Math.PI * 2, 48), basic(ringCol, { opacity: 0.95 }), { y: 0.035, rx: Math.PI / 2 });
      ch.root.add(e.ring);
      if (pl.id === this.me && !boss) {
        e.youDot = mesh(G.cone(0.13, 0.22, 3), basic('#C5F23A'), { y: 0.04, z: 0.8, rx: Math.PI / 2 });
        ch.root.add(e.youDot);
      }
      e.tele = mesh(G.circle(1, 48), this.teleMat.clone(), { y: 0.03, rx: -Math.PI / 2 });
      e.tele.visible = false;
      this.scene.add(e.tele);
      if (boss) this.buildArmor(e);
      this.ents[pl.idx] = e;
      this.sc.labels.set(`a${pl.idx}`, ch.head, P?.name || 'Player', { star: boss, you: pl.id === this.me });
    }
    this.placeAtSpawns();
  }

  placeAtSpawns() {
    const n = this.ents.filter((e) => !e.boss).length;
    let k = 0;
    for (const e of this.ents) {
      let x;
      let y;
      if (e.boss) {
        x = 0;
        y = 0.8;
      } else {
        const a = Math.PI + ((k + 0.5) / Math.max(1, n) - 0.5) * Math.PI * 1.1;
        x = Math.sin(a) * 6.1;
        y = Math.cos(a) * 6.1;
        k++;
      }
      Object.assign(e, { x, y, tx: x, ty: y });
      e.ch.root.position.set(wx(x), 0, wz(y));
      e.face = e.tface = e.boss ? Math.PI : 0;
      e.ch.root.rotation.y = rotOf(e.face);
    }
  }

  buildArmor(e) {
    const g = new THREE.Group();
    g.position.y = 1.15;
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { uColor: { value: new THREE.Color('#FFC94A') }, uRim: { value: new THREE.Color('#FFF4D6') }, uK: { value: 1 }, uFlash: { value: 0 }, uT: { value: 0 } },
      vertexShader: `varying vec3 vN; varying vec3 vV; varying vec3 vP;
        void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); vP = position; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform vec3 uColor; uniform vec3 uRim; uniform float uK; uniform float uFlash; uniform float uT;
        varying vec3 vN; varying vec3 vV; varying vec3 vP;
        void main() {
          float f = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.4);
          float band = smoothstep(0.82, 1.0, sin(vP.y * 9.0 - uT * 3.0)) * 0.22;
          float a = (0.05 + f * 0.85 + band * (0.4 + f) + uFlash * 0.35) * uK;
          gl_FragColor = vec4(mix(uColor, uRim, f * 0.6 + uFlash * 0.5), clamp(a, 0.0, 0.95));
        }`,
    });
    const bubble = mesh(G.sphere(40), mat, { sx: 1.42 });
    g.add(bubble);
    this.scene.add(g);
    this.armor = { g, bubble, mat, k: 1, flash: 0, state: 0 };
  }

  equip(e, bp) {
    e.bp = bp;
    e.st = statsFor(bp, e.boss);
    if (e.itemObj) {
      e.itemObj.removeFromParent();
      e.itemObj = null;
    }
    const model = buildItem(bp);
    if (model.userData.ground) {
      model.position.set(0, 0, 0.62);
      model.scale.multiplyScalar(e.boss ? 0.85 : 1);
      e.ch.root.add(model);
      e.ch.setItem(null);
    } else e.ch.setItem(model);
    e.itemObj = model;
    e.wrapColor = null;
  }

  // ───── camera ─────
  freeRect() {
    const W = window.innerWidth;
    const H = window.innerHeight;
    const rect = { l: 0, t: 0, r: W, b: H };
    const root = this.hud?.hud || this.equipView?.el;
    if (!root) return rect;
    for (const el of root.querySelectorAll('[data-topbar], [data-occlude]')) {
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

  /**
   * Same rule on every device: show a fixed radius of arena around the
   * follow point, fitted to the free part of the screen. A wider window
   * does not see more of the fight.
   */
  fitCamera() {
    const cam = this.sc.camera;
    const W = window.innerWidth;
    const H = window.innerHeight;
    const fr = this.freeRect();
    const equip = this.phase() === 'equip';
    const phone = this.app.device === 'phone';
    const box = { l: fr.l + 8, t: fr.t + 30, r: fr.r - 8, b: fr.b - 8 };
    if (!equip && phone) box.b = Math.min(box.b, H * 0.8); // thumbs live below
    if (box.r - box.l < 80 || box.b - box.t < 80) return;
    const portrait = W / H < 0.9;
    const elev = THREE.MathUtils.degToRad(equip ? 16 : portrait ? 52 : 47);
    const cs = (this.isStar ? STAR_SCALE : CH_SCALE) / 0.95;
    const dir = new THREE.Vector3(0, Math.sin(elev), Math.cos(elev));
    const view = equip ? 1.05 * cs : ARENA.view;
    const pts = [];
    if (equip) {
      for (const [x, y, z] of [[-1, 0, 0], [1, 0, 0], [0, 2.3, 0], [0, -0.05, 0.6]]) pts.push(new THREE.Vector3(x * view, y * cs, z * cs));
    } else {
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        pts.push(new THREE.Vector3(Math.cos(a) * view, 0, Math.sin(a) * view));
      }
    }
    const target = new THREE.Vector3(0, equip ? 0.95 * cs : 0, 0);
    let off = { x: (box.l + box.r) / 2 - W / 2, y: (box.t + box.b) / 2 - H / 2 };
    const v = new THREE.Vector3();
    const project = (D) => {
      cam.position.copy(target).addScaledVector(dir, D);
      cam.lookAt(target);
      cam.setViewOffset(W, H, -off.x, -off.y, W, H);
      cam.updateMatrixWorld();
      cam.updateProjectionMatrix();
      let l = Infinity;
      let r = -Infinity;
      let t = Infinity;
      let b = -Infinity;
      for (const p of pts) {
        v.copy(p).project(cam);
        const sx = (v.x * 0.5 + 0.5) * W;
        const sy = (-v.y * 0.5 + 0.5) * H;
        l = Math.min(l, sx);
        r = Math.max(r, sx);
        t = Math.min(t, sy);
        b = Math.max(b, sy);
      }
      return { l, r, t, b };
    };
    let D = 20;
    for (let pass = 0; pass < 3; pass++) {
      let lo = 1.5;
      let hi = 90;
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
    this.cam = { dir, D, off, target: target.clone(), equip, ty: target.y };
    if (!this.follow) this.follow = new THREE.Vector3();
    this.sc.labels.setClip({ top: fr.t + 2, right: W - fr.r, bottom: 0 });
  }

  followPoint(out) {
    const me = this.ents[this.meIdx];
    if (this.cam?.equip) {
      if (me) out.set(wx(me.x), this.cam.ty, wz(me.y));
      return out;
    }
    if (!me) return out.set(0, 0, 0);
    let fx = me.x;
    let fy = me.y;
    if (!me.boss) {
      const b = this.ents.find((e) => e.boss);
      if (b) {
        fx = me.x * 0.72 + b.x * 0.28;
        fy = me.y * 0.72 + b.y * 0.28;
      }
    } else {
      const alive = this.ents.filter((e) => !e.boss && e.alive);
      if (alive.length) {
        const cx = alive.reduce((a, e) => a + e.x, 0) / alive.length;
        const cy = alive.reduce((a, e) => a + e.y, 0) / alive.length;
        fx = me.x * 0.7 + cx * 0.3;
        fy = me.y * 0.7 + cy * 0.3;
      }
    }
    // keep the view on the stage
    const m = Math.hypot(fx, fy);
    const lim = ARENA.R - ARENA.view * 0.55;
    if (m > lim) {
      fx *= lim / m;
      fy *= lim / m;
    }
    return out.set(wx(fx), 0, wz(fy));
  }

  // ───── network ─────
  onSnap(s) {
    if (s.g !== 'arena' || !this.ents.length) return;
    this.snap = s;
    this.snapAt = performance.now();
    s.P.forEach((row, i) => {
      const e = this.ents[i];
      if (!e) return;
      const [x, y, face, hp, flags, cd, vx, vy, respawn] = row;
      const wasAlive = e.alive;
      e.tx = x;
      e.ty = y;
      e.vx = vx;
      e.vy = vy;
      e.tface = face;
      e.hp = hp;
      e.flags = flags;
      e.cd = cd * 100;
      e.respawn = respawn * 100;
      e.alive = Boolean(flags & F_ALIVE);
      if (!e.init) {
        e.x = x;
        e.y = y;
        e.face = face;
        e.init = true;
      }
      if (!wasAlive && e.alive) {
        // respawned: pop in at the spawn
        e.x = x;
        e.y = y;
        e.koT = 0;
        e.ch.root.visible = true;
        e.ch.squash(0.5);
        e.ch.setState('idle');
      }
    });
    const [armor, armorMax, aState, aLeft, boostLeft, hpMax, auto] = s.B;
    this.bossInfo = { armor, armorMax, aState, aLeft: aLeft * 100, boostLeft: boostLeft * 100, hpMax, auto };
    // projectiles and companions
    const seen = new Set();
    for (const [id, owner, x, y, vx, vy] of s.pr) {
      seen.add(id);
      let q = this.proj.get(id);
      if (!q) q = this.spawnProjectile(id, owner, x, y, vx, vy);
      q.sx = x;
      q.sy = y;
      q.vx = vx;
      q.vy = vy;
      q.at = performance.now();
    }
    for (const [id, q] of this.proj) if (!seen.has(id) && performance.now() - q.born > 250) this.removeProjectile(id, false);
    const seenC = new Set();
    for (const [id, owner, x, y, face] of s.co) {
      seenC.add(id);
      let c = this.comps.get(id);
      if (!c) c = this.spawnCompanion(id, owner, x, y);
      c.tx = x;
      c.ty = y;
      c.tface = face;
    }
    for (const [id] of this.comps) if (!seenC.has(id)) this.removeCompanion(id);
    this.updateHud();
  }

  spawnProjectile(id, owner, x, y, vx, vy) {
    const e = this.ents[owner];
    const kind = e?.st?.family || 'projectile';
    const m = buildProjectile(e?.bp || { palette: ['#FFF', '#FFF', '#FFF'], shape: 'ball', effect: 'spark' }, kind);
    m.position.set(wx(x), 0.75, wz(y));
    this.scene.add(m);
    const q = { id, owner, m, sx: x, sy: y, x, y, vx, vy, at: performance.now(), born: performance.now(), kind };
    if (kind === 'tether' && e?.bp) {
      // a streamer that unrolls behind the throw
      const tail = mesh(G.box(0.08, 0.012, 1), M(e.bp.palette[0], { rough: 0.9 }), {});
      tail.position.z = 0;
      m.add(tail);
      q.tail = tail;
    }
    this.proj.set(id, q);
    return q;
  }

  removeProjectile(id, splat, x, y) {
    const q = this.proj.get(id);
    if (!q) return;
    this.proj.delete(id);
    q.m.removeFromParent();
    if (splat) {
      const e = this.ents[q.owner];
      const fx = EFFECT_COLORS[e?.bp?.effect] || EFFECT_COLORS.spark;
      this.sparks.burst(wx(x ?? q.x), 0.6, wz(y ?? q.y), fx, 8, 2.5, 2);
    }
  }

  spawnCompanion(id, owner, x, y) {
    const e = this.ents[owner];
    const m = buildCompanion(e?.bp || { palette: ['#FFF', '#222', '#F90'], shape: 'goose' });
    m.position.set(wx(x), 0, wz(y));
    this.scene.add(m);
    const sh = blobShadow(0.7);
    m.add(sh);
    const c = { id, owner, m, x, y, tx: x, ty: y, face: 0, tface: 0, t: 0 };
    this.comps.set(id, c);
    if (e?.bp?.shape === 'goose') sfx.honk();
    else sfx.boing();
    return c;
  }

  removeCompanion(id) {
    const c = this.comps.get(id);
    if (!c) return;
    this.comps.delete(id);
    c.m.removeFromParent();
    const e = this.ents[c.owner];
    this.sparks.burst(wx(c.x), 0.4, wz(c.y), e?.bp?.shape === 'goose' ? ['#FFFFFF', '#EDE7DA'] : EFFECT_COLORS[e?.bp?.effect] || EFFECT_COLORS.feather, 10, 2, 2.5);
  }

  onEvent(m) {
    switch (m.e) {
      case 'ar_item':
        this.onItem(m);
        break;
      case 'ar_lock':
        if (this.ents.length) {
          const e = this.ents.find((x) => x.id === m.id);
          if (e) e.locked = true;
        }
        if (m.id === this.me && this.mine) this.mine.locked = true;
        this.equipView?.paint();
        if (m.id !== this.me) sfx.click();
        break;
      case 'ar_act': {
        const e = this.ents[m.i];
        if (!e) break;
        e.tface = m.a;
        if (m.i === this.meIdx && performance.now() - this.localActAt < 260) break; // already acting locally
        this.playAct(e, m.w);
        break;
      }
      case 'ar_shot': {
        if (!this.proj.has(m.id)) this.spawnProjectile(m.id, m.i, m.x, m.y, m.vx, m.vy);
        if (m.i === this.meIdx) sfx.swoosh();
        break;
      }
      case 'ar_gone':
        this.removeProjectile(m.id, true, m.x, m.y);
        break;
      case 'ar_comp':
        break;
      case 'ar_poof':
        this.removeCompanion(m.id);
        break;
      case 'ar_pulse':
        this.ring(m.x, m.y, m.r, this.ents[m.i]?.bp?.palette?.[2] || '#FFC23D', 0.55);
        this.ring(m.x, m.y, m.r * 0.6, '#FFFFFF', 0.4);
        this.shake = Math.max(this.shake, this.app.reduced ? 0 : 0.3);
        sfx.thud();
        break;
      case 'ar_hit':
        this.onHit(m);
        break;
      case 'ar_ko': {
        const e = this.ents[m.i];
        if (!e) break;
        e.alive = false;
        e.koT = 0.001;
        e.ch.setState('ko');
        this.sparks.burst(wx(e.x), 1, wz(e.y), ['#FFD84A', '#FFFFFF', '#FF6B57'], 18, 4, 4);
        this.floater(e, 'KO!', 'ko');
        if (m.i === this.meIdx) haptic([30, 40, 30]);
        const b = this.ents[m.by];
        if (b?.boss) b.ch.express('smug', 1.4);
        sfx.thud();
        break;
      }
      case 'ar_spawn':
        if (m.i === this.meIdx) sfx.pop();
        break;
      case 'ar_armor':
        this.onArmor(m);
        break;
      case 'ar_boost': {
        const e = this.ents[m.i];
        if (e) {
          e.ch.squash(0.35);
          this.sparks.burst(wx(e.x), 0.2, wz(e.y), ['#FFC23D', '#FFFFFF'], 12, 3, 1);
          sfx.whoosh();
        }
        break;
      }
      case 'ar_defeat': {
        const b = this.ents.find((x) => x.boss);
        this.defeated = true;
        if (b) {
          b.ch.setState('defeat');
          b.ch.express('hurt', 4);
          this.sparks.burst(wx(b.x), 1.6, wz(b.y), ['#FFD84A', '#FF6B57', '#47B5FF', '#C5F23A', '#FFFFFF'], 60, 7, 6);
        }
        const by = this.ents[m.by];
        const star = this.app.starName.toUpperCase();
        this.toast(`${star} DEFEATED!`, by ? `${this.app.name(by.id)} landed the final hit` : '', 'win');
        for (const e of this.ents) if (!e.boss) e.ch.setState('cheer');
        this.shake = this.app.reduced ? 0 : 0.5;
        this.hype = 1;
        sfx.fanfare();
        sfx.crowd(true);
        break;
      }
      default:
        break;
    }
  }

  playAct(e, windup = 100) {
    if (!e.st) return;
    const fam = e.st.family;
    const motif = e.bp?.motif || 'swing';
    if (e.ch.state === 'attack') e.ch.stateT = 0;
    e.ch.setState('attack', { motif: fam === 'pulse' ? 'raise' : motif, blend: 0.06 });
    e.anim = 'attack';
    e.animUntil = performance.now() + Math.max(420, (fam === 'pulse' ? windup : 0) + 420);
    e.ch.squash(-0.25);
    if (fam === 'dash') e.ch.express('determined', 0.6);
    if (e.idx === this.meIdx) {
      const verbSfx = { melee: sfx.swoosh, projectile: sfx.swoosh, spray: sfx.zap, tether: sfx.swoosh, pull: sfx.zap, dash: sfx.whoosh, pulse: sfx.zap, companion: sfx.pop, shield: sfx.latch };
      (verbSfx[fam] || sfx.swoosh)();
    }
  }

  onHit(m) {
    const t = this.ents[m.t];
    const by = this.ents[m.by];
    if (!t) return;
    const fx = EFFECT_COLORS[m.fx] || EFFECT_COLORS.spark;
    const hx = wx(t.x);
    const hz = wz(t.y);
    const hy = t.boss ? 1.4 : 0.9;
    if (m.armor) {
      this.sparks.burst(hx, hy, hz, ['#FFD84A', '#FFFFFF'], 8, 3, 2);
      if (this.armor) this.armor.flash = 1;
      this.floater(t, 'CLANG', 'armor');
      if (m.by === this.meIdx || m.t === this.meIdx) sfx.bonk();
    } else if (m.g) {
      this.sparks.burst(hx, hy, hz, ['#BFE6FF', '#FFFFFF'], 6, 2, 1.5);
      this.floater(t, 'BLOCK', 'armor');
      sfx.latch();
    } else {
      this.sparks.burst(hx, hy, hz, fx, 12, 3.5, 3);
      if (t.ch.state === 'hit') t.ch.stateT = 0;
      t.ch.setState('hit', { blend: 0.04 });
      t.anim = 'hit';
      t.animUntil = performance.now() + 320;
      t.ch.squash(-0.45);
      t.ch.express('hurt', 0.7);
      if (by) this.floater(t, `${by.bp?.verb || 'BONK'}!`, by.boss ? 'boss' : 'word');
      this.floater(t, `-${m.d}`, 'num');
      if (m.t === this.meIdx) {
        haptic(25);
        this.shake = Math.max(this.shake, this.app.reduced ? 0 : 0.16);
      }
      if (m.by === this.meIdx || m.t === this.meIdx) sfx.thud();
      if (t.boss && by && !by.boss) by.ch.express('happy', 0.8);
    }
    // wraps and freezes are visible on the body
    if (by?.bp && (by.st?.family === 'tether' || by.st?.slow)) t.wrapColor = by.bp.effect === 'ice' ? '#BDEBFF' : by.bp.palette[0];
  }

  onArmor(m) {
    const star = this.app.starName.toUpperCase();
    if (m.s === 'broken' || m.s === 'worn') {
      const b = this.ents.find((x) => x.boss);
      if (b) {
        this.sparks.burst(wx(b.x), 1.3, wz(b.y), ['#FFD84A', '#FFE6A8', '#FFFFFF'], 40, 6, 4);
        b.ch.setState('surprised');
        b.anim = 'hit';
        b.animUntil = performance.now() + 900;
        b.ch.express('surprised', 1.2);
      }
      this.shake = Math.max(this.shake, this.app.reduced ? 0 : 0.25);
      if (m.s === 'broken') {
        const by = this.ents[m.by];
        this.toast('PLOT ARMOR BROKEN!', this.isStar ? 'You are vulnerable. Run.' : `${by ? this.app.name(by.id) + ' cracked it. ' : ''}Hit ${star} now!`, 'win');
      } else this.toast('PLOT ARMOR WORE OFF', this.isStar ? 'You are vulnerable for a moment.' : `${star} is open. Go!`, 'win');
      sfx.crowd(false);
      sfx.ding();
    } else if (m.s === 'up') sfx.latch();
  }

  ring(x, y, r, color, dur) {
    const ring = this.rings.find((q) => q.t >= 1) || this.rings[0];
    ring.t = 0;
    ring.dur = dur;
    ring.max = r;
    ring.m.position.set(wx(x), 0.08, wz(y));
    ring.m.material.color.set(color);
    ring.m.visible = true;
  }

  // ───── input ─────
  setStick(x, y) {
    const m = Math.hypot(x, y);
    if (m > 1) {
      x /= m;
      y /= m;
    }
    x = Math.round(x * 20) / 20;
    y = Math.round(y * 20) / 20;
    this.stick = { x, y };
    const st = this.sent;
    if (st.x === x && st.y === y) return;
    const now = performance.now();
    const flush = () => {
      st.timer = 0;
      if (st.x === this.stick.x && st.y === this.stick.y) return;
      st.x = this.stick.x;
      st.y = this.stick.y;
      st.at = performance.now();
      send({ t: 'in', k: 'mv', x: st.x, y: st.y });
    };
    if (now - st.at >= 45) flush();
    else if (!st.timer) st.timer = setTimeout(flush, 45 - (now - st.at));
  }

  act() {
    if (this.phase() !== 'play' || this.defeated) return;
    send({ t: 'in', k: 'act' });
    const me = this.ents[this.meIdx];
    this.hud?.actBtn?.classList.remove('press');
    void this.hud?.actBtn?.offsetWidth;
    this.hud?.actBtn?.classList.add('press');
    haptic(8);
    if (me && me.alive && (me.cd || 0) <= 60 && performance.now() - this.localActAt > (me.st?.cd || 600) * 0.9) {
      // immediate local acting; the server decides what it hits
      this.localActAt = performance.now();
      if (Math.hypot(this.stick.x, this.stick.y) > 0.25) me.tface = Math.atan2(this.stick.x, this.stick.y);
      this.playAct(me, me.st?.windup);
    }
  }

  boost() {
    if (!this.isStar || this.phase() !== 'play') return;
    send({ t: 'in', k: 'boost' });
    haptic(10);
  }

  holdAct(on) {
    clearInterval(this.actRepeat);
    if (on) {
      this.act();
      this.actRepeat = setInterval(() => this.act(), 160);
    }
  }

  releaseAll() {
    this.keys.clear();
    this.holdAct(false);
    this.thumb?.release();
    this.setStick(0, 0);
  }

  keyStick() {
    const k = this.keys;
    const x = (k.has('right') ? 1 : 0) - (k.has('left') ? 1 : 0);
    const y = (k.has('up') ? 1 : 0) - (k.has('down') ? 1 : 0);
    this.setStick(x, y);
  }

  onKey(e) {
    if (['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)) return;
    if (!this.inputLive()) return;
    const map = { a: 'left', A: 'left', ArrowLeft: 'left', d: 'right', D: 'right', ArrowRight: 'right', w: 'up', W: 'up', ArrowUp: 'up', s: 'down', S: 'down', ArrowDown: 'down' };
    const dir = map[e.key];
    if (dir) {
      e.preventDefault();
      this.keys.add(dir);
      this.keyStick();
      return;
    }
    if (e.key === ' ' || e.key === 'j' || e.key === 'J' || e.key === 'Enter') {
      e.preventDefault();
      if (!e.repeat) this.holdAct(true);
    } else if (e.key === 'Shift' || e.key === 'k' || e.key === 'K') {
      e.preventDefault();
      if (!e.repeat) this.boost();
    }
  }

  onKeyUp(e) {
    const map = { a: 'left', A: 'left', ArrowLeft: 'left', d: 'right', D: 'right', ArrowRight: 'right', w: 'up', W: 'up', ArrowUp: 'up', s: 'down', S: 'down', ArrowDown: 'down' };
    const dir = map[e.key];
    if (dir && this.keys.has(dir)) {
      this.keys.delete(dir);
      this.keyStick();
    }
    if (e.key === ' ' || e.key === 'j' || e.key === 'J' || e.key === 'Enter') this.holdAct(false);
  }

  // ───── equip screen ─────
  onItem(m) {
    if (!this.mine) this.mine = {};
    if (!m.ok) {
      this.mine.error = m.msg;
      this.equipView?.paint();
      if (m.reason === 'blocked') sfx.buzz();
      return;
    }
    this.mine.error = null;
    this.mine.bp = m.bp;
    this.mine.desc = m.desc;
    this.mine.bars = m.bars;
    this.mine.pending = Boolean(m.pending);
    if (m.upgraded) {
      this.mine.pending = false;
      sfx.ding();
    } else if (m.labMissed) this.mine.pending = false;
    else sfx.pop();
    const me = this.ents[this.meIdx];
    if (me) {
      this.equip(me, m.bp);
      me.ch.setState('victory');
      me.ch.squash(0.4);
      me.anim = 'pose';
      me.animUntil = performance.now() + 1200;
    }
    this.equipView?.paint();
  }

  equipScreen() {
    const app = this.app;
    const star = app.starName;
    const ask = this.isStar ? 'WHAT ARE YOU DEFENDING YOURSELF WITH?' : `WHAT ARE YOU BRINGING TO FIGHT ${star.toUpperCase()}?`;
    const timer = h('span', { class: 'chip ar-etime display' });
    const input = h('input', { class: 'ar-input', type: 'text', maxlength: '40', placeholder: this.isStar ? 'e.g. golden throne' : 'e.g. angry goose', autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false', enterkeyhint: 'go', 'aria-label': 'Your item' });
    const go = h('button', { class: 'ar-go', type: 'button' }, h('span', { class: 'face', text: 'BRING IT' }));
    const err = h('p', { class: 'ar-err', role: 'alert' });
    const chips = h('div', { class: 'ar-chips' });
    const card = h('div', { class: 'ar-card' });
    const lock = h('button', { class: 'btn btn-primary big block ar-lock', type: 'button' }, h('span', { class: 'face', text: 'LOCK IT IN' }));
    const roster = h('div', { class: 'ar-roster' });
    const form = h('form', { class: 'ar-form', onsubmit: (e) => e.preventDefault() }, input, go);
    const panel = h('div', { class: 'ar-equip-panel sheet', 'data-occlude': '' }, h('p', { class: 'eyebrow', text: 'Equipment check' }), h('h2', { class: 'ar-ask display', text: ask }), form, err, chips, card, lock, roster);
    const el = h('section', { class: 'ar-equip' + (app.device === 'pc' ? ' pc' : '') }, h('div', { class: 'ar-etop', 'data-topbar': '' }, h('span', { class: 'ar-ebrand display', text: 'ANYTHING GOES ARENA' }), timer), panel);
    let lastSubmit = 0;
    const submit = () => {
      const text = input.value.trim();
      const now = performance.now();
      if (!text || now - lastSubmit < 650 || this.mine?.locked) return;
      lastSubmit = now;
      send({ t: 'item', text });
      go.classList.add('busy');
      setTimeout(() => go.classList.remove('busy'), 500);
    };
    go.addEventListener('click', submit);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        submit();
      }
    });
    lock.addEventListener('click', () => {
      if (!this.mine?.bp || this.mine.locked) return;
      send({ t: 'itemLock' });
      haptic(20);
      sfx.latch();
    });
    for (const k of this.picks) {
      const c = h('button', { class: 'ar-chip', type: 'button', text: k });
      c.addEventListener('click', () => {
        if (this.mine?.locked) return;
        input.value = k;
        send({ t: 'itemPick', key: k });
      });
      chips.appendChild(c);
    }
    const view = {
      el,
      isEquip: true,
      paint: () => {
        const m = this.mine || {};
        setText(err, m.error || '');
        err.style.display = m.error ? '' : 'none';
        input.disabled = Boolean(m.locked);
        go.disabled = Boolean(m.locked);
        chips.classList.toggle('off', Boolean(m.locked));
        if (m.bp) {
          const bars = m.bars || itemBars(m.bp);
          const desc = m.desc || describeItem(m.bp, this.isStar);
          const src = { lab: 'Custom design · producers’ lab', props: 'From the prop room', improv: 'Producers improvised this one', pick: 'From the prop room', auto: 'Picked by the producers' }[m.bp.source] || '';
          const pip = (n) => h('span', { class: 'pips' }, ...[1, 2, 3, 4, 5].map((i) => h('i', { class: i <= n ? 'on' : '' })));
          card.replaceChildren(
            h('div', { class: 'ac-head' }, h('span', { class: 'ac-name display', text: m.bp.name.toUpperCase() }), h('span', { class: 'ac-verb display', text: m.bp.verb })),
            h('p', { class: 'ac-desc', text: desc }),
            h('div', { class: 'ac-bars' }, h('span', { text: 'Power' }), pip(bars.power), h('span', { text: 'Reach' }), pip(bars.reach), h('span', { text: 'Speed' }), pip(bars.speed)),
            h('p', { class: 'ac-src' + (m.pending ? ' pending' : ''), text: m.pending ? 'The producers’ lab is designing a custom version…' : src }),
          );
          card.style.display = '';
        } else {
          card.replaceChildren(h('p', { class: 'ac-empty', text: this.aiOn ? 'Type anything. The producers will build it.' : 'Type anything, or grab one from the prop room.' }));
        }
        lock.disabled = !m.bp || Boolean(m.locked);
        lock.querySelector('.face').textContent = m.locked ? 'LOCKED IN ✓' : 'LOCK IT IN';
        lock.classList.toggle('done', Boolean(m.locked));
        const waiting = this.ents.filter((e) => !e.locked && app.player(e.id)?.connected).length;
        roster.replaceChildren(
          h('p', { class: 'ar-wait', text: m.locked ? (waiting ? `Waiting for ${waiting} more…` : 'Everyone is ready!') : 'Nobody sees your item until the fight.' }),
          h('div', { class: 'ar-faces' }, ...this.ents.map((e) => h('span', { class: 'ar-face' + (e.locked ? ' ok' : '') + (e.boss ? ' star' : '') }, h('span', { class: 'af-n', text: e.id === this.me ? 'You' : app.name(e.id) }), h('span', { class: 'af-s', text: e.locked ? '✓' : '…' })))),
        );
        requestAnimationFrame(() => this.fitCamera());
      },
      update: () => {
        const left = app.remaining();
        setText(timer, left != null ? clock(left) : '');
        timer.classList.toggle('urgent', left != null && left <= 8);
      },
      mounted: () => {
        if (app.device === 'pc' && !this.mine?.locked) setTimeout(() => input.focus({ preventScroll: true }), 80);
        setTimeout(() => this.fitCamera(), 60);
        setTimeout(() => this.fitCamera(), 450);
        panel.addEventListener('animationend', () => this.fitCamera());
      },
      unmount: () => {
        this.equipView = null;
        requestAnimationFrame(() => this.fitCamera());
      },
    };
    this.equipView = view;
    view.paint();
    return view;
  }

  // ───── HUD ─────
  mountHud(root) {
    const pc = this.app.device === 'pc';
    const time = h('span', { class: 'chip ar-time display' });
    const bossName = h('span', { class: 'bb-name display' });
    const hpFill = h('span', { class: 'bb-fill' });
    const hpGhost = h('span', { class: 'bb-ghost' });
    const armorFill = h('span', { class: 'bb-armor-fill' });
    const armorTag = h('span', { class: 'bb-armor-tag', text: 'PLOT ARMOR' });
    const bossBar = h('div', { class: 'ar-bossbar' }, h('div', { class: 'bb-row' }, bossName, armorTag), h('div', { class: 'bb-track' }, hpGhost, hpFill), h('div', { class: 'bb-armor' }, armorFill));
    const top = h('div', { class: 'ar-top', 'data-topbar': '' }, time, bossBar);
    const toast = h('div', { class: 'ar-toast' }, h('p', { class: 'at-big display' }), h('p', { class: 'at-sub' }));
    const count = h('div', { class: 'ar-count display' });
    const fx = h('div', { class: 'ar-fx' });
    const arrow = h('div', { class: 'ar-arrow' }, h('span', { text: '➤' }));
    const me = h('div', { class: 'ar-me' }, h('span', { class: 'am-item display' }), h('span', { class: 'am-hp' }, h('span', { class: 'am-hp-fill' })));
    const ko = h('div', { class: 'ar-ko display' });
    const ctl = h('div', { class: 'ar-ctl' });
    const keys = h('div', { class: 'ar-keys' });
    const board = h('ol', { class: 'ar-board', 'data-occlude': '' });
    const hud = h('div', { class: 'ar-hud' + (pc ? ' pc' : '') + (this.isStar ? ' is-star' : '') }, top, fx, arrow, toast, count, ko, me, ctl, keys, board);
    root.appendChild(hud);
    this.hud = { hud, time, bossName, hpFill, hpGhost, armorFill, armorTag, bossBar, toast, count, fx, arrow, me, ko, ctl, keys, board };
    this.renderControls(true);
    this.updateHud();
    requestAnimationFrame(() => this.fitCamera());
    setTimeout(() => this.fitCamera(), 350);
    setTimeout(() => this.fitCamera(), 700);
  }

  unmountHud() {
    this.thumb?.release();
    this.thumb = null;
    this.holdAct(false);
    this.hud = null;
  }

  onDevice() {
    if (this.hud) {
      this.hud.hud.classList.toggle('pc', this.app.device === 'pc');
      this.renderControls(true);
    }
    this.fitCamera();
  }

  renderControls(force = false) {
    const e = this.hud;
    if (!e) return;
    const me = this.ents[this.meIdx];
    const key = `${this.app.device}:${me?.bp?.verb || ''}:${this.isStar}`;
    if (key === this.ctlKey && !force) return;
    this.ctlKey = key;
    this.thumb?.release();
    this.thumb = null;
    e.ctl.replaceChildren();
    e.keys.replaceChildren();
    const verb = me?.bp?.verb || 'USE';
    if (this.app.device === 'phone') {
      this.thumb = new Thumbstick((x, y) => this.setStick(x, y));
      const actBtn = h('button', { class: 'ar-act', type: 'button', 'aria-label': `${verb} (use item)` }, h('span', { class: 'aa-ring', html: '<svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="46" pathLength="100"/></svg>' }), h('span', { class: 'aa-verb display', text: verb }));
      actBtn.addEventListener('pointerdown', (ev) => {
        ev.preventDefault();
        try {
          actBtn.setPointerCapture(ev.pointerId);
        } catch {}
        this.holdAct(true);
      });
      for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) actBtn.addEventListener(t, () => this.holdAct(false));
      e.ctl.append(this.thumb.el, actBtn);
      e.actBtn = actBtn;
      if (this.isStar) {
        const boostBtn = h('button', { class: 'ar-boost', type: 'button', 'aria-label': 'Speed boost' }, h('span', { class: 'ab-t display', text: 'BOOST' }), h('span', { class: 'ab-fill' }));
        boostBtn.addEventListener('pointerdown', (ev) => {
          ev.preventDefault();
          this.boost();
        });
        e.ctl.append(boostBtn);
        e.boostBtn = boostBtn;
      }
    } else {
      e.actBtn = null;
      const rows = [['WASD', 'move'], ['Space', verb.toLowerCase()], ['Click', verb.toLowerCase()]];
      if (this.isStar) rows.push(['Shift', 'boost']);
      e.keys.append(...rows.map(([k, t]) => h('div', { class: 'ak-row' }, h('span', { class: 'keycap', text: k }), h('span', { class: 'ak-t', text: t }))));
      if (this.isStar) {
        const boostBtn = h('div', { class: 'ar-boost pc' }, h('span', { class: 'ab-t display', text: 'BOOST' }), h('span', { class: 'ab-fill' }));
        e.keys.append(boostBtn);
        e.boostBtn = boostBtn;
      }
    }
  }

  toast(big, sub, kind) {
    const t = this.hud?.toast;
    if (!t) return;
    setText(t.querySelector('.at-big'), big);
    setText(t.querySelector('.at-sub'), sub || '');
    t.className = `ar-toast on ${kind || ''}`;
    clearTimeout(this.toastT);
    this.toastT = setTimeout(() => {
      if (this.hud?.toast === t) t.className = `ar-toast ${kind || ''}`;
    }, kind === 'win' ? 2600 : 1600);
  }

  floater(e, text, kind) {
    const fx = this.hud?.fx;
    if (!fx) return;
    const el = h('span', { class: `ar-float ${kind}`, text });
    fx.appendChild(el);
    const f = { el, x: e.x + (Math.random() - 0.5) * 0.5, y: e.y, h: (e.boss ? 2.6 : 1.7) + (kind === 'num' ? -0.35 : 0), born: performance.now() };
    this.floaters.push(f);
    setTimeout(() => {
      el.remove();
      this.floaters = this.floaters.filter((q) => q !== f);
    }, 900);
    while (this.floaters.length > 24) this.floaters.shift().el.remove();
  }

  updateHud() {
    const e = this.hud;
    if (!e) return;
    const b = this.ents.find((x) => x.boss);
    const bi = this.bossInfo;
    if (b) {
      setText(e.bossName, this.app.starName.toUpperCase());
      const max = bi?.hpMax || b.hp || 1;
      const frac = Math.max(0, Math.min(1, b.hp / max));
      e.hpFill.style.transform = `scaleX(${frac.toFixed(3)})`;
      e.hpGhost.style.transform = `scaleX(${Math.max(frac, this.ghostFrac ?? frac).toFixed(3)})`;
      if (bi) {
        const af = bi.armorMax ? bi.armor / bi.armorMax : 0;
        e.armorFill.style.transform = `scaleX(${bi.aState === 0 ? af.toFixed(3) : 0})`;
        e.bossBar.classList.toggle('vuln', bi.aState !== 0);
        setText(e.armorTag, bi.aState === 0 ? 'PLOT ARMOR' : bi.aState === 1 ? 'VULNERABLE!' : 'ARMOR RETURNING');
        if (e.boostBtn) {
          const ready = bi.boostLeft <= 0;
          e.boostBtn.classList.toggle('ready', ready);
          e.boostBtn.style.setProperty('--k', String(1 - Math.min(1, bi.boostLeft / 6500)));
        }
      }
    }
    const me = this.ents[this.meIdx];
    if (me) {
      setText(e.me.querySelector('.am-item'), me.bp ? `${me.bp.name.toUpperCase()} · ${me.bp.verb}` : '');
      e.me.querySelector('.am-hp-fill').style.transform = `scaleX(${Math.max(0, Math.min(1, me.hp / (me.boss ? bi?.hpMax || me.hp || 1 : ARENA.hp))).toFixed(3)})`;
      e.me.classList.toggle('star', me.boss);
    }
    // damage board (PC side panel)
    if (this.app.device === 'pc' && this.snap) {
      const rows = this.ents.filter((x) => !x.boss).map((x) => ({ id: x.id, hp: x.hp, alive: x.alive }));
      const items = this.ents.filter((x) => !x.boss);
      if (!this.boardBuilt) {
        this.boardBuilt = true;
        e.board.replaceChildren(h('li', { class: 'ab-head', text: 'Challengers' }), ...items.map((x) => h('li', { class: x.id === this.me ? 'me' : '', dataset: { i: x.idx } }, h('span', { class: 'ab-n', text: this.app.name(x.id) }), h('span', { class: 'ab-i', text: x.bp?.name || '' }), h('span', { class: 'ab-hp' }, h('i')))));
      }
      for (const r of rows) {
        const li = e.board.querySelector(`li[data-i="${this.ents.find((x) => x.id === r.id).idx}"]`);
        if (!li) continue;
        li.classList.toggle('down', !r.alive);
        li.querySelector('.ab-hp i').style.transform = `scaleX(${Math.max(0, r.hp / ARENA.hp).toFixed(2)})`;
      }
    }
  }

  // ───── frame ─────
  gtMs() {
    const start = this.app.s?.phase?.gameStart || this.startAt;
    if (!start) return -1;
    return serverNow() - start;
  }

  frame(dt) {
    if (!this.ents.length) return;
    const now = performance.now();
    const t = now / 1000;
    const phase = this.phase();
    const age = this.snapAt ? Math.min(0.12, (now - this.snapAt) / 1000) : 0;
    const k = 1 - Math.exp(-16 * dt);
    const equip = phase === 'equip';
    for (const e of this.ents) {
      // position: chase the extrapolated server position
      const tx = e.tx + e.vx * age;
      const ty = e.ty + e.vy * age;
      if (Math.hypot(tx - e.x, ty - e.y) > 2.5) {
        e.x = tx;
        e.y = ty;
      } else {
        e.x += (tx - e.x) * k;
        e.y += (ty - e.y) * k;
      }
      let df = e.tface - e.face;
      while (df > Math.PI) df -= Math.PI * 2;
      while (df < -Math.PI) df += Math.PI * 2;
      e.face += df * (1 - Math.exp(-18 * dt));
      const ch = e.ch;
      ch.root.position.set(wx(e.x), 0, wz(e.y));
      ch.root.rotation.y = rotOf(e.face);
      if (equip) {
        // hero pose: my character faces the camera with the item up
        if (e.idx === this.meIdx) {
          ch.root.rotation.y = Math.sin(t * 0.8) * 0.35;
          if (now > e.animUntil) ch.setState(e.bp ? 'smug' : 'think');
        } else if (now > e.animUntil) ch.setState('idle');
      } else if (!e.alive) {
        e.koT += dt;
        if (!this.defeated || !e.boss) ch.setState('ko');
        ch.root.visible = e.boss || e.koT < 1.2;
      } else if (this.defeated) {
        if (!e.boss && now > e.animUntil) ch.setState('cheer');
      } else if (phase === 'results' || (phase === 'play' && this.gtMs() >= this.duration * 1000)) {
        ch.setState(e.boss ? 'victory' : 'defeat');
      } else if (now < e.animUntil && e.anim) {
        // finishing an attack / hit reaction
      } else {
        const sp = Math.hypot(e.vx, e.vy);
        if (e.flags & F_DASH) ch.setState('run', { speed: 1.4 });
        else if (sp > 0.45) ch.setState('run', { speed: Math.min(1.2, sp / ARENA.speed) });
        else ch.setState('idle');
        e.anim = null;
      }
      ch.update(dt);
      // status visuals
      const slowed = Boolean(e.flags & F_SLOW) && e.alive;
      e.wrap.visible = slowed;
      if (slowed) {
        e.wrap.rotation.y += dt * 2;
        const c = e.wrapColor || '#FFFDF6';
        e.wrap.children.forEach((r) => r.material !== undefined && r.material.color && (r.material = M(c, { rough: 0.9 })));
      }
      e.guard.visible = Boolean(e.flags & F_GUARD) && e.alive;
      const charging = Boolean(e.flags & F_CHARGE) && e.alive;
      e.tele.visible = charging;
      if (charging && e.st) {
        e.tele.position.set(wx(e.x), 0.03, wz(e.y));
        const pulse = 0.85 + Math.sin(t * 20) * 0.08;
        e.tele.scale.setScalar(e.st.range * pulse);
        e.tele.material.color.set(e.bp?.palette?.[2] || '#FFC23D');
        e.tele.material.opacity = 0.18 + Math.sin(t * 20) * 0.06;
      }
      const inv = Boolean(e.flags & F_INVULN) && e.alive;
      if (e.alive && !equip) ch.root.visible = !inv || Math.sin(t * 30) > -0.3;
      if (e.flags & F_BOOST && Math.random() < 0.4) this.sparks.burst(wx(e.x), 0.15, wz(e.y), ['#FFC23D', '#FFF4E0'], 1, 0.8, 0.6);
      // spinning held items (bees, gauntlet glow)
      const it = e.itemObj;
      if (it?.userData.spin) it.rotation.y += dt * it.userData.spin;
      this.sc.labels.set(`a${e.idx}`, ch.head, this.app.name(e.id), { star: e.boss, you: e.id === this.me, off: !e.alive, small: !e.boss && e.id !== this.me, hidden: equip });
    }
    // star's plot armor bubble
    const b = this.ents.find((x) => x.boss);
    if (this.armor && b) {
      const A = this.armor;
      const st = this.bossInfo?.aState ?? 0;
      const want = st === 0 ? 1 : st === 2 ? 0.5 + 0.5 * Math.sin(t * 25) * 0.5 : 0;
      A.k += (want - A.k) * (1 - Math.exp(-10 * dt));
      A.flash = Math.max(0, A.flash - dt * 4);
      A.g.position.set(wx(b.x), 1.15 * STAR_SCALE * 0.82, wz(b.y));
      const s = Math.max(0.001, A.k) * (1 + A.flash * 0.06);
      A.g.scale.setScalar(s * 1.02);
      A.g.visible = A.k > 0.03 && b.alive && !equip;
      A.mat.uniforms.uFlash.value = A.flash;
      A.mat.uniforms.uK.value = Math.min(1, A.k * 1.1);
      A.mat.uniforms.uT.value = t;
    }
    // projectiles (extrapolated between snapshots)
    for (const q of this.proj.values()) {
      const qa = (now - q.at) / 1000;
      q.x = q.sx + q.vx * qa;
      q.y = q.sy + q.vy * qa;
      q.m.position.set(wx(q.x), 0.75, wz(q.y));
      q.m.rotation.y = Math.atan2(q.vx, -q.vy) + Math.PI;
      if (q.m.userData.spin) q.m.rotation.x += dt * q.m.userData.spin;
      if (q.tail) {
        const len = Math.min(2.2, (now - q.born) / 1000 * 12);
        q.tail.scale.z = len;
        q.tail.position.z = len / 2;
      }
      if (now - q.born > 2500) this.removeProjectile(q.id, false);
    }
    for (const c of this.comps.values()) {
      c.t += dt;
      c.x += (c.tx - c.x) * k;
      c.y += (c.ty - c.y) * k;
      let df = c.tface - c.face;
      while (df > Math.PI) df -= Math.PI * 2;
      while (df < -Math.PI) df += Math.PI * 2;
      c.face += df * (1 - Math.exp(-12 * dt));
      c.m.position.set(wx(c.x), Math.abs(Math.sin(c.t * 14)) * 0.08, wz(c.y));
      c.m.rotation.y = rotOf(c.face);
      c.m.rotation.z = Math.sin(c.t * 14) * 0.12;
      for (const [i, leg] of (c.m.userData.legs || []).entries()) leg.rotation.x = Math.sin(c.t * 14 + i * Math.PI) * 0.7;
      if (c.m.userData.body?.userData.spin) c.m.userData.body.rotation.y += dt * 6;
    }
    for (const r of this.rings) {
      if (r.t >= 1) continue;
      r.t = Math.min(1, r.t + dt / r.dur);
      const e2 = 1 - Math.pow(1 - r.t, 3);
      r.m.scale.set(r.max * e2, r.max * e2, 1 + (1 - r.t) * 2);
      r.m.material.opacity = (1 - r.t) * 0.9;
      if (r.t >= 1) r.m.visible = false;
    }
    this.sparks.update(dt);
    this.hype = Math.max(0, (this.hype || 0) - dt * 0.25);
    const crowdHype = (this.bossInfo?.aState === 1 ? 0.5 : 0.15) + (this.hype || 0);
    this.updateCrowd(t, crowdHype);
    // camera follow
    if (this.cam) {
      const cam = this.sc.camera;
      const fp = this.followPoint(this.tmpV || (this.tmpV = new THREE.Vector3()));
      if (fp) {
        if (!this.camAt) this.camAt = fp.clone();
        this.camAt.lerp(fp, 1 - Math.exp(-(this.cam.equip ? 8 : 4.5) * dt));
        cam.position.copy(this.camAt).addScaledVector(this.cam.dir, this.cam.D);
        if (this.shake > 0) {
          this.shake = Math.max(0, this.shake - dt * 1.6);
          cam.position.x += (Math.random() - 0.5) * this.shake * 0.5;
          cam.position.y += (Math.random() - 0.5) * this.shake * 0.4;
        }
        cam.lookAt(this.camAt);
        this.sc.sun.position.set(this.camAt.x - 6, 18, this.camAt.z + 9);
        this.sc.sun.target.position.copy(this.camAt);
      }
    }
    this.sc.labels.update(this.sc.camera);
    this.frameHud(t);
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
      if (e.count.textContent !== 'FIGHT!') {
        e.count.textContent = 'FIGHT!';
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
    // boss HP ghost bar eases down after hits
    const b = this.ents.find((x) => x.boss);
    if (b && this.bossInfo) {
      const frac = b.hp / (this.bossInfo.hpMax || 1);
      this.ghostFrac = Math.max(frac, (this.ghostFrac ?? frac) - 0.004);
      e.hpGhost.style.transform = `scaleX(${this.ghostFrac.toFixed(3)})`;
    }
    // cooldown ring on the action button
    const me = this.ents[this.meIdx];
    if (e.actBtn && me?.st) {
      const frac = Math.max(0, Math.min(1, (me.cd || 0) / me.st.cd));
      e.actBtn.querySelector('circle').style.strokeDashoffset = String(frac * 100);
      e.actBtn.classList.toggle('cool', frac > 0.02);
    }
    // knocked-out overlay for me
    if (me && !me.alive && !this.defeated && phase === 'play') {
      setText(e.ko, `BACK IN ${Math.max(1, Math.ceil((me.respawn || 0) / 1000))}`);
      e.ko.classList.add('on');
    } else e.ko.classList.remove('on');
    // comic words follow the world
    const cam = this.sc.camera;
    const v = this.tmpP || (this.tmpP = new THREE.Vector3());
    const W = window.innerWidth;
    const H = window.innerHeight;
    for (const f of this.floaters) {
      const a = (performance.now() - f.born) / 900;
      v.set(wx(f.x), f.h + a * 0.8, wz(f.y)).project(cam);
      f.el.style.transform = `translate3d(${((v.x * 0.5 + 0.5) * W).toFixed(1)}px, ${((-v.y * 0.5 + 0.5) * H).toFixed(1)}px, 0) translate(-50%, -50%)`;
    }
    // off-screen pointer to the star (challengers) or nearest challenger (star)
    let target = null;
    if (me && !me.boss) target = b;
    else if (me?.boss) {
      let best = Infinity;
      for (const x of this.ents) {
        if (x.boss || !x.alive) continue;
        const d = Math.hypot(x.x - me.x, x.y - me.y);
        if (d < best) {
          best = d;
          target = x;
        }
      }
    }
    if (target && phase === 'play') {
      v.set(wx(target.x), 1, wz(target.y)).project(cam);
      const sx = (v.x * 0.5 + 0.5) * W;
      const sy = (-v.y * 0.5 + 0.5) * H;
      const fr = this.freeRect();
      const inside = sx > fr.l + 20 && sx < fr.r - 20 && sy > fr.t + 20 && sy < fr.b - 20 && v.z < 1;
      if (!inside) {
        const cx = (fr.l + fr.r) / 2;
        const cy = (fr.t + fr.b) / 2;
        const ang = Math.atan2(sy - cy, sx - cx);
        const rx = (fr.r - fr.l) / 2 - 30;
        const ry = (fr.b - fr.t) / 2 - 30;
        const kx = Math.abs(Math.cos(ang)) > 1e-3 ? rx / Math.abs(Math.cos(ang)) : Infinity;
        const ky = Math.abs(Math.sin(ang)) > 1e-3 ? ry / Math.abs(Math.sin(ang)) : Infinity;
        const r = Math.min(kx, ky);
        e.arrow.style.transform = `translate3d(${(cx + Math.cos(ang) * r).toFixed(0)}px, ${(cy + Math.sin(ang) * r).toFixed(0)}px, 0) translate(-50%, -50%) rotate(${ang}rad)`;
        e.arrow.classList.add('on');
        e.arrow.classList.toggle('star', me && !me.boss);
      } else e.arrow.classList.remove('on');
    } else e.arrow.classList.remove('on');
    this.thumb?.frame();
  }

  // ───── test harness ─────
  botEquip() {
    if (this.mine?.locked) return;
    const pool = ['angry goose', 'toilet paper', 'giant frying pan', 'sword', 'shopping cart', 'cosmic gauntlet', 'water balloon', 'pool noodle', 'magnet', 'super soaker', 'trash can lid', 'rubber chicken'];
    const pick = pool[(this.meIdx * 5 + Math.floor(Math.random() * 3)) % pool.length];
    send({ t: 'item', text: pick });
    setTimeout(() => send({ t: 'itemLock' }), 900 + Math.random() * 1200);
  }

  bot(now, skill = 0.8) {
    if (this.phase() !== 'play' || !this.snap) return;
    const me = this.ents[this.meIdx];
    if (!me || !me.alive || !me.st) return;
    if (now - (this.botAt || 0) < 120 + (1 - skill) * 200) return;
    this.botAt = now;
    let tgt = null;
    if (!me.boss) tgt = this.ents.find((x) => x.boss);
    else {
      let best = Infinity;
      for (const x of this.ents) {
        if (x.boss || !x.alive) continue;
        const d = Math.hypot(x.x - me.x, x.y - me.y);
        if (d < best) {
          best = d;
          tgt = x;
        }
      }
    }
    if (!tgt) return this.setStick(0, 0);
    const dx = tgt.x - me.x;
    const dy = tgt.y - me.y;
    const d = Math.hypot(dx, dy) || 1;
    const fam = me.st.family;
    const want = ['melee', 'shield', 'dash', 'pulse'].includes(fam) ? me.st.range * 0.8 + 0.6 : Math.min(me.st.range * 0.7, 6);
    const wob = (1 - skill) * (Math.random() - 0.5) * 1.5;
    if (d > want) this.setStick(dx / d + wob, dy / d + wob);
    else this.setStick((-dy / d) * 0.6 + wob, (dx / d) * 0.6);
    if (d < want + 1.2 && Math.random() < 0.6 * skill + 0.2) {
      send({ t: 'in', k: 'act' });
    }
    if (me.boss && Math.random() < 0.03) this.boost();
  }

  dispose() {
    window.removeEventListener('keydown', this.onKey);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('pointerdown', this.onCanvasDown);
    clearTimeout(this.toastT);
    clearTimeout(this.sent.timer);
    clearInterval(this.actRepeat);
    this.thumb?.release();
    this.sc.labels.clear();
    this.sc.labels.root.remove();
    this.scene.traverse((o) => {
      if (o.isInstancedMesh) o.dispose();
    });
  }
}

/**
 * Floating thumbstick for the left thumb: touch anywhere in the left zone,
 * that point becomes the centre. Only the first finger drives it, so the
 * right thumb can attack at the same time.
 */
class Thumbstick {
  constructor(onMove) {
    this.onMove = onMove;
    this.pid = null;
    this.R = 52;
    this.knob = h('span', { class: 'ts-knob' });
    this.base = h('span', { class: 'ts-base' }, this.knob);
    this.el = h('div', { class: 'ar-stick', 'aria-label': 'Move' }, this.base, h('span', { class: 'ts-hint', text: 'drag to move' }));
    this.el.addEventListener('pointerdown', (e) => this.down(e));
    this.el.addEventListener('pointermove', (e) => this.move(e));
    for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) this.el.addEventListener(t, (e) => this.up(e));
  }
  down(e) {
    if (this.pid != null) return;
    e.preventDefault();
    this.pid = e.pointerId;
    try {
      this.el.setPointerCapture(e.pointerId);
    } catch {}
    const r = this.el.getBoundingClientRect();
    this.ox = e.clientX;
    this.oy = e.clientY;
    this.base.style.setProperty('--bx', `${(e.clientX - r.left).toFixed(0)}px`);
    this.base.style.setProperty('--by', `${(e.clientY - r.top).toFixed(0)}px`);
    this.el.classList.add('held', 'used');
  }
  move(e) {
    if (e.pointerId !== this.pid) return;
    let dx = (e.clientX - this.ox) / this.R;
    let dy = -(e.clientY - this.oy) / this.R;
    const m = Math.hypot(dx, dy);
    if (m > 1) {
      // drag the centre along so reversing never needs a long trip back
      this.ox = e.clientX - (dx / m) * this.R;
      this.oy = e.clientY + (dy / m) * this.R;
      const r = this.el.getBoundingClientRect();
      this.base.style.setProperty('--bx', `${(this.ox - r.left).toFixed(0)}px`);
      this.base.style.setProperty('--by', `${(this.oy - r.top).toFixed(0)}px`);
      dx /= m;
      dy /= m;
    }
    const dz = Math.hypot(dx, dy) < 0.12;
    this.knob.style.setProperty('--kx', `${(dx * this.R * 0.8).toFixed(1)}px`);
    this.knob.style.setProperty('--ky', `${(-dy * this.R * 0.8).toFixed(1)}px`);
    this.onMove(dz ? 0 : dx, dz ? 0 : dy);
  }
  up(e) {
    if (e.pointerId !== this.pid) return;
    this.release();
  }
  release() {
    if (this.pid == null) return;
    this.pid = null;
    this.el.classList.remove('held');
    this.base.style.removeProperty('--bx');
    this.base.style.removeProperty('--by');
    this.knob.style.setProperty('--kx', '0px');
    this.knob.style.setProperty('--ky', '0px');
    this.onMove(0, 0);
  }
  frame() {}
}

// ───── how-to practice: walk to the dummy and use your hands on it ─────
export function arenaPractice(app) {
  const pc = () => app.device === 'pc';
  const me = { x: 0.2, y: 0.7, face: 0 };
  const dummy = { x: 0.7, y: 0.32, hit: 0, wob: 0 };
  let hits = 0;
  let moved = false;
  const prompt = h('p', { class: 'sp-prompt' });
  const meEl = h('span', { class: 'apr-me' });
  const dumEl = h('span', { class: 'apr-dummy' }, h('span', { class: 'apr-face', text: '◕‿◕' }));
  const word = h('span', { class: 'apr-word display' });
  const field = h('div', { class: 'apr-field' }, dumEl, meEl, word);
  const stick = new Thumbstick((x, y) => {
    inp.x = x;
    inp.y = y;
  });
  const actBtn = h('button', { class: 'apr-act display', type: 'button', text: 'BONK' });
  const ctl = h('div', { class: 'apr-ctl' }, stick.el, actBtn);
  const chips = h('div', { class: 'p-chips' });
  const el = h('div', { class: 'practice ar-practice' }, h('p', { class: 'eyebrow', text: 'Try it: walk up and bonk' }), prompt, field, ctl, chips);
  const inp = { x: 0, y: 0 };
  const keys = new Set();
  const bonk = () => {
    const d = Math.hypot(dummy.x - me.x, dummy.y - me.y);
    meEl.classList.remove('swing');
    void meEl.offsetWidth;
    meEl.classList.add('swing');
    if (d < 0.2) {
      hits++;
      dummy.wob = 1;
      word.textContent = ['BONK!', 'WHACK!', 'BOP!'][hits % 3];
      word.classList.remove('pop');
      void word.offsetWidth;
      word.classList.add('pop');
      sfx.bonk();
      haptic(15);
      if (hits === 3) {
        sfx.ding();
        app.stage.express(app.s.you, 'happy', 0.8);
      }
    } else sfx.swoosh();
    paint();
  };
  actBtn.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    bonk();
  });
  const onKey = (e) => {
    if (['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)) return;
    const map = { a: 'l', A: 'l', ArrowLeft: 'l', d: 'r', D: 'r', ArrowRight: 'r', w: 'u', W: 'u', ArrowUp: 'u', s: 'dn', S: 'dn', ArrowDown: 'dn' };
    if (e.key === ' ' && e.type === 'keydown') {
      e.preventDefault();
      if (!e.repeat) bonk();
      return;
    }
    const d = map[e.key];
    if (!d) return;
    e.preventDefault();
    if (e.type === 'keydown') keys.add(d);
    else keys.delete(d);
    inp.x = (keys.has('r') ? 1 : 0) - (keys.has('l') ? 1 : 0);
    inp.y = (keys.has('u') ? 1 : 0) - (keys.has('dn') ? 1 : 0);
  };
  window.addEventListener('keydown', onKey);
  window.addEventListener('keyup', onKey);
  function paint() {
    if (hits >= 3) prompt.innerHTML = '<b>That is the arena.</b> Your real item gets its own move.';
    else if (!moved) prompt.textContent = pc() ? 'Use WASD to walk to the dummy' : 'Drag on the left to walk to the dummy';
    else prompt.textContent = pc() ? 'Press Space when you are close' : 'Tap BONK when you are close';
    actBtn.style.display = pc() ? 'none' : '';
    stick.el.style.display = pc() ? 'none' : '';
    chips.replaceChildren(h('span', { class: 'p-chip' + (moved ? ' ok' : ''), text: moved ? '✓ Move' : 'Move' }), h('span', { class: 'p-chip' + (hits >= 3 ? ' ok' : ''), text: hits >= 3 ? '✓ Hit ×3' : `Hit ${hits}/3` }));
  }
  paint();
  const off = onFrame((dt) => {
    const sp = 0.42;
    me.x = Math.max(0.06, Math.min(0.94, me.x + inp.x * sp * dt));
    me.y = Math.max(0.08, Math.min(0.92, me.y - inp.y * sp * dt));
    if (Math.hypot(inp.x, inp.y) > 0.2) {
      me.face = Math.atan2(inp.x, inp.y);
      if (!moved) {
        moved = true;
        paint();
      }
    }
    dummy.wob = Math.max(0, dummy.wob - dt * 3);
    meEl.style.left = `${me.x * 100}%`;
    meEl.style.top = `${me.y * 100}%`;
    meEl.style.setProperty('--rot', `${me.face}rad`);
    dumEl.style.left = `${dummy.x * 100}%`;
    dumEl.style.top = `${dummy.y * 100}%`;
    dumEl.style.setProperty('--wob', `${Math.sin(dummy.wob * 18) * dummy.wob * 18}deg`);
    word.style.left = `${dummy.x * 100}%`;
    word.style.top = `${dummy.y * 100 - 12}%`;
    dumEl.classList.toggle('near', Math.hypot(dummy.x - me.x, dummy.y - me.y) < 0.2);
  });
  return {
    el,
    dispose() {
      off();
      stick.release();
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onKey);
    },
  };
}
