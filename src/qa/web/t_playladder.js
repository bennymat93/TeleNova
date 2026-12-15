// 11.2.x: web/playladder.js - the automatic ladder for files this device cannot decode (RD transcode, TorBox stream,
// app player, outside players on iOS). Fixtures: an RD /streaming/transcode answer, codec probes, debrid addresses.
'use strict';
const path = require('path');
const assert = require('assert');
const L = require(path.join(__dirname, '..', '..', '..', 'web', 'playladder.js'));
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };

(async () => {
  // RD ids from download addresses (the id of /unrestrict/link)
  eq(L.rdId('https://27.download.real-debrid.com/d/ABCDEF1234567/Movie.2024.2160p.HEVC.DTS.mkv'), 'ABCDEF1234567');
  eq(L.rdId('https://download.real-debrid.com/d/XYZ12345ABCD/x.mkv?x=1'), 'XYZ12345ABCD');
  eq(L.rdId('https://evil.example/d/ABCDEF1234567/x.mkv'), '');
  eq(L.rdId('https://real-debrid.com.evil.io/d/ABCDEF1234567/x'), '');
  // RD transcode answer (fixture shape of /streaming/transcode/{id})
  const fx = {apple: {full: 'https://x.download.real-debrid.com/t/ABC/full.m3u8'}, dash: {full: 'https://x.download.real-debrid.com/t/ABC/full.mpd'},
    liveMP4: {full: 'https://x.download.real-debrid.com/t/ABC/full.mp4'}, h264WebM: {full: 'https://x/t/ABC/full.webm'}};
  const p = L.pickTranscode(fx);
  eq(p.hls, fx.apple.full); eq(p.dash, fx.dash.full); eq(p.mp4, fx.liveMP4.full);
  eq(L.pickTranscode({apple: {'720': 'https://a/720.m3u8', '1080': 'https://a/1080.m3u8'}}).hls, 'https://a/1080.m3u8');
  eq(L.pickTranscode(null).hls, '');
  eq(L.pickTranscode({apple: {full: 'javascript:alert(1)'}}).hls, '');
  // rdTranscode through the provider's api
  let asked = '';
  const rd = {api: async (pth) => { asked = pth; return fx; }};
  eq((await L.rdTranscode(rd, 'ABCDEF1234567')).hls, fx.apple.full);
  eq(asked, '/streaming/transcode/ABCDEF1234567');
  eq(await L.rdTranscode({api: async () => ({})}, 'A1'), null);
  // TorBox
  eq(L.tbIds('https://api.torbox.app/v1/api/torrents/requestdl?token=x&torrent_id=123&file_id=4'), {id: '123', file: '4'});
  eq(L.tbIds('https://store-1.tb-cdn.st/abc/x.mkv'), null);
  L.remember('https://store-1.tb-cdn.st/abc/x.mkv', {tb: {id: '9', file: '2'}});
  eq(L.tbIds('https://store-1.tb-cdn.st/abc/x.mkv'), {id: '9', file: '2'});
  eq(L.pickTbStream({hls_url: 'https://tb/s/x.m3u8'}), 'https://tb/s/x.m3u8');
  eq(await L.tbStream({stream: async (a, b) => ({playlist: 'https://tb/' + a + '/' + b + '.m3u8'})}, {id: '9', file: '2'}), 'https://tb/9/2.m3u8');
  // the plan
  const rdUrl = 'https://27.download.real-debrid.com/d/ABCDEF1234567/m.mkv';
  eq(L.plan({url: rdUrl, rd: true, native: true}), ['native', 'rd']);
  eq(L.plan({url: rdUrl, rd: true, native: true, tried: {native: true}}), ['rd']);
  eq(L.plan({url: rdUrl, rd: false}), []);
  eq(L.plan({url: 'https://store-1.tb-cdn.st/abc/x.mkv', tb: true, ios: true, app: true}), ['tb', 'external']);
  // codec probes
  const sn = {container: 'mkv', video: 'hevc', bits: 10, audio: ['eac3']};
  const cs = L.codecStrings(sn);
  eq(cs.container, 'video/x-matroska'); eq(cs.video, 'hvc1.2.4.L120.90'); eq(cs.audio, ['ec-3']);
  const iphone = (m) => (/hvc1|ec-3|avc1|mp4a/.test(m) && !/matroska/.test(m) ? 'probably' : '');
  let r = await L.probe(sn, iphone, null);
  eq([r.ok, r.why], [false, 'container']);
  const chrome = (m) => (/avc1|mp4a|matroska|hvc1/.test(m) ? 'maybe' : '');
  r = await L.probe({container: 'mkv', video: 'h264', audio: ['ac3']}, chrome, null);
  eq([r.ok, r.why], [false, 'audio']);
  r = await L.probe({container: 'mp4', video: 'hevc', audio: ['aac']}, chrome, {decodingInfo: async () => ({supported: false})});
  eq([r.ok, r.why], [false, 'video']);
  r = await L.probe({container: 'mp4', video: 'h264', audio: ['aac']}, chrome, {decodingInfo: async () => ({supported: true})});
  ok(r.ok, 'h264/aac mp4 plays');
  // outside players
  console.log('t_playladder OK', n);
})().catch((e) => { console.error(e); process.exit(1); });
