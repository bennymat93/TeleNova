'use strict';
// node src/qa/web/t_best_1141.js - 11.14.1, the owner's rule for the best card of the links list: "If there are
// subtitles then the quality condition is medium and up. Define a mechanism that checks the quality, checks whether
// there are built-in Hebrew subtitles; if there are, medium quality is enough; if not, high quality only."
//  - Hebrew subtitles inside + 720p or more -> qualifies; without them only 1080p or more; speed medium or better in
//    both (recOf's speed points >= 12.5 of 25, from a measured rate)
//  - a quality, Hebrew subtitles or speed not known yet is "wait": the sheet checks the first few such links (the link
//    test: the file's header gives the picture size and the subtitle tracks, the read gives the rate) and the link does
//    not take the card before the check answers; the card changes when it answers
//  - web/sources.js heCardState / heCardOk / heCardPick / heCardWait, sniff w / h; Kodi bnwin_core.best_ok / best_index
// No network, no browser. Ends with "t_best_1141 OK".
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const ROOT = path.join(__dirname, '..', '..', '..');
const WEB = path.join(ROOT, 'web');
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };

const S = require(path.join(WEB, 'sources.js'));
S.bestRows([], '', 0, 0);                         // no measured connection, no running time
const FAST = {ok: true, mbit: 20};
const row = (o) => Object.assign({label: 'Movie.2023.1080p.WEB-DL.mkv', quality: 1080, status: 'tg', size: 0}, o);

// ---- 1. the rule on known values
ok(S.heCardOk(row({label: 'Movie.2023.720p HebSub', quality: 720, probe: FAST})), 'Hebrew subtitles inside + 720p + measured fast: qualifies');
ok(S.heCardOk(row({label: 'Movie.2023.720p מתורגם', quality: 720, probe: FAST})), 'the Hebrew word for translated counts too');
ok(!S.heCardOk(row({label: 'Movie.2023.720p.WEB-DL', quality: 720, probe: Object.assign({sniff: {trk: true, slang: []}}, FAST)})), 'no Hebrew subtitles inside + 720p: not enough');
eq(S.heCardState(row({label: 'Movie.2023.720p ללא תרגום', quality: 720})), 'no', '"no subtitles" in the name + 720p: decided without a check');
ok(S.heCardOk(row({probe: FAST})), 'no Hebrew subtitles inside + 1080p (high): qualifies');
ok(S.heCardOk(row({label: 'Movie.2023.2160p.REMUX', quality: 2160, probe: FAST})), 'no Hebrew subtitles inside + 4K: qualifies');
ok(!S.heCardOk(row({label: 'Movie.2023.480p HebSub', quality: 480, probe: FAST})), 'Hebrew subtitles inside + 480p: below medium');
eq(S.heCardState(row({label: 'Movie.2023.480p', quality: 480})), 'no', '480p: decided without a check');
ok(!S.heCardOk(row({probe: {ok: true, mbit: 1}})), '1080p measured far too slow: no');
eq(S.heCardState(row({probe: {ok: true, mbit: 1}})), 'no', 'a measured slow link is a known no');
eq(S.heCardState(row({dead: true})), 'no', 'a dead link: no');
eq(S.heCardState(row({probe: {ok: false, status: 404}})), 'no', 'a failed test: no');

// ---- 2. unknown values wait for a check
eq(S.heCardState(row()), 'wait', '1080p, speed not measured: wait (no guess)');
eq(S.heCardState(row({label: 'Movie.2023 HebSub', quality: 0, probe: null, hash: 'h1', p2p: {state: 'verified', rate: 3e6}})), 'wait', 'quality not known (measured fast, Hebrew subtitles): wait');
eq(S.heCardState(row({label: 'Movie.2023.720p.WEB-DL', quality: 720, hash: 'h2', p2p: {state: 'verified', rate: 3e6}})), 'wait', '720p, Hebrew subtitles not known: wait');
S.bestRows([], '', 50e6, 0);                      // only this connection's speed is known (fast): the link's own rate is not
eq(S.heCardState(row()), 'wait', 'a fast connection alone does not say the link is fast: wait');
S.bestRows([], '', 2e6, 0);                       // a connection too slow for 1080p (6 Mbit)
eq(S.heCardState(row()), 'no', 'a connection known to be too slow: no, without a check');
S.bestRows([], '', 0, 0);
eq(S.recOf(row(), '', 0, 0).speedBy, '', 'recOf: nothing measured');
eq(S.recOf(row({probe: FAST}), '', 0, 0).speedBy, 'link', 'recOf: the link\'s rate measured');
eq(S.recOf(row(), '', 5e6, 0).speedBy, 'line', 'recOf: only the connection measured');

