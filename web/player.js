'use strict';
// TeleNova web (package player): the player. An immersive overlay of its own (class prefix pl-) over the whole window:
// no native controls, the same buttons and keys as the BN player of the Kodi build (V20), for mouse, touch, keyboard
// and TV remotes.
//
// Service 'player': open(o) -> Promise<{video, close}>
//   o.url     an https (or blob:) media address; HLS (.m3u8 / mpegurl mime) goes through hls.js wherever it works
//   o.tg      a tgsearch row / {peer, msg} / {message}: played through tgplay (the service worker stream)
//   o.title, o.sub (second line: S01E02 / year), o.poster, o.mime
//   o.chan    V12: a TV channel (web/iptv.js, tglive.js): {title, sub, logo, fav, start(ctx) -> {failed(info), started(), stop(),
//             other()}, step(d) -> chan | null, list() -> {items: [{name, logo, now}], index, pick(i) -> chan}, epg() -> {now, next} | null,
//             day() -> [{start, stop, title, desc}], ready: Promise}. ctx = {alive(), say(text), play({kind, url, attach, hls, headers,
//             embed}), fail({text, sub, buttons})}: the channel chooses the source, the player plays it with its own engines
//   o.fav     V12: {kind, id, label, extra, img}: the heart in the top bar
//   o.live    a live stream (a channel): no seek bar, no resume point, a LIVE chip; an HLS live list is noticed by itself
//   o.resumeKey   the history key the position belongs to. Resume points are kept as {t, d, at} under
//                 TN.put('player_resume'); app.js carries them inside the user's history entries as Kodi's
//                 'progress': {t, d} (syncdoc with_progress / progress_points), so they cross devices. A video
//                 watched to 95 % keeps a finished point (t = d): that is the "watched" mark other devices see.
//   o.history     the history entry, written when the picture really starts (not when the overlay opens); fields the
//                 caller leaves empty (play address, plot, fanart) are kept from the entry that is already there
//   o.meta        {type, id (TMDb), imdb, title, year, season, episode, release, embeddedHe} for the subtitle search
//   o.subs        [{label, lang, vtt | fetchVtt()}] subtitles that came with the video
//   o.next        async () => next request or null (series): "Next episode" button, card and countdown
//   o.neighbor    V9 (4טז) optional, (ep) => Promise<{src, mime} | null>: another episode of the same season, read by
//                 the intro fingerprint (web/introwire.js) to confirm the intro in >= 2 other episodes
//   o.back        () => the list of links ("Another link");  o.alt () => play the next link;  o.autoAlt: do that by itself
//   o.links       6.7.4, from sources.js (linkChain): the next link inside this player, from the same position, when
//                 the one that plays fails (an error, a stall, a stand-in video). {next(why, {signal, onTry(n, of)})
//                 -> Promise<null | {url, tg, mime, size, bitrate, release, embeddedHe, n, of}>, judge({duration})
//                 -> '' | why, played({duration}), more() -> rows are left that only the list can start}
//   6.7.5:
//   o.probe       the link test of this link, {ok, sniff, verdict, at} or null: the engine is picked from it (pickEngine)
//                 before anything is loaded; a known "the browser cannot" never sets v.src
//   o.wait        (V10 P4) instead of o.url: the address is found while the player is already open (see waitLink)
//   o.pre         Promise<{state: 'good'|'bad'|'unknown', why?, probe?}> or null: a check that still runs while the player
//                 opens. 'bad' -> the next link (or the card); a verdict of "no" -> the built-in engine at once
//   o.perf        the TNPerf id of this start (perf.js); the player only marks its stages
//   o.embed       {kind: 'youtube'|'dailymotion', id}: the official embedded player (web/embedplay.js, self.TNEmbed)
//                 hosted in place of the <video>, under the same toolbar, resume point, subtitles and failover.
//                 o.links.next() may give {embed, probe, pre} too.
// Everything plays inside this overlay: the player never opens a tab, another app or another page.
// Also: close(), resumeOf(key), saveResume(key, pos, dur), watched(key), clock(s), pickEngine(x), bytesOk(url, probe, origin).
//
// Subtitles go through subs.js (service 'subs'): the automatic flow at the start (track inside the file -> best human
// subtitle in the viewer's language -> AI), the picker, the timing offset (remembered per video), the appearance.
// Keys: Space / K play-pause · Left / Right 10 s (holding speeds up) · Up / Down volume (TV: show the controls) ·
// F full screen · M mute · C subtitles on / off · S subtitle list · A audio · N next · P picture in picture ·
// < > speed · G / H subtitle earlier / later · 0-9 jump · Escape / Back: close the menu, then leave. TV media keys too.
// Nothing here logs or shows an address unless the viewer asks to copy it (an address can carry a token in its path).
// Syntax: ES2019 only (TV browsers).
(function (G) {
  // ------------------------------------------------------------ pure helpers (also tested in node: t_player.js)
  const pad2 = (n) => String(n).padStart(2, '0');
  function clock(s) {
    s = Math.max(0, Math.floor(Number(s) || 0));
    const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60;
    return (h ? h + ':' + pad2(m) : m) + ':' + pad2(s % 60);
  }
  const RES_MIN = 30, DONE = 0.95, RES_MAX = 300;
  // the point to resume from, or null (nothing yet, too close to the start, or watched to the end)
  function resumePoint(all, key) {
    const r = key && all && all[key];
    return r && r.t > RES_MIN && (!r.d || r.t < r.d * DONE) ? r : null;
  }
  const isWatched = (all, key) => { const r = key && all && all[key]; return !!(r && r.d > 0 && r.t >= r.d * DONE); };
  // the table after the position pos of dur seconds was reached at time now (ms). Returns the same object, changed.
  function nextResume(all, key, pos, dur, now) {
    all = all || {};
    if (!key || !(pos >= 0)) return all;
    dur = Number(dur) > 0 && isFinite(dur) ? Number(dur) : 0;
    if (dur && pos >= dur * DONE) all[key] = {t: Math.round(dur), d: Math.round(dur), at: now};       // watched
    else if (pos > RES_MIN) all[key] = {t: Math.round(pos), d: Math.round(dur), at: now};
    const keys = Object.keys(all);
    if (keys.length > RES_MAX) keys.sort((a, b) => (all[a].at || 0) - (all[b].at || 0)).slice(0, keys.length - RES_MAX).forEach((k) => delete all[k]);
    return all;
  }
  // seconds one more press of Left / Right moves, by how long the key is held (presses in a row)
  const seekStep = (n) => (n >= 24 ? 60 : n >= 12 ? 30 : n >= 5 ? 20 : 10);
  const isHlsUrl = (url, mime) => /\.m3u8(\?|#|$)/i.test(String(url || '')) || /mpegurl/i.test(String(mime || ''));
  // 'http' (a real address another player can open) | 'blob' | 'tg' (this page's own Telegram stream) | ''
  function linkKind(url) {
    const u = String(url || '');
    if (/^blob:/i.test(u)) return 'blob';
    if (/\/tgstream\/[A-Za-z0-9_-]{8,64}$/.test(u)) return 'tg';
    return /^https?:\/\//i.test(u) ? 'http' : '';
  }
  // 6.7.5: the links that handed a video to VLC / Kodi (vlcLink, kodiLink, intentLink, m3uText) are gone: everything
  // plays inside the app
  // shift every cue of a VTT text by sec seconds (kept for callers of the first player)
  function shiftVtt(vtt, sec) {
    if (!sec) return vtt;
    const fmt = (x) => { x = Math.max(0, x); const h = Math.floor(x / 3600), m = Math.floor(x / 60) % 60, s = x % 60;
      return pad2(h) + ':' + pad2(m) + ':' + s.toFixed(3).padStart(6, '0'); };
    return String(vtt).replace(/(?:(\d+):)?(\d{2}):(\d{2})[.,](\d{3})/g, (all, h, m, s, ms) => fmt((+h || 0) * 3600 + +m * 60 + +s + +ms / 1000 + sec));
  }
  // what went wrong, from what is known: {code (MediaError), hls ('network' | 'media'), probe ({ok, verdict} of the
  // link test), started} -> {kind: 'codec' | 'network' | 'dead' | 'unknown', why: '' | 'video' | 'audio' | 'container'}
  function errorKind(x) {
    x = x || {};
    const p = x.probe;
    if (p && p.ok === false) return {kind: 'dead', why: ''};
    if (p && p.verdict && p.verdict.play === 'no') return {kind: 'codec', why: p.verdict.why || ''};
    if (x.hls === 'network' || x.code === 2) return {kind: 'network', why: ''};
    if (x.hls === 'media' || x.code === 3) return {kind: 'codec', why: ''};
    if (x.code === 4) return {kind: p && p.ok === true ? 'codec' : 'unknown', why: ''};
    return {kind: 'unknown', why: ''};
  }
  // a key press -> the name of what the player does ('' = not ours). e = {key, code, keyCode, ctrlKey, altKey, metaKey}
  // c = {tv, typing (focus in a text field), panel (a menu is open), ctl (focus on a button), seek (focus on the bar), card}
  const TV_KEYS = {415: 'play', 19: 'pause', 413: 'stop', 417: 'fwd', 412: 'rew', 179: 'toggle', 10252: 'toggle', 176: 'next', 177: 'prev',
    10233: 'next', 10232: 'prev', 418: 'next', 419: 'prev', 427: 'next', 428: 'prev', 457: 'show', 10009: 'back', 461: 'back', 27: 'back'};
  const NAMED = {Escape: 'back', BrowserBack: 'back', GoBack: 'back', MediaPlayPause: 'toggle', MediaPlay: 'play', MediaPause: 'pause', MediaStop: 'stop',
    MediaFastForward: 'fwd', MediaRewind: 'rew', MediaTrackNext: 'next', MediaTrackPrevious: 'prev', Info: 'show', Home: 'jump0', End: 'jumpEnd',
    ChannelUp: 'next', ChannelDown: 'prev'};
  const OLD_KEY = {Left: 'ArrowLeft', Right: 'ArrowRight', Up: 'ArrowUp', Down: 'ArrowDown', Esc: 'Escape', Spacebar: ' '};
  const CODE_KEY = {37: 'ArrowLeft', 38: 'ArrowUp', 39: 'ArrowRight', 40: 'ArrowDown', 13: 'Enter', 32: ' ', 8: 'Backspace', 9: 'Tab'};
  const LETTER = {k: 'toggle', j: 'rew', l: 'fwd', f: 'fullscreen', m: 'mute', c: 'subsToggle', s: 'subsPanel', a: 'audioPanel', n: 'next', p: 'pip',
    g: 'subEarlier', h: 'subLater', i: 'show', t: 'aiToggle'};
  function keyAction(e, c) {
    c = c || {};
    if (!e || e.ctrlKey || e.altKey || e.metaKey) return '';
    const code = String(e.code || '');
    let key = String(e.key || '');
    key = OLD_KEY[key] || key || CODE_KEY[e.keyCode] || '';      // old TV browsers: no .key, or 'Left' / 'Esc'
    const named = NAMED[key] || (key.length !== 1 && TV_KEYS[e.keyCode]) || '';
    if (c.typing) return named === 'back' ? 'back' : '';
    if (named) return named;
    if (key === 'Backspace') return c.tv ? 'back' : '';
    const arrow = {ArrowLeft: 'Left', ArrowRight: 'Right', ArrowUp: 'Up', ArrowDown: 'Down'}[key];
    if (arrow) {
      if (c.panel) return 'panel' + arrow;
      if (c.card || c.ctl) return 'focus' + arrow;
      if (arrow === 'Left') return 'rew';
      if (arrow === 'Right') return 'fwd';
      if (c.seek) return 'focus' + arrow;
      return c.tv ? 'show' : (arrow === 'Up' ? 'volUp' : 'volDown');
    }
    if (key === 'Enter' || key === ' ' || code === 'Space') return c.ctl || c.panel || c.card ? '' : 'toggle';      // a focused button gets its own press
    if (c.panel) return '';
    if (key === '<' || key === ',') return 'slower';
    if (key === '>' || key === '.') return 'faster';
    if (/^[0-9]$/.test(key)) return 'jump' + key;
    const m = /^Key([A-Z])$/.exec(code);                 // the letter by its place on the keyboard (a Hebrew or Russian layout)
    const letter = m ? m[1].toLowerCase() : (/^[a-zA-Z]$/.test(key) ? key.toLowerCase() : '');
    return LETTER[letter] || '';
  }
  const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
  // list: the speeds an embedded player offers (the steps are taken through them)
  function stepSpeed(rate, dir, list) {
    const L = Array.isArray(list) && list.length > 1 && list.indexOf(1) >= 0 ? list.slice().sort((a, b) => a - b) : SPEEDS;
    let i = L.indexOf(rate);
    if (i < 0) i = L.indexOf(1);
    return L[Math.max(0, Math.min(L.length - 1, i + dir))];
  }
  // 6.7.4: where the next link starts when the player moves on by itself: the position reached when the film really
  // played; otherwise (nothing played yet, or what played was a stand-in video) the position this player was asked
  // for - an earlier move or the resume point. x = {started, placeholder, pos, want}
  function keepAt(x) {
    x = x || {};
    const pos = Number(x.pos) || 0, want = Number(x.want) || 0;
    // zero: the viewer's last move was to the very start ("Start from beginning", replay): the position asked for is 0
    return x.started && !x.placeholder && pos > 0 ? pos : (x.zero ? 0 : Math.max(0, want));
  }
  // 6.7.4: the failure may be this device's connection and not the link: nothing of the link answered (the link test
  // could not reach it at all, or there was no test and the <video> / hls.js reported a network error). An HTTP
  // answer of any kind (also 404), a stand-in video, or a host that is there without CORS is the link's own state.
  // x = {code (MediaError), hls ('network' | 'media'), probe (the link test)}
  function netDoubt(x) {
    x = x || {};
    const p = x.probe;
    if (p) return p.ok === false && !p.status && !p.why;
    return x.code === 2 || x.hls === 'network';
  }
  // 6.7.4: which subtitle ends with the link the player leaves: the AI that listens to that file (or a chain still
  // looking for a way with its address) -> 'ai'; a track of the file itself -> 'emb'; a subtitle file that was
  // attached stays -> ''. x = {busy (an AI chain in flight), source (of the attached track), embOn}
  function subsBound(x) {
    x = x || {};
    if (x.busy || x.source === 'ai_audio') return 'ai';
    return x.embOn ? 'emb' : '';
  }
  // ------------------------------------------------------------ 6.7.5: which engine plays a source
  const isDashUrl = (url, mime) => /\.mpd(\?|#|$)/i.test(String(url || '')) || /dash\+xml/i.test(String(mime || ''));
  // the MP4 family by name or type: these start in the <video> at once (the sniff runs alongside)
  const isMp4Family = (name, mime) => /\.(mp4|m4v|mov)(\?|#|$)/i.test(String(name || '')) || /^video\/(mp4|x-m4v|quicktime)\b/i.test(String(mime || ''));
  // can the page read the bytes of this address (the built-in engine needs them)? true | false | undefined (not known).
  // probe = the link test ({ok: true} read them, {ok: null} a host without CORS); origin = this page's origin
  function bytesOk(url, probe, origin) {
    const u = String(url || ''), k = linkKind(u);
    if (k === 'blob' || k === 'tg') return true;
    if (u && !/^[a-z][a-z0-9+.-]*:/i.test(u)) return true;                    // a relative address: this site
    if (origin && u.indexOf(String(origin).replace(/\/+$/, '') + '/') === 0) return true;
    if (probe && probe.ok === true) return true;
    if (probe && probe.ok === null && !/^https:\/\/[^/]*\bdownload\.real-debrid\.com\//i.test(u)) return false;   // RD start: those hosts are readable: a lost request, not a rule
    return undefined;
  }
  // containers the app's own (native) player takes before the browser is asked
  const NSHELL_CT = ['mkv', 'avi', 'ts', 'm2ts', 'flv', 'mpegps', 'asf', 'rm'];
  // the engines to try, in order. x = {sn (sniff), vd (verdict {play, why, web}), url, mime, live, ios, tv,
  // native (caps of the app's player, or null), compat (the built-in engine works in this browser), cors (bytesOk),
  // embed ({kind, id}: an official embedded player)} -> ['embed'] | ['hls'] | some of 'nshell', 'video', 'compat' | ['none']
  // A file the browser plays never gets 'compat' first (it would lose AI subtitles, PiP and AirPlay); a host whose
  // bytes cannot be read (cors === false) never gets 'compat' at all.
  function pickEngine(x) {
    x = x || {};
    if (x.embed) return ['embed'];
    const caps = x.native && x.native.containers;
    // 11.6.0: x.pref 'app' (enginePrefOf: a TV box in the Android app, or the viewer's choice): the app's own Media3
    // player decodes every stream it takes (HLS, DASH, MP4, MKV...) and the WebView's <video> is the fallback. The
    // WebView of cheap boxes (H96 Max / RK3566, Android 11) showed blocks, smears and wrong colours on every source.
    const app = x.pref === 'app' && !!caps;
    if (isHlsUrl(x.url, x.mime)) return app && caps.indexOf('hls') >= 0 ? ['nshell', 'hls'] : ['hls'];
    const sn = x.sn || null, vd = x.vd || null, ct = (sn && sn.container) || '';
    const no = !!(vd && vd.play === 'no');
    // B1: x.bad = the built-in engine already failed on this kind of file on this device (engBad): no second wait, the next link
    const engine = !!x.compat && x.cors !== false && !x.bad && !(vd && vd.web === false);
    if (isDashUrl(x.url, x.mime)) return app && caps.indexOf('dash') >= 0 ? ['nshell'].concat(engine ? ['compat'] : ['video']) : engine ? ['compat'] : ['video'];
    const out = [];
    // 10.0.2: a link nobody tested yet (no sniff) that is an MKV / AVI by its name or type: the app's player first too.
    // Without this the WebView failed on it and only the built-in (software) engine was tried, never the app's own.
    const nct = ct || (caps && (/matroska/i.test(String(x.mime || '')) || /\.mkv(?:[?#]|$)/i.test(String(x.url || '').split('?')[0])) ? 'mkv'
      : caps && (/x-msvideo/i.test(String(x.mime || '')) || /\.avi(?:[?#]|$)/i.test(String(x.url || '').split('?')[0])) ? 'avi' : '');
    if (caps && nct && caps.indexOf(nct) >= 0 && (no || NSHELL_CT.indexOf(nct) >= 0)) out.push('nshell');
    // 11.6.0: app first: any container the app's player lists (or one not known yet: it says so at once), the <video> after it
    else if (app && (!nct || caps.indexOf(nct) >= 0)) out.push('nshell');
    if (!no || x.tv) out.push('video');                 // smart TVs: their own player first, always
    if (engine) out.push('compat');
    return out.length ? out : ['none'];
  }
  // 11.6.0: which player starts a stream in the app: 'app' (its own Media3 / VLC player first, the WebView after it) or
  // 'web' (the WebView first, as before). setting = Settings 'player_engine' ('auto' | 'app' | 'web'); dev = the app's
  // device profile (TeleNovaNative.device). Auto: a TV device (Android TV, Google TV, Fire TV, a TV box) gets the app's
  // player - their WebViews decode badly (blocks, smears after a cut) where Media3 drives the same chip correctly.
  // V12 (owner: one player, every link): on every Android device the app's player decodes, a phone and a car included; on
  // iPhone / iPad / Mac the system's own decoder shows what it can (MP4, HLS) and the app's player the rest
  function enginePrefOf(setting, dev, bridge, android) {
    if (!bridge) return 'web';
    if (setting === 'app' || setting === 'web') return setting;
    return dev && (dev.type === 'tv' || android) ? 'app' : 'web';
  }
  // B1 (iPhone, an MKV / HEVC / AC3 file): what the built-in engine could not do on this device is remembered for the
  // session, per kind of file (container + picture + sound), so the next link of the same kind goes straight on to the
  // next link instead of waiting for the engine again. A network / host failure is the link's, never remembered.
  const ENG_BAD = {}, ENG_BAD_MS = 30 * 60 * 1000;
  function engSig(sn, url) {
    const k = sn && sn.container ? String(sn.container) : ((/\.([a-z0-9]{2,4})(?:[?#]|$)/i.exec(String(url || '').split('?')[0]) || [])[1] || '').toLowerCase();
    if (!k) return '';
    return [k, (sn && sn.video) || '', ((sn && sn.audio) || []).join('+')].join('|');
  }
  // the engine's failure -> 'cors' | 'net' | 'aborted' | 'timeout' | 'decode' | 'start'
  function engineReason(err) {
    const m = String((err && (err.code || err.message)) || err || '');
    if (/nocors/i.test(m)) return 'cors';
    if (/^http$|network|fetch|stall|load timeout/i.test(m)) return 'net';
    if (/abort/i.test(m)) return 'aborted';
    if (/timeout/i.test(m)) return 'timeout';
    if (/decod|codec|open|-\d+|unsupported|engine/i.test(m)) return 'decode';
    return 'start';
  }
  function engNote(sig, err, now) {
    const r = engineReason(err);
    if (!sig || r === 'cors' || r === 'net' || r === 'aborted') return false;
    ENG_BAD[sig] = now || Date.now();
    return true;
  }
  const engBad = (sig, now) => !!(sig && ENG_BAD[sig] && (now || Date.now()) - ENG_BAD[sig] < ENG_BAD_MS);
  const engClear = () => { Object.keys(ENG_BAD).forEach((k) => { delete ENG_BAD[k]; }); };
  // the address a viewer knows an embedded video by (the subtitle server and "copy link" use it; nothing is fetched)
  function embedPage(em) {
    const id = encodeURIComponent(String((em && em.id) || ''));
    if (!id) return '';
    // a YouTube playlist (embedplay.js: 'list:<playlist id>[:<first video>]') has its own page address
    const lm = em.kind === 'youtube' ? /^list:([A-Za-z0-9_-]{10,64})(?::([A-Za-z0-9_-]{11}))?$/.exec(String(em.id)) : null;
    if (lm) return lm[2] ? 'https://www.youtube.com/watch?v=' + lm[2] + '&list=' + lm[1] : 'https://www.youtube.com/playlist?list=' + lm[1];
    if (em.kind === 'youtube' && /^live:UC/.test(String(em.id))) return 'https://www.youtube.com/channel/' + String(em.id).slice(5) + '/live';
    return em.kind === 'youtube' ? 'https://www.youtube.com/watch?v=' + id : em.kind === 'dailymotion' ? 'https://www.dailymotion.com/video/' + id :
      em.kind === 'gdrive' ? 'https://drive.google.com/file/d/' + String(em.id).split('/')[0] + '/view' : em.kind === 'mega' ? 'https://mega.nz/file/' + em.id : '';
  }
  const EMBED_NAME = {youtube: 'YouTube', dailymotion: 'Dailymotion', gdrive: 'Google Drive', mega: 'MEGA'};
  // captions of an embedded video as WebVTT text. cues = [{start, end, text}] (seconds)
  function cuesToVtt(cues) {
    const ts = (x) => { x = Math.max(0, Number(x) || 0); const h = Math.floor(x / 3600), m = Math.floor(x / 60) % 60, s = x % 60;
      return pad2(h) + ':' + pad2(m) + ':' + s.toFixed(3).padStart(6, '0'); };
    let out = 'WEBVTT\n\n';
    for (const c of cues || []) {
      const a = Number(c && c.start), b = Number(c && c.end), tx = String((c && c.text) || '').replace(/\r/g, '').replace(/\n{2,}/g, '\n').replace(/-->/g, '->').trim();
      if (!(a >= 0) || !(b > a) || !tx) continue;
      out += ts(a) + ' --> ' + ts(b) + '\n' + tx + '\n\n';
    }
    return out;
  }
  // a start position that is worth a seek before the first picture (A4)
  const startAt = (rp) => (rp && rp.t > 0 && (!rp.d || rp.t < rp.d * DONE) ? rp.t : 0);
  // 11.9.0: what Continue watching (marks.js) is told while the element has no place of its own: a link switch mid-play
  // (the failed link's address is gone, its clock reads 0), a reload after a dropped connection, the next link still
  // loading. A close / Mark / the 15-minute pause then wrote a stop at 0:00 over the real place (and dropped the lock), or
  // a close while the next link loaded wrote nothing. x = the element's facts, at = {pos, dur} the last place that really
  // played (null: nothing played yet), gone = the element has no place now -> x, or x at that place
  function markPlace(x, at, gone) {
    if (!gone || !at || !(at.pos > 0) || (x && x.ended)) return x;
    return Object.assign({}, x, {pos: at.pos, dur: at.dur > 0 ? at.dur : x.dur, started: true});
  }
  // 7.0.3 (resilience B6): the mid-play stall ladder after the first frame - a nudge at 8 s without the clock moving
  // (the cheap retry: reload from the playhead / step 0.1 s), the reload at 25 s, then the failure card.
  // st = {mark, since, nudged, retried} (kept by the caller); -> '' | 'nudge' | 'reload' | 'fail'
  const STALL_NUDGE_MS = 8000, STALL_RELOAD_MS = 25000;
  function stallStep(st, now, time) {
    if (time !== st.mark) {
      if (st.mark != null && Math.abs(time - st.mark) > 0.2) st.nudged = false;    // real progress, not the nudge's own step
      st.mark = time; st.since = now; return '';
    }
    const idle = now - st.since;
    if (!st.nudged && idle >= STALL_NUDGE_MS) { st.nudged = true; return 'nudge'; }
    if (idle < STALL_RELOAD_MS) return '';
    if (!st.retried) { st.retried = true; st.since = now; return 'reload'; }
    return 'fail';
  }
  // 7.0.3: the AI button / badge state. A failure says "Problem" - never "Preparing" (7.0.2 bug: a failed run with
  // the start still awaiting, or an engine state carrying err, kept the badge on "Preparing")
  function aiLookOf(o) {
    o = o || {};
    if (o.engOn) {
      const e = o.eng || {}, ph = String(e.phase || e.state || '');
      if (/err|fail/.test(ph) || (e.err && ph !== 'off' && !/^(on|ready|live|playing|done)$/.test(ph))) return 'err';
      if (/refin|polish/.test(ph)) return 'ref';
      if (/^(on|ready|live|playing|done)$/.test(ph)) return 'on';
      if (ph === 'off') return 'off';
      return 'prep';
    }
    const a = o.legacy || {}, L = a.phase;
    if (!L || L === 'idle') return 'off';
    if (L === 'failed' || L === 'error' || (a.err && L !== 'on' && L !== 'done')) return 'err';
    return L === 'on' || L === 'done' ? 'on' : 'prep';
  }
  // 11.6.0: the countdown of the AI pre-roll card (owner 16/12: "it sticks on 1, then updates after a while, or the film
  // starts at once"). Its own 1 s clock, not the engine's events: tick(now) takes one second off the shown number (the
  // wall time since the last tick, at most 5 s); feed(eta, now) gives the engine's estimate. A lower estimate is reached
  // by gliding (a quarter of the gap per second, at least one extra second); a much higher one (more than 8 s and 25 %)
  // is taken once, with `note` (the card says "updating the estimate") for 4 s; a slightly higher one is absorbed. When
  // the shown time runs out while work remains: mode 'almost' (the card shows the percentage), never a frozen 0 / 1.
  // view: {mode: 'wait' | 'sec' | 'almost', sec, note}
  function preCount() {
    let shown = null, last = 0, noteUntil = 0, tgt = null, tgtAt = 0;
    const view = (now) => {
      if (shown == null) return {mode: 'wait', sec: 0, note: false};
      if (shown < 0.5) return {mode: 'almost', sec: 0, note: now < noteUntil};
      return {mode: 'sec', sec: Math.max(1, Math.round(shown)), note: now < noteUntil};
    };
    return {
      feed(eta, now) { const x = Number(eta); if (eta != null && isFinite(x) && x >= 0) { tgt = x; tgtAt = now; } },
      tick(now) {
        const want = tgt == null ? null : Math.max(0, tgt - (now - tgtAt) / 1000);
        if (shown == null) { if (want != null) shown = want; last = now; return view(now); }
        const dt = Math.max(0, Math.min(5, (now - last) / 1000));
        last = now;
        shown = Math.max(0, shown - dt);
        if (want != null) {
          if (want > shown + Math.max(8, shown * 0.25)) { shown = want; noteUntil = now + 4000; }
          else if (want < shown - 1) shown = Math.max(want, shown - Math.max(1, (shown - want) / 4));
        }
        return view(now);
      },
      view,
    };
  }
  // 11.6.0: the shown time: seconds up to 60, else m:ss (the card writes the unit under it)
  const preTime = (sec) => (sec > 60 ? Math.floor(sec / 60) + ':' + String(Math.floor(sec % 60)).padStart(2, '0') : String(Math.max(0, Math.round(sec))));
  // 11.6.0 (owner 17/12): "if there are embedded Hebrew subtitles, the translation tools stay completely off". The
  // language of a subtitle track of the file as a 2-letter code: its tag ('heb', 'iw', 'he-IL'), else its name (libVLC
  // in the app's player gives names only: "Hebrew", "Track 2 - [עברית]")
  // 24/12 (owner: the subtitle order on every player): a tag that is a language NAME ('Hebrew', 'עברית': libVLC, VLCKit on
  // iOS / Mac) is read as a name - before, 'עברית' became 'עב' and the file's Hebrew track was missed; 'und' / 'mul' /
  // 'zxx' / 'mis' say nothing (the name decides)
  const EMB_ISO = {heb: 'he', iw: 'he', eng: 'en', rus: 'ru', ara: 'ar', fre: 'fr', fra: 'fr', ger: 'de', deu: 'de', spa: 'es', ukr: 'uk',
    ita: 'it', por: 'pt', jpn: 'ja', chi: 'zh', zho: 'zh', kor: 'ko', dut: 'nl', nld: 'nl', pol: 'pl', tur: 'tr', per: 'fa', fas: 'fa', gre: 'el', ell: 'el',
    rum: 'ro', ron: 'ro', cze: 'cs', ces: 'cs', hun: 'hu', swe: 'sv', dan: 'da', nor: 'no', fin: 'fi', hin: 'hi', tha: 'th', vie: 'vi', ind: 'id', bul: 'bg', yid: 'yi'};
  const EMB_NAME = [['he', /hebrew|עברית|(?:^|[^a-z])heb(?![a-z])/i], ['en', /english|(?:^|[^a-z])eng(?![a-z])/i], ['ru', /russian|русск|(?:^|[^a-z])rus(?![a-z])/i],
    ['ar', /arabic|العربية/i], ['fr', /french|français/i], ['es', /spanish|español/i], ['de', /german|deutsch/i]];
  function embLangOf(lang, name) {
    const raw = String(lang || '').trim().toLowerCase(), l = raw.split(/[-_\s]/)[0];
    if (/^[a-z]{2,3}$/.test(l) && !/^(und|mul|zxx|mis|unk)$/.test(l)) return EMB_ISO[l] || l.slice(0, 2);
    for (const x of EMB_NAME) if (x[1].test(raw) || x[1].test(String(name || ''))) return x[0];
    return '';
  }
  // 24/12: a 'forced' track carries only the lines of foreign speech (a sign, a phone call): it is no subtitle of the film,
  // so it never counts as the file's track in the viewer's language (the sources / the AI still run). SDH / CC tracks do.
  const embForced = (x) => !!x && (x.forced === true || /forced|כפוי|форсир/i.test(String(x.label || '') + ' ' + String(x.title || '')));
  // 11.6.0: what was known of the link before the player could read its track list: does the file carry a subtitle
  // track in `dst`? x = {dst, meta (o.meta.embeddedHe), sniff (the link test: slang = the track list it read; subs + he),
  // row (sources.js embSubs of the row: its name / caption)}. The file's own track list, when it was read, decides alone.
  function embHint(x) {
    x = x || {};
    const d = String(x.dst || ''), sn = x.sniff || {}, m = x.meta || {}, r = x.row || {};
    if (!d) return false;
    if (Array.isArray(sn.slang)) return sn.slang.some((c) => embLangOf(c) === d);
    if (d === 'he' && (m.embeddedHe || (sn.subs && sn.he))) return true;
    return r.st === 'yes' && Array.isArray(r.langs) && r.langs.indexOf(d) >= 0;
  }
  // 11.6.0: one look at the file's subtitle tracks. x = {track (the one in the viewer's language, or null), hint (embHint),
  // readable (the player can read the track list now), since (ms since it could), grace (ms a list may still grow: a
  // <video>'s in-band tracks; 0 for hls.js / the app's player, whose list comes whole)}
  // -> 'on' (show it; nothing translates by itself) | 'wait' (no AI yet) | 'none' (the row said so, the list holds none:
  // today's flow, the reason logged) | '' (not this case)
  const EMB_GRACE_MS = 2500;
  function embDecide(x) {
    x = x || {};
    if (x.track) return 'on';
    if (!x.hint) return '';
    if (!x.readable || (Number(x.since) || 0) < (x.grace == null ? EMB_GRACE_MS : Number(x.grace) || 0)) return 'wait';
    return 'none';
  }
  // 23/12 (owner): the subtitle order of the first play. 1) a track of the file in the viewer's language, 2) a subtitle
  // in that language from the subtitle sources, 3) only then the AI. The first play() waits (no AI, no card) until 1-2
  // are decided. x = {dec ('' undecided | 'sub' one in the language is on screen | 'ai' none: the AI's turn | 'none'
  // something else is on screen, plays without the AI hold), aiMan (the viewer turned the AI on by hand), picked (the
  // viewer chose a subtitle / none meanwhile), skip (the viewer asked to play now), heb (the search found one in the language,
  // being fetched / checked), bi (24/12: the file's own tracks - 'wait' the engine's list is not read yet | 'he' one in the
  // language | 'no' none / the list never came in time; subsBuiltin), ask (24/12: false = nothing to search - no id / the
  // automatic subtitles are off: the AI right after the file's tracks), ms (since the file's tracks were decided = since
  // the search could begin)}
  // -> 'wait' | 'sub' (play, no AI) | 'play' (play, the AI not started by the gate) | 'ai' (the AI pre-roll as before)
  // The wait is bounded: the engine's list (BI_MS, in subsBuiltin), then SUBS_FIND_MS for the search (the longest request of
  // a subtitle source in subs.js: 20 s), + SUBS_GET_MS when a subtitle in the language was found and is being downloaded
  // (subs.js file download: 30 s).
  const SUBS_FIND_MS = 20000, SUBS_GET_MS = 30000;
  function subsGate(x) {
    x = x || {};
    if (x.aiMan) return 'ai';
    if (x.dec === 'sub' || x.bi === 'he') return 'sub';
    if (x.picked || x.skip || x.dec === 'none') return 'play';
    if (x.bi === 'wait') return 'wait';             // 24/12: the file's own tracks first (also for a link after a failed one)
    if (x.dec === 'ai') return 'ai';
    if (x.ask === false) return 'ai';
    const ms = Number(x.ms) || 0;
    if (ms < SUBS_FIND_MS || (x.heb && ms < SUBS_FIND_MS + SUBS_GET_MS)) return 'wait';
    return 'ai';
  }
  // 24/12 (owner: "if the video has built-in Hebrew subtitles, use them; the search in the sources runs ONLY if there are
  // none"): the file's own tracks, decided per link before anything else. x = {track (one in the viewer's language, not a
  // forced one), readable (the engine's track list can be read now), since (ms since it could), grace (ms the list may still
  // grow: a <video>'s in-band tracks), waited (ms since the link's engine began), bound (ms the engine may take to list them),
  // canList (false: the engine can never list the file's tracks - Chromium's <video> with an MP4 / MKV - so none can be shown)}
  // -> 'he' | 'no' | 'wait'. A list that never came within the bound counts as none (the search runs); a track that comes
  // later still replaces whatever is on screen (player embWatch / embOn).
  // BI_MS per engine: the app's player (Media3 / libVLC / VLCKit; also the 11.14.3 app, whose list comes with 'ready' once
  // the file is open) 12 s, hls.js / the built-in engine / <video> 8 s; BI_HINT_MS more when the row said one is inside;
  // BI_LATE_MS: how long a track that comes later still wins (from the link's start).
  const BI_MS = {nshell: 12000, hls: 8000, compat: 8000, video: 8000, '': 12000}, BI_HINT_MS = 6000, BI_LATE_MS = 180000;
  function subsBuiltin(x) {
    x = x || {};
    if (x.track) return 'he';
    if (x.canList === false) return 'no';
    if (!x.readable) return (Number(x.waited) || 0) < (Number(x.bound) || 0) ? 'wait' : 'no';
    return (Number(x.since) || 0) < (Number(x.grace) || 0) ? 'wait' : 'no';
  }
  // 11.6.0: the file's track that was put on screen, empty or unreadable? x = {played (seconds of playback since),
  // cues (lines it holds / showed so far; null = cannot be told)} -> 'ok' | 'wait' | 'empty' (none in 2 minutes)
  const EMB_CHECK_S = 120;
  function embEmpty(x) {
    x = x || {};
    if (x.cues == null) return Number(x.played) >= EMB_CHECK_S ? 'ok' : 'wait';
    if (x.cues > 0) return 'ok';
    return Number(x.played) >= EMB_CHECK_S ? 'empty' : 'wait';
  }
  // 11.14.6: a side read of the film that is not the picture (the subtitle auto-sync's 60 s of sound) waits until the
  // picture holds SIDE_AHEAD_S ahead or is paused (ready = readyState >= 3), or SIDE_MAX_MS passed.
  // x = {ahead (s), paused, ready (readyState), waited (ms), need (s, default SIDE_AHEAD_S)} -> go now?
  // 11.14.11 (owner 23/12, stalls): after SIDE_MAX_MS it still never reads beside a picture that starves (under SIDE_MIN_S
  // ahead while playing) - before, 20 s let it read whatever the buffer held. On a TV / the app's own player it waits for
  // SIDE_AHEAD_TV_S (the box reads the same file through a second network stack: 60 s of an MKV is the whole picture too).
  // 11.19.0: a file name that names its title: an episode (S01E02 / 1x02) or a film with its year
  const FILM_NAME = /^.{2,}?[\s._\-[(]+(?:19[2-9]|20[0-4])\d(?!\d)/;
  const fileTitle = (rel, title) => [rel, title].some((x) => EP_NAME.test(String(x || '')) || FILM_NAME.test(String(x || '')));
  // 11.19.0 (owner): which other language the AI translates from: the one with the fastest and most exact way to Hebrew.
  // English first by itself; the language spoken in the film adds to it (the words are the film's own, and its clock is
  // checked by the words); a close European language before a far one
  const SRC_EASE = {en: 2, es: 1.3, fr: 1.3, it: 1.2, pt: 1.2, de: 1.2, ru: 1.2, nl: 1.1, ar: 1.1, uk: 1, pl: 1, ro: 1, sv: 1, no: 1, da: 1, tr: 0.8, el: 0.8, cs: 0.8, bg: 0.8, sr: 0.8, hr: 0.8, hu: 0.7, fi: 0.7};
  const srcEase = (x, lang, spoken) => (SRC_EASE[lang] || 0.4) + (spoken && lang === spoken ? 1.5 : 0) + Math.min(1, Math.max(0, Number(x && x.score) || 0)) * 0.6 + (x && x.vtt != null ? 0.2 : 0);
  const EP_NAME = /(^|[^a-z0-9])(s\d{1,2}[\s._-]*e\d{1,3}|\d{1,2}x\d{2,3})(?!\d)/i;      // 11.17.0: a name with an episode in it
  const SIDE_AHEAD_S = 15, SIDE_MAX_MS = 20000, SIDE_MIN_S = 5, SIDE_AHEAD_TV_S = 45;
  const sideReady = (x) => {
    const need = Number(x.need) > 0 ? Number(x.need) : SIDE_AHEAD_S, ahead = Number(x.ahead) || 0;
    if (Number(x.ready) >= 3 && (!!x.paused || ahead >= need)) return true;
    return Number(x.waited) >= SIDE_MAX_MS && (!!x.paused || ahead >= SIDE_MIN_S);
  };
  // 11.14.11 (owner 23/12: "fix these stalls"): the rebuffers of one playback (one link), one line in the fault log.
  // A rebuffer: the element waits for data ('waiting') while it plays - not right after a jump (STALL_SEEK_MS), not
  // while held - until it plays again; under STALL_MIN_MS is not counted. m = stallMeter(), times in ms, pos / ahead in s.
  const STALL_MIN_MS = 300, STALL_SEEK_MS = 1500;
  const stallMeter = () => ({n: 0, total: 0, longest: 0, longAt: 0, aheadSum: 0, on: 0, pos: 0, ahead: 0, played: 0, last: 0});
  // x = {now, pos, ahead, paused, seeking, seekAt (ms of the last jump), started} -> true when a rebuffer began
  function stallStart(m, x) {
    if (m.on || !x.started || x.paused || x.seeking || (x.seekAt && x.now - x.seekAt < STALL_SEEK_MS)) return false;
    m.on = x.now || 1; m.pos = Math.max(0, Number(x.pos) || 0); m.ahead = Math.max(0, Number(x.ahead) || 0);
    return true;
  }
  // -> the length of the rebuffer that ended (0: none, or too short to count)
  function stallEnd(m, now) {
    if (!m.on) return 0;
    const d = Math.max(0, now - m.on);
    m.on = 0;
    if (d < STALL_MIN_MS) return 0;
    m.n++; m.total += d; m.aheadSum += m.ahead;
    if (d > m.longest) { m.longest = d; m.longAt = m.pos; }
    return d;
  }
  // the time really played: the clock moving while it plays; a gap over 1.5 s (a pause, a rebuffer) is not counted
  function stallPlayed(m, now, playing) {
    const d = m.last ? now - m.last : 0;
    if (playing && !m.on && d > 0 && d <= 1500) m.played += d;
    m.last = playing ? now : 0;
  }
  function mmss(sec) {
    sec = Math.max(0, Math.floor(Number(sec) || 0));
    const h = Math.floor(sec / 3600), mi = Math.floor(sec / 60) % 60, se = sec % 60, p2 = (n) => (n < 10 ? '0' : '') + n;
    return (h ? h + ':' + p2(mi) : String(mi)) + ':' + p2(se);
  }
  // m + x = {engine, kbps (the picture), net (the line), plan (the app player's buffer)} -> 'stalls: 2, total 9.4 s,
  // longest 7.1 s at 2:42, ahead 0.3 s; video 18.2 Mbit/s, line 24.0 Mbit/s; nshell/media3, buffer mid 120s/113MB; played 48:10'
  // (ahead: the average lead the picture had when each rebuffer began - near 0 = the line was too slow; a big lead = not
  // the network). Numbers and short words only (the fault log keeps no address).
  function stallLine(m, x) {
    x = x || {};
    const s1 = (ms) => (Math.round(ms / 100) / 10).toFixed(1), mbit = (k) => (Math.round(k / 100) / 10).toFixed(1);
    let out = 'stalls: ' + m.n;
    if (m.n) out += ', total ' + s1(m.total) + ' s, longest ' + s1(m.longest) + ' s at ' + mmss(m.longAt) + ', ahead ' + (Math.round((m.aheadSum / m.n) * 10) / 10).toFixed(1) + ' s';
    const rates = [];
    if (Number(x.kbps) > 0) rates.push('video ' + mbit(x.kbps) + ' Mbit/s');
    if (Number(x.net) > 0) rates.push('line ' + mbit(x.net) + ' Mbit/s');
    if (rates.length) out += '; ' + rates.join(', ');
    if (x.engine) out += '; ' + String(x.engine).replace(/[^\w/.-]/g, '').slice(0, 24) + (x.plan ? ', buffer ' + String(x.plan).replace(/[^\w/. -]/g, '').slice(0, 24) : '');
    return out + '; played ' + mmss(m.played / 1000);
  }
  // 11.14.6: the half-playing check (no picture / no sound, player softCheck) counts the time a link has really played.
  // st = {gen, ms, last} kept by the caller, gen = the start it belongs to, now = ms -> ms played so far. A gap of more
  // than 1.5 s between two calls (a pause, a rebuffer, a hidden page) is not counted.
  const SOFT_MS = 4000;
  function softPlayed(st, gen, now) {
    if (st.gen !== gen) { st.gen = gen; st.ms = 0; st.last = 0; }
    const d = st.last ? now - st.last : 0;
    if (d > 0 && d <= 1500) st.ms += d;
    st.last = now;
    return st.ms;
  }
  const pure = {softPlayed, SOFT_MS, sideReady, SIDE_AHEAD_S, SIDE_MAX_MS, SIDE_MIN_S, SIDE_AHEAD_TV_S, stallMeter, stallStart, stallEnd, stallPlayed, stallLine, STALL_MIN_MS, STALL_SEEK_MS, mmss, embLangOf, embForced, embHint, embDecide, embEmpty, EMB_GRACE_MS, EMB_CHECK_S, subsGate, SUBS_FIND_MS, SUBS_GET_MS, subsBuiltin, BI_MS, BI_HINT_MS, BI_LATE_MS, aiLookOf, preCount, preTime, stallStep, pickEngine, enginePrefOf, engSig, engineReason, engNote, engBad, engClear, bytesOk, isMp4Family, isDashUrl, embedPage, cuesToVtt, startAt, markPlace, NSHELL_CT, keepAt, netDoubt, subsBound, clock, resumePoint, isWatched, nextResume, seekStep, isHlsUrl, linkKind, shiftVtt, errorKind,
    keyAction, stepSpeed, SPEEDS, srcEase, fileTitle};
  if (typeof module === 'object' && module.exports) { module.exports = pure; return; }
  const TN = G.TN;
  if (!TN) return;

  // ------------------------------------------------------------ texts
  TN.i18n.add({
    he: {pl_play: 'נגן', pl_pause: 'השהה', pl_rew: '10 שניות אחורה', pl_fwd: '10 שניות קדימה', pl_next: 'הפרק הבא', pl_mute: 'השתק', pl_unmute: 'הפעל קול',
      pl_l_mute: 'קול', pl_l_subs: 'כתוביות', pl_l_audio: 'שמע', pl_l_settings: 'הגדרות', pl_l_links: 'קישורים', pl_l_next: 'הבא', pl_l_full: 'מסך', pl_l_unfull: 'יציאה',
      pl_volume: 'עוצמת קול', pl_subs: 'כתוביות', pl_audio: 'שמע', pl_settings: 'הגדרות ניגון', pl_pip: 'תמונה בתוך תמונה', pl_full: 'מסך מלא',
      pl_ch_prev: 'הערוץ הקודם', pl_ch_next: 'הערוץ הבא', pl_ch_list: 'רשימת הערוצים', pl_l_chans: 'ערוצים', pl_ch_guide: 'לוח השידורים', pl_l_guide: 'לוח', pl_ch_fav: 'ערוץ מועדף', pl_ch_fav_on: 'נוסף למועדפים', pl_ch_fav_off: 'הוסר מהמועדפים', pl_golive: 'חזרה לשידור החי', pl_ch_now: 'עכשיו', pl_ch_then: 'אחר כך', pl_ch_find: 'חיפוש ערוץ', pl_ch_noguide: 'אין לוח שידורים לערוץ הזה.', pl_ch_src: 'מקור אחר לשידור', pl_inf: 'מה מתנגן', pl_inf_pic: 'תמונה', pl_inf_snd: 'קול', pl_inf_file: 'סוג', pl_inf_buf: 'כבר נטען קדימה', pl_inf_min: '%s דקות', pl_inf_sec: '%s שניות',
      pl_unfull: 'יציאה ממסך מלא', pl_cast: 'נגן במסך אחר', pl_back: 'חזרה', pl_other: 'קישור אחר', pl_seek: 'מיקום בסרט', pl_live: 'שידור חי',
      pl_loading: 'טוען...', pl_resume: 'ממשיך מ-%s', pl_continue: 'המשך', pl_start: 'מההתחלה', pl_tap: 'לחצו כדי להתחיל לנגן',
      pl_lad_rd: 'מבקש מ-Real-Debrid גרסה שהמכשיר יודע לנגן…', pl_lad_tb: 'מבקש מ-TorBox גרסה שהמכשיר יודע לנגן…', pl_lad_pc: 'השרת במחשב ממיר את הקובץ לפורמט שהמכשיר מנגן…', pl_open_in: 'לנגן ב-%s', pl_next_link_in: 'עובר לקישור הבא בעוד %s שניות', pl_fail: 'הדפדפן לא מצליח לנגן את הקובץ הזה.', pl_err_codec: 'הדפדפן לא יודע לפענח את הקובץ הזה.', pl_why_video: 'קידוד התמונה: %s',
      pl_why_audio: 'קידוד הקול: %s', pl_why_container: 'סוג הקובץ: %s', pl_err_net: 'החיבור למקור נותק.', pl_err_dead: 'הקישור כבר לא עונה.',
      pl_nopicture: 'רק הקול מתנגן: הדפדפן לא תומך בקידוד התמונה הזה (%s).', pl_nosound: 'אין קול: הדפדפן לא תומך בקידוד הקול הזה (%s).',
      pl_compat: 'הדפדפן לא מנגן את הקובץ הזה – עובר לנגן המובנה…', pl_tap_sound: 'הקש כאן להפעלת הקול',
      pl_slow_down: 'החיבור איטי – עוברים לאיכות נמוכה יותר כדי שהניגון לא ייעצר',
      pl_free_auto: 'כתוביות אוטומטיות (בלי AI)', pl_free_run: 'מתרגם כתוביות בלי AI…', pl_free_none: 'לסרטון הזה אין כתוביות טקסט בשום שפה, ויש בו רק קול - אין ממה לתרגם בלי AI.', pl_free_fail: 'התרגום בלי AI לא הצליח כרגע, נסו שוב בעוד רגע.', pl_free_ok: 'כתוביות אוטומטיות פועלות · %s', pl_free_key: 'לא נמצאה כתובית: מפתח OpenSubtitles לא תקין או שפג תוקפו. אפשר לבדוק אותו בהגדרות הכתוביות, או לחפש כתובית שוב.', pl_free_err: 'לא נמצאה כתובית לתרגום. מקורות שלא ענו: %s', pl_free_fb: 'ה-AI לא זמין - עברנו לכתוביות אוטומטיות בלי AI', pl_emb_keep: 'כתוביות מתוך הקובץ: %s · התרגום האוטומטי כבוי', pl_emb_fb_none: 'אין בקובץ כתובית בשפה שלך שאפשר להציג - התרגום האוטומטי פועל כרגיל', pl_emb_fb_empty: 'הכתובית שבתוך הקובץ ריקה (אין שורות ב-2 הדקות הראשונות) - התרגום האוטומטי פועל כרגיל', pl_subpos: 'מיקום הכתוביות', pl_subpos_low: 'נמוך', pl_subpos_mid: 'אמצע', pl_subpos_high: 'גבוה', pl_subpos_up: 'למעלה', pl_subpos_down: 'למטה', pl_subpos_drag: 'גררו כדי להזיז את הכתוביות', pl_submask: 'פס שחור מעל כתוביות צרובות', pl_submask_detect: 'זיהוי הפס', pl_submask_found: 'הפס של הכתוביות הצרובות זוהה', pl_submask_def: 'לא ניתן לזהות - פס ברירת מחדל בתחתית, אפשר לכוונן', pl_submask_taller: 'גבוה יותר', pl_submask_shorter: 'נמוך יותר', pl_ai_now: 'תרגום AI עכשיו', pl_ai_wait: 'מכין תרגום AI…', pl_ai_none: 'תרגום AI לא זמין לסרטון הזה: אין כתובית מקור לתרגם ממנה, ואי אפשר לקרוא את הקול שלו. אפשר לחפש כתובית ולנסות שוב.', pl_ai_find: 'מחפש כתובית מקור…', pl_ai_listen: 'אין כתובית מקור - מאזין לקול…', pl_ai_tr: 'מתרגם · %s · %s/%s שורות · %s קדימה', pl_ai_srv: 'שרת AI: %s%', pl_ai_quota: 'ממתין למכסה של %s · %s שנ׳', pl_ai_fb: '%s לא זמין - ממשיך עם %s', pl_ai_cached: 'תרגום AI שמור במכשיר', pl_tm_src: 'מאגר התרגומים', pl_ai_done: 'תרגום AI הושלם', pl_ai_fail: 'תרגום AI נכשל: %s', pl_ai_back: 'חזרנו לכתובית הקודמת',
      pl_keep: 'להמשיך לצפות', pl_retry: 'נסה שוב', pl_next_link: 'הקישור הבא', pl_next_try: 'הקישור לא עבד, מנסה את הבא...',
      pl_er_cors: 'האתר של הקובץ לא מאפשר לנגן המובנה לקרוא אותו', pl_er_net: 'הנגן המובנה לא הצליח לקרוא את הקובץ (חיבור או שרת)', pl_er_timeout: 'הנגן המובנה לא הצליח להתחיל בזמן (המכשיר איטי מדי לקובץ הזה?)', pl_er_decode: 'הנגן המובנה לא מצליח לפענח את הקובץ במכשיר הזה', pl_er_start: 'הנגן המובנה לא הצליח להתחיל', pl_st_find: 'מחפש קישור…', pl_cant_here: 'המכשיר הזה לא יכול לנגן את הקובץ', pl_st_again: 'השרת לא ענה, מתחבר שוב לאותו קישור…', pl_next_go: 'עובר לקישור הבא…', pl_st_conn: 'מתחבר ל-%s…', pl_st_load: 'טוען את ההתחלה · %s MB', pl_st_engine: 'מכין את הנגן המובנה…', pl_st_alt: 'הקישור איטי, מכין חלופה (%s/%s)', pl_st_low: 'מתחיל ב-%s', pl_st_wait: 'עוד רגע… %s שניות', pl_st_heavy: 'הקישור כבד לחיבור הזה – ממשיכים לטעון', pl_st_stuck: 'הקישור לא עונה – ממשיכים לנסות',
      pl_switch: 'עובר לקישור הבא (%s/%s)', pl_ph: 'הקישור הוביל לסרטון חלופי של התוסף ולא לסרט.',
      pl_elsewhere: 'פתיחה בנגן אחר', pl_copy: 'העתק קישור', pl_copied: 'הקישור הועתק', pl_copy_manual: 'סמנו והעתיקו את הקישור:',
      pl_vlc: 'פתח ב-VLC', pl_kodi: 'פתח ב-Kodi', pl_m3u: 'קובץ רשימת ניגון (.m3u)', pl_share: 'שיתוף לאפליקציה',
      pl_kodi_how: 'ב-Kodi: העתיקו את הקישור והדביקו אותו ב"Play URL" של ממשק הדפדפן של Kodi, או שתפו אותו לאפליקציית Kore / Yatse. כותר מהקטלוג ממשיך ב-BN Stream שב-Kodi מאותה נקודה (נקודת ההמשך מסונכרנת).',
      pl_vlc_how: 'אם VLC לא נפתח: העתיקו את הקישור ובחרו ב-VLC "פתח זרם רשת", או פתחו את קובץ רשימת הניגון.',
      pl_tg_open: 'פתח בטלגרם', pl_tg_dl: 'הורד ונגן כאן', pl_reload: 'טען מחדש את הדף', pl_tg_save: 'שמור למכשיר', pl_tg_progress: 'מוריד מטלגרם... %s%', pl_tg_big: 'הקובץ גדול מדי להורדה כאן (%s).',
      pl_tg_saved: 'הקובץ נשמר. פתחו אותו ב-VLC או ב-Kodi.', pl_tg_login: 'התחברות לטלגרם', pl_subs_inside_no: 'בקובץ יש כנראה כתוביות עברית מובנות, אבל הדפדפן לא יודע להציג כתוביות שבתוך קובץ MKV. בחרו כתוביות מהרשת, או פתחו את הקובץ בנגן אחר (הגדרות ניגון).', pl_speed: 'מהירות', pl_normal: 'רגילה', pl_quality: 'איכות', pl_auto: 'אוטומטי', pl_q_by_site: 'יוטיוב בוחר את האיכות לפי מהירות הרשת', pl_fit: 'תמונה', pl_fit_contain: 'כל התמונה',
      pl_fit_cover: 'מילוי המסך', pl_autonext: 'נגן את הפרק הבא אוטומטית', pl_track: 'רצועה %s',
      pl_audio_none: 'הדפדפן לא מציג את רצועות השמע של הקובץ הזה. כדי לבחור שפה פתחו אותו בנגן אחר.', pl_audio_one: 'בקובץ הזה רצועת שמע אחת.',
      pl_subs_off: 'ללא כתוביות', pl_subs_find: 'חפש שוב', pl_subs_searching: 'מחפש כתוביות...', pl_subs_none: 'לא נמצאו כתוביות', pl_subs_file: 'מקובץ במכשיר',
      pl_subs_inside: 'בתוך הקובץ', pl_subs_online: 'נמצאו ברשת', pl_subs_given: 'הגיעו עם הסרטון', pl_offset: 'תזמון', pl_offset_val: '%s שנ׳', pl_reset: 'איפוס', pl_autosync: 'סונכרן אוטומטית %s שנ׳', pl_autosync_fps: 'תוקנה סחיפת קצב', pl_sub_fixed: 'הכתובית נבדקה: תוקנו %s שורות', pl_fit_ok: 'הכתוביות נבדקו מול הסרטון ומתאימות: %s', pl_fit_no: 'הכתוביות לא שייכות לסרטון הזה: %s', pl_fit_next: 'הכתוביות הקודמות לא התאימו, הוחלפו ב: %s', pl_fit_none: 'הכתוביות שנמצאו לא מתאימות לסרטון, ה-AI מכין חדשות', pl_fit_doubt: 'ייתכן שהכתוביות לא מתאימות לסרטון', pl_fit_fix: 'ה-AI מתקן שורות תוך כדי הצפייה', pl_sync_seek: 'הסנכרון נבדק מחדש במקום החדש',
      pl_look: 'מראה', pl_subs_settings: 'הגדרות כתוביות, מפתחות וחשבונות', pl_subs_loading: 'טוען את הכתוביות...', pl_subs_failed: 'הטעינה נכשלה: %s',
      pl_sync_now: 'סנכרן לדיבור', pl_sync_listen: 'מקשיב לדיבור בסרט ומתאים את הכתוביות…', pl_sync_ok: 'הכתוביות הותאמו לדיבור', pl_sync_unsure: 'לא נמצאה התאמה ודאית, אפשר לבחור את המשפט ששומעים עכשיו', pl_sync_tap: 'בחר את המשפט ששומעים עכשיו', pl_sync_noline: 'אין כאן שורות כתוביות קרובות', pl_subs_on: 'כתוביות: %s', pl_subs_need_id: 'חיפוש אוטומטי דורש כותר מהקטלוג.', pl_next_in: 'הפרק הבא בעוד %s שניות', pl_next_now: 'נגן עכשיו', pl_cancel: 'ביטול',
      pl_ended: 'הסתיים', pl_replay: 'צפה שוב', pl_close: 'סגור', pl_menu_back: 'חזרה לתפריט', pl_earlier: 'מוקדם יותר', pl_later: 'מאוחר יותר',
      pl_keys: 'מקשים: רווח / K נגן / השהה · ← → או J L ‏10 שניות · ↑ ↓ עוצמה · 0–9 קפיצה (0–90%) · F מסך מלא · M השתק · C כתוביות · S תפריט כתוביות · A פס קול · G H תזמון כתוביות · < > מהירות · N הבא · P תמונה בתוך תמונה · T תרגום AI · Esc חזרה'},
    en: {pl_play: 'Play', pl_pause: 'Pause', pl_rew: '10 seconds back', pl_fwd: '10 seconds forward', pl_next: 'Next episode', pl_mute: 'Mute', pl_unmute: 'Sound on',
      pl_l_mute: 'Sound', pl_l_subs: 'Subtitles', pl_l_audio: 'Audio', pl_l_settings: 'Settings', pl_l_links: 'Links', pl_l_next: 'Next', pl_l_full: 'Screen', pl_l_unfull: 'Exit',
      pl_volume: 'Volume', pl_subs: 'Subtitles', pl_audio: 'Audio', pl_settings: 'Playback settings', pl_pip: 'Picture in picture', pl_full: 'Full screen',
      pl_ch_prev: 'Previous channel', pl_ch_next: 'Next channel', pl_ch_list: 'Channel list', pl_l_chans: 'Channels', pl_ch_guide: 'TV guide', pl_l_guide: 'Guide', pl_ch_fav: 'Favourite channel', pl_ch_fav_on: 'Added to favourites', pl_ch_fav_off: 'Removed from favourites', pl_golive: 'Back to live', pl_ch_now: 'Now', pl_ch_then: 'Next', pl_ch_find: 'Find a channel', pl_ch_noguide: 'There is no guide for this channel.', pl_ch_src: 'Another source of the broadcast', pl_inf: 'What is playing', pl_inf_pic: 'Picture', pl_inf_snd: 'Sound', pl_inf_file: 'Type', pl_inf_buf: 'Loaded ahead', pl_inf_min: '%s minutes', pl_inf_sec: '%s seconds',
      pl_unfull: 'Exit full screen', pl_cast: 'Play on another screen', pl_back: 'Back', pl_other: 'Another link', pl_seek: 'Position', pl_live: 'LIVE',
      pl_loading: 'Loading...', pl_resume: 'Resuming from %s', pl_continue: 'Continue', pl_start: 'From the start', pl_tap: 'Press to start playing',
      pl_lad_rd: 'Asking Real-Debrid for a version this device can play…', pl_lad_tb: 'Asking TorBox for a version this device can play…', pl_lad_pc: 'The PC server is converting the file to a format this device plays…', pl_open_in: 'Play in %s', pl_next_link_in: 'Next link in %s s', pl_fail: 'This browser cannot play this file.', pl_err_codec: 'This browser cannot decode this file.', pl_why_video: 'Picture format: %s',
      pl_why_audio: 'Sound format: %s', pl_why_container: 'File type: %s', pl_err_net: 'The connection to the source was lost.', pl_err_dead: 'The link does not answer any more.',
      pl_nopicture: 'Only the sound plays: this browser does not support this picture format (%s).', pl_nosound: 'No sound: this browser does not support this sound format (%s).',
      pl_compat: 'The browser cannot play this file - switching to the built-in engine…', pl_tap_sound: 'Tap here for sound',
      pl_slow_down: 'Slow connection - switching to a lower quality so playback does not stop',
      pl_free_auto: 'Auto subtitles (no AI)', pl_free_run: 'Translating subtitles without AI…', pl_free_none: 'This video has no text subtitles in any language, only sound - there is nothing to translate without AI.', pl_free_fail: 'The translation without AI did not work right now, try again in a moment.', pl_free_ok: 'Auto subtitles are on · %s', pl_free_key: 'No subtitle found: the OpenSubtitles key is wrong or expired. You can check it in the subtitle settings, or search again.', pl_free_err: 'No subtitle found to translate. Sources that did not answer: %s', pl_free_fb: 'AI is not available - switched to auto subtitles without AI', pl_emb_keep: 'Subtitles from the file: %s · automatic translation off', pl_emb_fb_none: 'No subtitle in your language that can be shown is inside the file - automatic translation works as usual', pl_emb_fb_empty: 'The subtitle inside the file is empty (no lines in the first 2 minutes) - automatic translation works as usual', pl_subpos: 'Subtitle position', pl_subpos_low: 'Low', pl_subpos_mid: 'Middle', pl_subpos_high: 'High', pl_subpos_up: 'Up', pl_subpos_down: 'Down', pl_subpos_drag: 'Drag to move the subtitles', pl_submask: 'Black box over burned-in subtitles', pl_submask_detect: 'Detect the band', pl_submask_found: 'The burned-in subtitle band was found', pl_submask_def: 'Could not detect it - default band at the bottom, adjust it here', pl_submask_taller: 'Taller', pl_submask_shorter: 'Shorter', pl_ai_now: 'AI translation now', pl_ai_wait: 'Preparing the AI translation…', pl_ai_none: 'AI translation is not available for this video: there is no source subtitle to translate from, and its sound cannot be read. Search for a subtitle and try again.', pl_ai_find: 'Looking for a source subtitle…', pl_ai_listen: 'No source subtitle - listening to the sound…', pl_ai_tr: 'Translating · %s · %s/%s lines · %s ahead', pl_ai_srv: 'AI server: %s%', pl_ai_quota: 'Waiting for the %s quota · %s s', pl_ai_fb: '%s unavailable - continuing with %s', pl_ai_cached: 'Saved AI translation', pl_tm_src: 'Translation memory', pl_ai_done: 'AI translation complete', pl_ai_fail: 'AI translation failed: %s', pl_ai_back: 'Back to the previous subtitle',
      pl_keep: 'Keep watching', pl_retry: 'Try again', pl_next_link: 'Next link', pl_next_try: 'That link did not work, trying the next one...',
      pl_er_cors: 'the file host does not let the built-in player read it', pl_er_net: 'the built-in player could not read the file (connection or server)', pl_er_timeout: 'the built-in player did not start in time (this device may be too slow for this file)', pl_er_decode: 'the built-in player cannot decode this file on this device', pl_er_start: 'the built-in player could not start', pl_st_find: 'Finding a link…', pl_cant_here: 'This device cannot play this file', pl_st_again: 'The server did not answer, connecting to the same link again…', pl_next_go: 'moving to the next link…', pl_st_conn: 'Connecting to %s…', pl_st_load: 'Loading the start · %s MB', pl_st_engine: 'Preparing the built-in player…', pl_st_alt: 'The link is slow, preparing an alternative (%s/%s)', pl_st_low: 'Starting at %s', pl_st_wait: 'Almost there… %s s', pl_st_heavy: 'This link is heavy for your connection – still loading', pl_st_stuck: 'The link is not responding – still trying',
      pl_switch: 'Moving to the next link (%s/%s)', pl_ph: 'The link led to a stand-in video of the add-on, not the film.',
      pl_elsewhere: 'Open in another player', pl_copy: 'Copy link', pl_copied: 'Link copied', pl_copy_manual: 'Select and copy the link:',
      pl_vlc: 'Open in VLC', pl_kodi: 'Open in Kodi', pl_m3u: 'Playlist file (.m3u)', pl_share: 'Share to an app',
      pl_kodi_how: 'In Kodi: copy the link and paste it into "Play URL" of Kodi\'s web interface, or share it to the Kore / Yatse app. A title from the catalogue continues in BN Stream on Kodi from the same point (the resume point is synced).',
      pl_vlc_how: 'If VLC does not open: copy the link and choose "Open Network Stream" in VLC, or open the playlist file.',
      pl_tg_open: 'Open in Telegram', pl_tg_dl: 'Download and play here', pl_reload: 'Reload the page', pl_tg_save: 'Save to device', pl_tg_progress: 'Downloading from Telegram... %s%', pl_tg_big: 'The file is too large to download here (%s).',
      pl_tg_saved: 'The file was saved. Open it in VLC or Kodi.', pl_tg_login: 'Connect Telegram', pl_subs_inside_no: 'This file probably has Hebrew subtitles inside, but a browser cannot show subtitles that are inside an MKV file. Choose subtitles found online, or open the file in another player (playback settings).', pl_speed: 'Speed', pl_normal: 'Normal', pl_quality: 'Quality', pl_auto: 'Automatic', pl_q_by_site: 'YouTube picks the quality for your connection', pl_fit: 'Picture', pl_fit_contain: 'Whole picture',
      pl_fit_cover: 'Fill the screen', pl_autonext: 'Play the next episode automatically', pl_track: 'Track %s',
      pl_audio_none: 'This browser does not show the sound tracks of this file. To choose a language, open it in another player.', pl_audio_one: 'This file has one sound track.',
      pl_subs_off: 'No subtitles', pl_subs_find: 'Search again', pl_subs_searching: 'Looking for subtitles...', pl_subs_none: 'No subtitles found', pl_subs_file: 'From a file on this device',
      pl_subs_inside: 'Inside the file', pl_subs_online: 'Found online', pl_subs_given: 'Came with the video', pl_offset: 'Timing', pl_offset_val: '%s s', pl_reset: 'Reset', pl_autosync: 'Auto-synced %s s', pl_autosync_fps: 'frame-rate drift fixed', pl_sub_fixed: 'Subtitle checked: %s lines fixed', pl_fit_ok: 'Subtitles checked against the video, they fit: %s', pl_fit_no: 'These subtitles are not of this video: %s', pl_fit_next: 'The subtitles did not fit, replaced with: %s', pl_fit_none: 'The subtitles found do not fit the video, AI is making new ones', pl_fit_doubt: 'These subtitles may not fit the video', pl_fit_fix: 'AI corrects lines while you watch', pl_sync_seek: 'Sync checked again at the new position',
      pl_look: 'Appearance', pl_subs_settings: 'Subtitle settings, keys and accounts', pl_subs_loading: 'Loading the subtitles...', pl_subs_failed: 'Could not load: %s',
      pl_sync_now: 'Match to speech', pl_sync_listen: 'Listening to the speech and matching the subtitles…', pl_sync_ok: 'The subtitles match the speech', pl_sync_unsure: 'No certain match found; you can pick the line you hear now', pl_sync_tap: 'Pick the line you hear now', pl_sync_noline: 'No subtitle lines near here', pl_subs_on: 'Subtitles: %s', pl_subs_need_id: 'The automatic search needs a title from the catalogue.', pl_next_in: 'Next episode in %s s', pl_next_now: 'Play now', pl_cancel: 'Cancel',
      pl_ended: 'Finished', pl_replay: 'Watch again', pl_close: 'Close', pl_menu_back: 'Back to the menu', pl_earlier: 'Earlier', pl_later: 'Later',
      pl_keys: 'Keys: Space / K play / pause · ← → or J L 10 s · ↑ ↓ volume · 0–9 jump (0–90 %) · F full screen · M mute · C subtitles · S subtitle menu · A sound track · G H subtitle timing · < > speed · N next · P picture in picture · T AI translation · Esc back'},
    ru: {pl_play: 'Воспроизвести', pl_pause: 'Пауза', pl_rew: 'На 10 секунд назад', pl_fwd: 'На 10 секунд вперёд', pl_next: 'Следующая серия', pl_mute: 'Выключить звук', pl_unmute: 'Включить звук',
      pl_l_mute: 'Звук', pl_l_subs: 'Субтитры', pl_l_audio: 'Дорожка', pl_l_settings: 'Настройки', pl_l_links: 'Ссылки', pl_l_next: 'Далее', pl_l_full: 'Экран', pl_l_unfull: 'Выйти',
      pl_volume: 'Громкость', pl_subs: 'Субтитры', pl_audio: 'Звук', pl_settings: 'Настройки воспроизведения', pl_pip: 'Картинка в картинке', pl_full: 'Во весь экран',
      pl_ch_prev: 'Предыдущий канал', pl_ch_next: 'Следующий канал', pl_ch_list: 'Список каналов', pl_l_chans: 'Каналы', pl_ch_guide: 'Программа передач', pl_l_guide: 'Программа', pl_ch_fav: 'Избранный канал', pl_ch_fav_on: 'Добавлено в избранное', pl_ch_fav_off: 'Удалено из избранного', pl_golive: 'К прямому эфиру', pl_ch_now: 'Сейчас', pl_ch_then: 'Далее', pl_ch_find: 'Найти канал', pl_ch_noguide: 'Для этого канала нет программы.', pl_ch_src: 'Другой источник эфира', pl_inf: 'Что воспроизводится', pl_inf_pic: 'Изображение', pl_inf_snd: 'Звук', pl_inf_file: 'Тип', pl_inf_buf: 'Загружено вперёд', pl_inf_min: '%s мин', pl_inf_sec: '%s с',
      pl_unfull: 'Выйти из полного экрана', pl_cast: 'Смотреть на другом экране', pl_back: 'Назад', pl_other: 'Другая ссылка', pl_seek: 'Позиция', pl_live: 'ЭФИР',
      pl_loading: 'Загрузка...', pl_resume: 'Продолжаем с %s', pl_continue: 'Продолжить', pl_start: 'С начала', pl_tap: 'Нажмите, чтобы начать',
      pl_lad_rd: 'Запрашиваем у Real-Debrid версию, которую это устройство может воспроизвести…', pl_lad_tb: 'Запрашиваем у TorBox версию, которую это устройство может воспроизвести…', pl_lad_pc: 'Сервер на ПК преобразует файл в формат, который воспроизводит это устройство…', pl_open_in: 'Открыть в %s', pl_next_link_in: 'Следующая ссылка через %s с', pl_fail: 'Браузер не может воспроизвести этот файл.', pl_err_codec: 'Браузер не умеет декодировать этот файл.', pl_why_video: 'Формат изображения: %s',
      pl_why_audio: 'Формат звука: %s', pl_why_container: 'Тип файла: %s', pl_err_net: 'Соединение с источником потеряно.', pl_err_dead: 'Ссылка больше не отвечает.',
      pl_nopicture: 'Играет только звук: браузер не поддерживает этот формат изображения (%s).', pl_nosound: 'Нет звука: браузер не поддерживает этот формат звука (%s).',
      pl_compat: 'Браузер не воспроизводит этот файл - включается встроенный плеер…', pl_tap_sound: 'Нажмите здесь, чтобы включить звук',
      pl_slow_down: 'Медленное соединение - качество снижено, чтобы воспроизведение не прерывалось',
      pl_free_auto: 'Автосубтитры (без ИИ)', pl_free_run: 'Переводим субтитры без ИИ…', pl_free_none: 'У этого видео нет текстовых субтитров ни на одном языке, только звук - без ИИ переводить нечего.', pl_free_fail: 'Перевод без ИИ сейчас не удался, попробуйте чуть позже.', pl_free_ok: 'Автосубтитры включены · %s', pl_free_key: 'Субтитры не найдены: ключ OpenSubtitles неверный или истёк. Проверьте его в настройках субтитров или повторите поиск.', pl_free_err: 'Не найдено субтитров для перевода. Не ответили: %s', pl_free_fb: 'ИИ недоступен - включены автосубтитры без ИИ', pl_emb_keep: 'Субтитры из файла: %s · автоперевод выключен', pl_emb_fb_none: 'В файле нет субтитров на вашем языке, которые можно показать - автоперевод работает как обычно', pl_emb_fb_empty: 'Субтитры внутри файла пустые (нет строк в первые 2 минуты) - автоперевод работает как обычно', pl_subpos: 'Положение субтитров', pl_subpos_low: 'Низко', pl_subpos_mid: 'Середина', pl_subpos_high: 'Высоко', pl_subpos_up: 'Выше', pl_subpos_down: 'Ниже', pl_subpos_drag: 'Перетащите, чтобы сдвинуть субтитры', pl_submask: 'Чёрная полоса поверх вшитых субтитров', pl_submask_detect: 'Найти полосу', pl_submask_found: 'Полоса вшитых субтитров найдена', pl_submask_def: 'Не удалось найти - полоса внизу по умолчанию, её можно подвинуть', pl_submask_taller: 'Выше полоса', pl_submask_shorter: 'Ниже полоса', pl_ai_now: 'Перевод ИИ сейчас', pl_ai_wait: 'Готовлю перевод ИИ…', pl_ai_none: 'Перевод ИИ для этого видео недоступен: нет исходных субтитров для перевода, а звук прочитать не удалось. Найдите субтитры и попробуйте снова.', pl_ai_find: 'Ищу исходные субтитры…', pl_ai_listen: 'Нет субтитров - слушаю звук…', pl_ai_tr: 'Перевожу · %s · %s/%s строк · запас %s', pl_ai_srv: 'Сервер ИИ: %s%', pl_ai_quota: 'Жду квоту %s · %s с', pl_ai_fb: '%s недоступен - продолжаю через %s', pl_ai_cached: 'Сохранённый перевод ИИ', pl_tm_src: 'Память переводов', pl_ai_done: 'Перевод ИИ готов', pl_ai_fail: 'Перевод ИИ не удался: %s', pl_ai_back: 'Возврат к прежним субтитрам',
      pl_keep: 'Смотреть дальше', pl_retry: 'Повторить', pl_next_link: 'Следующая ссылка', pl_next_try: 'Ссылка не сработала, пробуем следующую...',
      pl_er_cors: 'сервер файла не разрешает встроенному плееру читать его', pl_er_net: 'встроенный плеер не смог прочитать файл (соединение или сервер)', pl_er_timeout: 'встроенный плеер не успел запуститься (устройство может быть слишком медленным для этого файла)', pl_er_decode: 'встроенный плеер не может декодировать этот файл на этом устройстве', pl_er_start: 'встроенный плеер не смог запуститься', pl_st_find: 'Ищем ссылку…', pl_cant_here: 'Это устройство не может воспроизвести этот файл', pl_st_again: 'Сервер не ответил, подключаемся к той же ссылке ещё раз…', pl_next_go: 'переходим к следующей ссылке…', pl_st_conn: 'Подключение к %s…', pl_st_load: 'Загрузка начала · %s МБ', pl_st_engine: 'Готовим встроенный плеер…', pl_st_alt: 'Ссылка медленная, готовим замену (%s/%s)', pl_st_low: 'Начинаем с %s', pl_st_wait: 'Ещё чуть-чуть… %s с', pl_st_heavy: 'Ссылка тяжела для вашего соединения – загрузка продолжается', pl_st_stuck: 'Ссылка не отвечает – продолжаем пытаться',
      pl_switch: 'Переход к следующей ссылке (%s/%s)', pl_ph: 'Ссылка привела к видео-заглушке дополнения, а не к фильму.',
      pl_elsewhere: 'Открыть в другом плеере', pl_copy: 'Скопировать ссылку', pl_copied: 'Ссылка скопирована', pl_copy_manual: 'Выделите и скопируйте ссылку:',
      pl_vlc: 'Открыть в VLC', pl_kodi: 'Открыть в Kodi', pl_m3u: 'Файл плейлиста (.m3u)', pl_share: 'Поделиться с приложением',
      pl_kodi_how: 'В Kodi: скопируйте ссылку и вставьте её в «Play URL» веб-интерфейса Kodi или отправьте в приложение Kore / Yatse. Фильм из каталога продолжится в BN Stream на Kodi с того же места (точка продолжения синхронизируется).',
      pl_vlc_how: 'Если VLC не открылся: скопируйте ссылку и выберите в VLC «Открыть URL», либо откройте файл плейлиста.',
      pl_tg_open: 'Открыть в Telegram', pl_tg_dl: 'Скачать и смотреть здесь', pl_reload: 'Перезагрузить страницу', pl_tg_save: 'Сохранить на устройство', pl_tg_progress: 'Скачиваем из Telegram... %s%', pl_tg_big: 'Файл слишком большой для скачивания здесь (%s).',
      pl_tg_saved: 'Файл сохранён. Откройте его в VLC или Kodi.', pl_tg_login: 'Подключить Telegram', pl_subs_inside_no: 'В файле, вероятно, есть встроенные субтитры на иврите, но браузер не умеет показывать субтитры внутри MKV. Выберите субтитры из сети или откройте файл в другом плеере (настройки воспроизведения).', pl_speed: 'Скорость', pl_normal: 'Обычная', pl_quality: 'Качество', pl_auto: 'Авто', pl_q_by_site: 'YouTube выбирает качество по скорости сети', pl_fit: 'Изображение', pl_fit_contain: 'Весь кадр',
      pl_fit_cover: 'Заполнить экран', pl_autonext: 'Включать следующую серию автоматически', pl_track: 'Дорожка %s',
      pl_audio_none: 'Браузер не показывает звуковые дорожки этого файла. Чтобы выбрать язык, откройте его в другом плеере.', pl_audio_one: 'В этом файле одна звуковая дорожка.',
      pl_subs_off: 'Без субтитров', pl_subs_find: 'Искать снова', pl_subs_searching: 'Ищем субтитры...', pl_subs_none: 'Субтитры не найдены', pl_subs_file: 'Из файла на устройстве',
      pl_subs_inside: 'Внутри файла', pl_subs_online: 'Найдено в сети', pl_subs_given: 'Вместе с видео', pl_offset: 'Синхронизация', pl_offset_val: '%s с', pl_reset: 'Сброс', pl_autosync: 'Автосинхронизация %s с', pl_autosync_fps: 'дрейф частоты кадров исправлен', pl_sub_fixed: 'Субтитры проверены: исправлено строк - %s', pl_fit_ok: 'Субтитры сверены с видео и подходят: %s', pl_fit_no: 'Эти субтитры не от этого видео: %s', pl_fit_next: 'Субтитры не подошли, заменены на: %s', pl_fit_none: 'Найденные субтитры не подходят, ИИ готовит новые', pl_fit_doubt: 'Возможно, субтитры не подходят к видео', pl_fit_fix: 'ИИ исправляет строки во время просмотра', pl_sync_seek: 'Синхронизация проверена заново на новом месте',
      pl_look: 'Вид', pl_subs_settings: 'Настройки субтитров, ключи и аккаунты', pl_subs_loading: 'Загружаем субтитры...', pl_subs_failed: 'Не удалось загрузить: %s',
      pl_sync_now: 'Подогнать под речь', pl_sync_listen: 'Слушаем речь и подгоняем субтитры…', pl_sync_ok: 'Субтитры совпадают с речью', pl_sync_unsure: 'Точного совпадения нет; можно выбрать фразу, которая звучит сейчас', pl_sync_tap: 'Выберите фразу, которая звучит сейчас', pl_sync_noline: 'Рядом нет строк субтитров', pl_subs_on: 'Субтитры: %s', pl_subs_need_id: 'Для автопоиска нужен фильм из каталога.', pl_next_in: 'Следующая серия через %s с', pl_next_now: 'Включить сейчас', pl_cancel: 'Отмена',
      pl_ended: 'Конец', pl_replay: 'Смотреть снова', pl_close: 'Закрыть', pl_menu_back: 'Назад в меню', pl_earlier: 'Раньше', pl_later: 'Позже',
      pl_keys: 'Клавиши: Пробел / K пуск / пауза · ← → или J L 10 с · ↑ ↓ громкость · 0–9 переход (0–90 %) · F полный экран · M звук · C субтитры · S меню субтитров · A звуковая дорожка · G H сдвиг субтитров · < > скорость · N далее · P картинка в картинке · T перевод ИИ · Esc назад'},
  });
  // V7.0: the AI button, the AI panel, the language window and the pre-roll card
  TN.i18n.add({
    he: {pl_ai_btn: 'AI', pl_ai_title: 'תרגום AI', pl_ai_onoff: 'תרגום AI פעיל', pl_ai_lang: 'שפה', pl_ai_auto: 'זיהוי אוטומטי', pl_ai_auto_is: 'זוהתה: %s',
      pl_ai_pair: '%s ← %s', pl_ai_search: 'חיפוש שפה', pl_ai_freq: 'נפוצות', pl_ai_all: 'כל השפות', pl_ai_src: 'שפת המקור', pl_ai_dst: 'לתרגם אל',
      pl_ai_draft: 'טיוטה', pl_ai_refined: 'משופר', pl_ai_pct: '%s% תורגם', pl_ai_catchup: 'תרגום מדביק…', pl_ai_model: 'עובד עכשיו: %s', pl_ai_preset: 'רמה',
      pl_ai_fast: 'מהיר', pl_ai_bal: 'מאוזן', pl_ai_best: 'מיטבי', pl_ai_keys: 'מפתחות API', pl_ai_keys_none: 'הוספת מפתחות נוספים זמינה בהגדרות ← תרגום AI.',
      pl_ai_log: 'יומן תיקונים', pl_ai_log_none: 'הכול תקין', pl_ai_log_empty: 'אין עדיין רישומים', pl_ai_addkey: 'הוספת מפתח', pl_ai_retry: 'נסו שוב', pl_ai_playnow: 'נגן עכשיו', pl_ai_noai: 'בלי AI', pl_ai_prep: 'מכין תרגום AI',
      pl_ai_lib: '%s% מהספרייה', pl_ai_secs: 'מתחיל בעוד %s שנ׳', pl_ai_state_prep: 'מכין', pl_ai_state_on: 'פעיל', pl_ai_state_ref: 'משפר', pl_ai_state_err: 'תקלה',
      pl_ai_state_off: 'כבוי', pl_ai_on_now: 'תרגום AI הופעל', pl_ai_off_now: 'תרגום AI כובה', pl_ai_from: 'ממשיך מהמיקום הנוכחי'},
    en: {pl_ai_btn: 'AI', pl_ai_title: 'AI translation', pl_ai_onoff: 'AI translation on', pl_ai_lang: 'Language', pl_ai_auto: 'Auto-detect', pl_ai_auto_is: 'Detected: %s',
      pl_ai_pair: '%s → %s', pl_ai_search: 'Search languages', pl_ai_freq: 'Frequent', pl_ai_all: 'All languages', pl_ai_src: 'Source language', pl_ai_dst: 'Translate to',
      pl_ai_draft: 'Draft', pl_ai_refined: 'Refined', pl_ai_pct: '%s% translated', pl_ai_catchup: 'Translation catching up…', pl_ai_model: 'Working now: %s', pl_ai_preset: 'Level',
      pl_ai_fast: 'Fast', pl_ai_bal: 'Balanced', pl_ai_best: 'Best', pl_ai_keys: 'API keys', pl_ai_keys_none: 'Extra keys can be added in Settings → AI translation.',
      pl_ai_log: 'Recovery log', pl_ai_log_none: 'All good', pl_ai_log_empty: 'Nothing logged yet', pl_ai_addkey: 'Add a key', pl_ai_retry: 'Try again', pl_ai_playnow: 'Play now', pl_ai_noai: 'Without AI', pl_ai_prep: 'Preparing AI translation',
      pl_ai_lib: '%s% from the library', pl_ai_secs: 'Starts in %s s', pl_ai_state_prep: 'Preparing', pl_ai_state_on: 'On', pl_ai_state_ref: 'Refining', pl_ai_state_err: 'Problem',
      pl_ai_state_off: 'Off', pl_ai_on_now: 'AI translation on', pl_ai_off_now: 'AI translation off', pl_ai_from: 'Continuing from the current position'},
    ru: {pl_ai_btn: 'ИИ', pl_ai_title: 'Перевод ИИ', pl_ai_onoff: 'Перевод ИИ включён', pl_ai_lang: 'Язык', pl_ai_auto: 'Автоопределение', pl_ai_auto_is: 'Определён: %s',
      pl_ai_pair: '%s → %s', pl_ai_search: 'Поиск языка', pl_ai_freq: 'Частые', pl_ai_all: 'Все языки', pl_ai_src: 'Язык оригинала', pl_ai_dst: 'Переводить на',
      pl_ai_draft: 'Черновик', pl_ai_refined: 'Улучшен', pl_ai_pct: 'Переведено %s%', pl_ai_catchup: 'Перевод догоняет…', pl_ai_model: 'Сейчас работает: %s', pl_ai_preset: 'Уровень',
      pl_ai_fast: 'Быстро', pl_ai_bal: 'Баланс', pl_ai_best: 'Лучше всего', pl_ai_keys: 'Ключи API', pl_ai_keys_none: 'Дополнительные ключи можно добавить в Настройки → Перевод ИИ.',
      pl_ai_log: 'Журнал восстановлений', pl_ai_log_none: 'Всё в порядке', pl_ai_log_empty: 'Записей пока нет', pl_ai_addkey: 'Добавить ключ', pl_ai_retry: 'Повторить', pl_ai_playnow: 'Смотреть сейчас', pl_ai_noai: 'Без ИИ', pl_ai_prep: 'Готовлю перевод ИИ',
      pl_ai_lib: '%s% из библиотеки', pl_ai_secs: 'Старт через %s с', pl_ai_state_prep: 'Готовлю', pl_ai_state_on: 'Включён', pl_ai_state_ref: 'Улучшаю', pl_ai_state_err: 'Сбой',
      pl_ai_state_off: 'Выключен', pl_ai_on_now: 'Перевод ИИ включён', pl_ai_off_now: 'Перевод ИИ выключен', pl_ai_from: 'Продолжаю с текущего места'},
  });
  // 11.6.0: the pre-roll countdown: the unit under the number, "almost ready", a new estimate, the whole-video wait
  TN.i18n.add({
    he: {pl_ai_u_sec: 'שניות', pl_ai_u_min: 'דקות', pl_ai_left: 'מתחיל בעוד %s', pl_ai_almost: 'כמעט מוכן…', pl_ai_reest: 'מעדכן הערכה…',
      pl_ai_whole: 'הסרטון יתחיל לבד כשהכתוביות מוכנות עד הסוף', pl_ai_stuck: 'התרגום נעצר: %s'},
    en: {pl_ai_u_sec: 'sec', pl_ai_u_min: 'min', pl_ai_left: 'Starts in %s', pl_ai_almost: 'Almost ready…', pl_ai_reest: 'Updating the estimate…',
      pl_ai_whole: 'The video starts by itself once the subtitles are ready to the end', pl_ai_stuck: 'Translation stopped: %s'},
    ru: {pl_ai_u_sec: 'сек', pl_ai_u_min: 'мин', pl_ai_left: 'Старт через %s', pl_ai_almost: 'Почти готово…', pl_ai_reest: 'Уточняю оценку…',
      pl_ai_whole: 'Видео запустится само, когда субтитры будут готовы до конца', pl_ai_stuck: 'Перевод остановился: %s'},
  });
  // 6.7.5: engines, formats, the official embedded players (YouTube / Dailymotion), start timing
  TN.i18n.add({
    he: {pl_fmt_engine: 'מפעיל נגן תאימות (%s)…', pl_fmt_unsupported: 'סוג הקובץ הזה (%s) לא מתנגן בדפדפן. נסו קישור אחר.',
      pl_fmt_nocors: 'השרת של הקישור לא מאפשר את נגן התאימות. נסו קישור אחר.', pl_fmt_heavy: 'הקובץ כבד מדי למכשיר הזה (%s). בחרו איכות נמוכה יותר.',
      pl_dbg_title: 'זמני פתיחה',
      pl_embed_load: 'טוען את הנגן של %s…',
      pl_embed_fail: 'הנגן של %s לא נטען או שהסרטון לא זמין להטמעה. בדקו את החיבור ונסו שוב.',
      pl_noads: 'אין ל-%s זרם בלי פרסומות - עוברים לקישור הבא', pl_noads_card: 'לסרטון הזה ב-%s אין כאן זרם בלי פרסומות. אפשר לבחור קישור אחר, או לנגן אותו בנגן של %s - עם פרסומות.', pl_with_ads: 'נגן עם פרסומות (נגן %s)', pl_dm_app_old: 'האפליקציה ישנה מדי כדי לנגן את %s בלי פרסומות. עדכנו את האפליקציה לגרסה החדשה, או נגנו עם פרסומות.',
      pl_embed_tap: 'הקישו על הסרטון כדי להתחיל',
      pl_embed_basic: 'הסרטון מתנגן עם הכפתורים של %s עצמו; הכפתורים, ההמשך מאותה נקודה והכתוביות שלנו לא זמינים בסרטון הזה.',
      pl_speed_no: 'הנגן של %s לא מאפשר לשנות את המהירות הזו',
      pl_ai_embed: 'אין לסרטון הזה כתוביות לתרגם מהן, ואת הקול של סרטון %s אי אפשר לקרוא מתוך הדף. תרגום AI לא זמין לסרטון הזה.',
      pl_cc_none: 'לסרטון הזה אין כתוביות משלו.', pl_cc_own: 'הכתוביות של %s (בשפה שלך, גם בתרגום אוטומטי)'},
    en: {pl_fmt_engine: 'Starting the compatibility player (%s)…', pl_fmt_unsupported: 'This file type (%s) cannot play in the browser. Try another link.',
      pl_fmt_nocors: 'This link\'s server does not allow the compatibility player. Try another link.', pl_fmt_heavy: 'This file is too heavy for this device (%s). Pick a lower quality.',
      pl_dbg_title: 'Start timing',
      pl_embed_load: 'Loading the %s player…',
      pl_embed_fail: 'The %s player did not load, or the video cannot be embedded. Check the connection and try again.',
      pl_noads: 'No ad-free stream on %s - moving to the next link', pl_noads_card: 'This %s video has no ad-free stream here. Choose another link, or play it in the %s player - with ads.', pl_with_ads: 'Play with ads (%s player)', pl_dm_app_old: 'This app is too old to play %s with no ads. Update the app to the new version, or play it with ads.',
      pl_embed_tap: 'Tap the video to start',
      pl_embed_basic: 'This video plays with the buttons of %s itself; our buttons, resume point and subtitles are not available for it.',
      pl_speed_no: 'The %s player does not allow this speed',
      pl_ai_embed: 'This video has no captions to translate from, and the sound of a %s video cannot be read from the page. AI translation is not available for this video.',
      pl_cc_none: 'This video has no captions of its own.', pl_cc_own: 'The captions of %s (in your language, auto-translated when needed)'},
    ru: {pl_fmt_engine: 'Запуск плеера совместимости (%s)…', pl_fmt_unsupported: 'Этот формат (%s) не воспроизводится в браузере. Попробуйте другую ссылку.',
      pl_fmt_nocors: 'Сервер этой ссылки не разрешает плеер совместимости. Попробуйте другую ссылку.', pl_fmt_heavy: 'Файл слишком тяжёлый для этого устройства (%s). Выберите качество ниже.',
      pl_dbg_title: 'Время запуска',
      pl_embed_load: 'Загружается плеер %s…',
      pl_embed_fail: 'Плеер %s не загрузился, или видео нельзя встроить. Проверьте соединение и попробуйте снова.',
      pl_noads: 'Нет потока %s без рекламы - переходим к следующей ссылке', pl_noads_card: 'У этого видео %s здесь нет потока без рекламы. Выберите другую ссылку или включите его в плеере %s - с рекламой.', pl_with_ads: 'Смотреть с рекламой (плеер %s)', pl_dm_app_old: 'Приложение слишком старое, чтобы смотреть %s без рекламы. Обновите приложение или смотрите с рекламой.',
      pl_embed_tap: 'Нажмите на видео, чтобы начать',
      pl_embed_basic: 'Это видео идёт с кнопками самого %s; наши кнопки, продолжение с того же места и субтитры для него недоступны.',
      pl_speed_no: 'Плеер %s не позволяет такую скорость',
      pl_ai_embed: 'У этого видео нет субтитров для перевода, а звук видео %s нельзя прочитать со страницы. Перевод ИИ для этого видео недоступен.',
      pl_cc_none: 'У этого видео нет собственных субтитров.', pl_cc_own: 'Субтитры %s (на вашем языке, при необходимости с автопереводом)'},
  });
  const t = TN.t, esc = TN.esc;
  const RES = 'player_resume';
  // 6.7.5: start timing (web/perf.js, self.TNPerf): a missing module costs nothing
  // perfId: the id of the start this player belongs to (o.perf); a mark or an end of an older player never lands on
  // the record of a newer start
  let perfId = '';
  const perfMark = (stage, x) => {
    try {
      const P = G.TNPerf;
      if (!P || !P.mark) return;
      const extra = {};
      if (x != null && x !== '') extra.x = String(x);
      if (perfId) extra.id = perfId;
      P.mark(stage, extra);
    } catch (e) { /* timing never breaks playing */ }
  };
  const perfEnd = (how, id) => {
    try {
      const P = G.TNPerf;
      if (!P || !P.end || !id) return;
      const c = P.current ? P.current() : null;
      if (c && c.id === id) P.end(how);
    } catch (e) { /* the same */ }
  };
  const ORIGIN = (() => { try { return new URL(location.href).origin; } catch (e) { return ''; } })();
  const doc = document, html = doc.documentElement;
  const isTv = () => html.classList.contains('tv') || html.getAttribute('data-shell') === 'tv';
  const isPhone = () => html.getAttribute('data-shell') === 'phone' || html.classList.contains('phone') ||
    (Math.min(G.innerWidth, G.innerHeight) < 520 && G.matchMedia && G.matchMedia('(pointer:coarse)').matches);
  const UA = navigator.userAgent || '';
  const isIphone = /iPhone|iPod/.test(UA);
  const natFill = () => { try { const n = G.TeleNovaNative; return n && (n.platform === 'ios' || n.platform === 'mac') && typeof n.fill === 'function' ? n : null; } catch (e) { return null; } };

  // V10 FORMS: a film that was cut into several videos (o.tg.sequence = [{chat, id, dur}]), played in order. The place
  // is kept as one film -> {list, i: the part that plays, before: seconds in front of it, total}
  function seqOf(o) {
    const list = o && o.tg && o.tg.sequence;
    if (!list || list.length < 2) return null;
    const i = o.tg.part || 0, sum = (n) => list.slice(0, n).reduce((a, x) => a + (x.dur || 0), 0);
    return {list, i, before: sum(i), total: sum(list.length), known: list.every((x) => x.dur > 0)};
  }
  function saveResume(key, pos, dur, o) {
    if (!key || !(pos >= 0)) return;
    { const q = seqOf(o || (session && session.key === key && session.o)); if (q) { pos += q.before; dur = q.total; if (!q.known) return; } }
    TN.put(RES, nextResume(TN.get(RES, {}) || {}, key, pos, dur, Date.now()));
  }
  const resumeOf = (key) => resumePoint(TN.get(RES, {}) || {}, key);
  const watched = (key) => isWatched(TN.get(RES, {}) || {}, key);
  // 11.6.0: Continue watching (web/marks.js, self.TNMarks): the player tells it start / playing / play / pause / ended /
  // close / mark of a video with a key (never live). Optional: a missing module or an error never touches playing.
  function markEv(s, ev) {
    try {
      const M = G.TNMarks;
      if (!M || typeof M.event !== 'function' || !s || !s.key || s.live || typeof s.markInfo !== 'function') return null;
      const info = s.markInfo();
      // 11.14.0 (owner: "the moment playback stopped is always the strongest"): the start is told this browser's resume
      // point; when it was saved after the mark's last stop, marks.js gives no lock and the resume point below wins
      if (ev === 'start' && info) info.resume = resumeOf(s.key);
      return M.event(ev, info, s.markInfo);
    } catch (e) { return null; }
  }
  const sizeText = (b) => (b >= 1073741824 ? (b / 1073741824).toFixed(1) + ' GB' : Math.max(1, Math.round(b / 1048576)) + ' MB');

  // ------------------------------------------------------------ look
  const ICON = {
    play: 'M8 5v14l11-7z', pause: 'M6 5h4v14H6zM14 5h4v14h-4z',
    rew: 'M12 5V1L7 6l5 5V7a6 6 0 1 1-6 6H4a8 8 0 1 0 8-8z', fwd: 'M12 5V1l5 5-5 5V7a6 6 0 1 0 6 6h2a8 8 0 1 1-8-8z',
    next: 'M6 18l8.5-6L6 6v12zM16 6v12h2V6h-2z',
    vol: 'M3 9v6h4l5 5V4L7 9H3zm13.5 3a4.5 4.5 0 0 0-2.5-4v8a4.5 4.5 0 0 0 2.5-4z',
    mute: 'M3 9v6h4l5 5V4L7 9H3zm12 .4L16.4 8l2.1 2.1L20.6 8 22 9.4l-2.1 2.1 2.1 2.1-1.4 1.4-2.1-2.1-2.1 2.1-1.4-1.4 2.1-2.1z',
    subs: 'M4 5h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zm1 6v2h6v-2H5zm8 0v2h6v-2h-6zm-8 4v2h10v-2H5zm12 0v2h2v-2h-2z',
    audio: 'M12 3a9 9 0 0 0-9 9v6a2 2 0 0 0 2 2h3v-7H5v-1a7 7 0 0 1 14 0v1h-3v7h3a2 2 0 0 0 2-2v-6a9 9 0 0 0-9-9z',
    gear: 'M19.14 12.94a7.07 7.07 0 0 0 0-1.88l2.03-1.58a.5.5 0 0 0 .12-.64l-1.92-3.32a.5.5 0 0 0-.6-.22l-2.39.96a7 7 0 0 0-1.62-.94l-.36-2.54A.5.5 0 0 0 13.9 2h-3.84a.5.5 0 0 0-.5.42l-.36 2.54a7 7 0 0 0-1.62.94l-2.39-.96a.5.5 0 0 0-.6.22L2.67 8.48a.5.5 0 0 0 .12.64l2.03 1.58a7.07 7.07 0 0 0 0 1.88l-2.03 1.58a.5.5 0 0 0-.12.64l1.92 3.32a.5.5 0 0 0 .6.22l2.39-.96a7 7 0 0 0 1.62.94l.36 2.54a.5.5 0 0 0 .5.42h3.84a.5.5 0 0 0 .5-.42l.36-2.54a7 7 0 0 0 1.62-.94l2.39.96a.5.5 0 0 0 .6-.22l1.92-3.32a.5.5 0 0 0-.12-.64zM12 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7z',
    pip: 'M3 5h18v14H3V5zm2 2v10h14V7H5zm7 4h6v5h-6v-5z',
    full: 'M4 4h6v2H6v4H4V4zm10 0h6v6h-2V6h-4V4zM4 14h2v4h4v2H4v-6zm14 0h2v6h-6v-2h4v-4z',
    unfull: 'M8 4h2v6H4V8h4V4zm6 0h2v4h4v2h-6V4zM4 14h6v6H8v-4H4v-2zm10 0h6v2h-4v4h-2v-6z',
    back: 'M20 11H7.8l5.6-5.6L12 4l-8 8 8 8 1.4-1.4L7.8 13H20v-2z',
    cast: 'M3 18v3h3a3 3 0 0 0-3-3zm0-4v2a5 5 0 0 1 5 5h2a7 7 0 0 0-7-7zm0-4v2a9 9 0 0 1 9 9h2A11 11 0 0 0 3 10zm18-7H3a2 2 0 0 0-2 2v3h2V5h18v14h-7v2h7a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2z',
    list: 'M3.9 12a3.1 3.1 0 0 1 3.1-3.1h4V7H7a5 5 0 0 0 0 10h4v-1.9H7A3.1 3.1 0 0 1 3.9 12zM8 13h8v-2H8v2zm9-6h-4v1.9h4a3.1 3.1 0 0 1 0 6.2h-4V17h4a5 5 0 0 0 0-10z',
    // V7.0: the AI button (a spark: two stars)
    ai: 'M10 2l1.9 5.6L17.5 9.5l-5.6 1.9L10 17l-1.9-5.6L2.5 9.5l5.6-1.9zM18 13l.95 2.55L21.5 16.5l-2.55.95L18 20l-.95-2.55L14.5 16.5l2.55-.95z',
    // 11.6.0: the Mark button (Continue watching, web/marks.js): a bookmark
    mark: 'M7 3h10a2 2 0 0 1 2 2v16l-7-3.5L5 21V5a2 2 0 0 1 2-2z',
    // V12: a TV channel: the previous / next one, the list of channels, the programme guide, a favourite
    prev: 'M18 18l-8.5-6L18 6v12zM8 6v12H6V6h2z', chans: 'M3 5h18v11H3V5zm2 2v7h14V7H5zm3 11h8v2H8v-2z',
    guide: 'M7 2v2H5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2h-2V2h-2v2H9V2H7zm-2 8h14v9H5v-9zm2 2v2h5v-2H7zm0 3v2h9v-2H7z',
    heart: 'M12 20.5l-1.3-1.2C5.9 15 3 12.3 3 8.9 3 6.2 5.1 4 7.8 4c1.6 0 3.1.7 4.2 1.9C13.1 4.7 14.6 4 16.2 4 18.9 4 21 6.2 21 8.9c0 3.4-2.9 6.1-7.7 10.4L12 20.5zm-4.2-14.5C6.2 6 5 7.3 5 8.9c0 2.4 2.500 4.700 7 8.900 4.500-4.200 7-6.500 7-8.900C19 7.300 17.800 6 16.200 6c-1.300 0-2.500.8-3.100 2h-2.200C10.300 6.800 9.100 6 7.800 6z',
    hearton: 'M12 20.5l-1.3-1.2C5.9 15 3 12.3 3 8.9 3 6.2 5.1 4 7.8 4c1.6 0 3.1.7 4.2 1.9C13.1 4.7 14.6 4 16.2 4 18.9 4 21 6.2 21 8.9c0 3.4-2.9 6.1-7.7 10.4L12 20.5z',
  };
  // 6.5.1: swap only the icon of a button, its label stays
  const setIco = (b, n, lbl) => {
    const w = doc.createElement('span'); w.innerHTML = ico(n);
    const old = b.querySelector('svg');
    if (old) old.replaceWith(w.firstChild); else b.prepend(w.firstChild);
    const l = lbl != null && b.querySelector('.pl-lbl'); if (l) l.textContent = lbl;
  };
  const ico = (n) => `<svg class="pl-ico" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="${ICON[n]}"/>` +
    (n === 'rew' || n === 'fwd' ? '<text x="12" y="16.4" text-anchor="middle" font-size="6.5" font-weight="700" font-family="Arial,sans-serif">10</text>' : '') + '</svg>';
  // 6.6: every control style lives in web/player.css (index.html links it after style.css); a page that did not link
  // it (a test fixture, an index.html cached before 6.6) gets the link here, next to player.js
  const CSS_URL = (() => { try { return new URL('player.css', (doc.currentScript && doc.currentScript.src) || location.href).href; } catch (e) { return 'player.css'; } })();
  function style() {
    if (doc.getElementById('pl-style')) return;
    const has = [...doc.querySelectorAll('link[rel="stylesheet"]')].some((l) => (l.getAttribute('href') || '').split('?')[0].split('/').pop() === 'player.css');
    if (has) return;
    const s = doc.createElement('link');
    s.id = 'pl-style'; s.rel = 'stylesheet'; s.href = CSS_URL;
    doc.head.append(s);
  }
  function el(tag, cls, text) { const e = doc.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  // text: a short visible label under the icon (tool buttons); transport buttons have none
  function btn(cls, icon, label, on, text) {
    const b = el('button', 'pl-btn ' + cls);
    b.type = 'button';
    b.innerHTML = (icon ? ico(icon) : '') + (text ? `<span class="pl-lbl">${esc(text)}</span>` : '');
    b.setAttribute('aria-label', label); b.title = label;
    b.addEventListener('click', (e) => { e.stopPropagation(); on(e); });
    return b;
  }

  // ------------------------------------------------------------ one session at a time
  let session = null, seq = 0, popping = 0, popWait = [];
  const ourState = (s) => !!(s && history.state && history.state.tnPlayer === s.id);
  G.addEventListener('popstate', () => {
    if (popping > 0) { popping--; const w = popWait; popWait = []; w.forEach((f) => f()); return; }
    const s = session;
    if (!s || ourState(s)) return;
    // the browser's / phone's Back while the player is open: first the menu, then the player
    if (s.panelOpen && s.panelOpen()) { s.closePanel(); try { history.pushState({tnPlayer: s.id}, ''); } catch (e) { /* no history */ } return; }
    end(true);
  });
  // 7.0.2 fix: the network scheduler / TN.every({whilePlaying}) learn the play state (MODULES.md: player.js calls it)
  function netPlay(st) { try { if (TN.net && typeof TN.net.setPlaying === 'function') TN.net.setPlaying(st); } catch (e) { /* no scheduler */ } }
  // closes the player. keepState: the history entry of the player is not taken back (the caller reuses or already left it)
  function end(keepState) {
    const s = session;
    if (!s) return false;
    session = null;
    netPlay('closed');
    const mine = ourState(s);
    try { if (s.v && s.v.duration && isFinite(s.v.duration) && !s.live) saveResume(s.key, s.pos(), s.v.duration, s.o); } catch (e) { /* no position */ }
    markEv(s, 'close');                               // 11.6.0: a viewing stop, or the end (Continue watching)
    (s.cleanup || []).slice().reverse().forEach((f) => { try { f(); } catch (e) { /* the rest still runs */ } });
    try { if (s.hls) s.hls.destroy(); } catch (e) { /* gone */ }
    try { s.v.pause(); s.v.removeAttribute('src'); s.v.load(); } catch (e) { /* gone */ }
    try { const fe = doc.fullscreenElement || doc.webkitFullscreenElement; if (fe && s.root.contains(fe) || fe === s.root) (doc.exitFullscreen || doc.webkitExitFullscreen).call(doc); } catch (e) { /* not full screen */ }
    try { s.root.remove(); } catch (e) { /* gone */ }
    try { if (s.opener && doc.body.contains(s.opener)) s.opener.focus({preventScroll: true}); } catch (e) { /* no opener */ }
    if (mine && !keepState) { popping++; G.TNOwnBack = Date.now(); try { history.back(); } catch (e) { popping--; } }
    return mine;
  }
  // close, and run fn once the history entry of the player is really gone (a sheet opened by fn may add its own)
  function leave(fn) {
    const had = end(false);
    if (!fn) return;
    if (!had || !popping) { fn(); return; }
    let done = false;
    const go = () => { if (!done) { done = true; fn(); } };
    popWait.push(go);
    setTimeout(go, 400);
  }
  if (TN.on) TN.on('route', (ctx) => { if (session && !(ctx && ctx.keep)) end(true); });

  // 6.5.1: hls.js comes from the shell's one shared loader (app.js ensureHls: pinned address + hash, never rejects)
  async function ensureHls() {
    if (G.Hls) return G.Hls;
    try { if (TN.ensureHls) await TN.ensureHls(); } catch (e) { /* native HLS, where there is one */ }
    return G.Hls || null;
  }

  // ------------------------------------------------------------ open
  // 9.4.8: a Jellyfin / Emby / Plex link comes back from history / resume without its key (it is never stored): the
  // key is added here, at play time, from My sources' sealed token store (by the row's msrc, else by the server address)
  async function msKey(o) {
    const u = String(o.url || '');
    if (!/\/(Videos|Audio)\/[^/?#]+\/stream|\/library\/parts\//i.test(u) || /[?&](api_key|X-Plex-Token)=/i.test(u)) return o;
    try {
      const M = TN.provider ? await TN.provider('mysrc') : null;
      if (!M || typeof M.playUrl !== 'function') return o;
      let ms = o.msrc && o.msrc.sid ? o.msrc : null;
      if (!ms && typeof M.list === 'function') {
        const low = u.toLowerCase();
        const src = ((await M.list()) || []).find((x) => x && /^(jellyfin|emby|plex)$/.test(x.type) && x.url && low.indexOf(String(x.url).replace(/\/+$/, '').toLowerCase() + '/') === 0);
        if (src) ms = {sid: src.id, t: src.type === 'plex' ? 'plex' : 'emby'};
      }
      return ms ? Object.assign({}, o, {url: M.playUrl({url: u, msrc: ms})}) : o;
    } catch (e) { return o; }
  }
  async function open(o) {
    o = o || {};
    if (o.url && /\/(Videos|Audio)\/[^/?#]+\/stream|\/library\/parts\//i.test(String(o.url))) o = await msKey(o);   // (no await otherwise)
    const reuse = end(true);
    perfId = typeof o.perf === 'string' ? o.perf : '';
    perfMark('module');
    style();
    try { if (TN.stopRadio) TN.stopRadio(); } catch (e) { /* no radio */ }
    const id = ++seq, tv = isTv();
    const root = el('div', 'pl-root');
    root.id = 'pl-root'; root.tabIndex = -1;
    root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true'); root.setAttribute('aria-label', o.title || 'Player');
    root.dir = TN.rtl() ? 'rtl' : 'ltr';
    const v = el('video', 'pl-video');
    v.playsInline = true; v.setAttribute('playsinline', ''); v.setAttribute('webkit-playsinline', ''); v.setAttribute('x-webkit-airplay', 'allow');
    v.preload = 'auto';
    const poster = o.poster ? TN.httpsOnly(o.poster) : '';
    if (poster) v.poster = poster;
    const tap = el('div', 'pl-tap'), spin = el('div', 'pl-spin'), flashEl = el('div', 'pl-flash');
    // 6.7.5: an embedded player sits where the picture is, under the tap layer (our controls get every press); the
    // subtitles of subs.js are drawn over it by a clock
    const embedBox = el('div', 'pl-embed'), cuesEl = el('div', 'pl-cues');
    embedBox.hidden = true; cuesEl.hidden = true; cuesEl.setAttribute('aria-live', 'off');
    flashEl.setAttribute('aria-hidden', 'true');
    const big = el('button', 'pl-big'); big.type = 'button'; big.innerHTML = ico('play'); big.setAttribute('aria-label', t('pl_play')); big.hidden = true;
    const bigTxt = el('div', 'pl-bigtxt', t('pl_tap')); bigTxt.hidden = true;
    const top = el('div', 'pl-top'), bottom = el('div', 'pl-bottom'), card = el('div', 'pl-card'), panel = el('div', 'pl-panel');
    card.hidden = true; panel.hidden = true; card.setAttribute('role', 'alertdialog'); panel.setAttribute('role', 'dialog');
    bottom.dir = 'ltr';
    const s = {id, o, root, v, key: o.resumeKey || '', live: !!o.live || !!o.chan, hls: null, cleanup: [], opener: doc.activeElement, url: '', started: false, failed: false,
      extra: (o.subs || []).slice(), found: null, subsErr: '', subsBusy: '', nextReq: null, nextOff: false, seekTo: null, seekN: 0, seekAt: 0, tgh: null, tgp: null, sniff: null,
      probe: null, verdict: null, alive: null, embed: null, linkGen: 0, atAsk: 0};
    // 7.2: a P2P stream (sources.js, TNP2P.open) leaves the engine's swarm when the player is left (TorrServer 'rem')
    if (o.p2p && typeof o.close === 'function') s.cleanup.push(() => { try { o.close(); } catch (e) { /* gone */ } });
    session = s;
    // 6.7.5: what is known about the link that plays: codec facts (s.sniff, s.verdict: they do not change) and the
    // moment it last answered (s.alive = {ok, at})
    const setProbe = (p) => {
      s.probe = p || null; s.sniff = (p && p.sniff) || null; s.verdict = (p && p.verdict) || null;
      s.alive = p && p.ok === true && p.at > 0 ? {ok: true, at: p.at} : null;
      s.noCors = false;
    };
    setProbe(o.probe);
    s.pos = () => (s.seekTo != null ? s.seekTo : v.currentTime || 0);
    const alive = () => session === s;
    const on = (target, type, fn, opt) => { target.addEventListener(type, fn, opt); s.cleanup.push(() => target.removeEventListener(type, fn, opt)); };

    let chan = o.chan || null;                        // V12: the TV channel that is open (see 'a TV channel')
    // ---------- top bar
    const backB = btn('pl-back', 'back', t('pl_back'), () => leave());
    const titles = el('div', 'pl-titles');
    const tB = el('b', '', o.title || ''); tB.dir = 'auto';
    const tS = el('span', '', o.sub || ''); tS.dir = 'auto'; tS.hidden = !o.sub;
    titles.append(tB, tS);
    const liveChip = el('button', 'pl-live', t('pl_live')); liveChip.type = 'button'; liveChip.hidden = !s.live;      // V12: behind the broadcast it takes the viewer back to it
    liveChip.addEventListener('click', (e) => { e.stopPropagation(); goLive(); });
    const favB = btn('pl-fav', 'heart', t('pl_ch_fav'), () => chFav()); favB.hidden = true;
    const clockEl = el('span', 'pl-clock'); clockEl.hidden = !tv;
    top.append(backB, titles, liveChip, favB, clockEl);
    if (tv) {
      const tick = () => { const d = new Date(); clockEl.textContent = pad2(d.getHours()) + ':' + pad2(d.getMinutes()); };
      tick(); const ti = setInterval(tick, 20000); s.cleanup.push(() => clearInterval(ti));
    }

    // ---------- bottom bar
    const status = el('div', 'pl-status'); status.setAttribute('role', 'status'); status.dir = 'auto';
    const seekRow = el('div', 'pl-seekrow'), cur = el('span', 'pl-cur', '0:00'), dur = el('span', 'pl-dur', '0:00');
    const seek = el('div', 'pl-seek'), buf = el('div', 'pl-buf'), posEl = el('div', 'pl-pos'), knob = el('div', 'pl-knob'), bubble = el('div', 'pl-bubble');
    seek.tabIndex = 0; seek.setAttribute('role', 'slider'); seek.setAttribute('aria-label', t('pl_seek')); seek.setAttribute('aria-valuemin', '0');
    bubble.hidden = true;
    seek.append(buf, posEl, knob, bubble);
    seekRow.append(cur, seek, dur);
    const row = el('div', 'pl-row');
    const playB = btn('pl-play', 'play', t('pl_play'), () => toggle());
    const rewB = btn('pl-rew', 'rew', t('pl_rew'), () => nudge(-1));
    const fwdB = btn('pl-fwd', 'fwd', t('pl_fwd'), () => nudge(1));
    const nextB = btn('pl-next', 'next', t('pl_next'), () => goNext(), t('pl_l_next')); nextB.hidden = true;
    // V12: a TV channel (o.chan): these take the place of the 10 second buttons, and the list and the guide of Links
    const chPrevB = btn('pl-chprev', 'prev', t('pl_ch_prev'), () => chStep(-1)), chNextB = btn('pl-chnext', 'next', t('pl_ch_next'), () => chStep(1));
    const chansB = btn('pl-chans', 'chans', t('pl_ch_list'), () => togglePanel('chans'), t('pl_l_chans'));
    const guideB = btn('pl-guide', 'guide', t('pl_ch_guide'), () => togglePanel('guide'), t('pl_l_guide'));
    [chPrevB, chNextB, chansB, guideB].forEach((b) => { b.hidden = true; });
    const muteB = btn('pl-mute', 'vol', t('pl_mute'), () => setMuted(!v.muted), t('pl_l_mute'));
    const vol = el('input', 'pl-vol'); vol.type = 'range'; vol.min = '0'; vol.max = '1'; vol.step = '0.05'; vol.setAttribute('aria-label', t('pl_volume'));
    const otherB = btn('pl-other', 'list', t('pl_other'), () => { if (stripOn() && !s.failed) { togglePanel('links'); return; } const b = o.back; leave(() => b()); }, t('pl_l_links')); otherB.hidden = !o.back;
    const subsB = btn('pl-subs', 'subs', t('pl_subs'), () => togglePanel('subs'), t('pl_l_subs'));
    // V7.0: one compact AI button: a tap opens the AI panel itself; a thin ring shows the progress, the colour the state
    const aiB = btn('pl-aib', 'ai', t('pl_ai_title'), () => togglePanel('ai'), t('pl_ai_btn'));
    aiB.insertAdjacentHTML('beforeend', '<svg class="pl-airing" viewBox="0 0 36 36" aria-hidden="true" focusable="false"><circle cx="18" cy="18" r="16" pathLength="100"/></svg>');
    const audioB = btn('pl-audio', 'audio', t('pl_audio'), () => togglePanel('audio'), t('pl_l_audio'));
    const gearB = btn('pl-gear', 'gear', t('pl_settings'), () => togglePanel('gear'), t('pl_l_settings'));
    const castB = btn('pl-cast', 'cast', t('pl_cast'), () => cast()); castB.hidden = true;
    const pipB = btn('pl-pip', 'pip', t('pl_pip'), () => pip());
    const fullB = btn('pl-full', 'full', t('pl_full'), () => fullscreen(), t('pl_l_full'));
    // 11.6.0 (owner's ask): Mark - this video goes to Continue watching from here (web/marks.js); left of Links. Shown once
    // the module is there, for a video with a place (a key, not live). 11.14.1: named "Continue watching" until marks.js
    // names it (a screen reader had an empty name)
    const markB = btn('pl-mark', 'mark', t('m_continue'), () => { const r = markEv(s, 'mark'); if (r && r.text) flash(r.text, 2500); else markB.hidden = !s.key || s.live; poke(); }, ' '); markB.hidden = true;
    const markShow = () => {
      const M = G.TNMarks;
      if (!alive() || !M || typeof M.label !== 'function') return;
      setIco(markB, 'mark', M.label()); markB.setAttribute('aria-label', M.title()); markB.title = M.title();
      markB.hidden = !s.key || s.live;
    };
    if (G.TNMarks) markShow(); else if (TN.load) TN.load('marks').then(markShow, () => null);
    // 6.5.1: three zones (start tools | transport | end tools); cast and PiP sit in the top bar
    const zs = el('div', 'pl-zs'), zc = el('div', 'pl-zc'), ze = el('div', 'pl-ze');
    zs.append(muteB, vol, subsB, aiB, audioB, gearB); zc.append(chPrevB, rewB, playB, fwdB, chNextB); ze.append(markB, otherB, guideB, chansB, nextB, fullB);   // 11.6.0: + Mark (LTR row: left of Links)
    row.append(zs, zc, ze);
    top.append(castB, pipB);
    const epgEl = el('div', 'pl-epg'); epgEl.hidden = true; epgEl.dir = 'auto';
    bottom.append(status, epgEl, seekRow, row);
    // V7.0: the pre-roll card in the centre (the AI prepares the first minutes; 15 s at most, then the film plays)
    const pre = el('div', 'pl-pre'); pre.hidden = true; pre.setAttribute('role', 'status'); pre.setAttribute('aria-live', 'polite');
    pre.innerHTML = '<div class="pl-prering"><svg viewBox="0 0 120 120" aria-hidden="true" focusable="false"><circle class="pl-prebg" cx="60" cy="60" r="52"/>' +
      '<circle class="pl-prepct" cx="60" cy="60" r="52" pathLength="100"/><circle class="pl-pretime" cx="60" cy="60" r="44" pathLength="100"/></svg>' +
      '<b class="pl-presec" aria-hidden="true"><span class="pl-presecn" dir="ltr"></span><small class="pl-preunit"></small></b></div><div class="pl-pretxt"><h3></h3><p class="pl-prepair"></p><div class="pl-prebar"><i></i></div>' +
      '<p class="pl-prestat"></p><p class="pl-prelib"></p><p class="pl-prewhole"></p></div><div class="pl-cbtns"></div>';   // 11.6.0: the number + its unit; the whole-video line
    pre.querySelector('h3').textContent = t('pl_ai_prep');
    ['pl-prepair', 'pl-prestat', 'pl-prelib', 'pl-prewhole'].forEach((c) => { pre.querySelector('.' + c).dir = 'auto'; });
    const preNow = el('button', 'pl-cbtn pl-pri', t('pl_ai_playnow')), preNo = el('button', 'pl-cbtn', t('pl_ai_noai'));
    preNow.type = 'button'; preNo.type = 'button';
    pre.querySelector('.pl-cbtns').append(preNow, preNo);
    pre.addEventListener('click', (e) => e.stopPropagation());
    root.append(v, embedBox, cuesEl, tap, spin, big, bigTxt, flashEl, pre, top, bottom, card, panel);
    doc.body.append(root);
    perfMark('open');
    try { if (reuse) history.replaceState({tnPlayer: id}, ''); else history.pushState({tnPlayer: id}, ''); } catch (e) { /* no history API */ }
    root.focus({preventScroll: true});

    // RD start: a status line while nothing plays yet keeps the controls on the screen (it sat in the hidden bar: only a spinner was seen)
    const v10 = doc.documentElement.getAttribute('data-ui') === 'v10';
    const say = (x) => { status.textContent = x || ''; if (x && !s.started) poke(); };
    // 6.7.3: what the AI subtitles are doing, always in sight: a chip (a dot while the controls are hidden)
    const aiChip = el('div', 'pl-aichip'), aiTxt = el('span', 'pl-aitxt');
    aiChip.hidden = true; aiChip.setAttribute('role', 'status'); aiTxt.dir = 'auto';
    const aiRetryB = el('button', 'pl-cbtn pl-airetry', t('pl_retry')), aiCloseB = el('button', 'pl-cbtn pl-aix', '×');
    aiRetryB.type = 'button'; aiCloseB.type = 'button'; aiCloseB.setAttribute('aria-label', t('pl_close')); aiRetryB.hidden = true; aiCloseB.hidden = true;
    aiRetryB.addEventListener('click', (e) => { e.stopPropagation(); aiNow(); });
    aiCloseB.addEventListener('click', (e) => { e.stopPropagation(); if (S) S.setAi(v, {phase: 'idle'}); root.focus({preventScroll: true}); });
    aiChip.append(el('span', 'pl-aidot'), aiTxt, aiRetryB, aiCloseB);
    root.append(aiChip);
    let flashT = 0;
    function flash(x, ms) { flashEl.textContent = x; flashEl.classList.add('pl-show'); clearTimeout(flashT); if (ms !== 0) flashT = setTimeout(() => flashEl.classList.remove('pl-show'), ms || Math.max(1100, Math.min(5000, String(x || '').length * 55))); }
    s.cleanup.push(() => clearTimeout(flashT));
    const canFull = !!(root.requestFullscreen || root.webkitRequestFullscreen || natFill() || isIphone);
    fullB.hidden = !canFull;
    const canPip = !!((doc.pictureInPictureEnabled && v.requestPictureInPicture) || (v.webkitSupportsPresentationMode && typeof v.webkitSetPresentationMode === 'function'));
    // 10.0.2: the Android / iOS app's own small window and "play on another screen" (TeleNovaNative.pip / .cast): shown where
    // the app offers them (the device profile says no to PiP on a TV / car) - also while the app's own player is the picture
    const natApp = () => { try { return G.TeleNovaNative || null; } catch (e) { return null; } };
    const natPip = () => { const n = natApp(), pol = n && n.device && n.device.policy; return !!(n && typeof n.pip === 'function' && !(pol && pol.pip === false)); };
    const natCast = () => { const n = natApp(); return !!(n && typeof n.cast === 'function'); };
    pipB.hidden = !(canPip || natPip());
    if (natCast()) castB.hidden = false;

    // V12: on a touch screen the transport stands in the middle of the picture: it gives way to the wait mark, the "press to
    // start" button, a card and the pre-roll
    if (G.MutationObserver) {
      const mid = () => { root.classList.toggle('pl-wait', !spin.hidden); root.classList.toggle('pl-hold', !big.hidden || !pre.hidden || (!card.hidden && !card.classList.contains('pl-nextup'))); };
      const mo = new MutationObserver(mid);
      [spin, big, pre, card].forEach((x) => mo.observe(x, {attributes: true, attributeFilter: ['hidden', 'class']}));
      s.cleanup.push(() => mo.disconnect()); mid();
    }
    // ---------- showing and hiding the controls
    let idleT = 0;
    const busy = () => v.paused || !panel.hidden || !card.hidden || s.failed || s.dragging || (!s.started && !!status.textContent);
    function poke() {
      root.classList.remove('pl-idle');
      clearTimeout(idleT);
      idleT = setTimeout(() => { if (alive() && !busy()) { const a = doc.activeElement; if (bottom.contains(a) || top.contains(a) || (!tv && a && a.tagName === 'IFRAME' && root.contains(a) && root.classList.contains('pl-embed-tap'))) root.focus({preventScroll: true}); root.classList.add('pl-idle'); } }, tv ? 5000 : 3000);
    }
    s.cleanup.push(() => clearTimeout(idleT));
    const hidden = () => root.classList.contains('pl-idle');
    // V10 U4: the browser sends a mouse move of its own after a touch, before the click: it showed the controls, so a tap
    // on the bare picture hid them again at once, or pressed the button that had just appeared under the finger
    let touchAt = 0;
    ['touchstart', 'touchend'].forEach((k) => on(root, k, () => { touchAt = Date.now(); }, {capture: true, passive: true}));
    on(root, 'mousemove', () => { if (Date.now() - touchAt > 700) poke(); }); on(root, 'focusin', poke);
    // 11.14.1: while the taps go into an embedded player (pl-embed-tap), our tap layer gets none, so once the controls hid
    // there was no way back to them (Back included). A tap inside the frame moves the focus into it: the window's blur
    // tells us, and the controls come back; when they hide again the focus returns here, so the next tap blurs again.
    on(G, 'blur', () => setTimeout(() => { if (alive() && root.classList.contains('pl-embed-tap') && doc.activeElement && doc.activeElement.tagName === 'IFRAME' && root.contains(doc.activeElement)) poke(); }, 0));
    // V10 INPUT: after a mouse click on a control the keys are the film's again (Space = pause, the arrows = seek)
    on(root, 'click', (e) => { if (e.detail > 0 && !tv) setTimeout(() => { const a = doc.activeElement; if (alive() && panel.hidden && card.hidden && a && a !== root && (top.contains(a) || row.contains(a))) root.focus({preventScroll: true}); }, 0); }, true);

    // ---------- play / pause / seek / volume
    // 6.7.5: the engine's sound is unlocked inside the tap itself (compat.js TNCompat.unlock: synchronous, safe to repeat)
    function unlock() { try { const c = G.TNCompat; if (c && typeof c.unlock === 'function') c.unlock(); } catch (e) { /* no engine yet */ } }
    function toggle() { iosPlayback(); unlock(); if (s.failed) return; if (s.pre && s.pre.active()) { s.pre.go('now'); poke(); return; } if (s.subHoldT) { s.subHoldSkip = true; poke(); return; } if (v.paused || v.ended) play(); else v.pause(); poke(); }
    // V7.0: every play() passes the pre-roll gate first: while the AI prepares, the calls (start, MANIFEST_PARSED,
    // recovery, network retry...) are held, and the end of the pre-roll plays exactly once (airesolve.js preroll)
    function play() {
      if (preGate()) return;
      playNow();
    }
    function playNow() {
      const p = v.play();
      if (p && p.catch) p.catch((e) => { if (alive() && e && e.name === 'NotAllowedError') { big.hidden = false; bigTxt.hidden = false; spin.hidden = true; big.focus({preventScroll: true}); } });
    }
    // 6.1.5: the built-in engine's sound on iOS starts only inside a tap
    // 6.6.1: iPhone / iPad Safari: sound through the silent switch (no effect where navigator.audioSession is missing)
    function iosPlayback() { try { const n = G.navigator; if (n && n.audioSession && n.audioSession.type !== 'playback') n.audioSession.type = 'playback'; } catch (e) { /* not allowed */ } }
    function compatSound() { iosPlayback(); const c = s.compat; if (c && typeof c.resumeAudio === 'function') { try { c.resumeAudio(); } catch (e) { /* no sound yet */ } } }
    // 6.6.1: the engine's sound is held (iOS wants a tap): say so, and any tap / key on the player resumes it
    function tapSound() { if (!s.compat || v.paused) return; bigTxt.textContent = t('pl_tap_sound'); big.hidden = false; bigTxt.hidden = false; }
    on(v, 'needgesture', () => { if (s.compat && typeof s.compat.suspended === 'function' && s.compat.suspended()) tapSound(); });
    on(v, 'soundon', () => { if (bigTxt.textContent === t('pl_tap_sound')) { big.hidden = true; bigTxt.hidden = true; bigTxt.textContent = t('pl_tap'); } });
    const anyGesture = () => { try { if (s.compat && typeof s.compat.suspended === 'function' && s.compat.suspended()) compatSound(); } catch (e) { /* gone */ } };
    root.addEventListener('pointerdown', anyGesture, {capture: true, passive: true});
    root.addEventListener('keydown', anyGesture, {capture: true, passive: true});
    s.cleanup.push(() => { root.removeEventListener('pointerdown', anyGesture, {capture: true}); root.removeEventListener('keydown', anyGesture, {capture: true}); });
    big.addEventListener('click', (e) => { e.stopPropagation(); unlock(); compatSound(); bigTxt.textContent = t('pl_tap'); big.hidden = true; bigTxt.hidden = true; play(); root.focus({preventScroll: true}); });
    const total = () => (isFinite(v.duration) && v.duration > 0 ? v.duration : 0);
    // 11.6.0: what Continue watching (web/marks.js) is told: the place in the whole film (a film in parts counts as
    // one), whether it ended by itself, and the end-credits segment the skip button knows (skipintro.js)
    // 11.9.0: the place in the whole film now ({pos, dur}); markAt = the last one that really played (timeupdate)
    const markPos = () => {
      const q = seqOf(o), p = s.pos ? s.pos() : (v.currentTime || 0);
      return {q, pos: q && q.known ? p + q.before : p, dur: q ? (q.known ? q.total : 0) : total()};
    };
    s.markInfo = () => {
      const m = markPos(), q = m.q;
      let segs = [];
      try { segs = !q && s.skip && typeof s.skip.segments === 'function' ? s.skip.segments() : []; } catch (e) { segs = []; }
      const x = {sid: s.id, key: s.key, pos: m.pos, dur: m.dur, ended: !!v.ended && !(q && q.i < q.list.length - 1),
        paused: !!v.paused, started: !!s.started, segs, title: o.title || '', sub: o.sub || '', poster: o.poster || '', history: o.history || null, meta: o.meta || null};
      // 11.9.0: a link switch / a reload / the next link loading: the place that last played, not the empty element's 0:00
      return markPlace(x, s.markAt, !!(s.switching || s.netWait || s.netBusy || !s.started || !(v.readyState >= 1) || !(m.dur > 0)));
    };
    function seekTo(x, quiet) {
      const d = total();
      if (!d || s.live) return;
      s.userSeek = true;
      s.seekTo = Math.max(0, Math.min(d - 0.5, x));
      s.zeroAsk = !(s.seekTo > 0);                    // 6.7.4: "from the beginning" is a position the viewer chose (keepAt)
      draw();
      clearTimeout(s.seekT);
      s.seekT = setTimeout(() => { if (!alive() || s.seekTo == null) return; const to = s.seekTo; s.seekTo = null; try { v.currentTime = to; } catch (e) { /* not seekable yet */ } }, quiet ? 0 : 260);
    }
    s.cleanup.push(() => clearTimeout(s.seekT));
    function nudge(dir) {
      if (s.live || !total()) return;
      const now = Date.now();
      s.seekN = now - s.seekAt < 450 && s.seekDir === dir ? s.seekN + 1 : 0;
      s.seekAt = now; s.seekDir = dir;
      const step = seekStep(s.seekN);
      seekTo(s.pos() + dir * step);
      flash((dir > 0 ? '+' : '−') + step + ' · ' + clock(s.pos()));
      poke();
    }
    const volSaved = TN.get('player_vol', null) || {};
    // 6.6.1: a film never starts muted (a saved mute made every later film silent); the level is kept
    try { v.volume = volSaved.v >= 0 && volSaved.v <= 1 ? volSaved.v : 1; v.muted = false; if (v.volume === 0) v.volume = 1; } catch (e) { /* fixed volume (iOS) */ }
    function drawVol() {
      const m = v.muted || v.volume === 0;
      setIco(muteB, m ? 'mute' : 'vol');
      muteB.setAttribute('aria-label', t(m ? 'pl_unmute' : 'pl_mute')); muteB.title = t(m ? 'pl_unmute' : 'pl_mute');
      vol.value = String(v.muted ? 0 : v.volume);
    }
    function setMuted(m) { if (!m) compatSound(); v.muted = m; if (!m && v.volume === 0) v.volume = 0.5; TN.put('player_vol', {v: v.volume, m: v.muted}); drawVol(); flash(t(m ? 'pl_mute' : 'pl_unmute')); }
    function setVol(x) { x = Math.max(0, Math.min(1, x)); try { v.volume = x; v.muted = false; } catch (e) { /* fixed */ } TN.put('player_vol', {v: v.volume, m: v.muted}); drawVol(); flash(t('pl_volume') + ' ' + Math.round(v.volume * 100) + '%'); }
    vol.addEventListener('input', () => setVol(Number(vol.value)));
    vol.addEventListener('click', (e) => e.stopPropagation());
    on(v, 'volumechange', drawVol);
    drawVol();

    // ---------- the picture of the state
    function draw() {
      const d = total(), p = s.pos();
      const live = s.live || (v.duration === Infinity);
      seekRow.hidden = live; rewB.hidden = live; fwdB.hidden = live; liveChip.hidden = !live;
      if (live) { drawLive(); return; }
      const f = d ? Math.max(0, Math.min(1, p / d)) : 0;
      posEl.style.width = (f * 100) + '%'; knob.style.left = (f * 100) + '%';
      let be = 0;
      try { for (let i = 0; i < v.buffered.length; i++) if (v.buffered.start(i) <= p + 1 && v.buffered.end(i) > be) be = v.buffered.end(i); } catch (e) { /* no ranges */ }
      buf.style.width = (d ? Math.min(1, be / d) * 100 : 0) + '%';
      cur.textContent = clock(p); dur.textContent = clock(d);
      seek.setAttribute('aria-valuemax', String(Math.round(d))); seek.setAttribute('aria-valuenow', String(Math.round(p))); seek.setAttribute('aria-valuetext', clock(p) + ' / ' + clock(d));
    }
    function drawPlay() {
      const pl = !v.paused && !v.ended;
      playB.innerHTML = ico(pl ? 'pause' : 'play');
      playB.setAttribute('aria-label', t(pl ? 'pl_pause' : 'pl_play')); playB.title = t(pl ? 'pl_pause' : 'pl_play');
    }
    // the seek bar: mouse, touch, pen
    // 12.0.1: with the display size setting (html zoom) Safari gives boxes in the page's own px and a finger in the screen's:
    // one screen px in the px of getBoundingClientRect (1 in Chrome, and wherever there is no zoom)
    const ptrK = () => { const z = parseFloat(doc.documentElement.style.zoom) || 1, R = root.getBoundingClientRect(); return z !== 1 && G.innerWidth && Math.abs(R.width * z / G.innerWidth - 1) < 0.03 ? 1 / z : 1; };
    const fracAt = (x) => { const r = seek.getBoundingClientRect(); return r.width ? Math.max(0, Math.min(1, (x * ptrK() - r.left) / r.width)) : 0; };
    function dragMove(x) { const f = fracAt(x), d = total(); s.seekTo = f * d; bubble.hidden = false; bubble.style.left = (f * 100) + '%'; bubble.textContent = clock(f * d); draw(); }
    function dragEnd() { seek.classList.remove('pl-drag'); if (!s.dragging) return; s.dragging = false; bubble.hidden = true; if (s.seekTo != null) seekTo(s.seekTo, true); poke(); }
    if (G.PointerEvent) {
      seek.addEventListener('pointerdown', (e) => { if (!total()) return; s.dragging = true; seek.classList.add('pl-drag'); try { seek.setPointerCapture(e.pointerId); } catch (er) { /* old browser */ } dragMove(e.clientX); e.preventDefault(); });
      seek.addEventListener('pointermove', (e) => { if (s.dragging) dragMove(e.clientX); else if (e.pointerType === 'mouse' && total()) { const f = fracAt(e.clientX); bubble.hidden = false; bubble.style.left = (f * 100) + '%'; bubble.textContent = clock(f * total()); } });
      seek.addEventListener('pointerup', dragEnd); seek.addEventListener('pointercancel', dragEnd);
      seek.addEventListener('pointerleave', () => { if (!s.dragging) bubble.hidden = true; });
    } else {
      seek.addEventListener('mousedown', (e) => { if (!total()) return; s.dragging = true; seek.classList.add('pl-drag'); dragMove(e.clientX); });
      on(doc, 'mousemove', (e) => { if (s.dragging) dragMove(e.clientX); });
      on(doc, 'mouseup', dragEnd);
      seek.addEventListener('touchstart', (e) => { if (!total()) return; s.dragging = true; seek.classList.add('pl-drag'); dragMove(e.touches[0].clientX); }, {passive: true});
      seek.addEventListener('touchmove', (e) => { if (s.dragging) dragMove(e.touches[0].clientX); }, {passive: true});
      seek.addEventListener('touchend', dragEnd);
    }
    seek.addEventListener('click', (e) => e.stopPropagation());

    // taps on the picture: mouse = play / pause (double = full screen); touch = show / hide, double tap on a side = 10 s
    // 6.5.1: press and hold (touch / pen) = 2x while held; the earlier speed comes back on release. Not on a live
    // stream, not while paused, not with a panel or the "next" card open. The click that ends a hold is swallowed.
    let lastTap = 0, tapT = 0, lastType = 'mouse', holdT = 0, held = null, swallow = false;
    const streak = {side: 0, at: 0};
    const holdEnd = () => { clearTimeout(holdT); if (held != null) { try { v.playbackRate = held; } catch (er) { /* refused */ } held = null; } };
    if (G.PointerEvent) {
      tap.addEventListener('pointerdown', (e) => {
        lastType = e.pointerType || 'mouse';
        swallow = false;
        clearTimeout(holdT);
        if (lastType !== 'mouse' && !s.live && !v.paused && panel.hidden && card.hidden) {
          holdT = setTimeout(() => {
            if (!alive() || v.paused) return;
            held = v.playbackRate || 1;
            if (held >= 2) { held = null; return; }
            try { v.playbackRate = 2; } catch (er) { /* refused */ }
            swallow = true;
            if (v.playbackRate !== 2) { held = null; return; }      // an embedded player without this speed: nothing is claimed
            flash('2×');
          }, 500);
        }
      });
      for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) tap.addEventListener(ev, holdEnd);
      tap.addEventListener('contextmenu', (e) => { if (held != null || lastType !== 'mouse') e.preventDefault(); });
      s.cleanup.push(holdEnd);
    } else tap.addEventListener('touchstart', () => { lastType = 'touch'; }, {passive: true});
    tap.addEventListener('click', (e) => {
      if (swallow) { swallow = false; return; }
      if (!panel.hidden) { closePanel(); return; }
      if (lastType === 'mouse') { toggle(); return; }
      const now = Date.now(), r = root.getBoundingClientRect(), f = (e.clientX * ptrK() - r.left) / Math.max(1, r.width);
      const side = f < 0.35 ? -1 : f > 0.65 ? 1 : 0;
      // 11.15 INPUT: after a double tap on a side, each further tap on the same side within 0.7 s goes 10 s more (as in
      // the phone players people know); before, the third tap only showed / hid the controls
      if (side && streak.side === side && now - streak.at < 700) { clearTimeout(tapT); lastTap = 0; streak.at = now; nudge(side); return; }
      streak.side = 0;
      if (now - lastTap < 320) {
        clearTimeout(tapT); lastTap = 0;
        if (side) { nudge(side); streak.side = side; streak.at = now; } else toggle();
        return;
      }
      lastTap = now;
      const was = hidden();
      tapT = setTimeout(() => { if (!alive()) return; if (was) poke(); else if (!busy()) root.classList.add('pl-idle'); else poke(); }, 330);
    });
    tap.addEventListener('dblclick', () => { if (lastType === 'mouse') fullscreen(); });
    s.cleanup.push(() => clearTimeout(tapT));

    // ---------- full screen, picture in picture, another screen
    const fsEl = () => doc.fullscreenElement || doc.webkitFullscreenElement || null;
    // 6.7.5: an engine that draws the picture itself (compat.js, the app's player, an embedded player): the <video>
    // has no source then, so iPhone's system player, PiP and AirPlay have nothing to show
    const engineOn = () => !!(s.compat || s.embed);
    // V12: the apps on iPhone, iPad and the Mac give this page the whole screen themselves (TeleNovaNative.fill): the picture
    // of the app's player lies under the page, and the system's own full screen would lift the page off it
    const setFill = (on, quiet) => {
      const n = natFill();
      root.classList.toggle('pl-fill', on);
      if (n && n.platform === 'mac') { try { Promise.resolve(n.fill(on)).catch(() => null); } catch (e) { /* old app */ } }
      if (!quiet) TN.put('player_fill', on);
      onFs();
    };
    // the picture fills the screen / shows whole: also in the player that draws under the page
    function setCover(on) { root.classList.toggle('pl-cover', on); const c = s.compat; if (c && typeof c.fit === 'function') { try { c.fit(on); } catch (e) { /* old app */ } } }
    function fullscreen() {
      try {
        if (root.classList.contains('pl-fill')) { setFill(false); return; }
        if (natFill()) { setFill(true); return; }
        if (fsEl()) { (doc.exitFullscreen || doc.webkitExitFullscreen).call(doc); return; }
        const req = root.requestFullscreen || root.webkitRequestFullscreen;
        if (req && !isIphone) {
          const p = req.call(root);
          const lock = () => { try { if (isPhone() && screen.orientation && screen.orientation.lock) screen.orientation.lock('landscape').catch(() => {}); } catch (e) { /* not supported */ } };
          if (p && p.then) p.then(lock, () => {}); else lock();
        } else setFill(true);     // V12: on an iPhone's browser too: this player fills the page (the system player has none of our controls, subtitles or AI)
      } catch (e) { /* refused */ }
    }
    const onFs = () => { const f = !!fsEl() || root.classList.contains('pl-fill'); setIco(fullB, f ? 'unfull' : 'full', t(f ? 'pl_l_unfull' : 'pl_l_full')); fullB.setAttribute('aria-label', t(f ? 'pl_unfull' : 'pl_full')); fullB.title = t(f ? 'pl_unfull' : 'pl_full'); };
    on(doc, 'fullscreenchange', onFs); on(doc, 'webkitfullscreenchange', onFs);
    // the Mac window's own button / Esc / a gesture: the page follows it. The iPhone and iPad app: a video opens over the whole
    // screen, unless the viewer took it down last time
    on(G, 'tn-fill', (e) => { root.classList.toggle('pl-fill', !!(e.detail && e.detail.on)); onFs(); });
    { const n = natFill(); if (n && n.platform === 'mac') { if (n.full) root.classList.add('pl-fill'); } else if (n && TN.get('player_fill', true) !== false && !/^audio\//.test(o.mime || '')) root.classList.add('pl-fill'); if (n) onFs(); }
    function pip() {
      try {
        if (natPip() && (engineOn() || !canPip)) { const n = natApp(); Promise.resolve(n.pip()).catch(() => false); return; }
        if (doc.pictureInPictureElement) { doc.exitPictureInPicture(); return; }
        if (v.requestPictureInPicture) { const p = v.requestPictureInPicture(); if (p && p.catch) p.catch(() => {}); } else if (v.webkitSetPresentationMode) v.webkitSetPresentationMode(v.webkitPresentationMode === 'picture-in-picture' ? 'inline' : 'picture-in-picture');
      } catch (e) { /* refused */ }
    }
    // AirPlay (Safari) / Remote Playback (Chromium: Cast): the button shows only when a screen is there
    function cast() {
      try {
        if (natCast() && linkKind(s.url) === 'http' && !(v.remote && v.remote.prompt) && !v.webkitShowPlaybackTargetPicker) {
          Promise.resolve(natApp().cast(new URL(s.url, location.href).href, o.title || '')).catch(() => false);
          return;
        }
        if (v.webkitShowPlaybackTargetPicker) v.webkitShowPlaybackTargetPicker();
        else if (v.remote && v.remote.prompt) v.remote.prompt().catch(() => {});
      } catch (e) { /* refused */ }
    }
    // 6.7.5: PiP and "another screen" are hidden while an engine plays and come back when the <video> plays again
    let engUi = null;
    const setCast = (hide) => { hide = hide && !(natCast() && linkKind(s.url) === 'http'); if (engUi) engUi.cast = hide; else castB.hidden = hide; };
    function engineUi(want) {
      if (want) { if (!engUi) engUi = {pip: pipB.hidden, cast: castB.hidden}; pipB.hidden = !natPip(); castB.hidden = !(natCast() && linkKind(s.url) === 'http'); return; }
      if (!engUi || engineOn()) return;
      pipB.hidden = engUi.pip; castB.hidden = engUi.cast; engUi = null;
    }
    if (G.WebKitPlaybackTargetAvailabilityEvent) on(v, 'webkitplaybacktargetavailabilitychanged', (e) => { setCast(e.availability !== 'available'); });
    else if (v.remote && v.remote.watchAvailability) {
      v.remote.watchAvailability((ok) => { if (alive()) setCast(!ok || linkKind(s.url) !== 'http'); }).catch(() => {});
    }

    // ---------- cards (resume, autoplay, error, next episode)
    let cardT = 0;
    function hideCard() { clearTimeout(cardT); clearInterval(s.countT); if (s.nextNat) nextNative(''); if (card.hidden) return; const had = card.contains(doc.activeElement); card.hidden = true; card.innerHTML = ''; card.classList.remove('pl-nextup'); s.cardKind = ''; if (had) root.focus({preventScroll: true}); poke(); }
    // c = {kind, text, sub, buttons: [{label, pri, act, href, download, keep}], ms (hide by itself), extra (element)}
    function showCard(c) {
      hideCard();
      card.innerHTML = '';
      s.cardKind = c.kind || '';
      const p = el('p', '', c.text || ''); p.dir = 'auto'; card.append(p);
      if (c.sub) { const sm = el('small', '', c.sub); sm.dir = 'auto'; card.append(sm); }
      if (c.extra) card.append(c.extra);
      const bs = el('div', 'pl-cbtns');
      let first = null;
      (c.buttons || []).forEach((b) => {
        if (!b) return;
        // 6.7.5: nothing on a card leaves the app (no new tab, no other app): a button, or a file saved to the device
        const dl = !!(b.href && b.download);
        const e = el(dl ? 'a' : 'button', 'pl-cbtn' + (b.pri ? ' pl-pri' : ''), b.label);
        if (dl) { e.href = b.href; e.download = b.download; } else e.type = 'button';
        e.addEventListener('click', (ev) => { ev.stopPropagation(); if (!dl) ev.preventDefault(); if (!b.keep) hideCard(); if (b.act) b.act(e); });
        bs.append(e);
        if (b.pri && !first) first = e;
      });
      card.append(bs);
      card.classList.toggle('pl-nextup', !!c.small);
      card.hidden = false;
      const f = first || bs.querySelector('.pl-cbtn');
      // (the small popup takes the focus only from a remote / keyboard: a mouse or a finger goes on as it was)
      if (f && (!c.small || tv || (TN.input && TN.input() === 'key') || (TN.remoteNav && TN.remoteNav()))) f.focus({preventScroll: true});
      if (c.ms) cardT = setTimeout(() => { if (alive() && s.cardKind === c.kind) hideCard(); }, c.ms);
      poke();
    }
    s.cleanup.push(() => { clearTimeout(cardT); clearInterval(s.countT); });
    // 11.17.0 (owner): the small popup of the next episode, in the corner, at the end of every episode ('next': the last 30
    // seconds; 'count': the countdown after the end). In the iPhone / iPad / Mac app the film's own window covers the page:
    // the app draws the same popup over it (TeleNovaNative.player.next)
    const nextName = () => { const n = s.nextReq || {}; return n.type === 'tv' && n.season != null && n.episode != null ? (n.title ? n.title + ' · ' : '') + 'S' + String(n.season).padStart(2, '0') + 'E' + String(n.episode).padStart(2, '0') : String(n.title || ''); };
    const appNext = () => { const P = G.TeleNovaNative && G.TeleNovaNative.player; return P && typeof P.next === 'function' && s.compat && s.compat.engine === 'nshell' ? P : null; };
    function nextNative(text) { const P = appNext(); if (P) { try { P.next(text ? {text, name: nextName(), play: t('pl_next_now'), close: t('pl_cancel')} : null); s.nextNat = !!text; } catch (e) { /* an older app */ } } }
    function nextOffNow(after) { s.nextOff = true; hideCard(); if (after) after(); }
    function nextCard(kind, text, after) {
      showCard({kind, text, sub: nextName(), small: true, buttons: [{label: t('pl_next_now'), pri: true, act: goNext}, {label: t('pl_cancel'), act: () => nextOffNow(after)}]});
      nextNative(text);
    }
    on(G, 'tn-nplayer-next', (e) => {                 // the app's popup: its button / its x
      if (!alive()) return;
      if (e && e.detail && e.detail.play) goNext(); else nextOffNow(v.ended ? endCard : null);
    });
    // an explanation (and maybe a field) added to the card that is showing; a card of its own when none is
    function cardNote(text, extra) {
      if (card.hidden) showCard({kind: 'note', text: '', buttons: [{label: t('pl_copy'), act: copyLink, keep: true}, {label: t('pl_close'), pri: true}]});
      let n = card.querySelector('.pl-note');
      if (!n) { n = el('div', 'pl-note'); card.insertBefore(n, card.querySelector('.pl-cbtns')); }
      n.innerHTML = '';
      const sm = el('small', '', text); sm.dir = 'auto';
      n.append(sm);
      if (extra) n.append(extra);
    }
    card.addEventListener('click', (e) => e.stopPropagation());

    // ---------- other players: copy link, VLC, Kodi, share (only for a real address)
    function copyLink(anchor) {
      const u = s.url;
      const manual = () => {
        const inp = el('input'); inp.readOnly = true; inp.value = u; inp.dir = 'ltr'; inp.setAttribute('aria-label', t('pl_copy_manual'));
        cardNote(t('pl_copy_manual'), inp);
        inp.focus(); inp.select();
      };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(u).then(() => flash(t('pl_copied')), manual); else manual();
      return anchor;
    }
    // 6.7.5: everything plays inside the app: no VLC / Kodi / share / playlist hand-off any more. What stays is the
    // address itself, copied only when the viewer asks for it.
    function elsewhereButtons() {
      if (linkKind(s.url) !== 'http') return [];
      return [{label: t('pl_copy'), act: copyLink, keep: true}];
    }
    // 6.6: a Telegram download / save shows the shared progress sheet (web/progress.js: percent, smoothed time left,
    // Cancel); without it the old percent line in the status. on(percent, doneBytes, size) is tgplay's onProgress
    function progress(title, ctl, steps) {
      let p = null;
      try { if (TN.progress && TN.progress.open) p = TN.progress.open({title, steps: steps || null, cancel: ctl ? () => { try { ctl.abort(); } catch (e) { /* gone */ } } : null}); } catch (e) { p = null; }
      const call = (n, ...a) => { try { if (p && typeof p[n] === 'function') p[n](...a); } catch (e) { /* the sheet is optional */ } };
      return {
        on: (pc, done, size) => { if (!alive()) return; if (p) call('set', size > 0 ? done : pc, size > 0 ? size : 100); else say(t('pl_tg_progress', pc)); },
        step: (i) => call('step', i), note: (x) => call('note', x),
        done: () => { call('done'); p = null; },
        fail: (e) => { if (!p) return; if (e && e.name === 'AbortError') call('done'); else call('fail', s.tgp && s.tgp.errorText ? s.tgp.errorText(e) : t('pl_fail')); p = null; },
      };
    }
    // Telegram files: open in Telegram, save to the device (then VLC / Kodi), download into memory and play here
    function tgButtons(why) {
      if (!s.tgp) return [];
      const out = [];
      const ref = s.tgh ? {key: s.tgh.key} : tgRef();
      // 6.2.1: a hard reload (Shift+Reload) leaves the page without its service worker: a normal reload gives it back
      // only when reloading can help (TGPLAY_NO_SW_RELOAD); a browser without service workers loops on reload
      if (why === 'nosw' && s.swReload) out.push({label: t('pl_reload'), pri: true, keep: true, act: () => { try { location.reload(); } catch (e) { /* not here */ } }});
      if (why === 'nosw' || why === 'open') out.push({label: t('pl_tg_dl'), pri: why === 'nosw' && !s.swReload, keep: true, act: async () => {
        hideCard(); spin.hidden = false;
        const ctl = G.AbortController ? new AbortController() : null;
        s.cleanup.push(() => ctl && ctl.abort());
        try {
          const pg = progress(t('plp_tg_dl'), ctl);
          let f;
          try { f = await s.tgp.fallback(ref, {signal: ctl && ctl.signal, onProgress: pg.on}); } catch (e) { pg.fail(e); throw e; }
          pg.done();
          if (!alive()) { if (f.revoke) f.revoke(); return; }
          if (f.kind === 'blob') { s.cleanup.push(f.revoke); say(''); s.failed = false; start(f.url, s.tgh ? s.tgh.mime : ''); }
          else { spin.hidden = true; say(''); showCard({kind: 'error', text: t('pl_tg_big', sizeText(f.size || 0)), buttons: [{label: t('pl_close'), pri: true, act: () => leave()}]}); }
        } catch (e) { if (alive()) { spin.hidden = true; say(''); fail('tg', {text: s.tgp.errorText ? s.tgp.errorText(e) : t('pl_fail')}); } }
      }});
      if (s.tgp.save) out.push({label: t('pl_tg_save'), keep: true, act: async () => {
        const ctl = G.AbortController ? new AbortController() : null;
        s.cleanup.push(() => ctl && ctl.abort());
        try {
          const pg = progress(t('plp_tg_save'), ctl);
          try { await s.tgp.save(ref, {signal: ctl && ctl.signal, onProgress: pg.on}); } catch (e) { pg.fail(e); throw e; }
          pg.done();
          if (alive()) { say(''); flash(t('pl_tg_saved')); }
        } catch (e) {
          if (!alive() || (e && e.name === 'AbortError')) return;
          say('');
          if (e && e.code === 'TGPLAY_TOO_BIG') flash(t('pl_tg_big', sizeText(e.size || 0))); else flash(s.tgp.errorText ? s.tgp.errorText(e) : t('pl_fail'));
        }
      }});
      if (why === 'login') return [{label: t('pl_tg_login'), pri: true, act: () => leave(() => TN.go('tglogin'))}];
      return out;
    }
    const tgRef = () => { const x = o.tg || {}, q = seqOf(o); if (q) return {peer: q.i ? q.list[q.i].chat : x.chat_username || q.list[0].chat, msg: q.list[q.i].id}; return x.source ? {source: x.source} : x.message ? {message: x.message} : x.peer ? x : {peer: x.chat_username || x.chat_id, msg: x.msg_id}; };

    // ---------- errors
    const CODEC_NAME = {hevc: 'HEVC (H.265)', av1: 'AV1', mpeg4: 'MPEG-4 (XviD / DivX)', mpeg2: 'MPEG-2', h264: 'H.264', vp9: 'VP9', ac3: 'AC3', eac3: 'E-AC3', dts: 'DTS', truehd: 'TrueHD',
      avi: 'AVI', flv: 'FLV', ts: 'MPEG-TS', mkv: 'MKV', m2ts: 'M2TS', mpegps: 'MPEG-PS', mpegvideo: 'MPEG video', asf: 'WMV / ASF', rm: 'RealMedia', mov: 'MOV', ogg: 'Ogg',
      mp4: 'MP4', webm: 'WebM'};
    // what the engine is started for, in words: the codec or the file type the browser refused
    function engineWhy() {
      const sn = s.sniff || {}, vd = s.verdict || {};
      const x = vd.why === 'video' ? sn.video : vd.why === 'audio' ? (sn.audio || [])[0] : sn.container;
      return CODEC_NAME[x] || String(x || sn.container || '').toUpperCase() || 'MKV / HEVC / AC3';
    }
    function whyText(why) {
      const sn = s.sniff || {};
      if (why === 'video') return t('pl_why_video', CODEC_NAME[sn.video] || sn.video || '?');
      if (why === 'audio') return t('pl_why_audio', (sn.audio || []).map((a) => CODEC_NAME[a] || a).join(' + ') || '?');
      if (why === 'container') return t('pl_why_container', CODEC_NAME[sn.container] || sn.container || '?');
      return '';
    }
    // B1: what this device could not do, in words: the file's kind and why the built-in engine did not start it
    function cantSub() {
      const sn = s.sniff || {};
      const bits = [CODEC_NAME[sn.container] || sn.container, CODEC_NAME[sn.video] || sn.video, (sn.audio || []).map((a) => CODEC_NAME[a] || a).join(' + ')].filter(Boolean).join(' · ');
      const r = s.engErr ? engineReason(s.engErr) : s.noCors ? 'cors' : '';
      const why = r === 'cors' ? t('pl_er_cors') : r === 'net' ? t('pl_er_net') : r === 'timeout' ? t('pl_er_timeout') : r === 'decode' ? t('pl_er_decode') : r === 'start' ? t('pl_er_start') : '';
      return [bits, why].filter(Boolean).join(' – ');
    }
    async function diagnose() {                       // -> the result of the link test for what plays now (or null)
      try {
        const src = await TN.provider('sources').catch(() => null);
        if (!src || !src.sniff) return null;
        if (s.tgp && s.tgh && s.tgp.probe) {
          const p = await s.tgp.probe({key: s.tgh.key});
          const sn = src.sniff(p.head);
          return {ok: true, sniff: sn, verdict: src.verdict(sn, (m) => !!v.canPlayType(m))};
        }
        if (s.prePend && s.prePend.url === s.url) {     // RD start: the check beside the start still reads the same bytes: its answer, not a second read
          const r = await Promise.race([s.prePend.p, new Promise((ok) => setTimeout(ok, 8000))]);
          if (r && r.probe) return r.probe;
        }
        if (linkKind(s.url) === 'http' && src.probeUrl && !isHlsUrl(s.url, o.mime)) return await src.probeUrl(s.url, null, undefined, canFresh() || s.freshDone ? {ms: 6000} : null);
      } catch (e) { /* unknown */ }
      return null;
    }
    // 5.1: what the browser cannot decode (MKV / AVI / TS, HEVC, AC3 / E-AC3 / DTS) plays through compat.js - once per
    // source, from the position reached; the <video> element then answers for that engine, so everything else stays
    function dropCompat() { if (s.compat) { const h = s.compat; s.compat = null; try { h.detach(); } catch (e) { /* gone */ } engineUi(false); } }
    s.cleanup.push(dropCompat);
    // known: the engine starts because of what the link test said (no failed <video> attempt came first)
    async function tryCompat(at, known) {
      if (s.compatTried || !alive() || s.embed) return false;
      s.compatTried = true;
      const url = s.url;
      if (!url || isHlsUrl(url, s.mime)) return false;
      // 6.7.5: a host that does not let the page read its bytes cannot feed the engine: no 20 s of retries first
      const cors = bytesOk(url, s.probe, ORIGIN);
      if (cors === false) { s.noCors = true; return false; }
      s.compatBusy = true;   // 6.1.5: the watchdog waits while the engine attaches
      let pg = null;
      // 6.5.1: leaving the player (Back / another route) closes the sheet quietly; it never shows 'Failed' later
      // 6.7.5: also not for a link the player has left meanwhile (switchLink keeps s.url until the next link starts)
      const gen = s.linkGen;
      const here = () => alive() && s.url === url && s.linkGen === gen && !s.switching;
      const closePg = (bad) => { if (pg) { const g = pg; pg = null; try { if (bad && here()) g.fail(); else g.done(); } catch (e) { /* gone */ } } };
      try {
        const cp = await TN.provider('compat').catch(() => null);
        if (!cp || !cp.supported() || !alive()) return false;
        if (!here()) return true;
        hideCard(); spin.hidden = false; say(known ? t('pl_fmt_engine', engineWhy()) : t('pl_compat'));
        // 6.6: Telegram streams show the preparation steps in the shared progress sheet (engine, file, start)
        pg = s.tgh ? progress(t('plp_engine'), null, [t('plp_load'), t('plp_read'), t('plp_start')]) : null;
        if (pg) s.cleanup.push(() => closePg(false));
        if (pg) pg.step(0);
        if (pg && typeof cp.ready === 'function') cp.ready().then(() => { if (pg && here()) pg.step(1); }, () => {});
        else if (pg) pg.step(1);
        // 6.1.5: an engine that does not come up in 40 s is not waited for: the error card / notice instead
        // 6.7.5: the file type goes with it (MPEG-TS / MPEG-PS are known to the engine by their extension only)
        const sn = s.sniff;
        let ext = '';
        try { ext = sn && sn.container && typeof cp.extOf === 'function' ? cp.extOf(sn.container) || '' : ''; } catch (e) { ext = ''; }
        const aopt = {at: at > 0 ? at : 0, live: s.live, langs: [TN.lang()], perf: o.perf, cors, bitrate: Number(o.bitrate) || 0, onBytes: () => { s.engAt = Date.now(); }};
        if (ext) aopt.ext = ext;
        // 11.6.0: leaving the player while the engine opens stops it (before, it kept loading and could start its sound
        // for up to 40 s); the engine drops the signal once attached, so a later abort leaves a playing engine alone
        if (G.AbortController) { const ac = new AbortController(); aopt.signal = ac.signal; s.cleanup.push(() => { try { ac.abort(); } catch (e) { /* done */ } }); }
        if (s.compat) dropCompat();                       // 11.6.0: a failed engine (the app's player) is not left patched under this one
        let rate0 = 1;                                    // the speed the viewer chose goes over to the engine with the position
        try { rate0 = Number(v.playbackRate) || 1; } catch (e) { rate0 = 1; }
        const pr = cp.attach(v, new URL(url, location.href).href, aopt);
        s.engFail = ''; s.engErr = '';
        pr.catch((e) => { const m = String((e && (e.code || e.message)) || ''); perfMark('engine_fail', m.slice(0, 20)); if (/^http$|timeout|stall|network|fetch/i.test(m)) s.engFail = 'net'; });
        pr.catch((e) => { if (/nocors/i.test(String((e && (e.code || e.message)) || '')) && s.url === url) s.noCors = true; });
        pr.catch((e) => { if (s.url === url) s.engErr = String((e && (e.code || e.message)) || ''); });
        let dl = 0;
        const h = await Promise.race([pr, new Promise((res) => {
          const t0 = Date.now();                          // 6.5.1: >= attach's own 25 s load + 12 s play; RD start: longer while bytes arrive
          dl = setInterval(() => { const n = Date.now(); if (n - t0 >= 40000 && n - Math.max(t0, s.engAt || 0) >= 13000) res(null); }, 1000);
        })]).finally(() => clearInterval(dl));
        if (!h) { pr.then((x) => x && x.detach(), () => {}); if (!alive()) return false; if (!here()) { closePg(false); return true; } if (!s.engErr) s.engErr = 'play timeout'; engNote(engSig(s.sniff, url), s.engErr); say(''); spinOff(); closePg(true); return false; }
        if (pg && here()) pg.step(2);
        closePg(false);
        if (!here()) { h.detach(); return true; }
        s.compat = h; s.failed = false;
        if (rate0 !== 1) {
          // the engine drops a speed that is set before its clock runs: it is given again once the picture moves
          const again = () => { try { if (s.compat !== h) v.removeEventListener('timeupdate', again); else if (v.currentTime > at0 + 0.2) { v.removeEventListener('timeupdate', again); v.playbackRate = rate0; } } catch (e) { /* the engine has no such speed */ } };
          let at0 = 0;
          try { v.playbackRate = rate0; at0 = Number(v.currentTime) || 0; v.addEventListener('timeupdate', again); s.cleanup.push(() => v.removeEventListener('timeupdate', again)); } catch (e) { /* the engine has no such speed */ }
        }
        engineUi(true);
        say(''); spin.hidden = true;
        // 6.1.5: iOS holds the engine's sound until a tap
        if (typeof h.suspended === 'function' && typeof h.resumeAudio === 'function' && h.suspended()) { bigTxt.textContent = t('pl_tap_sound'); big.hidden = false; bigTxt.hidden = false; }
        return true;
      } catch (e) { if (alive() && !here()) { closePg(false); return true; } if (!s.engErr) s.engErr = String((e && (e.code || e.message)) || ''); engNote(engSig(s.sniff, url), s.engErr); say(''); spinOff(); closePg(true); return false; } finally { s.compatBusy = false; }
    }
    // 11.14.6: an engine try that failed before it touched the element (its read check: 'http' / no CORS) leaves the
    // film playing: the spinner it put up goes (it stayed over the running picture until the next 'canplay')
    function spinOff() { try { if (alive() && !s.compat && !s.failed && !v.paused && v.readyState >= 3) spin.hidden = true; } catch (e) { /* the next canplay */ } }
    // 11.2.x: the play ladder for a file this device cannot decode (web/playladder.js): Real-Debrid's transcode (HLS
    // H.264/AAC: native HLS on iOS, hls.js elsewhere), TorBox's stream, then the app's own player. Once per step per link.
    async function tryLadder(at) {
      if (!alive() || s.embed || s.live || s.tgh || !s.url || isHlsUrl(s.url, s.mime) || linkKind(s.url) !== 'http') return false;
      const url = s.url, gen = s.linkGen;
      // 11.6.0: an address the ladder itself produced (RD liveMP4, the PC's stream) keeps the steps already tried: a new
      // set ran the PC / native steps again on their own output (the PC converting its own stream, round after round)
      if (s.ladUrl !== url && !(s.ladFrom && s.ladFrom.to === url && s.ladTried)) s.ladTried = {};
      s.ladUrl = url;
      const tried = s.ladTried;
      if (s.compat && s.compat.engine === 'nshell') tried.native = true;     // 11.6.0: the app's player already failed this file
      let L = G.TNPlayLadder;
      try { if (!L && TN.loadScript) { await TN.loadScript('playladder.js'); L = G.TNPlayLadder; } } catch (e) { L = null; }
      if (!L || !alive()) return false;
      const here = () => alive() && s.url === url && s.linkGen === gen && !s.switching;
      const rd = await TN.provider('rd').catch(() => null), tb = await TN.provider('torbox').catch(() => null);
      const natB = !!(G.TeleNovaNative && G.TeleNovaNative.player && G.TeleNovaNative.player.v >= 1);
      try { if (!G.TNPcMedia && TN.loadScript) await TN.loadScript('pcmedia.js'); } catch (e) { /* no PC step */ }
      const steps = L.plan({url, rd: !!(rd && rd.hasToken && rd.hasToken()), tb: !!(tb && tb.hasToken && tb.hasToken()), native: natB, pc: !natB && !!G.TNPcMedia, tried});
      const go = (nu, mime) => {
        if (!here()) return true;
        s.failed = false; s.compatTried = false; s.noCors = false; s.alive = null; s.probe = null; s.sniff = null; s.verdict = null; s.engFail = ''; s.engErr = '';
        hideCard(); dropCompat(); say('');
        s.mime = mime; o.mime = mime; s.ladFrom = {to: nu, from: url};
        start(nu, mime, at);
        return true;
      };
      for (const st of steps) {
        if (!here()) return true;
        tried[st] = true;
        try {
          if (st === 'rd') {
            hideCard(); spin.hidden = false; say(t('pl_lad_rd'));
            const p = await L.rdTranscode(rd, L.rdId(url));
            perfMark('ladder_rd', p ? 'ok' : 'none');
            if (p && p.hls) return go(p.hls, 'application/x-mpegURL');
            if (p && p.mp4) return go(p.mp4, 'video/mp4');
          } else if (st === 'tb') {
            hideCard(); spin.hidden = false; say(t('pl_lad_tb'));
            const h = await L.tbStream(tb, L.tbIds(url));
            perfMark('ladder_tb', h ? 'ok' : 'none');
            if (h) return go(h, 'application/x-mpegURL');
          } else if (st === 'pc') {
            hideCard(); spin.hidden = false; say(t('pl_lad_pc'));
            const P = G.TNPcMedia;
            const x = P && (await P.available()) ? await P.open(url, {}) : null;
            perfMark('ladder_pc', x ? 'ok' : 'none');
            if (x && x.url) return go(x.url, x.mime || (x.kind === 'hls' ? 'application/x-mpegURL' : 'video/mp4'));
          } else if (st === 'native') {
            const nat = await nativeSvc();
            // 11.6.0: the engine that just failed is detached first (it stayed patched on the <video>, its box and decoder alive)
            if (nat && here()) { dropCompat(); s.failed = false; if (await tryNative(nat, at)) return true; s.failed = true; }
          }
        } catch (e) { perfMark('ladder_' + st, 'fail'); }
        if (!alive()) return false;
      }
      say('');
      return false;
    }
    // kind: 'media' (the <video> / hls.js gave up: looked into first) | 'tg' | 'login' | 'nosw' | 'open'
    async function fail(kind, info) {
      if (!alive() || s.failed) return;
      s.failed = true;
      preCancel();
      info = info || {};
      // 11.1.x: the direct YouTube stream (web/ytstream.js) failed: the official embed, once, never an error card
      if (s.ytStream && o.embed && o.embed.kind === 'youtube' && s.ytStream === o.embed.id) { s.ytNo = s.ytStream; s.ytStream = ''; s.failed = false; openEmbed(s.pos() > 0 ? s.pos() : 0); return; }
      // 11.1.x (no ads): the same for the direct Dailymotion stream - openEmbed never starts an ad-bearing player by itself
      if (s.dmStream && o.embed && o.embed.kind === 'dailymotion' && s.dmStream === o.embed.id) { s.dmNo = s.dmStream; s.dmStream = ''; s.failed = false; openEmbed(s.pos() > 0 ? s.pos() : 0); return; }
      spin.hidden = true; big.hidden = true; bigTxt.hidden = true;
      // 6.7.4: a link that never started has no position of its own: the one it was asked for (an earlier move, the
      // resume point) - for the engine, the Retry button and the card after a cancelled move
      const pos0 = info.pos > 0 ? info.pos : s.pos();
      const at = pos0 > 0 ? pos0 : keepAt({started: s.started, pos: 0, want: wantAt(), zero: s.zeroAsk});
      try { v.pause(); } catch (e) { /* nothing plays */ }
      let text = info.text || t('pl_fail'), sub = '';
      if (kind === 'media' && info.code === 2 && !info.hls && netUp() && canFresh() && !(mkvLike(s.url, s.mime) && !s.compatTried)) { if (await tryFresh(at)) return; if (!alive()) return; }
      // 6.5.1: a Telegram stream whose part reads failed (or that got nothing at all) is a connection problem, not a
      // file the browser cannot play: the Telegram card with Retry (a new stream), no link test, no built-in engine
      if (kind === 'media' && s.tgh && s.tgp && s.tgp.status) {
        let st = null;
        try { st = s.tgp.status(s.tgh.key); } catch (e) { st = null; }
        if (st && (st.lastError || !st.read)) {
          kind = 'tg';
          text = s.tgp.errorText ? s.tgp.errorText({code: st.lastError || 'TGPLAY_TIMEOUT'}) : t('pl_fail');
          s.tgRetryNew = true;
        }
      }
      perfMark('error', kind);
      if (kind === 'embed' && netUp() && canSwitch()) {
        const keep = keepAt({started: s.started, pos: pos0, want: wantAt(), zero: s.zeroAsk});
        s.afterSwitch = () => errCard(kind, text, sub, at);
        if (await switchLink('failed', keep)) return;
        if (!alive()) return;
      }
      // an embedded video that cannot play here (removed, its owner forbids embedding) and never started: the next
      // result by itself, with the reason (the caller's list of tried videos ends the chain). Not for a player that
      // did not load (the connection): that is not the video's fault
      if (kind === 'embed' && !s.started && o.autoAlt && o.alt && !o.links && !s.linksOff && info.reason !== 'timeout' && netUp()) {
        flash(t('pl_next_try')); const a = o.alt, why = {text, reason: info.reason || ''};
        setTimeout(() => { if (alive()) leave(() => a(why)); }, 900);
        return;
      }
      if (kind === 'media' && s.url && !s.tgh) {
        // 11.6.0: app first (a TV box): the app's player gave up on this stream -> the WebView's <video> once, from the
        // same place, before any link test / ladder / next link
        if (s.appFirst === s.url && s.compat && s.compat.engine === 'nshell' && s.webTried !== s.url) {
          s.webTried = s.url; s.failed = false; perfMark('engine_pick', 'video_after_app');
          start(s.url, s.mime, at);
          return;
        }
        // 11.6.0: hls.js could not decode the stream (after its own two recoveries): the app's player takes it, once
        if ((chan || (info.hls === 'media' && isHlsUrl(s.url, s.mime))) && !s.compat && !s.chEng && s.natHls !== s.url) {      // V12: a channel: any source the page could not open
          s.natHls = s.url;
          const nat = await nativeSvc();
          if (!alive()) return;
          if (nat && nat.caps && nat.caps.containers.indexOf('hls') >= 0) {
            if (s.hls) { try { s.hls.destroy(); } catch (e) { /* gone */ } s.hls = null; }
            s.failed = false;
            if (await tryNative(nat, at)) return;
            if (!alive()) return;
            s.failed = true;
          }
        }
      }
      // V12: a channel names its own sources (web/iptv.js): the next one, or its card with the reason
      if (chan) { chFailed(info); return; }
      if (kind === 'media') {
        // 6.7.5: the codec facts of a link do not change (s.sniff), and a link that answered under a minute ago is
        // not asked again (s.alive): the link test runs here only when one of the two is missing
        let probe = null;
        const engineWas = !!s.compat;                   // (an error of the engine itself is a failure like any other)
        // RD start: the second address of the same file did not send one byte either: the host is dead, the next link now
        if (s.freshDone && !s.started && !s.prog && info.code !== 4) probe = {ok: false, status: 0, why: 'dead', at: Date.now()};
        else if (s.sniff && s.alive && s.alive.ok && Date.now() - s.alive.at < 60000) probe = {ok: true, sniff: s.sniff, verdict: s.verdict, at: s.alive.at};
        // a host that was there a moment ago but lets the page read nothing (no CORS): a second test would say the same
        else if (s.probe && s.probe.ok === null && s.probe.at > 0 && Date.now() - s.probe.at < 60000) probe = s.probe;
        else {
          say(t('pl_loading'));
          probe = await diagnose();
          if (!alive()) return;
          say('');
          if (probe && probe.sniff) { s.sniff = probe.sniff; s.verdict = probe.verdict || s.verdict; }
          if (probe) { s.probe = probe; s.alive = probe.ok === true ? {ok: true, at: Date.now()} : null; }
        }
        if (s.compat && !engineWas) return;             // the engine took the file over while the link was tested
        const k = errorKind({code: info.code, hls: info.hls, probe});
        // the engine only where the page can read the bytes; a host without CORS goes straight to the next link
        let noEngine = '';
        // 11.2.x: the play ladder first (web/playladder.js): the debrid service's own H.264/AAC stream, the app's player
        if ((k.kind === 'codec' || info.code === 4 || bytesOk(s.url, probe || s.probe, ORIGIN) === false) && k.kind !== 'dead' && k.kind !== 'network' && (await tryLadder(at))) return;
        if (!alive()) return;
        if ((k.kind === 'codec' || info.code === 4) && k.kind !== 'dead' && k.kind !== 'network') {
          if (bytesOk(s.url, probe || s.probe, ORIGIN) === false) noEngine = 'nocors';
          else if (probe && probe.verdict && probe.verdict.web === false) noEngine = 'unsupported';
          // QA B1: the engine already failed on exactly this kind of file on this device (known container + codecs): no second
          // 40 s wait on the next link of the same kind - the message and the next link at once
          else if (!s.compatTried && s.sniff && s.sniff.container && engBad(engSig(s.sniff, s.url))) { s.compatTried = true; if (!s.engErr) s.engErr = 'engine'; info.cant = true; }
          else if (!s.compatTried && (await tryCompat(at))) return;
          if (!noEngine && s.noCors) noEngine = 'nocors';
        }
        if (!alive()) return;
        text = t(k.kind === 'dead' ? 'pl_err_dead' : k.kind === 'network' ? 'pl_err_net' : k.kind === 'codec' ? 'pl_err_codec' : 'pl_fail');
        sub = whyText(k.why);
        if (noEngine === 'nocors') { text = t('pl_fmt_nocors'); }
        else if (noEngine === 'unsupported') { text = t('pl_fmt_unsupported', CODEC_NAME[(s.sniff || {}).container] || (s.sniff || {}).container || '?'); sub = ''; }
        // 6.7.4: the next link inside the player, from the same place - also when the film had already started. Not
        // while this device is offline (the link is not what failed then). The browser's own "online" stays true on a
        // Wi-Fi without internet: when nothing of the link answered, the list is asked whether the internet is there
        // (o.links.online) before the link is blamed and up to five good links are marked dead
        let up = netUp();
        if (up && netDoubt({code: info.code, hls: info.hls, probe}) && o.links && typeof o.links.online === 'function') {
          say(t('pl_loading'));
          try { up = (await o.links.online()) !== false; } catch (e) { up = true; }
          if (!alive()) return;
          say('');
        }
        // (a type that is known by name and that no engine plays keeps its own sentence - "This file type (WMV / ASF)
        // cannot play in the browser": it says more than "this device cannot play this file")
        const cantHere = !!info.cant && noEngine !== 'unsupported';
        if (cantHere) { text = t('pl_cant_here'); sub = cantSub(); }
        if (!up) { text = t('pl_err_net'); sub = ''; errCard(kind, text, sub, at); return; }
        if ((k.kind === 'dead' || k.kind === 'network' || s.engFail === 'net') && canFresh()) { if (await tryFresh(at)) return; if (!alive()) return; }
        if (canSwitch()) {
          const keep = keepAt({started: s.started, pos: pos0, want: wantAt(), zero: s.zeroAsk});
          s.afterSwitch = () => errCard(kind, text, sub, at);
          if (await switchLink('failed', keep, info.cant || noEngine || k.kind === 'codec' ? {text: cantHere ? t('pl_cant_here') : text} : undefined)) return;
          if (!alive()) return;
        }
        // a Real-Debrid / cached link that failed before anything played: the next link by itself (router.play, 3 tries);
        // with o.links only for the rows the list has to start (a torrent Real-Debrid still fetches)
        if (!s.started && o.autoAlt && o.alt && !s.linksOff && (!o.links || (typeof o.links.more === 'function' && o.links.more()))) {
          flash(t('pl_next_try')); const a = o.alt; setTimeout(() => { if (alive()) leave(() => a()); }, 900); return;
        }
      }
      errCard(kind, text, sub, at);
    }
    function errCard(kind, text, sub, at, more) {
      if (!alive()) return;
      s.failed = true; spin.hidden = true;
      perfDone('error');
      const buttons = [];
      // (11.16.0: several ways on: wait for Real-Debrid, or this device's torrent engine)
      [].concat(more || []).forEach((m) => { if (m && m.wait) buttons.push({label: m.label, act: () => { s.failed = false; s.linksDone = false; s.linksOff = false; hideCard(); o.wait = m.wait; waitLink(); }}); });
      const viaEngine = kind === 'media' && s.compatTried && !s.noCors && bytesOk(s.url, s.probe, ORIGIN) !== false;
      if (kind === 'media' || kind === 'tg' || kind === 'embed') buttons.push({label: t('pl_retry'), pri: !o.alt, act: () => {
        s.failed = false; hideCard();
        if (kind === 'embed') openEmbed(at);
        else if (s.tgRetryNew && o.tg) { s.tgRetryNew = false; const old = s.tgh; s.tgh = null; if (old && s.tgp) { try { s.tgp.close(old.key); } catch (e) { /* gone */ } } openTg(); }
        // 6.5.1: the engine failed: Retry tries the engine again (start() would keep compatTried and stay native)
        else if (viaEngine && s.url) { s.compatTried = false; dropCompat(); tryCompat(at).then((ok) => { if (!ok && alive()) fail('media', {code: 4}); }); }
        else if (s.tgh || !o.tg) start(s.url, s.mime, at); else openTg();
      }});
      if (o.alt) buttons.push({label: t('pl_next_link'), pri: true, act: () => { const a = o.alt; leave(() => a()); }});
      // 11.1.x (no ads): the official player (it shows ads) only when the viewer picks it here, labelled so
      if (kind === 'embed' && s.noAds && adsKind()) buttons.push({label: t('pl_with_ads', embedName()), act: () => { s.failed = false; s.adsOk = true; hideCard(); openEmbed(at); }});
      if (o.back) buttons.push({label: t('pl_other'), pri: !o.alt && kind !== 'media' && kind !== 'tg', act: () => { const b = o.back; leave(() => b()); }});
      tgButtons(kind).forEach((b) => buttons.push(b));
      elsewhereButtons().forEach((b) => buttons.push(b));
      buttons.push({label: t('pl_close'), act: () => leave()});
      // 11.2.x: a file that failed with another link left: the next link by itself after a short countdown (any press stops it)
      let cd = null;
      if (kind === 'media' && o.alt && !s.linksOff) cd = el('small', 'pl-cdown', '');
      showCard({kind: 'error', text, sub, buttons, extra: cd});
      if (cd) {
        let n = 10;
        cd.textContent = t('pl_next_link_in', n);
        const tick = setInterval(() => {
          if (!alive() || card.hidden || s.cardKind !== 'error' || !cd.isConnected) { clearInterval(tick); return; }
          n -= 1;
          if (n > 0) { cd.textContent = t('pl_next_link_in', n); return; }
          clearInterval(tick); hideCard(); const a = o.alt; leave(() => a());
        }, 1000);
        s.cleanup.push(() => clearInterval(tick));
        s.errTick = tick;                                                // 11.5.2: onKey (window, capture) stops it on any key
        card.addEventListener('click', () => clearInterval(tick), {once: true, capture: true});
      }
    }
    // ---------- RD start: the same Real-Debrid link once more, from a new address (o.links.fresh), before it is given up:
    // the download host did not answer, or the address died. Once per link, quietly. -> true = handled
    const canFresh = () => !!(o.links && typeof o.links.fresh === 'function' && !s.freshDone && !(s.verdict && s.verdict.play === 'no' && s.compatTried) && !s.live && !s.switching && o.links.canFresh());
    async function tryFresh(at) {
      if (!canFresh()) return false;
      s.freshDone = true;
      const gen = ++s.linkGen;
      s.wdGen = (s.wdGen || 0) + 1;
      dropCompat();
      try { v.pause(); v.removeAttribute('src'); v.load(); } catch (e) { /* nothing loaded */ }
      hideCard(); spin.hidden = false; say(t('pl_st_again'));
      let nx = null;
      try { nx = await o.links.fresh(s.url); } catch (e) { nx = null; }
      if (!alive() || s.linkGen !== gen) return true;
      perfMark('rd_fresh', nx && nx.url ? 'ok' : 'none');
      if (!nx || !nx.url) { spin.hidden = true; say(''); return false; }
      s.failed = false; s.compatTried = false; s.noCors = false; s.alive = null; s.probe = null; s.engFail = ''; s.prog = 0;
      if (at > 0) s.swAt = at;
      o.url = nx.url; o.pre = nx.pre || null;
      startLink(o.url, o.mime || '', at);
      return true;
    }
    // V10 P4: o.wait({signal, say}) -> Promise<{url, mime?, probe?, pre?} | {bad, text?, stop?, more?}>. The player is on the
    // screen from the press; the address is found inside it. Leaving the player ends the search (the signal).
    // more = {label, wait}: one more button on the card when no link is left (wait for the download, try again)
    const IOS_DEV = (() => { try { return /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1); } catch (e) { return false; } })();
    // 11.6.0: a WebKit <video> (iPhone / iPad / Safari / the Mac app) lists the text tracks inside a file; Chromium's never does
    const WEBKIT = IOS_DEV || (() => { try { const u = navigator.userAgent; return /AppleWebKit/.test(u) && !/Chrome|Chromium|CriOS|Android|Edg/.test(u); } catch (e) { return false; } })();
    const mkvLike = (u, m) => /matroska|x-msvideo/i.test(String(m || '')) || /\.(mkv|avi|wmv)(?:[?#]|$)/i.test(String(u || '').split('?')[0]);
    async function waitLink() {
      const ctl = new AbortController(), gen = ++s.linkGen, here = () => alive() && s.linkGen === gen && !s.failed;
      s.cleanup.push(() => ctl.abort());
      spin.hidden = false;
      let r = null;
      try { r = await o.wait({signal: ctl.signal, say: (x) => { if (!here()) return false; if (x) say(x); return true; }}); } catch (e) { r = null; }
      if (r && typeof r.close === 'function') { if (here()) s.cleanup.push(r.close); else r.close(); }      // 11.16.0: a torrent on this device: its swarm is left with the player
      if (!here()) return;
      if (r && r.tg) { o.url = ''; o.mime = ''; o.pre = null; o.tg = r.tg; if (r.size) o.size = r.size; openTg(); return; }
      if (r && r.url) {
        say(t('pl_loading'));
        o.url = r.url; o.mime = r.mime || ''; o.pre = r.pre || null;
        if (r.probe) setProbe(r.probe);
        // RD start: an MKV / AVI the browser's own player cannot open (every iPhone) goes to the built-in engine at once:
        // the <video> failed it with a network-like error, which was read as a dead host (fresh address, next link)
        startLink(o.url, o.mime, at0);
        return;
      }
      const card0 = () => { if (alive()) { perfMark('error', 'link'); errCard('open', (r && r.text) || t('pl_fail'), '', at0, r && r.more); } };
      let left = 0;
      try { left = r && r.stop ? 0 : Number(o.links && o.links.left ? o.links.left() : 0) || 0; } catch (e) { left = 0; }
      if (left > 0 && canSwitch()) {
        s.afterSwitch = card0;
        if (!(await switchLink((r && r.bad) || '', at0, {text: r && r.text}))) card0();
      } else if (!(r && r.stop) && !(r && r.more) && o.autoAlt && o.alt) { const a = o.alt; s.failed = true; say(t('pl_next_try')); leave(() => a()); } else card0();
    }
    // ---------- 6.7.4: the next link without leaving the player (o.links, see sources.js linkChain)
    let swCtl = null;
    const netUp = () => { try { return G.navigator.onLine !== false; } catch (e) { return true; } };
    const canSwitch = () => !!(o.links && typeof o.links.next === 'function' && !s.linksDone && !s.linksOff && !s.live);
    // the position this player was asked to start at: an earlier move, or the resume point
    const toPart = (i) => switchLink('part', 0, {nx: {tg: Object.assign({}, o.tg, {part: i, at: 0}), size: o.size, bitrate: o.bitrate}});      // V10 FORMS
    const wantAt = () => (seqOf(o) ? o.tg.at || 0 : s.swAt > 0 ? s.swAt : (rp && s.resumed ? rp.t : 0));
    // the viewer said stop: no more moves by itself in this player; the card of the failure with every way out
    function cancelSwitch() {
      const c = swCtl;
      if (!c) return;
      swCtl = null; s.switching = false; s.linksDone = true; s.linksOff = true;
      try { c.abort(); } catch (e) { /* done */ }
      say(''); spin.hidden = true;
      if (s.afterSwitch) s.afterSwitch(); else hideCard();
    }
    s.cleanup.push(() => { const c = swCtl; swCtl = null; if (c) { try { c.abort(); } catch (e) { /* done */ } } });
    // -> true: handled (the next link starts, or the viewer cancelled and sees the card, or the player is gone);
    //    false: no link is left - the caller shows its card
    // 7.1 (start within 5 s): sw.fast = a promotion by the start controller (startctl.js) - no switch card, and the AI
    // engine (when on) restarts on the new link while the pre-roll stays up with its cap (F9)
    // V10 U4: sw.nx = a link the viewer chose in the source strip, already resolved (stripGo): nothing is asked here
    async function switchLink(why, at, sw) {
      const own = (sw && sw.nx) || null;
      if ((!own && !canSwitch()) || s.switching) return false;
      if (s.jumpCtl) { const c = s.jumpCtl; s.jumpCtl = null; s.jumpRow = null; c.abort(); }
      if (own) { s.linksDone = false; s.linksOff = false; hideCard(); }
      const fast = !!(sw && sw.fast), sq = seqOf(o);
      if (sq && why !== 'part' && at > 0) at += sq.before;      // (the place in the whole film)
      const ctl = new AbortController();
      swCtl = ctl; s.switching = true; s.failed = true;
      const keepPre = fast && s.pre && s.pre.active();
      if (!keepPre) preCancel();
      s.wdGen = (s.wdGen || 0) + 1;                   // the watchdog and the pending seeks of the failed link end here
      if (s.netSet) { v.removeEventListener('loadedmetadata', s.netSet); s.netSet = null; s.netWait = false; }
      if (s.stallFlush) s.stallFlush();               // 11.14.11: the stall line of the link that is left
      s.linkGen++;                                    // a check of the failed link (o.pre) has nothing to say any more
      perfMark('switch', why);
      subsUnbind();                                   // before the file and its hls object go
      dropCompat(); dropEmbed();
      if (s.hls) { try { s.hls.destroy(); } catch (e) { /* gone */ } s.hls = null; }
      try { v.pause(); v.removeAttribute('src'); v.load(); } catch (e) { /* nothing loaded */ }
      big.hidden = true; bigTxt.hidden = true; spin.hidden = false;
      const tell = (x) => { if (!alive() || swCtl !== ctl) return; say(x); const p = s.cardKind === 'switch' ? card.querySelector('p') : null; if (p) p.textContent = x; };
      const why0 = sw && sw.text ? sw.text + ' · ' : '';       // RD start: why the pressed link was left stays on the card
      if (!fast && !own) showCard({kind: 'switch', text: t('pl_next_try'), buttons: [{label: t('pl_cancel'), pri: true, act: cancelSwitch}]});
      if (why0) tell(why0 + t('pl_next_go'));
      // 7.1 (cross-check): every move, not only a fast one - the engine read the dead link (its src), so it starts again
      // on the new one; before this a slow failover left it listening to the link that had failed
      const engWas = !!s.engOn, rearm = !!s.preAgain && !s.started && !s.preDone && !s.pre;   // 11.9.0: (preCancel re-armed the first pre-roll)
      const engSelf = engWas && s.aiAuto != null && s.aiAuto === s.pickSeq && !s.emb.man;     // 24/12: the engine had started by itself
      s.preAgain = false;
      if (engWas) engStop();
      let nx = own;
      if (!own) try { nx = await o.links.next(why, {signal: ctl.signal, onTry: (n, of) => tell(why0 + t('pl_switch', n, of))}); } catch (e) { nx = null; }
      if (!alive() || swCtl !== ctl) return true;
      swCtl = null; s.switching = false;
      if (s.cardKind === 'switch') hideCard();
      if (!nx || !(nx.url || nx.tg || nx.embed)) { s.linksDone = true; say(''); spin.hidden = true; return false; }
      // 7.1 (fix): the row is resolved now; a Telegram / embed row opens slowly and must not count as "no link yet"
      if (fast) stSig('resolved', {kind: nx.embed ? 'embed' : nx.tg ? 'tg' : 'file'});
      const label = why === 'part' ? '' : own ? V10T('sp_go') : t('pl_switch', nx.n || 2, nx.of || nx.n || 2);
      if (label) flash(label);
      say(label);
      // the stream of the failed Telegram file is closed; the new source takes every per-link mark from the start
      if (s.tgh && s.tgp) { const old = s.tgh; s.tgh = null; try { s.tgp.close(old.key); } catch (e) { /* gone */ } }
      s.failed = false; s.freshDone = false; s.engFail = ''; s.prog = 0; s.started = false; s.tgRetryNew = false; s.playT0 = 0; s.goodNoted = false; s.afterSwitch = null;
      setProbe(nx.probe);
      s.swAt = at > 0 ? at : 0;
      if (s.swAt > 0) s.zeroAsk = false;
      o.url = nx.url || ''; o.tg = nx.tg || null; o.mime = nx.mime || ''; o.embed = nx.embed || null; o.probe = nx.probe || null; o.pre = nx.pre || null;
      // 7.2 livecheck fix: a P2P link the player moved to also leaves the engine's swarm when the player is left
      if (nx.p2p && typeof nx.close === 'function') { const c = nx.close; s.cleanup.push(() => { try { c(); } catch (e) { /* gone */ } }); }
      if (nx.size != null) o.size = nx.size;
      if (nx.bitrate != null) o.bitrate = nx.bitrate;
      if (o.meta && nx.release) o.meta = Object.assign({}, o.meta, {release: nx.release, embeddedHe: !!nx.embeddedHe});
      if (o.embed) openEmbed(); else if (o.tg) openTg(); else startLink(o.url, o.mime, s.swAt);
      // 11.9.0: not when the first pre-roll was given back (preCancel): its gate starts the engine with the hold at play()
      // 24/12 (owner): an engine that had started by itself is not started again blind on the new link: the new file's own
      // tracks are read first (it may carry one in the language) - aiLate starts it once biNow says none (the sources of this
      // title were already asked: s.subsDec stays 'ai'); the viewer's own AI goes on at once, as before
      if (engWas && alive() && !(rearm && !o.embed)) {
        if (engSelf) { clearInterval(s.aiLateT); s.aiLateT = 0; aiLate(); }
        else { try { engStart(s.swAt || 0); } catch (e) { /* the 6.7 path */ } }
      }
      if (fast) perfMark('promote', why);
      return true;
    }
    // what plays is not the film (far too short for it): the next link before a second of it is shown
    function phCheck() {
      if (seqOf(o) || !canSwitch() || s.switching || s.failed || typeof o.links.judge !== 'function') return false;
      const d = v.duration;
      if (!(d > 0) || !isFinite(d)) return false;
      let why = '';
      try { why = o.links.judge({duration: d}) || ''; } catch (e) { why = ''; }
      if (!why) return false;
      const at = keepAt({started: s.started, placeholder: true, pos: s.pos(), want: s.swAt > 0 ? s.swAt : (rp ? rp.t : 0), zero: s.zeroAsk});
      s.afterSwitch = () => errCard('media', t('pl_ph'), '', at);
      switchLink(why, at).then((done) => { if (!done && alive() && s.afterSwitch) s.afterSwitch(); });
      return true;
    }
    // it plays, but half of it: no picture (HEVC in a browser without it) or no sound (AC3 / DTS)
    let softDone = false;
    on(v, 'loadstart', () => { s.softSt = null; });   // 11.14.6: a new load (a network retry) counts its own playing time
    function softCheck() {
      // 11.6.0: not while an engine (compat / the app's player) draws the picture: its videoWidth can read 0 (a bridge that
      // reports no size) and the built-in engine was attached over a film that played
      // 11.14.6: 4 s of THIS link really playing (softPlayed), not a clock past 4 s: a film resumed at 40:00 was judged on
      // its first frame, the sound counter still 0 (the owner's car 23/12: the built-in engine tried 0.9 s after the start)
      if (softDone || !alive() || s.failed || s.embed || s.compat || v.paused || s.live) return;
      const played = softPlayed(s.softSt || (s.softSt = {}), s.wdGen, Date.now());
      if (played < SOFT_MS || !(v.currentTime > 0)) return;
      const audioOnly = /^audio\//.test(s.mime || '');
      let kind = '';
      if (!audioOnly && v.videoWidth === 0 && v.readyState >= 2) kind = 'nopicture';
      // 6.6.1: WebKit has neither counter; a sound track the file has but WebKit lists none of is a weak sign
      else if (!v.muted && v.volume > 0 && !s.hls && !s.compat && v.audioTracks && v.audioTracks.length === 0 && typeof v.webkitAudioDecodedByteCount !== 'number' && v.mozHasAudio === undefined &&
               s.sniff && s.sniff.audio && s.sniff.audio.length) kind = 'nosound';
      else if (!v.muted && v.volume > 0 && ((typeof v.webkitAudioDecodedByteCount === 'number' && v.webkitAudioDecodedByteCount === 0 && v.webkitVideoDecodedByteCount > 0) || v.mozHasAudio === false) && !s.hls) kind = 'nosound';
      if (played > 3 * SOFT_MS) softDone = true;
      if (!kind) return;
      softDone = true;
      const softCard = () => diagnose().then((probe) => {
        if (!alive() || s.failed) return;
        if (probe && probe.sniff) s.sniff = probe.sniff;
        const sn = s.sniff || {};
        if (kind === 'nosound' && !(sn.audio && sn.audio.length)) return;       // a silent file, or nothing is known: no false alarm
        const name = kind === 'nopicture' ? (CODEC_NAME[sn.video] || sn.video || '?') : ((sn.audio || []).map((a) => CODEC_NAME[a] || a).join(' + ') || '?');
        const buttons = [{label: t('pl_keep'), pri: true}];
        if (o.alt) buttons.push({label: t('pl_next_link'), act: () => { const a = o.alt; leave(() => a()); }});
        if (o.back) buttons.push({label: t('pl_other'), act: () => { const b = o.back; leave(() => b()); }});
        tgButtons('soft').forEach((b) => buttons.push(b));
        elsewhereButtons().forEach((b) => buttons.push(b));
        showCard({kind: 'soft', text: t(kind === 'nopicture' ? 'pl_nopicture' : 'pl_nosound', name), buttons});
      });
      // half a film (no picture / no sound) is not playing it: the built-in engine first, the notice only if it cannot
      if (!s.compatTried && !s.hls && !s.live) tryCompat(v.currentTime).then((ok) => { if (!ok && alive()) softCard(); }); else softCard();
    }
    // 6.1: a file that loads but never starts - no error, the clock stays at 0 (WebM VP9 / Opus in WebKit) - goes to the
    // built-in engine like a file the browser refuses. Only when data is there (not a slow network) for ~8 s.
    let stuckN = 0;
    const stuckT = setInterval(() => {
      if (!alive() || s.failed || s.compat || s.embed || s.compatTried || s.hls || s.live || v.paused || v.seeking) { stuckN = 0; return; }
      let ahead = 0;
      try { for (let i = 0; i < v.buffered.length; i++) ahead = Math.max(ahead, v.buffered.end(i)); } catch (e) { /* none */ }
      // 6.1.5: no clearInterval here - the watchdog in start() handles the network case
      if (v.currentTime < 0.3 && v.readyState >= 1 && ahead > 1.5) { if (++stuckN >= 4) { stuckN = 0; tryCompat(0).then((ok) => { if (!ok && alive() && !s.failed && !s.compat && v.error) fail('media', {code: v.error.code}); }); } } else stuckN = 0;
    }, 2000);
    s.cleanup.push(() => clearInterval(stuckT));

    // ---------- the source
    function start(url, mime, at) {
      if (!alive()) return;
      s.url = url; s.mime = mime || '';
      s.failed = false; softDone = false;
      s.atAsk = at > 0 ? at : 0;
      dropCompat(); dropEmbed();
      if (url !== s.compatUrl) { s.compatTried = false; s.compatUrl = url; }
      if (s.hls) { try { s.hls.destroy(); } catch (e) { /* gone */ } s.hls = null; }
      embWatch();                                     // 24/12: this link's own tracks are watched from its start (biNow)
      spin.hidden = false;
      s.netTries = 0; s.wdGen = (s.wdGen || 0) + 1;
      // 6.2.1: a network-retry seek of the previous source must not land on this one
      if (s.netSet) { v.removeEventListener('loadedmetadata', s.netSet); s.netSet = null; s.netWait = false; }
      // 6.1.5: iPhone / iPad play HLS themselves (hls.js there stalls)
      const iosHls = (/iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1)) && !!v.canPlayType('application/vnd.apple.mpegurl');
      // 6.2.1: the resume seek belongs to this start() only (gen): a source switch before the metadata drops it
      const begin = () => {
        if (at > 0) {
          const gen = s.wdGen;
          // 6.7.5: the place was asked for right after v.src (srcAt); here only when that did not take (off by > 2 s)
          const set = () => { if (!alive() || s.wdGen !== gen || s.atOff === gen) return; try { if (Math.abs((v.currentTime || 0) - at) > 2) v.currentTime = at; } catch (e) { /* later */ } perfMark('resume_seek'); };
          if (v.readyState >= 1) set();
          else { v.addEventListener('loadedmetadata', set, {once: true}); s.cleanup.push(() => v.removeEventListener('loadedmetadata', set)); }
          // Safari's own HLS may ignore a seek made at loadedmetadata: once more at canplay when it did not take
          if (isHlsUrl(url, mime) && iosHls) {
            // 6.5: never after the viewer moved (resume card "Start from beginning", seek bar, keys): s.userSeek
            s.userSeek = false;
            const again = () => { if (!alive() || s.wdGen !== gen || s.userSeek) return; try { if (Math.abs(v.currentTime - at) > 2) v.currentTime = at; } catch (e) { /* later */ } };
            v.addEventListener('canplay', again, {once: true}); s.cleanup.push(() => v.removeEventListener('canplay', again));
          }
        }
        play();
      };
      // 6.7.5 (A4): a plain file is asked for at the resume point before its first byte arrives, so the browser's first
      // range request is the right one (no load at 0 and a second one after the seek)
      stBegin();
      let host = '';
      try { host = new URL(url, location.href).host; } catch (e) { host = ''; }
      stSig('src_set', {host});
      const srcAt = () => { perfMark('src_set', host.split('.')[0]); if (at > 0) { try { v.currentTime = at; } catch (e) { /* at loadedmetadata */ } } firstFrameOf(); };
      if (isHlsUrl(url, mime) && (iosHls || s.nativeHls === url)) { v.src = url; perfMark('src_set'); firstFrameOf(); begin(); watch(); }
      else if (isHlsUrl(url, mime)) {
        ensureHls().then((Hls) => {
          if (!alive() || s.url !== url) return;
          if (Hls && Hls.isSupported()) {
            // 5.1, weak connections: start from what this device's line gave last time (1 Mbit/s when nothing is known,
            // never the top level first), go up carefully and down quickly, hold a long buffer, and keep asking for a
            // segment that did not arrive instead of giving up on the film
            let lastBw = 0;
            try { lastBw = Number(TN.get('net_bw', 0)) || 0; } catch (e) { /* no saved value */ }
            // 6.1.6: a weak line (under 2 Mbit/s) holds a longer forward buffer to ride out drops; the resume point goes
            // to hls.js as startPosition so the first segment fetched is the right one (no fetch-at-0-then-seek);
            // startFragPrefetch asks for the first segment while the codecs are still being set up
            const weak = lastBw > 0 && lastBw < 2000000;
            // 6.7.5 (A10): with a measured line the first segment is not spent on a bandwidth test at the lowest level
            const h = new Hls(Object.assign({enableWorker: true, capLevelToPlayerSize: true, startLevel: -1, lowLatencyMode: false, startFragPrefetch: true, testBandwidth: !(lastBw > 0),
              startPosition: at > 0 ? at : -1,
              abrEwmaDefaultEstimate: Math.max(300000, Math.min(lastBw || 1000000, 8000000)), abrBandWidthFactor: 0.8, abrBandWidthUpFactor: 0.6,
              maxBufferLength: weak ? 90 : 60, maxMaxBufferLength: weak ? 240 : 180, backBufferLength: 30, maxBufferHole: 0.5, nudgeMaxRetry: 12,
              fragLoadingMaxRetry: 8, fragLoadingRetryDelay: 800, fragLoadingMaxRetryTimeout: 16000,
              manifestLoadingMaxRetry: 6, manifestLoadingRetryDelay: 800, levelLoadingMaxRetry: 6, levelLoadingRetryDelay: 800}, chan ? chHls(Hls) : {}));
            s.hls = h;
            let netTries = 0, mediaTries = 0, stalls = [];
            const keepBw = () => { try { const b = Math.round(h.bandwidthEstimate || 0); if (b > 50000) TN.put('net_bw', b); } catch (e) { /* not kept */ } };
            h.on(Hls.Events.FRAG_BUFFERED, () => { netTries = 0; if ((h._tnN = (h._tnN || 0) + 1) % 5 === 0) keepBw(); });   // 11.6.0: six retries per drop, not per film
            h.on(Hls.Events.ERROR, (ev, d) => {
              if (!alive()) return;
              // the picture stopped to wait three times within a minute: one level lower for the rest of this video
              // (a lower picture that keeps playing is better than a sharp one that stops)
              if (d && !d.fatal && d.details === 'bufferStalledError') {
                const now = Date.now();
                stalls = stalls.filter((x) => now - x < 60000); stalls.push(now);
                if (stalls.length >= 3 && h.levels && h.levels.length > 1 && h.autoLevelEnabled) {
                  const cur = h.currentLevel >= 0 ? h.currentLevel : h.loadLevel;
                  if (cur > 0) { h.autoLevelCapping = cur - 1; stalls = []; flash(t('pl_slow_down')); }
                }
                return;
              }
              if (!d || !d.fatal) return;
              // the page may not read this address (no CORS: an error without any status): the browser's own HLS asks without that rule
              if (d.type === Hls.ErrorTypes.NETWORK_ERROR && !(d.response && d.response.code) && !s.started && s.nativeHls !== url && netUp() && (chan || netTries > 1) && v.canPlayType('application/vnd.apple.mpegurl')) {
                s.nativeHls = url; s.hls = null;
                try { h.destroy(); } catch (e) { /* gone */ }
                v.src = url; perfMark('src_set'); firstFrameOf(); play();
                return;
              }
              // a dropped connection: asked again after 1, 2, 4 ... seconds (six times) before the error card
              if (d.type === Hls.ErrorTypes.NETWORK_ERROR && netTries < (chan && !s.started ? 0 : 6) && !/manifestParsing/i.test(d.details || '')) {
                const wait = Math.min(16000, 1000 * Math.pow(2, netTries++));
                spin.hidden = false;
                setTimeout(() => { if (alive() && s.hls === h) { try { h.startLoad(); } catch (e) { fail('media', {hls: 'network'}); } } }, wait);
                return;
              }
              // 11.6.0: a decode error: recoverMediaError (a fresh decoder from the last key frame), the second time with the
              // sound codec swapped (hls.js's own advice for mp4a.40.2 / .5 mix-ups), then the app's player / the error path
              if (d.type === Hls.ErrorTypes.MEDIA_ERROR && mediaTries < 2) {
                try { if (mediaTries++ === 1 && typeof h.swapAudioCodec === 'function') h.swapAudioCodec(); h.recoverMediaError(); perfMark('hls_recover', String(mediaTries)); return; } catch (e) { /* give up */ }
              }
              fail('media', {hls: d.type === Hls.ErrorTypes.NETWORK_ERROR ? 'network' : 'media', status: (d.response && d.response.code) || 0, parse: /manifestParsing/i.test(d.details || '')});
            });
            // 6.1.6: hls.js already starts at the resume point (startPosition), so no second seek here
            h.on(Hls.Events.MANIFEST_PARSED, (ev, d) => {
              if (!alive()) return;
              perfMark('manifest');
              // 7.1 (F24): the first level fits the line - the highest with bitrate <= bw / 4, else the lowest
              const SC = stc();
              if (SC && lastBw > 0 && d && d.levels && d.levels.length > 1) { try { const lv = SC.hlsStartLevel(d.levels, lastBw); h.startLevel = lv; h.nextLoadLevel = lv; } catch (e) { /* hls.js decides */ } }
              play();
            });
            h.on(Hls.Events.LEVEL_LOADED, (ev, d) => { if (d && d.details && d.details.live && !s.live) { s.live = true; draw(); } });
            h.loadSource(url);
            h.attachMedia(v); perfMark('src_set'); firstFrameOf(); watch();          // 6.1.7: the watchdog covers hls.js too
          } else { v.src = url; perfMark('src_set'); firstFrameOf(); begin(); watch(); }        // Safari / iOS / TVs with their own HLS
        });
      } else { v.src = url; srcAt(); begin(); watch(); }
    }
    // 11.6.0: the engine preference of this device (enginePrefOf): Settings 'player_engine', the app's device profile
    const engPref = () => {
      let dev = null;
      try { dev = G.TNDevice && typeof G.TNDevice.profile === 'function' ? G.TNDevice.profile() : (G.TeleNovaNative && G.TeleNovaNative.device) || null; } catch (e) { dev = null; }
      // a broadcast with the AI subtitles on: hls.js, whose pieces the AI hears (the app's player keeps them to itself)
      if (s.live && isHlsUrl(s.url, s.mime) && aiWanted() && aiKeys()) return 'web';
      return enginePrefOf('auto', dev || {}, !!(G.TeleNovaNative && G.TeleNovaNative.player && G.TeleNovaNative.player.v >= 1), /Android/.test(UA));
    };
    // 11.6.0: DNS + TLS to the stream's host start now (one hint per host): the first byte comes sooner after v.src
    const preHosts = {};
    function preconnect(url) {
      try {
        const u = new URL(url, location.href);
        if (!/^https?:$/.test(u.protocol) || u.origin === location.origin || preHosts[u.origin]) return;
        preHosts[u.origin] = 1;
        const l = doc.createElement('link'); l.rel = 'preconnect'; l.href = u.origin;
        if (isHlsUrl(url, s.mime)) l.crossOrigin = 'anonymous';         // hls.js reads without credentials; a <video> with them
        doc.head.appendChild(l);
        s.cleanup.push(() => { try { l.remove(); } catch (e) { /* gone */ } });
      } catch (e) { /* a hint only */ }
    }
    // ---------- 6.7.5 (A2 / A3): the engine by what is already known about the link; nothing waits before it
    const nativeSvc = async () => {
      try {
        const b = G.TeleNovaNative && G.TeleNovaNative.player;
        if (!b || !(b.v >= 1)) return null;
        const np = G.TNNPlay || (await TN.provider('nativeplay').catch(() => null));      // web/nativeplay.js
        if (!np || typeof np.supported !== 'function' || !np.supported() || typeof np.attach !== 'function') return null;
        return {np, caps: typeof np.caps === 'function' ? await np.caps() : null};
      } catch (e) { return null; }
    };
    // the app's own player (P1, only where the shell has the bridge): the same handle as the built-in engine
    async function tryNative(nat, at) {
      const url = s.url, gen = s.linkGen;
      s.compatBusy = true;
      try {
        hideCard(); spin.hidden = false;
        // V7.0: the AI pre-roll holds the app's player too: it opens paused, and play() below passes the gate
        // 11.6.0: not when the row says the file carries a subtitle track in the viewer's language (embHintNow)
        const hold = !s.preDone && !s.started && !s.live && !!ENG() && !!AIR() && !(embHintNow(true) && !s.emb.man) && aiWanted() && !wantSubHere();
        // 10.0.2: this page's own Telegram stream: the app reads its bytes from the page (TNNPlay.tgRead) instead of an address
        const th = s.tgh && s.tgh.url === url && nat.caps && nat.caps.tg ? {key: s.tgh.key, size: s.tgh.size, mime: s.tgh.mime || '', name: s.tgh.name || ''} : null;
        // 11.6.0: the link's own headers go with it (an add-on's Referer / User-Agent: the WebView could never send them)
        const h = await nat.np.attach(v, new URL(url, location.href).href, {at: at > 0 ? at : 0, live: s.live, mime: s.mime, title: o.title || '', langs: [TN.lang()], paused: hold, tg: th, headers: o.headers || null});
        if (!h || typeof h.detach !== 'function') return false;
        if (!alive() || s.url !== url || s.linkGen !== gen || s.switching) { h.detach(); return true; }
        s.compat = h; s.failed = false; engineUi(true);
        embWatch();                                    // 11.6.0: its subtitle tracks come with its 'ready' (embOn)
        say(''); spin.hidden = true;
        if (hold) play();
        return true;
      } catch (e) { return false; } finally { s.compatBusy = false; }
    }
    // the engines of pickEngine, one after the other; -> true when one of them took the file (or the player moved on)
    async function runOrder(order, at, cp, nat) {
      const url = s.url;
      for (const eng of order) {
        if (!alive() || s.url !== url) return true;
        if (eng === 'video' || eng === 'hls') { start(url, s.mime, at); return true; }   // 11.6.0: 'hls' after the app's player (app first)
        if (eng === 'nshell' && nat && (await tryNative(nat, at))) return true;
        if (eng === 'compat') {
          if (cp && typeof cp.warm === 'function') { try { cp.warm(s.sniff || undefined); } catch (e) { /* the attach loads it */ } }
          if (await tryCompat(at, true)) return true;
        }
      }
      return false;
    }
    async function startLink(url, mime, at) {
      if (!alive()) return;
      const gen = ++s.linkGen, pre = o.pre;
      aiWarm(url, mime, at);                          // 11.4.x: the AI subtitles start reading / hearing now, before play()
      // RD start: an MKV / AVI on an iPhone goes to the built-in engine at once: its own player refuses it with an error
      // that reads like a dead host (a fresh address, the next link, and every MKV link of the list failed the same way)
      if (!s.verdict && IOS_DEV && mkvLike(url, mime) && !v.canPlayType('video/x-matroska')) s.verdict = {play: 'no', why: 'container'};
      const vd = s.verdict, no = !!(vd && vd.play === 'no');
      const bridge = !!(G.TeleNovaNative && G.TeleNovaNative.player && G.TeleNovaNative.player.v >= 1);
      // 11.6.0: a TV box in the app (or the viewer's choice in Settings): the app's own player first for every http(s) stream
      s.url = url; s.mime = mime || '';
      const pref = bridge && linkKind(url) === 'http' ? engPref() : 'web';
      s.appFirst = pref === 'app' ? url : '';
      // the usual case costs nothing: a file the browser plays (or nothing known yet) starts in the <video> at once
      if (pref !== 'app' && (isHlsUrl(url, mime) || (!no && !bridge && !isDashUrl(url, mime)))) {
        perfMark('engine_pick', isHlsUrl(url, mime) ? 'hls' : 'video');
        start(url, mime, at);
        watchPre(pre, url, gen);
        // V12: a link nobody looked into (opened from outside, from the history): its first bytes are read beside the start, so
        // sound or a picture this browser has no decoder for goes to the built-in engine now and not after seconds of silence
        if (!pre && !s.sniff && !chan && !isHlsUrl(url, mime) && linkKind(url) === 'http') diagnose().then((p) => {
          if (!alive() || s.linkGen !== gen || s.url !== url || s.sniff || !p || !p.sniff) return;
          s.sniff = p.sniff; s.verdict = p.verdict || null;
          if (s.verdict && s.verdict.play === 'no') engineNow();
        });
        return;
      }
      // a known "the browser cannot": v.src is never set
      s.url = url; s.mime = mime || ''; s.failed = false; s.atAsk = at > 0 ? at : 0;
      dropCompat(); dropEmbed();
      if (s.hls) { try { s.hls.destroy(); } catch (e) { /* gone */ } s.hls = null; }
      s.compatTried = false; s.compatUrl = url;
      embWatch();                                     // 24/12: this link's own tracks are watched from its start (biNow)
      s.wdGen = (s.wdGen || 0) + 1;
      spin.hidden = false;
      s.picking = gen;                                // engineNow() stays away while this start chooses
      watchPre(pre, url, gen);
      let took = false;
      if (pref !== 'app') preconnect(url);            // 11.6.0: the host's connection opens while the engines are asked
      try {
        // 11.6.0: both asked at once (they were asked one after the other: every start in the app waited for both)
        const both = await Promise.all([TN.provider('compat').catch(() => null), bridge ? nativeSvc() : null]);
        const cp = both[0], nat = both[1];
        if (!alive() || s.linkGen !== gen || s.url !== url || s.failed || s.switching) return;
        const order = pickEngine({sn: s.sniff, vd: s.verdict, url, mime, live: s.live, tv, pref, native: nat && nat.caps, compat: !!(cp && cp.supported()), cors: bytesOk(url, s.probe, ORIGIN), bad: engBad(engSig(s.sniff, url))});
        perfMark('engine_pick', order[0] === 'none' ? 'none_' + (cp ? (cp.supported() ? 'cors' : 'unsup') : 'nolib') : order[0]);
        took = await runOrder(order, at, cp, nat);
      } finally { if (s.picking === gen) s.picking = 0; }
      if (took) return;
      if (!alive() || s.linkGen !== gen || s.url !== url || s.failed || s.switching) return;
      s.compatTried = true;                           // nothing here plays it: the message, the next link
      fail('media', {code: 4, cant: true});
    }
    // the browser started a file that the check now says it cannot play: the engine takes it from the same place
    async function engineNow() {
      if (!alive() || s.compat || s.compatTried || s.compatBusy || s.failed || s.switching || s.embed || s.hls || tv || s.picking === s.linkGen) return;
      const url = s.url, gen = s.linkGen;
      const cp = await TN.provider('compat').catch(() => null);
      if (!alive() || s.linkGen !== gen || s.url !== url || s.compat || s.compatTried || s.compatBusy || s.failed || s.switching) return;
      // 10.0.2: where the app has its own player, a late "the browser cannot" (the link test, the Telegram head) goes there first
      const nat = G.TeleNovaNative && G.TeleNovaNative.player && G.TeleNovaNative.player.v >= 1 ? await nativeSvc() : null;
      if (!alive() || s.linkGen !== gen || s.url !== url || s.compat || s.compatTried || s.compatBusy || s.failed || s.switching) return;
      const tgOwn = !!(s.tgh && s.tgh.url === url);
      const natOk = !!(nat && nat.caps && (!tgOwn || nat.caps.tg));
      let order = pickEngine({sn: s.sniff, vd: s.verdict, url, mime: s.mime, live: s.live, tv, native: natOk ? nat.caps : null, compat: !!(cp && cp.supported()), cors: bytesOk(url, s.probe, ORIGIN), bad: engBad(engSig(s.sniff, url))});
      const at = s.pos() > 0 ? s.pos() : s.atAsk;
      if (order[0] === 'nshell') {
        perfMark('engine_pick', 'nshell');
        if (await tryNative(nat, at)) return;
        if (!alive() || s.url !== url || s.compat) return;
        order.shift();
        if (order[0] === 'video') order.shift();
        if (!order.length) order = ['none'];
      }
      if (order[0] === 'compat') {
        perfMark('engine_pick', 'compat');
        if (typeof cp.warm === 'function') { try { cp.warm(s.sniff || undefined); } catch (e) { /* the attach loads it */ } }
        if (!(await tryCompat(at, true)) && alive() && s.url === url && !s.failed && !s.compat) fail('media', {code: 4});
      } else if (order[0] === 'none' && !s.started) {
        s.compatTried = true; s.wdGen = (s.wdGen || 0) + 1;
        try { v.pause(); v.removeAttribute('src'); v.load(); } catch (e) { /* nothing loaded */ }
        fail('media', {code: 4});
      }
    }
    // o.pre: the check that still runs while the link starts. The picture stays covered until it answers (800 ms at
    // most), so a stand-in video is not shown for a moment before the player moves on.
    function watchPre(pre, url, gen) {
      if (!pre || typeof pre.then !== 'function') return;
      root.classList.add('pl-prewait');
      s.prePend = {url, p: pre};
      let tm = 0;
      const show = () => { clearTimeout(tm); root.classList.remove('pl-prewait'); };
      tm = setTimeout(show, 800);
      s.cleanup.push(show);
      pre.then((r) => {
        show();
        if (s.prePend && s.prePend.p === pre) s.prePend = null;
        if (!alive() || s.linkGen !== gen || s.url !== url || !r) return;
        const p = r.probe;
        if (p && p.sniff) { s.sniff = p.sniff; s.verdict = p.verdict || null; }
        if (p) s.probe = p;
        if (r.state === 'good' || (p && p.ok === true)) { s.alive = {ok: true, at: Date.now()}; s.prog = (s.prog || 0) + 1; }
        if (p && p.ok === true && o.links && o.links.race) stSig('bytes', {n: 131072});      // V10 P6: the host answered: no "no first byte" move
        if (r.state === 'bad') { preBad(r.why || (p && p.why) || 'failed'); return; }
        if (s.verdict && s.verdict.play === 'no') engineNow();
      }, show);
    }
    // the link is a stand-in video or does not answer: the next one, before a second of it is shown
    function preBad(why) {
      if (!alive() || s.failed || s.switching) return;
      const at = keepAt({started: false, pos: 0, want: wantAt() || s.atAsk, zero: s.zeroAsk});
      const text = /placeholder|tiny|short/.test(String(why)) ? t('pl_ph') : t('pl_err_dead');
      const stop = () => { s.failed = true; s.wdGen = (s.wdGen || 0) + 1; dropCompat(); try { v.pause(); v.removeAttribute('src'); v.load(); } catch (e) { /* nothing loaded */ } big.hidden = true; bigTxt.hidden = true; };
      if (netUp() && canSwitch()) {
        s.afterSwitch = () => errCard('media', text, '', at);
        switchLink(why, at).then((done) => { if (!done && alive()) { stop(); if (s.afterSwitch) s.afterSwitch(); else errCard('media', text, '', at); } });
        return;
      }
      stop();
      if (!s.started && o.autoAlt && o.alt && !s.linksOff && (!o.links || (typeof o.links.more === 'function' && o.links.more()))) {
        flash(t('pl_next_try')); const a = o.alt; setTimeout(() => { if (alive()) leave(() => a()); }, 900); return;
      }
      errCard('media', text, '', at);
    }
    // 6.1.5: one watchdog per start(): no progress before the first frame (20 s, Telegram 40 s) or a clock that stands
    // still while playing (25 s: one reload from the same place, then the error card)
    function watch() {
      const gen = s.wdGen, tg = !!s.tgh;
      let mark = -1, since = Date.now(), retried = false;
      const quiet = chan ? 12000 : tg ? 40000 : canFresh() || (s.freshDone && !s.prog) ? 10000 : 20000;   // RD start: 10 s without one byte -> the same link from a new address
      const st = {mark: null, since: 0, nudged: false, retried: false};
      const sig = () => { let b = 0; try { for (let i = 0; i < v.buffered.length; i++) b = Math.max(b, v.buffered.end(i)); } catch (e) { /* none */ } return v.currentTime + '|' + b + '|' + (s.tgRead || 0) + '|' + (s.prog || 0); };
      const wd = setInterval(() => {
        if (!alive() || s.wdGen !== gen) { clearInterval(wd); return; }
        // 6.1.5: also idle during blocked autoplay (paused / big play button) and a compat attach; a network reload keeps counting
        if (s.failed || s.compat || s.embed || s.compatBusy || doc.hidden || s.netBusy || (v.paused && !s.netWait) || !big.hidden || (s.started && v.seeking) || (s.pre && s.pre.active())) { mark = -1; since = Date.now(); st.mark = null; st.since = 0; return; }
        const now = Date.now();
        if (!s.started) {
          const k = sig();
          if (k !== mark) { mark = k; since = now; return; }
          if (now - since >= quiet) { clearInterval(wd); fail('media', {code: 2}); }
          return;
        }
        if (!st.since) { st.since = since; st.mark = mark; }
        const act = stallStep(st, now, v.currentTime);
        mark = st.mark; since = st.since;
        if (chan && act && act !== 'nudge') { clearInterval(wd); fail('media', {code: 2}); return; }      // V12: a broadcast is opened again, not read again
        if (act === 'nudge') {
          const at = v.currentTime;
          if (chan && liveEdge() - at > 3) { goLive(true); return; }
          try { if (s.hls) s.hls.startLoad(at); else v.currentTime = at + 0.1; } catch (e) { /* the reload at 25 s */ }
          return;
        }
        if (!act) return;
        if (act === 'reload' && !retried) {
          retried = true;
          const at = v.currentTime; spin.hidden = false;
          if (s.hls) { try { s.hls.recoverMediaError(); s.hls.startLoad(at); } catch (e) { /* the card next round */ } play(); return; }
          try { v.load(); } catch (e) { /* reloaded below */ }
          const set = () => { if (!alive() || s.wdGen !== gen) return; try { v.currentTime = at; } catch (e) { /* later */ } play(); };
          if (v.readyState >= 1) set(); else v.addEventListener('loadedmetadata', set, {once: true});
          return;
        }
        clearInterval(wd); fail('media', {code: 2});
      }, 2000);
      s.cleanup.push(() => clearInterval(wd));
    }
    // 6.5.1: -> true when the engine took (or is taking) this Telegram stream; false: the <video> path as before
    // 6.7.5: what the first part of a Telegram file says ({sn, vd}, or null). h.head: the part a link test already read
    // (tgplay keeps it); otherwise part 0 through the stream's own cache - one read either way
    async function tgSniff(h) {
      const src = await TN.provider('sources').catch(() => null);
      if (!src || !src.sniff || !alive() || s.tgh !== h) return null;
      let head = h.head || null;
      if (!head) { if (!s.tgp.probe) return null; head = (await s.tgp.probe({key: h.key})).head; }
      if (!alive() || s.tgh !== h) return null;
      const sn = src.sniff(head), vd = src.verdict(sn, (m) => !!v.canPlayType(m));
      s.sniff = sn; s.verdict = vd; s.alive = {ok: true, at: Date.now()};
      perfMark('sniff');
      return {sn, vd};
    }
    // 10.0.2: the app's own player takes a Telegram file the browser cannot play (MKV / HEVC / AC3 ...): nothing is
    // downloaded first, the app asks this page for the parts it needs (web/nativeplay.js tgRead). Only where the app says tg:true.
    async function directNative(h, at) {
      try {
        if (!(G.TeleNovaNative && G.TeleNovaNative.player && G.TeleNovaNative.player.v >= 1)) return false;
        const nat = await nativeSvc();
        if (!nat || !nat.caps || !nat.caps.tg || !alive()) return false;
        const x = await tgSniff(h);
        if (!alive()) return true;
        if (!x || !x.vd || x.vd.play !== 'no') return false;
        const order = pickEngine({sn: x.sn, vd: x.vd, url: h.url, mime: h.mime || '', live: false, tv, native: nat.caps, compat: false, cors: true});
        if (order[0] !== 'nshell') return false;
        s.url = h.url; s.mime = h.mime || ''; s.failed = false; s.compatTried = false; s.compatUrl = h.url;
        s.wdGen = (s.wdGen || 0) + 1;
        perfMark('engine_pick', 'nshell');
        return await tryNative(nat, at);
      } catch (e) { return false; }
    }
    async function directCompat(h, at) {
      try {
        const cp = await TN.provider('compat').catch(() => null);
        if (!cp || !cp.supported() || !alive()) return false;
        if (typeof cp.warm === 'function') cp.warm();     // the engine script loads while part 0 is sniffed
        const x = await tgSniff(h);
        if (!alive()) return true;
        if (!x || !x.vd || x.vd.play !== 'no' || x.vd.web === false) return false;
        s.url = h.url; s.mime = h.mime || ''; s.failed = false; s.compatTried = false; s.compatUrl = h.url;
        s.wdGen = (s.wdGen || 0) + 1;
        perfMark('engine_pick', 'compat');
        if (!(await tryCompat(at, true)) && alive()) fail('media', {code: 4});
        return true;
      } catch (e) { return false; }
    }
    async function openTg() {
      say(t('pl_loading')); spin.hidden = false;
      const sq = seqOf(o);
      if (sq && o.tg.part === undefined) {            // the part the kept place is in
        const w = s.swAt > 0 ? s.swAt : at0; let i = 0, rest = w;
        while (sq.known && i < sq.list.length - 1 && rest >= sq.list[i].dur) rest -= sq.list[i++].dur;
        o.tg = Object.assign({}, o.tg, {part: i, at: sq.known ? rest : 0});
      }
      const tgp = await TN.provider('tgplay').catch(() => null);
      if (!alive()) return;
      if (!tgp) { fail('open'); return; }
      s.tgp = tgp;
      try {
        // 6.5.1: opening ends within 45 s (connect + the message), with the Telegram card and Retry
        let otm = 0;
        const opening = tgp.open(tgRef(), {onEvent: (ev) => {
          if (!alive() || !ev) return;
          // 7.1 (fix): the start controller hears a FLOOD wait (F13) and the first Telegram part (no false tg_health)
          if (ev.type === 'flood') { const nw = G.performance && performance.now ? performance.now() : Date.now(); stSig('flood', {until: nw + (Number(ev.seconds) || 0) * 1000}); }
          if (ev.type === 'read' && ev.need !== false) stSig('tg_part', {});
          // 9.4.4: once the picture plays, a flood wait is not written over the video (the status line sits where the
          // subtitles are): the reads wait it out by themselves; only the start screen shows it
          if (ev.type === 'flood' && s.tgRead > 0) { if (status.textContent === ev.text) say(''); }
          else if (ev.type === 'flood' || ev.type === 'error') { say(ev.text || ''); poke(); } else if (ev.type === 'read') { if (ev.need !== false) s.tgRead = (s.tgRead || 0) + 1;   // 6.5.1: read-ahead is not progress
            if (status.textContent && !s.subsBusy) say(''); }
        }});
        const h = await Promise.race([opening, new Promise((res, rej) => { otm = setTimeout(() => {
          opening.then((late) => { try { tgp.close(late.key); } catch (e2) { /* gone */ } }, () => {});
          rej(Object.assign(new Error('TGPLAY_TIMEOUT'), {code: 'TGPLAY_TIMEOUT'}));
        }, 45000); })]).finally(() => clearTimeout(otm));
        if (!alive()) { tgp.close(h.key); return; }
        s.tgh = h;
        s.cleanup.push(() => tgp.close(h.key));
        // 6.1.6: the length known -> the file's bitrate sizes Telegram's read-ahead
        say('');
        // 6.5.1: a file this browser cannot play (MKV / HEVC / AC3 on iOS ...) goes straight to the engine: no wait for
        // a WebKit error, part 0 is read once (probe reads through the stream's cache)
        const at = sq ? o.tg.at || 0 : s.swAt > 0 ? s.swAt : at0;       // 6.7.4: a link the player moved to starts where the last one stopped
        const gen0 = ++s.linkGen;
        // 6.7.5 (A5): the MP4 family starts in the <video> at once; its first part is looked at alongside, and only a
        // "the browser cannot" (HEVC without support, AC3 only ...) hands it to the engine - nothing is loaded for a yes
        const fam = isMp4Family(h.name, h.mime);
        if (!fam && h.playable !== 'yes' && ((await directNative(h, at)) || (await directCompat(h, at)))) return;
        if (!alive() || s.linkGen !== gen0) return;
        perfMark('engine_pick', 'video');
        start(h.url, h.mime, at);
        if (fam && h.playable !== 'yes') tgSniff(h).then((x) => { if (x && x.vd && x.vd.play === 'no' && alive() && s.tgh === h && s.linkGen === gen0) engineNow(); }, () => {});
        // 6.2.1: added after start() and tied to its gen, so a compat / source switch never reports a foreign length
        if (typeof tgp.setDuration === 'function') {
          const gen = s.wdGen;
          const dur = () => { if (!alive() || s.wdGen !== gen || s.tgh !== h || s.url !== h.url) return; try { if (isFinite(v.duration) && v.duration > 0) tgp.setDuration(h.key, v.duration); } catch (e) { /* later */ } };
          v.addEventListener('loadedmetadata', dur, {once: true}); s.cleanup.push(() => v.removeEventListener('loadedmetadata', dur));
        }
      } catch (e) {
        if (!alive()) return;
        say('');
        const code = String((e && (e.code || e.message)) || '');
        s.swReload = /TGPLAY_NO_SW_RELOAD/.test(code);
        fail(/TGPLAY_NO_SW/.test(code) ? 'nosw' : /TG_NO_LOGIN|AUTH_KEY|SESSION_REVOKED/.test(code) ? 'login' : 'tg', {text: tgp.errorText ? tgp.errorText(e) : t('pl_fail')});
      }
    }

    // ---------- 6.7.5: the official embedded players (YouTube IFrame API, Dailymotion player) inside this player.
    // web/embedplay.js (self.TNEmbed) makes the engine: eng = {play, pause, seek, time, duration, paused, setRate, rates,
    // setVolume, mute, qualities, setQuality, captions, on, destroy}. Here the <video> element answers for it, the way it
    // does for compat.js: its properties are patched and its events fired, so the toolbar, the keys, the resume point,
    // the watchdogs and subs.js work unchanged. No stream is extracted: the picture is the provider's own player.
    const EMBED_PROPS = ['currentTime', 'duration', 'paused', 'ended', 'volume', 'muted', 'playbackRate', 'readyState', 'videoWidth', 'videoHeight',
      'buffered', 'error', 'play', 'pause', 'seeking'];
    function embedAttach(eng, at) {
      const st = {t: at > 0 ? at : 0, dur: NaN, paused: true, ended: false, vol: v.volume, muted: v.muted, rate: 1, ready: 0, seeking: false, seekAt: 0, err: null, dead: false, q: null};
      const fire = (name) => { if (!st.dead) { try { v.dispatchEvent(new Event(name)); } catch (e) { /* closed */ } } };
      const num = (fn, d) => { try { const x = Number(fn()); return isFinite(x) ? x : d; } catch (e) { return d; } };
      const call = (name, a) => { try { if (typeof eng[name] === 'function') return eng[name](a); } catch (e) { /* the embed is not ready for it */ } return undefined; };
      const meta = () => { if (st.ready < 1) { st.ready = 1; fire('loadedmetadata'); } };
      function sync() {
        if (st.dead) return;
        const d = num(() => eng.duration(), NaN);
        if (d > 0 && d !== st.dur) { st.dur = d; meta(); fire('durationchange'); }
        const x = num(() => eng.time(), st.t);
        if (st.seeking) {                               // the embed still reports the old place for a moment
          // (the engine sets its own clock at once, and a report already on its way can put the old place back:
          // the first 400 ms after a seek say nothing about where the embed is)
          const age = Date.now() - st.seekAt;
          if (age < 1500 && (st.inSeek || age < 400 || Math.abs(x - st.t) > 2)) return;
          st.seeking = false; fire('seeked');
        }
        if (x !== st.t) { st.t = x; fire('timeupdate'); }
        // it runs although no 'playing' was heard (it came before this listener): the same as that event
        if (st.paused && !st.ended && typeof eng.paused === 'function' && num(() => (eng.paused() ? 1 : 0), 1) === 0) nowPlaying();
        // embedplay.js lets the taps through to the service's own player (autoplay refused, sound held, no API): our
        // tap layer steps aside with it, and comes back with it
        if (typeof eng.direct === 'function') tapAside(!!eng.isDirect);
      }
      function nowPlaying() { st.paused = false; st.ended = false; st.err = null; meta(); st.ready = 4; fire('play'); fire('playing'); }
      const on = (ev, fn) => { try { eng.on(ev, fn); } catch (e) { /* an engine without this event */ } };
      const hint = (e) => { tapAside(true, (e && e.text) || t('pl_embed_tap')); };
      on('ready', sync);
      on('time', sync);
      on('blocked', hint); on('needgesture', hint);
      on('rate', (r) => { const x = Number(r); if (x > 0 && x !== st.rate) { st.rate = x; fire('ratechange'); } });
      on('playing', () => { nowPlaying(); sync(); });
      on('pause', () => { if (st.paused) return; st.paused = true; fire('pause'); });
      on('buffering', () => { if (!st.paused) fire('waiting'); });
      on('ended', () => { st.ended = true; st.paused = true; fire('pause'); fire('ended'); });
      on('error', (e) => { if (st.err) return; st.err = {code: 4, message: String((e && (e.message || e.code)) || e || 'embed').slice(0, 120), text: String((e && e.text) || '').slice(0, 300)}; fire('error'); });
      const poll = setInterval(sync, 250);
      const saved = {};
      const def = (name, d) => { saved[name] = Object.getOwnPropertyDescriptor(v, name); Object.defineProperty(v, name, Object.assign({configurable: true, enumerable: true}, d)); };
      def('currentTime', {get: () => st.t, set: (x) => { const to = Math.max(0, Number(x) || 0); st.t = to; st.seeking = true; st.seekAt = Date.now(); fire('seeking'); st.inSeek = true; try { call('seek', to); } finally { st.inSeek = false; } }});
      def('duration', {get: () => st.dur});
      def('paused', {get: () => st.paused});
      def('ended', {get: () => st.ended});
      def('seeking', {get: () => st.seeking});
      def('readyState', {get: () => st.ready});
      def('videoWidth', {get: () => 16});
      def('videoHeight', {get: () => 9});
      def('error', {get: () => st.err});
      def('buffered', {get: () => ({length: 0, start: () => 0, end: () => 0})});
      def('volume', {get: () => st.vol, set: (x) => { st.vol = Math.max(0, Math.min(1, Number(x) || 0)); call('setVolume', st.vol); fire('volumechange'); }});
      def('muted', {get: () => st.muted, set: (x) => { st.muted = !!x; call('mute', st.muted); fire('volumechange'); }});
      // a speed the embed cannot do (Dailymotion has none; YouTube only its own list) is not kept as if it were set
      def('playbackRate', {get: () => st.rate, set: (x) => {
        const want = Number(x) || 1, rs = (() => { const l = call('rates'); return Array.isArray(l) ? l.map(Number) : []; })();
        if (want !== st.rate && !(rs.length && rs.indexOf(want) < 0) && call('setRate', want) !== false) st.rate = want;
        fire('ratechange');
      }});
      def('play', {value: () => { let r = null; try { r = eng.play(); } catch (e) { return Promise.reject(e); } return r && typeof r.then === 'function' ? r : Promise.resolve(); }, writable: true});
      def('pause', {value: () => { call('pause'); }, writable: true});
      call('setVolume', st.vol); call('mute', st.muted);
      const list = (name) => { const l = call(name); return Array.isArray(l) ? l : []; };
      return {eng, time: () => num(() => eng.time(), st.t),
        rates: () => { const r = list('rates').map(Number).filter((x) => x > 0); return r.length ? r : [1]; },
        qualities: () => list('qualities'), quality: () => { const q = call('quality'); return q != null && q !== '' ? q : st.q; }, setQuality: (q) => { st.q = q; call('setQuality', q); },
        captions: () => { try { return Promise.resolve(typeof eng.captions === 'function' ? eng.captions() : []).then((l) => (Array.isArray(l) ? l : []), () => []); } catch (e) { return Promise.resolve([]); } },
        detach() {
          if (st.dead) return;
          st.dead = true;
          clearInterval(poll);
          for (const name of EMBED_PROPS) {
            if (!(name in saved)) continue;
            try { if (saved[name]) Object.defineProperty(v, name, saved[name]); else delete v[name]; } catch (e) { /* the element is going away */ }
          }
          call('destroy');
        }};
    }
    // the taps go into the embedded player itself (true) or to our own tap layer (false); text: what the viewer is told
    function tapAside(want, text) {
      const is = root.classList.contains('pl-embed-tap');
      if (want) {
        if (!is) { root.classList.add('pl-embed-tap'); root.classList.toggle('pl-embed-wait', !s.started); spin.hidden = true; poke(); }
        if (text) { s.tapHint = text; say(text); }
      } else if (is) {
        root.classList.remove('pl-embed-tap'); root.classList.remove('pl-embed-wait');
        if (s.tapHint && status.textContent === s.tapHint) say('');
        s.tapHint = '';
      }
    }
    // the service's own captions (YouTube draws them inside its frame, with its own automatic translation): on in the
    // viewer's language, or off. -> true when done
    async function embedCc(want) {
      const h = s.embed, cc = h && h.eng && h.eng.cc;
      if (!cc || typeof cc.set !== 'function') return false;
      try {
        if (!want) { if (typeof cc.off === 'function') cc.off(); h.ccOn = false; return true; }
        const lang = S && S.prefLang ? S.prefLang() : TN.lang();
        const list = (typeof cc.list === 'function' ? await cc.list() : []) || [];
        if (!alive() || s.embed !== h || !list.length) return false;
        const two = (l) => String(l || '').slice(0, 2).toLowerCase().replace('iw', 'he');
        const own = list.find((x) => two(x.lang) === lang);
        if (own) cc.set(own.lang); else cc.set((list.find((x) => two(x.lang) === 'en') || list[0]).lang, lang);
        h.ccOn = true;
        return true;
      } catch (e) { return false; }
    }
    // 11.17.0 (owner 29/12, iPhone: the lines sat to the left, the full stop on the wrong side): WebKit draws the lines of a
    // <video> itself - off centre once they have a place of their own, and in the direction of the page instead of the
    // line's. There the page draws them in its own centred layer; WebKit's own only in its full screen / picture in picture
    const DOMCUES = (() => { try { return !!G.__tnDomCues || 'webkitSetPresentationMode' in G.HTMLVideoElement.prototype; } catch (e) { return false; } })();
    let domOvl = null;
    function domCues(on) {
      if (!DOMCUES) return;
      const st = (() => { try { return v.webkitDisplayingFullscreen || (v.webkitPresentationMode && v.webkitPresentationMode !== 'inline'); } catch (e) { return false; } })();
      const want = on && !!S && typeof S.overlay === 'function' && !s.embed && !s.ovl && !st && !root.querySelector('.np-cues,.cp-cues');
      if (want === !!domOvl) return;
      root.classList.toggle('pl-domcues', want);
      if (want) { domOvl = S.overlay(v, {host: cuesEl, clock: () => v.currentTime, every: 50}); cuesEl.hidden = false; }
      else { const x = domOvl; domOvl = null; x.stop(); if (!s.ovl) cuesEl.hidden = true; }
    }
    if (DOMCUES) { ['webkitbeginfullscreen', 'webkitendfullscreen', 'webkitpresentationmodechanged'].forEach((k) => on(v, k, () => subPosApply())); s.cleanup.push(() => domCues(false)); }
    function overlaySync() {
      if (s.embed) domCues(false);
      if (s.ovl && s.ovl.h !== s.embed) { try { s.ovl.stop(); } catch (e) { /* gone */ } s.ovl = null; cuesEl.hidden = true; cuesEl.innerHTML = ''; }
      if (s.embed && !s.ovl && S && typeof S.overlay === 'function') {
        const h = s.embed;
        s.ovl = {h, stop: S.overlay(v, {host: cuesEl, clock: () => h.time()}).stop};
        cuesEl.hidden = false;
      }
    }
    // 9.7.1: Safari draws a frame's page wrongly inside a zoomed page (a white strip beside the video): the box undoes the
    // display size. YouTube on an upright screen: a 16:9 box in the middle, so that its own title and buttons are never
    // under ours; a video of up to 3 minutes may be an upright one (Shorts) and keeps the whole screen
    function embedFit() {
      let z = 1;
      try { z = parseFloat(doc.documentElement.style.zoom) || 1; } catch (e) { z = 1; }
      embedBox.style.zoom = z === 1 ? '' : String(1 / z);
      const d = Number(v.duration);
      root.classList.toggle('pl-embed-wide', (o.embed || {}).kind === 'youtube' && !(s.embed && d > 0 && d <= 185));
    }
    on(v, 'durationchange', () => { if (s.embed) embedFit(); });
    on(G, 'resize', () => { if (s.embed) embedFit(); });
    function dropEmbed() {
      const h = s.embed;
      if (h) {
        s.embed = null;
        try { h.detach(); } catch (e) { /* gone */ }
        overlaySync();
        engineUi(false);
      }
      // also when no engine was attached yet (the embed failed while it loaded): the box and its marks never stay
      // over the next link
      embedBox.hidden = true; embedBox.innerHTML = '';
      root.classList.remove('pl-embedded'); root.classList.remove('pl-embed-basic'); root.classList.remove('pl-embed-wide');
      tapAside(false);
      // the captions of the embedded video end with it: not offered for (or attached to) another upload
      if (Array.isArray(s.extra) && s.extra.some((x) => x && x.embedCc)) {
        const sel = s.subSel && s.subSel.ref && s.subSel.ref.embedCc;
        s.extra = s.extra.filter((x) => !(x && x.embedCc));
        if (s.lastPick && s.lastPick.embedCc) s.lastPick = null;
        if (sel) {
          try { if (S) S.off(v, s.hls); } catch (e) { /* gone */ }
          s.subSel = {kind: 'off'}; s.subPrev = null; s.subsInit = false;
        }
        if (s.panelKind === 'subs') { try { redraw(); } catch (e) { /* the panel is closing */ } }
      }
    }
    s.cleanup.push(dropEmbed);
    const embedName = () => EMBED_NAME[(o.embed || {}).kind] || 'video';
    // why: the reason in words when the embedded player gave one (removed, private, embedding refused, blocked here)
    function embedFail(why, reason) {
      if (!alive() || s.failed) return;
      const text = String(why || (v.error && v.error.text) || '') || t('pl_embed_fail', embedName());
      // the place reached, read before the embed's clock goes with it (the next link / Retry continue from there)
      let pos = 0;
      try { pos = s.live || embedList() ? 0 : Number(s.pos()) || 0; } catch (e) { pos = 0; }
      dropEmbed();
      spin.hidden = true; say('');
      fail('embed', {text, pos, reason: reason || ''});
    }
    // a whole YouTube playlist: one resume point cannot say which of its videos it belongs to, so none is kept
    const embedList = () => !!(o.embed && /^list:/.test(String(o.embed.id || '')));
    // Dailymotion's player that does not answer the control protocol ("basic"): its own buttons inside our frame. Our
    // bar would cover them and do nothing, so it steps aside and the line says so (never a silent half player)
    function embedBasic(e) {
      if (!alive() || !s.embed) return;
      const eng = s.embed.eng || {};
      root.classList.add('pl-embed-basic');
      tapAside(true, (e && e.text) || eng.basicText || t('pl_embed_basic', embedName()));
      if (!noted) { noted = true; noteHistory(); }
    }
    // 11.1.x: Dailymotion as a plain HLS stream in OUR player (web/dmstream.js, docs/DAILYMOTION.md): no ads, no
    // Player ID. Only a player that needs no CORS can read Dailymotion's CDN: the app's own player, else the browser's
    // own HLS (Safari / iPhone / iPad); hls.js cannot. true = it took the video; false = the official embed as before.
    async function dmDirect(em, at, mine) {
      if (s.dmNo === em.id) return false;
      s.dmWhy = '';
      const bridge = !!(G.TeleNovaNative && G.TeleNovaNative.player && G.TeleNovaNative.player.v >= 1);
      const nat = bridge ? await nativeSvc() : null;
      const ownHls = !!(v.canPlayType && v.canPlayType('application/vnd.apple.mpegurl'));
      if (!nat && !ownHls) return pcDirect('dm', em, at, mine);
      try {
        if (!G.TNDmStream) await TN.loadScript('dmstream.js');
        const r = await G.TNDmStream.resolve(em.id, {});
        if (!mine()) return true;
        s.url = r.url; s.mime = r.mime; s.failed = false; s.atAsk = at > 0 ? at : 0;
        s.compatTried = false; s.compatUrl = r.url; s.dmStream = em.id;
        if (nat) { perfMark('engine_pick', 'dm_native'); if (await tryNative(nat, at)) return true; if (!mine()) return true; }
        if (!ownHls) { s.dmStream = ''; return pcDirect('dm', em, at, mine); }
        perfMark('engine_pick', 'dm_hls');
        s.nativeHls = r.url;
        start(r.url, r.mime, at);
        return true;
      } catch (e) {
        if (!mine()) return true;
        s.dmStream = '';                              // needs_helper / ...: the owner's PC server, else the next link
        s.dmWhy = String((e && e.code) || '');        // 11.2.x: 'app_old' -> the card says "update the app"
        return pcDirect('dm', em, at, mine);
      }
    }
    // 11.1.x: YouTube as a plain HLS stream in OUR player (web/ytstream.js): no iframe inside our player, no YouTube
    // ads, our controls, and the AI engine reads the sound. Only inside the apps: the stream addresses are locked to the
    // IP that asked, so only the app's own relay (the viewer's phone / TV) may ask. Same players as dmDirect.
    async function ytDirect(em, at, mine) {
      if (s.ytNo === em.id || !/^[A-Za-z0-9_-]{11}$/.test(String(em.id || ''))) return false;
      const bridge = !!(G.TeleNovaNative && G.TeleNovaNative.player && G.TeleNovaNative.player.v >= 1);
      const nat = bridge ? await nativeSvc() : null;
      const ownHls = !!(v.canPlayType && v.canPlayType('application/vnd.apple.mpegurl'));
      if (!nat && !ownHls) return pcDirect('yt', em, at, mine);
      try {
        if (!G.TNYtStream) await TN.loadScript('ytstream.js');
        if (!G.TNYtStream.usable()) return pcDirect('yt', em, at, mine);
        const r = await G.TNYtStream.resolve(em.id, {});
        if (!mine()) return true;
        s.url = r.url; s.mime = r.mime; s.failed = false; s.atAsk = at > 0 ? at : 0;
        s.compatTried = false; s.compatUrl = r.url; s.ytStream = em.id;
        if (nat) { perfMark('engine_pick', 'yt_native'); if (await tryNative(nat, at)) return true; if (!mine()) return true; }
        if (!ownHls) { s.ytStream = ''; return pcDirect('yt', em, at, mine); }
        perfMark('engine_pick', 'yt_hls');
        s.nativeHls = r.url;
        start(r.url, r.mime, at);
        return true;
      } catch (e) {
        if (!mine()) return true;
        s.ytStream = '';                              // needs_app / no_stream / ...: the owner's PC server, else the next link
        return pcDirect('yt', em, at, mine);
      }
    }
    // 11.1.x (no ads): the desktop website - the owner's PC server (127.0.0.1:8765 / its tunnel) resolves the stream from
    // the PC's own IP and relays the bytes with CORS (src/tools/pc_server/adfree.py), so hls.js plays it with no ads.
    // true = it took the video; false = no ad-free route (openEmbed then moves on - no ad-bearing player by itself)
    async function pcDirect(kind, em, at, mine) {
      const no = kind === 'yt' ? 'ytNo' : 'dmNo', mark = kind === 'yt' ? 'ytStream' : 'dmStream';
      if (s[no] === em.id) return false;
      try {
        if (!G.TNYtStream) await TN.loadScript('ytstream.js');
        if (!G.TNYtStream || typeof G.TNYtStream.pc !== 'function') throw new Error('pc');
        const r = await G.TNYtStream.pc(kind, em.id, {});
        if (!mine()) return true;
        s.url = r.url; s.mime = r.mime; s.failed = false; s.atAsk = at > 0 ? at : 0;
        s.compatTried = false; s.compatUrl = r.url; s[mark] = em.id;
        perfMark('engine_pick', kind + '_pc');
        start(r.url, r.mime, at);
        return true;
      } catch (e) {
        s[no] = em.id; s[mark] = '';
        s.noAdsWhy = String((e && e.code) || '');
        return false;
      }
    }
    // the embeds that carry ads (YouTube / Dailymotion players); Google Drive / MEGA previews have none
    const adsKind = () => { const k = (o.embed || {}).kind; return k === 'youtube' || k === 'dailymotion'; };
    async function openEmbed(atGiven) {
      const em = o.embed || {};
      const gen = ++s.linkGen, mine = () => alive() && s.linkGen === gen;
      dropCompat(); dropEmbed();
      if (s.hls) { try { s.hls.destroy(); } catch (e) { /* gone */ } s.hls = null; }
      try { v.pause(); v.removeAttribute('src'); v.load(); } catch (e) { /* nothing loaded */ }
      // the page address of the video: what "copy link" gives and what the subtitle server is asked about
      s.url = embedPage(em); s.mime = ''; s.failed = false; s.compatTried = true; s.compatUrl = s.url;
      s.wdGen = (s.wdGen || 0) + 1;
      const at = atGiven > 0 ? atGiven : s.swAt > 0 ? s.swAt : at0;
      s.atAsk = at;
      say(t('pl_embed_load', embedName())); spin.hidden = false;
      if (em.kind === 'dailymotion' && await dmDirect(em, at, mine)) return;
      if (em.kind === 'youtube' && await ytDirect(em, at, mine)) return;
      if (!mine()) return;
      // 11.1.x: NO ADS - an ad-bearing player only when the viewer chose it (the card's "with ads" button / a link
      // menu row with embed.ads); otherwise the next link with a short reason, else a card that offers it
      if ((em.kind === 'youtube' || em.kind === 'dailymotion') && !s.adsOk && em.ads !== true) {
        s.noAds = true;
        say(''); spin.hidden = true;
        if (!s.started && o.alt && !s.linksOff && netUp()) flash(t('pl_noads', embedName()));
        const old = em.kind === 'dailymotion' && s.dmWhy === 'app_old';   // 11.2.x: the app is too old for the ad-free stream
        fail('embed', {text: old ? t('pl_dm_app_old', embedName()) : t('pl_noads_card', embedName(), embedName()), reason: 'ads', pos: at});
        return;
      }
      perfMark('engine_pick', 'embed');
      let tm = 0;
      try {
        if (!G.TNEmbed) await TN.loadScript('embedplay.js');
        const E = G.TNEmbed;
        if (!mine()) return;
        if (!E || typeof E.create !== 'function' || !s.url) throw new Error('embed');
        embedBox.innerHTML = ''; embedBox.hidden = false;
        root.classList.add('pl-embedded');
        embedFit();
        const making = Promise.resolve(E.create(em.kind, em.id, embedBox, {start: at, muted: false, lang: TN.lang()}));
        const eng = await Promise.race([making, new Promise((res, rej) => { tm = setTimeout(() => {
          making.then((late) => { try { late.destroy(); } catch (e2) { /* gone */ } }, () => {});
          rej(new Error('timeout'));
        }, 30000); })]);
        clearTimeout(tm);
        if (!mine()) { try { eng.destroy(); } catch (e) { /* gone */ } return; }
        if (!eng || typeof eng.time !== 'function' || typeof eng.on !== 'function') throw new Error('embed');
        perfMark('src_set');
        s.embed = embedAttach(eng, at);
        engineUi(true);
        overlaySync();
        say('');
        // (its 'basic' event may have come before anyone listened: the flag is looked at here)
        try { eng.on('basic', embedBasic); } catch (e) { /* an engine without this event */ }
        if (eng.basic) embedBasic();
        // 8.0.2 (4ב6): the YouTube Data API record (title, description) in the player's top bar
        try { eng.on('meta', embedMeta); } catch (e) { /* an engine without this event */ }
        if (typeof eng.meta === 'function' && eng.meta()) embedMeta(eng.meta());
        play();
        // a browser that lets an embedded player start only from a tap inside it (iPhone): the tap layer steps aside
        // until the picture runs, and the line says what to do. embedplay.js reports that itself ('blocked'); an engine
        // that does not gets the same after 4 s without a picture
        const tapT = setTimeout(() => {
          if (!mine() || !s.embed || s.started || s.failed || typeof eng.direct === 'function') return;
          tapAside(true, t('pl_embed_tap'));
        }, 4000);
        s.cleanup.push(() => clearTimeout(tapT));
        subsSvc().then(() => { if (mine()) { overlaySync(); embedCaptions(); } });
      } catch (e) {
        clearTimeout(tm);
        if (mine()) embedFail(e && typeof e.text === 'string' ? e.text : '', e && (e.reason || e.message) === 'timeout' ? 'timeout' : String((e && e.reason) || ''));
      }
    }
    // the title line shows the video's own title when the caller gave none (or a playlist moved on); the description's
    // first line under it, the whole description as the tooltip
    function embedMeta(m) {
      if (!alive() || !m || typeof m !== 'object') return;
      const title = String(m.title || '').trim(), desc = String(m.description || '').trim();
      if (title && (!o.title || embedList())) tB.textContent = title;
      if (desc) {
        const first = desc.split(/\r?\n/).find((x) => x.trim()) || '';
        if (!o.sub) { tS.textContent = first.length > 140 ? first.slice(0, 139) + '…' : first; tS.hidden = false; }
        titles.title = desc.slice(0, 1000);
      }
      s.embedMeta = m;
      // V9 (4יג): chapters written in the video description (0:00 Intro ...) feed the skip button (YouTube)
      try { if (s.skip && G.TNSkip && desc) { const dc = G.TNSkip.descChapters(desc); if (dc.length) s.skip.addChapters(dc); } } catch (e) { /* no chapters */ }
    }
    // the video's own captions (when the embedded player gives them) join the subtitle list as "came with the video"
    function embedCaptions() {
      const h = s.embed;
      if (!h) return Promise.resolve();
      if (h.capsP) return h.capsP;
      const ccFetch = async (url) => {
        if (!/^https:\/\//i.test(String(url))) throw new Error('captions');
        const r = await fetch(url, {credentials: 'omit', referrerPolicy: 'no-referrer'});
        if (!r.ok) throw new Error('captions ' + r.status);
        const tx = await r.text();
        if (/^\uFEFF?WEBVTT/.test(tx)) return tx;
        if (S && typeof S.textToVtt === 'function') return S.textToVtt(tx);
        throw new Error('captions');
      };
      h.capsP = h.captions().then((list) => {
        if (!alive() || s.embed !== h) return;
        const out = list.filter((c) => c && (Array.isArray(c.cues) || c.url)).map((c) => {
          const x = {label: String(c.label || c.lang || 'CC'), lang: String(c.lang || '').slice(0, 2).toLowerCase().replace('iw', 'he'), source: 'given', embedCc: true};
          if (Array.isArray(c.cues)) x.vtt = cuesToVtt(c.cues); else { let m = null; x.fetchVtt = () => (m = m || ccFetch(c.url).catch((e) => { m = null; throw e; })); }
          return x;
        });
        h.capsDone = true;
        s.extra = s.extra.filter((x) => !x.embedCc).concat(out);
        if (s.panelKind === 'subs') redraw();
      });
      return h.capsP;
    }

    // ---------- media events
    if (embedList()) s.key = '';                      // (no resume point for a playlist: see embedList)
    const rp = s.live ? null : (markEv(s, 'start') || resumeOf(s.key));   // 11.6.0: the lock of Continue watching (a mark), else the resume point; 11.14.0: whichever stop is newer (markEv)
    const at0 = startAt(rp);                          // 6.7.5 (A4): the resume point is asked for at the start
    let lastSave = 0, lastMs = 0, noted = false;
    // ---- 6.7.5: start timing. The first picture: the browser's own frame callback, else the first moving clock; in
    // engine mode the engine's 'playing'. The record is closed once (playing / error / closed).
    let perfOpen = true, ffGen = -1;
    const myPerf = perfId;
    function perfDone(how) { if (!perfOpen) return; perfOpen = false; perfEnd(how, myPerf); dbgDraw(); }
    const firstFrame = () => { if (!alive() || ffGen === s.linkGen) return; ffGen = s.linkGen; perfMark('first_frame'); stSig('frame'); raceOver(); if (s.started) perfDone('playing'); };
    // V10 P6 (flag `race`): a picture, or the player is left: the second link of the press is dropped (sources.js raceEnd)
    function raceOver() { try { if (o.links && typeof o.links.settle === 'function') o.links.settle(); } catch (e) { /* nothing held */ } }
    s.cleanup.push(raceOver);
    // ---------- 7.1 "start within 5 s": the start controller (web/startctl.js, self.TNStart). Optional: without it the
    // 6.7.5 start runs as before. Consumed: TNStart.make/begin/signal/step/hlsStartLevel; o.links.left() when the
    // chain has it (else more()); o.links.scout(n, {mode, bytes, signal}) -> Promise<'ok'|'bad'|'timeout'> when present.
    function stc() { const C = G.TNStart; return C && typeof C.make === 'function' ? C : null; }
    try { if (!G.TNStart && TN.loadScript) TN.loadScript('startctl.js').catch(() => null); } catch (e) { /* the 6.7.5 start */ }
    function stPlat() {
      const ua = String((navigator && navigator.userAgent) || '');
      if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'ios';
      if (TN.isTv && TN.isTv()) return 'tv';
      if (/Android/.test(ua)) return 'android';
      return 'desktop';
    }
    function stBegin() {
      const C = stc();
      // 7.0.2 (harmony 1): the very first play could come before startctl.js arrived - wait for it up to 300 ms and
      // begin then (only while this link is still starting: no frame yet, same link)
      if (!C && !s.stLate && o.links && !s.live) {
        s.stLate = true;
        const gen0 = s.linkGen, late = stBegin;          // the same start, deferred (startLink stays the only caller)
        let p = null;
        try { p = TN.load ? TN.load('startctl') : TN.loadScript ? TN.loadScript('startctl.js') : null; } catch (e) { p = null; }
        if (p && p.then) Promise.race([p, new Promise((r) => setTimeout(r, 300))]).then(() => { if (alive() && s.linkGen === gen0 && !s.started && stc()) late(); }, () => {});
        return;
      }
      if (s.stc || s.stDone || !C || !o.links || s.live) return;
      let bw = 0, bwT = 0, rtt = 0, dl = 0;
      try { bw = Number(TN.get('net_bw', 0)) || 0; bwT = Number(TN.get('net_bw_t', 0)) || 0; } catch (e) { bw = 0; }
      try { const c = navigator.connection; if (c) { rtt = Number(c.rtt) || 0; dl = Number(c.downlink) || 0; } } catch (e) { /* unknown */ }
      const t0 = G.performance && performance.now ? () => performance.now() : () => Date.now();
      const ctl = C.make({now: t0, net: {bw, bwAge: bwT ? Date.now() - bwT : null, rtt}, downlink: dl, plat: stPlat(), race: !!o.links.race});
      let left = 0;
      try { left = typeof o.links.left === 'function' ? Number(o.links.left()) || 0 : (typeof o.links.more === 'function' && o.links.more() ? C.CHAIN_MAX - 1 : 0); } catch (e) { left = 0; }
      const kind = o.embed ? 'embed' : o.tg ? 'tg' : isHlsUrl(o.url, o.mime) ? 'hls' : 'file';
      const cands = [];
      // 7.1 (fix): real kinds and status when the chain can tell them (Telegram rows, RD placeholders)
      let peek = null;
      try { peek = typeof o.links.peek === 'function' ? o.links.peek() : null; } catch (e) { peek = null; }
      if (Array.isArray(peek)) left = Math.min(left || peek.length, peek.length);
      for (let i = 1; i <= Math.min(left, C.CHAIN_MAX - 1); i++) {
        const p = peek && peek[i - 1] ? peek[i - 1] : null;
        cands.push({idx: i, kind: p && p.kind ? p.kind : 'file', status: p && p.status ? p.status : '', v10: !!(p && p.kind === 'p2p')});
      }
      ctl.begin({kind: s.kind || 'movie', primary: Object.assign({idx: 0, kind, bitrate: Number(o.bitrate) || 0, steady: canFresh() || !!s.freshDone}, o.p2pInfo ? {kind: 'p2p', v10: true, picked: !!o.p2pInfo.picked, peers: o.p2pInfo.peers} : null), candidates: cands});
      s.stc = ctl;
      const iv = setInterval(stTick, 250);
      s.stIv = iv;
      s.cleanup.push(() => { clearInterval(iv); stAbort(); });
    }
    function stSig(ev, info) { const c = s.stc; if (!c) return; try { c.signal(ev, info || {}); } catch (e) { /* the old start */ } if (ev === 'frame') stEnd(); }
    function stAbort() { const a = s.stScout; s.stScout = null; if (a) { try { a.abort(); } catch (e) { /* done */ } } }
    function stEnd() {
      if (!s.stc) return;
      const st = s.stc.state();
      if (st.net != null) perfMark('budget', String(Math.round(st.net)) + (st.net <= 5000 ? ' ok' : ' miss'));
      clearInterval(s.stIv); stAbort(); s.stc = null; s.stDone = true;
      if (s.stSaid) { s.stSaid = false; say(''); }
    }
    function stTick() {
      const c = s.stc;
      if (!c || !alive()) return;
      if (s.started && !v.paused && v.currentTime > 0) { stSig('frame'); return; }
      // bytes: what the element (or the Telegram stream) holds so far
      try {
        let n = 0;
        if (s.tgh && s.tgRead) n = Number(s.tgRead) || 0;
        else if (v.buffered && v.buffered.length) {
          // 7.1 (fix): the span held around the play head, not the absolute end (a resume at 3600 s is not 900 MB)
          const b = v.buffered, ct = Number(v.currentTime) || 0;
          let span = 0;
          for (let i = 0; i < b.length; i++) { const st = b.start(i), en = b.end(i); if (ct >= st - 0.5 && ct <= en + 0.5) { span = Math.max(0, en - Math.max(st, ct)); break; } }
          if (!span && b.length) span = Math.max(0, b.end(b.length - 1) - b.start(b.length - 1));
          n = Math.round(span * ((Number(o.bitrate) || 2e6) / 8));
        }
        if (n > 0) c.signal('bytes', {n});
      } catch (e) { /* nothing buffered */ }
      if (document.hidden || (!big.hidden && !s.started)) c.signal('blocked'); else c.signal('unblocked');
      let acts = [];
      try { acts = c.step() || []; } catch (e) { acts = []; }
      acts.forEach(stAct);
    }
    function stAct(a) {
      if (!a || !alive()) return;
      if (a.a === 'status') { if (!s.started && !s.cardKind) { say(t.apply(null, [a.key].concat(a.args || []))); s.stSaid = true; } return; }
      if (a.a === 'miss') { perfMark('budget_miss', a.stage); return; }
      if (a.a === 'heavy' || a.a === 'stuck') { if (!s.started && !s.cardKind) { say(t(a.a === 'heavy' ? 'pl_st_heavy' : 'pl_st_stuck')); s.stSaid = true; } return; }
      if (a.a === 'tg_health') { try { if (G.TG && typeof G.TG.health === 'function') { const r = G.TG.health(); if (r && r.catch) r.catch(() => null); } } catch (e) { /* the 30 s path */ } return; }
      if (a.a === 'scout') {
        if (typeof o.links.scout !== 'function') { c0(a, 'timeout'); return; }
        stAbort();
        const ac = new AbortController(); s.stScout = ac;
        let p = null;
        try { p = o.links.scout(a.idx, {mode: a.mode, bytes: a.bytes, signal: ac.signal}); } catch (e) { p = null; }
        Promise.resolve(p).then((v2) => c0(a, v2 || 'timeout'), () => c0(a, 'timeout'));
        return;
      }
      if (a.a === 'promote') {
        if (s.switching) return;                       // a move is on its way already: it is not "no link left"
        perfMark('hedge', a.why);
        const at = s.swAt > 0 ? s.swAt : s.atAsk || 0;
        // 7.1 (fix): no next link after the teardown -> the normal "no link left" card, never a dead black player
        switchLink(a.why, at, {fast: true}).then((done) => {
          if (done || !alive()) return;
          stEnd();
          if (!s.cardKind) errCard('media', t('pl_err_dead'), '', at);
        });
        return;
      }
      if (a.a === 'giveup') stEnd();
    }
    function c0(a, verdict) { const c = s.stc; if (c) { try { c.signal('scout', {idx: a.idx, verdict, bytes: a.bytes}); } catch (e) { /* gone */ } } }
    function firstFrameOf() {
      const gen = s.linkGen;
      try { if (typeof v.requestVideoFrameCallback === 'function') v.requestVideoFrameCallback(() => { if (alive() && s.linkGen === gen && !engineOn()) firstFrame(); }); } catch (e) { /* the clock below */ }
    }
    s.cleanup.push(() => perfDone('closed'));
    // V10: the debug layer of perf.js (off by default) counts stalls, seek times and the time played of this start
    if (myPerf && G.TNPerf && G.TNPerf.live && G.TNPerf.debugOn && G.TNPerf.debugOn()) {
      const lv = (e) => { try { G.TNPerf.live(e, {id: myPerf, paused: !!v.paused}); } catch (x) { /* timing only */ } };
      ['waiting', 'playing', 'pause', 'seeking', 'seeked', 'ended'].forEach((e) => on(v, e, () => { if (alive()) lv(e); }));
      s.cleanup.push(() => lv('close'));
    }
    const dbgEl = TN.settings.get('player_debug', false) === true || /[#&?]pldebug=1\b/.test(String(location.hash || '')) ? el('pre', 'pl-dbg') : null;
    function dbgDraw() {
      if (!dbgEl) return;
      let x = '';
      try { const P = G.TNPerf; const rec = P && ((P.current && P.current()) || (P.last && P.last(1)[0])); x = rec && P.text ? String(P.text(rec)) : ''; } catch (e) { x = ''; }
      dbgEl.textContent = t('pl_dbg_title') + (x ? '\n' + x : '');
    }
    if (dbgEl) { dbgEl.dir = 'ltr'; root.append(dbgEl); dbgDraw(); const di = setInterval(dbgDraw, 500); s.cleanup.push(() => clearInterval(di)); }
    on(v, 'loadeddata', () => { if (alive() && s.pre && s.pre.active()) { perfMark('held_ready'); stSig('held_ready'); } });
    on(v, 'loadedmetadata', () => {
      if (!alive()) return;
      perfMark('metadata'); stSig('metadata');
      if (phCheck()) return;                          // 6.7.4: a stand-in video: no resume, no subtitles, the next link
      say(s.embed && s.tapHint ? s.tapHint : ''); draw();   // (what an embed asks of the viewer stays on screen)
      const sq = seqOf(o);
      if (sq) {                                       // V10 FORMS: the kept place is one of the whole film; openTg chose the part
        if (o.tg.at > 0 && Math.abs((v.currentTime || 0) - o.tg.at) > 2) try { v.currentTime = o.tg.at; } catch (e) { /* not seekable */ }
        if (rp && !s.resumed && at0 > 0) showCard({kind: 'resume', text: t('pl_resume', clock(rp.t)), ms: 8000, buttons: [{label: t('pl_continue'), pri: true}, {label: t('pl_start'), act: () => { if (seqOf(o).i) toPart(0); else seekTo(0, true); }}]});
        s.resumed = true;
      } else if (rp && !s.resumed && total() && rp.t < total() * DONE) {
        s.resumed = true;
        try { if (Math.abs((v.currentTime || 0) - rp.t) > 2) v.currentTime = rp.t; } catch (e) { /* not seekable */ }
        showCard({kind: 'resume', text: t('pl_resume', clock(rp.t)), ms: 8000, buttons: [{label: t('pl_continue'), pri: true}, {label: t('pl_start'), act: () => { seekTo(0, true); }}]});
      } else if (rp && !s.resumed && !(s.swAt > 0) && s.atAsk > 0 && total() && !s.userSeek) {
        // the place asked for at the start does not belong to this file (it is shorter): from its beginning
        s.atOff = s.wdGen; s.atAsk = 0;
        try { v.currentTime = 0; } catch (e) { /* not seekable */ }
      }
      initSubs();
    });
    on(v, 'durationchange', () => { if (alive() && !phCheck()) draw(); }); on(v, 'progress', draw);
    // RD start: 'progress' is fired only while bytes arrive, also before the metadata (a big file, its index at the end)
    on(v, 'progress', () => { if (!s.started) s.prog = (s.prog || 0) + 1; });
    // V8 (4יג): Skip intro / Skip recap / Next episode at the credits (web/skipintro.js, self.TNSkip); optional
    try {
      const sk = () => G.TNSkip ? Promise.resolve(G.TNSkip) : TN.loadScript ? TN.loadScript('skipintro.js').then(() => G.TNSkip) : Promise.resolve(null);
      sk().then((K) => {
        if (!K || !alive() || s.skip) return;
        const m = o.meta || {};
        s.skip = K.attach({video: v, host: root, settings: TN.settings, lang: TN.lang(), series: seriesKey(), season: m.season, chapters: o.chapters || [], description: (s.embedMeta && s.embedMeta.description) || '',
          onNext: o.next ? () => { if (s.nextReq) goNext(); } : null, canNext: () => !!s.nextReq,
          blocked: () => !!(s.panelOpen && s.panelOpen()) || s.cardKind === 'next' || s.cardKind === 'count', focusOnShow: () => !!tv || (TN.input && TN.input() === 'key')});
        s.cleanup.push(() => { try { s.skip.close(); } catch (e) { /* gone */ } s.skip = null; });
        // 8.0.2 (4יג): the chapters of the file itself (MKV Chapters / MP4 chpl or chapter track), read with a few Range
        // requests (web/audiofetch.js chapters()) once per link: Telegram /tgstream, direct and relay paths
        let chUrl = '';
        const fileChapters = () => {
          const u = String(s.url || '');
          if (!alive() || !s.skip || !u || u === chUrl || s.embed || o.embed || s.live || (o.chapters && o.chapters.length) || isHlsUrl(u, s.mime)) return;
          chUrl = u;
          const sk = s.skip;
          const af = G.TNAudioFetch ? Promise.resolve(G.TNAudioFetch) : TN.loadScript ? TN.loadScript('audiofetch.js').then(() => G.TNAudioFetch) : Promise.resolve(null);
          af.then((A) => (A && typeof A.chapters === 'function' ? A.chapters({src: u, mime: s.mime}) : []))
            .then((list) => { if (alive() && s.skip === sk && s.url === u && list && list.length) sk.addChapters(list); }).catch(() => null);
        };
        // 24.12 (speed, perf_2412.mjs): the chapter read (a 256 KB Range read of the head, then the Chapters / moov box -
        // several MB on an MP4 with its index at the end) waits until the picture plays, like the fingerprint below: at
        // the open it shared the link with the film's own first bytes (on Telegram the same part queue) and pulled
        // audiofetch.js (89 KB) before the first frame. A link switch reads again at its own first 'playing'.
        on(v, 'playing', () => setTimeout(fileChapters, 1500));
        // V9 (4יג): audio fingerprint across the episodes of one season (web/introfp.js): the first 6 minutes of this
        // episode are matched against the episodes watched before -> an intro segment, for any source audiofetch reads
        let fpUrl = '';
        const fingerprint = () => {
          const u = String(s.url || ''), m = o.meta || {}, key = seriesKey();
          if (!alive() || !s.skip || !u || u === fpUrl || s.embed || o.embed || s.live || !key || m.episode == null) return;
          fpUrl = u;
          const sk = s.skip, ctl = typeof AbortController === 'function' ? new AbortController() : null;
          s.cleanup.push(() => { if (ctl) ctl.abort(); });
          const ld = (n, g) => G[g] ? Promise.resolve(G[g]) : TN.loadScript ? TN.loadScript(n).then(() => G[g]) : Promise.resolve(null);
          // V9 (4טז): introwire - shared store, intro DB, then the fingerprint against episodes N-1 / N+1 (N-2 / N+2) read
          // through o.neighbor(ep) -> {src, mime}; sure (button) only when >= 2 other episodes agree within 1 s
          Promise.all([ld('introfp.js', 'TNIntroFP'), ld('audiofetch.js', 'TNAudioFetch'), ld('introwire.js', 'TNIntroWire'), ld('introstore.js', 'TNIntroStore'), ld('introdb.js', 'TNIntroDB')]).then((L) => {
            const F = L[0], A = L[1], W = L[2], OC = G.OfflineAudioContext || G.webkitOfflineAudioContext;
            if (!F || !A || !W || !alive() || s.skip !== sk) return null;
            let ac = null; try { ac = G.__tnAiCtx || (OC ? new OC(1, 1, 44100) : null); } catch (e) { ac = null; }
            const proxy = {addSegments: (list) => { if (alive() && s.skip === sk && s.url === u) { s.fpSeg = list[0]; sk.addSegments(list); } }};
            return W.run({skip: proxy, series: key, season: m.season == null ? 1 : m.season, ep: Number(m.episode), tmdb: m.id || m.tmdb || '',
              src: u, mime: s.mime, title: o.title, duration: total() || undefined, neighbor: typeof o.neighbor === 'function' ? o.neighbor : null,
              AF: sideAF(A, ctl ? ctl.signal : null), FP: F, ac, get: TN.get, set: TN.put, signal: ctl ? ctl.signal : undefined}).then((r) => { s.fpWhy = r && r.why; return r; });
          }).catch(() => null);
        };
        on(v, 'playing', () => setTimeout(fingerprint, 4000));
      }).catch(() => null);
    } catch (e) { /* no skip button */ }
    on(v, 'timeupdate', () => {
      if (!alive() || s.switching) return;
      // 6.7.4: half a minute of real playing: sources.js remembers the link as a good one
      if (s.started && !s.goodNoted && s.playT0 && Date.now() - s.playT0 > 30000 && !v.paused && !v.seeking && o.links && typeof o.links.played === 'function') {
        s.goodNoted = true;
        try { o.links.played({duration: total()}); } catch (e) { /* not kept */ }
      }
      if (!s.dragging && s.seekTo == null) draw();
      if (ffGen !== s.linkGen && v.currentTime > 0 && !v.paused) firstFrame();
      const now = Date.now(), d = total();
      if (d && !s.live && now - lastSave > 5000 && s.started) { lastSave = now; saveResume(s.key, v.currentTime, d); }
      // 11.9.0: the last place that really played, for Continue watching while a later link loads (markPlace)
      if (s.started && !s.netWait && !s.netBusy && !v.seeking && s.seekTo == null && v.readyState >= 1) { const m = markPos(); if (m.dur > 0 && m.pos > 0 && !v.ended) s.markAt = {pos: m.pos, dur: m.dur}; }
      if (now - lastMs > 4000) { lastMs = now; mediaPos(); }
      softCheck();
      nextAhead(d);
      if (!s.nextReq && d > 120 && nextN && d - v.currentTime < (nextN > 1 ? 45 : 240)) nextAsk();
      if (d > 120 && s.nextShown && !s.nextOff && d - v.currentTime > 60) { s.nextShown = false; if (s.cardKind === 'next') hideCard(); }      // 11.17.0: went back: the popup comes again at the end
      if (d > 120 && s.nextReq && !s.nextOff && !s.nextShown && !s.live && d - v.currentTime <= 30 && !v.ended && card.hidden) {
        s.nextShown = true;
        nextCard('next', t('pl_next'));
      }
    });
    on(v, 'playing', () => {
      if (!alive()) return;
      spin.hidden = true; big.hidden = true; bigTxt.hidden = true; s.started = true;
      if (!s.playT0) s.playT0 = Date.now();
      perfMark('playing');
      if (engineOn()) firstFrame();
      if (chan) chStarted();
      if (ffGen === s.linkGen) perfDone('playing'); else setTimeout(() => { if (alive() && s.started) perfDone('playing'); }, 1500);
      if (s.embed && !(s.embed.eng && typeof s.embed.eng.direct === 'function')) tapAside(false);
      drawPlay(); poke(); wake(true); mediaMeta();
      if (!noted) { noted = true; noteHistory(); }
      markEv(s, 'playing');                           // 11.6.0: the lock of Continue watching was for this playback
    });
    on(v, 'play', () => { drawPlay(); if (alive()) { markEv(s, 'play'); msState('playing'); } });      // 11.6.0: play cancels the 15-minute pause stop
    on(v, 'pause', () => { if (!alive()) return; drawPlay(); poke(); wake(false); msState('paused'); mediaPos(); if (total() && !s.live && s.started) saveResume(s.key, v.currentTime, total()); markEv(s, 'pause'); });
    on(v, 'waiting', () => { if (alive() && !s.failed) spin.hidden = false; });
    on(v, 'seeking', () => { if (alive() && !s.failed) spin.hidden = false; });
    // (an embedded player never fires 'canplay': a seek while paused would leave the spinner on)
    on(v, 'seeked', () => { if (alive() && (s.embed || (!v.paused && v.readyState >= 3))) spin.hidden = true; if (alive()) mediaPos(); });
    on(v, 'canplay', () => { if (alive()) spin.hidden = true; });
    // ---------- 11.14.11 (owner 23/12: a spinner over a playing film, "fix these stalls thoroughly")
    // (1) a picture whose clock moves while it plays is not waiting for data: whatever event went missing (an engine that
    // never says it plays again after a refill), the spinner goes. Not during a jump, a link switch or an engine attach.
    // (2) the pre-roll card of the AI and the subtitle wait's status line never stay over a film that plays.
    // (3) the rebuffers of each playback are counted (stallMeter) and written to the fault log as one line.
    const sm = {m: stallMeter(), seekAt: 0, lastT: -1, eng: null, engAt: 0};
    const aheadNow = () => { try { const b = v.buffered, ct = Number(v.currentTime) || 0; for (let i = 0; i < b.length; i++) if (b.start(i) <= ct + 0.5 && b.end(i) > ct) return b.end(i) - ct; } catch (e) { /* none */ } return 0; };
    function engNow() {
      const c = s.compat;
      let x = {engine: s.embed ? 'embed' : c ? String(c.engine || 'engine') : s.hls ? 'hls' : 'video', kbps: 0, net: 0, plan: ''};
      try {
        const i = c && typeof c.info === 'function' ? c.info() || {} : {};
        if (c && c.engine === 'nshell') x = {engine: 'nshell/' + String(i.sub || 'media3'), kbps: Number(i.kbps) || 0, net: Number(i.net) || 0, plan: String(i.plan || '')};
      } catch (e) { /* the engine went */ }
      return x;
    }
    function stallFlush() {
      const m = sm.m, eng = sm.eng || engNow();
      sm.m = stallMeter(); sm.eng = null; sm.lastT = -1;
      stallEnd(m, Date.now());
      if (!m.n && m.played < 30000) return;            // a start that did not really play: nothing to say
      const line = stallLine(m, eng);
      const note = () => { try { const F = G.TNFaults; if (F && typeof F.note === 'function') F.note('player', line, {file: 'player.js'}); } catch (e) { /* the log is optional */ } };
      if (G.TNFaults) note();
      else { try { if (TN.load) Promise.resolve(TN.load('faultlog')).then(note, () => null); } catch (e) { /* not now */ } }
    }
    s.stallFlush = stallFlush;
    s.cleanup.push(stallFlush);
    on(v, 'seeking', () => { sm.seekAt = Date.now(); stallEnd(sm.m, Date.now()); });
    on(v, 'waiting', () => {
      if (!alive() || s.failed || s.switching) return;
      stallStart(sm.m, {now: Date.now(), pos: v.currentTime, ahead: aheadNow(), paused: v.paused, seeking: v.seeking, seekAt: sm.seekAt, started: s.started});
    });
    ['playing', 'canplay', 'pause', 'ended'].forEach((k) => on(v, k, () => { stallEnd(sm.m, Date.now()); }));
    on(v, 'playing', () => {
      if (!alive()) return;
      if (s.started && !(s.pre && s.pre.active()) && !pre.hidden && !pre.classList.contains('pl-pre-out')) preHide('playing');
      if (!s.subHoldT && status.textContent === t('pl_subs_searching') && !s.subsBusy) say('');
    });
    on(v, 'ended', () => { if (alive()) stallFlush(); });
    on(v, 'timeupdate', () => {
      if (!alive()) return;
      const now = Date.now(), ct = Number(v.currentTime) || 0, playing = !v.paused && !v.seeking && !s.switching;
      const moved = sm.lastT >= 0 && ct > sm.lastT + 0.25 && ct - sm.lastT < 5;
      sm.lastT = ct;
      if (moved && playing && sm.m.on) stallEnd(sm.m, now);
      stallPlayed(sm.m, now, playing && s.started);
      if (now - sm.engAt > 2000 && s.started) { sm.engAt = now; sm.eng = engNow(); }
      if (moved && playing && s.started && !spin.hidden && !s.failed && !s.compatBusy && !s.netBusy && !s.netWait && now - sm.seekAt > STALL_SEEK_MS && v.readyState >= 3) spin.hidden = true;
    });
    on(v, 'playing', () => { s.netWait = false; s.netTries = 0; if (alive()) netPlay('playing'); });   // 6.1.5; 11.6.0: three retries per drop, not per film
    on(v, 'waiting', () => { if (alive()) netPlay('waiting'); });
    on(v, 'stalled', () => { if (alive() && !v.paused) netPlay('stalled'); });
    on(v, 'pause', () => { if (alive()) netPlay('pause'); });
    on(v, 'ended', () => { if (alive()) netPlay('pause'); });
    on(v, 'error', () => {
      if (!alive() || s.hls || !v.error) return;
      // 12.0: another engine is already opening this file (engineNow found out that the browser cannot): the <video> giving up on
      // it meanwhile says nothing new. It put the error card over the picture that began a moment later
      if (s.compatBusy && !s.compat) return;
      if (s.chEng) { fail('media', {code: v.error.code}); return; }
      if (s.embed) { embedFail(); return; }           // the embedded player gave up (a removed video, embedding refused)
      // 6.1.5: a dropped connection on a plain file: the same link again after 1, 2, 4 s, from the same place
      if (v.error.code === 2 && !s.compat && !isHlsUrl(s.url, s.mime) && (s.netTries || 0) < 3) {
        const url = s.url, at = s.pos ? s.pos() : v.currentTime, was = !v.paused, gen = s.wdGen;
        const wait = 1000 * Math.pow(2, s.netTries++);
        spin.hidden = false; s.netBusy = true;
        setTimeout(() => {
          s.netBusy = false;
          if (!alive() || s.url !== url || s.failed || s.wdGen !== gen) return;
          // 6.1.5: one pending 'set' at a time; play at once (it waits for data); netWait until it loads
          if (s.netSet) v.removeEventListener('loadedmetadata', s.netSet);
          v.src = url; s.netWait = true;
          const set = () => { s.netSet = null; s.netWait = false; if (!alive() || s.wdGen !== gen) return; try { if (at > 0) v.currentTime = at; } catch (e) { /* later */ } if (was || !s.started) play(); };
          s.netSet = set;
          v.addEventListener('loadedmetadata', set, {once: true});
          if (was || !s.started) play();
        }, wait);
        return;
      }
      // 11.6.0: MEDIA_ERR_DECODE on a plain file: the decoder broke (a hardware decoder's glitch, a damaged spot): once per
      // link, a fresh load from the same place (it starts again at a key frame); a second one goes the error path
      if (v.error.code === 3 && !s.compat && !isHlsUrl(s.url, s.mime) && s.decTry !== s.url && s.started) {
        s.decTry = s.url;
        const url = s.url, at = s.pos ? s.pos() : v.currentTime, gen = s.wdGen;
        perfMark('decode_retry');
        spin.hidden = false;
        if (s.netSet) v.removeEventListener('loadedmetadata', s.netSet);
        const set = () => { s.netSet = null; if (!alive() || s.wdGen !== gen || s.url !== url) return; try { if (at > 0) v.currentTime = at + 0.5; } catch (e) { /* later */ } play(); };
        s.netSet = set;
        v.addEventListener('loadedmetadata', set, {once: true});
        try { v.src = url; } catch (e) { fail('media', {code: 3}); }
        return;
      }
      fail('media', {code: v.error.code});
    });
    on(v, 'ended', () => {
      if (!alive() || s.switching) return;
      drawPlay(); wake(false);
      const sq = seqOf(o);
      if (sq && sq.i < sq.list.length - 1) { toPart(sq.i + 1); return; }
      if (total()) saveResume(s.key, total(), total());
      markEv(s, 'ended');                             // 11.6.0: watched to the end: out of Continue watching
      const autoNext = TN.settings.get('player_autonext', true) !== false;
      // V9.0.x: no countdown into the next episode while the sleep watch says drowsy or beyond (sleep.js holdNext):
      // the end card with a "next episode" button is shown instead; any doubt in the check = the usual behaviour
      let slHold = false;
      try { slHold = !!(s.sleep && s.sleep.holdNext && s.sleep.holdNext()); } catch (e) { slHold = false; }
      if (slHold) { try { status.textContent = s.sleep.heldText ? s.sleep.heldText() : ''; } catch (e) { /* no text */ } }
      if (s.nextReq && !s.nextOff && autoNext && !slHold) {
        let n = 10;
        const text = () => t('pl_next_in', n);        // 11.9.0: the text says the unit (seconds), like the link countdown
        nextCard('count', text(), endCard);
        s.countT = setInterval(() => { if (!alive() || s.cardKind !== 'count') { clearInterval(s.countT); return; } n--; const p = card.querySelector('p'); if (p) p.textContent = text(); nextNative(text()); if (n <= 0) { clearInterval(s.countT); goNext(); } }, 1000);
      } else endCard();
    });
    function endCard() {
      showCard({kind: 'end', text: t('pl_ended'), buttons: [s.nextReq ? {label: t('pl_next'), pri: true, act: goNext} : null,
        {label: t('pl_replay'), pri: !s.nextReq, act: () => { seekTo(0, true); play(); }}, o.back ? {label: t('pl_other'), act: () => { const b = o.back; leave(() => b()); }} : null,
        {label: t('pl_close'), act: () => leave()}]});
    }
    // leaving the page or hiding the tab: the position is kept
    const keepPos = () => { if (alive() && total() && !s.live && s.started) saveResume(s.key, v.currentTime, total()); };
    on(G, 'pagehide', keepPos);
    try { if (G.TNSleep || (TN.loadScript && G.localStorage && G.localStorage.getItem('tn_sleep_on') === '1')) (G.TNSleep ? Promise.resolve(G.TNSleep) : TN.loadScript('sleep.js').then(() => G.TNSleep)).then((Z) => { const z = Z && alive() && Z.attach ? Z.attach({video: v, host: root, o, key: () => s.key, url: () => o.url || s.url || '', live: () => !!s.live, alive, keep: keepPos, blocked: () => !!(s.panelOpen && s.panelOpen())}) : null; if (z) { s.sleep = z; s.cleanup.push(() => { s.sleep = null; z.close(); }); } }).catch(() => null); } catch (e) { /* V9.0 (4יד) sleep watch: optional */ }
    on(doc, 'visibilitychange', () => { if (doc.visibilityState === 'hidden') keepPos(); else if (!v.paused) wake(true); });

    // ---------- history (written when the picture starts; what Kodi wrote for the same key is kept)
    function noteHistory() {
      const h = o.history;
      if (!h || !h.key) return;
      try {
        const old = ((TN.store && TN.store.history && TN.store.history()) || []).find((x) => x && x.key === h.key) || {};
        TN.noteHistory({key: h.key, label: h.label || old.label || o.title || '', play: h.play || old.play || '', plot: h.plot || old.plot || '',
          thumb: h.thumb || old.thumb || '', fanart: h.fanart || old.fanart || ''});
      } catch (e) { /* the list is not the player's problem */ }
    }

    // ---------- lock screen / headset / remote media keys, screen stays on
    function mediaMeta() {
      const ms = navigator.mediaSession;
      if (!ms || !G.MediaMetadata) return;
      try {
        ms.metadata = new G.MediaMetadata({title: o.title || '', artist: o.sub || '', album: 'BN Stream', artwork: chan ? (chan.logo ? [{src: chan.logo}] : []) : poster ? [{src: poster}] : []});
        const set = (a, f) => { try { ms.setActionHandler(a, f); } catch (e) { /* this browser has no such action */ } };
        set('play', () => play()); set('pause', () => v.pause()); set('stop', () => leave());
        set('seekbackward', s.live ? null : () => nudge(-1)); set('seekforward', s.live ? null : () => nudge(1));
        set('seekto', s.live ? null : (d) => { if (d && d.seekTime >= 0) seekTo(d.seekTime, true); });
        set('nexttrack', chCan() ? () => chStep(1) : s.nextReq ? () => goNext() : null);
        set('previoustrack', chCan() ? () => chStep(-1) : s.live ? null : () => seekTo(0, true));
      } catch (e) { /* no media session */ }
    }
    // 11.15 INPUT: the state the system shows (a car's screen, a lock screen, a headset): with an engine that draws the
    // picture itself (the app's player, the built-in engine, an embedded player) the browser cannot tell by itself
    function msState(st) { try { const ms = navigator.mediaSession; if (ms && 'playbackState' in ms) ms.playbackState = st; } catch (e) { /* none */ } }
    function mediaPos() {
      const ms = navigator.mediaSession;
      try { if (ms && ms.setPositionState && total() && !s.live) ms.setPositionState({duration: total(), playbackRate: v.playbackRate || 1, position: Math.min(total(), Math.max(0, v.currentTime))}); } catch (e) { /* bad state */ }
    }
    s.cleanup.push(() => {
      const ms = navigator.mediaSession;
      if (!ms) return;
      msState('none');
      try { ms.metadata = null; ['play', 'pause', 'stop', 'seekbackward', 'seekforward', 'seekto', 'nexttrack', 'previoustrack'].forEach((a) => { try { ms.setActionHandler(a, null); } catch (e) { /* none */ } }); } catch (e) { /* none */ }
    });
    let lock = null;
    function wake(want) {
      try {
        if (want && !lock && navigator.wakeLock && doc.visibilityState === 'visible') navigator.wakeLock.request('screen').then((l) => { if (!alive() || v.paused) { l.release().catch(() => {}); return; } lock = l; l.addEventListener('release', () => { if (lock === l) lock = null; }); }, () => {});
        else if (!want && lock) { lock.release().catch(() => {}); lock = null; }
      } catch (e) { /* not supported */ }
    }
    s.cleanup.push(() => wake(false));

    // ---------- next episode
    // 11.17.0: asked again near the end when the first answer was empty (no network then), and found by the file's name when
    // the film was opened by itself (sources.js nextOfFile)
    let nextN = 0, nextBusy = false;
    async function nextAsk() {
      if (s.nextReq || nextBusy || nextN >= 3 || s.live || !alive()) return;
      nextBusy = true; nextN++;
      let n = null;
      try { n = o.next ? await o.next() : null; } catch (e) { n = null; }
      if (!n && !o.next && alive() && !(o.embed && o.embed.kind)) {
        const m = o.meta || {}, rel = m.release || o.release || '';
        if (EP_NAME.test(rel + ' ' + (o.title || ''))) {
          try { const src = await TN.provider('sources'); n = src && src.nextOfFile ? await src.nextOfFile({release: rel, title: o.title || ''}) : null; } catch (e) { n = null; }
        } else nextN = 3;
      }
      nextBusy = false;
      if (alive() && n) { s.nextReq = n; nextB.hidden = false; mediaMeta(); }
    }
    if (o.next) nextAsk(); else on(v, 'playing', () => { if (!nextN) nextAsk(); });
    // V10 P9 (flag nextready): the next episode is searched and its best link prepared ahead (sources.js ahead)
    function nextAhead(d) {
      if (s.aheadOn || !o.ahead || !s.nextReq || s.nextOff || s.live || !(d > 120) || d - v.currentTime > Math.max(120, Math.min(d * 0.4, 1500))) return;
      s.aheadOn = true;
      let stop = null;
      try { stop = o.ahead(s.nextReq); } catch (e) { stop = null; }
      if (typeof stop === 'function') s.cleanup.push(stop);
    }
    async function goNext() {
      const n = s.nextReq;
      // 11.6.0: N / the button / the countdown / Skip credits twice opened the next episode twice (the second leave() found
      // no session and ran its fn at once), and a Back pressed while the sources module loaded still opened it
      if (!n || s.nexting) return;
      s.nexting = true;
      const src = await TN.provider('sources').catch(() => null);
      if (!alive()) return;
      const seen = {sniff: s.sniff || null};           // 11.19.0: what this file holds: the next link is to be like it (sources.js openNext)
      leave(() => { if (src) (src.openNext || src.open)(n, seen); });
    }

    // ---------- subtitles (through subs.js)
    let S = null;
    const subQuery = () => {
      const m = o.meta || {};
      return {type: m.type || (m.season != null ? 'tv' : 'movie'), imdb: m.imdb || '', tmdb: m.id || m.tmdb || '', title: m.title || o.title || '', year: m.year || '',
        season: m.season, episode: m.episode, olang: m.olang || '', release: m.release || o.release || '', url: linkKind(s.url) === 'http' ? s.url : '', position: v.currentTime || 0};
    };
    // 11.19.0 (owner: "in every playback"): a file with no id whose name says the film (year) or the episode is searched too:
    // subs.js S.ident finds the title behind the name
    const hasId = () => { const m = o.meta || {}; return !!(m.imdb || m.id || m.tmdb) || (!s.live && !o.embed && fileTitle(m.release || o.release || '', m.title || o.title || '')); };
    async function subsSvc() { if (!S) { S = await TN.provider('subs').catch(() => null); if (alive()) { overlaySync(); if (S) subPosInit(); } } return S; }      // 11.17.0: every way a subtitle comes on has its place (only the automatic one had)
    // 11.2: where the subtitles sit (subpos.js, per device) - higher by default, drag, presets, remote up/down - and an
    // optional black box over the band of the video's own burned-in subtitles, ours drawn on top of it
    const subPos = {el: null, mask: null, host: null, ovl: null, tm: 0, grip: null};
    async function subPosInit() {
      if (subPos.tm) return;
      if (!G.TNSubPos) { try { await TN.loadScript('subpos.js'); } catch (e) { return; } }
      if (!alive() || !G.TNSubPos || subPos.tm) return;
      const SP = G.TNSubPos;
      subPos.mask = el('div', 'pl-submask'); subPos.mask.hidden = true;
      subPos.host = el('div', 'pl-maskcues'); subPos.mask.append(subPos.host);
      subPos.grip = el('div', 'pl-subgrip', '⇅'); subPos.grip.title = t('pl_subpos_drag');
      root.insertBefore(subPos.mask, cuesEl); root.insertBefore(subPos.grip, cuesEl);
      const stopDrag = SP.drag(subPos.grip, v, (p) => { if (p != null) { SP.set({pos: Math.round(p)}); subPosApply(); } });
      subPos.tm = setInterval(subPosApply, 400);
      s.cleanup.push(() => { clearInterval(subPos.tm); stopDrag(); if (subPos.ovl) { try { subPos.ovl.stop(); } catch (e) { /* gone */ } } });
      subPosApply();
    }
    const cueNow = () => (s.compat && typeof s.compat.cueTime === 'function' ? s.compat.cueTime() : v.currentTime);
    function subPosApply() {
      const SP = G.TNSubPos;
      if (!SP || !subPos.mask) return;
      const st = SP.get(), masked = st.mask === 'on' && !!S && !s.embed;
      // the video's own box inside the player (letterbox aware): the band and the line are % of the picture
      // (12.0.1: in the page's own px, which the styles below are in: the box as drawn is another size under html zoom)
      const B = root.getBoundingClientRect(), R = {width: root.offsetWidth || B.width, height: root.offsetHeight || B.height}, vw = v.videoWidth || 16, vh = v.videoHeight || 9;
      const sc = Math.min(R.width / vw, R.height / vh) || 0, ph = vh * sc || R.height, top0 = (R.height - ph) / 2;
      root.style.setProperty('--sub-pos', (top0 + ph * st.pos / 100) + 'px');
      subPos.grip.hidden = !subsOn();
      if (!masked && !DOMCUES) SP.applyCues(v, st.pos);
      domCues(!masked);
      root.style.setProperty('--dom-pos', (R.height * st.pos / 100) + 'px');
      root.classList.toggle('pl-masked', masked);
      subPos.mask.hidden = !masked;
      if (masked) {
        subPos.mask.style.top = (top0 + ph * st.band.top / 100) + 'px'; subPos.mask.style.height = (ph * st.band.h / 100) + 'px';
        if (!subPos.ovl && S.overlay) subPos.ovl = S.overlay(v, {host: subPos.host, clock: () => cueNow()});
      } else if (subPos.ovl) { try { subPos.ovl.stop(); } catch (e) { /* gone */ } subPos.ovl = null; }
    }
    // a few frames 0.7 s apart; the band that shows most often (a cross-origin video cannot be read: the default band stays)
    async function subBandDetect() {
      const SP = G.TNSubPos;
      if (!SP) return false;
      const got = [];
      for (let k = 0; k < 6 && alive(); k++) { got.push(SP.sample(v)); await new Promise((ok) => setTimeout(ok, 700)); }
      const b = SP.vote(got);
      if (b) SP.set({band: b});
      subPosApply();
      return !!b;
    }
    // 11.2: automatic subtitles without AI - a text subtitle in another language (found online, inside the file, YouTube
    // captions) translated by the free public translators (freetr.js). Also what AI falls back to when it cannot run.
    // 11.5: the run's state stays on a line under its row in the subtitle panel (s.free = {busy, msg, fail}), and the
    // message stays on screen long enough to read - before, a 1.1 s flash under the open panel looked like "nothing happens".
    s.free = {busy: false, msg: '', fail: false};
    function freeSay(msg, fail, busy) {
      s.free = {busy: !!busy, msg: String(msg || ''), fail: !!fail};
      flash(s.free.msg, busy ? 0 : 5000);
      if (s.panelKind === 'subs') { try { redraw(); } catch (e) { /* the panel is closing */ } }
    }
    async function freeAuto(quiet) {
      if (s.free.busy) return false;
      if (!G.TNFreeTr) { try { await TN.loadScript('freetr.js'); } catch (e) { /* below */ } }
      const FT = G.TNFreeTr, sv = await subsSvc();
      if (!FT || !sv || !alive()) { if (!quiet && alive()) freeSay(t('pl_free_fail'), true); return false; }
      const to = String(sv.prefLang ? sv.prefLang() : TN.lang());
      if (!quiet) freeSay(t('pl_free_run'), false, true); else s.free.busy = true;
      let vtt = null, label = '', why = '';
      const errors = {};
      try {
        const ek = o.embed || {}, yt = ek.kind === 'youtube' ? String(ek.id || '') : '';
        if (yt) { try { const c = await FT.ytCaptions(yt, {lang: to}); if (c) { vtt = c.lang === to ? c.vtt : await FT.translateVtt(c.vtt, to, {src: c.lang}); label = 'YouTube · ' + c.lang.toUpperCase(); } } catch (e) { why = 'tr'; } }
        if (!vtt) {
          if (!s.found || !s.found.length) { try { s.found = await sv.find(subQuery(), {errors}); } catch (e) { s.found = s.found || []; errors.all = String((e && e.message) || e); } }
          // every candidate in order (the best first), so one broken file or translator does not end the run
          const pool = (s.found || []).concat(s.extra || []).filter((x) => x && x.source !== 'free' && !x.bad);
          for (let k = 0; k < 4 && !vtt && alive(); k++) {
            const src = FT.pickSource(pool, to);
            if (!src) break;
            pool.splice(pool.indexOf(src), 1);
            try {
              const raw = src.vtt != null ? src.vtt : await src.fetchVtt();
              const same = String(src.lang || '').slice(0, 2) === to.slice(0, 2);
              vtt = same ? String(raw) : await FT.translateVtt(String(raw), to, {src: src.lang});
              label = src.label || src.lang;
            } catch (e) { why = 'tr'; vtt = null; }
          }
        }
        if (!vtt) {    // a text track inside the file (MKV / MP4 / HLS) in another language
          const tt = v.textTracks || [];
          for (let i = 0; i < tt.length && !vtt; i++) {
            const tr = tt[i], cs = tr.cues;
            if (!cs || !cs.length || String(tr.language || '').slice(0, 2) === to.slice(0, 2)) continue;
            try {
              const lines = Array.prototype.map.call(cs, (c) => c.text);
              const r = await FT.translateLines(lines, to, {src: tr.language || ''});
              const T = G.TNSrt;
              if (T) vtt = T.toVtt(Array.prototype.map.call(cs, (c, k) => ({start: c.startTime, end: c.endTime, text: r.lines[k]})));
              label = tr.label || tr.language || 'track';
            } catch (e) { why = 'tr'; }
          }
        }
      } catch (e) { vtt = null; why = why || 'tr'; }
      s.free.busy = false;
      if (!alive()) return false;
      if (!vtt) {
        const errs = Object.keys(errors).map((k) => errors[k]).filter(Boolean);
        const keyBad = errs.some((m) => /\(key\)|os_key|401|403/.test(String(m)));
        const msg = why === 'tr' ? t('pl_free_fail')
          : (s.found && s.found.length) ? t('pl_free_fail')
          : keyBad ? t('pl_free_key')
          : errs.length ? t('pl_free_err', errs.slice(0, 2).join(' · ').slice(0, 120))
          : t('pl_free_none');
        if (!quiet || why) freeSay(msg, true); else s.free = {busy: false, msg, fail: true};
        return false;
      }
      const x = {label: t('pl_free_auto') + ' · ' + label, lang: to, source: 'free', vtt};
      s.extra.push(x);
      await pickSub(x, !!quiet);
      freeSay(t('pl_free_ok', label), false);
      return true;
    }
    // 6.7.3: what is chosen in the subtitle menu - {kind: 'off'|'emb'|'given'|'found'|'ai', ref (the list entry)}.
    // The mark follows this (and the AI state of subs.js), never a comparison of labels.
    s.subSel = {kind: 'off'}; s.subPrev = null; s.aiSeq = 0; s.pickSeq = 0; s.aiBusy = false; s.aiPhase = 'idle';
    const isAiEntry = (x) => !!x && (x.ai === true || x.source === 'subs_ai' || x.source === 'subsrv');
    const kindOf = (x) => (x.embedded ? 'emb' : s.extra.indexOf(x) >= 0 ? 'given' : 'found');
    function selNow(emb) {
      const k = s.subSel.kind;
      if (k === 'ai' || !S) return s.subSel;
      emb = emb || embList();                         // 11.6.0: + the app player's tracks
      const on = emb.find((x) => x.on);
      if (on) return {kind: 'emb', ref: on};
      const cur = S.current(v);
      if (!cur) return {kind: 'off'};
      if ((k === 'given' || k === 'found') && s.subSel.ref) return s.subSel;
      return cur.ref ? {kind: kindOf(cur.ref), ref: cur.ref} : {kind: 'off'};
    }
    // "AI for this series": the next episode starts with it ({key: {lang, at}}, the 200 newest)
    const seriesKey = () => { const m = o.meta || {}; const id = m.tmdb || m.id || m.imdb; return id && (m.type === 'tv' || m.season != null) ? String(id) : ''; };
    function rememberSeries(lang) {
      const k = seriesKey();
      if (!k) return;
      const all = TN.get('subs_ai_series', {}) || {};
      all[k] = {lang, at: Date.now()};
      const ks = Object.keys(all);
      if (ks.length > 200) ks.sort((x, y) => all[x].at - all[y].at).slice(0, ks.length - 200).forEach((x) => delete all[x]);
      TN.put('subs_ai_series', all);
    }
    function forgetSeries() {
      const k = seriesKey();
      if (!k) return;
      const all = TN.get('subs_ai_series', {}) || {};
      if (all[k]) { delete all[k]; TN.put('subs_ai_series', all); }
    }
    // ---- the AI status in words
    const provName = (p) => ({gemini: 'Gemini', claude: 'Claude', gtx: 'Google Translate', tm: t('pl_tm_src')}[p] || 'AI');   // 11.6.0: lines from the translation memory
    const leadTxt = (x) => { if (x === Infinity) return '✓'; const n = Math.max(0, Math.round(Number(x) || 0)); return Math.floor(n / 60) + ':' + pad2(n % 60); };
    function aiText(a) {
      const n = a.total ? ' · ' + a.done + '/' + a.total : '';
      switch (a.phase) {
        case 'finding': return t('pl_ai_find');
        case 'server': return t('pl_ai_srv', Math.round(Number(a.pct) || 0));
        case 'listening': return t('pl_ai_listen');
        case 'prep': return a.text || t('pl_ai_wait');
        case 'translating': return t('pl_ai_tr', provName(a.provider), a.done || 0, a.total || 0, leadTxt(a.lead));
        case 'fallback': return t('pl_ai_fb', provName(a.err && a.err.provider), provName('gtx')) + n;
        case 'waiting': return t('pl_ai_quota', provName(a.provider), Math.max(0, Math.ceil(((a.until || 0) - Date.now()) / 1000)));
        case 'on': return a.mode === 'audio' && a.text ? a.text : t('pl_ai_done');
        case 'done': return (a.fb ? t('pl_ai_fb', provName(a.err && a.err.provider), provName('gtx')) : a.cached && !a.provider ? t('pl_ai_cached') : t('pl_ai_done') + (a.provider ? ' · ' + provName(a.provider) : '')) + n;
        case 'failed': return t('pl_ai_fail', (a.err && a.err.text) || '') + (a.back ? ' · ' + t('pl_ai_back') : '');
        default: return '';
      }
    }
    function paintAi(a) {
      const ph = s.aiBusy && a.phase === 'failed' ? 'finding' : a.phase;      // one path gave up, the next one is being tried
      const txt = ph === a.phase ? aiText(a) : t('pl_ai_find');
      aiChip.hidden = ph === 'idle';
      aiTxt.textContent = txt;
      aiChip.classList.toggle('pl-fail', ph === 'failed');
      aiChip.classList.toggle('pl-soft', ph === 'waiting' || ph === 'fallback');
      aiRetryB.hidden = aiCloseB.hidden = ph !== 'failed';
      paintAiB();
      const line = s.panelKind === 'subs' && !panel.hidden ? panel.querySelector('.pl-aistat') : null;
      if (line) { line.textContent = txt; line.hidden = ph === 'idle'; }
      return ph;
    }
    function onAiState(a) {
      if (!alive()) return;
      // the AI that was on screen gave up for good: back to what was there before, with the reason
      if (a.phase === 'failed' && s.subSel.kind === 'ai' && !s.aiBusy) { aiFail(a.err); return; }
      const ph = paintAi(a), changed = ph !== s.aiPhase;
      s.aiPhase = ph;
      clearInterval(s.aiTickT); s.aiTickT = 0;
      if (ph === 'waiting') s.aiTickT = setInterval(() => { if (alive() && S) paintAi(S.aiState(v)); else clearInterval(s.aiTickT); }, 1000);
      if (!changed) return;
      aiChip.classList.add('pl-exp');                    // readable for 4 s after every change, then a dot while the controls hide
      clearTimeout(s.aiExpT); s.aiExpT = setTimeout(() => aiChip.classList.remove('pl-exp'), 4000);
      if (s.panelKind === 'subs') redraw();
      if (s.panelKind === 'ai') redraw();
    }
    function aiWatch(sv) {
      if (s.aiWatched) return;
      s.aiWatched = true;
      const un = sv.onAi(v, onAiState);
      let rt = 0;
      const later = () => { clearTimeout(rt); rt = setTimeout(() => { if (alive() && s.panelKind === 'subs') redraw(); }, 60); };
      const tl = v.textTracks;
      if (tl && tl.addEventListener) { tl.addEventListener('addtrack', later); tl.addEventListener('change', later); }
      s.cleanup.push(() => {
        un(); clearTimeout(rt); clearTimeout(s.aiExpT); clearInterval(s.aiTickT); s.aiSeq++;
        if (tl && tl.removeEventListener) { tl.removeEventListener('addtrack', later); tl.removeEventListener('change', later); }
        try { sv.detach(v); } catch (e) { /* gone */ }
      });
    }
    // an AI run in flight (or on screen) is over: another subtitle or none was chosen
    function aiCancel() {
      s.aiSeq++; s.aiBusy = false; s.subPrev = null;
      if (S) { S.aiClaim(v); if (S.aiState(v).phase !== 'idle') S.setAi(v, {phase: 'idle'}); }
    }
    // 6.7.4: the player leaves this link (switchLink): the subtitles that belong to the file end with it - its own
    // tracks, and the AI that listens to it (its run stops: no hidden copy of the old link keeps downloading). The
    // next link then looks for its own (initSubs runs again; the AI again when it was on). An attached file stays.
    function subsUnbind() {
      if (!S || !s.subsInit) return;
      let embOn = false, cur = null;
      try { embOn = S.embedded(v, s.hls).some((x) => x.on); cur = S.current(v); } catch (e) { /* no tracks */ }
      const b = subsBound({busy: s.aiBusy, source: cur && cur.source, embOn});
      if (!b) return;
      aiCancel();
      if (S.cancelPending) { try { S.cancelPending(v); } catch (e) { /* nothing waits */ } }
      try { S.off(v, s.hls); } catch (e) { /* gone */ }
      s.subSel = {kind: 'off'}; s.lastPick = null; s.subPrev = null;
      s.aiAgain = b === 'ai';
      s.subsInit = false; s.subsDec = '';             // 23/12: the next link decides its own subtitle order
      if (s.panelKind === 'subs' || s.panelKind === 'ai') redraw();
    }
    // V10 P9 (flag subsearly): the subtitle search starts at the press, beside the link; initSubs uses its answer. Not
    // when the video brings its own file, or when the viewer's subtitle server would be asked (it needs the address)
    // 23/12 (owner): also whenever the AI could come next (aiWanted + a key): the order (subsGate) asks the sources
    // before any AI, so their answer is wanted as early as possible (it also tells the gate that one is being fetched)
    // 24/12 (owner: "the search in the sources runs ONLY if there are no built-in Hebrew subtitles"): never before the
    // file's own tracks were read and hold none in the language (biNow 'no'); biNow calls this again the moment they do
    function subsEarly() {
      let on = false;
      try { const ov = TN.get('link_v10_subsearly', null); on = G.TNLink ? G.TNLink.flag('subsearly', ov) : ov === true; } catch (e) { on = false; }
      try { if (!on) on = aiWanted() && aiKeys(); } catch (e) { /* the flag alone */ }
      if (!on || s.live || o.embed || s.extra.length || !hasId() || (o.meta || {}).embeddedHe) return;
      if (s.found || s.early || biNow() !== 'no') return;
      subsSvc().then((sv) => {
        if (!sv || !alive() || s.found || s.early || !sv.autoOn || !sv.autoOn() || (sv._internal && sv._internal.srvUrl && sv._internal.srvUrl())) return;
        const errors = {};
        perfMark('subs_early');
        const p = Promise.resolve(sv.find(subQuery(), {errors})).catch(() => null);
        p.then((l) => { if (l && hebIn(l)) s.subsHeb = true; }, () => null);
        s.early = {errors, p};
      }).catch(() => null);
    }
    async function initSubs() {
      if (s.subsInit) return;
      s.subsInit = true;
      const again = !!s.aiAgain; s.aiAgain = false;
      const sv = await subsSvc();
      if (!sv || !alive()) return;
      aiWatch(sv);
      subPosInit();
      perfMark('subs_start');
      if (s.embed) { try { await embedCaptions(); } catch (e) { /* no captions */ } if (!alive()) return; }
      // 11.6.0 (owner 17/12): a track of the file in the viewer's language comes first, before a given subtitle: it is
      // on screen (embOn) and nothing is searched, improved or translated by itself.
      // 24/12 (owner): ALWAYS decided first, on every engine - this waits for the engine's track list (biSettled: the app's
      // player 12 s, hls.js / <video> 8 s at most, nothing where the engine can never list them); before, the search began
      // beside it (and at the link press) and the app's list could come after the order had already gone to the sources
      if (!s.embed) { embWatch(); await biSettled(); if (!alive()) return; }
      if (s.emb.ph === 'on') { subsDecide('sub', 'builtin'); if (s.panelKind === 'subs') redraw(); return; }
      if (!sv.autoOn || !sv.autoOn()) { subsDecide('ai', 'auto_off'); return; }   // 23/12: no automatic subtitles: the AI by its own setting, as before
      try {
        // a subtitle that came with the video; of an embedded video's own captions only one in the viewer's language
        const wantCc = sv.prefLang ? sv.prefLang() : TN.lang();
        // 11.0.2 (owner 14/12): a given subtitle in another language no longer stops the search for one in the
        // viewer's language - it is kept as the fallback when the sources have nothing
        const wantL = aiDst();
        const xs = s.extra.filter((x) => x && !x.embedCc && !x.ai);
        const xw = xs.find((x) => x.lang && normL(x.lang) === wantL) || null;
        const x0 = xw || (!hasId() ? xs[0] : null) || s.extra.find((x) => x.embedCc && x.lang === wantCc) || null;
        s.subFallback = !x0 && xs.length ? xs[0] : null;
        if (x0) {
          // the viewer may choose something (AI, another subtitle, none) while this one downloads: then it stays away
          const x = x0, seq0 = s.aiSeq, pseq0 = s.pickSeq;
          if (x.vtt == null) x.vtt = await x.fetchVtt();
          if (alive() && seq0 === s.aiSeq && pseq0 === s.pickSeq && s.subSel.kind === 'off') {
            sv.attach(v, String(x.vtt), {label: x.label || 'sub', lang: x.lang || '', key: s.key, source: x.source || 'given', ref: x});
            s.lastPick = x; s.subSel = {kind: 'given', ref: x}; flash(t('pl_subs_on', x.label || ''));
            // 11.6.0 (owner 17/12): a given subtitle in the viewer's language is checked, its weak lines improved and its
            // timing measured against the sound, like one found online
            if (!x.embedCc && x.lang && normL(x.lang) === wantL) { subImprove(); autoSyncFor(x); subVerify(x).catch(() => null); }
            subsDecide(x.lang && normL(x.lang) === wantL ? 'sub' : 'ai', 'given');      // 23/12: (one in another language: the AI, as before)
          }
          return;
        }
        // 7.1 (V7.0 G6, airesolve.js): the plan decides the search and the AI together. A built-in track in the
        // target language -> the AI stays dormant and nothing is searched; otherwise the search runs while the AI
        // warms up in parallel (scripts + engine), never one after the other
        let plan = null;
        try {
          const R = AIR();
          if (R && typeof R.decide === 'function') {
            let embT = [];
            try { embT = S && S.embedded ? S.embedded(v, s.hls) || [] : []; } catch (e) { embT = []; }
            try { if (s.compat && typeof s.compat.textStreams === 'function') embT = embT.concat(s.compat.textStreams()); } catch (e) { /* none */ }
            plan = R.decide({want: aiDst(), embedded: embT, given: (s.extra || []).filter((x) => x && !x.embedCc), found: s.found || null,
              aiOn: aiWanted(), keys: aiKeys(), live: !!s.live, embed: !!s.embed});
            s.g6 = plan;
            if (!s.g6m && typeof R.create === 'function') { try { s.g6m = R.create({}); } catch (e) { s.g6m = null; } }
            if (s.g6m) { try { s.g6m.feed('facts', {want: aiDst(), embedded: embT, given: s.extra || [], found: s.found || null, aiOn: aiWanted(), keys: aiKeys(), live: !!s.live, embed: !!s.embed}); } catch (e) { /* the plan above */ } }
            if (plan.ai === 'text' || plan.ai === 'sound' || plan.ai === 'warm') { try { if (TN.loadAi) TN.loadAi().catch(() => null); } catch (e) { /* later */ } }
          }
        } catch (e) { plan = null; }
        // 11.6.0 (owner 17/12): a track of the file is never improved (the translation tools stay off for it); after a
        // fallback (embFallback: the track proved empty) it is not taken again
        const emb = s.emb.ph === 'fb' ? null : await sv.auto(v, subQuery(), {hls: s.hls, embeddedOnly: true});
        if (emb) { subsDecide('sub', 'builtin'); if (alive()) flash(t('pl_subs_on', emb.label)); return; }
        if (plan && plan.mode === 'native') { subsDecide('sub', 'builtin'); return; }    // (a picture track in the language: the browser shows it; no search, no AI)
        // the viewer chose AI for this series: the next episode starts with it
        const sk = seriesKey();
        // 6.7.4: also when the AI was on for the link the player just left
        // 23/12 (owner): where the engine would start by itself (aiPreCan) the series memory no longer runs before the
        // sources: the order decides (before, the engine's own pre-roll had already started there and a subtitle found in
        // the language replaced it). 24/12: without the engine (the 6.7 path) too - the series memory and the AI of the link
        // just left now come AFTER the search (seriesAi below); only the viewer's own AI press of the link left comes first
        const seriesAi = (again && !s.emb.man) || !!(sk && (TN.get('subs_ai_series', {}) || {})[sk] && !aiPreCan());
        // aiNow raises aiSeq once at its start; any other move of the counters means the viewer chose something
        // meanwhile (off, another subtitle, AI by hand): that is not a failure, so the automatic flow stays away
        const aiAuto6 = async () => {
          const want = s.aiSeq + 1, p0 = s.pickSeq;
          if (await aiNow({auto: true})) return true;
          return !alive() || s.aiSeq !== want || s.pickSeq !== p0;
        };
        if (again && s.emb.man && s.subSel.kind === 'off' && (await aiAuto6())) return;
        // 11.0.2 (owner 14/12): the order is the file's own track -> a subtitle in the viewer's language from the
        // sources (auto-synced) -> AI by itself. The AI may have started on its own (pre-roll / aiLate) before the
        // search ended: the search still runs, and a subtitle found in the language takes the AI's place.
        const autoAi = () => !!(s.engOn && s.aiAuto != null && s.aiAuto === s.pickSeq);
        if (!hasId() || (s.subSel.kind !== 'off' && !autoAi())) {
          if (!hasId()) { subsDecide('ai', 'noid'); if (seriesAi && s.subSel.kind === 'off') await aiAuto6(); }
          return;
        }
        const seq = s.aiSeq, pseq = s.pickSeq, mine = () => alive() && seq === s.aiSeq && pseq === s.pickSeq;
        s.subsBusy = t('pl_subs_searching'); say(s.subsBusy);
        if (!s.found) {
          const e0 = s.early, early = e0 ? await e0.p : null;
          const errors = early ? e0.errors : {};
          s.early = null;
          if (!s.found) s.found = early || await sv.find(subQuery(), {errors});
          s.subsErr = Object.keys(errors).map((k) => errors[k]).filter(Boolean).join(' · ');
          if (s.g6m) { try { s.g6m.feed('found', s.found || []); } catch (e) { /* the machine is optional */ } }
        }
        if (!alive()) return;
        fitMark(s.found);                                // 11.19.0: one already found to be of something else is not taken again
        s.subsHeb = hebIn(s.found);
        // 23/12 (owner): the first play still waits on this answer (subsGate) - nothing in the language from the sources:
        // now it is the AI's turn, and the gate starts it with its pre-roll (aiTextSwitch then feeds it a subtitle in
        // another language as text, as before). One in the language: it is fetched and checked below, still without AI.
        const held = subsOrderOn();
        if (held && !s.subsHeb) { if (pseq === s.pickSeq) { s.subsBusy = ''; say(''); } if (mine()) subsDecide('ai', 'nohe'); return; }
        if (autoAi()) {
          const inLang = (s.found || []).some((x) => x && !isAiEntry(x) && !x.bad && x.lang && normL(x.lang) === aiDst());
          // 11.6.0 (owner 17/12): no subtitle in the language, but one in another: it becomes the AI's source (aiTextSwitch)
          if (!inLang || !mine()) { s.subsBusy = ''; say(''); if (!inLang && mine()) aiTextSwitch().catch(() => false); return; }       // nothing better: the AI goes on
          engStop(); s.aiAuto = null; s.subSel = {kind: 'off'}; s.lastPick = null; aiUnwarm();
          if (s.pre && s.pre.active()) s.pre.go('found');                       // the held play() runs now
        }
        // 23/12: while the first play waits, only human subtitles (an AI entry here would be a second AI beside the
        // engine the gate starts when none of them works); the AI the gate started after its time limit gives way to one
        // that arrives late (as a found subtitle always replaced the AI that started by itself)
        const got = await sv.auto(v, subQuery(), {hls: s.hls, key: s.key, list: held ? (s.found || []).filter((x) => !isAiEntry(x)) : s.found, dur: total(), skipEmbedded: s.emb.ph === 'fb', alive: () => mine() && (s.subSel.kind === 'off' || autoAi()),   // 11.6.0: dur for the coverage check; a file track that proved empty is skipped
          say: (x) => { if (mine()) { s.subsBusy = x; say(x); } }});
        if (!alive()) return;
        if (pseq === s.pickSeq) { s.subsBusy = ''; say(''); }   // (a subtitle the viewer picked meanwhile owns the line)
        if (got && !isAiEntry(got) && mine() && autoAi()) { engStop(); s.aiAuto = null; s.subSel = {kind: 'off'}; s.lastPick = null; if (s.pre && s.pre.active()) s.pre.go('found'); }
        if (got && mine() && s.subSel.kind === 'off') {
          subsDecide(isAiEntry(got) ? 'none' : 'sub', got.source || '');
          if (isAiEntry(got)) {
            s.subSel = {kind: 'ai'}; s.lastPick = {ai: true};
            // a live translation that gave up before this one worked left "failed": the server's subtitles are on now
            const ph = sv.aiState(v).phase;
            if (ph === 'failed' && !got.live) { sv.aiClaim(v); sv.setAi(v, {phase: 'idle'}); }
            if (sv.aiState(v).phase === 'idle') sv.setAi(v, {phase: 'on', mode: 'server'});
          } else { s.subSel = {kind: 'found', ref: got}; s.lastPick = got; autoSyncFor(got); if (!got.embedded && got.lang && normL(got.lang) === aiDst()) { subImprove(); subVerify(got).catch(() => null); } }      // 11.0.2: auto-sync also for an automatic pick; 11.6.0: its weak lines improved (never a track of the file)
          flash(t('pl_subs_on', got.label || ''));
        } else if (!got && sv.aiState(v).phase === 'failed' && s.subSel.kind === 'off') sv.setAi(v, {phase: 'idle'});   // nobody asked for it: no sticky failure
        if (!got && mine() && s.subSel.kind === 'off') {
          // 23/12: the first play still waits: the gate starts the AI with its pre-roll (the owner's hold rule)
          if (subsOrderOn()) { subsDecide('ai', 'nohe'); return; }
          // 24/12: the series memory / the AI of the link just left (the 6.7 path), only now that the sources had nothing
          if (seriesAi && (await aiAuto6())) { if (alive() && !s.subsDec) subsDecide('ai', 'series'); return; }
          if (!alive() || !mine() || s.subSel.kind !== 'off') return;
          subsDecide('ai', 'nohe');
          // 11.0.2: nothing in the language from the sources -> AI by itself (keys + setting), else the given fallback
          if (aiWanted() && aiKeys() && !s.embed && !s.live && !s.engOn && ENG()) { s.aiAuto = s.pickSeq; if (engStart(v.currentTime || 0)) { s.preDone = true; paintAiB(); if (s.found && !s.subsHeb) aiTextSwitch().catch(() => false); return; } s.aiAuto = null; }
          const fb = s.subFallback;
          if (fb) { if (fb.vtt == null) fb.vtt = await fb.fetchVtt(); if (alive() && mine() && s.subSel.kind === 'off') { sv.attach(v, String(fb.vtt), {label: fb.label || 'sub', lang: fb.lang || '', key: s.key, source: fb.source || 'given', ref: fb}); s.lastPick = fb; s.subSel = {kind: 'given', ref: fb}; flash(t('pl_subs_on', fb.label || '')); } }
          // 11.6.0: AI wanted but no key on this device: the free translators (subtitles in another language, translated)
          // start by themselves; before, they ran only after an AI attempt failed, so "automatic subtitles without AI" never came
          else if (alive() && mine() && s.subSel.kind === 'off' && aiWanted() && !aiKeys() && !s.live) freeAuto(true).then((ok) => { if (ok && alive()) flash(t('pl_free_fb')); }, () => {});
        }
        if (!got && !s.subsDec) subsDecide('ai', 'nohe');
      } catch (e) { if (alive()) { s.subsBusy = ''; say(''); if (!s.subsDec) subsDecide('ai', 'error'); } }
      if (alive() && s.panelKind === 'subs') redraw();
    }
    function subsOn() { return !!(S && (s.subSel.kind === 'ai' || S.current(v) || embList().some((x) => x.on))); }   // 11.6.0: + the app player's tracks
    function subsOff() {
      engStop();                                       // V7.0: the engine's track goes with it
      if (!S) return;
      aiCancel();                                      // an AI run that listens or translates stops here
      S.off(v, s.hls);
      natOff();                                        // 11.6.0: the app player's own track too
      if (s.embed && s.embed.ccOn) embedCc(false);
      s.subSel = {kind: 'off'};
      forgetSeries();
      if (s.panelKind === 'subs') redraw();
    }
    async function subsToggle() {
      const sv = await subsSvc();
      if (!sv || !alive()) return;
      if (subsOn()) { subsOff(); flash(t('pl_subs_off')); return; }
      // on again: what was showing (the AI too), else a track of the file, else the best one found, else the list
      if (s.lastPick) { pickSub(s.lastPick); return; }
      const emb = embList(), want = sv.prefLang ? sv.prefLang() : TN.lang();   // 11.6.0: + the app player's tracks
      if (emb.length) { pickSub(emb.find((x) => x.lang === want) || emb[0]); return; }
      const human = (s.found || []).filter((x) => !isAiEntry(x));
      if (human.length) { pickSub(human[0]); return; }
      openPanel('subs');
    }
    // puts one list entry on screen; throws when it cannot
    // ok(): asked again after the download - false when the viewer chose something else meanwhile (-> false, untouched)
    async function applySub(x, ok) {
      if (x.embedded) { x.select(); return true; }
      const vtt = x.vtt != null ? x.vtt : await x.fetchVtt();
      if (!alive() || (ok && !ok())) return false;
      natOff();                                        // 11.6.0: the app player's own lines do not mix with this one
      S.attach(v, String(vtt), {label: x.label || 'sub', lang: x.lang || '', key: s.key, source: x.source || '', ref: x});
      return true;
    }
    // 7.0.2: automatic sync of a found / loaded subtitle (subs.js S.autoSync; a subtitle inside the file is the
    // browser's own track, not ours: no auto-sync and no nudge row for it - not supported yet): 2-3 short Gemini ASR samples, their
    // speech starts against the cue starts -> offset + drift, applied silently with a note in the panel; cached per
    // title; re-checked every 10 min while playing. Only with a Gemini key, never for AI lines, never for live.
    // 11.6.0 (owner 17/12): one cheap pass over the subtitle on screen in the viewer's language (subs.js S.improve): the
    // reversed lines turned back, the lines left untranslated translated (the viewer's key, else the free translators)
    function showingTrack() {
      try { const tl = v.textTracks || []; for (let i = 0; i < tl.length; i++) if (tl[i] && tl[i].mode === 'showing' && !tl[i].__tnAi) return tl[i]; } catch (e) { /* none */ }
      return null;
    }
    function subImprove(track) {
      if (!S || typeof S.improve !== 'function' || s.live) return;
      if (s.subImp) { try { s.subImp.abort(); } catch (e) { /* done */ } }
      const ac = typeof AbortController === 'function' ? new AbortController() : null;
      s.subImp = ac;
      if (!s.subImpC) { s.subImpC = true; s.cleanup.push(() => { if (s.subImp) { try { s.subImp.abort(); } catch (e) { /* done */ } } }); }
      const ft = !G.TNFreeTr && TN.loadScript ? Promise.resolve(TN.loadScript('freetr.js')).catch(() => null) : Promise.resolve();
      ft.then(() => (alive() && s.subImp === ac ? S.improve(v, {lang: aiDst(), signal: ac ? ac.signal : null, track: track || null}) : null)).then((res) => {
        if (!alive() || s.subImp !== ac || !res) return;
        const n = (res.fixed || 0) + (res.rev || 0);
        if (n) { flash(t('pl_sub_fixed', n)); aiLog(t('pl_sub_fixed', n)); }
      }, () => {});
    }
    // 11.6.0 (owner 17/12): the AI hears the sound and the search found no subtitle in the viewer's language but one in
    // another: that text becomes the engine's source (the engine checks its clock against the sound and shifts it)
    async function aiTextSwitch() {
      const E = ENG();
      if (!E || typeof E.useText !== 'function' || !s.engOn || s.live || s.embed) return false;
      let st0 = null;
      try { st0 = E.state(); } catch (e) { st0 = null; }
      if (!st0 || st0.kindText || st0.phase === 'off' || st0.live) return false;
      const dst = aiDst(), spoken = normL(st0.srcLang || '');
      const pool = (s.found || []).filter((x) => x && !isAiEntry(x) && x.lang && normL(x.lang) !== dst && (x.vtt != null || typeof x.fetchVtt === 'function'));
      const rank = (x) => srcEase(x, normL(x.lang), spoken);      // 11.19.0
      pool.sort((a, b) => rank(b) - rank(a) || (b.score || 0) - (a.score || 0));
      for (const x of pool.slice(0, 3)) {
        let vtt = '';
        try { vtt = x.vtt != null ? x.vtt : await x.fetchVtt(); } catch (e) { vtt = ''; }
        if (!alive() || !s.engOn) return false;
        const cues = vttCues(vtt);
        if (cues.length < 10) continue;
        let got = false;
        try { got = await E.useText(cues, {lang: normL(x.lang)}); } catch (e) { got = false; }
        if (got) return true;
        if (!alive() || !s.engOn) return false;
      }
      return false;
    }
    // 11.14.11: the lead a side read waits for: a TV, or the app's own player (it reads the film through its own stack)
    const sideNeed = () => (tv || (s.compat && s.compat.engine === 'nshell') ? SIDE_AHEAD_TV_S : SIDE_AHEAD_S);
    // 11.14.11 (owner 23/12, stalls): every read of the intro fingerprint (introfp: the first 6 minutes of this episode and
    // of 1-2 neighbours, 60 s at a time - of an MKV that is the whole picture as well) waits for the same lead as the
    // auto-sync (sideWait): it started 4 s after 'playing' and read beside the film's first minutes with no gate at all
    function sideAF(A, signal) {
      if (!A || typeof A.open !== 'function') return A;
      const W = Object.create(A);
      W.open = async (ctx, deps) => {
        const r = await A.open(ctx, deps);
        if (!r || typeof r.read !== 'function') return r;
        const read = r.read.bind(r);
        r.read = async (a, b, sig) => ((await sideWait(sig || signal)) ? read(a, b, sig) : null);
        return r;
      };
      return W;
    }
    // 11.14.6: a side read of the film (the auto-sync's sound) waits for sideReady -> Promise<bool> (false: closed / aborted)
    function sideWait(signal) {
      const t0 = Date.now();
      return new Promise((res) => {
        const look = () => {
          if (!alive() || (signal && signal.aborted)) { res(false); return; }
          let ahead = 0;
          try { const b = v.buffered, ct = Number(v.currentTime) || 0; for (let i = 0; i < b.length; i++) if (b.start(i) <= ct + 0.5 && b.end(i) > ct) { ahead = b.end(i) - ct; break; } } catch (e) { ahead = 0; }
          let ready = 0;
          try { ready = Number(v.readyState) || 0; } catch (e) { ready = 0; }
          if (sideReady({ahead, paused: !!v.paused, ready, waited: Date.now() - t0, need: sideNeed()})) { res(true); return; }
          setTimeout(look, 500);
        };
        look();
      });
    }
    function autoSyncFor(x, force) {
      if (s.autoSync) { try { s.autoSync.stop(); } catch (e) { /* gone */ } s.autoSync = null; }
      const A = G.TNAI;
      // 11.17.0: the sound is listened to on the device itself (audiofetch.js voiceSegs), with no key; the AI's ears only when
      // there is a key and the first way was not sure. A track of the file itself is on time as it is
      if (!S || typeof S.autoSync !== 'function' || s.live || !x || isAiEntry(x) || ((x.embedded || x.embedCc) && !force)) return;
      let hasAi = false;
      try { hasAi = !!(A && typeof A.asr === 'function' && A.keys && A.keys().gemini); } catch (e) { hasAi = false; }
      let reader = null, readFor = '', lock = Promise.resolve();
      const soundOf = async (a, b, signal) => {
        // 11.9.0: the link that plays NOW (a subtitle file stays across a link switch: the 10-minute re-check and the
        // re-sync after a seek kept reading the sound of the link that had failed, and found nothing)
        const cx = aiCtx(0);
        let audio = null;
        if (cx.ytUrl) audio = {fileUri: cx.ytUrl, from: a, to: b, start: a, mime: 'video/*'};
        else {
          // 11.14.6: 60 s of the film's sound at the viewer's place is read only once the picture holds its own lead
          // (sideReady): it was read beside the player's first seconds and a slow line rebuffered the picture
          if (!(await sideWait(signal)) || aiCtx(0).src !== cx.src) return null;
          if (!G.TNAudioFetch && TN.loadScript) { try { await TN.loadScript('audiofetch.js'); } catch (e) { return null; } }
          const AF = G.TNAudioFetch;
          if (!AF || typeof AF.open !== 'function') return null;
          // 11.19.0: one read at a time (the check of the subtitle, subVerify, reads through the same reader)
          const prev = lock;
          let free = null;
          lock = new Promise((ok) => { free = ok; });
          await prev;
          try {
            if (reader && readFor !== cx.src) { try { reader.close(); } catch (e) { /* gone */ } reader = null; }
            if (!reader) { readFor = cx.src; reader = await AF.open(cx); }
            if (!reader || reader.how === 'none' || typeof reader.read !== 'function') return null;
            audio = await reader.read(a, b, signal);
          } finally { free(); }
        }
        return audio && (audio.bytes || audio.fileUri) ? audio : null;
      };
      s.soundOf = soundOf;
      const listen = async (a, b, signal) => {
        if (aiCtx(0).ytUrl) return null;                  // (YouTube: no sound of it reaches the page)
        const audio = await soundOf(a, b, signal), AF = G.TNAudioFetch;
        if (!audio || !audio.bytes || !AF || !AF.voiceSegs) return null;
        const pcm = await AF.decodeMono(audio.bytes);
        if (!pcm || !pcm.x || pcm.x.length < pcm.sr * 10) return null;
        const base = audio.start != null ? audio.start : a, out = AF.voiceSegs(pcm.x, pcm.sr).map((g) => ({s: g.s + base, e: g.e + base}));
        out.a = base; out.b = base + pcm.x.length / pcm.sr;
        return out;
      };
      const heard = async (a, b, signal) => {
        const audio = await soundOf(a, b, signal);
        if (!audio) return null;
        const r = await A.asr(audio, {title: o.title || '', signal, timeout: 60000});
        const E = G.TNSubEngine, fix = E && E._clipTimes && audio.fileUri ? E._clipTimes : null;
        const cs = fix ? fix(r.cues || [], a, b) : (r.cues || []);
        const base = audio.start != null ? audio.start : a;
        return cs.map((c) => ({s: c.s + base, e: c.e + base}));
      };
      const dur = isFinite(v.duration) && v.duration > 0 ? v.duration : (s.embed && s.embed.duration ? Number(s.embed.duration()) || 0 : 0);
      s.syncFor = s.linkGen;
      const re = () => { if (alive() && (s.panelKind === 'subs' || s.panelKind === 'ai')) redraw(); };
      s.autoSync = S.autoSync(v, {listen, asr: hasAi ? heard : null, force: !!force, onPhase: re, dur, points: 3, len: 60, recheck: 300000, near: v.currentTime || 0,
        t: (sy) => t('pl_autosync', (sy.offset > 0 ? '+' : '') + sy.offset.toFixed(1)) + (sy.rate !== 1 ? ' · ' + t('pl_autosync_fps') : '')});
      s.autoSync.done.then(re, re);
      // 11.17.0: another link (another release: other cuts, other start) under the same subtitle: looked for again
      if (!s.syncLinkOn) {
        s.syncLinkOn = true;
        on(v, 'playing', () => { if (!alive() || !s.autoSync || s.syncFor === s.linkGen || !s.lastPick || !S || !S.newVideo) return; s.syncFor = s.linkGen; if (S.newVideo(v)) autoSyncFor(s.lastPick); });
      }
      // 11.6.0 (owner 17/12): a big seek (2 minutes or more): the timing is checked again where the viewer landed, in the
      // background, and the subtitle follows (once per player; it reads the auto-sync of the subtitle on screen then)
      if (!s.syncSeekOn) {
        s.syncSeekOn = true;
        let lastT = v.currentTime || 0, tmr = 0;
        on(v, 'timeupdate', () => { if (!v.seeking) lastT = v.currentTime; });
        on(v, 'seeked', () => {
          const to = v.currentTime, jump = Math.abs(to - lastT);
          lastT = to;
          if (jump < 120 || s.live || !s.autoSync || typeof s.autoSync.near !== 'function') return;
          clearTimeout(tmr);
          tmr = setTimeout(() => {
            if (!alive() || !s.autoSync || typeof s.autoSync.near !== 'function') return;
            Promise.resolve(s.autoSync.near(v.currentTime)).then((sy) => { if (sy && alive()) { aiLog(t('pl_sync_seek')); if (s.panelKind === 'subs') redraw(); } }, () => {});
          }, 1500);
        });
        s.cleanup.push(() => clearTimeout(tmr));
      }
      s.cleanup.push(() => { if (s.autoSync) { try { s.autoSync.stop(); } catch (e) { /* gone */ } s.autoSync = null; } });
    }
    // ---------- 11.19.0 (owner 31/12): "an AI mechanism makes sure these are the right subtitles and that they fit the video;
    // if so they are on, and it corrects them while they play". The subtitle that passed the checks of the file itself is on
    // screen at once (the film does not wait), and what the video says is compared with its lines as soon as the picture holds
    // its lead (sideWait): right -> the corrections begin (subProof); of another film / episode -> the next one found is
    // compared with the same words, and when none fits the AI makes the subtitle (step 3-4). In doubt nothing changes
    const FIT_KEY = 'subs_fit';
    const fitId = (x) => (s.key && x ? s.key + '|' + (x.source || '') + '|' + (x.label || '') : '');
    // (a "no" is kept for a week only: the lists of the sources change)
    const fitGet = (x) => { const k = fitId(x), r = k ? (TN.get(FIT_KEY, {}) || {})[k] : null; return !r || (r.v === 'no' && Date.now() - r.at > 7 * 86400000) ? '' : r.v; };
    function fitMark(list) { (list || []).forEach((x) => { if (x && fitGet(x) === 'no') x.bad = true; }); }
    function fitPut(x, fit) {
      const k = fitId(x);
      if (!k) return;
      const all = TN.get(FIT_KEY, {}) || {};
      all[k] = {v: fit, at: Date.now()};
      const ks = Object.keys(all);
      if (ks.length > 200) ks.sort((a, b) => all[a].at - all[b].at).slice(0, ks.length - 200).forEach((n) => delete all[n]);
      TN.put(FIT_KEY, all);
    }
    const subClock = () => (s.embed && typeof s.embed.time === 'function' ? Number(s.embed.time()) || 0 : cueNow() || 0);
    function subStop() {
      if (s.fitCtl) { try { s.fitCtl.abort(); } catch (e) { /* done */ } s.fitCtl = null; }
      if (s.proof) { try { s.proof.stop(); } catch (e) { /* done */ } s.proof = null; }
    }
    async function subVerify(x) {
      subStop();
      if (!S || s.live || !x || isAiEntry(x) || x.embedded || x.embedCc || x.source === 'free' || !x.lang || normL(x.lang) !== aiDst() || String(aiCfg('ai_mode', '') || '') === 'off') return;
      const ctl = typeof AbortController === 'function' ? new AbortController() : null;
      s.fitCtl = ctl;
      if (!s.fitC) { s.fitC = true; s.cleanup.push(subStop); }
      const pseq = s.pickSeq, on1 = () => { if (!alive() || s.fitCtl !== ctl || s.pickSeq !== pseq || s.subSel.ref !== x) return false; const c = S.current(v); return !!c && c.ref === x; };
      try { await (TN.loadAi ? TN.loadAi() : null); } catch (e) { /* the keys say it */ }
      if (!G.TNSubFit && TN.loadScript) { try { await TN.loadScript('subfit.js'); } catch (e) { return; } }
      const F = G.TNSubFit;
      if (!F || !on1()) return;
      const known = fitGet(x);
      let res = {fit: known === 'yes' ? 'yes' : 'unsure', off: 0};
      const heard = [];
      if (known !== 'yes' && F.canJudge() && typeof s.soundOf === 'function') {
        const cues = await subLines(x);
        const skip = [];
        for (let k = 0; k < 3 && res.fit === 'unsure' && on1(); k++) {
          const w = F.window(cues, subClock() + 3, {dur: total(), skip});
          if (!w) break;
          skip.push(w);
          let hs = null;
          try {
            const audio = await s.soundOf(w.a, w.b, ctl && ctl.signal);
            if (!audio || !on1()) break;
            const r = await F.ear(audio, {title: o.title || '', signal: ctl && ctl.signal, timeout: 60000});
            const base = audio.start != null ? audio.start : w.a, E = G.TNSubEngine;
            const cs = audio.fileUri && E && E._clipTimes ? E._clipTimes(r.cues || [], w.a, w.b) : r.cues || [];
            hs = cs.map((c) => ({s: c.s + base, e: c.e + base, text: c.text}));
          } catch (e) { hs = null; }
          if (!hs || !on1()) break;
          heard.push({w, hs});
          try { res = await F.judge({heard: hs, cues, a: w.a, b: w.b, lang: aiDst(), title: o.title || '', signal: ctl && ctl.signal}); } catch (e) { break; }
        }
      }
      if (!on1()) return;
      if (res.fit === 'no') { fitPut(x, 'no'); x.bad = true; await subReplace(x, heard, on1); return; }
      if (res.fit === 'yes') {
        x.fit = 'yes'; fitPut(x, 'yes');
        if (!known) aiLog(t('pl_fit_ok', x.label || ''));
        // the words also say the shift: used only where the sync by the sound stayed in doubt and nothing was moved
        const sh = Number(res.off) || 0;
        if (res.n >= 4 && Math.abs(sh) >= 0.8 && Math.abs(sh) <= 75 && s.autoSync) {
          const as = s.autoSync, go = () => { if (on1() && s.autoSync === as && S.syncPhase(v) === 'unsure' && !S.current(v).offset) S.setSync(v, {offset: Math.round(sh * 10) / 10, rate: 1, note: t('pl_autosync', (sh > 0 ? '+' : '') + sh.toFixed(1))}); };
          as.done.then(go, () => {});
        }
      }
      subProof(x, F, on1);
    }
    // the lines of a list entry in the video's clock as it is loaded (no shift): [{s, e, text}]
    async function subLines(x) {
      try { const vtt = x.vtt != null ? x.vtt : await x.fetchVtt(); return vttCues(String(vtt)).map((c) => ({s: c.start, e: c.end, text: c.text})); } catch (e) { return []; }
    }
    // the subtitle on screen is of something else: the next one found that says what the video says, else the AI
    async function subReplace(x, heard, still) {
      const F = G.TNSubFit, sv = S;
      aiLog(t('pl_fit_no', x.label || ''));
      if (!s.found && hasId()) { try { s.found = await sv.find(subQuery(), {errors: {}}); } catch (e) { s.found = []; } }
      const T = G.TNSrt, dst = aiDst(), h = heard[heard.length - 1];
      const pool = (s.extra || []).concat(s.found || []).filter((y) => y && y !== x && !y.bad && !y.embedCc && !y.embedded && !isAiEntry(y) && y.source !== 'free' && y.lang && normL(y.lang) === dst);
      for (const y of pool.slice(0, 6)) {
        if (!still()) return;
        const ls = await subLines(y);
        if (ls.length < 5) continue;
        if (T && T.audit && !T.audit(ls.map((c) => ({start: c.s, end: c.e, text: c.text})), {lang: dst, dur: total()}).ok) continue;
        let r = null;
        try { r = h ? await F.judge({heard: h.hs, cues: ls, a: h.w.a, b: h.w.b, lang: dst, title: o.title || ''}) : null; } catch (e) { break; }
        if (!r || !still()) return;
        if (r.fit === 'no') { y.bad = true; fitPut(y, 'no'); continue; }
        if (r.fit !== 'yes') continue;
        fitPut(y, 'yes');
        await pickSub(y, true);
        if (alive() && s.subSel.ref === y) { flash(t('pl_fit_next', y.label || '')); aiLog(t('pl_fit_next', y.label || '')); subImprove(); }
        return;
      }
      if (!still()) return;
      s.subsHeb = false;
      if (aiWanted() && aiKeys() && !s.embed && !o.embed && ENG()) {
        s.aiAuto = s.pickSeq; subsDecide('ai', 'nofit');
        if (engStart(v.currentTime || 0)) { subStop(); if (s.autoSync) { try { s.autoSync.stop(); } catch (e) { /* gone */ } s.autoSync = null; } s.preDone = true; flash(t('pl_fit_none')); paintAiB(); aiTextSwitch().catch(() => false); return; }
        s.aiAuto = null;
      }
      if (await freeAuto(true)) return;
      if (still()) flash(t('pl_fit_doubt'));               // nothing better can be made here: it stays, and the viewer is told
    }
    async function subFixOnly(x) {
      subStop();
      if (!S || s.live || isAiEntry(x) || x.embedded || x.source === 'free' || !x.lang || normL(x.lang) !== aiDst() || String(aiCfg('ai_mode', '') || '') === 'off') return;
      const ctl = s.fitCtl = typeof AbortController === 'function' ? new AbortController() : {abort() {}}, pseq = s.pickSeq;
      if (!s.fitC) { s.fitC = true; s.cleanup.push(subStop); }
      if (!G.TNSubFit && TN.loadScript) await TN.loadScript('subfit.js');
      const still = () => { if (!alive() || s.fitCtl !== ctl || s.pickSeq !== pseq || s.subSel.ref !== x) return false; const c = S.current(v); return !!c && c.ref === x; };
      if (G.TNSubFit && still()) subProof(x, G.TNSubFit, still);
    }
    // the AI's corrections, a few minutes ahead of the viewer
    function subProof(x, F, still) {
      if (s.proof) { try { s.proof.stop(); } catch (e) { /* done */ } s.proof = null; }
      let keys = false;
      try { const k = G.TNAI && G.TNAI.keys ? G.TNAI.keys() : {}; keys = !!(k.gemini || k.claude); } catch (e) { keys = false; }
      if (!keys || !still()) return;
      s.proof = F.proof({cues: () => { const tr = showingTrack(); return tr ? tr.cues : []; }, clock: subClock, alive: still, playing: () => (s.embed ? true : !v.paused && v.readyState >= 3),
        lang: aiDst(), title: o.title || '', onFix: (n) => { if (n && !s.fixSaid) { s.fixSaid = true; aiLog(t('pl_fit_fix')); } }});
    }
    async function pickSub(x, auto) {
      const sv = await subsSvc();
      if (!sv || !alive()) return;
      if (isAiEntry(x)) { aiNow(); return; }
      aiWatch(sv);
      // 6.7.3: AI subtitles that are on screen stay (with their status) until the new subtitle is really there - a
      // download that fails changes nothing. Only an AI chain still looking for a way is given up at once.
      const cut = s.aiBusy;
      if (cut) { aiCancel(); if (sv.cancelPending) sv.cancelPending(v); }
      const pseq = ++s.pickSeq, seq = s.aiSeq, mine = () => alive() && pseq === s.pickSeq && seq === s.aiSeq;
      // the mark never stays on an AI row that is neither on screen nor on its way
      const unmarkAi = () => {
        const cur = S.current(v);
        if (s.subSel.kind !== 'ai' || s.aiBusy || (cur && cur.ai)) return;
        s.subSel = {kind: 'off'};
        const now = selNow();
        s.subSel = now; s.lastPick = now.kind === 'off' ? null : now.ref; s.subPrev = null;
      };
      s.subsBusy = t('pl_subs_loading'); say(s.subsBusy); if (s.panelKind === 'subs') redraw();
      try {
        const put = await applySub(x, mine);
        if (!alive()) return;
        if (!put || !mine()) {                           // something else was chosen while this one downloaded
          if (pseq === s.pickSeq) { s.subsBusy = ''; say(''); if (s.panelKind === 'subs') redraw(); }
          return;
        }
        aiCancel();                                      // now the AI run (stopped by the new track) is over for the player too
        if (s.embed && s.embed.ccOn) embedCc(false);     // the service's own captions do not stay under ours
        s.lastPick = x; s.subSel = {kind: kindOf(x), ref: x}; s.subsBusy = ''; say(''); flash(t('pl_subs_on', x.label || ''));
        s.subMan = !auto;                                // 24/12: the viewer's own pick (a later track of the file does not replace it)
        forgetSeries();
        autoSyncFor(x);
        // 11.19.0: the viewer's own pick is never replaced; its lines are corrected like any other
        if (auto) subVerify(x).catch(() => null); else subFixOnly(x).catch(() => null);
      } catch (e) {
        if (!alive()) return;
        if (pseq === s.pickSeq) { s.subsBusy = ''; say(''); }
        if (mine()) unmarkAi();
        flash(t('pl_subs_failed', String((e && e.message) || '').replace(/[a-z][a-z0-9+.-]*:\/\/\S+/gi, '').slice(0, 80)));
      }
      if (alive() && s.panelKind === 'subs') redraw();
    }
    // what was on before the AI press comes back; -> true when a subtitle is showing again
    async function restorePrev(prev) {
      prev = prev && prev.kind !== 'ai' ? prev : {kind: 'off'};
      s.subSel = prev.kind === 'off' ? {kind: 'off'} : {kind: prev.kind, ref: prev.ref};
      s.lastPick = prev.pick && !prev.pick.ai ? prev.pick : (prev.kind === 'off' ? null : prev.ref);
      const cur = S.current(v);
      try {
        if (prev.kind === 'off') { if (cur) S.off(v, s.hls); return false; }
        if (prev.kind === 'emb') { if (prev.ref && prev.ref.select) prev.ref.select(); return true; }
        if (cur && cur.ref === prev.ref) { S.show(v); return true; }
        await applySub(prev.ref);
        return true;
      } catch (e) { s.subSel = {kind: 'off'}; return false; }
    }
    async function aiFail(e) {
      const err = e && typeof e.text === 'string' && e.text ? {code: String(e.code || ''), text: e.text, hard: true}
        : {code: String((e && e.code) || ''), text: e ? S.aiExplain(e) : t('pl_ai_none'), hard: true};
      const prev = s.subPrev;
      s.subPrev = null; s.aiSeq++; s.aiBusy = false;
      S.aiClaim(v);                                    // nothing of the run that failed writes the status any more
      const back = await restorePrev(prev);
      if (!alive()) return;
      S.setAi(v, {phase: 'failed', err, back});
      if (!back && !(e && e.code === 'aborted')) freeAuto(true).then((ok) => { if (ok && alive()) flash(t('pl_free_fb')); }, () => {});   // 11.2: AI cannot run -> the free translators
      if (s.panelKind === 'subs') redraw();
    }
    // "AI translation now" - one press at any moment of any video. 6.7.3: the mark moves to the AI row on the press, and
    // the ways are a real chain, each tried when the one before it could not: (1) the owner's AI server, (2) the
    // translation of a subtitle in another language, in real time, (3) the sound of the video itself (aisubs.js). The
    // subtitle that was showing stays on screen until one of them has lines, and comes back - with the actual reason and
    // a Retry button - only when all of them failed. opt.auto: started by the player (the next episode of a series the
    // viewer chose AI for): no tap, so no new AudioContext, and a failure is silent. -> true when AI subtitles are on.
    async function aiNow(opt) {
      opt = opt || {};
      if (!opt.auto) s.emb.man = true;                 // 11.6.0: a press (the AI row, Retry): the viewer's own choice
      // the sound of the video may be read by aisubs.js: iOS lets a page start audio work only inside the tap itself
      if (!opt.auto) { try { if (!G.__tnAiCtx && (G.AudioContext || G.webkitAudioContext)) G.__tnAiCtx = new (G.AudioContext || G.webkitAudioContext)(); if (G.__tnAiCtx.state === 'suspended') G.__tnAiCtx.resume(); } catch (e) { /* no Web Audio */ } }
      const sv = await subsSvc();
      if (!sv || !alive()) return false;
      aiWatch(sv);
      const seq = ++s.aiSeq, live = () => alive() && seq === s.aiSeq;
      const want = sv.prefLang ? sv.prefLang() : TN.lang();
      const before = selNow();
      if (before.kind !== 'ai') s.subPrev = {kind: before.kind, ref: before.ref, pick: s.lastPick};
      s.subSel = {kind: 'ai'}; s.lastPick = {ai: true}; s.aiBusy = true;
      const tok = sv.aiClaim(v);
      sv.setAi(v, {phase: 'idle'}, tok);
      sv.setAi(v, {phase: 'finding', lang: want}, tok);  // the listener marks the AI row and shows the status at once
      if (s.panelKind === 'subs') redraw();
      let whyText = null, whySound = null;
      const viaServer = async () => {
        // the owner's AI server listens to the video itself - any video with a public address, from the place the viewer is at
        let c = (s.found || []).find((x) => x.source === 'subsrv');
        if (!c && /^https:\/\//i.test(String(s.url || ''))) {
          try {
            const srv = await TN.provider('subsrv');
            const more = srv && srv.find ? await srv.find(Object.assign({}, subQuery(), {url: s.url, title: o.title || '', position: v.currentTime || 0})) : [];
            c = more[0];
          } catch (e) { /* the other ways below */ }
        }
        if (!c || !live()) return false;
        c.onProgress = (pct) => { if (live()) sv.setAi(v, {phase: 'server', mode: 'server', pct}, tok); };
        sv.setAi(v, {phase: 'server', mode: 'server', pct: 0}, tok);
        try {
          const vtt = await c.fetchVtt();
          if (!live()) return false;
          sv.attach(v, String(vtt), {label: c.label || 'BN AI', lang: c.lang || want, key: s.key, source: 'subsrv', ref: c, ai: true, aiTok: tok});
          sv.setAi(v, {phase: 'on', mode: 'server', pct: 100}, tok);
          return true;
        } catch (e) { if (live()) sv.setAi(v, {phase: 'finding'}, tok); return false; } finally { c.onProgress = null; }
      };
      const viaText = async () => {
        if (!sv.live) return false;
        const list = (s.found || []).concat(s.extra || []);
        // V7.0 (G6): airesolve.usable - an embedded track counts when its text can be read; pictures never
        const usable = (x) => (AIR() ? !isAiEntry(x) && AIR().usable(x, want) : !!x && !x.embedded && !isAiEntry(x) && x.lang !== want && (x.vtt != null || typeof x.fetchVtt === 'function'));
        const prevRef = s.subPrev && (s.subPrev.kind === 'given' || s.subPrev.kind === 'found') ? s.subPrev.ref : null;
        const cur = list.find((x) => x.source === 'subs_ai' && x.srcVtt) || (usable(prevRef) ? prevRef : list.filter(usable).sort((a, b) => srcEase(b, normL(b.lang), srcHint()) - srcEase(a, normL(a.lang), srcHint()))[0]);
        if (!cur) return false;
        try {
          const src = cur.srcVtt ? await cur.srcVtt() : cur.vtt != null ? cur.vtt : await cur.fetchVtt();
          if (!live()) return false;
          // an embedded player has its own clock: the translation runs ahead of that one
          const emb = s.embed;
          const run = await sv.live(v, String(src), want, {label: t('pl_ai_now'), key: s.key, aiTok: tok, clock: emb ? () => emb.time() : null,
            src: cur.srcLang || (cur.lang && cur.lang !== 'en' && cur.lang !== want ? cur.lang : '')});
          const ok = await run.first;
          if (!live()) return false;
          if (!ok) { whyText = sv.aiState(v).err || new Error('AI'); return false; }
          return true;
        } catch (e) { whyText = e; return false; }
      };
      const viaSound = async () => {
        // AI from the SOUND of the video (aisubs.js): Gemini hears and translates - live TV included, no PC
        // 6.7.5: the sound of an embedded player never reaches the page: said in words, never a silent failure
        if (s.embed) { whySound = {code: 'embed', text: t('pl_ai_embed', embedName())}; return false; }
        try {
          if (!G.TNAISubs) await TN.loadScript('aisubs.js');
          if (!live()) return false;
          sv.setAi(v, {phase: 'listening', mode: 'audio', err: null}, tok);
          const run = await G.TNAISubs.start({video: v, hls: s.hls || null, url: s.url, live: !!s.live, compat: !!s.compat, lang: want, title: o.title || '',
            onAi: (p) => { if (!live()) return; if (p.phase === 'failed') whySound = p.err; sv.setAi(v, Object.assign({mode: 'audio'}, p), tok); }});
          // cancelled while it started: the run ends and its track never shows (aisubs.js left the screen alone)
          if (!live()) { run.stop(); try { run.track.mode = 'disabled'; } catch (e) { /* gone */ } return false; }
          sv.adopt(v, run.track, {label: run.track.label, lang: want, source: 'ai_audio', stop: run.stop, aiTok: tok});
          return true;
        } catch (e) { if (!whySound) whySound = e; return false; }
      };
      let ok = false;
      try {
        if (!s.found && hasId()) { try { s.found = await sv.find(subQuery(), {errors: {}}); } catch (e) { s.found = []; } }
        if (live()) ok = await viaServer();
        if (!ok && live()) ok = await viaText();
        if (!ok && live() && (!opt.auto || G.__tnAiCtx)) ok = await viaSound();
      } catch (e) { whyText = whyText || e; }
      if (!live()) return false;
      s.aiBusy = false;
      if (ok) {
        rememberSeries(want);
        paintAi(sv.aiState(v));
        if (!opt.auto) flash(t('pl_subs_on', t('pl_ai_now')));
        if (s.panelKind === 'subs') redraw();
        return true;
      }
      if (opt.auto) {                                  // the usual automatic flow goes on instead
        s.subSel = {kind: 'off'}; s.lastPick = null; s.subPrev = null;
        sv.aiClaim(v); sv.setAi(v, {phase: 'idle'});
        if (s.embed && !whyText) flash(t('pl_ai_embed', embedName()));
        return false;
      }
      await aiFail(whyText || whySound);
      if (alive() && s.embed && !whyText && (await embedCc(true)) && alive()) { flash(t('pl_cc_own', embedName())); if (s.panelKind === 'subs') redraw(); }
      return false;
    }
    // ---------- V7.0: the AI engine (window.TNSubEngine, subengine.js), the G6 decision and the pre-roll gate
    // (window.TNAiResolve, airesolve.js). Both are optional: without them the 6.7 path (aiNow) works as before.
    // Consumed: TNSubEngine.start(ctx) / stop() / state() / on('state'|'progress'|'recover'|'cue', fn) -> off fn;
    //           TNAiKeys.mountUi(el, {t, lang}) (or .ui(el)) and .count(); TNLib is used by the engine, not here.
    const PRE_MS = 90000;   // 9.4.8: ONE hold (was 60 s + re-holds)   // 9.4.5: a cap only - the hold ends when the engine has enough lead (its real estimate counts down)
    // 11.6.0: the first pre-roll waits for the WHOLE video (owner 16/12): the engine ends it when the subtitles are ready to
    // the last second (hold.full); this cap is a backstop only. A failure shows its reason with Play now / Without AI
    const FULL_MS = 4 * 3600000;
    const ENG = () => { const E = G.TNSubEngine; return E && typeof E.start === 'function' ? E : null; };
    const AIR = () => G.TNAiResolve || null;
    const AI_LANGS = ['he', 'en', 'ru', 'ar', 'es', 'fr', 'de', 'it', 'pt', 'tr', 'uk', 'pl', 'nl', 'el', 'sv', 'no', 'da', 'fi', 'cs', 'hu', 'ro', 'bg', 'sr', 'hr',
      'fa', 'hi', 'ja', 'ko', 'zh', 'th', 'vi', 'id', 'ms', 'tl', 'am', 'yi', 'ka', 'hy', 'az', 'kk', 'uz', 'lt', 'lv', 'et', 'sk', 'sl', 'ca', 'eu', 'ga', 'is', 'sw', 'ur', 'bn', 'ta'];
    const AI_FREQ = ['he', 'en', 'ru', 'ar', 'es', 'fr'];
    const ENDO = {he: 'עברית', en: 'English', ru: 'Русский', ar: 'العربية', es: 'Español', fr: 'Français', de: 'Deutsch', it: 'Italiano', pt: 'Português', tr: 'Türkçe',
      uk: 'Українська', pl: 'Polski', nl: 'Nederlands', el: 'Ελληνικά', ja: '日本語', ko: '한국어', zh: '中文', hi: 'हिन्दी', fa: 'فارسی', am: 'አማርኛ', yi: 'ייִדיש'};
    let dispNames = null;
    function langName(c) {
      c = String(c || '');
      if (!c || c === 'auto') return t('pl_ai_auto');
      try { if (!dispNames && G.Intl && Intl.DisplayNames) dispNames = new Intl.DisplayNames([TN.lang()], {type: 'language'}); const n = dispNames && dispNames.of(c); if (n && n !== c) return n; } catch (e) { /* old browser */ }
      return ENDO[c] || c.toUpperCase();
    }
    const normL = (c) => { const R = AIR(); return R ? R.normLang(c) : String(c || '').slice(0, 2).toLowerCase().replace('iw', 'he'); };
    // V7.0: ai_mode / ai_quality / ai_dst_lang are synced settings (twins.js rows, same ids in Kodi); the rest is local
    const aiCfg = (k, d) => { try { const v = TN.settings && TN.settings.get ? TN.settings.get(k, undefined) : undefined; return v === undefined || v === '' ? TN.get(k, d) : v; } catch (e) { return d; } };
    const aiCfgPut = (k, v) => { try { if (TN.settings && TN.settings.set) TN.settings.set(k, v); else TN.put(k, v); } catch (e) { /* storage */ } };
    const aiDst = () => normL(aiCfg('ai_dst_lang', '')) || normL(S && S.prefLang ? S.prefLang() : '') || 'he';
    const aiSrc = () => normL(TN.get('ai_lang_src', '')) || 'auto';
    // B2: the title's original language from TMDb (Korean, Chinese, Japanese, Thai ...): a hint for the sound reader ('' = unknown)
    const srcHint = () => { const c = String(((o.meta || {}).olang) || '').toLowerCase(); return /^[a-z]{2,3}$/.test(c) && c !== aiDst() ? c : ''; };
    const aiPreset = () => { const q = String(aiCfg('ai_quality', 'balanced') || 'balanced'); return /^(fast|balanced|best)$/.test(q) ? q : 'balanced'; };
    function aiKeys() {
      const K = G.TNAiKeys;
      try {
        if (!K || typeof K.has !== 'function') return true;           // (no key module: the engine says it itself)
        const ps = typeof K.providers === 'function' ? K.providers() : ['gemini', 'claude'];
        return ps.some((p) => K.has(p));
      } catch (e) { return true; }
    }
    // the AI starts by itself: the viewer's setting, or this series had it on
    function aiWanted() {
      const m = String(aiCfg('ai_mode', '') || '');
      if (m === 'off') return false;
      // B2: nothing chosen = 'auto', the default of the Kodi setting and of the live-TV path (app.js): AI translation turns on by
      // itself when no subtitle in the viewer's language comes with the video (wantSubHere) and a key exists (aiKeys)
      if (m === 'auto' || m === 'on' || m === '' || TN.get('ai_auto', false) === true) return true;
      const sk = seriesKey();
      return !!(sk && (TN.get('subs_ai_series', {}) || {})[sk]);
    }
    try { if (!G.TNAiResolve && TN.loadScript) TN.loadScript('airesolve.js').catch(() => null); } catch (e) { /* the 6.7 path */ }
    try { if (aiWanted() && !G.TNSubEngine) (TN.loadAi ? TN.loadAi() : TN.loadScript ? TN.loadScript('subengine.js') : Promise.resolve()).catch(() => null); } catch (e) { /* the 6.7 path */ }
    s.aiEng = {phase: 'off'}; s.aiProg = null; s.aiLog = []; s.engOn = false; s.pre = null; s.preDone = false;
    // 24/12: the early search no longer starts here (the file's own tracks are not known yet): biSet starts it once they
    // said none (subsEarly asks aiWanted, whose settings are read above)
    function aiCtx(at) {
      const kind = s.live ? 'live' : s.embed ? 'embed' : isHlsUrl(s.url, s.mime) ? 'hls' : 'file';
      const emb = s.embed, ek = o.embed || {};
      // 7.0.1: a YouTube video with no captions at all is heard by Gemini from its public address (the engine reads
      // it as {fileUri}); before this the embed path always ended in "only captions can be translated"
      const ytUrl = emb && ek.kind === 'youtube' && /^[A-Za-z0-9_-]{11}$/.test(String(ek.id || '')) ? 'https://www.youtube.com/watch?v=' + ek.id : '';
      return {video: v, clock: emb && typeof emb.time === 'function' ? () => emb.time() : null, src: s.url, kind, ytUrl, hls: s.hls || null, compat: !!s.compat,
        lang: {src: aiSrc(), dst: aiDst()}, srcHint: srcHint(), titleId: s.key || seriesKey() || urlId(s.url), title: o.title || '', meta: o.meta || null, at: Math.max(0, Number(at) || 0),
        quality: aiPreset(), hold: {maxMs: PRE_MS, full: !!(s.preMain && s.pre && s.pre.active()), fullMaxMs: FULL_MS}, textFallback: aiTextCues, headers: o.headers || null, preferText: (s.extra || []).some((x) => x && x.addonSub), playing: () => !v.paused && (!!emb || v.readyState >= 3) && !(s.pre && s.pre.active()),   // 7.0.2: a rebuffer is not playing
        // 11.14.6: the picture of this link has no data yet (its header / first frame are on the way): the engine reads
        // only its first chunk meanwhile (subengine.js readSlots)
        starting: () => !emb && !s.live && !s.failed && !(v.readyState >= 2)};
    }
    // 8.0.1 (4ב5): the text path for the engine when the sound cannot be read (Real-Debrid without CORS, AC-3):
    // cues of a track already on the video (found / embedded subtitles), else the subtitles that came with it
    function vttCues(txt) {
      const out = [], ts = (x) => { const m = /(?:(\d+):)?(\d+):(\d+)[.,](\d+)/.exec(x); return m ? (+(m[1] || 0)) * 3600 + (+m[2]) * 60 + (+m[3]) + (+m[4]) / 1000 : NaN; };
      String(txt || '').replace(/\r/g, '').split(/\n\s*\n/).forEach((blk) => {
        const ls = blk.split('\n'), i = ls.findIndex((l) => l.indexOf('-->') > 0);
        if (i < 0) return;
        const pr = ls[i].split('-->'), a = ts(pr[0]), z = ts(pr[1] || ''), text = ls.slice(i + 1).join('\n').replace(/<[^>]+>/g, '').trim();
        if (text && a >= 0 && z > a) out.push({start: a, end: z, text});
      });
      return out;
    }
    async function aiTextCues() {
      const dst = String(aiDst() || '').toLowerCase().slice(0, 2);   // 11.5.2: outside the try, the second loop reads it too
      try {
        const tt = v.textTracks || [];
        for (let i = 0; i < tt.length; i++) {
          // 8.0.1: never the engine's own AI track (its cached lines would be fed back as the source) nor one already in the target language
          const tr = tt[i];
          if (!tr || tr.__tnAi || tr === v.__tnAiTrack || (dst && String(tr.language || '').toLowerCase().slice(0, 2) === dst)) continue;
          const c = tr.cues;
          if (c && c.length) return Array.prototype.map.call(c, (x) => ({start: x.startTime, end: x.endTime, text: String(x.text || '').replace(/<[^>]+>/g, '')})).filter((x) => x.text);
        }
      } catch (e) { /* no tracks */ }
      // 11.6.0: also the subtitles the search found in another language (English first): text instead of the sound
      const found = (s.found || []).filter((x) => x && !isAiEntry(x) && x.lang && normL(x.lang) !== dst).sort((a, b) => (normL(b.lang) === 'en') - (normL(a.lang) === 'en')).slice(0, 3);
      const list = [].concat(s.extra || [], s.lastPick && !s.lastPick.ai ? [s.lastPick] : [], found);
      for (let i = 0; i < list.length; i++) {
        const x = list[i] || {};
        if (x.lang && dst && normL(x.lang) === dst) continue;          // 9.4.8: never a subtitle already in the target language as the source
        try {
          const txt = x.vtt || (typeof x.fetchVtt === 'function' ? await x.fetchVtt() : '');
          const cues = vttCues(txt);
          if (cues.length) return cues;
        } catch (e) { /* the next one */ }
      }
      return null;
    }
    // 7.0 (live check): a bare link (no title key) still gets a stable cache id, so its second play starts from the
    // cache; only a hash of origin + path - never the query (signed links carry tokens), never a blob:/data: link
    function urlId(u) {
      try {
        const x = new URL(String(u || ''), location.href);
        if (!/^https?:$/.test(x.protocol)) return '';
        const k = x.origin + x.pathname;
        let h = 2166136261;
        for (let i = 0; i < k.length; i++) { h ^= k.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
        return 'u' + h.toString(36);
      } catch (e) { return ''; }
    }
    function aiLog(text) {
      if (!text) return;
      s.aiLog.unshift({at: Date.now(), text: String(text).slice(0, 140)});
      s.aiLog.length = Math.min(s.aiLog.length, 12);
      if (s.panelKind === 'ai') redraw();
    }
    function engWire(E) {
      if (s.engWired) return;
      s.engWired = true;
      const offs = [];
      const sub = (evt, fn) => {
        const w = (x) => { if (alive() && s.engOn) { try { fn(x || {}); } catch (e) { /* the UI keeps going */ } } };
        try { const u = E.on(evt, w); offs.push(typeof u === 'function' ? u : () => { if (typeof E.off === 'function') E.off(evt, w); }); } catch (e) { /* an engine without events */ }
      };
      sub('state', (x) => {
        const was = s.aiEng.phase;
        s.aiEng = Object.assign({}, s.aiEng, x);
        // subengine.js state(): {phase, ready, pct, eta (s), libShare (%), srcLang, model, msg} -> the card's numbers
        const pg = {};
        if (x.pct != null) pg.pct = x.pct;
        if (x.eta != null) pg.etaMs = Number(x.eta) * 1000;
        if (x.libShare != null) pg.libPct = x.libShare;
        if (x.model) pg.model = x.model;
        if (x.msg) pg.status = x.msg;
        if (x.ready != null) pg.ready = !!(x.ready && x.phase !== 'preroll');   // 9.4.5: false again on a re-hold
        // 11.6.0: the whole-video hold: a failure (the engine's error phase, which also says ready) does not start the film
        // with nothing translated - the card shows the reason and the viewer chooses (preErr / prePaint)
        if (x.full && s.pre && s.pre.active() && s.preMain) s.preFull = true;
        if (s.preFull && pg.ready && x.phase === 'error') pg.ready = false;
        s.aiProg = Object.assign({}, s.aiProg || {}, pg);
        if (s.pre) s.pre.update(s.aiProg);
        if (x.dry && !x.ready) dryHold();               // 9.4.8: the engine asks this only after a seek into an unprocessed stretch
        if (x.catchup != null) { if (x.catchup && !s.aiCatch) flash(t('pl_ai_catchup')); s.aiCatch = !!x.catchup; aiB.classList.toggle('pl-ai-catch', !!x.catchup); }
        prePaint();
        paintAiB();
        if (s.panelKind === 'ai' && was !== s.aiEng.phase) redraw(); else aiPanelPaint();
      });
      sub('progress', (x) => { s.aiProg = Object.assign({}, s.aiProg || {}, x); if (s.pre) s.pre.update(s.aiProg); prePaint(); paintAiB(); aiPanelPaint(); });
      sub('recover', (x) => aiLog(x.text || x.what || x.kind || ''));
      s.cleanup.push(() => { offs.forEach((f) => { try { f(); } catch (e) { /* gone */ } }); engStop(); });
    }
    // 11.4.x: the head start on the link pick - the engine opens the sound and reads the first chunk now (and hears it
    // when the AI is surely wanted: 'on' / this series / ai_auto; 'auto' waits for the subtitle search, so only reads)
    function aiWarm(url, mime, at) {
      try {
        if (s.live || s.embed || !url || /^(blob|data):/i.test(String(url)) || !aiWanted() || !aiKeys()) return;
        // 11.6.0 (owner 17/12): no head start when the row says the file carries a subtitle track in the viewer's language
        // and the engine that plays it can list it (the app's player on a TV box, hls.js, WebKit)
        if (!s.emb.man && embHintNow(true) && (embCanList(url, mime) || (G.TeleNovaNative && G.TeleNovaNative.player && engPref() === 'app'))) return;
        // 23/12 (owner): a subtitle in the language already decided: no head start; while the file's track / the sources
        // may still bring one (subsWaitAi): the sound is only read, never heard by the AI, and dropped when one is shown
        if (s.subsDec === 'sub' && !s.emb.man) return;
        // 24/12 (owner: "as long as there are subtitles there is no reason to start the heavier tools"): not even read
        // before the order reached the AI - the file's own tracks unknown (biNow 'wait') or one in the language there, or
        // the sources still to be asked (subsWaitAi). The read competed with the film's own start on a TV box's line.
        if (!s.emb.man && (s.emb.url !== url || biNow() !== 'no' || subsWaitAi())) return;   // (s.emb: the tracks of THIS link)
        const sk = seriesKey(), sure = (String(aiCfg('ai_mode', '') || '') === 'on' || TN.get('ai_auto', false) === true || !!(sk && (TN.get('subs_ai_series', {}) || {})[sk])) && !subsWaitAi();
        const go = () => {
          const E = ENG();
          if (!E || typeof E.warm !== 'function' || !alive()) return;
          E.warm({src: url, mime: mime || '', kind: isHlsUrl(url, mime) ? 'hls' : 'file', lang: {src: aiSrc(), dst: aiDst()}, srcHint: srcHint(), title: o.title || '',
            headers: o.headers || null, at: Math.max(0, Number(at) || 0)}, {asr: sure});
        };
        if (ENG()) go();
        else if (TN.loadAi || TN.loadScript) Promise.resolve(TN.loadAi ? TN.loadAi() : TN.loadScript('subengine.js')).then(go, () => null);
      } catch (e) { /* the engine starts as before */ }
    }
    function engStart(at) {
      const E = ENG();
      if (!E) return false;
      // 11.6.0 (owner 17/12): a start by itself (the pre-roll, aiLate, the search's end, a link switch) never runs over a
      // track of the file in the viewer's language; the viewer's own press (aiOnNow) clears aiAuto first
      // 24/12: nor before the file's own tracks were read (biNow 'wait'): one in the language may still be there
      if (s.aiAuto != null && s.aiAuto === s.pickSeq && !s.emb.man && (embNoAi() || biNow() === 'wait')) return false;
      engWire(E);
      try {
        const r = E.start(aiCtx(at));
        if (r && typeof r.catch === 'function') r.catch((e) => { if (alive()) { aiLog(String((e && e.message) || e)); s.aiEng = Object.assign({}, s.aiEng, {phase: 'error'}); paintAiB(); } });
      } catch (e) { aiLog(String((e && e.message) || e)); return false; }
      s.engOn = true; s.aiEng = {phase: 'preparing', level: 'draft'}; s.aiProg = {pct: 0};
      // 24/12 (owner: never two subtitles at once): a page subtitle still on (one given with the link in another language,
      // kept as the fallback) goes when the AI's lines come in its place
      if (S && s.subSel.kind !== 'ai') { try { const cur = S.current(v); if (cur && !cur.ai) S.detach(v); } catch (e) { /* none on */ } }
      s.subSel = {kind: 'ai'}; s.lastPick = {ai: true};
      natOff();                                        // 11.6.0: the app player's own lines do not mix with the AI's
      paintAiB();
      return true;
    }
    function engStop() {
      if (!s.engOn) return;
      s.engOn = false;
      const E = ENG();
      try { if (E && typeof E.stop === 'function') E.stop(); } catch (e) { /* stopped */ }
      s.aiEng = {phase: 'off'}; s.aiProg = null;
      paintAiB();
    }
    // the look of the button: 'off' | 'prep' | 'on' | 'ref' | 'err' (the engine's state, else the 6.7 state of subs.js)
    function aiLook() {
      const a = !s.engOn && S && S.aiState ? S.aiState(v) : null;
      return aiLookOf({engOn: s.engOn, eng: s.aiEng, legacy: a});
    }
    function aiPct() {
      if (s.engOn) return Math.max(0, Math.min(100, Math.round(Number(s.aiProg && s.aiProg.pct) || 0)));
      const a = S && S.aiState ? S.aiState(v) : null;
      if (!a) return 0;
      if (a.phase === 'on' || a.phase === 'done') return 100;
      if (a.total > 0) return Math.round(100 * (a.done || 0) / a.total);
      return Math.round(Number(a.pct) || 0);
    }
    function paintAiB() {
      const look = aiLook(), pct = aiPct();
      ['off', 'prep', 'on', 'ref', 'err'].forEach((k) => aiB.classList.toggle('pl-ai-' + k, k === look));
      aiB.setAttribute('aria-pressed', look === 'off' ? 'false' : 'true');
      const ring = aiB.querySelector('.pl-airing circle');
      if (ring) ring.setAttribute('stroke-dasharray', (look === 'prep' || look === 'ref' ? Math.max(4, pct) : look === 'off' ? 0 : 100) + ' 100');
      const lbl = t('pl_ai_title') + ' · ' + t({off: 'pl_ai_state_off', prep: 'pl_ai_state_prep', on: 'pl_ai_state_on', ref: 'pl_ai_state_ref', err: 'pl_ai_state_err'}[look]);
      aiB.setAttribute('aria-label', lbl); aiB.title = lbl;
    }
    paintAiB();
    function aiIsOn() { return s.engOn || s.subSel.kind === 'ai'; }
    function aiOffNow() {
      if (s.pre && s.pre.active()) { s.pre.go('noai'); return; }
      engStop(); subsOff(); paintAiB();
      if (s.panelKind === 'ai') redraw();
    }
    async function aiOnNow() {
      // 11.6.0 (owner 17/12): the viewer's own press - AI on even over a track of the file in his language (embNoAi stays
      // away), and the engine it starts is his, not one a found subtitle replaces by itself (aiAuto)
      s.emb.man = true; s.aiAuto = null;
      if (!ENG() && (TN.loadAi || TN.loadScript)) { try { if (TN.loadAi) await TN.loadAi(); else await TN.loadScript('subengine.js'); } catch (e) { /* the 6.7 path */ } }
      if (!alive()) return;
      await subsSvc();
      if (!alive()) return;
      if (ENG()) {
        aiCancel();
        if (S) { try { S.off(v, s.hls); } catch (e) { /* nothing on */ } }
        if (engStart(s.pos())) { rememberSeries(aiDst()); flash(t('pl_ai_on_now')); }
        if (s.panelKind === 'ai' || s.panelKind === 'subs') redraw();
        return;
      }
      await aiNow();
      paintAiB();
      if (s.panelKind === 'ai') redraw();
    }
    function aiToggle() { if (aiIsOn()) { aiOffNow(); flash(t('pl_ai_off_now')); } else aiOnNow(); }
    // another language mid-play: from where the viewer is; what was made for the old one stays in the cache
    function aiSetLang(kind, code) {
      if (kind === 'src') TN.put('ai_lang_src', code === 'auto' ? '' : code); else aiCfgPut('ai_dst_lang', code === 'auto' ? '' : code);
      if (kind !== 'src' && code) { const r = (TN.get('ai_lang_recent', []) || []).filter((x) => x !== code); r.unshift(code); TN.put('ai_lang_recent', r.slice(0, 6)); }
      if (s.engOn) {
        const E = ENG();
        if (kind !== 'src' && E && typeof E.setLang === 'function') { try { const r = E.setLang(aiDst()); if (r && r.catch) r.catch(() => null); } catch (e) { /* below */ } }
        else { try { E.stop(); } catch (e) { /* stopped */ } s.engOn = false; engStart(s.pos()); }
        flash(t('pl_ai_from'));
      }
      paintAiB();
    }

    // ---------- 23/12 (owner): "if the video has Hebrew subtitles built in, use them; if not, but a Hebrew subtitle can be
    // downloaded from the sources, load it; only if none of these is there, the AI starts". The order of the first play
    // (subsGate): no pre-roll, no engine, no hearing before the file's own tracks and the subtitle sources were asked.
    // s.subsDec: '' | 'sub' | 'ai' | 'none' (initSubs decides; per link); s.subsHeb: the search found one in the language
    const hebIn = (list) => (list || []).some((x) => x && !isAiEntry(x) && !x.bad && x.lang && normL(x.lang) === aiDst());
    // the engine would start by itself here (the old pre-roll's own conditions)
    const aiPreCan = () => !s.live && !s.embed && !o.embed && aiWanted() && aiKeys() && !!ENG() && !!AIR();
    // the first play() waits for the order wherever the AI would start by itself. 24/12: also with no id / the automatic
    // subtitles off (nothing to search): the file's own tracks are still read first (bi), then the AI
    function subsOrderOn() {
      return !s.preDone && !s.started && aiPreCan();
    }
    const subsAsk = () => hasId() && !(S && S.autoOn && !S.autoOn());
    // no AI by itself yet: the sources were not answered (or gave one in the language)
    const subsWaitAi = () => hasId() && !s.live && !o.embed && !(S && S.autoOn && !S.autoOn()) && s.subsDec !== 'ai';
    // 24/12: the fault log's start line says what was decided and what the file's own tracks were:
    // subs_order "builtin t=he,en" | "sub wizdom t=en" | "ai nohe t=-" | "none subs_ai t=?"... (t= see biSeen)
    function subsDecide(d, how) {
      if (d !== 'sub' && s.emb.ph === 'on' && !s.emb.man) { d = 'sub'; how = 'builtin'; }   // (the file's track came while the search ran: it stays)
      s.subsDec = d;
      const w = how === 'builtin' ? 'builtin' : d + (how ? ' ' + String(how).replace(/[^a-z0-9_]/gi, '').slice(0, 10) : '');
      perfMark('subs_order', (w + ' ' + biSeen()).slice(0, 40));
      if (d === 'sub') aiUnwarm();
    }
    // the AI's head start (aiWarm: the sound read at the link pick) is dropped: it uses no more of the line
    function aiUnwarm() { const E = ENG(); if (E && typeof E.unwarm === 'function') { try { E.unwarm(); } catch (e) { /* nothing warm */ } } }
    function subsGateNow() {
      if (!subsOrderOn() || embNoAi()) return 'go';    // (a track of the file in the language: the 11.6.0 rule below, as before)
      if (wantSubHere()) return 'sub';
      // 24/12: the file's own tracks first (bounded per engine); the search's time counts from their answer
      const bi = biNow();
      if (bi === 'he') return 'go';
      return subsGate({dec: s.subsDec || '', aiMan: !!(s.engOn && s.aiAuto == null), picked: !!s.subHoldAt && (s.pickSeq !== s.subHoldPick || s.aiSeq !== s.subHoldAi),
        skip: !!s.subHoldSkip, heb: !!s.subsHeb, bi, ask: subsAsk(), ms: bi === 'wait' || !s.emb.biAt ? 0 : Date.now() - s.emb.biAt});
    }
    function subsHold() {
      if (s.subHoldT || !alive()) return;
      s.subHoldAt = Date.now(); s.subHoldPick = s.pickSeq; s.subHoldAi = s.aiSeq; s.subHoldSkip = false;
      perfMark('subs_hold');
      if (!s.subsBusy) say(t('pl_subs_searching'));
      s.subHoldT = setInterval(() => {
        // 24/12: the file's own tracks hold none (or never came in time): the search starts now, also when the engine has
        // not said 'loadedmetadata' yet (initSubs waits for nothing else; it runs once per link)
        if (alive() && !s.subsInit && !s.embed && biNow() === 'no') initSubs();
        if (alive() && subsGateNow() === 'wait') return;
        subsHoldEnd();
        if (alive() && !s.failed) play();
      }, 200);
      if (!s.subHoldC) { s.subHoldC = true; s.cleanup.push(() => { clearInterval(s.subHoldT); s.subHoldT = 0; }); }
    }
    function subsHoldEnd() {
      if (!s.subHoldT) return;
      clearInterval(s.subHoldT); s.subHoldT = 0;
      if (!s.subsBusy && status.textContent === t('pl_subs_searching')) say('');
    }
    // the pre-roll: the first play() of the film is held while the AI prepares; 15 s at most
    function preGate() {
      if (s.pre) return s.pre.active() ? s.pre.request() : false;
      if (s.preDone) return false;
      // 11.6.0 (owner 17/12): the app's own player lists the file's subtitle tracks only once it has opened the file (its
      // 'ready'). 24/12: that wait is the gate's own now (subsGateNow -> biNow: 12 s at most, any app version; before, 4 s
      // here and then the sources were asked beside a list that had not come yet)
      // 23/12 (owner): the subtitle order (subsGate): the file's own track in the language, then one from the subtitle
      // sources, and only then the AI - so the first play() waits here, with no AI at all, until those two are decided
      // (bounded: SUBS_FIND_MS / + SUBS_GET_MS); one in the language on screen ends the wait and the film plays
      if (s.subHoldT) return true;
      const sg = subsGateNow();
      if (sg === 'wait') { subsHold(); return true; }
      if (sg === 'sub' || sg === 'play') { s.preDone = true; perfMark('subs_order', (sg + ' gate ' + biSeen()).slice(0, 40)); return false; }
      const R = AIR();
      // 7.0: the scripts load async - while they are missing this play() passes, but the pre-roll is not spent
      if (!R || typeof R.preroll !== 'function' || !ENG()) {
        // 7.0 (live check): right after the page loads the first play() comes before the scripts: it waits for them
        // (3 s at most, then plays and the engine starts on the fly) so the pre-roll still happens
        if (s.preWait || s.started || s.live || s.embed || !aiWanted() || !aiKeys()) { aiLate(); return false; }
        s.preWait = Date.now();
        try { if (TN.loadAi) TN.loadAi().catch(() => null); if (!R && TN.loadScript) TN.loadScript('airesolve.js').catch(() => null); } catch (e) { /* below */ }
        const w = setInterval(() => {
          const R2 = AIR();
          const ready = R2 && typeof R2.preroll === 'function' && ENG();
          if (!alive()) { clearInterval(w); return; }
          if (!ready && Date.now() - s.preWait < 3000) return;
          clearInterval(w);
          if (!ready) { aiLate(); s.preDone = true; }       // (play() then passes the gate at once)
          play();
        }, 100);
        s.cleanup.push(() => clearInterval(w));
        return true;
      }
      s.preDone = true;                                // once per player: a later link plays without a second pre-roll
      if (s.live && !s.started) { aiLate(); return false; }          // live: no pre-roll, the engine starts on the fly
      if (s.started || s.live || s.embed || !aiWanted() || !aiKeys() || wantSubHere()) return false;
      if (embNoAi()) { embWatch(); return false; }    // 11.6.0: a track of the file in the viewer's language (or one on its way): no card, no hold, no engine
      // 11.6.0: the cap of the first pre-roll is FULL_MS (the engine holds for the whole video; 90 s cut it short)
      const pr = R.preroll({maxMs: FULL_MS, onGo: (why) => { perfMark('ai_preroll_end', why); stSig('preroll_off'); preHide(why); if (alive() && !s.failed) playNow(); }});
      perfMark('ai_preroll'); stSig('preroll_on'); stSig('eng_on');
      s.pre = pr; s.preMain = true; s.preFull = false; pr.begin(); pr.request();
      if (!(s.engOn && s.aiAuto == null)) s.aiAuto = s.pickSeq;   // 11.0.2: started by itself - a subtitle found in the language replaces it (23/12: not the viewer's own press during the subtitle wait)
      if (!engStart(v.currentTime || s.atAsk || 0)) { pr.go('noengine'); return true; }
      if (s.found && !s.subsHeb) aiTextSwitch().catch(() => false);   // 23/12: a subtitle in another language feeds the AI as text (was done after the search)
      preShow();
      // 11.6.0: a whole-video hold that fails waits for the viewer's choice (the card says why); before, any outage played at once
      s.preT = setInterval(() => { if (!alive() || !s.pre || !s.pre.active()) { clearInterval(s.preT); return; } if (preNative()) return; if (!s.preFull && preOutage()) { pr.go('error'); return; }
        if (!s.preFull && Date.now() - (s.preAt || Date.now()) >= PRE_MS) { pr.go('cap'); return; }   // 11.6.0: no whole-video hold (length unknown, no engine state): the 90 s backstop of before
        pr.tick(); prePaint(); }, 250);
      s.cleanup.push(() => clearInterval(s.preT));
      return true;
    }
    // 9.4.5: the subtitles ran dry while playing (the engine went back to its hold): pause with the same countdown
    // card ("watch without waiting" / "no AI" stay), and play on by itself when the engine has enough lead again
    function dryHold() {
      const R = AIR();
      if (!R || typeof R.preroll !== 'function' || !s.started || s.live || s.embed || v.paused || s.failed || (s.pre && s.pre.active())) return;
      const pr = R.preroll({maxMs: PRE_MS, onGo: (why) => { stSig('dryhold_off'); preHide(why); if (alive() && !s.failed) playNow(); }});
      s.pre = pr; s.preMain = false; s.preFull = false; pr.begin(); pr.request();   // 11.6.0: a seek hold is the short one
      try { v.pause(); } catch (e) { /* the element refuses */ }
      stSig('dryhold_on');
      preShow();
      clearInterval(s.preT);
      s.preT = setInterval(() => { if (!alive() || !s.pre || !s.pre.active()) { clearInterval(s.preT); return; } if (preOutage()) { pr.go('error'); return; } pr.tick(); prePaint(); }, 250);
      s.cleanup.push(() => clearInterval(s.preT));
    }
    // 7.0.2 (live check): the engine already reports an outage (3 units in a row failed: quota, no key, server) or
    // the error phase -> the film starts now instead of waiting out the 15 s cap; the AI keeps retrying behind it
    function preOutage() {
      try {
        const E = ENG(), st = E && typeof E.state === 'function' ? E.state() : null;
        return !!(st && !st.ready && (st.phase === 'error' || (st.err && st.err.code)));
      } catch (e) { return false; }
    }
    // 7.0 (live check): the first play() came before airesolve.js / subengine.js had loaded -> no pre-roll, but the
    // viewer's "AI on" still holds: the engine starts at the current position as soon as the scripts are in (once)
    function aiLate() {
      if (s.aiLateT || !aiWanted()) return;
      let n = 0;
      s.aiLateT = setInterval(() => {
        n++;
        const ready = !!(ENG() && AIR());
        // 24/12: 20 s for the scripts (as before); the order's own waits (the file's tracks, the sources) up to 80 s
        const done = !alive() || s.engOn || (!ready && n > 80) || n > 320;
        if (!done && !ready) return;
        if (!done && biNow() === 'wait') return;       // 24/12 (owner): the file's own tracks are read first, on every engine
        if (!done && subsWaitAi()) return;             // 23/12 (owner): the file's track / the subtitle sources first (initSubs starts it after them)
        clearInterval(s.aiLateT);
        if (done || s.embed || !aiWanted() || !aiKeys() || wantSubHere() || embNoAi()) return;   // 11.6.0: + a track of the file in the language
        // 24/12: never beside another AI run (the 6.7 path the series memory started) nor before the order reached the AI
        if (biNow() !== 'no' || subsWaitAi() || s.aiBusy || s.subSel.kind === 'ai') return;
        s.preDone = true;
        s.aiAuto = s.pickSeq;                          // 11.0.2: started by itself (see initSubs)
        if (engStart(v.currentTime || 0)) paintAiB();
      }, 250);
      s.cleanup.push(() => clearInterval(s.aiLateT));
    }
    // 7.0 (G6): a subtitle already in the target language (given with the link, or the file's own track) -> the AI
    // stays dormant: no pre-roll, and a pre-roll in progress lets go and the engine stops
    function wantSubHere() {
      const want = aiDst();
      if ((s.extra || []).some((x) => x && !x.ai && !x.embedCc && !x.bad && x.lang && normL(x.lang) === want)) return 'given';
      // 11.6.0: also the tracks of the app's own player (natSubs: it had none here); never a track that proved empty
      try { if (s.emb.ph !== 'fb' && embHere()) return 'native'; } catch (e) { /* no tracks */ }
      return '';
    }
    function preNative() {
      if (!s.pre || !s.pre.active() || !wantSubHere()) return false;
      engStop(); s.subSel = {kind: 'off'}; s.lastPick = null;
      s.pre.go('native');                              // onGo: the overlay goes and the held play() runs
      return true;
    }
    // ---------- 11.6.0 (owner 17/12): "if there are embedded Hebrew subtitles, the translation tools stay completely off".
    // A track of the file itself in the viewer's language (aiDst: Hebrew for the owner) - read from the track list the
    // player sees (hls.js renditions, the <video>'s text tracks, the app's own player through the bridge), or, while that
    // list cannot be read yet, from what the row said (embHint) - is put on screen, and nothing translates by itself: no
    // pre-roll card / hold / countdown, no engine (nor its head start), no free translators, no improvement pass. The AI
    // button stays: a press is the viewer's own choice (s.emb.man). A row that promised a track the list does not hold,
    // or a track that shows no line in the first 2 minutes of playback: today's flow, the reason in the AI log.
    // s.emb.ph: '' (not this case) | 'wait' | 'on' | 'fb' (fallback); per link (url), the viewer's press per player
    s.emb = {ph: '', man: false, url: '', rdAt: 0, played: 0, lastT: -1, tr: null, chk: false, pick0: 0, why: '', t0: 0, bi: '', biAt: 0};
    let embT = 0, srcEmb = null;
    s.cleanup.push(() => { clearInterval(embT); embT = 0; });
    // the row's own words (sources.js embSubs: the name / caption) when the player came from the link list
    try { if (o.meta && o.meta.release && TN.provider) Promise.resolve(TN.provider('sources')).then((p) => { if (p && typeof p.embSubs === 'function') srcEmb = p.embSubs; }, () => null); } catch (e) { /* the name is not read */ }
    // the app's own player / the built-in engine: their subtitle tracks, as entries like S.embedded's
    function natSubs() {
      const c = s.compat;
      if (!c || typeof c.subtitles !== 'function' || typeof c.selectSubtitle !== 'function') return [];
      let l = [];
      try { l = c.subtitles() || []; } catch (e) { l = []; }
      return l.filter((x) => x && x.id != null).map((x) => ({label: x.title || (embLangOf(x.lang) ? langName(embLangOf(x.lang)) : 'Track ' + x.id), lang: embLangOf(x.lang, x.title), on: !!x.on, embedded: true, nat: true, id: x.id,
        select() { if (S) { try { S.detach(v); } catch (e) { /* none */ } } try { const r = c.selectSubtitle(x.id); if (r && r.catch) r.catch(() => null); } catch (e) { /* gone */ } }}));
    }
    // the app player's track off (its lines are drawn under the page's: a page subtitle / the AI would mix with them)
    function natOff() {
      const c = s.compat;
      if (!c || !natSubs().some((x) => x.on)) return;
      try { const r = c.selectSubtitle(-1); if (r && r.catch) r.catch(() => null); } catch (e) { /* gone */ }
    }
    // every subtitle track of the file: the <video>'s / hls.js's (subs.js) and the app player's
    function embList() {
      let a = [];
      try { a = S && S.embedded ? S.embedded(v, s.hls) || [] : []; } catch (e) { a = []; }
      if (!S) {
        // subs.js is not loaded yet (hls.js asks play() at MANIFEST_PARSED, before the metadata): the same lists, read here
        subsSvc().catch(() => null);
        try {
          const h = s.hls, tl = v.textTracks || [];
          if (h && h.subtitleTracks && h.subtitleTracks.length) {
            a = h.subtitleTracks.map((tr, i) => ({label: tr.name || tr.lang || 'Track ' + (i + 1), lang: String(tr.lang || ''), embedded: true,
              on: h.subtitleTrack === i && h.subtitleDisplay !== false, select() { h.subtitleDisplay = true; h.subtitleTrack = i; }}));
          } else {
            for (let i = 0; i < tl.length; i++) {
              const tr = tl[i];
              if (!tr || tr.__tnAi || tr === v.__tnAiTrack || !/^(subtitles|captions)$/.test(tr.kind)) continue;
              a.push({label: tr.label || tr.language || 'Track ' + (i + 1), lang: String(tr.language || ''), embedded: true, on: tr.mode === 'showing',
                select() { for (let j = 0; j < tl.length; j++) tl[j].mode = tl[j] === tr ? 'showing' : 'disabled'; }});
            }
          }
        } catch (e) { a = []; }
      }
      return a.concat(natSubs());
    }
    function embHere() {
      const d = aiDst();
      return embList().find((x) => x && !embForced(x) && embLangOf(x.lang, x.label) === d) || null;   // 24/12: never a forced track
    }
    const embReadable = () => !!(v.readyState >= 1 || (s.hls && s.hls.levels && s.hls.levels.length) || (s.compat && s.compat.engine !== 'nshell'));
    // can the engine of this link list the file's own tracks? hls.js, the app's player, the built-in engine, WebKit's
    // <video>. Chromium's <video> never lists those inside an MKV / MP4: there the row's word is no reason to wait.
    const embCanList = (url, mime) => !!(s.hls || s.compat || s.appFirst || WEBKIT || isHlsUrl(url || s.url, mime || s.mime));
    function embHintNow(any, url, mime) {
      if (s.live || s.embed || o.embed || (!any && !embCanList(url, mime))) return false;
      const m = o.meta || {};
      let row = null;
      try { row = srcEmb ? srcEmb({label: m.release || '', tg: o.tg || null, probe: {sniff: s.sniff || {}}}) : null; } catch (e) { row = null; }
      return embHint({dst: aiDst(), meta: m, sniff: s.sniff || {}, row});
    }
    function embEval() {
      let e = s.emb;
      if (e.url !== s.url) { s.emb = e = {ph: '', man: e.man, url: s.url, rdAt: 0, played: 0, lastT: -1, tr: null, chk: false, pick0: s.pickSeq, why: '', t0: Date.now(), bi: '', biAt: 0}; }   // a new link: its own tracks (24/12: t0 / bi / biAt: biNow)
      if (e.ph === 'fb' || e.ph === 'on' || !alive()) return e.ph;
      const tr = embHere(), rd = embReadable();
      if (rd && !e.rdAt) e.rdAt = Date.now();
      const d = embDecide({track: tr, hint: !!tr || embHintNow(), readable: rd, since: e.rdAt ? Date.now() - e.rdAt : 0, grace: s.hls || s.compat ? 0 : EMB_GRACE_MS});
      if (d === 'on') embOn(tr);
      else if (d === 'none') embFallback('none');
      else e.ph = d;
      return e.ph;
    }
    // nothing translates by itself now (the viewer's own AI press aside)
    const embNoAi = () => { const ph = embEval(); return !s.emb.man && (ph === 'on' || ph === 'wait'); };
    // looks again every 0.4 s until it is decided (a track list comes with the metadata / the app player's 'ready')
    // 24/12: and after it was decided that there is none, for BI_LATE_MS from the link's start: a track list that comes
    // later (an MKV in WebKit after the first frame, the app player's second 'ready', hls.js's updated renditions) still
    // puts the file's track on screen, and what started meanwhile (a source's subtitle, the AI) gives way (embOn)
    function embTick() {
      if (!alive()) return true;
      const ph = embEval();
      if (ph === 'on' || ph === 'fb') return true;
      if (biNow() === 'wait') return false;
      return !!(s.embed || o.embed) || Date.now() - (s.emb.t0 || 0) >= BI_LATE_MS;
    }
    function embWatch() {
      if (embT || !alive()) return;
      if (embTick()) return;
      embT = setInterval(() => { if (embTick()) { clearInterval(embT); embT = 0; } }, 400);
    }
    // 24/12: the engine that lists the file's tracks for this link (its bound: BI_MS) - '' while none was chosen yet
    function biEng() {
      const c = s.compat;
      if (c) return c.engine === 'nshell' ? 'nshell' : 'compat';
      if (s.compatBusy) return '';
      if (s.hls) return 'hls';
      if (s.appFirst && s.appFirst === s.url) return 'nshell';
      let src = '';
      try { src = String(v.currentSrc || (v.getAttribute && v.getAttribute('src')) || ''); } catch (e) { src = ''; }
      return src || v.readyState >= 1 ? (isHlsUrl(s.url, s.mime) && !WEBKIT ? 'hls' : 'video') : '';
    }
    // 24/12 (owner): the file's own tracks of this link -> 'he' (one in the viewer's language: on screen, embOn) | 'no' (none,
    // or the engine never listed them within its bound: the sources may be asked now) | 'wait'. The first answer is logged
    // (subs_bi), and a 'no' starts the source search at once (subsEarly).
    function biNow() {
      if (s.embed || o.embed) return 'no';             // (an embedded page: its own captions, read by initSubs)
      const ph = embEval(), e = s.emb;
      if (ph === 'on') return biSet('he');
      if (ph === 'fb' || e.bi === 'no') return biSet('no');
      if (!e.t0) e.t0 = Date.now();
      const eng = biEng(), rd = embReadable(), now = Date.now();
      const r = subsBuiltin({track: null, readable: rd && eng !== '', since: e.rdAt ? now - e.rdAt : 0, grace: eng === 'video' ? EMB_GRACE_MS : 0,
        waited: now - e.t0, bound: BI_MS[eng] + (ph === 'wait' ? BI_HINT_MS : 0), canList: eng === 'video' ? embCanList() : true});
      if (r === 'no' && ph === 'wait') embFallback('none');    // the row promised one: the list holds none (or never came)
      return biSet(r);
    }
    function biSet(r) {
      const e = s.emb;
      if (r === 'wait' || e.bi === r) return r;
      const first = !e.bi;
      e.bi = r;
      if (!e.biAt) e.biAt = Date.now();
      if (first) perfMark('subs_bi', (r + ' ' + biEng() + ' ' + biSeen()).slice(0, 40));
      if (r === 'no') { try { subsEarly(); } catch (x) { /* initSubs searches */ } }
      return r;
    }
    // what the file's own tracks were, for the fault log: t=he,en,und (f = forced) | t=- (a list with none) | t=? (never read)
    function biSeen() {
      let l = [];
      try { l = embList(); } catch (e) { l = []; }
      if (!l.length) return embReadable() ? 't=-' : 't=?';
      return ('t=' + l.slice(0, 6).map((x) => (embLangOf(x.lang, x.label) || 'und') + (embForced(x) ? 'f' : '')).join(',')).slice(0, 26);
    }
    // initSubs waits for the answer (bounded by biNow itself)
    function biSettled() {
      return new Promise((res) => {
        if (!alive() || biNow() !== 'wait') { res(); return; }
        const w = setInterval(() => {
          if (alive() && biNow() === 'wait') return;
          clearInterval(w);
          res();
        }, 200);
        s.cleanup.push(() => { clearInterval(w); res(); });
      });
    }
    function embOn(tr) {
      const e = s.emb;
      e.ph = 'on'; e.tr = tr; e.played = 0; e.lastT = v.currentTime || 0; e.chk = false;
      perfMark('emb_sub', tr.nat ? 'app' : 'web');
      // the viewer's own choice (the AI by hand, another subtitle - 24/12: also one picked for the link before a switch) stays
      if (e.man || s.pickSeq !== e.pick0 || s.subMan) return;
      const pre = !!(s.pre && s.pre.active());
      // 24/12: a track that came after the order had decided (the source's subtitle / the AI already on screen): logged
      const late = s.subsDec && s.subsDec !== 'sub' ? s.subsDec : s.subSel.kind !== 'off' && s.subSel.kind !== 'emb' ? s.subSel.kind : '';
      if (late) perfMark('subs_late', ('builtin over ' + late + ' ' + biSeen()).slice(0, 40));
      // what started by itself gives way: the engine (and the pre-roll), a 6.7 AI run, the improvement pass
      if (s.engOn) { engStop(); s.aiAuto = null; }
      if (s.subSel.kind === 'ai' || s.aiBusy) aiCancel();
      if (s.subImp) { try { s.subImp.abort(); } catch (x) { /* done */ } s.subImp = null; }
      if (s.autoSync) { try { s.autoSync.stop(); } catch (x) { /* gone */ } s.autoSync = null; }   // 24/12: the source's sync with it
      aiUnwarm();                                      // 23/12: and the AI's head start (its sound read)
      s.subsDec = 'sub';                               // 24/12: the order's answer for this link (no AI by itself after this)
      const auto = !S || !S.autoOn || S.autoOn();      // the viewer's "automatic subtitles" switch
      if (auto) {
        try { tr.select(); } catch (x) { /* the track went away */ }
        s.subSel = {kind: 'emb', ref: tr}; s.lastPick = tr;
        flash(t('pl_emb_keep', tr.label || tr.lang || ''));
      } else if (s.subSel.kind === 'ai' || s.subSel.kind === 'found' || s.subSel.kind === 'given') {
        // 24/12: automatic subtitles off: nothing of the file is put on, but no other subtitle stays beside it either
        if (s.subSel.kind !== 'ai' && S) { try { S.off(v, s.hls); } catch (x) { /* gone */ } }
        s.subSel = {kind: 'off'};
      }
      aiLog(t('pl_emb_keep', tr.label || tr.lang || ''));
      if (pre) s.pre.go('native');                     // onGo: the card goes and the held play() runs
      paintAiB();
      if (s.panelKind === 'subs' || s.panelKind === 'ai') redraw();
    }
    // today's flow after all, with the reason: 'none' (the row said so, the list holds none) | 'empty' (no line in 2 min)
    function embFallback(why) {
      const e = s.emb, was = e.ph, own = was === 'on' && !e.man && s.pickSeq === e.pick0;
      e.ph = 'fb'; e.why = why;
      aiLog(t(why === 'empty' ? 'pl_emb_fb_empty' : 'pl_emb_fb_none'));
      perfMark('emb_fb', why);
      if (own) {                                       // the empty track goes, and the subtitle flow runs again without it
        try { if (e.tr && e.tr.nat) natOff(); else if (S) S.off(v, s.hls); } catch (x) { /* gone */ }
        s.subSel = {kind: 'off'}; s.lastPick = null; s.subsDec = '';
        if (s.subsInit) { s.subsInit = false; initSubs(); }
      }
      // the film plays already (the pre-roll was passed by): the engine starts on the fly, as aiLate does
      if (!s.engOn && !(s.pre && s.pre.active()) && (s.preDone || s.started || !v.paused)) { clearInterval(s.aiLateT); s.aiLateT = 0; aiLate(); }
    }
    // how many lines the track on screen holds / showed (null: cannot be told)
    function embCues(tr) {
      if (tr && tr.nat) { const c = s.compat; try { return c && typeof c.cueSeen === 'function' ? c.cueSeen() : null; } catch (e) { return null; } }
      const st = showingTrack();
      if (!st) return 0;
      try { return st.cues ? st.cues.length : 0; } catch (e) { return null; }
    }
    on(v, 'timeupdate', () => {
      const e = s.emb;
      if (!alive() || e.ph !== 'on' || e.chk || e.man || s.pickSeq !== e.pick0 || e.url !== s.url) return;
      const now = v.currentTime || 0, dt = now - e.lastT;
      e.lastT = now;
      if (v.paused || v.seeking || !(dt > 0 && dt < 2)) return;
      e.played += dt;
      const r = embEmpty({played: e.played, cues: embCues(e.tr)});
      if (r === 'ok') e.chk = true;
      else if (r === 'empty') embFallback('empty');
    });
    // 7.0: the link failed (or is left) while the pre-roll is up: the overlay goes, nothing plays behind the card
    function preCancel() {
      subsHoldEnd(); s.subHoldAt = 0; s.subHoldSkip = false;   // 23/12: the subtitle wait too (the next link / Retry waits again)
      if (s.pre && s.pre.active()) {
        // 11.9.0: the first pre-roll (the film never played): the next link / Retry gets its own (whole-video hold) - before,
        // the spent gate let the next link start at once with no subtitles while the engine began again from nothing
        const again = s.preMain && !s.started;
        s.pre.cancel(); preHide('cancel');
        if (again) { s.pre = null; s.preDone = false; s.preAgain = true; }
      }
    }
    const preQ = (c) => pre.querySelector(c);
    // 11.6.0: the failure a whole-video hold waits on: the engine's error phase, or an outage it reports (3 units in a
    // row failed after their retries, the ear missing); the watchdog's own "stuck, trying again" is not one
    function preErr() {
      if (!s.preFull) return null;
      try {
        const E = ENG(), st = E && typeof E.state === 'function' ? E.state() : null;
        if (!st || st.phase === 'off') return null;
        const er = st.err;
        if (st.phase === 'error') return er || {code: 'error', text: t('pl_ai_state_err')};
        return er && er.code && !/^stuck_/.test(String(er.code)) && !st.ready ? er : null;
      } catch (e) { return null; }
    }
    // 11.6.0: the card's own 1 s countdown (preCount): started with the card, cleared when it goes (Play now, Without AI,
    // ready, a link switch, leaving the player / the next episode: the session's cleanup)
    function preCdStart() {
      clearInterval(s.preCd);
      s.preCount = preCount(); s.preAt = Date.now(); s.preView = null;
      if (!s.preCdC) { s.preCdC = true; s.cleanup.push(() => { clearInterval(s.preCd); s.preCd = 0; }); }
      const step = () => {
        if (!alive() || !s.pre || !s.pre.active()) { clearInterval(s.preCd); s.preCd = 0; return; }
        const now = Date.now();
        if (!preErr()) {
          let eta = null;
          try { const E = ENG(), st = E && typeof E.state === 'function' ? E.state() : null; if (st && st.eta != null && !st.ready) eta = Number(st.eta); } catch (e) { eta = null; }
          if (eta == null && s.aiProg && Number(s.aiProg.etaMs) >= 0 && s.aiProg.etaMs != null) eta = Number(s.aiProg.etaMs) / 1000;
          if (eta != null && isFinite(eta)) s.preCount.feed(eta, now);
          s.preView = s.preCount.tick(now);
        }
        prePaint();
      };
      step();
      s.preCd = setInterval(step, 1000);
    }
    function preShow() {
      pre.classList.remove('pl-pre-out'); pre.hidden = false; spin.hidden = true;
      preCdStart();
      if (!panel.hidden) closePanel();
      preNow.focus({preventScroll: true});
    }
    function preHide(why) {
      clearInterval(s.preT);
      clearInterval(s.preCd); s.preCd = 0;              // 11.6.0: the countdown's own clock
      pre.classList.add('pl-pre-out');
      setTimeout(() => { if (pre.classList.contains('pl-pre-out')) pre.hidden = true; }, 320);
      if (why === 'noai') { engStop(); subsOff(); flash(t('pl_ai_off_now')); }
      if (pre.contains(doc.activeElement)) root.focus({preventScroll: true});
      if (s.panelKind === 'ai') redraw();
    }
    function prePaint() {
      const pr = s.pre;
      if (!pr || pre.hidden) return;
      const p = s.aiProg || {}, pct = Math.max(0, Math.min(100, Math.round(Number(p.pct) || 0)));
      // 11.6.0: the number comes from the card's own countdown (s.preView), with its unit under it; "almost ready" shows
      // the percentage; a failure shows "!" and its reason (it used to read the engine's estimate here: it stood on 1)
      const vw = s.preView || {mode: 'wait', sec: 0}, err = preErr();
      let num, unit, left;
      if (err) { num = '!'; unit = ''; left = ''; }
      else if (vw.mode === 'almost') { num = String(pct); unit = '%'; left = t('pl_ai_almost'); }
      else if (vw.mode === 'wait') { num = '…'; unit = ''; left = ''; }
      else { num = preTime(vw.sec); unit = t(vw.sec > 60 ? 'pl_ai_u_min' : 'pl_ai_u_sec'); left = t('pl_ai_left', num + ' ' + unit); }
      preQ('.pl-presecn').textContent = num;
      preQ('.pl-preunit').textContent = unit;
      pre.classList.toggle('pl-pre-err', !!err);
      pre.classList.toggle('pl-pre-long', num.length > 3);
      preQ('.pl-prering').setAttribute('aria-label', err ? t('pl_ai_state_err') : left || t('pl_ai_prep'));
      preQ('.pl-prepct').setAttribute('stroke-dasharray', pct + ' 100');
      // the thin inner ring: the share of the wait already behind (elapsed / (elapsed + what is left)); full when almost ready
      const gone = Math.max(0, Date.now() - (s.preAt || Date.now())) / 1000, rest = vw.mode === 'sec' ? vw.sec : 0;
      preQ('.pl-pretime').setAttribute('stroke-dasharray', (vw.mode === 'wait' ? 0 : Math.round(100 * gone / Math.max(1, gone + rest))) + ' 100');
      preQ('.pl-prebar i').style.width = pct + '%';
      const det = s.aiEng.srcLang || (s.aiEng.lang && s.aiEng.lang.src) || aiSrc();
      preQ('.pl-prepair').textContent = t('pl_ai_pair', langName(det), langName(aiDst())) + ' · ' + t('pl_ai_pct', pct);
      const errTxt = err ? String(err.text || err.message || err.code || t('pl_ai_state_err')) : '';
      preQ('.pl-prestat').textContent = err ? t('pl_ai_stuck', errTxt) : vw.note ? t('pl_ai_reest') : vw.mode === 'almost' ? t('pl_ai_almost') : String(p.status || p.text || left);
      preQ('.pl-prewhole').textContent = s.preFull && !err ? t('pl_ai_whole') : '';
      const libPct = p.libPct != null ? Math.round(Number(p.libPct) || 0) : Math.round((Number(p.lib) || 0) * 100);   // libPct: %, lib: 0..1
      preQ('.pl-prelib').textContent = libPct > 0 ? t('pl_ai_lib', libPct) : '';
    }
    preNow.addEventListener('click', (e) => { e.stopPropagation(); unlock(); compatSound(); if (s.pre) s.pre.go('now'); });
    preNo.addEventListener('click', (e) => { e.stopPropagation(); unlock(); compatSound(); if (s.pre) s.pre.go('noai'); });
    // the live parts of the AI panel change in place (no redraw: a key being typed keeps its field)
    function aiPanelPaint() {
      if (s.panelKind !== 'ai' || panel.hidden) return;
      const st = panel.querySelector('.pl-aistate');
      if (!st) return;
      const pct = aiPct(), look = aiLook(), a = s.aiEng || {}, p = s.aiProg || {};
      st.querySelector('.pl-aipct').textContent = look === 'off' ? '' : t('pl_ai_pct', pct);
      st.querySelector('.pl-aibar i').style.width = pct + '%';
      const m = st.querySelector('.pl-aimodel'), model = p.model || a.model || '';
      m.textContent = model && look !== 'off' ? t('pl_ai_model', model) : ''; m.hidden = !m.textContent;
      // 7.0.2 (live check): an engine outage (quota, no key, server) is said on the status line, not only in the log
      let eErr = null;
      try { const E = s.engOn ? ENG() : null, es = E && typeof E.state === 'function' ? E.state() : null; eErr = es && es.err && es.err.text ? es.err : null; } catch (e) { eErr = null; }
      const line = st.querySelector('.pl-aistat2'), txt = s.engOn ? (eErr ? t('pl_ai_fail', eErr.text) : String(p.status || p.text || '')) : (S && S.aiState && look !== 'off' ? aiText(S.aiState(v)) : '');
      const dup = !!(panel.querySelector('.pl-aierr') && (eErr || look === 'err'));   // 8.0.1: the red box already says it
      if (dup && eErr) { const bt = panel.querySelector('.pl-aierr-t'); if (bt && bt.textContent !== String(eErr.text)) bt.textContent = String(eErr.text); }   // 8.0.1: a newer reason replaces the old one in the box
      line.textContent = dup ? '' : txt; line.hidden = dup || !txt;
    }
    async function searchSubs() {
      const sv = await subsSvc();
      if (!sv || !alive()) return;
      s.subsBusy = t('pl_subs_searching'); if (s.panelKind === 'subs') redraw();
      const errors = {};
      try { s.found = await sv.find(subQuery(), {errors}); } catch (e) { s.found = []; }
      s.subsErr = Object.keys(errors).map((k) => errors[k]).filter(Boolean).join(' · ');
      s.subsBusy = '';
      if (alive() && s.panelKind === 'subs') redraw();
    }
    // 7.0.2: one compact sync row (earlier/later 0.1/0.5 s, value, reset) for the subtitles AND the AI panel;
    // the offset is saved per title by subs.js (subs_offsets); a silent auto-sync shows its note under it
    // 11.2: the subtitle position (presets, fine up / down) and the black box over burned-in subtitles
    function posBox() {
      const SP = G.TNSubPos, st = SP.get(), wrap = el('div', 'pl-posbox');
      wrap.append(heading(t('pl_subpos')));
      const line = el('div', 'pl-line pl-prowset');
      [['low', 'pl_subpos_low'], ['middle', 'pl_subpos_mid'], ['high', 'pl_subpos_high']].forEach((p) =>
        line.append(chip(t(p[1]), st.pos === SP.PRESETS[p[0]], () => { SP.set({pos: SP.PRESETS[p[0]]}); subPosApply(); redraw(); })));
      line.append(chip('▲', null, () => { SP.nudge(2); subPosApply(); redraw(); }, t('pl_subpos_up')), chip('▼', null, () => { SP.nudge(-2); subPosApply(); redraw(); }, t('pl_subpos_down')));
      wrap.append(line);
      wrap.append(prow(t('pl_submask'), st.mask === 'on', () => { SP.set({mask: st.mask === 'on' ? 'off' : 'on'}); subPosApply(); if (st.mask !== 'on') subBandDetect().then((ok) => { if (alive()) flash(t(ok ? 'pl_submask_found' : 'pl_submask_def')); }); redraw(); }, 'pl-sw'));
      if (st.mask === 'on') {
        const l2 = el('div', 'pl-line pl-prowset');
        l2.append(chip(t('pl_submask_detect'), null, () => subBandDetect().then((ok) => { if (alive()) { flash(t(ok ? 'pl_submask_found' : 'pl_submask_def')); redraw(); } })),
          chip('▲', null, () => { SP.set({band: {top: st.band.top - 1, h: st.band.h}}); subPosApply(); redraw(); }, t('pl_subpos_up')),
          chip('▼', null, () => { SP.set({band: {top: st.band.top + 1, h: st.band.h}}); subPosApply(); redraw(); }, t('pl_subpos_down')),
          chip('+', null, () => { SP.set({band: {top: st.band.top - 1, h: st.band.h + 2}}); subPosApply(); redraw(); }, t('pl_submask_taller')),
          chip('−', null, () => { SP.set({band: {top: st.band.top + 1, h: st.band.h - 2}}); subPosApply(); redraw(); }, t('pl_submask_shorter')));
        wrap.append(l2);
      }
      return wrap;
    }
    function syncLine() {
      const wrap = el('div', 'pl-syncbox'), line = el('div', 'pl-line pl-prowset pl-sync');
      line.append(el('b', '', t('pl_offset')));
      const off = S.offset(v);
      line.append(chip('−0.5', null, () => nudgeSub(-0.5), t('pl_earlier') + ' 0.5'), chip('−0.1', null, () => nudgeSub(-0.1), t('pl_earlier') + ' 0.1'));
      line.append(el('span', 'pl-val', t('pl_offset_val', (off > 0 ? '+' : '') + off.toFixed(1))), chip('+0.1', null, () => nudgeSub(0.1), t('pl_later') + ' 0.1'), chip('+0.5', null, () => nudgeSub(0.5), t('pl_later') + ' 0.5'), chip(t('pl_reset'), null, () => nudgeSub(0)));
      wrap.append(line);
      const note = S.syncNote ? S.syncNote(v) : null;
      if (note) { const p = el('p', 'pl-pmsg pl-syncnote', note); p.dir = 'auto'; wrap.append(p); }
      // 11.17.0 (owner: the sync does not work well): now, by the sound of the film - or by the viewer's own ear
      const cur = S.current(v), ph = S.syncPhase ? S.syncPhase(v) : '';
      if (cur && !cur.ai && !s.live && S.linesNear) {
        const acts = el('div', 'pl-line pl-prowset pl-syncacts');
        const now = chip(t('pl_sync_now'), null, () => { if (S.syncPhase(v) !== 'listening') { autoSyncFor(s.lastPick || cur, true); redraw(); } });
        now.disabled = ph === 'listening';
        acts.append(now, chip(t('pl_sync_tap'), !!s.syncTap, () => { s.syncTap = !s.syncTap; s.syncAt = v.currentTime || 0; redraw(); }));
        wrap.append(acts);
        if (ph) { const p = el('p', 'pl-pmsg pl-syncphase', t(ph === 'listening' ? 'pl_sync_listen' : ph === 'done' ? 'pl_sync_ok' : 'pl_sync_unsure')); p.setAttribute('role', 'status'); wrap.append(p); }
        if (s.syncTap) {
          const near = S.linesNear(v, s.embed && s.embed.time ? s.embed.time() : v.currentTime || 0, 9), box = el('div', 'pl-synclines');
          near.forEach((c) => {
            const b = el('button', 'pl-prow', c.text); b.type = 'button'; b.dir = /[\u0590-\u08FF]/.test(c.text) ? 'rtl' : 'auto';
            // the line starts about 0.3 s before a finger answers it
            b.addEventListener('click', (e) => { e.stopPropagation(); const at = (s.embed && s.embed.time ? s.embed.time() : v.currentTime || 0) - 0.3; s.syncTap = false; const o2 = S.setOffset(v, S.offset(v) + at - c.s); flash(t('pl_offset') + ' ' + t('pl_offset_val', (o2 > 0 ? '+' : '') + o2.toFixed(1))); redraw(); });
            box.append(b);
          });
          if (!near.length) box.append(el('p', 'pl-pmsg', t('pl_sync_noline')));
          wrap.append(box);
        }
      }
      return wrap;
    }
    function nudgeSub(d) {
      if (!S || !S.current(v)) { flash(t('pl_subs_off')); return; }
      const o2 = d === 0 && S.resetSync ? S.resetSync(v) : S.setOffset(v, d === 0 ? 0 : S.offset(v) + d);   // 7.0.2 fix: Reset clears the drift too
      flash(t('pl_offset') + ' ' + t('pl_offset_val', (o2 > 0 ? '+' : '') + o2.toFixed(1)));
      if (s.panelKind === 'subs') redraw();
    }

    // ---------- the side panel (subtitles, audio, playback settings)
    const prow = (label, checked, act, cls) => {
      const b = el('button', 'pl-prow' + (cls ? ' ' + cls : ''));
      b.type = 'button';
      const sp = el('span', '', label); sp.dir = 'auto'; b.append(sp);
      if (checked != null) { b.setAttribute('role', cls === 'pl-sw' ? 'switch' : 'radio'); b.setAttribute('aria-checked', checked ? 'true' : 'false'); }
      b.addEventListener('click', (e) => { e.stopPropagation(); act(b); });
      return b;
    };
    const chip = (label, checked, act, aria) => {
      const b = el('button', 'pl-chip', label);
      b.type = 'button';
      if (checked != null) b.setAttribute('aria-checked', checked ? 'true' : 'false');
      if (aria) b.setAttribute('aria-label', aria);
      b.addEventListener('click', (e) => { e.stopPropagation(); act(b); });
      return b;
    };
    const heading = (x) => el('h4', '', x);
    const PANELS = {
      subs: {title: () => t('pl_subs'), draw(body) {
        if (!S) { body.append(el('p', 'pl-pmsg', t('pl_loading'))); subsSvc().then(() => { if (alive() && s.panelKind === 'subs') redraw(); }); return; }
        const curS = S.current(v), emb = embList(), sel = selNow(emb);   // 11.6.0: + the app player's tracks (natSubs)
        const picked = (x) => (sel.kind === 'given' || sel.kind === 'found') && sel.ref === x;
        const online = (s.found || []).filter((x) => !isAiEntry(x));      // the AI ways are the one AI row below
        body.append(prow(t('pl_subs_off'), sel.kind === 'off', () => subsOff()));
        if (s.subsBusy) body.append(el('p', 'pl-pmsg', s.subsBusy));
        const item = (x, onNow) => {
          const b = prow(x.label || '?', onNow, () => pickSub(x));
          if (x.lang) { const tg = el('span', 'pl-tag', x.lang); b.append(tg); }
          return b;
        };
        if (emb.length) { body.append(heading(t('pl_subs_inside'))); emb.forEach((x) => body.append(item(x, sel.kind === 'emb' && x.on))); }
        else if ((o.meta && o.meta.embeddedHe) || (s.sniff && s.sniff.subs && s.sniff.he)) body.append(el('p', 'pl-pmsg', t('pl_subs_inside_no')));
        if (s.extra.length) { body.append(heading(t('pl_subs_given'))); s.extra.forEach((x) => body.append(item(x, picked(x)))); }
        else if (s.embed && s.embed.capsDone && !(s.embed.eng && s.embed.eng.cc)) body.append(el('p', 'pl-pmsg', t('pl_cc_none')));
        if (s.embed && s.embed.eng && s.embed.eng.cc) {
          const h = s.embed;
          body.append(prow(t('pl_cc_own', embedName()), !!h.ccOn, async () => {
            if (h.ccOn) await embedCc(false);
            else if (await embedCc(true)) { if (S.current(v)) subsOff(); flash(t('pl_cc_own', embedName())); } else flash(t('pl_cc_none'));
            if (alive() && s.panelKind === 'subs') redraw();
          }, 'pl-sw'));
        }
        if (online.length) { body.append(heading(t('pl_subs_online'))); online.slice(0, 40).forEach((x) => body.append(item(x, picked(x)))); }
        else if (s.found && !s.subsBusy) body.append(el('p', 'pl-pmsg', t('pl_subs_none') + (s.subsErr ? ' · ' + s.subsErr : '')));
        else if (!s.found && !s.subsBusy && !hasId()) body.append(el('p', 'pl-pmsg', t('pl_subs_need_id')));
        if (online.length && s.subsErr) body.append(el('p', 'pl-pmsg', s.subsErr));
        body.append(prow(t('pl_subs_find'), null, () => searchSubs(), 'pl-act'));
        // the AI row is a choice like the others: marked from the press, its status on the line under it
        const ai = S.aiState ? S.aiState(v) : {phase: 'idle'}, aiPh = s.aiBusy && ai.phase === 'failed' ? 'finding' : ai.phase;
        const aiRow = prow('✦ ' + t('pl_ai_now') + ' · ' + String(S.prefLang ? S.prefLang() : TN.lang()).toUpperCase(), sel.kind === 'ai', () => (ENG() ? openPanel('ai') : aiNow()), 'pl-airow');
        const aiStat = el('p', 'pl-pmsg pl-aistat', aiPh === 'idle' ? '' : aiPh === ai.phase ? aiText(ai) : t('pl_ai_find'));
        aiStat.hidden = aiPh === 'idle'; aiStat.dir = 'auto';
        if (aiPh === 'failed') aiStat.classList.add('pl-fail');
        body.append(aiRow, aiStat);
        body.append(prow('⚡ ' + t('pl_free_auto'), sel.kind !== 'off' && sel.ref && sel.ref.source === 'free', () => freeAuto(), 'pl-act pl-freerow'));
        if (s.free && s.free.msg) { const fs = el('p', 'pl-pmsg pl-freestat' + (s.free.fail ? ' pl-fail' : ''), (s.free.busy ? '⏳ ' : '') + s.free.msg); fs.dir = 'auto'; body.append(fs); }
        if (aiPh === 'failed') body.append(prow(t('pl_retry'), null, () => aiNow(), 'pl-act pl-airetry'));
        const fileIn = el('input'); fileIn.type = 'file'; fileIn.accept = '.srt,.vtt,.ass,.ssa,.sub,.txt,.zip'; fileIn.hidden = true;
        fileIn.addEventListener('change', async () => {
          const f = fileIn.files && fileIn.files[0];
          if (!f) return;
          try { const x = await S.fromFile(f); s.extra.push(x); pickSub(x); } catch (e) { flash(t('pl_subs_failed', String((e && e.message) || '').slice(0, 60))); }
        });
        body.append(fileIn, prow(t('pl_subs_file'), null, () => fileIn.click(), 'pl-act'));
        if (curS) body.append(syncLine());
        if (G.TNSubPos) body.append(posBox());
        if (S.styleOptions) {
          body.append(heading(t('pl_look')));
          const so = S.styleOptions(), st = S.style();
          ['size', 'color', 'bg'].forEach((k) => {
            const line = el('div', 'pl-line pl-prowset');
            so[k].forEach((pair) => line.append(chip(pair[1], st[k] === pair[0], () => { const x = {}; x[k] = pair[0]; S.setStyle(x); redraw(); })));
            body.append(line);
          });
        }
        if (S.settingsPanel) body.append(prow(t('pl_subs_settings'), null, () => openPanel('subset'), 'pl-act'));
        if (!s.found && !s.subsBusy && hasId() && !s.searchedOnce) { s.searchedOnce = true; searchSubs(); }
      }},
      subset: {title: () => t('pl_subs'), draw(body) {
        body.append(prow(t('pl_menu_back'), null, () => openPanel('subs'), 'pl-act'));
        const box = el('div');
        body.append(box);
        if (S && S.settingsPanel) S.settingsPanel(box, {compact: true});
      }},
      audio: {title: () => t('pl_audio'), draw(body) {
        const list = audioTracks();
        if (list.length > 1) list.forEach((a) => body.append(prow(a.label, a.on, () => { a.pick(); flash(a.label); setTimeout(() => { if (alive() && s.panelKind === 'audio') redraw(); }, 150); })));
        else {
          const sn = s.sniff, many = !!(sn && sn.audio && sn.audio.length > 1);
          body.append(el('p', 'pl-pmsg', (list.length === 1 && !many) || s.embed ? t('pl_audio_one') : t('pl_audio_none')));
          if (!s.embed) addElsewhere(body);
        }
      }},
      gear: {title: () => t('pl_settings'), draw(body) {
        body.append(heading(t('pl_speed')));
        const line = el('div', 'pl-line pl-prowset');
        (s.embed ? s.embed.rates() : SPEEDS).forEach((r) => line.append(chip(r === 1 ? t('pl_normal') : r + '×', v.playbackRate === r, () => { setRate(r); redraw(); })));
        body.append(line);
        if (s.embed) {                                  // the qualities the embedded player itself offers
          const qs = s.embed.qualities();
          if (qs.length > 1) {
            body.append(heading(t('pl_quality')));
            const qn = (q) => String(q && typeof q === 'object' ? (q.label || q.id || '') : q);
            qs.forEach((q) => body.append(prow(qn(q), qn(s.embed.quality()) === qn(q), () => { if (s.embed) { s.embed.setQuality(q); flash(t('pl_quality') + ' ' + qn(q)); redraw(); } })));
          } else {                                       // V9: YouTube chooses the quality itself - say so, no dead option
            body.append(heading(t('pl_quality')));
            body.append(prow(t('pl_auto') + ' · ' + t('pl_q_by_site'), true, () => flash(t('pl_q_by_site'))));
          }
        }
        if (s.hls && s.hls.levels && s.hls.levels.length > 1) {
          body.append(heading(t('pl_quality')));
          body.append(prow(t('pl_auto'), s.hls.autoLevelEnabled, () => { s.hls.currentLevel = -1; redraw(); }));
          s.hls.levels.map((l, i) => ({l, i})).sort((a, b) => (b.l.height || 0) - (a.l.height || 0)).forEach((x) =>
            body.append(prow(x.l.height ? x.l.height + 'p' : Math.round((x.l.bitrate || 0) / 1000) + ' kbit', !s.hls.autoLevelEnabled && s.hls.currentLevel === x.i, () => { s.hls.currentLevel = x.i; setTimeout(() => { if (alive() && s.panelKind === 'gear') redraw(); }, 100); })));
        }
        body.append(heading(t('pl_fit')));
        const cover = root.classList.contains('pl-cover');
        body.append(prow(t('pl_fit_contain'), !cover, () => { setCover(false); redraw(); }), prow(t('pl_fit_cover'), cover, () => { setCover(true); redraw(); }));
        if (o.next) {
          const an = TN.settings.get('player_autonext', true) !== false;
          body.append(prow(t('pl_autonext'), an, () => { TN.settings.set('player_autonext', !an); redraw(); }, 'pl-sw'));
        }
        // V12: another source of the open channel
        if (chan && feed && typeof feed.other === 'function' && feed.other(true)) body.append(prow(t('pl_ch_src'), null, () => { closePanel(); feed.other(); }, 'pl-act'));
        if (linkKind(s.url) === 'http' || s.tgp) { body.append(heading(t('pl_elsewhere'))); addElsewhere(body); }
        const inf = plInfo();
        if (inf.length) {
          body.append(heading(t('pl_inf')));
          const dl = el('dl', 'pl-info');
          inf.forEach((x) => { const dd = el('dd', '', x[1]); dd.dir = 'auto'; dl.append(el('dt', '', x[0]), dd); });
          body.append(dl);
        }
        if (!tv && !isPhone()) body.append(el('p', 'pl-pmsg', t('pl_keys')));
      }},
    };
    // V12: what plays, in the viewer's words: the picture, the sound, the file and how many minutes are already here
    function plInfo() {
      if (s.embed) return [];
      const out = [], sn = s.sniff || {}, h = v.videoHeight || 0, w = v.videoWidth || 0;
      const p = Math.max(h, Math.round(w * 9 / 16)), nm = (c) => CODEC_NAME[c] || String(c || '').toUpperCase();
      if (h) out.push([t('pl_inf_pic'), (p > 1500 ? '4K' : p > 1200 ? '1440p' : p > 900 ? '1080p' : p > 650 ? '720p' : p + 'p') + ' · ' + w + '×' + h + (sn.video ? ' · ' + nm(sn.video) : '')]);
      if (sn.audio && sn.audio.length) out.push([t('pl_inf_snd'), [...new Set(sn.audio.map(nm))].join(', ')]);
      const kind = s.live ? t('pl_live') : isHlsUrl(s.url, s.mime) ? 'HLS' : String(sn.container || '').toUpperCase(), sz = Number(o.size) || (s.tgh && s.tgh.size) || 0;
      if (kind || sz) out.push([t('pl_inf_file'), [kind, sz ? (sz >= 1e9 ? (sz / 1073741824).toFixed(1) + ' GB' : Math.round(sz / 1048576) + ' MB') : ''].filter(Boolean).join(' · ')]);
      let ahead = 0;
      try { const c = v.currentTime; for (let i = 0; i < v.buffered.length; i++) if (v.buffered.start(i) <= c + 1 && v.buffered.end(i) > c) ahead = v.buffered.end(i) - c; } catch (e) { ahead = 0; }
      if (ahead > 1) out.push([t('pl_inf_buf'), ahead >= 90 ? t('pl_inf_min', (ahead / 60).toFixed(ahead < 600 ? 1 : 0)) : t('pl_inf_sec', Math.round(ahead))]);
      return out;
    }
    function addElsewhere(body) {
      elsewhereButtons().concat(tgButtons('soft')).forEach((b) => {
        const dl = !!(b.href && b.download);
        const r = el(dl ? 'a' : 'button', 'pl-prow pl-act');
        if (dl) { r.href = b.href; r.download = b.download; } else r.type = 'button';
        r.append(el('span', '', b.label));
        r.addEventListener('click', (e) => { e.stopPropagation(); if (!dl) e.preventDefault(); if (b.act) { closePanel(); b.act(r); } });
        body.append(r);
      });
    }
    function audioTracks() {
      if (s.embed) return [];
      if (s.compat && typeof s.compat.audios !== 'function') return [];
      if (s.compat) return s.compat.audios().map((a, i) => ({label: a.title || a.lang || t('pl_track', i + 1), on: a.on, pick: () => { s.compat.selectAudio(a.id); }}));
      if (s.hls && s.hls.audioTracks && s.hls.audioTracks.length) {
        return s.hls.audioTracks.map((a, i) => ({label: a.name || a.lang || t('pl_track', i + 1), on: s.hls.audioTrack === i, pick: () => { s.hls.audioTrack = i; }}));
      }
      const at = v.audioTracks;
      if (at && at.length) {
        const out = [];
        for (let i = 0; i < at.length; i++) out.push({label: at[i].label || at[i].language || t('pl_track', i + 1), on: !!at[i].enabled, pick: () => { for (let j = 0; j < at.length; j++) at[j].enabled = j === i; }});
        return out;
      }
      return [];
    }
    function setRate(r) {
      try { v.playbackRate = r; } catch (e) { /* refused */ }
      // (an embedded player may refuse the speed: the flash says what is really set)
      const now = s.embed ? Number(v.playbackRate) || 1 : r;
      flash(now === r ? t('pl_speed') + ' ' + r + '×' : t('pl_speed_no', embedName()));
    }
    // V7.0: the AI panel (the AI button opens it directly) and its language window
    PANELS.ai = {title: () => t('pl_ai_title'), draw(body) {
      const look = aiLook(), a = s.aiEng || {};
      const st = el('div', 'pl-aistate pl-ai-' + look);
      const top1 = el('div', 'pl-aitop');
      top1.append(el('span', 'pl-aibadge', t({off: 'pl_ai_state_off', prep: 'pl_ai_state_prep', on: 'pl_ai_state_on', ref: 'pl_ai_state_ref', err: 'pl_ai_state_err'}[look])));
      if (look !== 'off' && s.engOn) top1.append(el('span', 'pl-ailevel', t(a.level === 'refined' || look === 'ref' ? 'pl_ai_refined' : 'pl_ai_draft')));
      top1.append(el('span', 'pl-aipct'));
      const bar = el('div', 'pl-aibar'); bar.append(el('i'));
      const model = el('p', 'pl-pmsg pl-aimodel'), stat = el('p', 'pl-pmsg pl-aistat2');
      model.dir = 'ltr'; stat.dir = 'auto';
      st.append(top1, bar, model, stat);
      // 7.0.1: an error says WHY and what to do (it used to show only "Problem" over "All good")
      const errNow = look === 'err' ? (a.err || (s.aiProg && s.aiProg.err) || null) : null;
      if (errNow) {
        const eb = el('div', 'pl-aierr');
        const et = el('p', 'pl-aierr-t', String(errNow.text || errNow.message || errNow.code || t('pl_ai_state_err')));
        et.dir = 'auto'; eb.append(et);
        const acts = el('div', 'pl-cbtns');
        if (errNow.code === 'nokey') {
          const go = el('button', 'pl-cbtn pl-pri', t('pl_ai_addkey')); go.type = 'button';
          go.addEventListener('click', (e) => { e.stopPropagation(); const k = body.querySelector('.pl-aikeys input'); if (k) { k.scrollIntoView({block: 'center'}); k.focus(); } });
          acts.append(go);
        } else {
          const again = el('button', 'pl-cbtn pl-pri', t('pl_ai_retry')); again.type = 'button';
          again.addEventListener('click', (e) => { e.stopPropagation(); try { const K = G.TNAiKeys; if (K && K.reset) K.reset(); } catch (er) { /* none */ } aiToggle(); setTimeout(() => { if (!aiIsOn()) aiToggle(); }, 60); closePanel(); });
          acts.append(again);
        }
        eb.append(acts); body.append(st, eb);
      } else body.append(st);
      body.append(prow(t('pl_ai_onoff'), aiIsOn(), () => aiToggle(), 'pl-sw'));
      if (S && S.current && S.current(v)) body.append(syncLine());
      const lb = prow(t('pl_ai_lang'), null, () => { s.langKind = 'dst'; openPanel('ailang'); }, 'pl-act pl-ailangb');
      const pair = el('span', 'pl-aipair', t('pl_ai_pair', langName(aiSrc() === 'auto' ? (a.srcLang || (a.lang && a.lang.src) || 'auto') : aiSrc()), langName(aiDst())));
      pair.dir = 'auto'; lb.append(pair); body.append(lb);
      if (s.pre && s.pre.active()) {
        const row2 = el('div', 'pl-cbtns pl-aipre');
        const b1 = el('button', 'pl-cbtn pl-pri', t('pl_ai_playnow')), b2 = el('button', 'pl-cbtn', t('pl_ai_noai'));
        b1.type = 'button'; b2.type = 'button';
        b1.addEventListener('click', (e) => { e.stopPropagation(); closePanel(); if (s.pre) s.pre.go('now'); });
        b2.addEventListener('click', (e) => { e.stopPropagation(); closePanel(); if (s.pre) s.pre.go('noai'); });
        row2.append(b1, b2); body.append(row2);
      }
      body.append(heading(t('pl_ai_preset')));
      const pl = el('div', 'pl-line pl-prowset');
      [['fast', 'pl_ai_fast'], ['balanced', 'pl_ai_bal'], ['best', 'pl_ai_best']].forEach((q) => pl.append(chip(t(q[1]), aiPreset() === q[0], () => {
        aiCfgPut('ai_quality', q[0]);
        const E = ENG();
        if (s.engOn && E && typeof E.setQuality === 'function') { try { E.setQuality(q[0]); } catch (e) { /* the next start takes it */ } }
        redraw();
      })));
      body.append(pl);
      body.append(heading(t('pl_ai_keys')));
      const kb = el('div', 'pl-aikeys'), K = G.TNAiKeys;
      let mounted = false;
      try {
        const mount = K && (typeof K.mountUi === 'function' ? K.mountUi : typeof K.ui === 'function' ? K.ui : null);
        if (mount) { mount.call(K, kb, {t: TN.t, lang: TN.lang(), compact: true}); mounted = true; }
      } catch (e) { mounted = false; }
      if (!mounted) kb.append(el('p', 'pl-pmsg', t('pl_ai_keys_none')));
      body.append(kb);
      body.append(heading(t('pl_ai_log')));
      const lg = el('ul', 'pl-ailog');
      if (!s.aiLog.length) lg.append(el('li', 'pl-ailog0', look === 'err' ? t('pl_ai_log_empty') : t('pl_ai_log_none')));
      s.aiLog.slice(0, 8).forEach((x) => { const li = el('li'); const tm = el('time', '', clock((x.at - (s.playT0 || x.at)) / 1000)); const tx = el('span', '', x.text); tx.dir = 'auto'; li.append(tm, tx); lg.append(li); });
      body.append(lg);
      aiPanelPaint();
    }};
    PANELS.ailang = {title: () => t('pl_ai_lang'), draw(body) {
      const kind = s.langKind === 'src' ? 'src' : 'dst';
      const tabs = el('div', 'pl-line pl-prowset pl-aitabs');
      tabs.append(chip(t('pl_ai_dst'), kind === 'dst', () => { s.langKind = 'dst'; redraw(); }), chip(t('pl_ai_src'), kind === 'src', () => { s.langKind = 'src'; redraw(); }));
      const q = el('input', 'pl-aiq'); q.type = 'search'; q.placeholder = t('pl_ai_search'); q.setAttribute('aria-label', t('pl_ai_search')); q.dir = 'auto';
      q.autocomplete = 'off'; q.spellcheck = false;
      const list = el('div', 'pl-ailist');
      const cur = kind === 'src' ? aiSrc() : aiDst();
      const pick = (c) => { aiSetLang(kind, c); openPanel('ai'); };
      const row = (c) => { const b = prow(langName(c), cur === c, () => pick(c)); if (c !== 'auto') { const tg = el('span', 'pl-tag', c); b.append(tg); } return b; };
      const fill = () => {
        const f = String(q.value || '').trim().toLowerCase();
        list.innerHTML = '';
        const match = (c) => !f || c.indexOf(f) === 0 || langName(c).toLowerCase().indexOf(f) >= 0 || String(ENDO[c] || '').toLowerCase().indexOf(f) >= 0;
        if (kind === 'src' && !f) { const det = s.aiEng.srcLang || (s.aiEng.lang && s.aiEng.lang.src) || ''; const b = row('auto'); if (det) b.append(el('span', 'pl-tag', t('pl_ai_auto_is', langName(det)))); list.append(b); }
        const recent = (TN.get('ai_lang_recent', []) || []).filter((c) => AI_LANGS.indexOf(c) >= 0);
        const freq = AI_FREQ.concat(recent.filter((c) => AI_FREQ.indexOf(c) < 0));
        const fq = freq.filter(match), rest = AI_LANGS.filter((c) => freq.indexOf(c) < 0 && match(c)).sort((x, y) => langName(x).localeCompare(langName(y)));
        if (fq.length) { list.append(heading(t('pl_ai_freq'))); fq.forEach((c) => list.append(row(c))); }
        if (rest.length) { list.append(heading(t('pl_ai_all'))); rest.forEach((c) => list.append(row(c))); }
      };
      q.addEventListener('input', fill);
      q.addEventListener('keydown', (e) => { if (e.key === 'Enter') { const b = list.querySelector('.pl-prow'); if (b) { e.preventDefault(); b.click(); } } });
      fill();
      body.append(tabs, q, list);
    }};
    // ---------- V12: a TV channel. The channel (web/iptv.js, web/tglive.js) names its sources one after the other; this
    // player plays them with its own engines and controls, so a broadcast looks and behaves like everything else here.
    let feed = null, chGen = 0;
    const CH_MIME = {hls: 'application/vnd.apple.mpegurl', dash: 'application/dash+xml', ts: 'video/mp2t'};
    const chCan = () => !!(chan && typeof chan.step === 'function' && chan.step(1));
    const chList = () => { try { return chan && typeof chan.list === 'function' ? chan.list() : null; } catch (e) { return null; } };
    // what the last source left behind, before the next one (or the next channel) takes the picture
    function chClear() {
      s.wdGen = (s.wdGen || 0) + 1; s.linkGen++;
      if (s.stallFlush) s.stallFlush();
      if (s.chEng) { const e = s.chEng; s.chEng = null; try { e.stop(); } catch (er) { /* gone */ } }
      subsUnbind(); dropCompat(); dropEmbed();
      if (s.hls) { try { s.hls.destroy(); } catch (e) { /* gone */ } s.hls = null; }
      try { v.pause(); v.removeAttribute('src'); if (v.srcObject) v.srcObject = null; v.load(); } catch (e) { /* nothing loaded */ }
      setProbe(null);
      s.failed = false; s.started = false; s.prog = 0; s.playT0 = 0; s.compatTried = false; s.atEdge = false; s.pausedAt = 0;
      big.hidden = true; bigTxt.hidden = true;
      if (s.cardKind) hideCard();
    }
    function chOpen(c) {
      const gen = ++chGen, engWas = s.engOn;
      if (feed && feed.stop) { try { feed.stop(); } catch (e) { /* ended */ } }
      feed = null;
      if (engWas) engStop();
      chClear();
      chan = c; s.live = true; s.extra = []; s.found = null; s.natHls = ''; s.webTried = '';
      o.title = c.title || ''; o.sub = c.sub || ''; o.meta = null; o.embed = null;
      root.setAttribute('aria-label', o.title || 'Player');
      tB.textContent = o.title;
      const can = chCan(), list = chList();
      chPrevB.hidden = chNextB.hidden = !can;
      chansB.hidden = !(list && list.items.length > 1);
      drawFav(); chEpg(); draw(); mediaMeta();
      if (c.ready && c.ready.then) c.ready.then(() => { if (alive() && chan === c) chEpg(); }, () => null);
      spin.hidden = false; say(t('pl_loading')); poke();
      const on2 = () => alive() && chGen === gen;
      const ctx = {alive: on2, say: (x) => { if (on2()) say(x); }, mark: (a, b) => { if (on2()) perfMark(a, b); },
        play: (src) => { if (on2()) chPlay(src); }, fail: (x) => { if (on2()) chCard(x || {}); }};
      try { feed = c.start(ctx) || null; } catch (e) { feed = null; chCard({text: t('pl_fail')}); return; }
      if (engWas && !s.engOn) aiLate();               // the AI subtitles go on with the next channel
    }
    async function chPlay(src) {
      const engWas = s.engOn;
      if (engWas) engStop();
      chClear();
      s.chSrc = src; o.headers = src.headers || null; o.embed = null; o.url = src.url || ''; s.pre = null; s.preDone = true;
      spin.hidden = false; poke();
      if (engWas) aiLate();
      if (src.embed) { o.embed = src.embed; openEmbed(); return; }
      const mime = src.mime || CH_MIME[src.kind] || '';
      if (!src.attach) { startLink(src.url, mime, 0); return; }
      // a broadcast the browser cannot open by its address (raw MPEG-TS, Telegram): the app's player when it takes it,
      // else the engine the channel brought
      const gen = ++s.linkGen, still = () => alive() && s.linkGen === gen;
      s.url = src.url || ''; s.mime = mime; s.failed = false; s.compatUrl = s.url;
      if (src.url && src.kind === 'ts') {
        const nat = await nativeSvc();
        if (!still()) return;
        if (nat && nat.caps && nat.caps.containers.indexOf('ts') >= 0) {
          perfMark('engine_pick', 'nshell');
          if (await tryNative(nat, 0)) return;
          if (!still()) return;
        }
      }
      perfMark('engine_pick', src.kind || 'mse');
      s.wdGen = (s.wdGen || 0) + 1;
      let e = null;
      try { e = await src.attach(v, {fail: (x) => { if (still()) fail('media', x || {code: 2}); }, live: still, play: () => { if (still()) play(); }}); } catch (er) { e = null; }
      if (!still()) { if (e) { try { e.stop(); } catch (er) { /* gone */ } } return; }
      if (!e) { fail('media', {code: 4}); return; }
      s.chEng = e;
      if (src.quiet) return;                          // it says itself when there is enough to play
      watch(); play();
    }
    s.cleanup.push(() => {
      chGen++;
      if (feed && feed.stop) { try { feed.stop(); } catch (e) { /* ended */ } } feed = null;
      if (s.chEng) { try { s.chEng.stop(); } catch (e) { /* gone */ } s.chEng = null; }
      clearInterval(chT); clearTimeout(s.digT);
    });
    function chStarted() { if (feed && feed.started) { try { feed.started(); } catch (e) { /* its own notes */ } } say(''); chEpg(); }
    function chFailed(info) {
      const was = !!s.started;
      if (feed && feed.failed) { try { feed.failed(Object.assign({played: was}, info)); return; } catch (e) { /* the card */ } }
      chCard({text: info.text || t('pl_fail')});
    }
    // c = {text, sub, buttons: [{label, act, keep}]}: no source of the channel plays; Retry, then the channel's own ways
    function chCard(c) {
      s.failed = true; s.wdGen = (s.wdGen || 0) + 1; spin.hidden = true; big.hidden = true; bigTxt.hidden = true; say('');
      perfDone('error');
      drawLive();
      const me = chan, bs = [];
      if (c.retry !== false) bs.push({label: t('pl_retry'), pri: true, act: () => chOpen(me)});
      (c.buttons || []).forEach((b) => bs.push(b));
      if (chCan()) bs.push({label: t('pl_ch_next'), pri: c.retry === false, act: () => chStep(1)});
      if (!chansB.hidden) bs.push({label: t('pl_ch_list'), act: () => openPanel('chans'), keep: true});
      showCard({kind: 'error', text: c.text || t('pl_fail'), sub: c.sub || '', buttons: bs});
      poke();
    }
    function chStep(d) {
      const n = chan && typeof chan.step === 'function' ? chan.step(d) : null;
      if (!n) return;
      closePanel(); chOpen(n);
      const l = chList();
      flash((l && l.index >= 0 ? (l.index + 1) + ' · ' : '') + n.title);
    }
    function chFav() {
      const f = chan ? chan.fav : o.fav;
      if (!f) return;
      const was = TN.store.isFav(f.kind, f.id);
      if (was) TN.store.removeFav(f.kind, f.id); else { TN.store.addFav(f.kind, f.id, f.label, f.extra || ''); if (f.img && TN.store.setArt) TN.store.setArt(f.kind, f.id, f.img); }
      if (TN.emit) TN.emit('favs', f);
      drawFav(); flash(t(was ? 'pl_ch_fav_off' : 'pl_ch_fav_on')); poke();
    }
    function drawFav() {
      const f = chan ? chan.fav : o.fav, on2 = !!(f && TN.store && TN.store.isFav && TN.store.isFav(f.kind, f.id));
      favB.hidden = !(f && TN.store && TN.store.isFav);
      setIco(favB, on2 ? 'hearton' : 'heart'); favB.setAttribute('aria-pressed', on2 ? 'true' : 'false');
    }
    // the programme line: what is on now, how much of it has passed, what comes after
    const hm = (ms) => (TN.fmtTime ? TN.fmtTime(ms, {hour: '2-digit', minute: '2-digit'}) : new Date(ms).toTimeString().slice(0, 5));
    const chNow = () => { try { return chan && chan.epg ? chan.epg() : null; } catch (e) { return null; } };
    const chDay = () => { try { return (chan && chan.day && chan.day()) || []; } catch (e) { return []; } };
    function chEpg() {
      if (!chan) return;
      const e = chNow(), n = e && e.now, x = e && e.next;
      tS.textContent = n ? n.title : chan.sub || ''; tS.hidden = !tS.textContent;
      epgEl.innerHTML = ''; epgEl.hidden = !(n || x);
      guideB.hidden = !chDay().length;
      if (n && n.stop > n.start) {
        const l = el('div', 'pl-epgnow'), bar = el('div', 'pl-epgbar'), i = el('i'), a = el('span', '', hm(n.start)), z = el('span', '', hm(n.stop));
        i.style.width = Math.max(0, Math.min(100, (Date.now() - n.start) / (n.stop - n.start) * 100)).toFixed(1) + '%';
        bar.append(i); l.append(a, bar, z); l.dir = 'ltr'; epgEl.append(l);
      }
      if (x) { const l = el('div', 'pl-epgnext'); l.dir = 'auto'; l.append(el('b', '', t('pl_ch_then') + ' '), hm(x.start) + ' · ' + x.title); epgEl.append(l); }
    }
    const chT = setInterval(() => {
      if (!alive() || !s.live) return;
      liveLead(); drawLive();
      if (chan && !doc.hidden && Date.now() - (s.epgAt || 0) > 30000) { s.epgAt = Date.now(); chEpg(); }
    }, 3000);
    // hls.js for a broadcast: a source that does not answer is left quickly, and with the AI subtitles on the picture stays
    // far enough behind for the lines to be ready
    function chHls(Hls) {
      const x = {manifestLoadingMaxRetry: 1, levelLoadingMaxRetry: 4, startPosition: -1, maxLiveSyncPlaybackRate: 1};
      if (aiWanted() && aiKeys()) { x.liveSyncDuration = 10; x.liveMaxLatencyDuration = 45; }
      const own = s.chSrc && s.chSrc.hls;
      return Object.assign(x, typeof own === 'function' ? own(Hls) : own || {});
    }
    // ---- how far behind the broadcast the picture is (a pause, the AI's own distance), and the way back
    function liveEdge() {
      try {
        if (s.compat) return 0;
        if (s.hls && s.hls.liveSyncPosition > 0) return Number(s.hls.liveSyncPosition);
        const r = v.seekable;
        if (r && r.length && isFinite(r.end(r.length - 1))) return Math.max(0, r.end(r.length - 1) - (s.chEng ? 2 : 4));
        return v.buffered.length ? v.buffered.end(v.buffered.length - 1) - 2 : 0;
      } catch (e) { return 0; }
    }
    function drawLive() {
      const native = !!(s.compat && s.pausedAt && Date.now() - s.pausedAt > 15000);      // the app's player says no distance: a long pause does
      const late = s.started && !s.failed && (native || liveEdge() - (v.currentTime || 0) > (s.engOn && !s.atEdge ? 30 : 12));
      liveChip.hidden = !!s.failed;
      if (liveChip.classList.contains('pl-behind') === late) return;
      liveChip.classList.toggle('pl-behind', late);
      liveChip.textContent = t(late ? 'pl_golive' : 'pl_live');
    }
    function goLive(quiet) {
      if (!s.live || s.failed) return;
      if (s.compat) { if (s.pausedAt && chan && s.chSrc) { s.pausedAt = 0; chPlay(s.chSrc); } else if (v.paused) play(); return; }
      const to = liveEdge();
      if (!quiet) { s.atEdge = true; const E = ENG(); if (s.engOn && E && typeof E.backToLive === 'function') { try { E.backToLive(); } catch (e) { /* gone */ } } }
      try { if (s.hls && s.hls.config && !quiet) s.hls.config.liveSyncDuration = 3; } catch (e) { /* frozen */ }
      if (to > (v.currentTime || 0)) { try { v.currentTime = to; } catch (e) { /* not yet */ } }
      if (v.paused && !quiet) play();
      drawLive(); if (!quiet) poke();
    }
    // the AI subtitles of a broadcast need a head start: the picture is held back by what the engine measures (6 to 20 s)
    function liveLead() {
      if (!s.engOn || s.atEdge || !s.hls || !s.started || v.paused) return;
      const lead = Math.max(6, Math.min(20, Math.round(Number(s.aiEng.liveLead) || 10))), h = s.hls;
      let edge = 0;
      try { edge = v.currentTime + Number(h.latency || 0); h.config.liveSyncDuration = lead; h.config.liveMaxLatencyDuration = lead + 25; } catch (e) { return; }
      if (h.latency > 0 && edge - v.currentTime < lead - 1.5) { try { v.currentTime = Math.max(0, edge - lead); } catch (e) { /* not seekable yet */ } }
    }
    on(v, 'pause', () => { if (alive() && s.live) s.pausedAt = Date.now(); });
    on(v, 'play', () => { if (alive() && s.live && s.compat && chan && s.chSrc && s.started && s.pausedAt && Date.now() - s.pausedAt > 60000) { s.pausedAt = 0; chPlay(s.chSrc); } });
    // ---- the keys of a channel: CH+ / CH-, Page Up / Down, a steering wheel's next / previous; on a TV with the controls
    // hidden also Up / Down, OK for the list, and the digits for the number in the list
    function chKey(e) {
      if (!alive() || !chan || e.ctrlKey || e.altKey || e.metaKey) return;
      const a = doc.activeElement;
      if (a && isField(a)) return;
      const eatIt = () => { e.preventDefault(); e.stopImmediatePropagation(); };
      const k = e.key || '', c = e.keyCode;
      let d = k === 'ChannelUp' || k === 'PageUp' || k === 'MediaTrackNext' || c === 427 || c === 33 ? 1 : k === 'ChannelDown' || k === 'PageDown' || k === 'MediaTrackPrevious' || c === 428 || c === 34 ? -1 : 0;
      const bare = panel.hidden && card.hidden;
      if (!d && tv && bare && hidden()) d = k === 'ArrowUp' || c === 38 ? 1 : k === 'ArrowDown' || c === 40 ? -1 : 0;
      if (d && !(!panel.hidden && /^Page/.test(k))) { if (!chCan()) return; eatIt(); if (!e.repeat) chStep(d); return; }
      if (tv && bare && hidden() && (k === 'Enter' || c === 13) && !chansB.hidden && big.hidden) { eatIt(); openPanel('chans'); return; }
      if (/^[0-9]$/.test(k) && panel.hidden && !chansB.hidden) {
        eatIt();
        s.dig = (String(s.dig || '') + k).slice(-4);
        flash(s.dig, 0);
        clearTimeout(s.digT);
        s.digT = setTimeout(() => { const n = Number(s.dig), l = chList(); s.dig = ''; if (!alive() || !l) return; if (n >= 1 && n <= l.items.length) { const c2 = l.pick(n - 1); chOpen(c2); flash(n + ' · ' + c2.title); } else flash('–'); }, 1300);
      }
    }
    PANELS.chans = {title: () => t('pl_ch_list'), draw(body) {
      const l = chList();
      if (!l) return;
      const box = el('div', 'pl-chlist'), q = el('input', 'pl-aiq');
      q.type = 'search'; q.placeholder = t('pl_ch_find'); q.setAttribute('aria-label', t('pl_ch_find')); q.value = s.chQ || '';
      const fill = () => {
        s.chQ = q.value;
        const f = q.value.trim().toLowerCase();
        box.innerHTML = '';
        let idx = l.items.map((x, i) => i).filter((i) => !f || String(l.items[i].name).toLowerCase().indexOf(f) >= 0);
        if (idx.length > 200) { const at = f ? 0 : Math.max(0, idx.indexOf(l.index) - 80); idx = idx.slice(at, at + 200); }      // a long playlist: the part around the open channel, or the first matches
        idx.forEach((i) => {
          const x = l.items[i], b = prow('', i === l.index, () => { if (i === l.index && !s.failed) { closePanel(); return; } const c = l.pick(i); closePanel(); chOpen(c); }, 'pl-ch');
          const im = el('span', 'pl-chlogo');
          if (x.logo) { const g = el('img'); g.loading = 'lazy'; g.alt = ''; g.referrerPolicy = 'no-referrer'; g.src = x.logo; g.addEventListener('error', () => g.remove()); im.append(g); }
          const tx = b.firstChild; tx.append(el('b', '', x.name));
          let now = '';
          try { now = typeof x.now === 'function' ? x.now() : ''; } catch (e) { now = ''; }
          if (now) tx.append(el('small', '', now));
          b.prepend(el('span', 'pl-chno', String(i + 1)), im);
          box.append(b);
        });
      };
      q.addEventListener('input', fill);
      fill();
      if (l.items.length > 20) body.append(q);
      body.append(box);
      const cur2 = box.querySelector('[aria-checked="true"]');
      if (cur2) setTimeout(() => { if (cur2.isConnected) cur2.scrollIntoView({block: 'center'}); }, 0);
    }};
    PANELS.guide = {title: () => t('pl_ch_guide'), draw(body) {
      const rows = chDay(), now = Date.now();
      if (!rows.length) { body.append(el('p', 'pl-pmsg', t('pl_ch_noguide'))); return; }
      let cur3 = null;
      rows.forEach((x) => {
        const on3 = x.start <= now && x.stop > now, r = el('div', 'pl-gd' + (on3 ? ' pl-on' : x.stop <= now ? ' pl-past' : ''));
        r.tabIndex = 0;
        const d = el('div'), h = el('b', '', x.title); h.dir = 'auto'; d.append(h);
        if (x.desc) { const p = el('small', '', x.desc); p.dir = 'auto'; d.append(p); }
        r.append(el('span', 'pl-gdt', hm(x.start)), d);
        body.append(r);
        if (on3) cur3 = r;
      });
      if (cur3) setTimeout(() => { if (cur3.isConnected) { cur3.scrollIntoView({block: 'center'}); cur3.focus({preventScroll: true}); } }, 0);
    }};
    // ---------- V10 U4: the source strip (flag ui_v10; 21 section 9 I6): what plays now, up to three other links (those
    // with a readiness verdict first) and "all links". The film keeps playing while a choice is checked; a dead one
    // stays in its row with the word "not available". A mark is drawn only from links.verdict - none without a verdict
    const V10T = (k) => G.TNV10.text(TN.lang(), k);
    function stripOn() { return !!(v10 && G.TNV10 && G.TNV10.stripPick && !s.live && o.links && typeof o.links.board === 'function' && typeof o.links.jump === 'function'); }
    const stripSig = () => (s.strip || []).map((x) => { const r = o.links.verdict(x.row); return r.state + r.why; }).join('|');
    async function stripGo(x) {
      if (x.now) { closePanel(); return; }
      if (s.switching) return;
      if (s.jumpCtl) s.jumpCtl.abort();
      const ctl = new AbortController();
      s.jumpCtl = ctl; s.jumpRow = x.row;
      redraw();
      let nx = null;
      try { nx = await o.links.jump(x.row, {signal: ctl.signal}); } catch (e) { nx = {bad: 'failed'}; }
      if (!alive() || s.jumpCtl !== ctl) return;
      s.jumpCtl = null; s.jumpRow = null;
      if (!nx || nx.bad) { x.bad = true; if (s.panelKind === 'links') redraw(); return; }
      const at = keepAt({started: s.started, pos: s.pos(), want: wantAt(), zero: s.zeroAsk});
      closePanel();
      s.afterSwitch = null;
      switchLink('', at, {nx});
    }
    s.cleanup.push(() => { clearInterval(s.stripT); if (s.jumpCtl) { const c = s.jumpCtl; s.jumpCtl = null; c.abort(); } });
    PANELS.links = {title: () => V10T('sp_title'), draw(body) {
      const V = G.TNV10;
      if (!s.strip) s.strip = V.stripPick(o.links.board());
      s.strip.forEach((x) => {
        const b = prow('', x.now, () => stripGo(x), 'pl-src');
        const busy = !!s.jumpCtl && x.row === s.jumpRow, st = busy ? {state: 'preparing'} : x.bad ? {state: 'dead'} : o.links.verdict(x.row);
        b.firstChild.dir = root.dir;
        b.firstChild.innerHTML = V.stripRow(x, st, TN.lang());
        if (busy) b.setAttribute('aria-busy', 'true');
        body.append(b);
      });
      if (o.back) body.append(prow(V10T('sp_all'), null, () => { const b = o.back; leave(() => b()); }, 'pl-act pl-srcall'));
      clearInterval(s.stripT);
      let was = stripSig();
      s.stripT = setInterval(() => { if (!alive() || s.panelKind !== 'links') { clearInterval(s.stripT); return; } const now = stripSig(); if (now !== was) { was = now; redraw(); } }, 1000);
    }};
    function redraw() {
      const P = PANELS[s.panelKind];
      if (!P || panel.hidden) return;
      const body = panel.querySelector('.pl-pbody');
      const foc = body && body.contains(doc.activeElement) ? focusables(body).indexOf(doc.activeElement) : -1;
      const sc = body ? body.scrollTop : 0;
      body.innerHTML = '';
      P.draw(body);
      body.scrollTop = sc;
      if (foc >= 0) { const list = focusables(body); const f = list[Math.min(foc, list.length - 1)]; if (f) f.focus({preventScroll: true}); }
    }
    function openPanel(kind) {
      const P = PANELS[kind];
      if (!P) return;
      hideCard();
      s.panelKind = kind; s.strip = null;
      panel.classList.toggle('pl-strip', kind === 'links');
      panel.innerHTML = '';
      const head = el('div', 'pl-phead'), h = el('h3', '', P.title());
      const x = btn('pl-pclose', 'back', t('pl_close'), () => closePanel());
      head.append(x, h);
      const body = el('div', 'pl-pbody');
      panel.append(head, body);
      panel.setAttribute('aria-label', P.title());
      panel.hidden = false;
      P.draw(body);
      const f = body.querySelector('[aria-checked="true"]') || focusables(body)[0] || x;
      if (f) f.focus({preventScroll: true});
      poke();
    }
    function closePanel() {
      if (panel.hidden) return;
      const kind = s.panelKind;
      panel.hidden = true; panel.innerHTML = ''; s.panelKind = '';
      if (s.jumpCtl) { const c = s.jumpCtl; s.jumpCtl = null; s.jumpRow = null; c.abort(); }      // V10 U4: closing the strip cancels a choice still being checked
      const back = {chans: chansB, guide: guideB, links: otherB, subs: subsB, subset: subsB, audio: audioB, gear: gearB, ai: aiB, ailang: aiB}[kind];
      if (back && !hidden()) back.focus({preventScroll: true}); else root.focus({preventScroll: true});
      poke();
    }
    function togglePanel(kind) { if (!panel.hidden && (s.panelKind === kind || (kind === 'subs' && s.panelKind === 'subset') || (kind === 'ai' && s.panelKind === 'ailang'))) closePanel(); else openPanel(kind); }
    s.panelOpen = () => !panel.hidden; s.closePanel = closePanel;
    panel.addEventListener('click', (e) => e.stopPropagation());

    // ---------- keys and focus
    const visible = (e) => !!(e.offsetWidth || e.offsetHeight) && !e.disabled;
    const focusables = (scope) => Array.prototype.filter.call(scope.querySelectorAll('button,a[href],input:not([type=hidden]):not([hidden]),select,[tabindex="0"]'), visible);
    function moveIn(list, d) { const i = list.indexOf(doc.activeElement); const n = list[Math.max(0, Math.min(list.length - 1, (i < 0 ? 0 : i + d)))]; if (n) { n.focus({preventScroll: true}); if (n.scrollIntoView) n.scrollIntoView({block: 'nearest'}); } }
    // the panel: Up / Down by rows, Left / Right inside a row of chips
    function panelMove(dir) {
      const a = doc.activeElement, all = focusables(panel);
      if (!all.length) return;
      if (!panel.contains(a)) { all[0].focus(); return; }
      const rowOf = (e) => e.closest('.pl-prowset,.subs-set-line,.pl-phead,.pl-aikey-in') || e;
      if (dir === 'Left' || dir === 'Right') {
        if (a.tagName === 'SELECT' && tv) {             // a remote: Left / Right choose the value, Up / Down only move
          const n = a.options.length, i = a.selectedIndex + ((dir === 'Right') !== (getComputedStyle(a).direction === 'rtl') ? 1 : -1);
          if (i >= 0 && i < n) { a.selectedIndex = i; a.dispatchEvent(new Event('input', {bubbles: true})); a.dispatchEvent(new Event('change', {bubbles: true})); }
          return;
        }
        if ((a.tagName === 'INPUT' && a.type !== 'checkbox' && !(tv && isField(a) && !a.value)) || a.tagName === 'SELECT') return false;
        const mates = all.filter((e) => rowOf(e) === rowOf(a));
        if (mates.length < 2) return;
        const rtlRow = getComputedStyle(rowOf(a)).direction === 'rtl';
        moveIn(mates, (dir === 'Right') !== rtlRow ? 1 : -1);
        return;
      }
      if (a.tagName === 'SELECT' && !tv) return false;
      const rows = [];
      all.forEach((e) => { const r = rowOf(e); if (!rows.some((x) => x.r === r)) rows.push({r, first: e}); });
      // a row that cannot take the focus (a closed section) is passed over
      const d = dir === 'Down' ? 1 : -1;
      for (let i = rows.findIndex((x) => x.r === rowOf(a)) + d; i >= 0 && i < rows.length; i += d) {
        const n = rows[i].first;
        n.focus({preventScroll: true});
        if (doc.activeElement === n) { n.scrollIntoView({block: 'nearest'}); return; }
      }
      const b = panel.querySelector('.pl-pbody');          // text past the last row
      if (b) b.scrollTop += d * b.clientHeight * 0.6;
    }
    // the controls: top bar / seek bar / button row
    function chromeMove(dir) {
      const a = doc.activeElement;
      if (!pre.hidden && a && pre.contains(a)) { moveIn(focusables(pre), dir === 'Down' || (dir !== 'Up' && (dir === 'Right') !== (getComputedStyle(pre).direction === 'rtl')) ? 1 : -1); return; }
      if (!card.hidden) { const list = focusables(card), bs = card.querySelector('.pl-cbtns'), rtl = !!bs && getComputedStyle(bs).direction === 'rtl'; moveIn(list, dir === 'Down' || (dir !== 'Up' && (dir === 'Right') !== rtl) ? 1 : -1); return; }
      // 6.5.1: the button row by what is seen: on a phone transport is one line and the tools the next, left to right
      const rowLines = () => {
        const l = focusables(row).map((e) => ({e, r: e.getBoundingClientRect()}));
        if (!l.length || !l.some((x) => x.r.width || x.r.height)) return [l.map((x) => x.e)];
        const lines = [];
        l.sort((a, b) => a.r.top - b.r.top).forEach((x) => { const ln = lines.find((y) => Math.abs(y.top - x.r.top) < x.r.height / 2); if (ln) ln.items.push(x); else lines.push({top: x.r.top, items: [x]}); });
        return lines.map((y) => y.items.sort((a, b) => a.r.left - b.r.left).map((x) => x.e));
      };
      const levels = [focusables(top), seekRow.hidden ? [] : [seek], ...rowLines()].filter((l) => l.length);
      let li = levels.findIndex((l) => l.includes(a));
      if (li < 0) { (levels.some((l) => l.includes(playB)) ? playB : (levels[levels.length - 1][0] || root)).focus({preventScroll: true}); return; }
      if (dir === 'Left' || dir === 'Right') { moveIn(levels[li], dir === 'Right' ? 1 : -1); return; }
      li = Math.max(0, Math.min(levels.length - 1, li + (dir === 'Down' ? 1 : -1)));
      const l = levels[li];
      if (!l.includes(a)) (l.includes(playB) ? playB : l[0]).focus({preventScroll: true});
    }
    const isField = (a) => (a.tagName === 'INPUT' && !/^(checkbox|radio|range|file|button|submit)$/.test(a.type)) || a.tagName === 'TEXTAREA';
    function onKey(e) {
      if (!alive()) return;
      // 11.6.0: the sleep watch hears every key (its own document listener never did: this window listener stops them);
      // while its "are you awake?" question is up, the key answers it and does nothing else
      try { if (s.sleep && typeof s.sleep.input === 'function' && s.sleep.input(e)) { e.stopImmediatePropagation(); return; } } catch (er) { /* the watch is optional */ }
      const a = doc.activeElement, tag = a && a.tagName;
      if (a && a.closest && a.closest('.osk')) return;      // our keyboard inside the player: app.js moves in it, Back closes it
      const typing = !!a && root.contains(a) && ((tag === 'INPUT' && !/^(checkbox|radio|range|file|button|submit)$/.test(a.type)) || tag === 'TEXTAREA');
      if (a && !root.contains(a) && a !== doc.body && (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT')) return;   // some other field of the page
      const inPanel = !panel.hidden;
      // 11.5.2: a button that sits straight in the overlay (Skip intro, the AI chip's Retry / x) is a control too: OK presses it
      const ctl = !!a && a !== root && (top.contains(a) || row.contains(a) || a === big || (a.tagName === 'BUTTON' && root.contains(a) && !panel.contains(a) && !card.contains(a) && !pre.contains(a)));
      const inPre = !pre.hidden && !!a && pre.contains(a);          // 11.5.2: the AI pre-roll card moves like the card
      const act = keyAction(e, {tv, typing, panel: inPanel, ctl, seek: a === seek, card: (!card.hidden && card.contains(a)) || inPre});
      if (s.cardKind === 'error' && s.errTick && act !== 'back') { clearInterval(s.errTick); s.errTick = 0; }   // 11.5.2: any key stops the move to the next link
      const enter = e.key === 'Enter' || e.key === ' ' || e.keyCode === 13 || e.keyCode === 32;
      // 11.19.0 (owner): while the "next episode" popup is up, OK is its button without moving to it first, wherever the focus
      // went meanwhile (the picture, a control that hid). Not over an open menu, nor on a control the viewer moved to
      if ((s.cardKind === 'next' || s.cardKind === 'count') && !card.hidden && !inPanel && !inPre && !typing && !card.contains(a) && (!ctl || hidden()) && (e.key === 'Enter' || e.keyCode === 13)) {
        e.preventDefault(); e.stopImmediatePropagation();
        if (!e.repeat) goNext();
        return;
      }
      // any key ends the next-episode countdown (Enter on its button still plays)
      if (s.cardKind === 'count' && !(enter && card.contains(a)) && act !== 'back') { s.nextOff = true; clearInterval(s.countT); endCard(); e.preventDefault(); e.stopImmediatePropagation(); return; }
      const wasHidden = hidden();
      // V10 INPUT: Up / Down leave a one-line field of a menu (a remote has no Tab); sideways only when it is empty
      const ud = typing && inPanel && tag === 'INPUT' && !e.ctrlKey && !e.altKey && !e.metaKey ? {ArrowUp: 'Up', ArrowDown: 'Down'}[e.key] || (tv && !a.value ? {ArrowLeft: 'Left', ArrowRight: 'Right'}[e.key] : '') : '';
      if (ud) { e.stopImmediatePropagation(); if (panelMove(ud) !== false) e.preventDefault(); return; }
      if (!act) {
        // keys the player leaves to the focused control still must not reach the page under the overlay
        if (e.key !== 'Tab' && !e.ctrlKey && !e.metaKey && !e.altKey) e.stopImmediatePropagation(); else if (e.key === 'Tab') trapTab(e);
        if (e.key === 'Enter' || e.key === ' ') poke();
        return;
      }
      e.stopImmediatePropagation();
      if (act === 'back') {
        e.preventDefault();
        if (G.BN_OSK && G.BN_OSK.back && G.BN_OSK.back()) return;
        if (inPanel) { if (s.panelKind === 'subset') openPanel('subs'); else if (s.panelKind === 'ailang') openPanel('ai'); else closePanel(); return; }
        if (s.cardKind === 'switch') { cancelSwitch(); return; }      // 6.7.4: Back stops the move to the next link
        if (s.cardKind && s.cardKind !== 'error' && s.cardKind !== 'end') { hideCard(); return; }
        if (tv && !wasHidden && !v.paused && !s.failed && s.cardKind !== 'end') { root.focus({preventScroll: true}); root.classList.add('pl-idle'); return; }
        leave();
        return;
      }
      if (/^panel/.test(act)) { if (panelMove(act.slice(5)) !== false) e.preventDefault(); return; }
      e.preventDefault();
      if (/^focus/.test(act)) { if (wasHidden) { poke(); return; } chromeMove(act.slice(5)); poke(); return; }
      switch (act) {
        case 'toggle': if (!big.hidden) big.click(); else toggle(); break;
        case 'play': play(); break;
        case 'pause': v.pause(); break;
        case 'stop': leave(); return;
        case 'rew': nudge(-1); break;
        case 'fwd': nudge(1); break;
        case 'next': if (s.nextReq) goNext(); break;
        case 'prev': seekTo(0, true); break;
        case 'volUp': setVol(v.volume + 0.05); break;
        case 'volDown': setVol(v.volume - 0.05); break;
        case 'mute': setMuted(!v.muted); break;
        case 'fullscreen': if (canFull) fullscreen(); break;
        case 'pip': if ((canPip && !engineOn()) || natPip()) pip(); break;
        case 'subsToggle': subsToggle(); break;
        case 'subsPanel': togglePanel('subs'); break;
        case 'audioPanel': togglePanel('audio'); break;
        case 'aiToggle': aiToggle(); break;
        case 'slower': setRate(stepSpeed(v.playbackRate, -1, s.embed ? s.embed.rates() : null)); break;
        case 'faster': setRate(stepSpeed(v.playbackRate, 1, s.embed ? s.embed.rates() : null)); break;
        case 'subEarlier': nudgeSub(-0.1); break;
        case 'subLater': nudgeSub(0.1); break;
        case 'jumpEnd': seekTo(total() - 5, true); break;
        case 'show': if (tv && wasHidden && (e.key === 'ArrowUp' || e.key === 'Up' || e.keyCode === 38) && !s.failed && card.hidden && stripOn()) { openPanel('links'); break; }      // V10 U4: Up = the source strip
          poke(); if (wasHidden || a === root || a === doc.body) (seekRow.hidden ? playB : seek).focus({preventScroll: true}); break;
        default: if (/^jump\d$/.test(act) && total()) seekTo(total() * Number(act.slice(4)) / 10, true);
      }
      poke();
    }
    function trapTab(e) {                               // Tab stays inside the overlay
      const scope = !panel.hidden ? panel : !card.hidden ? card : root;
      const list = focusables(scope).filter((x) => !hidden() || !(top.contains(x) || bottom.contains(x)));
      if (!list.length) { e.preventDefault(); return; }
      const i = list.indexOf(doc.activeElement);
      if (e.shiftKey && i <= 0) { e.preventDefault(); list[list.length - 1].focus(); } else if (!e.shiftKey && (i < 0 || i === list.length - 1)) { e.preventDefault(); list[0].focus(); }
      poke();
    }
    on(G, 'keydown', chKey, true);
    on(G, 'keydown', onKey, true);
    // the keyup / keypress of the same keys must not reach the page's own handlers either
    const eat = (e) => { if (alive()) e.stopImmediatePropagation(); };
    on(G, 'keyup', eat, true); on(G, 'keypress', eat, true);
    // focus never falls through to the page under the overlay
    on(doc, 'focusin', (e) => { if (alive() && e.target && e.target !== doc.body && !root.contains(e.target)) root.focus({preventScroll: true}); });

    // ---------- go
    say(t('pl_loading'));
    poke();
    drawFav();
    if (chan) chOpen(chan);
    else if (o.wait && !o.embed && !o.tg) waitLink();
    else if (o.embed) openEmbed();
    else if (o.tg) openTg();
    else if (o.url) startLink(o.url, o.mime || '', at0);
    else fail('open');
    return {video: v, close: () => { if (session === s) end(false); }};
  }

  TN.registerProvider('player', Object.assign({kinds: ['service'], label: 'Player', open, close: () => end(false), resumeOf, saveResume, watched,
    playing: () => !!session}, pure));
})(typeof self !== 'undefined' ? self : globalThis);
