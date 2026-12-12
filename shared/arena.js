// Anything Goes Arena — shared rules. A typed idea becomes an item BLUEPRINT:
// a validated, family-safe description (name, verb, look, palette) bound to
// one of a small set of supported BEHAVIOURS. The server derives every number
// that matters (damage, cooldown, range, crowd control) from the behaviour and
// a bounded profile, so a cosmetic name can never buy extra power.
//
// The same module runs on server and client: the server simulates, the client
// draws previews and effects from the same blueprint.

import { clamp } from './rng.js';

export const ARENA = {
  R: 8.4, // arena floor radius
  pillars: [
    { x: -3.7, y: 3.0, r: 0.78 },
    { x: 3.7, y: 3.0, r: 0.78 },
    { x: -3.7, y: -3.0, r: 0.78 },
    { x: 3.7, y: -3.0, r: 0.78 },
  ],
  pR: 0.42, // challenger body radius
  bossR: 0.8,
  speed: 4.7,
  bossSpeed: 4.25,
  boostSpeed: 7.6,
  boostMs: 1500,
  boostRecharge: 6500,
  accel: 22,
  hp: 100,
  respawnMs: 2500,
  hitstunMs: 170,
  invulnMs: 1200, // after respawn
  // Boss scaling: health and plot armor grow with the number of challengers.
  bossHpBase: 170,
  bossHpPer: 165,
  armorBase: 45,
  armorPer: 20,
  armorUpMaxMs: 11000, // plot armor wears out on its own after this long
  vulnMs: 6500,
  regrowMs: 1000,
  vulnDmgMul: 1.2,
  bossDmgMul: 1.45,
  bossKbMul: 1.25,
  bossRangeMul: 1.2,
  bossCdMul: 0.92,
  bossCleave: [1, 0.6],
  bossCrowd: 0.09,
  duration: 60,
  // radius of arena every device sees around its follow point (fairness: no wide-screen advantage)
  view: 4.5,
  actBufferMs: 170,
};

// Behaviour families. Base numbers are for a challenger with a neutral
// profile; dmg/cd pairs are tuned so sustained output is similar across
// families (harder-to-land families get a little more per hit).
export const FAMILIES = {
  melee: { label: 'close-range swing', cd: 620, dmg: 10, kb: 4.5, range: 1.7, arc: 1.25, windup: 110 },
  projectile: { label: 'thrown at range', cd: 760, dmg: 10, kb: 3.2, range: 9, speed: 13, radius: 0.36, windup: 100 },
  spray: { label: 'short spray of three shots', cd: 900, dmg: 4, kb: 1.4, range: 6, speed: 15, radius: 0.24, windup: 80, count: 3, spread: 0.32 },
  tether: { label: 'wraps and slows the target', cd: 1100, dmg: 7, kb: 0.8, range: 8, speed: 12.5, radius: 0.36, windup: 100, slow: 0.45, slowMs: 1600 },
  pull: { label: 'yanks the target toward you', cd: 1300, dmg: 8, kb: 0, range: 8, speed: 14, radius: 0.34, windup: 100, pull: 1.7 },
  dash: { label: 'short rush that rams anything in the way', cd: 1400, dmg: 15, kb: 7.5, range: 4.2, windup: 60, dashMs: 260 },
  pulse: { label: 'charged shockwave all around you', cd: 4300, dmg: 30, kb: 10, range: 3.2, windup: 650 },
  companion: { label: 'releases a buddy that charges the target', cd: 3600, dmg: 26, kb: 5, range: 12, speed: 7.6, windup: 120, lifeMs: 2700 },
  shield: { label: 'guard up, then bash whoever is in front', cd: 1800, dmg: 12, kb: 9.5, range: 1.6, arc: 1.4, windup: 0, guardMs: 900 },
};
export const FAMILY_IDS = Object.keys(FAMILIES);

export const VERB_FOR = { melee: 'WHACK', projectile: 'YEET', spray: 'SPRAY', tether: 'WRAP', pull: 'YANK', dash: 'CHARGE', pulse: 'BLAST', companion: 'RELEASE', shield: 'BASH' };
export const MOTIF_FOR = { melee: 'swing', projectile: 'throw', spray: 'thrust', tether: 'throw', pull: 'throw', dash: 'push', pulse: 'raise', companion: 'throw', shield: 'push' };
export const MOTIFS = ['swing', 'thrust', 'throw', 'raise', 'push'];
export const EFFECTS = ['metal', 'paper', 'feather', 'splash', 'spark', 'cosmic', 'wood', 'squish', 'sound', 'ice', 'leaf', 'heat'];
// Reviewed visual archetypes. Each is a procedural model on the client.
export const SHAPES = [
  'pan', 'sword', 'bat', 'hammer', 'roll', 'goose', 'creature', 'cart', 'gauntlet', 'shield', 'ball', 'wand',
  'pillow', 'fish', 'blaster', 'umbrella', 'broom', 'guitar', 'pie', 'banana', 'magnet', 'horn', 'noodle',
  'book', 'boot', 'bees', 'baguette', 'sign', 'cactus', 'trophy', 'prop',
];
export const PRIMS = ['sphere', 'box', 'cyl', 'cone', 'torus', 'disc', 'capsule'];

