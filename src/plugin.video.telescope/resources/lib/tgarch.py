# -*- coding: utf-8 -*-
"""V10 FORMS: the film inside archive volumes or slices, as byte ranges (twin: probe() in web/tgforms.js).
Only stored (uncompressed) entries of zip / rar / 7z can be played by offset; the rest is named: compressed, password ..."""
import binascii
import re
import struct

ARCH = ('zip', 'rar', '7z')


class Fail(Exception):
    def __init__(self, why):
        Exception.__init__(self, why)
        self.why = why


def sniff(b):
    if not b or len(b) < 8:
        return ''
    h, t = b[:4], b[4:8]
    if h == b'\x1a\x45\xdf\xa3':
        return 'webm' if b'webm' in b[:64] else 'mkv'
    if t == b'ftyp':
        return 'mov' if b[8:10] == b'qt' else '' if b[8:12] in (b'heic', b'avif', b'mif1') or b[8:11] == b'M4A' else 'mp4'
    if t in (b'moov', b'mdat'):
        return 'mp4'
    if h == b'RIFF':
        return 'avi' if b[8:11] == b'AVI' else ''
    if b[:1] == b[188:189] == b[376:377] == b'\x47':
        return 'ts'
    if b[4:5] == b[196:197] == b[388:389] == b'\x47':
        return 'm2ts'
    if h in (b'\x00\x00\x01\xba', b'\x00\x00\x01\xb3'):
        return 'mpg'
    if h[:3] == b'FLV':
        return 'flv'
    return {b'0&\xb2u': 'wmv', b'Rar!': 'rar', b'PK\x03\x04': 'zip', b'PK\x07\x08': 'zip', b'7z\xbc\xaf': '7z'}.get(h, '')


class _Cur(object):
    def __init__(self, b, p=0):
        self.b, self.p = b, p

    def left(self):
        return len(self.b) - self.p

    def raw(self, n):
        if self.p + n > len(self.b):
            raise Fail('broken')
        r = self.b[self.p:self.p + n]
        self.p += n
        return r

    def le(self, n):
        return int.from_bytes(self.raw(n), 'little')

    def vint(self):
        v = 0
        for i in range(10):
            x = self.le(1)
            v |= (x & 127) << (7 * i)
            if x < 128:
                return v
        raise Fail('broken')

    def num(self):
        f, v, k = self.le(1), 0, 0x80
        for i in range(8):
            if not f & k:
                return v + ((f & (k - 1)) << (8 * i))
            v += self.le(1) << (8 * i)
            k >>= 1
        return v


class _Vols(object):
    def __init__(self, vols, rd):
        self.vols, self.rd, self.at, self.total = vols, rd, [], 0
        for s in vols:
            self.at.append(self.total)
            self.total += s

    def segs(self, off, n):
        if off < 0 or off + n > self.total:
            raise Fail('incomplete')
        out = []
        for v, size in enumerate(self.vols):
            if n > 0 and off < self.at[v] + size:
                o = off - self.at[v]
                k = min(n, size - o)
                out.append((v, o, k))
                off, n = off + k, n - k
        return out

    async def read(self, off, n):
        out = b''
        for v, o, k in self.segs(off, n):
            out += await self.rd(v, o, k)
        return out


def _utf(b):
    return b.decode('utf-8', 'replace')


