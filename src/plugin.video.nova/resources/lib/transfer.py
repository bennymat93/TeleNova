# -*- coding: utf-8 -*-
"""7.0.1: "Transfer & Sync" (העברה וסנכרון) - Kodi side (design_transfer, corrected direction):
  RECEIVER shows a 4-digit code entry + a QR (sid.k for the sender's scanner);
  SENDER shows its 4-digit code (Kodi has no camera, so a Kodi sender is always path A).
Python 3.8, no Kodi import at module level (tests: qa/t_transfer.py with a fake Worker).

==== Contract (shared with the web builder T: web/xfer.js; the Worker owner implements the endpoints) ====
Rendezvous on HELPER (Origin header https://bennymat93.github.io sent by this client):
  POST /xfer/open {role:'send'|'recv', kind, shell, name, ver, c?(b64u)}   -> {sid, code?(sender only), exp}
  GET  /xfer/code/<4d>                                                  -> {sid, c, kind, shell, name} (consumes)
  POST /xfer/<sid>/join   {role, y(b64u 65B point), info, mac?}          -> {ok}  (409 = taken)
  POST /xfer/<sid>/reveal {role, y, n?(b64u 16B), info?, mac?}           -> {ok}
  GET  /xfer/<sid>/peer?role=<me>&wait=25  -> {join: obj|null, reveal: obj|null}  posted by the OTHER role
  PUT  /xfer/<sid>/m/<S|R>/<seq>  (octet-stream frame)   GET same ?wait=25 -> frame bytes | 204   (read once)
  DELETE /xfer/<sid>
Path A: sender open(c=cS) -> code; receiver code lookup -> join(recv, YR, infoR); sender sees join -> reveal(send,
  YS, nS, infoS); receiver checks SHA256 commit. Both show the 6-digit check; the SENDER must confirm before data.
Path B: receiver open(role recv) -> QR "<WEB>#xfer=<sid>.<b64u k(16)>"; sender join(send, YS, infoS, macS);
  receiver verifies macS -> reveal(recv, YR, infoR, macR); sender verifies macR. No check digits.
Crypto (byte exact; vectors in qa/data/xfer_vectors_kodi.json):
  lp(x) = len(x) as 4-byte big endian || x;  info bytes = canonical JSON (sorted keys, separators ',' ':', UTF-8)
  ECDH P-256 (p256.py): point = 65B uncompressed, z = 32B X
  cS = SHA256("tn-xfer c" || lp(YS) || lp(nS))           (path B: cS = b'')
  T  = SHA256(lp(sid) || lp(cS) || lp(YS) || lp(YR) || lp(infoS) || lp(infoR))     sid = ASCII
  salt = T (path A) | SHA256(k || T) (path B);  OKM = HKDF-SHA256(z, salt, "tn-xfer v1", 160)
  kE_S, kM_S, kE_R, kM_R, kCheck = OKM split in 32B;  check = int(kCheck[0:4] BE) % 10^6, 6 digits "482 193"
  macS = HMAC(k, "S" || lp(sid) || lp(YS) || lp(infoS));  macR = HMAC(k, "R" || lp(sid) || lp(YS) || lp(YR) || lp(infoR))
  frame = flags(1) || seq(8 BE) || ct || tag(32); ct = pt XOR keystream, block i = HMAC(kE_dir, seq8 || i8)
  tag = HMAC(kM_dir, lp(sid) || dir(1 'S'|'R') || seq8 || flags1 || len4(ct) || ct); flags bit0 = last piece of message
  message = zlib(canonical JSON), split in pieces of CHUNK bytes, seq counts frames per direction from 0
Messages: S->R {t:'preview', counts, from, drop}; R->S {t:'ready', mode:'merge'|'replace'} | {t:'cancel'};
  S->R {t:'payload', p}; R->S {t:'applied', manifest, manual}; Telegram as pairflow (token/verdict/need_password/
  password/password_result); {t:'done', login}.
Payload p: {v:1, app:'tn-xfer', from:{kind,shell,name,ver}, doc:{users, data, settings:{addon:{k:v}}, files, acl},
  kodi:{zip: b64}? (Kodi->Kodi only), manifest:{section:{count, sha256}}, manual:[...]}; settings are plain values
  inside the encrypted channel. Web stores ride in doc.settings['web'] (TWINS section) untouched by Kodi.
Users data obeys the owner lock: acl.filter_incoming on apply; a sender that is not owner-unlocked sends only its
  active profile's lists when an owner PIN exists (TNUsersAcl.can('export_all')).
Kodi entry points (default.py): transfer.entry('menu'|'receive'|'send'|'manual')
"""
import base64
import hashlib
import hmac
import json
import os
import re
import threading
import time
import zlib

HELPER = 'https://telenova-helper.hmi-analyzer.workers.dev'
ORIGIN = 'https://bennymat93.github.io'
WEB = 'https://bennymat93.github.io/TeleNova/web/'
INFO = b'tn-xfer v1'
CHUNK = 512 * 1024
MAX_SESSION = 25 * 1024 * 1024
ZIP_MAX = 18 * 1024 * 1024
WAIT = 25
CODE_TTL = 600
UNDO = 'xfer_undo.zip'
UNDO_DAYS = 1

# classification (mirror of twins.js XFER_CLASS for Kodi keys; autosync.LOCAL and the session rule come first)
NEVER = re.compile(r'^(helper_token|port|debug|synced|sync_meta|brand_ver|bn_player_ver|brand_offer|tv_offer|'
                   r'install_seen|aio_done|deps_zip|wizard_shown|\w+_done|stream_\w+|rd_dead|iptv_probe)$')
DEVICE = re.compile(r'^(device|zoom|lite|pl_perf|net_bw\w*|player_vol|osk_\w+|readahead|cache_mb|max_mbit|'
                    r'device_profile|ui_sounds|open_on_start|sub_server|subs_folder)$')
KODI_ONLY = re.compile(r'^gd_client_\w+$')                # a Desktop client a browser cannot use
TG_GUARD = ('api_id', 'api_hash', 'tg_api')               # never over a signed-in receiver


class XferError(Exception):
    pass


# ------------------------------------------------------------------ bytes
def lp(x):
    x = x if isinstance(x, bytes) else str(x).encode('utf-8')
    return len(x).to_bytes(4, 'big') + x


def canon(obj):
    return json.dumps(obj, sort_keys=True, ensure_ascii=False, separators=(',', ':')).encode('utf-8')


def b64u(b):
    return base64.urlsafe_b64encode(b).rstrip(b'=').decode('ascii')


def unb64u(s):
    s = str(s or '')
    return base64.urlsafe_b64decode(s + '=' * (-len(s) % 4))


def hkdf(ikm, salt, info, length):
    prk = hmac.new(salt, ikm, hashlib.sha256).digest()
    out, t, i = b'', b'', 1
    while len(out) < length:
        t = hmac.new(prk, t + info + bytes([i]), hashlib.sha256).digest()
        out += t
        i += 1
    return out[:length]


