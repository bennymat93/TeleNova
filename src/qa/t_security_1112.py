# -*- coding: utf-8 -*-
"""11.12.0 QA round 13 (security and privacy), Kodi side. Offline: fake Kodi (tn_fakekodi), fake requests, made-up keys.
  1. accounts.check('tmdb'): a network error of requests names the address with ?api_key=...; the key never reaches
     the Accounts screen (scrub)
  2. accounts.scrub(): key / token values in addresses and the given secrets are hidden, other text stays
  3. pairing: a public value outside the subgroup is refused; a changed frame fails the tag
Run: python3 t_security_1112.py"""
import io
import os
import socket
import sys
import types

sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8', errors='replace')
HERE = os.path.dirname(os.path.abspath(__file__))
NOVA = os.path.normpath(os.path.join(HERE, '..', 'plugin.video.nova'))
bad = []


def check(cond, what):
    print(('ok   ' if cond else 'FAIL ') + what)
    if not cond:
        bad.append(what)


sys.path.insert(0, HERE)
import tn_fakekodi  # noqa: E402
st = tn_fakekodi.install()
sys.path.insert(0, NOVA)

FAKE_KEY = '0123456789abcdeffedcba9876543210'           # made up: 32 hex like a TMDb v3 key


class ConnErr(Exception):
    pass


def fake_get(url, params=None, **kw):                   # what urllib3 / requests write for a failed connection
    q = '&'.join('%s=%s' % (k, v) for k, v in (params or {}).items())
    raise ConnErr("HTTPSConnectionPool(host='api.themoviedb.org', port=443): Max retries exceeded with url: "
                  "/3/configuration?%s (Caused by NewConnectionError('Failed to establish a new connection'))" % q)


sys.modules['requests'] = types.SimpleNamespace(get=fake_get, post=fake_get)
from resources.lib import accounts  # noqa: E402

st.SETTINGS['tmdb_key'] = FAKE_KEY
ok, detail = accounts.check('tmdb')
check(ok is False, '1. a network error is a failed check')
check(FAKE_KEY not in detail and FAKE_KEY[:8] not in detail, '1. the TMDb key is not in the shown text: %r' % detail)
check('api.themoviedb.org' in detail, '1. the reason is still there')

s = accounts.scrub('GET https://x.io/a?api_key=SECRETVALUE1&lang=he token=abc key=zzz', 'unrelated')
check('SECRETVALUE1' not in s and 'token=***' in s and 'key=***' in s and 'lang=he' in s, '2. address values hidden: %s' % s)
check(accounts.scrub('bad AIzaFAKEFAKEFAKE here', 'AIzaFAKEFAKEFAKE') == 'bad *** here', '2. a given secret hidden')
check(accounts.scrub('HTTP 401', '') == 'HTTP 401', '2. plain text stays')

from resources.lib import pairing  # noqa: E402
try:
    pairing.check_public(pairing.P - 1)
    check(False, '3. p-1 refused')
except pairing.PairError:
    check(True, '3. p-1 refused')
a, b = socket.socketpair()
keys = {'s_enc': b'1' * 32, 's_mac': b'2' * 32, 'r_enc': b'3' * 32, 'r_mac': b'4' * 32}
cs, cr = pairing.Channel(a, keys, 'send', '000000', 'r'), pairing.Channel(b, keys, 'receive', '000000', 's')
cs.send({'t': 'x', 'v': 'made-up'})
check(cr.recv(2) == {'t': 'x', 'v': 'made-up'}, '3. a frame arrives')
cs.send({'t': 'y'})
raw = pairing.recv_frame(b, 2)
pairing.send_frame(a, raw[:-1] + bytes([raw[-1] ^ 1]))
try:
    cr.recv(2)
    check(False, '3. a changed frame fails the tag')
except pairing.PairError as e:
    check(str(e) == 'tag', '3. a changed frame fails the tag')
a.close()
b.close()

print('SECURITY 1112 KODI ' + ('OK' if not bad else 'FAILED: %d' % len(bad)))
sys.exit(1 if bad else 0)
