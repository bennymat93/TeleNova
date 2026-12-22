# -*- coding: utf-8 -*-
"""python3 src/qa/t_settings_wire_1114.py - 11.14.0, owner decisions:
 (1) "connect them all": the Kodi settings of plugin.video.nova that were shown and read by nothing now work
     tg_first          Telegram first in every list of links (srcgroups.lead); off = Real-Debrid before Telegram
     subs_pref_source  the preferred subtitle source is tried first at the start of a video and listed first
     ui_sounds         Kodi's interface sounds on / off (uisounds.py -> lookandfeel.soundskin)
     opensubs_key      the hub's OpenSubtitles key is TeleScope's os_key when the engine has none of its own
 (2) "BN Stream is the official name, TeleNova the name of the main add-on": no "NovaTV" left where a Kodi user sees it
Plain Python: the pure modules are loaded alone, the Kodi parts are checked on their source. No Kodi, no network."""
import ast
import importlib.util
import io
import json
import os
import re
import sys

sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8', errors='replace')
HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.dirname(HERE)
ROOT = os.path.dirname(SRC)
NOVA = os.path.join(SRC, 'plugin.video.nova')
TELE = os.path.join(SRC, 'plugin.video.telescope')
NLIB = os.path.join(NOVA, 'resources', 'lib')
TLIB = os.path.join(TELE, 'resources', 'lib')
fails = []
count = [0]


def check(cond, msg):
    count[0] += 1
    if not cond:
        fails.append(msg)
        print('FAIL', msg)


def read(*p):
    with io.open(os.path.join(*p), encoding='utf-8') as f:
        return f.read()


