// A room: roster, the reserved featured seat, the server-owned phase machine,
// score ledger, producer deals, and the per-player private views.
import { buildAwards } from './awards.js';
import crypto from 'node:crypto';
import { GAMES, PHASE_TIMES, EXTENDED_FACTOR, FIRST_MATCH_ORDER, REGULAR_GAMES, FINALE, PRODUCER, sub, forceWindow } from '../shared/games.js';
import { DESIGNS, STAR_DESIGN, pickDesign } from '../shared/characters.js';
import { rankAndPay, rankDirect } from '../shared/scoring.js';
import { makeRng, randomSeed } from '../shared/rng.js';
import { Ledger } from './ledger.js';
import { Pairing } from './pairing.js';
import { cleanName } from './protocol.js';
import { createGame, AVAILABLE } from './games/index.js';
import { buildReceipts, introLine } from './narrator.js';
import { giftCopy, isGiftComplete, markGiftComplete } from './store.js';

export const MAX_PLAYERS = 16;
export const MIN_PLAYERS = Number(process.env.BVE_MIN_PLAYERS || 4);
const HOST_HANDOFF_MS = 15000;

const newId = () => crypto.randomBytes(5).toString('base64url');

/** The identity a shared screen views the room as: no seat, no secrets. */
const TV_VIEWER = Object.freeze({ id: 'tv', isStar: false });

export class Room {
  constructor({ code, kind, creatorToken, fast = false }) {
    this.watchers = new Set();
    this.code = code;
    this.kind = kind; // 'gift' | 'group'
    this.createdAt = Date.now();
    this.creatorToken = creatorToken;
    this.players = new Map();
    this.hostId = null;
    this.starId = null;
    this.phase = { name: 'lobby', startedAt: Date.now(), endsAt: null };
    this.match = null;
    this.matchCount = 0;
    this.settings = { extended: false, fast, narration: false, trust: true, lineup: null };
    this.version = 1;
    this.sentVersion = new Map();
    this.game = null;
    this.lastGameSnap = 0;
    this.gift = kind === 'gift' ? giftCopy() : null;
    this.lastActivity = Date.now();
    this.hostGoneSince = null;
    this.dirty = true;
  }

  // ───────────── roster ─────────────

  touch() {
    this.version++;
    this.dirty = true;
    this.lastActivity = Date.now();
  }

  starName() {
    if (this.starId && this.players.get(this.starId)) return this.players.get(this.starId).name;
    return this.kind === 'gift' ? this.gift?.starName || 'Brennan' : 'the Star';
  }

  rosterIds() {
    return [...this.players.values()].filter((p) => !p.waiting).map((p) => p.id);
  }

  playerByToken(token) {
    for (const p of this.players.values()) if (p.token === token) return p;
    return null;
  }

  /** Join or rejoin. Returns {ok, player} or {ok:false, code, message}. */
  join(token, rawName, seat, sock, device) {
    const existing = this.playerByToken(token);
    if (existing) {
      // Reconnect: same browser gets its seat back. Never a second star seat.
      existing.connected = true;
      existing.sock = sock;
      existing.goneAt = null;
      if (device) existing.device = device;
      if (seat === 'star' && !existing.isStar && this.phase.name === 'lobby') {
        const r = this.claimStar(existing);
        if (!r.ok) return r;
      }
      if (seat === 'guest' && existing.isStar && this.phase.name === 'lobby' && this.kind === 'group') {
        // allowed to step out of the spotlight in a group room before starting
      }
      const n = cleanName(rawName);
      if (n && !existing.isStar && this.phase.name === 'lobby') existing.name = this.uniqueName(n, existing.id);
      this.touch();
      return { ok: true, player: existing, rejoined: true };
    }
    const connectedCount = [...this.players.values()].length;
    if (connectedCount >= MAX_PLAYERS) return { ok: false, code: 'full', message: `This room is full (${MAX_PLAYERS} players).` };
    let name = cleanName(rawName);
    const wantsStar = seat === 'star';
    if (wantsStar) {
      if (this.starId) return { ok: false, code: 'star_taken', message: `${this.starName()} has already arrived.` };
      if (this.kind === 'gift') name = this.gift?.starName || 'Brennan';
    }
    if (!name) return { ok: false, code: 'name', message: 'Type a nickname first.' };
    const inMatch = this.phase.name !== 'lobby';
    const taken = [...this.players.values()].map((p) => p.design);
    const design = wantsStar && this.kind === 'gift' ? STAR_DESIGN.id : pickDesign(taken, this.players.size + (crypto.randomBytes(1)[0] % 5)).id;
    const p = {
      id: newId(),
      token,
      name: this.uniqueName(name, null),
      design,
      isStar: false,
      connected: true,
      sock,
      device: device || 'phone',
      joinedAt: Date.now(),
      waiting: inMatch,
      ready: false,
      goneAt: null,
    };
    this.players.set(p.id, p);
    if (wantsStar) {
      const r = this.claimStar(p);
      if (!r.ok) {
        this.players.delete(p.id);
        return r;
      }
    }
    if (!this.hostId && token === this.creatorToken) this.hostId = p.id;
    if (!this.hostId) this.hostId = p.id;
    this.touch();
    this.broadcastEvent({ e: 'joined', id: p.id, star: p.isStar });
    return { ok: true, player: p };
  }

  claimStar(p) {
    // Single-threaded event loop: this check-and-set is atomic per message.
    if (this.starId && this.starId !== p.id) return { ok: false, code: 'star_taken', message: `${this.starName()} has already arrived.` };
    if (this.phase.name !== 'lobby' && !p.isStar) return { ok: false, code: 'started', message: 'The featured seat is locked during a match.' };
    this.starId = p.id;
    p.isStar = true;
    if (this.kind === 'gift') {
      p.name = this.gift?.starName || 'Brennan';
      p.design = STAR_DESIGN.id;
    } else {
      p.design = STAR_DESIGN.id;
    }
    return { ok: true };
  }

