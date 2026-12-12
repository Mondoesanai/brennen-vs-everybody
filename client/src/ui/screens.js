import { bootScreen, homeScreen, joinScreen } from './screens-entry.js';
import { lobbyScreen } from './screens-lobby.js';
import { tvHomeScreen, tvLobbyScreen, tvHowtoScreen, tvWaitScreen, tvPlayScreen } from './screens-tv.js';
import {
  introScreen,
  howtoScreen,
  pairingScreen,
  producerScreen,
  offerScreen,
  revealScreen,
  playScreen,
  resultsScreen,
  giftScreen,
  boothScreen,
  finalScreen,
  waitingScreen,
} from './screens-match.js';

export const SCREENS = {
  boot: bootScreen,
  home: homeScreen,
  join: joinScreen,
  lobby: lobbyScreen,
  intro: introScreen,
  howto: howtoScreen,
  pairing: pairingScreen,
  producer: producerScreen,
  offer: offerScreen,
  reveal: revealScreen,
  play: playScreen,
  equip: (app) => app.game?.equipScreen?.() || playScreen(app),
  results: resultsScreen,
  gift: giftScreen,
  booth: boothScreen,
  final: finalScreen,
  waiting: waitingScreen,
  tvHome: tvHomeScreen,
  tvLobby: tvLobbyScreen,
  tvHowto: tvHowtoScreen,
  tvWait: tvWaitScreen,
  tvPlay: tvPlayScreen,
};
