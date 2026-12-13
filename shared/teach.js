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
    phone: 'Tap the big button fast to run. Use the side buttons to jump and duck.',
    pc: 'Mash SPACE to run. ↑ jumps, ↓ ducks.',
    win: 'First to the finish wins.',
    jobs: {
      all: { big: 'TAP FAST!', phone: 'Side buttons: jump and duck', pc: 'SPACE run · ↑ jump · ↓ duck' },
    },
  },
  signal: {
    verb: 'MEMORY TEAM',
    phone: 'One of you sees colors and yells them out. The other taps them. Then you switch.',
    pc: 'One of you sees colors and yells them out. The other clicks them. Then you switch.',
    win: 'Most colors right wins.',
    jobs: {
      instructor: { big: 'YELL THE COLORS!', phone: 'Remember them, then yell them to {partner}', pc: 'Remember them, then yell them to {partner}' },
      executor: { big: 'TAP WHAT THEY YELL!', phone: 'Listen to {watcher}, then tap those colors', pc: 'Listen to {watcher}, then click them (or 1-6)' },
      solo: { big: 'WATCH, THEN TAP!', phone: 'Remember the colors, then tap them', pc: 'Remember the colors, then click them (or 1-6)' },
      all: { big: 'YELL. TAP. SWITCH.', phone: 'Work with your partner', pc: 'Work with your partner' },
    },
  },
  maze: {
    verb: 'ROLL IT TOGETHER',
    phone: 'You and a partner steer one ball. One does left and right, one does up and down. Talk!',
    pc: 'You and a partner steer one ball. One does left and right, one does up and down. Talk!',
    win: 'First team to get the ball to the flag wins.',
    jobs: {
      x: { big: 'YOU DO ← →', phone: '{partner} does ↑ ↓. Talk!', pc: 'A / D or ← →. {partner} does ↑ ↓.' },
      y: { big: 'YOU DO ↑ ↓', phone: '{partner} does ← →. Talk!', pc: 'W / S or ↑ ↓. {partner} does ← →.' },
      brake: { big: 'YOU WORK THE BRAKE', phone: 'Hold to stop the ball', pc: 'Hold SPACE to stop the ball' },
      gates: { big: 'YOU WORK THE GATES', phone: 'Tap OPEN GATES. Hold BRAKE to stop. {partner} steer.', pc: 'SPACE opens gates. Hold SHIFT to brake. {partner} steer.' },
      all: { big: 'ROLL IT TOGETHER', phone: 'Talk!', pc: 'Talk!' },
    },
  },
  pack: {
    verb: 'PACK THE BAG!',
    phone: 'Drag the stuff with a green tag into the suitcase. Don’t let it fall out.',
    pc: 'Drag the stuff with a green tag into the suitcase. Don’t let it fall out.',
    win: 'Most stuff in the bag wins.',
    jobs: {
      captain: { big: 'YOU TILT THE ROOM!', phone: 'Hold ◀ ▶ to tilt. Pack too!', pc: 'Q / E tilts. R levels it.' },
      all: { big: 'DRAG IT IN THE BAG!', phone: 'Green tags only', pc: 'Green tags only' },
    },
  },
  arena: {
    verb: 'GET {STAR}!',
    phone: 'Move with your left thumb. Hold the big button to attack {star}.',
    pc: 'WASD to move. Hold SPACE to attack {star}.',
    win: 'Hit {star} the most. The last hit gets a bonus.',
    star: {
      verb: 'SURVIVE!',
      phone: 'Everyone is after you. Run with your left thumb. Hold the big button to hit back.',
      pc: 'Everyone is after you. WASD runs. Hold SPACE to hit back.',
      win: 'Stay alive until the timer runs out.',
    },
    jobs: {
      star: { big: 'SURVIVE!', phone: 'Run! Hit them back!', pc: 'Run! Hit them back!' },
      all: { big: 'GET {STAR}!', phone: 'Walk up · hold the big button', pc: 'WASD walk up · hold SPACE' },
    },
  },
  pass: {
    verb: 'HOT POTATO!',
    phone: 'If it lands on you, tap a name to throw it. Don’t be holding it when it pops!',
    pc: 'If it lands on you, click a name to throw it. Don’t be holding it when it pops!',
    win: 'Get stuck with it the fewest times.',
    jobs: {
      all: { big: 'THROW IT AWAY!', phone: 'Tap a name, fast', pc: 'Click a name or press its number' },
    },
  },
  custody: {
    verb: 'RUNNER + GATE HOLDER',
    phone: 'One of you runs, one holds the gate up. Keep your button held. Then you switch.',
    pc: 'One of you runs (hold →), one holds the gate up (hold SPACE). Then you switch.',
    win: 'The team that gets farthest wins.',
    jobs: {
      runner: { big: 'HOLD RUN!', phone: 'Go when the gate is up', pc: 'Hold → when the gate is up' },
      keeper: { big: 'HOLD THE GATE!', phone: 'Hold it while {partner} is under. Let go to rest.', pc: 'Hold SPACE while {partner} is under. Let go to rest.' },
      all: { big: 'RUN + HOLD', phone: 'Talk to each other', pc: 'Talk to each other' },
    },
  },
  elevator: {
    verb: 'KEEP IT FLAT',
    phone: 'Drag bags so the elevator stays flat. Flat = it goes up!',
    pc: 'Drag bags so the elevator stays flat. Flat = it goes up!',
    win: 'Highest floor wins.',
    jobs: {
      all: { big: 'KEEP IT FLAT!', phone: 'Drag bags to the high side', pc: 'Drag bags to the high side' },
    },
  },
  stack: {
    verb: 'BUILD A TOWER',
    phone: 'Drag stuff onto the tower. ↺ ↻ turns it. Don’t knock it over!',
    pc: 'Drag stuff onto the tower. Q / E turns it. Don’t knock it over!',
    win: 'Tallest tower wins.',
    jobs: {
      all: { big: 'STACK IT!', phone: 'Don’t knock it over', pc: 'Don’t knock it over' },
    },
  },
  trust: {
    verb: 'HELP OR STEAL?',
    phone: '{star} picks one person. That person secretly helps {star}… or steals.',
    pc: '{star} picks one person. That person secretly helps {star}… or steals.',
    win: 'Not picked? Guess what they’ll do. Right guess = +100.',
    star: {
      verb: 'PICK SOMEONE TO TRUST',
      phone: 'They secretly help you… or steal from you.',
      pc: 'They secretly help you… or steal from you.',
      win: 'TRUST = big points if they help. PROTECT = safe.',
    },
    jobs: {
      star: { big: 'PICK SOMEONE', phone: 'Then TRUST them or PROTECT', pc: 'Then TRUST them or PROTECT' },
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
