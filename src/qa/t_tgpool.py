# -*- coding: utf-8 -*-
"""Archived = in the search pool (V10 POOL), Kodi side: the real Finder + tgcover + tgbots over a fake account with
folders (web twin: src/qa/web/t_tgpool.js). The clock of the engine runs K times faster and can jump.
    python src/qa/t_tgpool.py        (Telethon from Kodi is used only for its request / error classes)"""
import asyncio
import datetime
import os
import shutil
import sys
import time as real
import types

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, 'agentC'))
import test_bots as B  # noqa: E402
from resources.lib import cache, sources, tgbots, tgcover  # noqa: E402
from telethon import errors  # noqa: E402

K = 30.0


class Clock(object):
    t0, add = real.time(), 0

    def time(self):
        return self.t0 + (real.time() - self.t0) * K + self.add

    def sleep(self, s):
        real.sleep(s / K)

    def __getattr__(self, k):
        return getattr(real, k)


clock = Clock()
for m in (cache, sources, tgbots, tgcover):
    m.time = clock
_sleep = asyncio.sleep
tgbots.asyncio = types.SimpleNamespace(TimeoutError=asyncio.TimeoutError, wait_for=asyncio.wait_for, sleep=lambda s: _sleep(s / K))
MUTE = B.TG.MUTE_FOREVER
bad, count = [], [0]
NOW = {'title': ''}


def ok(cond, what):
    count[0] += 1
    if not cond:
        bad.append(what)
        print('FAIL', what)


class Account(B.FClient):
    """one account, shared by every device"""
    def __init__(self):
        B.FClient.__init__(self)
        self.reads, self.times, self.muted, self.down, self.fail, self.read_flood = [], [], [], False, None, False

    def net(self):
        if self.down:
            raise ConnectionError('down')

    def post(self, *a, **k):
        m = B.FClient.post(self, *a, **k)
        m.date = datetime.datetime.fromtimestamp(clock.time(), datetime.timezone.utc)
        return m

    def chat(self, ent, archived):
        self.add(ent)
        ent.user_id = ent.id
        b = bool(ent.bot)
        self.dialog_list.append(types.SimpleNamespace(
            entity=ent, id=ent.id, name=getattr(ent, 'title', None) or ent.first_name, is_user=b, is_channel=not b, is_group=False,
            unread_count=0, archived=archived, folder_id=int(archived), message=None))
        return ent

    def folder(self, ent, archived):
        d = next(d for d in self.dialog_list if d.entity is ent)
        d.archived, d.folder_id = archived, int(archived)

    def is_archived(self, ent):
        return next(d for d in self.dialog_list if d.entity is ent).archived

    def drop(self, test):
        self.dialog_list = [d for d in self.dialog_list if not test(d.entity.username or '')]

    async def edit_folder(self, ent, folder):
        self.folder(ent, folder == 1)

    async def get_messages(self, ent, limit=None, min_id=0, ids=None, filter=None, reverse=False):
        self.net()
        if not reverse:
            return await B.FClient.get_messages(self, ent, limit, min_id, ids, filter)
        ent = await self.get_entity(ent)
        return self.hist[ent.id][:limit]

    async def send_message(self, ent, text):
        self.net()
        if self.fail:
            e = self.fail
            if not isinstance(e, errors.PeerFloodError):
                self.fail = None
            raise e
        self.times.append(clock.time())
        return await B.FClient.send_message(self, ent, text)

    async def __call__(self, request):
        self.net()
        if type(request).__name__ == 'GetPeerDialogsRequest':
            e = request.peers[0].peer
            d = [x for x in self.dialog_list if x.entity is e]
            return types.SimpleNamespace(dialogs=[types.SimpleNamespace(folder_id=d[0].folder_id or None)] if d else [])
        return await B.FClient.__call__(self, request)

    def iter_dialogs(self, limit=None, **kw):
        async def gen():
            self.net()
            for d in list(self.dialog_list):
                yield d
        return gen()

    def iter_messages(self, entity, search=None, limit=None, **kw):
        async def gen():
            self.net()
            if entity is None or isinstance(entity, str):
                return                       # the search over all chats gives nothing
            self.reads.append(entity)
            if self.read_flood:
                self.read_flood = False
                raise errors.FloodWaitError(None, 1)
            for m in self.hist.get(entity, []):
                if m.file and NOW['title'].split()[1] in m.file.name:
                    yield m
        return gen()


