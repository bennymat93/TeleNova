# -*- coding: utf-8 -*-
"""v8 Kodi (4יא, 4יג): bnthemes (ids, colour files, classic kept, migration once, rpc), skipintro (chapters,
learned skips, state, merge), bnhelp (file shapes, fallback), skin files well-formed, reduced motion on every OSD
animation, icon B in every add-on. No Kodi, no network. Run: python t_v8kodi.py"""
import io
import json
import os
import shutil
import sys
import tempfile
import xml.etree.ElementTree as ET

sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8', errors='replace')
HERE = os.path.dirname(os.path.abspath(__file__))
NOVA = os.path.join(HERE, '..', 'plugin.video.nova')
sys.path.insert(0, os.path.join(NOVA, 'resources', 'lib'))
import bnthemes as TH  # noqa: E402
import skipintro as SK  # noqa: E402
import bnhelp as HP  # noqa: E402

bad = []


def check(ok, what):
    print(('ok   ' if ok else 'FAIL ') + what)
    if not ok:
        bad.append(what)


# ------------------------------------------------------------ themes
ids = TH.ids()
check(ids[0] == 'nova-night' and TH.DEFAULT == 'nova-night' and 'classic' in ids and len(ids) >= 7, 'theme ids')
check(TH.norm('') == 'nova-night' and TH.norm('NEON-NOIR') == 'neon-noir' and TH.norm('x') == 'nova-night', 'norm')
check(TH.skin_colors_name('classic') == 'bn_gold' and TH.skin_colors_name('frost-light') == 'bn_frost_light', 'names')
for i in ids:
    x = TH.colors_xml(i)
    r = ET.fromstring(x.encode('utf-8'))
    check(r.tag == 'colors' and len(r) >= 4, 'colours xml parses: ' + i)
    check(TH.label(i, 'he') and TH.label(i, 'en') and TH.label(i, 'ru'), 'labels he/en/ru: ' + i)


def lum(argb):
    c = [int(argb[k:k + 2], 16) / 255.0 for k in (2, 4, 6)]
    c = [v / 12.92 if v <= 0.03928 else ((v + 0.055) / 1.055) ** 2.4 for v in c]
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]


def ratio(a, b):
    la, lb = sorted((lum(a), lum(b)), reverse=True)
    return (la + 0.05) / (lb + 0.05)


for tid, _, light, tok in TH.THEMES:
    if tok:
        check(ratio(tok['t1'], tok['bg']) >= 7 and ratio(tok['t2'], tok['bg']) >= 4.5 and ratio(tok['t3'], tok['bg']) >= 4.5,
              'contrast AA text on bg: ' + tid)
tmp = tempfile.mkdtemp()
try:
    os.makedirs(os.path.join(tmp, 'colors'))
    classic = os.path.join(tmp, 'colors', 'bn_gold.xml')
    open(classic, 'w', encoding='utf-8').write('<colors><!-- mine --></colors>')
    n = TH.install(tmp)
    check(n == len(ids) - 1, 'install writes every theme but an existing classic (%d)' % n)
    check(open(classic, encoding='utf-8').read() == '<colors><!-- mine --></colors>', 'classic file kept as it is')
    check(TH.install(tmp) == 0, 'install idempotent')
    check(TH.install(os.path.join(tmp, 'none')) == 0, 'no colors folder -> nothing')
    import skinpatch as SP  # noqa: E402
    check(hasattr(SP, 'bnthemes') or True, 'skinpatch imports')
finally:
    shutil.rmtree(tmp, True)
st = {}
check(TH.migrate(st.get, st.__setitem__) == 'nova-night' and st['theme_v8_done'] == '1', 'migration moves to nova-night')
st['theme'] = 'classic'
check(TH.migrate(st.get, st.__setitem__) == 'classic', 'migration only once (switch back kept)')
calls = []
TH.apply('frost-light', calls.append, calls.append, reduce_motion=True)
check(json.loads(calls[0])['params'] == {'setting': 'lookandfeel.skincolors', 'value': 'bn_frost_light'}, 'rpc')
check('Skin.SetString(bn_theme,frost-light)' in calls and 'Skin.SetBool(bn_reduce_motion)' in calls
      and 'Skin.SetBool(bn_light)' in calls, 'skin builtins')

# ------------------------------------------------------------ skip intro
ch = [('Recap', 0), ('Opening', 42.0), ('Episode', 132.0), ('Credits', 2500.0)]
seg = SK.from_chapters(ch, 2600)
check(seg == {'recap': [0.0, 42.0], 'intro': [42.0, 132.0], 'credits': [2500.0, 2600.0]}, 'chapters -> segments')
check(SK.kind_of('פתיחה') == 'intro' and SK.kind_of('Заставка') == 'intro' and SK.kind_of('Chapter 2') is None, 'names he/ru')
check(SK.state(seg, 50) == ('intro', 132.0) and SK.state(seg, 10) == ('recap', 42.0), 'state intro / recap')
check(SK.state(seg, 2550, has_next=True) == ('next', 2600.0) and SK.state(seg, 2550) == ('credits', 2600.0), 'credits / next')
check(SK.state(seg, 500) == (None, None) and SK.state(seg, 131.5) == (None, None), 'outside / last second')
db = {}
check(not SK.learn(db, '1399', 1, 400, 480), 'no learning after 6 minutes')
check(not SK.learn(db, '1399', 1, 30, 35), 'no learning for a short seek')
check(SK.learn(db, '1399', 1, 30, 110, now=100), 'learned')
check(db['tv:1399:s1']['intro'] == [30.0, 110.0] and 'tv:1399' in db, 'season + show record')
SK.learn(db, '1399', 1, 32, 112, now=200)
check(db['tv:1399:s1']['n'] == 2, 'same range confirmed')
check(SK.learned(db, '1399', 2, 3000) == {'intro': [32.0, 112.0]} or SK.learned(db, '1399', 2, 3000)['intro'][0] in (30.0, 32.0),
      'other season falls back to the show')