// an unknown link never takes the card before its check answers; a known one may meanwhile
{
  const u = row({label: 'Movie.2023.1080p HebSub U'});                                          // speed not measured
  const k = row({label: 'Movie.2023.1080p.Plain K', probe: FAST});                            // known, qualifies
  eq(S.heCardPick([u], () => true), null, 'only an unknown link: no card by the rule (the old choice)');
  eq(S.heCardPick([u, k], () => true), k, 'an unknown link ranked first does not take the card; a known one may');
  eq(S.heCardWait([u, k], () => true, (r) => !r.probe), [u], 'the card waits on the unknown link: a check for it');
  u.probe = FAST;                                                                             // the check answers: fast
  eq(S.heCardWait([u, k], () => true, (r) => !r.probe), [], 'answered: nothing to wait on');
  eq(S.heCardPick([u, k], () => true), u, 'the card changes when the check answers (Hebrew subtitles inside first)');
}

// ---- 3. the check reads the file's header: picture size and subtitle tracks
const el = (id, body) => { const b = [].concat(body); return id.concat([0x80 | b.length], b); };
const str = (t) => Array.from(Buffer.from(t, 'latin1'));
const u16 = (x) => [x >> 8, x & 255];
function mkv(w, h, subLang) {
  const video = el([0xae], [].concat(el([0x83], [1]), el([0x86], str('V_MPEG4/ISO/AVC')), el([0xe0], [].concat(el([0xb0], u16(w)), el([0xba], u16(h))))));
  const sub = subLang ? el([0xae], [].concat(el([0x83], [0x11]), el([0x86], str('S_TEXT/UTF8')), el([0x22, 0xb5, 0x9c], str(subLang)))) : [];
  const head = [0x1a, 0x45, 0xdf, 0xa3, 0x80];
  return new Uint8Array(head.concat(el([0x16, 0x54, 0xae, 0x6b], video.concat(sub)), new Array(64).fill(0)));
}
function mp4(w, h) {
  const box = (t, body) => { const len = 8 + body.length; return [len >>> 24, (len >> 16) & 255, (len >> 8) & 255, len & 255].concat(str(t), body); };
  const tkhd = (W, H) => box('tkhd', [0, 0, 0, 3].concat(new Array(20).fill(0), new Array(52).fill(0), u16(W), [0, 0], u16(H), [0, 0]));
  const moov = box('moov', box('trak', tkhd(0, 0)).concat(box('trak', tkhd(w, h).concat(box('avc1', new Array(8).fill(0))))));
  return new Uint8Array(box('ftyp', str('isom').concat([0, 0, 0, 0])).concat(moov, new Array(64).fill(0)));
}
{
  const a = S.sniff(mkv(1920, 800, 'heb'));
  eq([a.container, a.w, a.h, a.slang, a.trk], ['mkv', 1920, 800, ['he'], true], 'Matroska: the video track\'s size and the Hebrew subtitle track');
  const b = S.sniff(mp4(1280, 720));
  eq([b.container, b.w, b.h], ['mp4', 1280, 720], 'MP4: the video track\'s tkhd size (the sound track\'s 0 x 0 skipped)');
  const c = S.sniff(new Uint8Array(200));
  eq([c.w, c.h], [undefined, undefined], 'no header: no size');
  eq(S.mkvSubs(mkv(1280, 720, 'eng')), ['en'], 'mkvSubs still gives the subtitle languages alone');

  // a link whose name says nothing: the check fills in the quality and the subtitles
  const x = row({label: 'Movie.2023.WEB-DL', quality: 0});
  eq(S.heCardState(x), 'wait', 'nothing known: wait');
  x.probe = {ok: true, mbit: 20, sniff: a};
  eq(S.heCardParts(x), {q: 1080, he: 'yes', sp: 'yes'}, 'answered: 1920x800 is 1080p, a Hebrew track, fast');
  ok(S.heCardOk(x), 'and it qualifies');
  const y = row({label: 'Movie.2023.WEB-DL', quality: 0, probe: {ok: true, mbit: 20, sniff: S.sniff(mkv(1280, 536, 'eng'))}});
  eq(S.heCardParts(y), {q: 720, he: 'no', sp: 'yes'}, '1280x536 is 720p; the track list holds no Hebrew');
  eq(S.heCardState(y), 'no', '720p without Hebrew subtitles: no');
  const z = row({label: 'Movie.2023.720p.WEB-DL', quality: 720, probe: {ok: true, mbit: 20, sniff: S.sniff(mkv(1280, 720, 'heb'))}});
  eq(S.heCardState(z), 'yes', '720p, the check found a Hebrew track inside: yes');
  const f = row({label: 'Movie.2023.1080p.WEB-DL', quality: 1080, probe: {ok: true, mbit: 20, sniff: b}});
  eq(S.heCardParts(f).q, 720, 'the file\'s own size beats the name (named 1080p, the header says 1280x720)');
  eq(S.heCardState(f), 'no', 'so without Hebrew subtitles it does not qualify');
  const nc = row({label: 'Movie.2023.WEB-DL', quality: 0, probe: {ok: null}});
  eq(S.heCardState(nc), 'wait', 'a check that could not read the file (no CORS) leaves it unknown');
  eq(S.heCardWait([nc], () => true, (r) => !r.probe), [], 'and the card does not wait on it again');
  ok(!S.heCardOk(nc), 'it never takes the card');
}

