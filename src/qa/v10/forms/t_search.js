'use strict';
// V10 FORMS in the app's own search: web/tgsearch.js + tgforms.js with a fake account, switch off and on.
// node src/qa/v10/forms/t_search.js
const path = require('path'), fs = require('fs'), vm = require('vm');
const WEB = path.join(__dirname, '..', '..', '..', '..', 'web');
let bad = 0, n = 0; const ok = (c, w) => { n++; if (!c) { bad++; console.log('FAIL', w); } };
class O { constructor(a) { Object.assign(this, a); this.className = this.constructor.name; } }
const mk = (k) => ({[k]: class extends O {}})[k];
const Api = {messages: {SearchGlobal: mk('SearchGlobal'), GetWebPage: mk('GetWebPage')}, InputPeerEmpty: mk('A'), InputMessagesFilterEmpty: mk('E'), InputMessagesFilterVideo: mk('V'), InputMessagesFilterDocument: mk('D')};
const doc = (id, name, dur, size, mime) => ({className: 'MessageMediaDocument', document: {className: 'Document', id, size: size || 9e8, mimeType: mime || 'video/mp4', attributes: [{className: 'DocumentAttributeFilename', fileName: name}].concat(dur ? [{className: 'DocumentAttributeVideo', duration: dur, w: 1280, h: 720}] : [])}});
const A = {className: 'Channel', id: 11, title: 'Index', broadcast: true}, B = {className: 'Channel', id: 22, title: 'Store', username: 'zstore', broadcast: true};
const M = (e, id, message, media, o) => Object.assign({className: 'Message', id, date: 5, message, media, peerId: {channelId: e.id}}, o);
const msgs = {
  11: [M(A, 5, 'Quorvex Nights 2020\nhttps://t.me/zstore/77', {className: 'MessageMediaPhoto', photo: {}}),
    M(A, 7, 'Quorvex Nights 2020\npart 1', doc(1, '83650172.mp4', 3500)), M(A, 8, 'Quorvex Nights 2020\npart 2', doc(2, '83650173.mp4', 3400)),
    M(A, 9, '', doc(3, 'Quorvex Nights 2020 1080p.mkv.001', 0, 1e9, 'application/octet-stream')), M(A, 10, '', doc(4, 'Quorvex Nights 2020 1080p.mkv.002', 0, 4e8 + 77, 'application/octet-stream')),
    M(A, 12, 'Quorvex Nights 2020 https://t.me/+Zinvite')],
  22: [M(B, 77, '', doc(5, '99887766.mp4', 6950))]};
