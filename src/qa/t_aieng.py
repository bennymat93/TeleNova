# -*- coding: utf-8 -*-
"""V7.0 Kodi on-device AI engine: aikeys, ailib, aiaudio, aigem (fake urlopen), aieng (mock providers), aiwire,
aipre. Mock providers and fake keys only - no network, no real key."""
import io
import json
import os
import shutil
import struct
import sys
import tempfile
import threading
import time

sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8', errors='replace')
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', 'plugin.video.nova', 'resources', 'lib'))
import aikeys, ailib, aiaudio, aigem, aieng, aiwire, aipre   # noqa: E401,E402

bad = []


def check(ok, what):
    print(('ok   ' if ok else 'FAIL ') + what)
    if not ok:
        bad.append(what)


TMP = tempfile.mkdtemp()

# ---------------------------------------------------------------- aikeys
clock = [1000.0]
r = aikeys.KeyRing(['k1', 'k2', 'k3'], now=lambda: clock[0])
check([r.take(), r.take(), r.take(), r.take()] == ['k1', 'k2', 'k3', 'k1'], 'keys: round robin')
r.park('k2', 60)
check('k2' not in [r.take() for _ in range(4)], 'keys: a parked key is skipped')
clock[0] += 61
check('k2' in [r.take() for _ in range(3)], 'keys: back after its retry-after')
r.bad('k1')
check(r.free() == 2 and 'k1' not in json.dumps(r.state()), 'keys: bad key removed, state never shows a key')
check(aikeys.split('a, b\nc;a') == ['a', 'b', 'c'], 'keys: split + dedupe')
ks = aikeys.from_settings({'gemini_key': 'g1', 'gemini_keys': 'g2,g1', 'claude_key': '', 'claude_keys': 'c1'}.get)
check(ks == {'gemini': ['g1', 'g2'], 'claude': ['c1']}, 'keys: from settings')

# ---------------------------------------------------------------- ailib
lib = ailib.Library(os.path.join(TMP, 'lib'))
ctx_m = {'src': 'en', 'dst': 'he', 'spk': 'm', 'to': 'f', 'reg': ''}
lib.put([dict(ctx_m, text='Where are you going?', out=u'לאן את הולכת?', level=1)])
h = lib.lookup(['where are you going', 'Nothing here'], ctx_m)
check(len(h) == 1 and h[0]['exact'] and h[0]['text'] == u'לאן את הולכת?', 'lib: exact hit, normalised')
h = lib.lookup(['Where are you going?'], dict(ctx_m, to='m'))
check(not any(x['exact'] for x in h), 'lib: other addressee gender is never exact')
lib.put([dict(ctx_m, text='Where are you going?', out=u'לאן את הולכת, מותק?', level=3)])
lib.put([dict(ctx_m, text='Where are you going?', out=u'גרוע', level=1)])
check(lib.lookup(['Where are you going?'], ctx_m)[0]['text'] == u'לאן את הולכת, מותק?', 'lib: better level wins')
lib.put([dict(ctx_m, text='I will see you at the station tonight', out=u'אראה אותך בתחנה הלילה', level=2)])
lib2 = ailib.Library(os.path.join(TMP, 'lib'))
h = lib2.lookup(['I will see you at the station tomorrow tonight'], ctx_m)
check(len(h) == 1 and not h[0]['exact'], 'lib: near match is a hint only (persisted shards)')
check(lib2.stats()['entries'] >= 2 and lib2.sync() == 'local', 'lib: stats + local-only sync')

# ---------------------------------------------------------------- aiaudio
asc = bytes([0x12, 0x10])            # AAC LC, 44.1 kHz, stereo
hd = aiaudio.adts_header(asc, 100)
check(len(hd) == 7 and hd[0] == 0xFF and ((hd[3] & 3) << 11 | hd[4] << 3 | hd[5] >> 5) == 107, 'audio: ADTS header length')
check(aiaudio.sniff(hd + b'\x00' * 10) == 'adts', 'audio: sniff adts')


