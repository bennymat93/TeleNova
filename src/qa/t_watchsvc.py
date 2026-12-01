# -*- coding: utf-8 -*-
"""6.7.0: watchsvc (legal "where to watch"): rank, settings, providers, cache limits, unverified fields, Archive licence.
Offline: fixture provider data, fake fetchers, no network."""
import importlib.util, io, json, os, sys, tempfile
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8', errors='replace')
HERE = os.path.dirname(os.path.abspath(__file__))
LIB = os.path.join(HERE, '..', 'plugin.video.nova', 'resources', 'lib')
bad = []


def check(c, what):
    if not c:
        bad.append(what)


def load(name):
    spec = importlib.util.spec_from_file_location(name, os.path.join(LIB, name + '.py'))
    m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m); return m


W = load('watchsvc'); IA = load('ia')
S = W.load_services()

# data file: keys, no Pluto private API, unverified ignored
for k in ('v', 'paid', 'free_app', 'bc_vod', 'yt_official', 'il_lineup', 'il_app_only'):
    check(k in S, 'key ' + k)
check('partner_lineup' not in S, 'partner_lineup renamed')
raw = open(W.DATA, encoding='utf-8').read()
check('boot.pluto.tv' not in raw and 'plutotv' not in raw.replace('pluto.tv', ''), 'no Pluto API / pvr.plutotv')
for g in S.values():
    for e in g if isinstance(g, list) else []:
        for f in ('android', 'androidtv', 'ios', 'search'):
            v = e.get(f)
            if isinstance(v, dict) and v.get('verified') is not True:
                check(W.field(e, f) is None, 'unverified %s %s used' % (e.get('key'), f))
web = os.path.join(HERE, '..', '..', 'web', 'data', 'watch_services.json')
if os.path.exists(web):
    import hashlib
    h = lambda q: hashlib.sha256(open(q, 'rb').read()).hexdigest()
    check(h(web) == h(W.DATA), 'web and Kodi watch_services.json differ')

# unverified package never used; verified one gives StartAndroidActivity
nf = dict(S['paid'][0], android={'pkg': 'com.netflix.mediaclient', 'verified': False}, androidtv={'pkg': 'com.netflix.ninja', 'verified': False})
check(W.android_command(nf) is None, 'unverified netflix package used')
ok = dict(nf, android={'pkg': 'com.netflix.mediaclient', 'verified': True})
check(W.android_command(ok) == 'StartAndroidActivity(com.netflix.mediaclient)', 'verified package')
check(W.android_command(nf, tv=True) is None, 'unverified TV package used')
check(W.android_command(dict(ok, android={'pkg': 'x");Quit(', 'verified': True})) is None, 'bad package name')
# unverified search url -> home page
e = {'key': 'z', 'name': 'Z', 'web': 'https://z.example/', 'search': {'url': 'https://z.example/s?q=%s', 'verified': False}}
check(W.web_url(e, 'Dune') == 'https://z.example/', 'unverified search url used')
check(W.web_url(dict(e, search=None), 'Dune') == 'https://z.example/', 'home fallback')
check(W.web_url(dict(e, search={'url': 'https://z.example/s?q=%s', 'verified': True}), 'Dune 2') == 'https://z.example/s?q=Dune%202', 'search template')
check(W.web_url(dict(e, web='intent://x#Intent;end'), '') is None, 'no intent: link')
check(W.web_url(S['paid'][0], 'Dune') == 'https://www.netflix.com/search?q=Dune', 'netflix verified search')
check(W.web_url(dict(S['paid'][0], search={'url': 'https://www.netflix.com/search?q=%s', 'verified': False}), 'Dune') == 'https://www.netflix.com/', 'unverified search -> home')

# ranking: legacy rows keep order, play live>yt>archive, then app, then info
rows = [{'n': 'leg1'}, {'n': 'info', 'badge': 'info'}, {'n': 'app', 'badge': 'app'}, {'n': 'leg2'},
        {'n': 'ia', 'badge': 'play', 'play_kind': 'archive'}, {'n': 'yt', 'badge': 'play', 'play_kind': 'yt'}]
