# -*- coding: utf-8 -*-
"""11.12.0: Kodi performance on weak boxes - nova imgconv.py (the AI search picture step).

BMP 24 / 32-bit rows are built by slices, the palette paths (8-bit, RLE8) and the GIF rows from ready RGB entries, and
the GIF LZW reads each code from three bytes at once. The pixels must be exactly those of the byte-by-byte versions
(kept below as the reference), on random pictures of every kind, and a 1920x1080 BMP must convert well under the old
time. Python 3.8, no Kodi. Ends with "t_perf_kodi_1112 OK"."""
import importlib.util
import os
import random
import struct
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
LIB = os.path.join(HERE, '..', 'plugin.video.nova', 'resources', 'lib')
spec = importlib.util.spec_from_file_location('imgconv', os.path.join(LIB, 'imgconv.py'))
imgconv = importlib.util.module_from_spec(spec)
spec.loader.exec_module(imgconv)
SRC = open(os.path.join(LIB, 'imgconv.py'), encoding='utf-8').read()
n = 0


def ok(c, what):
    global n
    if not c:
        print('FAIL ' + what)
        sys.exit(1)
    n += 1


rnd = random.Random(1112)


def rbytes(k):
    return bytes(rnd.getrandbits(8) for _ in range(k))


def bmp(w, h, bpp, pal=None, data=None, comp=0, top=False):
    if data is None:
        stride = (w * bpp // 8 + 3) & ~3
        data = rbytes(stride * h)
    paln = b''.join(bytes((b, g, r, 0)) for r, g, b in (pal or []))
    off = 54 + len(paln)
    hdr = b'BM' + struct.pack('<IHHI', off + len(data), 0, 0, off)
    hdr += struct.pack('<IiiHHIIiiII', 40, w, -h if top else h, 1, bpp, comp, len(data), 0, 0, len(pal or []), 0)
    return hdr + paln + data


# ---- the reference: the byte-by-byte rows of 11.11 and before
def ref_bmp_rows(b):
    off = struct.unpack('<I', b[10:14])[0]
    hs = struct.unpack('<I', b[14:18])[0]
    w, h = struct.unpack('<ii', b[18:26])
    bpp, comp = struct.unpack('<H', b[28:30])[0], struct.unpack('<I', b[30:34])[0]
    top = h < 0
    h = abs(h)
    pal = []
    if bpp <= 8:
        k = struct.unpack('<I', b[46:50])[0] or (1 << bpp)
        p0 = 14 + hs
        pal = [(b[p0 + i * 4 + 2], b[p0 + i * 4 + 1], b[p0 + i * 4]) for i in range(k) if p0 + i * 4 + 3 <= len(b)]
    rows = []
    if comp in (0, 3) and bpp in (24, 32):
        bp = bpp // 8
        stride = (w * bp + 3) & ~3
        for y in range(h):
            line = b[off + y * stride:off + y * stride + w * bp]
            rows.append(bytes(v for x in range(w) for v in (line[x * bp + 2], line[x * bp + 1], line[x * bp])))
    elif comp == 0 and bpp == 8:
        stride = (w + 3) & ~3
        for y in range(h):
            line = b[off + y * stride:off + y * stride + w]
            rows.append(bytes(v for i in line for v in pal[i]))
    if not top:
        rows.reverse()
    return w, h, rows


def ref_lzw(data, min_size):
    clear, end = 1 << min_size, (1 << min_size) + 1
    size = min_size + 1
    table = [bytes([i]) for i in range(clear)] + [b'', b'']
    out = bytearray()
    prev = None
    bitpos, nbits = 0, len(data) * 8
    while bitpos + size <= nbits:
        code = 0
        for k in range(size):
            if data[(bitpos + k) >> 3] >> ((bitpos + k) & 7) & 1:
                code |= 1 << k
        bitpos += size
        if code == clear:
            size = min_size + 1
            table = [bytes([i]) for i in range(clear)] + [b'', b'']
            prev = None
            continue
        if code == end:
            break
        if code < len(table):
            e = table[code]
            if prev is not None:
                table.append(prev + e[:1])
        elif prev is not None:
            e = prev + prev[:1]
            table.append(e)
        else:
            break
        out += e
        prev = e
        if len(table) == (1 << size) and size < 12:
            size += 1
    return bytes(out)


def lzw_encode(idx, min_size):
    """a plain GIF LZW encoder (clear code first, growing code size, end code) for the test pictures"""
    clear, end = 1 << min_size, (1 << min_size) + 1
    size, table, nxt = min_size + 1, {bytes([i]): i for i in range(clear)}, end + 1
    acc, nacc, out = 0, 0, bytearray()

    def emit(code):
        nonlocal acc, nacc
        acc |= code << nacc
        nacc += size
        while nacc >= 8:
            out.append(acc & 255)
            acc >>= 8
            nacc -= 8
    emit(clear)
    w = b''
    for p in idx:
        wc = w + bytes([p])
        if wc in table:
            w = wc
            continue
        emit(table[w])
        if nxt < 4096:
            table[wc] = nxt
            nxt += 1
            if nxt - 1 == (1 << size) and size < 12:
                size += 1
        else:
            emit(clear)
            size, table, nxt = min_size + 1, {bytes([i]): i for i in range(clear)}, end + 1
        w = bytes([p])
    if w:
        emit(table[w])
    emit(end)
    if nacc:
        out.append(acc & 255)
    return bytes(out)


def gif(w, h, idx, ncol, trans=None, interlace=False):
    bits = max(1, (ncol - 1).bit_length())
    ct = rbytes(3 * (1 << bits))
    data = lzw_encode(idx, max(2, bits))
    blocks = b''.join(bytes([len(data[i:i + 255])]) + data[i:i + 255] for i in range(0, len(data), 255)) + b'\x00'
    ext = b''
    if trans is not None:
        ext = b'\x21\xf9\x04\x01\x00\x00' + bytes([trans]) + b'\x00'
    return (b'GIF89a' + struct.pack('<HHBBB', w, h, 0x80 | (bits - 1), 0, 0) + ct + ext +
            b'\x2c' + struct.pack('<HHHHB', 0, 0, w, h, 0x40 if interlace else 0) + bytes([max(2, bits)]) + blocks + b';'), ct, 13 + len(ct) + len(ext) + 11


# ---- 1. BMP 24 / 32-bit, bottom-up and top-down, odd widths (row padding)
for w, h, bpp, top in ((1, 1, 24, False), (3, 2, 24, False), (7, 5, 32, True), (33, 9, 24, True), (64, 3, 32, False)):
    b = bmp(w, h, bpp, top=top)
    got = imgconv.png_pixels(imgconv.bmp_to_png(b))
    ok(got == ref_bmp_rows(b), 'BMP %dx%d %d-bit%s: the same pixels' % (w, h, bpp, ' top-down' if top else ''))
# ---- 2. BMP 8-bit palette
for w, h in ((1, 1), (5, 3), (17, 4)):
    pal = [tuple(rbytes(3)) for _ in range(256)]
    b = bmp(w, h, 8, pal=pal)
    ok(imgconv.png_pixels(imgconv.bmp_to_png(b)) == ref_bmp_rows(b), 'BMP %dx%d 8-bit palette: the same pixels' % (w, h))
# ---- 3. RLE8: runs, absolute runs, end of line
pal = [tuple(rbytes(3)) for _ in range(4)]
rle = bytes([3, 1, 0, 0, 0, 3, 2, 0, 3, 0, 0, 1])   # row 0: 1 1 1 ; row 1 (absolute): 2 0 3 ; end of bitmap
got = imgconv.png_pixels(imgconv.bmp_to_png(bmp(3, 2, 8, pal=pal, data=rle, comp=1)))
want = [bytes(v for p in r for v in pal[p]) for r in ([2, 0, 3], [1, 1, 1])]
ok(got == (3, 2, want), 'BMP RLE8: runs and absolute runs as before')
# ---- 4. GIF LZW: random pictures, every code size, plain / interlaced / transparent
for w, h, ncol, inter, tr in ((1, 1, 2, False, None), (8, 8, 4, False, 1), (31, 17, 16, True, None), (64, 40, 256, False, 7),
                             (300, 120, 256, True, 0)):
    idx = bytes(rnd.randrange(ncol) for _ in range(w * h))
    g, ct, pos = gif(w, h, idx, ncol, trans=tr, interlace=inter)
    data, p = bytearray(), pos
    while g[p]:
        data += g[p + 1:p + 1 + g[p]]
        p += 1 + g[p]
    ok(imgconv._lzw_gif(bytes(data), g[pos - 1]) == ref_lzw(bytes(data), g[pos - 1]), 'GIF LZW %dx%d %d colours: the same indexes' % (w, h, ncol))
    gw, gh, rows = imgconv.png_pixels(imgconv.gif_to_png(g))
    order = list(range(h))
    if inter:
        order = list(range(0, h, 8)) + list(range(4, h, 8)) + list(range(2, h, 4)) + list(range(1, h, 2))
    grid = [None] * h
    for i, yy in enumerate(order):
        grid[yy] = idx[i * w:(i + 1) * w]
    colours = [ct[i * 3:i * 3 + 3] for i in range(len(ct) // 3)]
    want = [b''.join(b'\xff\xff\xff' if q == tr or q >= len(colours) else colours[q] for q in r) for r in grid]
    ok((gw, gh) == (w, h) and rows == want, 'GIF %dx%d%s%s: the same pixels' % (w, h, ' interlaced' if inter else '', ' transparent' if tr is not None else ''))
# a truncated stream ends where the old reader ended
for cut in (1, 2, 5):
    data = lzw_encode(bytes(rnd.randrange(16) for _ in range(500)), 4)[:-cut]
    ok(imgconv._lzw_gif(data, 4) == ref_lzw(data, 4), 'GIF LZW cut %d bytes short: the same indexes' % cut)
# ---- 5. time: a 1920x1080 24-bit BMP, whole conversion against the old row step alone (~0.45 s on a desktop)
big = bmp(1920, 1080, 24)
t0 = time.time()
imgconv.bmp_to_png(big)
took = time.time() - t0
t0 = time.time()
ref_bmp_rows(big)
old = time.time() - t0
ok(took < old * 0.6, '1920x1080 BMP converts in %.2f s (the old rows alone: %.2f s)' % (took, old))
ok(SRC.count('# 11.12.0:') >= 4, 'the changed spots carry the 11.12.0 mark')
print('t_perf_kodi_1112 OK (%d checks)' % n)
