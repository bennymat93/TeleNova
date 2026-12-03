'use strict';
// node src/qa/web/t_fixes703.js - 7.0.3 review fixes: search forms read their input (not the mode button), AI
// timeouts abort the calls, actor "" is a valid answer, season/episode only after TMDb, text fallback never
// "Strong", capped link download, raw caps, canvas shrink, safe-mode loop/sticky/network fixes, My sources
// (probe headers, per-kind share, migrated file rows, search cap, dir walk budget). Mocks only.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
const src = (f) => fs.readFileSync(path.join(WEB, f), 'utf8');
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };

(async () => {
  // ---- 1. the five search forms read the input, never form.firstChild (the mode button sits first after mount)
  for (const f of ['hub.js', 'telegram.js', 'yt.js', 'topics.js', 'srcedit.js']) ok(!/f\.firstChild\.value/.test(src(f)), f + ' reads f.firstChild.value');
  ok(/BrowserBack/.test(src('searchui.js')) && /tv && e\.key === 'Backspace'/.test(src('searchui.js')), 'mode menu: BrowserBack + TV Backspace close it');
  ok(/fileId !== myId/.test(src('searchui.js')), 'take(): a late decode of an older pick is dropped');

  // ---- 2. aisearch
  const F = require(path.join(WEB, 'aisearch.js'));
  // the timeout aborts the inner signal
  let innerSig = null;
  const t0 = F._withTimeout((sg) => { innerSig = sg; return new Promise(() => {}); }, 20, null);
  await t0.then(() => ok(false, 'must time out'), (e) => eq(e.code, 'timeout', 'timeout code'));
  ok(innerSig && innerSig.aborted, 'timeout aborts the AI call signal');
  const outer = new AbortController();
  let s2 = null;
  const t1 = F._withTimeout((sg) => { s2 = sg; return new Promise(() => {}); }, 5000, outer.signal);
  outer.abort();
  await t1.then(() => ok(false, 'must abort'), (e) => eq(e.code, 'aborted', 'page abort'));
  ok(s2.aborted, 'page abort reaches the call');
  // capped blob: Content-Length over the cap -> too_big before reading
  const hdr = (o) => ({get: (k) => o[k.toLowerCase()] || null});
  let read = false;
  await F.cappedBlob({headers: hdr({'content-length': '2000'}), blob: async () => { read = true; return null; }, body: null}, 1000)
    .then(() => ok(false, 'cap'), (e) => eq(e.code, 'too_big', 'content-length cap'));
  ok(!read, 'nothing read past the cap');
  // streamed: stops at the cap
  let chunks = 0;
  const body = {getReader: () => ({read: async () => { chunks++; return chunks > 50 ? {done: true} : {done: false, value: new Uint8Array(100)}; }, cancel: () => {}})};
  await F.cappedBlob({headers: hdr({}), body}, 1000).then(() => ok(false, 'stream cap'), (e) => eq(e.code, 'too_big', 'stream cap'));
  ok(chunks <= 12, 'stream cancelled at the cap');
  // verify: season/episode only for a tv match, text-only rows never 'hi'
  F._env.tmdbOn = true;
  F._env.tmdb = async (p) => {
    if (/search\/movie/.test(p)) return {results: [{id: 1, title: 'Heat', release_date: '1995-12-15', vote_count: 9000}]};
    if (/search\/tv/.test(p)) return {results: [{id: 2, name: 'Friends', first_air_date: '1994-09-22', vote_count: 9000}]};
    if (/search\/multi/.test(p)) return {results: []};
    return {results: []};
  };
  const vm = await F.verify([{title: 'Heat', year: 1995, type: 'tv', season: 2, episode: 5, conf: 0.9, by: ['g']}], {scope: 'movie', models: 1});
  ok(vm[0] && vm[0].media === 'movie' && !vm[0].season && !vm[0].episode, 'movie card has no season/episode');
  const vt = await F.verify([{title: 'Heat', year: 1995, type: 'movie', conf: 0.4, by: ['text']}], {models: 1});
  ok(vt[0] && vt[0].band === 'mid', 'text-fallback row is never "Strong match"');
  ok(/top\.epOk = !!top\.episode/.test(src('aisearch.js')) && /it\.epOk/.test(src('searchui.js')), 'season shown only after the TMDb check');
  ok(/typeof j\.name === 'string' \? j : false/.test(src('aisearch.js')), 'actor: an empty name is a valid answer (no park)');

  // ---- 3. imgnorm
  const M = require(path.join(WEB, 'imgnorm.js'));
  ok(M.LIMITS.raw <= 14e6 && M.LIMITS.rawImage <= 14e6, 'raw uploads <= 14 MB (base64 under 20 MB)');
  const big = {w: 6000, h: 4000, data: new Uint8ClampedArray(6000 * 4000 * 4)};
  const sm = M.shrinkPixels(big, 16e6);
  ok(sm.w * sm.h <= 16e6 && sm.data.length === sm.w * sm.h * 4, 'pixels shrunk under the canvas limit');
  ok(M.LIMITS.decodeAudio <= 25e6, 'audio decode capped');

  // ---- 4. safe.js
  const S = require(path.join(WEB, 'safe.js'));
  const mem = () => { const m = new Map(); return {getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), key: (i) => Array.from(m.keys())[i], get length() { return m.size; }}; };
  const broken = {getItem: () => null, setItem: () => { throw new Error('QuotaExceeded'); }, removeItem: () => {}, key: () => null, length: 0};
  let reloads = 0;
  const a = S.make({ls: broken, ss: broken, version: '1', reload: () => reloads++});
  a.capture('error', {message: 'x', filename: 'https://o/app.js'});
  eq(a.rescue(false), false, 'no sessionStorage: no rescue reload');
  eq(reloads, 0, 'no reload loop');
  // booted() after a failed load keeps the count; two bad loads -> safe; one clean safe boot clears it
  const ls = mem(), ss = mem();
  for (let i = 0; i < 2; i++) { const s = S.make({ls, ss, version: '1', origin: 'https://o'}); s.capture('error', {message: 'boom', filename: 'https://o/sources.js'}); s.booted(); }
  eq(S.make({ls, ss, version: '1'}).state().safe, true, 'repeated bad boots reach safe mode despite booted()');
  const c = S.make({ls, ss, version: '1'}); c.booted();
  eq(S.make({ls, ss, version: '1'}).state().safe, false, 'a clean boot ends safe mode');
  const d = S.make({ls: mem(), ss: mem(), version: '1'});
  ok(d.ignored('Failed to fetch', 'TypeError', ''), 'offline fetch is not a bad boot');
  const e1 = d.capture('rejection', {reason: undefined});
  eq(e1.i, 1, 'an empty rejection is ignored');

  // ---- 5. app.js
  ok(/timeout: 45000/.test(src('app.js')), 'page boundary above the 30 s Telegram resume');
  ok(/TNSafe\.repairStorage\(\{need:/.test(src('app.js')), 'a refused bn_* write evicts caches and retries');

  // ---- 6. My sources
  const P = require(path.join(WEB, 'mysources.js'));
  let seenHdr = null;
  const probe = P.makeProbe(async (u, o) => { seenHdr = o.headers; return {status: 206, type: 'basic', headers: {get: () => null}, url: u}; });
  await probe('https://jf/Videos/1/stream', null, {'X-Emby-Token': 'T'});
  ok(seenHdr && seenHdr['X-Emby-Token'] === 'T' && seenHdr.Range, 'probe sends the item headers');
  const items = Array.from({length: 10}, (x, i) => ({url: 'u' + i, kind: 'live', name: 'c' + i}));
  const r = await P.checkItems(items, {probe: async (u) => (u === 'u0' ? {status: 206} : {opaque: true}), total: 5000, now: Date.now, budgetMs: 5000, conc: 2, sample: 10});
  const est = P.estimate(Object.assign({}, r, {total_est: 5000}));
  eq(r.byKind.live.valid, 5000, 'per-kind share over tested items, like estimate()');
  ok(est != null, 'estimate exists');
  const mig = P.migrate([], {iptv_own: [{name: 'F', rows: [{name: 'a', url: 'http://x/a'}]}]});
  ok(mig[0] && mig[0].rows && mig[0].rows.length === 1 && !mig[0].local, 'migrated file list keeps its rows');
  const idx = Array.from({length: 100}, (x, i) => ({n: 'the show ' + i, u: 'u', k: 'video'}));
  eq(P.matchIndex(idx, 'the').length, 30, 'index matches capped at 30');
  // dir walk: page cap
  let pages = 0;
  const html = (u) => '<a href="' + u + 'd' + pages + '/">d</a><a href="' + u + 'e' + pages + '/">e</a>';
  const g = await P.gather({type: 'dir', url: 'http://h/'}, {fetchText: async (u) => { pages++; return html(u); }, signal: null});
  ok(pages <= P.LIM.dirPages, 'dir walk page cap (' + pages + ')');
  ok(g && Array.isArray(g.items), 'dir walk returns');
  const gf = await P.gather({type: 'm3u', url: 'file:x', rows: []}, {fetchText: async () => { throw new Error('no'); }});
  eq(gf.unsupported, 'local', 'file source without rows is not fetched');
  const ms = src('mysources.js');
  ok(/fileLike/.test(ms) && /name: nm, rows: e\.rows/.test(ms), 'pasted / file lists keyed by name with rows (no iptv_own wipe)');
  ok(/if \(cur\.some\(hit\)\) return;/.test(ms), 'tg pin kept whole; back On re-adds it');

  console.log('t_fixes703: ' + n + ' checks OK');
})().catch((e) => { console.error(e); process.exit(1); });
