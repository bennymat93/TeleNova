# -*- coding: utf-8 -*-
"""V7.0 (design D2-Kodi / D3): read the audio of a time range straight from the source, in pure Python, so the
device itself can send it to Gemini (ASR). No decoding: compressed frames are only re-wrapped.

Supported on Kodi: AAC (as ADTS), MP3, Opus (in MKV/WebM, sent as Ogg-less raw is not accepted -> 'opus' is
reported unsupported for now). AC3 / EAC3 / DTS / LATM -> Unsupported (the PC accelerator may take those).

PUBLIC API
    class Unsupported(Exception)               .codec = the codec that cannot be sent
    sniff(head) -> 'ts' | 'mp4' | 'mkv' | 'adts' | 'mp3' | ''
    adts_header(asc, payload_len) -> bytes     AudioSpecificConfig -> 7-byte ADTS header
    ts_audio(data) -> {'codec', 'data', 'pts'} MPEG-TS (HLS segment) -> the first audio PID as ADTS / MP3
    hls_segments(text, base) -> [(url, dur)]   media playlist; hls_audio(text, base) -> url of the audio rendition
                                               or the lowest variant of a master playlist ('' when none)
    mp4_table(read, size) -> table | None      read(offset, n) -> bytes; finds moov (start or end), audio trak
    mp4_ranges(table, t0, t1, gap=262144) -> [(offset, length)]  byte ranges coalesced (gap <= 256 KB)
    mp4_adts(table, t0, t1, read) -> {'codec', 'data', 't0'}
    mkv_audio(data, t_scale_ns=1000000) -> {'codec', 'data', 't0', 'track'}   built on subprobe's EBML reader
    extract(read, size, t0, t1, duration=0) -> {'codec', 'data', 't0', 'mime'}   one call for files
    kodi_url(path) -> (url, headers)           splits Kodi's 'url|Referer=..&User-Agent=..' (kept: UA, Referer,
                                               Origin, Cookie, Authorization); UA defaults to 'TeleNova-ai'
"""
import struct

try:
    from . import subprobe
except (ImportError, ValueError):
    import subprobe

_KEEP = ('user-agent', 'referer', 'origin', 'cookie', 'authorization')


def kodi_url(path):
    """'url|Referer=x&User-Agent=y' -> (url, {header: value}); the stream headers Kodi plays with are kept so the
    audio is read the way the player reads it (hosts that check Referer answer 403 otherwise)"""
    try:
        from urllib.parse import parse_qsl
    except ImportError:                                  # pragma: no cover
        from urlparse import parse_qsl

    url, _, opts = (path or '').partition('|')
    headers = {}
    for k, v in (parse_qsl(opts, keep_blank_values=True) if opts else []):
        if k.strip().lower() in _KEEP and v:
            headers[k.strip()] = v                 # 7.0.1: parse_qsl already decoded it once, as Kodi does
    if not any(k.lower() == 'user-agent' for k in headers):
        headers['User-Agent'] = 'TeleNova-ai'
    return url, headers


MAX_BYTES = 6 * 1048576          # one unit's audio upload cap (inline Gemini request)
MIME = {'aac': 'audio/aac', 'mp3': 'audio/mp3'}


class Unsupported(Exception):
    def __init__(self, codec):
        Exception.__init__(self, 'audio codec not readable on this device: %s' % codec)
        self.codec = codec


def sniff(head):
    h = head or b''
    if len(h) > 376 and h[0:1] == b'\x47' and h[188:189] == b'\x47':
        return 'ts'
    if h[4:8] in (b'ftyp', b'moov', b'styp', b'free', b'mdat'):
        return 'mp4'
    if h[:4] == b'\x1a\x45\xdf\xa3':
        return 'mkv'
    if len(h) > 1 and h[0] == 0xFF and (h[1] & 0xF6) == 0xF0:
        return 'adts'
    if h[:3] == b'ID3' or (len(h) > 1 and h[0] == 0xFF and (h[1] & 0xE0) == 0xE0):
        return 'mp3'
    return ''


