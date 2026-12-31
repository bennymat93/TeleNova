'use strict';
// The viewer's own Stremio add-ons, in one place (window.TNAddons, page #/addons). sources.js asks them for links through here.
//   network   one request for the same address at a time, answers kept as long as the add-on allows, one retry on a busy
//             server, and in the apps their own reader when the browser is not allowed to read the add-on (no CORS)
//   manifest  name, logo and abilities, kept a day and refreshed in the background: a search never waits for it twice
//   health    how fast each add-on answers; one that failed three times in a row rests for a while and slows no search
//   list      on / off, order, remove, check, the add-on's own settings page
// The app brings no add-on and suggests none: the list holds only what the viewer added. An add-on's address may carry the
// viewer's key: it is never shown in full, logged or sent anywhere but to the add-on itself.
(function (G) {
  const DAY = 86400000, MAX_BODY = 8 * 1048576, REST_AFTER = 3, REST_MS = 120000, REST_MAX = 900000;
  const str = (v) => String(v == null ? '' : v);
  // stremio://, .../manifest.json, .../configure -> the add-on's base; https only
  function baseOf(u) {
    const s = str(u).trim().replace(/^stremio:\/\//i, 'https://').replace(/[?#].*$/, '').replace(/\/(?:manifest\.json|configure)(?:\/+)?$/i, '').replace(/\/+$/, '');
    return /^https:\/\/[^\s/]+(\/[^\s]*)?$/i.test(s) ? s : '';
  }
  const hostOf = (b) => { try { return new URL(b).hostname.replace(/^www\./, ''); } catch (e) { return 'addon'; } };
  const httpsUrl = (u) => (/^https:\/\//i.test(str(u)) ? str(u).slice(0, 1000) : '');
  // a manifest -> only what the app uses (null: this is no manifest)
  function slim(j) {
    if (!j || typeof j !== 'object' || Array.isArray(j) || !Array.isArray(j.resources)) return null;
    const res = j.resources.map((x) => (typeof x === 'string' ? x : x && {name: x.name, types: x.types, idPrefixes: x.idPrefixes})).filter(Boolean);
    const h = j.behaviorHints || {};
    return {v: 2, id: str(j.id).slice(0, 120), name: str(j.name).trim().slice(0, 60), version: str(j.version).slice(0, 20), desc: str(j.description).trim().slice(0, 240), logo: httpsUrl(j.logo),
      resources: res, types: Array.isArray(j.types) ? j.types : undefined, idPrefixes: Array.isArray(j.idPrefixes) ? j.idPrefixes : undefined,
      cats: Array.isArray(j.catalogs) ? j.catalogs.length : 0, conf: !!(h.configurable || h.configurationRequired), confReq: !!h.configurationRequired};
  }
  const hasRes = (man, name) => !!man && (man.resources || []).some((r) => (typeof r === 'string' ? r : r.name) === name);
  // how long an answer may be used again: what the add-on says (at most half an hour), else 2 minutes; an empty one 30 s
  function keepMs(j) {
    if (!j || !Array.isArray(j.streams) || !j.streams.length) return 30000;
    const s = Number(j.cacheMaxAge);
    return s > 0 ? Math.min(1800000, s * 1000) : s === 0 ? 0 : 120000;
  }
  // one more answer in an add-on's record {n: failures in a row, ms: its usual time, at, err}
  function noteHealth(h, ok, ms, err, now) {
    const o = Object.assign({n: 0, ms: 0}, h);
    o.at = now;
    if (ok) { o.n = 0; o.err = ''; o.ms = Math.round(o.ms ? o.ms * 0.6 + ms * 0.4 : ms); } else { o.n++; o.err = str(err).slice(0, 40); }
    return o;
  }
  const restLeft = (h, now) => (h && h.n >= REST_AFTER ? Math.max(0, h.at + Math.min(REST_MAX, REST_MS * Math.pow(2, h.n - REST_AFTER)) - now) : 0);
  // the wanted order: the names in `order` first, as listed; the others keep their place after them
  function moved(list, x, by) {
    const l = list.slice(), i = l.indexOf(x), j = i + by;
    if (i < 0 || j < 0 || j >= l.length) return l;
    l.splice(i, 1); l.splice(j, 0, x);
    return l;
  }
  const pure = {baseOf, hostOf, slim, hasRes, keepMs, noteHealth, restLeft, moved};
  if (typeof module === 'object' && module.exports) { module.exports = pure; return; }
  const TN = G.TN;
  if (!TN) return;

  const X = {   // key: [he, en, ru]
    ad_title: ['הרחבות', 'Extensions', 'Расширения'],
    ad_sub: ['כאן מוסיפים ומנהלים את ההרחבות שלך: Stremio ו-Nuvio. האפליקציה מגיעה בלי הרחבות ובלי המלצות.', 'Add and manage your own extensions here: Stremio and Nuvio. The app comes with none and suggests none.', 'Здесь можно добавлять свои расширения и управлять ими: Stremio и Nuvio. В приложении их нет, и оно ничего не рекомендует.'],
    ad_st: ['הרחבות Stremio', 'Stremio add-ons', 'Дополнения Stremio'],
    ad_none: ['עדיין אין כאן הרחבות.', 'No add-ons here yet.', 'Дополнений пока нет.'],
    ad_addr: ['כתובת ההרחבה (manifest.json או stremio://)', 'Add-on address (manifest.json or stremio://)', 'Адрес дополнения (manifest.json или stremio://)'],
    ad_add: ['הוספה', 'Add', 'Добавить'],
    ad_bad: ['זו לא כתובת של הרחבה. צריך כתובת https שמסתיימת ב-manifest.json.', 'This is not an add-on address. It must be an https address that ends in manifest.json.', 'Это не адрес дополнения. Нужен адрес https, который заканчивается на manifest.json.'],
    ad_have: ['ההרחבה הזאת כבר ברשימה.', 'This add-on is already in the list.', 'Это дополнение уже в списке.'],
    ad_reading: ['קורא את ההרחבה...', 'Reading the add-on...', 'Читаю дополнение...'],
    ad_noman: ['ההרחבה לא ענתה, ולכן לא נוספה. בדקו את הכתובת ונסו שוב.', 'The add-on did not answer, so it was not added. Check the address and try again.', 'Дополнение не ответило, поэтому не добавлено. Проверьте адрес и попробуйте снова.'],
    ad_added: ['%s נוספה', '%s was added', '%s: добавлено'],
    ad_confreq: ['ההרחבה הזאת דורשת הגדרה באתר שלה. אחרי ההגדרה, הוסיפו כאן את הכתובת שתקבלו.', 'This add-on must be set up on its own page first. Then add the address you get there.', 'Это дополнение сначала нужно настроить на его странице. Затем добавьте полученный адрес.'],
    ad_links: ['קישורים', 'Links', 'Ссылки'], ad_subs: ['כתוביות', 'Subtitles', 'Субтитры'], ad_cats: ['קטלוג', 'Catalogue', 'Каталог'],
    ad_ms: ['עונה תוך %s שנ\'', 'Answers in %s s', 'Отвечает за %s с'], ad_rest: ['לא ענתה כמה פעמים ברצף, לכן החיפוש מדלג עליה לזמן קצר', 'Failed several times in a row, so searches skip it for a short while', 'Несколько раз подряд не ответило, поэтому поиск ненадолго его пропускает'],
    ad_fail: ['בפעם האחרונה לא ענתה', 'Did not answer last time', 'В последний раз не ответило'], ad_new: ['עוד לא נשאלה', 'Not asked yet', 'Ещё не запрашивалось'],
    ad_check: ['בדיקה', 'Check', 'Проверить'], ad_ok: ['עונה', 'It answers', 'Отвечает'], ad_conf: ['הגדרות', 'Settings', 'Настройки'], ad_rm: ['הסרה', 'Remove', 'Удалить'],
    ad_rm_q: ['להסיר את %s?', 'Remove %s?', 'Удалить %s?'], ad_up: ['למעלה', 'Move up', 'Выше'], ad_down: ['למטה', 'Move down', 'Ниже'], ad_on: ['פעילה', 'On', 'Включено'],
    ad_manage: ['ניהול הרחבות Stremio ו-Nuvio', 'Manage Stremio and Nuvio extensions', 'Управление расширениями Stremio и Nuvio'],
  };
  const pick = (i) => { const o = {}; Object.keys(X).forEach((k) => { o[k] = X[k][i]; }); return o; };
  TN.i18n.add({he: pick(0), en: pick(1), ru: pick(2)});
  const t = TN.t;
  const fail = (code, msg) => { const e = new Error(msg || code); e.code = code; return e; };

  // ------------------------------------------------------------ network
  // the apps' own reader (TeleNovaNative.xfetch, HelperRelay): any public host, any header, no CORS. -> a Response
  const native = () => { const N = G.TeleNovaNative; return N && typeof N.xfetch === 'function' ? N : null; };
  const b64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
  const unb64 = (s) => { const b = atob(s || ''), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; };
  async function nfetch(url, o) {
    o = o || {};
    const N = native();
    if (!N) throw fail('no_native');
    const sig = o.signal;
    if (sig && sig.aborted) throw fail('aborted');
    const ask = N.xfetch({url: str(url), method: o.method || 'GET', headers: o.headers || {}, body: o.body && o.body.length ? b64(o.body) : '', ms: o.ms || 25000, max: o.max || MAX_BODY, redirect: o.redirect === 'manual' ? 'manual' : 'follow'});
    let off = null;
    const r = await (sig ? Promise.race([ask, new Promise((res, rej) => { off = () => rej(fail('aborted')); sig.addEventListener('abort', off, {once: true}); })]) : ask);
    if (off) sig.removeEventListener('abort', off);
    if (!r || r.error) throw fail((r && r.error) || 'net');
    const st = Number(r.status) || 0, u8 = unb64(r.body);
    const h = new Headers();
    Object.keys(r.headers || {}).forEach((k) => { try { h.set(k, str(r.headers[k])); } catch (e) { /* not a header a page may hold */ } });
    const res = new Response(st === 204 || st === 205 || st === 304 || st < 200 ? null : u8, {status: st >= 200 && st <= 599 ? st : 502, headers: h});
    try { Object.defineProperty(res, 'url', {value: str(r.url || url)}); } catch (e) { /* stays '' */ }
    res.tnHeaders = r.headers || {}; res.tnCut = !!r.cut;
    return res;
  }
  const wait = (ms, signal) => new Promise((res, rej) => { const id = setTimeout(res, ms); if (signal) signal.addEventListener('abort', () => { clearTimeout(id); rej(fail('aborted')); }, {once: true}); });
  async function once(url, ms, signal) {
    const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), ms), off = () => ctl.abort();
    if (signal) { if (signal.aborted) ctl.abort(); else signal.addEventListener('abort', off, {once: true}); }
    try {
      let r;
      try { r = await fetch(url, {signal: ctl.signal, credentials: 'omit', referrerPolicy: 'no-referrer'}); } catch (e) {
        if (ctl.signal.aborted || !native()) throw e;
        r = await nfetch(url, {signal: ctl.signal, ms, headers: {accept: 'application/json'}});
      }
      if (!r.ok) throw Object.assign(fail('http_' + r.status, 'HTTP ' + r.status), {status: r.status, after: Number(r.headers.get('retry-after')) || 0});
      const txt = await r.text();
      if (txt.length > MAX_BODY) throw fail('too_large');
      return JSON.parse(txt);
    } catch (e) {
      if (ctl.signal.aborted && !(signal && signal.aborted)) throw fail('timeout', 'timeout');
      throw e;
    } finally { clearTimeout(tm); if (signal) signal.removeEventListener('abort', off); }
  }
  // the same address asked by two parts of the app is one request; it is dropped only when nobody waits for it any more
  const running = new Map();
  function getJson(url, o) {
    o = o || {};
    let job = running.get(url);
    if (!job) {
      const ctl = new AbortController();
      job = {n: 0, ctl};
      job.p = (async () => {
        const ms = o.ms || 25000;
        try { return await once(url, ms, ctl.signal); } catch (e) {
          if (ctl.signal.aborted || !(e.status === 429 || e.status === 502 || e.status === 503 || e.status === 504) || e.after > 3) throw e;
          await wait(e.after ? e.after * 1000 : 600, ctl.signal);
          return once(url, ms, ctl.signal);
        }
      })();
      const end = () => { if (running.get(url) === job) running.delete(url); };
      job.p.then(end, end);
      running.set(url, job);
    }
    job.n++;
    const sig = o.signal, me = job;
    return new Promise((res, rej) => {
      let over = false;
      const leave = () => { if (over) return; over = true; if (--me.n <= 0) { me.ctl.abort(); if (running.get(url) === me) running.delete(url); } rej(fail('aborted', 'aborted')); };
      if (sig) { if (sig.aborted) return leave(); sig.addEventListener('abort', leave, {once: true}); }
      const done = (f) => (v) => { if (over) return; over = true; me.n--; if (sig) sig.removeEventListener('abort', leave); f(v); };
      me.p.then(done(res), done(rej));
    });
  }

  // ------------------------------------------------------------ health
  const HK = 'sources_addon_health';
  const healthAll = () => TN.get(HK, {}) || {};
  function note(base, ok, ms, err) {
    const all = healthAll();
    all[base] = noteHealth(all[base], ok, ms, err, Date.now());
    const ks = Object.keys(all); if (ks.length > 60) ks.sort((a, b) => all[a].at - all[b].at).slice(0, ks.length - 60).forEach((k) => delete all[k]);
    TN.put(HK, all);
  }
  const resting = (base) => restLeft(healthAll()[base], Date.now()) > 0;

  // ------------------------------------------------------------ manifests
  const MK = 'sources_addon_man', mem = new Map(), noMan = new Map();
  function kept(base) {
    if (!mem.has(base)) { const s = (TN.get(MK, {}) || {})[base]; if (s && s.man) mem.set(base, s); }
    return mem.get(base) || null;
  }
  async function readMan(base, signal, ms) {
    const man = slim(await getJson(base + '/manifest.json', {signal, ms: ms || 6000}));
    if (!man) throw fail('no_manifest');
    const v = {at: Date.now(), man}, store = TN.get(MK, {}) || {};
    mem.set(base, v); noMan.delete(base); store[base] = v;
    const ks = Object.keys(store); if (ks.length > 60) ks.sort((a, b) => store[a].at - store[b].at).slice(0, ks.length - 60).forEach((k) => delete store[k]);
    TN.put(MK, store);
    return man;
  }
  // the kept one at once (an old one is refreshed behind the search); null when it cannot be read: asked as before
  async function manifest(base, signal) {
    const k = kept(base);
    if (k) {
      if ((Date.now() - k.at > DAY || k.man.v !== 2) && !(noMan.get(base) > Date.now())) { noMan.set(base, Date.now() + 600000); readMan(base).catch(() => null); }
      return k.man;
    }
    if (noMan.get(base) > Date.now()) return null;
    try { return await readMan(base, signal); } catch (e) { if (!(signal && signal.aborted)) noMan.set(base, Date.now() + 60000); return null; }
  }
  // the add-on's own name; two add-ons of one name (two set-ups of the same one) are told apart by their number
  function name(base) {
    const own = (b) => { const k = kept(b); return (k && k.man && k.man.name) || hostOf(b); };
    const n = own(base), same = all().filter((b) => own(b) === n);
    return same.length > 1 && same.indexOf(base) > 0 ? n + ' ' + (same.indexOf(base) + 1) : n;
  }

  // ------------------------------------------------------------ links
  const answers = new Map();
  // -> the add-on's own answer {streams: [...]}. fresh = "search again": neither the kept answer nor the rest counts
  async function streams(base, kind, id, o) {
    o = o || {};
    const url = `${base}/stream/${kind}/${encodeURIComponent(id)}.json`, a = answers.get(url);
    if (!o.fresh && a && a.till > Date.now()) return a.j;
    if (!o.fresh && resting(base)) { const e = fail('SKIP_ADDON_REST', 'addon_rest'); throw e; }
    const t0 = Date.now();
    try {
      const j = await getJson(url, {signal: o.signal, ms: 25000});
      note(base, true, Date.now() - t0);
      const ms = keepMs(j);
      if (ms) { answers.delete(url); answers.set(url, {till: Date.now() + ms, j}); if (answers.size > 80) answers.delete(answers.keys().next().value); }
      return j;
    } catch (e) {
      // 404 = "I have nothing for this title" for many add-ons: an answer, not a fault
      if (e && e.status === 404) { note(base, true, Date.now() - t0); return {streams: []}; }
      if (!(o.signal && o.signal.aborted) && !(typeof navigator !== 'undefined' && navigator.onLine === false)) note(base, false, 0, (e && e.code) || (e && e.name));
      throw e;
    }
  }

  // ------------------------------------------------------------ the list: sources_addons (own + My sources), sources_addons_off
  const OFF = 'sources_addons_off';
  function all() {
    const seen = new Set(), out = [];
    const add = (u) => { const b = baseOf(u); if (b && !seen.has(b.toLowerCase())) { seen.add(b.toLowerCase()); out.push(b); } };
    [].concat(TN.get('sources_addons', []) || []).forEach(add);
    [].concat(TN.get('mysrc', []) || []).forEach((s) => { if (s && s.type === 'stremio' && s.on !== false) add(s.url); });
    return out;
  }
  const offSet = () => new Set([].concat(TN.get(OFF, []) || []).map(String));
  const isOn = (b) => !offSet().has(b);
  function setOn(b, on) { const s = offSet(); if (on) s.delete(b); else s.add(b); const have = all(); TN.put(OFF, Array.from(s).filter((x) => have.includes(x))); if (on) forgive(b); changed(); }
  function forgive(b) { const h = healthAll(); if (h[b]) { delete h[b]; TN.put(HK, h); } noMan.delete(b); }
  function changed() { try { if (TN.emit) TN.emit('sources'); } catch (e) { /* nobody listens */ } }
  function setOrder(l) { TN.put('sources_addons', l); changed(); }
  // removed from both lists: one that also stands in My sources came back with the next search
  async function remove(b) {
    const low = b.toLowerCase();
    TN.put('sources_addons', [].concat(TN.get('sources_addons', []) || []).filter((u) => baseOf(u).toLowerCase() !== low));
    const twin = (s) => s && s.type === 'stremio' && baseOf(s.url).toLowerCase() === low;
    if ([].concat(TN.get('mysrc', []) || []).some(twin)) {
      const M = await Promise.resolve(TN.provider('mysrc')).catch(() => null);
      if (M && M.deleteEntry && M.list) M.list().filter(twin).forEach((s) => M.deleteEntry(s.id));
      else TN.put('mysrc', [].concat(TN.get('mysrc', []) || []).filter((s) => !twin(s)));
    }
    const off = offSet(); off.delete(b); TN.put(OFF, Array.from(off));
    forgive(b);
    const man = TN.get(MK, {}) || {}; if (man[b]) { delete man[b]; TN.put(MK, man); } mem.delete(b);
    changed();
  }
  // an address the viewer gives -> read first, then added. -> {ok, base, man} | {ok: false, why}
  async function add(input) {
    const b = baseOf(input);
    // a list of Nuvio plugins given in this box (its address, a GitHub page, owner/repo) goes to the Nuvio list
    const asNuvio = async (why) => {
      const N = await Promise.resolve(TN.provider('nuvio')).catch(() => null), r = N && N.add ? await N.add(input).catch(() => null) : null;
      if (r && r.ok) { if (N.redraw) N.redraw(); return {ok: true, nuvio: true, name: r.name}; }
      return {ok: false, why: r && r.why === '' ? '' : why, base: b};
    };
    if (!b) return /^(?:https?:\/\/|[\w.-]+\/)[^\s]+$/i.test(str(input).trim()) ? asNuvio('bad') : {ok: false, why: 'bad'};
    if (all().some((x) => x.toLowerCase() === b.toLowerCase())) return {ok: false, why: 'have', base: b};
    let man = null;
    try { man = await readMan(b, null, 15000); } catch (e) { return (e && e.code === 'no_manifest') || /^https:\/\/(www\.)?github\.com\//i.test(b) ? asNuvio('noman') : {ok: false, why: 'noman', base: b}; }
    if (man.confReq) return {ok: false, why: 'confreq', base: b, man};
    const S = await Promise.resolve(TN.provider('sources')).catch(() => null);
    if (S && S.setAddons) { if (S.setAddons(all().concat(b)) === false) return {ok: false, why: 'full', base: b}; } else TN.put('sources_addons', all().concat(b));
    changed();
    return {ok: true, base: b, man};
  }

  // ------------------------------------------------------------ the panel (Settings, Services, #/addons)
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  function style() {
    if (document.getElementById('ad_style')) return;
    const s = el('style'); s.id = 'ad_style';
    s.textContent = '.ad_list{display:grid;gap:10px;margin:8px 0}.ad_it{display:grid;grid-template-columns:44px 1fr auto;gap:4px 12px;align-items:center;padding:12px;border-radius:12px;background:var(--panel2)}' +
      '.ad_it.off .ad_logo,.ad_it.off .ad_tx{opacity:.55}.ad_logo{width:44px;height:44px;border-radius:10px;object-fit:contain;background:var(--panel);display:grid;place-items:center;font-weight:700}' +
      '.ad_tx{min-width:0}.ad_tx b{display:block;overflow-wrap:anywhere}.ad_tx small{display:block;color:var(--muted);overflow-wrap:anywhere;font-size:13px;line-height:1.4}.ad_tx small.bad{color:var(--danger)}[dir=rtl] .ad_tx b,[dir=rtl] .ad_tx small{text-align:right}' +
      '.ad_tg{display:flex;gap:6px;flex-wrap:wrap;margin-top:4px}.ad_tg span{font-size:12px;padding:1px 8px;border-radius:99px;border:1px solid var(--muted);color:var(--muted)}' +
      '.ad_sw{display:flex;align-items:center;justify-content:center;min-width:44px;min-height:44px;cursor:pointer}.ad_sw input{width:24px;height:24px}' +
      '.ad_act{grid-column:1/-1;display:flex;gap:8px;flex-wrap:wrap}.ad_act .btn{min-height:44px}.ad_f{display:flex;gap:8px;flex-wrap:wrap}.ad_f input{flex:1 1 220px;min-width:0;min-height:44px;background:var(--panel);color:var(--text);border:1px solid var(--muted);border-radius:10px;padding:9px 14px;font:inherit}' +
      'html.tv .ad_tx small,html.tv .ad_tg span{font-size:max(1.05rem,12px)}.ad_page{max-width:980px;margin:0 auto}';
    document.head.append(s);
  }
  // one line of a list (the Nuvio list uses it too): o = {title, logo, sub: [text | [text, bad]], tags, on, onToggle, acts: [[label, fn, quiet]]}
  function item(o) {
    const c = el('div', 'ad_it' + (o.on ? '' : ' off'));
    const mono = () => el('div', 'ad_logo', (o.title.trim().charAt(0) || '?').toUpperCase());
    let pic = mono();
    if (o.logo) { const im = el('img', 'ad_logo'); im.alt = ''; im.loading = 'lazy'; im.referrerPolicy = 'no-referrer'; im.onerror = () => im.replaceWith(mono()); im.src = o.logo; pic = im; }
    pic.setAttribute('aria-hidden', 'true');
    const tx = el('div', 'ad_tx'), nm = el('b', '', o.title); nm.dir = 'auto'; tx.append(nm);
    o.sub.filter(Boolean).forEach((x) => { const sm = el('small', Array.isArray(x) && x[1] ? 'bad' : '', Array.isArray(x) ? x[0] : x); sm.dir = 'auto'; tx.append(sm); });
    if (o.tags && o.tags.length) { const g = el('div', 'ad_tg'); o.tags.forEach((x) => g.append(el('span', '', x))); tx.append(g); }
    const sw = el('label', 'ad_sw'), cb = el('input'); cb.type = 'checkbox'; cb.checked = !!o.on; cb.setAttribute('aria-label', o.title + ': ' + t('ad_on')); cb.onchange = () => o.onToggle(cb.checked);
    if (o.locked) cb.disabled = true;
    sw.append(cb);
    c.append(pic, tx, sw);
    if (o.acts && o.acts.length) { const a = el('div', 'ad_act'); o.acts.forEach((x) => { const b = TN.button('btn ghost', x[0], x[1]); if (x[2]) b.setAttribute('aria-label', x[2]); a.append(b); }); c.append(a); }
    return c;
  }
  function healthLine(b) {
    const h = healthAll()[b];
    if (!h) return t('ad_new');
    if (restLeft(h, Date.now())) return [t('ad_rest'), true];
    return h.n ? [t('ad_fail'), true] : t('ad_ms', (Math.max(100, h.ms) / 1000).toFixed(1));
  }
  const ask = (title) => (typeof TN.confirm === 'function' ? Promise.resolve(TN.confirm({title})) : Promise.resolve(true));
  // onChange: the caller's own redraw (counts). The list draws itself again after every action and keeps the focus
  let redraw = null;                                                          // the list on the screen, drawn again when the Nuvio box added to it
  function panel(box, onChange) {
    if (!box) return;
    style();
    const list = el('div', 'ad_list'), msg = el('p', 'hint'), f = el('form', 'ad_f'), inp = el('input'), go = el('button', 'btn', t('ad_add'));
    msg.setAttribute('role', 'status');
    inp.type = 'text'; inp.inputMode = 'url'; inp.dir = 'ltr'; inp.placeholder = 'https://.../manifest.json'; inp.setAttribute('aria-label', t('ad_addr')); inp.autocapitalize = 'off'; inp.autocomplete = 'off'; inp.spellcheck = false;
    go.type = 'submit';
    f.append(inp, go);
    const draw = redraw = (focus) => {
      if (!box.isConnected && list.childNodes.length) return;
      const l = all();
      list.replaceChildren();
      if (!l.length) list.append(el('p', 'hint', t('ad_none')));
      l.forEach((b, i) => {
        const k = kept(b), man = k && k.man, on = isOn(b), n = name(b);
        const acts = [[t('ad_check'), async () => {
          msg.textContent = n + ': ' + t('ad_reading');
          const t0 = Date.now();
          try { await readMan(b, null, 15000); forgive(b); note(b, true, Date.now() - t0); msg.textContent = n + ': ' + t('ad_ok'); } catch (e) { note(b, false, 0, e && e.code); msg.textContent = n + ': ' + t('ad_fail'); }
          if (box.isConnected) draw(i);
        }]];
        if (man && man.conf) acts.push([t('ad_conf'), () => { const w = G.open(b + '/configure', '_blank', 'noopener,noreferrer'); if (w) w.opener = null; }]);
        if (i > 0) acts.push(['↑', () => { setOrder(moved(l, b, -1)); draw(i - 1); }, n + ': ' + t('ad_up')]);
        if (i < l.length - 1) acts.push(['↓', () => { setOrder(moved(l, b, 1)); draw(i + 1); }, n + ': ' + t('ad_down')]);
        acts.push([t('ad_rm'), async () => { if (await ask(t('ad_rm_q', n))) { await remove(b); draw(); if (onChange) onChange(); } }]);
        list.append(item({title: n, logo: man && man.logo, on, onToggle: (v) => { setOn(b, v); draw(i); if (onChange) onChange(); },
          sub: [hostOf(b) + (man && man.version ? ' · ' + man.version : ''), man && man.desc, healthLine(b)],
          tags: man ? [hasRes(man, 'stream') ? t('ad_links') : '', hasRes(man, 'subtitles') ? t('ad_subs') : '', man.cats ? t('ad_cats') : ''].filter(Boolean) : [], acts}));
      });
      if (focus != null) { const x = list.children[Math.min(focus, list.children.length - 1)], cb = x && x.querySelector('input,button'); if (cb) cb.focus({preventScroll: true}); }
      // the names of add-ons whose manifest was never read (added by an older version) arrive a moment later
      l.filter((b) => !kept(b)).slice(0, 12).forEach((b) => manifest(b).then((m) => { if (m && box.isConnected && !box.contains(document.activeElement)) draw(); }));
    };
    f.onsubmit = async (e) => {
      e.preventDefault();
      if (go.disabled) return;
      go.disabled = true; msg.textContent = t('ad_reading');
      const r = await add(inp.value).catch(() => ({ok: false, why: 'noman'}));
      go.disabled = false;
      msg.textContent = r.ok ? t('ad_added', r.nuvio ? r.name : name(r.base)) : !r.why || r.why === 'full' ? '' : t(['ad', r.why].join('_'));
      if (r.ok) { inp.value = ''; draw(); if (onChange) onChange(); }
    };
    box.replaceChildren(list, f, msg);
    draw();
  }
  TN.registerPage('addons', async () => {
    style();
    TN.page('addons', t('ad_title'));
    const w = el('div', 'ad_page'), p1 = el('section', 'panel'), b1 = el('div'), p2 = el('section', 'panel');
    p1.append(el('h2', '', t('ad_st')), b1);
    w.append(el('h1', '', t('ad_title')), el('p', 'hint', t('ad_sub')), p1, p2);
    TN.view().append(w);
    panel(b1);
    const N = await Promise.resolve(TN.provider('nuvio')).catch(() => null);
    if (N && N.panel && p2.isConnected) N.panel(p2); else p2.remove();
  }, {title: t('ad_title')});

  G.TNAddons = Object.assign({manifest, streams, getJson, native, nfetch, all, list: () => all().filter(isOn), isOn, setOn, remove, add, name, resting, forgive, panel, item, style, readMan, redraw: () => { if (redraw) redraw(); }}, pure);
  TN.registerProvider('addons', Object.assign({kinds: ['service']}, G.TNAddons));
})(typeof self !== 'undefined' ? self : globalThis);
