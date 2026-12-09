#!/usr/bin/env python3
"""V10 step U6 (preview infrastructure): build the web preview with its own storage namespace.

The preview is served at /TeleNova/web-v10/, the SAME ORIGIN as the live app (/TeleNova/web/). Browsers share
localStorage, sessionStorage (per tab), IndexedDB, Cache Storage, BroadcastChannel and Web Locks across one origin,
so an unchanged copy of web/ would read and overwrite the live app's bn_ / tn_ keys - including the Telegram session.

This tool copies web/ into an output folder and changes ONLY the copy (the live web/ files stay byte-identical):
  * writes preview_ns.js - a storage-namespace shim that takes its namespace from the folder it is served from
    ("pv:web-v10:" for /TeleNova/web-v10/) and wraps, before any app script runs:
      localStorage / sessionStorage   -> every key gets the prefix; key()/length/clear()/Object.keys see own keys only
      indexedDB.open/deleteDatabase/databases, IDBDatabase.name
      caches.open/has/delete/keys/match (match without cacheName searches own caches only)
      BroadcastChannel names, navigator.locks.request/query names
    Names built at run time ('bn_' + k, 'bn-web-' + version, ...) are caught too, because the shim works on the
    storage API, not on the literals. That is why no literal is rewritten in the app files.
  * every *.html that loads a script gets <script src="preview_ns.js"></script> as its FIRST script;
  * sw.js gets importScripts('preview_ns.js') as its first statement, and preview_ns.js in its precached SHELL
    (so an offline start can never run the app without the shim); the SW scope is its folder (/TeleNova/web-v10/),
    which does not overlap /TeleNova/web/; its cache names become pv:web-v10:bn-web-<ver> / pv:web-v10:bn-vendor-1;
  * manifest.webmanifest: id / start_url / scope must be folder-relative ("./") so they resolve inside the preview
    folder; anything else is rewritten to "./".
The preview therefore starts empty (logged out, no Telegram session) and never writes a key of the live app.
Nothing copies the live Telegram session into the preview.

  python src/tools/preview_build.py --out <folder>            build (the folder must be outside web/)
  python src/tools/preview_build.py --inventory               print the storage touch-points of web/ (markdown)
  python src/tools/preview_build.py --out <folder> --src <web folder>
Python 3.8+. Nothing is published or pushed.
"""
import argparse
import hashlib
import json
import os
import re
import shutil
import sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
SHIM_NAME = 'preview_ns.js'
NS_HEAD = 'pv:'   # the namespace is NS_HEAD + <folder name> + ':'; it never starts with bn_ / tn_

SHIM = r"""// preview_ns.js - written by src/tools/preview_build.py (V10 step U6). Not part of the live app.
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
"""

# storage touch-points: (api label, regex). Used by --inventory and the build report.
API_PATTERNS = [
    ('localStorage', re.compile(r'\blocalStorage\b')),
    ('sessionStorage', re.compile(r'\bsessionStorage\b')),
    ('indexedDB', re.compile(r'\bindexedDB\b|\bopenIdb\(')),
    ('Cache Storage', re.compile(r'\bcaches\.(open|keys|match|delete|has)\b|\bE\.caches\b')),
    ('BroadcastChannel', re.compile(r'\bBroadcastChannel\b')),
    ('Web Locks', re.compile(r'\blocks\.request\b|\bnavigator\.locks\b')),
    ('service worker', re.compile(r'serviceWorker\.register\(|^const (CACHE|VENDOR_CACHE)\b')),
    ('cookie', re.compile(r'document\.cookie')),
]
NAME_RX = re.compile(r"""['"`]((?:bn|tn)(?:sleep)?[_-][A-Za-z0-9_.:-]*|telenova[_-][A-Za-z0-9_.:-]*|GramJs:[A-Za-z]+)""")


def _rel(p, base):
    return os.path.relpath(p, base).replace(os.sep, '/')


