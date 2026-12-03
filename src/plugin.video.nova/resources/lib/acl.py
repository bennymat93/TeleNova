# -*- coding: utf-8 -*-
"""7.0.1: the users' owner lock (design_users section B). Pure functions + a JSON store in the profile; the Kodi
parts (unlock in a Window(10000) property, the PIN dialog) are at the end and import xbmc lazily.

Kodi twin of the web contract window.TNUsersAcl = {can(action, uid), unlock(uid), isOwner(), filterIncoming(doc)}:
  can(root, action, uid, session=None) -> bool       actions: 'switch','rename','avatar','pin','delete','create',
                                                      'owner','export','list'
  unlock_ok(root, uid, pin) -> bool                   (checks the PIN of uid, or the owner PIN)
  is_owner(root, session) -> bool
  filter_incoming(doc, acl_doc) -> doc               (merge_users_acl on an incoming document: backup / transfer)
Sync format (top-level key 'acl' of the sync document, merged by syncdoc.merge -> merge_acl):
  {"rev": n, "admin": [uid, at], "names": {uid: [name, at]}, "pin": {uid: [{s,i,h} | None, at]},
   "avatar": {uid: [{c,e}, at]}, "recovery": [{s,i,h}, at], "ops": {uid: {"del": at, "ren": at}},
   "claim": [{"by": device id, "name": device name}, at]}
A PIN hash is PBKDF2-SHA256, 200000 rounds, 16-byte salt, base64 (the web uses crypto.subtle with the same values).
"""
import base64
import hashlib
import hmac
import json
import os
import time

FILE = 'acl.json'
ROUNDS = 200000
OWNER_TTL = 600                  # an owner unlock lasts 10 minutes
SLACK = 5                        # seconds: an ops stamp this close to the users[] stamp counts
B32 = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'          # recovery code alphabet (no I/O/0/1)
FIELDS1 = ('admin', 'recovery', 'claim')           # [value, at]
FIELDSU = ('names', 'pin', 'avatar')               # {uid: [value, at]}


def _num(v):
    return v if isinstance(v, (int, float)) and not isinstance(v, bool) else 0


def _canon(o):
    return json.dumps(o, sort_keys=True, ensure_ascii=False, separators=(',', ':'))


def _pair(p):
    return isinstance(p, list) and len(p) == 2


def _later(cur, new):
    """[v, at] x2 -> the later (equal at: larger canonical text, the syncdoc rule)"""
    if not _pair(new):
        return cur
    if not _pair(cur):
        return [new[0], _num(new[1])]
    return [new[0], _num(new[1])] if (_num(new[1]), _canon(new[0])) > (_num(cur[1]), _canon(cur[0])) else cur


# ------------------------------------------------------------------ hashing
def hash_pin(pin, salt=None, rounds=ROUNDS):
    salt = salt if salt is not None else os.urandom(16)
    h = hashlib.pbkdf2_hmac('sha256', str(pin).encode('utf-8'), salt, rounds)
    return {'s': base64.b64encode(salt).decode('ascii'), 'i': rounds, 'h': base64.b64encode(h).decode('ascii')}


def check_pin(rec, pin):
    if not isinstance(rec, dict) or not pin:
        return False
    try:
        salt = base64.b64decode(rec['s'])
        want = base64.b64decode(rec['h'])
        rounds = int(rec.get('i') or ROUNDS)
    except (KeyError, ValueError, TypeError):
        return False
    if not 1000 <= rounds <= 2000000:
        return False
    got = hashlib.pbkdf2_hmac('sha256', str(pin).encode('utf-8'), salt, rounds)
    return hmac.compare_digest(got, want)


def valid_owner_pin(pin):
    return isinstance(pin, str) and len(pin) >= 6


def valid_profile_pin(pin):
    return isinstance(pin, str) and pin.isdigit() and 4 <= len(pin) <= 8


