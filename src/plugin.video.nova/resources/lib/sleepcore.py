# -*- coding: utf-8 -*-
"""V9.0 (4יד) "Fell asleep" - the Python twin of web/sleepcore.js (pure: no xbmc, no clock, no storage).

Both must replay src/qa/web/sleep/traces/*.json to the same events (src/qa/t_sleepcore.py, src/qa/web/t_sleepcore.js).
Not a medical device: live states are estimates. Acts only when several signals agree over time against the wearer's
own calibration, every hard gate holds, and a "Still watching?" prompt went unanswered; any doubt cancels.
Python 3.8."""
import math

VERSION = 1
EPOCH = 30
HR_MIN, HR_MAX = 35, 200
DEFAULTS = {
    'enabled': True, 'sensitivity': 'conservative', 'tier': 'C', 'learning': False,
    'delayMin': 15, 'promptTimeoutS': 90, 'promptShowS': 5, 'cooldownMin': 30, 'action': 'pause',
    'activeFrom': 20 * 60, 'activeTo': 6 * 60, 'napMode': False, 'applyLive': False, 'applyAudio': False,
    'minPlayedS': 600, 'inputQuietS': 600, 'staleS': 30, 'hubStaleS': 90, 'minBattery': 10,
    'checkpointsMin': [15, 30, 60], 'postHours': 4, 'personalAdj': 0,
}


def r3(x):
    return math.floor(x * 1000 + 0.5) / 1000


def _num(x):
    """ints stay ints (so 64 and 64.0 print alike in JSON only where JS would)"""
    return x


def median(a):
    if not a:
        return None
    s = sorted(a)
    m = len(s) >> 1
    return s[m] if len(s) % 2 else (s[m - 1] + s[m]) / 2


def sigma(a):
    m = median(a)
    if m is None:
        return None
    return 1.4826 * median([abs(x - m) for x in a])


def ceil80(n):
    return (n * 8 + 9) // 10


def mean(a):
    if not a:
        return None
    s = 0
    for v in a:
        s += v
    return s / len(a)


def parse2A37(b):
    if not b or len(b) < 2:
        return None
    f = b[0]
    if f & 1:
        if len(b) < 3:
            return None
        hr = b[1] | (b[2] << 8)
        i = 3
    else:
        hr = b[1]
        i = 2
    contact = bool(f & 2) if (f & 4) else None
    energy = None
    if f & 8:
        if len(b) < i + 2:
            return None
        energy = b[i] | (b[i + 1] << 8)
        i += 2
    rr = []
    if f & 16:
        while i + 1 < len(b):
            rr.append(((b[i] | (b[i + 1] << 8)) * 1000 + 512) >> 10)
            i += 2
    return {'hr': hr, 'contact': contact, 'energy': energy, 'rr': rr}


def cleanRR(rr):
    out = []
    prev = None
    for v in rr:
        if v < 300 or v > 2000:
            continue
        if prev is not None and abs(v - prev) / prev >= 0.2:
            prev = v
            continue
        out.append(v)
        prev = v
    return out


def rmssd(rr):
    if len(rr) < 2:
        return None
    s = 0
    for i in range(1, len(rr)):
        d = rr[i] - rr[i - 1]
        s += d * d
    return math.sqrt(s / (len(rr) - 1))


def _s(s, k):
    return s[k] if len(s) > k else None


