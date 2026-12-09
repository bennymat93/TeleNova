# -*- coding: utf-8 -*-
"""V10 P1: the Kodi wiring of linkcore.match_file (flag `match`): torrent.pick_file and RealDebrid._match / _match_on.
Flag off = the 9.4.9 rule, unchanged. Fake Kodi, no network. Run: python src/qa/t_linkmatch.py"""
import importlib
import io
import os
import sys

sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8', errors='replace')
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import tn_fakekodi  # noqa: E402

tn_fakekodi.install()
T = importlib.import_module('resources.lib.torrent')
RD = importlib.import_module('resources.lib.realdebrid')
LC = importlib.import_module('resources.lib.linkcore')
bad = []
n = [0]


def check(c, m):
    n[0] += 1
    if not c:
        bad.append(m)
        print('FAIL ' + m)


MB = 1048576
PACK = [{'name': 'Show.S01/Show.S01E0%d.1080p.mkv' % e, 'length': (1900 if e == 5 else 1200 + e * 10) * MB} for e in range(1, 7)]
PACK.append({'name': 'Show.S01/readme.txt', 'length': 900})
W3 = {'season': 1, 'episode': 3}

# ---- torrent.pick_file
T.MATCH_FLAG = True
i, f = T.pick_file(PACK, {'torrent': {}}, W3)
check(i == 2 and f is PACK[2], 'flag on: a pack row without an index gives the wanted episode')
i, f = T.pick_file(PACK, {'torrent': {'idx': 4}}, W3)
check(i is None and f == 'file_mismatch', 'flag on: an index that points at another episode is file_mismatch, got %r' % (f,))
i, f = T.pick_file(PACK, {'torrent': {'idx': 2}}, W3)
check(i == 2, 'flag on: an index that points at the wanted episode is taken')
i, f = T.pick_file(PACK, {'torrent': {}}, {'season': 1, 'episode': 9})
check(i is None and f == 'pack', 'flag on: an episode that is not in the pack is "pack", never the biggest file, got %r' % (f,))
i, f = T.pick_file(PACK, {'torrent': {'idx': 40}}, W3)
check(i is None and f == 'file_mismatch', 'flag on: an index outside the torrent is file_mismatch')
film = [{'name': 'Film.2024.1080p.mkv', 'length': 2400 * MB}, {'name': 'sample.mkv', 'length': 20 * MB}]
on = T.pick_file(film, {'torrent': {}}, None)
T.MATCH_FLAG = False
off = T.pick_file(film, {'torrent': {}}, None)
check(on == off and on[0] == 0, 'a request without an episode goes through the old rule with the flag on or off')
i, f = T.pick_file(PACK, {'torrent': {'idx': 4}}, W3)
check(i == 4, 'flag off: the 9.4.9 rule (the row index wins), unchanged')
T.MATCH_FLAG = None
check(T.pick_file(PACK, {'torrent': {}}, W3)[0] == 2 or not LC.flag('match'), 'no override: the linkspec flag decides')

# ---- RealDebrid._match / _match_on
files = [(k + 1, '/' + p['name'], p['length']) for k, p in enumerate(PACK)]
check(RD.RealDebrid._match(files, W3)[0] == 3, 'RD: the wanted episode (RD file id 3)')
check(RD.RealDebrid._match(files, W3, {'fileIdx': 2})[0] == 3, 'RD: a 0-based row index that is the wanted episode')
for want, hint, code in ((W3, {'fileIdx': 4}, 'file_mismatch'), ({'season': 1, 'episode': 9}, None, 'pack_no_match'), (None, None, 'pack_no_match')):
    try:
        RD.RealDebrid._match(files, want, hint)
        check(False, 'RD: %s expected' % code)
    except RD.RDError as e:
        check(code in str(e), 'RD: %s is raised (%s)' % (code, e))
        check(RD.RealDebrid.dead_for(str(e)) == 0, 'RD: %s is about the request: the link is not marked dead' % code)
check(RD.RealDebrid._match(files, {'type': 'movie'})[0] == 5, 'RD: an account torrent opened without an episode plays its main file')
mk = lambda s: RD.RealDebrid(s, lambda k, v: None, lambda m: None)  # noqa: E731
check(mk({'link_v10_match': 'false'})._match_on() is False, 'RD: the setting link_v10_match=false turns the matcher off')
check(mk({'link_v10_match': 'true'})._match_on() is True, 'RD: the setting link_v10_match=true turns it on')
check(mk({})._match_on() == LC.flag('match'), 'RD: without the setting the linkspec flag decides')

print('T_LINKMATCH PY FAILED (%d of %d)' % (len(bad), n[0]) if bad else 'T_LINKMATCH PY OK (%d checks)' % n[0])
sys.exit(1 if bad else 0)
