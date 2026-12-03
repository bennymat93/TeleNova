# -*- coding: utf-8 -*-
"""7.0.1: Transfer & Sync, Kodi side (nova transfer.py) against an in-memory Worker that follows the contract at the
top of transfer.py. Crypto vectors are written once to data/xfer_vectors_kodi.json and checked on every run (the web
test must reproduce them byte for byte). No network, no Kodi."""
import importlib, io, json, os, sys, tempfile, threading, time, types, urllib.parse
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8', errors='replace')
HERE = os.path.dirname(os.path.abspath(__file__))
NOVA = os.path.join(HERE, '..', 'plugin.video.nova')
TMP = tempfile.mkdtemp(prefix='tn_xfer_')
for name in ('xbmc', 'xbmcaddon', 'xbmcgui', 'xbmcplugin', 'xbmcvfs'):
    sys.modules[name] = types.ModuleType(name)
x = sys.modules['xbmc']
x.LOGINFO, x.LOGWARNING, x.LOGERROR, x.LOGDEBUG = 1, 2, 3, 0
x.log = lambda *a, **k: None
x.getLanguage = lambda *a, **k: 'en'
x.getInfoLabel = lambda *a: ''
x.getCondVisibility = lambda *a: False
x.Monitor = type('Monitor', (), {'abortRequested': lambda s: False, 'waitForAbort': lambda s, t=0: False})
sys.modules['xbmcaddon'].Addon = lambda *a: types.SimpleNamespace(
    getAddonInfo=lambda k: {'profile': TMP, 'path': NOVA, 'version': '7.0.1'}.get(k, ''), getSetting=lambda k: '', setSetting=lambda k, v: None)
sys.modules['xbmcvfs'].translatePath = lambda p: p
sys.path.insert(0, NOVA)
tr = importlib.import_module('resources.lib.transfer')
p256 = importlib.import_module('resources.lib.p256')
acl = importlib.import_module('resources.lib.acl')
bad = []


def check(c, what):
    print(('ok   ' if c else 'FAIL ') + what)
    if not c:
        bad.append(what)


def raises(fn, what, kind=Exception):
    try:
        fn()
        check(False, what)
    except kind:
        check(True, what)


# ------------------------------------------------------------------ vectors
I = 0xC88F01F510D9AC3F70A292DAA2316DE544E9AAB8AFE84049C62A9C57862D1433
R = 0xC6EF9C5D78AE012A011164ACB397CE2088685D8F06BF9BE0B283AB46476BEE53
YS, YR = p256.public_of(I), p256.public_of(R)
sid = '0123456789abcdef0123456789abcdef'
ns = bytes(range(16))
k = bytes(range(100, 116))
infoS = {'kind': 'kodi', 'name': 'Salon', 'shell': 'kodi', 'ver': '7.0.1'}
infoR = {'kind': 'phone', 'name': 'iPhone', 'shell': 'ios', 'ver': '7.0.1'}
z = p256.shared(I, YR)
cs = tr.commit(YS, ns)
T = tr.transcript(sid, cs, YS, YR, infoS, infoR)
kA = tr.derive(z, T)
TB = tr.transcript(sid, b'', YS, YR, infoS, infoR)
kB = tr.derive(z, TB, k)
frame = tr.seal(kA, sid, 'S', 'o', 0, b'hello transfer', 0)
frame_j = tr.seal(kB, sid, 'R', 'j', 3, 'שלום'.encode('utf-8'), 1)
vec = {'about': '9.0.2 shared Kodi + web transfer vectors (transfer.py header; checked by qa/t_transfer.py and qa/web/t_transfer.js)',
       'priv_s': '%064x' % I, 'priv_r': '%064x' % R, 'ys': YS.hex(), 'yr': YR.hex(), 'z': z.hex(), 'sid': sid,
       'ns': ns.hex(), 'k': k.hex(), 'info_s': infoS, 'info_r': infoR, 'info_text_s': tr.info_text(infoS).decode('utf-8'),
       'cs': cs.hex(), 't': T.hex(), 'keys_a': dict((n, kA[n].hex()) for n in ('eS', 'mS', 'eR', 'mR', 'check')),
       'digits_a': kA['digits'], 't_b': TB.hex(), 'keys_b': dict((n, kB[n].hex()) for n in ('eS', 'mS', 'eR', 'mR', 'check')),
       'mac_s': tr.mac_s(k, sid, YS, infoS).hex(), 'mac_r': tr.mac_r(k, sid, YS, YR, infoR).hex(),
       'frame_plain': 'hello transfer', 'frame_a_o_0': frame.hex(), 'frame_b_j_3_more': frame_j.hex()}
