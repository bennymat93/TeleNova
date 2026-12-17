# -*- coding: utf-8 -*-
"""11.8.1: the Drive Sync folder layout (owner answer 7: one shared folder, a subfolder per user) in Kodi
(resources/lib/gdrive.py + gdrive_ui.sync): the pure index / Continue watching rules, the SAME answers as
web/gdrive.js for the same inputs (Node), and Kodi's sync against a fake Drive: the active user's own folder, the
one-time move of the flat layout-1 files (kept, read back before marked), the household files at the top, no
sync during a user switch. No Kodi, no network."""
import importlib, io, json, os, shutil, subprocess, sys, tempfile, types

sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8', errors='replace')
HERE = os.path.dirname(os.path.abspath(__file__))
NOVA = os.path.join(HERE, '..', 'plugin.video.nova')
WEB = os.path.join(HERE, '..', '..', 'web')
TMP = tempfile.mkdtemp(prefix='tn_drl_')
PROFILE = os.path.join(TMP, 'profile')
os.makedirs(PROFILE)
for name in ('xbmc', 'xbmcaddon', 'xbmcgui', 'xbmcplugin', 'xbmcvfs'):
    sys.modules[name] = types.ModuleType(name)
x = sys.modules['xbmc']
x.LOGINFO, x.LOGWARNING, x.LOGERROR, x.LOGDEBUG, x.ISO_639_1 = 1, 2, 3, 0, 0
x.log = lambda *a, **k: None
x.getLanguage = lambda *a, **k: 'en'
x.getInfoLabel = lambda *a: ''
x.getCondVisibility = lambda c: False
x.executebuiltin = lambda c: None
x.executeJSONRPC = lambda s: '{}'
x.Monitor = type('Monitor', (), {'abortRequested': lambda s: False, 'waitForAbort': lambda s, t=0: False})
sys.modules['xbmcaddon'].Addon = lambda *a: types.SimpleNamespace(
    getAddonInfo=lambda k: {'profile': PROFILE, 'path': NOVA}.get(k, ''), getSetting=lambda k: '', setSetting=lambda k, v: None)
sys.modules['xbmcvfs'].translatePath = lambda p: p.replace('special://temp/', TMP + os.sep)
g = sys.modules['xbmcgui']
g.Dialog = lambda: types.SimpleNamespace(ok=lambda *a: None, yesno=lambda *a, **k: True)
g.Window = lambda *a: types.SimpleNamespace(setProperty=lambda k, v: None, clearProperty=lambda k: None, getProperty=lambda k: '')
g.NOTIFICATION_INFO, g.NOTIFICATION_WARNING, g.NOTIFICATION_ERROR = 'info', 'warning', 'error'
sys.path.insert(0, NOVA)
gd = importlib.import_module('resources.lib.gdrive')
ui = importlib.import_module('resources.lib.gdrive_ui')
users = importlib.import_module('resources.lib.users')
bad = []


def check(cond, what):
    if not cond:
        bad.append(what)


# ---------------------------------------------------------------- pure
check((gd.SYNC_DIR, gd.LAYOUT, gd.INDEX_FILE, gd.CONT_FILE) == ('Sync', 2, 'users_index.json', 'continue-history.json'), 'names')
check(gd.USER_FILES == ('favourites.json', 'history.json', 'favourites_removed.json') and gd.HOUSE_FILES == ui.SYNC_LATEST, 'file lists')
check(ui.SYNC_MERGED == gd.USER_FILES, 'gdrive_ui uses the same per-user list')
check(gd.uid_ok('u1') and gd.uid_ok(users.FIRST) and not gd.uid_ok('u1\n') and not gd.uid_ok('../x') and not gd.uid_ok(1), 'uid_ok')
ix, ch = gd.index_user(None, 'u1', 'Dad', 100)
check(ch and ix['users']['u1'] == {'label': 'Dad', 'at': 100}, 'index_user')
check(gd.index_user(ix, 'u1', '', 300) == (ix, False), 'an empty name never replaces a known one')
check(gd.flat_pending(ix) and not gd.flat_pending(gd.index_flat(ix, 'u1', 5, 'kodi', {})), 'flat mark')
E = lambda k, last, **kw: dict({'key': k, 'label': k, 'stops': [], 'first': 1, 'last': last, 'done': last, 'meta': {}}, **kw)
c = gd.merge_continue(gd.merge_continue(None, [E('a', 10), E('b', 30)]), [E('a', 50, label='new'), E('a', 40, label='older'), E('c', 20)])
check([e['key'] + str(e['last']) for e in c['entries']] == ['a50', 'b30', 'c20'] and c['entries'][0]['label'] == 'new', 'merge_continue: %r' % c)