order = [r['n'] for r in W.sort_rows(rows)]
check(order == ['leg1', 'leg2', 'yt', 'ia', 'app', 'info'], 'rank %s' % order)

# settings
check(W.parse_hint('netflix:tv;prime:phone') == {'netflix': 'tv', 'prime': 'phone'}, 'paid_hint')
check(W.format_hint({'prime': 'phone', 'netflix': 'tv'}) == 'netflix:tv;prime:phone', 'hint format')
check(W.FREE_DEFAULT == 'official_live,yt_official,archive', 'free default')
wl = W.wl_add('', 'movie', 438631, 'Dune'); wl = W.wl_add(wl, 'tv', 1, 'X'); wl = W.wl_add(wl, 'movie', 438631, 'Dune')
check([x['id'] for x in W.wl_load(wl)] == ['438631', '1'], 'watchlist add/dedup')
check([x['id'] for x in W.wl_load(W.wl_remove(wl, 'movie', '438631'))] == ['1'], 'watchlist remove')
check(W.wl_load('not json') == [], 'bad watchlist')

# providers (fixture) -> app rows; Pluto/Plex only when listed for IL and switched on
FIX = {'results': {'IL': {'flatrate': [{'provider_id': 8, 'provider_name': 'Netflix basic with Ads'}],
                          'free': [{'provider_id': 538, 'provider_name': 'Plex'}]},
                   'US': {'free': [{'provider_id': 300, 'provider_name': 'Pluto TV'}]}}}
pv = W.providers_il(FIX)
check([p['name'] for p in pv] == ['Netflix basic with Ads', 'Plex'], 'IL providers')
r = W.app_rows(pv, S, ['netflix'], ['plex', 'pluto'], {'netflix': 'tv'}, 'Dune')
check([x['key'] for x in r] == ['netflix', 'plex'] and r[0]['hint'] == 'tv' and r[0]['kind'] == 'app', 'app rows %s' % r)
check(all(x['url'].startswith('https://') and 'intent:' not in x['url'] for x in r), 'web urls only')
check(W.app_rows(pv, S, [], ['plex'], {}, '') and W.app_rows(pv, S, [], ['plex'])[0]['key'] == 'plex', 'paid off')
check(not any(x['key'] == 'pluto' for x in W.app_rows(pv, S, ['netflix'], ['pluto'])), 'pluto not listed for IL')
check(not W.wanted([], ['official_live', 'yt_official', 'archive'], True), 'no TMDB call when nothing needs it')
check(not W.wanted(['netflix'], [], False), 'no TMDB call without key')
check(W.wanted(['netflix'], [], True), 'TMDB wanted')
check(W.newly_available([{'id': 538}], pv, S, ['netflix'], []) == ['Netflix'], 'availability pill')
check(W.newly_available(None, pv, S, ['netflix'], []) == [], 'no pill on first read')

# cache: max 5 calls per batch, 24 h
calls = []
t = [1000.0]
c = W.ProviderCache(os.path.join(tempfile.mkdtemp(), 'p.json'), now=lambda: t[0])
got = c.batch([('movie', i) for i in range(8)], lambda k, i: calls.append(i) or [{'id': i}])
check(len(calls) == 5 and len(got) == 5, 'max 5 calls (%d)' % len(calls))
c.batch([('movie', i) for i in range(5)], lambda k, i: calls.append(i) or [])
check(len(calls) == 5, 'cached within 24h')
t[0] += 24 * 3600 + 1
c.batch([('movie', 0)], lambda k, i: calls.append(i) or [])
check(len(calls) == 6, 'refetch after 24h')
c.save(); check(W.ProviderCache(c.path).prev('movie', 3) == [{'id': 3}], 'cache file')

# YouTube: only verified channel ids
check(W.yt_channels(S) == [] or all(W.verified(e) for e in W.yt_channels(S)), 'yt verified only')
check(W.yt_url({'channel': 'UC' + 'a' * 22, 'verified': False}) is None, 'unverified yt')
check(W.yt_url({'channel': 'UC' + 'a' * 22, 'verified': True}) == 'plugin://plugin.video.youtube/channel/UC%s/' % ('a' * 22), 'yt url')

