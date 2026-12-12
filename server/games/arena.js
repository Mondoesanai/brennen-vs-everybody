// Anything Goes Arena — authoritative. Everyone versus the star for 60
// seconds. Clients send intents only (stick, action press, boost); the server
// owns positions, cooldowns, projectiles, companions, health, plot armor,
// knockouts, the defeat and the points.
import { GAMES } from '../../shared/games.js';
import {
  ARENA, FAMILIES, PICKS, statsFor, describeItem, itemBars, bossNumbers, challengerPoints, bossPoints, ARENA_SCORE,
  interpretItem, sanitizeBlueprint, wrapA, dirOf, spawnPoint,
} from '../../shared/arena.js';
import { clamp, makeRng } from '../../shared/rng.js';
import { quickItem, designItem, aiStatus } from '../items.js';

const F_ALIVE = 1;
const F_SLOW = 2;
const F_GUARD = 4;
const F_DASH = 8;
const F_CHARGE = 16;
const F_BOOST = 32;
const F_STUN = 64;
const F_INVULN = 128;
const ARMOR_CODE = { up: 0, vuln: 1, regrow: 2 };
const r2 = (v) => Math.round(v * 100) / 100;
// Forgiveness: auto-aim turns toward a target in reach wherever it stands
// (phones have no fine aim), and the final hit gets time to land on screen.
const AIM_CONE = Math.PI + 0.01;
const DEFEAT_HOLD_MS = 3200;

export class ArenaGame {
  constructor(room, { roster, seed, starId, fast }) {
    this.room = room;
    this.roster = roster.slice();
    this.starId = roster.includes(starId) ? starId : roster[0];
    this.seed = seed;
    this.rng = makeRng(seed ^ 0x5a5a);
    this.duration = fast ? 14 : GAMES.arena.duration;
    this.snapHz = 20;
    this.startAt = null;
    this.T = 0; // game clock, ms since GO (clamped to the round)
    this.nextId = 1;
    this.pending = [];
    this.projectiles = [];
    this.companions = [];
    this.defeated = false;
    this.defeatedAt = null;
    this.finalHit = null;
    this.doneAt = null;
    this.armorBreaks = 0;
    this.present = new Set();
    this.ai = aiStatus();
    const challengers = this.roster.filter((id) => id !== this.starId);
    const nums = bossNumbers(challengers.length);
    this.pool = nums.hp + nums.armor;
    this.players = this.roster.map((id, idx) => {
      const boss = id === this.starId;
      const ci = challengers.indexOf(id);
      const sp = spawnPoint(ci, challengers.length, boss);
      return {
        id, idx, boss,
        x: sp.x, y: sp.y, vx: 0, vy: 0, kvx: 0, kvy: 0,
        face: boss ? Math.PI : 0,
        mvx: 0, mvy: 0,
        hp: boss ? nums.hp : ARENA.hp,
        maxHp: boss ? nums.hp : ARENA.hp,
        alive: true, respawnAt: 0, invulnUntil: 0, stunUntil: 0,
        slowUntil: 0, slowMul: 1, ccImmuneUntil: 0,
        cdUntil: 0, wantAt: -1e9, lockFaceUntil: 0,
        dashUntil: 0, dashDir: null, dashHit: new Set(),
        guardUntil: 0, chargeUntil: 0,
        boostUntil: 0, boostReadyAt: 0,
        // equip
        bp: null, locked: false, token: 0, itemCount: 0, itemAt: 0,
        st: null,
        // stats
        dmg: 0, armorDmg: 0, hits: 0, kos: 0, downs: 0, lastHitAt: -1e9,
        // boss
        armor: boss ? nums.armor : 0, armorMax: boss ? nums.armor : 0, armorState: 'up', armorUntil: 0, armorSince: 0,
        goneSince: null,
        spawn: sp,
      };
    });
    this.byId = new Map(this.players.map((p) => [p.id, p]));
    this.boss = this.byId.get(this.starId);
  }

  connected(id) {
    return Boolean(this.room.players.get(id)?.connected);
  }

  // ───────────── equip phase ─────────────

  publicPlayers(full) {
    return this.players.map((p) => ({ id: p.id, idx: p.idx, boss: p.boss, locked: p.locked, bp: full ? p.bp : null }));
  }

  initFor(id) {
    const me = this.byId.get(id);
    const full = this.players.every((p) => p.locked);
    return {
      duration: this.duration,
      startAt: this.startAt,
      arena: { R: ARENA.R, pillars: ARENA.pillars },
      players: this.publicPlayers(full),
      me: me ? me.idx : -1,
      starId: this.starId,
      mine: me ? { bp: me.bp, locked: me.locked, desc: me.bp ? describeItem(me.bp, me.boss) : null, bars: me.bp ? itemBars(me.bp) : null } : null,
      picks: PICKS,
      ai: this.ai.enabled,
      boss: { hp: this.boss.maxHp, armor: this.boss.armorMax },
      full,
    };
  }

