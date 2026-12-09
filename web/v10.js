'use strict';
// BN Stream V10, step U2: the new shell behind the flag ui_v10 (docs/v10/PLAN.md section 7).
// theme.js writes this file into the document ONLY when the flag is on (localStorage bn_ui_v10 = "1" or ?ui=v10), as
// the first deferred script; app.js then asks self.TNV10 at a few marked places ("V10") and hands over its own helpers
// as one object K (the "kit"). Flag off = this file is never fetched and app.js behaves as 9.4.9.
//   NAV           the one 6-entry menu (rail and phone bar): Home, Movies, Series, Live, Search, More
//   MORE          everything else, in three groups (PLAN 7b: every 9.4.9 entry keeps a place)
//   home(a, c, K) Home: resume deck, "how much time do you have?" chips, the rows of 9.4.9 with a peek line, no hero
//   more(K)       the More page
//   boot(K)       once, after app.js started: Live <-> Radio tabs
// Plain logic (owner, backHash, deckSplit, timePick, peekText, reach) has no DOM: src/qa/web/t_v10.js runs it in node.
// Syntax: ES2017 at most (old TV browsers), like app.js.
(function (root) {
  // ---------------------------------------------------------------- tables
  const NAV = [['', 'home'], ['movies', 'movies'], ['tv', 'tv'], ['live', 'live'], ['hub', 'search'], ['menu', 'more']];
  // [page key, icon id]. A key of T (below) names the tile; else the app's own 'm_<key>' / 'ms_<key>' texts.
  const MORE = {
    watch: [['radio', 'radio'], ['telegram', 'telegram'], ['youtube', 'youtube'], ['topics', 'topics'], ['browse', 'compass']],
    mine: [['favs', 'heart'], ['history', 'history'], ['searchhist', 'searchhist'], ['users', 'users'], ['srcedit', 'library']],
    system: [['services', 'key'], ['backup', 'backup'], ['settings', 'settings'], ['info', 'help'], ['devcheck', 'device'], ['faults', 'warn'], ['stats', 'status']],
  };
  const GROUPS = ['watch', 'mine', 'system'];
  // buttons of the More page that are actions of app.js, not pages (kept from the 9.4.9 menu / Home tiles)
  const MORE_ACTS = ['update', 'sleep', 'transfer'];
  // where Back leads and which menu entry is lit, where V10 differs from shell_core PARENT
  const PARENT = {radio: 'live', telegram: 'menu', favs: 'menu', history: 'menu', mine: 'menu', devcheck: 'menu', faults: 'menu', sleep: 'menu', mysources: 'menu', srccheck: 'mysources'};
  // pages that are reached through another page of the lists above (9.4.9 structure, unchanged): page -> the way in
  const VIA = {srccheck: 'mysources', status: 'info', help: 'info', about: 'info', bn: 'info', library: 'srcedit', mysources: 'settings', gdrive: 'backup', aio: 'services',
               tglogin: 'settings', device: 'settings', mine: 'favs', search: 'hub', find: 'hub', catalog: 'movies', title: 'movies', watch: 'title', sleep: 'menu'};
  const TIME = ['t30', 't90', 'teve', 'tkids', 'tsup'];
  const T = {
    he: {live_short: 'חי', favs: 'הרשימה שלי', favs_s: 'המועדפים שלך', browse: 'קטלוג פתוח', browse_s: 'כל הכותרים, גם בלי מפתח', devcheck: 'בדיקת מכשיר',
         devcheck_s: 'בדיקה עצמית מהירה', faults: 'יומן תקלות', faults_s: 'נשמר רק במכשיר הזה', stats: 'נתוני מערכת', stats_s: 'מספרים וקרדיטים',
         searchhist_s: 'מה שחיפשתם', deck: 'ממשיכים מאיפה שעצרת', more_cont: 'עוד בהמשך צפייה', tab_live: 'ערוצים', tab_radio: 'רדיו', tabs: 'שידור חי',
         time: 'כמה זמן יש לך?', t30: 'עד חצי שעה', t90: 'שעה וחצי', teve: 'ערב שלם', tkids: 'עם הילדים', tsup: 'הפתע אותי',
         s_t30: 'עד חצי שעה: מה שנשאר לסיים, או פרק מסדרה', s_t90: 'שעה וחצי: סרט אחד', s_teve: 'ערב שלם: המדורגים ביותר', s_tkids: 'עם הילדים', s_tsup: 'הפתעה',
         time_none: 'אין כרגע מה להציע כאן. אחרי שתצפו במשהו או תחברו מפתח TMDb יופיעו כאן הצעות.', zoom_reset: 'איפוס',
         set_ui: 'הממשק החדש (V10, בבדיקה)', set_ui_txt: 'תפריט של שישה פריטים, מסך בית חדש ומראה "קו". אפשר לחזור בכל רגע. נשמר רק במכשיר הזה.', on: 'פועל', off: 'כבוי'},
    en: {live_short: 'Live', favs: 'My list', favs_s: 'Your favourites', browse: 'Open catalogue', browse_s: 'Every title, even without a key', devcheck: 'Device check',
         devcheck_s: 'A quick self-test', faults: 'Fault log', faults_s: 'Kept on this device only', stats: 'System stats', stats_s: 'Numbers and credits',
         searchhist_s: 'What you searched', deck: 'Pick up where you stopped', more_cont: 'More to continue', tab_live: 'Channels', tab_radio: 'Radio', tabs: 'Live',
         time: 'How much time do you have?', t30: 'Under half an hour', t90: 'An hour and a half', teve: 'The whole evening', tkids: 'With the kids', tsup: 'Surprise me',
         s_t30: 'Under half an hour: what is left to finish, or one episode', s_t90: 'An hour and a half: one film', s_teve: 'The whole evening: the best rated', s_tkids: 'With the kids', s_tsup: 'A surprise',
         time_none: 'Nothing to suggest here yet. Watch something or add a TMDb key and suggestions appear here.', zoom_reset: 'Reset',
         set_ui: 'The new interface (V10, in testing)', set_ui_txt: 'A six-entry menu, a new Home and the "Kav" look. You can go back at any time. Kept on this device only.', on: 'On', off: 'Off'},
    ru: {live_short: 'Эфир', favs: 'Мой список', favs_s: 'Ваше избранное', browse: 'Открытый каталог', browse_s: 'Все названия, даже без ключа', devcheck: 'Проверка устройства',
         devcheck_s: 'Быстрая самопроверка', faults: 'Журнал сбоев', faults_s: 'Хранится только на этом устройстве', stats: 'Статистика системы', stats_s: 'Цифры и авторы',
         searchhist_s: 'Что вы искали', deck: 'Продолжить с того же места', more_cont: 'Ещё к продолжению', tab_live: 'Каналы', tab_radio: 'Радио', tabs: 'Эфир',
         time: 'Сколько у вас времени?', t30: 'До получаса', t90: 'Полтора часа', teve: 'Весь вечер', tkids: 'С детьми', tsup: 'Удивите меня',
         s_t30: 'До получаса: досмотреть начатое или одна серия', s_t90: 'Полтора часа: один фильм', s_teve: 'Весь вечер: с лучшим рейтингом', s_tkids: 'С детьми', s_tsup: 'Сюрприз',
         time_none: 'Пока нечего предложить. Посмотрите что-нибудь или добавьте ключ TMDb - и здесь появятся подсказки.', zoom_reset: 'Сброс',
         set_ui: 'Новый интерфейс (V10, тестируется)', set_ui_txt: 'Меню из шести пунктов, новая главная и вид «Кав». Вернуться можно в любой момент. Хранится только на этом устройстве.', on: 'Вкл', off: 'Выкл'},
  };
  const text = (lang, k) => { const a = T[lang] || T.en; return k in a ? a[k] : T.en[k]; };

  // ---------------------------------------------------------------- plain logic (node-tested)
  const inNav = (k) => NAV.some((it) => it[0] === k);
  function parentOf(key, arg, SC) {
    key = String(key || '');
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
  function deck(root, cont, K) {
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
        b.append(t, s, kav(c.frac || 0.02));
        b.title = x.title;
        b.addEventListener('click', () => K.openHistory(x.h, x.tg));
        side.append(b);
      });
      box.append(side);
    }
    root.append(box);
    if (d.rest.length) {
      const sc = K.row(L('more_cont'), {into: root, shape: 'land', more: '#/history'});
      d.rest.forEach((c) => {
        const card = K.continueCard(c), raw = String(c.entry.label || ''), x = contFacts(c, K);
        if (raw && x.title !== raw) for (const n of Array.from(card.querySelectorAll('*'))) if (!n.children.length && n.textContent === raw) n.textContent = x.title;
        sc.append(card);
      });
    }
  }
  function timeChips(root, cont, K, ctx) {
    const L = (k) => text(K.cfg.lang, k);
    const h = el('h2', 'vh', L('time')), box = el('div', 'chips vtime'), shelf = el('div', 'vshelf');
    box.setAttribute('role', 'group');
    h.id = 'vtime_h';
    box.setAttribute('aria-labelledby', h.id);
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
    root.append(h, box, shelf);
  }
  // one text line under the rail of the focused card (a hero costs a picture and long tasks; a line costs nothing).
  // It is placed over room every rail reserves (v10.css .v10home .row margin), so nothing moves when it appears.
  function peek(root, K) {
    const line = el('div', 'vpeek');
    line.setAttribute('aria-hidden', 'true');
    line.hidden = true;
    root.append(line);
    // the same card again (mouseover fires on every child) costs nothing; nothing is measured: the line is moved to
    // just after the rail and drawn there by CSS (v10.css .vpeek), so a focus move never forces a layout (gate G-d)
    let last = null, raf = 0;
    const place = () => {
      raf = 0;
      const c = last, sc = c && c.parentNode;
      if (!c || !sc || !c.isConnected) { line.hidden = true; return; }
      const t = c.querySelector('.t'), s = c.querySelector('.s');
      const parts = peekParts(c._hero, t ? t.textContent : c.title, s ? s.textContent : '');
      if (!parts.length) { line.hidden = true; return; }
      line.innerHTML = K.bdis(parts);
      if (line.previousSibling !== sc) sc.parentNode.insertBefore(line, sc.nextSibling);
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
  function home(arg, ctx, K) {
    K.setTitle('');
    K.view.innerHTML = '<div class="home v10home"></div>';
    const rootEl = K.view.firstChild, cont = K.SC.continueWatching(K.store.history(), 20);
    homeRoot = rootEl; pool = [];
    if (cont.length) deck(rootEl, cont, K);
    else if (!K.tmdbKey()) { const slot = el('div'); rootEl.append(slot); K.homeWelcome(slot, ctx); }      // the first-run card of 9.4.9 (one decision)
    K.homeBanners(rootEl, cont, ctx);
    if (cont.length || K.tmdbKey()) timeChips(rootEl, cont, K, ctx);
    // the rows of 9.4.9 in the viewer's own order; the menu tiles and the "all sections" block are the 6-entry menu
    // and More now, "continue" is the deck above
    for (const r of K.SC.homeRows(K.get('home_rows', null))) {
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
      K.view.append(h, box);
      if (g === 'system') {
        // "update everything" was the last tile of Home's menu in 9.4.9; Sleep watch + Transfer keep their own row
        const up = el('button', 'tile tile_upd');
        up.type = 'button';
        up.setAttribute('data-key', 'm:update');
        up.innerHTML = '<span class="ic">' + K.icon('download') + '</span><b>' + K.esc(K.N('home_upd')) + '</b><small>' + K.esc(K.N('home_upd_s')) + '</small>';
        up.onclick = () => { if (up.disabled) return; up.disabled = true; K.fullUpdate((m) => { up.querySelector('small').textContent = m; }); };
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
  function boot(K) { try { liveTabs(K); } catch (e) { /* the pages work without the tabs */ } }

  const api = {niceLabel, NAV, MORE, GROUPS, MORE_ACTS, PARENT, VIA, TIME, T, text, parentOf, backHash, owner, reach, deckSplit, timePick, peekParts, mediaOf, note, home, more, boot};
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.TNV10 = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
