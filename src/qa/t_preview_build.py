#!/usr/bin/env python3
"""python src/qa/t_preview_build.py - V10 step U6: unit tests of src/tools/preview_build.py.

Builds the preview from web/ into .preview_out/unit/web-v10 and checks: the live web/ is byte-identical before and
after; only the expected files of the copy differ; the shim is the first script of every page and the first import
of sw.js (and precached); the manifest stays folder-relative; the inventory finds the known storage points; the shim
itself (run in Node with fake storage objects) namespaces localStorage / sessionStorage / IndexedDB / caches /
BroadcastChannel / Web Locks and hides foreign names. Python 3.8+, Node optional (the shim test is skipped without it).
"""
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import unittest

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
sys.path.insert(0, os.path.join(ROOT, 'src', 'tools'))
import preview_build as pb  # noqa: E402

WEB = os.path.join(ROOT, 'web')
OUT = os.environ.get('TN_PV_UNIT_OUT') or os.path.join(ROOT, '.preview_out', 'unit', 'web-v10')
EXPECTED_CHANGED = {'index.html', 'gdrive_cb.html', 'nuviobox.html', 'sw.js'}

NODE_SHIM_TEST = r"""
const fs = require('fs'), vm = require('vm');
const code = fs.readFileSync(process.argv[2], 'utf-8');
function Storage() {}
Storage.prototype = {};
function mkStore(init) {
  const m = new Map(Object.entries(init || {}));
  const s = Object.create(Storage.prototype);
  Object.assign(s, {getItem: (k) => (m.has(String(k)) ? m.get(String(k)) : null), setItem: (k, v) => m.set(String(k), String(v)),
    removeItem: (k) => m.delete(String(k)), key: (i) => [...m.keys()][i] ?? null, clear: () => m.clear()});
  Object.defineProperty(s, 'length', {get: () => m.size});
  return {s, m};
}
const LS = mkStore({bn_tg_session: 'LIVE', bn_cfg: 'live'}), SS = mkStore({bn_setup: 'live'});
const opened = [], deleted = [], cacheOps = [], chans = [], locks = [];
function IDBFactory() {} IDBFactory.prototype.open = function (n, v) { opened.push([n, arguments.length]); return {}; };
IDBFactory.prototype.deleteDatabase = function (n) { deleted.push(n); return {}; };
IDBFactory.prototype.databases = function () { return Promise.resolve([{name: 'tn_mysrc', version: 1}, {name: 'pv:web-v10:tn_mysrc', version: 1}]); };
function IDBDatabase() {} Object.defineProperty(IDBDatabase.prototype, 'name', {configurable: true, get() { return this._n; }});
function CacheStorage() {}
const cachesHeld = {'bn-web-9.4.9': {'u': 'live'}, 'pv:web-v10:bn-web-9.4.9': {'u': 'pv'}};
CacheStorage.prototype.open = function (n) { cacheOps.push(['open', n]); cachesHeld[n] = cachesHeld[n] || {}; return Promise.resolve({match: (r) => Promise.resolve(cachesHeld[n][r])}); };
CacheStorage.prototype.has = function (n) { return Promise.resolve(n in cachesHeld); };
CacheStorage.prototype.delete = function (n) { cacheOps.push(['delete', n]); return Promise.resolve(delete cachesHeld[n]); };
CacheStorage.prototype.keys = function () { return Promise.resolve(Object.keys(cachesHeld)); };
CacheStorage.prototype.match = function () { throw new Error('raw match must not be called'); };
class BroadcastChannel { constructor(n) { this._n = n; chans.push(n); } get name() { return this._n; } }
function LockManager() {} LockManager.prototype.request = function (n) { locks.push(n); return Promise.resolve(); };
LockManager.prototype.query = function () { return Promise.resolve({held: [{name: 'bn-tg', mode: 'x'}, {name: 'pv:web-v10:bn-tg', mode: 'x'}], pending: []}); };
const win = {Storage, IDBFactory, IDBDatabase, CacheStorage, BroadcastChannel, LockManager, URL,
  location: {href: 'https://h/TeleNova/web-v10/', pathname: '/TeleNova/web-v10/'},
  document: {currentScript: {src: 'https://h/TeleNova/web-v10/preview_ns.js'}}};
Object.defineProperty(win, 'localStorage', {configurable: true, enumerable: true, get: () => LS.s});
Object.defineProperty(win, 'sessionStorage', {configurable: true, enumerable: true, get: () => SS.s});
win.self = win;
vm.runInNewContext(code, win);
vm.runInNewContext(code, win);   // idempotent
(async () => {
  const ls = win.localStorage, ss = win.sessionStorage, r = {};
  r.ns = win.__TN_NS__;
  r.tg = ls.getItem('bn_tg_session'); r.propUndef = ls.bn_tg_session === undefined; r.inop = 'bn_tg_session' in ls;
  ls.setItem('bn_cfg', 'pv'); ls.bn_x = 'y'; ss.setItem('bn_setup', 'pv');
  r.len = ls.length; r.keys = Object.keys(ls).sort(); r.key0 = ls.key(0); r.key9 = ls.key(9);
  r.str = Object.prototype.toString.call(ls) !== undefined; r.inst = ls instanceof Storage;
  delete ls.bn_x; ls.clear(); r.afterClear = ls.length;
  ls.setItem('bn_keep', '1');
  r.raw = Object.fromEntries(LS.m); r.rawS = Object.fromEntries(SS.m);
  const f = new IDBFactory(); f.open('tn_mysrc', 1); f.open('tn_tmlib'); f.deleteDatabase('tn_xfer_undo');
  r.opened = opened; r.deleted = deleted; r.dbs = await f.databases();
  const db = Object.create(IDBDatabase.prototype); db._n = 'pv:web-v10:tn_mysrc'; r.dbName = db.name;
  const cs = new CacheStorage(); await cs.open('bn-web-9.4.9'); r.ckeys = await cs.keys(); r.hit = await cs.match('u');
  r.hitNamed = await cs.match('u', {cacheName: 'bn-web-9.4.9'}); r.miss = await cs.match('u', {cacheName: 'nope'});
  await cs.delete('bn-web-9.4.9'); r.cacheOps = cacheOps; r.liveCacheKept = 'bn-web-9.4.9' in cachesHeld;
  const ch = new win.BroadcastChannel('bn-tg'); r.chans = chans; r.chName = ch.name; r.chInst = ch instanceof win.BroadcastChannel;
  const lm = new LockManager(); await lm.request('bn-tg', {ifAvailable: true}, () => 1); r.locks = locks; r.lq = (await lm.query()).held.map((h) => h.name);
  process.stdout.write(JSON.stringify(r));
})().catch((e) => { process.stdout.write(JSON.stringify({error: String(e.stack || e)})); });
"""


