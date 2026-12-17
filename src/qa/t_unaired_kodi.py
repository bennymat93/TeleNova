# -*- coding: utf-8 -*-
"""11.8.1: Kodi's mark of episodes that have not aired yet (resources/lib/unaired.py, the web's AIR rules): the day
boundary, undated episodes, the grey label by level, the "(Airs <day>)" line in he / en / ru, the notification instead
of the search, and the two settings (unaired_dim, unaired_dim_lvl) with their strings. Python 3.8, no Kodi, no network.
11.14.1: no search for an episode / film not out yet (future, off_at, the film notification; the player's Next at the end,
with the fake Kodi modules of tn_fakekodi).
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
# 11.14.1 (owner: "If the video does not exist anywhere yet, there is no need for a search button.") - no search for an
# episode or film not out yet, whatever the dimming setting: the rules, the listings, the title window, the player's Next
check(U.future('2026-12-18', td) == (True, '2026-12-18') and U.future('2026-12-17', td) == (False, '2026-12-17'), 'future: a film by its local day')
check(U.future('2027', td) == (False, '') and U.future('', td) == (False, '') and U.future(None, td) == (False, ''), 'future: a bare year / no date = out')
eps = [(1, '2026-12-01'), (2, ''), (3, ''), (4, '2027-01-07')]
check([U.off_at(eps, td, 1, e, (1, 2))[0] for e in (1, 2, 3, 4)] == [False, False, True, True], 'off_at: the same rule as the marks')
check(U.off_at(eps, td, 1, 4, (1, 2)) == (True, '2027-01-07'), 'off_at: with its day')
check(U.off_at([], td, 2, 1, (1, 8)) == (True, '') and U.off_at([], td, 1, 3, (1, 8)) == (False, ''), 'off_at: not listed - by the last aired episode')
check(U.off_at([], td, 2, 1, None) == (False, '') and U.off_at([(1, '2026-12-01')], td, 1, 5) == (False, ''), 'off_at: unknown = out')
check(U.toast('2027-02-01', 'en', 'movie') == "This movie hasn't been released yet (Feb 1, 2027)" and U.toast('', 'ru', 'movie') == u'Этот фильм ещё не вышел', 'the film\'s notification')
check(U.toast('', 'he', 'movie') == u'הסרט הזה עוד לא יצא' and U.toast('2026-12-24', 'he') == u'הפרק הזה עוד לא שודר (24/12/2026)', 'he: film / episode notification')
check(sorted(U.MOVIE_TEXTS) == ['en', 'he', 'ru'] and all(len(v) == 2 and '%s' in v[1] for v in U.MOVIE_TEXTS.values()), 'film texts: he / en / ru, the day in the second')
d = rd('default.py')
check("if not off:                 # 11.14.1 (owner): not out yet - no search from the context menu either" in d, 'episodes(): no search items in the context menu')
check("off, rday = unaired.future(it.get('release_date'), unaired.today())" in d and "target = url(a='unaired', d=rday, k='movie')" in d, 'film lists: no search for a film not out')
check(".toast(p.get('d', ''), ui_lang(), p.get('k') or 'episode')" in d, 'router: the film notification')
t = rd('resources', 'lib', 'bnwin_title.py')
check("self.set_off(unaired.future(d.get('release_date'), unaired.today())[0])" in t and "self.set_off(unaired.off_at(pairs, td, s, te, last)[0])" in t,
      'BN title window: Play / All links hidden for a film / target not out (src/qa/t_bnwin_windows.py drives it)')
pm = rd('resources', 'lib', 'player_menus.py')
check('off, aday = next_off(tmdb_id, s, e + 1)' in pm, "player menu Next: checked first")
# the player's Next with fake Kodi modules (no network: a fake TMDb answer)
sys.path.insert(0, HERE)
import tn_fakekodi  # noqa: E402
tn_fakekodi.install()
sys.path.insert(0, NOVA)
from resources.lib import player_menus as PM  # noqa: E402
SEAS = {'episodes': [{'episode_number': 1, 'air_date': '2011-01-01'}, {'episode_number': 2, 'air_date': '2099-01-01'}, {'episode_number': 3, 'air_date': ''}]}


def _boom(p):
    raise IOError('offline')


check(PM.next_off(1, 1, 2, fetch=lambda p: SEAS) == (True, '2099-01-01'), 'Next: a later day - not out')
check(PM.next_off(1, 1, 1, fetch=lambda p: SEAS)[0] is False and PM.next_off(1, 1, 3, fetch=lambda p: SEAS) == (True, ''), 'Next: aired / undated after the last aired')
check(PM.next_off(1, 1, 9, fetch=lambda p: SEAS) == (False, '') and PM.next_off(1, 1, 2, fetch=_boom) == (False, ''), 'Next: not listed / no answer = as before')
print('UNAIRED KODI %s' % ('OK' if not bad else 'FAILED: %d' % len(bad)))
sys.exit(1 if bad else 0)
