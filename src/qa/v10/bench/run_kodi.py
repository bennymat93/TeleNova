# -*- coding: utf-8 -*-
"""V10 link benchmark, the Kodi side. Started by bench.js (which owns the mock server); alone:

    node src/qa/v10/bench/mock.js --media %TEMP%\\telenova-bench-media      (prints PORT=<n> ALT=<base on 127.0.0.2>)
    python src/qa/v10/bench/run_kodi.py --mock http://127.0.0.1:<n> --alt <ALT> --runs 5 --out kodi.json

What runs is the add-on's own code (plugin.video.telescope), outside Kodi with the fakes of src/qa (tn_fakekodi):
    realdebrid.RealDebrid.resolve   with the module's API constant pointed at the mock (real `requests` calls)
    torengine.TorrServer            check() + open() against the mock TorrServer
    router.range_check              the Range 0-1 question the play chain asks before Kodi gets an address
    tnperf.mark + tnperfrec         the stages go through the real hooks into a temp perf_records.jsonl
There is no Kodi player here: 'first128k' is "range_check answered", and no first frame exists. A real box is
measured with the recorder itself (see the report: perf_record.on).
V10 P0: k_tg_file = the add-on's own stream server (stream.App) with the Telegram side replaced by the mock's
/tg/info + /tg/part; 'orphans' = torrents the press left in the mock RD account (the mock's /_ctl 'left')."""
import argparse
import io
import json
import os
import shutil
import sys
import tempfile
import threading
import time
import urllib.request
from concurrent.futures import Future

HERE = os.path.dirname(os.path.abspath(__file__))
QA = os.path.join(HERE, '..', '..')
sys.path.insert(0, QA)
sys.path.insert(0, os.path.join(QA, '..', 'plugin.video.telescope'))
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8', errors='replace')

ap = argparse.ArgumentParser()
ap.add_argument('--mock', required=True)
ap.add_argument('--alt', default='')
ap.add_argument('--runs', type=int, default=5)
ap.add_argument('--out', default='')
ap.add_argument('--journal', default='')        # V10 P2: off | on forces the linkspec flag `journal`
ap.add_argument('--preresolve', default='')     # V10 P5: off | on forces the linkspec flag `preresolve`
ap.add_argument('--rdcore', default='')         # V10 P3: off | on forces the linkspec flag `rdcore`
ap.add_argument('--match', default='')          # V10 P1: off | on forces the linkspec flag `match`
ap.add_argument('--p2p', default='')            # V10 P8: on = the linkspec flag `p2p`
ap.add_argument('--only', default='')           # id prefixes, comma separated
A = ap.parse_args()
ALT = A.alt or A.mock

import tn_fakekodi  # noqa: E402
tn_fakekodi.install()
from resources.lib import realdebrid as RD, torengine, torrent, router, tnperf, tnperfrec, stream  # noqa: E402

RD.API = A.mock + '/rest/1.0'
MATCH = {'off': 'false', 'on': 'true'}.get(A.match, '')
JOURNAL = {'off': 'false', 'on': 'true'}.get(A.journal, '')
PREP = {'off': 'false', 'on': 'true'}.get(A.preresolve, '')
RDCORE = {'off': 'false', 'on': 'true'}.get(A.rdcore, '')
torrent.V10 = True if A.p2p == 'on' else None
torrent.MATCH_FLAG = {'off': False, 'on': True}.get(A.match)
MB = 1048576
TOKEN = 'BENCH' + '0' * 27                      # not a real token: the mock accepts any
FILM = [{'path': '/Bench.Film.2024.1080p.mkv', 'bytes': 2400 * MB}]
PACK = [{'path': '/Bench.Show.S01/Bench.Show.S01E0%d.1080p.mkv' % e, 'bytes': (1900 if e == 5 else 1200 + e * 10) * MB} for e in range(1, 7)]
TS_PACK = [{'path': f['path'][1:], 'length': f['bytes']} for f in PACK]
H = lambda n: ('0' * 40 + '%x' % n)[-40:]  # noqa: E731