def _files(src, exts=('.js', '.html', '.webmanifest')):
    for d, dirs, files in os.walk(src):
        dirs.sort()
        for f in sorted(files):
            if f.endswith(exts):
                yield os.path.join(d, f)


def inventory(src):
    """Every storage touch-point of src: [{file, line, api, names, text}] (vendor files: one entry per file+api)."""
    out = []
    for path in _files(src, ('.js', '.html')):
        rel = _rel(path, src)
        vendor = rel.startswith('vendor/')
        try:
            with open(path, encoding='utf-8', errors='replace') as fh:
                lines = fh.read().split('\n')
        except OSError:
            continue
        seen_vendor = set()
        for no, line in enumerate(lines, 1):
            apis = [label for label, rx in API_PATTERNS if rx.search(line)]
            if not apis:
                continue
            if vendor:
                for a in apis:
                    if a not in seen_vendor:
                        seen_vendor.add(a)
                        out.append({'file': rel, 'line': no, 'api': a, 'names': [], 'text': '(minified vendor code)'})
                continue
            names = sorted(set(NAME_RX.findall(line)))
            out.append({'file': rel, 'line': no, 'api': ', '.join(apis), 'names': names, 'text': line.strip()[:160]})
    return out


def key_literals(src):
    """Every bn_ / tn_ / telenova / GramJs storage-like literal outside vendor/: {name: [file:line, ...]}."""
    found = {}
    for path in _files(src, ('.js', '.html')):
        rel = _rel(path, src)
        if rel.startswith('vendor/'):
            continue
        with open(path, encoding='utf-8', errors='replace') as fh:
            for no, line in enumerate(fh, 1):
                for n in NAME_RX.findall(line):
                    found.setdefault(n, []).append('%s:%d' % (rel, no))
    return found


def _sha(path):
    h = hashlib.sha256()
    with open(path, 'rb') as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b''):
            h.update(chunk)
    return h.hexdigest()


def tree_hash(src):
    """{relative path: sha256} of every file - used to prove the live web/ is untouched."""
    out = {}
    for d, dirs, files in os.walk(src):
        dirs.sort()
        for f in sorted(files):
            p = os.path.join(d, f)
            out[_rel(p, src)] = _sha(p)
    return out


def patch_html(text, depth=0):
    """Insert the shim as the first script of the page (depth = sub-folder level). Returns (text, changed)."""
    tag = '<script src="%s%s"></script>\n' % ('../' * depth, SHIM_NAME)
    if SHIM_NAME in text:
        return text, False
    m = re.search(r'<script\b', text, re.I)
    if not m:
        return text, False
    # keep the indentation of the line the first script is on
    start = text.rfind('\n', 0, m.start()) + 1
    return text[:start] + tag + text[start:], True


def patch_sw(text):
    """importScripts the shim first, and precache it in SHELL. Raises when sw.js no longer has the expected shape."""
    if SHIM_NAME in text:
        return text
    m = re.search(r"^importScripts\(", text, re.M)
    if not m:
        raise SystemExit('preview_build: sw.js has no importScripts( line - update patch_sw')
    text = text[:m.start()] + "importScripts('%s'); // preview build: storage namespace first\n" % SHIM_NAME + text[m.start():]
    new, n = re.subn(r"(const SHELL = \[)('\./',)", r"\1\2 '%s'," % SHIM_NAME, text, count=1)
    if n != 1:
        raise SystemExit("preview_build: sw.js SHELL list not found (const SHELL = ['./', ...) - update patch_sw")
    return new


def patch_manifest(text):
    data = json.loads(text)
    changed = []
    for k in ('id', 'start_url', 'scope'):
        if data.get(k) != './':
            changed.append('%s: %r -> "./"' % (k, data.get(k)))
            data[k] = './'
    return json.dumps(data, ensure_ascii=False, indent=2) + '\n', changed


