import { initEngine } from './render/engine.js';
import { App } from './ui/app.js';
import { on, send } from './net.js';

const canvas = document.getElementById('world');
try {
  initEngine(canvas);
} catch (e) {
  document.body.classList.add('no-webgl');
  console.error('WebGL unavailable', e);
}

// Keep a CSS var for the real visible height (mobile browser chrome).
const setVh = () => document.documentElement.style.setProperty('--vh', `${(window.visualViewport?.height || window.innerHeight) / 100}px`);
setVh();
window.visualViewport?.addEventListener('resize', setVh);
window.addEventListener('resize', setVh);

const app = new App();
window.__app = app;
window.__net = { send };
on('hello', (m) => {
  if (m.lanOrigin) app.lanOrigin = m.lanOrigin;
});
document.fonts?.load('80px "Lilita One"').finally(() => {
  app.stage.stage.redrawSign(app.starName);
});
app.start();
