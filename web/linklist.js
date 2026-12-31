'use strict';
// V10 LINKS: how the link list of sources.js looks (window.TNLinkList; app.js loads it before sources.js). What a link is
// (readiness, rank, reasons, playing) stays in sources.js; here are only the words, the rows, the filters and the card.
//   pure (tested in node): shortName, stateOf, facts, viewKeep, counts, sortRows, mergeSame, hold
//   page: ui(box, host) -> the list's drawing parts. Without this file sources.js draws the old rows
// No link address is ever shown or copied (it can hold a key): only file names.
// Old engines (21-design-direction 7a): no flex gap, no :has(), no inset; sizes in rem (the TV shell scales the root).
(function (G) {
  const GB = 1073741824;
  const base = (f) => String(f || '').replace(/\.(mkv|mp4|avi|m4v|ts|m2ts|webm|mov|wmv)$/i, '');
  const TECH = /[\s([]*(?:\b(?:2160p?|1440p|1080[pi]?|720p|576p|480p|360p|4k|uhd|fhd|hd(?:rip|tv|cam|ts|r\d*)?|blu-?ray|b[dr]rip|web(?:-?dl|rip)?|dvd(?:rip|scr)?|remux|x26[45]|h ?26[45]|hevc|avc|av1|xvid|divx|aac|ac3|dts|10bit|multi|dual|proper|repack|remastered|extended|uncut|cam(?:rip)?|telesync|hebsubs?|hebdub|heb|rus|eng|subs?|v\d)\b|תרגום|כתוביות|מדובב|לצפייה|дубляж|субтитры).*$/i;
  // a raw file name -> one short line a person reads: the film and its year, without addresses, channel names and tags
  function shortName(label) {
    const full = base(label).replace(/\[?\b(?:https?:\/\/|www\.)[^\]\s]+\]?/gi, ' ').replace(/(^|[\s_.([])@[\w.]+/g, '$1').replace(/[._]+/g, ' ').replace(/\s+/g, ' ').trim();
    // 11.9.0: a tech word before the year is part of the title ("Uncut Gems 2019", "The Remastered Saga 2010", "Cam 2018"):
    // with a year, only the text after it is cut
    const ym = /(?:^|[\s([])(?:19|20)\d\d(?=$|[\s)\]])/.exec(full), at = ym ? ym.index + ym[0].length : 0;
    const s = (full.slice(0, at) + full.slice(at).replace(TECH, '')).replace(/[([]((?:19|20)\d\d)[)\]]?/, '$1').replace(/[\s\-–|:([]+$/, '').replace(/^[\s\-–|:\])]+/, '').trim();
    return (s.length >= 2 ? s : full).slice(0, 80);
  }
  const PREP = {notcached: 1, rd_notcached: 1};
  // what happens when the row is pressed. v = the readiness verdict of sources.js. -> {k, why}
  //   now = starts at once (checked)   soon = should start at once (nothing to prepare, not checked)   check = being checked
  //   prep = must be prepared first    slow / doubt = may stop / may not play here    bad = will not play, why = the reason
  function stateOf(r, v) {
    const p = r.probe, w = r.why || [], st = v && v.state, hard = w.filter((x) => !PREP[x]);
    const s = (k, why) => ({k, why: why || ''});
    if (r.dead || st === 'dead' || (p && p.ok === false)) return s('bad', hard[0] || (p && p.why) || (v && v.why) || 'failed');
    if (hard.length) return s('bad', hard[0]);
    if (r.kind === 'app') return s('app');
    if (w.length) return s('prep');
    if (p && p.verdict && p.verdict.play === 'no' && p.verdict.web === false) return s('doubt');
    if (r.rec && r.rec.slow) return s('slow');
    if (st === 'ready' || st === 'cached' || (p && p.ok === true)) return s('now');
    if (st === 'preparing' || r.testing) return s('check');
    if (r.hash && !r.url) return s(r.p2p && r.p2p.state === 'verified' ? 'p2p' : 'prep');
    return s(r.status === 'rd' || r.status === 'torrent' ? 'prep' : r.status === 'external' ? 'doubt' : 'soon');
  }
  const qOf = (r) => { const q = Number(r.quality) || 0; return q >= 2160 ? '4K' : q >= 1440 ? '1440p' : q >= 1080 ? '1080p' : q >= 720 ? '720p' : q ? 'SD' : ''; };
  // what the filters ask: only what the row carries. sub: 'he' = Hebrew subtitles, 'q' = "Hebrew", sound or subtitles not said
  function facts(r, v) {
    const sn = r.probe && r.probe.sniff, fa = sn && Array.isArray(sn.alang) && sn.alang.length ? sn.alang : null;      // 11.18.1: the file's own sound tracks, once tested
    const l = String(r.lang || '').toLowerCase().split(',').map((x) => x.trim()), a = fa || (r.alang && r.alang.codes) || [];
    const raw = (r.full || '') + ' ' + (r.label || ''), dub = /מדובב|heb[ ._-]?dub/i.test(raw), guess = !fa && (!r.alang || !a.length || r.alang.how === 'guess');
    const sub = l.indexOf('he_sub') >= 0 || /תרגום מובנה|כתוביות (?:ב)?עברית|תרגום לעברית|heb[ ._-]?subs?\b/i.test(raw) || (sn && sn.subs && sn.he) || (Array.isArray(r.subs) && r.subs.some((x) => /^(he|iw)/i.test(x && x.lang))) ? 'he' : l.indexOf('he') >= 0 && a.indexOf('he') < 0 && !dub ? 'q' : '';
    const k = stateOf(r, v).k;
    return {k, ready: k === 'now', q: qOf(r), langs: dub && guess ? ['he'] : a, guess: guess && !dub, sub};
  }
  // view = {ready, sub, q, lang, sort}: the viewer's choice
  const viewKeep = (w, f) => (!w.ready || f.ready) && (!w.sub || !!f.sub) && (!w.q || f.q === w.q) && (!w.lang || f.langs.indexOf(w.lang) >= 0);
  const viewOn = (w) => !!(w.ready || w.sub || w.q || w.lang);
  // each choice is counted against the other choices, so its number is what the press will show
  function counts(fs, w) {
    const but = (k) => { const x = Object.assign({}, w, {[k]: ''}); return fs.filter((f) => viewKeep(x, f)); };
    const by = (list, get) => { const n = {}; list.forEach((f) => [].concat(get(f)).forEach((x) => { if (x) n[x] = (n[x] || 0) + 1; })); return n; };
    return {ready: but('ready').filter((f) => f.ready).length, sub: but('sub').filter((f) => f.sub).length, q: by(but('q'), (f) => f.q), lang: by(but('lang'), (f) => f.langs)};
  }
  function sortRows(rows, how) {
    if (how !== 'quality' && how !== 'small' && how !== 'big') return rows;
    const s = (r) => Number(r.size) || 0, q = (r) => Number(r.quality) || 0;
    return rows.map((r, i) => [r, i]).sort((a, b) => (how === 'quality' ? q(b[0]) - q(a[0]) : how === 'big' ? s(b[0]) - s(a[0]) : (s(a[0]) || 1e15) - (s(b[0]) || 1e15)) || a[1] - b[1]).map((x) => x[0]);
  }
  // 11.18.1 (owner, 31/12): in every source, first the rows that meet all of these, in their own order, then the rest:
  // sound in Hebrew or English (known, not guessed), Hebrew subtitles, checked and playing here ('now'), and sure to be
  // the requested video (sources.js sureOf -> r.sure). f = facts of a row. Pure.
  const ownerOk = (r, f) => !!(f && f.ready && f.sub === 'he' && !f.guess && (f.langs.indexOf('he') >= 0 || f.langs.indexOf('en') >= 0) && r && r.sure === true);
  function ownerFirst(rows, factOf) {
    const a = [], b = [];
    rows.forEach((r) => (ownerOk(r, factOf(r)) ? a : b).push(r));
    return a.length && b.length ? a.concat(b) : rows;
  }
  // the same file under another name: equal quality and byte size. A size that came as text ("5.63 GB") is rounded, so
  // there picture source, codec, HDR and sound languages must be equal too. The first (better) copy stays; the others
  // become its alternates (play() falls over to them) and are counted in .also. tags = sources.js tags()
  function mergeSame(rows, tags) {
    // 11.9.0: a size written in MB ("700 MB", "1400.5 MB") is rounded text too: two such releases merged with no kind / audio check
    const MB = 1048576, near = (x, tol) => Math.abs(x - Math.round(x)) < tol;
    const by = {}, out = [], round = (s) => near(s / GB * 100, 1e-5) || near(s / MB * 100, 1e-4);
    const kind = (r) => { const x = tags(r.label); return [x.src, x.codec, x.hdr].join('|'); };
    const al = (r) => (r.alang && r.alang.how !== 'guess' ? r.alang.codes.slice().sort().join() : '');
    const same = (o, r, s) => (o.s === s && !round(s)) || (Math.abs(o.s - s) <= 0.0012 * s && (round(s) || round(o.s)) && kind(o.r) === kind(r) && al(o.r) === al(r));
    for (const r of rows) {
      const s = Math.trunc(Number(r.size) || 0), q = Number(r.quality) || 0, list = q && s > 0 ? (by[q] = by[q] || []) : null;
      const hit = list && list.find((o) => same(o, r, s));
      if (!hit) { if (list) list.push({r, s}); out.push(r); continue; }
      const h = hit.r;
      h.also = (h.also || []).concat(r.from || r.group || '', r.also || []);
      h.alts = (h.alts || []).concat(r, r.alts || []);
    }
    return out;
  }
  // the viewer touched the list: what is on the screen stays there. seen = {group: the keys on the screen, in order};
  // a row that died meanwhile (it is in `bad`) keeps its place, new rows join after the ones on the screen
  // -> {groups, bad}
  function hold(groups, bad, seen, keyOf, order) {
    const badBy = new Map(bad.map((r) => [keyOf(r), r])), stay = new Set(), by = {};
    groups.forEach((g) => { by[g.name] = g; });
    Object.keys(seen).forEach((n) => { if (!by[n]) by[n] = {name: n, rows: []}; });
    const list = order(Object.keys(by)).map((n) => {
      const g = by[n], have = new Map(g.rows.map((r) => [keyOf(r), r])), top = [];
      (seen[n] || []).forEach((k) => { const r = have.get(k) || badBy.get(k); if (r) { top.push(r); if (!have.has(k)) stay.add(r); } });
      const t = new Set(top);
      return Object.assign({}, g, {rows: top.concat(g.rows.filter((r) => !t.has(r)))});
    }).filter((g) => g.rows.length);
    return {groups: list, bad: bad.filter((r) => !stay.has(r))};
  }
  // 11.7.0: the subtitles-inside mark (sources.js subsMark: <span class="lk_sb[ he| no]" ...>) is drawn by this file, in
  // the size cell: the mark, a thin separator and the size; no size = the mark alone (the same html sources.js putMark
  // makes, so a row drawn either way reads the same and is not written twice). z = the size text, already escaped
  const SEP = '<i class="lk_sep" aria-hidden="true"></i>';
  const zCell = (z, sb) => `<span class="lk_z">${sb}${sb && z ? SEP : ''}${!sb || z ? `<bdi dir="ltr">${z}</bdi>` : ''}</span>`;
  // the mark a drawn row's html carries ('' = none), and whether it says Hebrew (it lists Hebrew first)
  const markIn = (h) => { const m = /<span class="lk_z">(<span class="lk_sb[\s\S]*?)(?:<i class="lk_sep" aria-hidden="true"><\/i><bdi dir="ltr">[\s\S]*?<\/bdi>)?<\/span><span class="lk_a">/.exec(String(h || '')); return m ? m[1] : ''; };
  const heMark = (sb) => /^<span class="lk_sb he[" ]/.test(sb || '');
  const pure = {ownerOk, ownerFirst, shortName, stateOf, facts, viewKeep, viewOn, counts, sortRows, mergeSame, hold, qOf, zCell, markIn, heMark};
  if (typeof module === 'object' && module.exports) { module.exports = pure; return; }
  const TN = G.TN;
  if (!TN) return;

  // 11.10.0: ll_found as 'label: n' in he / en (like ru): one link read 'נמצאו 1 קישורים' / '1 links found'
  TN.i18n.add({
    he: {ll_best: 'הכי מתאים למכשיר הזה', ll_play: 'נגן', ll_resume: 'המשך מ-%s', ll_look: 'מחפש את הקישור הטוב ביותר…',
      ll_s_now: 'מתחיל מיד', ll_s_soon: 'אמור להתחיל מיד', ll_s_check: 'נבדק עכשיו', ll_s_prep: 'דורש הכנה', ll_s_p2p: 'טורנט, מתחיל לאט', ll_s_slow: 'איטי, עלול להיעצר', ll_s_doubt: 'אולי לא יתנגן כאן', ll_s_app: 'באפליקציה אחרת',
      ll_sub: 'כתוביות בעברית', ll_sub_q: 'יש עברית', ll_src_n: '%s מקורות', ll_guess: 'כנראה %s', ll_lang_no: 'שפה לא ידועה',
      ll_f: 'סינון וסדר הקישורים', ll_ready: 'מוכן עכשיו', ll_q: 'איכות', ll_lang: 'שפה', ll_from: 'מקור', ll_any: 'הכול', ll_clear: 'נקה סינון',
      ll_sort: 'סדר', ll_o_rec: 'מומלץ קודם', ll_o_quality: 'איכות גבוהה קודם', ll_o_small: 'הקטן קודם', ll_o_big: 'הגדול קודם',
      ll_none: 'אין קישור שמתאים לסינון הזה.', ll_none_b: 'הצג את כל הקישורים (%s)', ll_found: 'קישורים שנמצאו: %s', ll_in: 'נמצאו %s · מחפש ב-%s', ll_in0: 'מחפש ב-%s', ll_etc: '%s ועוד %s',
      ll_bad: 'לא מוכנים או לא מתנגנים כאן', ll_bad_b: 'הצג את הקישורים האלה (%s)', ll_more: 'עוד פעולות: %s', ll_less: 'סגור פעולות', ll_playing: 'מתנגן עכשיו', ll_last: 'נוגן לאחרונה', ll_tried: 'נוסה ולא עבד',
      ll_open: 'פותח…', ll_cancel: 'בטל', ll_test: 'בדוק את הקישור', ll_copy: 'העתק שם קובץ', ll_tg: 'פתח את ההודעה', ll_save: 'שמור במכשיר', ll_mark: 'סמן כלא עובד', ll_unmark: 'בטל סימון "לא עובד"', ll_only: 'רק מהמקור הזה', ll_copies: 'אותו קובץ ממקום אחר:', ll_many: 'בחירת כמה מקורות', ll_nomsg: 'אי אפשר לפתוח את ההודעה הזאת'},
    en: {ll_best: 'Best for this device', ll_play: 'Play', ll_resume: 'Resume from %s', ll_look: 'Looking for the best link…',
      ll_s_now: 'Starts at once', ll_s_soon: 'Should start at once', ll_s_check: 'Being checked', ll_s_prep: 'Needs preparation', ll_s_p2p: 'Torrent, slow start', ll_s_slow: 'Slow, may stop', ll_s_doubt: 'May not play here', ll_s_app: 'In another app',
      ll_sub: 'Hebrew subtitles', ll_sub_q: 'Has Hebrew', ll_src_n: '%s sources', ll_guess: 'Probably %s', ll_lang_no: 'Language unknown',
      ll_f: 'Filter and sort the links', ll_ready: 'Ready now', ll_q: 'Quality', ll_lang: 'Language', ll_from: 'Source', ll_any: 'All', ll_clear: 'Clear filters',
      ll_sort: 'Sort', ll_o_rec: 'Recommended first', ll_o_quality: 'Best quality first', ll_o_small: 'Smallest first', ll_o_big: 'Largest first',
      ll_none: 'No link fits these filters.', ll_none_b: 'Show all links (%s)', ll_found: 'Links found: %s', ll_in: '%s found · searching in %s', ll_in0: 'Searching in %s', ll_etc: '%s and %s more',
      ll_bad: 'Not ready or not playable here', ll_bad_b: 'Show these links (%s)', ll_more: 'More actions: %s', ll_less: 'Close actions', ll_playing: 'Playing now', ll_last: 'Played last', ll_tried: 'Tried, did not work',
      ll_open: 'Opening…', ll_cancel: 'Cancel', ll_test: 'Test this link', ll_copy: 'Copy file name', ll_tg: 'Open the message', ll_save: 'Save to device', ll_mark: 'Mark as not working', ll_unmark: 'Undo "not working"', ll_only: 'Only this source', ll_copies: 'The same file from another place:', ll_many: 'Choose several sources', ll_nomsg: 'This message cannot be opened'},
    ru: {ll_best: 'Лучше всего для этого устройства', ll_play: 'Смотреть', ll_resume: 'Продолжить с %s', ll_look: 'Ищем лучшую ссылку…',
      ll_s_now: 'Начнётся сразу', ll_s_soon: 'Видимо, сразу', ll_s_check: 'Проверяется', ll_s_prep: 'Нужна подготовка', ll_s_p2p: 'Торрент, медленный старт', ll_s_slow: 'Медленно, возможны паузы', ll_s_doubt: 'Может не открыться', ll_s_app: 'В другом приложении',
      ll_sub: 'Субтитры на иврите', ll_sub_q: 'Есть иврит', ll_src_n: 'Источников: %s', ll_guess: 'Вероятно, %s', ll_lang_no: 'Язык неизвестен',
      ll_f: 'Фильтр и порядок ссылок', ll_ready: 'Готово сейчас', ll_q: 'Качество', ll_lang: 'Язык', ll_from: 'Источник', ll_any: 'Все', ll_clear: 'Сбросить',
      ll_sort: 'Порядок', ll_o_rec: 'Сначала рекомендуемые', ll_o_quality: 'Сначала лучшее качество', ll_o_small: 'Сначала маленькие', ll_o_big: 'Сначала большие',
      ll_none: 'Под этот фильтр ссылок нет.', ll_none_b: 'Показать все ссылки (%s)', ll_found: 'Найдено ссылок: %s', ll_in: 'Найдено: %s · ищем в %s', ll_in0: 'Ищем в %s', ll_etc: '%s и ещё %s',
      ll_bad: 'Не готовы или не играют здесь', ll_bad_b: 'Показать эти ссылки (%s)', ll_more: 'Действия: %s', ll_less: 'Закрыть действия', ll_playing: 'Играет сейчас', ll_last: 'Смотрели последним', ll_tried: 'Не сработало',
      ll_open: 'Открываем…', ll_cancel: 'Отмена', ll_test: 'Проверить ссылку', ll_copy: 'Копировать имя файла', ll_tg: 'Открыть сообщение', ll_save: 'Сохранить на устройство', ll_mark: 'Отметить как нерабочую', ll_unmark: 'Снять отметку', ll_only: 'Только этот источник', ll_copies: 'Тот же файл из другого места:', ll_many: 'Выбрать несколько источников', ll_nomsg: 'Это сообщение нельзя открыть'},
  });
  const t = TN.t, esc = TN.esc, HTML = document.documentElement;
  const ico = (n) => (TN.icon ? TN.icon(n) : '');
  const mk = (tag, cls) => { const e = document.createElement(tag); if (cls) e.className = cls; return e; };
  const ICO = {now: 'check', soon: 'play', check: 'refresh', prep: 'download', p2p: 'download', slow: 'warn', doubt: 'warn', bad: 'close', app: 'device'};
  const size = (b) => { b = Number(b); return !(b > 0) ? '' : b >= GB ? (b / GB).toFixed(1) + ' GB' : Math.max(1, Math.round(b / 1048576)) + ' MB'; };
  const R = '.lkb .lk_w .src_row.lk', TV = 'html[data-shell="tv"] ';
  const CSS = '.lkb .src_head{display:flex;align-items:center;min-height:56px;box-sizing:border-box}.lkb .src_head h3{flex:1 1 auto;min-width:0;margin:0}.lk_line .src_top{flex:none;margin:0;margin-inline-start:auto;flex-wrap:nowrap}.lkb .src_top .src_ib{margin-inline-start:6px;min-height:44px;border-color:transparent;color:var(--accent-text,var(--accent));font-weight:600;padding:4px 8px}.lkb .src_top .src_ib span{display:inline}' +
    '.lkb{--ll-ok:#5fe39b;--ll-warn:#ffcb66;--ll-bad:#ff9d94}html[data-theme="light"] .lkb{--ll-ok:#12682f;--ll-warn:#7a4b00;--ll-bad:#a3201a}@media (prefers-color-scheme:light){html:not([data-theme="dark"]) .lkb{--ll-ok:#12682f;--ll-warn:#7a4b00;--ll-bad:#a3201a}}' +
    // the card
    '.lk_best{display:flex;align-items:center;flex-wrap:wrap;background:var(--s2,var(--panel));border-radius:14px;padding:12px 14px;margin:8px 0;border-inline-start:4px solid var(--accent)}' +
    '.lk_bt{flex:1 1 15rem;min-width:0;min-height:4.6rem}.lk_bt small{display:block;font-size:.8125rem;font-weight:600;color:var(--accent-text,var(--accent));line-height:1.4}' +
    '.lk_bt b{display:block;font-size:1.25rem;line-height:1.35;font-weight:700}.lk_bl{display:block;font-size:.9375rem;line-height:1.5;color:var(--text2,var(--text))}.lk_bl .lk_s{font-weight:600}' +
    '.lkb .lk_best .src_play{flex:1 0 9rem;min-height:52px;font-size:1.125rem;font-weight:700;margin:8px 0 0;justify-content:center}.lk_best .src_play .ico{width:1.2em;height:1.2em;margin-inline-end:8px;flex:none}.lk_best[data-w="1"] .src_play{visibility:hidden}' +
    '@media (min-width:640px){.lk_best{flex-wrap:nowrap}.lkb .lk_best .src_play{flex:0 0 auto;min-width:11rem;margin:0;margin-inline-start:16px}}' +
    // the filters
    '.lk_bar{display:flex;align-items:center;overflow-x:auto;margin:0 -16px;padding:5px 16px;scrollbar-width:none;-webkit-overflow-scrolling:touch}.lk_bar::-webkit-scrollbar{display:none}.lk_bar[hidden],.lk_c[hidden]{display:none}' +
    '.lk_c{position:relative;flex:none;display:inline-flex;align-items:center;box-sizing:border-box;min-height:44px;padding:0 13px;margin:0;margin-inline-end:7px;border-radius:22px;border:1px solid var(--line-strong,var(--muted));background:transparent;color:var(--text);font:inherit;font-size:.875rem;font-weight:500;white-space:nowrap;cursor:pointer}' +
    '.lk_c bdi{color:var(--text2,var(--muted))}.lk_c.on{background:var(--accent);border-color:var(--accent);color:var(--on-accent,#000);font-weight:700}.lk_c.on bdi{color:inherit}' +
    '.lk_c select{position:absolute;top:0;left:0;width:100%;height:100%;opacity:0;font-size:16px;cursor:pointer;margin:0;border:0;-webkit-appearance:none;appearance:none}.lk_c.sel::after{content:"";width:6px;height:6px;margin-inline-start:8px;border:solid currentColor;border-width:0 2px 2px 0;transform:translateY(-2px) rotate(45deg)}' +
    '.lk_c.foc,' + TV + '.lk_c:focus{outline:3px solid var(--focus,var(--accent));outline-offset:1px}.lk_c:focus-visible{outline:3px solid var(--focus,var(--accent));outline-offset:1px}' +   // 22/12: :focus-visible in its own rule (an engine without it, Chrome < 86 on TV boxes, drops the whole list)
    '.lk_line{display:flex;align-items:center;margin:2px 0 0;min-height:44px;font-size:.8125rem;line-height:1.3;color:var(--text2,var(--muted))}.lk_line span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.lk_line i{flex:none;width:.8rem;height:.8rem;margin-inline-end:8px;border:2px solid var(--line-strong,#888);border-top-color:var(--accent);border-radius:50%;box-sizing:border-box;animation:spin .8s linear infinite}.lk_line.done i{display:none}html.lite .lk_line i,html.reduce-motion .lk_line i{animation:none}' +
    '.lk_none{text-align:center;padding:20px 8px}.lk_none[hidden]{display:none}.lk_none p{margin:0 0 10px;font-size:1rem}' +
    // the rows: quality | state + size, language, name | more
    '.lkb .src_g{margin:12px 0 4px;font-size:1rem;font-weight:700;color:var(--text)}.lkb .src_g small{display:block;font-size:.8125rem;font-weight:400;color:var(--text2,var(--muted));line-height:1.5}' +
    '.lk_w{display:flex;flex-wrap:wrap;align-items:stretch;margin:6px 0;border-radius:12px;background:var(--s2,var(--panel));contain:layout style}' +
    R + '{display:grid;flex:1 1 0;width:auto;min-width:0;min-height:64px;margin:0;grid-template-columns:4rem minmax(0,1fr) auto;grid-gap:1px 10px;gap:1px 10px;align-items:center;padding:8px 10px;background:transparent;box-shadow:none;border-radius:12px;line-height:1.35}' +
    R + '>span{display:block;margin:0;min-width:0}' + R + '>span>*{margin:0}' +
    R + ' .lk_q{grid-column:1;grid-row:1 / 4;font-size:1.1875rem;font-weight:700;text-align:center;line-height:1.15}' + R + ' .lk_q small{display:block;font-size:.75rem;font-weight:500;color:var(--text2,var(--muted))}' + R + ' .lk_q.no{color:var(--text2,var(--muted));font-weight:400}' +
    R + ' .lk_s{grid-column:2;grid-row:1;font-size:.9375rem;font-weight:600;display:flex;align-items:center}' + R + ' .lk_s>span{flex:1 1 auto;min-width:0}' + R + ' .lk_s .ico{flex:none;width:1.05em;height:1.05em;margin-inline-end:6px}' + R + ' .lk_s.soon{font-weight:500}' +
    R + ' .lk_z{grid-column:3;grid-row:1;font-size:.9375rem;font-weight:500;white-space:nowrap}' +
    R + ' .lk_a{grid-column:2 / 4;grid-row:2;font-size:.875rem;color:var(--text)}.lk_a em{font-style:normal;font-weight:600}' +
    // the second line: small muted chips (language, subtitles, length, copies) - no wall of text
    '.lk_ch{display:inline-block;font-style:normal;margin:1px 0;margin-inline-end:6px;padding:0 7px;border-radius:9px;background:var(--s3,#8882);color:var(--text2,var(--muted));font-size:max(.8125rem,11px);line-height:1.5;white-space:nowrap}' +
    // the group's "More Telegram links (N)" button: a quiet full-width row, focusable like a link
    '.lkb .src_mb{display:block;width:100%;min-height:44px;margin:2px 0 8px;border-radius:12px;border:1px dashed var(--line-strong,#8886);background:transparent;color:var(--accent-text,var(--accent));font:inherit;font-weight:600;text-align:start;padding:0 14px;cursor:pointer}' + TV + '.lkb .src_mb:focus{outline:3px solid var(--focus,var(--accent));outline-offset:1px}.lkb .src_mb:focus-visible{outline:3px solid var(--focus,var(--accent));outline-offset:1px}' +
    R + ' .lk_n{grid-column:2 / 4;grid-row:3;font-size:.8125rem;color:var(--text2,var(--muted));overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
    '.lk_s.now,.lk_s.soon{color:var(--ll-ok)}.lk_s.prep,.lk_s.p2p,.lk_s.slow,.lk_s.doubt{color:var(--ll-warn)}.lk_s.bad{color:var(--ll-bad)}' +
    '.lk_m{font-weight:600;color:var(--accent-text,var(--accent))}' + R + '.dead{opacity:1}' +
    R + '.picked{box-shadow:inset 0 0 0 2px var(--accent)}' + TV + R + ':focus,' + TV + '.lk_mo:focus{outline:3px solid var(--focus,var(--accent));outline-offset:-1px;background:var(--s3,var(--panel2))}' + R + ':focus-visible,.lk_mo:focus-visible{outline:3px solid var(--focus,var(--accent));outline-offset:-1px;background:var(--s3,var(--panel2))}' +
    '@media (hover:hover){' + R + ':hover,.lk_mo:hover{background:var(--s3,var(--panel2))}}' + R + ':active{background:var(--s3,var(--panel2))}' +
    '.lk_mo{flex:none;width:48px;min-height:48px;padding:0;border:0;background:transparent;color:var(--text2,var(--text));border-radius:12px;cursor:pointer;display:flex;align-items:center;justify-content:center;font:inherit;font-size:.875rem;font-weight:600;touch-action:manipulation}.lk_mo .ico{width:1.4rem;height:1.4rem}' +
    '.lk_w.busy .lk_mo{width:auto;padding:0 14px;color:var(--text);text-decoration:underline}.lk_w.busy ' + '.lk_s{color:var(--accent-text,var(--accent))}html .lkb .src_row.lk[data-vstage]::after{display:none}' +
    '.lk_d{flex:1 0 100%;box-sizing:border-box;padding:4px 14px 12px;border-top:1px solid var(--line,#8884)}.lk_d p{margin:8px 0;font-size:.875rem;line-height:1.45;overflow-wrap:anywhere}.lk_d .src_meta{font-size:.8125rem}.lk_ac{display:flex;flex-wrap:wrap}.lk_d .btn{margin:6px 0 0;margin-inline-end:8px;min-height:44px;font-size:.875rem}' +
    '@media (max-height:500px){.lk_bt{min-height:0}.lk_bt small{display:none}.lk_best{padding:6px 12px;margin:4px 0}.lk_bt b{font-size:1.05rem}.lkb .lk_best .src_play{min-height:44px}}' +
    // a wide sheet: one line of columns, the name under it
    '@media (min-width:900px){' + R + '{grid-template-columns:4.4rem 12.5rem minmax(0,1fr) 5.5rem;min-height:60px}' + R + ' .lk_q{grid-row:1 / 3}' + R + ' .lk_a{grid-column:3;grid-row:1}' + R + ' .lk_z{grid-column:4;text-align:end}' + R + ' .lk_n{grid-column:2 / 5;grid-row:2}}' +
    [[R, 'padding:.8rem 1rem;grid-template-columns:6.6rem 16rem minmax(0,1fr) 7.4rem'], [R + ' .lk_q', 'font-size:2rem'],
      [[R + ' .lk_q small', R + ' .lk_n', '.lk_line', '.lk_c', '.lk_bt small', '.lk_d p', '.lk_d .btn', '.lkb .src_g small', '.lk_d .src_meta', '.lk_mo'].join(',' + TV), 'font-size:1.5rem'],
      [[R + ' .lk_s', R + ' .lk_z', R + ' .lk_a', '.lkb .src_g', '.lk_none p', '.lk_bl'].join(',' + TV), 'font-size:1.65rem'],
      ['.lkb .src_head h3', 'font-size:1.9rem'], ['.lk_line', 'min-height:3.4rem'], ['.lk_bt', 'min-height:8.6rem'], ['.lk_bt b', 'font-size:2.3rem'], ['.lkb .lk_best .src_play', 'font-size:1.9rem;min-width:18rem;min-height:5rem'], ['.lk_mo', 'width:5rem'], ['.lk_mo .ico', 'width:2rem;height:2rem'], ['.lk_c', 'min-height:3.6rem;border-radius:1.8rem;padding:0 1.4rem']].map((x) => TV + x[0] + '{' + x[1] + '}').join('');

  // host = {ready(r) verdict, parts(r) the badges of the old row, word(code) language name, why(code) reason in words,
  //   group(name) label, tried(r), picked(r), canTest(r), test(r), play(r, el), mark(r, bad), marked(r), only(group | ''), tgRef(r), redraw()}
  function ui(box, host) {
    if (!document.getElementById('lk_style')) { const s = mk('style'); s.id = 'lk_style'; s.textContent = CSS; document.head.append(s); }
    box.classList.add('lkb');
    const $ = (id) => box.querySelector('#' + id);
    const view = {ready: false, sub: false, q: '', lang: '', sort: ''}, NONE = {ready: false, sub: false, q: '', lang: ''};
    try { const v = TN.get('links_view', null); if (v) Object.keys(view).forEach((k) => { if (typeof v[k] === typeof view[k]) view[k] = v[k]; }); } catch (e) { /* nothing kept */ }
    const set = (o) => { Object.assign(view, o); try { TN.put('links_view', view); } catch (e) { /* not kept */ } host.redraw(); };
    const fact = (r) => facts(r, host.ready(r));
    const stText = (s) => (s.k === 'bad' ? host.why(s.why) : t('ll_s_' + s.k));
    const langText = (f) => (f.guess && f.langs.length ? t('ll_guess', host.word(f.langs[0])) : langs(f)), langs = (f) => f.langs.slice(0, 3).map(host.word).join(' + ') + (f.langs.length > 3 ? ' +' + (f.langs.length - 3) : '');
    const subText = (f) => (f.sub === 'he' ? t('ll_sub') : f.sub ? t('ll_sub_q') : '');
    // 11.7.0: the subtitles-inside mark: host.subs(r) when the host gives it, else `keep` (busy(): the mark the row shows
    // now - before, busy() redrew the row without it and sources.js had to write the row again to put it back)
    const subsOf = (r, keep) => { if (typeof host.subs === 'function') { try { return String(host.subs(r) || ''); } catch (e) { return ''; } } return keep || ''; };

    function html(r, keep) {
      const v = host.ready(r), s = stateOf(r, v), f = facts(r, v), hdr = /\b(dv|dovi|dolby.?vision)\b/i.test(r.label) ? 'Dolby' : /\bhdr/i.test(r.label) ? 'HDR' : '';
      const busy = r.el && r.el._busy, n = r.also && r.also.length;
      const mark = host.picked(r) ? t(document.querySelector('.pl-root') ? 'll_playing' : 'll_last') : host.tried(r) && s.k === 'bad' ? t('ll_tried') : r.isNew ? t('src_new') : '';
      // 11.7.0: the mark in the size cell; its "Hebrew" makes the "Hebrew subtitles" chip a repeat, so that chip goes
      const sb = subsOf(r, keep), subChip = f.sub && !(f.sub === 'he' && heMark(sb)) ? `<em${f.sub === 'he' ? ' class="lk_sh"' : ''}>${esc(subText(f))}</em>` : '';
      return `<span class="lk_q${f.q ? '' : ' no'}" dir="ltr">${f.q || '–'}${hdr ? `<small>${hdr}</small>` : ''}</span><span class="lk_s ${s.k}">${ico(busy ? 'refresh' : ICO[s.k])}<span>${esc(busy ? t('ll_open') : stText(s))}</span></span>` +
        (sb ? zCell(esc(size(r.size) || r.dur || ''), sb) : `<span class="lk_z"><bdi dir="ltr">${esc(size(r.size) || r.dur || '')}</bdi></span>`) +
        `<span class="lk_a">${[esc(langText(f) || t('ll_lang_no')), subChip, size(r.size) && r.dur ? `<bdi dir="ltr">${esc(r.dur)}</bdi>` : '', n ? esc(t('ll_src_n', n + 1)) : ''].filter(Boolean).map((x) => `<i class="lk_ch">${x}</i>`).join('')}</span>` +
        `<span class="lk_n">${mark ? `<span class="lk_m">${esc(mark)}</span> · ` : ''}<bdi>${esc(r.tm ? host.group('telemedia') : r.from || host.group(r.group))}</bdi> · ${r.tagged ? '🏷️ ' : ''}<bdi>${esc(shortName(r.label || r.from))}</bdi></span>`;
    }
    // the details and actions of a row, built when they are opened
    function panel(el) {
      const r = el._r, d = mk('div', 'lk_d'), P = host.parts(r), a = mk('div', 'lk_ac');
      d.innerHTML = `<p dir="auto"><bdi>${esc(r.full || r.label || '')}</bdi></p><div class="src_meta">${Object.keys(P).filter((k) => k !== 'name').map((k) => P[k]).filter(Boolean).join('')}</div>`;
      const act = (k, text, fn) => { const b = TN.button('btn ghost', text, fn); b.type = 'button'; b.setAttribute('data-k', 'la:' + k); a.append(b); return b; };
      if (host.canTest(r)) act('test', t('ll_test'), () => { close(el, true); host.test(r); });
      act('copy', t('ll_copy'), () => TN.copy(r.full || r.label || ''));
      // 11.15: tie this Telegram file to the title (or to another one), or untie it
      if (r.tg && root.TNShelf) root.TNShelf.menuFor(r.tg, r.rq || null).forEach((m, i) => act('shelf' + i, m.label, () => { close(el, true); m.onClick(); }));
      if (r.tg) {
        act('tg', t('ll_tg'), async () => {
          const tp = await TN.provider('tgplay').catch(() => null), x = host.tgRef(r), m = x.message || {}, pid = m.peerId && m.peerId.channelId;
          const url = tp && tp.tgLink ? tp.tgLink(x.peer || (m.chat && m.chat.username) || (pid ? '-100' + pid : ''), x.msg || m.id) : '';
          if (!url) { TN.toast(t('ll_nomsg'), {kind: 'error'}); return; }
          TN.closeModal(); TN.go(TN.link('telegram', {link: url}));
        });
        const sv = act('save', t('ll_save'), async () => {
          if (sv.disabled) return;
          sv.disabled = true;
          const ac = new AbortController(), pg = TN.progress ? TN.progress.open({title: t('ll_save'), host: d, cancel: () => ac.abort()}) : null;
          let tp = null;
          try {
            tp = await TN.provider('tgplay');
            await tp.save(host.tgRef(r), {signal: ac.signal, onProgress: (x, y) => { if (pg) pg.set(x, y); }});
            if (pg) pg.done(true);
          } catch (e) { if (pg) pg.done(false); if (!ac.signal.aborted) TN.toast(tp && tp.errorText ? tp.errorText(e) : t('src_err'), {kind: 'error'}); }
          sv.disabled = false;
        });
      }
      const bad = host.marked(r);
      act('mark', t(bad ? 'll_unmark' : 'll_mark'), () => { close(el, true); host.mark(r, !bad); });
      act('only', t('ll_only'), () => host.only(r.group));
      d.append(a);
      if (r.alts && r.alts.length) {
        const p = mk('p'), c = mk('div', 'lk_ac'); p.textContent = t('ll_copies');
        r.alts.slice(0, 8).forEach((x, i) => { const b = TN.button('btn ghost', '', () => { close(el, true); host.play(x, el); }); b.type = 'button'; b.setAttribute('data-k', 'lc:' + i); b.innerHTML = ico('play') + '<bdi>' + esc([x.from || host.group(x.group), size(x.size)].filter(Boolean).join(' · ')) + '</bdi>'; c.append(b); });
        d.append(p, c);
      }
      return d;
    }
    function label(el) {
      const m = el._m, on = !!el._d, tx = el._busy ? t('ll_cancel') : on ? t('ll_less') : t('ll_more', shortName(el._r.label || el._r.from)), h = el._busy ? esc(tx) : ico(on ? 'up' : 'dots');
      if (m._h !== h) { m._h = h; m.innerHTML = h; }
      m.setAttribute('aria-label', tx); m.title = tx; m.setAttribute('aria-expanded', String(on));
    }
    function close(el, focus) {
      if (!el._d) return false;
      el._d.remove(); el._d = null; label(el);
      if (focus) { try { el.focus({preventScroll: true}); } catch (e) { el.focus(); } }
      return true;
    }
    // a row element -> its frame: the row, "more" beside it, the details under both
    function wrap(el) {
      const w = mk('div', 'lk_w'), m = mk('button', 'lk_mo');
      el.classList.add('lk'); el._w = w; el._m = m; m._row = el; m.type = 'button'; m.setAttribute('data-k', 'lm:' + el._k);
      m.onclick = () => {
        if (el._busy) { const stop = el._busy; busy(el, null); stop(); return; }
        if (close(el)) return;
        el._d = panel(el); w.append(el._d); label(el);
        if (HTML.getAttribute('data-shell') === 'tv' || HTML.getAttribute('data-input') === 'key') { const b = el._d.querySelector('button'); if (b) b.focus(); } else if (el._d.getBoundingClientRect().bottom > innerHeight) el._d.scrollIntoView({block: 'nearest'});
      };
      // 11.9.0: a Tizen / webOS remote's Back (key code 10009 / 461) and Backspace on the TV shell (as app.js reads them) closed
      // the whole sheet instead of the open details
      const back = (e) => /^(Escape|GoBack|BrowserBack)$/.test(e.key) || e.keyCode === 10009 || e.keyCode === 461 ||
        (e.key === 'Backspace' && HTML.getAttribute('data-shell') === 'tv' && !/^(INPUT|TEXTAREA|SELECT)$/.test((e.target && e.target.tagName) || ''));
      w.addEventListener('keydown', (e) => { if (back(e) && close(el, true)) { e.preventDefault(); e.stopPropagation(); } });
      w.append(el, m); label(el);
      return w;
    }
    // the press of a row: its words say "opening", "more" becomes "cancel" (stop = what cancel does; null = over)
    function busy(el, stop) {
      if (!el || !el._w) return;
      el._busy = stop || null; el._w.classList.toggle('busy', !!stop); el.setAttribute('aria-busy', String(!!stop));
      el.innerHTML = el._h = html(el._r, markIn(el._h)); label(el);   // 11.7.0: keeps the subtitles mark
    }

    // ---- the card, the filters, the line of the search
    const card = mk('div', 'lk_best'), txt = mk('div', 'lk_bt'), play = TN.button('btn src_play', '', (e) => { if (card._go) card._go(e); });
    const looking = () => { card.setAttribute('data-w', '1'); play.disabled = true; card._h = ''; txt.innerHTML = `<small>${esc(t('ll_look'))}</small>`; };
    card.id = 'src_best'; play.type = 'button'; play.setAttribute('data-k', 'best'); play.textContent = t('ll_play'); card.append(txt, play); looking();
    const bar = mk('div', 'lk_bar'), line = mk('div', 'lk_line'), none = mk('div', 'lk_none');
    bar.setAttribute('role', 'group'); bar.setAttribute('aria-label', t('ll_f')); bar.hidden = true; none.hidden = true;
    line.setAttribute('role', 'status'); line.innerHTML = '<i></i><span></span>';
    { const p = mk('p'), b = TN.button('btn', '', () => set(NONE)); p.textContent = t('ll_none'); b.setAttribute('data-k', 'lf:none'); none.append(p, b); }
    const list = $('src_list'), at = (el, next) => next.parentNode.insertBefore(el, next);
    at(card, $('src_head').nextSibling); at(bar, list); at(line, list); at(none, list);
    line.append($('src_top'));                    // "test links" / "search again" stand beside the line that says what was found
    // the old chips (several sources at once) stay, folded under the list
    const many = mk('details', 'src_errbox'); many.setAttribute('data-nofirst', ''); many.innerHTML = `<summary data-k="many">${esc(t('ll_many'))}</summary>`; many.append($('src_kinds')); at(many, $('src_errs'));
    const chips = {};
    const toggle = (k, name) => { const b = mk('button', 'lk_c'); b.type = 'button'; b.setAttribute('data-k', 'lf:' + k); b.onclick = () => set({[k]: !view[k]}); b._n = name; return (chips[k] = b); };
    const choice = (k, name, fn) => {
      const w = mk('label', 'lk_c sel'), s = mk('select'), x = mk('span');
      s.setAttribute('aria-label', name); s.setAttribute('data-k', 'lf:' + k); s.onchange = () => fn(s.value);
      s.onfocus = () => { if (HTML.getAttribute('data-input') === 'key' || HTML.getAttribute('data-shell') === 'tv') w.classList.add('foc'); }; s.onblur = () => w.classList.remove('foc');
      w.append(x, s); w._n = name; w._s = s; w._x = x;
      return (chips[k] = w);
    };
    const clear = mk('button', 'lk_c'); clear.type = 'button'; clear.textContent = t('ll_clear'); clear.setAttribute('data-k', 'lf:clear'); clear.hidden = true; clear.onclick = () => { if (clear._src) host.only(''); set(NONE); };
    bar.append(toggle('ready', t('ll_ready')), choice('q', t('ll_q'), (v) => set({q: v})), choice('lang', t('ll_lang'), (v) => set({lang: v})), toggle('sub', t('ll_sub')), choice('from', t('ll_from'), (v) => { if (v !== '+') host.only(v); }), choice('sort', t('ll_sort'), (v) => set({sort: v})), clear);
    const putToggle = (k, n) => { const b = chips[k], h = `${esc(b._n)}&nbsp;<bdi>${n}</bdi>`; if (b._h !== h) { b._h = h; b.innerHTML = h; } b.classList.toggle('on', view[k]); b.setAttribute('aria-pressed', String(view[k])); };
    const putChoice = (k, cur, opts) => {
      const w = chips[k], o = opts.some((x) => x[0] === cur) ? opts : opts.concat([[cur, k === 'lang' ? host.word(cur) : cur, 0]]), sig = JSON.stringify([cur, o]);
      // (an open list on a phone is not rebuilt under the finger)
      if (w._sig === sig || (w._cur === cur && document.activeElement === w._s && HTML.getAttribute('data-shell') === 'phone')) return;
      w._sig = sig; w._cur = cur;
      w._s.innerHTML = o.map((x) => `<option value="${esc(x[0])}">${esc(x[1] + (x[2] === undefined ? '' : ' (' + x[2] + ')'))}</option>`).join('');
      w._s.value = cur;
      w._x.textContent = cur ? o.find((x) => x[0] === cur)[1] : w._n; w.classList.toggle('on', !!cur);
    };
    // rows = every good row, before the filter; kinds / off = the sources and the hidden ones
    function draw(rows, kinds, off) {
      const fs = rows.map(fact), c = counts(fs, view), left = kinds.filter((k) => off.indexOf(k.name) < 0), any = t('ll_any'), idle = !viewOn(view) && !off.length;
      bar.hidden = rows.length < 2 && idle;
      many.hidden = kinds.length < 2;
      putToggle('ready', c.ready); putToggle('sub', c.sub);
      putChoice('q', view.q, [['', any]].concat(['4K', '1440p', '1080p', '720p', 'SD'].filter((q) => c.q[q]).map((q) => [q, q, c.q[q]])));
      putChoice('lang', view.lang, [['', any]].concat(Object.keys(c.lang).sort((a, b) => c.lang[b] - c.lang[a]).map((l) => [l, host.word(l), c.lang[l]])));
      const src = off.length ? (left.length === 1 ? left[0].name : '+') : '';
      putChoice('from', src, [['', any]].concat(kinds.map((k) => [k.name, host.group(k.name), k.n]), src === '+' ? [['+', left.map((k) => host.group(k.name)).join(' + ')]] : []));
      putChoice('sort', view.sort, [['', t('ll_o_rec')]].concat(['quality', 'small', 'big'].map((s) => [s, t('ll_o_' + s)])));
      clear._src = off.length > 0;
      if (clear.hidden !== idle) clear.hidden = idle;
      none.hidden = !(viewOn(view) && rows.length && !fs.some((f) => viewKeep(view, f)));
      if (!none.hidden) none.lastChild.textContent = t('ll_none_b', rows.length);
    }
    // the card: r = the best link (null = none yet), go = its press, from = the resume point in words
    function best(r, go, from) {
      card._go = go;
      if (!r) { if (card.getAttribute('data-w') !== '1') looking(); return; }
      const v = host.ready(r), f = facts(r, v), s = stateOf(r, v), z = size(r.size);
      const h = `<small>${esc(t('ll_best'))}</small><b>${[f.q ? `<bdi dir="ltr">${f.q}</bdi>` : '', esc(langText(f)), esc(subText(f))].filter(Boolean).join(' · ') || `<bdi>${esc(shortName(r.label))}</bdi>`}</b>` +
        `<span class="lk_bl">${[`<span class="lk_s ${s.k}">${esc(stText(s))}</span>`, z ? `<bdi dir="ltr">${z}</bdi>` : '', esc(host.group(r.tm ? 'telemedia' : r.group))].filter(Boolean).join(' · ')}</span>`;
      if (card._h !== h) { card._h = h; txt.innerHTML = h; }
      if (card._k !== r) { card._k = r; card._mv = Date.now(); }
      const b = ico('play') + '<span>' + esc(from ? t('ll_resume', from) : t('ll_play')) + '</span>';
      if (play._h !== b) { play._h = b; play.innerHTML = b; }
      if (play.disabled) { play.disabled = false; card.setAttribute('data-w', '0'); }
    }
    // the search in one slim line of fixed height: names = the sources still searching
    function search(names, n, done) {
      const x = Array.from(new Set(names)), of = x.length > 2 ? t('ll_etc', x.slice(0, 2).join(', '), x.length - 2) : x.join(', ');
      const s = done || !of ? (n ? t('ll_found', n) : '') : n ? t('ll_in', n, of) : t('ll_in0', of);
      if (line._s !== s) { line._s = s; line.children[1].textContent = s; }
      line.classList.toggle('done', !!done);
      if (card.hidden !== (!!done && !n)) card.hidden = !!done && !n;      // 11.18.0: the search ended with nothing: the card said "looking for the best link" for ever
    }
    return {html, wrap, busy, draw, best, search, card, play, on: () => viewOn(view), name: () => 'v', sig: () => JSON.stringify(view), sort: (rows) => ownerFirst(sortRows(rows, view.sort), fact), keep: (r) => viewKeep(view, fact(r))};
  }
  G.TNLinkList = Object.assign({ui}, pure);
})(typeof self !== 'undefined' ? self : globalThis);
