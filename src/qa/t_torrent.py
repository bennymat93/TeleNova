# -*- coding: utf-8 -*-
"""7.2 (4יב) Kodi: torrent rows from the owner's own sources.
 - torrent.py: magnet parsing (hex / base32, dn, tr), from_stream, gate, verdict + every reason, ranking, routes
 - torengine.py: Torrest / TorrServer / Elementum adapters with fake HTTP, detection order, check budget (<= 3
   swarms, none before the gate), drop after each check
 - backends.StremioServers._one keeps infoHash streams; nova mysources keeps them and never counts them broken
 - nextlink: same key as web, only verified torrents walked into, route in memory entries
 - router: _torrent_open asks enable + notice, honest reasons; open_row range-checks only http urls
 - sources.quality_reasons / recommend: needrd/notcached never on a torrent row, ranking order
 - autosync: torrent_* settings never synced; aiaudio reads the engine's local http url
Fake Kodi, fake engines, no network, no swarm. Run: python t_torrent.py"""
import importlib
import io
import os
import sys

sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8', errors='replace')
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import tn_fakekodi  # noqa: E402

K = tn_fakekodi.install({30987: 'Link failed - trying link %d of %d', 30988: 'None of the %d links', 30989: 'Kodi failed',
                         31001: 'off', 31003: 'VPN required - none found', 31004: 'no torrent engine',
                         31013: 'torrent engine error', 31017: '%d peers'})
# 7.2: a temp profile, so torrent_played.json (and any other state) is never written into the add-on folder
import shutil  # noqa: E402
import tempfile  # noqa: E402
import atexit  # noqa: E402
PROFILE_TMP = tempfile.mkdtemp(prefix='tn_torrent_')
atexit.register(shutil.rmtree, PROFILE_TMP, True)
_xa = sys.modules['xbmcaddon'].Addon
_orig_info = _xa.getAddonInfo
_xa.getAddonInfo = lambda self, k: PROFILE_TMP if k == 'profile' else _orig_info(self, k)
T = importlib.import_module('resources.lib.torrent')
E = importlib.import_module('resources.lib.torengine')
NL = importlib.import_module('resources.lib.nextlink')
bad = []
H = 'c9e15763f722f23e98a29decdfae341b98d53056'


def check(c, what):
    print(('ok   ' if c else 'FAIL ') + what)
    if not c:
        bad.append(what)


# ---------------------------------------------------------------- magnet / ingest
m = T.parse_magnet('magnet:?xt=urn:btih:%s&dn=Big+Film&tr=udp%%3A%%2F%%2Ft.example%%3A80' % H.upper())
check(m and m['hash'] == H and m['dn'] == 'Big Film' and m['tr'] == ['udp://t.example:80'], 'magnet hex, dn, tr')
import base64, binascii  # noqa: E402,E401
b32 = base64.b32encode(binascii.unhexlify(H)).decode()
check(T.parse_magnet('magnet:?xt=urn:btih:' + b32)['hash'] == H, 'magnet base32 -> hex')
check(T.parse_magnet('magnet:?xt=urn:sha1:abc') is None and T.parse_magnet('http://x') is None, 'not a btih magnet')
r = T.from_stream({'infoHash': H, 'fileIdx': 2, 'title': 'Film.2019.1080p.mkv\n👤 40 💾 2.1 GB',
                   'sources': ['tracker:udp://a:1', 'dht:x']}, 'my.addon', 0)
check(r['backend'] == 'torrent' and r['torrent']['idx'] == 2 and r['torrent']['trackers'] == ['udp://a:1'], 'from_stream infoHash')
check(NL.key(r) == 'h:%s:2' % H, 'link key = web rowKey h:hash:idx')
check(r['p2p']['state'] == 'pending' and r['url'] is None, 'new row pending, no url')
check(T.from_stream({'url': 'magnet:?xt=urn:btih:' + H}, 'h')['torrent']['hash'] == H, 'from_stream magnet url')
check(T.from_stream({'title': 'x'}, 'h') is None, 'no hash -> None')
check(T.parse_magnet(T.magnet(r['torrent']))['hash'] == H, 'magnet() round trip')

B = importlib.import_module('resources.lib.backends')


