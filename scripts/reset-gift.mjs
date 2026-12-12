// Makes the gift message show again (it shows once, the first time Brennan
// plays). Run this after any test game where someone joined as Brennan.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = process.env.BVE_DATA_DIR || path.join(root, 'data');
const file = path.join(dir, 'state.json');
const cfg = JSON.parse(fs.readFileSync(path.join(root, 'gift.config.json'), 'utf8'));
if (!fs.existsSync(file)) {
  console.log('Nothing to reset: the gift message has not been shown yet.');
  process.exit(0);
}
const state = JSON.parse(fs.readFileSync(file, 'utf8'));
if (!state.giftsCompleted?.[cfg.giftId]) {
  console.log('Nothing to reset: the gift message has not been shown yet.');
  process.exit(0);
}
fs.copyFileSync(file, `${file}.bak-${Date.now()}`);
delete state.giftsCompleted[cfg.giftId];
fs.writeFileSync(file, JSON.stringify(state, null, 2));
console.log(`Done. The gift message will show again the next time ${cfg.starName} plays.`);
