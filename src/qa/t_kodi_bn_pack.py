# -*- coding: utf-8 -*-
"""kodi_bn_pack: the manifest and the first-start defaults it writes into Kodi 21.3, on short copies of both files."""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'tools'))
import kodi_bn_pack as K  # noqa: E402

FAIL = []


def check(name, ok):
    print('%s %s' % ('ok  ' if ok else 'FAIL', name))
    if not ok:
        FAIL.append(name)


MAN = '<addons>\n  <addon>skin.estuary</addon>\n  <addon optional="true">inputstream.adaptive</addon>\n</addons>\n'
m = K.patch_manifest(MAN, ['skin.bnstream', 'skin.estuary', 'script.module.requests'])
check('manifest adds ours as optional', '<addon optional="true">skin.bnstream</addon>' in m
      and '<addon optional="true">script.module.requests</addon>' in m)
check('manifest keeps what Kodi lists, once', m.count('skin.estuary') == 1)
check('manifest is idempotent', K.patch_manifest(m, ['skin.bnstream']) == m)

SET = ''.join('<setting id="%s" type="string">\n  <level>0</level>\n  <default>%s</default>\n</setting>\n' % (i, v)
              for i, v in (('lookandfeel.skin', 'skin.estuary'), ('locale.language', 'resource.language.en_gb'),
                           ('locale.country', 'USA (12h)'), ('addons.unknownsources', 'false'),
                           ('addons.updatemode', '0'), ('filelists.showparentdiritems', 'true'),
                           ('lookandfeel.font', 'Default')))
d = K.patch_defaults(SET)
for sid, val in K.DEFAULTS:
    check('default %s = %s' % (sid, val), '<setting id="%s" type="string">\n  <level>0</level>\n  <default>%s</default>'
          % (sid, val) in d)
check('other defaults untouched', '<default>Default</default>' in d)
check('defaults are idempotent', K.patch_defaults(d) == d)
try:
    K.patch_defaults('<setting id="lookandfeel.skin"></setting>')
    check('missing default refused', False)
except SystemExit:
    check('missing default refused', True)
check('Kodi-shipped and optional imports are not fetched',
      not K.wanted('xbmc.python') and not K.wanted('inputstream.adaptive')
      and not K.wanted('script.module.pycryptodome') and not K.wanted('plugin.video.nova')
      and K.wanted('script.module.requests'))
IDX = {'script.module.requests': ('2.31.0', 'matrix', [('xbmc.python', False), ('script.module.urllib3', False),
                                                        ('script.module.socks', True)]),
       'script.module.urllib3': ('2.2.3', 'matrix', [('xbmc.python', False)]),
       'resource.language.he_il': ('11.0.80', 'omega', [('kodi.resource', False)])}
check('resolve follows required imports only',
      K.resolve(['resource.language.he_il', 'script.module.requests'], IDX)
      == ['resource.language.he_il', 'script.module.requests', 'script.module.urllib3'])
check('resolve skips what the build already brought',
      K.resolve(['script.module.requests'], IDX, {'script.module.urllib3': '2.2.3'}) == ['script.module.requests'])
check('a compiled add-on is left to Kodi\'s repository',
      K.binary_addon('<extension point="kodi.pvrclient" library_android="libpvr.so"/>')
      and K.binary_addon('<platform>android-armv7</platform>') and not K.binary_addon('<platform>all</platform>')
      and not K.binary_addon('<extension point="xbmc.python.pluginsource" library="default.py"/>'))
check('the regular skin and its wizard stay out of BN Stream',
      {'skin.fentastic', 'plugin.program.novawizard'} <= set(K.BUILD_SKIP))
check('the build\'s Hebrew texts are replaced by a newer official version (a language update reloads the skin)',
      K.newer_official({'resource.language.he_il': '11.0.80', 'script.module.urllib3': '2.2.3', 'skin.bnstream': '1.0',
                        'script.x': '1.0+matrix.1'},
                       {'resource.language.he_il': ('11.0.82', 'omega', []), 'script.module.urllib3': ('2.2.3', 'omega', []),
                        'skin.bnstream': ('9.9', 'omega', []), 'script.x': ('1.0.2', 'omega', [])})
      == ['resource.language.he_il'])
print('KODI_BN_PACK %s (%d failed)' % ('OK' if not FAIL else 'FAILED', len(FAIL)))
sys.exit(1 if FAIL else 0)
