'use strict';
// node src/qa/web/t_link_subs116.js - 11.6.0 owner requests: the open catalogue first in the search lists, a link
// row's built-in subtitles mark beside the size, and rows with Hebrew subtitles inside the file first.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
const src = (f) => fs.readFileSync(path.join(WEB, f), 'utf8');
let n = 0;
const eq = (a, b, m) => { assert.deepStrictEqual(JSON.parse(JSON.stringify(a)), b, m); n++; };
const ok = (c, m) => { assert.ok(c, m); n++; };

const S = require(path.join(WEB, 'sources.js'));

// ---- 1. embSubs: what the name, the caption, the matcher's languages and the file's own track list say
{
  const E = (r) => S.embSubs(r);
  eq(E({label: 'Power.Book.II.Ghost.S01E02.1080p.HebSub.mkv'}), {st: 'yes', langs: ['he'], multi: false}, 'HebSub');
  eq(E({label: 'Show.S01E02.Heb.Sub.720p'}), {st: 'yes', langs: ['he'], multi: false}, 'Heb.Sub');
  eq(E({label: 'Show.S01E02.HE-sub'}), {st: 'yes', langs: ['he'], multi: false}, 'HE-sub');
  eq(E({label: 'פאודה עונה 1 פרק 2 מתורגם'}), {st: 'yes', langs: ['he'], multi: false}, 'מתורגם');
  eq(E({label: 'סרט 2020 תרגום מובנה'}), {st: 'yes', langs: ['he'], multi: false}, 'תרגום מובנה');
  eq(E({label: 'Film.2020.1080p', lang: 'en,he_sub'}), {st: 'yes', langs: ['he'], multi: false}, 'the matcher read he_sub');
  eq(E({label: 'Film.2020.MULTISUB.1080p'}), {st: 'yes', langs: [], multi: true}, 'MULTISUB');
  eq(E({label: 'Фильм 2020 рус. суб'}), {st: 'yes', langs: ['ru'], multi: false}, 'рус. суб');
  eq(E({label: 'Film ללא תרגום', lang: 'he_sub'}), {st: 'no', langs: [], multi: false}, '"without translation" is no');
  eq(E({label: 'Film.2020.1080p.mkv'}), {st: '', langs: [], multi: false}, 'nothing said: not known');
  eq(E({label: 'The.Subsidiary.2020'}), {st: '', langs: [], multi: false}, 'a word holding "sub" is nothing');
  const sn = (x) => ({label: 'Film.2020.1080p.mkv', probe: {sniff: Object.assign({container: 'mkv', subs: false, he: false}, x)}});
  eq(E(sn({trk: true, slang: []})), {st: 'no', langs: [], multi: false}, 'the track list was read: no subtitle track');
  eq(E(sn({trk: true, subs: true, slang: ['en', 'he']})), {st: 'yes', langs: ['he', 'en'], multi: false}, 'the file\'s tracks, Hebrew first');
  eq(E(sn({subs: true, he: true})), {st: 'yes', langs: ['he'], multi: false}, 'an older test result');
  eq(E(Object.assign(sn({trk: true, slang: []}), {label: 'Film.2020.מתורגם.mkv'})), {st: 'yes', langs: ['he'], multi: false}, 'no track but the name says so: burned in');
  eq(E({title: 'Fauda', raw: 'Fauda.S01E01.HebSub', tg: {caption: 'x'}}), {st: 'yes', langs: ['he'], multi: false}, 'a hub row (raw file name)');
  eq(E({title: 'Fauda', tg: {file: 'Fauda.S01E01.mkv', caption: 'פאודה פרק 1 מתורגם'}}), {st: 'yes', langs: ['he'], multi: false}, 'a Telegram caption');
  ok(S.heEmbedded({label: 'X.HebSub'}) && !S.heEmbedded({label: 'X.EngSub'}) && !S.heEmbedded({label: 'X'}), 'heEmbedded');
}