  shuffleLook(p) {
    const taken = new Set([...this.players.values()].filter((q) => q.id !== p.id).map((q) => q.design));
    const idx = DESIGNS.findIndex((d) => d.id === p.design);
    for (let i = 1; i <= DESIGNS.length; i++) {
      const d = DESIGNS[(idx + i + DESIGNS.length) % DESIGNS.length];
      if (!taken.has(d.id)) {
        p.design = d.id;
        break;
      }
    }
    this.touch();
  }

  uniqueName(name, selfId) {
    const names = new Set([...this.players.values()].filter((p) => p.id !== selfId).map((p) => p.name.toLowerCase()));
    if (!names.has(name.toLowerCase())) return name;
    for (let i = 2; i < 20; i++) {
      const n = `${Array.from(name).slice(0, 12).join('')} ${i}`;
      if (!names.has(n.toLowerCase())) return n;
    }
    return name;
  }

  releaseStar() {
    if (!this.starId || this.phase.name !== 'lobby') return false;
    const p = this.players.get(this.starId);
    this.starId = null;
    if (p) {
      p.isStar = false;
      const taken = [...this.players.values()].filter((q) => q.id !== p.id).map((q) => q.design);
      p.design = pickDesign(taken, 1).id;
      if (this.kind === 'gift') {
        // They claimed Brennan's seat by mistake: send them back to pick a nickname.
        this.sendTo(p, { t: 'released', message: 'The host opened the Brennan seat again. Pick a nickname to rejoin.' });
        this.players.delete(p.id);
        if (this.hostId === p.id) this.hostId = this.firstConnectedId();
      }
    }
    this.touch();
    return true;
  }

  firstConnectedId() {
    for (const p of this.players.values()) if (p.connected) return p.id;
    return this.players.size ? [...this.players.keys()][0] : null;
  }

  disconnect(sock) {
    if (this.watchers.delete(sock)) {
      sock.watching = false;
      this.touch();
      return;
    }
    for (const p of this.players.values()) {
      if (p.sock === sock) {
        p.connected = false;
        p.sock = null;
        p.goneAt = Date.now();
        this.game?.onDisconnect?.(p.id);
        if (this.phase.name === 'lobby' && !p.isStar && p.id !== this.hostId) {
          // Lobby leavers keep their seat briefly in case it was a refresh.
        }
        this.touch();
      }
    }
  }

  leave(p) {
    if (this.phase.name === 'lobby' || p.waiting) {
      if (p.isStar) this.starId = null;
      this.players.delete(p.id);
      if (this.hostId === p.id) this.hostId = this.firstConnectedId();
    } else {
      p.connected = false;
      p.sock = null;
      p.goneAt = Date.now();
    }
    this.touch();
  }

  // ───────────── messaging ─────────────

  sendTo(p, msg) {
    if (p?.sock && p.sock.readyState === 1) {
      try {
        p.sock.send(typeof msg === 'string' ? msg : JSON.stringify(msg));
      } catch {}
    }
  }

  broadcast(msg) {
    const s = JSON.stringify(msg);
    for (const p of this.players.values()) this.sendTo(p, s);
    for (const w of this.watchers) this.sendTo({ sock: w }, s);
  }

  // ───── shared screens (TV mode) ─────
  // A TV sees exactly what a seatless spectator may see: the public view.
  addWatcher(sock) {
    sock.watching = true;
    this.watchers.add(sock);
    this.sendTo({ sock }, { t: 'state', v: this.version, s: this.viewFor(TV_VIEWER) });
    this.touch();
  }

  broadcastEvent(ev) {
    this.broadcast({ t: 'ev', ...ev });
  }

  flush() {
    if (!this.dirty) return;
    this.dirty = false;
    for (const p of this.players.values()) {
      if (!p.connected) continue;
      this.sendTo(p, { t: 'state', v: this.version, s: this.viewFor(p) });
    }
    if (this.watchers.size) {
      const s = JSON.stringify({ t: 'state', v: this.version, s: this.viewFor(TV_VIEWER) });
      for (const w of this.watchers) this.sendTo({ sock: w }, s);
    }
  }

  // ───────────── timing ─────────────

  dur(name) {
    let d = PHASE_TIMES[name] ?? 5;
    if (this.settings.extended && ['howto', 'pairing', 'producer', 'offer', 'booth', 'results', 'equip'].includes(name)) d *= EXTENDED_FACTOR;
    if (this.settings.fast) d = Math.max(0.6, d * 0.12);
    return d;
  }

  setPhase(name, seconds, extra = {}) {
    const now = Date.now();
    this.phase = { name, startedAt: now, endsAt: seconds ? now + seconds * 1000 : null, ...extra };
    this.touch();
  }

  // ───────────── match flow ─────────────

  canStart() {
    const roster = [...this.players.values()].filter((p) => p.connected || !p.goneAt || Date.now() - p.goneAt < 30000);
    if (roster.length < MIN_PLAYERS) return { ok: false, message: `Need at least ${MIN_PLAYERS} players.` };
    if (!this.starId) return { ok: false, message: this.kind === 'gift' ? 'Waiting for Brennan to take his seat.' : 'Pick someone to be the star first.' };
    return { ok: true };
  }

