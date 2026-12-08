// V10: injected by the Android app right AFTER shell.js (document start, the site's own origin only). Additive: it
// never changes what shell.js defines, it only adds
//   TeleNovaNative.device  - the device profile (DeviceProfile.java toJson: {v:1, type, cls, tv, confidence, input,
//                            inputs, form, folded, scale, touchMin, screen, safe, insets, policy, reasons, build})
//   window 'tn-device'     - CustomEvent, detail = the new profile, after rotation / fold / display / insets changes
//   window.TNNativeHR      - the native heart-rate bridge of web/sleep.js (contract: src/qa/web/sleep/ANDROID.md),
//                            only where the device has Bluetooth LE
// The app writes window.__tnDevInit (and __tnHrOk) in front of this text; later values come through __tnDev(json).
(function () {
  'use strict';
  if (window.__tnDev) return;
  var dev = window.__tnDevInit || null;
  function put() {
    var N = window.TeleNovaNative;
    if (!N || !dev) return;
    try { Object.defineProperty(N, 'device', {get: function () { return dev; }, configurable: true, enumerable: true}); }
    catch (e) { try { N.device = dev; } catch (x) { /* frozen */ } }
  }
  window.__tnDev = function (d) {
    if (!d || d.v !== 1) return;
    dev = d;
    put();
    try { window.dispatchEvent(new CustomEvent('tn-device', {detail: d})); } catch (e) { /* old engine */ }
  };
  put();

  function post(o) { var B = window.TNAndroid; if (B) { try { B.postMessage(JSON.stringify(o)); } catch (e) { /* page leaving */ } } }
  if (!window.__tnHrOk) return;
  var onS = null, onSt = null, pend = null;
  window.__tnhr = function (j) { if (onS) { try { onS(j); } catch (e) { /* page code */ } } };
  window.__tnhrs = function (j) { if (onSt) { try { onSt(j); } catch (e) { /* page code */ } } };
  window.__tnhrStart = function (ok, j) {
    var p = pend; pend = null;
    if (!p) return;
    if (ok) p.res(j || {name: 'HR sensor'}); else p.rej(new Error((j && j.error) || 'hr'));
  };
  window.TNNativeHR = {
    available: function () { return !!window.TNAndroid; },
    start: function (sample, status) {
      return new Promise(function (res, rej) {
        if (!window.TNAndroid) return rej(new Error('no_bridge'));
        if (pend) pend.rej(new Error('replaced'));
        pend = {res: res, rej: rej};
        onS = typeof sample === 'function' ? sample : null;
        onSt = typeof status === 'function' ? status : null;
        post({t: 'hr-start'});
      });
    },
    stop: function () { onS = onSt = null; if (pend) { pend.rej(new Error('stopped')); pend = null; } post({t: 'hr-stop'}); }
  };
})();
