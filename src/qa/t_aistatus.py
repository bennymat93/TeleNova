# -*- coding: utf-8 -*-
"""6.7.3: AI subtitles on Kodi - ONE status and ONE row.
aistatus.py (pure): the JSON status of NovaTV.AISubs, its he/en/ru text, the server's stage words, the single AI row
of the BN subtitle window (mark, live status, preselect, retry after a failure), "AI for this show" memory.
subsmenu.py / livesubs.py are loaded with fake Kodi modules; service.py is checked on its source.
No Kodi, no network. Run: python t_aistatus.py"""
import importlib.util
import io
import json
import os
import shutil
import sys
import tempfile
import types

sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8', errors='replace')
HERE = os.path.dirname(os.path.abspath(__file__))
NOVA = os.path.join(HERE, '..', 'plugin.video.nova')
LIB = os.path.join(NOVA, 'resources', 'lib')
bad = []


def check(cond, what):
    print(('ok   ' if cond else 'FAIL ') + what)
    if not cond:
        bad.append(what)


# ------------------------------------------------------------------ fakes: Kodi modules and the add-on package
UI = {'lang': 'he'}
PROPS = {}


class Win(object):
    def __init__(self, *_):
        pass

    def getProperty(self, k):
        return PROPS.get(k, '')

    def setProperty(self, k, v):
        PROPS[k] = v

    def clearProperty(self, k):
        PROPS.pop(k, None)


xbmc = types.ModuleType('xbmc')
xbmc.executeJSONRPC = lambda q: '{}'
xbmc.getInfoLabel = lambda k: ''
xbmc.executebuiltin = lambda c: None
xbmc.sleep = lambda ms: None
xbmcgui = types.ModuleType('xbmcgui')
xbmcgui.Window = Win
sys.modules['xbmc'], sys.modules['xbmcgui'] = xbmc, xbmcgui
TMP = tempfile.mkdtemp()
pkg = types.ModuleType('fakelib')
pkg.__path__ = [LIB]
sys.modules['fakelib'] = pkg
common = types.ModuleType('fakelib.common')
common.ui_lang = lambda: UI['lang']
common.PROFILE = TMP
common.ADDON = None
common.log = lambda *a, **k: None
sys.modules['fakelib.common'] = common


def load(name):
    spec = importlib.util.spec_from_file_location('fakelib.' + name, os.path.join(LIB, name + '.py'))
    m = importlib.util.module_from_spec(spec)
    sys.modules['fakelib.' + name] = m
    spec.loader.exec_module(m)
    setattr(pkg, name, m)
    return m


A = load('aistatus')
SM = load('subsmenu')
LS = load('livesubs')

# ------------------------------------------------------------------ the status
check(A.parse('') is None and A.parse(None) is None and A.pack('idle') == '' and A.pack('done') == '', 'nothing running = an empty property')
p = A.parse(A.pack('translating', pct=37.9, provider='claude-haiku-4-5', ready_min=12, stage='translate 00:12:30'))
check(p == {'phase': 'translating', 'pct': 37, 'provider': 'claude-haiku-4-5', 'ready_min': 12, 'stage': 'translate 00:12:30',
            'err': '', 'mode': 'ai', 'bg': False}, 'JSON {phase, pct, provider, ready_min, stage, err}: %r' % p)
check(set(json.loads(A.pack('failed', err='x'))) >= {'phase', 'pct', 'provider', 'ready_min', 'err'}, 'the property is JSON')
check(A.parse(A.pack('translating', pct='abc', ready_min=None))['pct'] == 0 and A.parse(A.pack('translating', pct=250))['pct'] == 100,
      'a broken percent never breaks the status')
check(A.parse('{"phase": "nonsense"}') is None and A.parse('{broken') is None, 'unknown / broken JSON = nothing running')
old = A.parse(u'כתוביות AI 40%')
check(old['phase'] == 'translating' and A.text(old, 'he') == u'כתוביות AI 40%', 'plain text of an older service still reads')

for lang, want in (('he', u'מתרגם לעברית 00:12:30 · Claude · 37% · 12 דק׳ מוכנות'),
                   ('en', u'translating to Hebrew 00:12:30 · Claude · 37% · 12 min ready'),
                   ('ru', u'перевожу на иврит 00:12:30 · Claude · 37% · готово 12 мин')):
    check(A.text(p, lang) == want, 'status line %s: %s' % (lang, A.text(p, lang)))
stages = ('queued', 'probe', 'source', 'captions', 'cache', 'transcribe 00:01:00', 'translate 00:01:00', 'ahead 00:20:00',
          'paused', 'stopped', 'done')
for st in stages:
    texts = [A.stage_text(st, l) for l in ('he', 'en', 'ru')]
    check(all(texts) and len(set(texts)) == 3, 'server stage "%s" has he/en/ru text' % st)
