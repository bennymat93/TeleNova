# -*- coding: utf-8 -*-
"""4טז: Kodi Asian series rows (resources/lib/asia.py) + default.py wiring. No network."""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
NOVA = os.path.join(HERE, '..', 'plugin.video.nova')
sys.path.insert(0, os.path.join(NOVA, 'resources', 'lib'))
import asia  # noqa: E402

bad = []


def check(c, m):
    print(('ok   ' if c else 'FAIL ') + m)
    if not c:
        bad.append(m)


# ---- the Asian topic section: twins, the live categories, unique channels
import io  # noqa: E402
import json  # noqa: E402
import topics  # noqa: E402
RES = os.path.join(NOVA, 'resources')


def read_json(*parts):
    with io.open(os.path.join(*parts), encoding='utf-8') as f:
        return json.load(f)


cfg = read_json(RES, 'topics', 'asian.json')
check(cfg == read_json(HERE, '..', '..', 'web', 'data', 'topics', 'asian.json'), 'asian.json: web and Kodi are the same')
ids = [c['id'] for cat in cfg['categories'] for c in cat['channels']]
check(len(ids) == len(set(ids)) >= 50, 'asian.json: every channel once (%d)' % len(ids))
world = read_json(RES, 'channels_world.json')['channels']
for cat_id, cc in (('korea_live', 'KR'), ('china_live', 'CN')):
    rows = topics.live_rows('asian', cat_id)
    want = [(w['name'], w['url']) for w in world if w.get('country') == cc]
    check(bool(want) and [(r['label'], r['file']) for r in rows] == want, '%s = the world channels of %s (%d)' % (cat_id, cc, len(want)))
check(topics.live_rows('asian', 'korea') is None, 'a video category is not a live one')

check(asia.discover_params('kr')['with_origin_country'] == 'KR', 'korean row by origin country')
check(asia.discover_params('anime')['with_genres'] == 16 and 'without_genres' not in asia.discover_params('anime'), 'anime = animation')
check('16' in asia.discover_params('cn')['without_genres'], 'dramas leave animation out')
check(asia.discover_params('xx') == {}, 'unknown row')
check(asia.label('kr', 'he') == 'סדרות קוריאניות' and asia.label('kr', 'ru').startswith('Корей') and asia.label('kr', 'en') == 'Korean dramas', 'he/en/ru labels')

data = asia.load_list()
rows = asia.keyless_rows(data, 'kr')
check(len(rows) >= 10 and all(r['id'].startswith('tt') for r in rows), 'key-less list bundled (%d kr)' % len(rows))
check(asia.keyless_rows(data, 'th') == [], 'no curated Thai list -> empty')
web = os.path.join(HERE, '..', '..', 'web', 'data', 'asia_series.json')
if os.path.exists(web):
    check(asia.load_list(web) == data, 'bundled list matches web/data/asia_series.json')

meta = {'name': 'X', 'videos': [
    {'season': 1, 'episode': 2, 'name': 'B', 'overview': 'b plot', 'released': '2020-01-02T00:00:00.000Z'},
    {'season': 1, 'episode': 1, 'name': 'A', 'description': 'a plot'},
    {'season': 1, 'episode': 1, 'name': 'dup'},
    {'season': 0, 'episode': 1, 'name': 'special'},
    {'season': 2, 'number': 1, 'name': 'C'},
    {'season': 'x'}]}
check(asia.meta_seasons(meta) == [1, 2], 'seasons (specials left out)')
eps = asia.meta_episodes(meta, 1)
check([e['e'] for e in eps] == [1, 2] and eps[0]['plot'] == 'a plot' and eps[1]['aired'] == '2020-01-02', 'episodes with synopsis, in order, no dups')
check(asia.meta_episodes(meta, '2')[0]['name'] == 'C', 'episode "number" field')
check(asia.fetch_meta('tt1', lambda u: {'meta': {'name': 'Z'}}) == {'name': 'Z'}, 'fetch meta')
check(asia.fetch_meta('tt1', lambda u: 1 / 0) == {}, 'fetch failure -> {}')

dfl = open(os.path.join(NOVA, 'default.py'), encoding='utf-8').read()
check("url(a='asia')" in dfl and "'asia_row':" in dfl and "'asia_kl_e':" in dfl, 'routes wired')
check("url(a='play', m='episode', id='', s=ep['s'], e=ep['e'], q=name)" in dfl, 'key-less episode plays through the normal search')

print('\n%d failed' % len(bad) if bad else '\nall ok')
sys.exit(1 if bad else 0)
