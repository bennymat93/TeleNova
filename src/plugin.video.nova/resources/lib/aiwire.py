# -*- coding: utf-8 -*-
"""V7.0 (addendum M): which model does what on Kodi - builds aieng.Engine deps from the settings' key lists.

PUBLIC API
    build(keys, quality='balanced', profile='', gemini_cls=None, claude_mod=None, free_engines=None) -> deps
        keys = aikeys.from_settings(...)  ({'gemini': [...], 'claude': [...]})
        ear:     Gemini only (ASR models in order)
        draft:   Gemini flash-lite + Claude Haiku (hedged by the engine: first valid wins)
        quality: Claude Sonnet, Gemini flash as the alternate
        polish:  Claude Opus (best) / Sonnet (balanced); none on 'fast'
        free:    mtrans free engines (level 0, last resort)
        With one provider's keys only, the same roles use that provider's models.
    lang_code(code) -> the code mtrans / airules expect ('he' -> 'iw')
"""
import os

try:
    from . import aieng, aikeys, aigem, ailib
except (ImportError, ValueError):
    import aieng
    import aikeys
    import aigem
    import ailib


def lang_code(code):
    return 'iw' if code in ('he', 'iw') else (code or 'iw')


class _Block(object):
    def __init__(self, text):
        self.text = text

    def block(self):
        return self.text

    def add(self, *a):
        pass


class _Err(Exception):
    def __init__(self, msg, retry_after=None, fatal=False):
        Exception.__init__(self, msg)
        self.retry_after, self.fatal = retry_after, fatal


def build(keys, quality='balanced', profile='', gemini_cls=None, claude_mod=None, free_engines=None):
    G = gemini_cls or aigem.Gemini
    if claude_mod is None:
        try:
            from . import claude as claude_mod
        except (ImportError, ValueError):
            import claude as claude_mod
    gring = aikeys.KeyRing(keys.get('gemini') or [])
    cring = aikeys.KeyRing(keys.get('claude') or [])

    def g_asr(key, model, data, mime, t0, hint):
        return G(key, model).asr(data, mime, t0, hint)

    def g_tr(key, model, lines, src, dst, ctx):
        return G(key, model, timeout=30).translate(lines, src, lang_code(dst), ctx)

    def c_tr(key, model, lines, src, dst, ctx):
        c = claude_mod.Claude(key, model, timeout=30)
        try:
            return c.translate(lines, src, lang_code(dst), context=_Block(ctx))
        except claude_mod.BadKey as e:
            raise _Err(str(e), fatal=True)
        except claude_mod.RateLimited as e:
            raise _Err(str(e), retry_after=e.retry_after or 30)

    P = aieng.Provider
    gem = bool(gring.keys)
    cla = bool(cring.keys)
    asr = [P('gemini', m, g_asr, gring, 'asr') for m in aigem.ASR_MODELS[:3]] if gem else []
    gfast = [P('gemini', m, g_tr, gring) for m in aigem.FAST[:2]] if gem else []
    gq = [P('gemini', m, g_tr, gring) for m in aigem.QUALITY[:1]] if gem else []
    haiku = [P('claude', 'claude-haiku-5-5', c_tr, cring)] if cla else []
    sonnet = [P('claude', 'claude-sonnet-5-5', c_tr, cring)] if cla else []
    opus = [P('claude', 'claude-opus-5-5', c_tr, cring)] if cla else []
    draft = gfast[:1] + haiku + gfast[1:]
    q = sonnet + gq if quality != 'fast' else []
    polish = (opus + sonnet if quality == 'best' else sonnet + gq) if quality != 'fast' else []
    if not cla and quality != 'fast':
        polish = gq
    free = None
    engines = free_engines
    if engines is None:
        try:
            try:
                from . import mtrans
            except (ImportError, ValueError):
                import mtrans
            engines = list(mtrans.ENGINES)
            ok = mtrans._ok
        except Exception:
            engines, ok = [], None
    else:
        def ok(a, b, d):
            return isinstance(b, list) and len(b) == len(a)
    if engines:
        def f_tr(key, model, lines, src, dst, ctx):
            last = None
            for name, fn in engines:
                try:
                    r = fn(lines, src or 'auto', lang_code(dst))
                    if ok(lines, r, lang_code(dst)):
                        return r
                except Exception as e:
                    last = e
            raise last or RuntimeError('free engines gave nothing')
        free = P('free', 'mt', f_tr)
    deps = {'asr': asr, 'draft': draft, 'quality': q, 'polish': polish, 'free': free}
    if profile:
        deps['lib'] = ailib.Library(os.path.join(profile, 'ailib'))
        deps['cache'] = aieng.CueCache(os.path.join(profile, 'aicache'))
        deps['perf_path'] = os.path.join(profile, 'aicache', 'perf.json')
    return deps
