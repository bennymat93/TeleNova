// TeleNova phone remote - the controller page (docs/PHONE_REMOTE.md 1.5, 1.7, 1.8). ES2019, no ?. / ??.
// Served by the TV itself at http://<lan-ip>:<port>/r/ (same origin as its WebSocket /ws: no mixed content), opened by
// a QR scan in any phone browser or by the TeleNova app's "Phone remote" screen. The top half (Core) has no DOM and is
// tested in Node (src/qa/web/t_phone_remote*.js); the rest draws the remote.
(function (root) {
  'use strict';
  var PROTO = 1;
  var KEYS = ['Up', 'Down', 'Left', 'Right', 'Enter', 'Back', 'Home', 'Menu', 'PlayPause', 'Play', 'Pause', 'Stop', 'FastForward', 'Rewind',
    'Next', 'Prev', 'ChannelUp', 'ChannelDown', 'Red', 'Green', 'Yellow', 'Blue', 'Tab', 'Escape', 'Backspace', 'Delete', 'VolumeUp', 'VolumeDown', 'Mute'];
  var C2H = ['hello', 'ping', 'key', 'ptr', 'ptrAbs', 'click', 'btn', 'scroll', 'zoom', 'text', 'compose', 'edit', 'clip.get', 'focusNext',
    'player', 'volume', 'open', 'nav', 'search', 'view', 'rtc', 'bye', 'ack'];
  var H2C = ['welcome', 'deny', 'pong', 'state', 'statePatch', 'cursor', 'clip', 'thumb', 'toast', 'rtc'];
  var BUFFER_DROP = 65536;

  // ---------- Core: pure helpers ----------
  function parseHash(hash) {
    var out = {}, s = String(hash || '').replace(/^#/, '');
    s.split('&').forEach(function (kv) {
      if (!kv) return;
      var i = kv.indexOf('='), k = i < 0 ? kv : kv.slice(0, i), v = i < 0 ? '' : kv.slice(i + 1);
      try { out[decodeURIComponent(k)] = decodeURIComponent(v.replace(/\+/g, ' ')); } catch (e) { /* bad escape: skipped */ }
    });
    return out;
  }
  function isPin(s) { return /^\d{6}$/.test(String(s || '')); }
  function hello(o) {
    o = o || {};
    var m = {t: 'hello', v: PROTO, name: String(o.name || 'Phone').slice(0, 40), caps: o.caps || ['view', 'voice', 'haptic']};
    if (o.key) m.key = String(o.key);
    else if (o.pair) m.pair = String(o.pair);
    return m;
  }
  function backoff(n) { return Math.min(4000, 250 * Math.pow(2, Math.max(0, n | 0))); }
  // pointer acceleration: slow moves stay precise, fast flicks cross the screen
  function accel(d, sens) {
    var s = typeof sens === 'number' && sens > 0 ? sens : 1, a = Math.abs(d);
    return d * s * (1 + Math.min(a, 40) / 16);
  }
  // what to send when the phone's text box changed from prev to next, knowing the TV field's caret (selStart/selEnd)
  function textOp(prev, next, sel) {
    prev = String(prev || ''); next = String(next || '');
    if (prev === next) return null;
    var atEnd = !sel || (sel.selStart === prev.length && sel.selEnd === prev.length);
    if (atEnd && next.length > prev.length && next.slice(0, prev.length) === prev) return {t: 'text', s: next.slice(prev.length), mode: 'insert'};
    return {t: 'text', s: next, mode: 'replace'};
  }
  function keyMsg(k, act) {
    if (KEYS.indexOf(k) < 0) return null;
    var m = {t: 'key', k: k};
    if (act && act !== 'press') m.act = act;
    return m;
  }
  function applyPatch(state, patch) {
    var out = {}, k;
    state = state || {};
    for (k in state) if (Object.prototype.hasOwnProperty.call(state, k)) out[k] = state[k];
    for (k in patch) if (Object.prototype.hasOwnProperty.call(patch, k) && k !== 't') out[k] = patch[k];
    return out;
  }
  // a valid message from the TV: an object with a known t (unknown ones are ignored, as the spec says)
  function parseIn(data) {
    if (typeof data !== 'string') return null;
    try { var m = JSON.parse(data); return m && typeof m === 'object' && typeof m.t === 'string' ? m : null; } catch (e) { return null; }
  }
  // the binary preview frame: 1 byte type (1 jpeg, 2 webp) + 4 bytes seq (big endian) + image
  function parseFrame(buf) {
    var u = new Uint8Array(buf);
    if (u.length < 6 || (u[0] !== 1 && u[0] !== 2)) return null;
    return {type: u[0] === 1 ? 'image/jpeg' : 'image/webp', seq: ((u[1] << 24) >>> 0) + (u[2] << 16) + (u[3] << 8) + u[4], img: u.subarray(5)};
  }
  // pointer messages are merged into one per animation frame and dropped while the socket is backed up
  function Coalescer(send) {
    var dx = 0, dy = 0, sx = 0, sy = 0;
    return {
      move: function (x, y) { dx += x; dy += y; },
      scroll: function (x, y) { sx += x; sy += y; },
      pending: function () { return !!(dx || dy || sx || sy); },
      flush: function (buffered) {
        if ((buffered || 0) > BUFFER_DROP) return 0;
        var n = 0;
        if (dx || dy) { send({t: 'ptr', dx: Math.round(dx * 10) / 10, dy: Math.round(dy * 10) / 10}); n++; }
        if (sx || sy) { send({t: 'scroll', dx: Math.round(sx), dy: Math.round(sy), mode: 'px'}); n++; }
        dx = dy = sx = sy = 0;
        return n;
      }
    };
  }
  // touchpad gesture from a finished touch: fingers, duration, distance moved
  function classify(fingers, ms, moved, dxTotal) {
    if (fingers >= 3 && Math.abs(dxTotal || 0) > 60) return dxTotal < 0 ? 'back' : 'forward';
    if (moved > 12 || ms > 350) return 'none';
    if (fingers === 2) return 'right';
    if (fingers === 1) return 'tap';
    return 'none';
  }
  function fmtTime(s) {
    s = Math.max(0, Math.floor(Number(s) || 0));
    var h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60;
    return (h ? h + ':' + (m < 10 ? '0' : '') : '') + m + ':' + (x < 10 ? '0' : '') + x;
  }
  var Core = {PROTO: PROTO, KEYS: KEYS, C2H: C2H, H2C: H2C, parseHash: parseHash, isPin: isPin, hello: hello, backoff: backoff, accel: accel,
    textOp: textOp, keyMsg: keyMsg, applyPatch: applyPatch, parseIn: parseIn, parseFrame: parseFrame, Coalescer: Coalescer, classify: classify, fmtTime: fmtTime};
  if (typeof module === 'object' && module.exports) { module.exports = Core; return; }
  root.TNRemoteCore = Core;
  if (typeof document === 'undefined') return;

  // ---------- the page ----------
  var I = root.TNRI18N, t = function (k) { return I ? I.t(k) : k; };
  var NATIVE = root.TNRemoteNative || null;           // the Android app's controller screen: vibrate, listen, clipboard
  var $ = function (id) { return document.getElementById(id); };
  var LS = {
    get: function (k, d) { try { var v = localStorage.getItem('tnr_' + k); return v === null ? d : v; } catch (e) { return d; } },
    set: function (k, v) { try { localStorage.setItem('tnr_' + k, String(v)); } catch (e) { /* private mode */ } },
    del: function (k) { try { localStorage.removeItem('tnr_' + k); } catch (e) { /* private mode */ } }
  };
  var ws = null, tries = 0, state = {}, lastPong = 0, rtt = 0, pingTimer = 0, missed = 0, closedByUs = false, welcomed = false;
  var hostKey = LS.get('key_' + location.host, ''), viewMode = 'off', clipWait = {}, clipId = 1;
  var hashArgs = parseHash(location.hash);
  if (hashArgs.k) hostKey = hashArgs.k;

  function send(m) {
    if (!ws || ws.readyState !== 1) return false;
    try { ws.send(JSON.stringify(m)); return true; } catch (e) { return false; }
  }
  var co = Coalescer(send);
  function pump() { if (co.pending()) co.flush(ws ? ws.bufferedAmount : 0); root.requestAnimationFrame(pump); }

  function haptic() {
    if (LS.get('haptic', '1') !== '1') return;
    try { if (NATIVE && NATIVE.vibrate) NATIVE.vibrate(8); else if (navigator.vibrate) navigator.vibrate(8); } catch (e) { /* none */ }
  }
  var toastT = 0;
  function toast(s) {
    var el = $('toast');
    el.textContent = s;
    el.hidden = false;
    clearTimeout(toastT);
    toastT = setTimeout(function () { el.hidden = true; }, 2200);
  }
  function setStatus(kind) {
    var d = $('dot');
    d.className = 'dot ' + kind;
    $('status').textContent = t(kind === 'on' ? 'connected' : kind === 'wait' ? (tries ? 'reconnecting' : 'connecting') : 'offline');
  }

  // ---------- connection ----------
  function connect() {
    if (!hostKey && !hashArgs.p && !LS.get('pin', '')) { showPair(true); return; }
    closedByUs = false;
    setStatus('wait');
    try { ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws'); } catch (e) { retry(); return; }
    ws.binaryType = 'arraybuffer';
    ws.onopen = function () {
      var pair = hashArgs.p || LS.get('pin', '');
      send(hello({key: hostKey, pair: pair, name: deviceName()}));
      LS.del('pin');
    };
    ws.onmessage = function (ev) {
      if (typeof ev.data !== 'string') { onFrame(ev.data); return; }
      var m = parseIn(ev.data);
      if (m) onMsg(m);
    };
    ws.onclose = function () { welcomed = false; clearInterval(pingTimer); if (!closedByUs) retry(); };
    ws.onerror = function () { /* onclose follows */ };
  }
  function retry() {
    setStatus('wait');
    var d = backoff(tries++);
    setTimeout(connect, d);
  }
  function deviceName() {
    var ua = navigator.userAgent || '', m = ua.match(/;\s*([^;)]+?)\s+Build\//);
    return LS.get('name', '') || (m ? m[1] : /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : 'Browser');
  }
  function heartbeat() {
    clearInterval(pingTimer);
    missed = 0;
    pingTimer = setInterval(function () {
      if (Date.now() - lastPong > 2500) missed++;
      if (missed >= 3 && ws) { missed = 0; try { ws.close(); } catch (e) { /* closed */ } return; }
      send({t: 'ping', ts: Date.now()});
    }, 2000);
  }
  function onMsg(m) {
    switch (m.t) {
      case 'welcome':
        welcomed = true; tries = 0; lastPong = Date.now();
        if (m.key) { hostKey = m.key; LS.set('key_' + location.host, m.key); }
        if (hashArgs.p) { hashArgs.p = ''; try { history.replaceState(null, '', location.pathname); } catch (e) { /* old browser */ } }
        $('host').textContent = (m.host && m.host.name) || t('host_tv');
        root.TNRHost = m.host || {};
        showPair(false); setStatus('on'); heartbeat();
        if (viewMode !== 'off') send({t: 'view', mode: viewMode, q: LS.get('q', 'mid')});
        break;
      case 'deny':
        if (m.reason === 'badPair' && hostKey && !hashArgs.p) { hostKey = ''; LS.del('key_' + location.host); toast(t('deny_old')); }
        else toast(t('deny_' + (m.reason || 'rejected')));
        closedByUs = true; hashArgs.p = '';
        try { ws.close(); } catch (e) { /* closed */ }
        showPair(true); setStatus('off');
        break;
      case 'pong':
        lastPong = Date.now(); missed = 0;
        if (m.ts) { rtt = Date.now() - m.ts; $('rtt').textContent = rtt + ' ms'; }
        break;
      case 'state': state = applyPatch({}, m); render(); break;
      case 'statePatch': state = applyPatch(state, m); render(); break;
      case 'cursor': drawCursor(m); break;
      case 'clip':
        if (clipWait[m.id]) { delete clipWait[m.id]; writeClip(String(m.s || '')); }
        break;
      case 'thumb': if (m.url) { $('seekthumb').src = m.url; $('seekthumb').hidden = false; } break;
      case 'toast': toast(String(m.s || '')); break;
      default: break;                                   // unknown: ignored
    }
  }

  // ---------- live view ----------
  var frameUrl = '';
  function onFrame(buf) {
    var f = parseFrame(buf);
    if (!f) return;
    var img = $('liveimg');
    var url = URL.createObjectURL(new Blob([f.img], {type: f.type}));
    img.onload = function () { if (frameUrl && frameUrl !== url) URL.revokeObjectURL(frameUrl); frameUrl = url; };
    img.src = url;
    send({t: 'ack', seq: f.seq});
  }
  function drawCursor(m) {
    var c = $('livecur');
    c.hidden = !m.visible;
    c.style.left = (Math.max(0, Math.min(1, m.x)) * 100) + '%';
    c.style.top = (Math.max(0, Math.min(1, m.y)) * 100) + '%';
  }
  function setView(mode) {
    viewMode = mode;
    LS.set('view', mode);
    $('live').hidden = mode === 'off';
    send({t: 'view', mode: mode, q: LS.get('q', 'mid'), fps: 15});
    Array.prototype.forEach.call(document.querySelectorAll('[data-view]'), function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-view') === mode)); });
  }

  // ---------- state -> UI ----------
  var kbBase = '', kbSyncing = false;
  function render() {
    var f = state.field, ta = $('kb');
    if (f && document.activeElement !== ta) {
      kbSyncing = true;
      ta.value = f.kind === 'password' ? '' : String(f.value || '');
      kbBase = ta.value;
      kbSyncing = false;
    }
    ta.placeholder = f ? (f.placeholder || t('kb_ph')) : t('kb_none');
    ta.setAttribute('inputmode', f && f.kind === 'number' ? 'numeric' : f && f.kind === 'url' ? 'url' : 'text');
    var p = state.player, has = !!(p && p.state && p.state !== 'idle');
    $('player-none').hidden = has;
    $('player-on').hidden = !has;
    if (has) {
      $('ptitle').textContent = p.title || '';
      $('pplay').setAttribute('aria-label', t('playpause'));
      $('pplay').textContent = p.state === 'playing' ? '❚❚' : '▶';
      if (!seeking) {
        var bar = $('seek');
        bar.max = Math.max(1, Math.floor(p.dur || 0));
        bar.value = Math.floor(p.pos || 0);
        $('ppos').textContent = fmtTime(p.pos);
        $('pdur').textContent = fmtTime(p.dur);
      }
      $('pspeed').textContent = (p.speed || 1) + 'x';
    }
    if (state.volume) { $('vol').max = state.volume.max || 15; $('vol').value = state.volume.v || 0; }
    if (state.title) $('scrtitle').textContent = state.title;
  }

  // ---------- touchpad ----------
  function setupPad() {
    var pad = $('pad'), touches = {}, start = 0, moved = 0, fingers = 0, dxTot = 0, last = null, lastTap = 0, dragTimer = 0, dragging = false;
    var sens = function () { return Number(LS.get('sens', '1.4')) || 1.4; };
    function center(list) {
      var x = 0, y = 0, n = list.length, i;
      for (i = 0; i < n; i++) { x += list[i].clientX; y += list[i].clientY; }
      return {x: x / n, y: y / n};
    }
    pad.addEventListener('touchstart', function (e) {
      e.preventDefault();
      if (!fingers) { start = Date.now(); moved = 0; dxTot = 0; }
      fingers = Math.max(fingers, e.touches.length);
      last = center(e.touches);
      clearTimeout(dragTimer);
      if (e.touches.length === 1) {
        dragTimer = setTimeout(function () { if (moved < 8) { dragging = true; send({t: 'btn', b: 'left', act: 'down'}); haptic(); } }, 450);
      }
    }, {passive: false});
    pad.addEventListener('touchmove', function (e) {
      e.preventDefault();
      var c = center(e.touches), dx = c.x - last.x, dy = c.y - last.y;
      last = c;
      moved += Math.abs(dx) + Math.abs(dy);
      dxTot += dx;
      if (e.touches.length === 1) co.move(accel(dx, sens()), accel(dy, sens()));
      else if (e.touches.length === 2) co.scroll(-dx * 2, -dy * 2);
    }, {passive: false});
    pad.addEventListener('touchend', function (e) {
      e.preventDefault();
      if (e.touches.length) { last = center(e.touches); return; }
      clearTimeout(dragTimer);
      if (dragging) { dragging = false; send({t: 'btn', b: 'left', act: 'up'}); fingers = 0; return; }
      var g = classify(fingers, Date.now() - start, moved, dxTot);
      fingers = 0;
      if (g === 'tap') {
        var now = Date.now();
        if (now - lastTap < 300) { send({t: 'click', b: 'left', n: 2}); lastTap = 0; } else { send({t: 'click', b: 'left', n: 1}); lastTap = now; }
        haptic();
      } else if (g === 'right') { send({t: 'click', b: 'right', n: 1}); haptic(); }
      else if (g === 'back') { send(keyMsg('Back')); haptic(); }
    }, {passive: false});
    // a mouse / trackpad on a tablet or a PC browser works the same way
    var mdown = false, mlast = null;
    pad.addEventListener('mousedown', function (e) { mdown = true; mlast = {x: e.clientX, y: e.clientY}; start = Date.now(); moved = 0; });
    root.addEventListener('mousemove', function (e) {
      if (!mdown) return;
      var dx = e.clientX - mlast.x, dy = e.clientY - mlast.y;
      mlast = {x: e.clientX, y: e.clientY}; moved += Math.abs(dx) + Math.abs(dy);
      co.move(dx, dy);
    });
    root.addEventListener('mouseup', function (e) {
      if (!mdown) return;
      mdown = false;
      if (moved < 6 && Date.now() - start < 350) send({t: 'click', b: e.button === 2 ? 'right' : 'left', n: 1});
    });
    pad.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    pad.addEventListener('wheel', function (e) { e.preventDefault(); co.scroll(e.deltaX, e.deltaY); }, {passive: false});
    // tap on the live picture = point there and click
    $('liveimg').addEventListener('click', function (e) {
      var r = e.target.getBoundingClientRect();
      send({t: 'ptrAbs', x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height});
      send({t: 'click', b: 'left', n: 1});
      haptic();
    });
  }

  // ---------- d-pad: buttons, swipes, hold = repeat ----------
  function setupDpad() {
    Array.prototype.forEach.call(document.querySelectorAll('[data-key]'), function (b) {
      var k = b.getAttribute('data-key'), rep = 0, hold = 0;
      function stop() { clearTimeout(hold); clearInterval(rep); }
      b.addEventListener('pointerdown', function (e) {
        e.preventDefault();
        haptic();
        send(keyMsg(k));
        if (/^(Up|Down|Left|Right|VolumeUp|VolumeDown|Backspace)$/.test(k)) {
          hold = setTimeout(function () { rep = setInterval(function () { send({t: 'key', k: k, rep: true}); }, 90); }, 400);
        }
      });
      ['pointerup', 'pointerleave', 'pointercancel'].forEach(function (n) { b.addEventListener(n, stop); });
      b.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); send(keyMsg(k)); } });
    });
    var sw = $('swipe'), sx = 0, sy = 0, st = 0;
    sw.addEventListener('touchstart', function (e) { var p = e.touches[0]; sx = p.clientX; sy = p.clientY; st = Date.now(); }, {passive: true});
    sw.addEventListener('touchend', function (e) {
      var p = e.changedTouches[0], dx = p.clientX - sx, dy = p.clientY - sy;
      if (Math.abs(dx) < 25 && Math.abs(dy) < 25) { if (Date.now() - st < 350) send(keyMsg('Enter')); }
      else if (Math.abs(dx) > Math.abs(dy)) send(keyMsg(dx > 0 ? 'Right' : 'Left'));
      else send(keyMsg(dy > 0 ? 'Down' : 'Up'));
      haptic();
    }, {passive: true});
  }

  // ---------- keyboard ----------
  function readClip() {
    if (NATIVE && NATIVE.clipGet) return Promise.resolve(String(NATIVE.clipGet() || ''));
    if (navigator.clipboard && navigator.clipboard.readText) return navigator.clipboard.readText();
    return Promise.reject(new Error('no clipboard'));
  }
  function writeClip(s) {
    var done = function () { toast(t('copied')); };
    if (NATIVE && NATIVE.clipSet) { NATIVE.clipSet(s); done(); return; }
    if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(s).then(done, function () { fallbackCopy(s); }); return; }
    fallbackCopy(s);
  }
  function fallbackCopy(s) {
    var ta = document.createElement('textarea');
    ta.value = s; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    var ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    ta.remove();
    toast(ok ? t('copied') : t('clip_fail'));
  }
  function setupKeyboard() {
    var ta = $('kb'), timer = 0;
    function flush() {
      timer = 0;
      if (!state.field) return;                         // no field on the TV: sent on Enter as a search
      var op = textOp(kbBase, ta.value, state.field);
      if (op) { send(op); kbBase = ta.value; }
    }
    ta.addEventListener('input', function () {
      if (kbSyncing) return;
      if (!timer) timer = setTimeout(flush, 40);
    });
    ta.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        if (timer) { clearTimeout(timer); flush(); }
        if (state.field) send({t: 'edit', op: 'submit'});
        else if (ta.value.trim()) { send({t: 'search', q: ta.value.trim()}); ta.value = ''; kbBase = ''; }
        else send(keyMsg('Enter'));
      } else if (e.key === 'Backspace' && !ta.value) send(keyMsg('Backspace'));
    });
    ta.addEventListener('blur', function () { if (timer) { clearTimeout(timer); flush(); } });
    bind('kpaste', function () {
      readClip().then(function (s) {
        if (!s) return;
        send({t: 'text', s: s, mode: 'insert'});
        if (state.field) { ta.value = kbBase + s; kbBase = ta.value; }
        toast(t('pasted'));
      }, function () { toast(t('clip_fail')); });
    });
    bind('kcopy', function () { var id = clipId++; clipWait[id] = 1; send({t: 'clip.get', id: id}); });
    bind('kall', function () { send({t: 'edit', op: 'selectAll'}); });
    bind('kclear', function () { send({t: 'edit', op: 'clear'}); ta.value = ''; kbBase = ''; });
    bind('kundo', function () { send({t: 'edit', op: 'undo'}); });
    bind('ksubmit', function () { if (timer) { clearTimeout(timer); flush(); } send({t: 'edit', op: 'submit'}); });
    bind('kprev', function () { send({t: 'focusNext', dir: 'prev'}); });
    bind('knext', function () { send({t: 'focusNext', dir: 'next'}); });
    bind('kvoice', voice);
  }
  function voice() {
    var lang = ({he: 'he-IL', en: 'en-US', ru: 'ru-RU'})[I ? I.lang : 'he'] || 'he-IL';
    var deliver = function (s) {
      if (!s) return;
      if (state.field) send({t: 'text', s: s, mode: 'insert'}); else send({t: 'search', q: s});
      toast(s);
    };
    if (NATIVE && NATIVE.listen) { root.TNRemoteVoice = root.TNRemoteNative_onVoice = deliver; NATIVE.listen(lang); return; }
    var SR = root.SpeechRecognition || root.webkitSpeechRecognition;
    if (!SR) { toast(t('voice_fail')); return; }
    var r = new SR();
    r.lang = lang; r.interimResults = false; r.maxAlternatives = 1;
    r.onresult = function (e) { deliver(e.results[0][0].transcript); };
    r.onerror = function () { toast(t('voice_fail')); };
    $('kvoice').classList.add('rec');
    r.onend = function () { $('kvoice').classList.remove('rec'); };
    r.start();
  }

  // ---------- player ----------
  var seeking = false;
  function setupPlayer() {
    var bar = $('seek');
    bar.addEventListener('input', function () { seeking = true; $('ppos').textContent = fmtTime(bar.value); });
    bar.addEventListener('change', function () { send({t: 'player', op: 'seek', v: Number(bar.value)}); seeking = false; haptic(); });
    bind('pplay', function () { send({t: 'player', op: 'toggle'}); });
    bind('pstop', function () { send({t: 'player', op: 'stop'}); });
    bind('pb30', function () { send({t: 'player', op: 'seekRel', v: -30}); });
    bind('pb10', function () { send({t: 'player', op: 'seekRel', v: -10}); });
    bind('pf10', function () { send({t: 'player', op: 'seekRel', v: 10}); });
    bind('pf30', function () { send({t: 'player', op: 'seekRel', v: 30}); });
    bind('pprev', function () { send({t: 'player', op: 'prev'}); });
    bind('pnext', function () { send({t: 'player', op: 'next'}); });
    bind('pspeed', function () {
      var sp = [1, 1.25, 1.5, 2, 0.75], cur = (state.player && state.player.speed) || 1, i = sp.indexOf(cur);
      send({t: 'player', op: 'speed', v: sp[(i + 1) % sp.length]});
    });
    bind('paudio', function () { send({t: 'player', op: 'audio'}); });
    bind('psub', function () { send({t: 'player', op: 'sub'}); });
    bind('psubai', function () { send({t: 'player', op: 'subAi'}); });
    bind('paspect', function () { send({t: 'player', op: 'aspect'}); });
    var vol = $('vol');
    vol.addEventListener('change', function () { send({t: 'volume', op: 'set', v: Number(vol.value)}); });
    bind('vmute', function () { send({t: 'volume', op: 'mute'}); });
  }

  // ---------- more ----------
  function setupMore() {
    Array.prototype.forEach.call(document.querySelectorAll('[data-nav]'), function (b) {
      b.addEventListener('click', function () { send({t: 'nav', to: b.getAttribute('data-nav')}); haptic(); });
    });
    $('searchform').addEventListener('submit', function (e) {
      e.preventDefault();
      var q = $('searchq').value.trim();
      if (q) { send({t: 'search', q: q}); $('searchq').value = ''; toast(t('sent')); }
    });
    $('linkform').addEventListener('submit', function (e) {
      e.preventDefault();
      var u = $('linkq').value.trim();
      if (/^(https?:\/\/|magnet:|tg:\/\/|stremio:\/\/)/i.test(u)) { send({t: 'open', url: u}); $('linkq').value = ''; toast(t('sent')); }
    });
    bind('linkpaste', function () { readClip().then(function (s) { $('linkq').value = s; }, function () { toast(t('clip_fail')); }); });
    Array.prototype.forEach.call(document.querySelectorAll('[data-view]'), function (b) {
      b.addEventListener('click', function () {
        var mode = b.getAttribute('data-view');
        if (b.id === 'viewtoggle') mode = viewMode === 'off' ? (LS.get('lastview', 'preview') || 'preview') : 'off';
        else if (mode !== 'off') LS.set('lastview', mode);
        setView(mode);
      });
    });
    var sens = $('sens');
    sens.value = LS.get('sens', '1.4');
    sens.addEventListener('change', function () { LS.set('sens', sens.value); });
    var hp = $('haptic');
    hp.checked = LS.get('haptic', '1') === '1';
    hp.addEventListener('change', function () { LS.set('haptic', hp.checked ? '1' : '0'); });
    var q = $('quality');
    q.value = LS.get('q', 'mid');
    q.addEventListener('change', function () { LS.set('q', q.value); if (viewMode !== 'off') setView(viewMode); });
    var lg = $('lang');
    lg.value = I ? I.lang : 'he';
    lg.addEventListener('change', function () { LS.set('lang', lg.value); location.reload(); });
    bind('forget', function () {
      LS.del('key_' + location.host); hostKey = ''; send({t: 'bye'}); closedByUs = true;
      try { ws.close(); } catch (e) { /* closed */ }
      showPair(true); setStatus('off');
    });
  }

  // ---------- pairing ----------
  function showPair(on) { $('pair').hidden = !on; $('main').hidden = on; }
  function setupPair() {
    $('pairform').addEventListener('submit', function (e) {
      e.preventDefault();
      var pin = $('pin').value.replace(/\D/g, '');
      if (!isPin(pin)) { $('pin').focus(); return; }
      LS.set('pin', pin);
      tries = 0;
      showPair(false);
      connect();
    });
  }

  function bind(id, fn) { var b = $(id); if (b) b.addEventListener('click', function (e) { e.preventDefault(); haptic(); fn(); }); }
  function setupTabs() {
    var tabs = document.querySelectorAll('[role=tab]');
    function sel(tab) {
      Array.prototype.forEach.call(tabs, function (x) {
        var on = x === tab;
        x.setAttribute('aria-selected', String(on));
        x.tabIndex = on ? 0 : -1;
        $(x.getAttribute('aria-controls')).hidden = !on;
      });
      LS.set('tab', tab.id);
      if (tab.id === 'tab-keys') setTimeout(function () { $('kb').focus(); }, 50);
    }
    // phone Back (Android RemoteControllerActivity): a tab other than the first goes back to the first one
    root.TNRemoteUI = {back: function () { if (!tabs.length || tabs[0].getAttribute('aria-selected') === 'true') return false; sel(tabs[0]); return true; }};
    Array.prototype.forEach.call(tabs, function (x, i) {
      x.addEventListener('click', function () { sel(x); });
      x.addEventListener('keydown', function (e) {
        var d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
        if (I && I.rtl()) d = -d;
        if (d) { var n = tabs[(i + d + tabs.length) % tabs.length]; n.focus(); sel(n); }
      });
    });
    sel($(LS.get('tab', 'tab-pad')) || tabs[0]);
  }
  function texts() {
    document.documentElement.lang = I ? I.lang : 'he';
    document.documentElement.dir = I && I.rtl() ? 'rtl' : 'ltr';
    document.title = t('title');
    Array.prototype.forEach.call(document.querySelectorAll('[data-t]'), function (el) { el.textContent = t(el.getAttribute('data-t')); });
    Array.prototype.forEach.call(document.querySelectorAll('[data-tl]'), function (el) {
      var s = t(el.getAttribute('data-tl'));
      el.setAttribute('aria-label', s);
      el.title = s;
    });
    Array.prototype.forEach.call(document.querySelectorAll('[data-tp]'), function (el) { el.placeholder = t(el.getAttribute('data-tp')); });
  }
  var wakeLock = null;
  function keepAwake() {
    if (NATIVE && NATIVE.keepScreenOn) { NATIVE.keepScreenOn(true); return; }
    if (navigator.wakeLock && navigator.wakeLock.request && document.visibilityState === 'visible') {
      navigator.wakeLock.request('screen').then(function (l) { wakeLock = l; }, function () { /* refused */ });
    }
  }
  function boot() {
    texts();
    setupTabs(); setupPad(); setupDpad(); setupKeyboard(); setupPlayer(); setupMore(); setupPair();
    if (hashArgs.n) $('host').textContent = hashArgs.n;
    viewMode = LS.get('view', 'off');
    $('live').hidden = viewMode === 'off';
    root.requestAnimationFrame(pump);
    keepAwake();
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible') { keepAwake(); if (!ws || ws.readyState > 1) { tries = 0; connect(); } }
    });
    // a link shared to the remote (PWA share target / the Android app): ?share=<text or url>
    var sp = /[?&](?:share|url|text)=([^&]+)/.exec(location.search);
    if (sp) { try { $('linkq').value = decodeURIComponent(sp[1].replace(/\+/g, ' ')); } catch (e) { /* bad escape */ } }
    // the Android controller screen keeps a link shared to "Send to TV" until read (on load and on 'tn-remote-share')
    var nativeShare = function () {
      try { var v = NATIVE && NATIVE.sharedText ? String(NATIVE.sharedText() || '') : ''; if (v) $('linkq').value = v; } catch (e) { /* no bridge */ }
    };
    nativeShare();
    root.addEventListener('tn-remote-share', nativeShare);
    connect();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
  root.TNRemote = {send: send, state: function () { return state; }};
})(typeof self !== 'undefined' ? self : this);
