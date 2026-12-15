# -*- coding: utf-8 -*-
"""6.7.6 (owner rule): every list of links is drawn by source in one fixed order - Telegram, Real-Debrid, YouTube,
the other sources, Dailymotion last - with the 3 best links of each source and the rest of a source behind a
"show N more from <source>" row; opening / closing a group keeps the viewer's place.
srcgroups.py is pure; the nova hub (providers.py) and listfocus.update_keep() run against a fake Kodi.
Offline, no network.   Run: python t_srcgroups.py"""
import filecmp
import io
import os
import re
import sys
import types
from urllib.parse import parse_qsl

sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8', errors='replace')
HERE = os.path.dirname(os.path.abspath(__file__))
NOVA = os.path.normpath(os.path.join(HERE, '..', 'plugin.video.nova'))
TELE = os.path.normpath(os.path.join(HERE, '..', 'plugin.video.telescope'))
bad = []


def check(cond, what):
    print(('ok   ' if cond else 'FAIL ') + what)
    if not cond:
        bad.append(what)


def read(*parts):
    return io.open(os.path.join(*parts), encoding='utf-8').read()


for name in ('srcgroups.py', 'listfocus.py'):
    check(filecmp.cmp(os.path.join(NOVA, 'resources', 'lib', name), os.path.join(TELE, 'resources', 'lib', name), shallow=False),
          '%s is the same file in both add-ons' % name)

import tn_fakekodi  # noqa: E402
st = tn_fakekodi.install()
sys.path.insert(0, NOVA)
from resources.lib import srcgroups as G, hubwait as H, providers as P, dm, autosync  # noqa: E402

# ------------------------------------------------------------------ the fixed order (pure)
kind = lambda r: r['b']
rows = [{'b': b, 'n': i} for i, b in enumerate(
    ['dailymotion', 'stremio', 'rd', 'youtube', 'tg', 'archive', 'rd', 'telemedia', 'dailymotion', 'tg', 'tg', 'tg', 'rd', 'rd', 'rd'])]
check(G.order(['dailymotion', 'archive', 'youtube', 'rd', 'stremio', 'tg']) == ['tg', 'rd', 'youtube', 'archive', 'stremio', 'dailymotion'],
      'order: Telegram, Real-Debrid, YouTube, the others as they came, Dailymotion last')
check(G.order(['dailymotion', 'x']) == ['x', 'dailymotion'] and G.order(['dailymotion']) == ['dailymotion'] and G.order([]) == [],
      'order: Dailymotion is last also without the first three')
check(G.norm(None) == 'tg' and G.norm('Telemedia') == 'tg' and G.norm('Real-Debrid') == 'rd' and G.norm('yt') == 'youtube',
      'norm: one name per source (a row without a source is a Telegram row)')
gs = G.groups(rows, kind)
check([k for k, _ in gs] == ['tg', 'rd', 'youtube', 'stremio', 'archive', 'dailymotion'], 'groups: the fixed order')
check([r['n'] for r in dict(gs)['tg']] == [4, 7, 9, 10, 11] and [r['n'] for r in dict(gs)['rd']] == [2, 6, 12, 13, 14],
      'groups: inside a source the ranking order of the list is kept')
check([r['n'] for r in G.ordered(rows, kind)] == [4, 7, 9, 10, 11, 2, 6, 12, 13, 14, 3, 1, 5, 0, 8], 'ordered: every row, group after group')

# ------------------------------------------------------------------ 3 best + "show N more" (pure)
v = G.view(rows, kind)
shape = [(w, k, x['n'] if w == 'row' else x) for w, k, x in v]
check(shape == [('row', 'tg', 4), ('row', 'tg', 7), ('more', 'tg', 3),
                ('row', 'rd', 2), ('row', 'rd', 6), ('more', 'rd', 3),
                ('row', 'youtube', 3), ('row', 'stremio', 1), ('row', 'archive', 5),
                ('row', 'dailymotion', 0), ('row', 'dailymotion', 8)],
      'view: 2 best of each source (11.2), a "more" row with the count, none for a source with 2 or fewer')
