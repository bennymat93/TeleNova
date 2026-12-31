'use strict';
// BN Stream V10, step U2: the new shell behind the flag ui_v10 (docs/v10/PLAN.md section 7).
// theme.js writes this file into the document ONLY when the flag is on (localStorage bn_ui_v10 = "1" or ?ui=v10), as
// the first deferred script; app.js then asks self.TNV10 at a few marked places ("V10") and hands over its own helpers
// as one object K (the "kit"). Flag off = this file is never fetched and app.js behaves as 9.4.9.
//   NAV           the side menu: Home, Movies, Series, Favourites, Continue watching, Live, Search, Smart home, More (TABS: the phone bar, without Favourites / Continue watching)
//   MORE          everything else, in three groups (PLAN 7b: every 9.4.9 entry keeps a place)
//   home(a, c, K) Home: resume deck, "how much time do you have?" chips, the rows of 9.4.9 with a peek line, no hero
//   more(K)       the More page
//   boot(K)       once, after app.js started: Live <-> Radio tabs
//   ladderRow / ladder / stage   U3: the link list as a ladder, its filter chips, the press feedback (asked by sources.js)
// Plain logic (owner, backHash, deckSplit, timePick, peekText, reach, ladderFacts, ladderCount, ladderRow) has no DOM:
// src/qa/web/t_v10.js runs it in node.
// Syntax: ES2017 at most (old TV browsers), like app.js.
(function (root) {
  // ---------------------------------------------------------------- tables
  // 11.6.0 (owner's ask): Favourites (#/favs, the existing page) right under Series in the side menu
  // 11.6.0 (owner's ask): Continue watching (#/continue, web/marks.js) right after Favourites
  const NAV = [['', 'home'], ['movies', 'movies'], ['tv', 'tv'], ['favs', 'heart'], ['continue', 'mine'], ['live', 'live'], ['hub', 'search'], ['ha', 'smarthome'], ['menu', 'more']];   // + Smart home (#/ha)
  // 11.6.0: the phone's bottom bar keeps its seven cells (an eighth did not fit a phone's width); Favourites and
  // Continue watching stay on More there
  const TABS = NAV.filter((it) => it[0] !== 'favs' && it[0] !== 'continue');
  // [page key, icon id]. A key of T (below) names the tile; else the app's own 'm_<key>' / 'ms_<key>' texts.
  const MORE = {
    watch: [['radio', 'radio'], ['telegram', 'telegram'], ['youtube', 'youtube'], ['topics', 'topics'], ['browse', 'compass']],
    mine: [['favs', 'heart'], ['continue', 'mine'], ['history', 'history'], ['upcoming', 'calendar'], ['searchhist', 'searchhist'], ['users', 'users'], ['mysources', 'cloud'], ['srcedit', 'library'], ['ha', 'smarthome']],
    system: [['premium', 'star'], ['freesrc', 'globe'], ['services', 'key'], ['backup', 'backup'], ['settings', 'settings'], ['info', 'help'], ['devcheck', 'device'], ['faults', 'warn'], ['stats', 'status']],
  };
  const GROUPS = ['watch', 'mine', 'system'];
  // buttons of the More page that are actions of app.js, not pages (kept from the 9.4.9 menu / Home tiles)
  const MORE_ACTS = ['update', 'sleep', 'transfer'];
  // where Back leads and which menu entry is lit, where V10 differs from shell_core PARENT
  // (11.6.0: Favourites is a menu entry now: Back from it leads Home, like Movies / Series)
  const PARENT = {upcoming: 'menu', radio: 'live', telegram: 'menu', history: 'menu', mine: 'menu', devcheck: 'menu', faults: 'menu', sleep: 'menu', mysources: 'menu', ha: 'menu', premium: 'menu', freesrc: 'menu', srccheck: 'mysources'};
  // pages that are reached through another page of the lists above (9.4.9 structure, unchanged): page -> the way in
  const VIA = {telemedia: 'services', archscan: 'telegram', shelf: 'telegram', status: 'info', help: 'info', about: 'info', bn: 'info', library: 'srcedit', gdrive: 'backup', drives: 'services', aio: 'services', addons: 'services', srccheck: 'mysources',
               tglogin: 'settings', device: 'settings', fit: 'settings', remotelog: 'settings', mine: 'favs', search: 'hub', find: 'hub', catalog: 'movies', title: 'movies', watch: 'title', sleep: 'menu'};
  const TIME = ['t30', 't90', 'teve', 'tkids', 'tsup'];
  // 11.7.0: set_ui_txt: "a short side menu" (it said six entries; NAV has nine)
  const T = {
    he: {home_reach: 'גישה מהירה', home_hist: 'נצפו לאחרונה', live_short: 'חי', favs: 'הרשימה שלי', favs_s: 'המועדפים שלך', browse: 'קטלוג פתוח', browse_s: 'כל הכותרים, גם בלי מפתח', devcheck: 'בדיקת מכשיר',
         devcheck_s: 'בדיקה עצמית מהירה', faults: 'יומן תקלות', faults_s: 'נשמר רק במכשיר הזה', stats: 'נתוני מערכת', stats_s: 'מספרים וקרדיטים',
         users: 'משתמשים', mysources: 'מקורות שלי', mysources_s: 'המקורות שהוספתם', searchhist_s: 'מה שחיפשתם', deck: 'ממשיכים מאיפה שעצרת', more_cont: 'עוד בהמשך צפייה', tab_live: 'ערוצים', tab_radio: 'רדיו', tabs: 'שידור חי',
         time: 'כמה זמן יש לך?', t30: 'עד חצי שעה', t90: 'שעה וחצי', teve: 'ערב שלם', tkids: 'עם הילדים', tsup: 'הפתע אותי',
         s_t30: 'עד חצי שעה: מה שנשאר לסיים, או פרק מסדרה', s_t90: 'שעה וחצי: סרט אחד', s_teve: 'ערב שלם: המדורגים ביותר', s_tkids: 'עם הילדים', s_tsup: 'הפתעה',
         time_none: 'אין כרגע מה להציע כאן. אחרי שתצפו במשהו או תחברו מפתח TMDb יופיעו כאן הצעות.', zoom_reset: 'איפוס',
         set_ui: 'הממשק החדש (V10)', set_ui_txt: 'תפריט צד קצר, מסך בית חדש ומראה "קו". אפשר לחזור בכל רגע. נשמר רק במכשיר הזה.', on: 'פועל', off: 'כבוי'},
    en: {home_reach: 'Quick access', home_hist: 'Recently watched', live_short: 'Live', favs: 'My list', favs_s: 'Your favourites', browse: 'Open catalogue', browse_s: 'Every title, even without a key', devcheck: 'Device check',
         devcheck_s: 'A quick self-test', faults: 'Fault log', faults_s: 'Kept on this device only', stats: 'System stats', stats_s: 'Numbers and credits',
         users: 'Users', mysources: 'My sources', mysources_s: 'The sources you added', searchhist_s: 'What you searched', deck: 'Pick up where you stopped', more_cont: 'More to continue', tab_live: 'Channels', tab_radio: 'Radio', tabs: 'Live',
         time: 'How much time do you have?', t30: 'Under half an hour', t90: 'An hour and a half', teve: 'The whole evening', tkids: 'With the kids', tsup: 'Surprise me',
         s_t30: 'Under half an hour: what is left to finish, or one episode', s_t90: 'An hour and a half: one film', s_teve: 'The whole evening: the best rated', s_tkids: 'With the kids', s_tsup: 'A surprise',
         time_none: 'Nothing to suggest here yet. Watch something or add a TMDb key and suggestions appear here.', zoom_reset: 'Reset',
         set_ui: 'The new interface (V10)', set_ui_txt: 'A short side menu, a new Home and the "Kav" look. You can go back at any time. Kept on this device only.', on: 'On', off: 'Off'},
    ru: {home_reach: 'Быстрый доступ', home_hist: 'Недавно просмотренные', live_short: 'Эфир', favs: 'Мой список', favs_s: 'Ваше избранное', browse: 'Открытый каталог', browse_s: 'Все названия, даже без ключа', devcheck: 'Проверка устройства',
         devcheck_s: 'Быстрая самопроверка', faults: 'Журнал сбоев', faults_s: 'Хранится только на этом устройстве', stats: 'Статистика системы', stats_s: 'Цифры и авторы',
         users: 'Профили', mysources: 'Мои источники', mysources_s: 'Добавленные вами', searchhist_s: 'Что вы искали', deck: 'Продолжить с того же места', more_cont: 'Ещё к продолжению', tab_live: 'Каналы', tab_radio: 'Радио', tabs: 'Эфир',
         time: 'Сколько у вас времени?', t30: 'До получаса', t90: 'Полтора часа', teve: 'Весь вечер', tkids: 'С детьми', tsup: 'Удивите меня',
         s_t30: 'До получаса: досмотреть начатое или одна серия', s_t90: 'Полтора часа: один фильм', s_teve: 'Весь вечер: с лучшим рейтингом', s_tkids: 'С детьми', s_tsup: 'Сюрприз',
         time_none: 'Пока нечего предложить. Посмотрите что-нибудь или добавьте ключ TMDb - и здесь появятся подсказки.', zoom_reset: 'Сброс',
         set_ui: 'Новый интерфейс (V10)', set_ui_txt: 'Короткое боковое меню, новая главная и вид «Кав». Вернуться можно в любой момент. Хранится только на этом устройстве.', on: 'Вкл', off: 'Выкл'},
  };
  const text = (lang, k) => { const a = T[lang] || T.en; return k in a ? a[k] : T.en[k]; };

  // ---------------------------------------------------------------- plain logic (node-tested)
  const inNav = (k) => NAV.some((it) => it[0] === k);
  function parentOf(key, arg, SC) {
    key = String(key || '');
    // 11.6.0: Continue watching's History (#/continue/history) and one video's stops (#/continue/history/<key>)
    if (key === 'continue' && arg) return /^history\/./.test(String(arg)) ? 'continue/history' : 'continue';
    if (Object.prototype.hasOwnProperty.call(PARENT, key)) return PARENT[key];
    return SC.parentOf(key, arg);
  }
  const backHash = (key, arg, SC) => '#/' + parentOf(key, arg, SC);
  // the menu entry a page belongs to; null = none (a page whose chain ends at Home lights nothing, as in 9.4.9)
  function owner(key, arg, SC) {
    const k0 = String(key || '');
    let k = k0, a = arg, n = 0;
    while (!inNav(k) && n++ < 5) { k = parentOf(k, a, SC); a = ''; }
    if (k === '' && k0 !== '') return null;
    return inNav(k) ? k : null;
  }
  // every page key the 6 entries + More + the pages behind them lead to (the "nothing is lost" list of PLAN 7b)
  function reach() {
    const out = {};
    NAV.forEach((it) => { out[it[0]] = 'nav'; });
    GROUPS.forEach((g) => MORE[g].forEach((it) => { if (!(it[0] in out)) out[it[0]] = 'more'; }));
    MORE_ACTS.forEach((k) => { if (!(k in out)) out[k] = 'more'; });
    let grew = true;
    while (grew) { grew = false; Object.keys(VIA).forEach((k) => { if (!(k in out) && VIA[k] in out) { out[k] = 'via:' + VIA[k]; grew = true; } }); }
    return out;
  }
  // the resume deck: the newest started item is the large card, the next three are the side rows, the rest is a rail
  // a phone gets one low row (owner, 08/12: the top took half the screen), everything else goes into the rail
  function deckSplit(cont, small) {
    const list = Array.isArray(cont) ? cont : [], n = small ? 1 : 4;
    return {main: list[0] || null, side: list.slice(1, n), rest: list.slice(n)};
  }
  // a history label that is a file name -> the title: "Shelter_2026_iNTERNAL_BluRay" -> "Shelter"; the episode mark at
  // the end goes when it is shown beside the title anyway
  function niceLabel(label, se) {
    const raw = String(label || '').trim();
    let s = raw;
    if (se) s = s.replace(/\s+[·-]\s+[^·]*\d{1,2}x\d{1,3}\s*$/i, '').replace(/\s+[·-]\s+S\d{1,2}E\d{1,3}\s*$/i, '');
    if (!/\s/.test(s) && /[_.]/.test(s)) {
      s = s.replace(/\.(mkv|mp4|avi|m4v|ts|webm)$/i, '').replace(/[_.]+/g, ' ').trim();
      const m = /\s(?:(?:19|20)\d\d|\d{3,4}p|4k)(?=\s|$)/i.exec(s);
      if (m) s = s.slice(0, m.index);
    }
    return s.trim() || raw;
  }
  const mediaOf = (r) => (r && (r.media_type || (r.title ? 'movie' : 'tv'))) || '';
  // "how much time do you have?": only what Home already holds (started items with their time left, the catalogue
  // rows that were loaded). The catalogue lists carry no running time, so a film counts as "an hour and a half" and a
  // series as "one episode" - a kind filter, said so in the shelf title. rnd() -> [0, 1) (injected in tests).
  function timePick(kind, cont, pool, rnd) {
    const seen = {}, uniq = [];
    for (const r of Array.isArray(pool) ? pool : []) {
      if (!r || r.id == null) continue;
      const k = mediaOf(r) + ':' + r.id;
      if (seen[k]) continue;
      seen[k] = true; uniq.push(r);
    }
    const c = (Array.isArray(cont) ? cont : []).filter((x) => x && x.left > 0);
    const vote = (a, b) => (Number(b.vote_average) || 0) - (Number(a.vote_average) || 0);
    let cs = [], ps = [];
    if (kind === 't30') { cs = c.filter((x) => x.left <= 1800); ps = uniq.filter((r) => mediaOf(r) === 'tv'); }
    else if (kind === 't90') { cs = c.filter((x) => x.left > 1800 && x.left <= 5400); ps = uniq.filter((r) => mediaOf(r) === 'movie'); }
    else if (kind === 'teve') { cs = c.filter((x) => x.left > 5400); ps = uniq.slice().sort(vote); }
    else if (kind === 'tkids') ps = uniq.filter((r) => (r.genre_ids || []).some((g) => g === 10751 || g === 16));
    else if (kind === 'tsup') {
      ps = uniq.slice();
      const f = typeof rnd === 'function' ? rnd : Math.random;
      for (let i = ps.length - 1; i > 0; i--) { const j = Math.floor(f() * (i + 1)), x = ps[i]; ps[i] = ps[j]; ps[j] = x; }
      ps = ps.slice(0, 8);
    }
    return cs.map((x) => ({kind: 'cont', c: x})).concat(ps.map((r) => ({kind: 'tmdb', r}))).slice(0, 20);
  }
  // the peek line of a card: its title and the facts the card already carries (no request)
  function peekParts(hero, title, sub) {
    const h = hero && typeof hero === 'object' ? hero : null;
    const parts = [h && h.title ? h.title : title].concat(h && Array.isArray(h.meta) ? h.meta : [sub]);
    return parts.map((p) => String(p == null ? '' : p).trim()).filter(Boolean);
  }

  // ---------------------------------------------------------------- DOM helpers
  const el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
  function kav(frac) {
    const pct = Math.max(0, Math.min(100, Math.round((Number(frac) || 0) * 100)));
    const k = el('span', 'vkav');
    k.setAttribute('role', 'progressbar'); k.setAttribute('aria-valuemin', '0'); k.setAttribute('aria-valuemax', '100'); k.setAttribute('aria-valuenow', String(pct));
    const i = el('i'); i.style.width = pct + '%';
    k.append(i);
    return k;
  }
  function contFacts(c, K) {
    const h = c.entry, tg = K.SC.histTarget(h), m = /^tv:\d+:(\d+):(\d+)$/.exec(String(h.key));
    const se = m ? 'S' + String(m[1]).padStart(2, '0') + 'E' + String(m[2]).padStart(2, '0') : '';
    const pic = K.fanartOf(h) || K.SC.picOf(h) || (tg.type === 'title' ? K.store.art(tg.media === 'movie' ? 'movie' : 'series', tg.id) : '');
    return {h, tg, se, pic, left: c.left ? K.N('home_left', K.SC.leftText(c.left)) : '', title: niceLabel(h.label || h.key, se)};
  }
  const bgPic = (node, pic) => { if (pic) node.style.backgroundImage = 'url("' + String(pic).replace(/["\\\n]/g, '') + '")'; };

  // ---------------------------------------------------------------- Home
  let pool = [], homeRoot = null;
  function note(type, results) {            // app.js tmdbRow: the catalogue rows Home loaded (for the time chips)
    if (!homeRoot || !homeRoot.isConnected) return;
    for (const r of Array.isArray(results) ? results : []) if (r && r.id != null && r.poster_path) pool.push(type && !r.media_type ? Object.assign({media_type: type}, r) : r);
  }
  // the cinema look (cinema.js), wide screens and TVs: the newest started item is the page's banner - its picture behind the
  // whole top of the page, its own logo, what is left - and everything else that was started is one rail under it
  function cineDeck(root, cont, K, C) {
    const L = (k) => text(K.cfg.lang, k), f = contFacts(cont[0], K), h = f.h, tg = f.tg, isT = tg.type === 'title' && /^\d+$/.test(String(tg.id));
    const play = K.labelButton('btn vpri', 'play', K.N('home_resume'), () => K.openHistory(h, tg));
    play.setAttribute('data-autofocus', '');
    play.setAttribute('data-key', 'v:resume');
    const own = {kicker: L('deck'), title: f.title, meta: [f.se, f.left], text: typeof h.plot === 'string' ? h.plot : '', backdrop: K.fanartOf(h) || f.pic, tmdb: isT ? [tg.media === 'movie' ? 'movie' : 'tv', tg.id] : null};
    const el1 = K.hero(Object.assign({cine: 'home', actions: [play, tg.type === 'title' ? K.linkBtn('btn ghost', K.N('home_details'), '#/title/' + tg.media + '/' + tg.id) : null, K.linkBtn('btn ghost', K.N('m_history'), '#/history')]}, own));
    el1.classList.add('hero-home', 'cine-resume');
    el1.setAttribute('aria-label', K.N('home_continue'));
    el1.querySelector('.hmeta').append(keyMark(h.key));
    { const sm = K.sleepBadge(K.sleepMarks(), h.key); if (sm) el1.querySelector('.hmeta').prepend(sm); }
    const bar = kav(cont[0].frac || 0.02);
    el1.acts.parentNode.insertBefore(bar, el1.acts);
    root.append(el1);
    C.pin(el1, own);
    // no wide picture was kept with this entry: TMDb's, once
    if (!own.backdrop && isT && K.tmdbKey()) K.tmdb('/' + own.tmdb[0] + '/' + tg.id).then((d) => { if (el1.isConnected && d.backdrop_path) { own.backdrop = 'https://image.tmdb.org/t/p/w1280' + d.backdrop_path; if (!el1._shown || el1._shown === own) el1.set(own); } }).catch(() => {});
    if (cont.length > 1) contRail(root, cont.slice(1), K, L('more_cont'));
  }
  function contRail(root, list, K, name) {
    const sc = K.row(name, {into: root, shape: 'land', more: '#/history'});
    list.forEach((c) => {
      const card = K.continueCard(c), raw = String(c.entry.label || ''), x = contFacts(c, K);
      if (raw && x.title !== raw) for (const n of Array.from(card.querySelectorAll('*'))) if (!n.children.length && n.textContent === raw) n.textContent = x.title;
      { const s = card.querySelector('.s'); if (s) s.append(keyMark(c.entry.key)); }
      sc.append(card);
    });
  }
  function deck(root, cont, K) {
    const C = window.TNCine;
    if (C && !(window.matchMedia && matchMedia('(max-width:820px)').matches)) { cineDeck(root, cont, K, C); return; }
    if (C) { const f0 = contFacts(cont[0], K); C.art(K.fanartOf(f0.h) || f0.pic, 'page'); }      // a phone keeps its low row (owner, 08/12); the picture is only the light behind it
    const L = (k) => text(K.cfg.lang, k), small = !!(window.matchMedia && matchMedia('(max-width:820px)').matches), d = deckSplit(cont, small), f = contFacts(d.main, K);
    const box = el('section', 'vdeck');
    box.setAttribute('aria-label', K.N('home_continue'));
    const res = el('article', 'vresume' + (f.pic || f.tg.type === 'title' ? '' : ' vnopic')), still = el('div', 'vstill'), txt = el('div', 'vtxt');
    if (small) res.addEventListener('click', (e) => { if (!e.target.closest('button,a')) K.openHistory(f.h, f.tg); });
    bgPic(still, f.pic);
    if (!f.pic && f.tg.type === 'title') { try { K.lazyPoster(still, f.tg.media, f.tg.id); } catch (e) { /* the flat plate stays */ } }
    const h1 = el('h1', '', f.title);
    h1.dir = 'auto';
    { const sm = K.sleepBadge(K.sleepMarks(), f.h.key); if (sm) h1.prepend(sm); }
    const sub = el('span', 'vsub');
    sub.innerHTML = K.bdis([f.se, f.left]);
    sub.append(keyMark(f.h.key));
    const acts = el('div', 'vrow');
    const play = K.labelButton('btn vpri', 'play', K.N('home_resume'), () => K.openHistory(f.h, f.tg));
    play.setAttribute('data-autofocus', '');
    play.setAttribute('data-key', 'v:resume');
    acts.append(play);
    if (f.tg.type === 'title') acts.append(K.linkBtn('btn ghost', K.N('home_details'), '#/title/' + f.tg.media + '/' + f.tg.id));
    acts.append(K.linkBtn('btn ghost', K.N('m_history'), '#/history'));
    txt.append(el('span', 'vsub vlead', L('deck')), h1, sub, kav(d.main.frac || 0.02), acts);
    res.append(still, txt);
    box.append(res);
    if (d.side.length) {
      const side = el('div', 'vside');
      d.side.forEach((c) => {
        const x = contFacts(c, K), b = el('button', 'vmini');
        b.type = 'button';
        b.setAttribute('data-key', 'v:h:' + x.h.key);
        const t = el('b', '', x.title);
        t.dir = 'auto';
        { const sm = K.sleepBadge(K.sleepMarks(), x.h.key); if (sm) t.prepend(sm); }
        const s = el('span', 'vsub');
        s.innerHTML = K.bdis([x.se, x.left]);
        s.append(keyMark(x.h.key));
        b.append(t, s, kav(c.frac || 0.02));
        b.title = x.title;
        b.addEventListener('click', () => K.openHistory(x.h, x.tg));
        side.append(b);
      });
      box.append(side);
    }
    root.append(box);
    if (d.rest.length) {
      contRail(root, d.rest, K, L('more_cont'));
    }
  }
  // 23/12 (owner): one compact centred line right under Continue watching - the question as a small label beside the
  // chips (above them on a narrow screen), on one raised tray; the picked shelf opens under the tray.
  // The bar is the remote's group (.chips, the full width: Down from anywhere on the deck lands here, not on the row
  // below it); the chips themselves are a .btnrow, so fitrow.js keeps them on one line
  function timeChips(root, cont, K, ctx) {
    const L = (k) => text(K.cfg.lang, k);
    const bar = el('section', 'chips wrap vtimebar'), tray = el('div', 'vtime-tray'), h = el('h2', 'vtime-q'), box = el('div', 'btnrow vtime'), shelf = el('div', 'vshelf');
    h.innerHTML = K.icon('history') + '<span>' + K.esc(L('time')) + '</span>';
    box.setAttribute('role', 'group');
    h.id = 'vtime_h';
    box.setAttribute('aria-labelledby', h.id);
    bar.setAttribute('aria-labelledby', h.id);
    let cur = '', asked = false;
    const draw = () => {
      shelf.replaceChildren();
      box.querySelectorAll('.chip').forEach((b) => { const on = b.getAttribute('data-k') === cur; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on ? 'true' : 'false'); });
      if (!cur) return;
      const items = timePick(cur, cont, pool);
      if (!items.length) {
        // nothing loaded yet (the rows below load when they come near the screen): the list Home's hero used in 9.4.9
        if (!asked && K.tmdbKey()) {
          asked = true;
          K.tmdb('/trending/all/week').then((d) => { note('', (d && d.results) || []); if (ctx.current() && shelf.isConnected && cur) draw(); }).catch(() => { if (shelf.isConnected && cur) draw(); });
          shelf.append(el('p', 'hint vnone', K.t('loading')));
          return;
        }
        shelf.append(el('p', 'hint vnone', L('time_none')));
        return;
      }
      const sc = K.row(L('s_' + cur), {into: shelf});
      items.forEach((it) => sc.append(it.kind === 'cont' ? K.continueCard(it.c) : K.tmdbCard(it.r)));
    };
    TIME.forEach((k) => {
      const b = el('button', 'chip', L(k));
      b.type = 'button';
      b.setAttribute('data-k', k);
      b.setAttribute('data-key', 'v:' + k);
      b.setAttribute('aria-pressed', 'false');
      b.onclick = () => { cur = cur === k && k !== 'tsup' ? '' : k; draw(); };
      box.append(b);
    });
    tray.append(h, box);
    bar.append(tray);
    root.append(bar, shelf);
  }
  // one text line under the rail of the focused card (a hero costs a picture and long tasks; a line costs nothing).
  // It is placed over room every rail reserves (v10.css .v10home .row margin), so nothing moves when it appears.
  function peek(root, K) {
    // V10 U5: every rail has its own line from the start. One line that moved from rail to rail made the browser work out
    // the style of everything below it again (about 600 elements, 150-300 ms a step on a slow television)
    const lines = new WeakMap(), lineOf = (sc) => {
      let x = lines.get(sc);
      if (!x) { x = el('div', 'vpeek'); x.setAttribute('aria-hidden', 'true'); x.hidden = true; lines.set(sc, x); }
      if (x.previousSibling !== sc) sc.parentNode.insertBefore(x, sc.nextSibling);
      return x;
    };
    Array.from(root.querySelectorAll('.row')).forEach(lineOf);
    let line = el('div');
    // the star of the line comes from another font: the browser looks for it once, at a quiet moment
    (window.requestIdleCallback || ((f) => setTimeout(f, 1500)))(() => { try { const g = document.createElement('canvas').getContext('2d'); g.font = '500 20px ' + getComputedStyle(root).fontFamily; g.measureText('★'); } catch (e) { /* the first line looks for it */ } });
    // the same card again (mouseover fires on every child) costs nothing; nothing is measured: the line is drawn just
    // after the rail by CSS (v10.css .vpeek), so a focus move never forces a layout (gate G-d)
    let last = null, raf = 0;
    const place = () => {
      raf = 0;
      const c = last, sc = c && c.parentNode;
      if (!c || !sc || !c.isConnected) { line.hidden = true; return; }
      const t = c.querySelector('.t'), s = c.querySelector('.s');
      const parts = peekParts(c._hero, t ? t.textContent : c.title, s ? s.textContent : '');
      if (!parts.length) { line.hidden = true; return; }
      const own = lineOf(sc);
      if (own !== line) { line.hidden = true; line = own; }
      line.innerHTML = K.bdis(parts);
      line.hidden = false;
    };
    const show = (e) => {
      const c = e.target && e.target.closest ? e.target.closest('.card') : null, sc = c && c.parentNode;
      if (!c || !sc || !sc.classList || !sc.classList.contains('row') || !root.contains(sc) || c.classList.contains('skel')) {
        if (e.type === 'focusin') { last = null; line.hidden = true; }
        return;
      }
      if (c === last && !line.hidden) return;
      last = c;
      if (!raf) raf = (window.requestAnimationFrame || setTimeout)(place);
    };
    root.addEventListener('focusin', show);
    root.addEventListener('mouseover', show);
  }
  // 11.2: personal shortcuts under the deck / banner (the rail / tab bar already holds Search, Movies, Series, Live):
  // My list and Recently watched, one press away, shown only when they hold something. Chips: focusable in order
  // (remote / keyboard reach them right after the resume card), a named navigation landmark, counts read out.
  function quick(root, cont, K) {
    const L = (k) => text(K.cfg.lang, k);
    let favs = 0;
    try { favs = (K.store.favs() || []).filter((f) => f && f.id != null).length; } catch (e) { favs = 0; }
    const hist = (K.store.history() || []).length, items = [];
    if (favs) items.push(['favs', 'm:favs', L('favs'), favs]);
    if (hist > cont.length) items.push(['history', 'm:history', L('home_hist'), 0]);
    if (!items.length) return;
    const nav = el('nav', 'chips vreach');
    nav.setAttribute('aria-label', L('home_reach'));
    for (const it of items) {
      const a = el('a', 'chip', it[2]);
      a.href = '#/' + it[0];
      a.setAttribute('data-key', 'v:reach:' + it[0]);
      if (it[3]) { const n = el('small', '', String(it[3])); a.append(' ', n); a.setAttribute('aria-label', it[2] + ' (' + it[3] + ')'); }
      nav.append(a);
    }
    root.append(nav);
  }
  function home(arg, ctx, K) {
    K.setTitle('');
    K.view.innerHTML = '<div class="home v10home"></div>';
    const rootEl = K.view.firstChild, cont = K.SC.continueWatching(K.store.history(), 20);
    homeRoot = rootEl; pool = [];
    rootEl.setAttribute('aria-label', K.N('nav_home'));      // 11.2: Home is one named region; each row below is a named list
    if (cont.length) deck(rootEl, cont, K);
    else if (!K.tmdbKey()) { const slot = el('div'); rootEl.append(slot); K.homeWelcome(slot, ctx); }      // the first-run card of 9.4.9 (one decision)
    else if (K.featured) K.featured(rootEl, ctx);                                                        // 11.0: this week's top title as a banner
    quick(rootEl, cont, K);
    if (K.marksRow) K.marksRow(rootEl);              // 11.8.1: the marked Continue watching row (owner's answer 1), under the deck
    // 23/12 (owner): "how much time do you have?" sits between Continue watching (or the banner in its place) and
    // Favorites / the rows, one compact centred line (was at the very end of Home)
    if (cont.length || K.tmdbKey()) { const at = el('div', 'vtimewrap'); rootEl.append(at); timeChips(at, cont, K, ctx); }
    K.homeBanners(rootEl, cont, ctx);
    // the rows of 9.4.9 in the viewer's own order; the menu tiles and the "all sections" block are the 6-entry menu
    // and More now, "continue" is the deck above
    for (const r of K.SC.homeRows(K.get('home_rows', null), K.get('home_rows_v', 0))) {
      if (!r.on || !K.HOME[r.id] || r.id === 'mainmenu' || r.id === 'sections' || r.id === 'continue') continue;
      try { K.HOME[r.id](rootEl, cont); } catch (e) { /* one row less */ }
    }
    peek(rootEl, K);
  }

  // ---------------------------------------------------------------- More
  function tile(k, ic, K) {
    const L = (x) => { const a = T[K.cfg.lang] || T.en; return x in a ? a[x] : (x in T.en ? T.en[x] : null); };
    const a = el('a', 'tile');
    a.href = '#/' + k;
    a.setAttribute('data-key', 'm:' + k);
    const name = L(k) || K.N('m_' + k), sub = L(k + '_s') || (K.I18N.has('ms_' + k) ? K.N('ms_' + k) : '');
    a.innerHTML = '<span class="ic">' + K.icon(ic) + '</span><b>' + K.esc(name) + '</b>' + (sub ? '<small>' + K.esc(sub) + '</small>' : '');
    return a;
  }
  function more(K) {
    K.page('menu', K.N('nav_more'));
    const z = el('div', 'zoomrow');
    z.append(el('b', '', K.N('set_zoom')), K.zoomControl());
    K.view.append(z);
    for (const g of GROUPS) {
      const h = el('h2', 'menuh', K.N('grp_' + g)), box = el('div', 'menu vmore');
      MORE[g].forEach((m) => box.append(tile(m[0], m[1], K)));
      if (g === GROUPS[0]) box.firstChild.setAttribute('data-autofocus', '');      // not the zoom buttons above: a second OK would shrink the interface
      K.view.append(h, box);
      if (g === 'system') {
        // "update everything" was the last tile of Home's menu in 9.4.9; Sleep watch + Transfer keep their own row
        const up = el('button', 'tile tile_upd');
        up.type = 'button';
        up.setAttribute('data-key', 'm:update');
        up.innerHTML = '<span class="ic">' + K.icon('download') + '</span><b>' + K.esc(K.N('home_upd')) + '</b><small>' + K.esc(K.N('home_upd_s')) + '</small>';
        up.onclick = () => { if (up.disabled) return; up.disabled = true; Promise.resolve(K.fullUpdate((m) => { up.querySelector('small').textContent = m; })).then((r) => { if (r === false) up.disabled = false; }, () => { up.disabled = false; }); };   // 11.11.0: a failed update can be tried again
        box.append(up);
        K.view.append(K.transferBox(box));
      }
    }
  }

  // ---------------------------------------------------------------- Live <-> Radio (PLAN 7b: Radio = a tab of Live)
  function liveTabs(K) {
    let mo = null;
    const put = (key) => {
      const head = K.view.querySelector(':scope > .pagehead');
      if (!head || K.view.querySelector(':scope > .vtabs')) return;
      const L = (k) => text(K.cfg.lang, k), box = el('nav', 'chips vtabs');
      box.setAttribute('aria-label', L('tabs'));
      [['live', L('tab_live')], ['radio', L('tab_radio')]].forEach((p) => {
        const a = el('a', 'chip' + (p[0] === key ? ' on' : ''), p[1]);
        a.href = '#/' + p[0];
        a.setAttribute('data-key', 'v:tab:' + p[0]);
        if (p[0] === key) a.setAttribute('aria-current', 'page');
        box.append(a);
      });
      head.after(box);
    };
    K.on('route', (ctx) => {
      if (mo) { mo.disconnect(); mo = null; }
      const key = ctx && ctx.key;
      if (key !== 'live' && key !== 'radio') return;
      put(key);
      if ('MutationObserver' in root) { mo = new MutationObserver(() => put(key)); mo.observe(K.view, {childList: true}); }
    });
  }
  // ICONS BEGIN - generated by src/tools/assets_export.py, do not edit
  const ICONS = {
    home: '<path d="M3 11 L12 3.5 L21 11"/><path d="M5.5 9.5 V20 H18.5 V9.5"/><path d="M10 20 V14 H14 V20"/>',
    search: '<circle cx="10.5" cy="10.5" r="6.5"/><line x1="15.5" y1="15.5" x2="20.5" y2="20.5"/>',
    movies: '<rect x="3" y="4" width="18" height="16" rx="2"/><line x1="7.5" y1="4" x2="7.5" y2="20"/><line x1="16.5" y1="4" x2="16.5" y2="20"/><line x1="3" y1="12" x2="7.5" y2="12"/><line x1="16.5" y1="12" x2="21" y2="12"/>',
    tv: '<rect x="3" y="8" width="18" height="12" rx="2"/><line x1="6" y1="4.5" x2="18" y2="4.5"/>',
    live: '<circle cx="12" cy="12" r="2" fill="currentColor"/><path d="M8.5 8.5 A5 5 0 0 0 8.5 15.5"/><path d="M15.5 8.5 A5 5 0 0 1 15.5 15.5"/><path d="M5.5 5.5 A9.2 9.2 0 0 0 5.5 18.5"/><path d="M18.5 5.5 A9.2 9.2 0 0 1 18.5 18.5"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 20.5 A8 8 0 0 1 20 20.5"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9.4 9.6 A2.7 2.7 0 1 1 13.2 12 L12 13 V14.2"/><circle cx="12" cy="17.2" r="1.3" fill="currentColor" stroke="none"/>',
    settings: '<line x1="4" y1="7" x2="20" y2="7"/><line x1="4" y1="17" x2="20" y2="17"/><circle cx="9" cy="7" r="2.5" fill="currentColor"/><circle cx="15" cy="17" r="2.5" fill="currentColor"/>',
    download: '<line x1="12" y1="3.5" x2="12" y2="15"/><polyline points="7,10 12,15 17,10"/><line x1="4.5" y1="20" x2="19.5" y2="20"/>',
    info: '<circle cx="12" cy="12" r="9"/><line x1="12" y1="11" x2="12" y2="16.5"/><circle cx="12" cy="7.6" r="1.3" fill="currentColor" stroke="none"/>',
    play: '<polygon points="7,4.5 19,12 7,19.5" fill="currentColor"/>',
    pause: '<rect x="6" y="4.5" width="3.5" height="15" rx="1" fill="currentColor"/><rect x="14.5" y="4.5" width="3.5" height="15" rx="1" fill="currentColor"/>',
    close: '<line x1="6" y1="6" x2="18" y2="18"/><line x1="18" y1="6" x2="6" y2="18"/>',
    check: '<polyline points="4,12.5 9.5,18 20,6"/>',
    warn: '<polygon points="12,3.5 21.5,20 2.5,20"/><line x1="12" y1="9.5" x2="12" y2="14"/><circle cx="12" cy="17" r="1.3" fill="currentColor" stroke="none"/>',
    trash: '<line x1="4" y1="7" x2="20" y2="7"/><path d="M6.5 7 L7.5 20 H16.5 L17.5 7"/><path d="M9.5 7 V4 H14.5 V7"/>',
    plus: '<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>',
    refresh: '<path d="M20 12 A8 8 0 1 1 17.66 6.34"/><polyline points="18,2.5 18,6.5 14,6.5"/>',
    sparkles: '<polygon points="12,3 14.2,9.8 21,12 14.2,14.2 12,21 9.8,14.2 3,12 9.8,9.8"/>',
    globe: '<circle cx="12" cy="12" r="9"/><line x1="3" y1="12" x2="21" y2="12"/><path d="M12 3 A13.5 13.5 0 0 1 12 21"/><path d="M12 3 A13.5 13.5 0 0 0 12 21"/>',
    lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11 V8 A4 4 0 0 1 16 8 V11"/>',
    device: '<rect x="2.5" y="4" width="19" height="13" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/>',
  };
  // ICONS END
  // U5: one icon set for the web and Kodi: the new shapes go into the page's own symbols, so every icon(...) shows them
  function icons() { for (const k of Object.keys(ICONS)) { const s = document.getElementById('i-' + k); if (s) s.innerHTML = ICONS[k]; } }
  function boot(K) { KIT = K; try { icons(); } catch (e) { /* the old shapes stay */ } try { liveTabs(K); } catch (e) { /* the pages work without the tabs */ } K.on('ready', onReady); }

  // ---------------------------------------------------------------- U4: readiness marks (shape + word) and the source strip
  // The only source is sources.js ready / readyTitle (PROGRESS "READINESS CONTRACT"): state '' = no mark. A verdict with
  // an end time (until) takes its mark off the page at that time. Home and the title page show only "ready" / "cached"
  // and never load or ask anything for it: no 'ready' event in this session = nothing is known = no mark.
  const U4T = {
    he: {rd_ready: 'מוכן לניגון', rd_cached: 'ב-Real-Debrid', rd_preparing: 'בבדיקה…', rd_dead: 'לא זמין', sp_title: 'החלפת מקור', sp_now: 'מתנגן עכשיו', sp_all: 'כל הקישורים', sp_go: 'עוברים למקור שבחרת…'},
    en: {rd_ready: 'Ready to play', rd_cached: 'In Real-Debrid', rd_preparing: 'Checking…', rd_dead: 'Not available', sp_title: 'Switch source', sp_now: 'Playing now', sp_all: 'All links', sp_go: 'Switching to your source…'},
    ru: {rd_ready: 'Готово к запуску', rd_cached: 'В Real-Debrid', rd_preparing: 'Проверяем…', rd_dead: 'Недоступно', sp_title: 'Сменить источник', sp_now: 'Сейчас играет', sp_all: 'Все ссылки', sp_go: 'Переходим к выбранному источнику…'},
  };
  Object.keys(U4T).forEach((l) => Object.assign(T[l], U4T[l]));
  const MARKS = ['ready', 'cached', 'preparing', 'dead'];
  let expT = 0, expAt = 0;
  function expire() {
    expAt = 0;
    const now = Date.now();
    let next = 0;
    document.querySelectorAll('.vmark[data-until]').forEach((m) => { const u = Number(m.getAttribute('data-until')); if (u <= now) m.remove(); else if (!next || u < next) next = u; });
    if (next) expireAt(next);
  }
  function expireAt(u) {
    if (typeof document === 'undefined' || (expAt && expAt <= u)) return;
    clearTimeout(expT); expAt = u;
    expT = setTimeout(expire, Math.max(50, Math.min(u - Date.now() + 20, 2e9)));
  }
  // quiet = the shape alone (the word is already beside it), named for a screen reader
  function markHtml(v, lg, quiet) {
    const st = v && v.state;
    if (MARKS.indexOf(st) < 0 || (v.until && v.until <= Date.now())) return '';
    if (v.until) expireAt(v.until);
    const w = v.why === 'tb_ok' ? 'TorBox' : text(lg, 'rd_' + st);
    return '<span class="vmark" data-s="' + st + '"' + (v.until ? ' data-until="' + Number(v.until) + '"' : '') + (quiet ? ' role="img" aria-label="' + w + '"' : '') + '><i></i>' + (quiet ? '' : w) + '</span>';
  }
  let SRC = null;                                  // the sources module, once it said something about a title
  function titleReady(key) {
    if (!SRC || !key) return '';
    const v = SRC.readyTitle(key);
    return v && (v.state === 'ready' || v.state === 'cached') ? markHtml(v, lang()) : '';
  }
  function keyMark(key) { const s = el('span', 'vrdy'); s.setAttribute('data-vr', String(key || '')); s.innerHTML = titleReady(key); return s; }
  function onReady() {
    const draw = () => document.querySelectorAll('[data-vr]').forEach((s) => { const h = titleReady(s.getAttribute('data-vr')); if (s.innerHTML !== h) s.innerHTML = h; });
    if (SRC) { draw(); return; }
    Promise.resolve(root.TN && root.TN.provider ? root.TN.provider('sources') : null).then((S) => { if (S && S.readyTitle) { SRC = S; draw(); } }).catch(() => null);
  }
  function source(S) { SRC = SRC || S; }           // (the link list hands over the verdict functions when it opens)
  function titleMark(acts, first) { const k = first.getAttribute('data-rk'); if (k) acts.parentNode.insertBefore(keyMark(k), acts); }
  // the strip: what plays now + up to n others; known to start first, then being checked, then unknown (list order kept)
  function stripPick(list, n) {
    list = Array.isArray(list) ? list : [];
    const rank = (x) => { const i = ['ready', 'cached', 'preparing', ''].indexOf((x.ready && x.ready.state) || ''); return i < 0 ? 9 : i; };
    const rest = list.map((x, i) => ({x, i})).filter((y) => !y.x.now && rank(y.x) < 9).sort((a, b) => rank(a.x) - rank(b.x) || a.i - b.i).slice(0, n || 3).map((y) => y.x);
    return list.filter((x) => x.now).slice(0, 1).concat(rest);
  }
  // x.q / size / lang / from: the badges of the link list, already escaped by sources.js
  function stripRow(x, v, lg) {
    const nm = String(x.name || '').replace(/[&<>"]/g, (c) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]));
    return '<span class="vs-a">' + (x.now ? '<span class="vs-now">' + text(lg, 'sp_now') + '</span>' : markHtml(v, lg)) + J([x.q, x.size, x.lang, x.from]) + '</span><span class="vs-n" dir="auto">' + nm + '</span>';
  }

  // ---------------------------------------------------------------- U3: the ladder (the link list of sources.js)
  // sources.js asks for three things when the flag is on: ladderRow(parts, row) - the same parts as the 9.4.9 row, put
  // into fixed columns (state, source, quality, size, audio / subtitles; the file name and every other mark on the
  // caption line below); ladder(box) - the filter chips with counts over the list; stage(row, kind) - the press
  // feedback rule (21 section 9 I7): a press that waits for the network turns the pressed control into a stage label
  // at once ("finding the link" -> "starting playback" when the player opens), so no press looks dead.
  let KIT = null;
  const lang = () => (KIT && KIT.cfg && KIT.cfg.lang) || (document.documentElement.getAttribute('lang') || 'he').slice(0, 2);
  const U3T = {
    he: {lf: 'סינון קישורים', lf_all: 'הכול', lf_ready: 'נבדק ועובד', lf_q4: '4K', lf_q3: '1080p', lf_heb: 'עברית', lf_subs: 'עם כתוביות',
         st_resolve: 'מאתר את הקישור…', st_buffer: 'מתחיל ניגון…', lf_none: 'אין קישורים בסינון הזה. "הכול" מציג את כולם.'},
    en: {lf: 'Filter links', lf_all: 'All', lf_ready: 'Tested, works', lf_q4: '4K', lf_q3: '1080p', lf_heb: 'Hebrew', lf_subs: 'With subtitles',
         st_resolve: 'Finding the link…', st_buffer: 'Starting playback…', lf_none: 'No link in this filter. "All" shows every link.'},
    ru: {lf: 'Фильтр ссылок', lf_all: 'Все', lf_ready: 'Проверено, работает', lf_q4: '4K', lf_q3: '1080p', lf_heb: 'Иврит', lf_subs: 'С субтитрами',
         st_resolve: 'Ищем ссылку…', st_buffer: 'Запускаем…', lf_none: 'В этом фильтре ссылок нет. «Все» показывает все ссылки.'},
  };
  Object.keys(U3T).forEach((l) => Object.assign(T[l], U3T[l]));
  const LAD_F = ['all', 'ready', 'q4', 'q3', 'heb', 'subs'];
  // the facts a chip filters on - only what the row already carries (no request, no guess): "ready" = positive
  // evidence of sources.js tierOf (the test answered, a kept good start, a Real-Debrid ok verdict)
  // rd = the readiness verdict of the row (sources.js), when the caller has it
  function ladderFacts(r, rd) {
    r = r && typeof r === 'object' ? r : {};
    const p = r.probe || null, sn = p && p.sniff, q = Number(r.quality) || 0;
    const langs = String(r.lang || '').toLowerCase().split(',').map((s) => s.trim());
    const dead = !!(r.dead || (p && p.ok === false));
    return {all: true, dead, ready: !dead && !!((p && p.ok === true) || r.verified || (rd && (rd.state === 'ready' || rd.state === 'cached'))),
            q4: q >= 2160, q3: q >= 1080 && q < 2160, heb: langs.indexOf('he') >= 0 || !!(r.alang && r.alang.codes && r.alang.codes.indexOf('he') >= 0),
            subs: langs.some((l) => /_sub$/.test(l)) || !!((Array.isArray(r.subs) && r.subs.length) || (sn && sn.subs))};
  }
  const rowFacts = (r) => ladderFacts(r, SRC && SRC.ready && r ? SRC.ready(r, r.rq || {}) : null);
  function ladderCount(rows) {
    const n = {};
    LAD_F.forEach((f) => { n[f] = 0; });
    (Array.isArray(rows) ? rows : []).forEach((r) => { const x = rowFacts(r); LAD_F.forEach((f) => { if (x[f]) n[f]++; }); });
    return n;
  }
  const J = (a) => a.filter(Boolean).join('');
  // U4: v = the row's readiness verdict. Its mark leads the state column; the shape alone where the list's own words
  // (test answered / verified / dead) already say it
  function ladderRow(P, r, v) {
    P = P || {};
    return '<span class="vl-st">' + J([v && v.state ? markHtml(v, lang(), !!(P.probe || P.tier)) : '', P.probe, P.tier, P.testing, P.p2pok, P.p2ppend]) + '</span>' +
      '<span class="vl-src">' + J([P.st, P.from]) + '</span>' +
      '<span class="vl-q">' + J([P.q, P.codec, P.hdr, P.src]) + '</span>' +
      '<span class="vl-sz">' + J([P.size, P.dur]) + '</span>' +
      '<span class="vl-a">' + J([P.audio, P.lang, P.hesub]) + '</span>' +
      '<span class="vl-f">' + J([P.name, P.rec, P.seeds, P.dup, P.smooth, P.slow, P.engine, P.app, P.why]) + '</span>';
  }
  // o = {rows() -> every row of the list, also the ones behind "show more", redraw() -> the list is drawn again}. Returns
  // {on() -> a filter is chosen, name(), keep(row)}: sources.js draws only the rows of the filter, before it cuts the groups
  function ladder(box, o) {
    const list = box && box.querySelector('#src_list');
    if (!list || box.querySelector('.vlchips')) return;
    const L = (k) => text(lang(), k);
    const bar = el('div', 'chips vlchips'), none = el('p', 'hint vlnone', L('lf_none'));
    bar.setAttribute('role', 'group');
    bar.setAttribute('aria-label', L('lf'));
    bar.hidden = true; none.hidden = true;
    let cur = 'all', raf = 0, mo = null;
    const keep = (r) => cur === 'all' || !!rowFacts(r)[cur];
    const chips = {};
    const apply = () => {
      raf = 0;
      if (!bar.isConnected) { if (mo) mo.disconnect(); return; }
      const rows = Array.prototype.slice.call(list.querySelectorAll('.src_row'));
      const n = ladderCount(o && o.rows ? o.rows() : rows.map((x) => x._r));
      const a = document.activeElement;
      let lost = false;
      rows.forEach((x) => {
        const k = keep(x._r);
        if (x.hidden !== !k) { x.hidden = !k; if (!k && x === a) lost = true; }
      });
      LAD_F.forEach((f) => {
        const b = chips[f], s = L('lf_' + f) + ' ' + n[f];
        if (b._s !== s) { b._s = s; b.innerHTML = KIT ? KIT.esc(L('lf_' + f)) + '&nbsp;<bdi>' + n[f] + '</bdi>' : s; }      // (nbsp: a chip is a flex box, a plain space would collapse)
        const on = f === cur;
        if (b.classList.contains('on') !== on) { b.classList.toggle('on', on); b.setAttribute('aria-pressed', on ? 'true' : 'false'); }
      });
      bar.hidden = n.all < 2;
      none.hidden = !(n.all && cur !== 'all' && !n[cur]);
      if (lost) { try { chips[cur].focus({preventScroll: true}); } catch (e) { chips[cur].focus(); } }
    };
    const later = () => { if (!raf) raf = (window.requestAnimationFrame || setTimeout)(apply); };
    LAD_F.forEach((f) => {
      const b = el('button', 'chip');
      b.type = 'button';
      b.setAttribute('data-k', 'vf:' + f);
      b.setAttribute('aria-pressed', 'false');
      b.onclick = () => { cur = cur === f ? 'all' : f; if (o && o.redraw) o.redraw(); apply(); };
      chips[f] = b;
      bar.append(b);
    });
    list.parentNode.insertBefore(bar, list);
    list.parentNode.insertBefore(none, list);
    if ('MutationObserver' in window) { mo = new MutationObserver(later); mo.observe(list, {childList: true, subtree: true}); }
    apply();
    return {on: () => cur !== 'all', name: () => cur, keep};
  }
  // resolves after the next frame was painted (at most 80 ms later: a hidden tab has no frames) - a press that is about
  // to wait for the network lets its stage label appear first
  const painted = () => new Promise((res) => {
    let done = false;
    const f = () => { if (!done) { done = true; res(); } };
    if (window.requestAnimationFrame) window.requestAnimationFrame(() => setTimeout(f, 0));
    setTimeout(f, 80);
  });
  let staged = [], stageT = 0, stageMo = null, stageOf = null;
  function stageClear() {
    staged.forEach((x) => x.removeAttribute('data-vstage'));
    staged = []; stageOf = null;
    clearTimeout(stageT);
    if (stageMo) { stageMo.disconnect(); stageMo = null; }
  }
  // the press of `owner` (the row object) ended: without a player on the screen nothing runs, so nothing says it does
  function stageEnd(owner) { if (stageOf && stageOf === owner && !document.querySelector('.pl-root')) stageClear(); }
  function stage(row, kind, owner) {
    stageClear();
    stageOf = owner || null;
    const L = (k) => text(lang(), k), a = document.activeElement;
    staged = [row];
    // the pressed control is the row itself, or a button of the sheet that started it ("play the best one")
    if (a && a !== row && a.tagName === 'BUTTON' && a.closest && a.closest('.src_top')) staged.push(a);
    staged = staged.filter((x) => x && x.setAttribute);
    const put = (k) => staged.forEach((x) => x.setAttribute('data-vstage', L(k)));
    put(kind === 'buffer' ? 'st_buffer' : 'st_resolve');
    // the player opening = the link answered: "starting playback"; the player closing ends the label (so does 60 s)
    let opened = !!document.querySelector('.pl-root');
    const look = () => {
      const pl = document.querySelector('.pl-root');
      if (pl && !opened) { opened = true; put('st_buffer'); } else if (!pl && opened) stageClear();
    };
    if ('MutationObserver' in window) { stageMo = new MutationObserver(look); stageMo.observe(document.body, {childList: true}); }
    stageT = setTimeout(stageClear, 60000);
  }

  const api = {niceLabel, NAV, TABS, MORE, GROUPS, MORE_ACTS, PARENT, VIA, TIME, T, text, parentOf, backHash, owner, reach, deckSplit, timePick, peekParts, mediaOf, note, home, more, boot,
               LAD_F, ladderFacts, ladderCount, ladderRow, ladder, stage, stageEnd, painted,
               MARKS, markHtml, stripPick, stripRow, titleMark, source};
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.TNV10 = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
