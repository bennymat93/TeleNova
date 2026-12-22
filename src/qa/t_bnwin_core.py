# -*- coding: utf-8 -*-
"""V10 K1: the pure helpers of the BN windows (resources/lib/bnwin_core.py): right-to-left text and rails, the XML
variant, the ladder (rank, columns, chips, failed rows), next episode, peek line. Run: python src/qa/t_bnwin_core.py"""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.normpath(os.path.join(HERE, '..', 'plugin.video.nova', 'resources', 'lib')))
import bnwin_core as C  # noqa: E402

fails = []


def check(name, got, want):
    if got != want:
        fails.append('%s: got %r want %r' % (name, got, want))


RLM = u'‏'
# K0 E: U+200F only in front of a Latin / digit first line, only right-to-left, never twice
check('rlm latin', C.rlm(u'S02E05 - פרק', True), RLM + u'S02E05 - פרק')
check('rlm digit', C.rlm(u'1080p', True), RLM + u'1080p')
check('rlm bracket latin', C.rlm(u'(2024) סרט', True), RLM + u'(2024) סרט')
check('rlm hebrew', C.rlm(u'משחקי הכס S01', True), u'משחקי הכס S01')
check('rlm ltr', C.rlm(u'S02E05', False), u'S02E05')
check('rlm twice', C.rlm(C.rlm(u'abc', True), True), RLM + u'abc')
check('rlm russian', C.rlm(u'Фильм', True), RLM + u'Фильм')
check('rlm empty', C.rlm(u'', True), u'')
check('isolate', C.isolate(u'a.mkv'), u'⁨a.mkv⁩')

# rails: reversed feed, focus at the right end; positions map back
items = ['a', 'b', 'c', 'd']
check('rail rtl', C.rail_order(items, True), (['d', 'c', 'b', 'a'], 3))
check('rail ltr', C.rail_order(items, False), (items, 0))
check('rail empty', C.rail_order([], True), ([], 0))
for rtl in (True, False):
    feed, first = C.rail_order(items, rtl)
    check('first is item 1 (%s)' % rtl, feed[first], 'a')
    for i in range(4):
        pos = C.feed_index(i, 4, rtl)
        check('roundtrip %d %s' % (i, rtl), (feed[pos], C.logical_index(pos, 4, rtl)), (items[i], i))
check('logical bad', C.logical_index(-1, 4, True), -1)

# XML variant + skin font detection
check('xml rtl bn', C.xml_name('bn_home', True, True), 'bn_home.xml')
check('xml ltr sf', C.xml_name('bn_home', False, False), 'bn_home_ltr_sf.xml')
check('xml rtl sf', C.xml_name('bn_title', True, False), 'bn_title_sf.xml')
# 18/12 shells: nova keeps the plain names, every other shell adds its id before the variant
check('shells', (len(C.SHELLS), C.SHELLS[0]), (6, 'nova'))
check('xml nova', C.xml_name('bn_home', True, True, 'nova'), 'bn_home.xml')
check('xml cinema ltr sf', C.xml_name('bn_home', False, False, 'cinema'), 'bn_home_cinema_ltr_sf.xml')
check('xml side rtl', C.xml_name('bn_title', True, True, 'side'), 'bn_title_side.xml')
for v, want in (('0', 'nova'), ('1', 'cinema'), (' 5 ', 'tiles'), ('9', 'nova'), ('-1', 'nova'), ('', 'nova'),
                (None, 'nova'), ('glass', 'glass'), ('x', 'nova'), (3, 'glass')):
    check('shell_id %r' % (v,), C.shell_id(v), want)
for sid in C.SHELLS:
    check('shell names %s' % sid, all(C.SHELL_NAMES[sid]) and all(C.SHELL_NOTES[sid]), True)
