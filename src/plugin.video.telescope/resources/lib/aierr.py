# -*- coding: utf-8 -*-
"""6.7.1: one error classifier and one provider/model status ("park") table for Claude and Gemini.

Twin of web/ai.js (AI.classify / AI.park). Identical copies in plugin.video.nova and plugin.video.telescope.
Python 3.8, standard library only. No key ever enters a message here: callers pass the reply body, not the request.

classify(provider, status, body, headers=None) -> (code, retry_after_seconds)
  badkey            401, 400 "API key not valid", 403 (Gemini: permission / blocked key)
  billing           402, 400 "credit balance ... too low" / "billing" / "purchase credits" (a bad key for the session)
  denied            403 (Claude: permission)
  quota_min         429 per-minute (Retry-After or RetryInfo.retryDelay, else 30 s)
  quota_day         429 with a PerDay quota (Gemini: until midnight Pacific time)
  overloaded        529, 503, 500 and the other 5xx
  model             404 (the model does not exist for this key) - marks that model dead for the process
  schema_rejected   400 that names the response schema (Gemini) - resend without the schema
  thinking_rejected 400 that names thinking (Gemini) - resend without thinkingConfig
  invalid           any other 400
finish(provider, reason, block_reason='') -> '' | 'refusal' | 'maxtokens' | 'recitation'
"""
import calendar
import re
import time

BADKEY = ('badkey', 'billing', 'denied')
_BILLING = re.compile(r'credit balance|billing|purchase credits|insufficient.{0,20}(credit|fund)', re.I)
_KEYMSG = re.compile(r'API[ _]key not valid|invalid.{0,10}api.?key|API_KEY_INVALID', re.I)


def _err(body):
    """(type, message, details) of an error body (Anthropic and Google shapes)"""
    e = (body or {}).get('error') if isinstance(body, dict) else None
    if not isinstance(e, dict):
        return '', '', []
    return (str(e.get('type') or e.get('status') or ''), str(e.get('message') or ''),
            e.get('details') if isinstance(e.get('details'), list) else [])


def _seconds(v):
    """'37s' / '1.5s' / 37 -> 37.0 (None when unreadable)"""
    try:
        if isinstance(v, (int, float)):
            return float(v)
        m = re.match(r'\s*([\d.]+)\s*s?\s*$', str(v))
        return float(m.group(1)) if m else None
    except (TypeError, ValueError):
        return None


def until_midnight_pt(now=None):
    """seconds until the next midnight in Pacific time (the Gemini daily quota reset; PDT/PST by US rules)"""
    now = time.time() if now is None else now
    y = time.gmtime(now).tm_year
    # DST: second Sunday of March 10:00 UTC to first Sunday of November 09:00 UTC
    def sunday(month, nth):
        first = calendar.weekday(y, month, 1)            # Monday = 0
        return 1 + (6 - first) % 7 + 7 * (nth - 1)
    start = calendar.timegm((y, 3, sunday(3, 2), 10, 0, 0))
    end = calendar.timegm((y, 11, sunday(11, 1), 9, 0, 0))
    off = 7 if start <= now < end else 8
    local = now - off * 3600
    return max(60.0, 86400 - (local % 86400))


def classify(provider, status, body=None, headers=None, now=None):
    kind, msg, details = _err(body)
    status = int(status or 0)
    ra = None
    try:
        ra = float((headers or {}).get('retry-after'))
    except (TypeError, ValueError, AttributeError):
        ra = None
    if status == 401:
        return 'badkey', None
    if status == 402 or (status in (400, 403) and _BILLING.search(msg)):
        return 'billing', None
    if status == 400 and _KEYMSG.search(msg):
        return 'badkey', None
    if status == 403:
        return ('badkey' if provider == 'gemini' else 'denied'), None
    if status == 429:
        per_day = False
        for d in details:
            if not isinstance(d, dict):
                continue
            if 'retryDelay' in d and ra is None:
                ra = _seconds(d.get('retryDelay'))
            for v in d.get('violations') or []:
                if isinstance(v, dict) and re.search(r'PerDay', str(v.get('quotaId') or v.get('quotaMetric') or '')):
                    per_day = True
        if per_day or re.search(r'per.?day|daily', msg, re.I):
            return 'quota_day', until_midnight_pt(now)
        return 'quota_min', min(ra, 600.0) if ra and ra > 0 else 30.0
    if status == 404:
        return 'model', None
    if status in (500, 502, 503, 504, 529) or status >= 500:
        return 'overloaded', ra
    if status == 400:
        if re.search(r'thinking', msg, re.I):
            return 'thinking_rejected', None
        if re.search(r'schema|response_?mime|responseSchema', msg, re.I):
            return 'schema_rejected', None
        return 'invalid', None
    return 'invalid', None


def finish(provider, reason, block_reason=''):
    r = str(reason or '').upper()
    if block_reason:
        return 'refusal'
    if provider == 'claude':
        return {'refusal': 'refusal', 'max_tokens': 'maxtokens'}.get(str(reason or ''), '')
    if r in ('SAFETY', 'PROHIBITED_CONTENT', 'BLOCKLIST', 'SPII', 'OTHER', 'IMAGE_SAFETY', 'JAILBREAK'):
        return 'refusal'
    if r == 'RECITATION':
        return 'recitation'
    if r == 'MAX_TOKENS':
        return 'maxtokens'
    return ''


class Park(object):
    """model / provider -> (until, reason). A parked name is skipped until its time; 'model' (404) and the bad-key
    codes stay for the process."""
    FOREVER = float('inf')

    def __init__(self, clock=None):
        self._t = {}
        self._clock = clock or time.time

    def park(self, name, code, seconds=None):
        if code in BADKEY or code == 'model':
            until = self.FOREVER
        else:
            until = self._clock() + (seconds if seconds and seconds > 0 else 30)
        old = self._t.get(name)
        if not old or old[0] < until:
            self._t[name] = (until, code)

    def parked(self, name):
        v = self._t.get(name)
        if not v:
            return ''
        if v[0] <= self._clock():
            del self._t[name]
            return ''
        return v[1]

    def wait(self, name):
        v = self._t.get(name)
        return max(0.0, v[0] - self._clock()) if v else 0.0

    def status(self):
        now = self._clock()
        return dict((k, {'reason': v[1], 'seconds': None if v[0] == self.FOREVER else round(v[0] - now)})
                    for k, v in self._t.items() if v[0] > now)

    def clear(self):
        self._t.clear()
