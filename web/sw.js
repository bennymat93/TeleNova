// BN Stream Web: the app shell opens without a connection; catalogue, streams and pictures always come from the network.
// The cache name follows WEB_VERSION (version.js), so a new version replaces the old cache by itself.
// The Telegram client (vendor/gramjs-*.js, 0.7 MB) is not part of the shell: only a viewer who connects fetches it,
// and Telegram cannot work offline anyway (it is cached like any other file once it was fetched).
// WP-3 (Telegram playback): the Range proxy for /tgstream/ below; nobody else edits this file.
importScripts('version.js');
const CACHE = 'bn-web-' + self.WEB_VERSION;
const SHELL = ['./', 'index.html', 'style.css', 'player.css', 'progress.js', 'version.js', 'safe.js', 'i18n.js', 'shell_core.js', 'app.js', 'osk.js', 'syncdoc.js', 'store.js', 'twins.js', 'websync.js', 'aictx.js', 'aiusage.js', 'ai.js', 'sealed.js', 'tg.js',
               'channels_il.json', 'icon.png', 'icon-180.png', 'icon-192.png', 'manifest.webmanifest'];
// every module file of the plan (web_plan.md section 3). Precached when it exists; a file a package has not written
// yet is skipped without failing the install.
const MODULES = ['tglogin.js', 'matcher.js', 'epmatch.js', 'tgsearch.js', 'telegram.js', 'tgplay.js', 'catalog.js', 'sources.js',
                 'player.js', 'compat.js', 'rd.js', 'srt.js', 'subs.js', 'iptv.js', 'epg.js', 'radio.js', 'yt.js', 'topics.js', 'hub.js',
                 'services.js', 'library.js', 'backup.js', 'result.js', 'aio.js', 'srcedit.js', 'aisubs.js', 'gdrive.js', 'help.js', 'status.js', 'helper.js', 'watch.js', 'icon-512.png',
                 'vendor/fflate-0.8.2.umd.js', 'data/ai_models.json', 'metaindex.js', 'stats.js', // 9.4.0
                 // 6.7.5: start timing, the native-player shim and the YouTube / Dailymotion embed host (here, not in
                 // SHELL: addAll(SHELL) fails the whole install on one missing file)
                 'perf.js', 'nativeplay.js', 'embedplay.js',
                 // 7.0: the AI subtitle engine and what it loads (app.js loadAi), the pre-roll / track resolver, the prompts
                 'aikeys.js', 'aicache.js', 'tmlib.js', 'audiofetch.js', 'subengine.js', 'airesolve.js', 'data/ai_prompts.json',
                 // 7.1: the start controller (start within 5 s), Transfer & Sync, the Users owner lock UI
                 'startctl.js', 'skipintro.js', 'introfp.js',
                 // 9.0.x (4טז): the certain-only skip layers (shared store, intro DB, neighbour fingerprint)
                 'introstore.js', 'introdb.js', 'introwire.js',
                 // V9.0 (4יד): sleep watch (player.js loads sleep.js when the feature is on; sleepcore.js = the shared pure detector)
                 'sleep.js', 'sleepcore.js',
                 // V8: themes, help, icon B, 3D icons
                 'theme.js', 'themes/nova.css', 'themes/aurora.css', 'themes/neon.css', 'themes/velvet.css', 'themes/frost.css', 'themes/tiles.css', 'themes/ocean.css',
                 'favicon.ico', 'favicon.svg', 'icons/apple-touch-icon.png', 'icons/icon-32.png', 'icons/icons3d.js', 'icons3d.svg',
                 'data/help/he.json', 'data/help/en.json', 'data/help/ru.json', 'transfer.js', 'users_ui.js',
                 'netsched.js', 'clock.js',
                 // 7.0.2: Real-Debrid link verdicts (sources.js loads it through TN.load('rdv'))
                 'rdv.js',
                 // 7.2 (4יב): torrent rows (pure core) and the engine adapters of this device
                 'torrent.js', 'p2p.js',
                 // 7.0.3 A: AI search (engine, the type picker UI, the picture / clip / sound normaliser); M: My sources
                 'aisearch.js', 'searchui.js', 'imgnorm.js', 'mysources.js',
                 // 9.4.9: Device check and the local fault log (both on demand; cached so they open offline too)
                 'devcheck.js', 'faultlog.js'];