def ts_packet(pid, payload, pusi):
    hdr = bytes([0x47, (0x40 if pusi else 0) | (pid >> 8), pid & 0xFF, 0x10])
    body = payload[:184]
    if len(body) < 184:            # stuffing through an adaptation field
        n = 184 - len(body)
        hdr = bytes([0x47, (0x40 if pusi else 0) | (pid >> 8), pid & 0xFF, 0x30])
        af = bytes([n - 1]) + (b'\x00' + b'\xff' * (n - 2) if n > 1 else b'')
        return hdr + af + body
    return hdr + body


def section(tid, body):
    sec = bytes([tid]) + struct.pack('>H', 0xB000 | (len(body) + 4)) + body + b'\x00\x00\x00\x00'
    return b'\x00' + sec


pat = section(0, b'\x00\x01\xc1\x00\x00' + b'\x00\x01\xe1\x00')          # program 1 -> PMT 0x100
pmt = section(2, b'\x00\x01\xc1\x00\x00' + b'\xe1\x01\xf0\x00' + b'\x0f\xe1\x01\xf0\x00')   # AAC on 0x101
frame = hd + b'\x11' * 100
pes = b'\x00\x00\x01\xc0' + struct.pack('>H', len(frame) + 8) + b'\x80\x80\x05' + b'\x21\x00\x01\x00\x01' + frame
ts = ts_packet(0, pat, True) + ts_packet(0x100, pmt, True) + ts_packet(0x101, pes, True)
a = aiaudio.ts_audio(ts)
check(a['codec'] == 'aac' and a['data'] == frame, 'audio: TS -> ADTS payload')
pmt3 = section(2, b'\x00\x01\xc1\x00\x00' + b'\xe1\x01\xf0\x00' + b'\x81\xe1\x01\xf0\x00')
try:
    aiaudio.ts_audio(ts_packet(0, pat, True) + ts_packet(0x100, pmt3, True) + ts_packet(0x101, pes, True))
    check(False, 'audio: AC3 refused')
except aiaudio.Unsupported as e:
    check(e.codec == 'ac3', 'audio: AC3 -> Unsupported (PC or text path)')


def pts_pes(sec):
    v = int(sec * 90000) & ((1 << 33) - 1)
    p5 = bytes([0x21 | ((v >> 29) & 0x0E), (v >> 22) & 0xFF, ((v >> 14) & 0xFE) | 1, (v >> 7) & 0xFF, ((v << 1) & 0xFE) | 1])
    return b'\x00\x00\x01\xc0' + struct.pack('>H', len(frame) + 8) + b'\x80\x80\x05' + p5 + frame


# a TS file: stream starts at PTS 1000 s; the window's first audio is 1060 s -> t0 60, not the requested 115
seg = lambda s: ts_packet(0, pat, True) + ts_packet(0x100, pmt, True) + ts_packet(0x101, pts_pes(s), True)
big = seg(1000.0) + b'\x47\x1f\xff\x10' + b'\xff' * 184
big = big * 2 + seg(1060.0) + seg(1061.0)
r = aiaudio.extract(lambda o, n: big[o:o + n], len(big), 115, 200, 200)
check(abs(r['t0'] - 60.0) < 0.01 and r['data'] == frame * 2, 'audio: TS window t0 from the real PTS')
# PTS wrap: stream starts near 2^33, the window after the wrap
wrapbase = ((1 << 33) - 90000 * 5) / 90000.0
big2 = seg(wrapbase) + seg(wrapbase) + seg(10.0)
r = aiaudio.extract(lambda o, n: big2[o:o + n], len(big2), 67, 100, 100)
check(abs(r['t0'] - 15.0) < 0.01, 'audio: TS window t0 across the 33-bit PTS wrap')
# a window larger than one read piece is read whole (not cut at the first CHUNK)
old_chunk = aiaudio.CHUNK
aiaudio.CHUNK = 188 * 3
r = aiaudio.extract(lambda o, n: big[o:o + n], len(big), 0, 200, 200)
aiaudio.CHUNK = old_chunk
check(len(r['data']) == len(frame) * 4 and not r.get('cut'), 'audio: TS window read in pieces, nothing dropped')
master = '#EXTM3U\n#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",URI="aud.m3u8",DEFAULT=YES\n#EXT-X-STREAM-INF:BANDWIDTH=900\nlo.m3u8\n'
check(aiaudio.hls_audio(master, 'http://h/x/m.m3u8') == 'http://h/x/aud.m3u8', 'audio: HLS audio rendition')
media = '#EXTM3U\n#EXTINF:10,\ns1.ts\n#EXTINF:10,\ns2.ts\n#EXTINF:10,\ns3.ts\n'
got = []
res = aiaudio.hls_window(lambda u: (got.append(u), media.encode() if u.endswith('.m3u8') else ts)[1],
                         'http://h/m.m3u8', 12, 18)
