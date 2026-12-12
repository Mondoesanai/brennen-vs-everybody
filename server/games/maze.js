// Two People, One Brain — authoritative. One ball per team; one player owns
// the horizontal stick, the other the vertical stick, and neither can write
// the other's axis. Trios add a Gatekeeper who opens gates and brakes.
import { GAMES } from '../../shared/games.js';
import { MAZE, makeMaze, gateBox, gateOpen, markedWall, circleBox, progressAt } from '../../shared/maze.js';
import { clamp } from '../../shared/rng.js';

export class MazeGame {
  constructor(room, { roster, groups, seed, deal, fast }) {
    this.room = room;
    this.roster = roster;
    this.deal = deal;
    this.duration = fast ? 12 : GAMES.maze.duration;
    this.snapHz = 20;
    this.maze = makeMaze(seed);
    this.marked = markedWall(this.maze, seed);
    this.startAt = null;
    this.tMs = 0;
    this.present = new Set();
    const teamsIds = (groups || [roster]).map((g) => g.filter((id) => roster.includes(id))).filter((g) => g.length);
    for (const id of roster) if (!teamsIds.some((g) => g.includes(id))) teamsIds.push([id]);
    const s = this.maze.start;
    this.teams = teamsIds.map((ids, ti) => ({
      key: `t${ti}`,
      ti,
      ids,
      roles: { h: ids[0], v: ids[1] ?? ids[0], g: ids[2] ?? null },
      ctrlH: [ids[0]],
      ctrlV: [ids[1] ?? ids[0]],
      inH: 0,
      inV: 0,
      brake: false,
      gateOpenUntil: ids.length >= 3 ? 0 : null,
      ball: { x: s.x + 0.5, y: s.y + 0.5, vx: 0, vy: 0 },
      respawn: { x: s.x + 0.5, y: s.y + 0.5 },
      cp: 0,
      falling: 0,
      finishedAt: null,
      pits: 0,
      bumps: 0,
      best: 0,
      markedHits: 0,
      lastBump: -1e9,
      goneSince: {},
    }));
  }

  teamOf(id) {
    return this.teams.find((t) => t.ids.includes(id));
  }

  connected(id) {
    return Boolean(this.room.players.get(id)?.connected);
  }

  initFor(id) {
    const t = this.teamOf(id);
    const isRecipient = this.deal && this.deal.recipientId === id;
    return {
      duration: this.duration,
      startAt: this.startAt,
      maze: { cols: this.maze.cols, rows: this.maze.rows, cells: this.maze.cells, walls: this.maze.walls, start: this.maze.start, exit: this.maze.exit, checkpoints: this.maze.checkpoints, pits: this.maze.pits, gates: this.maze.gates },
      team: t ? t.ids : [],
      roles: t ? t.roles : null,
      trio: Boolean(t && t.ids.length >= 3),
      teams: this.teams.map((x) => x.ids),
      // Private: only the deal recipient learns which wall is marked.
      marked: isRecipient ? this.marked : null,
    };
  }

  begin(now) {
    this.startAt = now;
  }

  nowMs(now) {
    return this.startAt != null ? now - this.startAt : 0;
  }

  teamEvent(t, ev) {
    for (const id of t.ids) {
      const p = this.room.players.get(id);
      if (p) this.room.sendTo(p, { t: 'ev', ...ev, team: t.key });
    }
  }

  preInput(id, msg, now) {
    // Sticks may be held during the countdown; nothing moves until GO.
    this.input(id, msg, now, true);
  }

  input(id, msg, now, pre = false) {
    const t = this.teamOf(id);
    if (!t) return;
    this.present.add(id);
    const a = clamp(Number.isFinite(msg.a) ? msg.a : 0, -1, 1);
    if (msg.k === 'mx' && t.ctrlH.includes(id)) t.inH = a;
    else if (msg.k === 'my' && t.ctrlV.includes(id)) t.inV = a;
    else if (msg.k === 'brake' && t.roles.g === id) t.brake = Boolean(msg.on);
    else if (msg.k === 'gate' && t.roles.g === id && !pre) {
      const sec = this.nowMs(now) / 1000;
      if (t.gateOpenUntil != null && sec >= t.gateOpenUntil - 0.5) {
        t.gateOpenUntil = sec + MAZE.gateHold;
        this.teamEvent(t, { e: 'mz_gate', until: t.gateOpenUntil });
      }
    }
  }