# ------------------------------------------------------------------ crypto
def commit(ys, ns):
    return hashlib.sha256(b'tn-xfer c' + lp(ys) + lp(ns)).digest()


def transcript(sid, cs, ys, yr, info_s, info_r):
    return hashlib.sha256(lp(sid) + lp(cs) + lp(ys) + lp(yr) + lp(canon(info_s)) + lp(canon(info_r))).digest()


def derive(z, t, k=None):
    salt = t if k is None else hashlib.sha256(k + t).digest()
    okm = hkdf(z, salt, INFO, 160)
    keys = dict(zip(('eS', 'mS', 'eR', 'mR', 'check'), [okm[i:i + 32] for i in range(0, 160, 32)]))
    keys['digits'] = check_digits(keys['check'])
    return keys


def check_digits(kc):
    return '%06d' % (int.from_bytes(kc[:4], 'big') % 1000000)


def shown(digits):
    return '%s %s' % (digits[:3], digits[3:])


def mac_s(k, sid, ys, info_s):
    return hmac.new(k, b'S' + lp(sid) + lp(ys) + lp(canon(info_s)), hashlib.sha256).digest()


def mac_r(k, sid, ys, yr, info_r):
    return hmac.new(k, b'R' + lp(sid) + lp(ys) + lp(yr) + lp(canon(info_r)), hashlib.sha256).digest()


def _stream(ke, seq, n):
    out = bytearray()
    i = 0
    s8 = seq.to_bytes(8, 'big')
    while len(out) < n:
        out += hmac.new(ke, s8 + i.to_bytes(8, 'big'), hashlib.sha256).digest()
        i += 1
    return bytes(out[:n])


def _tag(km, sid, d, seq, flags, ct):
    return hmac.new(km, lp(sid) + d.encode('ascii') + seq.to_bytes(8, 'big') + bytes([flags]) +
                    len(ct).to_bytes(4, 'big') + ct, hashlib.sha256).digest()


def seal(keys, sid, d, seq, pt, last):
    ke, km = keys['e' + d], keys['m' + d]
    ks = _stream(ke, seq, len(pt))
    ct = bytes(a ^ b for a, b in zip(pt, ks))
    flags = 1 if last else 0
    return bytes([flags]) + seq.to_bytes(8, 'big') + ct + _tag(km, sid, d, seq, flags, ct)


def open_frame(keys, sid, d, want_seq, frame):
    """-> (plain, last); XferError on a bad tag / out-of-order frame"""
    if len(frame) < 41:
        raise XferError('short frame')
    flags, seq, ct, tag = frame[0], int.from_bytes(frame[1:9], 'big'), frame[9:-32], frame[-32:]
    if seq != want_seq:
        raise XferError('order')
    if not hmac.compare_digest(tag, _tag(keys['m' + d], sid, d, seq, flags, ct)):
        raise XferError('tag')
    ks = _stream(keys['e' + d], seq, len(ct))
    return bytes(a ^ b for a, b in zip(ct, ks)), bool(flags & 1)


# ------------------------------------------------------------------ the Worker client
def _urllib_http(method, url, body=None, headers=None, timeout=35):
    """-> (status, bytes)"""
    import urllib.error
    import urllib.request
    req = urllib.request.Request(url, data=body, method=method, headers=headers or {})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.status, r.read()
    except urllib.error.HTTPError as e:
        return e.code, e.read() if hasattr(e, 'read') else b''
    except (urllib.error.URLError, OSError) as e:
        raise XferError('network: %s' % type(e).__name__)


class Client(object):
    def __init__(self, base=HELPER, http=None):
        self.base = base.rstrip('/')
        self.http = http or _urllib_http

    def _call(self, method, path, obj=None, raw=None, timeout=35):
        h = {'Origin': ORIGIN, 'User-Agent': 'TeleNova-xfer'}
        body = None
        if obj is not None:
            body = canon(obj)
            h['Content-Type'] = 'application/json'
        elif raw is not None:
            body = raw
            h['Content-Type'] = 'application/octet-stream'
        st, data = self.http(method, self.base + path, body, h, timeout)
        return st, data

    def _json(self, method, path, obj=None, timeout=35):
        st, data = self._call(method, path, obj, timeout=timeout)
        if st == 204:
            return None
        if st == 409:
            raise XferError('taken')
        if st == 404:
            raise XferError('not_found')
        if st == 429:
            raise XferError('limit')
        if st >= 400:
            raise XferError('http %d' % st)
        try:
            return json.loads((data or b'{}').decode('utf-8'))
        except ValueError:
            raise XferError('bad json')

    def open(self, role, info, c=None):
        body = dict(info, role=role)
        if c is not None:
            body['c'] = b64u(c)
        return self._json('POST', '/xfer/open', body)

    def code(self, code):
        if not re.match(r'^\d{4}$', code or ''):
            raise XferError('bad code')
        return self._json('GET', '/xfer/code/%s' % code)

    def join(self, sid, body):
        return self._json('POST', '/xfer/%s/join' % sid, body)

    def reveal(self, sid, body):
        return self._json('POST', '/xfer/%s/reveal' % sid, body)

    def peer(self, sid, role, wait=WAIT):
        return self._json('GET', '/xfer/%s/peer?role=%s&wait=%d' % (sid, role, wait), timeout=wait + 10) or {}

    def put(self, sid, d, seq, frame):
        st, _ = self._call('PUT', '/xfer/%s/m/%s/%d' % (sid, d, seq), raw=frame)
        if st >= 400:
            raise XferError('put %d' % st)

    def get(self, sid, d, seq, wait=WAIT):
        st, data = self._call('GET', '/xfer/%s/m/%s/%d?wait=%d' % (sid, d, seq, wait), timeout=wait + 10)
        if st == 204:
            return None
        if st >= 400:
            raise XferError('get %d' % st)
        return data

    def delete(self, sid):
        try:
            self._call('DELETE', '/xfer/%s' % sid, timeout=10)
        except XferError:
            pass


def _sid_ok(sid):
    return bool(re.match(r'^[0-9a-f]{32}$', str(sid or '')))


