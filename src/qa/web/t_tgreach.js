'use strict';
// 11.0.2: Telegram link search reach - every name, the episode / year forms, Saved Messages, flood waits waited out or
// counted as skipped (never dropped silently), the same file in many chats = one row, a resuming session is awaited.
//   node src/qa/web/t_tgreach.js
const path = require('path'), fs = require('fs'), vm = require('vm');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
let bad = 0, n = 0;
const ok = (c, what) => { n++; if (!c) { bad++; console.log('FAIL', what); } };
class O { constructor(a) { Object.assign(this, a); this.className = this.constructor.name; } }
const mk = (name) => ({[name]: class extends O {}})[name];
const Api = {messages: {SearchGlobal: mk('SearchGlobal')}, channels: {}, contacts: {}, account: {}, folders: {}};
for (const k of ['InputPeerEmpty', 'InputMessagesFilterEmpty', 'InputMessagesFilterVideo', 'InputMessagesFilterDocument']) Api[k] = mk(k);
const GB = 1024 ** 3;
const doc = (id, file, dur) => ({className: 'Document', id, size: {toString: () => String(2 * GB)}, mimeType: 'video/x-matroska',
  attributes: [{className: 'DocumentAttributeFilename', fileName: file}, {className: 'DocumentAttributeVideo', duration: dur, w: 1920, h: 1080}]});
const msg = (ch, id, d) => ({className: 'Message', id, date: 1700000000, message: '', peerId: {channelId: ch}, media: {className: 'MessageMediaDocument', document: d}});
const chats = [{className: 'Channel', id: 11, title: 'A', broadcast: true}, {className: 'Channel', id: 22, title: 'B', broadcast: true}];
const asked = [], savedAsked = [];
let floodMode = '';
const client = {
  async invoke(req) {
    asked.push(req.q);
    if (floodMode === 'short' && asked.filter((q) => q === req.q).length === 1) { const e = new Error('FLOOD_WAIT_1'); e.errorMessage = 'FLOOD_WAIT_1'; throw e; }
    if (floodMode === 'long') { const e = new Error('FLOOD_WAIT_300'); e.errorMessage = 'FLOOD_WAIT_300'; throw e; }
    // the same file (doc id 7) forwarded to two chats
    return {className: 'messages.Messages', messages: [msg(11, 1, doc(7, 'Dark.S01E02.1080p.WEB.mkv', 3000)), msg(22, 9, doc(7, 'Dark.S01E02.1080p.WEB.mkv', 3000))], chats, users: []};
  },
  async getMessages(ent, o) {
    if (ent === 'me') { savedAsked.push(o.search); return [Object.assign(msg(0, 50, doc(8, 'Dark.S01E02.720p.HEB.mkv', 3000)), {peerId: {userId: 5}})]; }
    return [];
  },
  async getInputEntity(x) { return x; }, async getEntity() { return chats[0]; }, async getDialogs() { return []; },
};
let tgState = {ready: false, session: false};
const provs = {}, store = {};
const TN = {
  i18n: {add() {}}, t: (k) => k, lang: () => 'en', esc: (s) => String(s), registerPage() {}, registerProvider: (k, v) => { provs[k] = v; }, on() { return () => {}; },
  load: async (name) => { if (!provs[name]) vm.runInContext(fs.readFileSync(path.join(WEB, name + '.js'), 'utf8'), ctx); },
  provider: async (name) => provs[name] || null,
  tg: async () => ({client: async () => client, connected: () => false, hasSession: () => tgState.session, ready: tgState.ready, state: () => 'off'}),
  settings: {synced: () => ({content_lang: 2}), get: (k, d) => d, set() {}},
  get: (k, d) => (k in store ? store[k] : d), put: (k, v) => { store[k] = v; },
  store: {history: () => [], addSearch() {}}, addHistoryHandler() {}, hasTmdbKey: () => false,
};
const ctx = vm.createContext({TN, console, URLSearchParams, setTimeout, clearTimeout, Promise, Map, Set, Buffer});
ctx.self = ctx; ctx.GramJS = {Api, helpers: {}};
vm.runInContext(fs.readFileSync(path.join(WEB, 'tgsearch.js'), 'utf8'), ctx);
const S = provs.tgsearch;

