// Game catalogue: titles, pacing, instruction cards and the secret-deal menu.
// Copy uses {star} for the featured contestant's name so the New Group flow
// can substitute any name.

export const GAME_IDS = ['race', 'signal', 'maze', 'pack', 'pass', 'custody', 'elevator', 'stack', 'arena', 'trust'];
/** The closing twist after the arena (host can switch it off). */
export const FINALE = 'trust';
/** What the star can say after losing a round. Fixed list: shown to everyone. */
// Brennan's excuses when he loses a round: two that fit the game, two classics,
// different every round. The server accepts any line from any list.
export const EXCUSES_BY_GAME = {
  any: ['LAG.', 'MERCURY IS IN RETROGRADE.', 'MY THUMB SLIPPED.', 'THE SUN WAS IN MY EYES.', 'MY PHONE IS ON 3%.', 'I WAS DISTRACTED BY MY OWN GREATNESS.', 'I WASN’T EVEN TRYING.', 'THE CONTROLS ARE BACKWARDS. FOR ME ONLY.'],
  race: ['MY SHOELACE HAS A SHOELACE.', 'I WAS SAVING MY LEGS FOR CHRISTMAS.', 'THE HURDLES WERE RIGGED.'],
  signal: ['PURPLE IS JUST BLUE WITH ATTITUDE.', 'MY PARTNER SHOUTS IN CURSIVE.', 'I’M COLORBLIND. EMOTIONALLY.'],
  maze: ['THE BALL HAS A MIND OF ITS OWN.', 'I WAS STEERING THE OTHER WAY ON PURPOSE.', 'THE HOLES MOVED.'],
  pack: ['THE TENT WANTED TO BE FREE.', 'I PACKED FOR VIBES.', 'WHO PACKS A TENT ANYWAY?'],
  pass: ['IT WAS HOT. LITERALLY.', 'I HAVE BUTTER FINGERS. ALLEGEDLY.', 'I WAS HOLDING IT FOR A FRIEND.'],
  custody: ['MY THUMB UNIONIZED.', 'THE GATE STARTED IT.', 'I WAS TESTING THE GATE.'],
  elevator: ['I HAVE A FEAR OF FLOORS.', 'GRAVITY IS A HATER.', 'THE LUGGAGE WAS HEAVY. EMOTIONALLY.'],
  stack: ['THE VASE STARTED IT.', 'THAT TOWER WAS MODERN ART.', 'I BUILT IT SIDEWAYS ON PURPOSE.'],
  arena: ['I LET THEM WIN. IT’S CHRISTMAS.', 'FIVE AGAINST ONE IS RUDE.', 'I WAS SAVING MY GOOD MOVES.'],
};
export const EXCUSES = [...new Set(Object.values(EXCUSES_BY_GAME).flat())];
/** Four excuses for this round: two for the game, two classics, rotating by round. */
export function excusesFor(game, round = 0) {
  const g = EXCUSES_BY_GAME[game] || [];
  const a = EXCUSES_BY_GAME.any;
  const pickN = (list, n, off) => Array.from({ length: Math.min(n, list.length) }, (_, i) => list[(off + i) % list.length]);
  return [...pickN(g, 2, round), ...pickN(a, g.length ? 2 : 4, round * 3)];
}
// Later matches draw four of these, then the arena.
export const REGULAR_GAMES = ['race', 'signal', 'maze', 'pack', 'pass', 'custody', 'elevator', 'stack'];
export const FIRST_MATCH_ORDER = ['race', 'signal', 'maze', 'pack', 'arena'];

