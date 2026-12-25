'use strict';
// Help (WP-9, rebuilt for V8.0 - owner request 4טו).
//  * window.TNHelp - the "?" button next to the title of every tool / screen / window / settings group, and the help
//    viewer it opens: a sheet on a phone, a side panel on a tablet / computer, a full-screen focusable panel on TV.
//    The viewer has a topic tree, search inside help, back / forward, breadcrumbs, related topics and a link to the
//    full guide (guide.html#t-<topic>). Texts: data/help/he.json, en.json, ru.json (one topic per tool and screen).
//      TNHelp.button(topicId, {label}) -> <button>   a compact themed "?" (3D icon #i3d-help when the sprite has it)
//      TNHelp.open(topicId, {from})                   opens the viewer at that topic (focus returns to `from`)
//      TNHelp.close()
//      TNHelp.topics() -> ['home', ...]               every topic id, in the order of the tree (sync)
//      TNHelp.has(topicId) -> bool
//  * deep links:  #/help/<topic>   the viewer as a page (other pages link here)
//                 #/help           the viewer at the 'help' topic
//                 #/help/q=<text>, #/help/s=<id>   the 6.x guide + troubleshooting table (data/help/guide.json,
//                                  trouble.json), kept for old links
//  * colours, depth and motion come ONLY from the theme tokens (TNTheme / style.css: --s1..--s4, --text*, --accent,
//    --focus, --e3/--e4, --glass, --t, --ease...), so every theme pack styles the viewer.
// Pure parts run under node (src/qa/web/t_help.js, t_content.js).
(function (root) {
  // ------------------------------------------------------------ pure: the 6.x guide (kept)
  const LANGS = ['he', 'en', 'ru'];
  const text = (s) => String(s || '').replace(/\[CR\]/g, '\n').replace(/\[\/?[BI]\]|\[COLOR [^\]]*\]|\[\/COLOR\]/g, '');
  const fold = (s) => String(s || '').toLowerCase().replace(/[֑-ׇ]/g, '');      // (Hebrew points do not count)
  const pick = (o, lang) => (o && (o[lang] || o.en || o.he)) || null;
  // -> {sections: [{id, title, body}], rows: [[problem, causes, fix]]} that hold every word of q (all of them when q is empty)
  function search(guide, trouble, lang, q) {
    const words = fold(q).split(/\s+/).filter(Boolean);
    const hit = (parts) => { const s = fold(parts.join(' ')); return words.every((w) => s.includes(w)); };
    const sections = ((guide && guide.sections) || []).map((s) => { const x = pick(s, lang); return x ? {id: s.id || '', title: text(x.title), body: text(x.body)} : null; })
      .filter((s) => s && hit([s.title, s.body]));
    const rows = ((trouble && trouble.rows) || []).map((r) => pick(r, lang)).filter((r) => Array.isArray(r) && r.length >= 3).map((r) => r.map(text)).filter(hit);
    return {sections, rows, words};
  }

  // ------------------------------------------------------------ pure: V8 topics
  // every topic, in tree order; data/help/<lang>.json must hold exactly these (t_help.js checks it)
  const TOPIC_IDS = ['home', 'setup', 'install', 'devices', 'themes', 'help',
    'search', 'aisearch', 'aisearch.image', 'aisearch.actor', 'aisearch.describe', 'aisearch.social', 'catalog',
    'title', 'links', 'links.status', 'realdebrid', 'torrents', 'player', 'player.toolbar', 'player.keys', 'player.skipintro',
    'subs', 'subs.ai', 'subs.language', 'subs.sync', 'continue', 'sleep',
    'livetv', 'radio', 'telegram', 'youtube', 'mysources', 'mysources.score',
    'accounts', 'transfer', 'sync', 'users', 'backup', 'settings', 'status', 'lists', 'stats', 'credits',
    'kodi', 'troubleshooting', 'privacy'];
  const ID_RE = /^[a-z][a-z0-9]*(\.[a-z0-9]+)*$/;
  const PARTS = ['summary', 'steps', 'options', 'tips', 'limits', 'trouble', 'kodi'];
  const arr = (x) => (Array.isArray(x) ? x : []);

  // the id a caller asked for -> a topic that exists: itself, else its parent ('subs.ai.panel' -> 'subs.ai'), else null
  // the ids the app's "?" buttons pass (page_<route>, settings tabs) -> the topic that explains them
  const ALIAS = {theme: 'themes', settings_general: 'settings', episodes: 'title', bn: 'home', menu: 'home', '': 'home',
    mine: 'continue', favs: 'lists', history: 'continue', searchhist: 'search', about: 'help', hub: 'search'};
  function resolve(doc, id) {
    const T = (doc && doc.topics) || {};
    let k = String(id || '').trim().toLowerCase();
    if (k.indexOf('page_') === 0) k = k.slice(5);
    if (!Object.prototype.hasOwnProperty.call(T, k) && Object.prototype.hasOwnProperty.call(ALIAS, k)) k = ALIAS[k];
    while (k) {
      if (Object.prototype.hasOwnProperty.call(T, k)) return k;
      const i = k.lastIndexOf('.');
      k = i > 0 ? k.slice(0, i) : '';
    }
    return null;
  }
  // [{id, title, topics: [{id, title}]}] - the groups as the file lists them, unknown ids left out
  function tree(doc) {
    const T = (doc && doc.topics) || {};
    return arr(doc && doc.groups).map((g) => ({id: g.id, title: String(g.title || g.id),
      topics: arr(g.topics).filter((id) => T[id]).map((id) => ({id, title: String(T[id].title || id)}))}));
  }
  function groupOf(doc, id) {
    for (const g of arr(doc && doc.groups)) if (arr(g.topics).indexOf(id) >= 0) return g;
    return null;
  }
  // every word of a topic, for search
  function topicText(t) {
    if (!t) return '';
    const out = [t.title, t.summary, t.kodi];
    for (const k of ['steps', 'tips', 'limits']) out.push.apply(out, arr(t[k]));
    for (const k of ['options', 'trouble']) for (const r of arr(t[k])) out.push.apply(out, arr(r));
    return out.filter(Boolean).join(' \n ');
  }
  // topics that hold every word of q, best first: [{id, title, group, score, snip}]
  function find(doc, q) {
    const words = fold(q).split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    const T = (doc && doc.topics) || {};
    const res = [];
    const order = Object.keys(T);
    for (const id of order) {
      const t = T[id];
      const all = fold(topicText(t) + ' ' + id);
      if (!words.every((w) => all.indexOf(w) >= 0)) continue;
      const ti = fold(t.title), su = fold(t.summary);
      let score = 0;
      for (const w of words) score += (ti.indexOf(w) >= 0 ? 6 : 0) + (su.indexOf(w) >= 0 ? 2 : 0) + 1;
      if (ti === fold(q).trim()) score += 10;
      // a short piece of text around the first word that is not in the title
      const plain = topicText(t).replace(/\s+/g, ' ');
      const at = fold(plain).indexOf(words[0]);
      const snip = at < 0 ? String(t.summary || '') : (at > 40 ? '…' : '') + plain.slice(Math.max(0, at - 40), at + 100) + (at + 100 < plain.length ? '…' : '');
      const g = groupOf(doc, id);
      res.push({id, title: String(t.title || id), group: g ? String(g.title) : '', score, snip});
    }
    res.sort((a, b) => b.score - a.score || order.indexOf(a.id) - order.indexOf(b.id));
    return res;
  }
  // breadcrumbs: [{label, id}] - help root (id ''), the group (id null: not a topic), the topic
  function crumbs(doc, id, rootLabel) {
    const T = (doc && doc.topics) || {};
    const out = [{label: rootLabel || 'Help', id: ''}];
    const g = groupOf(doc, id);
    if (g) out.push({label: String(g.title), id: null});
    if (T[id]) out.push({label: String(T[id].title), id});
    return out;
  }
  function related(doc, id) {
    const T = (doc && doc.topics) || {};
    const t = T[id];
    return arr(t && t.related).filter((r) => r !== id && T[r]).map((r) => ({id: r, title: String(T[r].title)}));
  }
  // previous / next topic in tree order (for "next topic" at the end of an article)
  function neighbours(doc, id) {
    const ids = [];
    for (const g of tree(doc)) for (const t of g.topics) ids.push(t.id);
    const i = ids.indexOf(id);
    return {prev: i > 0 ? ids[i - 1] : null, next: i >= 0 && i < ids.length - 1 ? ids[i + 1] : null};
  }
  // back / forward over the topics read in one viewer
  function history() {
    const list = [];
    let at = -1;
    return {
      go(id) { if (list[at] === id) return id; list.splice(at + 1); list.push(id); at = list.length - 1; return id; },
      back() { if (at > 0) at--; return list[at] || null; },
      fwd() { if (at < list.length - 1) at++; return list[at] || null; },
      canBack: () => at > 0,
      canFwd: () => at < list.length - 1,
      cur: () => list[at] || null,
    };
  }
  // the argument of #/help/<arg>: {topic} | {legacy: true} (q= / s= of the 6.x guide) | {} (the help root)
  function parseArg(arg) {
    const a = String(arg || '').replace(/^\/+/, '');
    if (!a) return {};
    if (/(^|&)(q|s)=/.test(a)) return {legacy: true};
    let id = a;
    try { id = decodeURIComponent(a); } catch (e) { /* keep it as it is */ }
    id = id.trim().toLowerCase();
    return ID_RE.test(id) ? {topic: id} : {};
  }
  // how the viewer is laid out on each shell
  function layoutFor(shell, width) {
    if (shell === 'tv') return 'full';
    if (shell === 'phone' || (width > 0 && width < 600)) return 'sheet';
    return 'side';
  }
  const anchor = (id) => 't-' + String(id).replace(/\./g, '-');
  // the text of one topic for Kodi's xbmcgui.Dialog().textviewer ([B]..[/B] headings, [CR] not needed there)
  function kodiText(doc, id, L) {
    const T = (doc && doc.topics) || {};
    const t = T[id];
    if (!t) return '';
    L = L || {};
    const out = [];
    if (t.summary) out.push(t.summary, '');
    const list = (head, items, numbered) => {
      if (!items.length) return;
      out.push('[B]' + head + '[/B]');
      items.forEach((s, i) => out.push((numbered ? (i + 1) + '. ' : '- ') + s));
      out.push('');
    };
    const pairs = (head, rows) => {
      if (!rows.length) return;
      out.push('[B]' + head + '[/B]');
      for (const r of rows) out.push('- ' + r[0] + ': ' + r[1]);
      out.push('');
    };
    list(L.how || 'How to use', arr(t.steps), true);
    pairs(L.opts || 'Options', arr(t.options));
    list(L.tips || 'Tips', arr(t.tips));
    list(L.limits || 'Limits', arr(t.limits));
    pairs(L.trouble || 'Troubleshooting', arr(t.trouble));
    if (t.kodi) out.push('[B]Kodi[/B]', t.kodi, '');
    const rel = related(doc, id).map((r) => r.title);
    if (rel.length) out.push('[B]' + (L.related || 'Related') + '[/B]', rel.join(' · '));
    return out.join('\n').trim();
  }
  // a document is complete: every TOPIC_ID, every part, every related id exists -> [problems]
  function check(doc) {
    const bad = [];
    const T = (doc && doc.topics) || {};
    const listed = [];
    for (const g of arr(doc && doc.groups)) for (const id of arr(g.topics)) listed.push(id);
    if (listed.join() !== TOPIC_IDS.join()) bad.push('groups do not list TOPIC_IDS in order');
    for (const id of TOPIC_IDS) {
      const t = T[id];
      if (!t) { bad.push('missing topic ' + id); continue; }
      if (!t.title || !t.summary) bad.push(id + ': title / summary');
      if (arr(t.steps).length < 1) bad.push(id + ': steps');
      for (const k of PARTS) if (!(k in t)) bad.push(id + ': no ' + k);
      for (const k of ['options', 'trouble']) for (const r of arr(t[k])) if (!Array.isArray(r) || r.length !== 2 || !r[0] || !r[1]) bad.push(id + ': ' + k + ' row');
      for (const r of arr(t.related)) if (!T[r]) bad.push(id + ': related ' + r);
      if (arr(t.related).length < 1) bad.push(id + ': no related topics');
    }
    for (const id of Object.keys(T)) if (TOPIC_IDS.indexOf(id) < 0) bad.push('extra topic ' + id);
    return bad;
  }

  const core = {search, text, fold, pick, LANGS, TOPIC_IDS, ID_RE, resolve, tree, find, crumbs, related, neighbours, history,
    parseArg, layoutFor, anchor, kodiText, check, topicText,
    topics: () => TOPIC_IDS.slice(), has: (id) => TOPIC_IDS.indexOf(String(id)) >= 0};
  if (typeof module === 'object' && module.exports) { module.exports = core; return; }

  const TN = root.TN;
  const TNHelp = Object.assign({}, core);
  root.TNHelp = TNHelp;
  // without the app (a test page): the button and the viewer still work, in Hebrew, without the router
  // 11.10.0: hp_found / tnh_found as 'label: n' in he / en too (like ru): '1 נושאים' / '1 topics' was wrong for one hit
  const I = {
    he: {hp_search: 'חיפוש במדריך...', hp_guide: 'מדריך למשתמש', hp_trouble: 'פתרון בעיות', hp_cause: 'סיבות', hp_fix: 'פתרון',
         hp_none: 'לא נמצא דבר', hp_clear: 'ניקוי החיפוש', hp_fail: 'המדריך לא נטען. בדקו את החיבור ונסו שוב.', hp_retry: 'נסו שוב',
         hp_tools: 'כלים', hp_status: 'מצב המערכת ובדיקת מהירות', hp_devcheck: 'בדיקת מכשיר', hp_faults: 'יומן תקלות', hp_services: 'שירותים וחיבורים', hp_about: 'אודות', hp_kodi: 'האפליקציה ב-Kodi',
         hp_lang: 'שפת המדריך', hp_ver: 'גרסת האתר: %s', hp_found: 'תוצאות: %s',
         tnh_title: 'עזרה', tnh_btn: 'עזרה: %s', tnh_back: 'הנושא הקודם', tnh_fwd: 'הנושא הבא', tnh_close: 'סגירת העזרה',
         tnh_search: 'חיפוש בעזרה', tnh_topics: 'נושאים', tnh_how: 'איך משתמשים', tnh_opts: 'אפשרויות', tnh_tips: 'טיפים',
         tnh_limits: 'מגבלות', tnh_trouble: 'פתרון תקלות', tnh_related: 'נושאים קשורים', tnh_kodi: 'ב-Kodi',
         tnh_guide: 'פתיחת המדריך המלא', tnh_none: 'לא נמצא נושא. נסו מילה אחרת.', tnh_found: 'נושאים שנמצאו: %s',
         tnh_where: 'מיקום', tnh_next: 'הבא: %s', tnh_prev: 'הקודם: %s', tnh_problem: 'בעיה', tnh_solution: 'מה עושים'},
    en: {hp_search: 'Search the guide...', hp_guide: 'User guide', hp_trouble: 'Troubleshooting', hp_cause: 'Causes', hp_fix: 'Fix',
         hp_none: 'Nothing found', hp_clear: 'Clear the search', hp_fail: 'The guide did not load. Check the connection and try again.', hp_retry: 'Try again',
         hp_tools: 'Tools', hp_status: 'System status and speed test', hp_devcheck: 'Device check', hp_faults: 'Fault log', hp_services: 'Services and connections', hp_about: 'About', hp_kodi: 'The Kodi app',
         hp_lang: 'Guide language', hp_ver: 'Site version: %s', hp_found: 'Results: %s',
         tnh_title: 'Help', tnh_btn: 'Help: %s', tnh_back: 'Previous topic', tnh_fwd: 'Next topic', tnh_close: 'Close help',
         tnh_search: 'Search help', tnh_topics: 'Topics', tnh_how: 'How to use', tnh_opts: 'Options', tnh_tips: 'Tips',
         tnh_limits: 'Limits', tnh_trouble: 'Troubleshooting', tnh_related: 'Related topics', tnh_kodi: 'In Kodi',
         tnh_guide: 'Open the full guide', tnh_none: 'No topic found. Try another word.', tnh_found: 'Topics found: %s',
         tnh_where: 'You are here', tnh_next: 'Next: %s', tnh_prev: 'Previous: %s', tnh_problem: 'Problem', tnh_solution: 'What to do'},
    ru: {hp_search: 'Поиск в руководстве...', hp_guide: 'Руководство', hp_trouble: 'Решение проблем', hp_cause: 'Причины', hp_fix: 'Решение',
         hp_none: 'Ничего не найдено', hp_clear: 'Очистить поиск', hp_fail: 'Руководство не загрузилось. Проверьте соединение и попробуйте снова.', hp_retry: 'Повторить',
         hp_tools: 'Инструменты', hp_status: 'Состояние системы и тест скорости', hp_devcheck: 'Проверка устройства', hp_faults: 'Журнал сбоев', hp_services: 'Сервисы и подключения', hp_about: 'О приложении', hp_kodi: 'Приложение Kodi',
         hp_lang: 'Язык руководства', hp_ver: 'Версия сайта: %s', hp_found: 'Результатов: %s',
         tnh_title: 'Справка', tnh_btn: 'Справка: %s', tnh_back: 'Предыдущая тема', tnh_fwd: 'Следующая тема', tnh_close: 'Закрыть справку',
         tnh_search: 'Поиск в справке', tnh_topics: 'Темы', tnh_how: 'Как пользоваться', tnh_opts: 'Параметры', tnh_tips: 'Советы',
         tnh_limits: 'Ограничения', tnh_trouble: 'Решение проблем', tnh_related: 'Связанные темы', tnh_kodi: 'В Kodi',
         tnh_guide: 'Открыть полное руководство', tnh_none: 'Тема не найдена. Попробуйте другое слово.', tnh_found: 'Тем: %s',
         tnh_where: 'Вы здесь', tnh_next: 'Далее: %s', tnh_prev: 'Назад: %s', tnh_problem: 'Проблема', tnh_solution: 'Что делать'},
  };
  if (TN && TN.i18n && TN.i18n.add) TN.i18n.add(I);
  const lang = () => { const l = TN && TN.lang ? TN.lang() : (document.documentElement.lang || 'he'); return LANGS.indexOf(l) >= 0 ? l : 'en'; };
  const t = (k, a) => {
    if (TN && TN.t) { const v = TN.t(k, a); if (v && v !== k) return v; }
    const s = (I[lang()] && I[lang()][k]) || I.en[k] || k;
    return a == null ? s : s.replace('%s', a);
  };
  const shell = () => (TN && TN.shell ? TN.shell() : (document.documentElement.getAttribute('data-shell') || 'desktop'));
  function el(tag, cls, txt) { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; }

  // ------------------------------------------------------------ the texts (one fetch per language, kept)
  const docs = {};
  function loadDoc(l) {
    if (!docs[l]) {
      docs[l] = fetch('data/help/' + l + '.json').then((r) => { if (!r.ok) throw new Error('http ' + r.status); return r.json(); });
      docs[l].catch(() => { delete docs[l]; });
    }
    return docs[l];
  }
  function doc() { const l = lang(); return loadDoc(l).catch(() => (l === 'he' ? Promise.reject(new Error('help')) : loadDoc('he'))); }

  // ------------------------------------------------------------ styles: theme tokens only
  function css() {
    if (document.getElementById('tnh_css')) return;
    const s = el('style'); s.id = 'tnh_css';
    s.textContent = [
      // the "?" button: a small raised disc next to a title
      '.tnh-q{display:inline-grid;place-items:center;flex:none;inline-size:calc(var(--ctl-s,32px) * .8);block-size:calc(var(--ctl-s,32px) * .8);min-inline-size:28px;min-block-size:28px;',
      'margin-inline-start:var(--sp-2,8px);padding:0;border:1px solid var(--line);border-radius:var(--r-pill,999px);background:var(--s3);color:var(--text2);',
      'box-shadow:var(--rim,none),var(--e1,none);font:inherit;font-weight:var(--fw-b,700);font-size:var(--fs-2,14px);line-height:1;cursor:pointer;vertical-align:middle;',
      'transition:transform var(--t-fast,120ms) var(--ease),background var(--t-fast,120ms) var(--ease),color var(--t-fast,120ms) var(--ease)}',
      '.tnh-q:hover{background:var(--s4,var(--s3));color:var(--text)}.tnh-q:active{transform:scale(.94)}',
      '.tnh-q:focus-visible{outline:var(--focus-w,3px) solid var(--focus);outline-offset:var(--focus-off,2px)}',
      '.tnh-q svg{inline-size:70%;block-size:70%}',
      // the viewer
      '.tnh{position:fixed;top:0;right:0;bottom:0;left:0;z-index:2147483000;display:flex}',
      '.tnh-scrim{position:absolute;top:0;right:0;bottom:0;left:0;background:var(--scrim);opacity:0;transition:opacity var(--t,200ms) var(--ease)}',
      '.tnh.on .tnh-scrim{opacity:1}',
      '.tnh-panel{position:relative;display:flex;flex-direction:column;min-block-size:0;background:var(--s2);color:var(--text);',
      'box-shadow:var(--rim,none),var(--e4,var(--e3,none));border:1px solid var(--line);font-size:var(--fs-3,16px);line-height:1.6;',
      'transition:transform var(--t-slow,320ms) var(--ease-enter,var(--ease)),opacity var(--t-slow,320ms) var(--ease-enter,var(--ease));opacity:0}',
      '.tnh.on .tnh-panel{opacity:1;transform:none}',
      '.tnh[data-layout=sheet]{align-items:flex-end}',
      '.tnh[data-layout=sheet] .tnh-panel{inline-size:100%;max-block-size:92vh;block-size:92vh;border-radius:var(--r-l,18px) var(--r-l,18px) 0 0;transform:translateY(100%);',
      'padding-bottom:env(safe-area-inset-bottom,0)}',
      '.tnh[data-layout=side]{justify-content:flex-end}',
      '.tnh[data-layout=side] .tnh-panel{inline-size:min(620px,94vw);block-size:100%;border-radius:0;border-block:0;transform:translateX(100%)}',
      '[dir=rtl] .tnh[data-layout=side] .tnh-panel,.tnh[dir=rtl][data-layout=side] .tnh-panel{transform:translateX(-100%)}',
      '.tnh[data-layout=full] .tnh-panel{inline-size:100%;block-size:100%;border:0;transform:scale(.97);font-size:var(--fs-4,28px);',
      'padding:calc(var(--sp-6,32px)) calc(var(--sp-7,48px) * 2)}',
      '.tnh.on[data-layout] .tnh-panel{opacity:1;transform:none}',
      '.tnh-page{position:relative;display:flex;flex-direction:column}',
      '.tnh-page .tnh-panel{opacity:1;transform:none;border-radius:var(--r-l,18px);min-block-size:70vh}',
      '.tnh-head{display:flex;align-items:center;gap:var(--sp-2,8px);padding:var(--sp-3,12px) var(--sp-4,16px);border-bottom:1px solid var(--line);flex:none}',
      // 11.10.0: physical top / left (Chromium < 87 - Android 7-9 WebView, older TVs - has no inset-*: the handle sat in a corner)
      '.tnh-grab{position:absolute;top:6px;left:50%;inline-size:40px;block-size:4px;margin-left:-20px;border-radius:4px;background:var(--line-strong,var(--line))}',
      '.tnh-ib{display:inline-grid;place-items:center;flex:none;min-inline-size:var(--ctl,44px);min-block-size:var(--ctl,44px);padding:0 var(--sp-2,8px);border:1px solid transparent;',
      'border-radius:var(--r,14px);background:transparent;color:var(--text);font:inherit;font-size:1.15em;cursor:pointer}',
      '.tnh-ib:hover{background:var(--s3)}.tnh-ib[disabled]{opacity:.35;cursor:default}',
      '.tnh-crumbs{flex:1;min-inline-size:0;display:flex;flex-wrap:wrap;align-items:center;gap:2px var(--sp-1,4px);font-size:var(--fs-2,14px);color:var(--text2);overflow:hidden}',
      '.tnh-crumbs button{border:0;background:none;color:var(--text2);font:inherit;padding:2px 4px;border-radius:var(--r-xs,6px);cursor:pointer;text-decoration:underline}',
      '.tnh-crumbs span[aria-current]{color:var(--text);font-weight:var(--fw-m,600)}.tnh-crumbs .sep{opacity:.5}',
      '.tnh-tools{display:flex;gap:var(--sp-2,8px);padding:var(--sp-3,12px) var(--sp-4,16px);flex:none}',
      '.tnh-tools input{flex:1;min-inline-size:0;min-block-size:var(--ctl,44px);padding:0 var(--sp-3,12px);border:1px solid var(--line);border-radius:var(--r,14px);',
      'background:var(--s3);color:var(--text);font:inherit}',
      '.tnh-body{flex:1;min-block-size:0;display:grid;grid-template-columns:minmax(200px,30%) 1fr;overflow:hidden}',
      '.tnh[data-layout=sheet] .tnh-body,.tnh[data-layout=side] .tnh-body{grid-template-columns:1fr}',
      '.tnh[data-layout=sheet] .tnh-tree,.tnh[data-layout=side] .tnh-tree{display:none}',
      '.tnh.tree .tnh-tree{display:block}.tnh.tree .tnh-art{display:none}',
      '.tnh-tree{overflow:auto;padding:var(--sp-2,8px) var(--sp-3,12px) var(--sp-6,32px);border-inline-end:1px solid var(--line);background:var(--s1)}',
      '.tnh-tree h3{margin:var(--sp-4,16px) var(--sp-2,8px) var(--sp-1,4px);font-size:var(--fs-1,12px);text-transform:uppercase;letter-spacing:.04em;color:var(--text3)}',
      '.tnh-tree button{display:block;inline-size:100%;text-align:start;min-block-size:var(--ctl,44px);padding:var(--sp-1,4px) var(--sp-3,12px);border:0;',
      'border-radius:var(--r-s,10px);background:transparent;color:var(--text2);font:inherit;cursor:pointer}',
      '.tnh-tree button:hover{background:var(--s3);color:var(--text)}',
      '.tnh-tree button[aria-current=page]{background:var(--s3);color:var(--text);box-shadow:inset 3px 0 0 var(--accent)}',
      '[dir=rtl] .tnh-tree button[aria-current=page]{box-shadow:inset -3px 0 0 var(--accent)}',
      '.tnh-art{overflow:auto;padding:var(--sp-4,16px) var(--sp-5,24px) var(--sp-7,48px);outline:0}',
      '.tnh-art>*{max-inline-size:68ch}',
      '.tnh-art.swap{animation:tnh-in var(--t-slow,320ms) var(--ease-enter,var(--ease))}',
      '@keyframes tnh-in{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}',
      '.tnh-art h2{margin:0 0 var(--sp-2,8px);font-size:var(--fs-5,26px);line-height:var(--lh-t,1.25);color:var(--text)}',
      '.tnh-art h3{margin:var(--sp-5,24px) 0 var(--sp-2,8px);font-size:var(--fs-4,20px);color:var(--accent-text,var(--accent))}',
      '.tnh-art p,.tnh-art li,.tnh-art dd{color:var(--text)}.tnh-lead{font-size:1.08em;color:var(--text2)}',
      '.tnh-art ol{padding-inline-start:0;list-style:none;counter-reset:s}',
      '.tnh-art ol li{counter-increment:s;position:relative;padding-inline-start:2.4em;margin:var(--sp-2,8px) 0}',
      // 11.10.0: left / right, not inset-inline-start (Chromium < 87 ignored it: the step number covered the first words)
      '.tnh-art ol li::before{content:counter(s);position:absolute;left:0;top:.1em;inline-size:1.7em;block-size:1.7em;border-radius:50%;',
      'display:grid;place-items:center;font-size:.85em;font-weight:var(--fw-b,700);background:var(--accent);color:var(--on-accent);box-shadow:var(--e1,none)}',
      '[dir=rtl] .tnh-art ol li::before,.tnh[dir=rtl] .tnh-art ol li::before,.tnh-page[dir=rtl] .tnh-art ol li::before{left:auto;right:0}',
      '.tnh-art ul{padding-inline-start:1.2em}',
      '.tnh-art dl{display:grid;gap:var(--sp-2,8px);margin:0}',
      '.tnh-art dl>div{padding:var(--sp-2,8px) var(--sp-3,12px);border:1px solid var(--line);border-radius:var(--r-s,10px);background:var(--s1)}',
      '.tnh-art dt{font-weight:var(--fw-m,600)}.tnh-art dd{margin:2px 0 0;color:var(--text2)}',
      '.tnh-rel{display:flex;flex-wrap:wrap;gap:var(--sp-2,8px)}',
      '.tnh-rel button,.tnh-pn button,.tnh-hit{min-block-size:var(--ctl,44px);padding:var(--sp-1,4px) var(--sp-3,12px);border:1px solid var(--line);border-radius:var(--r-pill,999px);',
      'background:var(--s3);color:var(--text);font:inherit;cursor:pointer;box-shadow:var(--rim,none)}',
      '.tnh-rel button:hover,.tnh-pn button:hover,.tnh-hit:hover{background:var(--s4,var(--s3))}',
      '.tnh-pn{display:flex;justify-content:space-between;gap:var(--sp-2,8px);margin-top:var(--sp-5,24px);flex-wrap:wrap}',
      '.tnh-guide{display:inline-block;margin-top:var(--sp-5,24px);color:var(--accent-text,var(--accent));min-block-size:var(--ctl,44px);line-height:var(--ctl,44px)}',
      '.tnh-hit{display:block;inline-size:100%;text-align:start;border-radius:var(--r,14px);margin:var(--sp-2,8px) 0;padding:var(--sp-2,8px) var(--sp-3,12px)}',
      '.tnh-hit b{display:block}.tnh-hit small{display:block;color:var(--text2);font-size:var(--fs-2,14px)}.tnh-hit i{font-style:normal;color:var(--text2);font-size:var(--fs-1,12px)}',
      // 11.10.0: the group name of a search hit uses --text2: --text3 on the hit's --s3 face was under 4.5:1 (classic light 4.4, nova 4.1)
      '.tnh-msg{color:var(--text2)}',
      '.tnh [tabindex]:focus-visible,.tnh button:focus-visible,.tnh input:focus-visible,.tnh a:focus-visible,.tnh-page button:focus-visible,.tnh-page a:focus-visible',
      '{outline:var(--focus-w,3px) solid var(--focus);outline-offset:var(--focus-off,2px)}',
      '.tnh[data-layout=full] .tnh-tree button:focus,.tnh[data-layout=full] .tnh-rel button:focus,.tnh[data-layout=full] .tnh-ib:focus',
      '{outline:var(--focus-w,3px) solid var(--focus);box-shadow:var(--glow,none)}',
      '.tnh[data-layout=full] .tnh-art>*{max-inline-size:60ch}',
      '.tnh-page .tnh-ib[aria-expanded]{display:none}',
      '@media (max-width:760px){.tnh-page .tnh-ib[aria-expanded]{display:inline-grid}.tnh-page .tnh-body{grid-template-columns:1fr}.tnh-page .tnh-tree{display:none}.tnh-page.tree .tnh-tree{display:block}.tnh-page.tree .tnh-art{display:none}}',
      '@media (prefers-reduced-motion:reduce){.tnh-panel,.tnh-scrim,.tnh-q{transition:none!important}.tnh-art.swap{animation:none}}',
      '@media (prefers-contrast:more){.tnh-panel{border-color:var(--text2)}.tnh-art dd,.tnh-crumbs{color:var(--text)}}',
      // 23/12: printed, the hidden tree left its 30 % column first in the grid and the topic went into it: a third of the
      // paper wide (desktop Chrome / Edge / Firefox, "Print" on #/help). Now one column, the whole width, no 68ch cap
      '@media print{.tnh-scrim,.tnh-head,.tnh-tools,.tnh-tree{display:none}.tnh-body{display:block;overflow:visible}',
      '.tnh-art{overflow:visible;animation:none}.tnh-art>*,.tnh[data-layout=full] .tnh-art>*{max-inline-size:none}.tnh-page .tnh-panel{min-block-size:0}}',
    ].join('');
    document.head.appendChild(s);
  }

  // ------------------------------------------------------------ the "?" button
  let lastTitles = {};
  function button(topicId, opts) {
    opts = opts || {};
    css();
    const id = String(topicId || 'help');
    const b = el('button', 'tnh-q' + (opts.className ? ' ' + opts.className : ''));
    b.type = 'button';
    b.setAttribute('data-help-topic', id);
    const label = opts.label || lastTitles[id] || '';
    b.setAttribute('aria-label', label ? t('tnh_btn', label) : t('tnh_title'));
    b.title = b.getAttribute('aria-label');
    // the V10 interface has one icon set (Kav line icons): its own 'help' symbol, not the glossy 3D sprite of the older looks
    const kav = document.documentElement.getAttribute('data-ui') === 'v10' && document.getElementById('i-help');
    if (kav || document.getElementById('i3d-help')) {
      const NS = 'http://www.w3.org/2000/svg';
      const svg = document.createElementNS(NS, 'svg'); svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('class', 'ico');
      const use = document.createElementNS(NS, 'use'); use.setAttribute('href', kav ? '#i-help' : '#i3d-help'); svg.appendChild(use); b.appendChild(svg);
    } else {
      b.appendChild(el('span', '', '?')).setAttribute('aria-hidden', 'true');
    }
    b.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); open(id, {from: b}); });
    return b;
  }

  // ------------------------------------------------------------ the viewer
  let V = null;                                      // the open overlay viewer (one at a time)
  function focusables(box) {
    return Array.prototype.filter.call(box.querySelectorAll('button,a[href],input,[tabindex]:not([tabindex="-1"])'),
      (x) => !x.disabled && x.offsetParent !== null);
  }
  // TV: arrows move the focus to the nearest control in that direction (inside the viewer only)
  function spatial(box, dir) {
    const a = document.activeElement;
    const list = focusables(box).filter((x) => x !== a);
    if (!a || !box.contains(a)) { if (list[0]) list[0].focus(); return true; }
    const r = a.getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    let best = null, bestD = Infinity;
    for (const x of list) {
      const q = x.getBoundingClientRect();
      const qx = q.left + q.width / 2, qy = q.top + q.height / 2;
      const dx = qx - cx, dy = qy - cy;
      const ok = dir === 'Up' ? dy < -4 : dir === 'Down' ? dy > 4 : dir === 'Left' ? dx < -4 : dx > 4;
      if (!ok) continue;
      const d = dir === 'Up' || dir === 'Down' ? Math.abs(dy) + 2 * Math.abs(dx) : Math.abs(dx) + 2 * Math.abs(dy);
      if (d < bestD) { bestD = d; best = x; }
    }
    if (best) { best.focus(); if (best.scrollIntoView) best.scrollIntoView({block: 'nearest'}); return true; }
    return false;
  }

  // build a viewer into `host`; mode 'overlay' | 'page'. Returns {root, show(id), destroy()}
  function build(host, mode, first, onClose) {
    css();
    const layout = mode === 'page' ? 'page' : layoutFor(shell(), root.innerWidth || 0);
    const wrap = el('div', mode === 'page' ? 'tnh-page' : 'tnh');
    wrap.setAttribute('data-layout', layout);
    const l = lang();
    wrap.lang = l; wrap.dir = l === 'he' ? 'rtl' : 'ltr';
    let scrim = null;
    if (mode !== 'page') { scrim = el('div', 'tnh-scrim'); scrim.addEventListener('click', () => onClose()); wrap.appendChild(scrim); }
    const panel = el('section', 'tnh-panel');
    if (mode !== 'page') { panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-modal', 'true'); }
    const titleId = 'tnh_t' + Math.random().toString(36).slice(2, 8);
    panel.setAttribute('aria-labelledby', titleId);
    if (layout === 'sheet') panel.appendChild(el('div', 'tnh-grab'));
    const head = el('div', 'tnh-head');
    const ib = (label, glyph, fn) => { const b = el('button', 'tnh-ib', glyph); b.type = 'button'; b.setAttribute('aria-label', label); b.title = label; b.addEventListener('click', fn); return b; };
    const rtl = wrap.dir === 'rtl';
    // 11.12.0: a press that reaches the first / last topic disables the pressed button, and a disabled button drops the
    // focus to <body> (a TV remote lost its place): the focus moves to the other arrow, else the article
    const navStep = (back) => {
      const id = back ? H.back() : H.fwd();
      if (!id) return;
      show(id, true);
      const me = back ? bBack : bFwd, other = back ? bFwd : bBack;
      if (me.disabled) (other.disabled ? art : other).focus();
    };
    const bBack = ib(t('tnh_back'), rtl ? '→' : '←', () => navStep(true));
    const bFwd = ib(t('tnh_fwd'), rtl ? '←' : '→', () => navStep(false));
    // 11.12.0: nothing to go back / forward to until a topic is shown: open() puts the first focus on the first enabled
    // head button 30 ms after the start, before the help file has loaded - it landed on Back, which setNav() disabled
    bBack.disabled = true; bFwd.disabled = true;
    const bTree = ib(t('tnh_topics'), '☰', () => { wrap.classList.toggle('tree'); bTree.setAttribute('aria-expanded', String(wrap.classList.contains('tree'))); });
    bTree.setAttribute('aria-expanded', 'false');
    const nav = el('nav', 'tnh-crumbs'); nav.setAttribute('aria-label', t('tnh_where'));
    head.appendChild(bBack); head.appendChild(bFwd); head.appendChild(nav);
    if (layout !== 'full') head.appendChild(bTree);
    if (mode !== 'page') head.appendChild(ib(t('tnh_close'), '✕', () => onClose()));
    const tools = el('form', 'tnh-tools'); tools.setAttribute('role', 'search');
    const inp = el('input'); inp.type = 'search'; inp.setAttribute('data-sug', 'off'); inp.placeholder = t('tnh_search'); inp.setAttribute('aria-label', t('tnh_search'));
    inp.dir = 'auto'; inp.autocomplete = 'off'; inp.setAttribute('enterkeyhint', 'search');
    tools.appendChild(inp);
    const status = el('p', 'tnh-msg'); status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
    status.style.cssText = 'position:absolute;inline-size:1px;block-size:1px;overflow:hidden;clip:rect(0 0 0 0)';
    const body = el('div', 'tnh-body');
    const treeBox = el('nav', 'tnh-tree'); treeBox.setAttribute('aria-label', t('tnh_topics'));
    const art = el('article', 'tnh-art'); art.tabIndex = 0; art.setAttribute('aria-labelledby', titleId);
    body.appendChild(treeBox); body.appendChild(art);
    panel.appendChild(head); panel.appendChild(tools); panel.appendChild(status); panel.appendChild(body);
    wrap.appendChild(panel);
    host.appendChild(wrap);

    const H = history();
    let D = null, cur = null, timer = 0;
    function setNav() { bBack.disabled = !H.canBack(); bFwd.disabled = !H.canFwd(); }
    function drawTree() {
      treeBox.textContent = '';
      for (const g of tree(D)) {
        treeBox.appendChild(el('h3', '', g.title));
        for (const x of g.topics) {
          const b = el('button', '', x.title); b.type = 'button'; b.setAttribute('data-topic', x.id);
          b.addEventListener('click', () => { inp.value = ''; wrap.classList.remove('tree'); go(x.id); });
          treeBox.appendChild(b);
        }
      }
    }
    function markTree() {
      for (const b of treeBox.querySelectorAll('button')) {
        if (b.getAttribute('data-topic') === cur) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
      }
    }
    function drawCrumbs() {
      nav.textContent = '';
      const c = crumbs(D, cur, t('tnh_title'));
      c.forEach((x, i) => {
        // 11.10.0: '›' in both directions - it is a mirrored character, so an RTL line draws it as '‹' by itself (the old
        // rtl ? '‹' : '›' was mirrored back and pointed the wrong way in Hebrew)
        if (i) nav.appendChild(el('span', 'sep', '›')).setAttribute('aria-hidden', 'true');
        if (i === c.length - 1) { const s = el('span', '', x.label); s.setAttribute('aria-current', 'location'); nav.appendChild(s); }
        else if (x.id === '') { const b = el('button', '', x.label); b.type = 'button'; b.addEventListener('click', () => { wrap.classList.add('tree'); const f = treeBox.querySelector('button'); if (f) f.focus(); }); nav.appendChild(b); }
        else nav.appendChild(el('span', '', x.label));
      });
    }
    function swap() { art.classList.remove('swap'); void art.offsetWidth; art.classList.add('swap'); art.scrollTop = 0; }
    function drawTopic() {
      const T = D.topics[cur];
      art.textContent = '';
      const h = el('h2', '', T.title); h.id = titleId; art.appendChild(h);
      lastTitles[cur] = T.title;
      if (T.summary) art.appendChild(el('p', 'tnh-lead', T.summary));
      const sec = (k) => { art.appendChild(el('h3', '', t(k))); };
      if (arr(T.steps).length) { sec('tnh_how'); const o = el('ol'); for (const s of T.steps) o.appendChild(el('li', '', s)); art.appendChild(o); }
      const dl = (rows, k) => {
        if (!arr(rows).length) return;
        sec(k);
        const d = el('dl');
        for (const r of rows) { const div = el('div'); div.appendChild(el('dt', '', r[0])); div.appendChild(el('dd', '', r[1])); d.appendChild(div); }
        art.appendChild(d);
      };
      dl(T.options, 'tnh_opts');
      const ul = (rows, k) => { if (!arr(rows).length) return; sec(k); const u = el('ul'); for (const s of rows) u.appendChild(el('li', '', s)); art.appendChild(u); };
      ul(T.tips, 'tnh_tips');
      ul(T.limits, 'tnh_limits');
      dl(T.trouble, 'tnh_trouble');
      if (T.kodi) { sec('tnh_kodi'); art.appendChild(el('p', '', T.kodi)); }
      const rel = related(D, cur);
      if (rel.length) {
        sec('tnh_related');
        const box = el('div', 'tnh-rel');
        for (const r of rel) { const b = el('button', '', r.title); b.type = 'button'; b.addEventListener('click', () => go(r.id)); box.appendChild(b); }
        art.appendChild(box);
      }
      const n = neighbours(D, cur);
      const pn = el('div', 'tnh-pn');
      if (n.prev) { const b = el('button', '', t('tnh_prev', D.topics[n.prev].title)); b.type = 'button'; b.addEventListener('click', () => go(n.prev)); pn.appendChild(b); }
      if (n.next) { const b = el('button', '', t('tnh_next', D.topics[n.next].title)); b.type = 'button'; b.addEventListener('click', () => go(n.next)); pn.appendChild(b); }
      art.appendChild(pn);
      const a = el('a', 'tnh-guide', t('tnh_guide'));
      a.href = '../' + (D.guide || 'guide.html') + '#' + anchor(cur);
      art.appendChild(a);
      swap();
    }
    function drawFind(q) {
      const hits = find(D, q);
      art.textContent = '';
      const h = el('h2', '', t('tnh_search')); h.id = titleId; art.appendChild(h);
      status.textContent = t('tnh_found', hits.length);
      if (!hits.length) { art.appendChild(el('p', 'tnh-msg', t('tnh_none'))); return; }
      for (const x of hits) {
        const b = el('button', 'tnh-hit'); b.type = 'button';
        b.appendChild(el('i', '', x.group)); b.appendChild(el('b', '', x.title)); b.appendChild(el('small', '', x.snip));
        b.addEventListener('click', () => { inp.value = ''; go(x.id); });
        art.appendChild(b);
      }
    }
    function show(id, fromNav) {
      const k = resolve(D, id) || 'help';
      cur = k;
      if (!fromNav) H.go(k);
      setNav(); markTree(); drawCrumbs(); drawTopic();
      if (mode === 'page') { try { if (location.hash !== '#/help/' + k) history_replace('#/help/' + k); } catch (e) { /* no history */ } }
    }
    function go(id) { show(id, false); art.focus({preventScroll: true}); }
    inp.addEventListener('input', () => {
      clearTimeout(timer);
      timer = setTimeout(() => { if (inp.value.trim()) { wrap.classList.remove('tree'); drawFind(inp.value); } else if (cur) drawTopic(); }, 140);
    });
    tools.addEventListener('submit', (e) => { e.preventDefault(); clearTimeout(timer); if (inp.value.trim()) drawFind(inp.value); const f = art.querySelector('.tnh-hit'); if (f) f.focus(); });
    art.appendChild(el('p', 'tnh-msg', '…'));
    const ready = doc().then((d) => { D = d; drawTree(); show(first); }, () => {
      art.textContent = '';
      art.appendChild(el('p', 'tnh-msg', t('hp_fail')));
      const b = el('button', 'tnh-hit', t('hp_retry')); b.type = 'button';
      b.addEventListener('click', () => { onClose(); open(first); });
      art.appendChild(b);
    });
    return {root: wrap, panel, art, inp, ready, show: (id) => (D ? go(id) : ready.then(() => go(id)))};
  }
  function history_replace(h) { if (root.history && root.history.replaceState) root.history.replaceState(root.history.state, '', h); }

  function onKey(e) {
    if (!V) return;
    const box = V.v.panel;
    const k = e.key, a = document.activeElement;
    const typing = a && a.tagName === 'INPUT';
    const back = k === 'Escape' || k === 'Esc' || k === 'GoBack' || k === 'BrowserBack' || e.keyCode === 10009 || e.keyCode === 461 || (k === 'Backspace' && !typing);
    // 11.7.0: Back while the on-screen keyboard is open (OK on the search box, TV) closes the keyboard, not the whole viewer
    if (back && root.BN_OSK && root.BN_OSK.back && root.BN_OSK.back()) { e.preventDefault(); e.stopPropagation(); return; }
    if (!box.contains(a) && !back && k !== 'Tab') { if (a && a !== document.body) return; }
    e.stopPropagation();
    if (back) {
      e.preventDefault();
      if (typing && a.value) { a.value = ''; a.dispatchEvent(new Event('input')); return; }
      if (V.v.root.classList.contains('tree')) { V.v.root.classList.remove('tree'); return; }
      close();
      return;
    }
    if (k === 'Tab') {                                    // the focus stays inside the viewer
      const f = focusables(box);
      if (!f.length) return;
      const i = f.indexOf(a);
      if (e.shiftKey && (i <= 0)) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && (i < 0 || i === f.length - 1)) { e.preventDefault(); f[0].focus(); }
      return;
    }
    const arrow = {ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right', Up: 'Up', Down: 'Down', Left: 'Left', Right: 'Right'}[k];
    if (!arrow || typing && (arrow === 'Left' || arrow === 'Right')) return;
    const art = V.v.art;
    if (a === art && (arrow === 'Up' || arrow === 'Down')) {           // read: the arrows scroll the article first
      const step = Math.round(art.clientHeight * 0.4) || 120;
      const can = arrow === 'Down' ? art.scrollTop + art.clientHeight < art.scrollHeight - 2 : art.scrollTop > 0;
      if (can) { e.preventDefault(); art.scrollTop += arrow === 'Down' ? step : -step; return; }
    }
    if (V.layout === 'full' || (TN && TN.input && TN.input() === 'key')) { if (spatial(box, arrow)) e.preventDefault(); }
  }

  function open(topicId, opts) {
    opts = opts || {};
    if (V) { V.v.show(topicId || 'help'); return V.v.ready; }
    const from = opts.from || document.activeElement;
    const layout = layoutFor(shell(), root.innerWidth || 0);
    const v = build(document.body, 'overlay', topicId || 'help', () => close());
    V = {v, from, layout};
    document.addEventListener('keydown', onKey, true);
    document.documentElement.style.overflow = 'hidden';
    // iOS ignores overflow:hidden for touch: fix the body in place (as the sheets do), and let the system Back close it
    const b = document.body.style; V.lockY = root.pageYOffset || 0;
    b.position = 'fixed'; b.top = -V.lockY + 'px'; b.insetInlineStart = '0'; b.width = '100%';
    try { history.pushState(Object.assign({}, history.state, {tnhelp: 1}), ''); V.pushed = true; } catch (e) { /* no history */ }
    root.addEventListener('popstate', onPop);
    requestAnimationFrame(() => requestAnimationFrame(() => { if (V && V.v === v) v.root.classList.add('on'); }));
    setTimeout(() => { if (V && V.v === v) (layout === 'full' ? v.art : v.panel.querySelector('.tnh-ib:not([disabled])') || v.art).focus(); }, 30);
    if (TN && TN.announce) { try { TN.announce(t('tnh_title')); } catch (e) { /* not needed */ } }
    return v.ready;
  }
  function onPop() { if (V) { V.pushed = false; close(); } }
  function close() {
    if (!V) return;
    const cur = V;
    V = null;
    document.removeEventListener('keydown', onKey, true);
    root.removeEventListener('popstate', onPop);
    document.documentElement.style.overflow = '';
    const b = document.body.style; b.position = ''; b.top = ''; b.insetInlineStart = ''; b.width = '';
    try { root.scrollTo(0, cur.lockY || 0); } catch (e) { /* no scroll */ }
    // closed by its own button / Esc: take back the history entry it added (the route underneath stays)
    if (cur.pushed) { try { if (history.state && history.state.tnhelp) { root.TNOwnBack = Date.now(); history.back(); } } catch (e) { /* no history */ } }
    cur.v.root.classList.remove('on');
    const done = () => { if (cur.v.root.parentNode) cur.v.root.parentNode.removeChild(cur.v.root); };
    const reduce = root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce) done(); else setTimeout(done, 340);
    if (cur.from && cur.from.focus && document.contains(cur.from)) { try { cur.from.focus(); } catch (e) { /* gone */ } }
  }
  TNHelp.button = button;
  TNHelp.open = open;
  TNHelp.close = close;
  TNHelp.isOpen = () => !!V;

  if (!TN || !TN.registerPage) return;
  const tt = TN.t;

  // ------------------------------------------------------------ #/help/s=, q=: the 6.x guide and table (kept)
  let data = null;
  function load() {
    if (!data) {
      data = Promise.all(['guide', 'trouble'].map((n) => fetch('data/help/' + n + '.json').then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); })));
      data.catch(() => { data = null; });
    }
    return data;
  }
  let gLang = null;                                  // the guide's language (the interface's, until a chip chooses another)
  async function pageLegacy(arg, ctx) {
    const view = TN.view();
    if (!document.getElementById('hp_css')) {
      const s = el('style'); s.id = 'hp_css';
      s.textContent = '.hp_bar{display:flex;gap:10px;flex-wrap:wrap;margin:12px 0}.hp_bar input{flex:1 1 240px;min-width:0;min-height:44px;background:var(--panel);color:var(--text);border:1px solid var(--muted);border-radius:10px;padding:9px 14px;font:inherit}' +
        '.hp_bar input:focus-visible{outline:3px solid var(--ring)}.hp_sec{margin-top:10px}.hp_sec summary{cursor:pointer;font-weight:600;padding:8px 0;min-height:28px}' +
        '.hp_sec p{white-space:pre-line;margin:6px 0 0;line-height:1.7;text-align:start}.hp_tr{display:grid;gap:4px;margin-top:10px;text-align:start}.hp_tr b{font-size:1.02em}' +
        '.hp_tr span{white-space:pre-line}.hp_h2{margin:22px 0 4px;font-size:18px}';
      document.head.append(s);
    }
    const p = TN.params(arg);
    if (!gLang || !core.LANGS.includes(gLang)) gLang = core.LANGS.includes(TN.lang()) ? TN.lang() : 'en';
    const bar = el('form', 'hp_bar'); bar.setAttribute('role', 'search');
    const inp = el('input'); inp.type = 'search'; inp.setAttribute('data-sug', 'off'); inp.placeholder = tt('hp_search'); inp.value = p.q || ''; inp.dir = 'auto';
    inp.setAttribute('aria-label', tt('hp_search')); inp.setAttribute('enterkeyhint', 'search'); inp.autocomplete = 'off';
    bar.append(inp);
    view.append(bar);
    const chipBox = el('div'); view.append(chipBox);
    const count = el('p', 'hint'); count.setAttribute('role', 'status'); view.append(count);
    const out = el('div'); view.append(out);
    view.append(el('h2', 'hp_h2', tt('hp_tools')));
    const more = el('div', 'links');
    for (const [k, href] of [['hp_status', '#/status'], ['hp_devcheck', '#/devcheck'], ['hp_faults', '#/faults'], ['hp_services', '#/services'], ['hp_kodi', '#/bn'], ['hp_about', '#/about']]) { const a = el('a', 'btn ghost', tt(k)); a.href = href; more.append(a); }
    view.append(more, el('p', 'hint', tt('hp_ver', TN.version)));
    const sk = TN.skeleton(3);
    let guide, trouble;
    try { [guide, trouble] = await load(); } catch (e) {
      if (!ctx.current()) return;
      if (sk.isConnected) sk.remove();
      out.append(el('p', 'msg', tt('hp_fail')), TN.button('btn ghost', tt('hp_retry'), () => TN.route()));
      return;
    }
    if (!ctx.current()) return;
    if (sk.isConnected) sk.remove();
    function chips() {
      chipBox.textContent = '';
      const lab = el('span', 'chiplabel', tt('hp_lang'));
      const c = el('div', 'chips'); c.append(lab);
      for (const [k, name] of [['he', 'עברית'], ['en', 'English'], ['ru', 'Русский']]) {
        const b = TN.button('chip' + (k === gLang ? ' on' : ''), name, () => { gLang = k; chips(); draw(inp.value); const again = chipBox.querySelector('.chip.on'); if (again) again.focus(); });
        b.setAttribute('aria-pressed', String(k === gLang));
        b.lang = k;                                      // 11.10.0: a screen reader reads 'English' / 'Русский' in that language
        c.append(b);
      }
      chipBox.append(c);
    }
    function draw(q) {
      out.textContent = '';
      const r = search(guide, trouble, gLang, q);
      const dir = gLang === 'he' ? 'rtl' : 'ltr';
      count.textContent = r.words.length ? tt('hp_found', r.sections.length + r.rows.length) : '';
      if (r.sections.length) {
        out.append(el('h2', 'hp_h2', tt('hp_guide')));
        for (const s of r.sections) {
          const d = el('details', 'panel hp_sec'); d.dir = dir; d.lang = gLang;
          if (r.words.length || (p.s && p.s === s.id)) d.open = true;
          d.append(el('summary', '', s.title), el('p', '', s.body));
          out.append(d);
        }
      }
      if (r.rows.length) {
        out.append(el('h2', 'hp_h2', tt('hp_trouble')));
        for (const row of r.rows) {
          const d = el('div', 'panel hp_tr'); d.dir = dir; d.lang = gLang;
          d.append(el('b', '', row[0]), el('span', 'hint', tt('hp_cause') + ': ' + row[1]), el('span', '', tt('hp_fix') + ': ' + row[2]));
          out.append(d);
        }
      }
      if (!r.sections.length && !r.rows.length) {
        out.append(el('p', 'msg', tt('hp_none')), TN.button('btn ghost', tt('hp_clear'), () => { inp.value = ''; draw(''); inp.focus(); }));
      }
    }
    bar.onsubmit = (e) => { e.preventDefault(); draw(inp.value); };
    inp.oninput = () => draw(inp.value);
    chips();
    draw(inp.value);
    if (p.s) { const o = out.querySelector('details[open]'); if (o && o.scrollIntoView) o.scrollIntoView({block: 'start'}); }
  }

  // ------------------------------------------------------------ #/help, #/help/<topic>: the viewer as a page
  async function pageHelp(arg, ctx) {
    TN.page('help', tt('m_help'));
    const a = parseArg(arg);
    if (a.legacy) return pageLegacy(arg, ctx);
    if (V) close();
    const v = build(TN.view(), 'page', a.topic || 'help', () => TN.back());
    await v.ready;
    if (ctx && ctx.current && !ctx.current()) return;
    if (TN.input && TN.input() === 'key') v.art.focus({preventScroll: true});
  }
  TN.registerPage('help', pageHelp);
})(typeof self !== 'undefined' ? self : globalThis);
