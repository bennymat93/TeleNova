# -*- coding: utf-8 -*-
"""6.7.0: the 4 "where to watch" settings sync (autosync LOCAL does not catch them) and exist in settings.xml."""
import io, os, re, sys, xml.dom.minidom
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8', errors='replace')
HERE = os.path.dirname(os.path.abspath(__file__))
NOVA = os.path.join(HERE, '..', 'plugin.video.nova')
bad = []
txt = open(os.path.join(NOVA, 'resources', 'lib', 'autosync.py'), encoding='utf-8').read()
start = txt.index('LOCAL = re.compile(')
end_ = txt.index(')$\')', start) + 4
LOCAL = eval(txt[start + len('LOCAL = '):end_ + 1], {'re': re})
KEYS = ('paid_on', 'free_on', 'paid_hint', 'watchlist_x')
for k in KEYS:
    if LOCAL.match(k):
        bad.append('LOCAL matches ' + k)
doc = xml.dom.minidom.parse(os.path.join(NOVA, 'resources', 'settings.xml'))
ids = dict((s.getAttribute('id'), s) for s in doc.getElementsByTagName('setting'))
for k in KEYS:
    s = ids.get(k)
    if not s:
        bad.append('settings.xml lacks ' + k)
    elif s.getAttribute('type') != 'text' or s.getAttribute('visible') != 'false':
        bad.append('%s not a hidden text setting' % k)
if ids.get('free_on') and ids['free_on'].getAttribute('default') != 'official_live,yt_official,archive':
    bad.append('free_on default')
if 'pluto' in (ids.get('free_on').getAttribute('default') if ids.get('free_on') else ''):
    bad.append('pluto in free_on default')
for k in ids:
    if k.startswith('paid_hint_'):
        bad.append('old key ' + k)
print('t_autosync_keys: %s' % ('OK' if not bad else 'FAIL'))
for b in bad:
    print('  -', b)
sys.exit(1 if bad else 0)
