# -*- coding: utf-8 -*-
"""V10 FORMS: the Kodi side. python src/qa/v10/forms/t_forms.py"""
import io, json, os, sys
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', '..', '..', 'plugin.video.telescope', 'resources'))
from lib import parser as P, matcher as M  # noqa: E402

bad = []


def ok(c, what):
    if not c:
        bad.append(what)
        print('FAIL %s' % ascii(what))


def load(name):
    with io.open(os.path.join(HERE, name), encoding='utf-8') as f:
        return json.load(f)


D = load('names.json')
for c in D['cases']:
    cd = {'file': c['file'], 'caption': c.get('caption') or '', 'chat_title': c.get('chat') or '', 'mime': 'video/mp4',
          'size': 9e8, 'duration': c.get('dur') or 0, 'is_video_attr': True}
    cd['parsed'] = P.parse(cd['file'], cd['caption'], cd['chat_title'])
    cd['ext'] = cd['parsed']['ext']
    r = M.evaluate(cd, D['targets'][c['t']], True)
    ok(r[0] == c['want'], (c['t'], c['file'], r))
print('forms (Kodi): %s' % ('FAILED %d' % len(bad) if bad else 'OK'))
sys.exit(1 if bad else 0)