  startMatch() {
    const c = this.canStart();
    if (!c.ok) return c;
    for (const p of this.players.values()) {
      p.waiting = false;
      p.ready = false;
    }
    this.matchCount++;
    const first = this.matchCount === 1;
    const rng = makeRng(randomSeed());
    const avail = (g) => AVAILABLE.includes(g);
    // First match: the five launch games in teaching order. After that, four
    // from the whole library, then the arena, never repeating a game.
    let order = first ? FIRST_MATCH_ORDER.slice() : [...rng.shuffle(REGULAR_GAMES.filter(avail)).slice(0, 4), 'arena'];
    // The host can choose the lineup (1-4 games); the arena always closes it.
    const picks = (this.settings.lineup || []).filter((g) => REGULAR_GAMES.includes(g) && avail(g));
    if (picks.length) order = [...new Set(picks)].slice(0, 4).concat('arena');
    order = order.filter(avail);
    if (this.settings.trust && avail(FINALE)) order.push(FINALE);
    // Development only: BVE_DEV_ORDER=maze,arena runs just those rounds.
    const devOrder = (process.env.BVE_DEV_ORDER || '').split(',').map((s) => s.trim()).filter(avail);
    if (devOrder.length) order = devOrder;
    this.match = {
      id: newId(),
      n: this.matchCount,
      first,
      order,
      round: -1,
      roster: [...this.players.keys()],
      ledger: new Ledger(),
      events: [],
      tokens: PRODUCER.startTokens,
      reserved: 0,
      deal: null,
      deals: [],
      paidSabotage: new Set(),
      lastTarget: null,
      forced: null,
      pledges: {},
      groupsByRound: {},
      results: [],
      reactions: [],
      prevRanks: {},
    };
    this.nextRound();
    return { ok: true };
  }

  logEvent(ev) {
    this.match?.events.push({ round: this.match.round, at: Date.now(), ...ev });
  }

  currentGameId() {
    return this.match ? this.match.order[this.match.round] : null;
  }

  nextRound() {
    const m = this.match;
    m.round++;
    for (const p of this.players.values()) p.ready = false;
    if (m.round >= m.order.length) {
      this.finishMatch();
      return;
    }
    // someone who joined mid-match plays from this game on
    for (const p of this.players.values()) {
      if (!p.waiting || !p.connected) continue;
      p.waiting = false;
      if (!m.roster.includes(p.id)) m.roster.push(p.id);
    }
    m.deal = null;
    m.pairing = null;
    m.groups = null;
    this.game?.stop?.();
    this.game = null;
    m.seed = randomSeed();
    this.setPhase('intro', this.dur('intro'), { line: introLine(this, this.currentGameId()) });
  }

  rosterPlayers() {
    return this.match.roster.map((id) => this.players.get(id)).filter(Boolean);
  }

  activeRoster() {
    // Connected (or only briefly gone) roster members.
    return this.rosterPlayers().filter((p) => p.connected || (p.goneAt && Date.now() - p.goneAt < 20000));
  }

  advance() {
    const m = this.match;
    const name = this.phase.name;
    const gid = this.currentGameId();
    const g = GAMES[gid];
    switch (name) {
      case 'intro':
        this.setPhase('howto', this.dur('howto'));
        break;
      case 'howto':
        if (g.pairing) this.startPairing();
        else if (gid === 'arena') this.startEquip();
        else if (g.finale) this.startFinale();
        else this.startCountdown();
        break;
      case 'pairing':
        this.finishPairing();
        break;
      case 'producer':
        if (m.deal && m.deal.status === 'offered') this.setPhase('offer', this.dur('offer'));
        else this.afterDeals();
        break;
      case 'offer':
        if (m.deal && m.deal.status === 'offered') this.resolveOffer(false, true);
        this.afterDeals();
        break;
      case 'reveal':
        this.startCountdown(true);
        break;
      case 'equip':
        this.game?.lockAll?.();
        this.startCountdown(true);
        break;
      case 'countdown':
        this.game.begin(Date.now());
        this.setPhase('play', null, { gameStart: Date.now(), gameEnds: Date.now() + this.game.duration * 1000 });
        break;
      case 'play':
        this.finishRound();
        break;
      case 'results':
        if (m.round === 0 && this.giftPending()) this.setPhase('gift', this.settings.fast ? 1 : PHASE_TIMES.gift * 3);
        else this.afterResults();
        break;
      case 'gift':
        this.completeGift();
        this.afterResults();
        break;
      case 'booth':
        this.nextRound();
        break;
      default:
        break;
    }
  }

  // Pairing ------------------------------------------------------------

  startPairing() {
    const m = this.match;
    const roster = this.match.roster.filter((id) => this.players.has(id));
    m.pairing = new Pairing(roster, m.seed ^ 0xa11, m.forced?.round === m.round ? [m.forced.ids] : []);
    if (m.forced?.round === m.round) this.logEvent({ type: 'forced_pair', ids: m.forced.ids, line: m.forced.line });
    this.setPhase('pairing', this.dur('pairing'));
  }

  onPairRequest(p, target) {
    const m = this.match;
    if (this.phase.name !== 'pairing' || !m.pairing) return;
    const r = m.pairing.request(p.id, target);
    if (r === 'paired') {
      this.broadcastEvent({ e: 'paired', ids: m.pairing.partnerOf(p.id) });
    } else if (r === 'requested') {
      const t = this.players.get(target);
      this.sendTo(t, { t: 'ev', e: 'requested', from: p.id });
    }
    this.touch();
    if (m.pairing.isSettled() && Date.now() - this.phase.startedAt > 1500) {
      // Everyone found someone: shorten the remaining wait.
      const soon = Date.now() + 1200;
      if (!this.phase.endsAt || this.phase.endsAt > soon) this.phase.endsAt = soon;
    }
  }

