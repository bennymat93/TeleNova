'use strict';
// node src/qa/web/t_asia_ai.js - owner report B (iPhone, Asian drama), the parts that run without a browser:
//   B1  player.js: the built-in engine's failure is remembered per kind of file (engSig / engNote / engBad), pickEngine skips the
//       engine for such a file (no second wait: the next link at once), the reason is worded for the card (engineReason)
//   B2  AI translation for Korean / Chinese / Japanese / Thai: srt.js (legacy code pages, script detection, cutting long CJK cues,
//       RTL mark), ai.js (CJK lines are checked, the original language goes to the models), subengine.js (long cues cut, source
//       language of a text found by its script, TMDb language hint to the sound reader, RTL mark on refined lines),
//       subs.js (original-language subtitles searched and used as the AI's text source)
// No network, no browser. Ends with "t_asia_ai OK".
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
const P = require(path.join(WEB, 'player.js'));
const T = require(path.join(WEB, 'srt.js'));
const A = require(path.join(WEB, 'ai.js'));
let n = 0;
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const ok = (c, m) => { assert.ok(c, m); n++; };

// ------------------------------------------------------------ B1: the engine failure memory
{
  P.engClear();
  const sn = {container: 'mkv', video: 'hevc', audio: ['eac3']};
  const sig = P.engSig(sn, 'https://x.download.real-debrid.com/d/ABC/Show.S01E04.mkv');
  eq(sig, 'mkv|hevc|eac3', 'the kind of file: container | picture | sound');
  eq(P.engSig(null, 'https://h/f/Show.S01E04.mkv?x=1'), 'mkv||', 'no test yet: the name gives the container');
  eq(P.engSig(null, 'https://h/f/noextension'), '', 'nothing known: no memory');
  eq(P.engineReason({code: 'nocors'}), 'cors', 'reason: the host forbids reading');
  eq(P.engineReason(new Error('http')), 'net', 'reason: the host answered with an error');
  eq(P.engineReason(new Error('load timeout')), 'net', 'reason: no bytes came (the line, not the device)');
  eq(P.engineReason(new Error('play timeout')), 'timeout', 'reason: the engine did not start in time');
  eq(P.engineReason(new Error('open audio decoder failed, -48')), 'decode', 'reason: a decoder did not open');
  eq(P.engineReason(new Error('aborted')), 'aborted', 'reason: left');
  eq(P.engineReason(null), 'start', 'reason: unknown');
  ok(!P.engBad(sig), 'nothing failed yet');
  ok(!P.engNote(sig, new Error('http')) && !P.engBad(sig), 'a network failure is the link\'s: not remembered');
  ok(!P.engNote(sig, {code: 'nocors'}) && !P.engBad(sig), 'a host without CORS: not remembered');
  ok(!P.engNote('', new Error('play timeout')), 'no signature: nothing to remember');
  ok(P.engNote(sig, new Error('play timeout'), 1000) && P.engBad(sig, 2000), 'the engine could not start this kind of file: remembered');
  ok(!P.engBad(sig, 1000 + 31 * 60 * 1000), 'and forgotten after 30 minutes');
  ok(!P.engBad('mp4|h264|aac', 2000), 'another kind of file is not affected');
  // pickEngine: a remembered failure takes the engine away - the file is "cannot" at once, the player moves to the next link
  const U = 'https://h.example/a.mkv', NO = {play: 'no', why: 'container', web: true};
  eq(P.pickEngine({sn, vd: NO, url: U, compat: true, cors: true}), ['compat'], 'before: the engine');
  eq(P.pickEngine({sn, vd: NO, url: U, compat: true, cors: true, bad: true}), ['none'], 'after a failure: none (next link)');
  eq(P.pickEngine({sn: {container: 'mp4', video: 'h264', audio: ['aac']}, vd: {play: 'yes'}, url: 'https://h/a.mp4', compat: true, cors: true, bad: true}), ['video'], 'a file the browser plays is not affected');
  eq(P.pickEngine({sn, vd: NO, url: U, compat: true, cors: true, bad: true, tv: true}), ['video'], 'TV: its own player still first');
  P.engClear();
  // wiring, read from the source: the failure is noted where the engine gives up, and the card says why
  const src = fs.readFileSync(path.join(WEB, 'player.js'), 'utf8');
  ok(/engNote\(engSig\(s\.sniff, url\), s\.engErr\)/.test(src), 'tryCompat notes the failure');
  ok((src.match(/bad: engBad\(engSig\(s\.sniff, url\)\)/g) || []).length === 2, 'both pickEngine calls of the player ask the memory');
  ok(/cantSub\(\)/.test(src) && /pl_er_decode/.test(src), 'the "cannot play" card carries the file kind and the reason');
  for (const k of ['pl_er_cors', 'pl_er_net', 'pl_er_timeout', 'pl_er_decode', 'pl_er_start']) ok((src.match(new RegExp(k + ':', 'g')) || []).length === 3, k + ' in he / en / ru');
}

