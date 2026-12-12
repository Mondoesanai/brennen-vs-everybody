// Two People, One Brain — shared maze rules. A seeded grid maze with a few
// loops knocked through, checkpoints along the solution path, holes in dead
// ends, and gates on the path. Ball physics run on the server; clients use the
// same layout to draw the board.
import { makeRng } from './rng.js';

export const MAZE = {
  cols: 6,
  rows: 8,
  wallT: 0.14, // wall thickness (cell units)
  ballR: 0.24,
  accel: 7.2, // cells/s² at full stick
  friction: 2.1, // exponential damping per second
  brake: 9, // extra damping while the gatekeeper brakes
  vmax: 2.5,
  restitution: 0.35,
  pitR: 0.3,
  reachR: 0.42,
  respawnMs: 900,
  gateCycle: { open: 2.4, closed: 1.7 },
  gateHold: 3.5, // trio gatekeeper opens gates for this long
  pitPenaltyCap: 6,
};

/** Maze layout: walls[y][x] = {n,e,s,w} booleans, y=0 is the bottom row. */
export function makeMaze(seed) {
  const { cols, rows } = MAZE;
  const rng = makeRng((seed ^ 0x6d617a65) >>> 0);
  const cells = [];
  for (let y = 0; y < rows; y++) {
    const row = [];
    for (let x = 0; x < cols; x++) row.push({ n: true, e: true, s: true, w: true, seen: false });
    cells.push(row);
  }
  const dirs = [
    ['n', 0, 1, 's'],
    ['e', 1, 0, 'w'],
    ['s', 0, -1, 'n'],
    ['w', -1, 0, 'e'],
  ];
  // recursive backtracker (iterative)
  const stack = [[0, 0]];
  cells[0][0].seen = true;
  while (stack.length) {
    const [x, y] = stack[stack.length - 1];
    const opts = rng.shuffle(dirs).filter(([, dx, dy]) => {
      const nx = x + dx;
      const ny = y + dy;
      return nx >= 0 && ny >= 0 && nx < cols && ny < rows && !cells[ny][nx].seen;
    });
    if (!opts.length) {
      stack.pop();
      continue;
    }
    const [d, dx, dy, back] = opts[0];
    cells[y][x][d] = false;
    cells[y + dy][x + dx][back] = false;
    cells[y + dy][x + dx].seen = true;
    stack.push([x + dx, y + dy]);
  }
  // Knock through a few interior walls so there is more than one way round.
  let knocks = 5;
  let guard = 0;
  while (knocks > 0 && guard++ < 200) {
    const x = rng.int(0, cols - 2);
    const y = rng.int(0, rows - 2);
    if (rng.chance(0.5)) {
      if (cells[y][x].e) {
        cells[y][x].e = false;
        cells[y][x + 1].w = false;
        knocks--;
      }
    } else if (cells[y][x].n) {
      cells[y][x].n = false;
      cells[y + 1][x].s = false;
      knocks--;
    }
  }
  const start = { x: 0, y: 0 };
  const exit = { x: cols - 1, y: rows - 1 };
  const dist = bfs(cells, exit);
  const path = solve(cells, start, dist);
  // checkpoints at a third and two thirds of the way
  const checkpoints = [path[Math.floor(path.length / 3)], path[Math.floor((path.length * 2) / 3)]].map((c) => ({ x: c.x, y: c.y }));
  // holes: dead ends that are not on the path (punish wrong turns)
  const onPath = new Set(path.map((c) => `${c.x},${c.y}`));
  const deadEnds = [];
  for (let y = 0; y < rows; y++)
    for (let x = 0; x < cols; x++) {
      const c = cells[y][x];
      const open = ['n', 'e', 's', 'w'].filter((k) => !c[k]).length;
      if (open === 1 && !onPath.has(`${x},${y}`)) deadEnds.push({ x, y });
    }
  const pits = rng.shuffle(deadEnds).slice(0, 4).map((c, i) => ({ id: i, x: c.x + 0.5, y: c.y + 0.5 }));
  // gates: on path edges, spread out, never at the start or the exit
  const gates = [];
  const gateIdx = [Math.floor(path.length * 0.22), Math.floor(path.length * 0.55), Math.floor(path.length * 0.8)];
  for (const [gi, i] of gateIdx.entries()) {
    const a = path[i];
    const b = path[i + 1];
    if (!a || !b) continue;
    const vertical = a.x !== b.x; // a vertical bar between horizontal neighbours
    const x = vertical ? Math.max(a.x, b.x) : a.x + 0.5;
    const y = vertical ? a.y + 0.5 : Math.max(a.y, b.y);
    gates.push({ id: gi, x, y, vertical, phase: gi * 1.3 });
  }
  const walls = wallSegments(cells);
  return { seed, cols, rows, cells: cells.map((r) => r.map(({ n, e, s, w }) => ({ n, e, s, w }))), walls, start, exit, checkpoints, pits, gates, pathLen: path.length, dist };
}

function neighbors(cells, x, y) {
  const c = cells[y][x];
  const out = [];
  if (!c.n) out.push([x, y + 1]);
  if (!c.e) out.push([x + 1, y]);
  if (!c.s) out.push([x, y - 1]);
  if (!c.w) out.push([x - 1, y]);
  return out;
}

