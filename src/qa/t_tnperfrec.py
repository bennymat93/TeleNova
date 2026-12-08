# -*- coding: utf-8 -*-
"""V10: timing records in Kodi (tnperfrec.py - the twin of the debug layer of web/perf.js).
Off by default = nothing is written; on = one JSON line per press with the web record's shape, the failure reason,
stalls / jumps read once a second, the aggregate per source type; never an address or a name in the file.
No Kodi, no network. Run: python t_tnperfrec.py"""
import ast
import hashlib
import importlib
import importlib.util
import io
import json
import os
import shutil
import sys
import tempfile

sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8', errors='replace')
HERE = os.path.dirname(os.path.abspath(__file__))
NOVA = os.path.join(HERE, '..', 'plugin.video.nova')
TELE = os.path.join(HERE, '..', 'plugin.video.telescope')
bad = []


def check(cond, what):
    print(('ok   ' if cond else 'FAIL ') + what)
    if not cond:
        bad.append(what)


for m in ('xbmc', 'xbmcgui', 'xbmcaddon', 'xbmcvfs'):
    sys.modules.pop(m, None)
sys.path.insert(0, NOVA)
P = importlib.import_module('resources.lib.tnperf')
R = importlib.import_module('resources.lib.tnperfrec')
tmp = tempfile.mkdtemp(prefix='tnperfrec-')
path = os.path.join(tmp, R.FILE)
quiet = lambda m: None  # noqa: E731


def lines():
    try:
        with open(path) as f:
            return [json.loads(x) for x in f.read().splitlines()]
    except IOError:
        return []


# ------------------------------------------------------------------ off (the default)
R.configure(tmp, None)
check(R.enabled(now=1000.0) is False, 'outside Kodi, no flag file: off')
R.configure(tmp, False)
P.mark('click', 'play', now=100.0, log=quiet)
P.mark('resolved', 'link=1 of 3', now=100.8, log=quiet)
P.mark('av_started', now=102.0, log=quiet)
R.note('gave_up', 'x')
check(R.tick(103.0, lambda c: True) is None and not os.path.exists(path), 'off: nothing is written, tick does nothing')
check(P.mark('first_byte', now=101.0, log=quiet) == '[TN-PERF] stage=first_byte ms=1000', 'off: the log line of tnperf is unchanged')
io.open(os.path.join(tmp, R.FLAG), 'w').close()
R.configure(tmp, None)
check(R.enabled(now=2000.0) is True, 'the flag file perf_record.on turns it on (no setting needed)')
os.remove(os.path.join(tmp, R.FLAG))
check(R.enabled(now=2005.0) is True and R.enabled(now=2016.0) is False, 'the switch is read again after 15 s, not at every stage')

# ------------------------------------------------------------------ on: a start that plays
R.configure(tmp, True)
P.mark('click', 'play', now=100.0, log=quiet)
P.mark('list_partial', 'rows=7', now=100.4, log=quiet)
P.mark('picked', 'row=1 of 7', now=101.0, log=quiet)
P.mark('resolved', 'link=1 of 7', now=101.8, log=quiet)
R.note('src', 'rd', now=101.8)
P.mark('first_byte', 'https://secret.example/a.mkv?token=abc', now=102.1, log=quiet)
check(not lines(), 'nothing is written before the start is over')
P.mark('av_started', now=103.25, log=quiet)
got = lines()
check(len(got) == 1 and got[0]['out'] == 'playing' and got[0]['src'] == 'rd' and got[0]['app'] == 'kodi' and got[0]['ms'] == 3250,
      'av_started writes the record: playing, source rd, 3250 ms')
check([(s['s'], s['t']) for s in got[0]['st']] == [('click', 0), ('list_partial', 400), ('picked', 1000), ('resolved', 1800),
                                                  ('first_byte', 2100), ('av_started', 3250), ('first_frame', 3250)],
      'the stages with their milliseconds; av_started is also first_frame (the web name)')
