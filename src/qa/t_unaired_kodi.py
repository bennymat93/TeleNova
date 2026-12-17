# -*- coding: utf-8 -*-
"""11.8.1: Kodi's mark of episodes that have not aired yet (resources/lib/unaired.py, the web's AIR rules): the day
boundary, undated episodes, the grey label by level, the "(Airs <day>)" line in he / en / ru, the notification instead
of the search, and the two settings (unaired_dim, unaired_dim_lvl) with their strings. Python 3.8, no Kodi, no network.
    python src/qa/t_unaired_kodi.py"""
import datetime
import importlib.util
import io
import os
import re
import sys
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8', errors='replace')
HERE = os.path.dirname(os.path.abspath(__file__))
NOVA = os.path.normpath(os.path.join(HERE, '..', 'plugin.video.nova'))
spec = importlib.util.spec_from_file_location('unaired', os.path.join(NOVA, 'resources', 'lib', 'unaired.py'))
U = importlib.util.module_from_spec(spec)
spec.loader.exec_module(U)
bad = []


def check(c, what):
    print(('ok   ' if c else 'FAIL ') + what)
    if not c:
        bad.append(what)


def rd(*p):
    with io.open(os.path.join(NOVA, *p), encoding='utf-8') as f:
        return f.read()


# the local day and its boundary: an episode airing today has aired
check(U.today(datetime.date(2026, 12, 17)) == '2026-12-17', 'today: YYYY-MM-DD')
check(U.today(datetime.datetime(2026, 3, 27, 0, 0, 1)) == '2026-03-27', 'today from a local time just after midnight')
check(re.match(r'^\d{4}-\d{2}-\d{2}$', U.today()), 'today: the device day')
td = '2026-12-17'
check(U.marks([(1, '2026-12-17')], td) == [(False, '2026-12-17')], 'airing today: aired')
check(U.marks([(1, '2026-12-18')], td) == [(True, '2026-12-18')], 'tomorrow: not aired')
check(U.day('2026-12-18T01:00:00.000Z') == '2026-12-18' and U.day('2026') == '' and U.day(None) == '', 'day: a time is cut, a year is no day')
# undated episodes
check([x[0] for x in U.marks([(1, '2026-12-10'), (2, ''), (3, '2026-12-24'), (4, '')], td)] == [False, True, True, True],
      'undated: aired when a later one aired, else not')
check([x[0] for x in U.marks([(5, ''), (6, '')], td, 2, (2, 5))] == [False, True], 'TMDb: by the last aired episode')
check([x[0] for x in U.marks([(9, '')], td, 1, (2, 1))] == [False], 'an earlier season has aired')
check(U.last_of({'last_episode_to_air': {'season_number': 3, 'episode_number': 4}}, td) == (3, 4), 'last_of: TMDb fact')
check(U.last_of({'first_air_date': '2027-01-01'}, td) == (0, 0), 'last_of: a show that starts later')
check(U.last_of({'first_air_date': '2001-01-01'}, td) is None, 'last_of: unknown')
check(U.last_of({'status': 'In Production'}, td) == (0, 0), 'last_of: in production, no date')
# the label: grey by level, the day per language
check(U.colour('0') == 'FFBFBFBF' and U.colour('1') == 'FF999999' and U.colour('2') == 'FF666666', 'Light / Medium / Strong')
check(U.colour('') == U.colour('9') == U.colour(None) == 'FF999999', 'default / bad value: Medium')
check(U.label('1x03. X', '2026-12-24', 'en', True, '2') == '[COLOR FF666666]1x03. X  (Airs Dec 24, 2026)[/COLOR]', 'en label, Strong')
check(U.label('1x03. X', '2026-12-24', 'he', False, '2') == u'1x03. X  (טרם שודר · 24/12/2026)', 'he label, dimming off: no colour, the day stays')
check(U.label('1x03. X', '', 'ru', True, '1') == u'[COLOR FF999999]1x03. X  (Ещё не в эфире)[/COLOR]', 'ru label, no day')
check(U.toast('2026-12-24', 'en') == "This episode hasn't aired yet (Dec 24, 2026)" and U.toast('', 'he') == u'הפרק הזה עוד לא שודר', 'the notification')
for lang in ('he', 'en', 'ru'):
    check(len(U.TEXTS[lang]) == 4 and all(t.strip() for t in U.TEXTS[lang]), 'texts: ' + lang)
# wired into the listings and the router
d = rd('default.py')
check("air = unaired.marks([(e.get('episode_number'), e.get('air_date')) for e in eps], td, s, unaired.last_of(show, td))" in d, 'episodes(): the marks')
check("target = url(a='unaired', d=aday)" in d and "url(a='unaired', d=aday) if off else url(a='play'" in d, 'episodes / Asian episodes: no search for one not out')
check("'unaired': lambda: xbmcgui.Dialog().notification(" in d, 'router: the notification')
check(d.count("_A.getSetting('unaired_dim') != 'false', _A.getSetting('unaired_dim_lvl')") == 2, 'both lists read the two settings (default on)')
t = rd('resources', 'lib', 'bnwin_title.py')
check("'unaired': '1' if off else ''" in t and "li.getProperty('unaired') == '1'" in t, 'BN title window: the mark and the press')
# settings and strings
x = rd('resources', 'settings.xml')
m1 = re.search(r'<setting id="unaired_dim" label="(\d+)" type="bool" default="true"/>', x)
m2 = re.search(r'<setting id="unaired_dim_lvl" label="(\d+)" type="enum" lvalues="(\d+)\|(\d+)\|(\d+)" default="1" enable="eq\(-1,true\)"/>', x)
check(m1 and m2, 'settings.xml: the switch (on) and the level (Medium, enabled by the switch)')
ids = [m1.group(1)] + list(m2.groups()) if m1 and m2 else []
for code in ('en_gb', 'he_il', 'ru_ru'):
    po = rd('resources', 'language', 'resource.language.' + code, 'strings.po')
    check(all(('msgctxt "#%s"' % i) in po for i in ids), 'strings.po %s: every label' % code)
    check(po.count('msgctxt "#30204"') == 1 and 'Telegram: %d chats not read (%s)' in po, 'strings.po %s: #30204 kept once' % code)
he = rd('resources', 'language', 'resource.language.he_il', 'strings.po')
check(u'עמעום פרקים שעוד לא שודרו' in he and u'בינונית' in he, 'Hebrew strings')
# 11.11.0: a time is the device's local day (it was cut to its UTC day), as the web's AIR.day
if hasattr(__import__('time'), 'tzset'):
    import time as _t
    _old = os.environ.get('TZ')
    os.environ['TZ'] = 'Asia/Jerusalem'
    _t.tzset()
    check(U.day('2026-12-17T23:30:00Z') == '2026-12-18', 'a late UTC time is the next local day')
    check(U.day('2026-12-18T01:00:00+05:00') == '2026-12-17', 'a time with its own offset')
    check(U.day('2026-12-18 10:00') == '2026-12-18', 'a time with no zone keeps its day')
    if _old is None:
        del os.environ['TZ']
    else:
        os.environ['TZ'] = _old
    _t.tzset()
check(U.day('2026-12-18') == '2026-12-18' and U.day('nope') == '' and U.day(None) == '', 'a bare day / no date')
print('UNAIRED KODI %s' % ('OK' if not bad else 'FAILED: %d' % len(bad)))
sys.exit(1 if bad else 0)