it = {'release_date': '2024-05-01', 'vote_average': 7.25, 'genres_text': 'Drama'}
check('facts en', C.facts(it, 'en'), u'2024 \u00b7 \u2605 7.2 \u00b7 Drama')
check('facts empty', C.facts({}, 'en'), '')
check('facts he rlm', C.facts({'release_date': '2024'}, 'he'), u'\u200f2024')
fx = '<fonts><fontset id="Default"><font><name>bn_body</name></font></fontset><fontset id="Arial"><font><name>font13</name></font></fontset></fonts>'
check('fonts half patched', C.has_bn_fonts(fx), False)
check('fonts patched', C.has_bn_fonts(fx.replace('font13', 'bn_body')), True)
check('fonts none', C.has_bn_fonts(''), False)

# columns parsed from link labels
check('q 4k', C.quality_of('Movie.2160p.WEB'), '2160')
check('q uhd', C.quality_of('Movie UHD HDR'), '2160')
check('q 1080', C.quality_of('Movie 1080p BluRay'), '1080')
check('q 720', C.quality_of('Movie.720p'), '720')
check('q none', C.quality_of('Movie'), '')
check('size gb', C.size_of('x 1.4 GB y'), 1434)
check('size mb', C.size_of('700MB'), 700)
check('size heb', C.size_of(u'2,5 ג"ב'), 2560)
check('size text', (C.size_text(1434), C.size_text(700), C.size_text(0)), (u'1.4 GB', u'700 MB', u''))
check('audio dub', C.audio_of(u'הסרט מדובב לעברית'), 'dub')
check('audio subs', C.audio_of(u'עם תרגום מובנה'), 'subs')
check('audio none', C.audio_of('Movie.1080p'), '')

groups = [('telescope', 'Telegram', [
    {'label': 'A 720p 700MB', 'file': 'http://t/1', 'tested': True},
    {'label': 'B 1080p 2GB', 'file': 'http://t/2', 'tested': False},
    {'label': u'C 1080p 1.5GB מדובב', 'file': 'http://t/3', 'tested': True},
    {'label': 'D 2160p 9GB', 'file': 'http://t/4', 'tested': True},
    {'label': 'no file'}]),
    ('youtube', 'YouTube', [{'label': 'E 1080p', 'file': 'plugin://yt/5'}, {'label': 'F', 'file': 'x', 'blocked': 'drm'}])]
rows = C.ladder_rows(groups)
check('ladder order', [r['label'][0] for r in rows], ['D', 'C', 'A', 'B', 'E', 'F'])
check('ladder states', [r['state'] for r in rows], ['ready', 'ready', 'ready', 'checking', 'unknown', 'failed'])
check('ladder rank', [r['rank'] for r in rows], [1, 2, 3, 4, 5, 6])
check('ladder best', [r['best'] for r in rows], [True, False, False, False, False, False])
check('ladder columns', (rows[1]['quality'], rows[1]['size'], rows[1]['audio'], rows[1]['src_name']), ('1080', 1536, 'dub', 'Telegram'))
check('ladder empty', C.ladder_rows([]), [])
check('chips', C.chip_counts(rows), [('all', 6), ('2160', 1), ('1080', 3), ('720', 1), ('dub', 1)])
check('filter 1080', [r['label'][0] for r in C.filter_rows(rows, '1080')], ['C', 'B', 'E'])
check('filter all', len(C.filter_rows(rows, 'all')), 6)
C.mark_failed(rows, 'http://t/4', 'did not start')
check('failed stays in place', (rows[0]['state'], rows[0]['reason'], rows[0]['best'], len(rows)), ('failed', 'did not start', False, 6))
check('every state has a mark + word', sorted(C.READY), ['checking', 'failed', 'ready', 'unknown'])
# 11.14.1 (owner): Hebrew subtitles inside -> 720p is enough; without them only 1080p or more; Hebrew-subtitle rows first
_b = lambda gs: [r['label'] for r in C.ladder_rows(gs) if r['best']]
check('best: subs + 720p', _b([('telescope', 'TG', [{'label': u'Film 720p מתורגם', 'file': 'a'}]), ('telescope', 'TG2', [{'label': 'Film 1080p', 'file': 'b'}])]),
      [u'Film 720p מתורגם'])