  finishPairing() {
    const m = this.match;
    const groups = m.pairing.resolve();
    m.groups = groups;
    m.groupsByRound[m.round] = groups;
    for (const ev of m.pairing.log) this.logEvent({ type: 'pair_' + ev.type, ...ev });
    this.broadcastEvent({ e: 'groups', groups });
    if (this.dealAvailable()) {
      this.setPhase('producer', this.dur('producer'));
    } else {
      this.afterDeals();
    }
  }

  // Producer deals -----------------------------------------------------

  dealAvailable() {
    const m = this.match;
    const def = GAMES[this.currentGameId()].deal;
    if (!def) return false;
    const star = this.players.get(this.starId);
    if (!star || !star.connected) return false;
    const minCost = Math.min(...def.offers.map((o) => o.cost));
    if (m.tokens - m.reserved < minCost) return false;
    return this.eligibleTargets().length > 0;
  }

  eligibleTargets() {
    const m = this.match;
    return m.roster.filter((id) => {
      const p = this.players.get(id);
      if (!p || !p.connected) return false;
      if (id === this.starId) return false;
      if (m.paidSabotage.has(id)) return false;
      if (m.lastTarget === id) return false;
      const grp = (m.groups || []).find((g) => g.includes(id));
      if (!grp || grp.length < 2) return false; // needs a partner/rival to betray
      return true;
    });
  }

  /** The contestant one place above `id` on the scoreboard (never the star), or the closest below. */
  rivalAbove(id) {
    const m = this.match;
    const totals = m.ledger.totals(m.roster);
    const others = m.roster.filter((x) => x !== id && x !== this.starId && this.players.get(x)?.connected);
    if (!others.length) return m.roster.find((x) => x !== id) || null;
    const mine = totals[id] ?? 0;
    const above = others.filter((x) => totals[x] >= mine).sort((a, b) => totals[a] - totals[b]);
    if (above.length) return above[0];
    return others.sort((a, b) => totals[b] - totals[a])[0];
  }

  onProducer(p, msg) {
    const m = this.match;
    if (p.id !== this.starId) return;
    if (this.phase.name === 'producer') {
      if (m.deal) return;
      if (msg.a === 'pass') {
        m.deal = { status: 'none', round: m.round };
        this.logEvent({ type: 'producer_pass', private: true });
      } else if (msg.a === 'offer') {
        const def = GAMES[this.currentGameId()].deal;
        const offer = def.offers.find((o) => o.tier === (msg.tier || def.offers[0].tier)) || def.offers[0];
        if (!this.eligibleTargets().includes(msg.target)) return;
        if (m.tokens - m.reserved < offer.cost) return;
        const grp = m.groups.find((g) => g.includes(msg.target));
        const rivalId = def.rival === 'above' ? this.rivalAbove(msg.target) : grp.find((id) => id !== msg.target);
        m.reserved += offer.cost;
        m.deal = {
          id: newId(),
          round: m.round,
          game: this.currentGameId(),
          recipientId: msg.target,
          rivalId,
          partnerIds: grp.filter((id) => id !== msg.target),
          cost: offer.cost,
          reward: offer.reward,
          predicate: offer.predicate,
          text: sub(offer.text, { star: this.starName(), rival: this.players.get(rivalId)?.name || 'your rival' }),
          short: sub(offer.short, { star: this.starName(), rival: this.players.get(rivalId)?.name || 'them', RIVAL: (this.players.get(rivalId)?.name || 'them').toUpperCase() }),
          flavor: sub(offer.flavor || '', { star: this.starName(), rival: this.players.get(rivalId)?.name || 'Your rival' }),
          status: 'offered',
          offeredAt: Date.now(),
        };
        m.lastTarget = msg.target;
        this.logEvent({ type: 'deal_offered', recipient: msg.target, reward: offer.reward, private: true });
      } else return;
      this.touch();
      // Hold the production break for a minimum beat so pledges and timing don't leak.
      const minEnd = this.phase.startedAt + (this.settings.fast ? 300 : 4500);
      const end = Math.max(Date.now() + 600, minEnd);
      if (this.phase.endsAt > end) this.phase.endsAt = end;
    } else if (this.phase.name === 'booth') {
      if (msg.a === 'force') this.forcePair(msg.a1, msg.a2, msg.line ?? 0);
      else if (msg.a === 'game') this.chooseNextGame(msg.game);
      else if (msg.a === 'pass') {
        m.boothDone = true;
        const end = Date.now() + 500;
        if (this.phase.endsAt > end) this.phase.endsAt = end;
      }
      this.touch();
    }
  }

  resolveOffer(accept, expired = false) {
    const m = this.match;
    const d = m.deal;
    if (!d || d.status !== 'offered') return;
    d.decidedAt = Date.now();
    m.reserved -= d.cost;
    if (accept) {
      d.status = 'accepted';
      m.tokens -= d.cost; // consumed by the accepted contract
      this.logEvent({ type: 'deal_accepted', recipient: d.recipientId, reward: d.reward, private: true });
    } else {
      d.status = expired ? 'expired' : 'rejected';
      this.logEvent({ type: expired ? 'deal_expired' : 'deal_rejected', recipient: d.recipientId, reward: d.reward });
    }
    m.deals.push(d);
    this.touch();
  }

  onOffer(p, accept) {
    const m = this.match;
    if (this.phase.name !== 'offer' || !m.deal || m.deal.recipientId !== p.id) return;
    this.resolveOffer(accept);
    // End the break shortly after the decision, with jitter so others can't time it.
    const end = Date.now() + 700 + Math.random() * 1300;
    if (this.phase.endsAt > end) this.phase.endsAt = end;
  }

