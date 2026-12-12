// HTTP + WebSocket server. Serves the built client from /public and runs
// every room's authoritative simulation on one 30 Hz loop.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import QRCode from 'qrcode';
import { parseClientMsg } from './protocol.js';
import { Room, MAX_PLAYERS } from './room.js';
import { giftCopy, isGiftComplete } from './store.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const publicDir = path.join(root, 'public');
const PORT = Number(process.env.PORT || 3390);
const FAST = process.env.BVE_FAST === '1';
const CODE_ALPHABET = 'BCDFGHJKMNPQRSTVWXZ';

export const rooms = new Map();

// Invite links opened from the host PC's "localhost" must point phones at the
// PC's network address instead.
function lanAddress() {
  const nets = os.networkInterfaces();
  const cands = [];
  for (const list of Object.values(nets)) for (const n of list || []) if (n.family === 'IPv4' && !n.internal) cands.push(n.address);
  return cands.find((a) => a.startsWith('192.168.')) || cands.find((a) => a.startsWith('10.')) || cands[0] || null;
}
const LAN_ORIGIN = process.env.PUBLIC_URL || (lanAddress() ? `http://${lanAddress()}:${PORT}` : null);

function makeCode() {
  for (let tries = 0; tries < 1000; tries++) {
    let c = '';
    for (let i = 0; i < 4; i++) c += CODE_ALPHABET[crypto.randomInt(CODE_ALPHABET.length)];
    if (!rooms.has(c)) return c;
  }
  throw new Error('no codes left');
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
  '.mp3': 'audio/mpeg',
};

function sendFile(res, file, cache = 'no-cache') {
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) {
      res.writeHead(404, { 'content-type': 'text/plain' });
      res.end('Not found');
      return;
    }
    const etag = `"${st.size.toString(16)}-${st.mtimeMs.toString(16)}"`;
    res.writeHead(200, {
      'content-type': MIME[path.extname(file)] || 'application/octet-stream',
      'cache-control': cache,
      etag,
      'x-content-type-options': 'nosniff',
    });
    fs.createReadStream(file).pipe(res);
  });
}

const server = http.createServer(async (req, res) => {
  let url, p;
  try {
    // "//x" would parse as a host and a bad % escape throws: either one used to crash the server
    url = new URL(String(req.url || '/').replace(/^\/{2,}/, '/'), 'http://x');
    p = decodeURIComponent(url.pathname);
  } catch {
    res.writeHead(400);
    res.end();
    return;
  }
  if (p === '/healthz') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true, rooms: rooms.size }));
    return;
  }
  if (p === '/qr.svg') {
    const text = (url.searchParams.get('u') || '').slice(0, 300);
    try {
      const svg = await QRCode.toString(text || 'https://example.com', { type: 'svg', margin: 1, color: { dark: '#1B1147', light: '#FFF6E6' }, errorCorrectionLevel: 'M' });
      res.writeHead(200, { 'content-type': 'image/svg+xml', 'cache-control': 'max-age=3600' });
      res.end(svg);
    } catch {
      res.writeHead(400);
      res.end();
    }
    return;
  }
  if (p === '/' || /^\/r\/[A-Za-z]{4,6}\/?$/.test(p) || p === '/new' || p === '/gift' || p === '/tv') {
    sendFile(res, path.join(publicDir, 'index.html'));
    return;
  }
  const file = path.normalize(path.join(publicDir, p));
  if (!file.startsWith(publicDir)) {
    res.writeHead(403);
    res.end();
    return;
  }
  sendFile(res, file, p.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : p.startsWith('/audio/') && p.endsWith('.mp3') ? 'public, max-age=86400' : 'no-cache');
});

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 4096 });

function send(sock, msg) {
  if (sock.readyState === 1) sock.send(JSON.stringify(msg));
}

