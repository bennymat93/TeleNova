# -*- coding: utf-8 -*-
"""NovaTV Wizard: download, verify and install the NovaTV build."""
import errno
import glob
import hashlib
import json
import os
import re
import shutil
import socket
import sqlite3
import struct
import sys
import time
import urllib.error
import urllib.request
import zipfile
import zlib

import xbmc
import xbmcaddon
import xbmcgui
import xbmcvfs

BUILD_INFO = 'https://bennymat93.github.io/TeleNova/build.json'
ADDON = xbmcaddon.Addon()
HOME = xbmcvfs.translatePath('special://home/')
TEMP = xbmcvfs.translatePath('special://temp/')
# 0.2.1: add-ons that an update never removes even when the build zip does not carry them (installed from the
# NovaTV repository after the build was made, e.g. the Telegram engine and its downloaded Python modules)
KEEP_ADDONS = {'plugin.video.telescope', 'plugin.video.telemedia', 'repository.nova', 'repository.telenova', 'plugin.video.nova'}
# V10: an update never touches what exists under userdata (settings, accounts, key maps, databases); only these
# two files, which describe the build itself, are always replaced
BUILD_FILES = {'userdata/novatv_addons.txt', 'userdata/novatv_build.txt'}
GUI = 'userdata/guisettings.xml'
DB = 'userdata/Database/'
# BN Stream (the Kodi-based app) carries its own skin in Kodi's folder: there the build keeps it (Benny, Dec 18 -
# the wizard switched BN Stream to the regular app's skin) and leaves out the regular skin and its helper
BN_APP = os.path.isfile(os.path.join(xbmcvfs.translatePath('special://xbmc/'), 'addons', 'skin.bnstream', 'addon.xml'))
BN_SKIP = ('skin.fentastic', 'script.fentastic.helper') if BN_APP else ()
KODI_MAX = 22                # newest Kodi major the build is meant for (build.json "kodi_max" overrides it)
LANG = (xbmc.getLanguage(xbmc.ISO_639_1) or 'en')
TXT = {
    'title': {'he': 'אשף BN Stream', 'ru': 'Мастер BN Stream', 'en': 'BN Stream Wizard'},
    'fresh': {'he': 'התקנה נקייה (מוחק תוספים, חשבונות והגדרות)', 'ru': 'Чистая установка (удалить дополнения, аккаунты и настройки)',
              'en': 'Fresh install (removes add-ons, accounts and settings)'},
    'update': {'he': 'עדכון (שומר חשבונות, היסטוריה ומועדפים)', 'ru': 'Обновление (сохранить аккаунты, историю, избранное)',
               'en': 'Update (keep accounts, history and favourites)'},
    'dl': {'he': 'מוריד...', 'ru': 'Загрузка...', 'en': 'Downloading...'},
    'ex': {'he': 'מתקין...', 'ru': 'Установка...', 'en': 'Installing...'},
    'bad': {'he': 'הקובץ פגום – נסה שוב.', 'ru': 'Файл повреждён - попробуйте ещё раз.', 'en': 'Download is corrupt - please try again.'},
    'done': {'he': 'ההתקנה הושלמה. Kodi ייסגר כעת – פתח אותו שוב.', 'ru': 'Готово. Kodi закроется - откройте его снова.',
             'en': 'Installed. Kodi will now close - please open it again.'},
    'net': {'he': 'אין חיבור לשרת הבילד. בדוק אינטרנט.', 'ru': 'Нет связи с сервером сборки. Проверьте интернет.',
            'en': 'Cannot reach the build server. Check your internet connection.'},
    'space': {'he': 'אין מספיק מקום פנוי: צריך %d MB, יש %d MB. לא שונה דבר.',
              'ru': 'Недостаточно места: нужно %d МБ, свободно %d МБ. Ничего не изменено.',
              'en': 'Not enough free space: %d MB needed, %d MB free. Nothing was changed.'},
    'failed': {'he': 'ההתקנה לא הושלמה, והקבצים הקודמים הוחזרו. הפעל מחדש את Kodi ונסה שוב.',
               'ru': 'Установка не завершена, прежние файлы возвращены. Перезапустите Kodi и попробуйте снова.',
               'en': 'The installation was not completed and the previous files were put back. Restart Kodi and try again.'},
    'broken': {'he': 'ההתקנה לא הושלמה, וחלק מהקבצים הקודמים לא הוחזרו. העותקים נשמרו בתיקייה nova_back. הפעל מחדש את Kodi והרץ את האשף שוב.',
               'ru': 'Установка не завершена, часть прежних файлов вернуть не удалось. Копии сохранены в папке nova_back. Перезапустите Kodi и запустите мастер снова.',
               'en': 'The installation was not completed and some previous files could not be put back. Their copies are in the folder nova_back. Restart Kodi and run the wizard again.'},
    'nodb': {'he': 'הקבצים הותקנו, אבל לא ניתן היה להפעיל את התוספים. ערכת העיצוב לא הוחלפה. הפעל מחדש את Kodi והרץ את האשף שוב.',
             'ru': 'Файлы установлены, но включить дополнения не удалось. Оболочка не изменена. Перезапустите Kodi и запустите мастер снова.',
             'en': 'The files are installed, but the add-ons could not be switched on. The skin was not changed. Restart Kodi and run the wizard again.'},
    'again': {'he': 'הקבצים הותקנו, אבל ההתקנה לא הסתיימה. הפעל מחדש את Kodi והרץ את האשף שוב.',
              'ru': 'Файлы установлены, но установка не завершена. Перезапустите Kodi и запустите мастер снова.',
              'en': 'The files are installed, but the installation did not finish. Restart Kodi and run the wizard again.'},
    'old': {'he': 'הבילד המלא מיועד ל-Kodi %d עד %d, וכאן פועל Kodi %d. לא שונה דבר.',
            'ru': 'Полная сборка рассчитана на Kodi от %d до %d, здесь Kodi %d. Ничего не изменено.',
            'en': 'The full build is for Kodi %d to %d; this is Kodi %d. Nothing was changed.'},
    'only': {'he': 'להתקין רק את התוסף TeleNova, בלי לשנות את Kodi?', 'ru': 'Установить только дополнение TeleNova, не меняя Kodi?',
             'en': 'Install only the TeleNova add-on and leave Kodi as it is?'},
    'upgrade': {'he': 'התקן Kodi 21 מ-kodi.tv, או השתמש ב-BN Stream בדפדפן.', 'ru': 'Установите Kodi 21 с kodi.tv или откройте BN Stream в браузере.',
                'en': 'Install Kodi 21 from kodi.tv, or use BN Stream in a browser.'},
}


