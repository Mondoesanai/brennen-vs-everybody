// Pick Someone Fast — client. Third-person lanes in portrait, instant local
// prediction of your own runner, smoothed authoritative positions for others.
import * as THREE from 'three';
import { BaseScene, setScene } from '../render/engine.js';
import { G, M, basic, mesh, canvasTexture, blobShadow } from '../render/kit.js';
import { Character } from '../render/character.js';
import { Labels } from '../render/labels.js';
import { RACE, newRunner, applyTap, applyAction, stepRunner, isAir, isDuck, isStunned, nextObstacleAhead } from '../../../shared/race.js';
import { GestureClassifier } from '../../../shared/gesture.js';
import { send, serverNow, net } from '../net.js';
import { h, setText } from '../ui/dom.js';
import { sfx, haptic, crowd } from '../audio.js';

const OOFS = ['OOF!', 'BONK!', 'SPLAT!', 'OUCH!', 'WHOOPS!', 'NOT LIKE THIS'];
import { ordinal, clock } from '../ui/util.js';
import { Coach } from '../ui/coach.js';

const W = 2.35; // lane width

class RaceScene extends BaseScene {
  constructor() {
    super();
    const sc = this.scene;
    sc.background = new THREE.Color('#2A1A7A');
    sc.fog = new THREE.Fog('#2A1A7A', 30, 95);
    sc.add(new THREE.HemisphereLight('#CFC2FF', '#3A1E7A', 1.0));
    const sun = new THREE.DirectionalLight('#FFE7CC', 2.3);
    sun.position.set(6, 12, 4);
    sc.add(sun);
    sc.add(sun.target);
    this.sun = sun;
    const rim = new THREE.DirectionalLight('#8EA2FF', 0.9);
    rim.position.set(-8, 6, -10);
    sc.add(rim);
    this.camera.fov = 52;
    this.labels = new Labels('race');
    this.labels.setClip({ top: 58 });
    this.labels.offsetY = 0.55;
  }
  enter() {
    this.labels.show(true);
  }
  exit() {
    this.labels.show(false);
  }
  resize(w, h) {
    super.resize(w, h);
    this.camera.fov = w / h < 0.8 ? 58 : 44;
    this.camera.updateProjectionMatrix();
  }
}

function laneTexture(c1, c2) {
  return canvasTexture(128, 512, (g, w, hh) => {
    g.fillStyle = c1;
    g.fillRect(0, 0, w, hh);
    g.fillStyle = c2;
    g.fillRect(0, hh * 0.5, w, hh * 0.5);
    g.fillStyle = 'rgba(255,244,224,0.9)';
    g.fillRect(0, 0, 5, hh);
    g.fillRect(w - 5, 0, 5, hh);
    g.fillStyle = 'rgba(255,244,224,0.18)';
    for (let i = 0; i < 4; i++) g.fillRect(w * 0.5 - 2, i * (hh / 4) + 20, 4, 50);
  });
}

function stripeTexture(a, b, n = 6) {
  return canvasTexture(256, 64, (g, w, hh) => {
    for (let i = 0; i < n * 2; i++) {
      g.fillStyle = i % 2 ? a : b;
      g.beginPath();
      const x = (i / (n * 2)) * w * 1.4 - w * 0.2;
      g.moveTo(x, 0);
      g.lineTo(x + w / (n * 2), 0);
      g.lineTo(x + w / (n * 2) - 20, hh);
      g.lineTo(x - 20, hh);
      g.fill();
    }
  });
}

export class RaceClient {
  constructor(app) {
    this.id = 'race';
    this.app = app;
    this.sc = new RaceScene();
    this.scene = this.sc.scene;
    this.runners = new Map(); // id -> {ch, disp, srv, label}
    this.pred = null;
    this.classifier = new GestureClassifier();
    this.finishedShown = false;
    this.lastCue = null;
    this.camZ = 0;
    this.shake = 0;
    this.hudEls = null;
    this.onKey = this.onKey.bind(this);
    this.onKeyUp = this.onKeyUp.bind(this);
    window.addEventListener('keydown', this.onKey);
    window.addEventListener('keyup', this.onKeyUp);
    this.sc.update = (dt) => this.frame(dt);
    setScene(this.sc);
  }

  onInit(d) {
    if (this.course) {
      this.startAt = d.startAt || this.startAt;
      return;
    }
    this.course = d.course;
    this.lanes = d.lanes;
    this.rivals = d.rivals || [];
    this.duration = d.duration;
    this.startAt = d.startAt;
    const you = this.app.s.you;
    this.myLane = Math.max(0, this.lanes.indexOf(you));
    this.pred = newRunner();
    this.buildWorld();
  }

  laneX(i) {
    return (i - this.myLane) * W;
  }