VF = os.path.join(HERE, 'data', 'xfer_vectors.json')
if not os.path.exists(VF):
    with open(VF, 'w', encoding='utf-8') as f:
        json.dump(vec, f, indent=1, ensure_ascii=False)
with open(VF, encoding='utf-8') as f:
    stored = json.load(f)
check(stored == json.loads(json.dumps(vec)), 'vectors: unchanged since they were published (shared with the web test)')
check(len(kA['digits']) == 6 and kA['digits'] != kB['digits'], 'check digits: 6, path A and B keys differ')
check(cs == __import__('hashlib').sha256(b'tn-xfer c' + YS + ns).digest(), '9.0.2: the commitment has no length prefixes (as the web)')
check(tr.info_text({'name': 'x', 'kind': 'kodi', 'profile': 'tv', 'ver': 7}) == b'{"kind":"kodi","name":"x","ver":"7"}',
      '9.0.2: info text = the web cleanInfo JSON')
pt, fl = tr.open_frame(kA, sid, 'S', 'o', 0, frame)
check(pt == b'hello transfer' and fl == 0, 'frame: opens')
raises(lambda: tr.open_frame(kA, sid, 'S', 'o', 1, frame), 'frame: wrong order refused', tr.XferError)
bad_frame = frame[:3] + bytes([frame[3] ^ 1]) + frame[4:]
raises(lambda: tr.open_frame(kA, sid, 'S', 'o', 0, bad_frame), 'frame: changed byte refused', tr.XferError)
raises(lambda: tr.open_frame(kA, sid, 'S', 'j', 0, frame), 'frame: other place refused', tr.XferError)
raises(lambda: tr.open_frame(kA, sid, 'R', 'o', 0, frame), 'frame: other direction keys refused', tr.XferError)
raises(lambda: tr.open_frame(kB, sid, 'S', 'o', 0, frame), 'frame: other keys refused', tr.XferError)


# ------------------------------------------------------------------ the in-memory Worker
class Worker(object):
    """9.0.2: the rules of worker/index.js xferOp / xferRoute (as=o|j, places o/j, info nested, no long poll)"""
    def __init__(self):
        self.lock = threading.Lock()
        self.s = {}
        self.codes = {}
        self.seen = []                      # every body, to prove k never travels
        self.calls = 0
        self.fail_next = 0                  # network drops to inject

    def http(self, method, url, body, headers, timeout):
        self.calls += 1
        if self.fail_next:
            self.fail_next -= 1
            raise tr.XferError('network')
        u = urllib.parse.urlparse(url)
        q = dict(urllib.parse.parse_qsl(u.query))
        parts = u.path.strip('/').split('/')
        self.seen.append((method, url, body or b''))
        if headers.get('Origin') != 'https://bennymat93.github.io':
            return 403, b''
        clean = lambda i: dict((k, str(v)[:40 if k == 'name' else 24]) for k, v in (i or {}).items() if k in ('kind', 'name', 'shell', 'ver'))
        with self.lock:
            if parts[1] == 'open':
                o = json.loads(body)
                if o.get('role') not in ('send', 'recv'):
                    return 400, b'{"error":"body"}'
                sid = os.urandom(16).hex()
                self.s[sid] = {'role': o['role'], 'info': clean(o.get('info')), 'c': o.get('c'), 'join': None, 'reveal': None, 'm': {}}
                out = {'sid': sid, 'exp': int(time.time() * 1000) + 900000}
                if o['role'] == 'send':
                    code = '%04d' % (len(self.codes) + 1234)
                    self.codes[code] = sid
                    out['code'] = code
                return 200, json.dumps(out).encode()
            if parts[1] == 'code':
                sid = self.codes.pop(parts[2], None)
                if not sid or sid not in self.s:
                    return 404, b'{"error":"code"}'
                S = self.s[sid]
                return 200, json.dumps({'sid': sid, 'c': S['c'], 'info': S['info']}).encode()
            sid = parts[1]
            S = self.s.get(sid)
            if len(parts) > 2 and parts[2] == 'm' and parts[3] not in ('o', 'j'):
                return 404, b'{"error":"path"}'
            if S is None:
                return 404, b'{"error":"gone"}'
            if method == 'DELETE':
                self.s.pop(sid, None)
                return 204, b''
            if parts[2] in ('join', 'reveal'):
                if S[parts[2]] is not None:
                    return 409, b'{"error":"taken"}'
                b = json.loads(body)
                keep = dict((k, b[k]) for k in ('y', 'n', 'mac') if isinstance(b.get(k), str))
                if b.get('info'):
                    keep['info'] = clean(b['info'])
                S[parts[2]] = keep
                return 204, b''
            if parts[2] == 'peer':
                if q.get('as') == 'o':
                    return 200, json.dumps({'join': S['join']}).encode()
                return 200, json.dumps({'reveal': S['reveal'], 'role': S['role'], 'info': S['info']}).encode()
            if parts[2] == 'm':
                key = (parts[3], int(parts[4]))
                if method == 'PUT':
                    if S['join'] is None:
                        return 409, b'{"error":"alone"}'
                    if key in S['m']:
                        return 409, b'{"error":"seq"}'
                    S['m'][key] = body
                    return 204, b''
                if key not in S['m']:
                    return 204, b''
                return 200, S['m'].pop(key)
        return 400, b''