// The fallback picker: always available, never needs a provider.
export const PICKS = ['toilet paper', 'frying pan', 'angry goose', 'sword', 'shopping cart', 'cosmic gauntlet', 'pool noodle', 'water balloon', 'trash can lid', 'magnet'];

// ─────────────────────────── lexicon ───────────────────────────
// [phrases], shape, family, verb, effect, palette [main, second, accent], extras
const L = (words, shape, family, verb, effect, palette, extra = {}) => ({ words, shape, family, verb, effect, palette, ...extra });
const LEXICON = [
  L(['toilet paper', 'tp', 'paper towel', 'paper towels', 'toilet roll', 'mummy wrap', 'streamer', 'streamers', 'tape', 'duct tape'], 'roll', 'tether', 'WRAP', 'paper', ['#FFFDF6', '#E9E1CF', '#8FD3FF'], { quip: 'bathroom supplies', mass: true }),
  L(['frying pan', 'pan', 'skillet', 'wok', 'cast iron', 'pot', 'saucepan'], 'pan', 'melee', 'BONK', 'metal', ['#2B2B38', '#4A4A5C', '#C8C8D8'], { quip: 'kitchenware', heft: 3 }),
  L(['goose', 'geese', 'swan', 'duck', 'ducks', 'rubber duck', 'chicken', 'rooster', 'turkey', 'pigeon', 'seagull', 'penguin', 'flamingo'], 'goose', 'companion', 'RELEASE', 'feather', ['#FFFFFF', '#2B2B38', '#FF9E1F'], { quip: 'a bird with a grudge' }),
  L(['dog', 'puppy', 'cat', 'kitten', 'hamster', 'raccoon', 'bear', 'tiger', 'lion', 'dinosaur', 't rex', 'trex', 'goat', 'llama', 'alpaca', 'pig', 'bull', 'horse', 'monkey', 'gorilla', 'crab', 'lobster', 'squirrel', 'possum', 'capybara', 'frog', 'kangaroo', 'rhino', 'elephant', 'dragon', 'unicorn', 'wolf', 'fox', 'cow', 'sheep', 'snake'], 'creature', 'companion', 'RELEASE', 'squish', ['#C98A55', '#6B4226', '#FFF4E0'], { quip: 'a friend' }),
  L(['bees', 'bee', 'hornets', 'wasps', 'swarm', 'butterflies', 'mosquitoes', 'fireflies'], 'bees', 'companion', 'UNLEASH', 'sound', ['#FFC93C', '#1B1147', '#FFFFFF'], { quip: 'a swarm', mass: true }),
  L(['sword', 'katana', 'saber', 'sabre', 'longsword', 'broadsword', 'rapier', 'cutlass', 'scimitar', 'dagger', 'laser sword', 'lightsaber', 'light saber', 'foam sword'], 'sword', 'melee', 'SLICE', 'metal', ['#D9E2F2', '#7A4A1F', '#FFC23D'], { motif: 'swing', reach: 3 }),
  L(['shopping cart', 'cart', 'grocery cart', 'trolley', 'wagon', 'wheelbarrow', 'stroller', 'wheelchair', 'office chair', 'scooter', 'skateboard', 'bike', 'bicycle', 'tricycle', 'golf cart', 'go kart', 'gokart', 'car', 'truck', 'tractor', 'bulldozer', 'zamboni', 'lawn mower', 'roomba', 'segway', 'hoverboard', 'shopping trolley'], 'cart', 'dash', 'RAM', 'metal', ['#C8CEDA', '#FF6B57', '#2B2B38'], { quip: 'a vehicle' }),
  L(['cosmic gauntlet', 'gauntlet', 'infinity gauntlet', 'power glove', 'glove', 'boxing glove', 'oven mitt', 'mitten', 'fist'], 'gauntlet', 'pulse', 'SNAP', 'cosmic', ['#FFC23D', '#A764FF', '#47B5FF'], { quip: 'cosmic jewelry' }),
  L(['trash can lid', 'lid', 'shield', 'garbage can lid', 'pot lid', 'door', 'car door', 'mattress', 'surfboard', 'riot shield', 'cookie sheet', 'baking sheet', 'tray', 'stop sign', 'manhole cover', 'trash can'], 'shield', 'shield', 'BASH', 'metal', ['#9AA3B5', '#5D6678', '#FFF4E0'], { quip: 'a trash can lid' }),
  L(['umbrella', 'parasol'], 'umbrella', 'shield', 'POKE', 'wood', ['#FF6B57', '#FFF4E0', '#1B1147']),
  L(['water balloon', 'water balloons', 'balloon', 'balloons'], 'ball', 'projectile', 'SPLASH', 'splash', ['#47B5FF', '#A8E3FF', '#FFFFFF'], { motif: 'throw' }),
  L(['dodgeball', 'dodge ball', 'ball', 'basketball', 'football', 'soccer ball', 'volleyball', 'beach ball', 'bowling ball', 'baseball', 'tennis ball', 'kickball', 'medicine ball', 'golf ball', 'rock', 'brick', 'coconut', 'watermelon', 'pumpkin', 'cantaloupe', 'orange', 'apple', 'grapefruit', 'potato', 'meatball', 'hot potato', 'donut', 'doughnut', 'bagel', 'cheese wheel', 'cheese', 'egg', 'eggs', 'tomato', 'tomatoes', 'snowball', 'snowballs', 'ornament', 'ornaments', 'coal'], 'ball', 'projectile', 'YEET', 'squish', ['#FF6B57', '#FFF4E0', '#1B1147'], { motif: 'throw' }),
  L(['pie', 'cream pie', 'custard pie', 'cake', 'birthday cake', 'pizza', 'pizza slice', 'taco', 'burrito', 'sandwich', 'burger', 'hamburger', 'mashed potatoes', 'jello', 'jelly', 'pudding', 'spaghetti', 'fruitcake', 'casserole', 'pancake', 'pancakes', 'waffle', 'cupcake', 'whipped cream'], 'pie', 'projectile', 'SPLAT', 'splash', ['#FFF4E0', '#E2A65A', '#FF6B9E'], { slowish: true }),
  L(['banana', 'bananas', 'banana peel', 'peel'], 'banana', 'tether', 'SLIP', 'squish', ['#FFD84A', '#8A5A12', '#FFF4E0']),
  L(['bat', 'baseball bat', 'cricket bat', 'club', 'golf club', 'hockey stick', 'stick', 'branch', 'log', 'plank', 'two by four', 'paddle', 'oar', 'ping pong paddle', 'racket', 'tennis racket', 'cane', 'candy cane', 'crutch', 'walking stick', 'staff', 'bo staff', 'nunchucks', 'rolling pin', 'pipe', 'lamp', 'lamp post', 'lamppost', 'traffic cone', 'cone', 'chair', 'folding chair', 'ladder', 'shovel', 'rake', 'canoe', 'kayak'], 'bat', 'melee', 'WHACK', 'wood', ['#D9A066', '#8A5A2B', '#1B1147']),
  L(['hammer', 'mallet', 'sledgehammer', 'gavel', 'thor hammer', 'war hammer', 'warhammer', 'axe', 'pickaxe', 'anvil', 'wrench'], 'hammer', 'melee', 'SMASH', 'metal', ['#8B93A6', '#7A4A1F', '#FFC23D'], { heft: 3 }),
  L(['wand', 'magic wand', 'staff of power', 'wizard staff', 'scepter', 'sceptre', 'spell book', 'spellbook', 'crystal ball', 'crystal', 'orb'], 'wand', 'projectile', 'ZAP', 'spark', ['#A764FF', '#FFF4E0', '#FFD84A']),
  L(['pillow', 'pillows', 'cushion', 'beanbag', 'bean bag', 'teddy bear', 'stuffed animal', 'plushie', 'plush', 'blanket'], 'pillow', 'melee', 'FLUMP', 'feather', ['#FFF4E0', '#FF8FB8', '#A764FF'], { heft: 2, quip: 'bedding' }),
  L(['fish', 'salmon', 'tuna', 'trout', 'cod', 'shark', 'swordfish', 'eel', 'octopus', 'squid', 'sardine', 'mackerel', 'halibut', 'carp', 'catfish'], 'fish', 'melee', 'SLAP', 'splash', ['#7FB8D8', '#3E6E8E', '#FFF4E0'], { quip: 'seafood' }),
  L(['water gun', 'squirt gun', 'super soaker', 'hose', 'garden hose', 'fire hose', 'fire extinguisher', 'leaf blower', 'hair dryer', 'hairdryer', 'fan', 'nerf blaster', 'foam blaster', 'bubble gun', 'bubble machine', 'snow blower', 'confetti cannon', 'glitter cannon', 'silly string', 'ketchup', 'mustard', 'whipped cream can', 'spray bottle', 'squirt bottle', 'water pistol', 'nerf gun', 'paintball', 't shirt cannon', 'tshirt cannon'], 'blaster', 'spray', 'SPRAY', 'splash', ['#47B5FF', '#FFC23D', '#FF6B57']),
  L(['broom', 'mop', 'plunger', 'feather duster', 'duster', 'vacuum', 'swiffer', 'toilet brush', 'scrub brush'], 'broom', 'melee', 'SWEEP', 'wood', ['#C9914F', '#F2D16B', '#1B1147'], { reach: 3 }),
  L(['guitar', 'electric guitar', 'bass guitar', 'ukulele', 'violin', 'banjo', 'keytar', 'cello'], 'guitar', 'melee', 'STRUM', 'sound', ['#FF6B57', '#2B1A10', '#FFF4E0'], { heft: 3 }),
  L(['trumpet', 'horn', 'air horn', 'airhorn', 'megaphone', 'bullhorn', 'vuvuzela', 'tuba', 'trombone', 'saxophone', 'kazoo', 'whistle', 'speaker', 'boombox', 'drum', 'drums', 'cymbal', 'cymbals', 'bell', 'church bell', 'gong', 'bagpipes', 'microphone', 'mic'], 'horn', 'pulse', 'HONK', 'sound', ['#FFC23D', '#B8860B', '#1B1147'], { quip: 'a noise problem' }),
  L(['magnet', 'giant magnet', 'lasso', 'rope', 'grappling hook', 'hook', 'fishing rod', 'fishing pole', 'yo yo', 'yoyo', 'leash', 'vacuum cleaner', 'jump rope', 'whip', 'net', 'butterfly net', 'chain'], 'magnet', 'pull', 'YANK', 'metal', ['#FF3B3B', '#D9E2F2', '#1B1147']),
  L(['pool noodle', 'noodle', 'noodles', 'foam noodle', 'balloon animal', 'balloon sword', 'inflatable', 'inflatable hammer', 'bubble wrap', 'slinky'], 'noodle', 'melee', 'BOP', 'squish', ['#3DDBB0', '#FF8FB8', '#FFF4E0'], { heft: 1, reach: 3 }),
  L(['book', 'books', 'bible', 'dictionary', 'encyclopedia', 'textbook', 'homework', 'notebook', 'phone book', 'laptop', 'tablet', 'keyboard', 'controller', 'game controller', 'phone', 'iphone', 'remote', 'tv remote', 'calculator', 'stapler', 'frisbee', 'boomerang', 'plate', 'plates', 'pizza box', 'present', 'gift', 'gift box', 'ninja star', 'shuriken', 'card', 'cards', 'playing cards'], 'book', 'projectile', 'CHUCK', 'paper', ['#2E3FE0', '#FFF4E0', '#FFC23D']),
  L(['boot', 'boots', 'shoe', 'shoes', 'sneaker', 'sneakers', 'crocs', 'croc', 'slipper', 'slippers', 'flip flop', 'flip flops', 'sandal', 'sock', 'socks', 'high heel', 'cleats'], 'boot', 'projectile', 'KICK', 'squish', ['#7A4A1F', '#FFF4E0', '#1B1147'], { quip: 'footwear' }),
  L(['baguette', 'bread', 'french bread', 'loaf', 'breadstick', 'churro', 'corn dog', 'hot dog', 'sausage', 'salami', 'pepperoni', 'zucchini', 'cucumber', 'carrot', 'celery', 'leek', 'corn', 'corn on the cob', 'turkey leg', 'drumstick', 'ham'], 'baguette', 'melee', 'THWACK', 'squish', ['#E2A65A', '#B5702E', '#FFF4E0'], { quip: 'groceries' }),
  L(['sign', 'protest sign', 'poster', 'cardboard', 'cardboard box', 'box', 'pizza peel', 'flag', 'banner', 'picket sign'], 'sign', 'melee', 'SMACK', 'paper', ['#FFF4E0', '#C9914F', '#FF6B57']),
  L(['cactus', 'porcupine', 'hedgehog', 'pinecone', 'pine cone', 'christmas tree', 'tree', 'rose', 'roses', 'thorns', 'sea urchin'], 'cactus', 'melee', 'POKE', 'leaf', ['#5FBF5A', '#2F7A34', '#FF8FB8']),
  L(['trophy', 'medal', 'crown', 'golden crown', 'championship belt', 'belt', 'award', 'oscar', 'participation trophy', 'gold medal'], 'trophy', 'melee', 'FLEX', 'metal', ['#FFC23D', '#B8860B', '#FFF4E0']),
  L(['snow', 'ice', 'icicle', 'ice cube', 'ice cubes', 'snowman', 'freeze ray', 'freeze gun', 'popsicle', 'slushie', 'ice cream', 'ice cream cone'], 'wand', 'tether', 'FREEZE', 'ice', ['#BDEBFF', '#47B5FF', '#FFFFFF'], { quip: 'a cold front' }),
  L(['lightning', 'thunder', 'storm', 'tornado', 'hurricane', 'volcano', 'meteor', 'comet', 'black hole', 'earthquake', 'tsunami', 'sun', 'moon', 'planet', 'galaxy', 'star', 'nuclear option', 'big bang', 'supernova'], 'gauntlet', 'pulse', 'UNLEASH', 'cosmic', ['#47B5FF', '#FFD84A', '#A764FF'], { quip: 'a weather event' }),
  L(['fire', 'flame', 'flamethrower', 'torch', 'dragon breath', 'hot sauce', 'chili', 'chili pepper', 'jalapeno', 'ghost pepper', 'spicy'], 'blaster', 'spray', 'TOAST', 'heat', ['#FF6B1F', '#FFC23D', '#FF3B3B'], { quip: 'something spicy' }),
];
// Fast lookup: longest phrase first.
const PHRASES = [];
for (const entry of LEXICON) for (const w of entry.words) PHRASES.push([w, entry]);
PHRASES.sort((a, b) => b[0].length - a[0].length);