const calls = [];
const client = {
  async invoke(r) { calls.push(r.className); return r.className === 'SearchGlobal' ? {className: 'messages.Messages', messages: [], chats: [], users: []} : {}; },
  async getDialogs() { return [{entity: A}]; }, async getInputEntity(x) { return x; },
  async getEntity(x) { if (!/^-?\d+$/.test(String(x))) calls.push('LOOK'); const e = [A, B].find((y) => y.username === String(x).replace('@', '') || '-100' + y.id === String(x)); if (e) return e; throw new Error('USERNAME_INVALID'); },
  async sendMessage() { calls.push('SEND'); return {id: 1}; },
  async getMessages(e, o) { const l = msgs[e.id] || []; return o.ids ? [].concat(o.ids).map((i) => l.find((m) => m.id === i)).filter(Boolean) : o.search ? l : []; },
};
const run = async (on) => {
  const provs = {}, store = {}, events = [];
  const TN = {i18n: {add() {}}, t: (k) => k, lang: () => 'en', on() {}, off() {}, emit: (k, v) => events.push([k, v]), registerProvider: (k, v) => { provs[k] = v; }, registerPage() {}, addHistoryHandler() {}, addTitleAction() {},
    load: async (f) => { vm.runInContext(fs.readFileSync(path.join(WEB, f + '.js'), 'utf8'), ctx); }, provider: async (k) => provs[k] || null, tg: async () => ({client: async () => client, connected: () => true, hasSession: () => true}),
    settings: {synced: () => ({}), get: (k, d) => (k === 'tg_forms' ? on : d)}, get: (k, d) => (k in store ? store[k] : d), put: (k, v) => { store[k] = JSON.parse(JSON.stringify(v)); }, hasTmdbKey: () => false};
  const ctx = vm.createContext({TN, console, URLSearchParams, setTimeout, clearTimeout, Promise, Map, Set, Buffer, Uint8Array, TextDecoder, AbortController, crypto: globalThis.crypto});
  ctx.self = ctx; ctx.GramJS = {Api, helpers: {}};
  for (const f of ['tgsearch', 'tgforms']) vm.runInContext(fs.readFileSync(path.join(WEB, f + '.js'), 'utf8'), ctx);
  // every file starts like an mkv, slice 2 does not; a byte says which file and where
  const open = async (r) => { const size = r.msg === 9 ? 1e9 : r.msg === 10 ? 4e8 + 77 : 9e8; return {size, readPart: async (i, s) => { const len = Math.max(0, Math.min(s, size - i * s)), b = new Uint8Array(len); for (let p = 0; p < len; p += 1) b[p] = (r.msg * 31 + i * s + p) % 251; if (!i && r.msg === 9) b.set([0x1a, 0x45, 0xdf, 0xa3]); if (!i && r.msg === 10) b.fill(1, 0, 4096); return b; }}; };
  provs.tgplay = {source: open, stats: () => ({streams: 0})};
  const S = provs.tgsearch; Object.assign(S._cover, {delay: 1, gap: 0, botGap: 0});
  const first = await S.find({kind: 'movie', aliases: ['Quorvex Nights'], year: 2020, runtime: 116});
  for (let i = 0; i < 500 && !/done|stopped/.test((S.coverage() || {}).state); i++) await new Promise((r) => setTimeout(r, 10));
  const ev = events.filter((e) => e[0] === 'tgcover' && e[1].rows).pop();
  return {rows: ev ? ev[1].rows : first, S, F: provs.tgforms, open};
};
(async () => {
  const off = await run(false);
  ok(!off.rows.length, 'switch off: nothing of this is found, as before: ' + off.rows.map((r) => r.file));
  const {rows, S, F, open} = await run(true);
  const seq = rows.find((r) => r.sequence), join = rows.find((r) => String(r.chat_id).startsWith('tgf:')), link = rows.find((r) => r.msg_id === 77);
  ok(seq && seq.sequence.map((x) => x.id).join() === '7,8' && seq.duration === 6900, 'two halves are one row');
  ok(link && /Quorvex/.test(link.file), 'the file behind the poster link, under its title');
  ok(join && join.size === 1400000077 && join.peer === 'tgf:join' && join.msg, 'the slices are one file');
  ok((S.leads() || []).some((x) => x.join.length), 'the invite link is kept for the viewer');
  ok(!calls.includes('SEND') && !calls.some((c) => /Join|Import/.test(c)), 'nothing was written or joined: ' + [...new Set(calls)]);
  ok(calls.filter((c) => c === 'LOOK').length === 1, 'one look-up for one name: ' + calls.filter((c) => c === 'LOOK').length);
  let last = ''; for (let i = 0; i < 40; i++) await F.io.get('name' + i, [1]).catch((e) => { last = e.why || ''; });
  await F.io.get('zstore', [77]);
  ok(last === 'limit' && calls.filter((c) => c === 'LOOK').length === 20, 'new names are asked for 20 an hour: ' + calls.filter((c) => c === 'LOOK').length);
  ok(!F.io.codeOk('login_abc') && !F.io.codeOk('ref_77') && F.io.codeOk('file_88'), 'a start code that signs in or invites is not sent');
  if (join) {
    const s = await F.source({peer: join.peer, msg: join.msg}, open), size = 524288, i = Math.floor(1e9 / size), b = await s.readPart(i, size), at = 1e9 - i * size;
    ok(b.length === size && b[at - 1] === (9 * 31 + 1e9 - 1) % 251 && b[at] === 1 && b[at + 5000] === (310 + 5000) % 251, 'a part across the cut holds both slices');
    const z = Math.floor((join.size - 1) / size); ok((await s.readPart(z, size)).length === join.size - z * size, 'the last part ends with the file');
  }
  console.log(`forms in the search: ${n} checks, ${bad} failures`); process.exit(bad ? 1 : 0);
})().catch((e) => { console.log('CRASH', e); process.exit(1); });
