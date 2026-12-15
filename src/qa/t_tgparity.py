# -*- coding: utf-8 -*-
"""Kodi Telegram search = web/tgsearch.js (11.0.2): query plan, Saved Messages, flood waits, skipped-chat reasons, the
45 s budget, links in message text, forwarded copies, video documents without a video mime, a search without TMDb.
Fakes only (telethon is not needed).     python src/qa/t_tgparity.py"""
import ast
import asyncio
import io
import os
import sys
import tempfile
import time
import types

HERE = os.path.dirname(os.path.abspath(__file__))
TMP = tempfile.mkdtemp(prefix='tgparity_')
for name in ('xbmc', 'xbmcaddon', 'xbmcgui', 'xbmcvfs', 'xbmcplugin'):
    sys.modules[name] = types.ModuleType(name)
x = sys.modules['xbmc']
x.LOGDEBUG, x.LOGINFO, x.LOGWARNING, x.LOGERROR, x.ISO_639_1 = 0, 1, 2, 3, 0
x.log, x.getInfoLabel, x.getLanguage, x.getCondVisibility = (lambda *a, **k: None), (lambda a: '21.0'), (lambda *a: 'en'), (lambda a: False)
x.Monitor = object


class Addon(object):
    def __init__(self, *a):
        pass

    def getAddonInfo(self, k):
        return {'version': '0', 'name': 'T', 'path': TMP, 'profile': TMP}.get(k, '')

    def getSetting(self, k):
        return ''

    def getLocalizedString(self, i):
        return ''


sys.modules['xbmcaddon'].Addon = Addon
sys.modules['xbmcvfs'].translatePath = lambda p: p
LIB = os.path.join(HERE, '..', 'plugin.video.telescope')
sys.path.insert(0, LIB)
from resources.lib import sources, tglinks  # noqa: E402
from resources.lib.tgclient import TG  # noqa: E402

bad, count = [], [0]


def ok(cond, what):
    count[0] += 1
    if not cond:
        bad.append(what)
        print('FAIL', what)


# ---- Python 3.8 syntax
for f in ('tglinks.py', 'tgclient.py', 'sources.py', 'router.py'):
    p = os.path.join(LIB, 'resources', 'lib', f)
    try:
        ast.parse(io.open(p, encoding='utf-8').read(), feature_version=(3, 8))
        ok(True, f)
    except SyntaxError as e:
        ok(False, 'py3.8 %s: %s' % (f, e))
p = os.path.join(HERE, '..', 'plugin.video.nova', 'resources', 'lib', 'providers.py')
ast.parse(io.open(p, encoding='utf-8').read(), feature_version=(3, 8))

# ---- query plan
S = sources.Finder.__new__(sources.Finder)
S.s = {}
ep = S.tg_queries({'kind': 'episode', 'season': 2, 'episode': 5,
                     'aliases': [u'השוטר', u'Страж', 'The Guard']})
he, ru = u'השוטר', u'Страж'
for q in (u'%s עונה 2 פרק 5' % he, u'%s עונה 2' % he,
          u'%s сезон 2 серия 5' % ru, u'%s 2 сезон' % ru,
          'The Guard S02E05', 'The Guard 2x05', 'The Guard Season 2 Episode 5', 'The Guard S02'):
    ok(q in ep, 'episode plan has %r' % q)
names = ['Name%d' % i for i in range(10)]
mv = S.tg_queries({'kind': 'movie', 'year': 2019, 'aliases': names})
ok('Name7' in mv and 'Name8' not in mv, 'up to 8 names: %s' % mv)
ok('Name0 2019' in mv and 'Name3 2019' in mv, 'film name + year (first 4 names, as the web)')

# ---- links in a message
h = 'a' * 40
rows = tglinks.links('Movie 2019 1080p magnet:?xt=urn:btih:%s&dn=Movie.2019.1080p.mkv\nhttps://youtu.be/dQw4w9WgXcQ\n'
                     'https://cdn.example.com/x/Movie.2019.mp4 https://www.dailymotion.com/video/x7abc '
                     'https://archive.org/details/movie2019 https://example.com/page' % h,
                     ['https://www.youtube.com/watch?v=dQw4w9WgXcQ'], 7, 9)
