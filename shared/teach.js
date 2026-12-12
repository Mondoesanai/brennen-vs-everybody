// How each game is taught, in as few words as possible.
//
// verb  - the one giant line on the instruction card (what you DO).
// phone - one short line for touch players.  pc - the same for keyboard/mouse.
// win   - how you win, one line.
// star  - optional: the star's own verb/phone/pc/win when his job is different.
// jobs  - shown huge during the 3-2-1 so nobody starts a game confused.
//         Keyed by the role the game client reports from job(); 'all' is the default.
//         {partner} and {star} are filled in on the device.

export const TEACH = {
  race: {
    verb: 'TAP TO RUN!',
    phone: 'Tap the big red button to run. Hit JUMP and DUCK in time.',
    pc: 'Mash SPACE to run. W or ↑ jumps, S or ↓ ducks.',
    win: 'First to the finish wins.',
    jobs: {
      all: { big: 'TAP TAP TAP!', phone: 'JUMP and DUCK buttons on the sides', pc: 'SPACE run · W/↑ jump · S/↓ duck' },
    },
  },
  signal: {
    verb: 'ONE WATCHES. ONE TAPS.',
    phone: 'Watcher sees colors, SHOUTS them. Tapper taps them. Swap!',
    pc: 'Watcher sees colors, SHOUTS them. Tapper clicks them (or keys 1-6). Swap!',
    win: 'Most colors right wins.',
    jobs: {
      instructor: { big: 'REMEMBER THE COLORS!', phone: 'Then SHOUT them to {partner}. Loud.', pc: 'Then SHOUT them to {partner}. Loud.' },
      executor: { big: 'YOU’RE THE TAPPER!', phone: '{watcher} memorizes, then shouts. You tap.', pc: '{watcher} memorizes, then shouts. Click (or 1-6).' },
      solo: { big: 'WATCH, THEN TAP!', phone: 'Remember the colors, then tap them', pc: 'Remember the colors, then click them (or 1-6)' },
      all: { big: 'WATCH. SHOUT. TAP.', phone: 'Help your partner', pc: 'Help your partner' },
    },
  },
  maze: {
    verb: 'STEER TOGETHER',
    phone: 'Split the steering: one does ← →, one does ↑ ↓. Talk!',
    pc: 'Split the steering: one does ← →, one does ↑ ↓. Talk!',
    win: 'Get the ball to the flag first. Fall in a hole: back to the last checkpoint.',
    jobs: {
      x: { big: 'YOU STEER ← →', phone: '{partner} does ↑ ↓. Talk!', pc: 'A / D or ← →. {partner} does ↑ ↓.' },
      y: { big: 'YOU STEER ↑ ↓', phone: '{partner} does ← →. Talk!', pc: 'W / S or ↑ ↓. {partner} does ← →.' },
      brake: { big: 'YOU WORK THE BRAKE', phone: 'Hold to stop the ball', pc: 'Hold SPACE to stop the ball' },
      gates: { big: 'YOU WORK THE GATES', phone: 'Tap OPEN GATES. Hold BRAKE to stop. {partner} steer.', pc: 'SPACE opens gates. Hold SHIFT to brake. {partner} steer.' },
      all: { big: 'STEER TOGETHER', phone: 'Talk!', pc: 'Talk!' },
    },
  },
  pack: {
    verb: 'PACK THE BAG!',
    phone: 'Drag the green-tag stuff into the suitcase. Don’t let it fall out the sides!',
    pc: 'Click and drag the green-tag stuff into the suitcase. Don’t let it fall out the sides!',
    win: 'Most points in the bag wins. Anything out a side hole: −60.',
    jobs: {
      captain: { big: 'YOU TILT THE ROOM!', phone: 'Hold ◀ ▶ to tilt. Keep packing too!', pc: 'Hold Q / E to tilt. R levels it.' },
      all: { big: 'PACK THE BAG!', phone: 'Drag green-tag stuff into the suitcase', pc: 'Click + drag green-tag stuff into the suitcase' },
    },
  },
  arena: {
    verb: 'GET {STAR}!',
    phone: 'Left thumb walks. Hold the big button to hit.',
    pc: 'WASD walks. Hold SPACE to hit.',
    win: 'Hit {star} the most. The final hit pays big.',
    star: {
      verb: 'SURVIVE!',
      phone: 'Everybody’s coming for you. Left thumb runs. Hold the big button to hit back.',
      pc: 'Everybody’s coming for you. WASD runs. Hold SPACE to hit back.',
      win: 'Last until the buzzer for the big bonus. Every bonk you land pays.',
    },
    jobs: {
      star: { big: 'SURVIVE!', phone: 'Run! Bonk them back!', pc: 'Run! Bonk them back!' },
      all: { big: 'GET {STAR}!', phone: 'Walk up · hold the big button', pc: 'WASD walk up · hold SPACE' },
    },
  },
  pass: {
    verb: 'DON’T HOLD THE PROBLEM',
    phone: 'It lands on you? Tap a name to throw it away before it bursts!',
    pc: 'It lands on you? Click a name (or press its number) to throw it away.',
    win: 'Get stuck holding it the fewest times.',
    jobs: {
      all: { big: 'THROW IT AWAY!', phone: 'Tap a name, fast', pc: 'Click a name or press its number' },
    },
  },
  custody: {
    verb: 'RUN. HOLD. SWAP.',
    phone: 'Runner holds RUN. Partner holds HOLD to keep the gates up. Let go = SPLAT.',
    pc: 'Runner holds → . Partner holds SPACE to lift the gates. Let go = SPLAT.',
    win: 'Farthest team wins. You swap halfway.',
    jobs: {
      runner: { big: 'THUMB ON RUN!', phone: 'Keep it pressed. Go when the gate is UP', pc: 'Hold → when the gate is UP' },
      keeper: { big: 'HOLD THE GATE UP!', phone: 'Hold while {partner} is under. GRIP runs out, so rest between.', pc: 'Hold SPACE while {partner} is under. GRIP runs out, so rest between.' },
      all: { big: 'RUN. HOLD. SWAP.', phone: 'Talk to each other', pc: 'Talk to each other' },
    },
  },
  elevator: {
    verb: 'KEEP IT LEVEL',
    phone: 'Drag bags to balance the elevator. Level = going up!',
    pc: 'Drag bags to balance the elevator. Level = going up!',
    win: 'Highest floor wins. The gold suitcase in YOUR corner: +300.',
    jobs: {
      all: { big: 'BALANCE IT!', phone: 'Drag bags to the high side', pc: 'Drag bags to the high side' },
    },
  },
  stack: {
    verb: 'STACK IT TALL',
    phone: 'Drag props onto EXHIBIT A. ↺ ↻ turns them. Shh, you have a secret alibi.',
    pc: 'Drag props onto EXHIBIT A. Q / E turns them. Shh, you have a secret alibi.',
    win: 'Tallest tower wins. Your secret alibi pays extra.',
    jobs: {
      all: { big: 'BUILD IT UP!', phone: 'Check your secret alibi', pc: 'Check your secret alibi' },
    },
  },
  trust: {
    verb: 'HELP OR STEAL?',
    phone: '{star} picks one friend. Both choose in secret.',
    pc: '{star} picks one friend. Both choose in secret.',
    win: 'Not picked? Guess if they steal. Right = +100.',
    star: {
      verb: 'WHO DO YOU TRUST?',
      phone: 'Pick one friend. They secretly help you… or rob you.',
      pc: 'Pick one friend. They secretly help you… or rob you.',
      win: 'Trust pays big… unless they steal. Protect plays it safe.',
    },
    jobs: {
      star: { big: 'PICK WHO YOU TRUST', phone: 'Then trust them… or protect your points', pc: 'Then trust them… or protect your points' },
      all: { big: 'YELL “PICK ME!”', phone: 'Picked? Help or steal. Not picked? Guess.', pc: 'Picked? Help or steal. Not picked? Guess.' },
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