class Sess(object):
    headers = {}

    def get(self, url, timeout=0):
        class R(object):
            def json(self_):
                return {'streams': [{'url': 'https://cdn.example/a.mkv', 'title': 'A.2019.mkv'},
                                    {'infoHash': H, 'fileIdx': 0, 'title': 'B.2019.mkv'},
                                    {'title': 'nothing'}]}
        return R()


srv = B.StremioServers(['https://my.addon/manifest.json'], lambda *_: None)
srv.s = Sess()
rows = srv._one(srv.bases[0], 'movie', 'tt1')
check([x['backend'] for x in rows] == ['stremio', 'torrent'], 'StremioServers keeps the infoHash stream as a torrent row')

# ---------------------------------------------------------------- gate / verdict / reasons
cfg = {'torrent_p2p': True, 'torrent_notice_ok': '1', 'torrent_vpn_required': False}
check(T.gate({}, 'torrest') == 'p2p_off', 'gate: device off')
check(T.gate(dict(cfg, torrent_notice_ok=''), 'torrest') == 'p2p_notice', 'gate: notice')
check(T.gate(dict(cfg, torrent_vpn_required=True), 'torrest', None) == 'vpn_needed', 'gate: VPN unknown = needed')
check(T.gate(dict(cfg, torrent_vpn_required=True), 'torrest', True) is None, 'gate: VPN found')
check(T.gate(cfg, None) == 'engine_missing', 'gate: no engine')
check(T.gate(cfg, 'torrest') is None, 'gate open')
row = dict(r, size=2 * 1024 ** 3)
files = [{'name': 'a.nfo', 'size': 1}, {'name': 'b.txt', 'size': 2}, {'name': 'Film.2019.mkv', 'size': 2 * 1024 ** 3}]
v = T.verdict({'files': files, 'peers': 9, 'seeds': 5}, row)
check(v['state'] == 'verified' and v['why'] == 'ok' and v['idx'] == 2, 'verified')
for meta, rw, why in (({'error': 'x'}, row, 'engine_error'), ({'files': []}, row, 'no_metadata'),
                      ({'files': files, 'peers': 0, 'seeds': 0}, row, 'no_peers'),
                      ({'files': files, 'peers': 2, 'seeds': 1}, row, 'seeds'),
                      ({'files': files, 'peers': 9, 'seeds': 9, 'pieces': 0.5}, row, 'pieces_missing'),
                      ({'files': files, 'peers': 9, 'seeds': 9}, dict(row, size=1024 ** 3), 'size_mismatch'),
                      ({'files': files[:1], 'peers': 9, 'seeds': 9}, row, 'file_mismatch')):
    check(T.verdict(meta, rw)['why'] == why and T.verdict(meta, rw)['state'] == 'rejected', 'rejected: ' + why)
ep = dict(row, torrent=dict(row['torrent'], idx=None), size=0)
pack = [{'name': 'S01E01.mkv', 'size': 5}, {'name': 'S01E02.mkv', 'size': 6}]
check(T.verdict({'files': pack, 'peers': 9, 'seeds': 9}, ep, {'season': 1, 'episode': 2})['idx'] == 1, 'pack: the wanted episode file')
check(T.verdict({'files': pack, 'peers': 9, 'seeds': 9}, ep, {'season': 1, 'episode': 5})['why'] == 'pack', 'pack without the episode')
check(not T.remember('no_browser_peers') and not T.remember('engine_missing') and T.remember('no_peers'), 'device reasons not remembered')

# ---------------------------------------------------------------- ranking / routes / chain
ver = dict(r, p2p={'state': 'verified', 'why': 'ok'})
rej = dict(r, p2p={'state': 'rejected', 'why': 'no_peers'})
order = sorted([rej, r, {'backend': 'rd', 'probe': 'rd'}, ver, {'backend': 'tg'}, {'backend': 'rd'}], key=T.rank)
check([T.status_of(x) for x in order] == ['cached', 'direct', 'p2p', 'rd', 'torrent', 'torrent_bad'], 'STATUS_RANK order')
check(T.auto_ok(ver) and not T.auto_ok(r) and T.auto_ok({'backend': 'tg'}), 'auto_ok: only verified torrents')
check(NL.good(ver) and not NL.good(r) and not NL.good(rej), 'nextlink.good: only verified torrents')
tg1 = {'backend': 'tg', 'chat_id': 1, 'msg_id': 1}
check(NL.chain([r, dict(r, torrent=dict(r['torrent'], idx=7)), tg1], 0) == [0, 2], 'chain: the pressed pending row, then skip pending torrents')
check(NL.route(ver) == 'p2p' and NL.route({'backend': 'rd'}) == 'rd', 'route field')
check(NL.mem_entry(ver, False, 'no_peers')['route'] == 'p2p' and NL.mem_entry(ver, False, 'engine_missing') is None,
      'memory entry carries the route; device reasons not stored')
