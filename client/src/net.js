// WebSocket client: reconnects with backoff, keeps a synced server clock,
// and replays the session token so a refresh lands back in the same seat.

const listeners = new Map();
let sock = null;
let backoff = 400;
let token = null;
let wantOpen = true;
let pingTimer = null;
const samples = [];

export const net = {
  status: 'connecting', // connecting | open | reconnecting
  offset: 0, // serverNow - localNow (ms)
  rtt: 120,
  token: null,
};

export function on(type, fn) {
  if (!listeners.has(type)) listeners.set(type, new Set());
  listeners.get(type).add(fn);
  return () => listeners.get(type).delete(fn);
}

function emit(type, msg) {
  listeners.get(type)?.forEach((fn) => {
    try {
      fn(msg);
    } catch (e) {
      console.error(e);
    }
  });
}

function tokenKey() {
  // ?as=N gives a separate identity per tab for local testing.
  const as = new URLSearchParams(location.search).get('as');
  return as ? `bve_token_${as}` : 'bve_token';
}

export function serverNow() {
  return Date.now() + net.offset;
}

export function send(msg) {
  if (sock && sock.readyState === 1) {
    sock.send(JSON.stringify(msg));
    return true;
  }
  return false;
}

function setStatus(s) {
  net.status = s;
  emit('status', s);
}

export function connect(device) {
  token = localStorage.getItem(tokenKey());
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  sock = new WebSocket(`${proto}://${location.host}/ws`);
  sock.onopen = () => {
    backoff = 400;
    sock.send(JSON.stringify({ t: 'hello', token, device }));
    startPings();
  };
  sock.onmessage = (ev) => {
    let msg;
    try {
      msg = JSON.parse(ev.data);
    } catch {
      return;
    }
    if (msg.t === 'pong') {
      const now = Date.now();
      const rtt = now - msg.c;
      samples.push({ rtt, off: msg.s - (msg.c + rtt / 2) });
      if (samples.length > 12) samples.shift();
      // Use the lowest-latency samples for the offset estimate.
      const best = samples.slice().sort((a, b) => a.rtt - b.rtt).slice(0, 4);
      net.offset = best.reduce((s, x) => s + x.off, 0) / best.length;
      net.rtt = best.reduce((s, x) => s + x.rtt, 0) / best.length;
      return;
    }
    if (msg.t === 'hello') {
      token = msg.token;
      net.token = token;
      localStorage.setItem(tokenKey(), token);
      net.offset = msg.server - Date.now();
      setStatus('open');
    }
    emit(msg.t, msg);
    emit('*', msg);
  };
  sock.onclose = () => {
    stopPings();
    if (!wantOpen) return;
    setStatus('reconnecting');
    setTimeout(() => connect(device), backoff);
    backoff = Math.min(4000, backoff * 1.6);
  };
  sock.onerror = () => {};
}

function startPings() {
  stopPings();
  let n = 0;
  const ping = () => {
    send({ t: 'ping', c: Date.now() });
    n++;
    pingTimer = setTimeout(ping, n < 6 ? 250 : 2000);
  };
  ping();
}

function stopPings() {
  if (pingTimer) clearTimeout(pingTimer);
  pingTimer = null;
}
