'use strict';
// node src/qa/web/t_archscan.js [-v] - 9.5.1 web/archscan.js with the fake account (fixtures/archscan_fake.js):
// every form, its support against the real tgsearch.js, sampling, flood wait, pause / resume / cancel, no leak.
const fs = require('fs'), path = require('path'), vm = require('vm');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
const A = require(path.join(WEB, 'archscan.js')), F = require('./fixtures/archscan_fake.js');
let n = 0, fails = 0;
const ok = (c, m) => { n++; if (!c) { fails++; console.log('FAIL', m); } };
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), m + ' (got ' + JSON.stringify(a) + ', want ' + JSON.stringify(b) + ')');
// the real search module: tme / isVideoCand / noEngine are the app's own
const prov = {};
const box = {console, setTimeout, clearTimeout, URL, Promise, TN: {i18n: {add() {}}, t: (k) => k, on() {}, get: (k, d) => d, put() {}, settings: {get: (k, d) => d, synced: () => ({})},
  registerProvider: (k, v) => { prov[k] = v; }, addHistoryHandler() {}, addTitleAction() {}}};
box.self = box; box.window = box;
vm.runInNewContext(fs.readFileSync(path.join(WEB, 'tgsearch.js'), 'utf8'), box);
const S = prov.tgsearch;
ok(S && S.tme && S.isVideoCand && S.noEngine, 'tgsearch.js gives tme / isVideoCand / noEngine');
const leaks = (s) => F.SECRETS.filter((x) => String(s).toLowerCase().indexOf(x.toLowerCase()) >= 0);

// 1. every form, in a channel and in a bot
const seen = new Set();
F.CASES.forEach(([want, mk, ch, bt], i) => {
  for (const [kind, sup] of [['channel', ch], ['bot', bt]]) {
    const m = mk(), r = A.classify(m, {kind, S, album: m.groupedId ? 2 : 0}), got = Object.keys(r.hits);
    got.forEach((k) => seen.add(k));
    const tag = 'case ' + i + ' ' + kind + ' ' + JSON.stringify(want);
    if (!want.length) { eq(got, [], tag); continue; }
    ok(want.every((k) => got.indexOf(k) >= 0), tag + ' got ' + got);
    eq(r.hits[want[0]], sup, tag + ' support');
    ok(want[0] === 'unknown' || !('unknown' in r.hits), tag + ' is not unknown');
    ok(r.skel && !leaks(r.skel).length, tag + ' leaks ' + leaks(r.skel) + ': ' + r.skel);
  }
});
eq(A.FORMS.filter((k) => !seen.has(k)), [], 'every form has a case');
eq(A.FORMS.filter((k) => !A.EN[k]), [], 'every form has a name');
eq(A.classify(Object.assign(F.CASES[18][1](), {out: true}), {kind: 'bot', S}).hits, {}, 'what the viewer wrote to a bot is not counted');

// V10 FORMS switched on: what is followed then counts as supported, the rest does not
require(path.join(WEB, 'tgforms.js'));
{
  const K = globalThis.TNForms, plain = (m) => ({text: m.message || '', btns: ((m.replyMarkup && m.replyMarkup.rows) || []).flatMap((r) => r.buttons.map((b) => ({k: b.className === 'KeyboardButtonUrl' ? 'url' : 'x', t: '', u: b.url}))),
    ents: (m.entities || []).filter((e) => e.url).map((e) => ({t: 'text_url', s: '', u: e.url}))});
  const want = {comments: 1, telegraph: 1, deeplink: 0.5, post: 1, invite: 0, web: 0, magnet: 0, archive: 0.5, archparts: 0.5, split: 1}, got = {};
  for (const c of F.CASES) { const h = A.classify(c[1](), {kind: 'channel', S, F: K, plain}).hits; for (const k of Object.keys(want)) if (k in h) got[k] = Math.max(got[k] || 0, h[k]); }
  for (const k of Object.keys(want)) eq(got[k], want[k], 'with tg_forms: ' + k);
}