def adts_header(asc, n):
    obj = (asc[0] >> 3) or 2
    sri = ((asc[0] & 7) << 1) | (asc[1] >> 7)
    ch = (asc[1] >> 3) & 0xF
    fl = n + 7
    return bytes([0xFF, 0xF1, (((obj - 1) & 3) << 6) | (sri << 2) | (ch >> 2), ((ch & 3) << 6) | (fl >> 11),
                  (fl >> 3) & 0xFF, ((fl & 7) << 5) | 0x1F, 0xFC])


# ------------------------------------------------------------------ MPEG-TS
_TS_CODEC = {0x0F: 'aac', 0x03: 'mp3', 0x04: 'mp3', 0x11: 'latm', 0x81: 'ac3', 0x87: 'eac3', 0x82: 'dts'}


def _ts_payload(pkt):
    afc = (pkt[3] >> 4) & 3
    if afc in (0, 2):
        return b''
    off = 4
    if afc == 3:
        off += 1 + pkt[4]
    return pkt[off:188]


def ts_audio(data, known=None):
    """known = (pid, codec) of the audio found in an earlier piece of the same file (no PMT needed again)"""
    pmt, apid, codec = None, None, ''
    if known:
        apid, codec = known
    pes, first_pts = [], None
    cur = None
    for i in range(0, len(data) - 187, 188):
        pkt = data[i:i + 188]
        if pkt[0] != 0x47:
            continue
        pid = ((pkt[1] & 0x1F) << 8) | pkt[2]
        pusi = bool(pkt[1] & 0x40)
        pl = _ts_payload(pkt)
        if not pl:
            continue
        if pid == 0 and pusi and pmt is None:
            s = pl[1 + pl[0]:]
            slen = ((s[1] & 0x0F) << 8) | s[2]
            for j in range(8, 3 + slen - 4, 4):
                if (s[j] << 8 | s[j + 1]):
                    pmt = ((s[j + 2] & 0x1F) << 8) | s[j + 3]
                    break
        elif pmt is not None and pid == pmt and pusi and apid is None:
            s = pl[1 + pl[0]:]
            slen = ((s[1] & 0x0F) << 8) | s[2]
            j = 12 + (((s[10] & 0x0F) << 8) | s[11])
            end = 3 + slen - 4
            first = None
            while j + 5 <= end:
                st, epid = s[j], ((s[j + 1] & 0x1F) << 8) | s[j + 2]
                if st in _TS_CODEC and first is None:
                    first = (epid, _TS_CODEC[st])
                j += 5 + (((s[j + 3] & 0x0F) << 8) | s[j + 4])
            if first:
                apid, codec = first
        elif apid is not None and pid == apid:
            if pusi and pl[:3] == b'\x00\x00\x01':
                if cur is not None:
                    pes.append(bytes(cur))
                hl = pl[8]
                if first_pts is None and pl[7] & 0x80:
                    p = pl[9:14]
                    first_pts = (((p[0] >> 1) & 7) << 30 | p[1] << 22 | (p[2] >> 1) << 15 | p[3] << 7 | p[4] >> 1) / 90000.0
                cur = bytearray(pl[9 + hl:])
            elif cur is not None:
                cur.extend(pl)
    if cur is not None:
        pes.append(bytes(cur))
    if not codec:
        raise Unsupported('none')
    if codec not in ('aac', 'mp3'):
        raise Unsupported(codec)
    return {'codec': codec, 'data': b''.join(pes), 'pts': first_pts, 'pid': apid}


def _attr(line, name):
    import re
    m = re.search(name + r'="?([^",]*)"?', line)
    return m.group(1) if m else ''


def _join(base, u):
    try:
        from urllib.parse import urljoin
    except ImportError:
        from urlparse import urljoin
    return urljoin(base, u)


def hls_segments(text, base):
    out, dur = [], 0.0
    for line in (text or '').splitlines():
        line = line.strip()
        if line.startswith('#EXTINF:'):
            try:
                dur = float(line[8:].split(',')[0])
            except ValueError:
                dur = 0.0
        elif line and not line.startswith('#'):
            out.append((_join(base, line), dur))
            dur = 0.0
    return out


