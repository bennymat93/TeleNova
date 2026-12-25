'use strict';
// Every Telegram source is asked: web/tgsearch.js with a fake account of 1000 sources (600 of them archived) + 200
// private chats. The search over all chats answers with the newest hits only, so the wanted file of a quiet archived
// channel is found only when that channel itself is asked.   node src/qa/web/t_tgcover.js
const path = require('path'), fs = require('fs'), vm = require('vm');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
let bad = 0, n = 0;
const ok = (c, what) => { n++; if (!c) { bad++; console.log('FAIL', what); } };
class O { constructor(a) { Object.assign(this, a); this.className = this.constructor.name; } }
const mk = (name) => ({[name]: class extends O {}})[name];
const Api = {messages: {SearchGlobal: mk('SearchGlobal')}, channels: {JoinChannel: mk('JoinChannel')}, InputPeerEmpty: mk('InputPeerEmpty'), InputMessagesFilterEmpty: mk('E'),
  InputMessagesFilterVideo: mk('V'), InputMessagesFilterDocument: mk('D')};
const GB = 1024 ** 3;
const file = (id, name) => ({className: 'MessageMediaDocument', document: {className: 'Document', id, size: 2 * GB + id * 9e7, mimeType: 'video/x-matroska',
  attributes: [{className: 'DocumentAttributeFilename', fileName: name}, {className: 'DocumentAttributeVideo', duration: 7000, w: 1920, h: 1080}]}});
const msg = (ent, id, name) => ({className: 'Message', id, date: 1, message: '', peerId: ent.bot ? {userId: ent.id} : {channelId: ent.id}, media: file(ent.id * 1000 + id, name)});