// 6.7.5: vendor/ (the playback engine and its lazy chunks, GramJS, fflate) is served cache-first from a cache of its
// own that 'activate' keeps: every file name there carries its version, so the bytes behind a name never change.
// A vendored file replaced under the same name needs this number raised.
const VENDOR_CACHE = 'bn-vendor-1';
const VENDOR_PATH = (() => { try { return new URL('vendor/', (self.registration && self.registration.scope) || location.href).pathname; } catch (err) { return '/vendor/'; } })();
function isVendor(u, req) {
  return u.origin === location.origin && req.method === 'GET' && !u.search && !req.headers.has('range') && u.pathname.indexOf(VENDOR_PATH) === 0;
}
// the vendor cache, else any cache (the shell's precached copy, which is then kept), else the network (stored on a 200)
function vendorFirst(req) {
  return caches.open(VENDOR_CACHE).then((vc) => vc.match(req).then((hit) => {
    if (hit) return hit;
    const keep = (r) => { if (r && r.status === 200 && r.type === 'basic') { const copy = r.clone(); vc.put(req, copy).catch(() => {}); } return r; };
    return caches.match(req).then((old) => (old ? keep(old) : fetch(req).then(keep)));
  })).catch(() => fetch(req)).catch(() => Response.error());
}
self.isVendor = isVendor; self.vendorFirst = vendorFirst;   // for the tests
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL.map((u) => new Request(u, {cache: 'reload'}))).then(() => Promise.all(MODULES.map((m) => c.add(new Request(m, {cache: 'reload'})).catch(() => {})))))
  );
  // 5.0: no skipWaiting() here. A new version waits until the page asks for it (the "new version - reload" notice of
  // app.js posts SKIP_WAITING), so an open tab never runs old page code against new module files. A first install
  // has nothing to wait for and takes over at once (clients.claim below).
});
self.addEventListener('message', (e) => {
  if (e.data && e.data.type === 'SKIP_WAITING') self.skipWaiting();
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE && k !== VENDOR_CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
// ---------------------------------------------------------------- Telegram playback (WP-3)
// <video src=".../tgstream/<key>"> : the SW answers each Range request with a 206 built from bytes the page sends over
// a MessageChannel (the page owns the GramJS client; tgplay.js). <key> is a random id the page made - no Telegram
// data is in the address. No page knows the key (the page reloaded or closed): 503 at once, never a hang.
const TG_CAP = 2 * 1024 * 1024;                  // bytes per answer when the browser asks for an open range (bytes=a-)
const TG_WAIT = 25000;                           // one answer from the page (Telegram may need a few seconds)
const TG_READ_WAIT = 75000;                      // 6.1.5: one read answer: a 60 s FLOOD_WAIT inside it must not end in 503
const TG_TOTAL = 90000;                          // 6.1.5: all asks of one Range request, flood waits included
// 6.7.5: true when the Range header has no end ('bytes=a-' or no header): the browser takes any length, so the page
// may answer a cold stream with its first part alone (tgplay.js read(), 'open' in the read message)
function tgOpen(header) { return !header || /^bytes=\d*-$/.test(String(header).trim()); }
self.tgOpen = tgOpen;                            // for the tests
// 'bytes=a-b' | 'bytes=a-' | 'bytes=-n' | none -> {start, end} (inclusive, end capped) or null (416)
function tgRange(header, size, cap) {
  cap = cap || TG_CAP;
  if (!(size > 0)) return null;
  let start = 0, end = -1;
  const m = /^bytes=(\d*)-(\d*)$/.exec(String(header || '').trim());
  if (header && !m) return null;
  if (m && m[1] === '' && m[2] !== '') { start = Math.max(0, size - Number(m[2])); end = size - 1; }
  else if (m) { start = m[1] === '' ? 0 : Number(m[1]); end = m[2] === '' ? -1 : Number(m[2]); }
  if (start >= size || (end >= 0 && end < start)) return null;
  if (end < 0 || end >= size) end = Math.min(size - 1, start + cap - 1);
  if (end - start + 1 > cap) end = start + cap - 1;
  return {start, end};
}
function tgAsk(client, msg, wait, signal) {
  return new Promise((resolve) => {
    const ch = new MessageChannel();
    const done = (v) => { clearTimeout(t); if (signal) signal.removeEventListener('abort', gone); resolve(v); };
    const gone = () => done(null);               // 6.1.5: the browser dropped the request
    const t = setTimeout(() => done(null), wait || TG_WAIT);
    if (signal) { if (signal.aborted) { done(null); return; } signal.addEventListener('abort', gone); }
    ch.port1.onmessage = (ev) => done(ev.data || null);
    try { client.postMessage(msg, [ch.port2]); } catch (err) { done(null); }
  });
}
// every window is asked; the one that knows the key answers with bytes, the others with {known:false}
async function tgFirst(clients, msg, wait, signal) {
  if (!clients.length) return null;
  return new Promise((resolve) => {
    let left = clients.length, done = false;
    clients.forEach((c) => tgAsk(c, msg, wait, signal).then((r) => {
      if (done) return;
      if (r && r.known) { done = true; resolve(r); } else if (--left === 0) resolve(null);
    }));
  });
}
async function tgServe(req, key, signal, clientId) {
  const fail = (status) => new Response(null, {status, headers: {'Cache-Control': 'no-store'}});
  signal = signal || req.signal;
  if (signal && signal.aborted) return fail(499);   // 6.1.5: nobody waits for this answer any more
  // 6.2.1: the window that made the request (the <video>'s page) is asked first and alone, so a frozen background
  // tab cannot hold the answer back; every window is asked only when that one does not know the key.
  let own = null;
  try { own = clientId ? await self.clients.get(clientId) : null; } catch (err) { own = null; }
  let all = own ? [own] : [];
  let info = own ? await tgFirst(all, {tgplay: 'info', key}, 3000, signal) : null;
  if (!info && !(signal && signal.aborted)) {
    all = await self.clients.matchAll({type: 'window', includeUncontrolled: true});
    info = await tgFirst(all, {tgplay: 'info', key}, TG_WAIT, signal);
  }
  if (signal && signal.aborted) return fail(499);
  if (!info || !info.ok) return fail(info && info.status ? info.status : 503);
  // 6.5.1: HEAD (the compat engine asks for the size first): the length from 'info', no body, no read
  if (req.method === 'HEAD') return new Response(null, {status: 200, headers: {
    'Content-Type': info.mime || 'video/mp4', 'Content-Length': String(info.size), 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store'}});
  const size = info.size, header = req.headers.get('range');
  const r = tgRange(header || 'bytes=0-', size);
  if (!r) return new Response(null, {status: 416, headers: {'Content-Range': 'bytes */' + size}});
  // 6.1.5: rid names this request so an abort can tell the page which parts nobody needs now
  const readMsg = {tgplay: 'read', key, rid: '', start: r.start, end: r.end};
  if (tgOpen(header)) readMsg.open = true;         // 6.7.5 (an old page ignores it; without it the page answers as before)
  const rid = readMsg.rid = Math.random().toString(36).slice(2) + Date.now().toString(36), until = Date.now() + TG_TOTAL;
  const cancel = () => all.forEach((c) => { try { c.postMessage({tgplay: 'cancel', key, rid}); } catch (err) { /* gone */ } });
  if (signal) signal.addEventListener('abort', cancel, {once: true});
  let got;
  try {
    for (;;) {
      got = await tgFirst(all, readMsg, Math.max(1000, Math.min(TG_READ_WAIT, until - Date.now())), signal);
      if (signal && signal.aborted) return fail(499);
      // 6.1.5: the page waits out a Telegram flood: ask again after it (within TG_TOTAL) instead of 503
      if (!got || got.ok || !(got.wait > 0) || Date.now() + got.wait >= until) break;
      await new Promise((res) => setTimeout(res, got.wait + 250));
      if (signal && signal.aborted) return fail(499);
    }
  } finally { if (signal) signal.removeEventListener('abort', cancel); }
  if (!got || !got.ok || !got.bytes) return fail(got && got.status ? got.status : 503);
  const body = got.bytes, len = body.byteLength;     // the page may send fewer bytes than asked (end of a part)
  if (!len) return fail(503);
  return new Response(body, {status: 206, headers: {
    'Content-Type': info.mime || 'video/mp4', 'Content-Length': String(len), 'Accept-Ranges': 'bytes',
    'Content-Range': 'bytes ' + r.start + '-' + (r.start + len - 1) + '/' + size, 'Cache-Control': 'no-store'}});
}
self.tgRange = tgRange;                          // for the tests

// 6.5.1: network first, but not for ever. raceCache(net, cached, ms): the network answer when it comes within `ms`;
// after that the cached copy when there is one (else the wait for the network goes on, as before); a network failure
// gives the cached copy, or rejects so the caller's fallback runs. `cached` is a function (asked only when needed)
// or a promise of Response | undefined. A late network failure after the cached answer won raises nothing.
const NET_WAIT = 4000;
function raceCache(net, cached, ms) {
  const copy = () => Promise.resolve(typeof cached === 'function' ? cached() : cached);
  return new Promise((resolve, reject) => {
    let settled = false, timer = null;
    const end = (fn, v) => { if (settled) return; settled = true; clearTimeout(timer); fn(v); };
    net.then((r) => end(resolve, r), (err) => {
      clearTimeout(timer);
      if (settled) return;
      copy().then((c) => (c ? end(resolve, c) : end(reject, err)), () => end(reject, err));
    });
    timer = setTimeout(() => { copy().then((c) => { if (c) end(resolve, c); }, () => { /* keep waiting for the network */ }); }, ms);
  });
}
self.raceCache = raceCache;                      // for the tests

self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  const tgm = u.origin === location.origin && (e.request.method === 'GET' || e.request.method === 'HEAD') && /\/tgstream\/([A-Za-z0-9_-]{8,64})$/.exec(u.pathname);
  if (tgm) { e.respondWith(tgServe(e.request, tgm[1], null, e.clientId).catch(() => new Response(null, {status: 503}))); return; }
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.includes('/api/')) return;
  if (u.pathname.indexOf('/catalog/') !== -1) return;   // 9.4.3: the open catalogue (same origin now) stays out of the SW cache
  if (isVendor(u, e.request)) { e.respondWith(vendorFirst(e.request)); return; }   // 6.7.5: no network when it is cached
  // network first (a new version shows at once); the cached copy after 4 s on a stalled link, or when offline
  // 6.1.7: past the browser's HTTP cache too, so a new version never stores the old files
  const nav = e.request.mode === 'navigate';
  const net = fetch(e.request, {cache: 'no-cache'}).then((r) => {
    // 6.2.1: only whole 200 answers without a query (version.js?u=... would grow the cache without end; a 206 Range
    // answer cannot be stored and its put rejected unhandled). The offline match ignores the query anyway.
    if (r.status === 200 && r.type === 'basic' && !e.request.headers.has('range') && !u.search) {
      const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)).catch(() => {});
    }
    return r;
  });
  const cached = () => caches.match(e.request, {ignoreSearch: true}).then((r) => r || (nav ? caches.match('index.html') : undefined));
  const offline = () => cached().then((r) => r || Response.error());
  // 6.5.1: no race for a request with a query (the update check "version.js?u=..." must never get the old cached
  // version.js) or a Range request (never a whole cached 200); a navigation is raced even with a query.
  if ((u.search && !nav) || e.request.headers.has('range')) { e.respondWith(net.catch(offline)); return; }
  e.respondWith(raceCache(net, cached, NET_WAIT).catch(offline));
  e.waitUntil(net.then(() => {}, () => {}));      // a late network answer still refreshes the cache
});