async def _zip_list(V, vols):
    n = min(V.total, 65577)
    tail = await V.read(V.total - n, n)
    e = tail.rfind(b'PK\x05\x06', 0, max(0, n - 18))
    if e < 0:
        raise Fail('incomplete')
    c = _Cur(tail, e + 4)
    spanned = c.le(2) == len(vols) - 1 and len(vols) > 1
    disk = c.le(2)
    c.le(2)
    total, size, off = c.le(2), c.le(4), c.le(4)

    def g(d, o):
        return (V.at[d] if d < len(V.at) else 0) + o if spanned else o
    if e >= 20 and tail[e - 20:e - 16] == b'PK\x06\x07' and (off == 0xffffffff or total == 0xffff or size == 0xffffffff):
        c = _Cur(tail, e - 16)
        d = c.le(4)
        c = _Cur(await V.read(g(d, c.le(8)), 56), 20)
        disk = c.le(4)
        c.le(8)
        total, size, off = c.le(8), c.le(8), c.le(8)
    if size > 4e6:
        raise Fail('broken')
    out, c = [], _Cur(await V.read(g(disk, off), size))
    for _ in range(total):
        if c.le(4) != 0x02014b50:
            raise Fail('broken')
        c.le(4)
        fl, method = c.le(2), c.le(2)
        c.le(8)
        pack, real, nl, xl, cl, d = c.le(4), c.le(4), c.le(2), c.le(2), c.le(2), c.le(2)
        c.le(6)
        lo = c.le(4)
        name, x = _utf(c.raw(nl)), _Cur(c.raw(xl))
        c.raw(cl)
        while x.left() >= 4:
            i, k = x.le(2), x.le(2)
            z = _Cur(x.raw(min(k, x.left())))
            if i == 1:
                if real == 0xffffffff:
                    real = z.le(8)
                if pack == 0xffffffff:
                    pack = z.le(8)
                if lo == 0xffffffff:
                    lo = z.le(8)
                if d == 0xffff:
                    d = z.le(4)

        async def segs(at=g(d, lo), size=real):
            h = _Cur(await V.read(at, 30))
            if h.le(4) != 0x04034b50:
                raise Fail('broken')
            h.p = 26
            return V.segs(at + 30 + h.le(2) + h.le(2), size)
        out.append({'name': name, 'size': real, 'segs': segs,
                    'why': 'password' if fl & 1 else 'compressed' if method else 'broken' if pack != real else ''})
    return out


async def _rar_list(vols, rd):
    files = {}
    for v, vsize in enumerate(vols):
        base, b = 0, await rd(v, 0, min(16384, vsize))
        if b[:6] != b'Rar!\x1a\x07':
            raise Fail('broken')
        five = b[6] == 1
        pos = 8 if five else 7
        for _ in range(400):
            if pos + 7 > vsize:
                break
            if pos - base + 2048 > len(b) and base + len(b) < vsize:
                base, b = pos, await rd(v, pos, min(16384, vsize - pos))
            c = _Cur(b, pos - base)
            p0, name, size, why, before, after, isdir, data = c.p, '', 0, '', False, False, False, 0
            if five:
                c.le(4)
                hs = c.vint()
                end = c.p + hs
                head, typ, f = end - p0, c.vint(), c.vint()
                xs = c.vint() if f & 1 else 0
                if f & 2:
                    data = c.vint()
                if typ == 4:
                    raise Fail('password')
                if typ == 5:
                    break
                if typ == 2:
                    ff, size = c.vint(), c.vint()
                    c.vint()
                    if ff & 2:
                        c.le(4)
                    if ff & 4:
                        c.le(4)
                    ci = c.vint()
                    c.vint()
                    name, isdir = _utf(c.raw(c.vint())), bool(ff & 1)
                    if (ci >> 7) & 7:
                        why = 'compressed'
                    if xs > end:
                        raise Fail('broken')
                    x = _Cur(b, end - xs)
                    while xs and x.p < end:
                        s = x.vint()
                        q = x.p
                        if x.vint() == 1:
                            why = 'password'
                        x.p = q + s
                    before, after = bool(f & 8), bool(f & 16)
            else:
                c.le(2)
                typ, f, head = c.le(1), c.le(2), c.le(2)
                if head < 7:
                    raise Fail('broken')
                if typ == 0x73 and f & 0x80:
                    raise Fail('password')
                if typ == 0x7b:
                    break
                if typ in (0x74, 0x7a):
                    data, size = c.le(4), c.le(4)
                    c.le(10)
                    me, nl = c.le(1), c.le(2)
                    c.le(4)
                    if f & 0x100:
                        data += c.le(4) << 32
                        size += c.le(4) << 32
                    name = _utf(c.raw(nl)).split('\0')[0]
                    why = 'password' if f & 4 else 'compressed' if me != 0x30 else ''
                    before, after, isdir = bool(f & 1), bool(f & 2), (f & 0xe0) == 0xe0
                elif f & 0x8000:
                    data = c.le(4)
            at = pos + head
            if at + data > vsize:
                raise Fail('incomplete')
            if typ == (2 if five else 0x74) and not isdir:
                k = files.setdefault(name, {'name': name, 'size': size, 'why': why, 'list': [], 'open': False, 'ok': True})
                if before != k['open']:
                    k['ok'] = False
                k['list'].append((v, at, data))
                k['open'] = after
            pos = at + data
    out = []
    for f in files.values():
        async def segs(rows=f['list']):
            return rows
        bad = not f['ok'] or f['open'] or sum(x[2] for x in f['list']) != f['size']
        out.append({'name': f['name'], 'size': f['size'], 'why': f['why'] or ('incomplete' if bad else ''), 'segs': segs})
    return out


