# -*- coding: utf-8 -*-
"""9.0.2: the Kodi side of qa/web/t_transfer_kodi.js - the real transfer.py client against a local copy of the real
Worker code. Usage: kodi_xfer_peer.py <base url> send | recv_code <code> | recv_qr. Prints one JSON object per line."""
import io, json, os, sys, tempfile, threading, time, types
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8', errors='replace', line_buffering=True)
HERE = os.path.dirname(os.path.abspath(__file__))
NOVA = os.path.join(HERE, '..', '..', 'plugin.video.nova')
TMP = tempfile.mkdtemp(prefix='tn_xk_')
for name in ('xbmc', 'xbmcaddon', 'xbmcgui', 'xbmcplugin', 'xbmcvfs'):
    sys.modules[name] = types.ModuleType(name)
x = sys.modules['xbmc']
x.LOGINFO, x.LOGWARNING, x.LOGERROR, x.LOGDEBUG, x.ISO_639_1 = 1, 2, 3, 0, 0
x.log = lambda *a, **k: None
x.getLanguage = lambda *a, **k: 'en'
x.getInfoLabel = lambda *a: ''
x.getCondVisibility = lambda *a: False
x.Monitor = type('Monitor', (), {'abortRequested': lambda s: False, 'waitForAbort': lambda s, t=0: False})
sys.modules['xbmcaddon'].Addon = lambda *a: types.SimpleNamespace(
    getAddonInfo=lambda k: {'profile': TMP, 'path': NOVA, 'version': '9.0.2'}.get(k, ''), getSetting=lambda k: '', setSetting=lambda k, v: None)
sys.modules['xbmcvfs'].translatePath = lambda p: p
sys.path.insert(0, NOVA)
import importlib
tr = importlib.import_module('resources.lib.transfer')
tr.POLL = 0.1
NOVA_ID = 'plugin.video.nova'


def out(**kw):
    print(json.dumps(kw, ensure_ascii=False))


class Host(object):
    def __init__(self, sett):
        self.sett = sett
        self._users = [{'id': 'u1', 'name': '', 'created': 1, 'renamed': 0, 'deleted': 0}]
        self.data, self.files, self.snap = {}, {}, 0

    def users(self):
        return list(self._users)

    def set_users(self, lst):
        self._users = lst

    def user_data(self, uid):
        return self.data.get(uid) or {'history': [], 'favourites': [], 'removed': [], 'searches': [], 'marks': {}}

    def put_user_data(self, uid, d):
        self.data[uid] = d

    def settings(self, aid):
        return dict(self.sett.get(aid) or {}) if aid in self.sett else None

    def set_setting(self, aid, key, v):
        self.sett.setdefault(aid, {})[key] = v
        return True

    def file(self, name):
        return self.files.get(name)

    def put_file(self, name, obj):
        self.files[name] = obj

    def current_user(self):
        return 'u1'

    def snapshot(self):
        self.snap += 1


class Ui(object):
    def show_code(self, code, exp):
        out(code=code)

    def status(self, key, **kw):
        pass

    def cancelled(self):
        return False

    def confirm_check(self, peer, digits):
        out(digits=digits, peer=peer)
        return True

    def confirm_recv(self, peer, digits):
        out(digits=digits, peer=peer)
        return True


me = {'kind': 'kodi', 'shell': 'kodi', 'name': 'Kodi · Salon', 'ver': '9.0.2', 'profile': 'tv'}
base, mode = sys.argv[1], sys.argv[2]
client = tr.Client(base)
if mode == 'send':
    host = Host({NOVA_ID: {'tmdb_key': 'FROMKODI', 'readahead': '50', 'helper_token': 'SECRET'}})
    res = tr.run_sender(Ui(), client, host, None, me, None)
    out(result={'ok': res.get('ok'), 'reason': res.get('reason'), 'diff': res.get('diff')})
else:
    host = Host({NOVA_ID: {'tmdb_key': '', 'autoplay': 'false', 'readahead': '9'}})
    if mode == 'recv_code':
        ch, peer, digits = tr.receiver_by_code(client, sys.argv[3], me, 60)
        check = digits
    else:
        q = tr.QrReceiver(client, me)
        out(qr=q.url)
        ch, end = None, time.time() + 60
        while ch is None and time.time() < end:
            ch = q.poll(0.1)
        check = None
    res = tr.run_receiver(Ui(), ch, host, None, lambda pv: 'merge', None, check)
    out(result={'ok': res.get('ok'), 'reason': res.get('reason'), 'settings': host.sett[NOVA_ID]})