  sendItem(p, payload) {
    const q = this.room.players.get(p.id);
    if (q) this.room.sendTo(q, { t: 'ev', e: 'ar_item', ...payload });
  }

  preview(p, bp, extra = {}) {
    p.bp = bp;
    this.sendItem(p, { ok: true, bp, desc: describeItem(bp, p.boss), bars: itemBars(bp), ...extra });
  }

  onItemMsg(id, msg) {
    if (this.room.phase.name !== 'equip') return;
    const p = this.byId.get(id);
    if (!p) return;
    this.present.add(id);
    const now = Date.now();
    if (msg.t === 'itemLock') {
      if (!p.bp || p.locked) return;
      p.locked = true;
      this.room.broadcastEvent({ e: 'ar_lock', id });
      this.checkAllLocked();
      return;
    }
    if (p.locked) return;
    if (now - p.itemAt < 600 || p.itemCount >= 14) {
      this.sendItem(p, { ok: false, reason: 'slow', msg: 'One idea at a time. The producers are reading.' });
      return;
    }
    p.itemAt = now;
    p.itemCount += 1;
    if (msg.t === 'itemPick') {
      if (!PICKS.includes(msg.key)) return;
      p.token += 1;
      this.preview(p, sanitizeBlueprint({ ...interpretItem(msg.key), source: 'pick' }));
      return;
    }
    if (msg.t === 'item') {
      const r = quickItem(msg.text);
      if (!r.ok) {
        this.sendItem(p, { ok: false, reason: r.reason, msg: r.reason === 'empty' ? 'Type an item first. Anything goes. Almost.' : 'The producers rejected this equipment. Try another item.' });
        return;
      }
      p.token += 1;
      const token = p.token;
      const wantsLab = this.ai.enabled && !r.cached;
      this.preview(p, r.bp, { pending: wantsLab });
      if (wantsLab) {
        designItem(msg.text).then((bp) => {
          if (this.room.game !== this || this.room.phase.name !== 'equip' || p.token !== token || p.locked) return;
          if (bp) this.preview(p, bp, { upgraded: true });
          else this.sendItem(p, { ok: true, bp: p.bp, desc: describeItem(p.bp, p.boss), bars: itemBars(p.bp), labMissed: true });
        });
      }
    }
  }

  checkAllLocked() {
    const live = this.players.filter((p) => this.connected(p.id));
    if (live.length && live.every((p) => p.locked)) {
      clearTimeout(this.lockT);
      this.lockT = setTimeout(() => {
        if (this.room.game === this && this.room.phase.name === 'equip') this.room.advance();
      }, 900);
    }
  }

  /** End of the equip window: everyone without a locked item gets one. */
  lockAll() {
    clearTimeout(this.lockT);
    const auto = this.rng.shuffle(PICKS);
    let k = 0;
    for (const p of this.players) {
      if (!p.bp) p.bp = sanitizeBlueprint({ ...interpretItem(auto[k++ % auto.length]), source: 'auto' });
      p.locked = true;
    }
    for (const p of this.players) p.st = statsFor(p.bp, p.boss);
  }

  preInput(id, msg) {
    // The stick may be held during the countdown; nothing moves before GO.
    const p = this.byId.get(id);
    if (!p) return;
    if (msg.k === 'mv') this.setStick(p, msg);
  }

  // ───────────── play ─────────────

  begin(now) {
    if (!this.players.every((p) => p.st)) this.lockAll();
    this.startAt = now;
  }

  nowMs(now) {
    return this.startAt != null ? now - this.startAt : 0;
  }

  setStick(p, msg) {
    let x = Number.isFinite(msg.x) ? msg.x : 0;
    let y = Number.isFinite(msg.y) ? msg.y : 0;
    const m = Math.hypot(x, y);
    if (m > 1) {
      x /= m;
      y /= m;
    }
    p.mvx = clamp(x, -1, 1);
    p.mvy = clamp(y, -1, 1);
  }

  input(id, msg, now) {
    const p = this.byId.get(id);
    if (!p || this.defeated) return;
    this.present.add(id);
    p.goneSince = null;
    if (msg.k === 'mv') this.setStick(p, msg);
    else if (msg.k === 'act') p.wantAt = this.nowMs(now);
    else if (msg.k === 'boost' && p.boss) this.tryBoost(p, this.nowMs(now));
  }

  tryBoost(p, T) {
    if (!p.alive || T < p.boostReadyAt) return;
    p.boostUntil = T + ARENA.boostMs;
    p.boostReadyAt = T + ARENA.boostRecharge;
    this.room.broadcastEvent({ e: 'ar_boost', i: p.idx });
  }

  enemiesOf(p) {
    return p.boss ? this.players.filter((q) => !q.boss && q.alive) : this.boss.alive ? [this.boss] : [];
  }

  radius(p) {
    return p.boss ? ARENA.bossR : ARENA.pR;
  }