const ents = [], dialogs = [];
for (let i = 0; i < 1000; i++) {
  const e = i % 10 === 9 ? {className: 'User', id: 5000 + i, bot: true, username: 'bot' + i + '_bot', firstName: 'Bot ' + i}
    : {className: i === 7 ? 'ChannelForbidden' : 'Channel', id: 5000 + i, title: i === 990 ? '한국 영화' : i === 991 ? 'סרטים מתורגמים' : 'Source ' + i, broadcast: i % 2 === 0, forum: i % 5 === 0};
  if (i === 7) delete e.broadcast;
  ents.push(e);
}
ents.forEach((e, i) => { dialogs.push({entity: e, archived: i >= 400}); if (i % 5 === 0) dialogs.push({entity: {className: 'User', id: 90000 + i, firstName: 'Person'}}); });
const worded = [], byWord = {}, perChat = new Map(), searches = [], written = [];
let floodAt = 300, dead = null, down = false, globalFail = false, globalLimits = [];
const client = {
  async invoke(req) {
    if (req.className === 'JoinChannel') { const e = {className: 'Channel', id: 7777, title: 'New one', broadcast: true}; ents.push(e); dialogs.unshift({entity: e}); return {chats: [e]}; }
    if (req.className !== 'SearchGlobal') return {};
    globalLimits.push(req.limit);
    if (globalFail) throw new Error('FLOOD_WAIT_9');
    // the newest hits: always the same busy channel, however many pages are read; 3 files in a page of 50 messages
    const from = req.offsetId || 100000, ms = [];
    for (let i = 1; i <= Math.min(50, req.limit); i++) ms.push(i % 17 ? {className: 'Message', id: from - i, peerId: {channelId: 5000}, message: 'talk'} : msg(ents[0], from - i, 'Other.Film.2001.mkv'));
    return {className: 'messages.MessagesSlice', nextRate: 5, messages: ms, chats: [ents[0]], users: []};
  },
  async getDialogs(o) { return dialogs.slice(0, o.limit); },
  async getInputEntity(x) { return x; },
  async getEntity(x) { const e = ents.find((y) => y.username === String(x)); if (e) return e; throw new Error('USERNAME_INVALID'); },
  async sendMessage(ent, o) { written.push(ent.username); return {id: 1}; },
  async getMessages(ent, o) {
    if (!o.search) return [];
    if (ent === 'me') return [];                 // 11.0.2: Saved Messages are searched by find() itself, not by the sweep
    if (down) throw new Error('Not connected');
    searches.push(ent.id);
    if (floodAt && searches.length === floodAt) { floodAt = 0; const e = new Error('A wait of 1 seconds is required'); e.seconds = 1; throw e; }
    if (ent.id === 5013) throw new Error('CHANNEL_PRIVATE');
    if (ent.id === 5014 && dead === null) { dead = 1; throw new Error('RPC_CALL_FAIL'); }        // answers the second time
    if (!perChat.has(ent.id)) perChat.set(ent.id, o.search);
    worded.push(o.search); (byWord[o.search] = byWord[o.search] || new Set()).add(ent.id);
    if (ent.id === 5990 && o.search === '기생충') return [msg(ent, 3, 'Parasite.2019.1080p.KOR.mkv')];
    if (ent.id === 5991) { (perChat.he = perChat.he || []).push(o.search); if (o.search === 'Parasite') return [msg(ent, 6, 'Parasite.2019.720p.HebSub.mkv')]; return []; }
    if (ent.id === 5777) return [msg(ent, 4, 'Parasite.2019.2160p.BluRay.mkv'), msg(ent, 5, 'Something.Else.2011.mkv')];
    return [];
  },
};
const provs = {}, store = {}, cfg = {}, events = [];
const TN = {
  i18n: {add(d) { if (d.he.drv_title) return; for (const l of ['he', 'en', 'ru']) for (const k of ['tgs_cov', 'tgs_cov_run', 'tgs_cov_wait', 'tgs_cov_skip', 'tgs_cov_no_access', 'tgs_cov_error', 'tgs_cov_bots']) ok(d[l][k], 'text ' + l + ' ' + k); }},
  t: (k, ...a) => k + (a.length ? ':' + a.join('/') : ''), lang: () => 'he', esc: String, registerPage() {}, registerProvider: (k, v) => { provs[k] = v; }, on() {}, emit: (k, v) => events.push([k, v]),
  load: async (name) => { vm.runInContext(fs.readFileSync(path.join(WEB, name + '.js'), 'utf8'), ctx); },
  provider: async (k) => provs[k] || null, tg: async () => ({client: async () => client, connected: () => true, hasSession: () => true}),
  settings: {synced: () => ({}), get: (k, d) => (k in cfg ? cfg[k] : d)}, get: (k, d) => (k in store ? store[k] : d), put: (k, v) => { store[k] = JSON.parse(JSON.stringify(v)); }, hasTmdbKey: () => false,
};
const ctx = vm.createContext({TN, console, URLSearchParams, setTimeout, clearTimeout, Promise, Map, Set, Buffer});
ctx.self = ctx; ctx.GramJS = {Api, helpers: {}};
vm.runInContext(fs.readFileSync(path.join(WEB, 'tgsearch.js'), 'utf8'), ctx);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const S = provs.tgsearch;
  if (S._cover) Object.assign(S._cover, {delay: 1, gap: 0, botGap: 0});
  const until = async (f) => { for (let i = 0; i < 800 && !f(); i++) await sleep(10); return f(); };
  const ended = () => { const c = S.coverage && S.coverage(); return c && (c.state === 'done' || c.state === 'stopped'); };
  const target = {kind: 'movie', aliases: ['Parasite', 'פרזיטים', '기생충'], year: 2019, runtime: 131};
  // 4 bots switched on, 3 fit into the first round; speed up the silent ones
  S.bots._speed = 400;
  for (const i of [9, 19, 29, 39]) S.bots.mark('bot' + i + '_bot', true, {username: 'bot' + i + '_bot', id: 5000 + i});
  const late = [];
  const first = await S.find(target, {onLate: (r, st) => late.push([r, st])});
  ok(!first.some((r) => /Parasite/.test(r.file)), 'the search over all chats alone does not reach the quiet sources');
  if (S.coverage) { await until(() => S.coverage().state === 'wait'); ok(S.coverage().state === 'wait', 'a flood wait pauses the sweep'); }
  await until(ended);
  const c = S.coverage ? S.coverage() : {why: {}};
  console.log(JSON.stringify(c));
  ok(perChat.size === 998, '998 of 1000 sources asked one by one (2 without access): ' + perChat.size);
  ok(c.total === 1000 && c.asked === 998 && c.left === 0 && c.state === 'done', 'asked N of M');
  ok(c.why.no_access === 2 && !c.why.error, 'the skipped ones with the reason; an error is tried again');
  ok(perChat.get(5990) === '기생충' && perChat.get(5777) === 'Parasite', 'a Korean channel is asked by the Korean name');
  ok(JSON.stringify(perChat.he) === JSON.stringify(['פרזיטים', 'Parasite', '기생충']), '11.0.1: a Hebrew channel with no hit under the Hebrew name is asked once more by the Latin name: ' + JSON.stringify(perChat.he));
  ok(['פרזיטים', 'Parasite', '기생충'].every((w) => byWord[w] && byWord[w].size === 998), '11.15.1: every source is asked under the name in every script: ' + Object.keys(byWord).map((w) => byWord[w].size));
  ok(late.some((x) => x[0] && x[0].some((r) => /HebSub/.test(r.file))), '11.0.1: the file found by the second wording joins the list');
  ok(![...perChat.keys()].some((id) => id >= 90000), 'private chats with people are not searched one by one');
  ok(new Set(written).size === 4, 'every bot that was switched on is written to, no other: ' + [...new Set(written)]);
  ok(c.bots_silent === 96, 'the bots that were not written to are counted: ' + c.bots_silent);
  const ev = events.filter((e) => e[0] === 'tgcover' && e[1].rows).pop();
  ok(ev && ev[1].rows.some((r) => /KOR/.test(r.file)) && ev[1].rows.some((r) => /2160p/.test(r.file)) && !ev[1].rows.some((r) => /Something/.test(r.file)), 'the late rows are ranked into the list');
  ok(late.length >= 3 && late[0][0].length && late[late.length - 1][0] === null && late[late.length - 1][1].asked === 998, 'onLate: the list again, then the end with the numbers');
  ok(S.coverText && /^tgs_cov:998\/1000/.test(S.coverText()), 'one line of text');
  if (!S.coverage) { console.log(`${n} checks, ${bad} failures`); process.exit(1); }
  // a source joined later: only that one is asked, at once
  searches.length = 0;
  await S.join('newone', false);
  await S.find(target); await until(ended);
  ok(searches.length === 3 && searches.every((x) => x === 7777) && S.coverage().asked === 999, 'the same search later asks only the new source: ' + searches.length);
  // resumable: a newer search stops the sweep, the earlier one is started again; offline does not mark sources as asked
  S._cover.gap = 1;
  const t2 = Object.assign({}, target, {year: 2018});
  await S.find(t2); await until(() => S.coverage().asked > 20);
  down = true; await until(ended);
  const part = S.coverage();
  ok(part.state === 'stopped' && part.stop === 'offline' && part.left > 0, 'no connection: stopped, the rest is left, not skipped ' + JSON.stringify(part));
  down = false; searches.length = 0; worded.length = 0; S._cover.gap = 0;
  await S.find(t2); await until(ended);
  ok(S.coverage().state === 'done' && worded.length < 3000 - 20, 'goes on from where it stopped: ' + worded.length);
  // free text
  perChat.clear();
  await S.free('Parasite'); await until(ended);
  ok(perChat.size === 999 && S.coverage().found >= 1, 'the free search asks every source too: ' + perChat.size);
  ok(globalLimits.every((x) => x === 50), 'whole pages of the global search: ' + [...new Set(globalLimits)]);
  // 11.15.1: a typed Hebrew name is searched under the title's other names too, and what the sweep finds reaches the search page
  TN.hasTmdbKey = () => true;
  TN.tmdb = async (p) => (/search\/multi/.test(p) ? {results: [{media_type: 'movie', id: 1, title: 'פרזיטים', original_title: '기생충'}]} : {title: 'פרזיטים', original_title: '기생충', release_date: '2019-05-30', translations: {translations: [{iso_639_1: 'en', data: {title: 'Parasite'}}]}});
  worded.length = 0;
  const lateItems = [];
  await S.search('פרזיטים', {onLate: (l) => lateItems.push(l)}); await until(ended);
  ok(['פרזיטים', 'Parasite', '기생충'].every((w) => worded.includes(w)), 'a typed name is searched in every language of the title: ' + [...new Set(worded)]);
  const lastItems = lateItems[lateItems.length - 1] || [];
  ok(['2160p', 'KOR', 'HebSub'].every((x) => lastItems.some((it) => it.title.includes(x) && typeof it.open === 'function')), 'the search page gets the files of the quiet sources: ' + lastItems.map((x) => x.title));
  TN.hasTmdbKey = () => false;
  // names the AI read out of the text ("did you mean"), and several chosen names: one sweep asks every chat for all of them
  worded.length = 0;
  await S.search('הסרט הקוריאני עם המרתף', {names: Promise.resolve(['Parasite']), onLate: () => {}}); await until(ended);
  const cnt = (w) => worded.filter((x) => x === w).length;
  ok(cnt('Parasite') >= 990 && cnt('הסרט הקוריאני עם המרתף') >= 990 && worded[0] === 'Parasite' && S.coverage().found >= 1, 'every chat is asked for the understood name first and for the typed words as well: ' + [cnt('Parasite'), cnt('הסרט הקוריאני עם המרתף'), S.coverage().found]);
  worded.length = 0;
  await S.search('Parasite | Memories'); await until(ended);
  ok(cnt('Parasite') >= 990 && cnt('Memories') >= 990, 'several chosen names: ' + [cnt('Parasite'), cnt('Memories')]);
  // 11.15.2: "what have I got": the number of files that carry the name, of that year
  ok(await S.have(['Other Film'], 2001) > 0 && await S.have(['Other Film'], 1990) === 0 && await S.have(['סרט אחר', 'Other Film'], 2001) > 0 && await S.have(['Missing Name'], 2001) === 0, 'which titles are in the account');
  globalFail = true;
  await S.find(Object.assign({}, target, {year: 2017}));
  ok(S.coverage().failed > 0, 'a refused global query is reported');
  // a film playing: the sweep waits
  ctx.document = {querySelectorAll: () => [{paused: false, muted: false, ended: false}]};
  await S.find(Object.assign({}, target, {year: 2016})); await sleep(60);
  ok(S.coverage().state === 'wait', 'the sweep waits while a film plays');
  cfg.tgsearch_cover = false;
  console.log(`${n} checks, ${bad} failures`);
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.log('CRASH', e); process.exit(1); });