v2 = G.view(rows, kind, 'tg')
check([(w, k) for w, k, _ in v2][:7] == [('row', 'tg')] * 5 + [('less', 'tg'), ('row', 'rd')] and v2[5][2] == 3,
      'view: an opened group shows every row and ends with "show fewer"')
check(G.view(rows, kind, ['rd', 'tg'])[-1][1] == 'dailymotion' and len(G.view(rows, kind, 'rd,tg')) == 17, 'view: two groups open')
check(G.view([], kind) == [] and len(G.view(rows[:3], kind)) == 3, 'view: empty and short lists')
check(G.toggle('', 'tg') == ['tg'] and G.toggle(['tg'], 'rd') == ['rd', 'tg'] and G.toggle('rd,tg', 'tg') == ['rd'] and
      G.toggle(None, 'Telemedia') == ['tg'], 'toggle: opens / closes one group')
check(G.dump(['tg', 'rd', 'tg']) == 'rd,tg' and G.parse(' rd , tg,') == ['rd', 'tg'] and G.parse(None) == [] and G.dump('') == '',
      'parse / dump: the open groups as a short sorted text')
check(G.counts(rows, kind) == [('tg', 5), ('rd', 5), ('youtube', 1), ('stremio', 1), ('archive', 1), ('dailymotion', 2)], 'counts')
at_more = [i for i, e in enumerate(v) if e[:2] == ('more', 'rd')][0]
opened = G.view(rows, kind, G.toggle('', 'rd'))
check(G.focus_at(opened, 'rd') == at_more and opened[at_more][2]['n'] == 12,
      'focus: a group was opened - the first new row, exactly where its "more" row was')
check(G.focus_at(v, 'rd') == at_more and G.focus_at(v, 'tg') == 2, 'focus: a group was closed - its "more" row')
check(G.focus_at(v, 'nothing') == -1, 'focus: a source that left the list moves nothing')
check(G.TOP == 2 and G.order(['x', 'torrent', 'youtube', 'torbox', 'rd', 'tg']) == ['tg', 'rd', 'torbox', 'youtube', 'torrent', 'x'] and G.norm('P2P') == 'torrent' and G.name('torrent') == 'Torrents',
      'order 11.2: Telegram, Real-Debrid, TorBox, YouTube, torrents, the rest')
check(P.kind_of((('stremio',), {'file': 'magnet:?xt=urn:btih:1'})) == 'torrent' and P.kind_of((('telescope',), {'file': 'plugin://plugin.video.elementum/play?uri=x', 'src': 'tg'})) == 'torrent' and
      P.kind_of((('telescope',), {'file': 'plugin://plugin.video.telescope/?mode=playrd&s=1'})) == 'rd' and P.kind_of((('stremio',), {'file': 'http://s/a.mkv'})) == 'stremio',
      'kind_of: a torrent no debrid service holds joins "torrents"')
check(G.name('tg') == 'Telegram' and G.name('rd') == 'Real-Debrid' and G.name('dailymotion') == 'Dailymotion' and G.name('my_src') == 'My src', 'names')

# ------------------------------------------------------------------ the engine's listing says which source a row is
items = [{'label': 'a', 'file': 'http://127.0.0.1:1/stream/1/2/x/a.mkv', 'plot': 'a.mkv\nChat'},
         {'label': 'b', 'file': 'plugin://plugin.video.telescope/?mode=playrd&s=1', 'plot': 'b.mkv\nRD'},
         {'label': 'c', 'file': 'http://srv/c.mkv', 'plot': 'c.mkv\nServer\nsrc=stremio\ntested=0'},
         {'label': 'd', 'file': 'plugin://plugin.video.telescope/?mode=playrd&s=2', 'plot': 'd.mkv\nRD\nsrc=rd'}]
H.split_tested(items)
H.split_source(items)
check([i['src'] for i in items] == ['tg', 'rd', 'stremio', 'rd'], 'split_source: the mark of the engine, or the address of the row')
check(items[2]['plot'] == 'c.mkv\nServer' and items[3]['plot'] == 'd.mkv\nRD' and items[2]['tested'] is False and items[0]['tested'] is True,
      'split_source: the mark leaves the plot; "not tested yet" is still read')
