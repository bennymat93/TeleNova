# -*- coding: utf-8 -*-
"""V9.4 Kodi open catalogue (catindex.py) + System data (sysstats_kodi.py): normalisation (+ shared vectors
src/qa/catalog/norm_vectors.json when present), 16-byte record round trip, paging across parts with facet
skipping, exact counts, search (Hebrew niqqud / final letters, Russian ё), images, disk cache per build,
stats collectors, credits, default.py wiring, Python 3.8 syntax. No Kodi, no network. Run: python t_catindex_kodi.py"""
import ast
import io
import json
import os
import shutil
import struct
import sys
import tempfile

sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8', errors='replace')
HERE = os.path.dirname(os.path.abspath(__file__))
NOVA = os.path.join(HERE, '..', 'plugin.video.nova')
sys.path.insert(0, os.path.join(NOVA, 'resources', 'lib'))
import catindex as CI  # noqa: E402
import sysstats_kodi as SK  # noqa: E402

bad = []


def check(ok, what):
    print(('ok   ' if ok else 'FAIL ') + what)
    if not ok:
        bad.append(what)


# --- normalisation
check(CI.tokens(u'הַמַּטְרִיקְס') == [u'המטריקס'], 'niqqud dropped')
check(CI.tokens(u'שלום-עולם!') == [u'שלומ', u'עולמ'], 'final letters -> regular, punctuation splits')
check(CI.tokens(u'Ёлки 2') == [u'елки'], 'ё -> е, 1-char tokens dropped')
check(CI.tokens(u'Amélie') == [u'amelie'], 'accents dropped')
check(CI.search_key(u'המט') == u'05d405de05d8' and CI.search_key(u'ab') == u'00610062_', 'search keys')
vec = os.path.join(HERE, 'catalog', 'norm_vectors.json')
if os.path.exists(vec):
    vs = json.load(io.open(vec, encoding='utf-8'))
    vs = vs.get('vectors', vs) if isinstance(vs, dict) else vs
    okv = True
    for v in vs:
        inp = v['in'] if isinstance(v, dict) else v[0]
        exp = v.get('tokens', v.get('out')) if isinstance(v, dict) else v[1]
        got = CI.tokens(inp) if isinstance(exp, list) else CI.normalize(inp)
        if got != exp:
            okv = False
            print('     vector', repr(inp), got, exp)
    check(okv, 'shared norm_vectors.json (%d)' % len(vs))
else:
    print('skip shared norm_vectors.json (not built yet)')

# --- fixture: 2 parts x 4 records
tmp = tempfile.mkdtemp()
site, cache = os.path.join(tmp, 'v1'), os.path.join(tmp, 'cache')
G = ['action', 'drama', 'animation']
C = ['US', 'IL', 'RU', 'JP']
LG = ['en', 'he', 'ru', 'ja']
recs = [  # type, year, genres, c, c2, lang, flags, img, ids, he, en, ru, o
    (1, 1999, 1, 0, -1, 0, 1 | 2 | 4 | 8 | 16, 1, ['wQ83495', 603, 'tt0133093', 0, 0, '', u'מטריקס', ''],
     u'מַטְרִיקְס', 'The Matrix', u'Матрица', 'The Matrix'),
    (2, 2008, 2, 1, -1, 1, 1 | 4, 2, ['t1', 0, '', 169, 0, '', u'שעת נעילה', '/uploads/a.jpg'],
     u'שעת נעילה', 'Lockdown', '', u'שעת נעילה'),
    (3, 1988, 4 | 1, 3, -1, 3, 4, 3, ['n5', 0, '', 0, 47, '', '', 'https://cdn.myanimelist.net/x.jpg'],
     '', 'Akira', u'Акира', 'Akira'),
    (4, 1925, 2, 2, 0, 2, 2 | 4, 4, ['iBattleship', 0, '', 0, 0, 'BattleshipPotemkin', '', ''],
     '', 'Battleship Potemkin', u'Броненосец «Потёмкин»', u'Броненосец Потёмкин'),
    (1, 2003, 1, 0, -1, 0, 8, 0, ['wQ1', 604, '', 0, 0, '', '', ''], '', 'The Matrix Reloaded', u'Матрица: Перезагрузка', ''),
    (1, 0, 0, -1, -1, -1, 0, 0, ['wQ2', 0, '', 0, 0, '', '', ''], '', 'Nameless Reel', '', ''),
]
PS = 4
parts = [recs[i:i + PS] for i in range(0, len(recs), PS)]
for d in ('core', 'ids', 'names/he', 'names/en', 'names/ru', 'names/o', 'search'):
    os.makedirs(os.path.join(site, d))