def t(k):
    return TXT[k].get(LANG, TXT[k]['en'])


def platform():
    # the Store / Xbox build answers true to Windows as well, but needs 'windowsstore' binaries: ask for it first
    for name, cond in (('windowsstore', 'System.Platform.UWP'), ('android', 'System.Platform.Android'),
                       ('windows', 'System.Platform.Windows'), ('tvos', 'System.Platform.TVOS'),
                       ('ios', 'System.Platform.IOS'), ('osx', 'System.Platform.OSX'), ('linux', 'System.Platform.Linux')):
        if xbmc.getCondVisibility(cond):
            return name
    return ''


def kodi_major():
    m = re.match(r'\s*(\d+)', xbmc.getInfoLabel('System.BuildVersion') or '')
    return int(m.group(1)) if m else 0


def process_tag(plat):
    """the exact <platform> value that fits this Kodi process ('' = take binaries from Kodi's own repository)"""
    if plat != 'windows' or 'arm' in sys.version.lower():
        return ''
    return 'windows-x86_64' if struct.calcsize('P') == 8 else 'windows-i686'


def _platform_tag(xml):
    m = re.search(r'<platform>([^<]+)</platform>', xml)
    return m.group(1).strip() if m else ''


def foreign_binaries(z, plat, major):
    """binary add-ons of the build that must not be installed here: another platform, CPU or Kodi version, or the
    device already has its own copy (TeleNova installs a missing one from the Kodi repository at the next start)"""
    out = set()
    for n in z.namelist():
        parts = n.split('/')
        if len(parts) == 3 and parts[0] == 'addons' and parts[2] == 'addon.xml':
            xml = z.read(n).decode('utf-8', 'replace')
            tag = _platform_tag(xml)
            if not tag or tag == 'all':
                continue
            ver = re.search(r'<addon\b[^>]*?\sversion="(\d+)', xml)
            if tag != process_tag(plat) or not ver or int(ver.group(1)) != major or \
                    os.path.isdir(os.path.join(HOME, 'addons', parts[1])):
                out.add(parts[1])
    return out


