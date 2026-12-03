# -*- coding: utf-8 -*-
"""7.0.1: the users' owner lock (nova acl.py, syncdoc merge, users.py fallback) - design_users B7, Python side."""
import base64, hashlib, importlib, io, json, os, sys, tempfile, types
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8', errors='replace')
HERE = os.path.dirname(os.path.abspath(__file__))
NOVA = os.path.join(HERE, '..', 'plugin.video.nova')
TMP = tempfile.mkdtemp(prefix='tn_acl_')
for name in ('xbmc', 'xbmcaddon', 'xbmcgui', 'xbmcplugin', 'xbmcvfs'):
    sys.modules[name] = types.ModuleType(name)
sys.modules['xbmc'].log = lambda *a, **k: None
sys.modules['xbmcaddon'].Addon = lambda *a: types.SimpleNamespace(getAddonInfo=lambda k: {'profile': TMP}.get(k, ''),
                                                                  getSetting=lambda k: '', setSetting=lambda k, v: None)
sys.modules['xbmcvfs'].translatePath = lambda p: p
sys.path.insert(0, NOVA)
acl = importlib.import_module('resources.lib.acl')
users = importlib.import_module('resources.lib.users')
syncdoc = importlib.import_module('resources.lib.syncdoc')
bad = []


def check(c, what):
    print(('ok   ' if c else 'FAIL ') + what)
    if not c:
        bad.append(what)


# PBKDF2 vector (the web's crypto.subtle must give the same: salt 16 x 0x01, 1000 rounds, PIN "123456")
rec = acl.hash_pin('123456', salt=b'\x01' * 16, rounds=1000)
check(rec['h'] == base64.b64encode(hashlib.pbkdf2_hmac('sha256', b'123456', b'\x01' * 16, 1000)).decode(), 'pbkdf2: vector')
check(acl.check_pin(rec, '123456') and not acl.check_pin(rec, '123457') and not acl.check_pin(rec, ''), 'pbkdf2: check')
check(not acl.check_pin(dict(rec, i=5), '123456'), 'pbkdf2: absurd round count refused')
check(acl.valid_owner_pin('123456') and not acl.valid_owner_pin('12345') and acl.valid_profile_pin('1234')
      and not acl.valid_profile_pin('12a4') and not acl.valid_profile_pin('123456789'), 'pin rules')
code = acl.new_recovery()
check(len(code) == 12 and acl.norm_recovery(code.lower() + ' -') == code, 'recovery code: 12 chars, normalised')

P = lambda pin: acl.hash_pin(pin, rounds=1000)
a = {'rev': 2, 'admin': ['u1', 10], 'pin': {'u1': [P('111111'), 10]}, 'ops': {'u2': {'del': 50}}}
b = {'rev': 3, 'admin': ['u3', 5], 'pin': {'u2': [P('2222'), 7]}, 'names': {'u2': ['Kid', 7]}, 'ops': {'u2': {'ren': 40}}}
c = {'admin': ['u3', 20]}
m1 = acl.merge_acl(acl.merge_acl(a, b), c)
m2 = acl.merge_acl(c, acl.merge_acl(b, a))
check(json.dumps(m1, sort_keys=True) == json.dumps(m2, sort_keys=True), 'merge_acl: order does not matter')
check(m1['admin'] == ['u3', 20] and m1['rev'] == 3 and m1['ops']['u2'] == {'del': 50, 'ren': 40}, 'merge_acl: later wins, ops max')
check(acl.merge_acl(m1, m1) == m1, 'merge_acl: idempotent (no push loop)')

# the ops filter
lock = {'admin': ['u1', 1], 'pin': {'u1': [P('111111'), 2]}, 'names': {'u2': ['Kid', 3]}, 'ops': {'u2': {'del': 100}}}
us = [{'id': 'u1', 'name': '', 'created': 1, 'renamed': 0, 'deleted': 500},
      {'id': 'u2', 'name': 'Hacked', 'created': 2, 'renamed': 300, 'deleted': 102},
      {'id': 'u3', 'name': 'Old', 'created': 3, 'renamed': 0, 'deleted': 0}]
f = acl.merge_users_acl(us, lock)
check(f[0]['deleted'] == 0, 'filter: owner delete without ops undone')
check(f[1]['deleted'] == 102, 'filter: delete with ops (within slack) kept')
check(f[1]['name'] == 'Kid' and f[1]['renamed'] == 301, 'filter: rename without ops undone, stamp +1')
check(us[0]['deleted'] == 500, 'filter: input untouched')

# the whole document: dead after the filter; v
d_old = {'v': 2, 'users': [{'id': 'u1', 'name': '', 'created': 1, 'renamed': 0, 'deleted': 0},
                           {'id': 'u2', 'name': 'Kid', 'created': 2, 'renamed': 0, 'deleted': 0}],
         'data': {'u2': {'history': [{'id': 'x', 'ts': 5}]}}, 'settings': {}, 'files': {}}
d_new = json.loads(json.dumps(d_old))
d_new['acl'] = {'admin': ['u1', 1], 'pin': {'u2': [P('2222'), 4]}}
d_attack = json.loads(json.dumps(d_old))
d_attack['users'][1]['deleted'] = 999                    # an old device deletes the locked profile, drops acl
mg = syncdoc.merge(d_new, d_attack)
check(mg['users'][1]['deleted'] == 0 and 'u2' in mg['data'], 'merge: locked profile survives an old device\'s delete, lists kept')
check(mg['v'] == 2, 'v stays 2 while there is no owner PIN')
d_new['acl']['pin']['u1'] = [P('111111'), 6]
mg2 = syncdoc.merge(d_new, d_attack)
check(mg2['v'] == 3 and syncdoc.merge(mg2, d_old)['v'] == 3, 'v = 3 once the owner PIN exists, and stays')
check(syncdoc.merge(syncdoc.empty(), syncdoc.empty()).get('acl') is None, 'no acl invented by the merge')