// ------------------------------------------------------------ B2: srt.js
{
  const ZH = '他说他不会再回来了，但是我不相信他。我们必须找到他，否则一切都太迟了！你听到了吗？快走吧。';
  eq([T.scriptOf('他说他不会再回来了，但是我不相信他。'), T.scriptOf('これは日本語の字幕です。ありがとうございます'), T.scriptOf('안녕하세요 여러분 반갑습니다'),
    T.scriptOf('สวัสดีครับทุกคน ยินดีที่ได้รู้จัก'), T.scriptOf('hello there my friend'), T.scriptOf('שלום לכולם חברים יקרים'), T.scriptOf('привет всем друзья мои')],
  ['zh', 'ja', 'ko', 'th', 'en', 'he', 'ru'], 'the script of a subtitle names its language');
  eq(T.scriptOf('好'), '', 'too little text: unknown');
  // legacy code pages (the hint is the subtitle's language from the provider)
  const bytes = (a) => new Uint8Array(a);
  const gbk = bytes([0xc4, 0xe3, 0xba, 0xc3, 0xa3, 0xac, 0xca, 0xc0, 0xbd, 0xe7, 0xc4, 0xe3, 0xba, 0xc3]);          // 你好，世界你好
  eq(T.decode(gbk, 'zh'), '你好，世界你好', 'GBK with the language known');
  const rep = (u, k) => { const o = new Uint8Array(u.length * k); for (let i = 0; i < k; i++) o.set(u, i * u.length); return o; };
  eq(T.decode(rep(gbk, 5)), '你好，世界你好'.repeat(5), 'GBK without a hint (a file, not three words)');
  const sjis = bytes([0x82, 0xb1, 0x82, 0xf1, 0x82, 0xc9, 0x82, 0xbf, 0x82, 0xcd, 0x90, 0xa2, 0x8a, 0x45]);           // こんにちは世界
  eq(T.decode(sjis, 'ja'), 'こんにちは世界', 'Shift_JIS');
  eq(T.decode(rep(sjis, 6)), 'こんにちは世界'.repeat(6), 'Shift_JIS without a hint (kana)');
  const euckr = bytes([0xbe, 0xc8, 0xb3, 0xe7, 0xc7, 0xcf, 0xbc, 0xbc, 0xbf, 0xe4]);                                  // 안녕하세요
  eq(T.decode(euckr, 'ko'), '안녕하세요', 'EUC-KR');
  const tis = bytes([0xca, 0xc7, 0xd1, 0xca, 0xb4, 0xd5, 0xa4, 0xc3, 0xd1, 0xba]);                                    // สวัสดีครับ
  eq(T.decode(tis, 'th'), 'สวัสดีครับ', 'TIS-620 (Thai)');
  const heb = bytes([0xf9, 0xec, 0xe5, 0xed, 0x20, 0xf2, 0xe5, 0xec, 0xed, 0x20, 0xe0, 0xe9, 0xea, 0x20, 0xe0, 0xfa, 0xe4]);
  eq(T.decode(heb), 'שלום עולם איך אתה', 'Hebrew windows-1255 is still Hebrew');
  const rus = bytes([0xcf, 0xf0, 0xe8, 0xe2, 0xe5, 0xf2, 0x20, 0xec, 0xe8, 0xf0, 0x21]);
  eq(T.decode(rus, 'ru'), 'Привет мир!', 'Russian windows-1251 is still Russian');
  const cp1251 = (txt) => Uint8Array.from(Array.from(txt).map((c) => (c >= 'а' && c <= 'я' ? c.charCodeAt(0) - 0x430 + 0xe0 : c.charCodeAt(0))));
  const rusFile = 'привет мир как дела\nхорошо спасибо большое\n'.repeat(8);
  eq(T.decode(cp1251(rusFile), 'ru'), rusFile, 'a long Russian windows-1251 file is not taken for Chinese');
  const cp1255 = (txt) => Uint8Array.from(Array.from(txt).map((c) => (c >= 'א' && c <= 'ת' ? c.charCodeAt(0) - 0x5d0 + 0xe0 : c.charCodeAt(0))));
  const hebFile = 'שלום עולם מה שלומך היום\nטוב תודה רבה לך\n'.repeat(8);
  eq(T.decode(cp1255(hebFile)), hebFile, 'a long Hebrew windows-1255 file is not taken for Chinese');
  eq(T.decode(new TextEncoder().encode('你好，世界'), 'zh'), '你好，世界', 'UTF-8 first');
  // ASS with Chinese text and a comma inside the text
  const ass = '[Script Info]\nTitle: x\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n' +
    'Dialogue: 0,0:00:01.00,0:00:03.50,Default,,0,0,0,,{\\an8}你好，世界\\N{\\i1}Hello, world{\\i0}\n';
  eq(T.parse(ass).map((c) => [c.start, c.end, c.text]), [[1, 3.5, '你好，世界\nHello, world']], 'ASS: Chinese line, bilingual second line, commas kept');
  // cutting long cues
  const cut = T.splitCue({start: 10, end: 20, text: ZH});
  ok(cut.length >= 2, 'a long Chinese cue is cut');
  eq(cut.map((c) => c.text).join(''), ZH, 'nothing is lost');
  ok(cut[0].start === 10 && cut[cut.length - 1].end === 20 && cut.every((c, i) => i === 0 || Math.abs(c.start - cut[i - 1].end) < 1e-9), 'the time span is covered without gaps');
  ok(cut.every((c) => T.widthOf(c.text) <= 84), 'every piece fits');
  ok(/[。！？]$/.test(cut[0].text), 'cut after a sentence mark');
  eq(T.splitCue({start: 1, end: 3, text: '短句'}).length, 1, 'a short cue stays');
  const noMark = T.splitCue({start: 0, end: 6, text: '你'.repeat(80)});
  ok(noMark.length >= 2 && noMark.map((c) => c.text).join('') === '你'.repeat(80), 'no mark at all: cut in the middle');
  const en = 'The quick brown fox jumps over the lazy dog and keeps running through the forest until the sun goes down behind the hills';
  const enCut = T.splitCue({start: 0, end: 5, text: en});
  ok(enCut.length === 2 && enCut.map((c) => c.text).join(' ') === en, 'a long Latin cue is cut at a space');
  eq(T.splitCue({start: 0, end: 0.5, text: ZH}).length >= 1, true, 'a very short span is not cut into nothing');
  // RTL mark
  eq(T.rtlFix('Kim אמר לי\nשלום Kim\nhello'), '‏Kim אמר לי\nשלום Kim\nhello', 'only the line that starts with a Latin letter is marked');
  eq(T.rtlFix('שלום'), 'שלום', 'a Hebrew line is untouched');
  eq(T.rtlFix('<i>Kim אמר</i>'), '‏<i>Kim אמר</i>', 'tags do not hide the first letter');
  eq(T.rtlFix('Hello'), 'Hello', 'a Latin line is untouched');
  eq(T.rtlFix('‏Kim אמר'), '‏Kim אמר', 'already marked');
}

