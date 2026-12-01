# -*- coding: utf-8 -*-
"""6.7: Anthropic Claude as a second AI provider next to Gemini (text only - Claude cannot hear audio).

Standard library only (urllib): used by NovaTV, by TeleScope (an identical copy, qa/t_claude.py checks they match)
and it may be copied to the PC subtitle server. Python 3.8.

One call = POST https://api.anthropic.com/v1/messages with the fixed instructions as a cached system block and
`output_config.effort = low`. No temperature / top_p / top_k (400 on this API version), no thinking config, no
assistant prefill. The key travels in the x-api-key header only - never in a URL, never in a log line.

Errors become classes the callers act on:
  BadKey      401 / 402 / 403 - the key is marked bad for this process and not used again
  RateLimited 429             - retry-after is honoured when it is short, otherwise the caller falls back
  Overloaded  500 / 529 / network - retried with back-off (1 s, 3 s), then the caller falls back
  BadRequest  400             - not retried
  Refusal     stop_reason "refusal" - the batch failed, the caller falls back
A reply cut by max_tokens keeps the lines it holds; only the rest is asked again (translate()).

6.7.1: the translator rules are shared with Gemini and the web (airules.py); the title, cast, glossary and recent lines
travel in the user message (aictx.py); <i> / {\\an8} tags are taken out before the call and put back after; errors
are classified by aierr.py (a 400 "credit balance is too low" is billing = a bad key; a 404 = that model is missing);
model "auto" = Haiku for real time, Sonnet (effort medium) for whole files; an explicit model is kept, except that
the first batch after a start or a seek ("urgent") goes to Haiku. usage (tokens) is recorded per call.
"""
import hashlib
import json
import re
import socket
import time

try:
    from . import airules, aierr
except (ImportError, ValueError):                     # loaded as a plain file (the PC server, the tests)
    import airules
    import aierr

try:
    from urllib.request import Request, urlopen as _urlopen
    from urllib.error import HTTPError, URLError
except ImportError:                                   # pragma: no cover - Python 2 is not supported
    raise

API_URL = 'https://api.anthropic.com/v1/messages'
API_VERSION = '2026-10-21'
MODELS = ('claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5')
DEFAULT_MODEL = MODELS[0]                             # best quality (an explicit choice is always kept)
FAST_MODEL = MODELS[2]                                # fastest, cheapest - keeps real time
AUTO = 'auto'                                         # Haiku for real time, Sonnet for whole files
AUTO_WHOLE = MODELS[1]
SLOW_CALL = 6.0                                       # a batch slower than this moves the next ones to FAST_MODEL
BACKOFF = (1, 3)
_BAD_KEYS = {}                                        # sha256(key)[:16] -> reason; shared by every Claude object
_DEAD_MODELS = set()                                  # a 404 for a model id: not asked again in this process
USAGE = []                                            # callbacks f(model, usage dict) - the usage meter

TRANSLATE_SYSTEM = airules.RULES                      # the same text everywhere (cacheable system block)
PROMPT_VER = airules.PROMPT_VER
JSON_SYSTEM = 'You are a precise assistant inside a video app. Answer with one valid JSON value only, no prose, no code fences.'

LANG_NAMES = airules.LANG_NAMES


class ClaudeError(Exception):
    code = 'error'

    def __init__(self, message='', status=0, kind='', retry_after=None):
        Exception.__init__(self, message)
        self.status, self.kind, self.retry_after = status, kind, retry_after


class BadKey(ClaudeError):
    code = 'badkey'


class RateLimited(ClaudeError):
    code = 'quota'


class Overloaded(ClaudeError):
    code = 'busy'


class BadRequest(ClaudeError):
    code = 'request'


class Refusal(ClaudeError):
    code = 'refusal'


class Truncated(ClaudeError):
    code = 'max_tokens'


def _kid(key):
    return hashlib.sha256((key or '').encode('utf-8')).hexdigest()[:16]


def key_bad(key):
    """the reason a key was refused in this process ('' when it was not)"""
    return _BAD_KEYS.get(_kid(key), '')


