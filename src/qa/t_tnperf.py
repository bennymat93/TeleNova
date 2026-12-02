# -*- coding: utf-8 -*-
"""6.7.5: [TN-PERF] start timing lines (telescope tnperf.py). Run: python t_tnperf.py"""
import importlib.util
import io
import os
import sys

sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8', errors='replace')
HERE = os.path.dirname(os.path.abspath(__file__))
LIB = os.path.join(HERE, '..', 'plugin.video.telescope', 'resources', 'lib')
bad = []


def check(cond, what):
    print(('ok   ' if cond else 'FAIL ') + what)
    if not cond:
        bad.append(what)


for m in ('xbmc', 'xbmcgui'):
    sys.modules.pop(m, None)
spec = importlib.util.spec_from_file_location('tnperf_pure', os.path.join(LIB, 'tnperf.py'))
P = importlib.util.module_from_spec(spec)
spec.loader.exec_module(P)

# ------------------------------------------------------------------ fmt (pure)
check(P.fmt('first_byte', 1234.4) == '[TN-PERF] stage=first_byte ms=1234', 'fmt: stage and whole milliseconds')
check(P.fmt('resolved', 80, 'link=2 of 5') == '[TN-PERF] stage=resolved ms=80 link=2 of 5', 'fmt: a short note after it')
check(P.fmt('a b\nc', -5, 'x\ny  z') == '[TN-PERF] stage=abc ms=0 x y z', 'fmt: one line, no negative time, a clean stage name')
check(len(P.fmt('s', 1, 'n' * 500)) < 120, 'fmt: a long note is cut')
check(P.fmt('', None) == '[TN-PERF] stage=stage ms=0', 'fmt: nothing given still makes a line')
check(set(P.STAGES) == set(['click', 'list_partial', 'list_full', 'picked', 'resolved', 'first_byte', 'av_started']),
      'the stages of the design')

# ------------------------------------------------------------------ mark, outside Kodi (memory)
lines = []
check(P.mark('first_byte', now=50.0, log=lines.append) == '' and not lines, 'no press yet: nothing is logged')
check(P.mark('click', 'play', now=100.0, log=lines.append) == '[TN-PERF] stage=click ms=0 play', 'click starts a press')
check(P.mark('list_partial', 'rows=7', now=101.5, log=lines.append) == '[TN-PERF] stage=list_partial ms=1500 rows=7',
      'a stage counts from the press')
check(P.mark('first_byte', now=103.25, log=lines.append) == '[TN-PERF] stage=first_byte ms=3250', 'first_byte')
check(P.mark('first_byte', now=104.0, log=lines.append) == '', 'the second first_byte of the same press is dropped')
check(P.mark('av_started', now=100.0 + P.MAX_AGE + 1, log=lines.append) == '', 'a press older than MAX_AGE is over')
check(P.mark('av_started', now=90.0, log=lines.append) == '', 'a clock that went back logs nothing')
P.mark('click', now=300.0004, log=lambda m: None)
check(P.mark('picked', now=300.0001, log=lambda m: None) == '[TN-PERF] stage=picked ms=0', 'a stage in the same millisecond as the press is logged (0 ms)')
P.mark('click', 'play', now=100.0, log=lambda m: None)
P.mark('list_partial', now=101.5, log=lambda m: None)
P.mark('first_byte', now=103.25, log=lambda m: None)
check(len(lines) == 3, 'three lines were logged: %s' % lines)
check(P.mark('click', now=200.0, log=lines.append) and P.mark('first_byte', now=200.4, log=lines.append).endswith('ms=400'),
      'a new press starts the stages again')
check(P.mark('resolved', now='soon', log=lines.append) == '', 'a bad clock never raises')

# ------------------------------------------------------------------ mark, inside (fake) Kodi: the Home window carries t0
import tn_fakekodi  # noqa: E402
st = tn_fakekodi.install()
P.mark('click', now=10.0)
check(st.PROPS.get(P.PROP_T0) == '10.000' and st.LOG == ['[TN-PERF] stage=click ms=0'],
      'in Kodi: t0 is a Home-window property and the line goes to the Kodi log')
spec2 = importlib.util.spec_from_file_location('tnperf_other_process', os.path.join(LIB, 'tnperf.py'))
P2 = importlib.util.module_from_spec(spec2)
spec2.loader.exec_module(P2)
check(P2.mark('first_byte', 'chunk=0 wait=310ms', now=10.9) == '[TN-PERF] stage=first_byte ms=900 chunk=0 wait=310ms',
      'another process (the service) counts from the same press')
check(P.mark('first_byte', now=11.5) == '', 'and the plugin then knows the stage was already logged')

text = io.open(os.path.join(LIB, 'tnperf.py'), encoding='utf-8').read()
check('print(' not in text and 'url' not in text.split('"""', 2)[2].lower(), 'no address is ever part of a line')
router = io.open(os.path.join(LIB, 'router.py'), encoding='utf-8').read()
for stage in ('click', 'list_partial', 'list_full', 'picked', 'resolved', 'av_started'):
    check("_perf('%s'" % stage in router, 'router marks %s' % stage)
check("perf('first_byte'" in io.open(os.path.join(LIB, 'stream.py'), encoding='utf-8').read() and
      'self.app.perf = tnperf.mark' in io.open(os.path.join(LIB, 'service.py'), encoding='utf-8').read(),
      'the stream server marks first_byte through the service')

print('FAILED: %d' % len(bad) if bad else 'ALL OK (0 failed)')
sys.exit(1 if bad else 0)