REC = importlib.import_module('resources.lib.recommend')
pv = dict(ver, match=90, quality=1080, size=2 * 1024 ** 3)
pp = dict(r, match=90, quality=1080, size=2 * 1024 ** 3)
check(REC.rate(pv)['pct'] > REC.rate(pp)['pct'] and REC.rate(pp)['pct'] <= 40, 'recommend: verified torrent above pending')
check(not REC.safe(pv), 'recommend: verified without a measured rate is not "safe"')
S = importlib.import_module('resources.lib.sources')
q = S.quality_reasons(dict(r), {'kind': 'movie'}, rd_on=False)
check('needrd' not in q and 'notcached' not in q, 'torrent rows never get needrd / notcached')
check(S.quality_reasons(dict(rej), {'kind': 'movie'}, rd_on=False) == ['no_peers'], 'a rejected torrent row is hidden with its reason')

# ---------------------------------------------------------------- engines with fake HTTP
calls = []


def fake_http(script):
    def http(method, url, body=None, timeout=5):
        calls.append((method, url))
        for k, val in script.items():
            if k in url:
                if isinstance(val, Exception):
                    raise val
                return val
        return {}
    return http


tor_http = fake_http({'/files': [{'name': 'x.nfo', 'length': 1}, {'name': 'Film.2019.mkv', 'length': 2 * 1024 ** 3}],
                      '/status': {'peers': 12, 'seeders': 7}})
_tor_http = tor_http


def tor_http(method, url, body=None, timeout=5):       # the torrent is not in the engine before the check adds it
    if '/torrents/' in url and url.endswith('/status') and not any('/add/magnet' in u for _, u in calls):
        raise IOError('404')
    return _tor_http(method, url, body, timeout)


te = E.Torrest('http://127.0.0.1:61235', tor_http)
row0 = dict(r, torrent=dict(r['torrent'], idx=None), size=2 * 1024 ** 3)
del calls[:]
v = te.check(row0, sleep=lambda s: None)
check(v['state'] == 'verified' and v['seeds'] == 7, 'Torrest check verified')
check(any('/remove?delete=true' in u for _, u in calls), 'Torrest check drops the torrent after')
check(te.open(row0).endswith('/torrents/%s/files/1/serve' % H), 'Torrest open -> local http serve url')
E._MEM.clear()
ts = E.TorrServer('http://192.168.1.5:8090/', fake_http({'&stat': {'file_stats': [{'path': 'Film.2019.mkv', 'length': 2 * 1024 ** 3}],
                                                                   'active_peers': 4, 'connected_seeders': 3}}))
del calls[:]
check(ts.check(row0)['state'] == 'verified' and any(m == 'POST' for m, _ in calls), 'TorrServer check + rem')
check(ts.open(dict(row0, torrent=dict(row0['torrent'], idx=0))).startswith('http://192.168.1.5:8090/stream/') and '&index=1&play' in ts.open(dict(row0, torrent=dict(row0['torrent'], idx=0))), 'TorrServer play url')
el = E.Elementum()
check(el.open(row0).startswith('plugin://plugin.video.elementum/play?uri=magnet'), 'Elementum hand-off')
check(el.check(row0)['why'] == 'p2p_unchecked', 'Elementum: no check, pending')
has = {E.TORREST_ID: True, E.ELEMENTUM_ID: True}
alive = fake_http({})
check(E.detect('auto', lambda i: has.get(i, False), lambda i, k: '', '', alive).name == 'torrest', 'detect: Torrest first')
check(E.detect('auto', lambda i: False, None, 'http://h:8090', alive).name == 'torrserver', 'detect: TorrServer next')
dead = fake_http({'/status': IOError('x')})
check(E.detect('auto', lambda i: i == E.TORREST_ID or i == E.ELEMENTUM_ID, None, '', dead).name == 'elementum', 'detect: Torrest down -> Elementum')
check(E.detect('auto', lambda i: False, None, 'ftp://x', alive) is None, 'detect: nothing')


