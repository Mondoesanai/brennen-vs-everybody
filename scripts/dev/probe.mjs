import { chromium, devices } from 'playwright';
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const ctx = await browser.newContext({ ...devices['iPhone 13'] });
const page = await ctx.newPage();
page.on('console', (m) => console.log('[console]', m.type(), m.text()));
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
const t0 = Date.now();
await page.goto(process.argv[2] || 'http://localhost:3390/', { waitUntil: 'commit' });
for (let i = 0; i < 10; i++) {
  await new Promise(r => setTimeout(r, 1000));
  const st = await page.evaluate(() => ({ rs: document.readyState, scr: window.__app?.screenKey, fps: 0 })).catch(e => 'eval-fail ' + e.message);
  console.log(i, Date.now() - t0, JSON.stringify(st));
}
await page.screenshot({ path: 'shots/probe.png' });
await browser.close();
