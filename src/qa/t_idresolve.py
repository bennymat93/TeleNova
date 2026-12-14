# -*- coding: utf-8 -*-
"""11.0.2: ids for RD / Torrentio / Stremio add-ons without an IMDb id (TMDb external_ids, Cinemeta, catindex, cache),
add-on manifest caps / ids (= web addonCaps / addonIds), My sources rows, StremioServers asking by tmdb:, and the
year passed to title_sources. Fakes only, no network.      python src/qa/t_idresolve.py"""
import ast
import os
import sys
import types

HERE = os.path.dirname(os.path.abspath(__file__))
TS = os.path.join(HERE, '..', 'plugin.video.telescope', 'resources', 'lib')
NOVA = os.path.join(HERE, '..', 'plugin.video.nova', 'resources', 'lib')
pkg = types.ModuleType('tslib')
pkg.__path__ = [TS]
sys.modules['tslib'] = pkg
from tslib import idresolve as R  # noqa: E402

fails = []


def check(name, ok):
    print(('ok   ' if ok else 'FAIL ') + name)
    if not ok:
        fails.append(name)


class Cache(dict):
    def get(self, k, d=None):
        return dict.get(self, k, d)

    def set(self, k, v, ttl=None):
        self[k] = v


class Meta(object):
    has_tmdb = True

    def __init__(self):
        self.calls = []

    def tmdb(self, path, **k):
        self.calls.append(path)
        return {'imdb_id': 'tt0111161'}


# --- TMDb external_ids first
m, c = Meta(), Cache()
check('tmdb external_ids', R.resolve('movie', 'X', 1994, tmdb='278', meta=m, cache=c,
                                     get_json=lambda u: 1 / 0, cat_search=lambda n: 1 / 0) == 'tt0111161')
check('tmdb path', m.calls == ['/movie/278/external_ids'])
check('cached', R.resolve('movie', 'X', 1994, tmdb='278', meta=None, cache=c, get_json=lambda u: 1 / 0) == 'tt0111161')

# --- Cinemeta (no key): exact name + year, tv -> series catalogue
urls = []


def cine(u):
    urls.append(u)
    return {'metas': [{'id': 'tt1', 'name': 'Dark', 'releaseInfo': '2010'}, {'id': 'tt5753856', 'name': 'Dark', 'releaseInfo': '2017-2020'}]}


nok = Meta()
nok.has_tmdb = False
check('cinemeta year pick', R.resolve('episode', 'Dark', 2017, tmdb='70523', meta=nok, get_json=cine) == 'tt5753856')
check('cinemeta series url', '/catalog/series/top/search=Dark.json' in urls[0] and nok.calls == [])
check('cinemeta alt name', R.resolve('movie', 'שם', None, alts=['Dark'], get_json=cine, cat_search=lambda n: []) == 'tt1')

# --- catindex fallback
recs = [{'type': 2, 'year': 2017, 'ids': ['wQ1', 0, 'tt9', 0, 0, '', '', ''], 'names': {'en': 'Dark'}, 'name': 'Dark'},
        {'type': 1, 'year': 2017, 'ids': ['wQ2', 0, 'tt7', 0, 0, '', '', ''], 'names': {'en': 'Dark'}, 'name': 'Dark'}]
check('catindex movie', R.resolve('movie', 'Dark', 2017, get_json=lambda u: {'metas': []}, cat_search=lambda n: recs) == 'tt7')
check('catindex series', R.resolve('episode', 'Dark', 2017, get_json=lambda u: {}, cat_search=lambda n: recs) == 'tt9')
c2 = Cache()
check('nothing -> empty', R.resolve('movie', 'Nope', None, cache=c2, get_json=lambda u: {}, cat_search=lambda n: []) == '')
check('miss cached', '' in c2.values())

# --- add-on caps / ids (web addonCaps / addonIds)
check('caps none', R.addon_caps(None, 'movie') == (True, '', None))
check('caps no stream', R.addon_caps({'resources': ['catalog']}, 'movie')[:2] == (False, 'no_stream'))
check('caps no type', R.addon_caps({'resources': ['stream'], 'types': ['movie']}, 'episode')[:2] == (False, 'no_type'))
check('caps prefixes', R.addon_caps({'resources': [{'name': 'stream', 'types': ['series'], 'idPrefixes': ['tmdb:', 'kitsu']}]},
                                    'episode') == (True, '', ['tmdb:', 'kitsu']))
check('ids imdb only', R.addon_ids('episode', 'tt5', 1, 2, tmdb='9') == ['tt5:1:2'])
check('ids tmdb prefix', R.addon_ids('episode', 'tt5', 1, 2, tmdb='9', kitsu='4', prefixes=['tmdb:', 'tt']) == ['tt5:1:2', 'tmdb:9:1:2'])
check('ids kitsu', R.addon_ids('episode', None, 1, 7, kitsu='4', prefixes=['kitsu']) == ['kitsu:4:7'])
check('ids movie tmdb', R.addon_ids('movie', None, tmdb='278', prefixes=['tmdb:']) == ['tmdb:278'])