class MockEng(object):
    name = 'mock'

    def __init__(self):
        self.n = 0

    def check(self, row, want=None, deadline=10):
        self.n += 1
        return {'state': 'verified', 'why': 'ok'}


me = MockEng()
many = [dict(r, torrent=dict(r['torrent'], idx=i)) for i in range(6)]
E.check_rows(many, me, dict(cfg, torrent_p2p=False))
check(me.n == 0 and all(x['p2p']['why'] == 'p2p_off' for x in many), 'no swarm check before the device enable')
E.check_rows(many, me, dict(cfg, torrent_notice_ok=''))
check(me.n == 0 and all(x['p2p']['why'] == 'p2p_notice' for x in many), 'no swarm check before the notice')
E.check_rows(many, me, dict(cfg, torrent_vpn_required=True), vpn=False)
check(me.n == 0 and all(x['p2p']['why'] == 'vpn_needed' for x in many), 'no swarm check without the VPN')
n = E.check_rows(many + [tg1], me, cfg)
check(n == 3 and me.n == 3, 'check budget: 3 swarms')
check(len(many) == 6 and [x['p2p']['state'] for x in many].count('pending') == 3, 'never dropped: rest pending p2p_unchecked')
check(T.vpn_from_ifaces(['eth0', 'wg0']) and not T.vpn_from_ifaces(['eth0', 'tunnel_32512', 'lo']), 'VPN heuristic')
check(T.valid_server('http://192.168.1.2:8090') and not T.valid_server('javascript:x'), 'torrserver_url validation')

# ---------------------------------------------------------------- router
R = importlib.import_module('resources.lib.router')


class Dlg(object):
    def __init__(self, answers):
        self.answers, self.asked = list(answers), []

    def yesno(self, *a, **k):
        self.asked.append(a[1] if len(a) > 1 else '')
        return self.answers.pop(0) if self.answers else False


K.SETTINGS.clear()
d = Dlg([False])
try:
    R._torrent_open(row0, dialog=d, detect=lambda *a: te)
    check(False, 'enable refused -> error')
except R.P2PRefused:
    check(K.SETTINGS.get('torrent_p2p') != 'true', 'enable refused: setting untouched, refusal (not a link failure)')
d = Dlg([True, True])
u = R._torrent_open(row0, dialog=d, detect=lambda *a: te)
check(len(d.asked) == 2 and K.SETTINGS.get('torrent_p2p') == 'true' and K.SETTINGS.get('torrent_notice_ok'),
      'enable + one-time notice asked and stored')
check(u.startswith('http://127.0.0.1:61235/'), 'torrent row -> engine url')
d = Dlg([])
R._torrent_open(row0, dialog=d, detect=lambda *a: te)
check(d.asked == [], 'notice is one-time')
K.SETTINGS['torrent_vpn_required'] = 'true'
try:
    R._torrent_open(row0, dialog=Dlg([]), detect=lambda *a: te, vpn=False)
    check(False, 'vpn required')
except R.rpc.RPCError as e:
    check('VPN' in str(e), 'VPN required and none -> reason')
K.SETTINGS['torrent_vpn_required'] = 'false'
try:
    R._torrent_open(row0, dialog=Dlg([]), detect=lambda *a: None)
    check(False, 'engine missing')
except R.rpc.RPCError as e:
    check('engine' in str(e), 'no engine -> honest reason')

# open_row: range check only for http urls
seen = []
R.range_check = lambda u, t=0: seen.append(u) or 'ok'
R.RANGE_CHECK_S = 2
R._torrent_open = lambda s, want=None: 'plugin://plugin.video.elementum/play?uri=x'


class W(object):
    state = 'ok'

    def isPlaying(self):
        return False


del K.EVENTS[:]
R._play_chain([dict(ver), dict(tg1, url='https://cdn.example/x.mkv')], 0, {}, lambda p: K.Item(path=p), watch_cls=W)
check(seen == [] and any(e[0] == 'resolved' and e[2].startswith('plugin://') for e in K.EVENTS),
      'plugin:// hand-off is not range-checked and is played')