function roomPreview(room, token) {
  const star = room.starId ? room.players.get(room.starId) : null;
  return {
    code: room.code,
    kind: room.kind,
    starName: room.starName(),
    starTaken: Boolean(star),
    starConnected: Boolean(star?.connected),
    players: [...room.players.values()].map((p) => ({ id: p.id, name: p.name, design: p.design, isStar: p.isStar, connected: p.connected })),
    phase: room.phase.name,
    full: room.players.size >= MAX_PLAYERS,
    youAreIn: Boolean(token && room.playerByToken(token)),
    youAreStar: Boolean(token && star && star.token === token),
    maxPlayers: MAX_PLAYERS,
  };
}

wss.on('connection', (sock) => {
  sock.token = null;
  sock.room = null;
  sock.bucket = 120;
  sock.bucketT = Date.now();
  sock.isAlive = true;
  sock.on('pong', () => (sock.isAlive = true));

  // A bug in one handler logs and drops that message; it must not stop the show for every room.
  sock.on('message', (raw) => {
    try {
      onMessage(raw);
    } catch (e) {
      console.error('[ws] message error', e);
    }
  });
  function onMessage(raw) {
    // per-socket rate limit
    const now = Date.now();
    sock.bucket = Math.min(120, sock.bucket + ((now - sock.bucketT) / 1000) * 80);
    sock.bucketT = now;
    if (sock.bucket < 1) return;
    sock.bucket -= 1;

    const parsed = parseClientMsg(String(raw));
    if (!parsed.ok) return;
    const msg = parsed.msg;

    if (msg.t === 'ping') return send(sock, { t: 'pong', c: msg.c, s: Date.now() });

    if (msg.t === 'hello') {
      const tok = typeof msg.token === 'string' && /^[A-Za-z0-9_-]{16,64}$/.test(msg.token) ? msg.token : crypto.randomBytes(18).toString('base64url');
      sock.token = tok;
      sock.device = msg.device || 'phone';
      const gift = giftCopy();
      return send(sock, { t: 'hello', token: tok, server: Date.now(), giftDone: isGiftComplete(gift.giftId), starName: gift.starName, lanOrigin: LAN_ORIGIN });
    }
    if (!sock.token) return;

    switch (msg.t) {
      case 'create': {
        const code = makeCode();
        const room = new Room({ code, kind: msg.kind, creatorToken: sock.token, fast: FAST });
        rooms.set(code, room);
        return send(sock, { t: 'created', code, preview: roomPreview(room, sock.token) });
      }
      case 'peek': {
        const room = rooms.get(msg.code.toUpperCase());
        if (!room) return send(sock, { t: 'peek', code: msg.code.toUpperCase(), missing: true });
        const pv = roomPreview(room, sock.token);
        send(sock, { t: 'peek', code: room.code, preview: pv });
        // A returning browser goes straight back in.
        if (pv.youAreIn) attach(sock, room, null, null);
        return;
      }
      case 'watch': {
        const room = rooms.get(msg.code.toUpperCase());
        if (!room) return send(sock, { t: 'joinErr', code: 'missing', message: `There's no room called ${msg.code.toUpperCase()}.` });
        if (sock.room && sock.room !== room) sock.room.disconnect(sock);
        sock.room = room;
        room.addWatcher(sock);
        return send(sock, { t: 'watching', code: room.code });
      }
      case 'join': {
        const room = rooms.get(msg.code.toUpperCase());
        if (!room) return send(sock, { t: 'joinErr', code: 'missing', message: `There's no room called ${msg.code.toUpperCase()}. Check the code with your host.` });
        return attach(sock, room, msg.name, msg.seat);
      }
    }

    const room = sock.room;
    if (!room) return;
    if (sock.watching) return; // a TV has no seat: it sends nothing but pings
    const p = room.playerByToken(sock.token);
    if (!p || p.sock !== sock) return;
    switch (msg.t) {
      case 'leave':
        room.leave(p);
        sock.room = null;
        return send(sock, { t: 'left' });
      case 'rename':
        if (room.phase.name === 'lobby' && !(p.isStar && room.kind === 'gift')) {
          const n = (msg.name || '').trim();
          if (n) {
            p.name = room.uniqueName(n.slice(0, 14), p.id);
            room.touch();
          }
        }
        return;
      case 'shuffleLook':
        if (room.phase.name === 'lobby' && !p.isStar) {
          room.shuffleLook(p);
        }
        return;
      case 'device':
        p.device = msg.device;
        room.touch();
        return;
      case 'host':
        return room.onHost(p, msg);
      case 'ready':
        return room.onReady(p, msg.on !== false);
      case 'pair':
        return room.onPairRequest(p, msg.target);
      case 'pledge':
        return room.onPledge(p, msg.text);
      case 'excuse':
        return room.onExcuse(p, msg.text);
      case 'producer':
        return room.onProducer(p, msg);
      case 'offer':
        return room.onOffer(p, msg.accept);
      case 'react':
        return room.onReact(p, msg.r);
      case 'heckle':
        return room.onHeckle(p, msg.i);
      case 'giftContinue':
        return room.onGiftContinue(p);
      case 'item':
      case 'itemPick':
      case 'itemLock':
        return room.game?.onItemMsg?.(p.id, msg);
      case 'in':
        return room.onGameInput(p, msg);
    }
  }

  sock.on('close', () => {
    if (sock.room) sock.room.disconnect(sock);
  });
});