# ------------------------------------------------------------------ the encrypted channel (pairflow's ch interface)
class Channel(object):
    def __init__(self, client, sid, keys, me, peer_info, cancelled=lambda: False):
        self.c, self.sid, self.keys = client, sid, keys
        self.out_d = 'S' if me == 'send' else 'R'
        self.in_d = 'R' if me == 'send' else 'S'
        self.seq_out = self.seq_in = 0
        self.peer_info = peer_info or {}
        self.peer_name = str(self.peer_info.get('name') or '')[:40]
        self.cancelled = cancelled
        self.sent = 0

    def send(self, obj):
        pt = zlib.compress(canon(obj), 6)
        self.sent += len(pt)
        if self.sent > MAX_SESSION:
            raise XferError('too_big')
        pieces = [pt[i:i + CHUNK] for i in range(0, len(pt), CHUNK)] or [b'']
        for i, piece in enumerate(pieces):
            frame = seal(self.keys, self.sid, self.out_d, self.seq_out, piece, i == len(pieces) - 1)
            self.c.put(self.sid, self.out_d, self.seq_out, frame)
            self.seq_out += 1

    def recv(self, timeout=120):
        end = time.time() + timeout
        buf = b''
        while True:
            if self.cancelled():
                raise XferError('cancelled')
            left = end - time.time()
            if left <= 0:
                raise XferError('timeout')
            frame = self.c.get(self.sid, self.in_d, self.seq_in, int(min(WAIT, max(1, left))))
            if frame is None:
                continue
            pt, last = open_frame(self.keys, self.sid, self.in_d, self.seq_in, frame)
            self.seq_in += 1
            buf += pt
            if len(buf) > MAX_SESSION:
                raise XferError('too_big')
            if last:
                try:
                    return json.loads(zlib.decompress(buf).decode('utf-8'))
                except (zlib.error, ValueError, UnicodeDecodeError):
                    raise XferError('bad message')

    def close(self):
        self.c.delete(self.sid)


# ------------------------------------------------------------------ handshakes
def _wait_peer(client, sid, me, part, timeout, cancelled):
    end = time.time() + timeout
    while time.time() < end:
        if cancelled():
            raise XferError('cancelled')
        got = client.peer(sid, me, int(min(WAIT, max(1, end - time.time())))) or {}
        if isinstance(got.get(part), dict):
            return got[part]
    raise XferError('timeout')


class Sender(object):
    """path A on the sending device: open -> show code -> wait for the receiver -> reveal -> check digits"""

    def __init__(self, client, info, keypair=None, rand=os.urandom):
        from . import p256
        self.p = p256
        self.client, self.info = client, info
        self.d, self.ys = keypair or p256.keypair(rand)
        self.ns = rand(16)
        self.cs = commit(self.ys, self.ns)
        r = client.open('send', info, self.cs) or {}
        self.sid, self.code, self.exp = r.get('sid'), str(r.get('code') or ''), r.get('exp')
        if not _sid_ok(self.sid) or not re.match(r'^\d{4}$', self.code):
            raise XferError('bad open')

    def wait(self, timeout=CODE_TTL, cancelled=lambda: False):
        """-> (peer info, check digits); the caller must get the user's yes before channel()"""
        j = _wait_peer(self.client, self.sid, 'send', 'join', timeout, cancelled)
        self.yr = unb64u(j.get('y'))
        self.p.decode(self.yr)
        self.peer_info = j.get('info') if isinstance(j.get('info'), dict) else {}
        self.client.reveal(self.sid, {'role': 'send', 'y': b64u(self.ys), 'n': b64u(self.ns), 'info': self.info})
        z = self.p.shared(self.d, self.yr)
        self.keys = derive(z, transcript(self.sid, self.cs, self.ys, self.yr, self.info, self.peer_info))
        return self.peer_info, self.keys['digits']

    def channel(self, cancelled=lambda: False):
        return Channel(self.client, self.sid, self.keys, 'send', self.peer_info, cancelled)


def receiver_by_code(client, code, info, timeout=60, cancelled=lambda: False, keypair=None, rand=os.urandom):
    """path A on the receiving device -> (Channel, peer info, check digits)"""
    from . import p256
    r = client.code(code) or {}
    sid, cs = r.get('sid'), unb64u(r.get('c'))
    if not _sid_ok(sid) or len(cs) != 32:
        raise XferError('bad code')
    d, yr = keypair or p256.keypair(rand)
    client.join(sid, {'role': 'recv', 'y': b64u(yr), 'info': info})
    rv = _wait_peer(client, sid, 'recv', 'reveal', timeout, cancelled)
    ys, ns = unb64u(rv.get('y')), unb64u(rv.get('n'))
    if not hmac.compare_digest(commit(ys, ns), cs):
        raise XferError('commit')
    peer = rv.get('info') if isinstance(rv.get('info'), dict) else {}
    keys = derive(p256.shared(d, ys), transcript(sid, cs, ys, yr, peer, info))
    return Channel(client, sid, keys, 'recv', peer, cancelled), peer, keys['digits']


class QrReceiver(object):
    """path B on the receiving device: a session whose QR the sender scans"""

    def __init__(self, client, info, keypair=None, rand=os.urandom):
        from . import p256
        self.p = p256
        self.client, self.info = client, info
        self.d, self.yr = keypair or p256.keypair(rand)
        self.k = rand(16)
        r = client.open('recv', info) or {}
        self.sid = r.get('sid')
        if not _sid_ok(self.sid):
            raise XferError('bad open')
        self.url = '%s#xfer=%s.%s' % (WEB, self.sid, b64u(self.k))

    def poll(self, wait=5):
        """one look; -> Channel when a sender joined (verified), None otherwise"""
        got = self.client.peer(self.sid, 'recv', wait) or {}
        j = got.get('join')
        if not isinstance(j, dict):
            return None
        ys = unb64u(j.get('y'))
        self.p.decode(ys)
        peer = j.get('info') if isinstance(j.get('info'), dict) else {}
        if not hmac.compare_digest(unb64u(j.get('mac')), mac_s(self.k, self.sid, ys, peer)):
            raise XferError('mac')
        self.client.reveal(self.sid, {'role': 'recv', 'y': b64u(self.yr), 'info': self.info,
                                      'mac': b64u(mac_r(self.k, self.sid, ys, self.yr, self.info))})
        keys = derive(self.p.shared(self.d, ys), transcript(self.sid, b'', ys, self.yr, peer, self.info), self.k)
        return Channel(self.client, self.sid, keys, 'recv', peer)

    def close(self):
        self.client.delete(self.sid)


def sender_by_qr(client, text, info, timeout=60, cancelled=lambda: False, keypair=None, rand=os.urandom):
    """path B on a sending device that scanned "...#xfer=<sid>.<k>" (Kodi has no scanner: used by tests / tools)"""
    from . import p256
    m = re.search(r'xfer[=/]([0-9a-f]{32})\.([A-Za-z0-9_-]{22})', text or '')
    if not m:
        raise XferError('bad qr')
    sid, k = m.group(1), unb64u(m.group(2))
    d, ys = keypair or p256.keypair(rand)
    client.join(sid, {'role': 'send', 'y': b64u(ys), 'info': info, 'mac': b64u(mac_s(k, sid, ys, info))})
    rv = _wait_peer(client, sid, 'send', 'reveal', timeout, cancelled)
    yr = unb64u(rv.get('y'))
    peer = rv.get('info') if isinstance(rv.get('info'), dict) else {}
    if not hmac.compare_digest(unb64u(rv.get('mac')), mac_r(k, sid, ys, yr, peer)):
        raise XferError('mac')
    keys = derive(p256.shared(d, yr), transcript(sid, b'', ys, yr, info, peer), k)
    return Channel(client, sid, keys, 'send', peer, cancelled)


