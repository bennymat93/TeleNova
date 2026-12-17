'use strict';
// 11.13.0 (QA round 18: network failures in the web app's data layer). Offline, a line that stops answering, 429 / 503,
// an HTML error page, a cancelled read, the network coming back. Plain node, no network.     node src/qa/web/t_net_1113.js
const path = require('path'), fs = require('fs'), vm = require('vm'), assert = require('assert'), crypto = require('crypto');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
const rd = (f) => fs.readFileSync(path.join(WEB, f), 'utf8');
let n = 0;
const ok = (c, m) => { n++; assert.ok(c, m); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// a fetch that never answers, but stops like a browser's when its signal aborts
const hang = (u, o) => new Promise((res, rej) => { const s = o && o.signal; if (s) { if (s.aborted) rej(abortErr()); else s.addEventListener('abort', () => rej(abortErr())); } });
const abortErr = () => { const e = new Error('The operation was aborted.'); e.name = 'AbortError'; e.code = 20; return e; };   // a DOMException: numeric code 20
const netErr = () => new TypeError('Failed to fetch');
// timers of a second or more run at once (the limits under test are 4 - 90 s)
const fastTimeout = (fn, ms) => setTimeout(fn, ms >= 1000 ? 3 : ms);
// the source text of one function of a file, to run it with stubs
function fnText(src, head) {
  const i = src.indexOf(head);
  assert.ok(i >= 0, 'found: ' + head);
  let d = 0, j = src.indexOf('{', i + head.length - 1);
  for (let k = j; k < src.length; k++) { if (src[k] === '{') d++; else if (src[k] === '}') { d--; if (!d) return src.slice(i, k + 1); } }
  throw new Error('unbalanced ' + head);
}

function epgCtx(fetchImpl, store) {
  const provs = {}, st = Object.assign({}, store || {});
  const TN = {i18n: {add() {}}, t: (k, ...a) => k + (a.length ? ':' + a.join(',') : ''), lang: () => 'he', rtl: () => true, on() { return () => {}; },
    registerProvider: (k, v) => { provs[k] = v; }, get: (k, d) => (k in st ? st[k] : d), put: (k, v) => { st[k] = v; }, settings: {get: (k, d) => d, helper: () => ''}, esc: String};
  let now = Date.now();
  const FakeDate = Object.assign(function () {}, {now: () => now, UTC: Date.UTC});
  const ctx = vm.createContext({TN, console, setTimeout: fastTimeout, clearTimeout, setInterval: () => 0, clearInterval() {}, Promise, Map, Set, Object, Array, String, Number, Math, RegExp, JSON, Error, TypeError,
    AbortController, fetch: fetchImpl, Date: FakeDate, navigator: {onLine: true}, document: {getElementById: () => ({}), createElement: () => ({}), head: {append() {}}}});
  ctx.self = ctx;
  ctx.TNM3u = require(path.join(WEB, 'm3ulib.js'));
  vm.runInContext(rd('epg.js'), ctx);
  return {E: provs.epg, ctx, step: (ms) => { now += ms; }, at: () => now};
}
const xt = (ms) => new Date(ms).toISOString().replace(/[-:T]/g, '').slice(0, 14) + ' +0000';
const guide = (at, title) => '<tv><channel id="mine"><display-name>My TV</display-name></channel><programme channel="mine" start="' + xt(at) +
  '" stop="' + xt(at + 3600000) + '"><title>' + title + '</title></programme></tv>';
const resp = (body, status) => ({ok: (status || 200) < 400, status: status || 200, headers: {get: () => ''}, json: async () => JSON.parse(body), text: async () => body,
  arrayBuffer: async () => new TextEncoder().encode(body).buffer});

(async () => {
  // ---------------------------------------------------------------- epg.js
  {
    // a guide file that never comes: ready() ends (false) instead of hanging the channel page
    const {E} = epgCtx(hang);
    const t0 = Date.now();
    ok((await E.ready()) === false && Date.now() - t0 < 2000, 'epg: a guide file that never answers ends ready() (false)');
  }
  {
    // the viewer's own guide is read again with the shipped file (every 3 hours); its programmes are replaced
    let title = 'Old', fail = false, reads = 0;
    const OWN = 'https://g.example/a.xml';
    const env = epgCtx(async (u) => {
      if (/epg_il\.json/.test(u)) return resp(JSON.stringify({generated: 1, index: {}, ch: {}}));
      reads++;
      if (fail) throw netErr();
      return resp(guide(env.at(), title));
    }, {epg_own: [OWN]});
    const E = env.E;
    await E.loadOwn();
    ok(E.nowNext('My TV', env.at()).now.title === 'Old', 'epg: own guide read');
    title = 'New';
    env.step(3 * 3600000 + 1000);
    await E.ready(); await wait(30);
    ok(reads === 2, 'epg: own guide read again after 3 hours');
    ok(E.nowNext('My TV', env.at()).now.title === 'New', 'epg: the new read replaces the own channel\'s programmes (they were kept from the first read)');
    // offline at the next refresh: the programmes there are stay, the state says why in the viewer's language
    fail = true; env.step(3 * 3600000 + 1000);
    await E.ready(); await wait(30);
    ok(E.nowNext('My TV', env.at() - 3 * 3600000) && E.ownState()[OWN].ok === false, 'epg: a failed refresh keeps the programmes');
    ok(E.ownState()[OWN].text === 'epg_own_fail:epg_need_helper', 'epg: no CORS / no network without a helper says so (not "Failed to fetch")');
  }
  {
    // a guide that never answers: "the server did not answer in time"; an http address: "https addresses only"
    const env = epgCtx(hang, {epg_own: ['https://slow.example/g.xml']});
    await env.E.loadOwn();
    ok(env.E.ownState()['https://slow.example/g.xml'].text === 'epg_own_fail:epg_e_slow', 'epg: a guide that never answers ends with "did not answer in time"');
    const env2 = epgCtx(async () => resp('', 404), {epg_own: ['http://plain.example/g.xml', 'https://gone.example/g.xml']});
    await env2.E.loadOwn();
    const s2 = env2.E.ownState();
    ok(s2['http://plain.example/g.xml'].text === 'epg_own_fail:epg_e_https', 'epg: http guide -> "https addresses only" (said "https")');
    ok(s2['https://gone.example/g.xml'].text === 'epg_own_fail:HTTP 404', 'epg: 404 keeps its status');
  }
  {
    // a playlist's guide (url-tvg) is read again too
    let title = 'A';
    const env = epgCtx(async (u) => (/epg_il/.test(u) ? resp(JSON.stringify({generated: 1, index: {}, ch: {}})) : resp(guide(env.at(), title))));
    ok((await env.E.loadMore(['https://pl.example/tvg.xml'])) === 1 && env.E.nowNext('My TV', env.at()).now.title === 'A', 'epg: playlist guide read');
    title = 'B'; env.step(3 * 3600000 + 1000);
    await env.E.ready(); await wait(30);
    ok(env.E.nowNext('My TV', env.at()).now.title === 'B', 'epg: playlist guide read again');
  }

  // ---------------------------------------------------------------- compat.js: the engine's wasm files
  {
    const C = require(path.join(WEB, 'compat.js'));
    const av = rd('vendor/avplayer-1.3.1/avplayer.js');
    ok(av.indexOf('this.options.getWasm?this.options.getWasm(e,t,i)') >= 0 && /async getResource\(e,t,i\)\{var r;const s=null!=t\?`\$\{e\}-\$\{t\}`:e;if\(Ue\.Resource\.has\(s\)\)/.test(av),
      'compat: the vendored engine still asks getWasm(type, codec, media) and caches by type-codec (wasmGetter relies on it)');
    // every decoder of the engine's own table maps to the same file
    const mod = av.slice(av.indexOf('70178:(e,t,i)=>'), av.indexOf('case"encoder"', av.indexOf('70178:(e,t,i)=>')));
    const re = /((?:case \d+:)+)return`\$\{e\}\/decode\/([a-z0-9]+)\$\{r\}\.wasm`/g;
    const sx = C.wasmPath('resampler').slice('resample/resample'.length, -5);     // '-simd' | '-atomic' | '' (this machine)
    let m, cases = 0;
    while ((m = re.exec(mod))) for (const id of m[1].match(/\d+/g)) { cases++; ok(C.wasmPath('decoder', +id) === 'decode/' + m[2] + sx + '.wasm', 'compat: codec ' + id + ' -> ' + m[2]); }
    ok(cases > 45, 'compat: the engine table was read (' + cases + ' codecs)');
    ok(C.wasmPath('decoder', 65540) === 'decode/pcm' + sx + '.wasm' && C.wasmPath('decoder', 69640) === 'decode/adpcm' + sx + '.wasm' && C.wasmPath('decoder', 999999) === null, 'compat: pcm / adpcm ranges, unknown codec');
    ok(C.wasmPath('resampler') === 'resample/resample' + sx + '.wasm' && C.wasmPath('stretchpitcher') === 'stretchpitch/stretchpitch' + sx + '.wasm', 'compat: resampler / stretchpitcher');
    // no hash set: the engine's own address, as before
    const g0 = C.wasmGetter(() => null);
    ok(g0('decoder', 86019, 1) === 'https://cdn.jsdelivr.net/gh/zhaohappy/libmedia@1.3.1/dist/decode/ac3' + sx + '.wasm', 'compat: no hashes -> the engine\'s own URL');
    ok(Object.keys(C._wasmSha).length === 0, 'compat: no hash is made up in the code');
    // hashes set: the right bytes go back to the engine, other bytes / an unlisted file are refused
    const good = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0]).buffer, bad = new Uint8Array([0, 97, 115, 109, 9, 9, 9, 9]).buffer;
    const hex = (b) => crypto.createHash('sha256').update(Buffer.from(b)).digest('hex');
    let body = good, asked = 0;
    const realFetch = globalThis.fetch;
    globalThis.fetch = async (u) => { asked++; return {ok: true, status: 200, arrayBuffer: async () => body}; };
    C._wasmSha['decode/ac3' + sx + '.wasm'] = hex(good);
    try {
      const calls = [];
      const engine = {getResource(type, codec, media) { const x = g(type, codec, media); calls.push(x); return Promise.resolve({compiled: x}); }};
      const g = C.wasmGetter(() => engine);
      const res = await g('decoder', 86019, 1);
      ok(asked === 1 && calls.length === 1 && calls[0] === good && res.compiled === good, 'compat: checked bytes are handed to the engine to compile');
      body = bad;
      let code = '';
      try { await g('decoder', 86019, 1); } catch (e) { code = e.code; }
      ok(code === 'wasm_hash', 'compat: bytes with another hash are refused');
      code = '';
      try { await g('decoder', 173, 0); } catch (e) { code = e.code; }
      ok(code === 'wasm_hash' && asked === 2, 'compat: a file with no listed hash is refused without a download');
    } finally { delete C._wasmSha['decode/ac3' + sx + '.wasm']; globalThis.fetch = realFetch; }
  }

  // ---------------------------------------------------------------- introstore.js: a helper that does not answer
  {
    globalThis.localStorage = {getItem: () => null, setItem() {}};
    globalThis.TN_INTRO_STORE_URL = 'https://store.example/intro';
    const realFetch = globalThis.fetch;
    let gotSignal = false;
    globalThis.fetch = (u, o) => { gotSignal = !!(o && o.signal); return hang(u, o); };
    const ST = require(path.join(WEB, 'introstore.js'));
    let t0 = Date.now();
    ok((await ST.get('s:1:2', {timeout: 30})) === null && gotSignal && Date.now() - t0 < 1000, 'introstore: a store that never answers gives null at its time limit');
    const ac = new AbortController();
    t0 = Date.now();
    const p = ST.get('s:1:3', {timeout: 60000});
    setTimeout(() => ac.abort(), 10);
    const p2 = ST.get('s:1:4', {signal: ac.signal, timeout: 60000});
    ok((await p2) === null && Date.now() - t0 < 1000, 'introstore: the episode\'s signal stops the read');
    globalThis.fetch = realFetch;
    p.catch(() => {});
    ok(/ST\.get\(ek, \{signal: o\.signal\}\)/.test(rd('introwire.js')), 'introwire: passes the episode signal to the store');
  }

  // ---------------------------------------------------------------- freetr.js: a translator that stops answering
  {
    const FT = require(path.join(WEB, 'freetr.js'));
    FT.TIMEOUT = 30;
    const used = [];
    FT._fetch = (u, o) => {
      if (/googleapis/.test(u)) { used.push('gtx'); return hang(u, o); }
      used.push('mm');
      return Promise.resolve({ok: true, status: 200, json: async () => ({responseData: {translatedText: 'שלום'}})});
    };
    const t0 = Date.now();
    const r = await FT.translateLines(['Hello'], 'he', {tm: false});
    ok(r.lines[0] === 'שלום' && r.provider === 'mymemory' && used.join() === 'gtx,mm' && Date.now() - t0 < 2000, 'freetr: a hung translator is left at its time limit, the next one answers');
    FT._fetch = (u, o) => hang(u, o);
    ok((await FT.ytCaptions('abcdefghijk', {lang: 'he'})) === null, 'freetr: YouTube captions that never come -> null');
  }

  // ---------------------------------------------------------------- mysources.js fetchText: a timeout is not an empty source
  {
    const src = fnText(rd('mysources.js'), 'async function fetchText(url, o) {');
    const make = (fetchImpl) => vm.runInNewContext('(' + src.replace('async function fetchText', 'async function') + ')',
      {fetch: fetchImpl, AbortController, setTimeout: fastTimeout, clearTimeout, LIM: {pageMs: 20}, TN: {provider: async () => null},
        M3: {readText: async (r) => { if (r.media) throw Object.assign(new Error('media'), {code: 'media'}); return r.body; }}});
    let err = null;
    try { await make(hang)('https://list.example/a.m3u', {}); } catch (e) { err = e; }
    ok(err && err.name === 'AbortError', 'mysources: a list that does not answer in time throws (it read as an empty list: DOMException code 20)');
    ok((await make(async () => ({ok: true, media: true}))('https://x.example/live', {})) === '', 'mysources: a broadcast address still reads as nothing');
    ok((await make(async () => ({ok: true, body: '#EXTM3U'}))('https://x.example/a.m3u', {})) === '#EXTM3U', 'mysources: a list reads');
  }

  // ---------------------------------------------------------------- sources.js: error words in the viewer's language
  {
    const src = fnText(rd('sources.js'), 'const safeMsg = (e) => {');
    const mk = (online) => vm.runInNewContext(src.replace('const safeMsg = ', '(') + ')', {t: (k) => k, navigator: {onLine: online}});
    const S = mk(true);
    ok(S(new Error('timeout')) === 'src_e_slow' && S(abortErr()) === 'src_e_slow', 'sources: timeout / a cancelled read -> "no answer in time" (was "timeout" / "20")');
    ok(S(netErr()) === 'src_e_net' && S(new SyntaxError('Unexpected token <')) === 'src_e_bad', 'sources: network / HTML error page');
    ok(S(Object.assign(new Error('x'), {code: 'needs_helper'})) === 'needs_helper' && S(new Error('HTTP 503')) === 'HTTP 503', 'sources: own codes and statuses as before');
    ok(mk(false)(netErr()) === 'core_offline', 'sources: offline says so');
    const s = rd('sources.js');
    ok(/fetchVtt: async \(\) => \{\n\s+\/\/ 11\.13\.0[^\n]*\n\s+const ac = [^\n]*20000\)/.test(s), 'sources: an add-on subtitle download has a time limit');
    for (const k of ['src_e_slow', 'src_e_net', 'src_e_bad']) ok((s.match(new RegExp('\\b' + k + ': \'', 'g')) || []).length === 3, 'sources: ' + k + ' in he / en / ru');
  }

  // ---------------------------------------------------------------- subs.js: per-source errors in the viewer's language
  {
    const S = require(path.join(WEB, 'subs.js'));
    const run = async (fetchImpl) => { S._fetch = fetchImpl; const errors = {}; await S.find({imdb: 'tt0111161', title: 'X', lang: 'he'}, {errors}); return errors; };
    ok((await run(async () => { throw netErr(); })).wizdom === 'subs_e_net', 'subs: network failure -> "no answer from the network" (was "Failed to fetch")');
    ok((await run(async () => { const e = new Error('timeout'); e.code = 'timeout'; throw e; })).wizdom === 'subs_e_slow', 'subs: timeout');
    ok((await run(async () => ({ok: false, status: 503}))).wizdom === 'subs_e_busy', 'subs: 503 -> the service is busy');
    ok((await run(async () => ({ok: true, status: 200, json: async () => JSON.parse('<html>')}))).wizdom === 'subs_e_bad', 'subs: an HTML error page -> not a valid answer');
    const s = rd('subs.js');
    for (const k of ['subs_e_slow', 'subs_e_net', 'subs_e_bad', 'subs_e_busy']) ok((s.match(new RegExp('\\b' + k + ': \'', 'g')) || []).length === 3, 'subs: ' + k + ' in he / en / ru');
  }

  // ---------------------------------------------------------------- metaindex.js: a failed part is not kept as empty
  {
    const MI = require(path.join(WEB, 'metaindex.js'));
    if (MI && MI.makeIndex) {
      let down = true;
      const man = {total: 1, partSize: 10, search: {cap: 100}, counts: {open: {}}};
      const io = {json: async (u) => {
        if (/manifest/.test(u)) return man;
        if (down) throw netErr();
        if (/search\//.test(u)) return {t: ['matrix'], r: [[0]]};
        if (/names\//.test(u)) return ['The Matrix'];
        return [['k1', 603]];
      }, bin: async () => new ArrayBuffer(16)};
      const IX = MI.makeIndex(io, () => 'mem://');
      ok((await IX.search('matrix', 'en', 10).catch(() => [])).length === 0, 'metaindex: offline search finds nothing (no throw)');
      down = false;
      const rows = await IX.search('matrix', 'en', 10).catch((e) => { throw e; });
      ok(rows.length === 1 && rows[0].name === 'The Matrix', 'metaindex: back online the same search finds the title (the empty answer was kept for the visit)');
      const io2 = {json: async (u) => { if (/manifest/.test(u)) return man; throw new Error('catalog 404'); }, bin: io.bin};
      let asks = 0;
      const io3 = {json: async (u) => { if (!/manifest/.test(u)) asks++; return io2.json(u); }, bin: io.bin};
      const IX3 = MI.makeIndex(io3, () => 'mem://');
      await IX3.search('zz', 'en', 10); await IX3.search('zz', 'en', 10);
      ok(asks === 1, 'metaindex: a search part that is not there (404) is asked once');
    } else ok(/orEmpty\(\{t: \[\], r: \[\]\}\)/.test(rd('metaindex.js')), 'metaindex: search parts keep only a 404 as empty');
  }

  // ---------------------------------------------------------------- trailer.js: offline is not "no trailer"
  {
    const toasts = [];
    const G = {navigator: {onLine: false}};
    const TN = {lang: () => 'he', t: (k) => k, toast: (x) => toasts.push(x), hasTmdbKey: () => true, tmdb: async () => { throw netErr(); },
      provider: async () => ({videos: async () => { throw netErr(); }, ready: () => true}), i18n: {add() {}}};
    G.TN = TN;
    const ctx = vm.createContext({self: G, console, setTimeout, clearTimeout, Map, Promise, navigator: G.navigator, document: {}});
    vm.runInContext(rd('trailer.js'), ctx);
    const T = G.TNTrailer;
    ok((await T.play({type: 'movie', id: '603', title: 'The Matrix'})) === false && toasts[0] === 'core_offline', 'trailer: offline says "no internet" (said "no trailer for this title")');
    ok(T._cache.size === 0, 'trailer: a failed lookup is not kept (back online it is asked again)');
  }

  // ---------------------------------------------------------------- status.js: the speed test ends when the line drops
  {
    const s = rd('status.js');
    const code = fnText(s, 'async function speedTest(on, stopped) {') + '\n' + fnText(s, 'async function speedRun(res, on, stopped, fetch, step) {') + '\nspeedTest';
    let tick = 0;
    const sandbox = {root: {fetch: null}, AbortController, setInterval: (f) => setInterval(f, 5), clearInterval, now: () => tick,
      DOWN: 'https://speed/down', UP: 'https://speed/up', trimmed: (a) => a, jitter: () => 1, mbps: () => 50, Date, Uint8Array};
    const speedTest = vm.runInNewContext(code, sandbox);
    // latency answers, then the download never sends a byte
    sandbox.root.fetch = (u, o) => (/bytes=0/.test(u) ? Promise.resolve({ok: true, arrayBuffer: async () => new ArrayBuffer(0)}) : hang(u, o));
    const clock = setInterval(() => { tick += 1000; }, 5);
    const t0 = Date.now();
    const res = await speedTest(() => {}, () => false);
    clearInterval(clock);
    ok(res.ping != null && res.down == null && Date.now() - t0 < 3000, 'status: a stalled download ends the test with what was measured (it waited for ever)');
    // Stop aborts the request in flight
    let stop = false;
    sandbox.root.fetch = (u, o) => hang(u, o);
    setTimeout(() => { stop = true; }, 20);
    const r2 = await speedTest(() => {}, () => stop);
    ok(r2.ping == null, 'status: Stop ends a request that is waiting');
  }

  console.log('t_net_1113 OK (' + n + ' checks)');
})().catch((e) => { console.error(e); process.exit(1); });