# ---------------------------------------------------------------- the same answers as web/gdrive.js
VEC = [
    ['uid_ok', ['u1']], ['uid_ok', ['u1\n']], ['uid_ok', ['']], ['uid_ok', ['abcdefghijklmnopq']], ['uid_ok', [None]], ['uid_ok', ['u-1']],
    ['user_path', ['u0a1b2c3d']], ['user_path', ['../x']],
    ['clean_label', [' Dad \u0085\ufeff']], ['clean_label', ['\u05d0\u05d1\u05d0 \u043f\u0430\u043f\u0430']], ['clean_label', ['\U0001F600' * 45]],
    ['clean_label', ['\u00a0x\u3000']], ['clean_label', [5]], ['clean_label', ['a\nb\tc']],
    ['norm_index', [None]], ['norm_index', [[1, 2]]],
    ['norm_index', [{'layout': 1, 'extra': {'k': 1}, 'users': {'u1': {'label': ' A ', 'at': 5.7}, 'x y': {}, 'u2': 'no', 'u3': {'at': True}},
                     'migrated': {'flat': {'to': 'u9', 'at': '7', 'by': 'kodi', 'files': {'history.json': 2.5, 'other.json': 1}}}}]],
    ['norm_index', [{'migrated': {'flat': 'yes'}}]], ['norm_index', [{'migrated': {'flat': {}}}]],
    ['index_user', [None, 'u1', 'Dad', 100]], ['index_user', [{'users': {'u1': {'label': 'Dad', 'at': 1}}}, 'u1', 'Dad', 9]],
    ['index_user', [{'users': {'u1': {'label': 'Dad', 'at': 1}}}, 'u1', '', 9]], ['index_user', [{'users': {'u1': {'label': 'Dad', 'at': 1}}}, 'u1', 'Abba', 9.9]],
    ['index_user', [None, 'bad/id', 'X', 1]], ['index_user', [None, 'u2', '', 3]],
    ['flat_pending', [None]], ['flat_pending', [{'migrated': {'flat': {'to': ''}}}]], ['flat_pending', [{'migrated': {'flat': None}}]],
    ['index_flat', [None, 'u1', 1765000000.9, 'web', {'favourites.json': 3, 'history.json': 2, 'favourites_removed.json': 0, 'x': 1}]],
    ['index_flat', [{'users': {'u1': {'label': 'A', 'at': 1}}}, '', 5, 'other', None]],
    ['cont_entries', [None]], ['cont_entries', [[{'key': 'a'}]]], ['cont_entries', [{'entries': [{'key': 'b'}]}]], ['cont_entries', [{'entries': 'no'}]],
    ['merge_continue', [None, [E('a', 10), E('b', 30), {'nokey': 1}, E('', 5), 'x', E('c', 30), E('d', True), E('e', '99')]]],
    ['merge_continue', [{'v': 1, 'entries': [E('a', 10), E('b', 30)]}, [E('a', 50, label='n'), E('b', 30, label='tie'), E('z', 1)]]],
    ['merge_continue', [[E('a', -5)], None]],
]
JS_NAME = {'uid_ok': 'uidOk', 'user_path': 'userPath', 'clean_label': 'cleanLabel', 'norm_index': 'normIndex', 'index_user': 'indexUser',
           'flat_pending': 'flatPending', 'index_flat': 'indexFlat', 'cont_entries': 'contEntries', 'merge_continue': 'mergeContinue'}