kinds = [r['link'] for r in rows]
ok(kinds == ['magnet', 'youtube', 'direct', 'dailymotion', 'archive', 'youtube'], 'link rows %s' % kinds)
ok(rows[0]['backend'] == 'torrent' and rows[0]['torrent']['hash'] == h and rows[0]['file'] == 'Movie.2019.1080p.mkv', 'magnet row')
ok(rows[1]['url'].endswith('video_id=dQw4w9WgXcQ'), 'youtube plays inside Kodi')
ok(rows[2]['url'].endswith('.mp4') and rows[2]['file'] == 'Movie.2019.mp4', 'direct url row')
ok(len(tglinks.dedup_forwards(rows)) == 5, 'the same YouTube video twice is one row')
b32 = tglinks.links('magnet:?xt=urn:btih:%s' % ('A' * 32))
ok(len(b32) == 1 and len(b32[0]['torrent']['hash']) == 40, 'base32 info-hash')


# ---- reasons, budget
class FloodWaitError(Exception):
    def __init__(self, s):
        self.seconds = s


class ChannelPrivateError(Exception):
    pass


class UsernameNotOccupiedError(Exception):
    pass


ok(tglinks.skip_reason(FloodWaitError(30)) == 'flood_30', 'flood reason')
ok(tglinks.skip_reason(ChannelPrivateError()) == 'no_access', 'no_access')
ok(tglinks.skip_reason(UsernameNotOccupiedError()) == 'not_found', 'not_found')
ok(tglinks.skip_reason(RuntimeError('x')) == 'error', 'error')


# ---- the real TG.search over a fake client
class Ent(object):
    def __init__(self, i, title):
        self.id, self.title, self.broadcast, self.username = i, title, True, None


class Msg(object):
    virtual = False

    def __init__(self, ent, mid, name=None, text='', mime='video/x-matroska', doc=None, attrs=()):
        self.chat, self.chat_id, self.id, self.message, self.date, self.entities = ent, ent.id, mid, text, None, []
        d = doc or ent.id * 1000 + mid
        self.media = types.SimpleNamespace(document=types.SimpleNamespace(id=d, attributes=list(attrs)))
        self.video = object() if mime.startswith('video/') else None
        self.file = None if name is None else types.SimpleNamespace(name=name, size=1500000000, mime_type=mime, ext='.mkv',
                                                                    duration=0, width=0, height=0)


class DocumentAttributeVideo(object):
    pass


SAVED, A, B, C, D = Ent(1, 'Saved'), Ent(2, 'A'), Ent(3, 'B'), Ent(4, 'Private'), Ent(5, 'Slow')


class Client(object):
    def __init__(self):
        self.tries = {}

    def iter_messages(self, ent, search=None, limit=None, **kw):
        cl = self

        async def gen():
            cl.tries[ent] = cl.tries.get(ent, 0) + 1
            if ent == 'me':
                yield Msg(SAVED, 1, 'Movie.2019.1080p.mkv', doc=555)
                yield Msg(SAVED, 2, text='Movie 2019 https://youtu.be/dQw4w9WgXcQ')
            elif ent == 2:
                if cl.tries[ent] == 1:
                    raise FloodWaitError(1)               # short: waited out and asked again
                yield Msg(A, 7, 'Movie.2019.720p.mkv', doc=555)       # a forwarded copy of the saved file
                yield Msg(A, 8, 'Movie.2019.bin', mime='application/octet-stream', attrs=[DocumentAttributeVideo()])
            elif ent == 3:
                raise FloodWaitError(300)                 # long: skipped with its reason
            elif ent == 4:
                raise ChannelPrivateError()
            elif ent == 5:
                await asyncio.sleep(8)
                yield Msg(D, 1, 'late.mkv')
            if False:
                yield None
        return gen()


async def no_global(query, lim):
    return []