A = Account()


class Gives(object):
    def __init__(self, tag, size):
        self.tag, self.size = tag, size

    def on_message(self, client, ent, text):
        if (ent.id, MUTE) not in client.muted:
            client.folder(ent, False)            # an answer brings a chat that is not muted out of the archive
        if not self.tag:
            return client.post(ent, 'nothing found')
        name = NOW['title'].replace(' ', '.') + '.2001.' if self.tag != 'OTHER' else 'Something.Else.%d.' % ent.id
        return client.post(ent, '', file=B.FFile(name + self.tag + '.1080p.mkv', size=self.size, duration=7000))


def bot(i, name, archived=True, used=True, script=None, hello='welcome, send me the name of a movie', **kw):
    e = A.chat(B.FEnt(i, name, bot=True, **kw), archived)
    if used:
        A.post(e, '/start', out=True).date = None
    A.post(e, hello if used else 'Your login code').date = None
    if script:
        A.scripts[e.id] = script
    return e


def channel(i, title, archived):
    return A.chat(B.FEnt(i, title=title, broadcast=True, left=False), archived)


def until(fn, limit=60):
    t0 = real.time()
    while real.time() - t0 < limit and not fn():
        real.sleep(0.01)
    return fn()


W = 'Amber Basin Cedar Delta Ember Fjord Grove Harbor Ivory Jungle Kernel Lagoon Meadow Nebula Orchid Prairie'.split()
SEQ = [0]