# --- StremioServers asks by tmdb: when the manifest allows it
sys.modules.setdefault('requests', types.ModuleType('requests'))
if not hasattr(sys.modules['requests'], 'Session'):
    sys.modules['requests'].Session = lambda: types.SimpleNamespace(headers={})
from tslib import backends  # noqa: E402
srv = backends.StremioServers(['https://a.example/manifest.json', 'https://b.example'], lambda m: None)
asked = []
srv._mans = {'https://a.example': {'resources': [{'name': 'stream', 'idPrefixes': ['tmdb:']}], 'types': ['movie']},
             'https://b.example': {'resources': ['stream'], 'types': ['series']}}
srv._one = lambda b, k, sid: asked.append((b, k, sid)) or [{'doc_id': b + sid, 'url': 'https://x/' + sid}]
rows = srv.streams('movie', None, tmdb='278')
check('stremio by tmdb', asked == [('https://a.example', 'movie', 'tmdb:278')] and len(rows) == 1)

# --- My sources rows
got, sk = R.mysrc_find({'kind': 'episode', 'title': 'Dark', 'aliases': ['Dark', 'Тьма'], 'year': 2017, 'season': 1, 'episode': 2},
                       title_links=lambda q: ([{'label': 'Dark S01E02', 'file': 'https://j/x.mkv', 'source': 'Jelly'},
                                               {'label': 'bad', 'file': 'plugin://x'}], [{'from': 'Plex', 'why': 'no_key'}]))
check('mysrc rows', len(got) == 1 and got[0]['backend'] == 'mysrc' and got[0]['url'] == 'https://j/x.mkv'
      and got[0]['trusted_id'] and got[0]['chat_title'] == 'Jelly')
check('mysrc skipped kept', sk == [{'from': 'Plex', 'why': 'no_key'}])
xb = types.ModuleType('xbmc')
xb.getCondVisibility = lambda c: False
sys.modules['xbmc'] = xb
check('mysrc no nova', R.mysrc_find({'kind': 'movie', 'title': 'X'})[1][0]['why'] == 'no_nova')
import json  # noqa: E402
sent = []
xb.getCondVisibility = lambda c: True
xb.executeJSONRPC = lambda body: sent.append(json.loads(body)) or json.dumps({'result': {'files': [
    {'label': 'Dark S01E02', 'file': 'https://j/1.mkv', 'plot': 'Jelly'},
    {'label': '__skipped__', 'file': 'plugin://plugin.video.nova/?a=noop', 'plot': '[{"from": "Plex", "why": "auth"}]'}]}})
got, sk = R.mysrc_find({'kind': 'episode', 'title': 'Dark', 'aliases': ['Тьма'], 'season': 1, 'episode': 2})
d = sent[0]['params']['directory']
check('mysrc via nova directory', d.startswith('plugin://plugin.video.nova/?a=mysrc_links&') and 'episode=2' in d
      and len(got) == 1 and got[0]['chat_title'] == 'Jelly' and sk == [{'from': 'Plex', 'why': 'auth'}])
ms = open(os.path.join(NOVA, 'mysources.py'), encoding='utf-8').read()
dflt = open(os.path.join(NOVA, '..', '..', 'default.py'), encoding='utf-8').read()
check('nova route mysrc_links', "a == 'mysrc_links'" in dflt and 'def links_dir(handle, p):' in ms)

# --- sources.find wiring + nova year call sites (source checks)
src = open(os.path.join(TS, 'sources.py'), encoding='utf-8').read()
check('find resolves ids', 'idresolve.resolve(' in src and "tmdb=t.get('tmdb')" in src and 'self._mysrc, t' in src)
prov = open(os.path.join(NOVA, 'providers.py'), encoding='utf-8').read()
lad = open(os.path.join(NOVA, 'bnwin_ladder.py'), encoding='utf-8').read()
check('fallback_pick year', 'per_timeout=7, year=oy or None' in prov)
check('ladder year', 'per_timeout=8, year=yr or None' in lad)
for f in (os.path.join(TS, 'idresolve.py'), os.path.join(TS, 'backends.py'), os.path.join(TS, 'sources.py'),
          os.path.join(NOVA, 'providers.py'), os.path.join(NOVA, 'bnwin_ladder.py'), os.path.join(NOVA, 'mysources.py'),
          os.path.join(NOVA, '..', '..', 'default.py')):
    try:
        ast.parse(open(f, encoding='utf-8').read(), feature_version=(3, 8))
        check('py3.8 ' + os.path.basename(f), True)
    except SyntaxError as e:
        check('py3.8 %s: %s' % (os.path.basename(f), e), False)

print('%d failed' % len(fails))
sys.exit(1 if fails else 0)