  afterDeals() {
    const gid = this.currentGameId();
    if (gid === 'race') {
      // Build the course now so every phone can show the lanes splitting
      // apart under the reveal, then count down on the same scene.
      this.createGameInstance();
      this.setPhase('reveal', this.dur('reveal'));
      this.sendGameInit();
    } else this.startCountdown();
  }

  forcePair(a1, a2, line) {
    const m = this.match;
    if (this.phase.name !== 'booth' || m.forced?.round === m.round + 1) return;
    if (!a1 || !a2 || a1 === a2) return;
    if (!m.roster.includes(a1) || !m.roster.includes(a2)) return;
    if (m.tokens - m.reserved < PRODUCER.forcePairCost) return;
    m.tokens -= PRODUCER.forcePairCost;
    const win = forceWindow(m.round);
    m.forced = { round: m.round + 1, ids: [a1, a2], line: PRODUCER.forceLines[win[line] ?? win[0]] };
    this.logEvent({ type: 'producer_force', ids: [a1, a2], line: m.forced.line });
  }

  chooseNextGame(gameId) {
    const m = this.match;
    if (m.first || this.phase.name !== 'booth' || m.chosenFor === m.round + 1) return;
    const options = this.nextGameOptions();
    if (!options.includes(gameId)) return;
    if (m.tokens - m.reserved < PRODUCER.chooseGameCost) return;
    m.tokens -= PRODUCER.chooseGameCost;
    const rest = m.order.slice(m.round + 1);
    const idx = rest.indexOf(gameId);
    rest.splice(idx, 1);
    rest.unshift(gameId);
    m.order = [...m.order.slice(0, m.round + 1), ...rest];
    m.chosenFor = m.round + 1;
    this.logEvent({ type: 'producer_game', game: gameId });
  }

  nextGameOptions() {
    const m = this.match;
    return m.order.slice(m.round + 1).filter((g) => g !== 'arena' && !GAMES[g]?.finale).slice(0, 2);
  }

  // Countdown / play ---------------------------------------------------

  startEquip() {
    this.createGameInstance();
    this.setPhase('equip', this.dur('equip'));
    this.sendGameInit();
  }

  startCountdown(keepGame = false) {
    if (!keepGame || !this.game) this.createGameInstance();
    this.setPhase('countdown', this.dur('countdown'));
    this.sendGameInit();
  }

  /** The finale is a ceremony, not a race: no 3-2-1, straight into play. */
  startFinale() {
    this.createGameInstance();
    this.sendGameInit();
    const now = Date.now();
    this.game.begin(now);
    this.setPhase('play', null, { gameStart: now, gameEnds: now + this.game.duration * 1000 });
  }

  createGameInstance() {
    const m = this.match;
    const gid = this.currentGameId();
    const roster = m.roster.filter((id) => this.players.has(id));
    const deal = m.deal && m.deal.status === 'accepted' ? m.deal : null;
    this.game = createGame(gid, this, {
      roster,
      groups: m.groups || [roster],
      seed: m.seed,
      deal,
      starId: this.starId,
      fast: this.settings.fast,
    });
    this.lastGameSnap = 0;
  }

  sendGameInit(p = null) {
    if (!this.game) return;
    const targets = p ? [p] : [...this.players.values()];
    for (const q of targets) this.sendTo(q, { t: 'gi', game: this.currentGameId(), d: this.game.initFor(q.id) });
  }

  onGameInput(p, msg) {
    if (!this.game || p.waiting) return;
    if (!this.match.roster.includes(p.id)) return;
    const ph = this.phase.name;
    if (ph === 'play') this.game.input(p.id, msg, Date.now());
    else if (ph === 'equip' || ph === 'countdown') this.game.preInput?.(p.id, msg, Date.now());
  }

