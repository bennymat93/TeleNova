// tgshelf.js - the Telegram shelf (11.15): what StreamGram does with a server, done by the app itself with the signed-in
// Telegram of this device. window.TNShelf (service provider 'tgshelf'), page '#/shelf[/v=<view>&...]'.
//   tags      a Telegram file tied by hand to a film / an episode: first in that title's links from then on. The '/tag <id>'
//             replies StreamGram users write (tt0137523, tmdb:550, tt0108778:1:1, or a name) are read too
//   series    a channel (or the part of it that holds given words) shown as a series with seasons and episodes
//   folders   the account's own Telegram folders, their chats and newest videos
//   Home      a channel, a folder or a series as a row on Home
// What is kept: store 'tg_shelf' (synced, one item at a time: mergeShelf) = {v: 1, items: {key: {.., at}}, gone: {key: ms}}
//   't:<chat>:<msg>@<target>' tag (target 'movie:550' | 'tv:1668:1:5'), 's:<id>' series, 'c:<chat>' channel row, 'f:<id>' folder row, 'l:0' the row of live broadcasts
// The list of a channel's videos (names only) stays in this browser's IndexedDB 'bn_tgshelf'. Nothing is written to Telegram
// unless the viewer presses "write /tag" on a file of a chat of their own.
(function (G) {
  'use strict';
  const str = (v) => (v === null || v === undefined ? '' : String(v));
  // ------------------------------------------------------------------ the store (pure)
  // the store's rules live in websync.js (loaded with the page, before this file): the sync merges item by item with them
  const SH = (typeof module !== 'undefined' && module.exports ? require('./websync.js') : G.WebSync).shelf;
  const {KEY_RX, CAP, atOf, clean, mergeShelf, withItem, without} = SH;

  // ------------------------------------------------------------------ tags (pure)
  // a request of sources.js -> 'movie:550' | 'tv:1668:1:5' | '' (no TMDb id, or a series without an episode)
  function targetOf(q) {
    if (!q || !/^\d+$/.test(str(q.id))) return '';
    if (q.type !== 'tv' && q.season == null) return 'movie:' + q.id;
    return q.season != null && q.episode != null ? 'tv:' + q.id + ':' + Number(q.season) + ':' + Number(q.episode) : '';
  }
  // the ids '/tag' may name for it, as StreamGram writes them
  function tagIds(q) {
    const tv = q && (q.type === 'tv' || q.season != null), end = tv ? ':' + Number(q.season) + ':' + Number(q.episode) : '', out = [];
    if (!q || (tv && (q.season == null || q.episode == null))) return out;
    if (/^tt\d+$/.test(str(q.imdb))) out.push(q.imdb + end);
    if (/^\d+$/.test(str(q.id))) out.push('tmdb:' + q.id + end);
    return out;
  }
  const plain = (s) => str(s).normalize('NFKD').replace(/[\u0300-\u036f\u0591-\u05c7\u064b-\u065f\u0670]/g, '').toLowerCase()
    .replace(/[\u0660-\u0669]/g, (c) => String(c.charCodeAt(0) - 0x660)).replace(/[^0-9a-z\u05d0-\u05ea\u0400-\u04ff\u0600-\u06ff\u00c0-\u024f]+/g, ' ').replace(/ё/g, 'е').trim();
  // is the text of a message a '/tag' of this title: by its id, or by one of its names (+ year / SxxEyy, as StreamGram reads)
  function tagFits(text, q) {
    const m = /^\/tag(?:@\w+)?\s+(.+?)\s*$/i.exec(str(text).trim());
    if (!m) return false;
    const v = m[1].toLowerCase();
    if (tagIds(q).some((x) => x.toLowerCase() === v)) return true;
    if (/^(?:tt\d+|tmdb:\d+)(?::|$)/.test(v)) return false;
    const names = [q.title, q.original].concat(q.alts || []).map(plain).filter((x) => x.length > 1), said = plain(m[1]);
    if (q.type !== 'tv' && q.season == null) return names.some((n) => said === n || (q.year && said === n + ' ' + q.year));
    const p = numbersOf([m[1]], '');
    return !!p && p.s === Number(q.season) && p.e === Number(q.episode) && names.some((n) => said.indexOf(n) === 0);
  }
  const tagRowOf = (key, x) => {
    const m = /^t:(-?\d+):(\d+)@/.exec(key);
    return {backend: 'tg', chat_id: m[1], msg_id: Number(m[2]), file: str(x.f), size: Number(x.s) || 0, duration: Number(x.d) || 0, mime: str(x.m), caption: '', chat_title: str(x.c), chat_username: x.u || null,
      quality: qualityOf({f: x.f, h: x.h, w: x.w}), langs: [], date: 0, doc_id: '', tagged: true};
  };
  function tagsFor(st, q) {
    const tg = targetOf(q), s = clean(st);
    return tg ? Object.keys(s.items).filter((k) => k.slice(0, 2) === 't:' && k.slice(k.indexOf('@') + 1) === tg).sort((a, b) => atOf(s.items[b]) - atOf(s.items[a])).map((k) => tagRowOf(k, s.items[k])) : [];
  }
  // the tagged rows first, the same file once
  function mix(tagged, rows) {
    if (!tagged.length) return rows;
    const id = (r) => r.chat_id + ':' + r.msg_id, out = [], seen = new Set();
    for (const r of tagged) {
      if (seen.has(id(r))) continue;
      seen.add(id(r));
      const full = (rows || []).find((x) => id(x) === id(r));
      out.push(full ? Object.assign({}, full, {tagged: true}) : r);
    }
    const docs = new Set(out.map((r) => r.doc_id).filter(Boolean));
    const rest = (rows || []).filter((r) => !seen.has(id(r)) && !(r.doc_id && docs.has(r.doc_id)));
    return Object.assign(out.concat(rest), {skipped: rows && rows.skipped, queries: rows && rows.queries});
  }

  // ------------------------------------------------------------------ a channel as a series (pure)
  const qStep = (n) => (n >= 1800 ? 2160 : n >= 1000 ? 1080 : n >= 700 ? 720 : n >= 400 ? 480 : n > 0 ? 360 : 0);
  function qualityOf(r) {
    const m = /(?:^|[^0-9])(2160|1080|720|576|480|360)[pi]?(?![0-9])/i.exec(str(r.f) + ' ' + str(r.c));
    if (m) return Number(m[1]);
    if (/(?:^|[^a-z0-9])(?:4k|uhd)(?![a-z0-9])/i.test(str(r.f))) return 2160;
    const w = Number(r.w) || 0, h = Number(r.h) || 0;
    return Math.max(w >= 3200 ? 2160 : w >= 1700 ? 1080 : w >= 1200 ? 720 : 0, qStep(Math.min(w || h, h || w)));
  }
  // the words for "season" and "episode" in the languages a channel may be written in (after plain(): no accents, small letters;
  // the Russian short i loses its mark there too)
  const SW = 'עונה|season|seasons|сезон|الموسم|موسم|temporada', EW = 'פרק|פרקים|episode|episodes|ep|серия|серии|эпизод|выпуск|الحلقة|حلقة|episodio|capitulo|cap';
  const N = '(\\d{1,4})', S2 = '(\\d{1,2})', B = '(?:^|[^0-9a-z\\u05d0-\\u05ea\\u0400-\\u04ff\\u0600-\\u06ff])', E9 = '(?![0-9])';
  const BOTH = [
    [B + 's ?' + S2 + ' ?ep? ?' + N + E9, 1, 2], [B + S2 + 'x(\\d{1,3})(?![0-9a-z])', 1, 2], [B + 'ע ?' + S2 + ' ?פ ?' + N + E9, 1, 2], [B + 't ?' + S2 + ' ?e ?' + N + E9, 1, 2],
    [B + '(?:' + SW + ') ?' + S2 + E9 + '.{0,40}?' + '(?:' + EW + ') ?' + N + E9, 1, 2],
    [B + S2 + ' ?(?:и |ыи |ои |th |st |nd |rd )?(?:сезон|season).{0,30}?' + '(?:' + EW + ') ?' + N + E9, 1, 2],
    [B + S2 + ' ?(?:и |ыи |ои )?сезон.{0,30}?' + N + ' ?(?:я )?(?:серия|эпизод|выпуск)', 1, 2],
    [B + '(?:' + EW + ') ?' + N + E9 + '.{0,40}?(?:' + SW + ') ?' + S2 + E9, 2, 1],
    [B + N + ' ?(?:я )?(?:серия|эпизод|выпуск).{0,30}?' + S2 + ' ?(?:и |ыи |ои )?сезон', 2, 1],
    [B + 's ?' + S2 + E9 + '.{0,20}?(?:' + EW + ') ?' + N + E9, 1, 2],
  ].map((x) => [new RegExp(x[0]), x[1], x[2]]);
  const ONE = [B + '(?:' + EW + ') ?' + N + E9, B + 'פ ?' + N + E9, B + 'e ?' + N + E9, B + N + ' ?(?:я )?(?:серия|эпизод|выпуск)'].map((x) => new RegExp(x));
  const SEASON = [new RegExp(B + '(?:' + SW + ') ?' + S2 + E9), new RegExp(B + S2 + ' ?(?:и |ыи |ои )?(?:сезон|season)'), new RegExp(B + 's ?' + S2 + E9)];
  const NOT_EP = new Set([240, 360, 480, 540, 576, 720, 1080, 1440, 2160, 264, 265]);
  function seasonOf(text) { const t = plain(text); for (const re of SEASON) { const m = re.exec(t); if (m) return Number(m[1]); } return null; }
  // the season / episode a video's own texts state -> {s (null = not said), e} | null. texts: the caption's first lines, then
  // the file name; drop = the name of the show (its own numbers are no episode number)
  function numbersOf(texts, drop) {
    const all = (texts || []).filter(Boolean).map(plain);
    for (const t of all) for (const [re, a, b] of BOTH) { const m = re.exec(t); if (m) return {s: Number(m[a]), e: Number(m[b])}; }
    for (let i = 0; i < all.length; i++) {
      const raw = /(?:^|\s)#(\d{1,4})(?![0-9a-z])/i.exec(str((texts || []).filter(Boolean)[i]));
      const m = ONE.map((re) => re.exec(all[i])).find(Boolean) || raw;
      if (m) { let s = null; for (const t of all) if (s === null) s = seasonOf(t); return {s, e: Number(m[1])}; }
    }
    const d = plain(drop);
    for (let t of all) {
      if (d) t = (' ' + t + ' ').split(' ' + d + ' ').join(' ').trim();
      const w = t.split(' ');
      for (let i = 0; i < w.length; i++) {
        const n = Number(w[i]);
        if (!/^\d{1,4}$/.test(w[i]) || NOT_EP.has(n) || (n >= 1950 && n <= 2035) || /^(?:gb|mb|kbps|fps|bit|bits|p|min)$/.test(w[i + 1] || '') || /^(?:x|h|aac|ac|ddp|dd)$/.test(w[i - 1] || '')) continue;
        if (/^\d$/.test(w[i]) && /^\d$/.test(w[i + 1] || '') && /^(?:0|1)$/.test(w[i + 1])) { i++; continue; }      // "5 1", "2 0": sound channels
        let s = null;
        for (const x of all) if (s === null) s = seasonOf(x);
        return {s, e: n};
      }
    }
    return null;
  }
  const stem = (f) => str(f).replace(/\.[a-z0-9]{2,4}$/i, '');
  const linesOf = (c) => str(c).split(/[\r\n]+/).map((x) => x.trim()).filter(Boolean).slice(0, 3);
  const words = (kw) => [...new Set((Array.isArray(kw) ? kw : str(kw).split(/[,\n،]/)).map((x) => str(x).trim()).filter((x) => plain(x)))].slice(0, 10);
  function fitsWords(r, kw) {
    const l = words(kw).map(plain);
    if (!l.length) return true;
    const t = ' ' + plain(r.f) + ' ' + plain(r.c) + ' ';
    return l.some((w) => t.indexOf(w) >= 0);
  }
  // rows of a channel {m, f, c, s, d, w, h, t} -> {seasons: [{s, eps: [{s, e, title, files}]}], n: videos used, out: videos left out, dated}
  // (dated: no video states a number, so they are numbered by their order in the channel, oldest first)
  function buildSeries(rows, o) {
    o = o || {};
    const use = (rows || []).filter((r) => fitsWords(r, o.kw));
    const chat = seasonOf(o.name) || seasonOf(o.chat) || 1, map = new Map();
    let got = use.map((r) => { const w = words(o.kw), drop = o.name && !w.length ? o.name : w.slice().sort((a, b) => b.length - a.length).find((x) => fitsWords(r, [x])) || o.name; return [r, numbersOf(linesOf(r.c).concat(stem(r.f)), drop)]; });
    const dated = use.length > 0 && !got.some((x) => x[1]);
    if (dated) got = use.slice().sort((a, b) => a.m - b.m).map((r, i) => [r, {s: chat, e: i + 1}]);
    let out = 0;
    for (const [r, p] of got) {
      if (!p) { out++; continue; }
      const s = p.s === null ? chat : p.s, k = s + ':' + p.e;
      if (!map.has(k)) map.set(k, {s, e: p.e, title: '', files: []});
      map.get(k).files.push(r);
    }
    const seasons = new Map();
    for (const ep of map.values()) {
      ep.files.sort((a, b) => qRank(b) - qRank(a) || (b.s || 0) - (a.s || 0));
      const f = ep.files[0];
      ep.title = (linesOf(f.c)[0] || stem(f.f)).slice(0, 110);
      if (!seasons.has(ep.s)) seasons.set(ep.s, []);
      seasons.get(ep.s).push(ep);
    }
    const list = [...seasons.keys()].sort((a, b) => (a === 0) - (b === 0) || a - b).map((s) => ({s, eps: seasons.get(s).sort((a, b) => a.e - b.e)}));
    return {seasons: list, n: use.length - out, out, dated};
  }
  const qRank = (r) => { const q = qualityOf(r); return q > 1080 ? 900 : q; };      // (1080p first: 4K is heavy for most devices)
  function epAfter(b, s, e) {
    const all = [].concat(...b.seasons.map((x) => x.eps)), i = all.findIndex((x) => x.s === s && x.e === e);
    return i >= 0 ? all[i + 1] || null : null;
  }
  // names that repeat in a channel's videos: what to offer as "series in this channel"
  function namesIn(rows) {
    const n = new Map();
    for (const r of rows || []) {
      const t = plain(linesOf(r.c)[0] || '') || plain(stem(r.f)), f = plain(stem(r.f));
      for (const x of new Set([t, f])) {
        let cut = x.length;
        for (const re of BOTH.map((b) => b[0]).concat(ONE, SEASON)) { const m = re.exec(x); if (m) cut = Math.min(cut, m.index); }
        const name = x.slice(0, cut).replace(/\s+\d+$/, '').trim();
        if (cut < x.length && name.length >= 3 && name.length <= 60) { n.set(name, (n.get(name) || 0) + 1); break; }
      }
    }
    return [...n.entries()].filter((x) => x[1] >= 3).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([name, count]) => ({name, count}));
  }

  // ------------------------------------------------------------------ folders (pure)
  // a DialogFilter -> does this chat belong to it (Telegram's own rule: excluded, then named, then by its kind)
  function inFolder(f, id, ent, o) {
    if ((f.excludeIds || []).indexOf(id) >= 0) return false;
    if ((f.includeIds || []).indexOf(id) >= 0) return true;
    if (f.excludeArchived && o && o.archived) return false;
    if (!ent) return false;
    if (ent.bot) return !!f.bots;
    if (ent.broadcast) return !!f.broadcasts;
    if (ent.title !== undefined) return !!f.groups;
    return ent.contact ? !!f.contacts : !!f.nonContacts;
  }
  function folderOf(f, markedId) {
    if (!f || !/^DialogFilter(?:Chatlist)?$/.test(f.className || '') || f.id === undefined) return null;
    const ids = (l) => (l || []).map(markedId).filter(Boolean), ti = f.title && typeof f.title === 'object' ? f.title.text : f.title;
    return {id: Number(f.id), title: str(ti), emoji: str(f.emoticon), includeIds: ids(f.pinnedPeers).concat(ids(f.includePeers)), excludeIds: ids(f.excludePeers), bots: !!f.bots, broadcasts: !!f.broadcasts,
      groups: !!f.groups, contacts: !!f.contacts, nonContacts: !!f.nonContacts, excludeArchived: !!f.excludeArchived};
  }

  const pure = {CAP, KEY_RX, clean, mergeShelf, withItem, without, targetOf, tagIds, tagFits, tagsFor, mix, plain, qualityOf, numbersOf, seasonOf, fitsWords, words, buildSeries, epAfter, namesIn, inFolder, folderOf};
  G.TNShelfCore = pure;
  if (typeof module !== 'undefined' && module.exports) module.exports = pure;
  const TN = G.TN;
  if (!TN || typeof document === 'undefined') return;

  // ================================================================== the app side
  TN.i18n.add({
    he: {sh_title: 'מדף הטלגרם', sh_intro: 'ערוץ כסדרה, התיקיות שלכם מטלגרם, וקבצים ששויכו לסרט או לפרק.', sh_series: 'סדרות מערוצים', sh_folders: 'התיקיות שלי בטלגרם', sh_tags: 'קבצים ששויכו', sh_live: 'שידורים חיים בטלגרם',
      sh_series_none: 'אין עדיין סדרות. פתחו ערוץ בטלגרם ולחצו "הצגה כסדרה".', sh_open_chats: 'הערוצים שלי', sh_as_series: 'הצגה כסדרה', sh_home_add: 'הוספה למסך הבית', sh_home_del: 'הסרה ממסך הבית', sh_home_on: 'השורה נוספה למסך הבית.', sh_home_off: 'השורה הוסרה ממסך הבית.',
      sh_scan: 'קורא את רשימת הסרטונים: %s', sh_scan_stop: 'עצירה', sh_scan_more: 'הערוץ גדול. נקראו %s הסרטונים האחרונים.', sh_scan_flood: 'טלגרם ביקש לחכות %s שניות. מה שנקרא עד עכשיו מוצג.',
      sh_name: 'שם הסדרה', sh_kw: 'מילים שמופיעות בסרטונים של הסדרה', sh_kw_hint: 'אפשר עד 10, מופרדות בפסיק. ריק = כל הערוץ הוא סדרה אחת.', sh_found: 'שמות שחוזרים בערוץ', sh_link: 'קישור לסדרה בקטלוג', sh_link_on: 'מקושר: %s', sh_link_off: 'ביטול הקישור',
      sh_link_hint: 'עם קישור, הפרקים מהערוץ יופיעו ראשונים גם בעמוד הרגיל של הסדרה, עם פוסטר ותקציר.', sh_preview: 'תצוגה מקדימה', sh_pv_sum: '%s עונות, %s פרקים', sh_pv_out: '%s סרטונים בלי מספר פרק לא נכללו.', sh_pv_dated: 'לא נמצאו מספרי פרקים, לכן הסרטונים ממוספרים לפי התאריך.',
      sh_pv_none: 'לא נמצאו סרטונים שמתאימים למילים האלה.', sh_save: 'שמירה', sh_save_more: 'שמירה והוספת עוד סדרה', sh_saved: 'הסדרה נשמרה.', sh_edit: 'עריכה', sh_del: 'מחיקה', sh_del_q: 'למחוק את הסדרה מהמדף?', sh_del_txt: 'שום דבר לא נמחק בטלגרם.', sh_refresh: 'בדיקת פרקים חדשים',
      sh_season: 'עונה %s', sh_specials: 'מיוחדים', sh_ep: 'פרק %s', sh_files: '%s קבצים', sh_page: 'לעמוד הסדרה', sh_gone: 'הפריט כבר לא נמצא.', sh_err: 'טלגרם לא ענה: %s', sh_login: 'צריך להתחבר לטלגרם.', sh_login_b: 'התחברות', sh_none: 'אין כאן סרטונים.', sh_loading: 'טוען…',
      sh_f_arc: 'ארכיון', sh_f_main: 'רשימה ראשית', sh_f_none: 'אין תיקיות בחשבון הטלגרם. אפשר ליצור תיקייה באפליקציית טלגרם והיא תופיע כאן.', sh_f_chats: 'הצ\'אטים בתיקייה', sh_f_new: 'סרטונים אחרונים', sh_t_none: 'עוד לא שויכו קבצים. ברשימת הקישורים או ברשימת קבצים של ערוץ: לחיצה ארוכה על קובץ.',
      sh_tag_this: 'זה הקובץ הנכון', sh_untag_this: 'ביטול השיוך', sh_tag_to: 'שיוך לסרט או לפרק', sh_tag_tg: 'כתיבת ‎/tag בטלגרם', sh_tagged: 'הקובץ שויך: %s. הוא יופיע ראשון.', sh_untagged: 'השיוך בוטל.', sh_tag_sent: 'התגובה ‎/tag נכתבה בטלגרם.', sh_tag_sent_no: 'לא ניתן לכתוב כאן: %s',
      sh_pick: 'לאיזה סרט או סדרה?', sh_pick_ph: 'שם הסרט או הסדרה', sh_pick_go: 'חיפוש', sh_pick_none: 'לא נמצאו כותרים.', sh_pick_se: 'איזה פרק?', sh_pick_s: 'עונה', sh_pick_e: 'פרק', sh_ok: 'אישור', sh_need_key: 'לשיוך לכותר צריך מפתח TMDb (בהגדרות, שירותים).', sh_hold: 'לחיצה ארוכה על קובץ (או כפתור התפריט בשלט): שיוך לסרט או לפרק.'},
    en: {sh_title: 'Telegram shelf', sh_intro: 'A channel as a series, your Telegram folders, and files tied to a film or an episode.', sh_series: 'Series from channels', sh_folders: 'My Telegram folders', sh_tags: 'Tied files', sh_live: 'Live broadcasts on Telegram',
      sh_series_none: 'No series yet. Open a channel in Telegram and press "Show as a series".', sh_open_chats: 'My channels', sh_as_series: 'Show as a series', sh_home_add: 'Add to Home', sh_home_del: 'Remove from Home', sh_home_on: 'The row was added to Home.', sh_home_off: 'The row was removed from Home.',
      sh_scan: 'Reading the list of videos: %s', sh_scan_stop: 'Stop', sh_scan_more: 'A large channel. The newest %s videos were read.', sh_scan_flood: 'Telegram asked to wait %s seconds. What was read so far is shown.',
      sh_name: 'Name of the series', sh_kw: 'Words found in the videos of this series', sh_kw_hint: 'Up to 10, separated by commas. Empty = the whole channel is one series.', sh_found: 'Names that repeat in this channel', sh_link: 'Link to a series in the catalogue', sh_link_on: 'Linked: %s', sh_link_off: 'Remove the link',
      sh_link_hint: 'With a link, the channel\'s episodes also come first on the usual page of the series, with its poster and plot.', sh_preview: 'Preview', sh_pv_sum: '%s seasons, %s episodes', sh_pv_out: '%s videos without an episode number were left out.', sh_pv_dated: 'No episode numbers were found, so the videos are numbered by date.',
      sh_pv_none: 'No videos match these words.', sh_save: 'Save', sh_save_more: 'Save and add another series', sh_saved: 'The series was saved.', sh_edit: 'Edit', sh_del: 'Delete', sh_del_q: 'Delete this series from the shelf?', sh_del_txt: 'Nothing is deleted in Telegram.', sh_refresh: 'Look for new episodes',
      sh_season: 'Season %s', sh_specials: 'Specials', sh_ep: 'Episode %s', sh_files: '%s files', sh_page: 'Series page', sh_gone: 'This item is no longer here.', sh_err: 'Telegram did not answer: %s', sh_login: 'Telegram sign-in is needed.', sh_login_b: 'Sign in', sh_none: 'No videos here.', sh_loading: 'Loading…',
      sh_f_arc: 'Archive', sh_f_main: 'Main list', sh_f_none: 'This Telegram account has no folders. Make one in the Telegram app and it appears here.', sh_f_chats: 'Chats in this folder', sh_f_new: 'Newest videos', sh_t_none: 'No tied files yet. In a list of links or a channel\'s files: hold a file.',
      sh_tag_this: 'This is the right file', sh_untag_this: 'Untie this file', sh_tag_to: 'Tie to a film or an episode', sh_tag_tg: 'Write /tag in Telegram', sh_tagged: 'Tied to: %s. It will come first.', sh_untagged: 'The file was untied.', sh_tag_sent: 'The /tag reply was written in Telegram.', sh_tag_sent_no: 'Cannot write here: %s',
      sh_pick: 'Which film or series?', sh_pick_ph: 'Name of the film or series', sh_pick_go: 'Search', sh_pick_none: 'No titles found.', sh_pick_se: 'Which episode?', sh_pick_s: 'Season', sh_pick_e: 'Episode', sh_ok: 'OK', sh_need_key: 'Tying to a title needs a TMDb key (Settings, Services).', sh_hold: 'Hold a file (or press the Menu button of the remote): tie it to a film or an episode.'},
    ru: {sh_title: 'Полка Telegram', sh_intro: 'Канал как сериал, ваши папки Telegram и файлы, привязанные к фильму или серии.', sh_series: 'Сериалы из каналов', sh_folders: 'Мои папки Telegram', sh_tags: 'Привязанные файлы', sh_live: 'Прямые эфиры в Telegram',
      sh_series_none: 'Сериалов пока нет. Откройте канал в Telegram и нажмите «Показать как сериал».', sh_open_chats: 'Мои каналы', sh_as_series: 'Показать как сериал', sh_home_add: 'Добавить на главную', sh_home_del: 'Убрать с главной', sh_home_on: 'Ряд добавлен на главную.', sh_home_off: 'Ряд убран с главной.',
      sh_scan: 'Чтение списка видео: %s', sh_scan_stop: 'Стоп', sh_scan_more: 'Большой канал. Прочитаны последние %s видео.', sh_scan_flood: 'Telegram просит подождать %s с. Показано то, что уже прочитано.',
      sh_name: 'Название сериала', sh_kw: 'Слова, которые есть в видео этого сериала', sh_kw_hint: 'До 10, через запятую. Пусто = весь канал - один сериал.', sh_found: 'Повторяющиеся названия в канале', sh_link: 'Связать с сериалом из каталога', sh_link_on: 'Связано: %s', sh_link_off: 'Убрать связь',
      sh_link_hint: 'Со связью серии из канала будут первыми и на обычной странице сериала, с постером и описанием.', sh_preview: 'Предпросмотр', sh_pv_sum: 'Сезонов: %s, серий: %s', sh_pv_out: 'Видео без номера серии пропущено: %s.', sh_pv_dated: 'Номера серий не найдены, видео пронумерованы по дате.',
      sh_pv_none: 'Нет видео с такими словами.', sh_save: 'Сохранить', sh_save_more: 'Сохранить и добавить ещё сериал', sh_saved: 'Сериал сохранён.', sh_edit: 'Изменить', sh_del: 'Удалить', sh_del_q: 'Удалить сериал с полки?', sh_del_txt: 'В Telegram ничего не удаляется.', sh_refresh: 'Проверить новые серии',
      sh_season: 'Сезон %s', sh_specials: 'Спецвыпуски', sh_ep: 'Серия %s', sh_files: 'Файлов: %s', sh_page: 'Страница сериала', sh_gone: 'Этого пункта больше нет.', sh_err: 'Telegram не ответил: %s', sh_login: 'Нужен вход в Telegram.', sh_login_b: 'Войти', sh_none: 'Здесь нет видео.', sh_loading: 'Загрузка…',
      sh_f_arc: 'Архив', sh_f_main: 'Основной список', sh_f_none: 'В аккаунте Telegram нет папок. Создайте папку в приложении Telegram, и она появится здесь.', sh_f_chats: 'Чаты в папке', sh_f_new: 'Последние видео', sh_t_none: 'Привязанных файлов пока нет. В списке ссылок или файлов канала: удерживайте файл.',
      sh_tag_this: 'Это правильный файл', sh_untag_this: 'Отвязать файл', sh_tag_to: 'Привязать к фильму или серии', sh_tag_tg: 'Написать /tag в Telegram', sh_tagged: 'Привязано: %s. Файл будет первым.', sh_untagged: 'Файл отвязан.', sh_tag_sent: 'Ответ /tag написан в Telegram.', sh_tag_sent_no: 'Здесь нельзя написать: %s',
      sh_pick: 'Какой фильм или сериал?', sh_pick_ph: 'Название фильма или сериала', sh_pick_go: 'Найти', sh_pick_none: 'Ничего не найдено.', sh_pick_se: 'Какая серия?', sh_pick_s: 'Сезон', sh_pick_e: 'Серия', sh_ok: 'ОК', sh_need_key: 'Для привязки нужен ключ TMDb (Настройки, Сервисы).', sh_hold: 'Удерживайте файл (или кнопку меню на пульте): привязать к фильму или серии.'},
  });
  const t = TN.t, esc = TN.esc, STORE = 'tg_shelf';
  const L = (p) => TN.link('shelf', p);
  const el = (tag, cls, text) => { const x = document.createElement(tag); if (cls) x.className = cls; if (text !== undefined) x.textContent = text; return x; };
  const say = (x) => { try { if (TN.toast) TN.toast(x); } catch (e) { /* no page */ } };
  const errOf = (e) => str((e && (e.errorMessage || e.message)) || e);
  const load = () => clean(TN.get(STORE, null));
  const save = (st) => { TN.put(STORE, st); try { TN.emit('tgshelf', null); } catch (e) { /* nobody listens */ } };
  const put = (key, val) => save(withItem(load(), key, val, Date.now()));
  const drop = (key) => save(without(load(), key, Date.now()));
  const list = (p) => { const s = load().items; return Object.keys(s).filter((k) => k.slice(0, 2) === p + ':').sort((a, b) => atOf(s[b]) - atOf(s[a])).map((k) => Object.assign({key: k}, s[k])); };
  async function ready() {
    const TG = await TN.tg(), S = await TN.provider('tgsearch'), c = await TG.client();
    return {TG, S, c, Api: G.GramJS.Api};
  }
  function needLogin(e) {
    const box = el('div', 'panel');
    const no = /TG_NO_LOGIN/.test(errOf(e));
    box.append(el('p', 'msg', no ? t('sh_login') : t('sh_err', errOf(e))));
    if (no) box.append(TN.button('btn', t('sh_login_b'), () => TN.go('#/tglogin')));
    TN.view().append(box);
  }
  function note(cls, text) { const p = el('p', cls, text); TN.view().append(p); return p; }

  // ---- the names of a channel's videos (this browser only)
  let dbP = null;
  function idb() {
    if (!dbP) {
      dbP = new Promise((ok) => {
        try {
          const r = indexedDB.open('bn_tgshelf', 1);
          r.onupgradeneeded = () => r.result.createObjectStore('idx');
          r.onsuccess = () => ok(r.result); r.onerror = () => ok(null); r.onblocked = () => ok(null);
        } catch (e) { ok(null); }
      });
    }
    return dbP;
  }
  const mem = new Map();
  async function idxGet(chat) {
    if (mem.has(chat)) return mem.get(chat);
    const db = await idb();
    const v = db ? await new Promise((ok) => { try { const r = db.transaction('idx').objectStore('idx').get(chat); r.onsuccess = () => ok(r.result || null); r.onerror = () => ok(null); } catch (e) { dbP = null; ok(null); } }) : null;
    if (v) mem.set(chat, v);
    return v;
  }
  async function idxPut(chat, v) {
    mem.set(chat, v);
    const db = await idb();
    try { if (db) db.transaction('idx', 'readwrite').objectStore('idx').put(v, chat); } catch (e) { dbP = null; }
  }
  // signed out / another account: the names of the old account's channels go
  TN.on('clearcache', async () => { mem.clear(); const db = await idb(); try { if (db) db.transaction('idx', 'readwrite').objectStore('idx').clear(); } catch (e) { dbP = null; } });

  const SCAN_MAX = 3000, PAGE = 100;
  const rowOf = (cd) => ({m: cd.msg_id, f: str(cd.file).slice(0, 200), c: linesOf(cd.caption).join('\n').slice(0, 240), s: cd.size || 0, d: cd.duration || 0, w: cd.width || 0, h: cd.height || 0, t: cd.date || 0, x: cd.mime || ''});
  const running = new Map();
  // every video of a chat, newest first: the first time up to SCAN_MAX, later only what is new. o: {signal, on(n)}
  function scan(R, ent, o) {
    const id = R.S.entityId(ent);
    if (running.has(id)) return running.get(id);
    const p = scanNow(R, ent, id, o || {}).then((v) => { running.delete(id); return v; }, (e) => { running.delete(id); throw e; });
    running.set(id, p);
    return p;
  }
  async function scanNow(R, ent, id, o) {
    const was = await idxGet(id), have = new Map(((was && was.rows) || []).map((r) => [r.m, r]));
    const top = have.size ? Math.max.apply(null, [...have.keys()]) : 0;
    let flood = 0, more = false, cut = false;
    const stopped = () => !!(o.signal && o.signal.aborted);
    for (const filter of ['InputMessagesFilterVideo', 'InputMessagesFilterDocument']) {
      let offsetId = 0, n = 0;
      while (!stopped() && !flood && !cut) {
        let ms;
        try { ms = await R.S.floodRetry(() => R.c.getMessages(ent, Object.assign({limit: PAGE, offsetId, filter: new R.Api[filter]()}, was && was.done ? {minId: top} : {}))); }
        catch (e) { if (e && e.flood) { flood = e.flood; break; } if (!have.size) throw e; cut = true; break; }
        ms = [...(ms || [])];
        for (const m of ms) { const cd = R.S.toCand(m, ent, true); if (cd && R.S.isVideoCand(cd)) have.set(cd.msg_id, rowOf(cd)); }
        n += ms.length;
        if (o.on) o.on(have.size);
        if (ms.length < PAGE) break;
        offsetId = Math.min.apply(null, ms.map((m) => m.id));
        if (n >= SCAN_MAX) { more = true; break; }
      }
    }
    const rows = [...have.values()].sort((a, b) => b.m - a.m).slice(0, SCAN_MAX);
    const v = {at: Date.now(), done: !stopped() && !flood && !cut ? true : !!(was && was.done), more: more || !!(was && was.more), rows};
    // a stopped or broken-off read keeps no hole (11.17.0: a lost connection half way counted as a whole read): what is between the old top and the new pages is asked again next time
    if (was && was.done && (stopped() || flood || cut)) v.rows = was.rows;
    await idxPut(id, v);
    return Object.assign({flood}, v);
  }
  const candOf = (r, s) => ({backend: 'tg', chat_kind: '', chat_id: s.chat, msg_id: r.m, file: r.f, size: r.s, duration: r.d, width: r.w, height: r.h, mime: r.x || '', caption: r.c, chat_title: s.ct || '', chat_username: s.u || null, date: r.t, doc_id: '',
    quality: qualityOf(r), langs: []});

  // ---- the title's links: the files tied to it (kept here), the episodes of a linked channel, the '/tag' replies in Telegram
  async function tagged(q) {
    const out = tagsFor(load(), q);
    if (q && q.type === 'tv' && q.season != null && q.episode != null) {
      for (const s of list('s')) {
        if (!s.tm || str(s.tm) !== str(q.id)) continue;
        const ix = await idxGet(s.chat);
        if (!ix) continue;
        const b = buildSeries(ix.rows, {kw: s.kw, name: s.name, chat: s.ct}), ep = [].concat(...b.seasons.map((x) => x.eps)).find((x) => x.s === Number(q.season) && x.e === Number(q.episode));
        if (ep) ep.files.slice(0, 6).forEach((f) => out.push(Object.assign(candOf(f, s), {tagged: true})));
      }
    }
    return out;
  }
  const readOn = () => TN.settings.get('tg_tags_read', true) !== false;
  const asked = new Map();                       // target -> {at, rows}: asked once in 30 minutes
  async function readTags(q) {
    const key = targetOf(q);
    if (!readOn() || (!key && !tagIds(q).length)) return [];
    const kept = asked.get(key);
    if (kept && Date.now() - kept.at < 1800000) return kept.rows;
    const R = await ready(), hits = [], seen = new Set();
    const name = str(q.original && /[a-z]/i.test(q.original) ? q.original : q.title);
    const asks = tagIds(q).map((x) => '/tag ' + x).concat(name ? ['/tag ' + name] : []);
    let failed = false;
    for (const text of asks) {
      try {
        const r = await R.S.floodRetry(() => R.c.invoke(new R.Api.messages.SearchGlobal({q: text, filter: new R.Api.InputMessagesFilterEmpty(), minDate: 0, maxDate: 0, offsetRate: 0, offsetPeer: new R.Api.InputPeerEmpty(), offsetId: 0, limit: 30})), null, Date.now() + 4000);
        R.S.rememberEntities(r.chats); R.S.rememberEntities(r.users);
        for (const m of r.messages || []) {
          const to = m && m.replyTo && m.replyTo.replyToMsgId;
          if (!to || !tagFits(m.message, q)) continue;
          const chat = R.S.markedId(m.replyTo.replyToPeerId || m.peerId), k = chat + ':' + to;
          if (!chat || seen.has(k)) continue;
          seen.add(k); hits.push([chat, to]);
        }
      } catch (e) { failed = true; break; }
    }
    const rows = [];
    for (const [chat, id] of hits.slice(0, 12)) {
      try {
        const ent = await R.S.resolve(chat), m = [...(await R.c.getMessages(ent, {ids: [id]}) || [])][0], cd = m && R.S.toCand(m, ent);
        if (cd && R.S.isVideoCand(cd)) rows.push(Object.assign(cd, {tagged: true, langs: [], quality: qualityOf({f: cd.file, c: cd.caption, w: cd.width, h: cd.height})}));
      } catch (e) { /* the file is gone, or the chat was left */ }
    }
    if (!failed) { asked.set(key, {at: Date.now(), rows}); if (asked.size > 60) asked.delete(asked.keys().next().value); }
    return rows;
  }

  // ---- tying a file
  const tagKey = (r, target) => 't:' + r.chat_id + ':' + r.msg_id + '@' + target;
  const canTag = (r) => !!r && !r.drive && !r.link && /^-?\d+$/.test(str(r.chat_id)) && Number(r.msg_id) > 0;
  const isTagged = (r, target) => !!(target && load().items[tagKey(r, target)]);
  const nameOf = (q) => str(q.title) + (q.season != null ? ' S' + String(q.season).padStart(2, '0') + 'E' + String(q.episode).padStart(2, '0') : '');
  function tag(r, q) {
    const target = targetOf(q);
    if (!canTag(r) || !target) return false;
    put(tagKey(r, target), {u: r.chat_username || '', f: str(r.file).slice(0, 160), c: str(r.chat_title).slice(0, 80), s: r.size || 0, d: r.duration || 0, w: r.width || 0, h: r.height || 0, m: r.mime || '', n: nameOf(q).slice(0, 120)});
    say(t('sh_tagged', nameOf(q)));
    return true;
  }
  function untag(r, target) { drop(tagKey(r, target)); say(t('sh_untagged')); }
  // may the account write in this chat without bothering anyone: its own Saved Messages, a chat it made or runs
  async function ownChat(r) {
    const P = (await TN.provider('tgsearch').catch(() => null)), ent = P && P.peer(r.chat_id);
    return !!ent && !!(ent.self || ent.creator || (ent.adminRights && ent.adminRights.postMessages));
  }
  async function writeTag(r, q) {
    const id = tagIds(q)[0];
    if (!id) return false;
    try {
      const R = await ready(), ent = await R.S.resolve(r.chat_id, r.chat_username);
      if (!(await ownChat(r))) return false;
      await R.c.sendMessage(ent, {message: '/tag ' + id, replyTo: Number(r.msg_id), silent: true, linkPreview: false});
      say(t('sh_tag_sent'));
      return true;
    } catch (e) { say(t('sh_tag_sent_no', errOf(e))); return false; }
  }
  // the menu of a file (long press, right click, the Menu key). q = the title whose links are open, or null
  function menuFor(r, q) {
    if (!canTag(r)) return [];
    const target = targetOf(q), on = isTagged(r, target), out = [];
    if (target) out.push({label: t(on ? 'sh_untag_this' : 'sh_tag_this'), icon: on ? 'close' : 'check', onClick: () => (on ? untag(r, target) : tag(r, q))});
    out.push({label: t('sh_tag_to'), icon: 'film', onClick: () => tagTo(r)});
    if (target && own.has(str(r.chat_id))) out.push({label: t('sh_tag_tg'), icon: 'telegram', onClick: () => writeTag(r, q)});
    return out;
  }
  async function tagTo(r) {
    const d = numbersOf(linesOf(r.caption).concat(stem(r.file)), '') || {};
    const S = await TN.provider('tgsearch').catch(() => null);
    await (S && S.libs ? S.libs().catch(() => {}) : null);
    const guess = (S && S.describe ? S.describe(r).title : '') || '';
    const q = await pickTitle({q: guess, s: d.s, e: d.e});
    if (q) tag(r, q);
  }

  // ---- choosing a title of the catalogue. o: {q, s, e, tvOnly (the series itself, no episode)} -> request | null
  function pickTitle(o) {
    o = o || {};
    if (!TN.hasTmdbKey()) { say(t('sh_need_key')); return Promise.resolve(null); }
    return new Promise((done) => {
      const box = el('div', 'sh-pick'), f = document.createElement('form'), out = el('div', 'hlist'), st = el('p', 'hint');
      let ended = false, turn = 0;
      const end = (v) => { if (ended) return; ended = true; if (v) TN.closeModal(); done(v || null); };
      st.setAttribute('role', 'status');
      f.className = 'tgm-form';
      if (o.q) f.setAttribute('data-nofirst', '');      // a name is there already: no keyboard over the results
      f.innerHTML = `<input type="search" dir="auto"${o.q ? '' : ' data-autofocus'} placeholder="${esc(t('sh_pick_ph'))}" aria-label="${esc(t('sh_pick_ph'))}" value="${esc(o.q || '')}"><button class="btn" type="submit">${esc(t('sh_pick_go'))}</button>`;
      const episode = (x) => {
        const n = document.createElement('form');
        n.className = 'tgm-form';
        const num = (id, label, v) => `<label>${esc(label)} <input type="number" inputmode="numeric" min="0" max="9999" data-n="${id}" value="${v == null ? 1 : Number(v)}" style="width:6em"></label>`;
        n.innerHTML = num('s', t('sh_pick_s'), o.s) + num('e', t('sh_pick_e'), o.e) + `<button class="btn" type="submit">${esc(t('sh_ok'))}</button>`;
        n.onsubmit = (e) => { e.preventDefault(); const v = (k) => Math.max(0, parseInt(n.querySelector(`[data-n="${k}"]`).value, 10) || 0); end(Object.assign(x, {season: v('s'), episode: v('e')})); };
        box.replaceChildren(el('h3', '', x.title), el('p', 'hint', t('sh_pick_se')), n);
        TN.focus(n.querySelector('button'));
      };
      const find = async () => {
        const q = f.querySelector('input').value.trim(), my = ++turn;
        if (!q) return;
        st.textContent = t('sh_loading');
        let res = [];
        try { res = ((await TN.tmdb(o.tvOnly ? '/search/tv' : '/search/multi', {query: q, include_adult: 'false'})) || {}).results || []; } catch (e) { /* said below */ }
        if (my !== turn || ended) return;
        res = res.map((x) => Object.assign({media_type: o.tvOnly ? 'tv' : x.media_type}, x)).filter((x) => x.media_type === 'movie' || x.media_type === 'tv').slice(0, 20);
        st.textContent = res.length ? '' : t('sh_pick_none');
        out.replaceChildren();
        for (const x of res) {
          const b = el('button', 'hrow'), year = str(x.release_date || x.first_air_date).slice(0, 4), title = str(x.title || x.name);
          b.type = 'button';
          b.innerHTML = '<span class="himg"></span>' + `<span class="htxt"><b dir="auto">${esc(title)}</b><small>${esc([year, TN.t(x.media_type === 'tv' ? 'm_tv' : 'm_movies')].filter(Boolean).join(' · '))}</small></span>`;
          if (x.poster_path) TN.paint(b.querySelector('.himg'), TN.tmdbImg(x.poster_path, 'w185'));
          const v = {type: x.media_type, id: x.id, title, original: str(x.original_title || x.original_name), year, poster: str(x.poster_path)};
          b.onclick = () => (v.type === 'tv' && !o.tvOnly ? episode(v) : end(v));
          out.append(b);
        }
        if (out.firstChild && TN.remoteNav && TN.remoteNav()) TN.focus(out.firstChild);
      };
      f.onsubmit = (e) => { e.preventDefault(); find(); };
      box.append(el('h3', '', t('sh_pick')), f, st, out);
      TN.modal(box);
      const off = TN.on('sheet', (open) => { if (!open) { if (typeof off === 'function') off(); end(null); } });
      if (o.q) find();
    });
  }

  // ---- small pictures of the videos, only for what is on the screen
  const thumbs = new Map();
  let queue = Promise.resolve(), obs = null;
  function thumbOf(doc) {
    const l = ((doc && doc.thumbs) || []).filter((x) => /^PhotoSize(?:Progressive)?$/.test(x.className || '') && x.w > 0);
    return l.sort((a, b) => Math.abs(a.w - 320) - Math.abs(b.w - 320))[0] || null;
  }
  function thumb(box, r) {
    if (!box || !canTag(r) || document.documentElement.classList.contains('lite')) return;
    const k = r.chat_id + ':' + r.msg_id;
    const show = (u) => { if (u) { box.style.backgroundImage = `url("${u}")`; box.classList.add('sh-pic'); } };
    if (thumbs.has(k)) return void show(thumbs.get(k));
    const run = () => {
      queue = queue.then(async () => {
        if (!box.isConnected || thumbs.has(k)) return void show(thumbs.get(k));
        let u = '';
        try {
          const R = await ready(), msg = R.S.message(r.chat_id, r.msg_id), th = msg && msg.media && thumbOf(msg.media.document);
          if (msg && !th) { thumbs.set(k, ''); return; }
          if (!msg || !R.c.downloadMedia) return;
          const buf = await Promise.race([R.c.downloadMedia(msg, {thumb: th}), new Promise((ok) => setTimeout(() => ok(null), 8000))]);
          if (buf && buf.length && buf.length < 300000) { let b = ''; for (let i = 0; i < buf.length; i++) b += String.fromCharCode(buf[i]); u = 'data:image/jpeg;base64,' + btoa(b); }
        } catch (e) { return; }
        thumbs.set(k, u);
        if (thumbs.size > 300) thumbs.delete(thumbs.keys().next().value);
        show(u);
      }).catch(() => {});
    };
    if (typeof IntersectionObserver !== 'function') return void run();
    if (!obs) obs = new IntersectionObserver((es) => es.forEach((x) => { if (x.isIntersecting) { obs.unobserve(x.target); if (x.target._shRun) x.target._shRun(); } }), {rootMargin: '150px'});
    box._shRun = run;
    obs.observe(box);
  }

  // ---- Home rows
  function homeButton(key, val) {
    const on = () => !!load().items[key];
    const b = TN.button('btn ghost', t(on() ? 'sh_home_del' : 'sh_home_add'), () => {
      if (on()) { drop(key); say(t('sh_home_off')); } else { put(key, typeof val === 'function' ? val() : val); say(t('sh_home_on')); }
      b.textContent = t(on() ? 'sh_home_del' : 'sh_home_add');
      b.setAttribute('aria-pressed', String(on()));
    });
    b.setAttribute('aria-pressed', String(on()));
    return b;
  }
  function fileCard(r, S, rows, back) {
    const c = TN.card('', r.file || t('sh_none'), S.rowSub(r), () => S.play(r, '', {rows, back}), 'wide', '', {key: S.histKey(r), menu: () => menuFor(r, null)});
    thumb(c.querySelector('.img'), r);
    return c;
  }
  const seriesCard = (s) => TN.card(s.po ? TN.tmdbImg(s.po, 'w342') : '', s.name, s.ct || '', null, '', '', {href: L({v: 'series', id: s.key.slice(2)}), key: s.key, mono: true});
  function homeRows(root) {
    if (load().items['l:0']) { const slot = el('div'); root.append(slot); TN.load('tglive').then(() => { if (slot.isConnected) G.TNTgLive.homeRow(slot); }).catch(() => {}); }
    const own = list('s');
    if (own.length) { const sc = TN.row(t('sh_series'), {into: root, more: L()}); own.slice(0, 20).forEach((s) => sc.append(seriesCard(s))); }
    list('c').slice(0, 8).forEach((x) => {
      const chat = x.key.slice(2);
      TN.row(x.name || chat, {into: root, shape: 'wide', more: TN.link('telegram', {v: 'chat', c: chat}), load: async (sc) => {
        const R = await ready();
        await R.S.resolve(chat, x.u);
        const v = await R.S.chatVideos(chat, {limit: 24});
        v.items.forEach((r) => sc.append(fileCard(r, R.S, v.items)));
      }});
    });
    list('f').slice(0, 6).forEach((x) => {
      const id = x.key.slice(2);
      TN.row(x.name || t('sh_folders'), {into: root, shape: 'wide', more: L({v: 'folder', f: id}), load: async (sc) => {
        const R = await ready(), f = await findFolder(R, id);
        if (!f) return;
        const rows = await folderVideos(R, await folderChats(R, f), 24);
        rows.forEach((r) => sc.append(fileCard(r, R.S, rows)));
      }});
    });
  }
  const hasHome = () => Object.keys(load().items).some((k) => /^[scfl]:/.test(k));

  // ---- folders
  let foldP = null, foldAt = 0;
  function folders(R) {
    if (!foldP || Date.now() - foldAt > 300000) {
      foldAt = Date.now();
      const p = foldP = R.c.invoke(new R.Api.messages.GetDialogFilters()).then((r) => (Array.isArray(r) ? r : (r && r.filters) || []).map((f) => folderOf(f, R.S.markedId)).filter(Boolean));
      p.catch(() => { if (foldP === p) foldP = null; });
    }
    return foldP;
  }
  // two folders of our own, always there: everything archived, everything outside the archive
  const ARC = '900001', OWN = [ARC, '900002'];      // (numbers far above Telegram's own folder ids: a Home row 'f:<number>' syncs as it is)
  const ownFolder = (id) => ({id, own: true, title: t(id === ARC ? 'sh_f_arc' : 'sh_f_main'), emoji: id === ARC ? '📥' : '💬', includeIds: []});
  const findFolder = async (R, id) => (OWN.indexOf(String(id)) >= 0 ? ownFolder(String(id)) : (await folders(R)).find((x) => String(x.id) === String(id)));
  const archived = (d) => !!d.archived || d.folderId === 1;
  // a folder that Telegram shows without its archived chats: here they come too, after the others
  const isMedia = (e) => !!(e.bot || e.title !== undefined) && !e.deleted && !e.left;
  async function folderChats(R, f) {
    const ds = await R.S.allDialogs(R.c);
    if (f.own) return (ds || []).filter((d) => d.entity && isMedia(d.entity) && archived(d) === (f.id === ARC)).map((d) => d.entity);
    const all = Object.assign({}, f, {excludeArchived: false});
    const got = (ds || []).filter((d) => d.entity && inFolder(all, R.S.entityId(d.entity), d.entity, {archived: archived(d)}));
    const pos = (e) => { const i = f.includeIds.indexOf(R.S.entityId(e)); return i < 0 ? 1e6 : i; };
    const late = (d) => (f.excludeArchived && archived(d) ? 1 : 0);
    return got.map((d, i) => [d.entity, i, late(d)]).sort((a, b) => pos(a[0]) - pos(b[0]) || a[2] - b[2] || a[1] - b[1]).map((x) => x[0]);
  }
  // the newest videos of up to 15 chats, together by date
  async function folderVideos(R, chats, n) {
    const out = [];
    for (let i = 0; i < Math.min(15, chats.length); i += 3) {
      const part = await Promise.all(chats.slice(i, Math.min(15, i + 3)).map((e) => R.S.floodRetry(() => R.c.getMessages(e, {limit: 12, filter: new R.Api.InputMessagesFilterVideo()})).then((ms) => [...(ms || [])].map((m) => R.S.toCand(m, e)).filter((cd) => cd && R.S.isVideoCand(cd)), () => [])));
      part.forEach((l) => l.forEach((cd) => out.push(cd)));
    }
    return out.sort((a, b) => b.date - a.date).slice(0, n || 60).map((cd) => Object.assign(cd, {quality: qualityOf({f: cd.file, c: cd.caption, w: cd.width, h: cd.height})}));
  }

  // ================================================================== pages
  function style() {
    if (document.getElementById('sh-style')) return;
    const s = document.createElement('style');
    s.id = 'sh-style';
    s.textContent = '.tgm-form{display:flex;flex-wrap:wrap;gap:8px;margin:8px 0 16px;align-items:center}.tgm-form input[type=search],.tgm-form input[type=text]{flex:1 1 180px;min-width:0}.tgm-acts{display:flex;flex-wrap:wrap;gap:8px;margin:8px 0}' +
      '.sh-pic{background-size:cover!important;background-position:center!important}.sh-ep{display:flex;gap:12px;align-items:center;text-align:start;width:100%}.sh-ep .sh-n{min-width:2.2em;font-weight:700;text-align:center}.sh-ep .sh-t{flex:1 1 auto;min-width:0}.sh-ep small{display:block;opacity:.75}' +
      '.sh-ep.seen .sh-t b{opacity:.7}.sh-f label{display:block;margin:14px 0 4px;font-weight:600}.sh-f small.hint{display:block}.sh-f input{display:block;width:100%;max-width:560px;min-height:44px;padding:8px 12px;border:1px solid var(--line);border-radius:10px;background:var(--bg,transparent);color:inherit;font:inherit}.sh-pick{padding:4px 16px 20px;box-sizing:border-box}.sh-pick h3{margin-inline-end:52px}.sh-pick .hlist{min-height:38vh}.sh-pick .himg{flex:none}.sh-f h3{margin-top:22px}.sh-lnk{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-top:10px}';
    document.head.append(s);
  }
  async function rootPage() {
    TN.page('shelf', t('sh_title'));
    note('hint', t('sh_intro'));
    const acts = el('div', 'tgm-acts');
    acts.append(TN.button('btn ghost', t('sh_folders'), () => TN.go(L({v: 'folders'}))), TN.button('btn ghost', t('sh_tags'), () => TN.go(L({v: 'tags'}))),
      TN.button('btn ghost', t('sh_live'), () => TN.go(L({v: 'live'}))), TN.button('btn ghost', t('sh_open_chats'), () => TN.go(TN.link('telegram', {v: 'chats', k: 'channel'}))));
    TN.view().append(acts);
    const s = list('s'), g = TN.section(t('sh_series'), s.length);
    s.forEach((x) => g.append(seriesCard(x)));
    if (!s.length) TN.empty(g, t('sh_series_none'));
  }
  async function foldersPage(p, ctx) {
    TN.page('shelf', t('sh_folders'), {back: L()});
    let R, f;
    const sk = TN.skeleton(6, 'wide');
    try { R = await ready(); f = OWN.map(ownFolder).concat(await folders(R)); } catch (e) { sk.remove(); if (ctx.current()) needLogin(e); return; }
    if (!ctx.current()) return;
    sk.remove();
    const g = TN.section(t('sh_folders'), f.length);
    f.forEach((x) => g.append(TN.card('', (x.emoji ? x.emoji + ' ' : '') + x.title, '', null, 'wide', '', {href: L({v: 'folder', f: x.id}), key: 'f:' + x.id, mono: true})));
    if (f.length === OWN.length) note('hint', t('sh_f_none'));
  }
  async function folderPage(p, ctx) {
    TN.page('shelf', t('sh_folders'), {back: L({v: 'folders'})});
    const sk = TN.skeleton(8, 'wide');
    let R, f, chats;
    try { R = await ready(); f = await findFolder(R, p.f); chats = f ? await folderChats(R, f) : []; } catch (e) { sk.remove(); if (ctx.current()) needLogin(e); return; }
    if (!ctx.current()) return;
    sk.remove();
    if (!f) return void note('msg', t('sh_gone'));
    TN.setTitle(f.title);
    const h1 = TN.view().querySelector('h1');
    if (h1) h1.textContent = f.title;
    const acts = el('div', 'tgm-acts');
    acts.append(homeButton('f:' + f.id, {name: f.title}));
    TN.view().append(acts);
    const g = TN.section(t('sh_f_chats'), chats.length);
    chats.slice(0, 200).forEach((e) => {
      const id = R.S.entityId(e), title = e.title || [e.firstName, e.lastName].filter(Boolean).join(' ') || e.username || id;
      g.append(TN.card('', title, e.username ? '@' + e.username : '', null, 'wide', '', {href: TN.link('telegram', e.bot ? {v: 'bot', b: e.username ? '@' + e.username : id} : {v: 'chat', c: id}), key: 'tg:' + id, mono: true}));
    });
    const st = note('hint', t('sh_loading'));
    const rows = await folderVideos(R, chats, 60).catch(() => []);
    if (!ctx.current()) return;
    st.remove();
    const v = TN.section(t('sh_f_new'), rows.length);
    rows.forEach((r) => v.append(fileCard(r, R.S, rows)));
    if (!rows.length) TN.empty(v, t('sh_none'));
  }
  async function tagsPage() {
    TN.page('shelf', t('sh_tags'), {back: L()});
    note('hint', t('sh_hold'));
    const box = el('div', 'hlist');
    TN.view().append(box);
    const all = list('t');
    all.forEach((x) => {
      const r = tagRowOf(x.key, x), line = el('div', 'shrow'), b = el('button', 'hrow sh-ep');
      b.type = 'button';
      b.innerHTML = `<span class="sh-t"><b dir="auto">${esc(x.n || '')}</b><small dir="auto">${esc([r.file, r.chat_title].filter(Boolean).join(' · '))}</small></span>`;
      b.onclick = async () => { const S = await TN.provider('tgsearch').catch(() => null); if (S) S.play(r, x.n || '', {rows: [r]}); };
      const d = TN.button('btn ghost', t('sh_untag_this'), () => { drop(x.key); line.remove(); say(t('sh_untagged')); });
      line.append(b, d);
      box.append(line);
    });
    if (!all.length) box.append(el('p', 'hint', t('sh_t_none')));
  }

  // seasons as chips, episodes as rows. onPlay(ep) null = a preview
  function drawSeasons(into, b, o) {
    o = o || {};
    const step = o.play ? 60 : 12, chips = el('div', 'chips'), box = el('div', 'hlist'), hist = new Set((TN.store && TN.store.history ? TN.store.history() : []).map((h) => h && h.key));
    const draw = (s) => {
      Array.from(chips.children).forEach((c) => { c.classList.toggle('on', c._s === s); c.setAttribute('aria-pressed', String(c._s === s)); });
      box.replaceChildren();
      const eps = (b.seasons.find((x) => x.s === s) || {eps: []}).eps;
      const more = (from) => {
        eps.slice(from, from + step).forEach((ep) => {
          const f = ep.files[0], r = el(o.play ? 'button' : 'div', 'hrow sh-ep');
          const st = o.play && o.S && o.S.stateOf ? o.S.stateOf(candOf(f, o.s), hist) : {};
          if (st.seen) r.classList.add('seen');
          r.innerHTML = `<span class="sh-n" dir="ltr">${esc(ep.e)}</span><span class="sh-t"><b dir="auto">${st.seen ? '● ' : ''}${esc(ep.title || t('sh_ep', ep.e))}</b><small><bdi dir="ltr">${esc([qualityOf(f) ? qualityOf(f) + 'p' : '', f.d ? Math.round(f.d / 60) + '′' : '', ep.files.length > 1 ? t('sh_files', ep.files.length) : ''].filter(Boolean).join(' · '))}</bdi></small></span>`;
          if (o.play) { r.type = 'button'; r.setAttribute('data-key', 'sh:' + ep.s + ':' + ep.e); r.onclick = () => o.play(ep); if (TN.attachMenu) TN.attachMenu(r, () => menuFor(candOf(f, o.s), null)); }
          box.append(r);
        });
        if (eps.length > from + step) { const m = TN.button('btn ghost', '+ ' + (eps.length - from - step), () => { m.remove(); more(from + step); }); m.type = 'button'; box.append(m); }
      };
      more(0);
    };
    b.seasons.forEach((x) => { const c = el('button', 'chip', x.s ? t('sh_season', x.s) : t('sh_specials')); c.type = 'button'; c._s = x.s; c.onclick = () => draw(x.s); chips.append(c); });
    into.append(...(b.seasons.length > 1 ? [chips] : []), box);
    if (b.seasons.length) draw(o.first != null && b.seasons.some((x) => x.s === o.first) ? o.first : b.seasons[0].s);
  }
  async function playEp(S, s, b, ep) {
    const rows = ep.files.map((f) => candOf(f, s));
    const next = epAfter(b, ep.s, ep.e);
    const nx = next ? () => ({title: s.name, season: next.s, episode: next.e, row: candOf(next.files[0], s), play: () => playEp(S, s, b, next)}) : null;
    // a series linked to the catalogue: booked under its own title (history, "continue", subtitles, next episode)
    const req = s.tm ? {type: 'tv', id: Number(s.tm), title: s.name, season: ep.s, episode: ep.e} : null;
    return S.play(rows[0], s.name + ' · ' + t('sh_season', ep.s) + ' · ' + t('sh_ep', ep.e), {rows, req, ep: {title: s.name, season: ep.s, episode: ep.e}, nextOf: nx || (() => null)});
  }
  async function seriesPage(p, ctx) {
    const key = 's:' + str(p.id), it = load().items[key];
    TN.page('shelf', it ? it.name : t('sh_series'), {back: L()});
    if (!it) return void note('msg', t('sh_gone'));
    const s = Object.assign({key}, it), acts = el('div', 'tgm-acts'), st = el('p', 'hint'), body = el('div');
    st.setAttribute('role', 'status');
    if (s.tm) acts.append(TN.button('btn ghost', t('sh_page'), () => TN.go('#/title/tv/' + s.tm)));
    const rb = TN.button('btn ghost', t('sh_refresh'), () => refresh(true));
    acts.append(rb, TN.button('btn ghost', t('sh_edit'), () => TN.go(L({v: 'edit', c: s.chat, id: p.id}))), TN.button('btn ghost', t('sh_del'), async () => {
      if (await TN.confirm({title: t('sh_del_q'), text: t('sh_del_txt'), ok: t('sh_del'), danger: true})) { drop(key); TN.go(L()); }
    }));
    TN.view().append(acts, st, body);
    const S = await TN.provider('tgsearch').catch(() => null);
    let shown = 0;
    const show = (ix) => {
      if (!ctx.current() || !ix || ix.rows.length === shown) return;
      shown = ix.rows.length;
      const b = buildSeries(ix.rows, {kw: s.kw, name: s.name, chat: s.ct});
      body.replaceChildren();
      drawSeasons(body, b, {S, s, play: (ep) => playEp(S, s, b, ep)});
      if (!b.seasons.length) body.append(el('p', 'hint', t('sh_pv_none')));
    };
    const old = await idxGet(s.chat);
    show(old);
    async function refresh() {
      if (rb.disabled) return;
      rb.disabled = true;
      const ac = new AbortController();
      try {
        const R = await ready(), ent = await R.S.resolve(s.chat, s.u);
        const v = await scan(R, ent, {signal: {get aborted() { return ac.signal.aborted || !ctx.current(); }}, on: (n) => { if (ctx.current()) st.textContent = t('sh_scan', n); }});
        st.textContent = v.flood ? t('sh_scan_flood', v.flood) : v.more ? t('sh_scan_more', v.rows.length) : '';
        show(v);
      } catch (e) { if (ctx.current()) { st.textContent = ''; if (!old) needLogin(e); else st.textContent = t('sh_err', errOf(e)); } }
      rb.disabled = false;
    }
    if (!old || Date.now() - old.at > 1800000) refresh();
  }
  const newId = () => { const a = new Uint8Array(6); (G.crypto || {getRandomValues: (x) => x.forEach((v, i) => { x[i] = Math.random() * 256; })}).getRandomValues(a); return Array.from(a).map((v) => ('0' + v.toString(36)).slice(-2)).join(''); };
  async function editPage(p, ctx) {
    const was = p.id ? load().items['s:' + p.id] : null;
    TN.page('shelf', t('sh_as_series'), {back: p.id ? L({v: 'series', id: p.id}) : TN.link('telegram', {v: 'chat', c: p.c})});
    const st = note('hint', t('sh_loading')), stop = {aborted: false};
    st.setAttribute('role', 'status');
    let R, ent, ix;
    const sb = TN.button('btn ghost', t('sh_scan_stop'), () => { stop.aborted = true; });
    TN.view().append(sb);
    try {
      R = await ready(); ent = await R.S.resolve(p.c, was && was.u);
      ix = await scan(R, ent, {signal: {get aborted() { return stop.aborted || !ctx.current(); }}, on: (n) => { if (ctx.current()) st.textContent = t('sh_scan', n); }});
    } catch (e) { sb.remove(); if (ctx.current()) { st.remove(); needLogin(e); } return; }
    if (!ctx.current()) return;
    sb.remove();
    st.textContent = ix.flood ? t('sh_scan_flood', ix.flood) : ix.more ? t('sh_scan_more', ix.rows.length) : '';
    const title = ent.title || [ent.firstName, ent.lastName].filter(Boolean).join(' ') || '';
    const cur = {tm: was && was.tm, po: (was && was.po) || '', tn: (was && was.tn) || ''};
    const f = document.createElement('form');
    f.className = 'panel sh-f';
    const field = (id, label, v, hint) => `<label for="sh_${id}">${esc(label)}</label><input type="text" dir="auto" id="sh_${id}" maxlength="200" value="${esc(v)}">` + (hint ? `<small class="hint">${esc(hint)}</small>` : '');
    f.innerHTML = field('kw', t('sh_kw'), was ? (was.kw || []).join(', ') : '', t('sh_kw_hint')) + '<div class="chips" data-b="names"></div>' + field('name', t('sh_name'), was ? was.name : title) + '<div class="sh-lnk" data-b="link"></div>' + `<small class="hint">${esc(t('sh_link_hint'))}</small><h3>${esc(t('sh_preview'))}</h3><p class="hint" role="status" data-b="sum"></p><div class="tgm-acts" data-b="acts"></div><div data-b="pv"></div>`;
    const at = (b) => f.querySelector(`[data-b="${b}"]`), kwI = f.querySelector('#sh_kw'), nmI = f.querySelector('#sh_name');
    TN.view().append(f);
    let b = null, timer = null;
    const preview = () => {
      b = buildSeries(ix.rows, {kw: words(kwI.value), name: nmI.value, chat: title});
      const eps = b.seasons.reduce((n, x) => n + x.eps.length, 0);
      at('sum').textContent = eps ? [t('sh_pv_sum', b.seasons.length, eps), b.dated ? t('sh_pv_dated') : '', b.out ? t('sh_pv_out', b.out) : ''].filter(Boolean).join(' ') : t('sh_pv_none');
      at('pv').replaceChildren();
      if (eps) drawSeasons(at('pv'), b, {});
      Array.from(at('acts').children).forEach((x) => { x.disabled = !eps; });
    };
    const soon = () => { clearTimeout(timer); timer = setTimeout(preview, 350); };
    kwI.oninput = nmI.oninput = soon;
    const names = namesIn(ix.rows);
    if (names.length > 1) {
      f.insertBefore(el('p', 'hint', t('sh_found')), at('names'));
      names.forEach((n) => { const c = el('button', 'chip', n.name + ' · ' + n.count); c.type = 'button'; c.dir = 'auto'; c.onclick = () => { kwI.value = n.name; nmI.value = n.name; preview(); }; at('names').append(c); });
    }
    const link = () => {
      at('link').replaceChildren();
      if (cur.tm) at('link').append(el('span', '', t('sh_link_on', cur.tn)), TN.button('btn ghost', t('sh_link_off'), () => { cur.tm = null; cur.po = ''; link(); }));
      else at('link').append(TN.button('btn ghost', t('sh_link'), async () => { const v = await pickTitle({q: nmI.value, tvOnly: true}); if (!v || !f.isConnected) return; cur.tm = String(v.id); cur.po = v.poster; cur.tn = v.title; nmI.value = v.title; link(); preview(); }));
      at('link').querySelectorAll('button').forEach((x) => { x.type = 'button'; });
    };
    link();
    const store = (again) => {
      const id = !again && p.id ? p.id : p.id || newId();
      const val = {chat: R.S.entityId(ent), u: ent.username || '', ct: title.slice(0, 80), name: (nmI.value.trim() || title).slice(0, 120), kw: words(kwI.value)};
      if (cur.tm) Object.assign(val, {tm: cur.tm, po: cur.po, tn: cur.tn.slice(0, 120)});
      put('s:' + id, val);
      say(t('sh_saved'));
      if (!again) return TN.go(L({v: 'series', id}));
      if (p.id) return TN.go(L({v: 'edit', c: p.c}));
      kwI.value = ''; nmI.value = ''; cur.tm = null; cur.po = ''; link(); preview(); TN.focus(kwI);
      return undefined;
    };
    const s1 = TN.button('btn', t('sh_save'), null), s2 = TN.button('btn ghost', t('sh_save_more'), () => store(true));
    s1.type = 'submit'; s2.type = 'button';
    at('acts').append(s1, s2);
    f.onsubmit = (e) => { e.preventDefault(); clearTimeout(timer); preview(); if (b && b.seasons.length) store(false); };
    preview();
  }
  async function livePage(p, ctx) {
    await TN.load('tglive');
    if (G.TNTgLive) await G.TNTgLive.page(p, ctx, {ready, needLogin, note, homeButton, L, link: L});
  }
  const VIEWS = {folders: foldersPage, folder: folderPage, tags: tagsPage, series: seriesPage, edit: editPage, live: livePage};
  TN.registerPage('shelf', async (arg, ctx) => { style(); const p = TN.params(arg), fn = VIEWS[p.v]; return fn ? fn(p, ctx) : rootPage(p, ctx); });

  // the buttons of a chat's page (telegram.js chatActions)
  function chatButtons(acts, ent, id, title) {
    const b = el('a', 'btn ghost', t('sh_as_series'));
    b.href = L({v: 'edit', c: id});
    acts.append(b, homeButton('c:' + id, {name: str(title).slice(0, 120), u: ent.username || ''}));
  }
  const own = new Set();                         // chats known to be the account's own (menuFor is synchronous)
  const noteOwn = (id, ent) => { if (ent && (ent.self || ent.creator || (ent.adminRights && ent.adminRights.postMessages))) own.add(String(id)); };
  const api = Object.assign({hint: () => t('sh_hold'), tagged, readTags, menuFor, tag, untag, tagTo, isTagged, canTag, writeTag, pickTitle, homeRows, hasHome, chatButtons, noteOwn, thumb, scan, idxGet, folders, folderChats, folderVideos, list, tagRowOf, style, VIEWS: Object.keys(VIEWS)}, pure);
  G.TNShelf = api;
  TN.registerProvider('tgshelf', Object.assign({kinds: ['service'], label: t('sh_title')}, api));
})(typeof self !== 'undefined' ? self : globalThis);
