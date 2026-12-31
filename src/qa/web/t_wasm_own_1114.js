'use strict';
// node t_wasm_own_1114.js - 11.14.0: the engine's WebAssembly decoders from this site's own copy (web/vendor/libmedia-1.3.1/,
// filled by .github/workflows/vendor-libmedia.yml), each checked against manifest.json's SHA-256, jsDelivr as the fallback;
// the service worker keeps the files after the first use but reads the manifest network-first. Fakes only, no network.
const fs = require('fs'), path = require('path'), vm = require('vm'), crypto = require('crypto');
const ROOT = path.join(__dirname, '..', '..', '..'), WEB = path.join(ROOT, 'web');
let n = 0, fails = 0;
function ok(c, m) { n++; if (!c) { fails++; console.log('FAIL', m); } }
const rd = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const hex = (b) => crypto.createHash('sha256').update(Buffer.from(b)).digest('hex');
const JSD = 'https://cdn.jsdelivr.net/gh/zhaohappy/libmedia@1.3.1/dist/';
const SITE = 'https://example.test/TeleNova/web/';
const OWN = SITE + 'vendor/libmedia-1.3.1/';

(async () => {
  const C = require(path.join(WEB, 'compat.js'));
  const sx = C.wasmPath('resampler').slice('resample/resample'.length, -5);
  const AC3 = 'decode/ac3' + sx + '.wasm', EAC3 = 'decode/eac3' + sx + '.wasm', RES = 'resample/resample' + sx + '.wasm';
  const good = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0]).buffer, bad = new Uint8Array([0, 97, 115, 109, 9, 9, 9, 9]).buffer;
  const realFetch = globalThis.fetch;
  // ---------------------------------------------------------------- outside a page: nothing is read
  {
    let asked = 0;
    globalThis.fetch = async () => { asked++; return {ok: false, status: 404}; };
    C._wasmOwnReset();
    ok((await C.wasmManifest()) === false && asked === 0, 'no page (no location): no manifest asked, jsDelivr as before');
    ok(C.wasmGetter(() => null)('decoder', 86019, 1) === JSD + AC3, 'no page: the engine gets jsDelivr\'s address at once');
  }
  globalThis.location = {protocol: 'https:', href: SITE + 'index.html', origin: 'https://example.test'};
  // a site with a fake manifest, fake files and a fake Cache Storage
  let manifest = null, manifestStatus = 200, manifestFails = false, files = {}, calls = [];
  const deleted = [];
  globalThis.caches = {keys: async () => ['bn-vendor-1', 'bn-web-x'], open: async (k) => ({delete: async (u) => { deleted.push(k + ' ' + u); return true; }})};
  globalThis.fetch = async (u, o) => {
    calls.push({u: String(u), o: o || {}});
    u = String(u);
    if (u === OWN + 'manifest.json') {
      if (manifestFails) throw new TypeError('Failed to fetch');
      return {ok: manifestStatus === 200, status: manifestStatus, json: async () => manifest};
    }
    if (Object.prototype.hasOwnProperty.call(files, u)) { const f = files[u]; return {ok: f.status === 200, status: f.status, arrayBuffer: async () => f.body}; }
    return {ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0)};
  };
  const engineFor = (g) => { const seen = []; return {seen, getResource(type, codec, media) { const x = g(type, codec, media); seen.push(x); return Promise.resolve({compiled: x}); }}; };
  try {
    // ---------------------------------------------------------------- the manifest: what is kept
    manifest = {version: '1.3.1', files: {[AC3]: hex(good), [EAC3]: hex(good).toUpperCase(), 'decode/../../app.js': hex(good), 'encode/aac.wasm': hex(good),
      'decode/x.wasm': 'not-a-hash', [RES]: hex(good)}};
    C._wasmOwnReset(); calls = [];
    const m = await C.wasmManifest();
    ok(m && m.base === OWN.slice(0, -1) && calls.length === 1 && calls[0].u === OWN + 'manifest.json' && calls[0].o.credentials === 'same-origin',
      'the manifest is read once, next to the page, same-origin');
    ok(m && Object.keys(m.files).sort().join() === [AC3, EAC3, RES].sort().join() && m.files[EAC3] === hex(good),
      'only safe paths of the folders the engine reads, with 64-digit hashes (lower-cased); the rest is dropped');
    calls = [];
    ok((await C.wasmManifest()) === m && calls.length === 0, 'read once per page');
    // ---------------------------------------------------------------- a listed file: checked bytes from this site
    files = {[OWN + AC3]: {status: 200, body: good}, [OWN + EAC3]: {status: 200, body: bad}, [OWN + RES]: {status: 404, body: good}};
    let g, eng;
    g = C.wasmGetter(() => eng); eng = engineFor(g); calls = []; deleted.length = 0;
    const p = g('decoder', 86019, 1);
    ok(p && typeof p.then === 'function', 'a listed file: getWasm answers with a promise');
    const res = await p;
    ok(res.compiled === good && eng.seen.length === 1 && eng.seen[0] === good && calls.length === 1 && calls[0].u === OWN + AC3 && calls[0].o.credentials === 'same-origin',
      'its bytes come from this site and, the hash matching, go to the engine to compile (no jsDelivr request)');
    ok(deleted.length === 0, 'nothing is dropped from the caches when the bytes match');
    // other bytes: refused, dropped from every cache, jsDelivr's address instead
    eng = engineFor(g); calls = [];
    const r2 = await g('decoder', 86056, 1);
    ok(r2.compiled === JSD + EAC3 && eng.seen[0] === JSD + EAC3 && calls.length === 1, 'bytes that do not match: refused, the engine reads jsDelivr as before');
    await new Promise((res) => setTimeout(res, 20));
    ok(deleted.length === 2 && deleted.every((d) => d.endsWith(' ' + OWN + EAC3)), 'and the bad copy is dropped from the caches, so the next read is fresh');
    // a failed read: jsDelivr, nothing dropped
    eng = engineFor(g); deleted.length = 0;
    const r3 = await g('resampler');
    ok(r3.compiled === JSD + RES && deleted.length === 0, 'a file this site fails to give (404): jsDelivr, nothing dropped');
    // a file the manifest does not list: jsDelivr's address at once, as before
    calls = [];
    ok(g('decoder', 173, 0) === JSD + 'decode/hevc' + sx + '.wasm' && calls.length === 0, 'a file not listed: jsDelivr\'s address at once, nothing fetched');
    ok(g('encoder', 1) === null, 'not a decoder / resampler / scaler / stretchpitcher: null, as before');
    // no WebCrypto (an http page): nothing can check the bytes -> jsDelivr
    {
      const subtle = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
      Object.defineProperty(globalThis, 'crypto', {value: {}, configurable: true, writable: true});
      try { eng = engineFor(g); calls = []; const r4 = await g('decoder', 86019, 1); ok(r4.compiled === JSD + AC3 && calls.length === 0, 'no WebCrypto: the file is not taken unchecked, jsDelivr instead'); }
      finally { Object.defineProperty(globalThis, 'crypto', subtle); }
    }
    // the sound decoders fetched ahead: the same address the engine will read
    const urls = C.decoderUrls({audio: ['eac3', 'dts']});
    ok(urls.length === 2 && urls[0] === OWN + EAC3 && urls[1] === JSD + 'decode/dca' + sx + '.wasm', 'decoderUrls: this site for a listed file, jsDelivr for the rest');
    // the old hash table still works on top: own bytes first, then jsDelivr's checked bytes
    C._wasmSha[AC3] = hex(good);
    try {
      files[OWN + AC3] = {status: 200, body: bad}; files[JSD + AC3] = {status: 200, body: good};
      eng = engineFor(g); calls = [];
      const r5 = await g('decoder', 86019, 1);
      ok(r5.compiled === good && calls.map((c) => c.u).join() === [OWN + AC3, JSD + AC3].join() && calls[1].o.credentials === 'omit',
        'with WASM_SHA256 set: a bad own copy falls back to jsDelivr\'s bytes, checked against that table');
    } finally { delete C._wasmSha[AC3]; }
    // ---------------------------------------------------------------- no usable manifest
    for (const [what, set] of [['404 (the workflow has not run yet)', () => { manifestStatus = 404; }],
      ['another version', () => { manifestStatus = 200; manifest = {version: '1.3.2', files: {[AC3]: hex(good)}}; }],
      ['no file in it', () => { manifest = {version: '1.3.1', files: {}}; }], ['not JSON', () => { manifest = null; }]]) {
      set(); C._wasmOwnReset(); calls = [];
      const mm = await C.wasmManifest();
      ok(mm === false && C.wasmGetter(() => null)('decoder', 86019, 1) === JSD + AC3, 'manifest ' + what + ': jsDelivr\'s address at once, as before');
      calls = []; await C.wasmManifest();
      ok(calls.length === 0, 'manifest ' + what + ': not asked again on this page');
    }
    // no answer: jsDelivr now, asked again a minute later (not on every file)
    manifestFails = true; C._wasmOwnReset(); calls = [];
    ok((await C.wasmManifest()) === false && calls.length === 1, 'no answer: false');
    calls = []; await C.wasmManifest();
    ok(calls.length === 0, 'no answer: not asked again at once');
    const now = Date.now; Date.now = () => now() + 61000;
    try { manifestFails = false; manifestStatus = 200; manifest = {version: '1.3.1', files: {[AC3]: hex(good)}}; calls = [];
      const again = await C.wasmManifest(); ok(again && again.files[AC3] && calls.length === 1, 'asked again after a minute'); } finally { Date.now = now; }
  } finally {
    globalThis.fetch = realFetch; delete globalThis.location; delete globalThis.caches; C._wasmOwnReset();
  }
  // ---------------------------------------------------------------- the wiring in compat.js
  {
    const cs = rd('web/compat.js');
    const at = cs.indexOf('async function attach(');
    const body = cs.slice(at, cs.indexOf('new AV(', at));
    ok(/const ownReady = ownManifest\(\);/.test(body) && /await Promise\.race\(\[ownReady, new Promise\(\(res\) => \{ ownTm = setTimeout\(res, 1500\); \}\)\]\);\s*clearTimeout\(ownTm\);/.test(body) &&
       body.indexOf('ownManifest()') > body.indexOf("if (can === 'http')"), 'attach() reads the manifest after the link check (at most 1.5 s more) and before the engine is made');
    ok(/getWasm: wasmGetter\(\(\) => player\)/.test(cs), 'the engine still takes getWasm from wasmGetter');
    ok(!/\?\.|\?\?|\|\|=|&&=/.test(cs.replace(/\/\/.*$/gm, '').replace(/\/(?:[^/\n\\]|\\.)+\/[gimsuy]*/g, '')), 'compat.js stays ES2019 (no ?. ?? ||= &&=)');
  }
  // ---------------------------------------------------------------- the service worker
  {
    const box = {importScripts: () => {}, addEventListener: () => {}, setTimeout, clearTimeout, Promise, URL, console, WEB_VERSION: 'test',
      location: {origin: 'https://example.test', href: 'https://example.test/web/sw.js'}, caches: {}, Response: function () {}, fetch: () => Promise.reject(new Error('x')),
      clients: {}};
    box.self = box;
    vm.runInNewContext(rd('web/sw.js'), box, {filename: 'sw.js'});
    const req = (url) => ({url, method: 'GET', headers: {has: () => false}});
    const W = 'https://example.test/web/vendor/libmedia-1.3.1/decode/hevc-simd.wasm', M = 'https://example.test/web/vendor/libmedia-1.3.1/manifest.json';
    ok(box.isVendor(new URL(W), req(W)), 'sw: a decoder file is kept after its first use (cache-first, vendor cache)');
    ok(!box.isVendor(new URL(M), req(M)), 'sw: manifest.json is read network-first, so a corrected list reaches the page');
    const sw = rd('web/sw.js');
    ok(!/libmedia|\.wasm/.test(sw.slice(sw.indexOf('const SHELL'), sw.indexOf('const VENDOR_CACHE'))), 'sw: no decoder file in the install precache');
  }
  // ---------------------------------------------------------------- the workflow that fills the folder
  {
    const wf = rd('.github/workflows/vendor-libmedia.yml');
    ok(/branches: \[gh-pages\]/.test(wf) && /workflow_dispatch/.test(wf) && /'\.github\/workflows\/vendor-libmedia\.yml'/.test(wf) && /'web\/vendor\/libmedia-1\.3\.1\/README\.md'/.test(wf),
      'vendor workflow: runs on a push of itself or of the folder\'s README to gh-pages, and by hand');
    ok(/contents: write/.test(wf) && /concurrency:/.test(wf) && /pull --rebase/.test(wf) && /41898282\+github-actions\[bot\]@users\.noreply\.github\.com/.test(wf),
      'vendor workflow: commits with the bot identity, rebases and retries');
    ok(/v1\.3\.1/.test(wf) && /zhaohappy\/libmedia/.test(wf) && /'decode', 'resample', 'stretchpitch', 'scale'/.test(wf) && /manifest\.json/.test(wf) && /\\0asm|b'\\x00asm'/.test(wf),
      'vendor workflow: the 1.3.1 tag, the four folders getWasm reads, WebAssembly files only, manifest.json');
    ok(/pinned/.test(wf) && /changed since it was pinned/.test(wf), 'vendor workflow: a file already pinned is never replaced by other bytes');
    ok(fs.existsSync(path.join(WEB, 'vendor', 'libmedia-1.3.1', 'README.md')), 'the folder\'s README (the trigger) is there');
  }
  // ---------------------------------------------------------------- the tests workflow
  {
    const t = rd('.github/workflows/tests.yml');
    ok(/runs-on: ubuntu-latest/.test(t) && !/windows-latest/.test(t) && !/shell: pwsh/.test(t), 'tests workflow: ubuntu-latest, bash');
    ok(/branches: \[gh-pages\]/.test(t) && !/\bv10\]/.test(t) && /workflow_dispatch/.test(t), 'tests workflow: every push to gh-pages (v10 is gone) and by hand');
    ok(/paths-ignore:/.test(t) && /'apk\/\*\*'/.test(t) && /'ios\/\*\*'/.test(t) && /'mac\/\*\*'/.test(t) && /'\*\*\/\*\.zip'/.test(t), 'tests workflow: a push of built binaries only is skipped');
    ok(/group: tests-\$\{\{ github\.ref \}\}/.test(t) && /cancel-in-progress: true/.test(t), 'tests workflow: one run per branch, a newer push cancels the older run');
    // every unit test the job names exists
    const list = /tests=\(([^)]+)\)/.exec(t);
    const names = list ? list[1].match(/'(t_\w+)'/g).map((x) => x.slice(1, -1)) : [];
    ok(names.length > 60, 'tests workflow: the unit test list is there');
    for (const name of names) ok(fs.existsSync(path.join(ROOT, 'src', 'qa', name + '.py')), 'tests workflow: src/qa/' + name + '.py exists');
    ok(/set \+eo pipefail/.test(t) && /\[ -f "qa\/\$t\.py" \] \|\| \{ failed\+=\("\$t"\)/.test(t), 'tests workflow: every test runs, a missing one fails the job');
  }
  console.log(fails ? 't_wasm_own_1114 FAILED ' + fails + ' of ' + n : 't_wasm_own_1114 OK (' + n + ' checks)');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log('FAIL', e && e.stack || e); process.exit(1); });