R._torrent_open = lambda s, want=None: 'http://127.0.0.1:61235/torrents/x/files/0/serve'
R._play_chain([dict(ver), dict(tg1, url='https://cdn.example/x.mkv')], 0, {}, lambda p: K.Item(path=p), watch_cls=W)
check(seen == ['http://127.0.0.1:61235/torrents/x/files/0/serve'], 'http engine url is range-checked')
check(R._status_tag(ver).find('peers') > 0 or 'P2P' in R._status_tag(ver) or 'S31000' in R._status_tag(ver), 'verified tag')
check('S31008' in R._status_tag(rej) or 'no peers' in R._status_tag(rej) or 'orange' in R._status_tag(rej), 'rejected row shows its reason')

# ---------------------------------------------------------------- 7.2 fixes
# (1) RD first for torrent rows; P2P only when RD cannot
got = []
u = R._torrent_route(row0, {}, rd_on=True, rd=lambda c, w: got.append(c) or 'https://rd.example/f.mkv',
                     p2p=lambda s, w: check(False, 'P2P must not be asked when RD plays'))
check(u == 'https://rd.example/f.mkv' and got[0]['rd']['hash'] == H and got[0]['backend'] == 'rd', 'torrent row: RD first')


def _rdfail(c, w):
    raise R.rpc.RPCError('not cached')


check(R._torrent_route(row0, {}, rd_on=True, rd=_rdfail, p2p=lambda s, w: 'p2p-url') == 'p2p-url', 'RD fails -> P2P')
check(R._torrent_route(row0, {}, rd_on=False, rd=_rdfail, p2p=lambda s, w: 'p2p-url') == 'p2p-url', 'no RD -> P2P')
S = importlib.import_module('resources.lib.sources')
rj = dict(row0, p2p={'state': 'rejected', 'why': 'no_peers'})
check(S.quality_reasons(rj, {}, rd_on=True) == [] and S.quality_reasons(rj, {}, rd_on=False) == ['no_peers'],
      'quality: swarm rejection does not hide a torrent row when RD can play it')
check(S.quality_reasons(dict(row0, p2p={'state': 'rejected', 'why': 'size_mismatch'}), {}, rd_on=True) == ['size_mismatch'],
      'quality: a wrong file still hides it with RD')

# (2) a refusal ends the press: no other link is started
R._torrent_route = lambda s, want=None: (_ for _ in ()).throw(R.P2PRefused('off'))
del K.EVENTS[:]
R._play_chain([dict(ver), dict(tg1, url='https://cdn.example/x.mkv')], 0, {}, lambda p: K.Item(path=p), watch_cls=W)
check(not any(e[0] == 'resolved' and e[1] for e in K.EVENTS if len(e) > 1 and e[0] == 'resolved' and 'cdn.example' in str(e)),
      'P2P refused -> the next link is NOT played')
check(not any('cdn.example' in str(e) for e in K.EVENTS), 'P2P refused -> no other source opened')

# (3) the check never removes a torrent already in the engine / playing
E.STATE = None
E._MEM.clear()
own = fake_http({'/torrents/%s/status' % H: {'peers': 9, 'seeders': 9}, '/files': [{'name': 'Film.2019.mkv', 'length': 2 * 1024 ** 3}]})
del calls[:]
E.Torrest('http://127.0.0.1:61235', own).check(row0, sleep=lambda s: None)
check(not any('/remove' in u for _, u in calls) and not any('/add/magnet' in u for _, u in calls),
      'Torrest check: the user\'s own torrent is neither re-added nor removed')
E._MEM.clear()
E.mark_played(H)
del calls[:]
E.TorrServer('http://h:8090', fake_http({'&stat': {'file_stats': []}})).check(row0)
check(not any(m == 'POST' and 'rem' in str(u) for m, u in calls) and not any(m == 'POST' for m, u in calls if u.endswith('/torrents') and False),
      'TorrServer check: a playing torrent is not removed')
del calls[:]
E.TorrServer('http://h:8090', fake_http({'&stat': {'file_stats': []}})).check(row0)
rems = [1 for m, u in calls if m == 'POST']
check(len(rems) == 0, 'TorrServer check: no POST (no get/rem) for a played hash')
E._MEM.clear()

