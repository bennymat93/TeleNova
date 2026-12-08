# -*- coding: utf-8 -*-
"""V10 P10: the merged list of the add-on (rankv10.py over linkcore.rank). Offline.  Run: python src/qa/t_rankv10.py"""
import ast
import io
import os
import sys

TELE = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'plugin.video.telescope')
sys.path.insert(0, TELE)
from resources.lib import linkcore, rankv10, srcgroups, sources  # noqa: E402

rows = [
    dict(n='hint', backend='rd', rd_cached=True, quality='1080p'),
    dict(n='heavy', backend='tg', probe='ok', quality=2160, heavy=True),
    dict(n='good', backend='stremio', probe='ok', quality=720, size=10 ** 9, speed=10 ** 7),
    dict(n='doubt', backend='tg', probe='ok', quality=1080, loose=True),
    dict(n='dead', backend='tg', probe='error', quality=1080),
    dict(n='held', backend='tg', quality=1080),
    dict(n='owned', backend='rd', rd_owned=True, quality=1080),
    dict(n='swarm', backend='torrent', p2p={'state': 'verified', 'seeds': 9}, quality=1080),
    dict(n='nodl', backend='rd', quality=1080),
    dict(n='cam', backend='tg', probe='ok', quality=1080, source='cam')]
got = [r['n'] for r in rankv10.merge(rows, 5 * 10 ** 6, 6000, {'platform': 'android'})]
assert got[:5] == ['good', 'owned', 'held', 'hint', 'swarm'], got
assert got[7] == 'doubt' and sorted(got[8:]) == ['cam', 'dead'], got
assert linkcore.why_text(rows[2]['rk'], 'en') == ['Ready to play']
assert linkcore.why_text(rows[1]['rk'], 'en') == ['Too slow to play smoothly']
assert linkcore.why_text(rows[3]['rk'], 'ru') and linkcore.why_text(None) == []
assert rankv10.on() is False and rankv10.on('true') is True and rankv10.on('') is False
assert rankv10.device({'platform': 'android'})['video']['av1'] == 'soft' and rankv10.device({'av1': True, 'platform': 'android'})['video']['av1'] is True

# review: the sound language is the badge's (parser.audio_of); English, Hebrew, Russian settle a draw whatever the interface
fr = rankv10.cand({'backend': 'tg', 'file': 'Film.2020.1080p.WEB-DL.FRENCH.mkv', 'langs': []}, 0)
assert fr['langs'] == ['fr'] and fr['tongue'] == 'other', fr
assert 'ru' not in rankv10.cand({'backend': 'tg', 'file': 'Film.2020.mkv', 'langs': ['ru_text']}, 0)['langs']
for ui in ('he', 'en', 'ru'):
    two = [dict(n=x, backend='tg', quality=1080, media={'audio': [x]}) for x in ('ru', 'he', 'en')]
    assert [r['n'] for r in rankv10.merge(two, lang=ui)] == ['en', 'he', 'ru'], ui


class F(object):                # the service's hook: off = the very same list, on = the merged one, an error = the list
    _link_rate = 0
    log = staticmethod(lambda m: None)

    def __init__(self, v):
        self.s = {'link_v10_rank_v10': v}

    def _caps(self):
        return {}


merged = sources.Finder._merged
assert merged(F(''), rows) is rows
assert merged(F('true'), rows, 6000)[0]['n'] == 'good'
assert merged(F('true'), [None])[0] is None
flat = srcgroups.view(list(range(12)), lambda r: 'all', (), rankv10.TOP)
assert [e[0] for e in flat] == ['row'] * 8 + ['more'] and flat[-1][2] == 4
for f in ('rankv10.py', 'linkcore.py', 'sources.py', 'router.py'):
    ast.parse(io.open(os.path.join(TELE, 'resources', 'lib', f), encoding='utf-8').read(), feature_version=(3, 8))
print('t_rankv10 ok')
