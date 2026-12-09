'use strict';
// V10 DRIVES: web/drives.js on the vectors it shares with the Kodi twin, then against fake drives (nothing is asked on
// the network): node src/qa/web/t_drives.js
const path = require('path'), fs = require('fs');
const WEB = path.join(__dirname, '..', '..', '..', 'web'), D = require(path.join(WEB, 'drives.js'));
const V = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'drives', 'vectors.json'), 'utf8'));
let n = 0, bad = 0;
const ok = (c, m) => { n++; if (!c) { bad++; console.log('FAIL', m); } };
const flat = (x) => JSON.stringify(x, (k, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.keys(v).sort().reduce((o, q) => { o[q] = v[q]; return o; }, {}) : v));
const eq = (a, b, m) => ok(flat(a) === flat(b), m + '\n   got  ' + flat(a) + '\n   want ' + flat(b));
const P = (u) => D.parse(u, V.hosts, V.dav);
for (const [u, w] of V.parse) eq(P(u), w, 'parse ' + u);
for (const [u, w] of V.short) eq(D.isShort(u), w, 'short ' + u);
for (const [u, w] of V.key) eq(D.numOf(D.keyOf(P(u).kind ? V.parse.find((x) => x[1] && x[1].url === u)[1] : null)), w, 'key ' + u);
for (const [u, p, h, w] of V.level) eq(D.level(V.parse.find((x) => x[1] && x[1].url === u)[1], p, h), w, 'level ' + p + ' ' + u);
for (const t of V.texts) eq(D.candsOf(t.text, t.entities, t.buttons).map((c) => ({file: c.file, size: c.size, caption: c.caption, msg_id: c.msg_id})), t.want, 'text ' + t.text.slice(0, 60));
for (const [d, s, b, w] of V.err) eq(D.errOf(d, s, b), w, 'err ' + d + ' ' + s);
for (const [name, w] of V.se) eq(D.seOf(name), w, 'se ' + name);
eq(V.se.map((x) => x[0]).sort(D.natural), V.sort, 'file order');

