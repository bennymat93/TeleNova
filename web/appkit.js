// 12.0: what the phone / TV apps add around the page (window.TNAppKit). Loaded about 3 s after the start and by a title page.
//   * share a title: the device's own share sheet (app: TeleNovaNative.share; browser: navigator.share; else the link is copied)
//   * a light tap under the finger on the bar, switches and long-press menus (app: TeleNovaNative.haptic)
//   * #/upcoming: the next episodes of the series in Favourites and of those being watched, on every device
//   * a reminder when such an episode is out (phones: TeleNovaNative.reminders, the app itself shows the notification)
//   * the running titles outside the app: "Continue watching" on the Android TV home screen, and a long press on the
//     app's icon on a phone (TeleNovaNative.shelf)
//   * the app's own menu as a row in Settings > App instead of a button floating over the page (html[data-app-row])
// Every part is asked of the app by its presence: an older app, or a browser, simply does not have it.
(function () {
  'use strict';
  const G = typeof self !== 'undefined' ? self : globalThis;
  const SITE = 'https://bennymat93.github.io/TeleNova/web/';
  const T = {
    he: {ak_share: 'שיתוף', ak_today: 'היום', ak_tomorrow: 'מחר', ak_days: 'בעוד %s ימים',
         ak_none: 'אין כרגע פרקים קרובים', ak_none_txt: 'הוסיפו סדרות למועדפים, והפרק הבא של כל אחת יופיע כאן עם התאריך שלו.', ak_see_tv: 'לסדרות', ak_se: 'עונה %s, פרק %s',
         ak_rem: 'תזכורת לפרק חדש', ak_rem_txt: 'התראה בטלפון ביום שיוצא פרק חדש בסדרות שבמועדפים ובסדרות שאתם באמצע.', ak_rem_no: 'ההתראות חסומות לאפליקציה. אפשר לאשר אותן בהגדרות הטלפון, תחת BN Stream.',
         ak_rem_on: 'התזכורות פועלות', ak_rem_ask: 'לקבל תזכורת כשיוצא פרק חדש?', ak_rem_yes: 'כן, להזכיר', ak_out: 'פרק חדש יצא: %s',
         ak_app: 'תפריט האפליקציה', ak_app_txt: 'קבצים, רענון, גרסה ועוד.', ak_open: 'פתיחה', ak_shelf_tv: 'המשך צפייה במסך הבית של הטלוויזיה', ak_shelf_ph: 'המשך צפייה בלחיצה ארוכה על סמל האפליקציה',
         ak_shelf_txt: 'הסרטים והסדרות שבאמצע מופיעים גם מחוץ לאפליקציה. מי שמשתמש במכשיר יכול לראות אותם.', ak_on: 'פועל', ak_off: 'כבוי'},
    en: {ak_share: 'Share', ak_today: 'Today', ak_tomorrow: 'Tomorrow', ak_days: 'In %s days',
         ak_none: 'No upcoming episodes right now', ak_none_txt: 'Add series to Favourites and the next episode of each one appears here with its date.', ak_see_tv: 'Series', ak_se: 'Season %s, episode %s',
         ak_rem: 'New episode reminder', ak_rem_txt: 'A notification on the phone on the day a new episode is out, for favourite series and those you are watching.', ak_rem_no: 'Notifications are blocked for this app. Allow them in the phone settings, under BN Stream.',
         ak_rem_on: 'Reminders are on', ak_rem_ask: 'Get a reminder when a new episode is out?', ak_rem_yes: 'Remind me', ak_out: 'New episode out: %s',
         ak_app: 'App menu', ak_app_txt: 'Files, refresh, version and more.', ak_open: 'Open', ak_shelf_tv: 'Continue watching on the TV home screen', ak_shelf_ph: 'Continue watching from the app icon (long press)',
         ak_shelf_txt: 'The titles you are in the middle of also appear outside the app. Anyone using this device can see them.', ak_on: 'On', ak_off: 'Off'},
    ru: {ak_share: 'Поделиться', ak_today: 'Сегодня', ak_tomorrow: 'Завтра', ak_days: 'Через %s дн.',
         ak_none: 'Ближайших серий пока нет', ak_none_txt: 'Добавьте сериалы в избранное, и следующая серия каждого появится здесь с датой.', ak_see_tv: 'К сериалам', ak_se: 'Сезон %s, серия %s',
         ak_rem: 'Напоминание о новой серии', ak_rem_txt: 'Уведомление на телефоне в день выхода новой серии: избранные сериалы и те, что вы смотрите.', ak_rem_no: 'Уведомления для приложения запрещены. Разрешите их в настройках телефона, раздел BN Stream.',
         ak_rem_on: 'Напоминания включены', ak_rem_ask: 'Напоминать о выходе новой серии?', ak_rem_yes: 'Напоминать', ak_out: 'Вышла новая серия: %s',
         ak_app: 'Меню приложения', ak_app_txt: 'Файлы, обновление, версия и другое.', ak_open: 'Открыть', ak_shelf_tv: 'Продолжить просмотр на главном экране ТВ', ak_shelf_ph: 'Продолжить просмотр с иконки приложения',
         ak_shelf_txt: 'Недосмотренное видно и вне приложения. Его увидит каждый, кто пользуется устройством.', ak_on: 'Вкл', ak_off: 'Выкл'},
  };

  // ---------------------------------------------------------------- the plain logic (tested in t_appkit.js)
  const fill = (s, a) => { let i = 0; return String(s).replace(/%s/g, () => String(a[i++])); };
  const pad = (n) => String(n).padStart(2, '0');
  const dayOf = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const shareUrl = (type, id) => (/^(movie|tv)$/.test(type) && /^\d+$/.test(String(id)) ? SITE + '#/title/' + type + '/' + id : '');
  // the series worth asking about: favourites first, then the ones watched lately; each once
  function seriesIds(favs, history, now, max) {
    const out = [], add = (id) => { if (/^\d+$/.test(String(id)) && out.indexOf(String(id)) < 0) out.push(String(id)); };
    (Array.isArray(favs) ? favs : []).forEach((f) => { if (f && f.kind === 'series') add(f.id); });
    (Array.isArray(history) ? history : []).forEach((h) => {
      const m = h && /^tv:(\d+)(:|$)/.exec(String(h.key)), ts = Number(h && h.ts) || 0;
      if (m && now / 1000 - ts < 90 * 86400) add(m[1]);
    });
    return out.slice(0, max || 40);
  }
  // when an episode can be watched here: air_date is the day in the series' own country. A series of the Americas airs in the
  // evening there = the next morning here; any other one the same evening. A local time, so a trip or summer time is right.
  const WEST = ['US', 'CA', 'MX', 'BR', 'AR', 'CO', 'CL'];
  function outAt(date, countries) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(date || ''));
    if (!m) return 0;
    const west = (countries || []).some((c) => WEST.indexOf(c) >= 0);
    return new Date(+m[1], +m[2] - 1, +m[3] + (west ? 1 : 0), west ? 10 : 20, 0, 0).getTime();
  }
  // a TMDb answer about a series -> its next episode, or null
  function nextOf(d) {
    const e = d && d.next_episode_to_air;
    if (!e || !d.id) return null;
    const at = outAt(e.air_date, d.origin_country);
    if (!at) return null;
    return {id: String(d.id), title: String(d.name || d.original_name || ''), s: Number(e.season_number) || 0, e: Number(e.episode_number) || 0, name: String(e.name || ''), at, poster: String(d.poster_path || '')};
  }
  const daysTo = (at, now) => { const a = new Date(at), b = new Date(now); return Math.round((new Date(a.getFullYear(), a.getMonth(), a.getDate()) - new Date(b.getFullYear(), b.getMonth(), b.getDate())) / 86400000); };
  // what the app keeps: only times still ahead, the nearest first
  const reminders = (list, now, say) => list.filter((x) => x.at > now).sort((a, b) => a.at - b.at).slice(0, 30)
    .map((x) => ({id: 'ep-' + x.id + '-' + x.s + '-' + x.e, title: x.title, body: say(x), at: x.at, hash: '#/title/tv/' + x.id}));
  // the running titles, for the home screen / the app's icon: films and series only, with a public picture address
  function shelfItems(cont) {
    return (Array.isArray(cont) ? cont : []).map((c) => {
      const h = c.entry || {}, m = /^(movie|tv):(\d+)(?::(\d+):(\d+))?$/.exec(String(h.key || ''));
      if (!m) return null;
      const th = String(h.thumb || '');
      return {id: m[1] + ':' + m[2], type: m[1], title: String(h.label || '').slice(0, 120), s: Number(m[3]) || 0, e: Number(m[4]) || 0,
              poster: /^https:\/\/image\.tmdb\.org\//.test(th) ? th : '', t: Math.floor(c.t) || 0, d: Math.floor(c.d) || 0, at: Math.floor((Number(h.ts) || 0) * 1000), hash: '#/title/' + m[1] + '/' + m[2]};
    }).filter((x) => x && x.title).slice(0, 8);
  }
  const API = {fill, dayOf, shareUrl, seriesIds, outAt, nextOf, daysTo, reminders, shelfItems, T};
  if (typeof module !== 'undefined' && module.exports) { module.exports = API; return; }

  // ---------------------------------------------------------------- the page
  const TN = G.TN;
  if (!TN || !TN.registerPage) return;
  TN.i18n.add(T);
  const t = (k) => TN.t(k), nat = () => G.TeleNovaNative || null;
  const quiet = (p) => { try { if (p && p.catch) p.catch(() => {}); } catch (e) { /* an old app */ } };
  const isTv = () => TN.shell() === 'tv';
  const EP = (x) => fill(t('ak_se'), [x.s, x.e]);

  // ---- share
  function share(type, id, title) {
    const url = shareUrl(type, id), n = nat();
    if (!url) return Promise.resolve(false);
    const copy = () => { TN.copy(url); return Promise.resolve(true); };      // (says so itself)
    if (n && typeof n.share === 'function') return Promise.resolve(n.share({title: String(title || ''), url})).then((r) => (r === false ? copy() : true), copy);
    if (navigator.share) return navigator.share({title: String(title || ''), url}).then(() => true, (e) => (e && e.name === 'AbortError' ? false : copy()));
    return copy();
  }
  TN.addTitleAction((acts, info) => {
    if (isTv() || !shareUrl(info.type, info.id)) return;         // a TV has nobody to share with
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'btn ghost'; b.setAttribute('data-share', '');
    b.innerHTML = TN.icon('share') + '<span>' + TN.esc(t('ak_share')) + '</span>';
    b.onclick = () => share(info.type, info.id, info.title);
    acts.append(b);
  });

  // ---- a light tap under the finger
  const tap = (kind) => { const n = nat(); if (n && typeof n.haptic === 'function' && TN.input() === 'touch') { try { quiet(n.haptic(kind)); } catch (e) { /* no motor */ } } };
  document.addEventListener('click', (e) => {
    const el = e.target && e.target.closest ? e.target.closest('#tabs .tab,.seg button,.favbtn,input[type="checkbox"].switch') : null;
    if (el) tap('tick');
  }, {capture: true, passive: true});
  TN.on('longpress', () => tap('press'));

  // ---- the next episodes
  const KEY = 'ak_next';
  let running = null;
  const user = () => { try { return String(TN.store.current()); } catch (e) { return ''; } };
  const wanted = () => seriesIds(TN.store.favs(), TN.store.history(), Date.now(), 40);
  // -> [{id, title, s, e, name, at, poster}] by date. Kept 12 hours; series that were added are asked for by themselves.
  function upcoming(force) {
    if (running) return running;
    if (!TN.hasTmdbKey()) return Promise.resolve([]);
    const now = Date.now(), lang = TN.lang(), ids = wanted();
    let c = TN.get(KEY, null);
    if (force || !c || typeof c !== 'object' || c.lang !== lang || !c.by) c = {lang, by: {}};
    const by = {}, ask = [];
    ids.forEach((id) => { const x = c.by[id]; if (x && now - x.t < 12 * 3600000 && !(x.n && x.n.at < now)) by[id] = x; else ask.push(id); });
    const one = () => {
      const id = ask.shift();
      if (!id) return Promise.resolve();
      return TN.tmdb('/tv/' + id).then((d) => { by[id] = {t: now, n: nextOf(d)}; }, () => { if (c.by[id]) by[id] = c.by[id]; }).then(one);
    };
    running = Promise.all([one(), one(), one()]).then(() => {
      running = null;
      try { TN.put(KEY, {lang, by}); } catch (e) { /* a full storage: asked again next time */ }
      return ids.map((id) => by[id] && by[id].n).filter((x) => x && daysTo(x.at, now) >= 0).sort((a, b) => a.at - b.at);
    }, (e) => { running = null; throw e; });
    return running;
  }
  function when(at) {
    const n = daysTo(at, Date.now()), d = new Date(at);
    const day = d.toLocaleDateString(TN.locale(), {weekday: 'long', day: 'numeric', month: 'long'});
    return (n <= 0 ? t('ak_today') : n === 1 ? t('ak_tomorrow') : n < 7 ? fill(t('ak_days'), [n]) : '') + (n < 7 ? ' · ' : '') + day;
  }
  TN.registerPage('upcoming', async (arg, ctx) => {
    TN.page('upcoming', t('m_upcoming'));
    const view = TN.view();
    if (!TN.hasTmdbKey()) { TN.state(null, {kind: 'need-key'}); return; }
    const row = remindRow();
    if (row) { const p = document.createElement('div'); p.className = 'panel settings ak-rem'; p.append(row); view.append(p); }
    const sk = TN.skeleton(6, 'row');
    let list;
    try { list = await upcoming(false); } catch (e) { list = null; }
    if (!ctx.current()) return;
    sk.remove();
    if (!list) { TN.state(null, {kind: 'error'}); return; }
    if (!list.length) { TN.state(null, {kind: 'empty', title: t('ak_none'), text: t('ak_none_txt'), action: {label: t('ak_see_tv'), href: '#/tv'}}); return; }
    const box = document.createElement('div');
    box.className = 'hlist ak-next';
    list.forEach((x, i) => {
      const a = document.createElement('a');
      a.className = 'hrow'; a.href = '#/title/tv/' + x.id; a.setAttribute('data-key', 'up:' + x.id);
      if (!i) a.setAttribute('data-autofocus', '');
      a.innerHTML = '<span class="himg"></span><span class="htxt"><b dir="auto">' + TN.esc(x.title) + '</b><span>' + TN.bdi([EP(x), x.name]) + '</span><span class="ak-when">' + TN.esc(when(x.at)) + '</span></span>';
      if (x.poster) TN.paint(a.firstChild, TN.tmdbImg(x.poster, 'auto'));
      box.append(a);
    });
    view.append(box);
    if (get('ak_remind')) remindSend(list);
  });

  // ---- the reminders. The app keeps the list and shows them by itself, also when it is closed
  const get = (k) => TN.get(k, 0) === 1;
  const remApi = () => { const n = nat(), r = n && n.reminders; return r && r.v >= 1 && !isTv() ? r : null; };
  let remState = '';                                   // granted | denied | ask | none ('' = not asked yet)
  function remindSend(list) {
    const r = remApi();
    if (r) quiet(r.set(reminders(list, Date.now(), (x) => fill(t('ak_out'), [EP(x)]))));
  }
  const remindSync = () => (get('ak_remind') && remApi() ? upcoming(false).then(remindSend, () => {}) : Promise.resolve());
  async function remindOn() {
    const r = remApi();
    if (!r) return false;
    const ok = await Promise.resolve(r.ask()).catch(() => false);
    remState = ok ? 'granted' : 'denied';
    TN.put('ak_remind', ok ? 1 : 0);
    TN.toast(t(ok ? 'ak_rem_on' : 'ak_rem_no'), {kind: ok ? 'ok' : 'error'});
    if (ok) remindSync();
    return !!ok;
  }
  function remindOff() { TN.put('ak_remind', 0); const r = remApi(); if (r) quiet(r.set([])); }
  function setRow(label, help, ctl) {                  // (the shape of app.js setRow)
    const d = document.createElement('div');
    d.className = 'setrow';
    d.innerHTML = '<div class="lab"><b>' + TN.esc(label) + '</b><small dir="auto">' + TN.esc(help) + '</small></div><div class="ctl short"></div>';
    d.lastChild.append(ctl);
    return d;
  }
  function sw(on, label, run) {
    const i = document.createElement('input');
    i.type = 'checkbox'; i.className = 'switch'; i.setAttribute('role', 'switch'); i.checked = on; i.setAttribute('aria-label', label);
    i.onchange = () => run(i);
    return i;
  }
  function remindRow() {
    if (!remApi() || remState === 'none') return null;
    return setRow(t('ak_rem'), t('ak_rem_txt'), sw(get('ak_remind') && remState !== 'denied', t('ak_rem'), async (i) => {
      if (!i.checked) { remindOff(); return; }
      i.disabled = true;
      i.checked = await remindOn();
      i.disabled = false;
    }));
  }
  // asked once, right after a series was added to Favourites: the moment the question makes sense
  TN.on('favs', (it) => {
    if (it && it.kind === 'series') setTimeout(remindSync, 1500);
    if (!it || it.kind !== 'series' || !remApi() || remState === 'none' || get('ak_remind') || get('ak_rem_asked') || !TN.store.isFav('series', it.id)) return;
    TN.put('ak_rem_asked', 1);
    setTimeout(() => TN.toast(t('ak_rem_ask'), {ms: 9000, action: {label: t('ak_rem_yes'), onClick: () => { remindOn(); }}}), 4500);
  });

  // ---- the running titles outside the app
  const isCar = () => { try { return /^(car|automotive)/.test(String(nat().device.type || '')); } catch (e) { return false; } };
  const shelfApi = () => { const n = nat(), s = n && n.shelf; return s && s.v >= 1 && !isCar() ? s : null; };      // (a car's launcher has neither place)
  const shelfOn = () => TN.get('ak_shelf', 1) !== 0;
  let shelfLast = '';
  function shelfSync() {
    const s = shelfApi(), C = G.ShellCore;
    if (!s || !C || !C.continueWatching) return;
    let list = [];
    try { list = shelfOn() ? shelfItems(C.continueWatching(TN.store.history(), 12)) : []; } catch (e) { return; }
    list.forEach((x) => {
      x.sub = x.type === 'tv' && x.e ? EP(x) : '';
      let art = '';                                    // the title's own poster; the entry's picture may be a frame of the episode
      try { art = String(TN.store.art(x.type === 'movie' ? 'movie' : 'series', x.id.split(':')[1]) || ''); } catch (e) { /* none kept */ }
      if (/^https:\/\/image\.tmdb\.org\//.test(art)) x.poster = art;
    });
    const key = user() + JSON.stringify(list);
    if (key === shelfLast) return;
    shelfLast = key;
    try { quiet(s.set(list)); } catch (e) { /* an old app */ }
  }

  // ---- Settings > App: the app's own menu, and the two switches (called by app.js when it draws the page)
  const menuApi = () => { const n = nat(); return n && typeof n.menu === 'function' ? () => n.menu() : G.TNShell && typeof G.TNShell.menu === 'function' ? () => G.TNShell.menu() : null; };
  function settingsRows() {
    const out = [], open = menuApi(), s = shelfApi(), r = remindRow();
    if (open) {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'btn'; b.textContent = t('ak_open'); b.setAttribute('aria-label', t('ak_app')); b.setAttribute('data-app-menu', '');
      b.onclick = () => { quiet(open()); };
      out.push(setRow(t('ak_app'), t('ak_app_txt'), b));
    }
    if (r) out.push(r);
    if (s) {
      const name = t(isTv() ? 'ak_shelf_tv' : 'ak_shelf_ph');
      out.push(setRow(name, t('ak_shelf_txt'), sw(shelfOn(), name, (i) => { TN.put('ak_shelf', i.checked ? 1 : 0); shelfSync(); })));
    }
    return out;
  }
  if (menuApi()) {
    document.documentElement.setAttribute('data-app-row', '');          // apps.css hides the floating button of the Android app
    const n = nat();
    if (n && typeof n.menuRow === 'function') { try { quiet(n.menuRow()); } catch (e) { /* an old app keeps its button */ } }
  }

  // ---- when
  { const r = remApi(); if (r && r.state) Promise.resolve(r.state()).then((v) => { remState = String(v || ''); if (remState !== 'granted' && get('ak_remind') && remState !== 'ask') TN.put('ak_remind', 0); remindSync(); }, () => {}); }
  shelfSync();
  let timer = null;
  const later = () => { clearTimeout(timer); timer = setTimeout(shelfSync, 1500); };
  TN.on('route', later);
  document.addEventListener('visibilitychange', () => { if (document.hidden) { clearTimeout(timer); shelfSync(); } else remindSync(); });

  G.TNAppKit = Object.assign(API, {share, upcoming, settingsRows, remindSync, shelfSync});
})();
