import { RaceGame } from './race.js';
import { SignalGame } from './signal.js';
import { MazeGame } from './maze.js';
import { PackGame } from './pack.js';
import { ArenaGame } from './arena.js';
import { PassGame } from './pass.js';
import { TrustGame } from './trust.js';
import { CustodyGame } from './custody.js';
import { ElevatorGame } from './elevator.js';
import { StackGame } from './stack.js';

const REGISTRY = {
  race: RaceGame,
  signal: SignalGame,
  maze: MazeGame,
  pack: PackGame,
  arena: ArenaGame,
  pass: PassGame,
  trust: TrustGame,
  custody: CustodyGame,
  elevator: ElevatorGame,
  stack: StackGame,
};

// Games that are fully implemented. Matches only schedule these, so the
// running build is always playable end to end while the rest are built.
export const AVAILABLE = Object.keys(REGISTRY);

export function createGame(id, room, opts) {
  const G = REGISTRY[id];
  if (!G) throw new Error(`unknown game ${id}`);
  return new G(room, opts);
}
