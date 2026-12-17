# -*- coding: utf-8 -*-
"""v8 (4יא): colour themes of the BN skin (skin.fentastic), the Kodi twin of the web theme picker (window.TNTheme).

Pure Python (no Kodi modules at import): the theme ids are the web ids (html[data-theme-pack="<id>"]), every theme
is a Kodi colour file `colors/bn_<id>.xml` in the skin (written by install(), idempotent) and is switched by the
Kodi setting lookandfeel.skincolors (apply_rpc()). "classic" is today's look, the existing `bn_gold.xml`, kept
byte-for-byte. "nova-night" (the v8 design) is the default; existing users are moved to it once (migrate()) and
can switch back. The fentastic colour names are overridden; the bn_* names are the v8 tokens (SKIN-MAPPING.md)."""
import json
import os

DEFAULT = 'nova-night'
CLASSIC = 'classic'

# fentastic name -> v8 token, so every theme only lists its tokens once
_MAP = (('primary_background', 'bg'), ('secondary_background', 's2a'), ('primary_content_panel_bg', 's2'),
        ('dialog_tint', 'tint'), ('dialog_bg', 'bg'), ('dialog_bg2', 's3'), ('focused_text', 'ftext'),
        ('unfocused_text', 't2'), ('accent_color', 'accent'), ('selected', 'accent'), ('background', 'bg'),
        ('button_focus', 'accent'), ('button_focus2', 'accent2'), ('white', 'white'), ('grey', 't3'))

# tokens: bg s2 s3 t1 t2 t3 accent accent_hi indigo ok warn err (ARGB). Light themes use dark text (AA on bg).
THEMES = (
    ('nova-night', {'he': 'לילה נובה', 'en': 'Nova Night', 'ru': 'Ночь Нова'}, False,
     dict(bg='FF0A0B14', s2='FF181B2B', s3='FF222639', t1='FFF3F4FA', t2='FFB9BDD0', t3='FF868BA3',
          accent='FFF2B84B', accent_hi='FFFFD98A', indigo='FF5B54D6', ok='FF3CCB8F', warn='FFF5A524', err='FFFF5D6C')),
    ('classic', {'he': 'קלאסי', 'en': 'Classic', 'ru': 'Классика'}, False, None),
    ('aurora-glass', {'he': 'זכוכית זוהרת', 'en': 'Aurora Glass', 'ru': 'Стекло авроры'}, False,
     dict(bg='FF0E1424', s2='FF1B2540', s3='FF27335A', t1='FFF4F7FF', t2='FFC3CCE6', t3='FF8E9AC0',
          accent='FF7FE3D4', accent_hi='FFB8F5EC', indigo='FFA184FF', ok='FF45D19A', warn='FFF5B53A', err='FFFF6B7D')),
    ('neon-noir', {'he': 'ניאון לילי', 'en': 'Neon Noir', 'ru': 'Неон нуар'}, False,
     dict(bg='FF050507', s2='FF111116', s3='FF1C1C24', t1='FFF5F5F7', t2='FFBDBDC8', t3='FF8A8A99',
          accent='FFFF3EA5', accent_hi='FFFF8CCB', indigo='FF27D3FF', ok='FF3CE39A', warn='FFFFC23E', err='FFFF5466')),
    ('cinema-velvet', {'he': 'קטיפת קולנוע', 'en': 'Cinema Velvet', 'ru': 'Бархат кино'}, False,
     dict(bg='FF140809', s2='FF2A1215', s3='FF3A1B1F', t1='FFFBF1E6', t2='FFDCC6B4', t3='FFA88E7C',
          accent='FFE3B464', accent_hi='FFF5D79C', indigo='FFB0485A', ok='FF5BC28C', warn='FFF0A93A', err='FFFF6A6A')),
    ('frost-light', {'he': 'כפור בהיר', 'en': 'Frost Light', 'ru': 'Иней'}, True,
     dict(bg='FFF3F6FA', s2='FFFFFFFF', s3='FFE4EAF2', t1='FF141A26', t2='FF3C4659', t3='FF5E6880',
          accent='FF1F63D6', accent_hi='FF4C86EA', indigo='FF5B54D6', ok='FF16834F', warn='FFA65F00', err='FFC62839')),
    ('tile-grid', {'he': 'רשת אריחים', 'en': 'Tile Grid', 'ru': 'Плитки'}, False,
     dict(bg='FF101418', s2='FF1E252C', s3='FF2B343E', t1='FFFFFFFF', t2='FFCDD5DD', t3='FF96A1AD',
          accent='FF2DB34A', accent_hi='FF6FD487', indigo='FF2D7FF9', ok='FF2DB34A', warn='FFF2A516', err='FFE8464F')),
    ('ocean-depth', {'he': 'עומק האוקיינוס', 'en': 'Ocean Depth', 'ru': 'Глубина океана'}, False,
     dict(bg='FF04131A', s2='FF0B2530', s3='FF123543', t1='FFEFFAFC', t2='FFB6D6DE', t3='FF7FA6B1',
          accent='FF2FD3C9', accent_hi='FF8BEDE6', indigo='FF3E7BFA', ok='FF41D39A', warn='FFF4B13E', err='FFFF6878')),
)

CLASSIC_XML = ('<?xml version="1.0" encoding="UTF-8"?>\n'
               "<!-- BN Stream default colours: FENtastic's own backgrounds, the blue accent replaced by BN gold "
               '(as the BN player) -->\n<colors>\n'
               '\t<color name="accent_color">FFE8BE5A</color>\n\t<color name="selected">FFE8BE5A</color>\n'
               '\t<color name="button_focus">FFE8BE5A</color>\n\t<color name="button_focus2">99E8BE5A</color>\n'
               '</colors>\n')


