// A fake Telegram account for the shelf (src/qa/web/t_tgshelf_browser.js): channels with videos, small pictures, a folder,
// a '/tag' reply, a live broadcast. No network, no real account. window.__sent = what the page wrote / joined.
(function (G) {
  'use strict';
  class O { constructor(a) { Object.assign(this, a); } }
  const space = (pre) => new Proxy({}, {get: (t, k) => t[k] || (t[k] = (() => { const C = class extends O {}; Object.defineProperty(C, 'name', {value: String(k)}); C.prototype.className = String(k); C.prototype._ns = pre; return C; })())});
  const Api = new Proxy({messages: space('messages'), channels: space('channels'), phone: space('phone'), upload: space('upload'), contacts: space('contacts'), account: space('account'), folders: space('folders')}, {get: (t, k) => t[k] || (t[k] = space('')[k])});
  class Big { constructor(n) { this.n = Number(n); } add(x) { return new Big(this.n + Number(x)); } subtract(x) { return new Big(this.n - Number(x)); } toString() { return String(this.n); } valueOf() { return this.n; } }
  const ch = (id, title, o) => Object.assign({className: 'Channel', id: new Big(id), title, broadcast: true, username: 'chan' + id, photo: null}, o);
  const chats = [ch(101, 'סדרות ישראליות'), ch(102, 'My own channel', {creator: true}), ch(103, 'Live sports', {callActive: true}), ch(104, 'Empty channel'), {className: 'User', id: new Big(7), self: true, firstName: 'Me'}];
  const PIC = Uint8Array.from(atob('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA='), (c) => c.charCodeAt(0));
  const msgs = new Map(chats.map((c) => [String(c.id), []]));
  let doc = 1;
  const peer = (c) => (c.className === 'User' ? {userId: c.id} : {channelId: c.id});
  const vid = (c, id, file, caption, o) => { o = o || {}; msgs.get(String(c.id)).unshift({className: 'Message', id, date: 1700000000 + id * 60, message: caption || '', peerId: peer(c), media: {className: 'MessageMediaDocument', document: {className: 'Document', id: new Big(doc++), size: new Big(o.size || 9e8), mimeType: 'video/mp4',
    thumbs: [{className: 'PhotoStrippedSize', type: 'i'}, {className: 'PhotoSize', type: 'm', w: 320, h: 180, size: 900}], attributes: [{className: 'DocumentAttributeFilename', fileName: file}, {className: 'DocumentAttributeVideo', duration: o.dur || 1500, w: 1920, h: 1080}]}}}); };
  let id = 10;
  for (let s = 1; s <= 2; s++) for (let e = 1; e <= 70; e++) vid(chats[0], id++, `Fauda.S0${s}E${String(e).padStart(2, '0')}.1080p.mkv`, `פאודה עונה ${s} פרק ${e}`);
  for (let e = 1; e <= 5; e++) vid(chats[0], id++, `video_${e}.mp4`, `שטיסל פרק ${e}`);
  vid(chats[1], 501, 'home movie.mp4', '');
  vid(chats[1], 502, 'zxq_0001.mp4', 'some words', {dur: 8000});
  const tags = [{className: 'Message', id: 600, date: 1700000000, message: '/tag tmdb:550', peerId: peer(chats[1]), replyTo: {className: 'MessageReplyHeader', replyToMsgId: 502}}];
  const sent = G.__sent = [];
  const find = (e) => chats.find((c) => c === e || String(c.id) === String(e && e.id) || ('@' + c.username) === e || c.username === e || '-100' + c.id === String(e) || (e === 'me' && c.self));
  const live = {start: Date.now()};
  const c = {
    getDialogs: async () => chats.map((e, i) => ({entity: e, folderId: i === 1 ? 1 : 0, isChannel: e.className === 'Channel', title: e.title || e.firstName})),
    getEntity: async (r) => { const e = find(r); if (!e) throw Object.assign(new Error('CHANNEL_INVALID'), {errorMessage: 'CHANNEL_INVALID'}); return e; },
    getInputEntity: async (e) => e,
    getMessages: async (r, o) => {
      const e = find(r), all = e ? msgs.get(String(e.id)) : [];
      G.__reads = (G.__reads || 0) + 1;
      if (o.ids) return [].concat(o.ids).map((i) => all.find((m) => m.id === i));
      if (o.filter && /Document|Url/.test(o.filter.className)) return [];
      return all.filter((m) => (!o.offsetId || m.id < o.offsetId) && (!o.minId || m.id > o.minId) && (!o.search || (m.message + m.media.document.attributes[0].fileName).toLowerCase().includes(o.search.toLowerCase()))).slice(0, o.limit);
    },
    downloadMedia: async (m, o) => { G.__thumbs = (G.__thumbs || 0) + (o.thumb && o.thumb.type === 'm' ? 1 : 1000); return PIC; },
    downloadProfilePhoto: async () => null,
    sendMessage: async (e, o) => { sent.push([String(e.id), o.message, o.replyTo]); return {id: 900}; },
    invoke: async (q) => {
      const n = q.className;
      if (n === 'SearchGlobal') return {className: 'messages.Messages', messages: /^\/tag/.test(q.q) ? tags.filter((m) => m.message === q.q) : [], chats: chats.slice(0, 4), users: []};
      if (n === 'GetDialogFilters') return {filters: [{className: 'DialogFilterDefault'}, {className: 'DialogFilter', id: 2, excludeArchived: true, title: {className: 'TextWithEntities', text: 'הסרטים שלי'}, pinnedPeers: [], includePeers: [{channelId: chats[1].id}, {channelId: chats[0].id}], excludePeers: []}, {className: 'DialogFilter', id: 3, title: 'ערוצים', broadcasts: true, excludeArchived: true, pinnedPeers: [], includePeers: [], excludePeers: []}]};
      if (n === 'GetFullChannel') return {fullChat: {call: {className: 'InputGroupCall', id: new Big(5)}}};
      if (n === 'GetGroupCall') return {call: {className: 'GroupCall', rtmpStream: true, streamDcId: 2}};
      if (n === 'JoinGroupCall' || n === 'LeaveGroupCall') { sent.push([n]); return {updates: []}; }
      throw Object.assign(new Error('NOT_FAKED_' + n), {errorMessage: 'NOT_FAKED_' + n});
    },
    getSender: async () => ({send: async (q) => {
      if (q.className === 'GetGroupCallStreamChannels') return {channels: [{channel: 1, scale: 0, lastTimestampMs: new Big(6e6 + Date.now() - live.start)}]};
      const at = Number(q.location.timeMs);
      if (at + 1000 > 6e6 + Date.now() - live.start) throw Object.assign(new Error('TIME_TOO_BIG'), {errorMessage: 'TIME_TOO_BIG'});
      G.__liveq = q.location.videoQuality;
      return {bytes: G.__part};
    }}),
  };
  G.GramJS = {Api, helpers: {returnBigInt: (x) => new Big(x)}};
  G.TG = {init() {}, ready: true, client: async () => c, line: (f) => f(), hasSession: () => true, connected: () => true, state: () => 'on', busy: () => false, on: () => () => {}, poke() {}, localCopy: () => false};
})(window);
