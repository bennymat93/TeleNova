'use strict';
// 6.7.5 (P1): the app shells' own player behind the page (service `nativeplay`, self.TNNPlay). INERT until an app
// ships the bridge: without `TeleNovaNative.player` (or with v < 1) supported() is false and nothing here runs, so the
// web version and the apps can be released in either order. Clear streams only: the bridge gets an address (or a
// Telegram stream key) and plays it with the platform's decoder (Android Media3, iOS / Mac VLCKit); nothing protected
// is ever handed over, and the OfficialPlayer overlay of the shells is a different thing that this file never touches.
//
// The bridge (design 6.7.5, part C):
//   TeleNovaNative.player = {v: 1,
//     caps() -> Promise<{v: 1, engine: 'media3' | 'vlc', containers: [...], video: [...], audio: [...], tg: bool, pip: bool}>,
//     open({url, at, live, mime, headers, title, langs, tg: {key, size, mime, name} | null}) -> Promise<{id} | {error}>,
//       V7.0: also paused: bool (caps v: 2 opens without playing; v: 1 bridges get a 'pause' right after the open),
//     cmd(id, name, value) -> Promise      name: play | pause | seek | rate | volume | mute | audio | sub | close | fit (12.0: 'cover' | 'contain')}
//   window 'tn-nplayer' events, detail = {id, ev, ...}   (every time is in SECONDS)
//     ready {dur, w, h, tracks: [{id, type: 'audio' | 'sub', lang, title, on}], pics (11.6.0: true = 'cues' carries pics),
//            engine ('media3' | 'vlc'), plan (11.14.11: the forward buffer, 'mid 120s/113MB')}, firstframe {ms},
//     time {pos, buffered, playing, buf (11.14.11: waits for data now), kbps (the picture's rate, 0 = unknown), net (the line, kbit/s)},
//     state {state: 'buffering' | 'playing' | 'paused' | 'seeked'}, cues {lines: [text], pics (11.6.0: the picture cues now)}, ended, error {code, detail},
//     engine {engine: 'vlc'} (the same item moved to libVLC)
//   11.14.11 (owner 23/12): ONE subtitle renderer. The page draws (here: its own subtitle / the AI, in the viewer's style and
//   place; the app's text lines when the page has none); the moment a subtitle of the page is on, the app's own track is
//   switched off (a picture track drawn by Media3's SubtitleView, libVLC's own drawing) - never both. The spinner follows
//   the app player's real state (time.buf every 500 ms, not only its events).
//
// attach(v, url, opts) returns the same handle shape as compat.attach (engine: 'nshell'): it patches the same <video>
// properties and fires the same events on it, so the player's toolbar, resume store and subtitles do not know the
// difference. Text cues (the native ones and every external subtitle on v.textTracks) are drawn by the page; the
// native view sits under a transparent WebView (html.nplay, rules in player.css).
//   self.TNNPlay = {supported, caps, attach, takes, tgInfo(key), tgRead(key, start, end, how)}
//     tgRead how {b64: true} -> a base64 string (at most 1 MiB a call; iOS / Mac), {push: url} -> true after the bytes
//     were sent to the shell's own loopback server (Android; 127.0.0.1 / localhost only)
(function (G) {
  const PROPS = ['currentTime', 'duration', 'paused', 'ended', 'seeking', 'readyState', 'videoWidth', 'videoHeight', 'error', 'buffered',
    'volume', 'muted', 'playbackRate', 'play', 'pause'];
  const MAX_B64 = 1048576;
  const bridge = () => {
    try {
      const n = G.TeleNovaNative, p = n && n.player;
      return p && Number(p.v) >= 1 && typeof p.open === 'function' && typeof p.cmd === 'function' ? p : null;
    } catch (e) { return null; }
  };
  const supported = () => !!bridge();
  const list = (x) => (Array.isArray(x) ? x.map((s) => String(s).toLowerCase()).filter(Boolean) : []);
  let capsP = null;
  // what the app's player takes; null without a bridge or when it did not answer (asked once)
  function caps() {
    const p = bridge();
    if (!p || typeof p.caps !== 'function') return Promise.resolve(null);
    if (!capsP) {
      capsP = Promise.resolve().then(() => p.caps()).then((c) => (c && Number(c.v) >= 1
        ? {v: 1, engine: String(c.engine || ''), containers: list(c.containers), video: list(c.video), audio: list(c.audio), tg: !!c.tg, pip: !!c.pip} : null),
      () => null);
      capsP.then((c) => { if (!c) capsP = null; });
    }
    return capsP;
  }
  // does the app's player take this container? (pure; caps as caps() gives them)
  const takes = (c, container) => !!(c && container && c.containers.indexOf(String(container).toLowerCase()) >= 0);

  // the two helpers of compat.js (the same text rules), used when that module is not loaded
  const C = () => G.TNCompat || null;
  function activeCues(tracks, t) {
    const c = C();
    if (c && c.activeCues) return c.activeCues(tracks, t);
    const out = [];
    for (const tr of tracks || []) {
      if (!tr || tr.mode !== 'showing' || !tr.cues) continue;
      for (let i = 0; i < tr.cues.length; i++) { const q = tr.cues[i]; if (q && q.startTime <= t && t < q.endTime) out.push(String(q.text || '')); }
    }
    return out;
  }
  const esc = (x) => String(x).replace(/[&<>"]/g, (ch) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[ch]));
  function cueHtml(text) {
    const c = C();
    if (c && c.cueHtml) return c.cueHtml(text);
    return esc(String(text || '').replace(/\r/g, '')).replace(/&lt;(\/?)([ibu])&gt;/gi, '<$1$2>').replace(/&lt;\/?[a-z][^&]*?&gt;/gi, '').replace(/\n/g, '<br>');
  }
  const fail = (code, message) => { const e = new Error(message || code); e.code = code; return e; };
  const num = (x, d) => { const n = Number(x); return isFinite(n) ? n : d; };

  async function attach(v, url, opts) {
    opts = opts || {};
    const p = bridge();
    if (!p) throw fail('unsupported');
    const tg = opts.tg && opts.tg.key ? {key: String(opts.tg.key), size: num(opts.tg.size, 0), mime: String(opts.tg.mime || ''), name: String(opts.tg.name || '')} : null;
    const st = {t: Math.max(0, num(opts.at, 0)), dur: NaN, paused: true, ended: false, vol: num(v.volume, 1), muted: !!v.muted, rate: 1, ready: 0, seeking: false,
      err: null, w: 0, h: 0, buf: 0, dead: false, tracks: [], lines: [], id: null, shown: false, cueN: 0, picsKnown: false, seekT: 0,
      waiting: false, engine: '', kbps: 0, net: 0, plan: '', natOff: 0, picsNow: 0, offSent: false};
    const doc = v.ownerDocument || G.document;
    const fire = (name) => { if (!st.dead) { try { v.dispatchEvent(new Event(name)); } catch (e) { /* closed */ } } };
    const cmd = (name, value) => {
      if (st.dead || st.id == null) return Promise.resolve();
      try { return Promise.resolve(p.cmd(st.id, name, value)).catch(() => {}); } catch (e) { return Promise.resolve(); }
    };
    // the cue layer: the native text lines and the external subtitles of the page, one place, above the native view
    // 11.14.11: its own class (np-cues, player.css): the subtitle place the viewer chose (--sub-pos), not the engine's
    // fixed lift (cp-cues), and the viewer's size / colour / box (subs.js cueCss) - before, a fixed black box
    let cues = null;
    try {
      cues = doc.createElement('div');
      cues.className = 'np-cues';
      cues.setAttribute('aria-live', 'off');
      cues.style.cssText = 'position:absolute;left:4%;right:4%;text-align:center;pointer-events:none;font-size:clamp(16px,2.6vw,40px);' +
        'line-height:1.35;color:#fff;text-shadow:0 0 4px #000,0 0 4px #000,0 2px 6px #000;white-space:pre-wrap;z-index:1';
      if (v.parentNode) v.parentNode.insertBefore(cues, v.nextSibling);
    } catch (e) { cues = null; }
    const host = () => { try { return v.parentNode && v.parentNode.classList ? v.parentNode : null; } catch (e) { return null; } };
    // a subtitle of the page is on (subs.js / the AI: a track in 'showing' mode), whether or not a line is due now
    const pageOn = () => { try { return Array.prototype.some.call(v.textTracks || [], (tr) => !!tr && tr.mode === 'showing'); } catch (e) { return false; } };
    function nativeOff() {
      // the app's own track off once per choice (Media3's picture subtitles / libVLC draw by themselves, under the page)
      // 24/12 (owner: duplicates): also when its list does not say a track is on but it is drawing one (lines or pictures
      // came: a track it chose by itself - Media3's preferred language, a forced / default flag - that the list of an older
      // app never marked, or a list that came late); once per choice, never on every tick
      const listed = st.tracks.some((x) => String(x.type) === 'sub' && x.on);
      if (!listed && !((st.lines.length || st.picsNow > 0) && !st.offSent)) return;
      for (const x of st.tracks) if (String(x.type) === 'sub') x.on = false;
      st.natOff++; st.lines = []; st.picsNow = 0; st.offSent = true;
      cmd('sub', -1);
    }
    // 11.17.0 (owner: the subtitles are not in time): the app says where the film is twice a second (iPhone, Mac) or four times
    // (Android), and a line was drawn only then - up to half a second late. Between two words the clock runs on by itself
    // (only for the lines; currentTime stays the app's word)
    const clk = {t: 0, at: 0, on: false};
    const nowMs = () => (G.performance && G.performance.now ? G.performance.now() : Date.now());
    const running = () => !st.paused && !st.seeking && !st.waiting && !st.ended && st.shown;
    function cueTime() {
      if (!clk.on || !running()) return st.t;
      return clk.t + Math.min(2, Math.max(0, (nowMs() - clk.at) / 1000)) * (st.rate || 1);
    }
    function clockSet() {                              // a new word of the app: small jitter is smoothed, a real jump taken
      const was = cueTime(), ok = clk.on && running(), off = st.t - was;
      clk.t = ok && Math.abs(off) < 0.6 ? was + off * 0.35 : st.t;
      clk.at = nowMs(); clk.on = running();
    }
    function drawCues() {
      if (!cues) return;
      const mine = pageOn();
      if (mine) nativeOff();
      let page = [];
      try { page = activeCues(Array.prototype.slice.call(v.textTracks || []), cueTime()); } catch (e) { page = []; }
      // the player's burned-in-subtitle mask (player.js subPosApply, html .pl-masked) draws the page's lines itself
      const h0 = host();
      if (h0 && h0.classList.contains('pl-masked')) page = [];
      const html = (mine ? page : st.lines).map(cueHtml).join('<br>');
      let css = null;
      try { const S = G.TNSubs; css = S && typeof S.cueCss === 'function' ? S.cueCss() : null; } catch (e) { css = null; }
      const look = css ? 'font-size:' + css.size + ';color:' + css.color + ';background:' + css.bg : 'background:rgba(0,0,0,.45)';
      const key = html + '|' + look;
      if (cues._html === key) return;
      cues._html = key;
      const heb = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFC]/.test(html);      // 11.17.0: as subs.js cueDir
      cues.innerHTML = html ? '<span dir="' + (heb ? 'rtl' : 'auto') + '" style="' + look + ';padding:.08em .4em;border-radius:.2em;box-decoration-break:clone;-webkit-box-decoration-break:clone">' + html + '</span>' : '';
      try { G.dispatchEvent(new Event('tn-np-cue')); } catch (e) { /* the shell's own timer (bridge.js) */ }
    }
    const cueTm = G.setInterval ? G.setInterval(() => { if (!st.dead && clk.on && running()) drawCues(); }, 100) : 0;
    // 11.14.11: the spinner follows the app player's real state. 'waiting' once when it starts to wait, and the end of the
    // wait once ('playing' while it plays, 'canplay' while held) - from its events, and from every 'time' tick (buf), so an
    // event that never came (a play() of a player that was already ready, libVLC's refill) cannot leave the spinner up
    function waitOn() { if (st.waiting) return; st.waiting = true; fire('waiting'); }
    function waitOff() {
      if (!st.waiting) return;
      st.waiting = false;
      if (st.paused) fire('canplay'); else { st.ended = false; fire('playing'); }
    }
    function onEv(e) {
      const d = e && e.detail;
      if (st.dead || !d || st.id == null || d.id !== st.id) return;
      if (d.ev === 'ready') {
        const dur = num(d.dur, NaN);
        st.dur = opts.live ? Infinity : (dur > 0 ? dur : NaN);
        st.w = num(d.w, 0); st.h = num(d.h, 0);
        st.tracks = Array.isArray(d.tracks) ? d.tracks.filter((x) => x && x.id != null) : [];
        if (d.pics === true) st.picsKnown = true;        // 11.6.0: its 'cues' report picture subtitles too (cueSeen)
        if (d.engine) st.engine = String(d.engine).slice(0, 12);
        if (d.plan) st.plan = String(d.plan).slice(0, 24);
        // 24/12: the Android app now sends 'ready' as soon as the tracks are known and again when the picture's size or the
        // duration becomes known; only the first one and a changed track list (a late track) are fresh metadata - the
        // page's metadata handler puts a Telegram part back to its start place (player.js seqOf), never mid-film
        const trKey = st.tracks.map((x) => [x.type, x.id, x.lang, x.title].join('\u0001')).join('\u0002');
        const fresh = st.ready < 1 || trKey !== st.trKey;
        st.trKey = trKey;
        if (st.ready < 1) st.ready = 1;
        fire('durationchange');
        if (fresh) fire('loadedmetadata');
      } else if (d.ev === 'firstframe') {
        st.ready = 4; st.shown = true;
        fire('loadeddata'); fire('canplay');
        if (!st.paused) { fire('play'); fire('playing'); }
      } else if (d.ev === 'time') {
        const pos = num(d.pos, st.t);
        if (!st.seeking) st.t = Math.max(0, pos);
        st.buf = Math.max(0, num(d.buffered, st.buf));
        if (d.kbps != null) st.kbps = Math.max(0, num(d.kbps, 0));
        if (d.net != null) st.net = Math.max(0, num(d.net, 0));
        if (typeof d.playing === 'boolean' && d.playing === st.paused) {
          st.paused = !d.playing;
          if (d.playing) { st.ended = false; fire('play'); if (st.shown && !st.waiting) fire('playing'); } else fire('pause');
        }
        // 11.14.11: buf - the player's own word, every tick (older apps do not send it: their events alone, as before)
        if (d.buf === true && !st.paused && st.shown && !st.seeking) waitOn();
        else if (d.buf === false) waitOff();
        clockSet(); drawCues(); fire('timeupdate'); fire('progress');
      } else if (d.ev === 'state') {
        const s = String(d.state || '');
        if (s !== 'playing') clk.on = false;
        if (s === 'buffering') { st.waiting = false; waitOn(); }
        else if (s === 'playing') { st.waiting = false; if (st.paused) { st.paused = false; fire('play'); } st.ended = false; fire('playing'); }
        // 10.0.2 QA: 'paused' also ends a seek / a wait made while paused (the picture is there): without 'canplay' the
        // page's spinner stayed over a paused picture until Play
        else if (s === 'paused') { st.waiting = false; if (!st.paused) { st.paused = true; fire('pause'); } fire('canplay'); }
        else if (s === 'seeked') {
          G.clearTimeout(st.seekT); st.seekT = 0; st.seeking = false; fire('seeked');   // 11.7.0: its timer ends with it
          // 11.14.11: a jump inside what is already loaded, while held: the player stays ready and says nothing more
          if (st.paused && !st.waiting && st.ready >= 3) fire('canplay');
        }
      } else if (d.ev === 'cues') {
        st.lines = Array.isArray(d.lines) ? d.lines.map((x) => String(x == null ? '' : x)).filter(Boolean).slice(0, 4) : [];
        // 11.6.0: the lines the chosen track showed (cueSeen): text, or pictures (PGS / VobSub, drawn by the app; a bridge
        // that reports them sends `pics`, a count) - the player's check that a track of the file is not empty
        if (d.pics != null) { st.picsKnown = true; st.picsNow = Math.max(0, num(d.pics, 0)); }
        if (st.lines.length || num(d.pics, 0) > 0) st.cueN++;
        drawCues();
      } else if (d.ev === 'engine') {
        st.engine = String(d.engine || '').slice(0, 12);
      } else if (d.ev === 'ended') {
        st.ended = true; st.paused = true; st.waiting = false; fire('pause'); fire('ended');
      } else if (d.ev === 'error') {
        if (st.err) return;
        // code 4 (the source is not supported here): the player falls through to the built-in engine, then the card
        st.err = {code: 4, message: 'native ' + String(d.code == null ? '' : d.code).slice(0, 24) + ' ' + String(d.detail || '').replace(/[a-z][a-z0-9+.-]*:\/\/\S+/gi, '').slice(0, 80)};
        fire('error');
      }
    }
    G.addEventListener('tn-nplayer', onEv);

    const saved = {};
    const def = (name, d) => { saved[name] = Object.getOwnPropertyDescriptor(v, name); Object.defineProperty(v, name, Object.assign({configurable: true, enumerable: true}, d)); };
    let oldVis = '', patched = false, html = null;
    function detach() {
      if (st.dead) return;
      const id = st.id;
      st.dead = true;
      G.clearTimeout(st.seekT);                        // 11.7.0
      if (cueTm) G.clearInterval(cueTm);
      G.removeEventListener('tn-nplayer', onEv);
      if (id != null) { try { const q = p.cmd(id, 'close'); if (q && q.catch) q.catch(() => {}); } catch (e) { /* gone */ } }
      if (patched) {
        for (const name of PROPS) {
          if (!(name in saved)) continue;
          try { if (saved[name]) Object.defineProperty(v, name, saved[name]); else delete v[name]; } catch (e) { /* the element is going away */ }
        }
        try { v.style.visibility = oldVis; } catch (e) { /* gone */ }
      }
      if (html) { try { html.classList.remove('nplay'); } catch (e) { /* no page */ } }
      if (cues) { try { cues.remove(); } catch (e) { /* gone */ } }
    }
    const tracksOf = (type) => st.tracks.filter((x) => String(x.type) === type).map((x) => ({id: x.id, lang: String(x.lang || ''), title: String(x.title || ''), on: !!x.on}));
    const mark1 = (type, id) => { for (const x of st.tracks) if (String(x.type) === type) x.on = x.id === id; };
    // 11.14.11: info() also carries what the stall line of the fault log needs (engine, rates, the buffer plan)
    const api = {detach, engine: 'nshell', cueTime, info: () => ({native: true, w: st.w, h: st.h, embeddedSubs: tracksOf('sub'),
      sub: st.engine || 'media3', kbps: st.kbps, net: st.net, plan: st.plan, waiting: st.waiting, natOff: st.natOff}),
      subtitles: () => tracksOf('sub'),
      selectSubtitle: (id) => { mark1('sub', id); st.cueN = 0; st.offSent = id < 0; if (id < 0) { st.lines = []; st.picsNow = 0; drawCues(); } return cmd('sub', id); },
      // 11.6.0: how many times the chosen track showed a line since it was chosen; null = cannot be told yet (none seen, and
      // the bridge does not report picture subtitles: an older app, or libVLC, which draws its subtitles itself)
      cueSeen: () => (st.cueN > 0 || st.picsKnown ? st.cueN : null),
      audios: () => tracksOf('audio'),
      selectAudio: (id) => { mark1('audio', id); return cmd('audio', id); },
      // 12.0: "fill the screen" (player.js pl-cover) for the app's picture; an older app ignores the word
      fit: (cover) => cmd('fit', cover ? 'cover' : 'contain'),
      resumeAudio: () => null, suspended: () => false};
    try {
      let res = null;
      try {
        const req = {url: tg ? '' : String(url || ''), at: st.t, live: !!opts.live, mime: String(opts.mime || ''), headers: opts.headers || null,
          title: String(opts.title || ''), langs: Array.isArray(opts.langs) ? opts.langs : ['he'], tg};
        if (opts.paused) req.paused = true;              // (only when asked: the v1 request stays as it was)
        res = await p.open(req);
      } catch (e) { throw fail('source', 'native open failed'); }
      if (st.dead) { if (res && res.id != null) { try { p.cmd(res.id, 'close'); } catch (e) { /* gone */ } } throw fail('closed'); }
      if (!res || res.id == null) throw fail(res && /^(unsupported|busy|source)$/.test(String(res.error)) ? String(res.error) : 'source');
      st.id = res.id;
      // only now the element goes quiet and its properties are taken over (a refused open leaves it as it was)
      try { v.pause(); } catch (e) { /* nothing played */ }
      try { v.removeAttribute('src'); v.load(); } catch (e) { /* no source */ }
      oldVis = v.style.visibility;
      v.style.visibility = 'hidden';
      html = doc && doc.documentElement;
      if (html) { try { html.classList.add('nplay'); } catch (e) { html = null; } }
      def('currentTime', {get: () => st.t, set: (x) => {
        const to = Math.max(0, num(x, 0));
        st.t = to; st.seeking = true; clk.on = false; drawCues(); fire('seeking');
        cmd('seek', to);
        // a bridge that never reports 'seeked' must not freeze the clock
        // 11.7.0: one timer, from the LAST seek: an earlier seek's timer ended a later seek early (the clock then took the
        // old position from 'time' and the bar jumped back while the new place was still loading)
        G.clearTimeout(st.seekT);
        st.seekT = G.setTimeout(() => { if (st.seeking && !st.dead) { st.seeking = false; fire('seeked'); } }, 4000);
      }});
      def('duration', {get: () => st.dur});
      def('paused', {get: () => st.paused});
      def('ended', {get: () => st.ended});
      def('seeking', {get: () => st.seeking});
      def('readyState', {get: () => st.ready});
      def('videoWidth', {get: () => st.w});
      def('videoHeight', {get: () => st.h});
      def('error', {get: () => st.err});
      def('buffered', {get: () => (st.buf > 0 ? {length: 1, start: () => 0, end: () => st.buf} : {length: 0, start: () => 0, end: () => 0})});
      def('volume', {get: () => st.vol, set: (x) => { st.vol = Math.max(0, Math.min(1, num(x, 0))); cmd('volume', st.vol); fire('volumechange'); }});
      def('muted', {get: () => st.muted, set: (x) => { st.muted = !!x; cmd('mute', st.muted); fire('volumechange'); }});
      def('playbackRate', {get: () => st.rate, set: (x) => { st.rate = num(x, 1) || 1; cmd('rate', st.rate); fire('ratechange'); }});
      def('play', {value: () => { if (st.ended) { st.ended = false; st.t = 0; cmd('seek', 0); } if (st.paused) { st.paused = false; fire('play'); if (st.shown) fire('playing'); } return cmd('play'); }, writable: true});
      def('pause', {value: () => { if (!st.paused) { st.paused = true; fire('pause'); } cmd('pause'); }, writable: true});
      patched = true;
      // the bridge starts playing by itself; 'time' corrects it. V7.0: opts.paused (the AI pre-roll holds the start):
      // a v2 bridge opens paused itself; an older one is paused right after the open
      if (opts.paused) { st.paused = true; cmd('pause'); } else st.paused = false;
      if (st.vol !== 1) cmd('volume', st.vol);
      if (st.muted) cmd('mute', true);
      { const h1 = host(); if (h1 && h1.classList.contains('pl-cover')) api.fit(true); }
      return api;
    } catch (e) {
      detach();
      throw e;
    }
  }

  // ---- Telegram bytes for the native player (phase 3): the page reads the parts, the shell plays them
  const tgp = () => (G.TN && G.TN.provider ? G.TN.provider('tgplay').catch(() => null) : Promise.resolve(null));
  const b64 = (u8) => {
    let s = '';
    for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
    return G.btoa(s);
  };
  const loopback = (u) => /^http:\/\/(127\.0\.0\.1|localhost)(:\d{1,5})?\//i.test(String(u || ''));
  async function tgInfo(key) {
    const T = await tgp();
    const i = T && T.bridgeInfo ? T.bridgeInfo(key) : null;
    if (!i) throw fail('source', 'no such stream');
    return {size: num(i.size, 0), mime: String(i.mime || ''), name: String(i.name || '')};
  }
  async function tgRead(key, start, end, how) {
    how = how || {};
    const T = await tgp();
    if (!T || !T.bridgeRead) throw fail('source', 'no stream module');
    start = Math.max(0, num(start, 0));
    end = Math.max(start, num(end, start));
    if (how.b64 && end - start + 1 > MAX_B64) end = start + MAX_B64 - 1;
    if (how.push && !loopback(how.push)) throw fail('source', 'push target is not the device itself');
    const got = await T.bridgeRead(key, start, end);
    const u8 = got instanceof Uint8Array ? got : new Uint8Array(got || 0);
    if (how.push) {
      const r = await G.fetch(String(how.push), {method: 'POST', body: u8, headers: {'Content-Type': 'application/octet-stream'}, credentials: 'omit', cache: 'no-store'});
      if (!r || !r.ok) throw fail('source', 'push failed');
      return true;
    }
    return b64(u8);
  }

  const api = {supported, caps, attach, takes, tgInfo, tgRead};
  G.TNNPlay = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (G.TN && G.TN.registerProvider) G.TN.registerProvider('nativeplay', Object.assign({kinds: ['service'], label: 'App player'}, api));
})(typeof self !== 'undefined' ? self : globalThis);