def ids():
    return [t[0] for t in THEMES]


def norm(tid):
    """an unknown / empty id -> the default (a theme added on the web later never breaks Kodi)"""
    tid = (tid or '').strip().lower()
    return tid if tid in ids() else DEFAULT


def label(tid, lang='he'):
    for t in THEMES:
        if t[0] == tid:
            return t[1].get(lang) or t[1]['en']
    return tid


def skin_colors_name(tid):
    """the value of lookandfeel.skincolors for a theme"""
    tid = norm(tid)
    return 'bn_gold' if tid == CLASSIC else 'bn_' + tid.replace('-', '_')


def _lum(argb):
    def ch(h):
        c = int(h, 16) / 255.0
        return c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4
    h = argb[-6:]
    return 0.2126 * ch(h[0:2]) + 0.7152 * ch(h[2:4]) + 0.0722 * ch(h[4:6])


def contrast(a, b):
    la, lb = _lum(a), _lum(b)
    return (max(la, lb) + 0.05) / (min(la, lb) + 0.05)


def on_accent(tok):
    """the text colour drawn on the accent focus texture: the most legible of white, t1, bg, near-black (WCAG AA:
    Nova Night gold and Tile Grid green need dark text; white on them was 1.8:1 / 2.6:1)"""
    acc = tok['accent']
    cands = ('FFFFFFFF', tok['t1'], tok['bg'], 'FF101010')
    return max(cands, key=lambda c: contrast(c, acc))


def colors_xml(tid):
    tid = norm(tid)
    if tid == CLASSIC:
        return CLASSIC_XML
    light, tok = [(t[2], t[3]) for t in THEMES if t[0] == tid][0]
    tok = dict(tok)
    tok['s2a'] = ('CC' if not light else 'E6') + tok['s2'][2:]
    tok['tint'] = 'E6' + tok['bg'][2:]
    tok['accent2'] = '99' + tok['accent'][2:]
    # light themes: fentastic 'white' is also drawn over video / images (volume icon, notifications) and focused
    # text sits on the accent focus texture, so both stay white there (white on the light accents >= 4.5:1)
    tok['white'] = 'FFFFFFFF' if light else tok['t1']
    tok['ftext'] = on_accent(tok)
    out = ['<?xml version="1.0" encoding="UTF-8"?>',
           '<!-- BN v8 theme "%s" (written by plugin.video.nova bnthemes.py - do not edit) -->' % tid, '<colors>']
    for name, key in _MAP:
        out.append('\t<color name="%s">%s</color>' % (name, tok[key]))
    for key in ('bg', 's2', 's3', 't1', 't2', 't3', 'accent', 'accent_hi', 'indigo', 'ok', 'warn', 'err'):
        out.append('\t<color name="bn_%s">%s</color>' % (key, tok[key]))
    out.append('\t<color name="bn_gold">%s</color>' % tok['accent'])          # SKIN-MAPPING names
    out.append('\t<color name="bn_gold_hi">%s</color>' % tok['accent_hi'])
    out.append('\t<color name="bn_light">%s</color>' % ('FFFFFFFF' if light else '00000000'))
    out.append('</colors>')
    return '\n'.join(out) + '\n'


def install(skin_dir):
    """writes every theme's colour file into <skin>/colors; returns how many files changed (0 = up to date)"""
    cdir = os.path.join(skin_dir, 'colors')
    if not os.path.isdir(cdir):
        return 0
    n = 0
    for tid in ids():
        p = os.path.join(cdir, skin_colors_name(tid) + '.xml')
        body = colors_xml(tid)
        if tid == CLASSIC and os.path.exists(p):
            continue                    # classic = today's file, never rewritten
        try:
            old = open(p, encoding='utf-8', newline='').read()
        except (IOError, OSError):
            old = None
        if old != body:
            with open(p, 'w', encoding='utf-8', newline='') as f:
                f.write(body)
            n += 1
    return n


def rpc_set(tid):
    """the JSON-RPC request that switches Kodi to the theme's colours"""
    return json.dumps({'jsonrpc': '2.0', 'id': 1, 'method': 'Settings.SetSettingValue',
                       'params': {'setting': 'lookandfeel.skincolors', 'value': skin_colors_name(tid)}})


def builtins(tid, reduce_motion=False):
    """Skin.* builtins that mirror the choice into skin settings (the skin XML reads bn_theme / bn_reduce_motion)"""
    tid = norm(tid)
    out = ['Skin.SetString(bn_theme,%s)' % tid]
    out.append('Skin.SetBool(bn_reduce_motion)' if reduce_motion else 'Skin.Reset(bn_reduce_motion)')
    out.append('Skin.SetBool(bn_light)' if [t for t in THEMES if t[0] == tid and t[2]] else 'Skin.Reset(bn_light)')
    return out


def migrate(get, put):
    """once per device: everyone is moved to nova-night (they can switch back). get/put = add-on setting access.
    Returns the theme id to apply now."""
    if get('theme_v8_done') != '1':
        put('theme', DEFAULT)
        put('theme_v8_done', '1')
        return DEFAULT
    return norm(get('theme'))


def _bn_skin():
    try:
        import xbmc
        return xbmc.getSkinDir() == 'skin.bnstream'
    except Exception:
        return False


def apply(tid, executebuiltin, executeJSONRPC, reduce_motion=False):
    """switch Kodi now (colour file + skin strings); errors never raise"""
    tid = norm(tid)
    if _bn_skin():          # the BN Stream app's own skin has one look (Kav, its defaults.xml): no theme colour file
        return tid
    try:
        executeJSONRPC(rpc_set(tid))
    except Exception:
        pass
    for b in builtins(tid, reduce_motion):
        try:
            executebuiltin(b)
        except Exception:
            pass
    return tid