def build(src, out):
    src, out = os.path.abspath(src), os.path.abspath(out)
    if not os.path.isfile(os.path.join(src, 'index.html')):
        raise SystemExit('preview_build: %s has no index.html' % src)
    if out == src or out.startswith(src + os.sep) or src.startswith(out + os.sep):
        raise SystemExit('preview_build: the output folder must be outside the source folder')
    before = tree_hash(src)
    if os.path.exists(out):
        if not os.path.isfile(os.path.join(out, SHIM_NAME)):
            raise SystemExit('preview_build: %s exists and is not a preview build; refusing to replace it' % out)
        shutil.rmtree(out)
    # top-level names that start with '_' or '.' are local only (web/_samples: 45 MB of test videos, kept out of git
    # by .git/info/exclude) and are never part of a published copy
    local = lambda d, names: [n for n in names if os.path.abspath(d) == src and n[:1] in ('_', '.')]
    shutil.copytree(src, out, ignore=local)
    report = {'src': src, 'out': out, 'changed': [], 'added': [SHIM_NAME], 'notes': []}
    with open(os.path.join(out, SHIM_NAME), 'w', encoding='utf-8', newline='\n') as fh:
        fh.write(SHIM)
    for path in _files(out, ('.html',)):
        rel = _rel(path, out)
        if rel.startswith('vendor/'):
            continue
        with open(path, encoding='utf-8', newline='') as fh:
            text = fh.read()
        new, changed = patch_html(text, rel.count('/'))
        if changed:
            with open(path, 'w', encoding='utf-8', newline='') as fh:
                fh.write(new)
            report['changed'].append(rel)
    sw = os.path.join(out, 'sw.js')
    if os.path.isfile(sw):
        with open(sw, encoding='utf-8', newline='') as fh:
            text = fh.read()
        with open(sw, 'w', encoding='utf-8', newline='') as fh:
            fh.write(patch_sw(text))
        report['changed'].append('sw.js')
    man = os.path.join(out, 'manifest.webmanifest')
    if os.path.isfile(man):
        with open(man, encoding='utf-8') as fh:
            new, changed = patch_manifest(fh.read())
        if changed:
            with open(man, 'w', encoding='utf-8', newline='\n') as fh:
                fh.write(new)
            report['changed'].append('manifest.webmanifest')
            report['notes'].extend(changed)
    if tree_hash(src) != before:
        raise SystemExit('preview_build: the source folder changed during the build')
    report['namespace'] = NS_HEAD + os.path.basename(out.rstrip(os.sep)) + ':  (when served from a folder named %s)' % os.path.basename(out)
    return report


def inventory_markdown(src):
    rows = inventory(src)
    lines = ['| file:line | API | names on the line | code |', '|---|---|---|---|']
    for r in rows:
        code = r['text'].replace('|', '\\|').replace('`', "'")
        lines.append('| `%s:%d` | %s | %s | %s |' % (r['file'], r['line'], r['api'], ', '.join('`%s`' % n for n in r['names']) or '-', code))
    lit = key_literals(src)
    lines += ['', '| name literal | where |', '|---|---|']
    for n in sorted(lit):
        w = lit[n]
        lines.append('| `%s` | %s |' % (n, ', '.join('`%s`' % x for x in w[:6]) + (' (+%d)' % (len(w) - 6) if len(w) > 6 else '')))
    return '\n'.join(lines) + '\n', len(rows), len(lit)


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--src', default=os.path.join(ROOT, 'web'))
    ap.add_argument('--out', help='output folder (outside web/); its name is the folder the preview is served from')
    ap.add_argument('--inventory', action='store_true', help='print the storage touch-points as markdown')
    a = ap.parse_args(argv)
    if a.inventory:
        md, n, k = inventory_markdown(a.src)
        sys.stdout.write(md)
        sys.stderr.write('%d touch-points, %d name literals\n' % (n, k))
        return 0
    if not a.out:
        ap.error('--out is required (or --inventory)')
    r = build(a.src, a.out)
    print(json.dumps(r, indent=2))
    return 0


if __name__ == '__main__':
    sys.exit(main())