tg = TG(1, 'x', '', lambda m: None)
tg.client, tg.me = Client(), types.SimpleNamespace(premium=False)
tg._search_sem = asyncio.Semaphore(8)
tg._global_first = no_global
tg.ref = staticmethod(lambda c: c)
loop = asyncio.new_event_loop()
bud = tglinks.Budget(4)
t0 = time.time()
out = loop.run_until_complete(tg.search('Movie 2019', limit=30, chats=[2, 3, 4, 5], budget=bud))
took = time.time() - t0
files = sorted((r['chat_id'], r['msg_id'], r.get('link') or 'file') for r in out)
ok((1, 1, 'file') in files, 'Saved Messages searched: %s' % files)
ok((1, 2, 'youtube') in files, 'a link in Saved Messages is a row')
ok((2, 7, 'file') not in files and any(r.get('mirrors') == [[2, 7]] for r in out), 'forwarded copy -> mirror')
ok(any(r['msg_id'] == 8 and r['chat_id'] == 2 and r['is_video_attr'] for r in out), 'video without a video mime')
ok(tg.client.tries.get(2) == 2, 'short flood retried')
ok(bud.skipped.get('3') == 'flood_300', 'long flood skipped: %s' % bud.skipped)
ok(bud.skipped.get('4') == 'no_access', 'private chat reason')
ok(bud.skipped.get('5') == 'time_budget' and took < 6, 'slow chat ends at the budget (%.1fs)' % took)
ok('skipped' in bud.text() and 'flood 1' in bud.text(), 'status text %r' % bud.text())

# ---- 11.1.x: forum topics after hits (web/tgsearch.js: 3 forums, 8 topics, 2 queries each, one shared budget)
class Forum(Ent):
    def __init__(self, i):
        Ent.__init__(self, i, 'Forum %d' % i)
        self.forum, self.broadcast = True, False


FORUMS = [Forum(100 + n) for n in range(5)]


class FClient(object):
    def __init__(self):
        self.calls = []

    def iter_messages(self, ent, search=None, limit=None, reply_to=None):
        cl = self

        async def gen():
            cl.calls.append((ent.id, reply_to, search))
            if reply_to == 3:
                yield Msg(ent, 1000 + reply_to, 'Movie.2019.topic%d.mkv' % reply_to)
            if False:
                yield None
        return gen()


async def forum_global(query, lim):
    return [Msg(f, 1, text='Movie 2019 talk') for f in FORUMS]

listed = []


async def topics_of(ent):
    listed.append(ent.id)
    return types.SimpleNamespace(topics=[types.SimpleNamespace(id=n) for n in range(1, 12)])

tf = TG(1, 'x', '', lambda m: None)
tf.client, tf.me = FClient(), types.SimpleNamespace(premium=False)
tf._search_sem = asyncio.Semaphore(8)
tf._global_first = forum_global
tf._forum_topics = topics_of
fb = tglinks.Budget(10)


async def three():
    return await asyncio.gather(*[tf.search(q, limit=30, budget=fb, saved=False) for q in ('Movie 2019', 'Movie', 'Film 2019')])
res = loop.run_until_complete(three())
calls = tf.client.calls
ok(len(fb.forums) == 3 and sorted(listed) == sorted(fb.forums) and len(listed) == 3, 'three forums, topics listed once each: %s' % listed)
ok(len(set(c[1] for c in calls)) == 8, '8 topics per forum')
ok(all(sum(1 for c in calls if c[0] == f and c[1] == 1) == 2 for f in fb.forums), 'two queries per forum')
ok(len(calls) == 3 * 8 * 2, 'forum topic searches %d' % len(calls))
ok(any(r.get('file', '').startswith('Movie.2019.topic3') for rs in res for r in rs), 'a file found in a topic is a row')

# ---- a hub search without TMDb: the title is the first name
S2 = sources.Finder.__new__(sources.Finder)
S2.s, S2.ai, S2.log = {'he_hints': False}, None, lambda m: None
S2.meta = types.SimpleNamespace(details=lambda *a: None, has_tmdb=False)
t = S2.build_target({'type': 'movie', 'title': 'Movie', 'year': 2019, 'aliases': [u'סרט']}, sources.Job())
ok(t['aliases'][0] == 'Movie' and len(t['aliases']) == 2 and t['year'] == 2019, 'target without TMDb %s' % t['aliases'])

print('%d checks, %d failed' % (count[0], len(bad)))
sys.exit(1 if bad else 0)
