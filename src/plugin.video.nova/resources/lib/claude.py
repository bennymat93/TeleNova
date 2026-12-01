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
A reply cut by max_tokens is split in half and asked again (translate()).
"""
import hashlib
import json
import re
import socket
import time

try:
    from urllib.request import Request, urlopen as _urlopen
    from urllib.error import HTTPError, URLError
except ImportError:                                   # pragma: no cover - Python 2 is not supported
    raise

API_URL = 'https://api.anthropic.com/v1/messages'
API_VERSION = '2026-10-21'
MODELS = ('claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5')
DEFAULT_MODEL = MODELS[0]                             # best quality
FAST_MODEL = MODELS[2]                                # fastest, cheapest - keeps real time
SLOW_CALL = 6.0                                       # a batch slower than this moves the next ones to FAST_MODEL
BACKOFF = (1, 3)
_BAD_KEYS = {}                                        # sha256(key)[:16] -> reason; shared by every Claude object

TRANSLATE_SYSTEM = (
    'You translate film and TV subtitles. The user message names the target language and then gives numbered '
    'subtitle lines, one per line, in the form N|text. Reply with exactly one line for every input line, in the '
    'form N|translation, keeping the same number N and the same order. Translate naturally and briefly, as a '
    'subtitler would; keep names; keep " / " where it separates two speakers. Never merge, split, skip or '
    'explain lines, and write nothing else.')
JSON_SYSTEM = 'You are a precise assistant inside a video app. Answer with one valid JSON value only, no prose, no code fences.'

LANG_NAMES = {'iw': 'Hebrew', 'he': 'Hebrew', 'en': 'English', 'ru': 'Russian', 'ar': 'Arabic', 'fr': 'French',
              'es': 'Spanish', 'de': 'German'}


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
    return model if model in MODELS else DEFAULT_MODEL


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
        self.last_model = self.model

    @property
    def enabled(self):
        return bool(self.key) and not key_bad(self.key)

    def healthy(self):
        return self.enabled

    # ------------------------------------------------------------------ transport
    def body(self, system, user, max_tokens, model=None, stream=False):
        b = {'model': valid_model(model or self.model), 'max_tokens': int(max_tokens),
             'system': [{'type': 'text', 'text': system, 'cache_control': {'type': 'ephemeral'}}],
             'messages': [{'role': 'user', 'content': user}],
             'output_config': {'effort': 'low'}}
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
        kind, msg = '', ''
        try:
            j = json.loads(e.read().decode('utf-8'))
            kind = ((j.get('error') or {}).get('type') or '')
            msg = ((j.get('error') or {}).get('message') or '')
        except Exception:
            pass
        msg = _scrub('HTTP %s %s: %s' % (status, kind, msg[:200]), self.key)
        ra = None
        try:
            ra = float((e.headers or {}).get('retry-after'))
        except (TypeError, ValueError, AttributeError):
            ra = None
        if status in (401, 402, 403):
            _BAD_KEYS[_kid(self.key)] = {401: 'invalid key', 402: 'billing', 403: 'permission'}[status]
            return BadKey(msg, status, kind)
        if status == 429:
            return RateLimited(msg, status, kind, ra)
        if status >= 500:
            return Overloaded(msg, status, kind, ra)
        return BadRequest(msg, status, kind)

    def call(self, system, user, max_tokens=2048, model=None, timeout=None):
        """one message -> (text, stop_reason). Retries 5xx / 529 / network with back-off, a short 429 once."""
        if not self.key:
            raise BadKey('no api key')
        if key_bad(self.key):
            raise BadKey('key refused earlier: %s' % key_bad(self.key))
        body = self.body(system, user, max_tokens, model)
        self.last_model = body['model']
        deadline = time.time() + (timeout or self.timeout)
        tries = 0
        while True:
            left = deadline - time.time()
            if left < 0.5:
                raise Overloaded('out of time')
            try:
                resp = self._post_once(body, left)
                break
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
        return parse_reply(resp)

    # ------------------------------------------------------------------ JSON tasks (same contract as Gemini.generate)
    def generate(self, prompt, system=None, schema_hint=True, max_tokens=4096, timeout=None):
        text, stop = self.call(system or JSON_SYSTEM, prompt, max_tokens, timeout=timeout)
        return parse_json_text(text)

    def test(self):
        text, stop = self.call(JSON_SYSTEM, 'Return {"ok": true}', 16, timeout=30)
        return True

    # ------------------------------------------------------------------ subtitle translation
    def translate(self, lines, src='auto', dst='iw', timeout=None, _depth=0):
        """lines -> the same number of translated lines ('' where the model gave none after one retry).
        Raises ClaudeError when the batch failed as a whole (the caller moves to the next engine)."""
        if not lines:
            return []
        model = FAST_MODEL if self.fast else self.model
        user = 'Target language: %s\n%s' % (LANG_NAMES.get(dst, dst), '\n'.join(
            '%d|%s' % (i + 1, (l or '').replace('\n', ' / ').strip()) for i, l in enumerate(lines)))
        t0 = time.time()
        try:
            text, stop = self.call(TRANSLATE_SYSTEM, user, max_tokens=min(8192, 200 + 90 * len(lines)),
                                   model=model, timeout=timeout)
        except Truncated:
            text, stop = '', 'max_tokens'
        if time.time() - t0 > SLOW_CALL and model != FAST_MODEL and not self.fast:
            self.fast = True                  # keep ahead of playback: the next batches go to the fast model
            self.log('Claude: %s took %.1f s, real-time batches move to %s' % (model, time.time() - t0, FAST_MODEL))
        if stop == 'max_tokens':
            if len(lines) == 1 or _depth > 4:
                raise Truncated('reply cut at max_tokens')
            half = len(lines) // 2
            return (self.translate(lines[:half], src, dst, timeout, _depth + 1) +
                    self.translate(lines[half:], src, dst, timeout, _depth + 1))
        got = parse_numbered(text, len(lines))
        missing = [i for i, v in enumerate(got) if not v]
        if missing and _depth == 0 and len(missing) < len(lines):
            try:                              # one retry of just the lines that came back missing
                again = self.translate([lines[i] for i in missing], src, dst, timeout, _depth + 1)
                for i, v in zip(missing, again):
                    got[i] = v
            except ClaudeError:
                pass
        if not any(got):
            raise ClaudeError('no numbered lines in the reply')
        return got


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
    out = [''] * n
    for line in (text or '').splitlines():
        m = re.match(r'\s*(\d+)\s*[|:.)]\s?(.*)$', line)
        if not m:
            continue
        i = int(m.group(1)) - 1
        if 0 <= i < n and not out[i]:
            out[i] = m.group(2).strip().replace(' / ', '\n')
    return out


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