router = read(TELE, 'resources', 'lib', 'router.py')
hub = router.split('\ndef hub(p):')[1].split('\nMODES = ')[0]
check("plot += '\\nsrc=%s' % src" in hub and hub.index("'\\nsrc=%s'") < hub.index("plot += '\\ntested=0'"),
      'telescope hub: a row that is not a Telegram file carries src=<source>, before the tested mark')

# ------------------------------------------------------------------ nova: the picker of one title
TG = next(p for p in P.PROVIDERS if p[0] == 'telescope')
YT = next(p for p in P.PROVIDERS if p[0] == 'youtube')
DM = next(p for p in P.PROVIDERS if p[0] == 'dailymotion')
IA = next(p for p in P.PROVIDERS if p[0] == 'archive')
P.telegram_cancel = lambda only_running=True: None


def row(label, src=None, f=None):
    r = {'label': label, 'file': f or ('plugin://x/?play=%s' % label), 'filetype': 'file'}
    if src:
        r['src'] = src
    return r


found = [(DM, [row('dm%d' % i) for i in range(5)]), (IA, [row('ia0')]),
         (TG, [row('rd0', 'rd'), row('tg0', 'tg'), row('tg1', 'tg'), row('rd1', 'rd'), row('tg2', 'tg'), row('tg3', 'tg'), row('tg4', 'tg')]),
         (YT, [row('yt%d' % i) for i in range(2)])]
plain = lambda s: re.sub(r'\[/?(?:COLOR|B)[^\]]*\]', '', s)
del st.DIALOGS[:], st.EVENTS[:]
st.SELECT[:] = [2, 5, -1]            # "more from Telegram", then its "fewer" row, then closed
res = P._pick(found)
d1, d2, d3 = [[plain(x) for x in d[1]] for d in st.DIALOGS[-3:]]
check(res is False and [x.split('  ')[0] for x in d1] == ['tg0', 'tg1', '+', 'rd0', 'rd1', 'yt0', 'yt1', 'ia0', 'dm0', 'dm1', '+'],
      'nova picker: Telegram, Real-Debrid, YouTube, the others, Dailymotion last - 2 of each (%s)' % d1)
check(P.s('more_n') % ('Telegram', 3) in d1[2] and P.s('more_n') % ('Dailymotion', 3) in d1[10], 'nova picker: "More Telegram links (3)" / Dailymotion')
check('Real-Debrid' in d1[3] and 'Telegram' in d1[0] and 'YouTube' in d1[5], 'nova picker: each row names its real source')
check([x.split('  ')[0] for x in d2][:7] == ['tg0', 'tg1', 'tg2', 'tg3', 'tg4', '-', 'rd0'] and P.s('less') % 'Telegram' in d2[5],
      'nova picker: the opened group lists everything and ends with "show fewer"')
check(d3 == d1, 'nova picker: closed again - the list as it was')
check('[COLOR %s][B]' % P.GROUP_COLOR in st.DIALOGS[-1][1][2], 'nova picker: the "more" row is coloured and bold')
del st.DIALOGS[:], st.EVENTS[:]
st.SELECT[:] = [10, 12]              # open Dailymotion, then its 5th row
check(P._pick(found) is True and ('builtin', 'PlayMedia(plugin://x/?play=dm4)') in st.EVENTS, 'nova picker: a row of an opened group plays')
for lang_i in range(3):
    check(all(len(P.S[k]) == 3 and P.S[k][lang_i] for k in ('more_n', 'less')) and P.S['more_n'][lang_i].count('%') == 2 and P.S['more_n'][lang_i].index('%s') < P.S['more_n'][lang_i].index('%d'),
          'nova strings: more_n / less, language %d' % lang_i)