  tick(now) {
    const durMs = this.duration * 1000;
    const raw = this.nowMs(now);
    const T = Math.min(raw, durMs);
    const dt = clamp((T - this.T) / 1000, 0, 0.1);
    this.T = T;
    if (dt <= 0 && !this.defeated) return;
    for (const p of this.players) {
      if (this.connected(p.id)) p.goneSince = null;
      else {
        p.goneSince ??= T;
        if (!p.boss) {
          p.mvx = 0;
          p.mvy = 0;
        }
      }
    }
    // A star who drops mid-fight is driven by the producers so the round
    // still means something; it is flagged in the results.
    if (this.boss.goneSince != null && T - this.boss.goneSince > 2500 && !this.defeated) {
      this.botBoss(this.boss, T);
      this.autopilot = true;
    }
    const steps = 2;
    for (let i = 0; i < steps; i++) this.physics(dt / steps, T);
    if (!this.defeated) {
      for (const p of this.players) this.maybeAct(p, T);
      this.resolvePending(T);
      this.stepProjectiles(dt, T);
      this.stepCompanions(dt, T);
      this.stepArmor(T);
      this.stepRespawns(T);
    }
  }

  physics(dt, T) {
    const R = ARENA.R;
    for (const p of this.players) {
      if (!p.alive) continue;
      let sp = p.boss ? (T < p.boostUntil ? ARENA.boostSpeed : ARENA.bossSpeed) : ARENA.speed;
      if (T < p.slowUntil) sp *= p.slowMul;
      if (T < p.chargeUntil) sp *= 0.35;
      if (T < p.guardUntil) sp *= 0.55;
      let tx = p.mvx * sp;
      let ty = p.mvy * sp;
      if (T < p.stunUntil || this.defeated) {
        tx = 0;
        ty = 0;
      }
      if (T < p.dashUntil && p.dashDir) {
        const ds = p.st.range / (p.st.dashMs / 1000);
        p.vx = p.dashDir.x * ds;
        p.vy = p.dashDir.y * ds;
      } else {
        const k = Math.min(1, ARENA.accel * dt);
        p.vx += (tx - p.vx) * k;
        p.vy += (ty - p.vy) * k;
      }
      p.x += (p.vx + p.kvx) * dt;
      p.y += (p.vy + p.kvy) * dt;
      const kd = Math.exp(-7 * dt);
      p.kvx *= kd;
      p.kvy *= kd;
      if (T >= p.lockFaceUntil && Math.hypot(p.mvx, p.mvy) > 0.25 && T >= p.dashUntil) p.face = Math.atan2(p.mvx, p.mvy);
      // floor edge
      const r = this.radius(p);
      const d = Math.hypot(p.x, p.y);
      if (d > R - r) {
        const k = (R - r) / d;
        p.x *= k;
        p.y *= k;
        const nx = p.x / (d * k);
        const ny = p.y / (d * k);
        const vn = p.kvx * nx + p.kvy * ny;
        if (vn > 0) {
          p.kvx -= 1.6 * vn * nx;
          p.kvy -= 1.6 * vn * ny;
        }
      }
      // pillars
      for (const c of ARENA.pillars) this.pushOut(p, c.x, c.y, c.r + r);
    }
    // bodies
    for (let i = 0; i < this.players.length; i++) {
      const a = this.players[i];
      if (!a.alive) continue;
      for (let j = i + 1; j < this.players.length; j++) {
        const b = this.players[j];
        if (!b.alive) continue;
        const min = this.radius(a) + this.radius(b);
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const d = Math.hypot(dx, dy);
        if (d >= min || d < 1e-6) continue;
        const over = min - d;
        const nx = dx / d;
        const ny = dy / d;
        // the star is heavy; challengers overlap softly with each other
        const soft = !a.boss && !b.boss ? 0.35 : 1;
        const wa = a.boss ? 0.2 : b.boss ? 0.8 : 0.5;
        a.x -= nx * over * wa * soft;
        a.y -= ny * over * wa * soft;
        b.x += nx * over * (1 - wa) * soft;
        b.y += ny * over * (1 - wa) * soft;
        // a dashing body rams what it touches
        if (T < a.dashUntil && a.boss !== b.boss) this.dashHit(a, b, T);
        if (T < b.dashUntil && a.boss !== b.boss) this.dashHit(b, a, T);
      }
    }
  }

  pushOut(p, cx, cy, min) {
    const dx = p.x - cx;
    const dy = p.y - cy;
    const d = Math.hypot(dx, dy);
    if (d >= min || d < 1e-6) return;
    p.x = cx + (dx / d) * min;
    p.y = cy + (dy / d) * min;
  }

  dashHit(a, b, T) {
    if (a.dashHit.has(b.idx) || this.defeated) return;
    a.dashHit.add(b.idx);
    const d = dirOf(a.face);
    this.hurt(b, a, a.st.dmg, { x: d.x * a.st.kb, y: d.y * a.st.kb }, T, a.bp.effect);
  }

