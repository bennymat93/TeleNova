// Fake TV host for building the phone remote without a TV (docs/PHONE_REMOTE.md 1.12 task 3).
// Node only, no packages: HTTP + RFC 6455 WebSocket on one port, the protocol of 1.5, a fake search field, a fake
// player and live-view frames (a generated tiny JPEG), ack-paced like the real hosts.
//
//   node tests/remote/fake_host.mjs [port]          -> serves web/remote/ at http://<ip>:<port>/r/ and prints the QR URL
//
// Open the printed URL on a phone (same Wi-Fi) or in a desktop browser. Pairing: the printed token (in the URL) or PIN.
// Also used as a library by tests/remote/fake_host.test.mjs.
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..', '..');
export const FIX = JSON.parse(fs.readFileSync(path.join(HERE, 'protocol_fixtures.json'), 'utf8'));
const MAX = FIX.limits.maxFrame;

export function acceptKey(k) {
  return crypto.createHash('sha1').update(k + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
}

export function isLocal(h) {
  h = String(h || '').toLowerCase().replace(/%.*$/, '').replace(/^::ffff:/, '');
  const p = h.split('.');
  if (p.length === 4) {
    const n = p.map(Number);
    if (!n.every((x, i) => /^\d+$/.test(p[i]) && x >= 0 && x <= 255)) return false;
    return n[0] === 10 || n[0] === 127 || (n[0] === 172 && n[1] >= 16 && n[1] <= 31) || (n[0] === 192 && n[1] === 168) ||
      (n[0] === 169 && n[1] === 254) || (n[0] === 100 && n[1] >= 64 && n[1] <= 127);
  }
  if (!h.includes(':')) return false;
  return h === '::1' || h.startsWith('fe80:') || h.startsWith('fc') || h.startsWith('fd');
}

/** server frame (unmasked); mask=true makes a client frame */
export function encodeFrame(op, payload, mask = false) {
  const p = Buffer.isBuffer(payload) ? payload : Buffer.from(String(payload), 'utf8');
  const n = p.length;
  let h;
  if (n < 126) h = Buffer.from([0x80 | op, n]);
  else if (n <= 0xffff) h = Buffer.from([0x80 | op, 126, n >> 8, n & 255]);
  else { h = Buffer.alloc(10); h[0] = 0x80 | op; h[1] = 127; h.writeBigUInt64BE(BigInt(n), 2); }
  if (!mask) return Buffer.concat([h, p]);
  h[1] |= 0x80;
  const m = Buffer.from([1, 2, 3, 4]);
  const out = Buffer.alloc(n);
  for (let i = 0; i < n; i++) out[i] = p[i] ^ m[i & 3];
  return Buffer.concat([h, m, out]);
}

/** -> {need:true} | {bad:reason} | {fin, op, payload, used} ; controller frames must be masked */
export function parseFrame(b) {
  if (b.length < 2) return {need: true};
  const fin = (b[0] & 0x80) !== 0, op = b[0] & 15;
  if (b[0] & 0x70) return {bad: 'rsv'};
  if (!(b[1] & 0x80)) return {bad: 'unmasked'};
  let len = b[1] & 127, i = 2;
  if (len === 126) { if (b.length < 4) return {need: true}; len = b.readUInt16BE(2); i = 4; }
  else if (len === 127) {
    if (b.length < 10) return {need: true};
    const l = b.readBigUInt64BE(2);
    if (l > BigInt(MAX)) return {bad: 'too big'};
    len = Number(l); i = 10;
  }
  if (len > MAX) return {bad: 'too big'};
  if (b.length < i + 4 + len) return {need: true};
  const m = b.subarray(i, i + 4); i += 4;
  const payload = Buffer.alloc(len);
  for (let k = 0; k < len; k++) payload[k] = b[i + k] ^ m[k & 3];
  return {fin, op, payload, used: i + len};
}

export function viewFrame(type, seq, image) {
  const h = Buffer.alloc(5);
  h[0] = type; h.writeUInt32BE(seq >>> 0, 1);
  return Buffer.concat([h, Buffer.from(image)]);
}

// a valid 8x8 grey baseline JPEG (so an <img> on the controller really shows something)
const JPEG = Buffer.from(
  '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/' +
  'wAALCAAIAAgBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==', 'base64');

const MIME = {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp'};

export function lanIP() {
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list || []) if (a.family === 'IPv4' && !a.internal && isLocal(a.address)) return a.address;
  }
  return '127.0.0.1';
}

/**
 * startFakeHost({port, token, pin, name, log}) -> Promise<{server, port, url, token, pin, state, close()}>
 */