def hls_audio(text, base):
    """master playlist -> the default audio rendition, else the variant with the lowest BANDWIDTH"""
    audio, low = '', None
    lines = (text or '').splitlines()
    for i, line in enumerate(lines):
        if line.startswith('#EXT-X-MEDIA:') and 'TYPE=AUDIO' in line and 'URI=' in line:
            u = _join(base, _attr(line, 'URI'))
            if not audio or 'DEFAULT=YES' in line:
                audio = u
        elif line.startswith('#EXT-X-STREAM-INF:') and i + 1 < len(lines):
            try:
                bw = int(_attr(line, 'BANDWIDTH') or 0)
            except ValueError:
                bw = 0
            if low is None or bw < low[0]:
                low = (bw, _join(base, lines[i + 1].strip()))
    return audio or (low[1] if low else '')


def hls_window(get, url, t0, t1, _depth=0):
    """HLS (VOD): the audio of [t0, t1) from the playlist at url. get(url) -> bytes. A master playlist is followed
    to its audio rendition / lowest variant. -> {'codec', 'data', 't0'}"""
    text = get(url).decode('utf-8', 'replace')
    if '#EXT-X-STREAM-INF' in text and _depth < 2:
        sub = hls_audio(text, url)
        if not sub:
            raise Unsupported('hls-no-variant')
        return hls_window(get, sub, t0, t1, _depth + 1)
    if '#EXT-X-KEY' in text and 'METHOD=NONE' not in text:
        raise Unsupported('hls-encrypted')
    if '#EXT-X-MAP' in text:
        raise Unsupported('hls-fmp4')                 # fragmented MP4 segments: later
    t, parts, start = 0.0, [], None
    codec = ''
    for seg, dur in hls_segments(text, url):
        if t + dur > t0 and t < t1:
            raw = get(seg)
            kind = sniff(raw)
            if kind == 'ts':
                a = ts_audio(raw)
                codec = a['codec']
                parts.append(a['data'])
            elif kind in ('adts', 'mp3'):
                codec = 'aac' if kind == 'adts' else 'mp3'
                parts.append(raw)
            else:
                raise Unsupported(kind or 'hls-segment')
            if start is None:
                start = t
        t += dur
        if t >= t1 or sum(len(x) for x in parts) > MAX_BYTES:
            break
    if not parts:
        raise Unsupported('hls-empty')
    return {'codec': codec, 'data': b''.join(parts)[:MAX_BYTES], 't0': start or 0.0, 'mime': MIME.get(codec, 'audio/aac')}


# ------------------------------------------------------------------ MP4
def _boxes(b, start, end):
    p = start
    while p + 8 <= end:
        size, typ = struct.unpack('>I4s', b[p:p + 8])
        hdr = 8
        if size == 1:
            size = struct.unpack('>Q', b[p + 8:p + 16])[0]
            hdr = 16
        elif size == 0:
            size = end - p
        if size < hdr:
            return
        yield typ, p + hdr, min(end, p + size)
        p += size


def _child(b, s, e, typ):
    for t, cs, ce in _boxes(b, s, e):
        if t == typ:
            return cs, ce
    return None


def _desc_len(b, p):
    n = 0
    for _ in range(4):
        c = b[p]
        p += 1
        n = (n << 7) | (c & 0x7F)
        if not c & 0x80:
            break
    return n, p


def _asc_from_esds(b, s, e):
    p = s + 4
    while p < e:
        tag = b[p]
        ln, p = _desc_len(b, p + 1)
        if tag == 3:
            flags = b[p + 2]
            p += 3 + (2 if flags & 0x80 else 0) + (2 if flags & 0x20 else 0)
            if flags & 0x40:
                p += 1 + b[p]
        elif tag == 4:
            p += 13
        elif tag == 5:
            return bytes(b[p:p + ln])
        else:
            p += ln
    return b''