facet = {'g': {}, 'c': {}, 'l': {}, 'd': {}}
idx_tok = {}
for p, rs in enumerate(parts):
    buf = b''
    for i, r in enumerate(rs):
        buf += CI.REC.pack(r[0], (r[1] - 1870) if r[1] else 0, r[2], r[3] + 1, r[4] + 1, r[5] + 1, r[6], r[7], 0)
        for gi, g in enumerate(G):
            if r[2] & (1 << gi):
                facet['g'].setdefault(g, set()).add(p)
        for ci in (r[3], r[4]):
            if ci >= 0:
                facet['c'].setdefault(C[ci], set()).add(p)
        if r[5] >= 0:
            facet['l'].setdefault(LG[r[5]], set()).add(p)
        if r[1]:
            facet['d'].setdefault(str(r[1] // 10 * 10), set()).add(p)
        for nm in r[9:13]:
            for t in CI.tokens(nm):
                idx_tok.setdefault(t, set()).add(p * PS + i)
    open(os.path.join(site, 'core', 'p%03d.bin' % p), 'wb').write(buf)
    json.dump([r[8] for r in rs], open(os.path.join(site, 'ids', 'p%03d.json' % p), 'w'))
    for li, l in enumerate(('he', 'en', 'ru', 'o')):
        json.dump([r[9 + li] for r in rs], io.open(os.path.join(site, 'names', l, 'p%03d.json' % p), 'w', encoding='utf-8'),
                  ensure_ascii=False)
buckets = {}
for t, rk in idx_tok.items():
    buckets.setdefault(CI.search_key(t), {})[t] = sorted(rk)
for k, b in buckets.items():
    ts = sorted(b)
    json.dump({'t': ts, 'r': [b[t] for t in ts]}, io.open(os.path.join(site, 'search', k + '.json'), 'w', encoding='utf-8'),
              ensure_ascii=False)
man = {'schema': 1, 'build': '2026-12-06T04:12:00Z', 'partSize': PS, 'parts': len(parts), 'total': len(recs),
       'dict': {'genre': G, 'country': C, 'lang': LG},
       'counts': {'open': {'m': 3, 's': 1, 'a': 1, 'p': 1, 'withHe': 2, 'withRu': 3, 'withImg': 4, 'withTmdb': 2,
                           'episodes': 120, 'episodesShows': 1, 'episodesCoverage': 0.5},
                  'byGenre': {'action': 4}, 'byCountry': {'US': 2, 'IL': 1, 'RU': 1, 'JP': 1}, 'byLang': {},
                  'byDecade': {'1990': 1}, 'byYear': {}},
       'facetParts': dict((k, dict((kk, sorted(vv)) for kk, vv in v.items())) for k, v in facet.items()),
       'tmdb': {'date': '2026-12-06', 'movie': 1100000, 'tv': 200000, 'person': 4000000, 'collection': 9000},
       'search': {'keyLen': 3, 'cap': 3000}}
json.dump(man, open(os.path.join(site, 'manifest.json'), 'w'))

calls = []


def fetch(u):
    calls.append(u)
    return CI._http(u)


ix = CI.Index(site, cache, fetch)
m = ix.manifest()
check(m['total'] == 6, 'manifest read from a local base')
rows = ix.part(0, 'he')
check([r['r'] for r in rows] == [0, 1, 2, 3] and rows[0]['year'] == 1999 and rows[0]['country'] == 0 and rows[0]['country2'] == -1,
      'record decode (year, country index, none = -1)')
check(rows[3]['year'] == 1925 and rows[3]['type'] == 4 and rows[3]['lang'] == 2, 'record decode public-domain row')
check(rows[0]['name'] == u'מַטְרִיקְס' and rows[2]['name'] == 'Akira', 'name falls back he -> en')
check(ix.part(1, 'ru')[0]['name'] == u'Матрица: Перезагрузка', 'ru names, rank offset of part 1')
check(ix.part(1, 'ru')[1]['year'] == 0 and ix.part(1, 'ru')[1]['r'] == 5, 'unknown year = 0')

# --- paging / filters
allr, cur, n = [], 0, 0
while cur is not None and n < 10:
    pg, cur = ix.page({}, cur, 2, 'en')
    allr += [r['r'] for r in pg]
    n += 1
check(allr == [0, 1, 2, 3, 4, 5], 'paging of 2 walks every rank once, across parts')
check([r['r'] for r in ix.page({'type': 'movie'}, 0, 50)[0]] == [0, 4, 5], 'type filter')
check([r['r'] for r in ix.page({'genre': 'action'}, 0, 50)[0]] == [0, 2, 4], 'genre bitmask filter')
check([r['r'] for r in ix.page({'country': 'US'}, 0, 50)[0]] == [0, 3, 4], 'country matches second country too')
check([r['r'] for r in ix.page({'decade': '1990'}, 0, 50)[0]] == [0], 'decade filter')
check([r['r'] for r in ix.page({'year': 2003}, 0, 50)[0]] == [4], 'year filter')
check(ix._parts_for({'country': 'IL'}) == [0] and ix._parts_for({'lang': 'ja'}) == [0], 'facetParts skip parts')
check(ix.count({'country': 'US'}) == 2, 'count from the manifest table')
check(ix.count({}) == 6 and ix.count({'type': 'anime'}) == 1 and ix.count({'hasHe': 1}) == 2, 'counts from manifest')
check(ix.count({'type': 'movie', 'genre': 'action'}) == 2, 'combined filter counts by scan')
check(ix.count({'lang': 'en'}) == 2, 'facet missing in table -> exact scan')

# --- search
f1 = [r['r'] for r in ix.search(u'מטריקס', 'he')]
f2 = [r['r'] for r in ix.search(u'הַמַּטְרִיקְס'.replace(u'הַ', u''), 'he')]
f3 = [r['r'] for r in ix.search(u'матрица', 'ru')]
f4 = [r['r'] for r in ix.search('matrix', 'en')]
check(f1 == [0] and f2 == [0], 'Hebrew search with and without niqqud')
check(f3[:1] == [0] and set(f3) == {0, 4} and f4[:1] == [0] and set(f4) == {0, 4}, 'ru / en search, prefix rank first')
check([r['r'] for r in ix.search(u'потемкин')] == [3], 'ё in the name, е in the query')
check([r['r'] for r in ix.search('matrix rel')] == [4], 'multi-token intersection, prefix of the last token')
check(ix.search('zzzz') == [] and ix.search('!') == [], 'no hit / no token = empty')
check([r['r'] for r in ix.search(u'שעת נעילה')] == [1], 'Hebrew final letters in a multi-word name')

# --- images
r0, r1, r2, r3 = ix.part(0)
check(CI.image(r0) == 'https://images.metahub.space/poster/medium/tt0133093/img', 'metahub poster by IMDb id')
check(CI.image(r1) == 'https://static.tvmaze.com/uploads/a.jpg', 'TVmaze image path')
check(CI.image(r2) == 'https://cdn.myanimelist.net/x.jpg', 'animedb absolute URL')
check(CI.image(r3) == 'https://archive.org/services/img/BattleshipPotemkin', 'IA image')
check(CI.image(ix.part(1)[0]) == '', 'no image kind = empty')
txt = json.dumps([json.load(open(os.path.join(site, 'ids', f))) for f in os.listdir(os.path.join(site, 'ids'))])
check('/t/p/' not in txt and 'image.tmdb.org' not in txt, 'no TMDB image paths used')

# --- disk cache per build
build_dir = os.path.join(cache, CI._safe(m['build']))
check(os.path.exists(os.path.join(build_dir, 'core', 'p000.bin')), 'parts cached on disk per build')
n0 = len(calls)
ix2 = CI.Index(site, cache, fetch)
ix2.part(0)
check(len(calls) - n0 == 1 and calls[-1].endswith('manifest.json'), 'second open: only the manifest is fetched')
os.makedirs(os.path.join(cache, 'old_build'))
CI.Index(site, cache, fetch).manifest()
check(not os.path.exists(os.path.join(cache, 'old_build')), 'an old build folder is deleted')
json.dump(dict(man, schema=2), open(os.path.join(site, 'manifest.json'), 'w'))
try:
    CI.Index(site, None, fetch).manifest()
    check(False, 'unknown schema refused')
except ValueError:
    check(True, 'unknown schema refused')

# --- details fallback
pages = {}


def dfetch(u):
    pages[u] = 1
    if 'wikipedia' in u:
        return json.dumps({'extract': u'סרט מדע בדיוני'}).encode()
    return json.dumps({'summary': '<p>A <b>show</b></p>'}).encode()


d = CI.details(r0, 'he', dfetch)
check(d['plot'] == u'סרט מדע בדיוני' and 'CC BY-SA' in d['credit'] and any('he.wikipedia.org' in u for u in pages), 'he: Wikipedia + credit')
d = CI.details(r1, 'en', dfetch)
check(d['plot'] == 'A show' and d['credit'].startswith('TVmaze'), 'series: TVmaze summary, HTML stripped, credit')
check(CI.details(r3, 'en', dfetch)['plot'] == '', 'nothing = empty (no guess)')


# 11.11.0: the web twin's order - a Wikidata film in English: English Wikipedia through the Wikidata item; only an
# IMDb id: Cinemeta; an Internet Archive item: its description
def dfetch2(u):
    pages[u] = 1
    if 'wikidata.org' in u:
        return json.dumps({'entities': {'Q42': {'sitelinks': {'enwiki': {'title': 'The Film'}}}}}).encode()
    if 'en.wikipedia.org' in u and 'The_Film' in u:
        return json.dumps({'extract': 'An English plot'}).encode()
    if 'cinemeta' in u:
        return json.dumps({'meta': {'description': 'A Cinemeta plot'}}).encode()
    if 'archive.org/metadata' in u:
        return json.dumps({'result': {'description': ['<p>An <b>archive</b> film</p>']}}).encode()
    raise IOError('no')


wq = {'type': 1, 'ids': ['wQ42', 0, '', 0, 0, '', '', '']}
check(CI.details(wq, 'en', dfetch2) == {'plot': 'An English plot', 'credit': u'Wikipedia · CC BY-SA 4.0'}, 'en: Wikipedia through the Wikidata item')
check(CI.details(wq, 'ru', dfetch2)['plot'] == 'An English plot', 'ru with no Russian article: the English one')
check(CI.details({'type': 1, 'ids': ['x1', 0, 'tt0111161', 0, 0, '', '', '']}, 'he', dfetch2)['plot'] == 'A Cinemeta plot', 'only an IMDb id: Cinemeta')
check(CI.details({'type': 4, 'ids': ['iabc', 0, '', 0, 0, 'abc', '', '']}, 'en', dfetch2)['plot'] == 'An archive film', 'Internet Archive description, HTML stripped')

# --- System data collectors
m3u = '#EXTM3U\n#EXTINF:-1 tvg-chno="1" group-title="Israel",Kan 11\nhttp://a\n#EXTINF:-1 group-title="Israel",Keshet 12\nhttp://b\n' \
      '#EXTINF:-1 tvg-chno="3" group-title="News",BBC\nhttp://c\n'
live = SK.live_rows(m3u, [{'url': 'u1', 'name': 'R1', 'country': 'IL'}], [{'kind': 'movie', 'name': 'S'}, {'kind': 'live', 'url': 'x'}],
                    [('telescope', 'plugin.video.telescope', ('a', 'Tele', 'c'), 'movies', '')], [('tmdb', ('a', 'TMDb', 'c'))],
                    [{'addonid': 'plugin.video.nova', 'version': '9.4.0', 'type': 'xbmc.python.pluginsource'},
                     {'addonid': 'plugin.video.youtube', 'name': 'YouTube', 'version': '7', 'type': 'xbmc.python.pluginsource'}])
check(SK.total(live['channels']) == 3 and live['channels'][0] == ('Israel', ['Kan 11', 'Keshet 12']), 'channels counted from the m3u, by group')
check(SK.total(live['radio']) == 1 and SK.total(live['mysrc']) == 2, 'radio and my sources counted')
check(SK.total(live['providers']) == 2 and SK.total(live['tn_addons']) == 1 and SK.total(live['ext_addons']) == 1, 'providers / add-ons split')
cr = dict((k, (n, note)) for k, n, note in SK.catalogue_rows(man))
check(cr['tmdb_movie'] == (1100000, '2026-12-06') and cr['open_m'][0] == 3 and cr['episodes'][1] == 'partial:50', 'catalogue rows = manifest')
check(SK.catalogue_rows(None) == [], 'no manifest = no invented rows')
check(SK.fmt(1100000) == '1,100,000', 'number grouping')
check('not endorsed or certified by TMDB' in SK.CREDITS and u'אינו מאושר' in SK.CREDITS and u'не одобрен' in SK.CREDITS,
      'TMDB disclaimer in he/en/ru')
check(all(len(v) == 3 for v in SK.L.values()), 'every stats string he/en/ru')
src = io.open(os.path.join(NOVA, 'resources', 'lib', 'catmenu.py'), encoding='utf-8').read()
check(src.count("'next': (") == 1 and 'not available' in src, 'catalogue strings present')

# --- V9.4.1 (4יז): master switch + per-part switches (ids = web twins), names of facet codes
import catnames as CN  # noqa: E402
check(CI.source_of('wQ1') == 'wikidata' and CI.source_of('t1') == 'tvmaze' and CI.source_of('n5') == 'animedb'
      and CI.source_of('nm9') == 'animedb' and CI.source_of('iX') == 'archive', 'source of a key')
cfg = {}
check(CI.active_parts(cfg.get) == set(CI.PARTS), 'unset switches = all parts on')
cfg = {'gcat_on': 'false'}
check(CI.active_parts(cfg.get) == set(), 'master off = no part')
cfg = {'gcat_on': 'true', 'gcat_tvmaze': 'false', 'gcat_tmdb': 'false'}
act = CI.active_parts(cfg.get)
check(act == {'wikidata', 'animedb', 'archive'}, 'per-part switches')
ixp = CI.Index(site, None, parts=act & set(CI.INDEX_PARTS))
ixp._man = dict(man)
check(not ixp.all_on() and ix.all_on(), 'all_on only with every index part')
keys = []
cur = 0
while cur is not None:
    pg, cur = ixp.page({}, cur, 2, 'en')
    keys += [r['key'] for r in pg]
check('t1' not in keys and 'wQ83495' in keys and len(keys) == 5, 'a part off leaves its titles out of browsing')
check(ixp.count({}) == 5 and ixp.count({'type': 'series'}) == 0, 'counts with a part off are rescanned, exact')
check(not any(r['key'] == 't1' for r in ixp.search(u'שעת')) and any(r['key'] == 't1' for r in ix.search(u'שעת')),
      'search skips a part that is off')
man2 = dict(man, sources={'wikidata': {'items': 3, 'date': '2026-12-06'}, 'tvmaze': {'items': 1},
                          'animedb': {'items': 1}, 'archive': {'items': 1}})
ids_all = [r[0] for r in SK.catalogue_rows(man2)]
check('tmdb_movie' in ids_all and 'open_m' in ids_all, 'System data: everything on = full rows')
rows_p = SK.catalogue_rows(man2, act)
ids_p = [r[0] for r in rows_p]
check(not any(i.startswith('tmdb_') for i in ids_p) and 'open_m' not in ids_p and 'src_tvmaze' not in ids_p
      and ('src_wikidata', 3, '2026-12-06') in rows_p, 'System data: only active parts, exact per-source numbers')
check(SK.catalogue_rows(man2, set()) == [], 'System data: master off = no catalogue rows')
check(CN.label('genre', 'scifi', 'he') == u'מדע בדיוני' and CN.label('country', 'IL', 'ru') == u'Израиль'
      and CN.label('lang', 'ja', 'en') == 'Japanese' and CN.label('country', 'ZZ', 'he') == 'ZZ'
      and CN.label('decade', '1990', 'he') == '1990', 'facet names he/en/ru, unknown code shown as is')
gm = json.load(io.open(os.path.join(HERE, '..', 'tools', 'catalog', 'genre_map.json'), encoding='utf-8'))
check(all(g in CN.GENRES for g in gm['codes']), 'every genre code of the builder has a name')
check(all(len(v) == 3 for t in (CN.GENRES, CN.COUNTRIES, CN.LANGS) for v in t.values()), 'every name he/en/ru')
sx = io.open(os.path.join(NOVA, 'resources', 'settings.xml'), encoding='utf-8').read()
check(all('id="%s"' % k in sx for k in ['gcat_on'] + ['gcat_' + p for p in CI.PARTS]), 'master + part settings')
tw = io.open(os.path.join(HERE, '..', '..', 'web', 'twins.js'), encoding='utf-8').read()
check(CI.MASTER == 'gcat_on' and all("['%s', NOVA, '%s', 'b'" % (k, k) in tw
                                     for k in ['gcat_on'] + ['gcat_' + p for p in CI.PARTS]),
      'switch ids = web twins (gcat_*), synced web<->Kodi')
import bnhelp as BH  # noqa: E402
check('catalog' in BH.TOPICS and all('catalog' in BH.BUILTIN[l] for l in ('he', 'en', 'ru')), 'Kodi help topic catalog')
dfl = io.open(os.path.join(NOVA, 'default.py'), encoding='utf-8').read()
check('if _cat_on():' in dfl, 'main menu hides the catalogue when the master switch is off')

# --- 9.4.3: nested search paths, part hashes in the URL and the cache
check(CI.search_path(u'05d405de05d8', {'search': {'nest': 1}}) == 'search/05d4/05de/05d8.json', 'nested search path')
check(CI.search_path(u'00610062_', {'search': {'nest': 1}}) == 'search/0061/0062/_.json', 'nested search path, 2 chars')
check(CI.search_path(u'00610062_', {}) == 'search/00610062_.json', 'flat search path without nest')
check(CI.DEFAULT_BASE == 'https://bennymat93.github.io/TeleNova/catalog/v1/', 'default base inside the TeleNova site')
seen = []
hx = CI.Index('http://x/', tempfile.mkdtemp(), fetch=lambda u: seen.append(u) or b'[]')
hx._man = {'schema': 1, 'build': 'b1', 'order': '2026-12-01', 'files': {'ids/p000.json': 'abc123'}, 'search': {'nest': 1}}
hx._get('ids/p000.json')
hx._get('ids/p000.json')
hx._get('search/0061/0062/_.json')
check(seen == ['http://x/ids/p000.json?h=abc123', 'http://x/search/0061/0062/_.json?o=2026_12_01'], 'hash / order in URLs, hashed part cached on disk: %r' % seen)

# --- wiring + syntax
dflt = io.open(os.path.join(NOVA, 'default.py'), encoding='utf-8').read()
for a in ('cat_root', 'cat_facet', 'cat_list', 'cat_search', 'cat_item', 'stats', 'stats_credits'):
    check("'%s': lambda" % a in dflt, 'route ' + a)
check("url(a='cat_root')" in dflt and "url(a='stats')" in dflt, 'menu rows for catalogue and System data')
check('id="cat_base"' in io.open(os.path.join(NOVA, 'resources', 'settings.xml'), encoding='utf-8').read(), 'cat_base setting')
for f in ('catindex.py', 'catmenu.py', 'sysstats_kodi.py', 'catnames.py', 'bnhelp.py'):
    code = io.open(os.path.join(NOVA, 'resources', 'lib', f), encoding='utf-8').read()
    try:
        ast.parse(code, feature_version=(3, 8))
        check(':=' not in code, f + ' parses as Python 3.8')
    except SyntaxError as e:
        check(False, '%s Python 3.8 syntax: %s' % (f, e))
    check(' | None' not in code and 'removeprefix' not in code, f + ' no 3.9+ idioms')

shutil.rmtree(tmp, True)
print('\n%s (%d failed)' % ('CATINDEX KODI OK' if not bad else 'CATINDEX KODI FAILED', len(bad)))
sys.exit(1 if bad else 0)