def calibrate(samples):
    errors = []
    if not samples:
        return {'n': 0, 'errors': ['empty']}
    t0, tEnd = samples[0][0], samples[-1][0]
    hrs, rrAll, mot = [], [], []
    n = contactOk = 0
    for s in samples:
        if s[0] < t0 + 60:
            continue
        n += 1
        c = _s(s, 3)
        if c is not False:
            contactOk += 1
        if HR_MIN <= s[1] <= HR_MAX and c is not False:
            hrs.append(s[1])
        for v in (_s(s, 2) or []):
            rrAll.append(v)
        m = _s(s, 4)
        if isinstance(m, (int, float)) and not isinstance(m, bool):
            mot.append(m)
    dur = tEnd - (t0 + 60) + 1
    out = {'n': n, 'median': median(hrs), 'sigma': None, 'min': None, 'max': None, 'rmssd': None, 'motion': None,
           'contact': r3(contactOk / n) if n else 0, 'rate': r3(n / dur) if dur > 0 else 0,
           'lost': r3(max(0, 1 - len(hrs) / dur)) if dur > 0 else 1, 'errors': errors}
    if not hrs:
        errors.append('empty')
        return out
    out['sigma'] = r3(sigma(hrs))
    s2 = sorted(hrs)
    out['min'], out['max'] = s2[0], s2[-1]
    rr = cleanRR(rrAll)
    if len(rr) >= 200:
        out['rmssd'] = r3(rmssd(rr))
    if mot:
        out['motion'] = median(mot)
    if out['contact'] < 0.9:
        errors.append('contact')
    if out['rate'] < 0.8:
        errors.append('rate')
    if out['lost'] >= 0.05:
        errors.append('lost')
    if out['sigma'] > 8:
        errors.append('sigma_high')
    if out['sigma'] < 0.5:
        errors.append('sigma_low')
    if out['median'] < 35 or out['median'] > 120:
        errors.append('range')
    return out


def validateCalibration(c):
    errors, warnings = [], []
    if not c:
        return {'ok': False, 'errors': ['missing'], 'warnings': warnings}
    for k in ('sit', 'lie', 'closed'):
        if not c.get(k) or c[k].get('median') is None:
            errors.append('missing_' + k)
        elif c[k].get('errors'):
            errors.append('bad_' + k)
    if not errors:
        if not (c['closed']['median'] <= c['lie']['median'] + 2 <= c['sit']['median'] + 4):
            warnings.append('order')
    return {'ok': not errors, 'errors': errors, 'warnings': warnings}


def thresholds(c, sensitivity, adj=0):
    F = c['closed']['median']
    s = c['closed'].get('sigma') or 0
    cons = sensitivity != 'standard'
    low = (F - max(4, 2 * s) if cons else F - max(3, 1.5 * s)) - (adj or 0)
    return {'F': F, 'sigma': s, 'low': low, 'high': F + max(3, s), 'sit': c['sit']['median'],
            'rmssdF': c['closed'].get('rmssd') or None, 'motionQ': c['closed'].get('motion')}


def inHours(m, frm, to):
    if frm == to:
        return True
    return (frm <= m < to) if frm < to else (m >= frm or m < to)