# ------------------------------------------------------------------ what travels
def klass(key):
    """'never' | 'device' | 'kodi' | 'copy' for one add-on setting id"""
    from . import autosync
    k = str(key or '')
    if autosync.is_session(k) or NEVER.match(k):
        return 'never'
    if DEVICE.match(k) or autosync.LOCAL.match(k):
        return 'device'
    if KODI_ONLY.match(k):
        return 'kodi'
    return 'copy'


def _sha(obj):
    return hashlib.sha256(canon(obj)).hexdigest()


def manifest(doc, zip_b=None):
    doc = doc or {}
    out = {}
    for part in ('settings', 'files', 'data'):
        v = doc.get(part) or {}
        n = sum(len(x) for x in v.values() if isinstance(x, dict)) if part == 'settings' else len(v)
        out[part] = {'count': n, 'sha256': _sha(v)}
    users = [u for u in doc.get('users') or [] if isinstance(u, dict) and not u.get('deleted')]
    out['users'] = {'count': len(users), 'sha256': _sha(sorted(u.get('id', '') for u in users))}
    if zip_b is not None:
        out['zip'] = {'count': len(zip_b), 'sha256': hashlib.sha256(zip_b).hexdigest()}
    return out


def build_payload(host, to_kind, me, zip_fn=None, export_all=True):
    """host: autosync.KodiHost-like. to_kind: the receiver's kind ('kodi' or a web kind). zip_fn() -> bytes|None"""
    from . import autosync
    doc = {'users': host.users(), 'data': {}, 'settings': {}, 'files': {}}
    for aid in autosync.ADDONS:
        vals = host.settings(aid)
        if not vals:
            continue
        keep = {}
        for k, v in vals.items():
            c = klass(k)
            if c == 'copy' or (c == 'kodi' and to_kind == 'kodi'):
                keep[k] = v
        doc['settings'][aid] = keep
    for name in autosync.FILES:
        obj = host.file(name)
        if obj is not None:
            doc['files'][name] = obj
    from . import syncdoc
    cur = host.current_user() if hasattr(host, 'current_user') else None
    for u in syncdoc.live_users(doc['users']):
        if export_all or u.get('id') == cur:
            doc['data'][u['id']] = host.user_data(u['id'])
    if hasattr(host, 'acl'):
        a = host.acl()
        if a:
            doc['acl'] = a
    p = {'v': 1, 'app': 'tn-xfer', 'from': me, 'doc': doc}
    zb = None
    if to_kind == 'kodi' and zip_fn:
        zb = zip_fn()
        if zb and len(zb) <= ZIP_MAX:
            p['kodi'] = {'zip': base64.b64encode(zb).decode('ascii')}
        else:
            zb = None
    p['manifest'] = manifest(doc, zb)
    return p


def preview(p):
    m = p.get('manifest') or {}
    return {'t': 'preview', 'from': p.get('from') or {},
            'counts': dict((k, (v or {}).get('count', 0)) for k, v in m.items())}


def tg_signed_in(host):
    try:
        return bool(host.tg_authorized())
    except Exception:
        return False


def apply_payload(host, p, mode='merge', root=None, signed_in=False):
    """-> {'manifest': of what was applied, 'applied': n, 'manual': [ids], 'restart': bool}
    The receiver keeps its NEVER / DEVICE values, its Telegram session and (signed in) its Telegram app id."""
    from . import autosync, syncdoc
    if not isinstance(p, dict) or p.get('app') != 'tn-xfer':
        raise XferError('not a transfer')
    doc = p.get('doc') or {}
    if root is not None:
        try:
            from . import acl
            doc = acl.filter_incoming(doc, acl.load(root))
        except ImportError:
            pass
    n = 0
    mine = {}
    for aid in autosync.ADDONS:
        mine[aid] = host.settings(aid)
    applied_settings = {}
    order = sorted((doc.get('settings') or {}).items(), key=lambda kv: kv[0] == 'plugin.video.telescope')
    for aid, kv in order:
        if aid not in autosync.ADDONS or not isinstance(kv, dict) or mine.get(aid) is None:
            continue                                  # the "web" section and add-ons not installed here
        have = mine[aid] or {}
        got = applied_settings.setdefault(aid, {})
        for k, v in kv.items():
            c = klass(k)
            if c in ('never', 'device') or not isinstance(v, str):
                continue
            if c == 'kodi' and (p.get('from') or {}).get('kind') != 'kodi':
                continue
            if k in TG_GUARD and signed_in and have.get(k):
                got[k] = have.get(k)
                continue
            if k == 'subs_folder' and not os.path.isdir(v):
                continue
            if mode == 'merge' and v == '' and have.get(k):
                got[k] = have.get(k)                  # an empty value never wipes a filled one
                continue
            if have.get(k) != v and host.set_setting(aid, k, v):
                n += 1
            got[k] = v
    files = {}
    for name, obj in (doc.get('files') or {}).items():
        if name in autosync.FILES and not autosync.is_session(name):
            host.put_file(name, obj)
            files[name] = obj
            n += 1
    users_in = [u for u in doc.get('users') or [] if isinstance(u, dict) and u.get('id')]
    if users_in:
        lst = users_in if mode == 'replace' else syncdoc.merge_users(host.users(), users_in)
        host.set_users(lst)
    data = {}
    for uid, d in (doc.get('data') or {}).items():
        if isinstance(d, dict):
            new = d if mode == 'replace' else syncdoc.merge_user_data(host.user_data(uid), d)
            host.put_user_data(uid, new)
            data[uid] = d
            n += 1
    if doc.get('acl') and hasattr(host, 'set_acl'):
        host.set_acl(doc['acl'])
    restart = False
    z = (p.get('kodi') or {}).get('zip')
    zb = None
    if z and hasattr(host, 'apply_zip'):
        zb = base64.b64decode(z)
        restart = bool(host.apply_zip(zb))
    got_doc = {'users': users_in, 'data': data, 'settings': dict((a, v) for a, v in (doc.get('settings') or {}).items()
                                                                 if a in applied_settings), 'files': files}
    man = manifest(got_doc, zb)
    man['settings'] = {'count': sum(len(v) for v in applied_settings.values()), 'sha256': ''}
    manual = manual_items(host, p, signed_in)
    return {'manifest': man, 'applied': n, 'manual': manual, 'restart': restart}


def manual_items(host, p, signed_in):
    out = []
    if not signed_in:
        out.append('telegram')
    sett = ((p.get('doc') or {}).get('settings') or {}).get('plugin.video.nova') or {}
    if not os.path.exists(os.path.join(getattr(host, 'root', '') or '', 'gdrive_token.json')):
        out.append('gdrive')
    if sett.get('yt_key') or sett.get('youtube_key'):
        out.append('youtube')
    out.append('services')
    return out


