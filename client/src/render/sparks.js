// Star-shaped CPU particles in one Points object: hit sparks, confetti and
// bursts. Cheap enough for busy scenes; a fixed pool, oldest reused first.
import * as THREE from 'three';
import { canvasTexture } from './kit.js';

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
export class Sparks {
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
