'use strict';
// node src/qa/web/t_heb_embedded.js - 11.6.0 (owner 17/12): "if there are embedded Hebrew subtitles, the translation tools
// stay completely off". A track of the file itself in the viewer's language is put on screen and nothing translates by
// itself (no pre-roll card / hold / engine / head start, no free translators, no improvement pass); the AI button stays
// the viewer's own choice; an empty track (no line in 2 minutes) or a row that promised a track the list does not hold
// falls back to the usual flow with the reason logged. The app's own player (Media3 / libVLC) lists its tracks through
// the bridge (nativeplay.js subtitles / selectSubtitle / cueSeen). No network, no browser. Ends with "t_heb_embedded OK".
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..', '..');
const WEB = path.join(ROOT, 'web');
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };

(async () => {
  // ---- 1. the pure parts of player.js
  const P = require(path.join(WEB, 'player.js'));
  eq(['heb', 'iw', 'he-IL', 'HE', 'he_IL', 'eng', 'rus', 'und', ''].map((c) => P.embLangOf(c)), ['he', 'he', 'he', 'he', 'he', 'en', 'ru', '', ''], 'track tags -> 2-letter codes');
  eq([P.embLangOf('', 'Track 2 - [Hebrew]'), P.embLangOf('', 'עברית'), P.embLangOf('', 'SDH English'), P.embLangOf('und', 'Russian Forced'), P.embLangOf('', 'Track 3')],
    ['he', 'he', 'en', 'ru', ''], 'a track with no tag: its name (libVLC gives names only)');
  ok(P.embLangOf('', 'Theatrical cut') === '' && P.embLangOf('', 'Hebrews') === 'he', 'names: whole words only for the short forms');

  // what the row said, before the track list can be read
  eq([P.embHint({dst: 'he', meta: {embeddedHe: true}}), P.embHint({dst: 'he', sniff: {subs: true, he: true}}), P.embHint({dst: 'en', meta: {embeddedHe: true}})],
    [true, true, false], 'the link test said a Hebrew track is inside (for the Hebrew viewer only)');
  eq([P.embHint({dst: 'he', sniff: {slang: ['en', 'heb']}}), P.embHint({dst: 'he', sniff: {slang: ['en'], subs: true, he: true}, meta: {embeddedHe: true}}),
    P.embHint({dst: 'he', sniff: {slang: []}, row: {st: 'yes', langs: ['he']}})], [true, false, false], 'the file\'s own track list, when it was read, decides alone');
  eq([P.embHint({dst: 'he', row: {st: 'yes', langs: ['he', 'en']}}), P.embHint({dst: 'ru', row: {st: 'yes', langs: ['he']}}), P.embHint({dst: 'he', row: {st: 'no', langs: []}}), P.embHint({})],
    [true, false, false, false], 'the row\'s name / caption (sources.js embSubs)');
  // with the real embSubs of sources.js
  const SRC = require(path.join(WEB, 'sources.js'));
  ok(P.embHint({dst: 'he', row: SRC.embSubs({label: 'Movie.2023.1080p.WEB-DL HebSub'})}) && !P.embHint({dst: 'he', row: SRC.embSubs({label: 'Movie.2023.1080p.WEB-DL'})}),
    'a row named "HebSub" says so; a bare release name says nothing');

  // one look at the track list
  const tr = {lang: 'he'};
  eq(P.embDecide({track: tr, hint: false, readable: false}), 'on', 'a track in the language: on at once (even before the metadata)');
  eq(P.embDecide({track: null, hint: false, readable: true, since: 99999}), '', 'nothing said, nothing found: not this case (the usual flow)');
  eq(P.embDecide({track: null, hint: true, readable: false}), 'wait', 'the row says so, the list cannot be read yet: no AI yet');
  eq(P.embDecide({track: null, hint: true, readable: true, since: 1000}), 'wait', 'a <video>\'s in-band tracks may still be added (grace)');
  eq(P.embDecide({track: null, hint: true, readable: true, since: P.EMB_GRACE_MS}), 'none', 'the list holds none: fallback (logged)');
  eq(P.embDecide({track: null, hint: true, readable: true, since: 0, grace: 0}), 'none', 'hls.js / the app\'s player give the whole list at once: no grace');

  // the 2-minute check of the track on screen
  eq([P.embEmpty({played: 30, cues: 0}), P.embEmpty({played: 119.9, cues: 0}), P.embEmpty({played: 120, cues: 0})], ['wait', 'wait', 'empty'], 'no line in 2 minutes of playback: empty');
  eq([P.embEmpty({played: 5, cues: 3}), P.embEmpty({played: 200, cues: 1})], ['ok', 'ok'], 'a line seen: fine (the check ends)');
  eq([P.embEmpty({played: 60, cues: null}), P.embEmpty({played: 130, cues: null})], ['wait', 'ok'], 'cannot be told (an older app, libVLC): never called empty');
  ok(P.EMB_CHECK_S === 120, 'the owner\'s 2 minutes');

  // ---- 2. nativeplay.js: the app player's tracks and the lines its chosen track showed
  const win = new EventTarget();
  globalThis.addEventListener = win.addEventListener.bind(win);
  globalThis.removeEventListener = win.removeEventListener.bind(win);
  const doc = {documentElement: {classList: {add() {}, remove() {}}}, createElement: () => ({style: {}, setAttribute() {}, remove() {}, innerHTML: ''})};
  globalThis.document = doc;
  const video = () => {
    const v = new EventTarget();
    Object.assign(v, {ownerDocument: doc, style: {visibility: ''}, volume: 1, muted: false, textTracks: [], parentNode: {insertBefore() {}}, pause() {}, load() {}, removeAttribute() {}, play() {}});
    return v;
  };
  const send = (detail) => win.dispatchEvent(new CustomEvent('tn-nplayer', {detail}));
  const cmds = [];
  globalThis.TeleNovaNative = {player: {v: 1, caps: async () => ({v: 1, engine: 'media3', containers: ['mkv']}), open: async () => ({id: 3}), cmd: async (id, name, value) => { cmds.push([name, value]); }}};
  delete require.cache[require.resolve(path.join(WEB, 'nativeplay.js'))];
  const N = require(path.join(WEB, 'nativeplay.js'));
  const h = await N.attach(video(), 'https://a.example/f.mkv', {langs: ['he'], paused: true});
  ok(h.cueSeen() === null, 'nothing known yet: null');
  send({id: 3, ev: 'ready', dur: 3600, w: 1920, h: 800, pics: true, tracks: [{id: 0, type: 'audio', lang: 'en', on: true}, {id: 2, type: 'sub', lang: 'en', title: 'English', on: true},
    {id: 3, type: 'sub', lang: 'he', title: '', on: false}]});
  eq(h.subtitles().map((x) => [x.id, x.lang, x.on]), [[2, 'en', true], [3, 'he', false]], 'the bridge lists its subtitle tracks with their languages');
  ok(h.cueSeen() === 0, 'a bridge that reports picture cues: 0 lines seen is a real 0');
  await h.selectSubtitle(3);
  eq([cmds[cmds.length - 1], h.subtitles().map((x) => x.on)], [['sub', 3], [false, true]], 'selectSubtitle: the bridge is told, the mark moves');
  send({id: 3, ev: 'cues', lines: [], pics: 0});
  ok(h.cueSeen() === 0, 'an empty cue change is no line');
  send({id: 3, ev: 'cues', lines: [], pics: 1});
  send({id: 3, ev: 'cues', lines: ['שלום'], pics: 0});
  ok(h.cueSeen() === 2, 'a picture cue (PGS) and a text line both count');
  await h.selectSubtitle(2);
  ok(h.cueSeen() === 0, 'counted again from the choice of a track');
  h.detach();
  const h2 = await N.attach(video(), 'https://a.example/g.mkv', {});
  send({id: 3, ev: 'ready', dur: 10, tracks: [{id: 1, type: 'sub', lang: '', title: 'Hebrew', on: true}]});
  ok(h2.cueSeen() === null, 'an older bridge (no pics) and no line yet: cannot be told (a PGS track is never called empty)');
  send({id: 3, ev: 'cues', lines: ['x']});
  ok(h2.cueSeen() === 1, 'a text line from an older bridge still counts');
  ok(P.embLangOf(h2.subtitles()[0].lang, h2.subtitles()[0].title) === 'he', 'a libVLC track named "Hebrew" is a Hebrew track');
  h2.detach();
  delete globalThis.TeleNovaNative;

  // ---- 3. subs.js S.auto: a track that proved empty is skipped (skipEmbedded)
  const S = require(path.join(WEB, 'subs.js'));
  const tracks = [{kind: 'subtitles', label: 'עברית', language: 'he', mode: 'disabled'}];
  S.detach = () => {};
  const got = await S.auto({textTracks: tracks}, {lang: 'he'}, {embeddedOnly: true});
  ok(got && got.embedded && tracks[0].mode === 'showing', 'the file\'s Hebrew track is selected');
  tracks[0].mode = 'disabled';
  ok((await S.auto({textTracks: tracks}, {lang: 'he'}, {embeddedOnly: true, skipEmbedded: true})) === null && tracks[0].mode === 'disabled', 'skipEmbedded: not taken again');

  // ---- 4. player.js: the decisions are wired where the AI starts
  const src = fs.readFileSync(path.join(WEB, 'player.js'), 'utf8');
  const fn = (name) => { const i = src.indexOf('function ' + name + '('); ok(i > 0, name + ' exists'); return src.slice(i, src.indexOf('\n    }\n', i)); };
  const pg = fn('preGate');
  ok(/wantSubHere\(\)\) return false;\s*if \(embNoAi\(\)\) \{ embWatch\(\); return false; \}/.test(pg), 'pre-roll: no card, no hold, no engine over a track of the file (or one on its way)');
  // 24/12: the app player's track list is waited for by the subtitle gate itself (biNow, BI_MS.nshell; t_subs_order_2312)
  ok(!/s\.embHeld/.test(pg) && /const bi = biNow\(\);/.test(fn('subsGateNow')) && P.BI_MS.nshell >= 8000, 'the app player: the pre-roll is decided once its track list came (the gate waits for it, bounded)');
  ok(/s\.aiAuto === s\.pickSeq && !s\.emb\.man && \(embNoAi\(\) \|\| biNow\(\) === 'wait'\)\) return false;/.test(fn('engStart')), 'no start by itself (a link switch too) over such a track');
  ok(/wantSubHere\(\) \|\| embNoAi\(\)\) return;/.test(fn('aiLate')), 'nor on the fly (aiLate)');
  ok(/embHintNow\(true\)/.test(fn('aiWarm')), 'no head start (reading / hearing) when the row says so');
  ok(/!\(embHintNow\(true\) && !s\.emb\.man\)/.test(fn('tryNative')) && /embWatch\(\);/.test(fn('tryNative')), 'the app player does not open held for a pre-roll; its tracks are watched');
  const is = fn('initSubs');
  ok(is.indexOf('await biSettled();') > 0 && is.indexOf('await biSettled();') < is.indexOf("if (s.emb.ph === 'on')") && is.indexOf("if (s.emb.ph === 'on')") < is.indexOf('const x0 = '), 'initSubs: the file\'s track first - no given subtitle, no search, no AI, no free translators');
  ok(!/subImprove\(showingTrack\(\)\)/.test(src), 'a track of the file is never improved');
  ok(/if \(!got\.embedded && got\.lang && normL\(got\.lang\) === aiDst\(\)\) \{ subImprove\(\); subVerify\(got\)[^}]*\}/.test(is), 'nor when the search\'s pick is a track of the file');
  ok(/skipEmbedded: s\.emb\.ph === 'fb'/.test(is) && /s\.emb\.ph === 'fb' \? null : await sv\.auto/.test(is), 'after a fallback the empty track is not taken again');
  ok(/s\.emb\.man = true; s\.aiAuto = null;/.test(fn('aiOnNow')) && /if \(!opt\.auto\) s\.emb\.man = true;/.test(fn('aiNow')), 'the AI button stays: a press is the viewer\'s own choice');
  const on = fn('embOn');
  ok(/if \(e\.man \|\| s\.pickSeq !== e\.pick0 \|\| s\.subMan\) return;/.test(on) && /engStop\(\)/.test(on) && /s\.pre\.go\('native'\)/.test(on) && /s\.subImp\.abort\(\)/.test(on), 'embOn: what started by itself gives way (engine, pre-roll, improvement)');
  const fb = fn('embFallback');
  ok(/aiLog\(t\(why === 'empty' \? 'pl_emb_fb_empty' : 'pl_emb_fb_none'\)\)/.test(fb) && /aiLate\(\)/.test(fb) && /initSubs\(\)/.test(fb), 'fallback: the reason logged, the usual flow again');
  ok(/c\.subtitles\(\)/.test(fn('natSubs')) && /c\.selectSubtitle\(x\.id\)/.test(fn('natSubs')), 'the app player\'s tracks are read and chosen through the bridge');
  ok(/embList\(\)\.some\(\(x\) => x\.on\)/.test(src) && /emb = embList\(\), sel = selNow\(emb\)/.test(src), 'the subtitle panel and the toggle know the app player\'s tracks');
  for (const k of ['pl_emb_keep', 'pl_emb_fb_none', 'pl_emb_fb_empty']) ok((src.match(new RegExp('\\b' + k + ': \'', 'g')) || []).length === 3, k + ' in he / en / ru');

  // ---- 5. the Android bridge reports picture cues (Media3)
  const np = fs.readFileSync(path.join(ROOT, 'android', 'app', 'src', 'main', 'java', 'io', 'github', 'bennymat93', 'telenova', 'NativePlayer.java'), 'utf8');
  ok(/\.put\("ev", "cues"\)\.put\("lines", l\)\.put\("pics", pics\.size\(\)\)/.test(np) && /\.put\("tracks", tr\)\.put\("pics", true\)/.test(np), 'NativePlayer: cues carry pics, ready says so');

  console.log('t_heb_embedded OK (' + n + ' checks)');
})().catch((e) => { console.error(e); process.exit(1); });