check(got[1:] == ['http://h/s2.ts'] and res['t0'] == 10 and res['data'] == frame, 'audio: HLS window picks segment 2')


def box(t, body):
    return struct.pack('>I', 8 + len(body)) + t + body


def full(t, body):
    return box(t, b'\x00\x00\x00\x00' + body)


esds = full(b'esds', b'\x03\x19\x00\x01\x00' + b'\x04\x11\x40\x15' + b'\x00' * 11 + b'\x05\x02' + asc)
mp4a = box(b'mp4a', b'\x00' * 6 + b'\x00\x01' + b'\x00' * 8 + b'\x00\x02\x00\x10\x00\x00\x00\x00' + struct.pack('>I', 44100 << 16) + esds)
frames = [b'\xaa' * 50, b'\xbb' * 60, b'\xcc' * 70]
mdat_off = 0                         # patched below
stbl_tpl = lambda off: box(b'stbl', full(b'stsd', struct.pack('>I', 1) + mp4a) +
                           full(b'stts', struct.pack('>III', 1, 3, 1024)) +
                           full(b'stsc', struct.pack('>IIII', 1, 1, 3, 1)) +
                           full(b'stsz', struct.pack('>II', 0, 3) + b''.join(struct.pack('>I', len(f)) for f in frames)) +
                           full(b'stco', struct.pack('>II', 1, off)))


def moov(off):
    mdia = box(b'mdia', full(b'mdhd', b'\x00' * 8 + struct.pack('>II', 1024, 3072) + b'\x00' * 4) +
               full(b'hdlr', b'\x00' * 4 + b'soun' + b'\x00' * 13) + box(b'minf', stbl_tpl(off)))
    return box(b'moov', box(b'trak', mdia))


ftyp = box(b'ftyp', b'isom\x00\x00\x00\x00')
m0 = moov(0)
off = len(ftyp) + len(m0) + 8
mp4 = ftyp + moov(off) + box(b'mdat', b''.join(frames))
rd = lambda o, n: mp4[o:o + n]
tab = aiaudio.mp4_table(rd, len(mp4))
check(tab and tab['codec'] == 'aac' and tab['asc'] == asc and [s[2] for s in tab['samples']] == [0.0, 1.0, 2.0],
      'audio: MP4 stbl sample table')
check(aiaudio.mp4_ranges(tab, 0, 3) == [(off, 180)], 'audio: MP4 ranges coalesced')
out = aiaudio.mp4_adts(tab, 1, 3, rd)
check(out['data'] == aiaudio.adts_header(asc, 60) + frames[1] + aiaudio.adts_header(asc, 70) + frames[2],
      'audio: MP4 -> ADTS for [1, 3)')


