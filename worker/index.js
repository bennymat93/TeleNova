// TeleNova optional helper Worker (WP-10).
// A tiny CORS relay for the few services the web app cannot reach directly from a browser.
// - Only allowlisted https hosts (and, for YouTube, only the youtubei/v1 paths).
// - Stores nothing, logs nothing (no console.log of requests, headers or bodies).
// - The target URL comes in the X-TN-Target header, never in the query, so tokens never land in access logs.
// - Only the configured origins may call it: https://bennymat93.github.io plus any in ALLOW_ORIGINS (added, not replacing).
// - Secret headers go only to the hosts they belong to (SECRET_HOSTS); the cookie relay only to www.ktuvit.me.
'use strict';
import {aiRoute, AI_PATHS} from './ai.js';

const DEFAULT_ORIGINS = ['https://bennymat93.github.io'];

// host -> optional path prefixes (null = any path)
const ALLOW = {
  'api.real-debrid.com': null,
  // V10: web/torbox.js (the viewer's own key). 11.16.0: the whole service - Usenet, web downloads, its streams, its search
  'api.torbox.app': ['/v1/api/torrents/', '/v1/api/usenet/', '/v1/api/webdl/', '/v1/api/stream/', '/v1/api/user/me'],
  'search-api.torbox.app': ['/torrents/', '/usenet/'],
  'stremthru.13377001.xyz': null,
  'stremthru.elfhosted.com': null,
  'www.ktuvit.me': null,
  'epgshare01.online': null,
  'www.youtube.com': ['/youtubei/v1/', '/oembed'],   // 7.0.3 A: public oEmbed for the AI clip search
  'www.tiktok.com': ['/oembed'],
  'publish.twitter.com': ['/oembed'],
  'vimeo.com': ['/api/oembed.json'],
  'youtubei.googleapis.com': ['/youtubei/v1/'],
  't.me': null,                                   // V10: the source checker reads the public page of a name (web/srccheck.js); t.me sends no CORS headers
  // 11.1.x Dailymotion as a plain HLS stream (web/dmstream.js, docs/DAILYMOTION.md): the public player metadata
  // and the HLS master only (no CORS on either); segments never pass through here
  'www.dailymotion.com': ['/player/metadata/video/'],
  'cdndirector.dailymotion.com': ['/cdn/manifest/video/'],
  // 11.5.0: the free OpenSubtitles source (web/subs.js osfree)
  'opensubtitles-v3.strem.io': ['/subtitles/'], 'subs5.strem.io': null, 'subs.strem.io': null,
};