// ---- 2. the Matroska track list (sniff / mkvSubs)
{
  const str = (s) => Array.from(Buffer.from(s, 'latin1'));
  const el = (id, body) => id.concat([0x80 | body.length], body);
  const entry = (type, lang, codec) => el([0xae], el([0x83], [type]).concat(codec ? el([0x86], str(codec)) : [], lang ? el([0x22, 0xb5, 0x9c], str(lang)) : []));
  const mkv = (entries) => {
    const tracks = el([0x16, 0x54, 0xae, 0x6b], [].concat(...entries));
    const b = [0x1a, 0x45, 0xdf, 0xa3, 0x80].concat(new Array(20).fill(0), tracks, new Array(80).fill(0));
    return new Uint8Array(b);
  };
  const a = mkv([entry(1, 'eng', 'V_MPEG4/ISO/AVC'), entry(2, 'eng', 'A_AAC'), entry(0x11, 'heb', 'S_TEXT/UTF8'), entry(0x11, 'rus', 'S_TEXT/UTF8')]);
  eq(S.mkvSubs(a), ['he', 'ru'], 'subtitle tracks: their languages');
  const sa = S.sniff(a);
  ok(sa.container === 'mkv' && sa.subs === true && sa.trk === true, 'sniff: a track list with subtitles');
  eq(S.embSubs({label: 'F.mkv', probe: {sniff: sa}}), {st: 'yes', langs: ['he', 'ru'], multi: false}, 'the row says Hebrew, Russian');
  const b = mkv([entry(1, 'eng', 'V_MPEG4/ISO/AVC'), entry(2, 'heb', 'A_AAC')]);
  eq(S.mkvSubs(b), [], 'no subtitle track (a Hebrew sound track is not subtitles)');
  const sb = S.sniff(b);
  ok(sb.trk === true && sb.subs === false, 'sniff: a track list without subtitles');
  eq(S.embSubs({label: 'F.mkv', probe: {sniff: sb}}).st, 'no', 'known: no subtitles');
  eq(S.mkvSubs(mkv([entry(0x11, '', 'S_TEXT/ASS')])), [''], 'a subtitle track with no language');
  eq(S.mkvSubs(new Uint8Array(100)), null, 'not Matroska');
  ok(S.sniff(new Uint8Array(100)).trk === undefined, 'nothing read: not known');
}

// ---- 3. the order: Hebrew subtitles inside first, everything else as it was; arrange uses it
{
  const rows = [{label: 'A.1080p'}, {label: 'B.HebSub'}, {label: 'C.720p'}, {label: 'D.מתורגם'}];
  eq(S.heFirst(rows).map((r) => r.label), ['B.HebSub', 'D.מתורגם', 'A.1080p', 'C.720p'], 'heFirst');
  eq(S.heFirst([{label: 'A'}, {label: 'B'}]).map((r) => r.label), ['A', 'B'], 'none: unchanged');
  ok(/d\[0\] = heFirst\(d\[0\]\);/.test(src('sources.js')), 'arrange: every group and the card');
}

