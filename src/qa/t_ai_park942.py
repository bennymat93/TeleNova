# 9.4.2: AI parks are per role (a failed translation must not silence transcription) and a recovered ear clears err
import os, sys, time
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'plugin.video.nova', 'resources', 'lib'))
import aieng
bad = []
def check(c, w):
    print(('ok   ' if c else 'FAIL ') + w)
    if not c: bad.append(w)
e = aieng.Engine()
asr = aieng.Provider('gemini', 'm1', lambda *a: [], kind='asr')
tr = aieng.Provider('gemini', 'm1', lambda *a: [], kind='tr')
e._park_model(tr, RuntimeError('invalid'), 60)
check(e._usable([asr]) == [asr], 'a parked translation model still transcribes')
check(e._usable([tr]) == [], 'the translation role itself is parked')
e._park_model(asr, RuntimeError('429'), 0.01)
time.sleep(0.05)
check(e._usable([asr]) == [asr], 'an ASR park expires on its own')
e.ctx = {'audio': lambda a, b: {'data': b'x', 'mime': 'audio/aac', 't0': a}}
e.asr_p, e.src_lang, e.err = [asr], 'en', 'asr_quota'
check(e._asr(0, 10) == [] and e.err == '', 'a working ear clears the stale asr_quota error')
print('FAILED: %d' % len(bad) if bad else 'ALL OK')
sys.exit(1 if bad else 0)  # 11.13.0: a failed check printed FAILED but exited 0, so CI counted it as passed