def new_recovery(rand=os.urandom):
    raw = rand(12)
    return ''.join(B32[b % 32] for b in bytearray(raw))


def norm_recovery(code):
    return ''.join(c for c in str(code or '').upper() if c in B32)


# ------------------------------------------------------------------ merge
def empty():
    return {'rev': 0}


def merge_acl(a, b):
    a = a if isinstance(a, dict) else {}
    b = b if isinstance(b, dict) else {}
    if not a and not b:
        return {}
    out = {'rev': max(int(_num(a.get('rev'))), int(_num(b.get('rev'))))}
    for f in FIELDS1:
        v = None
        for src in (a, b):
            v = _later(v, src.get(f))
        if v is not None:
            out[f] = v
    for f in FIELDSU:
        m = {}
        for src in (a.get(f), b.get(f)):
            for uid, p in (src.items() if isinstance(src, dict) else ()):
                r = _later(m.get(uid), p)
                if r is not None:
                    m[uid] = r
        if m:
            out[f] = m
    ops = {}
    for src in (a.get('ops'), b.get('ops')):
        for uid, o in (src.items() if isinstance(src, dict) else ()):
            if not isinstance(o, dict):
                continue
            cur = ops.setdefault(uid, {})
            for k in ('del', 'ren'):
                if _num(o.get(k)) > _num(cur.get(k)):
                    cur[k] = _num(o.get(k))
    ops = dict((k, v) for k, v in ops.items() if v)
    if ops:
        out['ops'] = ops
    return out


def admin_of(acl):
    a = (acl or {}).get('admin')
    return a[0] if _pair(a) and isinstance(a[0], str) else None


def pin_of(acl, uid):
    p = ((acl or {}).get('pin') or {}).get(uid)
    return p[0] if _pair(p) and isinstance(p[0], dict) else None


def owner_locked(acl):
    """an owner PIN exists"""
    ad = admin_of(acl)
    return bool(ad and pin_of(acl, ad))


def protected(acl, uid):
    return bool(pin_of(acl, uid)) or uid == admin_of(acl) or owner_locked(acl)


def merge_users_acl(users, acl):
    """a protected user's delete / rename counts only with a matching ops stamp; otherwise it is undone (the stamp
    goes one past the rejected one, so every device converges). -> new list (input untouched)"""
    out = []
    ops = (acl or {}).get('ops') or {}
    names = (acl or {}).get('names') or {}
    for u in users or []:
        if not isinstance(u, dict):
            continue
        u = dict(u)
        uid = u.get('id')
        if protected(acl, uid):
            o = ops.get(uid) or {}
            d = _num(u.get('deleted'))
            if d and _num(o.get('del')) < d - SLACK:
                u['deleted'] = 0
            r = _num(u.get('renamed'))
            if r and _num(o.get('ren')) < r - SLACK:
                n = names.get(uid)
                if _pair(n) and isinstance(n[0], str) and n[0] != u.get('name'):
                    u['name'] = n[0]
                    u['renamed'] = r + 1
        out.append(u)
    return out


def filter_incoming(doc, acl_doc=None):
    """an incoming document (backup restore, transfer): its acl is merged with ours and its users filtered"""
    if not isinstance(doc, dict):
        return doc
    doc = dict(doc)
    # 7.1 (cross-check, as web users_ui.js filterStores): once this device has an owner PIN, a document from another
    # device never changes its lock - a later-stamped acl would otherwise win merge_acl (owner / PIN replaced)
    if owner_locked(acl_doc or {}):
        acl = merge_acl(acl_doc, None)
    else:
        acl = merge_acl(doc.get('acl'), acl_doc)
    if acl:
        doc['acl'] = acl
    if isinstance(doc.get('users'), list):
        doc['users'] = merge_users_acl(doc['users'], acl)
    return doc