def foreign_installed(base, plat):
    """the device's own binary add-ons (built for this platform) are kept: the build has no replacement for them"""
    out = set()
    if not base.endswith('addons'):
        return out
    for name in os.listdir(base):
        tag = _platform_tag(addon_xml(base, name))
        if tag and tag != 'all' and plat and any(x.startswith(plat) for x in tag.split()):
            out.add(name)
    return out


def addon_xml(base, name):
    try:
        with open(os.path.join(base, name, 'addon.xml'), encoding='utf-8', errors='replace') as f:
            return f.read()
    except OSError:
        return ''


def log(text):
    xbmc.log('[NovaWizard] ' + text, xbmc.LOGWARNING)


def path_of(n):
    return os.path.join(HOME, *n.split('/'))


def same_file(path, info):
    """the file on the disk already has exactly the content of this zip entry"""
    try:
        if os.path.getsize(path) != info.file_size:
            return False
        crc = 0
        with open(path, 'rb') as f:
            for chunk in iter(lambda: f.read(1024 * 1024), b''):
                crc = zlib.crc32(chunk, crc)
        return crc & 0xffffffff == info.CRC
    except OSError:
        return False


def replace_file(src, dst):
    """os.replace; a file Kodi holds open on Windows (skin textures) cannot be renamed but can be rewritten"""
    for attempt in range(3):
        try:
            os.replace(src, dst)
            return
        except OSError:
            try:
                shutil.copyfile(src, dst)
                return
            except OSError:
                if attempt == 2:
                    raise
                time.sleep(0.5)


def swap_in(names, stage, back):
    """the staged files take the place of the old ones; if one fails everything already swapped is put back.
    -> (error or None, True when every previous file is back)"""
    done = []
    for n in names:
        dst, old = path_of(n), os.path.join(back, *n.split('/'))
        try:
            os.makedirs(os.path.dirname(dst), exist_ok=True)
            had = os.path.exists(dst)
            if had:
                os.makedirs(os.path.dirname(old), exist_ok=True)
                try:
                    os.replace(dst, old)         # moved aside: needs no space
                except OSError:
                    shutil.copyfile(dst, old)    # Kodi holds it open (skin textures on Windows)
            done.append((dst, old, had))
            replace_file(os.path.join(stage, *n.split('/')), dst)
        except OSError as e:
            log('install %s: %s' % (n, e))
            clean = True
            for dst2, old2, had2 in reversed(done):
                try:
                    if had2:
                        replace_file(old2, dst2)
                    elif os.path.exists(dst2):
                        os.remove(dst2)
                except OSError as e2:
                    clean = False
                    log('put back %s: %s' % (dst2, e2))
            return e, clean
    return None, True


def version_key(v):
    """Kodi's own order of versions: 7.4.10 > 7.4.4, 1.0.0+matrix.1 > 1.0.0, 1.0.0~beta1 < 1.0.0"""
    rank = lambda c: -1 if c == '~' else ord(c) if c.isalpha() else ord(c) + 256
    return [(tuple(rank(c) for c in a) + (0,), int(b or 0)) for a, b in re.findall(r'([^0-9]*)([0-9]*)', v.strip().lower())
            if a or b] + [((0,), 0)]


def addon_version(xml):
    m = re.search(r'<addon\b[^>]*?\sversion=["\']([^"\']+)', xml)
    return m.group(1) if m else ''


def newer_installed(z):
    """add-ons whose installed version is newer than the build's: an update leaves them alone"""
    out = set()
    for n in z.namelist():
        parts = n.split('/')
        if len(parts) == 3 and parts[0] == 'addons' and parts[2] == 'addon.xml':
            have, ship = addon_version(addon_xml(os.path.join(HOME, 'addons'), parts[1])), addon_version(z.read(n).decode('utf-8', 'replace'))
            if have and ship and version_key(have) > version_key(ship):
                out.add(parts[1])
    return out


