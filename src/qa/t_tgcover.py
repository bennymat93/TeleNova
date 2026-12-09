# -*- coding: utf-8 -*-
"""Every Telegram source is asked (telescope tgcover.py + sources.py): the real engine client class over a fake account
of 1000 sources (600 archived) + 200 private chats. The search over all chats gives nothing, so the wanted file of a
quiet archived channel is found only when that channel itself is asked.     python src/qa/t_tgcover.py"""
import asyncio
import collections
import os
import shutil
import sys
import tempfile
import threading
import time
import types

HERE = os.path.dirname(os.path.abspath(__file__))
TMP = tempfile.mkdtemp(prefix='tgcover_')
for name in ('xbmc', 'xbmcaddon', 'xbmcgui', 'xbmcvfs', 'xbmcplugin'):
    sys.modules[name] = types.ModuleType(name)
x = sys.modules['xbmc']
x.LOGDEBUG, x.LOGINFO, x.LOGERROR, x.ISO_639_1 = 0, 1, 3, 0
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
sys.path.insert(0, os.path.join(HERE, '..', 'plugin.video.telescope'))
from resources.lib import cache, sources, tgbots  # noqa: E402
from resources.lib.tgclient import TG  # noqa: E402

bad = []
count = [0]


def ok(cond, what):
    count[0] += 1
    if not cond:
        bad.append(what)
        print('FAIL', what)


class Flood(Exception):
    seconds = 1


class ChannelPrivateError(Exception):
    pass


class Ent(object):
    def __init__(self, i, title, bot=False, person=False):
        self.id, self.bot, self.username = i, bot, ('b%d_bot' % i if bot else None)
        if bot or person:
            self.first_name = title
        else:
            self.title, self.broadcast = title, i % 2 == 0


class Msg(object):
    message, video, virtual, date = '', True, False, None

    def __init__(self, ent, mid, name):
        self.chat, self.chat_id, self.id = ent, ent.id, mid
        self.media = types.SimpleNamespace(document=types.SimpleNamespace(id=ent.id * 100 + mid))
        self.file = types.SimpleNamespace(name=name, size=2 * 1024 ** 3 + ent.id * 1000000 + mid, mime_type='video/x-matroska',
                                          ext='.mkv', duration=7800, width=1920, height=1080)


class Client(object):
    def __init__(self):
        self.rows, self.asked, self.calls, self.flood_at, self.once, self.down = [], {}, [], 300, True, False
        self.delay = 0
        for i in range(1000):
            self.add(Ent(5000 + i, u'한국 영화' if i == 990 else 'Source %d' % i, bot=i % 10 == 9), i >= 400)
            if i % 5 == 0:
                self.add(Ent(90000 + i, 'Person', person=True), False)

    def add(self, e, archived):
        person = not e.bot and not hasattr(e, 'title')
        self.rows.append(types.SimpleNamespace(
            entity=e, id=e.id, name=getattr(e, 'title', None) or getattr(e, 'first_name', ''), is_user=e.bot or person,
            is_channel=hasattr(e, 'title'), is_group=hasattr(e, 'title') and not e.broadcast, unread_count=0, archived=archived, folder_id=0))

    def iter_dialogs(self, limit=None, archived=None):
        async def gen():
            for d in self.rows[:limit]:
                yield d
        return gen()

    def iter_messages(self, ent, search=None, limit=None):
        async def gen():
            if self.down:
                raise ConnectionError('down')
            if isinstance(ent, str):
                return                        # the first round, by name
            self.calls.append(ent)
            if self.delay:
                await asyncio.sleep(self.delay)
            if len(self.calls) == self.flood_at:
                raise Flood()
            if ent == 5013:
                raise ChannelPrivateError()
            if ent == 5014 and self.once:
                self.once = False
                raise RuntimeError('RPC_CALL_FAIL')
            self.asked[ent] = search
            e = next(d.entity for d in self.rows if d.id == ent)
            if ent == 5990 and search == u'기생충':
                yield Msg(e, 3, 'Parasite.2019.1080p.KOR.mkv')
            if ent == 5777:
                yield Msg(e, 4, 'Parasite.2019.2160p.BluRay.mkv')
                yield Msg(e, 5, 'Something.Else.2011.mkv')
        return gen()


def make():
    tg = TG(1, 'x', '', lambda m: None)
    tg.client, tg.me = Client(), types.SimpleNamespace(premium=False)
    tg.loop = asyncio.new_event_loop()
    tg._search_sem = asyncio.Semaphore(5)
    threading.Thread(target=tg.loop.run_forever, daemon=True).start()

    async def nothing(q, limit):
        return []
    tg._global_first = nothing
    return tg


class Meta(object):
    def details(self, *a):
        return {}


written = []


def finder(tg):
    f = sources.Finder(tg, Meta(), None, None, cache.Cache(os.path.join(TMP, 'c.db')),
                       {'probe': False, 'chiko': False, 'bot_auto': False, 'ai_aliases': False, 'he_hints': False, 'cover_gap': 0,
                        'bots': ['b5009_bot', 'b5019_bot', 'b5029_bot', 'b5039_bot'], 'bots_file': os.path.join(TMP, 'b.json')}, lambda m: LOG.append(m))

    def build(req, job):
        return {'kind': 'movie', 'title': 'Parasite', 'aliases': ['Parasite', u'פרזיטים', u'기생충'], 'year': req.get('year', 2019),
                'runtime': 130, 'imdb': '', 'season': None, 'episode': None}
    f.build_target = build
    f.link_rate = lambda: 0                      # no speed test over the network
    f.link_hint = lambda: 0

    def ask(bot, queries, rank, job):
        async def go():
            written.append(bot['key'])
            job.bots.append((bot, {'files': [], 'error': 'no_answer'}))
            return []
        return tg.submit(go())
    f._ask_bot = ask
    return f