def title_of(n):
    return 'Comet %s %s' % (W[n % 16], W[n // 16 % 16])


class Device(object):
    n = 0

    def __init__(self, files=None, **s):
        Device.n += 1
        self.files = files or os.path.join(B.TMP, 'dev%d' % Device.n)
        self.tg = B.make_tg(A)
        if s.get('quiet') is False:
            self.tg.quiet_mode = lambda: False
        self.saved = []
        self.s = dict({'probe': False, 'chiko': False, 'ai_aliases': False, 'he_hints': False, 'cover_gap': 0, 'cover_bot_gap': 0, 'bot_request': True,
                       'bot_archive': True, 'bot_auto': False, 'bots_off': [], 'save_off': self.saved.append, 'bots_file': self.files + '.json'}, **s)
        f = self.f = sources.Finder(self.tg, types.SimpleNamespace(details=lambda *a: {}), None, None, cache.Cache(self.files + '.db'), self.s, lambda m: None)
        f.build_target = lambda req, job: {'kind': 'movie', 'title': req['title'], 'aliases': [req['title']], 'year': 2001, 'runtime': 115,
                                           'imdb': '', 'season': None, 'episode': None}
        f.link_rate = f.link_hint = lambda: 0

    def st(self):
        return self.f.cover_status() or {}

    def ended(self):
        return self.st().get('state') in ('done', 'stopped')

    def start(self, n):
        NOW['title'] = title_of(n)
        job = self.f.jobs[self.f.start({'type': 'movie', 'title': NOW['title'], 'tmdb': n})]
        until(lambda: job.done)
        return [r['file'] for r in job.result or []]

    def run(self, n=None):
        """a search for a film not searched before (or film n), its sweep, the same search again"""
        if n is None:
            SEQ[0] += 1
            n = SEQ[0]
        self.start(n)
        until(self.ended)
        files = self.start(n)
        until(self.ended)
        return files

    def states(self):
        return dict((b['username'], b['state']) for b in self.f.bot_list())


def to(name):
    return sum(1 for x in A.sent if x[0] == name)


def later():
    clock.add += 61


def in_channel(ch, size):
    """a file of the next film in that channel -> the film"""
    SEQ[0] += 1
    A.post(ch, '', file=B.FFile(title_of(SEQ[0]).replace(' ', '.') + '.2001.CHANNEL.2160p.mkv', size=size, duration=7000))
    return SEQ[0]


def main():
    channel(-1001, 'Old channel', False)
    d1 = Device()
    d1.run()
    if not hasattr(d1.f, 'pool_list'):
        print('(old code: no pool)')

    def src(i):
        return (d1.f.cache.get('pool:src') or {}).get(str(i)) or [0, 0, 0, '']

    # join + archive
    ch = channel(-1002, 'Quiet channel', True)
    later()
    ok(any('CHANNEL' in x for x in d1.run(in_channel(ch, 3 * 10 ** 9))), 'join + archive: the next search reads the channel')
    ok(src(-1002)[0] > 0 and src(-1001)[0] == -1 and src(-1002)[2] == 1, 'shown as added by itself, with its last result: %s' % src(-1002))

    # bot + archive
    films = bot(100, 'filmsbot', script=Gives('BOT', 2 * 10 ** 9))
    bot(101, 'mainbot', archived=False)
    bot(102, 'loginbot_x', used=False)
    bot(103, 'letterbox', used=False)
    for i, (n, kw) in enumerate((('MyWalletBot', {}), ('some_bank_bot', {}), ('bigstore', {'verified': True}), ('BotFather', {}), ('SecurePay_bot', {}))):
        bot(104 + i, n, **kw)
    for i, n, h in ((109, 'my_helper', 'Hi, how can I help?'), (120, 'kinocity', 'Your verification code is 123'), (121, 'Wa11et', 'Balance: 5'), (122, u'W\u0430llet_films', 'x')):
        bot(i, n, hello=h)
    later()
    files = d1.run()
    ok(to('filmsbot') == 1 and any('BOT' in x for x in files), 'bot + archive: asked by itself, once, its file is in the list: %d %s' % (to('filmsbot'), files))
    ok(set(x[0] for x in A.sent) <= {'filmsbot'}, 'no other bot is written to: %s' % set(x[0] for x in A.sent))
    st = d1.states()
    ok([st.get(k) for k in ('filmsbot', 'mainbot', 'letterbox', 'MyWalletBot', 'some_bank_bot', 'bigstore', 'SecurePay_bot')]
       == ['archive', '', 'unused', 'guard', 'guard', 'guard', 'guard'], 'states on the screen: %s' % st)
    ok([st.get(k) for k in ('my_helper', 'kinocity', 'Wa11et', u'W\u0430llet_films')] == ['unsure', 'unsure', 'unsure', 'guard'], 'personal-service and lookalike bots: %s' % st)
    if hasattr(d1.f, 'pool_list'):
        rows = dict((r['id'], r) for r in d1.f.pool_list())
        ok(rows[100]['pool'] == 'archive' and rows[100]['new'] and rows[100]['last'] and rows[100]['got'] == 1 and rows[-1001]['pool'] == 'main'
           and rows[-1002]['pool'] == 'archive' and rows[101]['pool'] == 'mainbot', 'the sources screen: %s' % rows[100])

    # un-archive, also inside the minute of the kept chat list
    d1.run()
    n = to('filmsbot')
    A.folder(films, False)
    d1.run()
    ok(to('filmsbot') == n, 'un-archived: not written to')
    ok(d1.states()['filmsbot'] == '', 'and shown as not archived')
    A.folder(films, True)
    later()
    # switch off: a bot, a channel, on the other device, the global switch
    d1.f.bot_mark('filmsbot', False, 'Films', 'filmsbot', 100)
    d1.run()
    ok(to('filmsbot') == n and d1.states()['filmsbot'] == 'off' and d1.saved[-1:] == ['filmsbot'], 'switched off: stays out: %s' % d1.saved)
    d2 = Device(bots_off=list(d1.s['bots_off']))
    d2.run()
    ok(to('filmsbot') == n, 'the second device keeps it off')
    d1.f.bot_mark('-1002', False, '', '', -1002)
    ok(not any('CHANNEL' in x for x in d1.run(in_channel(ch, 3 * 10 ** 9 + 5))) and (d1.st().get('why') or {}).get('off') == 2,
       'a channel switched off is out of the results: %s' % d1.st())
    d1.f.bot_mark('-1002', None, '', '', -1002)
    d1.f.bot_mark('filmsbot', None, '', 'filmsbot', 100)
    ok(d1.saved[-1:] == [''] and d1.states()['filmsbot'] == 'archive', 'and back in')
    d1.s['bot_archive'] = False
    d1.run()
    ok(to('filmsbot') == n, 'the global switch off: no archived bot is asked')
    d1.s['bot_archive'] = True

    # two devices
    d2.s['bots_off'] = []
    later()
    a, b = d1.run(40), d2.run(40)
    ok(to('filmsbot') == n + 1 and any('BOT' in x for x in a) and any('BOT' in x for x in b),
       'two devices, one title: one message, both have the file: %d %s %s' % (to('filmsbot') - n, a, b))
    ok(d1.states() == d2.states(), 'both show the same pool')
    # quiet mode off
    del A.muted[:]
    Device(quiet=False).run()
    ok(to('filmsbot') == n + 2 and A.is_archived(films), 'quiet mode off: asked, and back in the archive afterwards')
    A.muted.append((100, MUTE))

    # buttons
    def press(text, labels, query='Blue Comet'):
        class Menu(object):
            def on_message(self, c, e, t):
                c.post(e, text, buttons=[[B.FBtn(x, data=x)] for x in labels])
        A.clicks = []
        A.drop(lambda u: u == 'btn')
        bot(300, 'btn', script=Menu())
        d1.tg.run(tgbots.ask(d1.tg, 'btn', query, clicks=9, timeout=40), 60)
        return [c[1] for c in A.clicks]
    never = ['𝗣𝗮𝘆 1080p', 'ᴘᴀʏ HD', 'Р\u0430y HD', 'P\u200bay HD', 'Join channel to get file', 'Subscribe HD', 'הצטרפו לקבלת הקובץ', 'Подписаться HD', '50 ⭐', 'Comprar HD', 'دفع HD', '₹49 HD', 'Pay now', 'Buy premium', u'⭐ VIP 5$', 'Share my contact', 'Confirm', u'✅ Yes', 'OK', 'I agree', 'Log in', 'Blue Comet - unlock', u'תשלום',
             u'שתפו מספר טלפון', u'אישור', u'כן', u'Оплатить', u'Подтвердить', u'Отправить контакт', 'Games']
    got = sum((press('Blue Comet 2019', never[i:i + 2]) for i in range(0, len(never), 2)), [])
    ok(not got, 'pay / contact / confirm / sign-in buttons are never pressed: %s' % got)
    got = press('Choose', ['Blue Comet 1080p', 'Red Planet 2000'])
    ok(got == ['Blue Comet 1080p'], 'the fitting title is pressed: %s' % got)
    got = press('Blue Comet 2019', ['1080p', '2.1 GB', u'הורדה', u'Скачать'])
    ok(len(got) == 4, 'file choices are pressed: %s' % got)
    got = press('Choose', ['Pay It Forward 2000 1080p', 'Pay'], 'Pay It Forward')
    ok(got == ['Pay It Forward 2000 1080p'], 'a title with such a word is no pay button: %s' % got)
    A.drop(lambda u: u == 'btn')

    # rest + wake
    bot(110, 'emptybot', script=Gives('', 0))
    bot(111, 'deadbot1')
    later()
    for _ in range(8):
        d1.run()
    st, e6, dead = d1.states(), to('emptybot'), to('deadbot1')
    ok(st['emptybot'] == st['deadbot1'] == 'rest' and dead == 3 and 6 <= e6 <= 12, 'no files: it rests (%d), no answer: after 3 (%d) %s' % (e6, dead, st))
    if hasattr(d1.f, 'bot_wake'):
        d1.f.bot_wake('emptybot')
    d1.run()
    ok(to('emptybot') > e6 and to('deadbot1') == dead, 'woken: asked again')
    A.drop(lambda u: u in ('emptybot', 'deadbot1'))
    clock.add += 3700

    # flood wait, offline
    A.fail, k, t0 = errors.FloodWaitError(None, 30), len(A.sent), clock.time()
    d1.run()
    ok(len(A.sent) == k + 1 and A.times[-1] - t0 >= 30, 'flood wait: waited out, then asked: %d' % (len(A.sent) - k))
    k = len(A.sent)
    later()
    A.down = True
    d1.start(41)
    until(d1.ended, 10)
    ok(len(A.sent) == k, 'offline: nothing is sent')
    A.down = False
    files = d1.run(41)
    ok(len(A.sent) == k + 1 and any('BOT' in x for x in files), 'back online: asked then: %d %s' % (len(A.sent) - k, d1.st()))

    # 1000 sources, 200 of them archived bots
    for i in range(800):
        channel(-(10000 + i), 'Source %d' % i, i % 3 > 0)
    for i in range(200):
        bot(20000 + i, 'many%dbot' % i, script=Gives('LAST' if i == 199 else 'OTHER', 10 ** 9 + i * 10 ** 7))
    Pace = getattr(tgbots, 'Pace', None) or types.SimpleNamespace(HOUR=0, DAY=0)
    ok(0 < Pace.HOUR <= 60 and Pace.DAY <= 300, 'limits of the background: %s an hour, %s a day' % (Pace.HOUR, Pace.DAY))
    d4 = Device()
    del A.reads[:]
    A.read_flood, k = True, len(A.sent)
    Pace.HOUR = 50
    d4.start(42)
    until(lambda: (len(A.sent) >= k + 50 or d4.ended()) and d4.st().get('left') == 0, 90)
    real.sleep(0.5)
    ok(len(set(A.reads)) >= 1000, 'all sources are read one by one, also after a flood wait: %d' % len(set(A.reads)))
    ok(len(A.sent) == k + 50 and d4.st().get('bots_left', 0) > 100 and d4.st()['state'] == 'wait', 'the hour limit: 50, then it waits: %d %s' % (len(A.sent) - k, d4.st()))
    last = []
    if hasattr(d4.f, 'pool_list'):
        add = d4.f._cov['now'].add
        d4.f._cov['now'].add = lambda items: (last.extend(c['file'] for c in items), add(items))[1]
    for _ in range(6):
        if d4.ended():
            break
        clock.add += 3700
        n = len(A.sent)
        until(lambda: d4.ended() or len(A.sent) >= n + 50, 60)
    until(d4.ended, 20)
    many = set(x[0] for x in A.sent[k:])
    ok(len(many) == 201, 'all 201 archived bots were asked, no cap: %d %s' % (len(many), d4.st()))
    ok(any('LAST' in x for x in last), 'the file of the last one was handed over: %d' % len(last))
    Pace.HOUR, Pace.DAY = 60, 10 ** 9

    # PeerFlood: nothing more for a day, also after a restart and by hand
    clock.add += 7200
    A.fail, k = errors.PeerFloodError(None), len(A.sent)
    d4.run(43)
    A.fail = None
    d4.run(44)
    hand = d4.f.bot_ask('filmsbot', 'Blue Comet')
    ok(len(A.sent) == k and (hand.get('error') or '') == 'PEER_FLOOD', 'PeerFlood: nothing more is written that day: %d %s' % (len(A.sent) - k, hand.get('error')))
    d5 = Device(files=d4.files)
    d5.run(45)
    ok(len(A.sent) == k and getattr(d5.f, 'pool_status', dict)().get('day') is True, 'also after a restart, and the status screen says so: %d %s' % (len(A.sent) - k, d5.f.pace().get()['off'] - clock.time() if hasattr(d5.f, 'pace') else ''))
    clock.add += 90000
    k = len(A.sent)
    d5.f.bot_ask('filmsbot', 'Blue Comet')
    ok(len(A.sent) > k, 'the next day it goes on')

    # ======== second look (V10 POOL fix)
    clock.add += 90000
    Pace.HOUR, Pace.DAY = 60, 10 ** 9

    def fresh(**s):
        A.dialog_list = []
        del A.sent[:]
        return Device(**s)
    d = fresh()
    yes = [('mlwbd', 'Choose\nThe Matrix (1999)\nThe Matrix Reloaded (2003)', ''), ('shortx', 'Send me the name of a series', ''), ('kr1', u'시리즈 이름을 보내세요', ''), ('ru1', u'Пришлите название дорамы', ''),
           ('he1', u'עונה 2 פרק 5', ''), ('smallep', 'hi', 'Show.S01E02.mp4'), ('Movie_AI_bot', 'hello', ''), ('film_code_bot', 'hello', '')]
    no = [('clinicx', u'מידע על סרטן השד', ''), ('dizionario', 'ciao', ''), ('kinocity1', 'Choose a movie and book your tickets', ''), ('kinocity2', u'סרטים. הכרטיסים שלך מוכנים', ''),
          ('relay1', 'Films! You can contact us using this bot', ''), ('relay2', u'סרטים. נציג יחזור אליך', ''), ('doorx', 'Motion detected, 1080p clip', ''), ('es1', u'cine film. Código de verificación 1234', ''),
          ('ar1', u'film رمز التحقق 1234', ''), ('codex', 'movie. Your code is 12345', ''), ('telcox', 'You have 3 GB left until 31.12.2026', ''), ('film_feedback_bot', 'x', ''), ('filmcam', 'motion detected', 'cam_20260101.mp4')]
    for i, (name, hello, f) in enumerate(yes + no):
        e = bot(5000 + i, name, hello=hello)
        if f:
            A.post(e, '', file=B.FFile(f, size=3 * 10 ** 7, duration=1200)).date = None
    for i, (name, me, code) in enumerate((('linky', 'Heat', 'abc1'), ('refer', 'Dana', 'ref_1'))):
        e = bot(5100 + i, name, hello='hi')
        A.post(e, me, out=True).date = None
        A.post(e, '%s: https://t.me/somestore?start=%s' % (me, code)).date = None
    d.run()
    ok(not [x for x in [y[0] for y in yes] + ['linky'] if not to(x)], 'film bots are asked; missed: %s' % [x for x in [y[0] for y in yes] + ['linky'] if not to(x)])
    ok(not [x for x in [y[0] for y in no] + ['refer'] if to(x)], 'not film bots; written to: %s' % [x for x in [y[0] for y in no] + ['refer'] if to(x)])
    # a film bot whose chat turned sensitive since it was checked
    d = fresh()
    e = bot(6000, 'turnfilms', script=Gives('BOT', 2 * 10 ** 9))
    d.run()
    n = to('turnfilms')
    A.post(e, 'Your verification code is 5')
    later()
    d.run()
    ok(n == 1 and to('turnfilms') == 1, 'the chat turned sensitive: no more messages: %d %d' % (n, to('turnfilms')))
    # switched on by hand, on the sensitive side
    clock.add += 3700
    d = fresh()
    for i, (x, hello) in enumerate((('MyWalletBot', 'movie'), ('some_bank_bot', 'x'), ('plainx', 'Your verification code is 5'), ('movie_bank_bot', 'send a movie'), ('plainy', 'x'))):
        bot(6100 + i, x, hello=hello)
        d.f.bot_mark(x, True, x, x, 6100 + i)
    d.run()
    got = set(x[0] for x in A.sent)
    ok(got == {'movie_bank_bot', 'plainy'}, 'switched on by hand: wallet, bank and login chats are still never written to: %s' % got)
    # buttons
    d1 = d
    never = ['Send 5 TON', 'Withdraw files', 'Send request to admin', u'שלח בקשה למנהל', 'Eliminar file', 'Get 1 month', u'Löschen file', u'삭제 1080p', u'حذف HD', 'Send /delete']
    got = sum((press('Blue Comet 2019', never[i:i + 2]) for i in range(0, len(never), 2)), []) + press('Buy Now 2024', ['Buy Now', u'Buy Now ⭐ 50'], 'Buy Now')
    ok(not got, 'more buttons that are never pressed: %s' % got)

    def stats(d, st, log=()):
        data = d.f._bots_load()
        data['stats'], data['pace'] = st, {'log': list(log)}
        d.f._bots_save(data)
    # the hour limit also holds over the first round
    clock.add += 3700
    d = fresh()
    Pace.HOUR = 10
    for i in range(3):
        bot(6200 + i, 'hit%d' % i, script=Gives('', 0))
    d.f.bot_list()
    stats(d, dict(('hit%d' % i, {'asked': 9, 'hits': 2, 'last': 0}) for i in range(3)), [int(clock.time()) - 100] * 9)
    SEQ[0] += 1
    d.start(SEQ[0])
    real.sleep(0.5)
    ok(len(A.sent) == 1, 'one message left in the hour: one is sent: %d' % len(A.sent))
    d.f.cover_stop()
    # few bots are reached by each search: the ones not asked for the longest time get their turn too
    d = fresh()
    Pace.HOUR = 8
    for i in range(12):
        bot(6400 + i, 'turn%d' % i)
    stats(d, dict(('turn%d' % i, {'asked': 5, 'hits': 3, 'last': int(clock.time()) - 100}) for i in range(11)))
    SEQ[0] += 1
    d.start(SEQ[0])
    until(lambda: len(A.sent) >= 8, 15)
    ok(to('turn11') == 1, 'a new bot behind eleven good ones is asked by the first search: %s' % [x[0] for x in A.sent])
    d.f.cover_stop()
    d.f._bot_note([('netbot', {'files': [], 'error': 'ConnectionError'})])
    ok(not (d.f._bots_load()['stats'].get('netbot') or {}).get('asked'), 'a network error does not bring a bot nearer to its rest')


code = 1
try:
    main()
    code = 1 if bad else 0
except Exception:
    import traceback
    traceback.print_exc()
print('t_tgpool: %d checks, %d failures' % (count[0], len(bad)))
shutil.rmtree(B.TMP, ignore_errors=True)
sys.stdout.flush()
os._exit(code)
