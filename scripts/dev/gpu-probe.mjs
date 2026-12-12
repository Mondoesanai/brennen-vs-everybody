import { chromium } from 'playwright';
for (const args of [['--use-angle=d3d11','--enable-gpu','--ignore-gpu-blocklist'], ['--use-gl=angle','--use-angle=d3d11','--ignore-gpu-blocklist','--enable-gpu-rasterization'], []]) {
  for (const headless of [true]) {
    const b = await chromium.launch({ headless, args });
    const p = await b.newPage();
    const r = await p.evaluate(() => { const c = document.createElement('canvas'); const gl = c.getContext('webgl2'); if (!gl) return 'no gl'; const e = gl.getExtension('WEBGL_debug_renderer_info'); return e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER); });
    console.log(headless, args.join(' '), '=>', r);
    await b.close();
  }
}