function bfs(cells, from) {
  const rows = cells.length;
  const cols = cells[0].length;
  const dist = Array.from({ length: rows }, () => Array(cols).fill(Infinity));
  dist[from.y][from.x] = 0;
  const q = [[from.x, from.y]];
  while (q.length) {
    const [x, y] = q.shift();
    for (const [nx, ny] of neighbors(cells, x, y)) {
      if (dist[ny][nx] === Infinity) {
        dist[ny][nx] = dist[y][x] + 1;
        q.push([nx, ny]);
      }
    }
  }
  return dist;
}

function solve(cells, start, dist) {
  const path = [{ ...start }];
  let { x, y } = start;
  let guard = 0;
  while (dist[y][x] > 0 && guard++ < 500) {
    const next = neighbors(cells, x, y).sort((a, b) => dist[a[1]][a[0]] - dist[b[1]][b[0]])[0];
    [x, y] = next;
    path.push({ x, y });
  }
  return path;
}

/** Axis-aligned wall boxes {id,x0,y0,x1,y1}, merged along straight runs. */
function wallSegments(cells) {
  const rows = cells.length;
  const cols = cells[0].length;
  const t = MAZE.wallT / 2;
  const segs = [];
  // horizontal walls: on the south edge of row y (y = 0..rows)
  for (let y = 0; y <= rows; y++) {
    let runStart = null;
    for (let x = 0; x <= cols; x++) {
      const has = x < cols && (y === rows ? cells[rows - 1][x].n : cells[y][x].s);
      if (has && runStart === null) runStart = x;
      if (!has && runStart !== null) {
        segs.push({ x0: runStart - t, y0: y - t, x1: x + t, y1: y + t, h: true });
        runStart = null;
      }
    }
  }
  // vertical walls: on the west edge of column x (x = 0..cols)
  for (let x = 0; x <= cols; x++) {
    let runStart = null;
    for (let y = 0; y <= rows; y++) {
      const has = y < rows && (x === cols ? cells[y][cols - 1].e : cells[y][x].w);
      if (has && runStart === null) runStart = y;
      if (!has && runStart !== null) {
        segs.push({ x0: x - t, y0: runStart - t, x1: x + t, y1: y + t, h: false });
        runStart = null;
      }
    }
  }
  return segs.map((s, id) => ({ id, ...s }));
}

export function gateBox(g) {
  const t = MAZE.wallT / 2 + 0.02;
  return g.vertical ? { x0: g.x - t, y0: g.y - 0.5, x1: g.x + t, y1: g.y + 0.5 } : { x0: g.x - 0.5, y0: g.y - t, x1: g.x + 0.5, y1: g.y + t };
}

/** Pairs: gates cycle on a shared clock. Trios: the gatekeeper opens them. */
export function gateOpen(g, t, openUntil) {
  if (openUntil != null) return t < openUntil;
  const { open, closed } = MAZE.gateCycle;
  const p = (t + g.phase) % (open + closed);
  return p < open;
}

/**
 * Picks the wall for the private sabotage mark: a wall touching the solution
 * path, away from the start and exit, that a careful team can avoid.
 */
export function markedWall(maze, seed) {
  const rng = makeRng((seed ^ 0x77a11) >>> 0);
  const cand = maze.walls.filter((w) => {
    const cx = (w.x0 + w.x1) / 2;
    const cy = (w.y0 + w.y1) / 2;
    const len = Math.max(w.x1 - w.x0, w.y1 - w.y0);
    if (len > 2.4 || cx <= 0.2 || cy <= 0.2 || cx >= maze.cols - 0.2 || cy >= maze.rows - 0.2) return false;
    const cell = { x: Math.min(maze.cols - 1, Math.floor(cx)), y: Math.min(maze.rows - 1, Math.floor(cy)) };
    const d = maze.dist[cell.y][cell.x];
    return d > 2 && d < maze.pathLen - 3;
  });
  return (cand.length ? rng.pick(cand) : maze.walls[0]).id;
}

/** Circle vs box: returns {nx, ny, depth} if overlapping. */
export function circleBox(x, y, r, b) {
  const cx = Math.max(b.x0, Math.min(x, b.x1));
  const cy = Math.max(b.y0, Math.min(y, b.y1));
  const dx = x - cx;
  const dy = y - cy;
  const d2 = dx * dx + dy * dy;
  if (d2 >= r * r) return null;
  if (d2 > 1e-9) {
    const d = Math.sqrt(d2);
    return { nx: dx / d, ny: dy / d, depth: r - d };
  }
  // centre inside the box: push out along the shallowest axis
  const left = x - b.x0;
  const right = b.x1 - x;
  const down = y - b.y0;
  const up = b.y1 - y;
  const m = Math.min(left, right, down, up);
  if (m === left) return { nx: -1, ny: 0, depth: r + left };
  if (m === right) return { nx: 1, ny: 0, depth: r + right };
  if (m === down) return { nx: 0, ny: -1, depth: r + down };
  return { nx: 0, ny: 1, depth: r + up };
}

/** Fraction of the way from start to exit for a ball at (x, y). */
export function progressAt(maze, x, y) {
  const cx = Math.max(0, Math.min(maze.cols - 1, Math.floor(x)));
  const cy = Math.max(0, Math.min(maze.rows - 1, Math.floor(y)));
  const total = maze.dist[maze.start.y][maze.start.x] || 1;
  const d = maze.dist[cy][cx];
  return Number.isFinite(d) ? Math.max(0, Math.min(1, 1 - d / total)) : 0;
}
