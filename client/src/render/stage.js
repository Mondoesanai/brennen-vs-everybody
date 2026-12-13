// The show's home set: a round toy stage with a marquee, bulb rings and
// spotlights. Lobby, pairing, results, gift and finale all happen here.
import * as THREE from 'three';
import { BaseScene, engine } from './engine.js';
import { G, M, basic, mesh, canvasTexture, PALETTE } from './kit.js';
import { Character } from './character.js';
import { Labels } from './labels.js';

export function buildStageSet(scene, opts = {}) {
  const set = new THREE.Group();
  scene.add(set);
  scene.background = new THREE.Color('#1A0F4A');
  scene.fog = new THREE.Fog('#1A0F4A', 30, 70);

  const hemi = new THREE.HemisphereLight('#B9A8FF', '#2A1460', 0.9);
  scene.add(hemi);
  const key = new THREE.DirectionalLight('#FFE9D2', 2.4);
  key.position.set(4, 9, 7);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.camera.left = -9;
  key.shadow.camera.right = 9;
  key.shadow.camera.top = 9;
  key.shadow.camera.bottom = -9;
  key.shadow.camera.near = 1;
  key.shadow.camera.far = 30;
  key.shadow.bias = -0.0008;
  key.shadow.radius = 4;
  scene.add(key);
  const rim = new THREE.DirectionalLight('#7FA8FF', 1.3);
  rim.position.set(-6, 5, -6);
  scene.add(rim);
  const warm = new THREE.PointLight('#FF8A5C', 18, 16, 1.6);
  warm.position.set(-4, 2.5, 4);
  scene.add(warm);

  // Stage disc with glossy top, coral rim and bulb ring
  const stageTop = canvasTexture(1024, 1024, (g, w, h) => {
    const cx = w / 2;
    const grd = g.createRadialGradient(cx, cx, 40, cx, cx, cx);
    grd.addColorStop(0, '#3A1FA8');
    grd.addColorStop(0.7, '#2A1580');
    grd.addColorStop(1, '#1C0E5C');
    g.fillStyle = grd;
    g.fillRect(0, 0, w, h);
    // sunburst wedges
    g.globalAlpha = 0.16;
    for (let i = 0; i < 24; i++) {
      if (i % 2) continue;
      g.beginPath();
      g.moveTo(cx, cx);
      g.arc(cx, cx, cx, (i / 24) * Math.PI * 2, ((i + 1) / 24) * Math.PI * 2);
      g.closePath();
      g.fillStyle = '#8F7BFF';
      g.fill();
    }
    g.globalAlpha = 1;
    for (const [r, c, wdt] of [[0.93, '#FF6B57', 18], [0.86, '#FFF4E0', 6], [0.42, '#FFC23D', 8], [0.36, '#FFF4E0', 3]]) {
      g.beginPath();
      g.arc(cx, cx, cx * r, 0, Math.PI * 2);
      g.strokeStyle = c;
      g.lineWidth = wdt;
      g.stroke();
    }
  });
  const disc = new THREE.Mesh(G.cyl(6.2, 6.4, 0.42, 72), [
    M('#FF6B57', { rough: 0.35 }),
    new THREE.MeshStandardMaterial({ map: stageTop, roughness: 0.22, metalness: 0.05, envMapIntensity: 1.1 }),
    M('#FF6B57'),
  ]);
  disc.position.y = -0.21;
  disc.receiveShadow = true;
  set.add(disc);
  const lip = mesh(G.torus(6.3, 0.09, Math.PI * 2, 96), M('#FFF4E0', { rough: 0.3 }), { y: 0.0, rx: Math.PI / 2 });
  set.add(lip);
  // bulbs around the stage
  const bulbMat = M('#FFE9A8', { emissive: '#FFD27A', ei: 1.6, rough: 0.2 });
  const bulbs = new THREE.InstancedMesh(G.sphere(10), bulbMat, 56);
  const m4 = new THREE.Matrix4();
  for (let i = 0; i < 56; i++) {
    const a = (i / 56) * Math.PI * 2;
    m4.compose(new THREE.Vector3(Math.cos(a) * 6.42, -0.2, Math.sin(a) * 6.42), new THREE.Quaternion(), new THREE.Vector3(0.07, 0.07, 0.07));
    bulbs.setMatrixAt(i, m4);
  }
  set.add(bulbs);

  // floor beyond the stage
  const floor = mesh(G.circle(40, 64), M('#160B40', { rough: 0.6 }), { y: -0.42, rx: -Math.PI / 2, recv: true });
  set.add(floor);

  // Back wall: tall rounded light columns in alternating colours
  const cols = new THREE.Group();
  const colColors = ['#3D25B8', '#2E3FE0', '#5B2DD6'];
  for (let i = -6; i <= 6; i++) {
    const a = (i / 6) * 1.15;
    const r = 13;
    const x = Math.sin(a) * r;
    const z = -Math.cos(a) * r + 2;
    const h = 7 + (Math.abs(i) % 3) * 1.2;
    const col = mesh(G.rbox(1.5, h, 0.8, 0.35), M(colColors[(i + 6) % 3], { rough: 0.5 }), { x, y: h / 2 - 0.4, z, ry: -a });
    cols.add(col);
    const strip = mesh(G.rbox(0.18, h - 1.2, 0.1, 0.08), basic(i % 2 ? '#FF8A6B' : '#9FE870'), { x: x + Math.cos(a) * 0.0, y: h / 2 - 0.4, z: z + 0.42, ry: -a });
    strip.position.x += Math.sin(a) * 0.42;
    strip.position.z += Math.cos(a) * 0.0;
    cols.add(strip);
  }
  set.add(cols);

  // Marquee sign
  const signTex = canvasTexture(1024, 400, (g, w, h) => drawMarquee(g, w, h, opts.star || 'BRENNAN'));
  const sign = new THREE.Group();
  sign.position.set(0, 4.6, -7.5);
  const board = mesh(G.rbox(9.2, 3.6, 0.5, 0.4), M('#FF6B57', { rough: 0.35 }), {});
  const face = new THREE.Mesh(G.plane(8.6, 3.36), new THREE.MeshBasicMaterial({ map: signTex, toneMapped: false, fog: false }));
  face.position.z = 0.26;
  sign.add(board, face);
  const signBulbs = new THREE.InstancedMesh(G.sphere(8), bulbMat, 40);
  let k = 0;
  for (let i = 0; i < 14; i++) {
    for (const y of [-1.68, 1.68]) {
      m4.compose(new THREE.Vector3(-4.3 + (i / 13) * 8.6, y, 0.3), new THREE.Quaternion(), new THREE.Vector3(0.08, 0.08, 0.08));
      signBulbs.setMatrixAt(k++, m4);
    }
  }
  for (let i = 0; i < 6; i++) {
    for (const x of [-4.45, 4.45]) {
      m4.compose(new THREE.Vector3(x, -1.2 + (i / 5) * 2.4, 0.3), new THREE.Quaternion(), new THREE.Vector3(0.08, 0.08, 0.08));
      signBulbs.setMatrixAt(k++, m4);
    }
  }
  signBulbs.count = k;
  sign.add(signBulbs);
  set.add(sign);

  // Spotlight cones (additive, soft)
  const coneMat = new THREE.MeshBasicMaterial({ color: '#BFAFFF', transparent: true, opacity: 0.07, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  const spots = [];
  for (const [x, z, c] of [[-4.5, -1, '#C9B8FF'], [4.5, -1, '#FFC8B0'], [0, 2.5, '#FFF0C8']]) {
    const mat = coneMat.clone();
    mat.color.set(c);
    const cone = new THREE.Mesh(new THREE.ConeGeometry(2.2, 11, 32, 1, true), mat);
    cone.position.set(x, 5, z);
    set.add(cone);
    spots.push(cone);
  }

  // drifting confetti-dust in the air for depth
  const dustGeo = new THREE.BufferGeometry();
  const N = 140;
  const pos = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) {
    pos[i * 3] = (Math.random() - 0.5) * 24;
    pos[i * 3 + 1] = Math.random() * 9;
    pos[i * 3 + 2] = (Math.random() - 0.5) * 18 - 2;
  }
  dustGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const dust = new THREE.Points(dustGeo, new THREE.PointsMaterial({ color: '#FFE3C2', size: 0.05, transparent: true, opacity: 0.5, depthWrite: false }));
  set.add(dust);

  return {
    set,
    key,
    spots,
    sign,
    signTex,
    redrawSign(star, winner) {
      const g = signTex.image.getContext('2d');
      if (winner) drawWinnerSign(g, signTex.image.width, signTex.image.height, winner);
      else drawMarquee(g, signTex.image.width, signTex.image.height, star);
      signTex.needsUpdate = true;
    },
    update(t) {
      spots.forEach((s, i) => {
        s.rotation.z = Math.sin(t * 0.4 + i * 2) * 0.18;
        s.rotation.x = Math.cos(t * 0.33 + i) * 0.1;
      });
      bulbMat.emissiveIntensity = 1.4 + Math.sin(t * 3) * 0.25;
      const p = dust.geometry.attributes.position;
      for (let i = 0; i < N; i++) {
        let y = p.getY(i) + 0.003;
        if (y > 9) y = 0;
        p.setY(i, y);
      }
      p.needsUpdate = true;
    },
  };
}

export function drawMarquee(g, w, h, star) {
  g.clearRect(0, 0, w, h);
  const grd = g.createLinearGradient(0, 0, 0, h);
  grd.addColorStop(0, '#2A1580');
  grd.addColorStop(1, '#1B0F5C');
  g.fillStyle = grd;
  g.fillRect(0, 0, w, h);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const name = (star || 'BRENNAN').toUpperCase();
  let size = 150;
  g.font = `${size}px "Lilita One", system-ui, sans-serif`;
  while (g.measureText(name).width > w * 0.86 && size > 60) {
    size -= 6;
    g.font = `${size}px "Lilita One", system-ui, sans-serif`;
  }
  // chunky extruded type
  for (let i = 10; i > 0; i--) {
    g.fillStyle = i > 5 ? '#A8321F' : '#D94A33';
    g.fillText(name, w / 2, h * 0.36 + i);
  }
  g.fillStyle = '#FFF4E0';
  g.fillText(name, w / 2, h * 0.36);
  g.font = `64px "Lilita One", system-ui, sans-serif`;
  g.fillStyle = '#C5F23A';
  g.fillText('vs.', w * 0.2, h * 0.78);
  g.fillStyle = '#FFF4E0';
  g.fillText('EVERYBODY', w * 0.58, h * 0.78);
}

/** The marquee flips to the champion's name at the end of a match. */
export function drawWinnerSign(g, w, h, { name, pts }) {
  g.clearRect(0, 0, w, h);
  const grd = g.createLinearGradient(0, 0, 0, h);
  grd.addColorStop(0, '#2A1580');
  grd.addColorStop(1, '#1B0F5C');
  g.fillStyle = grd;
  g.fillRect(0, 0, w, h);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = `52px "Lilita One", system-ui, sans-serif`;
  g.fillStyle = '#C5F23A';
  g.fillText("TONIGHT'S WINNER", w / 2, h * 0.17);
  const up = String(name || '').toUpperCase();
  let size = 140;
  g.font = `${size}px "Lilita One", system-ui, sans-serif`;
  while (g.measureText(up).width > w * 0.86 && size > 56) {
    size -= 6;
    g.font = `${size}px "Lilita One", system-ui, sans-serif`;
  }
  for (let i = 10; i > 0; i--) {
    g.fillStyle = i > 5 ? '#A8321F' : '#D94A33';
    g.fillText(up, w / 2, h * 0.5 + i);
  }
  g.fillStyle = '#FFF4E0';
  g.fillText(up, w / 2, h * 0.5);
  g.font = `60px "Lilita One", system-ui, sans-serif`;
  g.fillStyle = '#FFF4E0';
  g.fillText(pts, w / 2, h * 0.82);
}

// ─────────────────────────────────────────────────────────────

export class StageScene extends BaseScene {
  constructor() {
    super();
    this.stage = buildStageSet(this.scene);
    this.cast = new Map(); // id -> {ch, target, ...}
    this.labels = new Labels('stage');
    this.mode = 'lobby';
    this.camT = { pos: new THREE.Vector3(0, 3.4, 12.5), look: new THREE.Vector3(0, 1.2, 0) };
    this.camera.position.copy(this.camT.pos);
    this.lookNow = this.camT.look.clone();
    this.t = 0;
    this.starName = 'BRENNAN';
  }

  enter() {
    this.labels.show(true);
  }
  exit() {
    this.labels.show(false);
  }

  setStarName(n) {
    const up = (n || 'BRENNAN').toUpperCase();
    if (up !== this.starName) {
      this.starName = up;
      this.stage.redrawSign(up, this.signWinner);
    }
  }

  /** {name, pts} turns the marquee into the winner sign; null restores the title. */
  setSignWinner(w) {
    const key = w ? `${w.name}|${w.pts}` : '';
    if (key === (this.signKey || '')) return;
    this.signKey = key;
    this.signWinner = w;
    this.stage.redrawSign(this.starName, w);
  }

  /** Decorative cast for the home/join screens before you are in a room. */
  setDemo(on) {
    if (on) {
      if (this.cast.size) return;
      const demo = [
        { id: 'demo-star', name: 'BRENNAN', design: 'star', isStar: true, connected: true },
        { id: 'demo-a', name: '', design: 'coral', connected: true },
        { id: 'demo-b', name: '', design: 'lime', connected: true },
        { id: 'demo-c', name: '', design: 'grape', connected: true },
        { id: 'demo-d', name: '', design: 'sky', connected: true },
        { id: 'demo-e', name: '', design: 'peach', connected: true },
      ];
      this.setPlayers(demo, null);
      for (const id of this.cast.keys()) this.labels.remove(id);
      setTimeout(() => {
        this.act('demo-star', 'smug');
        this.act('demo-a', 'wave');
        this.act('demo-c', 'think');
      }, 900);
    } else {
      for (const id of [...this.cast.keys()]) {
        if (!id.startsWith('demo-')) continue;
        this.cast.get(id).ch.dispose();
        this.cast.delete(id);
        this.labels.remove(id);
      }
    }
  }

  /** Sync the cast with the player list. */
  setPlayers(players, youId) {
    const ids = new Set(players.map((p) => p.id));
    for (const [id, c] of this.cast) {
      if (!ids.has(id)) {
        c.ch.dispose();
        this.labels.remove(id);
        this.cast.delete(id);
      }
    }
    for (const p of players) {
      let c = this.cast.get(p.id);
      if (c && c.design !== p.design) {
        c.ch.dispose();
        this.cast.delete(p.id);
        c = null;
      }
      if (!c) {
        const ch = new Character(p.design);
        ch.root.position.set(0, 7, 0);
        ch.root.scale.setScalar(0.001);
        this.scene.add(ch.root);
        c = { ch, design: p.design, target: new THREE.Vector3(), face: 0, arrive: 0, drop: 7, dropV: 0, scale: 0 };
        this.cast.set(p.id, c);
        ch.setState('idle');
      }
      c.p = p;
      this.labels.set(p.id, ch(c).head, this.tagText(p), { star: p.isStar, you: p.id === youId, off: !p.connected });
    }
    // Keep the current grouping: a roster refresh must not reset everyone's mark.
    this.layout(this.groups);
  }

  layout(groups = null) {
    const list = [...this.cast.values()];
    const n = list.length;
    if (!n) return;
    let slots = [];
    if (groups && groups.length) {
      // groups stand together, spread across the stage
      const per = groups.length;
      groups.forEach((g, gi) => {
        const cx = per === 1 ? 0 : -4.2 + (gi % 4) * (8.4 / Math.max(1, Math.min(4, per) - 1));
        const cz = 0.6 - 2.8 * Math.floor(gi / 4);
        g.forEach((id, k) => slots.push({ id, x: cx + (k - (g.length - 1) / 2) * 0.95, z: cz + (k % 2) * 0.1 }));
      });
    } else {
      // star centre-front; everyone else alternates outward on a gentle
      // curve, with a second staggered row past seven people
      const star = list.find((c) => c.p.isStar);
      const others = list.filter((c) => !c.p.isStar);
      const sp = 1.55;
      const curve = (x) => 1.3 - 0.09 * x * x;
      if (star) slots.push({ id: star.p.id, x: 0, z: 1.5 });
      // rows of six; odd rows sit in the gaps of the row in front (16 people = 3 rows)
      others.forEach((c, j) => {
        const row = Math.floor(j / 6);
        const i = j % 6;
        const side = i % 2 ? 1 : -1;
        const x = row % 2 ? side * (Math.floor(i / 2) * sp + sp * 0.5) : side * (Math.floor(i / 2) + 1) * sp - (star ? 0 : side * sp * 0.5);
        slots.push({ id: c.p.id, x, z: curve(x) - 1.6 * row });
      });
    }
    for (const s of slots) {
      const c = this.cast.get(s.id);
      if (c) c.target.set(s.x, 0, s.z);
    }
    const focused = this.focus ? slots.filter((s) => this.focus.includes(s.id)) : [];
    this.fitCamera(focused.length ? focused : slots);
  }

  /** Frame only these contestants (e.g. my team), or everyone with null. */
  setFocus(ids) {
    const key = ids ? ids.join(',') : '';
    if (key === (this.focus ? this.focus.join(',') : '')) return;
    this.focus = ids && ids.length ? ids.slice() : null;
    this.layout(this.groups);
  }

  /**
   * UI panels cover part of the screen (bottom sheet on phones, side panel on
   * PC). Shift the projection so the stage is centred in the uncovered region
   * and fit the camera to that region instead of the whole window.
   */
  setInsets({ right = 0, bottom = 0, top = 0 } = {}) {
    const prev = this.insets || {};
    if (prev.right === right && prev.bottom === bottom && prev.top === top) return;
    this.insets = { right, bottom, top };
    this.applyView();
    this.layout(this.groups);
  }

  setFraming(mode) {
    if (this.framing === mode) return;
    this.framing = mode;
    this.layout(this.groups);
  }

  applyView() {
    const W = this.labels.w || window.innerWidth;
    const H = this.labels.h || window.innerHeight;
    const { right = 0, bottom = 0, top = 0 } = this.insets || {};
    if (right || bottom || top) this.camera.setViewOffset(W, H, right / 2, (bottom - top) / 2, W, H);
    else this.camera.clearViewOffset();
  }

  fitCamera(slots) {
    const W = this.labels.w || window.innerWidth;
    const H = this.labels.h || window.innerHeight;
    const { right = 0, bottom = 0, top = 0 } = this.insets || {};
    const rw = Math.max(200, W - right);
    const rh = Math.max(200, H - bottom - top);
    const tv = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const kx = tv * (rw / H); // tan of half the horizontal view of the region
    const ky = tv * (rh / H);
    if (this.framing === 'home') {
      // Marquee + stage: the sign is the title treatment.
      const halfW = 5.4;
      const halfH = 4.4;
      const D = Math.max(halfW / kx, halfH / ky, 10);
      this.signY = 4.6;
      this.camT.look.set(0, 2.9, -3);
      this.camT.pos.set(0, 2.9 + D * 0.12, -3 + D);
      return;
    }
    // Portrait + cast: there is no room for the marquee above the cast, so it flies up out of shot.
    this.signY = W / H < 0.9 ? 11.5 : 4.6;
    const xsRaw = slots.map((s) => s.x);
    const zs = slots.map((s) => s.z);
    // Centre on the group when focused; the whole cast stays centred on 0.
    const xc = this.focus && xsRaw.length ? (Math.max(...xsRaw) + Math.min(...xsRaw)) / 2 : 0;
    const span = Math.max(this.focus ? 1.3 : 2.2, ...xsRaw.map((x) => Math.abs(x - xc))) + 1.0;
    const zc = zs.length ? (Math.max(...zs) + Math.min(...zs)) / 2 : 0;
    // Portrait: leave headroom for a celebration jump and its name tag under the top bar.
    const portrait = W / H < 0.9;
    const tall = portrait ? 1.95 : 1.55;
    const lookY = portrait ? 1.25 : 1.05;
    const D = Math.min(30, Math.max(span / kx, tall / ky, this.focus ? (rw > 700 ? 8 : 4.2) : 6.5));
    this.camT.look.set(xc, lookY, zc);
    this.camT.pos.set(xc, lookY + D * 0.2, zc + D);
  }

  act(id, state, params) {
    const c = this.cast.get(id);
    if (c) c.ch.setState(state, params || {});
  }

  express(id, face, s) {
    this.cast.get(id)?.ch.express(face, s);
  }

  all(state) {
    for (const c of this.cast.values()) c.ch.setState(state);
  }

  resize(w, h) {
    super.resize(w, h);
    this.labels.w = w;
    this.labels.h = h;
    this.applyView();
    this.layout(this.groups);
  }

  setGroups(groups) {
    this.groups = groups;
    this.layout(groups);
  }

  update(dt, t) {
    this.t += dt;
    this.stage.update(t);
    for (const c of this.cast.values()) {
      const ch = c.ch;
      // drop-in arrival with a spring landing
      if (c.drop > 0) {
        c.dropV -= 30 * dt;
        c.drop = Math.max(0, c.drop + c.dropV * dt);
        if (c.drop === 0) {
          ch.squash(-0.55);
          c.dropV = 0;
        }
      }
      c.scale += (1 - c.scale) * Math.min(1, dt * 10);
      ch.root.scale.setScalar(ch.baseScale * Math.max(0.001, c.scale));
      const pos = ch.root.position;
      const dx = c.target.x - pos.x;
      const dz = c.target.z - pos.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 0.05) {
        const sp = Math.min(dist, Math.max(dt, engine.rawDt) * 4.2);
        pos.x += (dx / dist) * sp;
        pos.z += (dz / dist) * sp;
        ch.root.rotation.y = lerpAngle(ch.root.rotation.y, Math.atan2(dx, dz), dt * 10);
        if (ch.state === 'idle') ch.setState('run', { speed: 0.4 });
        c.moving = true;
      } else {
        if (c.moving && ch.state === 'run') ch.setState(c.rest || 'idle');
        c.moving = false;
        ch.root.rotation.y = lerpAngle(ch.root.rotation.y, c.face || 0, dt * 6);
      }
      pos.y = c.drop;
      ch.update(dt);
    }
    // marquee lift (spring-ish ease, never on the critical path)
    const sign = this.stage.sign;
    if (sign && this.signY != null && Math.abs(sign.position.y - this.signY) > 0.002) {
      sign.position.y += (this.signY - sign.position.y) * Math.min(1, Math.max(dt, engine.rawDt) * 3.2);
    }
    // camera ease
    const camK = Math.min(1, Math.max(dt, engine.rawDt) * 2.5);
    this.camera.position.lerp(this.camT.pos, camK);
    this.lookNow.lerp(this.camT.look, camK);
    this.camera.position.x += Math.sin(this.t * 0.25) * 0.004;
    this.camera.lookAt(this.lookNow);
    if (this.bubbleAlive && !this.bubbleAlive()) this.setBubbles(null);
    this.labels.update(this.camera);
  }

  /** A name tag's text: the name, plus this round's points during results. */
  tagText(p) {
    const t = this.pointTags && performance.now() < this.pointTagsUntil ? this.pointTags[p.id] : null;
    return t ? `${p.name} ${t}` : p.name;
  }

  /**
   * Results: up to three short speech bubbles ("I TOOK THE MONEY") over the
   * people this round's receipts are about. Gone after ms, or as soon as
   * alive() says the results screen has left.
   */
  setBubbles(map, ms = 9000, alive = null) {
    this.bubbleAlive = alive;
    for (const [id] of this.cast) this.labels.setBubble(id, map?.[id]?.[0] || null, map?.[id]?.[1] || '');
    clearTimeout(this.bubblesT);
    if (map) this.bubblesT = setTimeout(() => this.setBubbles(null), ms);
  }

  /** Results: everyone's points ride above their head for a while. */
  setPointTags(map, ms = 11500) {
    this.pointTags = map;
    this.pointTagsUntil = performance.now() + ms;
    const paint = () => {
      for (const [id, c] of this.cast) if (c.p) this.labels.setText(id, this.tagText(c.p));
    };
    paint();
    clearTimeout(this.pointTagsT);
    this.pointTagsT = setTimeout(() => {
      this.pointTags = null;
      paint();
    }, ms);
  }
}

function ch(c) {
  return c.ch;
}

export function lerpAngle(a, b, t) {
  let d = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * Math.min(1, t);
}
