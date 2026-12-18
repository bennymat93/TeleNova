# -*- coding: utf-8 -*-
"""V10 K1: the generated BN window XML and the window modules.
  * bnwin_build.py --check: the 144 files of 1080i/ (6 shells x 6 windows x 4 variants, 18/12) equal a fresh build and keep the K0 rules (hex colours only, no
    include / $VAR / constant of ours, fonts bn_* or the skin's, every texture in media/);
  * every XML well-formed; every control id the Python modules name exists in all four variants of its window;
  * the _ltr variant is the mirror (a control at left L, width W sits at 1920 - L - W);
  * Python 3.8 syntax of every bnwin module, no bare wait (K0 G5), settings.xml: ui_v10 exists and is off.
Run: python src/qa/t_bnwin_build.py"""
import ast
import glob
import os
import re
import sys
import xml.etree.ElementTree as ET

HERE = os.path.dirname(os.path.abspath(__file__))
NOVA = os.path.normpath(os.path.join(HERE, '..', 'plugin.video.nova'))
LIB = os.path.join(NOVA, 'resources', 'lib')
OUT = os.path.join(NOVA, 'resources', 'skins', 'Default', '1080i')
sys.path.insert(0, LIB)
import bnwin_build  # noqa: E402
import bnwin_core  # noqa: E402

fails = []


def check(name, got, want):
    if got != want:
        fails.append('%s: got %r want %r' % (name, got, want))


check('generator --check', bnwin_build.main(['--check']), 0)
files = sorted(glob.glob(os.path.join(OUT, '*.xml')))
check('144 window files', len(files), 24 * len(bnwin_core.SHELLS))
trees = {}
for f in files:
    try:
        trees[os.path.basename(f)] = ET.parse(f).getroot()
    except ET.ParseError as e:
        fails.append('not well-formed %s: %s' % (f, e))

# ids named by the modules exist in every variant
MODS = {'bn_home': ('bnwin_home', ('MENU', 'DECK', 'ROWS', 'RAILS_GROUP', 'RAIL_IDS')),
        'bn_title': ('bnwin_title', ('PLAY', 'LINKS', 'FAV', 'SEASONS', 'EPISODES', 'MORE')),
        'bn_ladder': ('bnwin_ladder', ('CHIPS', 'ROWS')),
        'bn_search': ('bnwin_search', ('TEXT', 'ALL', 'WAYS', 'RECENT', 'RAIL_IDS')),
        'bn_strip': ('bnwin_strip', ('CARDS', 'LINKS')), 'bn_prompt': ('bnwin_prompt', ('BUTTONS',))}
for base, (mod, names) in MODS.items():
    tree = ast.parse(open(os.path.join(LIB, mod + '.py'), encoding='utf-8').read())
    ids = set()
    for n in tree.body:
        if isinstance(n, ast.Assign):
            for t in n.targets:
                tn = [t] if isinstance(t, ast.Name) else list(getattr(t, 'elts', []))
                vals = [n.value] if isinstance(t, ast.Name) else list(getattr(n.value, 'elts', []))
                for name_node, v in zip(tn, vals):
                    if name_node.id in names:
                        vs = v.elts if isinstance(v, ast.Tuple) else [v]
                        ids |= set(x.value for x in vs if isinstance(x, ast.Constant))
    check('%s ids read' % base, len(ids) >= len(names), True)
    for variant in [bnwin_core.xml_name(base, rtl, bnf, sh)[len(base):-4] for sh in bnwin_core.SHELLS
                    for rtl in (True, False) for bnf in (True, False)]:
        root = trees.get(base + variant + '.xml')
        if root is None:
            fails.append('missing %s%s.xml' % (base, variant))
            continue
        have = set(int(c.get('id')) for c in root.iter('control') if c.get('id'))
        missing = sorted(ids - have)
        check('%s%s has every id' % (base, variant), missing, [])
        fonts = set(e.text for e in root.iter('font'))
        check('%s%s fonts' % (base, variant), all(x.startswith('bn_') for x in fonts) != variant.endswith('_sf'), True)
        # 18/12: every texture a shell names is in media/ (the tiles shell swaps in its square ones)
        tex = set(e.text for e in root.iter() if e.tag in ('texture', 'texturefocus', 'texturenofocus', 'texturebg',
                                                               'midtexture') and e.text and not e.text.startswith('$'))
        tex |= set(e.get('diffuse') for e in root.iter('texture') if e.get('diffuse'))
        lost = sorted(t for t in tex if not os.path.exists(os.path.join(NOVA, 'resources', 'skins', 'Default', 'media', t)))
        check('%s%s textures' % (base, variant), lost, [])

# mirror: same control, rtl vs ltr
for base, sh in [(b, sh) for b in MODS for sh in bnwin_core.SHELLS]:
    r, l = trees[bnwin_core.xml_name(base, True, True, sh)], trees[bnwin_core.xml_name(base, False, True, sh)]
    rc = [c for c in r.find('controls') if c.tag == 'control']
    lc = [c for c in l.find('controls') if c.tag == 'control']
    check('%s same control count' % base, len(rc), len(lc))
    bad = 0
    for a, b in zip(rc, lc):
        if a.find('left') is not None and a.find('width') is not None:
            if int(b.find('left').text) != 1920 - int(a.find('left').text) - int(a.find('width').text):
                bad += 1
        al, bl = a.find('align'), b.find('align')
        if al is not None and al.text == 'right' and bl.text != 'left':
            bad += 1
    check('%s mirrored' % base, bad, 0)
check('ladder slide mirrored', [an.get('start') for an in trees['bn_ladder_ltr.xml'].findall('animation')
                                if an.get('effect') == 'slide'], ['24,0'])

# python: 3.8 syntax, no bare waits in window code
for f in sorted(glob.glob(os.path.join(LIB, 'bnwin_*.py'))):
    src = open(f, encoding='utf-8').read()
    try:
        ast.parse(src, f, feature_version=(3, 8))
    except SyntaxError as e:
        fails.append('py3.8 %s: %s' % (f, e))
    if os.path.basename(f) not in ('bnwin_core.py', 'bnwin_build.py'):
        check('bare waits %s' % os.path.basename(f), bnwin_core.bare_waits(src), [])

# settings: the switch exists and is off; the file stays well-formed
s = ET.parse(os.path.join(NOVA, 'resources', 'settings.xml')).getroot()
ui = [e for e in s.iter('setting') if e.get('id') == 'ui_v10']
check('ui_v10 once', len(ui), 1)
sh = [e for e in s.iter('setting') if e.get('id') == 'bn_shell']
check('bn_shell default nova', (sh[0].get('type'), sh[0].get('default')) if sh else None, ('text', '0'))
check('ui_v10 off by default', (ui[0].get('type'), ui[0].get('default')) if ui else None, ('bool', 'false'))
check('settings ids unique', len([e.get('id') for e in s.iter('setting') if e.get('id')]),
      len(set(e.get('id') for e in s.iter('setting') if e.get('id'))))

# textures named by the modules exist
media = os.path.join(NOVA, 'resources', 'skins', 'Default', 'media')
for tex, _w in bnwin_core.READY.values():
    check('texture %s' % tex, os.path.exists(os.path.join(media, tex)), True)
for name in ('bn_home', 'bn_title'):
    for m in re.findall(r"'(bn_rd_\w+\.png)'", open(os.path.join(LIB, MODS[name][0] + '.py'), encoding='utf-8').read()):
        check('texture %s' % m, os.path.exists(os.path.join(media, m)), True)

if fails:
    print('\n'.join('FAIL ' + f for f in fails))
    sys.exit(1)
print('BNWIN BUILD OK')