def ctl(cfg=None):
    body = json.dumps(dict(cfg or {}, dlBase=ALT, redirBase=ALT)).encode('utf-8') if cfg is not None else None
    r = urllib.request.urlopen(urllib.request.Request(A.mock + '/_ctl', data=body, method='POST' if body else 'GET'), timeout=10)
    try:
        return json.loads(r.read().decode('utf-8'))
    finally:
        r.close()


def code(exc):
    s = str(exc).lower()
    for k, v in (('pack_no_match', 'pack_no_match'), ('file_mismatch', 'file_mismatch'), ('not cached', 'rd_notcached'), ('too_many', 'rd_too_many_requests'), ('infring', 'rd_infringing'), ('placeholder', 'placeholder'),
                 ('refused (404)', 'link_refused_404'), ('refused', 'link_refused'), ('no video', 'no_video'), ('network', 'network')):
        if k in s:
            return v
    return ''.join(ch if ch.isalnum() else '_' for ch in s)[:40] or 'error'


def rd_run(cand, want=None, twice=False, expect=None, ahead=False):
    def run(c):
        rd = RD.RealDebrid({'rd_token': TOKEN, 'rd_enabled': True, 'link_v10_match': MATCH, 'link_v10_journal': JOURNAL, 'link_v10_rdcore': RDCORE, 'link_v10_preresolve': PREP}, lambda k, v: None, lambda m: None)
        c['rd'], c['cand'] = rd, cand
        if ahead:                                   # V10 P5: what the engine does when the list is finished
            rd.prepare(dict(cand), want)
            c['t0'] = time.time()
        if twice:
            rd.resolve(dict(cand), want)
            c['t0'] = time.time()
            tnperf.mark('click', 'playrd', log=lambda m: None)
        url = rd.resolve(dict(cand), want)          # the service's rd_resolve: wait = 8 s (the default)
        if expect and expect not in url:
            c['why'], c['note'] = 'wrong_file', 'picked ' + url.rsplit('/', 1)[-1][:28]
        return url
    return run


def rd_next(cand):
    """V10 P3: the pressed hash row fails, the next link of the list (a direct address) starts - router.play's loop"""
    def run(c):
        try:
            return rd_run(cand)(c)
        except RD.RDError as exc:
            c['note'] = 'next link after ' + code(exc)
            return ALT + '/media/clip.mp4'
    return run


def ts_run(row, want=None):
    def run(c):
        eng = torengine.TorrServer(A.mock + '/ts')
        r = dict(row, torrent=dict(row['torrent']))
        v = eng.check(r, want, **({'deadline': torrent.META_V10_S} if torrent.v10() else {}))
        tnperfrec.note('src', 'torrent')
        if (v or {}).get('state') != 'verified':
            raise RuntimeError('p2p_' + str((v or {}).get('why') or 'unknown'))
        r['p2p'] = v
        return eng.open(r, want).replace(A.mock, ALT)
    return run


def tg_run():
    """Telegram on Kodi: stream.App (ChunkStore + the Range handler Kodi's player talks to) is the add-on's own code;
    only its two Telegram calls are replaced - the message (one round trip, /tg/info) and a 1 MB chunk (/tg/part).
    The press: the address is in hand at once (rpc.stream_url is local), then the start of the file is read the way
    the player opens it (Range: bytes=0-), 128 KB of it."""
    def get(path):
        r = urllib.request.urlopen(A.mock + path, timeout=20)
        try:
            return r.read()
        finally:
            r.close()

    def fetch(chat, msg, idx):
        fut = Future()

        def work():
            try:
                data = get('/tg/part?offset=%d&limit=%d' % (idx * stream.CHUNK, stream.CHUNK))
            except Exception as exc:  # noqa: BLE001
                data = exc
            try:                                    # read-ahead the store cancelled meanwhile: nobody waits for it
                if isinstance(data, Exception):
                    fut.set_exception(data)
                else:
                    fut.set_result(data)
            except Exception:  # noqa: BLE001
                pass
        threading.Thread(target=work, daemon=True).start()
        return fut

    def info(chat, msg):
        return {'size': int(json.loads(get('/tg/info').decode('utf-8'))['size']), 'file': 'Bench.Film.mp4', 'mime': 'video/mp4'}

    def run(c):
        app = stream.App(fetch, info, lambda m, p: None, lambda m: None, 'bench', cache_mb=64)
        port = app.serve(0)
        c['close'] = app.shutdown
        c['t0'] = time.time()                       # the press: the service (and its server) is long up by then
        tnperf.mark('click', 'play', log=lambda m: None)
        c['port'] = port
        c['path'] = '/stream/5/7/%s/Bench.Film.mp4' % stream.stream_token('bench', 5, 7)
        return 'http://127.0.0.1:%d%s' % (port, c['path'])
    return run