# ------------------------------------------------------------------ nova: the hub search list
P.run_search = lambda q, providers=None, per_timeout=12: found
P.is_on = lambda pid: False
P._live_matches = lambda q: []
st.PROPS.pop(P.HUB_CACHE, None)
del st.EVENTS[:]
total = P.hub_results(1, 'film', lambda *a: None)
rows1 = [(e[1], plain(e[2].label)) for e in st.EVENTS if e[0] == 'row']
check(total == 15 and [x[1].split(' (')[0] for x in rows1 if 'a=noop' in x[0]] == ['Telegram', 'Real-Debrid', 'YouTube', 'Internet Archive', 'Dailymotion'],
      'nova hub: a heading per source in the fixed order (%s)' % [x[1] for x in rows1 if 'a=noop' in x[0]])
more = [x for x in rows1 if 'a=grp' in x[0]]
check(len(more) == 2 and len(rows1) == 5 + 3 + 2 + 2 + 1 + 3, 'nova hub: 2 rows of each source and one "more" row for a longer one')
q = dict(parse_qsl(more[0][0].split('?', 1)[1]))
check(q == {'a': 'grp', 'to': 'hub_search', 'q': 'film', 'x': 'tg', 'k': 'tg', 'was': 'more'}, 'nova hub: the "more" row opens the same search with its group (%s)' % q)
calls = []
P.run_search = lambda q, providers=None, per_timeout=12: calls.append(q) or []
del st.EVENTS[:]
P.hub_results(1, 'film', lambda *a: None, opened='tg', cached=True)
rows2 = [(e[1], plain(e[2].label)) for e in st.EVENTS if e[0] == 'row']
check(not calls and len(rows2) == len(rows1) + 3, 'nova hub: opening a group draws from the kept answers - nothing is searched again')
less = [x for x in rows2 if 'was=less' in x[0]]
check(len(less) == 1 and 'x' not in dict(parse_qsl(less[0][0].split('?', 1)[1])), 'nova hub: the opened group ends with "show fewer"')
P.hub_results(1, 'other', lambda *a: None, opened='tg', cached=True)
check(calls == ['other'], 'nova hub: another search text is never answered from the kept answers')

# 6.7.7: the TMDb titles at the top follow the same rule (3 + "show N more" / "show fewer")
drawn = []
del st.EVENTS[:]
tt = [{'id': i, 'media_type': 'movie'} for i in range(7)]
n = P.draw_titles(1, tt, lambda r: drawn.append(r['id']), P._ctx('hub_search', 'film'), '')
rt = [(e[1], plain(e[2].label)) for e in st.EVENTS if e[0] == 'row']
check(n == 7 and drawn == [0, 1, 2] and len(rt) == 2 and rt[0][1].startswith(P.s('movies_series')) and P.s('more_n') % (P.s('movies_series'), 4) in rt[1][1],
      'nova titles: heading, 3 best, "show 4 more" (%s %s)' % (drawn, rt))
check(dict(parse_qsl(rt[1][0].split('?', 1)[1])) == {'a': 'grp', 'to': 'hub_search', 'q': 'film', 'x': 'titles', 'k': 'titles', 'was': 'more'},
      'nova titles: the "more" row opens the same search with the titles open')
del drawn[:], st.EVENTS[:]
P.draw_titles(1, tt, lambda r: drawn.append(r['id']), P._ctx('search', 'film', m='movie'), 'titles,tg')
rt = [(e[1], plain(e[2].label)) for e in st.EVENTS if e[0] == 'row']
check(drawn == list(range(7)) and P.s('less') % P.s('movies_series') in rt[-1][1] and 'x=tg&' in rt[-1][0], 'nova titles: opened - all, then "show fewer" (other groups stay open)')
del drawn[:], st.EVENTS[:]
check(P.draw_titles(1, [], drawn.append, [], '') == 0 and not st.EVENTS, 'nova titles: none - no heading')
check(P.draw_titles(1, tt[:3], drawn.append, [], '') == 3 and not [e for e in st.EVENTS if 'a=grp' in str(e[1])], 'nova titles: 3 or fewer - no control row')
check("providers.draw_titles(HANDLE, rows" in read(NOVA, 'default.py'), 'nova category search cuts its titles too')