  /** Auto-aim: turn toward the best target near where the player is facing. */
  aim(p) {
    const base = Math.hypot(p.mvx, p.mvy) > 0.25 ? Math.atan2(p.mvx, p.mvy) : p.face;
    const reach = p.st.range + (p.st.family === 'melee' || p.st.family === 'shield' ? 1.6 : 3);
    let best = null;
    let bestScore = Infinity;
    for (const q of this.enemiesOf(p)) {
      const dx = q.x - p.x;
      const dy = q.y - p.y;
      const d = Math.hypot(dx, dy) - this.radius(q);
      if (d > reach) continue;
      const ang = Math.atan2(dx, dy);
      const off = Math.abs(wrapA(ang - base));
      if (off > AIM_CONE && d > p.st.range * 0.6 + 0.6) continue;
      const score = d + off * 2.2;
      if (score < bestScore) {
        bestScore = score;
        best = ang;
      }
    }
    return best ?? base;
  }

  maybeAct(p, T) {
    if (!p.alive || !p.st) return;
    if (T - p.wantAt > ARENA.actBufferMs) return;
    if (T < p.cdUntil || T < p.stunUntil || T < p.dashUntil || T < p.chargeUntil) return;
    p.wantAt = -1e9;
    const st = p.st;
    p.face = this.aim(p);
    p.cdUntil = T + st.cd;
    p.lockFaceUntil = T + Math.max(160, st.windup + 80);
    p.invulnUntil = Math.min(p.invulnUntil, T); // acting ends spawn protection
    this.room.broadcastEvent({ e: 'ar_act', i: p.idx, f: st.family, a: r2(p.face), w: st.windup });
    switch (st.family) {
      case 'dash':
        p.dashDir = dirOf(p.face);
        p.dashUntil = T + st.windup + st.dashMs;
        p.dashHit = new Set();
        break;
      case 'shield':
        p.guardUntil = T + st.guardMs;
        this.pending.push({ who: p.idx, at: T + 40, kind: 'bash', face: p.face });
        break;
      case 'pulse':
        p.chargeUntil = T + st.windup;
        this.pending.push({ who: p.idx, at: T + st.windup, kind: 'pulse', face: p.face });
        break;
      default:
        this.pending.push({ who: p.idx, at: T + st.windup, kind: st.family, face: p.face });
    }
  }

  resolvePending(T) {
    const due = this.pending.filter((a) => a.at <= T);
    if (!due.length) return;
    this.pending = this.pending.filter((a) => a.at > T);
    for (const a of due) {
      const p = this.players[a.who];
      if (!p.alive || this.defeated) continue;
      const st = p.st;
      if (a.kind === 'melee' || a.kind === 'bash') this.arcHit(p, a.face, st.range, st.arc, T);
      else if (a.kind === 'pulse') {
        this.room.broadcastEvent({ e: 'ar_pulse', i: p.idx, x: r2(p.x), y: r2(p.y), r: r2(st.range) });
        for (const q of this.enemiesOf(p)) {
          const dx = q.x - p.x;
          const dy = q.y - p.y;
          const d = Math.hypot(dx, dy);
          if (d - this.radius(q) > st.range) continue;
          const n = d > 1e-6 ? { x: dx / d, y: dy / d } : dirOf(a.face);
          this.hurt(q, p, st.dmg, { x: n.x * st.kb, y: n.y * st.kb }, T, p.bp.effect);
        }
        // a little self-chaos: the blast shoves its owner back too
        const back = dirOf(a.face + Math.PI);
        p.kvx += back.x * 2.2;
        p.kvy += back.y * 2.2;
      } else if (a.kind === 'companion') {
        if (this.companions.some((c) => c.owner === p.idx)) continue;
        const id = this.nextId++;
        const d = dirOf(a.face);
        this.companions.push({ id, owner: p.idx, x: p.x + d.x * 0.6, y: p.y + d.y * 0.6, face: a.face, until: T + st.lifeMs, done: false });
        this.room.broadcastEvent({ e: 'ar_comp', id, i: p.idx });
      } else {
        // projectile / spray / tether / pull
        const n = a.kind === 'spray' ? st.count : 1;
        for (let k = 0; k < n; k++) {
          const ang = a.face + (n > 1 ? (k - (n - 1) / 2) * st.spread : 0);
          const d = dirOf(ang);
          const off = this.radius(p) + 0.15;
          const q = {
            id: this.nextId++, owner: p.idx, kind: a.kind,
            x: p.x + d.x * off, y: p.y + d.y * off,
            vx: d.x * st.speed, vy: d.y * st.speed,
            r: st.radius, until: T + (st.range / st.speed) * 1000,
          };
          this.projectiles.push(q);
          this.room.broadcastEvent({ e: 'ar_shot', id: q.id, i: p.idx, k: a.kind, x: r2(q.x), y: r2(q.y), vx: r2(q.vx), vy: r2(q.vy) });
        }
      }
    }
  }