tr.POLL = 0.01
W = Worker()
client = tr.Client('https://w.example', W.http, sleep=lambda t: None)


# ------------------------------------------------------------------ fake hosts
class Host(object):
    def __init__(self, sett, users=None, data=None, files=None, acl_doc=None):
        self.sett = sett
        self._users = users or [{'id': 'u1', 'name': '', 'created': 1, 'renamed': 0, 'deleted': 0}]
        self.data = data or {}
        self.files = files or {}
        self._acl = acl_doc or {}
        self.root = TMP
        self.snap = 0

    def users(self):
        return json.loads(json.dumps(self._users))

    def set_users(self, lst):
        self._users = lst
        return True

    def user_data(self, uid):
        return json.loads(json.dumps(self.data.get(uid) or {'history': [], 'favourites': [], 'removed': [], 'searches': [], 'marks': {}}))

    def put_user_data(self, uid, d):
        self.data[uid] = d

    def settings(self, aid):
        return dict(self.sett[aid]) if aid in self.sett else None

    def set_setting(self, aid, key, v):
        self.sett[aid][key] = v
        return True

    def file(self, name):
        return self.files.get(name)

    def put_file(self, name, obj):
        self.files[name] = obj

    def acl(self):
        return self._acl

    def set_acl(self, d):
        self._acl = acl.merge_acl(self._acl, d)

    def current_user(self):
        return 'u1'

    def snapshot(self):
        self.snap += 1


class Eng(object):
    def __init__(self, auth):
        self.auth = auth

    def authorized(self):
        return self.auth


class Ui(object):
    def __init__(self, yes=True):
        self.yes, self.code, self.log = yes, None, []

    def show_code(self, code, exp):
        self.code = code

    def status(self, key, **kw):
        self.log.append(key)

    def cancelled(self):
        return False

    def confirm_check(self, peer, digits):
        self.digits = digits
        return self.yes


NOVA_ID, TELE = 'plugin.video.nova', 'plugin.video.telescope'
check(tr.klass('tmdb_key') == 'copy' and tr.klass('tg_session') == 'never' and tr.klass('readahead') == 'device'
      and tr.klass('brand_ver') == 'never' and tr.klass('gd_client_id') == 'kodi' and tr.klass('subs_folder') == 'device',
      'classes: copy / never / device / kodi-only')

snd = Host({NOVA_ID: {'tmdb_key': 'TM', 'gemini_key': 'GK', 'readahead': '50', 'brand_ver': '7.0.0', 'gd_client_id': 'DESK',
                      'debug': 'true', 'string_session': 'XX', 'empty_one': ''},
            TELE: {'api_id': '111', 'api_hash': 'aaa', 'phone': '+972'}},
           users=[{'id': 'u1', 'name': '', 'created': 1, 'renamed': 0, 'deleted': 0},
                  {'id': 'u2', 'name': 'Kid', 'created': 5, 'renamed': 5, 'deleted': 0}],
           data={'u1': {'history': [{'id': 'h1', 'ts': 10}], 'favourites': [], 'removed': [], 'searches': [], 'marks': {}},
                 'u2': {'history': [], 'favourites': [{'id': 'f1', 'ts': 3}], 'removed': [], 'searches': [], 'marks': {}}},
           files={'iptv.json': {'x': 1}})
