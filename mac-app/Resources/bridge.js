// BN Stream for Mac: injected into the page (main frame, document start) by MacWebController.swift.
// 1. The helper Worker is built in: fetch() to https://helper.telenova.invalid/p and /ping is answered by the app
//    (HelperRelay.swift, the allow-list of worker/index.js); the address is filled into the page's helper setting.
// 2. Google Drive sign-in: window.open of Google's page runs in the system sign-in sheet, the answer comes back as the
//    pop-up's message (state 'tnapp-', web/gdrive_cb.js).
// 3. window.TeleNovaNative {platform: 'mac'}: the page knows it is inside the app. Downloads and <input type=file> are
//    handled by WebKit itself (save / open panels of macOS).
(function () {
  'use strict';
  if (window.__tnNative) return;
  var mh = window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.telenova;
  if (!mh) return;
  window.__tnNative = true;

  function b64(buf) {
    var a = new Uint8Array(buf), s = '', i = 0;
    for (; i < a.length; i += 0x8000) s += String.fromCharCode.apply(null, a.subarray(i, i + 0x8000));
    return btoa(s);
  }
  function unb64(s) {
    var bin = atob(s || ''), a = new Uint8Array(bin.length), i = 0;
    for (; i < bin.length; i++) a[i] = bin.charCodeAt(i);
    return a;
  }

  // ---- built-in helper
  var HELPER = 'https://helper.telenova.invalid';
  var realFetch = window.fetch;
  async function relay(input, init) {
    var signal = init && init.signal;
    var aborted = function () { return new DOMException('Aborted', 'AbortError'); };
    if (signal && signal.aborted) throw aborted();
    var req = new Request(input, init);
    if (new URL(req.url).pathname === '/ping') {
      return new Response(JSON.stringify({ok: true, app: 'telenova-helper', v: 1, native: 'mac'}),
        {status: 200, headers: {'content-type': 'application/json', 'cache-control': 'no-store'}});
    }
    var headers = {};
    req.headers.forEach(function (v, k) { headers[k.toLowerCase()] = v; });
    var body = '';
    if (req.method !== 'GET' && req.method !== 'HEAD') { var buf = await req.arrayBuffer(); if (buf.byteLength) body = b64(buf); }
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
  var tries = 0, timer = setInterval(function () {
    try {
      var S = self.TN && self.TN.settings;
      if (S) { clearInterval(timer); if (!S.get('helper', '')) S.set('helper', HELPER); return; }
    } catch (e) { clearInterval(timer); return; }
    if (++tries > 240) clearInterval(timer);
  }, 250);

  // ---- Google Drive sign-in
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


  // ---- BNNative (web 6.1): the system clipboard and "Update everything" ----------------------------------------
  // navigator.clipboard in a WKWebView asks for permission or refuses; the app's own clipboard always works.
  var bn = {
    platform: 'mac',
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
    helper: HELPER, platform: 'mac',
    // one request of the viewer's own add-ons and plugins (web/addons.js nfetch): public hosts only, no CORS (HelperRelay.swift AddonFetch)
    xfetch: function (o) { return mh.postMessage({op: 'xfetch', o: JSON.parse(JSON.stringify(o || {}))}); },
    // 6.7: a paid service's own web player inside the app; the page hears 'tn-official' {closed, to: 'close'|'guide'}
    official: function (o) { return mh.postMessage({op: 'official', url: String(o.url || ''), title: String(o.title || ''),
      service: String(o.service || ''), hosts: (o.hosts || []).map(String)}); },
    officialClose: function () { return mh.postMessage({op: 'officialClose'}); },
    // 7.0.1: one QR code from the camera for the Transfer & Sync tool -> Promise<string|null> (null = cancelled)
    scanQr: function () { return mh.postMessage({op: 'scanQr'}).then(function (t) { return typeof t === 'string' ? t : null; }); }
  };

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

  // ---- 11.2.x: the app's own player (mac-app NativePlayer.swift, VLCKit for macOS; 11.4.0) - the contract of web/nativeplay.js, the same
  // as the Android app's: MKV, HEVC 10-bit, AC-3 / E-AC-3 / DTS / TrueHD, AVI, WMV, FLAC, PGS play inside the app.
  //   TeleNovaNative.player = {v: 1, caps(), open(req) -> {id} | {error}, cmd(id, name, value)}; events: window
  //   'tn-nplayer' {id, ev, ...} sent by the app. The app lays it over the page in the window with its own controls; the page's
  //   subtitle lines (external / AI) that nativeplay.js draws in .np-cues are mirrored to it (op npCues).
  //   Extra command: cmd(id, 'subUrl', address) loads an external subtitle file into the player itself.
  var TNN = window.TeleNovaNative;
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
  // 24/12: with the viewer's subtitle style of the page (web/subs.js cueCss: size / colour / box), as on iOS
  function cueStyle() {
    var o = {};
    try { var S = self.TNSubs, c = S && typeof S.cueCss === 'function' ? S.cueCss() : null; if (c) { o.size = String(c.size || ''); o.color = String(c.color || ''); o.bg = String(c.bg || ''); } } catch (e) { /* no style */ }
    return o;
  }
  function mirrorCues() {
    if (npOpenId == null) return;
    var t = cueText(), st = cueStyle(), key = t + '|' + JSON.stringify(st);
    if (key === lastCue) return;
    lastCue = key;
    try { mh.postMessage({op: 'npCues', text: t, style: st}).catch(function () {}); } catch (e) { /* old app */ }
  }
  TNN.player._cueText = cueText;                    // (tests)
  setInterval(mirrorCues, 200);
  try { window.addEventListener('tn-np-cue', mirrorCues); } catch (e) { /* the timer */ }      // 11.17.0: a new line at once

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