def _civil(z):
    z += 719468
    era = z // 146097
    doe = z - era * 146097
    yoe = (doe - doe // 1460 + doe // 36524 - doe // 146096) // 365
    doy = doe - (365 * yoe + yoe // 4 - yoe // 100)
    mp = (5 * doy + 2) // 153
    d = doy - (153 * mp + 2) // 5 + 1
    m = mp + 3 if mp < 10 else mp - 9
    y = yoe + era * 400 + (1 if m <= 2 else 0)
    return '%d-%02d-%02d' % (y, m, d)


def night(ts, tzMin=0, rolloverHour=6):
    local = int(math.floor(ts)) + (tzMin or 0) * 60
    if local % 86400 < (6 if rolloverHour is None else rolloverHour) * 3600:
        local -= 86400
    return _civil(local // 86400)


def posAt(ring, t):
    e = None
    for x in ring:
        if x[0] <= t:
            e = x
        else:
            break
    if not e:
        return None
    return {'key': e[1], 'pos': e[2] + (min(t - e[0], 15) if e[3] else 0)}


def resume(o):
    if o.get('live'):
        return None
    m = 300 if o.get('marginS') is None else o['marginS']
    stop = o.get('stopPos') or 0
    delay = o.get('delayS') or 0
    onK, stK = o.get('onsetKey'), o.get('stopKey')
    crossing = 'onsetKey' in o and 'stopKey' in o and onK is not None and stK is not None and onK != stK
    key = onK if crossing else (stK if 'stopKey' in o and stK is not None else onK)
    rule = o.get('rule')
    onP = o.get('onsetPos')
    if rule == 'stop':
        key, pos = stK, stop
    elif rule == 'owner':
        key, pos = stK, stop - delay - m
    elif crossing or onP is None:
        pos = stop - delay - m if onP is None else onP - m
    else:
        pos = min(stop - delay - m, onP - m)
    pos = max(0, pos)
    dur = o.get('duration')
    if dur and pos > dur - 30:
        pos = max(0, dur - 30)
    return {'key': key, 'pos': int(math.floor(pos)), 'rule': rule or 'onset'}


ACTIVE = ('drowsy', 'probably_asleep', 'detected', 'prompt')


class Detector(object):
    def __init__(self, cfg=None, calib=None):
        c = dict(DEFAULTS)
        c.update(cfg or {})
        self.c = c
        self.val = validateCalibration(calib)
        tier = c['tier']
        if tier in ('A', 'B') and not (calib and calib.get('closed') and calib['closed'].get('rmssd')):
            tier = 'C'
        self.tier = tier
        self.thrStd = thresholds(calib, c['sensitivity'], c['personalAdj']) if self.val['ok'] else None
        self.thrNap = thresholds(calib, 'conservative', c['personalAdj']) if self.val['ok'] else None
        self.N10, self.N20, self.N6 = self.W(10), self.W(20), self.W(6)
        self.state = 'no_data'
        self.since = None
        self.epochs = []
        self.cur = None
        self.lastValidT = self.lastInputT = None
        self.candT = self.detT = self.onsetT = self.promptT = self.shownT = None
        self.promptHigh = 0
        self.cooldownUntil = self.ignoreUntil = None
        self.nap = False
        self.woke = False
        self.cps = []
        self.postEnd = None
        self.action = None
        self.ctx = {'playing': False, 'live': False, 'kind': 'movie', 'visible': True, 'playStart': None,
                    'clockMin0': 0, 't0': 0, 'battery': None, 'remote': False, 'hubT': None, 'key': None}
        self.events = []

    def W(self, n):
        return n * 3 // 2 if self.tier == 'C' else n

    def emit(self, t, typ, extra=None):
        e = {'t': t, 'type': typ}
        if extra:
            e.update(extra)
        self.events.append(e)
        return e

    def go(self, t, s, reason=None):
        if self.state == s:
            return
        self.state = s
        self.since = t
        self.emit(t, 'state', {'state': s, 'reason': reason} if reason else {'state': s})

    def thr(self):
        return self.thrNap if self.nap else self.thrStd

    def minuteOf(self, t):
        x = self.ctx
        return (x['clockMin0'] + (t - x['t0']) // 60) % 1440

    def last(self, n):
        return self.epochs[max(0, len(self.epochs) - n):]

    @staticmethod
    def isLow(e, th):
        return e['valid'] and e['hr'] <= th['low']

    @staticmethod
    def isHigh(e, th):
        return e['valid'] and e['hr'] >= th['high']

    def highRun(self, th):
        n = 0
        for e in reversed(self.epochs):
            if not self.isHigh(e, th):
                break
            n += 1
        return n

    def fresh(self, t):
        if self.lastValidT is None or t - self.lastValidT > self.c['staleS']:
            return False
        if self.ctx['remote'] and (self.ctx['hubT'] is None or t - self.ctx['hubT'] > self.c['hubStaleS']):
            return False
        return True

    def gate(self, t):
        x, c = self.ctx, self.c
        if not c['enabled']:
            return 'off'
        if not self.val['ok']:
            return 'calibration'
        if self.tier == 'delayed':
            return 'delayed_only'
        if not self.fresh(t):
            return 'stale'
        if x['battery'] is not None and x['battery'] < c['minBattery']:
            return 'battery'
        if not x['playing']:
            return 'not_playing'
        if x['playStart'] is None or t - x['playStart'] < c['minPlayedS']:
            return 'too_soon'
        if x['live'] and not c['applyLive']:
            return 'live'
        if x['kind'] in ('radio', 'audio') and not c['applyAudio']:
            return 'audio'
        if not x['visible']:
            return 'hidden'
        if self.cooldownUntil is not None and t < self.cooldownUntil:
            return 'cooldown'
        if self.ignoreUntil is not None and t < self.ignoreUntil:
            return 'ignored'
        if not inHours(self.minuteOf(t), c['activeFrom'], c['activeTo']) and not c['napMode']:
            return 'hours'
        sitHi = self.thrStd['sit'] + 25
        for e in self.last(60):
            if e['valid'] and e['hr'] >= sitHi:
                return 'exercise'
        return None

    def rmssdWin(self):
        rr = []
        for e in self.last(10):
            rr = rr + e['rr']
        rr = cleanRR(rr)
        return rmssd(rr) if len(rr) >= 30 else None

    def slope(self):
        pts = [e for e in self.last(self.N20) if e['valid']]
        if len(pts) < 5:
            return None
        mx = mean([e['i'] for e in pts])
        my = mean([e['hr'] for e in pts])
        num = den = 0
        for p in pts:
            num += (p['i'] - mx) * (p['hr'] - my)
            den += (p['i'] - mx) * (p['i'] - mx)
        return num / den * 2 if den else 0

    def quiet(self, t):
        if self.lastInputT is None:
            return 0 if self.ctx['playStart'] is None else t - self.ctx['playStart']
        return t - self.lastInputT

    def candidate(self, t):
        g = self.gate(t)
        if g:
            return g
        th = self.thr()
        w20 = self.last(self.N20)
        if len(w20) < self.N20 or len([e for e in w20 if self.isLow(e, th)]) < ceil80(self.N20):
            return 'not_low'
        if any(self.isHigh(e, th) for e in self.last(self.N6)):
            return 'high'
        sl = self.slope()
        if sl is None or sl > 0.2:
            return 'trend'
        if self.quiet(t) < self.c['inputQuietS']:
            return 'input'
        if self.tier in ('A', 'B'):
            r = self.rmssdWin()
            if r is None or r < 1.15 * th['rmssdF']:
                return 'hrv'
        if self.tier == 'A' and th['motionQ'] is not None:
            if any(e['motion'] is not None and e['motion'] > th['motionQ'] for e in self.last(self.N10)):
                return 'motion'
        return None

    def holdEpochs(self):
        return self.W(10 if self.c['sensitivity'] == 'standard' and not self.nap else 20) + (10 if self.nap else 0)

    def confidence(self, t):
        th = self.thr()
        w = self.last(self.N20)
        lows = [e for e in w if self.isLow(e, th)]
        frac = len(lows) / len(w) if w else 0
        depth = (th['F'] - mean([e['hr'] for e in lows])) / max(th['sigma'], 0.5) if lows else 0
        q = self.quiet(t)
        r = self.rmssdWin() if self.tier in ('A', 'B') else None
        hrv = 1 if (r is not None and th['rmssdF'] and r >= 1.15 * th['rmssdF']) else 0
        return r3(0.4 * frac + 0.3 * min(1, max(0, depth) / 4) + 0.2 * min(1, q / 1800) + 0.1 * hrv)

    def onsetBack(self, th):
        on, gap = None, 0
        for e in reversed(self.epochs):
            if self.isLow(e, th):
                on, gap = e, 0
            else:
                if self.isHigh(e, th):
                    break
                gap += 1
                if gap > 2:
                    break
        return on['t0'] if on else None

    def cancel(self, t, reason, to=None):
        self.emit(t, 'cancel', {'from': self.state, 'reason': reason})
        self.candT = self.detT = self.onsetT = self.promptT = self.shownT = None
        self.promptHigh = 0
        self.go(t, to or 'awake', reason)

    def onEpoch(self, t):
        th = self.thr()
        e = self.epochs[-1]
        if not th:
            if self.state == 'no_data' and self.fresh(t) and e['valid']:
                self.go(t, 'awake')
            return
        if self.state == 'prompt' and self.isHigh(e, th):
            self.promptHigh += 1
        if self.state in ('no_data', 'cooldown', 'ignored', 'asleep'):
            if self.state == 'asleep':
                if self.highRun(th) >= 6 and not self.woke:
                    self.woke = True
                    self.emit(t, 'woke', {'source': 'hr_rise'})
            elif self.state == 'no_data' and self.fresh(t) and e['valid']:
                self.go(t, 'awake')
            return
        if self.state in ACTIVE and self.highRun(th) >= 3:
            self.cancel(t, 'hr_rise')
            return
        w10 = self.last(self.N10)
        lowN = len([x for x in w10 if self.isLow(x, th)])
        if self.state == 'awake':
            if len(w10) >= self.N10 and lowN >= ceil80(self.N10):
                self.go(t, 'drowsy')
            return
        if self.state == 'drowsy':
            if lowN < ceil80(self.N10) / 2:
                self.go(t, 'awake', 'recovered')
                return
            if self.candidate(t) is None:
                self.candT = t
                self.go(t, 'probably_asleep')
            return
        if self.state == 'probably_asleep':
            why = self.candidate(t)
            if why:
                self.candT = None
                self.go(t, 'drowsy', why)
                return
            h = self.holdEpochs()
            if t - self.candT >= h * EPOCH:
                hw = self.last(h)
                lowH = len([x for x in hw if self.isLow(x, th)])
                if lowH * 100 >= 85 * len(hw):
                    self.detT = t
                    self.onsetT = self.onsetBack(th)
                    self.go(t, 'detected')
                    self.emit(t, 'detected', {'onset_t': self.onsetT,
                                              'onset_age': None if self.onsetT is None else t - self.onsetT,
                                              'conf': self.confidence(t), 'tier': self.tier, 'nap': self.nap,
                                              'low': r3(th['low']), 'F': th['F']})

    def onTime(self, t):
        c = self.c
        if self.state not in ('no_data', 'asleep') and not self.fresh(t):
            if self.state in ACTIVE:
                self.cancel(t, 'no_data', 'no_data')
            else:
                self.go(t, 'no_data', 'stale')
            return
        if self.state == 'cooldown' and t >= self.cooldownUntil:
            self.go(t, 'awake', 'cooldown_end')
        if self.state == 'ignored' and t >= self.ignoreUntil:
            self.go(t, 'awake', 'ignore_end')
        if self.state in ('detected', 'probably_asleep', 'prompt'):
            g = self.gate(t)
            if g and g != 'cooldown':
                self.cancel(t, g)
                return
        if self.state == 'detected' and t - self.detT >= c['delayMin'] * 60:
            if c['learning']:
                self.emit(t, 'would_pause', {'pos_t': t})
                self.startPost(t, 'learning')
            else:
                self.promptT = t
                self.promptHigh = 0
                self.go(t, 'prompt')
                self.emit(t, 'prompt_request', {'timeout': c['promptTimeoutS']})
            return
        if self.state == 'prompt':
            if self.shownT is None:
                if t - self.promptT >= c['promptShowS']:
                    self.cancel(t, 'not_shown')
                return
            if t - self.shownT >= c['promptTimeoutS']:
                if self.promptHigh > 1:
                    self.cancel(t, 'hr_rise')
                    return
                self.emit(t, 'act', {'action': c['action'], 'conf': self.confidence(t), 'onset_t': self.onsetT,
                                     'detected_t': self.detT})
                self.startPost(t, c['action'])
            return
        if self.state == 'asleep':
            while self.cps and t >= self.detT + self.cps[0] * 60:
                off = self.cps.pop(0)
                e = self.epochs[-1] if self.epochs else None
                th = self.thr()
                if not self.fresh(t) or not e or not e['valid']:
                    s = 'no_data'
                elif self.isLow(e, th):
                    s = 'asleep_est'
                elif self.isHigh(e, th):
                    s = 'awake'
                else:
                    s = 'unsure'
                self.emit(t, 'checkpoint', {'offset_min': off, 'state': s,
                                            'hr': e['hr'] if e and e['valid'] else None})
            if t >= self.postEnd:
                self.emit(t, 'ended', {})
                self.candT = self.detT = self.onsetT = None
                self.go(t, 'awake' if self.fresh(t) else 'no_data', 'post_end')

    def startPost(self, t, action):
        self.cps = list(self.c['checkpointsMin'])
        self.woke = False
        self.postEnd = self.detT + self.c['postHours'] * 3600
        self.action = action
        self.go(t, 'asleep')

    def closeTo(self, t, idx):
        closed = False
        while self.cur and self.cur['i'] < idx:
            k = self.cur
            hrs = k['hrs']
            valid = len(hrs) >= 15 and k['bad'] * 2 <= k['n']
            self.epochs.append({'i': k['i'], 't0': k['i'] * EPOCH, 'hr': median(hrs) if valid else None,
                                'valid': valid, 'rr': k['rr'], 'motion': k['motion']})
            if len(self.epochs) > 240:
                self.epochs.pop(0)
            self.cur = {'i': k['i'] + 1, 'hrs': [], 'rr': [], 'n': 0, 'bad': 0, 'motion': None}
            closed = True
        if closed:
            self.onEpoch(t)

    def feed(self, s):
        t = s[0]
        idx = t // EPOCH
        if not self.cur:
            self.cur = {'i': idx, 'hrs': [], 'rr': [], 'n': 0, 'bad': 0, 'motion': None}
        self.closeTo(t, idx)
        k = self.cur
        k['n'] += 1
        contact = _s(s, 3)
        ok = HR_MIN <= s[1] <= HR_MAX and contact is not False
        if contact is False:
            k['bad'] += 1
        if ok:
            k['hrs'].append(s[1])
            self.lastValidT = t
        for v in (_s(s, 2) or []):
            k['rr'].append(v)
        m = _s(s, 4)
        if isinstance(m, (int, float)) and not isinstance(m, bool):
            k['motion'] = (k['motion'] or 0) + m
        if contact is False and self.state in ACTIVE:
            self.cancel(t, 'contact', 'no_data')

    def tick(self, t):
        if self.cur:
            self.closeTo(t, t // EPOCH)
        self.onTime(t)
        return self.state

    def input(self, t):
        self.lastInputT = t
        if self.state == 'prompt' and self.shownT is not None:
            ref = self.detT if self.onsetT is None else self.onsetT
            hrs = [e['hr'] for e in self.epochs if e['valid'] and e['t0'] >= ref]
            self.emit(t, 'answered', {'hrs': hrs, 'low': r3(self.thr()['low'])})
            self.candT = self.detT = self.onsetT = self.promptT = self.shownT = None
            self.cooldownUntil = t + self.c['cooldownMin'] * 60
            self.go(t, 'cooldown', 'answered')
        elif self.state in ACTIVE:
            self.cancel(t, 'input')
        elif self.state == 'asleep' and not self.woke:
            self.woke = True
            self.emit(t, 'woke', {'source': 'input'})

    def promptShown(self, t, ok=True):
        if self.state != 'prompt':
            return
        if not ok:
            self.cancel(t, 'not_shown')
            return
        self.shownT = t
        self.emit(t, 'prompt_shown', {})

    def ignore_until(self, t, until):
        self.ignoreUntil = until
        if self.state in ACTIVE:
            self.cancel(t, 'ignored', 'ignored')
        else:
            self.go(t, 'ignored')

    def setCtx(self, t, p):
        x = self.ctx
        if 'key' in p and x['key'] is not None and p['key'] != x['key'] and self.state in ACTIVE:
            self.cancel(t, 'content_changed')
        if p.get('playing') is False and x['playing'] and self.state in ACTIVE:
            self.cancel(t, 'user_paused')
        x.update(p)
        if p.get('playing') is True and x['playStart'] is None:
            x['playStart'] = t
        if p.get('playing') is False:
            x['playStart'] = None
        if 'minute' in p:
            x['clockMin0'] = p['minute']
            x['t0'] = t
        if p.get('hub'):
            x['hubT'] = t
        self.nap = (not inHours(self.minuteOf(t), self.c['activeFrom'], self.c['activeTo'])) and bool(self.c['napMode'])

    def threshold(self):
        th = self.thrStd
        return {'F': th['F'], 'low': r3(th['low']), 'high': r3(th['high'])} if th else None


def make(cfg=None, calib=None):
    return Detector(cfg, calib)


def replay(trace):
    m = trace['meta']
    d = Detector(m.get('cfg'), m.get('calib'))
    smp = dict((s[0], s) for s in trace['samples'])
    inp = set(trace.get('inputs') or [])
    ctx = {}
    for c in m.get('ctx') or []:
        ctx.setdefault(c[0], []).append(c[1])
    t0 = m.get('t0') or 0
    t1 = m.get('t1') or (trace['samples'][-1][0] if trace['samples'] else 0)
    answerAt = None
    seen = 0
    for t in range(t0, t1 + 1):
        for p in ctx.get(t, []):
            d.setCtx(t, p)
        if t in inp or answerAt == t:
            d.input(t)
            if answerAt == t:
                answerAt = None
        if t in smp:
            d.feed(smp[t])
        d.tick(t)
        while seen < len(d.events):
            e = d.events[seen]
            if e['type'] == 'prompt_request':
                d.promptShown(t, m.get('promptVisible') is not False)
                if m.get('viewer') != 'asleep':
                    answerAt = t + (m.get('answerS') or 4)
            seen += 1
    ev = d.events

    def first(ty):
        for e in ev:
            if e['type'] == ty:
                return e
        return None
    det, act = first('detected'), first('act')
    return {'events': ev, 'detected': det['t'] if det else None, 'acted': act['t'] if act else None,
            'action': act['action'] if act else None,
            'answered': len([e for e in ev if e['type'] == 'answered']), 'tier': d.tier}


def _pick(o, keys):
    o = o or {}
    return dict((k, o.get(k)) for k in keys)


def buildRow(info):
    ev = info.get('ev') or {}
    det, act = ev.get('detected'), ev.get('act')
    ring = info.get('ring') or []
    onsetAt = posAt(ring, det['onset_t']) if det and det.get('onset_t') is not None else None
    detAt = posAt(ring, det['t']) if det else None
    actAt = posAt(ring, act['t']) if act else None
    content = _pick(info.get('content'), ['key', 'title', 'show', 'season', 'episode', 'episode_title', 'source',
                                           'live', 'duration', 'session_start'])
    ptimeout = info.get('promptTimeoutS') or 90
    if ev.get('answered'):
        prompt = {'shown_at': ev['answered'].get('shown_t'), 'result': 'answered'}
    elif act:
        prompt = {'shown_at': act['t'] - ptimeout, 'result': 'unanswered'}
    elif ev.get('cancel') and ev['cancel'].get('reason') == 'not_shown':
        prompt = {'shown_at': None, 'result': 'not_shown'}
    else:
        prompt = None
    res = None
    if onsetAt or actAt:
        o = {'rule': info.get('rule') or 'onset', 'onsetPos': onsetAt['pos'] if onsetAt else None,
             'stopPos': actAt['pos'] if actAt else (detAt['pos'] if detAt else 0), 'delayS': info.get('delayS') or 0,
             'marginS': info.get('marginS'), 'duration': content['duration'], 'live': content['live']}
        if onsetAt:
            o['onsetKey'] = onsetAt['key']
        sk = actAt['key'] if actAt else (onsetAt['key'] if onsetAt else None)
        if sk is not None:
            o['stopKey'] = sk
        res = resume(o)
    tsRef = det['t'] if det else (info.get('ts') or 0)
    if act:
        a = act['action']
        typ = {'pause': 'paused', 'stop': 'stopped', 'mark': 'marked'}.get(a, a)
        action = {'type': typ, 'clock': act['t'], 'pos': actAt['pos'] if actAt else None}
    elif ev.get('would'):
        action = {'type': 'learning', 'clock': ev['would']['t'], 'pos': None}
    else:
        action = {'type': 'none', 'clock': None, 'pos': None}
    return {
        'v': VERSION, 'id': info.get('id'), 'profile': info.get('profile'), 'app_version': info.get('app_version'),
        'night': night((info.get('epoch0') or 0) + tsRef, info.get('tz') or 0,
                       6 if info.get('rollover') is None else info['rollover']),
        'ts': info.get('ts') or None, 'deleted': False,
        'device': _pick(info.get('device'), ['name', 'id', 'type', 'tier', 'battery', 'method', 'hub', 'platform']),
        'content': content,
        'timeline': {
            'onset_est': {'clock': det['onset_t'], 'key': onsetAt['key'] if onsetAt else None,
                          'pos': onsetAt['pos'] if onsetAt else None} if det else None,
            'detected_at': {'clock': det['t'], 'pos': detAt['pos'] if detAt else None} if det else None,
            'prompt': prompt, 'action': action,
            'cancel_reason': ev['cancel'].get('reason') if ev.get('cancel') else None,
        },
        'physiology': {'F': det['F'], 'threshold': det['low'], 'confidence': det['conf'], 'tier': det['tier'],
                       'nap': bool(det['nap'])} if det else None,
        'checkpoints': [{'offset_min': c['offset_min'], 'clock': c['t'], 'state': c['state'], 'source': 'live'}
                        for c in (ev.get('checkpoints') or [])],
        'wake': {'clock': ev['woke']['t'], 'source': ev['woke']['source']} if ev.get('woke') else None,
        'derived': {
            'slept_through_s': max(0, actAt['pos'] - onsetAt['pos'])
            if onsetAt and actAt and onsetAt['key'] == actAt['key'] else None,
            'detect_latency_s': det['t'] - det['onset_t'] if det and det.get('onset_t') is not None else None,
            'resume': res,
        },
        'feedback': _pick(info.get('feedback'), ['label', 'false_alarm']),
    }


def learn(personal, o):
    personal = personal or {}
    p = {'adj': personal.get('adj') or 0, 'moves': list(personal.get('moves') or [])}
    week = o['t'] - 7 * 86400
    p['moves'] = [m for m in p['moves'] if m[0] > week - 60 * 86400]
    used = 0
    for m in p['moves']:
        if m[0] > week:
            used += abs(m[1])
    budget = max(0, 1 - used)
    d = 0
    if o['kind'] in ('answered', 'awake_feedback'):
        mh = median(o.get('hrs') or [])
        need = 0.5 if mh is None else max(0.5, o['low'] - mh + 1)
        d = min(budget, need, 8 - p['adj'])
    elif o['kind'] == 'confirmed' and p['adj'] > 0:
        d = -min(budget, 0.25, p['adj'])
    d = r3(d)
    if d != 0:
        p['adj'] = r3(p['adj'] + d)
        p['moves'].append([o['t'], d])
    return p


def accuracy(rows):
    det = prompts = answered = acted = fbAsleep = fbAwake = learning = notShown = 0
    lat = []
    for r in rows or []:
        if r.get('deleted'):
            continue
        tl = r.get('timeline') or {}
        if tl.get('detected_at'):
            det += 1
        pr = tl.get('prompt')
        if pr:
            if pr.get('result') == 'not_shown':
                notShown += 1
            else:
                prompts += 1
            if pr.get('result') == 'answered':
                answered += 1
        a = (tl.get('action') or {}).get('type')
        if a == 'learning':
            learning += 1
        elif a and a != 'none':
            acted += 1
            lb = (r.get('feedback') or {}).get('label')
            if lb == 'asleep':
                fbAsleep += 1
            elif lb == 'awake':
                fbAwake += 1
        dl = (r.get('derived') or {}).get('detect_latency_s')
        if dl is not None:
            lat.append(dl)
    return {'detections': det, 'prompts': prompts, 'answered': answered, 'not_shown': notShown, 'acted': acted,
            'learning': learning, 'labelled_asleep': fbAsleep, 'labelled_awake': fbAwake,
            'precision': r3(fbAsleep / (fbAsleep + fbAwake)) if fbAsleep + fbAwake else None,
            'false_alarm_rate': r3(answered / prompts) if prompts else None,
            'median_latency_s': median(lat)}
