// Two People, One Brain — client. A toy labyrinth on the show's turntable.
// Each partner works ONE knob (coral = left/right, sky = up/down); the board
// tips with their inputs and the marble rolls. The ball itself is simulated on
// the server; phones draw it, smooth it and show who is pushing which way.
import * as THREE from 'three';
import { BaseScene, setScene, onFrame } from '../render/engine.js';
import { G, M, basic, mesh, canvasTexture, blobShadow } from '../render/kit.js';
import { Character } from '../render/character.js';
import { Labels } from '../render/labels.js';
import { MAZE } from '../../../shared/maze.js';
import { send, serverNow } from '../net.js';
import { h, setText } from '../ui/dom.js';
import { sfx, haptic, crowd } from '../audio.js';

const PLOPS = ['PLOP.', 'IN THE HOLE!', 'WHOOPS', 'BYE BYE BALL'];
import { clock, ordinal } from '../ui/util.js';
import { Coach } from '../ui/coach.js';

const AXIS_COL = { h: '#FF6B57', v: '#47B5FF', g: '#FFC23D' };
const BOARD_Y = 0.62;
const WALL_H = 0.4;

class MazeScene extends BaseScene {
  constructor() {
    super();
    const sc = this.scene;
    sc.background = new THREE.Color('#1D1160');
    sc.fog = new THREE.Fog('#1D1160', 26, 60);
    sc.add(new THREE.HemisphereLight('#D9CCFF', '#2A1670', 0.95));
    const sun = new THREE.DirectionalLight('#FFE9D2', 2.35);
    sun.position.set(-4.5, 15, 7.5);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    const c = sun.shadow.camera;
    c.left = -7;
    c.right = 7;
    c.top = 8;
    c.bottom = -8;
    c.near = 2;
    c.far = 40;
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.025;
    sc.add(sun, sun.target);
    const rim = new THREE.DirectionalLight('#8EA2FF', 0.85);
    rim.position.set(7, 6, -10);
    sc.add(rim);
    this.sun = sun;
    this.camera.fov = 36;
    this.labels = new Labels('maze');
    this.labels.offsetY = 0.5;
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

// ───── textures ─────
function floorTexture(cols, rows) {
  const px = 72;
  const t = canvasTexture(cols * px, rows * px, (g, w, hh) => {
    g.fillStyle = '#2633B8';
    g.fillRect(0, 0, w, hh);
    for (let y = 0; y < rows; y++)
      for (let x = 0; x < cols; x++) {
        g.fillStyle = (x + y) % 2 ? '#2D3BC9' : '#2A37C1';
        roundRect(g, x * px + 5, y * px + 5, px - 10, px - 10, 12);
        g.fill();
      }
    g.fillStyle = 'rgba(255,244,224,0.16)';
    for (let y = 0; y <= rows; y++) for (let x = 0; x <= cols; x++) {
      g.beginPath();
      g.arc(x * px, y * px, 3, 0, Math.PI * 2);
      g.fill();
    }
  });
  return t;
}

function roundRect(g, x, y, w, hh, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + hh, r);
  g.arcTo(x + w, y + hh, x, y + hh, r);
  g.arcTo(x, y + hh, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

function marbleTexture() {
  return canvasTexture(256, 128, (g, w, hh) => {
    g.fillStyle = '#C5F23A';
    g.fillRect(0, 0, w, hh);
    // a cream band and coral swirl so rolling reads instantly
    g.fillStyle = '#FFF4E0';
    g.fillRect(0, hh * 0.44, w, hh * 0.12);
    g.strokeStyle = '#FF6B57';
    g.lineWidth = 10;
    g.beginPath();
    for (let x = 0; x <= w; x += 4) g.lineTo(x, hh * 0.24 + Math.sin((x / w) * Math.PI * 4) * 12);
    g.stroke();
    g.fillStyle = '#1B1147';
    g.beginPath();
    g.arc(w * 0.25, hh * 0.76, 9, 0, Math.PI * 2);
    g.arc(w * 0.75, hh * 0.76, 9, 0, Math.PI * 2);
    g.fill();
  });
}

function holeTexture() {
  return canvasTexture(128, 128, (g) => {
    const grd = g.createRadialGradient(64, 64, 6, 64, 64, 64);
    grd.addColorStop(0, '#04010E');
    grd.addColorStop(0.62, '#0B0526');
    grd.addColorStop(0.86, '#1A0F4A');
    grd.addColorStop(1, 'rgba(26,15,74,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, 128, 128);
  });
}

function stripeTex(a, b) {
  const t = canvasTexture(128, 32, (g, w, hh) => {
    g.fillStyle = b;
    g.fillRect(0, 0, w, hh);
    g.fillStyle = a;
    for (let i = -2; i < 10; i++) {
      g.beginPath();
      g.moveTo(i * 16, 0);
      g.lineTo(i * 16 + 8, 0);
      g.lineTo(i * 16 + 8 - 12, hh);
      g.lineTo(i * 16 - 12, hh);
      g.fill();
    }
  });
  t.wrapS = THREE.RepeatWrapping;
  return t;
}

function signTexture(text, bg, fg, w = 256, hh = 128, size = 84) {
  return canvasTexture(w, hh, (g) => {
    g.fillStyle = bg;
    roundRect(g, 4, 4, w - 8, hh - 8, 22);
    g.fill();
    g.fillStyle = fg;
    g.font = `${size}px "Lilita One", sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, w / 2, hh / 2 + 6);
  });
}

function arrowGeo() {
  const s = new THREE.Shape();
  s.moveTo(0, 0.07);
  s.lineTo(0.3, 0.07);
  s.lineTo(0.3, 0.17);
  s.lineTo(0.52, 0);
  s.lineTo(0.3, -0.17);
  s.lineTo(0.3, -0.07);
  s.lineTo(0, -0.07);
  s.closePath();
  return new THREE.ShapeGeometry(s);
}

export class MazeClient {
  constructor(app) {
    this.id = 'maze';
    this.app = app;
    this.sc = new MazeScene();
    this.scene = this.sc.scene;
    this.hud = null;
    this.srv = null;
    this.disp = null;
    this.vel = { x: 0, y: 0 };
    this.tilt = { x: 0, z: 0 };
    this.keys = new Set();
    this.local = { h: 0, v: 0 };
    this.sent = { mx: { a: 0, at: 0, timer: 0 }, my: { a: 0, at: 0, timer: 0 } };
    this.brakeOn = false;
    this.shake = 0;
    this.fall = 0;
    this.pop = 1;
    this.ctlMode = null;
    this.onKey = this.onKey.bind(this);
    this.onKeyUp = this.onKeyUp.bind(this);
    this.onBlur = () => this.releaseAll();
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
    if (this.maze) return;
    this.maze = d.maze;
    this.team = d.team || [];
    this.teams = d.teams || [];
    this.roles = d.roles || { h: this.me, v: this.me, g: null };
    this.trio = d.trio;
    this.marked = d.marked;
    this.duration = d.duration;
    this.myTeamIdx = this.teams.findIndex((t) => t.includes(this.me));
    this.buildWorld();
    this.fitCamera();
    this.renderControls();
  }

  // maze (x, y) → world, y=0 nearest the camera
  wx(x) {
    return x - this.maze.cols / 2;
  }
  wz(y) {
    return this.maze.rows / 2 - y;
  }

  buildWorld() {
    const sc = this.scene;
    const { cols, rows } = this.maze;
    // studio floor + turntable
    sc.add(mesh(G.plane(160, 160), M('#170D4E', { rough: 0.9 }), { y: -0.01, rx: -Math.PI / 2, recv: true }));
    const table = mesh(G.cyl(7.4, 7.6, 0.5, 64), M('#3A22A8', { rough: 0.55 }), { y: 0.25, recv: true });
    sc.add(table);
    sc.add(mesh(G.torus(7.45, 0.09, Math.PI * 2, 96), M('#FFF4E0', { rough: 0.3 }), { y: 0.5, rx: Math.PI / 2 }));
    // marquee bulbs around the turntable rim
    const bulbs = new THREE.InstancedMesh(G.sphere(10), M('#FFF4E0', { emissive: '#FFD98A', ei: 1.6 }), 48);
    const m4 = new THREE.Matrix4();
    for (let i = 0; i < 48; i++) {
      const a = (i / 48) * Math.PI * 2;
      m4.compose(new THREE.Vector3(Math.cos(a) * 7.0, 0.52, Math.sin(a) * 7.0), new THREE.Quaternion(), new THREE.Vector3(0.09, 0.09, 0.09));
      bulbs.setMatrixAt(i, m4);
    }
    bulbs.instanceMatrix.needsUpdate = true;
    sc.add(bulbs);
    this.bulbs = bulbs;

    // the board tips as one piece
    const board = new THREE.Group();
    board.position.y = BOARD_Y;
    sc.add(board);
    this.board = board;
    // frame + floor
    board.add(mesh(G.rbox(cols + 0.9, 0.34, rows + 0.9, 0.16), M('#FF6B57', { rough: 0.4 }), { y: -0.17, cast: true, recv: true }));
    board.add(mesh(G.rbox(cols + 0.5, 0.06, rows + 0.5, 0.03), M('#1B1147', { rough: 0.6 }), { y: -0.0 }));
    const floor = mesh(G.plane(cols, rows), new THREE.MeshStandardMaterial({ map: floorTexture(cols, rows), roughness: 0.42 }), { y: 0.032, rx: -Math.PI / 2, recv: true });
    board.add(floor);

    // walls: border in coral, inside in cream; the marked wall (deal only) in gold
    const inner = M('#FFF4E0', { rough: 0.36 });
    const outer = M('#FFB4A6', { rough: 0.38 });
    this.markMat = new THREE.MeshStandardMaterial({ color: '#FFC23D', roughness: 0.3, emissive: new THREE.Color('#FF9E1F'), emissiveIntensity: 0.4 });
    for (const w of this.maze.walls) {
      const bw = w.x1 - w.x0;
      const bd = w.y1 - w.y0;
      const border = w.x0 < 0.01 || w.y0 < 0.01 || w.x1 > cols - 0.01 || w.y1 > rows - 0.01;
      const isMark = this.marked != null && w.id === this.marked;
      const mat = isMark ? this.markMat : border ? outer : inner;
      const wm = mesh(G.rbox(Math.max(bw, 0.14), WALL_H, Math.max(bd, 0.14), 0.06), mat, { x: this.wx((w.x0 + w.x1) / 2), y: WALL_H / 2 + 0.03, z: this.wz((w.y0 + w.y1) / 2), cast: true, recv: true });
      board.add(wm);
      if (isMark) this.markWall = { w, mesh: wm };
    }
    if (this.markWall) {
      // a floating coin over the marked wall, only on the recipient's screen
      const coinTex = signTexture('$', '#FFC23D', '#7A4A00', 128, 128, 96);
      const coin = new THREE.Group();
      const disc = mesh(G.cyl(0.26, 0.26, 0.07, 32), M('#FFC23D', { rough: 0.25, metal: 0.3 }), { rx: Math.PI / 2 });
      coin.add(disc);
      for (const s of [1, -1]) {
        const f = new THREE.Mesh(G.circle(0.22, 32), new THREE.MeshBasicMaterial({ map: coinTex, toneMapped: false }));
        f.position.z = 0.037 * s;
        if (s < 0) f.rotation.y = Math.PI;
        coin.add(f);
      }
      const w = this.markWall.w;
      coin.position.set(this.wx((w.x0 + w.x1) / 2), 1.05, this.wz((w.y0 + w.y1) / 2));
      board.add(coin);
      this.coin = coin;
    }

    // holes
    const holeMat = new THREE.MeshBasicMaterial({ map: holeTexture(), transparent: true, depthWrite: false });
    for (const p of this.maze.pits) {
      const hole = mesh(G.circle(MAZE.pitR * 1.35, 40), holeMat, { x: this.wx(p.x), y: 0.036, z: this.wz(p.y), rx: -Math.PI / 2 });
      board.add(hole);
      board.add(mesh(G.torus(MAZE.pitR * 1.12, 0.035, Math.PI * 2, 40), M('#12093A', { rough: 0.5 }), { x: this.wx(p.x), y: 0.04, z: this.wz(p.y), rx: Math.PI / 2 }));
    }

    // start pad
    const s = this.maze.start;
    board.add(mesh(G.circle(0.36, 40), basic('#FF6B57', { opacity: 0.35 }), { x: this.wx(s.x + 0.5), y: 0.037, z: this.wz(s.y + 0.5), rx: -Math.PI / 2 }));
    board.add(mesh(G.torus(0.36, 0.03, Math.PI * 2, 40), M('#FF6B57'), { x: this.wx(s.x + 0.5), y: 0.04, z: this.wz(s.y + 0.5), rx: Math.PI / 2 }));

    // checkpoints: flag + pad
    this.cps = this.maze.checkpoints.map((c, i) => {
      const g = new THREE.Group();
      g.position.set(this.wx(c.x + 0.5), 0.03, this.wz(c.y + 0.5));
      const pad = mesh(G.torus(0.34, 0.04, Math.PI * 2, 40), M('#FFF4E0', { rough: 0.35 }), { y: 0.012, rx: Math.PI / 2 });
      const glow = mesh(G.circle(0.33, 40), basic('#C5F23A', { opacity: 0.0 }), { y: 0.008, rx: -Math.PI / 2 });
      glow.material = glow.material.clone();
      const pole = mesh(G.cyl(0.025, 0.025, 0.95, 10), M('#1B1147'), { x: 0.3, y: 0.48, z: -0.3 });
      const flagOff = signTexture(String(i + 1), '#FFF4E0', '#1B1147', 128, 96, 76);
      const flagOn = signTexture('✓', '#C5F23A', '#1B1147', 128, 96, 76);
      const flagMat = new THREE.MeshBasicMaterial({ map: flagOff, side: THREE.DoubleSide, toneMapped: false });
      const flag = new THREE.Mesh(G.plane(0.42, 0.32), flagMat);
      flag.position.set(0.3 + 0.21, 0.78, -0.3);
      g.add(pad, glow, pole, flag);
      board.add(g);
      return { g, pad, glow, flag, flagMat, flagOff, flagOn, done: false, pop: 0 };
    });

    // exit: gold pad and arch; locked until both checkpoints are reached
    const ex = this.maze.exit;
    const exit = new THREE.Group();
    exit.position.set(this.wx(ex.x + 0.5), 0.03, this.wz(ex.y + 0.5));
    this.exitGlow = mesh(G.circle(0.38, 40), basic('#FFC23D', { opacity: 0.25 }), { y: 0.008, rx: -Math.PI / 2 });
    this.exitGlow.material = this.exitGlow.material.clone();
    exit.add(this.exitGlow);
    exit.add(mesh(G.torus(0.38, 0.05, Math.PI * 2, 40), M('#FFC23D', { rough: 0.3, metal: 0.2 }), { y: 0.015, rx: Math.PI / 2 }));
    const star = new THREE.Group();
    const starShape = new THREE.Shape();
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 + Math.PI / 2;
      const r = i % 2 ? 0.08 : 0.19;
      if (i === 0) starShape.moveTo(Math.cos(a) * r, Math.sin(a) * r);
      else starShape.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    const starMesh = new THREE.Mesh(new THREE.ExtrudeGeometry(starShape, { depth: 0.06, bevelEnabled: true, bevelSize: 0.02, bevelThickness: 0.02, bevelSegments: 2 }), M('#FFC23D', { rough: 0.25, metal: 0.25, emissive: '#FF9E1F', ei: 0.35 }));
    starMesh.position.z = -0.03;
    starMesh.castShadow = true;
    star.add(starMesh);
    star.position.y = 0.7;
    exit.add(star);
    this.exitStar = star;
    const lock = new THREE.Mesh(G.plane(0.74, 0.37), new THREE.MeshBasicMaterial({ map: signTexture('EXIT', '#1B1147', '#FFC23D', 256, 128, 78), transparent: true, toneMapped: false }));
    lock.position.set(0, 0.5, -0.32);
    lock.rotation.x = -0.75; // lean back toward the overhead camera
    exit.add(lock);
    this.exitSign = lock;
    board.add(exit);

    // gates: candy bars that sink into a slot when open
    const gateTex = stripeTex('#FF6B57', '#FFF4E0');
    this.gates = this.maze.gates.map((gt) => {
      const g = new THREE.Group();
      g.position.set(this.wx(gt.x), 0, this.wz(gt.y));
      if (gt.vertical) g.rotation.y = Math.PI / 2;
      g.add(mesh(G.box(0.96, 0.02, 0.1), basic('#0B0526'), { y: 0.035 }));
      const tex = gateTex.clone();
      tex.repeat.set(2, 1);
      tex.needsUpdate = true;
      const bar = mesh(G.rbox(0.84, 0.3, 0.12, 0.05), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.35 }), { y: 0.18, cast: true });
      g.add(bar);
      const lamps = [-0.47, 0.47].map((x) => {
        const l = mesh(G.sphere(12), M('#FF6B57', { emissive: '#FF6B57', ei: 1.2 }), { x, y: 0.44, sx: 0.065 });
        g.add(mesh(G.cyl(0.035, 0.045, 0.42, 10), M('#1B1147'), { x, y: 0.23 }));
        g.add(l);
        return l;
      });
      board.add(g);
      return { g, bar, lamps, open: 0, target: 0, wasOpen: null };
    });
    this.lampOn = M('#C5F23A', { emissive: '#C5F23A', ei: 1.4 });
    this.lampOff = M('#FF6B57', { emissive: '#FF6B57', ei: 1.2 });

    // the marble
    const ball = new THREE.Group();
    const r = MAZE.ballR;
    const ballMesh = new THREE.Mesh(G.sphere(40), new THREE.MeshPhysicalMaterial({ map: marbleTexture(), roughness: 0.18, clearcoat: 1, clearcoatRoughness: 0.06 }));
    ballMesh.scale.setScalar(r);
    ballMesh.castShadow = true;
    ball.add(ballMesh);
    const bshadow = blobShadow(0.7);
    bshadow.position.y = -r + 0.036;
    ball.add(bshadow);
    board.add(ball);
    this.ball = ball;
    this.ballMesh = ballMesh;
    this.ballShadow = bshadow;
    const st = this.maze.start;
    this.disp = { x: st.x + 0.5, y: st.y + 0.5 };
    this.placeBall();

    // partner push arrows around the marble (coral ↔, sky ↕)
    const ag = arrowGeo();
    this.arrows = {
      h: new THREE.Mesh(ag, basic(AXIS_COL.h, { opacity: 0.92 })),
      v: new THREE.Mesh(ag, basic(AXIS_COL.v, { opacity: 0.92 })),
    };
    for (const a of Object.values(this.arrows)) {
      a.rotation.x = -Math.PI / 2;
      a.renderOrder = 2;
      board.add(a);
    }

    // ghosts: the other teams' marbles in the same maze
    this.ghosts = new Map();
    const ghostMat = new THREE.MeshStandardMaterial({ color: '#FFF4E0', roughness: 0.3, transparent: true, opacity: 0.3, depthWrite: false });
    for (let i = 0; i < this.teams.length; i++) {
      if (i === this.myTeamIdx) continue;
      const gm = mesh(G.sphere(20), ghostMat, { sx: r * 0.92 });
      gm.visible = false;
      board.add(gm);
      this.ghosts.set(i, { mesh: gm, x: 0, y: 0, init: false });
    }

    // the team at the far rail, each behind their own console
    this.crew = new Map();
    const slots = this.consoleSlots();
    for (const slot of slots) {
      const p = this.app.player(slot.id);
      const g = new THREE.Group();
      g.position.set(slot.x, 0.5, -(rows / 2 + 1.25));
      sc.add(g);
      const con = new THREE.Group();
      con.position.z = 0.55;
      g.add(con);
      con.add(mesh(G.rbox(0.95, 0.62, 0.52, 0.14), M(AXIS_COL[slot.role], { rough: 0.4 }), { y: 0.31, cast: true }));
      con.add(mesh(G.rbox(0.99, 0.08, 0.56, 0.04), M('#1B1147'), { y: 0.64 }));
      const face = new THREE.Mesh(G.plane(0.7, 0.34), new THREE.MeshBasicMaterial({ map: signTexture(slot.role === 'h' ? '← →' : slot.role === 'v' ? '↑ ↓' : 'GATES', '#1B1147', '#FFF4E0', 256, 128, slot.role === 'g' ? 64 : 80), toneMapped: false }));
      face.position.set(0, 0.32, 0.262);
      con.add(face);
      const stick = new THREE.Group();
      stick.position.set(0, 0.68, 0);
      stick.add(mesh(G.hemi(), M('#1B1147'), { sx: 0.13, sy: 0.08, sz: 0.13 }));
      stick.add(mesh(G.cyl(0.035, 0.04, 0.36, 10), M('#FFF4E0', { rough: 0.3 }), { y: 0.18 }));
      stick.add(mesh(G.sphere(16), M(slot.role === 'g' ? '#FF6B57' : '#FFF4E0', { rough: 0.25 }), { y: 0.38, sx: 0.085, cast: true }));
      con.add(stick);
      let ch = null;
      if (p) {
        ch = new Character(p.design || 'coral');
        ch.root.position.set(0, 0, -0.1);
        g.add(ch.root);
        ch.setState('steer');
        this.sc.labels.set(slot.id, ch.head, slot.role === 'g' ? p.name : `${p.name} ${slot.role === 'h' ? '↔' : '↕'}`, { you: slot.id === this.me, star: p.isStar && slot.id !== this.me });
      }
      this.crew.set(slot.id, { g, ch, stick, role: slot.role, lean: 0 });
    }
  }

  consoleSlots() {
    const r = this.roles;
    if (!r) return [];
    if (r.h === r.v) return [{ id: r.h, role: 'h', x: 0 }];
    const out = [
      { id: r.h, role: 'h', x: -1.7 },
      { id: r.v, role: 'v', x: 1.7 },
    ];
    if (r.g) out.push({ id: r.g, role: 'g', x: 0 });
    return out;
  }

  placeBall() {
    const r = MAZE.ballR;
    this.ball.position.set(this.wx(this.disp.x), r + 0.035, this.wz(this.disp.y));
  }

  // ───── camera: fit the board into whatever space the HUD leaves ─────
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
    if (!this.maze) return;
    const cam = this.sc.camera;
    const W = window.innerWidth;
    const H = window.innerHeight;
    const fr = this.freeRect();
    const pad = 10;
    const box = { l: fr.l + pad, t: fr.t + pad + 34 /* name tags above the crew */, r: fr.r - pad, b: fr.b - pad };
    if (box.r - box.l < 80 || box.b - box.t < 80) return;
    const { cols, rows } = this.maze;
    const pts = [];
    const hx = cols / 2 + 0.45;
    const hz = rows / 2 + 0.45;
    for (const x of [-hx, hx]) for (const z of [-hz, hz]) pts.push(new THREE.Vector3(x, BOARD_Y, z));
    // the crew's heads behind the far rail
    const farZ = -(rows / 2 + 1.25);
    for (const x of [-2.3, 2.3]) pts.push(new THREE.Vector3(x, 2.25, farZ));
    const portrait = W / H < 0.9;
    const elev = THREE.MathUtils.degToRad(portrait ? 63 : 56);
    const dir = new THREE.Vector3(0, Math.sin(elev), Math.cos(elev));
    const target = new THREE.Vector3(0, BOARD_Y, -0.35);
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
    const fits = (q) => q.l >= box.l && q.r <= box.r && q.t >= box.t && q.b <= box.b;
    let D = 20;
    for (let pass = 0; pass < 3; pass++) {
      let lo = 4;
      let hi = 80;
      for (let i = 0; i < 22; i++) {
        const mid = (lo + hi) / 2;
        // fits() checks bounds; size alone decides lo/hi so the offset pass can recentre
        const q = project(mid);
        const tooBig = q.r - q.l > box.r - box.l || q.b - q.t > box.b - box.t;
        if (tooBig) lo = mid;
        else hi = mid;
      }
      D = hi;
      const q = project(D);
      // recentre the projected board in the free box
      off = { x: off.x + ((box.l + box.r) / 2 - (q.l + q.r) / 2), y: off.y + ((box.t + box.b) / 2 - (q.t + q.b) / 2) };
      if (pass === 2 && !fits(project(D))) D *= 1.03;
    }
    project(D);
    this.camBase = cam.position.clone();
    this.camTarget = target.clone();
    this.sc.labels.setClip({ top: fr.t + 2, right: W - fr.r, bottom: H - fr.b });
    this.sc.sun.position.set(-4.5, 15, 7.5);
    this.sc.sun.target.position.set(0, 0, 0);
  }

  // ───── network ─────
  onSnap(s) {
    if (s.g !== 'maze') return;
    this.snap = s;
    const t = s.team;
    if (!t) return;
    const prevFalling = this.srv?.falling;
    const [x, y, vx, vy] = t.b;
    this.srv = { x, y, vx, vy, at: performance.now(), falling: t.falling };
    if (prevFalling && !t.falling) {
      // respawned at the checkpoint: pop back in
      this.disp = { x, y };
      this.pop = 0;
      this.fall = 0;
    }
    // gates
    t.gates.forEach((open, i) => {
      const g = this.gates?.[i];
      if (g) g.target = open ? 1 : 0;
    });
    // checkpoints
    this.cps?.forEach((c, i) => {
      const done = i < t.cp;
      if (done !== c.done) {
        c.done = done;
        c.flagMat.map = done ? c.flagOn : c.flagOff;
        c.flagMat.needsUpdate = true;
        c.pad.material = done ? M('#C5F23A', { rough: 0.35 }) : M('#FFF4E0', { rough: 0.35 });
        c.pop = done ? 1 : 0;
      }
    });
    // ghosts
    for (const [ti, gx, gy, fall] of s.gh || []) {
      const gh = this.ghosts?.get(ti);
      if (!gh) continue;
      gh.tx = gx;
      gh.ty = gy;
      gh.fall = fall;
      if (!gh.init) {
        gh.x = gx;
        gh.y = gy;
        gh.init = true;
      }
    }
    if (this.ctlKey() !== this.ctlMode) this.renderControls();
    this.updateHud();
  }

  onEvent(m) {
    // the room reacts to every team, not just yours (speaker device only)
    if (m.e === 'mz_pit') crowd.laugh({ gap: 3, gain: 0.6 });
    else if (m.e === 'mz_exit') crowd.applause(false);
    if (m.team && this.snap?.team && m.team !== this.snap.team.key) return;
    const crew = [...(this.crew?.values() || [])];
    switch (m.e) {
      case 'mz_bump': {
        const big = m.s > 2;
        if (big) sfx.thud();
        else sfx.bonk?.();
        this.squash = Math.min(1, m.s / 3.6);
        if (big) {
          this.shake = this.app.reduced ? 0 : 0.18;
          haptic(18);
          for (const c of crew) c.ch?.express('surprised', 0.7);
        }
        break;
      }
      case 'mz_pit':
        sfx.slideDown();
        haptic([30, 40, 30]);
        this.fall = 0.0001;
        this.toast(PLOPS[Math.floor(Math.random() * PLOPS.length)], 'Back to the last checkpoint', 'bad');
        for (const c of crew) {
          c.ch?.setState('surprised');
          setTimeout(() => c.ch?.setState('steer'), 900);
        }
        break;
      case 'mz_cp':
        sfx.ding();
        haptic([12, 30, 12]);
        this.toast(`CHECKPOINT ${m.cp}`, m.cp >= this.maze.checkpoints.length ? 'Now find the exit' : 'Keep rolling', 'good');
        for (const c of crew) {
          c.ch?.setState('cheer');
          setTimeout(() => c.ch?.setState('steer'), 1100);
        }
        break;
      case 'mz_exit':
        sfx.fanfare();
        sfx.crowd?.(true);
        haptic([30, 50, 30]);
        this.toast('ESCAPED!', `${(m.at / 1000).toFixed(1)} seconds`, 'win');
        for (const c of crew) c.ch?.setState('victory');
        break;
      case 'mz_gate':
        sfx.latch?.();
        break;
      case 'mz_takeover':
        if (m.id === this.me && (m.axis === 'h' ? this.roles.h : this.roles.v) !== this.me) this.toast('YOU TOOK OVER', m.axis === 'h' ? 'You steer ← → too' : 'You steer ↑ ↓ too', 'info');
        this.renderControls();
        break;
      default:
    }
  }

  // ───── input ─────
  myAxes() {
    const t = this.snap?.team;
    const ctrlH = t ? t.ctrlH : [this.roles?.h];
    const ctrlV = t ? t.ctrlV : [this.roles?.v];
    return { h: ctrlH.includes(this.me), v: ctrlV.includes(this.me), g: this.roles?.g === this.me };
  }

  /** Role key for the 3-2-1 job card (shared/teach.js). */
  jobRole() {
    if (!this.roles) return 'all';
    const k = this.ctlKey();
    return k === 'x' ? 'x' : k === 'y' ? 'y' : k === 'g' ? 'gates' : 'all';
  }
  /** Who the job card's {partner} is: the other steering axis, or both steerers for the gate keeper. */
  jobVars() {
    const r = this.roles;
    if (!r) return {};
    const n = (id) => (id ? this.app.name(id) : 'your partner');
    const k = this.ctlKey();
    return k === 'x' ? { partner: n(r.v) } : k === 'y' ? { partner: n(r.h) } : k === 'g' ? { partner: `${n(r.h)} & ${n(r.v)}` } : {};
  }
  ctlKey() {
    const a = this.myAxes();
    return a.h && a.v ? 'xy' : a.h ? 'x' : a.v ? 'y' : a.g ? 'g' : 'none';
  }

  inputLive() {
    const ph = this.app.s?.phase?.name;
    return ph === 'play' || ph === 'countdown';
  }

  setAxis(axis, a) {
    a = Math.round(Math.max(-1, Math.min(1, a)) * 20) / 20;
    if (a && this.app.s?.phase?.name === 'play') this.coach?.done();
    this.local[axis] = a;
    const k = axis === 'h' ? 'mx' : 'my';
    const st = this.sent[k];
    if (st.a === a) return;
    const now = performance.now();
    const flush = () => {
      st.timer = 0;
      if (st.a === this.local[axis]) return;
      st.a = this.local[axis];
      st.at = performance.now();
      send({ t: 'in', k, a: st.a });
    };
    if (now - st.at >= 45) flush();
    else if (!st.timer) st.timer = setTimeout(flush, 45 - (now - st.at));
  }

  gate() {
    if (!this.myAxes().g || this.app.s?.phase?.name !== 'play') return;
    send({ t: 'in', k: 'gate' });
    this.coach?.done();
    sfx.click?.();
    haptic(10);
  }

  brake(on) {
    if (!this.myAxes().g || this.brakeOn === on) return;
    this.brakeOn = on;
    send({ t: 'in', k: 'brake', on });
    this.hud?.brakeBtn?.classList.toggle('down', on);
  }

  releaseAll() {
    this.keys.clear();
    if (this.local.h) this.setAxis('h', 0);
    if (this.local.v) this.setAxis('v', 0);
    this.brake(false);
    this.strip?.release();
  }

  keyAxes() {
    const k = this.keys;
    const x = (k.has('right') ? 1 : 0) - (k.has('left') ? 1 : 0);
    const y = (k.has('up') ? 1 : 0) - (k.has('down') ? 1 : 0);
    const a = this.myAxes();
    if (a.h) this.setAxis('h', x);
    if (a.v) this.setAxis('v', y);
  }

  onKey(e) {
    if (['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)) return;
    if (!this.inputLive()) return;
    const map = { a: 'left', A: 'left', ArrowLeft: 'left', d: 'right', D: 'right', ArrowRight: 'right', w: 'up', W: 'up', ArrowUp: 'up', s: 'down', S: 'down', ArrowDown: 'down' };
    const dir = map[e.key];
    const ax = this.myAxes();
    if (dir) {
      const horiz = dir === 'left' || dir === 'right';
      if ((horiz && !ax.h) || (!horiz && !ax.v)) return; // not my axis: leave the key alone
      e.preventDefault();
      this.keys.add(dir);
      this.keyAxes();
      return;
    }
    if (ax.g && (e.key === ' ' || e.key === 'g' || e.key === 'G')) {
      e.preventDefault();
      if (!e.repeat) this.gate();
    } else if (ax.g && (e.key === 'Shift' || e.key === 'b' || e.key === 'B')) {
      e.preventDefault();
      this.brake(true);
    }
  }

  onKeyUp(e) {
    const map = { a: 'left', A: 'left', ArrowLeft: 'left', d: 'right', D: 'right', ArrowRight: 'right', w: 'up', W: 'up', ArrowUp: 'up', s: 'down', S: 'down', ArrowDown: 'down' };
    const dir = map[e.key];
    if (dir && this.keys.has(dir)) {
      this.keys.delete(dir);
      this.keyAxes();
    }
    if (e.key === 'Shift' || e.key === 'b' || e.key === 'B') this.brake(false);
  }

  // ───── HUD ─────
  mountHud(root) {
    const pc = this.app.device === 'pc';
    const time = h('span', { class: 'chip mz-time display' });
    const cp = h('span', { class: 'chip mz-cp' });
    const place = h('span', { class: 'chip mz-place' });
    const deal = h('div', { class: 'mz-deal', 'data-topbar': '' });
    const toast = h('div', { class: 'mz-toast' }, h('p', { class: 'mt-big display' }), h('p', { class: 'mt-sub' }));
    const count = h('div', { class: 'mz-count display' });
    const role = h('div', { class: 'mz-role' });
    const partner = h('p', { class: 'mz-partner' });
    const ctl = h('div', { class: 'mz-ctl' });
    const keys = h('div', { class: 'mz-keys' });
    const panel = h('div', { class: 'mz-panel sheet', 'data-occlude': '' }, role, partner, ctl, keys);
    const board = h('ol', { class: 'mz-board', 'data-occlude': '' });
    const hud = h('div', { class: 'mz-hud' + (pc ? ' pc' : '') }, h('div', { class: 'mz-top', 'data-topbar': '' }, time, cp, place), deal, toast, count, panel, board);
    root.appendChild(hud);
    this.hud = { hud, time, cp, place, deal, toast, count, role, partner, ctl, keys, panel, board };
    // first seconds: a hand on YOUR control, in plain words (it differs per player)
    this.coach = new Coach(this.app, root, {
      target: () => {
        const k = this.ctlMode;
        if (this.coach) Object.assign(this.coach.o, k === 'g' ? { move: 'tap' } : { move: 'drag', dx: k === 'y' ? 0 : 60, dy: k === 'y' ? -50 : k === 'xy' ? -40 : 0 });
        return k === 'g' ? this.hud?.gateBtn : this.strip?.el;
      },
      text: () => {
        const k = this.ctlMode;
        const pc = this.app.device === 'pc';
        if (k === 'g') return pc ? 'SPACE OPENS THE GATES' : 'TAP TO OPEN THE GATES';
        if (k === 'x') return pc ? 'PRESS ← → TO ROLL IT' : 'SLIDE ← → TO ROLL IT';
        if (k === 'y') return pc ? 'PRESS ↑ ↓ TO ROLL IT' : 'SLIDE ↑ ↓ TO ROLL IT';
        return pc ? 'ARROW KEYS ROLL THE BALL' : 'SLIDE TO ROLL THE BALL';
      },
      when: () => Boolean(this.ctlMode) && this.ctlMode !== 'none',
    });
    this.ctlMode = null;
    this.renderControls();
    this.updateHud();
    requestAnimationFrame(() => this.fitCamera());
    setTimeout(() => this.fitCamera(), 350);
    setTimeout(() => this.fitCamera(), 700);
    panel.addEventListener('animationend', () => this.fitCamera());
  }

  unmountHud() {
    this.strip?.release();
    this.strip = null;
    this.hud = null;
  }

  onDevice() {
    this.renderControls(true);
  }

  renderControls(force = false) {
    const e = this.hud;
    if (!e || !this.roles) return;
    const key = this.ctlKey();
    if (key === this.ctlMode && !force) return;
    this.ctlMode = key;
    this.strip?.release();
    this.strip = null;
    const pc = this.app.device === 'pc';
    const names = (id) => (id === this.me ? 'You' : this.app.name(id));
    const r = this.roles;
    // role line
    const roleTxt = { x: 'LEFT ↔ RIGHT', y: 'UP ↕ DOWN', xy: 'BOTH DIRECTIONS', g: 'GATES + BRAKE', none: 'WATCHING' }[key];
    const roleCls = { x: 'h', y: 'v', xy: 'hv', g: 'g', none: '' }[key];
    e.role.className = `mz-role ${roleCls}`;
    e.role.replaceChildren(h('span', { class: 'mr-you', text: 'YOU' }), h('span', { class: 'mr-axis display', text: roleTxt }));
    let partnerTxt = '';
    if (key === 'x') partnerTxt = `${names(r.v)} does up ↕ down`;
    else if (key === 'y') partnerTxt = `${names(r.h)} does left ↔ right`;
    else if (key === 'g') partnerTxt = `${names(r.h)} ↔ · ${names(r.v)} ↕ · you open the gates`;
    else if (key === 'xy') partnerTxt = this.team.length > 1 ? 'Your partner dropped. You have both.' : 'Solo run: you steer both ways';
    if (this.trio && key !== 'g' && r.g) partnerTxt += ` · ${names(r.g)} opens gates`;
    setText(e.partner, partnerTxt);
    // control surface
    e.ctl.replaceChildren();
    e.keys.replaceChildren();
    e.ctl.className = `mz-ctl mode-${key}`;
    if (key === 'g') {
      const gateBtn = h('button', { class: 'mz-gbtn gate', type: 'button' }, h('span', { class: 'gb-ring', html: '<svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="44" pathLength="100"/></svg>' }), h('span', { class: 'gb-t display', text: 'OPEN GATES' }), h('span', { class: 'gb-s', text: pc ? 'Space' : 'tap' }));
      const brakeBtn = h('button', { class: 'mz-gbtn brake', type: 'button' }, h('span', { class: 'gb-t display', text: 'BRAKE' }), h('span', { class: 'gb-s', text: pc ? 'hold Shift' : 'hold' }));
      gateBtn.addEventListener('pointerdown', (ev) => {
        ev.preventDefault();
        this.gate();
      });
      brakeBtn.addEventListener('pointerdown', (ev) => {
        ev.preventDefault();
        try {
          brakeBtn.setPointerCapture(ev.pointerId);
        } catch {}
        this.brake(true);
      });
      for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) brakeBtn.addEventListener(t, () => this.brake(false));
      e.ctl.append(gateBtn, brakeBtn);
      e.gateBtn = gateBtn;
      e.brakeBtn = brakeBtn;
    } else if (key !== 'none') {
      this.strip = new Strip(key, (axis, a) => this.setAxis(axis, a));
      e.ctl.append(this.strip.el);
    }
    if (pc) {
      const caps = [];
      if (key === 'x' || key === 'xy') caps.push(['A D', '← →', 'roll left / right']);
      if (key === 'y' || key === 'xy') caps.push(['W S', '↑ ↓', 'roll up / down']);
      if (key === 'g') caps.push(['Space', '', 'open the gates'], ['Shift', '', 'hold to brake']);
      e.keys.append(...caps.map(([a, b, t]) => h('div', { class: 'mk-row' }, h('span', { class: 'keycap', text: a }), b ? h('span', { class: 'keycap', text: b }) : null, h('span', { class: 'mk-t', text: t }))));
    }
    requestAnimationFrame(() => this.fitCamera());
  }

  toast(big, sub, kind) {
    const t = this.hud?.toast;
    if (!t) return;
    setText(t.querySelector('.mt-big'), big);
    setText(t.querySelector('.mt-sub'), sub || '');
    t.className = `mz-toast on ${kind || ''}`;
    clearTimeout(this.toastT);
    this.toastT = setTimeout(() => {
      if (this.hud?.toast === t) t.className = `mz-toast ${kind || ''}`;
    }, kind === 'win' ? 3200 : 1500);
  }

  updateHud() {
    const e = this.hud;
    if (!e) return;
    const s = this.app.s;
    if (s.myDeal) {
      setText(e.deal, this.marked != null ? `Secret deal: roll the ball into the GOLD wall (the $ coin) · +${s.myDeal.reward}` : `Secret deal: ${s.myDeal.text}`);
      e.deal.style.display = '';
    } else e.deal.style.display = 'none';
    e.hud.classList.toggle('has-deal', Boolean(s.myDeal));
    const t = this.snap?.team;
    const nCp = this.maze?.checkpoints.length || 2;
    if (t?.fin != null) setText(e.cp, `ESCAPED · ${(t.fin / 1000).toFixed(1)}s`);
    else if (t && t.cp >= nCp) setText(e.cp, 'FIND THE EXIT ★');
    else setText(e.cp, `CHECKPOINT ${t ? t.cp : 0}/${nCp}`);
    e.cp.classList.toggle('lime', Boolean(t && t.cp >= nCp));
    // standings
    const board = this.snap?.board;
    if (board && this.teams.length) {
      const rows = board.map(([key, pct, fin, cp], i) => ({ key, pct, fin, cp, ids: this.teams[i] || [] }));
      rows.sort((a, b) => (a.fin != null && b.fin != null ? a.fin - b.fin : a.fin != null ? -1 : b.fin != null ? 1 : b.pct - a.pct));
      const myRank = rows.findIndex((r) => r.ids.includes(this.me)) + 1;
      // everyone still level (the start): no rank yet
      const level = rows.every((r) => r.pct === rows[0].pct);
      setText(e.place, rows.length > 1 ? (level ? '' : `${ordinal(myRank)} of ${rows.length}`) : 'Solo');
      e.board.replaceChildren(
        h('li', { class: 'mb-head' }, 'Teams'),
        ...rows.map((r) => h('li', { class: r.ids.includes(this.me) ? 'me' : '' }, h('span', { class: 'mb-n', text: r.ids.map((id) => this.app.name(id)).join(' & ') }), h('span', { class: 'mb-p', text: r.fin != null ? `${(r.fin / 1000).toFixed(1)}s` : `${r.pct}%` }))),
      );
    }
  }

  // ───── frame ─────
  gtMs() {
    const start = this.app.s?.phase?.gameStart || this.startAt;
    if (!start) return -1;
    return serverNow() - start;
  }

  frame(dt) {
    if (!this.maze) return;
    const s = this.app.s;
    const phase = s?.phase?.name;
    const now = performance.now();
    const t = this.snap?.team;
    // marble: smooth toward the authoritative position, extrapolating a touch
    if (this.srv) {
      const age = Math.min(0.08, (now - this.srv.at) / 1000);
      const tx = this.srv.falling ? this.srv.x : this.srv.x + this.srv.vx * age;
      const ty = this.srv.falling ? this.srv.y : this.srv.y + this.srv.vy * age;
      const dx = tx - this.disp.x;
      const dy = ty - this.disp.y;
      if (Math.hypot(dx, dy) > 1.5) {
        this.disp.x = tx;
        this.disp.y = ty;
      } else {
        const k = Math.min(1, dt * 16);
        this.disp.x += dx * k;
        this.disp.y += dy * k;
      }
      this.vel.x += (this.srv.vx - this.vel.x) * Math.min(1, dt * 10);
      this.vel.y += (this.srv.vy - this.vel.y) * Math.min(1, dt * 10);
    }
    this.placeBall();
    // rolling: rotate about the axis perpendicular to travel
    const sp = Math.hypot(this.vel.x, this.vel.y);
    if (sp > 0.01 && !this.fall) {
      const axis = new THREE.Vector3(-this.vel.y, 0, -this.vel.x).normalize(); // world z = -maze y
      const q = new THREE.Quaternion().setFromAxisAngle(axis, (sp * dt) / MAZE.ballR);
      this.ballMesh.quaternion.premultiply(q);
    }
    // squash on bumps, sink into holes, pop back on respawn
    let sx = 1;
    let sy = 1;
    if (this.squash) {
      this.squash = Math.max(0, this.squash - dt * 5);
      sy = 1 - this.squash * 0.22;
      sx = 1 + this.squash * 0.12;
    }
    if (this.fall) {
      this.fall = Math.min(1, this.fall + dt * 2.6);
      const k = this.fall;
      this.ball.position.y -= k * 0.5;
      sx *= 1 - k * 0.6;
      sy *= 1 - k * 0.6;
    }
    if (this.pop < 1) {
      this.pop = Math.min(1, this.pop + dt * 3.2);
      const k = this.pop;
      const sp2 = k < 1 ? 1 + Math.sin(k * Math.PI) * 0.25 : 1;
      sx *= k * sp2;
      sy *= k * sp2;
      this.ball.position.y += (1 - k) * 0.8;
    }
    this.ballMesh.scale.set(MAZE.ballR * sx, MAZE.ballR * sy, MAZE.ballR * sx);
    this.ballShadow.visible = !this.fall;

    // push arrows show what each stick is doing right now
    const ax = this.myAxes();
    const inH = ax.h ? this.local.h : t?.in?.[0] || 0;
    const inV = ax.v ? this.local.v : t?.in?.[1] || 0;
    const live = phase === 'play' && t?.fin == null && !this.fall;
    const bx = this.ball.position.x;
    const bz = this.ball.position.z;
    const ah = this.arrows.h;
    ah.visible = live && Math.abs(inH) > 0.05;
    if (ah.visible) {
      const sgn = Math.sign(inH);
      ah.position.set(bx + sgn * (MAZE.ballR + 0.04), 0.05, bz);
      ah.rotation.set(-Math.PI / 2, 0, sgn > 0 ? 0 : Math.PI);
      ah.scale.setScalar(0.55 + Math.abs(inH) * 0.55);
    }
    const av = this.arrows.v;
    av.visible = live && Math.abs(inV) > 0.05;
    if (av.visible) {
      const sgn = Math.sign(inV);
      av.position.set(bx, 0.055, bz - sgn * (MAZE.ballR + 0.04));
      av.rotation.set(-Math.PI / 2, 0, sgn > 0 ? Math.PI / 2 : -Math.PI / 2);
      av.scale.setScalar(0.55 + Math.abs(inV) * 0.55);
    }
    // board tips toward the pushes (cosmetic; the server owns the physics)
    const tilt = this.app.reduced ? 0.02 : 0.055;
    this.tilt.z += (-inH * tilt - this.tilt.z) * Math.min(1, dt * 6);
    this.tilt.x += (-inV * tilt - this.tilt.x) * Math.min(1, dt * 6);
    this.board.rotation.set(this.tilt.x, 0, this.tilt.z);

    // gates slide
    const sec = now / 1000;
    for (const g of this.gates) {
      g.open += (g.target - g.open) * Math.min(1, dt * 9);
      g.bar.position.y = 0.18 - g.open * 0.36;
      g.bar.scale.y = 1 - g.open * 0.3;
      const isOpen = g.target === 1;
      if (isOpen !== g.wasOpen) {
        g.wasOpen = isOpen;
        for (const l of g.lamps) l.material = isOpen ? this.lampOn : this.lampOff;
      }
    }
    // checkpoints pop when reached
    for (const c of this.cps) {
      if (c.pop > 0) {
        c.pop = Math.max(0, c.pop - dt * 2);
        const k = 1 + Math.sin((1 - c.pop) * Math.PI) * 0.35 * c.pop;
        c.flag.scale.setScalar(k);
        c.glow.material.opacity = 0.45 * c.pop + (c.done ? 0.18 : 0);
      } else c.glow.material.opacity = c.done ? 0.18 : 0;
    }
    // exit unlocks after the checkpoints
    const unlocked = t && t.cp >= this.maze.checkpoints.length;
    this.exitStar.rotation.y += dt * (unlocked ? 2.4 : 0.6);
    this.exitStar.position.y = 0.7 + (unlocked ? Math.sin(sec * 3) * 0.06 : 0);
    this.exitGlow.material.opacity = unlocked ? 0.35 + Math.sin(sec * 5) * 0.15 : 0.12;
    this.exitStar.scale.setScalar(unlocked ? 1 : 0.7);
    // marked wall breathes; the coin spins
    if (this.markWall) {
      this.markMat.emissiveIntensity = 0.35 + (Math.sin(sec * 4) * 0.5 + 0.5) * 0.5;
      this.coin.rotation.y += dt * 2.2;
      this.coin.position.y = 1.05 + Math.sin(sec * 2.5) * 0.06;
    }
    // ghosts
    for (const gh of this.ghosts.values()) {
      if (!gh.init) continue;
      gh.x += (gh.tx - gh.x) * Math.min(1, dt * 10);
      gh.y += (gh.ty - gh.y) * Math.min(1, dt * 10);
      gh.mesh.visible = phase === 'play' && !gh.fall;
      gh.mesh.position.set(this.wx(gh.x), MAZE.ballR + 0.035, this.wz(gh.y));
    }
    // crew work their consoles
    for (const [id, c] of this.crew) {
      let a = 0;
      if (c.role === 'h') a = id === this.me && ax.h ? this.local.h : t?.in?.[0] || 0;
      else if (c.role === 'v') a = id === this.me && ax.v ? this.local.v : t?.in?.[1] || 0;
      else a = t?.brake ? 1 : 0;
      if (c.role === 'h') c.stick.rotation.set(0, 0, -a * 0.55);
      else if (c.role === 'v') c.stick.rotation.set(-a * 0.55, 0, 0);
      else c.stick.rotation.set(a * 0.45, 0, 0);
      if (c.ch) {
        if (c.ch.state === 'steer') c.ch.params.steer = c.role === 'h' ? a : 0;
        c.lean += ((c.role === 'v' ? a * 0.12 : 0) - c.lean) * Math.min(1, dt * 8);
        c.ch.body.rotation.x = c.lean;
        c.ch.update(dt);
      }
    }
    // bulbs chase
    if (this.bulbs && !this.app.reduced) this.bulbs.rotation.y += dt * 0.12;
    // camera (fixed framing; tiny shake on big bumps)
    if (this.camBase) {
      const cam = this.sc.camera;
      cam.position.copy(this.camBase);
      if (this.shake > 0) {
        this.shake = Math.max(0, this.shake - dt);
        cam.position.x += (Math.random() - 0.5) * this.shake * 0.4;
        cam.position.y += (Math.random() - 0.5) * this.shake * 0.3;
      }
      cam.lookAt(this.camTarget);
    }
    this.sc.labels.update(this.sc.camera);
    this.frameHud(t);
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
    // gate button ring: time the gates stay open
    if (e.gateBtn && t) {
      const sec = Math.max(0, gt / 1000);
      const remain = t.gateUntil != null ? Math.max(0, t.gateUntil - sec) : 0;
      e.gateBtn.querySelector('circle').style.strokeDashoffset = String(100 - (remain / MAZE.gateHold) * 100);
      e.gateBtn.classList.toggle('open', remain > 0);
      setText(e.gateBtn.querySelector('.gb-t'), remain > 0.5 ? 'GATES OPEN' : 'OPEN GATES');
    }
    this.strip?.frame();
  }

  // ───── test-harness bot: follows the maze like a decent human pair ─────
  bot(now, skill = 0.8) {
    const t = this.snap?.team;
    if (!t || !this.srv || t.fin != null) return;
    const ax = this.myAxes();
    const m = this.maze;
    const b = this.srv;
    if (!this.botDist) this.botDist = this.distTo(m.exit);
    const target = t.cp < m.checkpoints.length ? m.checkpoints[t.cp] : m.exit;
    const key = `${target.x},${target.y}`;
    if (this.botKey !== key) {
      this.botKey = key;
      this.botField = this.distTo(target);
    }
    const dist = this.botField;
    const cx = Math.min(m.cols - 1, Math.max(0, Math.floor(b.x)));
    const cy = Math.min(m.rows - 1, Math.max(0, Math.floor(b.y)));
    const c = m.cells[cy][cx];
    const opts = [];
    if (!c.n) opts.push([cx, cy + 1]);
    if (!c.e) opts.push([cx + 1, cy]);
    if (!c.s) opts.push([cx, cy - 1]);
    if (!c.w) opts.push([cx - 1, cy]);
    let next = opts.sort((p, q) => dist[p[1]][p[0]] - dist[q[1]][q[0]])[0] || [cx, cy];
    if (cx === target.x && cy === target.y) next = [cx, cy];
    const tx = next[0] + 0.5;
    const ty = next[1] + 0.5;
    const exX = Math.abs(tx - b.x) > 0.05 ? tx - b.x : cx + 0.5 - b.x;
    const exY = Math.abs(ty - b.y) > 0.05 ? ty - b.y : cy + 0.5 - b.y;
    // a human-ish delay: only re-aim every so often, with some wobble
    if (now - (this.botAt || 0) < 140 + (1 - skill) * 220) return;
    this.botAt = now;
    const wob = () => (Math.random() - 0.5) * (1 - skill) * 1.2;
    if (ax.h) this.setAxis('h', exX * 2.0 - b.vx * 0.5 + wob());
    if (ax.v) this.setAxis('v', exY * 2.0 - b.vy * 0.5 + wob());
    if (ax.g) {
      const closed = t.gates.some((o) => !o);
      if (closed && Math.random() < 0.5) this.gate();
    }
  }

  distTo(goal) {
    const m = this.maze;
    const dist = Array.from({ length: m.rows }, () => Array(m.cols).fill(Infinity));
    dist[goal.y][goal.x] = 0;
    const q = [[goal.x, goal.y]];
    while (q.length) {
      const [x, y] = q.shift();
      const c = m.cells[y][x];
      const nb = [];
      if (!c.n) nb.push([x, y + 1]);
      if (!c.e) nb.push([x + 1, y]);
      if (!c.s) nb.push([x, y - 1]);
      if (!c.w) nb.push([x - 1, y]);
      for (const [nx, ny] of nb) if (dist[ny][nx] === Infinity) {
        dist[ny][nx] = dist[y][x] + 1;
        q.push([nx, ny]);
      }
    }
    return dist;
  }

  dispose() {
    window.removeEventListener('keydown', this.onKey);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    window.removeEventListener('resize', this.onResize);
    clearTimeout(this.toastT);
    for (const k of Object.values(this.sent)) clearTimeout(k.timer);
    this.strip?.release();
    this.sc.labels.clear();
    this.sc.labels.root.remove();
    this.scene.traverse((o) => {
      if (o.isInstancedMesh) o.dispose();
    });
  }
}

/**
 * One-axis (or two-axis) thumb strip. Touch anywhere on it: that point
 * becomes the centre, and dragging away pushes the ball. Let go and it springs
 * back to zero. Only the first finger on the strip drives it.
 */
class Strip {
  constructor(mode, onAxis) {
    this.mode = mode; // 'x' | 'y' | 'xy'
    this.onAxis = onAxis;
    this.pid = null;
    this.val = { x: 0, y: 0 };
    this.R = 58;
    const knob = h('span', { class: 'ms-knob' }, h('span', { class: 'ms-arrows', text: mode === 'x' ? '◀ ▶' : mode === 'y' ? '▲\n▼' : '✥' }));
    const track = h('span', { class: 'ms-track' }, h('span', { class: 'ms-end a' }), h('span', { class: 'ms-end b' }));
    this.el = h('div', { class: `mz-strip m-${mode}`, role: 'slider', 'aria-label': mode === 'x' ? 'Left and right' : mode === 'y' ? 'Up and down' : 'Steer' }, track, knob, h('span', { class: 'ms-hint', text: mode === 'x' ? 'drag ← →' : mode === 'y' ? 'drag ↑ ↓' : 'drag any way' }));
    this.knob = knob;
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
    this.ox = e.clientX;
    this.oy = e.clientY;
    this.el.classList.add('held');
    haptic(6);
  }

  move(e) {
    if (e.pointerId !== this.pid) return;
    const dx = (e.clientX - this.ox) / this.R;
    const dy = -(e.clientY - this.oy) / this.R;
    // Pull the centre along if the thumb drifts past the end, so reversing
    // direction never needs a long trip back.
    if (Math.abs(dx) > 1) this.ox = e.clientX - Math.sign(dx) * this.R;
    if (Math.abs(dy) > 1) this.oy = e.clientY + Math.sign(dy) * this.R;
    this.set(Math.max(-1, Math.min(1, dx)), Math.max(-1, Math.min(1, dy)));
  }

  up(e) {
    if (e.pointerId !== this.pid) return;
    this.release();
  }

  release() {
    if (this.pid == null && !this.val.x && !this.val.y) return;
    this.pid = null;
    this.el.classList.remove('held');
    this.set(0, 0);
  }

  set(x, y) {
    // a small dead zone so a resting thumb doesn't creep
    const dz = (v) => (Math.abs(v) < 0.08 ? 0 : v);
    x = dz(x);
    y = dz(y);
    if (this.mode === 'x') y = 0;
    if (this.mode === 'y') x = 0;
    this.val = { x, y };
    if (this.mode !== 'y') this.onAxis('h', x);
    if (this.mode !== 'x') this.onAxis('v', y);
    this.knob.style.setProperty('--kx', `${(x * this.R * 0.9).toFixed(1)}px`);
    this.knob.style.setProperty('--ky', `${(-y * this.R * 0.9).toFixed(1)}px`);
  }

  frame() {}
}

// ───── how-to practice: roll a marble to the star, one direction at a time ─────
export function mazePractice(app) {
  const pc = () => app.device === 'pc';
  const steps = [
    { axis: 'h', goal: { x: 0.85, y: 0.5 }, start: { x: 0.15, y: 0.5 }, label: () => (pc() ? 'Hold D (or →) to roll right' : 'Drag sideways to roll right') },
    { axis: 'v', goal: { x: 0.5, y: 0.15 }, start: { x: 0.5, y: 0.85 }, label: () => (pc() ? 'Hold W (or ↑) to roll up' : 'Drag up to roll up') },
  ];
  let k = 0;
  const ball = { x: steps[0].start.x, y: steps[0].start.y, vx: 0, vy: 0 };
  const inp = { h: 0, v: 0 };
  const prompt = h('p', { class: 'sp-prompt' });
  const marble = h('span', { class: 'mp-ball' });
  const goal = h('span', { class: 'mp-goal', text: '★' });
  const boardEl = h('div', { class: 'mp-board' }, goal, marble);
  const strip = new Strip('x', (axis, a) => {
    inp[axis] = a;
  });
  const chips = h('div', { class: 'p-chips' });
  const stripWrap = h('div', { class: 'mp-strip' }, strip.el);
  const el = h('div', { class: 'practice mz-practice' }, h('p', { class: 'eyebrow', text: 'Try it: one direction each' }), prompt, boardEl, stripWrap, chips);
  const keys = new Set();
  const onKey = (e) => {
    if (['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)) return;
    const map = { a: 'l', A: 'l', ArrowLeft: 'l', d: 'r', D: 'r', ArrowRight: 'r', w: 'u', W: 'u', ArrowUp: 'u', s: 'dn', S: 'dn', ArrowDown: 'dn' };
    const d = map[e.key];
    if (!d) return;
    e.preventDefault();
    if (e.type === 'keydown') keys.add(d);
    else keys.delete(d);
    inp.h = (keys.has('r') ? 1 : 0) - (keys.has('l') ? 1 : 0);
    inp.v = (keys.has('u') ? 1 : 0) - (keys.has('dn') ? 1 : 0);
  };
  window.addEventListener('keydown', onKey);
  window.addEventListener('keyup', onKey);
  function paint() {
    if (k >= steps.length) {
      prompt.innerHTML = '<b>That is the whole game.</b> In the maze you only get ONE of these. Your partner has the other.';
      stripWrap.style.visibility = 'hidden';
    } else {
      prompt.textContent = steps[k].label();
      const st = steps[k];
      goal.style.left = `${st.goal.x * 100}%`;
      goal.style.top = `${st.goal.y * 100}%`;
      const mode = st.axis === 'h' ? 'x' : 'y';
      if (strip.mode !== mode) {
        strip.mode = mode;
        strip.el.className = `mz-strip m-${mode}`;
        strip.el.querySelector('.ms-arrows').textContent = mode === 'x' ? '◀ ▶' : '▲\n▼';
        strip.el.querySelector('.ms-hint').textContent = mode === 'x' ? 'drag ← →' : 'drag ↑ ↓';
      }
    }
    chips.replaceChildren(h('span', { class: 'p-chip' + (k > 0 ? ' ok' : ''), text: k > 0 ? '✓ Left / right' : 'Left / right' }), h('span', { class: 'p-chip' + (k > 1 ? ' ok' : ''), text: k > 1 ? '✓ Up / down' : 'Up / down' }));
  }
  paint();
  const off = onFrame((dt) => {
    if (k < steps.length) {
      const st = steps[k];
      const a = st.axis === 'h' ? inp.h : inp.v;
      if (st.axis === 'h') ball.vx += a * 1.6 * dt;
      else ball.vy -= a * 1.6 * dt;
      const damp = Math.exp(-2.4 * dt);
      ball.vx *= damp;
      ball.vy *= damp;
      ball.x = Math.max(0.08, Math.min(0.92, ball.x + ball.vx * dt));
      ball.y = Math.max(0.08, Math.min(0.92, ball.y + ball.vy * dt));
      if (ball.x <= 0.08 || ball.x >= 0.92) ball.vx *= -0.4;
      if (ball.y <= 0.08 || ball.y >= 0.92) ball.vy *= -0.4;
      if (Math.hypot(ball.x - st.goal.x, ball.y - st.goal.y) < 0.09) {
        k++;
        sfx.ding();
        app.stage.express(app.s.you, 'happy', 0.8);
        strip.release();
        inp.h = 0;
        inp.v = 0;
        if (k < steps.length) Object.assign(ball, { ...steps[k].start, vx: 0, vy: 0 });
        paint();
      }
    }
    marble.style.left = `${ball.x * 100}%`;
    marble.style.top = `${ball.y * 100}%`;
    marble.style.setProperty('--rot', `${(ball.x * 900 + ball.y * 900).toFixed(0)}deg`);
  });
  return {
    el,
    dispose() {
      off();
      strip.release();
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onKey);
    },
  };
}
