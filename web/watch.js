'use strict';
// 6.7.0: "Where to watch" - everything in one place, all legal.
//   PLAY  free official broadcaster live streams (channels_il.json), official YouTube of verified channels,
//         Internet Archive items whose licenseurl is Public Domain / Creative Commons (or a curated PD collection)
//   APP   paid services and free apps (Plex, Pluto, Tubi) ONLY when TMDB lists them for Israel; the broadcasters' own
//         free web VOD; Partner TV+, yes, HOT, Cellcom. An APP row never reaches our player.
//         6.7.5 (owner rule R3 - nothing leaves the app): inside the app shells an APP row opens the service's own
//         web player in the shell's in-app "official player" overlay; on the plain web site it is an information row
//         ("available on X") that says why it does not play here. Never a new window, a new tab or another app.
//   INFO  provider data (JustWatch via TMDB) with the attribution TMDB's terms ask for.
// Never: DRM, private APIs (Pluto boot, Partner / yes / HOT / mako internals), the helper Worker as a geo proxy,
// unofficial re-uploads, password fields. Every data field with verified:false is ignored (watch_services.json).
// Settings (synced, twins.js): paid_on, free_on, paid_hint ("netflix:tv;prime:phone"), watchlist_x.
(function (root) {
  const FREE_DEFAULT = 'official_live,yt_official,archive';
  const PD_COLLECTIONS = Object.freeze([]);       // curated public-domain collections: none confirmed yet (= Kodi ia.CURATED_PD)
  const DAY = 24 * 3600 * 1000, MAX_CALLS = 5;

  // ---- Internet Archive: PD / CC only
  function isOpenLicense(u) {
    const s = String([].concat(u || '')[0] || '').trim().toLowerCase();
    return /^https?:\/\/(www\.)?creativecommons\.org\/(publicdomain\/(zero|mark)\/|licenses\/)/.test(s);
  }
  function archiveKeep(doc, collection) {
    if (!doc) return false;
    if (isOpenLicense(doc.licenseurl)) return true;
    const cols = [].concat(doc.collection || [], collection || []);
    return cols.some((c) => PD_COLLECTIONS.includes(String(c)));
  }

  // ---- ranking: play (live, YouTube, Archive) < app < info. Rows without a badge are legacy = play, order kept.
  const SUB = {live: 0, yt: 0.3, archive: 0.6};
  function rankOf(r) {
    if (!r) return 0;
    if (r.kind === 'app' || r.badge === 'app') return 1;
    if (r.badge === 'info') return 2;
    return r.badge && r.badge in SUB ? SUB[r.badge] : 0;
  }
  function rankRows(rows) {
    return rows.map((r, i) => [r, i]).sort((a, b) => rankOf(a[0]) - rankOf(b[0]) || a[1] - b[1]).map((x) => x[0]);
  }
  const isApp = (r) => !!r && r.kind === 'app';

  // ---- verified fields only
  const ok = (f, k) => !!(f && f.verified === true && f[k] != null && f[k] !== '');
  function webOf(svc, title) {
    if (svc && ok(svc.search, 'url') && title && /^https:\/\//.test(svc.search.url)) return svc.search.url.replace('%s', encodeURIComponent(title));
    return svc && /^https:\/\//.test(svc.web || '') ? svc.web : '';
  }
  // the links to try, in order. env = {intents: shell flag, os: 'android'|'ios'|'other', tv: bool}
  function appLinks(svc, title, env) {
    env = env || {};
    const out = [];
    const and = env.tv ? (svc && svc.androidtv) : (svc && svc.android);
    if (env.os === 'android' && env.intents === true && ok(and, 'pkg')) {
      const w = webOf(svc, title);
      out.push({kind: 'intent', url: `intent://${w ? w.replace(/^https:\/\//, '') : ''}#Intent;scheme=https;package=${and.pkg};` +
        (w ? `S.browser_fallback_url=${encodeURIComponent(w)};` : '') + 'end'});
    }
    const w = webOf(svc, title);
    if (w) out.push({kind: 'web', url: w});
    if (env.os === 'android' && ok(and, 'pkg')) out.push({kind: 'store', url: 'https://play.google.com/store/apps/details?id=' + encodeURIComponent(and.pkg)});
    if (env.os === 'ios' && svc && ok(svc.ios, 'id')) out.push({kind: 'store', url: 'https://apps.apple.com/app/id' + encodeURIComponent(String(svc.ios.id))});
    return out;
  }
  function envNow() {
    const w = typeof window === 'object' ? window : {};
    const ua = (w.navigator && w.navigator.userAgent) || '';
    const sh = w.TNShell || {};
    // 23/12: an iPad's Safari says "Macintosh" with no "Mobile" since iPadOS 13 (the App Store link was missing there)
    const ipad = /Macintosh/.test(ua) && Number(w.navigator && w.navigator.maxTouchPoints) > 1;
    return {intents: sh.intents === true, os: /Android/i.test(ua) ? 'android' : /iPhone|iPad|Macintosh.*Mobile/i.test(ua) || ipad ? 'ios' : 'other',
      tv: /\bTV\b|AFT|BRAVIA|GoogleTV/i.test(ua)};
  }
  // the shell's in-app overlay for a service's own web player (iOS / Mac: TeleNovaNative.official, Android: the
  // {op: 'official'} message of MainActivity) -> a function, or null on the plain web site
  function officialBridge(w) {
    w = w || (typeof window === 'object' ? window : {});
    const n = w.TeleNovaNative, sh = w.TNShell, a = w.TNAndroid;
    if (n && typeof n.official === 'function') return (o) => n.official(o);
    if (sh && typeof sh.official === 'function') return (o) => sh.official(o);
    if (sh && sh.android === true && a && typeof a.postMessage === 'function') {
      return (o) => a.postMessage(JSON.stringify({op: 'official', url: o.url, title: o.title, service: o.service}));
    }
    return null;
  }
  // the https page of a service that the overlay would show ('' = none)
  function officialUrl(svc, title, env) {
    const l = appLinks(svc, title, env || envNow()).find((x) => x.kind === 'web');
    return l && /^https:\/\//.test(l.url) ? l.url : '';
  }
  // openApp(svc, title, env, opener): with an `opener` (tests, a caller with its own way) the first link is handed to
  // it as before. Without one nothing leaves the app (R3): 'official' = shown in the shell's overlay, 'info' = the
  // plain web site, where the caller shows "available on X"; false = the service has no usable address.
  function openApp(svc, title, env, opener, win) {
    if (opener) {
      const l = appLinks(svc, title, env || envNow())[0];
      if (!l) return false;
      opener(l.url);
      return l.kind;
    }
    const url = officialUrl(svc, title, env);
    if (!url && !appLinks(svc, title, env || envNow()).length) return false;
    const br = url ? officialBridge(win) : null;
    if (!br) return 'info';
    try { br({url, title: String(title || (svc && svc.name) || ''), service: String((svc && svc.key) || '')}); } catch (e) { return 'info'; }
    return 'official';
  }

  // ---- settings
  const csv = (s) => new Set(String(s || '').split(',').map((x) => x.trim()).filter(Boolean));
  function parseHint(s) {
    const o = {};
    for (const p of String(s || '').split(';')) { const [k, v] = p.split(':').map((x) => (x || '').trim()); if (k && v) o[k] = v; }
    return o;
  }
  const formatHint = (o) => Object.keys(o || {}).filter((k) => o[k]).sort().map((k) => k + ':' + o[k]).join(';');

  // ---- providers (TMDB / JustWatch). Match by verified-filled tmdb id, else by name.
  const norm = (s) => String(s || '').toLowerCase().replace(/\+/g, 'plus').replace(/[^a-z0-9]+/g, ''); // same as Kodi watchsvc.norm
  function matchProviders(res, data, region) {
    const r = ((res && res.results) || {})[region || 'IL'];
    if (!r) return [];
    const listed = [].concat(r.flatrate || [], r.free || [], r.ads || []);
    const out = [];
    for (const group of ['paid', 'free_app']) {
      for (const svc of (data && data[group]) || []) {
        const hit = listed.some((p) => (svc.tmdb != null && p.provider_id === svc.tmdb) || [svc.name].concat(svc.names || []).some((n) => norm(n) && norm(n) === norm(p.provider_name)));
        if (hit && !out.some((s) => s.key === svc.key)) out.push(Object.assign({group}, svc));
      }
    }
    return out;
  }
  // at most MAX_CALLS calls in parallel, cached 24 h per id, none without a key or with nothing enabled
  async function providersFor(items, o) {
    const {tmdb, cache, now = Date.now(), hasKey, paidOn, freeOn} = o;
    const out = new Map();
    if (!hasKey || (!csv(paidOn).size && !csv(freeOn).size)) return out;
    const todo = [];
    for (const it of items) {
      const k = it.type + ':' + it.id, c = cache.get(k);
      if (c && now - c.t < DAY) out.set(k, c.v); else if (todo.length < MAX_CALLS) todo.push(it);
    }
    await Promise.all(todo.map(async (it) => {
      const k = it.type + ':' + it.id;
      try { const v = await tmdb(`/${it.type === 'tv' ? 'tv' : 'movie'}/${it.id}/watch/providers`); cache.set(k, {t: now, v}); out.set(k, v); } catch (e) { /* none */ }
    }));
    return out;
  }
  // enabled = the viewer's switches; a free app counts only when free_on lists it
  function enabledServices(found, paidOn, freeOn) {
    const p = csv(paidOn), f = csv(freeOn);
    return found.filter((s) => (s.group === 'paid' ? p.has(s.key) : f.has(s.key)));
  }
  const availNew = (before, after) => after.filter((k) => !(before || []).includes(k));

  // ---- watchlist across services (synced as one JSON text)
  function wlParse(s) { try { const a = JSON.parse(s || '[]'); return Array.isArray(a) ? a.filter((e) => e && e.id && e.type) : []; } catch (e) { return []; } }
  const wlHas = (l, type, id) => l.some((e) => e.type === type && String(e.id) === String(id));
  function wlToggle(l, e) {
    if (wlHas(l, e.type, e.id)) return l.filter((x) => !(x.type === e.type && String(x.id) === String(e.id)));
    return [{type: e.type, id: String(e.id), title: e.title || '', poster: e.poster || '', prov: e.prov || [], t: e.t || 0}].concat(l).slice(0, 300);
  }

  // ---- broadcasters: catch-up actions per programme (official YouTube, broadcaster site, Partner TV+ app)
  const bcOf = (data, chKey) => ((data && data.bc_vod) || []).find((b) => (b.channels || []).includes(chKey)) || null;
  function bcSite(data, chKey, title) {
    const b = bcOf(data, chKey);
    if (!b) return '';
    if (b.verified === true && b.search && title) return b.search.replace('%s', encodeURIComponent(title));
    return /^https:\/\//.test(b.web || '') ? b.web : '';
  }
  function catchupActions(data, chKey, title) {
    const acts = [], b = bcOf(data, chKey);
    const yt = b && ((data.yt_official || []).find((y) => y.key === b.key));
    if (yt && ok(yt, 'channel')) acts.push({kind: 'yt', channel: yt.channel, q: title});
    const site = bcSite(data, chKey, title);
    if (site) acts.push({kind: 'site', url: site});
    const partner = ((data && data.il_app_only) || []).find((s) => s.key === 'partner');
    if (partner) acts.push({kind: 'app', svc: partner});
    return acts;
  }
  // the Israeli channels group: PLAY only for channels with their own free stream in channels_il.json
  function ilLineup(data, channels) {
    const by = new Map((channels || []).map((c) => [c.key, c]));
    const play = [];
    for (const e of (data && data.il_lineup) || []) {
      const c = by.get(e.ch);
      if (c && ((c.urls && c.urls.length) || (c.mako && c.mako.length)) && !c.kodi_only) play.push({kind: 'play', badge: 'live', ch: c.key, label: c.name_he || c.name});
    }
    const apps = ((data && data.il_app_only) || []).map((s) => ({kind: 'app', badge: 'app', svc: s, label: s.name}));
    return play.concat(apps);
  }

  const api = {FREE_DEFAULT, PD_COLLECTIONS, MAX_CALLS, isOpenLicense, archiveKeep, rankOf, rankRows, isApp, appLinks, openApp, officialBridge, officialUrl, envNow, webOf,
    parseHint, formatHint, matchProviders, providersFor, enabledServices, availNew, wlParse, wlHas, wlToggle, bcSite, catchupActions, ilLineup};
  if (typeof module === 'object' && module.exports) { module.exports = api; return; }
  const TN = root.TN;
  if (!TN) return;

  // ================================================================ browser part
  TN.i18n.add({
    he: {w_title: 'איפה לצפות', w_attr: 'נתוני זמינות: JustWatch דרך TMDB', w_open: 'פתיחה ב-%s', w_bcsite: '↗ באתר השדרן',
      w_watchlist: 'רשימת צפייה משותפת', w_wl_add: '+ לרשימת הצפייה', w_wl_del: '✓ ברשימת הצפייה', w_avail_new: 'חדש: זמין עכשיו ב-%s',
      w_none: 'לא רשום בישראל באף שירות שבחרת', w_il: 'ערוצי ישראל (כמו ב-Partner TV+)', w_paid: 'שירותים בתשלום שיש לי', w_free: 'מקורות חינמיים',
      w_f_live: 'שידורים חיים רשמיים', w_f_yt: 'YouTube רשמי', w_f_ia: 'Internet Archive (נחלת הכלל / CC)', w_bc: 'צפייה באתרי השדרנים',
      w_nokey: 'צריך מפתח TMDB כדי לדעת איפה כל כותר זמין', w_hint: 'רק השירותים הרשמיים; שום דבר לא נפתח מחוץ לאפליקציה, והסיסמאות נשארות אצל השירותים', w_empty: 'הרשימה ריקה',
      w_tv: 'טלוויזיה', w_phone: 'טלפון', w_where: 'איפה פותחים',
      w_avail: 'זמין ב-%s', w_info_why: '%s מתנגן רק באפליקציה או באתר הרשמיים שלו, ולכן לא נפתח מתוך BN Stream בדפדפן. באפליקציית BN Stream הוא נפתח בתוך האפליקציה.'},
    en: {w_title: 'Where to watch', w_attr: 'Availability data: JustWatch via TMDB', w_open: 'Open in %s', w_bcsite: '↗ On the broadcaster\'s site',
      w_watchlist: 'Watchlist across services', w_wl_add: '+ Watchlist', w_wl_del: '✓ On the watchlist', w_avail_new: 'New: now on %s',
      w_none: 'Not listed in Israel on any service you chose', w_il: 'Israeli channels (as on Partner TV+)', w_paid: 'Paid services I have', w_free: 'Free sources',
      w_f_live: 'Official live broadcasts', w_f_yt: 'Official YouTube', w_f_ia: 'Internet Archive (public domain / CC)', w_bc: 'Watch on the broadcasters\' sites',
      w_nokey: 'A TMDB key is needed to know where each title is available', w_hint: 'Official services only; nothing opens outside the app, and passwords stay with the services', w_empty: 'The list is empty',
      w_tv: 'TV', w_phone: 'Phone', w_where: 'Open on',
      w_avail: 'Available on %s', w_info_why: '%s plays only in its own official app or site, so it does not open from BN Stream in a browser. In the BN Stream app it opens inside the app.'},
    ru: {w_title: 'Где смотреть', w_attr: 'Данные о доступности: JustWatch через TMDB', w_open: 'Открыть в %s', w_bcsite: '↗ На сайте вещателя',
      w_watchlist: 'Общий список просмотра', w_wl_add: '+ В список', w_wl_del: '✓ В списке', w_avail_new: 'Новое: теперь в %s',
      w_none: 'В Израиле нет ни в одном выбранном сервисе', w_il: 'Каналы Израиля (как в Partner TV+)', w_paid: 'Мои платные сервисы', w_free: 'Бесплатные источники',
      w_f_live: 'Официальные прямые эфиры', w_f_yt: 'Официальный YouTube', w_f_ia: 'Internet Archive (общественное достояние / CC)', w_bc: 'Смотреть на сайтах вещателей',
      w_nokey: 'Нужен ключ TMDB, чтобы знать, где доступен каждый фильм', w_hint: 'Только официальные сервисы; ничего не открывается вне приложения, пароли остаются у сервисов', w_empty: 'Список пуст',
      w_tv: 'ТВ', w_phone: 'Телефон', w_where: 'Где открывать',
      w_avail: 'Доступно в %s', w_info_why: '%s воспроизводится только в своём официальном приложении или на сайте, поэтому из BN Stream в браузере не открывается. В приложении BN Stream он открывается внутри приложения.'},
  });
  const t = TN.t, esc = TN.esc, S = TN.settings;
  let dataP = null;
  const data = () => (dataP = dataP || fetch('data/watch_services.json').then((r) => r.json()).catch((e) => { dataP = null; throw e; }));
  const cache = {
    get: (k) => (TN.get('watch_prov', {})[k] || null),
    set(k, v) { const all = TN.get('watch_prov', {}); all[k] = v; const keys = Object.keys(all); if (keys.length > 200) delete all[keys[0]]; TN.put('watch_prov', all); },
  };
  const paidOn = () => S.get('paid_on', ''), freeOn = () => S.get('free_on', FREE_DEFAULT);
  const wl = () => wlParse(S.get('watchlist_x', '[]'));
  const svcName = (s) => s.name;
  const sayInfo = (name) => { if (typeof TN.toast === 'function') TN.toast(t('w_info_why', name), {ms: 9000}); };
  // R3: opens in the shell's own overlay, or (plain web) tells where the title is - never a tab, a window or another app
  function openHere(svc, title) {
    const how = openApp(svc, title);
    if (how !== 'official') sayInfo(svcName(svc));
    return how;
  }
  // a site that is not one of the data file's services (a broadcaster's VOD page, a free library): same rule
  function openSite(url, name, key) {
    const br = /^https:\/\//.test(url || '') ? officialBridge() : null;
    if (br) { try { br({url, title: String(name || ''), service: String(key || '')}); return 'official'; } catch (e) { /* the line below */ } }
    sayInfo(name);
    return 'info';
  }
  const inShell = () => !!officialBridge();
  function appButton(svc, title) {
    const b = TN.button('btn ghost' + (inShell() ? '' : ' w-info'), t(inShell() ? 'w_open' : 'w_avail', svcName(svc)), () => openHere(svc, title));
    if (!inShell()) b.title = t('w_info_why', svcName(svc));
    return b;
  }
  function attribution(el) { el.insertAdjacentHTML('beforeend', `<p class="hint w-attr">${esc(t('w_attr'))}</p>`); }

  // the title page: watchlist toggle + "where to watch" (APP rows only; nothing here reaches the player or leaves the app)
  TN.addTitleAction(async (acts, info) => {
    if (!info || !info.id) return;
    const type = info.type === 'tv' ? 'tv' : 'movie';
    const wb = TN.button('btn ghost', t(wlHas(wl(), type, info.id) ? 'w_wl_del' : 'w_wl_add'), () => {
      const l = wlToggle(wl(), {type, id: info.id, title: info.title, poster: info.poster, prov: (box.dataset.prov || '').split(',').filter(Boolean), t: Date.now()});
      S.set('watchlist_x', JSON.stringify(l));
      wb.textContent = t(wlHas(l, type, info.id) ? 'w_wl_del' : 'w_wl_add');
    });
    acts.append(wb);
    const box = document.createElement('div');
    box.className = 'w-box';
    acts.after(box);
    if (!TN.hasTmdbKey || !TN.hasTmdbKey()) return;
    let d; try { d = await data(); } catch (e) { return; }
    const res = await providersFor([{type, id: info.id}], {tmdb: TN.tmdb, cache, hasKey: true, paidOn: paidOn(), freeOn: freeOn()});
    const v = res.get(type + ':' + info.id);
    if (!v) return;
    const found = enabledServices(matchProviders(v, d, 'IL'), paidOn(), freeOn());
    const keys = found.map((s) => s.key);
    box.dataset.prov = keys.join(',');
    const seen = TN.get('watch_seen', {}), k = type + ':' + info.id;
    const fresh = seen[k] ? availNew(seen[k], keys) : [];
    seen[k] = keys; TN.put('watch_seen', seen);
    box.insertAdjacentHTML('beforeend', `<h3>${esc(t('w_title'))}</h3>`);
    if (fresh.length) box.insertAdjacentHTML('beforeend', `<p class="tag w-pill">${esc(t('w_avail_new', found.filter((s) => fresh.includes(s.key)).map(svcName).join(', ')))}</p>`);
    const row = document.createElement('div'); row.className = 'links w-chips';
    for (const s of found) row.append(appButton(s, info.title));
    if (!found.length) box.insertAdjacentHTML('beforeend', `<p class="hint">${esc(t('w_none'))}</p>`);
    box.append(row);
    attribution(box);
  });

  // the page #/watch: switches, watchlist, Israeli channels, broadcasters' sites
  async function render(arg, ctx) {
    TN.page('watch', t('w_title'));
    const view = TN.view();
    let d; try { d = await data(); } catch (e) { d = {}; }
    if (!ctx.current()) return;
    view.insertAdjacentHTML('beforeend', `<p class="hint">${esc(t('w_hint'))}</p>`);
    if (!TN.hasTmdbKey || !TN.hasTmdbKey()) view.insertAdjacentHTML('beforeend', `<p class="msg">${esc(t('w_nokey'))}</p>`);
    const group = (title, keyName, items, def) => {
      const p = document.createElement('div'); p.className = 'panel';
      p.innerHTML = `<h3>${esc(title)}</h3>`;
      const row = document.createElement('div'); row.className = 'links w-chips'; p.append(row);   // .links = wrap + gap (phone/TV)
      for (const [k, label] of items) {
        const on = csv(S.get(keyName, def)).has(k);
        const b = TN.button('btn' + (on ? '' : ' ghost'), (on ? '✓ ' : '') + label, () => {
          const s = csv(S.get(keyName, def)); s.has(k) ? s.delete(k) : s.add(k);
          S.set(keyName, [...s].join(',')); render(arg, ctx);
        });
        b.setAttribute('aria-pressed', String(on));
        row.append(b);
      }
      view.append(p);
    };
    group(t('w_paid'), 'paid_on', (d.paid || []).map((s) => [s.key, s.name]), '');
    // free apps appear as APP switches only - and only after TMDB listed them for Israel on a title
    const listed = new Set(Object.values(TN.get('watch_seen', {})).flat());
    group(t('w_free'), 'free_on', [['official_live', t('w_f_live')], ['yt_official', t('w_f_yt')], ['archive', t('w_f_ia')]]
      .concat((d.free_app || []).filter((s) => listed.has(s.key) || csv(freeOn()).has(s.key)).map((s) => [s.key, s.name])), FREE_DEFAULT);
    // where a paid service opens (single synced string "netflix:tv;prime:phone")
    const hint = parseHint(S.get('paid_hint', ''));
    const hp = document.createElement('div'); hp.className = 'panel'; hp.innerHTML = `<h3>${esc(t('w_where'))}</h3>`;
    const hrow = document.createElement('div'); hrow.className = 'links w-chips'; hp.append(hrow);
    for (const s of (d.paid || []).filter((x) => csv(paidOn()).has(x.key))) {
      for (const where of ['tv', 'phone']) {
        const b = TN.button('btn' + (hint[s.key] === where ? '' : ' ghost'), s.name + ' · ' + t(where === 'tv' ? 'w_tv' : 'w_phone'), () => {
          const h = parseHint(S.get('paid_hint', '')); h[s.key] = h[s.key] === where ? '' : where; S.set('paid_hint', formatHint(h)); render(arg, ctx);
        });
        hrow.append(b);
      }
    }
    if (hrow.children.length) view.append(hp);           // no paid service on: no empty panel
    // watchlist
    const g = TN.section(t('w_watchlist'), wl().length);
    for (const e of wl()) g.append(TN.card(e.poster ? 'https://image.tmdb.org/t/p/w342' + e.poster : '', e.title, (e.prov || []).join(', '), () => TN.go('#/title/' + e.type + '/' + e.id)));
    if (!wl().length) TN.empty(g, t('w_empty'));
    // Israeli channels: free official streams play here, the rest open the operators' apps
    let ch = []; try { ch = await (await fetch('channels_il.json')).json(); } catch (e) {}
    if (!ctx.current()) return;
    const il = document.createElement('div'); il.className = 'panel'; il.innerHTML = `<h3>${esc(t('w_il'))}</h3>`;
    const links = document.createElement('div'); links.className = 'links w-chips';
    for (const r of rankRows(ilLineup(d, ch))) {
      links.append(r.kind === 'app' ? appButton(r.svc, '') : TN.button('btn', '▶ ' + r.label, async () => { const p = await TN.provider('iptv').catch(() => null); if (p) p.openKey(r.ch); }));
    }
    il.append(links); view.append(il);
    const bc = document.createElement('div'); bc.className = 'panel'; bc.innerHTML = `<h3>${esc(t('w_bc'))}</h3>`;
    const bcr = document.createElement('div'); bcr.className = 'links w-chips'; bc.append(bcr);
    for (const b of d.bc_vod || []) bcr.append(TN.button('btn ghost' + (inShell() ? '' : ' w-info'), inShell() ? b.name + ' ' + t('w_bcsite') : t('w_avail', b.name), () => openSite(b.web, b.name, b.key)));
    view.append(bc);
    if (TN.hasTmdbKey && TN.hasTmdbKey()) attribution(view);
  }
  TN.registerPage('watch', render);
  TN.registerProvider('watch', {kinds: ['service'], data, openApp: openHere, openSite, inShell, appLinks, catchupActions: async (chKey, title) => catchupActions(await data(), chKey, title),
    rankRows, isApp, archiveKeep});
})(typeof self === 'object' ? self : this);