check(A.stage_text('something new 12', 'he') == '' and A.text(A.parse(A.pack('translating', stage='zzz', pct=5)), 'en')
      == 'translating to Hebrew · 5%', 'an unknown stage word is never shown raw')
check(all(len(v) == 3 and all(v) for v in A.TEXT.values()), 'every text exists in he / en / ru')
check(A.text(A.parse(A.pack('finding')), 'en') == u'Contacting the AI server…', 'finding')
check(A.text(A.parse(A.pack('waiting', pct=20)), 'en').startswith('The AI server does not answer'), 'waiting')
f = A.parse(A.pack('failed', err='quota exceeded for model'))
check(A.text(f, 'en') == 'failed: quota exceeded for model' and A.text(f, 'en', retry=True).endswith(u'· press to retry')
      and A.text(f, 'he', retry=True) == u'נכשל: quota exceeded for model · לחץ לנסות שוב', 'failure shows the real reason + retry')
check(A.text(A.parse(A.pack('failed')), 'ru') == u'ошибка: причина неизвестна', 'a failure without a reason still says something')
e = A.clean_err('Traceback...\n  File x\nHTTPError: 403 for https://host/v1/x?key=SECRET123&a=1 api_key: sk-ant-abcdefghijk')
check('SECRET123' not in e and 'sk-ant-abcdefghijk' not in e and 'HTTPError' in e and len(e) <= 140, 'error text: last line, no key, no query: %s' % e)

sv = A.from_server({'state': 'running', 'stage': 'transcribe 00:03:10', 'progress': 12, 'ready_until': 185.0, 'engine': 'gemini'})
check(sv == {'phase': 'translating', 'pct': 12, 'provider': 'gemini', 'ready_min': 3, 'stage': 'transcribe 00:03:10', 'err': '', 'mode': 'ai'},
      'server info -> status: %r' % sv)
check(A.parse(A.pack(**sv))['ready_min'] == 3, 'server info packs')
se = A.from_server({'state': 'error', 'error': 'ffmpeg: 403 Forbidden', 'progress': 4})
check(se['phase'] == 'failed' and se['err'] == 'ffmpeg: 403 Forbidden', 'server error -> failed with its text')
check(A.from_server({'state': 'done', 'ready_until': 1e9})['ready_min'] == 0, '"all of it is ready" is not a minute count')

# ------------------------------------------------------------------ the single AI row
T_HE = {'index': 0, 'language': 'heb', 'name': 'Hebrew', 'current': True}
T_EN = {'index': 1, 'language': 'eng', 'name': 'English', 'current': False}
AI0 = {'index': 2, 'language': 'heb', 'name': 'BN AI (External)', 'current': False}
AI1 = {'index': 3, 'language': 'heb', 'name': 'BN AI (External)', 'current': False}
W = {'none': 'NONE', 'off': 'OFF', 'on': 'ON', 'search': 'SEARCH', 'delay': 'DELAY'}


def lab(t, enabled):
    return ('* ' if t['current'] and enabled else '') + t['name']


def build(ts, enabled, st, saved=False, ai_index=None):
    return A.build(ts, enabled, A.parse(st) if isinstance(st, str) else st, saved, 'en', lab, W, ai_index)


rows, acts, pre, ai_at = build([T_HE, T_EN], True, '')
check([a[0] for a in acts] == ['track', 'track', 'ai', 'toggle', 'search', 'delay'], 'idle: tracks, ONE AI row, off, search, sync')
check(pre == 0 and rows[0] == '* Hebrew' and 'Make Hebrew AI subtitles' in rows[ai_at] and u'●' not in rows[ai_at],
      'idle: the showing track is marked and preselected')

rows, acts, pre, ai_at = build([T_HE, T_EN], True, A.pack('finding'))
check(pre == ai_at and u'●' in rows[ai_at] and 'Contacting' in rows[ai_at], 'pressed: the mark and the focus are on the AI row at once')
check(rows[0] == 'Hebrew', 'pressed: the old track loses its mark (it keeps showing until the first lines)')
check(acts[ai_at] == ('noop', None) and sum(1 for a in acts if a[0] in ('ai', 'noop')) == 1, 'busy: no second "in progress" row, no second start')

busy = A.pack('translating', pct=40, provider='gemini', stage='translate 00:10:00', ready_min=10)
both = [T_HE, T_EN, dict(AI0), dict(AI1, current=True)]
both[0] = dict(T_HE, current=False)
rows, acts, pre, ai_at = build(both, True, busy, ai_index=3)
check(len(rows) == 6 and [a for a in acts if a[0] == 'track'] == [('track', 0), ('track', 1)],
      'the AI tracks (two for a moment) are folded into the one AI row')