  finishRound() {
    const m = this.match;
    const game = this.game;
    const gid = this.currentGameId();
    game.end?.(Date.now());
    const res = game.results();
    const ranked = res.kind === 'direct' ? rankDirect(res.entries) : rankAndPay(res.entries);
    const before = m.ledger.totals(m.roster);
    for (const row of ranked) {
      for (const pid of row.meta?.members || [row.id]) {
        if (!row.valid) continue;
        // Absent for the whole round: no fake skill result.
        if (res.absent?.includes(pid)) continue;
        m.ledger.award({ key: `${m.id}:r${m.round}:place:${pid}`, playerId: pid, amount: row.payout, kind: 'place', label: GAMES[gid].short, round: m.round });
      }
    }
    for (const bonus of res.bonuses || []) {
      m.ledger.award({ key: `${m.id}:r${m.round}:bonus:${bonus.kind}:${bonus.playerId}`, playerId: bonus.playerId, amount: bonus.amount, kind: bonus.kind, label: bonus.label, round: m.round });
    }
    // Secret deal verification: explicit predicate, paid once.
    let dealOutcome = null;
    let dealEvidence = null;
    const d = m.deal;
    if (d && d.status === 'accepted') {
      const met = game.dealMet?.(d) || { met: false };
      if (met.met && !m.paidSabotage.has(d.recipientId)) {
        const paid = m.ledger.award({ key: `${m.id}:r${m.round}:deal`, playerId: d.recipientId, amount: d.reward, kind: 'sabotage', label: 'Secret deal', round: m.round });
        if (paid) {
          m.paidSabotage.add(d.recipientId);
          d.status = 'paid';
          dealEvidence = met.detail || null;
          this.logEvent({ type: 'deal_paid', recipient: d.recipientId, reward: d.reward, partners: d.partnerIds, evidence: met.detail });
        }
      } else {
        d.status = 'unfulfilled';
        this.logEvent({ type: 'deal_unfulfilled', recipient: d.recipientId, reward: d.reward });
      }
      dealOutcome = { recipientId: d.recipientId, status: d.status, reward: d.reward, short: d.short };
    } else if (d && (d.status === 'rejected' || d.status === 'expired')) {
      dealOutcome = { recipientId: d.recipientId, status: d.status, reward: d.reward, short: d.short };
    }
    for (const ev of res.events || []) this.logEvent(ev);
    const after = m.ledger.totals(m.roster);
    const prevRanks = rankMap(before, m.roster);
    const newRanks = rankMap(after, m.roster);
    // overtakes of the star
    const starBefore = before[this.starId] ?? 0;
    const starAfter = after[this.starId] ?? 0;
    for (const id of m.roster) {
      if (id === this.starId) continue;
      if ((before[id] ?? 0) <= starBefore && (after[id] ?? 0) > starAfter && m.round > 0) this.logEvent({ type: 'passed_star', id });
    }
    const roundEntries = m.ledger.roundEntries(m.round);
    const payouts = {};
    for (const e of roundEntries) {
      payouts[e.playerId] = payouts[e.playerId] || { place: 0, bonus: 0, deal: 0, total: 0 };
      if (e.kind === 'place') payouts[e.playerId].place += e.amount;
      else if (e.kind === 'sabotage') payouts[e.playerId].deal += e.amount;
      else payouts[e.playerId].bonus += e.amount;
      payouts[e.playerId].total += e.amount;
    }
    const receipts = buildReceipts(this, { gid, res, ranked, dealOutcome, dealEvidence, before, after });
    const result = {
      round: m.round,
      game: gid,
      kind: res.kind,
      rows: ranked.map((r) => ({ ids: r.meta?.members || [r.id], rank: r.rank, score: r.score, label: r.meta?.label || '', payout: r.payout, valid: r.valid, solo: r.meta?.solo || false })),
      payouts,
      receipts,
      deal: dealOutcome && (dealOutcome.status === 'paid' || dealOutcome.status === 'rejected' || dealOutcome.status === 'expired' || dealOutcome.status === 'unfulfilled') ? dealOutcome : null,
      standings: m.roster.map((id) => ({ id, total: after[id] ?? 0, delta: (after[id] ?? 0) - (before[id] ?? 0), rank: newRanks[id], prevRank: m.round > 0 ? prevRanks[id] : null })).sort((a, b) => b.total - a.total),
      highlights: res.highlights || {},
    };
    m.results.push(result);
    m.lastResult = result;
    this.setPhase('results', this.dur('results'));
  }

  afterResults() {
    const m = this.match;
    const nextIdx = m.round + 1;
    if (nextIdx >= m.order.length) {
      this.nextRound();
      return;
    }
    const star = this.players.get(this.starId);
    const nextGame = m.order[nextIdx];
    const canForce = GAMES[nextGame]?.pairing && m.tokens - m.reserved >= PRODUCER.forcePairCost;
    const canChoose = !m.first && this.nextGameOptions().length > 1 && m.tokens - m.reserved >= PRODUCER.chooseGameCost;
    if (star?.connected && (canForce || canChoose)) {
      m.boothDone = false;
      this.setPhase('booth', this.dur('booth'));
    } else this.nextRound();
  }

  giftPending() {
    if (this.kind !== 'gift' || !this.gift) return false;
    const star = this.players.get(this.starId);
    if (!star) return false;
    return !isGiftComplete(this.gift.giftId);
  }

  completeGift() {
    if (this.gift) markGiftComplete(this.gift.giftId, { room: this.code });
    this.logEvent({ type: 'gift_shown' });
  }

  onGiftContinue(p) {
    if (this.phase.name !== 'gift') return;
    if (p.id !== this.starId && p.id !== this.hostId) return;
    this.advance();
  }

  finishMatch() {
    const m = this.match;
    this.game?.stop?.();
    this.game = null;
    const totals = m.ledger.totals(m.roster);
    const standings = m.roster.map((id) => ({ id, total: totals[id] ?? 0 })).sort((a, b) => b.total - a.total);
    let awards = [];
    try {
      awards = buildAwards({ starId: this.starId, roster: m.roster, results: m.results, events: m.events || [], standings });
    } catch (err) {
      console.error('[awards]', err);
    }
    m.final = { standings, starTotal: totals[this.starId] ?? 0, awards };
    this.setPhase('final', null);
  }

  backToLobby() {
    this.game?.stop?.();
    this.game = null;
    this.match = null;
    for (const p of this.players.values()) p.waiting = false;
    // drop players who left during the match
    for (const p of [...this.players.values()]) if (!p.connected && p.goneAt && Date.now() - p.goneAt > 60000 && p.id !== this.starId) this.players.delete(p.id);
    this.setPhase('lobby', null);
  }

  // ───────────── host actions ─────────────