// 2. masking
eq(A.maskUrl('https://zz.drive.google.com/a/Film.mkv?id=5'), 'https://drive.google.com/w/w.mkv?w=9', 'a known host loses its sub-domain');
eq(A.maskUrl('https://evil-t.me/x'), 'https://host/w', 'a look-alike host is not t.me');
eq(A.maskUrl('http://user:pw@my.host:80/a'), 'http://host/w', 'user and password are dropped');
eq(A.maskName('My.Film.2020.mkv.001'), 'w+.9.mkv.9', 'file name');
ok(/^[\x20-\x7e]*$/.test(A.gate('שלום \u{1f600} ‏  Иван ١٢٣')) && !/[a-z]{2}/.test(A.gate('Moshe Cohen ה')), 'gate leaves plain signs only');
let rnd = 7, bad = '';
const R = () => (rnd = (rnd * 48271) % 2147483647) / 2147483647;
const bits = F.SECRETS.concat(['http://', 'https://t.me/', 't.me/', '?start=', '/', '.', ' ', '\n', '@', '=', '&', 'magnet:?dn=', 'tg://', '.mkv', '%20', '-', '_', '(', ')', '\u{1f600}']);
for (let i = 0; i < 20000 && !bad; i++) {
  let s = '';
  for (let j = 0; j < 8; j++) s += bits[Math.floor(R() * bits.length)];
  const m = {className: 'Message', message: s, entities: [{className: 'MessageEntityTextUrl', offset: 0, length: 3, url: s}], media: {document: {className: 'Document', size: 9e8, mimeType: '', attributes: [{className: 'DocumentAttributeFilename', fileName: s}]}},
    replyMarkup: {rows: [{buttons: [{className: 'KeyboardButtonUrl', url: s, text: s}]}]}};
  const k = A.classify(m, {kind: i % 2 ? 'bot' : 'channel', S}).skel;
  if (leaks(k).length) bad = JSON.stringify([s, k, leaks(k)]);
}
ok(!bad, 'random mixes of secrets never reach a skeleton ' + bad);