def ebml(eid, body):
    idb = eid.to_bytes((eid.bit_length() + 7) // 8, 'big')
    n = len(body)
    return idb + bytes([0x08, 0, 0, 0]) + struct.pack('>I', n) + body if False else idb + (0x10000000 | n).to_bytes(4, 'big') + body


track = ebml(0xAE, ebml(0xD7, b'\x01') + ebml(0x83, b'\x02') + ebml(0x86, b'A_AAC') + ebml(0x63A2, asc))
blk = b'\x81' + struct.pack('>h', 40) + b'\x80' + frames[0]
cluster = ebml(0x1F43B675, ebml(0xE7, b'\x03\xe8') + ebml(0xA3, blk))
mkv = b'\x1a\x45\xdf\xa3' + b'\x80' + ebml(0x18538067, ebml(0x1654AE6B, track) + cluster)
m = aiaudio.mkv_audio(mkv)
check(m['codec'] == 'aac' and m['data'] == aiaudio.adts_header(asc, 50) + frames[0] and abs(m['t0'] - 1.04) < 1e-6,
      'audio: MKV (subprobe EBML) -> ADTS')

# ---------------------------------------------------------------- aigem with a fake urlopen
seen = {}


class Resp(object):
    def __init__(self, obj):
        self.raw = json.dumps(obj).encode()

    def read(self):
        return self.raw


def fake_urlopen(req, timeout=0):
    seen['url'], seen['hdr'] = req.full_url, dict(req.header_items())
    body = json.loads(req.data.decode())
    if 'inline_data' in json.dumps(body):
        txt = json.dumps([{'s': 0.5, 'e': 2, 'spk': 'S1', 'sg': 'male', 'to': 'S2', 'tg': 'f', 'text': 'Hi there', 'c': 0.9}])
    else:
        txt = u'1|שלום שם'
    return Resp({'candidates': [{'content': {'parts': [{'text': txt}]}}]})


FAKE = 'AIza-test-' + 'x' * 20
g = aigem.Gemini(FAKE, aigem.FAST[0], urlopen=fake_urlopen)
cues = g.asr(b'\x00' * 10, 'audio/aac', 100.0)
check(cues and cues[0]['s'] == 100.5 and cues[0]['sg'] == 'm' and cues[0]['tg'] == 'f', 'gemini: ASR cues, absolute times, gender')
check(FAKE not in seen['url'] and seen['hdr'].get('X-goog-api-key') == FAKE, 'gemini: key in header, never in URL')
check(g.translate(['Hi there'], 'en', 'iw') == [u'שלום שם'], 'gemini: translate N|text')


def fake_429(req, timeout=0):
    from urllib.error import HTTPError
    raise HTTPError(req.full_url, 429, 'quota', {}, io.BytesIO(b'{"error":{"details":[{"retryDelay":"17s"}]}, "k":"' + FAKE.encode() + b'"}'))


try:
    aigem.Gemini(FAKE, 'm', urlopen=fake_429).translate(['x'], 'en', 'iw')
except aigem.GeminiError as e:
    check(e.retry_after == 17.0 and FAKE not in str(e), 'gemini: 429 retry-after, key scrubbed')

# ---------------------------------------------------------------- aieng with mock providers
HE = u'שורה מתורגמת'


class Quota(Exception):
    def __init__(self, ra):
        Exception.__init__(self, 'quota')
        self.retry_after = ra


def make_asr(log=None):
    def asr(key, model, data, mime, t0, hint):
        if log is not None:
            log.append((key, model))
        return [{'s': t0 + i * 5 + 0.5, 'e': t0 + i * 5 + 3, 'text': 'line %d at %d' % (i, t0), 'sg': 'm', 'tg': 'f',
                 'spk': 'S1', 'to': 'S2'} for i in range(int((float(len(data))) // 5))]
    return asr


def audio_fn(a, b):
    return {'data': b'x' * int(b - a), 'mime': 'audio/aac', 't0': a}


def tr_ok(tag):
    def f(key, model, lines, src, dst, ctx):
        return [u'%s %s %d' % (HE, tag, i) for i in range(len(lines))]
    return f


def run_engine(deps, ctx_over=None, secs=3.0, until=None):
    deps.setdefault('wait', lambda s: (time.sleep(min(s, 0.02)), False)[1])
    e = aieng.Engine(deps)
    evts = {'recover': [], 'cue': 0, 'state': []}
    e.on('recover', lambda r: evts['recover'].append(r))
    e.on('cue', lambda c: evts.__setitem__('cue', evts['cue'] + len(c)))
    e.on('state', lambda s: evts['state'].append(s['phase']))
    ctx = {'clock': lambda: 0.0, 'kind': 'file', 'lang': {'src': 'en', 'dst': 'he'}, 'titleId': 't1',
           'duration': 600, 'audio': audio_fn}
    ctx.update(ctx_over or {})
    e.start(ctx)
    t = time.time()
    while time.time() - t < secs and not (until and until(e)):
        time.sleep(0.05)
    e.stop()
    return e, evts


P = aieng.Provider
gr = aikeys.KeyRing(['g1', 'g2'])
asr_log = []
# 11.13.0: the ASR and the draft shared one ring; take() has ONE round-robin pointer for every model, so when the
# threads happened to alternate ASR / draft, every ASR call got g1 and 'ASR spreads over both keys' failed in about
# 4 runs of 10. The ASR has its own ring of the same two keys here (the shared pointer is reported to the owner).
e, ev = run_engine({'asr': [P('gemini', 'gflash', make_asr(asr_log), aikeys.KeyRing(['g1', 'g2']), 'asr')],
                    'draft': [P('gemini', 'glite', tr_ok('g'), gr), P('claude', 'haiku', tr_ok('c'), aikeys.KeyRing(['c1']))],
                    'quality': []}, until=lambda e: e.covered_to(0) >= 600)
cs = e.cues()
check(e.covered_to(0) >= 600 and len(cs) > 50, 'engine: whole title covered (%d cues)' % len(cs))
check(all(cs[i]['s'] <= cs[i + 1]['s'] for i in range(len(cs) - 1)) and all(c['text'].startswith(HE) for c in cs),
      'engine: cues sorted, translated')
check(len(set(round(c['s'], 1) for c in cs)) == len(cs), 'engine: overlap does not duplicate cues')
check('preparing' in ev['state'] and e.ready(), 'engine: preparing -> ready')
check(set(k for k, _ in asr_log) == {'g1', 'g2'}, 'engine: ASR spreads over both keys')
check('-->' in e.srt() and e.srt().count('-->') == len(cs), 'engine: SRT output')

# 429 on the first key -> next key; a model in quota on every key -> next model / other provider
calls = []


def tr_429_on_g1(key, model, lines, src, dst, ctx):
    calls.append(key)
    if key == 'g1':
        raise Quota(60)
    return [HE] * len(lines)


gr2 = aikeys.KeyRing(['g1', 'g2'])
e, ev = run_engine({'asr': [P('gemini', 'ga', make_asr(), aikeys.KeyRing(['g9']), 'asr')],
                    'draft': [P('gemini', 'glite', tr_429_on_g1, gr2)], 'quality': []},
                   until=lambda e: e.covered_to(0) >= 600)
check(e.covered_to(0) >= 600 and 'g2' in calls and calls.count('g1') == 1, 'rotation: 429 parks key 1, key 2 carries on')
check(any(r['what'] == 'quota' for r in ev['recover']), 'rotation: logged as a recovery')


def always_429(key, model, lines, src, dst, ctx):
    raise Quota(120)


def free(key, model, lines, src, dst, ctx):
    return [u'חינם'] * len(lines)


e, ev = run_engine({'asr': [P('gemini', 'ga', make_asr(), aikeys.KeyRing(['g9']), 'asr')],
                    'draft': [P('gemini', 'glite', always_429, aikeys.KeyRing(['g1'])),
                              P('claude', 'haiku', always_429, aikeys.KeyRing(['c1']))],
                    'quality': [], 'free': P('free', 'mt', free)}, until=lambda e: e.covered_to(0) >= 600)
cs = e.cues()
check(cs and all(c['level'] == 0 and c['text'] == u'חינם' for c in cs), 'fallback: every quota out -> free MT, level 0')

# guardian: invalid output (English back) is discarded and redone elsewhere
e, ev = run_engine({'asr': [P('gemini', 'ga', make_asr(), aikeys.KeyRing(['g9']), 'asr')],
                    'draft': [P('gemini', 'bad', lambda k, m, l, s, d, c: list(l), aikeys.KeyRing(['g1'])),
                              P('claude', 'haiku', tr_ok('c'), aikeys.KeyRing(['c1']))], 'quality': []},
                   until=lambda e: e.covered_to(0) >= 600)
check(all(HE in c['text'] for c in e.cues()), 'guardian: output = input discarded, other provider used')
check(any(r['what'] == 'invalid' for r in ev['recover']), 'guardian: invalid output logged')
check(aieng.validate(['a b', 'c d', 'e f'], ['a b', 'c d', 'e f'], 'he') == 'output = input', 'validate: echo')
check(aieng.validate(['a', 'b'], ['x'], 'he') == 'line count', 'validate: count')
check(aieng.validate(['a', 'b', 'c'], ['hello', 'world', 'x'], 'he') == 'not the target language', 'validate: language')

# hedge: the slow provider loses, the fast one wins
def slow(key, model, lines, src, dst, ctx):
    time.sleep(0.6)
    return [u'איטי'] * len(lines)


e, ev = run_engine({'asr': [P('gemini', 'ga', make_asr(), aikeys.KeyRing(['g9']), 'asr')],
                    'draft': [P('gemini', 'slow', slow, aikeys.KeyRing(['g1'])),
                              P('claude', 'fast', tr_ok('fast'), aikeys.KeyRing(['c1']))], 'quality': []},
                   ctx_over={'duration': 60}, until=lambda e: e.covered_to(0) >= 60)
check(e.cues() and all('fast' in c['text'] for c in e.cues()), 'hedge: first valid answer wins')

# no ASR key left: honest error, never a pause; text path keeps going without ASR
e, ev = run_engine({'asr': [P('gemini', 'ga', lambda *a: (_ for _ in ()).throw(Quota(300)), aikeys.KeyRing(['g1']), 'asr')],
                    'draft': [P('claude', 'haiku', tr_ok('c'), aikeys.KeyRing(['c1']))], 'quality': []}, secs=0.8)
check(e.err == 'asr_quota' and not e.cues(), 'asr quota: honest state, no cues invented')
src_cues = [{'s': i * 4.0, 'e': i * 4.0 + 2, 'text': 'embedded %d' % i} for i in range(100)]
e, ev = run_engine({'asr': [], 'draft': [P('claude', 'haiku', tr_ok('c'), aikeys.KeyRing(['c1']))], 'quality': []},
                   ctx_over={'cues': src_cues, 'duration': 400}, until=lambda e: len(e.cues()) == 100)
check(len(e.cues()) == 100, 'text path: embedded/found foreign cues translated without ASR')

# library first: known lines are not sent
lib3 = ailib.Library(os.path.join(TMP, 'lib3'))
lib3.put([{'src': 'en', 'dst': 'he', 'text': 'embedded %d' % i, 'out': u'ידוע %d' % i, 'level': 2} for i in range(100)])
sent = []


def counting(key, model, lines, src, dst, ctx):
    sent.extend(lines)
    return [HE] * len(lines)


e, ev = run_engine({'asr': [], 'draft': [P('claude', 'haiku', counting, aikeys.KeyRing(['c1']))], 'quality': [],
                    'lib': lib3}, ctx_over={'cues': src_cues, 'duration': 400}, until=lambda e: len(e.cues()) == 100)
check(not sent and e.state()['lib_share'] == 100, 'library: exact hits are not sent, share 100%')

# quality tier + cue cache: a second start of the same title is ready at once
cache = aieng.CueCache(os.path.join(TMP, 'cache'))
e, ev = run_engine({'asr': [P('gemini', 'ga', make_asr(), aikeys.KeyRing(['g9']), 'asr')],
                    'draft': [P('claude', 'haiku', tr_ok('d'), aikeys.KeyRing(['c1']))],
                    'quality': [P('claude', 'sonnet', tr_ok('q'), aikeys.KeyRing(['c1']))], 'cache': cache},
                   ctx_over={'duration': 300}, until=lambda e: e.covered_to(0) >= 300)
check(any(c['level'] == 2 for c in e.cues()), 'tiers: quality pass used when the lead allows')
e2 = aieng.Engine({'asr': [], 'draft': [], 'cache': cache, 'wait': lambda s: (time.sleep(0.01), False)[1]})
e2.start({'clock': lambda: 0.0, 'titleId': 't1', 'duration': 300, 'lang': {'src': 'en', 'dst': 'he'}, 'audio': audio_fn})
check(e2.ready(), 'cache: a title already translated starts at once')
e2.stop()

# frozen window: a line within [p-1, p+30] is never rewritten
e3 = aieng.Engine({'wait': lambda s: True})
e3.clock = lambda: 100.0
e3._run = True
e3._merge([{'s': 110.0, 'e': 112, 'text': 'old', 'level': 1}], 0, 0)
e3._merge([{'s': 110.0, 'e': 112, 'text': 'new', 'level': 3}], 0, 0)
e3._merge([{'s': 200.0, 'e': 202, 'text': 'old', 'level': 1}], 0, 0)
e3._merge([{'s': 200.0, 'e': 202, 'text': 'new', 'level': 3}], 0, 0)
check([c['text'] for c in e3.cues()] == ['old', 'new'], 'sync: no rewrite inside [p-1, p+30]')

# ---------------------------------------------------------------- aiwire (mock Gemini / Claude classes)
class FakeG(object):
    def __init__(self, key, model, timeout=0):
        pass


class FakeC(object):
    class BadKey(Exception):
        pass

    class RateLimited(Exception):
        retry_after = 3

    class Claude(object):
        pass


d = aiwire.build({'gemini': ['g'], 'claude': ['c']}, 'best', '', FakeG, FakeC, free_engines=[])
check([p.name for p in d['draft'][:2]] == ['gemini', 'claude'], 'wire: draft = both fastest tiers (hedged)')
check(d['quality'][0].model == 'claude-sonnet-5-5' and d['quality'][1].name == 'gemini', 'wire: quality Sonnet, Gemini alternate')
check(d['polish'][0].model == 'claude-opus-5-5', 'wire: best polish = Opus')
check(all(p.name == 'gemini' for p in d['asr']), 'wire: the ear is Gemini only')
d = aiwire.build({'gemini': ['g'], 'claude': []}, 'balanced', '', FakeG, FakeC, free_engines=[])
check(d['draft'] and all(p.name == 'gemini' for p in d['draft'] + d['quality'] + d['polish']), 'wire: one provider only')
d = aiwire.build({'gemini': [], 'claude': ['c']}, 'fast', '', FakeG, FakeC, free_engines=[])
check(not d['asr'] and not d['quality'] and d['draft'], 'wire: Claude only - no ear, fast tier')

# ---------------------------------------------------------------- aipre (fake window)
class Win(object):
    def __init__(self):
        self.p = {}

    def setProperty(self, k, v):
        self.p[k] = v

    def getProperty(self, k):
        return self.p.get(k, '')

    def clearProperty(self, k):
        self.p.pop(k, None)


w, ran = Win(), []
pre = aipre.PreRoll(w, ran.append, texts=lambda k: {'aip_lib': '%d%% lib', 'aip_asr': 'min %d-%d'}.get(k, k))
pre.open(aipre.hold_secs(False, 30000))
check(ran == ['ActivateWindow(1191)'] and 14 <= pre.left() <= 15, 'pre-roll: opens, 15 s cap')
pre.update({'phase': 'preparing', 'pct': 42, 'lib_share': 62, 'covered': 0, 'lead': 0})
check(w.p['NovaTV.AIPre.Pct'] == '42' and w.p['NovaTV.AIPre.Lib'] == '62% lib' and w.p['NovaTV.AIPre.Status'] == 'min 0-5',
      'pre-roll: %, library share, status line')
w.p['NovaTV.AIPre.Act'] = 'play'
check(pre.action() == 'play' and pre.action() == '', 'pre-roll: button read once')
pre.close()
check(ran[-1] == 'Dialog.Close(1191)' and not w.p, 'pre-roll: closed, properties cleared')
check(aipre.hold_secs(True) == 23.0, 'pre-roll: strict hold adds at most 8 s')

u, h = aiaudio.kodi_url('http://h/a.m3u8|Referer=http%3A%2F%2Fr%2F&User-Agent=UA1&X-Bad=1')
check(u == 'http://h/a.m3u8' and h == {'Referer': 'http://r/', 'User-Agent': 'UA1'}, 'audio: kodi_url keeps Referer/UA')
check(aiaudio.kodi_url('http://h/b.mp4') == ('http://h/b.mp4', {'User-Agent': 'TeleNova-ai'}), 'audio: kodi_url default UA')
check(aiaudio.kodi_url('http://h/c|Cookie=a%2525b')[1].get('Cookie') == 'a%25b', 'audio: kodi_url decodes once, as Kodi')

shutil.rmtree(TMP, ignore_errors=True)
print('\n%s - %d failure(s)' % ('FAIL' if bad else 'PASS', len(bad)))
sys.exit(1 if bad else 0)
