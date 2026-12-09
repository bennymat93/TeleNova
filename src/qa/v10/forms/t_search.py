# -*- coding: utf-8 -*-
"""V10 FORMS in the Kodi search: the real engine client + Finder over a fake account, switch off and on.
python src/qa/v10/forms/t_search.py"""
import os
import sys
import time
import types
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', '..'))
import t_tgcover as T  # noqa: E402  (its fake Kodi and Finder)
from resources.lib import rpc, tgclient  # noqa: E402
E = sys.modules.setdefault('telethon', types.ModuleType('telethon'))
if not hasattr(E, 'errors'):                      # (the tests run without the library)
    E.errors = types.SimpleNamespace(FileReferenceExpiredError=type('R', (Exception,), {}), FloodWaitError=type('F', (Exception,), {}))
ok = T.ok
CH = tgclient.CHUNK
NS = types.SimpleNamespace


def kind(k, **a):
    return type(k, (object,), {})() if not a else _set(type(k, (object,), {})(), a)


def _set(o, a):
    o.__dict__.update(a)
    return o


def msg(chat, i, text='', name=None, dur=0, size=900000000, mime='video/mp4', photo=None):
    doc = file = None
    if name:
        at = [kind('DocumentAttributeFilename', file_name=name)] + ([kind('DocumentAttributeVideo', duration=dur)] if dur else [])
        doc = kind('Document', id=chat * -10 + i, size=size, mime_type=mime, attributes=at)
        file = NS(name=name, size=size, mime_type=mime, ext='.mp4', duration=dur, width=1280, height=720)
    return _set(type('Message', (object,), {})(), dict(
        id=i, chat_id=chat, chat=NS(id=chat, title='C', broadcast=True, username=None), message=text, date=None, out=False, virtual=False, entities=None,
        reply_markup=None, replies=None, reply_to=None, grouped_id=None, video=True if dur else None, file=file, media=NS(document=doc, photo=photo, webpage=None)))


ROWS = {-11: [msg(-11, 5, 'Quorvex Nights 2020\nhttps://t.me/zstore/77', photo=1), msg(-11, 7, 'Quorvex Nights 2020\npart 1', '83650172.mp4', 3500),
              msg(-11, 8, 'Quorvex Nights 2020\npart 2', '83650173.mp4', 3400), msg(-11, 9, '', 'Quorvex Nights 2020 1080p.mkv.001', size=CH * 200 + 1000, mime='x/y'),
              msg(-11, 10, '', 'Quorvex Nights 2020 1080p.mkv.002', size=CH * 800 + 77, mime='x/y')],
        -22: [msg(-22, 77, '', '99887766.mp4', 6950)]}


class Client(object):
    sent = []

    def iter_dialogs(self, limit=None, archived=None):
        async def gen():
            yield NS(entity=ROWS[-11][0].chat, id=-11, name='C', is_user=False, is_channel=True, is_group=False, unread_count=0, archived=False, folder_id=0)
        return gen()

    def iter_messages(self, ent, search=None, limit=None):
        async def gen():
            for m in ROWS.get(ent, []):
                yield m
        return gen()

    looked = []

    async def get_entity(self, name):              # contacts.resolveUsername: few are allowed a day
        self.looked.append(name)
        return {'zstore': -22}[name]

    async def get_messages(self, ent, ids=None, **k):
        rows = ROWS[{'zstore': -22}.get(ent, ent)]
        return next((m for m in rows if m.id == ids), None) if isinstance(ids, int) else [next((m for m in rows if m.id == i), None) for i in ids]

    async def send_message(self, *a):
        self.sent.append(a)


def data(m, off, size):
    b = bytearray((m.id * 31 + off + i) % 251 for i in range(max(0, min(size, m.file.size - off))))
    if not off:
        b[:4] = b'\x1a\x45\xdf\xa3' if m.id == 9 else b'none'
    return bytes(b)


def search(on):
    tg = T.make()
    tg.client, tg.session_path = Client(), os.path.join(T.TMP, 'ses%d' % on)

    async def part(m, off, size, took=None, prio=1, key=None):
        return data(m, off, size)
    tg._read_part = part
    f = T.finder(tg)
    f.s.update(tg_forms=on, bots=[])
    f.build_target = lambda req, job: {'kind': 'movie', 'title': 'Quorvex Nights', 'aliases': ['Quorvex Nights'], 'year': 2020, 'runtime': 116,
                                       'imdb': '', 'season': None, 'episode': None}
    job = f.jobs[f.start({'type': 'movie', 'title': 'Quorvex Nights'})]
    T.until(lambda: job.done)
    T.until(lambda: f.cover_status() and f.cover_status()['state'] in ('done', 'stopped'))
    time.sleep(0.1)
    job = f.jobs[f.start({'type': 'movie', 'title': 'Quorvex Nights'})]
    T.until(lambda: job.done)
    return tg, job.result or []


rows = search(False)[1]
ok(not rows, 'switch off: as before %s' % [r['file'] for r in rows])
tg, rows = search(True)
seq = next((r for r in rows if r.get('sequence')), None)
ok(seq and [x['id'] for x in seq['sequence']] == [7, 8] and seq['duration'] == 6900, 'two halves are one row: %s' % [(r['file'], r['chat_id'], r['msg_id']) for r in rows])
ok(any(r['msg_id'] == 77 and 'Quorvex' in r['file'] for r in rows), 'the file behind the poster link, under its title')
j = next((r for r in rows if r['chat_id'] == -7), None)
ok(j and j['size'] == CH * 1000 + 1077, 'the slices are one file')
if seq:
    rpc._endpoint = lambda: ('http://127.0.0.1:1', 's')
    u = rpc.row_url(seq)
    ok(u.startswith('stack://http') and u.count(' , ') == 1 and '/stream/-11/8/' in u, 'played as a Kodi stack')
if j:
    a, b = ROWS[-11][3], ROWS[-11][4]
    tg._joins = None                              # as after a restart: the recipe comes from the disk
    got = tg.run(tg.read_chunk(-7, j['msg_id'], 200), 20)
    ok(got == data(a, CH * 200, 1000) + data(b, 0, CH - 1000), 'a chunk across the cut holds both slices')
    ok(len(tg.run(tg.read_chunk(-7, j['msg_id'], 1000), 20)) == 1077 and tg.run(tg.file_info(-7, j['msg_id']), 5)['size'] == j['size'], 'the end of the file')
ok(not Client.sent, 'nothing was written')
ok(len(Client.looked) == 1, 'one look-up for one name: %s' % Client.looked)
import importlib  # noqa: E402
tgforms = importlib.import_module(type(tg).__module__.rsplit('.', 1)[0] + '.tgforms')
F = tgforms.Forms(tg)


async def many():
    why = ''
    for i in range(40):
        try:
            await F.ref('name%d' % i)
        except Exception as exc:
            why = getattr(exc, 'why', 'x')
    return why
ok(tg.run(many(), 9) == 'limit' and len(Client.looked) == 20, 'new names are asked for 20 an hour: %d' % len(Client.looked))
ok(not F.code_ok('login_abc') and not F.code_ok('ref_77') and F.code_ok('file_88'), 'a start code that signs in or invites is not sent')
print('forms in the Kodi search: %d checks, %d failures' % (T.count[0], len(T.bad)))
sys.stdout.flush()
os._exit(1 if T.bad else 0)
