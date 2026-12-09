'use strict';
// node src/qa/web/t_leftovers703.js - 7.0.2 leftovers + V7.1 hooks in the link / player / Telegram / transfer files:
// link filter tiers + reasons (matcher, IA year, group cap, preference), the "hidden" count, the slow-host warning,
// YouTube private / not embeddable / age-restricted filter, the fast-start chain (warm / take / left), the Stremio
// add-on cap 40, RD own-account search, the AI badge after a failure, the mid-play nudge, VAD mimes, transfer
// exclusions + expiry text + scanQr, the in-app name dialog, floodSleepThreshold 0. Mocks only.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
const S = require(path.join(WEB, 'sources.js'));
const P = require(path.join(WEB, 'player.js'));
const M = require(path.join(WEB, 'matcher.js'));
const R = require(path.join(WEB, 'rd.js'));
const E = require(path.join(WEB, 'subengine.js'));
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const src = (f) => fs.readFileSync(path.join(WEB, f), 'utf8');

(async () => {
  // ---- tiers
  eq(S.tierOf({probe: {ok: true}}), 'verified', 'tested ok = verified');
  eq(S.tierOf({verified: true}), 'verified', 'kept good start = verified');
  eq(S.tierOf({}), 'pending', 'untested = pending');
  eq(S.tierOf({probe: {ok: false}}), 'rejected', 'dead = rejected');
  eq(S.tierOf({why: ['format']}), 'rejected', 'hard reason = rejected');
  eq(S.tierOf({probe: {ok: true}}, true), 'rejected', 'hidden now = rejected');
  // ---- every hidden row counted once; the reasons add up to the count (7.0.2 "hidden 1 instead of 2")
  const hc = S.hiddenCount([{w: 'failed'}, {w: 'pref'}, {w: 'cap'}, {w: 'failed'}]);
  eq(hc.n, 4, 'hidden count');
  eq(Object.values(hc.why).reduce((a, b) => a + b, 0), hc.n, 'reasons add up to the count');
  eq(S.GROUP_CAP, 40, 'group cap 40');
  // ---- pre-stage reasons (matcher / IA year) survive judge
  eq(S.judge({label: 'Film.2010.1080p.mkv', pre: ['year'], group: 'ia'}, {title: 'Film', year: 2010}).includes('year'), true, 'pre year kept');
  eq(S.judge({label: 'Film.1999.mkv', pre: ['year']}, {title: 'Film', year: 2010}).filter((w) => w === 'year').length, 1, 'year once');
  eq(M.rejectWhy(['year 2001 != 2005']), 'year', 'matcher year -> year');
  eq(M.rejectWhy(['trailer/sample']), 'trailer', 'matcher trailer');
  eq(M.rejectWhy(['too small']), 'tiny', 'matcher tiny');
  eq(M.rejectWhy(['episode 3 != 4']), 'episode', 'matcher episode');
  eq(M.rejectWhy(['title 0.40', 'title mismatch']), 'offtopic', 'matcher title');
  eq(M.rejectWhy(['not a video']), 'format', 'matcher not video');
  // ---- slow host: 40 KB/s (0.3 Mbit) never "highly recommended"
  const slow = S.recOf({probe: {ok: true, mbit: 0.3, verdict: {play: 'yes'}}, quality: 1080, status: 'direct', lang: 'he'}, 'he', 0, 0);
  ok(slow.slow && slow.flags.includes('slow'), 'slow flag');
  ok(slow.tier !== 'top' && slow.tier !== 'good', 'slow is at most fair: ' + slow.tier);
  const fast = S.recOf({probe: {ok: true, mbit: 40, verdict: {play: 'yes'}}, quality: 1080, status: 'direct', lang: 'he'}, 'he', 0, 0);
  eq(fast.slow, false, 'fast host not slow');
  eq(fast.tier, 'top', 'fast tested host is top');
  // ---- My sources rows (direct urls only, year reason)
  const ms = S.mysrcToRows([{title: 'Film 2010', url: 'https://x/a.mp4', source: 'Mine'}, {title: 'Film 1990', url: 'https://x/b.mp4'}, {title: 'no url', id: 'tt1'}, {title: 'bad', url: 'javascript:x'}], {year: 2010});
  eq(ms.length, 2, 'only http rows');
  eq(ms[0].pre, undefined, 'right year no reason');
  eq(ms[1].pre, ['year'], 'other year: a reason, not dropped');
  // ---- YouTube filter
  eq(S.ytItemWhy({status: {privacyStatus: 'private'}}), 'private', 'private');
  eq(S.ytItemWhy({status: {privacyStatus: 'unlisted', embeddable: true}}), 'private', 'unlisted');
  eq(S.ytItemWhy({status: {privacyStatus: 'public', embeddable: false}}), 'private', 'not embeddable');
  eq(S.ytItemWhy({status: {privacyStatus: 'public', embeddable: true}, contentDetails: {contentRating: {ytRating: 'ytAgeRestricted'}}}), 'private', 'age restricted');
  eq(S.ytItemWhy({status: {privacyStatus: 'public', embeddable: true}}), '', 'public ok');
  eq(S.ytItemWhy(undefined), 'private', 'missing from answer = private/deleted');
  eq(S.ytOembedWhy(401), 'private', 'oembed 401'); eq(S.ytOembedWhy(200), '', 'oembed 200'); eq(S.ytOembedWhy(500), '', 'oembed 5xx unknown');
  const mem = {}; const store = {get: (k, d) => (k in mem ? mem[k] : d), put: (k, v) => { mem[k] = v; }};
  let seenH = null, calls = 0;
  const f = async (u, i) => { calls++; seenH = i; ok(!/key=/i.test(u), 'key never in the URL'); return {ok: true, json: async () => ({items: [{id: 'aaaaaaaaaaa', status: {privacyStatus: 'public', embeddable: true}}, {id: 'bbbbbbbbbbb', status: {privacyStatus: 'public', embeddable: false}}]})}; };
  const r1 = await S.ytCheck(['aaaaaaaaaaa', 'bbbbbbbbbbb', 'ccccccccccc', 'bad'], {key: 'K', fetch: f, store, now: () => 1000});
  eq(r1, {aaaaaaaaaaa: '', bbbbbbbbbbb: 'private', ccccccccccc: 'private'}, 'videos.list verdicts');
  eq(seenH.headers['X-Goog-Api-Key'], 'K', 'key in a header');
  await S.ytCheck(['aaaaaaaaaaa', 'bbbbbbbbbbb'], {key: 'K', fetch: f, store, now: () => 2000});
  eq(calls, 1, 'cached: no second call');
  const r2 = await S.ytCheck(['ddddddddddd', 'eeeeeeeeeee'], {helper: async (u) => (/dddd/.test(decodeURIComponent(u)) ? {ok: false, status: 401} : {ok: true, status: 200}), store: {get: () => ({}), put() {}}, now: () => 1});
  eq(r2, {ddddddddddd: 'private', eeeeeeeeeee: ''}, 'oEmbed path through the helper');
  const r3 = await S.ytCheck(['fffffffffff'], {helper: async () => { throw new Error('net'); }, store: {get: () => ({}), put() {}}});
  eq(r3, {}, 'no answer: left as it is');
  // ---- fast-start chain: warm / take / left
  const rows = [{url: 'a'}, {url: 'b'}, {url: 'c', status: 'rd'}, {url: 'd'}];
  const resolved = [];
  let gate = null;
  const ch = S.linkChain({first: {url: 'f'}, rows, max: 10, resolve: (x) => { resolved.push(x.url); return x.url === 'a' ? new Promise((r) => { gate = r; }) : {url: x.url}; }});
  eq(ch.left(), 4, 'left 4');
  eq(ch.warm(3), 2, 'warm skips the RD row (never adds a magnet)');
  eq(ch.left(), 4, 'warm changes nothing in the queue');
  eq(ch.n(), 1, 'warm does not count a try');
  const nx = ch.next();                                  // during the warm of a: not null, it awaits the same promise
  setTimeout(() => gate({url: 'a!'}), 20);
  const got = await nx;
  ok(got && got.url === 'a!' && got.row.url === 'a', 'next during warm reuses the warm');
  eq(resolved.filter((u) => u === 'a').length, 1, 'a resolved once');
  const tk = await ch.take(rows[3]);
  ok(tk && tk.row.url === 'd' && ch.tried().has(rows[3]), 'take resolves out of order and marks tried');
  eq(await ch.take(rows[3]), null, 'take twice: null');
  const nb = await ch.next();
  eq(nb.row.url, 'b', 'next continues with b (warmed)');
  eq(resolved.filter((u) => u === 'b').length, 1, 'b resolved once (warm reused)');
  ch.stopWarm();
  // ---- V10 P6 (flag race): the second link is opened ahead; its byte check travels with it
  for (const [said, want] of [[null, 'b|P'], [{pre: null, probe: 1}, 'b|null'], [{bad: 'failed'}, 'c|cold']]) {
    const c6 = S.linkChain({first: {url: 'a'}, rows: [{url: 'b'}, {url: 'c'}], resolve: (x) => ({url: x.url, pre: 'cold'}),
      ahead: async (x) => (x.url === 'b' ? {url: 'b', pre: 'P', settle: () => said} : {cold: true})});
    c6.warm(2);
    const g = await c6.next('failed');
    eq(g.url + '|' + g.pre, want, 'race: the second link, its check ' + JSON.stringify(said));
  }
  // ---- the AI badge after a failure
  eq(P.aiLookOf({engOn: false, legacy: {phase: 'failed'}}), 'err', 'legacy failed = err (even while the start awaits)');
  eq(P.aiLookOf({engOn: false, legacy: {phase: 'listening', err: {code: 'x'}}}), 'err', 'legacy phase with err = err');
  eq(P.aiLookOf({engOn: false, legacy: {phase: 'listening', err: null}}), 'prep', 'listening = prep');
  eq(P.aiLookOf({engOn: true, eng: {phase: 'preroll', err: {code: 'quota'}}}), 'err', 'engine err field = err');
  eq(P.aiLookOf({engOn: true, eng: {phase: 'error'}}), 'err', 'engine error');
  eq(P.aiLookOf({engOn: true, eng: {phase: 'preparing'}}), 'prep', 'engine preparing');
  eq(P.aiLookOf({engOn: true, eng: {phase: 'on'}}), 'on', 'engine on');
  // ---- the mid-play stall ladder: nudge at 8 s, reload at 25 s, fail after
  const st = {mark: null, since: 0, nudged: false, retried: false};
  eq(P.stallStep(st, 0, 10), '', 'first');
  eq(P.stallStep(st, 7000, 10), '', '7 s nothing');
  eq(P.stallStep(st, 8000, 10), 'nudge', '8 s nudge');
  eq(P.stallStep(st, 9000, 10.1), '', 'the nudge step resets the clock');
  eq(P.stallStep(st, 20000, 10.1), '', 'no second nudge (no real progress)');
  eq(P.stallStep(st, 34100, 10.1), 'reload', 'reload at 25 s');
  eq(P.stallStep(st, 60000, 10.1), 'fail', 'then fail');
  const st2 = {mark: null, since: 0};
  P.stallStep(st2, 0, 1); P.stallStep(st2, 8000, 1); P.stallStep(st2, 9000, 5);
  eq(st2.nudged, false, 'real progress re-arms the nudge');
  // ---- VAD: every decodable audio type
  ok(E._vadMime('audio/aac') && E._vadMime('audio/mp4') && E._vadMime('audio/mpeg') && E._vadMime('audio/webm;codecs=opus'), 'vad mimes');
  ok(!E._vadMime('video/mp4') && !E._vadMime('audio/mpegurl') && !E._vadMime(''), 'not vad');
  // ---- RD own-account search (no indexer)
  const own = R.matchOwn([{filename: 'The.Film.2010.1080p.mkv', download: 'https://rd/d/1', filesize: 5}, {filename: 'Other.mkv', download: 'https://rd/d/2'}, {id: 'T1', filename: 'The Film 2010 Pack', bytes: 9, status: 'downloaded'}], 'the film');
  eq(own.length, 2, 'two matches');
  eq(own[0].url, 'https://rd/d/1', 'download row has url');
  eq(own[1].kind, 'torrent', 'torrent row');
  eq(R.matchOwn([{filename: 'x'}], ''), [], 'empty query');
  // ---- source contracts
  const SS = src('sources.js');
  ok(/const ADDON_CAP = 40;/.test(SS) && /src_addons_full/.test(SS) && !/slice\(0, 12\)/.test(SS), 'add-on cap 40 with a message');
  ok(/start\('mysrc'/.test(SS), 'My sources rows in the link search');
  ok(/withTimeout\(TN\.net && TN\.net\.fetch \? TN\.net\.fetch\(u, \{prio: 'play'/.test(SS), 'iaFile has a 15 s cap');
  ok(/TN\.loadAi \? TN\.loadAi\(\) : TN\.loadScript\('subengine\.js'\)/.test(SS), 'AI prefetch loads the engine');
  ok(/chain\.warm\(2\)/.test(SS) && /left: \(\) => chain\.left\(\)/.test(SS), 'warm wired, links.left exposed');
  for (const k of ['src_slow', 'src_tier_pending', 'src_why_cap', 'src_why_pref', 'src_why_private', 'src_mysrc', 'src_addons_full']) eq((SS.match(new RegExp('\\b' + k + ': ', 'g')) || []).length, 3, k + ' in he/en/ru');
  const TG = src('tg.js');
  ok(/floodSleepThreshold: 0/.test(TG), 'floodSleepThreshold 0');
  ok(/finally \{ linkBusy = false; \}/.test(TG), 'linkBusy cleared in finally');
  ok(/doResume\(\)\.catch\(/.test(TG), 'resume never rejects');
  const U = src('users_ui.js');
  ok(!/root\.prompt\(/.test(U), 'no prompt() in users_ui');
  ok(/function textBox\(/.test(U) && /ArrowDown/.test(U), 'in-app text dialog with remote keys');
  ok(/\.pl-line\.pl-sync\{display:grid/.test(src('player.css')), 'sync row grid');
  // ---- transfer
  globalThis.TN = undefined;
  if (!globalThis.crypto || !globalThis.crypto.subtle) globalThis.crypto = require('crypto').webcrypto;
  require(path.join(WEB, 'transfer.js'));
  const X = globalThis.TNTransfer;
  ok(typeof X.scanQr === 'function', 'TNTransfer.scanQr exported');
  eq(X.leftText(X.codeEnd(undefined, 0), 0), '10:00', 'no exp: 10 minutes, not undefined');
  eq(X.leftText(X.codeEnd('x', 0), 0), '10:00', 'bad exp');
  eq(X.leftText(X.codeEnd(90, 0), 0), '1:30', 'exp in seconds');
  eq(X.leftText(X.codeEnd(1e13 + 60000, 1e13), 1e13), '1:00', 'exp in ms');
  const ls = {_k: ['tn_errlog', 'tn_boot', 'tn_x', 'bn_y', 'other'], get length() { return this._k.length; }, key(i) { return this._k[i]; }};
  eq(X.lsKeys(ls), ['tn_x', 'bn_y'], 'error log / boot record stay local');
  const C = X._core || X;
  eq(C.classify('tn_mysrc_tokens'), 'never', 'My-sources tokens never travel in the plain parts');
  eq(C.classify('tn_errlog'), 'never', 'errlog never');
  eq(C.classify('tn_mysrc'), 'copy', 'My-sources rows travel');
  const TS = src('transfer.js');
  ok(/x_send_qr_intro/.test(TS) && /cancelB\.hidden = true/.test(TS) && /x_qr_wait_peer/.test(TS) && /x_send_here/.test(TS), 'QR mode texts, one cancel, receiver status, send-here entry');
  ok(/onblocked/.test(TS), 'undo db cannot hang');
  for (const k of ['x_qr_no', 'x_send_qr_intro', 'x_qr_wait_peer', 'x_send_here']) eq((TS.match(new RegExp('\\b' + k + ': ', 'g')) || []).length, 3, k + ' in he/en/ru');
  console.log('t_leftovers703: ' + n + ' passed');
})().catch((e) => { console.error(e); process.exit(1); });