// 11.1.x: headers set FOR a host (the browser cannot send them): Dailymotion's master answers only a request shaped
// like its own player (else 403 E005; checked 2026-12-14)
const DM_LIKE = {'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'referer': 'https://www.dailymotion.com/', 'origin': 'https://www.dailymotion.com', 'accept-language': 'en-US,en;q=0.9'};
const HOST_HEADERS = {'www.dailymotion.com': DM_LIKE, 'cdndirector.dailymotion.com': DM_LIKE};

// request headers passed through to the target (everything else is dropped)
const PASS_REQ = ['authorization', 'content-type', 'accept', 'accept-language', 'range', 'x-goog-api-key',
  'x-youtube-client-name', 'x-youtube-client-version', 'x-stremthru-authorization'];
// response headers passed back
const PASS_RES = ['content-type', 'content-length', 'content-range', 'accept-ranges', 'content-encoding',
  'cache-control', 'etag', 'last-modified', 'retry-after'];
// secret request headers -> the only hosts that may receive them (an ALLOW_HOSTS host never gets them)
const SECRET_HOSTS = {
  'authorization': ['api.real-debrid.com', 'api.torbox.app', 'search-api.torbox.app', 'stremthru.13377001.xyz', 'stremthru.elfhosted.com'],
  'x-stremthru-authorization': ['stremthru.13377001.xyz', 'stremthru.elfhosted.com'],
  'x-goog-api-key': ['www.youtube.com', 'youtubei.googleapis.com'],
};
const COOKIE_HOSTS = ['www.ktuvit.me'];
const MAX_BODY = 5 * 1024 * 1024;

function origins(env) {
  const extra = String((env && env.ALLOW_ORIGINS) || '').split(',').map(s => s.trim()).filter(Boolean);
  return DEFAULT_ORIGINS.concat(extra.filter(o => !DEFAULT_ORIGINS.includes(o)));
}
function extraHosts(env) {
  return String((env && env.ALLOW_HOSTS) || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
}

function cors(origin, okOrigins) {
  const h = new Headers();
  if (okOrigins.includes(origin)) h.set('Access-Control-Allow-Origin', origin);
  h.set('Vary', 'Origin');
  h.set('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, HEAD, OPTIONS');
  h.set('Access-Control-Allow-Headers', ['x-tn-target', 'x-tn-cookie'].concat(PASS_REQ, WEBKIT_REQ).join(', '));
  h.set('Access-Control-Expose-Headers', PASS_RES.concat(['x-tn-set-cookie', 'x-tn-status']).join(', '));
  h.set('Access-Control-Max-Age', '86400');
  return h;
}

// 9.4.1 (0ה): iPhone / iPad WebKit adds Cache-Control and Pragma to a fetch made with {cache: 'no-store'} (and may
// ask for If-None-Match / If-Modified-Since on a revalidation), so its preflight asked for headers the fixed list did
// not name and the browser blocked /p. The preflight now answers every header the browser asks for, by name: that
// is safe because the relay itself forwards only PASS_REQ (and the secrets only to their own hosts).
const WEBKIT_REQ = ['cache-control', 'pragma', 'if-none-match', 'if-modified-since'];
export function preflight(request, origin, okOrigins) {
  const h = cors(origin, okOrigins);
  const asked = String(request.headers.get('access-control-request-headers') || '').toLowerCase().split(',')
    .map(s => s.trim()).filter(s => /^[a-z0-9-]{1,64}$/.test(s));
  const all = ['x-tn-target', 'x-tn-cookie'].concat(PASS_REQ, WEBKIT_REQ);
  asked.forEach(s => { if (!all.includes(s)) all.push(s); });
  h.set('Access-Control-Allow-Headers', all.join(', '));
  h.set('Vary', 'Origin, Access-Control-Request-Headers, Access-Control-Request-Method');
  return new Response(null, {status: 204, headers: h});
}

// 11.11.0: a body is read only up to its route's limit. request.arrayBuffer() / text() read a chunked body (no
// Content-Length) whole before the size check: up to the platform's 100 MB in the Worker's 128 MB memory. -> an
// ArrayBuffer, or null when the body is larger than max.
export async function readCapped(request, max) {
  if (Number(request.headers.get('content-length') || 0) > max) return null;
  if (!request.body) return new ArrayBuffer(0);
  const rd = request.body.getReader(), parts = [];
  let n = 0;
  for (;;) {
    const {done, value} = await rd.read();
    if (done) break;
    n += value.byteLength;
    if (n > max) { try { await rd.cancel(); } catch (e) { /* gone */ } return null; }
    parts.push(value);
  }
  const out = new Uint8Array(n);
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.byteLength; }
  return out.buffer;
}

function fail(status, code, origin, okOrigins) {
  const h = cors(origin, okOrigins);
  h.set('content-type', 'application/json');
  h.set('cache-control', 'no-store');
  return new Response(JSON.stringify({error: code}), {status, headers: h});
}

export function allowed(target, env) {
  let u;
  try { u = new URL(target); } catch (e) { return null; }
  if (u.protocol !== 'https:' || u.username || u.password || (u.port && u.port !== '443')) return null;
  const host = u.hostname.toLowerCase();
  if (Object.prototype.hasOwnProperty.call(ALLOW, host)) {
    const paths = ALLOW[host];
    if (paths && !paths.some(p => u.pathname.startsWith(p))) return null;
    return u;
  }
  if (extraHosts(env).includes(host)) return u;
  return null;
}

export {SECRET_HOSTS, COOKIE_HOSTS};

export async function handle(request, env) {
  // 11.14.x: the PIN-protected APK download for the Downloader app (TV streamers). A page that a TV browser opens
  // (no Origin on a navigation), so it is answered before the origin check: see dlRoute() at the end of this file.
  {
    const p = new URL(request.url).pathname;
    if (p === '/dl' || p.startsWith('/dl/')) return dlRoute(request, env, p);
    // 11.15: AI subtitles in the Worker (/status, /asr, /tr) and the shared translation library (/tlib/*): worker/ai.js.
    // Before the origin check because Kodi and the PC send no Origin; the secret TLIB_TOKEN is the gate (a browser's
    // Origin must still be an allowed one). Without the secret: 404 {"error":"off"}.
    // 28/12: the iPhone / Mac apps' offline copy is served from http://127.0.0.1:47615 (LocalServer.swift); the AI routes
    // are gated by the token, so that origin is allowed there only (not on the relay)
    if (AI_PATHS(p)) return aiRoute(request, env, p, {okOrigins: origins(env).concat(['http://127.0.0.1:47615']), preflight, netKey});
  }
  const okOrigins = origins(env);
  const origin = request.headers.get('origin') || '';
  if (!okOrigins.includes(origin)) return fail(403, 'origin', origin, okOrigins);
  if (request.method === 'OPTIONS') return preflight(request, origin, okOrigins);

  const url = new URL(request.url);
  if (url.pathname === '/ping') {
    const h = cors(origin, okOrigins); h.set('content-type', 'application/json'); h.set('cache-control', 'no-store');
    return new Response(JSON.stringify({ok: true, app: 'telenova-helper', v: 1}), {headers: h});
  }
  // the Telegram application details that come with the build, for the site's sign-in page. Set by the owner as
  // secrets (wrangler secret put TG_API_ID / TG_API_HASH) - never in the repository. Only allowed origins get here.
  if (url.pathname === '/tgapp') {
    const h = cors(origin, okOrigins); h.set('content-type', 'application/json'); h.set('cache-control', 'no-store');
    const id = String(env.TG_API_ID || '').trim(), hash = String(env.TG_API_HASH || '').trim().toLowerCase();
    if (!/^\d{3,12}$/.test(id) || !/^[0-9a-f]{32}$/.test(hash)) return new Response(JSON.stringify({error: 'not_set'}), {status: 404, headers: h});
    return new Response(JSON.stringify({id, hash}), {headers: h});
  }
  // where the owner's AI subtitle server is reachable over https right now, and its access token. Both are stored by
  // the PC itself each time its tunnel starts (kodi-build/server/tunnel.py -> wrangler secret put AI_SERVER_URL /
  // AI_SERVER_TOKEN). Only allowed origins get here.
  if (url.pathname === '/ai') {
    const h = cors(origin, okOrigins); h.set('content-type', 'application/json'); h.set('cache-control', 'no-store');
    const at = String(env.AI_SERVER_URL || '').trim().replace(/\/+$/, ''), tok = String(env.AI_SERVER_TOKEN || '').trim();
    if (!/^https:\/\/[a-z0-9.-]+$/i.test(at) || !/^[\w-]{20,80}$/.test(tok)) return new Response(JSON.stringify({error: 'not_set'}), {status: 404, headers: h});
    return new Response(JSON.stringify({url: at, token: tok}), {headers: h});
  }
  // 7.1.4: the ranged AUDIO relay for the AI subtitles (web/audiofetch.js), for a video host that sends no CORS.
  // POST /arelay/reg {u} -> {tok}: the page registers the host of what it plays now (3 h). GET /arelay/<tok>?u=<url>
  // with Range (at most 4 MB per request, 90 requests a minute per IP): only that host, https, never an IP literal /
  // local name. 8.0.1: a debrid host is no longer refused (owner decision 03/12: AI subtitles for Real-Debrid too, the
  // best way with full function) but runs in RD-safe mode - see AR_RD below.
  if (url.pathname === '/arelay/reg' || url.pathname.startsWith('/arelay/')) return arelay(request, env, url, origin, okOrigins);
  // the drop box of a setup hand-over: POST /drop (sealed bytes, at most 3 MB) -> {id}; GET /drop/<id> -> the bytes,
  // once. 15 minutes at most. Ids are 128 random bits; the contents are sealed on the device.
  if (url.pathname === '/drop' || url.pathname.startsWith('/drop/')) {
    const h = cors(origin, okOrigins); h.set('cache-control', 'no-store');
    if (!env.DROP) return fail(503, 'no_drop', origin, okOrigins);
    if (request.method === 'POST' && url.pathname === '/drop') {
      const buf = await readCapped(request, 3 * 1024 * 1024);   // 11.11.0: read only up to the limit
      if (!buf || !buf.byteLength) return fail(413, 'size', origin, okOrigins);
      const r = new Uint8Array(16); crypto.getRandomValues(r);
      const id = Array.from(r, (b) => b.toString(16).padStart(2, '0')).join('');
      await env.DROP.put('d:' + id, buf, {expirationTtl: 900});
      h.set('content-type', 'application/json');
      return new Response(JSON.stringify({id}), {headers: h});
    }
    const m = /^\/drop\/([0-9a-f]{32})$/.exec(url.pathname);
    if (request.method === 'GET' && m) {
      const buf = await env.DROP.get('d:' + m[1], 'arrayBuffer');
      if (!buf) return fail(404, 'gone', origin, okOrigins);
      await env.DROP.delete('d:' + m[1]);
      h.set('content-type', 'application/octet-stream');
      return new Response(buf, {headers: h});
    }
    return fail(405, 'method', origin, okOrigins);
  }
  // All in one (web/aio.js): one sealed vault per user name + password. The address IS derived from the password (the
  // helper never sees either), so there is nothing to list or guess offline; misses are limited per network.
  if (url.pathname.startsWith('/aio/')) {
    const h = cors(origin, okOrigins); h.set('cache-control', 'no-store');
    h.set('Access-Control-Allow-Methods', 'GET, PUT, OPTIONS');
    const m = /^\/aio\/([0-9a-f]{64})$/.exec(url.pathname);
    if (!env.DROP) return fail(503, 'no_drop', origin, okOrigins);
    if (!m) return fail(400, 'id', origin, okOrigins);
    // 11.8.0: counted per network (netKey: an IPv6 client owns a whole /64 and could take a fresh address per guess)
    const ip = netKey(request.headers.get('cf-connecting-ip') || 'x');
    const rk = 'r:' + ip + ':' + Math.floor(Date.now() / 3600000);
    const misses = Number(await env.DROP.get(rk) || 0);
    if (misses >= 20) return fail(429, 'busy', origin, okOrigins);
    if (request.method === 'PUT') {
      const buf = await readCapped(request, 3 * 1024 * 1024);   // 11.11.0: read only up to the limit
      if (!buf || !buf.byteLength) return fail(413, 'size', origin, okOrigins);
      await env.DROP.put('a:' + m[1], buf);
      return new Response(null, {status: 204, headers: h});
    }
    if (request.method === 'GET') {
      const buf = await env.DROP.get('a:' + m[1], 'arrayBuffer');
      if (!buf) { await env.DROP.put(rk, String(misses + 1), {expirationTtl: 3700}); return fail(404, 'none', origin, okOrigins); }
      h.set('content-type', 'application/octet-stream');
      return new Response(buf, {headers: h});
    }
    return fail(405, 'method', origin, okOrigins);
  }
  // the mailbox of an automatic Telegram sign-in (web/tg.js): a device that restored a backup leaves its sealed login
  // token here for a device of the same household to approve. PUT / GET / DELETE /link/<32 hex>; 90 seconds, 2 KB.
  // The channel name and the seal both come from a secret only the household's devices hold.
  if (url.pathname.startsWith('/link/')) {
    const h = cors(origin, okOrigins); h.set('cache-control', 'no-store');
    h.set('Access-Control-Allow-Methods', 'GET, PUT, DELETE, OPTIONS');
    const m = /^\/link\/([0-9a-f]{32})$/.exec(url.pathname);
    const mb = mailbox(env);   // 11.11.0: a Durable Object when bound (see mailbox())
    if (!mb) return fail(503, 'no_drop', origin, okOrigins);
    if (!m) return fail(400, 'channel', origin, okOrigins);
    if (request.method === 'PUT') {
      const buf = await readCapped(request, 2048);
      if (!buf || !buf.byteLength) return fail(413, 'size', origin, okOrigins);
      await mb.put(m[1], 'l', buf, 90);
      return new Response(null, {status: 204, headers: h});
    }
    if (request.method === 'GET') {
      const buf = await mb.get(m[1], 'l', 'arrayBuffer');
      if (!buf) return new Response(null, {status: 204, headers: h});
      h.set('content-type', 'application/octet-stream');
      return new Response(buf, {headers: h});
    }
    if (request.method === 'DELETE') { await mb.del(m[1], 'l'); return new Response(null, {status: 204, headers: h}); }
    return fail(405, 'method', origin, okOrigins);
  }
  // V9.0 (4יד) sleep watch (web/sleep.js): a sensor hub (phone / iPad / PC next to the watch) leaves its latest STATE
  // for the player here. PUT / GET / DELETE /sleep/<32 hex>; 10 minutes; only whitelisted state fields are kept, so
  // heart-rate values can never be stored even if a client sent them. GET adds age_s (seconds since the PUT).
  if (url.pathname.startsWith('/sleep/')) return sleepRoute(request, env, url, origin, okOrigins);
  // 9.0.x (4טז): the shared intro store. GET / PUT /intro/<key>; a small sure segment only (no personal data, no IP kept);
  // PUT rate-limited per client (hashed address, 1 h); a missing key answers 404 {"miss":true} (Kodi reads a bare 404 as
  // "route not deployed").
  if (url.pathname.startsWith('/intro/')) return introRoute(request, env, url, origin, okOrigins);
  // 7.1 Transfer & Sync: the rendezvous of two devices (web/transfer.js). Only opaque bytes pass; see XferHub below.
  if (url.pathname === '/xfer' || url.pathname.startsWith('/xfer/')) return xferRoute(request, env, url, origin, okOrigins);
  // 11.14.x: the Google Drive sign-in with a code (TVs, car head units): see gdtvRoute() below
  if (url.pathname === '/gdtv' || url.pathname.startsWith('/gdtv/')) return gdtvRoute(request, env, url, origin, okOrigins);
  const target = allowed(request.headers.get('x-tn-target') || '', env);
  if (!target) return fail(403, 'host', origin, okOrigins);

  const fwd = new Headers();
  const host = target.hostname.toLowerCase();
  for (const k of PASS_REQ) {
    const v = request.headers.get(k);
    if (!v) continue;
    if (SECRET_HOSTS[k] && !SECRET_HOSTS[k].includes(host)) continue;   // a secret never leaves for another host
    fwd.set(k, v);
  }
  const ck = request.headers.get('x-tn-cookie');
  if (ck && COOKIE_HOSTS.includes(host)) fwd.set('cookie', ck);
  fwd.set('user-agent', 'Mozilla/5.0 (TeleNova helper)');
  if (HOST_HEADERS[host]) for (const k of Object.keys(HOST_HEADERS[host])) fwd.set(k, HOST_HEADERS[host][k]);

  let body;
  if (!['GET', 'HEAD'].includes(request.method)) {
    body = await readCapped(request, MAX_BODY);   // 11.11.0: a chunked body was read whole before the check
    if (!body) return fail(413, 'too_large', origin, okOrigins);
  }

  let res;
  try {
    res = await fetch(target.toString(), {method: request.method, headers: fwd, body, redirect: 'manual'});
  } catch (e) {
    return fail(502, 'upstream', origin, okOrigins);
  }
  const h = cors(origin, okOrigins);
  for (const k of PASS_RES) { const v = res.headers.get(k); if (v) h.set(k, v); }
  // cookies (ktuvit login) go back as a readable header; the browser cannot store third-party cookies anyway
  const sc = !COOKIE_HOSTS.includes(host) ? [] : typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
  if (sc.length) h.set('x-tn-set-cookie', sc.map(c => c.split(';')[0]).join('; '));
  // redirects: only follow to an allowlisted host, else report it
  if (res.status >= 300 && res.status < 400) {
    const loc = res.headers.get('location') || '';
    let next = null;
    try { next = allowed(new URL(loc, target).toString(), env); } catch (e) { next = null; }
    h.set('x-tn-status', String(res.status));
    h.set('cache-control', 'no-store');
    h.set('content-type', 'application/json');
    return new Response(JSON.stringify({redirect: next ? next.toString() : null}), {status: 200, headers: h});
  }
  if (!h.has('cache-control')) h.set('cache-control', 'no-store');
  // 11.8.0: every relayed answer has the same address (<helper>/p); the target is a request header. A cacheable answer
  // (an HLS segment / playlist with max-age, read by hls.js through XHR, which has no cache: 'no-store') was then
  // stored by the browser under /p alone and served again for the NEXT target. The cache key now holds the target
  // and everything that changes the answer.
  h.set('Vary', PROXY_VARY);
  return new Response(res.body, {status: res.status, headers: h});
}
const PROXY_VARY = 'Origin, X-TN-Target, X-TN-Cookie, Range, Authorization, X-StremThru-Authorization, X-Goog-Api-Key';

// ------------------------------------------------------------------------------------------------ 11.14.x Drive code sign-in
// The Google Drive sign-in with a code (OAuth device flow, RFC 8628; web/gdrive.js) for TVs and car head units, which
// have no browser for Google's sign-in page. Google's token endpoint wants the client secret of the "TVs and Limited
// Input devices" client. It is kept here as the Worker secrets GD_TV_ID / GD_TV_SECRET (wrangler secret put) - never
// in the repository, never sent to the page.
//   POST /gdtv/code   form: scope (optional; only drive.file / drive.appdata)
//                     -> Google's {device_code, user_code, verification_url, expires_in, interval} or {error}
//   POST /gdtv/token  form: grant_type=urn:ietf:params:oauth:grant-type:device_code + device_code, or
//                     grant_type=refresh_token + refresh_token (the TV keeps its sign-in past the first hour)
//                     -> {access_token, expires_in, refresh_token?, scope, token_type} or Google's {error}
//   GET  /gdtv/status -> 200 {ok: true} when set up, else 503 {error: 'notset'} (asks nothing of Google)
// No other grant and no other scope passes. Without both secrets: 503 {"error":"notset"}. Nothing is kept or logged.
export const GDTV = {
  SCOPES: ['https://www.googleapis.com/auth/drive.file', 'https://www.googleapis.com/auth/drive.appdata'],
  DEVICE_GRANT: 'urn:ietf:params:oauth:grant-type:device_code',
  CODE_URL: 'https://oauth2.googleapis.com/device/code', TOKEN_URL: 'https://oauth2.googleapis.com/token',
  MAX_BODY: 4096, MAX_ANSWER: 16384,
};
const GDTV_CODE_KEYS = ['device_code', 'user_code', 'verification_url', 'verification_uri', 'expires_in', 'interval', 'error', 'error_description'];
const GDTV_TOKEN_KEYS = ['access_token', 'expires_in', 'refresh_token', 'scope', 'token_type', 'error', 'error_description'];
function gdtvCreds(env) {
  const id = String((env && env.GD_TV_ID) || '').trim(), secret = String((env && env.GD_TV_SECRET) || '').trim();
  return /^[0-9]{6,}-[a-z0-9]{8,}\.apps\.googleusercontent\.com$/.test(id) && /^[A-Za-z0-9_-]{10,100}$/.test(secret) ? {id, secret} : null;
}
// a scope list -> the scopes to ask for, or null when one is not allowed ('' = both)
export function gdtvScopes(raw) {
  const asked = String(raw || '').trim().split(/\s+/).filter(Boolean);
  if (!asked.length) return GDTV.SCOPES.join(' ');
  if (asked.length > 4 || asked.some((s) => !GDTV.SCOPES.includes(s))) return null;
  return Array.from(new Set(asked)).join(' ');
}
// the form for Google, or {error} for a request that is not allowed
export function gdtvForm(kind, p, c) {
  if (kind === 'code') {
    const scope = gdtvScopes(p.get('scope'));
    return scope ? {body: new URLSearchParams({client_id: c.id, scope})} : {error: 'scope'};
  }
  const grant = p.get('grant_type') || '';
  if (grant === GDTV.DEVICE_GRANT) {
    const dc = p.get('device_code') || '';
    if (!/^[A-Za-z0-9._~+/=-]{8,512}$/.test(dc)) return {error: 'device_code'};
    return {body: new URLSearchParams({client_id: c.id, client_secret: c.secret, device_code: dc, grant_type: grant})};
  }
  if (grant === 'refresh_token') {
    const rt = p.get('refresh_token') || '';
    if (!/^[A-Za-z0-9._~+/-]{10,1024}$/.test(rt)) return {error: 'refresh_token'};
    return {body: new URLSearchParams({client_id: c.id, client_secret: c.secret, refresh_token: rt, grant_type: grant})};
  }
  return {error: 'grant'};
}
async function gdtvRoute(request, env, url, origin, okOrigins) {
  // 23/12: GET /gdtv/status -> 200 {"ok":true} when both secrets are set, else 503 {"error":"notset"}: the page asks
  // once before it shows the code button (it used to show it, and only a press told that nothing was set up). Nothing
  // of the secrets is in the answer.
  if (url.pathname === '/gdtv/status') {
    if (request.method !== 'GET') return fail(405, 'method', origin, okOrigins);
    if (!gdtvCreds(env)) return fail(503, 'notset', origin, okOrigins);
    const h = cors(origin, okOrigins);
    h.set('content-type', 'application/json');
    h.set('cache-control', 'no-store');
    return new Response('{"ok":true}', {status: 200, headers: h});
  }
  const kind = url.pathname === '/gdtv/code' ? 'code' : url.pathname === '/gdtv/token' ? 'token' : '';
  if (!kind) return fail(404, 'none', origin, okOrigins);
  if (request.method !== 'POST') return fail(405, 'method', origin, okOrigins);
  const c = gdtvCreds(env);
  if (!c) return fail(503, 'notset', origin, okOrigins);
  const buf = await readCapped(request, GDTV.MAX_BODY);
  if (!buf) return fail(413, 'size', origin, okOrigins);
  const f = gdtvForm(kind, new URLSearchParams(new TextDecoder().decode(buf)), c);
  if (f.error) return fail(400, f.error, origin, okOrigins);
  let res;
  try {
    res = await fetch(kind === 'code' ? GDTV.CODE_URL : GDTV.TOKEN_URL, {method: 'POST', redirect: 'manual',
      headers: {'content-type': 'application/x-www-form-urlencoded', accept: 'application/json'}, body: f.body.toString()});
  } catch (e) {
    return fail(502, 'upstream', origin, okOrigins);
  }
  const raw = await readCapped(res, GDTV.MAX_ANSWER);
  let j = null;
  try { j = raw ? JSON.parse(new TextDecoder().decode(raw)) : null; } catch (e) { j = null; }
  if (!j || typeof j !== 'object' || Array.isArray(j)) return fail(502, 'upstream', origin, okOrigins);
  const out = {};
  for (const k of kind === 'code' ? GDTV_CODE_KEYS : GDTV_TOKEN_KEYS) {
    const v = j[k];
    if (typeof v === 'number' && isFinite(v)) out[k] = v;
    else if (typeof v === 'string') out[k] = v.slice(0, k === 'error_description' ? 200 : 4096);
  }
  // a token for any other scope is never handed out (Google gives only what was asked; this is the second lock)
  if (out.access_token && out.scope && out.scope.split(/\s+/).some((s) => s && !GDTV.SCOPES.includes(s))) return fail(502, 'scope', origin, okOrigins);
  const text = JSON.stringify(out);
  if (text.includes(c.secret)) return fail(502, 'upstream', origin, okOrigins);   // (never: the secret is not echoed)
  const h = cors(origin, okOrigins);
  h.set('content-type', 'application/json');
  h.set('cache-control', 'no-store');
  const st = res.status >= 200 && res.status < 600 && !(res.status >= 300 && res.status < 400) ? res.status : 502;
  return new Response(text, {status: st, headers: h});
}

// ------------------------------------------------------------------------------------------------ 7.1 Transfer & Sync
// The relay of the Transfer & Sync tool. It never sees anything it could read: the two devices agree a key with
// ECDH P-256 and every message is sealed on the device (web/transfer.js). Here there is only a 4-digit code table,
// one session per transfer, first join wins, messages read once, limits per network, nothing kept after 15 minutes.
//   POST /xfer/open {role:'send'|'recv', info, c?}  -> {sid, code?, exp}   (only a sender gets a code)
//   GET  /xfer/code/<4 digits>                      -> {sid, c, info}      (9.0.2: valid until it ends; one join only)
//   POST /xfer/<sid>/join {info, y, mac?}           -> 204, the second join 409
//   POST /xfer/<sid>/reveal {y, n?, mac?, info?}     -> 204 (the opener's half, once)
//   GET  /xfer/<sid>/peer?as=o|j                    -> {join?, reveal?}
//   PUT/GET /xfer/<sid>/m/<o|j>/<seq>               -> a frame (1 MB at most, 25 MB a session), read once (204 = not yet)
//   DELETE /xfer/<sid>
// Durable Objects (binding XFER, class XferHub; SQLite storage, which the free plan has) when bound; otherwise the
// same in a separate KV namespace XFERKV with no atomic claims (a stated race); otherwise 503 'no_xfer'.
export const XFER = {CODE_TTL: 600, SESSION_TTL: 900, FRAME_MAX: 1024 * 1024, SESSION_MAX: 25 * 1024 * 1024,
  OPEN_PER_HOUR: 60, MISS_10MIN: 5, MISS_DAY: 20, MISS_ALL_10MIN: 100};
// 7.1 (fix): the limits count per network, not per address - an IPv6 client owns a whole /64, so the key is the /64
// (IPv4: the address). A global miss budget (MISS_ALL_10MIN over every network) keeps a guess of all 10,000 codes
// far beyond a code's 10 minutes even from many networks.
export function netKey(ip) {
  ip = String(ip || 'x').trim().toLowerCase();
  if (ip.indexOf(':') < 0) return ip;
  let head = ip.split('%')[0], parts;
  if (head.indexOf('::') >= 0) { const ab = head.split('::'), a = ab[0] ? ab[0].split(':') : [], b = ab[1] ? ab[1].split(':') : [];
    parts = a.concat(new Array(Math.max(0, 8 - a.length - b.length)).fill('0'), b); } else parts = head.split(':');
  return parts.slice(0, 4).map((x) => (x || '0').replace(/^0+(?=.)/, '')).join(':') + '::/64';
}
const hex = (n) => { const r = new Uint8Array(n); crypto.getRandomValues(r); return Array.from(r, (b) => b.toString(16).padStart(2, '0')).join(''); };
const xjson = (obj, status, h) => { h.set('content-type', 'application/json'); return new Response(JSON.stringify(obj), {status: status || 200, headers: h}); };
const cleanInfo = (i) => { const o = {}; i = i && typeof i === 'object' ? i : {};
  for (const k of ['kind', 'shell', 'name', 'ver']) if (i[k] != null) o[k] = String(i[k]).slice(0, k === 'name' ? 40 : 24); return o; };
const B64 = /^[A-Za-z0-9_-]{8,200}$/;

// the store a hub works on: DO storage (get/put/delete, values structured) or a KV namespace (JSON / bytes, TTL)
function kvStore(kv) {
  return {
    async get(k) { const v = await kv.get(k, 'arrayBuffer'); if (!v) return undefined; const u = new Uint8Array(v);
      if (u[0] === 1) return u.slice(1); return JSON.parse(new TextDecoder().decode(u.subarray(1))); },
    async put(k, v, ttl) { let body; if (v instanceof Uint8Array) { body = new Uint8Array(v.length + 1); body[0] = 1; body.set(v, 1); }
      else { const t = new TextEncoder().encode(JSON.stringify(v)); body = new Uint8Array(t.length + 1); body.set(t, 1); }
      await kv.put(k, body, {expirationTtl: Math.max(60, ttl || XFER.SESSION_TTL)}); },
    async delete(k) { await kv.delete(k); },
  };
}
// all the rules, on any store; `now` is injectable for the tests
export async function xferOp(st, op, a, now) {
  now = now || Date.now();
  const live = (v) => v && v.exp > now;
  if (op === 'limit') {                              // a = {ip, what:'open'|'miss'}; true when still allowed
    if (a.what === 'open') {
      const k = 'lo:' + netKey(a.ip) + ':' + Math.floor(now / 3600000), n = (await st.get(k)) || 0;
      if (n >= XFER.OPEN_PER_HOUR) return false;
      await st.put(k, n + 1, 3700); return true;
    }
    const net = netKey(a.ip), slot = Math.floor(now / 600000);
    const k1 = 'lm:' + net + ':' + slot, k2 = 'ld:' + net + ':' + Math.floor(now / 86400000), k3 = 'lg:' + slot;
    const n1 = (await st.get(k1)) || 0, n2 = (await st.get(k2)) || 0, n3 = (await st.get(k3)) || 0;
    if (a.count) { await st.put(k1, n1 + 1, 700); await st.put(k2, n2 + 1, 86500); await st.put(k3, n3 + 1, 700); }
    return n1 < XFER.MISS_10MIN && n2 < XFER.MISS_DAY && n3 < XFER.MISS_ALL_10MIN;
  }
  if (op === 'alloc') {                              // a = {sid, c, info}: a random free code
    for (let i = 0; i < 40; i++) {
      const r = new Uint16Array(1); crypto.getRandomValues(r);
      const code = String(r[0] % 10000).padStart(4, '0');
      if (live(await st.get('c:' + code))) continue;
      await st.put('c:' + code, {sid: a.sid, c: a.c, info: a.info, exp: now + XFER.CODE_TTL * 1000}, XFER.CODE_TTL);
      return code;
    }
    return '';
  }
  if (op === 'take') {
    // 9.0.2: a found code stays until it ends (10 minutes): a receiver whose connection dropped after the lookup can
    // type it again. Only one device can join the session (join 409), so a second finder gains nothing.
    const v = await st.get('c:' + a.code);
    return live(v) ? {sid: v.sid, c: v.c, info: v.info} : null;
  }
  // 11.11.0: a mailbox entry (see mailbox()): bytes with their own end time, so the alarm empties the instance
  if (op === 'mput') { await st.put('b:' + a.k, {exp: now + a.ttl * 1000, b: a.bytes}, a.ttl); return {status: 204}; }
  if (op === 'mget') { const v = await st.get('b:' + a.k); return live(v) ? {status: 200, bytes: v.b} : {status: 204}; }
  if (op === 'mdel') { await st.delete('b:' + a.k); return {status: 204}; }
  const sk = 's:' + a.sid, s = await st.get(sk);
  if (op === 'init') { await st.put(sk, {exp: now + XFER.SESSION_TTL * 1000, role: a.role, info: a.info, bytes: 0}, XFER.SESSION_TTL); return true; }
  if (!live(s)) return {status: 404, error: 'gone'};
  const save = () => st.put(sk, s, Math.ceil((s.exp - now) / 1000));
  if (op === 'join') { if (s.join) return {status: 409, error: 'taken'}; s.join = a.body; await save(); return {status: 204}; }
  if (op === 'reveal') { if (s.reveal) return {status: 409, error: 'taken'}; s.reveal = a.body; await save(); return {status: 204}; }
  if (op === 'peer') return {status: 200, body: a.as === 'o' ? {join: s.join || null} : {reveal: s.reveal || null, role: s.role, info: s.info}};
  if (op === 'put') {
    if (!s.join) return {status: 409, error: 'alone'};
    if (s.bytes + a.bytes.length > XFER.SESSION_MAX) return {status: 413, error: 'size'};
    const mk = 'm:' + a.sid + ':' + a.dir + ':' + a.seq;
    if (await st.get(mk)) return {status: 409, error: 'seq'};
    s.bytes += a.bytes.length; await save();
    await st.put(mk, a.bytes, Math.ceil((s.exp - now) / 1000));
    return {status: 204};
  }
  if (op === 'get') { const mk = 'm:' + a.sid + ':' + a.dir + ':' + a.seq, v = await st.get(mk);
    if (!v) return {status: 204}; await st.delete(mk); return {status: 200, bytes: v}; }
  if (op === 'del') { await st.delete(sk); return {status: 204}; }
  return {status: 400, error: 'op'};
}
// 11.8.0: a limit counter key ends with the number of its period: lo: hour, lm: / lg: 10 minutes, ld: day
export function limitDone(k, now) {
  const slot = Number(k.slice(k.lastIndexOf(':') + 1)), len = {lo: 3600000, lm: 600000, lg: 600000, ld: 86400000}[k.slice(0, 2)];
  return !len || !isFinite(slot) || Math.floor(now / len) > slot;
}
// the Durable Object: one instance holds the code table and the limits ('hub'), one instance per session
export class XferHub {
  constructor(state) { this.state = state; }
  async fetch(req) {
    // 11.11.0: x-a is URI-encoded (see xferBackend)
    const st = this.state.storage, op = req.headers.get('x-op'), a = JSON.parse(decodeURIComponent(req.headers.get('x-a') || '%7B%7D'));
    if (op === 'put' || op === 'mput') a.bytes = new Uint8Array(await req.arrayBuffer());
    const store = {get: (k) => st.get(k), put: (k, v) => st.put(k, v), delete: (k) => st.delete(k)};
    const r = await xferOp(store, op, a);
    // 11.11.0: a mailbox read changes nothing, and each setAlarm() is billed as a row written (players poll every 15 s)
    if (op !== 'mget') { try { await st.setAlarm(Date.now() + (XFER.SESSION_TTL + 60) * 1000); } catch (e) { /* no alarms: entries still expire by their time */ } }
    if (r && r.bytes) return new Response(r.bytes, {headers: {'x-st': String(r.status)}});
    return new Response(JSON.stringify(r === undefined ? null : r));
  }
  async alarm() {                                    // nothing is kept: the instance empties itself after its time
    const st = this.state.storage, now = Date.now();
    // 11.8.0: the limit counters (numbers, no exp) were all deleted here, the day count too: 16 quiet minutes reset
    // MISS_DAY. A counter now goes only when its own hour / 10 minutes / day is over (limitDone); one that is still
    // running keeps a later alarm.
    let keep = false;
    try {
      const all = await st.list();
      for (const [k, v] of all) {
        const lim = /^l[omdg]:/.test(k);
        if (lim ? limitDone(k, now) : !(v && v.exp > now)) await st.delete(k); else keep = true;
      }
      if (keep) await st.setAlarm(now + 3600 * 1000);
    } catch (e) { /* the next alarm */ }
  }
}
// 11.11.0: the short mailboxes (/sleep: the hub posts every 30 s, 10 min life; /link: the Kodi form of the same post, and
// the Telegram link sign-in, 90 s life) were KV writes: a sleep hub left running for a night made ~240 writes an hour,
// and the free KV plan allows 1,000 writes a DAY - after about four hours every KV write failed (500) until midnight
// UTC: the hub's states stopped and so did /drop, /aio, /intro and /arelay registration. They live on the Durable
// Object (100,000 requests and row writes a day on the free plan) when it is bound, one instance per channel; KV only
// when there is no Durable Object. value: a string or an ArrayBuffer; get(.., type) answers the same type as KV would.
function mailbox(env) {
  if (env.XFER && env.XFER.idFromName) {
    const call = xferBackend(env);
    return {
      put: (id, kind, v, ttl) => call('mb:' + id, 'mput', {k: kind, ttl, bytes: typeof v === 'string' ? new TextEncoder().encode(v) : new Uint8Array(v)}),
      get: async (id, kind, type) => {
        const r = await call('mb:' + id, 'mget', {k: kind});
        if (!r || r.status !== 200 || !r.bytes) return null;
        return type === 'text' ? new TextDecoder().decode(r.bytes) : r.bytes.slice().buffer;
      },
      del: (id, kind) => call('mb:' + id, 'mdel', {k: kind}),
    };
  }
  if (!env.DROP) return null;
  return {
    put: (id, kind, v, ttl) => env.DROP.put(kind + ':' + id, v, {expirationTtl: ttl}),
    get: (id, kind, type) => (type === 'text' ? env.DROP.get(kind + ':' + id) : env.DROP.get(kind + ':' + id, type)),
    del: (id, kind) => env.DROP.delete(kind + ':' + id),
  };
}
function xferBackend(env) {
  if (env.XFER && env.XFER.idFromName) {
    return async (name, op, a) => {
      const stub = env.XFER.get(env.XFER.idFromName(name));
      const head = Object.assign({}, a); delete head.bytes;
      // 11.11.0: a header carries Latin-1 bytes only: a device name in Hebrew / Russian (Kodi's System.FriendlyName goes
      // into info.name) made this call throw ("Cannot convert argument to a ByteString") or arrive garbled
      const r = await stub.fetch('https://xfer/', {method: 'POST', headers: {'x-op': op, 'x-a': encodeURIComponent(JSON.stringify(head))}, body: a.bytes || null});
      if (r.headers.get('x-st')) return {status: 200, bytes: new Uint8Array(await r.arrayBuffer())};
      return r.json();
    };
  }
  if (env.XFERKV) { const st = kvStore(env.XFERKV); return (name, op, a) => xferOp(st, op, a); }
  return null;
}
async function xferRoute(request, env, url, origin, okOrigins) {
  const h = cors(origin, okOrigins); h.set('cache-control', 'no-store');
  const call = xferBackend(env);
  if (!call) return fail(503, 'no_xfer', origin, okOrigins);
  const ip = request.headers.get('cf-connecting-ip') || 'x', p = url.pathname, M = request.method;
  // 11.11.0: read only up to 4 KB (text() read a chunked body whole first)
  const body = async () => { try { const b = await readCapped(request, 4096); return b ? JSON.parse(new TextDecoder().decode(b)) : null; } catch (e) { return null; } };
  if (p === '/xfer/open' && M === 'POST') {
    const b = await body();
    if (!b || (b.role !== 'send' && b.role !== 'recv')) return fail(400, 'body', origin, okOrigins);
    if (b.role === 'send' && !(typeof b.c === 'string' && B64.test(b.c))) return fail(400, 'c', origin, okOrigins);
    if (!(await call('hub', 'limit', {ip, what: 'open'}))) return fail(429, 'busy', origin, okOrigins);
    const sid = hex(16), info = cleanInfo(b.info);
    await call(sid, 'init', {sid, role: b.role, info});
    const out = {sid, exp: Date.now() + XFER.SESSION_TTL * 1000};
    if (b.role === 'send') { out.code = await call('hub', 'alloc', {sid, c: b.c, info}); if (!out.code) return fail(503, 'codes', origin, okOrigins); }
    return xjson(out, 200, h);
  }
  let m = /^\/xfer\/code\/(\d{4})$/.exec(p);
  if (m && M === 'GET') {
    if (!(await call('hub', 'limit', {ip, what: 'miss'}))) return fail(429, 'busy', origin, okOrigins);
    const r = await call('hub', 'take', {code: m[1]});
    if (!r) { await call('hub', 'limit', {ip, what: 'miss', count: true}); return fail(404, 'code', origin, okOrigins); }
    return xjson(r, 200, h);
  }
  m = /^\/xfer\/([0-9a-f]{32})(?:\/(join|reveal|peer|m\/([oj])\/(\d{1,6})))?$/.exec(p);
  if (!m) return fail(404, 'path', origin, okOrigins);
  const sid = m[1], what = m[2] || '';
  const reply = (r) => r.status === 204 ? new Response(null, {status: 204, headers: h}) : r.status === 200 ? xjson(r.body, 200, h) : fail(r.status, r.error, origin, okOrigins);
  if (!what && M === 'DELETE') return reply(await call(sid, 'del', {sid}));
  if ((what === 'join' || what === 'reveal') && M === 'POST') {
    const b = await body();
    if (!b || typeof b.y !== 'string' || !B64.test(b.y)) return fail(400, 'body', origin, okOrigins);
    const keep = {y: b.y};
    for (const k of ['n', 'mac']) if (typeof b[k] === 'string' && B64.test(b[k])) keep[k] = b[k];
    if (b.info) keep.info = cleanInfo(b.info);
    return reply(await call(sid, what, {sid, body: keep}));
  }
  // 9.0.2: as=o|j; Kodi add-ons before 9.0.2 sent role=send|recv and get 400 'old' (they could never finish)
  if (what === 'peer' && M === 'GET') {
    const as = url.searchParams.get('as');
    if (as !== 'o' && as !== 'j') return fail(400, 'old', origin, okOrigins);
    return reply(await call(sid, 'peer', {sid, as}));
  }
  if (m[3]) {
    const a = {sid, dir: m[3], seq: Number(m[4])};
    if (M === 'PUT') {
      const raw = await readCapped(request, XFER.FRAME_MAX);   // 11.11.0: read only up to the limit
      const buf = new Uint8Array(raw || 0);
      if (!raw || !buf.length) return fail(413, 'size', origin, okOrigins);
      a.bytes = buf;
      return reply(await call(sid, 'put', a));
    }
    if (M === 'GET') {
      const r = await call(sid, 'get', a);
      if (r.status !== 200) return reply(r);
      h.set('content-type', 'application/octet-stream');
      return new Response(r.bytes, {headers: h});
    }
  }
  return fail(405, 'method', origin, okOrigins);
}

export const DEBRID_HOSTS = /(^|\.)(real-debrid\.com|rdeb\.io|alldebrid\.(com|fr)|debrid-link\.(com|fr)|premiumize\.me|torbox\.app|tb-cdn\.st|offcloud\.com|easydebrid\.com|debrider\.app)$/i;
const AR = {MAX: 4 * 1024 * 1024, PER_MIN: 90, TTL: 3 * 3600};
// 8.0.1 RD-safe mode (a debrid link). The old rule refused debrid hosts outright (design_rd.md: an RD link read from
// a shared Cloudflare IP can look like account sharing). The owner chose full function instead (03/12), so the risk is
// kept small: the page tries the owner's own PC first; here a debrid token is locked to ONE exact URL and lives 20
// minutes, a request is at most 2 MB, one request at a time per token (a second one in flight -> 429 'busy'), and a
// title never gets more than CAP bytes (counted per URL for 6 h, so a fresh token does not reset it) - never the file.
export const AR_RD = {MAX: 2 * 1024 * 1024, TTL: 20 * 60, CAP: 2 * 1024 * 1024 * 1024, CAP_TTL: 6 * 3600, STEP: 64 * 1024 * 1024};
// 11.11.0: the per-title count was a KV write after EVERY read (<= 2 MB): the page may read up to 1 GB of a title, about
// 500 writes, and the free KV plan allows 1,000 writes a day (two titles, then every KV write fails until midnight
// UTC). KV also takes one write a second per key, and a quick 2 MB read met that limit: the put threw after the bytes
// were read and the page got a 500. The exact count is kept here per isolate; KV gets it only each STEP (64 MB, <= 32
// writes for the whole cap), and a failed write no longer loses the answer. A new isolate starts from the last
// written count, so the cap can be exceeded by at most STEP per isolate change.
const arUsed = new Map();
const arRate = new Map();
const arBusy = new Set();
export function relayTarget(raw, host) {
  let u;
  try { u = new URL(raw); } catch (e) { return null; }
  const h = u.hostname.toLowerCase();
  if (u.protocol !== 'https:' || u.username || u.password || (u.port && u.port !== '443')) return null;
  // 11.8.0: a trailing dot ("localhost.", "x.local.") passed the name checks below
  if (h.endsWith('.') || /^[\d.]+$/.test(h) || h.includes(':') || h.startsWith('[') || !h.includes('.') || /(^|\.)(localhost|local|internal|lan|home)$/.test(h)) return null;
  if (host && h !== host) return null;
  return u;
}
async function urlKey(u) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(u));
  return Array.from(new Uint8Array(d).slice(0, 16), (b) => b.toString(16).padStart(2, '0')).join('');
}
async function arelay(request, env, url, origin, okOrigins) {
  if (!env.DROP) return fail(503, 'store', origin, okOrigins);
  const ip = netKey(request.headers.get('cf-connecting-ip') || 'x'), minute = Math.floor(Date.now() / 60000);   // 11.8.0: per network
  const rk = ip + ':' + minute, cnt = (arRate.get(rk) || 0) + 1;
  arRate.set(rk, cnt);
  if (arRate.size > 5000) arRate.clear();
  if (cnt > AR.PER_MIN) return fail(429, 'rate', origin, okOrigins);
  if (url.pathname === '/arelay/reg') {
    if (request.method !== 'POST') return fail(405, 'method', origin, okOrigins);
    let b = null;
    try { const raw = await readCapped(request, 4096); b = raw ? JSON.parse(new TextDecoder().decode(raw)) : null; } catch (e) { b = null; }   // 11.11.0: capped
    const t = b && relayTarget(String(b.u || ''), '');
    if (!t) return fail(400, 'target', origin, okOrigins);
    const a = new Uint8Array(16); crypto.getRandomValues(a);
    const tok = Array.from(a, (x) => x.toString(16).padStart(2, '0')).join('');
    const rd = DEBRID_HOSTS.test(t.hostname);
    if (rd) await env.DROP.put('ar:' + tok, JSON.stringify({h: t.hostname.toLowerCase(), rd: 1, u: t.toString()}), {expirationTtl: AR_RD.TTL});
    else await env.DROP.put('ar:' + tok, t.hostname.toLowerCase(), {expirationTtl: AR.TTL});
    const h = cors(origin, okOrigins); h.set('content-type', 'application/json'); h.set('cache-control', 'no-store');
    return new Response(JSON.stringify(rd ? {tok, rd: true, max: AR_RD.MAX, ttl: AR_RD.TTL} : {tok}), {headers: h});
  }
  const m = /^\/arelay\/([0-9a-f]{32})$/.exec(url.pathname);
  if (!m || request.method !== 'GET') return fail(404, 'none', origin, okOrigins);
  const rec = await env.DROP.get('ar:' + m[1]);
  if (!rec) return fail(403, 'token', origin, okOrigins);
  let info = {h: rec};
  if (rec.charAt(0) === '{') { try { info = JSON.parse(rec); } catch (e) { return fail(403, 'token', origin, okOrigins); } }
  let target = relayTarget(url.searchParams.get('u') || '', info.h);
  if (!target) return fail(403, 'target', origin, okOrigins);
  if (info.rd && target.toString() !== info.u) return fail(403, 'target', origin, okOrigins);   // one RD URL per token
  const max = info.rd ? AR_RD.MAX : AR.MAX;
  const rg = /^bytes=(\d+)-(\d+)$/.exec(request.headers.get('range') || '');
  if (!rg || Number(rg[2]) < Number(rg[1]) || Number(rg[2]) - Number(rg[1]) + 1 > max) return fail(416, 'range', origin, okOrigins);
  let capKey = '', used = 0;
  if (info.rd) {
    if (arBusy.has(m[1])) return fail(429, 'busy', origin, okOrigins);
    capKey = 'arc:' + await urlKey(info.u);
    const memo = arUsed.get(capKey);   // 11.11.0
    used = Math.max(Number(await env.DROP.get(capKey) || 0), memo && Date.now() - memo.t < AR_RD.CAP_TTL * 1000 ? memo.n : 0);
    if (used + Number(rg[2]) - Number(rg[1]) + 1 > AR_RD.CAP) return fail(429, 'cap', origin, okOrigins);
    arBusy.add(m[1]);
  }
  try {
    let r = null;
    for (let hop = 0; hop < 4; hop++) {
      r = await fetch(target.toString(), {headers: {Range: rg[0], 'user-agent': 'Mozilla/5.0'}, redirect: 'manual'});
      if (r.status < 300 || r.status >= 400) break;
      // a redirect: only to the same rules (never a private name / IP literal); a normal token never reaches a debrid
      // host by a redirect (that would skip the RD-safe limits)
      const next = relayTarget(new URL(r.headers.get('location') || '', target).toString(), '');
      if (!next || (!info.rd && DEBRID_HOSTS.test(next.hostname))) return fail(403, 'redirect', origin, okOrigins);
      target = next;
    }
    if (!r || r.status !== 206) return fail(r && r.status === 200 ? 416 : 502, r && r.status === 200 ? 'norange' : 'upstream', origin, okOrigins);
    const len = Number(r.headers.get('content-length') || 0);
    if (len > max) return fail(416, 'range', origin, okOrigins);
    // 11.8.0: a 206 without a length (chunked) passed unchecked, so a host that ignores the asked end streamed any
    // amount through here; the span it names must fit the limit too, and a 206 that names none is not taken
    const cr = /^bytes (\d+)-(\d+)\//.exec(r.headers.get('content-range') || '');
    if (!cr || Number(cr[2]) - Number(cr[1]) + 1 > max) return fail(416, 'range', origin, okOrigins);
    const h = cors(origin, okOrigins);
    h.set('Access-Control-Expose-Headers', 'content-range, content-length');
    for (const k of ['content-range', 'content-length', 'content-type']) { const v = r.headers.get(k); if (v) h.set(k, v); }
    h.set('cache-control', 'no-store');
    if (info.rd) {
      // RD-safe: the bytes are read whole here (<= 2 MB) so the token is busy only while RD is being read
      const buf = await r.arrayBuffer();
      const total = used + buf.byteLength;   // 11.11.0: counted here; written to KV each STEP only
      if (arUsed.size > 2000) arUsed.clear();
      arUsed.set(capKey, {n: total, t: Date.now()});
      if (Math.floor(total / AR_RD.STEP) > Math.floor(used / AR_RD.STEP)) {
        try { await env.DROP.put(capKey, String(total), {expirationTtl: AR_RD.CAP_TTL}); } catch (e) { /* kept in arUsed */ }
      }
      return new Response(buf, {status: 206, headers: h});
    }
    return new Response(r.body, {status: 206, headers: h});
  } finally { if (info.rd) arBusy.delete(m[1]); }
}

