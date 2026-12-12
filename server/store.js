// Tiny JSON persistence for things that must survive a server restart:
// whether Brennan's gift message has been shown, and the gift copy itself.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = process.env.BVE_DATA_DIR || path.join(root, 'data');
const statePath = path.join(dataDir, 'state.json');
const configPath = path.join(root, 'gift.config.json');

const DEFAULT_GIFT = {
  giftId: 'brennan-christmas-2026',
  starName: 'Brennan',
  sender: '',
  lines: [
    'One more thing, Brennan.',
    'This game is yours.',
    'For the random game nights, the two-week Minecraft phases, and every friend who still trusts you after round one.',
    'Merry Christmas, bro.',
  ],
  continueLabel: "ALL RIGHT. LET'S SEE WHO MY REAL FRIENDS ARE.",
};

export function loadGiftConfig() {
  try {
    const cfg = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    return { ...DEFAULT_GIFT, ...cfg };
  } catch {
    return { ...DEFAULT_GIFT };
  }
}

function readState() {
  try {
    return JSON.parse(fs.readFileSync(statePath, 'utf8'));
  } catch {
    return { giftsCompleted: {} };
  }
}

function writeState(s) {
  fs.mkdirSync(dataDir, { recursive: true });
  const tmp = statePath + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(s, null, 2));
  fs.renameSync(tmp, statePath);
}

export function isGiftComplete(giftId) {
  // On a host with no lasting disk (free cloud tiers), set BVE_GIFT_DONE=1 once the gift has been given.
  if (process.env.BVE_GIFT_DONE === '1') return true;
  return Boolean(readState().giftsCompleted?.[giftId]);
}

export function markGiftComplete(giftId, info = {}) {
  const s = readState();
  s.giftsCompleted = s.giftsCompleted || {};
  if (s.giftsCompleted[giftId]) return false;
  s.giftsCompleted[giftId] = { at: new Date().toISOString(), ...info };
  writeState(s);
  return true;
}

export function giftCopy() {
  const cfg = loadGiftConfig();
  const lines = cfg.lines.slice();
  const sender = (cfg.sender || '').trim();
  return { giftId: cfg.giftId, starName: cfg.starName, lines, signature: sender ? `Made for you by ${sender}.` : '', continueLabel: cfg.continueLabel };
}
