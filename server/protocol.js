// Every client message is validated here before the room sees it. Clients
// send intents (taps, grabs, choices), never scores, ids of other players'
// actions, completion flags or damage.
import { z } from 'zod';
import { EXCUSES, HECKLES } from '../shared/games.js';

const id = z.string().min(1).max(24).regex(/^[A-Za-z0-9_-]+$/);
const code = z.string().min(4).max(6).regex(/^[A-Za-z]+$/);
const finite = z.number().finite();
const unit = finite.min(-1).max(1);

export const ClientMsg = z.discriminatedUnion('t', [
  z.object({ t: z.literal('hello'), token: z.string().max(64).nullable().optional(), device: z.enum(['phone', 'pc']).optional() }),
  z.object({ t: z.literal('ping'), c: finite }),
  z.object({ t: z.literal('create'), kind: z.enum(['gift', 'group']) }),
  z.object({ t: z.literal('peek'), code }),
  // A shared screen (TV/laptop) that watches the room without a seat.
  z.object({ t: z.literal('watch'), code }),
  z.object({ t: z.literal('join'), code, name: z.string().max(40), seat: z.enum(['star', 'guest']) }),
  z.object({ t: z.literal('leave') }),
  z.object({ t: z.literal('rename'), name: z.string().max(40) }),
  z.object({ t: z.literal('shuffleLook') }),
  z.object({ t: z.literal('device'), device: z.enum(['phone', 'pc']) }),
  z.object({
    t: z.literal('host'),
    a: z.enum(['start', 'releaseStar', 'kick', 'skip', 'extended', 'rematch', 'lobby', 'makeStar', 'continue', 'narration', 'trust', 'lineup']),
    target: id.optional(),
    on: z.boolean().optional(),
    games: z.array(z.string().max(12)).max(12).optional(),
  }),
  z.object({ t: z.literal('ready'), on: z.boolean().optional() }),
  z.object({ t: z.literal('pair'), target: id.nullable() }),
  z.object({ t: z.literal('excuse'), text: z.enum(EXCUSES) }),
  z.object({ t: z.literal('pledge'), text: z.enum(['PINKY PROMISE', 'I WOULD NEVER', 'NO COMMENT']) }),
  z.object({
    t: z.literal('producer'),
    a: z.enum(['offer', 'pass', 'force', 'game']),
    target: id.optional(),
    tier: z.number().int().min(1).max(2).optional(),
    a1: id.optional(),
    a2: id.optional(),
    line: z.number().int().min(0).max(9).optional(),
    game: z.string().max(12).optional(),
  }),
  z.object({ t: z.literal('offer'), accept: z.boolean() }),
  z.object({ t: z.literal('react'), r: z.enum(['laugh', 'shock', 'eyeroll', 'clap', 'sus']) }),
  z.object({ t: z.literal('heckle'), i: z.number().int().min(0).max(HECKLES.length - 1) }),
  z.object({ t: z.literal('giftContinue') }),
  z.object({ t: z.literal('item'), text: z.string().max(40) }),
  z.object({ t: z.literal('itemPick'), key: z.string().max(24) }),
  z.object({ t: z.literal('itemLock') }),
  // Game inputs. Each game re-validates its own payload shape.
  z.object({ t: z.literal('in'), k: z.string().max(12), n: finite.optional(), at: finite.optional(), x: finite.optional(), y: finite.optional(), a: finite.optional(), b: unit.optional(), c: z.number().int().min(-1).max(99).optional(), on: z.boolean().optional(), id: z.number().int().min(-1).max(999).optional() }),
]);

export function parseClientMsg(raw) {
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    return { ok: false, error: 'bad_json' };
  }
  const r = ClientMsg.safeParse(data);
  if (!r.success) return { ok: false, error: 'bad_msg' };
  return { ok: true, msg: r.data };
}

// Names: printable, trimmed, no markup characters, max 14 visible chars.
export function cleanName(raw) {
  if (typeof raw !== 'string') return '';
  let s = raw.normalize('NFKC').replace(/[\u0000-\u001f\u007f-\u009f<>{}\[\]\\`]/g, '').replace(/\s+/g, ' ').trim();
  s = Array.from(s).slice(0, 14).join('');
  return s;
}