rcv = Host({NOVA_ID: {'tmdb_key': '', 'readahead': '200', 'empty_one': 'mine', 'debug': 'false'},
            TELE: {'api_id': '999', 'api_hash': 'zzz', 'phone': ''}})
me_s = {'kind': 'kodi', 'shell': 'kodi', 'name': 'Salon', 'ver': '7.0.1'}
me_r = {'kind': 'kodi', 'shell': 'kodi', 'name': 'Bedroom', 'ver': '7.0.1'}

# path A, Kodi -> Kodi (no zip in the test: zip_fn None)
ui_s, ui_r = Ui(), Ui()
out = {}
th = threading.Thread(target=lambda: out.update(s=tr.run_sender(ui_s, client, snd, Eng(False), me_s, None)))
th.start()
for _ in range(100):
    if ui_s.code:
        break
    time.sleep(0.02)
check(bool(ui_s.code) and len(ui_s.code) == 4, 'A: the sender shows a 4-digit code')
ch, peer, digits = tr.receiver_by_code(client, ui_s.code, me_r, 10)
res = tr.run_receiver(ui_r, ch, rcv, Eng(True), lambda pv: 'merge', None, digits)
th.join(10)
S = out.get('s') or {}
check(S.get('ok') and res.get('ok'), 'A: both sides finish')
check(tr.shown(digits) == ui_s.digits, 'A: the same 6-digit check on both sides')
check(S.get('diff') == [], 'A: the sender sees no differences (%s)' % S.get('diff'))
n = rcv.sett[NOVA_ID]
check(n['tmdb_key'] == 'TM' and n['gemini_key'] == 'GK', 'A: keys copied')
check(n['readahead'] == '200' and n['debug'] == 'false', 'A: device keys kept')
check('brand_ver' not in n and 'string_session' not in n, 'A: never / session keys not copied')
check(n['gd_client_id'] == 'DESK', 'A: Kodi-only key copied Kodi -> Kodi')
check(n['empty_one'] == 'mine', 'A: merge: an empty value does not wipe a filled one')
t = rcv.sett[TELE]
check(t['api_id'] == '999' and t['api_hash'] == 'zzz' and t['phone'] == '+972', 'A: signed-in receiver keeps its Telegram app id; phone copied')
check(len([u for u in rcv._users if not u.get('deleted')]) == 2 and rcv.data['u2']['favourites'][0]['id'] == 'f1', 'A: users and lists arrive')
check(rcv.files.get('iptv.json') == {'x': 1} and rcv.snap == 1, 'A: files arrive, an undo copy is made first')
check('telegram' not in res['manual'] and 'services' in res['manual'], 'A: manual list (signed in: no Telegram row)')

# the sender refuses the check -> nothing travels
ui_s2 = Ui(yes=False)
out2 = {}
th = threading.Thread(target=lambda: out2.update(s=tr.run_sender(ui_s2, client, snd, Eng(False), me_s, None)))
th.start()
for _ in range(100):
    if ui_s2.code:
        break
    time.sleep(0.02)
rcv2 = Host({NOVA_ID: {'tmdb_key': ''}})
try:
    ch2, _, _ = tr.receiver_by_code(client, ui_s2.code, me_r, 10)
except tr.XferError:
    ch2 = None                                         # the sender ended the session first
th.join(10)
r2 = tr.run_receiver(Ui(), ch2, rcv2, None, lambda pv: 'merge', None) if ch2 else {'ok': False}
check(not out2['s']['ok'] and not r2['ok'] and rcv2.sett[NOVA_ID]['tmdb_key'] == '', 'A: a refused check sends nothing')

# 7.0.3: the receiver also confirms the 6 digits; a "no" there cancels and nothing is applied
class RUi(Ui):
    def __init__(self, yes):
        Ui.__init__(self)
        self.ryes, self.rseen = yes, None

    def confirm_recv(self, peer, digits):
        self.rseen = digits
        return self.ryes


ui_s4 = Ui()
out4 = {}
th = threading.Thread(target=lambda: out4.update(s=tr.run_sender(ui_s4, client, snd, Eng(False), me_s, None)))
th.start()
for _ in range(100):
    if ui_s4.code:
        break
    time.sleep(0.02)
