// TeleNova iOS app: injected into the page (main frame, document start) by WebViewController.swift.
// 1. Files the page exports (<a download href="blob:...">, used by backup.js / tgplay.js / player.js) are written by
//    the app into its Documents folder - WKWebView has no download bar of its own.
// 2. navigator.standalone = true, so the page does not offer "add to home screen".
// 3. The helper Worker is built in: requests to the helper address are relayed by the app (HelperRelay.swift).
// 4. window.TeleNovaNative: a small API the page may use later (see ios-app/WEB_CHANGES_NEEDED.md).
// 5. V10: TeleNovaNative.device + window event 'tn-device' - the device profile, as in the Android app.
(function () {
  'use strict';
  if (window.__tnNative) return;
  var mh = window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.telenova;
  if (!mh) return;
  window.__tnNative = true;
  try { Object.defineProperty(navigator, 'standalone', {configurable: true, get: function () { return true; }}); } catch (e) { /* stays as it is */ }

  // ---- Google Drive sign-in -------------------------------------------------------------------------------------
  // web/gdrive.js opens Google's sign-in in a pop-up and waits for a message from gdrive_cb.html. In the app the
  // sign-in runs in the system sheet (ASWebAuthenticationSession); gdrive_cb.html sends the answer back by the
  // telenova:// address (state 'tnapp-...'), and the app posts it to this page exactly as the pop-up would.
  var realOpen = window.open;
  window.open = function (url) {
    var u = String(url || '');
    if (u.indexOf('https://accounts.google.com/o/oauth2/') !== 0) return realOpen.apply(window, arguments);
    var fake = {closed: false, close: function () { fake.closed = true; }, focus: function () {}, postMessage: function () {}};
    try {
      var x = new URL(u);
      x.searchParams.set('state', 'tnapp-' + (x.searchParams.get('state') || ''));
      mh.postMessage({op: 'gauth', url: x.toString()}).then(function () { fake.closed = true; }, function () { fake.closed = true; });
    } catch (e) { return null; }
    return fake;
  };

  // ---- iOS look: denser, closer to a native app (owner, 2026-11-19: "smaller buttons, use the space") -------------
  // Only inside the iOS app (class tnios on <html>); the web site itself is unchanged. Sizes stay at or above the
  // 36-44 pt touch range. The header no longer slides away while scrolling: its back button must always be there.
  document.documentElement.classList.add('tnios');
  var IOS_CSS = [
    'html.tnios[data-shell="phone"],html.tnios[data-shell="tablet"]{--ctl:38px;--gutter:12px;--gap:10px;--top-h:44px;',
    '  --fs-1:11px;--fs-2:13px;--fs-3:15px;--fs-4:18px;--fs-5:20px;--fs-6:24px;--sp-4:12px;--sp-5:16px;--sp-6:24px;',
    '  --r:12px;--r-s:8px;--card-w:100px;--wide-w:144px;--sq-w:96px;--land-w:220px;--tabs-h:50px}',
    'html.tnios[data-shell="tablet"]{--gutter:20px;--card-w:128px;--wide-w:188px;--sq-w:120px;--land-w:250px}',
    'html.tnios .btn{padding:0 14px;font-size:var(--fs-3)}',
    'html.tnios .btn.ghost,html.tnios .chip{min-height:34px}',
    'html.tnios .panel{padding:var(--sp-4);margin-top:var(--sp-4)}',
    'html.tnios .setrow{min-height:48px;padding:8px var(--sp-3)}',
    'html.tnios .pagehead{margin:var(--sp-3) 0 var(--sp-2)}',
    'html.tnios input,html.tnios select,html.tnios textarea{font-size:16px}',      /* 16 px: iOS does not zoom a field */
    'html.tnios[data-shell="phone"] .tabs{height:calc(50px + var(--safe-b))}',
    'html.tnios[data-shell="phone"] .tab svg,html.tnios[data-shell="phone"] .tab .ico{width:22px;height:22px}',
    'html.tnios.hdr-hide .top{transform:none!important}',
    'html.tnios[data-shell="phone"] .top{padding-left:6px;padding-right:6px}',
    /* 24/12: an iPhone on its side keeps the phone layout: the notch / rounded corners take the left or right edge, so the
       page, its header and its tab bar keep out of them (portrait: both insets are 0, nothing changes) */
    'html.tnios[data-shell="phone"] main{padding-left:max(var(--gutter),env(safe-area-inset-left,0px));padding-right:max(var(--gutter),env(safe-area-inset-right,0px))}',
    'html.tnios[data-shell="phone"] .top{padding-left:max(6px,env(safe-area-inset-left,0px));padding-right:max(6px,env(safe-area-inset-right,0px))}',
    'html.tnios[data-shell="phone"] .tabs{padding-left:env(safe-area-inset-left,0px);padding-right:env(safe-area-inset-right,0px)}'
  ].join('\n');
  function addIosCss() {
    if (document.getElementById('tn-ios-css')) return;
    var st = document.createElement('style');
    st.id = 'tn-ios-css';
    st.textContent = IOS_CSS;
    (document.head || document.documentElement).appendChild(st);     // after style.css: these rules win
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', addIosCss); else addIosCss();

  // ---- Telegram sign-in ------------------------------------------------------------------------------------------
  // web/tg.js (web 5.1.0) calls dropPending() and setFlood() when a sign-in succeeds and when it is wiped, but defines
  // neither, so every sign-in stopped with an error at its last step. Until the page defines its own (its own then
  // win: a function inside the module hides these), the app supplies them.
  if (typeof window.dropPending !== 'function') {
    window.dropPending = function () { try { sessionStorage.removeItem('bn_tg_pending'); } catch (e) { /* no storage */ } };
  }
  if (typeof window.setFlood !== 'function') {
    window.setFlood = function (until) {
      try { if (until) sessionStorage.setItem('bn_tg_flood', String(until)); else sessionStorage.removeItem('bn_tg_flood'); } catch (e) { /* no storage */ }
    };
  }
  // The QR sign-in shows a code to scan from ANOTHER device. On the phone itself the same tg://login link can be
  // opened in the Telegram app: the app is told the current link and offers a native "confirm in Telegram" button.
  // The link is passed on as it is and never kept or logged.
  var lastQr = '';
  setInterval(function () {
    var url = '';
    try {
      var st = window.TG && window.TG.step ? window.TG.step() : null;
      if (st && st.step === 'qr' && /^tg:\/\/login\?token=[A-Za-z0-9_-]+$/.test(String(st.url || ''))) url = String(st.url);
    } catch (e) { url = ''; }
    if (url === lastQr) return;
    lastQr = url;
    try { mh.postMessage({op: 'tgqr', url: url}).catch(function () {}); } catch (e) { /* app side gone */ }
  }, 700);

  var blobs = new Map();                          // blob: address -> Blob, while the address is alive
  var make = URL.createObjectURL, drop = URL.revokeObjectURL;
  URL.createObjectURL = function (o) {
    var u = make.apply(URL, arguments);
    try { if (o instanceof Blob) blobs.set(u, o); } catch (e) { /* not a blob */ }
    return u;
  };
  URL.revokeObjectURL = function (u) {
    blobs.delete(u);
    return drop.apply(URL, arguments);
  };

  function b64(buf) {
    var a = new Uint8Array(buf), s = '', i = 0;
    for (; i < a.length; i += 0x8000) s += String.fromCharCode.apply(null, a.subarray(i, i + 0x8000));
    return btoa(s);
  }
  var STEP = 3 * 256 * 1024;                      // a multiple of 3: every piece is whole base64
  async function save(blob, name) {
    var r = await mh.postMessage({op: 'begin', name: String(name || 'file'), size: blob.size, mime: blob.type || ''});
    try {
      for (var off = 0; off < blob.size; off += STEP) {
        var buf = await blob.slice(off, off + STEP).arrayBuffer();
        await mh.postMessage({op: 'chunk', id: r.id, data: b64(buf)});
      }
      return await mh.postMessage({op: 'end', id: r.id});
    } catch (e) {
      try { await mh.postMessage({op: 'abort', id: r.id}); } catch (x) { /* gone */ }
      throw e;
    }
  }
  // true: the app took the file, the browser must not follow the link
  function take(a) {
    try {
      if (!a || !a.hasAttribute || !a.hasAttribute('download')) return false;
      var href = String(a.href || ''), name = a.getAttribute('download') || 'file';
      if (href.indexOf('blob:') === 0) {
        var b = blobs.get(href);
        if (!b) return false;
        save(b, name).catch(function () {});
        return true;
      }
      if (href.indexOf('data:') === 0) {
        mh.postMessage({op: 'dataurl', name: name, url: href}).catch(function () {});
        return true;
      }
    } catch (e) { /* the browser handles it */ }
    return false;
  }
  var click = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    if (take(this)) return undefined;
    return click.apply(this, arguments);
  };
  document.addEventListener('click', function (e) {
    var a = e.target && e.target.closest ? e.target.closest('a[download]') : null;
    if (a && take(a)) e.preventDefault();
  }, true);

  // ---- the helper Worker, built into the app (HelperRelay.swift) -----------------------------------------------
  // web/helper.js sends requests for hosts without browser CORS to <helper URL>/p with the target in X-TN-Target.
  // Here that address is a name that never reaches the network: fetch() to it is answered by the app itself.
  var HELPER = 'https://helper.telenova.invalid';
  var realFetch = window.fetch;
  function unb64(s) {
    var bin = atob(s || ''), a = new Uint8Array(bin.length), i = 0;
    for (; i < bin.length; i++) a[i] = bin.charCodeAt(i);
    return a;
  }
  async function relay(input, init) {
    var signal = init && init.signal;
    var aborted = function () { return new DOMException('Aborted', 'AbortError'); };
    if (signal && signal.aborted) throw aborted();
    var req = new Request(input, init);
    var path = new URL(req.url).pathname;
    if (path === '/ping') {
      return new Response(JSON.stringify({ok: true, app: 'telenova-helper', v: 1, native: 'ios'}),
        {status: 200, headers: {'content-type': 'application/json', 'cache-control': 'no-store'}});
    }
    var headers = {};
    req.headers.forEach(function (v, k) { headers[k.toLowerCase()] = v; });
    var body = '';
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      var buf = await req.arrayBuffer();
      if (buf.byteLength) body = b64(buf);
    }
    var asked = mh.postMessage({op: 'relay', method: req.method, headers: headers, body: body});
    var r = await (signal ? Promise.race([asked, new Promise(function (res, rej) {
      signal.addEventListener('abort', function () { rej(aborted()); }, {once: true});
    })]) : asked);
    var st = Number(r.status) || 502;
    var empty = st === 204 || st === 205 || st === 304 || req.method === 'HEAD';
    return new Response(empty ? null : unb64(r.body), {status: st, headers: r.headers || {}});
  }
  window.fetch = function (input, init) {
    var url = typeof input === 'string' ? input : (input && input.url) || '';
    if (url.indexOf(HELPER + '/') !== 0) return realFetch.apply(this, arguments);
    return relay(input, init);
  };
  // the page reads the helper address from its own settings: fill it in when the viewer has none of their own
  var tries = 0, timer = setInterval(function () {
    try {
      var S = self.TN && self.TN.settings;
      if (S) { clearInterval(timer); if (!S.get('helper', '')) S.set('helper', HELPER); return; }
    } catch (e) { clearInterval(timer); return; }
    if (++tries > 240) clearInterval(timer);
  }, 250);


  // ---- BNNative (web 6.1): the system clipboard and "Update everything" ----------------------------------------
  // navigator.clipboard in a WKWebView asks for permission or refuses; the app's own clipboard always works.
  var bn = {
    platform: 'ios',
    clipRead: function () { return mh.postMessage({op: 'clipRead'}).then(function (s) { return String(s || ''); }); },
    clipWrite: function (text) { return mh.postMessage({op: 'clipWrite', text: String(text == null ? '' : text)}).then(function () { return true; }); },
    // the page refreshes its own files after this; the app looks for a newer app release and offers it
    fullUpdate: function () { return mh.postMessage({op: 'update'}); }
  };
  window.BNNative = bn;
  try {
    var cb = navigator.clipboard || {};
    if (!navigator.clipboard) Object.defineProperty(navigator, 'clipboard', {configurable: true, value: cb});
    cb.readText = bn.clipRead;
    cb.writeText = bn.clipWrite;
  } catch (e) { /* BNNative still works */ }


  // ---- 6.5: a video is playing (the app keeps the screen awake, hides the home indicator, no pull-to-refresh)
  var playing = new Set(), lastOn = false;
  function mediaEvt(e) {
    var v = e.target;
    if (!v || v.tagName !== 'VIDEO') return;
    if (e.type === 'playing') playing.add(v); else playing.delete(v);
    mediaState();
  }
  function mediaState() {
    playing.forEach(function (v) { if (!v.isConnected || v.paused || v.ended) playing.delete(v); });   // a removed player sends no event
    var on = playing.size > 0;
    if (on === lastOn) return;
    lastOn = on;
    var v = on ? playing.values().next().value : null;
    try { mh.postMessage({op: 'play', on: on, w: v ? v.videoWidth : 0, h: v ? v.videoHeight : 0}).catch(function () {}); } catch (e) { /* old app */ }
  }
  setInterval(mediaState, 3000);
  ['playing', 'pause', 'ended', 'emptied', 'error'].forEach(function (n) { document.addEventListener(n, mediaEvt, true); });

  window.TeleNovaNative = {
    helper: HELPER,                                                    // the built-in relay's address
    platform: 'ios',
    // one request of the viewer's own add-ons and plugins (web/addons.js nfetch): public hosts only, no CORS (HelperRelay.swift AddonFetch)
    xfetch: function (o) { return mh.postMessage({op: 'xfetch', o: JSON.parse(JSON.stringify(o || {}))}); },
    save: save,                                                        // save(blob, name) -> {ok, path}
    files: function () { return mh.postMessage({op: 'files'}); },      // opens the app's file browser
    importFiles: function () { return mh.postMessage({op: 'import'}); },
    scanPair: function () { return mh.postMessage({op: 'scan'}); },
    // 6.7: a paid service's own web player inside the app; the page hears 'tn-official' {closed, to: 'close'|'guide'}
    official: function (o) { return mh.postMessage({op: 'official', url: String(o.url || ''), title: String(o.title || ''),
      service: String(o.service || ''), hosts: (o.hosts || []).map(String)}); },
    officialClose: function () { return mh.postMessage({op: 'officialClose'}); },
    // 7.0.1: one QR code from the camera for the Transfer & Sync tool -> Promise<string|null> (null = cancelled)
    scanQr: function () { return mh.postMessage({op: 'scanQr'}).then(function (t) { return typeof t === 'string' ? t : null; }); },
    // 11.5.0: AC-3 / E-AC-3 frames -> 16 kHz mono PCM (AudioDecode.swift) for the AI subtitle reader (audiofetch.js)
    audioDecode: function (o) { return mh.postMessage({op: 'adecode', o: o}); }
  };

  // ---- V10: the device profile (DeviceProfile.swift), the same additive field as the Android app's device.js -------
  //   TeleNovaNative.device     - {v:1, type, cls, tv, confidence, input, inputs, form, folded, scale, touchMin, screen,
  //                               safe, insets, policy, reasons, build, ios:{...}}; null only in a document that
  //                               started before the app could measure it (it then arrives with the first event)
  //   window 'tn-device'        - CustomEvent, detail = the new profile, after rotation / Split View / Stage Manager
  //                               resize / safe area / keyboard, mouse, game pad / CarPlay audio / external screen
  //   TeleNovaNative.deviceNow() - Promise<profile> measured at this moment
  // The app writes window.__tnDevInit in front of this file; later values come through window.__tnDev(profile).
  var dev = window.__tnDevInit && window.__tnDevInit.v === 1 ? window.__tnDevInit : null;
  var TNN = window.TeleNovaNative;
  try { Object.defineProperty(TNN, 'device', {get: function () { return dev; }, configurable: true, enumerable: true}); }
  catch (e) { TNN.device = dev; }
  window.__tnDev = function (d) {
    if (!d || d.v !== 1) return;
    try { if (dev && JSON.stringify(dev) === JSON.stringify(d)) return; } catch (e) { /* compare failed: send */ }
    dev = d;
    try { window.dispatchEvent(new CustomEvent('tn-device', {detail: d})); } catch (e) { /* old engine */ }
  };
  TNN.deviceNow = function () {
    return mh.postMessage({op: 'device'}).then(function (d) { if (d && d.v === 1) window.__tnDev(d); return dev; });
  };

  // ---- 12.0 (web/appkit.js; the Android app has the same names): the app's menu as a sheet, and the page's word that it
  // has a row for it (the floating button then goes); the share sheet; a light tap; reminders (Reminders.swift); the
  // running titles behind a long press on the app's icon
  TNN.menu = function () { return mh.postMessage({op: 'menu'}); };
  TNN.menuRow = function () { return mh.postMessage({op: 'menuRow'}); };
  TNN.share = function (o) {
    o = o || {};
    return mh.postMessage({op: 'share', title: String(o.title || ''), url: String(o.url || '')}).then(function (v) { return v === true; }, function () { return false; });
  };
  TNN.haptic = function (kind) { return mh.postMessage({op: 'haptic', kind: String(kind || 'tick')}); };
  TNN.reminders = {
    v: 1,
    state: function () { return mh.postMessage({op: 'remState'}); },                  // granted | denied | ask
    ask: function () { return mh.postMessage({op: 'remAsk'}).then(function (v) { return v === true; }); },
    set: function (list) { return mh.postMessage({op: 'remSet', list: list || []}); }
  };
  TNN.shelf = {v: 1, set: function (list) { return mh.postMessage({op: 'shelfSet', list: list || []}); }};

  // 7.0.1: the media-range relay for the AI audio reader (web/helper.js via:'media'). The page registers the URL and
  // headers of the current play (play({url, headers}); play(null) = stop); range() reads only that URL, GET with
  // Range, at most 1 MiB, and resolves with the bytes (Uint8Array).
  var unb64m = function (s) {
    var bin = atob(s || ''), a = new Uint8Array(bin.length), i = 0;
    for (; i < bin.length; i++) a[i] = bin.charCodeAt(i);
    return a;
  };
  window.TNMediaRelay = {
    v: 1, max: 1048576,
    play: function (o) {
      var h = {};
      if (o && o.headers) Object.keys(o.headers).forEach(function (k) { h[k] = String(o.headers[k]); });
      return mh.postMessage({op: 'mediaPlay', url: o && o.url ? String(o.url) : '', headers: h});
    },
    range: function (o) {
      return mh.postMessage({op: 'mediaRange', url: String(o.url || ''), start: Number(o.start), end: Number(o.end)})
        .then(function (r) {
          if (!r || r.error) { var e = new Error((r && r.error) || 'media_relay'); e.code = (r && r.error) || 'media_relay'; throw e; }
          return unb64m(r.body);
        });
    }
  };

  // ---- 11.2.x: the app's own player (NativePlayer.swift, MobileVLCKit) - the contract of web/nativeplay.js, the same
  // as the Android app's: MKV, HEVC 10-bit, AC-3 / E-AC-3 / DTS / TrueHD, AVI, WMV, FLAC, PGS play inside the app.
  //   TeleNovaNative.player = {v: 1, caps(), open(req) -> {id} | {error}, cmd(id, name, value)}; events: window
  //   'tn-nplayer' {id, ev, ...} sent by the app. The app shows it full screen with its own controls; the page's
  //   subtitle lines (external / AI) that nativeplay.js draws in .np-cues are mirrored to it (op npCues).
  //   Extra command: cmd(id, 'subUrl', address) loads an external subtitle file into the player itself.
  var npOpenId = null;
  TNN.player = {
    v: 1,
    caps: function () { return mh.postMessage({op: 'npCaps'}); },
    open: function (req) {
      req = req || {};
      var h = {};
      if (req.headers && typeof req.headers === 'object') Object.keys(req.headers).forEach(function (k) { h[k] = String(req.headers[k]); });
      var tg = req.tg && req.tg.key ? {key: String(req.tg.key), size: Number(req.tg.size) || 0, mime: String(req.tg.mime || ''), name: String(req.tg.name || '')} : null;
      return mh.postMessage({op: 'npOpen', url: String(req.url || ''), at: Number(req.at) || 0, live: !!req.live, mime: String(req.mime || ''),
        headers: h, title: String(req.title || ''), paused: !!req.paused, tg: tg})
        .then(function (r) { if (r && r.id != null) { npOpenId = r.id; lastCue = null; } return r || {error: 'source'}; },
          function () { return {error: 'source'}; });
    },
    // 11.17.0: the small popup of the next episode, over the film (web/player.js nextCard): {text, name, play, close} | null.
    // Its buttons come back as the window event 'tn-nplayer-next' {play: true | false}
    next: function (o) {
      o = o || {};
      return mh.postMessage({op: 'npNext', text: String(o.text || ''), name: String(o.name || ''), play: String(o.play || ''), close: String(o.close || '')}).catch(function () {});
    },
    cmd: function (id, name, value) {
      var v = value;
      if (v != null && typeof v !== 'number' && typeof v !== 'boolean') v = String(v);
      if (name === 'close' && id === npOpenId) npOpenId = null;
      return mh.postMessage({op: 'npCmd', id: id, name: String(name || ''), value: v == null ? null : v}).catch(function () {});
    }
  };
  // the page's own cue layer (web/nativeplay.js: div.np-cues), as plain text lines
  var lastCue = null;
  function cueText() {
    var el = document.querySelector ? document.querySelector('.np-cues') : null;
    if (!el) return '';
    var html = String(el.innerHTML || '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]*>/g, '');
    return html.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');
  }
  // 24/12: with the viewer's subtitle style of the page (web/subs.js cueCss: size / colour / box) and the place they chose
  // (the layer's bottom as a share of the player's height), so the app's cue line looks like the page's
  function cueStyle() {
    var o = {};
    try { var S = self.TNSubs, c = S && typeof S.cueCss === 'function' ? S.cueCss() : null; if (c) { o.size = String(c.size || ''); o.color = String(c.color || ''); o.bg = String(c.bg || ''); } } catch (e) { /* no style */ }
    try {
      var el = document.querySelector('.np-cues'), host = el && el.parentNode;
      var b = el ? parseFloat(getComputedStyle(el).bottom) : NaN, h = host && host.clientHeight;
      if (isFinite(b) && h > 0) o.pos = Math.round(b / h * 1000) / 1000;
    } catch (e) { /* no layer */ }
    return o;
  }
  function mirrorCues() {
    if (npOpenId == null) return;
    var t = cueText(), st = cueStyle(), key = t + '|' + JSON.stringify(st);
    if (key === lastCue) return;
    lastCue = key;
    try { mh.postMessage({op: 'npCues', text: t, style: st}).catch(function () {}); } catch (e) { /* old app */ }
  }
  TNN.player._cueStyle = cueStyle;                  // (tests)
  TNN.player._cueText = cueText;                    // (tests)
  setInterval(mirrorCues, 200);
  try { window.addEventListener('tn-np-cue', mirrorCues); } catch (e) { /* the timer */ }      // 11.17.0: a new line at once

  // 24/12: while the app's own player is up it owns the game pads (NativePlayer.swift): the page under it reads none, so
  // one press is never handled twice (the page's pad keys would drive the same player through its commands)
  try {
    var realPads = navigator.getGamepads;
    if (typeof realPads === 'function') {
      navigator.getGamepads = function () { return npOpenId != null ? [] : realPads.apply(navigator, arguments); };
    }
  } catch (e) { /* the page keeps the engine's own */ }

  // ---- 24/12: the page's player fills the screen (iPhone) -------------------------------------------------------------
  // web/player.js puts .pl-root.pl-fill over the whole page instead of the system player (webkitEnterFullscreen showed the
  // picture without the page's subtitle / AI layer); the app then gives the page the whole screen (no status bar, no strip
  // above it, a landscape film turns the phone). Watched here, so a player closed in full screen ends it too.
  //   TeleNovaNative.fill(on) -> Promise   (also the page's sign that this app can fill)
  var fillOn = false, fillQ = 0;
  function fillCheck() {
    fillQ = 0;
    var on = false;
    try { on = !!document.querySelector('.pl-root.pl-fill'); } catch (e) { on = false; }
    if (on === fillOn) return;
    fillOn = on;
    try { mh.postMessage({op: 'fill', on: on}).catch(function () {}); } catch (e) { /* old app */ }
  }
  TNN.fill = function (on) {
    fillOn = !!on;
    return mh.postMessage({op: 'fill', on: !!on}).then(function () { return true; }, function () { return false; });
  };
  try {
    new MutationObserver(function () { if (!fillQ) fillQ = setTimeout(fillCheck, 60); })
      .observe(document.documentElement, {subtree: true, childList: true, attributes: true, attributeFilter: ['class']});
  } catch (e) { setInterval(fillCheck, 500); }

  // ---- 24/12: voice search (VoiceSearch.swift) - web/device.js gives the search box a microphone where this exists ---
  //   TeleNovaNative.voice() -> Promise<string | null>   (the words heard in the page's language; null = nothing)
  TNN.voice = function () {
    var lang = '';
    try { lang = String(document.documentElement.lang || navigator.language || 'he'); } catch (e) { lang = 'he'; }
    return mh.postMessage({op: 'voice', lang: lang}).then(function (t) { return typeof t === 'string' && t ? t : null; }, function () { return null; });
  };

  // ---- 11.18.0: the sleep watch's Bluetooth sensor (HeartRate.swift; contract: src/qa/web/sleep/IOS.md) and the VPN
  //      question of the torrent settings (VpnCheck.swift) -----------------------------------------------------------
  //   TNNativeHR.start(onSample, onStatus) -> Promise<{name, id}>; rejects with denied | bt_off | no_ble | cancel |
  //   connect | no_hr | stopped.   TeleNovaNative.vpn() -> Promise<true | false | null>
  var hrS = null, hrSt = null;
  window.__tnhr = function (j) { if (hrS) { try { hrS(j); } catch (e) { /* page code */ } } };
  window.__tnhrs = function (j) { if (hrSt) { try { hrSt(j); } catch (e) { /* page code */ } } };
  window.TNNativeHR = {
    available: function () { return true; },
    start: function (sample, status) {
      hrS = typeof sample === 'function' ? sample : null;
      hrSt = typeof status === 'function' ? status : null;
      return mh.postMessage({op: 'hrStart'}).then(function (i) { return i || {name: 'HR sensor'}; },
        function (e) { throw new Error(String((e && e.message) || e || 'hr')); });
    },
    stop: function () { hrS = hrSt = null; mh.postMessage({op: 'hrStop'}).catch(function () {}); }
  };
  window.TeleNovaNative.vpn = function () {
    return mh.postMessage({op: 'vpn'}).then(function (v) { return typeof v === 'boolean' ? v : null; }, function () { return null; });
  };

  // ---- 11.5: phone remote host (RemoteHost.swift, docs/PHONE_REMOTE.md 1.11) ----------------------------------------
  //   TeleNovaNative.remote = {v: 1, start({always}), stop(), info(), renew(), revoke(id) -> Promise<info>, out(msg)}
  //   info = {on, ip, port, url (the QR text), token, pin, valid, name, platform, always, controllers: [name],
  //           trusted: [{id, name}]}
  //   The agent (web/remote_agent.js) posts with webkit.messageHandlers.tnRemote.postMessage(jsonString); the app calls
  //   window.TNRemoteAgent.onMsg(jsonString); the page hears window event 'tn-remote' {on, port, controllers}.
  var rh = window.webkit.messageHandlers.tnRemote;
  if (rh) {
    var rop = function (op, extra) {
      var o = {op: op}, k;
      for (k in (extra || {})) o[k] = extra[k];
      return rh.postMessage(o);
    };
    window.TeleNovaNative.remote = {
      v: 1,
      start: function (o) { return rop('start', {always: !!(o && o.always)}); },
      stop: function () { return rop('stop'); },
      info: function () { return rop('info'); },
      renew: function () { return rop('renew'); },
      revoke: function (id) { return rop('revoke', {id: String(id || '')}); },
      out: function (m) {
        try { return rh.postMessage(typeof m === 'string' ? m : JSON.stringify(m)).catch(function () {}); } catch (e) { return Promise.resolve(); }
      }
    };
  }
})();
