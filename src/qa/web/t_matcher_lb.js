'use strict';
// node t_matcher_lb.js - 11.7.0: web/matcher.js and web/epmatch.js carry no look-behind ((?<= / (?<!) and no 'd' flag:
// Safari / WKWebView before 16.4 (the iOS app's iOS 15 - 16.3, macOS 12 - 13) and Chrome / Android WebView before 90
// refused the whole file. The patterns became LB patterns (a consumed one-character prefix, run on '\0' + text). This
// test: (1) loads both files in an engine that refuses look-behind / 'd', (2) checks answers the look-behind version gave
// (recorded from 11.6.0, where a 1.9 M-call random comparison of every parse function found no difference), (3) the same
// answers through polyfill.js's matchAll (WebView 69-72 has none), (4) the source rules that keep it so.
const path = require('path'), fs = require('fs'), vm = require('vm');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
let n = 0, fails = 0;
function ok(c, m) { n++; if (!c) { fails++; console.log('FAIL', m); } }
const J = JSON.stringify;
// [text, parse fields, titlePart, audioNames, isJunkName(.mkv), epmatch.parse] - answers of the look-behind version
const K = ['season', 'episode', 'episode_end', 'season_hint', 'year', 'quality', 'source', 'codec', 'hdr_type', 'dv_profile', 'audio_fmt', 'langs'];
const ROWS = [
  ["Show__Name.S01E02.1080p.WEB-DL",{"season":1,"episode":2,"episode_end":null,"season_hint":null,"year":null,"quality":1080,"source":"web","codec":"","hdr_type":"","dv_profile":null,"audio_fmt":[],"langs":[]},"Show Name",[],false,[1,2]],
  ["a__b_c.2019.720p",{"season":null,"episode":null,"episode_end":null,"season_hint":null,"year":2019,"quality":0,"source":"","codec":"","hdr_type":"","dv_profile":null,"audio_fmt":[],"langs":[]},"a b c",[],false,[null,null]],
  ["😀2019 Film 1080p",{"season":null,"episode":null,"episode_end":null,"season_hint":null,"year":2019,"quality":1080,"source":"","codec":"","hdr_type":"","dv_profile":null,"audio_fmt":[],"langs":[]},"",[],false,[null,null]],
  ["😀S01E02",{"season":1,"episode":2,"episode_end":null,"season_hint":null,"year":null,"quality":0,"source":"","codec":"","hdr_type":"","dv_profile":null,"audio_fmt":[],"langs":[]},"",[],false,[1,2]],
  ["S01E02E03E04.mkv",{"season":1,"episode":2,"episode_end":4,"season_hint":null,"year":null,"quality":0,"source":"","codec":"","hdr_type":"","dv_profile":null,"audio_fmt":[],"langs":[]},"S01E02E03E04 mkv",[],false,[1,2]],
  ["Show.s01e05-e07.HDTV",{"season":1,"episode":5,"episode_end":7,"season_hint":null,"year":null,"quality":0,"source":"","codec":"","hdr_type":"","dv_profile":null,"audio_fmt":[],"langs":[]},"Show",[],false,[1,null]],
  ["сезон1 2",{"season":null,"episode":null,"episode_end":null,"season_hint":2,"year":null,"quality":0,"source":"","codec":"","hdr_type":"","dv_profile":null,"audio_fmt":[],"langs":["ru_text"]},"сезон1 2",[],false,[1,null]],
  ["сезон1-2 серия",{"season":2,"episode":2,"episode_end":null,"season_hint":2,"year":null,"quality":0,"source":"","codec":"","hdr_type":"","dv_profile":null,"audio_fmt":[],"langs":["ru_text"]},"сезон1",[],false,[1,2]],
  ["Сериал 2 сезон 5 серия 2019",{"season":2,"episode":5,"episode_end":null,"season_hint":null,"year":2019,"quality":0,"source":"","codec":"","hdr_type":"","dv_profile":null,"audio_fmt":[],"langs":["ru_text"]},"Сериал",[],false,[2,5]],
  ["сезон 3. 2019 серия",{"season":null,"episode":null,"episode_end":null,"season_hint":3,"year":2019,"quality":0,"source":"","codec":"","hdr_type":"","dv_profile":null,"audio_fmt":[],"langs":["ru_text"]},"сезон 3",[],false,[3,null]],
  ["сезон2 серия 1999",{"season":2,"episode":2,"episode_end":null,"season_hint":2,"year":1999,"quality":0,"source":"","codec":"","hdr_type":"","dv_profile":null,"audio_fmt":[],"langs":["ru_text"]},"сезон",[],false,[2,null]],
  ["1-3 сезон",{"season":null,"episode":null,"episode_end":null,"season_hint":3,"year":null,"quality":0,"source":"","codec":"","hdr_type":"","dv_profile":null,"audio_fmt":[],"langs":["ru_text"]},"1",[],false,[3,null]],
  ["сезон 1-4",{"season":null,"episode":null,"episode_end":null,"season_hint":1,"year":null,"quality":0,"source":"","codec":"","hdr_type":"","dv_profile":null,"audio_fmt":[],"langs":["ru_text"]},"сезон 1-4",[],false,[1,null]],
  ["עונה 2 פרק 5",{"season":2,"episode":5,"episode_end":null,"season_hint":null,"year":null,"quality":0,"source":"","codec":"","hdr_type":"","dv_profile":null,"audio_fmt":[],"langs":["he_text"]},"עונה 2",[],false,[2,5]],
  ["ע' 3 פ׳ 7",{"season":3,"episode":7,"episode_end":null,"season_hint":null,"year":null,"quality":0,"source":"","codec":"","hdr_type":"","dv_profile":null,"audio_fmt":[],"langs":["he_text"]},"ע' 3 פ׳ 7",[],false,[3,7]],
  ["שם ע2פ3",{"season":2,"episode":3,"episode_end":null,"season_hint":null,"year":null,"quality":0,"source":"","codec":"","hdr_type":"","dv_profile":null,"audio_fmt":[],"langs":["he_text"]},"שם",[],false,[2,3]],
  ["Movie.2010.1920x1080.x265.HDR10+.DV.P8.TrueHD.Atmos",{"season":null,"episode":null,"episode_end":null,"season_hint":null,"year":2010,"quality":1080,"source":"","codec":"hevc","hdr_type":"dv","dv_profile":8,"audio_fmt":["truehd","atmos"],"langs":[]},"Movie",[],false,[null,null]],
  ["Film 2012 hdr10 dvhe.05 dts-hd ma",{"season":null,"episode":null,"episode_end":null,"season_hint":null,"year":2012,"quality":720,"source":"","codec":"","hdr_type":"dv","dv_profile":5,"audio_fmt":["dtshd"],"langs":[]},"Film",[],false,[null,null]],
  ["Title.2020.MULTi2.1080p.BluRay.ENG.RUS.Subs.HEB",{"season":null,"episode":null,"episode_end":null,"season_hint":null,"year":2020,"quality":1080,"source":"bluray","codec":"","hdr_type":"","dv_profile":null,"audio_fmt":[],"langs":["en","ru_audio","ru_sub"]},"Title",["multi","en"],false,[null,null]],
  ["Show S02 ENG FRENCH 720p",{"season":null,"episode":null,"episode_end":null,"season_hint":2,"year":null,"quality":720,"source":"","codec":"","hdr_type":"","dv_profile":null,"audio_fmt":[],"langs":["en"]},"Show",["en","fr"],false,[2,null]],
  ["Il film 2015 1080p ITA ENG sub ita",{"season":null,"episode":null,"episode_end":null,"season_hint":null,"year":2015,"quality":1080,"source":"","codec":"","hdr_type":"","dv_profile":null,"audio_fmt":[],"langs":["en"]},"Il film",["it"],false,[null,null]],
  ["Movie 2019 hdcam",{"season":null,"episode":null,"episode_end":null,"season_hint":null,"year":2019,"quality":0,"source":"cam","codec":"","hdr_type":"","dv_profile":null,"audio_fmt":[],"langs":[]},"Movie",[],false,[null,null]],
  ["Movie.2019.TS.x264",{"season":null,"episode":null,"episode_end":null,"season_hint":null,"year":2019,"quality":0,"source":"cam","codec":"","hdr_type":"","dv_profile":null,"audio_fmt":[],"langs":[]},"Movie",[],false,[null,null]],
  ["Show.S01.Extras.Featurette.1080p",{"season":null,"episode":null,"episode_end":null,"season_hint":1,"year":null,"quality":1080,"source":"","codec":"","hdr_type":"","dv_profile":null,"audio_fmt":[],"langs":[]},"Show",[],false,[1,null]],
  ["Show.2019.bloopers",{"season":null,"episode":null,"episode_end":null,"season_hint":null,"year":2019,"quality":0,"source":"","codec":"","hdr_type":"","dv_profile":null,"audio_fmt":[],"langs":[]},"Show",[],true,[null,null]],
  ["Movie (2001) 4K UHD",{"season":null,"episode":null,"episode_end":null,"season_hint":null,"year":2001,"quality":2160,"source":"","codec":"","hdr_type":"","dv_profile":null,"audio_fmt":[],"langs":[]},"Movie",[],false,[null,null]],
  ["Movie.fhd.hdrip.nf",{"season":null,"episode":null,"episode_end":null,"season_hint":null,"year":null,"quality":1080,"source":"","codec":"","hdr_type":"","dv_profile":null,"audio_fmt":[],"langs":[]},"Movie",[],false,[null,null]],
  ["audio: eng / rus",{"season":null,"episode":null,"episode_end":null,"season_hint":null,"year":null,"quality":0,"source":"","codec":"","hdr_type":"","dv_profile":null,"audio_fmt":[],"langs":["en","ru_audio"]},"audio: eng / rus",["en","ru"],false,[null,null]],
  ["Фильм 2019 MVO dub",{"season":null,"episode":null,"episode_end":null,"season_hint":null,"year":2019,"quality":0,"source":"","codec":"","hdr_type":"","dv_profile":null,"audio_fmt":[],"langs":["ru_audio","ru_text"]},"Фильм",["ru"],false,[null,null]],
  ["ep5-6",{"season":null,"episode":5,"episode_end":6,"season_hint":null,"year":null,"quality":0,"source":"","codec":"","hdr_type":"","dv_profile":null,"audio_fmt":[],"langs":[]},"ep5-6",[],false,[null,null]],
  ["Episode 12",{"season":null,"episode":12,"episode_end":null,"season_hint":null,"year":null,"quality":0,"source":"","codec":"","hdr_type":"","dv_profile":null,"audio_fmt":[],"langs":[]},"Episode 12",[],false,[null,12]],
  ["12 серия",{"season":null,"episode":12,"episode_end":null,"season_hint":null,"year":null,"quality":0,"source":"","codec":"","hdr_type":"","dv_profile":null,"audio_fmt":[],"langs":["ru_text"]},"12",[],false,[null,12]],
  ["серия 1999",{"season":null,"episode":null,"episode_end":null,"season_hint":null,"year":1999,"quality":0,"source":"","codec":"","hdr_type":"","dv_profile":null,"audio_fmt":[],"langs":["ru_text"]},"серия",[],false,[null,null]],];