def enable_addons(z, names, ids, force, ours):
    """switch the build's add-ons on in Kodi's own database with one small transaction - the database file itself is
    never replaced, so the rows of the viewer's other add-ons stay. force: also the rows that exist already."""
    dbs = sorted(glob.glob(os.path.join(HOME, 'userdata', 'Database', 'Addons*.db')),
                 key=lambda p: int(re.sub(r'\D', '', os.path.basename(p)) or 0))
    if not dbs:
        return False
    origin, enabled = {}, {}
    try:                # where each add-on comes from (needed for its updates): read from the build's database
        tmp = os.path.join(TEMP, 'nova_addons.db')
        shipped = [n for n in names if n.startswith(DB + 'Addons') and n.endswith('.db')]
        if shipped:
            with open(tmp, 'wb') as f:
                f.write(z.read(shipped[-1]))
            c = sqlite3.connect(tmp)
            try:
                for aid, on, org in c.execute('SELECT addonID, enabled, origin FROM installed'):
                    origin[aid], enabled[aid] = org or '', int(on or 0)
            finally:
                c.close()
                os.remove(tmp)
    except Exception as e:
        log('origins: %s' % e)
    origin['repository.telenova'] = 'repository.telenova'       # empty = Kodi never updates it
    try:
        c = sqlite3.connect(dbs[-1], timeout=15, isolation_level=None)
        try:
            c.execute('BEGIN IMMEDIATE')
            have = {r[0] for r in c.execute('SELECT addonID FROM installed')}
            for aid in sorted(ids):
                on = enabled.get(aid, 1)
                if aid not in have:
                    c.execute("INSERT INTO installed (addonID, enabled, installDate, origin) VALUES (?, ?, datetime('now'), ?)",
                              (aid, on, origin.get(aid, '')))
                elif force and on:
                    c.execute('UPDATE installed SET enabled=1, disabledReason=0 WHERE addonID=?', (aid,))
            c.execute("UPDATE installed SET origin='repository.telenova' WHERE addonID='repository.telenova' AND origin=''")
            if ours and c.execute("SELECT 1 FROM sqlite_master WHERE name='update_rules'").fetchone():
                # builds before V10 blocked the updates of Kodi's Hebrew texts
                c.execute("DELETE FROM update_rules WHERE addonID='resource.language.he_il'")
            c.execute('COMMIT')
        finally:
            c.close()
        return True
    except Exception as e:
        log('add-on database: %s' % e)
        return False


def set_skin(text, skin='skin.fentastic'):
    """guisettings.xml of the viewer with our skin and nothing else changed"""
    line = '<setting id="lookandfeel.skin">%s</setting>' % skin
    out, n = re.subn(r'<setting id="lookandfeel\.skin"[^>]*?(?:/>|>[^<]*</setting>)', line, text, count=1)
    return out if n else text.replace('</settings>', '    %s\n</settings>' % line, 1)


def read_list(path):
    try:
        with open(path, encoding='utf-8-sig') as f:
            return {x.strip() for x in f if x.strip()}
    except OSError:
        return set()


def dropped_addons(base, before, now, plat):
    """update: only add-ons an older TeleNova build brought and this one no longer has, and that nothing else needs"""
    gone = before - now - KEEP_ADDONS - foreign_installed(base, plat)
    gone = {a for a in gone if os.path.isdir(os.path.join(base, a))}
    while True:
        used = set()
        for name in os.listdir(base):
            if name not in gone:
                used |= set(re.findall(r'<import\b[^>]*?\baddon="([^"]+)"', addon_xml(base, name)))
        if not gone & used:
            return gone
        gone -= used


def drop_old_keep(data_dir):
    """wizards before V10 left a second copy of the accounts in temp/nova_keep: removed once the live data is there"""
    keep = os.path.join(TEMP, 'nova_keep')
    if not os.path.isdir(keep):
        return
    for a in os.listdir(keep):
        src, live = os.path.join(keep, a), os.path.join(data_dir, a)
        if os.path.isdir(src) and os.path.isdir(live) and set(os.listdir(src)) <= set(os.listdir(live)):
            shutil.rmtree(src, ignore_errors=True)
    if not os.listdir(keep):
        os.rmdir(keep)


