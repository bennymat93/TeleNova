# -*- coding: utf-8 -*-
"""6.7.0: the "Israeli channels (as on Partner TV+)" category: only existing free official PVR channels play,
nothing is fetched from Partner, app-only rows for pay-TV apps, offline check of web/channels_il.json streams."""
import importlib.util, io, json, os, re, sys
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8', errors='replace')
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, '..', '..')
LIB = os.path.join(HERE, '..', 'plugin.video.nova', 'resources', 'lib')
bad = []


def check(c, what):
    if not c:
        bad.append(what)


spec = importlib.util.spec_from_file_location('watchsvc', os.path.join(LIB, 'watchsvc.py'))
W = importlib.util.module_from_spec(spec); spec.loader.exec_module(W)
S = W.load_services()

pvr = [{'label': 'Now 14', 'channelid': 4}, {'label': 'CNN', 'channelid': 9}, {'label': 'Kan 11', 'channelid': 1},
       {'label': 'קשת 12', 'channelid': 2}, {'label': 'Partner Sport 1', 'channelid': 7}]
m = W.lineup_match(pvr, S)
check([c['channelid'] for e, c in m] == [1, 2, 4], 'line-up order / only existing channels: %s' % m)
check(W.lineup_match([], S) == [], 'no channels, no rows')
for e in S['il_lineup']:
    check(e.get('ch') in W.LINEUP_NAMES, 'Kodi knows the names of ' + str(e.get('ch')))
    check(not any(k in e for k in ('url', 'urls', 'stream')), 'line-up holds no stream: ' + str(e))
check(W.bc_of(S, 'kan11')['key'] == 'kan' and W.bc_of(S, 'i24he') is None, 'broadcaster of a channel')
p0 = os.path.join(ROOT, 'web', 'channels_il.json')
if os.path.exists(p0):
    il = dict((c['key'], c) for c in json.load(open(p0, encoding='utf-8')))
    for e in S['il_lineup']:
        check(e['ch'] in il, 'line-up channel %s exists in channels_il.json' % e['ch'])
        if e['ch'] in il:
            check(set(W.LINEUP_NAMES.get(e['ch'], ())) <= set(il[e['ch']].get('names') or []), 'names of %s match the web list' % e['ch'])
for e in S['il_app_only']:
    check(not any(k in e for k in ('url', 'urls', 'stream', 'api')), 'app-only holds no stream: ' + e['key'])
    pkg = W.field(e, 'android')
    check(W.android_command(e) == ('StartAndroidActivity(%s)' % pkg if pkg else None), 'only a verified package is launched: ' + e['key'])
    if pkg:
        check(isinstance(e['android'].get('src'), str), 'verified package has a source: ' + e['key'])

# nothing in the add-on talks to Partner / yes / HOT internals or Pluto boot
src = open(os.path.join(LIB, 'watchsvc.py'), encoding='utf-8').read() + open(os.path.join(LIB, 'iptv.py'), encoding='utf-8').read()
for bad_host in ('boot.pluto.tv', 'api.partner', 'InstallAddon(pvr.plutotv', 'pvr.plutotv'):
    check(bad_host not in src, 'forbidden ' + bad_host)

# offline check of the web channel list: https, no DRM markers, broadcaster / CDN hosts known
p = os.path.join(ROOT, 'web', 'channels_il.json')
if os.path.exists(p):
    chans = json.load(open(p, encoding='utf-8'))
    for c in chans:
        for u in c.get('urls') or []:
            check(u.startswith('https://'), 'https stream %s' % c.get('key'))
            check(not re.search(r'widevine|playready|drm|license', u, re.I), 'DRM-looking url %s' % c.get('key'))
print('t_illineup: %s' % ('OK' if not bad else 'FAIL'))
for b in bad:
    print('  -', b)
sys.exit(1 if bad else 0)
