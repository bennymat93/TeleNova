'use strict';
// 10.0.7: the few newer built-ins the page uses, for old engines that cannot be updated - Android TV boxes and
// Android 7-9 devices whose WebView stayed at Chrome 69-72 (measured on the Android 7 / 9 emulators of
// .github/workflows/android.yml). The first deferred script of index.html (theme.js, the one plain script, uses none of these), no effect where the browser has its own. ES2018 only.
(function (G) {
  if (typeof G.globalThis === 'undefined') { try { G.globalThis = G; } catch (e) { /* read-only */ } }
  if (!Object.fromEntries) {
    Object.defineProperty(Object, 'fromEntries', {configurable: true, writable: true, value: function (it) {
      const o = {};
      for (const kv of it) o[kv[0]] = kv[1];
      return o;
    }});
  }
  if (!String.prototype.matchAll) {
    Object.defineProperty(String.prototype, 'matchAll', {configurable: true, writable: true, value: function (re) {
      if (!(re instanceof RegExp) || re.flags.indexOf('g') < 0) throw new TypeError('matchAll needs a global RegExp');
      // 11.7.0: the pattern's own class (as the built-in matchAll does): matcher.js LB patterns must stay LB, a plain
      // RegExp copy of their source would match one character off
      const C = typeof re.constructor === 'function' ? re.constructor : RegExp;
      const r = new C(re.source, re.flags), s = String(this), out = [];
      let m;
      r.lastIndex = re.lastIndex;
      while ((m = r.exec(s)) !== null) { out.push(m); if (m[0] === '') r.lastIndex++; }
      return out[Symbol.iterator]();
    }});
  }
  if (typeof Promise.allSettled !== 'function') {
    Promise.allSettled = (ps) => Promise.all([...ps].map((p) => Promise.resolve(p).then((value) => ({status: 'fulfilled', value}), (reason) => ({status: 'rejected', reason}))));
  }
  if (!String.prototype.replaceAll) {
    Object.defineProperty(String.prototype, 'replaceAll', {configurable: true, writable: true, value: function (a, b) {
      return a instanceof RegExp ? this.replace(a, b) : String(this).split(String(a)).join(typeof b === 'function' ? b(String(a)) : b);
    }});
  }
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout !== 'function' && typeof AbortController === 'function') {
    AbortSignal.timeout = (ms) => { const c = new AbortController(); setTimeout(() => c.abort(), ms); return c.signal; };
  }
})(typeof self !== 'undefined' ? self : this);
