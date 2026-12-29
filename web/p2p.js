/* TeleNova web 7.2 (4יב) - torrent rows on THIS device's engine (window.TNP2P). Loaded by TN.load('p2p').
// No torrent source and no indexer is added. Engines, in this order ('auto'):
//   1) native: libtorrent inside the Android app (TeleNovaNative.torrent, TorrentCore.java): every kind of peer;
//   2) TorrServer at the url the viewer sets (an https page reaches only http://localhost - mixed content otherwise);
//   3) WebTorrent (website, iPhone, Mac), loaded on first use from a pinned jsDelivr version. It reaches only WebRTC peers
//      and web seeds (many swarms have none: honest reason no_browser_peers). 11.16.0: it plays: its pieces go through the
//      Telegram pipe (tgplay.js openSource), so the page's video, the compat engine and the apps' own players read them.
// 1 and 3 are asked only at a press (onPress): press(row, {q, say, signal}) finds the peers, picks the file, waits for the
// first pieces and says what happens; a list never contacts a swarm through them.
// Every swarm contact (check or play) is P2P activity: nothing runs before the device enable (torrent_p2p), the
// one-time notice (torrent_notice_ok) and, when asked for, the VPN rule. Pure decisions live in torrent.js.
// ES2019.
*/
(function (G) {
  'use strict';
  const TN = G.TN, T = G.TNTorrent;
  if (!TN || !T) return;
  const t = (k, ...a) => TN.t(k, ...a);
  const WT_URL = 'https://cdn.jsdelivr.net/npm/webtorrent@1.9.7/webtorrent.min.js';   // pinned (UMD build, global WebTorrent)
  // 11.11.0: Subresource Integrity (the file was loaded with none). sha384 of package/webtorrent.min.js inside the npm
  // tarball webtorrent-1.9.7.tgz, whose own sha512 matched the registry's dist.integrity; jsDelivr /npm/ serves that file as is
  const WT_SRI = 'sha384-oTt61We1oRUzsoC+3lcnJwVr/urtAOUZKXBN79Ybx/Qi/p83arPTRVE0/3F6r3Bi';
  const set = (k) => { try { const v = TN.get(k, T.DEFAULTS[k]); return v == null ? T.DEFAULTS[k] : v; } catch (e) { return T.DEFAULTS[k]; } };
  const v10 = () => { try { const o = TN.get('link_v10_p2p', null); return G.TNLink ? G.TNLink.flag('p2p', o) : o === true; } catch (e) { return false; } };   // V10 P8
  const https = () => G.location && G.location.protocol === 'https:';
  let activity = 0;                                // swarm contacts this session (checks + plays)
  let vpnSeen = null;                              // true | false from the app; null = not known (a page in a browser cannot tell)
  // 11.18.0: "only through a VPN": the apps ask the system (Android: the active network's transport, iPhone / Mac: a tunnel
  // interface). That says a VPN is on, not which one. Asked again at every press, and all the time a torrent is open.
  const canVpn = () => { const N = G.TeleNovaNative; return !!(N && typeof N.vpn === 'function'); };
  const askVpn = () => (canVpn() ? Promise.resolve().then(() => G.TeleNovaNative.vpn()).then((v) => { vpnSeen = typeof v === 'boolean' ? v : null; return vpnSeen; }, () => { vpnSeen = null; return null; }) : Promise.resolve(null));
  let vpnT = 0;
  function guardVpn() {
    clearInterval(vpnT); vpnT = 0;
    if (set('torrent_vpn_required') !== true || !openSessions.size) return;
    vpnT = setInterval(() => {
      if (!openSessions.size || set('torrent_vpn_required') !== true) { clearInterval(vpnT); vpnT = 0; return; }
      askVpn().then((v) => { if (v === true || !openSessions.size || set('torrent_vpn_required') !== true) return; closeAll(); if (TN.toast) TN.toast(t('p2p_vpn_lost'), {kind: 'err'}); });
    }, 4000);
  }

  TN.i18n.add({
    he: {
      p2p_title: 'ניגון טורנטים', p2p_on: 'לנגן טורנטים במכשיר הזה', p2p_srv: 'כתובת TorrServer שלי', p2p_wt: 'מנוע הדפדפן (WebTorrent)',
      p2p_up: 'הגבלת העלאה (KB/s, 0 = ללא)', p2p_cache: 'מטמון (MB)', p2p_keep: 'לשמור אחרי הצפייה', p2p_vpn: 'לנגן רק דרך VPN',
      p2p_vpn_note: 'דפדפן לא יכול לזהות VPN, ולכן עם האפשרות הזו טורנטים לא ינוגנו כאן. באפליקציות של BN Stream הזיהוי עובד.',
      p2p_vpn_app: 'האפליקציה בודקת שפועל VPN במכשיר (לא איזה). אם הוא מתנתק באמצע, הטורנט נעצר.', p2p_vpn_on: 'VPN פועל עכשיו', p2p_vpn_off: 'VPN לא פועל עכשיו', p2p_vpn_lost: 'ה-VPN התנתק, לכן ניגון הטורנט נעצר',
      p2p_notice: 'ניגון טורנט חושף את כתובת ה-IP שלך לעמיתים ומעלה נתונים בזמן הצפייה; האחריות לתוכן עליך.',
      p2p_notice_ok: 'הבנתי', p2p_notice_go: 'אישור', p2p_cancel: 'ביטול', p2p_srv_bad: 'כתובת לא תקינה', p2p_srv_mixed: 'מדף https אפשר רק http://localhost',
      p2p_ai_mkv: 'כתוביות AI לא זמינות לקובץ הזה (MKV)', p2p_count: 'פעולות P2P בהפעלה הזו: %s',
      p2p_find: 'מחפש עמיתים…', p2p_find_n: 'מחפש עמיתים… (%s)', p2p_buf: 'מוריד את ההתחלה: %s% · %s עמיתים · %s MB/s', p2p_which: 'איזה קובץ לנגן?',
      p2p_eng: 'המנוע במכשיר הזה: %s', p2p_eng_native: 'מובנה באפליקציה, כל סוגי העמיתים', p2p_eng_webtorrent: 'דפדפן, רק עמיתים שתומכים ב-WebRTC. לטורנטים רבים אין כאלה, ואז עדיף Real-Debrid או TorBox',
      p2p_eng_torrserver: 'TorrServer', p2p_eng_none: 'אין'},
    en: {
      p2p_title: 'Torrent playback', p2p_on: 'Play torrents on this device', p2p_srv: 'My TorrServer url', p2p_wt: 'Browser engine (WebTorrent)',
      p2p_up: 'Upload limit (KB/s, 0 = none)', p2p_cache: 'Cache (MB)', p2p_keep: 'Keep after watching', p2p_vpn: 'Play only through a VPN',
      p2p_vpn_note: 'A browser cannot detect a VPN, so with this on torrents do not play here. In the BN Stream apps the check works.',
      p2p_vpn_app: 'The app checks that a VPN is on (not which one). If it drops in the middle, the torrent stops.', p2p_vpn_on: 'A VPN is on now', p2p_vpn_off: 'No VPN is on now', p2p_vpn_lost: 'The VPN disconnected, so the torrent was stopped',
      p2p_notice: 'Torrent streaming shares your IP with peers and uploads while you watch; you are responsible for the content.',
      p2p_notice_ok: 'I understand', p2p_notice_go: 'OK', p2p_cancel: 'Cancel', p2p_srv_bad: 'Not a valid url', p2p_srv_mixed: 'An https page can reach only http://localhost',
      p2p_ai_mkv: 'AI subtitles unavailable for this file (MKV)', p2p_count: 'P2P actions this session: %s',
      p2p_find: 'Looking for peers…', p2p_find_n: 'Looking for peers… (%s)', p2p_buf: 'Loading the start: %s% · %s peers · %s MB/s', p2p_which: 'Which file to play?',
      p2p_eng: 'Engine on this device: %s', p2p_eng_native: 'built into the app, every kind of peer', p2p_eng_webtorrent: 'browser, WebRTC peers only. Many torrents have none; Real-Debrid or TorBox is better then',
      p2p_eng_torrserver: 'TorrServer', p2p_eng_none: 'none'},
    ru: {
      p2p_title: 'Воспроизведение торрентов', p2p_on: 'Играть торренты на этом устройстве', p2p_srv: 'Адрес моего TorrServer', p2p_wt: 'Движок браузера (WebTorrent)',
      p2p_up: 'Лимит отдачи (KB/s, 0 = без)', p2p_cache: 'Кэш (MB)', p2p_keep: 'Хранить после просмотра', p2p_vpn: 'Только через VPN',
      p2p_vpn_note: 'Браузер не может определить VPN, поэтому с этой опцией торренты здесь не играют. В приложениях BN Stream проверка работает.',
      p2p_vpn_app: 'Приложение проверяет, что VPN включён (но не какой). Если он отключится, торрент остановится.', p2p_vpn_on: 'VPN сейчас включён', p2p_vpn_off: 'VPN сейчас выключен', p2p_vpn_lost: 'VPN отключился, торрент остановлен',
      p2p_notice: 'Торрент-стриминг раскрывает ваш IP пирам и отдаёт данные во время просмотра; ответственность за контент на вас.',
      p2p_notice_ok: 'Понимаю', p2p_notice_go: 'OK', p2p_cancel: 'Отмена', p2p_srv_bad: 'Неверный адрес', p2p_srv_mixed: 'Со страницы https доступен только http://localhost',
      p2p_ai_mkv: 'AI-субтитры недоступны для этого файла (MKV)', p2p_count: 'P2P-действий за сеанс: %s',
      p2p_find: 'Поиск пиров…', p2p_find_n: 'Поиск пиров… (%s)', p2p_buf: 'Загрузка начала: %s% · пиров: %s · %s MB/s', p2p_which: 'Какой файл играть?',
      p2p_eng: 'Движок на этом устройстве: %s', p2p_eng_native: 'встроен в приложение, любые пиры', p2p_eng_webtorrent: 'браузер, только WebRTC-пиры. У многих торрентов их нет, тогда лучше Real-Debrid или TorBox',
      p2p_eng_torrserver: 'TorrServer', p2p_eng_none: 'нет'},
  });

  // ---------------------------------------------------------------- engines
  let srvCache = null, wtCache = null;
  function torrServerEngine() {
    const url = String(set('torrserver_url') || '').trim();
    if (!url) return null;
    // the cache key holds every input of the adapter (keep-after, https), and an unusable url is never handed out
    const keep = set('torrent_keep') === 'keep', key = url + '|' + keep + '|' + https();
    if (!srvCache || srvCache.key !== key) srvCache = {key, eng: T.torrServer({url, https: https(), fetch: (u, o) => fetch(u, o), keepAfter: keep, v10})};
    return srvCache.eng.usable ? srvCache.eng : null;
  }
  function loadWt() {
    if (G.WebTorrent) return Promise.resolve(G.WebTorrent);
    return Promise.resolve(TN.loadScript(WT_URL, WT_SRI)).then(() => G.WebTorrent);   // 11.11.0: with its integrity
  }
  // peers are found through WebSocket trackers in a browser (udp:// and http:// ones cannot be reached from a page).
  // Finding peers only: no index, no search. The page's CSP names the same hosts
  const WSS = ['wss://tracker.openwebtorrent.com', 'wss://tracker.webtorrent.dev', 'wss://tracker.btorrent.xyz', 'wss://tracker.files.fm:7073/announce'];
  const magnetOf = (row, more) => 'magnet:?xt=urn:btih:' + row.hash + (row.trackers || []).concat(more || []).filter((x, i, l) => l.indexOf(x) === i).map((x) => '&tr=' + encodeURIComponent(x)).join('') +
    (row.webseeds || []).map((x) => '&ws=' + encodeURIComponent(x)).join('');
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const gone = (io) => !!(io && io.signal && io.signal.aborted);
  const tell = (io, x) => { try { if (io && io.say) io.say(x); } catch (e) { /* the page's */ } };
  const FIND_MS = 60000, STALL_MS = 60000, HEAD = 3 << 20, TAIL = 1 << 20;
  const mbs = (n) => (Math.max(0, Number(n) || 0) / 1048576).toFixed(1);
  const pct = (a, b) => (b > 0 ? Math.min(100, Math.floor(a * 100 / b)) : 0);

  // ---------------------------------------------------------------- which file of the torrent
  const VID = /\.(mkv|mp4|m4v|avi|ts|m2ts|mts|webm|mov|mpg|mpeg|wmv|flv|ogv|3gp)$/i;
  // several films / episodes and nothing says which: the viewer is asked (null = left)
  function askFile(files, io) {
    if (typeof document === 'undefined') return Promise.resolve(files[0].i);
    return new Promise((res) => {
      const box = document.createElement('div');
      box.className = 'modal p2p_files'; box.setAttribute('role', 'dialog'); box.style.zIndex = '4000';
      box.innerHTML = `<div class="sheet sz-s" style="padding:16px 18px;gap:10px"><h3>${TN.esc(t('p2p_which'))}</h3><div class="links" style="flex-direction:column;align-items:stretch;max-height:60vh;overflow:auto"></div>` +
        `<button class="btn ghost" data-x>${TN.esc(t('p2p_cancel'))}</button></div>`;
      const end = (v) => { box.remove(); res(v); };
      const list = box.querySelector('.links');
      files.forEach((f) => {
        const b = document.createElement('button');
        b.className = 'btn ghost'; b.dir = 'ltr'; b.style.textAlign = 'left'; b.style.whiteSpace = 'normal'; b.style.overflowWrap = 'anywhere';
        b.textContent = String(f.name).split('/').pop() + (f.size > 0 ? ' · ' + (f.size / 1073741824).toFixed(2) + ' GB' : '');
        b.onclick = () => end(f.i);
        list.appendChild(b);
      });
      box.querySelector('[data-x]').onclick = () => end(null);
      if (io && io.signal) io.signal.addEventListener('abort', () => end(null), {once: true});
      document.body.appendChild(box);
      const first = list.querySelector('button'); if (first) first.focus();
    });
  }
  // -> {i, f} | {why} | null (the viewer left)
  async function choose(files, row, q, io) {
    const vids = files.map((f, i) => ({i, name: f.name, size: f.size})).filter((f) => VID.test(f.name) && !/\bsample\b/i.test(f.name));
    const named = row.fileIdx >= 0 || (row.file && vids.some((f) => String(f.name).split('/').pop() === row.file));
    const top = vids.reduce((m, f) => Math.max(m, f.size), 0), big = vids.filter((f) => f.size * 5 >= top);
    if (!named && !(q && (q.episode != null || (q.type === 'movie' && q.title))) && big.length > 1) {
      const i = await (io && io.choose ? io.choose(big) : askFile(big.sort((a, b) => String(a.name).localeCompare(String(b.name), 'en', {numeric: true})), io));
      return i == null ? null : {i, f: files[i]};
    }
    const v = T.verdict({files, peers: 9, seeds: 9}, row, q, {min: 1, size: false});
    return v.state === 'verified' ? {i: v.fileIdx, f: files[v.fileIdx]} : {why: v.why};
  }

  // ---------------------------------------------------------------- 1) the engine inside the Android app
  let natCache = null;
  const natApi = () => { const n = G.TeleNovaNative && G.TeleNovaNative.torrent; return n && n.v >= 1 && typeof n.call === 'function' ? n : null; };
  function nativeEngine() {
    const N = natApi();
    if (!N) return null;
    if (natCache) return natCache;
    const up = () => Math.max(0, set('torrent_up_kbps') | 0);
    natCache = {
      name: 'native', usable: true, onPress: true,
      detect: () => N.call({do: 'caps'}).then((r) => !!(r && r.v), () => false),
      async check(row) {
        const m = await N.call({do: 'meta', link: magnetOf(row), ms: T.META_MS || 10000, up: up()});
        N.call({do: 'close', hash: row.hash}).catch(() => null);
        return m && m.files ? {files: m.files, peers: Math.max(m.peers, 1), seeds: m.seeds, eng: 'native'} : {error: (m && m.error) || 'engine_error'};
      },
      async press(row, o) {
        const hash = row.hash, close = () => { N.call({do: 'close', hash}).catch(() => null); };
        const out = (why) => { close(); return {why}; };
        tell(o, t('p2p_find'));
        let m = null;
        for (const t0 = Date.now(); !(m && m.files);) {
          m = await N.call({do: 'meta', link: magnetOf(row), ms: 4000, up: up()}).catch(() => null);
          if (gone(o)) return out('aborted');
          if (!m || (m.error && m.error !== 'timeout')) return out('engine_error');
          if (m.files) break;
          tell(o, t('p2p_find_n', m.peers | 0));
          if (Date.now() - t0 > FIND_MS) return out(m.peers > 0 ? 'no_metadata' : 'no_peers');
        }
        const c = await choose(m.files, row, o && o.q, o);
        if (!c || gone(o)) return out('aborted');
        if (c.why) return out(c.why);
        const op = await N.call({do: 'open', hash, idx: c.i}).catch(() => null);
        if (!op || !op.url) return out((op && op.error) || 'engine_error');
        let last = -1, at = Date.now(), st = null;
        for (;;) {
          st = await N.call({do: 'stat', hash}).catch(() => null);
          if (gone(o)) return out('aborted');
          if (!st || st.error) return out('engine_error');
          if (st.ready) break;
          if (st.done !== last) { last = st.done; at = Date.now(); }
          if (Date.now() - at > STALL_MS) return out('no_peers');
          tell(o, t('p2p_buf', pct(st.have, st.need), st.peers | 0, mbs(st.rate)));
          await sleep(400);
        }
        return {url: op.url, name: c.f.name, size: op.size || c.f.size, mime: '', peers: st.peers | 0, close, eng: 'native'};
      },
      setLimits() {},
    };
    return natCache;
  }

  // ---------------------------------------------------------------- 3) WebTorrent
  // the pieces are kept in IndexedDB (WebTorrent's own browser store keeps a whole film in memory: a phone closes the page);
  // the last ones stay in memory too. Everything goes when the stream is closed; what a killed page left goes at the next use
  const DB = 'tn_tor_', MEM = 48 << 20;
  const sweepDb = () => { try { if (G.indexedDB && indexedDB.databases) indexedDB.databases().then((l) => l.forEach((d) => { if (d.name && d.name.indexOf(DB) === 0 && !liveDb.has(d.name)) indexedDB.deleteDatabase(d.name); }), () => null); } catch (e) { /* later */ } };
  const liveDb = new Set();
  function PieceStore(chunkLength) {
    if (!(this instanceof PieceStore)) return new PieceStore(chunkLength);
    this.chunkLength = chunkLength; this.closed = false;
    const mem = new Map(), name = DB + Math.random().toString(36).slice(2); let bytes = 0, disk = true;
    liveDb.add(name);
    const db = new Promise((res, rej) => {
      let r; try { r = indexedDB.open(name, 1); } catch (e) { rej(e); return; }
      r.onupgradeneeded = () => r.result.createObjectStore('p');
      r.onsuccess = () => { r.result.onversionchange = () => { if (this.closed) r.result.close(); }; res(r.result); };
      r.onerror = () => rej(r.error);
    });
    db.catch(() => { disk = false; });
    const keep = (i, b) => {
      if (mem.has(i)) { bytes -= mem.get(i).length; mem.delete(i); }
      mem.set(i, b); bytes += b.length;
      if (disk) for (const k of mem.keys()) { if (bytes <= MEM || k === i) break; bytes -= mem.get(k).length; mem.delete(k); }
    };
    this.put = (i, buf, cb) => {
      if (this.closed) { cb(new Error('closed')); return; }
      const b = new Uint8Array(buf);                       // a copy: the engine uses its buffer again
      const noDisk = () => { disk = false; if (bytes > 8 * MEM) { cb(new Error('no_space')); return; } keep(i, b); cb(null); };
      db.then((d) => { const x = d.transaction('p', 'readwrite'); x.objectStore('p').put(b, i); x.oncomplete = () => { keep(i, b); cb(null); }; x.onabort = x.onerror = noDisk; }).catch(noDisk);
    };
    this.get = (i, opts, cb) => {
      if (typeof opts === 'function') { cb = opts; opts = null; }
      const give = (b) => { const a = (opts && opts.offset) || 0, n = opts && opts.length != null ? opts.length : b.length - a; cb(null, wrap(b.subarray(a, a + n))); };
      if (mem.has(i)) { const b = mem.get(i); mem.delete(i); mem.set(i, b); give(b); return; }
      db.then((d) => { const r = d.transaction('p').objectStore('p').get(i); r.onsuccess = () => { if (r.result) { keep(i, r.result); give(r.result); } else cb(new Error('not found')); }; r.onerror = () => cb(r.error); }).catch((e) => cb(e));
    };
    this.close = (cb) => {
      this.closed = true; mem.clear(); bytes = 0;
      db.then((d) => { d.close(); indexedDB.deleteDatabase(name); liveDb.delete(name); }).catch(() => null).then(() => cb && cb(null));
    };
    this.destroy = this.close;
  }
  // (WebTorrent sends pieces to other peers as its own Buffer; a plain Uint8Array over the same bytes serves both)
  const wrap = (u) => u;
  function webTorrentEngine() {
    if (set('torrent_wt') !== true && set('torrent_engine') !== 'webtorrent') return null;
    if (typeof G.RTCPeerConnection !== 'function' && !G.WebTorrent && typeof document !== 'undefined') return null;
    if (wtCache) return wtCache;
    let client = null;
    const up = () => Math.max(0, set('torrent_up_kbps') | 0) * 1024 || -1;
    const cli = () => loadWt().then((W) => { if (!client) { client = new W({maxConns: 40, uploadLimit: up()}); client.on('error', () => { client = null; }); sweepDb(); } return client; });
    const drop = (tor) => { try { if (tor && !tor.destroyed) tor.destroy({destroyStore: true}); } catch (e) { /* gone */ } };
    const add = (c, row) => {
      try { const old = c.get && c.get(row.hash); if (old) drop(old); } catch (e) { /* none */ }      // an earlier one of the same hash would make add() fail as a duplicate
      const tor = c.add(magnetOf(row, WSS), {store: PieceStore, storeCacheSlots: 0, destroyStoreOnDestroy: true, maxWebConns: 6});
      // nothing is wanted before a file is chosen (WebTorrent selects the whole torrent)
      tor.on('metadata', () => { try { tor.deselect(0, tor.pieces.length - 1, false); } catch (e) { /* gone */ } });
      return tor;
    };
    const filesOf = (tor) => tor.files.map((f) => ({name: f.path || f.name, size: f.length}));
    // one file of a torrent as a part source (tgplay.openSource)
    function sourceOf(tor, f) {
      const pl = tor.pieceLength, last = tor.pieces.length - 1, AHEAD = Math.max(4, Math.min(200, Math.ceil((48 << 20) / pl)));
      const endP = Math.floor((f.offset + f.length - 1) / pl);
      let win = null;
      const have = (a, b) => { for (let i = a; i <= b; i++) if (!tor.bitfield.get(i)) return false; return true; };
      const window_ = (a) => {                              // one low-priority selection ahead of the player, moved as it reads
        if (win && a >= win.a && a <= win.a + (win.n >> 1)) return;
        if (win) { try { tor.deselect(win.a, win.b, 1); } catch (e) { /* done */ } }
        win = {a, b: Math.min(endP, a + AHEAD), n: AHEAD};
        tor.select(win.a, win.b, 1);
      };
      const wait = async (a, b, stop) => {
        if (have(a, b)) return;
        tor.select(a, b, 5); tor.critical(a, b);
        for (const t0 = Date.now(); !have(a, b);) {
          if (tor.destroyed) throw Object.assign(new Error('TGPLAY_GONE'), {code: 'TGPLAY_GONE'});
          if (stop && stop.aborted) throw Object.assign(new Error('TGPLAY_STOPPED'), {code: 'TGPLAY_STOPPED'});
          if (Date.now() - t0 > 90000) throw Object.assign(new Error('TGPLAY_TIMEOUT'), {code: 'TGPLAY_TIMEOUT'});
          await sleep(80);
        }
      };
      const piece = (i, offset, length) => new Promise((ok, no) => tor.store.get(i, {offset, length}, (e, b) => (e ? no(e) : ok(b))));
      return {
        size: f.length, name: String(f.name || ''), mime: '',
        async readPart(i, size, stop) {
          const from = f.offset + i * size, to = Math.min(f.offset + f.length, from + size), out = new Uint8Array(Math.max(0, to - from));
          if (!out.length) return out;
          const a = Math.floor(from / pl), b = Math.min(last, Math.floor((to - 1) / pl));
          window_(a);
          await wait(a, b, stop);
          for (let p = a; p <= b; p++) {
            const s = Math.max(from, p * pl), e = Math.min(to, (p + 1) * pl);
            out.set(await piece(p, s - p * pl, e - s), s - from);
          }
          return out;
        },
        // the start and the end of the file (an MP4 / MKV index sits there), asked first
        need() { const A = [Math.floor(f.offset / pl), Math.floor((f.offset + Math.min(f.length, HEAD) - 1) / pl)], B = [Math.max(A[1] + 1, Math.floor((f.offset + Math.max(0, f.length - TAIL)) / pl)), endP]; return B[0] <= B[1] ? [A, B] : [A]; },
        have,
      };
    }
    wtCache = {
      name: 'webtorrent', usable: true, onPress: true,
      detect: () => Promise.resolve(true),
      check(row, signal) {
        return cli().then((c) => new Promise((res) => {
          let tor = null, over = false, tm = 0;
          // its own timer (T.META_MS): a check that times out leaves the swarm at once, not when the sheet closes
          const done = (v) => { if (over) return; over = true; clearTimeout(tm); drop(tor); res(v); };
          tm = setTimeout(() => done({error: 'timeout'}), T.META_MS || 10000);
          try { tor = add(c, row); } catch (e) { done({error: 'engine_error'}); return; }
          if (signal) { if (signal.aborted) { done({error: 'timeout'}); return; } signal.addEventListener('abort', () => done({error: 'timeout'}), {once: true}); }
          tor.on('error', () => done({error: 'engine_error'}));
          tor.on('metadata', () => setTimeout(() => {
            const n = tor.numPeers | 0;
            done({files: filesOf(tor), peers: n, seeds: n, browserPeers: n, eng: 'webtorrent'});
          }, 3000));
        }));
      },
      async press(row, o) {
        tell(o, t('p2p_find'));
        const c = await cli().catch(() => null);
        if (!c) return {why: 'engine_error'};
        if (gone(o)) return {why: 'aborted'};
        let tor = null, bad = '';
        try { tor = add(c, row); } catch (e) { return {why: 'engine_error'}; }
        tor.on('error', (e) => { bad = /no_space/.test(String(e && e.message)) ? 'no_space' : 'engine_error'; });
        const out = (why) => { drop(tor); return {why}; };
        for (const t0 = Date.now(); !tor.ready;) {
          if (gone(o)) return out('aborted');
          if (bad) return out(bad);
          if (Date.now() - t0 > FIND_MS) return out(tor.numPeers > 0 ? 'no_metadata' : 'no_browser_peers');
          await sleep(200);
          tell(o, t('p2p_find_n', tor.numPeers | 0));
        }
        const pick = await choose(filesOf(tor), row, o && o.q, o);
        if (!pick || gone(o)) return out('aborted');
        if (pick.why) return out(pick.why);
        const f = tor.files[pick.i];
        try { const e = G.navigator.storage && navigator.storage.estimate ? await navigator.storage.estimate() : null; if (e && e.quota > 0 && e.quota - e.usage < Math.min(f.length, 300 << 20)) return out('no_space'); } catch (e) { /* unknown */ }
        const src = sourceOf(tor, f), need = src.need();
        let total = 0; need.forEach(([a, b]) => { total += b - a + 1; tor.select(a, b, 5); tor.critical(a, b); });
        for (let last = -1, at = Date.now(); ;) {
          let n = 0; need.forEach(([a, b]) => { for (let i = a; i <= b; i++) if (tor.bitfield.get(i)) n++; });
          if (n >= total) break;
          if (gone(o)) return out('aborted');
          if (bad) return out(bad);
          if (tor.downloaded !== last) { last = tor.downloaded; at = Date.now(); }
          if (Date.now() - at > STALL_MS) return out(tor.numPeers > 0 ? 'no_peers' : 'no_browser_peers');
          tell(o, t('p2p_buf', pct(n, total), tor.numPeers | 0, mbs(tor.downloadSpeed)));
          await sleep(300);
        }
        src.mime = mimeOf(src.name);
        return {tg: {source: src, name: src.name, size: src.size}, name: pick.f.name, size: f.length, mime: src.mime, peers: tor.numPeers | 0, close: () => drop(tor), eng: 'webtorrent'};
      },
      setLimits() { if (client) try { client.throttleUpload(up()); } catch (e) { /* old build */ } },
    };
    return wtCache;
  }
  const MIME = {mkv: 'video/x-matroska', webm: 'video/webm', mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', avi: 'video/x-msvideo', ts: 'video/mp2t', m2ts: 'video/mp2t', mts: 'video/mp2t',
    flv: 'video/x-flv', wmv: 'video/x-ms-wmv', mpg: 'video/mpeg', mpeg: 'video/mpeg', ogv: 'video/ogg', '3gp': 'video/3gpp'};
  const mimeOf = (n) => MIME[String((/\.([a-z0-9]{2,4})$/i.exec(String(n || '')) || [])[1] || '').toLowerCase()] || 'video/mp4';
  function engine() {
    const pick = set('torrent_engine');
    if (pick === 'webtorrent') return webTorrentEngine();
    if (pick === 'torrserver') return torrServerEngine();
    if (pick === 'native') return nativeEngine();
    return nativeEngine() || torrServerEngine() || webTorrentEngine();
  }
  function device() {
    return {on: set('torrent_p2p') === true, noticeAt: Number(set('torrent_notice_ok')) || 0, vpnRequired: set('torrent_vpn_required') === true,
      vpn: vpnSeen, engine: engine(), onActivity: () => { activity++; }};
  }
  const routeOf = (row) => T.routeOf(row, device());

  // ---------------------------------------------------------------- the one-time notice (a tick box, per device)
  function askNotice() {
    if (Number(set('torrent_notice_ok')) > 0) return Promise.resolve(true);
    if (typeof document === 'undefined') return Promise.resolve(false);
    return new Promise((res) => {
      const box = document.createElement('div');
      box.className = 'modal p2p_notice';
      box.setAttribute('role', 'dialog');
      box.style.zIndex = '4000';   // above an open sheet and the player
      box.innerHTML = `<div class="sheet sz-s" style="padding:16px 18px;gap:10px"><h3>${TN.esc(t('p2p_title'))}</h3><p>${TN.esc(t('p2p_notice'))}</p>` +
        `<label><input type="checkbox" id="p2p_ack"> ${TN.esc(t('p2p_notice_ok'))}</label><div class="links">` +
        `<button class="btn" id="p2p_go" disabled>${TN.esc(t('p2p_notice_go'))}</button><button class="btn ghost" id="p2p_no">${TN.esc(t('p2p_cancel'))}</button></div></div>`;
      document.body.appendChild(box);
      const ack = box.querySelector('#p2p_ack'), go = box.querySelector('#p2p_go');
      ack.onchange = () => { go.disabled = !ack.checked; };
      const end = (v) => { box.remove(); res(v); };
      go.onclick = () => { if (!ack.checked) return; TN.put('torrent_notice_ok', Date.now()); end(true); };
      box.querySelector('#p2p_no').onclick = () => end(false);
      ack.focus();
    });
  }

  // ---------------------------------------------------------------- the source sheet and the chain
  // kick: every torrent row gets a state at once (pending + reason); the top 3 are checked only behind the gate
  function kick(rows, o) {
    const dev = device();
    T.pending(rows, dev);
    if (T.gate(dev) || dev.engine.onPress) return Promise.resolve(rows);      // 11.16.0: the app's own engine and the browser's join a swarm only at a press
    // (before the check: a changed setting restarts the server's torrents)
    const lim = dev.engine && dev.engine.setLimits ? Promise.resolve().then(() => dev.engine.setLimits({torrent_up_kbps: set('torrent_up_kbps'), torrent_cache_mb: set('torrent_cache_mb')})).catch(() => null) : null;
    const sig = o && o.signal;
    // V10 P8: the list closed: the swarms kept for its rows are left (a moment later: a press closes it too)
    if (sig && dev.engine.release) { const bye = () => setTimeout(() => dev.engine.release(rows), 4000); if (sig.aborted) bye(); else sig.addEventListener('abort', bye, {once: true}); }
    // V10 P1: linkcore (the episode match of torrent.js) is loaded before the check; without it the old rule runs
    const lib = G.TNLink || !TN.loadScript ? Promise.resolve() : Promise.resolve(TN.loadScript('linkspec.js')).then(() => TN.loadScript('linkcore.js')).then(() => null, () => null);
    return lib.then(() => lim).then(() => T.checkTop(rows, dev.engine, dev, {q: o && o.q, signal: sig, onRow: o && o.onRow, metaMs: v10() ? T.META_V10 + 100 : 0}));
  }
  // open(row) -> {url, close} | {why}. A click on a torrent row with the device enabled shows the notice first.
  // o (V10 P8): {q: the request}: a row not checked yet is checked first (flag p2p)
  async function open(row, o) {
    if (set('torrent_vpn_required') === true) await askVpn();
    let dev = device();
    if (dev.on && !dev.noticeAt) { await askNotice(); dev = device(); }
    const why = T.gate(dev);
    if (why) return {why};
    activity++;
    closeAll();                                                // one stream at a time: the previous one leaves the swarm
    if (dev.engine.press) {
      let io = o || {}, tm = 0, lost = false;
      if (dev.vpnRequired && typeof AbortController === 'function') {       // the VPN may drop while peers are still looked for
        const ac = new AbortController(), up = io.signal;
        if (up) { if (up.aborted) ac.abort(); else up.addEventListener('abort', () => ac.abort(), {once: true}); }
        io = Object.assign({}, io, {signal: ac.signal});
        tm = setInterval(() => askVpn().then((v) => { if (v !== true) { lost = true; ac.abort(); } }), 4000);
      }
      const op = await dev.engine.press(row, io).catch(() => ({why: 'engine_error'}));
      clearInterval(tm);
      return lost && !(op && (op.url || op.tg)) ? {why: 'vpn_needed'} : hold(op);
    }
    let x = row;
    if (v10() && dev.engine.settle && !(row.p2p && row.p2p.state === 'verified')) {
      const c = await T.pressCheck(dev.engine, row, o && o.q);
      if (c.state !== 'verified') return {why: c.why};
      x = Object.assign({}, row, {p2p: c});
    }
    const op = await dev.engine.open(x);
    return hold(op);
  }
  function hold(op) {
    if (!op || !(op.url || op.tg)) return {why: (op && op.why) || 'engine_error'};
    if (typeof op.close === 'function') {
      const c0 = op.close;
      let shut = false;
      op.close = () => { if (shut) return null; shut = true; openSessions.delete(op); try { return c0(); } catch (e) { return null; } };
      openSessions.add(op);
      guardVpn();
    }
    return op;
  }
  // sessions still open on the engine (TorrServer 'rem' unless 'keep after watching'): closed by the player's cleanup,
  // by the next open and when the page goes away
  const openSessions = new Set();
  function closeAll() { Array.from(openSessions).forEach((op) => op.close()); }
  if (typeof addEventListener === 'function') addEventListener('pagehide', () => { closeAll(); if (srvCache && srvCache.eng.release) srvCache.eng.release(); });
  // the answer for a list that is drawn now; the question goes out again for the next one
  const gateNow = () => { if (set('torrent_vpn_required') === true) askVpn(); return T.gate(device()); };
  askVpn();
  if (typeof document !== 'undefined' && document.addEventListener) document.addEventListener('visibilitychange', () => { if (!document.hidden) askVpn(); });   // back from the VPN's own app
  // 11.16.0: can this device play a torrent by itself (whatever the switch says)? inside = the search for peers runs in the player
  const possible = () => !!engine();
  const inside = () => { const e = engine(); return !!(e && e.press); };
  // the viewer said "play it on this device": the notice (once), then the switch goes on. -> may it play?
  async function consent() {
    if (!(await askNotice())) return false;
    if (set('torrent_p2p') !== true) TN.put('torrent_p2p', true);
    return true;
  }
  // AI subtitles read the local stream only where the browser can read the audio (not MKV: audiofetch 'mkv')
  const aiReadable = (row) => !/\.mkv$/i.test(String((row && ((row.p2p && row.p2p.file) || row.file || row.label)) || ''));

  // ---------------------------------------------------------------- settings (per device, never synced: twins LOCAL)
  function settingsPanel(el) {
    const v = (k) => TN.esc(String(set(k)));
    el.innerHTML = `<h4>${TN.esc(t('p2p_title'))}</h4>` +
      `<label class="rd_sw"><input type="checkbox" id="p2p_on"${set('torrent_p2p') ? ' checked' : ''}><span>${TN.esc(t('p2p_on'))}</span></label>` +
      `<label>${TN.esc(t('p2p_srv'))} <input id="p2p_srv" dir="ltr" spellcheck="false" value="${v('torrserver_url')}" placeholder="http://localhost:8090"></label><small class="hint" id="p2p_srv_st"></small>` +
      `<label class="rd_sw"><input type="checkbox" id="p2p_wt"${set('torrent_wt') ? ' checked' : ''}><span>${TN.esc(t('p2p_wt'))}</span></label>` +
      `<label>${TN.esc(t('p2p_up'))} <input id="p2p_up" type="number" min="0" value="${v('torrent_up_kbps')}"></label>` +
      `<label>${TN.esc(t('p2p_cache'))} <input id="p2p_cache" type="number" min="64" value="${v('torrent_cache_mb')}"></label>` +
      `<label class="rd_sw"><input type="checkbox" id="p2p_keep"${set('torrent_keep') === 'keep' ? ' checked' : ''}><span>${TN.esc(t('p2p_keep'))}</span></label>` +
      `<label class="rd_sw"><input type="checkbox" id="p2p_vpn"${set('torrent_vpn_required') ? ' checked' : ''}><span>${TN.esc(t('p2p_vpn'))}<br><small class="hint">${TN.esc(t(canVpn() ? 'p2p_vpn_app' : 'p2p_vpn_note'))}<span id="p2p_vpn_now"></span></small></span></label>` +
      `<p class="hint">${TN.esc(t('p2p_eng', t('p2p_eng_' + ((engine() || {}).name || 'none'))))}<br>${TN.esc(t('p2p_count', activity))}</p>`;
    const q = (id) => el.querySelector('#' + id);
    q('p2p_on').onchange = async (e) => {
      if (e.target.checked && !(await askNotice())) { e.target.checked = false; return; }
      TN.put('torrent_p2p', !!e.target.checked);
    };
    q('p2p_srv').onchange = (e) => {
      const u = e.target.value.trim(), bad = u ? T.validServerUrl(u, https()) : '';
      q('p2p_srv_st').textContent = bad ? t(bad === 'mixed_content' ? 'p2p_srv_mixed' : 'p2p_srv_bad') : '';
      if (!bad) TN.put('torrserver_url', u);
    };
    q('p2p_wt').onchange = (e) => TN.put('torrent_wt', !!e.target.checked);
    q('p2p_up').onchange = (e) => TN.put('torrent_up_kbps', Math.max(0, e.target.value | 0));
    q('p2p_cache').onchange = (e) => TN.put('torrent_cache_mb', Math.max(64, e.target.value | 0));
    q('p2p_keep').onchange = (e) => TN.put('torrent_keep', e.target.checked ? 'keep' : 'delete');
    const vpnNow = () => askVpn().then((v) => { const x = q('p2p_vpn_now'); if (x) x.textContent = v === null ? '' : ' ' + t(v ? 'p2p_vpn_on' : 'p2p_vpn_off') + '.'; });
    q('p2p_vpn').onchange = (e) => { TN.put('torrent_vpn_required', !!e.target.checked); vpnNow(); guardVpn(); };
    vpnNow();
  }

  G.TNP2P = {possible, inside, consent, WSS, PieceStore, v10, kick, open, closeAll, gateNow, routeOf, device, askNotice, aiReadable, settingsPanel, askVpn, activity: () => activity, WT_URL, WT_SRI};
})(typeof self !== 'undefined' ? self : globalThis);