def compare(sent, got):
    """-> list of section names whose counts differ (the sender's "✓ 143/143" or the exact differences)"""
    diff = []
    for k, v in (sent or {}).items():
        if k == 'settings':
            continue                                  # device / guarded keys are kept on purpose: counts differ
        if ((got or {}).get(k) or {}).get('count') != (v or {}).get('count'):
            diff.append(k)
    return diff


# ------------------------------------------------------------------ the two flows (ui = object with status/confirm)
def run_sender(ui, client, host, eng, me, zip_fn=None, export_all=True):
    """Kodi sends: path A (shows its code). ui needs: show_code(code, exp), status(key, **kw), confirm_check(peer,
    digits) -> bool, cancelled() -> bool, ask_password(hint). -> result dict"""
    from . import pairflow
    s = Sender(client, me)
    ui.show_code(s.code, s.exp)
    ch = None
    try:
        peer, digits = s.wait(CODE_TTL, ui.cancelled)
        if not ui.confirm_check(peer, shown(digits)):
            raise XferError('cancelled')
        ch = s.channel(ui.cancelled)
        p = build_payload(host, str(peer.get('kind') or ''), me, zip_fn, export_all)
        ui.status('preview')
        login_ok = bool(eng is not None and eng.authorized())
        ch.send(dict(preview(p), login=login_ok))
        r = ch.recv(600)
        if r.get('t') != 'ready':
            raise XferError('cancelled')
        ui.status('sending')
        ch.send({'t': 'payload', 'p': p})
        ack = ch.recv(600)
        if ack.get('t') != 'applied':
            raise XferError('protocol')
        diff = compare(p['manifest'], ack.get('manifest'))
        login = 'skipped'
        if login_ok and ack.get('want_login'):
            login = pairflow._sender_login(ch, ui, eng)
        return {'ok': True, 'peer': peer, 'diff': diff, 'manifest': p['manifest'], 'login': login}
    except Exception as e:                     # XferError, pairing.PairError (the Telegram steps), network
        return {'ok': False, 'reason': str(e) or type(e).__name__}
    finally:
        if ch:
            ch.close()
        else:
            client.delete(s.sid)


def run_receiver(ui, ch, host, eng, mode_fn, root=None, check=None):
    """after a handshake (code or QR): preview -> ready -> payload -> apply -> applied -> Telegram login"""
    from . import pairflow
    try:
        if check:
            ui.status('check', digits=shown(check))
        pv = ch.recv(600)
        if pv.get('t') != 'preview':
            raise XferError('protocol')
        # 7.0.3: the code path - nothing is taken until the viewer saw the same 6 digits on both screens (a relay in
        # the middle shows different digits). The QR path (check=None) carries its secret out of band.
        if check and hasattr(ui, 'confirm_recv') and not ui.confirm_recv(getattr(ch, 'peer_info', None) or {}, shown(check)):
            try:
                ch.send({'t': 'cancel'})
            except Exception:
                pass
            raise XferError('check_mismatch')
        mode = mode_fn(pv)
        if not mode:
            ch.send({'t': 'cancel'})
            raise XferError('cancelled')
        ch.send({'t': 'ready', 'mode': mode})
        ui.status('receiving')
        msg = ch.recv(900)
        if msg.get('t') != 'payload':
            raise XferError('protocol')
        if hasattr(host, 'snapshot'):
            host.snapshot()
        signed = bool(eng and eng.authorized())
        res = apply_payload(host, msg.get('p') or {}, mode, root, signed)
        want = bool(eng) and not signed and bool(pv.get('login'))
        ch.send({'t': 'applied', 'manifest': res['manifest'], 'manual': res['manual'], 'want_login': want})
        login = 'skipped'
        if want:
            try:
                login = pairflow._receiver_login(ch, ui, eng)
            except Exception as e:             # the setup itself arrived: a failed sign-in stays a manual item
                login = 'failed: %s' % (str(e) or type(e).__name__)
            if login == 'ok' and 'telegram' in res['manual']:
                res['manual'].remove('telegram')
            try:
                ch.send({'t': 'done', 'login': login})
            except Exception:
                pass
        res.update(ok=True, login=login, peer=ch.peer_info)
        return res
    except Exception as e:
        return {'ok': False, 'reason': str(e) or type(e).__name__}
    finally:
        ch.close()