  arcHit(p, face, range, arc, T) {
    const st = p.st;
    const hits = [];
    for (const q of this.enemiesOf(p)) {
      const dx = q.x - p.x;
      const dy = q.y - p.y;
      const d = Math.hypot(dx, dy);
      if (d - this.radius(q) > range + this.radius(p) * 0.5) continue;
      const off = Math.abs(wrapA(Math.atan2(dx, dy) - face));
      // close bodies count even slightly outside the arc
      if (off > arc && d > this.radius(p) + this.radius(q) + 0.15) continue;
      hits.push({ q, dx, dy, d });
    }
    // The star's swings cleave at most two challengers (the second for less),
    // so crowding the boss is risky without turning into a knockout machine.
    hits.sort((u, v) => u.d - v.d);
    const falloff = p.boss ? ARENA.bossCleave : null;
    hits.forEach(({ q, dx, dy, d }, i) => {
      const k = falloff ? falloff[i] ?? 0 : 1;
      if (k <= 0) return;
      const n = d > 1e-6 ? { x: dx / d, y: dy / d } : dirOf(face);
      this.hurt(q, p, st.dmg * k, { x: n.x * st.kb, y: n.y * st.kb }, T, p.bp.effect);
    });
  }

  stepProjectiles(dt, T) {
    const keep = [];
    for (const q of this.projectiles) {
      const owner = this.players[q.owner];
      q.x += q.vx * dt;
      q.y += q.vy * dt;
      let gone = T >= q.until || Math.hypot(q.x, q.y) > ARENA.R + 0.4;
      if (!gone) for (const c of ARENA.pillars) if (Math.hypot(q.x - c.x, q.y - c.y) < c.r + q.r * 0.6) gone = true;
      if (!gone) {
        for (const t of this.enemiesOf(owner)) {
          if (Math.hypot(t.x - q.x, t.y - q.y) > this.radius(t) + q.r) continue;
          this.projectileHit(owner, t, q, T);
          gone = true;
          break;
        }
      }
      if (gone) this.room.broadcastEvent({ e: 'ar_gone', id: q.id, x: r2(q.x), y: r2(q.y) });
      else keep.push(q);
    }
    this.projectiles = keep;
  }

  projectileHit(owner, t, q, T) {
    const st = owner.st;
    const sp = Math.hypot(q.vx, q.vy) || 1;
    const n = { x: q.vx / sp, y: q.vy / sp };
    const opts = {};
    if (q.kind === 'tether' || st.slow) opts.slow = { mul: st.slow || 0.5, ms: st.slowMs || 1200 };
    if (q.kind === 'pull') opts.pull = { from: owner, d: st.pull };
    this.hurt(t, owner, st.dmg, { x: n.x * st.kb, y: n.y * st.kb }, T, owner.bp.effect, opts);
  }

  stepCompanions(dt, T) {
    const keep = [];
    for (const c of this.companions) {
      const owner = this.players[c.owner];
      const st = owner.st;
      if (T >= c.until || c.done) {
        this.room.broadcastEvent({ e: 'ar_poof', id: c.id, x: r2(c.x), y: r2(c.y) });
        continue;
      }
      // charge the nearest enemy; wander forward if there is none
      let tgt = null;
      let best = Infinity;
      for (const q of this.enemiesOf(owner)) {
        const d = Math.hypot(q.x - c.x, q.y - c.y);
        if (d < best) {
          best = d;
          tgt = q;
        }
      }
      const want = tgt ? Math.atan2(tgt.x - c.x, tgt.y - c.y) : c.face;
      c.face += clamp(wrapA(want - c.face), -6 * dt, 6 * dt);
      const d = dirOf(c.face);
      c.x += d.x * st.speed * dt;
      c.y += d.y * st.speed * dt;
      const m = Math.hypot(c.x, c.y);
      if (m > ARENA.R - 0.3) {
        c.x *= (ARENA.R - 0.3) / m;
        c.y *= (ARENA.R - 0.3) / m;
      }
      for (const pl of ARENA.pillars) {
        const dx = c.x - pl.x;
        const dy = c.y - pl.y;
        const dd = Math.hypot(dx, dy);
        if (dd < pl.r + 0.3) {
          c.x = pl.x + (dx / dd) * (pl.r + 0.3);
          c.y = pl.y + (dy / dd) * (pl.r + 0.3);
        }
      }
      if (tgt && Math.hypot(tgt.x - c.x, tgt.y - c.y) < this.radius(tgt) + 0.35) {
        this.hurt(tgt, owner, st.dmg, { x: d.x * st.kb, y: d.y * st.kb }, T, owner.bp.effect);
        c.done = true;
      }
      keep.push(c);
    }
    this.companions = keep;
  }