check('best: no subs + 720p skipped for 1080p', _b([('telescope', 'TG', [{'label': u'Film 720p ללא תרגום', 'file': 'a'}]), ('telescope', 'TG2', [{'label': 'Film 1080p', 'file': 'b'}])]),
      ['Film 1080p'])
check('best: subs not stated + 720p needs 1080p', _b([('telescope', 'TG', [{'label': 'Film 720p', 'file': 'a'}]), ('telescope', 'TG2', [{'label': 'Film 1080p', 'file': 'b'}])]),
      ['Film 1080p'])
check('best: no quality never qualifies (first row as before)', _b([('telescope', 'TG', [{'label': u'Film מתורגם', 'file': 'a'}]), ('telescope', 'TG2', [{'label': 'Film 720p', 'file': 'b'}])]),
      [u'Film מתורגם'])
check('best_ok', [C.best_ok({'state': 'ready', 'quality': q, 'hesub': h}) for q, h in (('720', True), ('720', False), ('1080', False), ('', True), ('2160', False))],
      [True, False, True, False, True])
check('best_ok unknown state', C.best_ok({'state': 'unknown', 'quality': '1080', 'hesub': True}), False)

# next episode from history
seasons = [(0, 5), (1, 10), (2, 8)]
h = [{'key': 'movie:1'}, {'key': 'tv:42:1:3', 'pct': 40}, {'key': 'tv:42:1:2'}]
check('resume half watched', C.next_episode(h, 42, seasons), (1, 3, 'resume'))
check('next after watched', C.next_episode([{'key': 'tv:42:1:4'}], 42, seasons), (1, 5, 'next'))
check('next season', C.next_episode([{'key': 'tv:42:1:10'}], 42, seasons), (2, 1, 'next'))
check('last episode', C.next_episode([{'key': 'tv:42:2:8'}], 42, seasons), (2, 8, 'resume'))
check('never watched', C.next_episode([{'key': 'tv:7:1:1'}], 42, seasons), (1, 1, 'first'))
check('bad key', C.next_episode([{'key': 'tv:42:x:y'}], 42, seasons), (1, 1, 'first'))
check('se code', C.se_code(1, 3), u'S01E03')

# peek
p = C.peek({'release_date': '1999-03-30', 'vote_average': 8.2, 'overview': 'x' * 200}, 'he')
check('peek rlm + year', p.startswith(RLM + u'1999 · ★ 8.2'), True)
check('peek short', len(p) < 140, True)
check('peek empty', C.peek({}, 'en'), u'')

# K0 G5 grep helper
check('bare waits found', [n for n, _l in C.bare_waits('a\ntime.sleep(1)\nev.wait()\nxbmc.sleep(5)\nnap(1)  # time.sleep(1)')], [2, 3, 4])

# 11.2: the ladder by group - Telegram, Real-Debrid, YouTube, torrents, the rest; 2 best each + "More ... links (N)"
def _it(f, src=None):
    d = {'label': f, 'file': f}
    if src:
        d['src'] = src
    return d
lr = C.ladder_rows([('telescope', 'Telegram', [_it('http://t/%d' % i) for i in range(4)] + [_it('plugin://plugin.video.telescope/?mode=playrd&s=%d' % i, 'rd') for i in range(3)]),
                    ('stremio', 'Stremio', [_it('magnet:?xt=%d' % i) for i in range(3)] + [_it('http://s/a')]), ('youtube', 'YouTube', [_it('plugin://yt/1')])])