def load(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


# ================================================================== (1a) tg_first
G = load('srcgroups_1114', os.path.join(NLIB, 'srcgroups.py'))
check(read(NLIB, 'srcgroups.py') == read(TLIB, 'srcgroups.py'), 'srcgroups.py: the two copies are identical')
kinds = ['youtube', 'rd', 'tg', 'stremio', 'dailymotion', 'torrent']
check(G.order(kinds) == ['tg', 'rd', 'youtube', 'torrent', 'stremio', 'dailymotion'], 'no switch handed in: Telegram first, as always')
G.tg_first_from(lambda: True)
check(G.order(kinds) == ['tg', 'rd', 'youtube', 'torrent', 'stremio', 'dailymotion'], 'Telegram first on: the fixed order')
G.tg_first_from(lambda: False)
check(G.order(kinds) == ['rd', 'tg', 'youtube', 'torrent', 'stremio', 'dailymotion'], 'Telegram first off: Real-Debrid leads, Telegram second')
rows = [{'k': 'tg', 'n': 1}, {'k': 'rd', 'n': 2}, {'k': 'tg', 'n': 3}]
check([r['n'] for r in G.ordered(rows, lambda r: r['k'])] == [2, 1, 3], 'off: ordered() walks Real-Debrid first (next link)')
check([e[1] for e in G.view(rows, lambda r: r['k'])][0] == 'rd', 'off: the drawn list opens with Real-Debrid')
check(G.order(['tg', 'youtube']) == ['tg', 'youtube'], 'off without Real-Debrid rows: Telegram still before the others')


def boom():
    raise RuntimeError('settings unreadable')


G.tg_first_from(boom)
check(G.order(['rd', 'tg']) == ['tg', 'rd'], 'a getter that fails: Telegram first')
G.tg_first_from(None)
check(G.FIRST == ('tg', 'rd', 'torbox', 'youtube', 'torrent'), 'FIRST itself unchanged (web twin rule)')

ncommon, tcommon = read(NLIB, 'common.py'), read(TLIB, 'common.py')
check("tg_first_from(_tg_first)" in ncommon and "ADDON.getSetting('tg_first') != 'false'" in ncommon,
      'nova common.py hands the live tg_first switch to srcgroups')
check("tg_first_from(_tg_first)" in tcommon and "Addon('plugin.video.nova').getSetting('tg_first')" in tcommon
      and 'System.HasAddon(plugin.video.nova)' in tcommon, 'TeleScope common.py: its own lists follow the hub\'s switch')
sx = read(NOVA, 'resources', 'settings.xml')
check(re.search(r'<setting id="tg_first"[^>]*default="true"', sx) is not None, 'tg_first default: on (the order lists always had)')

F = load('settingsfix_1114', os.path.join(NLIB, 'settingsfix.py'))
check(F.untouched('', 'tg_first') and F.untouched('<settings version="2"></settings>', 'tg_first'), 'no profile file / no entry: untouched')
check(F.untouched('<settings><setting id="tg_first" default="true">false</setting></settings>', 'tg_first'), 'a value Kodi marks as default: untouched')
check(not F.untouched('<settings><setting id="tg_first">false</setting></settings>', 'tg_first'), 'a value the viewer set: kept')
check(F.untouched('<settings><setting id="tg_first_x">false</setting></settings>', 'tg_first'), 'another id with the same start is not it')
svc = read(NOVA, 'service.py')
job = svc.split('def tg_first_job():')[1].split('later(3, tg_first_job)')[0] if 'def tg_first_job():' in svc else ''
check("settingsfix.untouched(xml, 'tg_first')" in job and "ADDON.setSetting('tg_first', 'true')" in job
      and "st['tg_first_1114'] = 1" in job and "if st.get('tg_first_1114'):" in job,
      'service: a never-touched switch is set on once per device (old default off would flip every list)')

# ================================================================== (1b) subs_pref_source
A = load('aistatus_1114', os.path.join(NLIB, 'aistatus.py'))
check([A.pref_source(v) for v in ('0', '1', '2', '3', '', None, 'x', '9')] == ['auto', 'human', 'ai', 'mt', 'auto', 'auto', 'auto', 'auto'],
      'pref_source: the enum of settings.xml (Automatic / Human / AI / Machine translation)')
lv = re.search(r'<setting id="subs_pref_source"[^>]*lvalues="([^"]+)"', sx)
check(lv is not None and len(lv.group(1).split('|')) == len(A.PREF), 'settings.xml has exactly the four values PREF reads')
check(A.waits_for_human('auto') and A.waits_for_human('human') and not A.waits_for_human('ai') and not A.waits_for_human('mt'),
      'human subtitles get their wait first unless AI / machine translation is preferred')
check(A.start_mode('mt') == 'mt' and A.start_mode('ai') == 'ai' and A.start_mode('auto') == 'ai' and A.start_mode('human') == 'ai',
      'automatic start: machine translation when preferred, else AI')
check(A.start_mode('mt', forced=True) == 'ai' and A.start_mode('ai', 'mt') == 'mt' and A.start_mode('mt', 'ai') == 'ai',
      'a press decides its own mode; a press on the AI row stays AI')
check(A.stored_order('auto') == ('dl', 'auto', 'ai') and A.stored_order('human') == ('dl', 'auto', 'ai')
      and A.stored_order('ai')[0] == 'ai' and A.stored_order('mt')[0] == 'auto'
      and all(sorted(A.stored_order(p)) == ['ai', 'auto', 'dl'] for p in A.PREF), 'picker: the preferred source\'s files first, none lost')
check(A.ai_listed_first('ai') and not A.ai_listed_first('mt') and not A.ai_listed_first('auto'), 'AI row first only when AI is preferred')

lab = lambda t, en: 'T%s' % t['index']          # noqa: E731
words = {'none': 'none', 'off': 'off', 'on': 'on', 'search': 'search', 'delay': 'delay'}
ts = [{'index': 0, 'language': 'eng', 'current': True}, {'index': 1, 'language': 'rus'}]
r0, a0, p0, ai0 = A.build(ts, True, None, False, 'en', lab, words)
r1, a1, p1, ai1 = A.build(ts, True, None, False, 'en', lab, words, ai_first=True)
check(ai1 == 0 and r1[0] == r0[ai0] and a1[0] == a0[ai0], 'BN subtitle window: the AI row opens the list when AI is preferred')
check(sorted(r1) == sorted(r0) and r1[p1] == r0[p0], 'same rows, the preselected one is still the showing track')
st = {'phase': 'translating', 'pct': 10}
r2, a2, p2, ai2 = A.build(ts, True, st, False, 'en', lab, words, ai_index=None, ai_first=True)
check(ai2 == 0 and p2 == 0, 'AI at work + preferred: the first row is the AI row and it is preselected')
check(A.build([], True, None, False, 'en', lab, words, ai_first=True)[3] == 0, 'no tracks: the AI row first as well')

run = svc.split('    def _run(self):')[1].split('\n_SERVER = ')[0]
check("pref = aistatus.pref_source(ADDON.getSetting('subs_pref_source'))" in run, 'service reads subs_pref_source at every start')
check("if aistatus.waits_for_human(pref) else 0" in run, 'AI / machine translation preferred: no wait for human subtitles')
check("aistatus.waits_for_human(pref) and p.has_hebrew()" in run, '... and a human subtitle that came first does not hold the AI back')
check("mode = aistatus.start_mode(pref, WIN.getProperty('NovaTV.AIMode'), self.forced)" in run, 'the server job runs in the preferred mode')
check("device_ok = use_ai and pref != 'mt' and _device_possible()" in run and "if not (not self.forced and pref == 'mt') and _device_possible()" in run,
      'machine translation preferred: the server makes it (the device makes AI only)')
check(run.index('inside = self.verify_embedded()') < run.index('if aistatus.waits_for_human(pref) else 0'),
      'a Hebrew track inside the video still ends the search first')
pm, sm = read(NLIB, 'player_menus.py'), read(NLIB, 'subsmenu.py')
check('for src in _pref_order():' in pm and "aistatus.ai_listed_first(_pref())" in pm, 'player menus: picker groups and the AI entry follow the preference')
check("aistatus.pref_source(ADDON.getSetting('subs_pref_source'))" in sm and '_ai_first())' in sm, 'BN subtitle window follows the preference')

# ================================================================== (1c) ui_sounds
U = load('uisounds_1114', os.path.join(NLIB, 'uisounds.py'))
check(U.wanted('true') and U.wanted('') and U.wanted(None) and not U.wanted('false') and not U.wanted('False'), 'ui_sounds: never stored = default on')
check(U.target(True, '', True) == U.OWN and U.target(True, '', False) == U.KODI, 'on, Kodi silent: the BN Stream pack (Kodi\'s own if it is missing)')
check(U.target(True, 'resource.uisounds.other', True) is None and U.target(True, U.OWN, True) is None, 'on: a pack already chosen in Kodi stays')
check(U.target(False, U.OWN, True) == '' and U.target(False, U.KODI, True) == '' and U.target(False, '', True) is None, 'off: no pack; already silent: nothing written')
calls = []


def rpc_with(value):
    def rpc(method, params):
        calls.append((method, params))
        if method == 'Settings.GetSettingValue':
            return None if value is None else {'value': value}
        return 'OK'
    return rpc


del calls[:]
check(U.apply(False, rpc_with(U.KODI), lambda a: True) == '' and calls[-1] == ('Settings.SetSettingValue', {'setting': 'lookandfeel.soundskin', 'value': ''}),
      'apply off: lookandfeel.soundskin emptied through JSON-RPC')
del calls[:]
check(U.apply(True, rpc_with(''), lambda a: a == U.OWN) == U.OWN and calls[-1][1]['value'] == U.OWN, 'apply on: the BN Stream pack')
del calls[:]
check(U.apply(True, rpc_with(None), lambda a: True) is None and len(calls) == 1, 'a Kodi without the setting / JSON-RPC down: nothing written')
check(os.path.isfile(os.path.join(SRC, 'resource.uisounds.nova', 'addon.xml')) and
      'id="%s"' % U.OWN in read(SRC, 'resource.uisounds.nova', 'addon.xml'), 'the pack id is the add-on of this repository')
check("uisounds.wanted(ADDON.getSetting('ui_sounds'))" in svc and 'later(7, sounds_apply)' in svc and
      svc.split('def onSettingsChanged(self):')[1].split('def onNotification')[0].count('sounds_apply()') == 1,
      'service applies the switch at start and when it changes')

# ================================================================== (1d) opensubs_key
tsvc = read(TLIB, 'service.py')
ls = tsvc.split('def load_settings():')[1].split('\ndef _load_settings():')[0]
check("if not s.get('os_key'):" in ls and "s['os_key'] = _os_key_hub()" in ls and "_foreign('plugin.video.nova', 'opensubs_key')" in ls,
      'TeleScope: no key of its own -> the hub\'s opensubs_key')
check("self.osub = OpenSubs(lambda: (self.s.get('os_key') or _os_key_hub()) if self.s.get('os_enabled') else ''" in tsvc,
      'TeleScope: a hub key typed after the engine started counts at once (the switch os_enabled still decides)')
check("for key in ('tmdb_key', 'gemini_key', 'claude_key', 'opensubs_key'):" in tsvc and
      "if key in ('tmdb_key', 'gemini_key', 'claude_key', 'opensubs_key') and val" in tsvc,
      'TeleScope setup file carries opensubs_key like the other shared keys, both ways')
nsv = read(NLIB, 'services.py')
check("(eng.getSetting('os_key') if eng else '').strip() or _own('opensubs_key')" in nsv, 'the services screen sees the hub key (no "key missing")')

# ================================================================== (2) names
addon_name = re.search(r'<addon id="plugin.video.nova" name="([^"]+)"', read(NOVA, 'addon.xml')).group(1)
check(addon_name == 'TeleNova', 'the main add-on is called TeleNova')
for d in sorted(os.listdir(SRC)):
    p = os.path.join(SRC, d, 'addon.xml')
    # the sounds pack is named BN Stream too now (its repository zip keeps the old name until it is re-zipped)
    if os.path.isfile(p):
        head = re.search(r'<addon [^>]*>', read(p)).group(0)
        check('NovaTV' not in head, '%s: no NovaTV in name / provider-name' % d)
        check('NovaTV' not in re.sub(r'<news>.*?</news>|<!--.*?-->', '', read(p), flags=re.S), '%s: no NovaTV in summary / description' % d)
        prov = re.search(r'provider-name="([^"]*)"', head).group(1)
        # the skin keeps the credit Estuary's licence asks for: "BN Stream (based on Estuary by ...)"
        check(prov in ('BN Stream', 'TeleScope') or (d == 'skin.bnstream' and prov.startswith('BN Stream (based on Estuary')),
              '%s: provider-name %s' % (d, prov))


def strings_of(path):
    """every string literal of a .py file but docstrings / bare string statements"""
    tree = ast.parse(read(path))
    bare = set(id(n.value) for n in ast.walk(tree) if isinstance(n, ast.Expr) and isinstance(getattr(n, 'value', None), ast.Constant))
    return [n.value for n in ast.walk(tree) if isinstance(n, ast.Constant) and isinstance(n.value, str) and id(n) not in bare]


INTERNAL = re.compile(r'\[NovaTV\]|\\\[NovaTV\\\]|NovaTV\.[A-Za-z_]|NovaTV/\d')   # log tags, window properties, user agents
left = []
for root in ('plugin.video.nova', 'plugin.video.telescope', 'plugin.program.novawizard', 'script.telenova.oldkodi'):
    for dp, _dn, fn in os.walk(os.path.join(SRC, root)):
        if '__pycache__' in dp:
            continue
        for f in fn:
            if f.endswith('.py'):
                for s in strings_of(os.path.join(dp, f)):
                    if 'NovaTV' in INTERNAL.sub('', s):
                        left.append('%s: %s' % (f, s[:60]))
check(not left, 'no "NovaTV" in a text of the add-ons\' code: %s' % left[:5])
for root in (NOVA, TELE):
    for code in ('en_gb', 'he_il', 'ru_ru'):
        po = read(root, 'resources', 'language', 'resource.language.' + code, 'strings.po')
        check('NovaTV' not in po, '%s %s strings.po: no NovaTV' % (os.path.basename(root), code))

K = read(NLIB, 'kodisettings.py')
nova_row = re.search(r"\('nova', \(([^)]*)\)", K).group(1)
check(nova_row.count(addon_name) == 3, 'Kodi settings row of the add-on\'s own settings names it as Kodi shows it (%s): %s' % (addon_name, nova_row))
check("TeleNova settings → Subtitles" in K and "TeleNova → Accounts → IPTV" in K and "BN Stream\\'s System Update" in K,
      'how-to texts: places inside the add-on say TeleNova, the product says BN Stream')
check('BN Stream Subtitle Server' in read(NLIB, 'accounts.py'), 'the PC server is the BN Stream Subtitle Server')

# help: the web copies stay byte-identical, no old name, the settings path is what Kodi shows
for lg in ('en', 'he', 'ru'):
    with open(os.path.join(ROOT, 'web', 'data', 'help', lg + '.json'), 'rb') as a, \
            open(os.path.join(NOVA, 'resources', 'help', 'web', lg + '.json'), 'rb') as b:
        check(a.read() == b.read(), 'help %s.json: web/data/help and the add-on copy are byte-identical' % lg)
for p in [os.path.join(ROOT, 'web', 'data', 'help', f) for f in os.listdir(os.path.join(ROOT, 'web', 'data', 'help'))] + \
        [os.path.join(NOVA, 'resources', 'help', f) for f in ('guide.json', 'trouble.json')]:
    if p.endswith('.json'):
        check('NovaTV' not in read(p), '%s: no NovaTV' % os.path.relpath(p, ROOT))
gen = {}
for code, lg in (('en_gb', 'en'), ('he_il', 'he'), ('ru_ru', 'ru')):
    po = read(NOVA, 'resources', 'language', 'resource.language.' + code, 'strings.po').replace('\r\n', '\n')
    m = re.search(r'msgctxt "#30100"\nmsgid "([^"]*)"\nmsgstr "([^"]*)"', po)
    gen[lg] = m.group(2) or m.group(1)
check(re.search(r'<category label="30100">\s*<setting id="tmdb_token"', sx) is not None and '<setting id="ticker" label="30114"' in
      sx.split('<category label="30100">')[1].split('</category>')[0], 'the ticker switch is in category #30100 (General)')
trouble = json.loads(read(NOVA, 'resources', 'help', 'trouble.json'))
rows = trouble if isinstance(trouble, list) else trouble.get('items') or trouble.get('rows') or []
tick = [r for r in rows if isinstance(r, dict) and 'ticker' in json.dumps(r.get('en', ''))]
want = {'en': '%s settings > %s' % (addon_name, gen['en']), 'he': u'הגדרות %s > %s' % (addon_name, gen['he']),
        'ru': u'настройки %s > %s' % (addon_name, gen['ru'])}
check(len(tick) == 1 and all(want[lg] in tick[0][lg][2] for lg in want),
      'trouble.json: "turn off" names the settings screen as Kodi titles it (%s) and its General category' % addon_name)

if fails:
    print('t_settings_wire_1114: %d of %d FAILED' % (len(fails), count[0]))
    sys.exit(1)
print('t_settings_wire_1114 OK (%d checks)' % count[0])
