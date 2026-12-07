# -*- coding: utf-8 -*-
"""V9.0 (4יד) Kodi "Fell asleep" receiver (sleepwatch.py): pairing channel, message whitelist (no HR), staleness,
position ring, resume math, prompt timing, the gate list, REPLAY traces (asleep -> prompt -> act; awake answer;
input during the delay; stale hub; learning mode; live; modal dialog), learning, log rows, marks, strings and the
Kodi wiring (service / default / settings ids = web twins). No Kodi. Run: python t_sleepwatch.py"""
import io
import json
import os
import re
import sys
import time

sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8', errors='replace')
HERE = os.path.dirname(os.path.abspath(__file__))
NOVA = os.path.join(HERE, '..', 'plugin.video.nova')
sys.path.insert(0, os.path.join(NOVA, 'resources', 'lib'))
import sleepwatch as SW  # noqa: E402

bad = []


def check(ok, what):
    print(('ok   ' if ok else 'FAIL ') + what)
    if not ok:
        bad.append(what)


# --- pairing / messages
check(SW.channel('abcde-fghjk') == SW.channel('ABCDEFGHJK') and len(SW.channel('ABCDEFGHJK')) == 32, 'channel normalised, 32 hex')
check(re.match('^[0-9a-f]{32}$', SW.channel('ABCDEFGHJK')) is not None, 'channel is hex (Worker /link/<32hex>)')
check(SW.channel('abc') == '', 'short code refused')
c = SW.new_code()
check(len(c) == 11 and c[5] == '-' and not set(c.replace('-', '')) - set(SW.CODE_ABC), 'new code format')
m = SW.parse(json.dumps({'v': 1, 'seq': 3, 'state': 'asleep', 'conf': 0.9, 'tier': 'A', 'onset_age_s': 900,
                         'detect_age_s': 300, 'hb': 7, 'hr': 52, 'rr': [1, 2]}).encode())
check(m is not None and 'hr' not in m and 'rr' not in m, 'parse drops anything outside the whitelist (no HR)')
check(SW.parse(b'{"v":2,"state":"asleep"}') is None and SW.parse(b'xx') is None and
      SW.parse(b'{"v":1,"state":"zzz"}') is None, 'unknown version/state/garbage = None')
check(SW.parse(json.dumps({'v': 1, 'state': 'asleep', 'onset_age_s': 99999}).encode()) is None, 'absurd ages refused')

# --- link freshness
lk = SW.Link()
lk.feed(m, 1000)
check(lk.fresh(1000 + 60) and not lk.fresh(1000 + 91), 'stale after 90 s')
lk.feed(m, 1080)            # same seq/hb again: not new
check(not lk.fresh(1000 + 91), 'repeated message does not refresh')

# --- ring + resume
r = SW.Ring()
for i in range(0, 600, 10):
    r.add(5000 + i, 'tv:1:1:1', i)
check(r.at(5000 + 305)[2] == 300 and r.at(10)[2] == 0, 'ring maps a clock time to a position')
check(SW.resume_pos('onset', 1200, 2400, 900, 300) == 900, 'default resume = min(stop-delay-margin, onset-margin)')
check(SW.resume_pos('owner', 1200, 2400, 900, 300) == 1200, 'owner formula')
check(SW.resume_pos('stop', 1200, 2400, 900, 300) == 2400, 'stop point')
check(SW.resume_pos('onset', 100, 200, 900, 300) == 0, 'never negative')

# --- prompt timing
check(SW.prompt_answered(0, 10, 90, -1), 'early return = answered (awake)')
check(not SW.prompt_answered(0, 90, 90, -1), 'return at the deadline = timeout')
check(SW.prompt_answered(0, 90, 90, 1) and SW.prompt_answered(0, 90, 90, 2), 'any button = answered')

# --- replay traces
NIGHT = time.mktime((2026, 12, 3, 23, 0, 0, 0, 0, -1))


