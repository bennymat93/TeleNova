'use strict';
// TeleNova web (package player): Real-Debrid, as realdebrid.py of the Kodi build does it.
//   sign-in   RD's device flow for open-source apps (public client id X245A4XAIBGVM): the viewer types a short code at
//             real-debrid.com/device; or pastes an API token. Both stay in this browser only (TN.put), are never
//             synced, logged or shown back.
//   links     Torrentio by IMDb id. Two ways, the viewer chooses (settingsPanel):
//             a) "key mode" (as Kodi): Torrentio's RD mode marks the cached torrents and hands back ready links.
//                HONEST NOTE: Torrentio takes the RD key only inside the address PATH (/realdebrid=<key>/stream/...).
//                It is never in a query, never logged here; with the helper Worker configured (and torrentio.strem.fun
//                on its ALLOW_HOSTS) the address travels in the X-TN-Target header to the helper instead of leaving
//                the browser as an address.
//             b) "hash mode": Torrentio is asked without any key (info hashes only); the chosen torrent is added to RD
//                through its REST API (Authorization header), which answers at once when RD has it cached.
//   REST API  api.real-debrid.com is tried from the browser first and through the helper Worker when the browser is
//             refused (helper.js via 'try'). Without either the panel says so.
//   The device flow itself has one unavoidable detail: RD's /device/credentials is a GET that takes the one-time
//   device code as a parameter (that is RD's API, the same call Kodi makes). The code is useless after sign-in.
// Provider 'rd' (kinds: source): sources(req), hasToken(), setToken(t), user(), magnet(url), resolve(row, {say}),
//   deviceStart(), devicePoll(code), signOut(), state(), settingsPanel(el)  <- services.js can call settingsPanel(el)
(function (G) {
  // ---------------------------------------------------------------- pure parts (also tested in node: t_rd_poll.js)
  // 6.7.5: the files of a torrent that are a video. The list follows what the players take now (the compatibility
  // engine plays AVI / TS / M2TS / MPEG / FLV; a WMV is listed so the viewer is told why it does not play, instead
  // of the wrong file of the torrent being picked)
  const VIDEO_RE = /\.(mp4|mkv|m4v|webm|avi|mov|ts|m2ts|mts|mpg|mpeg|wmv|flv|ogv|3gp|vob)$/i;
  const isVideo = (path) => VIDEO_RE.test(String(path || ''));
  // 6.7.5 (A6): how long to wait before asking Real-Debrid again whether the torrent is ready: 300, 600, 1200 ms,
  // then every 3 s. A cached torrent is ready within the first answers, so it starts about 2.5 s sooner than with
  // the old fixed 3 s.
  const POLL_MS = [300, 600, 1200];
  const POLL_STEADY_MS = 3000;
  const pollDelay = (i) => (i >= 0 && i < POLL_MS.length ? POLL_MS[i] : POLL_STEADY_MS);
  // the file of a torrent to play: the one the list named (by its name, else by its index), else the biggest video
  function pickFile(files, row) {
    files = Array.isArray(files) ? files : [];
    row = row || {};
    const vids = files.filter((f) => isVideo(f && f.path));
    const want = String(row.file || '').toLowerCase();
    return (want && vids.find((f) => String(f.path).toLowerCase().endsWith(want))) ||
      (row.fileIdx >= 0 && files.find((f) => f && f.id === row.fileIdx + 1 && isVideo(f.path))) ||
      (vids.length ? vids : files).slice().sort((a, b) => b.bytes - a.bytes)[0] || null;
  }
  // V10 P1 (linkspec flag `match`): the file through linkcore.matchFile (LC) - the wanted episode, never "the biggest"
  // for an episode request. want = the request ({type, season, episode, year}); -> the RD file, or throws
  // {code: 'pack_no_match' | 'file_mismatch'}
  function matchPick(LC, files, row, want) {
    files = Array.isArray(files) ? files : [];
    row = row || {};
    const m = LC.matchFile(files, want, {fileId: row.fileIdx >= 0 ? row.fileIdx + 1 : null, fileName: row.file || ''});
    if (m.error) throw Object.assign(new Error(m.error), {code: m.error});
    return files[m.index] || null;
  }
  // the wait for a torrent, without a page: o = {info() -> Promise<torrent info>, sleep(ms), now(), max (ms),
  // first: an info already in hand, onWait(info) -> false ends it, select(info) -> Promise<bool>: chooses the file
  // when the torrent first asks for it ('waiting_files_selection' - also when that comes only after the magnet was
  // converted), true = chosen, the info is asked again at once}. -> the info once its status is 'downloaded';
  // throws {code}: the bad status itself, 'closed' (onWait said stop), 'timeout'
  async function waitReady(o) {
    const t0 = o.now();
    let info = o.first || null, chosen = false;
    for (let i = 0; ; i++) {
      if (!info) info = await o.info();
      if (info.status === 'downloaded') return info;
      if (!chosen && o.select && info.status === 'waiting_files_selection' && (await o.select(info))) {
        chosen = true; info = await o.info();
        if (info.status === 'downloaded') return info;
      }
      if (/error|dead|virus/.test(String(info.status))) throw Object.assign(new Error(String(info.status)), {code: String(info.status), bad: true});
      if (o.onWait && o.onWait(info) === false) throw Object.assign(new Error('closed'), {code: 'closed'});
      if (o.now() - t0 > o.max) throw Object.assign(new Error('timeout'), {code: 'timeout'});
      await o.sleep(pollDelay(i));
      info = null;
    }
  }
  // a failure that says nothing about the link: no answer (network, time limit) or a server error. Not an abort
  const tempErr = (e) => !!e && e.name !== 'AbortError' && (e.status >= 500 || (e.status == null && e.rdCode == null && !/^(closed|no_token|needs_helper|rd_expired)$/.test(String(e.code || ''))));
  // a question asked again (up to `tries` times in a row) while it fails that way: one lost status answer must not end a
  // download the viewer waits for. o = {tries, ms, sleep, stop()}
  async function patient(fn, o) {
    for (let i = 1; ; i++) {
      try { return await fn(); } catch (e) {
        if (!tempErr(e) || o.tries < 2 || (o.stop && o.stop())) throw e;
        if (i >= o.tries) { e.lostAnswer = true; throw e; }
      }
      await o.sleep(o.ms);
    }
  }
  // 7.0.3 (My sources hook 3d): search the owner's OWN Real-Debrid account - /torrents?limit=100 and /downloads -
  // by file name. No indexer, nothing added, nothing downloaded; cached 10 minutes. -> [{title, url?, id?, size, source}]
  function matchOwn(items, q, max) {
    // 11.17.0: a digit alone counts: "Toy Story 4" brought the first three films too
    const word = (w) => w.length > 1 || /\d/.test(w);
    const words = String(q || '').toLowerCase().replace(/[._\-()[\]]+/g, ' ').split(/\s+/).filter(word);
    if (!words.length) return [];
    // 11.15.4: every word at the start of a word of the name ("ran" is not in "Random"); accents and quotes do not count
    const flat = (s) => String(s || '').normalize('NFKD').replace(/[\u0300-\u036f\u0591-\u05c7'"`\u05f3\u05f4\u2019]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ');
    const ws = flat(words.join(' ')).split(' ').filter(word);
    const hit = (name) => { const n = ' ' + flat(name); return ws.length > 0 && ws.every((w) => n.includes(' ' + w)); };
    const out = [], seen = new Set();
    for (const it of items || []) {
      const name = it && (it.filename || it.name);
      if (!name || !hit(name)) continue;
      const k = (it.download || it.id || name);
      if (seen.has(k)) continue;
      seen.add(k);
      // 11.6.0: a ready one-file torrent keeps its one RD link (the hub plays it); a pack has no single file to play
      const links = Array.isArray(it.links) ? it.links.filter((l) => /^https:\/\//i.test(String(l || ''))) : [];
      out.push(it.download ? {title: String(name), url: String(it.download), size: Number(it.filesize) || 0, source: 'Real-Debrid', kind: 'download'}
        : Object.assign({title: String(name), id: String(it.id || ''), size: Number(it.bytes) || 0, source: 'Real-Debrid', kind: 'torrent', ready: it.status === 'downloaded'},
          it.status === 'downloaded' && links.length === 1 ? {link: String(links[0])} : it.status === 'downloaded' && links.length > 1 ? {pack: links.length} : {}));
      if (out.length >= (max || 30)) break;
    }
    return out;
  }
  // V10 P2 (linkspec flag `journal`): the torrents THIS device added to Real-Debrid, so that none is left behind.
  // d = {load() -> {}, save(obj), now(), del(id) -> Promise (RD DELETE), info(id) -> Promise<torrent info>, cfg: linkspec
  // .journal}. A row {hash, st, ts, until, owner}; st: added (a press is working on it) | in_use (it plays) | ready (kept
  // after use, at most readyCap) | borrowed (found in the account, not ours: never deleted) | kept_by_user (never deleted).
  // Only ids in this journal are ever deleted: the owner's own torrents and another device's are never touched.
  const J_CFG = {addedMin: 15, inUseMin: 240, readyMin: 30, readyCap: 6, borrowedMin: 10};
  const LOST = {waiting_files_selection: 1, magnet_conversion: 1};
  const J_KEEP = {kept_by_user: 1, borrowed: 1};
  function makeJournal(d) {
    const c = Object.assign({}, J_CFG, d.cfg || {}), M = 60000;
    const all = () => { const j = d.load(); return j && typeof j === 'object' ? j : {}; };
    const write = (fn) => { const j = all(); fn(j); d.save(j); return j; };
    const gone = (e) => !!e && (e.status === 404 || e.rdCode === 7 || /unknown_ressource/.test(String(e.code || '')));
    const dropping = {};
    // delete one id of the journal (no abort signal: a cleanup always finishes); 404 = already gone = done. A delete
    // that failed stays in the journal with until 0, so the next sweep tries again. -> Promise<true when it is gone>
    function drop(id) {
      id = String(id);
      if (!dropping[id]) {
        dropping[id] = Promise.resolve().then(() => d.del(id)).then(() => true, (e) => gone(e)).then((ok) => {
          write((j) => { if (ok) delete j[id]; else if (j[id] && !J_KEEP[j[id].st]) j[id].until = 0; });
          return ok;
        });
        dropping[id].then(() => { delete dropping[id]; });
      }
      return dropping[id];
    }
    // written right after RD's answer to addMagnet, before anything else is awaited
    function add(id, hash, owner) {
      const t = d.now();
      write((j) => { j[String(id)] = {hash: String(hash || '').toLowerCase(), st: 'added', ts: t, until: t + c.addedMin * M, owner: owner || 'press'}; delete j['p:' + String(hash || '').toLowerCase()]; });
    }
    // addMagnet (fn) with a row 'p:<hash>' while no answer came: a torrent Real-Debrid accepted although the answer was
    // lost (time limit, closed tab) is found by its hash in the sweep
    async function adding(hash, fn) {
      const k = 'p:' + String(hash || '').toLowerCase(), t = d.now();
      if (k.length < 42) return fn();
      write((j) => { j[k] = {hash: k.slice(2), st: 'pend', ts: t, until: t + M, owner: 'press'}; });
      try { return await fn(); } catch (e) { if (!tempErr(e) && !(e && e.name === 'AbortError')) write((j) => { delete j[k]; }); throw e; }
    }
    // entries of that hash nobody chose a file of, and that are not in the journal, are ours. -> how many were deleted
    async function lost(k) {
      let list = [], n = 0;
      try { list = d.list ? await d.list() : []; } catch (e) { return 0; }   // asked again at the next sweep
      for (const x of list || []) {
        if (!x || String(x.hash || '').toLowerCase() !== k.slice(2) || !LOST[x.status] || all()[x.id] || (d.known && d.known(x.id))) continue;
        try { await d.del(x.id); n++; } catch (e) { if (!gone(e)) return n; }
      }
      write((j) => { delete j[k]; });
      return n;
    }
    // the press got its address: this torrent plays; the one that played before is kept as ready (readyMin), and the
    // oldest ready ones beyond readyCap are deleted
    function use(id) {
      id = String(id);
      const t = d.now(), extra = [];
      write((j) => {
        Object.keys(j).forEach((k) => { if (k !== id && j[k].st === 'in_use') { j[k].st = 'ready'; j[k].until = Math.min(j[k].until, t + c.readyMin * M); } });
        if (j[id]) { j[id].st = 'in_use'; j[id].ts = t; j[id].until = t + c.inUseMin * M; }
        Object.keys(j).filter((k) => j[k].st === 'ready').sort((a, b) => j[b].ts - j[a].ts).slice(c.readyCap).forEach((k) => extra.push(k));
      });
      return Promise.all(extra.map(drop));
    }
    function borrow(id, hash) {
      const t = d.now();
      write((j) => { if (!j[String(id)]) j[String(id)] = {hash: String(hash || '').toLowerCase(), st: 'borrowed', ts: t, until: t + c.borrowedMin * M, owner: 'account'}; });
    }
    // lost a race / the address did not play / the viewer left: delete it now (never a borrowed or kept one)
    function release(id) {
      const r = all()[String(id)];
      return r && !J_KEEP[r.st] ? drop(id) : Promise.resolve(false);
    }
    // every id past its time. Each one is read again first: one that is no longer there, or is now another torrent,
    // is only forgotten. A borrowed id past its time is forgotten too, never deleted. o.ahead (ms): as if that much
    // later (tests, the bench). -> how many were deleted
    async function sweep(o) {
      const t = d.now() + ((o && o.ahead) || 0), j = all();
      let n = 0;
      for (const id of Object.keys(j).filter((k) => j[k].st !== 'kept_by_user' && j[k].until <= t)) {
        const row = j[id];
        const forget = () => write((x) => { delete x[id]; });
        if (row.st === 'pend') { n += await lost(id); continue; }
        if (row.st === 'borrowed') { forget(); continue; }
        let info = null;
        if (d.info) { try { info = await d.info(id); } catch (e) { if (gone(e)) { forget(); continue; } } }
        if (info && row.hash && info.hash && String(info.hash).toLowerCase() !== row.hash) { forget(); continue; }
        if (await drop(id)) n++;
      }
      return n;
    }
    // V10 P3: a torrent of this hash that this device still keeps (it plays, or it is kept as ready) -> its id, or ''
    function find(hash) {
      hash = String(hash || '').toLowerCase();
      const j = all(), t = d.now();
      return (hash && Object.keys(j).filter((k) => j[k].hash === hash && (j[k].st === 'in_use' || j[k].st === 'ready') && j[k].until > t).sort((a, b) => j[b].ts - j[a].ts)[0]) || '';
    }
    return {adding, add, use, borrow, release, sweep, drop, find, cfg: c, ids: () => Object.keys(all()).filter((k) => k.slice(0, 2) !== 'p:'), get: (id) => all()[String(id)] || null};
  }
  const pure = {VIDEO_RE, isVideo, POLL_MS, POLL_STEADY_MS, pollDelay, pickFile, matchPick, waitReady, matchOwn, makeJournal, J_CFG, tempErr, patient};
  if (typeof module === 'object' && module.exports) { module.exports = pure; return; }
  const TN = G.TN;
  if (!TN) return;
  const TORRENTIO = 'https://torrentio.strem.fun';
  // dev-only: a local mock RD (livecheck) via localStorage 'tn_dev_rd'; inert on any non-local origin
  const DEV_RD = (() => { try { const h = G.location && G.location.hostname; const v = (h === '127.0.0.1' || h === 'localhost') && G.localStorage.getItem('tn_dev_rd'); return v && /^http:\/\/127\.0\.0\.1:\d+$/.test(v) ? v + '/rest/1.0' : ''; } catch (e) { return ''; } })();
  const RD = DEV_RD || 'https://api.real-debrid.com/rest/1.0';
  const OAUTH = 'https://api.real-debrid.com/oauth/v2';
  const CLIENT = 'X245A4XAIBGVM';               // RD's public client id for open-source apps (documented by RD)
  const GRANT = 'http://oauth.net/grant_type/device/1.0';
  TN.i18n.add({
    he: {rd_token: 'טוקן API של Real-Debrid', rd_save: 'שמור', rd_clear: 'התנתק ומחק', rd_saved: 'מחובר. הפרטים נשמרים בדפדפן הזה בלבד.',
      rd_pack_n: 'חבילה: %s קבצים',
      rd_none: 'לא מחובר. התחברו עם קוד, או הדביקו טוקן מ-real-debrid.com/apitoken', rd_bad: 'הטוקן לא נראה תקין', rd_user: 'מחובר: %s · פרימיום עד %s',
      rd_nohelper: 'הדפדפן לא מצליח לפנות ל-Real-Debrid ישירות. הגדירו את העוזר (Worker) במסך השירותים, או השתמשו במצב המפתח של Torrentio.',
      rd_wait: 'Real-Debrid מכין את הקובץ... %s%', rd_fail: 'Real-Debrid לא הצליח: %s',
      rd_checking: 'בודק את הטוקן…', rd_token_bad: 'Real-Debrid דחה את הטוקן הזה. בדקו שהעתקתם את כולו, או התחברו עם קוד.', rd_unchecked: '(לא נבדק: %s)',
      rd_code_old: 'הקוד פג בלי שאושר.', rd_newcode: 'קוד חדש',
      rd_device: 'התחבר עם קוד', rd_device_go: 'פתחו את %s והקלידו את הקוד:', rd_device_wait: 'מחכה לאישור באתר Real-Debrid...',
      rd_device_ok: 'התחברת ל-Real-Debrid', rd_device_fail: 'ההתחברות לא הושלמה: %s', rd_cancel: 'ביטול', rd_or: 'או הדבקת טוקן:',
      rd_tio_on: 'קישורי Torrentio', rd_tio_on_note: 'מציג קישורים מ-Torrentio דרך Real-Debrid (כבוי בהתקנה חדשה)',
      rd_keymode: 'לשאול את Torrentio עם המפתח שלי (מסמן אילו קישורים מוכנים, כמו ב-Kodi)',
      rd_keymode_note: 'גילוי נאות: Torrentio מקבל את המפתח רק בתוך נתיב הכתובת (לא בפרמטרים). כשהעוזר מוגדר, הבקשה עוברת דרכו; אחרת היא יוצאת ישר מהדפדפן ל-torrentio.strem.fun ב-https. כבוי: Torrentio נשאל בלי מפתח, והקישור שנבחר נבדק מול Real-Debrid עצמו.',
      rd_expired: 'ההתחברות ל-Real-Debrid פגה. התחברו שוב.', rd_notprem: 'החשבון אינו פרימיום', rd_pack_no_match: 'הפרק הזה לא נמצא בחבילה', rd_file_mismatch: 'הקישור מוביל לפרק אחר', rd_open_site: 'פתח את האתר',
      rd_adding: 'מוסיף ל-Real-Debrid...', rd_notcached: 'הקובץ עדיין לא מוכן ב-Real-Debrid (%s%). אפשר לחכות או לבחור קישור אחר.', rd_ready: 'להכין את הקישור הראשון מראש', rd_ready_note: 'הסרט מתחיל מיד. עד 6 פריטים נשמרים בחשבון Real-Debrid לחצי שעה. כבוי: שום דבר לא מתווסף לחשבון לפני לחיצה.', rd_copy: 'העתק קוד', rd_copied: 'הועתק'},
    en: {rd_token: 'Real-Debrid API token', rd_save: 'Save', rd_clear: 'Sign out and remove', rd_saved: 'Signed in. The details stay in this browser only.',
      rd_pack_n: 'Pack: %s files',
      rd_none: 'Not signed in. Sign in with a code, or paste a token from real-debrid.com/apitoken', rd_bad: 'That does not look like a token', rd_user: 'Signed in: %s · premium until %s',
      rd_nohelper: 'This browser cannot reach Real-Debrid directly. Set the helper (Worker) on the Services page, or use the Torrentio key mode.',
      rd_wait: 'Real-Debrid is preparing the file... %s%', rd_fail: 'Real-Debrid failed: %s',
      rd_checking: 'Checking the token…', rd_token_bad: 'Real-Debrid refused this token. Check that all of it was copied, or sign in with a code.', rd_unchecked: '(not checked: %s)',
      rd_code_old: 'The code expired before it was approved.', rd_newcode: 'New code',
      rd_device: 'Sign in with a code', rd_device_go: 'Open %s and type this code:', rd_device_wait: 'Waiting for the approval on the Real-Debrid site...',
      rd_device_ok: 'Signed in to Real-Debrid', rd_device_fail: 'The sign-in did not finish: %s', rd_cancel: 'Cancel', rd_or: 'Or paste a token:',
      rd_tio_on: 'Torrentio links', rd_tio_on_note: 'Shows links from Torrentio through Real-Debrid (off on a new install)',
      rd_keymode: 'Ask Torrentio with my key (marks which links are ready, as in Kodi)',
      rd_keymode_note: 'Plainly: Torrentio accepts the key only inside the address path (not in parameters). With the helper set, the request goes through it; otherwise it leaves the browser straight to torrentio.strem.fun over https. Off: Torrentio is asked without a key and the chosen link is checked with Real-Debrid itself.',
      rd_expired: 'The Real-Debrid sign-in expired. Sign in again.', rd_notprem: 'The account is not premium', rd_pack_no_match: 'This episode is not in the pack', rd_file_mismatch: 'The link leads to another episode', rd_open_site: 'Open the site',
      rd_adding: 'Adding to Real-Debrid...', rd_notcached: 'Real-Debrid does not have the file ready yet (%s%). Wait or choose another link.', rd_ready: 'Prepare the first link ahead', rd_ready_note: 'The film starts at once. Up to 6 items stay in the Real-Debrid account for half an hour. Off: nothing is added to the account before a press.', rd_copy: 'Copy code', rd_copied: 'Copied'},
    ru: {rd_token: 'API-токен Real-Debrid', rd_save: 'Сохранить', rd_clear: 'Выйти и удалить', rd_saved: 'Вход выполнен. Данные хранятся только в этом браузере.',
      rd_pack_n: 'Набор: %s файлов',
      rd_none: 'Вход не выполнен. Войдите по коду или вставьте токен с real-debrid.com/apitoken', rd_bad: 'Это не похоже на токен', rd_user: 'Вход: %s · премиум до %s',
      rd_nohelper: 'Браузер не может обратиться к Real-Debrid напрямую. Укажите помощник (Worker) на странице сервисов или включите режим ключа Torrentio.',
      rd_wait: 'Real-Debrid готовит файл... %s%', rd_fail: 'Real-Debrid не смог: %s',
      rd_checking: 'Проверяю токен…', rd_token_bad: 'Real-Debrid отклонил этот токен. Проверьте, что он скопирован целиком, или войдите по коду.', rd_unchecked: '(не проверено: %s)',
      rd_code_old: 'Код истёк без подтверждения.', rd_newcode: 'Новый код',
      rd_device: 'Войти по коду', rd_device_go: 'Откройте %s и введите код:', rd_device_wait: 'Ждём подтверждения на сайте Real-Debrid...',
      rd_device_ok: 'Вход в Real-Debrid выполнен', rd_device_fail: 'Вход не завершён: %s', rd_cancel: 'Отмена', rd_or: 'Или вставьте токен:',
      rd_tio_on: 'Ссылки Torrentio', rd_tio_on_note: 'Показывает ссылки Torrentio через Real-Debrid (выключено при новой установке)',
      rd_keymode: 'Спрашивать Torrentio с моим ключом (отмечает готовые ссылки, как в Kodi)',
      rd_keymode_note: 'Честно: Torrentio принимает ключ только внутри пути адреса (не в параметрах). Если помощник задан, запрос идёт через него; иначе прямо из браузера на torrentio.strem.fun по https. Выключено: Torrentio спрашивается без ключа, а выбранная ссылка проверяется в самом Real-Debrid.',
      rd_expired: 'Вход в Real-Debrid истёк. Войдите снова.', rd_notprem: 'Аккаунт не премиум', rd_pack_no_match: 'Этой серии нет в раздаче', rd_file_mismatch: 'Ссылка ведёт на другую серию', rd_open_site: 'Открыть сайт',
      rd_adding: 'Добавляем в Real-Debrid...', rd_notcached: 'Файл ещё не готов в Real-Debrid (%s%). Подождите или выберите другую ссылку.', rd_ready: 'Готовить первую ссылку заранее', rd_ready_note: 'Фильм начинается сразу. До 6 элементов хранятся в аккаунте Real-Debrid полчаса. Выключено: до нажатия в аккаунт ничего не добавляется.', rd_copy: 'Скопировать код', rd_copied: 'Скопировано'},
  });
  const t = TN.t, esc = TN.esc;
  const valid = (s) => /^[A-Za-z0-9]{20,80}$/.test(String(s || ''));
  const token = () => { const v = TN.get('rd_token', ''); return valid(v) ? v : ''; };
  const hasToken = () => !!token();
  const auth = () => { const a = TN.get('rd_auth', null); return a && a.cid && a.sec && a.refresh ? a : null; };
  function setToken(v) {
    if (!v) { TN.drop('rd_token'); TN.drop('rd_auth'); return true; }
    if (!valid(v)) return false;
    TN.put('rd_token', String(v)); TN.drop('rd_auth');
    return true;
  }
  const signOut = () => setToken('');
  const keyMode = () => TN.get('rd_torrentio', true) !== false;
  // 7.2 (4יב): Torrentio on / off (twin of Kodi's rd_torrentio_on)
  // 7.2: decided at READ time and never written (torrent.js torrentioMigrate): an explicit value (this browser's switch or
  // Kodi's, through sync) wins; else ON exactly when an RD token is here. Nothing is stored or stamped, so a browser that
  // gets its token from sync later turns ON then, and no migrated default is ever pushed to the account
  const torrentioOn = () => { try { const v = TN.get('rd_torrentio_on', null); return v === true || v === false ? v : !!String(TN.get('rd_token', '') || '').trim(); } catch (e) { return false; } };
  const fail = (code, msg) => Object.assign(new Error(msg || code), {code});
  // V10 P1: linkcore (matchFile) when the linkspec flag `match` is on; the device key link_v10_match (true / false)
  // overrides the flag. null = the old picker (flag off, or the two files did not load)
  const linkLib = () => Promise.resolve(G.TNLink || !TN.loadScript || TN.get('link_v10_match', null) === false ? null : Promise.resolve(TN.loadScript('linkspec.js')).then(() => TN.loadScript('linkcore.js')))
    .then(() => null, () => null).then(() => { try { return G.TNLink && G.TNLink.flag('match', TN.get('link_v10_match', null)) ? G.TNLink : null; } catch (e) { return null; } });
  // V10 P2: the journal when the linkspec flag `journal` is on (device key link_v10_journal true / false overrides it)
  let JR = null;
  const jOn = () => { try { const v = TN.get('link_v10_journal', null); return G.TNLink ? G.TNLink.flag('journal', v) : v === true || v === 'true'; } catch (e) { return false; } };
  function jrn() {
    if (!jOn()) return null;
    if (!JR) {
      JR = makeJournal({load: () => TN.get('rd_journal', {}), save: (v) => TN.put('rd_journal', v), now: () => Date.now(), cfg: (G.TNLinkSpec && G.TNLinkSpec.journal) || {},
        del: (id) => rdFetch('/torrents/delete/' + encodeURIComponent(id), {method: 'DELETE'}),
        list: () => rdFetch('/torrents?limit=500', {prio: 'bg'}), known: (id) => !!(TN.get('rdv_added', {}) || {})[id],
        info: (id) => rdFetch('/torrents/info/' + encodeURIComponent(id))});
    }
    return JR;
  }
  // V10 P3 (linkspec flag `rdcore`; the device key link_v10_rdcore true / false overrides it): the state machine of
  // linkcore resolves, every request goes through the device's budget, and a 429 stops Real-Debrid for a while.
  // It needs linkcore (the flag `match`); without it the 9.4.9 resolver runs
  const coreOn = () => { try { return !!(G.TNLink && G.TNLink.rdDrive && G.TNLink.flag('match', TN.get('link_v10_match', null)) && G.TNLink.flag('rdcore', TN.get('link_v10_rdcore', null))); } catch (e) { return false; } };
  const rdCfg = () => (G.TNLinkSpec && G.TNLinkSpec.rd) || {};
  // the budget (linkcore.bucketTake) and the pause after a 429, shared by the tabs of this browser (BroadcastChannel)
  const bucket = {at: 0, used: 0};
  let pauseUntil = 0, pauseStep = 0, bc = null;
  try {
    if (typeof BroadcastChannel === 'function') {
      bc = new BroadcastChannel('tn_rd_budget');
      bc.onmessage = (m) => { const x = (m && m.data) || {}; if (x.used && Date.now() - bucket.at < (rdCfg().windowMs || 60000)) bucket.used += 1; if (x.pause > pauseUntil) pauseUntil = Math.min(x.pause, Date.now() + (rdCfg().ratePauseMaxMs || 120000)); };
    }
  } catch (e) { bc = null; }
  const tell = (x) => { try { if (bc) bc.postMessage(x); } catch (e) { /* alone */ } };
  // before a request: throws rd_rate (local: nothing was sent) while Real-Debrid is paused or this minute's budget is used up
  // (a delete is counted but never refused: cleanup always goes out)
  function budget(prio, del) {
    if (!coreOn()) return;
    const now = Date.now();
    if (del) G.TNLink.bucketTake(bucket, now, 'press');
    else if (now < pauseUntil || !G.TNLink.bucketTake(bucket, now, prio)) throw Object.assign(fail('rd_rate', 'too_many_requests'), {rdCode: 34, status: 429, local: true});
    tell({used: 1});
  }
  // Real-Debrid answered 429 / code 34: no request for ratePauseMs (doubled when the request after a pause is refused again)
  function paused() {
    if (!coreOn()) return;
    const c = rdCfg(), now = Date.now(), base = c.ratePauseMs || 30000;
    if (now < pauseUntil) return;                  // a delete or a parallel request during the pause
    pauseStep = pauseUntil && now - pauseUntil < base ? pauseStep + 1 : 0;
    pauseUntil = now + Math.min(base * Math.pow(2, pauseStep), c.ratePauseMaxMs || 120000);
    tell({pause: pauseUntil});
  }
  const jHas = () => { try { return Object.keys(TN.get('rd_journal', {}) || {}).length > 0; } catch (e) { return false; } };
  // the sweep: soon after start, every sweepEveryMin, and when the page is hidden - only when the journal holds something
  function sweep(o) { const J = hasToken() && jHas() ? jrn() : null; return J ? J.sweep(o).catch(() => 0) : Promise.resolve(0); }
  function release(handle) { const J = handle && handle.id && jrn(); return J ? J.release(handle.id).catch(() => false) : Promise.resolve(false); }
  const clean = (e) => String((e && (e.code || e.message)) || 'error').replace(/[a-z][a-z0-9+.-]*:\/\/\S+/gi, '').slice(0, 80);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const form = (o) => new URLSearchParams(o).toString();
  async function helper() { if (!G.TNHelper) await TN.loadScript('helper.js'); return G.TNHelper; }

  // ---------------------------------------------------------------- RD REST (browser first, then the helper)
  async function call(url, opts) {
    if (DEV_RD && String(url).indexOf(DEV_RD) === 0) return fetch(url, {method: opts.method, headers: opts.headers, body: opts.body, signal: opts.signal});
    const H = await helper();
    // 9.4.2: a short per-call limit (a hung RD call no longer stalls a click / the next link for 25 s)
    // RD start: api.real-debrid.com answers no browser (no CORS header, checked 09/12/2026), so with a helper set it is
    // asked through the helper at once; asking the host itself first cost a failed request, or 6 s when it hung
    const o2 = Object.assign({via: H.has && H.has() ? 'auto' : 'try'}, opts);
    if (!(o2.timeout > 0)) o2.timeout = 6000;
    try { return await H.fetch(url, o2); } catch (e) {
      if (e && e.name === 'AbortError' && !(opts && opts.signal && opts.signal.aborted)) throw fail('timeout', 'timeout');
      if (e && e.code === 'needs_helper') throw fail('needs_helper', t('rd_nohelper'));
      throw e;
    }
  }
  // the body of an answer, with its own limit (a body that never ends used to wait for ever)
  const bodyOf = (r, ms) => new Promise((ok, no) => {
    const tm = setTimeout(() => no(fail('timeout', 'timeout')), ms > 0 ? ms : 6000);
    r.json().catch(() => ({})).then((j) => { clearTimeout(tm); ok(j); });
  });
  let refreshing = null;
  async function fresh() {                         // a device sign-in's token lasts about an hour: renew it in time
    const a = auth();
    if (!a || !(a.exp > 0) || a.exp - Date.now() > 300000) return;   // 9.4.2: renewed 5 min ahead, not on a code 8
    refreshing = refreshing || (async () => {
      const ask = async () => {
        const r = await call(OAUTH + '/token', {method: 'POST', headers: {'Content-Type': 'application/x-www-form-urlencoded'},
          body: form({client_id: a.cid, client_secret: a.sec, code: a.refresh, grant_type: GRANT})});
        const j = await bodyOf(r);
        if (r.status >= 500 || r.status === 429) throw Object.assign(fail('http_' + r.status), {status: r.status});
        return {r, j};
      };
      // RD start: a lost answer is asked again once; it never reads as "the sign-in expired"
      const {r, j} = await ask().catch((e) => { if (!tempErr(e)) throw e; return sleep(400).then(ask); });
      // signed out only when Real-Debrid itself refused (its JSON error), not for a 403 page of something on the way
      if (!r.ok || !valid(j.access_token)) { if (j.error && (r.status === 400 || r.status === 401 || r.status === 403)) signOut(); throw fail('rd_expired', t('rd_expired')); }
      TN.put('rd_token', j.access_token);
      TN.put('rd_auth', {cid: a.cid, sec: a.sec, refresh: j.refresh_token || a.refresh, exp: Date.now() + (Number(j.expires_in) || 3600) * 1000});
    })().finally(() => { refreshing = null; });
    // RD start: the token still works for a while: renewed beside the request, not in front of it
    if (a.exp - Date.now() > 30000) { refreshing.catch(() => {}); return; }
    return refreshing;
  }
  async function rdFetch(path, opts) {
    opts = opts || {};
    if (!hasToken()) throw fail('no_token', t('rd_none'));
    await fresh();
    budget(opts.prio, opts.method === 'DELETE');                             // V10 P3: the device's request budget and the pause after a 429
    const headers = Object.assign({Authorization: 'Bearer ' + token()}, opts.body ? {'Content-Type': 'application/x-www-form-urlencoded'} : {});
    const r = await call(RD + path, {method: opts.method || 'GET', headers, body: opts.body, signal: opts.signal, timeout: opts.timeout});
    if (r.status === 429) paused();
    if (r.status === 204) return {};
    const j = await bodyOf(r, opts.timeout);
    if (r.status === 401 && auth()) { TN.put('rd_auth', Object.assign(auth(), {exp: 1})); }
    // 7.0.2: keep RD's error_code and the HTTP status (TNRdv maps them: 35 removed, 21 too many downloads, 8 bad token...)
    if (!r.ok && j.error_code === 34 && r.status !== 429) paused();
    if (!r.ok) throw Object.assign(fail(String(j.error || 'http_' + r.status), String(j.error || 'HTTP ' + r.status)), {rdCode: j.error_code, status: r.status, retryAfter: Number(r.headers && r.headers.get ? r.headers.get('retry-after') : 0) || 0});
    return j;
  }
  const user = () => rdFetch('/user');

  // ---------------------------------------------------------------- device-code sign-in (realdebrid.py device_start / device_poll)
  async function deviceStart() {
    const r = await call(OAUTH + '/device/code?' + form({client_id: CLIENT, new_credentials: 'yes'}), {});
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.device_code || !j.user_code) throw fail('device', 'HTTP ' + r.status);
    const direct = String(j.direct_verification_url || '');
    return {device_code: String(j.device_code), user_code: String(j.user_code),
      url: /^https:\/\/real-debrid\.com\//.test(direct) ? direct : 'https://real-debrid.com/device',
      interval: Math.max(3, Number(j.interval) || 5), expires: Date.now() + (Number(j.expires_in) || 600) * 1000};
  }
  // -> true when signed in, false while the viewer has not approved yet
  async function devicePoll(deviceCode) {
    const r = await call(OAUTH + '/device/credentials?' + form({client_id: CLIENT, code: deviceCode}), {});
    if (!r.ok) return false;                       // 403 until approved
    const cred = await r.json().catch(() => ({}));
    if (!cred.client_id || !cred.client_secret) return false;
    const tr = await call(OAUTH + '/token', {method: 'POST', headers: {'Content-Type': 'application/x-www-form-urlencoded'},
      body: form({client_id: cred.client_id, client_secret: cred.client_secret, code: deviceCode, grant_type: GRANT})});
    const tok = await tr.json().catch(() => ({}));
    if (!tr.ok || !valid(tok.access_token)) throw fail('device', String(tok.error || 'HTTP ' + tr.status));
    TN.put('rd_token', tok.access_token);
    TN.put('rd_auth', {cid: cred.client_id, sec: cred.client_secret, refresh: tok.refresh_token || '', exp: Date.now() + (Number(tok.expires_in) || 3600) * 1000});
    return true;
  }

  // ---------------------------------------------------------------- links
  const DEAD_TTL = 6 * 3600 * 1000;
  const dead = () => TN.get('rd_dead', {}) || {};
  function markDead(hash) {
    if (!hash) return;
    const d = dead(); d[hash] = Date.now();
    const ks = Object.keys(d);
    if (ks.length > 200) ks.sort((a, b) => d[a] - d[b]).slice(0, ks.length - 200).forEach((k) => delete d[k]);
    TN.put('rd_dead', d);
  }
  async function sources(req, o) {
    // 11.0.2: a skipped run says why (shown under the list), instead of an empty source
    const skip = (c) => { const e = new Error(c); e.code = 'SKIP_' + c; throw e; };
    if (!hasToken()) skip('RD_NO_TOKEN');
    // 11.16.0: the account's own library is part of the list, whatever the index switch says
    const mine = ownRows(req, o).catch(() => []);
    if (o && o.onPartial) mine.then((l) => { if (l.length) o.onPartial(l); });
    const rest = await indexRows(req, o).then((l) => ({l}), (e) => ({e})), l = await mine;
    if (rest.e && !l.length) throw rest.e;
    return l.concat(rest.l || []);
  }
  async function indexRows(req, o) {
    const signal = o && o.signal;
    const skip = (c) => { const e = new Error(c); e.code = 'SKIP_' + c; throw e; };
    if (!torrentioOn()) skip('RD_OFF');
    const S = await TN.provider('sources');
    const id = S.streamId(req);
    if (!id) skip('NO_IMDB');
    const H = await helper();
    const tail = `/stream/${req.type === 'tv' ? 'series' : 'movie'}/${encodeURIComponent(id)}.json`;
    let r;
    if (keyMode()) {
      await fresh().catch(() => {});
      // 11.11.0: Real-Debrid refused the renewal (signed out inside fresh): no '/realdebrid=/' request with an empty key
      if (!hasToken()) skip('RD_NO_TOKEN');
      // the key is part of the PATH (Torrentio's design). Through the helper when there is one (X-TN-Target header).
      r = await H.fetch(`${TORRENTIO}/realdebrid=${token()}${tail}`, {via: H.has() ? 'helper' : 'direct', orDirect: true, signal, timeout: 25000});
    } else r = await H.fetch(TORRENTIO + tail, {via: 'direct', signal, timeout: 25000});
    if (!r.ok) throw new Error('Torrentio HTTP ' + r.status);
    const j = await r.json();
    const gone = dead();
    const rows = ((j && j.streams) || []).map((s) => {
      const row = S.parseStream(s, 'Torrentio');
      if (!row.url && row.hash) { row.status = 'rd'; row.rd = true; }       // hash mode: RD is asked when the row is chosen
      if (row.hash && gone[row.hash] && Date.now() - gone[row.hash] < DEAD_TTL) row.dead = true;   // 7.0.2: a dead mark expires (6 h)
      return row;
    });
    return rows.filter((x) => x.url || x.hash);
  }
  // the viewer waits for a download (no o.cut: no other link): a lost status answer is asked again, and when the network
  // stays away the download is left running (the sweep removes it after addedMin); with another link to move to: as before
  const wait = (o) => ({tries: o.cut ? 1 : 5, ms: POLL_STEADY_MS, sleep, stop: () => !!(o.signal && o.signal.aborted)});
  const stay = (e, o) => !!(e && e.lostAnswer) && !(o.signal && o.signal.aborted);
  // one torrent (info hash or magnet) -> a direct link. say(text) shows the progress; returns {url, name, mime, size}
  // V10 P1: o.want = the request (which episode); with the flag `match` on, a pack without that episode fails with
  // pack_no_match (the torrent just added is deleted) instead of playing its biggest file
  async function resolve(row, o) {
    o = o || {};
    const say = o.say || (() => true);
    const hash = String(row.hash || '').toLowerCase();
    const mag = row.magnet || (/^[a-f0-9]{40}$/.test(hash) ? 'magnet:?xt=urn:btih:' + hash : '');
    if (!mag) throw fail('bad_magnet', 'magnet');
    say(t('rd_adding'));
    const LC = await linkLib();
    const J = jrn();                               // V10 P2: null = flag off (9.4.9 behaviour)
    if (LC && coreOn()) return resolveCore(LC, J, row, o, say, hash, mag);   // V10 P3: the state machine
    let jid = '', played = false, leave = false;
    try {
      // the add carries no signal once the journal is on: what Real-Debrid accepted always gets into the journal, then the press ends
      const addIt = (signal) => rdFetch('/torrents/addMagnet', {method: 'POST', body: form({magnet: mag}), signal});
      const add = J ? await J.adding(hash, () => addIt()) : await addIt(o.signal);
      const id = encodeURIComponent(add.id);
      if (J && add.id) { jid = String(add.id); J.add(jid, hash, o.owner); }
      let info = await rdFetch('/torrents/info/' + id, {signal: o.signal});
      // the file is chosen inside the wait, when the torrent asks for it: a magnet Real-Debrid has not seen answers
      // 'magnet_conversion' with no files first. (After a file was chosen the answer is stale: it is asked again; a
      // torrent that is already there - 'downloaded' in the first answer - costs no second request)
      const select = async (i) => {
        let best = null;
        if (LC) {
          try { best = matchPick(LC, i.files, row, o.want); } catch (e) {
            if (!J) await rdFetch('/torrents/delete/' + id, {method: 'DELETE'}).catch(() => {});
            throw e && e.code ? fail(e.code, e.code === 'file_mismatch' ? t('rd_file_mismatch') : t('rd_pack_no_match')) : e;
          }
        } else best = pickFile(i.files, row);
        if (!best) return false;
        await rdFetch('/torrents/selectFiles/' + id, {method: 'POST', body: 'files=' + best.id, signal: o.signal});
        return true;
      };
      try {
        info = await waitReady({first: info, max: o.maxWait || 360000, now: () => Date.now(), sleep, select,
          info: () => patient(() => rdFetch('/torrents/info/' + id, {signal: o.signal}), wait(o)),
          onWait: (i) => say(t('rd_notcached', i.progress || 0))});
      } catch (e) {
        if (e && e.bad) { markDead(hash); throw fail(e.code); }
        if (e && e.code === 'closed') { if (!J) rdFetch('/torrents/delete/' + id, {method: 'DELETE'}).catch(() => {}); throw fail('closed'); }
        throw e;
      }
      if (!info.links || !info.links.length) { markDead(hash); throw fail('no_link'); }
      const un = await rdFetch('/unrestrict/link', {method: 'POST', body: form({link: info.links[0]}), signal: o.signal});
      if (!/^https:\/\//i.test(un.download || '')) throw fail('no_link');
      // V10 P2: the viewer left while it was resolved (the signal, or the progress text has no place any more)
      if (J && ((o.signal && o.signal.aborted) || say('') === false)) throw fail('closed');
      if (J && jid) { played = true; J.use(jid).catch(() => null); }
      return {url: un.download, name: un.filename || '', mime: un.mimeType || '', size: Number(un.filesize) || 0, handle: jid ? {kind: 'rd', id: jid} : null};
    } catch (e) {
      leave = stay(e, o);
      if (e && (e.code === 'permission_denied' || e.code === 'bad_token')) throw fail(e.code, t('rd_notprem'));
      throw e;
    } finally {
      if (J && jid && !played && !leave) J.release(jid).catch(() => null);   // every exit that does not play deletes what it added
    }
  }
  // V10 P3 (flag `rdcore`): the same press through the state machine of linkcore (rdDrive). What changes for the viewer:
  //  - a torrent this device still keeps for that hash is used again (2 requests instead of 6)
  //  - o.cut (the press has another link to move to): 'not cached' is answered 1.5 s after the file was chosen (4 s for
  //    a magnet that never opens) and the next link starts; without o.cut the viewer waits for the download as before
  //  - the waits between two looks are 150 150 200 300 500 ms (were 300 600 1200)
  //  - a 429 fails at once with rd_rate and Real-Debrid is not asked again for 30 s (the caller moves to the next link)
  // Errors carry a code of the one error list (rd_notcached, rd_dead, rd_removed, rd_rate, pack_no_match, ...)
  async function resolveCore(LC, J, row, o, say, hash, mag) {
    let jid = '', played = false, leave = false, last = null;
    const sig = o.signal, tid = (a) => encodeURIComponent(a.id);
    const have = J && hash ? J.find(hash) : '';
    try {
      const act = await LC.rdDrive({now: () => Date.now(), sleep, aborted: () => !!(sig && sig.aborted),
        call: (a) => (last = null, a.do === 'add' ? (J ? J.adding(hash, () => rdFetch('/torrents/addMagnet', {method: 'POST', body: form({magnet: mag})})) : rdFetch('/torrents/addMagnet', {method: 'POST', body: form({magnet: mag}), signal: sig}))
          : a.do === 'info' ? patient(() => rdFetch('/torrents/info/' + tid(a), {signal: sig}), wait(o))
            : a.do === 'select' ? rdFetch('/torrents/selectFiles/' + tid(a), {method: 'POST', body: 'files=' + a.files, signal: sig})
              : rdFetch('/unrestrict/link', {method: 'POST', body: form({link: a.link}), signal: sig})).catch((e) => { last = e; throw e; }),
        onAdd: (id) => { jid = id; if (J) J.add(id, hash, o.owner); },           // the journal, before anything else is asked
        onWait: (a) => say(t('rd_notcached', a.progress || 0)),
        // not an answer of Real-Debrid (needs_helper, no_token, rd_expired, the network): thrown on as it is
        fatal: (e) => !e || (e.rdCode == null && e.status == null)},
      {hash, have: have ? {id: have} : null, want: o.want || {}, hint: {fileId: row.fileIdx >= 0 ? row.fileIdx + 1 : null, fileName: row.file || ''},
        cut: !!o.cut, maxWaitMs: o.maxWait || 360000});
      if (act.do === 'fail') {
        if (act.dead) markDead(hash);
        if (!J && act.del && jid) rdFetch('/torrents/delete/' + encodeURIComponent(jid), {method: 'DELETE'}).catch(() => {});
        if (act.error === 'aborted') throw fail('closed');
        if (act.error === 'pack_no_match' || act.error === 'file_mismatch') throw fail(act.error, act.error === 'file_mismatch' ? t('rd_file_mismatch') : t('rd_pack_no_match'));
        if (last && (last.code === 'permission_denied' || last.code === 'bad_token')) throw fail(last.code, t('rd_notprem'));
        throw Object.assign(fail(act.error, (last && last.message) || act.why || act.error), {why: act.why, rdCode: last && last.rdCode, status: last && last.status});
      }
      if (!/^https:\/\//i.test(act.url)) throw fail('no_link');
      if (J && ((sig && sig.aborted) || say('') === false)) throw fail('closed');   // the viewer left while it was resolved
      const mine = J && act.id && J.get(act.id) ? String(act.id) : '';
      if (mine) { played = true; J.use(mine).catch(() => null); }
      return {url: act.url, name: act.file.name || '', mime: act.file.mime || '', size: act.file.size || 0, handle: mine ? {kind: 'rd', id: mine} : null};
    } catch (e) { leave = stay(e, o) || stay(last, o); throw e; } finally {
      if (J && jid && !played && !leave) J.release(jid).catch(() => null);   // every exit that does not play deletes what it added
    }
  }
  // a pasted magnet: resolve and play
  async function magnet(url, o) {
    if (!/^magnet:\?/i.test(url)) return;
    TN.modal(`<p class="msg" id="rd_msg" role="status">${esc(t('rd_adding'))}</p>`);
    const say = (s) => { const el = document.getElementById('rd_msg'); if (el) el.textContent = s; return !!el; };
    try {
      const f = await resolve({magnet: url}, {say, want: {type: 'movie'}});   // V10 P1: a pasted magnet plays its main file, as before
      const pl = await TN.provider('player');
      return pl.open({url: f.url, title: (o && o.title) || f.name || 'Real-Debrid', mime: f.mime, release: f.name});
    } catch (e) { if (e.code !== 'closed') say(e.code === 'needs_helper' || e.code === 'no_token' ? e.message : t('rd_fail', clean(e))); }
  }

  // ---------------------------------------------------------------- the panel (sources settings and the Services page)
  function style() {
    if (document.getElementById('rd_style')) return;
    const s = document.createElement('style');
    s.id = 'rd_style';
    s.textContent = '.rd_in{flex:1 1 220px;min-width:0;min-height:44px;background:var(--panel);color:var(--text);border:1px solid var(--muted);border-radius:10px;padding:9px 14px;font:inherit}' +
      '.rd_code{font:700 28px/1.2 ui-monospace,Consolas,monospace;letter-spacing:.18em;padding:8px 14px;border-radius:10px;background:var(--panel2);display:inline-block;margin:6px 0;user-select:all}' +
      '.rd_sw{display:flex;gap:10px;align-items:flex-start;margin:10px 0}.rd_sw input{width:22px;height:22px;flex:none;margin-top:2px}html.tv .rd_code{font-size:44px}';
    document.head.append(s);
  }
  let pollRun = 0;
  const prepFlag = () => { try { return coreOn() && jOn() && G.TNLink.flag('preresolve', TN.get('link_v10_preresolve', null)); } catch (e) { return false; } };   // V10 P5 (decision D3)
  function settingsPanel(el) {
    if (!el) return;
    style();
    pollRun++;                                     // a redraw ends a running code wait (11.11.0: each press keeps its own run id)
    const on = hasToken();
    el.innerHTML = `<h4>Real-Debrid</h4><p class="hint" id="rd_st" role="status">${esc(on ? t('rd_saved') : t('rd_none'))}</p>` +
      `<div class="links"><button class="btn" id="rd_dev">${esc(t('rd_device'))}</button>` +
      (on ? `<button class="btn ghost" id="rd_cl">${esc(t('rd_clear'))}</button>` : '') + '</div><div id="rd_devbox"></div>' +
      `<p class="hint">${esc(t('rd_or'))}</p><form class="links" id="rd_f"><input class="rd_in" id="rd_in" type="password" autocomplete="off" spellcheck="false" dir="ltr" ` +
      `placeholder="${esc(on ? '••••••••' : t('rd_token'))}" aria-label="${esc(t('rd_token'))}"><button class="btn ghost" type="submit">${esc(t('rd_save'))}</button></form>` +
      `<label class="rd_sw"><input type="checkbox" id="rd_tio"${torrentioOn() ? ' checked' : ''}><span>${esc(t('rd_tio_on'))}<br><small class="hint">${esc(t('rd_tio_on_note'))}</small></span></label>` +
      `<label class="rd_sw"><input type="checkbox" id="rd_km"${keyMode() ? ' checked' : ''}><span>${esc(t('rd_keymode'))}<br><small class="hint">${esc(t('rd_keymode_note'))}</small></span></label>` +
      (prepFlag() ? `<label class="rd_sw"><input type="checkbox" id="rd_rdy"${TN.get('rd_ready', true) !== false ? ' checked' : ''}><span>${esc(t('rd_ready'))}<br><small class="hint">${esc(t('rd_ready_note'))}</small></span></label>` : '');
    const st = el.querySelector('#rd_st'), box = el.querySelector('#rd_devbox');
    el.querySelector('#rd_f').onsubmit = (e) => {
      e.preventDefault();
      const inp = el.querySelector('#rd_in');
      if (!inp.value.trim() || !setToken(inp.value.trim())) { st.textContent = t('rd_bad'); return; }
      inp.value = '';
      st.textContent = t('rd_checking');
      // 5.1.2: the token is asked for its account before it is called signed in (a wrong one used to read "saved")
      user().then(() => { settingsPanel(el); TN.emit('settings', 'rd'); }, (e) => {
        const refused = /^(bad_token|http_401|http_403)$/.test(String(e && e.code));
        if (refused) setToken('');
        settingsPanel(el);
        const s2 = el.querySelector('#rd_st');
        if (s2) s2.textContent = refused ? t('rd_token_bad') : t('rd_saved') + ' ' + t('rd_unchecked', clean(e));
      });
    };
    { const rb = el.querySelector('#rd_rdy'); if (rb) rb.onchange = (e) => TN.put('rd_ready', !!e.target.checked); }
    el.querySelector('#rd_km').onchange = (e) => TN.put('rd_torrentio', !!e.target.checked);
    // 7.2 (4יב): this device's torrent playback settings sit under Real-Debrid (p2p.js draws them; per device)
    const p2pBox = document.createElement('div'); p2pBox.id = 'rd_p2p'; p2pBox.className = 'rd_p2p'; el.appendChild(p2pBox);
    try { Promise.resolve(TN.load('p2p')).then(() => { if (G.TNP2P && p2pBox.isConnected) G.TNP2P.settingsPanel(p2pBox); }, () => null); } catch (e) { /* no module */ }
    el.querySelector('#rd_tio').onchange = (e) => { TN.put('rd_torrentio_on', !!e.target.checked); TN.emit('settings', 'rd'); };
    const cl = el.querySelector('#rd_cl');
    if (cl) cl.onclick = () => { signOut(); settingsPanel(el); };
    el.querySelector('#rd_dev').onclick = async () => {
      // 11.11.0: each press has its own run: after Cancel (pollRun++) a new press stopped at the check below and left
      // '...' for ever; a second press left the first code's wait running (it later wrote 'expired' over the new code)
      const my = ++pollRun;
      box.innerHTML = `<p class="hint">${esc(t('rd_adding').replace(/Real-Debrid.*/, '...'))}</p>`;
      try {
        const d = await deviceStart();
        if (my !== pollRun) return;
        box.innerHTML = `<p>${esc(t('rd_device_go', 'real-debrid.com/device'))}</p><div class="rd_code" dir="ltr">${esc(d.user_code)}</div>` +
          `<div class="links"><a class="btn" target="_blank" rel="noopener noreferrer" href="${esc(d.url)}">${esc(t('rd_open_site'))}</a>` +
          `<button class="btn ghost" id="rd_cp">${esc(t('rd_copy'))}</button><button class="btn ghost" id="rd_cx">${esc(t('rd_cancel'))}</button></div>` +
          `<p class="hint" role="status">${esc(t('rd_device_wait'))}</p>`;
        box.querySelector('#rd_cx').onclick = () => { pollRun++; box.innerHTML = ''; };
        const site = box.querySelector('a.btn');
        if (site) site.addEventListener('click', () => { try { navigator.clipboard.writeText(d.user_code).catch(() => {}); } catch (e) { /* no clipboard */ } });
        box.querySelector('#rd_cp').onclick = (ev) => {
          const done = () => { ev.target.textContent = t('rd_copied'); };
          if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(d.user_code).then(done, () => {});
        };
        let wake = null;
        const onVis = () => { if (!document.hidden && wake) wake(); };      // back from the Real-Debrid tab: ask at once
        document.addEventListener('visibilitychange', onVis);
        const nap = (ms) => new Promise((r) => { const id = setTimeout(r, ms); wake = () => { clearTimeout(id); r(); }; });
        const live = () => my === pollRun && document.body.contains(box);
        while (live() && Date.now() < d.expires) {
          await nap(d.interval * 1000);
          if (!live()) { document.removeEventListener('visibilitychange', onVis); return; }
          let okNow = false;
          // a dropped connection or one odd answer is not the end: the code stays good until it expires
          // 11.11.0: the listener goes with the wait (it was left behind on this throw)
          try { okNow = await devicePoll(d.device_code); } catch (e) { if (e && e.code === 'needs_helper') { document.removeEventListener('visibilitychange', onVis); throw e; } }
          if (okNow) {
            document.removeEventListener('visibilitychange', onVis);
            settingsPanel(el);
            const s2 = el.querySelector('#rd_st'); if (s2) s2.textContent = t('rd_device_ok');
            if (TN.toast) TN.toast(t('rd_device_ok'));
            TN.emit('settings', 'rd');
            return;
          }
        }
        document.removeEventListener('visibilitychange', onVis);
        if (my === pollRun && document.body.contains(box)) {
          box.innerHTML = `<p class="hint" role="alert">${esc(t('rd_code_old'))}</p><div class="links"><button class="btn" id="rd_again">${esc(t('rd_newcode'))}</button></div>`;
          box.querySelector('#rd_again').onclick = () => el.querySelector('#rd_dev').click();
        }
      } catch (e) {
        if (my === pollRun) box.innerHTML = `<p class="hint" role="alert">${esc(e.code === 'needs_helper' ? e.message : t('rd_device_fail', clean(e)))}</p>`;
      }
    };
    if (on) {
      user().then((u) => { if (document.body.contains(st)) st.textContent = t('rd_user', u.username || '', String(u.expiration || '').slice(0, 10)) + (u.type && u.type !== 'premium' ? ' · ' + t('rd_notprem') : ''); })
        .catch((e) => { if (document.body.contains(st)) st.textContent = t('rd_saved') + (e.code === 'needs_helper' ? ' ' + e.message : e.code === 'rd_expired' ? ' ' + e.message : ''); });
    }
  }
  let ownCache = null;
  // 11.6.0: a hub row plays (the hub draws only rows with open(): the Real-Debrid group was always empty)
  async function openOwn(x) {
    let url = x.url || '';
    if (!url && x.link) { const u = await rdFetch('/unrestrict/link', {method: 'POST', body: form({link: x.link})}); url = /^https:\/\//i.test(u.download || '') ? String(u.download) : ''; }
    if (!url) throw fail('no_link', t('rd_fail', 'no_link'));   // 11.11.0: was 'Not signed in' (rd_none) while signed in
    const S = await Promise.resolve(TN.provider('sources')).catch(() => null);
    if (!S || typeof S.play !== 'function') throw fail('no_link');
    return S.play({label: x.title, url, quality: 0, lang: '', size: x.size || 0, status: 'direct', from: 'Real-Debrid', group: 'rd'}, {title: x.title});
  }
  // 11.16.0 (owner: the whole service): what is INSIDE the packs of the library. The list of torrents names a pack only
  // ("Marvel Collection"): its files are read once per pack, a few at a time and only from the background share of the request
  // budget, and kept on this device; the ids that left the account are dropped. {id: [[name, size, link], ...]}
  const PK = 'tn_rd_packs';
  let packs = null, packRun = null;
  const packsOf = () => { if (!packs) { try { packs = JSON.parse(localStorage.getItem(PK) || '{}') || {}; } catch (e) { packs = {}; } } return packs; };
  const filesIn = (i) => {
    const sel = ((i && i.files) || []).filter((f) => f && Number(f.selected) === 1), links = (i && i.links) || [];
    return !links.length || sel.length !== links.length ? [] : sel.map((f, k) => [String(f.path || '').split('/').pop(), Number(f.bytes) || 0, String(links[k])]).filter((f) => VIDEO_RE.test(f[0]) && !/\bsample\b/i.test(f[0]));
  };
  const isPack = (x) => x && x.id && !x.download && x.status === 'downloaded' && Array.isArray(x.links) && x.links.length > 1;
  async function packFiles(id, prio) {
    const P = packsOf();
    if (!P[id]) P[id] = filesIn(await rdFetch('/torrents/info/' + encodeURIComponent(id), {prio}));
    return P[id];
  }
  function indexPacks(items) {
    if (packRun) return;
    const P = packsOf(), all = items.filter(isPack), ids = new Set(all.map((x) => String(x.id))), todo = all.filter((x) => !P[x.id]).slice(0, 600), tok = token();
    Object.keys(P).forEach((k) => { if (!ids.has(k)) delete P[k]; });
    if (!todo.length) return;
    let bad = 0;
    const lane = async () => {
      while (todo.length && bad < 6 && hasToken() && token() === tok) {
        const x = todo.shift();
        // (the budget of the minute is used up, or Real-Debrid paused: later)
        try { await packFiles(x.id, 'bg'); } catch (e) { bad++; todo.push(x); await new Promise((r) => setTimeout(r, 20000)); }
      }
    };
    packRun = Promise.all([lane(), lane(), lane()]).then(() => { packRun = null; try { const s = JSON.stringify(P); if (s.length < 1500000) localStorage.setItem(PK, s); } catch (e) { /* kept for this visit */ } });
  }
  // the files of the packs whose own name does not say them, as rows of the search
  function matchPacks(items, q, max) {
    const P = packsOf(), l = [];
    items.forEach((x) => { if (isPack(x)) (P[x.id] || []).forEach((f) => l.push({filename: f[0], id: x.id + '/' + f[2], bytes: f[1], links: [f[2]], status: 'downloaded'})); });
    return matchOwn(l, q, max);
  }
  // the whole library, read once in 10 minutes
  let ownRun = null;
  function own(o) {
    if (ownCache && Date.now() - ownCache.at <= 600000 && ownCache.tok === token()) return Promise.resolve(ownCache.items);
    // 11.17.0: the names of a title are asked side by side, and each read the whole library: one reading for all of them.
    // Whoever leaves stops waiting; the reading goes on for the others
    if (!ownRun || ownRun.tok !== token()) { const run = ownRun = {tok: token(), p: readOwn().finally(() => { if (ownRun === run) ownRun = null; })}; run.p.catch(() => null); }
    const p = ownRun.p, s = o && o.signal;
    if (!s) return p;
    const no = () => Object.assign(fail('closed'), {name: 'AbortError'});
    return s.aborted ? Promise.reject(no()) : new Promise((y, n) => { s.addEventListener('abort', () => n(no()), {once: true}); p.then(y, n); });
  }
  async function readOwn() {
    const tok = token();
    let bad = 0;
    const got = (p) => p.catch(() => { bad++; return []; });
    // 11.15.4 (owner: every source, in full): the whole library, not its newest 100. A page holds up to 5000 rows; the
    // next one is asked only when a page came full
    const all = async (path, pages) => { const l = []; for (let p = 1; p <= pages; p++) { const r = await rdFetch(path + '?limit=' + LIB_PAGE + (p > 1 ? '&page=' + p : '')).catch((e) => { if (p > 1) return []; throw e; }); if (!Array.isArray(r)) break; l.push(...r); if (r.length < LIB_PAGE) break; } return l; };
    const [tor, dl] = await Promise.all([got(all('/torrents', 4)), got(all('/downloads', 4))]);
    const items = [].concat(Array.isArray(dl) ? dl : [], Array.isArray(tor) ? tor : []);
    // 11.6.0: a failed or cut-short read (the viewer left the search) is not kept: it made every search for 10 minutes empty
    if (bad === 2) throw fail('rd_search', 'Real-Debrid');
    if (!bad && tok === token()) { ownCache = {at: Date.now(), items, tok}; indexPacks(items); }
    return items;
  }
  // 11.16.0: the account's own files of one title, for the link list of a film / an episode (until now only the general search
  // looked there). A pack that carries the title's name is opened here, so its row is the episode itself
  async function ownRows(req, o) {
    if (!G.TNMyLib) await TN.load('mylib');
    const M = G.TNMyLib, items = await own(o), tv = req.type === 'tv' && req.episode != null, seen = new Set(), out = [], names = [req.title, req.original].concat(req.alts || []).filter(Boolean).slice(0, 12);
    const add = (label, size, link, more, url, file) => {
      const k = String(label).toLowerCase() + '|' + size;      // (a download and the torrent it came from are one row)
      if (seen.has(k) || (tv && !M.isEpisode(file || label, req, more))) return;
      seen.add(k); out.push({label, atext: label + ' ' + (more || ''), size, status: 'cached', addon: 'Real-Debrid', lazy: Object.assign({by: 'rd', name: label}, link ? {link} : {url})});
    };
    const opened = new Set();
    for (const n of names) {
      for (const x of matchOwn(items, n, 300)) {
        if (x.pack) opened.add(x.id);
        else if (VIDEO_RE.test(x.title) && (x.url || x.link)) add(x.title, x.size, x.link || '', '', x.url);
      }
      matchPacks(items, n, 300).forEach((x) => add(x.title, x.size, x.link, ''));
    }
    await Promise.all([...opened].slice(0, 12).map((id) => packFiles(id).then((fs) => { const nm = String((items.find((x) => String(x.id) === id) || {}).filename || ''); fs.forEach((f) => add(M.fullName(f[0], nm), f[1], f[2], nm, '', f[0])); }, () => null)));
    return out;
  }
  // a row of ownRows -> its address (sources.js: found inside the player)
  async function openItem(x) {
    if (x.url) return {url: x.url, name: x.name};
    const u = await rdFetch('/unrestrict/link', {method: 'POST', body: form({link: x.link})});
    if (!/^https:\/\//i.test(u.download || '')) throw fail('no_link', t('rd_fail', 'no_link'));
    return {url: String(u.download), name: String(u.filename || x.name || ''), size: Number(u.filesize) || 0, mime: String(u.mimeType || '')};
  }
  async function search(q, o) {
    if (!hasToken()) return [];
    o = o || {};
    // 11.11.0: the cache belongs to the token it was read with: after a sign-out / another account (or a token from sync)
    // the search showed the former account's library for up to 10 minutes
    const items = await own(o), a = matchOwn(items, q, o.limit), have = new Set(a.map((x) => x.title));
    return attachOpen(a.concat(matchPacks(items, q, o.limit).filter((x) => !have.has(x.title))));
  }
  // 11.15.4: a pack (a season, a collection) of the library was found and dropped, because it has no single file to play:
  // a press lists its videos, in order
  async function openPack(x) {
    // (the links go with the chosen files, one each; another number of links = a packed archive, nothing to play)
    const vids = (await packFiles(x.id)).map((f) => ({title: f[0], size: f[1], link: f[2]}))
      .sort((a, b) => a.title.localeCompare(b.title, undefined, {numeric: true}));
    if (!vids.length) throw fail('no_link', t('rd_fail', 'no_link'));
    if (vids.length === 1 || !TN.modal) return openOwn(vids[0]);
    TN.modal(`<div class="detail one"><div><h3 dir="auto">${esc(x.title)}</h3><div class="links rd_pack" style="flex-direction:column;align-items:stretch">` +
      vids.map((f, k) => `<button class="btn ghost" data-i="${k}" dir="auto" style="text-align:start;white-space:normal;overflow-wrap:anywhere">${esc(f.title)}${f.size ? ' · ' + sizeOf(f.size) : ''}</button>`).join('') + '</div></div></div>');
    document.querySelectorAll('.rd_pack button').forEach((b) => { b.onclick = () => { if (TN.closeModal) TN.closeModal(); openOwn(vids[+b.getAttribute('data-i')]).catch(sayBad); }; });
  }
  const sayBad = (e) => { if (TN.toast) TN.toast((e && e.message) || t('rd_none'), {kind: 'error'}); };
  const LIB_PAGE = 2500;
  const attachOpen = (rows) => rows.map((x) => (x.url || x.link ? Object.assign({}, x, {sub: x.size ? sizeOf(x.size) : '', open: () => openOwn(x).catch(sayBad)})
    : x.pack && x.id ? Object.assign({}, x, {sub: [x.size ? sizeOf(x.size) : '', t('rd_pack_n', x.pack)].filter(Boolean).join(' · '), open: () => openPack(x).catch(sayBad)}) : x));
  const sizeOf = (b) => (b >= 1073741824 ? (b / 1073741824).toFixed(1) + ' GB' : Math.round(b / 1048576) + ' MB');
  // for the Services page: {on, text}
  const state = () => ({on: hasToken(), text: hasToken() ? t('rd_saved') : t('rd_none'), keyMode: keyMode(), torrentio: torrentioOn()});

  TN.registerProvider('rd', {kinds: ['source', 'search'], label: 'Real-Debrid', sources, hasToken, setToken, signOut, user, magnet, resolve,
    deviceStart, devicePoll, state, keyMode, markDead, api: rdFetch, fresh, settingsPanel, servicesPanel: settingsPanel, pollDelay, isVideo, search, matchOwn, openItem, ownRows,
    release, sweep, journal: jrn, coreOn,
    // V10 DRIVES: a link of a file host Real-Debrid supports, with the viewer's own account
    link: async (url, signal) => { const u = await rdFetch('/unrestrict/link', {method: 'POST', body: form({link: url}), signal}); if (!/^https:\/\//i.test(u.download || '')) throw fail('rd_link', t('rd_none')); return {url: u.download, name: String(u.filename || ''), size: Number(u.filesize) || 0, mime: String(u.mimeType || '')}; },
    budget: () => ({left: (rdCfg().bucketPerMin || 0) - (Date.now() - bucket.at < (rdCfg().windowMs || 60000) ? bucket.used : 0), pausedUntil: pauseUntil})});
  // V10 P2: the sweep of the journal (nothing is asked while the journal is empty or the flag is off)
  try {
    // V10 P5: a torrent kept ready by rdv.js (rdv_added, rdy) past its time goes too, also when no link list is opened
    const late = () => { const a = TN.get('rdv_added', {}) || {}; return hasToken() && Object.keys(a).some((k) => a[k] && a[k].rdy && a[k].rdy <= Date.now()); };
    const tick = () => { sweep().catch(() => 0); try { if (late() && TN.load) Promise.resolve(TN.load('rdv')).then(() => G.TNRdv && G.TNRdv.sweep()).catch(() => 0); } catch (e) { /* the next tick */ } };
    const t1 = setTimeout(tick, 8000), t2 = setInterval(tick, (((G.TNLinkSpec && G.TNLinkSpec.journal) || {}).sweepEveryMin || 10) * 60000);
    [t1, t2].forEach((x) => { if (x && x.unref) x.unref(); });
    if (G.addEventListener) G.addEventListener('pagehide', tick);
  } catch (e) { /* no timers here */ }
})(typeof self !== 'undefined' ? self : globalThis);
