/* TeleNova web 7.2 (4יב) - torrent rows on THIS device's engine (window.TNP2P). Loaded by TN.load('p2p').
// No engine is bundled and no torrent source is added. Engines the user runs himself:
//   1) TorrServer at the url he sets (an https page reaches only http://localhost - mixed content otherwise);
//   2) WebTorrent, behind the setting torrent_wt, loaded on first use from a pinned jsDelivr version. It reaches only
//      WebRTC peers (most swarms have none: honest reason no_browser_peers).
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
  let vpnSeen = null;                              // null = not known (no provider chosen: owner decision)

  TN.i18n.add({
    he: {
      p2p_title: 'ניגון טורנטים', p2p_on: 'לנגן טורנטים במכשיר הזה', p2p_srv: 'כתובת TorrServer שלי', p2p_wt: 'WebTorrent בדפדפן (ניסיוני)',
      p2p_up: 'הגבלת העלאה (KB/s, 0 = ללא)', p2p_cache: 'מטמון (MB)', p2p_keep: 'לשמור אחרי הצפייה', p2p_vpn: 'לנגן רק דרך VPN',
      p2p_vpn_note: 'בדיקת VPN בדפדפן אינה אמינה; כרגע אין ספק בדיקה, ולכן עם האפשרות הזו שורות טורנט ימתינו',
      p2p_notice: 'ניגון טורנט חושף את כתובת ה-IP שלך לעמיתים ומעלה נתונים בזמן הצפייה; האחריות לתוכן עליך.',
      p2p_notice_ok: 'הבנתי', p2p_notice_go: 'אישור', p2p_cancel: 'ביטול', p2p_srv_bad: 'כתובת לא תקינה', p2p_srv_mixed: 'מדף https אפשר רק http://localhost',
      p2p_ai_mkv: 'כתוביות AI לא זמינות לקובץ הזה (MKV)', p2p_count: 'פעולות P2P בהפעלה הזו: %s'},
    en: {
      p2p_title: 'Torrent playback', p2p_on: 'Play torrents on this device', p2p_srv: 'My TorrServer url', p2p_wt: 'WebTorrent in the browser (experimental)',
      p2p_up: 'Upload limit (KB/s, 0 = none)', p2p_cache: 'Cache (MB)', p2p_keep: 'Keep after watching', p2p_vpn: 'Play only through a VPN',
      p2p_vpn_note: 'A browser cannot detect a VPN reliably; no check provider is set yet, so with this on torrent rows wait',
      p2p_notice: 'Torrent streaming shares your IP with peers and uploads while you watch; you are responsible for the content.',
      p2p_notice_ok: 'I understand', p2p_notice_go: 'OK', p2p_cancel: 'Cancel', p2p_srv_bad: 'Not a valid url', p2p_srv_mixed: 'An https page can reach only http://localhost',
      p2p_ai_mkv: 'AI subtitles unavailable for this file (MKV)', p2p_count: 'P2P actions this session: %s'},
    ru: {
      p2p_title: 'Воспроизведение торрентов', p2p_on: 'Играть торренты на этом устройстве', p2p_srv: 'Адрес моего TorrServer', p2p_wt: 'WebTorrent в браузере (экспериментально)',
      p2p_up: 'Лимит отдачи (KB/s, 0 = без)', p2p_cache: 'Кэш (MB)', p2p_keep: 'Хранить после просмотра', p2p_vpn: 'Только через VPN',
      p2p_vpn_note: 'Браузер не может надёжно определить VPN; сервис проверки не выбран, поэтому с этой опцией торрент-строки ждут',
      p2p_notice: 'Торрент-стриминг раскрывает ваш IP пирам и отдаёт данные во время просмотра; ответственность за контент на вас.',
      p2p_notice_ok: 'Понимаю', p2p_notice_go: 'OK', p2p_cancel: 'Отмена', p2p_srv_bad: 'Неверный адрес', p2p_srv_mixed: 'Со страницы https доступен только http://localhost',
      p2p_ai_mkv: 'AI-субтитры недоступны для этого файла (MKV)', p2p_count: 'P2P-действий за сеанс: %s'},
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
  // WebTorrent adapter (browser peers only). check: metadata + wire count, then destroy (nothing kept)
  function webTorrentEngine() {
    if (set('torrent_wt') !== true) return null;
    if (wtCache) return wtCache;
    let client = null;
    const cli = () => loadWt().then((W) => { if (!client) client = new W({maxConns: 30, uploadLimit: Math.max(0, set('torrent_up_kbps') | 0) * 1024 || -1}); return client; });
    const mag = (row) => 'magnet:?xt=urn:btih:' + row.hash + (row.trackers || []).map((x) => '&tr=' + encodeURIComponent(x)).join('');
    wtCache = {
      name: 'webtorrent', usable: true, noPlay: true,      // V10 (D2 default): open() below can never play: its rows stay, unchecked and unverified
      detect: () => Promise.resolve(true),
      check(row, signal) {
        return cli().then((c) => new Promise((res) => {
          // a torrent left over from an earlier check of the same hash would make add() fail as a duplicate
          try { const old = c.get && c.get(row.hash); if (old) old.destroy({destroyStore: true}); } catch (e) { /* none */ }
          let tor = null, over = false, tm = 0;
          // its own timer (T.META_MS): a check that times out leaves the swarm at once, not when the sheet closes
          const done = (v) => { if (over) return; over = true; clearTimeout(tm); try { if (tor) tor.destroy({destroyStore: true}); } catch (e) { /* gone */ } res(v); };
          tm = setTimeout(() => done({error: 'timeout'}), T.META_MS || 10000);
          try { tor = c.add(mag(row), {destroyStoreOnDestroy: true}); } catch (e) { done({error: 'engine_error'}); return; }
          if (signal) { if (signal.aborted) { done({error: 'timeout'}); return; } signal.addEventListener('abort', () => done({error: 'timeout'}), {once: true}); }
          tor.on('error', () => done({error: 'engine_error'}));
          tor.on('metadata', () => setTimeout(() => {
            const n = tor.numPeers | 0;
            done({files: tor.files.map((f) => ({name: f.path || f.name, size: f.length})), peers: n, seeds: n, browserPeers: n, eng: 'webtorrent'});
          }, 3000));
        }));
      },
      // playback: WebTorrent 1.x renders into a <video> element, it has no url: the chain gets an honest reason and
      // the player keeps its own path (wiring renderTo into player.js is left for the player owner)
      open() { return {url: '', why: 'engine_error'}; },
      setLimits(s) { if (client) try { client.throttleUpload(Math.max(0, s.torrent_up_kbps | 0) * 1024 || -1); } catch (e) { /* old build */ } },
    };
    return wtCache;
  }
  function engine() {
    const pick = set('torrent_engine');
    if (pick === 'webtorrent') return webTorrentEngine();
    if (pick === 'torrserver') return torrServerEngine();
    return torrServerEngine() || webTorrentEngine();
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
      box.style.zIndex = '60';   // above an open sheet (.modal is 50)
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
    if (T.gate(dev)) return Promise.resolve(rows);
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
    let dev = device();
    if (dev.on && !dev.noticeAt) { await askNotice(); dev = device(); }
    const why = T.gate(dev);
    if (why) return {why};
    activity++;
    closeAll();                                                // one stream at a time: the previous one leaves the swarm
    let x = row;
    if (v10() && dev.engine.settle && !(row.p2p && row.p2p.state === 'verified')) {
      const c = await T.pressCheck(dev.engine, row, o && o.q);
      if (c.state !== 'verified') return {why: c.why};
      x = Object.assign({}, row, {p2p: c});
    }
    const op = await dev.engine.open(x);
    if (!op || !op.url) return {why: (op && op.why) || 'engine_error'};
    if (typeof op.close === 'function') {
      const c0 = op.close;
      let shut = false;
      op.close = () => { if (shut) return null; shut = true; openSessions.delete(op); try { return c0(); } catch (e) { return null; } };
      openSessions.add(op);
    }
    return op;
  }
  // sessions still open on the engine (TorrServer 'rem' unless 'keep after watching'): closed by the player's cleanup,
  // by the next open and when the page goes away
  const openSessions = new Set();
  function closeAll() { Array.from(openSessions).forEach((op) => op.close()); }
  if (typeof addEventListener === 'function') addEventListener('pagehide', () => { closeAll(); if (srvCache && srvCache.eng.release) srvCache.eng.release(); });
  const gateNow = () => T.gate(device());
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
      `<label class="rd_sw"><input type="checkbox" id="p2p_vpn"${set('torrent_vpn_required') ? ' checked' : ''}><span>${TN.esc(t('p2p_vpn'))}<br><small class="hint">${TN.esc(t('p2p_vpn_note'))}</small></span></label>` +
      `<p class="hint">${TN.esc(t('p2p_count', activity))}</p>`;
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
    q('p2p_vpn').onchange = (e) => TN.put('torrent_vpn_required', !!e.target.checked);
  }

  G.TNP2P = {v10, kick, open, closeAll, gateNow, routeOf, device, askNotice, aiReadable, settingsPanel, activity: () => activity, WT_URL, WT_SRI};
})(typeof self !== 'undefined' ? self : globalThis);
