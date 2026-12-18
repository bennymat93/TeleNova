# -*- coding: utf-8 -*-
"""BN Stream (the Kodi-based app, branch kodi-bn): the regular app's first-start settings.

The app ships them in Kodi's own folder (special://xbmc/system/bn_seed, written by src/tools/kodi_bn_pack.py from the
published TeleNova build), laid out like the profile: addon_data/<id>/..., advancedsettings.xml, sources.xml.
- a file the viewer does not have yet is copied in (YouTube's keys, Idan+, subtitles, the network settings ...)
- TeleNova's own settings are set through Kodi once per seed (they include the TMDb read token, without which the
  home rails, title search and the Telegram engine find nothing); later only an empty value is filled again, so a
  repository update of this add-on never leaves the app without its token
Nothing here runs outside BN Stream: a regular Kodi has no bn_seed folder. Python 3.8."""
import hashlib
import os
import re
import shutil

import xbmcvfs

SEED = 'special://xbmc/system/bn_seed'
OWN = 'addon_data/plugin.video.nova/settings.xml'
# never copied: values that belong to one device, or that the app keeps per profile anyway
NEVER = ('.db', '.log')


def seed_dir():
    p = xbmcvfs.translatePath(SEED)
    return p if os.path.isdir(p) else ''


def own_values(text):
    """{id: value} of a settings.xml (Kodi's version-2 layout); empty values left out"""
    out = {}
    for m in re.finditer(r'<setting id="([^"]+)"[^>]*?(?:/>|>([^<]*)</setting>)', text):
        val = (m.group(2) or '').replace('&amp;', '&').replace('&lt;', '<').replace('&gt;', '>').replace('&quot;', '"')
        if val:
            out[m.group(1)] = val
    return out


def apply(addon, log=None):
    """put the seed in place; returns how many files and settings changed"""
    d = seed_dir()
    if not d:
        return 0
    profile = xbmcvfs.translatePath('special://profile/')
    n = 0
    for dp, _dn, fn in os.walk(d):
        for f in fn:
            src = os.path.join(dp, f)
            rel = os.path.relpath(src, d).replace(os.sep, '/')
            if rel == OWN or rel.endswith(NEVER):
                continue
            dst = os.path.join(profile, *rel.split('/'))
            if os.path.exists(dst):
                continue
            try:
                os.makedirs(os.path.dirname(dst), exist_ok=True)
                shutil.copyfile(src, dst)
                n += 1
            except OSError as e:
                if log:
                    log('bn seed %s: %s' % (rel, e))
    own = os.path.join(d, *OWN.split('/'))
    if os.path.isfile(own):
        with open(own, encoding='utf-8') as f:
            text = f.read()
        tag = hashlib.sha1(text.encode('utf-8')).hexdigest()[:12]
        first = addon.getSetting('bn_seed') != tag
        for key, val in own_values(text).items():
            try:
                if first or not addon.getSetting(key):
                    if addon.getSetting(key) != val:
                        addon.setSetting(key, val)
                        n += 1
            except Exception:
                pass                    # a setting this version no longer has
        if first:
            addon.setSetting('bn_seed', tag)
    if log and n:
        log('bn seed: %d files / settings from the regular app' % n)     # names and values stay out of the log
    return n


def restore_skin(addon, log=None):
    """BN Stream that the TeleNova wizard switched to the regular app's skin (Dec 18): back to the BN skin, once"""
    import json
    import xbmc
    if not seed_dir() or addon.getSetting('bn_skin_back') == '1':
        return False
    addon.setSetting('bn_skin_back', '1')
    r = json.loads(xbmc.executeJSONRPC(json.dumps({'jsonrpc': '2.0', 'id': 1, 'method': 'Settings.GetSettingValue',
                                                   'params': {'setting': 'lookandfeel.skin'}})))
    if (r.get('result') or {}).get('value') != 'skin.fentastic':
        return False
    xbmc.executeJSONRPC(json.dumps({'jsonrpc': '2.0', 'id': 1, 'method': 'Settings.SetSettingValue',
                                    'params': {'setting': 'lookandfeel.skin', 'value': 'skin.bnstream'}}))
    if log:
        log('bn: back to the BN Stream skin')
    return True


# 18/12: a new version of the language add-on that Kodi shows makes Kodi reload the skin (LanguageResource
# OnPostInstall -> SetLanguage -> ReloadSkin), and a skin reload while a BN window (python) is open ended the app with a
# SIGSEGV in the Android test, right after "Unloaded skin". BN Stream carries the newest Hebrew texts at each release,
# so Kodi does not update them by itself in between (Kodi's "auto-update" switch of that add-on, off).
HOLD = ('resource.language.he_il',)


def hold_rules(db_path, ids=HOLD):
    """update_rules: rule 1 (no automatic update) for each id that has no rule; the ids added"""
    import sqlite3
    c = sqlite3.connect(db_path, timeout=15, isolation_level=None)
    try:
        if not c.execute("SELECT 1 FROM sqlite_master WHERE name='update_rules'").fetchone():
            return []
        c.execute('BEGIN IMMEDIATE')
        have = set(r[0] for r in c.execute('SELECT addonID FROM update_rules'))
        add = [i for i in ids if i not in have]
        for i in add:
            c.execute('INSERT INTO update_rules (addonID, updateRule) VALUES (?, 1)', (i,))
        c.execute('COMMIT')
        return add
    finally:
        c.close()


def hold_language(log=None):
    """BN Stream only: the Hebrew texts of Kodi are not updated behind an open BN window (see HOLD)"""
    import glob
    import xbmcvfs
    if not seed_dir():
        return []
    dbs = sorted(glob.glob(os.path.join(xbmcvfs.translatePath('special://database'), 'Addons*.db')),
                 key=lambda p: int(re.sub(r'\D', '', os.path.basename(p)) or 0))
    if not dbs:
        return []
    add = hold_rules(dbs[-1])
    if add and log:
        log('bn: no automatic update for %s (an update reloads the skin under the BN windows)' % ', '.join(add))
    return add