// Kept tight on purpose: playtesters felt the gaps between games ("okay, what's next?").
export const PHASE_TIMES = {
  intro: 5, // the next-game reveal
  howto: 16, // max; ends early when everyone is ready
  pairing: 10,
  booth: 8,
  producer: 12,
  offer: 10,
  reveal: 3.6,
  countdown: 3.2,
  results: 12,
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
      role: 'Watcher or Tapper. You switch every round.',
      goal: 'Watcher memorizes the colors and shouts them. Tapper taps them in order.',
      phone: [
        { icon: 'eye', text: 'Watcher: watch, then SHOUT' },
        { icon: 'tap', text: 'Tapper: tap what they shout' },
      ],
      pc: [
        { icon: 'eye', text: 'Watcher: watch, then SHOUT' },
        { icon: 'mouse', text: 'Tapper: click what they shout' },
      ],
      penalty: 'A wrong button freezes your pad for a moment.',
      scoring: 'Teams ranked on correct steps, mistakes and time.',
    },
    deal: {
      offers: [
        { tier: 1, cost: 1, reward: 300, text: 'Press ONE wrong button while you are the Tapper.', short: 'ONE WRONG BUTTON', predicate: 'signal_wrong_press', flavor: 'Your partner has been informed that you are dependable.' },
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
        { icon: 'tilt', text: 'Whoever has the tilt holds ◀ ▶' },
      ],
      pc: [
        { icon: 'mouse', text: 'Click and drag to carry' },
        { icon: 'flick', text: 'Fling to shove' },
        { icon: 'dial', text: 'Whoever has the tilt holds ◀ ▶ (Q / E)' },
      ],
      penalty: 'Anything that falls out a side hole is gone (−60).',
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
  custody: {
    id: 'custody',
    title: 'Button Custody',
    short: 'Custody',
    number: 7,
    pairing: true,
    pairPrompt: 'Pick someone to hold your life in their hands. Literally, a button.',
    duration: 50,
    howto: {
      role: 'One of you runs. The other holds the button that keeps the gates up. Then you swap.',
      goal: 'Get the runner to the end of the lane. Talk to each other.',
      phone: [
        { icon: 'press', text: 'Runner: hold RUN to move' },
        { icon: 'press', text: 'Keeper: hold HOLD to lift the gates' },
      ],
      pc: [
        { icon: 'key', key: '→ / D', text: 'Runner: hold to run' },
        { icon: 'key', key: 'Space', text: 'Keeper: hold to lift the gates' },
      ],
      penalty: 'Grip runs out if you hold too long. A gate that drops on the runner flattens them.',
      scoring: 'Teams ranked on how far they got, then how fast.',
    },
    deal: {
      offers: [
        { tier: 1, cost: 1, reward: 300, text: 'Let go of the button while your partner is under a gate.', short: 'DROP THE GATE', predicate: 'custody_drop', flavor: 'Your partner has been told you have an excellent grip.' },
      ],
    },
  },
  elevator: {
    id: 'elevator',
    title: 'Elevator Pitch',
    short: 'Elevator',
    number: 8,
    pairing: true,
    pairPrompt: 'Pick someone to share a very small elevator with.',
    duration: 60,
    howto: {
      role: 'You share ONE wobbly elevator platform. Each of you owns a coloured corner.',
      goal: 'Keep it level and it rises. Luggage keeps dropping in.',
      phone: [
        { icon: 'hold', text: 'Hold to grab, drag to move luggage' },
        { icon: 'flick', text: 'Flick to shove' },
      ],
      pc: [
        { icon: 'mouse', text: 'Click and drag to move luggage' },
        { icon: 'flick', text: 'Fling to shove' },
      ],
      penalty: 'Tip past the red line and the car stalls. Anything that goes over the end rails falls down the shaft and costs a floor.',
      scoring: 'Teams ranked on floors climbed, then luggage kept. The golden suitcase pays +300 to whoever owns the corner it ends in.',
    },
    deal: {
      offers: [
        { tier: 1, cost: 1, reward: 300, text: 'Push a bag off the edge yourself. Let go of it and watch it fall.', short: 'LOSE SOME LUGGAGE', predicate: 'elevator_shove', flavor: 'Your partner thinks you are a careful packer.' },
      ],
    },
  },
  stack: {
    id: 'stack',
    title: 'Stack Your Alibi',
    short: 'Alibi',
    number: 9,
    pairing: true,
    pairPrompt: 'Pick someone to build an alibi with. You will each have your own reasons.',
    duration: 52,
    howto: {
      role: 'You share ONE pile of awkward props. You each have a SECRET alibi.',
      goal: 'Stack the tallest tower on the plinth. Your secret alibi pays you extra.',
      phone: [
        { icon: 'hold', text: 'Hold to grab, drag to carry' },
        { icon: 'tap', text: '↺ ↻ turns it' },
        { icon: 'flick', text: 'Flick to shove' },
      ],
      pc: [
        { icon: 'mouse', text: 'Click and drag to carry' },
        { icon: 'key', key: 'Q / E', text: 'Turn what you are holding' },
        { icon: 'flick', text: 'Fling to shove' },
      ],
      penalty: 'At the buzzer every hand lets go. Only what still stands two seconds later counts.',
      scoring: 'Teams ranked on tower height. A secret alibi that holds: +200 for you.',
    },
    deal: {
      offers: [
        { tier: 1, cost: 1, reward: 300, text: 'Break the expensive vase. Fling it hard. It has to be your hands.', short: 'BREAK THE VASE', predicate: 'stack_vase', flavor: 'The vase is insured. Your partner is not.' },
      ],
    },
  },
  trust: {
    id: 'trust',
    title: 'The Trust Account',
    short: 'Trust',
    number: 0,
    finale: true,
    pairing: false,
    duration: 40,
    howto: {
      role: '{star} picks one person and puts a quarter of their points in the Trust Account.',
      goal: 'That person secretly chooses HELP or STEAL. {star} secretly chooses TRUST or PROTECT. Everyone else guesses.',
      phone: [
        { icon: 'tap', text: 'Tap your choice' },
        { icon: 'tap', text: 'Then LOCK IT IN' },
      ],
      pc: [
        { icon: 'mouse', text: 'Click your choice, then LOCK IT IN' },
        { icon: 'key', key: '1 / 2', text: 'Or choose with the keyboard, Enter to lock' },
      ],
      penalty: 'No choice in time counts as HELP, and {star} PROTECTS.',
      scoring: 'Trust + Help splits a bonus. Trust + Steal: the partner takes the stake. Guess right: +100.',
    },
    deal: null,
  },
  pass: {
    id: 'pass',
    title: 'Pass the Problem',
    short: 'Pass',
    number: 6,
    pairing: false,
    duration: 45,
    howto: {
      role: 'Everybody stands in a circle.',
      goal: 'Don’t be holding the problem when it goes off.',
      phone: [
        { icon: 'tap', text: 'Tap a name to throw it on' },
        { icon: 'tap', text: 'Or tap CATCH to hold it while you choose' },
      ],
      pc: [
        { icon: 'mouse', text: 'Click a name, or press its number, to throw' },
        { icon: 'key', key: 'Space', text: 'Catch and hold while you choose' },
      ],
      penalty: 'Too slow to react and you fumble it. If it bursts in the air, the thrower takes the blame.',
      scoring: 'Fewest times stuck holding it wins. Ties go to whoever held it least.',
    },
    deal: {
      rival: 'above',
      offers: [
        { tier: 1, cost: 1, reward: 300, text: 'Throw the problem to {rival} three times.', short: 'AIM AT {RIVAL}', predicate: 'pass_to_rival', flavor: '{rival} is one spot above you on the scoreboard.' },
      ],
    },
  },
};