# rules
L = {'admin': ['u1', 1], 'pin': {'u1': [P('111111'), 2], 'u2': [P('2222'), 2]}}
none = {'uid': None, 'owner': False}
check(acl.can(L, 'switch', 'u3', none) and not acl.can(L, 'switch', 'u2', none), 'can: switch to open yes, to locked no')
check(acl.can(L, 'switch', 'u2', {'uid': 'u2'}) and acl.can(L, 'switch', 'u2', {'owner': True}), 'can: switch with its PIN / owner')
check(not acl.can(L, 'delete', 'u2', {'uid': 'u2'}) and acl.can(L, 'delete', 'u2', {'owner': True}), 'can: delete = owner only')
check(not acl.can(L, 'delete', 'u1', {'owner': True}), 'can: never the owner\'s own profile')
check(not acl.can(L, 'rename', 'u3', {'uid': 'u3'}) and acl.can(L, 'rename', 'u2', {'uid': 'u2'}), 'can: rename open = owner only, locked = itself')
check(not acl.can(L, 'create', 'new', none) and acl.can({}, 'create', 'new', none), 'can: create needs owner once locked')
U = {'admin': ['u1', 1]}
check(acl.can(U, 'rename', 'u2', none) and acl.can(U, 'delete', 'u2', none) and acl.can({}, 'pin', 'u3', none),
      'can: no owner PIN yet - rename / delete / pin open to everyone')
check(not acl.can(U, 'delete', 'u1', none), 'can: no owner PIN yet - the admin profile still not deletable')
check(acl.unlock_ok(L, 'u2', '111111') == 'owner' and acl.unlock_ok(L, 'u2', '2222') == 'user' and acl.unlock_ok(L, 'u2', '9') is None, 'unlock: owner / user / wrong')

# rate limit
rl = {}
for i in range(4):
    rl = acl.note_try(rl, False, 100)
check(acl.wait_left(rl, 100) == 0, 'rate: 4 misses, no wait')
rl = acl.note_try(rl, False, 100)
check(acl.wait_left(rl, 100) == 30, 'rate: 5th miss -> 30 s')
rl = acl.note_try(rl, False, 140)
check(acl.wait_left(rl, 140) == 60, 'rate: doubles')
check(acl.note_try(rl, True) == {}, 'rate: a right PIN clears it')

# store + fallback (never onto a locked profile)
root = os.path.join(TMP, 'p')
os.makedirs(root)
users._write(os.path.join(root, users.LIST), [{'id': 'u1', 'name': '', 'created': 1, 'renamed': 0, 'deleted': 0},
                                              {'id': 'u2', 'name': 'B', 'created': 2, 'renamed': 0, 'deleted': 0},
                                              {'id': 'u3', 'name': 'C', 'created': 3, 'renamed': 0, 'deleted': 0}])
doc = acl.ensure(root, users.store_users(root))
check(doc['admin'] == ['u1', 1], 'migration: first live user is owner at stamp 1')
acl.set_pin(root, 'u2', '2222', now=10)
users._write(os.path.join(root, users.STATE), {'user': 'gone'})
check(users.store_current(root) == 'u3', 'fallback: first open non-owner profile')
rc = acl.claim_owner(root, 'u1', '111111', {'by': 'kodi', 'name': 'T'}, now=20)
check(acl.check_recovery(root, rc) and not acl.check_recovery(root, 'X' * 12), 'claim: recovery code works')
check(acl.load(root)['admin'][0] == 'u1' and acl.load(root)['admin'][1] >= 20 and acl.owner_locked(acl.load(root)), 'claim: owner + PIN')
acl.set_pin(root, 'u3', '3333', now=30)
check(users.store_current(root) == 'u1', 'fallback: every profile locked -> the first live one (Kodi has no empty state)')
o1 = acl.op(root, 'u2', 'del', 50)
o2 = acl.op(root, 'u2', 'del', 40)
check(o2 == o1 + 1, 'op: stamp never goes back (at = max(now, prev+1))')
check(acl.put_merged(root, {'admin': ['u2', 1]}) is False, 'put_merged: an older claim changes nothing')
# 7.1 cross-check: a transfer from another device never changes a locked device's lock, even with later stamps
mine = acl.load(root)
forged = {'admin': ['u9', 10 ** 12], 'pin': {'u1': [None, 10 ** 12]}}
fi = acl.filter_incoming({'acl': forged, 'users': []}, mine)
check(acl.admin_of(fi['acl']) == 'u1' and acl.owner_locked(fi['acl']), 'filter_incoming: a locked device keeps its owner and PIN')
fi2 = acl.filter_incoming({'acl': {'admin': ['u7', 5]}, 'users': []}, {})
check(acl.admin_of(fi2['acl']) == 'u7', 'filter_incoming: a device with no lock takes the sender\'s')

print('ACL TESTS OK' if not bad else 'ACL TESTS: %d problems' % len(bad))
sys.exit(1 if bad else 0)