def tg_read(c):
    """-> '' when 128 KB of the start arrived, else the reason"""
    import http.client
    conn = http.client.HTTPConnection('127.0.0.1', c['port'], timeout=20)
    try:
        conn.request('GET', c['path'], headers={'Range': 'bytes=0-', 'User-Agent': 'Kodi/21.0 (Windows NT 10.0)'})
        r = conn.getresponse()
        if r.status not in (200, 206):
            return 'http_%d' % r.status
        got = 0
        while got < 131072:
            b = r.read(min(65536, 131072 - got))
            if not b:
                return 'short_read'
            got += len(b)
        return ''
    finally:
        conn.close()


ADDON = ALT + '/addon/resolve/realdebrid/' + TOKEN + '/' + H(0xa1) + '/0/Bench.Film.2024.1080p.mkv'
HASH = {'rd': {'hash': H(0xc0de)}, 'file': 'Bench.Film.2024.1080p.mkv', 'size': 0}
TROW = {'torrent': {'hash': H(0xbeef), 'idx': 0, 'trackers': []}, 'file': 'Bench.Film.2024.1080p.mkv', 'size': 0}
SC = [
    ('k_rd_hash_cached', 'rd', 'cached torrent, 1 file', {'rd': {'files': FILM}}, rd_run(HASH)),
    ('k_rd_prepared_press', 'rd', 'the first row of the list, resolved ahead when the flag is on', {'rd': {'files': FILM}}, rd_run(dict(HASH, rd_cached=True), ahead=True)),
    ('k_rd_hash_repeat', 'rd', 'the same row pressed a second time (5 min memory)', {'rd': {'files': FILM}}, rd_run(HASH, twice=True)),
    ('k_rd_hash_pack_episode', 'rd', 'cached 6-episode pack, S01E03 wanted', {'rd': {'files': PACK}}, rd_run(HASH, {'season': 1, 'episode': 3}, expect='S01E03')),
    ('k_rd_hash_pack_wrong_episode', 'rd', 'cached pack, no episode known (wanted E03)', {'rd': {'files': PACK}}, rd_run(HASH, None, expect='S01E03')),
    ('k_rd_hash_pack_idx_wrong', 'rd', 'cached pack, the row index points at E05, S01E03 wanted', {'rd': {'files': PACK}},
     rd_run({'rd': {'hash': H(0xc0de), 'idx': 4}, 'file': 'Bench.Show.S01.1080p', 'size': 0}, {'season': 1, 'episode': 3}, expect='S01E03')),
    ('k_rd_hash_pack_absent', 'rd', 'cached pack, S01E09 wanted (not in it)', {'rd': {'files': PACK}}, rd_run(HASH, {'season': 1, 'episode': 9}, expect='S01E09')),
    ('k_rd_hash_uncached', 'rd', 'not cached on RD (queued/downloading)', {'rd': {'mode': 'uncached', 'files': FILM}}, rd_run(HASH)),
    ('k_rd_hash_zero_seeders', 'rd', 'not cached, 0 seeders', {'rd': {'mode': 'zero_seeders', 'files': FILM}}, rd_run(HASH)),
    ('k_rd_hash_dead', 'rd', 'dead torrent (magnet_error after 4 s)', {'rd': {'mode': 'dead', 'files': FILM}}, rd_run(HASH)),
    ('k_rd_hash_429', 'rd', 'rate-limited account (429 / code 34)', {'rd': {'mode': 'rate', 'files': FILM}}, rd_run(HASH)),
    ('k_rd_next_429', 'rd', 'rate-limited account, the list has a direct link', {'rd': {'mode': 'rate', 'files': FILM}}, rd_next(HASH)),
    ('k_rd_hash_expired_link', 'rd', 'resolved, download address answers 404', {'rd': {'files': FILM}, 'media': {'status': 404}}, rd_run(HASH)),
    ('k_rd_hash_slow_first_byte', 'rd', 'resolved, first byte after 3 s', {'rd': {'files': FILM}, 'media': {'firstByteMs': 3000}}, rd_run(HASH)),
    ('k_rd_addon_url', 'rd', "an add-on's /resolve address (302)", {}, rd_run({'url': ADDON, 'file': 'Bench.Film.2024.1080p.mkv', 'size': 0})),
    ('k_rd_addon_placeholder', 'rd', 'the /resolve address leads to a stand-in video', {'addon': {'resolve': 'placeholder'}},
     rd_run({'url': ADDON, 'file': 'Bench.Film.2024.1080p.mkv', 'size': 2400 * MB})),
    ('k_rd_addon_expired', 'rd', 'the /resolve address answers 404', {'addon': {'resolve': '404'}}, rd_run({'url': ADDON, 'file': 'x.mkv', 'size': 0})),
    ('k_torrent_check_open', 'torrent', 'TorrServer: healthy swarm, check + open', {}, ts_run(TROW)),
    ('k_torrent_zero_seeders', 'torrent', 'TorrServer: metadata but 0 peers / 0 seeds', {'ts': {'peers': 0, 'seeds': 0}}, ts_run(TROW)),
    ('k_torrent_dead', 'torrent', 'TorrServer: dead torrent, no metadata ever', {'ts': {'dead': True}}, ts_run(TROW)),
    ('k_torrent_pack', 'torrent', 'TorrServer: 6-episode pack, no file hint, S01E09 wanted', {'ts': {'files': TS_PACK}},
     ts_run({'torrent': {'hash': H(0xbeef), 'idx': None, 'trackers': []}, 'file': '', 'size': 0}, {'season': 1, 'episode': 9})),
    ('k_direct_ok', 'direct', 'a plain address: range_check', {}, lambda c: ALT + '/media/clip.mp4'),
    ('k_direct_slow_first_byte', 'direct', 'first byte after 3 s', {'media': {'firstByteMs': 3000}}, lambda c: ALT + '/media/clip.mp4'),
    ('k_direct_expired', 'direct', 'expired address (404)', {'media': {'status': 404}}, lambda c: ALT + '/media/clip.mp4'),
    # ---- V10 P0 (baseline v2); the rows above are the rows of baseline v1
    ('k_tg_file', 'tg', 'Telegram through the stream server, 110 ms a chunk (1 MB)', {}, tg_run()),
    ('k_tg_slow_first_part', 'tg', 'Telegram through the stream server, chunk 0 after 2.5 s', {'tg': {'firstMs': 2500}}, tg_run()),
]


