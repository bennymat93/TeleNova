'use strict';
// 11.8.0 (round 11, content pages): the guide file read again on a long visit (epg.js), the guide grid's "now" kept
// current (epg.js), the channel cards' guide lines set again in place (iptv.js), a radio mirror that never answers
// (radio.js), each title once in an endless list / specials after the seasons / the episode row keeps the focus
// (catalog.js), a trailer found by the original title (trailer.js).     node src/qa/web/t_content118.js
const path = require('path'), fs = require('fs'), vm = require('vm'), assert = require('assert');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
const rd = (f) => fs.readFileSync(path.join(WEB, f), 'utf8');
let n = 0;
const ok = (c, m) => { n++; assert.ok(c, m); };

function context(fetchImpl, extra) {
  const provs = {};
  const TN = {i18n: {add() {}}, t: (k, ...a) => k + (a.length ? ':' + a.join(',') : ''), lang: () => 'he', rtl: () => true, on() { return () => {}; },
    registerPage() {}, registerProvider: (k, v) => { provs[k] = v; }, get: (k, d) => d, put() {}, settings: {get: (k, d) => d, helper: () => ''},
    esc: (s) => String(s), store: {favs: () => [], history: () => []}, httpsOnly: (u) => u, provider: async (k) => provs[k] || null};
  const ctx = vm.createContext(Object.assign({TN, console, setTimeout, clearTimeout, setInterval: () => 0, clearInterval() {}, Promise, Map, Set, URLSearchParams, Intl,
    AbortController, fetch: fetchImpl, document: {getElementById: () => ({}), createElement: () => ({}), head: {append() {}}}}, extra || {}));
  ctx.self = ctx;
  return {ctx, provs, TN};
}

