// node src/tests/t_playladder_ih.js - add-on debrid links (no /d/ID, no torrent_id) reach the viewer's own transcode by hash
const assert = require('assert');
const H = 'a'.repeat(40), H2 = 'b'.repeat(40);
globalThis.TNLinkIH = new Map([['https://x.tb-cdn.st/dl/abc/Film.mkv', {hash: H2, fileIdx: 3, file: 'Film.2023.mkv'}]]);
const L = require('../../web/playladder.js');
(async () => {
  // Torrentio resolve address: hash + fileIdx from the path
  const tio = 'https://torrentio.strem.fun/resolve/realdebrid/KEY/' + H + '/null/2/Film.2023.1080p.mkv';
  assert.deepStrictEqual(L.ihOf(tio), {hash: H, fileIdx: 2, file: 'Film.2023.1080p.mkv'});
  assert.strictEqual(L.rdId(tio), 'ih:' + H);
  assert.strictEqual(L.rdId('https://abc.download.real-debrid.com/d/ABCDEFGH12/x.mkv'), 'ABCDEFGH12');
  // TorBox CDN address noted by parseStream
  assert.deepStrictEqual(L.tbIds('https://x.tb-cdn.st/dl/abc/Film.mkv'), {ih: {hash: H2, fileIdx: 3, file: 'Film.2023.mkv'}});
  assert.deepStrictEqual(L.tbIds('https://api.torbox.app/v1/api/torrents/requestdl?torrent_id=5&file_id=7'), {id: '5', file: '7'});
  assert.strictEqual(L.tbIds('https://example.com/movie.mkv'), null);
  assert.deepStrictEqual(L.plan({url: tio, rd: true, tb: true}), ['rd', 'tb']);
  assert.deepStrictEqual(L.plan({url: 'https://example.com/a.mkv', rd: true, tb: true}), []);
  // RD: hash -> resolve (addMagnet/select/unrestrict) -> /d/ID -> transcode
  const calls = [];
  const rd = {resolve: async (row, o) => { calls.push(['res', row.hash, row.fileIdx, o.cut]); return {url: 'https://x1.download.real-debrid.com/d/QWERTY1234/f.mkv'}; },
    api: async (p) => { calls.push(['api', p]); return {apple: {full: 'https://rd/t.m3u8'}, liveMP4: {full: 'https://rd/t.mp4'}}; }};
  const p = await L.rdTranscode(rd, L.rdId(tio));
  assert.strictEqual(p.hls, 'https://rd/t.m3u8');
  assert.deepStrictEqual(calls, [['res', H, 2, true], ['api', '/streaming/transcode/QWERTY1234']]);
  // TorBox: hash -> resolve (mylist/createtorrent/requestdl, which remembers ids) -> createstream hls_url
  const tb = {resolve: async (row) => { const dl = 'https://store.torbox.app/x/' + row.fileIdx; L.remember(dl, {tb: {id: '77', file: '4'}}); return {url: dl, handle: {id: '77'}}; },
    stream: async (id, f) => ({id: 77, file_id: +f, hls_url: 'https://tb/hls/' + id + '/' + f + '.m3u8'})};
  assert.strictEqual(await L.tbStream(tb, L.tbIds('https://x.tb-cdn.st/dl/abc/Film.mkv')), 'https://tb/hls/77/4.m3u8');
  // a failed own resolve ends the step (the ladder moves on)
  await assert.rejects(L.tbStream({resolve: async () => { throw Object.assign(new Error(''), {code: 'tb_notcached'}); }, stream: async () => ({})}, {ih: {hash: H}}));
  console.log('t_playladder_ih: all ok');
})().catch((e) => { console.error(e); process.exit(1); });
