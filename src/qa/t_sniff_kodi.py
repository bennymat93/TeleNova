# -*- coding: utf-8 -*-
"""6.7.5 (D5): the engine's container table (telescope sources.sniff / junk) and what the link test does with a
file it cannot name. No Kodi, no network. Run: python t_sniff_kodi.py"""
import io
import os
import sys
from concurrent.futures import Future

sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8', errors='replace')
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', 'plugin.video.telescope'))
from resources.lib import sources as S  # noqa: E402

bad = []


def check(cond, what):
    print(('ok   ' if cond else 'FAIL ') + what)
    if not cond:
        bad.append(what)


def pad(head, n=1024):
    return head + b'\x00' * max(0, n - len(head))


def ts(lead=0, step=188, shift=0, packets=6):
    out = bytearray(b'\x11' * lead)
    for _ in range(packets):
        pkt = bytearray(b'\x22' * step)
        pkt[shift] = 0x47
        out += pkt
    return bytes(out)


TABLE = [
    ('mkv/webm', pad(b'\x1a\x45\xdf\xa3\x01\x00\x00\x00')),
    ('avi', pad(b'RIFF\x00\x00\x10\x00AVI LIST')),
    ('wav', pad(b'RIFF\x00\x00\x10\x00WAVEfmt ')),
    ('mpeg-ps', pad(b'\x00\x00\x01\xba\x44\x00\x04\x00')),
    ('mpeg-video', pad(b'\x00\x00\x01\xb3\x2d\x01\xe0\x24')),
    ('wmv', pad(b'\x30\x26\xb2\x75\x8e\x66\xcf\x11\xa6\xd9')),
    ('flv', pad(b'FLV\x01\x05\x00\x00\x00\x09')),
    ('mp4', pad(b'\x00\x00\x00\x20ftypisom\x00\x00\x02\x00')),
    ('mp4', pad(b'\x00\x00\x00\x18styp' + b'msdh\x00\x00\x00\x00')),
    ('mp4', pad(b'\x00\x00\x00\x18moof' + b'\x00\x00\x00\x10mfhd')),
    ('mp4', pad(b'\x00\x00\x00\x2csidx' + b'\x00\x00\x00\x00\x00\x00')),
    ('mov', pad(b'\x00\x00\x00\x14ftypqt  \x00\x00\x02\x00')),
    ('mov', pad(b'\x00\x00\x10\x00moov' + b'\x00\x00\x00\x6cmvhd')),
    ('mov', pad(b'\x00\x00\x00\x08wide' + b'\x00\x00\x10\x00mdat')),
    ('mov', pad(b'\x00\x00\x10\x00mdat' + b'\x00\x00\x00\x00\x00\x00')),
    ('mov', pad(b'\x00\x00\x00\x08free' + b'\x00\x00\x00\x00\x00\x00')),
    ('mov', pad(b'\x00\x00\x00\x08skip' + b'\x00\x00\x00\x00\x00\x00')),
    ('mov', pad(b'\x00\x00\x00\x14pnot' + b'\x00\x00\x00\x00\x00\x00')),
    ('mpeg-ts', ts()),
    ('mpeg-ts', ts(lead=57)),
    ('m2ts', ts(step=192, shift=4)),
    ('m2ts', ts(lead=31, step=192, shift=4)),
    ('rm', pad(b'.RMF\x00\x00\x00\x12\x00\x01')),
    ('ogg', pad(b'OggS\x00\x02\x00\x00\x00\x00')),
    ('mxf', pad(b'\x06\x0e\x2b\x34\x02\x05\x01\x01\x0d\x01\x02\x01')),
    ('flac', pad(b'fLaC\x00\x00\x00\x22\x10\x00')),
    ('mp3', pad(b'ID3\x04\x00\x00\x00\x00\x10\x00')),
    ('mp3', pad(b'\xff\xfb\x90\x64\x00\x00\x00\x00')),
    ('aac', pad(b'\xff\xf1\x50\x80\x00\x1f\xfc\x00')),
]
for want, data in TABLE:
    got = S.sniff(data)
    check(got == want, 'sniff: %-10s <- %r (got %r)' % (want, bytes(data[:12]), got))

for name, data in (('rar', pad(b'Rar!\x1a\x07\x00')), ('zip', pad(b'PK\x03\x04\x14\x00')), ('7z', pad(b'7z\xbc\xaf\x27\x1c')),
                   ('pdf', pad(b'%PDF-1.7\n')), ('exe', pad(b'MZ\x90\x00\x03\x00')),
                   ('html', pad(b'  <!DOCTYPE html><html>')), ('json', pad(b'{"error": "gone"}')),
                   ('empty', b''), ('too short', b'\x1a\x45\xdf')):
    check(S.sniff(data) is None and S.junk(data), 'not a video for sure: %s' % name)