# ------------------------------------------------------------------ Kodi
STR = {
    'title': ('העברה וסנכרון', 'Transfer & Sync', 'Перенос и синхронизация'),
    'about': ('העברת כל ההגדרות, החשבונות, המפתחות והרשימות למכשיר אחר (מוצפן מקצה לקצה). טלגרם לא מועתק – '
              'המכשיר החדש מתחבר בעצמו באישור מהמכשיר הזה.',
              'Move every setting, account, key and list to another device (end-to-end encrypted). Telegram is not '
              'copied - the new device signs in itself, approved from this one.',
              'Перенос всех настроек, аккаунтов, ключей и списков на другое устройство (сквозное шифрование). Telegram '
              'не копируется - новое устройство входит само с подтверждением отсюда.'),
    'recv': ('זה המכשיר החדש – קבל', 'This is the new device - receive', 'Это новое устройство - получить'),
    'send': ('שלח מהמכשיר הזה', 'Send from this device', 'Отправить с этого устройства'),
    'manual': ('דברים להגדרה ידנית', 'Items to finish by hand', 'Что настроить вручную'),
    'type_code': ('הקלד את הקוד שמופיע במכשיר השולח', 'Type the code the sending device shows',
                  'Введите код с отправляющего устройства'),
    'or_scan': ('או סרוק את הקוד הזה במכשיר השולח', 'Or scan this with the sending device',
                'Или отсканируйте это отправляющим устройством'),
    'new_code': ('קוד חדש', 'New code', 'Новый код'),
    'cancel': ('ביטול', 'Cancel', 'Отмена'),
    'your_code': ('הקוד: [B]%s[/B]  (בתוקף 10 דקות)[CR]פתח "העברה וסנכרון" במכשיר החדש והקלד אותו',
                  'Code: [B]%s[/B]  (valid 10 minutes)[CR]Open "Transfer & Sync" on the new device and type it',
                  'Код: [B]%s[/B]  (10 минут)[CR]Откройте «Перенос и синхронизация» на новом устройстве и введите его'),
    'check_q': ('שולח אל: %s[CR]ודא שבמכשיר השני מופיע [B]%s[/B]. לשלוח?',
                'Sending to: %s[CR]Make sure the other device shows [B]%s[/B]. Send?',
                'Отправка на: %s[CR]Убедитесь, что там показано [B]%s[/B]. Отправить?'),
    'check_rq': ('מ: %s[CR]ודא שבמכשיר השולח מופיע [B]%s[/B]. לקבל?',          # 7.0.3: receiver confirms too
                 'From: %s[CR]Make sure the sending device shows [B]%s[/B]. Receive?',
                 'От: %s[CR]Убедитесь, что на отправителе показано [B]%s[/B]. Принять?'),
    'check': ('קוד אימות: %s – אותו קוד צריך להופיע במכשיר השולח', 'Check: %s - the sender must show the same',
              'Проверка: %s - у отправителя должно быть то же'),
    'from_q': ('מ: %s[CR]%s', 'From: %s[CR]%s', 'От: %s[CR]%s'),
    'counts': ('%(users)s משתמשים · %(settings)s הגדרות · %(files)s קבצים · %(data)s רשימות',
               '%(users)s users · %(settings)s settings · %(files)s files · %(data)s lists',
               'пользователей %(users)s · настроек %(settings)s · файлов %(files)s · списков %(data)s'),
    'merge': ('מיזוג (מומלץ)', 'Merge (recommended)', 'Объединить (рекомендуется)'),
    'replace': ('החלפה', 'Replace', 'Заменить'),
    'waiting': ('ממתין למכשיר השני…', 'Waiting for the other device…', 'Ждём другое устройство…'),
    'preview': ('מכין…', 'Preparing…', 'Подготовка…'),
    'sending': ('שולח…', 'Sending…', 'Отправка…'),
    'receiving': ('מקבל ומחיל…', 'Receiving and applying…', 'Получение и применение…'),
    'done_send': ('נשלח: %s', 'Sent: %s', 'Отправлено: %s'),
    'done_recv': ('התקבלו %d פריטים. נשארו %d דברים להגדרה ידנית.', '%d items received. %d items to finish by hand.',
                  'Получено элементов: %d. Вручную: %d.'),
    'diff': ('הבדלים: %s', 'Differences: %s', 'Различия: %s'),
    'failed': ('ההעברה לא הושלמה: %s', 'The transfer did not finish: %s', 'Перенос не завершён: %s'),
    'r_check_mismatch': ('לא אושר שאותן 6 ספרות מופיעות בשני המכשירים – לא התקבל דבר',
                         'The same 6 digits were not confirmed on both devices - nothing was taken',
                         'Одинаковые 6 цифр не подтверждены на обоих устройствах - ничего не принято'),
    'r_cancelled': ('בוטל', 'Cancelled', 'Отменено'),
    'restart': ('Kodi יופעל מחדש כשלא מנגן דבר כדי לסיים', 'Kodi restarts once nothing plays, to finish',
                'Kodi перезапустится, когда ничего не играет'),
    'm_telegram': ('טלגרם – התחברות', 'Telegram - sign in', 'Telegram - вход'),
    'm_gdrive': ('Google Drive – התחברות', 'Google Drive - sign in', 'Google Drive - вход'),
    'm_youtube': ('YouTube – התחברות בתוסף', 'YouTube - sign in in its add-on', 'YouTube - вход в дополнении'),
    'm_services': ('שירותים רשמיים – כל אחד מתחבר בנפרד', 'Official services - each signs in by itself',
                   'Официальные сервисы - вход отдельно'),
    'undo': ('בטל את ההעברה האחרונה', 'Undo the last transfer', 'Отменить последний перенос'),
    'login_prepare': ('מכין את טלגרם…', 'Preparing Telegram…', 'Подготовка Telegram…'),
    'login_wait': ('ממתין לאישור טלגרם…', 'Waiting for Telegram…', 'Ждём Telegram…'),
    'login_approve': ('מאשר את ההתחברות לטלגרם…', 'Approving the Telegram sign-in…', 'Подтверждение входа…'),
    'password': ('סיסמת האימות הדו-שלבי של טלגרם', 'Telegram two-step password', 'Пароль двухэтапной проверки'),
}


def s(key):
    from .common import ui_lang
    return STR[key][{'he': 0, 'en': 1, 'ru': 2}.get(ui_lang(), 1)]


def why(reason):
    """a reason code -> the viewer's language when we have a text for it (else the code itself)"""
    r = str(reason or '')
    return s('r_' + r) if ('r_' + r) in STR else r


def _me():
    import xbmc
    from .common import ADDON
    try:
        name = xbmc.getInfoLabel('System.FriendlyName') or 'Kodi'
    except Exception:
        name = 'Kodi'
    try:
        from . import profiles
        kind = profiles.current() or profiles.detect()[0]
    except Exception:
        kind = ''
    return {'kind': 'kodi', 'shell': 'kodi', 'profile': str(kind or ''), 'name': name[:40],
            'ver': ADDON.getAddonInfo('version')}


class KodiHost(object):
    """autosync.KodiHost + what a transfer adds (current user, the zip, the undo copy, Telegram state)"""

    def __init__(self):
        from . import autosync, users
        from .common import PROFILE
        self.h = autosync.KodiHost()
        self.root = PROFILE
        self.u = users

    def __getattr__(self, name):
        return getattr(self.h, name)

    def current_user(self):
        return self.u.store_current(self.root)

    def snapshot(self):
        from . import backup
        try:
            backup.make_zip(os.path.join(self.root, UNDO), full=False)
        except Exception as e:
            from .common import log
            log('xfer: undo copy %s' % type(e).__name__)

    def tg_authorized(self):
        from . import pairui
        return pairui.Engine().authorized()

    def make_full_zip(self):
        from . import backup
        path = os.path.join(self.root, 'xfer_out.zip')
        try:
            backup.make_zip(path, full=True)
            with open(path, 'rb') as f:
                return f.read()
        except Exception:
            return None
        finally:
            try:
                os.remove(path)
            except OSError:
                pass

    def apply_zip(self, zb):
        """Kodi->Kodi: the full backup zip, then this device's own LOCAL / session / device keys put back.
        7.0.1: the users, their data and the owner lock never come from the zip (apply_payload merged them through
        acl.filter_incoming already), add-on code only after the same warning as a backup restore, and the sender's
        NEVER / DEVICE settings never stay here."""
        import io
        import zipfile
        from . import autosync, backup
        keep = dict((aid, dict((k, v) for k, v in (self.h.settings(aid) or {}).items() if klass(k) in ('never', 'device')))
                    for aid in autosync.ADDONS)
        import xbmcgui
        with zipfile.ZipFile(io.BytesIO(zb)) as src:
            if 'bn_backup.txt' not in src.namelist():
                return False
            extras = zip_extras(src)
            allow_addons = bool(extras) and bool(backup.build_addons()) and xbmcgui.Dialog().yesno(
                'TeleNova', backup._s('addons_q') % len(extras))
            filtered = filter_zip(src, allow_addons)
            for aid in autosync.ADDONS:
                for k in sender_private_keys(src, aid):
                    keep.setdefault(aid, {}).setdefault(k, '')          # a key this device never had: emptied
        win = xbmcgui.Window(10000)
        win.setProperty('NovaTV.restoring', '1')
        with zipfile.ZipFile(io.BytesIO(filtered)) as z:
            backup.extract(z)
        for aid, kv in keep.items():
            path = os.path.join(os.path.dirname(os.path.dirname(self.root)), aid, 'settings.xml')
            put_back_settings(path, kv)
        return True


NOVA_DATA = 'addon_data/plugin.video.nova/'