  tick(now) {
    const ms = this.nowMs(now);
    const dtTotal = Math.min(0.1, Math.max(0, (ms - this.tMs) / 1000));
    this.tMs = ms;
    const sec = ms / 1000;
    for (const id of this.roster) if (this.connected(id)) this.present.add(id);
    for (const t of this.teams) {
      this.handleDrops(t, ms);
      if (t.finishedAt != null) continue;
      if (t.falling) {
        if (ms >= t.falling) {
          t.falling = 0;
          t.ball = { x: t.respawn.x, y: t.respawn.y, vx: 0, vy: 0 };
        }
        continue;
      }
      const steps = 4;
      const dt = dtTotal / steps;
      for (let i = 0; i < steps; i++) this.stepBall(t, dt, sec);
    }
  }

  handleDrops(t, ms) {
    // A dropped stick hands its axis to a teammate after a short grace.
    for (const axis of ['ctrlH', 'ctrlV']) {
      const owner = axis === 'ctrlH' ? t.roles.h : t.roles.v;
      const live = t[axis].filter((id) => this.connected(id));
      if (!live.length) {
        if (axis === 'ctrlH') t.inH = 0;
        else t.inV = 0;
        t.goneSince[axis] ??= ms;
        if (ms - t.goneSince[axis] > 3000) {
          const helper = t.ids.find((id) => this.connected(id));
          if (helper) {
            t[axis] = [helper];
            if (axis === 'ctrlH') t.inH = 0;
            else t.inV = 0;
            t.goneSince[axis] = null;
            this.teamEvent(t, { e: 'mz_takeover', axis: axis === 'ctrlH' ? 'h' : 'v', id: helper });
          }
        }
      } else {
        t.goneSince[axis] = null;
        // the original owner gets their stick back when they return
        if (!t[axis].includes(owner) && this.connected(owner)) {
          t[axis] = [owner];
          this.teamEvent(t, { e: 'mz_takeover', axis: axis === 'ctrlH' ? 'h' : 'v', id: owner });
        }
      }
    }
  }

  /**
   * Did this player's own stick drive the ball into the wall? Corner hits use
   * the dominant axis. A trio's gatekeeper steers through gates and brakes, so
   * any hit while they hold the contract counts for them.
   */
  pushedBy(t, id, c) {
    if (t.roles.g === id) return true;
    const horiz = Math.abs(c.nx) >= Math.abs(c.ny);
    if (horiz) return t.ctrlH.includes(id) && t.inH * c.nx < -0.2;
    return t.ctrlV.includes(id) && t.inV * c.ny < -0.2;
  }

