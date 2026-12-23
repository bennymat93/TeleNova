'use strict';
// 11.4.4 remote log (docs/REMOTE_LOG.md): every key the page receives (physical remote, phone remote app, keyboard),
// what happened with it (focus moved / action taken), plus the Android app's native journal (RemoteJournal.java, every
// key / motion event with its route) merged by time, with automatic warnings that name the likely cause.
// Settings > Device check row > "Remote log" (#/remotelog): view, Clear, Send (PC server /remotelog, share sheet, file,
// copy), Save as a file. 23/12: logsync.js (TNLogSync) saves the file and keeps the owner's copy (Settings > Log sync).
// Privacy: never a typed character - a printable key in a text box is kept as "char" with no code / keyCode.
//
//   self.TNRemoteLog = {
//     list() -> [entry]  (page ring, oldest first)    clear()     record(entry)     analyze(entries) -> [warn]
//     merge(page, native) -> [entry] by time          text(entries, head?) -> string  native() -> Promise<[entry]>
//     send(why) -> 1 (async: PC server, else share sheet / navigator.share, else copy)
//   }
(function (G) {
  if (G.TNRemoteLog) { if (typeof module !== 'undefined' && module.exports) module.exports = G.TNRemoteLog; return; }
  const KEY = 'bn_remotelog', MAX = 300, WARN_GAP = 5 * 60000, STUCK = 5;
  const env = {now: () => Date.now(), store: null};
  const ARROWS = {ArrowUp: 1, ArrowDown: 1, ArrowLeft: 1, ArrowRight: 1, Up: 1, Down: 1, Left: 1, Right: 1};
  let ring = null, saveT = 0, stuck = 0;
  const lastWarn = {};

  function store() {
    if (env.store) return env.store;
    try { return G.localStorage || null; } catch (e) { return null; }
  }
  function load() {
    if (ring) return ring;
    ring = [];
    try { const s = store(); const v = s && JSON.parse(s.getItem(KEY) || '[]'); if (Array.isArray(v)) ring = v.slice(-MAX); } catch (e) { ring = []; }
    return ring;
  }
  function save(now) {
    const s = store();
    if (!s) return;
    const w = () => { saveT = 0; try { s.setItem(KEY, JSON.stringify(load())); } catch (e) { /* full: memory keeps it */ } };
    if (now || !G.setTimeout) return w();
    if (!saveT) saveT = G.setTimeout(w, 600);
  }
  function record(e) {
    const r = load();
    r.push(Object.assign({t: env.now()}, e));
    while (r.length > MAX) r.shift();
    save(false);
    return e;
  }
  function list() { return load().slice(); }
  function clear() {
    ring = []; stuck = 0; for (const k in lastWarn) delete lastWarn[k];
    save(true);
    try { if (G.TNShell && G.TNShell.remoteLogClear) G.TNShell.remoteLogClear(); } catch (e) { /* no app */ }
  }

  function warn(code, msg, cause, extra) {
    const t = env.now();
    if (lastWarn[code] && t - lastWarn[code] < WARN_GAP) return null;
    lastWarn[code] = t;
    const w = record(Object.assign({type: 'warn', code, msg, cause}, extra || {}));
    try { if (G.TNLogSync && G.TNLogSync.note) G.TNLogSync.note('remote'); } catch (e) { /* never a fault */ }   // 23/12: the owner's copy follows
    return w;
  }

  // a short, text-free description of an element: tag#id.class (no value, no text)
  function desc(el) {
    if (!el || !el.tagName) return 'none';
    let s = String(el.tagName).toLowerCase();
    if (el.id) s += '#' + String(el.id).slice(0, 30);
    const c = typeof el.className === 'string' ? el.className.trim().split(/\s+/).slice(0, 3).join('.') : '';
    if (c) s += '.' + c.slice(0, 50);
    if (el.type && s.indexOf('input') === 0) s += '[' + el.type + ']';
    return s;
  }
  function editable(el) {
    if (!el || !el.tagName) return false;
    const tag = el.tagName;
    return tag === 'TEXTAREA' || !!el.isContentEditable || (tag === 'INPUT' && !/^(checkbox|radio|button|submit|reset|range|file|color)$/.test(el.type || 'text'));
  }

  // the page's view of one keydown (pure: tests call it with plain objects)
  function keyEntry(e, ctx) {
    const tgt = e.target || null;
    // 11.12.0: a digit / letter pressed outside a text box was kept with its key, code and keyCode. The profile / owner
    // PIN pad (users_ui.js) takes the remote's digit keys on a BUTTON, so a PIN stood in this log (localStorage, sent to
    // the PC server / shared). Every printable character is "char" now, wherever it was pressed (a space only in a box).
    const typed = typeof e.key === 'string' && /^.$/u.test(e.key) && (e.key !== ' ' || editable(tgt));
    return {type: 'key', key: typed ? 'char' : String(e.key || ''), code: typed ? '' : String(e.code || ''), keyCode: typed ? 0 : (e.keyCode || 0),
      repeat: !!e.repeat, via: ctx.via, target: desc(tgt), remoteNav: ctx.remoteNav, shell: ctx.shell, route: ctx.route || ''};
  }
  // after the page handled it: moved / action; the focus-stuck warning
  function settle(entry, before, after, prevented, routeAfter) {
    entry.moved = before !== after;
    entry.action = !!prevented || (routeAfter != null && routeAfter !== entry.route);
    if (!entry.moved) entry.active = desc(after);
    if (ARROWS[entry.key] && !entry.repeat) {
      stuck = entry.moved || entry.action ? 0 : stuck + 1;
      if (stuck >= STUCK) {
        warn('focus_stuck', stuck + ' arrow presses, focus did not move (stays on ' + desc(after) + ')',
          entry.remoteNav ? 'the focused element keeps the arrows (a text box / frame / player) or no focusable item in that direction'
            : 'remote navigation is off on this page (remoteNav=false): arrows act like a computer browser - a TV not detected as TV / pointer used');
      }
    }
    save(false);
  }

  function shellName() {
    const S = G.TNShell;
    if (S && S.android) return 'android';
    // 23/12: the iOS / Mac apps register 'telenova' and 'tnRemote' (WebViewController / MacWebController.swift); 'tn' never
    // existed, so every log from the Apple apps said 'web'
    const H = G.webkit && G.webkit.messageHandlers;
    if (H && (H.telenova || H.tnRemote)) return 'apple';
    return S ? 'app' : 'web';
  }
  function navOn() {
    try { if (G.TN && typeof G.TN.remoteNav === 'function') return !!G.TN.remoteNav(); } catch (e) { /* not yet */ }
    try { return G.document.documentElement.classList.contains('dpad'); } catch (e) { return false; }
  }

  // the analysis of a merged log (pure): warnings the page can only see with both sides
  function analyze(all) {
    const out = all.filter((x) => x && x.type === 'warn');
    const nat = all.filter((x) => x.src === 'app' && x.type === 'key' && x.action === 'down' && x.repeat === 0 && /^(19|20|21|22|23|66|280|281|282|283)$/.test(String(x.code)));
    const page = all.filter((x) => x.src !== 'app' && x.type === 'key');
    // 23/12: the page keeps 300 entries and the app 500: an app key older than the page's oldest entry has nothing to
    // be compared with (it was counted as lost: a false page_missed on a box whose keys all arrived)
    const pageAny = all.filter((x) => x.src !== 'app' && x.type !== 'warn');
    const since = pageAny.length ? Math.min.apply(null, pageAny.map((x) => x.t || 0)) - 1500 : -Infinity;
    if (nat.length >= 5) {
      const toPage = nat.filter((n) => n.route === 'pageFirst' || n.route === 'sysnav->page' || (n.route === 'activity' && n.player === 'page'))
        .filter((n, i, a) => !a.some((m, j) => j < i && m.code === n.code && Math.abs(m.t - n.t) < 60));   // one press seen at two stages
      const lost = toPage.filter((n) => n.t >= since && !page.some((p) => Math.abs(p.t - n.t) < 1500));
      if (lost.length >= 5) out.push({t: lost[lost.length - 1].t, type: 'warn', code: 'page_missed', src: 'analysis',
        msg: lost.length + ' keys passed by the app to the page never arrived as a page keydown',
        cause: 'the WebView did not have the focus, the page was still loading, or an embedded frame / player took the keys'});
    }
    return out;
  }

  // 23/12: one short table per key (what the app got, where it sent it, what the page got, whether the focus moved):
  // readable in one photo of the TV, where a box has no app to send the whole log with
  const GROUPS = [['Up', [19, 280], ['ArrowUp', 'Up']], ['Down', [20, 281], ['ArrowDown', 'Down']], ['Left', [21, 282], ['ArrowLeft', 'Left']],
    ['Right', [22, 283], ['ArrowRight', 'Right']], ['OK', [23, 66, 160], ['Enter']], ['Back', [4, 111], ['GoBack', 'BrowserBack', 'Escape']],
    ['Play/Pause', [85, 126, 127], ['MediaPlayPause', 'MediaPlay', 'MediaPause']], ['FF/RW', [90, 89], ['MediaFastForward', 'MediaRewind']]];
  function summary(all) {
    const nat = all.filter((x) => x.src === 'app' && x.type === 'key' && x.action === 'down' && x.repeat === 0)
      .filter((n, i, a) => !a.some((m, j) => j < i && m.code === n.code && Math.abs(m.t - n.t) < 60));
    const page = all.filter((x) => x.src !== 'app' && x.type === 'key' && !x.repeat);
    const rows = [];
    for (const g of GROUPS) {
      const a = nat.filter((n) => g[1].indexOf(Number(n.code)) >= 0), p = page.filter((x) => g[2].indexOf(x.key) >= 0);
      if (!a.length && !p.length) continue;
      const routes = {};
      for (const n of all.filter((x) => x.src === 'app' && x.type === 'key' && x.action === 'down' && x.repeat === 0 && g[1].indexOf(Number(x.code)) >= 0)) routes[n.route] = (routes[n.route] || 0) + 1;
      rows.push(g[0] + ': app ' + a.length + ' | page ' + p.length + ' | moved ' + p.filter((x) => x.moved).length + ' | action ' + p.filter((x) => x.action).length +
        ' | ' + Object.keys(routes).map((r) => r + ' ' + routes[r]).join(', '));
    }
    const s = all.filter((x) => x.src === 'app' && x.type === 'session').pop();
    let c = null;
    try { c = s && (typeof s.ctx === 'string' ? JSON.parse(s.ctx) : s.ctx); } catch (e) { c = null; }
    if (c) rows.unshift('Device: ' + [c.model, 'Android ' + c.android, 'app ' + c.app, c.profile && c.profile.cls, 'ime ' + c.imeShown, 'okFirst ' + c.okFirst,
      'focus ' + c.focus, 'webFocus ' + c.webFocus, 'player ' + c.player].filter(Boolean).join(' | '));
    const last = page.filter((x) => g0(x.key)).pop();
    if (last) rows.push('Last arrow: ' + last.key + ' on ' + (last.route || '#/') + ' at ' + (last.active || last.target || '') + ' | remoteNav ' + last.remoteNav + ' | via ' + last.via);
    return rows;
  }
  function g0(k) { return !!ARROWS[k]; }

  function merge(page, native) {
    const a = (page || []).map((x) => Object.assign({src: 'page'}, x));
    const b = (native || []).map((x) => Object.assign({src: 'app'}, x));
    return a.concat(b).sort((x, y) => (x.t || 0) - (y.t || 0));
  }

  function iso(t) { try { return new Date(t).toISOString().replace('T', ' ').slice(0, 23); } catch (e) { return String(t); } }
  function text(entries, head) {
    const lines = [];
    if (head) lines.push(head);
    const w = analyze(entries);
    const sm = summary(entries);
    if (sm.length) { lines.push('== SUMMARY =='); for (const x of sm) lines.push(x); lines.push(''); }
    if (w.length) { lines.push('== WARNINGS =='); for (const x of w) lines.push(iso(x.t) + ' ' + x.code + ': ' + x.msg + ' | likely cause: ' + x.cause); lines.push(''); }
    lines.push('== LOG (' + entries.length + ' entries, oldest first) ==');
    for (const x of entries) {
      const o = Object.assign({}, x); delete o.t; delete o.src;
      lines.push(iso(x.t) + ' [' + (x.src || 'page') + '] ' + JSON.stringify(o));
    }
    return lines.join('\n') + '\n';
  }

  // o.noSnap: no session snapshot first (the automatic copy of logsync.js: one snapshot every 10 minutes would fill
  // the app's journal with its own entries)
  function native(o) {
    const S = G.TNShell;
    if (!S || !S.remoteLog) return Promise.resolve([]);
    try { if (S.remoteLogSnap && !(o && o.noSnap)) S.remoteLogSnap('page'); } catch (e) { /* old app */ }
    return Promise.resolve(S.remoteLog()).then((v) => (Array.isArray(v) ? v : typeof v === 'string' ? JSON.parse(v || '[]') : [])).catch(() => []);
  }

  function header() {
    let ver = '', ua = '';
    try { ver = G.WEB_VERSION || ''; ua = String(G.navigator.userAgent || ''); } catch (e) { /* none */ }
    let scr = '';
    try { scr = G.screen.width + 'x' + G.screen.height + ' dpr ' + G.devicePixelRatio + ' html.' + String(G.document.documentElement.className || '').split(/\s+/).filter((c) => /^(dpad|tv|osk_on|touch|pointer)/.test(c)).join('.'); } catch (e) { /* none */ }
    return 'BN Stream remote log | web ' + ver + ' | shell ' + shellName() + ' | remoteNav ' + navOn() + ' | ' + scr + '\nUA: ' + ua;
  }
  async function full(o) {
    const all = merge(list(), await native(o));
    return text(all, header());
  }

  function pcCandidates() {
    const out = [];
    try { const u = G.TN && G.TN.settings && String(G.TN.settings.get('subs_server_url', '') || '').trim(); if (u) out.push(u); } catch (e) { /* none */ }
    if (shellName() === 'web') out.push('http://127.0.0.1:8765');
    return out.map((u) => u.replace(/\/+$/, '')).filter((u, i, a) => a.indexOf(u) === i && /^https?:\/\//i.test(u));
  }
  async function toPc(body, deps) {
    const f = (deps && deps.fetch) || G.fetch;
    for (const u of (deps && deps.pc) || pcCandidates()) {
      try {
        const r = await f(u + '/remotelog', {method: 'POST', credentials: 'omit', headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({text: body, device: shellName() + '_' + (G.navigator && /Android TV|AFT|BRAVIA|SHIELD/i.test(G.navigator.userAgent || '') ? 'tv' : 'dev'),
            app: G.WEB_VERSION || ''})});
        if (r && r.ok) { const j = await r.json().catch(() => ({})); return j.file || 'ok'; }
      } catch (e) { /* next */ }
    }
    return '';
  }
  async function share(body) {
    const S = G.TNShell, L = G.TNLogSync;
    let name = 'remote_log_' + iso(env.now()).replace(/[: ]/g, '-').slice(0, 19) + '.txt';
    try { if (L && L.fileName) name = L.fileName('remote'); } catch (e) { /* the old name */ }   // 23/12: telenova_remote_<device>_<date_time>.txt
    if (S && S.remoteLogShare) { const ok = await S.remoteLogShare(name, body); if (ok) return 'share'; }
    const N = G.navigator;
    try {
      if (N && N.share && G.File) {
        const file = new G.File([body], name, {type: 'text/plain'});
        if (!N.canShare || N.canShare({files: [file]})) { await N.share({files: [file], title: name}); return 'share'; }
      }
      if (N && N.share) { await N.share({title: name, text: body}); return 'share'; }
    } catch (e) { if (e && e.name === 'AbortError') return 'cancel'; }
    return '';
  }
  async function copy(body) {
    try { if (G.TN && G.TN.copy) { await G.TN.copy(body); return true; } } catch (e) { /* next */ }
    try { await G.navigator.clipboard.writeText(body); return true; } catch (e) { return false; }
  }
  function say(msg, kind) { try { G.TN.toast(msg, {kind: kind || 'ok'}); } catch (e) { /* no UI */ } }
  // 23/12: Save as a file (logsync.js: the same way on every device; it says where the file went)
  async function toFile(body) {
    let L = G.TNLogSync;
    if (!L && G.TN && typeof G.TN.load === 'function') { try { await G.TN.load('logsync'); } catch (e) { /* not there */ } L = G.TNLogSync; }
    if (!L || typeof L.save !== 'function') return '';
    try { return await L.save('remote', body); } catch (e) { return ''; }
  }
  // Send: PC server first, else the share sheet, else a file, else copy. Sync answer 1 (the native Diagnostics screen reads it).
  function send(why, how) {
    (async () => {
      record({type: 'note', msg: 'send ' + (why || '') + ' ' + (how || 'auto')});
      const body = await full();
      if (!how || how === 'pc') { const f = await toPc(body); if (f) return say(tt('rl_sent_pc', f)); if (how === 'pc') return say(tt('rl_no_pc'), 'err'); }
      if (!how || how === 'share') { const s = await share(body); if (s) return; }
      if (!how || how === 'file') { if (await toFile(body)) return; }
      if (await copy(body)) say(tt('rl_copied'));
    })().catch(() => {});
    return 1;
  }
  function tt(k, a) { try { return G.TN.t(k, a); } catch (e) { return k; } }

  // ------------------------------------------------------------------ listeners (the page only)
  function attach() {
    const D = G.document;
    if (!D || !G.addEventListener) return;
    G.addEventListener('keydown', (e) => {
      try {
        const via = !e.isTrusted ? 'synthetic' : G.__tnKeyVia && env.now() - G.__tnKeyVia.t < 300 ? G.__tnKeyVia.via : 'dom';
        const before = D.activeElement, route = String(G.location && G.location.hash || '').split('?')[0];
        const ent = record(keyEntry(e, {via, remoteNav: navOn(), shell: shellName(), route}));
        G.setTimeout(() => { try { settle(ent, before, D.activeElement, e.defaultPrevented, String(G.location.hash || '').split('?')[0]); } catch (x) { /* never a fault */ } }, 0);
      } catch (x) { /* the log must never break a key */ }
    }, true);
    G.addEventListener('pagehide', () => save(true));
    G.addEventListener('visibilitychange', () => { if (D.hidden) save(true); });
  }

  // ------------------------------------------------------------------ the page #/remotelog
  function ui() {
    const TN = G.TN;
    if (!TN || !TN.registerPage) return;
    TN.i18n.add({
      he: {rl_title: 'יומן שלט', rl_hint: 'כל לחיצה של שלט פיזי או אפליקציית שלט שהאפליקציה קיבלה, ומה קרה איתה. נשמר במכשיר הזה (300 אחרונות בדף, 500 באפליקציה); עותק עובר רק ל-Google Drive או לטלגרם שלכם כשסנכרון היומנים פועל (הגדרות > האפליקציה). אין כאן טקסט שהוקלד. "שליחה" שולחת לשרת המחשב אם הוגדר, אחרת לשיתוף.',
        rl_send: 'שליחה', rl_save: 'שמירה כקובץ', rl_pc: 'לשרת המחשב', rl_share: 'שיתוף', rl_copy: 'העתקה', rl_clear: 'ניקוי', rl_refresh: 'רענון', rl_warn: 'אזהרות', rl_none: 'אין עדיין אירועים. לחצו כמה מקשים בשלט וחזרו לכאן.',
        rl_sent_pc: 'נשלח למחשב: %s', rl_no_pc: 'שרת המחשב לא ענה', rl_copied: 'היומן הועתק', rl_cleared: 'היומן נוקה', rl_count: '%s אירועים'},
      en: {rl_title: 'Remote log', rl_hint: 'Every press of a physical remote or a remote app the app received, and what happened with it. Kept on this device (last 300 in the page, 500 in the app); a copy goes only to your own Google Drive or Telegram when Log sync is on (Settings > The app). No typed text is kept. "Send" goes to the PC server when set, else to sharing.',
        rl_send: 'Send', rl_save: 'Save as a file', rl_pc: 'To the PC server', rl_share: 'Share', rl_copy: 'Copy', rl_clear: 'Clear', rl_refresh: 'Refresh', rl_warn: 'Warnings', rl_none: 'No events yet. Press a few keys on the remote and come back.',
        rl_sent_pc: 'Sent to the PC: %s', rl_no_pc: 'The PC server did not answer', rl_copied: 'The log was copied', rl_cleared: 'The log was cleared', rl_count: '%s events'},
      ru: {rl_title: 'Журнал пульта', rl_hint: 'Каждое нажатие физического пульта или приложения-пульта, полученное приложением, и что с ним произошло. Хранится на этом устройстве (300 последних на странице, 500 в приложении); копия попадает только в ваш Google Drive или Telegram, когда включена синхронизация журналов (Настройки > Приложение). Набранный текст не сохраняется. «Отправить» - на сервер ПК, если задан, иначе через «Поделиться».',
        rl_send: 'Отправить', rl_save: 'Сохранить в файл', rl_pc: 'На сервер ПК', rl_share: 'Поделиться', rl_copy: 'Копировать', rl_clear: 'Очистить', rl_refresh: 'Обновить', rl_warn: 'Предупреждения', rl_none: 'Событий пока нет. Нажмите несколько кнопок пульта и вернитесь сюда.',
        rl_sent_pc: 'Отправлено на ПК: %s', rl_no_pc: 'Сервер ПК не ответил', rl_copied: 'Журнал скопирован', rl_cleared: 'Журнал очищен', rl_count: 'Событий: %s'}
    });
    const t = (k, a) => TN.t(k, a);
    const el = (tag, cls, txt) => { const e = G.document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
    TN.registerPage('remotelog', () => {
      TN.page('remotelog', t('rl_title'));
      const view = TN.view();
      view.append(el('p', 'hint', t('rl_hint')));
      const acts = el('div', 'fl_acts'), body = el('div');
      acts.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap;margin:12px 0';
      const draw = async () => {
        const all = merge(list(), await native());
        if (!body.isConnected && body.parentNode) return;
        body.textContent = '';
        const sm = summary(all);
        if (sm.length) {
          const box = el('pre', 'panel', sm.join('\n'));
          box.dir = 'ltr'; box.style.cssText = 'white-space:pre-wrap;overflow-wrap:anywhere;font-size:1.05em;line-height:1.5;text-align:left';
          body.append(box);
        }
        const w = analyze(all);
        if (w.length) {
          body.append(el('h2', '', t('rl_warn')));
          const ul = el('ul', 'panel');
          for (const x of w.slice(-20).reverse()) { const li = el('li', '', x.msg + ' - ' + x.cause); li.dir = 'ltr'; ul.append(li); }
          body.append(ul);
        }
        if (!all.length) { body.append(el('p', 'hint', t('rl_none'))); return; }
        body.append(el('p', 'hint', t('rl_count', TN.fmtNum ? TN.fmtNum(all.length) : all.length)));
        const pre = el('pre', 'panel');
        pre.dir = 'ltr'; pre.style.cssText = 'white-space:pre-wrap;overflow-wrap:anywhere;font-size:.8em;max-height:60vh;overflow:auto;text-align:left';
        pre.tabIndex = 0;
        pre.textContent = text(all.slice().reverse().slice(0, 400), '');
        body.append(pre);
      };
      acts.append(TN.button('btn', t('rl_send'), () => send('page')),
        TN.button('btn ghost', t('rl_pc'), () => send('page', 'pc')),
        TN.button('btn ghost', t('rl_share'), () => send('page', 'share')),
        TN.button('btn ghost', t('rl_save'), () => send('page', 'file')),
        TN.button('btn ghost', t('rl_copy'), async () => { if (await copy(await full())) say(t('rl_copied')); }),
        TN.button('btn ghost', t('rl_refresh'), () => draw()),
        TN.button('btn ghost', t('rl_clear'), () => { clear(); say(t('rl_cleared')); draw(); }));
      view.append(acts, body);
      draw();
      try { if (G.TNLogSync && G.TNLogSync.opened) G.TNLogSync.opened('remote'); } catch (e) { /* no copy now */ }
    });
  }

  const api = {list, clear, record, analyze, summary, merge, text, native, send, keyEntry, settle, desc, header, _toPc: toPc,
    _env: env, _reset() { ring = null; stuck = 0; for (const k in lastWarn) delete lastWarn[k]; }, KEY, MAX};
  G.TNRemoteLog = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  try { if (G.document && !(typeof module !== 'undefined' && module.exports)) { attach(); ui(); } } catch (e) { /* the log must never be a fault */ }
})(typeof self !== 'undefined' ? self : typeof globalThis !== 'undefined' ? globalThis : this);
