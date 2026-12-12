// Game catalogue: titles, pacing, instruction cards and the secret-deal menu.
// Copy uses {star} for the featured contestant's name so the New Group flow
// can substitute any name.

export const GAME_IDS = ['race', 'signal', 'maze', 'pack', 'arena'];
export const FIRST_MATCH_ORDER = ['race', 'signal', 'maze', 'pack', 'arena'];

export const PHASE_TIMES = {
  intro: 3.2,
  howto: 22, // max; ends early when everyone is ready
  pairing: 14,
  booth: 9,
  producer: 9,
  offer: 7,
  reveal: 2.6,
  countdown: 3.2,
  results: 16,
  gift: 60, // max; star (or host) continues
  equip: 32,
  final: 0, // stays until host acts
};
export const EXTENDED_FACTOR = 1.6; // applied to reading/decision phases only

export const GAMES = {
  race: {
    id: 'race',
    title: 'Pick Someone Fast',
    short: 'Race',
    number: 1,
    pairing: true,
    pairPrompt: 'Choose someone who will help you get ahead.',
    reveal: 'GOOD CHOICE. NOW BEAT THEM.',
    duration: 42,
    howto: {
      role: 'You are a runner.',
      goal: 'Get to the finish line first.',
      phone: [
        { icon: 'tap', text: 'Tap fast to run' },
        { icon: 'swipeUp', text: 'Swipe up to jump' },
        { icon: 'swipeDown', text: 'Swipe down to duck' },
      ],
      pc: [
        { icon: 'key', key: 'Space', text: 'Mash to run' },
        { icon: 'key', key: 'W / ↑', text: 'Jump' },
        { icon: 'key', key: 'S / ↓', text: 'Duck' },
      ],
      penalty: 'Hitting a barrier stops you for a second.',
      scoring: 'Ranked on finish order. 1,000 for first.',
    },
    deal: {
      offers: [
        { tier: 1, cost: 1, reward: 300, text: 'Finish behind {rival}.', short: 'THROW THE RACE', predicate: 'race_behind_rival' },
      ],
    },
  },
  signal: {
    id: 'signal',
    title: 'Signal Lost',
    short: 'Signal',
    number: 2,
    pairing: true,
    pairPrompt: 'Pick a partner you can talk to under pressure.',
    duration: 62,
    howto: {
      role: 'Instructor or Executor. You switch.',
      goal: 'Instructor memorizes the colors. Executor taps them in order.',
      phone: [
        { icon: 'eye', text: 'Instructor: watch, then talk' },
        { icon: 'tap', text: 'Executor: tap the moving buttons' },
      ],
      pc: [
        { icon: 'eye', text: 'Instructor: watch, then talk' },
        { icon: 'mouse', text: 'Executor: click the moving buttons' },
      ],
      penalty: 'A wrong button freezes your pad for a moment.',
      scoring: 'Teams ranked on correct steps, mistakes and time.',
    },
    deal: {
      offers: [
        { tier: 1, cost: 1, reward: 300, text: 'Press ONE wrong button while you are the Executor.', short: 'ONE WRONG BUTTON', predicate: 'signal_wrong_press', flavor: 'Your partner has been informed that you are dependable.' },
      ],
    },
  },
  maze: {
    id: 'maze',
    title: 'Two People, One Brain',
    short: 'Maze',
    number: 3,
    pairing: true,
    pairPrompt: 'Pick someone whose brain you would like to share.',
    duration: 52,
    howto: {
      role: 'You each control ONE direction of the same ball.',
      goal: 'Roll through the checkpoints to the exit.',
      phone: [
        { icon: 'dragX', text: 'Left / right player: drag sideways' },
        { icon: 'dragY', text: 'Up / down player: drag up and down' },
      ],
      pc: [
        { icon: 'key', key: 'A D / ← →', text: 'Left / right player' },
        { icon: 'key', key: 'W S / ↑ ↓', text: 'Up / down player' },
      ],
      penalty: 'Fall in a hole and you restart at the last checkpoint.',
      scoring: 'Teams ranked on progress, then time.',
    },
    deal: {
      offers: [
        { tier: 1, cost: 1, reward: 300, text: 'Bump the ball into the wall marked on YOUR screen.', short: 'HIT THE MARKED WALL', predicate: 'maze_marked_wall', flavor: 'Only you can see the mark.' },
      ],
    },
  },
  pack: {
    id: 'pack',
    title: 'Pack for Disaster',
    short: 'Packing',
    number: 4,
    pairing: true,
    pairPrompt: 'Pick someone to pack a suitcase with. Choose carefully.',
    duration: 60,
    howto: {
      role: 'You share ONE pile with your partner.',
      goal: 'Pack the useful stuff into the suitcase.',
      phone: [
        { icon: 'hold', text: 'Hold to grab, drag to carry' },
        { icon: 'flick', text: 'Flick to shove' },
        { icon: 'tilt', text: 'Tilt Captain tilts the phone' },
      ],
      pc: [
        { icon: 'mouse', text: 'Click and drag to carry' },
        { icon: 'flick', text: 'Fling to shove' },
        { icon: 'dial', text: 'Tilt Captain turns the dial (Q / E)' },
      ],
      penalty: 'Anything that drops down a side chute is gone.',
      scoring: 'Useful items score. Junk takes space. Teams ranked.',
    },
    deal: {
      offers: [
        { tier: 2, cost: 2, reward: 400, text: "Pack {star}'s giant portrait yourself.", short: "{STAR}'S PORTRAIT MAKES THE TRIP", predicate: 'pack_portrait' },
      ],
    },
  },
  arena: {
    id: 'arena',
    title: 'Anything Goes Arena',
    short: 'Arena',
    number: 5,
    pairing: false,
    duration: 60,
    howto: {
      role: 'Everybody versus {star}.',
      goal: 'Knock out {star} before the clock runs out.',
      phone: [
        { icon: 'stick', text: 'Left thumb: move' },
        { icon: 'tap', text: 'Right thumb: use your item' },
      ],
      pc: [
        { icon: 'key', key: 'WASD', text: 'Move' },
        { icon: 'key', key: 'Space', text: 'Use your item' },
      ],
      penalty: 'Get knocked out and you are back in a few seconds.',
      scoring: 'Damage, assists and the final hit all score.',
    },
    deal: null,
  },
};

