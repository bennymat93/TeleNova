'use strict';
// A fake Telegram account for web/archscan.js (Node test and browser test): every form, secrets in every field, flood
// waits, an unreadable chat. No network.
(function (G) {
  const HEX = 'deadbeef'.repeat(5);
  const SECRETS = ['Zorblax', 'Quennevil', 'qvxsecretchan', 'SecretBotName', 'zq7tokenvalue', '0549876543', '972549876543', '8412345678', 'privatehost-zx', 'ABCDinviteXYZ', 'סודיסודי', 'Секретович', HEX, 'owner.zz@mailhost', 'q9z'];
  const W = 'Zorblax Quennevil סודיסודי Секретович 0549876543';
  let id = 0;
  const M = (o) => Object.assign({className: 'Message', id: ++id, message: '', entities: [], date: 1}, o);
  const doc = (file, mime, size, o) => ({className: 'MessageMediaDocument', document: {className: 'Document', id: 1, size: {toString: () => String(size || 900e6)}, mimeType: mime || 'application/octet-stream',
    attributes: [].concat(file ? {className: 'DocumentAttributeFilename', fileName: file} : [], o || [])}});
  const VA = {className: 'DocumentAttributeVideo', duration: 5000, w: 1, h: 1};
  const V = (n) => doc((n || 'Zorblax') + '.2020.mkv', 'video/x-matroska', 9e8, VA);
  const btn = (...rows) => ({rows: rows.map((r) => ({buttons: r}))});
  const B = (className, o) => Object.assign({className, text: 'Zorblax 0549876543'}, o);
  const U = {post: 'https://t.me/qvxsecretchan/8412345678', start: 'https://t.me/SecretBotName?start=zq7tokenvalue', inv: 'https://t.me/+ABCDinviteXYZ'};
  const MAG = 'magnet:?xt=urn:btih:' + HEX + '&dn=Zorblax+Quennevil&tr=udp%3A%2F%2Fprivatehost-zx';
  const T = (s, o) => M(Object.assign({message: W + ' ' + s}, o));
  // [expected forms, message, support of the first form in a channel, in a bot]
  const CASES = [
    [['video'], () => M({message: W, media: V()}), 1, 1],
    [['video'], () => M({media: doc('', 'video/mp4', 9e8, VA)}), 1, 1],
    [['video'], () => M({media: doc('Zorblax.wmv', 'video/x-ms-wmv', 9e8, VA)}), 0.5, 0.5],
    [['oddname'], () => M({media: doc('Zorblax.mp4.q9z')}), 0, 0],
    [['oddname'], () => M({media: doc('Zorblax.q9z', 'video/mp4')}), 1, 1],
    [['video'], () => M({media: doc('Zorblax.m2ts')}), 1, 1],
    [['advert'], () => T('https://github.com/Quennevil/zapp'), 0, 0],
    [['advert'], () => T('', {replyMarkup: btn([B('KeyboardButtonWebView', {url: 'https://privatehost-zx.com/a'})])}), 0, 0],
    [[], () => M({media: doc('Zorblax.bin', 'application/octet-stream', 9e5)}), 0, 0],
    [['replykey'], () => M({message: 'Solve the captcha Zorblax', replyMarkup: btn([B('KeyboardButton')])}), 0, 0],
    [['oddname'], () => M({media: doc('Zorblax Quennevil')}), 0, 0],
    [['split'], () => M({media: doc('Zorblax.mkv.001')}), 0, 0],
    [['split'], () => M({media: V('Zorblax.part1')}), 0.5, 0.5],
    [['archive'], () => M({media: doc('Zorblax.zip', 'application/zip')}), 0, 0],
    [['archparts'], () => M({media: doc('Zorblax.part02.rar')}), 0, 0],
    [['archparts'], () => M({media: doc('Zorblax.7z.003')}), 0, 0],
    [['album', 'video'], () => M({media: V(), groupedId: 8412345678}), 0.5, 0.5],
    [['album', 'video'], () => M({message: W, media: V(), groupedId: 8412345678}), 1, 1],
    [['forward', 'video'], () => M({media: V(), fwdFrom: {fromName: 'Quennevil'}}), 1, 1],
    [['reply', 'video'], () => M({media: V(), replyTo: {replyToMsgId: 5}}), 0.5, 0.5],
    [['topic', 'video'], () => M({media: V(), replyTo: {replyToMsgId: 5, forumTopic: true}}), 1, 1],
    [['comments'], () => M({message: W, replies: {comments: true, replies: 7}}), 0, 0],
    [['textlink', 'post'], () => T(U.post), 0, 1],
    [['textlink', 'post'], () => T('t.me/c/8412345678/55 q'), 0, 1],
    [['hidden', 'deeplink'], () => T('Quennevil', {entities: [{className: 'MessageEntityTextUrl', offset: 0, length: 4, url: U.start}]}), 0, 1],
    [['urlbtn', 'deeplink'], () => T('', {replyMarkup: btn([B('KeyboardButtonUrl', {url: U.start})])}), 0, 1],
    [['callback'], () => T('', {replyMarkup: btn([B('KeyboardButtonCallback', {data: [1]}), B('KeyboardButtonCallback', {data: [2]})])}), 0, 1],
    [['invite', 'textlink'], () => T(U.inv), 0, 0.5],
    [['invite'], () => T('tg://join?invite=ABCDinviteXYZ'), 0, 0],
    [['chat'], () => T('https://t.me/qvxsecretchan'), 0, 0.5],
    [['webapp'], () => T('watch', {replyMarkup: btn([B('KeyboardButtonWebView', {url: 'https://privatehost-zx.com/a'})])}), 0, 0],
    [['webapp'], () => T('https://t.me/SecretBotName/zapp?startapp=zq7tokenvalue'), 0, 0],
    [['inline'], () => T('', {replyMarkup: btn([B('KeyboardButtonSwitchInline', {query: 'Zorblax'})])}), 0, 0],
    [['copytext', 'magnet'], () => T('', {replyMarkup: btn([B('KeyboardButtonCopy', {copyText: MAG})])}), 0, 0],
    [['replykey'], () => T('', {replyMarkup: btn([B('KeyboardButton')])}), 0, 0],
    [['botcmd'], () => T('/get_8412345678', {entities: [{className: 'MessageEntityBotCommand', offset: 0, length: 3}]}), 0, 0],
    [['mention'], () => T('@qvxsecretchan', {entities: [{className: 'MessageEntityMention', offset: 0, length: 3}]}), 0, 0],
    [['wrapped', 'textlink'], () => M({message: 'a ' + U.post, entities: [{className: 'MessageEntityBlockquote', offset: 2, length: U.post.length}]}), 0, 1],
    [['wrapped', 'hidden'], () => M({message: 'Zorblax', entities: [{className: 'MessageEntitySpoiler', offset: 0, length: 7}, {className: 'MessageEntityTextUrl', offset: 0, length: 7, url: U.start}]}), 0, 1],
    [['wrapped', 'hash'], () => M({message: HEX, entities: [{className: 'MessageEntityCode', offset: 0, length: 40}]}), 0, 0],
    [['picture'], () => M({message: W, media: {className: 'MessageMediaPhoto'}}), 0, 0],
    [['preview', 'web'], () => M({message: W, media: {className: 'MessageMediaWebPage', webpage: {url: 'https://privatehost-zx.com/Zorblax', title: 'Zorblax'}}}), 0, 0],
    [['shortener'], () => T('https://bit.ly/zq7tokenvalue'), 0, 0],
    [['drive'], () => T('https://drive.google.com/file/d/zq7tokenvalue/view?usp=8412345678'), 0, 0],
    [['drive'], () => T('https://mega.nz/file/zq7tokenvalue#Zorblax'), 0, 0],
    [['magnet'], () => T(MAG), 0, 0],
    [['hash'], () => T(HEX), 0, 0],
    [['torrent'], () => M({media: doc('Zorblax.torrent', 'application/x-bittorrent', 9000)}), 0, 0],
    [['m3u'], () => T('http://Quennevil:zq7tokenvalue@privatehost-zx.com:8080/live/Zorblax/index.m3u8?token=zq7tokenvalue'), 0, 0],
    [['direct'], () => T('https://privatehost-zx.com/Zorblax.2020.mkv'), 0, 0],
    [['telegraph'], () => T('https://telegra.ph/Zorblax-Quennevil-08-12'), 0, 0],
    [['vsite'], () => T('https://youtu.be/zq7tokenvalue'), 0, 0],
    [['web'], () => T('https://zorblax.privatehost-zx.com/Quennevil owner.zz@mailhost.com'), 0, 0],
    [['base64', 'post'], () => T(G.btoa(U.post)), 0, 0],
    [['obfus'], () => T('hxxps://privatehost-zx[.]com/q'), 0, 0],
    [['obfus'], () => T('t [dot] me / qvxsecretchan'), 0, 0],
    [['captcha', 'callback'], () => M({message: 'Solve the captcha Zorblax', replyMarkup: btn([B('KeyboardButtonCallback', {data: [1]})])}), 0, 0],
    [['joinreq', 'invite'], () => M({message: 'You must join Zorblax first', replyMarkup: btn([B('KeyboardButtonUrl', {url: U.inv})])}), 0, 0],
    [['contactreq'], () => T('', {replyMarkup: btn([B('KeyboardButtonRequestPhone')])}), 0, 0],
    [['pay'], () => T('', {replyMarkup: btn([B('KeyboardButtonBuy')])}), 0, 0],
    [['pay'], () => M({message: W, media: {className: 'MessageMediaPaidMedia'}}), 0, 0],
    [['unknown'], () => M({message: W, media: {className: 'MessageMediaStory'}}), 0, 0],
    [['unknown'], () => T('', {replyMarkup: btn([B('KeyboardButtonFuture')])}), 0, 0],
    [[], () => M({message: W}), 0, 0],
    [[], () => M({media: doc('', 'video/webm', 1e5, {className: 'DocumentAttributeSticker'})}), 0, 0],
    [[], () => M({media: doc('Zorblax.srt', 'application/x-subrip', 1e5)}), 0, 0],
  ];
  const all = () => CASES.map((c) => c[1]());
  // o: {sources, floodAt: [request numbers], floodSec, delay}
  function account(o) {
    const log = {history: [], other: [], dialogs: [], n: 0, cut: false}, chats = [];
    for (let i = 0; i < (o.sources || 12); i++) {
      const k = i % 4 === 3 ? 'bot' : i % 4 === 2 ? 'group' : 'channel';
      const e = k === 'bot' ? {className: 'User', bot: true, id: 8412345678 + i, firstName: 'Zorblax', username: 'SecretBotName'} : {className: 'Channel', broadcast: k === 'channel', id: 8412345678 + i, title: 'Quennevil ' + i, username: 'qvxsecretchan'};
      const size = i % 5 === 0 ? 30 : i % 5 === 1 ? 120 : 1000, ms = size > 30 ? all() : [];
      while (ms.length < size) ms.push(M({message: W + ms.length, media: ms.length % 2 ? V() : undefined}));
      if (size > 150) ms.push(...all());            // also at the old end
      chats.push({entity: e, ms, bad: i === 4});
    }
    const c = {
      getDialogs: async (q) => { log.dialogs.push(q); return chats.concat({entity: {className: 'User', id: 1, firstName: 'Quennevil'}}); },
      invoke: async (r) => {
        if (r.kind !== 'GetHistory') { log.other.push(r.kind); throw new Error('NOT_ALLOWED_HERE'); }
        log.n++;
        if (log.cut) throw new Error('TG_OFFLINE');
        if ((o.floodAt || []).indexOf(log.n) >= 0) { const e = new Error('A wait'); e.errorMessage = 'FLOOD'; e.seconds = o.floodSec || 3; log.flooded = (log.flooded || 0) + 1; throw e; }
        const ch = chats.find((x) => x.entity === r.peer);
        log.history.push([chats.indexOf(ch), r.addOffset, r.limit]);
        if (o.delay) await new Promise((done) => setTimeout(done, o.delay));
        if (ch.bad) { const e = new Error('x'); e.errorMessage = 'CHANNEL_PRIVATE'; throw e; }
        return {className: 'messages.ChannelMessages', count: ch.ms.length, messages: ch.ms.slice(r.addOffset, r.addOffset + r.limit)};
      },
    };
    ['sendMessage', 'getMessages', 'markAsRead', 'downloadMedia', 'getEntity', 'getInputEntity'].forEach((n) => { c[n] = () => { log.other.push(n); throw new Error('NOT_ALLOWED_HERE'); }; });
    const Api = {messages: {GetHistory: function (x) { Object.assign(this, x, {kind: 'GetHistory'}); }}};
    return {c, Api, log, chats};
  }
  const api = {SECRETS, CASES, account};
  if (typeof module === 'object' && module.exports) module.exports = api; else G.ArchFake = api;
})(typeof self !== 'undefined' ? self : globalThis);
