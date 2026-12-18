# -*- coding: utf-8 -*-
"""BN Stream's first-start seed helpers (bnseed.py), 18/12: Kodi's Hebrew texts get the "no automatic update" rule in
the add-on database (a new language version makes Kodi reload the skin under an open BN window, and the app ended in
the Android test). The rule is added once, kept when present, and a database without the table is left alone.
Run: python src/qa/t_bnseed.py"""
import os
import sqlite3
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import tn_fakekodi  # noqa: E402
tn_fakekodi.install()
LIB = os.path.normpath(os.path.join(HERE, '..', 'plugin.video.nova', 'resources', 'lib'))
sys.path.insert(0, LIB)
import bnseed  # noqa: E402

fails = []


def check(name, got, want):
    if got != want:
        fails.append('%s: got %r want %r' % (name, got, want))


d = tempfile.mkdtemp()
db = os.path.join(d, 'Addons33.db')
c = sqlite3.connect(db)
c.execute('CREATE TABLE update_rules (id INTEGER PRIMARY KEY, addonID TEXT, updateRule INTEGER)')
c.execute("INSERT INTO update_rules (addonID, updateRule) VALUES ('plugin.video.mine', 1)")
c.commit()
c.close()
check('rule added', bnseed.hold_rules(db), ['resource.language.he_il'])
check('added once', bnseed.hold_rules(db), [])
rows = sorted(sqlite3.connect(db).execute('SELECT addonID, updateRule FROM update_rules').fetchall())
check('rules', rows, [('plugin.video.mine', 1), ('resource.language.he_il', 1)])
empty = os.path.join(d, 'Addons34.db')
sqlite3.connect(empty).close()
check('no table: nothing', bnseed.hold_rules(empty), [])
if fails:
    print('\n'.join('FAIL ' + f for f in fails))
    sys.exit(1)
print('BNSEED OK')
