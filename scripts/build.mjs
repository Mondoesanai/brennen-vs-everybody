// Bundles the client into /public with esbuild.
import * as esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'public');
fs.mkdirSync(out, { recursive: true });
fs.copyFileSync(path.join(root, 'client', 'index.html'), path.join(out, 'index.html'));
fs.writeFileSync(
  path.join(out, 'favicon.svg'),
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="16" fill="#2A1878"/><path d="M14 24l9 8 9-14 9 14 9-8-4 22H18z" fill="#FFC23D"/><circle cx="32" cy="50" r="3" fill="#FF6B57"/></svg>`,
);

// The sound kit (licensed samples + manifest) ships as plain files.
const audioSrc = path.join(root, 'client', 'audio');
if (fs.existsSync(audioSrc)) {
  const audioOut = path.join(out, 'audio');
  fs.mkdirSync(audioOut, { recursive: true });
  for (const f of fs.readdirSync(audioSrc)) if (/\.(mp3|json)$/.test(f)) fs.copyFileSync(path.join(audioSrc, f), path.join(audioOut, f));
}

const watch = process.argv.includes('--watch');
const opts = {
  entryPoints: { app: path.join(root, 'client', 'src', 'main.js') },
  bundle: true,
  format: 'esm',
  target: ['es2020', 'safari15'],
  outdir: out,
  minify: !watch && !process.env.BVE_DEBUG,
  sourcemap: watch ? 'inline' : false,
  loader: { '.woff2': 'file', '.woff': 'file' },
  assetNames: 'assets/[name]-[hash]',
  logLevel: 'info',
  legalComments: 'none',
};
// CSS is bundled from its own entry so fonts resolve from node_modules.
const cssOpts = { ...opts, entryPoints: { app: path.join(root, 'client', 'styles', 'main.css') } };

if (watch) {
  const a = await esbuild.context(opts);
  const b = await esbuild.context(cssOpts);
  await a.watch();
  await b.watch();
  console.log('watching…');
} else {
  await esbuild.build(opts);
  await esbuild.build(cssOpts);
}