def med(a):
    a = sorted(x for x in a if x is not None)
    if not a:
        return None
    m = len(a) // 2
    return a[m] if len(a) % 2 else int(round((a[m - 1] + a[m]) / 2.0))


tmp = tempfile.mkdtemp(prefix='tnbench-')
tnperfrec.configure(tmp, True)
torengine.STATE = None
quiet = lambda m: None  # noqa: E731
rows = []
ONLY = [x for x in A.only.split(',') if x]
for sid, src, what, cfg, run in SC:
    if ONLY and not any(sid.startswith(x) for x in ONLY):
        continue
    runs = []
    for i in range(A.runs):
        ctl(cfg)
        torengine._MEM.clear()
        c = {'t0': time.time(), 'why': '', 'note': ''}
        tnperf.mark('click', 'playrd' if src == 'rd' else 'play', log=quiet)
        out = {'resolve': None, 'first128k': None, 'ok': False, 'why': '', 'note': ''}
        try:
            url = run(c)
            tnperf.mark('resolved', 'link=1 of 1', log=quiet)
            tnperfrec.note('src', src)
            out['resolve'] = int(round((time.time() - c['t0']) * 1000))
            out['why'], out['note'] = c['why'], c['note']
            if src == 'tg':                         # the add-on's own server on 127.0.0.1: range_check skips it by design
                bad = tg_read(c)
                rc = ('dead: ' + bad) if bad else 'ok'
                out['note'] = out['note'] or 'stream server: first 128 KB ' + (bad or 'read')
            else:
                rc = router.range_check(url)
            out['note'] = out['note'] or ('range_check: ' + rc)
            if rc.startswith('dead'):
                if c.get('rd'):                     # V10 P2: what router.play open_row does on a dead RD address
                    c['rd'].forget(c['cand'])
                out['why'] = out['why'] or 'range_dead_' + ''.join(ch for ch in rc[5:] if ch.isalnum())[:12]
            else:
                out['first128k'] = int(round((time.time() - c['t0']) * 1000))
                tnperf.mark('first_byte', 'range_check', log=quiet)
                out['ok'] = not out['why']
        except Exception as exc:  # noqa: BLE001
            out['resolve'] = int(round((time.time() - c['t0']) * 1000))
            out['why'] = str(exc) if str(exc).startswith('p2p_') else code(exc)
        if c.get('close'):
            try:
                c['close']()
            except Exception:  # noqa: BLE001
                pass
        if not out['ok']:
            tnperfrec.note('gave_up', out['why'])
        st = ctl()
        out['calls'] = st.get('stats') or {}
        keep = c['rd'].journal_ids() if c.get('rd') else []      # V10 P2: kept on purpose = in the device's journal
        out['orphans'] = len([t for t in (st.get('left') or []) if t.get('id') not in keep])
        out['kept'] = len(st.get('left') or []) - out['orphans']
        runs.append(out)
    fails = [r for r in runs if not r['ok']]
    reasons = {}
    for r in fails:
        reasons[r['why']] = reasons.get(r['why'], 0) + 1
    worst = lambda k: max([r[k] for r in runs if r[k] is not None] or [None], key=lambda v: v or 0)  # noqa: E731
    row = {'id': sid, 'app': 'kodi', 'src': src, 'path': 'kodi ' + ('realdebrid.py resolve' if src == 'rd' else 'torengine.py TorrServer' if src == 'torrent' else 'stream.py App (Telegram side = the mock)' if src == 'tg' else 'router.range_check'),
           'what': what, 'n': len(runs), 'ok': len(runs) - len(fails), 'failRate': len(fails) / float(len(runs)), 'reasons': reasons,
           'resolve': {'median': med([r['resolve'] for r in runs]), 'worst': worst('resolve')},
           'first128k': {'median': med([r['first128k'] for r in runs]), 'worst': worst('first128k')},
           'firstFrame': {'median': None, 'worst': None}, 'frameWhy': '', 'rdCalls': med([r['calls'].get('rd', 0) for r in runs]),
           'rdDeleted': med([r['calls'].get('rd_deleted', 0) for r in runs]), 'note': next((r['note'] for r in runs if r['note']), ''),
           'orphans': {'median': med([r['orphans'] for r in runs]), 'worst': max(r['orphans'] for r in runs)},
           'kept': med([r.get('kept') or 0 for r in runs])}
    rows.append(row)
    print('%-30s ok %d/%d resolve %s range %s %s' % (sid, row['ok'], row['n'], row['resolve']['median'], row['first128k']['median'], json.dumps(reasons)))
tnperf.mark('click', 'end', log=quiet)              # closes the last open record
recs = tnperfrec.load(os.path.join(tmp, tnperfrec.FILE))
result = {'python': sys.version.split()[0], 'scenarios': rows, 'records': len(recs), 'aggregate': tnperfrec.aggregate(recs)}
shutil.rmtree(tmp, ignore_errors=True)
if A.out:
    with open(A.out, 'w') as f:
        json.dump(result, f)
else:
    print(json.dumps(result['aggregate'], indent=1))
