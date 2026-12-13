// The Trust Account — client. A toy vault on stage, the star and his chosen
// partner on pedestals with face-down cards over their heads, and everyone
// else on the bleachers. Choices only exist on the server until the reveal;
// this file draws locks, flips cards, throws coins and runs the show.
//
// Every device always shows ONE plain instruction for its role, and each
// button carries a tiny "who gets what" picture instead of a paragraph.
import * as THREE from 'three';
import { BaseScene, setScene } from '../render/engine.js';
import { G, M, basic, mesh, canvasTexture } from '../render/kit.js';
import { Character } from '../render/character.js';
import { Labels } from '../render/labels.js';
import { Sparks } from '../render/sparks.js';
import { setPortrait } from '../render/portraits.js';
import { TRUST, trustPayoff } from '../../../shared/trust.js';
import { fmtPoints } from '../../../shared/scoring.js';
import { send, serverNow } from '../net.js';
import { h, btn, setText } from '../ui/dom.js';
import { sfx, crowd, music, haptic } from '../audio.js';
import { clock } from '../ui/util.js';
import { Coach } from '../ui/coach.js';
import { facePicker } from '../ui/facepick.js';

const fmt = fmtPoints;
const signed = (n) => (n > 0 ? `+${fmt(n)}` : n < 0 ? `−${fmt(-n)}` : '0');
const tone = (n) => (n > 0 ? 'pos' : n < 0 ? 'neg' : 'zero');
const STAR_POS = new THREE.Vector3(-1.75, 0, 0.95);
const PART_POS = new THREE.Vector3(1.75, 0, 0.95);
const CHOICE = {
  trust: { label: 'TRUST', verb: 'TRUSTS', bg: '#FFC23D', ink: '#1B1147', icon: 'heart' },
  protect: { label: 'PROTECT', verb: 'PROTECTS', bg: '#47B5FF', ink: '#1B1147', icon: 'shield' },
  help: { label: 'HELP', verb: 'HELPS', bg: '#C5F23A', ink: '#1B1147', icon: 'hands' },
  steal: { label: 'STEAL', verb: 'STEALS', bg: '#FF6B57', ink: '#FFF4E0', icon: 'bag' },
};
// one word for each of the four endings
const PUNCH = { split: 'SPLIT IT', stolen: 'ROBBED!', safe: 'SAFE', caught: 'CAUGHT!' };

// The reveal, in ms from the moment both choices are in. The server's reveal
// step is REVEAL_MS (11 s) in server/games/trust.js; fast mode scales it down.
const REVEAL_BASE = 11000;
const BEAT = { roll: 0, starTease: 1700, starFlip: 2500, partTease: 3900, partFlip: 5500, payout: 6900, called: 8400 };

// Small inline icons (static, trusted markup).
const SVG = {
  heart: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 21.2s-8.6-5.1-9.9-10.6C1.2 6.8 3.7 4 6.9 4c2.2 0 3.9 1.3 5.1 3.1C13.2 5.3 14.9 4 17.1 4c3.2 0 5.7 2.8 4.8 6.6-1.3 5.5-9.9 10.6-9.9 10.6z"/></svg>',
  shield: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2.2l8.4 3.1v6.1c0 5.3-3.6 9.3-8.4 10.9-4.8-1.6-8.4-5.6-8.4-10.9V5.3z"/></svg>',
  hands: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle fill="currentColor" cx="8.6" cy="13.6" r="6"/><circle fill="currentColor" opacity=".7" cx="15.6" cy="10" r="6"/></svg>',
  bag: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M8.4 2.6h7.2l-2 4h-3.2z"/><path fill="currentColor" d="M12 7.4c-5.2 0-8.4 4.9-8.4 8.8 0 3.6 3.2 5.4 8.4 5.4s8.4-1.8 8.4-5.4c0-3.9-3.2-8.8-8.4-8.8z"/></svg>',
  lock: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect fill="currentColor" x="4.5" y="10" width="15" height="11.5" rx="2.6"/><path d="M8 10.5V7.6a4 4 0 0 1 8 0v2.9" fill="none" stroke="currentColor" stroke-width="2.8"/></svg>',
  eye: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" d="M2.5 12s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6z"/><circle fill="currentColor" cx="12" cy="12" r="2.8"/><path stroke="currentColor" stroke-width="2.4" stroke-linecap="round" d="M4 20L20 4"/></svg>',
};
const icon = (name, cls = '') => h('span', { class: `tr-ico ${cls}`, html: SVG[name] || '' });

class TrustScene extends BaseScene {
  constructor() {
    super();
    const sc = this.scene;
    sc.background = new THREE.Color('#170D4F');
    sc.fog = new THREE.Fog('#170D4F', 18, 42);
    this.hemi = new THREE.HemisphereLight('#E2D6FF', '#2A1670', 0.9);
    sc.add(this.hemi);
    const sun = new THREE.DirectionalLight('#FFE9D2', 2.2);
    sun.position.set(-4, 10, 9);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    Object.assign(sun.shadow.camera, { left: -6, right: 6, top: 6, bottom: -6, near: 2, far: 40 });
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.03;
    sc.add(sun, sun.target);
    const rim = new THREE.DirectionalLight('#FFB86B', 0.8);
    rim.position.set(6, 5, -8);
    sc.add(rim);
    this.sun = sun;
    this.rim = rim;
    // 0 = full stage lights, 1 = the drumroll dim
    this.dim = 0;
    this.dimT = 0;
    this.camera.fov = 32;
    this.labels = new Labels('trust');
    this.labels.offsetY = 0.5;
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
  lights(dt) {
    this.dim += (this.dimT - this.dim) * Math.min(1, dt * 4);
    this.hemi.intensity = 0.9 * (1 - 0.62 * this.dim);
    this.sun.intensity = 2.2 * (1 - 0.7 * this.dim);
    this.rim.intensity = 0.8 * (1 - 0.5 * this.dim);
  }
}

// ───── card art ─────
function drawIcon(g, kind, x, y, s, color) {
  g.save();
  g.translate(x, y);
  g.fillStyle = color;
  g.strokeStyle = color;
  g.lineWidth = s * 0.1;
  g.lineJoin = 'round';
  g.beginPath();
  if (kind === 'heart') {
    g.moveTo(0, s * 0.42);
    g.bezierCurveTo(-s * 0.9, -s * 0.1, -s * 0.45, -s * 0.75, 0, -s * 0.28);
    g.bezierCurveTo(s * 0.45, -s * 0.75, s * 0.9, -s * 0.1, 0, s * 0.42);
    g.fill();
  } else if (kind === 'shield') {
    g.moveTo(0, -s * 0.5);
    g.lineTo(s * 0.42, -s * 0.34);
    g.quadraticCurveTo(s * 0.42, s * 0.25, 0, s * 0.52);
    g.quadraticCurveTo(-s * 0.42, s * 0.25, -s * 0.42, -s * 0.34);
    g.closePath();
    g.fill();
  } else if (kind === 'hands') {
    // two coins stacked: sharing
    for (const [dx, dy] of [[-0.2, 0.12], [0.2, -0.06]]) {
      g.beginPath();
      g.ellipse(dx * s, dy * s, s * 0.3, s * 0.3, 0, 0, Math.PI * 2);
      g.fill();
    }
  } else if (kind === 'bag') {
    g.ellipse(0, s * 0.12, s * 0.42, s * 0.38, 0, 0, Math.PI * 2);
    g.fill();
    g.beginPath();
    g.moveTo(-s * 0.16, -s * 0.22);
    g.lineTo(-s * 0.26, -s * 0.5);
    g.lineTo(s * 0.26, -s * 0.5);
    g.lineTo(s * 0.16, -s * 0.22);
    g.closePath();
    g.fill();
  } else if (kind === 'lock') {
    g.lineWidth = s * 0.12;
    g.beginPath();
    g.arc(0, -s * 0.12, s * 0.24, Math.PI, 0);
    g.stroke();
    g.beginPath();
    g.roundRect(-s * 0.38, -s * 0.12, s * 0.76, s * 0.56, s * 0.08);
    g.fill();
  }
  g.restore();
}

function drawCard(g, w, hh, kind) {
  g.clearRect(0, 0, w, hh);
  const pad = 10;
  const r = 44;
  let bg = '#FFF4E0';
  let ink = '#1B1147';
  let title = '?';
  let icon = null;
  if (kind === 'lock') {
    bg = '#1B1147';
    ink = '#C5F23A';
    title = 'LOCKED';
    icon = 'lock';
  } else if (CHOICE[kind]) {
    ({ bg, ink, label: title, icon } = CHOICE[kind]);
  }
  g.fillStyle = 'rgba(10,3,46,0.35)';
  g.beginPath();
  g.roundRect(pad, pad + 10, w - pad * 2, hh - pad * 2, r);
  g.fill();
  g.fillStyle = bg;
  g.beginPath();
  g.roundRect(pad, pad, w - pad * 2, hh - pad * 2 - 6, r);
  g.fill();
  g.strokeStyle = kind === 'q' ? '#CDB48A' : 'rgba(255,255,255,0.45)';
  g.lineWidth = 8;
  g.beginPath();
  g.roundRect(pad + 14, pad + 14, w - pad * 2 - 28, hh - pad * 2 - 34, r - 14);
  g.stroke();
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  if (kind === 'q') {
    g.fillStyle = '#4B22C9';
    g.font = '300px "Lilita One", system-ui';
    g.fillText('?', w / 2, hh / 2 + 10);
    return;
  }
  if (icon) drawIcon(g, icon, w / 2, hh * 0.38, 180, ink);
  let size = 96;
  g.font = `${size}px "Lilita One", system-ui`;
  while (g.measureText(title).width > w - 70 && size > 40) {
    size -= 4;
    g.font = `${size}px "Lilita One", system-ui`;
  }
  g.fillStyle = ink;
  g.fillText(title, w / 2, hh * 0.76);
}

class FlipCard {
  constructor() {
    this.front = canvasTexture(400, 520, (g, w, hh) => drawCard(g, w, hh, 'q'));
    this.back = canvasTexture(400, 520, (g, w, hh) => drawCard(g, w, hh, 'q'));
    const mat = (t) => new THREE.MeshBasicMaterial({ map: t, transparent: true, toneMapped: false, fog: false });
    this.group = new THREE.Group();
    const f = mesh(G.plane(0.82, 1.066), mat(this.front));
    const b = mesh(G.plane(0.82, 1.066), mat(this.back), { ry: Math.PI });
    this.group.add(f, b);
    this.kind = 'q';
    this.flip = 0; // 0 front, 1 back
    this.flipV = 0;
    this.target = 0;
    this.pop = 0;
    // the pre-flip jitter: 0 still, 1 rattling
    this.shake = 0;
    this.shakeHold = 0;
    // resting size: the empty pedestal's "?" is a small hint, a principal's card is full size
    this.base = 1;
    this.baseT = 1;
    this.group.visible = false;
  }
  setFront(kind) {
    if (this.kind === kind) return;
    this.kind = kind;
    drawCard(this.front.image.getContext('2d'), 400, 520, kind);
    this.front.needsUpdate = true;
    this.pop = 1;
  }
  reveal(kind, instant) {
    drawCard(this.back.image.getContext('2d'), 400, 520, kind);
    this.back.needsUpdate = true;
    this.target = 1;
    this.shakeHold = 0;
    this.pop = 1;
    if (instant) this.flip = 1;
  }
  update(dt, t) {
    // springy flip with a little overshoot
    const k = 90;
    const d = 11;
    this.flipV += ((this.target - this.flip) * k - this.flipV * d) * dt;
    this.flip += this.flipV * dt;
    this.pop = Math.max(0, this.pop - dt * 3);
    this.shake += (this.shakeHold - this.shake) * Math.min(1, dt * 7);
    this.group.rotation.y = this.flip * Math.PI;
    this.group.rotation.z = Math.sin(t * 1.6) * 0.03 + Math.sin(t * 43) * 0.11 * this.shake;
    this.base += (this.baseT - this.base) * Math.min(1, dt * 9);
    const s = this.base * (1 + this.pop * 0.22 + Math.max(0, Math.sin(this.flip * Math.PI)) * 0.14 + this.shake * 0.08);
    this.group.scale.setScalar(s);
  }
}

export class TrustClient {
  constructor(app) {
    this.id = 'trust';
    this.app = app;
    this.sc = new TrustScene();
    this.scene = this.sc.scene;
    this.ents = new Map();
    this.snap = null;
    this.partner = null;
    this.sel = null;
    this.pickSel = null;
    this.lockedWho = new Set();
    this.reveal = null;
    this.coins = [];
    this.floaters = [];
    this.tickSec = null;
    this.ducked = false;
    this.sparks = new Sparks(this.scene, 300);
    this.onKey = this.onKey.bind(this);
    window.addEventListener('keydown', this.onKey);
    this.onResize = () => requestAnimationFrame(() => this.fitCamera());
    window.addEventListener('resize', this.onResize);
    this.sc.update = (dt) => this.frame(dt);
    this.buildStage();
    setScene(this.sc);
  }