const COLORS = {
  red: '#FF3B3B', blue: '#2E6BFF', green: '#4CC75A', yellow: '#FFD84A', orange: '#FF8A2B', purple: '#9A5BFF', pink: '#FF8FB8', black: '#24212F',
  white: '#FFFDF6', gold: '#FFC23D', golden: '#FFC23D', silver: '#D9E2F2', rainbow: '#FF6B9E', brown: '#8A5A2B', teal: '#2FA6B8', glitter: '#FFD1F0', sparkly: '#FFD1F0', neon: '#C5F23A',
};
const ADJ_BIG = ['giant', 'huge', 'massive', 'enormous', 'big', 'mega', 'colossal', 'gigantic', 'jumbo', 'large', 'oversized', 'mighty'];
const ADJ_SMALL = ['tiny', 'small', 'mini', 'little', 'baby', 'itty', 'pocket'];
const ADJ_COSMIC = ['cosmic', 'space', 'galactic', 'galaxy', 'astral', 'celestial', 'quantum', 'magic', 'magical', 'enchanted', 'legendary', 'mystic', 'mythical', 'holy', 'divine', 'radioactive'];

// ─────────────────────────── safety ───────────────────────────
// Family-safe filter. The arena is cartoon slapstick for a church group:
// no real weapons of mass harm, drugs, alcohol, gore, slurs or innuendo.
const BLOCK = [
  /\bguns?\b(?<!water gun|squirt gun|nerf gun|bubble gun|freeze gun|glue gun)/, /\brifles?\b/, /\bpistols?\b(?<!water pistol)/, /\bshotguns?\b/, /\bak ?47\b/, /\bar ?15\b/, /\buzi\b/, /\bbullets?\b/, /\bammo\b/, /\bgrenades?\b/,
  /\bbombs?\b(?<!bath bomb|confetti bomb|glitter bomb|stink bomb|water bomb|cherry bomb)/, /\bnukes?\b/, /\bexplosives?\b/, /\bdynamite\b/, /\btnt\b/, /\bc4\b/, /\bknife\b/, /\bknives\b/, /\bmachetes?\b/, /\bchainsaws?\b/, /\bswitchblade\b/, /\bbayonet\b/, /\bcrossbow\b/, /\bmolotov\b/, /\bmissiles?\b/, /\brockets? launcher\b/, /\bsniper\b/,
  /\bblood\b/, /\bgore\b/, /\bkill/, /\bmurder/, /\bsuicide\b/, /\bdead body\b/, /\bcorpse\b/, /\btorture\b/, /\bnoose\b/, /\bhang(ing)? rope\b/,
  /\bdrugs?\b/, /\bweed\b/, /\bmarijuana\b/, /\bcocaine\b/, /\bcoke\b(?! bottle)/, /\bmeth\b/, /\bheroin\b/, /\bcrack\b(?! egg)/, /\blsd\b/, /\bpills?\b/, /\bsyringe\b/, /\bneedle\b/, /\bvape\b/, /\bcigar(ette)?s?\b/, /\bbong\b/, /\bjoint\b/,
  /\bbeer\b/, /\bvodka\b/, /\bwhisk(e)?y\b/, /\btequila\b/, /\bwine\b/, /\brum\b/, /\bliquor\b/, /\balcohol\b/, /\bbooze\b/, /\bshots?\b(?! glass)/,
  /\bnazi/, /\bhitler\b/, /\bkkk\b/, /\bswastika\b/, /\bterroris/, /\bsatan\b/, /\bdevil\b/, /\bdemon\b/, /\bpentagram\b/, /\bouija\b/,
  /\bporn/, /\bsex/, /\bnude/, /\bnaked\b/, /\bboob/, /\bbreast/, /\bpenis\b/, /\bdick\b/, /\bcock\b/, /\bvagina\b/, /\bthong\b/, /\bbra\b/, /\bcondom/, /\bdildo/, /\bstripper\b/, /\bbutt plug\b/, /\bhorny\b/,
  /\bfuck/, /\bshit/, /\bbitch/, /\bass(hole)?\b/, /\bcrap\b/, /\bdamn/, /\bhell\b/, /\bpiss/, /\bbastard/, /\bslut/, /\bwhore/, /\bcunt/, /\bpussy/, /\bfag/, /\bretard/, /\bnigg/, /\bchink/, /\bspic\b/, /\bkike/, /\btrann/, /\bwtf\b/, /\bstfu\b/,
  /\bpoop/, /\bpee\b/, /\bfart/, /\bdiarrh/, /\bvomit/, /\bpuke/, /\bbarf/, /\bsnot\b/, /\bbooger/,
  /https?:/, /www\./, /\.com\b/,
];

