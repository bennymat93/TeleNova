# -*- coding: utf-8 -*-
"""V10 FORMS: src/shared/tgforms.json is the one data file of the Telegram form extractor. This writes its two copies:
  web/tgforms.js (between /*DATA*/ and /*END*/)      src/plugin.video.telescope/resources/lib/tgforms.json
python src/tools/tgforms_build.py           write both
python src/tools/tgforms_build.py --check   exit 1 when a copy differs from the source (used by the tests)
"""
import io
import json
import os
import sys

ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))
SRC = os.path.join(ROOT, 'src', 'shared', 'tgforms.json')
WEB = os.path.join(ROOT, 'web', 'tgforms.js')
KODI = os.path.join(ROOT, 'src', 'plugin.video.telescope', 'resources', 'lib', 'tgforms.json')


def read(path):
    if not os.path.exists(path):
        return ''
    with io.open(path, encoding='utf-8') as f:
        return f.read()


def outputs():
    spec = json.loads(read(SRC))
    spec.pop('about', None)
    body = json.dumps(spec, sort_keys=True, ensure_ascii=False, separators=(',', ':'))
    js = read(WEB)
    a, b = js.index('/*DATA*/') + 8, js.index('/*END*/')
    return {WEB: js[:a] + body + js[b:], KODI: body + '\n'}


def main():
    bad = 0
    for path, text in outputs().items():
        if read(path) == text:
            continue
        bad += 1
        if '--check' not in sys.argv:
            with io.open(path, 'w', encoding='utf-8', newline='\n') as f:
                f.write(text)
            print('wrote %s' % os.path.relpath(path, ROOT))
    if '--check' in sys.argv:
        print('tgforms copies: %s' % ('STALE' if bad else 'OK'))
        return 1 if bad else 0
    return 0


if __name__ == '__main__':
    sys.exit(main())
