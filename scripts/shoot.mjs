// Drives real, separate browser clients through the actual UI and saves
// screenshots. Usage: node scripts/shoot.mjs [scenario] [--players=4]
// Scenarios: lobby | race | full  (full plays every available game to the end)
import { chromium, devices } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const BASE = process.env.BASE || 'http://localhost:3390';
const args = process.argv.slice(2);
const scenario = args.find((a) => !a.startsWith('--')) || 'lobby';
const nPlayers = Number((args.find((a) => a.startsWith('--players=')) || '--players=4').split('=')[1]);
const outDir = path.resolve('shots', scenario);
fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

const browser = await chromium.launch({ args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const clients = [];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const T0 = Date.now();
const FX = process.env.FX ? `?fx=${process.env.FX}` : '';
const log = (...a) => console.log(`[${((Date.now() - T0) / 1000).toFixed(1)}s]`, ...a);
let shotN = 0;

async function newClient(name, kind = 'phone') {
  const ctx = await browser.newContext(kind === 'pc' ? { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 } : { ...devices['iPhone 13'], deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  page.on('console', (m) => {
    if (m.type() === 'error') log(`[${name} console]`, m.text());
  });
  const seen = new Set();
  page.on('pageerror', (e) => {
    if (seen.has(e.message)) return;
    seen.add(e.message);
    log(`[${name} pageerror]`, e.message, '\n', (e.stack || '').split('\n').slice(0, 6).join('\n'));
  });
  const c = { name, kind, ctx, page };
  clients.push(c);
  return c;
}

async function shot(c, label) {
  shotN++;
  const f = path.join(outDir, `${String(shotN).padStart(2, '0')}-${c.name}-${label}.png`);
  await c.page.evaluate(() => window.__fx?.('high')).catch(() => {});
  await wait(500);
  await c.page.screenshot({ path: f }).catch((e) => log('shot failed', e.message));
  await c.page.evaluate(() => window.__fx?.('low')).catch(() => {});
  log('shot', path.basename(f));
  return f;
}

async function click(c, name, opts = {}) {
  try {
    await c.page.getByRole('button', { name, exact: opts.exact ?? false }).first().click({ timeout: opts.timeout ?? 5000 });
    return true;
  } catch (e) {
    log(`[${c.name}] could not click "${name}":`, e.message.split('\n').slice(0, 3).join(' | '));
    return false;
  }
}

const phaseOf = (c) => c.page.evaluate(() => window.__app?.s?.phase?.name).catch(() => null);
const roundOf = (c) => c.page.evaluate(() => window.__app?.s?.match?.round ?? -1).catch(() => -1);
async function waitFor(c, names, timeout = 60000) {
  const list = Array.isArray(names) ? names : [names];
  await c.page.waitForFunction((l) => l.includes(window.__app?.s?.phase?.name), list, { timeout, polling: 150 });
  return phaseOf(c);
}

/**
 * Installs an in-page bot that plays whatever game is live, using the same
 * public input methods the HUD uses. Runs at page speed, no round trips.
 */
async function installBot(c, skill = 0.8) {
  await c.page.evaluate((skill) => {
    if (window.__bot) clearInterval(window.__bot);
    let lastTap = 0;
    let lastAct = 0;
    window.__bot = setInterval(() => {
      const app = window.__app;
      if (!app || app.s?.phase?.name !== 'play') return;
      const g = app.game;
      if (!g) return;
      const now = performance.now();
      if (g.constructor.name === 'RaceClient' || g.course) {
        if (!g.pred) return;
        const ob = g.course.obstacles.find((o) => o.d > g.pred.d);
        if (ob && now - lastAct > 700) {
          const dist = ob.d - g.pred.d;
          const lead = g.pred.v * 0.18 + 0.4;
          if (dist < lead + 0.6 && dist > lead - 0.6) {
            lastAct = now;
            if (Math.random() < skill) g.action(ob.type === 'low' ? 'jump' : 'duck');
          }
        }
        const rate = 6 + skill * 4;
        if (now - lastTap > 1000 / rate) {
          lastTap = now;
          g.tap();
        }
      } else if (g.bot) {
        g.bot(now, skill);
      }
    }, 30);
  }, skill);
}

async function readyAll() {
  for (const c of clients) {
    const ok = await click(c, "I'M READY", { timeout: 3000 });
    if (!ok) await c.page.evaluate(() => window.__net?.send?.({ t: 'ready', on: true })).catch(() => {});
  }
}

async function pairUp(pairs) {
  for (const [a, b] of pairs) {
    const ca = clients.find((c) => c.label === a);
    const cb = clients.find((c) => c.label === b);
    if (!ca || !cb) continue;
    await click(ca, `Choose ${b}`, { timeout: 3000 });
    await click(cb, `Choose ${a}`, { timeout: 3000 });
  }
}

async function playRound(r, { shots = true } = {}) {
  const host = clients[0];
  const bren = clients[1];
  await waitFor(host, ['intro', 'howto']);
  const game = await host.page.evaluate(() => window.__app.gameDef().id);
  log(`round ${r + 1}: ${game}`);
  await waitFor(host, 'howto', 15000);
  await wait(900);
  if (shots) {
    await shot(host, `${game}-howto`);
    await shot(bren, `${game}-howto`);
  }
  await readyAll();
  let ph = await waitFor(host, ['pairing', 'producer', 'offer', 'reveal', 'countdown', 'play', 'equip'], 30000);
  if (ph === 'pairing') {
    await wait(600);
    if (shots) await shot(clients[2], `${game}-pairing`);
    await pairUp([
      ['Luke', 'Brisa'],
      ['Brennan', 'Enzo'],
    ]);
    await wait(900);
    if (shots) await shot(host, `${game}-paired`);
    ph = await waitFor(host, ['producer', 'offer', 'reveal', 'countdown', 'play', 'equip'], 30000);
  }
  if (ph === 'producer') {
    await wait(500);
    if (shots) await shot(bren, `${game}-producer`);
    const target = bren.page.locator('.target').filter({ hasText: 'Brisa' });
    if (await target.count()) {
      await target.first().click().catch(() => {});
      await click(bren, /OFFER IT TO/, { timeout: 3000 });
      ph = await waitFor(host, ['offer', 'reveal', 'countdown', 'play', 'equip'], 15000);
      if (ph === 'offer') {
        const brisa = clients.find((c) => c.label === 'Brisa');
        await wait(600);
        if (shots) await shot(brisa, `${game}-offer`);
        await click(brisa, 'TAKE THE DEAL', { timeout: 3000 });
      }
    } else {
      await click(bren, 'NO DEAL', { timeout: 3000 });
    }
  }
  if (game === 'arena') {
    await waitFor(host, ['equip', 'countdown', 'play'], 30000);
    if (shots) await shot(bren, 'arena-equip');
    for (const c of clients) await c.page.evaluate(() => window.__app?.game?.botEquip?.()).catch(() => {});
  }
  await waitFor(host, ['reveal', 'countdown', 'play'], 30000);
  if ((await phaseOf(host)) === 'reveal') {
    await wait(700);
    if (shots) await shot(bren, `${game}-reveal`);
    if (shots) await shot(host, `${game}-reveal`);
    if (process.env.STOP === 'reveal') {
      throw 'done';
    }
  }
  await waitFor(host, 'play', 15000);
  for (const [i, c] of clients.entries()) await installBot(c, [0.95, 0.85, 0.7, 0.8, 0.6][i % 5]);
  if (shots) {
    await wait(4000);
    await shot(bren, `${game}-play-a`);
    await shot(host, `${game}-play-a`);
    await wait(6000);
    await shot(clients[2], `${game}-play-b`);
    await shot(bren, `${game}-play-b`);
  }
  await waitFor(host, ['results'], 120000);
  await wait(3200);
  if (process.env.PROBE) log('probe', JSON.stringify(await host.page.evaluate(process.env.PROBE).catch((e) => e.message)));
  if (shots) {
    await shot(host, `${game}-results`);
    await shot(bren, `${game}-results`);
    await shot(clients[2], `${game}-results`);
  }
  for (const c of clients) await c.page.evaluate(() => clearInterval(window.__bot)).catch(() => {});
  return game;
}

try {
  // Host on PC creates the gift room
  const host = await newClient('host-pc', 'pc');
  host.label = 'Luke';
  await host.page.goto(`${BASE}/${FX}`);
  await wait(1500);
  await shot(host, 'home');
  await click(host, 'HOST A GAME');
  await host.page.waitForURL(/\/r\/[A-Z]{4}/);
  const code = host.page.url().match(/\/r\/([A-Z]{4})/)[1];
  log('room', code);
  await wait(800);
  await shot(host, 'join');
  await click(host, 'JOIN AS EVERYONE ELSE');
  await host.page.getByLabel('Nickname').fill('Luke');
  await host.page.keyboard.press('Enter');
  await waitFor(host, 'lobby');

  // Brennan on a phone
  const bren = await newClient('brennan', 'phone');
  bren.label = 'Brennan';
  await bren.page.goto(`${BASE}/r/${code}${FX}`);
  await wait(1200);
  await shot(bren, 'join');
  await click(bren, 'JOIN AS BRENNAN');
  await waitFor(bren, 'lobby');
  // Others
  const names = ['Brisa', 'Enzo', 'Maya', 'Theo', 'Jordan', 'Sam', 'Ava', 'Noah', 'Kai', 'Zoe'];
  for (let i = 0; i < nPlayers - 2; i++) {
    const c = await newClient(names[i].toLowerCase(), 'phone');
    c.label = names[i];
    await c.page.goto(`${BASE}/r/${code}${FX}`);
    await wait(500);
    await click(c, 'JOIN AS EVERYONE ELSE');
    await c.page.getByLabel('Nickname').fill(names[i]);
    await click(c, "I'M IN");
    await waitFor(c, 'lobby');
  }
  await wait(2000);
  await shot(host, 'lobby-full');
  await shot(bren, 'lobby');

  if (scenario === 'lobby') throw 'done';

  await click(host, 'START THE SHOW');
  await waitFor(host, 'intro');
  await wait(1200);
  await shot(host, 'intro');

  const total = await host.page.evaluate(() => window.__app.s.match.order.length);
  for (let r = 0; r < total; r++) {
    await playRound(r, { shots: true });
    if (scenario === 'race') break;
    const ph = await waitFor(host, ['gift', 'booth', 'intro', 'howto', 'final'], 60000);
    if (ph === 'gift') {
      await wait(4000);
      await shot(bren, 'gift');
      await shot(host, 'gift');
      await click(bren, /LET'S SEE|CONTINUE/i, { timeout: 4000 });
    }
    if ((await phaseOf(host)) === 'booth') {
      await wait(500);
      await shot(bren, 'booth');
    }
  }
  if (scenario !== 'race') {
    await waitFor(host, 'final', 90000);
    await wait(2500);
    await shot(host, 'final');
    await shot(bren, 'final');
  }
  log('scenario complete');
} catch (e) {
  if (e !== 'done') {
    log('FAILED:', e?.message || e);
    for (const c of clients) await shot(c, 'FAIL').catch(() => {});
    process.exitCode = 1;
  }
} finally {
  await browser.close();
}
