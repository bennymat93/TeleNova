# -*- coding: utf-8 -*-
"""V9.0 (4יד): "Fell asleep while watching" - the Kodi RECEIVER side. Pure Python (no Kodi modules), Python 3.8.

Kodi has no Bluetooth: a hub (the web app / phone / tablet that reads the watch or band over standard BLE heart rate)
runs the detector (sleepcore) and leaves its STATE - never heart-rate values - in the helper Worker's mailbox
PUT/GET /link/<32 hex> (90 s life, 2 KB). Kodi polls that mailbox every 15 s, and only while a video plays.

Contract with the hub (web/sleep.js, Android/iOS shells):
  channel  = sha256("telenova-sleep-v1|" + CODE)[:32], CODE = the pairing code upper-case, letters/digits only
  message  = JSON {"v":1, "seq":n, "state":s, "conf":0..1, "tier":"A|B|C|delayed", "onset_age_s":n,
              "detect_age_s":n, "hb":n}; s in STATES. Ages are relative ("onset 740 s ago"): no clock skew.
  Anything else in the message is dropped (no HR ever stored here).

Safety (owner rule: act ONLY when really asleep). The player never pauses on the hub's word alone:
  * a hard gate list (feature on, link fresh, >=10 min played this session, not live unless allowed, not paused,
    no input for >=10 min, inside active hours or naps allowed, no cooldown, not "ignore tonight", not learning)
  * then the user's delay (+ the minutes learned from "I'm awake" answers), with every gate re-checked each poll;
    any input, any stale/doubtful hub data, an awake state, a pause by the user -> cancelled and logged
  * then the MANDATORY "Still watching?" prompt; any answer = awake (cooldown + false alarm, learned);
    only an unanswered prompt with fresh "asleep" data and still no input leads to the action.
No medical claim anywhere: states are estimates of the hub's detector, shown as such.

Clocks: every INTERVAL (hub freshness, cooldown, the delay, the ring, the prompt) is measured on the clock the
caller passes as `now` - Kodi passes time.monotonic(), so a wall-clock jump (a box that boots in 2015 and then gets
the network time) can neither fake nor hide a timeout. Only what really is a time of day (active hours, "ignore
tonight", the clock times written to the log) uses the separate `wall` argument (default: `now`, for replays).

Shared with the hub's state machine (sleepcore.py, the Python twin of web/sleepcore.js): the timing constants, the
active-hours rule, the "night" a moment belongs to and the resume formula are sleepcore's - one definition for both
sides. What stays here and why: the Detector itself needs heart-rate epochs, which never reach Kodi (the hub sends
its STATE only), so the receiver's Watch (gates on the player + the hub's state) is its own small machine; Ring.at
(sleepcore.posAt adds up to 15 s of extrapolation and returns None before the first sample - other results on the
existing vectors); the minute-based learning and the sleep.json row format (sleepcore.learn moves a heart-rate
threshold and buildRow has the hub's timeline/physiology layout - the stored Kodi log and its folder read this one).
"""
import calendar
import hashlib
import json
import math
import random
import time
import uuid

try:
    from resources.lib import sleepcore as SC
except ImportError:             # unit tests put resources/lib itself on sys.path
    import sleepcore as SC

STATES = ('no_data', 'awake', 'drowsy', 'probably_asleep', 'detected', 'asleep')
ACT_STATES = ('detected', 'asleep')
POLL_S = 15                 # mailbox poll while playing
STALE_S = SC.DEFAULTS['hubStaleS']          # 90: hub heard nothing for this long -> NO_DATA -> never act
MIN_SESSION_S = SC.DEFAULTS['minPlayedS']   # 600: at least 10 minutes played in this session
QUIET_S = SC.DEFAULTS['inputQuietS']        # 600: no remote/keyboard input for 10 minutes
NEXT_STATES = ('drowsy', 'probably_asleep', 'detected', 'asleep')   # drowsy or beyond: no automatic next episode
NEXT_GAP_S = 180            # the next item started at most this long after the previous one was last seen playing
NEXT_IDLE_S = 120           # and nobody touched the remote for at least this long
NEXT_SLACK_S = 5
RING_EVERY = 10             # position samples
RING_MAX = 6 * 360          # 6 hours of samples
KEEP_DAYS = 365
ACTIONS = ('pause', 'pause_list', 'stop', 'mark')
RULES = ('onset', 'owner', 'stop')
CODE_ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'   # no 0/O/1/I


