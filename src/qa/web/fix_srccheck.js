'use strict';
// A pretend Telegram account for the source checker's tests (Node: t_srccheck.js, browser: ../v10/gate_srccheck.mjs).
// No network, no real account. FakeTg(now) -> {c, Api, W}: W.log = every request that changes something
(function (root) {
  root.FakeTg = function (now) {
    const MB = 1048576, GB = 1024 * MB;
    class O { constructor(a) { Object.assign(this, a); this.className = this.constructor.name; } }
    const mk = (n) => ({[n]: class extends O {}})[n];
    const Api = {messages: {}, channels: {}, contacts: {}, account: {}, folders: {}, users: {}};
    for (const k of ['InputMessagesFilterVideo', 'InputMessagesFilterDocument', 'InputMessagesFilterMusic', 'InputNotifyPeer', 'InputPeerNotifySettings', 'InputFolderPeer', 'InputUserSelf', 'InputDialogPeer', 'InputDocumentFileLocation', 'InputPeerEmpty', 'InputMessagesFilterEmpty']) Api[k] = mk(k);
    for (const k of ['GetSearchCounters', 'CheckChatInvite', 'ImportChatInvite', 'GetPeerDialogs', 'GetFullChat', 'DeleteHistory', 'DeleteChatUser', 'SearchGlobal']) Api.messages[k] = mk(k);
    for (const k of ['GetFullChannel', 'JoinChannel', 'LeaveChannel']) Api.channels[k] = mk(k);
    Api.contacts.Search = mk('Search'); Api.account.UpdateNotifySettings = mk('UpdateNotifySettings'); Api.folders.EditPeerFolders = mk('EditPeerFolders'); Api.users.GetFullUser = mk('GetFullUser');
    const W = {log: [], calls: [], floodOnce: 0, joinError: '', muteFails: 0, ds: new Map(), ents: {}, media: {}, posts: {}, expect: {}};
    const ent = (id, username, title, x) => (W.ents[username || id] = Object.assign({className: 'Channel', id, username, title, broadcast: true, participantsCount: 1234, left: true}, x));
    const msg = (id, date, file, size, dur, docId) => ({className: 'Message', id, date, message: '', media: {className: 'MessageMediaDocument', document: {className: 'Document', id: docId, accessHash: 1, fileReference: [], dcId: 2, size, mimeType: 'video/x-matroska',
      attributes: [{className: 'DocumentAttributeFilename', fileName: file}, {className: 'DocumentAttributeVideo', duration: dur, w: 1920, h: 1080}]}}});
    // n files: every 10th is a copy of the one before it, every 50th a trailer, every 5th an episode; one document in 10 is gone
    function fill(e, n) {
      const l = [], x = W.expect[e.username] = {film: 0, series: 0, trailers: 0, dup: 0, filmU: 0};
      for (let i = 0; i < n; i++) {
        const date = now - i * 7200, dup = i % 10 === 9, j = dup ? i - 1 : i;
        let m;
        if (j % 50 === 7) { m = msg(n - i, date, 'Great.Story.' + j + '.2019.Trailer.mp4', 20 * MB + j, 100, j); x.trailers++; }
        else if (j % 5 === 0) { m = msg(n - i, date, 'Show' + 'ABC'[j / 5 % 3] + '.S01E' + (1 + j / 5 % 900) + '.720p.WEB-DL.mkv', 500 * MB + j, 2700, j); x.series++; }
        else { m = msg(n - i, date, 'Great.Story.' + j + '.2019.1080p.BluRay.x264.mkv', 2 * GB + j * 1000, 6000 + j % 900, j); x.film++; if (!dup) x.filmU++; }
        if (dup) x.dup++;
        l.push(m);
      }
      W.media[e.id] = l;
      W.posts[e.id] = l.slice(0, 80).concat(Array.from({length: 20}, (_, i) => ({className: 'Message', id: 9e6 + i, date: now, message: 'Promo: https://t.me/aaaaa' + i + ' and https://t.me/bbbbb' + i})));
    }
    fill(ent(11, 'filmshub', 'Films Hub <b>HD</b>', {}), 5000);
    fill(ent(12, 'hugehub', 'Huge Hub', {}), 20000);
    fill(ent(13, 'scamhub', 'Scam Hub', {scam: true}), 30);
    const priv = ent(14, '', 'Private Cinema', {}); fill(priv, 10);
    fill(ent(15, 'mychan', 'Films Mine', {left: false}), 40);
    W.ds.set(15, {folder: 0, mute: 0});
    W.ents.filmbot = {className: 'User', id: 90, bot: true, username: 'filmbot', firstName: 'Film Bot', botActiveUsers: 5000};
    W.ents.person = {className: 'User', id: 91, username: 'person', firstName: 'Dana'};
    const all = () => Object.keys(W.ents).map((k) => W.ents[k]);
    const err = (m) => { throw Object.assign(new Error(m), {errorMessage: m}); };
    const join = (e) => { e.left = false; W.ds.set(e.id, {folder: 0, mute: 0}); W.log.push('join ' + e.id); return {chats: [e]}; };
    const H = {
      GetSearchCounters: (r) => r.filters.map((f) => ({filter: f, count: f.className === 'InputMessagesFilterVideo' ? (W.media[r.peer.id] || []).length : 0})),
      CheckChatInvite: (r) => (r.hash !== 'PRIVHASH12345678' ? err('INVITE_HASH_EXPIRED') : priv.left ? {className: 'ChatInvite', title: priv.title, about: 'Only members', broadcast: true, participantsCount: 77, requestNeeded: true} : {className: 'ChatInviteAlready', chat: priv}),
      ImportChatInvite: () => (W.joinError ? err(W.joinError) : join(priv)),
      JoinChannel: (r) => (W.joinError ? err(W.joinError) : join(r.channel)),
      LeaveChannel: (r) => { r.channel.left = true; W.ds.delete(r.channel.id); W.log.push('leave ' + r.channel.id); },
      DeleteHistory: (r) => { W.ds.delete(r.peer.id); W.log.push('delete ' + r.peer.id); },
      GetFullChannel: () => ({fullChat: {about: 'Films and shows', participantsCount: 1234}}),
      GetFullUser: () => ({fullUser: {about: 'Send a film name', botInfo: {description: 'Join our channel first to use the bot', commands: [{command: 'start'}, {command: 'help'}]}}}),
      SearchGlobal: (r) => ({messages: W.global || [{message: 'Best bot ' + r.q, peerId: {channelId: 1}}, {message: 'try ' + r.q + ' now', peerId: {channelId: 2}}, {message: 'unrelated', peerId: {channelId: 3}}]}),
      Search: (r) => { const l = all().filter((e) => (e.title || e.firstName).toLowerCase().includes(r.q.toLowerCase())); return {chats: l.filter((e) => e.title), users: l.filter((e) => !e.title)}; },
      GetPeerDialogs: (r) => { const e = r.peers[0].peer, d = W.ds.get(e.id); return {dialogs: d ? [{topMessage: 1, folderId: d.folder, notifySettings: {muteUntil: d.mute}}] : [], chats: e.bot ? [] : [e], users: []}; },
      UpdateNotifySettings: (r) => { if (W.muteFails) { W.muteFails--; err('FLOOD_WAIT_33'); } W.ds.get(r.peer.peer.id).mute = r.settings.muteUntil; W.log.push('mute ' + r.peer.peer.id); },
      EditPeerFolders: (r) => { const f = r.folderPeers[0]; W.ds.get(f.peer.id).folder = f.folderId; W.log.push('folder ' + f.peer.id + ' ' + f.folderId); },
    };
    const c = {
      connected: true,
      invoke: async (r) => { W.calls.push(r.className); if (!H[r.className]) err('NOT_FAKED_' + r.className); return H[r.className](r); },
      getInputEntity: async (e) => e,
      getMe: async () => ({id: W.me || 1}),
      getEntity: async (n) => all().find((e) => typeof n === 'string' && e.username === n.replace(/^@/, '').toLowerCase()) || err('USERNAME_NOT_OCCUPIED'),
      getDialogs: async () => all().filter((e) => W.ds.has(e.id)).map((e) => ({entity: e, folderId: W.ds.get(e.id).folder, dialog: {}})),
      getMessages: async (e, o) => {
        if (W.floodOnce) { const s = W.floodOnce; W.floodOnce = 0; throw Object.assign(new Error('A wait of ' + s + ' seconds is required'), {errorMessage: 'FLOOD', seconds: s}); }
        W.calls.push('getMessages');
        if (e.bot) return W.botMsgs || [];
        const l = (o.filter ? W.media : W.posts)[e.id] || [], at = o.offsetId ? l.findIndex((m) => m.id < o.offsetId) : 0, r = at < 0 ? [] : l.slice(at + (o.addOffset || 0), at + (o.addOffset || 0) + o.limit);
        r.total = l.length;
        return r;
      },
      sendMessage: async (e, m) => { W.ds.set(e.id, {folder: 0, mute: 0}); W.log.push('send ' + e.id + ' ' + m.message); },
      iterDownload: async function* (o) { if (o.file.id % 10 === 3) err('FILE_ID_INVALID'); const b = new Uint8Array(4096); b.set([0x1a, 0x45, 0xdf, 0xa3]); yield b; },
    };
    W.approve = () => { priv.left = false; W.ds.set(priv.id, {folder: 0, mute: 0}); };
    return {c, Api, W};
  };
})(typeof self !== 'undefined' ? self : globalThis);
