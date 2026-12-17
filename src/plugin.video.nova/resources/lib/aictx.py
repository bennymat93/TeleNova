# -*- coding: utf-8 -*-
"""6.7.1: what the translator knows about the title - for Claude and Gemini alike (twin of web/aictx.js).

Context(meta) keeps the last PAIRS (source, translation) pairs and a glossary of names already decided for this
title / series; block() turns it into the "CONTEXT - do not translate" part of the user message (never the system
block, which stays the same for every call). The glossary can live in a JSON file (Kodi: the add-on profile) so a
series keeps its spelling of names between episodes. Identical copies in plugin.video.nova and telescope.
Python 3.8, standard library only.
"""
import io
import json
import os
import re

PAIRS = 15
MAX_GLOSS = 60
_NAME = re.compile(r"\b([A-Z][a-z]{2,}(?:[ '-][A-Z][a-z]+)?)\b")
_HEB_WORD = re.compile(u'[א-ת][א-ת\'"׳-]+')
_COMMON = set('The This That What When Where Why How Who You Your Yes No Not And But Okay Hey Well Come Look Please '
              'Thank Thanks Sorry Wait Stop Let Get Don Can Are Was Were Will Just Now Then There Here Good Oh God '
              'Mom Dad Sir Mr Mrs Ms Miss Dr Doctor Mister Captain Hello Bye Right Come Maybe Really Nothing '
              'Everything Someone Something Nobody Everyone Listen Tell Take Give Go Run Help Fine Sure '
              # 11.13.0: the larger list of web/aictx.js (6.7.1): "Exactly." / "Great!" are not names
              'Exactly Great Hi Damn Seriously Absolutely Definitely Totally Wow Whoa Yeah Yep Nope Cool Nice Perfect Shit '
              'Fuck Jesus Christ Hell Indeed Of Course Again Enough Quiet Hurry Careful Watch Never Always Ready Done Agreed '
              'Correct Wrong True Excuse Goodbye Morning Night Cheers Congratulations Welcome Honey Baby Sweetie Dude Man '
              'Guys Anyway Obviously Probably Actually Literally Basically Honestly Unbelievable Incredible Amazing Awesome '
              'Ok Huh Uh Um Ah Aha Ow Ouch Shh Hmm Gosh Bravo'.split())
# 11.13.0: capitalised words in the middle of a line ("I told Walter that") are names, not sentence starts (web midCaps)
_MID_CAPS = re.compile(u"[a-z,;:'\u2019] ([A-Z][a-z]+)")
_CAST_SPLIT = re.compile(r'[\s/,.()"-]+')
_CAP_WORD = re.compile(r'^[A-Z][a-z]+$')


def _clean(s, n=200):
    return re.sub(r'\s+', ' ', str(s or '')).strip()[:n]


class Context(object):
    def __init__(self, meta=None, gloss_path='', pairs=PAIRS):
        self.meta = dict(meta or {})
        self.pairs = []
        self.limit = pairs
        self.path = gloss_path
        self.gloss = {}
        if gloss_path:
            try:
                with io.open(gloss_path, encoding='utf-8') as f:
                    g = json.load(f)
                if isinstance(g, dict):
                    self.gloss = dict((str(k), str(v)) for k, v in g.items())
            except (IOError, OSError, ValueError):
                self.gloss = {}

    def add(self, src, out):
        """one batch done: remember the pairs; a line that is only a name ("Walter!") translated as one or two
        Hebrew words teaches the spelling of that name (nothing is guessed from longer lines)"""
        # 11.13.0: a one-word line is learned as a name only when it is a cast name or appears capitalised mid-line
        # somewhere (this batch or the recent pairs), as in web/aictx.js; "Exactly." went into the glossary before
        known = self._known()
        for line in list(src or []) + [p[0] for p in self.pairs]:
            known.update(_MID_CAPS.findall(str(line or '')))
        for s, o in zip(src or [], out or []):
            s, o = _clean(s), _clean(o)
            if not s or not o or s == o:
                continue
            self.pairs.append((s, o))
            m = re.match(r"^[-\s]*([A-Z][a-z]+(?: [A-Z][a-z]+)?)[!?.,]*$", s)
            h = _HEB_WORD.findall(o)
            if (m and m.group(1).split(' ')[0] not in _COMMON and all(w in known for w in m.group(1).split(' '))
                    and 1 <= len(h) <= 2 and m.group(1) not in self.gloss):
                self.learn(m.group(1), ' '.join(h))
        del self.pairs[:-self.limit]

    def _known(self):
        # 11.13.0: words of the cast (character and actor names) count as names
        known = getattr(self, 'known', None)
        if known is None:
            known = self.known = set()
        for c in self.meta.get('cast') or []:
            vals = [c.get('character'), c.get('name')] if isinstance(c, dict) else [c]
            for v in vals:
                for w in _CAST_SPLIT.split(str(v or '')):
                    if _CAP_WORD.match(w):
                        known.add(w)
        return known

    def learn(self, name, spelled):
        if len(self.gloss) >= MAX_GLOSS or not name or not spelled:
            return
        self.gloss[_clean(name, 40)] = _clean(spelled, 40)
        self.save()

    def save(self):
        if not self.path:
            return
        try:
            d = os.path.dirname(self.path)
            if d and not os.path.isdir(d):
                os.makedirs(d)
            tmp = self.path + '.tmp'
            with io.open(tmp, 'w', encoding='utf-8') as f:
                f.write(json.dumps(self.gloss, ensure_ascii=False))
            os.replace(tmp, self.path)
        except (IOError, OSError):
            pass

    def block(self):
        """the context part of the user message ('' when there is nothing to say)"""
        m, out = self.meta, []
        t = _clean(m.get('title'), 120)
        if t:
            out.append('Title: %s%s' % (t, ' (%s)' % _clean(m.get('year'), 4) if m.get('year') else ''))
        if m.get('genre'):
            out.append('Genre: %s' % _clean(m.get('genre'), 80))
        if m.get('episode'):
            out.append('Episode: %s' % _clean(m.get('episode'), 80))
        cast = m.get('cast') or []
        if cast:
            parts = []
            for c in cast[:12]:
                if isinstance(c, dict):
                    g = {1: 'woman', 2: 'man', 'f': 'woman', 'm': 'man'}.get(c.get('gender'), '')
                    who = _clean(c.get('character') or c.get('name'), 40)
                    if who:
                        parts.append(who + (' (%s)' % g if g else ''))
                elif c:
                    parts.append(_clean(c, 40))
            if parts:
                out.append('Characters: ' + '; '.join(parts))
        if self.gloss:
            out.append('Names already used: ' + '; '.join('%s = %s' % kv for kv in list(self.gloss.items())[:MAX_GLOSS]))
        if self.pairs:
            out.append('Recent lines (source => translation):')
            out.extend('%s => %s' % p for p in self.pairs[-self.limit:])
        if not out:
            return ''
        return 'CONTEXT - do not translate\n' + '\n'.join(out) + '\nEND OF CONTEXT'


def gloss_file(profile_dir, key):
    """<profile>/ai_gloss/<safe key>.json for a series / title key ('' without a key)"""
    key = re.sub(r'[^A-Za-z0-9_.-]', '_', str(key or ''))[:60]
    return os.path.join(profile_dir, 'ai_gloss', key + '.json') if key and profile_dir else ''