// ---- 4. the mark beside the size (sources.js putMark into linklist.js's size cell) + its texts and style
{
  const SJ = src('sources.js'), LL = src('linklist.js'), CSS = src('style.css');
  const row = '<span class="lk_q">1080p</span><span class="lk_z"><bdi dir="ltr">1.1 GB</bdi></span><span class="lk_a">x</span>';
  eq(S.putMark(row, '<M>'), '<span class="lk_q">1080p</span><span class="lk_z"><M><i class="lk_sep" aria-hidden="true"></i><bdi dir="ltr">1.1 GB</bdi></span><span class="lk_a">x</span>', 'mark, separator, size');
  eq(S.putMark('<span class="lk_z"><bdi dir="ltr"></bdi></span>', '<M>'), '<span class="lk_z"><M></span>', 'no size: the mark alone');
  eq(S.putMark(row, ''), row, 'nothing known: the row as it was');
  ok(LL.indexOf('<span class="lk_z"><bdi dir="ltr">${esc(size(r.size) || r.dur || \'\')}</bdi></span>') > 0, 'linklist.js still draws the size cell putMark expects');
  ok(/if \(listUi\) return withSubs\(listUi\.html\(r\), r\);/.test(SJ), 'every row of the list gets the mark');
  ok(/LL\.busy\(el, null\); again\(\);/.test(SJ), 'the mark comes back after "opening..."');
  for (const k of ['src_sb_p', 'src_sb_multi', 'src_sb_in', 'src_sb_unk', 'src_sb_no', 'src_sb_tip', 'src_sb_tip_no']) ok((SJ.match(new RegExp('\\b' + k + ': ', 'g')) || []).length === 3, k + ' in he / en / ru');
  const at = CSS.lastIndexOf('/* 11.6.0: link row subtitles');
  ok(at > 0 && /\.lk_sep\{/.test(CSS.slice(at)) && /\.lk_sb\{/.test(CSS.slice(at)), 'style.css: the block at the end');
}

// ---- 5. the hub: the open catalogue first (sections, best matches, after the AI), Hebrew subtitles next
{
  const TN = {i18n: {add() {}}, addHistoryHandler() {}, registerProvider() {}, registerPage() {}, esc: (x) => x, t: (k) => k};
  const sb = {TN, self: null, document: {}, console, URLSearchParams, setTimeout, clearTimeout};
  sb.self = sb;
  vm.runInNewContext(src('hub.js'), sb, {filename: 'hub.js'});
  const H = sb.TNHub;
  eq(H.srcOrder(S, ['tmdb', 'tgsearch', 'metaindex', 'dailymotion', 'archive']), ['metaindex', 'tgsearch', 'archive', 'tmdb', 'dailymotion'], 'the open catalogue\'s section first');
  eq(H.srcOrder(null, ['tmdb', 'metaindex']), ['metaindex', 'tmdb'], 'also without sources.js');
  const it = (title, raw) => ({title, raw});
  const groups = [{name: 'tgsearch', items: [it('Fauda', 'Fauda.S01E01.720p'), it('Fauda 2', 'Fauda.S01E02.HebSub')]},
    {name: 'tmdb', items: [it('Fauda Movie')]}, {name: 'metaindex', items: [it('Fauda Catalogue'), it('Fauda Catalogue 2')]}];
  eq(H.bestOf(groups, 'fauda', 12, S.heEmbedded).map((x) => x.title), ['Fauda Catalogue', 'Fauda Catalogue 2', 'Fauda 2', 'Fauda', 'Fauda Movie'], 'catalogue, Hebrew subtitles, the rest');
  eq(H.bestOf(groups, 'fauda', 2).map((x) => x.title), ['Fauda Catalogue', 'Fauda Catalogue 2', 'Fauda', 'Fauda Movie'], 'the catalogue leads on top of the limit: nothing else leaves');
  eq(H.pinFirst([1, 2, 3, 4], (x) => x === 3, (x) => x === 4), [3, 4, 1, 2], 'pinFirst');
  const HS = src('hub.js');
  ok(/if \(EXACT\[j\.name\] && heSub\) items = pinFirst\(items, null, heSub\);/.test(HS), 'inside a file source: Hebrew subtitles first');
  // 24/12: no mixed "best matches" row any more; in the single-files group a file with Hebrew subtitles inside leads its title's files
  ok(/he: !!\(heSub && heSub\(it\)\)/.test(HS) && /\(b\.he \? 1 : 0\) - \(a\.he \? 1 : 0\)/.test(HS), 'single files: Hebrew subtitles inside first');
  ok(/groups\[i\] = \{items: had\.concat\(items\), name: j\.name\};/.test(HS), 'groups carry their source');
}
console.log('t_link_subs116 OK (' + n + ' checks)');