// 11.8.0: a thrown error (a KV / Durable Object hiccup, a body that cannot be read) left the platform's bare 500
// without CORS headers: the page saw only "Failed to fetch" and showed a network error. Now a JSON 500 it can read.
export async function safeHandle(request, env) {
  try { return await handle(request, env); } catch (e) {
    const okOrigins = origins(env), origin = request.headers.get('origin') || '';
    return fail(500, 'internal', origin, okOrigins);
  }
}
export default {fetch: (request, env) => safeHandle(request, env)};

// V9.0 (4יד): the sleep-watch mailbox (states only - see handle())
export const SLEEP_STATES = ['NO_DATA', 'AWAKE', 'DROWSY', 'PROBABLY', 'DETECTED'];
export function sleepClean(o) {
  if (!o || typeof o !== 'object' || o.v !== 1 || !SLEEP_STATES.includes(o.state)) return null;
  const n = (x, lo, hi) => (typeof x === 'number' && isFinite(x) && x >= lo && x <= hi ? Math.round(x) : null);
  return {v: 1, seq: n(o.seq, 0, 1e9), state: o.state, conf: typeof o.conf === 'number' && o.conf >= 0 && o.conf <= 1 ? Math.round(o.conf * 100) / 100 : 0,
    tier: o.tier === 'B' ? 'B' : 'C', onset_age_s: n(o.onset_age_s, 0, 86400), detect_age_s: n(o.detect_age_s, 0, 86400)};
}
async function sleepRoute(request, env, url, origin, okOrigins) {
  const h = cors(origin, okOrigins); h.set('cache-control', 'no-store');
  h.set('Access-Control-Allow-Methods', 'GET, PUT, DELETE, OPTIONS');
  const m = /^\/sleep\/([0-9a-f]{32})$/.exec(url.pathname);
  const mb = mailbox(env);   // 11.11.0: a Durable Object when bound (see mailbox())
  if (!mb) return fail(503, 'no_drop', origin, okOrigins);
  if (!m) return fail(400, 'channel', origin, okOrigins);
  if (request.method === 'PUT') {
    const buf = await readCapped(request, 512);
    if (!buf || !buf.byteLength) return fail(413, 'size', origin, okOrigins);
    let o = null;
    try { o = sleepClean(JSON.parse(new TextDecoder().decode(buf))); } catch (e) { o = null; }
    if (!o) return fail(400, 'state', origin, okOrigins);
    o.at = Date.now();
    await mb.put(m[1], 's', JSON.stringify(o), 600);
    return new Response(null, {status: 204, headers: h});
  }
  if (request.method === 'GET') {
    const s = await mb.get(m[1], 's', 'text');
    if (!s) return new Response(null, {status: 204, headers: h});
    let o;
    try { o = JSON.parse(s); } catch (e) { return new Response(null, {status: 204, headers: h}); }
    o.age_s = Math.max(0, Math.round((Date.now() - (o.at || 0)) / 1000));
    delete o.at;
    h.set('content-type', 'application/json');
    return new Response(JSON.stringify(o), {headers: h});
  }
  if (request.method === 'DELETE') { await mb.del(m[1], 's'); return new Response(null, {status: 204, headers: h}); }
  return fail(405, 'method', origin, okOrigins);
}