  /** The only place damage happens. */
  hurt(t, src, amount, kb, T, fx, opts = {}) {
    if (!t.alive || this.defeated || t.boss === src.boss) return;
    if (T < t.invulnUntil) return;
    const guarded = T < t.guardUntil;
    let amt = guarded ? amount * 0.2 : amount;
    let armorHit = false;
    if (t.boss) {
      if (t.armorState === 'up') {
        armorHit = true;
        const used = Math.min(t.armor, amt);
        t.armor -= amt;
        src.armorDmg += used;
        amt = 0;
        if (t.armor <= 0) {
          t.armor = 0;
          t.armorState = 'vuln';
          t.armorUntil = T + ARENA.vulnMs;
          this.armorBreaks += 1;
          this.room.broadcastEvent({ e: 'ar_armor', s: 'broken', by: src.idx });
        }
      } else amt *= t.armorState === 'vuln' ? ARENA.vulnDmgMul : 1;
    }
    if (amt > 0) {
      const before = t.hp;
      t.hp = Math.max(0, t.hp - amt);
      const dealt = before - t.hp;
      src.dmg += dealt;
      if (t.boss) {
        src.lastHitAt = T;
        src.hits += 1;
      }
    } else if (armorHit) {
      src.lastHitAt = T;
      src.hits += 1;
    }
    // knockback: armor and guard soak most of it; the star is heavy
    const kbMul = guarded ? 0 : t.boss ? (t.armorState === 'up' ? 0.25 : 0.55) : 1;
    t.kvx += kb.x * kbMul;
    t.kvy += kb.y * kbMul;
    if (!t.boss && !guarded) t.stunUntil = Math.max(t.stunUntil, T + ARENA.hitstunMs);
    if (opts.slow && !guarded) {
      if (!t.boss) {
        t.slowUntil = T + opts.slow.ms;
        t.slowMul = opts.slow.mul;
      } else if (T >= t.ccImmuneUntil) {
        // crowd control on the star is capped and has a cooldown
        t.slowUntil = T + Math.min(1000, opts.slow.ms);
        t.slowMul = Math.max(0.7, opts.slow.mul);
        t.ccImmuneUntil = T + 2200;
      }
    }
    if (opts.pull && !guarded) {
      const f = opts.pull.from;
      const dx = f.x - t.x;
      const dy = f.y - t.y;
      const d = Math.hypot(dx, dy) || 1;
      const k = t.boss ? (T >= t.ccImmuneUntil ? 0.45 : 0) : 1;
      if (k) {
        t.kvx += (dx / d) * opts.pull.d * 4.2 * k;
        t.kvy += (dy / d) * opts.pull.d * 4.2 * k;
        if (t.boss) t.ccImmuneUntil = T + 2200;
      }
    }
    this.room.broadcastEvent({ e: 'ar_hit', t: t.idx, by: src.idx, d: Math.round(amount * (guarded ? 0.2 : 1)), fx, armor: armorHit ? 1 : 0, g: guarded ? 1 : 0 });
    if (t.hp <= 0) {
      if (t.boss) {
        this.defeated = true;
        this.defeatedAt = T;
        this.finalHit = src.id;
        this.doneAt = T + DEFEAT_HOLD_MS;
        t.alive = false;
        this.room.broadcastEvent({ e: 'ar_defeat', by: src.idx });
      } else {
        t.alive = false;
        t.downs += 1;
        t.respawnAt = T + ARENA.respawnMs;
        src.kos += 1;
        this.room.broadcastEvent({ e: 'ar_ko', i: t.idx, by: src.idx });
      }
    }
  }

  stepArmor(T) {
    const b = this.boss;
    if (b.armorState === 'up' && T - b.armorSince > ARENA.armorUpMaxMs) {
      b.armorState = 'vuln';
      b.armorUntil = T + ARENA.vulnMs * 0.7;
      b.armor = 0;
      this.room.broadcastEvent({ e: 'ar_armor', s: 'worn' });
    } else if (b.armorState === 'vuln' && T >= b.armorUntil) {
      b.armorState = 'regrow';
      b.armorUntil = T + ARENA.regrowMs;
      this.room.broadcastEvent({ e: 'ar_armor', s: 'regrow' });
    } else if (b.armorState === 'regrow' && T >= b.armorUntil) {
      b.armorState = 'up';
      b.armor = b.armorMax;
      b.armorSince = T;
      this.room.broadcastEvent({ e: 'ar_armor', s: 'up' });
    }
  }

  stepRespawns(T) {
    for (const p of this.players) {
      if (p.alive || p.boss || T < p.respawnAt) continue;
      p.alive = true;
      p.hp = p.maxHp;
      p.x = p.spawn.x;
      p.y = p.spawn.y;
      p.vx = p.vy = p.kvx = p.kvy = 0;
      p.slowUntil = 0;
      p.invulnUntil = T + ARENA.invulnMs;
      this.room.broadcastEvent({ e: 'ar_spawn', i: p.idx });
    }
  }