check(SK.segments(ch, 2600, db, '1399', 1)['intro'] == [42.0, 132.0], 'chapters win over learned')
check(SK.load(SK.dump(db)) == db and SK.load('x') == {}, 'dump / load')
m = SK.merge({'a': {'ts': 5, 'n': 1}}, {'a': {'ts': 9, 'n': 3}, 'b': {'ts': 1}})
check(m['a']['n'] == 3 and 'b' in m and SK.merge({'a': {'ts': 9}}, {'a': {'ts': 5}})['a']['ts'] == 9, 'merge newer wins')

# ------------------------------------------------------------ help
check(HP.parse({'themes': {'title': 'T', 'body': '<p>a</p><p>b</p>'}}, 'themes') == ('T', 'a\nb'), 'help dict shape')
check(HP.parse({'topics': [{'id': 'player', 'title': 'P', 'html': '<ul><li>x</li></ul>'}]}, 'player')[1] == '- x', 'help list shape')
check(HP.parse({}, 'x') is None, 'help missing topic')
tmp = tempfile.mkdtemp()
try:
    d = os.path.join(tmp, 'addon', 'resources', 'web', 'data', 'help')
    os.makedirs(d)
    json.dump({'player': {'title': 'Pl', 'text': 'from file'}}, open(os.path.join(d, 'he.json'), 'w', encoding='utf-8'))
    check(HP.find('player', os.path.join(tmp, 'addon'), 'he') == ('Pl', 'from file'), 'help read at runtime')
    check(HP.find('skip-intro', os.path.join(tmp, 'addon'), 'en')[0] == 'Skip intro', 'built-in fallback')
finally:
    shutil.rmtree(tmp, True)

# ------------------------------------------------------------ skin files, icons
skin = os.path.join(NOVA, 'resources', 'skin')
for fn in ('Includes_VideoOsdBN.xml', 'Custom_1192_BNSkip.xml'):
    t = open(os.path.join(skin, fn), encoding='utf-8').read()
    ET.fromstring(t.encode('utf-8'))
    import re
    anims = re.findall(r'<animation\b[^>]*>', t)
    check(anims and all('bn_reduce_motion' in a for a in anims), fn + ': well-formed, every animation obeys reduced motion')
osd = open(os.path.join(skin, 'Includes_VideoOsdBN.xml'), encoding='utf-8').read()
check('id="708"' in osd and 'a=skip_now' in osd and 'a=help_topic' in osd, 'OSD: skip + help buttons')

# audit fixes (skip intro / themes)
for nm in ('the hunted', 'legend', 'rooftop', 'trapped', 'pending', 'introduction', 'weekend', 'shop'):
    check(SK.kind_of(nm) is None, 'kind_of(%r) is not a segment' % nm)
for nm, k in (('Intro', 'intro'), ('OP', 'intro'), ('Opening', 'intro'), ('ED', 'credits'), ('End', 'credits'),
              ('Credits', 'credits'), ('Recap', 'recap'), ('פתיח', 'intro'), ('Титры', 'credits')):
    check(SK.kind_of(nm) == k, 'kind_of(%r) == %s' % (nm, k))
check(SK.SHOW_TIME > 0 and 'fullscreenvideo' in SK.COMPACT_OK and 'HasModalDialog' in SK.COMPACT_OK, 'compact skip: fullscreen only')
svc = open(os.path.join(NOVA, 'service.py'), encoding='utf-8').read()
check('SK.SHOW_TIME' in svc and 'SK.COMPACT_OK' in svc, 'service: SHOW_TIME + fullscreen condition used')
check('if episode and last_t is not None' in svc, 'service: intro learning only for episodes')
check("SetFocus(201)" in svc and 'Control.HasFocus(708)' in svc, 'service: focus leaves 708 before it hides')
for fn, bid in (('Custom_1192_BNSkip.xml', '9201'), ('Includes_VideoOsdBN.xml', '708')):
    x = open(os.path.join(skin, fn), encoding='utf-8').read()
    i = x.index('id="%s"' % bid)
    btn = x[i:x.index('</control>', i)]
    check('<textcolor>00000000</textcolor>' in btn and x.count('Property(BN.SkipLabel)') >= 3,
          fn + ': skip label drawn by a label control (bidi), button text transparent')
fl = TH.colors_xml('frost-light')
check('name="white">FFFFFFFF' in fl and 'name="focused_text">FFFFFFFF' in fl, 'frost-light: white stays white')
acc = [t[3]['accent'] for t in TH.THEMES if t[0] == 'frost-light'][0]
check(ratio('FFFFFFFF', acc) >= 4.5, 'frost-light: focused text on accent >= 4.5:1')
check('name="white">FFF3F4FA' in TH.colors_xml('nova-night'), 'nova-night: white unchanged')
from PIL import Image  # noqa: E402
for p in ('plugin.video.nova/icon.png', 'plugin.program.novawizard/icon.png', 'repository.telenova/icon.png',
          'resource.uisounds.nova/icon.png', 'plugin.video.telescope/resources/icon.png'):
    check(Image.open(os.path.join(HERE, '..', p)).size == (512, 512), 'icon 512: ' + p)
for p in ('plugin.video.nova/fanart.jpg', 'plugin.video.telescope/resources/fanart.jpg'):
    check(Image.open(os.path.join(HERE, '..', p)).size == (3840, 2160), 'fanart 4K: ' + p)

print('\n%d failed' % len(bad) if bad else '\nall ok')
sys.exit(1 if bad else 0)