def free_mb():
    """the smaller free space of Kodi's home and temp folders; None when the system does not tell"""
    out = []
    for p in (HOME, TEMP):
        try:
            out.append(shutil.disk_usage(p).free // 1000000)
        except Exception:
            pass
    return min(out) if out else None


def build_info(fresh=False):
    req = BUILD_INFO
    if fresh and req.startswith('http'):
        req = urllib.request.Request('%s?t=%d' % (req, time.time()), headers={'Cache-Control': 'no-cache'})
    return json.loads(urllib.request.urlopen(req, timeout=20).read().decode())


def download(info, target, pd):
    """all parts into target; False = cancelled. A dropped connection continues from the last byte."""
    import tnprogress       # 6.5.1: percent + time left
    eta = tnprogress.Eta()
    total, got = int(info.get('size') or 0), 0
    with open(target, 'wb') as f:
        # 3.1: the build may come in several parts (each under GitHub's 100 MB file limit) that are joined here
        for u in info.get('parts') or [info['url']]:
            start = got
            for attempt in range(4):
                try:
                    have = got - start
                    req = urllib.request.urlopen(urllib.request.Request(u, headers={'Range': 'bytes=%d-' % have}), timeout=60)
                    if have and getattr(req, 'status', None) != 206:      # the server starts over: so do we
                        f.seek(start)
                        f.truncate()
                        got = start
                    want, part = int(req.headers.get('Content-Length') or 0), 0
                    while True:
                        chunk = req.read(256 * 1024)
                        if not chunk:
                            break
                        f.write(chunk)
                        got += len(chunk)
                        part += len(chunk)
                        if total:
                            pd.update(min(100, int(got * 100 / total)), '%s %.1f / %.1f MB\n%s' % (t('dl'), got / 1e6, total / 1e6, eta.line(got, total)))
                        if pd.iscanceled():
                            return False
                    if want and part < want:     # a lost connection ends read() without an error
                        raise ConnectionError('connection lost')     # 11.13.0: a network error (was IOError)
                    break
                except Exception as e:
                    if attempt == 3 or getattr(e, 'errno', None) == errno.ENOSPC or getattr(e, 'code', 0) == 404:
                        raise
                    time.sleep(1 + attempt)
    return True


def clean(*paths):
    for p in paths:
        try:
            shutil.rmtree(p, ignore_errors=True) if os.path.isdir(p) else os.remove(p)
        except OSError:
            pass


def unsupported(d, info, major):
    """the full build does not fit this Kodi: nothing is changed, the add-on alone is offered where it can run"""
    low, high = int(info.get('kodi_min') or info.get('kodi') or 21), int(info.get('kodi_max') or KODI_MAX)
    if low <= major <= high:
        return False
    text = t('old') % (low, high, major)
    if major < 19:
        d.ok(t('title'), '%s\n%s' % (text, t('upgrade')))
    elif d.yesno(t('title'), '%s\n%s' % (text, t('only'))):
        xbmc.executebuiltin('InstallAddon(plugin.video.nova)')
    return True


def main():
    d = xbmcgui.Dialog()
    try:
        info = build_info()
    except Exception as e:
        d.ok(t('title'), '%s\n%s' % (t('net'), e))
        return
    major = kodi_major()
    if unsupported(d, info, major):
        return
    choice = d.select('%s  v%s' % (t('title'), info['version']), [t('update'), t('fresh')])
    if choice < 0:
        return
    size = int(info.get('size') or 0)
    need = (size + int(info.get('unpacked') or size * 1.3)) // 1000000 + 60
    target = os.path.join(TEMP, 'novatv_build.zip')
    # the staged files wait next to their final place: moving them there needs no more space
    stage, back = os.path.join(HOME, 'nova_stage'), os.path.join(HOME, 'nova_back')
    clean(target, stage)
    free = free_mb()
    if free is not None and free < need:
        d.ok(t('title'), t('space') % (need, free))
        return
    pd = xbmcgui.DialogProgress()
    pd.create(t('title'), t('dl'))
    changed = ours = False
    try:
        try:
            ok = download(info, target, pd)
        except urllib.error.HTTPError as e:
            if e.code != 404:
                raise
            info = build_info(fresh=True)        # a new version came out a moment ago: its files have other names
            if unsupported(d, info, major):
                pd.close()
                clean(target)
                return
            ok = download(info, target, pd)
        if not ok:
            pd.close()
            clean(target)
            return
        sha = hashlib.sha256()
        with open(target, 'rb') as f:
            for chunk in iter(lambda: f.read(1024 * 1024), b''):
                sha.update(chunk)
        if info.get('sha256') and sha.hexdigest() != info['sha256']:
            pd.close()
            clean(target)
            d.ok(t('title'), t('bad'))
            return
        pd.update(0, t('ex'))
        import tnprogress
        eta = tnprogress.Eta()
        data_dir = os.path.join(HOME, 'userdata', 'addon_data')
        me = ADDON.getAddonInfo('id')
        plat = platform()
        ours = os.path.exists(path_of('userdata/novatv_build.txt'))      # a TeleNova build is already here
        before = read_list(path_of('userdata/novatv_addons.txt'))
        # 1. everything that has to change is unpacked and checked in a folder of its own - Kodi is not touched yet
        with zipfile.ZipFile(target) as z:
            names = [n for n in z.namelist() if not n.endswith('/') and '..' not in n.split('/')]
            foreign = foreign_binaries(z, plat, major)
            newer = newer_installed(z) if choice == 0 else set()
            todo = []
            for i, n in enumerate(names):
                top = n.split('/')
                if len(top) > 1 and top[0] == 'addons' and (top[1] in foreign or top[1] in newer or top[1] == me):
                    continue                 # never overwrite the running wizard
                if BN_SKIP and (top[0] == 'addons' and top[1:2] and top[1] in BN_SKIP or
                                top[:2] == ['userdata', 'addon_data'] and top[2:3] and top[2] in BN_SKIP):
                    continue                 # BN Stream keeps its own skin
                if n.startswith(DB) or n == GUI:
                    continue                 # Kodi has these open: handled at the very end
                if choice == 0 and top[0] == 'userdata' and n not in BUILD_FILES and os.path.exists(path_of(n)):
                    continue                 # update: the viewer's own settings, accounts and files stay
                if not same_file(path_of(n), z.getinfo(n)):
                    z.extract(n, stage)      # checks the CRC; a full disk raises here, before any change
                    todo.append(n)
                if i % 200 == 0:
                    pd.update(int(i * 100 / len(names)), '%s\n%s' % (t('ex'), eta.line(i, len(names))))
                    if pd.iscanceled():      # 11.8.0: Cancel while unpacking did nothing; Kodi is untouched until
                        pd.close()           # the swap, so it stops here and nothing changes
                        z.close()
                        clean(target, stage)
                        return
            if not ours and not os.path.isdir(path_of('userdata/novatv_original')):
                # the first TeleNova build on this Kodi: the viewer's own settings files are kept aside
                for n in (GUI, 'userdata/advancedsettings.xml', 'userdata/favourites.xml', 'userdata/sources.xml',
                          'userdata/keymaps/gen.xml'):
                    if os.path.isfile(path_of(n)):
                        os.makedirs(path_of('userdata/novatv_original'), exist_ok=True)
                        shutil.copyfile(path_of(n), path_of('userdata/novatv_original/' + n.split('/')[-1]))
            gui = None
            if BN_APP:
                if choice == 1 and GUI in names:     # a fresh start takes the build's settings with BN Stream's skin
                    gui = set_skin(z.read(GUI).decode('utf-8', 'surrogateescape'),
                                   'skin.bnstream').encode('utf-8', 'surrogateescape')
            elif choice == 1:
                gui = z.read(GUI) if GUI in names else None
            elif not ours:
                try:                 # surrogateescape: bytes that are not UTF-8 come back out as they were
                    with open(path_of(GUI), encoding='utf-8', errors='surrogateescape') as f:
                        gui = set_skin(f.read()).encode('utf-8', 'surrogateescape')
                except OSError:
                    gui = z.read(GUI) if GUI in names else None
            # 2. the swap; one failure puts every file back
            clean(back)
            todo.sort(key=lambda n: n in BUILD_FILES)        # the files that say "this build is here" go last
            err, whole = swap_in(todo, stage, back)
            if err:
                pd.close()
                z.close()                    # Windows does not delete an open file
                clean(target, stage, *([back] if whole else []))
                d.ok(t('title'), '%s\n%s' % (t('failed' if whole else 'broken'), err))
                return
            changed = True
            # 3. Kodi's add-on database
            in_zip = {tuple(n.split('/')[:2]) for n in names if n.count('/') >= 1}
            ids = {b for a, b in in_zip if a == 'addons' and b not in foreign and b != me and b not in BN_SKIP}
            enabled = enable_addons(z, names, ids, choice == 1 or not ours, ours)
        if not enabled and (choice == 1 or not ours):        # a disabled skin must not become the active one
            pd.close()
            # without this file the next run knows that the first installation is not complete
            clean(target, stage, back, path_of('userdata/novatv_build.txt'))
            d.ok(t('title'), t('nodb'))
            return
        # 4. leftovers, only now that the new build is complete
        base = os.path.join(HOME, 'addons')
        if choice == 0:
            gone = [os.path.join(base, a) for a in dropped_addons(base, before, {b for a, b in in_zip if a == 'addons'}, plat)]
        else:
            gone, native = [], foreign_installed(base, plat)
            for sub in ('addons', 'userdata'):
                for name in os.listdir(os.path.join(HOME, sub)):
                    if (sub, name) in in_zip and not (sub == 'addons' and name in foreign) or \
                            name in (me, 'packages', 'temp', 'Thumbnails', 'Database', 'novatv_original') or \
                            name.startswith('kodi.log') or sub == 'addons' and name in native or \
                            sub == 'userdata' and name == 'guisettings.xml':
                        continue
                    gone.append(os.path.join(HOME, sub, name))
        for p in gone:
            try:
                shutil.rmtree(p) if os.path.isdir(p) else os.remove(p)
            except Exception as e:
                log('cannot remove %s: %s' % (p, e))
        if choice == 1:
            # 3.3: every file under addon_data (V10: and keymaps) that the build does not bring is removed
            wanted = set(names)
            for root in (data_dir, os.path.join(HOME, 'userdata', 'keymaps')):
                for dp, dn, fn in os.walk(root, topdown=False):
                    rel = os.path.relpath(dp, HOME).replace(os.sep, '/')
                    if rel.split('/')[2:3] == [me]:
                        continue
                    for f in fn:
                        if '%s/%s' % (rel, f) not in wanted:
                            try:
                                os.remove(os.path.join(dp, f))
                            except OSError as e:
                                log('cannot remove %s: %s' % (os.path.join(dp, f), e))
                    if dp != root and not os.listdir(dp):
                        try:
                            os.rmdir(dp)
                        except OSError:
                            pass
            clean(os.path.join(TEMP, 'nova_keep'))
        else:
            drop_old_keep(data_dir)
        pd.close()
        clean(target, stage, back)
        d.ok(t('title'), t('done'))
        if gui:              # last, right before the exit: Kodi would write its own settings over it
            with open(path_of(GUI) + '.new', 'wb') as f:
                f.write(gui)
            replace_file(path_of(GUI) + '.new', path_of(GUI))
            clean(path_of(GUI) + '.new')
        os._exit(1)   # hard exit so Kodi does not overwrite the new guisettings.xml on shutdown
    except Exception as e:
        pd.close()
        clean(target, stage)
        if getattr(e, 'errno', None) == errno.ENOSPC and not changed:
            d.ok(t('title'), t('space') % (need, free_mb() or 0))
        elif not changed and isinstance(e, (urllib.error.URLError, socket.timeout, ConnectionError)):
            # 11.13.0: the download broke off (no internet, server gone, timeout): the network message, not "Error: ..."
            d.ok(t('title'), '%s\n%s' % (t('net'), e))
        elif changed:
            log('after the swap: %s' % e)
            # the new files are complete; without novatv_build.txt the next run finishes a first / fresh installation
            clean(target, back, *([path_of('userdata/novatv_build.txt')] if choice == 1 or not ours else []))
            d.ok(t('title'), '%s\n%s' % (t('again'), e))
        else:
            d.ok(t('title'), 'Error: %s' % e)


main()