  stepBall(t, dt, sec) {
    const b = t.ball;
    b.vx += t.inH * MAZE.accel * dt;
    b.vy += t.inV * MAZE.accel * dt;
    const damp = Math.exp(-(MAZE.friction + (t.brake ? MAZE.brake : 0)) * dt);
    b.vx *= damp;
    b.vy *= damp;
    const sp = Math.hypot(b.vx, b.vy);
    if (sp > MAZE.vmax) {
      b.vx *= MAZE.vmax / sp;
      b.vy *= MAZE.vmax / sp;
    }
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    const r = MAZE.ballR;
    // walls and closed gates
    const boxes = this.maze.walls.map((w) => ({ box: w, wall: w.id }));
    for (const g of this.maze.gates) if (!gateOpen(g, sec, t.gateOpenUntil)) boxes.push({ box: gateBox(g), gate: g.id });
    for (const { box, wall, gate } of boxes) {
      const c = circleBox(b.x, b.y, r, box);
      if (!c) continue;
      b.x += c.nx * c.depth;
      b.y += c.ny * c.depth;
      const vn = b.vx * c.nx + b.vy * c.ny;
      if (vn < 0) {
        b.vx -= (1 + MAZE.restitution) * vn * c.nx;
        b.vy -= (1 + MAZE.restitution) * vn * c.ny;
        const impact = -vn;
        if (wall === this.marked && impact > 0.25 && this.deal && t.ids.includes(this.deal.recipientId) && this.pushedBy(t, this.deal.recipientId, c)) t.markedHits += 1;
        if (impact > 0.9 && sec * 1000 - t.lastBump > 160) {
          t.lastBump = sec * 1000;
          t.bumps += 1;
          this.teamEvent(t, { e: 'mz_bump', s: Math.round(impact * 10) / 10, gate: gate ?? null });
        }
      }
    }
    t.best = Math.max(t.best, progressAt(this.maze, b.x, b.y));
    // holes
    for (const p of this.maze.pits) {
      if (Math.hypot(b.x - p.x, b.y - p.y) < MAZE.pitR * 0.9) {
        t.pits += 1;
        t.falling = sec * 1000 + MAZE.respawnMs;
        b.vx = 0;
        b.vy = 0;
        b.x = p.x;
        b.y = p.y;
        this.teamEvent(t, { e: 'mz_pit', pit: p.id });
        return;
      }
    }
    // checkpoints in order, then the exit
    const cps = this.maze.checkpoints;
    if (t.cp < cps.length) {
      const c = cps[t.cp];
      if (Math.hypot(b.x - (c.x + 0.5), b.y - (c.y + 0.5)) < MAZE.reachR) {
        t.cp += 1;
        t.respawn = { x: c.x + 0.5, y: c.y + 0.5 };
        this.teamEvent(t, { e: 'mz_cp', cp: t.cp });
      }
    } else {
      const ex = this.maze.exit;
      if (Math.hypot(b.x - (ex.x + 0.5), b.y - (ex.y + 0.5)) < MAZE.reachR) {
        t.finishedAt = Math.round(sec * 1000);
        b.vx = 0;
        b.vy = 0;
        this.teamEvent(t, { e: 'mz_exit', at: t.finishedAt });
      }
    }
  }

  isDone(now) {
    if (this.nowMs(now) >= this.duration * 1000) return true;
    return this.teams.every((t) => t.finishedAt != null || !t.ids.some((id) => this.connected(id)));
  }

  snapshotFor(id, now) {
    const sec = this.nowMs(now) / 1000;
    const t = this.teamOf(id);
    const snap = {
      g: 'maze',
      t: Math.round(sec * 1000),
      board: this.teams.map((x) => [x.key, Math.round(x.best * 100), x.finishedAt, x.cp]),
      // Other teams run the same maze; their marbles show as ghosts (public).
      gh: this.teams.filter((x) => x !== t).map((x) => [x.ti, Math.round(x.ball.x * 100) / 100, Math.round(x.ball.y * 100) / 100, x.falling ? 1 : 0]),
    };
    if (t) {
      const b = t.ball;
      snap.team = {
        key: t.key,
        b: [Math.round(b.x * 1000) / 1000, Math.round(b.y * 1000) / 1000, Math.round(b.vx * 100) / 100, Math.round(b.vy * 100) / 100],
        gates: this.maze.gates.map((g) => (gateOpen(g, sec, t.gateOpenUntil) ? 1 : 0)),
        cp: t.cp,
        falling: t.falling ? 1 : 0,
        fin: t.finishedAt,
        pits: t.pits,
        ctrlH: t.ctrlH,
        ctrlV: t.ctrlV,
        brake: t.brake ? 1 : 0,
        in: [Math.round(t.inH * 100) / 100, Math.round(t.inV * 100) / 100],
        gateUntil: t.gateOpenUntil,
      };
    }
    return snap;
  }