canon = lambda v: json.dumps(v, sort_keys=True, ensure_ascii=False, separators=(',', ':'))
mine = [canon(list(r) if isinstance(r, tuple) else r) for r in (getattr(gd, f)(*a) for f, a in VEC)]
mine.append(canon([gd.SYNC_DIR, gd.LAYOUT, gd.INDEX_FILE, gd.CONT_FILE, list(gd.USER_FILES), list(gd.HOUSE_FILES)]))
NODE = shutil.which('node')
if NODE:
    js = r"""
const L = require(process.argv[1]).layout, inp = JSON.parse(require('fs').readFileSync(0, 'utf8'));
const canon = (v) => JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.keys(x).sort().reduce((o, k2) => { o[k2] = x[k2]; return o; }, {}) : x));
const out = inp.vec.map((r) => canon(L[inp.names[r[0]]].apply(null, r[1])));
out.push(canon([L.SYNC_DIR, L.LAYOUT, L.INDEX_FILE, L.CONT_FILE, L.USER_FILES, L.HOUSE_FILES]));
process.stdout.write(JSON.stringify(out));
"""
    r = subprocess.run([NODE, '-e', js, os.path.join(WEB, 'gdrive.js')], input=json.dumps({'vec': VEC, 'names': JS_NAME}).encode('utf-8'),
                       stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    if r.returncode:
        bad.append('parity: node failed: %s' % r.stderr.decode('utf-8', 'replace')[-400:])
    else:
        theirs = json.loads(r.stdout.decode('utf-8'))
        for i, (a, b) in enumerate(zip(mine, theirs)):
            # (Python's json writes non-ASCII as is, JS the same; both sorted: the texts must be equal)
            check(json.loads(a) == json.loads(b), 'parity %s: kodi %s != web %s' % ((VEC[i][0] if i < len(VEC) else 'names'), a, b))
        check(len(theirs) == len(mine), 'parity: count')
else:
    print('(node not found: the parity part is skipped)')


# ---------------------------------------------------------------- Kodi's sync against a fake Drive
class FakeDrive(object):
    def __init__(self):
        self.files, self.n, self.t = {}, 0, 0

    def _add(self, name, parent, folder=False, content=''):
        self.n += 1
        self.t += 1
        fid = 'f%04d' % self.n
        self.files[fid] = {'id': fid, 'name': name, 'parent': parent, 'folder': folder, 'content': content, 'modifiedTime': '%08d' % self.t}
        return fid

    def list(self, parent, name=None, folders_only=False):
        out = [f for f in self.files.values() if f['parent'] == parent and (name is None or f['name'] == name) and (not folders_only or f['folder'])]
        return [dict(id=f['id'], name=f['name'], modifiedTime=f['modifiedTime']) for f in sorted(out, key=lambda f: f['modifiedTime'], reverse=True)]

    def folder(self, *path):
        parent = 'root'
        for name in ('BN Stream',) + path:
            found = self.list(parent, name=name, folders_only=True)
            parent = found[0]['id'] if found else self._add(name, parent, True)
        return parent

    def download(self, fid, local):
        with open(local, 'w', encoding='utf-8') as f:
            f.write(self.files[fid]['content'])

    def upload(self, local, parent, name=None, mime='', replace=False):
        with open(local, encoding='utf-8') as f:
            content = f.read()
        old = self.list(parent, name=name) if replace else []
        if old:
            self.t += 1
            self.files[old[0]['id']].update(content=content, modifiedTime='%08d' % self.t)
            return old[0]['id']
        return self._add(name, parent, content=content)

    def put(self, path, name, data):
        return self._add(name, self.folder(*path), content=json.dumps(data))

    def read(self, path, name):
        f = self.list(self.folder(*path), name=name)
        return json.loads(self.files[f[0]['id']]['content']) if f else None


def write(name, data):
    with open(os.path.join(PROFILE, name), 'w', encoding='utf-8') as f:
        json.dump(data, f)


def local(name):
    with open(os.path.join(PROFILE, name), encoding='utf-8') as f:
        return json.load(f)


H = lambda k, w: {'key': k, 'when': w, 'label': k}
FV = lambda i, added: {'kind': 'movie', 'id': i, 'label': 'm%s' % i, 'added': added}
write('users.json', [{'id': 'u1', 'name': 'Dad', 'created': 1, 'renamed': 0, 'deleted': 0},
                     {'id': 'u2a3b4c5d', 'name': 'Kids', 'created': 2, 'renamed': 0, 'deleted': 0}])
write('sync_state.json', {'user': 'u1'})
write('history.json', [H('local1', '15/12/2026 10:00'), H('both', '01/12/2026 10:00')])
write('favourites.json', [])
write('favourites_removed.json', [])
d = FakeDrive()
d.put(('Sync',), 'favourites.json', [FV(7, '01/12/2026 10:00')])
d.put(('Sync',), 'history.json', [H('flat1', '10/12/2026 10:00'), H('both', '02/12/2026 10:00')])
d.put(('Sync',), 'iptv.json', {'m3u': [{'name': 'K', 'url': 'https://k.tv/a.m3u'}]})
n_f, n_h = ui.sync(d)
check((n_f, n_h) == (1, 3), 'counts %r' % ((n_f, n_h),))
check(sorted(h['key'] for h in d.read(('Sync', 'u1'), 'history.json')) == ['both', 'flat1', 'local1'], 'the user folder has the merged history')
check([f['id'] for f in d.read(('Sync', 'u1'), 'favourites.json')] == [7], 'the user folder has the flat favourites')
check(sorted(h['key'] for h in local('history.json')) == ['both', 'flat1', 'local1'], 'the Kodi lists have them too')
idx = d.read(('Sync',), 'users_index.json')
check(idx['layout'] == 2 and idx['users']['u1']['label'] == 'Dad', 'index: %r' % idx)
check(idx['migrated']['flat']['to'] == 'u1' and idx['migrated']['flat']['by'] == 'kodi'
      and idx['migrated']['flat']['files'] == {'favourites.json': 1, 'history.json': 2, 'favourites_removed.json': 0}, 'flat mark: %r' % idx['migrated'])
check([h['key'] for h in d.read(('Sync',), 'history.json')] == ['flat1', 'both'], 'the flat files are kept as they were')
check(local('iptv.json')['m3u'][0]['name'] == 'K', 'the household file still syncs at the top')
check(d.read(('Sync', 'u1'), 'iptv.json') is None, 'the household file is not in a user folder')
# again: the flat files are not merged a second time
d.put(('Sync',), 'history.json', [H('late_flat', '16/12/2026 10:00')])
ui.sync(d)
check('late_flat' not in [h['key'] for h in d.read(('Sync', 'u1'), 'history.json')], 'the move is done once')
# a user switch in progress: the user part is skipped, nothing of u1 written to another folder
st = local('sync_state.json')
write('sync_state.json', dict(st, switching='u2a3b4c5d'))
check(ui.sync(d) == (0, 0), 'no user sync during a switch')
check(d.read(('Sync', 'u2a3b4c5d'), 'history.json') is None, 'nothing written for the user being switched to')
write('sync_state.json', st)
# a damaged user file is an error, not an empty list (nothing is written over it)
f_id = d.list(d.folder('Sync', 'u1'), name='favourites.json')[0]['id']
d.files[f_id]['content'] = '{broken'
try:
    ui.sync(d)
    bad.append('a damaged file must stop the sync')
except ValueError:
    pass
check(d.files[f_id]['content'] == '{broken', 'the damaged file is left alone')
d.files[f_id]['content'] = '[]'
# 11.9.0: a cleared history does not come back from the Drive copy (the clear mark, as the sync document's rule)
d.put(('Sync', 'u1'), 'history.json', [dict(H('old1', '10/12/2026 10:00'), ts=1000), dict(H('new1', '17/12/2026 10:00'), ts=3000), H('nots', '01/12/2026 10:00')])
write('history.json', [])
write('user_marks.json', {'history_cleared': 2000})
ui.sync(d)
check(sorted(h['key'] for h in local('history.json')) == ['new1', 'nots'], 'cleared history stays cleared: %r' % local('history.json'))
write('user_marks.json', {})
# a fresh Drive with no flat files: marked with no user, nothing moved
d2 = FakeDrive()
d2.files.clear()
write('favourites.json', [])
ui.sync(d2)
fl = d2.read(('Sync',), 'users_index.json')['migrated']['flat']
check(fl['to'] == '' and fl['files'] == {}, 'no flat files: marked, nothing moved: %r' % fl)

shutil.rmtree(TMP, ignore_errors=True)
if bad:
    print('FAIL t_drive_layout.py:\n  ' + '\n  '.join(bad))
    sys.exit(1)
print('t_drive_layout.py: OK (%d parity checks)' % len(VEC))