const ans = (status, body, headers) => {
  const h = new Map(Object.entries(headers || {}));
  return {status, ok: status < 300, headers: {get: (k) => h.get(k.toLowerCase()) || null}, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)), arrayBuffer: async () => new Uint8Array(body).buffer, body: null};
};
const why = async (p) => { try { await p; return 'ok'; } catch (e) { return e.why || String(e); } };
(async () => {
  const G = '1AbCdEfGhIjKlMnOpQrStUvWxYz012345', dir = 'application/vnd.google-apps.folder';
  let calls = [], have = {gkey: 'SECRETKEY'}, on = () => ans(500, '');
  const C = D.client(() => have, async (u, o) => { calls.push([u, o]); return on(u, o); });
  // Google: the key only in a header, no redirect is followed with it, reads by range
  on = (u, o) => (u.includes('alt=media') ? (o.headers.Range === 'bytes=0-1' ? ans(206, 'ab', {'content-range': 'bytes 0-1/1000', 'content-type': 'video/mp4'}) : ans(206, [1, 2, 3])) : ans(200, {id: G, name: 'a.mkv', mimeType: 'video/x-matroska', size: '1000'}));
  let g = await C.open(D.parse('https://drive.google.com/file/d/' + G + '/view?resourcekey=0-k'));
  ok(g.size === 1000 && !g.url && (await g.read(5, 7)).length === 3, 'a Google file is read in parts');
  ok(calls.every(([u, o]) => !u.includes('SECRETKEY') && o.headers['X-Goog-Api-Key'] === 'SECRETKEY' && o.redirect === 'error' && o.credentials === 'omit' && o.headers['X-Goog-Drive-Resource-Keys'] === G + '/0-k'), 'the key is a header only');
  on = () => ans(403, '{"reason":"downloadQuotaExceeded"}');
  eq(await why(C.open(P('https://drive.google.com/file/d/' + G + '/view'))), 'quota', 'quota is said, not worked round');
  // a folder with a shortcut back to itself, pages, sub-folder: every episode once, in order
  const sub = 'SUBFOLDER0123456';
  on = (u) => {
    const q = new URL(u).searchParams;
    if (!q.get('q')) return ans(200, {id: G, name: 'Show', mimeType: dir});
    if (q.get('q').includes(sub)) return ans(200, {files: [{id: 'E3xxxxxxxxxxx', name: '3.mkv', mimeType: 'video/x', size: '3'}, {id: 'LOOPxxxxxxxxx', name: 'back', mimeType: 'x', shortcutDetails: {targetId: G, targetMimeType: dir}}]});
    return q.get('pageToken') ? ans(200, {files: [{id: 'E2xxxxxxxxxxx', name: 'Show S01E02.mkv', mimeType: 'video/x', size: '2'}, {id: 'ZIPxxxxxxxxxx', name: 'x.zip', mimeType: 'application/zip'}]})
      : ans(200, {nextPageToken: 'p2', files: [{id: 'E10xxxxxxxxxx', name: 'Show S01E10.mkv', mimeType: 'video/x', size: '2'}, {id: sub, name: 'Season 2', mimeType: dir}]});
  };
  const F = P('https://drive.google.com/drive/folders/' + G);
  eq((await C.list(F, true)).map((x) => x.name), ['3.mkv', 'Show S01E02.mkv', 'Show S01E10.mkv'], 'a deep folder list');
  const rows = await C.list(F, true);
  eq([D.pick(rows, {season: 1, episode: 2}), D.pick(rows, {season: 2, episode: 3}), D.pick(rows, {season: 1, episode: 3})].map((x) => x && x.name), ['Show S01E02.mkv', '3.mkv', null], 'the exact episode or nothing');
  eq(await why(C.open(F, {season: 4, episode: 4})), 'noepisode', 'no guess for a missing episode');
  // a hostile folder that never ends
  calls = [];
  on = (u) => ans(200, {nextPageToken: 'x', files: Array.from({length: 200}, (x, i) => ({id: 'F' + calls.length + 'x'.repeat(10) + i, name: i + '.mkv', mimeType: 'video/x'}))});
  ok((await C.list(F, true)).length === 1000 && calls.length <= 30, 'an endless folder stops at 1000 files');
  // without a key: the drive's own player, Real-Debrid only when the viewer has it
  have = {};
  eq((await C.open(P('https://drive.google.com/file/d/' + G + '/view'))).embed, {kind: 'gdrive', id: G}, 'no key: embedded');
  eq(await why(C.open(F)), 'key', 'a folder needs a key');
  eq(await why(C.open(P('https://www.mediafire.com/file/abcdefgh12345'))), 'rd', 'MediaFire needs Real-Debrid');
  have = {rd: {unrestrict: async () => { throw new Error('x'); }}};
  eq([await why(C.open(P('https://www.mediafire.com/file/abcdefgh12345'))), ((await C.open(P('https://drive.google.com/file/d/' + G + '/view'))).embed || {}).kind], ['rd_refused', 'gdrive'], 'Real-Debrid refuses');
  have = {};
  // Dropbox / Yandex / Pixeldrain
  on = () => ans(200, '<html>', {'content-type': 'text/html'});
  eq(await why(C.open(P('https://www.dropbox.com/s/abcdef123456/a.mp4'))), 'not_video', 'a page instead of the film');
  on = () => { throw new TypeError('cors'); };
  const x = await C.open(P('https://www.dropbox.com/s/abcdef123456/a.mp4'));
  ok(/raw=1$/.test(x.url) && x.seek === null, 'no CORS: the <video> gets the address');
  on = (u) => ans(200, u.includes('/download') ? {href: 'https://evil.example/x'} : {type: 'file', name: 'a.mp4', mime_type: 'video/mp4', size: 5});
  eq(await why(C.open(P('https://disk.yandex.ru/i/AbCdEf_12345'))), 'foreign', 'an address away from the drive is not opened');
  on = (u) => (u.endsWith('/info') ? ans(200, {name: 'v.mp4', size: 9, mime_type: 'video/mp4'}) : ans(403, '{"value":"hotlink_detected"}'));
  eq(await why(C.open(P('https://pixeldrain.com/u/AbCdEf12'))), 'hotlink', 'Pixeldrain hotlink');
  on = () => ans(200, {name: 'setup.exe', size: 9, mime_type: 'application/x-dosexec'});
  eq(await why(C.open(P('https://pixeldrain.com/u/AbCdEf12'))), 'not_video', 'a program is never played');
  // ---- attack round: the season is read from every folder above the file and from the opened folder itself; specials are season 0
  const f1 = (name, dir) => ({name, dir: dir || '', size: 1});
  eq([D.pick([f1('01.mkv', 'Season 2/1080p')], {season: 1, episode: 1}), D.pick([f1('01.mkv')], {season: 1, episode: 1}, 'Show Season 2'), D.pick([f1('S01E01.mkv')], {season: 0, episode: 1})], [null, null, null], 'a file of another season is never played');
  eq([D.pick([f1('01.mkv', 'Season 2/1080p')], {season: 2, episode: 1}), D.pick([f1('01.mkv')], {season: 2, episode: 1}, 'Show Season 2'), D.pick([f1('S00E01.mkv')], {season: 0, episode: 1})].map((r) => !!r), [true, true, true], 'the right season is found');
  // a drive's own media address can be long
  const long = 'https://downloader.disk.yandex.ru/disk/x?filename=' + '%D0%A1'.repeat(400);
  have = {};
  on = (u) => (u.includes('/download?') ? ans(200, {href: long}) : u === long ? ans(206, 'ab', {'content-range': 'bytes 0-1/9', 'content-type': 'video/mp4'}) : ans(200, {type: 'file', name: 'a.mp4', mime_type: 'video/mp4', size: 9}));
  eq([await why(C.open(P('https://disk.yandex.ru/i/AbCdEf_12345')))], ['ok'], 'a long media address plays');
  // a key Google does not take must not stop what plays without a key
  have = {gkey: 'BADKEY'};
  on = () => ans(400, 'API key not valid');
  eq(((await C.open(P('https://drive.google.com/file/d/' + G + '/view')).catch(() => ({}))).embed || {}).kind, 'gdrive', 'a bad key: the drive\'s own player');
  // own WebDAV: the server spells the folder in another way (@ as %40); a sibling account is not part of it
  have = {dav: {url: 'https://dav.example.net/files/me@x.org', user: 'u', pass: 'p'}};
  const node = (href, folder) => ({getElementsByTagNameNS: (ns, k) => (k === 'href' ? [{textContent: href}] : k === 'collection' && folder ? [{}] : [])});
  global.DOMParser = class { parseFromString() { return {getElementsByTagNameNS: () => [node('/files/me%40x.org/', 1), node('/files/me%40x.org/a%20b.mkv'), node('/files/me%40x.orgother/c.mkv')]}; } };
  on = () => ans(207, '<x/>');
  eq(await C.list(D.parse('https://dav.example.net/files/me@x.org/', [], have.dav.url), true).then((r) => r.map((q) => q.name), (e) => e.why), ['a b.mkv'], 'WebDAV names');
  // hostile texts of 4096 signs must not hold the page
  for (const [k, s] of Object.entries({parens: 'https://pixeldrain.com/u/' + ')'.repeat(4000), digits: '1'.repeat(4000), links: 'https://a.co/x\n'.repeat(270), lines: '\n'.repeat(2000) + 'https://a.co/x\n'.repeat(130)})) {
    const t0 = Date.now();
    D.candsOf(s + ' https://pixeldrain.com/u/AbCdEf12');
    ok(Date.now() - t0 < 150, 'hostile text ' + k + ': ' + (Date.now() - t0) + ' ms');
  }
  // the paced check of drive rows holds up neither the other link tests nor the automatic play
  const SP = require(path.join(WEB, 'sources.js'));
  const did = [], pool = SP.rowPool ? SP.rowPool(async (r) => { if (r.drive) await new Promise((z) => setTimeout(z, 80)); did.push(r.k); }) : null;
  if (pool) { pool.add([{k: 1, drive: {}}, {k: 2, drive: {}}, {k: 3, drive: {}}, {k: 4}], (r) => r.k); await new Promise((z) => setTimeout(z, 20)); }
  ok(pool && did.join() === '4' && !pool.busy(), 'drive rows have a line of their own');
  if (pool) pool.stop();
  // a sound or a stream kept on a drive still opens as before
  global.self = global.self || {};
  global.self.TNDrives = D;
  const cl = require(path.join(WEB, 'services.js')).classify;
  eq(['song.mp3?raw=1', 'live.m3u8?raw=1', 'film.mkv'].map((n9) => cl('https://www.dropbox.com/s/abcdef123456/' + n9).kind), ['media', 'media', 'drive'], 'pasted links of a drive');
  console.log(bad ? 't_drives: ' + bad + ' of ' + n + ' failed' : 'DRIVES OK (' + n + ')');
  process.exit(bad ? 1 : 0);
})();