  /** Producers' autopilot for a disconnected star (and the test harness). */
  botBoss(b, T) {
    let tgt = null;
    let best = Infinity;
    for (const q of this.enemiesOf(b)) {
      const d = Math.hypot(q.x - b.x, q.y - b.y);
      if (d < best) {
        best = d;
        tgt = q;
      }
    }
    if (!tgt) {
      b.mvx = 0;
      b.mvy = 0;
      return;
    }
    const dx = tgt.x - b.x;
    const dy = tgt.y - b.y;
    const d = Math.hypot(dx, dy) || 1;
    const close = d < (b.st?.range ?? 2) + 0.4;
    b.mvx = close ? 0 : (dx / d) * 0.8;
    b.mvy = close ? 0 : (dy / d) * 0.8;
    if (d < (b.st?.range ?? 2) + 1.2) b.wantAt = T;
  }

  isDone(now) {
    if (this.defeated) return this.nowMs(now) >= this.doneAt;
    return this.nowMs(now) >= this.duration * 1000;
  }

  // ───────────── views ─────────────

  snapshotFor() {
    const T = this.T;
    const b = this.boss;
    return {
      g: 'arena',
      t: Math.round(T),
      P: this.players.map((p) => {
        let f = 0;
        if (p.alive) f |= F_ALIVE;
        if (T < p.slowUntil) f |= F_SLOW;
        if (T < p.guardUntil) f |= F_GUARD;
        if (T < p.dashUntil) f |= F_DASH;
        if (T < p.chargeUntil) f |= F_CHARGE;
        if (T < p.boostUntil) f |= F_BOOST;
        if (T < p.stunUntil) f |= F_STUN;
        if (T < p.invulnUntil) f |= F_INVULN;
        return [r2(p.x), r2(p.y), r2(p.face), Math.ceil(p.hp), f, Math.max(0, Math.ceil((p.cdUntil - T) / 100)), r2(p.vx + p.kvx), r2(p.vy + p.kvy), p.alive ? 0 : Math.max(0, Math.ceil((p.respawnAt - T) / 100))];
      }),
      B: [Math.ceil(b.armor), b.armorMax, ARMOR_CODE[b.armorState], Math.max(0, Math.ceil((b.armorUntil - T) / 100)), Math.max(0, Math.ceil((b.boostReadyAt - T) / 100)), b.maxHp, this.autopilot ? 1 : 0],
      pr: this.projectiles.map((q) => [q.id, q.owner, r2(q.x), r2(q.y), r2(q.vx), r2(q.vy)]),
      co: this.companions.map((c) => [c.id, c.owner, r2(c.x), r2(c.y), r2(c.face)]),
      def: this.defeated ? 1 : 0,
    };
  }

  /**
   * The TV's live board. Everything in the arena is public (every phone sees
   * every health bar, hit and K.O.), so this is just the fight told big: the
   * star's health on top (bottom once they're down), then the challengers by
   * damage dealt. A K.O. is called for as long as that player is out
   * (ARENA.respawnMs, ~2.5 s), then the board goes back to the leader.
   * @returns {{ title: string, callout: { ids: string[], text: string } | null, rows: { ids: string[], text: string, pct: number, tag: string }[] } | null}
   */
  liveBoard() {
    const b = this.boss;
    if (!b) return null;
    const T = this.T;
    const starName = String(this.room.players?.get(this.starId)?.name || 'the star').toUpperCase();
    const ch = this.players.filter((p) => !p.boss);
    const total = (p) => p.dmg + p.armorDmg;
    const contrib = (p) => p.dmg + p.armorDmg * ARENA_SCORE.armorWeight;
    const order = ch.slice().sort((x, y) => total(y) - total(x) || contrib(y) - contrib(x) || x.idx - y.idx);
    const fair = this.pool / Math.max(1, ch.length);
    const scale = Math.max(1, fair, order.length ? total(order[0]) : 0);
    let starTag;
    if (this.defeated || !b.alive) starTag = 'DEFEATED';
    else if (b.armorState === 'up') starTag = `ARMOR ${Math.round((100 * b.armor) / Math.max(1, b.armorMax))}%`;
    else if (b.armorState === 'vuln') starTag = 'NO ARMOR';
    else starTag = 'ARMOR BACK…';
    const starRow = { ids: [b.id], text: `${Math.max(0, Math.ceil(b.hp))} HP`, pct: Math.max(0, Math.min(1, b.hp / Math.max(1, b.maxHp))), tag: starTag };
    const rows = order.map((p) => ({
      ids: [p.id],
      text: `${Math.round(total(p))} DMG`,
      pct: Math.max(0, Math.min(1, total(p) / scale)),
      tag: this.defeated && this.finalHit === p.id ? 'FINAL HIT' : !p.alive ? 'OUT' : '',
    }));
    if (this.defeated) rows.push(starRow);
    else rows.unshift(starRow);
    let callout = null;
    if (this.defeated) callout = this.finalHit ? { ids: [this.finalHit], text: `TOOK DOWN ${starName}!` } : { ids: [b.id], text: 'IS DOWN!' };
    else {
      // knocked out in the last ~2.5 s, and still out (K.O. time = respawnAt - respawnMs)
      const out = ch.filter((p) => !p.alive && T - (p.respawnAt - ARENA.respawnMs) <= 2500).sort((x, y) => x.respawnAt - y.respawnAt);
      if (out.length) callout = { ids: out.map((p) => p.id), text: `${out.length > 1 ? 'ARE' : 'IS'} OUT!` };
      else if (T > 0 && b.hp / Math.max(1, b.maxHp) <= 0.25) callout = { ids: [b.id], text: 'IS ALMOST DOWN!' };
      else if (b.armorState === 'vuln') callout = { ids: [b.id], text: 'HAS NO ARMOR! HIT NOW!' };
      // a leader only when the board shows one: more damage than the next, to the point
      else if (order[0] && Math.round(total(order[0])) > Math.round(order[1] ? total(order[1]) : 0)) callout = { ids: [order[0].id], text: 'LEADS THE ATTACK!' };
    }
    return { title: `EVERYBODY VS ${starName}`, callout, rows };
  }

