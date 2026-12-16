'use strict';
// 11.5.0: web/freevid.js - PeerTube (Sepia Search) and Wikimedia Commons as free play sources (pure parts, no network)
const assert = require('assert');
const path = require('path');
const F = require(path.join(__dirname, '..', '..', '..', 'web', 'freevid.js'));
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; console.log('ok ' + n + ' ' + m); };

ok(F.terms({title: 'Nosferatu', year: 1922}).join('|') === 'Nosferatu 1922|Nosferatu', 'film: title + year, then the title');
ok(F.terms({title: 'Show', season: 1, episode: 2}).join('|') === 'Show S01E02|Show', 'episode: SxxEyy first');
ok(F.terms({title: 'נוספרטו', original: 'Nosferatu'}).join('|') === 'נוספרטו|Nosferatu', 'a Latin original name is added');
ok(F.terms({}).length === 0, 'no title, no search');

const sep = F.parseSepia({data: [
  {uuid: 'u1', name: 'Nosferatu (1922)', duration: 5640, url: 'https://tube.example.org/videos/watch/u1', thumbnailPath: '/static/t.jpg', language: {id: 'en'}},
  {uuid: 'u2', name: 'live', isLive: true, url: 'https://a.example/videos/watch/u2'},
  {uuid: 'u3', name: 'nsfw', nsfw: true, url: 'https://a.example/videos/watch/u3'},
  {uuid: 'u4', name: 'bad', url: 'http://plain.example/videos/watch/u4'},
]});
ok(sep.length === 1 && sep[0].host === 'tube.example.org' && sep[0].secs === 5640 && sep[0].lang === 'en', 'Sepia: lives, NSFW and plain http left out');
ok(sep[0].thumb === 'https://tube.example.org/static/t.jpg', 'Sepia: thumbnail on the instance');

const v = {files: [{fileUrl: 'https://t.example/a-1080.mp4', resolution: {id: 1080}, size: 9}, {fileUrl: 'https://t.example/a-2160.mp4', resolution: {id: 2160}, size: 20},
  {fileUrl: 'https://t.example/a-0.mp3', resolution: {id: 0}}], streamingPlaylists: []};
let f = F.bestPeerFile(v);
ok(f && f.height === 1080 && f.kind === 'mp4', 'PeerTube: the best file up to 1080p');
f = F.bestPeerFile({files: [], streamingPlaylists: [{playlistUrl: 'https://t.example/master.m3u8', files: [{fileUrl: 'https://t.example/f-720.mp4', resolution: {id: 720}}]}]});
ok(f && f.url === 'https://t.example/f-720.mp4', 'PeerTube: HLS-only video plays its fragmented MP4');
f = F.bestPeerFile({files: [], streamingPlaylists: [{playlistUrl: 'https://t.example/master.m3u8', files: []}]});
ok(f && f.kind === 'hls', 'PeerTube: the HLS playlist when there are no files');
ok(F.bestPeerFile({files: [], streamingPlaylists: []}) === null, 'PeerTube: nothing to play -> null');

const cm = F.parseCommons({query: {pages: {
  '2': {index: 2, title: 'File:Nosferatu_(1922).webm', imageinfo: [{url: 'https://upload.wikimedia.org/x/Nosferatu.webm', mime: 'video/webm', size: 500, height: 480,
    descriptionurl: 'https://commons.wikimedia.org/wiki/File:Nosferatu.webm', metadata: [{name: 'playtime_seconds', value: 5644.2}]}]},
  '1': {index: 1, title: 'File:Poster.jpg', imageinfo: [{url: 'https://upload.wikimedia.org/x/p.jpg', mime: 'image/jpeg'}]},
}}});
ok(cm.length === 1 && cm[0].title === 'Nosferatu (1922)' && cm[0].secs === 5644 && cm[0].height === 480, 'Commons: video files only, clean title, length');
ok(F.clock(5644) === '1:34:04' && F.clock(65) === '1:05' && F.clock(0) === '', 'clock');
console.log('t_freevid OK (' + n + ' checks)');