# ------------------------------------------------------------------ pairing
def norm_code(code):
    return ''.join(c for c in (code or '').upper() if c.isalnum())


def channel(code):
    c = norm_code(code)
    if len(c) < 8:
        return ''
    return hashlib.sha256(('telenova-sleep-v1|' + c).encode('utf-8')).hexdigest()[:32]


def new_code(rnd=None):
    r = rnd or random.SystemRandom()
    c = ''.join(r.choice(CODE_ABC) for _ in range(10))
    return c[:5] + '-' + c[5:]


def parse(raw):
    """mailbox bytes/str -> the whitelisted message dict, or None (anything doubtful = None = no data)"""
    try:
        if isinstance(raw, bytes):
            raw = raw.decode('utf-8')
        d = json.loads(raw)
    except Exception:
        return None
    if not isinstance(d, dict) or d.get('v') != 1 or d.get('state') not in STATES:
        return None
    out = {'v': 1, 'state': d['state']}
    try:
        out['seq'] = int(d.get('seq', 0))
        out['conf'] = max(0.0, min(1.0, float(d.get('conf', 0) or 0)))
        out['onset_age_s'] = max(0, int(d.get('onset_age_s', 0) or 0))
        out['detect_age_s'] = max(0, int(d.get('detect_age_s', 0) or 0))
        out['hb'] = int(d.get('hb', 0) or 0)
    except (TypeError, ValueError):
        return None
    tier = d.get('tier')
    out['tier'] = tier if tier in ('A', 'B', 'C', 'delayed') else 'C'
    if out['onset_age_s'] > 6 * 3600 or out['detect_age_s'] > 6 * 3600:
        return None
    return out


class Link(object):
    """freshness of the hub: a message counts as heard when its seq (or hb) changes"""

    def __init__(self):
        self.msg, self.heard, self.key = None, 0.0, None

    def feed(self, msg, now):
        if msg is None:
            return
        k = (msg.get('seq'), msg.get('hb'))
        if k != self.key:
            self.key, self.heard = k, now
        self.msg = msg

    def fresh(self, now):
        return self.msg is not None and now - self.heard <= STALE_S and self.msg['state'] != 'no_data'

    def state(self, now):
        return self.msg['state'] if self.fresh(now) else 'no_data'


# ------------------------------------------------------------------ the player's timeline
class Ring(object):
    """(interval clock, content key, video position) every RING_EVERY s: hub ages -> episode + position"""

    def __init__(self):
        self.s = []

    def add(self, now, key, pos):
        if self.s and now - self.s[-1][0] < RING_EVERY and self.s[-1][1] == key:
            return
        self.s.append((now, key, float(pos)))
        if len(self.s) > RING_MAX:
            del self.s[:len(self.s) - RING_MAX]

    def at(self, t):
        """the last sample at or before t (the first sample when t is before the ring)"""
        if not self.s:
            return None
        best = self.s[0]
        for row in self.s:
            if row[0] <= t:
                best = row
            else:
                break
        return best


def resume_pos(rule, onset_pos, stop_pos, delay_s, margin_s):
    """the video position to play from in the ONSET episode (seconds). Default 'onset' rule =
    max(0, min(stop - delay - margin, onset - margin)); 'owner' = stop - delay - margin; 'stop' = the stop point"""
    # the formula is sleepcore.resume (the twin of web/sleepcore.js): whole seconds, never negative
    r = SC.resume({'rule': rule if rule in RULES else 'onset', 'stopPos': float(stop_pos or 0),
                   'onsetPos': None if onset_pos is None else float(onset_pos),
                   'delayS': delay_s or 0, 'marginS': margin_s or 0})
    return float(r['pos'])