def valid_model(model):
    """a model id from the list, 'auto', or (empty / unknown) the default: 'auto' when nothing was chosen"""
    if model in MODELS or model == AUTO:
        return model
    return AUTO if not model else DEFAULT_MODEL


def pick_model(chosen, urgent=False, whole=False, fast=False):
    """the model for one call: auto -> Haiku live / Sonnet whole files; an explicit model is kept except for an
    urgent (first / after seek) live batch, which goes to Haiku for latency; a model that answered 404 is skipped"""
    if whole:
        m = AUTO_WHOLE if chosen == AUTO else chosen
    elif chosen == AUTO or urgent or fast:
        m = FAST_MODEL
    else:
        m = chosen
    if m in _DEAD_MODELS:
        for alt in (DEFAULT_MODEL, AUTO_WHOLE, FAST_MODEL):
            if alt not in _DEAD_MODELS:
                return alt
    return m


def _scrub(text, key=''):
    text = str(text)
    if key:
        text = text.replace(key, '***')
    return re.sub(r'sk-ant-[A-Za-z0-9_-]+', 'sk-ant-***', text)


class Claude(object):
    def __init__(self, api_key, model='', timeout=25, log=None, urlopen=None, sleep=None):
        self.key = (api_key or '').strip()
        self.model = valid_model((model or '').strip())
        self.timeout = timeout
        self.log = log or (lambda m: None)
        self._urlopen = urlopen or _urlopen
        self._sleep = sleep or time.sleep
        self.fast = False                     # real time: set after a slow batch, the next batches use FAST_MODEL
        self._urgent = True                   # the first batch of a title: Haiku (latency)
        self.last_model = self.model
        self.last_usage = {}

    @property
    def enabled(self):
        return bool(self.key) and not key_bad(self.key)

    def healthy(self):
        return self.enabled

    # ------------------------------------------------------------------ transport
    def body(self, system, user, max_tokens, model=None, stream=False, effort='low'):
        m = valid_model(model or self.model)
        b = {'model': pick_model(m) if m == AUTO else m, 'max_tokens': int(max_tokens),
             'system': [{'type': 'text', 'text': system, 'cache_control': {'type': 'ephemeral'}}],
             'messages': [{'role': 'user', 'content': user}],
             'output_config': {'effort': effort}}
        if stream:
            b['stream'] = True
        return b

    def _request(self, body):
        data = json.dumps(body, ensure_ascii=False).encode('utf-8')
        return Request(API_URL, data=data, method='POST', headers={
            'content-type': 'application/json', 'x-api-key': self.key, 'anthropic-version': API_VERSION})

    def _post_once(self, body, timeout):
        try:
            resp = self._urlopen(self._request(body), timeout=timeout)
            try:
                raw = resp.read()
            finally:
                try:
                    resp.close()
                except Exception:
                    pass
            return json.loads(raw.decode('utf-8'))
        except HTTPError as e:
            raise self._http_error(e)
        except (URLError, socket.timeout, OSError) as e:
            raise Overloaded('network: %s' % _scrub(getattr(e, 'reason', e), self.key))
        except ValueError:
            raise Overloaded('invalid JSON in the reply')

    def _http_error(self, e):
        status = getattr(e, 'code', 0) or 0
        kind, msg, raw_msg = '', '', ''
        try:
            j = json.loads(e.read().decode('utf-8'))
            kind = ((j.get('error') or {}).get('type') or '')
            msg = raw_msg = ((j.get('error') or {}).get('message') or '')
        except Exception:
            pass
        msg = _scrub('HTTP %s %s: %s' % (status, kind, msg[:200]), self.key)
        ra = None
        try:
            ra = float((e.headers or {}).get('retry-after'))
        except (TypeError, ValueError, AttributeError):
            ra = None
        code, wait = aierr.classify('claude', status, {'error': {'type': kind, 'message': raw_msg}}, {'retry-after': ra})
        if code in aierr.BADKEY:
            _BAD_KEYS[_kid(self.key)] = {'badkey': 'invalid key', 'billing': 'billing', 'denied': 'permission'}[code]
            return BadKey(msg, status, code)
        if code in ('quota_min', 'quota_day'):
            return RateLimited(msg, status, kind, ra if ra is not None else wait)
        if code == 'overloaded':
            return Overloaded(msg, status, kind, ra)
        return BadRequest(msg, status, code if code == 'model' else kind)

    def call(self, system, user, max_tokens=2048, model=None, timeout=None, effort='low', cancel=None):
        """one message -> (text, stop_reason). Retries 5xx / 529 / network with back-off, a short 429 once.
        cancel: an object with is_set() (threading.Event) checked before every try."""
        if not self.key:
            raise BadKey('no api key')
        if key_bad(self.key):
            raise BadKey('key refused earlier: %s' % key_bad(self.key))
        body = self.body(system, user, max_tokens, model, effort=effort)
        self.last_model = body['model']
        deadline = time.time() + (timeout or self.timeout)
        tries = 0
        while True:
            left = deadline - time.time()
            if left < 0.5:
                raise Overloaded('out of time')
            if cancel is not None and cancel.is_set():
                raise Overloaded('cancelled')
            try:
                resp = self._post_once(body, left)
                break
            except BadRequest as e:
                if e.kind == 'model':
                    _DEAD_MODELS.add(body['model'])
                raise
            except RateLimited as e:
                wait = e.retry_after if e.retry_after is not None else 30
                if tries or wait > 5 or wait >= deadline - time.time() - 1:
                    raise                     # long wait: the caller uses the other provider meanwhile
                self._sleep(wait)
            except Overloaded as e:
                if tries >= len(BACKOFF) or BACKOFF[tries] >= deadline - time.time() - 1:
                    raise
                self._sleep(e.retry_after if e.retry_after and e.retry_after <= BACKOFF[tries] * 3 else BACKOFF[tries])
            tries += 1
        self.last_usage = record_usage(body['model'], resp)
        return parse_reply(resp)

    # ------------------------------------------------------------------ JSON tasks (same contract as Gemini.generate)
    def generate(self, prompt, system=None, schema_hint=True, max_tokens=4096, timeout=None):
        text, stop = self.call(system or JSON_SYSTEM, prompt, max_tokens, timeout=timeout)
        return parse_json_text(text)

    def test(self):
        text, stop = self.call(JSON_SYSTEM, 'Return {"ok": true}', 16, timeout=30)
        return True

    # ------------------------------------------------------------------ subtitle translation
    def translate(self, lines, src='auto', dst='iw', timeout=None, context=None, urgent=False, whole=False,
                  cancel=None, _depth=0):
        """lines -> the same number of translated lines ('' where the model gave none after one retry).
        context: an aictx.Context (its block goes in the user message; the pairs are added after the batch).
        urgent: the first batch after a start or a seek (Haiku, for latency). whole: a whole file (effort medium).
        Raises ClaudeError when the batch failed as a whole (the caller moves to the next engine)."""
        if not lines:
            return []
        if _depth == 0 and not urgent and not whole:
            urgent = self._urgent
        self._urgent = False
        model = pick_model(self.model, urgent=urgent, whole=whole, fast=self.fast)
        marked, tags = [], []
        for l in lines:
            m, t = airules.strip_tags(l or '')
            marked.append(m)
            tags.append(t)
        user = airules.user_message(marked, dst, context.block() if context is not None else '')
        t0 = time.time()
        try:
            text, stop = self.call(TRANSLATE_SYSTEM, user, max_tokens=min(8192, 200 + 90 * len(lines)),
                                   model=model, timeout=timeout, effort='medium' if whole else 'low', cancel=cancel)
        except Refusal:
            if len(lines) == 1 or _depth >= 2:
                raise
            half = len(lines) // 2               # only the refused part goes to the next engine (split, depth 2)
            return (self._part(lines[:half], src, dst, timeout, context, whole, cancel, _depth) +
                    self._part(lines[half:], src, dst, timeout, context, whole, cancel, _depth))
        took = time.time() - t0
        if took > SLOW_CALL and model != FAST_MODEL and not self.fast and not whole:
            self.fast = True                  # keep ahead of playback: the next batches go to the fast model
            self.log('Claude: %s took %.1f s, real-time batches move to %s' % (model, took, FAST_MODEL))
        elif self.fast and took < SLOW_CALL / 3:
            self.fast = False                 # quick again: back to the chosen model
        got = airules.parse_numbered(text, len(lines))
        missing = [i for i, v in enumerate(got) if not v and (lines[i] or '').strip()]
        if stop == 'max_tokens':
            if not any(got) and (len(lines) == 1 or _depth > 4):
                raise Truncated('reply cut at max_tokens')
            if missing and _depth <= 4:       # the lines that came back are kept, only the rest is asked again
                again = self.translate([lines[i] for i in missing], src, dst, timeout, context, False, whole,
                                       cancel, _depth + 1)
                for i, v in zip(missing, again):
                    got[i] = v
                missing = []
        if missing and _depth == 0 and len(missing) < len(lines):
            try:                              # one retry of just the lines that came back missing
                again = self.translate([lines[i] for i in missing], src, dst, timeout, context, False, whole,
                                       cancel, _depth + 1)
                for i, v in zip(missing, again):
                    got[i] = v
            except ClaudeError:
                pass
        if not any(got):
            raise ClaudeError('no numbered lines in the reply')
        got = [airules.restore_tags(v, t) if v else v for v, t in zip(got, tags)]
        if context is not None and _depth == 0:
            context.add([airules.plain(l) for l in lines], [airules.plain(v) for v in got])
        return got

    def _part(self, lines, src, dst, timeout, context, whole, cancel, depth):
        """one half of a refused batch: translated, or (still refused) '' lines the caller fills from gtx"""
        try:
            return self.translate(lines, src, dst, timeout, context, False, whole, cancel, depth + 1)
        except Refusal:
            if len(lines) == 1:
                return ['']
            raise

    def seek(self):
        """a start / seek: the next batch is urgent (Haiku); the slow-model switch starts over"""
        self._urgent, self.fast = True, False


