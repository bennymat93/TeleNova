// TeleNova phone remote - the in-page host agent on the controlled device (docs/PHONE_REMOTE.md 1.5, 1.9). ES2019.
// The page never opens LAN sockets (it lives on https): the native app (Android RemoteServer, iOS/Mac RemoteHost) handles
// the phone's WebSocket, pairing and rate limits, and hands every input message here:
//   native -> page:  window.TNRemoteAgent.onMsg(jsonString)
//   page -> native:  TNShell.remoteOut(jsonString)  (Android)  /  webkit.messageHandlers.tnRemote.postMessage(jsonString)  (iOS/Mac)
// Native-only messages the agent may also get: {t:'state.get'} (send the full state now, e.g. a controller reconnected),
// {t:'controllers', n, names} (how many phones are connected: 0 stops the state reports).
// Keys go through the same keyboard events the TV remote produces (app.js / player.js handle them: no new navigation
// logic here). Text goes into the focused field (or the search field) with input events, so search-as-you-type runs.
// Settings > "Phone remote" (settingsPanel) shows the pairing QR, the 6-digit code and the trusted phones.
// The pure parts are exported for Node (src/qa/web/t_phone_remote*.js) when module.exports exists.
(function (root) {
  'use strict';
  // the controller's key names -> the DOM key names the app already understands (shell_core.js KEY_ALIAS, player.js NAMED)
  var KEYMAP = {Up: 'ArrowUp', Down: 'ArrowDown', Left: 'ArrowLeft', Right: 'ArrowRight', Enter: 'Enter', Back: 'GoBack', Home: 'GoHome',
    Menu: 'ContextMenu', PlayPause: 'MediaPlayPause', Play: 'MediaPlay', Pause: 'MediaPause', Stop: 'MediaStop', FastForward: 'MediaFastForward',
    Rewind: 'MediaRewind', Next: 'MediaTrackNext', Prev: 'MediaTrackPrevious', ChannelUp: 'ChannelUp', ChannelDown: 'ChannelDown',
    Red: 'ColorF0Red', Green: 'ColorF1Green', Yellow: 'ColorF2Yellow', Blue: 'ColorF3Blue', Tab: 'Tab', Escape: 'Escape',
    Backspace: 'Backspace', Delete: 'Delete', VolumeUp: 'AudioVolumeUp', VolumeDown: 'AudioVolumeDown', Mute: 'AudioVolumeMute'};
  var KEYCODE = {ArrowUp: 38, ArrowDown: 40, ArrowLeft: 37, ArrowRight: 39, Enter: 13, Tab: 9, Escape: 27, Backspace: 8, Delete: 46};
  var NAV = {home: '#/', search: '#/hub', live: '#/live', vod: '#/movies', settings: '#/settings', favs: '#/favs', history: '#/history'};
  var TEXT_KINDS = {text: 1, search: 1, url: 1, email: 1, tel: 1, number: 1, password: 1, '': 1};

  function keyName(k) { return Object.prototype.hasOwnProperty.call(KEYMAP, k) ? KEYMAP[k] : ''; }
  function isEditable(el) {
    if (!el || !el.tagName) return false;
    var tag = String(el.tagName).toUpperCase();
    if (tag === 'TEXTAREA') return !el.readOnly && !el.disabled;
    if (tag === 'INPUT') return !el.readOnly && !el.disabled && Object.prototype.hasOwnProperty.call(TEXT_KINDS, String(el.type || '').toLowerCase());
    return !!el.isContentEditable;
  }
  function fieldKind(el) {
    if (!el || String(el.tagName).toUpperCase() !== 'INPUT') return 'text';
    var ty = String(el.type || 'text').toLowerCase();
    return /^(search|url|number|password)$/.test(ty) ? ty : 'text';
  }
  // the TV's field as the phone sees it; a password is never sent (spec 1.4.7)
  function fieldInfo(el) {
    if (!isEditable(el)) return null;
    var kind = fieldKind(el), ce = !!el.isContentEditable && !('value' in el);
    var v = ce ? String(el.textContent || '') : String(el.value || '');
    var s = typeof el.selectionStart === 'number' ? el.selectionStart : v.length, e = typeof el.selectionEnd === 'number' ? el.selectionEnd : v.length;
    return {value: kind === 'password' ? (v ? '•••' : '') : v, selStart: kind === 'password' ? 0 : s, selEnd: kind === 'password' ? 0 : e, kind: kind,
      placeholder: String(el.placeholder || el.getAttribute && el.getAttribute('aria-label') || ''), multiline: String(el.tagName).toUpperCase() === 'TEXTAREA' || ce};
  }
  function fire(el, type, init) {
    var Ev = type === 'input' && root.InputEvent ? root.InputEvent : root.Event, ev;
    try { ev = new Ev(type, Object.assign({bubbles: true, cancelable: type !== 'input'}, init || {})); } catch (e) { ev = {type: type}; }
    if (el.dispatchEvent) el.dispatchEvent(ev);
  }
  // insert at the caret (replacing the selection) or replace the whole value; fires the events the app listens to
  function insertText(el, s, mode) {
    s = String(s == null ? '' : s);
    if (el.isContentEditable && !('value' in el)) {
      var doc = el.ownerDocument || root.document;
      if (mode === 'replace' && doc && doc.execCommand) doc.execCommand('selectAll', false);
      if (doc && doc.execCommand && doc.execCommand('insertText', false, s)) return true;
      el.textContent = mode === 'replace' ? s : String(el.textContent || '') + s;
      fire(el, 'input', {inputType: 'insertText', data: s});
      return true;
    }
    var v = String(el.value || ''), max = typeof el.maxLength === 'number' && el.maxLength > 0 ? el.maxLength : 0, start, end;
    if (mode === 'replace') { start = 0; end = v.length; }
    else {
      start = typeof el.selectionStart === 'number' ? el.selectionStart : v.length;
      end = typeof el.selectionEnd === 'number' ? el.selectionEnd : v.length;
    }
    if (max && v.length - (end - start) + s.length > max) s = s.slice(0, Math.max(0, max - (v.length - (end - start))));
    if (typeof el.setRangeText === 'function' && el.type !== 'number' && el.type !== 'email') {
      try { el.setRangeText(s, start, end, 'end'); }
      catch (e) { el.value = v.slice(0, start) + s + v.slice(end); }
    } else {
      el.value = v.slice(0, start) + s + v.slice(end);
      try { el.selectionStart = el.selectionEnd = start + s.length; } catch (e) { /* number inputs */ }
    }
    fire(el, 'compositionend', {data: s});
    fire(el, 'input', {inputType: mode === 'replace' ? 'insertReplacementText' : 'insertText', data: s});
    fire(el, 'change');
    return true;
  }
  function selectedText(el) {
    if (!el) return '';
    if (fieldKind(el) === 'password') return '';
    if (typeof el.value === 'string') {
      var s = el.selectionStart, e = el.selectionEnd;
      return typeof s === 'number' && e > s ? el.value.slice(s, e) : el.value;
    }
    var sel = root.getSelection && root.getSelection();
    return sel && String(sel) ? String(sel) : String(el.textContent || '');
  }
  function editOp(el, op) {
    if (!el) return false;
    var v = typeof el.value === 'string' ? el.value : null;
    switch (op) {
      case 'selectAll': if (el.select) el.select(); else if (el.setSelectionRange && v !== null) el.setSelectionRange(0, v.length); return true;
      case 'clear': return insertText(el, '', 'replace');
      case 'cut': { var cs = selectedText(el); if (v !== null && el.selectionEnd > el.selectionStart) insertText(el, '', 'insert'); else insertText(el, '', 'replace'); return cs; }
      case 'undo': { var d = el.ownerDocument || root.document; return !!(d && d.execCommand && d.execCommand('undo', false)); }
      case 'submit': {
        fireKey(el, 'Enter');
        var form = el.form || (el.closest && el.closest('form'));
        if (form) { if (form.requestSubmit) form.requestSubmit(); else fire(form, 'submit'); }
        return true;
      }
      default: return false;
    }
  }
  function fireKey(target, key, act) {
    var KE = root.KeyboardEvent || root.Event, init = {key: key, bubbles: true, cancelable: true, keyCode: KEYCODE[key] || 0, which: KEYCODE[key] || 0};
    var types = act === 'down' ? ['keydown'] : act === 'up' ? ['keyup'] : ['keydown', 'keyup'], used = false;
    types.forEach(function (ty) {
      var ev;
      try { ev = new KE(ty, init); } catch (e) { ev = {type: ty, key: key}; }
      if (target && target.dispatchEvent && !target.dispatchEvent(ev)) used = true;
    });
    return used;
  }
  function normRect(r, vw, vh) {
    if (!r || !vw || !vh) return null;
    var c = function (n) { return Math.round(Math.max(0, Math.min(1, n)) * 1000) / 1000; };
    return [c(r.left / vw), c(r.top / vh), c(r.width / vw), c(r.height / vh)];
  }
  // the top-level keys whose JSON changed (null = nothing to send)
  function diffState(prev, next) {
    var out = null, k, keys = {};
    prev = prev || {}; next = next || {};
    for (k in prev) keys[k] = 1;
    for (k in next) keys[k] = 1;
    for (k in keys) {
      if (JSON.stringify(prev[k] === undefined ? null : prev[k]) !== JSON.stringify(next[k] === undefined ? null : next[k])) {
        out = out || {};
        out[k] = next[k] === undefined ? null : next[k];
      }
    }
    return out;
  }
  function pairUrl(info) {
    if (!info || !info.ip || !info.port) return '';
    var host = /:/.test(info.ip) ? '[' + info.ip + ']' : info.ip;
    return 'http://' + host + ':' + info.port + '/r/#p=' + encodeURIComponent(info.token || '') + (info.name ? '&n=' + encodeURIComponent(info.name) : '');
  }
  function screenOf(hash) {
    var h = String(hash || '').replace(/^#\/?/, '').split('/')[0];
    if (!h) return 'home';
    if (/^(search|hub)$/.test(h)) return 'search';
    if (/^(live|channels|epg)$/.test(h)) return 'live';
    if (/^(movies|tv|vod|title|series)$/.test(h)) return 'vod';
    if (h === 'settings') return 'settings';
    if (h === 'play' || h === 'player') return 'player';
    return 'other';
  }
  // cursor position kept by the agent when native does not draw one (iOS/Mac, plain browser tests): 0..1
  function moveCursor(cur, dx, dy, vw, vh) {
    return {x: Math.max(0, Math.min(1, cur.x + dx / Math.max(1, vw))), y: Math.max(0, Math.min(1, cur.y + dy / Math.max(1, vh)))};
  }
  // "192.168.1.20:47900" / "http://10.0.0.5:47901/r/" -> the TV's remote page; only private / Tailscale addresses
  function hostUrl(s) {
    var m = /^\s*(?:http:\/\/)?((?:\d{1,3}\.){3}\d{1,3})(?::(\d{2,5}))?(?:\/.*)?\s*$/.exec(String(s || ''));
    if (!m) return '';
    var o = m[1].split('.').map(Number), port = Number(m[2] || 47900);
    if (o.some(function (n) { return n > 255; }) || port < 1 || port > 65535) return '';
    var priv = o[0] === 10 || (o[0] === 172 && o[1] >= 16 && o[1] <= 31) || (o[0] === 192 && o[1] === 168) || (o[0] === 169 && o[1] === 254) || (o[0] === 100 && o[1] >= 64 && o[1] <= 127);
    return priv ? 'http://' + m[1] + ':' + port + '/r/' : '';
  }
  var Pure = {hostUrl: hostUrl, KEYMAP: KEYMAP, keyName: keyName, isEditable: isEditable, fieldInfo: fieldInfo, insertText: insertText, editOp: editOp, selectedText: selectedText,
    fireKey: fireKey, normRect: normRect, diffState: diffState, pairUrl: pairUrl, screenOf: screenOf, moveCursor: moveCursor};
  if (typeof module === 'object' && module.exports && typeof root.document === 'undefined') { module.exports = Pure; return; }

  // ---------- in the page ----------
  var doc = root.document;
  var L = function (o) { var l = (root.cfg && root.cfg.lang) || doc.documentElement.lang || 'he'; return o[l] || o.en; };
  var active = 0, last = {}, timer = 0, lastSent = 0, cur = {x: 0.5, y: 0.5}, curEl = null, curHide = 0, dragging = false, names = [];
  var native = !!(root.TNShell && root.TNShell.remoteOut);

  function out(m) {
    var s = JSON.stringify(m);
    try {
      if (root.TNShell && root.TNShell.remoteOut) root.TNShell.remoteOut(s);
      else if (root.webkit && root.webkit.messageHandlers && root.webkit.messageHandlers.tnRemote) root.webkit.messageHandlers.tnRemote.postMessage(s);
    } catch (e) { /* the host went away */ }
  }
  function focused() {
    var a = doc.activeElement;
    while (a && a.shadowRoot && a.shadowRoot.activeElement) a = a.shadowRoot.activeElement;
    return a && a !== doc.body ? a : null;
  }
  function labelOf(el) {
    if (!el) return '';
    var s = (el.getAttribute && (el.getAttribute('aria-label') || el.getAttribute('title'))) || el.innerText || el.textContent || el.alt || '';
    return String(s).replace(/\s+/g, ' ').trim().slice(0, 120);
  }
  function roleOf(el) {
    var tag = String(el.tagName).toUpperCase();
    if (tag === 'TEXTAREA') return 'textarea';
    if (tag === 'INPUT') return 'input';
    if (tag === 'SELECT') return 'select';
    if (el.classList && (el.classList.contains('card') || el.classList.contains('tile'))) return 'item';
    return 'button';
  }
  function video() {
    var v = doc.querySelectorAll('video'), i;
    for (i = 0; i < v.length; i++) if (v[i].currentSrc || v[i].src) return v[i];
    return null;
  }
  function playerState() {
    var v = video();
    if (!v) return null;
    var tracks = [], i;
    try { for (i = 0; i < v.textTracks.length; i++) tracks.push({id: i, label: v.textTracks[i].label || v.textTracks[i].language || String(i + 1), on: v.textTracks[i].mode === 'showing'}); } catch (e) { /* none */ }
    var title = doc.querySelector('.player-title, .ptitle, [data-player-title]');
    return {state: v.ended ? 'idle' : v.paused ? 'paused' : v.readyState < 3 ? 'buffering' : 'playing', pos: Math.round(v.currentTime || 0),
      dur: isFinite(v.duration) ? Math.round(v.duration) : 0, title: title ? labelOf(title) : doc.title, subs: tracks, audio: [], speed: v.playbackRate || 1};
  }
  function buildState() {
    var f = focused(), vw = root.innerWidth || 1, vh = root.innerHeight || 1;
    var h1 = doc.querySelector('h1, .page-title, header h2');
    var st = {screen: screenOf(root.location.hash), title: h1 ? labelOf(h1) : doc.title, hash: String(root.location.hash || ''),
      focus: f ? {label: labelOf(f), role: roleOf(f), rect: normRect(f.getBoundingClientRect(), vw, vh)} : null,
      field: fieldInfo(f), player: playerState()};
    if (st.player && st.screen !== 'player') st.screen = 'player';
    if (doc.querySelector('[role=dialog]:not([hidden]), dialog[open]')) st.screen = 'dialog';
    return st;
  }
  function report(full) {
    if (!active) return;
    var now = Date.now();
    if (!full && now - lastSent < 33) { if (!timer) timer = setTimeout(function () { timer = 0; report(false); }, 33 - (now - lastSent)); return; }
    lastSent = now;
    var st = buildState();
    if (full) { out(Object.assign({t: 'state'}, st)); last = st; return; }
    var d = diffState(last, st);
    last = st;
    if (d) out(Object.assign({t: 'statePatch'}, d));
  }
  var schedule = function () { report(false); };
  var mo = null, ticker = 0;
  function start() {
    if (active) return;
    active = 1;
    doc.addEventListener('focusin', schedule, true);
    doc.addEventListener('focusout', schedule, true);
    doc.addEventListener('input', schedule, true);
    doc.addEventListener('selectionchange', schedule, true);
    root.addEventListener('hashchange', schedule);
    ['play', 'pause', 'seeked', 'ratechange', 'loadedmetadata', 'ended', 'waiting', 'playing'].forEach(function (n) { doc.addEventListener(n, schedule, true); });
    if (root.MutationObserver) { mo = new MutationObserver(schedule); mo.observe(doc.body, {childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'hidden', 'open']}); }
    ticker = setInterval(function () { if (video()) schedule(); }, 1000);        // the playback position
  }
  function stop() {
    active = 0;
    doc.removeEventListener('focusin', schedule, true);
    doc.removeEventListener('focusout', schedule, true);
    doc.removeEventListener('input', schedule, true);
    doc.removeEventListener('selectionchange', schedule, true);
    root.removeEventListener('hashchange', schedule);
    if (mo) { mo.disconnect(); mo = null; }
    clearInterval(ticker);
    hideCursor();
  }

  // ---------- text ----------
  function textTarget() {
    var f = focused();
    if (isEditable(f)) return f;
    var s = doc.querySelector('input[type=search]:not([hidden]), #q, .searchbox input, input[name=q]');
    if (s && s.offsetParent !== null) { s.focus(); return s; }
    return null;
  }

  // ---------- pointer fallback (no native cursor) ----------
  function ensureCursor() {
    if (curEl) return curEl;
    curEl = doc.createElement('div');
    curEl.setAttribute('aria-hidden', 'true');
    curEl.style.cssText = 'position:fixed;left:0;top:0;width:24px;height:24px;margin:-3px 0 0 -3px;pointer-events:none;z-index:2147483647;transition:opacity .3s;' +
      'background:no-repeat center/contain url("data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M3 2l16 10-7 1.5L8 21z" fill="#fff" stroke="#000" stroke-width="1.5"/></svg>') + '")';
    doc.body.appendChild(curEl);
    return curEl;
  }
  function showCursor() {
    var c = ensureCursor();
    c.style.transform = 'translate(' + Math.round(cur.x * root.innerWidth) + 'px,' + Math.round(cur.y * root.innerHeight) + 'px)';
    c.style.opacity = '1';
    clearTimeout(curHide);
    curHide = setTimeout(hideCursor, 5000);
    out({t: 'cursor', x: cur.x, y: cur.y, visible: true});
  }
  function hideCursor() { if (curEl) curEl.style.opacity = '0'; }
  function atCursor() { return doc.elementFromPoint(cur.x * root.innerWidth, cur.y * root.innerHeight); }
  function mouse(type, el, button) {
    var x = cur.x * root.innerWidth, y = cur.y * root.innerHeight, ev;
    try { ev = new root.MouseEvent(type, {bubbles: true, cancelable: true, clientX: x, clientY: y, button: button || 0, view: root}); } catch (e) { return; }
    el.dispatchEvent(ev);
  }
  function click(b, n) {
    var el = atCursor();
    if (!el) return;
    if (b === 'right') { mouse('contextmenu', el, 2); fireKey(focused() || doc.body, 'ContextMenu'); return; }
    if (el.focus) try { el.focus({preventScroll: true}); } catch (e) { el.focus(); }
    mouse('mousedown', el); mouse('mouseup', el);
    if (el.click) el.click(); else mouse('click', el);
    if (n === 2) mouse('dblclick', el);
  }
  function scrollAt(dx, dy) {
    var el = atCursor() || doc.scrollingElement;
    while (el && el !== doc.body) {
      var cs = root.getComputedStyle(el);
      if ((/(auto|scroll)/.test(cs.overflowY) && el.scrollHeight > el.clientHeight && dy) || (/(auto|scroll)/.test(cs.overflowX) && el.scrollWidth > el.clientWidth && dx)) break;
      el = el.parentElement;
    }
    (el && el !== doc.body ? el : doc.scrollingElement || doc.documentElement).scrollBy({left: dx, top: dy, behavior: 'auto'});
  }

  // ---------- player / volume / nav ----------
  function player(op, v) {
    var vid = video();
    var key = {play: 'Play', pause: 'Pause', toggle: 'PlayPause', stop: 'Stop', next: 'Next', prev: 'Prev'}[op];
    if (vid) {
      if (op === 'seek') { vid.currentTime = Math.max(0, Number(v) || 0); return; }
      if (op === 'seekRel') { vid.currentTime = Math.max(0, vid.currentTime + (Number(v) || 0)); return; }
      if (op === 'speed') { vid.playbackRate = Number(v) || 1; return; }
      if (op === 'toggle') { if (vid.paused) vid.play(); else vid.pause(); return; }
      if (op === 'play') { vid.play(); return; }
      if (op === 'pause') { vid.pause(); return; }
      if (op === 'sub') {
        var tt = vid.textTracks, i, on = -1;
        for (i = 0; i < tt.length; i++) if (tt[i].mode === 'showing') on = i;
        for (i = 0; i < tt.length; i++) tt[i].mode = i === (on + 1 >= tt.length ? -1 : on + 1) ? 'showing' : 'disabled';
        return;
      }
    }
    if (op === 'subAi') { root.dispatchEvent(new CustomEvent('tn-remote-player', {detail: {op: op}})); return; }
    if (key) fireKey(focused() || doc.body, keyName(key));
    else root.dispatchEvent(new CustomEvent('tn-remote-player', {detail: {op: op, v: v}}));
  }
  function nav(to) {
    to = String(to || '');
    if (Object.prototype.hasOwnProperty.call(NAV, to)) root.location.hash = NAV[to];
    else if (/^#\/[\w\/%.-]*$/.test(to)) root.location.hash = to;
  }
  function openLink(url) {
    url = String(url || '');
    var kind = /^magnet:/i.test(url) ? 'magnet' : /^stremio:/i.test(url) ? 'stremio' : /^https?:\/\//i.test(url) ? 'media' : '';
    if (!kind) return;
    root.dispatchEvent(new CustomEvent('tn-open-link', {detail: {url: url, kind: kind}, cancelable: true}));
  }

  // ---------- the entry ----------
  function onMsg(json) {
    var m;
    try { m = typeof json === 'string' ? JSON.parse(json) : json; } catch (e) { return; }
    if (!m || typeof m.t !== 'string') return;
    if (m.t === 'controllers') {
      // Android sends {list:[{cid,name}]}, others {n, names}
      if (Array.isArray(m.list)) { names = m.list.map(function (c) { return String((c && c.name) || ''); }); m.n = m.list.length; }
      else names = Array.isArray(m.names) ? m.names.map(String) : [];
      if ((m.n | 0) > 0) { if (!active) { start(); greet(); } } else stop();
      return;
    }
    if (!active) { start(); greet(); }
    var t = focused(), tgt;
    switch (m.t) {
      case 'hello': case 'state.get': report(true); break;
      case 'key': {
        var k = keyName(m.k);
        if (!k) break;
        if (k === 'GoHome') { nav('home'); break; }
        if ((k === 'Backspace' || k === 'Delete') && isEditable(t) && !m.act && typeof t.selectionStart === 'number' && t.setSelectionRange) {
          var s0 = t.selectionStart, e0 = t.selectionEnd, n0 = String(t.value || '').length;
          if (e0 === s0) {
            if (k === 'Backspace' && s0 > 0) t.setSelectionRange(s0 - 1, e0);
            else if (k === 'Delete' && e0 < n0) t.setSelectionRange(s0, e0 + 1);
            else break;
          }
          insertText(t, '', 'insert');
          break;
        }
        fireKey(t || doc.body, k, m.act === 'down' || m.act === 'up' ? m.act : '');
        break;
      }
      case 'text': tgt = textTarget(); if (tgt) insertText(tgt, m.s, m.mode === 'replace' ? 'replace' : 'insert'); else nav('search'); break;
      case 'edit': {
        tgt = isEditable(t) ? t : textTarget();
        if (!tgt) break;
        if (m.op === 'copy' || m.op === 'cut') { var cp = m.op === 'cut' ? editOp(tgt, 'cut') : selectedText(tgt); out({t: 'clip', id: m.id || 0, s: String(cp || '')}); }
        else editOp(tgt, m.op);
        break;
      }
      case 'clip.get': out({t: 'clip', id: m.id || 0, s: selectedText(t || textTarget())}); break;
      case 'focusNext': fireKey(t || doc.body, m.dir === 'prev' ? 'ArrowUp' : 'ArrowDown'); break;
      case 'ptr': cur = moveCursor(cur, Number(m.dx) || 0, Number(m.dy) || 0, root.innerWidth, root.innerHeight); showCursor(); if (dragging) mouse('mousemove', atCursor() || doc.body); break;
      case 'ptrAbs': cur = {x: Math.max(0, Math.min(1, Number(m.x) || 0)), y: Math.max(0, Math.min(1, Number(m.y) || 0))}; showCursor(); break;
      case 'click': click(m.b, m.n); break;
      case 'btn': dragging = m.act === 'down'; mouse(dragging ? 'mousedown' : 'mouseup', atCursor() || doc.body); break;
      case 'scroll': scrollAt((Number(m.dx) || 0) * (m.mode === 'line' ? 40 : 1), (Number(m.dy) || 0) * (m.mode === 'line' ? 40 : 1)); break;
      case 'player': player(m.op, m.v); report(false); break;
      case 'volume': {
        var vv = video();
        if (vv && m.op === 'set') vv.volume = Math.max(0, Math.min(1, (Number(m.v) || 0) / 15));
        else if (vv && m.op === 'mute') vv.muted = !vv.muted;
        else fireKey(t || doc.body, keyName(m.op === 'up' ? 'VolumeUp' : m.op === 'down' ? 'VolumeDown' : 'Mute'));
        break;
      }
      case 'open': openLink(m.url); break;
      case 'nav': nav(m.to); break;
      case 'search': if (m.q) root.location.hash = '#/search/' + encodeURIComponent(String(m.q).slice(0, 200)); break;
      case 'bye': break;
      default: break;
    }
  }
  function greet() {
    if (typeof root.toast === 'function') {
      try { root.toast(L({he: 'טלפון התחבר כשלט', en: 'A phone is connected as a remote', ru: 'Телефон подключён как пульт'}) + (names[0] ? ': ' + names[0] : '')); } catch (e) { /* no toast */ }
    }
  }

  // ---------- Settings > Phone remote ----------
  // Android TNShell.remoteInfo() and Apple TeleNovaNative.remote.info() both answer a Promise of
  // {on, always, ip, port, token, pin, trusted, ...}; 'enabled' is kept as the panel's name for 'on'
  function norm(o) {
    if (typeof o === 'string') { try { o = JSON.parse(o || '{}'); } catch (e) { o = null; } }
    if (!o || typeof o !== 'object') return null;
    o.enabled = !!(o.on || o.enabled);
    return o;
  }
  function apple() { var N = root.TeleNovaNative; return N && N.remote && N.remote.info ? N.remote : null; }
  function hasHost() { return !!((root.TNShell && root.TNShell.remoteInfo) || apple()); }
  function info() {
    try {
      var r = root.TNShell && root.TNShell.remoteInfo ? root.TNShell.remoteInfo() : (apple() ? apple().info() : null);
      return Promise.resolve(r).then(norm, function () { return null; });
    } catch (e) { return Promise.resolve(null); }
  }
  function enable(on, always) {
    if (root.TNShell && root.TNShell.remoteEnable) return Promise.resolve(root.TNShell.remoteEnable(on, always));
    var A = apple();
    if (A) return Promise.resolve(on ? A.start({always: !!always}) : A.stop());
    return Promise.resolve(null);
  }
  function revoke(id) {
    if (root.TNShell && root.TNShell.remoteRevoke) return Promise.resolve(root.TNShell.remoteRevoke(id));
    var A = apple();
    return Promise.resolve(A && A.revoke ? A.revoke(id) : null);
  }
  function renew() {
    if (root.TNShell && root.TNShell.remoteNewCode) return Promise.resolve(root.TNShell.remoteNewCode());
    var A = apple();
    // Android: a fresh token/PIN comes with re-enabling the server
    if (A && A.renew) return Promise.resolve(A.renew());
    return enable(true, false);
  }
  function el(tag, cls, text) { var e = doc.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; }
  function loadQr() {
    if (root.TNQR) return Promise.resolve(root.TNQR);
    return new Promise(function (res, rej) {
      var s = doc.createElement('script');
      s.src = 'remote/qr.js';
      s.onload = function () { if (root.TNQR) res(root.TNQR); else rej(new Error('qr')); };
      s.onerror = rej;
      doc.head.appendChild(s);
    });
  }
  function settingsPanel(group) {
    var T = function (o) { return L(o); };
    var h = el('h2', '', T({he: 'שלט מהטלפון', en: 'Phone remote', ru: 'Пульт с телефона'}));
    group.append(h);
    if (!hasHost()) {
      // this device cannot be controlled (plain browser / Windows): explain, and how to use it as the remote instead
      group.append(el('p', 'hint', T({
        he: 'כדי לשלוט במכשיר הזה מהטלפון צריך את אפליקציית TeleNova לאנדרואיד או ל-Apple. בטלוויזיה: הגדרות > שלט מהטלפון > סרקו את הקוד בטלפון. כל דפדפן בטלפון, בטאבלט או במחשב יכול לשמש שלט - מקלדת עם העתקה והדבקה, משטח מגע כמו במחשב נייד, נגן ותצוגה חיה.',
        en: 'To control this device from a phone you need the TeleNova app for Android or Apple. On the TV: Settings > Phone remote > scan the code with the phone. Any browser on a phone, tablet or computer can be the remote - keyboard with copy and paste, laptop-style touchpad, player and live view.',
        ru: 'Чтобы управлять этим устройством с телефона, нужно приложение TeleNova для Android или Apple. На ТВ: Настройки > Пульт с телефона > отсканируйте код телефоном. Пультом может быть любой браузер на телефоне, планшете или компьютере - клавиатура с копированием и вставкой, тачпад как в ноутбуке, плеер и живой экран.'})));
      if (root.TNShell && root.TNShell.remoteController) {
        var b = el('button', 'btn', T({he: 'השתמש במכשיר הזה כשלט לטלוויזיה', en: 'Use this device as a TV remote', ru: 'Использовать как пульт для ТВ'}));
        b.onclick = function () { root.TNShell.remoteController(); };
        group.append(b);
      }
      // the TV's address (shown on its Phone remote screen), kept so a shared link can be sent to the TV later
      var row = el('div', 'setrow'), inp = el('input', '', ''), go = el('button', 'btn', T({he: 'פתיחת השלט', en: 'Open the remote', ru: 'Открыть пульт'}));
      inp.type = 'text'; inp.dir = 'ltr'; inp.inputMode = 'url'; inp.placeholder = '192.168.1.20:47900';
      inp.setAttribute('aria-label', T({he: 'כתובת הטלוויזיה', en: 'TV address', ru: 'Адрес ТВ'}));
      inp.value = lastHost();
      go.onclick = function () { var u = hostUrl(inp.value); if (u) { saveHost(inp.value); root.location.href = u; } };
      row.append(inp, go);
      group.append(row);
      return;
    }
    var box = el('div', 'setlist');
    group.append(box);
    var sw = el('button', 'btn', '');
    var inf = {enabled: false};
    var paint = function () {
      info().then(function (r) { if (r) inf = r; draw(); });
    };
    var draw = function () {
      box.textContent = '';
      sw.textContent = inf.enabled ? T({he: 'כיבוי השלט מהטלפון', en: 'Turn the phone remote off', ru: 'Выключить пульт с телефона'})
        : T({he: 'הפעלת השלט מהטלפון', en: 'Turn the phone remote on', ru: 'Включить пульт с телефона'});
      box.append(sw);
      if (!inf.enabled) return;
      var url = pairUrl(inf);
      var qr = el('div', 'remote-qr');
      qr.style.cssText = 'width:min(60vw,280px);margin:12px auto;background:#fff;padding:8px;border-radius:12px';
      box.append(qr);
      loadQr().then(function (Q) {
        // the SVG is built from numbers only (no page text inside): safe to parse
        qr.innerHTML = Q.svg(url, {ecl: 'M', label: T({he: 'קוד QR לחיבור הטלפון', en: 'QR code to connect the phone', ru: 'QR-код для подключения телефона'})});
      }, function () { qr.textContent = url; });
      box.append(el('p', 'hint', T({he: 'סרקו במצלמת הטלפון. או פתחו בדפדפן את הכתובת והקלידו את הקוד:', en: 'Scan with the phone camera. Or open the address in a browser and type the code:', ru: 'Отсканируйте камерой телефона. Или откройте адрес в браузере и введите код:'})));
      var pin = el('p', '', '');
      pin.style.cssText = 'font-size:2em;letter-spacing:.3em;text-align:center;direction:ltr;font-variant-numeric:tabular-nums';
      pin.textContent = String(inf.pin || '');
      box.append(pin);
      var addr = el('p', 'hint', 'http://' + inf.ip + ':' + inf.port + '/r/');
      addr.style.direction = 'ltr';
      box.append(addr);
      var tr = Array.isArray(inf.trusted) ? inf.trusted : [];
      box.append(el('h3', '', T({he: 'טלפונים מאושרים', en: 'Trusted phones', ru: 'Доверенные телефоны'}) + ' (' + tr.length + ')'));
      tr.forEach(function (c) {
        var row = el('div', 'setrow');
        row.append(el('span', '', String(c.name || c.id) + (c.online ? ' ●' : '')));
        {
          var x = el('button', 'btn ghost', T({he: 'הסרה', en: 'Remove', ru: 'Удалить'}));
          x.onclick = function () { revoke(String(c.id)).then(paint, paint); };
          row.append(x);
        }
        box.append(row);
      });
      var nb = el('button', 'btn ghost', T({he: 'קוד חדש', en: 'New code', ru: 'Новый код'}));
      nb.onclick = function () { renew().then(paint, paint); };
      box.append(nb);
    };
    sw.onclick = function () { enable(!inf.enabled, !!inf.always).then(paint, paint); };
    paint();
    // the code lasts 5 minutes: refresh while the screen is open
    var iv = setInterval(function () { if (!group.isConnected) { clearInterval(iv); return; } if (inf.enabled) paint(); }, 60000);
  }

  function lastHost() { try { return localStorage.getItem('tnr_lasthost') || ''; } catch (e) { return ''; } }
  function saveHost(v) { try { localStorage.setItem('tnr_lasthost', String(v).trim()); } catch (e) { /* private mode */ } }
  // PWA share target (manifest share_target -> ./?text=..&url=..): a link shared to the app on a phone goes to the TV's
  // remote page (http, the TV itself), which offers "Send to TV"
  function shareIn() {
    var q = String(root.location.search || ''), m = /[?&](?:url|text)=([^&]+)/.exec(q);
    if (!m) return;
    var s = '';
    try { s = decodeURIComponent(m[1].replace(/\+/g, ' ')); } catch (e) { return; }
    var link = (/(magnet:\?[^\s]+|https?:\/\/[^\s]+)/i.exec(s) || [])[1];
    var u = link && hostUrl(lastHost());
    if (u) { root.location.href = u + '?share=' + encodeURIComponent(link); return; }
    // 29/12: no TV known yet - a shared magnet plays here (sources.playMagnet, its one-time notice included); before, a
    // link shared to the app without a TV was dropped. Other links are left alone.
    if (link && /^magnet:\?/i.test(link)) {
      var tries = 0, iv = setInterval(function () {
        var TN = root.TN;
        if (++tries > 40) { clearInterval(iv); return; }
        if (!TN || typeof TN.provider !== 'function') return;
        clearInterval(iv);
        Promise.resolve(TN.provider('sources')).then(function (S) { if (S && S.playMagnet) S.playMagnet(link); }).catch(function () {});
      }, 250);
    }
  }
  root.TNRemoteAgent = {onMsg: onMsg, settingsPanel: settingsPanel, state: buildState, active: function () { return !!active; }, native: native, pure: Pure};
  if (!native) { try { shareIn(); } catch (e) { /* bad link */ } }
})(typeof self !== 'undefined' ? self : this);
