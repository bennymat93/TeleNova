# -*- coding: utf-8 -*-
"""V7.0 (design D2-Kodi, addendum M): Gemini on the device - the "ear" (ASR with timestamps, speaker and
addressee gender) and a translator (fast draft / quality alternate). Python 3.8, urllib only.

PUBLIC API
    FAST = [...], QUALITY = [...]          model ids, only ids already in web/data/ai_models.json
    class GeminiError(Exception)           .retry_after (secs or None), .fatal (bad key), .status
    class Gemini(key, model, timeout=40, urlopen=None)
        .asr(audio_bytes, mime, t0, lang_hint='') -> [{'s','e','spk','sg','to','tg','text','c'}]
              times are absolute (t0 added); sg/tg = 'm'|'f'|'' speaker / addressee gender, c = confidence 0..1
        .translate(lines, src, dst, context='') -> [str]   same length; GeminiError on failure
The key travels in the x-goog-api-key header, never in the URL; error texts are scrubbed of it.
"""
import base64
import json
import re
import socket

try:
    from urllib.request import Request, urlopen as _urlopen
    from urllib.error import HTTPError, URLError
except ImportError:                      # pragma: no cover
    raise

try:
    from . import airules
except (ImportError, ValueError):
    import airules

API = 'https://generativelanguage.googleapis.com/v1beta/models/%s:generateContent'
FAST = ['gemini-flash-lite-latest', 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite']
QUALITY = ['gemini-flash-latest', 'gemini-3.8-flash']
ASR_MODELS = QUALITY + FAST

ASR_SCHEMA = {'type': 'ARRAY', 'items': {'type': 'OBJECT', 'properties': {
    's': {'type': 'NUMBER'}, 'e': {'type': 'NUMBER'}, 'spk': {'type': 'STRING'}, 'sg': {'type': 'STRING'},
    'to': {'type': 'STRING'}, 'tg': {'type': 'STRING'}, 'text': {'type': 'STRING'}, 'c': {'type': 'NUMBER'}},
    'required': ['s', 'e', 'text']}}

ASR_PROMPT = ('Transcribe the speech in this audio clip in its original language. Return a JSON array of '
              'subtitle cues: s/e = start/end seconds from the clip start; spk = speaker label (S1, S2, or a '
              'name when said); sg = speaker gender from the voice (m/f, empty if unsure); to = who is addressed '
              '(label or empty); tg = addressee gender (m/f/empty; "p" for a group); text = what is said, at most '
              '2 lines of 42 characters; c = confidence 0..1. Include on-screen song lyrics only if sung. '
              'Nothing else.')


class GeminiError(Exception):
    def __init__(self, msg, status=0, retry_after=None, fatal=False):
        Exception.__init__(self, msg)
        self.status = status
        self.retry_after = retry_after
        self.fatal = fatal


def _retry_after(body, headers):
    try:
        v = float((headers or {}).get('retry-after'))
        return v
    except (TypeError, ValueError):
        pass
    m = re.search(r'"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"', body or '')
    if m:
        return float(m.group(1))
    if 'PerDay' in (body or ''):
        return 3600.0
    return None


class Gemini(object):
    def __init__(self, key, model, timeout=40, urlopen=None):
        self.key = key or ''
        self.model = model
        self.timeout = timeout
        self._urlopen = urlopen or _urlopen

    def _scrub(self, s):
        s = str(s)
        return s.replace(self.key, '***') if self.key else s

    def _post(self, body, timeout=None):
        data = json.dumps(body, ensure_ascii=False).encode('utf-8')
        req = Request(API % self.model, data=data, method='POST',
                      headers={'content-type': 'application/json', 'x-goog-api-key': self.key})
        try:
            resp = self._urlopen(req, timeout=timeout or self.timeout)
            raw = resp.read()
            j = json.loads(raw.decode('utf-8'))
        except HTTPError as e:
            try:
                txt = e.read().decode('utf-8', 'replace')
            except Exception:
                txt = ''
            code = getattr(e, 'code', 0) or 0
            raise GeminiError(self._scrub('HTTP %s %s' % (code, txt[:200])), code,
                              _retry_after(txt, getattr(e, 'headers', None)) if code in (429, 503) else None,
                              fatal=code in (400, 401, 403) and ('API key' in txt or code != 400))
        except (URLError, socket.timeout, OSError) as e:
            raise GeminiError(self._scrub('network: %s' % getattr(e, 'reason', e)), 0, 5.0)
        except ValueError:
            raise GeminiError('invalid JSON in the reply', 0, 2.0)
        try:
            parts = j['candidates'][0]['content']['parts']
            return ''.join(p.get('text', '') for p in parts if not p.get('thought'))
        except (KeyError, IndexError, TypeError):
            fb = (j.get('promptFeedback') or {}).get('blockReason') if isinstance(j, dict) else ''
            raise GeminiError('no answer%s' % (' (%s)' % fb if fb else ''), 0, None)

    def asr(self, audio, mime, t0, lang_hint=''):
        prompt = ASR_PROMPT + (' The language is probably %s.' % airules.lang_name(lang_hint) if lang_hint else '')
        body = {'contents': [{'role': 'user', 'parts': [
            {'inline_data': {'mime_type': mime or 'audio/aac', 'data': base64.b64encode(audio).decode('ascii')}},
            {'text': prompt}]}],
            'generationConfig': {'responseMimeType': 'application/json', 'responseSchema': ASR_SCHEMA,
                                 'temperature': 0, 'thinkingConfig': {'thinkingBudget': 0}}}
        text = self._post(body)
        try:
            arr = json.loads(text)
        except ValueError:
            raise GeminiError('ASR: invalid JSON', 0, None)
        out = []
        for c in arr if isinstance(arr, list) else []:
            try:
                s, e = float(c.get('s', 0)), float(c.get('e', 0))
            except (TypeError, ValueError):
                continue
            txt = (c.get('text') or '').strip()
            if not txt or e < s:
                continue
            out.append({'s': t0 + s, 'e': t0 + max(e, s + 0.6), 'spk': c.get('spk') or '', 'sg': (c.get('sg') or '')[:1],
                        'to': c.get('to') or '', 'tg': (c.get('tg') or '')[:1], 'text': txt,
                        'c': float(c.get('c') or 0.8)})
        out.sort(key=lambda c: c['s'])
        return out

    def translate(self, lines, src, dst, context=''):
        if not lines:
            return []
        user = airules.user_message(lines, dst, context)
        body = {'systemInstruction': {'parts': [{'text': airules.RULES}]},
                'contents': [{'role': 'user', 'parts': [{'text': user}]}],
                'generationConfig': {'temperature': 0.2, 'thinkingConfig': {'thinkingBudget': 0}}}
        text = self._post(body)
        out = airules.parse_numbered(text, len(lines))
        if not any(out):
            raise GeminiError('translate: no numbered lines', 0, None)
        return out