rcv4 = Host({NOVA_ID: {'tmdb_key': ''}})
ch4, _, dg4 = tr.receiver_by_code(client, ui_s4.code, me_r, 10)
rui4 = RUi(False)
r4 = tr.run_receiver(rui4, ch4, rcv4, None, lambda pv: 'merge', None, dg4)
th.join(10)
check(rui4.rseen == tr.shown(dg4), '7.0.3: the receiver is asked to confirm the same 6 digits')
check(not r4['ok'] and r4.get('reason') == 'check_mismatch' and rcv4.sett[NOVA_ID]['tmdb_key'] == '',
      '7.0.3: a receiver "no" applies nothing (%s)' % r4.get('reason'))
check(not (out4.get('s') or {}).get('ok'), '7.0.3: the sender learns the transfer was cancelled')

# a code-guesser who does not hold the sender's commitment: the reveal does not match
s3 = tr.Sender(client, me_s)
W.s[s3.sid]['c'] = tr.b64u(b'\x00' * 32)      # the Worker lies about the commitment
th = threading.Thread(target=lambda: s3.wait(5))
th.start()
raises(lambda: tr.receiver_by_code(client, s3.code, me_r, 5), 'A: a commitment that does not match is refused', tr.XferError)
th.join(6)
raises(lambda: client.code('12a4'), 'A: a malformed code is refused locally', tr.XferError)
raises(lambda: client.code('9999'), 'A: an unknown code -> not_found', tr.XferError)

# path B: the receiver's QR, a scanning sender (web / phone); big message across several frames
qrr = tr.QrReceiver(client, me_r)
check(qrr.url.startswith(tr.WEB + '#xfer=' + qrr.sid + '.'), 'B: QR = web url with sid.k in the fragment')
got = {}
th = threading.Thread(target=lambda: got.update(ch=tr.sender_by_qr(client, qrr.url, infoR, 10)))
th.start()
chr_ = None
for _ in range(50):
    chr_ = qrr.poll(1)
    if chr_:
        break
th.join(10)
chs = got.get('ch')
check(chr_ is not None and chs is not None, 'B: both sides open the channel (MACs verified)')
big = {'t': 'x', 'blob': os.urandom(900 * 1024).hex()}
th = threading.Thread(target=lambda: chs.send(big))
th.start()
back = chr_.recv(20)
th.join(10)
check(back == big and chs.seq_out > 1, 'B: a message larger than one frame arrives whole (%d frames)' % chs.seq_out)
kb = tr.b64u(qrr.k)
check(not any(kb.encode() in (b or b'') or kb in u for _, u, b in W.seen), 'B: k never reaches the Worker')
qrr2 = tr.QrReceiver(client, me_r)
wrong = qrr2.url[:-3] + ('AAA' if not qrr2.url.endswith('AAA') else 'BBB')
def _quiet():
    try:
        tr.sender_by_qr(client, wrong, infoR, 3)
    except tr.XferError:
        pass
th = threading.Thread(target=_quiet)
th.start()
time.sleep(0.3)
raises(lambda: qrr2.poll(1), 'B: a sender without the right k is refused', tr.XferError)
th.join(5)

# owner lock: a non-owner sender of a locked household exports only its own lists; incoming deletes are filtered
p = tr.build_payload(snd, 'kodi', me_s, None, export_all=False)
check(list(p['doc']['data']) == ['u1'], 'acl: not owner -> only the active profile\'s lists')
lock = {'admin': ['u1', 5], 'pin': {'u1': [acl.hash_pin('123456', rounds=1000), 5]}}
rc3 = Host({NOVA_ID: {}}, acl_doc=lock)
pl = {'app': 'tn-xfer', 'from': me_s, 'doc': {'users': [{'id': 'u1', 'name': 'X', 'created': 1, 'renamed': 0, 'deleted': 900}],
                                               'data': {}, 'settings': {}, 'files': {}}}
acl.save(TMP, lock)
r3 = tr.apply_payload(rc3, pl, 'merge', TMP)
check(rc3._users[0]['deleted'] == 0, 'acl: a transfer cannot delete a protected profile')
check(tr.compare({'users': {'count': 2}}, {'users': {'count': 1}}) == ['users'], 'compare: lists the differing section')
raises(lambda: tr.apply_payload(rc3, {'app': 'other'}), 'apply: not a transfer payload refused', tr.XferError)

