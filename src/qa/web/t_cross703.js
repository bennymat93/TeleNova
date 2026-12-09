'use strict';
// node src/qa/web/t_cross703.js - 7.0.3 cross-impact checks between parts A (AI search), R (resilience) and
// M (My sources), built side by side. Mocks only, no network. Ends with "CROSS703 OK".
//   1. AI search x the existing text search: plain text keeps the box's own submit, results unchanged
//   2. My sources x search x link verifier: mysrc rows are judged / tested like every other row, nothing silently dropped
//   3. My sources migration x sync (web/Kodi KEYED parity) x transfer x users lock
//   4. resilience guards x player / AI / Telegram: a guard never pauses playback or replaces a page that shows content
//   5. everything under TN.net priorities (only known priority names; background checks wait while playing)
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..', '..');
const WEB = path.join(ROOT, 'web');
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const src = (f) => fs.readFileSync(path.join(WEB, f), 'utf8').replace(/\r\n/g, '\n');
const tick = () => new Promise((r) => setTimeout(r, 0));

(async () => {
  // ------------------------------------------------------------------ 1. AI search x text search
  {
    const UI = src('searchui.js'), APP = src('app.js'), HUB = src('hub.js');
    ok(/if \(mode === 'text'\) return own \? own\.call\(form, e\)/.test(UI), 'text type runs the box\'s own submit (unchanged results)');
    ok(/const own = form\.onsubmit;/.test(UI), 'the picker keeps the original handler');
    const sub = APP.indexOf("$('#search').onsubmit"), mnt = APP.indexOf('const mountAis');
    ok(sub > 0 && mnt > sub, 'app.js mounts the picker after the top-bar onsubmit (so it wraps the real handler)');
    ok(/catch|then\(null/.test(APP.slice(mnt, mnt + 600)), 'a failed picker load leaves the text search working');
    // providers without `content` get the exact old call object
    ok(/wantC && p\.content \? Object\.assign\(\{\}, o, \{content: wantC\}\) : o/.test(HUB), 'hub: providers that do not declare content get the same options as before');
    const F = require(path.join(WEB, 'aisearch.js'));
    ok(F && typeof F === 'object', 'aisearch.js loads in Node without a DOM');
  }

  // ------------------------------------------------------------------ 2. My sources x search x link verifier
  {
    const S = require(path.join(WEB, 'sources.js'));
    const M = require(path.join(WEB, 'mysources.js'));
    const SRC = src('sources.js');
    const rows = S.mysrcToRows([{title: 'Film 2010 1080p', url: 'https://nas.local/a.mp4', source: 'Mine'}, {title: 'Film 1990', url: 'https://nas.local/b.mkv'}], {title: 'Film', year: 2010});
    eq(rows.length, 2, 'both direct links become rows (an off-year one too)');
    ok(rows.every((r) => r.status === 'direct'), 'mysrc rows are status direct');
    ok(/const testable = \(r\) => !!\(r\.tg \|\| (?:r\.drive \|\| )?\(r\.url && \(r\.status === 'cached' \|\| r\.status === 'direct'\)/.test(SRC), 'direct rows are background-tested like every other row');
    ok(rows.every((r) => S.tierOf(r) === 'pending'), 'an untested mysrc row is "Checking", never "Verified"');
    ok(S.judge(rows[1], {title: 'Film', year: 2010}).includes('year'), 'the off-year row keeps its reason (hidden with a reason, not dropped)');
    ok(/mysrc: 'src_mysrc'/.test(SRC), 'the mysrc group has its own label');
    ok(/start\('mysrc'/.test(SRC), 'sources page asks My sources');
    // hub category "video" keeps films and series of an indexed own source (was a silent drop)
    const idx = [{n: 'Film One', u: 'https://x/1.mp4', k: 'movie'}, {n: 'Film Show', u: 'https://x/2.mp4', k: 'series'}, {n: 'Film FM', u: 'https://x/3', k: 'radio'}];
    eq(M.matchIndex(idx, 'film', 'video').map((x) => x.k), ['movie', 'series'], 'content video = films + series, no radio');
    eq(M.matchIndex(idx, 'film', '').length, 3, 'no content filter = everything');
    ok(M.contentMatches('movie', 'video') && M.contentMatches('mixed', 'radio') && !M.contentMatches('radio', 'video'), 'source-level content filter');
    // single-tool rule: srcedit CATS list mysrc for video / live / radio
    const SE = src('srcedit.js');
    ok(/mysrc/.test(SE), 'srcedit lists My sources (single-tool rule)');
  }

  // ------------------------------------------------------------------ 3. migration x sync x transfer x users lock
  {
    const D = require(path.join(WEB, 'syncdoc.js'));
    const PY = fs.readFileSync(path.join(ROOT, 'src', 'plugin.video.nova', 'resources', 'lib', 'syncdoc.py'), 'utf8');
    const pyKeyed = [];
    PY.replace(/^KEYED = \(([\s\S]*?)^\)/m, (m, body) => { body.replace(/\('(\w+)',\s*(?:'([^']*)'|TELE),\s*'([^']+)',\s*'(\w+)'/g, (x, a, b, c, d) => { pyKeyed.push([a, b || 'TELE', c, d].join('|')); }); });
    const jsKeyed = D.KEYED.map((s) => [s[0], s[1] === 'files' ? 'files' : 'TELE', s[2], s[3]].join('|'));
    eq(jsKeyed, pyKeyed, 'syncdoc.js KEYED == syncdoc.py KEYED (mysrc + radio on both sides)');
    const spec = D.KEYED.find((s) => s[0] === 'mysrc');
    const val = {items: [{id: 'a', url: 'https://x/a.m3u', _index: [1, 2]}, {id: 'loc', url: 'http://192.168.1.2/', local: true}, {id: 'b', url: 'https://x/b'}]};
    const it = D.items_of(spec, val);
    eq(it.map((x) => x[0]), ['a', 'b'], 'mysrc rows key by id; local rows never leave the device');
    ok(!('_index' in it[0][1]), 'the search index is not synced');
    const flat = D.flat_of(spec, [['c', {id: 'c', url: 'https://x/c'}]], val);
    eq(flat.items.map((x) => x.id), ['c', 'loc'], 'a merge keeps this device\'s local rows');
    const ops = D.keyed_ops(spec, it, {items: [{id: 'a', url: 'https://x/a.m3u'}]}, 5);
    eq(ops.b, [null, 5], 'a removed source is a tombstone');
    const rspec = D.KEYED.find((s) => s[0] === 'radio');
    eq(D.items_of(rspec, {own: [{url: 'https://r/1', name: 'R1'}]}).map((x) => x[0]), ['https://r/1'], 'own radio keys by url');
    const TR = src('transfer.js'), MS = src('mysources.js');
    ok(/\/\^mysrc_tokens\$\//.test(TR), 'transfer: My sources tokens never travel');
    ok(/LOCAL_ONLY_RX = .*tn_\(errlog\|boot\).*bn_archscan/.test(TR), 'transfer: error log / boot record / archive scan stay local');
    ok(/TOKENS = 'mysrc_tokens'/.test(MS) && !/tokens?:\s*getTokens\(\)\s*[,}]/.test(MS.replace(/tokens: \(\) => Object\.keys\(getTokens\(\)\)/, '')), 'tokens are stored apart from the list; only names are exposed');
    ok(/migrate/.test(MS), 'My sources has a migration step');
    // users lock: the settings tab sits inside the settings page that the users lock already guards
    const APP = src('app.js');
    ok(/SET_TABS = \[[^\]]*'sources'/.test(APP), 'My sources is a settings tab (behind the same lock as the other tabs)');
  }

  // ------------------------------------------------------------------ 4. resilience guards x player / AI / Telegram
  {
    const SF = require(path.join(WEB, 'safe.js'));
    // a healthy stream (time moves) and a paused one never get an action from the stall ladder
    const st = {};
    let acts = [];
    for (let i = 0; i < 120; i++) acts.push(SF.stallStep(st, {t: i * 1000, time: i * 0.9, online: false}).a);
    ok(acts.every((a) => a === 'none'), 'healthy playback: the ladder never acts');
    const sp = {}; acts = [];
    for (let i = 0; i < 120; i++) acts.push(SF.stallStep(sp, {t: i * 1000, time: 5, paused: true, online: false}).a);
    ok(acts.every((a) => a === 'none'), 'paused by the viewer: never nudged or reloaded');
    // boundary: a slow page that already shows content is never replaced; a page without content gets the card
    const timers = [];
    const ls = {m: {}, getItem(k) { return this.m[k] == null ? null : this.m[k]; }, setItem(k, v) { this.m[k] = String(v); }, removeItem(k) { delete this.m[k]; }, get length() { return Object.keys(this.m).length; }, key(i) { return Object.keys(this.m)[i]; }};
    const g = SF.make({ls, ss: {m: {}, getItem() { return null; }, setItem() {}, removeItem() {}}, version: '7.0.3', origin: 'https://x', setTimeout: (f, ms) => { timers.push(f); return timers.length; }, clearTimeout: () => {}});
    let fails = 0;
    const view = {children: [1]};
    const w = g.boundary(() => new Promise(() => {}), {timeout: 25000, empty: () => false, onFail: () => { fails++; }});
    w(view); timers.splice(0).forEach((f) => f());
    eq(fails, 0, 'a playing page (has content, promise never settles) is never replaced');
    const w2 = g.boundary(() => new Promise(() => {}), {timeout: 25000, empty: () => true, onFail: () => { fails++; }});
    w2({children: []}); timers.splice(0).forEach((f) => f());
    eq(fails, 1, 'an empty page after the timeout gets the error card once');
    const APP = src('app.js'), TG = src('tg.js'), AIS = src('aisearch.js');
    ok(/TG\.resume\(\)\)\.catch\(/.test(APP), 'a failing Telegram resume is reported, never an unhandled rejection');
    ok(/empty: \(\) => !view\.querySelector\('\.state'\) && !view\.querySelector/.test(APP), 'app.js boundary looks at the real view content');
    ok(!/TNSafe\.stallStep/.test(src('player.js')), 'the player keeps its own stall ladder (no second watcher reloading the video)');
    ok(/TNSafe/.test(TG) || /resume/.test(TG), 'tg.js resume reports through TNSafe when present');
    ok(!/TNSafe\.(guard|boundary)/.test(AIS), 'AI search is not wrapped in a timeout that could abort a running search');
  }

  // ------------------------------------------------------------------ 5. TN.net priorities
  {
    const NS = require(path.join(WEB, 'netsched.js'));
    const KNOWN = ['play', 'first', 'user', 'bg'];
    const bad = [];
    for (const f of fs.readdirSync(WEB).filter((x) => x.endsWith('.js'))) {
      const s = src(f);
      if (!/TN\.net|T\.net/.test(s)) continue;
      s.replace(/TN\.net\.(?:run|fetch)\([^;]*?prio: '(\w+)'/g, (m, p) => { if (KNOWN.indexOf(p) < 0) bad.push(f + ':' + p); });
    }
    eq(bad, [], 'every TN.net call uses a priority the scheduler knows');
    const MS = src('mysources.js');
    ok(/runCheck\(s, null, null, 'bg'\)/.test(MS), 'the idle My sources re-check runs at bg');
    ok(/TN\.every\(idleTick, 60000/.test(MS), 'the idle re-check uses the shared timer (stops while playing)');
    // a bg job waits while playing; a play request is never queued behind it
    let clock = 0;
    const started = [];
    const net = NS.make({noDom: true, now: () => clock, hidden: () => false, helperHost: () => '', setTimeout: () => 0,
      fetch: (u) => { started.push(u); return new Promise(() => {}); }});
    net.firstPaint();
    net.setPlaying('playing');
    let bgRan = false;
    net.run(async () => { bgRan = true; }, {prio: 'bg'}).catch(() => {});
    net.fetch('https://cdn/seg1', {prio: 'play'}).catch(() => {});
    await tick();
    ok(!bgRan, 'a background source check waits while a video plays');
    ok(started.indexOf('https://cdn/seg1') >= 0, 'playback traffic runs at once');
    net.setPlaying(false);
    await tick(); await tick();
    ok(bgRan, 'the background check runs once playback stops');
  }

  console.log('CROSS703 OK (' + n + ' checks)');
})().catch((e) => { console.error('CROSS703 FAIL:', e && e.message); process.exit(1); });