def zip_extras(z):
    try:
        from .backup import MANIFEST
        if MANIFEST not in z.namelist():
            return []
        return [x for x in (json.loads(z.read(MANIFEST).decode('utf-8')).get('extras') or []) if isinstance(x, str)]
    except (ValueError, UnicodeDecodeError, ImportError):
        return []


def zip_member_ok(m, allow_addons):
    """7.0.1: what a Kodi->Kodi zip may write here - never the owner lock, the user list or any user's data
    (those go through the filtered merge of apply_payload), add-on folders only after the warning"""
    from . import users
    if m.startswith('addons/'):
        return bool(allow_addons)
    if m.startswith(NOVA_DATA):
        rest = m[len(NOVA_DATA):]
        if rest in ('acl.json', users.LIST, users.STATE) or rest.startswith('users/') or rest in users.FILES:
            return False
    return True


def filter_zip(src, allow_addons):
    import io
    import zipfile
    out = io.BytesIO()
    with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED) as dst:
        for info in src.infolist():
            if zip_member_ok(info.filename, allow_addons):
                dst.writestr(zipfile.ZipInfo(info.filename, info.date_time), src.read(info.filename), zipfile.ZIP_DEFLATED)
    return out.getvalue()


def sender_private_keys(z, aid):
    """the NEVER / DEVICE keys in the sender's settings.xml of an add-on"""
    import xml.etree.ElementTree as ET
    name = 'addon_data/%s/settings.xml' % aid
    if name not in z.namelist():
        return []
    try:
        rootel = ET.fromstring(z.read(name))
    except (ET.ParseError, ValueError):
        return []
    return [el.get('id') for el in rootel.iter('setting')
            if el.get('id') and klass(el.get('id')) in ('never', 'device')]


def put_back_settings(path, kv):
    """writes kv into a Kodi settings.xml (v2 format) on disk - used after the zip, before the restart"""
    if not kv or not os.path.exists(path):
        return 0
    import xml.etree.ElementTree as ET
    try:
        tree = ET.parse(path)
    except (ET.ParseError, OSError):
        return 0
    rootel = tree.getroot()
    n = 0
    for k, v in kv.items():
        el = rootel.find("setting[@id='%s']" % k) if re.match(r'^[\w.\-]+$', k) else None
        if el is None:
            el = ET.SubElement(rootel, 'setting', {'id': k})
        el.text = v or None
        if v:
            el.attrib.pop('default', None)
        n += 1
    tree.write(path, encoding='utf-8', xml_declaration=False)
    return n


def idle():
    import xbmc
    try:
        r = json.loads(xbmc.executeJSONRPC(json.dumps({'jsonrpc': '2.0', 'id': 1, 'method': 'Player.GetActivePlayers'})))
        return not r.get('result')
    except Exception:
        return False


def restart_when_idle():
    import xbmc
    import xbmcgui
    xbmcgui.Dialog().notification('TeleNova', s('restart'), xbmcgui.NOTIFICATION_INFO, 6000)
    mon = xbmc.Monitor()
    while not mon.abortRequested():
        if idle():
            os._exit(1)          # as backup.restore_zip: no rewrite of the restored files on the way out
        if mon.waitForAbort(5):
            return


class KodiUi(object):
    def __init__(self):
        import xbmcgui
        self.g = xbmcgui
        self.pd = None
        self._cancel = False

    def _p(self):
        if self.pd is None:
            self.pd = self.g.DialogProgress()
            self.pd.create(s('title'), s('waiting'))
        return self.pd

    def show_code(self, code, exp):
        self._p().update(0, s('your_code') % ' '.join(code))

    def status(self, key, **kw):
        txt = s(key) if key in STR else key
        if key == 'check':
            txt = s('check') % kw.get('digits', '')
        self._p().update(50, txt)

    def cancelled(self):
        return self._cancel or (self.pd is not None and self.pd.iscanceled())

    def confirm_check(self, peer, digits):
        who = '%s · %s' % (peer.get('name') or '?', peer.get('kind') or '?')
        return self.g.Dialog().yesno(s('title'), s('check_q') % (who, digits))

    def confirm_code(self, code, peer):
        return True

    def confirm_recv(self, peer, digits):           # 7.0.3: the receiver's 6-digit confirmation
        who = '%s · %s' % ((peer or {}).get('name') or '?', (peer or {}).get('kind') or '?')
        return self.g.Dialog().yesno(s('title'), s('check_rq') % (who, digits))

    def ask_password(self, hint):
        return self.g.Dialog().input(s('password'), option=self.g.ALPHANUM_HIDE_INPUT) or None

    def close(self):
        if self.pd is not None:
            self.pd.close()
            self.pd = None


def receive_window(client, info):
    """the receiver: 4 digit boxes (remote number keys; OK opens a numeric pad) + the QR for a sender's scanner.
    -> ('code', '1234') | ('qr', Channel) | None"""
    import xbmcgui
    from . import qr
    from .common import PROFILE
    qrs = QrReceiver(client, info)
    img = os.path.join(PROFILE, 'xfer_qr.png')
    qr.write_png(qr.encode(qrs.url, 'M'), img, scale=8, border=4)
    result = {}
    stop = threading.Event()

    class Win(xbmcgui.WindowDialog):
        def __init__(self):
            super(Win, self).__init__()
            self.digits = ''
            self.addControl(xbmcgui.ControlImage(0, 0, 1280, 720, 'special://xbmc/media/black.png', colorDiffuse='E6000000'))
            self.addControl(xbmcgui.ControlLabel(140, 30, 1000, 50, '[B]%s[/B]' % s('title'), alignment=2))
            self.addControl(xbmcgui.ControlLabel(60, 110, 620, 40, s('type_code'), alignment=2))
            self.boxes = []
            for i in range(4):
                lb = xbmcgui.ControlLabel(130 + i * 120, 190, 100, 110, '', font='font_MainMenu', alignment=6)
                self.addControl(lb)
                self.boxes.append(lb)
            self.addControl(xbmcgui.ControlLabel(700, 80, 520, 40, s('or_scan'), alignment=2))
            self.addControl(xbmcgui.ControlImage(790, 125, 340, 340, img))
            self.st = xbmcgui.ControlLabel(60, 500, 1160, 40, s('waiting'), alignment=2)
            self.addControl(self.st)
            pill = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'skin', 'icons', 'panel.png')
            dark = 'special://xbmc/media/black.png'
            kw = dict(alignment=6, focusTexture=pill, noFocusTexture=dark, textColor='0xFFF5F5F5',
                      focusedColor='0xFF101010', shadowColor='0x99000000')
            self.btn_type = xbmcgui.ControlButton(190, 330, 360, 60, '0-9', **kw)
            self.btn_close = xbmcgui.ControlButton(530, 613, 220, 50, s('cancel'), **kw)
            self.addControl(self.btn_type)
            self.addControl(self.btn_close)
            self.btn_type.controlDown(self.btn_close)
            self.btn_close.controlUp(self.btn_type)
            self.setFocus(self.btn_type)
            self._draw()

        def _draw(self):
            for i, lb in enumerate(self.boxes):
                lb.setLabel('[B]%s[/B]' % (self.digits[i] if i < len(self.digits) else '_'))

        def _digit(self, c):
            self.digits = (self.digits + c)[:4]
            self._draw()
            if len(self.digits) == 4:
                result['code'] = self.digits
                self.close()

        def onControl(self, control):
            if control == self.btn_close:
                return self.close()
            if control == self.btn_type:
                code = xbmcgui.Dialog().numeric(0, s('type_code'), '')
                if code and re.match(r'^\d{4}$', code):
                    result['code'] = code
                    self.close()

        def onAction(self, action):
            a = action.getId()
            if 58 <= a <= 67:                         # REMOTE_0 .. REMOTE_9
                return self._digit(str(a - 58))
            if a in (92, 110) and self.digits:        # back / backspace erase a digit
                self.digits = self.digits[:-1]
                return self._draw()
            if a in (9, 10, 92, 216, 247, 257, 275, 61467, 61448):
                self.close()

    w = Win()

    def watch():
        while not stop.is_set():
            try:
                ch = qrs.poll(5)
            except XferError:
                ch = None
            if ch is not None:
                result['qr'] = ch
                w.close()
                return
    t = threading.Thread(target=watch)
    t.daemon = True
    t.start()
    w.doModal()
    stop.set()
    del w
    try:
        os.remove(img)
    except OSError:
        pass
    if 'qr' in result:
        return ('qr', result['qr'])
    qrs.close()
    if 'code' in result:
        return ('code', result['code'])
    return None


