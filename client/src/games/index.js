import { RaceClient, racePractice } from './race.js';

const CLIENTS = {
  race: RaceClient,
};

const PRACTICE = {
  race: racePractice,
};

export function createGameClient(id, app) {
  const C = CLIENTS[id];
  if (!C) throw new Error(`no client for ${id}`);
  return new C(app);
}

export function practiceFor(id, app) {
  return PRACTICE[id] ? PRACTICE[id](app) : null;
}