unknown = pad(b'\x12\x34\x56\x78\x9a\xbc\xde\xf0\x0f\x1e\x2d\x3c\x4b')
check(S.sniff(unknown) is None and not S.junk(unknown), 'unknown bytes: no name, but not junk either')
check(S.sniff(pad(b'RIFF\x00\x00\x10\x00WEBPVP8 ')) is None, 'a RIFF file that is neither AVI nor WAVE has no name')
check(S.sniff(pad(b'\xff\xff\xff\xff\xff\xff\xff\xff')) is None, '0xFF filler is not taken for MP3 / AAC')
check(S.sniff(b'\x47' + b'\x00' * 400) is None, 'one 0x47 alone is not a transport stream')
check(not any(S.sniff(d) in S.AUDIO_ONLY for w, d in TABLE if w not in S.AUDIO_ONLY) and
      set(S.AUDIO_ONLY) == set(['mp3', 'flac', 'aac', 'wav']), 'the sound-only containers are named')


# ------------------------------------------------------------------ the link test (Finder.probe)
class Job(object):
    cancel = False
    stats = {}

    def update(self, *a):
        pass


def probe(files):
    """files: {name: (bytes, mime)} -> {name: probe verdict or None when the row was dropped}, checks"""
    f = S.Finder.__new__(S.Finder)
    f.s = {'probe_timeout': 3, 'max_results': 25, 'hide_slow': False}
    f.tg, f.cache, f.store, f.osub = None, None, None, None
    f.log = lambda *a: None
    datas = dict(('http://x.example/' + n, d[0]) for n, d in files.items())

    class Pool(object):
        def submit(self, fn, url, *a):
            fut = Future()
            fut.set_result((datas[url], 0.5))
            return fut
    f._pool = Pool()
    f._second_reads = lambda ok, job, checks, target=None, pref='any': ok
    cands = [{'file': n, 'url': 'http://x.example/' + n, 'mime': d[1], 'size': 800 * 1048576, 'score': 10.0,
              'chat_id': 0, 'msg_id': i, 'parsed': {}, 'backend': 'http'} for i, (n, d) in enumerate(sorted(files.items()))]
    job = Job()
    out = f.probe(cands, job)
    return dict((c['file'], c.get('probe')) for c in out), job.stats.get('checks') or {}, [c['file'] for c in out]


got, checks, order = probe({
    'a.film.mkv': (TABLE[0][1], 'video/x-matroska'),
    'b.film.mxf': (pad(b'\x06\x0e\x2b\x34\x02\x05\x01\x01\x0d\x01\x02\x01'), 'application/mxf'),
    'c.strange.mkv': (unknown, 'application/octet-stream'),
    'd.strange.bin': (unknown, 'video/x-unknown'),
    'e.nothing.bin': (unknown, 'application/octet-stream'),
    'f.packed.mkv': (pad(b'Rar!\x1a\x07\x00'), 'video/x-matroska'),
    'g.page.mkv': (pad(b'<html><body>404'), 'video/x-matroska'),
    'h.song.mkv': (pad(b'ID3\x04\x00\x00\x00\x00\x10\x00'), 'video/x-matroska'),
    'i.film.m2ts': (ts(step=192, shift=4, packets=40), 'video/mp2t'),
})
check(got.get('a.film.mkv') == 'ok' and got.get('b.film.mxf') == 'ok' and got.get('i.film.m2ts') == 'ok',
      'link test: known containers pass (mkv, mxf, m2ts): %s' % got)
check(got.get('c.strange.mkv') == 'untested', 'link test: a video by its name with unknown first bytes is listed as untested')
check(got.get('d.strange.bin') == 'untested', 'link test: the same for a video by its type')
check('e.nothing.bin' not in got, 'link test: unknown bytes without a video name or type are still dropped')
check('f.packed.mkv' not in got and 'g.page.mkv' not in got, 'link test: an archive / an HTML page named .mkv is dropped')
check('h.song.mkv' not in got, 'link test: a sound-only file is not listed as the film')
check(checks.get('unknown') == 2 and checks.get('wrong') == 4 and checks.get('ok') == 3 and checks.get('untested') == 2,
      'link test: the counts say so (%s)' % checks)
check(order.index('a.film.mkv') < order.index('c.strange.mkv'), 'link test: tested rows come before the untested ones')

src = io.open(os.path.join(HERE, '..', 'plugin.video.telescope', 'resources', 'lib', 'sources.py'), encoding='utf-8').read()
check("c['probe'] = 'untested'" in src and 'junk(data)' in src, 'sources.probe uses junk() for the verdict')

print('FAILED: %d' % len(bad) if bad else 'ALL OK (0 failed)')
sys.exit(1 if bad else 0)