class PreviewBuild(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.before = pb.tree_hash(WEB)
        cls.report = pb.build(WEB, OUT)
        cls.after = pb.tree_hash(WEB)
        cls.built = pb.tree_hash(OUT)

    def test_live_web_untouched(self):
        self.assertEqual(self.before, self.after)

    def test_only_expected_files_differ(self):
        added = set(self.built) - set(self.before)
        self.assertEqual(added, {pb.SHIM_NAME})
        # local-only folders (web/_samples: test videos kept out of git) never reach a published copy
        self.assertEqual({k for k in set(self.before) - set(self.built) if k[:1] not in ('_', '.')}, set())
        self.assertEqual({k for k in self.built if k[:1] in ('_', '.')}, set())
        changed = {k for k in self.before if k in self.built and self.before[k] != self.built[k]}
        nested_html = {k for k in changed if k.endswith('.html') and '/' in k}
        self.assertEqual(changed - nested_html, EXPECTED_CHANGED)
        self.assertEqual(set(self.report['changed']), changed | ({'manifest.webmanifest'} if 'manifest.webmanifest' in changed else set()))

    def test_shim_first_script_of_every_page(self):
        for k in self.built:
            if not k.endswith('.html'):
                continue
            with open(os.path.join(OUT, k), encoding='utf-8') as fh:
                text = fh.read()
            first = re.search(r'<script\b[^>]*>', text, re.I)
            if not first:
                continue
            want = '../' * k.count('/') + pb.SHIM_NAME
            self.assertIn('src="%s"' % want, first.group(0), k)
            self.assertNotIn('defer', first.group(0), k)
            self.assertNotIn('async', first.group(0), k)

    def test_sw_imports_and_precaches_shim(self):
        with open(os.path.join(OUT, 'sw.js'), encoding='utf-8') as fh:
            text = fh.read()
        code = [ln for ln in text.split('\n') if ln.strip() and not ln.strip().startswith('//')]
        self.assertTrue(code[0].startswith("importScripts('%s')" % pb.SHIM_NAME), code[0])
        shell = re.search(r'const SHELL = \[(.*?)\];', text, re.S).group(1)
        self.assertIn("'%s'" % pb.SHIM_NAME, shell)
        # nothing else in sw.js changed
        with open(os.path.join(WEB, 'sw.js'), encoding='utf-8') as fh:
            live = fh.read()
        stripped = text.replace("importScripts('%s'); // preview build: storage namespace first\n" % pb.SHIM_NAME, '').replace(" '%s'," % pb.SHIM_NAME, '', 1)
        self.assertEqual(stripped, live)

    def test_manifest_folder_relative(self):
        with open(os.path.join(OUT, 'manifest.webmanifest'), encoding='utf-8') as fh:
            m = json.load(fh)
        for k in ('id', 'start_url', 'scope'):
            self.assertEqual(m[k], './', k)
        new, changed = pb.patch_manifest(json.dumps({'id': '/TeleNova/web/', 'start_url': '/TeleNova/web/', 'scope': './', 'name': 'x'}))
        self.assertEqual(json.loads(new)['start_url'], './')
        self.assertEqual(len(changed), 2)

    def test_refuses_bad_output(self):
        with self.assertRaises(SystemExit):
            pb.build(WEB, os.path.join(WEB, 'pv'))
        with self.assertRaises(SystemExit):
            pb.build(WEB, WEB)
        d = tempfile.mkdtemp(dir=os.path.join(ROOT, '.preview_out'))
        try:
            with open(os.path.join(d, 'keep.txt'), 'w') as fh:
                fh.write('x')
            with self.assertRaises(SystemExit):
                pb.build(WEB, d)
            self.assertTrue(os.path.isfile(os.path.join(d, 'keep.txt')))
        finally:
            shutil.rmtree(d, ignore_errors=True)

    def test_inventory_finds_known_points(self):
        inv = pb.inventory(WEB)
        where = {(r['file'], r['api']) for r in inv}
        files = {r['file'] for r in inv}
        for f in ('store.js', 'mysources.js', 'tg.js', 'sw.js', 'safe.js', 'transfer.js', 'tgsearch.js', 'tmlib.js', 'aicache.js', 'gdrive.js', 'gdrive_cb.js', 'theme.js'):
            self.assertIn(f, files, f)
        self.assertTrue(any(f == 'tg.js' and 'BroadcastChannel' in a for f, a in where))
        self.assertTrue(any(f == 'tg.js' and 'Web Locks' in a for f, a in where))
        self.assertTrue(any(f == 'mysources.js' and 'indexedDB' in a for f, a in where))
        self.assertTrue(any(f == 'sw.js' and 'Cache Storage' in a for f, a in where))
        lit = pb.key_literals(WEB)
        for n in ('bn_tg_session', 'tn_mysrc', 'bn-tg', 'tn_xfer_undo', 'bn-vendor-1'):
            self.assertIn(n, lit, n)

    def test_inventory_complete_against_plain_scan(self):
        # an independent plain-substring scan: every non-vendor file that names a storage API is in the inventory
        tokens = re.compile(r'\b(localStorage|sessionStorage|indexedDB|caches\.|BroadcastChannel|locks\.|openIdb\()')
        files = {r['file'] for r in pb.inventory(WEB)}
        for path in pb._files(WEB, ('.js', '.html')):
            rel = pb._rel(path, WEB)
            if rel.startswith('vendor/'):
                continue
            with open(path, encoding='utf-8', errors='replace') as fh:
                text = fh.read()
            if tokens.search(text):
                self.assertIn(rel, files, rel)

    def test_shim_in_node(self):
        node = shutil.which('node')
        if not node:
            self.skipTest('node not found')
        js = os.path.join(os.path.dirname(OUT), 'shim_test.js')
        with open(js, 'w', encoding='utf-8') as fh:
            fh.write(NODE_SHIM_TEST)
        p = subprocess.run([node, js, os.path.join(OUT, pb.SHIM_NAME)], capture_output=True, text=True, timeout=60)
        r = json.loads(p.stdout or '{}')
        self.assertNotIn('error', r, r.get('error'))
        NS = 'pv:web-v10:'
        self.assertEqual(r['ns'], NS)
        self.assertIsNone(r['tg'])
        self.assertTrue(r['propUndef'])
        self.assertFalse(r['inop'])
        self.assertEqual(r['len'], 2)
        self.assertEqual(r['keys'], ['bn_cfg', 'bn_x'])
        self.assertIn(r['key0'], ('bn_cfg', 'bn_x'))
        self.assertIsNone(r['key9'])
        self.assertTrue(r['inst'])
        self.assertEqual(r['afterClear'], 0)
        self.assertEqual(r['raw'], {'bn_tg_session': 'LIVE', 'bn_cfg': 'live', NS + 'bn_keep': '1'})
        self.assertEqual(r['rawS'], {'bn_setup': 'live', NS + 'bn_setup': 'pv'})
        self.assertEqual(r['opened'], [[NS + 'tn_mysrc', 2], [NS + 'tn_tmlib', 1]])
        self.assertEqual(r['deleted'], [NS + 'tn_xfer_undo'])
        self.assertEqual(r['dbs'], [{'name': 'tn_mysrc', 'version': 1}])
        self.assertEqual(r['dbName'], 'tn_mysrc')
        self.assertEqual(r['ckeys'], ['bn-web-9.4.9'])
        self.assertEqual(r['hit'], 'pv')
        self.assertEqual(r['hitNamed'], 'pv')
        self.assertIsNone(r.get('miss'))
        self.assertIn(['delete', NS + 'bn-web-9.4.9'], r['cacheOps'])
        self.assertTrue(r['liveCacheKept'])
        self.assertEqual(r['chans'], [NS + 'bn-tg'])
        self.assertEqual(r['chName'], 'bn-tg')
        self.assertTrue(r['chInst'])
        self.assertEqual(r['locks'], [NS + 'bn-tg'])
        self.assertEqual(r['lq'], ['bn-tg'])


if __name__ == '__main__':
    unittest.main(verbosity=1)
