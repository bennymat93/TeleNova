# -*- coding: utf-8 -*-
"""V10 U1: the design-token generator (src/tools/tokens_build.py). Run: python src/qa/t_tokens.py"""
import ast
import copy
import importlib.util
import io
import json
import os
import subprocess
import sys

sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8', errors='replace')
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, '..', '..'))
TOOL = os.path.join(ROOT, 'src', 'tools', 'tokens_build.py')
bad = []


def check(cond, what):
    print(('ok   ' if cond else 'FAIL ') + what)
    if not cond:
        bad.append(what)


spec = importlib.util.spec_from_file_location('tokens_build', TOOL)
B = importlib.util.module_from_spec(spec)
spec.loader.exec_module(B)
with open(B.SRC, encoding='utf-8') as fh:
    T = json.load(fh)

# ------------------------------------------------------------------ colour maths
hx = lambda L, C, H: B.oklch_hex({'components': [L, C, H]})
check(hx(1, 0, 0) == 'FFFFFF' and hx(0, 0, 0) == '000000', 'oklch: white and black')
check(hx(0.17, 0.022, 265) == '0B0F19' and hx(0.80, 0.14, 80) == 'EDB345', 'oklch: bg and accent = the design table')
check(hx(0.47, 0.10, 75) == '7B5100', 'oklch: an out-of-gamut colour is clipped, not wrapped')
check(abs(B.contrast('FFFFFF', '000000') - 21) < 0.01 and abs(B.contrast('777777', '777777') - 1) < 1e-9, 'contrast: 21 and 1')
check(B.contrast('FFFFFF', '000000', True) < 21, 'contrast: the washed simulation lowers black on white')
check(B.rem(28) == '1.75rem' and B.rem(54) == '3.375rem' and B.rem(64) == '4rem', 'rem: px of the 1920 canvas / 16')

# ------------------------------------------------------------------ build
out, problems, facts = B.build(T)
check(problems == [], 'the committed tokens build with 0 problems: %s' % problems)
check(sorted(out) == ['src/design/out/Font_bn.xml', 'src/design/out/Includes_Tokens.xml', 'src/design/out/colors_bn_dark.xml',
                      'src/design/out/colors_bn_light.xml', 'src/design/out/contrast.md', 'src/design/out/textures.json',
                      'web/tokens.css'], 'seven outputs')
css = out['web/tokens.css']
check('--bn-bg:#0b0f19' in css and '<color name="bn_bg">FF0B0F19</color>' in out['src/design/out/colors_bn_dark.xml'],
      'one token, both targets: web hex and Kodi AARRGGBB')
check('<color name="bn_focus">FF131823</color>' in out['src/design/out/colors_bn_light.xml'], 'Kodi light colours')
check('<font><name>bn_body</name><filename>Rubik-Regular.ttf</filename><size>28</size></font>' in out['src/design/out/Font_bn.xml']
      and '<name>bn_label</name><filename>Rubik-Medium.ttf</filename><size>24</size>' in out['src/design/out/Font_bn.xml'],
      'Kodi fonts: TV px and the weight file of each step')
inc = out['src/design/out/Includes_Tokens.xml']
check('<constant name="bn_ring">6</constant>' in inc and '<constant name="bn_dur_fast">150</constant>' in inc
      and 'effect="zoom" start="100" end="105" center="auto" time="150" tween="cubic" easing="out"' in inc, 'Kodi constants and the focus animation')
check(json.loads(out['src/design/out/textures.json'])['bn_ring.png']['border'] == 36, 'texture sizes (2x)')
check(all(v.endswith('\n') and '\r' not in v for v in out.values()), 'outputs end with one LF, no CR')
check('color-scheme' not in css.replace('prefers-color-scheme', '') and 'data-scheme' not in css, 'tokens.css sets no color-scheme and uses the app\'s data-theme switch')
check(css.count('@font-face') == 3 and 'font-family:"Rubik"' not in css, 'three faces, none named plain Rubik')
check(css.rstrip().endswith('}') and css.rstrip().split('\n')[-1].startswith('html:root[data-ui="v10"]:not([data-theme-pack]){--bg:var(--bn-bg);'), 'alias block last, behind data-ui')

# ------------------------------------------------------------------ the gate catches what it must
T2 = copy.deepcopy(T)
T2['color']['dark']['text3'] = {'$value': {'colorSpace': 'oklch', 'components': [0.45, 0.018, 265]}}
p2 = B.build(T2)[1]
check(any('contrast text3 on bg (dark)' in p for p in p2), 'a low-contrast colour fails the gate: %s' % p2[:1])
T3 = copy.deepcopy(T)
T3['$extensions']['bn.alias']['map']['panel'] = 'nope'
check(any('--bn-nope' in p for p in B.build(T3)[1]), 'an alias to a missing token is reported')
T4 = copy.deepcopy(T)
T4['color']['dark']['bg'] = {'$value': {'colorSpace': 'oklch', 'components': [0.18, 0.022, 265]}}
check(B.build(T4)[0]['web/tokens.css'] != css, 'a changed token changes the output (so --check sees a stale file)')
check(B.build(T)[0] == out, 'deterministic: the same input gives the same bytes')

# ------------------------------------------------------------------ the committed files
r = subprocess.run([sys.executable, TOOL, '--check'], stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
txt = r.stdout.decode('utf-8', 'replace')
check(r.returncode == 0 and ' 0 failures' in txt, 'tokens_build.py --check passes on the tree: ' + txt.strip().split('\n')[-1])
with open(TOOL, encoding='utf-8') as fh:
    src = fh.read()
try:
    ast.parse(src, feature_version=(3, 8))
    check(True, 'the generator parses as Python 3.8')
except SyntaxError as e:
    check(False, 'the generator parses as Python 3.8: %s' % e)
check('import ' in src and not any(('import ' + m) in src for m in ('requests', 'yaml', 'PIL', 'numpy')), 'stdlib only')

print('\n%s (%d failed)' % ('t_tokens FAILED' if bad else 't_tokens OK', len(bad)))
sys.exit(1 if bad else 0)