(async () => {
  await S.libs();
  // ---- query plan: all names (8), every episode form
  const ep = {kind: 'episode', aliases: ['Dark', 'דארק', 'Тьма'], season: 1, episode: 2};
  const qs = S.planQueries(ep);
  for (const want of ['Dark S01E02', 'Dark 1x02', 'Dark Season 1 Episode 2', 'Dark S01', 'דארק עונה 1 פרק 2', 'Тьма сезон 1 серия 2']) ok(qs.includes(want), 'episode form ' + want + ' in ' + JSON.stringify(qs));
  ok(qs.length <= S._S.max_queries, 'queries capped');
  const names = ['a1', 'b2', 'c3', 'd4', 'e5', 'f6', 'g7', 'h8', 'i9'];
  const mq = S.planQueries({kind: 'movie', aliases: names, year: 2017});
  ok(names.slice(0, 8).every((x) => mq.includes(x)), '8 names searched: ' + JSON.stringify(mq));
  ok(!mq.includes('i9'), 'ninth name not searched');
  ok(mq.includes('a1 2017'), 'year form');
  // ---- targetFor keeps 8 alternative names
  const t = await S.targetFor({type: 'tv', title: 'Dark', alts: names, season: 1, episode: 2});
  ok(t.aliases.length === 8, 'targetFor 8 names');

  // ---- find: Saved Messages searched, same file in two chats = one row
  const rows = await S.find(ep, {refresh: true});
  ok(savedAsked.length > 0 && savedAsked.length <= S._S.saved_q, 'Saved Messages searched: ' + savedAsked.length);
  ok(rows.filter((r) => r.doc_id === '7').length === 1, 'same file id folded to one row');
  ok(rows.some((r) => r.doc_id === '8'), 'Saved Messages file found');
  ok(Array.isArray(rows.skipped) && rows.skipped.length === 0, 'nothing skipped: ' + JSON.stringify(rows.skipped));

  // ---- a short FLOOD_WAIT is waited out, nothing lost
  floodMode = 'short'; asked.length = 0;
  const r2 = await S.find({kind: 'movie', aliases: ['Dark'], year: 0}, {refresh: true});
  ok(r2.skipped.length === 0, 'short flood waited out: ' + JSON.stringify(r2.skipped));
  ok(asked.filter((q) => q === 'Dark').length === 2, 'query asked again after the wait');
  // ---- a long FLOOD_WAIT: counted as skipped with its reason
  floodMode = 'long';
  const r3 = await S.find({kind: 'movie', aliases: ['Dark2'], year: 0}, {refresh: true});
  ok(r3.skipped.some((x) => /^global:/.test(x.where) && x.why === 'flood_300'), 'long flood counted: ' + JSON.stringify(r3.skipped));
  // sources(): every query refused -> SKIP_FLOOD, not an empty answer
  tgState = {ready: true, session: true};
  let code = '';
  try { await provsSources()({title: 'Dark3', type: 'movie'}); } catch (e) { code = e.code; }
  ok(code === 'SKIP_FLOOD', 'sources says SKIP_FLOOD: ' + code);
  floodMode = '';

  // ---- signed-in session still resuming: awaited, not "not signed in"
  tgState = {ready: false, session: false};
  setTimeout(() => { tgState = {ready: true, session: true}; }, 900);
  const t0 = Date.now();
  const rs = await provsSources()({title: 'Dark', type: 'tv', season: 1, episode: 2}).catch((e) => e);
  ok(Array.isArray(rs) && Date.now() - t0 >= 800, 'resuming session awaited: ' + (rs && rs.code));
  // ---- really signed out: TG_NO_LOGIN after the short wait
  tgState = {ready: true, session: false};
  const no = await provsSources()({title: 'Dark', type: 'movie'}).catch((e) => e);
  ok(no && no.code === 'TG_NO_LOGIN', 'signed out says TG_NO_LOGIN');
  console.log(`${n} checks, ${bad} failures`);
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.log('FAIL crash', e); process.exit(1); });
function provsSources() { return (req) => provs.tgsearch.sources(req, {}); }