def first_admin(users):
    """migration: the first live uid by created/id, at stamp 1 (any explicit claim overrides it)"""
    live = [u for u in users or [] if isinstance(u, dict) and not u.get('deleted') and u.get('id')]
    if not live:
        return None
    live.sort(key=lambda u: (_num(u.get('created')), u['id']))
    return {'rev': 1, 'admin': [live[0]['id'], 1]}


# ------------------------------------------------------------------ the store
def load(root):
    try:
        with open(os.path.join(root, FILE), encoding='utf-8') as f:
            d = json.load(f)
        return d if isinstance(d, dict) else {}
    except (OSError, ValueError):
        return {}


def save(root, acl):
    from .users import _write
    _write(os.path.join(root, FILE), acl)


def _at(prev, now):
    return max(int(now), int(_num(prev)) + 1)


def _bump(acl):
    acl['rev'] = int(_num(acl.get('rev'))) + 1


def ensure(root, users):
    acl = load(root)
    if admin_of(acl):
        return acl
    seed = first_admin(users)
    if seed:
        acl = merge_acl(acl, seed)
        save(root, acl)
    return acl


def set_pin(root, uid, pin, now=None):
    """pin None = remove"""
    acl = load(root)
    now = now if now is not None else time.time()
    prev = ((acl.get('pin') or {}).get(uid) or [None, 0])[1]
    acl.setdefault('pin', {})[uid] = [hash_pin(pin) if pin else None, _at(prev, now)]
    _bump(acl)
    save(root, acl)
    return acl


def claim_owner(root, uid, pin, device=None, now=None):
    """the owner role + owner PIN on uid; -> the recovery code (shown once)"""
    acl = load(root)
    now = now if now is not None else time.time()
    acl['admin'] = [uid, _at((acl.get('admin') or [None, 0])[1], now)]
    acl.setdefault('pin', {})[uid] = [hash_pin(pin), _at(((acl.get('pin') or {}).get(uid) or [None, 0])[1], now)]
    code = new_recovery()
    acl['recovery'] = [hash_pin(code), _at((acl.get('recovery') or [None, 0])[1], now)]
    if device:
        acl['claim'] = [dict(device), _at((acl.get('claim') or [None, 0])[1], now)]
    _bump(acl)
    save(root, acl)
    return code


def new_recovery_code(root, now=None):
    acl = load(root)
    code = new_recovery()
    acl['recovery'] = [hash_pin(code), _at((acl.get('recovery') or [None, 0])[1], now if now is not None else time.time())]
    _bump(acl)
    save(root, acl)
    return code


def check_recovery(root, code):
    r = load(root).get('recovery')
    return _pair(r) and check_pin(r[0], norm_recovery(code))


def op(root, uid, kind, now=None):
    """records an allowed delete ('del') / rename ('ren') so the merge accepts it"""
    acl = load(root)
    o = acl.setdefault('ops', {}).setdefault(uid, {})
    o[kind] = _at(o.get(kind), now if now is not None else time.time())
    save(root, acl)
    return o[kind]


def note_name(root, uid, name, now=None):
    acl = load(root)
    prev = ((acl.get('names') or {}).get(uid) or [None, 0])[1]
    acl.setdefault('names', {})[uid] = [name, _at(prev, now if now is not None else time.time())]
    save(root, acl)


def put_merged(root, acl):
    """the sync's merged acl comes back here; -> True when it changed"""
    if not isinstance(acl, dict) or not acl:
        return False
    old = load(root)
    new = merge_acl(old, acl)
    if _canon(new) == _canon(old):
        return False
    save(root, new)
    return True


