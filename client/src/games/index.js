import { RaceClient, racePractice } from './race.js';
import { SignalClient, signalPractice } from './signal.js';
import { MazeClient, mazePractice } from './maze.js';
import { PackClient, packPractice } from './pack.js';
import { ArenaClient, arenaPractice } from './arena.js';
import { PassClient, passPractice } from './pass.js';
import { TrustClient, trustPractice } from './trust.js';
import { CustodyClient, custodyPractice } from './custody.js';
import { ElevatorClient, elevatorPractice } from './elevator.js';
import { StackClient, stackPractice } from './stack.js';

const CLIENTS = {
  race: RaceClient,
  signal: SignalClient,
  maze: MazeClient,
  pack: PackClient,
  arena: ArenaClient,
  pass: PassClient,
  trust: TrustClient,
  custody: CustodyClient,
  elevator: ElevatorClient,
  stack: StackClient,
};

const PRACTICE = {
  race: racePractice,
  signal: signalPractice,
  maze: mazePractice,
  pack: packPractice,
  arena: arenaPractice,
  pass: passPractice,
  trust: trustPractice,
  custody: custodyPractice,
  elevator: elevatorPractice,
  stack: stackPractice,
};

export function createGameClient(id, app) {
  const C = CLIENTS[id];
  if (!C) throw new Error(`no client for ${id}`);
  return new C(app);
}

export function practiceFor(id, app) {
  return PRACTICE[id] ? PRACTICE[id](app) : null;
}