check(pre == ai_at and '40%' in rows[ai_at] and 'Gemini' in rows[ai_at] and '10 min ready' in rows[ai_at] and acts[ai_at] == ('noop', None),
      'busy with the AI track showing: live status on the marked row')
rows, acts, pre, ai_at = build([T_HE, T_EN, AI0, AI1], True, busy, ai_index=2)
check(acts[ai_at] == ('track', 2) and pre == ai_at, 'busy, another track showing: a press shows the track the service loaded last')

rows, acts, pre, ai_at = build([dict(T_HE, current=False), dict(AI0, current=True)], True, '')
check(pre == ai_at and u'●' in rows[ai_at] and 'showing now' in rows[ai_at], 'done: the AI row is marked and preselected')
rows, acts, pre, ai_at = build([T_HE, AI0], True, '')
check(pre == 0 and acts[ai_at] == ('track', 2) and 'ready' in rows[ai_at], 'AI made, another track showing: a press switches to it')
rows, acts, pre, ai_at = build([dict(T_HE, current=False), dict(AI0, current=True)], False, '')
check(u'●' not in rows[ai_at] and acts[ai_at] == ('track', 2) and ('toggle', None) in acts, 'subtitles off: nothing is marked')
rows, acts, pre, ai_at = build([T_HE], True, '', saved=True)
check(acts[ai_at] == ('load', None), 'a saved AI file of this video: a press loads it')

bg = A.pack('translating', pct=30, stage='translate 00:05:00', bg=True)
rows, acts, pre, ai_at = build([T_HE, T_EN], True, bg)
check(pre == 0 and rows[0] == '* Hebrew' and u'●' not in rows[ai_at] and '30%' in rows[ai_at] and acts[ai_at] == ('noop', None),
      'AI made in the background: the status shows, the mark stays on the subtitle that really shows')
rows, acts, pre, ai_at = build([T_HE, T_EN], True, bg, saved=True)
check(acts[ai_at] == ('load', None), 'background AI with a first part ready: a press loads it')

fail = A.pack('failed', err='The AI server is unreachable')
rows, acts, pre, ai_at = build([T_HE, T_EN], True, fail)
check(acts[ai_at] == ('ai', None) and 'failed: The AI server is unreachable' in rows[ai_at] and 'press to retry' in rows[ai_at],
      'failed: the row says why and a press tries again')
check(pre == ai_at and rows[0] == '* Hebrew', 'failed: the focus is on the retry, the mark is back on the previous track')
rows, acts, pre, ai_at = build([], False, '')
check([a[0] for a in acts] == ['noop', 'ai', 'search'] and pre == 0, 'no tracks at all')

# ------------------------------------------------------------------ 6.7.5: machine translation ("BN auto") is the same one row
MT0 = {'index': 2, 'language': 'heb', 'name': 'BN auto (External)', 'current': False}
MT1 = {'index': 3, 'language': 'heb', 'name': 'BN auto (External)', 'current': True}
check(A.is_ai_track(MT0) and A.is_mt_track(MT0) and A.is_ai_track(AI0) and not A.is_mt_track(AI0) and not A.is_ai_track(T_EN),
      'the service\'s own track in both modes: "BN AI" and "BN auto"')
mt_busy = A.pack('translating', pct=20, stage='translate 00:04:00', mode='mt')
rows, acts, pre, ai_at = build([T_EN, MT0, MT1], True, mt_busy, ai_index=3)
check([a for a in acts if a[0] == 'track'] == [('track', 1)] and len(rows) == 5,
      'mode mt, two "BN auto" tracks: folded into the one row, none listed as an ordinary track')
check(pre == ai_at and u'●' in rows[ai_at] and acts[ai_at] == ('noop', None) and '20%' in rows[ai_at],
      'mode mt running with its track on screen: the mark is on the row, nothing to load')
rows, acts, pre, ai_at = build([T_EN, MT0, MT1], True, '', saved=True, ai_index=3)
check(len(rows) == 5 and pre == ai_at and 'Automatic translation' in rows[ai_at] and 'showing now' in rows[ai_at]
      and 'Turn on the AI subtitles' not in rows[ai_at], 'mode mt finished: one marked row, no "turn on the AI subtitles" offer')
check(all('BN auto' not in r for i, r in enumerate(rows) if i != ai_at), 'no "BN auto" row a press on which would count as leaving AI')
check(SM.label(dict(MT1), True).count('AI') == 1 and 'AI' in SM.label(dict(AI0, current=True), True), 'subsmenu.label knows both names')

# ------------------------------------------------------------------ 6.7.5: parts that waited in the menu
D = os.path.join('prof', 'ai', 'job1')
F = 'BN AI.he.srt'
p0, p1 = os.path.join(D, '0', F), os.path.join(D, '1', F)
check(A.slot_path(D, F, '') == p0 and A.slot_path(D, F, p0) == p1 and A.slot_path(D, F, p1) == p0,
      'the next part is written to the folder Kodi did not load last')