export function sub(text, vars) {
  if (!text) return '';
  return text.replace(/\{(\w+)\}/g, (m, k) => {
    if (k === 'STAR') return (vars.star || 'Brennan').toUpperCase();
    if (vars[k] != null) return vars[k];
    // {PARTNER} -> the uppercased value of {partner}
    const low = vars[k.toLowerCase()];
    if (k === k.toUpperCase() && low != null) return String(low).toUpperCase();
    return m;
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
    'Nobody asked for this pairing. That’s the point.',
    'Consider it a team-building exercise.',
    'Hug it out. On camera.',
    'I paid good money for this awkwardness.',
    'Think of it as couples therapy.',
    'One of you is the weak link. Find out which.',
    'The audience voted. (There was no vote.)',
    'Fight later. Win now.',
    'You’ll thank me. You won’t, but still.',
    'Ratings, baby.',
  ],
};

/** Canned heckles the room can throw at the star while they're in the producer booth. */
export const HECKLES = ['WE SEE YOU, {STAR}.', 'PICK ME! I’M CHEAP!', 'NO FUNNY BUSINESS!', 'HURRY UP, PRODUCER!', 'I KNOW WHAT YOU DID.', 'THE AUDIENCE IS WATCHING.'];

/** The four booth lines offered this round, as indexes into PRODUCER.forceLines. */
export function forceWindow(round) {
  const n = PRODUCER.forceLines.length;
  return [0, 1, 2, 3].map((k) => (((round | 0) * 4 + k) % n + n) % n);
}