function deleet(s) {
  return s.replace(/0/g, 'o').replace(/1/g, 'i').replace(/3/g, 'e').replace(/4/g, 'a').replace(/5/g, 's').replace(/7/g, 't').replace(/@/g, 'a').replace(/\$/g, 's').replace(/(.)\1{2,}/g, '$1$1');
}

/** Normalise free text: NFKC, lower case, letters/digits/spaces only. */
export function normItem(raw) {
  if (typeof raw !== 'string') return '';
  return raw
    .normalize('NFKC')
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9 \-]/g, ' ')
    .replace(/-/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 40);
}

/** Display text: the player's own words, cleaned, max 22 characters. */
export function displayItem(raw) {
  let s = String(raw || '')
    .normalize('NFKC')
    .replace(/[\u0000-\u001f\u007f-\u009f<>{}\[\]\\`"]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  s = s.replace(/^(a|an|the|my|some|one)\s+/i, '');
  s = Array.from(s).slice(0, 22).join('').trim();
  return s;
}

/** @returns {{ok: true} | {ok: false, reason: 'empty'|'blocked'}} */
export function screenItem(raw) {
  if (/https?:|www\.|\.(com|net|org|io|gg|tv|xyz)\b/i.test(String(raw || ''))) return { ok: false, reason: 'blocked' };
  const n = normItem(raw);
  if (n.replace(/[^a-z]/g, '').length < 2) return { ok: false, reason: 'empty' };
  const variants = [n, deleet(n), n.replace(/\s+/g, '')];
  for (const v of variants) for (const re of BLOCK) if (re.test(v)) return { ok: false, reason: 'blocked' };
  return { ok: true };
}

// ─────────────────────────── interpretation ───────────────────────────
function hash(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

const UNKNOWN_SHAPES = { melee: ['prop', 'bat', 'sign'], projectile: ['ball', 'book', 'prop'], spray: ['blaster'], tether: ['roll', 'wand'], pull: ['magnet'], dash: ['cart'], pulse: ['gauntlet', 'horn'], companion: ['creature'], shield: ['shield'] };
const UNKNOWN_FAMILY_ORDER = ['melee', 'projectile', 'melee', 'projectile', 'tether', 'pulse', 'melee', 'spray', 'companion', 'dash', 'shield', 'pull'];
const PALETTES = [
  ['#FF6B57', '#FFF4E0', '#1B1147'], ['#47B5FF', '#FFF4E0', '#1B1147'], ['#C5F23A', '#2B1A6B', '#FFF4E0'], ['#A764FF', '#FFD84A', '#1B1147'],
  ['#FFC23D', '#FF6B57', '#1B1147'], ['#3DDBB0', '#1B1147', '#FFF4E0'], ['#FF8FB8', '#FFF4E0', '#2B1A6B'], ['#FF8A2B', '#2E3FE0', '#FFF4E0'],
];

export function articleFor(display, mass = false) {
  const s = display.toLowerCase();
  if (mass) return s;
  if (/^(a|an|the|my|some)\s/.test(s)) return s;
  const words = s.split(' ');
  const last = words[words.length - 1];
  if (/[^s]s$/.test(last) || /(geese|mice|people|teeth|feet)$/.test(last)) return s;
  return (/^[aeiou]/.test(s) && !/^(uni|use|eu|one)/.test(s) ? 'an ' : 'a ') + s;
}

/**
 * Lexicon interpreter: the reviewed, provider-independent path. Always
 * returns a blueprint for text that passed screenItem().
 */
export function interpretItem(raw) {
  const n = normItem(raw);
  const display = displayItem(raw) || n;
  const padded = ` ${n} `;
  let entry = null;
  for (const [w, e] of PHRASES) {
    if (padded.includes(` ${w} `)) {
      entry = e;
      break;
    }
  }
  const words = n.split(' ');
  const has = (list) => words.some((w) => list.includes(w));
  const big = has(ADJ_BIG);
  const small = has(ADJ_SMALL);
  const cosmic = has(ADJ_COSMIC);
  const angry = has(['angry', 'mad', 'furious', 'evil', 'feral', 'rabid', 'grumpy', 'cranky', 'vengeful', 'possessed']);
  const colorWord = words.find((w) => COLORS[w]);
  const h = hash(n);
  let bp;
  if (entry) {
    bp = {
      shape: entry.shape,
      family: entry.family,
      verb: entry.verb,
      effect: entry.effect,
      palette: entry.palette.slice(),
      motif: entry.motif || MOTIF_FOR[entry.family],
      heft: entry.heft || 2,
      reach: entry.reach || 2,
      quip: entry.quip || null,
      mass: Boolean(entry.mass),
    };
  } else {
    const family = UNKNOWN_FAMILY_ORDER[h % UNKNOWN_FAMILY_ORDER.length];
    const shapes = UNKNOWN_SHAPES[family];
    bp = {
      shape: shapes[(h >>> 4) % shapes.length],
      family,
      verb: VERB_FOR[family],
      effect: ['spark', 'squish', 'wood', 'paper', 'metal'][(h >>> 8) % 5],
      palette: PALETTES[(h >>> 12) % PALETTES.length].slice(),
      motif: MOTIF_FOR[family],
      heft: 1 + ((h >>> 16) % 3),
      reach: 1 + ((h >>> 20) % 3),
      quip: null,
      mass: false,
    };
  }
  if (colorWord) bp.palette[0] = COLORS[colorWord];
  if (cosmic) {
    bp.effect = bp.family === 'pulse' || bp.family === 'projectile' || bp.family === 'tether' ? 'cosmic' : bp.effect;
    bp.palette[2] = '#A764FF';
    bp.glow = true;
  }
  if (angry) bp.angry = true;
  let scale = 3;
  if (big) {
    scale = 5;
    bp.heft = Math.min(3, bp.heft + 1);
  }
  if (small) {
    scale = 1;
    bp.heft = Math.max(1, bp.heft - 1);
  }
  return sanitizeBlueprint({
    ...bp,
    name: display,
    article: articleFor(display, bp.mass),
    scale,
    source: entry ? 'props' : 'improv',
  });
}

const HEX = /^#[0-9a-fA-F]{6}$/;
const num = (v, lo, hi, d) => (Number.isFinite(v) ? clamp(v, lo, hi) : d);
const int = (v, lo, hi, d) => (Number.isFinite(v) ? clamp(Math.round(v), lo, hi) : d);
const cleanText = (s, max) =>
  Array.from(String(s || '').normalize('NFKC').replace(/[\u0000-\u001f\u007f-\u009f<>{}\[\]\\`"]/g, '').replace(/\s+/g, ' ').trim()).slice(0, max).join('');

/**
 * Bound and normalise any blueprint (lexicon, model or client-echoed) into
 * the only shape the game accepts. Unknown fields are dropped.
 */
export function sanitizeBlueprint(bp) {
  const family = FAMILY_IDS.includes(bp.family) ? bp.family : 'melee';
  const shape = SHAPES.includes(bp.shape) ? bp.shape : 'prop';
  let verb = String(bp.verb || '').toUpperCase().replace(/[^A-Z!]/g, '').slice(0, 9);
  if (verb.length < 2 || screenItem(verb).ok === false) verb = VERB_FOR[family];
  const palette = [0, 1, 2].map((i) => (HEX.test(bp.palette?.[i]) ? bp.palette[i].toUpperCase() : ['#FF6B57', '#FFF4E0', '#1B1147'][i]));
  const name = cleanText(bp.name, 22) || 'Mystery item';
  const parts = Array.isArray(bp.parts)
    ? bp.parts.slice(0, 8).map((p) => ({
        prim: PRIMS.includes(p?.prim) ? p.prim : 'box',
        c: int(p?.c, 0, 2, 0),
        x: num(p?.x, -0.5, 0.5, 0),
        y: num(p?.y, -0.2, 1.3, 0.5),
        z: num(p?.z, -0.5, 0.5, 0),
        sx: num(p?.sx, 0.02, 0.7, 0.15),
        sy: num(p?.sy, 0.02, 1.2, 0.15),
        sz: num(p?.sz, 0.02, 0.7, 0.15),
        rx: num(p?.rx, -3.2, 3.2, 0),
        ry: num(p?.ry, -3.2, 3.2, 0),
        rz: num(p?.rz, -3.2, 3.2, 0),
      }))
    : null;
  return {
    name,
    article: cleanText(bp.article, 30) || articleFor(name),
    quip: bp.quip ? cleanText(bp.quip, 30) : null,
    family,
    shape: parts && parts.length >= 2 ? 'custom' : shape,
    parts: parts && parts.length >= 2 ? parts : null,
    verb,
    motif: MOTIFS.includes(bp.motif) ? bp.motif : MOTIF_FOR[family],
    effect: EFFECTS.includes(bp.effect) ? bp.effect : 'spark',
    palette,
    scale: int(bp.scale, 1, 5, 3),
    heft: int(bp.heft, 1, 3, 2),
    reach: int(bp.reach, 1, 3, 2),
    glow: Boolean(bp.glow),
    angry: Boolean(bp.angry),
    source: ['props', 'improv', 'lab', 'pick', 'auto'].includes(bp.source) ? bp.source : 'props',
  };
}

/**
 * Every gameplay number comes from here: family base × bounded profile ×
 * role. Heavier items hit harder but recover slower; longer reach trades
 * damage. Sustained output stays within a narrow band for every item.
 */
export function statsFor(bp, boss = false) {
  const f = FAMILIES[bp.family] || FAMILIES.melee;
  const heftK = [0.82, 1, 1.24][bp.heft - 1] ?? 1;
  const reachR = [0.86, 1, 1.18][bp.reach - 1] ?? 1;
  const reachD = [1.08, 1, 0.9][bp.reach - 1] ?? 1;
  const s = {
    family: bp.family,
    cd: Math.round(f.cd * heftK),
    dmg: f.dmg * heftK * reachD,
    kb: f.kb * (bp.heft === 3 ? 1.3 : bp.heft === 1 ? 0.8 : 1),
    range: f.range * reachR,
    arc: f.arc ?? 0,
    windup: f.windup,
    speed: f.speed ?? 0,
    radius: f.radius ?? 0,
    count: f.count ?? 1,
    spread: f.spread ?? 0,
    slow: f.slow ?? 0,
    slowMs: f.slowMs ?? 0,
    pull: f.pull ?? 0,
    dashMs: f.dashMs ?? 0,
    guardMs: f.guardMs ?? 0,
    lifeMs: f.lifeMs ?? 0,
  };
  if (bp.effect === 'ice' && s.family !== 'tether') {
    s.slow = 0.7;
    s.slowMs = 900;
  }
  if (boss) {
    s.dmg *= ARENA.bossDmgMul;
    s.kb *= ARENA.bossKbMul;
    s.range *= s.family === 'projectile' || s.family === 'spray' || s.family === 'tether' || s.family === 'pull' || s.family === 'companion' ? 1 : ARENA.bossRangeMul;
    s.radius *= 1.35;
    s.cd = Math.round(s.cd * ARENA.bossCdMul);
  }
  s.dmg = Math.round(s.dmg * 10) / 10;
  return s;
}

/** One honest line for the preview card: what the item actually does. */
export function describeItem(bp, boss = false) {
  const st = statsFor(bp, boss);
  const f = FAMILIES[bp.family];
  const pace = st.cd >= 3000 ? 'long recharge' : st.cd >= 1200 ? 'medium recharge' : 'quick recharge';
  const bits = [f.label];
  if (st.slow) bits.push(`slows for ${(st.slowMs / 1000).toFixed(1)}s`);
  if (bp.family !== 'tether' && bp.family !== 'pull' && st.kb >= 7) bits.push('big knockback');
  bits.push(pace);
  return bits.join(' · ');
}

/** Same scale for everyone: hits per KO and the stat bars on the card. */
export function itemBars(bp) {
  const st = statsFor(bp, false);
  const f = FAMILIES[bp.family];
  const power = clamp(Math.round((st.dmg / 30) * 5), 1, 5);
  const reach = clamp(Math.round((st.range / 9) * 5), 1, 5);
  const speed = clamp(Math.round(5 - (st.cd - 600) / 900), 1, 5);
  return { power, reach, speed, family: f.label };
}

// ─────────────────────────── boss & scoring ───────────────────────────
export function bossNumbers(challengers) {
  const n = Math.max(1, challengers);
  // Big groups focus fire while the star can only fight one of them at a
  // time, so health grows a little faster than linearly past three.
  const crowd = 1 + ARENA.bossCrowd * Math.max(0, n - 3);
  return {
    hp: Math.round(ARENA.bossHpBase + ARENA.bossHpPer * n * crowd),
    armor: Math.round(ARENA.armorBase + ARENA.armorPer * n * (1 + 0.04 * Math.max(0, n - 3))),
  };
}

export const ARENA_SCORE = {
  dmgCap: 700, // contribution share
  finalHit: 250,
  assist: 100,
  assistWindowMs: 5000,
  defeatBonus: 150, // every challenger who landed a hit
  floor: 200, // valid participation
  cap: 1000,
  armorWeight: 0.6,
  bossSurvive: 600,
  bossHpShare: 250,
  bossKo: 35,
  bossKoCap: 250,
  bossTimeShare: 550, // defeated: share of time survived
};

/**
 * Contribution points for a challenger: damage share scaled so landing a
 * fair share of the boss's total (health + armor) earns most of the cap.
 */
export function challengerPoints({ dmg, armorDmg, finalHit, assist, defeated, landed, active }, totalPool, challengers) {
  if (!active) return 0;
  const fair = totalPool / Math.max(1, challengers);
  const contrib = dmg + armorDmg * ARENA_SCORE.armorWeight;
  // Diminishing returns instead of a hard ceiling: a fair share earns about two
  // thirds of the damage points, and doing more always earns more, so the
  // ranking still tells who carried the fight.
  const share = contrib / Math.max(1, fair);
  let pts = Math.round(ARENA_SCORE.dmgCap * (1 - Math.exp(-1.1 * share)));
  if (finalHit) pts += ARENA_SCORE.finalHit;
  if (assist) pts += ARENA_SCORE.assist;
  if (defeated && landed) pts += ARENA_SCORE.defeatBonus;
  return clamp(Math.max(ARENA_SCORE.floor, pts), 0, ARENA_SCORE.cap);
}

export function bossPoints({ defeated, defeatedAtMs, hpFrac, kos, active }, durationMs) {
  if (!active) return 0;
  const koPts = Math.min(ARENA_SCORE.bossKoCap, kos * ARENA_SCORE.bossKo);
  let pts;
  if (defeated) pts = Math.round(ARENA_SCORE.bossTimeShare * clamp(defeatedAtMs / durationMs, 0, 1)) + koPts;
  else pts = ARENA_SCORE.bossSurvive + Math.round(ARENA_SCORE.bossHpShare * clamp(hpFrac, 0, 1)) + koPts;
  return clamp(Math.max(ARENA_SCORE.floor, pts), 0, ARENA_SCORE.cap);
}

// ─────────────────────────── geometry helpers ───────────────────────────
export function wrapA(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/** Facing angle convention: 0 = +y (toward the camera's top), clockwise positive x. */
export function dirOf(a) {
  return { x: Math.sin(a), y: Math.cos(a) };
}

export function spawnPoint(i, n, boss) {
  if (boss) return { x: 0, y: 0.8 };
  const a = Math.PI + ((i + 0.5) / Math.max(1, n) - 0.5) * Math.PI * 1.1;
  return { x: Math.sin(a) * 6.1, y: Math.cos(a) * 6.1 };
}