// 3. the scan on a virtual clock
function rig(o) {
  const acc = F.account(Object.assign({sources: 100}, o)), E = {t: 0, saved: null, acc, maxWait: 0};
  E.env = {ready: async () => ({c: acc.c, Api: acc.Api, S, big0: 0, line: (f) => f()}), load: () => (E.saved ? JSON.parse(E.saved) : null), save: (s) => { E.saved = JSON.stringify(s); },
    now: () => E.t, hidden: () => false, gap: 380, onChange: (j) => { E.maxWait = Math.max(E.maxWait, j.wait); if (E.hook) E.hook(j); },
    // the request time-out never fires here; the other waits move the clock
    sleep: (ms) => (ms >= 25000 ? new Promise(() => {}) : new Promise((r) => setImmediate(() => { E.t += ms; r(); })))};
  return E;
}
(async () => {
  const a = rig({floodAt: [7, 40], floodSec: 33}), ja = A.makeJob(a.env);
  await ja.run();
  const s = ja.st, rep = A.report(s, '9.5.1');
  eq([s.st, s.done.length, s.total, s.unread, s.src], ['done', 100, 100, 1, {channel: 49, group: 25, bot: 25}], 'all sources read, one private');
  eq(a.acc.log.dialogs, [{limit: 10000}], 'the whole chat list is asked: main list and archive');
  eq(a.acc.log.other, [], 'nothing but GetHistory is sent');
  const of = (i) => a.acc.log.history.filter((h) => h[0] === i).map((h) => [h[1], h[2]]), big = a.acc.chats[2].ms.length;
  eq(of(2), [[0, 50], [Math.floor(big / 2) - 25, 50], [big - 50, 50]], 'newest, middle, oldest of a long history');
  eq(of(1), [[0, 50], [50, 100]], 'a short history is read whole');
  eq(of(5), [[0, 50]], 'a very short one in one request');
  eq([a.acc.log.flooded, a.maxWait], [2, 34], 'flood waits are met and shown');
  ok(a.t >= 68000 + 200 * 380 && a.t < 300000, 'time');
  console.log('100 sources: ' + a.acc.log.n + ' requests, ' + Math.round(a.t / 1000) + ' s of waiting (68 of them flood); saved state ' + a.saved.length + ', report ' + rep.length + ' characters');
  ok(a.saved.length < 200000, 'saved state size');
  eq(leaks(a.saved), [], 'no secret in what is kept on the device');
  eq(leaks(rep), [], 'no secret in the report');
  ok(rep.length <= 12000 && rep.length > 4000 && /^[\x0a\x20-\x7e]*$/.test(rep), 'report length and signs');
  if (process.argv[2] === '-v') console.log(rep);
  // a state with many long shapes still gives at most 12,000 characters
  const fat = A.fresh();
  A.FORMS.forEach((k) => { fat.forms[k] = {n: 99999, ok: 0, src: 999, sk: Array.from({length: 12}, (x, i) => ['text: ' + 'w+ '.repeat(70) + i, 9999, 99])}; });
  const fr = A.report(fat, '9.5.1').length;
  ok(fr <= 12000 && fr > 11000, 'the cap of the report (' + fr + ')');

  // the page is closed in the middle: a new job from what was saved ends with the same counts
  const b = rig({}), full = A.makeJob(b.env);
  await full.run();
  const c = rig({}), j1 = A.makeJob(c.env);
  c.hook = (j) => { if (j.st.done.length === 37) c.frozen = c.frozen || c.saved; };
  await j1.run();
  c.saved = c.frozen; c.hook = null; c.acc.log.history.length = 0;
  const j2 = A.makeJob(c.env);
  eq([j2.st.st, j2.st.done.length], ['run', 37], 'the saved state says it was running');
  await j2.run();
  const strip = (st) => [st.src, st.unread, st.msgs, st.withForm, A.FORMS.map((k) => st.forms[k] && [st.forms[k].n, st.forms[k].src])];
  eq(strip(j2.st), strip(full.st), 'resumed scan = whole scan');
  ok(c.acc.log.history.length && c.acc.log.history.every((h) => h[0] >= 37), 'finished sources are not read again');

  // pause during a flood wait, resume, cancel
  const d = rig({floodAt: [5], floodSec: 600}), jd = A.makeJob(d.env);
  d.hook = (j) => { if (j.wait && j.wait < 590) j.pause(); };
  await jd.run();
  ok(jd.st.st === 'pause' && !jd.err && d.t < 60000, 'pause works inside a flood wait');
  d.hook = (j) => { if (j.st.done.length === 10) j.cancel(); };
  await jd.run();
  eq([jd.st.st, jd.st.done.length, jd.st.msgs], ['idle', 0, 0], 'cancel clears the counts');
  // a lost connection pauses; nothing is skipped
  const e = rig({}), je = A.makeJob(e.env);
  e.hook = (j) => { if (j.st.done.length === 3) e.acc.log.cut = true; };
  await je.run();
  eq([je.st.st, je.st.done.length, je.st.unread, je.err], ['pause', 3, 0, 'TG_OFFLINE'], 'offline pauses the scan');
  e.hook = null; e.acc.log.cut = false;
  await je.run();
  eq([je.st.st, je.st.done.length], ['done', 100], 'and it goes on afterwards');

  // 4. wiring
  const rd = (f) => fs.readFileSync(path.join(WEB, f), 'utf8'), src = rd('archscan.js');
  ok(/archscan: \{pages: \['archscan'\]/.test(rd('app.js')) && /'archscan\.js'/.test(rd('sw.js')) && /#\/archscan/.test(rd('telegram.js')), 'app.js, sw.js, telegram.js');
  ok(!/\(\?<[=!]/.test(src) && !/[\w)\]]\?\.[a-zA-Z_(\[]/.test(src) && !/ \?\? /.test(src), 'no syntax an old TV browser cannot parse');
  const tb = {TN: {registerPage() {}, i18n: {add: (x) => { tb.tx = x; }}}};
  tb.self = tb;
  vm.runInNewContext(src, tb);
  const ks = (l) => Object.keys(tb.tx[l]).filter((k) => tb.tx[l][k]).sort().join();
  ok(ks('he') === ks('en') && ks('ru') === ks('en') && ks('en').split('asc_f_').length === A.FORMS.length + 1, 'texts in he / en / ru for every form');
  console.log(fails ? fails + ' of ' + n + ' FAILED' : 'OK ' + n + ' checks');
  process.exit(fails ? 1 : 0);
})();
