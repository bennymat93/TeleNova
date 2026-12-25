/* TeleNova web - torrent rows from the owner's OWN sources (design 4יב). Pure core, no DOM, no network of its own.
// The app adds NO torrent source or indexer: this file only decides what to do with infoHash / magnet rows that the
// owner's Stremio add-ons and My sources entries already return.
//
// PUBLIC API (self.TNTorrent, module.exports under Node)
//   parseMagnet(u) -> {hash, dn, tr[]} | null          hex (40) or base32 (32) btih, dn, tr
//   gate(dev) -> '' | reason                            p2p_off, p2p_notice, vpn_needed, engine_missing
//   pending(rows, dev)                                  every torrent row without a p2p state gets {state:'pending', why}
//   verdict(meta, row, q) -> p2p                        verified / rejected with the reason (never silent)
//   checkTop(rows, eng, dev, o) -> Promise              at most CHECK_TOP rows, MAX_SWARMS at once, behind the gate
//   routeOf(row, dev) -> 'rd' | 'p2p' | ''              autoOk / chain use it; rankStatus(row) -> STATUS_RANK key
//   split(rows) -> {shown, hidden}                      rows in == shown + hidden (never a silent drop)
//   remember(why) -> bool                               device reasons are never stored in link memory
//   torrentioMigrate(get) -> bool                       the first-run value of rd_torrentio_on (see below)
//   torrServer({url, fetch, https}) -> engine adapter   {usable, why, detect, check, open, setLimits}
//   validServerUrl(u, https) -> '' | reason
// ENGINE ADAPTER: {name, detect() -> bool, check(row, signal) -> meta, open(row) -> {url, close()}, setLimits(s)}
//   meta = {files: [{name, size}], peers, seeds, pieces: 0..1 share of the first ~3 min available, rate (bytes/s)}
*/
(function (G) {
  'use strict';
  const MIN_PEERS = 3, CHECK_TOP = 3, MAX_SWARMS = 3, META_MS = 10000, META_V10 = 8000, CALL_MS = 5000, KEEP_MS = 300000, ALL_MS = 15000, SIZE_TOL = 0.03;
  // per device, never synced (twins.js LOCAL): the keys and their defaults
  const DEFAULTS = Object.freeze({torrent_p2p: false, torrent_engine: 'auto', torrserver_url: '', torrent_up_kbps: 150,
    torrent_keep: 'delete', torrent_cache_mb: 2048, torrent_vpn_required: false, torrent_notice_ok: 0, torrent_wt: true});      // 11.16.0: the browser engine plays; it still needs torrent_p2p and the notice
  const KEYS = Object.freeze(Object.keys(DEFAULTS));
  const PENDING = Object.freeze(['p2p_off', 'p2p_notice', 'vpn_needed', 'engine_missing', 'checking', 'p2p_unchecked']);
  const REJECT = Object.freeze(['no_metadata', 'no_peers', 'seeds', 'file_mismatch', 'size_mismatch', 'pack', 'pieces_missing', 'no_browser_peers', 'engine_error']);
  const DEVICE_WHY = Object.freeze(['no_browser_peers', 'engine_missing', 'p2p_off', 'p2p_notice', 'vpn_needed', 'checking', 'p2p_unchecked', 'engine_error']);

  const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  function b32hex(s) {
    let bits = '', out = '';
    for (const c of String(s).toUpperCase()) { const v = B32.indexOf(c); if (v < 0) return ''; bits += ('0000' + v.toString(2)).slice(-5); }
    for (let i = 0; i + 4 <= bits.length; i += 4) out += parseInt(bits.slice(i, i + 4), 2).toString(16);
    return out.length === 40 ? out : '';
  }
  function parseMagnet(u) {
    const s = String(u || '');
    if (!/^magnet:\?/i.test(s)) return null;
    let hash = '', dn = '';
    const tr = [], ws = [];
    for (const part of s.slice(8).split('&')) {
      const i = part.indexOf('='); if (i < 0) continue;
      const k = part.slice(0, i).toLowerCase();
      let v = part.slice(i + 1); try { v = decodeURIComponent(v.replace(/\+/g, ' ')); } catch (e) { /* raw */ }
      if (k === 'xt' && !hash) { const m = /^urn:btih:([a-z0-9]+)$/i.exec(v); if (m) hash = m[1].length === 40 && /^[0-9a-f]+$/i.test(m[1]) ? m[1].toLowerCase() : m[1].length === 32 ? b32hex(m[1]) : ''; }
      else if (k === 'dn') dn = v;
      else if (k === 'ws' && /^https?:\/\//i.test(v)) ws.push(v);      // a web seed: the file on a plain web server
      else if (k === 'tr' && /^(udp|https?|wss?):\/\//i.test(v)) tr.push(v);
    }
    return hash ? Object.assign({hash, dn, tr}, ws.length ? {ws} : {}) : null;
  }
  // a Stremio stream's `sources` (["tracker:udp://...", "dht:<hash>"]) -> tracker urls
  const trackersOf = (s) => ((s && s.sources) || []).map((x) => String(x)).filter((x) => /^tracker:/i.test(x)).map((x) => x.slice(8));

  // dev = {on, noticeAt, vpnRequired, vpn: true|false|null, engine: adapter|null}
  function gate(dev) {
    const d = dev || {};
    if (!d.on) return 'p2p_off';
    if (!d.noticeAt) return 'p2p_notice';
    if (d.vpnRequired && d.vpn !== true) return 'vpn_needed';
    if (!d.engine || d.engine.noPlay) return 'engine_missing';      // V10 P8 (D2): an engine that cannot play is never asked: no swarm contact, nothing "verified"
    return '';
  }
  // a Torrentio row (rd.js hash mode: rd / status 'rd') is the app's own indexer, not the owner's source: never P2P
  const isTorrent = (r) => !!(r && r.hash && !r.url && !r.rd && r.status !== 'rd' && r.origin !== 'torrentio');
  function pending(rows, dev) {
    const why = gate(dev);
    for (const r of rows || []) if (isTorrent(r) && !(r.p2p && r.p2p.state !== 'pending')) r.p2p = {state: 'pending', why: why || 'p2p_unchecked', at: Date.now()};
    return rows;
  }
  const SXE = /\bs(\d{1,2})[ ._-]?e(\d{1,3})\b|\b(\d{1,2})x(\d{2,3})\b/i;
  // V10 P1: linkcore.matchFile for an episode request when the linkspec flag `match` is on (the device key
  // link_v10_match, or matchFlag(v) in a harness, overrides it). null = the old rule below
  let NODE_LC = null, matchOv = null;
  try { if (typeof module === 'object' && module.exports) NODE_LC = require('./linkcore.js'); } catch (e) { /* not there: old rule */ }
  const matchFlag = (v) => { matchOv = v; };
  function linkLib(q) {
    const L = G.TNLink || NODE_LC;
    if (!L || !q || !(L.isEpisode(q) || L.isFilm(q))) return null;
    let ov = matchOv;
    try { if (ov == null && G.TN && G.TN.get) ov = G.TN.get('link_v10_match', null); } catch (e) { /* no store */ }
    return L.flag('match', ov) ? L : null;
  }
  function pickFile(meta, row, q) {
    const files = (meta && meta.files) || [];
    const LC = linkLib(q);
    if (LC) {                                    // the wanted episode, or a reason: 'pack' (not in it) / file_mismatch (the row's file is another)
      const m = LC.matchFile(files, q, {fileIdx: row.fileIdx >= 0 ? row.fileIdx : null, fileName: row.file || ''});
      if (m.error) return m.error === 'pack_no_match' && m.why !== 'no_video' ? {pack: true} : null;
      return {f: files[m.index], i: m.index};
    }
    if (row.fileIdx >= 0 && files[row.fileIdx]) return {f: files[row.fileIdx], i: row.fileIdx};
    if (row.file) { const i = files.findIndex((f) => f.name === row.file || String(f.name).split('/').pop() === row.file); if (i >= 0) return {f: files[i], i}; }
    const vids = files.map((f, i) => ({f, i})).filter((x) => /\.(mkv|mp4|m4v|avi|ts|webm|mov)$/i.test(x.f.name));
    if (q && q.season != null && q.episode != null) {
      const hit = vids.filter((x) => { const m = SXE.exec(x.f.name); return m && +(m[1] || m[3]) === +q.season && +(m[2] || m[4]) === +q.episode; });
      return hit.length ? hit[0] : vids.length > 1 ? {pack: true} : vids[0] || null;
    }
    return vids.sort((a, b) => b.f.size - a.f.size)[0] || null;
  }
  // o (V10 P8, the viewer's own press): {min: fewest peers, size: false = the size is not compared}
  function verdict(meta, row, q, o) {
    const at = Date.now(), out = (state, why, x) => Object.assign({state, why, at}, x || {});
    if (!meta || meta.error === 'timeout' || !meta.files) return out('rejected', meta && meta.error && meta.error !== 'timeout' ? meta.error : 'no_metadata');
    const peers = meta.peers | 0, seeds = meta.seeds | 0, base = {peers, seeds, eng: meta.eng || ''};
    if (meta.browserPeers === 0) return out('rejected', 'no_browser_peers', base);
    if (!peers && !seeds) return out('rejected', 'no_peers', base);
    if (Math.max(seeds, peers) < ((o && o.min) || MIN_PEERS)) return out('rejected', 'seeds', base);
    const p = pickFile(meta, row, q);
    if (!p) return out('rejected', 'file_mismatch', base);
    if (p.pack) return out('rejected', 'pack', base);
    if (q && q.season != null && q.episode != null) { const m = SXE.exec(p.f.name); if (m && (+(m[1] || m[3]) !== +q.season || +(m[2] || m[4]) !== +q.episode)) return out('rejected', 'file_mismatch', base); }
    if (!(o && o.size === false) && row.size > 0 && p.f.size > 0 && Math.abs(p.f.size - row.size) / row.size > SIZE_TOL) return out('rejected', 'size_mismatch', Object.assign(base, {size: p.f.size}));
    if (meta.pieces != null && meta.pieces < 1) return out('rejected', 'pieces_missing', base);
    return out('verified', 'ok', Object.assign(base, {file: p.f.name, fileIdx: p.i, size: p.f.size, rate: meta.rate || 0}));
  }
  const withTimeout = (p, ms) => new Promise((res) => { const t = setTimeout(() => res({error: 'timeout'}), ms); Promise.resolve(p).then((v) => { clearTimeout(t); res(v); }, (e) => { clearTimeout(t); res({error: (e && e.code) || 'engine_error'}); }); });
  // every call of eng.check contacts the swarm (IP exposed): only behind the gate, at most CHECK_TOP rows, MAX_SWARMS at once
  async function checkTop(rows, eng, dev, o) {
    const opt = o || {};
    const list = (rows || []).filter(isTorrent);
    pending(list, Object.assign({}, dev, {engine: eng}));
    if (gate(Object.assign({}, dev, {engine: eng}))) return list;
    const top = list.filter((r) => !(r.p2p && (r.p2p.state === 'verified' || r.p2p.state === 'rejected'))).slice(0, opt.top || CHECK_TOP);
    top.forEach((r) => { r.p2p = {state: 'pending', why: 'checking', at: Date.now()}; });
    let next = 0;
    const lane = async () => {
      while (next < top.length) {
        const r = top[next++];
        if (dev.onActivity) dev.onActivity('check', r);
        const meta = await withTimeout(eng.check(r, opt.signal), Math.min(opt.metaMs || META_MS, opt.allMs || ALL_MS));
        r.p2p = opt.signal && opt.signal.aborted && !(meta && meta.files) ? {state: 'pending', why: 'p2p_unchecked', at: Date.now()} : verdict(meta, r, opt.q);
        if (eng.settle) eng.settle(r, r.p2p.state === 'verified' && !(opt.signal && opt.signal.aborted));
        if (opt.onRow) opt.onRow(r);
      }
    };
    await Promise.all(Array.from({length: Math.min(MAX_SWARMS, top.length)}, lane));
    list.forEach((r) => { if (r.p2p && r.p2p.why === 'checking') r.p2p = {state: 'pending', why: 'p2p_unchecked', at: Date.now()}; });
    return list;
  }
  // V10 P8 (flag p2p): a row the viewer pressed before it was checked. Metadata by 8 s and a connected peer, else the
  // reason; few seeds or another size do not stop the viewer's own choice. -> the verdict (fileIdx = what to open)
  async function pressCheck(eng, row, q, signal) {
    const meta = await withTimeout(eng.check(row, signal), META_V10 + 100), v = verdict(meta, row, q, {min: 1, size: false});
    if (eng.settle) eng.settle(row, v.state === 'verified');
    return v;
  }
  // which route can play this row automatically on this device
  function routeOf(row, dev) {
    if (!row) return '';
    if (row.url && (row.status === 'cached' || row.rdOk || row.verified)) return 'rd';
    if (isTorrent(row) && row.p2p && row.p2p.state === 'verified' && !gate(dev || {on: true, noticeAt: 1, engine: {}})) return 'p2p';
    return '';
  }
  // the STATUS_RANK key: a verified torrent plays as 'p2p' (cached > direct > p2p > rd > external > torrent > rejected)
  function rankStatus(row) {
    if (!isTorrent(row) || !row.p2p) return row && row.status;
    return row.p2p.state === 'verified' ? 'p2p' : row.p2p.state === 'rejected' ? 'torrent_bad' : row.status;
  }
  function split(rows) {
    const shown = [], hidden = [];
    for (const r of rows || []) (r && r.p2p && r.p2p.state === 'rejected' && !r.url ? hidden : shown).push(r);
    return {shown, hidden};
  }
  const remember = (why) => DEVICE_WHY.indexOf(why) < 0;
  // rd_torrentio_on, first run of 7.2 on this browser. The web never had an off switch: every browser with an RD token
  // has been showing Torrentio rows. So: token present now -> ON (nothing the owner relies on disappears); no token ->
  // OFF (new installs: the app adds no source of its own). An explicit earlier value always wins.
  function torrentioMigrate(get) {
    const cur = get('rd_torrentio_on', null);
    if (cur === true || cur === false) return cur;
    return !!String(get('rd_token', '') || '').trim();
  }
  // ---------------------------------------------------------------- TorrServer (the owner's own, by url)
  const LOCAL = /^(localhost|127\.\d+\.\d+\.\d+|\[::1\])$/i;
  function validServerUrl(u, https) {
    let x; try { x = new URL(String(u || '').trim()); } catch (e) { return 'bad_url'; }
    if (!/^https?:$/.test(x.protocol) || !x.hostname) return 'bad_url';
    if (https && x.protocol === 'http:' && !LOCAL.test(x.hostname)) return 'mixed_content';   // an https page can reach only http://localhost
    return '';
  }
  // TorrServer MatriX API (POST /torrents {action}, GET /stream): paths from its docs, not verified against a live server
  function torrServer(o) {
    const why = validServerUrl(o.url, o.https);
    const base = String(o.url || '').trim().replace(/\/+$/, '');
    const f = o.fetch;
    const post = async (path, body, signal) => { const r = await f(base + path, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body), signal}); if (!r.ok) throw Object.assign(new Error('http'), {code: 'engine_error'}); return r.json(); };
    const added = {};
    // V10 P8 (o.v10() = flag p2p): the swarm of a verified row on the screen is kept (at most KEEP_MS, until the list
    // closes), every engine call has a deadline, metadata has META_V10
    const v10 = () => { try { return typeof o.v10 === 'function' ? !!o.v10() : !!o.v10; } catch (e) { return false; } };
    const kept = new Map(), playing = new Set();
    const pause = (ms) => new Promise((r) => setTimeout(r, ms));
    const timed = async (path, body, ms, signal) => {
      const ac = new AbortController(), off = () => ac.abort(), tm = setTimeout(off, Math.max(1, ms));
      if (signal) { if (signal.aborted) off(); else signal.addEventListener('abort', off, {once: true}); }
      try { return await post(path, body, ac.signal); } finally { clearTimeout(tm); if (signal) signal.removeEventListener('abort', off); }
    };
    const drop = (h) => { clearTimeout(kept.get(h)); kept.delete(h); if (!playing.has(h)) timed('/torrents', {action: 'drop', hash: h}, CALL_MS).catch(() => {}); };
    const filesOf = (t) => ((t && t.file_stats) || []).map((x) => ({name: String(x.path || ''), size: +x.length || 0}));
    const peersOf = (t) => +(t && (t.active_peers || t.total_peers)) || 0, seedsOf = (t) => +(t && t.connected_seeders) || 0;
    async function look(row, link, signal) {
      const t0 = Date.now(), left = () => META_V10 - (Date.now() - t0), get = () => timed('/torrents', {action: 'get', hash: row.hash}, Math.min(CALL_MS, left()), signal);
      try {
        let st = await timed('/torrents', {action: 'add', link, save_to_db: false}, left(), signal), files = filesOf(st);
        while (!files.length) {                       // the engine answered before the swarm did
          if (left() < 300) throw new Error('timeout');
          await pause(250);
          st = await get(); files = filesOf(st);
        }
        const metaMs = Date.now() - t0;
        st = await get().catch(() => st);
        // metadata the engine already had says nothing about the swarm: its peers get up to 3 s to connect
        while (metaMs < 500 && !peersOf(st) && !seedsOf(st) && Date.now() - t0 < 3000) { await pause(250); st = await get(); }
        return {files, peers: peersOf(st), seeds: seedsOf(st), eng: 'torrserver'};
      } catch (e) {
        drop(row.hash);
        return {error: (signal && signal.aborted) || left() < 300 ? 'timeout' : (e && e.code) || 'engine_error'};
      }
    }
    return {
      name: 'torrserver', usable: !why, why,
      async detect() { if (why) return false; try { const r = await f(base + '/echo', {}); return !!r.ok; } catch (e) { return false; } },
      async check(row, signal) {
        const link = row.magnet || ('magnet:?xt=urn:btih:' + row.hash + (row.trackers || []).map((t) => '&tr=' + encodeURIComponent(t)).join(''));
        if (v10()) return look(row, link, signal);
        const t = await post('/torrents', {action: 'add', link, save_to_db: false}, signal);
        added[row.hash] = 1;
        const files = ((t && t.file_stats) || []).map((x) => ({name: String(x.path || ''), size: +x.length || 0}));
        const st = await post('/torrents', {action: 'get', hash: row.hash}, signal).catch(() => t);
        const out = {files: files.length ? files : null, peers: +(st && (st.active_peers || st.total_peers)) || 0, seeds: +(st && st.connected_seeders) || 0, eng: 'torrserver'};
        if (!o.keep) post('/torrents', {action: 'drop', hash: row.hash}).catch(() => {});   // drop the swarm right after the check
        return out;
      },
      settle(row, ok) {
        if (!v10()) return;
        if (!ok) { drop(row.hash); return; }
        clearTimeout(kept.get(row.hash));
        const tm = setTimeout(() => drop(row.hash), KEEP_MS);
        if (tm && tm.unref) tm.unref();
        kept.set(row.hash, tm);
      },
      release(rows) { (rows ? rows.map((r) => r.hash) : Array.from(kept.keys())).forEach((h) => { if (kept.has(h)) drop(h); }); },
      open(row) {
        if (v10()) { clearTimeout(kept.get(row.hash)); kept.delete(row.hash); playing.add(row.hash); }
        const idx = (row.p2p && row.p2p.fileIdx >= 0 ? row.p2p.fileIdx : row.fileIdx >= 0 ? row.fileIdx : 0) + 1;   // TorrServer counts files from 1
        const name = encodeURIComponent(String((row.p2p && row.p2p.file) || row.file || 'video').split('/').pop());
        return {url: base + '/stream/' + name + '?link=' + row.hash + '&index=' + idx + '&play', close: () => (playing.delete(row.hash), o.keepAfter ? null : post('/torrents', {action: 'rem', hash: row.hash}).catch(() => {}))};
      },
      // V10 P8: 'set' replaces ALL settings of the server (and restarts its torrents): read first, sent only when one differs
      async setLimits(s) {
        const want = {UploadRateLimit: s.torrent_up_kbps | 0, CacheSize: (s.torrent_cache_mb | 0) * 1048576};
        try {
          const now = await timed('/settings', {action: 'get'}, CALL_MS);
          if (!now || typeof now !== 'object' || now.CacheSize == null || Object.keys(want).every((k) => (Number(now[k]) || 0) === want[k])) return null;
          return await timed('/settings', {action: 'set', sets: Object.assign({}, now, want)}, CALL_MS);
        } catch (e) { return null; }
      },
    };
  }
  const api = {matchFlag, META_V10, pressCheck, MIN_PEERS, CHECK_TOP, MAX_SWARMS, META_MS, ALL_MS, DEFAULTS, KEYS, PENDING, REJECT, DEVICE_WHY, parseMagnet, trackersOf, gate, pending,
    verdict, checkTop, routeOf, rankStatus, split, remember, torrentioMigrate, validServerUrl, torrServer, isTorrent};
  if (typeof module === 'object' && module.exports) module.exports = api;
  else G.TNTorrent = api;
})(typeof self !== 'undefined' ? self : this);