// ------------------------------------------------------------ B2: ai.js
{
  const cjk = ['你好吗', '我不知道', '他走了', '再见'];
  eq(A.validateLines(cjk, cjk, 'he').ok, false, 'an untranslated Chinese answer is an echo (was accepted: no "words" in CJK)');
  eq(A.validateLines(cjk, ['מה שלומך', 'אני לא יודע', 'הוא הלך', 'להתראות'], 'he').ok, true, 'a Hebrew answer is fine');
  eq(A.validateLines(['안녕하세요', '감사합니다', '네', '아니요'], ['안녕하세요', '감사합니다', '네', '아니요'], 'he').ok, false, 'Korean echo');
  eq(A.validateLines(['ありがとう', 'さようなら', 'はい', 'いいえ'], ['ありがとう', 'さようなら', 'はい', 'いいえ'], 'he').ok, false, 'Japanese echo');
  eq(A.validateLines(['hello there', 'good bye now', 'thank you', 'see you'], ['你好', '再见', '谢谢', '回头见'], 'zh').ok, true, 'target Chinese: Han letters count');
  eq(A.validateLines(['hello there', 'good bye now', 'thank you', 'see you'], ['hello there', 'good bye now', 'thank you', 'see you'], 'ko').ok, false, 'target Korean: an English echo is caught');
  eq([A.srcName('ko'), A.srcName('ja'), A.srcName('zh'), A.srcName('cn'), A.srcName('th'), A.srcName('xx'), A.srcName('')], ['Korean', 'Japanese', 'Mandarin Chinese', 'Cantonese Chinese', 'Thai', '', ''], 'language names for the models');
  ok(/Source language: Korean/.test(A.userMessage(['a'], 'he', '', 'ko')), 'the translation call names the source language');
  ok(!/Source language/.test(A.userMessage(['a'], 'he', '')), 'no source named: the message is as before');
  ok(/Source language: Japanese/.test(A.userMessageTagged(['a'], 'he', '', null, null, 'ja')) && !/Source language/.test(A.userMessageTagged(['a'], 'he', '')), 'the tagged message too');
}

