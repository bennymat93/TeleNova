# -*- coding: utf-8 -*-
"""V10 phase 0: baseline screenshots of the Kodi build, taken by Kodi itself over JSON-RPC (TCP 9090).

    python src/qa/v10/kodi_shots.py [out_dir] [--start] [--set-path] [--via-addon] [--only 01,02] [--private] [--any-version]
    python src/qa/v10/kodi_shots.py design/v10/k1/kodi --bn --via-addon      V10 K1: only the BN windows (70-73)

Read-only by design:
  * Kodi 21 takes NO screenshot while its "Screenshot folder" (debug.screenshotpath) is empty: it only opens a
    "choose folder" browser (measured 2026-12-08 on this PC: no file written, the script closes the browser with Back).
    So either the owner sets Settings > System > Logging > Screenshot folder once, or pass --set-path: the script then
    points debug.screenshotpath at <out_dir>/_raw for the run and RESTORES the previous value at the end (the only
    setting it ever touches, and only with that flag);
  * --via-addon (K0 finding, the way that works with NO setting touched): the builtin TakeScreenshot(<file>,sync)
    writes a PNG to a given file even with an empty screenshot folder. JSON-RPC cannot run a builtin, so the test
    add-on of src/qa/v10/kodi_spike (plugin.video.bnk0spike, route ?a=shot) runs it; install it first with
    `python src/qa/v10/kodi_spike/spike.py setup`, remove it with `... cleanup`;
  * stops when the installed plugin.video.nova is not the version of this checkout (a baseline of an old build is
    misleading) unless --any-version;
  * checks Player.GetActivePlayers before EVERY step and stops when something plays;
  * never plays anything, never runs an update / login / pairing / profile wizard route;
  * --start: launch Kodi when nothing listens on 9090 and quit it again at the end (leave it as found).
  * --private also captures screens that may show account names (accounts, users, Telegram account, status):
    review those files before committing them.
  * --bn (V10 K1): ONLY the BN windows, opened by their routes (?a=bn&w=home|title|ladder) the way a favourite or
    RunPlugin opens them. They open only when the add-on setting ui_v10 is on (the script never changes it); with it
    off the same routes show the 9.4.9 screens, and index.json says which one was captured (Home property BN.Route).
    73-bn-ladder runs the title's source search (as the 9.4.9 link list does) and never plays a row.
Not covered (need a playing video): the player OSD (videosd_bn), BN subtitles menu, sync menu, AI panel, skip button
1192, AI hold 1191, live-TV bar 1190, the "Still watching?" sleep prompt. See docs/v10/phase0/03-kodi-screens-and-gap.md.
"""
import glob
import json
import os
import shutil
import socket
import subprocess
import sys
import time

N = 'plugin://plugin.video.nova/'
T = 'plugin://plugin.video.telescope/'
KODI_EXE = r'C:\Program Files\Kodi\kodi.exe'
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, '..', '..', '..'))
TEMP = os.path.join(os.environ.get('APPDATA', ''), 'Kodi', 'cache')         # special://temp on Windows (kodi.log)