  buildWorld() {
    const sc = this.scene;
    const L = this.course.length;
    const nL = this.lanes.length;
    const tA = laneTexture('#3B23AE', '#3620A2');
    const tB = laneTexture('#2E2096', '#2A1C8C');
    for (let i = 0; i < nL; i++) {
      const tex = (i % 2 ? tB : tA).clone();
      tex.wrapS = THREE.ClampToEdgeWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(1, (L + 60) / 10);
      tex.needsUpdate = true;
      const lane = mesh(G.plane(W, L + 60), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.32, metalness: 0.02 }), { x: this.laneX(i), y: 0, z: -(L + 60) / 2 + 20, rx: -Math.PI / 2 });
      sc.add(lane);
    }
    // bumpers on the outer edges
    const left = this.laneX(0) - W / 2;
    const right = this.laneX(nL - 1) + W / 2;
    const bumperMat = M('#FF6B57', { rough: 0.35 });
    for (const x of [left - 0.25, right + 0.25]) sc.add(mesh(G.rbox(0.5, 0.45, L + 60, 0.18), bumperMat, { x, y: 0.22, z: -(L + 60) / 2 + 20 }));
    // outfield ground
    sc.add(mesh(G.plane(200, L + 200), M('#1E1260', { rough: 0.8 }), { y: -0.02, z: -L / 2, rx: -Math.PI / 2 }));

    // start + finish lines
    const checker = canvasTexture(256, 32, (g, w, hh) => {
      for (let x = 0; x < 16; x++) for (let y = 0; y < 2; y++) {
        g.fillStyle = (x + y) % 2 ? '#1B1147' : '#FFF4E0';
        g.fillRect(x * 16, y * 16, 16, 16);
      }
    });
    const width = right - left;
    sc.add(mesh(G.plane(width, 0.8), new THREE.MeshBasicMaterial({ map: checker }), { x: (left + right) / 2, y: 0.01, z: -L, rx: -Math.PI / 2 }));
    sc.add(mesh(G.plane(width, 0.25), basic('#C5F23A'), { x: (left + right) / 2, y: 0.01, z: 0, rx: -Math.PI / 2 }));
    // finish arch
    const arch = new THREE.Group();
    arch.position.set((left + right) / 2, 0, -L);
    const pil = M('#FFC23D', { rough: 0.35 });
    arch.add(mesh(G.rbox(0.9, 6, 0.9, 0.3), pil, { x: -width / 2 - 0.9, y: 3 }));
    arch.add(mesh(G.rbox(0.9, 6, 0.9, 0.3), pil, { x: width / 2 + 0.9, y: 3 }));
    const bannerTex = canvasTexture(1024, 160, (g, w, hh) => {
      g.fillStyle = '#FF6B57';
      g.fillRect(0, 0, w, hh);
      g.fillStyle = '#FFF4E0';
      g.font = '110px "Lilita One", sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText('FINISH', w / 2, hh / 2 + 6);
    });
    arch.add(mesh(G.rbox(width + 2.6, 1.3, 0.5, 0.2), M('#FF6B57'), { y: 5.6 }));
    const bf = new THREE.Mesh(G.plane(width + 2.2, 1.1), new THREE.MeshBasicMaterial({ map: bannerTex, toneMapped: false }));
    bf.position.set(0, 5.6, 0.26);
    arch.add(bf);
    sc.add(arch);

    // obstacles: instanced per part so 12 lanes x 12 barriers stay cheap
    const obs = this.course.obstacles;
    const lows = obs.filter((o) => o.type === 'low');
    const highs = obs.filter((o) => o.type === 'high');
    const hurdleTex = stripeTexture('#FF6B57', '#FFF4E0', 7);
    const hurdleMat = new THREE.MeshStandardMaterial({ map: hurdleTex, roughness: 0.4 });
    this.lowMesh = new THREE.InstancedMesh(G.rbox(1.9, 0.5, 0.36, 0.14), hurdleMat, Math.max(1, lows.length * nL));
    this.lowFeet = new THREE.InstancedMesh(G.rbox(0.3, 0.14, 0.6, 0.06), M('#1B1147'), Math.max(1, lows.length * nL * 2));
    const barTex = stripeTexture('#C5F23A', '#2E3FE0', 8);
    this.highMesh = new THREE.InstancedMesh(G.capsule(0.17, 1.8, 12), new THREE.MeshStandardMaterial({ map: barTex, roughness: 0.4 }), Math.max(1, highs.length * nL));
    this.highPosts = new THREE.InstancedMesh(G.cyl(0.07, 0.09, 1.5, 12), M('#FFF4E0', { rough: 0.3 }), Math.max(1, highs.length * nL * 2));
    this.obIndex = new Map(); // `${lane}:${i}` -> {type, idx}
    const m4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const qBar = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, Math.PI / 2));
    let li = 0;
    let hi = 0;
    let fi = 0;
    let pi = 0;
    for (let lane = 0; lane < nL; lane++) {
      const x = this.laneX(lane);
      for (const o of obs) {
        if (o.type === 'low') {
          m4.compose(new THREE.Vector3(x, 0.38, -o.d), q, new THREE.Vector3(1, 1, 1));
          this.lowMesh.setMatrixAt(li, m4);
          this.obIndex.set(`${lane}:${o.i}`, { type: 'low', idx: li, x, d: o.d });
          li++;
          for (const s of [-0.7, 0.7]) {
            m4.compose(new THREE.Vector3(x + s, 0.07, -o.d), q, new THREE.Vector3(1, 1, 1));
            this.lowFeet.setMatrixAt(fi++, m4);
          }
        } else {
          m4.compose(new THREE.Vector3(x, 1.42, -o.d), qBar, new THREE.Vector3(1, 1, 1));
          this.highMesh.setMatrixAt(hi, m4);
          this.obIndex.set(`${lane}:${o.i}`, { type: 'high', idx: hi, x, d: o.d });
          hi++;
          for (const s of [-1.05, 1.05]) {
            m4.compose(new THREE.Vector3(x + s, 0.75, -o.d), q, new THREE.Vector3(1, 1, 1));
            this.highPosts.setMatrixAt(pi++, m4);
          }
        }
      }
    }
    for (const im of [this.lowMesh, this.lowFeet, this.highMesh, this.highPosts]) {
      im.instanceMatrix.needsUpdate = true;
      sc.add(im);
    }
    this.knocked = []; // animated tipping barriers

    // crowd stands both sides (instanced toy audience)
    const N = 260;
    const crowdBody = new THREE.InstancedMesh(G.capsule(0.28, 0.35, 8), M('#ffffff', { rough: 0.55 }), N);
    const crowdHead = new THREE.InstancedMesh(G.sphere(12), M('#ffffff', { rough: 0.55 }), N);
    const cols = ['#FF6B57', '#C5F23A', '#47B5FF', '#FFC23D', '#FF8FB8', '#A66BFF', '#3DDBB0', '#FFF4E0'];
    const skins = ['#F2C4A0', '#8D5A3B', '#FFD9B8', '#C88A62', '#5E3A26', '#E9B48F'];
    this.crowd = [];
    const col = new THREE.Color();
    for (let i = 0; i < N; i++) {
      const side = i % 2 ? 1 : -1;
      const row = Math.floor(Math.random() * 3);
      const x = (side > 0 ? right + 2.2 : left - 2.2) + side * row * 1.1 + (Math.random() - 0.5) * 0.4;
      const z = 15 - Math.random() * (L + 40);
      const y = 0.6 + row * 0.75;
      this.crowd.push({ x, y, z, ph: Math.random() * 6, sp: 4 + Math.random() * 4 });
      crowdBody.setColorAt(i, col.set(cols[i % cols.length]));
      crowdHead.setColorAt(i, col.set(skins[(i * 7) % skins.length]));
      // Every instance needs a real matrix up front: an unset instance is an
      // identity matrix, i.e. a giant unscaled head sitting at the origin.
      m4.compose(new THREE.Vector3(x, y + 0.4, z), q, new THREE.Vector3(1, 1, 1));
      crowdBody.setMatrixAt(i, m4);
      m4.compose(new THREE.Vector3(x, y + 1.0, z), q, new THREE.Vector3(0.3, 0.3, 0.3));
      crowdHead.setMatrixAt(i, m4);
    }
    crowdBody.instanceMatrix.needsUpdate = true;
    crowdHead.instanceMatrix.needsUpdate = true;
    this.crowdBody = crowdBody;
    this.crowdHead = crowdHead;
    sc.add(crowdBody, crowdHead);
    // stands
    const standMat = M('#3A22A8', { rough: 0.6 });
    for (const side of [-1, 1]) {
      for (let row = 0; row < 3; row++) {
        const x = (side > 0 ? right + 2.2 : left - 2.2) + side * row * 1.1;
        sc.add(mesh(G.box(1.1, 0.35 + row * 0.75, L + 60), standMat, { x, y: (0.35 + row * 0.75) / 2, z: -L / 2 + 5 }));
      }
    }
    // light towers
    const towerMat = M('#1B1147', { rough: 0.5 });
    const lampMat = M('#FFF4E0', { emissive: '#FFE6A8', ei: 2.0 });
    for (let z = 0; z > -L - 20; z -= 40) {
      for (const x of [left - 6.5, right + 6.5]) {
        sc.add(mesh(G.cyl(0.18, 0.25, 9, 10), towerMat, { x, y: 4.5, z }));
        sc.add(mesh(G.rbox(1.6, 0.9, 0.4, 0.12), lampMat, { x, y: 9.2, z, ry: x < 0 ? 0.5 : -0.5 }));
      }
    }

    // runners
    for (const id of this.lanes) {
      const p = this.app.player(id);
      const ch = new Character(p?.design || 'coral');
      ch.root.rotation.y = Math.PI; // run toward -z
      ch.root.position.set(this.laneX(this.lanes.indexOf(id)), 0, 0);
      sc.add(ch.root);
      const isMe = id === this.app.s.you;
      const r = { ch, d: 0, v: 0, flags: 0, srv: null, srvT: 0, fin: null, hits: 0, lane: this.lanes.indexOf(id) };
      this.runners.set(id, r);
      this.sc.labels.set(id, ch.head, p?.name || '?', { you: isMe, rival: this.rivals.includes(id), star: p?.isStar && !isMe, small: !isMe && !this.rivals.includes(id) });
      ch.setState('idle');
    }
  }

  gt() {
    const start = this.app.s?.phase?.gameStart || this.startAt;
    if (!start) {
      const ends = this.app.s?.phase?.name === 'countdown' ? this.app.s.phase.endsAt : null;
      return ends ? (serverNow() - ends) / 1000 : -5;
    }
    return (serverNow() - start) / 1000;
  }

  playing() {
    return this.app.s?.phase?.name === 'play' && this.gt() >= 0;
  }

  // ───── input ─────
  tap() {
    if (!this.playing() || !this.pred) return;
    const t = this.gt();
    if (applyTap(this.pred, t)) {
      send({ t: 'in', k: 'tap', n: 1 });
      this.coach?.done();
      this.padPulse();
      sfx.tap();
    }
  }

  action(kind) {
    if (!this.playing() || !this.pred) return;
    const t = this.gt();
    if (applyAction(this.pred, kind, t)) {
      send({ t: 'in', k: kind, at: t });
      if (kind === 'jump') {
        sfx.jump();
        this.me()?.ch.squash(0.5);
      } else sfx.duck();
      haptic(10);
    }
  }

  onKey(e) {
    if (['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)) return;
    const k = e.key;
    if (k === ' ' || k === 'Spacebar') {
      e.preventDefault();
      if (e.repeat) return; // held-key auto-repeat never counts as taps
      this.tap();
    } else if (k === 'w' || k === 'W' || k === 'ArrowUp') {
      e.preventDefault();
      if (!e.repeat) this.action('jump');
    } else if (k === 's' || k === 'S' || k === 'ArrowDown') {
      e.preventDefault();
      if (!e.repeat) this.action('duck');
    }
  }
  onKeyUp() {}

  me() {
    return this.runners.get(this.app.s?.you);
  }

  onSnap(snap) {
    if (snap.g !== 'race') return;
    const you = this.app.s.you;
    for (const [id, d, v, flags, fin, hits] of snap.r) {
      const r = this.runners.get(id);
      if (!r) continue;
      if (r.hits != null && hits > r.hits && id !== you) {
        this.knock(r.lane, id);
        crowd.laugh({ gap: 4, gain: 0.55 });
      }
      r.srv = { d, v, flags, fin, t: snap.t };
      r.hits = hits;
      r.fin = fin;
      if (id === you && this.pred) {
        // reconcile prediction toward the authoritative position
        const age = Math.max(0, this.gt() - snap.t);
        const srvNow = Math.min(this.course.length, d + (flags & 4 ? 0 : v * age));
        const err = srvNow - this.pred.d;
        if (Math.abs(err) > 4) this.pred.d = srvNow;
        else this.pred.d += err * 0.15;
        if (fin != null && this.pred.finishedAt == null) {
          this.pred.finishedAt = fin;
          this.pred.d = this.course.length;
        }
      }
    }
  }

  onEvent(m) {
    if (m.e === 'race_hit' && m.id === this.app.s.you) {
      // server confirmed a hit we may not have predicted
      if (!isStunned(this.pred, this.gt())) {
        this.pred.stunUntil = this.gt() + RACE.stunT * 0.8;
        this.pred.v = 0;
        this.hitFx();
      }
    }
  }

  knock(lane, id) {
    // tip the barrier nearest to that runner
    const r = this.runners.get(id);
    const d = r?.srv?.d ?? 0;
    let best = null;
    for (const o of this.course.obstacles) if (o.d <= d + 1 && (!best || o.d > best.d)) best = o;
    if (!best) return;
    const info = this.obIndex.get(`${lane}:${best.i}`);
    if (info && !info.down) {
      info.down = true;
      this.knocked.push({ ...info, t: 0 });
    }
    r?.ch.express('hurt', 1);
  }

  hitFx() {
    sfx.splat();
    crowd.laugh({ gap: 4, gain: 0.55 });
    haptic(40);
    this.shake = this.app.reduced ? 0 : 0.35;
    this.me()?.ch.squash(-0.6);
    const info = this.obIndex.get(`${this.myLane}:${this.lastJudged}`);
    if (info && !info.down) {
      info.down = true;
      this.knocked.push({ ...info, t: 0 });
    }
    this.flashHit?.();
  }

  // ───── frame ─────
  frame(dt) {
    if (!this.course) return;
    const t = this.gt();
    const you = this.app.s.you;
    const phase = this.app.s?.phase?.name;
    // gesture poll (long presses count once)
    for (const ev of this.classifier.poll(performance.now())) if (ev.type === 'tap') this.tap();
    // predict my runner
    if (this.pred && t >= 0 && phase === 'play') {
      stepRunner(this.pred, this.course, t, dt, (ev) => {
        if (ev.type === 'hit') {
          this.lastJudged = ev.i;
          this.hitFx();
        } else if (ev.type === 'clear') {
          sfx.good(2);
          this.me()?.ch.express('happy', 0.6);
        } else if (ev.type === 'finish') {
          this.onFinish();
        }
      }, 0);
    }
    for (const [id, r] of this.runners) {
      const ch = r.ch;
      let d;
      let v;
      let air;
      let duck;
      let stun;
      let fin;
      if (id === you && this.pred) {
        d = this.pred.d;
        v = this.pred.v;
        air = isAir(this.pred, t);
        duck = isDuck(this.pred, t);
        stun = isStunned(this.pred, t);
        fin = this.pred.finishedAt != null;
        if (air) ch.params.dur = RACE.jumpT;
        // jump arc driven by actual time in air
        if (air) ch.stateT = t - this.pred.airStart;
      } else {
        const s = r.srv;
        if (s) {
          const age = Math.max(0, Math.min(0.25, t - s.t));
          const target = Math.min(this.course.length, s.d + (s.flags & 4 ? 0 : s.v * age));
          r.d += (target - r.d) * Math.min(1, dt * 10);
          v = s.v;
          air = Boolean(s.flags & 1);
          duck = Boolean(s.flags & 2);
          stun = Boolean(s.flags & 4);
          fin = s.fin != null;
        }
        d = r.d;
      }
      ch.root.position.z = -d;
      let st = 'idle';
      if (fin) st = 'victory';
      else if (stun) st = 'stumble';
      else if (air) st = 'jump';
      else if (duck) st = 'slide';
      else if ((v || 0) > 0.4) st = 'run';
      if (phase === 'countdown' || t < 0) st = 'idle';
      if (st !== ch.state) {
        if (st === 'jump') ch.setState('jump', { dur: RACE.jumpT, blend: 0.05 });
        else ch.setState(st, { blend: st === 'run' ? 0.12 : 0.08 });
        if (ch.state === 'run' && st !== 'run') ch.squash(-0.3);
      }
      if (st === 'run') ch.params.speed = Math.min(1, (v || 0) / 8.5);
      if (fin) ch.root.rotation.y += (0 - ch.root.rotation.y) * Math.min(1, dt * 3);
      ch.update(dt);
    }
    // knocked barriers tip over
    if (this.knocked.length) {
      const m4 = new THREE.Matrix4();
      for (const k of this.knocked) {
        k.t = Math.min(1, k.t + dt * 4);
        const ang = k.t * (Math.PI / 2) * 0.9;
        if (k.type === 'low') {
          m4.compose(new THREE.Vector3(k.x, 0.38 - k.t * 0.2, -k.d - k.t * 0.3), new THREE.Quaternion().setFromEuler(new THREE.Euler(-ang, 0, 0)), new THREE.Vector3(1, 1, 1));
          this.lowMesh.setMatrixAt(k.idx, m4);
          this.lowMesh.instanceMatrix.needsUpdate = true;
        } else {
          m4.compose(new THREE.Vector3(k.x, 1.42 - k.t * 1.2, -k.d - k.t * 0.4), new THREE.Quaternion().setFromEuler(new THREE.Euler(-ang * 0.3, 0, Math.PI / 2 + ang * 0.2)), new THREE.Vector3(1, 1, 1));
          this.highMesh.setMatrixAt(k.idx, m4);
          this.highMesh.instanceMatrix.needsUpdate = true;
        }
      }
      this.knocked = this.knocked.filter((k) => k.t < 1);
    }
    // crowd bob
    if (this.crowd) {
      const m4 = new THREE.Matrix4();
      const q = new THREE.Quaternion();
      const one = new THREE.Vector3(1, 1, 1);
      const now = performance.now() / 1000;
      const myZ = -(this.pred?.d || 0);
      this.crowd.forEach((c, i) => {
        if (Math.abs(c.z - myZ) > 70) return;
        const b = Math.max(0, Math.sin(now * c.sp + c.ph)) * 0.25;
        m4.compose(new THREE.Vector3(c.x, c.y + 0.4 + b, c.z), q, one);
        this.crowdBody.setMatrixAt(i, m4);
        m4.compose(new THREE.Vector3(c.x, c.y + 1.0 + b, c.z), q, new THREE.Vector3(0.3, 0.3, 0.3));
        this.crowdHead.setMatrixAt(i, m4);
      });
      this.crowdBody.instanceMatrix.needsUpdate = true;
      this.crowdHead.instanceMatrix.needsUpdate = true;
    }
    // camera follows me
    const me = this.me();
    const myD = me ? -me.ch.root.position.z : 0;
    const rivalLane = this.rivals.length ? this.lanes.indexOf(this.rivals[0]) : this.myLane;
    const rx = (this.laneX(rivalLane) - 0) * 0.3;
    const portrait = this.sc.camera.aspect < 0.8;
    const intro = phase === 'reveal';
    const targetPos = intro ? new THREE.Vector3(rx, 9, -myD + 12) : new THREE.Vector3(rx, portrait ? 3.4 : 3.0, -myD + (portrait ? 6.8 : 6.2));
    const look = new THREE.Vector3(rx * 0.6, intro ? 0 : 1.0, -myD - (portrait ? 7 : 9));
    if (!this.camInit) {
      this.sc.camera.position.set(0, 14, 18);
      this.camInit = true;
    }
    this.sc.camera.position.lerp(targetPos, Math.min(1, dt * (intro ? 1.2 : 5)));
    if (this.shake > 0) {
      this.shake = Math.max(0, this.shake - dt);
      this.sc.camera.position.x += (Math.random() - 0.5) * this.shake * 0.5;
      this.sc.camera.position.y += (Math.random() - 0.5) * this.shake * 0.4;
    }
    this.sc.camera.lookAt(look);
    this.sc.sun.position.set(6, 12, -myD + 4);
    this.sc.sun.target.position.set(0, 0, -myD - 4);
    this.sc.labels.update(this.sc.camera);
    this.updateHudFrame(t);
  }

  onFinish() {
    if (this.finishedShown) return;
    this.finishedShown = true;
    sfx.fanfare();
    crowd.airhorn();
    sfx.crowd(true);
    haptic([30, 50, 30]);
  }

  // ───── HUD ─────
  mountHud(root) {
    const pc = this.app.device === 'pc';
    const time = h('span', { class: 'chip rh-time' });
    const place = h('span', { class: 'rh-place display' });
    const rival = h('span', { class: 'chip rh-rival' });
    const rail = h('div', { class: 'rh-rail' });
    const cue = h('div', { class: 'rh-cue' });
    const count = h('div', { class: 'rh-count display' });
    const finish = h('div', { class: 'rh-finish' });
    const deal = h('div', { class: 'rh-deal' });
    const padLabel = h('span', { class: 'pad-label display', text: pc ? 'MASH SPACE' : 'TAP TAP TAP' });
    const speedRing = h('div', { class: 'speed-ring', html: '<svg viewBox="0 0 120 120"><circle cx="60" cy="60" r="52" class="sr-bg"/><circle cx="60" cy="60" r="52" class="sr-fg" pathLength="100"/></svg>' });
    const pad = h('div', { class: 'rh-pad' }, speedRing, h('div', { class: 'pad-btn' }, padLabel));
    const hint = h('div', { class: 'rh-hint' }, pc ? 'W / ↑ jump · S / ↓ duck' : 'or swipe ↑ / ↓');
    // Big, obvious side buttons: nobody has to discover a swipe mid-race.
    const sideBtn = (kind, arrow, label) => {
      const b = h('button', { class: `rh-side ${kind}`, type: 'button', 'aria-label': label }, h('span', { class: 'rs-arrow', text: arrow }), h('span', { class: 'rs-label display', text: label }));
      b.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        b.classList.remove('hit');
        void b.offsetWidth;
        b.classList.add('hit');
        setTimeout(() => b.classList.remove('hit'), 140);
        this.action(kind);
      });
      return b;
    };
    const duckBtn = sideBtn('duck', '↓', 'DUCK');
    const jumpBtn = sideBtn('jump', '↑', 'JUMP');
    const flash = h('div', { class: 'rh-flash' });
    const hud = h('div', { class: 'race-hud' + (pc ? ' pc' : '') }, h('div', { class: 'rh-top' }, time, place, rival), rail, cue, count, finish, deal, flash, h('div', { class: 'rh-bottom' }, h('div', { class: 'rh-row' }, duckBtn, pad, jumpBtn), hint));
    root.appendChild(hud);
    this.hudEls = { hud, time, place, rival, rail, cue, count, finish, deal, pad, speedRing, flash, duckBtn, jumpBtn, railDots: new Map() };
    this.coach = new Coach(this.app, root, { target: () => this.hudEls?.pad, text: () => (this.app.device === 'pc' ? "MASH SPACE TO RUN" : "TAP HERE FAST TO RUN") });
    this.flashHit = () => {
      flash.classList.remove('on');
      flash.textContent = OOFS[Math.floor(Math.random() * OOFS.length)];
      void flash.offsetWidth;
      flash.classList.add('on');
    };
    // touch/mouse input on the whole play surface
    const surf = root;
    surf.style.touchAction = 'none';
    surf.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      if (e.target.closest('button, .topbar')) return;
      try {
        surf.setPointerCapture(e.pointerId);
      } catch {}
      if (e.pointerType === 'mouse') {
        this.tap(); // mouse click = immediate tap (no swipe on PC)
        return;
      }
      this.classifier.down(e.pointerId, e.clientX, e.clientY, performance.now());
      pad.classList.add('down');
    });
    surf.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'mouse') return;
      const ev = this.classifier.move(e.pointerId, e.clientX, e.clientY, performance.now());
      if (ev?.type === 'swipe') this.action(ev.dir === 'up' ? 'jump' : 'duck');
    });
    const up = (e) => {
      if (e.pointerType === 'mouse') return;
      const ev = this.classifier.up(e.pointerId, e.clientX, e.clientY, performance.now());
      if (ev?.type === 'tap') this.tap();
      pad.classList.remove('down');
    };
    surf.addEventListener('pointerup', up);
    surf.addEventListener('pointercancel', (e) => {
      this.classifier.cancel(e.pointerId);
      pad.classList.remove('down');
    });
    surf.addEventListener('lostpointercapture', (e) => this.classifier.cancel(e.pointerId));
  }

  padPulse() {
    const p = this.hudEls?.pad;
    if (!p) return;
    p.classList.remove('pulse');
    void p.offsetWidth;
    p.classList.add('pulse');
  }

  updateHud() {
    const s = this.app.s;
    const e = this.hudEls;
    if (!e) return;
    if (s.myDeal) {
      setText(e.deal, `Secret deal: ${s.myDeal.text}`);
      e.deal.style.display = '';
    } else e.deal.style.display = 'none';
  }

  updateHudFrame(t) {
    const e = this.hudEls;
    if (!e || !this.course) return;
    const s = this.app.s;
    const phase = s.phase.name;
    // countdown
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
    } else if (phase === 'play' && t < 0.7) {
      if (e.count.textContent !== 'GO!') {
        e.count.textContent = 'GO!';
        e.count.classList.remove('pop');
        void e.count.offsetWidth;
        e.count.classList.add('pop');
        sfx.go();
      }
      e.count.style.display = '';
    } else e.count.style.display = 'none';
    // timer
    const left = Math.max(0, this.duration - Math.max(0, t));
    setText(e.time, clock(phase === 'play' ? left : this.duration));
    // places
    const you = s.you;
    const list = [...this.runners].map(([id, r]) => ({ id, d: id === you && this.pred ? this.pred.d : r.d, fin: id === you ? this.pred?.finishedAt : r.fin }));
    list.sort((a, b) => (a.fin != null && b.fin != null ? a.fin - b.fin : a.fin != null ? -1 : b.fin != null ? 1 : b.d - a.d));
    const myPlace = list.findIndex((x) => x.id === you) + 1;
    // nobody has moved yet: a place would be a lie
    setText(e.place, list.some((x) => x.d > 0.5) ? ordinal(myPlace) : '');
    if (this.rivals.length) {
      const rv = list.find((x) => x.id === this.rivals[0]);
      const me = list.find((x) => x.id === you);
      const diff = Math.round((me?.d || 0) - (rv?.d || 0));
      setText(e.rival, `vs ${this.app.name(this.rivals[0])} ${diff >= 0 ? '+' : ''}${diff}m`);
      e.rival.classList.toggle('ahead', diff >= 0);
    } else e.rival.style.display = 'none';
    // progress rail
    for (const x of list) {
      let dot = e.railDots.get(x.id);
      if (!dot) {
        const p = this.app.player(x.id);
        dot = h('span', { class: 'rail-dot' + (x.id === you ? ' me' : '') + (this.rivals.includes(x.id) ? ' rival' : '') + (p?.isStar ? ' star' : ''), title: p?.name || '' });
        dot.appendChild(h('span', { class: 'rail-name', text: x.id === you ? 'YOU' : (p?.name || '').slice(0, 6) }));
        e.rail.appendChild(dot);
        e.railDots.set(x.id, dot);
      }
      const k = Math.min(1, x.d / this.course.length);
      dot.style.transform = `translateY(${(1 - k) * 100}%)`;
      dot.style.top = '0';
      dot._k = k;
    }
    // Names on the rail never stack: a rival right next to me drops their label.
    const meDot = e.railDots.get(you);
    const railH = e.rail.clientHeight || 300;
    for (const [id, dot] of e.railDots) if (id !== you) dot.classList.toggle('close', Boolean(meDot) && Math.abs((dot._k ?? 0) - (meDot._k ?? 0)) * railH < 18);
    // approach cue
    const pr = this.pred;
    if (pr && phase === 'play' && pr.finishedAt == null) {
      const ob = nextObstacleAhead(pr, this.course);
      const dist = ob ? ob.d - pr.d : 99;
      const lead = Math.max(5, (pr.v || 4) * RACE.cueLead);
      const show = ob && dist < lead && dist > -0.3;
      const pc = this.app.device === 'pc';
      const key = show ? `${ob.i}` : null;
      if (key !== this.lastCue) {
        this.lastCue = key;
        if (show) {
          e.cue.className = `rh-cue on ${ob.type}`;
          e.cue.innerHTML = '';
          e.cue.append(h('span', { class: 'cue-arrow', text: ob.type === 'low' ? '↑' : '↓' }), h('span', { class: 'cue-txt display', text: ob.type === 'low' ? (pc ? 'JUMP · W' : 'JUMP!') : pc ? 'DUCK · S' : 'DUCK!' }));
          e.jumpBtn.classList.toggle('want', ob.type === 'low');
          e.duckBtn.classList.toggle('want', ob.type !== 'low');
        } else {
          e.cue.className = 'rh-cue';
          e.jumpBtn.classList.remove('want');
          e.duckBtn.classList.remove('want');
        }
      }
      if (show) e.cue.style.setProperty('--k', String(1 - Math.max(0, dist) / lead));
    } else if (this.lastCue) {
      this.lastCue = null;
      e.cue.className = 'rh-cue';
    }
    // speed ring
    const sp = Math.min(1, (pr?.v || 0) / RACE.vmax);
    e.speedRing.querySelector('.sr-fg').style.strokeDashoffset = String(100 - sp * 100);
    // finished
    if (pr?.finishedAt != null) {
      if (!e.finish.classList.contains('on')) {
        e.finish.classList.add('on');
        e.finish.replaceChildren(h('div', { class: 'display fin-big', text: 'FINISHED!' }), h('div', { class: 'fin-sub', text: `${ordinal(myPlace)} · ${pr.finishedAt.toFixed(1)}s` }));
      }
    }
  }

  unmountHud() {
    this.hudEls = null;
  }

  dispose() {
    window.removeEventListener('keydown', this.onKey);
    window.removeEventListener('keyup', this.onKeyUp);
    this.sc.labels.clear();
    this.sc.labels.root.remove();
    this.scene.traverse((o) => {
      if (o.isInstancedMesh) o.dispose();
    });
  }
}