def night_of(ts, rollover=6):
    """the evening a moment belongs to: 00:30 is still the previous evening (local time)"""
    return SC.night(ts, _tz_min(ts), rollover)


def _tz_min(ts):
    """the local UTC offset at that moment, in minutes (what sleepcore.night takes)"""
    try:
        return int(round((calendar.timegm(time.localtime(ts)) - math.floor(ts)) / 60.0))
    except (OverflowError, OSError, ValueError):
        return 0


def in_hours(ts, start_h, end_h):
    return SC.inHours(time.localtime(ts).tm_hour, start_h, end_h)


def prompt_answered(shown_at, returned_at, timeout_s, ret):
    """Kodi's autoclose dialog cannot tell a timeout from "No": any return before the deadline - 0.5 s, or any
    positive choice, is a user action = awake. Fail-safe: a doubtful case counts as answered.
    shown_at / returned_at are two readings of ONE monotonic clock (time.monotonic()): a wall clock that is set
    while the dialog is open would turn a timeout into "answered" or - worse - an answer into a timeout. A
    reading that runs backwards cannot be a monotonic interval, so it counts as answered (never act on it)."""
    if ret in (1, 2, True):
        return True
    if returned_at < shown_at:
        return True
    return returned_at < shown_at + timeout_s - 0.5