LOG = []


def until(fn, limit=25):
    t0 = time.time()
    while time.time() - t0 < limit and not fn():
        time.sleep(0.01)
    return fn()


def run(f, req):
    job = f.jobs[f.start(dict({'type': 'movie', 'title': 'Parasite'}, **req))]
    until(lambda: job.done)
    ok(not job.error, 'search error %s' % job.error)
    return job


def main():
    tg = make()
    cl = tg.client
    f = finder(tg)
    st = getattr(f, 'cover_status', lambda: None)

    def ended():
        return bool(st()) and st()['state'] in ('done', 'stopped')
    job = run(f, {})
    ok(job.result == [], 'the search over all chats alone does not reach the quiet sources')
    if st():
        ok(until(lambda: st()['state'] == 'wait', 10), 'a flood wait pauses the sweep')
        until(ended)
    c = st() or {'why': {}}
    print(c, LOG[-1:])
    ok(len(cl.asked) == 999, '999 of 1000 sources asked one by one (1 without access): %d' % len(cl.asked))
    ok(c.get('total') == 1000 and c.get('asked') == 999 and c.get('left') == 0 and c.get('state') == 'done', 'asked N of M')
    ok(c['why'] == {'no_access': 1}, 'the skipped one with the reason; an error is tried again')
    ok(cl.asked.get(5990) == u'기생충' and cl.asked.get(5777) == 'Parasite', 'a Korean channel is asked by the Korean name')
    ok(not [k for k in cl.asked if k >= 90000], 'private chats with people are not searched one by one')
    ok(sorted(written) == ['b5009_bot', 'b5019_bot', 'b5029_bot', 'b5039_bot'], 'every switched-on bot is written to, no other: %s' % written)
    ok(c.get('bots_silent') == 96, 'bots not written to are counted: %s' % c.get('bots_silent'))

    # bots that hold videos: all of them are looked at, not the first 30
    looked = []

    async def get_messages(cid, **k):
        looked.append(cid)
        return [1]
    tl = types.ModuleType('telethon.tl')
    tl.types = types.SimpleNamespace(InputMessagesFilterVideo=object, InputMessagesFilterDocument=object)
    saved = dict((k, sys.modules.get(k)) for k in ('telethon', 'telethon.tl'))
    sys.modules['telethon'], sys.modules['telethon.tl'] = types.ModuleType('telethon'), tl
    real = asyncio.sleep
    tgbots.asyncio = types.SimpleNamespace(sleep=lambda s: real(0))
    cl.get_messages = get_messages
    got = tg.run(tgbots.with_videos(tg, list(range(100))))
    tgbots.asyncio = asyncio
    for k, v in saved.items():
        if v is None:
            sys.modules.pop(k, None)
        else:
            sys.modules[k] = v
    ok(len(got) == 100, 'all bot chats are scanned for videos: %d' % len(got))
    if not st():
        return
    del written[:]
    cl.calls = []
    cl.add(Ent(7777, 'New one'), False)
    tg.joined_at = time.time()                       # what TG.join() notes
    job = run(f, {})
    files = [r['file'] for r in job.result]
    ok('Parasite.2019.1080p.KOR.mkv' in files and 'Parasite.2019.2160p.BluRay.mkv' in files and len(files) == 2, 'the late rows are in the kept list: %s' % files)
    until(ended)
    ok(cl.calls == [7777] and st()['asked'] == 1000, 'the same search later asks only the new source: %d' % len(cl.calls))
    ok(not written, 'and writes to no bot again')
    # a lost connection: stopped, not "skipped"; a new engine (restart) goes on from there
    cl.delay = 0.002
    run(f, {'year': 2018, 'tmdb': 5})
    until(lambda: st()['asked'] > 20)
    cl.down = True
    until(ended)
    part = st()
    ok(part['stop'] == 'offline' and part['left'] > 0 and not part['why'].get('error'), 'offline: %s' % part)
    cl.down, cl.delay, cl.calls = False, 0, []
    f = finder(tg)
    run(f, {'year': 2018, 'tmdb': 5})
    until(lambda: f.cover_status()['state'] in ('done', 'stopped'))
    ok(f.cover_status()['state'] == 'done' and len(cl.calls) < 1001 - 20, 'goes on after a restart: %d' % len(cl.calls))
    # free text
    cl.asked = {}
    run(f, {'type': 'free', 'query': 'Parasite'})
    until(lambda: f.cover_status()['state'] in ('done', 'stopped'))
    ok(len(cl.asked) == 1000 and [r['file'] for r in f.cache.get('free:parasite') or []] == ['Parasite.2019.2160p.BluRay.mkv'],
       'the free search asks every source too: %d %s' % (len(cl.asked), f.cover_status()))
    # a stream is running: the sweep waits; a newer search stops it
    tg._recent = collections.deque([(time.time() + 60, 1)])
    run(f, {'year': 2017, 'tmdb': 6})
    first = f._cov['now']
    ok(until(lambda: first.state == 'wait', 5), 'the sweep waits while a film is streamed')
    run(f, {'year': 2016, 'tmdb': 7})
    ok(until(lambda: first.state == 'stopped', 5) and first.stop == 'newer_search', 'a newer search stops the older sweep')
    f._cov['now'].stop = 'end'
    until(lambda: f._cov['now'].state == 'stopped', 5)


if __name__ == '__main__':
    try:
        main()
    finally:
        shutil.rmtree(TMP, ignore_errors=True)
    print('t_tgcover: %d checks, %d failures' % (count[0], len(bad)))
    sys.exit(1 if bad else 0)