check(got[0]['st'][3].get('x') == 'link=1 of 7' and 'x' not in got[0]['st'][4], 'a number note is kept, an address is dropped')
check(sorted(k for k in got[0] if k != 'app') == ['at', 'id', 'kind', 'ms', 'out', 'src', 'st'], 'the fields of a web record')

# stalls and jumps, once a second (slowwatch's loop)
state = {'Player.HasVideo': True, 'Player.Paused': False, 'Player.Caching': False, 'Player.Seeking': False}
cond = lambda c: state.get(c, False)  # noqa: E731
t = 104.0
for i in range(121):                    # the first tick opens the session, then 120 s of playing
    R.tick(t, cond); t += 1
state['Player.Caching'] = True
for i in range(3):
    R.tick(t, cond); t += 1
state['Player.Caching'] = False
for i in range(10):
    R.tick(t, cond); t += 1
state['Player.Seeking'] = True
R.tick(t, cond); t += 1
state['Player.Seeking'], state['Player.Caching'] = False, True      # loading right after the jump belongs to it
R.tick(t, cond); t += 1
state['Player.Caching'] = False
R.tick(t, cond); t += 1
state['Player.Paused'], state['Player.Caching'] = True, True        # loading while paused is not a stall
for i in range(5):
    R.tick(t, cond); t += 1
state['Player.Paused'], state['Player.Caching'] = False, False
for i in range(20):
    R.tick(t, cond); t += 1
state['Player.HasVideo'] = False
end = R.tick(t, cond)
check(end and end['ev'] == 'end' and end['stall'] == {'n': 1, 'ms': 3000} and end['seek'] == [2000], 'one stall of 3 s, one jump of 2 s (with its loading)')
check(end and 148000 <= end['play'] <= 152000, 'about 150 s played (%s)' % (end and end['play']))
check(R.tick(t + 1, cond) is None and len(lines()) == 2, 'the end line is written once')

# ------------------------------------------------------------------ on: failures
P.mark('click', 'play', now=500.0, log=quiet)
R.note('src', '', now=500.5)
R.note('pb_error', 'player', now=506.0)
rec = R.note('gave_up', 'all_links_failed', now=507.0)
check(rec and rec['out'] == 'error' and rec['why'] == 'all_links_failed' and rec['src'] == 'tg' and rec['fails'] == 1 and rec['ms'] == 7000,
      'the chain gave up: error + reason + how many starts Kodi refused; a row without a backend is Telegram')
check(R.note('gave_up', 'again', now=508.0) is None, 'a closed record is not written twice')
P.mark('click', 'playrd', now=600.0, log=quiet)
R.note('pb_error', 'player', now=604.0)
P.mark('click', 'playtg', now=700.0, log=quiet)      # the press before never started and Kodi reported an error
P.mark('click', 'play', now=800.0, log=quiet)        # this one was simply left
P.mark('click', 'play', now=900.0, log=quiet)
R.note('src', 'torrent', now=901.0)
P.mark('resolved', now=903.0, log=quiet)
P.mark('av_started', now=905.0, log=quiet)
recs = R.load(path)
check([(r['src'], r['out'], r.get('why')) for r in recs] == [('rd', 'playing', None), ('tg', 'error', 'all_links_failed'), ('rd', 'error', 'start_failed'),
                                                           ('tg', 'closed', None), ('direct', 'closed', None), ('torrent', 'playing', None)],
      'six presses, six records: %s' % [(r['src'], r['out'], r.get('why')) for r in recs])
check(recs[0].get('stall') == {'n': 1, 'ms': 3000} and recs[0].get('seek') == [2000] and 'play' in recs[0], 'load(): the end line joins its record')

# ------------------------------------------------------------------ aggregate / export
agg = R.aggregate(recs)
check(agg['rd']['n'] == 2 and agg['rd']['ok'] == 1 and agg['rd']['failRate'] == 0.5 and agg['rd']['reasons'] == {'start_failed': 1},
      'rd: failure rate and reasons')
check(agg['rd']['firstFrame'] == {'n': 1, 'median': 3250, 'worst': 3250} and agg['rd']['resolve']['median'] == 1800 and
      agg['rd']['seek']['worst'] == 2000 and 23.0 <= agg['rd']['stallsPerHour'] <= 25.0, 'rd: first frame, resolve, seek, stalls per hour')
