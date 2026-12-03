# -*- coding: utf-8 -*-
"""4יג Kodi chapters logic (skipintro.py): chapter names he/en/ru, chapters -> segments, Player.Chapters marks,
chapter_state (seek to the next chapter's start, 'chapter' fallback, credits -> next on episodes), segments order
(chapters win over learned), state() edges, and the service wiring. No Kodi. Run: python t_skipintro.py"""
import io
import os
import sys

sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8', errors='replace')
HERE = os.path.dirname(os.path.abspath(__file__))
NOVA = os.path.join(HERE, '..', 'plugin.video.nova')
sys.path.insert(0, os.path.join(NOVA, 'resources', 'lib'))
import skipintro as SK  # noqa: E402

bad = []


def check(ok, what):
    print(('ok   ' if ok else 'FAIL ') + what)
    if not ok:
        bad.append(what)


# names
for n, k in (('Intro', 'intro'), ('Opening Credits', 'intro'), ('OP', 'intro'), ('פתיח', 'intro'), ('Заставка', 'intro'),
             ('Previously on', 'recap'), ('בפרקים הקודמים', 'recap'), ('Recap', 'recap'), ('ED', 'credits'),
             ('End Credits', 'credits'), ('Титры', 'credits'), ('כתוביות סיום', 'credits')):
    check(SK.kind_of(n) == k, 'kind_of(%r) == %s' % (n, k))
for n in ('Chapter 1', 'Chapter 02', '', None, 'Opener of the case', 'Endgame', 'Weekend', 'Legend'):
    check(SK.kind_of(n) is None, 'kind_of(%r) is None' % (n,))

# chapters -> segments
seg = SK.from_chapters([('Chapter 1', 0), ('Intro', 60), ('Chapter 3', 150), ('Credits', 2400)], 2500)
check(seg == {'intro': [60.0, 150.0], 'credits': [2400.0, 2500.0]}, 'segments from named chapters')
check(SK.from_chapters([('Intro', 30), ('Chapter', 10)], 100) == {'intro': [30.0, 100.0]}, 'unsorted chapters sorted')
check(SK.from_chapters([('Intro', 10), ('Opening', 20), ('X', 50)], 100) == {'intro': [10.0, 20.0]}, 'first intro kept')
check(SK.from_chapters([('Credits', 100)], 100) == {}, 'empty segment at the end dropped')
check(SK.from_chapters(None, 0) == {}, 'no chapters')

# Player.Chapters marks
check(SK.chapter_marks('0.00,2.40,6.00,96.00', 2500) == [0.0, 60.0, 150.0, 2400.0], 'percent marks -> seconds')
check(SK.chapter_marks('', 2500) == [] and SK.chapter_marks('1,2', 0) == [] and SK.chapter_marks('x,,120,5', 100) == [5.0],
      'bad marks ignored')

# chapter_state
marks = [0.0, 60.0, 150.0, 2400.0]
check(SK.chapter_state('Intro', '2', marks, 2500) == ('intro', 150.0), 'intro chapter -> next chapter start')
check(SK.chapter_state('Intro', '2', [], 2500) == ('intro', 'chapter'), 'no marks -> chapter action')
check(SK.chapter_state('Intro', '4', marks, 2500) == ('intro', 'chapter'), 'last chapter -> chapter action')
check(SK.chapter_state('Intro', 'x', marks, 2500) == ('intro', 'chapter'), 'bad index -> chapter action')
check(SK.chapter_state('Credits', '4', marks, 2500, episode=True) == ('next', 2500.0), 'episode credits -> next')
check(SK.chapter_state('Credits', '4', marks, 2500) == ('credits', 2500.0), 'film credits -> to the end')
check(SK.chapter_state('Credits', '4', marks, 0) == ('credits', 'chapter'), 'credits, unknown duration')
check(SK.chapter_state('Chapter 3', '3', marks, 2500) == (None, None), 'plain chapter -> nothing')

