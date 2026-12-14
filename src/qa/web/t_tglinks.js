'use strict';
// 11.0.2: Telegram link search also reads links written in messages (magnet -> info-hash row, direct video file,
// YouTube / Dailymotion / archive.org page), videos sent as plain files, Saved Messages with every query, and forum
// supergroups topic by topic.   node src/qa/web/t_tglinks.js
const path = require('path'), fs = require('fs'), vm = require('vm');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
let bad = 0, n = 0;
const ok = (c, what) => { n++; if (!c) { bad++; console.log('FAIL', what); } };
class O { constructor(a) { Object.assign(this, a); this.className = this.constructor.name; } }
const mk = (name) => ({[name]: class extends O {}})[name];
const Api = {messages: {SearchGlobal: mk('SearchGlobal')}, channels: {GetForumTopics: mk('GetForumTopics')}, contacts: {}, account: {}, folders: {}};
for (const k of ['InputPeerEmpty', 'InputMessagesFilterEmpty', 'InputMessagesFilterVideo', 'InputMessagesFilterDocument']) Api[k] = mk(k);
const HASH = 'c9e15763f722f23e98a29decdfae341b98d53056';
const txt = (ch, id, message, entities) => ({className: 'Message', id, date: 1700000000, message, entities: entities || [], peerId: {channelId: ch}});
const plainVid = {className: 'Message', id: 5, date: 1700000000, message: 'Inception 2010 1080p', peerId: {channelId: 33},
  media: {className: 'MessageMediaDocument', document: {className: 'Document', id: 99, size: 2e9, mimeType: 'application/octet-stream', attributes: [{className: 'DocumentAttributeVideo', duration: 8800, w: 1920, h: 1080}]}}};
const chats = [{className: 'Channel', id: 11, title: 'Links', broadcast: true}, {className: 'Channel', id: 33, title: 'Forum', megagroup: true, forum: true}];
const savedAsked = [], topicAsked = [];
let topicsListed = 0;
const client = {
  async invoke(req) {
    if (req.className === 'GetForumTopics') { topicsListed++; return {topics: [{className: 'ForumTopic', id: 7}, {className: 'ForumTopicDeleted', id: 8}], chats: []}; }
    const yt = 'Inception 2010 full movie https://www.youtube.com/watch?v=abcdefghijk';
    return {className: 'messages.Messages', chats, users: [], messages: [
      txt(11, 1, `Inception 2010 1080p BluRay\nmagnet:?xt=urn:btih:${HASH}&dn=Inception.2010.1080p.BluRay.mkv&tr=udp%3A%2F%2Ft.example%3A80`),
      txt(11, 2, 'Inception 2010 720p watch here', [{className: 'MessageEntityTextUrl', offset: 0, length: 9, url: 'https://cdn.example.org/v/Inception.2010.720p.WEB.mp4'}]),
      txt(11, 3, yt, [{className: 'MessageEntityUrl', offset: yt.indexOf('https'), length: 43}]),
      txt(11, 4, 'Inception 2010 https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz012345/view'),
      txt(11, 6, 'Some Other Film 1999 https://cdn.example.org/Other.Film.1999.mp4'),
      // the same magnet forwarded to a second message: one row
      txt(11, 7, `Inception (2010)\nmagnet:?xt=urn:btih:${HASH.toUpperCase()}`),
      plainVid]};
  },
  async getMessages(ent, o) {
    if (ent === 'me') { savedAsked.push(o.search); return []; }
    if (o.replyTo) { topicAsked.push([o.replyTo, o.search]); return [Object.assign({}, plainVid, {id: 40, message: 'Inception.2010.2160p.mkv'})]; }
    return [];
  },
  async getInputEntity(x) { return x; }, async getEntity() { return chats[0]; }, async getDialogs() { return []; },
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
  // ---- pure: the links of one message
  const lc = S.linkCands(txt(11, 1, `x\nmagnet:?xt=urn:btih:${HASH}&dn=A.mkv`));
  ok(lc.length === 1 && lc[0].link.kind === 'magnet' && lc[0].link.hash === HASH && lc[0].file === 'A.mkv', 'magnet in text: ' + JSON.stringify(lc));
  ok(S.linkCands(txt(11, 4, 'Film https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz012345/view')).length === 0, 'drive link left to driveCands');
  ok(S.linkCands(txt(11, 9, 'Film https://example.org/page.html')).length === 0, 'a plain web page is no row');
  const pv = S.toCand(plainVid);
  ok(pv && /\.mp4$/.test(pv.file) && S.isVideoCand(pv), 'video sent as a plain file gets a video name: ' + (pv && pv.file));

  const rows = await provs.tgsearch.sources({title: 'Inception', type: 'movie', year: 2010}, {});
  const mags = rows.filter((r) => r.hash === HASH);
  ok(mags.length === 1 && mags[0].status === 'torrent' && mags[0].url === '', 'one magnet info-hash row: ' + JSON.stringify(mags.map((r) => r.label)));
  ok(rows.some((r) => r.url === 'https://cdn.example.org/v/Inception.2010.720p.WEB.mp4' && r.status === 'direct'), 'hidden mp4 link row');
  ok(rows.some((r) => /youtube\.com\/watch\?v=abcdefghijk/.test(r.url || '')), 'YouTube page row');
  ok(!rows.some((r) => /Other\.Film/.test(r.url || '')), 'other title filtered by the matcher');
  ok(rows.some((r) => r.tg && r.tg.doc_id === '99'), 'plain-file video row');
  ok(savedAsked.length === S.planQueries({kind: 'movie', aliases: ['Inception'], year: 2010}).length, 'Saved Messages with every query: ' + savedAsked.length);
  ok(topicsListed === 1 && topicAsked.length >= 1 && topicAsked.every((x) => x[0] === 7), 'forum searched per topic (deleted skipped): ' + JSON.stringify(topicAsked));
  ok(rows.some((r) => r.tg && r.tg.msg_id === 40), 'forum topic hit in the list');
  ok(Array.isArray(rows.skipped) && rows.skipped.length === 0, 'nothing skipped: ' + JSON.stringify(rows.skipped));
  console.log(`${n} checks, ${bad} failures`);
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.log('FAIL crash', e); process.exit(1); });