export function startFakeHost(opt = {}) {
  const token = opt.token || crypto.randomBytes(16).toString('hex');
  const pin = opt.pin || String(crypto.randomInt(0, 1e6)).padStart(6, '0');
  const name = opt.name || 'Fake TV';
  const log = opt.log || (() => {});
  const trusted = new Set();
  const conns = new Set();
  let tokenUsed = false, seq = 0;
  const state = {t: 'state', screen: 'search', title: 'Search', hash: '#/search',
    focus: {label: 'Search', role: 'input', rect: [0.1, 0.05, 0.8, 0.07]},
    field: {value: '', selStart: 0, selEnd: 0, kind: 'search', placeholder: 'Search', multiline: false},
    player: null, volume: {v: 8, max: 15, muted: false}};

  const send = (c, m) => { if (!c.dead) c.sock.write(encodeFrame(1, JSON.stringify(m))); };
  const all = (m) => { for (const c of conns) if (c.authed) send(c, m); };
  const patch = (p) => { Object.assign(state, p); all(Object.assign({t: 'statePatch'}, p)); };

  function onMsg(c, m) {
    if (!c.authed) {
      if (m.t !== 'hello') return c.close();
      if ([...conns].filter((x) => x.authed).length >= FIX.limits.maxControllers) { send(c, {t: 'deny', reason: 'full'}); return c.close(); }
      let key = m.key && trusted.has(m.key) ? m.key : null;
      if (!key && m.pair && ((m.pair === token && !tokenUsed) || m.pair === pin)) {
        if (m.pair === token) tokenUsed = true;
        key = crypto.randomBytes(32).toString('hex');
        trusted.add(key);
      }
      if (!key) { send(c, {t: 'deny', reason: 'badPair'}); return c.close(); }
      c.authed = true; c.name = String(m.name || 'Phone');
      send(c, {t: 'welcome', v: 1, key, host: {name, platform: 'web', ver: 'fake', screen: {w: 1920, h: 1080}},
        caps: ['viewB', 'volume']});
      send(c, state);
      log('controller', c.name);
      return;
    }
    const f = state.field;
    switch (m.t) {
      case 'ping': return send(c, {t: 'pong', ts: m.ts, hts: Date.now()});
      case 'bye': return c.close();
      case 'ack': c.waitAck = false; return;
      case 'text': {
        if (!f) return;
        const s = String(m.s || '');
        const v = m.mode === 'replace' ? s : f.value.slice(0, f.selStart) + s + f.value.slice(f.selEnd);
        const at = m.mode === 'replace' ? v.length : f.selStart + s.length;
        return patch({field: Object.assign({}, f, {value: v, selStart: at, selEnd: at})});
      }
      case 'edit':
        if (!f) return;
        if (m.op === 'clear') return patch({field: Object.assign({}, f, {value: '', selStart: 0, selEnd: 0})});
        if (m.op === 'selectAll') return patch({field: Object.assign({}, f, {selStart: 0, selEnd: f.value.length})});
        if (m.op === 'submit') return all({t: 'toast', s: 'search: ' + f.value});
        return;
      case 'key':
        if (m.k === 'Backspace' && f && f.value) {
          const v = f.value.slice(0, -1);
          return patch({field: Object.assign({}, f, {value: v, selStart: v.length, selEnd: v.length})});
        }
        return all({t: 'toast', s: 'key ' + m.k});
      case 'clip.get': return send(c, {t: 'clip', id: m.id, s: f ? f.value : ''});
      case 'ptr':
        c.cx = Math.min(1, Math.max(0, (c.cx || 0.5) + (m.dx || 0) / 1920));
        c.cy = Math.min(1, Math.max(0, (c.cy || 0.5) + (m.dy || 0) / 1080));
        return all({t: 'cursor', x: c.cx, y: c.cy, visible: true});
      case 'ptrAbs': return all({t: 'cursor', x: m.x, y: m.y, visible: true});
      case 'search': return patch({screen: 'search', field: Object.assign({}, f, {value: String(m.q || '')})});
      case 'open':
        return patch({screen: 'player', field: null, focus: null,
          player: {state: 'playing', pos: 0, dur: 3480, title: String(m.url || '').slice(0, 60), subs: [], audio: [], speed: 1}});
      case 'player': {
        if (!state.player) return;
        const p = Object.assign({}, state.player);
        if (m.op === 'toggle') p.state = p.state === 'playing' ? 'paused' : 'playing';
        else if (m.op === 'play' || m.op === 'pause') p.state = m.op === 'play' ? 'playing' : 'paused';
        else if (m.op === 'seek') p.pos = Math.max(0, Math.min(p.dur, +m.v || 0));
        else if (m.op === 'seekRel') p.pos = Math.max(0, Math.min(p.dur, p.pos + (+m.v || 0)));
        else if (m.op === 'speed') p.speed = +m.v || 1;
        else if (m.op === 'stop') return patch({screen: 'search', player: null, field: {value: '', selStart: 0, selEnd: 0, kind: 'search', placeholder: 'Search', multiline: false}});
        return patch({player: p});
      }
      case 'volume': {
        const vol = Object.assign({}, state.volume);
        if (m.op === 'up') vol.v = Math.min(vol.max, vol.v + 1);
        else if (m.op === 'down') vol.v = Math.max(0, vol.v - 1);
        else if (m.op === 'set') vol.v = Math.max(0, Math.min(vol.max, +m.v || 0));
        else if (m.op === 'mute') vol.muted = !vol.muted;
        return patch({volume: vol});
      }
      case 'view':
        c.view = m.mode === 'preview' ? 'preview' : 'off';
        c.fps = Math.max(1, Math.min(30, m.fps || 8));
        c.waitAck = false;
        return;
      default: return;   // unknown t ignored (1.5)
    }
  }

  const tick = setInterval(() => {
    const now = Date.now();
    if (state.player && state.player.state === 'playing') {
      state.player = Object.assign({}, state.player, {pos: Math.min(state.player.dur, state.player.pos + 0.1)});
      if (Math.round(state.player.pos * 10) % 10 === 0) all({t: 'statePatch', player: state.player});
    }
    for (const c of conns) {
      if (!c.authed || c.view !== 'preview' || c.dead) continue;
      if (now - (c.sentAt || 0) < 1000 / c.fps || (c.waitAck && now - c.sentAt < 300)) continue;
      c.waitAck = true; c.sentAt = now;
      c.sock.write(encodeFrame(2, viewFrame(1, ++seq, JPEG)));
    }
  }, 100);

  const server = http.createServer((req, res) => {
    const u = decodeURIComponent((req.url || '/').split(/[?#]/)[0]);
    if (u === '/health') {
      res.writeHead(200, {'Content-Type': 'application/json'});
      return res.end(JSON.stringify({ok: true, app: 'telenova-remote', v: 1, platform: 'web', fake: true}));
    }
    if (u === '/' || u === '/r') { res.writeHead(302, {Location: '/r/'}); return res.end(); }
    if (u.startsWith('/r/')) {
      let rel = u.slice(3);
      if (!rel || rel.endsWith('/')) rel += 'index.html';
      if (rel.includes('..') || rel.includes('\\')) { res.writeHead(400); return res.end(); }
      const p = path.join(ROOT, 'web', 'remote', rel);
      return fs.readFile(p, (err, d) => {
        if (err) { res.writeHead(404, {'Content-Type': 'text/plain'}); return res.end('not found (web/remote/' + rel + ')'); }
        res.writeHead(200, {'Content-Type': MIME[path.extname(p)] || 'application/octet-stream', 'Cache-Control': 'no-cache'});
        res.end(d);
      });
    }
    res.writeHead(404); res.end();
  });

  server.on('upgrade', (req, sock) => {
    const key = req.headers['sec-websocket-key'];
    if (!isLocal(sock.remoteAddress) || req.url.split('?')[0] !== '/ws' || !key ||
        String(req.headers.upgrade || '').toLowerCase() !== 'websocket') { sock.destroy(); return; }
    sock.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' +
      acceptKey(key) + '\r\n\r\n');
    sock.setNoDelay(true);
    const c = {sock, authed: false, buf: Buffer.alloc(0), frag: [], view: 'off', fps: 8, dead: false,
      close() { if (!c.dead) { try { sock.write(encodeFrame(8, Buffer.from([3, 232]))); } catch (e) { /* gone */ } sock.end(); } c.dead = true; conns.delete(c); }};
    conns.add(c);
    sock.on('data', (d) => {
      c.buf = Buffer.concat([c.buf, d]);
      for (;;) {
        const f = parseFrame(c.buf);
        if (f.need) return;
        if (f.bad) return c.close();
        c.buf = c.buf.subarray(f.used);
        if (f.op === 8) return c.close();
        if (f.op === 9) { sock.write(encodeFrame(10, f.payload)); continue; }
        if (f.op === 0 || f.op === 1) {
          c.frag.push(f.payload);
          if (!f.fin) continue;
          const s = Buffer.concat(c.frag).toString('utf8');
          c.frag = [];
          let m;
          try { m = JSON.parse(s); } catch (e) { continue; }
          if (m && typeof m.t === 'string') onMsg(c, m);
          if (c.dead) return;
        }
      }
    });
    sock.on('close', () => { c.dead = true; conns.delete(c); });
    sock.on('error', () => { c.dead = true; conns.delete(c); });
  });

  return new Promise((resolve) => {
    server.listen(opt.port == null ? FIX.ports[0] : opt.port, opt.host || '0.0.0.0', () => {
      const port = server.address().port;
      const url = 'http://' + lanIP() + ':' + port + '/r/#p=' + token + '&n=' + encodeURIComponent(name);
      resolve({server, port, url, token, pin, state,
        close() { clearInterval(tick); for (const c of conns) c.close(); return new Promise((r) => server.close(() => r())); }});
    });
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = process.argv[2] ? Number(process.argv[2]) : FIX.ports[0];
  startFakeHost({port, log: (...a) => console.log(...a)}).then((h) => {
    console.log('fake TV host on port ' + h.port);
    console.log('controller: ' + h.url);
    console.log('PIN: ' + h.pin);
  });
}