# (name, kind, target, settle seconds). kind: win = Kodi window, dir = plugin folder in Videos,
# run = plugin action that opens a dialog (closed with Back afterwards)
SCREENS = [
    ('01-home', 'win', 'home', 6),
    ('02-nova-root', 'dir', N, 5),
    ('03-movies-root', 'dir', N + '?a=media_root&m=movie', 4),
    ('04-movies-trending', 'dir', N + '?a=list&m=movie&path=%2Ftrending%2Fmovie%2Fweek', 9),
    ('05-series-root', 'dir', N + '?a=media_root&m=tv', 4),
    ('06-series-popular', 'dir', N + '?a=list&m=tv&path=%2Ftv%2Fpopular', 9),
    ('07-seasons', 'dir', N + '?a=seasons&id=1399', 7),
    ('08-episodes', 'dir', N + '?a=episodes&id=1399&s=1', 9),
    ('09-genres', 'dir', N + '?a=genres&m=movie', 4),
    ('10-tv-root', 'dir', N + '?a=tv_root', 6),
    ('11-tv-countries', 'dir', N + '?a=tv_countries', 6),
    ('12-radio-root', 'dir', N + '?a=radio_root', 5),
    ('13-catalogue-root', 'dir', N + '?a=cat_root', 6),
    ('14-catalogue-genre', 'dir', N + '?a=cat_facet&k=genre', 6),
    ('15-history', 'dir', N + '?a=history', 5),
    ('16-favourites', 'dir', N + '?a=favs', 5),
    ('17-watchlist', 'dir', N + '?a=watchlist', 5),
    ('18-fell-asleep', 'dir', N + '?a=asleep', 5),
    ('19-edit-sources', 'dir', N + '?a=src_menu', 4),
    ('20-edit-sources-video', 'dir', N + '?a=src_menu&cat=video', 4),
    ('21-sources-list', 'dir', N + '?a=sources', 6),
    ('22-libraries', 'dir', N + '?a=libs', 6),
    ('23-my-sources', 'dir', N + '?a=mysrc', 6),
    ('24-backup-menu', 'dir', N + '?a=bk_menu', 4),
    ('25-settings-system', 'dir', N + '?a=sys_menu', 4),
    ('26-kodi-settings', 'dir', N + '?a=kodi_settings', 4),
    ('27-system-data', 'dir', N + '?a=stats', 8),
    ('28-help-root', 'dir', N + '?a=help', 5),
    ('29-help-guide', 'dir', N + '?a=help_guide', 5),
    ('30-help-trouble', 'dir', N + '?a=help_trouble', 5),
    ('31-search-history', 'dir', N + '?a=search_hist', 5),
    ('32-topics-hub', 'dir', N + '?a=hub_k', 6),
    ('33-telegram-root', 'dir', T, 6),
    ('34-telegram-movies', 'dir', T + '?mode=movies', 5),
    ('35-telegram-search-menu', 'dir', T + '?mode=search_menu', 5),
    ('40-dlg-theme-picker', 'run', {'a': 'theme_pick'}, 4),
    ('41-dlg-help-topic', 'run', {'a': 'help_topic', 't': 'home'}, 4),
    ('42-dlg-stats-credits', 'run', {'a': 'stats_credits'}, 4),
    ('50-kodi-settings-window', 'win', 'settings', 4),
    ('51-pvr-channels', 'win', 'tvchannels', 6),
    ('52-pvr-guide', 'win', 'tvguide', 8),
]
PRIVATE = [                                       # may show account / profile names: only with --private
    ('60-accounts', 'dir', N + '?a=accounts', 6),
    ('61-users', 'dir', N + '?a=users', 5),
    ('62-status', 'dir', N + '?a=status', 9),
    ('63-telegram-account', 'dir', T + '?mode=account', 6),
    ('64-google-drive', 'dir', N + '?a=gd_menu', 5),
]
BN = [                                            # V10 K1, only with --bn (Back closes each window afterwards)
    ('70-bn-home', 'run', {'a': 'bn', 'w': 'home'}, 8),
    ('71-bn-title-movie', 'run', {'a': 'bn', 'w': 'title', 'm': 'movie', 'id': '603', 'q': 'The Matrix 1999'}, 8),
    ('72-bn-title-series', 'run', {'a': 'bn', 'w': 'title', 'm': 'tv', 'id': '1399'}, 9),
    ('73-bn-ladder-movie', 'run', {'a': 'bn', 'w': 'ladder', 'm': 'movie', 'id': '603', 'q': 'The Matrix 1999'}, 25),
]
_id = [0]


