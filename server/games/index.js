import { RaceGame } from './race.js';
import { SignalGame } from './signal.js';
import { MazeGame } from './maze.js';
import { PackGame } from './pack.js';

const REGISTRY = {
  race: RaceGame,
  signal: SignalGame,
  maze: MazeGame,
  pack: PackGame,
};

// Games that are fully implemented. Matches only schedule these, so the
// running build is always playable end to end while the rest are built.
export const AVAILABLE = Object.keys(REGISTRY);

export function createGame(id, room, opts) {
  const G = REGISTRY[id];
  if (!G) throw new Error(`unknown game ${id}`);
  return new G(room, opts);
}