// ───── practice for the instruction card ─────
export function racePractice(app) {
  const pc = () => app.device === 'pc';
  const done = { tap: 0, jump: false, duck: false };
  const chips = {
    tap: h('span', { class: 'p-chip' }),
    jump: h('button', { class: 'p-chip p-btn jump', type: 'button' }),
    duck: h('button', { class: 'p-chip p-btn duck', type: 'button' }),
  };
  const pad = h('div', { class: 'practice-pad', tabindex: '0', 'aria-label': 'Practice pad' }, h('span', { class: 'pp-txt display' }));
  const el = h('div', { class: 'practice' }, h('p', { class: 'eyebrow', text: 'Try it' }), pad, h('div', { class: 'p-chips' }, chips.tap, chips.jump, chips.duck));
  const meId = app.s.you;
  const paint = () => {
    chips.tap.textContent = done.tap >= 5 ? '✓ Run' : `Run ${done.tap}/5`;
    chips.tap.classList.toggle('ok', done.tap >= 5);
    chips.jump.textContent = done.jump ? '✓ JUMP' : '↑ JUMP';
    chips.jump.classList.toggle('ok', done.jump);
    chips.duck.textContent = done.duck ? '✓ DUCK' : '↓ DUCK';
    chips.duck.classList.toggle('ok', done.duck);
    pad.querySelector('.pp-txt').textContent = pc() ? 'SPACE · W · S' : 'TAP HERE TO RUN';
  };
  paint();
  let runTimer = null;
  const doTap = () => {
    done.tap++;
    sfx.tap();
    pad.classList.remove('pulse');
    void pad.offsetWidth;
    pad.classList.add('pulse');
    app.stage.act(meId, 'run', { speed: 0.8 });
    clearTimeout(runTimer);
    runTimer = setTimeout(() => app.stage.act(meId, 'idle'), 450);
    paint();
  };
  const doAct = (k) => {
    done[k] = true;
    if (k === 'jump') sfx.jump();
    else sfx.duck();
    app.stage.act(meId, k === 'jump' ? 'jump' : 'slide', { dur: 0.62 });
    clearTimeout(runTimer);
    runTimer = setTimeout(() => app.stage.act(meId, 'idle'), 650);
    paint();
  };
  for (const k of ['jump', 'duck']) {
    chips[k].addEventListener('pointerdown', (e) => {
      e.preventDefault();
      doAct(k);
    });
  }
  const gc = new GestureClassifier();
  pad.addEventListener('pointerdown', (e) => {
    try {
      pad.setPointerCapture(e.pointerId);
    } catch {}
    if (e.pointerType === 'mouse') return doTap();
    gc.down(e.pointerId, e.clientX, e.clientY, performance.now());
  });
  pad.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'mouse') return;
    const ev = gc.move(e.pointerId, e.clientX, e.clientY, performance.now());
    if (ev?.type === 'swipe') doAct(ev.dir === 'up' ? 'jump' : 'duck');
  });
  pad.addEventListener('pointerup', (e) => {
    if (e.pointerType === 'mouse') return;
    const ev = gc.up(e.pointerId, e.clientX, e.clientY, performance.now());
    if (ev?.type === 'tap') doTap();
  });
  pad.addEventListener('pointercancel', (e) => gc.cancel(e.pointerId));
  const onKey = (e) => {
    if (['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)) return;
    if (e.key === ' ') {
      e.preventDefault();
      if (!e.repeat) doTap();
    } else if (['w', 'W', 'ArrowUp'].includes(e.key)) {
      e.preventDefault();
      if (!e.repeat) doAct('jump');
    } else if (['s', 'S', 'ArrowDown'].includes(e.key)) {
      e.preventDefault();
      if (!e.repeat) doAct('duck');
    }
  };
  window.addEventListener('keydown', onKey);
  return {
    el,
    dispose() {
      window.removeEventListener('keydown', onKey);
      clearTimeout(runTimer);
    },
  };
}