check(agg['tg']['closed'] == 1 and agg['tg']['failed'] == 1 and agg['torrent']['firstFrame']['median'] == 5000, 'tg and torrent groups')
ex = R.export(path)
check(ex['v'] == 1 and ex['app'] == 'kodi' and len(ex['records']) == 6 and set(ex['aggregate']) == set(['rd', 'tg', 'direct', 'torrent']), 'export: records + aggregate')
raw = io.open(path, encoding='utf-8').read()
check('secret' not in raw and 'token' not in raw and 'http' not in raw and '.mkv' not in raw, 'no address, no token, no file name in the file')
check(R.note_of('magnet:?xt=urn:btih:abc') == '' and R.note_of('x' * 99) == 'x' * 40 and R.note_of('a\nb  c!') == 'a b c', 'notes: one line, 40 characters, no address')

# the file is turned over past 1 MB
with open(path, 'a') as f:
    f.write('x' * (R.MAX_BYTES + 10) + '\n')
P.mark('click', 'play', now=1000.0, log=quiet)
P.mark('av_started', now=1001.0, log=quiet)
check(os.path.exists(path + '.1') and os.path.getsize(path) < 2000, 'past 1 MB the file is turned over once')

# ------------------------------------------------------------------ inside (fake) Kodi: two processes, one record
import tn_fakekodi  # noqa: E402
st = tn_fakekodi.install()
R.configure(tmp, True)
os.remove(path)
P.mark('click', 'playrd', now=10.0)
R2 = importlib.util.module_from_spec(importlib.util.spec_from_file_location('tnperfrec_other_process', os.path.join(NOVA, 'resources', 'lib', 'tnperfrec.py')))
R2.__spec__.loader.exec_module(R2)
R2.configure(tmp, True)
st.PROPS[R.PROP] = st.PROPS.get(R.PROP) or ''
check('"open":1' in st.PROPS[R.PROP], 'in Kodi the open record is a Home-window property')
R2.feed('resolved', 700, 'rd', now=10.7)
P.mark('av_started', now=12.0)
got = lines()
check(len(got) == 1 and [s['s'] for s in got[0]['st']] == ['click', 'resolved', 'av_started', 'first_frame'] and got[0]['src'] == 'rd',
      'a stage from another process (the service) lands in the same record')
for m in ('xbmc', 'xbmcgui', 'xbmcaddon', 'xbmcvfs'):
    sys.modules.pop(m, None)

# ------------------------------------------------------------------ the files
sha = lambda p: hashlib.sha256(io.open(p, 'rb').read()).hexdigest()  # noqa: E731
for name in ('tnperfrec.py', 'tnperf.py'):
    a, b = os.path.join(NOVA, 'resources', 'lib', name), os.path.join(TELE, 'resources', 'lib', name)
    check(sha(a) == sha(b), '%s: the same file in both add-ons' % name)
    ast.parse(io.open(a, encoding='utf-8').read(), feature_version=(3, 8))
check(True, 'Python 3.8 syntax')
router = io.open(os.path.join(TELE, 'resources', 'lib', 'router.py'), encoding='utf-8').read()
check(all(("_prec('%s'" % s) in router for s in ('src', 'pb_error', 'gave_up')), 'router.py feeds src / pb_error / gave_up')
check('tnperfrec.tick(time.time(), cond)' in io.open(os.path.join(NOVA, 'resources', 'lib', 'slowwatch.py'), encoding='utf-8').read(),
      'slowwatch.run feeds the once-a-second tick')
check('id="perf_record" type="bool" default="false" visible="false"' in io.open(os.path.join(NOVA, 'resources', 'settings.xml'), encoding='utf-8').read(),
      'the hidden setting perf_record, off by default')
shutil.rmtree(tmp, ignore_errors=True)
print('FAILED: %d' % len(bad) if bad else 'ALL OK (0 failed)')
sys.exit(1 if bad else 0)
