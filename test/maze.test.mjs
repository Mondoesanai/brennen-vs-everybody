// Headless check: a path-following bot pair escapes every seeded maze inside
// the round, the axes stay independent, and the marked-wall contract needs
// the recipient's own stick.
import { MazeGame } from '../server/games/maze.js';
import { MAZE } from '../shared/maze.js';

function fakeRoom(ids) {
  const players = new Map(ids.map((id) => [id, { id, connected: true }]));
  return { players, sendTo() {}, events: [] };
}

function steer(game, t) {
  const m = game.maze;
  const b = t.ball;
  const cx = Math.min(m.cols - 1, Math.max(0, Math.floor(b.x)));
  const cy = Math.min(m.rows - 1, Math.max(0, Math.floor(b.y)));
  const c = m.cells[cy][cx];
  const opts = [];
  if (!c.n) opts.push([cx, cy + 1]);
  if (!c.e) opts.push([cx + 1, cy]);
  if (!c.s) opts.push([cx, cy - 1]);
  if (!c.w) opts.push([cx - 1, cy]);
  const target = t.cp < m.checkpoints.length ? m.checkpoints[t.cp] : m.exit;
  // greedy toward the current target using BFS distance from the exit is fine
  // for the exit; for checkpoints the path passes through them in order.
  let next = opts.sort((p, q) => m.dist[p[1]][p[0]] - m.dist[q[1]][q[0]])[0];
  if (cx === target.x && cy === target.y) next = [cx, cy];
  const tx = next[0] + 0.5;
  const ty = next[1] + 0.5;
  // stay centred on the cross axis so corners don't snag
  const ax = Math.abs(tx - b.x) > 0.05 ? tx - b.x : cx + 0.5 - b.x;
  const ay = Math.abs(ty - b.y) > 0.05 ? ty - b.y : cy + 0.5 - b.y;
  return [Math.max(-1, Math.min(1, ax * 2.2 - b.vx * 0.55)), Math.max(-1, Math.min(1, ay * 2.2 - b.vy * 0.55))];
}

let worst = 0;
let fails = 0;
const N = 60;
for (let seed = 1; seed <= N; seed++) {
  const ids = ['a', 'b'];
  const room = fakeRoom(ids);
  const g = new MazeGame(room, { roster: ids, groups: [ids], seed: seed * 7919, deal: null, fast: false });
  const t0 = 1_000_000;
  g.begin(t0);
  let now = t0;
  while (!g.isDone(now)) {
    now += 33;
    const t = g.teams[0];
    const [h, v] = steer(g, t);
    g.input('a', { k: 'mx', a: h }, now);
    g.input('b', { k: 'my', a: v }, now);
    // independence: b cannot write the horizontal axis
    g.input('b', { k: 'mx', a: -h }, now);
    g.tick(now);
  }
  const t = g.teams[0];
  if (t.finishedAt == null) {
    fails++;
    console.log(`seed ${seed}: not finished, best ${(t.best * 100).toFixed(0)}% pits ${t.pits} path ${g.maze.pathLen}`);
  } else worst = Math.max(worst, t.finishedAt);
}
console.log(`escaped ${N - fails}/${N}; slowest bot escape ${(worst / 1000).toFixed(1)}s of ${52}s`);

// contract attribution: partner bumping the marked wall does not pay
{
  const ids = ['a', 'b'];
  const room = fakeRoom(ids);
  const g = new MazeGame(room, { roster: ids, groups: [ids], seed: 99, deal: { recipientId: 'b', predicate: 'maze_marked_wall' }, fast: false });
  const w = g.maze.walls.find((x) => x.id === g.marked);
  const t = g.teams[0];
  const horiz = w.x1 - w.x0 < w.y1 - w.y0; // a vertical bar is hit horizontally
  // place the ball beside the wall, moving into it
  if (horiz) {
    t.ball = { x: w.x0 - MAZE.ballR - 0.05, y: w.y0 + 0.57, vx: 2, vy: 0 }; // middle of the first cell edge, clear of junctions
  } else {
    t.ball = { x: w.x0 + 0.57, y: w.y0 - MAZE.ballR - 0.05, vx: 0, vy: 2 };
  }
  const save = { ...t.ball };
  g.begin(0);
  // the wrong player pushes
  if (horiz) g.input('a', { k: 'mx', a: 1 }, 10);
  else g.input('a', { k: 'mx', a: 0 }, 10);
  g.tick(40);
  g.tick(80);
  const byPartner = g.dealMet({ predicate: 'maze_marked_wall', recipientId: 'b' }).met;
  // the recipient pushes (only the vertical player can push a horizontal wall)
  t.ball = { ...save };
  t.inH = 0;
  t.inV = 0;
  if (horiz) {
    // recipient b owns vertical; swap roles for the test
    t.ctrlH = ['b'];
    t.ctrlV = ['a'];
    t.roles.h = 'b';
    t.roles.v = 'a';
    g.input('b', { k: 'mx', a: 1 }, 90);
  } else g.input('b', { k: 'my', a: 1 }, 90);
  g.tick(120);
  g.tick(160);
  const byRecipient = g.dealMet({ predicate: 'maze_marked_wall', recipientId: 'b' }).met;
  console.log(`marked wall: partner push pays=${byPartner} (want false), recipient push pays=${byRecipient} (want true)`);
  if (byPartner || !byRecipient) process.exitCode = 1;
}
if (fails) process.exitCode = 1;