lv = C.ladder_view(lr)
check('ladder groups', [(w, k) for w, k, _x in lv], [('row', 'tg'), ('row', 'tg'), ('more', 'tg'), ('row', 'rd'), ('row', 'rd'), ('more', 'rd'), ('row', 'youtube'),
                                                    ('row', 'torrent'), ('row', 'torrent'), ('more', 'torrent'), ('row', 'stremio')])
check('ladder more counts', [x for w, _k, x in lv if w == 'more'], [2, 1, 1])
check('ladder opened group', len(C.ladder_view(lr, ['tg'])), len(lv) + 2)

# 11.15: the link list like the web's (web/linklist.js ui(), sources.js): words of a row, the card, the search line
check('short name', [C.short_name(x) for x in ('The.Matrix.1999.1080p.BluRay.x264-GRP.mkv', 'Uncut.Gems.2019.720p.WEB.mkv',
                                                '@chan Fauda S02E03 720p HebSub.mp4', 'http://x.y/z Film [2010] WEBRip')],
      ['The Matrix 1999', 'Uncut Gems 2019', 'Fauda S02E03', 'Film 2010'])
check('langs of the engine label', C.langs_of(u'Film | 1080p | 2.1 GB | \u266a English + Hebrew \u2713 | \u2713'), ['English', 'Hebrew'])
check('langs unknown (engine word, any language)', [C.langs_of(u'F | \u266a ' + w) for w in (u'שפה לא ידועה', 'language unknown', u'язык неизвестен')], [[], [], []])
check('langs: dubbed name -> Hebrew, nothing -> none', (C.langs_of('Film', True), C.langs_of('Film')), (['@he'], []))
check('lang line: 3 + the rest', C.lang_line(['a', 'b', 'c', 'd', 'e'], lambda x: x.upper()), u'A + B + C +2')
check('clock', (C.clock(5423), C.clock(59), C.clock(0), C.clock('x')), (u'1:30:23', u'0:59', u'0:00', u'0:00'))
check('hdr', (C.hdr_of('F.2160p.DV.HEVC'), C.hdr_of('F.Dolby.Vision'), C.hdr_of('F.HDR10'), C.hdr_of('F.1080p')), ('Dolby', 'Dolby', 'HDR', ''))
check('Hebrew subtitles: the engine word in en / ru', (C.he_subs_in('Film | Hebrew subs'), C.he_subs_in(u'Ивр. субтитры')), (True, True))
check('name parts: engine row = file + chat; other = label', (C.name_parts('telescope', {'label': 'T | 1080p', 'plot': 'T.1080p.mkv\nChat'}),
      C.name_parts('youtube', {'label': 'L', 'plot': 'p'})), (('T.1080p.mkv', 'Chat'), ('L', '')))
# the same release from two places: one row, "+N sources", the copy kept as an alternate
mg = C.ladder_rows([('telescope', 'Telegram', [{'label': 'M | 1080p | 2.1 GB', 'plot': 'M.2019.1080p.WEB.x264.mkv\nChat A', 'file': 'a'},
                                                {'label': 'M | 1080p | 2.1 GB', 'plot': 'M.2019.1080p.WEB-DL.H264.mkv\nChat B', 'file': 'b'},
                                                {'label': 'M | 1080p | 2.1 GB', 'plot': 'M.2019.1080p.WEB.x265.mkv\nChat C', 'file': 'c'},
                                                {'label': 'M | 1080p | 3.4 GB', 'plot': 'M.2019.1080p.WEB.x264.mkv\nChat D', 'file': 'd'}])])
check('merge: same quality, size, source, codec -> one row', [(r['file'], r['also'], [x['file'] for x in r['alts']]) for r in mg],
      [('d', [], []), ('a', ['Chat B'], ['b']), ('c', [], [])])
check('merge: ranks counted after the fold', [r['rank'] for r in mg], [1, 2, 3])
_one = C.ladder_rows([('telescope', 'T', [{'label': 'M | 1080p | 2.1 GB', 'file': 'x'}])])[0]
check('merge: other sound languages stay apart', len(C.merge_same([dict(_one, langs=['English'], also=[], alts=[]),
                                                                   dict(_one, file='y', langs=['Russian'], also=[], alts=[])])), 2)
