// BN Stream V10 - screenshot cache around shots.mjs: capture only the routes whose inputs changed, reuse the stored PNG
// for the rest. shots.mjs itself is not changed; this script calls it with --only <changed routes> per viewport.
//
//   node src/qa/v10/shotcache.mjs [--routes src/qa/v10/routes.json] [--out design/v10/shotcache]
//        [--viewports 360x800,768x1024,1366x768,1920x1080:tv,3840x2160:tv] [--lang he] [--all]
//        [--mock src/qa/v10/mock_tmdb.mjs] [--set bn_ui_v10=1] [--full] [--only home,menu]
//        [--base http://127.0.0.1:8300/ | (default) serve web/ itself on the first free port 8300-8349]
//        [--web web] [--pw %TEMP%/bn-v10-pw] [--deps page|all] [--plan] [--adopt] [--force]
//
// Key of one shot = sha1 of: the route entry (its JSON), viewport, language, --set, --full, the mock file, and the files
// the route depends on. Dependencies (coarse on purpose):
//   --deps page (default)  shots.mjs + web/index.html + every local script / stylesheet index.html loads + all web/*.css
//                          + the on-demand modules of the route: the module whose MODULES.pages (web/app.js) holds the
//                          first hash segment, and every module the route entry names (provider('x'), TN.load('x'),
//                          'x.js'). A lazy module that app.js pulls in by itself (e.g. epg for Home) is NOT seen.
//   --deps all             shots.mjs + every web/*.js, web/*.css, web/*.html + web/themes/** + web/icons/*.js
//                          (safe; what check.py full uses).
// The cache folder holds <vp>/<name>[.<lang>].png (same layout as shots.mjs) and _cache.json (key + probe summary of every
// shot). _cachelog.<lang>.json = the newest shots.mjs log entry of EVERY shot in the set (captured now or earlier), so the
// G-a numbers (overflow, page errors, console errors) stay complete. A failed capture is not stored (retried next run).
//   --plan   print what would be captured / reused, capture nothing (exit 0)
//   --adopt  record the current keys for PNGs already in --out (seed the cache from an existing capture folder)
//   --force  capture everything
// Prints "shotcache: captured N, reused M, failed F in S s". Exit 1 when a capture failed.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import net from 'node:net';
import http from 'node:http';
import crypto from 'node:crypto';
import {spawn, spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..', '..');
const args = {};
for (let i = 2; i < process.argv.length; i++) {
  const a = process.argv[i];
  if (!a.startsWith('--')) continue;
  const k = a.slice(2), n = process.argv[i + 1];
  if (n === undefined || n.startsWith('--')) args[k] = true; else { args[k] = n; i++; }
}
// child mode: static server of one folder (python's http.server has a listen queue of 5 and refused parallel script loads)
if (args['serve-dir']) {
  const dir = path.resolve(String(args['serve-dir']));
  const MIME = {html: 'text/html', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', json: 'application/json', svg: 'image/svg+xml', png: 'image/png',
    jpg: 'image/jpeg', ico: 'image/x-icon', woff2: 'font/woff2', woff: 'font/woff', wasm: 'application/wasm', webmanifest: 'application/manifest+json'};
  http.createServer((q, a) => {
    let f = '';
    try { f = path.join(dir, decodeURIComponent(q.url.split(/[?#]/)[0])); if (fs.statSync(f).isDirectory()) f = path.join(f, 'index.html'); } catch (e) { f = ''; }
    if (!f || !(f + path.sep).startsWith(dir + path.sep) || !fs.existsSync(f)) { a.writeHead(404); a.end(); return; }
    const ext = path.extname(f).slice(1), m = MIME[ext] || 'application/octet-stream';
    a.writeHead(200, {'content-type': m + (/^text|json/.test(m) ? '; charset=utf-8' : ''), 'cache-control': 'no-store'});
    fs.createReadStream(f).on('error', () => a.destroy()).pipe(a);
  }).listen(Number(args.port), '127.0.0.1', 1024);
  await new Promise(() => {});
}
const fromRoot = (p) => path.resolve(ROOT, String(p));
const ROUTES = fromRoot(args.routes || 'src/qa/v10/routes.json');
const OUT = fromRoot(args.out || 'design/v10/shotcache');
const WEB = fromRoot(args.web || 'web');
const SHOTS = fromRoot(args.shots || 'src/qa/v10/shots.mjs');
const LANG = String(args.lang || 'he');
const VPSPEC = String(args.viewports || '360x800,768x1024,1366x768,1920x1080:tv,3840x2160:tv').split(',').map((s) => s.trim()).filter(Boolean);
const DEPS = String(args.deps || 'page');
const MOCK = args.mock ? fromRoot(args.mock) : '';
const SET = args.set ? String(args.set) : '';
const ONLY = args.only ? String(args.only).split(',') : null;
const PW = String(args.pw || process.env.BN_PW || path.join(os.tmpdir(), 'bn-v10-pw'));
const t0 = Date.now();

const vps = VPSPEC.map((s) => {
  const m = /^(\d+)x(\d+)(?::(\w+))?$/.exec(s);
  if (!m) throw new Error('bad viewport ' + s);
  return {spec: s, tag: m[3] || '', id: m[1] + 'x' + m[2] + (m[3] ? '-' + m[3] : '')};
});
const routes = JSON.parse(fs.readFileSync(ROUTES, 'utf8')).filter((r) => !ONLY || ONLY.includes(r.name));

// ------------------------------------------------------------------ hashing
const fileHash = new Map();
function hashFile(f) {   // CRLF counts as LF: an autocrlf worktree and an LF checkout share keys
  if (!fileHash.has(f)) {
    let h = 'missing';
    try { h = crypto.createHash('sha1').update(fs.readFileSync(f, 'latin1').replace(/\r\n/g, '\n'), 'latin1').digest('hex'); } catch (e) { /* missing file = its own state */ }
    fileHash.set(f, h);
  }
  return fileHash.get(f);
}
const ls = (dir, rx) => { try { return fs.readdirSync(dir).filter((n) => rx.test(n)).map((n) => path.join(dir, n)); } catch (e) { return []; } };
const walk = (dir) => { const o = []; try { for (const d of fs.readdirSync(dir, {withFileTypes: true})) { const p = path.join(dir, d.name); if (d.isDirectory()) o.push(...walk(p)); else o.push(p); } } catch (e) { /* none */ } return o; };

function staticDeps() {
  const idx = path.join(WEB, 'index.html');
  const set = new Set([SHOTS, idx]);
  let html = '';
  try { html = fs.readFileSync(idx, 'utf8'); } catch (e) { /* no index */ }
  for (const m of html.matchAll(/<(?:script[^>]*\ssrc|link[^>]*\shref)="([^"#?]+)[^"]*"/g)) {
    if (/^(https?:)?\/\//.test(m[1]) || /^data:/.test(m[1])) continue;
    set.add(path.join(WEB, m[1]));
  }
  for (const f of ls(WEB, /\.css$/)) set.add(f);
  if (DEPS === 'all') {
    for (const f of ls(WEB, /\.(js|css|html|webmanifest)$/)) set.add(f);
    for (const f of walk(path.join(WEB, 'themes'))) set.add(f);
    for (const f of ls(path.join(WEB, 'icons'), /\.js$/)) set.add(f);
  }
  return [...set];
}
function moduleTable() {   // MODULES in web/app.js: name -> pages
  const t = {};
  let src = '';
  try { src = fs.readFileSync(path.join(WEB, 'app.js'), 'utf8'); } catch (e) { return t; }
  for (const m of src.matchAll(/(\w+):\s*\{pages:\s*\[([^\]]*)\]/g)) t[m[1]] = (m[2].match(/'([^']+)'/g) || []).map((x) => x.slice(1, -1));
  return t;
}
const STATIC = staticDeps();
const MODS = moduleTable();
function routeDeps(r) {
  const deps = new Set(STATIC);
  if (DEPS === 'all') return [...deps];
  const text = JSON.stringify(r);
  const seg = String(r.hash || '#/').replace(/^#\/?/, '').split(/[/?]/)[0] || 'home';
  for (const [name, pages] of Object.entries(MODS)) if (pages.includes(seg)) deps.add(path.join(WEB, name + '.js'));
  for (const m of text.matchAll(/(?:provider|load)\(\\?['"]([\w-]+)\\?['"]/g)) deps.add(path.join(WEB, m[1] + '.js'));
  for (const m of text.matchAll(/\b([\w-]+)\.js\b/g)) if (fs.existsSync(path.join(WEB, m[1] + '.js'))) deps.add(path.join(WEB, m[1] + '.js'));
  return [...deps];
}
const shotName = (r) => r.name + (LANG === 'he' ? '' : '.' + LANG);
function wanted(r, vp) {   // the same filters shots.mjs applies
  if (r.langs && !r.langs.includes(LANG)) return false;
  if (!r.langs && LANG !== 'he' && !args.all) return false;
  if (r.viewports && !r.viewports.includes(vp.id) && !r.viewports.includes(vp.tag || 'std')) return false;
  return true;
}
function keyOf(r, vp) {
  const h = crypto.createHash('sha1');
  h.update(JSON.stringify({r, vp: vp.spec, lang: LANG, set: SET, full: !!args.full, mock: MOCK ? hashFile(MOCK) : ''}));
  for (const f of routeDeps(r).sort()) h.update(path.relative(ROOT, f).replace(/\\/g, '/') + '=' + hashFile(f) + '\n');
  return h.digest('hex');
}

// ------------------------------------------------------------------ plan
fs.mkdirSync(OUT, {recursive: true});
const MANIFEST = path.join(OUT, '_cache.json');
let man = {entries: {}};
try { man = JSON.parse(fs.readFileSync(MANIFEST, 'utf8')); man.entries = man.entries || {}; } catch (e) { /* new cache */ }
const plan = [];
for (const vp of vps) for (const r of routes) {
  if (!wanted(r, vp)) continue;
  const id = vp.id + '/' + shotName(r);
  const key = keyOf(r, vp);
  const png = path.join(OUT, vp.id, shotName(r) + '.png');
  const have = fs.existsSync(png) && man.entries[id] && man.entries[id].key === key;
  plan.push({vp, r, id, key, png, reuse: !args.force && !!have});
}
const todo = plan.filter((p) => !p.reuse);

if (args.adopt) {
  let n = 0;
  for (const p of plan) if (fs.existsSync(p.png)) { man.entries[p.id] = Object.assign(man.entries[p.id] || {}, {key: p.key, when: new Date().toISOString(), adopted: true}); n++; }
  fs.writeFileSync(MANIFEST, JSON.stringify(man, null, 1));
  console.log(`shotcache: adopted ${n} of ${plan.length} shots (PNG present) -> ${MANIFEST}`);
  process.exit(0);
}
if (args.plan) {
  for (const p of plan) console.log((p.reuse ? 'reuse   ' : 'capture ') + p.id);
  console.log(`shotcache plan: capture ${todo.length}, reuse ${plan.length - todo.length} (deps=${DEPS})`);
  process.exit(0);
}

// ------------------------------------------------------------------ capture
const freePort = (p) => new Promise((ok) => { const s = net.createServer(); s.once('error', () => ok(false)); s.listen(p, '127.0.0.1', () => s.close(() => ok(true))); });
async function serve() {
  for (let p = Number(args.port || 8300); p <= 8349; p++) {
    if (!(await freePort(p))) continue;
    const child = spawn(process.execPath, [fileURLToPath(import.meta.url), '--serve-dir', WEB, '--port', String(p)], {stdio: 'ignore'});
    const base = `http://127.0.0.1:${p}/`;
    for (let i = 0; i < 50; i++) {
      try { const r = await fetch(base + 'index.html'); if (r.ok) return {base, stop: () => child.kill()}; } catch (e) { /* not yet */ }
      await new Promise((r) => setTimeout(r, 200));
    }
    child.kill();
  }
  throw new Error('no free port in 8300-8349 for the web server');
}

let captured = 0, failed = 0;
const fresh = {};
if (todo.length) {
  const srv = args.base ? {base: String(args.base), stop: () => {}} : await serve();
  try {
    for (const vp of vps) {
      const mine = todo.filter((p) => p.vp === vp);
      if (!mine.length) continue;
      for (const p of mine) { try { fs.unlinkSync(p.png); } catch (e) { /* none yet */ } delete man.entries[p.id]; }
      const argv = [SHOTS, '--base', srv.base, '--out', OUT, '--routes', ROUTES, '--viewports', vp.spec, '--lang', LANG,
        '--only', mine.map((p) => p.r.name).join(','), '--logtag', 'cache', '--pw', PW];
      if (MOCK) argv.push('--mock', MOCK);
      if (SET) argv.push('--set', SET);
      if (args.full) argv.push('--full');
      if (args.all) argv.push('--all');
      if (args.settle) argv.push('--settle', String(args.settle));
      console.log(`shotcache: ${vp.id}: capturing ${mine.length} (${mine.map((p) => p.r.name).join(',').slice(0, 120)})`);
      const started = Date.now() - 1000;
      const res = spawnSync(process.execPath, argv, {cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8', timeout: 1800000});
      process.stdout.write(res.stdout || '');
      if (res.status !== 0) process.stdout.write(res.stderr || '');
      let log = {shots: []};
      const logFile = path.join(OUT, `_log.${LANG}.cache.json`);
      try { if (fs.statSync(logFile).mtimeMs >= started) log = JSON.parse(fs.readFileSync(logFile, 'utf8')); } catch (e) { /* shots.mjs died */ }
      if (res.status !== 0 && !log.shots.length) {   // shots.mjs could not start (no browser, bad route file): stop here
        const left = todo.filter((p) => !fresh[p.id]).length;
        failed += left;
        console.log(`shotcache: shots.mjs exited ${res.status} without a log - ${left} shots not captured, stopping`);
        break;
      }
      for (const p of mine) {
        const e = log.shots.find((s) => s.route === p.r.name && s.viewport === vp.id);
        // a local file the server refused = a broken page, not a picture of the app: never store it
        const drop = e && (e.failed || []).find((x) => /ERR_(CONNECTION|EMPTY)/.test(x) && x.includes(srv.base));
        if (drop) e.fatal = 'local request lost: ' + drop;
        if (e && e.file && !e.fatal && fs.existsSync(p.png)) {
          man.entries[p.id] = {key: p.key, when: new Date().toISOString(), log: e};
          fresh[p.id] = 1; captured++;
        } else { failed++; console.log(`shotcache: FAILED ${p.id}${e && e.fatal ? ': ' + e.fatal : ''}`); }
      }
      fs.writeFileSync(MANIFEST, JSON.stringify(man, null, 1));   // keep progress if a later viewport dies
    }
  } finally { srv.stop(); }
}
fs.writeFileSync(MANIFEST, JSON.stringify(man, null, 1));
const all = plan.map((p) => (man.entries[p.id] || {}).log).filter(Boolean);
fs.writeFileSync(path.join(OUT, `_cachelog.${LANG}.json`), JSON.stringify({lang: LANG, when: new Date().toISOString(), routes: path.relative(ROOT, ROUTES), shots: all}, null, 1));
const sum = (k) => all.reduce((n, e) => n + (Array.isArray(e[k]) ? e[k].length : 0), 0);
console.log(`G-a over the set: overflowX>0 in ${all.filter((e) => e.overflowX > 0).length}, pageErrors ${sum('pageErrors')}, console ${sum('console')}, stepErrors ${sum('stepErrors')}`);
console.log(`shotcache: captured ${captured}, reused ${plan.length - todo.length}, failed ${failed} in ${Math.round((Date.now() - t0) / 1000)} s (deps=${DEPS}, ${plan.length} shots) -> ${OUT}`);
process.exit(failed ? 1 : 0);