def _mode(pv):
    import xbmcgui
    d = xbmcgui.Dialog()
    fr = pv.get('from') or {}
    c = dict((k, (pv.get('counts') or {}).get(k, 0)) for k in ('users', 'settings', 'files', 'data'))
    i = d.select(s('from_q') % ('%s · %s' % (fr.get('name') or '?', fr.get('kind') or '?'), s('counts') % c),
                 [s('merge'), s('replace')])
    return ('merge', 'replace')[i] if i >= 0 else None


def open_receive():
    import xbmcgui
    from . import pairui
    client = Client()
    me = _me()
    try:
        got = receive_window(client, me)
    except XferError as e:
        return xbmcgui.Dialog().ok(s('title'), s('failed') % why(e))
    if not got:
        return
    ui = KodiUi()
    try:
        if got[0] == 'code':
            ui.status('waiting')
            ch, peer, digits = receiver_by_code(client, got[1], me, 120, ui.cancelled)
            check = digits
        else:
            ch, check = got[1], None
        host = KodiHost()
        res = run_receiver(ui, ch, host, pairui.Engine(), _mode, host.root, check)
    except XferError as e:
        res = {'ok': False, 'reason': str(e)}
    finally:
        ui.close()
    if not res.get('ok'):
        return xbmcgui.Dialog().ok(s('title'), s('failed') % why(res.get('reason')))
    xbmcgui.Window(10000).setProperty('bn.sync.now', '1')
    _save_manual(res.get('manual') or [])
    xbmcgui.Dialog().ok(s('title'), s('done_recv') % (res.get('applied', 0), len(res.get('manual') or [])))
    if res.get('manual'):
        open_manual()
    if res.get('restart'):
        restart_when_idle()


def open_send():
    import xbmcgui
    from . import pairui
    ui = KodiUi()
    host = KodiHost()
    try:
        from . import acl, users
        doc = acl.load(host.root)
        ses = acl.session()
        export_all = acl.can(doc, 'export_all', users.store_current(host.root), ses)
    except Exception:
        export_all = True
    try:
        res = run_sender(ui, Client(), host, pairui.Engine(), _me(), host.make_full_zip, export_all)
    except XferError as e:
        res = {'ok': False, 'reason': str(e)}
    finally:
        ui.close()
    if not res.get('ok'):
        return xbmcgui.Dialog().ok(s('title'), s('failed') % why(res.get('reason')))
    m = res.get('manifest') or {}
    total = sum((v or {}).get('count', 0) for k, v in m.items() if k != 'zip')
    msg = s('done_send') % ('✓ %d' % total)
    if res.get('diff'):
        msg += '[CR]' + s('diff') % ', '.join(res['diff'])
    xbmcgui.Dialog().ok(s('title'), msg)


def _save_manual(ids):
    from .common import PROFILE
    try:
        with open(os.path.join(PROFILE, 'xfer_manual.json'), 'w', encoding='utf-8') as f:
            json.dump({'ids': ids, 'at': int(time.time())}, f)
    except OSError:
        pass


def _load_manual():
    from .common import PROFILE
    try:
        with open(os.path.join(PROFILE, 'xfer_manual.json'), encoding='utf-8') as f:
            d = json.load(f)
        return [x for x in d.get('ids') or [] if isinstance(x, str)]
    except (OSError, ValueError):
        return ['telegram', 'gdrive', 'youtube', 'services']


MANUAL_ACTIONS = {
    'telegram': 'RunPlugin(plugin://plugin.video.telescope/?mode=aio)',
    'gdrive': 'RunPlugin(plugin://plugin.video.nova/?a=gd)',
    'youtube': 'RunPlugin(plugin://plugin.video.youtube/sign/in/)',
    'services': 'ActivateWindow(Videos,plugin://plugin.video.nova/?a=accounts,return)',
}


def open_manual():
    import xbmc
    import xbmcgui
    ids = _load_manual()
    if not ids:
        return
    i = xbmcgui.Dialog().select(s('manual'), [s('m_' + x) for x in ids])
    if i >= 0 and ids[i] in MANUAL_ACTIONS:
        xbmc.executebuiltin(MANUAL_ACTIONS[ids[i]])


def undo_available(root, now=None):
    p = os.path.join(root, UNDO)
    try:
        return (now or time.time()) - os.path.getmtime(p) < UNDO_DAYS * 86400
    except OSError:
        return False


def undo():
    import xbmcgui
    from . import backup
    from .common import PROFILE
    if not undo_available(PROFILE):
        return
    if xbmcgui.Dialog().yesno(s('title'), s('undo') + '?'):
        backup.restore_zip(os.path.join(PROFILE, UNDO))      # settings + lists as before; Kodi restarts


def entry(mode='menu'):
    import xbmcgui
    if mode == 'receive':
        return open_receive()
    if mode == 'send':
        return open_send()
    if mode == 'manual':
        return open_manual()
    from .common import PROFILE
    opts = [('receive', s('recv')), ('send', s('send')), ('manual', s('manual'))]
    if undo_available(PROFILE):
        opts.append(('undo', s('undo')))
    i = xbmcgui.Dialog().select(s('title'), [o[1] for o in opts])
    if i < 0:
        return
    if opts[i][0] == 'undo':
        return undo()
    return entry(opts[i][0])
