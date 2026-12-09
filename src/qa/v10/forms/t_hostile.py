# -*- coding: utf-8 -*-
"""V10 FORMS: hostile archives against tgarch.py: each must end fast, with little read. python src/qa/v10/forms/t_hostile.py"""
import asyncio
import os
import struct
import sys
import time
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '..', 'plugin.video.telescope', 'resources'))
from lib.tgarch import probe  # noqa: E402
bad = []


def run(name, sizes, at):
    got, t = [0], time.time()

    async def rd(v, off, n):
        got[0] += n
        if got[0] > 3e8:
            raise ValueError('reads too much')
        return at(v, off, n)
    try:
        r = asyncio.new_event_loop().run_until_complete(probe(sizes, rd, ('mkv',)))
    except ValueError as exc:
        r = {'entries': [str(exc)]}
    if r['entries'] or got[0] > 3.3e7 or time.time() - t > 4:
        bad.append(name)
        print('FAIL', name, got[0], r)


def fixed(head):
    return lambda v, off, n: head[off:off + n].ljust(n, b'\0')


def seven(h):
    return fixed(b'7z\xbc\xaf\x27\x1c\0\4' + b'\0' * 12 + struct.pack('<Q', len(h)) + b'\0' * 4 + h)


BIG = b'\xf0\xff\xff\xff\xff'
RAR = b'Rar!\x1a\x07\0'
block = b'\0\0\x75\0\x80' + struct.pack('<HI', 11, 4000000)
film = b'\0\0\x74\0\x80' + struct.pack('<HII', 37, 3000000000, 3000000000) + b'\0' * 10 + b'\x30' + struct.pack('<HI', 5, 0) + b'a.mkv'
run('7z digests', [10 ** 9], seven(b'\1\4\6\0' + BIG + b'\x0a\1'))
run('7z files in a folder', [10 ** 9], seven(b'\1\4\7\x0b\1\0\1\1\0\x0c\5\0\x08\x0d' + BIG + b'\0\0'))
run('7z packed list as big as the film', [2 * 10 ** 9], seven(b'\x17\6\0\1\x09\xf0' + struct.pack('<I', 1900000000) + b'\0\7\x0b\1\0\1\1\0\x0c\5\0\0'))
run('rar endless small headers', [2 * 10 ** 9] * 300, lambda v, off, n: (block if off else RAR + block).ljust(n, b'\0'))
run('rar file bigger than its volume', [10 ** 6], fixed(RAR + film))
print('hostile (Kodi): 5 checks, %d failures' % len(bad))
sys.exit(1 if bad else 0)