  onHost(p, msg) {
    if (p.id !== this.hostId) return;
    switch (msg.a) {
      case 'start':
        if (this.phase.name === 'lobby') {
          const r = this.startMatch();
          if (!r.ok) this.sendTo(p, { t: 'err', code: 'start', message: r.message });
        }
        break;
      case 'releaseStar':
        this.releaseStar();
        break;
      case 'makeStar':
        if (this.kind === 'group' && this.phase.name === 'lobby' && msg.target && this.players.has(msg.target)) {
          if (this.starId) {
            const old = this.players.get(this.starId);
            if (old) {
              old.isStar = false;
              old.design = pickDesign([...this.players.values()].map((q) => q.design), 2).id;
            }
            this.starId = null;
          }
          this.claimStar(this.players.get(msg.target));
          this.touch();
        }
        break;
      case 'kick':
        if (this.phase.name === 'lobby' && msg.target && msg.target !== p.id) {
          const t = this.players.get(msg.target);
          if (t) {
            this.sendTo(t, { t: 'released', message: 'The host removed you from this room.' });
            if (t.isStar) this.starId = null;
            this.players.delete(t.id);
            this.touch();
          }
        }
        break;
      case 'skip':
        // Recovery for an absent player: end the waiting phase now.
        if (['howto', 'pairing', 'results', 'producer', 'offer', 'booth', 'equip', 'intro', 'reveal'].includes(this.phase.name)) this.advance();
        break;
      case 'continue':
        if (this.phase.name === 'gift') this.advance();
        break;
      case 'extended':
        this.settings.extended = Boolean(msg.on);
        this.touch();
        break;
      case 'narration':
        this.settings.narration = Boolean(msg.on);
        this.touch();
        break;
      case 'trust':
        if (this.phase.name === 'lobby' || this.phase.name === 'final') {
          this.settings.trust = Boolean(msg.on);
          this.touch();
        }
        break;
      case 'lineup':
        if (this.phase.name === 'lobby' || this.phase.name === 'final') {
          const games = [...new Set((msg.games || []).filter((g) => REGULAR_GAMES.includes(g) && AVAILABLE.includes(g)))].slice(0, 4);
          this.settings.lineup = games.length ? games : null;
          this.touch();
        }
        break;
      case 'rematch':
        if (this.phase.name === 'final') {
          const r = this.startMatch();
          if (!r.ok) this.sendTo(p, { t: 'err', code: 'start', message: r.message });
        }
        break;
      case 'lobby':
        if (this.phase.name === 'final' || this.phase.name !== 'lobby') this.backToLobby();
        break;
    }
  }

  onReady(p, on = true) {
    if (this.phase.name !== 'howto') return;
    p.ready = on;
    this.touch();
    const active = this.activeRoster();
    if (active.length && active.every((q) => q.ready)) {
      const soon = Date.now() + 700;
      if (this.phase.endsAt > soon) this.phase.endsAt = soon;
    }
  }

  onPledge(p, text) {
    const m = this.match;
    if (!m || !['pairing', 'producer'].includes(this.phase.name)) return;
    m.pledges[m.round] = m.pledges[m.round] || {};
    if (m.pledges[m.round][p.id]) return; // first pledge stands
    m.pledges[m.round][p.id] = text;
    this.logEvent({ type: 'pledge', id: p.id, text });
    this.broadcastEvent({ e: 'pledge', id: p.id, text });
    this.touch();
  }

  /** The star's one excuse per round, on the results screen. */
  onExcuse(p, text) {
    const m = this.match;
    if (!m || p.id !== this.starId || this.phase.name !== 'results') return;
    m.excuses = m.excuses || {};
    if (m.excuses[m.round]) return;
    m.excuses[m.round] = text;
    this.logEvent({ type: 'excuse', id: p.id, text });
    this.broadcastEvent({ e: 'excuse', id: p.id, text });
    this.touch();
  }

  /** The room heckles the star while they're in the booth. Never the star, at most one every 2.5 s each. */
  onHeckle(p, i) {
    // the booth (choosing the next game) and the bribe break: the star is busy scheming, the room heckles
    if (!this.match || p.id === this.starId || (this.phase.name !== 'booth' && this.phase.name !== 'producer')) return;
    const now = Date.now();
    if (p.lastHeckle && now - p.lastHeckle < 2500) return;
    p.lastHeckle = now;
    this.broadcastEvent({ e: 'heckle', id: p.id, i });
  }

  onReact(p, r) {
    const now = Date.now();
    if (p.lastReact && now - p.lastReact < 700) return;
    p.lastReact = now;
    this.broadcastEvent({ e: 'react', id: p.id, r });
  }

  // ───────────── tick ─────────────

  tick(now, dt) {
    // host handoff when the host has been gone a while
    const host = this.players.get(this.hostId);
    if (!host || !host.connected) {
      if (!this.hostGoneSince) this.hostGoneSince = now;
      else if (now - this.hostGoneSince > HOST_HANDOFF_MS) {
        const next = [...this.players.values()].find((q) => q.connected && !q.waiting) || [...this.players.values()].find((q) => q.connected);
        if (next && next.id !== this.hostId) {
          this.hostId = next.id;
          this.hostGoneSince = null;
          this.broadcastEvent({ e: 'host', id: next.id });
          this.touch();
        }
      }
    } else this.hostGoneSince = null;

    if (this.game && this.phase.name === 'play') {
      this.game.tick(now, dt);
      if (this.game.isDone(now)) this.advance();
    } else if (this.game && (this.phase.name === 'equip' || this.phase.name === 'countdown')) {
      this.game.preTick?.(now, dt);
    }
    if (this.game && ['reveal', 'countdown', 'play', 'equip'].includes(this.phase.name)) {
      const hz = this.game.snapHz || 15;
      if (now - this.lastGameSnap >= 1000 / hz - 2) {
        this.lastGameSnap = now;
        for (const p of this.players.values()) {
          if (!p.connected) continue;
          const snap = this.game.snapshotFor(p.id, now);
          if (snap) this.sendTo(p, { t: 'g', d: snap });
        }
      }
    }
    // TV watchers get a public "who's ahead" board (no secrets, no positions of
    // hidden things), 4 times a second, from games that offer one.
    if (this.watchers.size && this.game?.liveBoard && this.phase.name === 'play' && now - (this.lastLive || 0) >= 250) {
      this.lastLive = now;
      let d = null;
      try {
        d = this.game.liveBoard(now);
      } catch (err) {
        if (!this.liveErr) console.error('[liveBoard]', err);
        this.liveErr = true;
      }
      if (d) {
        const msg = JSON.stringify({ t: 'live', d });
        for (const w of this.watchers) this.sendTo({ sock: w }, msg);
      }
    }
    if (this.phase.endsAt && now >= this.phase.endsAt && this.phase.name !== 'play') this.advance();
    this.flush();
  }

