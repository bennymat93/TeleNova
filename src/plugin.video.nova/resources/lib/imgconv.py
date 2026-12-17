# -*- coding: utf-8 -*-
"""V7.1 (4ז): pictures for the AI search on Kodi, standard library only (zlib / struct), Python 3.8.

sniff(data)        -> kind ('jpeg', 'png', 'gif', 'webp', 'heic', 'heif', 'avif', 'bmp', 'ico', 'tiff', 'jxl', 'raw', 'psd', ...)
bmp_to_png(data)   -> PNG bytes (uncompressed 24 / 32-bit, 8-bit palette, RLE8)
gif_to_png(data)   -> PNG bytes of the first frame (LZW, interlace, transparency on white)
extract_jpeg(data) -> the largest embedded JPEG (camera RAW / PSD previews) or None
for_gemini(data)   -> (mime, bytes) ready for Gemini inline_data; raises ValueError('fmt:<kind>')
"""
import struct
import zlib

GEMINI_RAW = {'jpeg': 'image/jpeg', 'png': 'image/png', 'webp': 'image/webp', 'heic': 'image/heic', 'heif': 'image/heif'}
# tried raw with their own type; Gemini acceptance is not verified (design_aisearch §8) - a 400 becomes fmt_no
TRY_RAW = {'tiff': 'image/tiff', 'avif': 'image/avif', 'jxl': 'image/jxl', 'ico': 'image/x-icon'}


def sniff(b):
    b = bytes(b or b'')
    if len(b) < 4:
        return 'unknown'
    if b[:3] == b'\xff\xd8\xff':
        return 'jpeg'
    if b[:4] == b'\x89PNG':
        return 'png'
    if b[:4] == b'GIF8':
        return 'gif'
    if b[:4] == b'RIFF' and b[8:12] == b'WEBP':
        return 'webp'
    if b[4:8] == b'ftyp':
        brands = [b[i:i + 4] for i in range(8, min(len(b), 64), 4) if i != 12]
        if b'avif' in brands or b'avis' in brands:
            return 'avif'
        if any(x in brands for x in (b'heic', b'heix', b'hevc', b'hevx', b'heim', b'heis')):
            return 'heic'
        if b'mif1' in brands or b'msf1' in brands:
            return 'heif'
        if b'crx ' in brands:
            return 'raw'
        return 'video'
    if b[:2] == b'BM' and len(b) > 26:
        return 'bmp'
    if b[:4] in (b'\x00\x00\x01\x00', b'\x00\x00\x02\x00'):
        return 'ico'
    if b[:4] in (b'II*\x00', b'MM\x00*'):
        return 'raw' if b[8:10] == b'CR' else 'tiff'
    if b[:4] in (b'IIRO', b'IIRS', b'IIU\x00') or b[:15] == b'FUJIFILMCCD-RAW':
        return 'raw'
    if b[:2] == b'\xff\x0a' or b[4:8] == b'JXL ':
        return 'jxl'
    if b[:4] == b'8BPS':
        return 'psd'
    if b[:4] == b'%PDF':
        return 'pdf'
    return 'unknown'


def _png(w, h, rows):
    """rows: list of bytes, each w*3 RGB"""
    raw = b''.join(b'\x00' + bytes(r) for r in rows)

    def chunk(t, d):
        return struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    return (b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0)) +
            chunk(b'IDAT', zlib.compress(raw, 6)) + chunk(b'IEND', b''))


def png_pixels(png):
    """the RGB rows of a PNG made by _png (filter 0 only) - for the tests"""
    pos, idat, w, h = 8, b'', 0, 0
    while pos < len(png):
        ln, t = struct.unpack('>I4s', png[pos:pos + 8])
        d = png[pos + 8:pos + 8 + ln]
        if t == b'IHDR':
            w, h = struct.unpack('>II', d[:8])
        elif t == b'IDAT':
            idat += d
        pos += 12 + ln
    raw = zlib.decompress(idat)
    st = w * 3 + 1
    return w, h, [raw[i * st + 1:(i + 1) * st] for i in range(h)]


def bmp_to_png(b):
    b = bytes(b)
    if b[:2] != b'BM' or len(b) < 54:
        raise ValueError('bad_file')
    off = struct.unpack('<I', b[10:14])[0]
    hs = struct.unpack('<I', b[14:18])[0]
    w, h = struct.unpack('<ii', b[18:26])
    bpp, comp = struct.unpack('<H', b[28:30])[0], struct.unpack('<I', b[30:34])[0]
    top = h < 0
    h = abs(h)
    if w <= 0 or h <= 0 or w * h > 60000000:
        raise ValueError('bad_file')
    pal = []
    if bpp <= 8:
        n = struct.unpack('<I', b[46:50])[0] or (1 << bpp)
        p0 = 14 + hs
        pal = [(b[p0 + i * 4 + 2], b[p0 + i * 4 + 1], b[p0 + i * 4]) for i in range(n) if p0 + i * 4 + 3 <= len(b)]
    rows = []
    pb = [bytes(p) for p in pal]                    # 11.12.0: each palette entry as ready RGB bytes
    if comp in (0, 3) and bpp in (24, 32):
        bp = bpp // 8
        stride = (w * bp + 3) & ~3
        for y in range(h):
            s = off + y * stride
            line = b[s:s + w * bp]
            if len(line) < w * bp:
                raise ValueError('bad_file')
            # 11.12.0: BGR(A) -> RGB by slices (a byte-by-byte generator took ~0.5 s for 1080p here, seconds on a TV box)
            row = bytearray(w * 3)
            row[0::3], row[1::3], row[2::3] = line[2::bp], line[1::bp], line[0::bp]
            rows.append(bytes(row))
    elif comp == 0 and bpp == 8:
        stride = (w + 3) & ~3
        for y in range(h):
            line = b[off + y * stride:off + y * stride + w]
            if len(line) < w:
                raise ValueError('bad_file')
            rows.append(b''.join([pb[i] for i in line]))
    elif comp == 1 and bpp == 8:                    # RLE8
        grid = [[0] * w for _ in range(h)]
        x = y = 0
        i = off
        while i + 1 < len(b) and y < h:
            c, v = b[i], b[i + 1]
            i += 2
            if c:
                for _ in range(c):
                    if x < w:
                        grid[y][x] = v
                    x += 1
            elif v == 0:
                x, y = 0, y + 1
            elif v == 1:
                break
            elif v == 2:
                x, y = x + b[i], y + b[i + 1]
                i += 2
            else:
                for k in range(v):
                    if x < w:
                        grid[y][x] = b[i + k]
                    x += 1
                i += v + (v & 1)
        rows = [b''.join([pb[p] for p in r]) for r in grid]
    else:
        raise ValueError('fmt:bmp')
    if not top:
        rows.reverse()
    return _png(w, h, rows)