# the press: the list is replaced by the same search and the focus is told where to go
seen = {}
import resources.lib.listfocus as LF  # noqa: E402
LF.update_keep = lambda path, key='', mon=None, wait=10.0: seen.update(path=path, key=key)
P.grp(q)
check(dict(parse_qsl(seen['path'].split('?', 1)[1])) == {'a': 'hub_search', 'q': 'film', 'x': 'tg', 'c': '1'} and seen['key'] == '',
      'nova grp: "more" -> the search again with the group open, from the kept answers; the focus stays in place')
P.grp(dict(parse_qsl(less[0][0].split('?', 1)[1])))
check(seen['key'] == more[0][0] and 'x=&' in seen['path'], 'nova grp: "fewer" -> the focus goes to the group\'s "more" row (same address)')
src_default = read(NOVA, 'default.py')
check("'grp': lambda: providers.grp(p)" in src_default and "p.get('x', ''), p.get('c', '')" in src_default, 'nova router knows grp, and hub_search takes x / c')

# ------------------------------------------------------------------ the Dailymotion Player ID setting (synced, not a secret)
sx = read(NOVA, 'resources', 'settings.xml')
check('<setting id="dm_player_id"' in sx and 'option="hidden"' not in sx.split('id="dm_player_id"')[1].split('/>')[0],
      'settings.xml has dm_player_id, a plain visible text')
check(autosync.syncable({'dm_player_id': 'x1ab2', 'lite': 'true'}) == {'dm_player_id': 'x1ab2'} and not autosync.is_session('dm_player_id'),
      'dm_player_id travels in the account document')
check(dm.player_id(' x1Ab2 ') == 'x1Ab2' and dm.player_id('') == '' and dm.player_id('ab') == '' and dm.player_id('a/b?c') == '' and
      dm.player_id('x' * 17) == '' and dm.player_id('x' * 16) == 'x' * 16 and dm.player_id(None) == '' and dm.player_id(u'אבגד') == '', 'player_id: letters and digits only, 3-16 (same as the web)')
check(P.PROVIDERS[-1][0] == 'dailymotion' and dm.PLAY.startswith('plugin://plugin.video.telescope/?mode=playdm&id='),
      'Kodi plays Dailymotion through TeleScope mode=playdm (own resolver, no ads, no Player ID)')

# ------------------------------------------------------------------ telescope: strings, picker, list
for lang in ('en_gb', 'he_il', 'ru_ru'):
    po = read(TELE, 'resources', 'language', 'resource.language.%s' % lang, 'strings.po')
    for sid in ('30990', '30991'):
        m = re.search(r'msgctxt "#%s"\r?\nmsgid "([^"]*)"\r?\nmsgstr "([^"]*)"' % sid, po)
        text = m and (m.group(1) if lang == 'en_gb' else m.group(2))
        check(bool(text) and text.count('%') == (2 if sid == '30990' else 1) and len(re.findall('msgctxt "#%s"' % sid, po)) == 1,
              'telescope string %s in %s' % (sid, lang))
play = router.split('\ndef play(p):')[1].split('\nclass _StartWatch')[0]
check('srcgroups.view(sources, by, opened, top)' in play and 'else (recommend.kind, srcgroups.TOP)' in play and 'preselect=pre' in play and 'srcgroups.focus_at(' in play,
      'telescope picker: grouped view, the selection kept when a group opens / closes')
check("_x=srcgroups.dump(opened)" in play and play.count('srcgroups.ordered(') == 2,
      'telescope picker: "show hidden" keeps the open groups; the next-link chain walks the grouped order')
check('[COLOR gold]%s[/COLOR]\' % Lf(30976' not in play and 'Lf(30976, hid_n)' in play, 'telescope picker: "show hidden (N)" stays, separate and quieter')
tgs = router.split('\ndef tg_search(p):')[1].split('\ndef ')[0]
check("show_files(files, group={'to': 'tg_search', 'q': q, 'x': p.get('x')})" in tgs and "'grp': grp" in router,
      'telescope file search: grouped list, the "more" rows are routed')

# ------------------------------------------------------------------ listfocus.update_keep against a fake Kodi