def _lzma(src, props, size):
    """7-Zip packs its file list with LZMA even when the films inside are stored"""
    try:
        import lzma                              # (not in every Kodi build)
    except ImportError:
        raise Fail('unsupported')
    try:
        out = lzma.LZMADecompressor(lzma.FORMAT_ALONE).decompress(props[:5] + struct.pack('<Q', size) + src, size)
    except (lzma.LZMAError, MemoryError, EOFError):
        raise Fail('broken')
    if len(out) != size:
        raise Fail('broken')
    return out


def _bits(c, n):
    if n > c.left() * 8:
        raise Fail('broken')
    r, x = [], 0
    for i in range(n):
        if not i & 7:
            x = c.le(1)
        r.append(bool(x & (0x80 >> (i & 7))))
    return r


def _digests(c, n):
    if n > 200000:
        raise Fail('broken')
    d = [True] * n if c.le(1) else _bits(c, n)
    for x in d:
        if x:
            c.le(4)
    return d


def _folder(c):
    f = {'coders': [], 'sizes': [], 'crc': False, 'subs': None}
    ins = outs = 0
    for _j in range(min(c.num(), 33)):
        fl = c.le(1)
        cid, a, o = binascii.hexlify(c.raw(fl & 15)).decode(), 1, 1
        if fl & 16:
            a, o = c.num(), c.num()
        f['coders'].append({'id': cid, 'props': c.raw(c.num()) if fl & 32 else b''})
        ins, outs = ins + a, outs + o
    if not f['coders'] or outs > 64 or ins > 64 or outs < 1:
        raise Fail('broken')
    for _j in range(2 * (outs - 1)):
        c.num()
    f['outs'], f['packs'] = outs, ins - outs + 1
    if f['packs'] > 1:
        for _j in range(f['packs']):
            c.num()
    return f


def _streams(c):
    r = {'pos': 0, 'pack': [], 'folders': []}
    fs, n = r['folders'], 0
    t = c.num()
    while t:
        if t == 6:
            r['pos'] = c.num()
            cnt, k = c.num(), c.num()
            while k:
                if k == 9:
                    for _ in range(cnt):
                        r['pack'].append(c.num())
                elif k == 10:
                    _digests(c, cnt)
                else:
                    raise Fail('broken')
                k = c.num()
        elif t == 7:
            if c.num() != 11:
                raise Fail('broken')
            n = c.num()
            if c.le(1) or n > 100000:
                raise Fail('broken')
            for _ in range(n):
                fs.append(_folder(c))
            k = c.num()
            while k:
                if k == 12:
                    for f in fs:
                        for _ in range(f['outs']):
                            f['sizes'].append(c.num())
                elif k == 10:
                    for f, x in zip(fs, _digests(c, n)):
                        f['crc'] = x
                else:
                    raise Fail('broken')
                k = c.num()
        elif t == 8:
            cnt, k = [1] * len(fs), c.num()
            if k == 13:
                cnt, k = [c.num() for _ in fs], c.num()
            if sum(cnt) > 200000 or any(not f['sizes'] for f in fs):
                raise Fail('broken')
            for f, m in zip(fs, cnt):
                f['subs'], left = [], f['sizes'][-1]
                for _j in range(m - 1):
                    z = c.num() if k == 9 else 0
                    f['subs'].append(z)
                    left -= z
                if m:
                    f['subs'].append(left)
            if k == 9:
                k = c.num()
            while k:
                if k != 10:
                    raise Fail('broken')
                _digests(c, sum(0 if m == 1 and f['crc'] else m for f, m in zip(fs, cnt)))
                k = c.num()
        else:
            raise Fail('broken')
        t = c.num()
    return r


def _why(f):
    if any(x['id'] == '06f10701' for x in f['coders']):
        return 'password'
    return '' if len(f['coders']) == 1 and f['coders'][0]['id'] == '00' else 'compressed'


