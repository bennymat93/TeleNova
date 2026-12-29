'use strict';
// 11.17.0: a chat with videos AND video documents (.mkv) is listed whole, page after page, whatever the mix; a channel read
// that broke off half way (lost connection) is not counted as a whole read (tgshelf.js).   node src/qa/web/t_tgchat1117.js
const path = require('path'), fs = require('fs'), vm = require('vm');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
let bad = 0, n = 0;
const ok = (c, what) => { n++; if (!c) { bad++; console.log('FAIL', what); } };
class O { constructor(a) { Object.assign(this, a); this.className = this.constructor.name; } }
const mk = (name) => ({[name]: class extends O {}})[name];
const Api = {messages: {SearchGlobal: mk('SearchGlobal')}, channels: {GetForumTopics: mk('GetForumTopics')}, contacts: {}, account: {}, folders: {}};
for (const k of ['InputPeerEmpty', 'InputMessagesFilterEmpty', 'InputMessagesFilterVideo', 'InputMessagesFilterDocument']) Api[k] = mk(k);
const chan = {className: 'Channel', id: 11, title: 'Mixed', broadcast: true};
// odd ids = videos, even ids = mkv documents down to 100, then only PDFs; one lone video at the bottom
const ALL = [];
for (let id = 400; id >= 1; id--) {
  const vid = id % 3 === 0 && id > 40 || id === 3, pdf = !vid && id <= 200;
  ALL.push({className: 'Message', id, date: 1700000000 + id, message: '', peerId: {channelId: 11}, kind: vid ? 'V' : 'D', media: {className: 'MessageMediaDocument', document: {className: 'Document', id: 1000 + id, size: 1e9,
    mimeType: vid ? 'video/mp4' : pdf ? 'application/pdf' : 'video/x-matroska', attributes: [{className: 'DocumentAttributeFilename', fileName: 'Show.S01E' + id + (vid ? '.mp4' : pdf ? '.pdf' : '.mkv')}].concat(vid ? [{className: 'DocumentAttributeVideo', duration: 3000, w: 1920, h: 1080}] : [])}}});
}
let failAt = 0, calls = 0;
const client = {
  async invoke() { return {}; },
  async getMessages(ent, o) {
    calls++;
    if (failAt && calls === failAt) throw new Error('connection lost');
    const f = o.filter && o.filter.className, k = /Video/.test(f || '') ? 'V' : /Document/.test(f || '') ? 'D' : f ? 'none' : '';
    return ALL.filter((m) => (!k || m.kind === k) && (!o.offsetId || m.id < o.offsetId) && m.id > (o.minId || 0)).slice(0, o.limit);
  },
  async getInputEntity(x) { return x; }, async getEntity() { return chan; }, async getDialogs() { return []; },
};
const provs = {}, store = {};
const TN = {
  i18n: {add() {}}, t: (k) => k, lang: () => 'en', esc: (s) => String(s), registerPage() {}, registerProvider: (k, v) => { provs[k] = v; }, on() { return () => {}; },
  load: async (name) => { if (!provs[name]) vm.runInContext(fs.readFileSync(path.join(WEB, name + '.js'), 'utf8'), ctx); },
  provider: async (name) => provs[name] || null,
  tg: async () => ({client: async () => client, connected: () => true, hasSession: () => true, ready: true, state: () => 'on'}),
  settings: {synced: () => ({content_lang: 2}), get: (k, d) => (k === 'tg_forms' ? false : d), set() {}},
  get: (k, d) => (k in store ? store[k] : d), put: (k, v) => { store[k] = v; },
  store: {history: () => [], addSearch() {}}, addHistoryHandler() {}, hasTmdbKey: () => false,
};
const ctx = vm.createContext({TN, console, URLSearchParams, setTimeout, clearTimeout, Promise, Map, Set, Buffer});
ctx.self = ctx; ctx.GramJS = {Api, helpers: {}};
vm.runInContext(fs.readFileSync(path.join(WEB, 'drives.js'), 'utf8'), ctx);
vm.runInContext(fs.readFileSync(path.join(WEB, 'tgsearch.js'), 'utf8'), ctx);
const S = provs.tgsearch;

(async () => {
  await S.libs();
  S.rememberEntities && S.rememberEntities([chan]);
  const want = ALL.filter((m) => !/pdf/.test(m.media.document.mimeType)).map((m) => m.id);
  const got = [];
  let o = 0, pages = 0;
  do { const r = await S.chatVideos('-10011', {offsetId: o, limit: 50}); got.push(...r.items.map((x) => x.msg_id)); ok(!r.next || !o || r.next < o, 'the pages go on'); o = r.next; pages++; } while (o && pages < 40);
  ok(got.length === new Set(got).size, 'nothing twice');
  const miss = want.filter((x) => !got.includes(x));
  ok(!miss.length, 'every video of the chat is listed; missing: ' + miss.length + ' ' + miss.slice(0, 8));
  ok(got.every((x, i) => !i || x < got[i - 1]), 'newest first through the pages');
  ok(pages < 12, 'pages: ' + pages);

  const src = fs.readFileSync(path.join(WEB, 'tgshelf.js'), 'utf8'), a = src.indexOf('  async function scanNow('), b = src.indexOf('  const candOf', a);
  const kept = {};
  const scanNow = new Function('idxGet', 'idxPut', 'PAGE', 'SCAN_MAX', 'rowOf', src.slice(a, b) + '; return scanNow;')(async (id) => kept[id], async (id, v) => { kept[id] = v; }, 100, 3000, (cd) => ({m: cd.msg_id}));
  const R = {Api, c: client, S: {floodRetry: (f) => f(), toCand: S.toCand, isVideoCand: S.isVideoCand}};
  calls = 0; failAt = 2;                        // the second page is lost
  const one = await scanNow(R, chan, 'x', {});
  ok(!one.done && one.rows.length > 0 && one.rows.length < want.length, 'a read that broke off is not a whole one: ' + one.done + ' ' + one.rows.length);
  failAt = 0;
  const two = await scanNow(R, chan, 'x', {});
  ok(two.done && two.rows.length === want.length, 'the next read brings the rest: ' + two.rows.length + ' of ' + want.length);
  console.log(bad ? bad + ' FAILED' : 't_tgchat1117 OK (' + n + ' checks)');
  process.exit(bad ? 1 : 0);
})();
