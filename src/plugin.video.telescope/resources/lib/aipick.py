# -*- coding: utf-8 -*-
"""6.7: one AI object over Gemini and Claude, with fall-back.

ai_pick() returns None (no key), or an object with the Gemini interface (enabled, healthy, model, generate, aliases,
verify, smart_search, test). Every generate() asks the preferred provider first and the other one when it fails.
provider: 'auto' (Gemini first when both keys exist - free, and the only one that can hear audio), 'gemini', 'claude'.
"""
from .claude import Claude, ClaudeError
from .gemini import Gemini, GeminiError


class ClaudeAI(Claude):
    """Claude with the TeleScope tasks (the prompts are the Gemini ones; they only call self.generate)"""
    aliases = Gemini.aliases
    verify = Gemini.verify
    smart_search = Gemini.smart_search


def order(provider, have_gemini, have_claude):
    names = ['claude', 'gemini'] if provider == 'claude' else ['gemini', 'claude']
    return [n for n in names if (have_gemini if n == 'gemini' else have_claude)]


class AIPick(object):
    def __init__(self, providers, log=None):
        self.providers = providers              # [(name, object)], preferred first
        self.log = log or (lambda m: None)
        self.used = providers[0][0] if providers else ''

    @property
    def enabled(self):
        return any(p.enabled for _, p in self.providers)

    def healthy(self):
        return any(p.enabled and p.healthy() for _, p in self.providers)

    @property
    def model(self):
        for name, p in self.providers:
            if name == self.used:
                return p.model
        return ''

    def generate(self, prompt, system=None, schema_hint=True, max_tokens=4096, timeout=None):
        last = None
        live = [(n, p) for n, p in self.providers if p.enabled]
        for i, (name, p) in enumerate(live):
            if i and not p.healthy():
                continue
            try:
                out = p.generate(prompt, system=system, schema_hint=schema_hint, max_tokens=max_tokens, timeout=timeout)
                self.used = name
                return out
            except (GeminiError, ClaudeError) as exc:
                last = '%s: %s' % (name, exc)
                if i + 1 < len(live):
                    self.log('AI: %s failed (%s), trying %s' % (name, exc, live[i + 1][0]))
        raise GeminiError(last or 'no AI provider')

    aliases = Gemini.aliases
    verify = Gemini.verify
    smart_search = Gemini.smart_search

    def test(self):
        """{'gemini': (ok, model or error), 'claude': ...} for every provider with a key"""
        out = {}
        for name, p in self.providers:
            try:
                ok = p.test()
                out[name] = (bool(ok), p.model)
            except Exception as exc:
                out[name] = (False, str(exc)[:160])
        return out


def ai_pick(s, log=None):
    """s: the TeleScope settings dict -> AIPick or None"""
    gk, ck = (s.get('gemini_key') or '').strip(), (s.get('claude_key') or '').strip()
    names = order(s.get('ai_provider') or 'auto', bool(gk), bool(ck))
    if not names:
        return None
    made = []
    for n in names:
        if n == 'gemini':
            made.append(('gemini', Gemini(gk, s.get('gemini_model') or '', log=log)))
        else:
            made.append(('claude', ClaudeAI(ck, s.get('claude_model') or '', log=log)))
    return AIPick(made, log)