def rpc(method, params=None, timeout=60, wait=True):
    _id[0] += 1
    me = _id[0]
    s = socket.create_connection(('127.0.0.1', 9090), timeout=5)
    s.settimeout(timeout)
    s.sendall(json.dumps({'jsonrpc': '2.0', 'id': me, 'method': method, 'params': params or {}}).encode())
    if not wait:
        time.sleep(0.3)
        s.close()
        return {}
    buf, dec = b'', json.JSONDecoder()
    try:
        while True:
            chunk = s.recv(65536)
            if not chunk:
                break
            buf += chunk
            txt, pos = buf.decode('utf-8', 'ignore'), 0
            while pos < len(txt):
                try:
                    obj, end = dec.raw_decode(txt, pos)
                except ValueError:
                    break
                pos = end
                while pos < len(txt) and txt[pos].isspace():
                    pos += 1
                if obj.get('id') == me:
                    return obj
    except socket.timeout:
        return {'error': {'message': 'timeout'}}
    finally:
        s.close()
    return {}


def alive():
    try:
        return rpc('JSONRPC.Ping', timeout=5).get('result') == 'pong'
    except (OSError, ValueError):
        return False


def idle():
    """True only when nothing plays (the rule before every action)"""
    r = rpc('Player.GetActivePlayers', timeout=10)
    return r.get('result') == []


def window():
    return (rpc('GUI.GetProperties', {'properties': ['currentwindow']}, 10).get('result') or {}).get('currentwindow') or {}


def shot_dirs():
    v = (rpc('Settings.GetSettingValue', {'setting': 'debug.screenshotpath'}, 10).get('result') or {}).get('value') or ''
    return [d for d in (v,) if d and os.path.isdir(d)]


def shot_addon(out, name):
    src = os.path.join(TEMP, 'bnk0', 'shots', name + '.png')
    if os.path.exists(src):
        os.remove(src)
    rpc('Files.GetDirectory', {'directory': 'plugin://plugin.video.bnk0spike/?a=shot&n=' + name}, 20)
    ok, last = False, -1
    for _ in range(40):
        time.sleep(0.25)
        size = os.path.getsize(src) if os.path.exists(src) else 0
        if size > 0 and size == last:
            shutil.copyfile(src, os.path.join(out, name + '.png'))
            ok = True
            break
        last = size
    print('  %-28s %s' % (name, 'ok' if ok else 'NOT captured'))
    return ok


def shot(out, name, dirs):
    if '--via-addon' in sys.argv:
        return shot_addon(out, name)
    before = set(p for d in dirs for p in glob.glob(os.path.join(d, 'screenshot*.png')))
    rpc('Input.ExecuteAction', {'action': 'screenshot'}, 15)
    ok = False
    for _ in range(30):
        time.sleep(0.5)
        new = set(p for d in dirs for p in glob.glob(os.path.join(d, 'screenshot*.png'))) - before
        if new:
            src, last = sorted(new)[0], -1
            for _ in range(40):                         # a big PNG takes a moment to be written
                time.sleep(0.5)
                size = os.path.getsize(src)
                if size > 0 and size == last:
                    break
                last = size
            shutil.copyfile(src, os.path.join(out, name + '.png'))
            ok = True
            break
    for _ in range(3):                                  # the "choose a screenshot folder" browser: cancel, nothing saved
        if window().get('id') in (10126,):
            rpc('Input.Back', timeout=10)
            time.sleep(0.6)
    print('  %-28s %s' % (name, 'ok' if ok else 'NOT captured'))
    return ok