function check(M, E, tag) {
  for (const [s, p, title, audio, junk, ep] of ROWS) {
    const got = M.parse(s, '', ''), sub = {};
    for (const k of K) if (k in got) sub[k] = got[k];
    ok(J(sub) === J(p), tag + ' parse ' + s + ' -> ' + J(sub));
    ok(M.titlePart(s) === title, tag + ' titlePart ' + s + ' -> ' + J(M.titlePart(s)));
    ok(J(M.audioNames(s)) === J(audio), tag + ' audioNames ' + s + ' -> ' + J(M.audioNames(s)));
    ok(M.isJunkName(s, 'mkv') === junk, tag + ' isJunkName ' + s);
    if (E) ok(J(E.parse(s)) === J(ep), tag + ' epmatch.parse ' + s + ' -> ' + J(E.parse(s)));
  }
}
// (1) an old engine: the RegExp constructor and regex literals refuse look-behind and the 'd' flag
function oldEngine(file) {
  const src = fs.readFileSync(path.join(WEB, file), 'utf8');
  ok(!/\(\?<[=!]/.test(src), file + ': no look-behind in the source (not even in a comment)');
  ok(!/\.indices\b|hasIndices/.test(src), file + ': no match.indices');
  const sb = {console, module: {exports: {}}};
  sb.globalThis = sb;
  vm.createContext(sb);
  vm.runInContext(`(function () {
    const Native = RegExp;
    function Old(p, f) {
      const s = p instanceof Native ? p.source : String(p), fl = f === undefined ? (p instanceof Native ? p.flags : '') : String(f);
      if (/\\(\\?<[=!]/.test(s)) throw new SyntaxError('look-behind: ' + s);
      if (/d/.test(fl)) throw new SyntaxError('flag d');
      return Reflect.construct(Native, [p, f], new.target || Old);
    }
    Old.prototype = Native.prototype;
    Object.setPrototypeOf(Old, Native);
    globalThis.RegExp = Old;
  })()`, sb);
  vm.runInContext(src, sb, {filename: file});
  return sb.module.exports;
}
const M0 = oldEngine('matcher.js'), E0 = oldEngine('epmatch.js');
ok(M0 && typeof M0.parse === 'function' && E0 && typeof E0.parse === 'function', 'both load where look-behind / d are refused');
check(M0, E0, 'old-engine');
// (2) the node module itself
const M = require(path.join(WEB, 'matcher.js')), E = require(path.join(WEB, 'epmatch.js'));
check(M, E, 'node');
// (3) polyfill.js matchAll (a copy keeps the pattern's class: an LB copied as a plain RegExp matches one character off)
{
  const native = String.prototype.matchAll;
  delete String.prototype.matchAll;
  try {
    delete require.cache[require.resolve(path.join(WEB, 'polyfill.js'))];
    require(path.join(WEB, 'polyfill.js'));
    ok(String.prototype.matchAll !== native && typeof String.prototype.matchAll === 'function', 'polyfill matchAll in place');
    const mp = require.resolve(path.join(WEB, 'matcher.js'));
    delete require.cache[mp];
    check(require(mp), null, 'polyfill-matchAll');
  } finally {
    Object.defineProperty(String.prototype, 'matchAll', {configurable: true, writable: true, value: native});
  }
}
// (4) the source rules: Python's \b is spelled out per use (rx no longer rewrites it); every LB pattern is built by lbx / new LB
{
  const src = fs.readFileSync(path.join(WEB, 'matcher.js'), 'utf8');
  ok(!/rx\([^)]*\\\\b/.test(src) && !/\\\\b/.test(src), 'matcher.js: no \\b left in a pattern source');
  ok(/const glob = \(r\) => new r\.constructor\(/.test(src), 'glob() keeps the pattern class');
}
console.log(fails ? `t_matcher_lb: ${fails} of ${n} FAILED` : `t_matcher_lb OK (${n} checks)`);
process.exit(fails ? 1 : 0);
