# -*- coding: utf-8 -*-
"""11.13.0 (QA round 17): the Kodi side - fake Kodi modules, a temporary profile, no network.
  1. aictx (nova + telescope copies) learns names the way web/aictx.js 6.7.1 does: the same cases give the same
     glossary in Python and in node ("Exactly." / "Great!" are never names; a cast name or a word seen capitalised
     mid-line is);
  2. telescope dmresolve: no answer at all is 'net' (was 'no_stream'); every reason has a sentence in he / en / ru;
     router.playdm notifies that sentence, never the bare code ('master_403');
  3. nova player_menus: a failed subtitle download in "search online" is a notification, not a script error; Back
     in the subtitle filter keeps the filter that was chosen;
  4. nova cloudsync: the automatic sync can be switched OFF while Telegram is not logged in;
  5. nova livesubs: starting the same live-subtitle mode again stops the old session on the PC server.
Parts 3-5 run in a second process (nova and telescope both name their package resources.lib).
Run: python src/qa/t_kodi_1113.py"""
import io
import json
import os
import socket
import subprocess
import sys
import tempfile
import types

sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8', errors='replace')
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, '..', '..'))
NOVA = os.path.join(ROOT, 'src', 'plugin.video.nova')
TELE = os.path.join(ROOT, 'src', 'plugin.video.telescope')
bad = []


def check(cond, what):
    print(('ok   ' if cond else 'FAIL ') + what)
    if not cond:
        bad.append(what)


def _nonet(*a, **k):
    raise OSError('no network in this test')


socket.socket.connect = _nonet
socket.create_connection = _nonet
socket.getaddrinfo = _nonet
for k in ('HTTPS_PROXY', 'HTTP_PROXY', 'https_proxy', 'http_proxy'):
    os.environ.pop(k, None)
sys.path.insert(0, HERE)


def part_ai_dm():
    import importlib.util

    def load(name, path):
        spec = importlib.util.spec_from_file_location(name, path)
        m = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(m)
        return m

    # ---- 1. aictx twins: Python (both copies) == web/aictx.js on the same batches
    cast = [{'character': 'Walter White', 'name': 'Bryan Cranston', 'gender': 2}, {'character': 'Skyler'}]
    batches = [
        (['Walter!', 'Exactly.', 'Great!', 'Hank?'], [u'וולטר!', u'בדיוק.', u'מעולה!', u'האנק?']),
        (['I told Hank about it.', 'Hank!', 'Bryan?', 'Seriously?'], [u'סיפרתי להאנק.', u'האנק!', u'בריאן?', u'ברצינות?']),
        (['Jesse Pinkman!', 'Marie, come here.', 'Marie.', 'Yo!'], [u"ג'סי פינקמן!", u'מארי, בואי.', u'מארי.', u'יו!']),
    ]
    js = ("global.localStorage=null;const X=require(process.argv[1]);const c=new X.Context({title:'Q',cast:%s});"
          "for(const [s,o] of %s)c.add(s,o);process.stdout.write(JSON.stringify(c.gloss))") % (
        json.dumps(cast), json.dumps(batches, ensure_ascii=False))
    try:
        web = json.loads(subprocess.run(['node', '-e', js, os.path.join(ROOT, 'web', 'aictx.js')],
                                        stdout=subprocess.PIPE, timeout=60).stdout.decode('utf-8'))
    except Exception as e:
        web = None
        bad.append('node twin run failed: %s' % e)
    for lib in (NOVA, TELE):
        X = load('aictx_%d' % len(lib), os.path.join(lib, 'resources', 'lib', 'aictx.py'))
        c = X.Context({'title': 'Q', 'cast': cast})
        for s, o in batches:
            c.add(s, o)
        tag = os.path.basename(lib)
        check(web is not None and c.gloss == web, '%s aictx learns the same names as web/aictx.js: %r vs %r' % (tag, c.gloss, web))
        check('Exactly' not in c.gloss and 'Great' not in c.gloss and 'Seriously' not in c.gloss,
              '%s: one-word exclamations are not names' % tag)
        check(c.gloss.get('Walter') == u'וולטר' and c.gloss.get('Bryan') == u'בריאן', '%s: cast names (character and actor) are learned' % tag)
        check(c.gloss.get('Hank') == u'האנק', '%s: a name seen capitalised mid-line is learned' % tag)

    # ---- 2. dmresolve reasons
    D = load('dmresolve_t', os.path.join(TELE, 'resources', 'lib', 'dmresolve.py'))
    import urllib.error

    def offline(url, headers, timeout):
        raise urllib.error.URLError(OSError('offline'))
    D._cache.clear()
    try:
        D.resolve('x8abcd1', get=offline)
        why = None
    except D.DMError as e:
        why = e.reason
    check(why == 'net', 'dmresolve: no answer at all is "net" (was "no_stream"): %r' % why)
    for r in ('geo', 'gone', 'denied', 'password', 'protected', 'no_stream', 'bad_id', 'bad_answer', 'net', 'master_403',
              'master_net', 'something_new'):
        texts = [D.text(r, lang) for lang in ('he', 'en', 'ru')]
        check(all(texts) and len(set(texts)) == 3 and r not in texts, 'dmresolve.text(%s) is a sentence in he/en/ru' % r)
    check(D.text('master_403', 'he') == D.text('master_net', 'he'), 'every master_* reason shares one sentence')

    # router.playdm against the fake Kodi
    import tn_fakekodi
    st = tn_fakekodi.install()
    sys.modules['xbmc'].getLanguage = lambda *a, **k: 'he'
    sys.path.insert(0, TELE)
    sys.argv = ['plugin://plugin.video.telescope/', '7', '']
    import importlib
    R = importlib.import_module('resources.lib.router')
    from resources.lib import dmresolve as DM

    def refuse(vid, **k):
        raise DM.DMError('master_403')
    DM.resolve = refuse
    R.HANDLE = 7
    del st.EVENTS[:]
    R.playdm({'id': 'x8abcd1'})
    notes = [e[1] for e in st.EVENTS if e[0] == 'note']
    check(notes and DM.text('master_403', 'he') in notes[0] and 'master_403' not in notes[0],
          'playdm notifies the Hebrew sentence, not the code: %r' % notes)
    check(any(e[0] == 'resolved' and e[1] is False for e in st.EVENTS), 'playdm still ends the play request (resolved False)')


