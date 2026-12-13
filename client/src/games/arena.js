// Anything Goes Arena — client. A round toy stage under the show lights:
// everyone versus the star. The server owns the fight; phones draw it,
// smooth it, and dress it up with comic hit words, sparks and acting.
import * as THREE from 'three';
import { BaseScene, setScene, onFrame } from '../render/engine.js';
import { G, M, basic, mesh, canvasTexture, blobShadow } from '../render/kit.js';
import { Character } from '../render/character.js';
import { Labels } from '../render/labels.js';
import { ARENA, statsFor, interpretItem, PICKS } from '../../../shared/arena.js';
import { send, serverNow } from '../net.js';
import { h, setText } from '../ui/dom.js';
import { sfx, crowd, haptic } from '../audio.js';
import { clock } from '../ui/util.js';
import { Coach } from '../ui/coach.js';
import { buildItem, buildProjectile, buildCompanion, EFFECT_COLORS } from './arena-items.js';
import { designById } from '../../../shared/characters.js';
import { Sparks } from '../render/sparks.js';

const F_ALIVE = 1;
const F_SLOW = 2;
const F_GUARD = 4;
const F_DASH = 8;
const F_CHARGE = 16;
const F_BOOST = 32;
const F_INVULN = 128;
const STAR_SCALE = 1.5;
const CH_SCALE = 0.92;
// Brennan is one against everybody: his camera shows more of the floor so he
// sees who is coming. Presentation only; reach, damage and scoring are untouched.
const STAR_VIEW = 6;