// 9.0.x (4טז): the shared intro store - only segments a client marked certain (owner rule 03/12). Accepts the web form
// {start, end, sure: true, src: 'fp' | 'introdb' | ...} and the Kodi form {s, e, kind, conf: 'fingerprint' | ...}.
export const INTRO = {CERTAIN: ['chapters', 'introdb', 'fingerprint', 'learned', 'youtube'], KINDS: ['intro', 'recap', 'credits'],
  TTL: 180 * 86400, PUTS_PER_H: 20, MAX_BODY: 1024};   // 11.11.0: 20 an hour per network keeps the free KV write quota safe
const INTRO_SRC = {fp: 'fingerprint', chap: 'chapters', yt: 'youtube', learn: 'learned'};
export function introKey(raw) {
  let k; try { k = decodeURIComponent(raw); } catch (e) { return ''; }
  return k.length >= 3 && k.length <= 120 && !/[\/\\\u0000-\u001f\u007f]/.test(k) ? k : '';
}
export function introClean(o) {
  if (!o || typeof o !== 'object') return null;
  const s = Number(o.s != null ? o.s : o.start), e = Number(o.e != null ? o.e : o.end), kind = o.kind || 'intro';
  let src = typeof o.conf === 'string' ? o.conf : String(o.src || '');
  src = INTRO_SRC[src] || src;
  if (typeof o.conf !== 'string' && o.sure !== true) return null;            // the web form must say sure
  if (!INTRO.CERTAIN.includes(src) || !INTRO.KINDS.includes(kind)) return null;
  if (!isFinite(s) || !isFinite(e) || s < 0 || e > 36000 || e - s < 5) return null;
  if (kind !== 'credits' && e - s > 300) return null;
  return {s: Math.round(s * 10) / 10, e: Math.round(e * 10) / 10, kind, src};
}
async function introRoute(request, env, url, origin, okOrigins) {
  const h = cors(origin, okOrigins); h.set('cache-control', 'no-store');
  h.set('Access-Control-Allow-Methods', 'GET, PUT, OPTIONS');
  if (!env.DROP) return fail(503, 'no_drop', origin, okOrigins);
  const key = introKey(url.pathname.slice('/intro/'.length));
  if (!key) return fail(400, 'key', origin, okOrigins);
  const k = 'i:' + key;
  h.set('content-type', 'application/json');
  if (request.method === 'GET') {
    const s = await env.DROP.get(k);
    let r = null; try { r = s ? JSON.parse(s) : null; } catch (e) { r = null; }
    if (!r) return new Response('{"miss":true}', {status: 404, headers: h});
    return new Response(JSON.stringify({s: r.s, e: r.e, kind: r.kind, conf: r.src, start: r.s, end: r.e, sure: true, src: r.src}), {headers: h});
  }
  if (request.method === 'PUT') {
    const ip = netKey(request.headers.get('cf-connecting-ip') || 'x');   // 11.8.0: per network (IPv6 /64), as the other limits
    const d = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('tn-intro:' + ip)));
    const rk = 'ir:' + Array.from(d.slice(0, 8)).map((b) => b.toString(16).padStart(2, '0')).join('');
    const used = Number(await env.DROP.get(rk) || 0);
    if (used >= INTRO.PUTS_PER_H) return fail(429, 'rate', origin, okOrigins);
    const buf = await readCapped(request, INTRO.MAX_BODY);   // 11.11.0: read only up to the limit
    if (!buf || !buf.byteLength) return fail(413, 'size', origin, okOrigins);
    let o = null;
    try { o = introClean(JSON.parse(new TextDecoder().decode(buf))); } catch (e) { o = null; }
    if (!o) return fail(400, 'segment', origin, okOrigins);
    await env.DROP.put(rk, String(used + 1), {expirationTtl: 3600});
    await env.DROP.put(k, JSON.stringify(o), {expirationTtl: INTRO.TTL});
    return new Response(null, {status: 204, headers: h});
  }
  return fail(405, 'method', origin, okOrigins);
}
// ------------------------------------------------------------------------------------- 11.14.x the private APK download
// The Android app (BN Stream) is no longer a public file on the site: it sits in a DRAFT GitHub release (tag
// apk-private, one asset TeleNova-<versionCode>.apk per version - see dlPick), which only a token with write access to
// the repository can read. This Worker hands it out after a PIN that the owner chose:
//   GET  /dl              a page for the Downloader app on a TV (remote D-pad + OK, number keys): a digit pad
//   POST /dl  pin=<PIN>   right -> 303 to /dl/apk?t=<10-minute token>; wrong -> the page again (5 wrong a 10 minutes
//                         per network, then "try again later")
//   GET  /dl/apk?t=<token>  or with the header X-TN-Pin: <PIN> (the app's own updater, + ?v=<versionCode>): the APK
//   GET  /dl/version      the public apk/version.json, so the app could need one host only
// Secrets (the owner types them: npx wrangler secret put DL_PIN / GH_DL_TOKEN): DL_PIN (4-12 digits) and GH_DL_TOKEN (a
// fine-grained token for bennymat93/TeleNova, Contents: read and write - GitHub shows a draft only to writers).
// Without them every /dl route answers 503 "not set up yet". The PIN and the token are never logged or echoed.
export const DL = {REPO: 'bennymat93/TeleNova', TAG: 'apk-private', ASSET: 'TeleNova.apk', NAME: 'BN-Stream.apk',
  TOKEN_TTL: 600, FAIL_MAX: 5, FAIL_TTL: 600, ID_MS: 60000, PAGES: 5,
  VERSION: 'https://bennymat93.github.io/TeleNova/apk/version.json'};