# segments + state edges
db = {}
SK.learn(db, '42', 1, 20, 90, now=1)
s = SK.segments([('Intro', 60), ('Body', 150)], 2500, db, '42', 1)
check(s['intro'] == [60.0, 150.0], 'chapters win over learned')
check(SK.segments([], 2500, db, '42', 1) == {}, 'owner rule: one manual skip is not certain -> no button')
SK.learn(db, '42', 1, 21, 91, now=2)
check(SK.segments([], 2500, db, '42', 1)['intro'] == [20.0, 90.0], 'learned after a consistent repeat')
d2 = {}
SK.learn(d2, '43', 1, 20, 90, now=1)
SK.learn(d2, '43', 1, 26, 96, now=2)
check(SK.segments([], 2500, d2, '43', 1) == {}, 'inconsistent repeat (6 s off) restarts the count')
# TheIntroDB: exact episode only
check(SK.from_introdb({'season': 1, 'episode': 3, 'intro': [30, 120]}, 0, '9', 1, 3) == {'intro': [30.0, 120.0]}, 'introdb exact ep')
check(SK.from_introdb({'season': 1, 'episode': 4, 'intro': [30, 120]}, 0, '9', 1, 3) == {}, 'introdb other ep -> nothing')
check(SK.from_introdb({'tmdb_id': 8, 'intro': [30, 120]}, 0, '9', 1, 3) == {}, 'introdb other show -> nothing')
check(SK.from_introdb([{'intro': [30, 120]}, {'intro': [40, 130]}], 0, '9', 1, 3) == {}, 'introdb several candidates -> nothing')
check(SK.from_introdb({'episode': None, 'intro': [30, 120]}, 0, '9', 1, 3) == {}, 'introdb show-level entry -> nothing')
# shared intro store client (flag off on 404)
SK.STORE['on'] = True
check(SK.store_key('9', 1, 3) == 'tv-9-s1-e3' and SK.store_key('', 1) == '', 'store key')
check(SK.store_get('https://h', 'k', lambda u: (200, {'s': 30, 'e': 120, 'kind': 'intro', 'conf': 'fingerprint'})) == {'intro': [30.0, 120.0]}, 'store certain record')
check(SK.store_get('https://h', 'k', lambda u: (200, {'s': 30, 'e': 120, 'kind': 'intro', 'conf': 'guess'})) == {}, 'store uncertain -> nothing')
check(SK.store_get('https://h', 'k', lambda u: (404, {'miss': True})) == {} and SK.STORE['on'], 'store key miss keeps the flag')
check(SK.store_put('https://h', 'k', 'intro', [30, 120], 'guess', lambda u, b: 200) is False, 'never PUT a guess')
check(SK.store_put('https://h', 'k', 'intro', [30, 120], 'chapters', lambda u, b: 204) is True, 'PUT certain')
check(SK.store_get('https://h', 'k', lambda u: (404, None)) == {} and not SK.STORE['on'], 'route 404 -> flag off')
check(SK.store_get('https://h', 'k', lambda u: (200, {'s': 30, 'e': 120, 'kind': 'intro', 'conf': 'chapters'})) == {}, 'flag off -> no calls')
SK.STORE['on'] = True
check(SK.state(s, 60) == ('intro', 150.0) and SK.state(s, 149.5) == (None, None) and SK.state(s, 59.9) == (None, None),
      'state edges')

# service wiring
svc = open(os.path.join(NOVA, 'service.py'), encoding='utf-8').read()
check('SK.chapter_state(' in svc and "Player.Chapters'" in svc, 'service uses chapter_state + Player.Chapters')
dfl = open(os.path.join(NOVA, 'default.py'), encoding='utf-8').read()
check("to == 'chapter'" in dfl and 'ChapterOrBigStepForward' in dfl, 'skip_now keeps the chapter fallback')

print('\n%d failed' % len(bad) if bad else '\nall ok')
def t_introdb_layer():

    assert SK.from_introdb({'intro': {'start': 30, 'end': 120}}) == {'intro': [30.0, 120.0]}
    assert SK.from_introdb({'data': {'intro': [{'start_ms': 5000, 'end_ms': 95000}]}}) == {'intro': [5.0, 95.0]}
    assert SK.from_introdb({'intro': {'start': 0, 'end': 5}}) == {}          # too short
    assert SK.fetch_introdb('1', 1, 2, lambda u: {'recap': [0, 40]}) == {'recap': [0.0, 40.0]}
    SK.INTRODB_CACHE.clear()
    assert SK.fetch_introdb('1', 1, 2, lambda u: 1 / 0) == {}
    assert SK.fetch_introdb('', 1, 2, lambda u: {}) == {}
    # the real answer (live 03/12/2026, Breaking Bad S01E02), exact match, null ends, cache
    live = {'tmdb_id': 1396, 'type': 'tv', 'season': 1, 'episode': 2,
            'intro': [{'start_ms': 314499, 'end_ms': 331115}], 'credits': [{'start_ms': 2848491, 'end_ms': None}]}
    assert SK.from_introdb(live, 2900, '1396', 1, 2) == {'intro': [314.499, 331.115], 'credits': [2848.491, 2900.0]}
    assert SK.from_introdb(live, 0, '1396', 1, 3) == {}
    assert SK.from_introdb(live, 0, '1', 1, 2) == {}
    assert SK.from_introdb({'intro': [{'start_ms': None, 'end_ms': 60000}]}) == {'intro': [0.0, 60.0]}
    assert SK.from_introdb({'intro': [{'start_ms': 0, 'end_ms': 10000}]}) == {}    # too short
    calls = []
    def g(u):
        calls.append(u)
        assert u == 'https://api.theintrodb.org/v2/media?tmdb_id=1396&season=1&episode=2', u
        return live
    SK.INTRODB_CACHE.clear()
    assert SK.fetch_introdb('1396', 1, 2, g)['intro'] == [314.499, 331.115]
    assert SK.fetch_introdb('1396', 1, 2, g)['intro'] == [314.499, 331.115]
    assert len(calls) == 1


t_introdb_layer()
print('t_introdb_layer OK')

sys.exit(1 if bad else 0)