// ---- 4. the checks: the first few in the list's order, usable ones only
{
  const rows = [];
  for (let i = 0; i < 10; i++) rows.push(row({label: 'Movie.2023.1080p.R' + i}));
  const w = S.heCardWait(rows, () => true, (r) => !r.probe);
  eq(w, rows.slice(0, 6), 'the first 6 unknown links, in the list\'s order');
  eq(S.heCardWait(rows, () => true, (r) => !r.probe, 2), rows.slice(0, 2), 'n = 2: the first 2');
  eq(S.heCardWait(rows, (r) => r !== rows[0], (r) => !r.probe, 2), rows.slice(1, 3), 'a link the card may not take is not checked');
  rows[0].probe = FAST; rows[1].probe = {ok: true, mbit: 1};
  eq(S.heCardWait(rows, () => true, (r) => !r.probe, 3), [rows[2]], 'known links (yes or no) are not checked; the window does not slide past the first few');
  eq(S.heCardWait([row({label: 'Movie.2023.480p', quality: 480})], () => true, () => true), [], 'a known "no" is never checked');
}

// ---- 5. the sheet: the card's checks go to the link test, automatic play waits for them
{
  const src = fs.readFileSync(path.join(WEB, 'sources.js'), 'utf8');
  ok(/const heWait = heHold \? \[\] : heCardWait\(hePool, usable, \(r\) => testable\(r\) && !r\.probe && !heDone\.has\(rowKey\(r\)\)\);/.test(src), 'the card asks the link test about the links it waits on');
  ok(/if \(heWait\.length\) tester\.add\(heWait\.filter\(\(r\) => !testingKeys\.has\(rowKey\(r\)\)\), rowKey\);/.test(src), 'through the same tester as "Test links"');
  ok(/testingKeys\.delete\(k\); r\.testing = false; heDone\.add\(k\);/.test(src), 'a link whose test ended is not waited on again');
  ok(/function stopTests\(\) \{ heHold = true;/.test(src), '"Stop" also stops the card\'s checks');
  ok(/const early = heWait\.length \? null :/.test(src), 'automatic play does not start early while the card waits');
  ok(/if \(!dims\.h && \/\^\(\?:mp4\|mov\)\$\/\.test\(out\.container\)\) mp4Dims\(b, s, dims\);/.test(src), 'sniff reads the MP4 size');
  ok(src.indexOf('// 11.14.1 (owner: "If there are subtitles') > 0, 'the rule is marked with the owner\'s words');
}

// ---- 6. the Kodi twin (bnwin_core.best_ok / best_index): known values only (the name / plot)
{
  const lib = path.join(ROOT, 'src', 'plugin.video.nova', 'resources', 'lib');
  const py = [
    'import sys, json', 'sys.path.insert(0, ' + JSON.stringify(lib) + ')', 'import bnwin_core as c',
    'b = lambda gs: [r["file"] for r in c.ladder_rows(gs) if r["best"]]',
    'it = lambda f, l: {"file": f, "label": l}',
    'out = [b([("telescope", "A", [it("a", "Film.720p מתורגם")]), ("telescope", "B", [it("b", "Film.1080p")])]),',
    '       b([("telescope", "A", [it("a", "Film.720p")]), ("telescope", "B", [it("b", "Film.1080p")])]),',
    '       b([("telescope", "A", [it("a", "Film.720p")]), ("telescope", "B", [it("b", "Film.480p")])])]',
    'print(json.dumps(out))',
  ].join('\n');
  const x = cp.spawnSync('python3', ['-c', py], {encoding: 'utf8'});
  if (x.error) console.log('(python3 not found: the Kodi check skipped)');
  else {
    assert.strictEqual(x.status, 0, x.stderr);
    eq(JSON.parse(x.stdout.trim()), [['a'], ['b'], ['a']], 'Kodi: subs + 720p qualifies; 720p without subs loses to 1080p; none -> the first row as before');
  }
}
console.log('t_best_1141 OK (' + n + ' checks)');
