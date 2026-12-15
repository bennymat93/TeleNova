# -*- coding: utf-8 -*-
"""python src/qa/t_trailer_kodi.py - resources/lib/trailer.py pure parts (twin of src/qa/web/t_trailer.js)"""
import os
import sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'plugin.video.nova'))
from resources.lib import trailer as T  # noqa: E402

v = lambda k, t, **o: dict({'site': 'YouTube', 'key': k, 'type': t}, **o)
assert T.pick([v('AAAAAAAAAAA', 'Teaser'), v('BBBBBBBBBBB', 'Trailer')]) == 'BBBBBBBBBBB'
assert T.pick([v('AAAAAAAAAAA', 'Trailer', iso_639_1='en'), v('BBBBBBBBBBB', 'Trailer', iso_639_1='he')], 'he') == 'BBBBBBBBBBB'
assert T.pick([v('AAAAAAAAAAA', 'Trailer'), v('BBBBBBBBBBB', 'Trailer', official=True)]) == 'BBBBBBBBBBB'
assert T.pick([v('bad', 'Trailer'), dict(v('CCCCCCCCCCC', 'Trailer'), site='Vimeo')]) == ''
y = lambda i, t, s, **o: dict({'id': i, 'title': t, 'secs': s}, **o)
assert T.pick_yt([y('AAAAAAAAAAA', 'Dune review', 100), y('BBBBBBBBBBB', 'Dune: Part Two | Official Trailer', 150)], 'Dune: Part Two') == 'BBBBBBBBBBB'
assert T.pick_yt([y('AAAAAAAAAAA', 'Dune trailer', 7200)], 'Dune') == ''
assert T.pick_yt([y('AAAAAAAAAAA', u'שטיסל - טריילר', 90)], u'שטיסל') == 'AAAAAAAAAAA'
assert T.query('Dune', '2021') == 'Dune 2021 trailer' and T.query('Fauda', '2015', 2) == 'Fauda season 2 trailer'
assert T.label('ru') == u'Трейлер' and T.label('xx') == 'Trailer'
print('t_trailer_kodi OK (10 checks)')