def _find_moov(read, size):
    p = 0
    while p + 8 <= size:
        h = read(p, 16)
        if len(h) < 8:
            return None
        sz, typ = struct.unpack('>I4s', h[:8])
        if sz == 1:
            sz = struct.unpack('>Q', h[8:16])[0]
        elif sz == 0:
            sz = size - p
        if typ == b'moov':
            return read(p, sz)
        if sz < 8:
            return None
        p += sz
    return None


def mp4_table(read, size):
    moov = _find_moov(read, size)
    if not moov:
        return None
    for t, s, e in _boxes(moov, 8, len(moov)):
        if t != b'trak':
            continue
        mdia = _child(moov, s, e, b'mdia')
        if not mdia:
            continue
        hdlr = _child(moov, mdia[0], mdia[1], b'hdlr')
        if not hdlr or moov[hdlr[0] + 8:hdlr[0] + 12] != b'soun':
            continue
        mdhd = _child(moov, mdia[0], mdia[1], b'mdhd')
        v = moov[mdhd[0]]
        scale = struct.unpack('>I', moov[mdhd[0] + (20 if v == 1 else 12):][:4])[0]
        minf = _child(moov, mdia[0], mdia[1], b'minf')
        stbl = _child(moov, minf[0], minf[1], b'stbl')
        S, E = stbl
        stsd = _child(moov, S, E, b'stsd')
        entry = stsd[0] + 8
        fmt = moov[entry + 4:entry + 8]
        codec = {b'mp4a': 'aac', b'.mp3': 'mp3', b'ac-3': 'ac3', b'ec-3': 'eac3', b'Opus': 'opus'}.get(fmt, fmt.decode('latin-1'))
        asc = b''
        if codec == 'aac':
            esz = struct.unpack('>I', moov[entry:entry + 4])[0]
            es = _child(moov, entry + 36, entry + esz, b'esds')
            asc = _asc_from_esds(moov, es[0], es[1]) if es else b''
        stsz = _child(moov, S, E, b'stsz')
        fixed, cnt = struct.unpack('>II', moov[stsz[0] + 4:stsz[0] + 12])
        sizes = [fixed] * cnt if fixed else list(struct.unpack('>%dI' % cnt, moov[stsz[0] + 12:stsz[0] + 12 + 4 * cnt]))
        co = _child(moov, S, E, b'stco')
        if co:
            n = struct.unpack('>I', moov[co[0] + 4:co[0] + 8])[0]
            chunks = list(struct.unpack('>%dI' % n, moov[co[0] + 8:co[0] + 8 + 4 * n]))
        else:
            co = _child(moov, S, E, b'co64')
            n = struct.unpack('>I', moov[co[0] + 4:co[0] + 8])[0]
            chunks = list(struct.unpack('>%dQ' % n, moov[co[0] + 8:co[0] + 8 + 8 * n]))
        sc = _child(moov, S, E, b'stsc')
        n = struct.unpack('>I', moov[sc[0] + 4:sc[0] + 8])[0]
        stsc = [struct.unpack('>III', moov[sc[0] + 8 + 12 * i:sc[0] + 20 + 12 * i]) for i in range(n)]
        tt = _child(moov, S, E, b'stts')
        n = struct.unpack('>I', moov[tt[0] + 4:tt[0] + 8])[0]
        stts = [struct.unpack('>II', moov[tt[0] + 8 + 8 * i:tt[0] + 16 + 8 * i]) for i in range(n)]
        # samples -> (offset, size, time)
        samples, si = [], 0
        for ci, off in enumerate(chunks):
            per = 0
            for k, (first, spc, _) in enumerate(stsc):
                if ci + 1 >= first:
                    per = spc
            for _ in range(per):
                if si >= len(sizes):
                    break
                samples.append([off, sizes[si], 0.0])
                off += sizes[si]
                si += 1
        t, si = 0, 0
        for count, delta in stts:
            for _ in range(count):
                if si < len(samples):
                    samples[si][2] = t / float(scale or 1)
                si += 1
                t += delta
        return {'codec': codec, 'asc': asc, 'scale': scale, 'samples': samples}
    return None


