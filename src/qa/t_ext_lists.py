# -*- coding: utf-8 -*-
"""6.7.5 (D5): one list of video extensions for the whole Telegram engine (parser.VIDEO_EXT) - tgclient,
backends, realdebrid, tgbots and sources._release_name used shorter lists of their own. Run: python t_ext_lists.py"""
import io
import os
import re
import sys

sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8', errors='replace')
HERE = os.path.dirname(os.path.abspath(__file__))
ADDON = os.path.join(HERE, '..', 'plugin.video.telescope')
LIB = os.path.join(ADDON, 'resources', 'lib')
sys.path.insert(0, ADDON)
from resources.lib import parser, stream, realdebrid, sources, matcher  # noqa: E402

bad = []


def check(cond, what):
    print(('ok   ' if cond else 'FAIL ') + what)
    if not cond:
        bad.append(what)


NEW = ['mts', 'm2v', 'mpe', 'divx', 'xvid', 'ogv', 'ogm', 'rm', 'rmvb', 'asf', 'f4v', 'mk3d', 'tp', 'trp']
OLD = ['mkv', 'mp4', 'avi', 'm4v', 'mov', 'webm', 'ts', 'm2ts', 'wmv', 'flv', 'mpg', 'mpeg', '3gp', 'vob']
check(all(e in parser.VIDEO_EXT for e in OLD + NEW), 'parser.VIDEO_EXT has the old and the new extensions')
check(len(parser.VIDEO_EXT) == len(OLD + NEW), 'and nothing else (%d)' % len(parser.VIDEO_EXT))
for e in sorted(parser.VIDEO_EXT):
    name = 'Some.Film.2021.1080p.%s' % e
    if not (parser.VIDEO_EXT_RX.search(name) and parser.VIDEO_EXT_RX.search(name.upper()) and parser.is_video_name(name)):
        check(False, 'VIDEO_EXT_RX matches .%s' % e)
check(parser.VIDEO_EXT_RX.search('a.m2ts').group(1) == 'm2ts' and parser.VIDEO_EXT_RX.search('a.ts').group(1) == 'ts',
      'the longer extension wins (.m2ts is not read as .ts)')
check(not parser.is_video_name('film.mkv.srt') and not parser.is_video_name('film.zip') and not parser.is_video_name('')
      and not parser.is_video_name(None) and not parser.is_video_name('rmvb'), 'other names are not videos')
check(not (parser.VIDEO_EXT & parser.ARCHIVE_EXT), 'no extension is both a video and an archive')
check(matcher.VIDEO_EXT is parser.VIDEO_EXT and realdebrid.VIDEO is parser.VIDEO_EXT_RX, 'matcher and realdebrid use that list')
for mod, name in (('backends.py', 'VIDEO_RX'), ('tgbots.py', 'VIDEO_EXT'), ('tgclient.py', 'VIDEO_EXT_RX'),
                  ('realdebrid.py', 'VIDEO'), ('sources.py', 'VIDEO_EXT_RX')):
    text = io.open(os.path.join(LIB, mod), encoding='utf-8').read()
    own = re.findall(r"\(mkv\|mp4\|[a-z0-9|]+\)\$", text)
    check('from .parser import' in text and 'VIDEO_EXT_RX' in text and not own,
          '%s: takes the list from parser, keeps none of its own %s' % (mod, own or ''))
check(all(e in stream.MIME for e in parser.VIDEO_EXT), 'stream.MIME names a type for every video extension: missing %s'
      % sorted(e for e in parser.VIDEO_EXT if e not in stream.MIME))
check(stream.MIME['m2ts'] == 'video/mp2t' and stream.MIME['mkv'] == 'video/x-matroska' and stream.MIME['mp4'] == 'video/mp4',
      'the types of 6.7.4 are unchanged, m2ts is a transport stream')

# the Real-Debrid file picker sees the new extensions
pick = realdebrid.RealDebrid._pick
files = [(1, '/Film/sample.txt', 9000), (2, '/Film/Film.2019.m2ts', 5000), (3, '/Film/extras.nfo', 10)]
check(pick(files, None)[0] == 2, 'Real-Debrid: an .m2ts file is the video of its torrent (was: the biggest file of any kind)')
files = [(1, '/S/Show.S01E02.rmvb', 400), (2, '/S/Show.S01E03.rmvb', 900)]
check(pick(files, {'season': 1, 'episode': 2})[0] == 1, 'Real-Debrid: the wanted episode among .rmvb files')
# one release under two extensions is still one release
rn = sources.Finder._release_name
check(rn({'file': 'Some.Film.2019.1080p.BluRay.m2ts'}) == rn({'file': 'Some.Film.2019.1080p.BluRay.mkv'}) != '',
      '_release_name drops the new extensions too')

print('FAILED: %d' % len(bad) if bad else 'ALL OK (0 failed)')
sys.exit(1 if bad else 0)
