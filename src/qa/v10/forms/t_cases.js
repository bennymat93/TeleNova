'use strict';
// V10 FORMS: web/tgforms.js against the shared cases.   node src/qa/v10/forms/t_cases.js
const fs = require('fs'), path = require('path'), crypto = require('crypto');
require(path.join(__dirname, '..', '..', '..', '..', 'web', 'tgforms.js'));
const F = globalThis.TNForms, J = (n) => JSON.parse(fs.readFileSync(path.join(__dirname, n), 'utf8'));
let bad = 0, n = 0; const eq = (a, b, w) => { n++; if (JSON.stringify(a) !== JSON.stringify(b)) { bad++; console.log('FAIL', w, 'got', JSON.stringify(a), 'want', JSON.stringify(b)); } };
const HEAD = {mp4: '\0\0\0\x18ftypisom', mkv: '\x1aE\xdf\xa3matroska', avi: 'RIFF\0\0\0\0AVI LIST', none: 'no video here'};
const why = {zip_packed: 'compressed', zip_locked: 'password', '7z_packed': 'compressed', '7z_locked': 'password', rar5_packed: 'compressed', rar5_locked: 'password'};
function world(c) {
  let t = 0, last = 100; const sent = [], box = [];
  const mk = (chat, id) => (c.chats[chat] && c.chats[chat][id] ? Object.assign({chat, id: +id, date: 1000}, c.chats[chat][id]) : null);
  const say = (w) => { sent.push(w); const at = ++last; for (const m of (c.bots || {})[w] || []) box.push(Object.assign({chat: '777', id: ++last, date: 1000}, m)); return at; };
  return {sent, mk, io: {now: () => t, sleep: async (ms) => { t += ms; }, pressOk: () => true,
    get: async (chat, ids) => { if (!c.chats[chat]) throw new Error('CHANNEL_PRIVATE'); return ids.map((i) => mk(chat, i)).filter(Boolean); },
    comments: async (chat, id) => c.comments[chat + ':' + id], page: async (x) => c.pages[x.url],
    read: async (m, off, len) => { const b = Buffer.alloc(len); if (!off) b.write(HEAD[m.file.head || 'none'], 'latin1'); return new Uint8Array(b); },
    botOk: async () => c.known !== false, send: async (b, w) => say(w), since: async (b, id) => box.filter((m) => m.id > id), press: async (b, m, x) => { say(x.d); return null; }, inline: async () => []}};
}
(async () => {
  for (const c of J('cases.json').cases) {
    const w = world(c), r = await F.extract(w.mk(...c.start), w.io, {want: c.want, rank: c.rank ? (l) => (l.toLowerCase().includes(c.rank) ? 0.9 : 0) : null});
    eq(r.files.map((f) => f.name), c.files, c.n);
    for (const k of ['why', 'join']) if (c[k]) eq(r[k], c[k], c.n + ': ' + k);
    if (c.sent) eq(w.sent, c.sent, c.n + ': sent');
    if (c.others) eq(r.others.map((x) => x.kind), c.others, c.n + ': others');
    if (c.sequence) eq(r.files[0] && (r.files[0].sequence || []).map((x) => x.id), c.sequence, c.n + ': order');
    if (c.segs) eq(r.files[0] && (r.files[0].segs || []).map((x) => [x.id, x.off, x.len]), c.segs, c.n + ': ranges');
    if (c.steps) eq(r.steps.length <= c.steps, true, c.n + ': steps ' + r.steps.length);
  }
  for (const c of J('cases.json').merge) {
    const r = F.mergeParts(c.in.map((x) => ({chat_id: '-1', msg_id: x[0], file: x[1], caption: x[2], duration: x[3], size: 1})), c.runtime, c.movie);
    eq(r.map((x) => (x.sequence ? x.sequence.map((y) => y.id) : x.msg_id)), c.out, 'merge: ' + c.n);
  }
  const A = J('archives.json');
  for (const [k, l] of Object.entries(A.sets)) {
    const v = l.map((x) => Buffer.from(x, 'base64')), rd = async (i, o, len) => new Uint8Array(v[i].subarray(o, o + len)), r = await F.probe(v.map((x) => x.length), rd);
    eq(r.why || '', why[k] || '', k);
    if (why[k]) continue;
    const e = r.entries[0] || {segs: []}, b = Buffer.concat(e.segs.map((s) => (Array.isArray(s) ? v[s[0]].subarray(s[1], s[1] + s[2]) : v[s.v].subarray(s.off, s.off + s.len))));
    eq(crypto.createHash('sha256').update(b).digest('hex'), A.sha, k + ': the bytes of the film');
  }
  console.log(`forms (web): ${n} checks, ${bad} failures`); process.exit(bad ? 1 : 0);
})().catch((e) => { console.log('CRASH', e); process.exit(1); });