def record_usage(model, resp):
    """the usage block of a reply -> {input, output, cache_read, cache_write} (and the meter callbacks)"""
    u = (resp or {}).get('usage') if isinstance(resp, dict) else None
    if not isinstance(u, dict):
        return {}
    out = {'input': int(u.get('input_tokens') or 0), 'output': int(u.get('output_tokens') or 0),
           'cache_read': int(u.get('cache_read_input_tokens') or 0),
           'cache_write': int(u.get('cache_creation_input_tokens') or 0)}
    for f in list(USAGE):
        try:
            f('claude', model, out)
        except Exception:
            pass
    return out


def parse_reply(resp):
    """a /v1/messages reply -> (text of the text blocks, stop_reason); thinking blocks are skipped"""
    if not isinstance(resp, dict):
        raise Overloaded('empty reply')
    if resp.get('type') == 'error':
        raise BadRequest(str((resp.get('error') or {}).get('message') or 'error'))
    stop = resp.get('stop_reason') or ''
    text = ''.join(b.get('text', '') for b in (resp.get('content') or [])
                   if isinstance(b, dict) and b.get('type') == 'text')
    if stop == 'refusal':
        raise Refusal('the model refused this batch')
    return text, stop


def parse_numbered(text, n):
    """'N|translation' lines -> list of n strings ('' for a number that did not come back)"""
    return [v.replace(' / ', '\n') for v in airules.parse_numbered(text, n)]


def parse_json_text(text):
    text = (text or '').strip()
    if text.startswith('```'):
        text = re.sub(r'^```(?:json)?\s*|\s*```$', '', text)
    try:
        return json.loads(text)
    except ValueError:
        m = re.search(r'(\{.*\}|\[.*\])', text, re.S)
        if m:
            try:
                return json.loads(m.group(1))
            except ValueError:
                pass
    raise ClaudeError('invalid JSON from model')