def main():
    argv, only = sys.argv[1:], None
    if '--only' in argv:
        k = argv.index('--only')
        only = set(argv[k + 1].split(','))
        del argv[k:k + 2]
    args = [a for a in argv if not a.startswith('--')]
    out = os.path.abspath(args[0]) if args else os.path.join(ROOT, 'design', 'v10', 'baseline', 'kodi')
    started = False
    if not alive():
        if '--start' not in sys.argv:
            sys.exit('Kodi does not answer on 127.0.0.1:9090 - start it (or pass --start)')
        subprocess.Popen([KODI_EXE], close_fds=True)
        started = True
        for _ in range(90):
            time.sleep(2)
            if alive():
                break
        else:
            sys.exit('Kodi started but 9090 never answered')
        time.sleep(45)                                  # the services (skin patches, PVR, sync) settle
    os.makedirs(out, exist_ok=True)
    old_path = None
    if '--set-path' in sys.argv and idle():
        old_path = (rpc('Settings.GetSettingValue', {'setting': 'debug.screenshotpath'}, 10).get('result') or {}).get('value') or ''
        raw = os.path.join(out, '_raw')
        os.makedirs(raw, exist_ok=True)
        rpc('Settings.SetSettingValue', {'setting': 'debug.screenshotpath', 'value': raw + os.sep}, 10)
    dirs = shot_dirs()
    info = rpc('XBMC.GetInfoLabels', {'labels': ['System.BuildVersion', 'System.ScreenResolution', 'Skin.Name',
                                                 'System.Language', 'System.AddonVersion(plugin.video.nova)',
                                                 'System.AddonVersion(plugin.video.telescope)']}, 10).get('result') or {}
    print(json.dumps(info, ensure_ascii=True))
    try:
        with open(os.path.join(ROOT, 'src', 'plugin.video.nova', 'addon.xml'), encoding='utf-8') as f:
            want = f.read().split('<addon', 1)[1].split('version="', 1)[1].split('"', 1)[0]
    except (OSError, IndexError):
        want = ''
    have = info.get('System.AddonVersion(plugin.video.nova)', '')
    if want and have != want and '--any-version' not in sys.argv:
        print('STOP: Kodi runs plugin.video.nova %s, this checkout is %s - update the build first (or --any-version)' % (have, want))
        rows = []
    else:
        rows = BN if '--bn' in sys.argv else SCREENS + (PRIVATE if '--private' in sys.argv else [])
    if not dirs and '--via-addon' not in sys.argv:
        print('NOTE: no screenshot folder is set in Kodi - nothing will be captured (see --set-path)')
    done, skipped, routes = [], [], {}
    try:
        for name, kind, target, settle in rows:
            if only and name not in only and name.split('-', 1)[0] not in only:
                continue
            if not idle():
                print('STOP: something is playing - nothing more is touched')
                break
            if kind == 'win':
                r = rpc('GUI.ActivateWindow', {'window': target}, 30)
            elif kind == 'dir':
                r = rpc('GUI.ActivateWindow', {'window': 'videos', 'parameters': [target, 'return']}, 60)
            else:
                rpc('Addons.ExecuteAddon', {'addonid': 'plugin.video.nova', 'params': target, 'wait': False}, 15)
                r = {}
            if 'error' in r:
                skipped.append((name, r['error'].get('message')))
                print('  %-28s skipped: %s' % (name, r['error'].get('message')))
                continue
            time.sleep(settle)
            if '--bn' in sys.argv:                      # which screen is on: a BN window (its route) or the old one
                routes[name] = (rpc('XBMC.GetInfoLabels', {'labels': ['Window(Home).Property(BN.Route)']}, 10)
                                .get('result') or {}).get('Window(Home).Property(BN.Route)', '') or 'old screen (ui_v10 off?)'
                print('  %-28s on screen: %s (window %s)' % (name, routes[name], window().get('id')))
            (done if shot(out, name, dirs) else skipped).append(name)
            if kind == 'run':                           # close the dialog the action opened
                for _ in range(3):
                    if window().get('id', 0) in (10025, 10000):
                        break
                    rpc('Input.Back', timeout=10)
                    time.sleep(0.7)
    finally:
        if idle():
            rpc('GUI.ActivateWindow', {'window': 'home'}, 20)
        with open(os.path.join(out, 'index.json'), 'w', encoding='utf-8') as f:
            json.dump({'info': info, 'taken': time.strftime('%Y-%m-%d %H:%M'), 'done': done, 'skipped': skipped,
                       'bn_routes': routes}, f, indent=1)
        if old_path is not None:                        # exactly the value found
            rpc('Settings.SetSettingValue', {'setting': 'debug.screenshotpath', 'value': old_path}, 10)
            shutil.rmtree(os.path.join(out, '_raw'), ignore_errors=True)
        if started and idle():
            rpc('Application.Quit', timeout=15)
            print('Kodi quit (it was not running before)')
    print('%d captured, %d skipped -> %s' % (len(done), len(skipped), out))


if __name__ == '__main__':
    main()