def replay(trace, cfg=None, answer=None, obs_after=None):
    """trace: list of (dt, obs-overrides, msg-or-None). Returns the list of events"""
    base = {'on': True, 'delay_min': 15, 'prompt_s': 90, 'cool_min': 30}
    base.update(cfg or {})
    w = SW.Watch(base)
    out = []
    t0 = NIGHT
    idle = 0
    for dt, ov, msg in trace:
        t = t0 + dt
        o = {'playing': True, 'paused': False, 'key': 'tv:1:1:1', 'pos': dt, 'live': False, 'idle_s': dt,
             'session_s': dt, 'modal': False}
        o.update(ov)
        e = w.step(t, o, msg)
        if e:
            out.append(e[0])
            if e[0] == 'prompt':
                o2 = dict(o, **(obs_after or {}))
                if 'idle_s' not in (obs_after or {}):
                    o2['idle_s'] = o['idle_s'] + 90
                res, ev = w.prompt_done(t + 90, answer, o2)
                out.append(res)
                out.append(ev)
    return out


def msg(seq, state='asleep', onset=900, det=60):
    return {'v': 1, 'seq': seq, 'state': state, 'conf': 0.8, 'tier': 'A', 'onset_age_s': onset, 'detect_age_s': det, 'hb': seq}


def trace(minutes, state_at=None, **ov):
    tr = []
    for k in range(0, minutes * 4):
        dt = 900 + k * 15            # starts 15 min into the session
        st = state_at(dt) if state_at else 'asleep'
        o = {}
        for name, f in ov.items():
            o[name] = f(dt)
        tr.append((dt, o, msg(k + 1, st)))
    return tr


ev = replay(trace(40), answer=False)
check(ev[:2] == ['detected', 'prompt'] and ev[2] == 'act', 'asleep -> detected -> prompt -> act (unanswered)')
check(ev[3]['prompt'] == 'unanswered' and ev[3]['onset_pos'] <= 900, 'onset back-dated on the timeline')
ev = replay(trace(40), answer=True)
check(ev[2] == 'awake' and ev[3]['prompt'] == 'answered', 'any answer = awake, never acts')
check('act' not in replay(trace(40), answer=False, obs_after={'paused': True, 'idle_s': 5}), 'input during the prompt = no action')
tr = trace(40, idle_s=lambda dt: dt if dt < 1500 else dt - 1500)          # a key press at 25 min (inside the delay)
ev = replay(tr, answer=False)
check('cancel' in ev and 'act' not in ev[:ev.index('cancel') + 1], 'input during the delay cancels')
tr = trace(40)
for i in range(20, len(tr)):
    tr[i] = (tr[i][0], tr[i][1], None if i > 20 else tr[i][2])          # hub goes silent
check('act' not in replay(tr, answer=False) and 'cancel' in replay(tr, answer=False), 'silent hub -> cancel, never act')
check(replay(trace(40, state_at=lambda dt: 'drowsy'), answer=False) == [], 'drowsy never acts')
check(replay(trace(40), cfg={'learning': True}, answer=False)[:1] == ['learning'] and
      'act' not in replay(trace(40), cfg={'learning': True}, answer=False), 'learning mode only logs')
check(replay(trace(40, live=lambda dt: True), answer=False) == [], 'live TV off by default')
check('act' not in replay(trace(40, modal=lambda dt: True), answer=False), 'a modal dialog open -> prompt not shown, no act')
check(replay(trace(40, idle_s=lambda dt: 100), answer=False) == [], 'recent input (idle < 10 min) blocks detection')
check(replay(trace(40), cfg={'on': False}, answer=False) == [], 'feature off = nothing')
check(replay(trace(40, session_s=lambda dt: 300), answer=False) == [], 'less than 10 min played = nothing')
day = [(dt, o, mm) for dt, o, mm in trace(40)]
w = SW.Watch({'on': True})
check(w.gate(time.mktime((2026, 12, 3, 14, 0, 0, 0, 0, -1)), {}) in ('no_data',), 'gate order: data first')
check(not SW.in_hours(time.mktime((2026, 12, 3, 14, 0, 0, 0, 0, -1)), 20, 6) and
      SW.in_hours(time.mktime((2026, 12, 4, 2, 0, 0, 0, 0, -1)), 20, 6), 'active hours wrap midnight')
check(SW.night_of(time.mktime((2026, 12, 4, 0, 30, 0, 0, 0, -1))) == '2026-12-03', '00:30 belongs to the evening before')