  /**
   * The TV's live board. Public facts only: how far each marble has got (every
   * phone's standings show it, and every phone sees the other marbles as
   * ghosts, holes included) and escape times. Never the marked wall or bumps.
   * Ranked exactly like results(): score (holes cost), then fewer holes.
   */
  liveBoard(now) {
    if (!this.teams.length) return null;
    const ms = this.nowMs(now);
    // display-only memory of when each team last fell in, so the callout
    // stays up long enough to read (the fall itself lasts under a second)
    this.lbFalls ??= new Map();
    for (const t of this.teams) {
      const seen = this.lbFalls.get(t.key);
      if (!seen) this.lbFalls.set(t.key, { n: t.pits, at: -1e9 });
      else if (t.pits > seen.n) this.lbFalls.set(t.key, { n: t.pits, at: ms });
    }
    const order = this.teams.slice().sort((a, b) => this.score(b) - this.score(a) || a.pits - b.pits);
    const holes = (n) => `${n} HOLE${n === 1 ? '' : 'S'}`;
    const rows = order.map((t) => ({
      ids: t.ids,
      text: t.finishedAt != null ? `${(t.finishedAt / 1000).toFixed(1)}s` : `${Math.round(t.best * 100)}%`,
      pct: t.finishedAt != null ? 1 : Math.max(0, Math.min(1, t.best)),
      tag: t.finishedAt != null ? 'ESCAPED' : t.falling ? 'IN A HOLE!' : t.pits ? holes(t.pits) : '',
    }));
    const are = (ids) => (ids.length > 1 ? 'ARE' : 'IS');
    let callout = null;
    const escaped = this.teams.filter((t) => t.finishedAt != null).sort((a, b) => a.finishedAt - b.finishedAt);
    const lastOut = escaped.slice().sort((a, b) => b.finishedAt - a.finishedAt)[0];
    const fell = this.teams.filter((t) => t.finishedAt == null && ms - (this.lbFalls.get(t.key)?.at ?? -1e9) < 2500).sort((a, b) => this.lbFalls.get(b.key).at - this.lbFalls.get(a.key).at)[0];
    if (lastOut && ms - lastOut.finishedAt < 5000) callout = { ids: lastOut.ids, text: escaped.length === 1 && this.teams.length > 1 ? 'ESCAPED FIRST!' : 'ESCAPED!' };
    else if (fell) callout = { ids: fell.ids, text: 'FELL IN A HOLE!' };
    else if (order.length > 1 && order[0].best > 0.05 && this.score(order[0]) > this.score(order[1])) callout = { ids: order[0].ids, text: order[0].finishedAt != null ? 'GOT OUT FIRST!' : `${are(order[0].ids)} IN FRONT!` };
    return { title: 'RACE TO THE EXIT', callout, rows };
  }

  score(t) {
    if (t.finishedAt != null) return 100000 - Math.round(t.finishedAt / 10);
    return Math.round(t.best * 10000) - Math.min(t.pits, MAZE.pitPenaltyCap) * 150;
  }

  results() {
    const absent = this.roster.filter((id) => !this.present.has(id));
    const entries = this.teams.map((t) => ({
      id: t.key,
      score: this.score(t),
      valid: t.ids.some((id) => this.present.has(id)),
      tiebreak: t.pits,
      meta: {
        members: t.ids,
        label: t.finishedAt != null ? `escaped in ${(t.finishedAt / 1000).toFixed(1)}s` : `${Math.round(t.best * 100)}% of the way`,
        solo: t.ids.length === 1,
      },
    }));
    const finished = this.teams.filter((t) => t.finishedAt != null).sort((a, b) => a.finishedAt - b.finishedAt);
    const pitsTeam = this.teams.slice().sort((a, b) => b.pits - a.pits)[0];
    return {
      kind: 'team',
      entries,
      absent,
      highlights: {
        fastest: finished[0] ? finished[0].ids : null,
        pits: pitsTeam && pitsTeam.pits ? { ids: pitsTeam.ids, count: pitsTeam.pits } : null,
        teamStats: Object.fromEntries(this.teams.map((t) => [t.key, { ids: t.ids, bumps: t.bumps, pits: t.pits, done: t.finishedAt != null, best: t.best }])),
      },
      events: [],
    };
  }

  dealMet(deal) {
    if (deal.predicate !== 'maze_marked_wall') return { met: false };
    const t = this.teamOf(deal.recipientId);
    if (!t) return { met: false };
    return { met: t.markedHits > 0, detail: { markedHits: t.markedHits, wall: this.marked } };
  }

  onDisconnect() {}
  stop() {}
}