# 7.0.1: a Kodi->Kodi zip never carries the owner lock / users / user data, add-ons only when allowed
import zipfile as _zf
_b = io.BytesIO()
with _zf.ZipFile(_b, 'w') as _z:
    for _n in ('bn_backup.txt', 'addon_data/plugin.video.nova/acl.json', 'addon_data/plugin.video.nova/users.json',
               'addon_data/plugin.video.nova/users/u2/history.json', 'addon_data/plugin.video.nova/history.json',
               'addon_data/plugin.video.nova/settings.xml', 'addons/plugin.x/addon.xml'):
        _z.writestr(_n, '<settings><setting id="helper_token">t</setting><setting id="lang">he</setting></settings>'
                    if _n.endswith('settings.xml') else 'x')
with _zf.ZipFile(_b) as _z:
    _names = _zf.ZipFile(io.BytesIO(tr.filter_zip(_z, False))).namelist()
    _names2 = _zf.ZipFile(io.BytesIO(tr.filter_zip(_z, True))).namelist()
    _priv = tr.sender_private_keys(_z, 'plugin.video.nova')
check(_names == ['bn_backup.txt', 'addon_data/plugin.video.nova/settings.xml'], 'zip filter: no acl / users / user data / add-ons')
check('addons/plugin.x/addon.xml' in _names2, 'zip filter: add-ons after the warning')
check(('helper_token' in _priv) == (tr.klass('helper_token') in ('never', 'device')) and 'lang' not in _priv or tr.klass('lang') in ('never', 'device'),
      'zip: the sender private keys found')

# 9.0.2: the failure modes of the owner's report (03/12)
_s6 = tr.Sender(client, me_s)
W.fail_next = 2
check(tr.Client('https://w.example', W.http, sleep=lambda t: None).peer(_s6.sid, 'o') == {'join': None},
      '9.0.2: two dropped requests are tried again (no error)')
W.fail_next = 9
raises(lambda: tr.Client('https://w.example', W.http, sleep=lambda t: None).peer('0' * 32, 'o'), '9.0.2: a dead network ends with "network"', tr.XferError)
W.fail_next = 0
slept = []
s5 = tr.Sender(client, me_s)
c0 = W.calls
raises(lambda: tr._wait_peer(client, s5.sid, 'o', 'join', 0.05, lambda: False, sleep=lambda t: (slept.append(t), time.sleep(0.01))),
       '9.0.2: nobody joins -> timeout', tr.XferError)
check(slept and W.calls - c0 <= len(slept) + 1, '9.0.2: the wait sleeps between looks (no tight loop): %d calls' % (W.calls - c0))
check(all(('r_' + r) in tr.STR for r in ('limit', 'timeout', 'network', 'gone', 'not_found', 'peer_cancel')), '9.0.2: limit / timeout have texts')
pw = tr.build_payload(snd, 'phone', me_s, None)
check(pw['web']['cfg'].get('tmdb_key') == 'TM' and 'readahead' not in pw['web']['cfg'] and pw['sections']['stores'] is False,
      '9.0.2: Kodi -> browser carries web.cfg (copy keys only)')
rw = Host({NOVA_ID: {'tmdb_key': '', 'readahead': '9', 'flag': 'false'}})
webp = {'v': 1, 'app': 'tn-xfer', 'from': {'kind': 'phone'}, 'web': {'cfg': {'tmdb_key': 'W', 'readahead': 1, 'flag': True, 'unknown': 'x'}, 'stores': {}, 'idb': {}}}
rr = tr.apply_payload(rw, webp, 'merge')
check(rw.sett[NOVA_ID] == {'tmdb_key': 'W', 'readahead': '9', 'flag': 'true'}, '9.0.2: browser -> Kodi takes known ids, keeps device ids (%s)' % rw.sett[NOVA_ID])
check(tr.parse_qr('https://x/web/#xfer=' + '0' * 32 + '.' + 'A' * 22) is not None and tr.parse_qr('#xfer=zz') is None, '9.0.2: QR text parsed as the web does')

print('TRANSFER TESTS OK' if not bad else 'TRANSFER TESTS: %d problems' % len(bad))
sys.exit(1 if bad else 0)
