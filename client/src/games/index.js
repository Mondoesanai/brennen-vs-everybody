import { RaceClient, racePractice } from './race.js';
import { SignalClient, signalPractice } from './signal.js';
import { MazeClient, mazePractice } from './maze.js';
import { PackClient, packPractice } from './pack.js';
import { ArenaClient, arenaPractice } from './arena.js';

const CLIENTS = {
  race: RaceClient,
  signal: SignalClient,
  maze: MazeClient,
  pack: PackClient,
  arena: ArenaClient,
};

const PRACTICE = {
  race: racePractice,
  signal: signalPractice,
  maze: mazePractice,
  pack: packPractice,
  arena: arenaPractice,
};

export function createGameClient(id, app) {
  const C = CLIENTS[id];
  if (!C) throw new Error(`no client for ${id}`);
  return new C(app);
}

export function practiceFor(id, app) {
  return PRACTICE[id] ? PRACTICE[id](app) : null;
}