let dlAsset = null, dlSiteCode = null;                 // the draft's files and the site's versionCode, one minute at most
export function dlForget() { dlAsset = null; dlSiteCode = null; }
const dlEnc = new TextEncoder();
const b64u = (buf) => btoa(String.fromCharCode.apply(null, Array.from(new Uint8Array(buf)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const sha256 = async (s) => new Uint8Array(await crypto.subtle.digest('SHA-256', dlEnc.encode(s)));
// constant time: both sides are hashed to 32 bytes first, so neither the length nor the first differing digit shows
export async function dlSame(a, b) {
  const x = await sha256('tn-dl-cmp\u0000' + String(a)), y = await sha256('tn-dl-cmp\u0000' + String(b));
  let d = 0;
  for (let i = 0; i < 32; i++) d |= x[i] ^ y[i];
  return d === 0;
}
function dlConfig(env) {
  const pin = String((env && env.DL_PIN) || '').trim(), tok = String((env && env.GH_DL_TOKEN) || '').trim();
  return /^\d{4,12}$/.test(pin) && tok.length >= 20 && env.DROP ? {pin, tok} : null;
}
// the token key comes from the PIN and the GitHub token together: a token seen on a screen or in a history cannot be
// tried against every PIN offline (the GitHub token is long and secret), and a new PIN ends every token at once
async function dlKey(cfg) {
  return crypto.subtle.importKey('raw', await sha256('tn-dl-token-v1\u0000' + cfg.pin + '\u0000' + cfg.tok),
    {name: 'HMAC', hash: 'SHA-256'}, false, ['sign']);
}
export async function dlToken(cfg, now) {
  const exp = Math.floor((now || Date.now()) / 1000) + DL.TOKEN_TTL;
  return exp + '.' + b64u(await crypto.subtle.sign('HMAC', await dlKey(cfg), dlEnc.encode('dl:' + exp)));
}
export async function dlTokenOk(cfg, t, now) {
  const m = /^(\d{9,12})\.([A-Za-z0-9_-]{43})$/.exec(String(t || ''));
  if (!m) return false;
  const exp = Number(m[1]), s = Math.floor((now || Date.now()) / 1000);
  if (exp <= s || exp > s + DL.TOKEN_TTL + 60) return false;
  return dlSame(b64u(await crypto.subtle.sign('HMAC', await dlKey(cfg), dlEnc.encode('dl:' + exp))), m[2]);
}
// wrong PINs per network (an IPv6 /64 is one network), the address kept only as a hash; KV trouble counts as locked
async function dlCheck(request, env, cfg, pin) {
  const k = 'dlfail:' + b64u(await sha256('tn-dl-ip\u0000' + netKey(request.headers.get('cf-connecting-ip') || 'x'))).slice(0, 22);
  let n;
  try { n = Number(await env.DROP.get(k)) || 0; } catch (e) { return {busy: true}; }
  if (n >= DL.FAIL_MAX) return {busy: true};
  if (await dlSame(pin, cfg.pin)) {
    if (n) { try { await env.DROP.delete(k); } catch (e) { /* ends by itself */ } }
    return {ok: true};
  }
  // a wrong try that cannot be counted (KV down, or its daily write quota used up) locks too: never unlimited guesses
  try { await env.DROP.put(k, String(n + 1), {expirationTtl: DL.FAIL_TTL}); } catch (e) { return {busy: true}; }
  return n + 1 >= DL.FAIL_MAX ? {busy: true} : {wrong: true, left: DL.FAIL_MAX - n - 1};
}
const dlGh = (cfg, accept) => ({authorization: 'Bearer ' + cfg.tok, accept, 'user-agent': 'telenova-helper', 'x-github-api-version': '2022-11-28'});
// Which file: the draft keeps one APK per version, TeleNova-<versionCode>.apk (CI keeps the last few). The one served is
// the version the app asked for (?v=, from the version.json it read), else the version that the SITE's apk/version.json
// names - an android-* build is uploaded before its branch reaches gh-pages and must not go out before it, and the app
// checks the SHA-256 of what the site names - else TeleNova.apk (a file the owner put there by hand).
export function dlPick(assets, want, site) {
  for (const code of [want, site]) if (/^\d{1,9}$/.test(String(code || '')) && assets['TeleNova-' + code + '.apk']) return assets['TeleNova-' + code + '.apk'];
  return assets[DL.ASSET] || null;
}
async function dlSite() {
  if (dlSiteCode && Date.now() - dlSiteCode.at < DL.ID_MS) return dlSiteCode.code;
  let code = '';
  try {
    const r = await fetch(DL.VERSION, {headers: {'cache-control': 'no-cache', 'user-agent': 'telenova-helper'}});
    if (r.ok) code = String(JSON.parse(new TextDecoder().decode(await readCapped(r, 64 * 1024))).versionCode || '');
  } catch (e) { code = ''; }
  if (code) dlSiteCode = {code, at: Date.now()};
  return code;
}
async function dlFind(cfg, fresh, want) {
  if (fresh || !dlAsset || Date.now() - dlAsset.at >= DL.ID_MS) {
    dlAsset = null;
    // the draft keeps its first date, so newer public releases (ios-*, mac-*) push it down the list: a few pages
    let rel = null;
    for (let page = 1; page <= DL.PAGES && !rel; page++) {
      const r = await fetch('https://api.github.com/repos/' + DL.REPO + '/releases?per_page=100&page=' + page, {headers: dlGh(cfg, 'application/vnd.github+json')});
      if (!r.ok) return {error: 'github ' + r.status};
      const list = await r.json();
      if (!Array.isArray(list)) return {error: 'github list'};
      rel = list.find((x) => x && x.draft === true && x.tag_name === DL.TAG) || null;
      if (list.length < 100) break;
    }
    if (!rel) return {error: 'none'};
    const assets = {};
    for (const x of rel.assets || []) if (x && typeof x.name === 'string' && (!x.state || x.state === 'uploaded')) assets[x.name] = {id: x.id, size: Number(x.size) || 0};
    dlAsset = {assets, at: Date.now()};
  }
  const a = dlPick(dlAsset.assets, want, await dlSite());
  return a || {error: 'none'};
}
// GitHub answers the asset with a redirect to its storage; the storage address is signed, so it gets no Authorization
const DL_STORE = /^(?:[a-z0-9-]+\.)*githubusercontent\.com$|^github-production-release-asset-[a-z0-9]+\.s3\.amazonaws\.com$/;
async function dlApk(request, cfg, app) {
  const want = new URL(request.url).searchParams.get('v') || '';
  let info = await dlFind(cfg, false, want);
  if (info.error) return dlFail(app, 503, info.error === 'none' ? 'noapk' : 'down');
  const h = new Headers({'content-type': 'application/vnd.android.package-archive',
    'content-disposition': 'attachment; filename="' + DL.NAME + '"', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer'});
  if (request.method === 'HEAD') {
    if (info.size) h.set('content-length', String(info.size));
    h.set('accept-ranges', 'bytes');
    return new Response(null, {status: 200, headers: h});
  }
  const get = (id) => fetch('https://api.github.com/repos/' + DL.REPO + '/releases/assets/' + id, {headers: dlGh(cfg, 'application/octet-stream'), redirect: 'manual'});
  let r = await get(info.id);
  if (r.status === 404 || r.status === 410) {                // a new upload (--clobber) gave the asset a new id
    info = await dlFind(cfg, true, want);
    if (info.error) return dlFail(app, 503, info.error === 'none' ? 'noapk' : 'down');
    r = await get(info.id);
  }
  const range = String(request.headers.get('range') || '');
  if (r.status >= 300 && r.status < 400) {
    let loc = null;
    try { loc = new URL(r.headers.get('location') || ''); } catch (e) { loc = null; }
    if (!loc || loc.protocol !== 'https:' || !DL_STORE.test(loc.hostname)) return dlFail(app, 502, 'down');
    const fh = new Headers({'user-agent': 'telenova-helper'});
    if (/^bytes=\d*-\d*$/.test(range)) fh.set('range', range);   // a resumed download (a TV on weak Wi-Fi)
    r = await fetch(loc.toString(), {headers: fh});
  }
  if (r.status !== 200 && r.status !== 206) { if (r.status === 401 || r.status === 403) dlAsset = null; return dlFail(app, 502, 'down'); }
  const len = r.headers.get('content-length') || (r.status === 200 && info.size ? String(info.size) : '');
  if (len) h.set('content-length', len);
  if (r.status === 206 && r.headers.get('content-range')) h.set('content-range', r.headers.get('content-range'));
  h.set('accept-ranges', 'bytes');
  return new Response(r.body, {status: r.status, headers: h});
}
async function dlVersion(request) {
  let r;
  try { r = await fetch(DL.VERSION, {headers: {'cache-control': 'no-cache', 'user-agent': 'telenova-helper'}}); } catch (e) { r = null; }
  const h = new Headers({'content-type': 'application/json', 'cache-control': 'no-store', 'access-control-allow-origin': '*'});
  if (!r || !r.ok) return new Response('{"error":"version"}', {status: 502, headers: h});
  const buf = await readCapped(r, 64 * 1024);
  let txt = '';
  try { txt = new TextDecoder().decode(buf); JSON.parse(txt); } catch (e) { return new Response('{"error":"version"}', {status: 502, headers: h}); }
  return new Response(request.method === 'HEAD' ? null : txt, {headers: h});
}
// an answer for the app (JSON, never a page) or for the TV browser (the page)
function dlFail(app, status, kind) {
  if (!app) return dlPage(status, kind);
  const h = new Headers({'content-type': 'application/json', 'cache-control': 'no-store'});
  if (status === 429) h.set('retry-after', String(DL.FAIL_TTL));
  return new Response(JSON.stringify({error: kind}), {status, headers: h});
}
const DL_MSG = {
  wrong: ['הקוד שגוי. נשארו {n} ניסיונות.', 'Wrong PIN. {n} tries left.'],
  empty: ['הקלידו את הקוד ולחצו "הורדה".', 'Type the PIN, then press Download.'],
  expired: ['הקישור פג. הקלידו את הקוד שוב.', 'The link has expired. Type the PIN again.'],
  busy: ['יותר מדי ניסיונות שגויים. נסו שוב בעוד 10 דקות.', 'Too many wrong tries. Try again in 10 minutes.'],
  notset: ['ההורדה עוד לא הוגדרה.', 'The download is not set up yet.'],
  noapk: ['אין עדיין קובץ להורדה. נסו שוב מאוחר יותר.', 'No app file is published yet. Try again later.'],
  down: ['ההורדה לא זמינה כרגע. נסו שוב בעוד כמה דקות.', 'The download is not available right now. Try again in a few minutes.'],
  error: ['משהו השתבש. נסו שוב.', 'Something went wrong. Try again.'],
  gone: ['אין כאן דף כזה.', 'No such page.'],
};
// One page, no outside file: plain ES5 and CSS 2 for the old WebView inside Downloader; a TV remote (arrows + OK)
// moves a focus ring over a 3 x 4 digit pad; number keys type directly; 540 / 720 CSS pixels high (1080p / 720p TVs).
export function dlPage(status, kind, n) {
  const msg = DL_MSG[kind];
  const form = !kind || ['wrong', 'empty', 'expired'].includes(kind);
  const say = msg ? '<p class="msg">' + msg[0].replace('{n}', String(n | 0)) + '<br><span class="en">' + msg[1].replace('{n}', String(n | 0)) + '</span></p>' : '';
  const key = (k, label, r, c, cls) => '<td><button type="button" data-k="' + k + '" data-r="' + r + '" data-c="' + c + '"' + (cls ? ' class="' + cls + '"' : '') + '>' + label + '</button></td>';
  const pad = !form ? '' : '<div id="dots" class="dots">&nbsp;</div>'
    + '<table dir="ltr" id="pad"><tr>' + key('1', '1', 0, 0) + key('2', '2', 0, 1) + key('3', '3', 0, 2) + '</tr>'
    + '<tr>' + key('4', '4', 1, 0) + key('5', '5', 1, 1) + key('6', '6', 1, 2) + '</tr>'
    + '<tr>' + key('7', '7', 2, 0) + key('8', '8', 2, 1) + key('9', '9', 2, 2) + '</tr>'
    + '<tr>' + key('del', 'מחק<br><small>Delete</small>', 3, 0, 'del') + key('0', '0', 3, 1) + key('go', 'הורדה<br><small>Download</small>', 3, 2, 'go') + '</tr></table>'
    + '<form id="f" method="post" action="/dl" autocomplete="off"><input type="hidden" name="pin" id="pin" value=""></form>'
    + '<noscript><form method="post" action="/dl" autocomplete="off"><input class="nj" type="password" name="pin" inputmode="numeric" maxlength="12">'
    + ' <input class="nj" type="submit" value="הורדה / Download"></form></noscript>'
    + '<p class="hint">חצים ו-OK בשלט, או מקשי המספרים. <span class="en">Arrows + OK on the remote, or the number keys.</span></p>';
  const js = !form ? '' : '<script>(function(){'
    + 'var pin="",MAX=12,cur=null,g=[[],[],[],[]],bs=document.getElementsByTagName("button"),i,b;'
    + 'var dots=document.getElementById("dots");'
    + 'function show(){var s="";for(var j=0;j<pin.length;j++)s+="\\u25CF ";dots.innerHTML=s||"&nbsp;";}'
    + 'function at(b){if(cur)cur.className=cur.className.replace(/ ?\\bf\\b/,"");cur=b;b.className=(b.className?b.className+" ":"")+"f";try{b.focus();}catch(e){}}'
    + 'function go(){if(pin.length<4){dots.innerHTML="\\u2190 4-12";return;}document.getElementById("pin").value=pin;document.getElementById("f").submit();}'
    + 'function press(k){if(k==="go"){go();return;}if(k==="del")pin=pin.substring(0,pin.length-1);else if(pin.length<MAX)pin+=k;show();}'
    + 'for(i=0;i<bs.length;i++){b=bs[i];g[+b.getAttribute("data-r")][+b.getAttribute("data-c")]=b;'
    + 'b.onclick=function(){at(this);press(this.getAttribute("data-k"));return false;};}'
    + 'function move(dr,dc){var r=+cur.getAttribute("data-r")+dr,c=+cur.getAttribute("data-c")+dc;'
    + 'if(r<0)r=0;if(r>3)r=3;if(c<0)c=0;if(c>2)c=2;at(g[r][c]);}'
    + 'document.onkeydown=function(e){e=e||window.event;var k=e.keyCode||e.which,d=-1;'
    + 'if(k>=48&&k<=57)d=k-48;else if(k>=96&&k<=105)d=k-96;'
    + 'if(d>=0){press(String(d));at(g[3][2]);}'
    + 'else if(k===37)move(0,-1);else if(k===39)move(0,1);else if(k===38)move(-1,0);else if(k===40)move(1,0);'
    + 'else if(k===13||k===23){press(cur.getAttribute("data-k"));}'
    + 'else if(k===8||k===46){press("del");}'
    + 'else return true;'
    + 'if(e.preventDefault)e.preventDefault();e.returnValue=false;return false;};'
    + 'at(g[0][0]);show();})();</script>';
  const html = '<!DOCTYPE html><html lang="he" dir="rtl"><head><meta charset="utf-8">'
    + '<meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">'
    + '<title>BN Stream - הורדה</title><style>'
    + 'body{margin:0;padding:8px 0;background:#101418;color:#fff;font-family:Arial,Helvetica,sans-serif;text-align:center}'
    + 'h1{font-size:30px;margin:6px 0 0}.en{color:#b8c2cc;font-size:18px}p.sub{margin:2px 0 8px}'
    + '.dots{font-size:30px;height:44px;line-height:44px;width:340px;margin:0 auto 4px;border:2px solid #5b6b7b;background:#000;color:#ffd400}'
    + 'table{margin:0 auto;border-collapse:separate;border-spacing:8px}td{padding:0}'
    + 'button{width:110px;height:58px;font-size:30px;font-weight:bold;color:#fff;background:#26313c;border:3px solid #3c4b5a;margin:0;padding:0;font-family:Arial,Helvetica,sans-serif}'
    + 'button small{font-size:13px;font-weight:normal}button.del,button.go{font-size:20px;line-height:20px}button.go{background:#13703a}'
    + 'button.f,button:focus{background:#ffd400;color:#000;border-color:#fff;outline:none}'
    + '.msg{font-size:22px;color:#ff8a80;margin:6px 0}.msg .en{color:#ffb4ab}.hint{font-size:15px;color:#8a98a6;margin:6px 0}'
    + '.nj{font-size:28px;margin:8px}'
    + '@media (min-height:700px){h1{font-size:42px}.en{font-size:24px}.dots{font-size:42px;height:60px;line-height:60px;width:480px}'
    + 'button{width:150px;height:80px;font-size:42px}button small{font-size:18px}button.del,button.go{font-size:28px;line-height:28px}.msg{font-size:30px}.hint{font-size:20px}}'
    + '</style></head><body><h1>BN Stream</h1>'
    + '<p class="sub">' + (form ? 'הקלידו את הקוד כדי להוריד את האפליקציה' : 'הורדת האפליקציה') + '<br><span class="en">'
    + (form ? 'Type the PIN to download the app' : 'App download') + '</span></p>'
    + say + pad + js + '</body></html>';
  return new Response(html, {status, headers: {'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store',
    'x-frame-options': 'DENY', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer',
    'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'"}});
}
async function dlRoute(request, env, path) {
  const m = request.method, app = request.headers.get('x-tn-pin') != null;
  try {
    if (path === '/dl/version') return m === 'GET' || m === 'HEAD' ? await dlVersion(request) : dlFail(true, 405, 'method');
    const cfg = dlConfig(env);
    if (path === '/dl' || path === '/dl/') {
      if (m === 'GET' || m === 'HEAD') return cfg ? dlPage(200, '') : dlPage(503, 'notset');
      if (m !== 'POST') return dlPage(405, 'error');
      if (!cfg) return dlPage(503, 'notset');
      const buf = await readCapped(request, 2048);
      let pin = '';
      try { pin = String(new URLSearchParams(new TextDecoder().decode(buf || new ArrayBuffer(0))).get('pin') || '').replace(/\s+/g, ''); } catch (e) { pin = ''; }
      if (!pin) return dlPage(400, 'empty');
      const r = await dlCheck(request, env, cfg, pin.slice(0, 64));
      if (r.busy) return dlPage(429, 'busy');
      if (r.wrong) return dlPage(401, 'wrong', r.left);
      return new Response(null, {status: 303, headers: {location: new URL(request.url).origin + '/dl/apk?t=' + (await dlToken(cfg)),
        'cache-control': 'no-store', 'referrer-policy': 'no-referrer'}});
    }
    if (path === '/dl/apk') {
      if (m !== 'GET' && m !== 'HEAD') return dlFail(app, 405, 'error');
      if (!cfg) return dlFail(app, 503, 'notset');
      if (app) {
        const r = await dlCheck(request, env, cfg, String(request.headers.get('x-tn-pin') || '').trim().slice(0, 64));
        if (r.busy) return dlFail(true, 429, 'busy');
        if (r.wrong) return dlFail(true, 401, 'pin');
      } else if (!(await dlTokenOk(cfg, new URL(request.url).searchParams.get('t')))) return dlPage(403, 'expired');
      return await dlApk(request, cfg, app);
    }
    return dlFail(app, 404, 'gone');
  } catch (e) {
    return dlFail(app, 500, 'error');
  }
}