class Kodi(object):
    def __init__(self, rows, focus, next_rows, path='plugin://a/?old'):
        self.rows, self.focus, self.next_rows, self.path, self.calls = rows, focus, next_rows, path, []

    def label(self, k):
        if k == 'Container.FolderPath':
            return self.path
        if k == 'Container(50).NumAllItems':
            return str(len(self.rows))
        m = re.match(r'Container\(50\)\.ListItemAbsolute\((\d+)\)\.(FileNameAndPath|Label)$', k)
        if m:
            return self.rows[int(m.group(1))][0 if m.group(2) == 'FileNameAndPath' else 1]
        m = re.match(r'Container\(50\)\.ListItem\.(FileNameAndPath|Label)$', k)
        if m and self.rows:
            return self.rows[self.focus][0 if m.group(1) == 'FileNameAndPath' else 1]
        return ''

    def builtin(self, cmd):
        self.calls.append(cmd)
        if cmd.startswith('Container.Update('):
            self.path = cmd[len('Container.Update('):].rsplit(',', 1)[0]
            self.rows, self.focus = self.next_rows, 0            # Kodi opens the new list at its top
        elif cmd.startswith('SetFocus(50,'):
            self.focus = int(cmd.split(',')[1])


class Mon(object):
    def waitForAbort(self, t):
        return False


def run(kodi, path, key=''):
    xbmc = types.ModuleType('xbmc')
    xbmc.getInfoLabel, xbmc.executebuiltin = kodi.label, kodi.builtin
    xbmc.getCondVisibility = lambda k: k == 'Control.HasFocus(50)'
    xbmc.Monitor = Mon
    gui = types.ModuleType('xbmcgui')
    gui.getCurrentWindowId = lambda: 10025
    gui.Window = lambda _id: types.SimpleNamespace(getFocusId=lambda: 50)
    keep = sys.modules['xbmc'], sys.modules['xbmcgui']
    sys.modules['xbmc'], sys.modules['xbmcgui'] = xbmc, gui
    try:
        import importlib.util
        spec = importlib.util.spec_from_file_location('tele_listfocus', os.path.join(TELE, 'resources', 'lib', 'listfocus.py'))
        F = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(F)
        return F.update_keep(path, key, Mon(), wait=0.5)
    finally:
        sys.modules['xbmc'], sys.modules['xbmcgui'] = keep


closed = [('..', '..'), ('p?1', 'a'), ('p?2', 'b'), ('p?3', 'c'), ('grp?more', 'more'), ('p?9', 'z')]
opened_rows = [('..', '..'), ('p?1', 'a'), ('p?2', 'b'), ('p?3', 'c'), ('p?4', 'd'), ('p?5', 'e'), ('grp?less', 'less'), ('p?9', 'z')]
k = Kodi(closed, 4, opened_rows)
check(run(k, 'plugin://a/?new') is True and k.calls[0] == 'Container.Update(plugin://a/?new)' and k.rows[k.focus][0] == 'p?4',
      'update_keep: a group opened - the list is updated (Back history kept) and the focus is on its first new row')
k = Kodi(opened_rows, 6, closed)
check(run(k, 'plugin://a/?new', 'grp?more') is True and k.rows[k.focus][0] == 'grp?more', 'update_keep: a group closed - the focus is on its "more" row')
k = Kodi(opened_rows, 6, [])
check(run(k, 'plugin://a/?new') is False and not [c for c in k.calls if c.startswith('SetFocus')], 'update_keep: an empty list moves nothing')

# 11.1.x: the link list says which Telegram chats were not read, and why (TeleScope.hub.skipped)
line = P.skipped_line('3 skipped: flood 1, no_access 2')
check('3' in line and '1' in line and '2' in line and '%' not in line, 'skipped line: %r' % line)
check(P.skipped_line('') == '' and P.skipped_line('0 skipped: ') == '' and P.skipped_line('junk') == '', 'no skipped line when nothing skipped')
check(all(k in P.SKIP_WHY for k in ('no_access', 'not_found', 'flood', 'time_budget', 'error')), 'every Budget reason has a name')

print('\n%s (%d failed)' % ('ALL OK' if not bad else 'FAILED', len(bad)))
sys.exit(1 if bad else 0)