check(A.slot_path(D, F, p0.upper() if os.name == 'nt' else p0) == p1 and A.slot_path(D, F, os.path.join('other', '0', F)) == p0,
      'same file in another spelling counts; a file of another job does not')
loaded = ''
loaded = A.slot_path(D, F, loaded)                      # part 1 is loaded (folder 0)
waits = [A.slot_path(D, F, loaded) for _ in range(3)]   # three parts wait in the menu
check(loaded == p0 and waits == [p1, p1, p1], 'waiting parts overwrite one waiting file: the folder never flips onto the showing one')
check(A.is_pending(p1, p0) and not A.is_pending(p1, p1) and not A.is_pending('', p0) and A.is_pending(p0, ''),
      'pending = the newest file is not the one Kodi holds')
rows, acts, pre, ai_at = build([T_HE, AI0], True, '', saved=True, ai_index=2)
check(acts[ai_at] == ('track', 2), 'the newest part is loaded: the row switches to its track')
rows, acts, pre, ai_at = A.build([T_HE, AI0], True, None, True, 'en', lab, W, 2, True)
check(acts[ai_at] == ('load', None) and 'ready' in rows[ai_at] and pre == 0,
      'the job ended while its parts waited: the row loads the complete file, not the old partial track')
rows, acts, pre, ai_at = A.build([T_HE, AI0], True, A.parse(busy), True, 'en', lab, W, 2, True)
check(acts[ai_at] == ('load', None), 'job running, parts waited: a press loads the newest file at once')
rows, acts, pre, ai_at = A.build([dict(T_HE, current=False), dict(AI0, current=True)], True, None, True, 'en', lab, W, 2, True)
check(acts[ai_at] == ('load', None) and pre == ai_at and u'●' in rows[ai_at],
      'an old part on screen (picked in Kodi\'s own list) while a newer file waits: a press loads it')

# ------------------------------------------------------------------ 6.7.5: a failure never overrides the viewer's newer choice
check(A.may_restore(True, False, 2, 2, True), 'AI track still on screen: the previous subtitle comes back')
check(A.may_restore(True, False, 3, 2, True, 'BN AI (External)'), 'the other AI entry (same name) on screen: also restored')
check(not A.may_restore(True, False, 1, 2, True, 'English'), 'the viewer picked subtitle B meanwhile: B stays')
check(not A.may_restore(True, True, 2, 2, True), 'the viewer left AI (AIForgot): nothing is touched')
check(not A.may_restore(True, False, 2, 2, False), 'subtitles switched off meanwhile: they stay off')
check(not A.may_restore(False, False, 2, 2, True) and not A.may_restore(True, False, None, None, True),
      'nothing was switched / nothing shows: nothing to restore')

# ------------------------------------------------------------------ subsmenu.py with fake Kodi
PROPS.clear()
UI['lang'] = 'he'
PROPS['NovaTV.AISubs'] = busy
PROPS['NovaTV.AITrack'] = '3'
rows, acts, pre, ai_at, saved = SM._rows([T_HE, T_EN, AI0, dict(AI1, current=True)], True, Win())
check(len(rows) == 6 and pre == ai_at and u'מתרגם לעברית' in rows[ai_at] and saved == '', 'subsmenu: one AI row with the Hebrew status')
sig1 = SM._sig(rows, acts, ai_at)
PROPS['NovaTV.AISubs'] = A.pack('translating', pct=55, provider='gemini', stage='translate 00:14:00', ready_min=14)
rows2, acts2, _, ai2, _ = SM._rows([T_HE, T_EN, AI0, dict(AI1, current=True)], True, Win())
check(SM._sig(rows2, acts2, ai2) == sig1 and rows2[ai2] != rows[ai_at], 'a new percent is not a different list (same actions, same other rows)')
# 6.7.4: Kodi's select dialog copies the rows - the live status reaches the screen by a throttled redraw
check(not A.redraw_due(False, True, 1.0) and A.redraw_due(False, True, 5.0) and not A.redraw_due(False, False, 60),
      'only the status changed: the list is drawn again at most once per 5 s, never when nothing changed')
check(A.redraw_due(True, False, 0.0), 'rows / actions changed: drawn again at once')
PROPS['NovaTV.AISubs'] = fail
rows3, acts3, _, ai3, _ = SM._rows([T_HE, T_EN, AI0, dict(AI1, current=True)], True, Win())
check(SM._sig(rows3, acts3, ai3) != sig1, 'a failure redraws the list')
for lang in ('he', 'en', 'ru'):
    UI['lang'] = lang
    PROPS['NovaTV.AISubs'] = fail
    r, a, pr, at, _ = SM._rows([T_HE], True, Win())
    check(a[at] == ('ai', None) and pr == at, 'subsmenu %s: failed row = retry, focused' % lang)