async def _seven_list(V):
    s = _Cur(await V.read(0, 32), 12)
    no, ns = s.le(8), s.le(8)
    if ns > 4e6:
        raise Fail('broken')
    b = await V.read(32 + no, ns)
    for _turn in range(4):
        c = _Cur(b)
        t = c.num()
        if t == 0x17:
            r = _streams(c)
            if not r['folders'] or not r['pack'] or not r['folders'][0]['sizes'] or r['pack'][0] > 4e6:
                raise Fail('broken')
            f = r['folders'][0]
            w = _why(f)
            if w == 'password':
                raise Fail('password')
            if w and (len(f['coders']) > 1 or f['coders'][0]['id'] != '030101' or f['sizes'][0] > 4e6):
                raise Fail('unsupported')
            src = await V.read(32 + r['pos'], r['pack'][0])
            b = _lzma(src, f['coders'][0]['props'], f['sizes'][0]) if w else src
            continue
        if t != 1:
            raise Fail('broken')
        r, empty, names = {'pos': 0, 'pack': [], 'folders': []}, [], []
        k = c.num()
        while k:
            if k == 4:
                r = _streams(c)
            elif k == 5:
                n, p = c.num(), c.num()
                while p:
                    d = _Cur(c.raw(c.num()))
                    if p == 17:
                        if d.le(1):
                            raise Fail('broken')
                        names = d.b[1:].decode('utf-16-le', 'replace').split('\0')[:-1]
                    elif p == 14:
                        empty = _bits(d, n)
                    p = c.num()
            else:
                raise Fail('broken')
            k = c.num()
        real = [x for i, x in enumerate(names) if i >= len(empty) or not empty[i]]
        out, fi, pk, off = [], 0, 0, 32 + r['pos']
        for f in r['folders']:
            o = off
            for z in f['subs'] if f['subs'] is not None else f['sizes'][-1:]:
                async def segs(at=o, n=z):
                    return V.segs(at, n)
                out.append({'name': real[fi] if fi < len(real) else '', 'size': z, 'why': _why(f), 'segs': segs})
                fi, o = fi + 1, o + z
            off += sum(r['pack'][pk:pk + f['packs']])
            pk += f['packs']
        return out
    raise Fail('broken')


async def probe(vols, read, video):
    """vols: [size]; rd(volume, offset, length) -> bytes; video: the extensions that count
    -> {'entries': [{name, ext, size, segs: [(volume, offset, length)]}], 'why', 'sequence'}
    why = compressed | password | incomplete | broken | unsupported | novideo | unknown"""
    left = [80 + 4 * len(vols), 24000000]          # a list of files is small: an archive that makes us read on and on is left alone

    async def rd(v, off, n):
        left[0] -= 1
        left[1] -= n
        if min(left) < 0:
            raise Fail('limit')
        return await read(v, off, n)
    V = _Vols(vols, rd)

    def ext(n):
        m = re.search(r'\.([a-z0-9]{1,7})$', n.strip(), re.I)
        return m.group(1).lower() if m else ''
    try:
        kind = sniff(await rd(0, 0, min(4096, vols[0])))
        if not kind:
            return {'entries': [], 'why': 'unknown'}
        if kind not in ARCH:
            # whole films one after another (cd1 / cd2) or one film cut into pieces: the start of the second piece tells
            second = sniff(await rd(1, 0, min(4096, vols[1]))) if len(vols) > 1 else ''
            if second and second not in ARCH and not (kind == second and kind in ('ts', 'mpg')):
                return {'entries': [], 'why': '', 'sequence': True, 'ext': kind}
            return {'entries': [{'name': '', 'ext': kind, 'size': V.total, 'segs': V.segs(0, V.total)}], 'why': ''}
        rows = await (_zip_list(V, vols) if kind == 'zip' else _seven_list(V) if kind == '7z' else _rar_list(vols, rd))
        vids = sorted((e for e in rows if ext(e['name']) in video
                       and not re.search(r'(?:^|[/\\._ -])sample(?:[._ -]|$)', e['name'], re.I)), key=lambda e: -e['size'])
        out = []
        for e in [x for x in vids if not x['why']][:60]:
            out.append({'name': re.split(r'[/\\]', e['name'])[-1], 'ext': ext(e['name']), 'size': e['size'], 'segs': await e['segs']()})
        return {'entries': out, 'why': '' if out else vids[0]['why'] if vids else 'novideo'}
    except Fail as exc:
        return {'entries': [], 'why': exc.why}
