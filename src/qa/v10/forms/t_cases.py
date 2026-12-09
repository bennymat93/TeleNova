# -*- coding: utf-8 -*-
"""V10 FORMS: resources/lib/tgforms.py against the shared cases. python src/qa/v10/forms/t_cases.py"""
import asyncio, base64, hashlib, io, json, os, sys
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', '..', '..', 'plugin.video.telescope', 'resources'))
from lib import tgforms as F  # noqa: E402
n, bad = [0], [0]


def load(name):
    with io.open(os.path.join(HERE, name), encoding='utf-8') as f:
        return json.load(f)


def eq(a, b, w):
    n[0] += 1
    if a != b:
        bad[0] += 1
        print('FAIL', ascii(w), 'got', ascii(a), 'want', ascii(b))


HEAD = {'mp4': b'\0\0\0\x18ftypisom', 'mkv': b'\x1aE\xdf\xa3matroska', 'avi': b'RIFF\0\0\0\0AVI LIST', 'none': b'no video here'}
WHY = {'zip_packed': 'compressed', 'zip_locked': 'password', '7z_packed': 'compressed', '7z_locked': 'password',
       'rar5_packed': 'compressed', 'rar5_locked': 'password'}


class World(object):
    def __init__(self, c):
        self.c, self.t, self.last, self.sent, self.box = c, 0.0, 100, [], []

    def mk(self, chat, i):
        m = self.c['chats'].get(chat, {}).get(str(i))
        return dict({'chat': chat, 'id': int(i), 'date': 1000}, **m) if m else None

    def say(self, w):
        self.sent.append(w)
        self.last += 1
        at = self.last
        for m in (self.c.get('bots') or {}).get(w, []):
            self.last += 1
            self.box.append(dict({'chat': '777', 'id': self.last, 'date': 1000}, **m))
        return at

    def now(self):
        return self.t

    async def sleep(self, s):
        self.t += s

    def press_ok(self, label):
        return True

    async def get(self, chat, ids):
        if chat not in self.c['chats']:
            raise ValueError('CHANNEL_PRIVATE')
        return [m for m in (self.mk(chat, i) for i in ids) if m]

    async def comments(self, chat, i, one):
        return self.c['comments']['%s:%s' % (chat, i)]

    async def page(self, x):
        return self.c['pages'][x['url']]

    async def read(self, m, off, size):
        b = HEAD[m['file'].get('head') or 'none'] if not off else b''
        return b + b'\0' * (size - len(b))

    async def bot_ok(self, name, press):
        return self.c.get('known') is not False

    async def send(self, bot, w):
        return self.say(w)

    async def since(self, bot, i):
        return [m for m in self.box if m['id'] > i]

    async def press(self, bot, m, b):
        self.say(b['d'])


async def main():
    D = load('cases.json')
    for c in D['cases']:
        w, word = World(c), c.get('rank')
        r = await F.extract(w.mk(*c['start']), w, {'want': c.get('want'), 'rank': (lambda l: 0.9 if word in l.lower() else 0) if word else None})
        eq([f['name'] for f in r['files']], c['files'], c['n'])
        for k in ('why', 'join'):
            if c.get(k):
                eq(r[k], c[k], c['n'] + ': ' + k)
        if 'sent' in c:
            eq(w.sent, c['sent'], c['n'] + ': sent')
        if c.get('others'):
            eq([x['kind'] for x in r['others']], c['others'], c['n'] + ': others')
        f = r['files'][0] if r['files'] else {}
        if c.get('sequence'):
            eq([x['id'] for x in f.get('sequence') or []], c['sequence'], c['n'] + ': order')
        if c.get('segs'):
            eq([[x['id'], x['off'], x['len']] for x in f.get('segs') or []], c['segs'], c['n'] + ': ranges')
        if c.get('steps'):
            eq(len(r['steps']) <= c['steps'], True, c['n'] + ': steps')
    for c in D['merge']:
        r = F.merge_parts([{'chat_id': -1, 'msg_id': x[0], 'file': x[1], 'caption': x[2], 'duration': x[3], 'size': 1} for x in c['in']], c['runtime'], c['movie'])
        eq([[y['id'] for y in x['sequence']] if x.get('sequence') else x['msg_id'] for x in r], c['out'], 'merge: ' + c['n'])
    A = load('archives.json')
    for k, rows in A['sets'].items():
        v = [base64.b64decode(x) for x in rows]

        async def rd(i, o, size):
            return v[i][o:o + size]
        r = await F.probe([len(x) for x in v], rd, F.VIDEO)
        eq(r['why'], WHY.get(k, ''), k)
        if k not in WHY:
            got = b''.join(v[i][o:o + s] for i, o, s in (r['entries'][0]['segs'] if r['entries'] else []))
            eq(hashlib.sha256(got).hexdigest(), A['sha'], k + ': the bytes of the film')


asyncio.run(main())
print('forms (Kodi): %d checks, %d failures' % (n[0], bad[0]))
sys.exit(1 if bad[0] else 0)