def duck_volume(cur, pct):
    """the volume (0..100) to use while "Still watching?" is on screen: pct % of the current one. None = leave
    the volume alone (unknown / already silent / 100 % or more / nothing to lower)"""
    try:
        cur, pct = int(cur), int(pct)
    except (TypeError, ValueError):
        return None
    if cur <= 0 or pct >= 100:
        return None
    to = max(0, cur * max(0, pct) // 100)
    return to if to < cur else None


def next_block(cfg, state, tier, gap_s, idle_s, wall, cool_left_s=0, live=False):
    """May the NEXT playlist item (the next episode) start by itself? '' = no, hold it; else the reason it may.
    Held only when all of this is true: the feature and the option are on, not learning, the item started within
    NEXT_GAP_S of the previous one (an auto-advance, not a new sitting), the hub's fresh state is drowsy or beyond
    (not the delayed tier), nobody touched the remote since BEFORE the previous item ended (so the viewer did not
    choose this episode) and for at least NEXT_IDLE_S, no "I am awake" cooldown, not "ignore tonight", inside the
    active hours (or naps allowed). Any doubt = the episode plays."""
    if not cfg.get('on'):
        return 'off'
    if not cfg.get('next', True):
        return 'next_off'
    if cfg.get('learning'):
        return 'learning'
    if gap_s is None or gap_s < 0 or gap_s > NEXT_GAP_S:
        return 'gap'
    if state not in NEXT_STATES:
        return 'hub_' + str(state)
    if tier == 'delayed':
        return 'tier'
    if live and not cfg.get('live'):
        return 'live'
    if idle_s is None or idle_s < NEXT_IDLE_S or idle_s <= gap_s + NEXT_SLACK_S:
        return 'input'
    if cool_left_s and cool_left_s > 0:
        return 'cooldown'
    if wall < cfg.get('ignore_until', 0):
        return 'ignored'
    if not cfg.get('naps') and not in_hours(wall, cfg.get('start_h', 20), cfg.get('end_h', 6)):
        return 'hours'
    return ''


# ------------------------------------------------------------------ the decision (replayable, no Kodi)
class Watch(object):
    """step(now, obs) -> None | ('detected', info) | ('prompt', info) | ('cancel', reason)
    obs: playing, paused, key, pos, live, idle_s, session_s, modal; cfg: see DEFAULTS.
    now = the interval clock (Kodi: time.monotonic()); wall = the time of day (default: now)"""
    DEFAULTS = {'on': False, 'delay_min': SC.DEFAULTS['delayMin'], 'extra_min': 0,
                'prompt_s': SC.DEFAULTS['promptTimeoutS'], 'cool_min': SC.DEFAULTS['cooldownMin'], 'live': False,
                'learning': False, 'start_h': SC.DEFAULTS['activeFrom'] // 60, 'end_h': SC.DEFAULTS['activeTo'] // 60,
                'naps': False, 'ignore_until': 0}

    def __init__(self, cfg=None):
        self.cfg = dict(self.DEFAULTS)
        self.cfg.update(cfg or {})
        self.link, self.ring = Link(), Ring()
        self.phase, self.ev, self.cool_until, self.last_idle = 'watch', None, 0.0, None

    def gate(self, now, obs, wall=None):
        """'' = every gate holds, else the reason it may not act"""
        c = self.cfg
        wall = now if wall is None else wall
        if not c['on']:
            return 'off'
        if not self.link.fresh(now):
            return 'no_data'
        m = self.link.msg
        if m.get('tier') == 'delayed':
            return 'tier'
        if not obs.get('playing'):
            return 'not_playing'
        if obs.get('paused'):
            return 'paused'
        if obs.get('live') and not c['live']:
            return 'live'
        if obs.get('session_s', 0) < MIN_SESSION_S:
            return 'session'
        if now < self.cool_until:
            return 'cooldown'
        if wall < c.get('ignore_until', 0):
            return 'ignored'
        if not c['naps'] and not in_hours(wall, c['start_h'], c['end_h']):
            return 'hours'
        return ''

    def _input(self, obs):
        idle = obs.get('idle_s')
        prev, self.last_idle = self.last_idle, idle
        return idle is not None and prev is not None and idle + 2 < prev

    def step(self, now, obs, msg=None, wall=None):
        wall = now if wall is None else wall
        if obs.get('key') is not None and obs.get('pos') is not None and obs.get('playing'):
            self.ring.add(now, obs['key'], obs['pos'])
        self.link.feed(msg, now)
        touched = self._input(obs)
        if self.phase == 'watch':
            if self.link.state(now) not in ACT_STATES:
                return None
            why = self.gate(now, obs, wall)
            if why or touched or obs.get('idle_s', 0) < QUIET_S:
                return None
            m = self.link.msg
            on = self.ring.at(now - m['onset_age_s']) or (now, obs.get('key'), obs.get('pos') or 0)
            det_at = now - m['detect_age_s']        # interval clock: only for prompt_at
            delay = (self.cfg['delay_min'] + self.cfg.get('extra_min', 0)) * 60
            # detected_at / onset_clock go to the log and the popup: times of day (wall)
            self.ev = {'id': uuid.uuid4().hex, 'detected_at': wall - m['detect_age_s'], 'detected_pos': obs.get('pos'),
                       'onset_clock': wall - m['onset_age_s'], 'onset_key': on[1], 'onset_pos': on[2],
                       'conf': m.get('conf'), 'tier': m.get('tier'), 'key': obs.get('key'),
                       'prompt_at': max(now, det_at + delay), 'delay_s': delay}
            if self.cfg['learning']:
                ev, self.ev = self.ev, None
                self.cool_until = now + self.cfg['cool_min'] * 60
                return ('learning', ev)
            self.phase = 'delay'
            return ('detected', self.ev)
        if self.phase == 'delay':
            why = self.gate(now, obs, wall)
            if touched:
                why = 'input'
            elif not why and self.link.state(now) not in ACT_STATES:
                why = 'hub_' + self.link.state(now)
            if why:
                return self._cancel(now, why)
            if now >= self.ev['prompt_at']:
                if obs.get('modal'):
                    return self._cancel(now, 'not_shown')
                self.phase = 'prompt'
                return ('prompt', self.ev)
        return None

    def _cancel(self, now, why):
        ev, self.ev, self.phase = self.ev, None, 'watch'
        if ev is not None:
            ev['cancel'] = why
        if why in ('input', 'not_shown'):
            self.cool_until = max(self.cool_until, now + 10 * 60)
        return ('cancel', ev)

    def prompt_done(self, now, answered, obs, wall=None):
        """after the dialog: ('awake', ev) | ('act', ev) | ('cancel', ev). Acts only when everything still says asleep"""
        ev, self.ev, self.phase = self.ev, None, 'watch'
        if ev is None:
            return ('cancel', None)
        if answered:
            self.cool_until = now + self.cfg['cool_min'] * 60
            ev['prompt'] = 'answered'
            return ('awake', ev)
        touched = self._input(obs)
        why = self.gate(now, obs, wall) if not obs.get('paused') else ''
        if touched:
            why = 'input'
        elif not why and self.link.state(now) not in ACT_STATES:
            why = 'hub_' + self.link.state(now)
        if why:
            ev['cancel'], ev['prompt'] = why, 'unanswered'
            self.cool_until = now + 10 * 60
            return ('cancel', ev)
        ev['prompt'] = 'unanswered'
        self.cool_until = now + self.cfg['cool_min'] * 60
        return ('act', ev)


# ------------------------------------------------------------------ personal learning
def learned_extra(learn):
    """minutes added to the delay: +5 per recent "I'm awake" answer / "I was awake" feedback, -1 per confirmed
    sleep, 0..30. Only makes the feature MORE careful after mistakes."""
    return int(max(0, min(30, (learn or {}).get('extra', 0))))


def learn_from(learn, outcome):
    learn = dict(learn or {})
    for k in ('prompts', 'awake', 'asleep', 'feedback_awake', 'learning', 'cancelled'):
        learn.setdefault(k, 0)
    learn.setdefault('extra', 0)
    if outcome == 'awake' or outcome == 'feedback_awake':
        learn[outcome] += 1
        learn['extra'] = min(30, learn['extra'] + 5)
    elif outcome == 'asleep':
        learn['asleep'] += 1
        learn['extra'] = max(0, learn['extra'] - 1)
    elif outcome in learn:
        learn[outcome] += 1
    if outcome in ('awake', 'asleep'):
        learn['prompts'] += 1
    return learn


def accuracy(store):
    """the numbers of the accuracy screen"""
    rows = [r for r in store.get('rows', []) if not r.get('deleted')]
    learn = store.get('learn') or {}
    acted = [r for r in rows if (r.get('action') or {}).get('type') in ('paused', 'stopped', 'marked')]
    fb_awake = [r for r in acted if r.get('feedback') == 'awake']
    fb_asleep = [r for r in acted if r.get('feedback') == 'asleep']
    prompts = [r for r in rows if r.get('prompt', {}).get('result') in ('answered', 'unanswered')]
    answered = [r for r in prompts if r['prompt']['result'] == 'answered']
    judged = len(fb_awake) + len(fb_asleep)
    return {'events': len(rows), 'prompts': len(prompts), 'answered_awake': len(answered), 'acted': len(acted),
            'feedback_awake': len(fb_awake), 'feedback_asleep': len(fb_asleep),
            'precision': (float(len(fb_asleep)) / judged) if judged else None,
            'learning_logged': len([r for r in rows if (r.get('action') or {}).get('type') == 'learning']),
            'cancelled': len([r for r in rows if r.get('cancel')]), 'extra_min': learned_extra(learn)}


# ------------------------------------------------------------------ the log + marks (sleep.json in the profile)
def make_row(ev, content, action, now, cfg, stop_pos=None, platform='kodi', rollover=6):
    """one log row (also cancelled / learning ones). No physiology values: only the hub's state, conf and tier"""
    ev = ev or {}
    stop = stop_pos if stop_pos is not None else ev.get('detected_pos')
    rule = cfg.get('rule', 'onset')
    margin = cfg.get('margin_min', 5) * 60
    same = ev.get('onset_key') in (None, content.get('key'))
    onset_pos = ev.get('onset_pos') if same else 0
    row = {'id': ev.get('id') or uuid.uuid4().hex, 'v': 1, 'ts': now, 'deleted': False,
           'night': night_of(ev.get('detected_at') or now, rollover), 'platform': platform,
           'content': {k: content.get(k) for k in ('key', 'label', 'title', 'show', 'season', 'episode', 'play',
                                                   'thumb', 'live', 'duration')},
           'onset_est': {'clock': ev.get('onset_clock'), 'key': ev.get('onset_key'), 'pos': ev.get('onset_pos')},
           'detected_at': {'clock': ev.get('detected_at'), 'pos': ev.get('detected_pos')},
           'prompt': {'result': ev.get('prompt', 'not_shown'), 'timeout_s': cfg.get('prompt_s')},
           'action': {'type': action, 'clock': now, 'pos': stop},
           'conf': ev.get('conf'), 'tier': ev.get('tier'), 'delay_s': ev.get('delay_s'),
           'cancel': ev.get('cancel', ''), 'feedback': '', 'mark': action in ('paused', 'stopped', 'marked')}
    if row['mark']:
        row['resume'] = {'rule': rule, 'default_pos': resume_pos(rule, onset_pos, stop, ev.get('delay_s') or 0, margin)}
        row['slept_min'] = round(max(0.0, float(stop or 0) - float(onset_pos or 0)) / 60.0, 1) if same else None
    return row


def add_row(store, row, now=None):
    store = dict(store or {})
    rows = [r for r in store.get('rows', []) if r.get('id') != row['id']]
    rows.insert(0, row)
    cut = (now or time.time()) - KEEP_DAYS * 86400
    store['rows'] = [r for r in rows if (r.get('ts') or 0) >= cut][:2000]
    return store


def marked(store, key):
    """the live mark of a content key (latest), or None"""
    for r in store.get('rows', []):
        if r.get('mark') and not r.get('deleted') and r.get('feedback') != 'awake' and \
                (r.get('content') or {}).get('key') == key:
            return r
    return None


def marks(store):
    out, seen = [], set()
    for r in store.get('rows', []):
        k = (r.get('content') or {}).get('key')
        if r.get('mark') and not r.get('deleted') and r.get('feedback') != 'awake' and k not in seen:
            seen.add(k)
            out.append(r)
    return out


def clear_if_past(store, key, pos, now):
    """the mark clears itself once the viewer plays past the stop point (+60 s). True when something changed"""
    hit = False
    for r in store.get('rows', []):
        if r.get('mark') and (r.get('content') or {}).get('key') == key:
            stop = (r.get('action') or {}).get('pos') or 0
            if pos > float(stop) + 60:
                r['mark'], r['ts'], hit = False, now, True
    return hit


def set_feedback(store, rid, value, now):
    for r in store.get('rows', []):
        if r.get('id') == rid:
            if value == 'delete':
                r['deleted'], r['mark'] = True, False
            elif value == 'unmark':
                r['mark'] = False
            else:
                r['feedback'] = value
                if value == 'awake':
                    r['mark'] = False
            r['ts'] = now
            return r
    return None


def fmt_pos(sec):
    sec = int(max(0, float(sec or 0)))
    h, m, s = sec // 3600, (sec % 3600) // 60, sec % 60
    return '%d:%02d:%02d' % (h, m, s) if h else '%d:%02d' % (m, s)


MOON = u'☾'

STR = {
    'title': (u'נרדמתי', 'Fell asleep', u'Уснул'),
    'prompt_h': (u'עדיין צופה?', 'Still watching?', u'Всё ещё смотрите?'),
    'prompt_t': (u'נראה שנרדמת (הערכה מהשעון/צמיד). אם לא תיגע בשלט תוך %d שניות - %s.\nכל לחיצה = אני ער.',
                 'You may have fallen asleep (an estimate from your watch/band). If no key is pressed within %d s - %s.\nAny key = I am awake.',
                 u'Похоже, вы уснули (оценка по часам/браслету). Если в течение %d с не нажать кнопку - %s.\nЛюбая кнопка = я не сплю.'),
    'awake_btn': (u'אני ער', 'I am awake', u'Я не сплю'),
    'other_btn': (u'מישהו אחר צופה - התעלם הלילה', 'Someone else is watching - ignore tonight',
                  u'Смотрит кто-то другой - не следить сегодня'),
    'do_pause': (u'הניגון יושהה', 'playback will pause', u'воспроизведение будет приостановлено'),
    'do_stop': (u'הניגון ייעצר', 'playback will stop', u'воспроизведение будет остановлено'),
    'do_mark': (u'המקום יסומן', 'the spot will be marked', u'место будет отмечено'),
    'done_h': (u'הושהה כי נראה שנרדמת', 'Paused because you seem to have fallen asleep',
               u'Пауза: похоже, вы уснули'),
    'done_t': (u'השעון/הצמיד דיווח על הירדמות ב-%s, ולא הייתה תגובה ל"עדיין צופה?".\n%s סומן ☾ ונרשם ביומן "נרדמתי".\nלהמשך מהרגע שנרדמת: התפריט הראשי ← נרדמתי.\n(הערכה בלבד, לא מידע רפואי.)',
               'Your watch/band reported sleep around %s and "Still watching?" was not answered.\n%s is marked ☾ and logged in "Fell asleep".\nTo continue from where you fell asleep: main menu → Fell asleep.\n(An estimate only, not medical information.)',
               u'Часы/браслет сообщили о засыпании около %s, на «Всё ещё смотрите?» ответа не было.\n%s отмечено ☾ и записано в «Уснул».\nПродолжить с момента засыпания: главное меню → Уснул.\n(Только оценка, не медицинская информация.)'),
    'detected_n': (u'זוהתה אפשרות להירדמות - בדיקה בעוד %d דק\'', 'Possible sleep detected - checking in %d min',
                   u'Возможно засыпание - проверка через %d мин'),
    'pair': (u'קישור לשעון / לרכזת החיישנים', 'Link to the watch / sensor hub', u'Связь с часами / хабом датчиков'),
    'pair_enter': (u'הקלד את הקוד שמוצג ברכזת (טלפון/אייפד/דפדפן)', 'Enter the code shown on the hub (phone/iPad/browser)',
                   u'Ввести код, показанный на хабе (телефон/iPad/браузер)'),
    'pair_show': (u'הצג קוד להקלדה ברכזת', 'Show a code to type on the hub', u'Показать код для ввода на хабе'),
    'pair_off': (u'נתק', 'Unlink', u'Отключить'),
    'pair_code': (u'קוד הקישור: [B]%s[/B]\nהקלד אותו ב-BN Stream בטלפון/אייפד: הגדרות ← שינה ← קישור לנגן.',
                  'Link code: [B]%s[/B]\nType it in BN Stream on the phone/iPad: Settings → Sleep → Link a player.',
                  u'Код связи: [B]%s[/B]\nВведите его в BN Stream на телефоне/iPad: Настройки → Сон → Связать плеер.'),
    'pair_ok': (u'מקושר - הרכזת עונה', 'Linked - the hub answers', u'Связано - хаб отвечает'),
    'pair_wait': (u'נשמר. עדיין אין הודעה מהרכזת (היא שולחת כל 30 שניות כשהיא פעילה)',
                  'Saved. No message from the hub yet (it sends every 30 s while active)',
                  u'Сохранено. Сообщений от хаба пока нет (он отправляет каждые 30 с)'),
    'pair_bad': (u'קוד קצר מדי', 'Code too short', u'Слишком короткий код'),
    'off_note': (u'הזיהוי כבוי - הפעל בהגדרות: שינה', 'Detection is off - turn it on in Settings: Sleep',
                 u'Обнаружение выключено - включите в Настройки: Сон'),
    'stats': (u'דיוק ולמידה', 'Accuracy and learning', u'Точность и обучение'),
    'empty': (u'עדיין אין הירדמויות ביומן', 'No sleep events logged yet', u'Пока нет записей'),
    'from_sleep': (u'נגן מהרגע שנרדמתי', 'Play from where I fell asleep', u'С момента засыпания'),
    'from_stop': (u'נגן מנקודת העצירה', 'Play from the stop point', u'С точки остановки'),
    'from_start': (u'נגן מההתחלה', 'Play from the start', u'С начала'),
    'fb_awake': (u'הייתי ער (התראת שווא)', 'I was awake (false alarm)', u'Я не спал (ложная тревога)'),
    'fb_asleep': (u'נכון, נרדמתי', 'Correct, I fell asleep', u'Верно, я уснул'),
    'unmark': (u'הסר סימון', 'Remove the mark', u'Снять отметку'),
    'delete': (u'מחק מהיומן', 'Delete from the log', u'Удалить из журнала'),
    'delete_all': (u'מחק את כל נתוני השינה', 'Delete all sleep data', u'Удалить все данные сна'),
    'delete_q': (u'למחוק את כל יומן השינה והלמידה במכשיר הזה? אי אפשר לבטל.',
                 'Delete the whole sleep log and learning on this device? This cannot be undone.',
                 u'Удалить весь журнал сна и обучение на этом устройстве? Отменить нельзя.'),
    'stats_t': (u'אירועים: %(events)d\nהצגות "עדיין צופה?": %(prompts)d (ענית "ער": %(answered_awake)d)\nפעולות (השהיה/עצירה/סימון): %(acted)d\nמשוב: נרדמתי %(feedback_asleep)d, הייתי ער %(feedback_awake)d\nדיוק לפי המשוב: %(prec)s\nבוטלו (תנועה/לחיצה/נתונים חסרים): %(cancelled)d\nמצב למידה ("היה משהה"): %(learning_logged)d\nתוספת המתנה שנלמדה: %(extra_min)d דק\'\n\nהזיהוי הוא הערכה של השעון/הרכזת, לא מידע רפואי. נתוני הבריאות נשארים במכשירים שלך.',
                'Events: %(events)d\n"Still watching?" shown: %(prompts)d (answered awake: %(answered_awake)d)\nActions (pause/stop/mark): %(acted)d\nFeedback: asleep %(feedback_asleep)d, awake %(feedback_awake)d\nPrecision from feedback: %(prec)s\nCancelled (input/motion/missing data): %(cancelled)d\nLearning mode ("would have paused"): %(learning_logged)d\nLearned extra wait: %(extra_min)d min\n\nDetection is an estimate of the watch/hub, not medical information. Health data stays on your devices.',
                u'События: %(events)d\nПоказано «Всё ещё смотрите?»: %(prompts)d (ответ «не сплю»: %(answered_awake)d)\nДействия (пауза/стоп/отметка): %(acted)d\nОтзывы: уснул %(feedback_asleep)d, не спал %(feedback_awake)d\nТочность по отзывам: %(prec)s\nОтменено (нажатие/движение/нет данных): %(cancelled)d\nРежим обучения («поставил бы паузу»): %(learning_logged)d\nВыученная доп. задержка: %(extra_min)d мин\n\nОбнаружение - оценка часов/хаба, не медицинская информация. Данные о здоровье остаются на ваших устройствах.'),
    'row_t': (u'%s  נרדמת ~%s · עצירה %s · המשך מ-%s', '%s  asleep ~%s · stopped %s · resume %s',
              u'%s  уснул ~%s · стоп %s · продолжить с %s'),
    'settings': (u'הגדרות שינה', 'Sleep settings', u'Настройки сна'),
    'next_h': (u'הפרק הבא לא נוגן אוטומטית', 'The next episode was not played automatically',
               u'Следующая серия не запущена автоматически'),
    'next_t': (u'הפרק הבא התחיל מעצמו בזמן שהשעון/הצמיד דיווח על נמנום או שינה, ולכן הוא הוחזק בהתחלה:\n%s\nלהמשך צפייה: נגן אותו.\nאפשר לכבות בהגדרות: שינה.\n(הערכה בלבד, לא מידע רפואי.)',
               'The next episode started by itself while your watch/band reported drowsiness or sleep, so it was held at its start:\n%s\nTo keep watching: play it.\nYou can turn this off in Settings: Sleep.\n(An estimate only, not medical information.)',
               u'Следующая серия началась сама, когда часы/браслет сообщали о дремоте или сне, поэтому она удержана в начале:\n%s\nЧтобы продолжить: запустите её.\nОтключается в Настройки: Сон.\n(Только оценка, не медицинская информация.)'),
}
_LI = {'he': 0, 'en': 1, 'ru': 2}


def s(key, lang='en'):
    row = STR.get(key)
    return row[_LI.get(lang, 1)] if row else key


def load_store(text):
    try:
        d = json.loads(text) if text else {}
        return d if isinstance(d, dict) else {}
    except Exception:
        return {}