// ------------------------------------------------------------ B2: subengine.js (text path + hearing), stubs only
(async () => {
  const E = require(path.join(WEB, 'subengine.js'));
  globalThis.TNSrt = T;
  const asked = {translate: [], asr: []};
  const ai = {
    keys: () => ({any: true, gemini: 'k'}), loadPrompts: async () => ({}), route: () => [{provider: 'gemini', model: 'm'}],
    translateRole: async (lines, dst, role, o) => { asked.translate.push({lines, src: o.src}); return {lines: lines.map((l) => 'HE:' + l), level: 1, provider: 'gemini', model: 'm'}; },
    asr: async (audio, o) => { asked.asr.push(o); return {cues: [{s: 0, e: 12, text: '你'.repeat(60) + '。' + '好'.repeat(60), t: 'x'}], lang: 'zh', provider: 'gemini', model: 'm', ms: 5}; },
    polishLines: async () => [], setPreference: () => {},
  };
  class Cue { constructor(s, e, t) { this.startTime = s; this.endTime = e; this.text = t; } }
  const track = {cues: [], addCue(c) { this.cues.push(c); }, removeCue(c) { this.cues = this.cues.filter((x) => x !== c); }, mode: 'hidden'};
  let t = 1000;
  const eng = E.create({ai, af: null, cache: null, lib: null, now: () => t, every: () => () => {}, VTTCue: Cue});
  const cues = [{start: 1, end: 9, text: '他说他不会再回来了，但是我不相信他。我们必须找到他，否则一切都太迟了！你听到了吗？快走吧。他说他不会再回来了。'},
    {start: 10, end: 12, text: '你好吗'}];
  await eng.start({video: {currentTime: 0, duration: 60, textTracks: []}, track, kind: 'file', lang: {src: 'auto', dst: 'he'}, textCues: cues, titleId: '', srcHint: 'zh', duration: 60});
  const st = eng.state();
  eq(st.srcLang, 'zh', 'a Chinese text source: the language comes from its script');
  eng.stop();
  // the sound: the TMDb language goes to the hearing call, a very long Chinese cue comes out as several lines
  const written = [];
  const track2 = {cues: [], addCue(c) { this.cues.push(c); written.push(c); }, removeCue(c) { this.cues = this.cues.filter((x) => x !== c); }, mode: 'hidden'};
  const af = {open: async () => ({how: 'mp4', via: 'direct', live: false, duration: 60, edge: () => 60, close() {}, read: async (a, b) => ({bytes: new Uint8Array(64), mime: 'audio/aac', start: a, dur: b - a})}),
    governor: () => null, WHY: {}, explain: () => ({text: '', act: ''})};
  const eng2 = E.create({ai, af, cache: null, lib: null, now: () => t, every: (fn) => { const h = setInterval(() => { t += 250; fn(); }, 5); return () => clearInterval(h); }, VTTCue: Cue});
  await eng2.start({video: {currentTime: 0, duration: 60, textTracks: [], paused: true}, src: 'https://h/x.mp4', track: track2, kind: 'file', lang: {src: 'auto', dst: 'he'}, srcHint: 'zh', titleId: '', duration: 60, hold: {maxMs: 1000}});
  for (let i = 0; i < 200 && !written.length; i++) await new Promise((r) => setTimeout(r, 10));
  const st2 = eng2.state();
  eng2.stop();
  ok(asked.asr.length > 0 && asked.asr[0].hint === 'zh', 'the sound reader is told the original language of the title');
  ok(written.length >= 2 && written.every((c) => T.widthOf(c.text) <= 120), 'one very long Chinese cue was cut into lines (' + written.length + ')');
  ok(written.every((c) => /^HE:/.test(c.text) || /^‏?HE:/.test(c.text)), 'and every piece got its own translation');
  eq(st2.srcLang, 'zh', 'the detected language is shown');
  // ------------------------------------------------------------ QA: code pages that read as each other
{
  const T2 = require(path.join(WEB, 'srt.js')), R2 = require(path.join(WEB, 'airesolve.js'));
  const bytes = (b64) => new Uint8Array(Buffer.from(b64, 'base64'));
  const FX = {"he": ["1\n00:00:01,000 --> 00:00:02,000\nמה לא בסדר איתך היום, אמרת לך שאני לא בא.\n\n2\n00:00:03,000 --> 00:00:04,000\nלא רוצה, לא יכול, אולי היום בערב נדבר\n", "MQowMDowMDowMSwwMDAgLS0+IDAwOjAwOjAyLDAwMAru5CDs4CDh8eP4IODp+uog5Onl7Swg4O74+iDs6iD54PDpIOzgIOHgLgoKMgowMDowMDowMywwMDAgLS0+IDAwOjAwOjA0LDAwMArs4CD45fbkLCDs4CDp6+XsLCDg5ezpIOTp5e0g4fL44SDw4+H4Cg=="], "tw": ["1\n00:00:01,000 --> 00:00:02,000\n他說他不會再回來了，但是我不相信他。\n\n2\n00:00:03,000 --> 00:00:04,000\n我們必須找到他，否則一切都太遲了！你聽到了嗎？\n", "MQowMDowMDowMSwwMDAgLS0+IDAwOjAwOjAyLDAwMAqlTLuhpUyko7d8pkGmXqjTpEahQab9rE+n2qSjrNurSKVMoUMKCjIKMDA6MDA6MDMsMDAwIC0tPiAwMDowMDowNCwwMDAKp9qtzKWytren5KjspUyhQadfq2ikQKTBs6Ok07/wpEahSadBxaWo7KRGttyhSAo="], "ko": ["1\n00:00:01,000 --> 00:00:02,000\n그는 다시 돌아오지 않겠다고 했지만 나는 믿지 않아.\n\n2\n00:00:03,000 --> 00:00:04,000\n너무 늦기 전에 그를 찾아야 해! 들었어? 가자.\n", "MQowMDowMDowMSwwMDAgLS0+IDAwOjAwOjAyLDAwMAqx17TCILTZvcMgtbm+xr/AwfYgvsqw2rTZsO0gx9/B9ri4ILOqtMIguc/B9iC+yr7GLgoKMgowMDowMDowMywwMDAgLS0+IDAwOjAwOjA0LDAwMAqzyrmrILTKseIgwPy/oSCx17imIMOjvsa+3yDH2CEgtem++r7uPyCwocDaLgo="], "ja": ["1\n00:00:01,000 --> 00:00:02,000\n彼はもう戻らないと言ったけど、私は信じない。\n\n2\n00:00:03,000 --> 00:00:04,000\n早く見つけないと手遅れになる！聞こえた？行こう。\n", "MQowMDowMDowMSwwMDAgLS0+IDAwOjAwOjAyLDAwMArI4KTPpOKkpszhpOmkyqSkpMi4wKTDpL+ksaTJoaK75KTPv66kuKTKpKShowoKMgowMDowMDowMywwMDAgLS0+IDAwOjAwOjA0LDAwMArB4aSvuKukxKSxpMqkpKTIvOrD2aTspMukyqTroarKuaSzpKikv6GpudSks6SmoaMK"]};
  // a windows-1255 Hebrew text whose words all have an even number of letters is clean GBK: it stays Hebrew
  eq(T2.decode(bytes(FX.he[1]), 'he'), FX.he[0], 'Hebrew (windows-1255) with even-length words is not read as Chinese');
  eq(T2.decode(bytes(FX.he[1])), FX.he[0], 'the same without a language hint');
  // Big5 bytes are clean GBK too, with few real characters: with the hint zh the page with the most characters wins
  eq(T2.decode(bytes(FX.tw[1]), 'zh'), FX.tw[0], 'Traditional Chinese (Big5) with the hint zh');
  eq(T2.decode(bytes(FX.tw[1]), 'he'), FX.tw[0], 'Traditional Chinese (Big5) in a file the viewer picked (hint = the viewer language)');
  // EUC-KR / EUC-JP bytes are clean GBK: without a hint they are asked first and prove themselves by Hangul / kana
  eq(T2.decode(bytes(FX.ko[1]), 'he'), FX.ko[0], 'Korean (EUC-KR) without a Korean hint');
  eq(T2.decode(bytes(FX.ko[1]), 'ko'), FX.ko[0], 'Korean (EUC-KR) with the hint ko');
  eq(T2.decode(bytes(FX.ja[1]), 'he'), FX.ja[0], 'Japanese (EUC-JP) without a Japanese hint');
  eq(T2.decode(bytes(FX.ja[1]), 'ja'), FX.ja[0], 'Japanese (EUC-JP) with the hint ja');
  // a built-in track labelled with the viewer's language that holds Chinese / Korean text is that language, not Hebrew
  eq(R2.trackLang({lang: 'he', sample: FX.tw[0]}, T2.scriptOf), 'zh', 'a track labelled Hebrew with Chinese text is Chinese');
  eq(R2.trackLang({lang: 'heb', sample: FX.ko[0]}, T2.scriptOf), 'ko', 'a track labelled Hebrew with Korean text is Korean');
  eq(R2.trackLang({lang: 'he', sample: FX.he[0]}, T2.scriptOf), 'he', 'a Hebrew track stays Hebrew');
}

console.log('t_asia_ai OK (' + n + ' checks)');
})().catch((e) => { console.error('FAIL', e && e.stack || e); process.exit(1); });