# Archive licence filter
docs = [{'identifier': 'a', 'title': 'PD', 'licenseurl': 'http://creativecommons.org/publicdomain/mark/1.0/'},
        {'identifier': 'b', 'title': 'CC', 'licenseurl': 'https://creativecommons.org/licenses/by/4.0/'},
        {'identifier': 'c', 'title': 'none', 'collection': ['feature_films']},
        {'identifier': 'd', 'title': 'other', 'licenseurl': 'https://example.com/licenses/by'},
        {'identifier': 'e', 'title': 'classic', 'collection': ['classic_tv', 'moviesandfilms']}]
check([x['identifier'] for x in IA.licensed(docs)] == ['a', 'b'], 'archive licence filter')
fake = lambda path, **kw: {'response': {'docs': docs}}
check([x['id'] for x in IA.search_licensed('x', get=fake)] == ['a', 'b'], 'search_licensed')
check('licenseurl' in str(IA.search_licensed.__code__.co_consts), 'licenseurl asked')

# strings: he/en/ru for every text
for k, v in W.TEXT.items():
    check(len(v) == 3 and all(v), 'strings ' + k)
for k in ('w_bcsite', 'w_watchlist', 'w_avail_new'):
    check(k in W.TEXT, 'string ' + k)
check(W.s('il_lineup', 'he') == 'ערוצי ישראל (כמו ב-Partner TV+)', 'category name')

# 6.7.0 verified public data (each verified field carries its source in 'src')
G = {e['key']: (g, e) for g in ('paid', 'free_app', 'il_app_only') for e in S[g]}
for k, p in (('netflix', 'com.netflix.mediaclient'), ('prime', 'com.amazon.avod.thirdpartyclient'), ('disney', 'com.disney.disneyplus'),
             ('max', 'com.wbd.stream'), ('plex', 'com.plexapp.android'), ('tubi', 'com.tubitv'), ('pluto', 'tv.pluto.android'),
             ('partner', 'il.co.partnertv'), ('hot', 'com.hotnext'), ('cellcom', 'com.cellcom.cellcomtv')):
    check(W.field(G[k][1], 'android') == p, 'verified Android package ' + k)
check(W.field(G['netflix'][1], 'androidtv') == 'com.netflix.ninja', 'Netflix Android TV package')
check(W.field(G['appletv'][1], 'android') is None and W.field(G['appletv'][1], 'androidtv') == 'com.apple.atve.androidtv.appletv', 'Apple TV: TV package only')
check(W.field(G['yes'][1], 'android') is None, 'yes+: Android package unverified')
check('com.netflix.ninja' in (W.android_command(G['netflix'][1], tv=True) or ''), 'Android TV launches the TV package')
check(W.web_url(G['prime'][1], 'Dune') == 'https://www.primevideo.com/search/?phrase=Dune', 'Prime verified search')


def _srcs(o):
    if isinstance(o, dict):
        if o.get('verified') is True:
            check(isinstance(o.get('src'), str) and len(o['src']) > 8, 'verified without src: %s' % str(o)[:60])
        for v in o.values():
            _srcs(v)
    elif isinstance(o, list):
        for v in o:
            _srcs(v)


_srcs(S)
yts = dict((e['key'], W.yt_url(e)) for e in S['yt_official'])
check(yts['kan'] == 'plugin://plugin.video.youtube/channel/UCKqFqiCe1dCUxRe0_YNZ6gg/', 'Kan 11 YouTube')
check(yts['13'] and yts['knesset'] and yts['i24'] and yts['kanedu'] and yts['kanarchive'], 'verified broadcaster YouTube channels')
check(yts['mako'] is None and yts['14'] is None, 'unverified YouTube channels unused')
for name, key in (('Disney+', 'disney'), ('HBO Max', 'max'), ('Apple TV+', 'appletv'), ('Amazon Video', 'prime'), ('Netflix Standard with Ads', 'netflix')):
    check(W.match_service({'id': 999, 'name': name}, S)[1]['key'] == key, 'name match without tmdb id: ' + name)

print('t_watchsvc: %s' % ('OK' if not bad else 'FAIL'))
for b in bad:
    print('  -', b)
sys.exit(1 if bad else 0)