# ------------------------------------------------------------------ rules (B2)
def can(acl, action, uid, session):
    """session: {'uid': unlocked profile or None, 'owner': bool (owner unlocked)}"""
    session = session or {}
    # 7.0.1: before any owner PIN exists there is no owner to prove - everyone acts as owner (as the web does)
    owner = bool(session.get('owner')) or not owner_locked(acl)
    me = session.get('uid')
    admin = admin_of(acl)
    if action == 'list':
        return True
    if action == 'switch':
        return owner or not pin_of(acl, uid) or me == uid
    if action in ('rename', 'avatar'):
        if owner:
            return True
        return bool(pin_of(acl, uid)) and me == uid
    if action == 'pin':
        return owner or me == uid
    if action == 'delete':
        return owner and uid != admin
    if action == 'create':
        return owner or not owner_locked(acl)
    if action in ('owner', 'export_all'):
        return owner or not owner_locked(acl)
    return False


# rate limit: 5 wrong tries, then 30 s doubling (in memory / a Window property on Kodi)
def wait_left(rl, now=None):
    now = now if now is not None else time.time()
    return max(0, int(_num((rl or {}).get('until')) - now + 0.999))


def note_try(rl, ok, now=None):
    now = now if now is not None else time.time()
    rl = dict(rl or {})
    if ok:
        return {}
    rl['n'] = int(_num(rl.get('n'))) + 1
    if rl['n'] >= 5:
        k = rl['n'] - 5
        rl['until'] = now + 30 * (2 ** min(k, 10))
    return rl


def unlock_ok(acl, uid, secret):
    """-> 'owner' | 'user' | None"""
    ad = admin_of(acl)
    if ad and pin_of(acl, ad) and check_pin(pin_of(acl, ad), secret):
        return 'owner'
    if pin_of(acl, uid) and check_pin(pin_of(acl, uid), secret):
        return 'user'
    return None


# ------------------------------------------------------------------ Kodi
PROP = 'bn.acl.unlock'
PROP_RL = 'bn.acl.rl'


def _win():
    import xbmcgui
    return xbmcgui.Window(10000)


def session(now=None):
    try:
        s = json.loads(_win().getProperty(PROP) or '{}')
    except ValueError:
        s = {}
    now = now if now is not None else time.time()
    if _num(s.get('owner_until')) < now:
        s['owner'] = False
    else:
        s['owner'] = True
    return s


def _save_session(s):
    _win().setProperty(PROP, json.dumps(s))


def unlocked(uid=None, owner_for=None):
    s = session()
    if owner_for is not None:
        s['owner_until'] = time.time() + OWNER_TTL
    if uid is not None:
        s['uid'] = uid
    _save_session(s)


def lock_profile():
    s = session()
    s.pop('uid', None)
    _save_session(s)


def is_owner(root=None):
    return bool(session().get('owner'))


def ask(root, uid, title, owner_only=False):
    """numeric PIN dialog (a passcode with letters: the hidden text input) -> 'owner' | 'user' | None"""
    import xbmcgui
    d = xbmcgui.Dialog()
    try:
        rl = json.loads(_win().getProperty(PROP_RL) or '{}')
    except ValueError:
        rl = {}
    left = wait_left(rl)
    if left:
        d.notification('TeleNova', _s('wait') % left, xbmcgui.NOTIFICATION_WARNING, 4000)
        return None
    pin = d.numeric(0, title, '', True)
    if not pin:
        return None
    acl = load(root)
    who = unlock_ok(acl, uid, pin)
    if owner_only and who != 'owner':
        who = None
    _win().setProperty(PROP_RL, json.dumps(note_try(rl, bool(who))))
    if not who:
        d.notification('TeleNova', _s('wrong'), xbmcgui.NOTIFICATION_WARNING, 3000)
        return None
    if who == 'owner':
        unlocked(owner_for=True)
    else:
        unlocked(uid=uid)
    return who


STR = {
    'wrong': ('קוד שגוי', 'Wrong PIN', 'Неверный PIN'),
    'wait': ('יותר מדי ניסיונות - נסה שוב בעוד %d ש\'', 'Too many tries - try again in %d s',
             'Слишком много попыток - повторите через %d с'),
}


def _s(key):
    from .common import ui_lang
    return STR[key][{'he': 0, 'en': 1, 'ru': 2}.get(ui_lang(), 1)]