// The equip step, simplified: six big tiles (one already picked for you),
// typing your own item is still there for the brave.
const TILE_KEYS = ['frying pan', 'water balloon', 'angry goose', 'shopping cart', 'toilet paper', 'cosmic gauntlet'];
// Tap nothing and you still get something easy and loud (varied per player).
const DEFAULT_KEYS = ['frying pan', 'water balloon', 'shopping cart', 'angry goose'];
const STAR_DEFAULT = 'frying pan';
const SHAPE_EMOJI = {
  pan: '🍳', sword: '⚔️', bat: '🏏', hammer: '🔨', roll: '🧻', goose: '🦆', creature: '🐶', cart: '🛒', gauntlet: '🧤', shield: '🛡️', wand: '🪄',
  pillow: '🛏️', fish: '🐟', blaster: '💦', umbrella: '☂️', broom: '🧹', guitar: '🎸', pie: '🥧', banana: '🍌', magnet: '🧲', horn: '📯', noodle: '🏊',
  book: '📚', boot: '👢', bees: '🐝', baguette: '🥖', sign: '🪧', cactus: '🌵', trophy: '🏆',
};
const emojiFor = (bp) => (bp?.shape === 'ball' ? (bp.effect === 'splash' ? '🎈' : '⚽') : SHAPE_EMOJI[bp?.shape] || '🎁');
// What the item does, in words a first-timer gets instantly.
const HOW = {
  melee: 'Hit them up close',
  projectile: 'Throw it from far away',
  spray: 'Sprays three shots',
  tether: 'Wraps them up and slows them',
  pull: 'Yanks them over to you',
  dash: 'Ram right into them',
  pulse: 'Big blast all around you',
  companion: 'A buddy chases them down',
  shield: 'Block, then bash',
};
const howFor = (bp, boss) => {
  const st = statsFor(bp, boss);
  return HOW[bp.family] + (st.cd >= 3000 ? ' · slow recharge' : st.cd <= 800 ? ' · super fast' : '');
};
// Goofy word pops
const OUCH = ['OOF!', 'OUCH!', 'YIKES!', 'HEY!', 'RUDE!', 'OW OW OW!', 'NOT THE FACE!'];
const KO_WORDS = ['SPLAT!', 'BONKED!', 'BYE BYE!', 'YEET!', 'KO!'];
const HIT_SFX = { metal: 'bonk', wood: 'bonk', splash: 'splat', squish: 'splat', feather: 'squeak', paper: 'swoosh', sound: 'honk', spark: 'zap', cosmic: 'zap', ice: 'bonk', leaf: 'pop', heat: 'whoosh' };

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
    this.itemSentAt = -1e9;
    this.combo = 0;
    this.comboAt = -1e9;
    this.crowdAt = -1e9;
    this.kick = 0;
    this.zoomK = 0;
    this.lastHitByMe = -1e9;
    this.starHitAt = -1e9;
    this.boostSentAt = -1e9;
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

  /** The 3-2-1 job card (app.js) keys off this. */
  jobRole() {
    return this.isStar ? 'star' : 'all';
  }

  /** Audience reactions (speaker device only), spaced so they land as reactions, not noise. */
  react(kind, gap = 2.4, opts) {
    const now = performance.now();
    if (now - this.crowdAt < gap * 1000) return;
    this.crowdAt = now;
    crowd[kind]?.(opts);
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
    this.sparks = new Sparks(sc, 640);
    this.sparks.pts.material.size = 0.5;
    // reusable shockwave rings
    for (let i = 0; i < 12; i++) {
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
    const view = equip ? 1.05 * cs : this.viewR();
    const pts = [];
    if (equip) {
      for (const [x, y, z] of [[-1, 0, 0], [1, 0, 0], [0, 2.3, 0], [0, -0.05, 0.6]]) pts.push(new THREE.Vector3(x * view, y * cs, z * cs));
    } else {
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        pts.push(new THREE.Vector3(Math.cos(a) * view, 0, Math.sin(a) * view));
        // heads too: someone standing at the far edge (Brennan is tall) stays below the top bar
        if (Math.sin(a) < 0) pts.push(new THREE.Vector3(Math.cos(a) * view, 2.4, Math.sin(a) * view));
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

  /** Radius of floor this screen shows around its follow point. */
  viewR() {
    return this.isStar ? STAR_VIEW : ARENA.view;
  }

  /** Hit-stop: the fighters freeze for a beat on a big hit (never back to back). */
  hitStop(ms) {
    if (this.app.reduced) return;
    const now = performance.now();
    if (now < (this.stopReady || 0)) return;
    this.stopUntil = now + ms;
    this.stopReady = now + ms + 220;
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
    const star = this.ents.find((e) => e.boss);
    if (this.defeated && star) {
      // everyone watches the star go flying
      fx = star.x;
      fy = star.y;
    } else if (!me.boss) {
      const b = star;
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
    const lim = ARENA.R - this.viewR() * 0.55;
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
    m.scale.multiplyScalar(1.5);
    this.scene.add(m);
    const trail = EFFECT_COLORS[e?.bp?.effect] || EFFECT_COLORS.spark;
    const q = { id, owner, m, sx: x, sy: y, x, y, vx, vy, at: performance.now(), born: performance.now(), kind, trail };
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
      this.sparks.burst(wx(x ?? q.x), 0.6, wz(y ?? q.y), fx, 16, 3.5, 2.5);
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
        if (m.i === this.meIdx) this.watchWhiff(e);
        if (m.i === this.meIdx && performance.now() - this.localActAt < 260) break; // already acting locally
        this.playAct(e, m.w);
        break;
      }
      case 'ar_shot': {
        if (!this.proj.has(m.id)) this.spawnProjectile(m.id, m.i, m.x, m.y, m.vx, m.vy);
        if (m.i === this.meIdx) sfx.swoosh();
        break;
      }
      case 'ar_gone': {
        const q = this.proj.get(m.id);
        this.removeProjectile(m.id, true, m.x, m.y);
        // a throw at the star that just missed: everybody sees the WHIFF
        const owner = q && this.ents[q.owner];
        const b = this.ents.find((x) => x.boss);
        if (owner && !owner.boss && b?.alive && !this.defeated && performance.now() - (owner.lastLandAt || 0) > 120) {
          const d = Math.hypot(m.x - b.x, m.y - b.y);
          if (d < 2.2 && performance.now() - (owner.whiffAt || 0) > 1200) {
            owner.whiffAt = performance.now();
            this.floater({ x: m.x, y: m.y, boss: false }, 'WHIFF!', 'whiff');
            if (q.owner === this.meIdx) sfx.squeak();
            this.react('ooh', 3.5, { gain: 0.6 });
          }
        }
        break;
      }
      case 'ar_comp': {
        const e = this.ents[m.i];
        if (e?.bp?.shape === 'goose') {
          this.floater(e, 'HONK!', 'word');
          this.react('laugh', 2.5);
        }
        break;
      }
      case 'ar_poof':
        this.removeCompanion(m.id);
        break;
      case 'ar_pulse':
        this.ring(m.x, m.y, m.r, this.ents[m.i]?.bp?.palette?.[2] || '#FFC23D', 0.55);
        this.ring(m.x, m.y, m.r * 0.6, '#FFFFFF', 0.4);
        this.shake = Math.max(this.shake, this.app.reduced ? 0 : 0.35);
        this.floater(this.ents[m.i] || { x: m.x, y: m.y }, 'KABOOM!', 'big');
        sfx.crash();
        break;
      case 'ar_hit':
        this.onHit(m);
        break;
      case 'ar_ko':
        this.onKo(m);
        break;
      case 'ar_spawn':
        if (m.i === this.meIdx) {
          sfx.pop();
          sfx.boing();
          haptic(15);
        }
        break;
      case 'ar_armor':
        this.onArmor(m);
        break;
      case 'ar_boost': {
        const e = this.ents[m.i];
        if (e) {
          e.ch.squash(0.35);
          this.sparks.burst(wx(e.x), 0.2, wz(e.y), ['#FFC23D', '#FFFFFF'], 12, 3, 1);
          this.floater(e, 'ZOOM!', 'zoom');
          sfx.whoosh();
        }
        break;
      }
      case 'ar_defeat':
        this.onDefeat(m);
        break;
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
    else if (!e.boss) e.ch.express('angry', 0.5);
    if (e.idx === this.meIdx) {
      const verbSfx = { melee: sfx.swoosh, projectile: sfx.swoosh, spray: sfx.zap, tether: sfx.swoosh, pull: sfx.zap, dash: sfx.whoosh, pulse: sfx.zap, companion: sfx.pop, shield: sfx.latch };
      (verbSfx[fam] || sfx.swoosh)();
    }
  }

  /** My own close-range swing that hits nothing near the star: WHIFF. */
  watchWhiff(me) {
    const fam = me.st?.family;
    if (!fam || !['melee', 'dash'].includes(fam) || me.boss) return;
    const at = performance.now();
    if (at - (this.whiffAt || 0) < 1500) return;
    clearTimeout(this.whiffT);
    this.whiffT = setTimeout(() => {
      if (this.lastHitByMe > at || this.defeated || this.phase() !== 'play') return;
      const b = this.ents.find((x) => x.boss);
      if (!b?.alive || !me.alive) return;
      if (Math.hypot(b.x - me.x, b.y - me.y) - ARENA.bossR < me.st.range + 2.2) {
        this.whiffAt = performance.now();
        this.floater(me, 'WHIFF!', 'whiff');
        sfx.squeak();
      }
    }, (me.st.windup || 100) + (fam === 'dash' ? me.st.dashMs + 120 : 220));
  }

  onHit(m) {
    const t = this.ents[m.t];
    const by = this.ents[m.by];
    if (!t) return;
    const now = performance.now();
    const mine = m.by === this.meIdx;
    const onMe = m.t === this.meIdx;
    if (by) by.lastLandAt = now;
    if (mine) this.lastHitByMe = now;
    if (t.boss) this.starHitAt = now;
    const fx = EFFECT_COLORS[m.fx] || EFFECT_COLORS.spark;
    const hx = wx(t.x);
    const hz = wz(t.y);
    const hy = t.boss ? 1.4 : 0.9;
    const calm = this.app.reduced;
    if (m.armor) {
      // the star's shield soaks it
      this.sparks.burst(hx, hy, hz, ['#FFD84A', '#FFFFFF'], mine ? 14 : 8, 3, 2);
      if (this.armor) this.armor.flash = 1;
      t.ch.squash(-0.2);
      this.floater(t, mine ? 'CLANG!' : 'CLANG', mine ? 'armor mine' : 'armor');
      if (mine) {
        sfx.bonk();
        haptic(12);
        this.bumpCombo(t);
        this.kick = calm ? 0 : Math.max(this.kick, 0.5);
      } else if (onMe) sfx.bonk();
    } else if (m.g) {
      this.sparks.burst(hx, hy, hz, ['#BFE6FF', '#FFFFFF'], 6, 2, 1.5);
      this.floater(t, 'BLOCKED!', 'armor');
      if (mine || onMe) sfx.latch();
    } else {
      const big = m.d >= 20;
      this.sparks.burst(hx, hy, hz, fx, mine ? 34 : 20, mine ? 6 : 4.5, 4);
      this.sparks.burst(hx, hy, hz, ['#FFFFFF'], big ? 18 : 8, big ? 7.5 : 5, 2);
      this.ring(t.x, t.y, big ? 2.6 : 1.5, fx[0], big ? 0.45 : 0.3);
      if (big) this.ring(t.x, t.y, 1.4, '#FFFFFF', 0.3);
      if (t.ch.state === 'hit') t.ch.stateT = 0;
      t.ch.setState('hit', { blend: 0.04 });
      t.anim = 'hit';
      t.animUntil = now + (t.boss ? 380 : 320);
      t.ch.squash(t.boss ? -0.6 : -0.45);
      t.ch.express('hurt', t.boss ? 1 : 0.7);
      if (by) this.floater(t, `${by.bp?.verb || 'BONK'}!`, mine ? 'mine' : by.boss ? 'boss' : big ? 'big' : 'word');
      this.floater(t, `-${m.d}`, 'num');
      // the star yelps now and then (same word on every screen)
      if (t.boss) {
        this.starHits = (this.starHits || 0) + 1;
        if (big || this.starHits % 3 === 0) setTimeout(() => this.floater(t, OUCH[this.starHits % OUCH.length], 'ouch'), 140);
      }
      if (mine) {
        (sfx[HIT_SFX[m.fx]] || sfx.bonk)();
        sfx.thud();
        if (big) sfx.crash();
        haptic(big ? [20, 30, 40] : 18);
        if (t.boss) this.bumpCombo(t);
        this.kick = calm ? 0 : Math.max(this.kick, big ? 1 : 0.6);
        this.shake = Math.max(this.shake, calm ? 0 : big ? 0.45 : 0.2);
        this.hitStop(big ? 110 : 45);
      }
      if (onMe) {
        sfx.thud();
        if (big) sfx.crash();
        haptic(big ? [30, 30, 60] : 30);
        this.shake = Math.max(this.shake, calm ? 0 : big ? 0.5 : 0.3);
        if (big) this.hitStop(110);
      }
      if (!mine && !onMe) {
        // everyone else still feels the big ones
        if (big) sfx.bonk();
        this.shake = Math.max(this.shake, calm ? 0 : big ? 0.25 : t.boss ? 0.08 : 0);
        if (big) this.hitStop(70);
      }
      if (t.boss && by && !by.boss) by.ch.express('joy', 0.9);
      // the room reacts: big hits get an OOH, the rest a laugh now and then
      if (t.boss) {
        if (big) this.react('ooh', 1.6);
        else if (Math.random() < 0.3) this.react('laugh', 3);
      } else if (big) this.react('ooh', 2.5);
    }
    // wraps and freezes are visible on the body
    if (by?.bp && (by.st?.family === 'tether' || by.st?.slow)) t.wrapColor = by.bp.effect === 'ice' ? '#BDEBFF' : by.bp.palette[0];
  }

  /** Back-to-back hits on the star climb a little coin scale. */
  bumpCombo(t) {
    const now = performance.now();
    this.combo = now - this.comboAt < 1800 ? this.combo + 1 : 1;
    this.comboAt = now;
    if (this.combo >= 2) {
      sfx.good(this.combo - 2);
      if (this.combo >= 3) this.floater(t, this.combo >= 6 ? `x${this.combo} UNSTOPPABLE!` : `x${this.combo} COMBO!`, 'combo');
    }
  }

  onKo(m) {
    const e = this.ents[m.i];
    if (!e) return;
    const calm = this.app.reduced;
    e.alive = false;
    e.koT = 0.001;
    e.ch.setState('ko');
    this.sparks.burst(wx(e.x), 1, wz(e.y), ['#FFD84A', '#FFFFFF', '#FF6B57'], 40, 6.5, 5);
    this.ring(e.x, e.y, 3, '#FF6B57', 0.55);
    this.ring(e.x, e.y, 1.8, '#FFFFFF', 0.4);
    this.hitStop(140);
    this.shake = Math.max(this.shake, calm ? 0 : 0.3);
    this.koN = (this.koN || 0) + 1;
    this.floater(e, KO_WORDS[this.koN % KO_WORDS.length], 'ko');
    const b = this.ents[m.by];
    if (b?.boss) {
      // the star flexes over every knockout
      b.ch.express('smug', 1.6);
      b.ch.setState('victory');
      b.anim = 'pose';
      b.animUntil = performance.now() + 650;
    }
    if (m.i === this.meIdx) {
      haptic([40, 50, 90]);
      sfx.crash();
      setTimeout(() => sfx.sad(), 250);
      this.shake = Math.max(this.shake, calm ? 0 : 0.6);
    } else if (m.by === this.meIdx) {
      sfx.ding();
      sfx.crash();
      haptic([20, 30, 20]);
      this.floater(b || e, 'GOT ONE!', 'combo');
      this.shake = Math.max(this.shake, calm ? 0 : 0.45);
    } else sfx.thud();
    this.react(Math.random() < 0.5 ? 'ooh' : 'laugh', 1.8);
  }

  onArmor(m) {
    const star = this.app.starName.toUpperCase();
    const b = this.ents.find((x) => x.boss);
    if (m.s === 'broken' || m.s === 'worn') {
      if (b) {
        this.sparks.burst(wx(b.x), 1.3, wz(b.y), ['#FFD84A', '#FFE6A8', '#FFFFFF'], 46, 6, 4);
        b.ch.setState('surprised');
        b.anim = 'hit';
        b.animUntil = performance.now() + 900;
        b.ch.express('surprised', 1.4);
      }
      this.shake = Math.max(this.shake, this.app.reduced ? 0 : 0.3);
      if (m.s === 'broken') {
        const by = this.ents[m.by];
        const mine = m.by === this.meIdx;
        const sub = this.isStar ? 'RUN!!' : mine ? `YOU DID THAT! HIT ${star}!` : `${by ? this.app.name(by.id) + ' broke it! ' : ''}HIT ${star}!`;
        this.toast('SHIELD SMASHED!', sub, 'win');
        if (mine) {
          sfx.cash();
          haptic([30, 30, 60]);
        }
        crowd.cheer({ gain: 0.85 });
      } else {
        this.toast('SHIELD WORE OFF!', this.isStar ? 'RUN!!' : `${star} IS OPEN! GO!`, 'win');
        this.react('ooh', 0.5);
      }
      sfx.crash();
      if (!this.isStar) sfx.ding();
      else sfx.buzz();
    } else if (m.s === 'up') {
      sfx.latch();
      if (b) this.floater(b, 'SHIELD UP!', 'armor');
      this.react('aww', 1.2, { gain: 0.6 });
    }
  }

  /** The final hit: the loudest two seconds of the night. */
  onDefeat(m) {
    const now = performance.now();
    const b = this.ents.find((x) => x.boss);
    const calm = this.app.reduced;
    this.defeated = true;
    this.defeatAt = now;
    this.holdAct(false);
    if (b) {
      b.ch.express('hurt', 5);
      this.sparks.burst(wx(b.x), 1.6, wz(b.y), ['#FFD84A', '#FF6B57', '#47B5FF', '#C5F23A', '#FFFFFF'], 70, 8, 6);
      if (calm) b.ch.setState('defeat');
      else {
        b.ch.setState('hit', { blend: 0.04 });
        this.launch = { t0: now, landed: false };
      }
    }
    const by = this.ents[m.by];
    const mine = m.by === this.meIdx;
    this.finalByMe = mine;
    this.hud?.hud.classList.add('over');
    const star = this.app.starName.toUpperCase();
    const who = by ? this.app.name(by.id).toUpperCase() : 'SOMEBODY';
    const sub = this.isStar ? 'YOU GOT BONKED!' : mine ? `YOU GOT ${star}!!!` : `${who} GOT ${star}!`;
    const sp = this.hud?.splash;
    if (sp) {
      setText(sp.querySelector('.asp-sub'), sub);
      sp.className = `ar-splash on${mine ? ' mine' : ''}${this.isStar ? ' star' : ''}`;
    }
    const fl = this.hud?.flash;
    if (fl && !calm) {
      fl.classList.remove('on');
      void fl.offsetWidth;
      fl.classList.add('on');
    }
    for (const e of this.ents) if (!e.boss) e.ch.setState('cheer');
    this.shake = calm ? 0 : 0.9;
    this.hype = 1;
    sfx.crash();
    setTimeout(() => sfx.fanfare(), 200);
    if (mine) {
      sfx.cash();
      haptic([80, 50, 80, 50, 200]);
    } else if (this.isStar) {
      setTimeout(() => sfx.sad(), 500);
      haptic([60, 60, 220]);
    } else haptic([40, 30, 60]);
    crowd.gong();
    setTimeout(() => crowd.cheer(), 120);
    setTimeout(() => crowd.applause(true), 800);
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
    if (m > 0.3 && this.coach && !this.coachWalked && this.app.s?.phase?.name === 'play') {
      this.coachWalked = true;
      const star = () => this.app.name(this.app.s.starId).toUpperCase();
      this.coach.set({
        target: () => (this.app.device === 'pc' ? this.hud?.keys : this.hud?.actBtn),
        text: () => (this.app.device === 'pc' ? 'HOLD SPACE TO HIT' : this.isStar ? 'HOLD TO HIT BACK' : `HOLD TO HIT ${star()}`),
        move: 'hold',
      });
    }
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
      // turn the way the server's auto-aim will: at the star when in reach
      const b = !me.boss && this.ents.find((x) => x.boss);
      if (b?.alive && Math.hypot(b.x - me.x, b.y - me.y) - ARENA.bossR <= this.reachOf(me) + 1.5) me.tface = Math.atan2(b.x - me.x, b.y - me.y);
      else if (Math.hypot(this.stick.x, this.stick.y) > 0.25) me.tface = Math.atan2(this.stick.x, this.stick.y);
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
      if (this.app.s?.phase?.name === 'play') this.coach?.done();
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
      this.mine.error = m.reason === 'slow' ? 'Easy, tiger: one at a time.' : m.msg;
      this.equipView?.paint();
      if (m.reason === 'blocked') sfx.buzz();
      return;
    }
    this.mine.error = null;
    this.mine.bp = m.bp;
    this.mine.pending = Boolean(m.pending);
    // a typed item moves the highlight (onto a tile, if they typed one of them)
    if (m.bp.source !== 'pick') this.mine.pickKey = TILE_KEYS.find((k) => k === String(m.bp.name).toLowerCase()) || null;
    if (m.upgraded) {
      this.mine.pending = false;
      sfx.ding();
    } else if (m.labMissed) this.mine.pending = false;
    else if (!this.mine.quiet) sfx.pop();
    this.mine.quiet = false;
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

  /** One tile per player is picked before they touch anything. */
  defaultPick() {
    const ok = (k) => this.picks.includes(k);
    if (this.isStar) return ok(STAR_DEFAULT) ? STAR_DEFAULT : this.picks[0];
    const list = DEFAULT_KEYS.filter(ok);
    const ci = Math.max(0, this.ents.filter((e) => !e.boss).findIndex((e) => e.idx === this.meIdx));
    return list.length ? list[ci % list.length] : this.picks[0];
  }

  /** The server reads one item idea every 600 ms; taps faster than that queue up (latest wins). */
  queueItem(msg) {
    clearTimeout(this.itemT);
    this.itemQ = msg;
    const flush = () => {
      this.itemT = 0;
      const q = this.itemQ;
      this.itemQ = null;
      if (!q) return;
      this.itemSentAt = performance.now();
      send(q);
      if (this.lockQ) {
        this.lockQ = false;
        send({ t: 'itemLock' });
      }
    };
    const wait = this.itemSentAt + 660 - performance.now();
    if (wait <= 0) flush();
    else this.itemT = setTimeout(flush, wait);
  }

  pickItem(key, auto = false) {
    if (this.mine?.locked || this.mine?.lockSent) return;
    if (!this.mine) this.mine = {};
    this.mine.pickKey = key;
    this.mine.error = null;
    this.mine.quiet = auto;
    if (!auto) haptic(10);
    this.queueItem({ t: 'itemPick', key });
    this.equipView?.paint();
  }

  lockIn() {
    const m = this.mine;
    if (!m || m.locked || m.lockSent) return;
    if (this.itemQ) this.lockQ = true;
    else if (m.bp) send({ t: 'itemLock' });
    else return;
    m.lockSent = true;
    haptic(20);
    sfx.latch();
    this.equipView?.paint();
  }

  equipScreen() {
    const app = this.app;
    const timer = h('span', { class: 'chip ar-etime display' });
    const tiles = h('div', { class: 'ar-tiles', role: 'radiogroup', 'aria-label': 'Pick your weapon' });
    const tileEls = new Map();
    for (const key of TILE_KEYS.filter((k) => this.picks.includes(k))) {
      const bp = interpretItem(key);
      const t = h(
        'button',
        { class: 'ar-tile', type: 'button', role: 'radio', 'aria-checked': 'false', 'aria-label': `${bp.name}: ${bp.verb}` },
        h('span', { class: 'at-emo', 'aria-hidden': 'true', text: emojiFor(bp) }),
        h('span', { class: 'at-name', text: bp.name }),
        h('span', { class: 'at-verb display', text: bp.verb }),
      );
      t.addEventListener('click', () => this.pickItem(key));
      tiles.appendChild(t);
      tileEls.set(key, t);
    }
    const input = h('input', { class: 'ar-input', type: 'text', maxlength: '40', placeholder: 'or type ANY item…', autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false', enterkeyhint: 'go', 'aria-label': 'Type your own item' });
    const go = h('button', { class: 'ar-go', type: 'button', 'aria-label': 'Use what I typed' }, h('span', { class: 'face', text: 'USE IT' }));
    const err = h('p', { class: 'ar-err', role: 'alert' });
    const got = h('p', { class: 'ar-got' });
    const lock = h('button', { class: 'btn btn-lime big block ar-lock', type: 'button' }, h('span', { class: 'face', text: 'READY!' }));
    const roster = h('div', { class: 'ar-faces' });
    const form = h('form', { class: 'ar-form', onsubmit: (e) => e.preventDefault() }, input, go);
    const panel = h(
      'div',
      { class: 'ar-equip-panel sheet', 'data-occlude': '' },
      h('h2', { class: 'ar-ask display', text: 'PICK YOUR WEAPON' }),
      h('p', { class: 'ar-asksub', text: 'Tap one, or type ANYTHING. Then READY!' }),
      tiles,
      // typing your own item is the whole joke of this game: it sits right under the tiles
      form,
      err,
      got,
      lock,
      roster,
    );
    const el = h('section', { class: 'ar-equip' + (app.device === 'pc' ? ' pc' : '') }, h('div', { class: 'ar-etop', 'data-topbar': '' }, h('span', { class: 'ar-ebrand display', text: 'ANYTHING GOES ARENA' }), timer), panel);
    const submit = () => {
      const text = input.value.trim();
      if (!text || this.mine?.locked || this.mine?.lockSent) return;
      this.queueItem({ t: 'item', text });
      input.blur();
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
    lock.addEventListener('click', () => this.lockIn());
    const view = {
      el,
      isEquip: true,
      paint: () => {
        const m = this.mine || {};
        const done = Boolean(m.locked || m.lockSent);
        setText(err, m.error || '');
        err.style.display = m.error ? '' : 'none';
        for (const [k, t] of tileEls) {
          const on = m.pickKey === k;
          t.classList.toggle('on', on);
          t.setAttribute('aria-checked', String(on));
        }
        tiles.classList.toggle('done', done);
        input.disabled = done;
        go.disabled = done;
        form.classList.toggle('done', done);
        if (m.bp) {
          got.replaceChildren(
            h('span', { class: 'ag-emo', 'aria-hidden': 'true', text: emojiFor(m.bp) }),
            h('span', { class: 'ag-t' }, h('b', { text: `${m.bp.name.toUpperCase()} · ${m.bp.verb}!` }), h('span', { text: m.pending ? 'The producers are custom-building it…' : howFor(m.bp, this.isStar) })),
          );
          got.classList.toggle('pending', Boolean(m.pending));
        } else got.replaceChildren(h('span', { class: 'ag-t' }, h('span', { text: 'Picking one for you…' })));
        const waiting = this.ents.filter((e) => !e.locked && app.player(e.id)?.connected).length;
        lock.disabled = !m.bp || done;
        lock.querySelector('.face').textContent = done ? (m.locked && !waiting ? 'READY ✓ HERE WE GO!' : `READY ✓ ${Math.max(1, waiting)} LEFT`) : 'READY!';
        lock.classList.toggle('done', done);
        roster.replaceChildren(...this.ents.map((e) => h('span', { class: 'ar-face' + (e.locked ? ' ok' : '') + (e.boss ? ' star' : '') }, h('span', { class: 'af-n', text: e.id === this.me ? 'You' : app.name(e.id) }), h('span', { class: 'af-s', text: e.locked ? '✓' : '…' }))));
        requestAnimationFrame(() => this.fitCamera());
      },
      update: () => {
        const left = app.remaining();
        setText(timer, left != null ? clock(left) : '');
        timer.classList.toggle('urgent', left != null && left <= 8);
      },
      mounted: () => {
        // a sensible weapon is already in your hand: one tap (READY) and you are done
        if (!this.mine?.bp && !this.mine?.locked && !this.autoPicked) {
          this.autoPicked = true;
          this.pickItem(this.defaultPick(), true);
        } else if (this.mine?.bp && !this.mine.pickKey && this.mine.bp.source === 'pick') {
          this.mine.pickKey = TILE_KEYS.find((k) => interpretItem(k).name === this.mine.bp.name) || null;
          view.paint();
        }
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
    const armorTag = h('span', { class: 'bb-armor-tag', text: 'SHIELD' });
    const bossBar = h('div', { class: 'ar-bossbar' }, h('div', { class: 'bb-row' }, bossName, armorTag), h('div', { class: 'bb-track' }, hpGhost, hpFill), h('div', { class: 'bb-armor' }, armorFill));
    const top = h('div', { class: 'ar-top', 'data-topbar': '' }, time, bossBar);
    const toast = h('div', { class: 'ar-toast' }, h('p', { class: 'at-big display' }), h('p', { class: 'at-sub' }));
    const count = h('div', { class: 'ar-count display' });
    const fx = h('div', { class: 'ar-fx' });
    const arrow = h('div', { class: 'ar-arrow' }, h('span', { text: '➤' }));
    const me = h('div', { class: 'ar-me' }, h('span', { class: 'am-item display' }), h('span', { class: 'am-hp' }, h('span', { class: 'am-hp-fill' })));
    // the one live instruction: what to do right now
    const say = h('div', { class: 'ar-say' }, h('span', { class: 'as-t display' }));
    const ctl = h('div', { class: 'ar-ctl' });
    const keys = h('div', { class: 'ar-keys' });
    const board = h('ol', { class: 'ar-board', 'data-occlude': '' });
    const splash = h('div', { class: 'ar-splash' }, h('p', { class: 'asp-big display', text: 'K.O.!' }), h('p', { class: 'asp-sub display' }));
    const flash = h('div', { class: 'ar-flash' });
    const hud = h('div', { class: 'ar-hud' + (pc ? ' pc' : '') + (this.isStar ? ' is-star' : '') }, top, fx, arrow, toast, count, me, say, ctl, keys, board, splash, flash);
    root.appendChild(hud);
    this.hud = { hud, time, bossName, hpFill, hpGhost, armorFill, armorTag, bossBar, toast, count, fx, arrow, me, say, ctl, keys, board, splash, flash };
    // first seconds: walk (the stick), then hit (the big button)
    this.coachWalked = false;
    this.coach = new Coach(this.app, root, {
      target: () => (this.app.device === 'pc' ? this.hud?.keys : this.thumb?.el),
      text: () => (this.app.device === 'pc' ? "PRESS WASD TO WALK" : "DRAG HERE TO WALK"),
      move: 'drag',
      dx: 50,
      dy: -40,
    });
    this.sayState = null;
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
    const verb = me?.bp?.verb || 'HIT';
    if (this.app.device === 'phone') {
      this.thumb = new Thumbstick((x, y) => this.setStick(x, y));
      // The whole right side is the attack button: no aiming, no hunting for it.
      const actBtn = h('span', { class: 'ar-act' }, h('span', { class: 'aa-ring', html: '<svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="46" pathLength="100"/></svg>' }), h('span', { class: 'aa-verb display', text: `${verb}!` }));
      const zone = h('button', { class: 'ar-actzone', type: 'button', 'aria-label': `${verb}! Attack. Hold to keep attacking.` }, actBtn, h('span', { class: 'aa-hint', text: 'HOLD = KEEP HITTING' }));
      zone.addEventListener('pointerdown', (ev) => {
        ev.preventDefault();
        try {
          zone.setPointerCapture(ev.pointerId);
        } catch {}
        zone.classList.add('used');
        this.holdAct(true);
      });
      for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) zone.addEventListener(t, () => this.holdAct(false));
      e.ctl.append(this.thumb.el, zone);
      e.actBtn = actBtn;
    } else {
      e.actBtn = null;
      const rows = [
        ['WASD', 'MOVE'],
        ['SPACE', `${verb}!`],
      ];
      e.keys.append(...rows.map(([k, t]) => h('div', { class: 'ak-row' }, h('span', { class: 'keycap', text: k }), h('span', { class: 'ak-t display', text: t }))), h('p', { class: 'ak-hint', text: 'Hold SPACE to keep hitting' }));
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
    const lift = kind === 'num' ? -0.35 : kind === 'ouch' ? 0.55 : kind === 'combo' ? 0.9 : kind === 'whiff' ? -0.6 : 0;
    const f = { el, x: (e.x ?? 0) + (Math.random() - 0.5) * 0.5, y: e.y ?? 0, h: (e.boss ? 2.6 : 1.7) + lift, born: performance.now() };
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
        e.bossBar.classList.toggle('vuln', bi.aState === 1);
        e.bossBar.classList.toggle('regrow', bi.aState === 2);
        setText(e.armorTag, bi.aState === 0 ? 'SHIELD' : bi.aState === 1 ? 'SHIELD DOWN!' : 'SHIELD COMING BACK');
      }
    }
    const me = this.ents[this.meIdx];
    if (me) {
      setText(e.me.querySelector('.am-item'), me.bp ? `${emojiFor(me.bp)} ${me.bp.verb}` : '');
      e.me.querySelector('.am-hp-fill').style.transform = `scaleX(${Math.max(0, Math.min(1, me.hp / (me.boss ? bi?.hpMax || me.hp || 1 : ARENA.hp))).toFixed(3)})`;
      e.me.classList.toggle('star', me.boss);
      e.me.classList.toggle('low', !me.boss && me.hp <= 35);
    }
    // damage board (PC side panel)
    if (this.app.device === 'pc' && this.snap) {
      const items = this.ents.filter((x) => !x.boss);
      if (!this.boardBuilt) {
        this.boardBuilt = true;
        e.board.replaceChildren(h('li', { class: 'ab-head', text: 'Everybody' }), ...items.map((x) => h('li', { class: x.id === this.me ? 'me' : '', dataset: { i: x.idx } }, h('span', { class: 'ab-n', text: this.app.name(x.id) }), h('span', { class: 'ab-i', text: x.bp ? `${emojiFor(x.bp)} ${x.bp.verb}` : '' }), h('span', { class: 'ab-hp' }, h('i')))));
      }
      for (const x of items) {
        const li = e.board.querySelector(`li[data-i="${x.idx}"]`);
        if (!li) continue;
        li.classList.toggle('down', !x.alive);
        li.querySelector('.ab-hp i').style.transform = `scaleX(${Math.max(0, x.hp / ARENA.hp).toFixed(2)})`;
      }
    }
  }

  /** How close is close enough for my item, roughly what the server's auto-aim forgives. */
  reachOf(e) {
    const st = e.st;
    if (!st) return 1.5;
    const f = st.family;
    if (f === 'melee' || f === 'shield') return st.range + 0.5;
    if (f === 'dash') return st.range + 0.8;
    if (f === 'pulse') return st.range * 0.95;
    if (f === 'companion') return 9;
    return st.range * 0.85;
  }

  /** The live instruction for this exact moment: [text, kind, priority] or null. */
  promptNow(me, b, phase) {
    if (phase !== 'play') return null;
    const star = this.app.starName.toUpperCase();
    // the K.O. splash says it all; the final hitter also learns it paid
    if (this.defeated) return this.finalByMe ? ['FINAL HIT BONUS!', 'win', 3] : null;
    if (this.gtMs() >= this.duration * 1000) return this.isStar ? ['YOU SURVIVED!', 'win', 3] : ['TIME!', 'wait', 3];
    if (!me?.st) return null;
    const verb = (me.bp?.verb || 'HIT').toUpperCase();
    if (!me.alive) return [`SPLAT! BACK IN ${Math.max(1, Math.ceil((me.respawn || 0) / 1000))}…`, 'ko', 2];
    const vuln = this.bossInfo?.aState === 1;
    // only the slow items (goose, gauntlet…) talk about recharging; the button ring shows the rest
    const recharging = me.st.cd >= 3000 && (me.cd || 0) > 600;
    if (!me.boss) {
      if (me.flags & F_INVULN) return ['BACK IN! GO GO GO!', 'go', 1];
      if (!b?.alive) return null;
      const d = Math.hypot(b.x - me.x, b.y - me.y) - ARENA.bossR;
      const near = d <= this.reachOf(me);
      if (recharging) return [near ? 'RECHARGING… DODGE!' : 'RECHARGING…', 'wait', 0];
      if (near) return [vuln ? `SHIELD DOWN! ${verb}!` : Array(verb.length <= 4 ? 3 : 2).fill(verb + '!').join(' '), 'hit', 0];
      return [vuln ? `SHIELD DOWN! GET ${star}!` : `GO GET ${star}!`, 'go', 0];
    }
    // the star: run, and bonk back
    let close = 0;
    let nearest = Infinity;
    for (const x of this.ents) {
      if (x.boss || !x.alive) continue;
      const d = Math.hypot(x.x - me.x, x.y - me.y) - ARENA.pR;
      nearest = Math.min(nearest, d);
      if (d < 2.6) close++;
    }
    if (vuln) return ['SHIELD DOWN! RUN!!', 'run', 0];
    if (!recharging && nearest <= this.reachOf(me)) return [`${verb} THEM!`, 'hit', 0];
    if (recharging) return ['RECHARGING… RUN!', 'wait', 0];
    if (close >= 2) return ['RUN!', 'run', 0];
    return [`SURVIVE! ${verb} BACK!`, 'go', 0];
  }

  /** Writes the prompt; small changes wait a beat so it never flickers. */
  setSay(p) {
    const el = this.hud?.say;
    if (!el) return;
    const s = this.sayState || (this.sayState = { text: null, at: 0, pri: 0 });
    const now = performance.now();
    if (!p) {
      if (s.text !== '') {
        s.text = '';
        el.classList.remove('on');
      }
      return;
    }
    const [text, kind, pri] = p;
    if (text === s.text) return;
    if (pri <= s.pri && now - s.at < 420 && s.text) return;
    s.text = text;
    s.at = now;
    s.pri = pri;
    setText(el.firstChild, text);
    el.className = `ar-say on ${kind}`;
    if (!this.app.reduced) {
      el.firstChild.classList.remove('pop');
      void el.firstChild.offsetWidth;
      el.firstChild.classList.add('pop');
    }
  }

  /** The star's speed burst fires by itself when running from trouble. */
  autoBoost(me) {
    if (!this.isStar || !me?.alive || this.defeated || this.phase() !== 'play') return;
    const bi = this.bossInfo;
    if (!bi || bi.boostLeft > 0) return;
    const now = performance.now();
    if (now - this.boostSentAt < 1200 || Math.hypot(this.stick.x, this.stick.y) < 0.5) return;
    let close = 0;
    for (const x of this.ents) if (!x.boss && x.alive && Math.hypot(x.x - me.x, x.y - me.y) < 2.8) close++;
    if (bi.aState === 1 || close >= 2 || now - this.starHitAt < 450) {
      this.boostSentAt = now;
      this.boost();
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
    // hit-stop: fighters freeze for a beat; camera, shake and sparks keep going
    const adt = now < (this.stopUntil || 0) ? dt * 0.06 : dt;
    const k = 1 - Math.exp(-16 * adt);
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
      ch.root.rotation.x = 0;
      if (e.boss && this.launch) this.flyStar(e, now);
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
      ch.update(adt);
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
      const hop = Math.sin(Math.min(1, qa / 0.6) * Math.PI) * 0.35;
      q.m.position.set(wx(q.x), 0.75 + hop, wz(q.y));
      q.m.rotation.y = Math.atan2(q.vx, -q.vy) + Math.PI;
      if (Math.random() < 0.6) this.sparks.burst(wx(q.x), 0.75 + hop, wz(q.y), q.trail, 1, 0.5, 0.4);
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
        this.camAt.lerp(fp, 1 - Math.exp(-(this.cam.equip ? 8 : this.defeated ? 3 : 4.5) * dt));
        // the final hit: the camera leans in on the star; my own hits punch it a little
        const calm = this.app.reduced;
        this.zoomK += ((this.defeated && !calm ? 1 : 0) - this.zoomK) * (1 - Math.exp(-2.5 * dt));
        this.kick = Math.max(0, this.kick - dt * 6);
        const D = this.cam.D * (1 - 0.3 * this.zoomK - (calm ? 0 : 0.035 * this.kick));
        cam.position.copy(this.camAt).addScaledVector(this.cam.dir, D);
        if (this.shake > 0) {
          this.shake = Math.max(0, this.shake - dt * 1.6);
          const amp = this.shake * Math.max(0.5, D * 0.055);
          cam.position.x += (Math.random() - 0.5) * amp;
          cam.position.y += (Math.random() - 0.5) * amp * 0.8;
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
    // the one live instruction, plus the star's automatic speed burst
    this.setSay(this.promptNow(me, b, phase));
    this.autoBoost(me);
    // comic words follow the world
    const cam = this.sc.camera;
    const v = this.tmpP || (this.tmpP = new THREE.Vector3());
    const W = window.innerWidth;
    const H = window.innerHeight;
    for (const f of this.floaters) {
      const a = (performance.now() - f.born) / 900;
      v.set(wx(f.x), f.h + a * 0.8, wz(f.y)).project(cam);
      // keep the whole word on screen (half its width from either edge)
      const half = (f.w ??= f.el.offsetWidth / 2 || 60);
      const px = Math.min(W - half - 6, Math.max(half + 6, (v.x * 0.5 + 0.5) * W));
      const py = Math.min(H - 40, Math.max(40, (-v.y * 0.5 + 0.5) * H));
      f.el.style.transform = `translate3d(${px.toFixed(1)}px, ${py.toFixed(1)}px, 0) translate(-50%, -50%)`;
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

  /** Defeated star: launched into the air, a full flip, flat on the floor. */
  flyStar(e, now) {
    const L = this.launch;
    const lt = (now - L.t0) / 1000;
    if (lt < 1) {
      e.ch.root.position.y = Math.max(0, 8.8 * lt * (1 - lt)); // peaks at 2.2 halfway
      e.ch.root.rotation.y = rotOf(e.face) + lt * 13;
      e.ch.root.rotation.x = lt * Math.PI * 2;
      return;
    }
    if (L.landed) return;
    L.landed = true;
    e.ch.setState('ko');
    e.ch.squash(-0.9);
    this.sparks.burst(wx(e.x), 0.2, wz(e.y), ['#FFF4E0', '#FFD84A', '#FFFFFF'], 30, 4, 1.5);
    this.ring(e.x, e.y, 2.6, '#FFF4E0', 0.5);
    this.floater(e, 'THUD!', 'ko');
    sfx.thud();
    sfx.crash();
    this.shake = Math.max(this.shake, 0.5);
    crowd.laugh({ gain: 0.9 });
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
    clearTimeout(this.itemT);
    clearTimeout(this.whiffT);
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
    this.el = h('div', { class: 'ar-stick', 'aria-label': 'Move' }, this.base, h('span', { class: 'ts-hint', text: '◀ drag to move ▶' }));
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

// ───── how-to practice: walk up to a little {star} and bonk him ─────
export function arenaPractice(app) {
  const pc = () => app.device === 'pc';
  const star = app.starName.toUpperCase();
  const me = { x: 0.26, y: 0.3, face: 0 };
  const dummy = { hx: 0.64, hy: 0.4, x: 0.64, y: 0.4, wob: 0, kx: 0, ky: 0, hurtT: 0 };
  const NEAR = 0.24;
  let hits = 0;
  let moved = false;
  const prompt = h('p', { class: 'apr-prompt display' });
  const meEl = h('span', { class: 'apr-me' });
  const face = h('span', { class: 'apr-face', text: '◕‿◕' });
  const dumEl = h('span', { class: 'apr-dummy' }, face, h('span', { class: 'apr-tag', text: app.isStar ? 'EVERYBODY' : star }));
  const word = h('span', { class: 'apr-word display' });

  const inp = { x: 0, y: 0 };
  const stick = new Thumbstick((x, y) => {
    inp.x = x;
    inp.y = y;
  });
  const actBtn = h('button', { class: 'apr-act display', type: 'button', text: 'BONK!' });
  // the controls sit on top of the little arena, exactly like the real fight
  const ctl = h('div', { class: 'apr-ctl' }, stick.el, actBtn);
  const field = h('div', { class: 'apr-field' }, dumEl, meEl, word, ctl);
  const el = h('div', { class: 'practice ar-practice' }, h('p', { class: 'eyebrow', text: app.isStar ? 'Try it: bonk a hater' : `Try it: bonk ${star}` }), prompt, field);
  const keys = new Set();
  let rep = 0;
  const near = () => Math.hypot(dummy.x - me.x, dummy.y - me.y) < NEAR;
  const bonk = () => {
    meEl.classList.remove('swing');
    void meEl.offsetWidth;
    meEl.classList.add('swing');
    if (near()) {
      hits++;
      dummy.wob = 1;
      dummy.hurtT = 0.35;
      // knocked back a little, then he wobbles home
      const d = Math.hypot(dummy.x - me.x, dummy.y - me.y) || 1;
      dummy.kx += ((dummy.x - me.x) / d) * 0.06;
      dummy.ky += ((dummy.y - me.y) / d) * 0.06;
      word.textContent = ['BONK!', 'OOF!', 'POW!', 'OUCH!'][hits % 4];
      word.classList.remove('pop');
      void word.offsetWidth;
      word.classList.add('pop');
      sfx.bonk();
      if (hits >= 2) sfx.good(Math.min(6, hits - 2));
      haptic(15);
      if (hits === 3) {
        sfx.ding();
        app.stage?.express?.(app.s.you, 'happy', 0.8);
      }
    } else sfx.swoosh();
    paint();
  };
  // hold = keep hitting, exactly like the real button
  const hold = (on) => {
    clearInterval(rep);
    if (on) {
      bonk();
      rep = setInterval(bonk, 260);
    }
  };
  actBtn.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    try {
      actBtn.setPointerCapture(e.pointerId);
    } catch {}
    hold(true);
  });
  for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) actBtn.addEventListener(t, () => hold(false));
  const onKey = (e) => {
    if (['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)) return;
    const map = { a: 'l', A: 'l', ArrowLeft: 'l', d: 'r', D: 'r', ArrowRight: 'r', w: 'u', W: 'u', ArrowUp: 'u', s: 'dn', S: 'dn', ArrowDown: 'dn' };
    if (e.key === ' ') {
      e.preventDefault();
      if (e.type === 'keydown' && !e.repeat) hold(true);
      else if (e.type === 'keyup') hold(false);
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
  let lastNear = null;
  function paint() {
    const n = near();
    lastNear = n;
    let text;
    if (hits >= 3) text = pc() ? 'YES! Hold SPACE to keep hitting.' : 'YES! Hold it to keep hitting.';
    else if (n) text = pc() ? 'NOW! Press SPACE!' : 'NOW! Tap BONK!';
    const target = app.isStar ? 'the hater' : star;
    if (!(hits >= 3) && !n) text = !moved ? (pc() ? `WASD: walk to ${target}` : `Left thumb: walk to ${target}`) : `Closer! Right next to ${target}`;
    setText(prompt, text);
    prompt.classList.toggle('go', n && hits < 3);
    prompt.classList.toggle('done', hits >= 3);
    actBtn.style.display = pc() ? 'none' : '';
    stick.el.style.display = pc() ? 'none' : '';
  }
  paint();
  const off = onFrame((dt) => {
    const sp = 0.45;
    me.x = Math.max(0.06, Math.min(0.94, me.x + inp.x * sp * dt));
    me.y = Math.max(0.1, Math.min(0.9, me.y - inp.y * sp * dt));
    if (Math.hypot(inp.x, inp.y) > 0.2) {
      me.face = Math.atan2(inp.x, inp.y);
      if (!moved) {
        moved = true;
        paint();
      }
    }
    dummy.kx *= Math.exp(-5 * dt);
    dummy.ky *= Math.exp(-5 * dt);
    dummy.x = dummy.hx + dummy.kx;
    dummy.y = dummy.hy + dummy.ky;
    dummy.wob = Math.max(0, dummy.wob - dt * 3);
    dummy.hurtT = Math.max(0, dummy.hurtT - dt);
    setText(face, dummy.hurtT > 0 ? 'x_x' : '◕‿◕');
    meEl.style.left = `${me.x * 100}%`;
    meEl.style.top = `${me.y * 100}%`;
    meEl.style.setProperty('--rot', `${me.face}rad`);
    dumEl.style.left = `${dummy.x * 100}%`;
    dumEl.style.top = `${dummy.y * 100}%`;
    dumEl.style.setProperty('--wob', `${Math.sin(dummy.wob * 18) * dummy.wob * 18}deg`);
    word.style.left = `${dummy.x * 100}%`;
    word.style.top = `${dummy.y * 100 - 20}%`;
    const n = near();
    dumEl.classList.toggle('near', n);
    if (n !== lastNear) paint();
  });
  return {
    el,
    dispose() {
      off();
      clearInterval(rep);
      stick.release();
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onKey);
    },
  };
}
