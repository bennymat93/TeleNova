'use strict';
// web/rdv.js - 7.0.2: Real-Debrid link verdicts (design_rd B1-B7). TNRdv.verify(rows) / TNRdv.resolve(row).
// RD-native: the owner's own account is asked (torrents list, addMagnet, selectFiles, unrestrict). Rules:
//  - never fetch an add-on's /resolve url here (that starts RD downloads); never touch RD download hosts from a Worker
//  - a torrent this module added and that is not ready is deleted at once, WITHOUT the caller's abort signal
//  - only torrents in rdv_added are ever deleted; the owner's own torrents are never touched
//  - keys are token-free (ih:<hash>:<file>); every store here is device-only (NEVER_KEYS -> transfer NEVER_RX)
// No DOM. fetch, clock and storage are injected, so Node tests run the same code.
(function (G) {
  const HEX40 = /^[a-f0-9]{40}$/i;
  const VIDEO = /\.(mkv|mp4|m4v|avi|mov|ts|m2ts|webm|wmv|mpg|mpeg)$/i;
  const SAMPLE = /(^|[^a-z])(sample|trailer)([^a-z]|$)/i;
  const NEVER_KEYS = ['rd_verdicts', 'rdv_added', 'rd_journal', 'rd_stats', 'rd_dead', 'src_linkmem', 'src_linktest', 'src_health'];
  const MIN = 60000, H = 3600000;
  const TTL = {pre: 20 * MIN, preNo: 2 * H, ok: 6 * H, url: 20 * MIN, removed: 30 * 24 * H, gone: 6 * H, notcached: 30 * MIN, queued: 5 * MIN, placeholder: 3 * 24 * H};
  const HIDE = {removed: 1, gone: 1, notcached: 1, placeholder: 1};          // verdicts that hide a row (with a reason)
  const EAGER = 6;                                                            // rows verified without a scroll / dwell
  // 7.1.1 (owner decision 03/12): pre-verify ONLY the top PRE_TOP RD rows per title while the link sheet is open:
  // addMagnet -> info -> 'downloaded' = verified (unrestricted url kept for the click) -> delete at once. NEVER
  // selectFiles here (that starts a download of an uncached file). ~1 request / PRE_GAP ms, PRE_CAP per minute.
  const PRE_TOP = 3, PRE_GAP = 1000, PRE_CAP = 30;
  // 9.4.2 (RD as fast as Telegram): info polling on a click, the whole click budget, and the link refresh age
  // RD start: POLL_CAP 1500 called a ready torrent "not cached" when Real-Debrid took 2-3 s to say "downloaded"; the two
  // waits (reading the magnet, "downloaded" after the choice) now share READY_MS, with growing steps (fewer requests)
  const POLL = [150, 200, 300, 400, 500], READY_MS = 3500, CALL_MS = 3000, LIST_MS = 1200, RESOLVE_MS = 9000, SETTLE_MS = 1500, FRESH_AGE = 15 * MIN;

  // ---------------------------------------------------------------- identity (B1)
  // the token segment of an RD-flagged add-on url, masked: the key survives a token refresh
  function maskUrl(url) {
    return String(url || '').replace(/(realdebrid=)[A-Za-z0-9]{20,80}/g, '$1*').replace(/(\/realdebrid\/)[A-Za-z0-9]{20,80}(?=\/)/g, '$1*');
  }
  function swapToken(url, tok) {
    if (!tok) return url;
    return String(url || '').replace(/(realdebrid=)[A-Za-z0-9]{20,80}/g, '$1' + tok).replace(/(\/realdebrid\/)[A-Za-z0-9]{20,80}(?=\/)/g, '$1' + tok);
  }
  function hashOf(row) {
    const h = row && (row.ih || row.hash || row.infoHash);
    if (h && HEX40.test(h)) return {ih: h.toLowerCase(), fi: row.fi != null ? +row.fi : null};
    let path = '';
    try { path = new URL(row.url).pathname; } catch (e) { return null; }
    const seg = path.split('/');
    const at = [];
    seg.forEach((p, i) => { if (HEX40.test(p)) at.push(i); });
    if (at.length !== 1) return null;                                         // exactly one hash segment, or nothing
    let fi = null;
    // 10.0.5: the index is read by the add-on's own shape. Comet: /playback/<hash>/<service index>/<file index|n>/<season>/<episode>:
    // the first number is the debrid SERVICE index (0), not a file - no hint, the request (episode / film) picks the file
    if (seg[at[0] - 1] === 'playback') fi = null;
    else for (let i = at[0] + 1; i < seg.length; i++) if (/^\d+$/.test(seg[i])) { fi = +seg[i]; break; }
    return {ih: seg[at[0]].toLowerCase(), fi};
  }
  function rdKey(row) {
    const h = hashOf(row);
    return h ? 'ih:' + h.ih + ':' + (h.fi == null ? '-' : h.fi) : '';
  }
  const rdFlagged = (row) => !!(row && (row.status === 'rd' || row.cached || row.rd || /\[RD\+?\]|realdebrid/i.test((row.label || '') + ' ' + (row.url || ''))));

  // ---------------------------------------------------------------- RD answers -> verdicts (B2 table)
  function codeVerdict(code, status) {
    const c = +code;
    if (c === 35 || c === 28) return 'removed';
    if (c === 24 || c === 7 || c === 29 || c === 30) return 'gone';
    if (c === 21) return 'busy';                                              // temp + stop adds for 5 min
    if (c === 8) return 'token';
    if (c === 9 || c === 14 || c === 22 || c === 23) return 'account';
    if (c === 37) return 'ignore';
    if (c === 34 || status === 429) return 'rate';
    return 'temp';
  }
  const statusVerdict = (st) => (st === 'magnet_error' || st === 'dead' || st === 'virus' || st === 'error') ? 'gone' : st === 'downloaded' ? 'ok' : 'notcached';

  // ---------------------------------------------------------------- P2: a probed add-on url (B3), pure
  const RD_HOST = /(^|\.)(real-debrid\.com|rdeb\.io|rdb\.so)$/i;
  const PH_NAMES = [
    [/failed_infringement/i, 'removed'], [/(^|[^a-z])downloading([^a-z]|$)/i, 'notcached'], [/limits_exceeded/i, 'temp'],
    [/failed_access|blocked_access/i, 'account'], [/failed_(download|rar|opening|unexpected|too_big)/i, 'gone'],
  ];
  // p = {opaque, finalHost, path, size, promised, type, duration}
  function p2Verdict(p) {
    if (!p || p.opaque) return {v: 'unknown'};                                // CORS-opaque: never hidden
    const type = String(p.type || '').toLowerCase();
    const path = String(p.path || '');
    const name = decodeURIComponent(path.split('/').pop() || '');
    const offRd = p.finalHost && !RD_HOST.test(p.finalHost);
    for (let i = 0; i < PH_NAMES.length; i++) {
      if (PH_NAMES[i][0].test(name) && (offRd || (p.size > 0 && p.size < 60e6))) {
        const v = PH_NAMES[i][1];
        return v === 'temp' || v === 'account' ? {v, why: v} : {v: v === 'notcached' ? 'notcached' : v, why: v, hide: true};
      }
    }
    if (/^(text\/html|application\/json)/.test(type)) return {v: 'placeholder', why: 'notvideo', hide: true};
    if (offRd) {
      const tiny = p.size > 0 && p.size < 25e6 && p.promised > 200e6;
      if (/\/videos?\//i.test(path) || tiny) return {v: 'placeholder', why: 'placeholder', hide: true};
      return {v: 'ok', why: 'proxied'};                                       // an add-on's own proxy: suspect at most
    }
    if (p.size > 0 && p.size < 25e6 && p.promised > 200e6) return {v: 'placeholder', why: 'placeholder', hide: true};
    return {v: 'ok'};
  }
  // which files of an RD torrent are selected the way Torrentio does it: every video, no samples (B2 step 3)
  function videoIds(files) {
    // 10.0.5: the sample rule reads the file NAME only ('Trailer Park Boys' as a folder or a name kept the torrent out); when it
    // would leave nothing, every video is chosen
    const vids = (files || []).filter((f) => VIDEO.test(f.path || ''));
    const clean = vids.filter((f) => !SAMPLE.test(String(f.path || '').split('/').pop().replace(VIDEO, '')) || (f.bytes > 0 && f.bytes >= 300e6));
    return (clean.length ? clean : vids).map((f) => f.id);
  }
  // the link of the wanted file: links follow the order of the selected files (as Kodi realdebrid.py)
  function linkFor(info, fi) {
    const sel = (info.files || []).filter((f) => f.selected);
    const links = info.links || [];
    if (!links.length) return '';
    if (fi == null) {                                                        // no index: the biggest selected video
      let best = 0;
      sel.forEach((f, i) => { if (f.bytes > (sel[best] || {}).bytes) best = i; });
      return links[best] || links[0];
    }
    const at = sel.findIndex((f) => f.id === fi + 1);                       // Torrentio's index is 0-based, RD ids 1-based
    return at >= 0 ? links[at] || '' : '';
  }
  // V10 P1 (linkspec flag `match`): the link of the file linkcore.matchFile (LC) chooses among the selected files for
  // the wanted episode -> {link, fn} | {error: 'pack_no_match' | 'file_mismatch'}
  function linkMatch(LC, info, fi, want) {
    const sel = (info.files || []).filter((f) => f.selected);
    const links = info.links || [];
    if (!links.length) return {link: ''};
    if (fi == null && LC.isFilm(want)) {                                     // a film of a collection: chosen among ALL files, by its year
      const a = LC.matchFile(info.files, want, {});
      if (a.why === 'movie_year') { const at = sel.indexOf(info.files[a.index]); return a.error ? {error: a.error} : {link: at >= 0 ? links[at] || '' : '', fn: a.name}; }
    }
    const m = LC.matchFile(sel, want, {fileId: fi == null ? null : fi + 1});
    if (m.error) return {error: m.error};
    return {link: links[m.index] || '', fn: m.name};
  }
  // the file name a row itself states (row.file, else the last part of its address) - '' when it states none
  function nameOf(row) {
    if (row && row.file) return String(row.file);
    try { const seg = decodeURIComponent(new URL(row.url).pathname.split('/').pop() || ''); return /\.[a-z0-9]{2,4}$/i.test(seg) ? seg : ''; } catch (e) { return ''; }
  }

  // ---------------------------------------------------------------- the engine
  // deps: api(path,{method,body,signal}) -> json (throws {rdCode,status}), refresh(), now(), sleep(ms), load(k,d), save(k,v),
  //       token() (for swapToken), log(line)
  function create(deps) {
    const now = deps.now || Date.now;
    const sleep = deps.sleep || ((ms) => new Promise((r) => setTimeout(r, ms)));
    const load = deps.load || ((k, d) => d), save = deps.save || (() => {});
    const inflight = {};
    let verdicts = null, added = null, saveT = 0;
    let busyUntil = 0, rateUntil = 0, rateStep = 0, accountUntil = 0, pressing = 0;
    let index = null, indexAt = 0, indexP = null;
    const bucket = {left: 120, at: 0};
    const stats = {calls: 0, deleted: 0, added: 0, pre: 0};
    // V10 P1: linkcore when the flag `match` is on (deps.link), and the request names an episode or a film with its year (a click passes o.want)
    const linkLib = (o) => { const lc = o && o.want && deps.link ? deps.link() : null; return lc && (lc.isEpisode(o.want) || lc.isFilm(o.want)) ? lc : null; };
    const coreLib = () => { try { return deps.core ? deps.core() : null; } catch (e) { return null; } };   // V10 P3: linkcore when the flag `rdcore` is on
    let fnBy = {}, fnN = 0;                                                  // RD link -> the name of its file (this session)
    const noteFn = (link, fn) => { if (link && fn) { if (fnN++ > 500) { fnBy = {}; fnN = 0; } fnBy[link] = fn; } return link; };
    function pickLink(info, h, o) {
      const lc = linkLib(o);
      const r = lc && !(h.fi != null && lc.isFilm(o.want)) ? linkMatch(lc, info, h.fi, o.want) : {link: linkFor(info, h.fi)};
      if (!r.error && r.link && deps.link && deps.link()) {
        const sel = (info.files || []).filter((f) => f.selected), at = (info.links || []).indexOf(r.link);
        noteFn(r.link, r.fn || (sel[at] && sel[at].path) || '');
      }
      return r;
    }
    let preLast = -1e12, preMin = {at: -1e12, n: 0};
    const preLive = {};                                                      // ids a pre-check added and has not deleted yet
    const preTitles = {};                                                    // title -> count of rows pre-checked
    // pace a pre-check request: ~1/s, PRE_CAP a minute. Throws {verdict:'rate'} over the cap, 'temp' on abort
    async function pace(signal) {
      if (signal && signal.aborted) throw {verdict: 'temp', why: 'aborted'};
      if (pressing) throw {verdict: 'temp', why: 'press'};                    // RD start: the account belongs to the press
      const t = now();
      if (t - preMin.at >= MIN) preMin = {at: t, n: 0};
      if (preMin.n >= PRE_CAP) throw {verdict: 'rate'};
      preMin.n++;
      const wait = preLast + PRE_GAP - t;
      preLast = Math.max(t, preLast + PRE_GAP);
      if (wait > 0) await sleep(wait);
      if (signal && signal.aborted) throw {verdict: 'temp', why: 'aborted'};
    }

    const V = () => verdicts || (verdicts = load('rd_verdicts', {}) || {});
    // the ledger is shared by the tabs of this browser: each write reads the store again and changes only the ids this tab
    // added, touched or removed since (seen = each id as last read), and takes over what the other tabs wrote
    let seen = {};
    const A = () => { if (!added) { added = {}; syncA(); } return added; };
    function syncA() {
      const disk = JSON.parse(JSON.stringify(load('rdv_added', {}) || {}));
      let ch = false;
      Object.keys(added).forEach((id) => { if (JSON.stringify(added[id]) !== seen[id]) { disk[id] = added[id]; ch = true; } });
      Object.keys(seen).forEach((id) => { if (!added[id] && disk[id]) { delete disk[id]; ch = true; } });
      Object.keys(added).forEach((id) => { if (!disk[id]) delete added[id]; });
      seen = {};
      Object.keys(disk).forEach((id) => { seen[id] = JSON.stringify(disk[id]); if (JSON.stringify(added[id]) !== seen[id]) added[id] = disk[id]; });
      if (ch) save('rdv_added', JSON.parse(JSON.stringify(added)));
    }
    function flush() {                                                       // debounced: memory reads stay cheap (N6)
      if (saveT) return;
      saveT = 1;
      Promise.resolve().then(() => {
        saveT = 0;
        const v = V(), ks = Object.keys(v);
        if (ks.length > 600) ks.sort((a, b) => v[a].t - v[b].t).slice(0, ks.length - 600).forEach((k) => delete v[k]);
        save('rd_verdicts', v); A(); syncA();
      });
    }
    function get(key) {
      const e = key && V()[key];
      if (!e) return null;
      const ttl = e.pre ? (e.v === 'ok' ? TTL.pre : Math.min(TTL[e.v] || TTL.preNo, e.v === 'removed' ? TTL.removed : TTL.preNo)) : e.v === 'notcached' && e.q ? TTL.queued : TTL[e.v];
      if (!ttl || now() - e.t > ttl) return null;
      return e;
    }
    function put(key, v, extra) {
      if (!key || v === 'temp' || v === 'unknown' || v === 'rate' || v === 'busy' || v === 'account') return;
      V()[key] = Object.assign({v, t: now()}, extra || {});
      flush();
    }
    // an add carries no abort signal: what Real-Debrid accepted is always answered, so it is always in the ledger. While no
    // answer came a row 'p:<hash>' stands for it (time limit, closed tab): the sweep finds it in the account by its hash
    async function addMagnet(ih, prio, x) {
      const k = 'p:' + ih;
      A()[k] = {ih, t: now(), retry: 1}; syncA();
      let lost = false;
      try { return await call('/torrents/addMagnet', Object.assign({method: 'POST', body: 'magnet=' + encodeURIComponent('magnet:?xt=urn:btih:' + ih), prio}, x)); } catch (e) { lost = !!(e && e.net); throw e; } finally { if (!lost) { delete A()[k]; flush(); } }
    }
    async function sweepLost(k) {                                            // only entries nobody chose a file of, in no ledger of this device
      const list = await call('/torrents?limit=500', {prio: 'bg'}), j = load('rd_journal', {}) || {};
      let n = 0;
      for (const x of list || []) {
        if (!x || String(x.hash || '').toLowerCase() !== k.slice(2) || !/^(waiting_files_selection|magnet_conversion)$/.test(x.status) || A()[x.id] || j[x.id]) continue;
        await call('/torrents/delete/' + x.id, {method: 'DELETE'}); n++; stats.deleted++;
      }
      delete A()[k]; flush();
      return n;
    }
    async function call(path, opts) {
      opts = opts || {};
      // RD start: cleanup is never refused here and its failure changes no state
      if (opts.method === 'DELETE') {
        stats.calls++; bucket.left--;
        try { return await deps.api(path, opts); } catch (e) { const v = codeVerdict(e && e.rdCode, e && e.status); throw {verdict: v === 'temp' && e && e.status === 404 ? 'gone' : v}; }
      }
      if (now() < accountUntil) throw {verdict: 'account'};
      // RD start: the pause after a 429 / 5xx and this module's request share are for background checks; a press always asks
      if (!opts.press && now() < rateUntil) throw {verdict: 'rate'};
      const t = now(), core = coreLib();
      // V10 P3: with the flag `rdcore` the budget is the device's own (rd.js, shared by its tabs), not this module's
      if (!core) {
        if (t - bucket.at >= MIN) { bucket.at = t; bucket.left = 120; }
        if (!opts.press && bucket.left <= 0) throw {verdict: 'rate'};
        bucket.left--;
      }
      stats.calls++;
      try { const got = await deps.api(path, opts.press ? Object.assign({timeout: CALL_MS, prio: 'press'}, opts) : opts); rateStep = 0; return got; } catch (e) {   // 10.0.5: a good answer ends the growing pause
        if (core && e && e.local) { stats.calls--; throw {verdict: 'rate'}; }   // refused by the budget: nothing was sent, no pause
        const v = codeVerdict(e && e.rdCode, e && e.status);
        // RD start: a press asks once more, quietly, after a lost answer, a 5xx or a 429
        if (opts.press && !opts.again && (v === 'rate' || v === 'temp') && !(opts.signal && opts.signal.aborted)) {
          if (opts.on) opts.on('rd_again', v === 'rate' ? 'rate' : (e && e.status) || (e && e.code) || 'net');
          await sleep(v === 'rate' ? Math.min(2500, Math.max(1200, (Number(e && e.retryAfter) || 0) * 1000)) : 250);
          if (!(opts.signal && opts.signal.aborted)) return call(path, Object.assign({}, opts, {again: true}));
        }
        if (core && v === 'rate') { rateUntil = now() + (core.SPEC.rd.ratePauseMs || 30000); throw {verdict: 'rate'}; }   // 429: no background request for 30 s
        if (v === 'token' && !(opts && opts.retried) && deps.refresh) {
          await deps.refresh();
          return call(path, Object.assign({}, opts, {retried: true}));
        }
        if (v === 'token' || v === 'account') { accountUntil = now() + 5 * MIN; if (deps.log) deps.log('rdv: account problem, checks stop for 5 minutes'); throw {verdict: 'account', why: 'account_' + ((e && e.rdCode) || (e && e.status) || 0)}; }
        if (v === 'busy') { busyUntil = now() + 5 * MIN; throw {verdict: 'temp'}; }
        if (v === 'rate' || (v === 'temp' && e && e.status >= 500)) { if (/^\/unrestrict\//.test(path)) throw {verdict: 'rate'}; rateUntil = now() + (rateStep++ ? 120000 : 60000); throw {verdict: 'rate'}; }
        throw {verdict: v === 'ignore' ? 'temp' : v, net: !!e && e.status == null && e.rdCode == null && !/^(no_token|needs_helper|rd_expired)$/.test(String(e.code || ''))};
      }
    }
    async function accountIndex(press, prio) {                               // one /torrents call per minute
      if (index && now() - indexAt < MIN) return index;
      if (indexP) return indexP;
      // RD start: no caller's signal - a background check that was cancelled took the list away from the press
      indexP = call('/torrents?limit=500', {press: !!press, prio}).then((list) => {
        index = {};
        // several entries for one hash: a 'downloaded' one wins over a stale / failed one
        (list || []).forEach((t) => {
          if (!t || !t.hash) return;
          const k = t.hash.toLowerCase(), old = index[k];
          if (!old || (old.status !== 'downloaded' && t.status === 'downloaded')) index[k] = t;
        });
        indexAt = now();
        return index;
      }).finally(() => { indexP = null; });
      return indexP;
    }
    const again = {};
    const dropping = {};                                                     // livecheck fix: one DELETE per id at a time
    function drop(id) {                                                      // no abort signal: cleanup always finishes
      if (!id || !A()[id]) return Promise.resolve();
      if (dropping[id]) return dropping[id];
      if (A()[id].rdy) Object.keys(V()).forEach((k) => { if (V()[k].id === id) delete V()[k]; });   // V10 P5: its address may die with it - no "ready" without the torrent
      dropping[id] = (async () => {
        try { await call('/torrents/delete/' + id, {method: 'DELETE'}); stats.deleted++; } catch (e) {
          // 11.11.0: a 404 / unknown id (verdict gone) means it is already deleted: done. It was kept with retry and
          // sent one more DELETE at every sweep for ever (rd.js makeJournal and Kodi _j_drop count it as gone)
          if (e && e.verdict === 'gone') { delete A()[id]; delete preLive[id]; flush(); return; }
          if (e && e.verdict === 'rate' && A()[id] && !again[id]) {          // refused in a pause: once more right after it
            again[id] = 1;
            const tm = setTimeout(() => { drop(id).then(() => { delete again[id]; }); }, Math.max(1000, rateUntil - now()) + 1000);
            if (tm && tm.unref) tm.unref();
          }
          if (A()[id]) { A()[id].retry = 1; flush(); }                       // kept: sweep retries it (no 24 h wait)
          return;
        }
        delete A()[id]; delete preLive[id]; flush();
      })().finally(() => { delete dropping[id]; });
      return dropping[id];
    }
    async function unrestrict(link, signal, prio, x) {
      const j = await call('/unrestrict/link', Object.assign({method: 'POST', body: 'link=' + encodeURIComponent(link), signal, prio}, x));
      return j && j.download ? {url: j.download, name: j.filename, size: j.filesize, mime: j.mimeType} : null;
    }
    // V10 P3 (flag `rdcore`, deps.core() -> linkcore or null): the chain and the pre-check below as ONE run of the state
    // machine of linkcore (rdDrive). The rules above stay: a background check never adds, a pre-check never chooses a
    // file and deletes what it added at once, a click that does not end 'ok' deletes what it added (drop: no signal).
    // New: one file is chosen (the wanted one, linkcore.matchFile) instead of every video; a copy in the account whose
    // chosen files lack the wanted episode is added anew; the waits are 150 150 200 300 500 ms. Every request carries
    // its priority (press | pre | bg) for the device's budget (rd.js)
    const VCODE = {removed: 'rd_removed', gone: 'rd_dead', rate: 'rd_rate', account: 'rd_account'};
    async function chainCore(LK, h, o) {
      const signal = o.signal, prio = o.pre || o.pr ? 'pre' : o.noAdd ? 'bg' : 'press';
      if (o.pre) await pace(signal);
      const idx = await accountIndex(false, prio);
      let have = idx[h.ih];
      if (have && have.status !== 'downloaded' && A()[have.id]) { await drop(have.id); have = null; }
      if (have && have.status !== 'downloaded') have = null;
      const busy = now() < busyUntil;
      if (!have && busy) return {v: 'temp', why: 'busy'};
      if (!have && o.noAdd) return {v: 'unknown', why: 'noadd'};
      const lc = linkLib(o), C = (p, x) => call(p, Object.assign({signal, prio}, o.press ? {press: true, on: o.on} : null, x));   // RD start: a press asks once more
      let id = '', keep = false;
      try {
        const act = await LK.rdDrive({now, sleep, aborted: () => !!(signal && signal.aborted),
          call: async (a) => {
            if (o.pre) await pace(signal);
            return a.do === 'add' ? addMagnet(h.ih, prio)
              : a.do === 'info' ? C('/torrents/info/' + a.id)
                : a.do === 'select' ? C('/torrents/selectFiles/' + a.id, {method: 'POST', body: 'files=' + a.files})
                  : C('/unrestrict/link', {method: 'POST', body: 'link=' + encodeURIComponent(a.link)});
          },
          onAdd: (tid) => {                                                  // the ledger, before anything else is asked
            id = tid; A()[tid] = o.pre ? {ih: h.ih, t: now(), pre: 1} : {ih: h.ih, t: now()};
            if (o.pre) { preLive[tid] = 1; stats.pre++; }
            stats.added++; flush();
          },
          errCode: (e) => VCODE[e && e.verdict] || 'error'},
        {hash: h.ih, have: have ? {id: have.id} : null, want: lc ? o.want : {type: 'movie'}, hint: {fileId: h.fi != null ? h.fi + 1 : o.fileIdx >= 0 ? o.fileIdx + 1 : null},
          noAdd: !!o.noAdd || busy, noSelect: !!o.pre, wantUrl: !!(o.wantUrl || o.pre)});
        if (act.do === 'done') {
          if (A()[act.id]) A()[act.id].t = now();
          keep = !o.pre;
          if (o.pr && id) await keepReady(id);                             // V10 P5: kept for the press that may follow
          if (deps.link && deps.link()) noteFn(act.link, act.name);
          const u = act.url ? {url: act.url, name: act.file.name, size: act.file.size, mime: act.file.mime} : null;
          return Object.assign({v: 'ok', url: u && u.url, file: u, id: act.id, link: act.link}, o.pre ? {why: act.via === 'owned' ? 'account' : 'cached'} : {});
        }
        const e = act.error, w = act.why;
        if (w === 'no_video') return {v: 'gone', why: 'novideo'};
        if (e === 'pack_no_match' || e === 'file_mismatch') return {v: 'gone', why: e, nostore: 1};
        if (e === 'rd_notcached') return {v: 'notcached', why: w, q: !!act.q};
        if (e === 'rd_dead') return {v: 'gone', why: w === 'no_link' ? 'nofile' : w || 'gone'};
        if (e === 'rd_removed') return {v: 'removed', why: 'removed'};
        if (e === 'rd_rate') return {v: 'rate', why: 'rate'};
        if (e === 'rd_account' || e === 'rd_auth') return {v: 'account', why: 'account'};
        if (e === 'aborted') return {v: 'temp', why: 'aborted'};
        if (w === 'noadd') return busy ? {v: 'temp', why: 'busy'} : {v: 'unknown', why: 'noadd'};
        if (w === 'pending') return {v: 'unknown', why: 'pending'};
        return {v: 'temp', why: w || 'error'};
      } finally { if (id && !keep) await drop(id); }
    }
    // the P1 chain for one hash. Returns {v, url?, why}
    async function chain(h, o) {
      const signal = o.signal, X = o.press ? {press: true, on: o.on} : {}, on = o.on || (() => {});
      const ask = (p, x) => call(p, Object.assign({signal}, X, x));
      // RD start: a press waits LIST_MS for the account list (it can be long or late), then goes on without it
      let idx = null;
      if (o.press) {
        let tm = 0;
        idx = await Promise.race([accountIndex(true).catch((e) => { if (e && e.verdict === 'account') throw e; return null; }), new Promise((r) => { tm = setTimeout(() => r(null), LIST_MS); })]);
        clearTimeout(tm);
        idx = idx || {};
        on('rd_list');
        if (signal && signal.aborted) return {v: 'temp', why: 'aborted'};
      } else idx = await accountIndex();
      let have = idx[h.ih];
      // 7.0.2 fix: the owner's account state is not a verdict on the link. A torrent WE added that is not ready
      // (a cleanup that failed) is deleted now and the check goes on; the owner's own not-ready / failed entry,
      // or a pack whose wanted file is not selected, says nothing: the add path below (a click) or 'unknown'
      if (have && have.status !== 'downloaded' && A()[have.id]) { await drop(have.id); have = null; }
      if (have && have.status === 'downloaded') {
        const info = await ask('/torrents/info/' + have.id);
        const pk = pickLink(info, h, o);
        const link = pk.error ? '' : pk.link;
        // 10.0.5: an account torrent with only ANOTHER file selected (a one-file download kept by a former press) is not an answer:
        // the add path below makes a new torrent with every video chosen
        if (link) {
          if (A()[have.id]) A()[have.id].t = now();
          const u = o.wantUrl ? await unrestrict(link, signal, undefined, X) : null;
          return {v: 'ok', url: u && u.url, file: u, id: have.id, link};
        }
      }
      if (now() < busyUntil) return {v: 'temp', why: 'busy'};
      // 7.0.2 integrator: a background check never adds a magnet (selectFiles on an uncached torrent STARTS an RD
      // download). Only a click (resolve) may add; verify() answers from the account list alone, else 'unknown'
      if (o.noAdd) return {v: 'unknown', why: 'noadd'};
      // RD start: the add carries no abort signal (addMagnet): what Real-Debrid accepted is always answered and cleaned up
      const add = await addMagnet(h.ih, undefined, X);
      const id = add && add.id;
      if (!id) return {v: 'temp'};
      A()[id] = {ih: h.ih, t: now()}; stats.added++; flush();
      on('rd_add');
      let keep = false;
      try {
        if (signal && signal.aborted) return {v: 'temp', why: 'aborted'};
        const t0 = now();
        // 9.4.2 (fast click): the calls after the add carry the signal (an abandoned click stops at once; drop() in
        // finally never does), and info is polled every POLL ms within POLL_CAP instead of fixed 300 / 400 ms sleeps
        if (signal && signal.aborted) return {v: 'temp', why: 'aborted'};
        let step = 0;
        const nap = () => sleep(POLL[Math.min(step++, POLL.length - 1)]);
        let info = await ask('/torrents/info/' + id);
        while (info.status === 'magnet_conversion' && now() - t0 < READY_MS) { await nap(); info = await ask('/torrents/info/' + id); }
        if (info.status === 'waiting_files_selection') {
          const ids = videoIds(info.files);
          if (!ids.length) return {v: 'gone', why: 'novideo'};
          await ask('/torrents/selectFiles/' + id, {method: 'POST', body: 'files=' + ids.join(',')});
          on('rd_select');
          info = await ask('/torrents/info/' + id);
        }
        let queued = false;
        step = 0;
        const t1 = Math.max(t0, now() - READY_MS + 2600);                    // at least 2.6 s after the choice (1.5 s before)
        // a cached file turns 'downloaded' within a moment of selectFiles; still queued / downloading after READY_MS = not cached
        while ((info.status === 'queued' || info.status === 'downloading' || info.status === 'magnet_conversion') && now() - t1 < READY_MS) {
          queued = info.status !== 'downloading';
          await nap(); info = await ask('/torrents/info/' + id);
        }
        const v = statusVerdict(info.status);
        if (v !== 'ok') return {v, why: v === 'notcached' ? info.status : info.status, q: queued};
        const pk = pickLink(info, h, o);
        if (pk.error) return {v: 'gone', why: pk.error, nostore: 1};
        const link = pk.link;
        if (!link) return {v: 'gone', why: 'nofile'};
        keep = true;
        // QA 10.0.5: the kept torrent is the account's answer for this hash until the list is read again (a second episode
        // of the same pack pressed within the minute found the old list and added the torrent once more)
        if (index) index[h.ih] = {id, hash: h.ih, status: 'downloaded'};
        on('rd_ready');
        const u = o.wantUrl ? await unrestrict(link, signal, undefined, X) : null;
        return {v: 'ok', url: u && u.url, file: u, id, link};
      } finally { if (!keep) await drop(id); }
    }
    // 7.1.1 pre-check of one hash (owner decision): never selectFiles; the torrent is deleted at once, abort or not
    async function chainPre(h, o) {
      const signal = o.signal;
      await pace(signal);
      const idx = await accountIndex();
      const have = idx[h.ih];
      if (have && have.status === 'downloaded' && !A()[have.id]) {           // the owner's own copy: read-only
        await pace(signal);
        const info = await call('/torrents/info/' + have.id, {signal});
        const link = pickLink(info, h, {}).link;
        if (link) { await pace(signal); const u = await unrestrict(link, signal); return {v: 'ok', url: u && u.url, file: u, link, why: 'account'}; }
        return {v: 'unknown', why: 'nofile'};
      }
      if (now() < busyUntil) return {v: 'temp', why: 'busy'};
      await pace(signal);
      const add = await addMagnet(h.ih);
      const id = add && add.id;
      if (!id) return {v: 'temp'};
      A()[id] = {ih: h.ih, t: now(), pre: 1}; preLive[id] = 1; stats.added++; stats.pre++; flush();
      try {
        await pace(signal);
        const info = await call('/torrents/info/' + id, {signal});
        const st = info && info.status;
        if (st === 'magnet_error' || st === 'dead' || st === 'virus' || st === 'error') return {v: 'gone', why: st};
        if (st !== 'downloaded') return {v: 'unknown', why: 'pending'};          // waiting_files_selection etc.: until a click
        const link = pickLink(info, h, {}).link;
        if (!link) return {v: 'unknown', why: 'nofile'};
        await pace(signal);
        const u = await unrestrict(link, signal);
        return {v: 'ok', url: u && u.url, file: u, link, why: 'cached'};
      } finally { await drop(id); }                                          // drop() never carries the signal
    }
    // V10 P5 (flag `preresolve`): a torrent that was added ahead of a press. rdy = until when it is kept (readyMin); at
    // most readyCap of them (with the ones rd.js keeps), the oldest go first. The press that uses one clears the mark
    const jcfg = () => (deps.journal && deps.journal()) || {};
    async function keepReady(id) {
      if (!A()[id]) return;
      A()[id].rdy = now() + (jcfg().readyMin || 30) * MIN; flush();
      const cap = Math.max(1, (jcfg().readyCap || 6) - (deps.others ? deps.others() : 0));
      const old = Object.keys(A()).filter((k) => k !== id && A()[k].rdy).sort((a, b) => A()[b].rdy - A()[a].rdy).slice(cap - 1);
      for (let i = 0; i < old.length; i++) await drop(old[i]);
    }
    function used(row) {
      const e = get(rdKey(row)), a = e && e.id && A()[e.id];
      if (a && a.rdy) { delete a.rdy; a.t = now(); flush(); }
    }
    const isHashRow = (row) => !!(row && row.hash && !row.url);
    const idxOf = (row) => (row.fileIdx >= 0 ? +row.fileIdx : -1);
    // the address kept for this row and this request, or null. No request. A torrent this device did not add (the
    // owner's, another device's) is trusted for borrowedMin only
    function ready(row, want) {
      const key = rdKey(row), e = get(key), h = hashOf(row);
      if (!e || e.v !== 'ok' || !e.url) return null;
      const a = e.id && A()[e.id], until = Math.min(e.ut + (a ? TTL.url : (jcfg().borrowedMin || 10) * MIN), a && a.rdy ? a.rdy : Infinity);
      if (now() >= until) return null;
      if (isHashRow(row) && e.x !== idxOf(row)) return null;                // the same torrent, another file
      const lc = linkLib({want});
      if (lc && (lc.hintCheck(want, nameOf(row)) || lc.hintCheck(want, e.fn || '') || (h.fi == null && e.w !== JSON.stringify(lc.wantOf(want))))) return null;
      return {url: e.url, at: e.ut, until, mime: e.mime || ''};
    }
    // resolve a row ahead of the press. Adds (and chooses ONE file) only for a row the add-on calls cached; any other row
    // is answered from the account alone, because choosing a file of an uncached torrent starts a download.
    // o = {want, signal}. -> the ready record or null. adopt(row): the press came - the run goes on without o.signal
    async function prepare(row, o) {
      o = o || {};
      const h = hashOf(row);
      if (!h || !rdFlagged(row) || !coreLib() || (o.signal && o.signal.aborted)) return null;
      const r0 = ready(row, o.want);
      if (r0) return r0;
      const ac = new AbortController(), key = rdKey(row), st = {adopted: false, kill: () => ac.abort()};
      const off = () => { if (!st.adopted) ac.abort(); };
      if (o.signal) o.signal.addEventListener('abort', off, {once: true});
      preps[key] = st;
      try {
        const r = await check(row, {want: o.want, wantUrl: true, pr: true, signal: ac.signal, noAdd: !(row.url && row.status === 'cached'), fileIdx: isHashRow(row) ? idxOf(row) : -1});
        return r && r.v === 'ok' ? ready(row, o.want) : null;
      } finally { if (preps[key] === st) delete preps[key]; if (o.signal) o.signal.removeEventListener('abort', off); }
    }
    const preps = {};
    const adopt = (row) => { const p = preps[rdKey(row)]; if (p) p.adopted = true; return !!p; };
    const preparing = (row) => !!preps[rdKey(row)];
    // an address that did not answer: not ready any more, and what was added for it goes
    function unready(row) {
      const key = rdKey(row), e = get(key);
      if (!e) return Promise.resolve();
      delete V()[key]; flush();
      return e.id && A()[e.id] && A()[e.id].rdy ? drop(e.id) : Promise.resolve();
    }
    // an info-hash row that rd.js resolved at a press: pressed again, it starts from the same address
    function keep(row, want, f) {
      const lc = linkLib({want});
      if (rdFlagged(row) && hashOf(row) && f && f.url) put(rdKey(row), 'ok', {url: f.url, ut: now(), x: idxOf(row), fn: f.name || '', mime: f.mime || '', w: lc ? JSON.stringify(lc.wantOf(want)) : undefined});
    }
    // the sheet closed / playback started: delete whatever a pre-check added and still holds (signal-free)
    async function cleanup() {
      const ids = Object.keys(preLive);
      for (let i = 0; i < ids.length; i++) await drop(ids[i]);
      return ids.length;
    }
    // top PRE_TOP RD rows of a title, once per title per session. onVerdict(row, r) per row. Serial (pace = 1/s).
    async function pre(rows, o) {
      o = o || {};
      const title = String(o.title || '');
      const done = preTitles[title] || 0;
      const todo = (rows || []).filter((r) => r && !r.dead && rdFlagged(r) && hashOf(r)).slice(0, Math.max(0, PRE_TOP - done));
      preTitles[title] = done + todo.length;
      const out = [];
      for (let i = 0; i < todo.length; i++) {
        if (o.signal && o.signal.aborted) break;
        const r = await check(todo[i], {signal: o.signal, pre: true});
        out.push({row: todo[i], r});
        if (o.onVerdict) o.onVerdict(todo[i], r);
      }
      return out;
    }
    // one row: verdict from the store, else the chain (shared by verify and a click: in-flight map by rdKey)
    function check(row, o) {
      o = o || {};
      const h = hashOf(row);
      if (!h) return Promise.resolve({v: 'unknown', why: 'nohash'});
      const key = 'ih:' + h.ih + ':' + (h.fi == null ? '-' : h.fi);
      // V10 P1: a click for an episode. A row that itself names another episode fails at once (no call, nothing
      // stored: the row is right for its own episode); a kept link is used only when its file is that episode
      const lc = linkLib(o);
      const wtag = lc ? JSON.stringify(lc.wantOf(o.want)) : '';
      const e0 = get(key);
      if (lc && (lc.hintCheck(o.want, nameOf(row)) || lc.hintCheck(o.want, (h.fi != null && e0 && e0.v === 'ok' && e0.fn) || ''))) return Promise.resolve({v: 'gone', why: 'file_mismatch', key});
      const e = (lc && h.fi == null && e0 && e0.v === 'ok' && e0.w !== wtag) || (e0 && (e0.v === 'notcached' || e0.v === 'gone') && o.press && o.recheck && now() - e0.t > 2 * MIN) ? null : e0;   // RD start: pressed again: an old 'not ready' is asked anew
      if (e && (!o.wantUrl || e.v !== 'ok')) return Promise.resolve(Object.assign({key, cached: true}, e));
      // V10 P2 (shared account, rule 4) / RD start: o.failed = the address of this row that just stopped answering. The
      // kept address is not used again; the account is read anew
      const stale0 = !!(o.failed && e && e.v === 'ok' && e.url === o.failed);
      if (stale0) index = null;
      if (e && e.v === 'ok' && e.url && !stale0 && now() - e.ut < TTL.url) return Promise.resolve(Object.assign({key, cached: true}, e));
      const run = inflight[key];
      // livecheck fix: a pre-check must not take the background verify's no-add answer ('unknown') as its own;
      // it waits for that run, then pre-checks if the account list said nothing
      if (run && (o.pre || o.pr) && run.noAdd && !run.pr && !o.waited) {
        return run.p.catch(() => null).then((x) => (x && x.v !== 'unknown' && x.v !== 'temp' ? x : check(row, Object.assign({}, o, {waited: true}))));
      }
      // V10 P5: a press on the row that is being resolved ahead takes that run; a weak answer (the budget of a
      // pre-resolve, an abort) is not the press's answer: it asks itself. Another episode of the pack never joins
      if (run && run.pr && !o.pr && o.wantUrl) {
        const own = () => check(row, Object.assign({}, o, {after: true}));
        return run.p.catch(() => null).then((x) => (o.signal && o.signal.aborted ? {v: 'temp', why: 'aborted', key} : x && x.v === 'ok' && x.url && run.w === wtag ? x : own()));
      }
      // a press for another episode / film of the same pack: after that run, not with its file
      if (run && !run.pr && o.wantUrl && h.fi == null && run.w !== wtag) return run.p.catch(() => null).then(() => (o.signal && o.signal.aborted ? {v: 'temp', why: 'aborted', key} : check(row, o)));
      if (run && run.pr) return run.p;                                       // the background check, or a second prepare
      if (run && (!o.wantUrl || run.wantUrl) && (o.noAdd || o.pre || !run.noAdd)) return run.p;
      const p = (async () => {
        let r;
        try {
          let u = null, stale = false;   // RD start: a dead address first gets a new one from the same link (no add); a link that is gone reads the account anew
          if (e && e.v === 'ok' && e.link && o.wantUrl) {                    // ok verdict, old url: one unrestrict
            try { u = await unrestrict(e.link, o.signal, o.pr ? 'pre' : undefined, o.press ? {press: true, on: o.on} : null); } catch (err) {
              // 7.0.2 fix: the stored link died (the owner deleted that torrent): ask the account again, not 'gone'
              if (!(err && err.verdict === 'gone')) throw err;
              stale = true; index = null;
            }
          }
          if (e && e.v === 'ok' && e.link && o.wantUrl && !stale) r = {v: 'ok', url: u && u.url, file: u, id: e.id, link: e.link};
          else { const LK = coreLib(); r = LK ? await chainCore(LK, h, o) : o.pre ? await chainPre(h, o) : await chain(h, o); }
        } catch (err) { r = {v: (err && err.verdict) || 'temp', why: (err && (err.why || err.verdict)) || 'error'}; }
        r.key = key;
        if (r.nostore) return r;                                             // V10 P1: about this request, not about the link
        const pf = o.pre ? {pre: 1} : o.pr ? {x: o.fileIdx} : {};
        if (r.file && r.file.mime) pf.mime = r.file.mime;
        if (r.v === 'ok' && r.link && fnBy[r.link]) pf.fn = fnBy[r.link];
        if (r.v === 'ok' && lc && h.fi == null) pf.w = wtag;
        put(key, r.v, r.v === 'ok' ? Object.assign({id: r.id, link: r.link, url: r.url || '', ut: r.url ? now() : 0}, pf) : Object.assign({why: r.why, q: r.q ? 1 : 0}, pf));
        return r;
      })().finally(() => { if (inflight[key] && inflight[key].p === p) delete inflight[key]; });
      inflight[key] = {p, wantUrl: !!o.wantUrl, noAdd: !!o.noAdd, pr: !!o.pr, w: wtag};
      return p;
    }
    // background: the first EAGER RD rows (visible first), 3 at a time (2 for hash-mode rows). onVerdict(row, r) per row.
    async function verify(rows, o) {
      o = o || {};
      const todo = (rows || []).filter((r) => r && !r.dead && rdFlagged(r) && hashOf(r)).slice(0, o.limit || EAGER);
      const hashMode = todo.filter((r) => r.status === 'rd'), urlRows = todo.filter((r) => r.status !== 'rd');
      const pool = async (list, n) => {
        let i = 0;
        const worker = async () => {
          while (i < list.length) {
            const row = list[i++];
            if (o.signal && o.signal.aborted) return;
            const r = await check(row, {signal: o.signal, noAdd: o.allowAdd !== true});
            if (o.onVerdict) o.onVerdict(row, r);
          }
        };
        const ws = [];
        for (let k = 0; k < Math.min(n, list.length); k++) ws.push(worker());
        await Promise.all(ws);
      };
      await Promise.all([pool(urlRows, 3), pool(hashMode, now() < busyUntil ? 0 : 2)]);
      return todo.map((r) => ({row: r, verdict: get(rdKey(r))}));
    }
    // a click: the click IS P1. {url, file} on ok; {fallback:true, url:swapped add-on url} on temp/unknown; else {v, why}
    // 9.4.2: a click has a budget (o.timeout, default RESOLVE_MS). Past it the check is ABORTED (its own signal, linked
    // to the caller's), and we wait up to SETTLE_MS for it to stop and delete what it added before answering, so a
    // fallback to the add-on's /resolve never runs while our check still holds the same hash (no double torrents)
    async function resolve(row, o) {
      o = o || {};
      const ac = typeof AbortController === 'function' ? new AbortController() : null;
      const outer = o.signal;
      const kill = () => { if (ac && !ac.signal.aborted) ac.abort(); };
      if (outer) { if (outer.aborted) kill(); else if (outer.addEventListener) outer.addEventListener('abort', kill, {once: true}); }
      pressing++;
      const p = check(row, Object.assign({}, o, {wantUrl: true, press: true, signal: ac ? ac.signal : outer}));
      const free = () => { pressing--; };
      p.then(free, free);
      let tm = 0;
      const late = new Promise((ok) => { tm = setTimeout(() => ok(null), o.timeout > 0 ? o.timeout : RESOLVE_MS); });
      let r = await Promise.race([p, late]);
      clearTimeout(tm);
      if (!r) {
        kill();
        if (preps[rdKey(row)]) preps[rdKey(row)].kill();                     // V10 P5: the run this press had taken over
        let st = 0;
        await Promise.race([p.catch(() => null), new Promise((ok) => { st = setTimeout(ok, SETTLE_MS); })]);
        clearTimeout(st);
        r = {v: 'temp', why: 'timeout'};
      }
      if (r.v === 'ok' && r.url) { used(row); return Object.assign({}, r, {play: r.url}); }
      if (r.v === 'temp' || r.v === 'unknown' || r.v === 'rate' || r.v === 'account' || (r.v === 'ok' && !r.url)) {
        return Object.assign({}, r, {fallback: true, play: row.url ? swapToken(row.url, deps.token && deps.token()) : ''});
      }
      return r;
    }
    // verifier-added torrents: ok ones are kept 24 h after their last use, then removed (only ids we added)
    // V10 P2 (flag `journal`, deps.journal() -> linkspec.journal or null): a kept torrent goes inUseMin (4 h) after its
    // last use instead of 24 h, and each id is read again before the delete - one that is gone (or is now another
    // torrent) is only forgotten. o.ahead (ms): as if that much later (tests, the bench)
    async function sweep(o) {
      A(); syncA();
      const a = A(), jc = deps.journal ? deps.journal() : null, t = now() + ((o && o.ahead) || 0);
      const age = jc ? (jc.inUseMin || 240) * MIN : 24 * H;
      const ids = Object.keys(a).filter((id) => t - a[id].t > age || (a[id].retry && t - a[id].t > MIN) || (a[id].rdy && t >= a[id].rdy));
      let n = 0;
      for (let i = 0; i < ids.length; i++) {
        const id = ids[i];
        if (id.slice(0, 2) === 'p:') { try { n += await sweepLost(id); } catch (e) { /* asked again at the next sweep */ } continue; }
        if (jc) {
          let info = null;
          try { info = await call('/torrents/info/' + id); } catch (e) { if (e && e.verdict === 'gone') { delete A()[id]; flush(); continue; } }
          if (info && info.hash && a[id] && a[id].ih && String(info.hash).toLowerCase() !== a[id].ih) { delete A()[id]; flush(); continue; }
        }
        await drop(id);
        if (!A()[id]) n++;
      }
      return jc ? n : ids.length;
    }
    // 9.4.2 (Telegram-style warm-up, side-effect free): load the account list while the sheet is open, and renew the
    // direct link of verified rows whose link is older than FRESH_AGE (unrestrict only: never adds, never selects)
    function warm() { return accountIndex().then(() => true, () => false); }
    async function keepFresh(rows, n) {
      const out = [];
      const list = (rows || []).filter((r) => r && !r.dead && rdFlagged(r) && hashOf(r)).filter((r) => {
        const e = get(rdKey(r));
        return e && e.v === 'ok' && e.link && !(e.url && now() - (e.ut || 0) < FRESH_AGE);
      }).slice(0, n || 2);
      for (let i = 0; i < list.length; i++) {
        const key = rdKey(list[i]), e = get(key);
        try {
          const u = await unrestrict(e.link, null, 'bg');
          if (u && u.url) { put(key, 'ok', {id: e.id, link: e.link, url: u.url, ut: now(), pre: e.pre, w: e.w, x: e.x, fn: e.fn, mime: e.mime}); out.push(key); }
        } catch (err) { /* resolve() handles a dead link on the click */ }
      }
      return out;
    }
    const verdictOf = (row) => get(rdKey(row));
    // the reason a row is hidden by its RD verdict, or '' (states: verified | pending | rejected, with a reason)
    function state(row) {
      if (!rdFlagged(row)) return {state: 'pending'};
      const e = verdictOf(row);
      if (!e) return {state: 'pending'};
      if (e.v === 'ok') return {state: 'verified', why: 'rd_ok'};
      if (HIDE[e.v]) return {state: 'rejected', why: e.v === 'placeholder' ? 'placeholder' : e.v};
      return {state: 'pending'};
    }
    return {ready, prepare, preparing, adopt, used, unready, keep, verify, pre, cleanup, resolve, check, warm, keepFresh, sweep, verdictOf, state, stats, put, get, _t: {pre: () => Object.keys(preLive), rate: () => rateUntil, busy: () => busyUntil, account: () => now() < accountUntil}};
  }

  // 7.1.2: may an AUTOMATIC move (fail-over, auto-play, the player's next link) take this row? Only a row that is
  // not RD-native, or verified / cached. Never an uncached one ('rd' status) nor one the pre-check left pending (not
  // in the account): resolving it calls selectFiles, which STARTS an RD download ("being downloaded" placeholder)
  // 7.2 (4יב): route-aware - a torrent row this device's engine verified (row.p2p, torrent.js) moves automatically on
  // the P2P route; a torrent row with only the RD route still never does
  function autoOk(row, e, route) {
    if (!row) return false;
    // route: torrent.js routeOf on this device ('' = no P2P route, the gate is closed); null only in pure callers
    if (route === 'p2p' || (route == null && row.hash && !row.url && row.p2p && row.p2p.state === 'verified' && row.p2p.route !== 'off')) return true;
    if (rdFlagged(row) && (row.rdOk || row.verified || (row.probe && row.probe.ok === true) || (e && e.v === 'ok'))) return true;
    if (row.hash && !row.url) return false;                    // 7.2: an info-hash row with neither a P2P route nor an RD verdict
    if (!rdFlagged(row)) return true;
    if (e && HIDE[e.v]) return false;
    if (row.status === 'rd' || row.status === 'torrent') return false;
    if (e && e.v === 'unknown' && e.why === 'pending') return false;
    return true;
  }
  const pure = {NEVER_KEYS, autoOk, TTL, EAGER, PRE_TOP, PRE_GAP, PRE_CAP, POLL, READY_MS, CALL_MS, LIST_MS, RESOLVE_MS, FRESH_AGE, maskUrl, swapToken, hashOf, rdKey, rdFlagged, codeVerdict, statusVerdict, p2Verdict, videoIds, linkFor, linkMatch, nameOf, create};
  if (typeof module === 'object' && module.exports) { module.exports = pure; return; }
  const TN = G.TN;
  if (!TN) return;
  let eng = null, linkP = null;
  // V10 P1: linkcore for the episode match (flag `match`; the device key link_v10_match overrides it). Loaded once;
  // only a press that names an episode waits for it (resolve below), so the sheet's verify / pre-check never do
  const linkLoad = () => linkP || (linkP = G.TNLink || !TN.loadScript ? Promise.resolve() :
    Promise.resolve(TN.loadScript('linkspec.js')).then(() => TN.loadScript('linkcore.js')).then(() => null, () => null));
  async function engine() {
    if (eng) return eng;
    const rd = await TN.provider('rd');
    if (!rd || !rd.api) return null;
    linkLoad();                                      // V10 P1: not awaited - an await here delays the sheet's verify / pre-check
    eng = create({
      link: () => { try { return G.TNLink && G.TNLink.flag('match', TN.get('link_v10_match', null)) ? G.TNLink : null; } catch (e) { return null; } },
      // V10 P2: the journal limits when the flag `journal` is on (the device key link_v10_journal overrides it)
      journal: () => { try { return G.TNLink && G.TNLink.flag('journal', TN.get('link_v10_journal', null)) ? Object.assign({}, G.TNLinkSpec && G.TNLinkSpec.journal) : null; } catch (e) { return null; } },
      // V10 P3: the state machine when the flag `rdcore` is on (device key link_v10_rdcore) and linkcore is loaded with `match` on
      core: () => { try { const L = G.TNLink; return L && L.rdDrive && L.flag('match', TN.get('link_v10_match', null)) && L.flag('rdcore', TN.get('link_v10_rdcore', null)) ? L : null; } catch (e) { return null; } },
      others: () => { try { const j = TN.get('rd_journal', {}) || {}; return Object.keys(j).filter((k) => j[k].st === 'ready').length; } catch (e) { return 0; } },
      api: (p, o) => rd.api(p, o), refresh: () => rd.fresh && rd.fresh(), token: () => (TN.get('rd_token', '') || ''),
      load: (k, d) => { try { return TN.get(k, d); } catch (e) { return d; } }, save: (k, v) => { try { TN.put(k, v); } catch (e) { /* full */ } },
      log: (l) => { if (TN.log) TN.log(l); },
    });
    return eng;
  }
  // V10 P5: the linkspec flag `preresolve` (device key link_v10_preresolve). Needs rdcore (the request budget) and the
  // journal; the viewer's switch rd_ready (rd.js settings) off = nothing is added to the account before a press
  const coreJ = () => { try { const L = G.TNLink; return !!(L && L.rdDrive && L.flag('match', TN.get('link_v10_match', null)) && L.flag('rdcore', TN.get('link_v10_rdcore', null)) && L.flag('journal', TN.get('link_v10_journal', null))); } catch (e) { return false; } };
  const prepOn = () => { try { const L = G.TNLink; return !!(L && L.rdDrive && L.flag('match', TN.get('link_v10_match', null)) && L.flag('rdcore', TN.get('link_v10_rdcore', null)) && L.flag('journal', TN.get('link_v10_journal', null)) &&
    L.flag('preresolve', TN.get('link_v10_preresolve', null)) && TN.get('rd_ready', true) !== false); } catch (e) { return false; } };
  async function hasRd() { const rd = await TN.provider('rd'); return !!(rd && rd.hasToken && rd.hasToken()); }
  G.TNRdv = Object.assign({}, pure, {
    async verify(rows, o) { if (!(await hasRd())) return []; const e = await engine(); return e ? e.verify(rows, o) : []; },
    async resolve(row, o) { if (!(await hasRd())) return {v: 'unknown', fallback: true, play: row.url}; const e = await engine(); if (e && o && o.want) await linkLoad(); return e ? e.resolve(row, o) : {v: 'unknown', fallback: true, play: row.url}; },
    state(row) { return eng ? eng.state(row) : {state: 'pending'}; },
    autoOk(row) { return autoOk(row, eng ? eng.verdictOf(row) : null, G.TNP2P ? String(G.TNP2P.routeOf(row) || '') : ''); },
    prepOn,
    // V10 P5: ready / preparing / adopt / used / unready / keep answer at once (no request); they say nothing while the flag is off
    ready(row, want) { return eng && prepOn() ? eng.ready(row, want) : null; },
    preparing(row) { return !!eng && eng.preparing(row); },
    adopt(row) { return !!eng && eng.adopt(row); },
    // V10 P6 (flag `race`): the second link of a press, under prepare()'s rules (only a row the add-on calls cached is
    // added). Needs rdcore + match + journal, not `preresolve`. -> {url, mine: this call resolved it} | null
    async second(row, o) {
      if (!(await hasRd())) return null;
      const e = await engine();
      await linkLoad();
      if (!e || !coreJ()) return null;
      const had = !!e.ready(row, o && o.want) || e.preparing(row), k = await e.prepare(row, o).catch(() => null);
      return k ? {url: k.url, mime: k.mime, mine: !had} : null;
    },
    used(row) { if (eng) eng.used(row); },
    unready(row) { return eng ? eng.unready(row) : Promise.resolve(); },
    keep(row, want, f) { if (eng && prepOn()) eng.keep(row, want, f); },
    async prepare(row, o) { if (!(await hasRd())) return null; const e = await engine(); await linkLoad(); return e && prepOn() ? e.prepare(row, o) : null; },
    // with pre-resolve on, the add-and-delete check of the top 3 is not run: it would delete what prepare() keeps
    async pre(rows, o) { if (!(await hasRd())) return []; const e = await engine(); if (prepOn()) return []; return e ? e.pre(rows, o) : []; },
    cleanup() { return eng ? eng.cleanup() : Promise.resolve(0); },
    async warm() { if (!(await hasRd())) return false; const e = await engine(); return e ? e.warm() : false; },
    async keepFresh(rows, n) { if (!(await hasRd())) return []; const e = await engine(); return e ? e.keepFresh(rows, n) : []; },
    async sweep(o) { const e = await engine(); return e ? e.sweep(o) : 0; },
  });
})(typeof self !== 'undefined' ? self : globalThis);
