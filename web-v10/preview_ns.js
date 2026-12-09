// preview_ns.js - written by src/tools/preview_build.py (V10 step U6). Not part of the live app.
// Storage namespace of the web preview: the preview shares the live app's origin, so every storage name it uses
// gets the prefix "pv:<folder>:" (folder = the folder this file is served from, e.g. web-v10). Loaded as the
// first script of every page and imported first by sw.js. Idempotent.
(function (G) {
  'use strict';
  if (G.__TN_NS__) return;
  // the folder of THIS file (pages in sub-folders share the preview's namespace); the service worker: its own folder
  var src = '';
  try { src = G.document && G.document.currentScript && G.document.currentScript.src; } catch (e) { src = ''; }
  var path = '/';
  try { path = new URL(src || G.location.href).pathname; } catch (e) { path = String((G.location && G.location.pathname) || '/'); }
  var dir = path.slice(0, path.lastIndexOf('/'));
  var folder = dir.slice(dir.lastIndexOf('/') + 1) || 'root';
  var NS = 'pv:' + folder + ':';
  try { Object.defineProperty(G, '__TN_NS__', {value: NS, enumerable: false}); } catch (e) { G.__TN_NS__ = NS; }
  var P = function (n) { return NS + String(n); };
  var mine = function (n) { return typeof n === 'string' && n.indexOf(NS) === 0; };
  var strip = function (n) { return n.slice(NS.length); };

  // --- localStorage / sessionStorage: a Proxy facade over the real storage ---
  function facade(raw) {
    var own = function () {
      var out = [];
      for (var i = 0; i < raw.length; i++) { var k = raw.key(i); if (mine(k)) out.push(strip(k)); }
      return out;
    };
    var api = {
      getItem: function (k) { return raw.getItem(P(k)); },
      setItem: function (k, v) { raw.setItem(P(k), String(v)); },
      removeItem: function (k) { raw.removeItem(P(k)); },
      clear: function () { own().forEach(function (k) { raw.removeItem(P(k)); }); },
      key: function (i) { var o = own(); i = Number(i); return i >= 0 && i < o.length ? o[i] : null; }
    };
    var base = typeof G.Storage === 'function' ? G.Storage.prototype : Object.prototype;
    var target = Object.create(base);
    var has = function (p) { return Object.prototype.hasOwnProperty.call(api, p); };
    return new Proxy(target, {
      get: function (t, p) {
        if (p === 'length') return own().length;
        if (has(p)) return api[p];
        if (typeof p === 'symbol') return base[p];       // Symbol.toStringTag ('Storage') is a plain value
        if (p in Object.prototype) return p === 'constructor' ? (G.Storage || Object) : Object.prototype[p];
        var v = raw.getItem(P(p));
        return v === null ? undefined : v;
      },
      set: function (t, p, v) { if (typeof p !== 'symbol' && !has(p) && p !== 'length') raw.setItem(P(p), String(v)); return true; },
      has: function (t, p) { return p === 'length' || has(p) || (typeof p === 'string' && raw.getItem(P(p)) !== null); },
      deleteProperty: function (t, p) { if (typeof p === 'string') raw.removeItem(P(p)); return true; },
      ownKeys: function () { return own(); },
      getOwnPropertyDescriptor: function (t, p) {
        if (typeof p !== 'string') return undefined;
        var v = raw.getItem(P(p));
        return v === null ? undefined : {value: v, writable: true, enumerable: true, configurable: true};
      },
      defineProperty: function (t, p, d) { if (typeof p === 'string' && d && 'value' in d) raw.setItem(P(p), String(d.value)); return true; }
    });
  }
  ['localStorage', 'sessionStorage'].forEach(function (name) {
    var raw = null;
    try { raw = G[name]; } catch (e) { return; }           // blocked storage stays blocked (the app handles that)
    if (!raw) return;
    var f = facade(raw);
    try { Object.defineProperty(G, name, {configurable: true, enumerable: true, get: function () { return f; }}); } catch (e) { /* see the isolation test */ }
  });
  // the preview shows the V10 interface: switch it on once, in the preview's own namespace (the viewer can turn it off
  // in Settings; bn_pv_seed stops this from switching it on again)
  try {
    var ls = G.localStorage;
    if (ls && G.document && G.document.documentElement && ls.getItem('bn_pv_seed') === null) { ls.setItem('bn_pv_seed', '1'); if (ls.getItem('bn_ui_v10') === null) ls.setItem('bn_ui_v10', '1'); }
  } catch (e) { /* blocked storage */ }

  // --- IndexedDB ---
  var F = G.IDBFactory && G.IDBFactory.prototype;
  if (F && !F.__tnNs) {
    var open = F.open, del = F.deleteDatabase, dbs = F.databases;
    F.open = function (n, v) { return arguments.length > 1 ? open.call(this, P(n), v) : open.call(this, P(n)); };
    F.deleteDatabase = function (n) { return del.call(this, P(n)); };
    if (dbs) F.databases = function () {
      return dbs.call(this).then(function (l) { return l.filter(function (x) { return mine(x.name); }).map(function (x) { return {name: strip(x.name), version: x.version}; }); });
    };
    try { Object.defineProperty(F, '__tnNs', {value: true}); } catch (e) { /* frozen */ }
    var D = G.IDBDatabase && G.IDBDatabase.prototype;
    var dn = D && Object.getOwnPropertyDescriptor(D, 'name');
    if (dn && dn.get && dn.configurable) Object.defineProperty(D, 'name', {configurable: true, enumerable: dn.enumerable, get: function () { var n = dn.get.call(this); return mine(n) ? strip(n) : n; }});
  }

  // --- Cache Storage (page and service worker) ---
  var C = G.CacheStorage && G.CacheStorage.prototype;
  if (C && !C.__tnNs) {
    var copen = C.open, chas = C.has, cdel = C['delete'], ckeys = C.keys;
    C.open = function (n) { return copen.call(this, P(n)); };
    C.has = function (n) { return chas.call(this, P(n)); };
    C['delete'] = function (n) { return cdel.call(this, P(n)); };
    C.keys = function () { return ckeys.call(this).then(function (l) { return l.filter(mine).map(strip); }); };
    C.match = function (req, opt) {
      var self = this;
      if (opt && opt.cacheName != null) return chas.call(self, P(opt.cacheName)).then(function (ok) { return ok ? copen.call(self, P(opt.cacheName)).then(function (c) { return c.match(req, opt); }) : undefined; });
      return ckeys.call(self).then(function (l) {
        var names = l.filter(mine), i = 0;
        var next = function () {
          if (i >= names.length) return undefined;
          return copen.call(self, names[i++]).then(function (c) { return c.match(req, opt); }).then(function (r) { return r || next(); });
        };
        return next();
      });
    };
    try { Object.defineProperty(C, '__tnNs', {value: true}); } catch (e) { /* frozen */ }
  }

  // --- BroadcastChannel ---
  var BC = G.BroadcastChannel;
  if (typeof BC === 'function' && !BC.__tnNs) {
    var NsChannel = function BroadcastChannel(n) {
      var ch = new BC(P(n));
      Object.setPrototypeOf(ch, NsChannel.prototype);
      return ch;
    };
    NsChannel.prototype = Object.create(BC.prototype, {constructor: {value: NsChannel, writable: true, configurable: true}});
    var bn = Object.getOwnPropertyDescriptor(BC.prototype, 'name');
    if (bn && bn.get) Object.defineProperty(NsChannel.prototype, 'name', {configurable: true, get: function () { var n = bn.get.call(this); return mine(n) ? strip(n) : n; }});
    Object.defineProperty(NsChannel, '__tnNs', {value: true});
    try { G.BroadcastChannel = NsChannel; } catch (e) { /* read-only */ }
  }

  // --- Web Locks (tg.js takes the 'bn-tg' lock) ---
  var L = G.LockManager && G.LockManager.prototype;
  if (L && !L.__tnNs) {
    var lreq = L.request, lq = L.query;
    L.request = function (n) { var a = Array.prototype.slice.call(arguments); a[0] = P(n); return lreq.apply(this, a); };
    if (lq) L.query = function () {
      var f = function (arr) { return (arr || []).filter(function (x) { return mine(x.name); }).map(function (x) { var o = {}; for (var k in x) o[k] = x[k]; o.name = strip(x.name); return o; }); };
      return lq.call(this).then(function (s) { return {held: f(s.held), pending: f(s.pending)}; });
    };
    try { Object.defineProperty(L, '__tnNs', {value: true}); } catch (e) { /* frozen */ }
  }
})(typeof self !== 'undefined' ? self : this);
