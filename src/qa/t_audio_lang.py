# -*- coding: utf-8 -*-
"""The sound language a link's name states (parser.audio_names); same cases as src/qa/web/t_audio_lang.js."""
import io
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', 'plugin.video.telescope', 'resources'))
from lib import parser  # noqa: E402

bad = 0
for text, want in json.load(io.open(os.path.join(HERE, 'audio_lang.json'), encoding='utf-8')):
    got = parser.audio_names(text)
    if got != want:
        bad += 1
        print('BAD', ascii(text), got, want)
B = parser.audio_bonus
assert B(['en']) > B(['he']) > B(['ru']) > B(['multi']) > B([]) > B(['it'])
assert parser.audio_of({'file': 'A.2020.1080p.ITA', 'media': {'audio': ['ru', 'en']}}) == (['en', 'ru'], True)
assert parser.audio_of({'file': 'A.2020.1080p.ITA'}) == (['it'], False)
print('t_audio_lang', 'FAILED' if bad else 'ok')
sys.exit(1 if bad else 0)
