'use strict';
// TeleNova web (package player): find the ways to play a title and let the viewer choose one - the "links" screen of
// the Kodi build (TL/sources.Finder + TL/router.play): Telegram -> Real-Debrid (Torrentio) -> the viewer's Stremio
// addon servers -> Internet Archive -> YouTube -> Dailymotion -> anything registered. Rows carry quality / codec /
// HDR / audio / language / size badges, the same release found twice is listed once (union_dedup), the viewer's
// filters apply (min quality, hide CAM, language, Telegram first), links can be tested (first bytes + speed + file
// header), and a failed Real-Debrid link moves on to the next one by itself (router.play, 3 tries).
// Service 'sources': open(req) | pick(req), find(req, {signal, onRows}), play(row, req), register(name, fn), addons(),
//   setAddons(list), nextEpisode(req), resumeOf(key), keyOf(req), settingsPanel(el), testRow(row) + the pure helpers.
// req = {type:'movie'|'tv', id (TMDb), imdb, title, original, year, season, episode, poster}
// Nothing here logs or shows a URL: an addon URL or a Torrentio link can hold the viewer's token.
// Syntax: ES2019 only (this file may be loaded at start-up for the Play button of the title sheet).
(function (G) {
  // ------------------------------------------------------------ pure helpers (also tested in node)
  const QUAL = [[/\b(2160p|4k|uhd)\b/i, 2160], [/\b1440p\b/i, 1440], [/\b(1080p|fhd)\b/i, 1080], [/\b720p\b/i, 720],
    [/\b(576p|480p|sd|dvdrip|xvid)\b/i, 480], [/\b360p\b/i, 360]];
  const FLAGS = {'🇮🇱': 'he', '🇷🇺': 'ru', '🇬🇧': 'en', '🇺🇸': 'en', '🇺🇦': 'uk', '🇫🇷': 'fr', '🇩🇪': 'de', '🇪🇸': 'es', '🇮🇹': 'it',
    '🇯🇵': 'ja', '🇰🇷': 'ko', '🇨🇳': 'zh', '🇵🇹': 'pt', '🇧🇷': 'pt', '🇹🇷': 'tr', '🇵🇱': 'pl', '🇳🇱': 'nl', '🇸🇦': 'ar', '🇮🇳': 'hi'};
  const WORDS = [[/\b(heb|hebrew|hebsub|hebdub)\b|עברית|מדובב|תרגום מובנה/i, 'he'], [/\b(rus|russian)\b|русск|дубляж/i, 'ru'], [/\b(multi)\b/i, 'multi']];
  function quality(text) { for (const [re, q] of QUAL) if (re.test(text)) return q; return 0; }
  function sizeBytes(text) {
    const m = /([\d.,]+)\s*(TB|GB|MB|KB)\b/i.exec(text || '');
    if (!m) return 0;
    const n = parseFloat(m[1].replace(',', '.'));
    return Math.round(n * {KB: 1024, MB: 1048576, GB: 1073741824, TB: 1099511627776}[m[2].toUpperCase()]);
  }
  function langs(text) {
    const out = new Set();
    for (const [f, l] of Object.entries(FLAGS)) if (text.includes(f)) out.add(l);
    for (const [re, l] of WORDS) if (re.test(text)) out.add(l);
    return [...out];
  }
  // bytes -> '1.5 GB'; a text some provider gave instead of a number (a running time such as '1:32:10') stays as it is
  function sizeText(b) {
    if (typeof b === 'string' && b && !/^\d+(\.\d+)?$/.test(b)) return b;
    b = Number(b);
    return !(b > 0) ? '' : b >= 1073741824 ? (b / 1073741824).toFixed(1) + ' GB' : Math.max(1, Math.round(b / 1048576)) + ' MB';
  }
  // release-name tags (parser.py find_source / codec / hdr ideas): {codec, hdr, audio, src, cam}
  function tags(text) {
    const s = String(text || '');
    const pick = (list) => { for (const [re, v] of list) if (re.test(s)) return v; return ''; };
    const src = pick([[/\b(cam|camrip|hdcam|ts|telesync|hdts|tc|telecine)\b/i, 'CAM'], [/\b(remux)\b/i, 'REMUX'], [/\b(blu-?ray|bdrip|brrip)\b/i, 'BluRay'],
      [/\b(web-?dl|webrip|web)\b/i, 'WEB'], [/\b(hdtv|pdtv)\b/i, 'HDTV'], [/\b(dvdrip|dvd)\b/i, 'DVD']]);
    return {
      codec: pick([[/\b(hevc|[hx]\.?265)\b/i, 'HEVC'], [/\b(av1)\b/i, 'AV1'], [/\b([hx]\.?264|avc)\b/i, 'H.264'], [/\b(xvid|divx)\b/i, 'XviD'], [/\b(vp9)\b/i, 'VP9']]),
      hdr: pick([[/\b(dv|dovi|dolby[ .]?vision)\b/i, 'DV'], [/\b(hdr10\+?|hdr)\b/i, 'HDR']]),
      audio: pick([[/\b(atmos)\b/i, 'Atmos'], [/\b(truehd)\b/i, 'TrueHD'], [/\b(dts(-?hd)?(-?ma)?)\b/i, 'DTS'], [/\b(e-?ac-?3|ddp|dd\+)/i, 'EAC3'],
        [/\b(ac-?3|dd5\.?1)\b/i, 'AC3'], [/\b(aac)\b/i, 'AAC'], [/\b(opus)\b/i, 'Opus']]),
      src, cam: src === 'CAM',
    };
  }
  const ytId = (u) => { const m = /^https:\/\/(?:www\.|m\.)?(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/)|youtu\.be\/)([A-Za-z0-9_-]{11})(?:[?&#/]|$)/.exec(String(u || '')); return m ? m[1] : ''; };
  // 6.7.5: a Dailymotion page / embed address -> its video id
  const dmId = (u) => { const m = /^https:\/\/(?:www\.)?(?:dailymotion\.com\/(?:embed\/)?video\/|dai\.ly\/)([A-Za-z0-9]{4,12})(?:[?&#/_]|$)/.exec(String(u || '')); return m ? m[1] : ''; };
  // 6.7.5: a row that plays in an official embedded player (YouTube IFrame API, Dailymotion player) inside our own
  // player window: -> {kind: 'youtube'|'dailymotion', id} | null. can = window.TNEmbed.can when that script is loaded
  // (the embed contract); without it the two known address forms are read here. Nothing is ever extracted from a page.
  function embedOf(r, can) {
    if (!r) return null;
    if (r.embed && r.embed.kind && r.embed.id) return {kind: String(r.embed.kind), id: String(r.embed.id)};
    if (r.yt) return {kind: 'youtube', id: String(r.yt)};
    if (r.dm) return {kind: 'dailymotion', id: String(r.dm)};
    for (const u of [r.url, r.ext]) {
      if (!u) continue;
      if (can) { try { const e = can(u); if (e && e.kind && e.id) return {kind: String(e.kind), id: String(e.id)}; } catch (e) { /* read here */ } }
      const y = ytId(u); if (y) return {kind: 'youtube', id: y};
      const d = dmId(u); if (d) return {kind: 'dailymotion', id: d};
    }
    return null;
  }
  // a Stremio stream object -> one row. status: 'cached' (RD+), 'rd' (RD will download first), 'direct', 'torrent'
  // (an info hash only: plays through Real-Debrid when the viewer is signed in), 'external' (only a page link)
  const tor = () => G.TNTorrent || (typeof module === 'object' && module.exports && typeof require === 'function' ? (() => { try { return require('./torrent.js'); } catch (e) { return null; } })() : null);
  const srk = (r) => { const T = tor(); const k = T ? T.rankStatus(r) : r.status; return STATUS_RANK[k] || 0; };
  const L3 = {heb: 'he', eng: 'en', rus: 'ru', ara: 'ar', fre: 'fr', fra: 'fr', ger: 'de', deu: 'de', spa: 'es', ita: 'it', por: 'pt', pob: 'pt', ukr: 'uk', tur: 'tr', pol: 'pl', dut: 'nl', nld: 'nl', chi: 'zh', zho: 'zh', jpn: 'ja', kor: 'ko'};
  const lang2 = (x) => { const c = String(x || '').toLowerCase().replace(/[-_].*$/, ''); return L3[c] || (c === 'iw' ? 'he' : c.length === 2 ? c : ''); };
  // Stremio stream.subtitles [{id, url, lang}] -> the player's o.subs [{label, lang, fetchVtt()}] (SRT / VTT, https only)
  function stremioSubs(list) {
    if (!Array.isArray(list)) return [];
    return list.filter((x) => x && /^https:\/\//i.test(String(x.url || ''))).slice(0, 16).map((x) => ({label: String(x.lang || x.id || 'sub'), lang: lang2(x.lang), addonSub: true,
      fetchVtt: async () => {
        // 11.13.0: 20 s at most (no limit: a host that stopped answering kept the subtitle menu at "loading" for ever)
        const ac = typeof AbortController === 'function' ? new AbortController() : null, tm = setTimeout(() => { if (ac) ac.abort(); }, 20000);
        let txt;
        try {
          const r = await fetch(String(x.url), {credentials: 'omit', signal: ac ? ac.signal : undefined});
          if (!r.ok) throw new Error('sub ' + r.status);
          txt = await r.text();
        } catch (e) { throw ac && ac.signal.aborted ? Object.assign(new Error('timeout'), {code: 'timeout'}) : e; } finally { clearTimeout(tm); }
        if (/^﻿?WEBVTT/.test(txt)) return txt;
        const T = G.TNSrt || (TN.provider ? await TN.provider('srt') : null);
        return T && T.toVtt ? T.toVtt(txt) : txt;
      }}));
  }
  // 11.1.x: an add-on that answers with an error instead of a film ("torbox: Invalid API key", "debrid ... expired",
  // "Download in progress", its own stand-in video under /static/videos/ ...): never a playable row. -> '' | the why
  // code: addon_key (the debrid key in the add-on is wrong), addon_expired (the debrid subscription ended),
  // addon_wait (not cached / still downloading at the debrid service), addon_error (any other error answer)
  const DEBRID_NAME = [[/torbox|\bTB\b/i, 'TorBox'], [/real[\s-]?debrid|\bRD\b/i, 'Real-Debrid'], [/all[\s-]?debrid|\bAD\b/i, 'AllDebrid'], [/premiumize|\bPM\b/i, 'Premiumize'], [/debrid[\s-]?link/i, 'Debrid-Link'], [/easy[\s-]?debrid/i, 'EasyDebrid'], [/offcloud/i, 'Offcloud']];
  function addonErrOf(s) {
    if (!s) return null;
    const name = String(s.name || ''), text = String(s.title || '') + '\n' + String(s.description || '');
    const all = name + '\n' + text, url = typeof s.url === 'string' ? s.url : '';
    let code = '';
    if (/invalid[\s_-]*(api[\s_-]*)?(key|token)|(api[\s_-]*)?(key|token)[\s_-]*(is[\s_-]*)?(invalid|wrong|missing|not[\s_-]*valid)|unauthori[sz]ed|bad[\s_-]*token|(?:authentication|auth)[\s_-]*(failed|error)/i.test(all)) code = 'addon_key';
    else if (/expired|subscription[\s\S]{0,20}(ended|inactive|required)|no[\s_-]*(active[\s_-]*)?(plan|subscription|premium)|premium[\s_-]*required|account[\s_-]*(expired|not[\s_-]*premium)/i.test(all)) code = 'addon_expired';
    else if (/download(ing)?[\s_-]*(in[\s_-]*progress|started|queued)|being[\s_-]*downloaded|not[\s_-]*(yet[\s_-]*)?cached|uncached[\s\S]{0,10}(wait|try)|please[\s_-]*wait|try[\s_-]*again[\s_-]*later/i.test(all)) code = 'addon_wait';
    else if (/^\s*\[?\s*(error|failed)\s*[:!\]—-]|^\s*(❌|⚠)|\berror\s*[:!]|\bfailed\s+to\b|\blimit[\s_-]*(exceeded|reached)|too[\s_-]*many[\s_-]*requests|\bno[\s_-]*streams?[\s_-]*found/i.test(text)) code = 'addon_error';
    if (!code && url) {
      let path = '';
      try { path = decodeURIComponent(new URL(url).pathname).toLowerCase(); } catch (e) { path = ''; }
      if (/\/static\/videos?\/[^/]+\.(mp4|mkv|webm|m4v)$/.test(path) || (/\/videos?\/[^/]+\.(mp4|mkv|webm|m4v)$/.test(path) && PH_WORDS.test(path))) code = /invalid|api[_-]?key|token|unauthori/.test(path) ? 'addon_key' : /expired|subscription/.test(path) ? 'addon_expired' : /download|cach|wait/.test(path) ? 'addon_wait' : 'addon_error';
    }
    if (!code) return null;
    // a film whose name holds such a word ("Error 404 (2019)") keeps a real file: an error answer has no size / seeds
    if (code === 'addon_error' && !/^\s*\[?\s*(error|failed)\s*[:!\]—-]|^\s*(❌|⚠)/i.test(String(s.title || s.description || '')) && (sizeBytes(text) || /👤\s*\d+/.test(text))) return null;
    if (code !== 'addon_error' && (sizeBytes(text) > 300 * 1048576 || /\u{1F464}\s*\d+/u.test(text)) && !/invalid[\s_-]*(api[\s_-]*)?(key|token)|(key|token)[\s\S]{0,12}(invalid|expired)|subscription|debrid[\s\S]{0,20}expired/i.test(all)) return null;   // a real film named "Expired" / "Unauthorized" keeps playing
    let svc = '';
    for (const d of DEBRID_NAME) if (d[0].test(all) || d[0].test(url)) { svc = d[1]; break; }
    const line = text.split(/\r?\n/).map((x) => x.trim()).filter(Boolean)[0] || name.split(/\r?\n/)[0] || '';
    return {code, svc, msg: line.slice(0, 160)};
  }
  function parseStream(s, addon) {
    // 7.2 (4יב): a magnet url from the owner's own source is an info-hash row (never a fetched url)
    const TT = tor();
    const mag = s && typeof s.url === 'string' && /^magnet:/i.test(s.url) && TT ? TT.parseMagnet(s.url) : null;
    if (mag) s = Object.assign({}, s, {url: '', infoHash: mag.hash, sources: (s.sources || []).concat(mag.tr.map((t) => 'tracker:' + t)), webseeds: mag.ws}, mag.dn && !(s.behaviorHints && s.behaviorHints.filename) ? {behaviorHints: Object.assign({}, s.behaviorHints, {filename: mag.dn})} : {});
    const name = String((s && s.name) || ''), title = String((s && (s.title || s.description)) || '');
    const all = name + '\n' + title;
    const hint = (s && s.behaviorHints) || {};
    const file = hint.filename || title.split('\n')[0] || name;
    let status = 'direct';
    if (/\[RD\+\]|\[RD ✓\]|RD\+|\[RD\s?⚡|\bRD\s*⚡|\[RD\s?C\]/.test(name)) status = 'cached';       // 10.0.5: Comet marks a cached row with a lightning bolt
    else if (/\[RD( download)?\]|\[RD ⏳\]|\[RD\s?(⬇|U\])|\bRD\b/.test(name)) status = 'rd';
    if (!s || !s.url) status = s && s.infoHash ? 'torrent' : 'external';
    const url = s && typeof s.url === 'string' && (/^https:\/\//i.test(s.url) || (/^http:\/\//i.test(s.url) && G.TeleNovaNative && G.TeleNovaNative.platform === 'android')) ? s.url : '';
    const seeds = /👤\s*(\d+)/.exec(title);
    const hash = s && /^[a-fA-F0-9]{40}$/.test(String(s.infoHash || '')) ? String(s.infoHash).toLowerCase() : '';
    const row = {label: String(file).trim(), atext: all, quality: quality(all), lang: langs(all).join(','), size: sizeBytes(title) || Number(hint.videoSize) || 0,
      seeds: seeds ? +seeds[1] : 0, seedsKnown: !!seeds, status: url ? status : (status === 'direct' ? 'external' : status), url,
      ext: !url && s && /^[\w-]{11}$/.test(String(s.ytId || '')) ? 'https://www.youtube.com/watch?v=' + s.ytId : !url && s && /^https:\/\//i.test(s.externalUrl || '') ? s.externalUrl : '', addon: addon || '',
      notWeb: !!hint.notWebReady};
    // 9.4.8: what the add-on gives with the stream reaches the player: its subtitles (a target-language one keeps the
    // AI dormant, another language is translated as text - faster than the sound) and its request headers
    // (behaviorHints.proxyHeaders.request: the app shells' native reader sends them; a browser cannot set most)
    const subs = stremioSubs(s && s.subtitles);
    if (subs.length) row.subs = subs;
    const ph = hint.proxyHeaders && hint.proxyHeaders.request;
    if (ph && typeof ph === 'object') row.headers = Object.assign({}, ph);
    if (url && /RD|\[RD/.test(name) && (status === 'cached' || status === 'rd')) row.rd = true;      // 10.0.5: a cached Comet row stays a Real-Debrid row
    // 11.2.x: an add-on's debrid address keeps its torrent (infoHash, else a 40-hex bingeGroup part) and file: the play
    // ladder (web/playladder.js) reaches the viewer's own Real-Debrid / TorBox transcode through it (G.TNLinkIH)
    if (url) {
      const bg = /(?:^|[|:])([a-fA-F0-9]{40})(?:$|[|:])/.exec(String(hint.bingeGroup || ''));
      const ih = hash || (bg ? bg[1].toLowerCase() : '');
      if (ih) {
        row.ih = ih; row.ihIdx = s && Number.isInteger(s.fileIdx) ? s.fileIdx : -1; row.ihFile = String(hint.filename || '');
        try { const M = G.TNLinkIH || (G.TNLinkIH = new Map()); if (M.size > 2000) M.clear(); M.set(url, {hash: ih, fileIdx: row.ihIdx, file: row.ihFile}); } catch (e) { /* optional */ }
      }
    }
    if (hash && !url) { row.hash = hash; row.fileIdx = Number.isInteger(s.fileIdx) ? s.fileIdx : -1; row.file = hint.filename || ''; if (TT) row.trackers = TT.trackersOf(s); if (s.webseeds && s.webseeds.length) row.webseeds = s.webseeds; }
    if (/^\s*\u{1F3F7}/u.test(title)) { row.tagged = true; row.label = row.label.replace(/^\s*\u{1F3F7}\uFE0F?\s*/u, ''); }      // 11.15: StreamGram: tied to this title by hand
    const ae = addonErrOf(s);
    if (ae) { row.addonErr = ae; row.dead = true; }       // never offered / auto-played as a film: unplayable() says why
    return row;
  }
  // the order the build uses: tested-good first, dead last, cached first, then the wanted language, quality (the
  // 1080p ceiling first, like the hub), seeds, size
  // 7.2: 'p2p' = a torrent row the device's engine verified (torrent.js rankStatus); torrent_bad = rejected
  const STATUS_RANK = {tg: 0, cached: 0, direct: 1, yt: 1, dm: 1, p2p: 2, rd: 3, external: 4, torrent: 5, torrent_bad: 6};
  const probeRank = (r) => (r.dead || (r.probe && r.probe.ok === false) ? 2 : r.probe && r.probe.ok === true ? 0 : 1);
  // 5.1: how much a link is recommended, 0-100 (the same idea as the build's recommend.py, with what a browser knows):
  //   works 30 (tested here 30, cached 24, Telegram / direct not tested yet 15 / 14, Real-Debrid must download first 8,
  //   opens elsewhere 3) + plays now 25 (the speed measured in the test and this connection's last speed against what
  //   the picture quality needs) + plays in this browser 20 (the file's real codecs when read, else its name; what
  //   only the built-in engine plays gets half) + language 15 + picture 10. Not tested = at most 60, dead = 0.
  const NEED_MBIT = (q) => (q >= 2160 ? 18 : q >= 1080 ? 6 : q >= 720 ? 3 : q >= 480 ? 1.5 : 4);
  // 6.1.3: what a file needs per second (Mbit): its size over the running time when both are known (+15 % for the
  // peaks of the stream), else what its picture quality usually needs
  function needMbit(r, runtime) {
    const size = Number(r.size) || 0;
    return size > 0 && runtime > 0 ? size * 8 / runtime / 1e6 * 1.15 : NEED_MBIT(r.quality || 0);
  }
  const HEADROOM = 1.5;
  // B1 (iPhone / iPad): Safari plays no MKV / AVI / TS: those files run in the built-in software engine (heavy, and it may fail),
  // so there a file the <video> plays by itself ranks above them (MP4 / H.264 / HEVC-in-MP4 / AAC first)
  const iosDev = () => { try { const N = G.navigator; return /iPhone|iPad|iPod/.test(N.userAgent) || (/Macintosh/.test(N.userAgent) && N.maxTouchPoints > 1); } catch (e) { return false; } };
  const engineOnly = (r) => { const v = r.probe && r.probe.verdict; return v ? v.play === 'no' : /\.(mkv|avi|ts|m2ts|wmv|flv)$/i.test(String(r.label || '')); };
  const iosRank = (r) => (iosDev() && engineOnly(r) ? 1 : 0);
  function recOf(r, langPref, netBps, runtime) {
    const p = r.probe || null;
    if (r.dead || (p && p.ok === false)) return {pct: 0, tier: 'low', flags: ['dead'], speed: 0};
    const flags = [];
    const p2pv = !!(r.hash && !r.url && r.p2p && r.p2p.state === 'verified');
    let works;
    if (p && p.ok === true) { works = 30; flags.push('tested'); }
    else if (r.status === 'cached') { works = 24; flags.push('cached'); }
    else if (r.status === 'tg') works = 15;
    else if (r.status === 'direct' || r.status === 'yt' || r.status === 'dm') works = 14;
    else if (p2pv) { works = 11; flags.push('p2p'); }               // 7.2: verified on this device's torrent engine
    else if (r.status === 'rd') works = 8;
    else works = 3;
    const untested = !(p && p.ok === true) && r.status !== 'cached';
    const line = netBps > 0 ? netBps * 0.75 / 1e6 : 0, src = p && p.mbit ? p.mbit : p2pv && r.p2p.rate ? r.p2p.rate * 8 / 1e6 : 0;   // 7.2: the measured swarm rate
    const have = src && line ? Math.min(src, line) : src || line;
    let speed = 13;
    const need = needMbit(r, runtime || 0);
    if (have) { const k = have / need; speed = k >= 2 ? 25 : k >= 1 ? 12.5 + 12.5 * (k - 1) : Math.max(0, 5 * (k - 0.6) / 0.4); }
    const v = p && p.verdict, tg = tags(r.label || '');
    const hard = /hevc|h265|x265|av1/i.test(tg.codec || '') || /ac3|dts|truehd|eac3/i.test(tg.audio || '') || /\.(mkv|avi|ts)$/i.test(r.label || '');
    const plays = v ? (v.play === 'no' ? (v.web === false ? 0 : iosDev() ? 2 : 8) : 20) : hard ? (iosDev() && engineOnly(r) ? 3 : 10) : 16;
    const sn = p && p.sniff;
    const lang = (langPref && String(r.lang || '').split(',').includes(langPref)) || (sn && sn.he) || (r.alang && r.alang.how !== 'guess' && audioFirst(r) < 9) ? 15 : 5;
    const q = r.quality || 0, pic = q >= 2160 ? (p && p.ok === true && !(v && v.play === 'no') ? 10 : 8) : q >= 1080 ? 9 : q >= 720 ? 7 : q >= 480 ? 4 : q ? 2 : 5;
    let pct = works + speed + plays + lang + pic;
    if (untested) { pct = Math.min(pct, 60); flags.push('untested'); }
    if (r.status === 'external' || (r.status === 'torrent' && !p2pv)) pct = Math.min(pct, 30);
    pct = Math.max(0, Math.min(100, Math.round(pct)));
    // 6.1.3: "safe" = it will play smoothly now: tested and answered (or cached at Real-Debrid), plays in this
    // browser, and the source and this connection give it half as much again as it needs (when known)
    const works2 = (p && p.ok === true) || r.status === 'cached';
    const fast = (!src || src >= need * HEADROOM) && (!line || line >= need * HEADROOM);
    const safe = !!(works2 && fast && !(v && v.play === 'no') && r.status !== 'external' && r.status !== 'torrent');
    if (safe) flags.push('safe');
    // 7.0.3 (link filter): a host measured slower than the file needs (40 KB/s = 0.3 Mbit) is never "highly
    // recommended": it says it is slow and stays at most "fair"
    const slow = src > 0 && src < need;
    if (slow) { flags.push('slow'); pct = Math.min(pct, 69); }
    // 11.14.0: + speed (the 0-25 "plays now" points above): the best card's speed test (heCardOk)
    // 11.14.1: + speedBy = what the points stand on: 'link' (this link's own rate was measured, min'd with the line),
    // 'line' (only this connection's speed is known), '' (nothing measured: the 13 in the middle is a guess)
    return {pct, tier: slow ? (pct >= 50 ? 'fair' : 'low') : pct >= 85 ? 'top' : pct >= 70 ? 'good' : pct >= 50 ? 'fair' : 'low', flags, safe, slow, speed, speedBy: src ? 'link' : line ? 'line' : ''};
  }
  const REC_TEXT = {top: 'src_rec_top', good: 'src_rec_good', fair: 'src_rec_fair', low: 'src_rec_low'};
  let netBps = 0, runtimeSec = 0;                  // this connection's speed (bits / s) and the title's length, 0 = unknown
  const rec = (r, pref) => (r.rec = recOf(r, pref, netBps, runtimeSec)).pct;
  const safeOf = (r) => (r.rec && r.rec.safe ? 0 : 1);
  // 6.7.2: a link known to play (it passed the check before playing) first
  // (a tested link is already ordered by safeOf / probeRank below, against the line's speed)
  const verRank = (r) => (r.verified && !(r.probe && r.probe.ok === false) ? 0 : 1);
  // ------------------------------------------------------------ the language of the sound of a row
  // -> {codes, how}: 'file' = the tracks in the file's own header, 'name' = the release name says so, 'guess' = the
  // title's original language, '' = unknown. English, Hebrew, Russian come first (owner, 08/12)
  const AUDIO_FIRST = ['en', 'he', 'ru'];
  const audioPos = (c) => { const i = AUDIO_FIRST.indexOf(c); return i < 0 ? 9 : i; };
  function audioOf(r, original) {
    const M = G.TNMatcher, sn = r.probe && r.probe.sniff, tg = r.tg || {};
    let codes = (sn && sn.alang) || [], how = codes.length ? 'file' : '';
    if (!how && M && M.audioNames) {
      codes = M.audioNames([r.atext || '', r.full || r.label || '', tg.file || '', tg.caption || ''].join('\n'));
      if (codes.length) how = 'name';
    }
    if (!how && original) { codes = [original]; how = 'guess'; }
    return {codes: codes.slice().sort((a, b) => audioPos(a) - audioPos(b)), how};
  }
  // 0 = English / Hebrew / Russian (or several languages), 1 = not known, 2 = known to be only another language
  const audioTier = (r) => { const a = r.alang; return !a || !a.codes.length ? 1 : a.codes.some((c) => c === 'multi' || audioPos(c) < 9) ? 0 : a.how === 'guess' ? 1 : 2; };
  const audioFirst = (r) => (r.alang && r.alang.codes.length ? Math.min.apply(null, r.alang.codes.map(audioPos)) : 9);
  // 6.1.3: one list over every source: what will play smoothly now first, then the number, then the old order
  function bestRows(rows, langPref, net, runtime) {
    if (net != null) netBps = net;
    if (runtime != null) runtimeSec = runtime;
    const pref = langPref || '';
    rows.forEach((r) => rec(r, pref));
    const q = (r) => (r.quality > 1080 ? 900 : r.quality || 0);
    // 6.1.6: on a measured line, a file the line carries with headroom (a lighter 1080p / 720p encode) comes before a
    // heavy one (4K remux) that would stall; 0 = fits with 1.5x, 1 = fits barely, 2 = does not fit
    const line = netBps > 0 ? netBps * 0.75 / 1e6 : 0;
    const fitOf = (r) => { if (!line || r.status === 'external' || r.status === 'torrent') return r.status === 'external' || r.status === 'torrent' ? 3 : 0; if (!(Number(r.size) > 0)) return 1; const k = line / needMbit(r, runtimeSec); return k >= HEADROOM ? 0 : k >= 1 ? 1 : 2; };
    return rows.map((r, i) => [r, i]).sort(([a, i], [b, j]) => verRank(a) - verRank(b) || safeOf(a) - safeOf(b) || probeRank(a) - probeRank(b) || iosRank(a) - iosRank(b) || (a.sick || 0) - (b.sick || 0) || audioTier(a) - audioTier(b) || fitOf(a) - fitOf(b) || b.rec.pct - a.rec.pct ||
      audioFirst(a) - audioFirst(b) || srk(a) - srk(b) || q(b) - q(a) || i - j).map((x) => x[0]);
  }
  // V10 P10 (flag rank_v10): one list over every source, ordered by linkcore.rank (the Kodi twin: rankv10.py). o =
  // {LC, device, ready(r) -> the readiness verdict, bad(r) -> link memory, lang, net (bits / s), runtime (s)}. r.rk = why
  const RK_CODEC = {'H.264': 'h264', HEVC: 'hevc', AV1: 'av1', VP9: 'vp9'}, RK_SRC = {REMUX: 'remux', BluRay: 'bluray', HDTV: 'hdtv', CAM: 'cam'};
  function rankCand(r, i, o) {
    const p = r.probe || {}, sn = p.sniff || {}, v = p.verdict || {}, tg = tags(r.label), name = String(r.full || r.label || '');
    const st = o.ready(r) || {}, torrent = !!(r.hash && !r.url && r.status === 'torrent'), ls = String(r.lang || '').split(',');
    const ok = v.play === 'no' ? v.web !== false && !!(o.device && o.device.engine) : true;
    const avail = r.dead || st.state === 'dead' ? 'dead' : r.kind === 'app' || r.status === 'external' || r.status === 'dm' ? 'away' : st.state === 'ready' ? (st.why === 'kept' ? 'kept' : 'ready') :
      st.state === 'cached' ? 'cached' : torrent ? (r.p2p && r.p2p.state === 'verified' ? 'swarm' : 'uncached') : r.tg ? 'held' : r.status === 'cached' || r.rdOk ? 'hint' : r.status === 'rd' ? 'uncached' : 'unknown';
    const need = needMbit(r, o.runtime || 0), bad = o.bad ? o.bad(r) : '';
    return {key: String(i), src: torrent ? 'torrent' : r.tg ? 'tg' : r.status, avail, res: r.quality || null, size: Number(r.size) || 0, seeders: r.seeds > 0 ? r.seeds : null,
      quality: tg.src === 'WEB' ? (/web-?rip/i.test(name) ? 'webrip' : 'webdl') : RK_SRC[tg.src] || '', codec: sn.video || RK_CODEC[tg.codec] || '',
      container: sn.container || (/\.(mkv|mp4|webm|avi|ts)$/i.exec(name) || [])[1] || '', audio: (sn.audio && sn.audio.length === 1 ? sn.audio[0] : sn.audio ? '' : tg.audio.toLowerCase()),
      langs: r.alang && r.alang.how !== 'guess' ? r.alang.codes : [], subs: ls.filter((l) => /_sub$/.test(l)).map((l) => l.slice(0, 2)).concat(sn.he && sn.subs ? 'he' : []),
      tongue: ['first', '', 'other'][audioTier(r)], slow: p.mbit > 0 && p.mbit < need, noplay: !ok, sick: !!r.sick,
      memory: bad ? (bad === 'placeholder' ? 'placeholder' : 'bad') : r.verified ? 'good' : '', repack: /\brepack\b/i.test(name), proper: /\bproper\b/i.test(name), upscaled: /upscale/i.test(name)};
  }
  function rankRows(rows, o) {
    return o.LC.rank(rows.map((r, i) => rankCand(r, i, o)), o.device, {res: 1080, subLangs: [o.lang], runtimeS: o.runtime || null}, {bps: o.net || 0})
      .map((x) => { const r = rows[+x.key]; r.rk = x.drop ? [x.drop] : x.reasons; return r; });
  }
  // 6.1.3: the source of a row for the filter: the group (tgsearch, rd, addons, ia, yt, dm, ...)
  const kindOf = (r) => r.group || 'other';
  function onlyKinds(rows, hidden) {
    const h = new Set(hidden || []);
    const kept = rows.filter((r) => !h.has(kindOf(r)));
    return kept.length ? kept : rows;
  }
  const CLASS_SUB = {live: 0, yt: 0.3, archive: 0.6};
  function classRank(r) {
    if (!r) return 0;
    if (r.kind === 'app' || r.badge === 'app') return 1;
    if (r.badge === 'info') return 2;
    return r.badge && r.badge in CLASS_SUB ? CLASS_SUB[r.badge] : 0;
  }
  function sortRows(rows, langPref) {
    const pref = langPref || '';
    const has = (r) => (pref && String(r.lang || '').split(',').includes(pref) ? 1 : 0);
    const q = (r) => (r.quality > 1080 ? 900 : r.quality || 0);
    rows.forEach((r) => rec(r, pref));               // every row carries its number, whatever the comparisons needed
    // 5.1: best recommendation first; the old order only settles a draw
    // 6.7.0: the class goes first (play < app < info, watch.js rankOf); a row without a badge is play (0), so the
    // existing sources keep exactly the order they had (Array.sort is stable)
    return rows.slice().sort((a, b) => classRank(a) - classRank(b) || verRank(a) - verRank(b) || probeRank(a) - probeRank(b) || (a.sick || 0) - (b.sick || 0) || rec(b, pref) - rec(a, pref) || srk(a) - srk(b) ||
      has(b) - has(a) || q(b) - q(a) || (b.seeds || 0) - (a.seeds || 0) || (Number(b.size) || 0) - (Number(a.size) || 0));
  }
  // hints.merge_same_files / Finder.union_dedup: the same release (name without punctuation, size within 1 %) is one
  // row; the copy that plays best stays (earlier in the list = better group), the others are counted in .also
  function releaseKey(label) {
    const n = String(label || '').trim().toLowerCase().replace(/\.(mkv|mp4|avi|m4v|ts|webm|mov|wmv)$/, '').replace(/[^0-9a-z֐-׿Ѐ-ӿ]+/g, '');
    return Array.from(n).length >= 8 ? n : '';
  }
  function dedup(rows, tol) {
    tol = tol || 0.01;
    const out = [], index = new Map();
    let folded = 0;
    for (const r of rows) {
      if (r.alts) r.alts = [];
      if (r.also) r.also = [];
      const name = releaseKey(r.label), size = Math.trunc(Number(r.size) || 0);
      let hit = null;
      if (name && size > 0) {
        for (const o of index.get(name) || []) {
          const os = Math.trunc(Number(o.size) || 0);
          if (Math.abs(os - size) <= tol * Math.max(os, size)) { hit = o; break; }
        }
      }
      if (!hit) {
        if (name && size > 0) { if (!index.has(name)) index.set(name, []); index.get(name).push(r); }
        out.push(r);
      } else {
        folded++; (hit.also = hit.also || []).push(r.from || r.group || ''); if (!hit.lang && r.lang) hit.lang = r.lang;
        // 6.7.1: the other copies stay as alternates: play() falls over to them first when this one fails
        if (r !== hit) (hit.alts = hit.alts || []).push(r);
      }
    }
    return [out, folded];
  }
  // settings min_quality / hide_cam / lang_pref of the build. f = {minq, hideCam, lang, strictLang}
  function filterRows(rows, f) {
    f = f || {};
    return rows.filter((r) => {
      if (r.tagged) return true;
      if (f.minq && r.quality && r.quality < f.minq) return false;
      if (f.hideCam && tags(r.label).cam) return false;
      if (f.strictLang && f.lang && r.lang && !String(r.lang).split(',').some((l) => l === f.lang || l === 'multi')) return false;
      return true;
    });
  }
  // TL/mediainfo.inspect, reduced: what the first bytes of a file say (container, codecs, a Hebrew track tag)
  // 6.7.5 (sniff v2): -> {v: 2, container, video, audio: [], subs, he}. container: mkv, webm, mp4, mov, avi, flv, ts,
  // m2ts, mpegps, mpegvideo, asf, rm, ogg, mp3, flac, aac, wav ('' = not recognised). The version travels with every
  // kept result: the link cache drops what an older reader wrote (linkCache).
  const SNIFF_V = 2;
  const AUDIO_ONLY = {mp3: 'mp3', flac: 'flac', aac: 'aac', wav: ''};
  // MPEG-TS: the sync byte 0x47 three packets in a row, from some offset inside the first packet (a file cut in the
  // middle of a packet, or with a few leading bytes). off = 4 and step = 192 is the BDAV form (.m2ts)
  function tsSync(b, step, off) {
    for (let k = 0; k < step && k + off + 2 * step < b.length; k++) if (b[k + off] === 0x47 && b[k + off + step] === 0x47 && b[k + off + 2 * step] === 0x47) return true;
    return false;
  }
  function sniff(bytes) {
    const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
    const out = {v: SNIFF_V, container: '', video: '', audio: [], subs: false, he: false};
    if (b.length < 12) return out;
    let s = '';
    const n = Math.min(b.length, 262144);
    for (let i = 0; i < n; i += 8192) s += String.fromCharCode.apply(null, b.subarray(i, Math.min(n, i + 8192)));
    const m4 = s.slice(0, 4), at4 = s.slice(4, 8);
    if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) out.container = /webm/.test(s.slice(0, 64)) ? 'webm' : 'mkv';
    else if (at4 === 'ftyp') out.container = s.slice(8, 12) === 'qt  ' ? 'mov' : 'mp4';
    else if (at4 === 'styp' || at4 === 'moof' || at4 === 'sidx') out.container = 'mp4';
    else if (at4 === 'moov' || at4 === 'mdat' || at4 === 'wide' || at4 === 'free' || at4 === 'skip' || at4 === 'pnot') out.container = 'mov';
    else if (m4 === 'RIFF' && s.slice(8, 12) === 'AVI ') out.container = 'avi';
    else if (m4 === 'RIFF' && s.slice(8, 12) === 'WAVE') out.container = 'wav';
    else if (s.slice(0, 3) === 'FLV') out.container = 'flv';
    else if (b[0] === 0x30 && b[1] === 0x26 && b[2] === 0xb2 && b[3] === 0x75 && b[4] === 0x8e && b[5] === 0x66 && b[6] === 0xcf && b[7] === 0x11) out.container = 'asf';
    else if (m4 === '.RMF') out.container = 'rm';
    else if (m4 === 'OggS') out.container = 'ogg';
    else if (b[0] === 0 && b[1] === 0 && b[2] === 1 && b[3] === 0xba) out.container = 'mpegps';
    else if (b[0] === 0 && b[1] === 0 && b[2] === 1 && b[3] === 0xb3) out.container = 'mpegvideo';
    else if (m4 === 'fLaC') out.container = 'flac';
    else if (s.slice(0, 3) === 'ID3') out.container = 'mp3';
    else if (tsSync(b, 188, 0)) out.container = 'ts';
    else if (tsSync(b, 192, 4)) out.container = 'm2ts';
    else if (b[0] === 0xff && (b[1] & 0xf6) === 0xf0) out.container = 'aac';                                  // ADTS
    else if (b[0] === 0xff && (b[1] & 0xe0) === 0xe0 && (b[1] & 0x06) !== 0 && (b[2] & 0xf0) !== 0xf0) out.container = 'mp3';   // MPEG audio frame
    if (out.container in AUDIO_ONLY) {            // a sound file: its one codec, no words of a tag read as codecs
      if (AUDIO_ONLY[out.container]) out.audio.push(AUDIO_ONLY[out.container]);
      return out;
    }
    const V = [[/V_MPEGH\/ISO\/HEVC|hvc1|hev1|dvh1|dvhe/, 'hevc'], [/V_MPEG4\/ISO\/AVC|avc1|avc3/, 'h264'], [/V_AV1|av01/, 'av1'], [/V_VP9|vp09/, 'vp9'],
      [/V_VP8/, 'vp8'], [/V_MPEG4\/ISO\/ASP|V_MS\/VFW|XVID|xvid|DX50|DIVX|divx|mp4v/, 'mpeg4'], [/V_MPEG2/, 'mpeg2'], [/\x80theora/, 'theora']];
    for (const [re, v] of V) if (re.test(s)) { out.video = v; break; }
    const A = [[/A_AAC|mp4a/, 'aac'], [/A_OPUS|Opus/, 'opus'], [/A_VORBIS|\x01vorbis/, 'vorbis'], [/A_MPEG\/L3|\.mp3/, 'mp3'], [/A_FLAC|fLaC/, 'flac'],
      [/A_EAC3|ec-3/, 'eac3'], [/A_AC3|ac-3/, 'ac3'], [/A_DTS|dtsc|dtsh|dtsl/, 'dts'], [/A_TRUEHD|mlpa/, 'truehd']];
    for (const [re, v] of A) if (re.test(s)) out.audio.push(v);
    out.subs = /S_TEXT|S_ASS|S_SSA|S_HDMV|S_VOBSUB|tx3g|wvtt|stpp|c608/.test(s);      // 11.6.0: + the MP4 WebVTT / TTML / CEA-608 tracks
    out.he = /\x22\xb5\x9c\x83heb|\x22\xb5\x9d\x82he|Hebrew|×¢×\u0091×¨×\u0099×ª/.test(s);
    // 11.6.0: the track list itself, for the row's subtitles mark: trk = the header's track list was read (so "no
    // subtitle track" is known), slang = the languages of the subtitle tracks ('' = not stated)
    // 11.14.1: + w / h = the picture's size in pixels from the header (Matroska PixelWidth / PixelHeight, MP4 tkhd),
    // absent when these bytes do not hold it (an MP4 whose index sits at the end, AVI, TS): the best card's quality check
    const dims = {};
    const mk = mkvSubs(b, dims);
    if (mk) { out.trk = true; out.slang = mk; } else if (/^(?:mp4|mov)$/.test(out.container) && /moov[\s\S]*trak/.test(s)) out.trk = true;
    if (!dims.h && /^(?:mp4|mov)$/.test(out.container)) mp4Dims(b, s, dims);
    if (dims.h > 0) { out.w = dims.w; out.h = dims.h; }
    return out;
  }
  // 11.14.1: the largest track size an MP4 header states (tkhd width / height, 16.16 fixed point; sound tracks say 0)
  function mp4Dims(b, s, dims) {
    for (let i = s.indexOf('tkhd'); i >= 4; i = s.indexOf('tkhd', i + 4)) {
      const p = i + 4, o = p + 4 + (b[p] === 1 ? 32 : 20) + 52;
      if (o + 8 > b.length) break;
      const w = b[o] * 256 + b[o + 1], h = b[o + 4] * 256 + b[o + 5];
      if (w >= 16 && h >= 16 && w <= 16384 && h <= 16384 && h > (dims.h || 0)) { dims.w = w; dims.h = h; }
    }
  }
  // 11.6.0: a Matroska header -> the language codes of its subtitle tracks (TrackType 0x11), '' for a track without one;
  // null = no track list in these bytes (the same reader as matcher.mkvAudio)
  // 11.14.1: dims (an object, optional) gets {w, h} = the pixel size of the first video track (the best card's quality check)
  const SUB_ISO = {eng: 'en', heb: 'he', rus: 'ru', ukr: 'uk', fre: 'fr', fra: 'fr', ger: 'de', deu: 'de', spa: 'es', ita: 'it', por: 'pt', pol: 'pl', tur: 'tr', ara: 'ar', hin: 'hi', kor: 'ko', jpn: 'ja', chi: 'zh', zho: 'zh', und: ''};
  function mkvSubs(b, dims) {
    if (!b || b.length < 64 || b[0] !== 0x1a || b[1] !== 0x45 || b[2] !== 0xdf || b[3] !== 0xa3) return null;
    const id = (p) => { const f = b[p], n = f >= 0x80 ? 1 : f >= 0x40 ? 2 : f >= 0x20 ? 3 : f >= 0x10 ? 4 : 0; let v = 0; for (let i = 0; i < n; i++) v = v * 256 + b[p + i]; return n && p + n <= b.length ? [v, p + n] : null; };
    const size = (p) => { const f = b[p]; let n = 1, k = 0x80; while (n <= 8 && !(f & k)) { k >>= 1; n++; } if (n > 8 || p + n > b.length) return null; let v = f & (k - 1); for (let i = 1; i < n; i++) v = v * 256 + b[p + i]; return [v, p + n]; };
    const each = (p, end, fn) => { while (p < end) { const i = id(p), z = i && size(i[1]); if (!z) return; const e = z[1] + z[0]; if (e > b.length) return; fn(i[0], z[1], e); p = e; } };
    const n = Math.min(b.length, 262144);
    for (let p = 0; p + 8 < n; p++) {
      if (b[p] !== 0x16 || b[p + 1] !== 0x54 || b[p + 2] !== 0xae || b[p + 3] !== 0x6b) continue;
      const z = size(p + 4);
      if (!z || z[0] < 8 || z[0] > 4194304 || z[1] + z[0] > b.length) continue;      // the whole track list must be in the bytes
      let seen = false;
      const out = [];
      each(z[1], z[1] + z[0], (k, x, y) => {
        if (k !== 0xae) return;
        seen = true;
        let type = 0, lang = '', bcp = '', w = 0, h = 0;
        const num = (u, v) => { let x2 = 0; for (let i = u; i < v && i < u + 4; i++) x2 = x2 * 256 + b[i]; return x2; };
        each(x, y, (k2, u, v) => {
          if (k2 === 0x83) type = b[u];
          else if (k2 === 0xe0) each(u, v, (k3, u3, v3) => { if (k3 === 0xb0) w = num(u3, v3); else if (k3 === 0xba) h = num(u3, v3); });      // Video: PixelWidth / PixelHeight
          else if (k2 === 0x22b59c || k2 === 0x22b59d) {
            const l = String.fromCharCode.apply(null, b.subarray(u, Math.min(v, u + 12))).replace(/\0/g, '').toLowerCase().split('-')[0];
            if (k2 === 0x22b59d) bcp = l; else lang = l;
          }
        });
        const l = bcp || lang, c = Object.prototype.hasOwnProperty.call(SUB_ISO, l) ? SUB_ISO[l] : /^[a-z]{2}$/.test(l) ? l : '';
        if (type === 0x11) out.push(c);
        else if (type === 1 && dims && !dims.h && w > 0 && h > 0) { dims.w = w; dims.h = h; }
      });
      if (seen) return out;
    }
    return null;
  }
  // 11.6.0: subtitles INSIDE the file (soft tracks or burned in), for the row's mark and the order of the lists:
  // -> {st: 'yes' | 'no' | '' (not known), langs: [codes, Hebrew first], multi}. What says so: the file's own track list
  // (a tested link), the file name / Telegram caption ("מתורגם", "תרגום מובנה", HebSub, HE-sub, MULTISUB, "рус. суб"),
  // the languages the matcher read (he_sub, ru_sub). "No" only when it is known: the name says "ללא תרגום" / "no subs",
  // or the file's track list was read and holds no subtitle track and nothing in the name says otherwise.
  // Not this: a separate subtitle file an add-on offers (r.subs) - that is the "Hebrew subtitles" chip of the row.
  const SB_NO = /ללא (?:תרגום|כתוביות)|בלי (?:תרגום|כתוביות)|לא מתורגם|(?:^|[^a-z])no[ ._-]?subs?(?![a-z])|без субтитр/i;
  const SB_LANG = [
    ['he', /תרגום מובנה|תרגום צרוב|כתוביות מובנות|מתורגם|תרגום (?:ל)?עברית|כתוביות (?:ב)?עברית|(?:^|[^a-z])(?:heb(?:rew)?|he)[ ._-]?subs?(?![a-z])|(?:^|[^a-z])subs?[ ._-]?heb(?:rew)?(?![a-z])/i],
    ['ru', /рус[а-яё.]*[ ._-]*суб|суб[а-яё.]*[ ._-]*рус|(?:^|[^a-z])(?:rus|russian)[ ._-]?subs?(?![a-z])/i],
    ['en', /англ[а-яё.]*[ ._-]*суб|(?:^|[^a-z])(?:eng|english)[ ._-]?subs?(?![a-z])|(?:^|[^a-z])subs?[ ._-]?eng(?:lish)?(?![a-z])/i],
  ];
  const SB_MULTI = /(?:^|[^a-z])multi[ ._-]?subs?(?![a-z])|мульти[ ._-]*суб/i;
  const SB_ANY = /כתוביות מובנות|תרגום מובנה|субтитр|(?:^|[^a-z])(?:subs|subbed|soft[ ._-]?subs?|hard[ ._-]?subs?)(?![a-z])/i;
  function embSubs(r) {
    r = r || {};
    const tg = r.tg && typeof r.tg === 'object' ? r.tg : {};
    const text = [r.full, r.label, r.atext, r.raw, r.title, r.file, r.caption, tg.caption, tg.file, tg.text].filter((x) => typeof x === 'string' && x).join('\n');
    const codes = [].concat(r.lang || [], r.langs || [], tg.langs || []).join(',').split(',').map((x) => x.trim()).filter(Boolean);
    const sn = (r.probe && r.probe.sniff) || {};
    const got = [];
    const add = (c) => { if (c && got.indexOf(c) < 0) got.push(c); };
    let multi = SB_MULTI.test(text), any = SB_ANY.test(text) || multi;
    if (Array.isArray(sn.slang)) sn.slang.forEach(add);                  // the file's own subtitle tracks
    else if (sn.subs && sn.he) add('he');                                // (an older test: a Hebrew tag beside a subtitle track)
    const fileSays = !!sn.subs || (Array.isArray(sn.slang) && sn.slang.length > 0);
    const no = SB_NO.test(text);
    if (no && !fileSays) return {st: 'no', langs: [], multi: false};
    codes.forEach((c) => { const m = /^([a-z]{2})_sub$/.exec(c); if (m) add(m[1]); });
    SB_LANG.forEach((x) => { if (x[1].test(text)) add(x[0]); });
    const langs = got.filter(Boolean).sort((a, b) => (a === 'he' ? -1 : b === 'he' ? 1 : 0));
    if (langs.length || multi || any || fileSays) return {st: 'yes', langs, multi};
    if (sn.trk && !sn.subs && /^(?:mkv|webm|mp4|mov)$/.test(String(sn.container || ''))) return {st: 'no', langs: [], multi: false};
    return {st: '', langs: [], multi: false};
  }
  const heEmbedded = (r) => { const x = embSubs(r); return x.st === 'yes' && x.langs.indexOf('he') >= 0; };
  // 11.19.0 (owner, 31/12): "next episode" plays the link that is the same as the one that just played: the same source and
  // the same make-up (Hebrew subtitles inside, sound, picture, release). likeFacts = what is compared; likeScore(row, facts
  // of the played one) -> {ok: true | false | null (its subtitles / sound are not known), exact, same, score}; likePick ->
  // {go: the row to play, wait: [rows to test first], order: the most alike first}. o = {done: the search and the tests
  // ended, late: waited long enough, need(r): the row can still be tested}. Pure.
  const likeChat = (r) => (r.tg ? String(r.tg.chat_id || r.tg.chat_username || r.tg.chat || '') : '');
  const likeWords = (r) => String(r.file || r.label || '').toLowerCase().replace(/\.(?:mkv|mp4|avi|m4v|ts|webm)$/, '').split(/[^0-9a-z\u05D0-\u05EA\u0400-\u04FF]+/)
    .filter((w) => w.length > 1 && !/^(?:s\d+(?:e\d+)?|e?\d{1,3}|\d+x\d+|פרק|עונה)$/.test(w));
  function likeFacts(r) {
    const sn = (r.probe && r.probe.sniff) || {}, tg = tags(r.label + ' ' + (r.full || '')), es = embSubs(r), a = r.alang || null;
    return {group: r.group || '', from: r.from || '', hash: String(r.hash || r.ih || '').toLowerCase(), chat: likeChat(r), q: Number(r.quality) || 0,
      codec: ({hevc: 'HEVC', h264: 'H.264', av1: 'AV1', vp9: 'VP9'})[sn.video] || tg.codec, hdr: tg.hdr, audio: tg.audio, src: tg.src,
      langs: Array.isArray(sn.alang) && sn.alang.length ? sn.alang : a && a.how !== 'guess' ? a.codes || [] : [],
      he: es.st === 'yes' && es.langs.indexOf('he') >= 0 ? 'yes' : es.st === 'no' || (es.langs.length && !es.multi) || Array.isArray(sn.slang) && sn.slang.length ? 'no' : '',
      heFile: (r.subs || []).some((x) => /^(?:he|iw)/i.test(String((x && x.lang) || ''))), size: Number(r.size) || 0, words: likeWords(r)};
  }
  function likeScore(r, L) {
    const F = likeFacts(r), same = !!L.from && F.from === L.from && F.group === L.group || !!L.chat && F.chat === L.chat;
    const dub = L.langs.indexOf('he') >= 0;           // Hebrew sound played: another language is not the same link
    let ok = true, n = 0, near = 0;
    if (L.he === 'yes') { if (F.he === 'no') ok = false; else if (!F.he) ok = null; }
    if (dub && ok !== false) { if (F.langs.length) { if (F.langs.indexOf('he') < 0) ok = false; } else ok = null; }
    if (same) n += 200;
    if (L.hash && F.hash === L.hash) n += 60;         // the same torrent (a season pack)
    if (L.chat && F.chat === L.chat) n += 60;
    if (L.he === 'yes') n += F.he === 'yes' ? 60 : 0; else if (L.he === F.he) n += 6;
    if (L.heFile) n += F.heFile ? 30 : 0;
    if (L.q && F.q) n += F.q === L.q ? 40 : -Math.min(20, Math.abs(F.q - L.q) / 60);
    if (L.langs.length && F.langs.length) n += L.langs.some((c) => F.langs.indexOf(c) >= 0) ? 20 : -20;
    ['codec', 'hdr', 'audio', 'src'].forEach((k) => { if (L[k] === F[k]) n += L[k] ? 8 : 2; else if (L[k] && F[k]) n -= 4; });
    if (L.words.length && F.words.length) { const set = new Set(L.words), hit = F.words.filter((w) => set.has(w)).length; near = hit / Math.max(L.words.length, F.words.length); n += 30 * near; }
    if (L.size && F.size) { const k = F.size / L.size; if (k > 0.6 && k < 1.6) n += 8; }
    if (r.probe && r.probe.ok === true) n += 3;
    return {ok, same, twin: same && near >= 0.7 && (!L.q || F.q === L.q), exact: ok === true && same && (!L.q || F.q === L.q) && (!L.heFile || F.heFile), score: n};
  }
  function likePick(rows, L, o) {
    o = o || {};
    const all = (rows || []).map((r, i) => ({r, i, s: likeScore(r, L)})).filter((x) => x.s.ok !== false).sort((a, b) => b.s.score - a.s.score || a.i - b.i);
    const order = all.map((x) => x.r), need = (x) => x.s.ok === null && !!(o.need && o.need(x.r));
    const sure = all.find((x) => x.s.ok === true), end = !!(o.done || o.late);
    // not known yet, and more alike than what is sure: tested first (the first three of the same source, else of any)
    const near = all.filter((x) => x.s.ok === null && x.s.same && (!sure || x.s.score + 60 > sure.s.score));
    const wait = (near.length ? near : sure ? [] : all.filter((x) => x.s.ok === null)).slice(0, 3).filter(need).map((x) => x.r);
    if (sure && sure.s.exact && (!wait.length || o.late)) return {go: sure.r, wait: [], order};
    if (wait.length && !o.late) return {go: null, wait, order};
    if (!end) return {go: null, wait: [], order};
    // the end: the same source and sure; the next file of the same release, though nothing says what is inside; another
    // source that is sure; the same source with nothing said; never one known to differ
    const go = sure && sure.s.same ? sure : all.find((x) => x.s.twin) || sure || all.find((x) => x.s.same) || null;
    return {go: go ? go.r : null, wait: [], order};
  }
  // 11.6.0: a row's html of linklist.js + a mark -> the mark at the start of its size cell (.lk_z), then a separator and
  // the size; an empty size cell gets the mark alone. Not that row (no .lk_z) -> unchanged
  function putMark(h, m) {
    if (!m) return h;
    // 11.7.0: a row that already has its mark (linklist.js draws it when its host gives subs(), and keeps it in busy())
    // has no bare size cell, so nothing is added twice; a mark that says Hebrew takes linklist's "Hebrew subtitles" chip
    // (<em class="lk_sh">) off the row - the same row linklist.js draws with the mark itself
    if (/^<span class="lk_sb he[" ]/.test(m)) h = String(h).replace(/<i class="lk_ch"><em class="lk_sh">[\s\S]*?<\/em><\/i>/, '');
    return String(h).replace(/<span class="lk_z">(<bdi[^>]*>)([\s\S]*?)(<\/bdi>)<\/span>/, (all, a, txt, c) => '<span class="lk_z">' + m + (txt ? '<i class="lk_sep" aria-hidden="true"></i>' + a + txt + c : '') + '</span>');
  }
  // 11.14.0 (owner: "קישור עם כתוביות מובנות בעברית וגם איכות ומהירות בינונית ומעלה יהיה בכרטיס 'הכי טוב'"): a link with
  // Hebrew subtitles inside the file whose picture AND speed are medium or better is the best card. Medium, on the scales
  // the list already uses: picture = 720p or more (r.quality, the same steps as recOf's picture points: 720p = 7 of 10;
  // a quality the name does not give is not known to be medium); speed = recOf's "plays now" points 12.5 of 25 or more,
  // i.e. the measured rate of the link and this connection carry the file at least as fast as it plays (k >= 1, not
  // "slow"); a speed not measured yet scores 13 there (the middle) and counts as medium (until 11.14.1, below).
  // 11.14.1 (owner: "If there are subtitles then the quality condition is medium and up. Define a mechanism that checks
  // the quality, checks whether there are built-in Hebrew subtitles; if there are, medium quality is enough; if not,
  // high quality only."): the card is no longer only for Hebrew-subtitle links. A link takes it when its speed is medium
  // or better (as above) and its picture is 720p or more WITH Hebrew subtitles inside, or 1080p or more without them
  // (a 1080p link qualifies whatever its subtitles are). Nothing is guessed any more: a quality, Hebrew subtitles or a
  // speed that is not known yet is "wait" (heCardState), and the sheet runs the link test on the first few such links
  // (heCardWait: the file's header gives the picture size and the subtitle tracks, the read gives the link's rate);
  // until that check answers the link does not take the card, and the card is drawn again when it answers. A check
  // that answered and still could not read a value (no CORS, an MP4 whose index sits at the end) leaves the link out.
  // The picture: the size the file's header states (sniff w / h) when the test read it, else the name's quality.
  // Among the links that qualify, those with Hebrew subtitles inside come first (11.6.0 heFirst: "for the card" too),
  // then the card's own preference as before.
  const HE_CARD_Q = 720, HE_CARD_HIGH = 1080, HE_CARD_SPEED = 12.5, HE_CARD_CHECKS = 6;
  // a picture size -> the quality steps of the names (a wide film keeps its step: 1920x800 is 1080p, 1280x536 720p)
  const qOfSize = (w, h) => (!(h > 0) ? 0 : w >= 3200 || h >= 1800 ? 2160 : w >= 1700 || h >= 1000 ? 1080 : w >= 1200 || h >= 700 ? 720 : w >= 640 || h >= 400 ? 480 : 360);
  function heCardQ(r) {
    const sn = r && r.probe && r.probe.sniff;
    return (sn && sn.h > 0 ? qOfSize(Number(sn.w) || 0, Number(sn.h)) : 0) || Number(r && r.quality) || 0;
  }
  // -> {q: the quality (0 = not known), he: 'yes' | 'no' | '' (Hebrew subtitles inside; '' = not known),
  // sp: 'yes' | 'no' | '' (speed medium or better; '' = not measured)}
  function heCardParts(r) {
    const p = r.probe, answered = !!(p && p.ok === true && p.sniff);
    const he = heEmbedded(r) ? 'yes' : embSubs(r).st === 'no' || answered ? 'no' : '';
    const x = recOf(r, '', netBps, runtimeSec), fast = (Number(x.speed) || 0) >= HE_CARD_SPEED;
    // only the link's own measured rate says "fast enough"; a known connection that is too slow already says "no"
    const sp = x.speedBy === 'link' ? (fast ? 'yes' : 'no') : x.speedBy === 'line' && !fast ? 'no' : '';
    return {q: heCardQ(r), he, sp};
  }
  // -> 'yes' (takes the card), 'no' (never, on what is known), 'wait' (a check may still decide)
  function heCardState(r) {
    if (!r || r.dead || (r.probe && r.probe.ok === false)) return 'no';
    const x = heCardParts(r);
    if (x.sp === 'no' || (x.q && x.q < HE_CARD_Q) || (x.q && x.q < HE_CARD_HIGH && x.he === 'no')) return 'no';
    return x.q && (x.q >= HE_CARD_HIGH || x.he === 'yes') && x.sp === 'yes' ? 'yes' : 'wait';
  }
  const heCardOk = (r) => heCardState(r) === 'yes';
  // the best card among those: Hebrew subtitles inside first, then the card's own preference (tested good, then known
  // to play, then the first usable one, in the list's order); none passes -> null (the card keeps the choice it had
  // before 11.14.0)
  function heCardPick(rows, usable) {
    const c = (rows || []).filter((r) => r && (!usable || usable(r)) && heCardOk(r));
    const first = (l) => l.find((r) => r.probe && r.probe.ok === true) || l.find((r) => r.verified) || l[0] || null;
    return first(c.filter(heEmbedded)) || first(c);
  }
  // 11.14.1: the links the card waits on: among the first n (HE_CARD_CHECKS) usable links in the list's order, those
  // whose state is "wait" and that a check can still answer (canCheck: testable, not tested yet). The sheet tests them
  // (the same test as "Test links"), and automatic play does not start while one is still unanswered.
  function heCardWait(rows, usable, canCheck, n) {
    return (rows || []).filter((r) => r && (!usable || usable(r))).slice(0, n || HE_CARD_CHECKS).filter((r) => heCardState(r) === 'wait' && (!canCheck || canCheck(r)));
  }
  // 11.6.0 (owner): rows with Hebrew subtitles inside the file come first, everything else keeps its order
  function heFirst(rows, isHe) {
    const f = isHe || heEmbedded, a = [], b = [];
    (rows || []).forEach((r) => (f(r) ? a : b).push(r));
    return a.length ? a.concat(b) : (rows || []).slice();
  }
  // what a browser will do with such a file. can(mimeWithCodecs) -> boolean (video.canPlayType, injected for tests)
  // -> {play: 'yes'|'maybe'|'no', why: ''|'container'|'video'|'audio', web}
  // 6.7.5: web says whether the page has ANY engine for it: true = <video> or the built-in compatibility engine,
  // false = nothing in a browser plays it (ASF / WMV, RealMedia, a raw MPEG video stream). A missing web reads as true.
  const AUDIO_MIME = {opus: ['audio/mp4; codecs="opus"', 'audio/webm; codecs="opus"'], vorbis: ['audio/webm; codecs="vorbis"', 'audio/ogg; codecs="vorbis"'],
    flac: ['audio/mp4; codecs="flac"', 'audio/flac'], ac3: ['audio/mp4; codecs="ac-3"'], eac3: ['audio/mp4; codecs="ec-3"'],
    dts: ['audio/mp4; codecs="dtsc"'], truehd: ['audio/mp4; codecs="mlpa"']};
  function audioPlayable(a, can) {
    if (a === 'aac' || a === 'mp3') return true;
    const l = AUDIO_MIME[a];
    return !!l && l.some((m) => { try { return !!can(m); } catch (e) { return false; } });
  }
  function verdict(sn, can) {
    can = can || (() => false);
    const ask = (m) => { try { return !!can(m); } catch (e) { return false; } };
    if (!sn || !sn.container) return {play: 'maybe', why: '', web: true};
    const c = sn.container, audio = sn.audio || [];
    if (c in AUDIO_ONLY) return {play: 'yes', why: '', web: true};
    if (c === 'asf' || c === 'rm' || c === 'mpegvideo') return {play: 'no', why: 'container', web: false};
    if (c === 'avi' || c === 'flv' || c === 'ts' || c === 'm2ts' || c === 'mpegps') return {play: 'no', why: 'container', web: true};
    // Ogg: sound only, or a browser that plays Ogg video; else the engine
    if (c === 'ogg') return !sn.video || ask('video/ogg') ? {play: 'yes', why: '', web: true} : {play: 'no', why: 'container', web: true};
    if (sn.video === 'mpeg4' || sn.video === 'mpeg2') return {play: 'no', why: 'video', web: true};
    if (sn.video === 'hevc' && !ask('video/mp4; codecs="hvc1.1.6.L93.B0"') && !ask('video/mp4; codecs="hev1.1.6.L93.B0"')) return {play: 'no', why: 'video', web: true};
    if (sn.video === 'av1' && !ask('video/mp4; codecs="av01.0.05M.08"')) return {play: 'no', why: 'video', web: true};
    // 6.6.1: every sound track is asked of the browser (Safari plays no Opus / Vorbis / FLAC in some containers, no DTS
    // anywhere): only when NONE of them plays does the file go to the engine - AAC / MP3 are taken as playable
    if (audio.length && !audio.some((a) => audioPlayable(a, can))) return {play: 'no', why: 'audio', web: true};
    if (c === 'mkv' && !ask('video/x-matroska') && !ask('video/webm; codecs="vp9"')) return {play: 'no', why: 'container', web: true};
    return {play: c === 'mkv' ? 'maybe' : 'yes', why: '', web: true};         // (mov is judged as mp4)
  }
  // 6.7.5: why NO engine of this device can play a row ('' = something can, or it is not known yet). The list hides
  // such a row under "show hidden" with the reason, and a click on it says the reason: never a dead click, never
  // another site or app. env = {engine: the built-in compatibility engine can run here (WebAssembly),
  // caps: container names a native shell player takes (null = none), can: TNEmbed.can}
  //   'external'  only a page on another site (not YouTube / Dailymotion, which play in our player's embed)
  //   'format'    the file's container has no engine here (by its first bytes when tested, else by its name)
  //   'noplay'    nothing to start at all
  //   'needdm'    a Dailymotion row while no Dailymotion Player ID is set (env.dmReady === false)
  //   'addon_key' / 'addon_expired' / 'addon_wait' / 'addon_error'   the add-on answered with an error (addonErrOf)
  const HARD_WHY = {external: 1, format: 1, noplay: 1, needdm: 1, placeholder: 1, addon_key: 1, addon_expired: 1, addon_wait: 1, addon_error: 1};
  const NO_WEB_EXT = /\.(wmv|asf|rm|rmvb)$/i;
  function unplayable(r, env) {
    env = env || {};
    if (!r) return 'noplay';
    if (r.kind === 'app' || r.badge === 'app' || r.badge === 'info') return '';        // an information row, not a link
    if (r.addonErr && r.addonErr.code) return r.addonErr.code;
    // 6.7.6: Dailymotion plays only through the owner's partner player: without a Player ID the row is not a link
    if (env.dmReady === false && !env.dmDirect && (r.dm || r.status === 'dm' || (embedOf(r, env.can) || {}).kind === 'dailymotion')) return 'needdm';
    if (embedOf(r, env.can)) return '';
    if (!(r.tg || r.url || r.hash || r.lazy || typeof r.open === 'function')) return r.ext ? 'external' : 'noplay';
    const p = r.probe, sn = p && p.sniff, v = p && p.verdict ? p.verdict : sn && sn.container ? verdict(sn, env.canType) : null;
    const caps = env.caps || null;
    if (sn && sn.container) {
      if (caps && caps.includes(sn.container)) return '';
      if (v && v.play === 'no' && (v.web === false || env.engine === false)) return 'format';
      return '';
    }
    const name = String(r.file || r.label || '').trim(), m = NO_WEB_EXT.exec(name);
    if (m && !(caps && (caps.includes(m[1].toLowerCase()) || caps.includes(/^(wmv|asf)$/i.test(m[1]) ? 'asf' : 'rm')))) return 'format';
    return '';
  }
  // a kept / fresh test result as the player takes it (S2): {ok, sniff, verdict, at, mbit} | null. The verdict is
  // always worked out here from the sniff (never read from storage)
  function probeOut(p, can) {
    if (!p) return null;
    const sn = p.sniff && p.sniff.v === SNIFF_V ? p.sniff : null;
    return {ok: p.ok === true ? true : p.ok === false ? false : null, sniff: sn, verdict: sn ? verdict(sn, can) : null, at: Number(p.at) || 0, mbit: p.mbit || 0};
  }
  // the check that runs beside the start of a link (A3) -> what the player is told: {state: 'good'|'bad'|'unknown',
  // why?}. Only a clear "gone" (404 / 410 / 451) or a stand-in video is bad; a refusal that may be about this page
  // (403, 5xx, no CORS) is unknown - the player's own nets decide.
  function preOutcome(p) {
    if (!p) return {state: 'unknown'};
    if (p.ok === true) return {state: 'good'};
    if (p.ok === false && (p.why === 'placeholder' || p.why === 'tiny')) return {state: 'bad', why: p.why};
    if (p.ok === false && (p.status === 404 || p.status === 410 || p.status === 451)) return {state: 'bad', why: 'failed'};
    return {state: 'unknown'};
  }
  // 9.0.x Asian series: the absolute number of an episode (regular seasons before it + its number; season 0 =
  // specials does not count) from TMDb's show.seasons; 0 when the seasons are not known
  function absEpisode(show, season, episode) {
    const ss = show && Array.isArray(show.seasons) ? show.seasons : null;
    const s = Number(season), e = Number(episode);
    if (!ss || !(s >= 1) || !(e >= 1)) return 0;
    let n = 0;
    for (const x of ss) if (x && x.season_number >= 1 && x.season_number < s) n += Number(x.episode_count) || 0;
    return n + e;
  }
  const ASIA_LANG = ['ja', 'ko', 'zh', 'cn', 'th', 'tl', 'vi', 'id', 'ms'];
  const ASIA_CTRY = ['JP', 'KR', 'CN', 'TW', 'HK', 'TH', 'PH', 'VN', 'ID', 'MY'];
  // a show from East / South-East Asia (original language or country); anime = Japanese animation (TMDb genre 16)
  function asianOf(show) {
    if (!show) return {asian: false, anime: false};
    const lang = String(show.original_language || '').toLowerCase();
    const ctry = [].concat(show.origin_country || []).map((c) => String(c).toUpperCase());
    const asian = ASIA_LANG.includes(lang) || ctry.some((c) => ASIA_CTRY.includes(c));
    const anim = [].concat(show.genres || show.genre_ids || []).some((g) => Number(g && g.id != null ? g.id : g) === 16);
    return {asian, anime: anim && (lang === 'ja' || ctry.includes('JP'))};
  }
  // the add-on ids to ask for, in order: IMDb id + season/episode first, then the absolute number as season 1 (many
  // anime add-ons number one long season) when it differs
  function episodeIds(req) {
    const id = streamId(req);
    if (!id) return [];
    const out = [id];
    if (req.type === 'tv' && req.abs && (req.anime || req.asian) && Number(req.abs) !== Number(req.episode)) out.push(`${req.imdb}:1:${req.abs}`);
    return out;
  }
  // the episode after (season, last) from the show's seasons, across seasons, specials and empty seasons skipped
  function nextInShow(show, season, last) {
    const s = Number(season), e = Number(last);
    const ss = ((show && show.seasons) || []).filter((x) => x && x.season_number >= 1).sort((a, b) => a.season_number - b.season_number);
    const cur = ss.find((x) => x.season_number === s);
    if (cur && e < (Number(cur.episode_count) || 0)) return {season: s, episode: e + 1};
    const nx = ss.find((x) => x.season_number > s && (Number(x.episode_count) || 0) > 0);
    return nx ? {season: nx.season_number, episode: 1} : null;
  }
  // Cinemeta search answer -> the IMDb id of the exact name (and year when known)
  function cinemetaPick(metas, name, year) {
    const want = normTitle(name);
    for (const m of Array.isArray(metas) ? metas : []) {
      const id = String((m && (m.imdb_id || m.id)) || '');
      if (!/^tt\d+$/.test(id) || normTitle(m.name) !== want) continue;
      if (year && m.releaseInfo && String(m.releaseInfo).slice(0, 4) !== String(year)) continue;
      return id;
    }
    return '';
  }
  function streamId(req) {
    if (!req.imdb) return '';
    return req.type === 'tv' ? `${req.imdb}:${req.season}:${req.episode}` : req.imdb;
  }
  // an addon manifest URL -> its base (stremio://, trailing /manifest.json, https only)
  function addonBase(u) {
    let s = String(u || '').trim().replace(/^stremio:\/\//i, 'https://');
    s = s.replace(/\/(?:manifest\.json|configure)(?:\/+)?([?#].*)?$/i, '').replace(/\/+$/, '');
    return /^https:\/\/[^\s/]+(\/[^\s]*)?$/i.test(s) ? s : '';
  }
  // 11.0.3: what an add-on's manifest lets us ask: {ok, why, prefixes}. No manifest (could not be read): ask as before
  // (IMDb ids). resources may be 'stream' or {name: 'stream', types, idPrefixes}; the resource's own lists win.
  function addonCaps(man, type) {
    const kind = type === 'tv' ? 'series' : 'movie';
    if (!man || typeof man !== 'object' || !Array.isArray(man.resources)) return {ok: true, why: '', prefixes: null};
    let r = null;
    for (const x of man.resources) { if (x === 'stream') { r = {}; break; } if (x && typeof x === 'object' && x.name === 'stream') { r = x; break; } }
    if (!r) return {ok: false, why: 'no_stream', prefixes: null};
    const types = Array.isArray(r.types) ? r.types : Array.isArray(man.types) ? man.types : null;
    if (types && types.length && types.indexOf(kind) < 0) return {ok: false, why: 'no_type', prefixes: null};
    const pre = Array.isArray(r.idPrefixes) ? r.idPrefixes : Array.isArray(man.idPrefixes) ? man.idPrefixes : null;
    return {ok: true, why: '', prefixes: pre && pre.length ? pre.map(String).filter(Boolean) : null};
  }
  // the ids an add-on is asked by, in order: IMDb (with the anime absolute-number try), tmdb:, kitsu: - only the kinds its
  // idPrefixes accept (no idPrefixes: IMDb alone, as Stremio itself does for catalogs it does not know)
  function addonIds(q, prefixes) {
    const fits = (id) => (prefixes ? prefixes.some((p) => id.indexOf(p) === 0) : /^tt\d/.test(id));
    const tv = q.type === 'tv', se = tv ? `:${q.season}:${q.episode}` : '';
    const out = [];
    episodeIds(q).forEach((id) => out.push([id]));
    if (q.id && /^\d+$/.test(String(q.id))) out.push(['tmdb:' + q.id + se]);
    if (q.kitsu && /^\d+$/.test(String(q.kitsu))) out.push(['kitsu:' + q.kitsu + (tv ? ':' + (q.abs || q.episode) : '')]);
    const seen = new Set();
    return out.map((x) => x[0]).filter((id) => fits(id) && !seen.has(id) && (seen.add(id), true));
  }
  // the add-ons of both lists: the add-on screen's own (sources_addons) and My sources entries of type stremio that are on
  function mergeAddons(own, mine) {
    const seen = new Set(), out = [];
    const add = (u) => { const b = addonBase(u); if (b && !seen.has(b.toLowerCase())) { seen.add(b.toLowerCase()); out.push(b); } };
    (own || []).forEach(add);
    (mine || []).forEach((s) => { if (s && s.type === 'stremio' && s.on !== false) add(s.url); });
    return out;
  }
  function addonName(base) { if (G.TNAddons && G.TNAddons.name) return G.TNAddons.name(base); try { return new URL(base).hostname.replace(/^www\./, ''); } catch (e) { return 'addon'; } }
  function keyOf(req) {
    if (req.resumeKey) return req.resumeKey;
    if (!req.id) return '';
    return req.type === 'tv' ? `tv:${req.id}:${req.season}:${req.episode}` : 'movie:' + req.id;
  }
  const pad2 = (n) => String(n).padStart(2, '0');
  const epCode = (q) => (q.type === 'tv' ? `S${pad2(q.season)}E${pad2(q.episode)}` : '');
  function clock(s) { s = Math.max(0, Math.floor(s)); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60; return (h ? h + ':' + pad2(m) : m) + ':' + pad2(s % 60); }
  // 6.2.1: an add-on answer -> its stream list (an object or a missing list gives none)
  // 11.15: a stream row whose address DOES something when it is read (StreamGram's tag assistant: a GET of
  // /tag/<title id> writes a message to the account's Saved Messages) is no link: it is never listed, tested or played.
  // The same rule: mysources.js actionStream (t_streamgram.js compares the two)
  const actionUrl = (u) => /^https?:\/\/[^?#]*\/tag\/(?:tt\d+|tmdb(?::|%3a)\d+)(?:(?::|%3a)\d+){0,2}\/?(?:[?#]|$)/i.test(String(u || ''));
  const actionStream = (s) => !!s && (actionUrl(s.url) || /^streamgram-tag-assistant\b/i.test(String((s.behaviorHints && s.behaviorHints.filename) || '')));
  const streamsOf = (j) => (Array.isArray(j && j.streams) ? j.streams.filter((s) => !actionStream(s)) : []);
  // 6.5.1: the newest episode of a series in the history (newest first; keys 'tv:<id>:<season>:<episode>') - what
  // "Continue S02E05" on the title page starts from. The id is compared as text (12 never matches 123).
  function lastEpisodeOf(history, id) {
    for (const h of Array.isArray(history) ? history : []) {
      const m = /^tv:([^:]+):(\d+):(\d+)$/.exec(String((h && h.key) || ''));
      if (m && m[1] === String(id)) return {season: +m[2], episode: +m[3], key: String(h.key), progress: h.progress && typeof h.progress === 'object' ? h.progress : null};
    }
    return null;
  }
  const seCode = (s, e) => 'S' + pad2(s) + 'E' + pad2(e);
  // ------------------------------------------------------------ 6.7.1: the search pipeline (pure parts, t_search_stream.js)
  // a title as a search engine compares it: lower case, no niqqud / accents / punctuation, one space
  function normTitle(s) {
    return String(s || '').normalize('NFKD').replace(/[\u0300-\u036f\u0591-\u05c7]/g, '').toLowerCase()
      .replace(/['"`\u05f3\u05f4\u2019]/g, '').replace(/[^0-9a-z\u05d0-\u05ea\u0400-\u04ff]+/g, ' ').trim();
  }
  // every form a person (or a file name) would use for this request: the names (title, original, TMDb alternative
  // titles), with the year for a film, SxxEyy / 1x02 / the Hebrew "עונה X פרק Y" for an episode; no repeats, at most max
  function searchForms(q, max) {
    q = q || {};
    const names = [];
    const seen = new Set();
    for (const n of [q.title, q.original].concat(q.alts || [])) {
      const k = normTitle(n);
      if (k && !seen.has(k)) { seen.add(k); names.push(k); }
    }
    const out = [], add = (s) => { s = String(s).replace(/\s+/g, ' ').trim(); if (s && !out.includes(s)) out.push(s); };
    const tv = q.type === 'tv' || q.season != null;
    for (const n of names) {
      if (tv) {
        const s = Number(q.season || 1), e = Number(q.episode || 1);
        add(n + ' ' + seCode(s, e).toLowerCase());
        if (/[\u05d0-\u05ea]/.test(n)) add(n + ' עונה ' + s + ' פרק ' + e);
        else add(n + ' ' + s + 'x' + pad2(e));
        // Asian / anime release names often carry the absolute number only ("Name - 27")
        if (q.abs && (q.anime || q.asian) && Number(q.abs) !== e) { add(n + ' ' + pad2(q.abs)); add(n + ' e' + pad2(q.abs)); }
      } else {
        if (q.year) add(n + ' ' + q.year);
        add(n);
      }
    }
    return out.slice(0, max || 8);
  }
  // TMDb alternative_titles / translations -> names (he / en / ru and the title's own country first), no repeats
  function altNames(d, langs) {
    const want = langs || ['he', 'en', 'ru', 'IL', 'US', 'RU'];
    const out = [];
    const push = (x) => { x = String(x || '').trim(); if (x && !out.includes(x)) out.push(x); };
    const alt = (d && d.alternative_titles) || {};
    for (const a of (alt.titles || alt.results || [])) if (!want.length || want.includes(a.iso_3166_1) || want.includes(a.iso_639_1)) push(a.title || a.name);
    for (const tr of ((d && d.translations && d.translations.translations) || [])) if (want.includes(tr.iso_639_1)) push((tr.data || {}).title || (tr.data || {}).name);
    return out.slice(0, 10);
  }
  // one stable key per link (a Telegram message, a torrent, a URL...): the row keeps its place and its test by it
  const maskTok = (u) => String(u).replace(/(realdebrid=)[A-Za-z0-9]{20,80}/g, '$1*').replace(/(\/realdebrid\/)[A-Za-z0-9]{20,80}(?=\/)/g, '$1*');
  // 7.0.2: an RD row with no ok verdict yet (TNRdv loaded and an RD token set) - never played by itself (chain,
  // start controller, "known to play"); a click still plays it (the click is the check)
  function rdPending(x) {
    const Rv = G.TNRdv;
    if (!x || x.rdOk || (x.probe && x.probe.ok === true) || !Rv || typeof Rv.state !== 'function' || !Rv.rdFlagged(x) || !Rv.hashOf(x)) return false;
    try { if (G.TN && !G.TN.get('rd_token', '')) return false; } catch (e) { return false; }
    return Rv.state(x).state !== 'verified';
  }
  // 7.1.2: an automatic move never takes an uncached RD row (rdv.js autoOk); without rdv.js: not an 'rd' row
  // V10 TORBOX: the hash of a row, and "TorBox said it has this torrent ready" (no request; false while TorBox is off)
  const tbHash = (x) => { const h = x && !x.tg ? (x.hash ? x.hash : G.TNRdv && G.TNRdv.hashOf && x.url && G.TNRdv.rdFlagged(x) ? (G.TNRdv.hashOf(x) || {}).ih : '') : ''; return String(h || '').toLowerCase(); };
  const tbHas = (x) => { const B = G.TNTorBox, h = B ? tbHash(x) : ''; return !!h && B.cached(h) === true; };
  const rdAuto = (x) => tbHas(x) || rdAutoOwn(x);
  function rdAutoOwn(x) {
    if (x && x.lazy) return true;                  // 11.16.0: a ready file of the viewer's own account
    // without TorBox: Real-Debrid / P2P may be used with no question
    const Rv = G.TNRdv;
    // livecheck fix: the P2P route of THIS device is passed on (no route = '' : gate closed or not verified), and with
    // rdv.js not loaded (no RD account) an info-hash row moves on automatically only when its swarm was verified
    const route = G.TNP2P && typeof G.TNP2P.routeOf === 'function' ? G.TNP2P.routeOf(x) : '';
    if (Rv && typeof Rv.autoOk === 'function') return Rv.autoOk(x, undefined, route);
    if (x && x.hash && !x.url) return route === 'p2p';
    return !!x &&!(x.status === 'rd' && !x.rdOk && !x.verified && !(x.probe && x.probe.ok === true));
  }
  // 7.1.2: the row shows the verified mark (live: an RD ok verdict after the list was drawn counts too)
  function rdVerified(r) {
    if (!r) return false;
    if (r.tier === 'verified' || r.rdOk) return true;
    const Rv = G.TNRdv;
    try { return !!(Rv && typeof Rv.state === 'function' && Rv.rdFlagged(r) && Rv.hashOf(r) && Rv.state(r).state === 'verified'); } catch (e) { return false; }
  }
  function rowKey(r) {
    if (!r) return '';
    if (r.key) return String(r.key);
    const tg = r.tg;
    if (tg && (tg.chat_id != null || tg.peer)) return 'tg:' + (tg.chat_id != null ? tg.chat_id : tg.peer) + ':' + (tg.msg_id != null ? tg.msg_id : tg.msg);
    if (r.lazy) return 'l:' + [r.lazy.by, r.lazy.kind || '', r.lazy.id || '', r.lazy.file || '', r.lazy.nzb || r.lazy.link || r.lazy.url || ''].join(':');      // 11.16.0: a file of a debrid account
    if (r.hash) return 'h:' + String(r.hash).toLowerCase() + ':' + (r.fileIdx == null ? '' : r.fileIdx);
    // 7.0.2: the RD token inside an add-on url is masked, so the key (memory, tests, dead state) survives a token refresh
    if (r.url) return 'u:' + maskTok(r.url);
    if (r.yt) return 'yt:' + r.yt;
    if (r.dm) return 'dm:' + r.dm;
    if (r.ext) return 'x:' + r.ext;
    return 'l:' + (r.group || '') + ':' + (r.from || '') + ':' + (r.label || '') + ':' + (Number(r.size) || 0);
  }
  // the order on the screen once it was drawn: rows already shown keep their places (no jumps under the viewer's
  // finger), new rows are added after them in their ranked order; rows that left the list leave. -> [rows, keys]
  function frozenOrder(prevKeys, rows) {
    const byKey = new Map();
    for (const r of rows) {
      let k = rowKey(r);
      // 6.7.4: two different links that have only a name (two archive.org items with the same title) used to share one
      // key, and the second one never reached the screen. It gets a key of its own (kept on the row); the same
      // address or torrent twice is still one row
      if (byKey.has(k) && byKey.get(k) !== r && k.slice(0, 2) === 'l:') {
        let i = 2;
        while (byKey.has(k + '#' + i) && byKey.get(k + '#' + i) !== r) i++;
        k = k + '#' + i;
        try { r.key = k; } catch (e) { /* a frozen row keeps the shared key */ }
      }
      if (!byKey.has(k)) byKey.set(k, r);
    }
    const out = [], keys = [];
    for (const k of prevKeys || []) if (byKey.has(k)) { out.push(byKey.get(k)); keys.push(k); byKey.delete(k); }
    for (const [k, r] of byKey) { out.push(r); keys.push(k); }
    return [out, keys];
  }
  // 6.7.3: the link list under the hand (keys, focus, scroll position, taps) - the pure parts
  // listStep: the row the focus goes to for a key, from row i of n. -1 = not ours (the page's own focus moving decides:
  // Up on the first row goes to the header, Down on the last row to what is below the list)
  function listStep(i, n, key, page) {
    if (!(n > 0) || !(i >= 0) || i >= n) return -1;
    const p = Math.max(1, Math.floor(page) || 1);
    if (key === 'ArrowDown') return i + 1 < n ? i + 1 : -1;
    if (key === 'ArrowUp') return i > 0 ? i - 1 : -1;
    if (key === 'Home') return 0;
    if (key === 'End') return n - 1;
    if (key === 'PageDown') return Math.min(n - 1, i + p);
    if (key === 'PageUp') return Math.max(0, i - p);
    return -1;
  }
  // nearKey: the row that stands in for `key` after a redraw: itself when it stayed, else the next row of the old order
  // that stayed, else the one before it, else the first row. null = the list is empty
  function nearKey(before, key, after) {
    const have = new Set(after);
    if (have.has(key)) return key;
    const i = (before || []).indexOf(key);
    if (i >= 0) {
      for (let j = i + 1; j < before.length; j++) if (have.has(before[j])) return before[j];
      for (let j = i - 1; j >= 0; j--) if (have.has(before[j])) return before[j];
    }
    return after && after.length ? after[0] : null;
  }
  // anchorAt: which box holds the scroll position through a redraw: the preferred one (under the pointer / focused)
  // when it is on the screen, else the one in the middle of the screen (rows that grow then push the others by the
  // least), else the first one on the screen. boxes = [{top, bottom}], top / bottom = the visible band. -1 = none
  function anchorAt(boxes, top, bottom, prefer) {
    const on = (b) => !!b && b.bottom > top && b.top < bottom;
    if (prefer >= 0 && on(boxes[prefer])) return prefer;
    const mid = (top + bottom) / 2;
    let first = -1;
    for (let i = 0; i < boxes.length; i++) {
      if (!on(boxes[i])) continue;
      if (boxes[i].top <= mid && boxes[i].bottom > mid) return i;
      if (first < 0) first = i;
    }
    return first;
  }
  // a row that jumped by a good part of its height may sit under a finger that aimed at another row: taps on it are
  // ignored for a moment (rowJumped marks, tapTooSoon asks)
  const TAP_GUARD_MS = 400;
  const rowJumped = (height, shift) => Math.abs(Number(shift) || 0) > Math.max(16, 0.4 * (Number(height) || 0));
  const tapTooSoon = (movedAt, now) => { const d = now - (Number(movedAt) || 0); return d >= 0 && d < TAP_GUARD_MS; };
  // 11.14.0 (owner: "fix the scrolling in the links, APK"): the search ended - may the first link take the focus? Only
  // while the viewer has not used the list yet (touched: a finger, a key, the wheel). Before, the end of a slow search
  // (10-30 s) called first.focus() - with the browser's own scroll to that link - whenever the focus had left the sheet
  // (a tap on a group's title or between the rows blurs it on Android): a viewer scrolling down the list was thrown back
  // to its top.
  const endFocus = (touched, inSheet, onClose) => !touched && (!inSheet || !!onClose);
  // link test results: a working link is trusted 6 hours, a failed one 20 minutes. store = {get(k, d), put(k, v)}
  const LINK_OK_MS = 6 * 3600 * 1000, LINK_FAIL_MS = 20 * 60 * 1000;
  function linkCache(store, now, max) {
    now = now || Date.now;
    const K = 'src_linktest';
    // 6.7.1: parsed once and kept in memory (a redraw looks up hundreds of rows); read again from storage after 5 s
    // so another tab's tests still show up, and replaced by what put() writes
    let memo = null, memoAt = 0;
    const load = () => { try { const v = store.get(K, {}); return v && typeof v === 'object' ? v : {}; } catch (e) { return {}; } };
    const all = () => { const tn = Date.now(); if (!memo || tn - memoAt > 5000 || tn < memoAt) { memo = load(); memoAt = tn; } return memo; };
    return {
      get(key) {
        const e = key && all()[key];
        if (!e || !e.p) return null;
        // 6.7.5: what an older reader of the file header kept is not trusted (sniff v2 knows more containers)
        if (e.p.sniff && e.p.sniff.v !== SNIFF_V) return null;
        const ttl = e.p.ok === true ? LINK_OK_MS : LINK_FAIL_MS;
        if (!(now() - (e.t || 0) < ttl)) return null;
        // the verdict is never read from storage: it is worked out from the sniff when the row is drawn / played
        const p = Object.assign({}, e.p, {at: e.p.at || e.t || 0});
        delete p.verdict;
        return p;
      },
      put(key, p) {
        if (!key || !p) return;
        const a = all(), tnow = now();
        a[key] = {t: tnow, p: {ok: p.ok, mbit: p.mbit || 0, status: p.status || 0, sniff: p.sniff || null, at: p.at || tnow}};
        const ks = Object.keys(a).filter((k) => tnow - (a[k].t || 0) < (a[k].p && a[k].p.ok === true ? LINK_OK_MS : LINK_FAIL_MS))
          .sort((x, y) => a[y].t - a[x].t).slice(0, max || 300);
        const kept = {};
        ks.forEach((k) => { kept[k] = a[k]; });
        memo = kept; memoAt = Date.now();
        try { store.put(K, kept); } catch (e) { /* not kept */ }
      },
    };
  }
  // V10 DRIVES: drive rows are checked one by one, seconds apart: in a line of their own, so that neither the other link
  // tests nor the automatic play (busy) wait for them
  function rowPool(fn) {
    const a = workPool(3, fn), b = workPool(1, fn);
    return {add: (items, k) => { const l = [].concat(items || []); a.add(l.filter((r) => !r.drive), k); b.add(l.filter((r) => r.drive), k); }, busy: a.busy, stop: () => { a.stop(); b.stop(); }};
  }
  // a bounded pool: fn(item) at most n at a time; add() may be called while it runs; stop() ends it; idle() resolves
  // when nothing is left
  function workPool(n, fn) {
    const queue = [], seenK = new Set();
    let running = 0, stopped = false, waiters = [];
    const settle = () => { if (!running && !queue.length) { const w = waiters; waiters = []; w.forEach((f) => f()); } };
    const pump = () => {
      while (!stopped && running < n && queue.length) {
        const it = queue.shift();
        running++;
        Promise.resolve().then(() => fn(it)).catch(() => {}).then(() => { running--; pump(); settle(); });
      }
      if (stopped) queue.length = 0;
      settle();
    };
    return {
      add(items, keyFn) {
        for (const it of [].concat(items || [])) { const k = keyFn ? keyFn(it) : it; if (stopped || seenK.has(k)) continue; seenK.add(k); queue.push(it); }
        pump();
      },
      stop() { stopped = true; queue.length = 0; settle(); },
      busy: () => running + queue.length,
      idle: () => new Promise((res) => { if (!running && !queue.length) res(); else waiters.push(res); }),
    };
  }
  // how long each source is waited for: soft = the source is shown as "still searching" and the list does not wait for
  // it; hard = given up (the rows it already sent stay)
  const DEADLINES = {tgsearch: [15000, 60000], rd: [8000, 25000], torbox: [8000, 25000], addons: [8000, 25000], nuvio: [9000, 70000], ia: [6000, 15000], freevid: [7000, 16000], dm: [5000, 12000], yt: [6000, 15000]};
  const deadlineOf = (g) => { const d = DEADLINES[g] || [8000, 25000]; return {soft: d[0], hard: d[1]}; };
  // the sources that need only a title (no IMDb id, no TMDb details): they start before the request is completed
  const TITLE_ONLY = ['ia', 'dm'];

  // ------------------------------------------------------------ 6.7.2: placeholder videos, result quality, memories
  // Some Stremio add-ons answer a dead or not-ready debrid link with a short video of their own ("File was removed
  // from debrid service due to copyright infringement", "Torrent is being downloaded..."): a redirect to /videos/*.mp4
  // on the add-on's host, a few MB. Such a link is a failure, not a film. o = {url: asked, final: after the redirects,
  // size: the real bytes (0 = unknown), want: the size the list promised (0 = unknown)} -> '' | 'placeholder' | 'tiny'
  const DEBRID_HOST = /(^|\.)(real-debrid\.com|rdeb\.io|rdb\.so|alldebrid\.com|debrid\.it|premiumize\.me|torbox\.app|tb-cdn\.st|debrid-link\.(fr|com)|offcloud\.com|easydebrid\.com)$/i;
  // 7.0.2: whole words only ("waiting.for.godot", "terror", "limitless" are films), no lookbehind (old TV browsers)
  const PH_WORDS = /(?:^|[^a-z])(infring\w*|copyright|dmca|removed|being[_-]?downloaded|downloading|caching|not[_-]?cached|failed\w*|error|unavailable|not[_-]?found|expired|limits?(?:_exceeded)?|placeholder|no[_-]?results?|wait)(?=[^a-z]|$)/i;
  function placeholderWhy(o) {
    o = o || {};
    let fin, org = null;
    try { fin = new URL(o.final || o.url); } catch (e) { return ''; }
    try { org = new URL(o.url); } catch (e) { /* none */ }
    const path = decodeURIComponent(fin.pathname || '').toLowerCase();
    const debrid = DEBRID_HOST.test(fin.hostname);
    const small = (Number(o.size) || 0) > 0 && Number(o.size) < 60 * 1048576;   // a word alone is soft: it needs a small file
    // 7.0.2 fix: an account-level stand-in (RD limits, a stale / refused token) says nothing about the link itself:
    // 'account' is never remembered as bad and never hides the row (rdv.p2Verdict: temp / account)
    if (!debrid && /\/videos?\/[^/]*(limits?_exceeded|failed_access|blocked_access)[^/]*\.(mp4|mkv|webm|m4v)$/.test(path)) return 'account';
    if (!debrid && /\/videos?\/[^/]+\.(mp4|mkv|webm|m4v)$/.test(path) && ((PH_WORDS.test(path) && small) || (o.final && o.final !== o.url && org && org.hostname === fin.hostname))) return 'placeholder';
    if (!debrid && /(infring|copyright|dmca|being[_-]?downloaded)/.test(path)) return 'placeholder';
    const size = Number(o.size) || 0, want = Number(o.want) || 0;
    if (size > 0 && size < 25 * 1048576 && (want > 200 * 1048576 || (!debrid && o.final && org && fin.hostname !== org.hostname && size < 8 * 1048576))) return 'tiny';
    return '';
  }
  // the first line of a many-line label (an add-on's title is "file name\nsize seeds source")
  function firstLine(s) { const l = String(s || '').split(/\r?\n/).map((x) => x.trim()).filter(Boolean); return l[0] || ''; }
  // how much of a title's words a row's label holds (0..1), the best over the title's names (Hebrew alternates too)
  // a Hebrew word may carry one or two prefix letters (ו, ה, ב, ל, מ, ש, כ): "והבורר" holds "הבורר"
  const HE_PREFIX = /^[והבלמשכ]{1,2}$/;
  const words = (s) => normTitle(s).split(' ').filter((w) => w.length > 1 || /\d/.test(w));
  const hasWord = (lw, w) => lw.has(w) || (/[א-ת]/.test(w) && [...lw].some((x) => x.length > w.length && x.endsWith(w) && HE_PREFIX.test(x.slice(0, x.length - w.length))));
  function titleMatch(label, names) {
    const lw = new Set(words(label)), ln = ' ' + normTitle(label) + ' ';
    let best = -1;
    for (const n of names || []) {
      const k = normTitle(n);
      if (!k) continue;
      if (ln.includes(' ' + k + ' ')) return 1;
      const nw = words(n);
      if (!nw.length) continue;
      best = Math.max(best, nw.filter((w) => hasWord(lw, w)).length / nw.length);
    }
    return best;                                   // -1 = no names to compare with
  }
  // "1:45:00" / "45:10" / seconds -> seconds (0 = unknown)
  // an embed row (YouTube / Dailymotion) that is the requested film itself: judged clean, and its length is known and
  // fits the film's. Pure.
  function embedIsFilm(r, q) {
    r = r || {}; q = q || {};
    const why = Array.isArray(r.why) ? r.why : [];
    if (why.some((w) => w !== 'cam' && w !== 'seeds')) return false;
    const run = (Number(q.runtime) || 0) * 60, d = durSec(r.dur);
    return run > 0 && d > 0 && d >= run * 0.6 && d <= run * 1.6;
  }
  function durSec(d) {
    if (typeof d === 'number') return d > 0 ? d : 0;
    const m = /^(?:(\d+):)?(\d{1,2}):(\d{2})$/.exec(String(d || '').trim());
    return m ? (+(m[1] || 0)) * 3600 + (+m[2]) * 60 + (+m[3]) : 0;
  }
  const JUNK = [[/\b(trailer|teaser|promo|first look|tv spot)\b|טריילר|трейлер/i, 'trailer'], [/\bsample\b/i, 'sample'],
    [/\b(featurette|behind the scenes|making of|bloopers?|extras?|bonus|soundtrack|ost|reaction|review|interview|explained|ending explained)\b|מאחורי הקלעים|ביקורת|обзор|реакция/i, 'junk']];
  // 10.0.3: an add-on's status message dressed as a stream (Comet "Sync debrid account library now", a debrid
  // "Invalid API key", "no results", "account sync") plays a short slate video, never the title: hidden as a stand-in
  const STATUS_MSG = /(sync (?:your )?debrid|account library|library sync|account sync|debrid_sync|invalid (?:api )?(?:key|token)|api key (?:is )?(?:invalid|missing|expired)|unauthori[sz]ed|token expired|no (?:streams?|results?) found|configure (?:the )?addon|reconfigure|subscription (?:expired|required)|rate limit(?:ed)?|too many requests)/i;
  const TITLE_GROUPS = {ia: 1, dm: 1, yt: 1, tgsearch: 1, freevid: 1};
  const DUR_GROUPS = {ia: 1, dm: 1, yt: 1, freevid: 1};
  // why a row is hidden by default ("only good links"); [] = a good row. q = the request (title, original, alts, year,
  // season, episode, runtime in minutes); o = {rdOn, p2pOn (7.2: torrent playback on for this device), bad: (row) -> reason | ''}
  // 11.6.0: the season / episode a link's name states -> {s (null = not said), e, end (a range / double episode)} | null
  // 11.6.0: no look-behind (iOS 15 / macOS 12 WebKit does not parse it: the whole file failed) - a consumed prefix instead;
  // "S2 серия 3" read as episode 2 (no left edge), "2.сезон.03.серия" was not read (dots), "פרק 720p" read as episode 720
  const EP_MARKS = [
    [/(?:^|[^a-z0-9])s(\d{1,2})[ ._-]?e(\d{1,3})(?:(?:[ ._]?-[ ._]?e?|[ ._]?e)(\d{1,3}))?(?![0-9])/i, 1, 2, 3],
    [/(?:^|[^a-z0-9])(\d{1,2})x(\d{2,3})(?![0-9])/i, 1, 2, 0],
    [/season[ ._-]*(\d{1,2})[ ,._-]*(?:episode|ep\.?)[ ._-]*(\d{1,3})(?![0-9])/i, 1, 2, 0],
    [/(?:^|[^א-ת])(?:עונה|ע)[ '"׳._-]*(\d{1,2})[ ,._-]*(?:פרק|פ)[ '"׳._-]*(\d{1,3})(?![0-9a-z])/i, 1, 2, 0],
    [/(?:^|[^0-9a-z])(\d{1,2})[ ._-]{0,2}(?:-?[йяоыа]{1,2})?[ ._-]{0,2}сезон[ ,._-]*(\d{1,3})[ ._-]{0,2}(?:-?[йяоыа]{1,2})?[ ._-]{0,2}(?:сери[яийю]|эпизод)/i, 1, 2, 0],
    [/сезон[ ._-]*(\d{1,2})[ ,._-]*(?:сери[яийю]|эпизод)[ ._-]*(\d{1,3})(?![0-9])/i, 1, 2, 0],
    [/(?:^|[^a-z])(?:episode|ep\.?)[ ._-]*(\d{1,3})(?![0-9a-z])|פרק[ '"׳._-]*(\d{1,3})(?![0-9a-z])|(?:сери[яийю]|эпизод)[ ._-]*(\d{1,3})(?![0-9a-z])|(?:^|[^0-9a-z])(\d{1,3})[ ._-]{0,2}(?:-?[йяоыа]{1,2})?[ ._-]{0,2}(?:сери[яийю]|эпизод)/i, 0, -1, 0],
  ];
  function episodeMark(label) {
    const t = String(label || '');
    for (const [re, si, ei, ri] of EP_MARKS) {
      const m = re.exec(t);
      if (!m) continue;
      const e = ei < 0 ? +(m[1] || m[2] || m[3] || m[4]) : +m[ei], end = ri && m[ri] ? +m[ri] : null;
      return {s: si ? +m[si] : null, e, end: end != null && end > e && end - e <= 30 ? end : null};
    }
    return null;
  }
  // 11.9.0: the years that are part of the requested names ("1917", "Blade Runner 2049", "Wonder Woman 1984") are not
  // release years: judge / mysrcToRows hid every right row of such a film as 'year'
  function nameYears(q) {
    const out = [];
    for (const n of [q && q.title, q && q.original].concat((q && q.alts) || [])) (String(n || '').match(/(?:19|20)\d\d/g) || []).forEach((v) => out.push(+v));
    return out;
  }
  function judge(r, q, o) {
    q = q || {}; o = o || {};
    // 7.0.3: reasons given before judge (the matcher, the IA year range) stay with the row: nothing vanishes
    const why = [].concat(r.pre || []).filter((w) => typeof w === 'string' && w);
    const label = String(r.file || r.label || '');
    // the requested names are taken out first, so "The Interview" / "Extras" / "Bonus Family" do not hide their own rows
    let all = label + ' ' + String(r.full || '');
    for (const n of [q.title, q.original].concat(q.alts || [])) {
      const w = String(n || '').replace(/[^0-9A-Za-z֐-׿Ѐ-ӿ]+/g, ' ').trim();
      if (w) all = all.replace(new RegExp(w.split(' ').join('[\\s._-]+'), 'gi'), ' ');
    }
    for (const [re, w] of JUNK) if (re.test(all)) { why.push(w); break; }
    if (STATUS_MSG.test(label + ' ' + String(r.atext || '') + ' ' + String(r.full || '') + ' ' + String(r.desc || '') + ' ' + String(r.note || ''))) why.push('placeholder');
    if (tags(label).cam) why.push('cam');
    const torrent = !!r.hash || r.status === 'rd' || r.status === 'torrent';
    if (torrent && r.seedsKnown && (r.seeds || 0) < 3 && r.status !== 'cached') why.push('seeds');
    const tv = q.type === 'tv' || q.season != null;
    const y = parseInt(q.year, 10);
    if (!tv && y) {
      const ny = nameYears(q);      // 11.9.0: a year inside the title is not the release year
      const ys = (label.match(/(?:^|[^0-9])((?:19|20)\d\d)(?![0-9]|[xX×]\d|p\b|[kK](?:bps)?\b)/g) || []).map((x) => +x.replace(/\D/g, '')).filter((v) => !ny.includes(v));
      if (ys.length && !ys.some((v) => Math.abs(v - y) <= 1) && !why.includes('year')) why.push('year');
    }
    if (tv && q.season != null && q.episode != null) {
      // 11.6.0: episodeMark - "S01E01_720p", "S01E01E02", "S01E01-E08", "עונה 1 פרק 5", "2 сезон 3 серия", "פרק 5"
      // were not read: a wrong episode passed as a good link, and a range holding the episode was hidden
      const m = episodeMark(label);
      if (m) { if ((m.s != null && m.s !== +q.season) || !(m.e === +q.episode || (m.end != null && m.e <= +q.episode && +q.episode <= m.end))) why.push('episode'); }
      else if (!(r.fileIdx >= 0) && (/\b(s\d{1,2}(?!\s*e\d)|season[ ._-]?\d+|complete)\b/i.test(label) || /(?:^|[^א-ת])עונה\s*\d+(?!.*פרק)/.test(label)) && !/פרק\s*\d+/.test(label)) why.push('pack');
    }
    // 7.2 (4יב): needrd / notcached are the RD route's reasons, given only when there is no P2P route either
    const pv = torrent && !r.url ? r.p2p : null, p2pOn = pv ? pv.why !== 'p2p_off' : !!(torrent && !r.url && r.hash && o.p2pOn);
    if (pv && pv.state === 'verified') { /* plays through this device's torrent engine */ }
    else if (pv && pv.state === 'rejected') why.push('p2p_' + pv.why);
    else if (p2pOn) { if (o.rdOn && r.status !== 'cached') why.push('notcached'); }
    else if (torrent && !o.rdOn) why.push('needrd');
    else if (torrent && r.status !== 'cached') why.push('notcached');
    if ((r.probe && r.probe.ok === false) || r.dead) why.push(r.probe && r.probe.why ? r.probe.why : 'failed');
    else if (o.bad) { const b = o.bad(r); if (b) why.push(b); }
    // 6.7.5: a link no engine of this device can play (see unplayable) says so
    if (o.device) { const d = o.device(r); if (d && !why.includes(d)) why.push(d); }
    if (TITLE_GROUPS[r.group]) {
      const names = [q.title, q.original].concat(q.alts || []).filter(Boolean);
      const m = titleMatch(label, names);
      if (m >= 0 && m < 0.5) why.push('offtopic');
    }
    const run = (Number(q.runtime) || 0) * 60, d = durSec(r.dur);
    if (DUR_GROUPS[r.group] && run > 0 && d > 0 && (d < run * 0.6 || d > run * 1.6)) why.push('duration');
    // 11.0.1: the length of the title unknown (no TMDB key): a video far too short to be it (a clip, a scene, a
    // trailer under another name, a "full movie" bait) is still not offered as the film / the episode
    else if (DUR_GROUPS[r.group] && !(run > 0) && d > 0 && d < (tv ? 240 : 2400)) why.push('duration');
    // 11.15: a file tied to this title by hand (or by a /tag in Telegram): what its name says is no reason against it
    return r.tagged ? why.filter((w) => !NAME_WHY[w]) : why;
  }
  const NAME_WHY = {trailer: 1, sample: 1, junk: 1, cam: 1, year: 1, episode: 1, pack: 1, offtopic: 1, duration: 1};
  // 11.18.1 (owner, 31/12): a row that leads to the requested video for sure - no reason in its name against it, and
  // either tied by hand, or found by the title's id (add-ons, Real-Debrid, TorBox) with the episode named or its file
  // known, or found by name with the whole name in it plus the year / a fitting length (a film) or the episode (a series).
  // Rows that are not sure still show; they only lose the first places (TNLinkList.ownerFirst). Pure.
  function sureOf(r, q) {
    r = r || {}; q = q || {};
    if (r.tagged) return true;
    const why = Array.isArray(r.why) ? r.why : [];
    if (why.some((w) => NAME_WHY[w] || w === 'placeholder')) return false;
    if (r.ai === false) return false;              // the AI check (linkai.js): not the requested video
    if (r.ai === true) return true;                // the AI check: the requested video, sure
    const label = String(r.file || r.label || ''), tv = q.type === 'tv' || q.season != null;
    const epOk = () => { const m = episodeMark(label); return !!m || r.fileIdx >= 0; };
    if (!TITLE_GROUPS[r.group]) return tv && q.episode != null ? epOk() : true;
    const names = [q.title, q.original].concat(q.alts || []).filter(Boolean);
    if (!names.length || titleMatch(label, names) !== 1) return false;
    if (tv) return q.episode == null || !!episodeMark(label);
    const y = parseInt(q.year, 10), ny = nameYears(q);
    const ys = (label.match(/(?:19|20)\d\d/g) || []).map(Number).filter((v) => !ny.includes(v));
    return (y > 0 && ys.some((v) => Math.abs(v - y) <= 1)) || embedIsFilm(r, q);
  }
  const taggedFirst = (rows) => { const a = rows.filter((r) => r.tagged); return a.length ? a.concat(rows.filter((r) => !r.tagged)) : rows; };
  // 7.0.3 (design_linkfilter 3.2): three visibility tiers. rejected = hidden with its reasons ("show hidden");
  // verified = positive evidence (the test answered, a kept good start, cached or an RD ok verdict); pending = shown,
  // never started by itself before a just-in-time check
  function tierOf(r, hiddenNow) {
    if (!r) return 'rejected';
    if (hiddenNow || r.dead || (r.probe && r.probe.ok === false) || (r.why || []).some((w) => HARD_WHY[w])) return 'rejected';
    if ((r.probe && r.probe.ok === true) || r.verified || (r.rdv && r.rdv.ok === true)) return 'verified';
    return 'pending';
  }
  // the hidden rows counted once each, by their first reason ('pref' = the settings, 'cap' = past the group cap):
  // the reasons always add up to the hidden count (7.0.2 bug: "hidden 1" for two hidden rows)
  function hiddenCount(list) {
    const why = {};
    for (const h of list || []) { const w = h.w || 'failed'; why[w] = (why[w] || 0) + 1; }
    return {n: (list || []).length, why};
  }
  const GROUP_CAP = 40;
  // 7.0.3 (4ד): YouTube rows that cannot play in our player are rejected with the reason 'private': private, unlisted
  // (only known with the viewer's key), not embeddable or age-restricted. With the viewer's own key: videos.list status
  // + contentRating (the key goes in a header, never in a URL, never logged); without it: public oEmbed through the
  // helper (401 / 403 = not embeddable or private, 404 = gone). Verdicts are kept 24 h.
  function ytItemWhy(it) {
    if (!it) return 'private';
    const st = it.status || {}, cr = (it.contentDetails && it.contentDetails.contentRating) || {};
    if (st.privacyStatus && st.privacyStatus !== 'public') return 'private';
    if (st.embeddable === false) return 'private';
    if (cr.ytRating === 'ytAgeRestricted') return 'private';
    return '';
  }
  const ytOembedWhy = (status) => (status === 401 || status === 403 || status === 404 ? 'private' : '');
  const YT_CHK_MS = 86400000, YT_CHK_K = 'src_ytchk';
  // deps = {key, fetch(url, init) -> Response, helper(url) -> Response | null, store: {get, put}, now}
  // -> {id: why} for the ids answered ('' = fine); an id with no answer is left out (stays as it is)
  async function ytCheck(ids, deps) {
    deps = deps || {};
    const now = deps.now ? deps.now() : Date.now();
    const st = deps.store;
    let cache = {};
    try { cache = (st && st.get(YT_CHK_K, {})) || {}; } catch (e) { cache = {}; }
    const out = {}, ask = [];
    for (const id of new Set((ids || []).filter((x) => /^[\w-]{11}$/.test(String(x))))) {
      const c = cache[id];
      if (c && now - c.t < YT_CHK_MS) out[id] = c.w || ''; else ask.push(id);
    }
    const keep = (id, w) => { out[id] = w; cache[id] = {t: now, w}; };
    if (ask.length && deps.key && deps.fetch) {
      for (let i = 0; i < ask.length; i += 50) {
        const part = ask.slice(i, i + 50);
        try {
          const r = await deps.fetch('https://www.googleapis.com/youtube/v3/videos?part=status,contentDetails&id=' + part.join(','), {headers: {'X-Goog-Api-Key': deps.key}, credentials: 'omit'});
          if (!r || !r.ok) continue;
          const j = await r.json();
          const by = {};
          ((j && j.items) || []).forEach((it) => { if (it && it.id) by[it.id] = it; });
          part.forEach((id) => keep(id, ytItemWhy(by[id])));       // not in the answer = private / deleted
        } catch (e) { /* unknown: left as it is */ }
      }
    } else if (ask.length && deps.helper) {
      await Promise.all(ask.slice(0, 8).map(async (id) => {
        try {
          const r = await deps.helper('https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent('https://www.youtube.com/watch?v=' + id));
          if (r && typeof r.status === 'number' && (r.ok || ytOembedWhy(r.status))) keep(id, r.ok ? '' : ytOembedWhy(r.status));
        } catch (e) { /* unknown */ }
      }));
    }
    if (st) {
      const kept = {};
      Object.keys(cache).filter((k) => now - cache[k].t < YT_CHK_MS).sort((a, b) => cache[b].t - cache[a].t).slice(0, 500).forEach((k) => { kept[k] = cache[k]; });
      try { st.put(YT_CHK_K, kept); } catch (e) { /* not kept */ }
    }
    return out;
  }
  // the links remembered as bad (a placeholder, a start that failed) or good (passed the check before playing).
  // store = {get(k, d), put(k, v)}; bad: 3 days (a placeholder) / 1 day; good: 7 days
  const MEM_BAD_MS = 86400000, MEM_PH_MS = 3 * 86400000, MEM_OK_MS = 7 * 86400000;
  function linkMemory(store, now) {
    now = now || Date.now;
    const K = 'src_linkmem';
    const load = () => { try { const v = store.get(K, {}); return v && typeof v === 'object' ? v : {}; } catch (e) { return {}; } };
    const live = (e, tn) => e && tn - (e.t || 0) < (e.ok ? MEM_OK_MS : e.why === 'rd_notcached' ? 30 * 60000 : e.why === 'rd_gone' ? 6 * 3600000 : e.why === 'placeholder' || e.why === 'tiny' ? MEM_PH_MS : MEM_BAD_MS);
    // 7.2 (4יב): the same key on both routes; a P2P entry is kept apart (route 'p2p'), so a P2P failure never marks the
    // RD route bad and the reverse; a reason about THIS device (no_browser_peers, engine_missing...) is never stored
    const DEV = {no_browser_peers: 1, engine_missing: 1, p2p_off: 1, p2p_notice: 1, vpn_needed: 1, checking: 1, p2p_unchecked: 1, engine_error: 1};
    const kOf = (key, route) => (route === 'p2p' ? key + '|p2p' : key);
    return {
      get(key, route) { const e = key && load()[kOf(key, route)]; return live(e, now()) ? e : null; },
      bad(key, route) { const e = this.get(key, route); return e && !e.ok ? e.why || 'failed' : ''; },
      good(key, route) { const e = this.get(key, route); return !!(e && e.ok); },
      drop(key) { const a = load(); if (key && a[key]) { delete a[key]; try { store.put(K, a); } catch (e) { /* not kept */ } } },      // the viewer took "not working" back
      put(key, ok, why, route) {
        if (!key) return;
        const w = String(why || 'failed').replace(/^p2p_/, '');
        if (!ok && route === 'p2p' && DEV[w]) return;
        const a = load(), tn = now();
        a[kOf(key, route)] = {t: tn, ok: !!ok, why: ok ? '' : String(why || 'failed').slice(0, 20)}; if (route) a[kOf(key, route)].route = route === 'p2p' ? 'p2p' : 'rd';
        const kept = {};
        Object.keys(a).filter((k) => live(a[k], tn)).sort((x, y) => a[y].t - a[x].t).slice(0, 400).forEach((k) => { kept[k] = a[k]; });
        try { store.put(K, kept); } catch (e) { /* not kept */ }
      },
    };
  }
  // per source (an add-on server, Dailymotion, ...): how often its links worked. -> {note(from, ok), rank(from)}
  // rank 0 = fine or not known yet, 1 = mostly fails (at least 3 failures and under a quarter good)
  function sourceHealth(store, now) {
    now = now || Date.now;
    const K = 'src_health', TTL = 14 * 86400000;
    const load = () => { try { const v = store.get(K, {}); return v && typeof v === 'object' ? v : {}; } catch (e) { return {}; } };
    return {
      note(from, ok) {
        if (!from) return;
        const a = load(), tn = now(), e = a[from] && tn - (a[from].t || 0) < TTL ? a[from] : {ok: 0, bad: 0};
        if (ok) e.ok = Math.min(50, e.ok + 1); else e.bad = Math.min(50, e.bad + 1);
        e.t = tn; a[from] = e;
        const kept = {};
        Object.keys(a).sort((x, y) => a[y].t - a[x].t).slice(0, 60).forEach((k) => { kept[k] = a[k]; });
        try { store.put(K, kept); } catch (e2) { /* not kept */ }
      },
      rank(from) {
        const e = from && load()[from];
        if (!e || now() - (e.t || 0) > TTL) return 0;
        return e.bad >= 3 && e.ok / (e.ok + e.bad) < 0.25 ? 1 : 0;
      },
    };
  }
  // 6.7.2: YouTube rows: the best 1-2 only unless the viewer opened the whole group. -> [rows, how many folded]
  function compactYt(rows, all, keep) {
    if (all) return [rows, 0];
    let n = 0, more = 0;
    const out = rows.filter((r) => { if (r.group !== 'yt' && !r.yt) return true; if (n < (keep || 2)) { n++; return true; } more++; return false; });
    return [out, more];
  }
  // 6.7.6: every list of links is grouped by source in one fixed order - Telegram, Real-Debrid, YouTube, every other
  // source (add-on servers, Internet Archive, then the rest as they came), Dailymotion always last
  // the owner's order (31/12): the app's own Telegram, Telemedia, Real-Debrid, torrents, then the rest (TorBox and
  // YouTube lead it); each shows its best 2
  const SRC_FIRST = ['tgsearch', 'telemedia', 'rd', 'torrent', 'torbox', 'yt'], SRC_MID = ['addons', 'nuvio', 'ia', 'freevid'], SRC_LAST = ['dm'], GROUP_TOP = 2;
  // the list group of one row: its source, but every YouTube video joins YouTube and every torrent that is not on a
  // debrid service joins "torrents" (a torrent found in Telegram or an add-on server too); an add-on's Real-Debrid
  // link (norm: r.rd) joins Real-Debrid
  function bucketOf(r) {
    const g = String((r && r.group) || '');
    if (g === 'rd' || g === 'torbox') return g;
    if (g === 'yt' || r.yt) return 'yt';
    if (r.rd === true && r.url && (g === 'addons' || g === 'nuvio')) return 'rd';
    if (r.status === 'torrent' || (r.hash && !r.url) || /^magnet:/i.test(String(r.url || ''))) return 'torrent';
    return g === 'tgsearch' && r.tm === true ? 'telemedia' : g;
  }
  // Telemedia (telemedia.js): the chats the viewer marked as Telemedia's (setting telemedia_chats), read through the app's
  // own Telegram. Their rows leave the Telegram group for one of their own; r.group stays, so every check is the same. Pure.
  const tmIds = (list) => new Set((Array.isArray(list) ? list : []).map((x) => String((x && x.id) || '')).filter(Boolean));
  function tmSplit(groups, ids) {
    const all = (groups && groups.tgsearch) || [], of = (r) => String((r.tg && r.tg.chat_id) || (r.tglink && r.tglink.chat_id) || r.tgchat || '');
    all.forEach((r) => { r.tm = ids.size > 0 && ids.has(of(r)); });
    if (!all.some((r) => r.tm)) return groups;
    const own = all.filter((r) => !r.tm), g = Object.assign({}, groups, {tgsearch: own, telemedia: all.filter((r) => r.tm)});
    if (!own.length) delete g.tgsearch;
    return g;
  }
  function sourceOrder(names) {
    const ns = Array.from(new Set((names || []).map(String)));
    const fixed = SRC_FIRST.concat(SRC_MID, SRC_LAST);
    return SRC_FIRST.filter((n) => ns.includes(n)).concat(SRC_MID.filter((n) => ns.includes(n)), ns.filter((n) => !fixed.includes(n)), SRC_LAST.filter((n) => ns.includes(n)));
  }
  // 6.7.6: a calm screen - each source shows its best links only (the first `keep` of its ranked rows); the rest of
  // that source waits behind its own "show N more" button. open = the groups the viewer opened (a Set or a list).
  // -> [{name, rows: the rows on the screen, total, more: how many wait, open}]
  function cutGroups(groups, open, keep) {
    keep = keep > 0 ? keep : GROUP_TOP;
    const has = (n) => !!open && (typeof open.has === 'function' ? open.has(n) : [].concat(open).includes(n));
    return (groups || []).map((g) => {
      const all = g.rows || [], total = all.length, isOpen = total > keep && has(g.name);
      const rows = isOpen || total <= keep ? all : all.slice(0, keep);
      return {name: g.name, rows, total, more: total - rows.length, open: isOpen};
    });
  }
  // ------------------------------------------------------------ 6.7.4: the next link inside the player
  // The player keeps its window and asks for the next link when the one it plays fails (an error, a stall, a stand-in
  // video). The contract between sources.js and player.js (o.links of player.open):
  //   next(why, {signal, onTry(n, of)}) -> Promise<null | {url, tg, mime, size, bitrate, release, embeddedHe, n, of}>
  //       why ('failed' | 'placeholder' | 'tiny' | '') is noted against the link that plays now; null = nothing left
  //   judge({duration}) -> '' | 'placeholder' | 'tiny'   what plays now is not the film (asked once the length is known)
  //   played({duration})                                 it really plays: remembered as a good link
  //   more() -> boolean                                  rows are left that only the list can start (Real-Debrid torrents)
  // linkChain is the part without a page: o = {first: the row that plays, rows: the candidates in order, used: links
  // tried before this one, max (5 links in all), resolve(row, signal) -> Promise<{...source} | {bad: why}>,
  // onBad(row, why)}. Every row is given at most once (no loops), a row is noted bad at most once, a cancelled
  // (aborted) check gives the row back.
  const CHAIN_MAX = 5;
  function linkChain(o) {
    o = o || {};
    const max = o.max || CHAIN_MAX, queue = [...new Set(o.rows || [])].filter((x) => x && x !== o.first), tried = new Set(), failed = new Set();
    let cur = o.first || null, n = Math.max(1, (Number(o.used) || 0) + 1), busy = false;
    if (cur) tried.add(cur);
    const left = () => queue.filter((x) => !tried.has(x)).length;
    // 7.0.3 (design_faststart F3): warm(k) resolves the next k rows ahead under the chain's own signal - it never sets
    // busy, shifts the queue or changes n / tried, so next() during a warm still finds its row; next() and take() reuse it
    const warms = new Map(); let wctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const resolveOf = (row, sig) => {
      const w = warms.get(row);
      if (w) {
        warms.delete(row);
        // V10 P6 (o.ahead): cold = nothing could be done ahead, it is resolved now; settle() = what its byte check said so far
        return w.then((r) => {
          if (r && r.cold) return resolveOf(row, sig);
          const x = r && r.settle ? r.settle() : null;
          return x ? (x.bad ? x : Object.assign({}, r, x)) : r;
        });
      }
      return Promise.resolve().then(() => (o.resolve ? o.resolve(row, sig) : {})).catch(() => ({bad: 'failed'}));
    };
    const bad = (row, why) => { if (!row || failed.has(row)) return; failed.add(row); if (o.onBad) { try { o.onBad(row, why); } catch (e) { /* not kept */ } } };
    return {
      n: () => n, of: () => Math.min(max, n + left()), current: () => cur, tried: () => tried,
      left: () => (n >= max ? 0 : left()),
      // 7.1: the rows still to come, in order (the start controller types its candidates from them)
      peek: () => (n >= max ? [] : queue.filter((x) => !tried.has(x)).slice(0, max - n)),
      fail(why) { bad(cur, why || 'failed'); },
      warm(k) {
        // RD start: nor an [RD+] one (o.noWarm): every press added two more torrents to the account and tripled the requests
        // never an RD / torrent row: resolving one adds a magnet at the debrid service (a download)
        const rows = (n >= max ? [] : queue.filter((x) => !tried.has(x)).slice(0, Math.max(0, Math.min(max - n, Number(k) || 1))))
          .filter((x) => x && x.status !== 'rd' && x.status !== 'torrent' && !x.hash && !(o.noWarm && o.noWarm(x)));
        if (o.ahead && wctl && wctl.signal.aborted) wctl = new AbortController();
        const go = o.ahead || o.resolve;
        rows.forEach((row) => { if (!warms.has(row)) warms.set(row, Promise.resolve().then(() => (go ? go(row, wctl && wctl.signal, true) : {})).catch(() => ({bad: 'failed'}))); });
        return rows.length;
      },
      warming: () => warms.size,
      // take(row): this row next, out of order (a click on a warmed row); awaits its warm; null = it failed / not here
      async take(row) {
        if (!row || tried.has(row) || n >= max || !queue.includes(row)) return null;
        tried.add(row); n++;
        const i = queue.indexOf(row); if (i >= 0) queue.splice(i, 1);
        const of = Math.min(max, n + left());
        const res = await resolveOf(row, wctl && wctl.signal);
        if (!res || res.bad) { bad(row, (res && res.bad) || 'failed'); return null; }
        cur = row;
        return Object.assign({}, res, {row, n, of});
      },
      // V10 U4: the viewer's own choice in the player's source strip. The film keeps playing while the row is resolved
      // and checked (own(row, signal), else the chain's resolve), so a dead choice costs nothing: {bad}. It does not
      // count as a try; the link that played goes first in the queue, so a choice that fails later leads back to it.
      // null = cancelled (an engine opened meanwhile is closed)
      async jump(row, sig, own) {
        if (!row || row === cur || (sig && sig.aborted)) return null;
        let res = own ? await Promise.resolve().then(() => own(row, sig)).catch(() => null) : null;
        if (!res && !(sig && sig.aborted)) res = await resolveOf(row, sig);
        if (sig && sig.aborted) { if (res && typeof res.close === 'function') { try { res.close(); } catch (e) { /* gone */ } } return null; }
        if (!res || res.bad || !(res.url || res.tg)) { const why = (res && res.bad) || 'failed'; tried.add(row); bad(row, why); return {bad: why}; }
        const old = cur;
        tried.add(row); failed.delete(row); cur = row;
        if (old && !failed.has(old) && (old.url || old.tg)) { tried.delete(old); const i = queue.indexOf(old); if (i >= 0) queue.splice(i, 1); queue.unshift(old); }
        return Object.assign({}, res, {row, n, of: Math.min(max, n + left())});
      },
      stopWarm() { warms.clear(); if (wctl) { try { wctl.abort(); } catch (e) { /* done */ } } },
      async next(why, opt) {
        opt = opt || {};
        if (busy) return null;
        busy = true;
        try {
          if (why) bad(cur, why);
          while (n < max && queue.length) {
            const row = queue.shift();
            if (tried.has(row)) continue;
            tried.add(row); n++;
            const of = Math.min(max, n + left());
            if (opt.onTry) { try { opt.onTry(n, of); } catch (e) { /* the player is gone */ } }
            let res = null;
            // a cancelled move does not wait for a check that is still on its way (it has its own timeout): the row
            // is back at once, so "next link" right after Cancel still finds it
            const sig = opt.signal;
            const work = resolveOf(row, sig);
            const gone = sig ? new Promise((done) => { if (sig.aborted) done(null); else sig.addEventListener('abort', () => done(null), {once: true}); }) : null;
            res = await (gone ? Promise.race([work, gone]) : work);
            if (opt.signal && opt.signal.aborted) { tried.delete(row); n--; queue.unshift(row); return null; }
            if (!res || res.bad) { bad(row, (res && res.bad) || 'failed'); continue; }
            cur = row;
            return Object.assign({}, res, {row, n, of});
          }
          return null;
        } finally { busy = false; }
      },
    };
  }
  // 7.0.2 (live check): the start controller's quiet check of a row that waits in the chain (o.links.scout). Only a
  // plain address is checked: a small ranged read (<= 128 KB), never a Telegram file, never a Real-Debrid / torrent row
  // (background checks never start anything there). -> 'ok' (bytes came) | 'bad' (the server said no) | 'timeout'
  // (anything else: CORS, slow, cancelled - a timeout never marks a row bad)
  async function scoutRow(row, opt, fetchFn) {
    opt = opt || {};
    const f = fetchFn || (typeof fetch === 'function' ? fetch : null);
    const url = String((row && row.url) || '');
    if (!f || !row || row.tg || !/^https?:\/\//i.test(url) || /\/resolve\//i.test(url) || row.rd || row.hash || /^(rd|torrent|external)$/.test(String(row.status || ''))) return 'timeout';
    const bytes = Math.max(4096, Math.min(131072, Number(opt.bytes) || 65536));
    const ac = typeof AbortController === 'function' ? new AbortController() : null;
    const sig = opt.signal;
    const stop = () => { if (ac) { try { ac.abort(); } catch (e) { /* done */ } } };
    if (sig) { if (sig.aborted) return 'timeout'; sig.addEventListener('abort', stop, {once: true}); }
    const tm = setTimeout(stop, Math.max(500, Number(opt.ms) || 3000));
    try {
      const r = await f(url, {headers: {Range: 'bytes=0-' + (bytes - 1)}, signal: ac ? ac.signal : undefined, credentials: 'omit', cache: 'no-store'});
      if (!r) return 'timeout';
      if (r.status >= 400 && r.status !== 416) { try { if (r.body && r.body.cancel) r.body.cancel(); } catch (e) { /* done */ } return 'bad'; }
      if (!r.ok || !r.body || !r.body.getReader) return r.ok ? 'ok' : 'timeout';
      const rd = r.body.getReader();
      const x = await rd.read();
      try { rd.cancel(); } catch (e) { /* done */ }
      return x && x.value && x.value.length ? 'ok' : 'timeout';
    } catch (e) {
      return 'timeout';
    } finally {
      clearTimeout(tm);
      if (sig) sig.removeEventListener('abort', stop);
    }
  }
  // what plays is far shorter than the film the list promised: an add-on's stand-in video that passed the check before
  // playing (no CORS there). o = {duration: seconds, runtime: minutes (0 = unknown), want: promised bytes, addon}
  function playedWhy(o) {
    o = o || {};
    const d = Number(o.duration) || 0, run = (Number(o.runtime) || 0) * 60, want = Number(o.want) || 0;
    if (!o.addon || !(d > 0) || !isFinite(d) || d >= 300) return '';
    if (run >= 1200 && d < run * 0.2) return 'placeholder';
    if (want > 200 * 1048576) return 'tiny';
    return '';
  }
  // 11.0.3: a source that did not run, as one line under the list: {text key, fix: where it is set up ('' = nothing to
  // set)}. tg_login is said by its own note above the list.
  const SKIP_FIX = {rd_no_token: '#/services/rd', rd_off: '#/services/rd', tb_no_key: '#/services/torbox', tb_off: '#/services/torbox', tb_auth: '#/services/torbox',
    yt_no_key: '#/services', none_added: '#/addons', addon_rest: '#/addons', tg_login: '#/tglogin', no_imdb: '#/services/tmdb', no_stream: '#/mysources', no_type: '', no_id: '', tb_error: '',
    flood: '', time_budget: '', no_access: '#/tglogin', tg_other_tab: '', tg_offline: '', tg_login_running: '', no_title: '', no_episode: ''};
  // 11.0.4: a skip a source reported itself (tgsearch rows.skipped, My sources skipped()): its reason as one key
  const skipWhy = (w) => { const x = String(w || 'error').replace(/^SKIP_/i, '').toLowerCase(); return /^flood/.test(x) ? 'flood' : x; };
  function skipInfo(sk) {
    const why = String((sk && sk.why) || '').toLowerCase(), known = Object.prototype.hasOwnProperty.call(SKIP_FIX, why);
    // a reason this list does not know keeps the source's own words (My sources skipText); My sources fix there
    const fix = SKIP_FIX[why] || (sk && sk.group === 'mysrc' ? '#/mysources' : sk && sk.group === 'nuvio' ? '#/addons' : '');
    return {key: 'src_skip_' + (known ? why : 'other'), fix, why, text: !known && sk && sk.text ? String(sk.text) : '', n: (sk && sk.n) || 1};
  }
  // rows.skipped of a source that ran: one entry per reason (with how many), into out.skipped
  let noneHinted = false;
  function noneHint(nAddons, hasRd, reset) {
    if (reset) { noneHinted = false; return false; }
    if (nAddons || hasRd || noneHinted) return false;
    noneHinted = true; return true;
  }
  function takeSkips(out, g, label, list) {
    if (!Array.isArray(list) || !list.length) return;
    out.skipped = out.skipped || [];
    const by = {};
    list.forEach((x) => {
      if (!x) return;
      const why = skipWhy(x.why), from = (g === 'mysrc' || g === 'nuvio') && x.from ? String(x.from) : label, k = from + '|' + why;
      if (by[k]) { by[k].n++; return; }
      by[k] = {group: g, from, why, text: x.text || '', n: 1, own: 1};
    });
    Object.keys(by).forEach((k) => {
      const e = by[k], old = out.skipped.find((s) => s.own && s.group === e.group && s.from === e.from && s.why === e.why);
      if (old) old.n = Math.max(old.n, e.n); else out.skipped.push(e);
    });
  }
  function skipLines(list) {
    const seen = new Set();
    return (list || []).filter((s) => s && s.why !== 'tg_login').filter((s) => { const k = s.group + '|' + s.from + '|' + s.why; return !seen.has(k) && (seen.add(k), true); })
      .map((s) => Object.assign({from: s.from || s.group || ''}, skipInfo(s)));
  }
  // 11.0.4: the words of a skip line (count when one source skipped the same reason several times)
  function skipText(x, tr) {
    const w = x.text || tr(x.key);
    return x.n > 1 ? w + ' (' + x.n + ')' : w;
  }
  // 11.9.0: norm / nameYears exported for src/qa/web/t_search119.js
  const pure = {tmIds, tmSplit, likeFacts, likeScore, likePick, sureOf, cineAfter: (v, a, b, n) => cineAfter(v, a, b, n), norm, nameYears, episodeMark, addonCaps, addonIds, mergeAddons, skipInfo, skipLines, takeSkips, skipText, skipWhy, noneHint, rankRows, audioOf, audioTier, ytItemWhy, ytOembedWhy, ytCheck, mysrcToRows, tierOf, hiddenCount, GROUP_CAP, ADDON_CAP: 40, SNIFF_V, dmId, embedOf, unplayable, HARD_WHY, probeOut, preOutcome, absEpisode, asianOf, episodeIds, nextInShow, cinemetaPick, linkChain, scoutRow, playedWhy, CHAIN_MAX, placeholderWhy, addonErrOf, preflightOutcome, firstLine, titleMatch, durSec, embedIsFilm, engineHere, judge, linkMemory, sourceHealth, compactYt, sourceOrder, bucketOf, cutGroups, GROUP_TOP, classRank, streamsOf, actionUrl, actionStream, taggedFirst, quality, sizeBytes, langs, sizeText, tags, ytId, parseStream, sortRows, recOf, needMbit, bestRows, onlyKinds, kindOf, releaseKey, dedup, filterRows, sniff, verdict, audioPlayable, streamId,
    addonBase, addonName, keyOf, epCode, clock, lastEpisodeOf, seCode, normTitle, searchForms, altNames, rowKey, frozenOrder, linkCache, workPool, rowPool, deadlineOf, TITLE_ONLY,
    LINK_OK_MS, LINK_FAIL_MS, dmPidOf, embSubs, heEmbedded, heFirst, heCardOk, heCardPick, heCardState, heCardParts, heCardWait, mkvSubs, putMark,
    listStep, nearKey, anchorAt, rowJumped, tapTooSoon, TAP_GUARD_MS, endFocus};
  if (typeof module === 'object' && module.exports) { module.exports = pure; return; }
  const TN = G.TN;
  if (!TN) return;

  // ------------------------------------------------------------ texts
  // 11.0.3: the link list - sources that did not run for this title, each with its reason and where it is set up
  TN.i18n.add({
    he: {src_tb: 'TorBox', src_tm: 'Telemedia', src_skip_n: 'מקורות שלא חיפשו (%s)', src_skip_fix: 'להגדרה',
      src_skip_rd_no_token: 'Real-Debrid לא מחובר', src_skip_rd_off: 'החיפוש ב-Real-Debrid כבוי', src_skip_tb_no_key: 'TorBox לא מחובר',
      src_skip_tb_off: 'TorBox כבוי', src_skip_tb_auth: 'TorBox דחה את המפתח', src_skip_tb_error: 'TorBox לא נטען', src_skip_yt_no_key: 'אין מפתח YouTube',
      src_skip_none_added: 'טיפ: הוסיפו תוספי Stremio (או Real-Debrid) לעוד קישורים', src_skip_tg_login: 'טלגרם לא מחובר', src_skip_no_imdb: 'לא נמצא מזהה IMDb לכותר הזה',
      src_skip_no_stream: 'התוסף לא נותן קישורי צפייה', src_skip_addon_rest: 'ההרחבה לא ענתה כמה פעמים ברצף, לכן דילגתי עליה לזמן קצר', src_skip_no_type: 'התוסף לא עונה על סוג הכותר הזה (סרט / סדרה)', src_skip_no_id: 'התוסף לא מכיר אף מזהה של הכותר הזה',
      src_skip_other: 'לא רץ לכותר הזה',
      src_skip_flood: 'טלגרם ביקש להמתין בין חיפושים', src_skip_time_budget: 'זמן החיפוש נגמר לפני השאילתה הזו', src_skip_no_access: 'אין גישה לערוץ', src_skip_tg_other_tab: 'טלגרם פתוח בלשונית אחרת', src_skip_tg_offline: 'אין חיבור לטלגרם', src_skip_tg_login_running: 'ההתחברות לטלגרם עוד רצה', src_skip_no_title: 'אין שם לכותר', src_skip_no_episode: 'אין מספר פרק'},
    en: {src_tb: 'TorBox', src_tm: 'Telemedia', src_skip_n: 'Sources that did not search (%s)', src_skip_fix: 'Set up',
      src_skip_rd_no_token: 'Real-Debrid is not connected', src_skip_rd_off: 'Real-Debrid search is off', src_skip_tb_no_key: 'TorBox is not connected',
      src_skip_tb_off: 'TorBox is off', src_skip_tb_auth: 'TorBox refused the key', src_skip_tb_error: 'TorBox did not load', src_skip_yt_no_key: 'No YouTube key',
      src_skip_none_added: 'Tip: add Stremio add-ons (or Real-Debrid) for more links', src_skip_tg_login: 'Telegram is not connected', src_skip_no_imdb: 'No IMDb id found for this title',
      src_skip_no_stream: 'The add-on gives no streams', src_skip_addon_rest: 'The add-on failed several times in a row, so it is skipped for a short while', src_skip_no_type: 'The add-on does not serve this kind of title (film / series)', src_skip_no_id: 'The add-on knows none of this title\'s ids',
      src_skip_other: 'Did not run for this title',
      src_skip_flood: 'Telegram asked to wait between searches', src_skip_time_budget: 'Search time ran out before this query', src_skip_no_access: 'No access to the chat', src_skip_tg_other_tab: 'Telegram is open in another tab', src_skip_tg_offline: 'Telegram is offline', src_skip_tg_login_running: 'Telegram sign-in is still running', src_skip_no_title: 'The title has no name', src_skip_no_episode: 'No episode number'},
    ru: {src_tb: 'TorBox', src_tm: 'Telemedia', src_skip_n: 'Источники, которые не искали (%s)', src_skip_fix: 'Настроить',
      src_skip_rd_no_token: 'Real-Debrid не подключён', src_skip_rd_off: 'Поиск в Real-Debrid выключен', src_skip_tb_no_key: 'TorBox не подключён',
      src_skip_tb_off: 'TorBox выключен', src_skip_tb_auth: 'TorBox отклонил ключ', src_skip_tb_error: 'TorBox не загрузился', src_skip_yt_no_key: 'Нет ключа YouTube',
      src_skip_none_added: 'Совет: добавьте дополнения Stremio (или Real-Debrid), чтобы найти больше ссылок', src_skip_tg_login: 'Telegram не подключён', src_skip_no_imdb: 'Для этого названия не найден IMDb id',
      src_skip_no_stream: 'Дополнение не даёт ссылок на просмотр', src_skip_addon_rest: 'Дополнение несколько раз подряд не ответило, поэтому ненадолго пропущено', src_skip_no_type: 'Дополнение не работает с этим типом (фильм / сериал)', src_skip_no_id: 'Дополнение не знает ни одного id этого названия',
      src_skip_other: 'Не запускался для этого названия',
      src_skip_flood: 'Telegram попросил подождать между поисками', src_skip_time_budget: 'Время поиска закончилось до этого запроса', src_skip_no_access: 'Нет доступа к чату', src_skip_tg_other_tab: 'Telegram открыт в другой вкладке', src_skip_tg_offline: 'Нет связи с Telegram', src_skip_tg_login_running: 'Вход в Telegram ещё идёт', src_skip_no_title: 'У названия нет имени', src_skip_no_episode: 'Нет номера эпизода'},
  });
  TN.i18n.add({
    he: {src_title: 'מקורות', src_play: '▶ נגן', src_find: 'מחפש מקורות...', src_none: 'לא נמצא מקור שאפשר לנגן בדפדפן.',
      src_fv: 'וידאו חופשי (PeerTube · Wikimedia)', src_tg: 'טלגרם', src_tgnote: 'טלגרם לא מחובר במכשיר הזה, לכן לא חיפשנו בערוצים, בקבוצות ובבוטים שלכם.', src_tgnote_btn: 'התחברות לטלגרם', src_rd: 'Real-Debrid', src_addons: 'שרתי תוספים', src_ia: 'Internet Archive', src_yt: 'YouTube', src_dm: 'Dailymotion', src_other: 'אחר',
      src_cached: 'מוכן', src_rdq: 'נבדק ב-RD', src_direct: 'ישיר', src_torrent: 'טורנט · דרך RD', src_external: 'אתר חיצוני',
      src_err: 'שגיאה', src_e_slow: 'לא ענה בזמן', src_e_net: 'אין תשובה מהרשת', src_e_bad: 'תשובה לא תקינה', src_settings: 'הגדרות מקורות', src_addon_url: 'כתובת manifest של תוסף Stremio', src_add: 'הוסף', src_remove: 'הסר',
      src_addon_bad: 'הכתובת לא תקינה (https בלבד)', src_resume: 'נקודת המשך: %s', src_start: 'התחל מההתחלה', src_start_s: 'מההתחלה', src_details: 'פרטים',
      src_loading: '%s מתוך %s מקורות ענו', src_ep: 'פרק %s', src_back: 'חזרה לרשימה',
      src_best: '▶ נגן את הטוב ביותר', src_test: 'בדוק קישורים', src_testing: 'בודק קישורים... %s/%s', src_ok: 'תקין', src_dead: 'לא עונה',
      src_rec: 'דירוג המלצה לפי הבדיקות', src_rec_top: 'מומלץ מאוד', src_rec_good: 'מומלץ', src_rec_fair: 'סביר', src_rec_low: 'פחות מומלץ',
      src_untest: 'אי אפשר לבדוק מהדפדפן', src_speed: '%s מגה-ביט', src_nocodec: 'קידוד שהדפדפן לא מנגן', src_hesub: 'כתוביות עברית בפנים (כנראה)', src_sb_p: 'כתוביות:', src_sb_multi: 'כמה שפות', src_sb_in: 'יש', src_sb_unk: 'שפה לא ידועה', src_sb_no: 'ללא כתוביות', src_sb_tip: 'כתוביות מובנות בקובץ: %s', src_sb_tip_no: 'ידוע שאין בקובץ כתוביות מובנות',
      // 11.10.0: a count as 'label: n' - the Russian noun after a number changes with it (21 названий, 22 оценок were wrong)
      src_dup: '+%s עותקים', src_hidden: 'קישורים שהוסתרו לפי ההגדרות: %s.', src_show_all: 'הצג הכול', src_need_rd: 'קישור טורנט מתנגן דרך Real-Debrid. התחברו כאן:',
      src_filters: 'סינון וסדר', src_minq: 'איכות מינימלית', src_any: 'הכול', src_hidecam: 'הסתר צילומי קולנוע (CAM)', src_al_multi: 'כמה שפות', src_al_none: 'שפה לא ידועה', src_al_file: 'שפת הסאונד - נקראה מהקובץ עצמו', src_al_name: 'שפת הסאונד - לפי שם הקובץ', src_al_guess: 'משוער: שפת המקור של הכותר', src_al_sub: 'כתוביות %s', src_lang: 'שפה מועדפת',
      src_lang_only: 'הצג רק את השפה המועדפת (כשהיא ידועה)', src_tgfirst: 'טלגרם ראשון ברשימה', src_auto: 'נגן אוטומטית את הקישור הטוב ביותר',
      src_rdc_check: 'בודק את הקישור ב-Real-Debrid…', src_rdc_slow: 'Real-Debrid איטי, מנסה שוב…', src_rdc_addon: 'Real-Debrid לא ענה, מנסה דרך התוסף…', src_rdc_nr: 'הקישור הזה לא מוכן ב-Real-Debrid', src_rdc_gone: 'הקישור הזה כבר לא קיים ב-Real-Debrid', src_rdc_noans: 'Real-Debrid לא עונה כרגע', src_rdc_acct: 'Real-Debrid דחה את הבקשה (קוד %s). בדקו את החשבון.', src_rdc_wait: 'להוריד ל-Real-Debrid ולחכות', src_rdc_again: 'לנסות שוב', src_next_try: 'הקישור לא עבד, מנסה את הבא...', src_notmdb: 'בלי מפתח TMDb החיפוש מוגבל (אין מזהה IMDb).',
      src_dur: 'משך %s', src_stop: 'עצור', src_subs: 'הגדרות כתוביות', src_rd_ready: 'הקישור מוכן. מנגן...',
      src_srcs: 'מקורות:', src_all: 'הכול', src_order: 'סדר', src_order_best: 'הטוב ביותר לחיבור שלי ראשון', src_order_src: 'לפי מקור',
      src_bestlist: 'כל המקורות · הטוב ביותר לחיבור הנוכחי ראשון', src_smooth: 'ינוגן חלק', src_net: 'החיבור עכשיו: %s מגה-ביט',
      src_autotest: 'בדוק אוטומטית את הקישורים המובילים בכל חיפוש',
      src_onlygood: 'הצג רק קישורים טובים (המוסתרים זמינים בלחיצה)', src_hidden_n: 'הצג מוסתרים (%s)', src_hidden_less: 'רק קישורים טובים', src_hidden_why: 'הוסתרו: %s',
      src_yt_more: 'הצג את כל YouTube (%s)', src_yt_less: 'YouTube: רק המובילים', src_ph_next: 'הקישור הוביל לסרטון חלופי של התוסף ולא לסרט. מנסה את הבא...', src_ph_none: 'הקישור הוביל לסרטון חלופי של התוסף ולא לסרט, ואין קישור טוב נוסף.',
      src_why_trailer: 'טריילר', src_why_sample: 'דוגמית', src_why_junk: 'תוכן נלווה', src_why_cam: 'צילום קולנוע', src_why_seeds: 'מעט מפיצים', src_why_year: 'שנה אחרת', src_why_episode: 'פרק אחר', src_why_pack: 'חבילת עונה',
      src_again: 'חפש שוב', src_p2p_st: 'טורנט · במכשיר הזה', src_p2p_ok: 'טורנט נבדק · %s מקורות', pl_st_p2p: 'טורנט: מתחבר לעמיתים (%s) - פתיחה איטית יותר',
      src_why_p2p_p2p_off: 'טורנט כבוי במכשיר', src_why_p2p_p2p_notice: 'יש לאשר את הודעת הטורנט', src_why_p2p_vpn_needed: 'נדרש VPN',
      src_why_p2p_engine_missing: 'אין מנוע טורנט במכשיר', src_why_p2p_failed: 'הטורנט לא התנגן', src_why_p2p_checking: 'בודק טורנט...', src_why_p2p_p2p_unchecked: 'טורנט לא נבדק',
      src_why_p2p_no_metadata: 'טורנט: אין מידע', src_why_p2p_no_peers: 'טורנט: אין עמיתים', src_why_p2p_seeds: 'טורנט: מעט מקורות',
      src_why_p2p_file_mismatch: 'טורנט: קובץ לא תואם', src_why_p2p_size_mismatch: 'טורנט: גודל לא תואם', src_why_p2p_pack: 'טורנט: חבילה בלי הפרק',
      src_why_p2p_pieces_missing: 'טורנט: חלקים חסרים', src_why_p2p_no_browser_peers: 'טורנט: אין עמיתים לדפדפן', src_why_p2p_engine_error: 'טורנט: שגיאת מנוע', src_why_p2p_no_space: 'אין מספיק מקום פנוי במכשיר לטורנט הזה', src_why_p2p_aborted: 'בוטל',
      src_dev_play: 'לנגן במכשיר הזה (טורנט)', src_dev_again: 'לנסות שוב', src_dev_more: 'אפשר גם לנגן את הטורנט ישירות במכשיר הזה, בלי חשבון:', src_dev_none: 'לא נמצאו עמיתים שהמכשיר הזה יכול להתחבר אליהם. חשבון Real-Debrid או TorBox מנגן גם טורנטים כאלה.',
      src_why_needrd: 'דורש Real-Debrid', src_why_notcached: 'לא מוכן ב-RD', src_why_failed: 'נכשל', src_why_placeholder: 'סרטון חלופי', src_why_tiny: 'קובץ זעיר', src_why_offtopic: 'לא בנושא', src_why_duration: 'אורך לא מתאים', src_why_rd_removed: 'הוסר ב-Real-Debrid', src_why_rd_gone: 'הקובץ כבר לא קיים', src_why_rd_notcached: 'לא מוכן ב-RD', src_why_rd_placeholder: 'סרטון חלופי',
      src_auto_in: 'מנגן את הקישור הטוב ביותר בעוד %s…', src_cancel: 'ביטול', src_continue: '▶ המשך %s', src_next_ep: '▶ הפרק הבא', src_like: 'מחפש לפרק הבא קישור זהה לזה שנוגן…', src_like_no: 'לא נמצא קישור דומה לפרק הבא. בחר קישור מהרשימה.',
      src_still: 'עוד %s מקורות מחפשים…', src_new: 'חדש', src_testing1: 'בודק…', src_errs_n: 'מקורות שלא ענו: %s', src_seeds: 'מפיצים',
      src_why_addon_key: 'מפתח לא תקין בתוסף', src_why_addon_expired: 'המנוי בשירות פג', src_why_addon_wait: 'עדיין לא מוכן בשירות', src_why_addon_error: 'התוסף החזיר שגיאה', src_ae_svc: 'שירות ה-Debrid', src_ae_addon: 'התוסף',
      src_no_addon_key: 'המפתח של %s בתוסף %s לא תקין. תקנו אותו בהגדרות התוסף ובחרו קישור אחר בינתיים.', src_no_addon_expired: 'המנוי של %s שמחובר לתוסף %s פג. חדשו אותו או בחרו קישור אחר.', src_no_addon_wait: 'הקובץ עדיין לא מוכן ב-%s (התוסף %s מוריד אותו). נסו שוב מאוחר יותר או בחרו קישור אחר.', src_no_addon_error: 'התוסף %s החזיר שגיאה במקום סרט. בחרו קישור אחר.',
      src_why_needdm: 'Dailymotion לא מאפשר ניגון כאן בלי Player ID עסקי', src_no_needdm: 'Dailymotion לא מאפשר לנגן את הסרטון הזה כאן בלי Player ID, שזמין רק ללקוחות העסקיים שלו. בחרו קישור אחר.',
      src_addons_page: 'הרחבות Nuvio ועוד', src_grp_more: 'עוד קישורים מ%s (%s)', src_torr: 'טורנטים', src_grp_less: 'הצג פחות',
      src_why_external: 'רק באתר חיצוני', src_why_format: 'פורמט שלא מתנגן במכשיר הזה', src_why_noplay: 'אין מה לנגן', src_mysrc: 'המקורות שלי', src_why_pref: 'לפי ההגדרות', src_why_cap: 'מעבר ל-40 בקבוצה', src_slow: 'מקור איטי – עלול להיעצר', src_tier_verified: 'מאומת', src_tier_pending: 'בבדיקה', src_rd_nr_t: 'הקובץ לא מוכן ב-Real-Debrid', src_rd_nr: 'הקובץ הזה עוד לא מוכן ב-Real-Debrid. להתחיל להוריד אותו?', src_rd_nr_ok: 'כן, להוריד', src_addons_full: 'אפשר עד %s תוספי Stremio – הסירו אחד כדי להוסיף.', src_why_private: 'סרטון פרטי או מוגבל',
      src_no_external: 'הקישור הזה קיים רק באתר חיצוני, ואי אפשר לנגן אותו בתוך האפליקציה. בחרו קישור אחר.',
      src_no_format: 'סוג הקובץ הזה לא מתנגן במכשיר הזה. בחרו קישור אחר.', src_no_noplay: 'בקישור הזה אין קובץ שאפשר לנגן. בחרו קישור אחר.',
      src_no_embed: 'הנגן לא נטען, ולכן הסרטון לא נפתח. בדקו את החיבור ונסו שוב.', src_engine: 'מתנגן בנגן התאימות',
      src_app_info: 'זמין ב-%s. הצפייה היא באפליקציה או באתר של השירות עצמו, ולא בתוך BN Stream בדפדפן.', src_app_only: 'זמין ב-%s'},
    en: {src_title: 'Sources', src_play: '▶ Play', src_find: 'Looking for sources...', src_none: 'No source that a browser can play was found.',
      src_fv: 'Free video (PeerTube · Wikimedia)', src_tg: 'Telegram', src_rd: 'Real-Debrid', src_tgnote: 'Telegram is not connected on this device, so your channels, groups and bots were not searched.', src_tgnote_btn: 'Sign in to Telegram', src_addons: 'Addon servers', src_ia: 'Internet Archive', src_yt: 'YouTube', src_dm: 'Dailymotion', src_other: 'Other',
      src_cached: 'Ready', src_rdq: 'Checked at RD', src_direct: 'Direct', src_torrent: 'Torrent · via RD', src_external: 'Other site',
      src_err: 'Error', src_e_slow: 'no answer in time', src_e_net: 'no answer from the network', src_e_bad: 'an answer that is not valid', src_settings: 'Source settings', src_addon_url: 'Stremio addon manifest URL', src_add: 'Add', src_remove: 'Remove',
      src_addon_bad: 'Not a valid address (https only)', src_resume: 'Resume point: %s', src_start: 'Start from the beginning', src_start_s: 'From start', src_details: 'Details',
      src_loading: '%s of %s sources answered', src_ep: 'Episode %s', src_back: 'Back to the list',
      src_best: '▶ Play the best one', src_test: 'Test links', src_testing: 'Testing links... %s/%s', src_ok: 'Works', src_dead: 'No answer',
      src_rec: 'Recommendation from the checks', src_rec_top: 'Highly recommended', src_rec_good: 'Recommended', src_rec_fair: 'Fair', src_rec_low: 'Less recommended',
      src_untest: 'Cannot be tested from a browser', src_speed: '%s Mbit', src_nocodec: 'A codec this browser does not play', src_hesub: 'Hebrew subtitles inside (probably)', src_sb_p: 'Subtitles:', src_sb_multi: 'several languages', src_sb_in: 'yes', src_sb_unk: 'language unknown', src_sb_no: 'No subtitles', src_sb_tip: 'Subtitles built into the file: %s', src_sb_tip_no: 'The file is known to have no built-in subtitles',
      // 11.10.0: a count as 'label: n' - the Russian noun after a number changes with it (21 названий, 22 оценок were wrong)
      src_dup: '+%s copies', src_hidden: 'Links hidden by the settings: %s.', src_show_all: 'Show all', src_need_rd: 'A torrent link plays through Real-Debrid. Sign in here:',
      src_filters: 'Filter and order', src_minq: 'Minimum quality', src_any: 'Any', src_hidecam: 'Hide cinema recordings (CAM)', src_al_multi: 'Several languages', src_al_none: 'Language unknown', src_al_file: 'Sound language - read from the file itself', src_al_name: 'Sound language - by the file name', src_al_guess: 'A guess: the original language of the title', src_al_sub: '%s subtitles', src_lang: 'Preferred language',
      src_lang_only: 'Show only the preferred language (when it is known)', src_tgfirst: 'Telegram first in the list', src_auto: 'Play the best link automatically',
      src_rdc_check: 'Checking the link at Real-Debrid…', src_rdc_slow: 'Real-Debrid is slow, trying again…', src_rdc_addon: 'Real-Debrid did not answer, trying through the add-on…', src_rdc_nr: 'This link is not ready at Real-Debrid', src_rdc_gone: 'This link no longer exists at Real-Debrid', src_rdc_noans: 'Real-Debrid is not answering right now', src_rdc_acct: 'Real-Debrid refused the request (code %s). Check the account.', src_rdc_wait: 'Download to Real-Debrid and wait', src_rdc_again: 'Try again', src_next_try: 'That link did not work, trying the next one...', src_notmdb: 'Without a TMDb key the search is limited (no IMDb id).',
      src_dur: 'Length %s', src_stop: 'Stop', src_subs: 'Subtitle settings', src_rd_ready: 'The link is ready. Playing...',
      src_srcs: 'Sources:', src_all: 'All', src_order: 'Order', src_order_best: 'Best for my connection first', src_order_src: 'By source',
      src_bestlist: 'All sources · best for this connection first', src_smooth: 'Plays smoothly', src_net: 'Connection now: %s Mbit',
      src_autotest: 'Test the top links by itself on every search',
      src_onlygood: 'Show only good links (the hidden ones are one click away)', src_hidden_n: 'Show hidden (%s)', src_hidden_less: 'Only good links', src_hidden_why: 'Hidden: %s',
      src_yt_more: 'Show all of YouTube (%s)', src_yt_less: 'YouTube: top ones only', src_ph_next: 'The link led to a stand-in video of the add-on, not the film. Trying the next one...', src_ph_none: 'The link led to a stand-in video of the add-on, not the film, and there is no other good link.',
      src_why_trailer: 'trailer', src_why_sample: 'sample', src_why_junk: 'extras', src_why_cam: 'cinema recording', src_why_seeds: 'few seeders', src_why_year: 'other year', src_why_episode: 'other episode', src_why_pack: 'season pack',
      src_again: 'Search again', src_p2p_st: 'Torrent · this device', src_p2p_ok: 'torrent checked · %s seeds', pl_st_p2p: 'Torrent: connecting to peers (%s) - slower start',
      src_why_p2p_p2p_off: 'torrents off on this device', src_why_p2p_p2p_notice: 'accept the torrent notice first', src_why_p2p_vpn_needed: 'VPN required',
      src_why_p2p_engine_missing: 'no torrent engine here', src_why_p2p_failed: 'torrent did not play', src_why_p2p_checking: 'checking torrent...', src_why_p2p_p2p_unchecked: 'torrent not checked',
      src_why_p2p_no_metadata: 'torrent: no metadata', src_why_p2p_no_peers: 'torrent: no peers', src_why_p2p_seeds: 'torrent: too few seeds',
      src_why_p2p_file_mismatch: 'torrent: file does not match', src_why_p2p_size_mismatch: 'torrent: size does not match', src_why_p2p_pack: 'torrent: pack without the episode',
      src_why_p2p_pieces_missing: 'torrent: pieces missing', src_why_p2p_no_browser_peers: 'torrent: no browser peers', src_why_p2p_engine_error: 'torrent: engine error', src_why_p2p_no_space: 'not enough free space on this device for this torrent', src_why_p2p_aborted: 'cancelled',
      src_dev_play: 'Play on this device (torrent)', src_dev_again: 'Try again', src_dev_more: 'The torrent can also play directly on this device, with no account:', src_dev_none: 'No peers this device can connect to were found. A Real-Debrid or TorBox account plays such torrents too.',
      src_why_needrd: 'needs Real-Debrid', src_why_notcached: 'not ready at RD', src_why_failed: 'failed', src_why_placeholder: 'stand-in video', src_why_tiny: 'tiny file', src_why_offtopic: 'off topic', src_why_duration: 'wrong length', src_why_rd_removed: 'removed by Real-Debrid', src_why_rd_gone: 'the file is gone', src_why_rd_notcached: 'not ready at RD', src_why_rd_placeholder: 'stand-in video',
      src_auto_in: 'Playing the best link in %s…', src_cancel: 'Cancel', src_continue: '▶ Continue %s', src_next_ep: '▶ Next episode', src_like: 'Looking for the same kind of link for the next episode…', src_like_no: 'No similar link for the next episode. Choose one from the list.',
      src_still: '%s sources still searching…', src_new: 'New', src_testing1: 'Testing…', src_errs_n: 'Sources that did not answer: %s', src_seeds: 'Seeders',
      src_why_addon_key: 'invalid key in the add-on', src_why_addon_expired: 'service subscription expired', src_why_addon_wait: 'not ready at the service yet', src_why_addon_error: 'the add-on answered with an error', src_ae_svc: 'the debrid service', src_ae_addon: 'the add-on',
      src_no_addon_key: 'The %s key in the %s add-on is invalid. Fix it in the add-on\'s settings, and choose another link meanwhile.', src_no_addon_expired: 'The %s subscription connected to the %s add-on has expired. Renew it or choose another link.', src_no_addon_wait: 'The file is not ready at %s yet (the %s add-on is downloading it). Try again later or choose another link.', src_no_addon_error: 'The %s add-on answered with an error instead of a film. Choose another link.',
      src_why_needdm: 'Dailymotion does not allow playing here without a business Player ID', src_no_needdm: 'Dailymotion does not let this video play here without a Player ID, which only its business customers can get. Choose another link.',
      src_addons_page: 'Nuvio extensions and more', src_grp_more: 'More %s links (%s)', src_torr: 'Torrents', src_grp_less: 'Show less',
      src_why_external: 'only on another site', src_why_format: 'a format this device cannot play', src_why_noplay: 'nothing to play', src_mysrc: 'My sources', src_why_pref: 'by your settings', src_why_cap: 'past 40 in the group', src_slow: 'Slow source - may stall', src_tier_verified: 'Verified', src_tier_pending: 'Checking', src_rd_nr_t: 'Not ready on Real-Debrid', src_rd_nr: 'This file is not ready on Real-Debrid. Start downloading it?', src_rd_nr_ok: 'Yes, download', src_addons_full: 'Up to %s Stremio add-ons - remove one to add another.', src_why_private: 'private or restricted video',
      src_no_external: 'This link exists only on another site and cannot be played inside the app. Choose another link.',
      src_no_format: 'This device cannot play this file type. Choose another link.', src_no_noplay: 'This link has no file that can be played. Choose another link.',
      src_no_embed: 'The player did not load, so the video did not open. Check the connection and try again.', src_engine: 'Plays in the compatibility player',
      src_app_info: 'Available on %s. It is watched in that service\'s own app or site, not inside BN Stream in a browser.', src_app_only: 'Available on %s'},
    ru: {src_title: 'Источники', src_play: '▶ Смотреть', src_find: 'Ищем источники...', src_none: 'Не найдено источника, который браузер может воспроизвести.',
      src_fv: 'Свободное видео (PeerTube · Wikimedia)', src_tg: 'Telegram', src_rd: 'Real-Debrid', src_tgnote: 'Telegram не подключён на этом устройстве, поэтому ваши каналы, группы и боты не просматривались.', src_tgnote_btn: 'Войти в Telegram', src_addons: 'Серверы дополнений', src_ia: 'Internet Archive', src_yt: 'YouTube', src_dm: 'Dailymotion', src_other: 'Другое',
      src_cached: 'Готово', src_rdq: 'Проверка в RD', src_direct: 'Напрямую', src_torrent: 'Торрент · через RD', src_external: 'Другой сайт',
      src_err: 'Ошибка', src_e_slow: 'нет ответа вовремя', src_e_net: 'сеть не отвечает', src_e_bad: 'неверный ответ', src_settings: 'Настройки источников', src_addon_url: 'Адрес manifest дополнения Stremio', src_add: 'Добавить', src_remove: 'Удалить',
      src_addon_bad: 'Неверный адрес (только https)', src_resume: 'Точка продолжения: %s', src_start: 'Начать сначала', src_start_s: 'С начала', src_details: 'Подробнее',
      src_loading: 'Ответили %s из %s источников', src_ep: 'Серия %s', src_back: 'Назад к списку',
      src_best: '▶ Включить лучший', src_test: 'Проверить ссылки', src_testing: 'Проверяем ссылки... %s/%s', src_ok: 'Работает', src_dead: 'Не отвечает',
      src_rec: 'Рейтинг по результатам проверок', src_rec_top: 'Очень рекомендуем', src_rec_good: 'Рекомендуем', src_rec_fair: 'Нормально', src_rec_low: 'Менее рекомендуем',
      src_untest: 'Из браузера проверить нельзя', src_speed: '%s Мбит', src_nocodec: 'Кодек, который браузер не играет', src_hesub: 'Внутри субтитры на иврите (вероятно)', src_sb_p: 'Субтитры:', src_sb_multi: 'несколько языков', src_sb_in: 'есть', src_sb_unk: 'язык неизвестен', src_sb_no: 'Без субтитров', src_sb_tip: 'Встроенные в файл субтитры: %s', src_sb_tip_no: 'Известно, что встроенных субтитров в файле нет',
      // 11.10.0: a count as 'label: n' - the Russian noun after a number changes with it (21 названий, 22 оценок were wrong)
      src_dup: '+%s копий', src_hidden: 'Ссылок скрыто настройками: %s.', src_show_all: 'Показать все', src_need_rd: 'Торрент-ссылка играет через Real-Debrid. Войдите здесь:',
      src_filters: 'Фильтр и порядок', src_minq: 'Минимальное качество', src_any: 'Любое', src_hidecam: 'Скрыть экранные копии (CAM)', src_al_multi: 'Несколько языков', src_al_none: 'Язык неизвестен', src_al_file: 'Язык звука - прочитан из файла', src_al_name: 'Язык звука - по имени файла', src_al_guess: 'Предположение: язык оригинала', src_al_sub: 'Субтитры: %s', src_lang: 'Предпочитаемый язык',
      src_lang_only: 'Показывать только предпочитаемый язык (когда он известен)', src_tgfirst: 'Telegram первым в списке', src_auto: 'Автоматически включать лучшую ссылку',
      src_rdc_check: 'Проверяем ссылку в Real-Debrid…', src_rdc_slow: 'Real-Debrid отвечает медленно, пробуем ещё раз…', src_rdc_addon: 'Real-Debrid не ответил, пробуем через дополнение…', src_rdc_nr: 'Эта ссылка не готова в Real-Debrid', src_rdc_gone: 'Этой ссылки больше нет в Real-Debrid', src_rdc_noans: 'Real-Debrid сейчас не отвечает', src_rdc_acct: 'Real-Debrid отклонил запрос (код %s). Проверьте аккаунт.', src_rdc_wait: 'Загрузить в Real-Debrid и подождать', src_rdc_again: 'Попробовать снова', src_next_try: 'Ссылка не сработала, пробуем следующую...', src_notmdb: 'Без ключа TMDb поиск ограничен (нет IMDb id).',
      src_dur: 'Длительность %s', src_stop: 'Стоп', src_subs: 'Настройки субтитров', src_rd_ready: 'Ссылка готова. Запускаем...',
      src_srcs: 'Источники:', src_all: 'Все', src_order: 'Порядок', src_order_best: 'Лучшее для моего соединения первым', src_order_src: 'По источникам',
      src_bestlist: 'Все источники · лучшее для этого соединения первым', src_smooth: 'Без остановок', src_net: 'Соединение сейчас: %s Мбит',
      src_autotest: 'Проверять лучшие ссылки при каждом поиске',
      src_onlygood: 'Показывать только хорошие ссылки (скрытые — одним нажатием)', src_hidden_n: 'Показать скрытые (%s)', src_hidden_less: 'Только хорошие ссылки', src_hidden_why: 'Скрыто: %s',
      src_yt_more: 'Показать весь YouTube (%s)', src_yt_less: 'YouTube: только лучшие', src_ph_next: 'Ссылка привела к видео-заглушке дополнения, а не к фильму. Пробуем следующую...', src_ph_none: 'Ссылка привела к видео-заглушке дополнения, а не к фильму, и другой хорошей ссылки нет.',
      src_why_trailer: 'трейлер', src_why_sample: 'отрывок', src_why_junk: 'доп. материалы', src_why_cam: 'запись из кинозала', src_why_seeds: 'мало сидов', src_why_year: 'другой год', src_why_episode: 'другая серия', src_why_pack: 'сезон целиком',
      // 11.10.0: a count as 'label: n' - the Russian noun after a number changes with it (21 названий, 22 оценок were wrong)
      src_again: 'Искать снова', src_p2p_st: 'Торрент · это устройство', src_p2p_ok: 'торрент проверен · сидов: %s', pl_st_p2p: 'Торрент: подключение к пирам (%s) - запуск медленнее',
      src_why_p2p_p2p_off: 'торренты выключены на устройстве', src_why_p2p_p2p_notice: 'сначала примите уведомление', src_why_p2p_vpn_needed: 'нужен VPN',
      src_why_p2p_engine_missing: 'нет торрент-движка', src_why_p2p_failed: 'торрент не запустился', src_why_p2p_checking: 'проверка торрента...', src_why_p2p_p2p_unchecked: 'торрент не проверен',
      src_why_p2p_no_metadata: 'торрент: нет метаданных', src_why_p2p_no_peers: 'торрент: нет пиров', src_why_p2p_seeds: 'торрент: мало сидов',
      src_why_p2p_file_mismatch: 'торрент: файл не совпадает', src_why_p2p_size_mismatch: 'торрент: размер не совпадает', src_why_p2p_pack: 'торрент: в паке нет серии',
      src_why_p2p_pieces_missing: 'торрент: нет частей', src_why_p2p_no_browser_peers: 'торрент: нет пиров для браузера', src_why_p2p_engine_error: 'торрент: ошибка движка', src_why_p2p_no_space: 'на устройстве мало места для этого торрента', src_why_p2p_aborted: 'отменено',
      src_dev_play: 'Играть на этом устройстве (торрент)', src_dev_again: 'Повторить', src_dev_more: 'Торрент можно играть и прямо на этом устройстве, без аккаунта:', src_dev_none: 'Не найдено пиров, доступных этому устройству. Аккаунт Real-Debrid или TorBox играет и такие торренты.',
      src_why_needrd: 'нужен Real-Debrid', src_why_notcached: 'не готово в RD', src_why_failed: 'не сработала', src_why_placeholder: 'заглушка', src_why_tiny: 'крошечный файл', src_why_offtopic: 'не по теме', src_why_duration: 'не та длина', src_why_rd_removed: 'удалено в Real-Debrid', src_why_rd_gone: 'файла больше нет', src_why_rd_notcached: 'не готово в RD', src_why_rd_placeholder: 'заглушка',
      src_auto_in: 'Лучшая ссылка включится через %s…', src_cancel: 'Отмена', src_continue: '▶ Продолжить %s', src_next_ep: '▶ Следующая серия', src_like: 'Ищу для следующей серии такую же ссылку…', src_like_no: 'Похожей ссылки для следующей серии нет. Выберите из списка.',
      src_still: 'Ещё ищут источников: %s…', src_new: 'Новое', src_testing1: 'Проверка…', src_errs_n: 'Источники без ответа: %s', src_seeds: 'Сиды',
      src_why_addon_key: 'неверный ключ в дополнении', src_why_addon_expired: 'подписка сервиса истекла', src_why_addon_wait: 'ещё не готово в сервисе', src_why_addon_error: 'дополнение вернуло ошибку', src_ae_svc: 'debrid-сервис', src_ae_addon: 'дополнение',
      src_no_addon_key: 'Ключ %s в дополнении %s неверный. Исправьте его в настройках дополнения, а пока выберите другую ссылку.', src_no_addon_expired: 'Подписка %s, подключённая к дополнению %s, истекла. Продлите её или выберите другую ссылку.', src_no_addon_wait: 'Файл ещё не готов в %s (дополнение %s его скачивает). Попробуйте позже или выберите другую ссылку.', src_no_addon_error: 'Дополнение %s вернуло ошибку вместо фильма. Выберите другую ссылку.',
      src_why_needdm: 'Dailymotion не разрешает воспроизведение здесь без бизнес-Player ID', src_no_needdm: 'Dailymotion не даёт воспроизвести это видео здесь без Player ID, который доступен только его бизнес-клиентам. Выберите другую ссылку.',
      src_addons_page: 'Расширения Nuvio и другое', src_grp_more: 'Ещё ссылки: %s (%s)', src_torr: 'Торренты', src_grp_less: 'Показать меньше',
      src_why_external: 'только на другом сайте', src_why_format: 'формат не воспроизводится на этом устройстве', src_why_noplay: 'нечего воспроизводить', src_mysrc: 'Мои источники', src_why_pref: 'по настройкам', src_why_cap: 'больше 40 в группе', src_slow: 'Медленный источник — может останавливаться', src_tier_verified: 'Проверено', src_tier_pending: 'Проверяется', src_rd_nr_t: 'Не готово в Real-Debrid', src_rd_nr: 'Этот файл ещё не готов в Real-Debrid. Начать его загрузку?', src_rd_nr_ok: 'Да, загрузить', src_addons_full: 'Можно до %s дополнений Stremio — удалите одно, чтобы добавить.', src_why_private: 'закрытое или ограниченное видео',
      src_no_external: 'Эта ссылка есть только на другом сайте, и внутри приложения её воспроизвести нельзя. Выберите другую ссылку.',
      src_no_format: 'Это устройство не воспроизводит такой тип файла. Выберите другую ссылку.', src_no_noplay: 'В этой ссылке нет файла, который можно воспроизвести. Выберите другую ссылку.',
      src_no_embed: 'Плеер не загрузился, поэтому видео не открылось. Проверьте соединение и попробуйте снова.', src_engine: 'Играет в плеере совместимости',
      src_app_info: 'Доступно в %s. Смотреть можно в приложении или на сайте самого сервиса, а не внутри BN Stream в браузере.', src_app_only: 'Доступно в %s'},
  });
  const t = TN.t, esc = TN.esc;
  const cfg = (k, d) => TN.settings.get('sources_' + k, d);
  const filters = () => ({minq: Number(cfg('minq', 0)) || 0, hideCam: cfg('hidecam', true) !== false, lang: cfg('lang', '') || TN.lang(),
    strictLang: cfg('langonly', false) === true, tgFirst: cfg('tgfirst', true) !== false, auto: cfg('auto', false) === true,
    order: cfg('order', 'best') === 'src' ? 'src' : 'best', onlyGood: cfg('onlygood', true) !== false, ytAll: cfg('ytall', false) === true, hidden: [].concat(cfg('hidden', []) || []).map(String), autoTest: cfg('autotest', true) !== false});

  // ------------------------------------------------------------ registry and addon servers
  const extra = new Map();                       // name -> fn(req, {signal}) -> rows
  function register(name, fn) { if (/^[a-z][a-z0-9_]*$/.test(name) && typeof fn === 'function') extra.set(name, fn); }
  // 7.0.3 (My sources hook 2): 40 add-ons, and a visible message past it (was a silent 12)
  const ADDON_CAP = 40;
  // 11.0.3: My sources' Stremio entries are searched too (one list, no add-on twice)
  // (next: an add-on switched off in the list, web/addons.js, stays in it and is not asked)
  const addonsAll = () => mergeAddons(TN.get('sources_addons', []) || [], TN.get('mysrc', []) || []).slice(0, ADDON_CAP);
  const addons = () => { const off = [].concat(TN.get('sources_addons_off', []) || []); return off.length ? addonsAll().filter((b) => off.indexOf(b) < 0) : addonsAll(); };
  // an add-on's manifest (what it answers, by which ids), kept a day; null when it cannot be read (it is asked as before)
  const MAN_MS = 86400000, manMem = new Map();
  async function addonManifest(base, signal) {
    if (G.TNAddons) return G.TNAddons.manifest(base, signal);
    const kept = manMem.get(base);
    if (kept && Date.now() - kept.at < MAN_MS) return kept.man;
    const store = TN.get('sources_addon_man', {}) || {}, s = store[base];
    if (s && Date.now() - s.at < MAN_MS) { manMem.set(base, s); return s.man; }
    let man = null;
    try {
      const r = await withTimeout(fetch(base + '/manifest.json', {signal, credentials: 'omit', referrerPolicy: 'no-referrer'}), 5000, signal);
      if (r.ok) {
        const j = await r.json();
        const slimRes = (j.resources || []).map((x) => (typeof x === 'string' ? x : x && {name: x.name, types: x.types, idPrefixes: x.idPrefixes})).filter(Boolean);
        man = {resources: slimRes, types: j.types, idPrefixes: j.idPrefixes};
      }
    } catch (e) { return null; }       // not kept: the next search asks again
    if (!man) return null;
    const v = {at: Date.now(), man};
    manMem.set(base, v); store[base] = v;
    const ks = Object.keys(store); if (ks.length > 60) ks.sort((a, b) => store[a].at - store[b].at).slice(0, ks.length - 60).forEach((k) => delete store[k]);
    TN.put('sources_addon_man', store);
    return man;
  }
  const skipErr = (c) => { const e = new Error(c); e.code = 'SKIP_' + String(c).toUpperCase(); return e; };
  function setAddons(list) {
    // (the callers build the new list from addons(), which leaves the switched-off ones out: they stay in the list)
    const off = [].concat(TN.get('sources_addons_off', []) || []);
    const all = [...new Set((list || []).concat(addonsAll().filter((b) => off.indexOf(b) >= 0)).map(addonBase).filter(Boolean))];
    if (all.length > ADDON_CAP && TN.toast) TN.toast(t('src_addons_full', ADDON_CAP), {kind: 'error'});
    TN.put('sources_addons', all.slice(0, ADDON_CAP));
    return all.length <= ADDON_CAP;
  }
  // the IMDb ids in order (the first with rows wins: S/E, then the absolute number); tmdb: / kitsu: ids side by side; the
  // rows of all of them, the same link once. A failure is thrown only when every id failed.
  async function addonRows(base, req, signal, ids0, fresh) {
    const ids = ids0 || episodeIds(req);
    if (!ids.length) return [];
    const imdb = ids.filter((x) => /^tt/.test(x)), other = ids.filter((x) => !/^tt/.test(x));
    let fails = 0, last = null;
    const one = (id) => addonRowsFor(base, id, req, signal, fresh).catch((e) => { fails++; last = e; return []; });
    const seq = async () => { for (const id of imdb) { const r = await one(id); if (r.length) return r; } return []; };
    const parts = await Promise.all([seq()].concat(other.map(one)));
    if (fails === ids.length && last) throw last;
    const seen = new Set(), out = [];
    [].concat.apply([], parts).forEach((r) => { const k = r.url || (r.hash ? r.hash + ':' + r.fileIdx : r.ext || r.label); if (!seen.has(k)) { seen.add(k); out.push(r); } });
    return out;
  }
  async function addonRowsFor(base, id, req, signal, fresh) {
    if (G.TNAddons) return streamsOf(await G.TNAddons.streams(base, req.type === 'tv' ? 'series' : 'movie', id, {signal, fresh})).map((s) => parseStream(s, addonName(base)));
    // 6.2.1: the fetch itself is dropped after 25 s (find()'s withTimeout only stops waiting for it); no AbortSignal.any
    // (older Safari)
    const ac = typeof AbortController === 'function' ? new AbortController() : null;
    const off = () => ac.abort();
    const to = ac ? setTimeout(off, 25000) : 0;
    if (ac && signal) { if (signal.aborted) ac.abort(); else signal.addEventListener('abort', off, {once: true}); }
    try {
      const r = await fetch(`${base}/stream/${req.type === 'tv' ? 'series' : 'movie'}/${encodeURIComponent(id)}.json`,
        {signal: ac ? ac.signal : signal, credentials: 'omit', referrerPolicy: 'no-referrer'});
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const j = await r.json();
      // 6.2.1: an add-on that answers streams as an object (not a list) gives no rows instead of a TypeError
      return streamsOf(j).map((s) => parseStream(s, addonName(base)));
    } finally { clearTimeout(to); if (ac && signal) signal.removeEventListener('abort', off); }
  }

  // ------------------------------------------------------------ request completion (imdb id, names, year)
  async function complete(req) {
    const q = Object.assign({type: 'movie'}, req);
    q.type = q.type === 'tv' || q.season != null ? 'tv' : 'movie';
    if (q.type === 'tv') { q.season = Number(q.season || 1); q.episode = Number(q.episode || 1); }
    const fast = lflag('findcache');             // V10 P9: a slow TMDb / Cinemeta does not hold the sources that need no id
    if (q.id && TN.hasTmdbKey() && (!q.imdb || !q.title || !q.year)) {
      try {
        const ask = TN.tmdb(`/${q.type}/${q.id}`, {append_to_response: 'external_ids'});
        const d = await (fast ? withTimeout(Promise.resolve(ask), 4000) : ask);
        q.imdb = q.imdb || (d.external_ids || {}).imdb_id || d.imdb_id || '';
        q.title = q.title || d.title || d.name || '';
        q.original = q.original || d.original_title || d.original_name || '';
        q.year = q.year || (d.release_date || d.first_air_date || '').slice(0, 4);
        q.poster = q.poster || TN.tmdbImg(d.poster_path);
        q.backdrop = q.backdrop || (d.backdrop_path ? TN.tmdbImg(d.backdrop_path, 'w1280') : '');
        q.plot = q.plot || d.overview || '';
        q.runtime = q.runtime || d.runtime || (d.episode_run_time || [])[0] || 0;
        q.show = q.type === 'tv' ? d : null;
        q.olang = q.olang || d.original_language || '';
      } catch (e) { /* the title stays as given */ }
    }
    // the original language (only a hint for the sound of a link that says nothing): asked beside the search
    if (q.id && !q.olang && TN.hasTmdbKey()) Promise.resolve().then(() => TN.tmdb(`/${q.type}/${q.id}`)).then((d) => { q.olang = (d && d.original_language) || ''; }).catch(() => {});
    // 11.0.1: no TMDB key: the title's names in he / en / ru / original, its year and IMDb id from the open index
    // (2.5 s at most) - Telegram files are named in any of these languages, the add-on servers need the IMDb id
    if (!TN.hasTmdbKey() && q.title && !(q.alts && q.alts.length)) {
      const got = await withTimeout(indexNames(q), 2500).catch(() => null);
      if (got && got.names && got.names.length) {
        q.alts = got.names.filter((x) => x !== q.title).slice(0, 6);
        q.year = q.year || (got.year ? String(got.year) : '');
        q.imdb = q.imdb || (got.ids && got.ids.imdb) || '';
      }
    }
    if (!q.imdb && q.title && typeof fetch === 'function') q.imdb = (await (fast ? cinemetaFast(q) : cinemetaImdb(q)).catch(() => '')) || '';
    if (q.type === 'tv') {
      const a = asianOf(q.show);
      q.asian = q.asian || a.asian; q.anime = q.anime || a.anime;
      if ((q.asian || q.anime) && !q.abs) q.abs = absEpisode(q.show, q.season, q.episode);
      // AI subtitles / skip intro hooks get the series keys
      if (q.id) { q.seriesKey = q.seriesKey || 'tv:' + q.id; q.seasonKey = 'tv:' + q.id + ':' + q.season; }
    }
    return q;
  }
  async function indexNames(q) {
    const MI = TN.provider ? await Promise.resolve(TN.provider('metaindex')).catch(() => null) : null;
    if (!MI || typeof MI.aliases !== 'function') return null;
    return MI.aliases({title: q.title, original: q.original, year: parseInt(q.year, 10) || 0, type: q.type, tmdb: q.id, imdb: q.imdb});
  }
  // no IMDb id from TMDb: Cinemeta's search by the English title, then the original one; exact name (and year) only
  async function cinemetaFast(q) {                 // both names at once, 3 s each; the order still decides
    const got = await Promise.all([...new Set([q.title, q.original])].filter(Boolean).map((n) => withTimeout(cinemetaImdb(q, [n]), 3000).catch(() => '')));
    return got.find(Boolean) || '';
  }
  async function cinemetaImdb(q, names) {
    const kind = q.type === 'tv' ? 'series' : 'movie';
    for (const name of names || [q.title, q.original]) {
      if (!name) continue;
      const r = await fetch(`https://v3-cinemeta.strem.io/catalog/${kind}/top/search=${encodeURIComponent(name)}.json`, {credentials: 'omit', referrerPolicy: 'no-referrer'});
      if (!r.ok) continue;
      const hit = cinemetaPick((await r.json()).metas, name, q.year);
      if (hit) return hit;
    }
    return '';
  }
  // V9 (4טז): another episode of the same season for the intro fingerprint (web/introwire.js): the plain https file
  // rows found for that episode, the one whose name shares the most words with the playing row (same release group)
  async function neighborSrc(q, r0, ep) {
    if (!q || ep == null || ep < 1) return null;
    const ctl = typeof AbortController === 'function' ? new AbortController() : null, tm = setTimeout(() => { if (ctl) ctl.abort(); }, 25000);
    try {
      const out = await find(Object.assign({}, q, {episode: ep}), {signal: ctl ? ctl.signal : undefined});
      const words = (x) => String((x && (x.label || x.name || x.title)) || '').toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 1 && !/^s\d+e\d+$/.test(w));
      const mine = words(r0);
      let best = null, bs = -1;
      Object.keys(out.groups || {}).forEach((g) => (out.groups[g] || []).forEach((r) => {
        if (!r || !/^https:\/\//.test(String(r.url || '')) || r.embed || /\.m3u8(\?|$)/i.test(r.url)) return;
        const sc = words(r).filter((w) => mine.indexOf(w) >= 0).length;
        if (sc > bs) { bs = sc; best = r; }
      }));
      return best ? {src: best.url, mime: best.mime || ''} : null;
    } catch (e) { return null; } finally { clearTimeout(tm); }
  }
  // 11.17.0 (owner: a small popup at the end of every episode, to play the next one): the next episode is found also
  // without a TMDb key, when TMDb did not answer, and for a file that was opened by itself (its name says SxxEyy)
  async function nextEpisode(req) {
    if (!req || req.type !== 'tv') return null;
    if (req.id && TN.hasTmdbKey() && /^\d+$/.test(String(req.id))) {
      const failed = {};
      const got = await nextTmdb(req, failed);
      if (got || !failed.on) return got;
    }
    return nextCine(req).catch(() => null);
  }
  // videos (Cinemeta: [{season, episode | number, released}]) -> the aired episode after season s, episode e
  function cineAfter(videos, s, e, now) {
    const at = now || Date.now();
    const list = (Array.isArray(videos) ? videos : []).map((v) => ({s: Number(v && v.season), e: Number(v && (v.episode != null ? v.episode : v.number)), d: Date.parse((v && (v.released || v.firstAired)) || '')}))
      .filter((v) => v.s > 0 && v.e > 0 && !(v.d > at)).sort((a, b) => a.s - b.s || a.e - b.e);
    const n = list.find((v) => v.s > s || (v.s === s && v.e > e));
    return n && (n.s === s ? n.e === e + 1 : n.s === s + 1 || !list.some((v) => v.s > s && v.s < n.s)) ? {season: n.s, episode: n.e} : null;
  }
  async function nextCine(req) {
    const s = Number(req.season), e = Number(req.episode);
    if (!(s > 0) || !(e > 0) || typeof fetch !== 'function') return null;
    const imdb = [req.imdb, req.id].map(String).find((x) => /^tt\d+$/.test(x)) || (req.title ? await cinemetaFast({type: 'tv', title: req.title, original: req.original, year: req.year}) : '');
    if (!imdb) return null;
    const r = await withTimeout(fetch('https://v3-cinemeta.strem.io/meta/series/' + imdb + '.json', {credentials: 'omit', referrerPolicy: 'no-referrer'}), 12000);
    if (!r.ok) return null;
    const m = (await r.json()).meta || {}, n = cineAfter(m.videos, s, e);
    if (!n) return null;
    const out = Object.assign({}, req, n, {imdb, resumeKey: ''});
    if (out.id && n.season !== s) out.seasonKey = 'tv:' + out.id + ':' + n.season;
    if (req.abs) { if (n.season === s) out.abs = Number(req.abs) + 1; else delete out.abs; }
    return out;
  }
  // an episode played as a file of its own (a pasted link, a debrid library file...): the series by the file's name
  async function nextOfFile(x) {
    x = x || {};
    for (const name of [x.release, x.title].map((n) => String(n || '')).filter(Boolean)) {
      const m = /^(.{2,}?)[\s._\-\[(]+s(\d{1,2})[\s._-]*e(\d{1,3})(?!\d)/i.exec(name.replace(/^\[[^\]]*\]\s*/, '')) || /^(.{2,}?)[\s._\-\[(]+(\d{1,2})x(\d{2,3})(?!\d)/i.exec(name);
      if (!m) continue;
      let title = m[1].replace(/[._]+/g, ' ').replace(/\s+/g, ' ').trim(), year = '';
      const y = /\s*[\[(]?((?:19|20)\d\d)[\])]?$/.exec(title);
      if (y && y.index > 0) { year = y[1]; title = title.slice(0, y.index).trim(); }
      if (title.replace(/[^0-9A-Za-z\u0590-\u05FF\u0400-\u04FF]/g, '').length < 2) continue;
      const base = {type: 'tv', title, season: Number(m[2]), episode: Number(m[3])};
      const flat = (n) => String(n || '').toLowerCase().normalize('NFKD').replace(/[^0-9a-z\u05D0-\u05EA\u0400-\u04FF]+/g, '');
      if (TN.hasTmdbKey()) {
        try {
          const got = await TN.tmdb('/search/tv', {query: title});
          const hit = ((got && got.results) || []).find((r) => [r.name, r.original_name].some((n) => flat(n) === flat(title)) && (!year || Math.abs(parseInt(r.first_air_date, 10) - Number(year)) <= 1));
          if (hit) return nextEpisode(Object.assign(base, {id: hit.id, title: hit.name || title, original: hit.original_name || '', year: String(hit.first_air_date || '').slice(0, 4), poster: hit.poster_path ? TN.tmdbImg(hit.poster_path) : ''}));
        } catch (e) { /* the open catalogue below */ }
      }
      const n = await nextCine(Object.assign(base, {year})).catch(() => null);
      if (n) return n;
    }
    return null;
  }
  async function nextTmdb(req, failed) {
    const s = Number(req.season), e = Number(req.episode);
    try {
      const season = await TN.tmdb(`/tv/${req.id}/season/${s}`);
      // 11.14.1 (owner): "If the video does not exist anywhere yet, there is no need for a search button." The next
      // episode (title page "Next episode", the player's Next button, card and countdown) is only one that has aired, by
      // the rule of the lists' not-aired mark (TN.air: the viewer's local day; an undated one after the show's last aired
      // episode); without TN.air the old test (the UTC day, no date = aired)
      const A = TN.air || null, list = season.episodes || [], today = new Date().toISOString().slice(0, 10);
      let marks = A ? A.episodes(list.map((x) => ({n: x.episode_number, date: x.air_date})), {season: s, last: req.show ? A.lastOf(req.show) : null}) : null;
      if (!Array.isArray(marks) || marks.length !== list.length) marks = null;     // (not the real TN.air: the old test)
      const eps = list.filter((x, i) => (marks ? !marks[i].off : !x.air_date || x.air_date <= today)).map((x) => x.episode_number);
      if (eps.includes(e + 1)) return Object.assign({}, req, {episode: e + 1, resumeKey: ''}, req.abs ? {abs: Number(req.abs) + 1} : {});
      const show = req.show || await TN.tmdb('/tv/' + req.id);
      const nx = Array.isArray(show.seasons) ? nextInShow(show, s, Math.max(e, eps.length ? Math.max.apply(null, eps) : e))
        : (show.number_of_seasons || 0) > s ? {season: s + 1, episode: 1} : null;
      if (nx && nx.season !== s) {
        // 11.14.1: a next season that has not aired yet (first day after today, or undated after the last aired one) is no next
        const ns = (Array.isArray(show.seasons) ? show.seasons : []).find((x) => x && x.season_number === nx.season) || {season_number: nx.season};
        if (marks && A.season(ns, {last: A.lastOf(show)}) === true) return null;
        const out = Object.assign({}, req, nx, {resumeKey: ''});
        if (req.abs) out.abs = absEpisode(show, nx.season, nx.episode) || Number(req.abs) + 1;
        if (req.id) out.seasonKey = 'tv:' + req.id + ':' + nx.season;
        return out;
      }
    } catch (er) { if (failed) failed.on = true; }
    return null;
  }

  // ------------------------------------------------------------ find: every group, progressively
  const groupLabel = (g) => t({_best: 'src_bestlist', torrent: 'src_torr', tgsearch: 'src_tg', telemedia: 'src_tm', rd: 'src_rd', torbox: 'src_tb', addons: 'src_addons', nuvio: 'nv_title', ia: 'src_ia', freevid: 'src_fv', yt: 'src_yt', dm: 'src_dm', mysrc: 'src_mysrc'}[g] || 'src_other');
  function withTimeout(p, ms, signal) {
    return new Promise((res, rej) => {
      if (signal && signal.aborted) { Promise.resolve(p).catch(() => {}); rej(new Error('aborted')); return; }   // 11.6.0: an abort before the call never fired its event: the wait ran its whole time
      const to = setTimeout(() => rej(new Error('timeout')), ms);
      if (signal) signal.addEventListener('abort', () => { clearTimeout(to); rej(new Error('aborted')); }, {once: true});
      p.then((v) => { clearTimeout(to); res(v); }, (e) => { clearTimeout(to); rej(e); });
    });
  }
  // 11.13.0: a network failure in the viewer's language: the list said "Error (timeout)", "(Failed to fetch)", an HTML
  // error page "(Unexpected token <...)" and a cancelled read "(20)" (a DOMException's numeric code)
  const safeMsg = (e) => {
    const c = e && e.code, m = String((e && e.message) || ''), nm = e && e.name;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return t('core_offline');
    if (c === 'timeout' || /^(timeout|aborted)$/i.test(m) || nm === 'AbortError' || nm === 'TimeoutError') return t('src_e_slow');
    if (nm === 'TypeError' && /fetch|network|load failed/i.test(m)) return t('src_e_net');
    if (nm === 'SyntaxError') return t('src_e_bad');
    return String((typeof c === 'string' && c) || m || 'error').replace(/[a-z][a-z0-9+.-]*:\/\/\S+/gi, '').slice(0, 80);
  };
  function norm(r, g, label) {
    const row = Object.assign({group: g, from: label}, r);
    // 6.7.2: a many-line title shows its first line (the file name); the rest stays for the checks
    if (/\n/.test(String(r.label || ''))) { row.full = String(r.label); row.label = firstLine(r.label); }
    row.lang = Array.isArray(r.lang) ? r.lang.join(',') : String(r.lang || '');
    row.quality = +r.quality || quality(String(r.quality || '') + ' ' + String(r.label || ''));
    // 6.7.5: a YouTube / Dailymotion address (as the link or as the page of the row) is a row of the embedded player
    const yid = ytId(r.url) || ytId(r.ext), did = yid ? '' : r.dm || dmId(r.ext) || dmId(r.url);
    if (yid) { row.yt = yid; row.url = ''; row.ext = ''; row.status = 'yt'; if (typeof r.size === 'string') { row.dur = r.size; row.size = 0; } }
    else if (did) { row.dm = did; row.url = ''; row.ext = ''; row.status = 'dm'; if (typeof r.size === 'string' && !/^\d+$/.test(r.size)) { row.dur = r.size; row.size = 0; } }
    else if (typeof r.size === 'string' && !/^\d+$/.test(r.size)) { row.dur = r.size; row.size = 0; }
    if (!row.dur && +r.secs > 0) row.dur = +r.secs;                  // 11.5.2: YouTube rows give the length in seconds (size 0)
    if (typeof row.dur === 'number') row.dur = row.dur > 0 ? clock(row.dur) : '';      // 11.9.0: seconds showed raw ("5423") in the size column / "Length" chip; durSec reads h:mm:ss back
    row.size = Number(row.size) || 0;
    row.status = row.status || (r.tg ? 'tg' : 'direct');
    if (r.tg) row.status = 'tg';
    if (!r.tg && !row.url && !row.hash && !row.yt && !row.dm && typeof row.open !== 'function' && row.kind !== 'app' && !row.badge) row.status = 'external';      // nothing this page can start
    return row;
  }
  // 6.7.1: TMDb alternative titles of a title (one request per title, kept a week) - more names to search with
  const ALT_MS = 7 * 86400000;
  function altCached(type, id) {                  // the kept names, or null when not kept (or too old)
    try { const all = TN.get('src_alts', {}) || {}; const e = all[(type === 'tv' ? 'tv' : 'movie') + ':' + id]; if (e && Date.now() - e.t < ALT_MS) return e.v || []; } catch (e) { /* none */ }
    return null;
  }
  async function altTitles(type, id) {
    if (!id || !TN.hasTmdbKey()) return [];
    const k = (type === 'tv' ? 'tv' : 'movie') + ':' + id;
    const c = altCached(type, id); if (c) return c;
    let v = [];
    try { v = altNames(await TN.tmdb(`/${type === 'tv' ? 'tv' : 'movie'}/${id}/alternative_titles`)); } catch (e) { return []; }
    try {
      const all = TN.get('src_alts', {}) || {};
      all[k] = {t: Date.now(), v};
      const keys = Object.keys(all).sort((a, b) => all[b].t - all[a].t).slice(0, 200);
      const kept = {}; keys.forEach((x) => { kept[x] = all[x]; });
      TN.put('src_alts', kept);
    } catch (e) { /* not kept */ }
    return v;
  }
  // 6.7.1: every source starts at once (the title-only ones before the request is completed); each one has a soft
  // deadline (shown as "still searching", the list does not wait) and a hard one (given up; the rows it already sent
  // through onPartial stay). out.pending = sources still searching, out.slow = past their soft deadline.
  // V10 P9 (flag findcache): a finished search is kept 30 minutes in this page (Back from the player, the next episode);
  // any settings / sources change, another set of sources or "search again" (o.fresh) asks anew
  const FOUND_MS = 1800000, FOUND_MAX = 12, found = new Map(), running = new Map();
  const lflag = (n) => { try { const ov = TN.get('link_v10_' + n, null); return G.TNLink ? !!G.TNLink.flag(n, ov) : ov === true; } catch (e) { return false; } };
  let foundHook = false;
  function foundKey(req) {
    if (!foundHook && TN.on) { foundHook = true; ['settings', 'sources', 'providers'].forEach((ev) => { try { TN.on(ev, (k) => { if (ev !== 'settings' || !/^(pl|player|vol|subs|ai|theme|ui)/.test(String((k && k.key) || k || ''))) found.clear(); }); } catch (e) { /* no events */ } }); }
    const tv = req.type === 'tv' || req.season != null, id = req.id || req.imdb || req.title;
    let tg = '';
    try { tg = G.TG && typeof G.TG.state === 'function' ? String(G.TG.state()) : ''; } catch (e) { tg = ''; }
    return id ? JSON.stringify([tv ? 'tv' : 'movie', id, tv ? Number(req.season || 1) : 0, tv ? Number(req.episode || 1) : 0, req.id ? '' : req.year || '',
      addons(), TN.get('rd_token', '') ? 1 : 0, TN.hasTmdbKey() ? 1 : 0, TN.lang ? TN.lang() : '', tg]) : '';
  }
  async function find(req, o) {
    o = o || {};
    const key = lflag('findcache') || lflag('nextready') ? foundKey(req) : '';
    if (!key) return findNow(req, o);
    const tell = (x) => { if (o.onRows) try { o.onRows(x); } catch (e) { /* drawing is not the search's problem */ } };
    const hit = o.fresh ? null : found.get(key);
    if (hit && Date.now() - hit.at < (hit.out.errors.length ? 300000 : FOUND_MS)) {
      Object.keys(hit.out.groups).forEach((g) => hit.out.groups[g].forEach((r) => { r.testing = false; r.el = null; }));
      const out = Object.assign({}, hit.out, {cached: true, errors: hit.out.errors.slice(), slow: []});
      out.parts = Object.assign({}, hit.out.parts);
      tell(out);
      follow(out, o, (x) => { hit.out.groups = x.groups; hit.out.parts = x.parts; tell(x); }).catch(() => null);
      return out;
    }
    // a search made ahead for the next episode is joined, not repeated
    const run = o.fresh ? null : running.get(key);
    if (run && !o.ahead) {
      run.joined = true;
      const sub = (x) => { if (!(o.signal && o.signal.aborted)) tell(x); };
      run.subs.add(sub);
      if (run.last) sub(run.last);
      const gone = new Promise((res) => { if (o.signal) { if (o.signal.aborted) res(null); else o.signal.addEventListener('abort', () => res(null), {once: true}); } });
      const out = await Promise.race([run.p, gone]);
      run.subs.delete(sub);
      if (out) follow(out, o, tell).catch(() => null);
      return out || run.last || {req, groups: {}, errors: [], total: 0, done: 0, pending: 0, slow: [], parts: {}};
    }
    const me = {subs: new Set(), last: null, joined: false, p: null};
    me.p = findNow(req, Object.assign({}, o, {onRows: (x) => { me.last = x; tell(x); me.subs.forEach((f) => f(x)); }}));
    if (o.ahead) { running.set(key, me); o.ahead(me); }
    try {
      const out = await me.p;
      // an answer with rows is kept; 5 minutes only when a source failed
      if (!(o.signal && o.signal.aborted) && Object.keys(out.groups).some((g) => out.groups[g].length)) {
        const k = foundKey(req);                   // (Telegram may have connected meanwhile)
        found.delete(k); found.set(k, {at: Date.now(), out});
        if (found.size > FOUND_MAX) found.delete(found.keys().next().value);
      }
      return out;
    } finally { if (running.get(key) === me) running.delete(key); }
  }
  // V10 P9 (flag nextready): the next episode while this one plays: its search, then the best link made ready - the one
  // like the link that plays (source, quality, sound) when it is among the first. -> stop(), called when the player closes
  const aheadRow = (rows, like) => {
    const ok = rows.filter((r) => playable(r) && !r.yt && !r.dm && !r.dead && !(r.probe && r.probe.ok === false) && rdAuto(r));
    if (like) { const m = likePick(ok, likeFacts(like), {late: true}); if (m.go) return m.go; }
    return (like && ok.slice(0, 8).find((r) => r.from === like.from && r.quality === like.quality && audioTier(r) === audioTier(like))) || ok[0] || null;
  };
  const nextRows = new Map();                      // keyOf -> {r, q, rows} of the prepared next episode
  function ahead(n, like) {
    const ctl = new AbortController();
    let run = null;
    (async () => {
      try { if (navigator.connection && navigator.connection.saveData) return; } catch (e) { /* unknown */ }
      if (TN.get('rd_token', '') && TN.load) await Promise.resolve(TN.load('rdv')).catch(() => null);
      const out = await find(n, {signal: ctl.signal, ahead: (x) => { run = x; }});
      if (ctl.signal.aborted || (run && run.joined)) return;
      const rows = [].concat(...arrange(out, false).groups.map((g) => g.rows)), r = aheadRow(rows, like);
      if (!r || r.tg) return;                      // a Telegram file needs no address, and a test would share the film's line
      if (!(G.TNRdv && G.TNRdv.rdFlagged(r) && G.TNRdv.hashOf(r))) { if (!r.probe && r.url) { const p = await testRow(r, ctl.signal).catch(() => null); if (p && p.ok != null) r.probe = p; } } else await prepare(r, out.req, ctl.signal);
      if (ctl.signal.aborted || readyOf(r, out.req).state !== 'ready') return;
      noteReady(out.req, r);
      nextRows.clear(); nextRows.set(keyOf(out.req), {r, q: out.req, rows});
    })().catch(() => null);
    // (a moment later: the "next" press closes the player too, and its list joins the search)
    return () => setTimeout(() => { if (!(run && run.joined)) ctl.abort(); }, 1500);
  }
  // the "next episode" press: the prepared link plays at once, else the list opens as before
  // like (11.19.0) = the row that just played (its facts): the list opens and plays the link most like it by itself
  let nextLike = null;                             // {key: likeKey(next request), row(): the link that plays}
  const likeKey = (n) => [keyOf(n), n && n.title, n && n.season, n && n.episode].join('|');
  function nextFor(q, row) {
    return async () => { const n = await nextEpisode(q); if (n) nextLike = {key: likeKey(n), row}; return n; };
  }
  function openNext(n, seen) {
    if (n && typeof n.drvOpen === 'function') return n.drvOpen();      // V10 DRIVES: the next file of an open drive folder
    // 11.19.0: an episode opened from a Telegram channel: its next file there (tgsearch.js chose the most alike) plays at once
    if (n && n.tgRow && typeof n.open === 'function') return n.open();
    const k = keyOf(n), x = nextRows.get(k);
    nextRows.delete(k);
    let like = null;
    if (nextLike && nextLike.key === likeKey(n)) {
      const r = nextLike.row();
      // (a link that was never tested: what the player read of the file says which subtitles / sound are inside)
      if (r && !r.yt && !r.dm) like = likeFacts(seen && seen.sniff && !(r.probe && r.probe.sniff) ? Object.assign({}, r, {probe: {sniff: seen.sniff}}) : r);
    }
    nextLike = null;
    if (x && lflag('nextready') && readyOf(x.r, x.q).state === 'ready' && (!like || likeScore(x.r, like).ok !== false)) return play(x.r, Object.assign({}, n, x.q), {rows: x.rows});
    return pick(n, like ? {like} : undefined);
  }
  // V10 POOL: files the background sweep (every Telegram source, late bots) finds after the list is complete join the open
  // list. Rows already there stay the same objects (their tests, the focus)
  const lateKey = (r) => (r.tg ? 'tg:' + r.tg.chat_id + ':' + r.tg.msg_id : rowKey(r));
  function addLate(out, id, g, label, rows) {
    const have = new Set((out.groups[g] || []).map(lateKey));
    const add = (rows || []).map((r) => norm(r, g, label)).filter((r) => !have.has(lateKey(r)));
    if (!add.length) return false;
    out.parts[id] = {g, rows: ((out.parts[id] && out.parts[id].rows) || []).concat(add)};
    out.groups = Object.assign({}, out.groups, {[g]: (out.groups[g] || []).concat(add)});
    return true;
  }
  // a list that was kept or searched ahead: Telegram is asked again in the background (its own answer is kept too), so
  // what was archived since is searched, and what it finds joins the list
  async function follow(out, o, tell) {
    if (!o.onRows || (o.signal && o.signal.aborted)) return;
    const p = (await TN.providers('source').catch(() => [])).find((x) => x.name === 'tgsearch' && x.sources);
    if (!p) return;
    const late = (rows) => { if (rows && !(o.signal && o.signal.aborted) && addLate(out, 'tgsearch#late', 'tgsearch', p.label || p.name, rows)) tell(out); };
    late(await p.sources(out.req, {signal: o.signal, onLate: late}));
  }
  async function findNow(req, o) {
    const signal = o && o.signal, onRows = o && o.onRows;
    const out = {req: Object.assign({type: req.type === 'tv' || req.season != null ? 'tv' : 'movie'}, req), groups: {}, errors: [], total: 0, done: 0, pending: 0, slow: [], parts: {}};
    const tell = () => { if (onRows) try { onRows(out); } catch (e) { /* drawing is not the search's problem */ } };
    const regroup = () => {
      const gs = {};
      for (const id of Object.keys(out.parts)) { const p = out.parts[id]; gs[p.g] = (gs[p.g] || []).concat(p.rows); }
      out.groups = gs;
    };
    const runs = [];
    let seq = 0;
    const start = (g, label, fn) => {
      const id = g + '#' + (seq++);
      out.total++; out.pending++; (out.live = out.live || []).push(label);
      const dl = deadlineOf(g);
      let finished = false, skippedRun = false;
      const put = (rows) => {
        if (finished || (signal && signal.aborted)) return;
        out.parts[id] = {g, rows: (rows || []).map((r) => norm(r, g, label))};
        regroup(); tell();
      };
      const late = (rows) => {
        if (!rows || (signal && signal.aborted)) return;
        if (!finished) put(rows); else if (addLate(out, id, g, label, rows)) tell();
      };
      const softT = setTimeout(() => { if (!finished) { out.slow.push(label); tell(); } }, dl.soft);
      const p = (async () => {
        try {
          const rows = (await withTimeout(Promise.resolve().then(() => fn(put, late)), dl.hard, signal)) || [];
          put(rows);
          takeSkips(out, g, label, rows.skipped);   // 11.0.4: what the source itself could not ask, with its reason
          // 6.5.1: Telegram MKV / AVI rows listed: the playback engine script loads now, not after the first failure
          if (g === 'tgsearch' && rows.some((r) => /\.(mkv|avi|ts)\b/i.test(String((r && (r.name || r.label || r.title)) || '')))) {
            try { if (TN && TN.provider) Promise.resolve(TN.provider('compat')).then((cp) => { if (cp && cp.warm) cp.warm(); }, () => {}); } catch (e) { /* no engine here */ }
          }
        } catch (e) {
          // a hard deadline keeps what the source already sent; only a source with nothing is a failure
          // 11.0.1: Telegram not connected here is said plainly above the list (with the sign-in), not as a failure
          if (e && e.code === 'TG_NO_LOGIN') { skippedRun = true; out.tgLogin = true; (out.skipped = out.skipped || []).push({group: g, from: label, why: 'tg_login'}); }
          else if (e && /^SKIP_/.test(String(e.code || ''))) {
            skippedRun = !(out.parts[id] && out.parts[id].rows.length);
            if (Array.isArray(e.skipped) && e.skipped.length) takeSkips(out, g, label, e.skipped);
            else (out.skipped = out.skipped || []).push({group: g, from: label, why: skipWhy(e.code)});
          }
          else if (!(signal && signal.aborted) && !(out.parts[id] && out.parts[id].rows.length)) out.errors.push({group: g, from: label, msg: safeMsg(e)});
        }
        finished = true;
        clearTimeout(softT);
        const si = out.slow.indexOf(label); if (si >= 0) out.slow.splice(si, 1);
        // 11.0.4: a source that did not run is not progress: it leaves the total and is counted apart
        if (skippedRun) { out.total--; out.skippedN = (out.skippedN || 0) + 1; } else out.done++;
        out.pending--; out.live.splice(out.live.indexOf(label), 1);
        tell();
      })();
      runs.push(p);
    };
    // the title-only sources: now, with the title as given
    const onP = (n) => !(TN.providerOn && TN.providerOn(n) === false);
    const early = new Set();
    if (out.req.title) {
      const q0 = out.req;
      // 11.5.2: a source switched off in Library takes no part here either (its own text says so)
      if (q0.type === 'movie' && onP('archive')) { start('ia', 'Internet Archive', () => iaRows(q0)); early.add('ia'); }   // an episode waits for the names
      if (onP('dailymotion')) { start('dm', 'Dailymotion', () => dmRows(q0, signal)); early.add('dm'); }
    }
    // 11.0.4: the other names are asked at the same time as complete() (when the id is already known) and waited for
    // only inside the same 1.5 s from the start of the search, never 1.5 s more after it; the search's signal ends it
    const t0 = Date.now(), rtype = req.type === 'tv' || req.season != null ? 'tv' : 'movie';
    const apEarly = req.id && !req.alts && !altCached(rtype, req.id) ? altTitles(rtype, req.id).catch(() => []) : null;
    const [q, provs] = await Promise.all([complete(req), TN.providers('source').catch(() => [])]);
    if (q.id && !q.alts) {
      q.alts = altCached(q.type, q.id);
      if (!q.alts) {
        const ap = apEarly && String(q.id) === String(req.id) ? apEarly : altTitles(q.type, q.id).catch(() => []);
        const left = 1500 - (Date.now() - t0);
        q.alts = left > 0 ? ((await withTimeout(ap, left, signal).catch(() => null)) || []) : [];   // too late: kept for the next search
      }
    }
    q.forms = searchForms(q);
    out.req = q;
    // 11.5.2: My sources is asked once, below (its provider is a 'source' too: asked here as well, every row came twice)
    let mysrcP = null;
    for (const p of provs) { if (p.name === 'mysrc') { mysrcP = p; continue; } if (p.sources) start(p.name, p.label || p.name, (onPartial, onLate) => p.sources(q, {signal, onPartial, onLate})); }
    // 11.0.2: a source that cannot run for this title is said with its reason, never dropped silently
    out.skipped = out.skipped || [];
    const skip = (g, from, why) => { out.skipped.push({group: g, from, why}); };
    // 11.0.3: every add-on is asked by every id kind its manifest accepts (IMDb, tmdb:, kitsu:), only for the types it
    // serves; no IMDb id yet: the open index / Cinemeta are asked once (5 s) before an IMDb-only add-on is skipped
    const abl = addons();
    let imdbP = null;
    const imdbOnce = () => imdbP || (imdbP = q.imdb ? Promise.resolve(q.imdb) : withTimeout((async () => {
      const got = await withTimeout(indexNames(q), 2500).catch(() => null);
      return (got && got.ids && got.ids.imdb) || (typeof fetch === 'function' ? await cinemetaFast(q).catch(() => '') : '');
    })(), 5000, signal).catch(() => '').then((id) => { if (id && !q.imdb) q.imdb = id; return q.imdb || ''; }));
    abl.forEach((b) => start('addons', addonName(b), async () => {
      const cap = addonCaps(await addonManifest(b, signal), q.type);
      if (!cap.ok) throw skipErr(cap.why);
      if (!q.imdb && (!cap.prefixes || cap.prefixes.some((p) => /^tt/.test(p)))) await imdbOnce();
      const ids = addonIds(q, cap.prefixes);
      if (!ids.length) throw skipErr(q.imdb ? 'no_id' : 'no_imdb');
      return addonRows(b, q, signal, ids, o.fresh);
    }));
    // 11.0.4: no add-ons is a hint, not a failure: only when there is no Real-Debrid either, once per page
    if (noneHint(abl.length, !!TN.get('rd_token', ''))) skip('addons', 'Stremio', 'none_added');
    // 11.0.3: TorBox's own search (the owner's account; its key in a header) - said with its reason when it is off
    if (TN.get('tb_token', '')) {
      start('torbox', 'TorBox', async () => {
        if (!G.TNTorBox) await Promise.resolve(TN.loadScript('torbox.js')).catch(() => null);
        const B = G.TNTorBox;
        if (!B || typeof B.search !== 'function') throw skipErr('tb_error');
        if (!q.imdb) await imdbOnce();
        return B.search(q, {signal});
      });
    } else skip('torbox', 'TorBox', 'tb_no_key');
    // 7.0.3 (My sources hook 3): direct links from the owner's own sources (their index, Jellyfin / Emby) for this title
    // 11.5.2: through the provider's own source search (own index, Jellyfin / Emby / Plex, Google Drive, drives), else the older title search
    // 11.6.0: My sources switched off (Library / Edit sources) takes no part here either: mysrcRows asked it anyway
    if (q.title && TN.provider && onP('mysrc')) start('mysrc', (mysrcP && mysrcP.label) || 'My sources', mysrcP && mysrcP.sources ? (onPartial, onLate) => mysrcP.sources(q, {signal, onPartial, onLate}) : () => mysrcRows(q, signal));
    if (q.title && !early.has('ia') && onP('archive')) start('ia', 'Internet Archive', () => iaRows(q));
    if (q.title && !early.has('dm') && onP('dailymotion')) start('dm', 'Dailymotion', () => dmRows(q, signal));
    for (const [n, fn] of extra) start(n, n, (onPartial) => fn(q, {signal, onPartial}));
    tell();
    await Promise.all(runs);
    return out;
  }
  // every row in the order of the screen: groups in order, filtered, sorted, the same release once
  function arrange(out, showAll) {
    const f = filters();
    // 6.7.6: one fixed order of the sources, whatever the settings say (sourceOrder)
    const have = tmSplit(out.groups, tmIds(TN.settings.get('telemedia_chats', [])));
    const gs = sourceOrder(Object.keys(have));
    const kinds = gs.map((g) => ({name: g, n: have[g].length})).filter((k) => k.n);
    let all = [], hidden = 0;
    netBps = liveNet;                              // 6.1.3: the speed measured for this search only (0 = not yet / unknown)
    runtimeSec = (Number(out.req && out.req.runtime) || 0) * 60;
    const off = new Set(f.hidden.filter((g) => kinds.some((k) => k.name === g)));
    const use = off.size >= kinds.length ? gs : gs.filter((g) => !off.has(g));     // hiding all = showing all
    // 6.7.2: "only good links" - each row says why it is not good (shown with "show hidden"); the reasons are counted
    const why = {}, rdOn = rdConnected(), env = devEnv();
    let gone = [];                                 // 7.0.3: every hidden row once, with its first reason
    const device = (x) => unplayable(x, env);
    // like Kodi Finder.only_good: when every row would go, the list stays as it was (the reasons still show per row)
    let loose = false, cant = 0;                   // cant = rows shown (by "show hidden") that nothing here can play
    const keepGood = (raw) => {
      const kept = showAll ? raw : filterRows(raw, f);
      if (!showAll && kept.length < raw.length) raw.forEach((r) => { if (!kept.includes(r)) { r.tier = 'rejected'; gone.push({r, w: 'pref'}); } });
      return kept.filter((r) => {
        const k = rowKey(r);
        r.verified = mem.good(k); r.sick = health.rank(r.from);
        r.why = judge(r, out.req, {rdOn, p2pOn: TN.get('torrent_p2p', false) === true, bad: (x) => mem.bad(rowKey(x)), device});
        r.sure = sureOf(r, out.req);                  // 11.18.1: the owner's conditions (TNLinkList.ownerFirst)
        // 6.7.5: a link nothing here can play is hidden whatever the "only good links" setting says
        const hard = r.why.some((w) => HARD_WHY[w]);
        if (hard && showAll) cant++;
        if (showAll || (!hard && (loose || !f.onlyGood || !r.why.length))) { r.tier = tierOf(r, hard); return true; }
        r.tier = 'rejected';
        gone.push({r, w: r.why[0]});
        return false;
      });
    };
    if (!showAll && f.onlyGood && use.some((g) => filterRows(have[g], f).length) &&
        !use.some((g) => keepGood(have[g]).length)) loose = true;
    gone = [];
    cant = 0;
    // 6.7.6: always by source; inside a source the "best first" ranking (known to play, tested, fits the line, the
    // recommendation number). The same release found in two sources stays in the earlier one.
    for (const g of use) {
      const raw = have[g], kept = keepGood(raw);
      kept.forEach((r) => { r.alang = audioOf(r, out.req && out.req.olang); });
      all = all.concat(bestRows(kept, f.lang));
    }
    // V10 P10: ranked together before the same release is folded, so the copy that plays best stays
    const one = rankOn();
    if (one) all = rankRows(all, {LC: G.TNLink, device: rankDevice(env), ready: (r) => readyOf(r, out.req || {}), bad: (r) => mem.bad(rowKey(r)), lang: f.lang, net: netBps, runtime: runtimeSec});
    else all.forEach((r) => { r.rk = null; });
    const d = dedup(all);
    if (G.TNLinkList) { const n = d[0].length; d[0] = G.TNLinkList.mergeSame(d[0], tags); d[1] += n - d[0].length; }      // V10 LINKS: the same file under another name
    d[0] = heFirst(d[0]);                          // 11.6.0 (owner): Hebrew subtitles inside the file first, in every group and for the card
    d[0] = taggedFirst(d[0]);                      // 11.15: then the files tied to this title, before everything
    const by = {};
    for (const r of d[0]) { const b = bucketOf(r); (by[b] = by[b] || []).push(r); }
    // 7.0.3: the group cap is counted (reason 'cap'), never silent; "show hidden" lifts it
    const cap = showAll ? GROUP_CAP * 5 : GROUP_CAP;
    for (const g of Object.keys(by)) by[g].slice(cap).forEach((r) => gone.push({r, w: 'cap'}));
    const hc = hiddenCount(gone);
    Object.assign(why, hc.why); hidden = hc.n;
    const bad = gone.map((x) => { if (!(x.r.why || []).length) x.r.why = [x.w]; return x.r; });      // V10 LINKS: the folded group at the bottom
    // (ranked together: the groups keep that order inside, top = the best of all for the card)
    const groups = sourceOrder(Object.keys(by)).map((g) => ({name: g, rows: by[g].slice(0, cap)}));
    return {groups, top: one ? [].concat(...groups.map((g) => g.rows)).sort((a, b) => d[0].indexOf(a) - d[0].indexOf(b)) : null, hidden, why, cant, ytMore: 0, folded: d[1], kinds, off: [...off], bad, one};
  }
  // the owner's own sources (web/mysources.js 'mysrc' search): only rows with a direct url become links; nothing is
  // bundled, nothing suggested. A missing module or a failing source gives no rows.
  async function mysrcRows(q, signal) {
    const M = await Promise.resolve(TN.provider('mysrc')).catch(() => null);
    if (!M || !M.search) return [];
    const hits = await M.search(q.title, {signal, content: q.type === 'tv' ? 'series' : 'movie', noStremio: true});
    const rows = mysrcToRows((hits || []).concat((hits && hits.dead) || []), q);
    // 9.4.8: a Jellyfin / Emby / Plex row gets its key only when it is played (never in the list, copy, history)
    rows.forEach((r) => { if (r.msrc && M.playUrl) r.open = () => play(Object.assign({}, r, {url: M.playUrl(r), open: null}), q); });
    try { const sk = (hits && hits.skipped) || (typeof M.skipped === 'function' ? M.skipped() : []); if (sk && sk.length) rows.skipped = sk; } catch (e) { /* none said */ }
    return rows;
  }
  function mysrcToRows(hits, q) {
    const y = parseInt(q && q.year, 10);
    return (hits || []).filter((h) => h && /^(https?:\/\/|magnet:\?)/i.test(String(h.url || ''))).slice(0, 40).map((h) => {
      const label = String(h.title || h.url);
      // 7.2 (4יב): a magnet from the owner's own source -> an info-hash row (RD or this device's torrent engine)
      if (/^magnet:/i.test(String(h.url))) {
        const tr = parseStream({url: String(h.url), title: label, fileIdx: h.fileIdx}, h.source || '');
        return Object.assign(tr, {label, from: h.source || ''}, h.dead ? {pre: ['failed'], dead: true} : {});
      }
      const row = {label, url: String(h.url), quality: quality(label), lang: '', size: 0, status: 'direct', from: h.source || ''};
      if (h.msrc) row.msrc = h.msrc;
      const ny = nameYears(q), ly = (label.match(/(?:19|20)\d\d/g) || []).map(Number).filter((v) => !ny.includes(v));      // 11.9.0: not a year of the title
      if (y && ly.length && !ly.some((v) => Math.abs(v - y) <= 1)) row.pre = ['year'];
      if (h.dead) { row.pre = (row.pre || []).concat('failed'); row.dead = true; }   // 7.1: found broken by the source check: hidden, reason shown
      return row;
    });
  }
  async function iaRows(q) {
    // V9 (4ב4): Asian titles - the original (Hangul / Han / kana) is rarely in indexes: English / romanized title first
    const nonLatin = /[Ѐ-ӿ֐-׿぀-ヿ㐀-鿿가-힯]/;
    const qt = q.title && !nonLatin.test(q.title) ? q.title : (q.original && !nonLatin.test(q.original) ? q.original : q.title || q.original);
    // 11.0.2: every name (title, original, other names) and episodes too (SxxEyy forms); up to 20 items, no repeats
    const tv = q.type === 'tv' || q.season != null;
    const terms = [];
    const addT = (x) => { x = String(x || '').trim(); if (x && !terms.includes(x)) terms.push(x); };
    if (tv) searchForms(q, 4).filter((f) => !nonLatin.test(f)).forEach(addT); else addT(qt);
    if (!tv) [q.original].concat(q.alts || []).filter((n) => n && !nonLatin.test(n)).slice(0, 2).forEach(addT);
    if (!terms.length) addT(qt);
    const seenId = new Set(), docs = [];
    // 11.5.2: every query failed (archive.org down, offline) -> the error box, not an empty source
    const lists = await Promise.all(terms.slice(0, 4).map((x) => TN.archive({q: x, rows: 20}).catch((e) => ({e}))));
    if (lists.length && lists.every((l) => l && l.e)) throw lists[0].e;
    for (const l of lists) for (const d of (Array.isArray(l) ? l : [])) { const k = d.identifier || d.title; if (k && !seenId.has(k)) { seenId.add(k); docs.push(d); } }
    if (docs.length > 20) docs.length = 20;
    const y = tv ? 0 : parseInt(q.year, 10);
    // 7.0.3 (design_linkfilter rule 1, N5): an item outside the year range is a row with the reason 'year', not dropped
    return docs.map((d) => {
        const row = {label: d.title || d.identifier, quality: 0, lang: '', size: 0, status: 'direct'};
        if (y && d.year && Math.abs(parseInt(d.year, 10) - y) > 1) row.pre = ['year'];
        if (d.identifier) row.key = 'ia:' + d.identifier;      // 6.7.4: two items with the same title are two rows
        // direct play: the item's best video file through the player (resume key); the iframe page only as a fallback
        row.open = async () => {
          const f = await iaFile(d.identifier).catch(() => null);
          if (!f) return TN.openArchive(d);
          return play(Object.assign({}, row, {url: f.url, size: f.size, open: null}), q);
        };
        return row;
      });
  }
  // the best playable file of an archive.org item: mp4 > webm > ogv, then the biggest; derived h.264 copies first
  // (V12: the player opens every container, and an item of sound alone plays too)
  const IA_EXT = {mp4: 6, m4v: 6, webm: 5, mkv: 4, avi: 4, mov: 4, mpg: 4, mpeg: 4, ogv: 3, mp3: 2, m4a: 2, ogg: 1, flac: 1};
  function iaBest(files) {
    let best = null, bs = -1;
    for (const f of files || []) {
      const ext = String(f.name || '').toLowerCase().split('.').pop();
      if (!IA_EXT[ext] || /\.(ia|thumbs)\b|_thumb|sample/i.test(f.name)) continue;
      const size = +f.size || 0;
      const score = IA_EXT[ext] * 1e13 + (/h\.?264|mpeg4/i.test(f.format || '') ? 5e12 : 0) + size;
      if (score > bs) { bs = score; best = {name: f.name, size}; }
    }
    return best;
  }
  async function iaFile(id) {
    if (!/^[\w.-]+$/.test(id || '')) return null;
    const u = 'https://archive.org/metadata/' + encodeURIComponent(id);
    // 7.0.3 (resilience N1): never hangs - 15 s, then the iframe page
    // 11.12.0: the request itself is aborted at 15 s too (a hung one kept its network slot until the browser gave up)
    const ctl = typeof AbortController === 'function' ? new AbortController() : null;
    const tm = setTimeout(() => { if (ctl) ctl.abort(); }, 15000);
    let r = null;
    try {
      const sig = ctl ? {signal: ctl.signal} : {};
      r = await withTimeout(TN.net && TN.net.fetch ? TN.net.fetch(u, {prio: 'play', init: Object.assign({credentials: 'omit'}, sig)}) : fetch(u, Object.assign({credentials: 'omit'}, sig)), 15000);
    } catch (e) { r = null; } finally { clearTimeout(tm); }
    if (!r) return null;
    if (!r.ok) return null;
    const j = await r.json();
    const b = iaBest(j && j.files);
    if (!b) return null;
    return {url: `https://archive.org/download/${encodeURIComponent(id)}/${b.name.split('/').map(encodeURIComponent).join('/')}`, size: b.size};
  }
  // Dailymotion: public search API (no key). 6.7.5: the row plays in Dailymotion's official embedded player inside
  // our player window (the embed contract, {embed: {kind: 'dailymotion', id}}); no stream is extracted, no new tab
  async function dmRows(q, signal) {
    // 11.0.2: every search form (names x SxxEyy / 1x02 / year), up to 3 queries, 20 videos each, no repeats
    const terms = searchForms(q, 3);
    if (!terms.length) terms.push(q.type === 'tv' ? `${q.title} ${seCode(Number(q.season || 1), Number(q.episode || 1))}` : `${q.title} ${q.year || ''}`.trim());
    const tv = q.type === 'tv' || q.season != null;
    const one = async (term) => {
      const u = 'https://api.dailymotion.com/videos?fields=id,title,duration&limit=20&longer_than=' + (tv ? 10 : 20) + '&search=' + encodeURIComponent(term);
      const r = await fetch(u, {signal, credentials: 'omit'});
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const j = await r.json();
      return (j && j.list) || [];
    };
    const got = await Promise.all(terms.map((x) => one(x).then((l) => ({l}), (e) => ({e}))));
    if (got.every((x) => x.e)) throw got[0].e;
    const seen = new Set(), list = [];
    for (const x of got) for (const v of x.l || []) if (/^[a-z0-9]+$/i.test(v.id) && !seen.has(v.id)) { seen.add(v.id); list.push(v); }
    return list.slice(0, 30).map((v) => ({label: v.title || v.id, quality: 0, lang: '', size: 0,
      status: 'dm', dm: String(v.id), dur: v.duration ? clock(v.duration) : ''}));
  }

  // ------------------------------------------------------------ resume points (shared with the player)
  const RES = 'player_resume';
  function resumeOf(key) { const r = key && (TN.get(RES, {}) || {})[key]; return r && r.t > 30 && (!r.d || r.t < r.d * 0.95) ? r : null; }
  function dropResume(key) { const all = TN.get(RES, {}) || {}; if (all[key]) { delete all[key]; TN.put(RES, all); } }

  // ------------------------------------------------------------ link test (Finder.probe): first bytes, speed, header
  const canType = (m) => { try { return !!document.createElement('video').canPlayType(m); } catch (e) { return false; } };
  // 6.7.5: what this device has to play with (see unplayable): the compatibility engine needs WebAssembly; a native
  // shell player (TNNPlay, later app releases) may take more containers; TNEmbed.can reads an embed address
  const embedCan = (x) => { const E = G.TNEmbed; try { return E && E.can ? E.can(x) : null; } catch (e) { return null; } };
  let envMemo = null;
  // the built-in engine on this device: the same test as compat.js supported() (WebAssembly alone is not enough -
  // Safari 11-13 and old TV browsers have it without BigInt), so a row is never promised to an engine that cannot run
  function engineHere() {
    try { const C = G.TNCompat; if (C && typeof C.supported === 'function') return !!C.supported(); } catch (e) { /* the checks below */ }
    try { return typeof G.WebAssembly === 'object' && !!G.WebAssembly && typeof G.BigInt === 'function' && !!(G.AudioContext || G.webkitAudioContext); } catch (e) { return false; }
  }
  function devEnv0() {
    if (envMemo) return envMemo;
    let caps = null;
    try { const N = G.TNNPlay; if (N && Array.isArray(N.containers)) caps = N.containers.map(String); } catch (e) { caps = null; }
    envMemo = {engine: engineHere(), caps, can: embedCan, canType};
    return envMemo;
  }
  // 6.7.6: is a Dailymotion Player ID set (embedplay.js TNEmbed.dmReady)? Asked each time: the owner may set it now
  // (embedplay.js loads with the first embed that plays: until then the same setting, 'dm_player_id', is read here -
  // this browser's, else the account's synced one - and the script is fetched so its own check takes over)
  let embedAsked = false, embedLoaded = null;
  // the same rule as embedplay.js dmPlayerId (3-16 letters/digits; a pasted player address gives its id)
  function dmPidOf(v) {
    let s = String(v == null ? '' : v).replace(/\s+/g, '').split('').filter((c) => { const k = c.charCodeAt(0); return !((k >= 0x200b && k <= 0x200f) || k === 0x2060); }).join('');
    const m = /geo\.dailymotion\.com\/(?:libs\/)?player\/([A-Za-z0-9]+)\.(?:html|js)/i.exec(s);
    if (m) s = m[1];
    s = s.replace(/^["'`<]+|["'`>]+$/g, '');
    return /^[A-Za-z0-9]{3,16}$/.test(s) ? s : '';
  }
  const dmReady = () => {
    const E = G.TNEmbed;
    try {
      if (E) return typeof E.dmReady === 'function' && !!E.dmReady();
      // (once loaded, the open sheet is drawn again so its own check decides)
      if (!embedAsked && TN.loadScript) { embedAsked = true; Promise.resolve(TN.loadScript('embedplay.js')).then(() => { if (embedLoaded) embedLoaded(); }).catch(() => {}); }
      const S = TN.settings, ok = (v) => !!dmPidOf(v);
      return ok(S.get('dm_player_id', '')) || (typeof S.synced === 'function' && ok((S.synced() || {}).dm_player_id));
    } catch (e) { return false; }
  };
  // V10 P10: what this device plays, asked once a session (canPlayType; 4K smoothness from mediaCapabilities, which
  // answers later). soft = only the built-in engine. A file's own read header still decides about that file
  const rankOn = () => !!(G.TNLink && G.TNLink.rank && lflag('rank_v10'));
  let rankDev = null;
  function rankDevice(env) {
    if (rankDev) return rankDev;
    const soft = env.engine ? 'soft' : false, vid = (...c) => (c.some((x) => canType('video/mp4; codecs="' + x + '"')) ? true : soft);
    const root = document.documentElement, caps = env.caps || [];
    rankDev = {engine: !!env.engine, weak: root.classList.contains('lite'), video: {h264: true, hevc: vid('hvc1.1.6.L93.B0', 'hev1.1.6.L93.B0'), av1: vid('av01.0.05M.08'), vp9: vid('vp09.00.10.08')},
      audio: {}, containers: {mp4: true, webm: true, mkv: caps.includes('mkv') || canType('video/x-matroska') ? true : soft, avi: caps.includes('avi') ? true : soft, ts: caps.includes('ts') ? true : soft}};
    ['ac3', 'eac3', 'dts', 'truehd'].forEach((a) => { rankDev.audio[a] = env.engine || audioPlayable(a, canType); });
    try {
      const d = rankDev, vc = d.video.hevc === true ? 'hvc1.1.6.L150.B0' : d.video.av1 === true ? 'av01.0.12M.08' : '';
      if (vc && navigator.mediaCapabilities) navigator.mediaCapabilities.decodingInfo({type: 'file', video: {contentType: 'video/mp4; codecs="' + vc + '"', width: 3840, height: 2160, bitrate: 18000000, framerate: 24}})
        .then((x) => { d.uhd = !!(x.supported && x.smooth); }).catch(() => null);
    } catch (e) { /* not known */ }
    return rankDev;
  }
  function devEnv() {
    return Object.assign({}, devEnv0(), {dmReady: dmReady(), dmDirect: dmDirectHere()});
  }
  // 11.1.x: Dailymotion plays without a Player ID as a plain ad-free HLS stream (player.js dmDirect, dmstream.js) where
  // a player needs no CORS: the apps' native player, or the browser's own HLS (Safari / iPhone / iPad). Elsewhere the
  // owner's PC server route (ytstream.js pc) may take it, which is not known before the press: there the row stays
  // as before unless a PC server answered in this session (TNYtStream.pcKnown)
  function dmDirectHere() {
    try {
      if (G.TeleNovaNative && G.TeleNovaNative.player && G.TeleNovaNative.player.v >= 1) return true;
      const d = G.document && G.document.createElement && G.document.createElement('video');
      if (d && d.canPlayType && d.canPlayType('application/vnd.apple.mpegurl')) return true;
      const Y = G.TNYtStream;
      return !!(Y && typeof Y.pcKnown === 'function' && Y.pcKnown());
    } catch (e) { return false; }
  }
  // inside one of the apps (Android / iOS / Mac shell)? There a paid service's row opens the app's own in-app
  // official player (watch.openApp, untouched); in a plain browser it is an information row that never leaves the page
  function inShell() {
    try { return !!(G.TNShell || G.TeleNovaNative || G.TeleNovaAndroid || /BNStream|TeleNovaApp/i.test((G.navigator && G.navigator.userAgent) || '')); } catch (e) { return false; }
  }
  // one line for the viewer, on top of whatever is open (a toast; a small sheet when the page has no toast)
  function note(msg) {
    if (TN.toast) { try { TN.toast(msg); return; } catch (e) { /* the sheet below */ } }
    TN.modal(`<div class="src_box"><p class="msg" role="status">${esc(msg)}</p></div>`);
  }
  // the start timer of the player (perf.js, S1): every call is guarded - the page works without it
  function perfBegin(r, q) {
    const P = G.TNPerf;
    if (!P || !P.begin) return null;
    try {
      let host = '';
      try { host = r.url ? new URL(r.url).hostname : ''; } catch (e) { host = ''; }
      const kind = r.tg ? 'tg' : r.hash && !r.url ? 'rd' : /\.m3u8(\?|#|$)/i.test(r.url || '') ? 'hls' : 'link';
      // V10: only with the debug layer of perf.js on, the record also gets the source type and an 8-hex hash of the
      // address path (hashed HERE - the address itself never reaches the timer)
      const src = r.tg ? 'tg' : r.yt || r.dm ? 'embed' : (r.hash && !r.url) || r.status === 'rd' || r.status === 'cached' || r.group === 'rd' ? 'rd' : kind === 'hls' ? 'hls' : r.group === 'addons' ? 'stremio' : 'direct';
      const meta = {title: (q && q.title) || '', host, from: r.group || ''};
      if (P.debugOn && P.debugOn()) { meta.src = src; meta.ph = P.pathHash ? P.pathHash(r.url || '') : ''; }
      const id = P.begin(kind, meta);
      if (P.mark) P.mark('click');
      return id == null ? null : id;
    } catch (e) { return null; }
  }
  function perfMark(stage, extra) { const P = G.TNPerf; if (P && P.mark) { try { P.mark(stage, extra); } catch (e) { /* no timer */ } } }
  // V10 (debug layer only, a no-op otherwise): a link that failed before the player opened closes its record with the reason
  function perfFail(why) { const P = G.TNPerf; if (P && P.fail) { try { P.fail(why); } catch (e) { /* no timer */ } } }
  // a link that needs headers of its own (an add-on's or a plugin's Referer ...) is tested with them where the app can send
  // them: without them its host answers 403 and a good link was marked dead
  const reader0 = (own) => (own && Object.keys(own).length && G.TNAddons && G.TNAddons.native() ? (url, o) => G.TNAddons.nfetch(url, {signal: o.signal, ms: 12000, max: 262144, headers: Object.assign({}, own, o.headers)}) : fetch);
  async function probeUrl(url, signal, want, opt) {
    if (actionUrl(url)) return {ok: false, status: 0, why: 'noplay'};     // a row kept from an older version
    const ctl = new AbortController();
    const to = setTimeout(() => ctl.abort(), (opt && opt.ms) || 12000);
    let buf = new Uint8Array(0);
    if (signal) signal.addEventListener('abort', () => ctl.abort(), {once: true});
    const t0 = Date.now();
    try {
      const r = await reader0(opt && opt.headers)(url, {headers: {Range: 'bytes=0-131071'}, credentials: 'omit', referrerPolicy: 'no-referrer', signal: ctl.signal, cache: 'no-store'});
      if (!r.ok) return {ok: false, status: r.status};
      // 6.7.2: an add-on's stand-in video (redirect to its own /videos/*.mp4, a few MB) is a failure
      const cr = /\/(\d+)\s*$/.exec(r.headers.get('content-range') || ''), total = cr ? +cr[1] : (r.status === 200 ? Number(r.headers.get('content-length')) || 0 : 0);
      const ph = want == null || want < 0 ? '' : placeholderWhy({url, final: r.url || url, size: total, want});
      if (ph) { try { r.body && r.body.cancel && r.body.cancel(); } catch (e) { /* done */ } return ph === 'account' ? {status: 0, why: ph} : {ok: false, status: 0, why: ph}; }
      const reader = r.body && r.body.getReader ? r.body.getReader() : null;
      if (reader) {
        while (buf.length < 131072) {
          const x = await reader.read();
          if (x.done) break;
          const nb = new Uint8Array(buf.length + x.value.length); nb.set(buf); nb.set(x.value, buf.length); buf = nb;
        }
        try { reader.cancel(); } catch (e) { /* done */ }
      } else buf = new Uint8Array(await r.arrayBuffer());
      const sec = Math.max(0.05, (Date.now() - t0) / 1000);
      const sn = sniff(buf); if (G.TNMatcher && G.TNMatcher.mkvAudio) try { sn.alang = G.TNMatcher.mkvAudio(new Uint8Array(buf)); } catch (e) { /* the name decides */ }
      return {ok: true, mbit: Math.round(buf.length * 8 / sec / 1e5) / 10, sniff: sn, verdict: verdict(sn, canType), at: Date.now()};
    } catch (e) {
      if (signal && signal.aborted) throw e;
      // RD start: the time ran out while bytes were arriving: a slow line, not a dead link
      if (buf.length >= 4096) { const sn = sniff(buf); return {ok: true, mbit: Math.round(buf.length * 8 / Math.max(0.05, (Date.now() - t0) / 1000) / 1e5) / 10, sniff: sn, verdict: verdict(sn, canType), at: Date.now()}; }
      // no CORS on that host: the bytes cannot be read here. Is it there at all?
      try {
        await fetch(url, {mode: 'no-cors', credentials: 'omit', referrerPolicy: 'no-referrer', signal: ctl.signal, cache: 'no-store', headers: {Range: 'bytes=0-1023'}});
        return {ok: null, at: Date.now()};
      } catch (e2) { return {ok: false, status: 0, at: Date.now()}; }
    } finally { clearTimeout(to); ctl.abort(); }
  }
  async function testRow(r, signal) {
    if (r.drive) { const D = await TN.provider('drives').catch(() => null); return D ? D.probe(r.drive, signal) : {ok: null}; }
    if (r.tg) {
      const tp = await TN.provider('tgplay').catch(() => null);
      if (!tp || !tp.probe) return {ok: null};
      try {
        // 6.7.5: the test hears the sheet's signal (a link that starts to play ends the tests still on their way)
        const p = await tp.probe(tgRef(r.tg), {signal});
        const sn = sniff(p.head); if (G.TNMatcher && G.TNMatcher.mkvAudio) try { sn.alang = G.TNMatcher.mkvAudio(new Uint8Array(p.head)); } catch (e) { /* the name decides */ }
        return {ok: true, mbit: p.mbit, sniff: sn, verdict: verdict(sn, canType), at: Date.now()};
      } catch (e) {
        // 7.0.2 (harmony 6): a flood, no connection, another tab, no login, a login running or a gone message is not the
        // link's fault: {ok:null} - not cached, no health note. Only a real read failure counts against the row.
        const c = e && e.code;
        if (/^(TGPLAY_BUSY|FLOOD|TG_FLOOD|TG_OFFLINE|TG_OTHER_TAB|TG_NO_LOGIN|TG_LOGIN_RUNNING|TGPLAY_GONE)$/.test(String(c || '')) || /FLOOD/i.test(String(c || (e && e.message) || ''))) return {ok: null, why: c || 'flood', soft: true};
        return {ok: false, status: 0};
      }
    }
    if (r.url && (r.status === 'cached' || r.status === 'direct')) return probeUrl(r.url, signal, viaAddon(r) ? Number(r.size) || 0 : -1, {headers: r.headers});
    return {ok: null};
  }
  // 6.7.2: just before a debrid / add-on link plays: where does it lead, and how big is it? (2 bytes, at most 6 s)
  // -> {bad: 'placeholder'|'tiny'|'failed'} | {good: true} (a real 200/206, no placeholder) | {} (unknown: no CORS,
  // a network error, the timeout, 403/5xx...). Only a good answer may be remembered as "known to play".
  function preflightOutcome(status, why) {
    if (status === 404 || status === 410 || status === 451) return {bad: 'failed'};
    if (status !== 200 && status !== 206) return {};
    if (why === 'account') return {};             // 7.0.2 fix: an account stand-in is not the link's fault
    return why ? {bad: why} : {good: true};
  }
  async function preflight(r, check) {
    const ctl = new AbortController(), to = setTimeout(() => ctl.abort(), 6000);
    try {
      const x = await reader0(r.headers)(r.url, {headers: {Range: 'bytes=0-1'}, credentials: 'omit', referrerPolicy: 'no-referrer', signal: ctl.signal, cache: 'no-store'});
      try { x.body && x.body.cancel && x.body.cancel(); } catch (e) { /* done */ }
      const cr = /\/(\d+)\s*$/.exec(x.headers.get('content-range') || ''), total = cr ? +cr[1] : (x.status === 200 ? Number(x.headers.get('content-length')) || 0 : 0);
      const ok = x.status === 200 || x.status === 206;
      return preflightOutcome(x.status, ok && check !== false ? placeholderWhy({url: r.url, final: x.url || r.url, size: total, want: r.size}) : '');
    } catch (e) { return {}; } finally { clearTimeout(to); }
  }
  // 6.7.4: is the internet there at all? Asked by the player before a link that did not answer is blamed (a Wi-Fi
  // without internet keeps navigator.onLine true). One HEAD to the app's own site, past every cache (the service
  // worker leaves HEAD alone); any answer = yes, an error or 5 s of silence = no.
  const REACH_URL = 'https://bennymat93.github.io/TeleNova/web/version.js';
  async function netReach() {
    try { if (navigator.onLine === false) return false; } catch (e) { /* no such flag */ }
    const ctl = new AbortController(), to = setTimeout(() => ctl.abort(), 5000);
    try {
      await fetch(REACH_URL + '?r=' + Date.now(), {method: 'HEAD', mode: 'no-cors', cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', signal: ctl.signal});
      return true;
    } catch (e) { return false; } finally { clearTimeout(to); }
  }
  const viaAddon = (r) => !!r.url && !r.tg && (r.group === 'addons' || r.group === 'nuvio' || r.group === 'rd' || r.status === 'cached' || r.status === 'rd');
  const mem = linkMemory({get: (k, d) => TN.get(k, d), put: (k, v) => TN.put(k, v)});
  const health = sourceHealth({get: (k, d) => TN.get(k, d), put: (k, v) => TN.put(k, v)});
  function rdConnected() {
    try { if (TN.get('rd_token', '') || TN.get('rd_auth', null)) return true; } catch (e) { /* no store */ }
    return false;
  }
  const tgRef = (x) => (x.message ? {message: x.message} : x.peer ? x : {peer: x.chat_username || x.chat_id, msg: x.msg_id});

  // ------------------------------------------------------------ the links sheet
  function style() {
    if (document.getElementById('src_style')) return;
    const s = document.createElement('style');
    s.id = 'src_style';
    s.textContent = '.src_box{padding:16px}.src_g{margin:16px 0 6px;font-size:15px;color:var(--muted)}' +
      // 6.7.6: a source's "show N more" / "show less": the accent colour, a full row on a phone (the look: style.css .morebtn)
      '.src_mb{scroll-margin:calc(var(--src-hh,96px) + 8px) 0 10px;touch-action:manipulation}.src_mb[hidden]{display:none}' +
      '.src_row{display:grid;grid-template-columns:1fr auto;gap:6px 10px;width:100%;min-height:48px;background:var(--panel);border:0;border-radius:10px;padding:10px 12px;margin:6px 0;color:inherit;font:inherit;text-align:start;cursor:pointer}' +
      '.src_row:focus-visible{outline:2px solid var(--accent);outline-offset:1px}.src_row.dead{opacity:.55}' +
      // 6.7.3: the list under the hand - a sticky compact header (title + the action row), rows that land below it when
      // the keys move the focus, a pressed and a chosen state, 44 px controls for a finger, no scroll anchoring by the
      // browser (pick() keeps the position itself, the same way in every browser)
      '.src_box{overflow-anchor:none}' +
      '.src_head{position:sticky;top:0;z-index:3;margin:-16px -16px 6px;padding:12px 16px 6px;background:var(--s1,var(--panel));box-shadow:0 1px 0 var(--line,rgba(128,128,128,.3))}' +
      'html[dir="rtl"] .src_head{padding-left:62px}html[dir="ltr"] .src_head{padding-right:62px}' +
      'html[data-shell="tv"][dir="rtl"] .src_head{padding-left:5rem}html[data-shell="tv"][dir="ltr"] .src_head{padding-right:5rem}' +
      // the heading is one line in two parts: a long title is cut with an ellipsis, the episode code after it never is
      '.src_box .src_head h3{display:flex;align-items:baseline;white-space:nowrap;overflow:hidden}html[dir="rtl"] .src_head h3{text-align:right}html[dir="ltr"] .src_head h3{text-align:left}' +
      '.src_head h3 .src_ht{flex:0 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis}.src_head h3 .src_hc{flex:0 0 auto;white-space:pre}' +
      '.src_row{scroll-margin:calc(var(--src-hh,96px) + 8px) 0 10px;contain:layout style;touch-action:manipulation;-webkit-tap-highlight-color:transparent;-webkit-user-select:none;user-select:none;transition:background-color .12s,transform .08s}' +
      '.src_box button,.src_box summary,.src_box select,.src_box input{scroll-margin-top:calc(var(--src-hh,96px) + 8px)}' +
      // (the head's own buttons are sticky: a margin they can never reach would scroll the list at every focus)
      '.src_box .src_head button{scroll-margin-top:0}' +
      '@media (hover:hover){.src_row:hover{background:var(--panel2)}}' +
      '.src_row:active{background:var(--panel2);transform:scale(.985)}html.lite .src_row,html.tv .src_row{transition:none}html.lite .src_row:active,html.tv .src_row:active{transform:none}' +
      '.src_row.picked{background:var(--panel2);box-shadow:inset 0 0 0 2px var(--accent)}' +
      '@media (pointer:coarse){.src_ib{min-width:44px;min-height:44px;justify-content:center}.src_lnk,.src_kinds .btn,.src_info .btn,.src_errbox>summary{min-height:44px}}' +
      'html[data-shell="phone"] .src_ib{min-width:44px;min-height:44px;justify-content:center}html[data-shell="phone"] .src_lnk,html[data-shell="phone"] .src_kinds .btn,html[data-shell="phone"] .src_info .btn,html[data-shell="phone"] .src_errbox>summary{min-height:44px}' +
      '.src_more{margin:6px 0}' +
      '.src_rec{display:inline-flex;align-items:center;gap:5px;padding:2px 9px;border-radius:999px;font-size:12.5px;font-weight:600;border:1px solid currentColor;white-space:nowrap}' +
      '.src_rec.best{color:#3ddc84;background:rgba(61,220,132,.12)}.src_rec.good{color:#b6e36b;background:rgba(182,227,107,.10)}.src_rec.fair{color:#ffc857;background:rgba(255,200,87,.10)}.src_rec.low{color:var(--muted)}' +
      '.src_row b{overflow-wrap:anywhere;font-weight:500}.src_meta{grid-column:1/-1;color:var(--muted);font-size:13px;display:flex;flex-wrap:wrap;gap:4px 6px;align-items:center}' +
      '.src_bd{font-size:12px;border-radius:6px;padding:1px 7px;background:var(--panel2);white-space:nowrap;color:var(--text)}' +
      '.src_bd.q4{background:#7c4dff;color:#fff}.src_bd.q3{background:#1e88e5;color:#fff}.src_bd.q2{background:#2e7d32;color:#fff}.src_bd.q1{background:#6d6d6d;color:#fff}' +
      '.src_bd.warn{background:#b3261e;color:#fff}.src_bd.good{background:#2e7d32;color:#fff}.src_bd.lang{border:1px solid var(--muted);background:transparent}' +
      '.src_st{font-size:12px;border-radius:999px;padding:1px 9px;background:var(--panel2);white-space:nowrap;align-self:start}' +
      '.src_st.cached,.src_st.tg{background:var(--accent);color:#000}.src_err{color:var(--muted);font-size:13px}.tgf_lead{padding:8px 0;border-top:1px solid var(--line,#8884)}.tgf_lead b{display:block;overflow-wrap:anywhere}.tgf_lead p{margin:2px 0 6px}' +
      '.src_set input[type=url],.src_set select{flex:1 1 220px;min-width:0;min-height:44px;background:var(--panel);color:var(--text);border:1px solid var(--muted);border-radius:10px;padding:9px 14px;font:inherit}' +
      '.src_set label.sw{display:flex;gap:10px;align-items:center;margin:8px 0;min-height:36px}.src_set label.sw input{width:22px;height:22px;flex:none}' +
      '.src_set label.sel{display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin:8px 0}.src_set label.sel select{flex:0 1 200px}' +
      // 6.6: compact header - one action row, a thin resume line, one small info line; the first link sits high
      '.src_box h3{margin:0 0 4px;font-size:17px;line-height:1.3}' +
      '.src_res{margin:0 0 6px;font-size:13px;color:var(--muted);display:flex;align-items:center;flex-wrap:wrap;gap:2px}' +
      '.src_lnk{background:none;border:0;padding:4px 6px;min-height:32px;color:var(--accent);font:inherit;font-weight:600;cursor:pointer;border-radius:6px;text-decoration:underline}' +
      '.src_lnk:focus-visible,.src_ib:focus-visible{outline:2px solid var(--accent);outline-offset:1px}' +
      '.src_top{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin:4px 0}.src_top:empty{display:none}' +
      '.src_top .src_play{flex:0 1 auto;min-height:40px;padding:6px 16px;font-size:15px}' +
      '.src_ib{display:inline-flex;align-items:center;gap:4px;min-height:36px;padding:4px 10px;border-radius:999px;border:1px solid var(--panel2);background:transparent;color:var(--text);font:inherit;font-size:13px;cursor:pointer}' +
      '.src_ib:hover{background:var(--panel)}.src_ib .ico{width:16px;height:16px}' +
      '.src_info{margin:2px 0;font-size:12.5px;color:var(--muted);min-height:0}.src_info:empty{display:none}.src_info .btn{min-height:30px;padding:2px 10px;font-size:13px}' +
      '@media (max-width:480px){.src_ib span{display:none}.src_ib{padding:4px 9px}}' +
      'html.tv .src_ib span{display:inline}html.tv .src_ib,html.tv .src_lnk{font-size:17px;min-height:48px}html.tv .src_top .src_play{min-height:52px;font-size:19px}' +
      '.src_kinds{gap:6px;align-items:center;flex-wrap:wrap}.src_kinds .btn{min-height:38px;padding:6px 12px;font-size:14px}' +
      'html.tv .src_row{padding:14px;font-size:19px}html.tv .src_row:focus{outline:4px solid var(--accent)}html.tv .src_bd,html.tv .src_st,html.tv .src_rec{font-size:max(1.05rem,12px)}html.tv .src_g,html.tv .src_res,html.tv .src_meta,html.tv .src_info{font-size:max(1.05rem,12px)}' +
      // 6.5.1: placeholder rows while the sources answer, the failures folded into one line, sprite icons
      '.src_skel{height:64px;border-radius:10px;margin:6px 0;pointer-events:none;background:var(--panel);animation:sk 1.4s ease-in-out infinite}html.lite .src_skel{animation:none}' +
      '.src_errbox{margin-top:8px}.src_errbox>summary{cursor:pointer;color:var(--muted);font-size:13px;min-height:36px;display:flex;align-items:center}@media (pointer:coarse){.src_ib,.src_errbox>summary,.src_kinds .btn,.src_top .src_play{min-height:44px}}' +
      'html.tv .src_errbox>summary{font-size:17px;min-height:48px}.src_seed{display:inline-flex;align-items:center;gap:3px}' +
      '.src_meta .ico{width:14px;height:14px}html[data-shell="tv"] .src_meta .ico{width:18px;height:18px}#src_auto.links{margin-top:10px}';
    document.head.append(s);
  }
  const WHY_TEXT = {needdm: 'src_why_needdm', external: 'src_why_external', format: 'src_why_format', noplay: 'src_why_noplay', trailer: 'src_why_trailer', sample: 'src_why_sample', junk: 'src_why_junk', cam: 'src_why_cam', seeds: 'src_why_seeds', year: 'src_why_year', episode: 'src_why_episode', pack: 'src_why_pack', needrd: 'src_why_needrd', notcached: 'src_why_notcached', failed: 'src_why_failed', placeholder: 'src_why_placeholder', tiny: 'src_why_tiny', offtopic: 'src_why_offtopic', duration: 'src_why_duration', rd_removed: 'src_why_rd_removed', rd_gone: 'src_why_rd_gone', rd_notcached: 'src_why_rd_notcached', rd_placeholder: 'src_why_rd_placeholder', pref: 'src_why_pref', cap: 'src_why_cap', private: 'src_why_private', addon_key: 'src_why_addon_key', addon_expired: 'src_why_addon_expired', addon_wait: 'src_why_addon_wait', addon_error: 'src_why_addon_error'};
  // the add-on's error in words, with what to do (he / en / ru): "the TorBox key in the Comet add-on is invalid ..."
  function addonErrText(r) {
    const e = r.addonErr || {}, svc = e.svc || t('src_ae_svc'), add = r.addon || t('src_ae_addon');
    return (e.code === 'addon_key' || e.code === 'addon_expired' || e.code === 'addon_wait' ? (e.code === 'addon_key' ? t('src_no_addon_key', svc, add) : e.code === 'addon_expired' ? t('src_no_addon_expired', svc, add) : t('src_no_addon_wait', svc, add)) : t('src_no_addon_error', add)) + (e.msg ? ' (' + e.msg + ')' : '');
  }
  const ST = {cached: 'src_cached', rd: 'src_rdq', direct: 'src_direct', torrent: 'src_torrent', external: 'src_external', tg: 'src_tg', yt: 'src_yt', dm: 'src_dm'};
  const bd = (text, cls) => (text ? `<span class="src_bd ${cls || ''}" dir="ltr">${esc(text)}</span>` : '');
  // the sound language in words ("English", "Hebrew" ... in the language of the app); ~ = the title's original language,
  // not stated by the link itself. Subtitle marks of the name keep a badge of their own
  function langWord(c) {
    if (c === 'multi') return t('src_al_multi');
    try { return new Intl.DisplayNames([TN.lang()], {type: 'language'}).of(c) || c.toUpperCase(); } catch (e) { return c.toUpperCase(); }
  }
  function audioBadge(r) {
    const a = r.alang || audioOf(r, ''), names = a.codes.slice(0, 4).map(langWord).join(' + ') + (a.codes.length > 4 ? ' +' + (a.codes.length - 4) : '');
    const tip = t(a.how === 'file' ? 'src_al_file' : a.how === 'name' ? 'src_al_name' : a.how === 'guess' ? 'src_al_guess' : 'src_al_none');
    const main = `<span class="src_bd lang" dir="auto" title="${esc(tip)}">🔊 ${esc(names ? (a.how === 'guess' ? '~' : '') + names : t('src_al_none'))}</span>`;
    const subs = String(r.lang || '').split(',').filter((l) => /_sub$/.test(l)).map((l) => bd(t('src_al_sub', langWord(l.slice(0, 2))), 'lang')).join('');
    // "he" with no word on sound or subtitles: kept as it was, not claimed as sound
    const he = !subs && !a.codes.includes('he') && String(r.lang || '').split(',').includes('he') ? bd('HE', 'lang') : '';
    return main + subs + he;
  }
  // V10 U3: the parts of a row by name (PARTS = their order in the 9.4.9 row). rowHtml joins them exactly as before;
  // with the new interface on (<html data-ui="v10">, v10.js loaded) TNV10.ladderRow puts the same parts into the
  // ladder's fixed columns - nothing is dropped, only placed
  const PARTS = ['rec', 'q', 'codec', 'hdr', 'audio', 'src', 'lang', 'size', 'dur', 'seeds', 'dup', 'smooth', 'slow', 'tier', 'testing', 'probe', 'engine', 'hesub', 'app', 'p2pok', 'p2ppend', 'why', 'from'];
  function rowParts(r) {
    const tg = tags(r.label), q = r.quality;
    const p = r.probe;
    const v = p && p.verdict, sn = p && p.sniff;
    const rc = r.rec || recOf(r, '', netBps);
    return {
      // V10 P10: in the merged list the reasons of the row's place stand where the number of the old order was
      rec: r.rk && G.TNLink ? G.TNLink.whyText(r.rk, TN.lang()).map((x) => `<span class="src_bd" dir="auto">${esc(x)}</span>`).join('') : `<span class="src_rec ${rc.tier === 'top' ? 'best' : rc.tier}" title="${esc(t('src_rec'))}"><b dir="ltr">${rc.pct}%</b> ${esc(t(REC_TEXT[rc.tier] || 'src_rec_low'))}</span>`,
      q: q ? bd(q >= 2160 ? '4K' : q + 'p', q >= 2160 ? 'q4' : q >= 1080 ? 'q3' : q >= 720 ? 'q2' : 'q1') : '',
      codec: bd(sn && sn.video ? sn.video.toUpperCase() : tg.codec, v && v.play === 'no' && v.why === 'video' ? 'warn' : ''), hdr: bd(tg.hdr),
      audio: bd(sn && sn.audio.length ? sn.audio.join('+').toUpperCase() : tg.audio, v && v.play === 'no' && v.why === 'audio' ? 'warn' : ''), src: bd(tg.src, tg.cam ? 'warn' : ''),
      lang: audioBadge(r),
      size: bd(sizeText(r.size)), dur: r.dur ? `<span>${esc(t('src_dur', r.dur))}</span>` : '', seeds: r.seeds ? `<span class="src_seed" dir="ltr" title="${esc(t('src_seeds'))}">${TN.icon ? TN.icon('user') : ''}${esc(r.seeds)}</span>` : '',
      dup: r.also && r.also.length ? `<span>${esc(t('src_dup', r.also.length))}</span>` : '',
      smooth: rc.safe && (!r.rk || r.rk.includes('playable_now')) ? bd(t('src_smooth'), 'good') : '',
      // 7.0.3: a measured slow host says so; the visibility tier (verified / checking) of a shown row
      slow: rc.slow ? bd(t('src_slow'), 'warn') : '',
      // 7.1.2: a clear verified mark (checked); "checking" only for a row that is really still pending
      tier: rdVerified(r) && !(p && p.ok === true) ? `<span class="src_bd good src_ver">✓ ${esc(t('src_tier_verified'))}</span>` : r.tier === 'pending' && !p && !r.testing && !(r.hash && !r.url && r.p2p && !TN.get('rd_token', '')) ? bd(t('src_tier_pending')) : '',
      // 6.7.1: the test state in the shared classes (.st.testing / .ok / .fail), the old colours as the fallback
      testing: r.testing && !p ? `<span class="src_bd st testing">${esc(t('src_testing1'))}</span>` : '',
      probe: p ? (p.ok === true ? bd(t('src_ok') + (p.mbit ? ' · ' + t('src_speed', p.mbit) : ''), 'good st ok') : p.ok === false ? bd(t('src_dead'), 'warn st fail') : `<span>${esc(t('src_untest'))}</span>`) : '',
      // 6.7.5: what the browser itself does not play says where it does play (the compatibility engine), or that nothing here plays it
      engine: v && v.play === 'no' ? (v.web === false ? bd(t('src_nocodec'), 'warn') : bd(t('src_engine'))) : '', hesub: sn && sn.subs && sn.he ? bd(t('src_hesub'), 'good') : '',
      app: r.kind === 'app' && !inShell() ? `<span>${esc(t('src_app_only', r.label || (r.svc && r.svc.name) || ''))}</span>` : '',
      // 7.2 (4יב): the torrent route's state, never silent (verified with its seed count, or pending with the reason)
      p2pok: r.hash && !r.url && r.p2p && r.p2p.state === 'verified' ? bd(t('src_p2p_ok', r.p2p.seeds || r.p2p.peers || 0), 'good') : '',
      p2ppend: r.hash && !r.url && r.p2p && r.p2p.state === 'pending' ? bd(t(['src_why_p2p', r.p2p.why].join('_'))) : '',
      why: (r.why || []).map((w) => bd(t(WHY_TEXT[w] || (/^p2p_/.test(w) ? 'src_why_' + w : 'src_why_failed')), 'warn')).join(''),
      from: `<span dir="auto">${esc(r.from || '')}</span>`,
      name: `<b dir="auto"${r.full ? ` title="${esc(r.full)}"` : ''}>${r.isNew ? `<span class="badge new">${esc(t('src_new'))}</span> ` : ''}${r.tagged ? '🏷️ ' : ''}${esc(r.label || r.from)}</b>`,
      st: `<span class="src_st ${esc(r.status)}">${esc(t(r.hash && !r.url && r.p2p && r.p2p.state === 'verified' && !TN.get('rd_token', '') ? 'src_p2p_st' : ST[r.status] || 'src_direct'))}</span>`,
    };
  }
  const v10ui = () => G.TNV10 && typeof G.TNV10.ladderRow === 'function' && document.documentElement.getAttribute('data-ui') === 'v10' ? G.TNV10 : null;
  let listUi = null;                              // V10 LINKS: the open list's drawing (linklist.js)
  // 11.6.0 (owner): beside the size, a thin separator and what subtitles the file carries inside (embSubs): the
  // language(s), or a muted "no subtitles" only when that is known; nothing when it is not known
  const SB_ICO = '<svg class="lk_sbi" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect x="2.5" y="5" width="19" height="14" rx="2.5" fill="none" stroke="currentColor" stroke-width="2"/>' +
    '<path d="M6.5 15h4M13 15h4.5M6.5 11h11" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
  function subsMark(r) {
    const x = embSubs(r);
    if (!x.st) return '';
    if (x.st === 'no') return `<span class="lk_sb no" title="${esc(t('src_sb_tip_no'))}">${SB_ICO}<span>${esc(t('src_sb_no'))}</span></span>`;
    const all = x.langs.map(langWord), many = x.langs.length > 3;
    const names = all.length ? all.slice(0, 3).join(', ') + (many ? ' +' + (all.length - 3) : x.multi ? ' +' : '') : x.multi ? t('src_sb_multi') : t('src_sb_in');
    const tip = t('src_sb_tip', all.length ? all.join(', ') + (x.multi ? ', ' + t('src_sb_multi') : '') : x.multi ? t('src_sb_multi') : t('src_sb_unk'));
    return `<span class="lk_sb${x.langs[0] === 'he' ? ' he' : ''}" title="${esc(tip)}">${SB_ICO}<span class="lk_sbp">${esc(t('src_sb_p'))}&nbsp;</span><span dir="auto">${esc(names)}</span></span>`;
  }
  // (the row of linklist.js: the mark goes into its size cell, before the size, so in a right-to-left list it stands
  // right of the size, towards the row's text; no size = the mark alone, no separator)
  const withSubs = (h, r) => putMark(h, subsMark(r));
  function rowHtml(r) {
    if (listUi) return withSubs(listUi.html(r), r);
    const P = rowParts(r), V = v10ui();
    if (V) { try { return V.ladderRow(P, r, readyOf(r, r.rq || {})); } catch (e) { /* the 9.4.9 row below */ } }
    return P.name + P.st + `<span class="src_meta">${PARTS.map((k) => P[k]).filter(Boolean).join('')}</span>`;
  }
  const playable = (r) => r.kind !== 'app' && !!(r.tg || r.url || r.yt || r.dm || r.hash || r.lazy || r.open) && !unplayable(r, devEnv());
  function rowEl(r, q, ctx) {
    const b = document.createElement('button');
    b.className = 'src_row' + (r.dead || (r.probe && r.probe.ok === false) ? ' dead' : '');
    r.rq = q;                                     // V10 U4: the request its readiness verdict is for
    b.innerHTML = rowHtml(r);
    b._k = rowKey(r);
    b._mv = Date.now();                           // a row that has just appeared: see tapTooSoon
    b._r = r;                                     // (V10 U3: the ladder's filter chips read the row's facts)
    b.onclick = () => play(r, q, ctx);
    if (r.tg && !r.tglink && G.TNShelf && TN.attachMenu) TN.attachMenu(b, () => G.TNShelf.menuFor(r.tg, q));      // 11.15: tie the file to a title
    r.el = b;
    return b;
  }
  // RD start: one Real-Debrid row -> {url, mime} | {bad: 'rd_notcached' | 'rd_gone' | ... | 'rd_temp', why, pack}. rd_temp says
  // nothing about the link (Real-Debrid or the line did not answer): the row is never marked for it.
  // An add-on's /resolve address is only the last way, and it is followed ONCE here: given to the player as it is, every
  // range request of the phone went through the add-on again (slow, and each one may add the torrent at Real-Debrid)
  const rdRow = (x) => (x.hash && !x.url && x.fi == null && x.fileIdx >= 0 ? Object.assign({}, x, {fi: x.fileIdx}) : x);
  async function rdResolve(x, signal, o) {
    const Rv = G.TNRdv, n = o.n || '';
    const on = (st, why) => { perfMark(st + n, why == null ? undefined : String(why)); if (st === 'rd_again' && o.say) o.say(t('src_rdc_slow')); };
    const v = await Rv.resolve(rdRow(x), {timeout: 9000, want: o.want, signal, on, recheck: o.recheck, failed: o.failed}).catch(() => null);
    perfMark('rd' + n, {x: v ? String(v.v || '') + (v.fallback ? '_' + String(v.why || 'temp') : '') : 'none'});
    if (signal && signal.aborted) return {bad: 'rd_temp', why: 'aborted'};
    if (v && ({removed: 1, gone: 1, notcached: 1, placeholder: 1})[v.v]) return {bad: 'rd_' + v.v, why: v.why, pack: v.why === 'pack_no_match' || v.why === 'file_mismatch'};
    if (v && v.play && !v.fallback) { x.rdOk = true; return {url: v.play, mime: (v.file && v.file.mime) || ''}; }
    const url = x.url ? (v && v.play) || Rv.swapToken(x.url, TN.get('rd_token', '')) : '';
    if (!url || o.failed) return {bad: 'rd_temp', why: (v && v.why) || 'none'};
    if (o.say) o.say(t('src_rdc_addon'));
    const f = await finalUrl(url, signal, x);
    perfMark('rd_addon' + n, f.url ? 'ok' : f.bad);
    return f.url ? f : {bad: f.bad, why: (v && v.why) || 'none'};
  }
  async function finalUrl(url, signal, x) {
    const ctl = new AbortController(), off = () => ctl.abort(), to = setTimeout(off, 15000), t0 = Date.now();
    if (signal) signal.addEventListener('abort', off, {once: true});
    try {
      const r = await fetch(url, {headers: {Range: 'bytes=0-1'}, credentials: 'omit', referrerPolicy: 'no-referrer', signal: ctl.signal, cache: 'no-store'});
      const cr = /\/(\d+)\s*$/.exec(r.headers.get('content-range') || ''), fin = r.url || url;
      const pf = preflightOutcome(r.status, placeholderWhy({url, final: fin, size: cr ? +cr[1] : 0, want: Number(x.size) || 0}));
      if (pf.bad) return {bad: pf.bad};
      return pf.good ? {url: fin} : {bad: 'rd_temp'};
    } catch (e) {
      // refused at once = an add-on that lets no page read it: its address as it is, as before. Silence = not now
      return Date.now() - t0 < 14000 && !(signal && signal.aborted) ? {url} : {bad: 'rd_temp'};
    } finally { clearTimeout(to); ctl.abort(); if (signal) signal.removeEventListener('abort', off); }
  }
  const titleOf = (q) => (q.title || '') + (q.type === 'tv' ? ' ' + epCode(q) : '');
  // V10 P5: the readiness verdict of one row for one request - the ONLY source of a readiness mark (no request, no guess).
  // {state, why, until}. state: 'ready' starts at once (why: kept = a Real-Debrid address in hand | tested = its test
  // answered) | 'cached' Real-Debrid confirmed it, the address is fetched at the press (why: rd_ok) | 'preparing' it is
  // being resolved now | 'dead' (why: the reason) | '' nothing is known = NO mark. An add-on's "cached" label alone is ''
  const TESTED_MS = 600000;
  function readyOf(r, q) {
    const out = (state, why, until) => ({state, why: why || '', until: until || 0});
    if (!r) return out('');
    const p = r.probe || null, Rv = G.TNRdv;
    if (r.dead || (p && p.ok === false)) return out('dead', (p && p.why) || 'failed');
    const rd = !!(Rv && !r.tg && TN.get('rd_token', '') && Rv.rdFlagged(r) && Rv.hashOf(r));
    if (rd) {
      const k = Rv.ready ? Rv.ready(r, q) : null;
      if (k) return out('ready', 'kept', k.until);
      const st = Rv.state(r);
      if (st.state === 'rejected') return tbHas(r) ? out('cached', 'tb_ok') : out('dead', st.why);
      if (Rv.preparing && Rv.preparing(r)) return out('preparing');
      return st.state === 'verified' ? out('cached', 'rd_ok') : tbHas(r) ? out('cached', 'tb_ok') : out('');
    }
    // a test is an answer about then: a web address may have ended since (a Telegram file stays)
    if (!p || p.ok !== true) return r.hash && !r.url && tbHas(r) ? out('cached', 'tb_ok') : out('');
    if (r.tg) return out('ready', 'tested');
    const until = (p.at || 0) + TESTED_MS;
    return (r.url || r.drive) && until > Date.now() ? out('ready', 'tested', until) : out('');
  }
  // the same for a title (a Home / history card, "resume", the next episode): the row last made ready or played for it
  // in this session; state '' when there is none. key = keyOf(request) or the request
  const readyRows = new Map();
  function noteReady(q, r) {
    const k = keyOf(q);
    if (!k) return;
    readyRows.delete(k); readyRows.set(k, {r, q});
    if (readyRows.size > 40) readyRows.delete(readyRows.keys().next().value);
    try { if (TN.emit) TN.emit('ready', {key: k}); } catch (e) { /* nobody listens */ }
  }
  function readyTitle(key) { const x = readyRows.get(typeof key === 'string' ? key : keyOf(key || {})); return x ? readyOf(x.r, x.q) : {state: '', why: '', until: 0}; }
  // resolve a Real-Debrid row ahead of the press (rdv.js prepare; flag `preresolve`), then read its first 128 KB: an
  // address that does not answer is not "ready". -> the verdict after it
  async function prepare(r, q, signal) {
    const Rv = G.TNRdv;
    if (!r || r.tg || !Rv || !Rv.prepare || !Rv.rdFlagged(r) || !Rv.hashOf(r)) return readyOf(r, q);
    const k = await Rv.prepare(r, {want: q, signal}).catch(() => null);
    if (k && !(r.prep && r.prep.url === k.url)) {
      let lean = false;
      try { lean = !!navigator.connection.saveData; } catch (e) { /* unknown */ }
      const pb = lean || (signal && signal.aborted) ? null : await probeUrl(k.url, signal, -1).catch(() => null);
      if (pb && pb.ok === false && !(signal && signal.aborted)) { await Promise.resolve(Rv.unready(r)).catch(() => null); return readyOf(r, q); }
      r.prep = {url: k.url, probe: pb && pb.ok === true ? pb : null};
    }
    if (k) noteReady(q, r);
    return readyOf(r, q);
  }
  // V10 TORBOX: the second debrid account (torbox.js; its own switch tb_enabled, off = nothing here runs)
  const tbSet = () => String(TN.get('tb_enabled', false)) === 'true' && !!TN.get('tb_token', '');
  async function tbOf() {
    if (!tbSet()) return null;
    if (!G.TNTorBox) await Promise.resolve(TN.loadScript('torbox.js')).catch(() => null);
    return G.TNTorBox && G.TNTorBox.on() ? G.TNTorBox : null;
  }
  const tbRow = (r) => { const k = !r.hash && G.TNRdv ? G.TNRdv.hashOf(r) : null; return {hash: tbHash(r), file: r.file || '', fileIdx: r.hash ? r.fileIdx : k && k.fi != null ? k.fi : -1}; };
  // 11.16.0: a file of the viewer's own TorBox / Real-Debrid account (row.lazy): its address is asked for at the press
  async function lazyOpen(r, q, io) {
    if (r.lazy.by === 'torbox') await tbOf();
    const P = await TN.provider(r.lazy.by);
    if (!P || !P.openItem) throw new Error(r.lazy.by);
    return P.openItem(r.lazy, Object.assign({want: q}, io || {}));
  }
  // a row Real-Debrid cannot play -> TorBox's address, or null (only what TorBox already has ready)
  async function tbTry(r, q, signal) {
    const B = tbHash(r) ? await tbOf() : null;
    if (!B) return null;
    const end = Date.now() + 8000;                 // bounded, as the Real-Debrid way: past it what was added is deleted
    const sig = {get aborted() { return Date.now() > end || !!(signal && signal.aborted); }};
    return withTimeout(B.resolve(tbRow(r), {want: q, signal: sig}), 8000).catch(() => null);
  }
  // an info-hash row through the account that has it; rd(x) = the Real-Debrid way
  async function debrid(r, q, signal, rd, cuts) {
    const B = await tbOf();
    return B ? B.play(tbRow(r), {want: q, signal, rd, cuts, rdKnown: rdVerified(r)}) : rd({});
  }
  // V10 P4: the player opens at the press, the Real-Debrid address is found inside it (linkspec flag `playerfirst`)
  const playerFirst = () => { try { return !!(G.TNLink && G.TNLink.flag('playerfirst', TN.get('link_v10_playerfirst', null))); } catch (e) { return false; } };
  // V10 P6: the pressed link and the next one are opened together (linkspec flag `race`); see raceRow in play()
  const raceOn = () => { try { return !!(G.TNLink && G.TNLink.flag('race', TN.get('link_v10_race', null))); } catch (e) { return false; } };
  // row -> playing. ctx = {rows: the list on the screen (for "next link" when this one fails), tries}
  // 11.16.0: a magnet address from anywhere (pasted, shared to the app, a list of the viewer) -> the same row as any torrent:
  // Real-Debrid, TorBox or this device, whichever can. -> false when it is no magnet
  async function playMagnet(url, title, q) {
    if (!G.TNTorrent && TN.load) await Promise.resolve(TN.load('torrent')).catch(() => null);
    const T = tor(), m = T ? T.parseMagnet(url) : null;
    if (!m) return false;
    const name = String(title || m.dn || '').trim() || 'Torrent', r = pure.parseStream({url, title: name}, '');
    if (!r.hash) return false;
    r.label = name;
    await play(r, Object.assign({title: name}, q));
    return true;
  }
  async function play(r, q, ctx) {
    try { return await playRow(r, q, ctx); } finally { const V = v10ui(); if (V && V.stageEnd) V.stageEnd(r); }   // V10: no "finding the link" on a press that ended without a player
  }
  async function playRow(r, q, ctx) {
    ctx = ctx || {};
    q = q || {};
    // 6.7.5: the compatibility engine's sound is unlocked inside the tap itself (iPhone), before anything is awaited
    try { const C = G.TNCompat; if (C && C.unlock) C.unlock(); } catch (e) { /* no engine loaded */ }
    // 7.1.2: an uncached RD row is never taken by an automatic move; a click asks first (default No)
    let agreed = rdAutoOwn(r), asked = false;      // V10 TORBOX: false = only TorBox may play it; Real-Debrid would start a download
    // RD start: an info-hash row with a Real-Debrid account is "not known", not "not ready": a press checks it (a torrent
    // that is not ready is deleted again) and only then offers the download
    const rdTok = !r.tg && (r.hash || r.status === 'cached' || r.status === 'rd') && TN.get('rd_token', '');
    if (rdTok && !G.TNRdv && TN.load) await Promise.resolve(TN.load('rdv')).catch(() => null);
    if (rdTok && !ctx.auto && r.hash && !r.url && G.TNRdv) { /* checked inside the player (rdInside) */ } else if (!rdAuto(r)) {
      if (ctx.auto) return pick(q);
      // V10 TORBOX: asked before the question (its cache check adds nothing); TorBox alone never starts a download
      const B = tbHash(r) ? await tbOf() : null;
      const sheet = document.getElementById('src_list');
      if (B) await withTimeout(B.warm([tbHash(r)]), 2500).catch(() => null);
      if (B && sheet && !document.body.contains(sheet)) return;      // the viewer left the list meanwhile
      // (11.16.0: no Real-Debrid account: nothing to download there, so nothing to ask)
      const go = tbHas(r) || (r.hash && !r.url && !TN.get('rd_token', '')) ? true
        : TN.confirm ? await TN.confirm({title: t('src_rd_nr_t'), text: t('src_rd_nr'), ok: t('src_rd_nr_ok'), danger: true}) : false;
      if (!go) return;
      agreed = !tbHas(r); asked = !!rdTok;
    }
    // 6.7.0: an APP row (official app / site of a service) never reaches the player.
    // 6.7.5: inside the apps it opens the app's own in-app official player (watch.openApp, as before); in a plain
    // browser it is information ("available on X") - nothing opens, nothing leaves the page
    if (r.kind === 'app') {
      const name = r.label || (r.svc && r.svc.name) || '';
      if (inShell() && r.svc) {
        const w = await TN.provider('watch').catch(() => null);
        if (w && w.openApp && w.openApp(r.svc, q.title)) return;
      }
      note(t('src_app_info', name));
      return;
    }
    // 6.7.5: a link nothing on this device can play says why - never a dead click, never another site
    const cant = unplayable(r, devEnv());
    if (cant && r.addonErr) { note(addonErrText(r)); return; }
    if (cant) { note(t(cant === 'needdm' ? 'src_no_needdm' : cant === 'external' ? 'src_no_external' : cant === 'format' ? 'src_no_format' : 'src_no_noplay')); return; }
    // V10 U3 (press feedback): from here the press waits for the network - the pressed row says so at once
    // (a row that must first be resolved over the network lets the label be painted - one frame; a direct link, a
    // Telegram file or an embed opens the player at once, which is its feedback)
    { const V = v10ui(); if (V && V.stage) { try { V.stage(r.el, 'resolve', r); if (!r.url && !r.tg && !r.yt && !r.dm && V.painted) await V.painted(); } catch (e) { /* no label */ } } }
    // V10 P5: the row is being resolved ahead - that run becomes this press's run before the sheet's work is stopped
    if (G.TNRdv && G.TNRdv.adopt) G.TNRdv.adopt(r);
    // 6.1.4: the links sheet stays under the player - its speed reading and link tests stop now, so they do not
    // compete with the stream (Telegram queue, bandwidth) or start another link when they finish
    if (ctx.onPlay) { try { ctx.onPlay(); } catch (e) { /* the sheet is gone */ } }
    const perf = perfBegin(r, q);
    // 6.7.5: YouTube / Dailymotion play in their official embedded players INSIDE our player (the embed contract)
    let em = null;
    if (r.yt) em = {kind: 'youtube', id: String(r.yt)}; else em = embedOf(r, embedCan);
    if (!em && r.open && !r.url && !r.tg && !r.hash && !r.drive) return r.open();
    // 6.7.1: the rows already tried are never tried again; an alternate copy keeps its parent hit's position
    const tried = new Set(ctx.tried || []); tried.add(r);
    const ok = (x) => !tried.has(x) && playable(x) && !x.yt && !x.dm && !(x.probe && x.probe.ok === false) && rdAuto(x);
    const rest = (ctx.rows || []).filter((x) => x !== r && ok(x));
    const own = (ctx.rows || []).indexOf(r);
    const at = own >= 0 ? own : (typeof ctx.at === 'number' ? ctx.at : -1);
    // 6.7.1: the other copies of the same release (dedup alternates) first, then the next rows of the list
    const alts = (r.alts || []).filter(ok);
    // 6.7.6: the list is grouped by source, so a link known to play in another source (played / tested OK / cached)
    // comes before the untested next rows of this source - else the 5-link chain never leaves the first group
    const known = (x) => x.verified || x.rdOk || (x.probe && x.probe.ok === true) || (x.status === 'cached' && !rdPending(x));
    const cross = rest.filter((x) => !ctx.like && x.group !== r.group && known(x) && alts.indexOf(x) < 0);
    let after = alts.concat(cross, rest.filter((x) => (ctx.rows || []).indexOf(x) > at && cross.indexOf(x) < 0));
    // RD start: after a Real-Debrid link the next ones keep its picture quality as far as possible (the list's own order
    // within the same distance)
    if (rdTok && Number(r.quality) > 0) {
      const lv = (x) => { const k = Number(x.quality) || 0; return k ? [480, 720, 1080, 2160].filter((z) => z <= k).length : -1; };
      const far = (x) => (lv(x) < 0 ? 2 : Math.abs(lv(x) - lv(r)));
      after = after.map((x, i) => [far(x), i, x]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map((a) => a[2]);
    }
    if (iosDev()) after = after.filter((x) => !engineOnly(x)).concat(after.filter(engineOnly));      // B1: on an iPhone the files Safari plays go first
    // V10 P6 (flag `race`): the next link of the chain is opened beside the pressed one: its address, then its first
    // 128 KB. The pressed link keeps its place as long as it answers; the second one takes over when it fails or gives
    // no byte for 2 s (startctl.js). A picture, or leaving, ends it: requests stop and a torrent added for it is deleted.
    // An info-hash / P2P row is never opened ahead; an [RD+] row only when the add-on calls it cached (rdv.js second)
    const race = raceOn(), seconds = [];
    let settled = false;
    const raceRow = async (x, sig) => {
      const Rv = G.TNRdv;
      if (G.TNP2P && G.TNP2P.routeOf(x) === 'p2p') return {cold: true};
      const rec = {x, mine: false, over: false, live: null}, st = {r: null, live: false};
      if (x.tg || !x.url) return {cold: true};
      let url = x.url, mime = '';
      const rdx = rdResolveRow(x);
      seconds.push(rec);
      if (rdx) {
        const h = Rv.hashOf(x), h0 = Rv.hashOf(r);
        // (another file of the pressed row's torrent: dropping one would delete the other)
        if (x.status !== 'cached' || !Rv.second || !h || (h0 && h0.ih === h.ih)) return {cold: true};
        const ac = new AbortController(), stop = () => ac.abort(), tm = setTimeout(stop, 8000);
        if (sig) { if (sig.aborted) stop(); else sig.addEventListener('abort', stop, {once: true}); }
        const k = await Rv.second(x, {want: q, signal: ac.signal}).catch(() => null);
        clearTimeout(tm);
        if (!k) return {cold: true};
        rec.mine = k.mine;
        if (rec.over) { if (k.mine && !rec.keep) Rv.unready(x); return {cold: true}; }
        url = k.url; mime = k.mime || '';
      }
      const out = Object.assign(srcOf(x), {url, mime});
      const done = (r, live) => { st.r = r; st.live = live; return r; };
      const p = x.probe;
      if (/\.m3u8(\?|#|$)/i.test(url) || (!rdx && p && p.ok === true && p.at && Date.now() - p.at < PROBE_FRESH_MS)) { done({state: 'unknown'}, !!(p && p.ok === true)); out.pre = null; } else {
        out.pre = probeUrl(url, sig, !rdx && viaAddon(x) ? Number(x.size) || 0 : -1).catch(() => null).then((pb) => {
          const r = preOutcome(pb);
          if (pb && pb.ok !== false) r.probe = probeOut(pb, canType);
          return done(r, !!pb && (pb.ok === true || (pb.ok === null && rdx)));
        });
      }
      rec.live = Promise.resolve(out.pre).then(() => (st.live ? 'ok' : st.r.state === 'bad' ? 'bad' : 'timeout'));
      // the chain takes it now: the bytes already read travel with it, nothing is asked twice
      out.settle = () => {
        if (st.r && st.r.state === 'bad') { if (rec.mine && !rec.over) Rv.unready(x); rec.over = true; return {bad: st.r.why || 'failed'}; }
        rec.over = true;
        if (rdx) { Rv.used(x); x.rdOk = true; }
        return st.r ? {pre: null, probe: st.r.probe || out.probe} : null;
      };
      return out;
    };
    // nx = the row a new press goes on with: what was opened for it stays
    const raceEnd = (nx) => {
      settled = true;
      if (!race) return;
      const Rv = G.TNRdv;
      if (nx && Rv && Rv.adopt) Rv.adopt(nx);
      seconds.forEach((c) => { if (c.over) return; c.over = true; c.keep = c.x === nx; if (c.mine && !c.keep) Promise.resolve(Rv.unready(c.x)).catch(() => null); });
      seconds.length = 0;
      chain.stopWarm();
    };
    // 6.7.2: a link that failed is remembered (and counted against its source) before the next one is tried
    // 6.7.4: also in the link-test cache, so the list shows it as a dead link for the next 20 minutes
    const failRow = (x, why) => {
      const k = rowKey(x);
      if (why === 'rd_temp') return;                 // RD start: Real-Debrid did not answer: not the link's fault
      if (x.rdOk && x.hash && !x.url && why === 'failed') why = 'rd_failed';      // it came through Real-Debrid, not from this device's engine
      if (why === 'tb_failed') return;             // V10 TORBOX: the account (a limit, a 429) said no: not a bad link
      const viaTb = !!(G.TNTorBox && tbHash(x) && G.TNTorBox.ready(tbRow(x), q));
      if (why === 'p2p_slow' && G.TNP2P && G.TNP2P.v10()) return;      // V10 P8: a torrent left for a faster link is not a bad one
      if (race && why === 'first_byte') return;     // V10 P6: slow now, not dead: nothing is remembered against it
      if (viaTb) { G.TNTorBox.forget(tbRow(x), q).catch(() => null); if (!x.url) { x.probe = {ok: false, status: 0, why: 'failed'}; return; } }   // its address is not handed out again; the swarm was never touched
      // livecheck fix: a torrent row (no url) fails only on this device's engine (the player reports 'failed' / an
      // http code for the local stream): that is a P2P failure, never the link's or RD's
      if (G.TNTorrent && G.TNTorrent.isTorrent(x) && !/^(p2p|rd)_/.test(String(why || ''))) why = 'p2p_failed';
      // 7.2: a P2P open failure is stored on the P2P route only; a reason about this device (engine missing / not
      // running, WebTorrent with no url) charges neither the link nor the owner's source, and leaves the RD route alone
      if (/^p2p_/.test(String(why || ''))) {
        const w = String(why).replace(/^p2p_/, ''), devWhy = G.TNTorrent && G.TNTorrent.DEVICE_WHY ? G.TNTorrent.DEVICE_WHY.indexOf(w) >= 0 : w === 'engine_error';
        mem.put(k, false, why, 'p2p');
        x.p2p = {state: devWhy ? 'pending' : 'rejected', why: w, at: Date.now()};
        if (!devWhy) health.note(x.from, false);
        return;
      }
      mem.put(k, false, why); links.put(k, {ok: false, status: 0}); health.note(x.from, false); x.probe = {ok: false, status: 0, why};
    };
    const fail = (why) => chain.fail(why);
    // 6.7.4: the links the player can move to by itself, without leaving (linkChain): an address or a Telegram file.
    // A torrent that Real-Debrid still has to fetch needs the sheet of the list, so it stays with alt()
    const srcOf = (x) => {
      const xp = x.probe || {};
      // 6.7.5 (S2): what is known of the link travels with it - the test result (codec facts, when it answered) and
      // the timer id. pre is null here: a chained link was checked just before it is handed over (resolve below)
      return {url: x.url || '', tg: x.tg || null, mime: '', size: x.size, release: x.label, embeddedHe: !!(xp.sniff && xp.sniff.subs && xp.sniff.he),
        bitrate: Number(x.size) > 0 && Number(q.runtime) > 0 ? Math.round(Number(x.size) * 8 / (Number(q.runtime) * 60)) : 0,
        probe: probeOut(x.probe, canType), pre: null, perf};
    };
    let rdN = 1;
    const chain = linkChain({first: r, used: ctx.tries || 0, max: CHAIN_MAX, onBad: failRow, noWarm: (x) => !!(G.TNRdv && G.TNRdv.rdFlagged(x) && G.TNRdv.hashOf(x)),
      ahead: race ? raceRow : null,
      // 7.0.2 fix: a pending RD row stays in the chain - its resolve below IS the RD check (a pending verdict is
      // permanent for anything not in the account, since background checks never add)
      // 7.2: a torrent row joins only when this device's engine verified it (torrent.js routeOf)
      rows: after.filter((x) => ((x.url || x.tg || x.lazy) && x.status !== 'external' && x.status !== 'torrent') || (G.TNP2P && G.TNP2P.routeOf(x) === 'p2p') || tbHas(x)),
      resolve: async (x, sig, ahead) => {               // ahead = warmed, not taken yet: TorBox is left for the move itself ({cold})
        const Rv = G.TNRdv;
        if (x.lazy && !x.url) { if (ahead) return {cold: true}; const f = await lazyOpen(x, q, {signal: sig}).catch(() => null); return f ? Object.assign(srcOf(x), {url: f.url, mime: f.mime || ''}) : {bad: 'failed'}; }
        if (tbHas(x) && ahead) return {cold: true};
        if (tbHas(x) && (!x.url || (x.status !== 'cached' && !rdVerified(x)))) {      // V10 TORBOX: ready there, not known at Real-Debrid
          const f = await tbTry(x, q, sig);
          if (f) return Object.assign(srcOf(x), {url: f.url});
          if (!rdAutoOwn(x)) return {bad: 'tb_failed'};       // never on to Real-Debrid by itself: that would start a download there
        }
        if (!x.url && !x.tg && !(G.TNP2P && G.TNP2P.routeOf(x) === 'p2p')) return {bad: 'tb_failed'};
        // 7.2: a P2P-verified torrent row opens on this device's engine (never through RD: that would start an RD download)
        if (G.TNP2P && G.TNP2P.routeOf(x) === 'p2p') {
          const op = await G.TNP2P.open(x).catch(() => ({why: 'engine_error'}));
          return op && op.url ? Object.assign(srcOf(x), {url: op.url, p2p: true, close: typeof op.close === 'function' ? op.close : null}) : {bad: 'p2p_' + ((op && op.why) || 'engine_error')};
        }
        if (Rv && Rv.rdFlagged(x) && Rv.hashOf(x) && TN.get('rd_token', '')) {   // 7.0.2: verified RD url, never the stale add-on /resolve
          const v = await rdResolve(x, sig, {want: q, n: ++rdN});
          if (v.pack) { x.probe = {ok: false, status: 0, why: 'pack'}; return {bad: 'rd_temp'}; }
          if (v.bad && v.bad !== 'rd_temp') { if (ahead && tbSet()) return {cold: true}; const f = await tbTry(x, q, sig); if (f) return Object.assign(srcOf(x), {url: f.url}); }   // V10 TORBOX
          return v.bad ? {bad: v.bad} : Object.assign(srcOf(x), {url: v.url, mime: v.mime || '', probe: null, pre: startPre(x, v.url)});
        }
        if (x.url && viaAddon(x) && !mem.good(rowKey(x))) {
          const pf = await preflight(x);
          if (pf.bad) return {bad: pf.bad};
          if (pf.good) { mem.put(rowKey(x), true); health.note(x.from, true); }
        }
        return srcOf(x);
      }});
    // 7.0.3 (fast start, design_faststart F3/F22): the next two links are checked ahead under the chain's own signal,
    // 1.5 s after the click (the first link's bytes go first), so a fail-over finds its link already resolved
    setTimeout(() => { try { if (!race) chain.warm(2); else if (!settled) chain.warm(1); } catch (e) { /* nothing to warm */ } }, 1500);
    // only a real failure (a reason is given: the check before playing, or the player through links.next) counts
    // against the link; "next link" on the codec / no-sound card or by hand, while the stream plays, is not a failure.
    // The next row is the first one neither this call nor the player's own moves have tried
    const alt = after.length ? (why) => {
      if (typeof why === 'string' && why) chain.fail(why);
      const nx = after.find((x) => !chain.tried().has(x));
      raceEnd(nx);
      if (!nx) return pick(q);
      return play(nx, q, {auto: true, like: ctx.like, rows: ctx.rows, tries: chain.n(), onPlay: ctx.onPlay, signal: ctx.signal, tried: [...new Set([...tried, ...chain.tried()])], at});
    } : null;
    const next = alt ? () => alt() : null;
    const key = keyOf(q);
    const history = key ? {key, label: (q.title || '') + (q.type === 'tv' ? ' · ' + t('src_ep', q.season + 'x' + q.episode) : ''), thumb: q.poster || '',
      fanart: q.backdrop || '', plot: q.plot || '',
      play: q.type === 'movie' && q.id ? 'plugin://plugin.video.nova/?' + new URLSearchParams({a: 'play', m: 'movie', id: String(q.id), q: q.title || ''}) : ''} : null;
    // the links the player may move to by itself (see linkChain); the same object for a file and for an embed
    const hand = {
      links: {
        next: (why, opt) => (race ? chain.next(why, opt).then((x) => { if (x) { settled = false; chain.warm(1); } return x; }) : chain.next(why, opt)),
        race, settle: () => raceEnd(),
        // 7.0.3 (fast start): how many links are left in the chain (the player's last-net timers), and the warm-up
        left: () => chain.left(),
        warm: (k) => chain.warm(k),
        online: () => netReach(),
        // RD start: the link that plays now, from a new address of the same file (player.js tryFresh)
        canFresh: () => { const c = chain.current() || r; return !!(G.TNRdv && !c.tg && c.rdOk && TN.get('rd_token', '')); },
        fresh: async (bad) => {
          const c = chain.current() || r, v = await rdResolve(c, null, {want: q, failed: bad, n: '_f'});
          return v.bad || v.url === bad ? null : {url: v.url, pre: startPre(c, v.url)};
        },
        judge: (m) => { const c = chain.current() || r; return playedWhy({duration: m && m.duration, runtime: q.runtime, want: c.size, addon: viaAddon(c)}); },
        played: (m) => {
          const c = chain.current() || r, d = Number(m && m.duration) || 0;
          if (d > 0 && d < 300) return;             // too short to be the film: never remembered as good
          mem.put(rowKey(c), true); health.note(c.from, true);
          noteReady(q, c);                          // V10 P5: "resume" of this title can say whether its link is still in hand
        },
        // V10 U4: the source strip of the player (v10.js stripPick): the rows it may move to, best first, with the
        // readiness verdict of each (no request) and the same badges as the list; jump(row) = the viewer's choice
        board: () => {
          const c = chain.current() || r;
          const can = (x) => x === c || (playable(x) && !x.yt && !x.dm && rdAuto(x) && (((x.url || x.tg || x.lazy) && x.status !== 'external' && x.status !== 'torrent') || !!(G.TNP2P && G.TNP2P.routeOf(x) === 'p2p') || tbHas(x)));
          return [...new Set([c].concat(ctx.rows || [], r))].filter(can).map((x) => { const P = rowParts(x); return {row: x, now: x === c, ready: readyOf(x, q), q: P.q, size: P.size, lang: P.lang, from: P.from, name: x.label || x.from || ''}; });
        },
        verdict: (x) => readyOf(x, q),
        jump: (x, opt) => chain.jump(x, opt && opt.signal, async (y, sig) => {
          const Rv = G.TNRdv, k = Rv && Rv.ready && !y.tg && Rv.rdFlagged(y) && Rv.hashOf(y) ? Rv.ready(y, q) : null;
          if (k) { Rv.used(y); y.rdOk = true; return Object.assign(srcOf(y), {url: k.url, mime: k.mime || '', probe: null}); }
          return y.url && !rdResolveRow(y) && (await scoutRow(y, {signal: sig})) === 'bad' ? {bad: 'failed'} : null;
        }),
        more: () => chain.n() < CHAIN_MAX && after.some((x) => !chain.tried().has(x)),
        peek: () => chain.peek().map((x) => ({kind: G.TNP2P && G.TNP2P.v10() && G.TNP2P.routeOf(x) === 'p2p' ? 'p2p' : x.tg ? 'tg' : /\.m3u8(\?|$)/i.test(String(x.url || '')) ? 'hls' : 'file', status: x.status || ''})),
        // 7.0.2: the quiet check the start controller asks for (idx 1 = the first row peek() gives)
        scout: (idx, so) => {
          const x = chain.peek()[(Number(idx) || 1) - 1], c = race ? seconds.find((y) => y.x === x && !y.over) : null;
          if (c && c.live) return c.live;             // V10 P6: its first bytes are being read already
          return race && x && rdResolveRow(x) ? 'timeout' : scoutRow(x, so);
        },
      },
    };
    if (em) {
      // our own player hosts the official embed in place of <video>: the same toolbar, resume point, subtitle overlay
      // and next-link moves. Nothing is opened outside the app, whatever happens.
      const pl = await TN.provider('player').catch(() => null);
      if (!pl || !pl.open) {
        // the player module did not load: YouTube's embed inside the app's own sheet (yt.js), else one clear line
        if (em.kind === 'youtube') { const yt = await TN.provider('yt').catch(() => null); if (yt && yt.play) return yt.play({id: em.id, title: r.label}); }
        note(t('src_no_embed'));
        return;
      }
      perfMark('pre', {x: 'skipped'}); perfMark('link_ready');
      // the film's own resume point and history entry only for a row that is the film itself (nothing said against it
      // and its length is known to fit): a clip, a trailer or a row of unknown length keeps its own place
      const own = (em.kind === 'youtube' ? 'yt:' : 'dm:') + em.id;
      const film = !!key && embedIsFilm(r, q);
      return pl.open({embed: em, url: '', title: film ? q.title || r.label : r.label || q.title, sub: q.type === 'tv' ? epCode(q) : (q.year ? String(q.year) : ''),
        resumeKey: film ? key : own, poster: q.poster,
        meta: Object.assign({}, q, {release: r.label, embeddedHe: false}), perf, probe: null, pre: null,
        back: () => pick(q), alt, autoAlt: !!alt && (ctx.tries || 0) < 5, links: hand.links,
        next: q.type === 'tv' ? () => nextEpisode(q) : null, history: film ? history : null});
    }
    let url = r.url || '', mime = '';
    // 7.0.2 (design_rd B6): an RD row is played from its verified RD url (the click IS the check).
    // RD start: the player opens at the press and the address is found inside it (player.js o.wait): the viewer sees
    // what happens, can leave or choose another link, and a link that is not ready is followed by the next ready one
    const Rv = G.TNRdv;
    const isRd = !!(Rv && Rv.rdFlagged(r) && Rv.hashOf(r) && TN.get('rd_token', ''));
    const kept = isRd && Rv.ready ? Rv.ready(r, q) : null;          // V10 P5: resolved ahead (or a moment ago): no request
    let waitRd = null, tb = null;
    if (r.lazy && !url) waitRd = lazyInside; else if (kept) { url = kept.url; mime = kept.mime; r.rdOk = true; Rv.used(r); perfMark('rd', {x: 'kept'}); }
    else if (!agreed && TN.get('rd_token', '')) {        // V10 TORBOX: TorBox alone may play it; when it cannot, the viewer is asked as without it
      const sheet = document.getElementById('src_list'), left = () => !!sheet && !document.body.contains(sheet);
      tb = await tbTry(r, q, {get aborted() { return left(); }});
      if (left()) return raceEnd();
      if (!tb && !ctx.auto && r.hash && !r.url && G.TNRdv) {
        agreed = true;                              // 10.0.5: an unverified hash row TorBox cannot play: Real-Debrid checks it inside the player (no re-entry of playRow)
      } else if (!tb) {
        perfFail('tb_error');
        if (ctx.auto && alt && (ctx.tries || 0) < 5) return alt();
        raceEnd();
        if (G.TNTorBox) G.TNTorBox.miss(tbHash(r));
        return ctx.auto ? pick(q) : playRow(r, q, ctx);
      } else { url = tb.url; perfMark('rd', {x: 'tb'}); }
    } else if (isRd && url && tbHas(r) && r.status !== 'cached' && !rdVerified(r)) {      // V10 TORBOX: ready there, a download at Real-Debrid
      tb = await tbTry(r, q);
      if (tb) { url = tb.url; perfMark('rd', {x: 'tb'}); }
    }
    // RD start: every Real-Debrid row starts inside the open player (was the flag `playerfirst`)
    if (!kept && !tb && !r.lazy && (url ? isRd : !!r.hash && !!TN.get('rd_token', ''))) waitRd = (io) => rdInside(io);
    if (race && !kept && !(r.probe && r.probe.ok === true && Date.now() - (r.probe.at || 0) < PROBE_FRESH_MS)) chain.warm(1);
    // the player is open from the press; the Real-Debrid address is found inside it. -> player.js o.wait's answer
    async function rdInside(io) {
      io.say(t('src_rdc_check'));
      TN.provider('compat').then((c) => { if (c && c.warm && !(TN.isTv && TN.isTv())) c.warm(); }).catch(() => null);   // the engine an MKV needs loads meanwhile
      if (asked) return rdWait(io);                 // the viewer asked for the download of a link known not to be ready
      const v = await rdResolve(r, io.signal, {want: q, recheck: !ctx.auto, say: io.say, n: ''});
      if (io.signal.aborted) return null;            // the viewer left: the add-on's address is not asked either
      if (v.bad && v.bad !== 'rd_temp' && !v.pack) {               // V10 TORBOX: ready there, not at Real-Debrid
        const f2 = await tbTry(r, q, io.signal);
        if (io.signal.aborted) return null;
        if (f2) { perfMark('link_ready'); return {url: f2.url, pre: startPre(r, f2.url, (why) => fail(why))}; }
      }
      if (v.bad) {
        const temp = v.bad === 'rd_temp', account = /^account/.test(v.why || '');
        if (v.pack) r.probe = {ok: false, status: 0, why: 'pack'}; else failRow(r, v.bad);
        return {bad: v.bad, text: v.pack ? t('src_why_pack') : account ? t('src_rdc_acct', String(v.why).replace(/\D+/g, '')) : t(temp ? 'src_rdc_noans' : v.bad === 'rd_notcached' ? 'src_rdc_nr' : 'src_rdc_gone'),
          more: (temp ? [{label: t('src_rdc_again'), wait: rdInside}] : v.bad === 'rd_notcached' ? [{label: t('src_rdc_wait'), wait: rdWait}] : []).concat(account || !v.pack ? await moreWays() : [])};
      }
      perfMark('link_ready');
      return {url: v.url, mime: v.mime || '', pre: startPre(r, v.url, (why) => fail(why))};
    }
    async function lazyInside(io) {
      io.say(t('src_rdc_check'));
      try {
        const f = await lazyOpen(r, q, io);
        if (io.signal.aborted) return null;
        perfMark('link_ready');
        return {url: f.url, mime: f.mime || '', pre: startPre(r, f.url, (why) => fail(why))};
      } catch (e) {
        if (io.signal.aborted) return null;
        failRow(r, 'failed');
        return {bad: 'failed', text: (r.lazy.by === 'torbox' ? 'TorBox: ' : 'Real-Debrid: ') + (e && e.code && e.message ? e.message : safeMsg(e)), more: [{label: t('src_rdc_again'), wait: lazyInside}]};
      }
    }
    // 11.16.0: the ways on for a torrent no account has ready: TorBox downloads it (the viewer's press), or this device plays it
    async function moreWays() {
      const B = r.hash || tbHash(r) ? await tbOf() : null;
      return (B && B.fetchAll ? [{label: B.waitText(), wait: tbWait}] : []).concat(await devMore());
    }
    async function tbWait(io) {
      try {
        const B = await tbOf(), f = await B.fetchAll({hash: tbHash(r), trackers: r.trackers}, {want: q, say: io.say, signal: io.signal});
        perfMark('link_ready');
        return {url: f.url, pre: startPre(r, f.url, (why) => fail(why))};
      } catch (e) {
        if (io.signal.aborted) return null;
        return {bad: '', text: 'TorBox: ' + (e && e.code && e.message ? e.message : safeMsg(e)), stop: true, more: [{label: t('src_rdc_again'), wait: tbWait}].concat(await devMore())};
      }
    }
    // 11.16.0: the same torrent on this device's own engine (p2p.js), offered where an account cannot play it. The swarm is
    // joined only after the viewer's press and the notice
    async function devMore() {
      if (!r.hash || !G.TNTorrent || !G.TNTorrent.isTorrent(r)) return [];
      await TN.load('p2p').catch(() => null);
      return G.TNP2P && G.TNP2P.inside() ? [{label: t('src_dev_play'), wait: async (io) => ((await G.TNP2P.consent()) ? p2pInside(io) : {bad: '', text: t('src_why_p2p_p2p_notice'), stop: true, more: await devMore()})}] : [];
    }
    async function p2pInside(io) {
      const op = await G.TNP2P.open(r, {q, say: io.say, signal: io.signal}).catch(() => ({why: 'engine_error'}));
      if (io.signal.aborted) { if (op && op.close) op.close(); return null; }
      if (!op || !(op.url || op.tg)) {
        const why = 'p2p_' + ((op && op.why) || 'engine_error');
        failRow(r, why); perfMark('p2p', why);
        const none = /no_peers|no_browser_peers|no_metadata/.test(why);
        return {bad: why === 'p2p_aborted' ? '' : why, text: t(['src_why', why].join('_')) + (none ? '. ' + t('src_dev_none') : ''), stop: why === 'p2p_aborted', more: [{label: t('src_dev_again'), wait: p2pInside}]};
      }
      perfMark('p2p'); perfMark('link_ready');
      return {url: op.url || '', tg: op.tg || null, mime: op.mime || '', size: op.size, close: op.close};
    }
    // the viewer waits for Real-Debrid to fetch the file (up to 10 minutes; the player's Back ends it)
    async function rdWait(io) {
      io.say(t('src_rdc_check'));
      const rd = await TN.provider('rd').catch(() => null), h = Rv.hashOf(r);
      if (!rd || !h) return {bad: '', text: t('src_rdc_gone'), stop: true};
      try {
        const row = r.hash ? r : {hash: h.ih, fileIdx: h.fi == null ? -1 : h.fi};
        const f = await debrid(row, q, io.signal, (x) => rd.resolve(row, {say: (y) => (io.signal.aborted ? false : io.say(y)), signal: io.signal, maxWait: x.max || 600000, want: q}), false);
        if (Rv && Rv.keep && f.by !== 'tb') Rv.keep(r, q, f);
        perfMark('rd_wait', 'ok'); perfMark('link_ready');
        return {url: f.url, mime: f.mime, pre: startPre(r, f.url, (why) => fail(why))};
      } catch (e) {
        perfMark('rd_wait', String((e && e.code) || 'error'));
        const own = e && (e.code === 'needs_helper' || e.code === 'no_token' || e.code === 'rd_expired');
        return {bad: '', text: own || e.code === 'file_mismatch' || e.code === 'pack_no_match' ? e.message : e.code === 'timeout' ? t('src_rdc_noans') : t('src_err') + ': ' + safeMsg(e), stop: true, more: {label: t('src_rdc_again'), wait: rdWait}};
      }
    }
    if (!kept && !waitRd && !tb && url && isRd) {
      // 9.4.2: resolve() owns the 6 s budget: past it the RD check is aborted and cleaned up BEFORE the add-on url is used
      const v = await Rv.resolve(r, {timeout: 6000, want: q, signal: ctx.signal}).catch(() => null);   // V10 P1: want = which episode (linkcore.matchFile)
      if (ctx.signal && ctx.signal.aborted) return raceEnd();      // V10 LINKS: "cancel" on the pressed row
      perfMark('rd', {x: v ? String(v.v || '') + (v.fallback ? '_fallback' : '') : 'none'});   // V10 P0: the RD part of an [RD+] row has its own stage, as a hash row has
      if (v && ({removed: 1, gone: 1, notcached: 1, placeholder: 1})[v.v] && !(tb = await tbTry(r, q))) {
        // V10 P1: "another episode" is about this request, not the link: shown on the row, not remembered as a bad link
        if (v.why === 'pack_no_match' || v.why === 'file_mismatch') r.probe = {ok: false, status: 0, why: 'pack'}; else failRow(r, 'rd_' + v.v);
        perfFail(v.why === 'pack_no_match' || v.why === 'file_mismatch' ? v.why : 'rd_' + v.v);
        if (alt && (ctx.tries || 0) < 5) return alt('rd_' + v.v);
        note(t('src_err') + ': ' + v.v);
        return;
      }
      if (tb) url = tb.url;
      else if (v && v.play) { url = v.play; r.rdOk = !v.fallback; } else if (!v && Rv.swapToken) url = Rv.swapToken(url, TN.get('rd_token', ''));
    }
    // 7.2 (4יב) livecheck fix: the row the viewer pressed, with no Real-Debrid account and torrents enabled on this
    // device, opens on the device's engine (the notice is asked first if needed); before this it always asked for RD
    let p2pClose = null, tbErr = null;
    const viaP2p = !!(r.hash && !url && G.TNTorrent && G.TNTorrent.isTorrent(r) && TN.get('torrent_p2p', false) === true);
    if (r.hash && !url && !TN.get('rd_token', '') && tbSet() && !ctx.noTb) {      // V10 TORBOX alone; what it has not ready goes on to this device's engine
      TN.modal(`<div class="src_box"><p class="msg" id="src_tbm" role="status">TorBox…</p><div class="links" id="src_tba"></div></div>`);
      const here = () => document.getElementById('src_tbm');
      document.getElementById('src_tba').append(TN.button('btn ghost', t('src_back'), () => pick(q)));
      try {
        const B = await tbOf();
        if (!B) throw new Error('TorBox');
        url = (await B.resolve(tbRow(r), {want: q, signal: {get aborted() { return !here(); }}})).url;
        perfMark('rd', {x: 'tb'});
      } catch (e) { tbErr = e; }
      if (!here()) return raceEnd();
      if (tbErr && !viaP2p) {
        perfFail(String(tbErr.code || 'tb_error'));
        if (alt && (ctx.tries || 0) < 5 && !/^(needs_helper|helper_refused|tb_auth)$/.test(String(tbErr.code))) return alt();
        raceEnd();
        here().textContent = tbErr.code && tbErr.message ? tbErr.message : 'TorBox';
        const ways = await moreWays(), at = document.getElementById('src_tba');
        if (at) ways.slice().reverse().forEach((w) => at.prepend(TN.button('btn', w.label, async () => {
          if (w.wait !== tbWait) { if (await G.TNP2P.consent()) playRow(r, q, Object.assign({}, ctx, {auto: false, noTb: true})); return; }
          const pl = await TN.provider('player').catch(() => null);
          if (pl) pl.open({url: '', wait: tbWait, title: q.title || r.label, sub: q.type === 'tv' ? epCode(q) : '', resumeKey: key, poster: q.poster, size: r.size, meta: Object.assign({}, q, {release: r.label}), back: () => pick(q), history});
        })));
        return;
      }
    }
    if (r.hash && !url && G.TNTorrent && G.TNTorrent.isTorrent(r) && !TN.get('rd_token', '') && TN.get('torrent_p2p', false) === true) {
      await TN.load('p2p').catch(() => null);
      if (G.TNP2P && G.TNP2P.inside() && !waitRd) {      // 11.16.0: the player opens at the press; peers and the first pieces are looked for inside it
        if (!(await G.TNP2P.consent())) return raceEnd();
        if (!G.TNP2P.gateNow()) waitRd = p2pInside;
      }
    }
    if (r.hash && !url && !waitRd && G.TNTorrent && G.TNTorrent.isTorrent(r) && !TN.get('rd_token', '') && TN.get('torrent_p2p', false) === true) {
      // V10 P8 (flag p2p): a row not checked yet is checked now (up to 8 s): the sheet says so and Back leaves it
      const wait = !!(G.TNP2P && G.TNP2P.v10() && !(r.p2p && r.p2p.state === 'verified'));
      if (wait) {
        TN.modal(`<div class="src_box"><p class="msg" id="src_p2m" role="status">${esc(t('src_why_p2p_checking'))}</p><div class="links" id="src_p2a"></div></div>`);
        const a = document.getElementById('src_p2a'); if (a) a.append(TN.button('btn ghost', t('src_back'), () => pick(q)));
      }
      const op = G.TNP2P ? await G.TNP2P.open(r, {q}).catch(() => ({why: 'engine_error'})) : {why: 'engine_missing'};
      if (wait && !document.getElementById('src_p2m') && !document.querySelector('.p2p_notice')) { if (op && op.close) op.close(); return raceEnd(); }
      if (!op || !op.url) {
        const why = 'p2p_' + ((op && op.why) || 'engine_error');
        failRow(r, why); perfFail(why);
        if (alt && (ctx.tries || 0) < 5 && !/^p2p_(p2p_off|p2p_notice|vpn_needed|engine_missing)$/.test(why)) return alt(why);
        note(t('src_err') + ': ' + t(['src_why', why].join('_')));
        return;
      }
      url = op.url; p2pClose = typeof op.close === 'function' ? op.close : null;
      perfMark('p2p');
    }
    if (r.hash && !url && !waitRd) {              // a torrent: through Real-Debrid
      const rd = await TN.provider('rd').catch(() => null);
      if (!rd || !rd.hasToken()) { raceEnd(); return needRd((await devMore()).length ? () => playRow(r, q, Object.assign({}, ctx, {auto: false})) : null); }
      TN.modal(`<div class="src_box"><p class="msg" id="src_rdm" role="status">…</p><div class="links" id="src_rda"></div></div>`);
      const say = (s) => { const el = document.getElementById('src_rdm'); if (el) el.textContent = s; return !!el; };
      const acts = document.getElementById('src_rda');
      acts.append(TN.button('btn ghost', t('src_back'), () => pick(q)));
      try {
        // V10 P3 (flag rdcore): cut = there is another link to move to, so 'not cached' is answered in about 2 s
        // instead of waiting for the download (with no other link the viewer waits, as before)
        const f = await debrid(r, q, {get aborted() { return !document.getElementById('src_rdm'); }},
          (x) => rd.resolve(r, {say, maxWait: x.max || 600000, want: q, cut: x.cut || (!!alt && (ctx.tries || 0) < 5)}), !!alt && (ctx.tries || 0) < 5);   // V10 P1: want = which episode
        if (!document.getElementById('src_rdm')) return raceEnd();
        url = f.url; mime = f.mime;
        if (Rv && Rv.keep && f.by !== 'tb') Rv.keep(r, q, f);        // V10 P5: the same row pressed again starts from this address
        say(t('src_rd_ready'));
      } catch (e) {
        if (e && e.code === 'closed') return raceEnd();
        perfFail('rd_' + String((e && e.code) || 'error'));
        if (alt && (ctx.tries || 0) < 5 && e && e.code !== 'needs_helper' && e.code !== 'no_token' && document.getElementById('src_rdm')) { say(t('src_next_try')); return alt(); }
        raceEnd();
        say(e && (e.code === 'needs_helper' || e.code === 'no_token' || e.code === 'rd_expired') ? e.message : t('src_err') + ': ' + safeMsg(e));
        return;
      }
      perfMark('rd');
    }
    let drv = null;
    if (r.drive && !url) {                        // V10 DRIVES: the drive is asked now (an address of a drive does not last)
      const D = await TN.provider('drives').catch(() => null);
      if (!D) return note(t('src_no_noplay'));
      TN.modal(`<div class="src_box"><p class="msg" id="src_drv" role="status">…</p><div class="links" id="src_drva"></div></div>`);
      { const a = document.getElementById('src_drva'); if (a) a.append(TN.button('btn ghost', t('src_back'), () => pick(q))); }
      try { drv = await D.open(r.drive, q.type === 'tv' ? {season: q.season, episode: q.episode} : null); } catch (e) {
        perfFail(String((e && e.code) || 'drive'));
        if (!document.getElementById('src_drv')) return raceEnd();
        if (ctx.auto && alt && (ctx.tries || 0) < 5) return alt();
        raceEnd();
        return D.say(r.drive, r.label, e);
      }
      if (!document.getElementById('src_drv')) return raceEnd();
      if (drv.folder) { raceEnd(); TN.closeModal(); return D.play(drv.folder); }
      url = drv.url || ''; mime = drv.mime || '';
    }
    // 6.7.5 (A3): nothing is waited for before the player opens. What used to be asked first (does the link answer,
    // is it an add-on's stand-in video, what is inside the file) now runs BESIDE the start and reaches the player as
    // `pre`; a bad answer makes the player move to the next link by itself (links.next), a "no codec" one hands the
    // file to the compatibility engine at once.
    // V10 P5: an address resolved ahead was read then (prepare): its test is handed over instead of a second read
    const pp = kept && r.prep && r.prep.url === url && r.prep.probe && Date.now() - r.prep.probe.at < PROBE_FRESH_MS ? r.prep.probe : null;
    if (ctx.signal && ctx.signal.aborted) return raceEnd();
    const pre = waitRd || pp || drv ? null : startPre(r, url, (why) => fail(why));
    if (!pre && !waitRd) perfMark('pre', {x: 'skipped'});
    const pl = await TN.provider('player');
    if (!pl) return r.open && r.open();
    const p = r.probe || {};
    if (waitRd) url = ''; else perfMark('link_ready');
    return pl.open({url, tg: r.tg, embed: drv && drv.embed ? drv.embed : undefined, mime, subs: r.subs, headers: r.headers, title: q.title || r.label, sub: q.type === 'tv' ? epCode(q) : (q.year ? String(q.year) : ''),
      wait: waitRd, resumeKey: key, poster: q.poster, size: r.size, p2p: !!p2pClose, close: p2pClose, p2pInfo: p2pClose && G.TNP2P.v10() ? {picked: !ctx.auto, peers: (r.p2p && r.p2p.peers) || 0} : null,
      ahead: q.type === 'tv' && lflag('nextready') ? (n) => ahead(n, chain.current() || r) : null,
      // S2: the test already made (codec facts + when it answered), the check that runs now, the timer id
      probe: pp ? probeOut(pp, canType) : !waitRd && url === (r.url || '') ? probeOut(r.probe, canType) : null, pre, perf,
      // 6.1.6: the line speed (bits/s) and the file's bitrate (bits/s, size over runtime) so the player sizes its buffer
      netBw: Number(TN.get('net_bw', 0)) || liveNet || 0,
      bitrate: Number(r.size) > 0 && Number(q.runtime) > 0 ? Math.round(Number(r.size) * 8 / (Number(q.runtime) * 60)) : 0,
      meta: Object.assign({}, q, {release: r.label, embeddedHe: !!(p.sniff && p.sniff.subs && p.sniff.he)}),
      // 6.7.2: any link that fails before it starts moves on to the next good one by itself (up to 5 tries)
      back: () => pick(q), alt, autoAlt: !!alt && (ctx.tries || 0) < 5,
      // 6.7.4: a link that fails while the player is open (an error, a stall, a stand-in video) is replaced inside the
      // player, from the same position; see linkChain for the contract
      links: hand.links,
      next: q.type === 'tv' ? nextFor(q, () => chain.current() || r) : null,
      neighbor: q.type === 'tv' && q.episode != null ? (ep) => neighborSrc(q, r, ep) : null,
      history});
  }
  // 6.7.5 (A3): the check that runs beside the start of a link. -> null (nothing to ask: a Telegram file, an HLS list,
  // a link tested under 2 minutes ago) | Promise<{state: 'good'|'bad'|'unknown', why?, probe?}> that never rejects.
  //   a link with a test on record (older than 2 minutes), or one remembered as good: the 2-byte check (does it still
  //     answer, where does it lead)
  //   a link never tested: the first 128 KB - alive, not a stand-in video, and what is inside (the codec verdict)
  // What it learns is kept: the row's test result and the link cache, "known to play" / the failure in the link memory.
  const PROBE_FRESH_MS = 120000;
  function startPre(r, url, onBad) {
    if (!url || r.tg || !/^https?:\/\//i.test(url) || /\.m3u8(\?|#|$)/i.test(url)) return null;
    const own = url === (r.url || ''), k = rowKey(r), p = own ? r.probe : null;
    if (p && p.ok === true && p.at && Date.now() - p.at < PROBE_FRESH_MS) return null;
    const addon = own && viaAddon(r), size = Number(r.size) || 0;
    const quick = !!p || (own && mem.good(k));
    const run = quick
      ? preflight({url, size, headers: r.headers}, addon).then((pf) => (pf.bad ? {state: 'bad', why: pf.bad} : pf.good ? {state: 'good'} : {state: 'unknown'}))
      : probeUrl(url, null, addon ? size : -1, {headers: r.headers}).then((pb) => {
        const res = preOutcome(pb);
        if (pb && pb.ok !== false) {
          res.probe = probeOut(pb, canType);
          if (own) { r.probe = pb; try { links.put(k, pb); } catch (e) { /* not kept */ } }
        }
        return res;
      });
    return run.catch(() => ({state: 'unknown'})).then((res) => {
      try {
        if (res.state === 'good' && own) { mem.put(k, true); health.note(r.from, true); }
        if (res.state === 'bad' && onBad) onBad(res.why || 'failed');
      } catch (e) { /* not kept */ }
      perfMark('pre', {x: res.state});
      return res;
    });
  }
  // go: (11.16.0) this device can play it by itself: offered first
  function needRd(go) {
    TN.modal(`<div class="src_box">${go ? `<p class="msg" style="margin:28px 16px 8px">${esc(t('src_dev_more'))}</p><div class="links" id="src_devp" style="justify-content:center;padding:0 16px"></div>` : ''}<p class="msg"${go ? ' style="margin:20px 16px 8px"' : ''}>${esc(t('src_need_rd'))}</p><div id="src_rdp" class="panel src_set"></div></div>`);
    const dv = go && document.getElementById('src_devp');
    if (dv) { const b = TN.button('btn', t('src_dev_play'), async () => { if (await G.TNP2P.consent()) go(); }); dv.append(b); try { b.focus(); } catch (e) { /* later */ } }
    TN.provider('rd').then((rd) => rd && rd.settingsPanel(document.getElementById('src_rdp'))).catch(() => {});
  }
  // 6.1.3: this connection's speed at the time of the search (up to 2 reads, 1 + 3 MB, at most ~8 s; kept 5 minutes)
  async function measureNet(signal) {
    try {
      const at = Number(TN.get('net_bw_t', 0)) || 0, bw = Number(TN.get('net_bw', 0)) || 0;
      if (bw > 0 && Date.now() - at < 300000) return bw;
    } catch (e) { /* measure */ }
    let best = 0;
    for (const bytes of [1000000, 3000000]) {
      const ctl = new AbortController(), to = setTimeout(() => ctl.abort(), 4000);
      if (signal) signal.addEventListener('abort', () => ctl.abort(), {once: true});
      const t0 = Date.now();
      try {
        const r = await fetch('https://speed.cloudflare.com/__down?bytes=' + bytes, {credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store', signal: ctl.signal});
        if (!r.ok) break;
        const n = (await r.arrayBuffer()).byteLength;
        best = Math.max(best, n * 8 / Math.max(0.05, (Date.now() - t0) / 1000));
        if (Date.now() - t0 > 1500) break;            // a slow line: the first read is enough
      } catch (e) { break; } finally { clearTimeout(to); }
    }
    if (best > 50000) { try { TN.put('net_bw', Math.round(best)); TN.put('net_bw_t', Date.now()); } catch (e) { /* not kept */ } }
    return best;
  }
  let current = null, liveNet = 0;
  let openMemo = null;                            // 6.7.6: {q, set} - the groups opened for that title (pick() openG)
  const triedKeys = new Set(); let triedOf = '';   // V10 LINKS: the rows pressed for this title
  let picked = null;                              // 6.7.3: {q, k} - the row chosen last (marked in the list of the same title)
  const links = linkCache({get: (k, d) => TN.get(k, d), put: (k, v) => TN.put(k, v)});
  // 7.0.2 fix: never an RD-flagged add-on /resolve url in the background (fetching it adds the magnet and can START
  // an RD download): those rows get their verdict from TNRdv (rdvKick, account list only)
  const rdResolveRow = (r) => !!(r && r.url && G.TNRdv && G.TNRdv.rdFlagged(r) && (G.TNRdv.hashOf(r) || /\/resolve\//i.test(String(r.url))));
  const testable = (r) => !!(r.tg || r.drive || (r.url && (r.status === 'cached' || r.status === 'direct') && !rdResolveRow(r)));
  async function pick(req, opts) {
    if (current) current.abort();
    const ctl = new AbortController();
    current = ctl;
    style();
    const SKEL = '<div class="src_skel" aria-hidden="true"></div>'.repeat(5);
    // 6.7.3: the title and the action row stay at the top of the sheet while the list scrolls (.src_head)
    TN.modal(`<div class="src_box"><div class="src_head" id="src_head"><h3 id="src_h"><span class="src_ht" dir="auto">${esc(req.title || t('src_title'))}</span><span class="src_hc"></span></h3><div class="src_top" id="src_top"></div></div><div id="src_resume"></div>` +
      `<div id="src_auto"></div><div class="links src_kinds" id="src_kinds"></div><p class="src_info" id="src_prog" role="status">${esc(t('src_find'))}</p><div id="src_pg"></div><div id="src_tgnote"></div><div id="src_list">${SKEL}</div><div class="src_info src_more" id="src_more"></div><div id="src_leads"></div><div id="src_skip"></div><div id="src_errs"></div>` +
      `<div class="links"><button class="btn ghost" id="src_set">${TN.icon ? TN.icon('settings') : ''}<span>${esc(t('src_settings'))}</span></button>` +
      (req.id ? `<button class="btn ghost" id="src_det">${esc(t('src_details'))}</button>` : '') + '</div><div id="src_setbox"></div></div>');
    const $ = (id) => document.getElementById(id);
    const sheet = $('src_list'), top = $('src_top');
    // V10 P9: the link core (its flags) is loaded with the first list, also without a Real-Debrid account
    if (!G.TNLink && TN.loadScript) Promise.resolve().then(() => TN.loadScript('linkspec.js')).then(() => TN.loadScript('linkcore.js')).catch(() => null);
    let q = req, last = null, showAll = false, shown = [], autoDone = !!(opts && opts.noAuto), net = 0;
    let like = (opts && opts.like) || null, likeT = 0, searched = false;      // 11.19.0: the next episode: the link most like the one that played starts by itself
    const ctx = {rows: shown, onPlay: () => quiet()};           // one object: the rows' click handlers see the newest list
    $('src_set').onclick = () => { const b = $('src_setbox'); if (b.firstChild) b.innerHTML = ''; else settingsPanel(b, () => last && draw(last)); };
    // 6.7.3: every change of the list (rows arriving, a test result, "show hidden") goes through view(): the row the
    // viewer looks at stays where it is, the focus stays on the same row / button, and a row that jumped anyway does
    // not take a tap for a moment
    const box = sheet.closest('.src_box'), head = $('src_head');
    // 11.14.0: + cardPool = every row the best card may take
    let lad = null, ladRows = [], bestRowsNow = [], cardPool = [];      // V10 U3: the chips count and filter every row, also the ones behind "show more"
    listUi = null;
    if (G.TNLinkList) lad = listUi = G.TNLinkList.ui(box, listHost());
    { const V = v10ui(); if (V && V.source) V.source({ready: readyOf, readyTitle}); if (!lad && V && V.ladder) { try { lad = V.ladder(box, {rows: () => ladRows, redraw: () => { if (last) draw(last); }}) || null; } catch (e) { /* the list works without the chips */ } } }      // V10 U3: filter chips
    const sheetEl = document.getElementById('sheet');
    const scroller = sheetEl && sheetEl.contains(box) ? sheetEl : (box.parentNode || box);
    const pickId = () => keyOf(q) || titleOf(q);
    const LL = listUi;
    // V10 LINKS: what linklist.js asks about a row, and what its "more" does
    function listHost() {
      const again = () => { if (last) draw(last); };
      return {
        ready: (r) => readyOf(r, r.rq || {}), parts: rowParts, word: langWord, group: groupLabel, tgRef: (r) => tgRef(r.tg), redraw: again,
        why: (w) => t(WHY_TEXT[w] || (/^p2p_/.test(w) ? 'src_why_' + w : 'src_why_failed')),
        tried: (r) => triedKeys.has(rowKey(r)), picked: (r) => !!picked && !picked.no && picked.q === pickId() && picked.k === rowKey(r),
        canTest: testable, test: (r) => { probes.delete(rowKey(r)); r.probe = null; tester.add([r], () => rowKey(r) + '#' + Date.now()); },
        play: (r, el) => press(r, el), marked: (r) => !!mem.bad(rowKey(r)),
        mark: (r, bad) => { const k = rowKey(r); if (bad) mem.put(k, false, 'failed'); else mem.drop(k); again(); },
        only: (g) => { TN.settings.set('sources_hidden', g ? Object.keys(last.groups).filter((x) => x !== g && last.groups[x].length) : []); again(); },
      };
    }
    function press(r, el) {
      if (!LL || !el) return play(r, q, ctx);
      const ac = new AbortController(), was = last;
      triedKeys.add(rowKey(r));
      // 11.6.0: LL.busy redraws the row with linklist's own words - the subtitles mark (withSubs) is put back after it
      const again = () => { if (el._r && el.isConnected) { const h = rowHtml(el._r); if (el._h !== h) { el.innerHTML = h; el._h = h; } } };
      LL.busy(el, () => { ac.abort(); if (picked) picked.no = true; pick(q, {noAuto: true, seed: was && was.done >= was.total ? was : null}); });
      again();
      return play(r, q, Object.assign({}, ctx, {signal: ac.signal})).finally(() => { LL.busy(el, null); again(); });
    }
    const kOf = (el) => (el && el.getAttribute ? el.getAttribute('data-k') : '') || '';
    const byK = (k) => { const all = box.querySelectorAll('[data-k]'); for (let i = 0; i < all.length; i++) if (all[i].getAttribute('data-k') === k) return all[i]; return null; };
    // 11.14.0: a remote / the keys moved the focus without the browser's scroll (focus({preventScroll})): the focused row
    // must be on the screen (below the sticky head - the rows' scroll-margin), else the TV shows a list without its focus
    const keySee = (el) => {
      const d = document.documentElement;
      if (!el || !el.scrollIntoView || (d.getAttribute('data-input') !== 'key' && d.getAttribute('data-shell') !== 'tv')) return;
      try { el.scrollIntoView({block: 'nearest'}); } catch (e) { el.scrollIntoView(false); }
    };
    function snapView() {
      const a = document.activeElement, fo = a && a !== document.body && box.contains(a) ? a : null;
      const sr = scroller.getBoundingClientRect();
      const vt = sr.top + (head ? head.offsetHeight : 0), vb = sr.bottom;
      const els = Array.from(sheet.querySelectorAll('.src_row')), boxes = els.map((el) => el.getBoundingClientRect());
      const s = {keys: els.map((el) => el._k), focus: fo, frow: fo && fo._k ? fo._k : '', fk: fo ? kOf(fo) : '', tops: new Map(), anc: null, under: false};
      { const under = $('src_more'); s.under = !!(fo && under && under.contains(fo)); }       // an expander under the list has the focus
      // the filters panel (under the list) is on the screen: a change made in it must not throw the view to the top
      { const sb = $('src_setbox'), r = sb && sb.firstChild ? sb.getBoundingClientRect() : null; s.inSet = !!(r && r.height > 0 && r.bottom > vt && r.top < vb); }
      els.forEach((el, i) => s.tops.set(el._k, [boxes[i].top, boxes[i].height]));
      // (at the very top the row with the focus, or under a finger a moment ago, holds the view too)
      const aim = ptr && Date.now() - ptr.t < 3000 && boxes.some((b) => b.top <= ptr.y && b.bottom > ptr.y);
      if (scroller.scrollTop > 0 || (LL && touched && ((fo && (fo._k || fo._row)) || aim))) {
        const below = $('src_more');                // (a button under the list does not hold the view: the rows above it do)
        // (6.7.6: a group's "show more" does not hold it either - the rows above it stay and the new ones join below;
        // "show less" does: the button stays under the finger while the rows above it leave)
        const grp = !!(fo && fo.classList && fo.classList.contains('src_mb')) && !mbHold;
        const fr = fo && !fo._k && !(LL && aim) && s.fk && !grp && !(head && head.contains(fo)) && !(below && below.contains(fo)) ? fo.getBoundingClientRect() : null;
        if (fr && fr.bottom > vt && fr.top < vb) s.anc = {k: s.fk, top: fr.top};          // a focused button of the sheet (an expander)
        else {
          // the rows on the screen, the holder first: when it leaves the list the next one that stayed holds the view
          let pi = -1;                              // the row under the mouse / the last touch: the one a tap is aimed at
          if (ptr && (ptr.mouse || Date.now() - ptr.t < 3000)) pi = boxes.findIndex((b) => b.top <= ptr.y && b.bottom > ptr.y);
          const i = anchorAt(boxes, vt, vb, pi >= 0 ? pi : (fo ? els.indexOf(fo) : -1));
          if (i >= 0) {
            const rows = [[els[i]._k, boxes[i].top]];
            for (let j = 0; j < els.length && rows.length < 24; j++) if (j !== i && boxes[j].bottom > vt && boxes[j].top < vb) rows.push([els[j]._k, boxes[j].top]);
            s.anc = {rows};
          }
        }
      }
      return s;
    }
    function restoreView(s, fresh) {
      const els = Array.from(sheet.querySelectorAll('.src_row')), by = new Map();
      els.forEach((el) => by.set(el._k, el));
      const after = els.map((el) => el._k);
      // a new order / filter is another list: it is seen from its top (the row that held the view means nothing in it)
      if (fresh) scroller.scrollTop = 0;
      else if (s.anc) {
        let el = null, was = s.anc.top;
        if (s.anc.rows) {
          const hit = s.anc.rows.find((x) => by.has(x[0]));
          if (hit) { el = by.get(hit[0]); was = hit[1]; } else { el = by.get(nearKey(s.keys, s.anc.rows[0][0], after)); was = s.anc.rows[0][1]; }
        } else el = byK(s.anc.k);
        if (el) { const d = el.getBoundingClientRect().top - was; if (Math.abs(d) >= 1) scroller.scrollTop += d; }
      }
      // the focus (after the view is in place: it must land on something the viewer sees)
      const a = document.activeElement;
      if (s.focus && (!s.focus.isConnected || !a || a === document.body)) {            // the focused control was replaced
        const sr0 = scroller.getBoundingClientRect(), vt = sr0.top + (head ? head.offsetHeight : 0), vb = sr0.bottom;
        const seen = (el) => { if (!el) return false; const r = el.getBoundingClientRect(); return r.height > 0 && r.top < vb - 4 && r.bottom > vt + 4; };
        let to = null;
        if (s.frow) to = fresh ? els[0] : by.get(nearKey(s.keys, s.frow, after));
        else {
          to = s.fk ? byK(s.fk) : null;
          // the same button may now stand far off the screen ("show hidden" pressed under the list: its replacement
          // is below the rows that joined), or be gone: the focus goes to the first row that joined, else to a row
          // on the screen - never to something out of sight
          if (!(to && head && head.contains(to)) && !seen(to)) {
            const old = new Set(s.keys), vis = els.filter(seen);
            const near = s.under ? (vis.find((el) => !old.has(el._k)) || vis[vis.length - 1]) : vis[0];
            if (near) to = near;
          }
        }
        if (!to) to = els[0] || top.querySelector('button') || $('src_set');
        if (to && to !== a) { try { to.focus({preventScroll: true}); } catch (e) { try { to.focus(); } catch (e2) { /* no focus */ } } if (!seen(to) && !(head && head.contains(to))) keySee(to); }      // 11.14.0: keySee - the stand-in in view (keys / TV)
      }
      const sr = scroller.getBoundingClientRect(), now = Date.now();
      for (const el of els) {
        const was = s.tops.get(el._k);
        if (!was) continue;
        const r = el.getBoundingClientRect();
        if (r.bottom > sr.top && r.top < sr.bottom && rowJumped(was[1], r.top - was[0])) el._mv = now;
      }
      if (head) { const hh = head.offsetHeight; if (hh !== box._hh) { box._hh = hh; box.style.setProperty('--src-hh', hh + 'px'); } }
      listTop = listAt();
    }
    // what stands above the list also changes by itself (a progress bar that closes a moment after the search ends):
    // the list is held in place then too; at the very top it cannot be, so the rows do not take a tap for a moment
    const listAt = () => sheet.getBoundingClientRect().top - box.getBoundingClientRect().top;
    let listTop = listAt(), listMv = 0;
    const hold = () => {
      if (viewDepth || !alive()) return;
      const now = listAt(), d = now - listTop;
      listTop = now;
      if (Math.abs(d) < 1) return;
      const before = scroller.scrollTop;
      if (before > 0) scroller.scrollTop = before + d;
      if (Math.abs(scroller.scrollTop - before - d) > 16) listMv = Date.now();
    };
    {
      const above = ['src_resume', 'src_auto', 'src_kinds', 'src_prog', 'src_pg', 'src_head'].map($).filter(Boolean), obs = [];
      // (both: a size observer sees everything but waits for a frame; a tree observer answers at once, also in a
      // background tab)
      if (typeof ResizeObserver === 'function') { const ro = new ResizeObserver(hold); above.forEach((el) => ro.observe(el)); obs.push(ro); }
      if (typeof MutationObserver === 'function') { const mo = new MutationObserver(hold); above.forEach((el) => mo.observe(el, {childList: true, subtree: true})); obs.push(mo); }
      ctl.signal.addEventListener('abort', () => obs.forEach((o) => o.disconnect()), {once: true});
    }
    let ptr = null;
    const onPtr = (e) => { ptr = {y: e.clientY, t: Date.now(), mouse: e.pointerType === 'mouse'}; };
    const offPtr = (e) => { if (e.pointerType === 'mouse') ptr = null; };
    scroller.addEventListener('pointermove', onPtr, {passive: true});
    scroller.addEventListener('pointerdown', onPtr, {passive: true});
    scroller.addEventListener('pointerleave', offPtr, {passive: true});
    ctl.signal.addEventListener('abort', () => { scroller.removeEventListener('pointermove', onPtr); scroller.removeEventListener('pointerdown', onPtr); scroller.removeEventListener('pointerleave', offPtr); }, {once: true});
    let viewDepth = 0, freshTop = false;
    function view(fn) {
      if (viewDepth || !alive()) return fn();
      let snap = null;
      try { snap = snapView(); } catch (e) { snap = null; }
      viewDepth++;
      try { return fn(); } finally {
        viewDepth--;
        const fresh = freshTop;
        freshTop = false;
        if (snap && alive()) { try { restoreView(snap, fresh && !snap.inSet); } catch (e) { /* the sheet changed under us */ } }
      }
    }
    // a tap chooses exactly the row under it: not a row that has just moved there; the chosen row is marked (and
    // found again when the viewer comes back to this list from the player)
    const tap = (r, el, e) => {
      if (e && e.detail > 0 && tapTooSoon(Math.max(el._mv || 0, listMv), Date.now())) return;     // (a key press has detail 0: the focus says which row)
      sheet.querySelectorAll('.src_row.picked').forEach((x) => { x.classList.remove('picked'); x.removeAttribute('aria-current'); });
      el.classList.add('picked'); el.setAttribute('aria-current', 'true');
      picked = {q: pickId(), k: el._k};
      return press(r, el);
    };
    // keys on the list: Up / Down row by row, Home / End / PageUp / PageDown; at the ends the page's own focus
    // moving takes over (the header above, the buttons below)
    const onKey = (e) => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      if (!/^(ArrowDown|ArrowUp|Home|End|PageDown|PageUp)$/.test(e.key)) return;
      const a = document.activeElement, tag = a && a.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
      const els = Array.from(sheet.querySelectorAll('.src_row,.src_mb')).filter((el) => !el.hidden);       // (6.7.6: the groups' buttons are stops too)
      if (!els.length) return;
      if (a && a.closest && a.closest('.lk_d')) return;                    // inside a row's details: the page's own focus moving
      if (LL && a === LL.play && e.key === 'ArrowDown') { const f = sheet.querySelector('.src_row'); if (f) { e.preventDefault(); f.focus({preventScroll: true}); f.scrollIntoView({block: 'nearest'}); return; } }      // the card's Play -> the first link (Up reaches the filters)
      if (a && a._d && e.key === 'ArrowDown') { const b = a._d.querySelector('button'); if (b) { e.preventDefault(); b.focus(); return; } }
      const i = els.indexOf((a && a._row) || a);                          // (from "more" the keys go on from its row)
      let j = -1;
      if (i >= 0) {
        const rh = a.offsetHeight + 12, room = scroller.clientHeight - (head ? head.offsetHeight : 0);
        j = listStep(i, els.length, e.key, Math.max(1, Math.floor(room / rh) - 1));
      } else if (e.key === 'Home') j = 0;
      else if (e.key === 'End') j = els.length - 1;
      if (j < 0) return;
      e.preventDefault();
      if (j !== i) { try { els[j].focus({preventScroll: true}); } catch (e2) { els[j].focus(); } }
      if (e.key === 'Home') scroller.scrollTop = 0;
      else { try { els[j].scrollIntoView({block: 'nearest'}); } catch (e2) { els[j].scrollIntoView(false); } }
    };
    box.addEventListener('keydown', onKey);
    if ($('src_det')) $('src_det').onclick = () => TN.openTitle(req.type === 'tv' ? 'tv' : 'movie', req.id);
    const alive = () => current === ctl && document.body.contains(sheet);
    // V10 INPUT: until the viewer presses something, the focus stands on a link that is not dead (a second OK used to open
    // the "did not answer" line, the settings or a dead link). It leaves a row only when that row died.
    const firstLive = () => {
      const root = document.documentElement, a = document.activeElement;
      if (touched || !alive() || wantPicked || (picked && picked.q === pickId()) || (!LL && root.getAttribute('data-input') !== 'key' && root.getAttribute('data-shell') !== 'tv')) return;
      if (a && a.closest && (a.closest('#src_auto,#src_setbox,#pop,.pl-root') || (a.classList.contains('src_row') && !a.classList.contains('dead') && !(LL && !LL.play.disabled)))) return;
      if (LL && a === LL.play) return;
      const to = LL && !LL.play.disabled ? LL.play : sheet.querySelector('.src_row:not(.dead)');      // V10 LINKS: the card's Play is the first stop
      if (to) { try { to.focus({preventScroll: true}); } catch (e) { to.focus(); } }
    };
    // 6.5.1: automatic play never takes a viewer who is already using the list (see startAuto)
    let touched = false, autoTimer = 0;
    const stopAuto = () => { if (autoTimer) { clearInterval(autoTimer); autoTimer = 0; } const a = $('src_auto'); if (a) { a.innerHTML = ''; a.className = ''; } };
    const onTouch = (e) => {
      const el = e && e.target;
      if (el && el.closest && el.closest('#src_auto')) return;           // the countdown's own buttons
      if (like && e && e.type === 'keydown' && e.repeat) return;         // (the OK that pressed "next episode" is still held)
      touched = true; autoDone = true; stopAuto(); likeEnd();
    };
    const touchBox = document.getElementById('modal') || sheet.closest('.src_box');
    const TOUCH_EV = ['pointerdown', 'keydown', 'wheel', 'touchmove'];
    if (touchBox) {
      TOUCH_EV.forEach((ev) => touchBox.addEventListener(ev, onTouch, {capture: true, passive: true}));
      ctl.signal.addEventListener('abort', () => { stopAuto(); TOUCH_EV.forEach((ev) => touchBox.removeEventListener(ev, onTouch, {capture: true})); }, {once: true});
    }
    const likeEnd = () => { if (like) { like = null; clearTimeout(likeT); const a = $('src_auto'); if (a) { a.innerHTML = ''; a.className = ''; } } };
    const LIKE_MS = 15000;                       // the most the next episode waits for a better match
    const likeAt = Date.now();
    function likeStep(rows, usable, need, done) {
      if (!like || !alive() || touched) return;
      const a = $('src_auto');
      if (a && !a.firstChild) {
        const p = document.createElement('p'); p.className = 'src_info'; p.setAttribute('role', 'status'); p.textContent = t('src_like');
        a.className = 'links'; a.append(p, TN.button('btn ghost', t('src_cancel'), () => { touched = true; autoDone = true; likeEnd(); }));
        likeT = setTimeout(later, LIKE_MS + 50);
      }
      const late = Date.now() - likeAt >= LIKE_MS, m = likePick(rows.filter((r) => usable(r) && !(r.why || []).length && r.ai !== false), like, {done, late, need});
      if (m.wait.length) { const add = m.wait.filter((r) => !testingKeys.has(rowKey(r))); if (add.length) tester.add(add, rowKey); return; }
      if (m.go) { autoDone = true; likeEnd(); play(m.go, q, Object.assign({}, ctx, {auto: true, like: true, rows: [m.go].concat(m.order.filter((r) => r !== m.go), rows.filter((r) => m.order.indexOf(r) < 0))})); return; }
      if (done) { likeEnd(); autoDone = true; if (rows.length) note(t('src_like_no')); }
    }
    function startAuto(row) {
      const a = $('src_auto');
      if (!a) return;
      let n = 3;                                  // 6.7.5: three half-seconds (was three seconds)
      const fire = () => { stopAuto(); play(row, q, ctx); };
      const now = TN.button('btn', t('src_auto_in', Math.ceil(n / 2)), fire);
      a.className = 'links';
      a.append(now, TN.button('btn ghost', t('src_cancel'), () => { touched = true; stopAuto(); }));
      autoTimer = setInterval(() => {
        if (!alive() || touched) return stopAuto();
        n--;
        if (n > 0) { now.textContent = t('src_auto_in', Math.ceil(n / 2)); return; }
        stopAuto();
        if (filters().auto && !resumeBlocked() && shown.includes(row)) play(row, q, Object.assign({}, ctx, {auto: true}));
      }, 500);
    }
    // 6.7.5 (A12): the connection to the host of the top link, and of a link the focus rests on for 600 ms, is opened
    // ahead (at most 4 hosts per sheet; not on a data-saving line). A focused Telegram row that was not tested gets
    // its first part read ahead: one at a time, at most 6 per sheet (tgplay.prewarm, when this build has it).
    const preHosts = new Set(), preEls = [];
    let dwellT = 0, warmN = 0, warming = false;
    const saving = () => { try { return !!(navigator.connection && navigator.connection.saveData); } catch (e) { return false; } };
    function preconnect(r) {
      if (!r || !r.url || preHosts.size >= 4 || saving()) return;
      let o = '';
      try { o = new URL(r.url).origin; } catch (e) { return; }
      if (!/^https:/.test(o) || preHosts.has(o)) return;
      preHosts.add(o);
      try { const l = document.createElement('link'); l.rel = 'preconnect'; l.href = o; document.head.append(l); preEls.push(l); } catch (e) { /* no head */ }
    }
    function prewarm(r) {
      if (!r || !r.tg || r.probe || warming || warmN >= 6 || saving() || testingKeys.has(rowKey(r))) return;
      warming = true; warmN++;
      Promise.resolve(TN.provider('tgplay')).then((tp) => (tp && tp.prewarm ? tp.prewarm(tgRef(r.tg)) : null)).catch(() => {}).then(() => { warming = false; });
    }
    // 7.1 (V7.0 addendum): AI hearing of the first minutes, ahead, for the focused row - only when the AI is on and a key
    // exists, one at a time, at most 2 per sheet, the first 120 s, cancelled when the focus leaves or the sheet closes.
    // Consumes TNSubEngine.prefetch(ctx, {signal, maxSec}) when this build has it (feature-checked; else nothing).
    let aiPre = null, aiPreN = 0, aiLoad = null;
    const aiPreStop = () => { const a = aiPre; aiPre = null; if (a) { try { a.abort(); } catch (e) { /* done */ } } };
    function aiOnHere() {
      try {
        const m = String((TN.settings && TN.settings.get ? TN.settings.get('ai_mode', '') : '') || TN.get('ai_mode', '') || '');
        if (m !== 'auto' && m !== 'on' && m !== '' && TN.get('ai_auto', false) !== true) return false;      // B2: nothing chosen = auto (as player.js aiWanted)
        const K = G.TNAiKeys;
        if (!K || typeof K.has !== 'function') return false;
        const ps = typeof K.providers === 'function' ? K.providers() : ['gemini', 'claude'];
        return ps.some((x) => K.has(x));
      } catch (e) { return false; }
    }
    function aiPrefetch(r) {
      const E = G.TNSubEngine;
      // 7.0.3 (fast start): the engine is loaded here when the AI is on (it was only feature-checked, so the warm-up
      // never ran before the player had loaded it); the dwell after the load warms the row
      if (!E && r && r.url && !aiPre && aiOnHere() && !aiLoad && (TN.loadAi || TN.loadScript)) {
        aiLoad = Promise.resolve(TN.loadAi ? TN.loadAi() : TN.loadScript('subengine.js')).catch(() => null)
          .then(() => { if (alive() && G.TNSubEngine && document.activeElement === r.el) aiPrefetch(r); });
        return;
      }
      if (!r || !r.url || r.tg || r.embed || aiPre || aiPreN >= 2 || saving() || !E || typeof E.prefetch !== 'function' || !aiOnHere()) return;
      if (r.status === 'rd' || r.status === 'torrent' || r.status === 'external') return;   // never GET an uncached RD row (F2)
      const ac = new AbortController(); aiPre = ac; aiPreN++;
      try {
        const kind = /\.m3u8(\?|$)/i.test(r.url) ? 'hls' : 'file';
        // 7.0.2 fix: the player's own cache key (resumeKey = keyOf: tv:id:S:E for an episode) and its target language
        const nl = (c) => String(c || '').slice(0, 2).toLowerCase().replace('iw', 'he');
        const cfg = (k) => { try { const v = TN.settings && TN.settings.get ? TN.settings.get(k, undefined) : undefined; return v === undefined || v === '' ? TN.get(k, '') : v; } catch (e) { return ''; } };
        const dst = nl(cfg('ai_dst_lang')) || nl(TN.get('subs_lang', '')) || nl(TN.lang ? TN.lang() : '') || 'he';
        const tid = req ? keyOf(req) || '' : '';
        Promise.resolve(E.prefetch({src: r.url, kind, titleId: tid, lang: {src: 'auto', dst}}, {signal: ac.signal, upTo: 120}))
          .catch(() => null).then(() => { if (aiPre === ac) aiPre = null; });
      } catch (e) { aiPre = null; }
    }
    const onDwell = (e) => {
      const el = e && e.target && e.target.closest ? e.target.closest('.src_row') : null;
      clearTimeout(dwellT);
      aiPreStop();                                  // the focus left the row it was for
      if (!el) return;
      dwellT = setTimeout(() => { if (!alive() || document.activeElement !== el) return; const r = shown.find((x) => x.el === el); preconnect(r); prewarm(r); aiPrefetch(r); dwellT = setTimeout(() => { if (document.activeElement === el) prep(r, () => document.activeElement === el); }, 150); }, 250);
    };
    // V10 P5 (flag `preresolve`): the best row once every source answered, and a row the focus stays on for 400 ms, are
    // resolved ahead - one at a time, at most 3 a sheet
    let prepP = Promise.resolve(), prepN = 0, prepTop = false;
    function prep(r, still) {
      const Rv = G.TNRdv;
      if (!r || r.dead || !Rv || !Rv.prepOn || !Rv.prepOn() || !Rv.rdFlagged(r) || !Rv.hashOf(r) || (r.probe && r.probe.ok === false) || readyOf(r, q).state === 'ready') return;
      const sig = rdvPreCtl ? rdvPreCtl.signal : ctl.signal;
      prepP = prepP.then(() => {
        if (!alive() || sig.aborted || prepN >= 3 || (still && !still())) return null;
        prepN++;
        const run = prepare(r, q, sig);
        if (v10ui()) setTimeout(() => { if (alive()) patch(r); }, 60);      // V10 U4: the row shows "checking" meanwhile
        return run.then((x) => {
          const st = Rv.state(r);
          if (x.state === 'ready') r.rdOk = true;
          else if (st.state === 'rejected' && !(r.probe && r.probe.ok === false)) r.probe = {ok: false, status: 0, why: 'rd_' + st.why};
          if (!rdvRedraw) rdvRedraw = setTimeout(() => { rdvRedraw = 0; if (alive() && last) draw(last); }, 300);
        });
      }).catch(() => null);
    }
    sheet.addEventListener('focusin', onDwell);
    ctl.signal.addEventListener('abort', () => { clearTimeout(dwellT); aiPreStop(); sheet.removeEventListener('focusin', onDwell); preEls.forEach((l) => l.remove()); }, {once: true});
    let searchPg = null;                         // 6.6: TN.progress handle of the search
    const rdvAsked = new Set();
    let rdvRedraw = 0, rdvCleanHooked = false, rdvPreCtl = null, rdvPreIv = 0, rdvFreshIv = 0;
    const rdvTitle = String((q && (q.imdb || q.title || q.q)) || '') + (q && q.season != null ? ':' + q.season + ':' + q.episode : '');
    // 7.2 (4יב): torrent rows get a P2P state (pending with its reason; checked only after this device's enable, the
    // one-time notice and the VPN rule - every check contacts the swarm); a redraw shows the verdicts
    // every draw: rows that arrived later (slow add-ons, My sources, filters) or a gate that changed are kicked too
    const p2pAsked = new Set();
    let p2pRedraw = 0, p2pGate = null;
    function p2pKick(rows) {
      const isT = G.TNTorrent && G.TNTorrent.isTorrent ? G.TNTorrent.isTorrent : (r) => !!(r && r.hash && !r.url && !r.rd && r.status !== 'rd');
      const gNow = G.TNP2P && G.TNP2P.gateNow ? G.TNP2P.gateNow() : '';
      if (gNow !== p2pGate) { p2pGate = gNow; p2pAsked.clear(); }
      const tr = rows.filter((r) => isT(r) && !p2pAsked.has(r) && !(r.p2p && (r.p2p.state === 'verified' || r.p2p.state === 'rejected')));
      if (!tr.length) return;
      tr.forEach((r) => p2pAsked.add(r));
      const redraw = () => { if (!p2pRedraw) p2pRedraw = setTimeout(() => { p2pRedraw = 0; if (alive() && last) draw(last); }, 300); };
      try {
        Promise.resolve(TN.load('p2p')).then(() => G.TNP2P && G.TNP2P.kick(tr, {q, signal: ctl.signal, onRow: redraw})).then(redraw, () => null);
      } catch (e) { /* no torrent engine module */ }
    }
    // V10 TORBOX: the hashes on the screen are asked in one request (TorBox's cache check adds nothing to the account)
    const tbAsked = new Set();
    let tbPrep = false;
    async function tbKick(rows) {
      const fresh = tbSet() ? rows.filter((r) => { const h = tbHash(r); return h && !tbAsked.has(h); }).slice(0, 100) : [];
      if (!fresh.length) return;
      fresh.forEach((r) => tbAsked.add(tbHash(r)));
      const B = await tbOf();
      if (!B || !alive()) return;
      await B.warm(fresh.map(tbHash));
      const top = fresh.find((r) => tbHas(r));
      if (!top || !alive() || !last) return;
      draw(last);
      // flag `preresolve`: the best hash row TorBox has is resolved ahead, one a sheet (the journal of torbox.js deletes it after 30 minutes)
      if (!tbPrep && !top.url && !rdVerified(top) && lflag('preresolve')) { tbPrep = true; B.prepare(tbRow(top), {want: q}); }
    }
    function rdvKick(rows) {
      if (!rows.length || !TN.get('rd_token', '')) return;
      rows.forEach((r) => rdvAsked.add(r));
      const go = (Rv) => {
        if (!Rv || !Rv.verify || ctl.signal.aborted) return;
        // 7.0.2 fix: the verifier's own torrents (rdv_added only) are cleaned once a session: 24 h old, or a delete that failed
        if (Rv.sweep && Date.now() - (G.__tnRdvSwept || 0) > 600000) { G.__tnRdvSwept = Date.now(); Promise.resolve().then(() => Rv.sweep()).catch(() => null); }
        const onV = (row) => {
          const st = Rv.state(row);
          if (st.state === 'rejected' && !(row.probe && row.probe.ok === false)) {
            row.probe = {ok: false, status: 0, why: 'rd_' + st.why};
            if (!rdvRedraw) rdvRedraw = setTimeout(() => { rdvRedraw = 0; if (alive() && last) draw(last); }, 300);
          } else if (st.state === 'verified') { row.rdOk = true; if (!rdvRedraw) rdvRedraw = setTimeout(() => { rdvRedraw = 0; if (alive() && last) draw(last); }, 300); }
        };
        Rv.verify(rows, {signal: ctl.signal, onVerdict: onV}).catch(() => null);
        // 9.4.2: keep the direct links of the top verified RD rows fresh while the sheet is open (unrestrict only)
        if (Rv.keepFresh && !rdvFreshIv) rdvFreshIv = setInterval(() => { if (!alive()) { clearInterval(rdvFreshIv); rdvFreshIv = 0; return; } Rv.keepFresh(rows, 2).catch(() => null); }, 5 * 60000);
        // 7.1.1 (owner decision 03/12): the top 3 RD rows of this title are pre-checked (addMagnet -> info -> delete,
        // never selectFiles, ~1 request/s); the sheet closing deletes whatever is still held, without the signal
        if (Rv.pre) {
          // livecheck fix: closing the sheet does not abort ctl (only play / the next draw does), so the pre-check has
          // its own signal that also stops when the sheet is gone (checked every 400 ms), and then cleanup() runs
          if (!rdvCleanHooked) {
            rdvCleanHooked = true;
            rdvPreCtl = new AbortController();
            const stop = () => {
              clearInterval(rdvPreIv);
              if (rdvPreCtl.signal.aborted) return;
              rdvPreCtl.abort();
              try { Promise.resolve(Rv.cleanup && Rv.cleanup()).catch(() => null); } catch (e) { /* none */ }
            };
            rdvPreIv = setInterval(() => { if (!alive()) stop(); }, 400);
            ctl.signal.addEventListener('abort', stop, {once: true});
          }
          Rv.pre(rows, {signal: rdvPreCtl.signal, title: rdvTitle, onVerdict: onV}).catch(() => null);
        }
      };
      try { if (G.TNRdv) go(G.TNRdv); else if (TN.load) Promise.resolve(TN.load('rdv')).then(() => go(G.TNRdv), () => null); } catch (e) { /* no verdicts */ }
    }
    // 7.0.3: private / unlisted / not embeddable / age-restricted YouTube rows get the reason 'private' (see ytCheck)
    const ytAsked = new Set();
    let ytRedraw = 0;
    function ytKick(rows) {
      if (!rows.length) return;
      rows.forEach((r) => ytAsked.add(r));
      const key = String((TN.settings && TN.settings.get ? TN.settings.get('yt_key', '') : '') || TN.get('yt_key', '') || '');
      const helper = (u) => (G.TNHelper && G.TNHelper.fetch ? G.TNHelper.fetch(u, {via: 'try', orDirect: true, timeout: 8000, signal: ctl.signal}) : null);
      const f = (u, i) => withTimeout(TN.net && TN.net.fetch ? TN.net.fetch(u, {prio: 'bg', init: i, signal: ctl.signal}) : fetch(u, Object.assign({signal: ctl.signal}, i)), 10000);
      ytCheck(rows.map((r) => r.yt), {key, fetch: f, helper, store: {get: (k, d) => TN.get(k, d), put: (k, v) => TN.put(k, v)}}).then((m) => {
        let ch = false;
        rows.forEach((r) => { if (m[r.yt] && !(r.pre || []).includes(m[r.yt])) { r.pre = (r.pre || []).concat(m[r.yt]); ch = true; } });
        if (ch && !ytRedraw) ytRedraw = setTimeout(() => { ytRedraw = 0; if (alive() && last) draw(last); }, 300);
      }).catch(() => null);
    }
    let netDone = false;                         // auto-play waits for the speed reading
    liveNet = 0;
    measureNet(ctl.signal).then((b) => { net = b; if (current === ctl) liveNet = b > 50000 ? b : 0; }).catch(() => {})
      .then(() => { netDone = true; if (alive() && last) draw(last); });

    // 6.7.1: link tests run in the background from the first rows on: 3 at a time, each result kept by the link
    // (6 h when it works, 20 min when not), the row patched in place - nothing moves under the viewer
    const probes = new Map(), testingKeys = new Set();
    // 11.14.1: heDone = the links whose test ended (whatever it answered): the best card waits on no link twice;
    // heHold = "Stop" was pressed: the card starts no more checks of its own
    const heDone = new Set();
    let heHold = false;
    let tester = null, testN = 0, testOf = 0, testPg = null, redrawT = 0;
    const later = () => { if (!redrawT) redrawT = setTimeout(() => { redrawT = 0; if (alive() && last) draw(last); }, 250); };
    const patch = (r) => {
      if (!r.el || !document.body.contains(r.el)) return;
      const html = rowHtml(r);
      if (r.el._h !== html) { r.el.innerHTML = html; r.el._h = html; }
      r.el.classList.toggle('dead', !!(r.probe && r.probe.ok === false));
    };
    const newTester = () => rowPool(async (r) => {
      if (!alive()) return;
      const k = rowKey(r);
      testingKeys.add(k); r.testing = true; view(() => patch(r));
      let p = null;
      try { p = await testRow(r, ctl.signal); } catch (e) { p = null; }
      testingKeys.delete(k); r.testing = false; heDone.add(k);
      if (!alive()) return;
      if (p && p.soft) { p = null; }                                   // 7.0.2: flood / offline: not cached, no health note
      if (p) { probes.set(k, p); links.put(k, p); r.probe = p; if (p.ok === true || p.ok === false) health.note(r.from, p.ok === true); if (p.why && p.why !== 'account') mem.put(k, false, p.why); }
      testN++;
      view(() => patch(r));
      if (testPg) testPg.set(testN, testOf);
      if (tester && !tester.busy()) { if (testPg) { testPg.done(true); testPg = null; } }
      later();
    });
    tester = newTester();
    const testing = () => !!(tester && tester.busy());
    function runTest(limit) {
      const rows = shown.filter((r) => testable(r) && !r.probe && !testingKeys.has(rowKey(r))).slice(0, limit || 24);
      if (!rows.length) return;
      testOf += rows.length;
      if (!testPg && TN.progress && testOf - testN > 1 && $('src_pg')) testPg = TN.progress.open({title: t('src_test'), host: $('src_pg'), cancel: () => stopTests()});
      if (testPg) testPg.set(testN, testOf);
      tester.add(rows, rowKey);
    }
    function stopTests() { heHold = true; if (tester) tester.stop(); tester = newTester(); testingKeys.clear(); shown.forEach((r) => { r.testing = false; }); if (testPg) { testPg.done(false); testPg = null; } }
    ctl.signal.addEventListener('abort', () => { if (tester) tester.stop(); clearTimeout(redrawT); clearTimeout(fillT); }, {once: true});

    // keyed rows: one element per link, kept between draws; the order once drawn is frozen (new rows join below)
    const sections = new Map(), frozen = {}, firstSeen = new Map();
    let layoutSig = '', firstPaint = 0, fillT = 0, lastGroups = null, lastBad = null, badWhy = '';
    // 6.7.6: the sources the viewer opened ("show N more"): kept for the life of the sheet, so rows that arrive while
    // the search runs never close a group; mbHold = a "show less" press holds its button in place (see snapView)
    // (kept per title at module level: back from the player re-enters pick() and the opened groups stay open)
    if (!openMemo || openMemo.q !== pickId()) openMemo = {q: pickId(), set: new Set()};
    const openG = openMemo.set;
    if (!triedOf || triedOf !== pickId()) { triedOf = pickId(); triedKeys.clear(); }
    embedLoaded = () => { try { if (alive() && last) draw(last); } catch (e) { /* the sheet is gone */ } };
    let mbHold = false, openBad = false;
    const topN = () => GROUP_TOP;      // 11.2: every group shows its best 2
    const toggleGroup = (name) => {
      const was = openG.has(name);
      if (was) openG.delete(name); else openG.add(name);
      mbHold = was;
      try { if (last) draw(last); } finally { mbHold = false; }
      // opened with the button in focus (a remote / the keyboard): the button is now under all the rows that joined,
      // maybe far off the screen - the focus goes to the first row that joined, so "down" walks the new rows
      if (!was) {
        const sec = sections.get(name), first = sec && sec.box.querySelectorAll('.src_row')[name === '_bad' ? 0 : topN(name)];
        if (first && document.activeElement === sec.more) { try { first.focus({preventScroll: true}); } catch (e) { first.focus(); } keySee(first); }      // 11.14.0: keySee - the new row in view (keys / TV)
      }
    };
    // back from the player: the chosen row gets the focus, in the middle of the screen. A long list is built in pieces,
    // so the request waits (wantPicked) until that row exists; the viewer moving on or touching the list ends it.
    let wantPicked = false, pickedFrom = null;
    const focusPicked = () => {
      if (!wantPicked) return false;
      const ae = document.activeElement;
      if (touched || !alive() || !picked || picked.q !== pickId() || (pickedFrom && ae !== pickedFrom && sheet.contains(ae))) { wantPicked = false; return false; }
      const was = sheet.querySelector('.src_row.picked');
      if (!was) return false;
      wantPicked = false;
      try { was.focus({preventScroll: true}); was.scrollIntoView({block: 'center'}); } catch (e) { was.focus(); }
      return true;
    };
    // 6.7.3: a long list is built in pieces (the first rows at once, the rest a moment later) so a weak device paints
    // the top of the list without waiting for 150 rows
    const CHUNK = document.documentElement.classList.contains('lite') || document.documentElement.classList.contains('tv') ? 16 : 32;
    const drawRows = (groups, badRows) => {
      lastGroups = groups; lastBad = badRows = badRows || [];
      let budget = CHUNK, more = false;
      // "show hidden" and "all of YouTube" keep the layout: the rows on the screen stay, the extra ones join below
      const sig = JSON.stringify(Object.assign({}, filters(), {ytAll: 0})) + (LL ? LL.sig() : '');
      if (sig !== layoutSig) {                    // the viewer changed the filter / order: a fresh layout
        if (layoutSig) freshTop = true;             // (not the first paint) the new list is shown from its top: view()
        layoutSig = sig;
        for (const k of Object.keys(frozen)) delete frozen[k];
        sections.clear();
        sheet.innerHTML = '';
      }
      // 6.7.6: the best three of each source; the rest of a source behind its own button (cutGroups)
      // (back from the player: the group that holds the chosen row opens, so that row is drawn and gets the focus)
      if (wantPicked && picked && picked.q === pickId()) {
        groups.forEach((g) => { const i = g.rows.findIndex((r) => rowKey(r) === picked.k); if (i >= topN(g.name)) openG.add(g.name); });
      }
      // V10 P10: until the viewer touches the list, a better link that arrives later takes its place; then it is frozen
      if (!touched) for (const k of Object.keys(frozen)) delete frozen[k];
      ladRows = [].concat(...groups.map((g) => g.rows));
      const fl = lad && lad.on() ? lad.name() + ':' : '';
      if (lad) ladRows.forEach((r) => { r.rq = q; });
      // V10 LINKS: after the first touch nothing on the screen leaves its place (a link that died stays, marked)
      const plain = groups;
      if (LL) {
        groups = groups.map((g) => Object.assign({}, g, {rows: LL.sort(g.rows)}));
        badRows.forEach((r) => { r.rq = q; });
        if (touched) { const seen = {}; sections.forEach((s, n) => { if (n !== '_bad') seen[n] = Array.from(s.box.querySelectorAll('.src_row'), (x) => x._k); }); const h = G.TNLinkList.hold(groups, badRows, seen, rowKey, sourceOrder); groups = h.groups; badRows = h.bad; }
      }
      const part = fl ? groups.map((g) => Object.assign({}, g, {rows: g.rows.filter(lad.keep)})).filter((g) => g.rows.length) : groups;
      const lists = cutGroups(part, openG, topN((groups[0] || {}).name)).map((g) => { const fk = fl + g.name, [rows, keys] = frozenOrder(frozen[fk], g.rows); frozen[fk] = keys; return Object.assign({}, g, {rows}); });
      if (LL) badRows = badRows.filter((r) => LL.keep(r));
      shown = [].concat(...lists.map((g) => g.rows));
      // (the links a failed start falls over to: every good link, the ones behind "show more" too - in the list's order)
      { const vis = new Set(shown); ctx.rows = [].concat(...lists.map((g, i) => g.rows.concat(part[i].rows.filter((r) => !vis.has(r))))); }
      if (fl) { const got = new Set(ctx.rows); ctx.rows = ctx.rows.concat(ladRows.filter((r) => !got.has(r))); }
      bestRowsNow = LL ? [].concat(...cutGroups(plain.map((g) => Object.assign({}, g, {rows: g.rows.filter(lad.keep)})), openG, topN((plain[0] || {}).name)).map((g) => g.rows)) : fl ? [].concat(...cutGroups(groups, openG, topN((groups[0] || {}).name)).map((g) => g.rows)) : shown;
      if (LL && !bestRowsNow.length) bestRowsNow = [].concat(...plain.map((g) => g.rows));
      // 11.14.0: the best card's Hebrew-subtitles rule looks at every row the card could take (bestRowsNow's own
      // groups, also the rows behind "show more"), the rows on the screen first
      { const seen = new Set(bestRowsNow), rest = LL ? [].concat(...plain.map((g) => g.rows.filter(lad.keep))) : [].concat(...groups.map((g) => g.rows)); cardPool = bestRowsNow.concat(rest.filter((r) => !seen.has(r))); }
      if (LL && badRows.length) { const open = openG.has('_bad') !== !filters().onlyGood; lists.push({name: '_bad', rows: open ? badRows : [], total: badRows.length, more: badRows.length, open}); }      // ("only good links" off = open)
      const now = Date.now();
      if (shown.length && !firstPaint) firstPaint = now;
      shown.forEach((r) => {
        const k = rowKey(r);
        if (!firstSeen.has(k)) firstSeen.set(k, now);
        r.isNew = firstPaint > 0 && firstSeen.get(k) > firstPaint + 800 && now - firstSeen.get(k) < 20000;
      });
      sheet.querySelectorAll('.src_skel').forEach((x) => x.remove());
      const want = new Set(lists.map((g) => g.name));
      for (const [name, sec] of sections) if (!want.has(name)) { sec.h.remove(); sec.box.remove(); sec.more.remove(); sections.delete(name); }
      let prevEnd = null;
      for (const g of lists) {
        let sec = sections.get(g.name);
        if (!sec) {
          const h = document.createElement('h4'); h.className = 'src_g';
          const box = document.createElement('div'); box.className = 'src_sec';
          const gname = g.name;
          const more = TN.button('src_mb morebtn', '', () => toggleGroup(gname));
          more.setAttribute('data-k', 'more:' + gname);
          more.hidden = true;
          sec = {h, box, more, els: new Map()};
          sections.set(g.name, sec);
        }
        const at = prevEnd ? prevEnd.nextSibling : sheet.firstChild;
        if (at !== sec.h) sheet.insertBefore(sec.h, at);
        if (sec.h.nextSibling !== sec.box) sheet.insertBefore(sec.box, sec.h.nextSibling);
        if (sec.box.nextSibling !== sec.more) sheet.insertBefore(sec.more, sec.box.nextSibling);
        const bad = g.name === '_bad', glabel = bad ? t('ll_bad') : groupLabel(g.name), head = glabel + ' (' + g.total + ')' + (bad ? '\n' + badWhy : '');
        if (sec.h._t !== head) { sec.h._t = head; sec.h.textContent = head.split('\n')[0]; if (bad && badWhy) { const s = document.createElement('small'); s.textContent = badWhy; sec.h.append(s); } }
        // the group's own button: "show N more from <source>" / "show less" - the same element for the life of the
        // group (the focus stays on it), in the tab and arrow order right after the group's rows
        const mtext = g.open ? t('src_grp_less') : bad ? t('ll_bad_b', g.more) : g.more ? t('src_grp_more', glabel.split(' · ')[0], g.more) : '';
        if (sec.more.textContent !== mtext) sec.more.textContent = mtext;
        if (sec.more.hidden !== !mtext) sec.more.hidden = !mtext;
        if (mtext) sec.more.setAttribute('aria-expanded', g.open ? 'true' : 'false');
        const keep = new Set(g.rows.map(rowKey));
        for (const [k, el] of sec.els) if (!keep.has(k)) { (el._w || el).remove(); sec.els.delete(k); }
        let prev = null;
        for (const r of g.rows) {
          const k = rowKey(r);
          let el = sec.els.get(k);
          if (!el) {
            if (budget <= 0) { more = true; continue; }
            budget--;
            el = rowEl(r, q, ctx); el._h = LL ? rowHtml(r) : el.innerHTML; sec.els.set(k, el); if (LL) LL.wrap(el);
            if (picked && picked.k === k && picked.q === pickId()) { el.classList.add('picked'); el.setAttribute('aria-current', 'true'); }
          } else {
            r.el = el; el._r = r;
            patch(r);
          }
          el.onclick = (e) => tap(r, el, e);
          const node = el._w || el, spot = prev ? prev.nextSibling : sec.box.firstChild;
          if (spot !== node) sec.box.insertBefore(node, spot);
          prev = node;
        }
        prevEnd = sec.more;
      }
      if (wantPicked) { focusPicked(); if (!more) wantPicked = false; }
      if (more && !fillT) fillT = setTimeout(() => { fillT = 0; if (alive() && lastGroups) view(() => drawRows(lastGroups, lastBad)); }, 30);
    };
    let bestNow = null;
    const draw = (out) => view(() => drawNow(out));
    const drawNow = (out) => {
      if (!alive()) { ctl.abort(); return; }
      last = out;
      q = out.req;
      const h = $('src_h');
      if (h) {
        // two parts: the title gives way (ellipsis, the whole text in the tooltip), the episode code always shows
        const hc = q.type === 'tv' ? ' · ' + epCode(q) : '', ht = q.title + hc;
        let a = h.querySelector('.src_ht'), b = h.querySelector('.src_hc');
        if (!a || !b) {
          h.textContent = '';
          a = document.createElement('span'); a.className = 'src_ht'; a.dir = 'auto';
          b = document.createElement('span'); b.className = 'src_hc';
          h.append(a, b);
        }
        if (a.textContent !== q.title) a.textContent = q.title;
        if (b.textContent !== hc) b.textContent = hc;
        if (h.title !== ht) h.title = ht;
      }
      const rbox = $('src_resume'), key = keyOf(q), rp = resumeOf(key);
      const rsig = rp ? key + ':' + clock(rp.t) : '';
      if (rbox && rbox._sig !== rsig) {
        rbox._sig = rsig;
        rbox.innerHTML = '';
        if (rp) {
          // 6.6: one thin line with a small "from start" link-button (was a full-size button)
          const p = document.createElement('p'); p.className = 'src_res'; p.textContent = t('src_resume', clock(rp.t)) + ' · ';
          const b = TN.button('src_lnk', t('src_start_s'), () => { dropResume(key); draw(last); });
          b.title = t('src_start'); b.setAttribute('aria-label', t('src_start'));
          b.setAttribute('data-k', 'resume');
          p.append(b);
          rbox.append(p);
        }
      }
      // the tests already known (this sheet or the link cache) travel to the rows of the newest answer
      for (const g of Object.keys(out.groups)) for (const r of out.groups[g]) {
        const k = rowKey(r);
        // (a link is "new" by when the search brought it - not by when its group was opened or "show hidden" pressed)
        if (!firstSeen.has(k)) firstSeen.set(k, Date.now());
        if (!r.probe) {
          const p = probes.get(k) || links.get(k);
          // (a kept test carries no verdict: it is worked out here, for this browser, from the file's first bytes)
          if (p) { if (p.sniff && !p.verdict) p.verdict = verdict(p.sniff, canType); r.probe = p; probes.set(k, p); }
        }
        r.testing = testingKeys.has(k);
      }
      if (G.TNLinkAI) for (const g of Object.keys(out.groups)) G.TNLinkAI.mark(out.groups[g], out.req);      // 11.18.1: kept AI verdicts first
      const ar = arrange(out, showAll);
      // 11.18.1 (owner): the links most likely to meet the owner's conditions are checked at once (2 a source, 8 at a
      // time, never twice), and the names nothing settles go to the AI check in one batch; each answer redraws the list
      if (LL && LL.ownerOk && !heHold) {
        const hopeful = (r) => { if (r.ai === false || (r.why || []).length) return false; const f = G.TNLinkList.facts(r, readyOf(r, out.req || {})); return f.sub === 'he' || f.sub === 'q' || f.langs.indexOf('he') >= 0 || f.langs.indexOf('en') >= 0; };
        const go = [];
        for (const g of ar.groups) { let n = 0; for (const r of g.rows) { if (n >= 2 || go.length >= 8) break; if (!hopeful(r)) continue; n++; if (testable(r) && !r.probe && !testingKeys.has(rowKey(r)) && !heDone.has(rowKey(r))) go.push(r); } }
        if (go.length) tester.add(go, rowKey);
      }
      if (G.TNLinkAI) G.TNLinkAI.ask([].concat(...ar.groups.map((g) => g.rows)), out.req, later);
      if (LL) {
        // with "only good links" off the weak rows are in the groups: they go to the bottom group too (unless all are weak)
        const weak = (r) => (r.why || []).length > 0;
        if (ar.groups.some((g) => g.rows.some((r) => !weak(r)))) { ar.groups.forEach((g) => { ar.bad = ar.bad.concat(g.rows.filter(weak)); g.rows = g.rows.filter((r) => !weak(r)); }); ar.groups = ar.groups.filter((g) => g.rows.length); }
        const n = {};
        ar.bad.forEach((r) => { n[r.why[0]] = (n[r.why[0]] || 0) + 1; });
        badWhy = Object.keys(n).sort((a, b) => n[b] - n[a]).map((w) => t(WHY_TEXT[w] || (/^p2p_/.test(w) ? 'src_why_' + w : 'src_why_failed')) + ' ' + n[w]).join(' · ');
      }
      // "show hidden" was pressed: a source whose hidden links would wait behind "show more" opens with it
      if (openBad) { openBad = false; ar.groups.forEach((g) => { if (g.rows.slice(topN(g.name)).some((r) => (r.why || []).length)) openG.add(g.name); }); }
      drawRows(ar.groups, ar.bad);
      const done = out.done >= out.total;
      if (!ladRows.length && !done) { if (!sheet.querySelector('.src_skel')) sheet.insertAdjacentHTML('beforeend', SKEL); }      // still searching: the placeholders stay
      else if (!ladRows.length) sheet.querySelectorAll('.src_skel').forEach((x) => x.remove());
      // 6.7.3: the chips, the action row and the info line are rebuilt only when what they show changed: a button is
      // not swapped under a finger between press and release, and the focus on it is not lost
      const kb = $('src_kinds'), ksig = JSON.stringify([ar.kinds, ar.off]);
      if (kb && kb._sig !== ksig) {
        kb._sig = ksig;
        kb.innerHTML = '';
        if (ar.kinds.length > 1) {                    // 6.1.3: filter by source
          const lab = document.createElement('span'); lab.className = 'hint'; lab.textContent = t('src_srcs'); kb.append(lab);
          const allOn = !ar.off.length;
          const chip = (id, label, on, fn) => { const b = TN.button('btn' + (on ? '' : ' ghost'), label, fn); b.setAttribute('aria-pressed', on ? 'true' : 'false'); b.setAttribute('data-k', 'kind:' + id); kb.append(b); };
          chip('*', t('src_all'), allOn, () => { TN.settings.set('sources_hidden', []); draw(last); });
          ar.kinds.forEach((k) => chip(k.name, groupLabel(k.name) + ' (' + k.n + ')', !allOn && !ar.off.includes(k.name), () => {
            const hh = new Set(filters().hidden);
            if (allOn) { ar.kinds.forEach((x) => hh.add(x.name)); hh.delete(k.name); }      // from "all": this source only
            else if (hh.has(k.name)) hh.delete(k.name); else hh.add(k.name);
            const left = ar.kinds.filter((x) => !hh.has(x.name)).length;
            TN.settings.set('sources_hidden', left ? [...hh] : []); draw(last);
          }));
        }
      }
      // 6.7.1: the top links are tested from the first rows on (no wait for every source)
      if (filters().autoTest && shown.length) {
        const cand = shown.filter((r) => testable(r) && !r.probe && !testingKeys.has(rowKey(r))).slice(0, 8);
        if (cand.length) tester.add(cand, rowKey);
      }
      // 7.0.2 (design_rd B5): Real-Debrid verdicts for the first RD rows - account list only, never an add-on /resolve,
      // never a new magnet (TNRdv.verify noAdd). A removed / gone / not-cached verdict marks the row with its reason
      rdvKick(shown.filter((r) => !rdvAsked.has(r)));
      p2pKick(shown);
      tbKick(shown).catch(() => null);
      ytKick([].concat(...Object.keys(out.groups || {}).map((g) => out.groups[g])).filter((r) => r && r.yt && !ytAsked.has(r)));
      const ib = (id, ico, label, full, fn) => {
        const b = TN.button('src_ib', '', fn);
        b.innerHTML = (TN.icon ? TN.icon(ico) : '') + '<span>' + esc(label) + '</span>';
        b.title = full; b.setAttribute('aria-label', full); b.setAttribute('data-k', id);
        return b;
      };
      const alive1 = (r) => playable(r) && !r.yt && !r.dm && !r.dead && !(r.probe && r.probe.ok === false) && rdAuto(r);
      const usable = (r) => alive1(r) && !(r.probe && r.probe.verdict && r.probe.verdict.play === 'no');
      // "the best": a tested-good link first (wherever it sits in the frozen list), else the first usable one;
      // 6.7.5: when every link left needs the compatibility engine, the first of those (it plays, only heavier)
      // 11.14.0 (owner): a link with Hebrew subtitles inside, medium-or-better picture and speed takes the card (heCardPick);
      // when none qualifies, the choice below as before
      // 11.14.1 (owner): a link the card could take whose quality, Hebrew subtitles or speed is not known yet is checked
      // first (heCardWait: the first few in the list's order, the "Test links" test); the card is drawn again as each answers
      const hePool = ar.one ? ar.top || [] : cardPool;
      const heWait = heHold ? [] : heCardWait(hePool, usable, (r) => testable(r) && !r.probe && !heDone.has(rowKey(r)));
      if (heWait.length) tester.add(heWait.filter((r) => !testingKeys.has(rowKey(r))), rowKey);
      const heBest = heCardPick(hePool, usable);
      // 11.18.1 (owner): a link that meets all of the owner's conditions (TNLinkList.ownerOk) takes the card first
      const LLp = G.TNLinkList, ownerBest = LLp && LLp.ownerOk ? hePool.find((r) => usable(r) && LLp.ownerOk(r, LLp.facts(r, readyOf(r, r.rq || {})))) : null;
      const best = hePool.find((r) => r.tagged && usable(r)) || ownerBest || heBest || (ar.one ? ar.top.length && (ar.top.find(usable) || ar.top.find(alive1)) || undefined : bestRowsNow.find((r) => usable(r) && r.probe && r.probe.ok === true) || bestRowsNow.find((r) => usable(r) && r.verified) || bestRowsNow.find(usable) || bestRowsNow.find(alive1));
      // V10 LINKS: after the first touch the card keeps its link while that link still works
      const held = LL && touched && bestNow && !LL.on() ? ladRows.find((r) => rowKey(r) === rowKey(bestNow) && usable(r)) : null;
      bestNow = held || best || null;
      if (LL) {
        LL.best(bestNow, (e) => { if (!bestNow || (e && e.detail > 0 && tapTooSoon(LL.card._mv, Date.now()) && touched)) return null; const b = bestNow; picked = {q: pickId(), k: rowKey(b)}; return press(b, b.el && b.el.isConnected ? b.el : null); }, rp ? clock(rp.t) : '');
        LL.draw(ladRows, ar.kinds, ar.off);
        LL.search(out.live || [], ladRows.length, done);
      }
      const canTest = shown.some(testable), busy = testing();
      const tsig = [best ? 1 : 0, canTest ? (busy ? 2 : 1) : 0].concat(out.cached ? 1 : []).join();
      if (top._sig !== tsig) {
        top._sig = tsig;
        top.innerHTML = '';
        if (best && !LL) { const b = TN.button('btn src_play', t('src_best'), () => { if (bestNow) play(bestNow, q, ctx); }); b.setAttribute('data-k', 'best'); top.append(b); }
        if (canTest) {
          const lt = busy ? t('src_stop') : t('src_test');
          top.append(ib('test', busy ? 'stop' : 'check', lt, lt, () => { if (testing()) stopTests(); else runTest(); draw(last); }));
        }
        if (out.cached) top.append(ib('again', 'refresh', t('src_again'), t('src_again'), () => pick(req, {noAuto: true, fresh: true})));      // V10 P9: a kept list
      }
      if (TN.progress && $('src_pg') && !LL) {
        if (!done && out.total > 0) { if (!searchPg) searchPg = TN.progress.open({title: t('src_find'), host: $('src_pg')}); searchPg.set(out.done, out.total); }
        else if (done && searchPg) { searchPg.done(true); searchPg = null; }
      }
      const prog = $('src_prog'), moreBox = $('src_more');
      let msg = LL && !done ? '' : !done ? (ladRows.length ? '' : t('src_loading', out.done, out.total)) : (ladRows.length ? '' : t('src_none'));
      if (net > 0 && shown.length && !LL) msg += (msg ? ' · ' : '') + t('src_net', Math.round(net / 1e5) / 10);
      if (done && !shown.length && !q.imdb && !TN.hasTmdbKey()) msg += ' ' + t('src_notmdb');
      const still = !done && shown.length && !LL ? out.total - out.done : 0;
      // 6.7.2: "show hidden (N)" with the reasons counted
      const rs = ar.hidden ? Object.keys(ar.why || {}).sort((a, b) => ar.why[b] - ar.why[a]).map((w) => t(WHY_TEXT[w] || (/^p2p_/.test(w) ? 'src_why_' + w : 'src_why_failed')) + ' ' + ar.why[w]) : [];
      const less = !ar.hidden && showAll && (filters().onlyGood || ar.cant > 0);
      const ytAll = false, ytBtn = false;          // 6.7.6: YouTube folds like every source (its own "show more")
      // the expanders: in the info line, and once more under a long list (where the extra rows join)
      const expanders = (host, sfx) => {
        if (LL) return;                              // the hidden ones are the last group of the list
        const hid = (label, on) => { const b = TN.button('btn ghost', label, () => { showAll = on; openBad = on; draw(last); }); b.setAttribute('data-k', 'hid' + sfx); return b; };
        if (ar.hidden) {
          const p = document.createElement('span');
          p.textContent = ' ' + (rs.length ? t('src_hidden_why', rs.join(' · ')) : t('src_hidden', ar.hidden)) + ' ';
          p.append(hid(t('src_hidden_n', ar.hidden), true));
          host.append(p);
        } else if (less) host.append(hid(t('src_hidden_less'), false));
        if (ytBtn) {
          const b = TN.button('btn ghost', ytAll ? t('src_yt_less') : t('src_yt_more', ar.ytMore), () => { TN.settings.set('sources_ytall', !filters().ytAll); draw(last); });
          b.setAttribute('data-k', 'yt' + sfx);
          host.append(b);
        }
      };
      const psig = JSON.stringify([msg, still, ar.hidden, rs, less, ytBtn, ytAll, ar.ytMore]);
      if (prog._sig !== psig) {
        prog._sig = psig;
        prog.textContent = '';
        prog.append(msg);
        // 6.7.1: rows are on the screen while some sources still search: one quiet line says how many
        if (still) {
          const s = document.createElement('span'); s.className = 'still-searching';
          s.textContent = t('src_still', still);
          prog.append(s);
        }
        expanders(prog, '');
      }
      if (LL && moreBox) { const s = net > 0 && shown.length ? t('src_net', Math.round(net / 1e5) / 10) : ''; if (moreBox.textContent !== s) moreBox.textContent = s; }
      const msig = LL ? moreBox._sig : shown.length > 8 ? JSON.stringify([ar.hidden, rs, less, ytBtn, ytAll, ar.ytMore]) : '';
      if (moreBox && moreBox._sig !== msig) {
        moreBox._sig = msig;
        moreBox.textContent = '';
        if (msig) expanders(moreBox, '2');
      }
      leads();
      const nb = $('src_tgnote');
      if (nb && nb.getAttribute('data-on') !== String(!!out.tgLogin)) {
        nb.setAttribute('data-on', String(!!out.tgLogin));
        nb.textContent = '';
        if (out.tgLogin) {
          const p = document.createElement('p'); p.className = 'src_info'; p.setAttribute('role', 'status'); p.dir = 'auto';
          p.textContent = t('src_tgnote') + ' ';
          const b = TN.button('btn', t('src_tgnote_btn'), () => TN.go('#/tglogin'));
          b.setAttribute('data-k', 'tglogin');
          p.append(b); nb.append(p);
        }
      }
      // 11.0.3: every source that did not run, with its reason and the place to set it up
      const sb = $('src_skip'), sl = skipLines(out.skipped);
      const ssig = JSON.stringify(sl.map((x) => [x.from, x.why, x.n, x.text]));
      if (sb && sb._sig !== ssig) {
        const open = !!(sb.firstChild && sb.firstChild.open);
        sb._sig = ssig; sb.textContent = '';
        if (sl.length) {
          const d = document.createElement('details'); d.className = 'src_errbox src_skipbox'; d.setAttribute('data-nofirst', ''); if (open) d.open = true;
          const sm = document.createElement('summary'); sm.setAttribute('data-k', 'skips'); sm.textContent = t('src_skip_n', sl.length); d.append(sm);
          sl.forEach((x) => {
            const p = document.createElement('p'); p.className = 'src_info src_skip'; p.dir = 'auto'; p.setAttribute('data-why', x.why);
            p.textContent = x.from + ': ' + skipText(x, t) + ' ';
            if (x.fix) { const fx = x.fix, b = TN.button('btn', t('src_skip_fix'), () => TN.go(fx)); b.setAttribute('data-k', 'skipfix'); p.append(b); }
            d.append(p);
          });
          sb.append(d);
        }
      }
      const eb = $('src_errs');
      if (eb && eb.getAttribute('data-n') !== String(out.errors.length)) {
        const open = !!(eb.firstChild && eb.firstChild.open);
        eb.setAttribute('data-n', String(out.errors.length));
        eb.innerHTML = out.errors.length ? `<details class="src_errbox" data-nofirst${open ? ' open' : ''}><summary data-k="errs">${esc(t('src_errs_n', out.errors.length))}</summary>` +
          out.errors.map((e) => `<p class="src_err" dir="auto">${esc(e.from)}: ${esc(t('src_err'))} (${esc(e.msg)})</p>`).join('') + '</details>' : '';
      }
      // 6.7.5 (A11): automatic play does not wait for every source and every test: the first link that was tested,
      // answered and is rated "top" starts the countdown; without one it waits for the end as before
      likeStep(hePool, usable, (r) => testable(r) && !r.probe && !heDone.has(rowKey(r)), searched);
      if (!like && netDone && !autoDone && !touched && filters().auto && !resumeBlocked()) {
        // 11.14.0: when a link qualifies for the best card by the Hebrew-subtitles rule, automatic play takes that link
        // (early once it was tested good), never another "top" link before it
        // 11.14.1: nothing starts early while the card still waits on a check (heWait): its answer may change the card
        const early = heWait.length ? null : heBest ? (heBest.probe && heBest.probe.ok === true ? heBest : null) : shown.find((r) => usable(r) && r.probe && r.probe.ok === true && r.rec && r.rec.tier === 'top');
        const go = early || (done && !testing() ? best : null);
        if (go) { autoDone = true; startAuto(go); }
      }
      firstLive();
      if (bestNow) preconnect(bestNow);
      // (pre-resolve needs rdv.js and linkcore, which load after the first rows: asked again at the next draw)
      if (done && bestNow && !prepTop && G.TNRdv && G.TNRdv.prepOn && G.TNRdv.prepOn()) { prepTop = true; prep(bestNow); }
    };
    // V10 FORMS: what the Telegram search found but cannot play without the viewer (tgforms.js leadBox)
    async function leads() {
      const host = $('src_leads'), S = G.TNForms && await TN.provider('tgsearch').catch(() => null), list = S && S.leads ? S.leads(q) : [];
      const F = list.length && await TN.provider('tgforms').catch(() => null);
      if (F && F.leadBox && host && host.isConnected) F.leadBox(host, list, {row: (s) => parseStream(s, ''), play: (r) => play(r, q, ctx)});
    }
    if (TN.on) { const off = TN.on('tgleads', () => { if (alive()) leads(); }); ctl.signal.addEventListener('abort', off); }
    // 6.1.4: a link starts playing: everything this sheet still does in the background stops (see play())
    function quiet() { stopAuto(); if (tester) tester.stop(); autoDone = true; netDone = true; if (current === ctl) current = null; try { ctl.abort(); } catch (e) { /* stopped */ } }
    const resumeBlocked = () => !alive() || !!$('src_setbox').firstChild;
    try {
      const out = opts && opts.seed ? opts.seed : await find(req, {signal: ctl.signal, onRows: draw, fresh: !!(opts && opts.fresh)});
      searched = true;                             // (done >= total alone is also true between the first source and the others)
      draw(out);
      const first = (LL && !LL.play.disabled && LL.play) || sheet.querySelector('.src_row:not(.dead)') || sheet.querySelector('.src_row');
      const sh = document.getElementById('sheet');
      // 6.7.3: back from the player: the row that was chosen has the focus again, in the middle of the screen
      // (a row beyond the first pieces of a long list does not exist yet: drawRows focuses it when it is built)
      wantPicked = !!(alive() && !touched && picked && picked.q === pickId());
      pickedFrom = null;
      // 11.14.0: not once the viewer touched the list (endFocus): the focus and the scroll position are theirs
      if (!focusPicked() && first && alive() && endFocus(touched, !!sh && sh.contains(document.activeElement), document.activeElement && document.activeElement.classList.contains('close'))) first.focus();
      if (wantPicked) { if (fillT) pickedFrom = document.activeElement; else wantPicked = false; }
      return out;
    } catch (e) { return null; }
  }

  // ------------------------------------------------------------ settings: filters, addon servers, Real-Debrid
  async function settingsPanel(el, onChange) {
    if (!el) return;
    style();
    const changed = () => { if (onChange) try { onChange(); } catch (e) { /* the list is gone */ } };
    const draw = () => {
      const f = filters();
      const opt = (v, label, cur) => `<option value="${esc(v)}"${String(cur) === String(v) ? ' selected' : ''}>${esc(label)}</option>`;
      el.innerHTML = `<div class="panel src_set" style="margin-top:12px"><h4>${esc(t('src_filters'))}</h4>` +
        `<label class="sel"><span>${esc(t('src_minq'))}</span><select id="src_fq">${[[0, t('src_any')], [480, '480p'], [720, '720p'], [1080, '1080p'], [2160, '4K']].map(([v, l]) => opt(v, l, f.minq)).join('')}</select></label>` +
        `<label class="sel"><span>${esc(t('src_lang'))}</span><select id="src_fl">${[['he', 'עברית'], ['en', 'English'], ['ru', 'Русский']].map(([v, l]) => opt(v, l, f.lang)).join('')}</select></label>` +
        `<label class="sw"><input type="checkbox" id="src_fo"${f.strictLang ? ' checked' : ''}><span>${esc(t('src_lang_only'))}</span></label>` +
        `<label class="sw"><input type="checkbox" id="src_fc"${f.hideCam ? ' checked' : ''}><span>${esc(t('src_hidecam'))}</span></label>` +
        `<label class="sw"><input type="checkbox" id="src_fa"${f.auto ? ' checked' : ''}><span>${esc(t('src_auto'))}</span></label>` +
        `<label class="sw"><input type="checkbox" id="src_fx"${f.autoTest ? ' checked' : ''}><span>${esc(t('src_autotest'))}</span></label>` +
        `<label class="sw"><input type="checkbox" id="src_fg"${f.onlyGood ? ' checked' : ''}><span>${esc(t('src_onlygood'))}</span></label>` +
        `<h4>${esc(t('src_addons'))}</h4><div id="src_al"></div>` +
        `<div class="links"><a class="btn ghost" href="#/addons">${esc(t('src_addons_page'))}</a></div><div id="src_rd"></div>` +
        `<div class="links"><button class="btn ghost" type="button" id="src_sb" aria-expanded="false">${esc(t('src_subs'))}</button></div><div id="src_subs"></div></div>`;
      const set = (k, v) => { TN.settings.set('sources_' + k, v); changed(); };
      el.querySelector('#src_fq').onchange = (e) => set('minq', Number(e.target.value) || 0);
      el.querySelector('#src_fl').onchange = (e) => set('lang', e.target.value);
      el.querySelector('#src_fo').onchange = (e) => set('langonly', !!e.target.checked);
      el.querySelector('#src_fc').onchange = (e) => set('hidecam', !!e.target.checked);
      el.querySelector('#src_fa').onchange = (e) => set('auto', !!e.target.checked);
      el.querySelector('#src_fx').onchange = (e) => set('autotest', !!e.target.checked);
      el.querySelector('#src_fg').onchange = (e) => set('onlygood', !!e.target.checked);
      TN.provider('addons').then(() => { const b = el.querySelector('#src_al'); if (b && G.TNAddons) G.TNAddons.panel(b, changed); }).catch(() => {});
      TN.provider('rd').then((rd) => rd && rd.settingsPanel && rd.settingsPanel(el.querySelector('#src_rd'))).catch(() => {});
      el.querySelector('#src_sb').onclick = (e) => {
        const box = el.querySelector('#src_subs');
        if (box.firstChild) { box.innerHTML = ''; e.currentTarget.setAttribute('aria-expanded', 'false'); return; }
        e.currentTarget.setAttribute('aria-expanded', 'true');
        TN.provider('subs').then((sb) => { if (sb && sb.settingsPanel && document.body.contains(box)) sb.settingsPanel(box, {compact: true}); }).catch(() => {});
      };
    };
    draw();
  }

  // ------------------------------------------------------------ hooks: Play on the title sheet, history rows
  // 6.5.1: a series the viewer is in the middle of gets "Continue S02E05" (straight to that episode's links), or
  // "Next episode" when the last one was watched to the end; a series never played here still opens its seasons.
  // 11.14.1 (owner): "If the video does not exist anywhere yet, there is no need for a search button." A film whose
  // release day (TMDb release_date, the viewer's local day by TN.air) is after today gets no Play: the page keeps its
  // plot, details (release date) and the other buttons, and the first of those takes the focus. No day (a bare year,
  // Cinemeta) or no TN.air = Play as before. A series keeps its button: it opens the seasons or a played episode, and
  // "Next episode" only goes to one that has aired (nextEpisode)
  TN.addTitleAction((acts, {type, id, title, detail, poster}) => {
    if (type !== 'tv' && TN.air && detail && TN.air.unaired(detail.release_date) === true) return;
    // 11.18.0: without a TMDb key the seasons page of the open catalogue (by the IMDb number): the other one only asked for a key
    const tt = String((detail && detail.imdb_id) || ''), cine = /^tt\d+$/.test(tt) && (!id || !TN.hasTmdbKey());
    const seasons = () => { TN.closeModal(); TN.go(TN.link('catalog', cine ? {m: 'tv', v: 'cseasons', id: tt} : {m: 'tv', v: 'seasons', id})); };
    let label = t('src_play'), run = seasons;
    const b = TN.button('btn', label, () => run());
    if (type !== 'tv') {
      b.setAttribute('data-rk', 'movie:' + id);   // V10 U4: the title whose kept verdict may be shown beside the button
      run = () => pick({type: 'movie', id, title, original: detail && detail.original_title, year: ((detail && detail.release_date) || '').slice(0, 4),
        imdb: (detail && detail.imdb_id) || '', poster});
    } else {
      let last = null;
      try { last = lastEpisodeOf(TN.store.history(), id); } catch (e) { last = null; }
      if (last) {
        const req = {type: 'tv', id, title, original: detail && detail.original_name, season: last.season, episode: last.episode, poster,
          imdb: (detail && detail.imdb_id) || '', show: detail || null};
        const r = (TN.get(RES, {}) || {})[last.key] || last.progress;
        const done = !!(r && Number(r.d) > 0 && Number(r.t) >= Number(r.d) * 0.95);        // (player.js isWatched)
        if (!done) { b.setAttribute('data-rk', keyOf(req)); label = t('src_continue', seCode(last.season, last.episode)); run = () => pick(req); }
        else {
          label = t('src_next_ep');
          let busy = false;                       // (not `disabled`: a disabled focused button drops the TV focus)
          run = () => {
            if (busy) return;
            busy = true;
            b.setAttribute('aria-busy', 'true');
            nextEpisode(req).then((n) => (n ? pick(n) : seasons()), seasons).then(() => { busy = false; b.removeAttribute('aria-busy'); });
          };
        }
        b.textContent = label;
      }
    }
    b.setAttribute('data-autofocus', '');
    acts.prepend(b);
  });
  TN.addHistoryHandler((e) => {
    const key = String((e && e.key) || ''), playAddr = String((e && e.play) || '');
    let m = /^tv:(\d+):(\d+):(\d+)$/.exec(key);
    if (m) { pick({type: 'tv', id: m[1], season: +m[2], episode: +m[3], poster: e.thumb || ''}); return true; }
    m = /^movie:(\d+)$/.exec(key);
    // a film that was really played (it has a resume point here, or Kodi's play address): straight to the links
    if (m && (resumeOf(key) || (/[?&]a=play\b/.test(playAddr) && /plugin\.video\.nova\//.test(playAddr)))) {
      const p = new URLSearchParams(playAddr.split('?')[1] || '');
      pick({type: 'movie', id: m[1], title: p.get('q') || e.label || '', poster: e.thumb || ''});
      return true;
    }
    return false;
  });

  TN.registerProvider('sources', Object.assign({kinds: ['service'], label: t('src_title'),
    ready: readyOf, readyTitle, prepare,
    open: pick, openNext, pick, find, play, playMagnet, arrange, iaBest, iaFile, register, addons, addonsAll, setAddons, nextEpisode, nextOfFile, resumeOf, dropResume, complete, settingsPanel,
    servicesPanel: settingsPanel, testRow, probeUrl, addonRows, startPre, devEnv, inShell, filters, altTitles, links}, pure));
})(typeof self !== 'undefined' ? self : globalThis);