PROPS.clear()
UI['lang'] = 'en'
newest = os.path.join(TMP, 'ai', 'j', '1', 'BN AI.he.srt')
os.makedirs(os.path.dirname(newest))
io.open(newest, 'w', encoding='utf-8').write(u'1\n00:00:01,000 --> 00:00:02,000\nx\n')
PROPS['NovaTV.AISrt'] = newest
PROPS['NovaTV.AILoaded'] = os.path.join(TMP, 'ai', 'j', '0', 'BN AI.he.srt')
PROPS['NovaTV.AITrack'] = '2'
r, a, pr, at, sv_ = SM._rows([T_HE, AI0], True, Win())
check(a[at] == ('load', None) and sv_ == newest, 'subsmenu: the newest file was never loaded -> the AI row loads it')
PROPS['NovaTV.AILoaded'] = newest
r, a, pr, at, sv_ = SM._rows([T_HE, AI0], True, Win())
check(a[at] == ('track', 2), 'subsmenu: Kodi holds the newest file -> the AI row switches to its track')
check(all(len(v) == 3 and all(v) for v in SM.S.values()), 'subsmenu texts in he / en / ru')
src = io.open(os.path.join(LIB, 'subsmenu.py'), encoding='utf-8').read()
check("'ai_busy'" not in src.split('def show')[1] and "s('ai_make')" not in src, 'the separate "in progress" and "make" rows are gone')
check('aistatus.human_choice(home, now_file, AI_SHOWS' in src, 'picking a human subtitle / off forgets "AI for this show"')
check('.setLabel(' not in src and 'aistatus.redraw_due(' in src, 'no in-place setLabel (it never reached the open dialog)')


# 6.7.4: show() end to end with a fake player / dialog: what a press leaves behind for the service
class FakePlayer(object):
    def __init__(self):
        self.calls = []

    def isPlayingVideo(self):
        return True

    def getPlayingFile(self):
        return 'http://x/ep1.mkv'

    def setSubtitleStream(self, i):
        self.calls.append(('stream', i))

    def showSubtitles(self, on):
        self.calls.append(('show', on))

    def setSubtitles(self, path):
        self.calls.append(('file', path))


class FakeItem(object):
    def __init__(self, label=''):
        self.label = label

    def getLabel(self):
        return self.label

    def setLabel(self, label):
        self.label = label


def run_show(ts, enabled, presses):
    """presses = the rows the viewer picks, by action kind ('ai_row' = the AI row); then Back"""
    pl = FakePlayer()
    pm_fake = types.ModuleType('fakelib.player_menus')
    pm_fake._pl = lambda: pl
    sys.modules['fakelib.player_menus'] = pm_fake
    todo = list(presses)

    class Dlg(object):
        def select(self, title, items, preselect=0):
            if not todo:
                return -1
            want = todo.pop(0)
            rows, acts, _pre, at, _saved = SM._rows(ts, enabled, Win())
            if want == 'ai_row':
                return at
            return next(i for i, a in enumerate(acts) if a == want)

        def notification(self, *a, **k):
            pass
    xbmcgui.Dialog = Dlg
    xbmcgui.ListItem = FakeItem
    SM.tracks = lambda: (ts, enabled)
    SM._show_title = lambda: 'Fauda'
    SM.show()
    return pl


FILE = 'http://x/ep1.mkv'
shows = SM.AI_SHOWS
PROPS.clear()
PROPS['NovaTV.AISubs'] = A.pack('translating', pct=30, bg=True)
PROPS['NovaTV.AITrack'] = '3'
A.remember(shows, 'Fauda')
pl = run_show([dict(T_HE, current=True), T_EN, AI1], True, [('track', 1)])
check(PROPS.get('NovaTV.AIForgot') == FILE and 'NovaTV.AIPick' not in PROPS and not A.remembered(shows, 'Fauda'),
      'a human track: the show is forgotten and the service is told the viewer left AI')
check(A.keeps_choice(True, False, True, PROPS.get('NovaTV.AIForgot') == FILE, PROPS.get('NovaTV.AIPick') == FILE),
      'a pressed (forced) AI job does not take the screen back after that choice')
pl = run_show([dict(T_HE, current=True), T_EN, AI1], True, ['ai_row'])
check(('stream', 3) in pl.calls and PROPS.get('NovaTV.AIPick') == FILE and 'NovaTV.AIForgot' not in PROPS,
      'the AI row during a background job: the track is shown and the service is told to go on loading parts')
