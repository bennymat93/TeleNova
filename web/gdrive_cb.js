'use strict';
// The Google sign-in returns here (OAuth implicit flow: the token is in the #fragment, which never reaches a server).
// The fragment is wiped from the address at once. Then one of two things:
//   pop-up flow    the answer goes to the app window that opened this one (same origin only) and this window closes
//   same-tab flow  (no opener: TV browsers, blocked pop-ups) the state is compared with the one the app page kept in
//                  sessionStorage, the token is kept there too (and, 23/12, in this device's localStorage until it runs
//                  out - an hour) and the tab returns to the app's Drive page
// Nothing is logged and nothing is put in an address.
(function () {
  var h = new URLSearchParams(location.hash.slice(1));
  try { history.replaceState(null, '', location.pathname); } catch (e) {}
  var token = h.get('access_token') || '';
  if (!/^[A-Za-z0-9._~+\/-]{20,4096}$/.test(token)) token = '';
  var msg = {type: 'tn_gdrive', state: h.get('state') || '', token: token, expires: Math.max(0, Math.min(86400, Number(h.get('expires_in')) || 0)),
             error: String(h.get('error') || '').slice(0, 80)};
  // the iOS / Android app runs the Google sign-in in the system's own sign-in sheet (Google refuses sign-in inside an
  // app's web view); its requests carry a state starting with 'tnapp-'. The answer goes back to the app by its
  // own address, which closes the sheet and hands the fragment to the page inside the app.
  if (/^tnapp-/.test(msg.state)) {
    var back = 'telenova://gdrive#' + new URLSearchParams({access_token: msg.token, state: msg.state, expires_in: String(msg.expires), error: msg.error}).toString();
    // Chrome (Android) and some browsers ignore a script's jump to an app address without a tap: a button does it
    var p0 = document.querySelector('p'), lang = String(navigator.language || 'en').slice(0, 2);
    var words = {he: '\u05d7\u05d6\u05e8\u05d4 \u05dc\u05d0\u05e4\u05dc\u05d9\u05e7\u05e6\u05d9\u05d4', ru: '\u0412\u0435\u0440\u043d\u0443\u0442\u044c\u0441\u044f \u0432 \u043f\u0440\u0438\u043b\u043e\u0436\u0435\u043d\u0438\u0435', en: 'Back to the app'};
    if (p0) {
      p0.textContent = '';
      var a = document.createElement('a');
      a.href = back; a.textContent = words[lang] || words.en;
      a.style.cssText = 'display:inline-block;padding:14px 26px;border-radius:10px;background:#2b6cff;color:#fff;text-decoration:none;font-size:18px';
      p0.appendChild(a);
      try { a.focus(); } catch (e) {}
    }
    try { location.replace(back); } catch (e) {}
    return;
  }
  var line = document.querySelector('p');
  var opener = null;
  try { opener = window.opener && !window.opener.closed ? window.opener : null; } catch (e) { opener = null; }
  if (opener) {
    try { opener.postMessage(msg, location.origin); } catch (e) {}
    window.close();
    if (line) line.textContent = msg.token ? 'OK' : 'Google Drive: ' + (msg.error || 'no answer');
    return;
  }
  // 23/12: a pop-up that the browser cut off from the app window (no opener: a security policy of a page it showed)
  // still has the app's sessionStorage copy, with tn_gd_mode 'popup'. Its answer goes to the app window over a
  // same-origin channel (web/gdrive.js takes it when the state is the one it asked for), and the pop-up closes. If it
  // cannot close, it goes on as the same-tab flow below (the app opens in it, signed in).
  var mode = '';
  try { mode = sessionStorage.getItem('tn_gd_mode') || ''; sessionStorage.removeItem('tn_gd_mode'); } catch (e) {}
  var handed = false;
  if (mode === 'popup' && typeof BroadcastChannel === 'function') {
    try { var bc = new BroadcastChannel('tn_gdrive'); bc.postMessage(msg); bc.close(); handed = true; } catch (e) {}
  }
  if (handed) { try { window.close(); } catch (e) {} }
  // the same-tab flow
  var want = '';
  try { want = sessionStorage.getItem('tn_gd_state') || ''; sessionStorage.removeItem('tn_gd_state'); } catch (e) {}
  var ok = !!(msg.token && want && msg.state === want);
  if (ok) {
    var kept = JSON.stringify({token: msg.token, until: Date.now() + (msg.expires || 3600) * 1000});
    try { sessionStorage.setItem('tn_gd', kept); } catch (e) { ok = false; }
    try { localStorage.setItem('tn_gd_tok', kept); } catch (e) {}   // 23/12: web/gdrive.js keeps it on this device until it runs out
  }
  if (line) line.textContent = ok ? 'OK' : 'Google Drive: ' + (msg.error || 'no answer');
  // back to the app (the error, when there is one, is a short word of Google's, never the token)
  location.replace('./#/gdrive' + (ok ? '' : '/err=' + encodeURIComponent(msg.error === 'access_denied' ? 'denied' : (msg.error || 'failed').replace(/[^a-z_]/gi, '').slice(0, 30))));
})();