check('merge: same languages fold', len(C.merge_same([dict(_one, also=[], alts=[]), dict(_one, file='y', also=[], alts=[])])), 1)
check('ladder rows: hidden sources out', [r['kind'] for r in C.ladder_rows(groups, hide=['youtube'])], ['tg', 'tg', 'tg', 'tg'])
check('ladder rows: the row words', {k: rows[1][k] for k in ('name', 'from', 'hdr', 'langs', 'dur', 'also')},
      {'name': u'C 1080p 1.5GB מדובב', 'from': '', 'hdr': '', 'langs': ['@he'], 'dur': '', 'also': []})
check('ladder rows: the length from runtime', C.ladder_rows([('telescope', 'T', [{'label': 'x', 'file': 'f', 'runtime': 3725}])])[0]['dur'], u'1:02:05')
# the search line (web linklist.js search())
_t = lambda k, *a: '%s%r' % (k, a)
check('search line', [C.search_line(['A', 'B', 'C', 'A', 'D'], 4, False, _t), C.search_line(['A', 'B'], 0, False, _t),
                      C.search_line(['A'], 3, True, _t), C.search_line([], 3, False, _t), C.search_line([], 0, True, _t)],
      ["ll_in(4, \"ll_etc('A, B', 2)\")", "ll_in0('A, B',)", 'll_found(3,)', 'll_found(3,)', ''])
# the resume point (web resumeOf: after 30 s, before 95 %)
hist = [{'key': 'movie:1', 'progress': {'t': 3600, 'd': 7200}}, {'key': 'movie:2', 'progress': {'t': 20, 'd': 7200}},
        {'key': 'movie:3', 'progress': {'t': 7000, 'd': 7200}}, {'key': 'movie:4', 'progress': {'t': 99, 'd': 0}}, {'key': 'movie:5'}]
check('resume point', [C.resume_point(hist, 'movie:%d' % i) for i in range(1, 7)], [3600, 0, 0, 99, 0, 0])
# automatic play (web startAuto): early only a tested best that passes the rule; else the best at the end
ar = C.ladder_rows([('telescope', 'T', [{'label': 'A 1080p', 'file': 'a', 'tested': True}])])
check('auto: tested 1080p best starts early', C.auto_pick(ar, False)['file'], 'a')
ar = C.ladder_rows([('telescope', 'T', [{'label': 'A 720p', 'file': 'a', 'tested': True}])])
check('auto: a best that fails the rule waits for the end', (C.auto_pick(ar, False), C.auto_pick(ar, True)['file']), (None, 'a'))
# 11.14.4: as the web's best card, the first link that has not failed is the best even when nothing checked it yet
check('auto: an unchecked link is the best at the end', C.auto_pick(C.ladder_rows([('youtube', 'Y', [{'label': 'A 1080p', 'file': 'a'}])]), True)['file'], 'a')
check('best: a failed first link is passed over', C.best_index([{'state': 'failed', 'item': {}}, {'state': 'unknown', 'item': {}}]), 1)
check('best: only failed links, none', C.best_index([{'state': 'failed', 'item': {}}]), -1)
# a failed start: tried, and the best mark moves on
fr = C.ladder_rows([('telescope', 'T', [{'label': 'A 2160p', 'file': 'a'}, {'label': 'B 1080p', 'file': 'b'}])])
C.mark_failed(fr, 'a', 'x')
check('failed: tried, best moves to the next row', [(r['file'], r['state'], r.get('tried', False), r['best']) for r in fr],
      [('a', 'failed', True, False), ('b', 'ready', False, True)])

if fails:
    print('\n'.join('FAIL ' + f for f in fails))
    sys.exit(1)
print('BNWIN CORE OK')