# --- learning
lr = SW.learn_from({}, 'awake')
lr = SW.learn_from(lr, 'awake')
check(SW.learned_extra(lr) == 10 and lr['prompts'] == 2, 'awake answers add waiting time')
lr = SW.learn_from(lr, 'asleep')
check(SW.learned_extra(lr) == 9, 'confirmed sleep lowers it slowly')
check(SW.learned_extra({'extra': 99}) == 30, 'capped at 30 min')

# --- rows / marks / accuracy
evd = {'id': 'e1', 'detected_at': NIGHT, 'detected_pos': 1800, 'onset_clock': NIGHT - 900, 'onset_key': 'tv:1:1:1',
       'onset_pos': 1500, 'conf': 0.8, 'tier': 'A', 'prompt': 'unanswered', 'delay_s': 900}
ct = {'key': 'tv:1:1:1', 'label': 'Show S01E01', 'play': 'plugin://x'}
row = SW.make_row(evd, ct, 'paused', NIGHT + 1000, {'rule': 'onset', 'margin_min': 5, 'prompt_s': 90}, stop_pos=2700)
check(row['mark'] and row['resume']['default_pos'] == 1200, 'row: mark + resume from onset - margin')
check('hr' not in json.dumps(row).lower().replace('thumb', ''), 'row holds no heart-rate field')
st = SW.add_row({}, row, NIGHT + 1000)
check(SW.marked(st, 'tv:1:1:1') is not None and len(SW.marks(st)) == 1, 'marked')
check(not SW.clear_if_past(st, 'tv:1:1:1', 2700, NIGHT) and SW.clear_if_past(st, 'tv:1:1:1', 2800, NIGHT), 'mark clears past stop+60')
st = SW.add_row({}, dict(row), NIGHT + 1000)
SW.set_feedback(st, 'e1', 'awake', NIGHT)
check(SW.marked(st, 'tv:1:1:1') is None and SW.accuracy(st)['feedback_awake'] == 1, 'false alarm feedback unmarks + counts')
check(SW.accuracy(SW.add_row({}, dict(row, feedback='')))['precision'] is None, 'no feedback = no precision claim')
old = dict(row, id='old', ts=NIGHT - 400 * 86400)
check(len(SW.add_row({'rows': [old]}, row, NIGHT)['rows']) == 1, 'rows older than 365 days dropped')

# --- strings, no medical claim
for k, v in SW.STR.items():
    check(len(v) == 3 and all(v), 'string %s he/en/ru' % k)
txt = ' '.join(' '.join(v) for v in SW.STR.values()).lower()
check('diagnos' not in txt and 'apnea' not in txt and 'not medical' in txt, 'no medical claims, disclaimer present')
check('%' in SW.s('prompt_t', 'he') and SW.s('prompt_t', 'he').count('%') == SW.s('prompt_t', 'ru').count('%'), 'format args aligned')
for lang in ('he', 'en', 'ru'):
    try:
        SW.s('stats_t', lang) % dict(SW.accuracy({}), prec='-')
        SW.s('done_t', lang) % ('23:00', 'x')
        SW.s('row_t', lang) % ('a', 'b', 'c', 'd')
        check(True, 'formats %s' % lang)
    except Exception as e:
        check(False, 'formats %s: %s' % (lang, e))

# --- two clocks: intervals on `now` (monotonic in Kodi), time of day on `wall`
check(SW.prompt_answered(1000.0, 1010.0, 90, -1) and not SW.prompt_answered(7.5, 97.5, 90, False),
      'prompt timing works on small monotonic readings')
check(SW.prompt_answered(500.0, 100.0, 90, -1), 'a clock that ran backwards is never a timeout (fail-safe: answered)')


def replay2(jump_at=None, jump=0, wall0=NIGHT, cfg=None):
    """the 40-minute asleep trace on a monotonic clock that starts at 5 s; the wall clock may jump on the way"""
    base = {'on': True, 'delay_min': 15, 'prompt_s': 90, 'cool_min': 30}
    base.update(cfg or {})
    w2 = SW.Watch(base)
    out, off = [], 0
    for dt, ov, mm in trace(40):
        if jump_at is not None and dt >= jump_at:
            off = jump
        o = {'playing': True, 'paused': False, 'key': 'tv:1:1:1', 'pos': dt, 'live': False, 'idle_s': dt,
             'session_s': dt, 'modal': False}
        e = w2.step(5.0 + dt, o, mm, wall0 + dt + off)
        if e:
            out.append((e[0], dt, e[1]))
            if e[0] == 'prompt':
                res, ev2 = w2.prompt_done(5.0 + dt + 90, False, dict(o, idle_s=dt + 90), wall0 + dt + 90 + off)
                out.append((res, dt + 90, ev2))
    return out