# (4) open plays the file the check verified; Torrest.open waits for metadata
vr = dict(row0, p2p={'state': 'verified', 'idx': 3})
check('&index=4&play' in E.TorrServer('http://h:8090', fake_http({})).open(vr), 'TorrServer open: the verified file')
check(E.Torrest('http://127.0.0.1:61235', fake_http({})).open(vr).endswith('/files/3/serve'), 'Torrest open: the verified file')
n_f = [0]


def slow_http(method, url, body=None, timeout=5):
    if '/files' in url:
        n_f[0] += 1
        return [] if n_f[0] < 3 else [{'name': 'Film.2019.mkv', 'length': 2 * 1024 ** 3}]
    return {}


check(E.Torrest('http://127.0.0.1:61235', slow_http).open(row0, sleep=lambda s: None).endswith('/files/0/serve') and n_f[0] == 3,
      'Torrest open polls /files until the metadata is there')
E._MEM.clear()

# (5) size tolerance: exact 3%, caption text loose, caption of a pack ignored for an episode
GB = 1024 ** 3
m = {'files': [{'name': 'Film.2019.mkv', 'size': int(1.45 * GB)}], 'peers': 9, 'seeds': 9}
txt = T.from_stream({'infoHash': H, 'title': 'Film 2019 1.4 GB'}, 'mine')
check(txt['size_exact'] is False and T.verdict(m, txt)['state'] == 'verified', 'caption size 1.4 GB vs 1.45 GB file: kept')
ex = T.from_stream({'infoHash': H, 'title': 'Film', 'behaviorHints': {'videoSize': int(1.4 * GB)}}, 'mine')
check(ex['size_exact'] is True and T.verdict(m, ex)['why'] == 'size_mismatch', 'exact videoSize: 3% still applies')
pk = T.from_stream({'infoHash': H, 'title': 'Show S01 40 GB'}, 'mine')
pm = {'files': [{'name': 'Show.S01E02.mkv', 'size': 2 * GB}], 'peers': 9, 'seeds': 9}
check(T.verdict(pm, pk, {'season': 1, 'episode': 2})['state'] == 'verified', 'caption pack size vs one episode: kept')

# (6) torrent_keep / upload cap / cache are applied
dropped = []


class KE(object):
    def drop(self, h):
        dropped.append(h)


E.mark_played('a' * 40)
E.mark_played(H)
E.cleanup(KE(), 'keep', current=H)
check(dropped == [], 'torrent_keep=keep: nothing removed')
E.cleanup(KE(), 'delete', current=H)
check(dropped == ['a' * 40] and E.is_played(H) and not E.is_played('a' * 40), 'torrent_keep=delete: the one played before removed, current kept')
E._MEM.clear()
sent = []


def set_http(method, url, body=None, timeout=5):
    sent.append((method, url, body))
    return {'CacheSize': 1, 'UploadRateLimit': 0} if body == {'action': 'get'} else {}


E.TorrServer('http://h:8090', set_http).apply({'torrent_up_kbps': 160, 'torrent_cache_mb': 512})
st = [b for _, _, b in sent if b and b.get('action') == 'set']
check(st and st[0]['sets']['UploadRateLimit'] == 20 and st[0]['sets']['CacheSize'] == 512 * 1024 * 1024, 'TorrServer: upload cap + cache sent')
del sent[:]
E.Torrest('http://127.0.0.1:61235', lambda m, u, b=None, timeout=5: sent.append((m, u, b)) or {'upload_rate_limit': 0}).apply({'torrent_up_kbps': 160})
check(any(u.endswith('/settings/set') and b['upload_rate_limit'] == 20000 for _, u, b in sent), 'Torrest: upload cap sent')

# V10 P8 (flag p2p)
import time as _time  # noqa: E402


class V10E(E.TorrServer):
    def __init__(self, peers, files=True):
        self.log, self.peers = [], peers
        E.TorrServer.__init__(self, 'http://h:8090', self.ask)

    def ask(self, method, url, body=None, timeout=5):
        self.log.append((body or {}).get('action') or 'stat')
        if body:
            return {}
        _time.sleep(0.55)
        return {'file_stats': [{'path': 'F.mkv', 'length': 900 * 1024 * 1024}], 'active_peers': self.peers}


