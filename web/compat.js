'use strict';
// TeleNova web (5.1): the fallback playback engine. A browser plays MP4 / WebM / HLS with H.264 + AAC and little
// else; most Telegram and Real-Debrid releases are MKV with HEVC and AC3 / E-AC3 / DTS sound, and old ones are AVI /
// XviD or MPEG-TS. This module plays those through libmedia's AVPlayer (LGPL, vendor/avplayer-1.3.1/COPYING.LGPLv3):
// demuxing in JavaScript, then - per stream - the browser's own decoder (MSE / WebCodecs) when it has one, else a
// WebAssembly decoder (fetched the first time that codec is met; 11.14.0: from this site's own copy, checked against
// its SHA-256, with jsDelivr at the pinned version as the fallback).
//
// The player (player.js) keeps its whole interface: attach(v, url, opts) makes the <video> element it already drives
// answer for the engine - currentTime, duration, paused, volume, playbackRate, play(), pause() and the media events
// (loadedmetadata, playing, pause, timeupdate, seeking, seeked, waiting, ended, error) - so buttons, keys, the resume
// point, "next episode" and the subtitle search work as with any other video. Subtitles added to the <video> as text
// tracks are drawn by this module (the element itself shows nothing while the engine plays).
//
// Service 'compat': supported() -> bool; attach(v, url, {at, live, langs, ext, cors}) -> Promise<{detach(), engine, info()}>;
// pure helpers for node tests: toMs, fromMs, activeCues, cueHtml, pickSubtitle, codecName.
// 11.14.4: pcmDecode(kind, frames, {rate, chan, priv}) -> Promise<{x: mono Float32Array, sr} | null> - the engine's
//   FFmpeg WebAssembly sound decoders for the AI subtitles (audiofetch.js decodePack, after the device's own ways).
// 6.7.5: ext (the container the link test found: extOf(container)) goes to the engine - MPEG-TS / MPEG-PS are known
//   to it only by extension, and an address without one costs it an extra request. cors: false rejects at once with
//   Error('nocors'); cors undefined on another site's http address is checked first with one 2-byte request (4 s),
//   so a host the engine cannot read costs a moment, not the loader's retries. warm(sniff) may also fetch the sound
//   decoder the file will need. unlock() (also self.TNCompat.unlock) starts the sound inside the viewer's tap.
// Limits (said plainly in the player when they bite): software decoding of 4K HEVC is too slow on weak devices; the
// first use of a codec downloads its decoder (0.3-2 MB); picture in picture and AirPlay belong to the <video> element
// and are not available while this engine plays.
(function (G) {
  const VENDOR = 'vendor/avplayer-1.3.1/avplayer.js';
  // ------------------------------------------------------------ pure helpers
  const toMs = (sec) => BigInt(Math.max(0, Math.floor((Number(sec) || 0) * 1000)));
  const fromMs = (ms) => { try { return Number(ms) / 1000 || 0; } catch (e) { return 0; } };
  // the cues to show at time t (seconds) from tracks = [{mode, cues: [{startTime, endTime, text}]}]
  function activeCues(tracks, t) {
    const out = [];
    for (const tr of tracks || []) {
      if (!tr || tr.mode !== 'showing' || !tr.cues) continue;
      for (let i = 0; i < tr.cues.length; i++) {
        const c = tr.cues[i];
        if (c && c.startTime <= t && t < c.endTime) out.push(String(c.text || ''));
      }
    }
    return out;
  }
  const esc = (x) => String(x).replace(/[&<>"]/g, (c) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]));
  // WebVTT cue text -> safe HTML: only <i> <b> <u> survive, every other tag is dropped, line breaks kept
  function cueHtml(text) {
    return esc(String(text || '').replace(/\r/g, ''))
      .replace(/&lt;(\/?)([ibu])&gt;/gi, '<$1$2>')
      .replace(/&lt;\/?[a-z][^&]*?&gt;/gi, '')
      .replace(/\n/g, '<br>');
  }
  // streams = [{id, mediaType, metadata: {language, title}}]; the subtitle stream in one of the wanted languages, or -1
  function pickSubtitle(streams, langs) {
    const want = (langs || []).map((l) => String(l).toLowerCase());
    const NAMES = {he: ['he', 'heb', 'iw', 'hebrew', 'עברית'], ru: ['ru', 'rus', 'russian', 'русский'], en: ['en', 'eng', 'english']};
    for (const l of want) {
      const names = NAMES[l] || [l];
      for (const st of streams || []) {
        if (!st || String(st.mediaType).toLowerCase() !== 'subtitle') continue;
        const md = st.metadata || {};
        const lang = String(md.language || md.LANGUAGE || '').toLowerCase(), title = String(md.title || md.TITLE || '').toLowerCase();
        if (names.indexOf(lang) >= 0 || names.some((n) => n.length > 2 && title.indexOf(n) >= 0)) return st.id;
      }
    }
    return -1;
  }
  function supported() {
    return typeof G.WebAssembly === 'object' && typeof G.BigInt === 'function' && typeof G.AudioContext !== 'undefined' ||
           (typeof G.WebAssembly === 'object' && typeof G.BigInt === 'function' && typeof G.webkitAudioContext !== 'undefined');
  }

  // 6.7.5: the container of the link test (sources.sniff) -> the extension the engine knows it by ('' = let it look)
  const EXTS = {mkv: 'mkv', matroska: 'mkv', webm: 'webm', mp4: 'mp4', mov: 'mp4', avi: 'avi', ts: 'ts', m2ts: 'ts', mpegps: 'mpg', mpg: 'mpg',
    flv: 'flv', ogg: 'ogg', mp3: 'mp3', flac: 'flac', aac: 'aac', wav: 'wav'};
  function extOf(container) { const k = String(container || '').toLowerCase(); return Object.prototype.hasOwnProperty.call(EXTS, k) ? EXTS[k] : ''; }
  // 6.7.5: can the engine read this address? same-origin, blob: and data: always; another site only with CORS
  function crossOrigin(url) {
    try {
      const base = (G.location && G.location.href) || undefined;
      const u = new URL(String(url), base);
      if (!/^https?:$/.test(u.protocol)) return false;
      return !(G.location && G.location.origin) || u.origin !== G.location.origin;
    } catch (e) { return false; }
  }
  // one 2-byte CORS request: resolves true (readable), false (the host forbids reading or is down), 'http' (it
  // answered, but not with the file: 4xx / 5xx) or null (no answer within ms: unknown, the engine tries)
  function corsCheck(url, ms) {
    if (typeof G.fetch !== 'function') return Promise.resolve(null);
    let ctl = null;
    try { ctl = typeof G.AbortController === 'function' ? new G.AbortController() : null; } catch (e) { ctl = null; }
    return new Promise((res) => {
      const tm = setTimeout(() => { res(null); try { if (ctl) ctl.abort(); } catch (e) { /* done */ } }, ms || 4000);
      let p;
      try { p = G.fetch(url, {mode: 'cors', credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer', headers: {Range: 'bytes=0-1'}, signal: ctl ? ctl.signal : undefined}); }
      catch (e) { clearTimeout(tm); res(false); return; }
      Promise.resolve(p).then((r) => {
        clearTimeout(tm);
        const good = !!r && (r.status === 200 || r.status === 206) ? true : 'http';
        try { if (r && r.body && r.body.cancel) { const c = r.body.cancel(); if (c && c.catch) c.catch(() => {}); } } catch (e) { /* no body */ }
        try { if (ctl) ctl.abort(); } catch (e) { /* done */ }   // a host that ignores Range must not send the whole file
        res(good);
      }, () => { clearTimeout(tm); res(false); });
    });
  }
  const RD_DL = /(^|\.)download\.real-debrid\.com$/i;
  const hostOf = (u) => { try { return new URL(String(u)).hostname; } catch (e) { return ''; } };
  const nocors = () => { const e = new Error('nocors'); e.code = 'nocors'; return e; };
  // 6.7.5 (P1): the sound decoders no browser has, fetched ahead into the HTTP cache (jsDelivr serves them immutable).
  // The address is the one the engine itself builds: <base>/decode/<codec>{-simd|-atomic|}.wasm with its own two
  // feature tests. Picture decoders are not fetched ahead: most devices decode the picture themselves.
  const WASM_BASE = 'https://cdn.jsdelivr.net/gh/zhaohappy/libmedia@1.3.1/dist';
  const SOUND = {ac3: 'ac3', eac3: 'eac3', dts: 'dca', dca: 'dca'};
  let wasmKind = null;
  function wasmSuffix() {
    if (wasmKind != null) return wasmKind;
    const bytes = (b64) => { const bin = G.atob(b64), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; };
    try {
      const simd = G.WebAssembly.validate(bytes('AGFzbQEAAAABBQFgAAF7AhIBA2VudgZtZW1vcnkCAwGAgAIDAgEACgoBCABBAP0ABAAL'));
      const atomic = G.WebAssembly.validate(bytes('AGFzbQEAAAABBgFgAX8BfwISAQNlbnYGbWVtb3J5AgMBgIACAwIBAAcJAQVsb2FkOAAACgoBCAAgAP4SAAAL'));
      wasmKind = simd ? '-simd' : atomic ? '-atomic' : '';
    } catch (e) { wasmKind = ''; }
    return wasmKind;
  }
  function decoderUrls(sn) {
    const out = [];
    for (const a of (sn && sn.audio) || []) {
      const name = SOUND[String(a || '').toLowerCase()];
      const path = name ? 'decode/' + name + wasmSuffix() + '.wasm' : '';
      // 11.14.0: the site's own copy when its manifest is read and lists the file (the same address getWasm reads)
      const u = !path ? '' : own && own.files[path] ? own.base + '/' + path : WASM_BASE + '/' + path;
      if (u && out.indexOf(u) < 0) out.push(u);
    }
    return out;
  }
  // 11.13.0: the engine reads its WebAssembly files (decoders, resampler) from a git tag on jsDelivr (gh/.../libmedia@1.3.1,
  // the address it builds itself): a tag can be moved by the repository's owner, and nothing checked what came. No npm
  // package of libmedia 1.3.1 carries the .wasm files (@libmedia/avplayer, avcodec, audioresample and audiostretchpitch
  // 1.3.1 were looked at), so the immutable npm path is not open. Instead each file can be checked against its SHA-256
  // before the engine compiles it: WASM_SHA256 = {'decode/ac3-simd.wasm': '<64 hex digits>', ...} (paths under dist/),
  // to be filled from a trusted download - never from this code. While it is empty the engine reads the files as before;
  // once it holds any entry, a file that is not listed or does not match is refused (the engine then fails to open
  // that stream, and the player goes on to its next step).
  const WASM_SHA256 = {};
  // the decoder files by codec id, as the engine names them (avplayer.js module 70178; the player never asks encoders)
  const DEC = {2: 'mpeg2video', 27: 'h264', 30: 'theora', 86018: 'aac', 86019: 'ac3', 86056: 'eac3', 86020: 'dca', 86017: 'mp3',
    173: 'hevc', 196: 'vvc', 12: 'mpeg4', 225: 'av1', 86051: 'speex', 86076: 'opus', 86028: 'flac', 86021: 'vorbis', 139: 'vp8',
    167: 'vp9', 86022: 'dvaudio', 24: 'dvvideo', 3: 'h261', 4: 'h263', 20: 'h263', 19: 'h263', 14: 'msmpeg4', 15: 'msmpeg4',
    16: 'msmpeg4', 5: 'msmpeg4', 6: 'msmpeg4', 68: 'msmpeg4', 69: 'msmpeg4', 86036: 'ra', 86057: 'ra', 86073: 'ra', 86023: 'wma',
    86024: 'wma', 86052: 'wma', 86054: 'wma', 86053: 'wma', 17: 'wmv', 18: 'wmv', 71: 'wmv', 7: 'mjpeg', 61: 'png', 171: 'webp',
    97: 'gif', 96: 'tiff', 78: 'bmp'};
  function wasmPath(type, codec) {
    const sx = wasmSuffix();
    if (type === 'resampler') return 'resample/resample' + sx + '.wasm';
    if (type === 'stretchpitcher') return 'stretchpitch/stretchpitch' + sx + '.wasm';
    if (type === 'scaler') return 'scale/scale' + sx + '.wasm';
    if (type !== 'decoder') return null;
    const c = Number(codec);
    const name = c > 65536 && c <= 65572 ? 'pcm' : c >= 69632 && c <= 69683 ? 'adpcm' : Object.prototype.hasOwnProperty.call(DEC, c) ? DEC[c] : '';
    return name ? 'decode/' + name + sx + '.wasm' : null;
  }
  const hashesOn = () => Object.keys(WASM_SHA256).length > 0;
  const hexOf = (buf) => Array.from(new Uint8Array(buf), (b) => (b < 16 ? '0' : '') + b.toString(16)).join('');
  const refused = (path) => Object.assign(new Error('wasm refused: ' + path), {code: 'wasm_hash'});
  // 11.14.0: one checked read: the bytes at url when their SHA-256 is want, else an error (code 'wasm_hash' when the
  // bytes differ or nothing can check them)
  async function checkedBytes(url, want, path, same, ms) {
    const C = G.crypto && G.crypto.subtle;
    want = String(want || '').toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(want) || !C) throw refused(path);
    const ac = typeof G.AbortController === 'function' ? new G.AbortController() : null;
    const tm = setTimeout(() => { if (ac) ac.abort(); }, ms || 30000);
    try {
      const r = await G.fetch(url, {mode: 'cors', credentials: same ? 'same-origin' : 'omit', signal: ac ? ac.signal : undefined});
      if (!r.ok) throw new Error('wasm ' + r.status);
      const buf = await r.arrayBuffer();
      if (hexOf(await C.digest('SHA-256', buf)) !== want) throw refused(path);
      return buf;
    } finally { clearTimeout(tm); }
  }
  async function wasmBytes(path, ms) {
    return checkedBytes(WASM_BASE + '/' + path, WASM_SHA256[path], path, false, ms);
  }
  // 11.14.0: the owner's decision ("stability, fast decoding and quality"): the same 1.3.1 files are served by this
  // site (vendor/libmedia-1.3.1/, copied once from the release by .github/workflows/vendor-libmedia.yml, kept by the
  // service worker after the first use) with manifest.json = {version, files: {'decode/ac3-simd.wasm': '<sha-256>'}}.
  // A file the manifest lists is read from here and handed to the engine only when its SHA-256 matches; no manifest,
  // a file it does not list, a failed read or other bytes -> jsDelivr exactly as before.
  const OWN_DIR = 'vendor/libmedia-1.3.1';
  const OWN_PATH = /^(?:decode|resample|stretchpitch|scale)\/[a-z0-9_-]+\.wasm$/;
  let own = null;          // null: not read yet; false: this site has no usable manifest; {base, files}
  let ownP = null, ownRetry = 0;
  // the folder's address next to the page; null outside a page (nothing to read it from)
  function ownBase() {
    try { return G.location && /^https?:$/.test(G.location.protocol) ? new URL(OWN_DIR, G.location.href).href : null; } catch (e) { return null; }
  }
  function ownManifest(ms) {
    if (own !== null) return Promise.resolve(own);
    if (!ownP) {
      const base = ownBase();
      if (!base) { own = false; return Promise.resolve(own); }
      if (Date.now() < ownRetry) return Promise.resolve(false);   // no answer a moment ago: jsDelivr, asked again later
      const ac = typeof G.AbortController === 'function' ? new G.AbortController() : null;
      const tm = setTimeout(() => { if (ac) ac.abort(); }, ms || 6000);
      ownP = Promise.resolve().then(() => G.fetch(base + '/manifest.json', {credentials: 'same-origin', signal: ac ? ac.signal : undefined}))
        .then((r) => {
          if (!r || !r.ok) return false;              // not there (yet): jsDelivr for this page's life
          return r.json().then((m) => {
            const files = {};
            const list = m && m.version === '1.3.1' && m.files && typeof m.files === 'object' ? m.files : {};
            for (const k of Object.keys(list)) {
              const h = String(list[k] || '').toLowerCase();
              if (OWN_PATH.test(k) && /^[0-9a-f]{64}$/.test(h)) files[k] = h;
            }
            return Object.keys(files).length ? {base, files} : false;
          }, () => false);
        })
        .then((m) => { clearTimeout(tm); own = m; ownP = null; return m; },
          () => { clearTimeout(tm); ownP = null; ownRetry = Date.now() + 60000; return false; });   // no answer: jsDelivr now, asked again in a minute
    }
    return ownP;
  }
  // a copy whose bytes did not match is dropped from the service worker's caches, so the next read is a fresh one
  function forget(url) {
    try {
      const S = G.caches;
      if (S && S.keys) S.keys().then((ks) => Promise.all(ks.map((k) => S.open(k).then((c) => c.delete(url))))).catch(() => {});
    } catch (e) { /* no caches */ }
  }
  // what the engine gets for path: checked bytes from this site, else what it got before 11.14.0 (jsDelivr's address,
  // or jsDelivr's bytes checked against WASM_SHA256 while that table holds any entry)
  async function wasmSource(path) {
    const m = own;                                   // read by attach() / warm(sniff) before the engine asks
    if (m && m.files[path]) {
      const url = m.base + '/' + path;
      try { return await checkedBytes(url, m.files[path], path, true); } catch (e) {
        if (e && e.code === 'wasm_hash') forget(url);
        mark('wasm_own_failed', {path, why: String((e && e.code) || (e && e.message) || e)});
      }
    }
    return hashesOn() ? wasmBytes(path) : WASM_BASE + '/' + path;
  }
  // the engine's option getWasm(type, codecId, mediaType): a URL / bytes it compiles, or a promise of an already
  // compiled resource. jsDelivr's URL is answered at once as before when the site's manifest (read by attach() before
  // the engine starts) does not list the file and no hash is set; otherwise a promise: the chosen source goes back
  // through the engine's own getResource, which compiles it (getWasm answers it at once on that second call).
  function wasmGetter(engine) {
    const ok = {};
    return function (type, codec, media) {
      const path = wasmPath(type, codec);
      if (!path) return null;
      if (ok[path]) return ok[path];
      if (!hashesOn() && !(own && own.files[path])) return WASM_BASE + '/' + path;   // 11.14.0: not on this site
      return wasmSource(path).then((src) => {
        ok[path] = src;
        try { return engine().getResource(type, codec, media); } finally { delete ok[path]; }
      });
    };
  }
  const fetched = {};
  function prefetch(sn) {
    try {
      const c = G.navigator && G.navigator.connection;
      if ((c && c.saveData) || typeof G.fetch !== 'function') return;
      // 11.14.0: after the manifest, so the head start fills the cache the engine will read from
      ownManifest().then(() => {
        for (const u of decoderUrls(sn)) {
          if (fetched[u]) continue;
          fetched[u] = 1;
          const same = !!own && u.indexOf(own.base + '/') === 0;
          Promise.resolve(G.fetch(u, {mode: 'cors', credentials: same ? 'same-origin' : 'omit'})).then((r) => (r && r.arrayBuffer ? r.arrayBuffer() : null)).catch(() => { delete fetched[u]; });
        }
      }).catch(() => { /* only a head start */ });
    } catch (e) { /* only a head start */ }
  }
  const mark = (stage, extra) => { try { const P = G.TNPerf; if (P && P.mark) P.mark(stage, extra); } catch (e) { /* timing only */ } };

  // ------------------------------------------------------------ the engine
  let libP = null;
  function lib() {
    if (G.AVPlayer) return Promise.resolve(G.AVPlayer.default || G.AVPlayer);
    if (!libP) {
      libP = G.TN.loadScript(VENDOR).then(() => {
        const A = G.AVPlayer && (G.AVPlayer.default || G.AVPlayer);
        if (!A) throw new Error('engine');
        return A;
      }).catch((e) => { libP = null; throw e; });
    }
    return libP;
  }
  // 6.1.5: a call of the engine that never settles (a decoder fetch or the sound start hanging) throws after ms
  const deadline = (p, ms, what) => new Promise((ok, no) => {
    const tm = setTimeout(() => no(new Error(what || 'timeout')), ms);
    Promise.resolve(p).then((x) => { clearTimeout(tm); ok(x); }, (e) => { clearTimeout(tm); no(e); });
  });
  // RD start: the same for a step that reads the file: past ms it ends only when bytes() stood still for `idle` ms (a slow
  // line that still delivers is waited for; 3 minutes at most)
  const movingDeadline = (p, ms, what, bytes, idle) => new Promise((ok, no) => {
    const t0 = Date.now();
    let last = bytes(), at = t0;
    const tm = setInterval(() => {
      const n = bytes(), t = Date.now();
      if (n !== last) { last = n; at = t; }
      if (t - t0 >= ms && (t - at >= idle || t - t0 > 180000)) { clearInterval(tm); no(new Error(what)); }
    }, 500);
    Promise.resolve(p).then((x) => { clearInterval(tm); ok(x); }, (e) => { clearInterval(tm); no(e); });
  });
  // 6.1.6: how many seconds the engine reads ahead (libmedia preLoadTime = the demuxer's packet queue, kept full while
  // playing). Its default 4 s empties on any dip of a weak line; the start does not wait for the whole queue, so a
  // deeper one costs only memory. Picked from the measured line (TN.get('net_bw'), bits/s): weaker line -> deeper.
  function preloadSecs(opts) {
    if (opts && opts.live) return 4;
    // RD start: an iPhone closes a page that holds too much memory (a 4K file of 80 Mbit/s x 10 s = 100 MB): at most
    // about 32 MB ahead there, never under 3 s
    const n = lineSecs(), br = Number(opts && opts.bitrate) || 0;
    let ios = false;
    try { const N = G.navigator; ios = /iPhone|iPad|iPod/.test(N.userAgent) || (/Macintosh/.test(N.userAgent) && N.maxTouchPoints > 1); } catch (e) { ios = false; }
    return ios && br > 0 ? Math.max(3, Math.min(n, Math.floor(32e6 * 8 / br))) : n;
  }
  function lineSecs() {
    let bw = 0;
    try { bw = Number(G.TN && G.TN.get && G.TN.get('net_bw')) || 0; } catch (e) { /* unknown */ }
    if (!bw) return 10;
    if (bw < 3e6) return 20;
    if (bw < 8e6) return 15;
    if (bw < 25e6) return 10;
    return 8;
  }
  // 6.1.6: warm-up - the engine script loads and the decoder CDN connection (TLS) is opened before the first file,
  // so the start of a compat file does not pay for them; safe to call many times (the links sheet / player may call it)
  let warmed = false;
  function warm(sn) {
    if (!supported()) return;
    if (sn && typeof sn === 'object') prefetch(sn);   // 6.7.5: the sound decoder this file will ask for
    if (warmed) return;
    warmed = true;
    try {
      const d = G.document;
      if (d && d.head) {
        const l = d.createElement('link');
        l.rel = 'preconnect'; l.href = 'https://cdn.jsdelivr.net'; l.crossOrigin = 'anonymous';
        d.head.appendChild(l);
      }
    } catch (e) { /* no page */ }
    lib().catch(() => { warmed = false; });
  }
  // 6.6: resolves when the engine script is loaded (the player's preparation steps); never loads twice
  const ready = () => (supported() ? lib().then(() => true) : Promise.reject(new Error('unsupported')));
  const RETRIES = 5;                                  // 6.7.5: see attach()
  const PROPS = ['currentTime', 'duration', 'paused', 'ended', 'volume', 'muted', 'playbackRate', 'readyState', 'videoWidth', 'videoHeight',
                 'buffered', 'error', 'play', 'pause', 'seeking'];

  // 6.6.1: iPhone / iPad Safari: the 'playback' audio session plays through the ringer / silent switch (the WebAudio
  // sound of the engine is silenced by it otherwise); no effect where the API is missing (the iOS app sets it natively)
  function iosPlayback(g) {
    try { const n = g && g.navigator; if (n && n.audioSession && n.audioSession.type !== 'playback') n.audioSession.type = 'playback'; } catch (e) { /* not allowed */ }
  }
  // 6.7.5: inside the viewer's tap (sources.play, the big play button): the iOS 'playback' session, and the engine's
  // AudioContext made / resumed while the gesture still counts, so its sound needs no second tap. The context is
  // made here only when the engine script is loaded, and handed to the engine (it creates one only when none
  // exists), so nothing of the engine's own start-up runs twice. Synchronous; never throws.
  function unlock() {
    try {
      iosPlayback(G);
      const A = G.AVPlayer && (G.AVPlayer.default || G.AVPlayer);
      if (!A) return false;
      if (!A.audioContext) {
        const AC = G.AudioContext || G.webkitAudioContext;
        if (typeof AC !== 'function') return false;
        A.audioContext = new AC();
      }
      const ac = A.audioContext;
      if (ac && ac.state === 'suspended' && typeof ac.resume === 'function') { const p = ac.resume(); if (p && p.catch) p.catch(() => {}); }
      return true;
    } catch (e) { return false; }
  }
  // v: the player's <video>; url: https / same-origin / blob address. Resolves when the first picture or sound is ready.
  // 7.1 (start within 5 s, F5): opts.signal (AbortSignal) - a losing engine start stops and is destroyed at once, and
  // never plays after the abort (no second audible stream, no leaked bandwidth). Rejects with code 'aborted'.
  const abortErr = () => { const e = new Error('aborted'); e.code = 'aborted'; return e; };
  async function attach(v, url, opts) {
    opts = opts || {};
    const sig = opts.signal || null;
    if (sig && sig.aborted) throw abortErr();
    if (!supported()) throw new Error('unsupported');
    if (opts.cors === false) throw nocors();   // 6.7.5: the link test already saw that the host forbids reading
    warm(); // 6.1.6: the decoder CDN connection opens while the engine script loads
    // 6.7.5: not known: asked once, while the engine script loads
    const readable = opts.cors === undefined && crossOrigin(url) ? corsCheck(url, 4000) : Promise.resolve(true);
    const libReady = lib();
    libReady.catch(() => {});
    const can = await readable;
    // RD start: Real-Debrid's download hosts let every page read them, so a refusal there is a dead host, not a rule
    if (can === false && RD_DL.test(hostOf(url))) { const e = new Error('http'); e.code = 'http'; throw e; }
    if (can === false) throw nocors();
    if (can === 'http') { const e = new Error('http'); e.code = 'http'; throw e; }
    const ownReady = ownManifest();                  // 11.14.0: which decoder files this site serves itself
    const AV = await libReady;
    // 11.14.0: at most 1.5 s more for the manifest (same site as the engine just read; usually long answered): without
    // it the engine reads jsDelivr as before
    let ownTm = null;
    await Promise.race([ownReady, new Promise((res) => { ownTm = setTimeout(res, 1500); })]);
    clearTimeout(ownTm);
    if (sig && sig.aborted) throw abortErr();
    mark('engine_ready');
    const doc = v.ownerDocument;
    const box = doc.createElement('div');
    box.className = 'cp-box';
    box.style.cssText = 'position:absolute;top:0;left:0;width:100%;height:100%;background:#000';
    const cues = doc.createElement('div');
    cues.className = 'cp-cues';
    cues.setAttribute('aria-live', 'off');
    cues.style.cssText = 'position:absolute;left:4%;right:4%;bottom:9%;text-align:center;pointer-events:none;font-size:clamp(16px,2.6vw,40px);' +
      'line-height:1.35;color:#fff;text-shadow:0 0 4px #000,0 0 4px #000,0 2px 6px #000;white-space:pre-wrap;z-index:1';
    // the element itself goes quiet and invisible; it stays in the page because the player and subs.js hold it
    try { v.pause(); } catch (e) { /* nothing played */ }
    try { v.removeAttribute('src'); v.load(); } catch (e) { /* no source */ }
    const oldVis = v.style.visibility;
    v.style.visibility = 'hidden';
    v.parentNode.insertBefore(box, v.nextSibling);
    v.parentNode.insertBefore(cues, box.nextSibling);

    const st = {t: Number(opts.at) || 0, dur: NaN, paused: true, ended: false, vol: v.volume, muted: v.muted, rate: 1, ready: 0, seeking: false,
                err: null, w: 0, h: 0, dead: false, info: {}, seekAt: 0,
                suspended: false, moved: Date.now(), stalled: false, lastT: -1};
    const fire = (name) => { if (!st.dead) { try { v.dispatchEvent(new Event(name)); } catch (e) { /* closed */ } } };
    const player = new AV({container: box, enableHardware: true, enableWebCodecs: true,
      // 6.1.1: no engine worker - inside it every WebAssembly sound decoder failed to open (AC3, E-AC3 / DDP5.1, DTS:
      // 'open audio decoder failed, -48'), the sound stopped the picture after ~4 s; on the page they all play
      enableWorker: false, isLive: !!opts.live,
      getWasm: wasmGetter(() => player),               // 11.13.0: the files' SHA-256 checked before they are compiled
      // the browser's own pipeline whenever it can take every stream (MKV with H.264 + AAC): least CPU, real <video>
      preLoadTime: preloadSecs(opts)}); // 6.1.6: adaptive (was 6)
    const E = AV.Events || {};
    let chain = Promise.resolve();                     // the engine's calls must not overlap
    const run = (fn) => { chain = chain.then(() => (st.dead ? null : fn())).catch((e) => { fail(e); }); return chain; };
    function fail(e) {
      if (st.dead || st.err) return;
      st.err = {code: 4, message: String((e && e.message) || e || 'engine')};
      fire('error');
    }
    const applyVol = () => { try { player.setVolume(st.muted ? 0 : st.vol, true); } catch (e) { /* not ready */ } };
    function drawCues() {
      // 11.14.11: one renderer - the player's burned-in-subtitle mask (.pl-masked) draws the page's lines itself
      let masked = false;
      try { masked = !!(cues.parentNode && cues.parentNode.classList && cues.parentNode.classList.contains('pl-masked')); } catch (e) { masked = false; }
      const list = masked ? [] : activeCues(Array.prototype.slice.call(v.textTracks || []), st.t);
      const html = list.map(cueHtml).join('<br>');
      if (cues._html !== html) { cues._html = html; cues.innerHTML = html ? '<span dir="auto" style="background:rgba(0,0,0,.45);padding:.08em .4em;border-radius:.2em;box-decoration-break:clone;-webkit-box-decoration-break:clone">' + html + '</span>' : ''; }
    }
    // while a jump is in flight the engine still reports the old place; a jump that never reports back (asked for
    // while the file was still opening) must not freeze the clock, so after 4 s the engine's time counts again
    player.on(E.TIME || 'time', (pts) => {
      if (st.seeking) { if (Date.now() - st.seekAt < 4000) return; st.seeking = false; fire('seeked'); }
      st.t = fromMs(pts);
      if (st.t !== st.lastT) { st.lastT = st.t; st.moved = Date.now(); if (st.stalled) { st.stalled = false; fire('playing'); } }
      drawCues(); fire('timeupdate');
    });
    player.on(E.PLAYED || 'played', () => { st.paused = false; st.ended = false; fire('play'); fire('playing'); });
    player.on(E.PAUSED || 'paused', () => { st.paused = true; st.pausedSincePlay = true; fire('pause'); });
    player.on(E.ENDED || 'ended', () => { st.ended = true; st.paused = true; fire('pause'); fire('ended'); });
    player.on(E.SEEKING || 'seeking', () => { st.seeking = true; st.seekAt = Date.now(); fire('seeking'); fire('waiting'); });
    player.on(E.SEEKED || 'seeked', () => { st.seeking = false; fire('seeked'); if (!st.paused) fire('playing'); });
    player.on(E.ERROR || 'error', (e) => fail(e));
    player.on(E.TIMEOUT || 'timeout', () => fail(new Error('timeout')));
    // 6.1.5: the sound could not start (iOS / Safari want a tap first): the next play() or resumeAudio() resumes it
    player.on(E.RESUME || 'resume', () => { st.suspended = true; fire('needgesture'); });
    // 6.6.1: the engine's own state AND the RESUME event count (isSuspended() alone hid a sound held since start);
    // in MSE mode the engine's inner <video> may be held muted - that is held sound too. In WebAudio mode the inner
    // element is muted by design (the sound goes through the AudioContext), so that check is MSE-only.
    const mediaEl = () => { try { return box.querySelector('video,audio'); } catch (e) { return null; } };
    const isMSEMode = () => { try { return !!player.isMSE(); } catch (e) { return false; } };
    const acHeld = () => { try { return typeof player.isSuspended === 'function' && !!player.isSuspended(); } catch (e) { return false; } };
    const elHeld = () => { const m = isMSEMode() && mediaEl(); return !!(m && m.muted && !st.muted && st.vol > 0); };
    const suspended = () => st.suspended || acHeld() || elHeld();
    const resumeAudio = () => {
      iosPlayback(G);
      let p = null;
      try { p = player.resume(); } catch (e) { /* not ready */ }   // synchronous start, inside the tap
      if (isMSEMode() && !st.muted) { const m = mediaEl(); if (m) { try { m.muted = false; } catch (e) { /* fixed */ } } }
      const settle = () => { if (!acHeld() && !elHeld()) st.suspended = false; applyVol(); if (!suspended()) fire('soundon'); };
      if (p && p.then) p.then(settle, settle); else settle();
      return p;
    };

    const saved = {};
    const def = (name, d) => { saved[name] = Object.getOwnPropertyDescriptor(v, name); Object.defineProperty(v, name, Object.assign({configurable: true, enumerable: true}, d)); };
    def('currentTime', {get: () => st.t, set: (x) => {
      const to = Math.max(0, Number(x) || 0);
      // 6.1.5: before the file is open only the place is kept - attach() jumps to st.t after load
      // 6.1.5: kept in pendingSeek too - TIME overwrites st.t, attach() seeks there after ready = 4
      if (st.ready < 4) { st.t = to; st.pendingSeek = to; drawCues(); return; }
      st.t = to; st.seeking = true; st.seekAt = Date.now(); drawCues(); fire('seeking');
      run(() => player.seek(toMs(to))).then(() => { if (st.seeking) { st.seeking = false; fire('seeked'); } });
    }});
    def('duration', {get: () => st.dur});
    def('paused', {get: () => st.paused});
    def('ended', {get: () => st.ended});
    def('seeking', {get: () => st.seeking});
    def('readyState', {get: () => st.ready});
    def('videoWidth', {get: () => st.w});
    def('videoHeight', {get: () => st.h});
    def('error', {get: () => st.err});
    // 11.18.0: what is read ahead of the picture (packets waiting for the decoder / the film's own rate): the seek bar's
    // lighter part, as with a file the browser plays itself
    const aheadS = () => {
      try {
        const q = player.getStats(), n = (a, b) => (Number(b) > 0 ? Number(a) / Number(b) : 0);
        return q && st.ready >= 4 ? Math.max(n(q.videoPacketQueueLength, q.videoEncodeFramerate), n(q.audioPacketQueueLength, q.audioEncodeFramerate), 0) || 0 : 0;
      } catch (e) { return 0; }
    };
    def('buffered', {get: () => { const n = aheadS(), a = st.t, b = isFinite(st.dur) ? Math.min(st.dur, a + n) : a + n; return b > a ? {length: 1, start: () => a, end: () => b} : {length: 0, start: () => 0, end: () => 0}; }});
    // 6.6.1: turning the sound up / on while it is held resumes it (the setter runs inside the viewer's tap)
    def('volume', {get: () => st.vol, set: (x) => { st.vol = Math.max(0, Math.min(1, Number(x) || 0)); applyVol(); if (st.vol > 0 && !st.muted && suspended()) resumeAudio(); fire('volumechange'); }});
    def('muted', {get: () => st.muted, set: (x) => { st.muted = !!x; applyVol(); if (!st.muted && st.vol > 0 && suspended()) resumeAudio(); fire('volumechange'); }});
    def('playbackRate', {get: () => st.rate, set: (x) => { st.rate = Number(x) || 1; try { player.setPlaybackRate(st.rate); } catch (e) { /* not ready */ } fire('ratechange'); }});
    // 6.1.5: resume the sound synchronously, inside the tap, before the queued play
    def('play', {value: () => { if (suspended()) resumeAudio(); return run(() => (st.ended ? player.seek(toMs(0)).then(() => player.play()) : player.play())); }, writable: true});
    def('pause', {value: () => { run(() => player.pause()); }, writable: true});

    // 6.1.5: stall report - no movement of the clock for 3 s while playing -> 'waiting', 20 s -> error
    const stallTm = setInterval(() => {
      if (st.dead || st.ready < 4 || st.paused || st.seeking || st.ended) { st.moved = Date.now(); return; }
      const idle = Date.now() - st.moved;
      if (idle >= 20000) { fail(new Error('stall')); st.moved = Date.now(); }
      else if (idle >= 3000 && !st.stalled) { st.stalled = true; fire('waiting'); }
    }, 1000);
    function detach() {
      if (st.dead) return;
      st.dead = true;
      clearInterval(stallTm);
      for (const name of PROPS) {
        if (!(name in saved)) continue;
        try { if (saved[name]) Object.defineProperty(v, name, saved[name]); else delete v[name]; } catch (e) { /* the element is going away */ }
      }
      v.style.visibility = oldVis;
      // stop() is the one call the engine takes in the middle of another; destroy() only after it, or the instance
      // stays behind in its shared pipelines and the next file never starts
      const kill = () => { try { const p = player.destroy(); if (p && p.catch) p.catch(() => {}); } catch (e) { /* gone */ } };
      try { const q = player.stop(true); if (q && q.then) q.then(kill, kill); else kill(); } catch (e) { kill(); }
      box.remove(); cues.remove();
    }
    const onSize = () => { try { player.resize(box.clientWidth, box.clientHeight); } catch (e) { /* not ready */ } };
    let onAbort = null;
    G.addEventListener('resize', onSize);
    const api = {detach: () => { G.removeEventListener('resize', onSize); detach(); }, engine: player, info: () => st.info,
      // embedded subtitle streams of the file: [{id, lang, title}], and choosing one (-1 = none)
      subtitles: () => (player.getStreams() || []).filter((x) => String(x.mediaType).toLowerCase() === 'subtitle')
        .map((x) => ({id: x.id, lang: String((x.metadata || {}).language || ''), title: String((x.metadata || {}).title || '')})),
      selectSubtitle: (id) => run(() => { if (id < 0) { player.setSubtitleEnable(false); return null; } player.setSubtitleEnable(true); return player.selectSubtitle(id); }),
      audios: () => (player.getStreams() || []).filter((x) => String(x.mediaType).toLowerCase() === 'audio')
        .map((x) => ({id: x.id, lang: String((x.metadata || {}).language || ''), title: String((x.metadata || {}).title || ''), on: x.id === player.getSelectedAudioStreamId()})),
      selectAudio: (id) => run(() => player.selectAudio(id)).then(() => { applyVol(); if (suspended()) fire('needgesture'); }),
      resumeAudio, suspended,
      // 7.1 (V7.0 hooks): the watchdog reads the engine's own clock; subtitle streams for the AI's text source
      state: () => ({ready: st.ready, t: st.t, paused: !!st.paused, dur: st.dur, dead: !!st.dead, moved: st.moved || 0}),
      textStreams: () => api.subtitles().map((x) => Object.assign({kind: 'text'}, x))};
    if (sig) { onAbort = () => { try { player.pause(); } catch (e) { /* not playing */ } api.detach(); }; sig.addEventListener('abort', onAbort, {once: true}); }
    const cut = () => { if (sig && sig.aborted) throw abortErr(); };
    try {
      // 6.1.5: deadlines - the wasm decoders come from jsDelivr (libmedia 1.3.1 takes wasmBaseUrl / getWasm, a URL
      // only, no fetch timeout), so a hang there is caught here
      iosPlayback(G);
      // 6.7.5: the loader gives up a failing request after 5 tries, 1 s apart (the engine's default is 20: a dead or
      // forbidden address held the next link back for 20-25 s); ext names the container when the caller knows it
      const how = {http: {credentials: 'omit'}, ioLoaderOptions: {preload: 1048576, retryCount: RETRIES, retryInterval: 1}};
      const ext = String(opts.ext || '').toLowerCase().replace(/[^a-z0-9]/g, '');
      if (ext) how.ext = ext;
      let seenB = '';
      const read = () => {
        let n = '';
        try { const x = player.getStats(); n = String(x && x.bufferReceiveBytes); } catch (e) { n = ''; }
        if (n !== seenB) { seenB = n; if (opts.onBytes) { try { opts.onBytes(); } catch (e) { /* the player is gone */ } } }
        return n;
      };
      await movingDeadline(player.load(url, how), 25000, 'load timeout', read, 12000);
      cut();
      if (st.dead) throw new Error('closed');
      const streams = player.getStreams() || [];
      const d = fromMs(player.getDuration());
      st.dur = d > 0 && !opts.live ? d : (opts.live ? Infinity : NaN);
      const vs = streams.find((x) => String(x.mediaType).toLowerCase() === 'video');
      try { st.w = (vs && vs.codecparProxy && vs.codecparProxy.width) || 0; st.h = (vs && vs.codecparProxy && vs.codecparProxy.height) || 0; } catch (e) { /* unknown */ }
      st.info = {streams: streams.length, mse: false, embeddedSubs: api.subtitles()};
      st.ready = 1;
      fire('durationchange'); fire('loadedmetadata');
      // subtitles inside the file: the viewer's language when the file has it, else none (subs.js looks for one)
      const subId = pickSubtitle(streams, opts.langs || ['he']);
      st.info.subtitle = subId;
      if (st.t > 0) { st.pendingSeek = null; await player.seek(toMs(st.t)); }
      applyVol();
      st.pausedSincePlay = false; // 6.1.5: a pause during the awaits below must stay
      cut();
      await movingDeadline(player.play({subtitle: subId >= 0}), 12000, 'play timeout', read, 12000);
      if (sig && sig.aborted) { try { player.pause(); } catch (e) { /* stopped */ } throw abortErr(); }
      if (suspended()) fire('needgesture');
      if (subId >= 0) { try { await player.selectSubtitle(subId); } catch (e) { /* the default one stays */ } } else { try { player.setSubtitleEnable(false); } catch (e) { /* none */ } }
      try { st.info.mse = !!player.isMSE(); } catch (e) { /* unknown */ }
      st.ready = 4;
      if (!st.pausedSincePlay) st.paused = false;
      fire('canplay'); if (!st.paused) { fire('play'); fire('playing'); }
      // 6.1.5: a jump asked for while the file was opening (after the seek above) is done now
      if (st.pendingSeek != null) { const to = st.pendingSeek; st.pendingSeek = null; v.currentTime = to; }
      onSize();
      if (sig && onAbort) sig.removeEventListener('abort', onAbort);
      return api;
    } catch (e) {
      if (sig && onAbort) sig.removeEventListener('abort', onAbort);
      api.detach();
      throw e;
    }
  }

  // ------------------------------------------------------------ 11.14.4: the AI's sound through the same decoders
  // The owner (Dec 16): AI subtitles for ANY sound format. audiofetch.js decodePack tries the apps' system decoders,
  // WebCodecs and decodeAudioData first; when none takes the codec (DTS, Vorbis everywhere on the web and the iPhone;
  // AC-3 / E-AC-3 in Chrome / Firefox) it asks pcmDecode, which runs the frames through the engine's own FFmpeg
  // WebAssembly decoder: the same engine script (lib()), the same files (wasmPath), the same checked bytes
  // (wasmSource: this site's copy against manifest.json's SHA-256, else jsDelivr as for playback). Nothing is loaded
  // before a codec needs it. The engine does not export its decoder, so its webpack module table (the
  // webpackChunkAVPlayer global every chunk of vendor/avplayer-1.3.1 uses) is read once; the ids below belong to that
  // exact file, and each is checked for the shape used here - a different engine file means "no way", never a crash.
  // The frames go in one at a time, each decoded frame is mixed to mono at once and freed, the decoder is closed after
  // every call and only one decode runs at a time (low memory). TrueHD / MLP has no decoder in libmedia 1.3.1.
  const AI_CODEC = {ac3: 86019, eac3: 86056, dts: 86020, vorbis: 86021, flac: 86028, opus: 86076, mp3: 86017, aac: 86018};
  const KIT_IDS = {dec: 57969, compile: 89642, rd: 56238, par: 26669, pkt: 46564, frame: 86523, heap: 11286, freePar: 67669};
  let kit = null;                                    // null: not read yet; false: this engine file has no usable decoder
  function decoderKit() {
    if (kit !== null) return kit;
    kit = false;
    try {
      const list = G.webpackChunkAVPlayer;
      if (!list || typeof list.push !== 'function') return kit;
      let req = null;
      list.push([['tn_pcm_' + Date.now()], {}, (r) => { req = r; }]);
      if (typeof req !== 'function') return kit;
      const m = {};
      for (const k of Object.keys(KIT_IDS)) m[k] = req(KIT_IDS[k]);
      const D = m.dec && m.dec.A, P = D && D.prototype;
      const shaped = P && ['open', 'decode', 'flush', 'close'].every((f) => typeof P[f] === 'function') &&
        typeof m.compile.A === 'function' && m.rd.f && typeof m.rd.f[15] === 'function' && typeof m.rd.f[20] === 'function' &&
        typeof m.par.T8 === 'function' && typeof m.par.r0 === 'function' && typeof m.pkt.Qe === 'function' &&
        typeof m.frame.xj === 'function' && typeof m.heap.eq === 'function' && typeof m.freePar.dn === 'function';
      if (shaped) kit = {Dec: D, compile: m.compile.A, rd: m.rd.f, toPar: m.par.T8, toPkt: m.par.r0, freePkt: m.pkt.Qe,
        freeFrame: m.frame.xj, heap: m.heap.eq, freePar: m.freePar.dn};
    } catch (e) { kit = false; }
    if (!kit) mark('wasm_audio_kit', {ok: false});
    return kit;
  }
  const loadErr = (why) => Object.assign(new Error(why), {code: 'load'});   // could not try now (decodePack may ask again)
  const resources = {};                              // decoder file -> promise of the compiled module (kept for the page's life)
  function resourceOf(path, K) {
    if (!resources[path]) {
      resources[path] = ownManifest().then(() => wasmSource(path))
        .then((src) => deadline(K.compile(src), 30000, 'wasm compile timeout'))
        .catch((e) => { delete resources[path]; throw loadErr(String((e && (e.code || e.message)) || e)); });
    }
    return resources[path];
  }
  // one decoded frame (AVFrame in the engine's heap: nb_samples +76, format +80, data[0] +0, extended_data +64,
  // sample_rate +152, ch_layout.nb_channels +292) -> mono Float32 of nb samples. Formats: FFmpeg's AVSampleFormat.
  const PLANAR = {5: 1, 6: 1, 7: 1, 8: 1, 9: 1}, BYTES = {0: 1, 1: 2, 2: 4, 3: 4, 4: 8, 5: 1, 6: 2, 7: 4, 8: 4, 9: 8};
  const VIEW = {1: G.Int16Array, 2: G.Int32Array, 3: G.Float32Array, 4: G.Float64Array};
  const SCALE = {1: 1 / 32768, 2: 1 / 2147483648, 3: 1, 4: 1};
  function frameMono(K, f, chan) {
    const rd = K.rd, nb = rd[15](f + 76), fmt = rd[15](f + 80), ch = rd[15](f + 292) || chan || 1;
    const bps = BYTES[fmt];
    if (!(nb > 0) || !bps) return null;                // s64 and unknown formats: no audio decoder here gives them
    const planar = !!PLANAR[fmt], kind = planar ? fmt - 5 : fmt, step = planar ? 1 : ch, n = nb * step;
    const buf = K.heap().buffer, out = new Float32Array(nb), sc = SCALE[kind] / ch;
    for (let c = 0; c < (planar ? ch : 1); c++) {
      const p = planar ? rd[20](rd[20](f + 64) + 4 * c) : rd[20](f);
      if (!p) continue;
      let v;
      if (kind === 0) { const u = new Uint8Array(buf, p, n); v = {length: n}; for (let i = 0; i < n; i++) v[i] = u[i] - 128; }
      else if (p % bps === 0) v = new VIEW[kind](buf, p, n);
      else { v = new VIEW[kind](n); new Uint8Array(v.buffer).set(new Uint8Array(buf, p, n * bps)); }   // never seen: FFmpeg aligns its planes
      const s0 = kind === 0 ? 1 / 128 / ch : sc;
      for (let i = 0; i < nb; i++) {
        let s = 0;
        for (let k = 0; k < step; k++) s += v[i * step + k];
        out[i] += s * s0;
      }
    }
    return {x: out, sr: rd[15](f + 152)};
  }
  let pcmQ = Promise.resolve();
  // kind ('dts', 'ac3', 'eac3', 'vorbis', ...), frames [Uint8Array] (one codec frame each), m {rate, chan, priv}
  //   -> Promise<{x: Float32Array mono, sr} | null>; rejects with code 'load' when the engine or the decoder file could
  //   not be read now (not "this codec cannot be decoded")
  function pcmDecode(kind, frames, m) {
    m = m || {};
    const id = AI_CODEC[String(kind || '').toLowerCase()], path = id ? wasmPath('decoder', id) : null;
    if (!path || !frames || !frames.length || typeof G.WebAssembly !== 'object' || typeof G.BigInt !== 'function') return Promise.resolve(null);
    const run = () => lib().catch((e) => { throw loadErr('engine: ' + ((e && e.message) || e)); }).then(() => {
      const K = decoderKit();
      if (!K) return null;
      return resourceOf(path, K).then((res) => pcmRun(K, res, id, frames, m));
    });
    const p = pcmQ.then(run, run);
    pcmQ = p.catch(() => null);
    return p;
  }
  async function pcmRun(K, res, id, frames, m) {
    const parts = [];
    let sr = 0, bad = 0;
    const dec = new K.Dec({resource: res, onReceiveAVFrame(f) {
      try { const r = frameMono(K, f, m.chan); if (r) { parts.push(r.x); sr = sr || r.sr; } } catch (e) { /* this frame is lost */ }
      finally { try { K.freeFrame(f); } catch (e) { /* freed */ } }
    }});
    const rate = Number(m.rate) || 48000, chan = Number(m.chan) || 2;
    const par = K.toPar({codecType: 1, codecId: id, codecTag: 0, extradata: m.priv && m.priv.length ? m.priv : null, codedSideData: [],
      format: -1, bitrate: BigInt(0), bitsPerCodedSample: 0, bitsPerRawSample: 0, profile: -99, level: -99, width: 0, height: 0,
      sampleAspectRatio: {num: 0, den: 1}, framerate: {num: 0, den: 1}, fieldOrder: 0, colorRange: 0, colorPrimaries: 2, colorTrc: 2,
      colorSpace: 2, chromaLocation: 0, videoDelay: 0, chLayout: {order: 0, nbChannels: chan, u: BigInt(0)}, sampleRate: rate,
      blockAlign: 0, frameSize: 0, initialPadding: 0, trailingPadding: 0, seekPreroll: 0, flags: 0});
    try {
      if (await dec.open(par)) return null;
      const tb = {num: 1, den: rate};
      for (let i = 0; i < frames.length; i++) {
        const f = frames[i];
        if (!f || !f.length) continue;
        const pk = K.toPkt({pts: BigInt(i), dts: BigInt(i), data: f, streamIndex: 0, flags: 1, duration: BigInt(0), pos: BigInt(-1), timeBase: tb, sideData: []});
        try { if (dec.decode(pk) < 0) bad++; } finally { K.freePkt(pk); }
        if (i % 64 === 63) await new Promise((ok) => setTimeout(ok, 0));   // the page stays responsive on a long chunk
      }
      await dec.flush();
    } catch (e) { bad++; } finally {
      try { dec.close(); } catch (e) { /* closed, or never opened */ }
      try { K.freePar(par); } catch (e) { /* freed */ }
    }
    mark('wasm_audio', {codec: id, frames: frames.length, bad, out: parts.length});
    if (!parts.length) return null;
    let n = 0; for (const x of parts) n += x.length;
    const x = new Float32Array(n);
    let o = 0; for (const y of parts) { x.set(y, o); o += y.length; }
    return {x, sr: sr || rate};
  }

  // 6.1.6: preconnect to the decoder CDN when the browser is idle (no engine download until warm() or a file)
  try {
    if (G.document && typeof G.setTimeout === 'function') {
      G.setTimeout(() => { try { if (supported() && G.document.head) { const l = G.document.createElement('link'); l.rel = 'dns-prefetch'; l.href = 'https://cdn.jsdelivr.net'; G.document.head.appendChild(l); } } catch (e) { /* no page */ } }, 3000);
    }
  } catch (e) { /* no timers */ }
  const api = {supported, attach, warm, iosPlayback, ready, preloadSecs, toMs, fromMs, activeCues, cueHtml, pickSubtitle,
    unlock, extOf, crossOrigin, corsCheck, decoderUrls, wasmPath, wasmGetter, _wasmSha: WASM_SHA256,
    wasmManifest: ownManifest, _wasmOwnReset: () => { own = null; ownP = null; ownRetry = 0; },   // 11.14.0 (tests)
    pcmDecode, aiCodecs: () => Object.keys(AI_CODEC), _kitIds: KIT_IDS};   // 11.14.4: the AI's sound (audiofetch.js decodePack)
  G.TNCompat = api;                                   // 6.7.5: for callers that must not wait for the module table (the tap)
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (G.TN && G.TN.registerProvider) G.TN.registerProvider('compat', Object.assign({kinds: ['service'], label: 'Compatibility player'}, api));
})(typeof self !== 'undefined' ? self : globalThis);
