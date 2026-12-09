# -*- coding: utf-8 -*-
"""V10 K2: player menus, player buttons and settings in he / en / ru; K5 screenshot route; K6 categories.
Run: python src/qa/t_menutext.py"""
import ast
import glob
import os
import re
import sys
import xml.etree.ElementTree as ET

HERE = os.path.dirname(os.path.abspath(__file__))
NOVA = os.path.normpath(os.path.join(HERE, '..', 'plugin.video.nova'))
RES = os.path.join(NOVA, 'resources')
sys.path[:0] = [os.path.join(RES, 'lib'), os.path.join(HERE, '..', 'tools')]
import menutext  # noqa: E402
import settings_lang as SL  # noqa: E402

fails = []
HEB, MARK = re.compile(u'[א-ת]'), re.compile(r'%%|%[sd]')


def check(name, got, want):
    if got != want:
        fails.append('%s: got %r want %r' % (name, got, want))


def read(*p):
    with open(os.path.join(*p), encoding='utf-8') as f:
        return f.read()


src = read(RES, 'lib', 'player_menus.py')
tree = ast.parse(src, feature_version=(3, 8))
docs = set(id(n.value) for n in ast.walk(tree) if isinstance(n, ast.Expr))
texts = [n.value for n in ast.walk(tree) if isinstance(n, ast.Constant) and isinstance(n.value, str) and id(n) not in docs and HEB.search(n.value)]
check('menu texts read', len(texts) > 100, True)
check('every menu text is translated', [t for t in texts if t not in menutext.TR], [])
for he, (en, ru) in menutext.TR.items():
    check('marks of %r' % en, (MARK.findall(en), MARK.findall(ru)), (MARK.findall(he),) * 2)
    check('no Hebrew in %r' % en, bool(HEB.search(en + ru)), False)
check('languages', [menutext.text(u'שמע', x) for x in ('he', 'en', 'ru', 'fr')], [u'שמע', 'Audio', u'Звук', 'Audio'])

osd = ET.parse(os.path.join(RES, 'skin', 'Includes_VideoOsdBN.xml')).getroot()
names = set(v.get('name') for v in osd.findall('variable'))
body = ET.tostring(osd.find('include'), encoding='unicode')
check('player buttons: no Hebrew literal', HEB.findall(re.sub('<!--.*?-->', '', body, flags=re.S)), [])
check('player buttons: every variable exists', set(re.findall(r'\$VAR\[(BN_L_\w+)', read(RES, 'skin', 'Includes_VideoOsdBN.xml'))) - names, set())
ET.parse(os.path.join(RES, 'skin', 'Custom_1190_BNLiveBar.xml'))

check('settings_lang --check', SL.main(['--check']), 0)
check('one string per label', len(SL.IDS), len(SL.ROWS))
sx = ET.parse(os.path.join(RES, 'settings.xml')).getroot()
ids = set(str(i) for i in SL.IDS.values())
used = [x for e in sx.iter() if e.get('visible') != 'false' and e.get('label') for x in [e.get('label')] + (e.get('lvalues') or '').split('|') if x]
check('labels are known numbers', [x for x in used if x not in ids], [])
check('3 language files', len(glob.glob(os.path.join(RES, 'language', '*', 'strings.po'))), 3)
where = {s.get('id'): c.get('label') for c in sx for s in c if s.get('id')}
check('K6 categories', [where[k] for k, _c in SL.MOVED], [str(SL.IDS[c]) for _k, c in SL.MOVED])

km = read(RES, 'keymaps', 'bn_player.xml')
check('K5: no bare TakeScreenshot', ('TakeScreenshot' in km, 'a=screenshot' in km, "executebuiltin('TakeScreenshot')" in src), (False, True, False))
ET.fromstring(km.encode('utf-8'))
df = read(NOVA, 'default.py')
check('K5 route is an action', ("'screenshot': lambda" in df, "'settings_menu', 'screenshot'" in df), (True, True))
if fails:
    print('\n'.join('FAIL ' + f for f in fails))
    sys.exit(1)
print('MENUTEXT OK')