ev = replay2()
check([x[0] for x in ev[:3]] == ['detected', 'prompt', 'act'], 'monotonic now + separate wall: detected -> prompt -> act')
check(abs(ev[0][2]['onset_clock'] - (NIGHT + ev[0][1] - 900)) < 1 and abs(ev[0][2]['detected_at'] - (NIGHT + ev[0][1] - 60)) < 1,
      'event clock times are wall times (log, popup, night)')
check(ev[0][2]['prompt_at'] < 1e6 and ev[1][1] - ev[0][1] == 15 * 60 - 60, 'prompt_at is on the interval clock: delay - detect age')
ev_j = replay2(jump_at=1200, jump=2 * 3600)             # wall +2 h inside the delay (still night)
check([(x[0], x[1]) for x in ev_j[:3]] == [(x[0], x[1]) for x in ev[:3]],
      'a wall clock jump inside the delay neither shortens it nor makes the hub stale')
ev_b = replay2(jump_at=1200, jump=-3600)                # wall -1 h (22:xx, still inside the hours)
check([(x[0], x[1]) for x in ev_b[:3]] == [(x[0], x[1]) for x in ev[:3]], 'a wall clock set back changes nothing either')
check(replay2(wall0=time.mktime((2026, 12, 3, 13, 0, 0, 0, 0, -1))) == [], 'active hours are judged on the wall clock')
check(replay2(cfg={'ignore_until': NIGHT + 86400}) == [], '"ignore tonight" is judged on the wall clock')
w = SW.Watch({'on': True, 'naps': True})
w.link.feed(msg(1), 5.0)
check(w.gate(5.0, {'playing': True, 'session_s': 900}) == '' and w.gate(5.0 + SW.STALE_S + 1, {'playing': True, 'session_s': 900}) == 'no_data',
      'hub freshness on the interval clock')

# --- shared with sleepcore.py (the twin of web/sleepcore.js): one definition for both sides
import sleepcore as SC  # noqa: E402
check((SW.STALE_S, SW.MIN_SESSION_S, SW.QUIET_S) == (SC.DEFAULTS['hubStaleS'], SC.DEFAULTS['minPlayedS'], SC.DEFAULTS['inputQuietS'])
      == (90, 600, 600), 'timing constants come from sleepcore.DEFAULTS (values unchanged)')
d0 = SW.Watch.DEFAULTS
check((d0['delay_min'], d0['prompt_s'], d0['cool_min'], d0['start_h'], d0['end_h']) == (15, 90, 30, 20, 6),
      'Watch defaults = sleepcore defaults (values unchanged)')
same_h = True
for hh in range(24):
    ts = time.mktime((2026, 12, 3, hh, 30, 0, 0, 0, -1))
    for a, b in ((20, 6), (6, 20), (0, 0), (23, 1), (8, 8)):
        old = True if a == b else ((a <= hh < b) if a < b else (hh >= a or hh < b))
        same_h = same_h and SW.in_hours(ts, a, b) == old == SC.inHours(hh, a, b)
check(same_h, 'in_hours = sleepcore.inHours, same answers as the old private copy (24 h x 5 ranges)')
same_n = True
for k in range(0, 400):
    ts = NIGHT - 200 * 86400 + k * 86400 + (k * 3511) % 86400 + 0.25
    same_n = same_n and SW.night_of(ts) == time.strftime('%Y-%m-%d', time.localtime(ts - 6 * 3600))
check(same_n, 'night_of = sleepcore.night, same dates as the old private copy (400 moments over 13 months)')
same_r = True
for rule in ('onset', 'owner', 'stop', 'other'):
    for on in (None, 0, 100, 1200.4, 5000):
        for stp in (0, 200, 2400.9, 7000):
            for dl in (0, 900):
                for mg in (0, 300):
                    onp = float(on if on is not None else stp)
                    own = float(stp) - dl - mg
                    old = max(0.0, float(stp) if rule == 'stop' else own if rule == 'owner' else min(own, onp - mg))
                    new = SW.resume_pos(rule, on, stp, dl, mg)
                    same_r = same_r and new == float(int(old)) and isinstance(new, float)
