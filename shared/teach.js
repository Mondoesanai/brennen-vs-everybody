// How each game is taught, in as few words as possible.
//
// verb  - the one giant line on the instruction card (what you DO).
// phone - one short line for touch players.  pc - the same for keyboard/mouse.
// win   - how you win, one line.
// jobs  - shown huge during the 3-2-1 so nobody starts a game confused.
//         Keyed by the role the game client reports from job(); 'all' is the default.
//         {partner} and {star} are filled in on the device.

export const TEACH = {
  race: {
    verb: 'TAP TO RUN!',
    phone: 'Swipe ↑ to jump. Swipe ↓ to duck.',
    pc: 'Mash SPACE. ↑ jump · ↓ duck.',
    win: 'First to the finish wins.',
    jobs: {
      all: { big: 'TAP TAP TAP!', phone: 'Swipe ↑ jump · ↓ duck', pc: 'SPACE run · ↑ jump · ↓ duck' },
    },
  },
  signal: {
    verb: 'ONE WATCHES. ONE TAPS.',
    phone: 'The Watcher sees the colors and SHOUTS them. The Tapper taps what they hear.',
    pc: 'The Watcher sees the colors and SHOUTS them. The Tapper clicks what they hear.',
    win: 'Most colors right wins. You swap jobs halfway.',
    jobs: {
      instructor: { big: 'REMEMBER THE COLORS!', phone: 'Then shout them to {partner}', pc: 'Then shout them to {partner}' },
      executor: { big: 'LISTEN & TAP!', phone: 'Tap the colors {partner} shouts', pc: 'Click the colors {partner} shouts' },
      all: { big: 'WATCH. SHOUT. TAP.', phone: 'Help your partner', pc: 'Help your partner' },
    },
  },
  maze: {
    verb: 'STEER TOGETHER',
    phone: 'One of you steers ← →. The other steers ↑ ↓. Talk!',
    pc: 'One of you steers ← →. The other steers ↑ ↓. Talk!',
    win: 'Get the ball to the flag first.',
    jobs: {
      x: { big: 'YOU STEER ← →', phone: '{partner} does ↑ ↓. Talk!', pc: 'A / D or ← →. {partner} does ↑ ↓.' },
      y: { big: 'YOU STEER ↑ ↓', phone: '{partner} does ← →. Talk!', pc: 'W / S or ↑ ↓. {partner} does ← →.' },
      brake: { big: 'YOU WORK THE BRAKE', phone: 'Hold to stop the ball', pc: 'Hold SPACE to stop the ball' },
      all: { big: 'STEER TOGETHER', phone: 'Talk!', pc: 'Talk!' },
    },
  },
  pack: {
    verb: 'DRAG IT INTO THE BAG',
    phone: 'Drag the useful stuff into the suitcase. Don’t drop it down the sides!',
    pc: 'Drag the useful stuff into the suitcase. Don’t drop it down the sides!',
    win: 'Most useful stuff packed wins.',
    jobs: {
      captain: { big: 'DRAG IT IN!', phone: 'You’re Tilt Captain: tilt to shake the pile', pc: 'You’re Tilt Captain: Q / E tilts the pile' },
      all: { big: 'DRAG IT IN!', phone: 'Useful stuff = points', pc: 'Useful stuff = points' },
    },
  },
  arena: {
    verb: 'GET {STAR}!',
    phone: 'Left thumb moves. Big button attacks.',
    pc: 'WASD moves. SPACE attacks.',
    win: 'Hit {star} the most. The final hit pays big.',
    jobs: {
      star: { big: 'SURVIVE!', phone: 'Everyone is coming for you', pc: 'Everyone is coming for you' },
      all: { big: 'GET {STAR}!', phone: 'Move · smash the big button', pc: 'WASD move · SPACE attack' },
    },
  },
  pass: {
    verb: 'DON’T HOLD THE BOMB',
    phone: 'It lands on you? Tap a name to throw it away. Fast!',
    pc: 'It lands on you? Click a name (or press its number) to throw it away.',
    win: 'Fewest blow-ups wins.',
    jobs: {
      all: { big: 'THROW IT AWAY!', phone: 'Tap a name, fast', pc: 'Click a name or press its number' },
    },
  },
  custody: {
    verb: 'RUN. HOLD. SWAP.',
    phone: 'Runner holds RUN. Partner holds the button that lifts the gates. Let go = SPLAT.',
    pc: 'Runner holds → . Partner holds SPACE to lift the gates. Let go = SPLAT.',
    win: 'Farthest team wins. You swap halfway.',
    jobs: {
      runner: { big: 'HOLD RUN!', phone: 'Go when the gate is UP', pc: 'Hold → when the gate is UP' },
      keeper: { big: 'HOLD THE GATE UP!', phone: 'Let go on {partner} = SPLAT', pc: 'Hold SPACE. Let go on {partner} = SPLAT' },
      all: { big: 'RUN. HOLD. SWAP.', phone: 'Talk to each other', pc: 'Talk to each other' },
    },
  },
  elevator: {
    verb: 'KEEP IT LEVEL',
    phone: 'Drag bags to balance the elevator. Level = going up!',
    pc: 'Drag bags to balance the elevator. Level = going up!',
    win: 'Highest floor wins.',
    jobs: {
      all: { big: 'BALANCE IT!', phone: 'Drag bags to the high side', pc: 'Drag bags to the high side' },
    },
  },
  stack: {
    verb: 'STACK IT TALL',
    phone: 'Drag props onto the box. ↺ ↻ turns them. Shh, you have a secret goal.',
    pc: 'Drag props onto the box. Q / E turns them. Shh, you have a secret goal.',
    win: 'Tallest tower wins. Your secret goal pays extra.',
    jobs: {
      all: { big: 'BUILD IT UP!', phone: 'Check your secret goal', pc: 'Check your secret goal' },
    },
  },
  trust: {
    verb: 'TRUST OR BETRAY?',
    phone: '{star} picks someone. They secretly HELP or STEAL. {star} secretly TRUSTS or PROTECTS.',
    pc: '{star} picks someone. They secretly HELP or STEAL. {star} secretly TRUSTS or PROTECTS.',
    win: 'Everyone else: guess what happens. Right guess = +100.',
    jobs: {
      star: { big: 'PICK SOMEONE', phone: 'Who do you trust?', pc: 'Who do you trust?' },
      all: { big: 'TRUST OR BETRAY?', phone: 'Watch closely', pc: 'Watch closely' },
    },
  },
};

/** The job card for this device: {big, small}. role comes from the game client (or 'all'). */
export function jobFor(gameId, role, pc) {
  const t = TEACH[gameId];
  if (!t) return null;
  const j = t.jobs?.[role] || t.jobs?.all;
  if (!j) return { big: t.verb, small: pc ? t.pc : t.phone };
  return { big: j.big, small: pc ? j.pc : j.phone };
}