check(not A.keeps_choice(False, False, PROPS.get('NovaTV.SubsChosen') == FILE, False, PROPS.get('NovaTV.AIPick') == FILE),
      'background job + AI row pressed: new parts are loaded (the subtitles do not freeze at the first part)')
PROPS.pop('NovaTV.AIPick')
pl = run_show([T_HE, T_EN, dict(AI1, current=True)], True, ['ai_row'])
check(PROPS.get('NovaTV.AIPick') == FILE and not pl.calls, 'the AI row while AI already shows (nothing to switch): still "I want AI"')
pl = run_show([T_HE, T_EN, dict(AI1, current=True)], True, [('toggle', None)])
check(PROPS.get('NovaTV.AIForgot') == FILE and 'NovaTV.AIPick' not in PROPS and ('show', False) in pl.calls,
      'subtitles off: the parts of a running job no longer switch them on again')
PROPS.clear()
pl = run_show([T_HE, T_EN], False, [('toggle', None)])
check('NovaTV.AIForgot' not in PROPS and PROPS.get('NovaTV.SubsChosen') == FILE, 'subtitles on: nothing is forgotten')
PROPS.clear()
PROPS['NovaTV.AISrt'] = newest
PROPS['NovaTV.AILoaded'] = os.path.join(TMP, 'ai', 'j', '0', 'BN AI.he.srt')
PROPS['NovaTV.AITrack'] = '3'
pl = run_show([dict(T_HE, current=True), T_EN, AI1], True, ['ai_row'])
check(('file', newest) in pl.calls and ('stream', 3) not in pl.calls and PROPS.get('NovaTV.AILoaded') == newest
      and PROPS.get('NovaTV.AIPick') == FILE, 'AI row after parts waited: the complete file is loaded and the service is told which one')
PROPS.clear()

# ------------------------------------------------------------------ 6.7.5: the player's own Subtitles menu (player_menus.py)
for dep in ('playerctl', 'substore', 'subfix', 'syncmath'):
    stub = types.ModuleType('fakelib.' + dep)
    sys.modules['fakelib.' + dep] = stub
    setattr(pkg, dep, stub)
RPC = []
sys.modules['fakelib.playerctl'].rpc = lambda m, **kw: RPC.append((m, kw)) or {}
sys.modules['fakelib.substore'].entries = lambda folder, base: []
sys.modules.pop('fakelib.player_menus', None)
xbmc.Player = FakePlayer
xbmc.LOGWARNING = 2
xbmcgui.NOTIFICATION_INFO = 0
xbmc.getInfoLabel = lambda k: 'Fauda' if k == 'VideoPlayer.TVShowTitle' else ''
PM = load('player_menus')
PM.subs_folder = lambda: TMP
PM.video_info = lambda: {'base': 'x'}


def pm_pick(stream):
    """the viewer opens 'pick' and chooses an embedded track, then Back"""
    PM._tracks = lambda: (1, [T_HE, T_EN, AI1], 3, True)
    todo = [stream, -1]
    PM._sel = lambda title, rows, pre=0: (lambda w: w if w < 0 else w + 1)(todo.pop(0))     # row 0 is the heading
    PM.picker()


PROPS.clear()
PROPS['NovaTV.AIPick'] = FILE
PROPS['NovaTV.AITrack'] = '3'
A.remember(shows, 'Fauda')
pm_pick(1)
left = PROPS.get('NovaTV.AIForgot') == FILE
check(left and 'NovaTV.AIPick' not in PROPS and PROPS.get('NovaTV.SubsChosen') == FILE and not A.remembered(shows, 'Fauda'),
      'player menu, a track picked during an AI job: "left AI" is set and the show is forgotten (as in the BN window)')
check(A.keeps_choice(True, False, True, left, False), 'a pressed / remembered (forced) job no longer takes that choice over')
PROPS.clear()
PROPS['NovaTV.AIPick'] = FILE
PROPS['NovaTV.AITrack'] = '3'
A.remember(shows, 'Fauda')
pm_pick(2)
check('NovaTV.AIForgot' not in PROPS and PROPS.get('NovaTV.AIPick') == FILE and A.remembered(shows, 'Fauda'),
      'player menu, the AI track itself picked: AI goes on, nothing is forgotten')
PROPS.clear()
PROPS['NovaTV.AIPick'] = FILE
PROPS['NovaTV.AISrt'] = newest
check(PM.load(os.path.join(TMP, 'human.he.srt')) and PROPS.get('NovaTV.AIForgot') == FILE and 'NovaTV.AIPick' not in PROPS
      and not A.remembered(shows, 'Fauda'), 'player menu, a subtitle file loaded during an AI job: kept, not replaced by the next part')
