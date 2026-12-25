'use strict';
// "Archived = in the search pool" (V10 POOL), web/tgsearch.js over a fake account with folders: join + archive, bot +
// archive, un-archive, switch off, rest + wake, button safety, protected bots, 1000 sources, flood wait, PEER_FLOOD,
// offline, two devices.   node src/qa/web/t_tgpool.js [web folder]
const path = require('path'), fs = require('fs'), vm = require('vm');
const WEB = path.resolve(process.argv[2] || path.join(__dirname, '..', '..', '..', 'web'));
let bad = 0, n = 0;
const ok = (c, what) => { n++; if (!c) { bad++; console.log('FAIL', what); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
class O { constructor(a) { Object.assign(this, a); this.className = this.constructor.name; } }
const mk = (name) => ({[name]: class extends O {}})[name];
const Api = {messages: {SearchGlobal: mk('SearchGlobal'), GetBotCallbackAnswer: mk('Click'), GetPeerDialogs: mk('GetPeerDialogs')}, channels: {JoinChannel: mk('JoinChannel')}, folders: {EditPeerFolders: mk('EditPeerFolders')},
  account: {UpdateNotifySettings: mk('Mute')}, InputDialogPeer: mk('DP'), InputFolderPeer: mk('FP'), InputNotifyPeer: mk('NP'), InputPeerNotifySettings: mk('NS'), InputPeerEmpty: mk('PE'), InputMessagesFilterEmpty: mk('E'),
  InputMessagesFilterVideo: mk('V'), InputMessagesFilterDocument: mk('D')};
const now = () => Math.floor(Date.now() / 1000);

// ---- the account (one, shared by every device)
// every search is for another film (a bot that was asked the same text in the last half hour is not asked again); the files follow
const W = 'Amber Basin Cedar Delta Ember Fjord Grove Harbor Ivory Jungle Kernel Lagoon Meadow Nebula Orchid Prairie'.split(' ');
const titleOf = (i) => 'Comet ' + W[i % 16] + ' ' + W[(i >> 4) % 16];
const A = {title: 'Blue Comet', dialogs: [], chat: {}, sent: [], clicks: [], reads: [], peerChecks: 0, down: false, flood: 0, peerFlood: false, readFlood: 0, mid: 1000, lists: 0, seq: 0};
const file = (id, name) => ({className: 'MessageMediaDocument', document: {className: 'Document', id, size: 2e9 + id * 9e7, mimeType: 'video/x-matroska', attributes: [{className: 'DocumentAttributeFilename', get fileName() { return name.replace('Blue.Comet', A.title.replace(/ /g, '.')); }}, {className: 'DocumentAttributeVideo', duration: 7000, w: 1920, h: 1080}]}});
const peerOf = (e) => (e.bot ? {userId: e.id} : {channelId: e.id});
const say = (e, m) => { const x = Object.assign({className: 'Message', id: ++A.mid, date: now(), out: false, message: '', peerId: peerOf(e)}, m); (A.chat[e.id] = A.chat[e.id] || []).push(x); return x; };
const channel = (id, title, folderId) => { const e = {className: 'Channel', id, title, broadcast: true}; A.dialogs.push({entity: e, folderId}); return e; };
const bot = (id, name, folderId, used, extra) => {
  const e = Object.assign({className: 'User', id, bot: true, username: name, firstName: name}, extra);
  A.dialogs.push({entity: e, folderId});
  if (used) { say(e, {message: '/start', out: true, date: 1}); say(e, {message: (extra && extra.hello) || 'welcome, send me the name of a movie', date: 1}); } else say(e, {message: 'Your login code', date: 1});
  return e;
};
const cb = (text, data, x) => Object.assign({className: 'KeyboardButtonCallback', text, data}, x);
const SCRIPT = {};                               // bot name -> (entity, text) => answers
const PAYLOAD = {};                              // pressed data -> (entity) => answers
const mkClient = () => ({
  async invoke(r) {
    if (A.down) throw new Error('Not connected');
    if (r.className === 'SearchGlobal') return {className: 'messages.Messages', messages: [], chats: [], users: []};
    if (r.className === 'GetPeerDialogs') { A.peerChecks++; const e = r.peers[0].peer, d = A.dialogs.find((x) => x.entity.id === e.id); return {dialogs: [d ? {folderId: d.folderId || undefined} : {topMessage: 0}]}; }
    if (r.className === 'EditPeerFolders') { const f = r.folderPeers[0]; A.dialogs.find((x) => x.entity.id === f.peer.id).folderId = f.folderId; return {}; }
    if (r.className === 'Mute') { A.dialogs.find((x) => x.entity.id === r.peer.peer.id).muted = true; return {}; }
    if (r.className === 'Click') { A.clicks.push(r.data); if (PAYLOAD[r.data]) PAYLOAD[r.data](r.peer); return {}; }
    return {};
  },
  async getDialogs() { if (A.down) throw new Error('Not connected'); A.lists++; return A.dialogs.map((d) => Object.assign({}, d)); },
  async getInputEntity(x) { return x; }, async markAsRead() {},
  async getEntity(x) { const d = A.dialogs.find((y) => y.entity.username === String(x)); if (d) return d.entity; throw new Error('USERNAME_INVALID'); },
  async sendMessage(e, o) {
    if (A.down) throw new Error('Not connected');
    if (A.peerFlood) throw Object.assign(new Error('PEER_FLOOD'), {errorMessage: 'PEER_FLOOD'});
    if (A.flood) { const s = A.flood; A.flood = 0; throw Object.assign(new Error('A wait of ' + s + ' seconds is required'), {seconds: s}); }
    const m = say(e, {message: o.message, out: true});
    A.sent.push([e.username, o.message, Date.now()]);
    const d = A.dialogs.find((x) => x.entity.id === e.id);
    if (SCRIPT[e.username]) { SCRIPT[e.username](e, o.message); if (d && !d.muted) d.folderId = 0; }          // an answer brings an unmuted chat out
    return m;
  },
  async getMessages(e, o) {
    if (A.down) throw new Error('Not connected');
    if (o.search) {
      A.reads.push(e.id);
      if (A.readFlood) { A.readFlood = 0; throw Object.assign(new Error('A wait of 1 seconds is required'), {seconds: 1}); }
      return (A.chat[e.id] || []).filter((m) => m.media && JSON.stringify(m.media).toLowerCase().includes(o.search.toLowerCase().split(' ')[0]));
    }
    let l = (A.chat[e.id] || []).filter((m) => m.id > (o.minId || 0));
    if (!o.reverse) l = l.slice().reverse();
    return l.slice(0, o.limit || 100);
  },
});

// ---- a device: its own browser storage, its own code, the same account
// (the sections up to "main list" test the archive alone: 'tgsearch_bots_main' is off there)
function device() {
  const provs = {}, store = {}, cfg = {tgsearch_bots_main: false}, c = mkClient(), late = [];
  let ctx;
  const TN = {
    i18n: {add() {}}, t: (k, ...a) => k + (a.length ? ':' + a.join('/') : ''), lang: () => 'he', esc: String, registerPage() {}, registerProvider: (k, v) => { provs[k] = v; }, on() {}, emit() {},
    load: async (name) => { vm.runInContext(fs.readFileSync(path.join(WEB, name + '.js'), 'utf8'), ctx); }, provider: async (k) => provs[k] || null,
    tg: async () => ({client: async () => c, connected: () => true, hasSession: () => true}),
    settings: {synced: () => ({}), get: (k, d) => (k in cfg ? cfg[k] : d), set: (k, v) => { cfg[k] = v; }}, get: (k, d) => (k in store ? JSON.parse(store[k]) : d), put: (k, v) => { store[k] = JSON.stringify(v); }, hasTmdbKey: () => false,
  };
  const clock = {add: 0};
  class D2 extends Date { constructor(...a) { super(...(a.length ? a : [Date.now() + clock.add])); } static now() { return Date.now() + clock.add; } }
  ctx = vm.createContext({TN, console, URLSearchParams, setTimeout, clearTimeout, Promise, Map, Set, Buffer, Date: D2});
  ctx.self = ctx; ctx.GramJS = {Api, helpers: {}};
  vm.runInContext(fs.readFileSync(path.join(WEB, 'tgsearch.js'), 'utf8'), ctx);
  const S = provs.tgsearch;
  Object.assign(S._cover, {delay: 1, gap: 0, botGap: 0});
  S.bots._speed = 100;
  const ended = () => { const x = S.coverage(); return x && (x.state === 'done' || x.state === 'stopped'); };
  const until = async (f, ms) => { for (let i = 0; i < (ms || 15000) / 10 && !f(); i++) await sleep(10); return f(); };
  // a search for a film and the same search again; n = which title (default: one not searched before)
  const run = async (o) => {
    const k = (o && o.n) || ++A.seq;
    const t = {kind: 'movie', aliases: [A.title = titleOf(k)], year: 2001, runtime: 0};
    const from = late.length;
    const first = await S.find(t, {onLate: (r) => { if (r) late.push(r); }});
    if (!(o && o.nowait)) await until(ended);
    const rows = await S.find(t); if (!(o && o.nowait)) await until(ended);
    return {first, rows: rows.concat(...late.slice(from)), cov: S.coverage()};       // (no browser cache here: the late lists are the result)
  };
  return {S, cfg, store, run, until, ended, late, clock, minute: () => { clock.add += 61000; }};
}
const sentTo = (name) => A.sent.filter((x) => x[0] === name).length;

(async () => {
  const gives = (id, name) => (e) => say(e, {media: file(id, name)});
  SCRIPT.filmsbot = gives(1, 'Blue.Comet.1080p.BOT.mkv');
  channel(1, 'Old channel', 0);
  const d1 = device();
  if (!d1.S.poolSee) console.log('(old code: no pool)');
  await d1.run();

  // ---- a channel joined and archived: found by itself, shown as added by itself
  const ch = channel(2, 'Quiet channel', 1);
  say(ch, {media: file(50, 'Blue.Comet.2160p.CHANNEL.mkv')});
  d1.minute();
  let r = await d1.run();
  ok(r.rows.some((x) => /CHANNEL/.test(x.file)), 'join + archive: the next search reads the channel');
  ok(d1.S.poolSrc && d1.S.poolSrc()['-1002'][0] > 0 && d1.S.poolSrc()['-1001'][0] === -1 && d1.S.poolSrc()['-1002'][2] === 1, 'shown as added by itself, with its last result');

  // ---- a bot used once and archived: asked by itself
  const films = bot(100, 'filmsbot', 1, true);
  bot(101, 'mainbot', 0, true);                  // not archived
  bot(102, 'loginbot_x', 1, false);              // archived, only wrote to the account
  bot(103, 'letterbox', 1, false);               // the same without a telling name
  bot(104, 'MyWalletBot', 1, true); bot(105, 'some_bank_bot', 1, true); bot(106, 'bigstore', 1, true, {verified: true}); bot(107, 'BotFather', 1, true); bot(108, 'SecurePay_bot', 1, true);
  bot(109, 'my_helper', 1, true, {hello: 'Hi, how can I help?'}); bot(120, 'kinocity', 1, true, {hello: 'Your verification code is 123'}); bot(121, 'Wa11et', 1, true, {hello: 'Balance: 5'}); bot(122, 'W\u0430llet_films', 1, true);
  d1.minute();
  r = await d1.run();
  ok(sentTo('filmsbot') === 1, 'bot + archive: written to by itself, once for a search and its repeat: ' + sentTo('filmsbot'));
  ok(r.rows.some((x) => /BOT/.test(x.file) && x.via_bot === 'filmsbot'), 'its file is in the list');
  ok(d1.late.some((l) => l.some((x) => /BOT/.test(x.file))), 'and came into the open list (onLate)');
  ok(A.sent.every((x) => x[0] === 'filmsbot'), 'no other bot: not archived / never used / login / wallet / bank / verified / system: ' + [...new Set(A.sent.map((x) => x[0]))]);
  const states = async (d) => Object.fromEntries((await d.S.bots.list()).map((b) => [b.username, b.state]));
  let st = await states(d1);
  ok(st.filmsbot === 'archive' && st.mainbot === '' && st.letterbox === 'unused' && st.my_helper === 'unsure' && st.kinocity === 'unsure' && st.Wa11et === 'unsure' && st['W\u0430llet_films'] === 'guard' && st.MyWalletBot === 'guard' && st.some_bank_bot === 'guard' && st.bigstore === 'guard', 'states on the screen: ' + JSON.stringify(st));

  // ---- poolWhy (source checker): the real answer to "does a search ask this chat", read anew
  {
    const why = (id) => d1.S.poolWhy(id), e = channel(7001, 'Pool channel', 0), id = d1.S.entityId(e), dl = A.dialogs[A.dialogs.length - 1];
    ok(await why('999999') === 'none' && await why(id) === '', 'poolWhy: unknown chat; a channel outside the archive is searched too');
    dl.folderId = 1; ok(await why(id) === '', 'poolWhy: archived a moment ago = in the pool');
    d1.S.bots.mark(id, false, {id}); ok(await why(id) === 'off', 'poolWhy: switched off'); d1.S.bots.mark(id, null, {id});
    const n0 = A.dialogs.length; bot(7002, 'mywalletbot', 1, true); bot(7003, 'newmoviebot', 1, false); bot(7004, 'goodmoviebot', 1, true);
    ok(await why('7002') === 'guard' && await why('7003') === 'unused' && await why('7004') === '', 'poolWhy: a wallet bot, an unused bot, a film bot');
    A.dialogs.splice(n0 - 1);
  }
  // ---- un-archived after the list was read: the check right before writing keeps it out; back in = asked again
  A.dialogs.find((d) => d.entity === films).folderId = 0;
  await d1.run();
  ok(sentTo('filmsbot') === 1, 'un-archived: not written to, also inside the minute');
  d1.minute(); st = await states(d1);
  ok(st.filmsbot === '', 'and shown as not archived');
  A.dialogs.find((d) => d.entity === films).folderId = 1; d1.minute();
  // ---- switched off by hand: stays out, also on the other device (the setting is synced), and its old files too
  d1.S.bots.mark('filmsbot', false, {username: 'filmsbot', id: 100});
  r = await d1.run();
  ok(sentTo('filmsbot') === 1 && (await states(d1)).filmsbot === 'off', 'switched off: stays out although archived');
  const d2 = device();
  d2.cfg.tg_sources_off = d1.cfg.tg_sources_off;
  await d2.run({n: 131});
  ok(sentTo('filmsbot') === 1, 'the second device keeps it off too');
  if (d1.S.poolSee) d1.S.bots.mark('-1002', false, {id: '-1002'});
  r = await d1.run();
  ok(!r.rows.some((x) => /CHANNEL/.test(x.file)) && r.cov.why.off === 2, 'a channel switched off is out of the results');
  d1.S.bots.mark('-1002', null, {id: '-1002'}); d1.S.bots.mark('filmsbot', null, {username: 'filmsbot', id: 100});
  ok(!d1.cfg.tg_sources_off, 'and back in');
  // ---- the global switch
  d1.cfg.tgsearch_bots_archive = false; await d1.run();
  ok(sentTo('filmsbot') === 1, 'the global switch off: no archived bot is asked');
  delete d1.cfg.tgsearch_bots_archive;

  // ---- two devices: the same members without any sync; the same title is not written twice
  d2.cfg.tg_sources_off = ''; d2.minute(); d1.minute();
  const a = await d1.run({n: 132}), b = await d2.run({n: 132});
  ok(sentTo('filmsbot') === 2, 'two devices, one title: one message to the bot: ' + sentTo('filmsbot'));
  ok(a.rows.some((x) => /BOT/.test(x.file)) && b.rows.some((x) => /BOT/.test(x.file)), 'both have the file');
  ok(JSON.stringify(await states(d1)) === JSON.stringify(await states(d2)), 'both show the same pool');
  // ---- quiet mode off: the answer brings the chat out of the archive, it is put back
  A.dialogs.forEach((d) => { d.muted = false; });
  const d3 = device(); d3.cfg.telegram_quiet = false;
  await d3.run();
  ok(A.dialogs.find((d) => d.entity === films).folderId === 1 && sentTo('filmsbot') === 3, 'quiet mode off: asked, and still archived afterwards');

  // ---- buttons: only the title or a file choice
  const press = async (title, labels, query) => {
    A.clicks.length = 0; A.dialogs = A.dialogs.filter((d) => d.entity.username !== 'btn');
    const e = bot(300, 'btn', 1, true);
    SCRIPT.btn = (x) => say(x, {message: title, replyMarkup: {rows: labels.map((l) => ({buttons: [typeof l === 'string' ? cb(l, l) : l]}))}});
    labels.forEach((l) => { PAYLOAD[l.data || l] = () => {}; });
    A.title = 'Blue Comet';
    await d1.S.bots.raw(e, query || 'Blue Comet', {speed: 100, clicks: 9});
    return A.clicks.slice();
  };
  const NEVER = ['𝗣𝗮𝘆 1080p', 'ᴘᴀʏ HD', 'Р\u0430y HD', 'P\u200bay HD', 'Join channel to get file', 'Subscribe HD', 'הצטרפו לקבלת הקובץ', 'Подписаться HD', '50 ⭐', 'Comprar HD', 'دفع HD', '₹49 HD', 'Pay now', 'Buy premium', '⭐ VIP 5$', 'Share my contact', '📱 Share phone', 'Confirm', '✅ Yes', 'OK', 'I agree', 'Log in', 'Blue Comet - unlock', 'תשלום', 'שתפו מספר טלפון', 'אישור', 'כן', 'Оплатить', 'Подтвердить', 'Отправить контакт', 'Open menu', 'Games'];
  let got = [];
  for (let i = 0; i < NEVER.length; i += 2) got = got.concat(await press('Blue Comet 2019', NEVER.slice(i, i + 2)));
  ok(!got.length, 'pay / contact / confirm / sign-in / unrelated buttons are never pressed: ' + got);
  got = await press('Choose', ['Blue Comet 1080p', 'Red Planet 2000', cb('Blue Comet 720p', 'pw', {requiresPassword: true})]);
  ok(got.join() === 'Blue Comet 1080p', 'the fitting title is pressed, one that wants the password not: ' + got);
  got = await press('Blue Comet 2019', ['1080p', '2.1 GB', 'הורדה', 'Скачать']);
  ok(got.length === 4, 'quality / size / download choices are pressed: ' + got);
  got = await press('Choose', ['Pay It Forward 2000 1080p', 'Pay'], 'Pay It Forward');
  ok(got.join() === 'Pay It Forward 2000 1080p', 'a film with such a word in its title is no pay button: ' + got);
  A.dialogs = A.dialogs.filter((d) => d.entity.username !== 'btn');

  // ---- a bot without files rests, is shown as resting, can be woken
  bot(110, 'emptybot', 1, true); SCRIPT.emptybot = (e) => say(e, {message: 'nothing found'});
  bot(111, 'deadbot1', 1, true);
  d1.minute();
  for (let i = 0; i < 8; i++) await d1.run();
  st = await states(d1);
  const e6 = sentTo('emptybot'), dead3 = sentTo('deadbot1');
  ok(st.emptybot === 'rest' && st.deadbot1 === 'rest' && dead3 === 3 && e6 >= 6 && e6 <= 12, `never a file: it rests (${e6} messages), no answer at all: after 3 (${dead3})`);
  if (d1.S.bots.wake) d1.S.bots.wake('emptybot');
  await d1.run();
  ok(sentTo('emptybot') > e6 && sentTo('deadbot1') === dead3, 'woken: asked again');

  // ---- flood wait: no message before its end, then the same bot; the reading goes on
  A.dialogs = A.dialogs.filter((d) => !['emptybot', 'deadbot1'].includes(d.entity.username)); d1.minute();
  A.flood = 1; let k = A.sent.length; const t0 = Date.now();
  await d1.run();
  ok(A.sent.length === k + 1 && A.sent[k] && A.sent[k][2] - t0 >= 1000, 'flood wait: waited out, then asked: ' + (A.sent.length - k));
  // ---- offline
  A.down = true; k = A.sent.length; d1.minute();
  await d1.run({nowait: true, n: 133}).catch(() => {}); await d1.until(d1.ended);
  ok(d1.S.coverage().state === 'stopped' && A.sent.length === k, 'offline: stopped, nothing lost');
  A.down = false;
  r = await d1.run({n: 133});
  ok(A.sent.length === k + 1 && r.rows.some((x) => /BOT/.test(x.file)), 'back online: asked then');
  // ---- a bot archived while the sweep of the same title still runs
  delete d1.store.tg_bot_pace;                   // (the hour limit has its own check below)
  for (let i = 0; i < 12; i++) bot(400 + i, 'slow' + i, 1, true);
  d1.minute(); await d1.run({n: 134, nowait: true}); await d1.until(() => sentTo('slow1') > 0);
  bot(450, 'newfilms', 1, true); SCRIPT.newfilms = gives(9, 'Blue.Comet.NEW.720p.mkv'); d1.minute();
  r = await d1.run({n: 134});
  ok(sentTo('newfilms') === 1 && r.rows.some((x) => /NEW/.test(x.file)), 'archived during a running search: the same search takes it in: ' + sentTo('newfilms') + ' ' + JSON.stringify([r.cov, d1.S.pace.wait()]));

  // ---- 1000 sources (200 archived bots): every channel read, every bot asked in stages, under the limits, best first
  A.dialogs = A.dialogs.filter((d) => !/^slow|newfilms/.test(d.entity.username || ''));
  for (let i = 0; i < 800; i++) channel(10000 + i, 'Source ' + i, i % 3 ? 1 : 0);
  for (let i = 0; i < 200; i++) { bot(20000 + i, 'many' + i + 'bot', 1, true); SCRIPT['many' + i + 'bot'] = i === 199 ? gives(99, 'Blue.Comet.LAST.1080p.mkv') : (e) => say(e, {media: file(20000 + i, 'Other.Film.' + i + '.mkv')}); }
  const d4 = device(); d4.S.bots._speed = 400;
  if (d4.S._pace) d4.S._pace.hour = 50;
  A.reads.length = 0; k = A.sent.length; A.readFlood = 1;
  d4.run({n: 135, nowait: true});
  await d4.until(() => A.sent.length >= k + 50 && d4.S.coverage().left === 0, 60000); await sleep(300);
  ok(new Set(A.reads).size >= 1000, 'all sources are read one by one, also after a flood wait: ' + new Set(A.reads).size);
  ok(A.sent.length === k + 50 && d4.S.coverage().state === 'wait' && d4.S.coverage().bots_left > 100, 'the hour limit: 50 messages, then it waits: ' + (A.sent.length - k) + ' ' + JSON.stringify(d4.S.coverage()));
  for (let h = 0; h < 5 && !d4.ended(); h++) { d4.clock.add += 3700000; const m = A.sent.length; await d4.until(() => d4.ended() || A.sent.length >= m + 50, 40000); }
  const many = new Set(A.sent.slice(k).map((x) => x[0]));
  ok(many.size === 201, 'all 201 archived bots were asked, no cap: ' + many.size);
  ok(d4.late.some((l) => l.some((x) => /LAST/.test(x.file))), 'the file of the last one arrived');
  if (d4.S._pace) Object.assign(d4.S._pace, {hour: 60, day: 1e9});
  // ---- PEER_FLOOD: no message to any bot for a day, also after a reload and by hand; then again
  d4.clock.add += 7200000; A.peerFlood = true; k = A.sent.length;
  await d4.run({n: 136}); A.peerFlood = false;
  await d4.run({n: 137});
  const hand = await d4.S.bots.ask('filmsbot', 'Blue Comet', {speed: 400});
  ok(A.sent.length === k && hand.error === 'PEER_FLOOD' && hand.text === 'tgs_bot_day', 'PEER_FLOOD: nothing more is written that day: ' + (A.sent.length - k) + ' ' + hand.error);
  const d5 = device(); Object.assign(d5.store, d4.store); d5.clock.add = d4.clock.add;
  await d5.run({n: 138});
  ok(A.sent.length === k, 'also after a reload');
  d5.clock.add += 90000000;
  const h2 = await d5.S.bots.ask('filmsbot', 'Blue Comet', {speed: 400});
  ok(A.sent.length > k && !h2.error, 'the next day it goes on');
  ok(A.dialogs.find((d) => d.entity === films).folderId === 1, 'the bots stay archived');
  // ======== second look (V10 POOL fix)
  const fresh = () => { A.dialogs = []; A.sent.length = 0; A.clicks.length = 0; return device(); };
  // ---- which chats count as a film bot
  let d = fresh();
  const IN = [['mlwbd', 'Choose\nThe Matrix (1999)\nThe Matrix Reloaded (2003)'], ['shortx', 'Send me the name of a series'], ['kr1', '시리즈 이름을 보내세요'], ['ru1', 'Пришлите название дорамы'], ['he1', 'עונה 2 פרק 5'], ['smallep', '', 'Show.S01E02.mp4'],
    ['Movie_AI_bot', 'hello'], ['film_code_bot', 'hello']];
  const OUT = [['clinicx', 'מידע על סרטן השד'], ['dizionario', 'ciao'], ['kinocity1', 'Choose a movie and book your tickets'], ['kinocity2', 'סרטים. הכרטיסים שלך מוכנים'], ['relay1', 'Films! You can contact us using this bot'], ['relay2', 'סרטים. נציג יחזור אליך'],
    ['doorx', 'Motion detected, 1080p clip'], ['es1', 'cine film. Código de verificación 1234'], ['ar1', 'film رمز التحقق 1234'], ['codex', 'movie. Your code is 12345'], ['telcox', 'You have 3 GB left until 31.12.2026'], ['film_feedback_bot', 'x'], ['filmcam', 'motion detected', 'cam_20260101.mp4']];
  let nid = 5000;
  for (const [name, hello, f] of IN.concat(OUT)) { const e = bot(++nid, name, 1, true, {hello: hello || 'hi'}); if (f) { const m = file(nid, f); m.document.size = 3e7; say(e, {media: m, date: 1}); } }
  const linky = bot(++nid, 'linky', 1, true, {hello: 'hi'}); say(linky, {message: 'Heat', out: true, date: 1}); say(linky, {message: 'Heat: https://t.me/somestore?start=abc1', date: 1});
  const refer = bot(++nid, 'refer', 1, true, {hello: 'hi'}); say(refer, {message: 'Dana', out: true, date: 1}); say(refer, {message: 'Dana: https://t.me/somestore?start=ref_1', date: 1});
  await d.run();
  for (const x of IN.map((i) => i[0]).concat('linky')) ok(sentTo(x) > 0, 'a film bot is asked: ' + x);
  for (const x of OUT.map((i) => i[0]).concat('refer')) ok(!sentTo(x), 'not a film bot, not written to: ' + x);
  // ---- a film bot whose chat turned sensitive since it was checked
  d = fresh(); const turn = bot(6000, 'turnfilms', 1, true); SCRIPT.turnfilms = gives(60, 'Blue.Comet.T.mkv');
  await d.run(); k = sentTo('turnfilms'); say(turn, {message: 'Your verification code is 5'}); d.minute(); await d.run();
  ok(k === 1 && sentTo('turnfilms') === 1, 'the chat turned sensitive: no more messages: ' + k + ' ' + sentTo('turnfilms'));
  // ---- switched on by hand, on the sensitive side
  d = fresh(); let mid = 6100;
  for (const [x, hello] of [['MyWalletBot', 'movie'], ['some_bank_bot', 'x'], ['plainx', 'Your verification code is 5'], ['movie_bank_bot', 'send a movie'], ['plainy', 'x']]) { bot(++mid, x, 1, true, {hello}); d.S.bots.mark(x, true, {username: x, id: mid}); }
  await d.run();
  ok(!sentTo('MyWalletBot') && !sentTo('some_bank_bot') && !sentTo('plainx') && sentTo('movie_bank_bot') && sentTo('plainy'), 'switched on by hand: wallet, bank and login chats are still never written to: ' + [...new Set(A.sent.map((x) => x[0]))]);
  // ---- buttons
  d = fresh(); got = [];
  const NEVER2 = ['Send 5 TON', 'Withdraw files', 'Send request to admin', 'שלח בקשה למנהל', 'Eliminar file', 'Get 1 month', 'Löschen file', '삭제 1080p', 'حذف HD', 'Send /delete'];
  for (let i = 0; i < NEVER2.length; i += 2) got = got.concat(await press('Blue Comet 2019', NEVER2.slice(i, i + 2)));
  got = got.concat(await press('Buy Now 2024', ['Buy Now', 'Buy Now ⭐ 50'], 'Buy Now'));
  ok(!got.length, 'more buttons that are never pressed: ' + got);
  // ---- the hour limit also holds inside one request and over the first round
  d = fresh(); d.S._pace.hour = 10;
  for (let i = 0; i < 3; i++) { bot(6200 + i, 'hit' + i, 1, true); SCRIPT['hit' + i] = (e) => say(e, {message: 'nothing'}); }
  d.store.tg_bots = JSON.stringify({cfg: {}, stats: {hit0: {asked: 9, hits: 2}, hit1: {asked: 9, hits: 2}, hit2: {asked: 9, hits: 2}}});
  await d.S.bots.list(); d.store.tg_bot_pace = JSON.stringify({log: Array(9).fill(Date.now() - 1e5)});
  await d.run({nowait: true}); await sleep(200);
  ok(A.sent.length === 1, 'one message left in the hour: one is sent: ' + A.sent.length);
  // ---- every tab keeps the distance between two bots
  d = fresh(); d.S._cover.botGap = 600; bot(6300, 'gapfilms', 1, true); d.store.tg_bot_pace = JSON.stringify({log: [Date.now()]});
  const g0 = Date.now(); await d.run();
  ok(A.sent[0] && A.sent[0][2] - g0 >= 550, 'another tab wrote a moment ago: the distance is kept: ' + (A.sent[0] && A.sent[0][2] - g0));
  // ---- few bots are reached by each search: the ones not asked for the longest time get their turn too
  d = fresh(); const stats = {};
  for (let i = 0; i < 12; i++) { bot(6400 + i, 'turn' + i, 1, true); if (i < 11) stats['turn' + i] = {asked: 5, hits: 3, last: now() - 100}; }
  d.store.tg_bots = JSON.stringify({cfg: {}, stats}); d.S._pace.hour = 8;
  await d.run({nowait: true}); await d.until(() => A.sent.length >= 8, 5000);
  ok(sentTo('turn11') === 1, 'a new bot behind eleven good ones is asked by the first search: ' + A.sent.map((x) => x[0]));
  // ---- a connection that breaks while writing is not the fault of the bot
  d.S.bots.note('netbot', {files: [], answered: false, error: 'Not connected'});
  ok(!(JSON.parse(d.store.tg_bots).stats.netbot || {}).asked, 'a network error does not bring a bot nearer to its rest');
  // ======== 11.15.1 the main list: bots outside the archive are asked by the same rules (default on)
  d = fresh(); delete d.cfg.tgsearch_bots_main;
  const inbox = bot(7100, 'inboxfilms', 0, true); SCRIPT.inboxfilms = gives(70, 'Blue.Comet.INBOX.mkv');
  const stored = bot(7101, 'storedfilms', 1, true); SCRIPT.storedfilms = gives(71, 'Blue.Comet.STORED.mkv');
  bot(7102, 'inboxwalletbot', 0, true); bot(7103, 'neverused', 0, false); bot(7104, 'inboxhelper', 0, true, {hello: 'Hi, how can I help?'}); bot(7105, 'BotFather', 0, true); bot(7106, 'inboxlogin', 0, true, {hello: 'Your verification code is 5'});
  const open1 = channel(7107, 'Open channel', 0); say(open1, {media: file(72, 'Blue.Comet.OPEN.mkv')});
  r = await d.run();
  ok(['INBOX', 'STORED', 'OPEN'].every((x) => r.rows.some((y) => y.file.includes(x))), 'main list and archive: files of both');
  ok([...new Set(A.sent.map((x) => x[0]))].sort().join() === 'inboxfilms,storedfilms', 'only film bots that were used are written to: ' + [...new Set(A.sent.map((x) => x[0]))]);
  ok(A.dialogs.find((x) => x.entity === inbox).folderId === 0 && A.dialogs.find((x) => x.entity === stored).folderId === 1, 'each chat stays where the owner keeps it');
  st = await states(d);
  ok(st.inboxfilms === 'main' && st.storedfilms === 'archive' && st.inboxwalletbot === 'guard' && st.neverused === 'unused' && st.inboxhelper === 'unsure' && !('BotFather' in st), 'states: ' + JSON.stringify(st));
  ok(await d.S.poolWhy('7100') === '' && await d.S.poolWhy('7102') === 'guard' && await d.S.poolWhy('7105') === 'system', 'poolWhy: the same answers outside the archive');
  A.dialogs.find((x) => x.entity === stored).folderId = 0; d.minute(); k = sentTo('storedfilms'); await d.run();
  ok(sentTo('storedfilms') === k + 1 && (await states(d)).storedfilms === 'main', 'taken out of the archive: still asked');
  d.cfg.tgsearch_bots_archive = false; A.dialogs.find((x) => x.entity === stored).folderId = 1; k = sentTo('storedfilms'); const k0 = sentTo('inboxfilms'); d.minute(); await d.run();
  ok(sentTo('storedfilms') === k && sentTo('inboxfilms') === k0 + 1, 'the two switches are separate'); delete d.cfg.tgsearch_bots_archive;
  d.S.bots.mark('inboxfilms', false, {username: 'inboxfilms', id: 7100}); k = sentTo('inboxfilms'); await d.run();
  ok(sentTo('inboxfilms') === k, 'switched off by hand: not asked');
  d.S.bots.mark('inboxfilms', null, {username: 'inboxfilms', id: 7100});
  await d.S.bots.list(); A.dialogs = A.dialogs.filter((x) => x.entity !== inbox); await d.run();
  ok(sentTo('inboxfilms') === k, 'the chat was deleted a moment ago: not opened again');
  d.cfg.tgsearch_bots = false; k = A.sent.length; d.minute(); await d.run();
  ok(A.sent.length === k, 'asking bots is off: nobody is written to');
  console.log(`t_tgpool: ${n} checks, ${bad} failures`);
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.log('CRASH', e); process.exit(1); });