check(same_r, 'resume_pos = sleepcore.resume: the old formula in whole seconds (320 cases)')

# --- the volume during the question
check(SW.duck_volume(60, 30) == 18 and SW.duck_volume(100, 50) == 50 and SW.duck_volume(77, 0) == 0, 'duck: pct of the current volume')
check(SW.duck_volume(60, 100) is None and SW.duck_volume(60, 150) is None and SW.duck_volume(0, 30) is None and
      SW.duck_volume(None, 30) is None and SW.duck_volume('x', 30) is None, 'duck: unknown / silent / 100 % = leave alone')
check(SW.duck_volume(1, 99) == 0 and SW.duck_volume(60, -5) == 0, 'duck: always lower than now, never negative')

# --- the automatic next episode
NB = {'on': True, 'next': True, 'start_h': 20, 'end_h': 6}


def nb(cfg=None, state='drowsy', tier='A', gap=4, idle=3000, wall=NIGHT, cool=0, live=False):
    return SW.next_block(dict(NB, **(cfg or {})), state, tier, gap, idle, wall, cool_left_s=cool, live=live)


check(all(nb(state=s2) == '' for s2 in ('drowsy', 'probably_asleep', 'detected', 'asleep')), 'next: held while drowsy or beyond')
check(nb(state='awake') == 'hub_awake' and nb(state='no_data') == 'hub_no_data', 'next: awake / no data -> plays')
check(nb(cfg={'on': False}) == 'off' and nb(cfg={'next': False}) == 'next_off' and nb(cfg={'learning': True}) == 'learning',
      'next: feature off / option off / learning -> plays')
check(nb(gap=181) == 'gap' and nb(gap=-1) == 'gap' and nb(gap=None) == 'gap' and nb(gap=180) == '', 'next: only an auto-advance (<= 3 min)')
check(nb(idle=119) == 'input' and nb(idle=None) == 'input' and nb(gap=150, idle=154) == 'input' and nb(gap=150, idle=156) == '',
      'next: any input since the previous item ended -> plays')
check(nb(tier='delayed') == 'tier' and nb(live=True) == 'live' and nb(live=True, cfg={'live': True}) == '', 'next: delayed tier / live')
check(nb(cool=10) == 'cooldown' and nb(cool=-5) == '', 'next: inside the "I am awake" cooldown -> plays')
check(nb(cfg={'ignore_until': NIGHT + 60}) == 'ignored', 'next: "ignore tonight" -> plays')
day = time.mktime((2026, 12, 3, 14, 0, 0, 0, 0, -1))
check(nb(wall=day) == 'hours' and nb(wall=day, cfg={'naps': True}) == '', 'next: active hours / naps')

# --- wiring
srv =open(os.path.join(NOVA, 'service.py'), encoding='utf-8').read()
dft = open(os.path.join(NOVA, 'default.py'), encoding='utf-8').read()
sx = open(os.path.join(NOVA, 'resources', 'settings.xml'), encoding='utf-8').read()
kd = open(os.path.join(NOVA, 'resources', 'lib', 'sleepkodi.py'), encoding='utf-8').read()
check('target=self.sleep_loop' in srv and 'sleepkodi.run(self' in srv, 'service starts the loop per playback')
check(all("'%s'" % a in dft for a in ('asleep', 'sleep_stats', 'sleep_pair', 'sleep_do', 'sleep_wipe')), 'default.py routes')
for sid in ('sleep_on', 'sleep_link', 'sleep_delay', 'sleep_prompt', 'sleep_action', 'sleep_resume', 'sleep_margin',
            'sleep_cool', 'sleep_learn', 'sleep_from', 'sleep_to', 'sleep_naps', 'sleep_live', 'sleep_saver',
            'sleep_next', 'sleep_duck'):
    check('id="%s"' % sid in sx, 'setting %s' % sid)
check('xbmc.Monitor(' not in kd and 'monitor()' in kd, 'one xbmc.Monitor rule')
check('yesnocustom' in kd and 'prompt_answered' in kd, 'prompt with timeout + timing check')

print('\n%s' % ('ALL OK' if not bad else 'FAILED: %d' % len(bad)))
sys.exit(1 if bad else 0)
