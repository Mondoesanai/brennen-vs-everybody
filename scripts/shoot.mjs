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
const outDir = path.resolve('shots', process.env.OUT || scenario);
fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

const browser = await chromium.launch({ args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const clients = [];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const T0 = Date.now();
const FX = process.env.FX ? `?fx=${process.env.FX}` : '';
const log = (...a) => console.log(`[${((Date.now() - T0) / 1000).toFixed(1)}s]`, ...a);
let shotN = 0;
let errCount = 0; // any console error or page error fails the run (exit 2), even if every step passed
let tvClient = null; // TV=1: a seatless shared screen, shot alongside the host

async function newClient(name, kind = 'phone') {
  const ctx = await browser.newContext(kind === 'pc' ? { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 } : { ...devices['iPhone 13'], deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  page.on('console', (m) => {
    if (m.type() === 'error') {
      errCount++;
      log(`[${name} console]`, m.text());
    }
  });
  const seen = new Set();
  page.on('pageerror', (e) => {
    if (seen.has(e.message)) return;
    seen.add(e.message);
    errCount++;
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
  if (process.env.FX === 'low') await c.page.evaluate(() => window.__fx?.('low')).catch(() => {});
  log('shot', path.basename(f));
  if (tvClient && c.name === 'host-pc') await shot(tvClient, label);
  return f;
}

async function click(c, name, opts = {}) {
  try {
    await c.page.getByRole('button', { name, exact: opts.exact ?? false }).first().click({ timeout: opts.timeout ?? 5000, force: opts.force ?? false });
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
      if (g.constructor.name === 'RaceClient' || g.course?.obstacles) {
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

/**
 * Plays Signal Lost like people would: each instructor's page is read only
 * while its colors are on screen (what a human sees), and the relay passes
 * them to the executor's page as speech would. Executors press at human
 * speed with occasional mistakes.
 */
async function driveSignal(host) {
  const memo = new Map();
  const lastPress = new Map();
  while ((await phaseOf(host)) === 'play') {
    for (const [ci, c] of clients.entries()) {
      const st = await c.page.evaluate(() => {
        const g = window.__app?.game;
        const t = g?.snap?.team;
        if (!t) return null;
        return { key: t.key, stage: t.stage, st: t.st, pos: t.pos, len: t.len, rev: t.rev, inst: t.inst, ex: t.ex, me: window.__app.s.you, seq: g.seq, mode: g.mode, replaysLeft: t.replaysLeft };
      }).catch(() => null);
      if (!st) continue;
      const k = st.key + ':' + st.stage;
      if (st.seq) memo.set(k, st.seq);
      if (st.mode === 'monitor' && st.seq && !driveSignal.shotMonitor) {
        const lit = await c.page.evaluate(() => document.querySelector('.mon-screen')?.classList.contains('lit')).catch(() => false);
        if (lit) {
          driveSignal.shotMonitor = true;
          await c.page.screenshot({ path: path.join(outDir, 'signal-monitor-lit.png') });
          log('shot signal-monitor-lit.png');
        }
      }
      if (st.mode === 'talk' && st.replaysLeft > 0 && !memo.has(k) && Math.random() < 0.5) await c.page.evaluate(() => window.__app.game.replay()).catch(() => {});
      if (st.mode !== 'pad') continue;
      const seq = memo.get(k);
      if (!seq) continue;
      const now = Date.now();
      if (now - (lastPress.get(ci) || 0) < 650 + Math.random() * 500) continue;
      lastPress.set(ci, now);
      let want = st.rev ? seq[st.len - 1 - st.pos] : seq[st.pos];
      if (Math.random() < 0.08) want = (want + 1 + Math.floor(Math.random() * 5)) % 6;
      await c.page.evaluate((w) => {
        const g = window.__app.game;
        g.fieldView?.flash(w, 'press');
        g.press(w);
      }, want).catch(() => {});
    }
    await wait(120);
  }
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
    // a card that WANTS YOU bobs forever, so it never counts as 'stable' for Playwright
    await click(ca, `Choose ${b}`, { timeout: 3000, force: true });
    await click(cb, `Choose ${a}`, { timeout: 3000, force: true });
  }
}

async function playRound(r, { shots = true } = {}) {
  const host = clients[0];
  const bren = clients.find((c) => c.name === "brennan") || clients[1];
  await waitFor(host, ['intro', 'howto']);
  const game = await host.page.evaluate(() => window.__app.gameDef().id);
  log(`round ${r + 1}: ${game}`);
  if (shots && r > 0 && (await phaseOf(host)) === 'intro') {
    await wait(2100);
    await shot(bren, `${game}-intro`);
  }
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
    if (shots) await shot(clients[2], `${game}-break`); // what everyone else sees meanwhile
    // Brisa when she can be bribed, else anyone who can (off-limits faces are greyed and unclickable).
    // One tap on a face sends the offer.
    let target = bren.page.locator('button.fp-cell').filter({ hasText: 'Brisa' });
    if (!(await target.count())) target = bren.page.locator('button.fp-cell');
    if (await target.count()) {
      const who = ((await target.first().locator('.fp-name').textContent().catch(() => '')) || '').trim();
      await target.first().click().catch(() => {});
      ph = await waitFor(host, ['offer', 'reveal', 'countdown', 'play', 'equip'], 15000);
      if (ph === 'offer') {
        const rcpt = clients.find((c) => c.label && who.startsWith(c.label)) || clients.find((c) => c.label === 'Brisa');
        await wait(600);
        if (shots) {
          await shot(rcpt, `${game}-offer`);
          // the decoy everyone else sees at the same moment: must look the same from across the room
          const other = clients.find((c) => c !== rcpt && c !== bren && c.kind === 'phone');
          if (other) await shot(other, `${game}-offer-decoy`);
        }
        await click(rcpt, 'YES, DEAL', { timeout: 3000 });
      }
    } else {
      await click(bren, 'NO DEAL', { timeout: 3000 });
    }
  }
  if (game === 'arena') {
    await waitFor(host, ['equip', 'countdown', 'play'], 30000);
    if (shots) await shot(bren, 'arena-equip');
    for (const c of clients) await c.page.evaluate(() => window.__app?.game?.botEquip?.()).catch(() => {});
    if (shots) {
      await wait(700);
      await shot(bren, 'arena-equip-preview');
      await shot(host, 'arena-equip-preview');
    }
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
  if (shots && (await phaseOf(host)) === 'countdown') {
    await wait(800);
    await shot(clients[2] || bren, `${game}-countdown`);
    await shot(host, `${game}-countdown`);
  }
  await waitFor(host, 'play', 15000);
  for (const [i, c] of clients.entries()) {
    if (game === 'arena' && process.env.BOSS_IDLE && c === bren) continue; // lets the defeat path be checked
    await installBot(c, [0.95, 0.85, 0.7, 0.8, 0.6][i % 5]);
  }
  const driver = game === 'signal' ? driveSignal(host) : null;
  if (shots && game === 'signal') {
    await wait(1500);
    await shot(clients[0], 'signal-show');
    await shot(clients[2], 'signal-show');
    await wait(4500);
    await shot(clients[0], 'signal-input');
    await shot(clients[2], 'signal-input');
    await wait(9000);
    await shot(bren, 'signal-later');
    await shot(clients[3], 'signal-later');
    if (process.env.PROBE_PLAY) for (const c of [clients[0], clients[3]]) log('probe-play', c.name, JSON.stringify(await c.page.evaluate(process.env.PROBE_PLAY).catch((e) => e.message)));
  } else if (shots && game === 'pack') {
    await wait(5000);
    await shot(bren, 'pack-play-a');
    await shot(host, 'pack-play-a');
    await wait(9000);
    await shot(clients[2], 'pack-packed');
    // every captain flips gravity: the bag should empty toward the ceiling
    for (const c of clients) await c.page.evaluate(() => { const g = window.__app?.game; if (g?.amCaptain?.()) { g.botOff = true; g.setTilt(Math.PI, true); } }).catch(() => {});
    await wait(1600);
    await shot(clients[2], 'pack-flipped');
    await shot(host, 'pack-flipped');
    for (const c of clients) await c.page.evaluate(() => { const g = window.__app?.game; if (g?.amCaptain?.()) { g.setTilt(0, true); g.botOff = false; } }).catch(() => {});
  } else if (shots && game === 'arena') {
    await wait(2500);
    await shot(bren, 'arena-play-a');
    await shot(host, 'arena-play-a');
    await wait(6000);
    await shot(clients[2], 'arena-play-b');
    await shot(bren, 'arena-play-b');
    await wait(12000);
    await shot(host, 'arena-play-c');
    await shot(clients[3], 'arena-play-c');
    await wait(14000);
    await shot(bren, 'arena-play-d');
    await shot(clients[1] || host, 'arena-play-d');
    // the star K.O.'d, or the round over (he survived): don't sit through results waiting for a K.O.
    const down = await host.page.waitForFunction(() => window.__app?.game?.defeated || window.__app?.s?.phase?.name !== 'play', null, { timeout: 30000, polling: 100 }).then(() => host.page.evaluate(() => Boolean(window.__app?.game?.defeated))).catch(() => false);
    if (down) {
      await wait(300);
      await shot(clients[2], 'arena-defeat');
      await shot(bren, 'arena-defeat');
    }
  } else if (shots && game === 'trust') {
    await wait(700);
    await shot(bren, 'trust-pick');
    await shot(host, 'trust-pick');
    await host.page.waitForFunction(() => window.__app?.game?.partner, null, { timeout: 30000, polling: 50 }).catch(() => {});
    await wait(350);
    const roles = {};
    for (const c of clients) roles[c.name] = await c.page.evaluate(() => window.__app?.game?.role?.()).catch(() => null);
    log('trust roles', JSON.stringify(roles));
    const partner = clients.find((c) => roles[c.name] === 'partner');
    const juror = clients.find((c) => roles[c.name] === 'jury' && c.kind === 'phone') || clients.find((c) => roles[c.name] === 'jury');
    if (partner) await shot(partner, 'trust-decide');
    await shot(bren, 'trust-decide');
    if (juror) await shot(juror, 'trust-decide');
    if (host !== partner && host !== juror) await shot(host, 'trust-decide');
    await host.page.waitForFunction(() => (window.__app?.game?.reveal?.stage || 0) >= 4, null, { timeout: 30000, polling: 50 }).catch(() => {});
    await wait(500);
    await shot(host, 'trust-reveal');
    await shot(bren, 'trust-reveal');
    await host.page.waitForFunction(() => (window.__app?.game?.reveal?.stage || 0) >= 6, null, { timeout: 20000, polling: 50 }).catch(() => {});
    await wait(500);
    await shot(host, 'trust-outcome');
    if (partner) await shot(partner, 'trust-outcome');
  } else if (shots && game === 'custody') {
    await wait(2500);
    const roles = {};
    for (const c of clients) roles[c.name] = await c.page.evaluate(() => window.__app?.game?.myRole?.()).catch(() => null);
    log('custody roles', JSON.stringify(roles));
    const keeperPhone = clients.find((c) => roles[c.name] === 'keeper' && c.kind === 'phone');
    const runnerPhone = clients.find((c) => roles[c.name] === 'runner' && c.kind === 'phone');
    await shot(host, 'custody-play-a');
    if (runnerPhone) await shot(runnerPhone, 'custody-runner');
    if (keeperPhone) await shot(keeperPhone, 'custody-keeper');
    const squash = await host.page.waitForFunction(() => document.querySelector('.cu-toast.on.bad'), null, { timeout: 6000, polling: 60 }).then(() => true).catch(() => false);
    if (squash) {
      await wait(120);
      await shot(host, 'custody-squash');
    }
    const swapped = await bren.page.waitForFunction(() => (window.__app?.game?.view?.[window.__app.game.myTeamIdx()]?.rot || 0) >= 1, null, { timeout: 14000, polling: 100 }).then(() => true).catch(() => false);
    if (swapped) {
      await wait(1800);
      await shot(bren, 'custody-swapped');
      await shot(host, 'custody-swapped');
    }
    if ((await phaseOf(host)) === 'play') await shot(clients[2], 'custody-play-b');
  } else if (shots && game === 'stack') {
    await wait(4500);
    await shot(bren, 'stack-play-a');
    await shot(host, 'stack-play-a');
    // somebody mid-carry (glove + band), a phone if possible
    for (let k = 0; k < 60; k++) {
      const c = clients.find((x) => x !== host && x.kind === 'phone');
      const holding = c && (await c.page.evaluate(() => window.__app?.game?.my?.holding != null).catch(() => false));
      if (holding) {
        await shot(c, 'stack-holding');
        // the same moment from a teammate's screen: whose glove is that?
        const me = await c.page.evaluate(() => window.__app?.s?.you).catch(() => null);
        for (const o of clients) {
          if (o === c) continue;
          const mate = await o.page.evaluate((id) => (window.__app?.game?.team || []).includes(id), me).catch(() => false);
          if (mate) {
            log('teammate hand tags', JSON.stringify(await o.page.evaluate(() => [...(window.__app?.game?.sc?.labels?.items || [])].filter(([k]) => k.startsWith('hand:')).map(([k, it]) => [k, it.text, it.hidden ? 'hidden' : 'shown']))));
            await shot(o, 'stack-teammate-hand');
            break;
          }
        }
        break;
      }
      await wait(80);
    }
    const broke = await host.page.waitForFunction(() => /VASE/.test(document.querySelector('.sk-toast.on')?.textContent || ''), null, { timeout: 15000, polling: 60 }).then(() => true).catch(() => false);
    if (broke) {
      await wait(150);
      const brisa = clients.find((c) => c.label === 'Brisa');
      await shot(brisa || host, 'stack-vase');
    }
    await wait(7000);
    await shot(clients[2], 'stack-play-b');
    await shot(bren, 'stack-play-b');
    const settled = await host.page.waitForFunction(() => window.__app?.game?.snap?.step === 'settle', null, { timeout: 60000, polling: 80 }).then(() => true).catch(() => false);
    if (settled) {
      await wait(500);
      await shot(host, 'stack-settle');
      await shot(clients[3] || bren, 'stack-settle');
    }
  } else if (shots && game === 'pass') {
    await wait(1500);
    await shot(host, 'pass-play-a');
    await shot(bren, 'pass-play-a');
    log('top-edge elements', await bren.page.evaluate(() => [...document.querySelectorAll('body *')].filter((e) => { const r = e.getBoundingClientRect(); return r.top < 6 && r.bottom > 1 && r.left < innerWidth / 2 && r.right > innerWidth / 2 && r.width < innerWidth * 0.95 && getComputedStyle(e).visibility !== 'hidden'; }).map((e) => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return `${e.tagName}.${String(e.className).slice(0, 40)} [${Math.round(r.left)},${Math.round(r.top)},${Math.round(r.width)}x${Math.round(r.height)}] bg=${cs.backgroundColor} op=${cs.opacity}`; })).catch((e) => e.message));
    // catch somebody holding it (tray lit), one phone and one PC if possible
    const holdShot = async (want, label) => {
      for (let k = 0; k < 80; k++) {
        for (const c of clients) {
          if (want && !want(c)) continue;
          const holding = await c.page.evaluate(() => Boolean(window.__app?.game?.myProblem?.())).catch(() => false);
          if (holding) {
            await shot(c, label);
            return true;
          }
        }
        await wait(60);
      }
      return false;
    };
    await holdShot((c) => c !== host, 'pass-holding');
    await holdShot((c) => c === host, 'pass-holding');
    const burst = await host.page.waitForFunction(() => document.querySelector('.pp-toast.on'), null, { timeout: 20000, polling: 80 }).then(() => true).catch(() => false);
    if (burst) {
      await wait(250);
      await shot(host, 'pass-burst');
      await shot(clients[2], 'pass-burst');
    }
    await wait(5000);
    await shot(clients[2], 'pass-play-b');
    await shot(bren, 'pass-play-b');
  } else if (shots && game === 'elevator') {
    await wait(4500);
    await shot(host, 'elevator-play-a');
    await shot(bren, 'elevator-play-a');
    // the golden suitcase drops ~40% in. Bots grab it the instant it appears, so
    // freeze every bot's hands just before, photograph the parachute, then let go.
    const hold = (on) => Promise.all(clients.map((c) => c.page.evaluate((on) => { const g = window.__app?.game; if (g) g.botHold = on; }, on).catch(() => {})));
    await bren.page.waitForFunction(() => { const g = window.__app?.game; const v = g && [...g.items.values()].find((q) => q.def.golden); return v && v.def.at - g.gtMs() < 900; }, null, { timeout: 30000, polling: 60 }).catch(() => {});
    await hold(true);
    const gold = await bren.page.waitForFunction(() => document.querySelector('.el-toast.on.gold'), null, { timeout: 5000, polling: 60 }).then(() => true).catch(() => false);
    if (gold) {
      await wait(150);
      await shot(bren, 'elevator-golden');
      await shot(host, 'elevator-golden');
      // trace the parachute: flag on, canopy drawn, y (world px) falling slowly
      const trace = [];
      for (let k = 0; k < 8; k++) {
        trace.push(await bren.page.evaluate(() => { const v = [...(window.__app?.game?.items?.values() || [])].find((q) => q.def.golden); return v ? `${v.chuteOn ? 'C' : '-'}${v.chute?.visible ? 'v' : '-'}${Math.round(v.y)}` : 'none'; }).catch((e) => e.message));
        await wait(150);
      }
      log('golden trace', trace.join(' '));
    }
    await hold(false);
    const lost = await Promise.race(clients.map((c) => c.page.waitForFunction(() => document.querySelector('.el-toast.on.bad'), null, { timeout: 20000, polling: 60 }).then(() => c))).catch(() => null);
    if (lost) {
      await wait(120);
      await shot(lost, 'elevator-lost');
    }
    await wait(4000);
    await shot(clients[2], 'elevator-play-b');
    await shot(host, 'elevator-play-b');
    log('elevator state', JSON.stringify(await host.page.evaluate(() => { const t = window.__app?.game?.snap?.team; return t && { fl: t.fl, ab: t.ab, dr: t.dr, lost: t.lost, gz: t.gz }; }).catch((e) => e.message)));
    if (process.env.PROBE_ELEV) log('probe-elev', JSON.stringify(await host.page.evaluate(process.env.PROBE_ELEV).catch((e) => e.message)));
  } else if (shots) {
    await wait(4000);
    await shot(bren, `${game}-play-a`);
    await shot(host, `${game}-play-a`);
    await wait(6000);
    await shot(clients[2], `${game}-play-b`);
    await shot(bren, `${game}-play-b`);
    // the last-ten-seconds banner, if this game runs on a clock
    for (let i = 0; i < 300; i++) {
      const left = await host.page.evaluate(() => (window.__app?.s?.phase?.name === 'play' ? window.__app.remaining() : -1)).catch(() => -1);
      if (left == null || left < 0) break;
      if (left <= 9.6) {
        await shot(bren, `${game}-hurry`);
        break;
      }
      await wait(200);
    }
  }
  // long rounds (arena's K.O. hold) can run results out before we look
  const rph = await waitFor(host, ['results', 'gift', 'booth', 'intro', 'final'], 120000);
  if (shots && rph === 'results') {
    await wait(1800);
    log('stamp', JSON.stringify(await Promise.all([bren, host].map((c) => c.page.evaluate(() => document.querySelector('.win-stamp')?.className || 'none').catch((e) => e.message)))));
    await shot(bren, `${game}-stamp`);
    await shot(host, `${game}-stamp`);
    // the star's excuse, when he lost the round
    const exc = bren.page.locator('.excuse button').first();
    if (await exc.count().catch(() => 0)) {
      await shot(bren, `${game}-excuse-pick`);
      await exc.click({ timeout: 2000 }).catch((e) => log('excuse click', e.message));
      await wait(700);
      log('excuse', await host.page.evaluate(() => document.querySelector('.excuse-bubble')?.textContent || 'none'));
      await shot(host, `${game}-excuse`);
    }
  }
  await driver;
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
  if (process.env.TV) {
    const tv = await newClient('tv', 'pc');
    await tv.page.setViewportSize({ width: 1600, height: 900 });
    await tv.page.goto(`${BASE}/r/${code}?tv=1`);
    await wait(1500);
    await tv.page.getByRole('button', { name: /CLICK FOR MUSIC/ }).click({ timeout: 3000 }).catch(() => log('tv: no sound button'));
    tvClient = tv;
    clients.splice(clients.indexOf(tv), 1); // a watcher, not a player: no bots, no player shots
    log('tv watching', await tv.page.evaluate(() => window.__app?.s?.code));
  }
  await wait(800);
  await shot(host, 'join');
  await click(host, 'JOIN AS EVERYONE ELSE');
  await host.page.getByLabel('Your first name').fill('Luke');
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
    await c.page.getByLabel('Your first name').fill(names[i]);
    await click(c, "I'M IN");
    await waitFor(c, 'lobby');
  }
  await wait(2000);
  await shot(host, 'lobby-full');
  await shot(bren, 'lobby');

  if (scenario === 'lobby') {
    await click(host, 'Choose games');
    await wait(400);
    await shot(host, 'lineup-sheet');
    await host.page.getByRole('button', { name: /Button Custody/ }).click();
    await host.page.getByRole('button', { name: /Pass the Problem/ }).click();
    await wait(200);
    await shot(host, 'lineup-picked');
    await click(host, 'USE THESE GAMES');
    await wait(600);
    await shot(host, 'lobby-lineup');
    await shot(bren, 'lobby-lineup');
    throw 'done';
  }

  await click(host, 'START THE SHOW');
  await waitFor(host, 'intro');
  await wait(2200);
  await shot(host, 'intro');
  await shot(bren, 'intro');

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
      // the first booth: the host heckles the star, the star's phone (and the TV) shows it
      if (r === 0) {
        const ok = await host.page.evaluate(() => {
          const b = document.querySelector('.heckle');
          if (b) b.click();
          return Boolean(b);
        });
        log('heckle', ok);
        await wait(500);
        await shot(bren, 'booth-heckled');
        await shot(host, 'booth-heckle');
      }
    }
  }
  if (scenario !== 'race') {
    await waitFor(host, 'final', 90000);
    // the awards reel: first card, then the star's closing card
    await wait(1700);
    const reel = await host.page.evaluate(() => [...document.querySelectorAll('.award-card')].map((c) => c.textContent));
    log('awards', JSON.stringify(reel));
    await shot(bren, 'awards-1');
    await shot(host, 'awards-1');
    for (let i = 0; i < 40; i++) {
      const n = await host.page.evaluate(() => document.querySelector('.award-n')?.textContent || 'gone');
      if (n !== 'gone' && /FINALLY/.test(n)) {
        await wait(900);
        log('awards last', await host.page.evaluate(() => document.querySelector('.award-card')?.textContent));
        await shot(bren, 'awards-star');
        await shot(host, 'awards-star');
        break;
      }
      if (n === 'gone') break;
      await wait(500);
    }
    await wait(5000);
    await shot(host, 'final');
    await shot(bren, 'final');
  }
  log('scenario complete');
  if (errCount) {
    log(`ERRORS: ${errCount} console/page errors`);
    process.exitCode = 2;
  }
} catch (e) {
  if (e !== 'done') {
    log('FAILED:', e?.message || e);
    for (const c of clients) await shot(c, 'FAIL').catch(() => {});
    process.exitCode = 1;
  }
} finally {
  await browser.close();
}