function attach(sock, room, name, seat) {
  if (sock.room && sock.room !== room) sock.room.disconnect(sock);
  if (sock.watching) sock.room?.disconnect(sock);
  const existing = room.playerByToken(sock.token);
  if (!existing && name == null) return;
  if (existing?.sock && existing.sock !== sock && existing.sock.readyState === 1) {
    // Same browser opened a second tab: the newest tab takes over the seat.
    send(existing.sock, { t: 'released', message: 'This seat was opened in another tab.' });
    existing.sock.room = null;
  }
  const r = room.join(sock.token, name ?? existing?.name ?? '', seat ?? (existing?.isStar ? 'star' : 'guest'), sock, sock.device);
  if (!r.ok) return send(sock, { t: 'joinErr', code: r.code, message: r.message });
  sock.room = room;
  send(sock, { t: 'joined', code: room.code, you: r.player.id, rejoined: Boolean(r.rejoined) });
  room.dirty = true;
  room.flush();
  if (room.game && ['reveal', 'countdown', 'play', 'equip'].includes(room.phase.name)) room.sendGameInit(r.player);
}

// Main loop: 30 Hz authoritative ticks for every room.
let last = Date.now();
setInterval(() => {
  const now = Date.now();
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  for (const room of rooms.values()) {
    try {
      room.tick(now, dt);
    } catch (e) {
      console.error(`[room ${room.code}] tick error`, e);
    }
  }
}, 1000 / 30);

// Heartbeat + cleanup of abandoned rooms.
setInterval(() => {
  for (const s of wss.clients) {
    if (!s.isAlive) {
      s.terminate();
      continue;
    }
    s.isAlive = false;
    try {
      s.ping();
    } catch {}
  }
  const now = Date.now();
  for (const [code, room] of rooms) {
    const anyone = [...room.players.values()].some((p) => p.connected);
    if (!anyone && now - room.lastActivity > 3 * 3600 * 1000) rooms.delete(code);
  }
}, 15000);

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Brennan vs. Everybody running on http://localhost:${PORT}`);
  if (LAN_ORIGIN) console.log(`Phones on this Wi-Fi: ${LAN_ORIGIN}`);
  try {
    fs.mkdirSync(path.join(root, 'data'), { recursive: true });
    fs.writeFileSync(path.join(root, 'data', `server-${PORT}.pid`), String(process.pid));
  } catch {}
});