PROPS.pop('NovaTV.AIForgot')
PROPS['NovaTV.AIPick'] = FILE
check(PM.load(newest) and 'NovaTV.AIForgot' not in PROPS and PROPS.get('NovaTV.AIPick') == FILE and PROPS.get('NovaTV.AILoaded') == newest,
      'player menu, the job\'s own file loaded: not "leaving AI", and the service knows which file Kodi holds')
check(PM.load(os.path.join(TMP, 'stored ai.srt'), ai=True) and 'NovaTV.AIForgot' not in PROPS, 'a stored AI file is not a human choice')
PROPS.clear()
xbmc.getInfoLabel = lambda k: ''

# ------------------------------------------------------------------ 6.7.4: the service's decisions
calls = []
check(A.auto_stays_forced(True, lambda: True) and not A.auto_stays_forced(True, lambda: False),
      'remembered show: AI by itself only while the subtitle server answers')
check(not A.auto_stays_forced(False, lambda: calls.append(1) or True) and not calls,
      'remembered show on a video AI cannot read: the normal order, the server is not even asked')
check(not A.auto_stays_forced(True, lambda: 1 / 0), 'a failing server check = the normal order, never an error')
check(not A.keeps_choice(True, False, True, False, False) and A.keeps_choice(False, False, True, False, False)
      and A.keeps_choice(False, True, False, False, False) and not A.keeps_choice(False, False, False, False, False),
      'who keeps the screen: a hand-picked subtitle / Hebrew from elsewhere (automatic job), AI for a press')
check(not A.keeps_choice(False, True, True, True, True), 'a press on the AI row is the last word over everything else')
check(A.may_remember(True, False, 'ai', False, False, 'Fauda'), 'a press on an episode remembers the show')
check(not A.may_remember(True, False, 'ai', True, False, 'Fauda'), 'remembered once per video, not on every part')
check(not A.may_remember(True, False, 'ai', False, True, 'Fauda'), 'a show the viewer just forgot is not remembered again by the next part')
check(not A.may_remember(True, True, 'ai', False, False, 'Fauda') and not A.may_remember(False, False, 'ai', False, False, 'Fauda')
      and not A.may_remember(True, False, 'mt', False, False, 'Fauda') and not A.may_remember(True, False, 'ai', False, False, ''),
      'never for a remembered start, the automatic flow, machine translation or a film')
for lang in ('he', 'en', 'ru'):
    kind, line = A.menu_row(A.parse(fail), lang)
    check(kind == 'failed' and A.tx('busy', lang) not in line and A.tx('retry', lang) in line,
          'player menu %s: a failed job is not "in progress" - reason + retry' % lang)
    kind, line = A.menu_row(A.parse(busy), lang)
    check(kind == 'busy' and line.startswith(A.tx('busy', lang) + ': '), 'player menu %s: "in progress" in the UI language' % lang)
check(A.menu_row(None, 'he') is None and A.menu_row(A.parse(''), 'en') is None, 'player menu: nothing running = no row')

# ------------------------------------------------------------------ "AI for this show"
path = os.path.join(TMP, 'sub', 'ai_shows.json')
check(not A.remembered(path, 'Fauda') and A.remember(path, '  Fauda ', now=100), 'remember a show')
check(A.remembered(path, 'fauda') and A.remembered(path, 'FAUDA  ') and not A.remembered(path, 'Tehran'), 'the same show in any spelling of case / spaces')
check(not A.remember(path, '') and not A.remembered(path, ''), 'a film (no show title) is never remembered')
check(A.forget(path, 'Fauda') and not A.remembered(path, 'Fauda') and not A.forget(path, 'Fauda'), 'forget')
for i in range(A.KEEP + 20):
    A.remember(path, 'show %d' % i, now=1000 + i)
data = json.load(io.open(path, encoding='utf-8'))
check(len(data) == A.KEEP and 'show 0' not in data and 'show %d' % (A.KEEP + 19) in data, 'at most %d shows, the oldest go' % A.KEEP)
io.open(path, 'w', encoding='utf-8').write(u'{broken')
check(not A.remembered(path, 'x') and A.remember(path, 'x') and A.remembered(path, 'x'), 'a broken file is replaced, never an error')

# ------------------------------------------------------------------ livesubs.py: real steps, real reasons
for lang in ('he', 'en', 'ru'):
    UI['lang'] = lang
    s1, s2 = LS.start_text(0), LS.start_text(1)
    check(s1[0] < s2[0] <= LS.start_text(2)[0] and s1[1] != s2[1] and '1' in s1[1] and '2' in s2[1], 'livesubs %s: two real steps' % lang)
