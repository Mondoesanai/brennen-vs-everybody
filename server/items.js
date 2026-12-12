// Item lab: turns a player's typed idea into an arena blueprint.
//
// 1. screenItem()  — family-safe filter (always, before anything else)
// 2. interpretItem() — the reviewed lexicon: instant, offline, always works
// 3. Optional AI design pass (Claude) when ANTHROPIC_API_KEY is configured:
//    it may pick a better behaviour/verb/palette and compose a custom model
//    from bounded primitives. Its output is only data; it is validated by
//    sanitizeBlueprint() and gameplay numbers still come from statsFor().
//    Hard deadline, cached, and never blocks the round: the lexicon preview
//    is shown immediately and upgraded if the design arrives in time.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { screenItem, interpretItem, sanitizeBlueprint, normItem, FAMILY_IDS, SHAPES, MOTIFS, EFFECTS, PRIMS, articleFor, displayItem } from '../shared/arena.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const CACHE_FILE = path.join(here, '..', 'data', 'items-cache.json');
const MODEL = 'claude-opus-5-5';
const DEADLINE_MS = 9000;

const cache = new Map(); // norm text -> blueprint (AI results only)
let loaded = false;
function loadCache() {
  if (loaded) return;
  loaded = true;
  try {
    const raw = JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8'));
    for (const [k, v] of Object.entries(raw)) cache.set(k, sanitizeBlueprint(v));
  } catch {}
}
let saveT = null;
function saveCache() {
  clearTimeout(saveT);
  saveT = setTimeout(() => {
    try {
      fs.mkdirSync(path.dirname(CACHE_FILE), { recursive: true });
      const obj = Object.fromEntries([...cache.entries()].slice(-500));
      fs.writeFileSync(CACHE_FILE, JSON.stringify(obj));
    } catch {}
  }, 1500);
}

export function aiStatus() {
  if (process.env.BVE_AI === '0') return { enabled: false, why: 'disabled by BVE_AI=0' };
  if (process.env.ANTHROPIC_API_KEY) return { enabled: true, model: MODEL };
  return { enabled: false, why: 'ANTHROPIC_API_KEY is not set' };
}

/** Instant path. @returns {{ok:false, reason} | {ok:true, bp}} */
export function quickItem(text) {
  const s = screenItem(text);
  if (!s.ok) return s;
  loadCache();
  const hit = cache.get(normItem(text));
  if (hit) return { ok: true, bp: { ...hit, name: displayItem(text) || hit.name, source: 'lab' }, cached: true };
  return { ok: true, bp: interpretItem(text) };
}

// ───── AI design pass ─────
const PART = {
  type: 'object',
  additionalProperties: false,
  required: ['prim', 'c', 'x', 'y', 'z', 'sx', 'sy', 'sz', 'rx', 'ry', 'rz'],
  properties: {
    prim: { type: 'string', enum: PRIMS },
    c: { type: 'integer', enum: [0, 1, 2] },
    x: { type: 'number' },
    y: { type: 'number' },
    z: { type: 'number' },
    sx: { type: 'number' },
    sy: { type: 'number' },
    sz: { type: 'number' },
    rx: { type: 'number' },
    ry: { type: 'number' },
    rz: { type: 'number' },
  },
};
const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['safe', 'name', 'article', 'quip', 'family', 'shape', 'verb', 'motif', 'effect', 'palette', 'scale', 'heft', 'reach', 'parts'],
  properties: {
    safe: { type: 'boolean' },
    name: { type: 'string' },
    article: { type: 'string' },
    quip: { type: 'string' },
    family: { type: 'string', enum: FAMILY_IDS },
    shape: { type: 'string', enum: [...SHAPES, 'custom'] },
    verb: { type: 'string' },
    motif: { type: 'string', enum: MOTIFS },
    effect: { type: 'string', enum: EFFECTS },
    palette: { type: 'array', items: { type: 'string' } },
    scale: { type: 'integer', enum: [1, 2, 3, 4, 5] },
    heft: { type: 'integer', enum: [1, 2, 3] },
    reach: { type: 'integer', enum: [1, 2, 3] },
    parts: { type: 'array', items: PART },
  },
};