def v10row(n):
    return {'backend': 'torrent', 'torrent': {'hash': ('%x' % n) * 40, 'idx': None, 'trackers': []}, 'file': '', 'size': 0}


E._MEM.clear()
T.V10 = True
e10, rows10 = V10E(9), [v10row(n) for n in (1, 2, 3, 4)]
t0 = _time.time()
E.check_rows(rows10, e10, {'torrent_p2p': True, 'torrent_notice_ok': '1'})
check(_time.time() - t0 < 1.5 and [T.state(r) for r in rows10] == ['verified'] * 3 + ['pending'], 'p2p on: three swarms side by side')
check('rem' not in e10.log and len(E._KEPT) == 3, 'p2p on: verified swarms kept')
for tm in E._KEPT.values():
    tm.cancel()
E._KEPT.clear()
check(T.verified(E.press_check(V10E(9), v10row(5))) and E.is_played('5' * 40), 'press on an unchecked row: checked, opened')
e10 = V10E(0)
try:
    E.press_check(e10, v10row(6))
    check(False, 'press without peers')
except E.EngineError as exc:
    check(str(exc) == 'no_peers' and 'rem' in e10.log and not E.is_played('6' * 40), 'press without peers: the reason, the torrent left')
E.mark_played('7' * 40)
E.cleanup(e10, 'delete', later=True)
check(not E.is_played('7' * 40), 'cleanup later: the marks are written at once')
T.V10 = False
e10, row10 = V10E(9), v10row(8)
E.check_rows([row10], e10, {'torrent_p2p': True, 'torrent_notice_ok': '1'})
check('rem' in e10.log and not E._KEPT, 'p2p off: removed after the check, as before')
T.V10 = None
E._MEM.clear()

# ---------------------------------------------------------------- nova: mysources, autosync, aiaudio
NOVA = os.path.normpath(os.path.join(HERE, '..', 'plugin.video.nova'))
sys.path.insert(0, NOVA)
for k in [k for k in sys.modules if k == 'resources' or k.startswith('resources.')]:
    del sys.modules[k]
MS = importlib.import_module('resources.lib.mysources')
import json  # noqa: E402
pages = {'/manifest.json': {'name': 'Mine', 'resources': ['catalog', 'stream'], 'catalogs': [{'type': 'movie', 'id': 'top'}]},
         '/catalog/movie/top.json': {'metas': [{'id': 'tt1', 'name': 'Film'}]},
         '/stream/movie/tt1.json': {'streams': [{'url': 'https://cdn.example/a.mkv'}, {'infoHash': H, 'title': 'B'}]}}
g = MS.gather({'type': 'stremio', 'url': 'https://my.addon/manifest.json'},
              lambda u, h=None: json.dumps(next(v for k, v in pages.items() if u.endswith(k))))
check(len(g['items']) == 2 and g['items'][1]['url'].startswith('magnet:?xt=urn:btih:' + H) and g['items'][1].get('torrent'),
      'nova mysources keeps the infoHash stream (magnet, marked)')
probed = []
res = MS.check_items(g['items'], lambda u: probed.append(u) or {'status': 206}, budget_s=5, conc=2)
check(res.get('torrent') == 1 and not any(p.startswith('magnet:') for p in probed) and res['broken'] == 0,
      'health check: torrent rows counted apart, never probed, never broken')
AS = importlib.import_module('resources.lib.autosync')
s = AS.syncable({'torrent_p2p': 'true', 'torrent_notice_ok': '1', 'torrserver_url': 'http://x', 'rd_torrentio_on': 'true'})
check(list(s) == ['rd_torrentio_on'], 'torrent_* settings never synced')
AA = importlib.import_module('resources.lib.aiaudio')
check(AA.kodi_url('http://127.0.0.1:61235/torrents/h/files/1/serve')[0] == 'http://127.0.0.1:61235/torrents/h/files/1/serve',
      'aiaudio reads the engine url as is (mkv -> mkv_audio)')

print('\n%s' % ('ALL OK' if not bad else 'FAILED: %d' % len(bad)))
sys.exit(1 if bad else 0)