export function sub(text, vars) {
  if (!text) return '';
  return text.replace(/\{(\w+)\}/g, (m, k) => {
    if (k === 'STAR') return (vars.star || 'Brennan').toUpperCase();
    return vars[k] ?? m;
  });
}

// Signal Lost palette: distinct hues plus a symbol and number per color so the
// sequence reads without relying on color alone.
export const SIGNAL_COLORS = [
  { id: 0, name: 'Coral', hex: '#FF5A4E', ink: '#3A0B07', symbol: 'heart', n: 1 },
  { id: 1, name: 'Sun', hex: '#FFC93C', ink: '#4A3100', symbol: 'star', n: 2 },
  { id: 2, name: 'Lime', hex: '#8BE04E', ink: '#163300', symbol: 'triangle', n: 3 },
  { id: 3, name: 'Sky', hex: '#3FB6FF', ink: '#002A47', symbol: 'square', n: 4 },
  { id: 4, name: 'Grape', hex: '#A764FF', ink: '#24004F', symbol: 'diamond', n: 5 },
  { id: 5, name: 'Ink', hex: '#17142B', ink: '#FFFFFF', symbol: 'cross', n: 6 },
];

export const PRODUCER = {
  startTokens: 3,
  forcePairCost: 1,
  chooseGameCost: 1,
  forceLines: [
    'You two need bonding time.',
    'The producers want to see this.',
    'Nobody asked for this pairing. That is the point.',
    'Consider it a team-building exercise.',
  ],
};