  // ───────────── views ─────────────

  publicPlayer(p) {
    return {
      id: p.id,
      name: p.name,
      design: p.design,
      isStar: p.isStar,
      isHost: p.id === this.hostId,
      connected: p.connected,
      waiting: p.waiting,
      ready: p.ready,
      device: p.device,
    };
  }

  viewFor(p) {
    const m = this.match;
    const v = {
      code: this.code,
      kind: this.kind,
      you: p.id,
      hostId: this.hostId,
      starId: this.starId,
      starName: this.starName(),
      players: [...this.players.values()].map((q) => this.publicPlayer(q)),
      phase: { name: this.phase.name, startedAt: this.phase.startedAt, endsAt: this.phase.endsAt, gameStart: this.phase.gameStart, gameEnds: this.phase.gameEnds, line: this.phase.line },
      settings: { ...this.settings },
      minPlayers: MIN_PLAYERS,
      maxPlayers: MAX_PLAYERS,
      matchCount: this.matchCount,
      library: REGULAR_GAMES.filter((g) => AVAILABLE.includes(g)),
      canStart: this.phase.name === 'lobby' ? this.canStart() : null,
      giftAvailable: this.kind === 'gift',
      tv: this.watchers.size > 0,
    };
    if (!m) return v;
    const gid = this.currentGameId();
    v.match = {
      n: m.n,
      first: m.first,
      order: m.order,
      round: m.round,
      game: gid,
      roster: m.roster,
      tokens: m.tokens,
      totals: m.ledger.totals(m.roster),
      groups: m.groups || null,
    };
    const name = this.phase.name;
    if (name === 'pairing' && m.pairing) {
      const pr = m.pairing;
      v.pairing = {
        groups: pr.groups,
        myRequest: pr.requests.get(p.id) || null,
        incoming: [...pr.requests].filter(([, to]) => to === p.id).map(([from]) => from),
        // Who has picked someone (not whom), so the room can feel the tension.
        choosing: [...pr.requests.keys()],
        forced: m.forced?.round === m.round ? m.forced : null,
      };
    }
    if (m.groups) v.match.myGroup = m.groups.find((g) => g.includes(p.id)) || null;
    if (name === 'producer' || name === 'offer') {
      v.pledges = m.pledges[m.round] || {};
      if (p.id === this.starId && name === 'producer') {
        const def = GAMES[gid].deal;
        v.producer = {
          tokens: m.tokens,
          reserved: m.reserved,
          offers: def.offers.map((o) => ({ tier: o.tier, cost: o.cost, reward: o.reward, short: sub(o.short, { star: this.starName(), RIVAL: def.rival === 'above' ? 'THEIR RIVAL' : 'THEIR PARTNER' }), text: sub(o.text, { star: this.starName(), rival: def.rival === 'above' ? 'the person just above them' : 'their partner' }) })),
          eligible: this.eligibleTargets(),
          // why the others are missing, so the booth can grey them out with a reason
          offLimits: Object.fromEntries(
            m.roster
              .filter((id) => id !== this.starId && this.players.get(id)?.connected && !this.eligibleTargets().includes(id))
              .map((id) => [id, m.paidSabotage.has(id) ? 'Already on your payroll' : m.lastTarget === id ? 'Bribed last round' : 'No partner to betray']),
          ),
          decided: Boolean(m.deal),
        };
      }
      if (name === 'offer' && m.deal && m.deal.recipientId === p.id) {
        const d = m.deal;
        v.offer = { reward: d.reward, text: d.text, short: d.short, flavor: d.flavor, status: d.status };
      }
      if (name === 'offer' && p.id === this.starId && m.deal) v.myOffer = { recipientId: m.deal.recipientId, status: m.deal.status === 'offered' ? 'waiting' : m.deal.status };
    }
    if (name === 'booth' && p.id === this.starId) {
      v.booth = {
        tokens: m.tokens - m.reserved,
        canForce: GAMES[m.order[m.round + 1]]?.pairing && !(m.forced?.round === m.round + 1),
        canChoose: !m.first && m.chosenFor !== m.round + 1,
        options: this.nextGameOptions(),
        lines: forceWindow(m.round).map((i) => PRODUCER.forceLines[i]),
        forced: m.forced?.round === m.round + 1 ? m.forced : null,
        nextGame: m.order[m.round + 1],
      };
    }
    if (name === 'booth') v.nextGame = m.order[m.round + 1];
    if (['play', 'countdown', 'reveal'].includes(name) && m.deal?.status === 'accepted' && m.deal.recipientId === p.id) {
      v.myDeal = { text: m.deal.text, reward: m.deal.reward, short: m.deal.short };
    }
    if (['results', 'gift', 'booth'].includes(name) && m.lastResult) v.result = m.lastResult;
    if (name === 'gift' && this.gift) v.gift = { ...this.gift, canContinue: p.id === this.starId || p.id === this.hostId };
    if (name === 'final' && m.final) {
      v.final = m.final;
      v.result = m.lastResult;
    }
    if (this.game?.publicInfo) v.gameInfo = this.game.publicInfo(p.id);
    return v;
  }
}

function rankMap(totals, ids) {
  const sorted = ids.slice().sort((a, b) => (totals[b] ?? 0) - (totals[a] ?? 0));
  const out = {};
  let prev = null;
  let prevRank = 0;
  sorted.forEach((id, i) => {
    const r = prev != null && totals[id] === prev ? prevRank : i + 1;
    out[id] = r;
    prev = totals[id];
    prevRank = r;
  });
  return out;
}