def _pick(table, t0, t1):
    return [s for s in table['samples'] if t0 <= s[2] < t1]


def mp4_ranges(table, t0, t1, gap=262144):
    out = []
    for off, n, _ in sorted(_pick(table, t0, t1)):
        if out and off - (out[-1][0] + out[-1][1]) <= gap and off >= out[-1][0]:
            out[-1] = (out[-1][0], max(out[-1][1], off + n - out[-1][0]))
        else:
            out.append((off, n))
    return out


def mp4_adts(table, t0, t1, read):
    if table['codec'] not in ('aac', 'mp3'):
        raise Unsupported(table['codec'])
    if table['codec'] == 'aac' and len(table['asc']) < 2:
        raise Unsupported('aac-no-config')
    picked = _pick(table, t0, t1)
    blobs = {}
    for off, n in mp4_ranges(table, t0, t1):
        blobs[off] = (n, read(off, n))
    out = bytearray()
    starts = sorted(blobs)
    for off, n, _ in picked:
        base = max(b for b in starts if b <= off)
        frame = blobs[base][1][off - base:off - base + n]
        if table['codec'] == 'aac':
            out += adts_header(table['asc'], len(frame))
        out += frame
    return {'codec': table['codec'], 'data': bytes(out), 't0': picked[0][2] if picked else t0}


# ------------------------------------------------------------------ Matroska / WebM
_MKV_CODEC = {'A_AAC': 'aac', 'A_MPEG/L3': 'mp3', 'A_OPUS': 'opus', 'A_AC3': 'ac3', 'A_EAC3': 'eac3', 'A_DTS': 'dts'}


def _mkv_tracks(data):
    out = []
    for eid, s, n, _ in subprobe._elements(data, 0, len(data)):
        if eid != 0x18538067:
            continue
        for cid, cs, cn, _ in subprobe._elements(data, s, min(len(data), s + n)):
            if cid != 0x1654AE6B:
                continue
            for tid, ts, tn, _ in subprobe._elements(data, cs, min(len(data), cs + cn)):
                if tid != 0xAE:
                    continue
                t = {'number': 0, 'type': 0, 'codec': '', 'priv': b''}
                for fid, fs, fn, _ in subprobe._elements(data, ts, min(len(data), ts + tn)):
                    raw = data[fs:fs + fn]
                    if fid == 0xD7:
                        t['number'] = subprobe._uint(raw)
                    elif fid == 0x83:
                        t['type'] = subprobe._uint(raw)
                    elif fid == 0x86:
                        t['codec'] = raw.split(b'\x00')[0].decode('ascii', 'replace')
                    elif fid == 0x63A2:
                        t['priv'] = bytes(raw)
                if t['type'] == 2:
                    out.append(t)
        break
    return out


def mkv_audio(data, head=None):
    """data = a stretch of whole clusters (from a cluster ID on); head = the file start holding Tracks
    (defaults to data). The first audio track is taken."""
    tracks = _mkv_tracks(head if head is not None else data)
    if not tracks:
        raise Unsupported('none')
    t = tracks[0]
    codec = 'aac' if t['codec'].startswith('A_AAC') else _MKV_CODEC.get(t['codec'], t['codec'])
    if codec not in ('aac', 'mp3'):
        raise Unsupported(codec)
    out, t0 = bytearray(), None
    pos = data.find(subprobe.CLUSTER_ID)
    while pos >= 0:
        size, m = subprobe._vint(data, pos + 4)
        if size is None:
            break
        start = pos + 4 + m
        end = min(len(data), start + size)
        ctime = 0
        for eid, s, n, _ in subprobe._elements(data, start, end):
            if eid == 0xE7:
                ctime = subprobe._uint(data[s:s + n])
            elif eid in (0xA3, 0xA0):
                if eid == 0xA0:
                    blk = None
                    for bid, bs, bn, _ in subprobe._elements(data, s, s + n):
                        if bid == 0xA1:
                            blk = (bs, bn)
                    if not blk:
                        continue
                    s, n = blk
                num, k = subprobe._vint(data, s)
                if num != t['number'] or s + k + 3 > len(data):
                    continue
                rel = struct.unpack('>h', data[s + k:s + k + 2])[0]
                if data[s + k + 2] & 0x06:
                    continue                    # laced blocks: skipped (rare for AAC/MP3)
                if t0 is None:
                    t0 = (ctime + rel) / 1000.0
                frame = data[s + k + 3:s + n]
                if codec == 'aac':
                    out += adts_header(t['priv'], len(frame))
                out += frame
        pos = data.find(subprobe.CLUSTER_ID, end)
    return {'codec': codec, 'data': bytes(out), 't0': t0 or 0.0, 'track': t['number']}