(async () => {
  // ---- epg.js: the guide file is read again after 3 hours; the viewer's own channels stay
  {
    let reads = 0, gen = 1;
    const file = () => ({ok: true, json: async () => ({generated: gen, index: {kan: 'k'}, ch: {k: {n: 'Kan', p: [[gen, gen + 3600, 'P' + gen, '']]}}})});
    const realDate = Date;
    let now = realDate.now();
    const {ctx, provs} = context(async (u) => { reads++; return file(); }, {Date: Object.assign(function () {}, {now: () => now, UTC: Date.UTC})});
    vm.runInContext(rd('epg.js'), ctx);
    const E = provs.epg;
    ok(await E.ready() && reads === 1, 'the guide file is read');
    // (a programme of the coming hour: parseXmltv keeps 2 h ago .. 26 h ahead)
    const xt = (ms) => new realDate(ms).toISOString().replace(/[-:T]/g, '').slice(0, 14) + ' +0000';
    E.addText('<tv><channel id="mine"><display-name>My TV</display-name></channel><programme channel="mine" start="' + xt(now) + '" stop="' + xt(now + 3600000) + '"><title>X</title></programme></tv>');
    await E.ready();
    ok(reads === 1, 'not again within 3 hours');
    now += 3 * 3600000 + 1000; gen = 2;
    ok(await E.ready(), 'after 3 hours: still ready at once (the old guide serves)');
    await new Promise((r) => setTimeout(r, 10));
    ok(reads === 2, 'after 3 hours: read again in the background');
    ok(E.keyOf('kan') === 'k' && E.keyOf('My TV') === 'x:mine', 'the new file is in use, the viewer\'s own channel stayed');
    await E.ready();
    ok(reads === 2, 'one read per 3 hours');
  }
  const epgSrc = rd('epg.js');
  ok(/from = slot\(\); draw\(\);/.test(epgSrc) && !/from = first/.test(epgSrc), 'grid: "Now" is the half hour of the press');
  ok(/function nowLine\(\)/.test(epgSrc) && /setInterval\(\(\) => \{ if \(!wrap\.isConnected\) \{ clearInterval\(tick\)/.test(epgSrc), 'grid: the now line moves every minute and the timer ends with the grid');

  // ---- iptv.js: late guides and the minute set the cards' guide lines in place
  const ip = rd('iptv.js');
  ok(/function barsAgain\(g, epg\)/.test(ip) && /cardCh\.set\(el, c\)/.test(ip), 'iptv: cards know their channel');
  ok(/loadMore\(data\.guides\)\.then\(\(n\) => \{ if \(n && ctx\.current\(\) && g\.isConnected\) barsAgain\(g, epg\)/.test(ip), 'iptv: a late playlist guide does not redraw the list');
  ok(/ownLate\.then\(\(\) => \{ if \(ctx\.current\(\) && g\.isConnected\) barsAgain\(g, epg\)/.test(ip), 'iptv: the viewer\'s own guides set the lines when they come');

  // ---- radio.js: a mirror that never answers -> the next one
  {
    const asked = [];
    const hang = (u, o) => new Promise((res, rej) => { if (o && o.signal) o.signal.addEventListener('abort', () => rej(new Error('aborted'))); });
    const fetchR = (u, o) => { asked.push(u); return /\/\/de1\./.test(u) ? hang(u, o) : Promise.resolve({ok: true, json: async () => []}); };
    const fast = (f, ms) => setTimeout(f, Math.min(ms, 30));
    const {ctx, provs} = context(fetchR, {setTimeout: fast});
    vm.runInContext(rd('radio.js'), ctx);
    const R = provs.radio;
    const r = await R.stations({top: '1'});
    ok(Array.isArray(r.items) && asked.length === 2 && /\/\/all\./.test(asked[1]), 'radio: a hanging mirror is left after its time, the next one answers');
  }

  // ---- catalog.js
  const cat = rd('catalog.js');
  ok(/if \(shown\.has\(kind \+ ':' \+ it\.id\)\) continue;/.test(cat), 'catalogue: each title once in an endless list');
  ok(/\(a\.season_number === 0\) - \(b\.season_number === 0\)/.test(cat), 'catalogue: specials after the seasons');
  ok(/const back = at >= 0 \? \(can\(rows\[at\]\) \? rows\[at\] : rows\.slice\(0, at\)\.reverse\(\)\.find\(can\) \|\| rows\.slice\(at\)\.find\(can\)\) : null;/.test(cat), 'catalogue: the episode row keeps the focus when plots come (11.14.1: a not-aired row hands it to the nearest Play row)');
  ok(/if \(page > 1 && !fresh && page < pages && ctx\.current\(\)\) setTimeout\(/.test(cat), 'catalogue: a page of titles all shown already asks for the next one');
  ok(/catch \(e\) \{ bad = true; \}/.test(cat) && /if \(bad\) failed\(ctx\);/.test(cat), 'catalogue: a failed search shows the error, not "nothing found"');
  ok(!/\$\{by\[n\]\.length\} · /.test(cat), 'catalogue: key-less seasons: no dangling " · "');

  // ---- trailer.js: the original title when the viewer's language title finds nothing
  {
    const searched = [];
    const yt = {videos: async (q) => { searched.push(q); return /Inception/.test(q) ? [{id: 'AAAAAAAAAAA', title: 'Inception - Official Trailer', secs: 140}] : [{id: 'BBBBBBBBBBB', title: 'Inception Trailer', secs: 140}]; }};
    const G = {TN: {lang: () => 'he', hasTmdbKey: () => false, provider: async () => yt}};
    const s = vm.createContext({console, Promise, Map, setTimeout, clearTimeout});
    s.self = G; s.globalThis = G;
    vm.runInContext(rd('trailer.js').replace(/\}\)\(typeof self !== 'undefined' \? self : globalThis\);\s*$/, '})(self);'), s);
    const r = await G.TNTrailer.find({type: 'movie', title: 'התחלה', original: 'Inception', year: '2010'});
    ok(r && r.key === 'AAAAAAAAAAA' && searched.length === 2 && /^Inception 2010 trailer$/.test(searched[1]), 'trailer: found by the original title');
    const r2 = await G.TNTrailer.find({type: 'movie', title: 'Nothing', year: '2010'});
    ok(r2 === null, 'trailer: no original title, no second search');
  }

  // ES2019 in the files of this round
  for (const f of ['epg.js', 'iptv.js', 'radio.js', 'catalog.js', 'trailer.js', 'marks.js', 'websync.js']) {
    const src = rd(f).replace(/'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`/g, "''").replace(/\/\/.*$/gm, '');
    ok(!/\?\.[^\d]|\?\?|\|\|=|&&=/.test(src), f + ': ES2019');
  }
  console.log('CONTENT 11.8.0 OK (' + n + ' checks)');
  process.exit(0);   // 11.13.0: trailer.js's 60 s cache timer kept the process (and every web test run) waiting a minute
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