  get me() {
    return this.app.s.you;
  }
  get starId() {
    return this.app.s.starId;
  }
  phase() {
    return this.app.s?.phase?.name;
  }
  role() {
    if (this.me === this.starId) return 'star';
    if (this.me === this.partner) return 'partner';
    if (this.contestants?.includes(this.me)) return 'jury';
    return 'watch';
  }
  step() {
    return this.snap?.step || 'pick';
  }
  /** Display names: the star, and the partner ("YOU" on the partner's own device). */
  names() {
    const S = this.app.starName;
    const P = this.partner ? (this.partner === this.me ? 'you' : this.app.name(this.partner)) : 'them';
    return { S, P, SU: S.toUpperCase(), PU: P.toUpperCase() };
  }

  // ───── setup ─────
  onInit(d) {
    this.stake = d.stake;
    this.contestants = d.contestants;
    this.facts = d.facts || this.facts || null;
    this.ms = d.ms;
    if (!this.ents.size) this.buildCast();
    this.drawPlaque();
    this.fitCamera();
    this.renderSheet(true);
  }

  buildStage() {
    const sc = this.scene;
    sc.add(mesh(G.plane(120, 120), M('#140B45', { rough: 0.95 }), { y: -0.02, rx: -Math.PI / 2, recv: true }));
    sc.add(mesh(G.cyl(4.2, 4.5, 0.36, 72), M('#3A22A8', { rough: 0.55 }), { y: -0.18, z: 0.2, recv: true }));
    const floorTex = canvasTexture(512, 512, (g, w) => {
      const c = w / 2;
      for (let i = 0; i < 16; i++) {
        g.fillStyle = i % 2 ? '#3446E8' : '#2B38C9';
        g.beginPath();
        g.moveTo(c, c);
        g.arc(c, c, c, (i / 16) * Math.PI * 2, ((i + 1) / 16) * Math.PI * 2);
        g.closePath();
        g.fill();
      }
      g.strokeStyle = 'rgba(255,194,61,0.5)';
      g.lineWidth = 6;
      g.beginPath();
      g.arc(c, c, c * 0.42, 0, Math.PI * 2);
      g.stroke();
    });
    sc.add(mesh(G.circle(4.1, 72), new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.45 }), { y: 0.005, z: 0.2, rx: -Math.PI / 2, recv: true }));
    sc.add(mesh(G.torus(4.2, 0.1, Math.PI * 2, 96), M('#FFF4E0', { rough: 0.3 }), { y: 0.01, z: 0.2, rx: Math.PI / 2 }));
    // pedestals
    this.starPad = mesh(G.cyl(0.6, 0.66, 0.26, 36), M('#FFC23D', { rough: 0.35 }), { x: STAR_POS.x, y: 0.13, z: STAR_POS.z, cast: true, recv: true });
    this.partPad = mesh(G.cyl(0.6, 0.66, 0.26, 36), M('#FF6B57', { rough: 0.35 }), { x: PART_POS.x, y: 0.13, z: PART_POS.z, cast: true, recv: true });
    sc.add(this.starPad, this.partPad);
    // spotlight cones
    this.cones = [STAR_POS, PART_POS].map((p, i) => {
      const c = mesh(G.cone(1.0, 6, 28), basic(i ? '#FF8FB8' : '#FFD98A', { opacity: 0.07, add: true }), { x: p.x, y: 3.1, z: p.z });
      sc.add(c);
      return c;
    });
    this.coneFlash = [0, 0];
    this.buildVault();
    // the cards: the partner's "?" hangs over the empty pedestal while the star picks
    this.starCard = new FlipCard();
    this.partCard = new FlipCard();
    sc.add(this.starCard.group, this.partCard.group);
    this.starCard.group.visible = true;
    this.partCard.group.visible = true;
    // name-tag anchors for the two principals: pinned during the reveal so a victory jump
    // doesn't throw their name tags up into their own cards
    this.tagA = [new THREE.Object3D(), new THREE.Object3D()];
    sc.add(...this.tagA);
    // back wall bulbs
    const bulbs = new THREE.InstancedMesh(G.sphere(10), M('#FFF4E0', { emissive: '#FFD98A', ei: 1.6 }), 48);
    const m4 = new THREE.Matrix4();
    for (let i = 0; i < 48; i++) {
      const a = (i / 48) * Math.PI * 2;
      m4.compose(new THREE.Vector3(Math.cos(a) * 4.3, 0.04, 0.2 + Math.sin(a) * 4.3), new THREE.Quaternion(), new THREE.Vector3(0.08, 0.08, 0.08));
      bulbs.setMatrixAt(i, m4);
    }
    bulbs.instanceMatrix.needsUpdate = true;
    sc.add(bulbs);
  }

  buildVault() {
    const v = new THREE.Group();
    v.position.set(0, 0, 0.35);
    const steel = M('#2E3FE0', { rough: 0.32, metal: 0.25 });
    const gold = M('#FFC23D', { rough: 0.28, metal: 0.55 });
    v.add(mesh(G.rbox(1.5, 1.4, 1.05, 0.16), steel, { y: 0.84, cast: true, recv: true }));
    v.add(mesh(G.rbox(1.6, 0.1, 1.14, 0.04), gold, { y: 1.55 }));
    v.add(mesh(G.rbox(1.6, 0.12, 1.14, 0.04), gold, { y: 0.14 }));
    for (const x of [-0.6, 0.6]) for (const z of [-0.38, 0.38]) v.add(mesh(G.cyl(0.09, 0.11, 0.1, 12), gold, { x, y: 0.05, z }));
    // door on a hinge at its left edge
    const pivot = new THREE.Group();
    pivot.position.set(-0.5, 0.86, 0.56);
    const door = new THREE.Group();
    door.position.x = 0.5;
    door.add(mesh(G.cyl(0.5, 0.5, 0.1, 40), gold, { rx: Math.PI / 2, cast: true }));
    door.add(mesh(G.torus(0.42, 0.03, Math.PI * 2, 40), M('#C4860F', { metal: 0.6, rough: 0.3 }), { z: 0.055 }));
    const dial = new THREE.Group();
    dial.position.z = 0.07;
    dial.add(mesh(G.cyl(0.15, 0.15, 0.08, 28), M('#FFF4E0', { rough: 0.3 }), { rx: Math.PI / 2 }));
    for (let i = 0; i < 3; i++) dial.add(mesh(G.box(0.62, 0.05, 0.05), M('#FFF4E0', { rough: 0.3 }), { z: 0.02, rz: (i * Math.PI) / 3 }));
    door.add(dial);
    pivot.add(door);
    v.add(pivot);
    // stake plaque
    this.plaqueTex = canvasTexture(512, 160, () => {});
    v.add(mesh(G.plane(1.12, 0.35), new THREE.MeshBasicMaterial({ map: this.plaqueTex, transparent: true, toneMapped: false }), { y: 1.82, z: 0.2 }));
    // protection bars (dropped in on PROTECT)
    const bars = new THREE.Group();
    const barMat = M('#BFE6FF', { rough: 0.2, metal: 0.7 });
    for (const x of [-0.36, 0, 0.36]) bars.add(mesh(G.cyl(0.05, 0.05, 1.2, 12), barMat, { x, cast: true }));
    bars.add(mesh(G.cyl(0.04, 0.04, 1.0, 12), barMat, { rz: Math.PI / 2, y: 0.25 }));
    bars.add(mesh(G.cyl(0.04, 0.04, 1.0, 12), barMat, { rz: Math.PI / 2, y: -0.25 }));
    bars.position.set(0, 4, 0.7);
    bars.visible = false;
    v.add(bars);
    // coin piles either side
    const coinGeo = G.cyl(0.13, 0.13, 0.045, 20);
    const pile = new THREE.InstancedMesh(coinGeo, gold, 36);
    const m4 = new THREE.Matrix4();
    let k = 0;
    for (const side of [-1, 1]) {
      for (let s = 0; s < 3; s++) {
        const h0 = 3 + ((s * 7 + (side > 0 ? 2 : 0)) % 4);
        for (let j = 0; j < h0 && k < 36; j++) {
          m4.compose(new THREE.Vector3(side * (0.95 + s * 0.24), 0.03 + j * 0.047, 0.55 - s * 0.18), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, j * 0.6, 0)), new THREE.Vector3(1, 1, 1));
          pile.setMatrixAt(k++, m4);
        }
      }
    }
    pile.count = k;
    pile.castShadow = true;
    v.add(pile);
    this.scene.add(v);
    // openT/barsT stay below zero until the reveal asks for them
    this.vault = { v, pivot, dial, bars, openT: -1, barsT: -1, shake: 0 };
  }

  drawPlaque() {
    const t = this.plaqueTex;
    if (!t) return;
    const g = t.image.getContext('2d');
    const w = t.image.width;
    const hh = t.image.height;
    g.clearRect(0, 0, w, hh);
    g.fillStyle = '#1B1147';
    g.beginPath();
    g.roundRect(6, 6, w - 12, hh - 12, 30);
    g.fill();
    g.strokeStyle = '#FFC23D';
    g.lineWidth = 6;
    g.stroke();
    g.fillStyle = '#FFC23D';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = '96px "Lilita One", system-ui';
    g.fillText(fmt(this.stake || 0), w / 2, hh / 2 + 4);
    t.needsUpdate = true;
  }

  /** Bleacher slots for the jury: rows of up to five behind the vault. */
  jurySlots(n) {
    const out = [];
    const perRow = n <= 5 ? n : Math.ceil(n / Math.ceil(n / 5));
    for (let i = 0; i < n; i++) {
      const row = Math.floor(i / perRow);
      const inRow = Math.min(perRow, n - row * perRow);
      const col = i - row * perRow;
      const span = Math.min(4.6, inRow * 1.0);
      const x = inRow > 1 ? -span / 2 + (span * col) / (inRow - 1) : 0;
      out.push(new THREE.Vector3(x * (row % 2 ? 0.92 : 1), 0.34 + row * 0.42, -1.55 - row * 0.8));
    }
    return out;
  }

  buildCast() {
    const sc = this.scene;
    this.bleachers = new THREE.Group();
    sc.add(this.bleachers);
    const add = (id, scale) => {
      const P = this.app.player(id);
      const ch = new Character(P?.design || 'coral', { scale });
      ch.root.traverse((o) => {
        if (o.isMesh) o.castShadow = true;
      });
      sc.add(ch.root);
      const e = { id, ch, scale, pos: new THREE.Vector3(), target: new THREE.Vector3(), face: 0, faceT: 0, moving: false };
      this.ents.set(id, e);
      return e;
    };
    const star = add(this.starId, 1.12);
    star.pos.copy(STAR_POS).setY(0.26);
    star.target.copy(star.pos);
    star.faceT = 0.38;
    this.contestants.forEach((id) => add(id, 0.86));
    this.layoutJury(true);
    for (const e of this.ents.values()) e.ch.root.position.copy(e.pos);
  }

  layoutJury(snap = false) {
    const jury = this.contestants.filter((id) => id !== this.partner);
    const slots = this.jurySlots(jury.length);
    // bleachers sized to the rows in use
    this.bleachers.clear();
    const rows = new Map();
    slots.forEach((s) => rows.set(s.z, Math.max(rows.get(s.z) || 0, Math.abs(s.x))));
    for (const [z, half] of rows) {
      const y = 0.34 + Math.round((-1.55 - z) / 0.8) * 0.42;
      this.bleachers.add(mesh(G.rbox(half * 2 + 1.1, y, 0.72, 0.06), M('#2A1878', { rough: 0.5 }), { y: y / 2, z, recv: true, cast: true }));
      this.bleachers.add(mesh(G.rbox(half * 2 + 1.14, 0.05, 0.76, 0.02), M('#FF8FB8', { rough: 0.4 }), { y, z }));
    }
    jury.forEach((id, i) => {
      const e = this.ents.get(id);
      e.target.copy(slots[i]);
      e.faceT = 0;
      if (snap) e.pos.copy(slots[i]);
    });
    if (this.partner) {
      const p = this.ents.get(this.partner);
      p.target.copy(PART_POS).setY(0.26);
      p.faceT = -0.38;
      p.scale = 1;
      p.ch.baseScale = p.ch.build.scale;
      p.ch.root.scale.setScalar(p.ch.baseScale);
    }
  }

  // ───── camera ─────
  freeRect() {
    const W = window.innerWidth;
    const H = window.innerHeight;
    const rect = { l: 0, t: 0, r: W, b: H };
    const root = this.hud?.hud;
    if (!root) return rect;
    for (const el of root.querySelectorAll('[data-topbar], [data-occlude]')) {
      if (el.offsetParent === null) continue;
      const b = el.getBoundingClientRect();
      if (!b.width || !b.height) continue;
      if (el.hasAttribute('data-topbar')) rect.t = Math.max(rect.t, b.bottom);
      else if (b.width > W * 0.6) rect.b = Math.min(rect.b, b.top);
      else if (b.left + b.width / 2 > W / 2) rect.r = Math.min(rect.r, b.left);
      else rect.l = Math.max(rect.l, b.right);
    }
    // the big screen keeps a strip under the top bar for the announcer, so the
    // cards never sit behind "WHO WILL BRENNAN TRUST?"
    if (this.app.device === 'pc') rect.t += Math.min(110, H * 0.12);
    return rect;
  }

  fitCamera() {
    const cam = this.sc.camera;
    const W = window.innerWidth;
    const H = window.innerHeight;
    const fr = this.freeRect();
    this.fr = fr;
    const box = { l: fr.l + 8, t: fr.t + 8, r: fr.r - 8, b: fr.b - 4 };
    if (box.r - box.l < 80 || box.b - box.t < 80) return;
    const elev = THREE.MathUtils.degToRad(W / H < 0.9 ? 22 : 17);
    const dir = new THREE.Vector3(0, Math.sin(elev), Math.cos(elev));
    const n = Math.max(1, (this.contestants?.length || 4) - 1);
    const back = this.jurySlots(n).reduce((a, s) => Math.min(a, s.z), -1.6);
    const wide = n > 5 ? 2.6 : 2.4;
    const pts = [
      new THREE.Vector3(-wide, 0, 1.6), new THREE.Vector3(wide, 0, 1.6),
      new THREE.Vector3(-2.3, 4.0, 0.95), new THREE.Vector3(2.3, 4.0, 0.95),
      new THREE.Vector3(-wide, 2.1, back), new THREE.Vector3(wide, 2.1, back),
    ];
    const target = new THREE.Vector3(0, 1.3, -0.2);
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
    let D = 12;
    for (let pass = 0; pass < 3; pass++) {
      let lo = 2;
      let hi = 80;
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
    // a small stage strip puts the camera far back: move the fog with it so the
    // cast never washes out
    this.scene.fog.near = Math.max(18, D + 6);
    this.scene.fog.far = Math.max(42, D + 30);
    this.sc.labels.setClip({ top: fr.t + 2, right: W - fr.r, bottom: H - fr.b });
    // the personal stamp sits in the middle of the free stage
    if (this.hud?.pop) {
      this.hud.pop.style.setProperty('--px', `${Math.round((fr.l + fr.r) / 2)}px`);
      this.hud.pop.style.setProperty('--py', `${Math.round(fr.t + (fr.b - fr.t) * 0.46)}px`);
    }
  }

  // ───── network ─────
  onSnap(s) {
    if (s.g !== 'trust') return;
    const prevStep = this.snap?.step;
    this.snap = s;
    if (s.partner && s.partner !== this.partner) this.setPartner(s.partner, null);
    for (const who of [s.locked.star ? this.starId : null, s.locked.partner ? this.partner : null, ...s.locked.jury]) if (who) this.lockedWho.add(who);
    if (s.out && !this.reveal) this.startReveal(s.out, s.ends);
    if (prevStep !== s.step) {
      this.renderSheet(true);
      if (!this.bannerHeld) this.restBanner();
    } else this.renderSheet();
    this.paintLocks();
  }

  onEvent(m) {
    switch (m.e) {
      case 'tr_pick':
        if (this.partner === m.partner) {
          // a snapshot beat the event here: keep its evidence line
          this.fact = m.fact || this.fact;
          this.renderSheet(true);
        } else this.setPartner(m.partner, m.fact, m.by);
        break;
      case 'tr_lock': {
        const fresh = !this.lockedWho.has(m.who);
        this.lockedWho.add(m.who);
        if (m.who === this.starId || m.who === this.partner) {
          sfx.latch();
          const e = this.ents.get(m.who);
          e?.ch.squash(0.25);
          if (fresh && e) {
            this.floater(e, 'LOCKED IN!', 'lock');
            crowd.ooh({ gain: 0.7 });
          }
        } else sfx.click();
        this.renderSheet();
        this.paintLocks();
        break;
      }
      case 'tr_reveal':
        this.startReveal(m, m.ends);
        break;
      default:
        break;
    }
  }

  setPartner(id, fact, by) {
    if (this.partner === id) return;
    this.partner = id;
    this.sel = null;
    this.layoutJury(false);
    this.partCard.group.visible = true;
    this.partCard.pop = 1;
    const e = this.ents.get(id);
    e?.ch.express('surprised', 1.6);
    if (e) {
      e.ch.setState('surprised');
      e.until = performance.now() + 700;
    }
    this.ents.get(this.starId)?.ch.express('smug', 1.4);
    sfx.ding();
    crowd.ooh();
    if (id === this.me) haptic([20, 40, 20, 40, 60]);
    const name = id === this.me ? 'YOU' : this.app.name(id).toUpperCase();
    // The evidence line goes up on the big screen; phones already show it in
    // the sheet, so their stage stays clear. The partner gets the job instead.
    const sub = id === this.me ? 'Help or steal? Decide below.' : this.app.device === 'pc' ? fact || '' : '';
    this.banner(by === 'clock' ? `THE CLOCK PICKED ${name}!` : this.me === this.starId ? `YOU PICKED ${name}. BOLD.` : `${this.app.starName.toUpperCase()} PICKED ${name}!`, sub, id === this.me ? 'hot' : 'gold', 2800);
    this.fact = fact || this.fact;
    this.renderSheet(true);
  }

  // ───── reveal choreography ─────
  startReveal(o, ends) {
    if (this.reveal) return;
    const total = this.ms?.reveal || REVEAL_BASE;
    const k = Math.min(1.2, total / REVEAL_BASE);
    // joining late (or a reload) picks the show up where the room is
    let elapsed = ends ? total - (ends - serverNow()) : 0;
    if (!(elapsed > 500)) elapsed = 0;
    this.reveal = { o, t0: performance.now() - elapsed, k, stage: 0 };
    if (o.partner && o.partner !== this.partner) this.setPartner(o.partner, o.fact);
    clearTimeout(this.bannerT);
    this.bannerHeld = false;
    this.renderSheet(true);
    this.paintLocks();
  }

  runReveal() {
    const R = this.reveal;
    if (!R) return;
    const o = R.o;
    const t = (performance.now() - R.t0) / R.k;
    const quick = this.app.reduced;
    const star = this.ents.get(this.starId);
    const part = this.ents.get(o.partner);
    const { SU, PU } = this.names();
    const S = this.app.starName;
    const P = o.partner === this.me ? 'You' : this.app.name(o.partner);
    const jurors = [...(o.jury?.help || []), ...(o.jury?.steal || [])];
    const act = (e, state, ms, face) => {
      if (!e) return;
      if (face) e.ch.express(face, ms / 1000 + 0.4);
      if (state) {
        e.ch.setState(state);
        e.until = performance.now() + ms;
      }
    };
    const at = (ms, stage, fn) => {
      if (R.stage < stage && t >= ms) {
        R.stage = stage;
        // a stage that is long past (a late join) runs silently
        fn(t - ms < 1200);
      }
    };
    if (!o.partner) {
      at(0, 7, () => {
        this.banner('THE ACCOUNT STAYED SHUT', 'Nobody to trust tonight.', 'sky');
        this.renderSheet(true);
      });
      return;
    }
    // 1. drumroll: lights down, both cards rattle
    at(BEAT.roll, 1, (live) => {
      this.banner('BOTH CHOICES ARE IN…', 'Nobody breathe.', '');
      this.sc.dimT = 1;
      this.starCard.shakeHold = 0.35;
      this.partCard.shakeHold = 0.35;
      for (const e of this.ents.values()) if (e !== star && e !== part) act(e, 'think', 1700 * R.k);
      if (live) {
        crowd.drumroll();
        sfx.whoosh();
        music.duck(true);
        this.ducked = true;
      }
      this.renderSheet(true);
    });
    // 2. the beat of silence, all eyes on the star's card
    at(BEAT.starTease, 2, () => {
      this.banner(`${SU}…`, '', 'gold');
      this.starCard.shakeHold = 1;
      this.partCard.shakeHold = 0;
      this.coneFlash[0] = 1;
    });
    // 3. the star's card flips
    at(BEAT.starFlip, 3, (live) => {
      this.starCard.reveal(o.star, quick);
      const trusted = o.star === 'trust';
      this.banner(trusted ? `${SU} TRUSTED ${PU}!` : `${SU} PROTECTED!`, o.defaulted?.star ? 'Too slow: counted as PROTECT.' : trusted ? 'The vault is wide open…' : 'Bars down. Vault locked.', trusted ? 'gold' : 'sky');
      if (trusted) this.vault.shake = 0.7;
      else this.vault.barsT = 0;
      act(star, trusted ? 'wave' : 'smug', 1300 * R.k, trusted ? 'happy' : 'smug');
      this.sparks.burst(STAR_POS.x, 3.1, STAR_POS.z, trusted ? ['#FFC23D', '#FFF4E0'] : ['#47B5FF', '#FFFFFF'], 16, 3, 2);
      if (live) {
        sfx.latch();
        crowd.ooh();
        if (this.me === this.starId) haptic(25);
      }
      this.renderSheet(true);
    });
    // 4. second drumroll on the partner
    at(BEAT.partTease, 4, (live) => {
      this.banner(`AND ${PU}…`, '', '');
      this.partCard.shakeHold = 1;
      this.coneFlash[1] = 1;
      act(star, 'think', 1500 * R.k, 'focused');
      if (live) crowd.drumroll();
    });
    // 5. the partner's card flips: the room screams
    at(BEAT.partFlip, 5, (live) => {
      this.partCard.reveal(o.choice, quick);
      this.sc.dimT = 0;
      const steal = o.choice === 'steal';
      this.banner(`${PU} ${steal ? 'STOLE' : 'HELPED'}!`, o.defaulted?.partner ? 'Too slow: counted as HELP.' : '', steal ? 'bad' : 'lime');
      this.sparks.burst(PART_POS.x, 3.1, PART_POS.z, steal ? ['#FF6B57', '#FFF4E0'] : ['#C5F23A', '#FFF4E0'], 22, 3.4, 2.2);
      if (o.key === 'stolen') {
        act(part, 'smug', 2000, 'smug');
        act(star, 'surprised', 1400, 'surprised');
        if (live) {
          sfx.glitch();
          crowd.boo();
        }
      } else if (o.key === 'caught') {
        act(part, 'guilty', 2400, 'guilty');
        act(star, 'smug', 1600, 'smug');
        if (live) {
          sfx.bonk();
          crowd.laugh();
        }
      } else if (o.key === 'split') {
        act(part, 'cheer', 1400, 'joy');
        act(star, 'cheer', 1400, 'joy');
        if (live) crowd.cheer();
      } else {
        act(part, 'idle', 1400, 'sad');
        act(star, 'guilty', 1600, 'guilty');
        if (live) crowd.aww();
      }
      for (const e of this.ents.values()) if (e !== star && e !== part) act(e, steal ? 'surprised' : 'idle', 900, steal ? 'surprised' : 'happy');
      if (live && (this.me === o.partner || this.me === this.starId)) haptic([30, 30, 30]);
      this.renderSheet(true);
    });
    // 6. who gets what
    at(BEAT.payout, 6, (live) => {
      const lines = {
        split: ['THEY SPLIT IT!', `${S} ${signed(o.pay.star)} · ${P} ${signed(o.pay.partner)}`, 'gold'],
        stolen: [`${PU} TOOK ${fmt(o.pay.partner)}!`, `Straight out of ${S}'s pocket.`, 'bad'],
        safe: ['SAFE… AND BORING', `${P} was loyal all along.`, 'sky'],
        caught: ['CAUGHT RED-HANDED!', `${S} saw it coming.`, 'lime'],
      };
      const [big, sub, kind] = lines[o.key] || ['', '', ''];
      this.banner(big, sub, kind);
      if (o.key === 'split' || o.key === 'stolen') this.vault.openT = 0;
      if (o.pay.star) this.payout(star, o.pay.star);
      if (o.pay.partner) this.payout(part, o.pay.partner);
      if (o.key === 'caught') {
        this.floater(part, 'BUSTED!', 'bad');
        act(part, 'defeat', 2200, 'guilty');
      }
      if (this.ducked) {
        music.duck(false);
        this.ducked = false;
      }
      if (live) {
        if (o.key === 'split') {
          crowd.airhorn();
          crowd.applause(true, { at: 0.15 });
        } else if (o.key === 'stolen') crowd.ooh({ at: 0.1 });
        else if (o.key === 'caught') crowd.applause(false);
        else crowd.rimshot();
        // personal: what this means for YOU
        const mineAmt = this.me === this.starId ? o.pay.star : this.me === o.partner ? o.pay.partner : null;
        if (mineAmt != null) {
          if (mineAmt > 0) {
            this.pop(this.me === o.partner && o.choice === 'steal' ? 'YOU GOT AWAY WITH IT!' : 'YOU WIN!', signed(mineAmt), 'good');
            sfx.cash();
            if (this.me === o.partner && o.choice === 'steal') sfx.fanfare();
            haptic([20, 30, 20, 30, 40]);
          } else if (mineAmt < 0) {
            this.pop('ROBBED!', signed(mineAmt), 'bad');
            sfx.sad();
            haptic([60, 40, 60]);
          } else {
            this.pop('BUSTED!', 'You get nothing', 'bad');
            sfx.sad();
            haptic([60, 40, 60]);
          }
        }
      }
      this.renderSheet(true);
    });
    // 7. the jury: CALLED IT
    at(BEAT.called, 7, (live) => {
      const n = jurors.length;
      if (n) {
        const right = o.right || [];
        const who = right.slice(0, 3).map((id) => (id === this.me ? 'you' : this.app.name(id))).join(', ') + (right.length > 3 ? ` +${right.length - 3}` : '');
        this.banner(right.length === n ? 'EVERYBODY CALLED IT!' : right.length ? `${right.length} OF ${n} CALLED IT` : 'NOBODY SAW THAT COMING', right.length ? `+${TRUST.predictBonus}: ${who}` : '', right.length ? 'lime' : 'bad');
        for (const id of jurors) {
          const e = this.ents.get(id);
          if (!e) continue;
          if (right.includes(id)) {
            act(e, 'cheer', 1800, 'joy');
            this.floater(e, `+${TRUST.predictBonus}`, 'good');
          } else act(e, 'defeat', 1600, 'sad');
        }
        if (live) {
          if (right.length) crowd.applause(false);
          else crowd.laugh();
          if (jurors.includes(this.me)) {
            if (right.includes(this.me)) {
              this.pop('CALLED IT!', `+${TRUST.predictBonus}`, 'good');
              sfx.ding();
              haptic([20, 30, 20]);
            } else {
              this.pop('NOPE!', 'Wrong guess', 'bad');
              sfx.buzz();
              haptic(50);
            }
          }
        }
      }
      this.renderSheet(true);
    });
  }

  payout(e, amount) {
    if (!e) return;
    this.floater(e, signed(amount), amount > 0 ? 'good' : 'bad');
    if (amount < 0) {
      e.ch.setState('defeat');
      e.ch.express('sad', 2.6);
      e.until = performance.now() + 2400;
      return;
    }
    e.ch.setState('victory');
    e.until = performance.now() + 2400;
    // coins arc from the vault door to the winner
    const n = Math.min(16, 4 + Math.round(amount / 100));
    const from = new THREE.Vector3(0, 0.95, 1.0);
    for (let i = 0; i < n; i++) {
      const c = mesh(G.cyl(0.11, 0.11, 0.04, 16), M('#FFC23D', { rough: 0.28, metal: 0.55 }), {});
      c.position.copy(from);
      this.scene.add(c);
      this.coins.push({ m: c, from: from.clone(), to: e.pos.clone().setY(1.2 * e.scale + 0.3), t: -i * 0.05, dur: 0.55 + Math.random() * 0.2, spin: 6 + Math.random() * 8 });
    }
  }

  floater(e, text, kind) {
    const fx = this.hud?.fx;
    if (!fx || !e) return;
    const el = h('span', { class: `ar-float tr-float ${kind || ''}`, text });
    fx.appendChild(el);
    // born at the chest and rising toward the face: clear of the cards hanging above
    const f = { el, p: e.pos.clone().setY(1.15 * e.scale), born: performance.now() };
    this.floaters.push(f);
    setTimeout(() => {
      el.remove();
      this.floaters = this.floaters.filter((q) => q !== f);
    }, 1400);
  }

  /** The personal stamp over the stage: CALLED IT! / ROBBED! / YOU WIN! */
  pop(big, sub, kind) {
    const el = this.hud?.pop;
    if (!el) return;
    clearTimeout(this.popT);
    setText(el.querySelector('.tp-big'), big);
    setText(el.querySelector('.tp-sub'), sub || '');
    el.className = 'tr-pop';
    void el.offsetWidth;
    el.className = `tr-pop on ${kind || ''}`;
    this.popT = setTimeout(() => el.classList.replace('on', 'off'), 2300);
  }

  // ───── input ─────
  pick(i) {
    if (this.step() !== 'pick' || this.role() !== 'star' || this.phase() !== 'play') return false;
    if (!this.contestants[i]) return false;
    send({ t: 'in', k: 'pick', c: i });
    haptic(15);
    return true;
  }

  /** For the star: how far first place is, so the choice means something. */
  leadLine() {
    const tot = this.app.s.match?.totals || {};
    const mine = tot[this.me] ?? 0;
    const others = Object.entries(tot).filter(([id]) => id !== this.me).map(([, v]) => v);
    if (!others.length) return null;
    const best = Math.max(...others);
    return best > mine ? `You’re ${fmt(best - mine)} behind first place.` : 'You’re in first place. Protect it?';
  }

  lock() {
    if (this.step() !== 'decide' || this.phase() !== 'play' || this.sel == null) return;
    if (this.snap?.mine) return;
    const r = this.role();
    if (r === 'watch') return;
    send({ t: 'in', k: 'lock', c: this.sel });
    haptic([10, 30, 10]);
    sfx.latch();
  }

  choose(c) {
    if (this.step() !== 'decide' || this.snap?.mine || this.role() === 'watch') return;
    this.sel = c;
    sfx.click();
    haptic(8);
    this.renderSheet(true);
    // a juror's guess is one tap (Quiplash-style): nobody misses the bonus by forgetting LOCK
    if (this.role() === 'jury') this.lock();
  }

  onKey(e) {
    if (['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)) return;
    if (this.phase() !== 'play') return;
    const step = this.step();
    const n = Number(e.key);
    if (step === 'pick' && this.role() === 'star') {
      if (Number.isInteger(n) && n >= 1 && n <= this.contestants.length) {
        e.preventDefault();
        this.pickEl?.querySelectorAll('.fp-cell:not(.off)')[n - 1]?.click();
      }
    } else if (step === 'decide') {
      if (n === 1 || n === 2) {
        e.preventDefault();
        this.choose(n - 1);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        this.lock();
      }
    }
  }

  // ───── HUD ─────
  mountHud(root) {
    const pc = this.app.device === 'pc';
    const time = h('span', { class: 'chip tr-time display' });
    const stake = h('span', { class: 'chip tr-stake' });
    const top = h('div', { class: 'tr-top', 'data-topbar': '' }, time, h('span', { class: 'tr-title display', text: 'THE TRUST ACCOUNT' }), stake);
    const banner = h('div', { class: 'tr-banner', 'aria-live': 'polite' }, h('p', { class: 'tb-big display' }), h('p', { class: 'tb-sub' }));
    const fx = h('div', { class: 'ar-fx' });
    const pop = h('div', { class: 'tr-pop', role: 'status' }, h('p', { class: 'tp-big display' }), h('p', { class: 'tp-sub' }));
    const main = h('div', { class: 'tr-main' });
    const lk = h('div', { class: 'tr-lkrow' });
    const sheet = h('div', { class: 'tr-sheet', 'data-occlude': '' }, main, lk);
    const hud = h('div', { class: 'tr-hud' + (pc ? ' pc' : '') }, top, fx, banner, pop, sheet);
    root.appendChild(hud);
    this.hud = { hud, time, stake, banner, fx, pop, sheet, main, lk };
    // ring + hand only: the sheet's big heading already says what to do
    this.coach = new Coach(this.app, root, { target: () => this.coachSpot(), text: '', when: () => Boolean(this.coachSpot()), ms: 9000 });
    this.renderSheet(true);
    this.paintLocks();
    this.restBanner();
    requestAnimationFrame(() => this.fitCamera());
    setTimeout(() => this.fitCamera(), 400);
  }

  unmountHud() {
    this.hud = null;
    this.pickEl = null;
    this.pickSig = null;
  }

  /**
   * Brennan's pick: the whole phone becomes big faces. One tap picks. Shown
   * only while it's his turn to pick; gone the moment the step moves on.
   */
  paintPicker(on) {
    const e = this.hud;
    if (!e) return;
    e.hud.classList.toggle('tr-picking', Boolean(on));
    if (!on) {
      this.pickEl?.remove();
      this.pickEl = null;
      this.pickSig = null;
      e.pickTime = null;
      return;
    }
    const pc = this.app.device === 'pc';
    const sig = JSON.stringify([this.contestants, this.facts || null, this.stake || 0, pc]);
    if (this.pickEl && sig === this.pickSig) return;
    this.pickEl?.remove();
    this.pickSig = sig;
    const time = h('span', { class: 'chip fp-time display' });
    const bribes = (n) => (n === 1 ? 'a bribe' : `${n} bribes`);
    this.pickEl = facePicker(this.app, {
      tone: 'trust',
      eyebrow: `${fmt(this.stake || 0)} points on the line`,
      title: 'WHO DO YOU TRUST?',
      sub: 'Tap a face. They might help you… or rob you.',
      corner: time,
      people: this.contestants.map((id, i) => {
        const f = this.facts?.[id];
        return { id, key: pc && i < 9 ? String(i + 1) : null, tag: f?.paid ? `Took ${bribes(f.paid)}` : f?.rejected ? `Said no${f.rejected > 1 ? ` ×${f.rejected}` : ''}` : null, tone: f?.paid ? 'bad' : f?.rejected ? 'good' : null };
      }),
      onPick: (id) => this.pick(this.contestants.indexOf(id)),
    });
    e.pickTime = time;
    e.hud.appendChild(this.pickEl);
  }

  /** Where the finale's coach points, or null when nothing is owed. */
  coachSpot() {
    const e = this.hud;
    if (!e || this.reveal || this.snap?.mine) return null;
    const step = this.step();
    const role = this.role();
    const q = (s) => e.main.querySelector(s);
    if (step === 'pick' && role === 'star') return this.pickEl?.querySelector('.fp-cell:not(.off)') || null;
    if (step !== 'decide' || role === 'watch') return null;
    return role === 'jury' || this.sel == null ? q('.tr-opts') : q('.tr-lock');
  }

  onDevice() {
    if (this.hud) this.hud.hud.classList.toggle('pc', this.app.device === 'pc');
    this.renderSheet(true);
    this.restBanner();
    this.fitCamera();
  }

  banner(big, sub, kind, holdMs = 0) {
    const b = this.hud?.banner;
    if (!b) return;
    clearTimeout(this.bannerT);
    this.bannerHeld = Boolean(holdMs);
    if (holdMs)
      this.bannerT = setTimeout(() => {
        this.bannerHeld = false;
        if (this.hud?.banner === b) this.restBanner();
      }, holdMs);
    setText(b.querySelector('.tb-big'), big);
    setText(b.querySelector('.tb-sub'), sub || '');
    b.className = `tr-banner on ${kind || ''}`;
    b.querySelector('.tb-big').classList.remove('pop');
    void b.offsetWidth;
    b.querySelector('.tb-big').classList.add('pop');
  }

  /**
   * The resting banner between announcements. On the PC (usually the big
   * screen everybody watches) it says what the room should be doing; on
   * phones the sheet already says it, so the stage stays clear.
   */
  restBanner() {
    const b = this.hud?.banner;
    if (!b || this.reveal) return;
    const line = this.app.device === 'pc' ? this.restLine() : null;
    if (line) this.banner(...line);
    else b.classList.remove('on');
  }

  restLine() {
    const step = this.step();
    const role = this.role();
    const { SU, PU, S } = this.names();
    if (step === 'pick') return role === 'star' ? ['PICK WHO YOU TRUST', 'They might help you… or rob you.', 'gold'] : [`WHO WILL ${SU} TRUST?`, 'Everybody yell “PICK ME!”', 'gold'];
    if (step === 'decide') {
      if (role === 'star') return [`DO YOU TRUST ${PU}?`, 'Listen to the room… or don’t.', 'gold'];
      if (role === 'partner') return ['HELP OR STEAL?', 'Keep a straight face.', 'bad'];
      return [`WILL ${PU} HELP OR STEAL?`, `Tell ${S} what to do!`, 'bad'];
    }
    return null;
  }

  portrait(id, size = 40) {
    const P = this.app.player(id);
    const img = h('img', { class: 'face', alt: '', width: String(size), height: String(size), style: { width: `${size}px`, height: `${size}px` } });
    if (P) setPortrait(img, P.design, 'neutral');
    return img;
  }

  factShort(id) {
    const f = this.facts?.[id];
    if (!f) return '';
    if (f.paid) return `Took ${f.paid} secret ${f.paid === 1 ? 'deal' : 'deals'}`;
    if (f.rejected) return `Turned down ${f.rejected} ${f.rejected === 1 ? 'deal' : 'deals'}`;
    return 'No secret deals';
  }

  rankLine(id) {
    const f = this.facts?.[id];
    if (!f) return '';
    const ord = ['th', 'st', 'nd', 'rd'];
    const v = f.rank % 100;
    const r = f.rank + (ord[(v - 20) % 10] || ord[v] || ord[0]);
    const gap = f.gap === 0 ? 'tied with you' : f.gap > 0 ? `${fmt(f.gap)} ahead of you` : `${fmt(-f.gap)} behind you`;
    return `${r} · ${gap}`;
  }

  /** One plain instruction: eyebrow, the big line, one short sub line. */
  instr(eyebrow, big, sub, kind = '') {
    return [eyebrow ? h('p', { class: `tr-eye ${kind}`, text: eyebrow }) : null, h('h2', { class: 'tr-big display', text: big }), sub ? h('p', { class: 'tr-sub', text: sub }) : null];
  }

  /** "If Luke STEALS → you −1,000": a tiny who-gets-what picture. */
  ifRow(id, verb, amount, text) {
    return h('span', { class: 'to-row' }, this.portrait(id, 22), h('span', { class: `to-if ${verb}`, text: CHOICE[verb].verb }), h('span', { class: `to-amt ${tone(amount)}` }, h('small', { text: 'you ' }), text ?? signed(amount)));
  }

  option(c, kind, rows, foot) {
    const mine = this.snap?.mine;
    const chosen = mine ? mine === kind : this.sel === c;
    const anyChosen = Boolean(mine) || this.sel != null;
    const b = h(
      'button',
      { class: `tr-opt ${kind}` + (chosen ? ' sel' : '') + (anyChosen && !chosen ? ' dim' : ''), type: 'button', 'aria-pressed': chosen ? 'true' : 'false', disabled: mine ? '' : null },
      h('span', { class: 'to-k', text: String(c + 1) }),
      h('span', { class: 'to-head' }, icon(CHOICE[kind].icon, 'to-ico'), h('span', { class: 'to-title display', text: CHOICE[kind].label })),
      rows?.length ? h('span', { class: 'to-rows' }, ...rows) : null,
      foot ? h('span', { class: 'to-foot', text: foot }) : null,
    );
    b.addEventListener('click', () => this.choose(c));
    return b;
  }

  lockButton(kinds) {
    const k = this.sel == null ? null : kinds[this.sel];
    const variant = !k ? 'ink' : k === 'steal' ? 'coral' : k === 'help' ? 'lime' : 'gold';
    return btn(k ? h('span', { class: 'tr-lockbtn' }, icon('lock'), `LOCK IN ${CHOICE[k].label}`) : 'TAP ONE, THEN LOCK IT', { variant, big: true, block: true, cls: `tr-lock ${k || ''}`, disabled: k ? null : '', onClick: () => this.lock() });
  }

  /** After locking: the choice hides itself. Hold to peek. */
  lockedCard(role, mine) {
    const { S, P } = this.names();
    const msg = role === 'star' ? `Now stare ${P} down.` : role === 'partner' ? 'Now look innocent.' : `Now yell at ${S}!`;
    const show = h('span', { class: 'pk-show' }, role === 'jury' ? 'Your guess: ' : 'You chose: ', h('span', { class: `tr-chip ${mine}`, text: CHOICE[mine].label }));
    const peek = h('button', { class: 'tr-peek', type: 'button' }, h('span', { class: 'pk-hide' }, icon('eye'), 'HOLD TO PEEK'), show);
    const card = h('div', { class: 'tr-lockcard' }, icon('lock', 'lc-ico'), h('div', { class: 'lc-txt' }, h('p', { class: 'lc-big display', text: 'LOCKED IN' }), h('p', { class: 'lc-sub', text: msg })), peek);
    const on = (e) => {
      e.preventDefault();
      card.classList.add('peek');
    };
    const off = () => card.classList.remove('peek');
    peek.addEventListener('pointerdown', on);
    for (const ev of ['pointerup', 'pointerleave', 'pointercancel', 'blur']) peek.addEventListener(ev, off);
    peek.addEventListener('keydown', (e) => {
      if (e.key === ' ' || e.key === 'Enter') on(e);
    });
    peek.addEventListener('keyup', off);
    peek.addEventListener('contextmenu', (e) => e.preventDefault());
    return card;
  }

  renderSheet(force = false) {
    const e = this.hud;
    if (!e) return;
    const step = this.step();
    const role = this.role();
    const mine = this.snap?.mine || null;
    const { S, P, SU, PU } = this.names();
    const stake = this.stake || 0;
    const lk = this.snap?.locked;
    const lastCall = Boolean(lk?.star && lk?.partner);
    const rs = this.reveal?.stage || 0;
    const key = [step, role, mine, this.sel, this.pickSel, this.partner, this.reveal ? rs : -1, role === 'jury' && lastCall, this.app.device].join('|');
    if (!force && key === this.sheetKey) return;
    this.sheetKey = key;
    const kids = [];
    const pay = (s, p) => trustPayoff(s, p, stake);
    e.sheet.dataset.step = this.reveal ? 'reveal' : step;
    if (this.reveal) {
      kids.push(...this.revealSheet(role));
    } else if (step === 'pick') {
      if (role === 'star') {
        kids.push(...this.instr(`${fmt(stake)} points on the line`, 'PICK WHO YOU TRUST', null, 'gold'));
      } else {
        kids.push(...this.instr('The Trust Account', `WAIT FOR ${SU}…`, role === 'watch' ? `${S} is picking who to trust.` : `${S} is picking one of you. Yell “PICK ME!”`));
        kids.push(h('p', { class: 'tr-gridcap', text: `Who gets what · ${fmt(stake)} at stake` }));
        kids.push(payGrid(this.app, stake, { compact: true }).el);
      }
    } else if (step === 'decide') {
      if (role === 'star') {
        kids.push(...this.instr('Secret! Cover your screen', `DO YOU TRUST ${PU}?`, this.leadLine(), 'secret'));
        if (this.fact) kids.push(h('p', { class: 'tr-fact', text: this.fact }));
        if (mine) kids.push(this.lockedCard(role, mine));
        else {
          kids.push(h('div', { class: 'tr-opts' }, this.option(0, 'trust', null, `Big points if ${P} helps. Lose big if ${P} steals.`), this.option(1, 'protect', null, 'Small, safe points. Catches a thief.')));
          kids.push(this.lockButton(['trust', 'protect']));
        }
      } else if (role === 'partner') {
        kids.push(...this.instr('Secret! Cover your screen', 'HELP OR STEAL?', `${S} picked YOU. Nobody look!`, 'secret'));
        if (mine) kids.push(this.lockedCard(role, mine));
        else {
          kids.push(h('div', { class: 'tr-opts' }, this.option(0, 'help', null, `You and ${S} both get points.`), this.option(1, 'steal', null, `Take it all if ${S} trusts you. Nothing if ${S} protects.`)));
          kids.push(this.lockButton(['help', 'steal']));
        }
      } else if (role === 'jury') {
        const eyebrow = lastCall && !mine ? 'Last call! Guess now!' : `Guess right: +${TRUST.predictBonus}`;
        kids.push(...this.instr(eyebrow, `WILL ${PU} HELP OR STEAL?`, this.fact ? null : `Yell at ${S}!`, lastCall && !mine ? 'hot' : 'gold'));
        if (this.fact) kids.push(h('p', { class: 'tr-fact', text: this.fact }));
        if (mine) kids.push(this.lockedCard(role, mine));
        else {
          kids.push(h('div', { class: 'tr-opts duo' }, this.option(0, 'help', null, `${P} is loyal`), this.option(1, 'steal', null, `${P} is a snake`)));
          kids.push(h('p', { class: 'tr-sub', text: 'One tap locks your guess.' }));
        }
      } else {
        kids.push(...this.instr('The Trust Account', `${SU} AND ${PU} ARE DECIDING`, 'Watch their faces.'));
      }
    }
    e.main.replaceChildren(...kids.filter(Boolean));
    this.paintPicker(!this.reveal && step === 'pick' && role === 'star');
    requestAnimationFrame(() => this.fitCamera());
  }

  /** The sheet during the reveal: small while the cards flip, then who got what. */
  revealSheet(role) {
    const R = this.reveal;
    const o = R.o;
    const rs = R.stage;
    const out = [];
    const mineChoice = this.snap?.mine || (role === 'star' ? o.star : role === 'partner' ? o.choice : null);
    const myGuess = o.jury?.help?.includes(this.me) ? 'help' : o.jury?.steal?.includes(this.me) ? 'steal' : null;
    if (!o.partner) return [h('p', { class: 'tr-big display', text: 'THE ACCOUNT STAYED SHUT' })];
    const chip = (kind, shown) => h('span', { class: `tr-chip ${shown ? kind : 'q'}`, text: shown ? CHOICE[kind].label : '?' });
    const duel = (showStar, showPart) =>
      h(
        'div',
        { class: 'tr-duel' },
        h('span', { class: 'td-side' }, this.portrait(this.starId, 30), h('span', { class: 'td-name', text: this.me === this.starId ? 'You' : this.app.starName }), chip(o.star, showStar)),
        h('span', { class: 'td-vs display', text: 'VS' }),
        h('span', { class: 'td-side' }, this.portrait(o.partner, 30), h('span', { class: 'td-name', text: o.partner === this.me ? 'You' : this.app.name(o.partner) }), chip(o.choice, showPart)),
      );
    if (rs < 6) {
      out.push(h('p', { class: 'tr-eye', text: 'The moment of truth' }));
      out.push(duel(rs >= 3, rs >= 5));
      // a reminder of your own secret, until your card turns over
      if (role === 'jury' && myGuess) out.push(h('p', { class: 'tr-sub' }, 'Your guess: ', chip(myGuess, true)));
      else if (mineChoice && ((role === 'star' && rs < 3) || (role === 'partner' && rs < 5))) out.push(h('p', { class: 'tr-sub' }, 'You chose: ', chip(mineChoice, true)));
      return out;
    }
    // who gets what
    const right = o.right?.includes(this.me);
    let mineAmt = this.me === this.starId ? o.pay.star : this.me === o.partner ? o.pay.partner : 0;
    if (rs >= 7 && right) mineAmt += TRUST.predictBonus;
    let headline;
    if (this.me === this.starId || this.me === o.partner) headline = `YOU: ${signed(mineAmt)}`;
    else if (myGuess && rs >= 7) headline = right ? `CALLED IT! +${TRUST.predictBonus}` : 'WRONG GUESS. +0';
    else if (myGuess) headline = 'DID YOU CALL IT…?';
    else headline = 'NO CHANGE FOR YOU';
    out.push(h('p', { class: 'tr-eye', text: 'Who gets what' }));
    out.push(h('p', { class: `tr-big display ${mineAmt > 0 || (rs >= 7 && right) ? 'pos' : mineAmt < 0 || (rs >= 7 && myGuess && !right) ? 'neg' : ''}`, text: headline }));
    const row = (id, choice, amount) => h('div', { class: 'tr-res' }, this.portrait(id, 30), h('span', { class: 'tr-res-name', text: id === this.me ? 'You' : this.app.name(id) }), h('span', { class: `tr-chip ${choice}`, text: CHOICE[choice].label }), h('span', { class: `tr-res-amt ${tone(amount)}`, text: signed(amount) }));
    out.push(h('div', { class: 'tr-results' }, row(this.starId, o.star, o.pay.star), row(o.partner, o.choice, o.pay.partner)));
    if (rs >= 7) {
      const n = (o.jury?.help?.length || 0) + (o.jury?.steal?.length || 0);
      if (n) out.push(h('p', { class: 'tr-note', text: o.right?.length ? `Called it (+${TRUST.predictBonus}): ${o.right.map((id) => (id === this.me ? 'you' : this.app.name(id))).join(', ')}` : 'Nobody called it.' }));
    }
    return out;
  }

  /** Who has locked (never what). Updated in place so buttons never jump. */
  paintLocks() {
    const el = this.hud?.lk;
    if (!el) return;
    const show = this.step() === 'decide' && !this.reveal && this.partner;
    el.hidden = !show;
    if (!show) return;
    const lk = this.snap?.locked || { star: false, partner: false, jury: [] };
    const jurors = this.contestants.filter((id) => id !== this.partner);
    const dot = (on, label) => h('span', { class: 'tr-lk' + (on ? ' on' : '') }, h('i', {}), label);
    const sig = [lk.star, lk.partner, lk.jury.length].join();
    if (sig === this.lkSig && el.childElementCount) return;
    this.lkSig = sig;
    el.replaceChildren(
      dot(lk.star, this.me === this.starId ? 'You' : this.app.starName),
      dot(lk.partner, this.partner === this.me ? 'You' : this.app.name(this.partner)),
      jurors.length ? h('span', { class: 'tr-lk jury' + (lk.jury.length === jurors.length ? ' on' : '') }, h('i', {}), `${lk.jury.length}/${jurors.length} guessed`) : null,
    );
  }

  frameHud() {
    const e = this.hud;
    if (!e) return;
    const s = this.snap;
    const step = s?.step;
    const left = s && s.ends ? Math.max(0, (s.ends - serverNow()) / 1000) : 0;
    const live = step === 'pick' || step === 'decide';
    setText(e.time, live ? clock(left) : '★');
    if (e.pickTime) {
      setText(e.pickTime, clock(left));
      e.pickTime.classList.toggle('urgent', left > 0 && left <= 5);
    }
    e.time.classList.toggle('urgent', live && left > 0 && left <= 5);
    setText(e.stake, `${fmt(this.stake || 0)} AT STAKE`);
    // the last five seconds tick on the big screen, and buzz whoever still has to act
    const sec = Math.ceil(left);
    if (live && left > 0 && sec <= 5 && this.phase() === 'play') {
      if (sec !== this.tickSec) {
        this.tickSec = sec;
        crowd.tick();
        const role = this.role();
        const owes = step === 'pick' ? role === 'star' : role !== 'watch' && !s.mine;
        if (owes) haptic(12);
      }
    } else this.tickSec = null;
    const cam = this.sc.camera;
    const v = this.tmpP || (this.tmpP = new THREE.Vector3());
    const W = window.innerWidth;
    const H = window.innerHeight;
    for (const f of this.floaters) {
      const a = (performance.now() - f.born) / 1400;
      v.copy(f.p).setY(f.p.y + a * 0.5).project(cam);
      f.el.style.transform = `translate3d(${((v.x * 0.5 + 0.5) * W).toFixed(1)}px, ${((-v.y * 0.5 + 0.5) * H).toFixed(1)}px, 0) translate(-50%, -50%)`;
    }
  }

  // ───── frame ─────
  frame(dt) {
    if (!this.ents.size) return;
    const now = performance.now();
    const t = now / 1000;
    const step = this.step();
    this.runReveal();
    for (const en of this.ents.values()) {
      const d = en.target.clone().sub(en.pos);
      const dist = Math.hypot(d.x, d.z);
      en.moving = dist > 0.05;
      if (en.moving) {
        const sp = Math.min(dist, dt * 3.4);
        en.pos.addScaledVector(d.normalize(), sp);
        en.pos.y += (en.target.y - en.pos.y) * Math.min(1, dt * 8);
        en.face = Math.atan2(d.x, d.z);
      } else {
        en.pos.y += (en.target.y - en.pos.y) * Math.min(1, dt * 8);
        en.face += (en.faceT - en.face) * Math.min(1, dt * 6);
      }
      en.ch.root.position.copy(en.pos);
      en.ch.root.rotation.y = en.face;
      const isStar = en.id === this.starId;
      const isPart = en.id === this.partner;
      if (now < (en.until || 0)) {
        // a reveal reaction is playing
      } else if (en.moving) en.ch.setState('run', { speed: 0.6 });
      else if (step === 'pick') en.ch.setState(isStar ? 'think' : 'idle');
      else if (step === 'decide') en.ch.setState((isStar || isPart) && !this.lockedWho.has(en.id) ? 'think' : isStar || isPart ? 'smug' : 'idle');
      else en.ch.setState('idle');
      en.ch.update(dt);
      // Names matter while Brennan is choosing. After that the jury is scenery: their tags
      // would only pile up on the two big cards, so only the principals (and you) keep one.
      let tagObj = en.ch.head;
      if (isStar || isPart) {
        const a = this.tagA[isStar ? 0 : 1];
        if (!this.reveal || !a.userData.pinned) {
          en.ch.head.getWorldPosition(a.position);
          en.ch.head.getWorldScale(a.scale);
          a.userData.pinned = Boolean(this.reveal);
        }
        if (this.reveal) tagObj = a;
      }
      if (step !== 'pick' && !isStar && !isPart && en.id !== this.me) this.sc.labels.remove(en.id);
      else this.sc.labels.set(en.id, tagObj,en.id === this.me ? 'You' : this.app.name(en.id), { star: isStar, you: en.id === this.me, small: !isStar && !isPart && this.contestants.length > 6 });
    }
    // cards ride above the two principals, clear of their name tags
    const tmp = this.tmpA || (this.tmpA = new THREE.Vector3());
    const star = this.ents.get(this.starId);
    // During the reveal the cards stay put: a victory jump must not fling them off screen.
    // While Brennan picks, his own card would only be a "?" sitting on the jury's name tags,
    // so it appears (with a pop) once there is someone to trust.
    const CARD_UP = 1.5;
    if (star) {
      const show = step !== 'pick' || Boolean(this.partner);
      if (show && !this.starCard.group.visible) this.starCard.pop = 1;
      this.starCard.group.visible = show;
      if (!this.reveal || this.starY == null) {
        star.ch.head.getWorldPosition(tmp);
        this.starY = tmp.y + CARD_UP;
      }
      this.starCard.group.position.set(STAR_POS.x, this.starY, STAR_POS.z);
      if (!this.reveal) this.starCard.setFront(this.lockedWho.has(this.starId) ? 'lock' : 'q');
    }
    const part = this.partner ? this.ents.get(this.partner) : null;
    this.partCard.baseT = this.partner ? 1 : 0.62;
    if (!this.reveal || this.partY == null) {
      // empty pedestal: a small "?" standing on it (in front of the jury, not on them)
      let partY = 1.05 + (this.partner ? 0 : Math.sin(t * 2.4) * 0.06);
      if (part && !part.moving) {
        part.ch.head.getWorldPosition(tmp);
        partY = tmp.y + CARD_UP;
      }
      this.partY = this.partY == null ? partY : this.partY + (partY - this.partY) * Math.min(1, dt * 10);
    }
    this.partCard.group.position.set(PART_POS.x, this.partY, PART_POS.z);
    if (this.partner && !this.reveal) this.partCard.setFront(this.lockedWho.has(this.partner) ? 'lock' : 'q');
    this.starCard.update(dt, t);
    this.partCard.update(dt, t + 1.3);
    // lights: dim for the drumroll, a spotlight flash on whoever is being revealed
    this.sc.lights(dt);
    const dim = this.sc.dim;
    for (let i = 0; i < 2; i++) {
      this.coneFlash[i] = Math.max(0, this.coneFlash[i] - dt * 0.9);
      const base = i === 1 && !this.partner ? 0.03 + Math.max(0, Math.sin(t * 3)) * 0.04 : 0.07;
      this.cones[i].material.opacity = base + dim * 0.12 + this.coneFlash[i] * 0.14;
    }
    // vault: dial spins while deciding, door swings on payout, bars drop on PROTECT
    const V = this.vault;
    V.dial.rotation.z += dt * (step === 'decide' ? 2.4 : this.reveal && this.reveal.stage < 5 ? 6 : 0.4);
    if (V.openT >= 0) {
      V.openT += dt;
      const k = Math.min(1, V.openT / 0.6);
      V.pivot.rotation.y = -1.9 * (1 - Math.pow(1 - k, 3)) - Math.sin(k * Math.PI) * 0.12;
    }
    if (V.barsT >= 0) {
      V.bars.visible = true;
      V.barsT += dt;
      const k = Math.min(1, V.barsT / 0.35);
      V.bars.position.y = 4 - (4 - 0.86) * k * k;
      if (k >= 1 && !V.barsDone) {
        V.barsDone = true;
        V.shake = 0.5;
        sfx.thud();
        this.sparks.burst(0, 0.4, 1.05, ['#BFE6FF', '#FFFFFF'], 18, 3, 2);
      }
    }
    if (V.shake > 0) {
      V.shake = Math.max(0, V.shake - dt * 2.2);
      V.v.rotation.z = Math.sin(t * 40) * 0.03 * V.shake;
    }
    // flying coins
    for (const c of this.coins) {
      c.t += dt;
      const k = Math.max(0, Math.min(1, c.t / c.dur));
      c.m.position.lerpVectors(c.from, c.to, k);
      c.m.position.y += Math.sin(k * Math.PI) * 1.4;
      c.m.rotation.x += dt * c.spin;
      c.m.visible = c.t > 0;
      if (k >= 1 && !c.done) {
        c.done = true;
        c.m.removeFromParent();
        this.sparks.burst(c.to.x, c.to.y, c.to.z, ['#FFC23D', '#FFF4E0'], 3, 2, 1.5);
        sfx.tap?.();
      }
    }
    this.coins = this.coins.filter((c) => !c.done);
    this.sparks.update(dt);
    this.sc.labels.update(this.sc.camera);
    this.frameHud();
  }

  // ───── harness ─────
  bot(now) {
    if (this.phase() !== 'play') return;
    const step = this.step();
    // a timer armed during one step must not fire in the next
    if (this.botStep !== step) {
      this.botStep = step;
      this.botAt = 0;
    }
    if (step === 'pick' && this.role() === 'star') {
      if (!this.botAt) this.botAt = now + 2800 + Math.random() * 1500;
      if (now >= this.botAt) {
        this.botAt = 0;
        this.pick(Math.floor(Math.random() * this.contestants.length));
      }
      return;
    }
    if (step === 'decide' && this.role() !== 'watch' && !this.snap?.mine) {
      // people read, stare each other down, then commit
      if (!this.botAt) this.botAt = now + 3800 + Math.random() * 3000;
      if (now >= this.botAt) {
        this.botAt = 0;
        if (this.sel == null) this.choose(Math.random() < 0.5 ? 0 : 1);
        this.lock();
      }
    }
  }

  dispose() {
    clearTimeout(this.bannerT);
    clearTimeout(this.popT);
    if (this.ducked) music.duck(false);
    window.removeEventListener('keydown', this.onKey);
    window.removeEventListener('resize', this.onResize);
    this.sc.labels.clear();
    this.sc.labels.root.remove();
  }
}

/** The 2x2: rows are the star's choice, columns the friend's. Every ending at a glance. */
function payGrid(app, S, { tap = null, compact = false } = {}) {
  const name = app.starName;
  const cells = {};
  const line = (who, n) => h('span', { class: 'tg-line' }, h('span', { class: 'tg-who', text: who }), h('span', { class: `tg-amt ${tone(n)}`, text: signed(n) }));
  const cell = (s, p) => {
    const r = trustPayoff(s, p, S);
    const el = h(tap ? 'button' : 'div', { class: `tg-cell ${r.key}`, type: tap ? 'button' : null }, h('span', { class: 'tg-punch display', text: PUNCH[r.key] }), line(name, r.star), line('Friend', r.partner));
    if (tap) el.addEventListener('click', () => tap(r.key, el));
    cells[r.key] = el;
    return el;
  };
  const el = h(
    'div',
    { class: 'tr-grid' + (compact ? ' compact' : '') },
    h('span', { class: 'tg-corner' }),
    h('span', { class: 'tg-col help' }, 'Friend ', h('b', { text: 'HELPS' })),
    h('span', { class: 'tg-col steal' }, 'Friend ', h('b', { text: 'STEALS' })),
    h('span', { class: 'tg-row trust' }, `${name} `, h('b', { text: 'TRUSTS' })),
    cell('trust', 'help'),
    cell('trust', 'steal'),
    h('span', { class: 'tg-row protect' }, `${name} `, h('b', { text: 'PROTECTS' })),
    cell('protect', 'help'),
    cell('protect', 'steal'),
  );
  return { el, cells };
}

// ───── how-to practice: the four endings, all on one screen ─────
export function trustPractice(app) {
  const S = 1000;
  const name = app.starName;
  const seen = new Set();
  const story = {
    split: 'Both played nice. Both win.',
    stolen: `${name} trusted. Friend ran off with it.`,
    safe: `Friend was loyal. ${name} didn’t trust them.`,
    caught: `Friend tried to steal. ${name} saw it coming.`,
  };
  const sound = { split: () => sfx.cash(), stolen: () => sfx.glitch(), safe: () => sfx.ding(), caught: () => sfx.bonk() };
  const tell = h('p', { class: 'trp-story' });
  const chips = h('div', { class: 'p-chips' });
  const paint = (key) => {
    if (key) {
      tell.className = `trp-story ${key}`;
      tell.replaceChildren(h('b', { class: 'display', text: PUNCH[key] }), ' ', story[key]);
    } else tell.replaceChildren(h('span', { class: 'trp-hint', text: 'Tap a box to see what happens.' }));
    chips.replaceChildren(h('span', { class: 'p-chip' + (seen.size >= 4 ? ' ok' : ''), text: seen.size >= 4 ? '✓ You get it' : `${seen.size}/4 endings` }));
  };
  const grid = payGrid(app, S, {
    tap: (key, el) => {
      seen.add(key);
      for (const c of Object.values(grid.cells)) c.classList.toggle('on', c === el);
      el.classList.remove('hit');
      void el.offsetWidth;
      el.classList.add('hit');
      sound[key]?.();
      haptic(10);
      paint(key);
    },
  });
  paint(null);
  const el = h('div', { class: 'practice tr-practice' }, h('p', { class: 'eyebrow', text: 'Try it: tap all 4 endings' }), grid.el, tell, chips);
  return { el, dispose() {} };
}