UI['lang'] = 'en'
check(LS.start_text(None) == LS.start_text(0) and LS.start_text('x') == LS.start_text(0), 'a missing segment count = step 1')
check(LS.why_text('server', 'ffmpeg: Server returned 403 Forbidden') == 'The server said: ffmpeg: Server returned 403 Forbidden', 'server error shown as it is')
check(LS.why_text('server', 'a\nb\nlast line') == 'The server said: last line', 'only the last line of a long error')
check('45 seconds' in LS.why_text('timeout', 45.4) and LS.why_text('noanswer') == LS.S['why_noanswer'][1], 'timeout and silence have their own text')
check(LS.why_text('server', '') == LS.S['failed'][1] and LS.why_text('refused', 'ConnectionError').endswith('ConnectionError'), 'no reason -> the general text')
check(all(len(v) == 3 and all(v) for v in LS.S.values()), 'livesubs texts in he / en / ru')
lsrc = io.open(os.path.join(LIB, 'livesubs.py'), encoding='utf-8').read()
check('i * 4' not in lsrc and "why_text('server', st['error'])" in lsrc, 'no fake percent; the status error reaches the viewer')

# ------------------------------------------------------------------ service.py (source)
svc = io.open(os.path.join(NOVA, 'service.py'), encoding='utf-8').read()
check("' %dm'" not in svc and "name = 'BN AI' if job.get('mode') != 'mt' else 'BN auto'" in svc, 'one track name "BN AI" - no "BN AI 12m" per part')
check("str(slot % 2)" not in svc and "aistatus.slot_path(ai_dir, name + '.he.srt', WIN.getProperty('NovaTV.AILoaded'))" in svc
      and "WIN.setProperty('NovaTV.AILoaded', srt_path)" in svc,
      'the next part goes to the folder Kodi did not load last (no per-flow counter that also counts waiting parts)')
check("clearProperty('NovaTV.AILoaded')" in svc.split('    def begin(self, path):')[1][:900], 'a new video forgets which AI file Kodi held')
check('aistatus.may_restore(' in svc.split('    def restore(self, prev):')[1].split('    def ')[0],
      'a failure restores the previous subtitle only while the AI track is still on screen')
check('ai_status(**info)' in svc and "ai_status('finding'" in svc and "ai_status('waiting'" in svc, 'the service writes the JSON status')
check("st.get('stage', ''))," not in svc, 'the raw English stage is not toasted any more')
check(svc.count('self.restore(prev)') == 2 and 'def restore(self, prev)' in svc, 'the previous track comes back on hard failures only')
check("self.fail(T('ai_empty')" in svc and "self.fail(T('ai_noserver')" in svc and 'self.fail(reason' in svc, 'every hard failure keeps its reason for the menu')
run_src = svc.split('    def _run(self):')[1].split('\n_SERVER = ')[0]
check(run_src.count('self.fail(') == 8 and run_src.count('toast=not self.auto') == 7 and "self.fail(T('ai_nolive'))" in run_src,
      'a remembered show fails quietly: no toast on any failure (the live-TV one is for a press only)')
check('aistatus.auto_stays_forced(ai_possible, lambda: _server_up(base))' in run_src
      and run_src.index('aistatus.auto_stays_forced(') < run_src.index('if not self.forced:'),
      'remembered show + server off: decided before the normal order, which then runs')
check("T('ai_forced') if self.forced and not self.auto else T('ai_start')" in run_src, 'no "by your request" toast when nobody pressed')
check('aistatus.may_remember(self.forced, self.auto' in run_src and 'remembered = True' in run_src, '"AI for this show" is written once and not after a forget')
check(run_src.count('kept()') == 4 and "NovaTV.SubsChosen') == self.file)):" not in run_src, 'one rule (aistatus.keeps_choice) decides whether a part is loaded')
check("clearProperty('NovaTV.AIForgot')" in svc.split('    def begin(self, path):')[1][:900] and
      "clearProperty('NovaTV.AIPick')" in svc.split('    def begin(self, path):')[1][:900], 'a new video starts without the old "left AI" / "pressed AI" marks')
check('aistatus.remember(AI_SHOWS' in svc and 'aistatus.remembered(AI_SHOWS' in svc and 'self.start_flow(forced=again, auto=again)' in svc,
      '"AI for this show" is remembered and used at the next episode')
pm = io.open(os.path.join(LIB, 'player_menus.py'), encoding='utf-8').read()
check("aistatus.menu_row(aistatus.parse(WIN.getProperty('NovaTV.AISubs'))" in pm and u'בהכנה' not in pm.split('def subtitles')[1].split('def next_episode')[0],
      'the player menu shows the readable line, not JSON, and no fixed "in progress" prefix')
check("if k in ('ai', 'failed'):" in pm, 'player menu: a press on the failed row tries again')

shutil.rmtree(TMP, ignore_errors=True)
print('\n%s (%d failed)' % ('ALL OK' if not bad else 'FAILED', len(bad)))
sys.exit(1 if bad else 0)