  // ───────────── results ─────────────

  results() {
    const durMs = this.duration * 1000;
    const challengers = this.players.filter((p) => !p.boss);
    const active = (p) => this.present.has(p.id);
    const assistIds = new Set();
    if (this.defeated) {
      for (const p of challengers) if (p.id !== this.finalHit && this.defeatedAt - p.lastHitAt <= ARENA_SCORE.assistWindowMs) assistIds.add(p.id);
    }
    const nActive = Math.max(1, challengers.filter(active).length);
    const entries = this.players.map((p) => {
      let score;
      let label;
      if (p.boss) {
        score = bossPoints({ defeated: this.defeated, defeatedAtMs: this.defeatedAt ?? durMs, hpFrac: p.hp / p.maxHp, kos: p.kos, active: active(p) }, durMs);
        label = this.defeated ? `defeated at ${Math.round((this.defeatedAt ?? 0) / 1000)}s · ${p.kos} KO${p.kos === 1 ? '' : 's'}` : `survived · ${p.kos} KO${p.kos === 1 ? '' : 's'}`;
      } else {
        score = challengerPoints({ dmg: p.dmg, armorDmg: p.armorDmg, finalHit: this.finalHit === p.id, assist: assistIds.has(p.id), defeated: this.defeated, landed: p.hits > 0, active: active(p) }, this.pool, nActive);
        const tags = [`${Math.round(p.dmg + p.armorDmg)} damage`];
        if (this.finalHit === p.id) tags.push('final hit');
        else if (assistIds.has(p.id)) tags.push('assist');
        label = tags.join(' · ');
      }
      return { id: p.id, score, valid: active(p), tiebreak: -(p.dmg + p.armorDmg), meta: { label } };
    });
    const absent = this.players.filter((p) => !active(p)).map((p) => p.id);
    // two contrasting items for the narrator
    const shown = challengers.filter(active).slice().sort((a, b) => (b.bp?.quip ? 1 : 0) - (a.bp?.quip ? 1 : 0));
    const items = [];
    for (const p of shown) {
      if (items.length >= 2) break;
      if (items.some((x) => x.family === p.bp.family && x.shape === p.bp.shape)) continue;
      items.push({ id: p.id, article: items.length === 0 ? p.bp.article : p.bp.quip || p.bp.article, family: p.bp.family, shape: p.bp.shape });
    }
    const top = challengers.slice().sort((a, b) => b.dmg + b.armorDmg - (a.dmg + a.armorDmg))[0];
    return {
      kind: 'direct',
      entries,
      absent,
      highlights: {
        defeated: this.defeated,
        finalHit: this.finalHit,
        items: items.map(({ id, article }) => ({ id, article })),
        topDmg: top && top.dmg + top.armorDmg > 0 ? { id: top.id, dmg: Math.round(top.dmg + top.armorDmg) } : null,
        bossKos: this.boss.kos,
        armorBreaks: this.armorBreaks,
        bossItem: this.boss.bp?.article || null,
        autopilot: Boolean(this.autopilot),
        hpLeft: Math.round((this.boss.hp / this.boss.maxHp) * 100),
      },
      events: this.defeated ? [{ type: 'star_defeated', by: this.finalHit }] : [{ type: 'star_survived' }],
    };
  }

  dealMet() {
    return { met: false };
  }

  onDisconnect() {}

  stop() {
    clearTimeout(this.lockT);
  }
}

export const _test = { F_ALIVE, F_SLOW, F_GUARD, F_DASH, F_CHARGE, F_BOOST, F_STUN, F_INVULN, FAMILIES };