const SYSTEM = `You design equipment for a family-friendly cartoon party game played at a church youth night. A player typed the name of an item they want to bring into a slapstick arena brawl against their friend. Turn it into a blueprint.

Rules:
- safe=false if the item is sexual, hateful, drug or alcohol related, gory, a real firearm/explosive/knife, a real person, or otherwise not something you would show a church youth group. Otherwise safe=true. Cartoon slapstick (frying pans, swords, geese, pies) is fine.
- family is how it behaves: melee (swung up close), projectile (thrown), spray (squirted/blasted in a short cone of shots), tether (wraps or slows), pull (yanks a target closer), dash (a vehicle or rideable thing that rams), pulse (a big charged area blast), companion (an animal or creature released to charge), shield (blocks, then bashes). Pick what the real object would most naturally do.
- verb: one punchy ALL-CAPS action word, 3 to 8 letters, that fits the item (BONK, WRAP, SPLAT, HONK, RAM).
- name: the item as the player would say it, max 22 characters. article: the same noun phrase with a/an or none, lower case ("a frying pan", "toilet paper"). quip: a short dry noun phrase a game-show narrator could use instead of the name ("kitchenware", "bathroom supplies"), max 28 characters.
- shape: the closest reviewed model from the list. Use "custom" only when none is close, and then describe the model in parts.
- parts: [] unless shape is "custom". Otherwise 3 to 8 primitives forming the item. The grip is at the origin and the item extends along +y; y from -0.2 to 1.3, x and z from -0.5 to 0.5. sx/sy/sz are full sizes (0.02 to 1.2). Rotations in radians. c picks palette colour 0, 1 or 2.
- palette: exactly three #RRGGBB colours: main, secondary, accent. Bright toy-like colours.
- scale 1 to 5 (3 is a normal hand-held item), heft 1 to 3 (heavy things are 3), reach 1 to 3 (long things are 3).
Power is balanced by the game engine; do not try to make the item strong.`;

let clientP = null;
async function client() {
  if (!clientP) clientP = import('@anthropic-ai/sdk').then((m) => new m.default());
  return clientP;
}

const inflight = new Map();

/**
 * Ask Claude for a custom design. Resolves to a sanitized blueprint, or null
 * on any failure, refusal, unsafe verdict or deadline. Never throws.
 */
export function designItem(text) {
  const status = aiStatus();
  if (!status.enabled) return Promise.resolve(null);
  const key = normItem(text);
  loadCache();
  if (cache.has(key)) return Promise.resolve({ ...cache.get(key), name: displayItem(text) || cache.get(key).name, source: 'lab' });
  if (inflight.has(key)) return inflight.get(key);
  const p = (async () => {
    try {
      const anthropic = await client();
      const res = await anthropic.beta.messages.create(
        {
          model: MODEL,
          max_tokens: 4000,
          betas: ['server-side-fallback-2026-07-01'],
          fallbacks: 'default',
          output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
          system: SYSTEM,
          messages: [{ role: 'user', content: `The player typed: ${JSON.stringify(String(text).slice(0, 40))}` }],
        },
        { timeout: DEADLINE_MS, maxRetries: 0 },
      );
      if (res.stop_reason === 'refusal') return null;
      const block = res.content.find((b) => b.type === 'text');
      if (!block) return null;
      const raw = JSON.parse(block.text);
      if (!raw || raw.safe !== true) return null;
      const bp = sanitizeBlueprint({ ...raw, name: displayItem(text) || raw.name, article: raw.article || articleFor(displayItem(text)), source: 'lab' });
      // The model's own text fields must also pass the family-safe filter.
      if (!screenItem(bp.article).ok || (bp.quip && !screenItem(bp.quip).ok)) return null;
      cache.set(key, bp);
      saveCache();
      return bp;
    } catch (err) {
      if (process.env.BVE_DEBUG) console.warn('[items] design failed:', err?.status || '', err?.message || err);
      return null;
    } finally {
      inflight.delete(key);
    }
  })();
  inflight.set(key, p);
  return p;
}