# ------------------------------------------------------------------ a window read in pieces (MKV / TS)
CHUNK = MAX_BYTES * 3


def _mkv_cut(data):
    """-> end of the last WHOLE cluster in this piece (the next piece starts there)"""
    pos = data.rfind(subprobe.CLUSTER_ID)
    return pos if pos > 0 else len(data)


def _ts_cut(data):
    return len(data) - len(data) % 188


def _chunked(read, a, b, parse, cut):
    """the whole byte range a..b read in pieces of at most CHUNK (a high-bitrate window no longer stops at the
    first 18 MB); audio is joined until MAX_BYTES. -> parse()'s dict of the first piece with all the audio,
    'cut': True when the audio cap stopped it before b"""
    res, parts, total, pos = None, [], 0, a
    while pos < b:
        data = read(pos, min(CHUNK, b - pos))
        if not data:
            break
        last = pos + len(data) >= b or len(data) < min(CHUNK, b - pos)
        end = len(data) if last else cut(data)
        try:
            r = parse(data[:end])
        except Unsupported:
            if res is None:
                raise
            r = None
        if r is not None:
            if res is None:
                res = r
            parts.append(r['data'])
            total += len(r['data'])
        pos += max(end, 188)
        if last:
            break
        if total >= MAX_BYTES:
            res['cut'] = True
            break
    if res is None:
        raise Unsupported('none')
    res['data'] = b''.join(parts)
    return res


# ------------------------------------------------------------------ one call for a file
def extract(read, size, t0, t1, duration=0):
    head = read(0, 65536)
    kind = sniff(head)
    if kind == 'mp4':
        table = mp4_table(read, size)
        if not table:
            raise Unsupported('mp4-no-audio')
        res = mp4_adts(table, t0, t1, read)
    elif kind == 'mkv':
        if not duration:
            raise Unsupported('mkv-no-duration')
        a = int(size * max(0.0, t0) / duration)
        b = min(size, int(size * t1 / duration) + 1048576)
        res = _chunked(read, a, b, lambda d: mkv_audio(d, head), _mkv_cut)
    elif kind == 'ts':
        a = int(size * max(0.0, t0) / duration) if duration else 0
        a -= a % 188
        b = min(size, int(size * t1 / duration) + 188 * 2048) if duration else size
        seen = {}

        def ts_piece(d):
            r = ts_audio(d, seen.get('k'))
            seen.setdefault('k', (r['pid'], r['codec']))
            return r
        res = _chunked(read, a, b, ts_piece, _ts_cut)
        # the window's real media time: its first audio PTS minus the stream's first PTS (33-bit wrap),
        # not the requested t0 (the byte offset is only a proportional guess, VBR moves it by many seconds)
        res['t0'] = t0
        try:
            base = ts_audio(read(0, min(size or MAX_BYTES, 2 * 1048576))).get('pts')
        except Exception:
            base = None
        if base is not None and res.get('pts') is not None:
            res['t0'] = ((res['pts'] - base) * 90000.0 % (1 << 33)) / 90000.0
    else:
        raise Unsupported(kind or 'unknown')
    if len(res['data']) > MAX_BYTES:
        res['data'] = res['data'][:MAX_BYTES]
        res['cut'] = True
    res['mime'] = MIME.get(res['codec'], 'audio/aac')
    return res
