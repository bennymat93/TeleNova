'use strict';
// node src/qa/web/t_ios_rank.js - owner report B1 (iPhone): on an iPhone / iPad a file Safari plays by itself (MP4: H.264 / HEVC /
// AAC) ranks above a file that only the built-in software engine plays (MKV / AVI / TS), whatever the rest of the score says.
// Everywhere else the order is exactly as before. No network, no browser. Ends with "t_ios_rank OK".
const assert = require('assert');
const path = require('path');
const S = require(path.join(__dirname, '..', '..', '..', 'web', 'sources.js'));
let n = 0;
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const ok = (c, m) => { assert.ok(c, m); n++; };
const setUa = (ua, touch) => Object.defineProperty(globalThis, 'navigator', {value: {userAgent: ua, maxTouchPoints: touch || 0}, configurable: true, writable: true});
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
const PC = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';
const IPADOS = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15';

// two Real-Debrid style rows of the same film: the MKV is listed first and scores higher by name (1080p remux), the MP4 is a plain 1080p
const mkv = () => ({label: 'Show.S01E04.1080p.WEB-DL.HEVC.EAC3.mkv', status: 'rd', quality: 1080, lang: '', group: 'rd', url: 'https://x.download.real-debrid.com/d/A/Show.S01E04.mkv'});
const mp4 = () => ({label: 'Show.S01E04.1080p.WEB-DL.H264.AAC.mp4', status: 'rd', quality: 1080, lang: '', group: 'rd', url: 'https://x.download.real-debrid.com/d/B/Show.S01E04.mp4'});
const order = (rows) => S.bestRows(rows, 'he', 0, 0).map((r) => r.label.split('.').pop());

setUa(PC);
eq(order([mkv(), mp4()]).length, 2, 'a PC: both rows are ranked');
const pcFirst = order([mkv(), mp4()])[0];

setUa(IPHONE, 5);
eq(order([mkv(), mp4()]), ['mp4', 'mkv'], 'iPhone: the MP4 first, although the MKV came first in the list');
eq(order([mp4(), mkv()]), ['mp4', 'mkv'], 'iPhone: the same either way round');
const tested = (r, v) => Object.assign(r, {probe: {ok: true, sniff: {v: 2, container: v === 'mkv' ? 'mkv' : 'mp4', video: v === 'mkv' ? 'hevc' : 'h264', audio: [v === 'mkv' ? 'eac3' : 'aac']},
  verdict: v === 'mkv' ? {play: 'no', why: 'container', web: true} : {play: 'yes', why: ''}}});
eq(order([tested(mkv(), 'mkv'), tested(mp4(), 'mp4')]), ['mp4', 'mkv'], 'iPhone: by the tested verdict as well');
const dead = Object.assign(mp4(), {probe: {ok: false, status: 404}});
eq(order([mkv(), dead]), ['mkv', 'mp4'], 'iPhone: a dead MP4 is still last');
const noName = (l) => Object.assign(mkv(), {label: l});
ok(S.recOf(noName('Show.S01E04.1080p.mkv'), 'he', 0, 0).pct < S.recOf(mp4(), 'he', 0, 0).pct, 'iPhone: the recommendation number of an engine-only file is lower');

setUa(IPADOS, 5);
eq(order([mkv(), mp4()]), ['mp4', 'mkv'], 'iPad (desktop-class Safari with touch): the same');

setUa(PC);
eq(order([mkv(), mp4()])[0], pcFirst, 'a PC: the order is what it was');
ok(S.recOf(noName('Show.S01E04.1080p.mkv'), 'he', 0, 0).pct === S.recOf(Object.assign(mkv(), {label: 'Show.S01E04.1080p.mkv'}), 'he', 0, 0).pct, 'a PC: the number does not depend on the device');
setUa(IPHONE, 5);
const iosNum = S.recOf(noName('Show.S01E04.1080p.mkv'), 'he', 0, 0).pct;
setUa(PC);
ok(iosNum < S.recOf(noName('Show.S01E04.1080p.mkv'), 'he', 0, 0).pct, 'the same MKV scores lower on the iPhone than on a PC');
console.log('t_ios_rank OK (' + n + ' checks)');
