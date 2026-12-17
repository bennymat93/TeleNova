# -*- coding: utf-8 -*-
"""python3 src/qa/t_settings_kodi_1112.py - QA round 15 (11.12.0): Kodi settings and help of plugin.video.nova.

 * settings.xml: every label / lvalue number is in the en / he / ru strings.po (he / ru translated), settings_lang --check
 * settings shown in the add-on settings that no code of the add-on reads: exactly the known list (owner questions),
   so a new setting without a reader fails here
 * bnhelp.find: a topic missing in the viewer's language comes in English before Hebrew (as the web help's pick())
 * bnhelp built-in catalogue text names the settings category as strings.po shows it (#30101)
"""
import importlib.util
import io
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.dirname(HERE)
NOVA = os.path.join(SRC, 'plugin.video.nova')
fails = []
count = [0]


def check(cond, msg):
    count[0] += 1
    if not cond:
        fails.append(msg)
        print('FAIL', msg)


def read(p):
    with io.open(p, encoding='utf-8') as f:
        return f.read()


xml = read(os.path.join(NOVA, 'resources', 'settings.xml'))

# ---- strings.po covers every number settings.xml uses
nums = set(re.findall(r'\slabel="(\d+)"', xml))
for m in re.findall(r'lvalues="([^"]*)"', xml):
    nums.update(m.split('|'))
for code in ('en_gb', 'he_il', 'ru_ru'):
    po = read(os.path.join(NOVA, 'resources', 'language', 'resource.language.' + code, 'strings.po'))
    rows = dict(re.findall(r'msgctxt "#(\d+)"\nmsgid "(?:[^"\\]|\\.)*"\nmsgstr "((?:[^"\\]|\\.)*)"', po.replace('\r\n', '\n')))
    check(nums <= set(rows), '%s: every settings.xml label is in strings.po (missing %s)' % (code, sorted(nums - set(rows))))
    if code != 'en_gb':
        check(all(rows.get(n) for n in nums), '%s: every settings label is translated' % code)
r = subprocess.run([sys.executable, os.path.join(SRC, 'tools', 'settings_lang.py'), '--check'], stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
check(r.returncode == 0, 'settings_lang.py --check: %s' % r.stdout.decode('utf-8', 'replace').strip())

# ---- shown settings without a reader in the add-on's code
shown = [m.group(1) for m in re.finditer(r'<setting id="([^"]+)"([^>]*)/?>', xml) if 'visible="false"' not in m.group(2)]
code = []
for root, _dirs, files in os.walk(NOVA):
    if '__pycache__' in root:
        continue
    for f in files:
        if f.endswith('.py'):
            code.append(read(os.path.join(root, f)))
code = '\n'.join(code)
cat = read(os.path.join(NOVA, 'resources', 'lib', 'catindex.py'))
parts = re.search(r"PARTS = \(([^)]*)\)", cat) or re.search(r"PARTS = \[([^\]]*)\]", cat)
gcat = set('gcat_' + p for p in re.findall(r"'(\w+)'", parts.group(1))) if parts else set()
# aikeys.from_settings reads prov + '_key' and prov + '_keys' for gemini / claude
if re.search(r"prov \+ '_keys'", read(os.path.join(NOVA, 'resources', 'lib', 'aikeys.py'))):
    gcat.update(('gemini_keys', 'claude_keys'))


def read_somewhere(sid):
    if sid in gcat:                     # catindex.parts() builds the name: 'gcat_' + part
        return True
    return bool(re.search(r"""['"]%s['"]""" % re.escape(sid), code))     # (a "|ui_sounds|" in a LOCAL pattern is no reader)


orphans = sorted(s for s in shown if not read_somewhere(s))
# owner questions (11.12.0 report): tg_first, subs_pref_source, ui_sounds are shown and read by nothing; opensubs_key
# and dm_player_id only carry the value between devices (web twins) - the add-on itself never uses them
KNOWN = ['dm_player_id', 'opensubs_key', 'subs_pref_source', 'tg_first', 'ui_sounds']
check(orphans == KNOWN, 'shown settings with no reader: %s (known: %s)' % (orphans, KNOWN))

# ---- bnhelp: language fallback and built-in names
spec = importlib.util.spec_from_file_location('bnhelp', os.path.join(NOVA, 'resources', 'lib', 'bnhelp.py'))
bnhelp = importlib.util.module_from_spec(spec)
spec.loader.exec_module(bnhelp)
tmp = tempfile.mkdtemp()
try:
    d = os.path.join(tmp, 'resources', 'help', 'web')
    os.makedirs(d)
    docs = {'he': u'עברית', 'en': 'English', 'ru': None}
    for lg, word in docs.items():
        topics = {'home': {'title': lg, 'summary': 'home ' + lg, 'steps': ['x']}}
        if word:
            topics['catalog'] = {'title': word, 'summary': word, 'steps': ['x']}
        with io.open(os.path.join(d, lg + '.json'), 'w', encoding='utf-8') as f:
            json.dump({'topics': topics}, f, ensure_ascii=False)
    check(bnhelp.find('catalog', tmp, 'ru')[0] == 'English', 'bnhelp: a topic missing in Russian comes in English, not Hebrew')
    check(bnhelp.find('catalog', tmp, 'he')[0] == u'עברית', 'bnhelp: Hebrew first for a Hebrew viewer')
    check(bnhelp.find('home', tmp, 'ru')[0] == 'ru', 'bnhelp: the viewer\'s own language first')
finally:
    shutil.rmtree(tmp, ignore_errors=True)
for code_, lg in (('he_il', 'he'), ('ru_ru', 'ru'), ('en_gb', 'en')):
    po = read(os.path.join(NOVA, 'resources', 'language', 'resource.language.' + code_, 'strings.po')).replace('\r\n', '\n')
    m = re.search(r'msgctxt "#30101"\nmsgid "([^"]*)"\nmsgstr "([^"]*)"', po)
    name = (m.group(2) or m.group(1)) if m else '?'
    check(name in bnhelp.BUILTIN[lg]['catalog'][1], '%s: the built-in catalogue help names the category "%s"' % (lg, name))

if fails:
    print('t_settings_kodi_1112: %d FAILED' % len(fails))
    sys.exit(1)
print('t_settings_kodi_1112 OK (%d checks)' % count[0])