def part_nova():
    import tn_fakekodi
    st = tn_fakekodi.install()
    prof = tempfile.mkdtemp(prefix='kodi1113_')
    _info = sys.modules['xbmcaddon'].Addon.getAddonInfo
    sys.modules['xbmcaddon'].Addon.getAddonInfo = lambda self, k: {'profile': prof, 'path': NOVA, 'id': 'plugin.video.nova'}.get(k, _info(self, k))
    xbmc, xbmcgui = sys.modules['xbmc'], sys.modules['xbmcgui']
    xbmc.translatePath = sys.modules['xbmcvfs'].translatePath = \
        lambda p: os.path.join(prof, 'special', p[len('special://'):]) if str(p).startswith('special://') else p
    xbmc.executeJSONRPC = lambda q: '{"result":{}}'
    xbmc.getSkinDir = lambda: 'skin.estuary'
    for n, v in (('isPlayingVideo', True), ('getTime', 0.0), ('getPlayingFile', 'http://x/film.mkv')):
        setattr(xbmc.Player, n, (lambda v: lambda self, *a: v)(v))
    xbmc.Player.setSubtitles = lambda self, p: st.EVENTS.append(('subs', p))
    xbmc.Player.showSubtitles = lambda self, v: None
    xbmcgui.Dialog.yesno = lambda self, *a, **k: False
    sys.path[:] = [x for x in sys.path if 'plugin.video.telescope' not in x]
    sys.path.insert(0, NOVA)
    sys.argv = ['plugin://plugin.video.nova/', '7', '']
    from resources.lib import player_menus as PM, common as C

    # ---- 3a. "search online": the download fails
    PM.wizdom_search = lambda info: [{'id': 5, 'versioname': 'Film.2020.1080p', 'match': 0.9}]

    def broken(sub_id):
        raise StopIteration('a zip without an .srt')
    PM.wizdom_download = broken
    st.SELECT[:] = [0]
    del st.EVENTS[:]
    try:
        PM.online({'base': 'film', 'title': 'Film', 'release': 'Film.2020', 'imdb': 'tt1', 'tmdb': '', 'season': 0, 'episode': 0})
        err = None
    except Exception as e:
        err = e
    notes = [e[1] for e in st.EVENTS if e[0] == 'note']
    check(err is None and notes == [C.T('bk_fail')], 'online(): a failed download is a notification, not %r (%r)' % (err, notes))

    # ---- 3b. Back in the subtitle filter keeps the filter
    PM._player = lambda: xbmc.Player()
    PM.video_info = lambda: {'base': 'film', 'title': 'Film', 'release': '', 'imdb': '', 'tmdb': '', 'season': 0, 'episode': 0}
    PM._tracks = lambda: (1, [{'index': 0, 'language': 'he', 'name': 'a'}, {'index': 1, 'language': 'en', 'name': 'b'}], 0, True)
    PM.subs_folder = lambda: prof
    PM.substore.entries = lambda folder, base: []
    del st.DIALOGS[:]
    # list: head, he, en, head, online, filter -> filter (5); "Hebrew only" (1); list: head, he, head, online,
    # filter -> filter (4); Back in the filter list (-1); list again; Back
    st.SELECT[:] = [5, 1, 4, -1, -1]
    PM.picker()
    lists = [d[1] for d in st.DIALOGS]
    check(len(lists) == 5 and len(lists[4]) == 5 and not any('en ' in x[:4] for x in lists[4]),
          'picker: Back in the filter list keeps "Hebrew only": %r' % [len(x) for x in lists])

    # ---- 4. cloudsync: switch the sync off while Telegram is logged out
    from resources.lib import cloudsync as CS
    import resources.lib as pkg
    calls = []
    fake_auto = types.SimpleNamespace(is_on=lambda: True, set_on=lambda v: calls.append(v), run_once=lambda w: None)
    fake_users = types.SimpleNamespace(s=lambda k: 'Users', current_name=lambda: 'Me')
    fake_pair = types.SimpleNamespace(s=lambda k: k, send=lambda: None, receive=lambda: None)
    for name, mod in (('autosync', fake_auto), ('users', fake_users), ('pairui', fake_pair),
                      ('backup', types.SimpleNamespace())):
        sys.modules['resources.lib.' + name] = mod
        setattr(pkg, name, mod)
    CS.account_ready = lambda: False
    del st.EVENTS[:]
    st.SELECT[:] = [0, -1]
    CS.menu()
    oks = [e[1] for e in st.EVENTS if e[0] == 'ok']
    check(calls == [False] and not oks, 'cloudsync: the sync is switched off without a Telegram login: %r %r' % (calls, oks))
    del calls[:]
    fake_auto.is_on = lambda: False
    st.SELECT[:] = [0, -1]
    del st.EVENTS[:]
    CS.menu()
    oks = [e[1] for e in st.EVENTS if e[0] == 'ok']
    check(calls == [] and oks == [CS.s('need_tg')], 'cloudsync: switching it ON still needs the login: %r %r' % (calls, oks))

    # ---- 5. live subtitles: the same mode again stops the old session
    from resources.lib import livesubs as LS
    posts = []

    class Ans(object):
        def __init__(self, d):
            self.d = d

        def json(self):
            return self.d

    def post(u, json=None, timeout=0):
        posts.append(u)
        return Ans({'id': 'new1'} if u.endswith('/live') else {})

    def get(u, timeout=0):
        return Ans({'ready': True} if u.endswith('/status') else {'ok': True})
    sys.modules['requests'] = types.SimpleNamespace(get=get, post=post)
    LS.playing_channel = lambda: {'id': 3, 'number': 3, 'label': 'Kan 11', 'url': 'http://tv/kan.m3u8', 'logo': ''}
    LS._subtitles_on = lambda url: True
    LS.vtag = lambda li: types.SimpleNamespace(setTitle=lambda t: None)
    xbmcgui.ListItem.setMimeType = lambda self, m: None
    LS.set_state({'chid': 3, 'channel': {}, 'sid': 'old1', 'server': 'http://pc:8765', 'mode': 'ai', 'url': 'http://pc:8765/live/old1/master.m3u8'})
    LS.start('ai')
    check('http://pc:8765/live/old1/stop' in posts, 'live subtitles: the old session of the same mode is stopped: %r' % posts)
    check(LS.state().get('sid') == 'new1', 'live subtitles: the new session is the one kept')
    del posts[:]
    LS.set_state({'chid': 3, 'channel': {}, 'sid': 'old2', 'server': 'http://pc:8765', 'mode': 'auto', 'url': 'u2'})
    LS.start('ai')
    check(posts.count('http://pc:8765/live/old2/stop') == 1, 'live subtitles: another mode stops the old session once: %r' % posts)


CHILD = len(sys.argv) > 1 and sys.argv[1] == 'nova'     # the parts below change sys.argv (Kodi's plugin argv)
if CHILD:
    part_nova()
else:
    part_ai_dm()
    r = subprocess.run([sys.executable, os.path.abspath(__file__), 'nova'], stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                       timeout=300)
    out = r.stdout.decode('utf-8', 'replace')
    print(out.rstrip())
    if r.returncode or 'FAIL' in out:
        bad.append('nova part')
if bad:
    print('%d failed' % len(bad))
    sys.exit(1)
if not CHILD:
    print('t_kodi_1113 OK')