def _lzw_gif(data, min_size):
    clear, end = 1 << min_size, (1 << min_size) + 1
    size = min_size + 1
    table = [bytes([i]) for i in range(clear)] + [b'', b'']
    out = bytearray()
    prev = None
    bitpos, nbits = 0, len(data) * 8
    while bitpos + size <= nbits:
        # 11.12.0: the code read from (at most) three bytes at once, not bit by bit (90 % of a GIF's time)
        at = bitpos >> 3
        code = (int.from_bytes(data[at:at + 3], 'little') >> (bitpos & 7)) & ((1 << size) - 1)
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


def gif_to_png(b):
    b = bytes(b)
    if b[:4] != b'GIF8' or len(b) < 13:
        raise ValueError('bad_file')
    flags, bg = b[10], b[11]
    pos = 13
    gct = []
    if flags & 0x80:
        n = 2 << (flags & 7)
        gct = [tuple(b[pos + i * 3:pos + i * 3 + 3]) for i in range(n)]
        pos += n * 3
    trans = None
    while pos < len(b):
        t = b[pos]
        if t == 0x21:                                   # an extension: graphic control gives the transparent index
            label = b[pos + 1]
            pos += 2
            while pos < len(b) and b[pos]:
                blk = b[pos + 1:pos + 1 + b[pos]]
                if label == 0xF9 and len(blk) >= 4 and blk[0] & 1:
                    trans = blk[3]
                pos += 1 + b[pos]
            pos += 1
        elif t == 0x2C:
            x0, y0, w, h, f = struct.unpack('<HHHHB', b[pos + 1:pos + 10])
            pos += 10
            ct = gct
            if f & 0x80:
                n = 2 << (f & 7)
                ct = [tuple(b[pos + i * 3:pos + i * 3 + 3]) for i in range(n)]
                pos += n * 3
            min_size = b[pos]
            pos += 1
            data = bytearray()
            while pos < len(b) and b[pos]:
                data += b[pos + 1:pos + 1 + b[pos]]
                pos += 1 + b[pos]
            idx = _lzw_gif(bytes(data), min_size)
            if w <= 0 or h <= 0 or len(idx) < w * h:
                idx = idx + bytes(w * h - len(idx)) if w > 0 and h > 0 else idx
            order = list(range(h))
            if f & 0x40:                                # interlaced rows
                order = list(range(0, h, 8)) + list(range(4, h, 8)) + list(range(2, h, 4)) + list(range(1, h, 2))
            grid = [None] * h
            for i, yy in enumerate(order):
                grid[yy] = idx[i * w:(i + 1) * w]
            # 11.12.0: one ready RGB entry per index (transparent / outside the table = white), joined per row
            white = bytes((255, 255, 255))
            tbl = [white if i == trans or i >= len(ct) else bytes(ct[i]) for i in range(256)]
            rows = [b''.join([tbl[p] for p in r]) for r in grid]
            return _png(w, h, rows)
        else:
            break
    raise ValueError('bad_file')


def extract_jpeg(b, min_bytes=20000):
    b = bytes(b)
    best = None
    i = b.find(b'\xff\xd8\xff')
    while i >= 0:
        j = i + 2
        ok = False
        while j + 4 < len(b) and b[j] == 0xFF:
            mk = b[j + 1]
            if mk == 0xD8 or 0xD0 <= mk <= 0xD7 or mk == 0x01:
                j += 2
                continue
            ln = struct.unpack('>H', b[j + 2:j + 4])[0]
            j += 2 + ln
            if mk == 0xDA:
                ok = True
                break
        k = b.find(b'\xff\xd9', j) if ok else -1
        if k > 0:
            if k + 2 - i >= min_bytes and (best is None or k + 2 - i > best[1] - best[0]):
                best = (i, k + 2)
            i = b.find(b'\xff\xd8\xff', k + 2)
        else:
            i = b.find(b'\xff\xd8\xff', i + 3)
    return b[best[0]:best[1]] if best else None


def for_gemini(b):
    """-> (mime, bytes) for Gemini inline_data, or ValueError('fmt:<kind>')"""
    k = sniff(b)
    if k in GEMINI_RAW:
        return GEMINI_RAW[k], bytes(b)
    if k == 'bmp':
        return 'image/png', bmp_to_png(b)
    if k == 'gif':
        return 'image/png', gif_to_png(b)
    if k in ('raw', 'psd'):
        j = extract_jpeg(b)
        if j:
            return 'image/jpeg', j
        raise ValueError('fmt:' + k)
    if k in TRY_RAW:
        return TRY_RAW[k], bytes(b)
    raise ValueError('fmt:' + k)
