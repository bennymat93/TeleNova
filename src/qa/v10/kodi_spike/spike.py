# -*- coding: utf-8 -*-
"""V10 step K0: host driver of the Kodi spike (test add-on plugin.video.bnk0spike, never shipped).

    python src/qa/v10/kodi_spike/spike.py setup [--fontpatch]   install the test add-on, start Kodi, enable it
    python src/qa/v10/kodi_spike/spike.py run <tag>             run the window sequence -> design/v10/kodi_spike/<tag>/
    python src/qa/v10/kodi_spike/spike.py direct <tag>          open the window from inside a plugin call
    python src/qa/v10/kodi_spike/spike.py cleanup               disable + remove the add-on, undo --fontpatch, quit Kodi

What it touches on the PC: %APPDATA%\\Kodi\\addons\\plugin.video.bnk0spike (created, removed), Kodi's cache\\bnk0
(created, removed), and only with --fontpatch the active skin's xml/Font.xml (+1 <font> per fontset, the original is
kept as Font.xml.bnk0bak and put back by cleanup) and one TTF in the skin's fonts/ (removed by cleanup).
No Kodi setting is read or written. Kodi is quit only when nothing plays. The test font is a Windows system font
copied at install time (not committed)."""
import json
import os
import shutil
import subprocess
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..'))
import kodi_shots as K  # noqa: E402

ROOT = K.ROOT
KODI = os.path.join(os.environ['APPDATA'], 'Kodi')
DST = os.path.join(KODI, 'addons', 'plugin.video.bnk0spike')
TMP = os.path.join(KODI, 'cache', 'bnk0')
SKIN = os.path.join(KODI, 'addons', 'skin.fentastic')
FONT_SRC = r'C:\Windows\Fonts\david.ttf'
ID = 'plugin.video.bnk0spike'
OUT = os.path.join(ROOT, 'design', 'v10', 'kodi_spike')
FONT_ENTRY = '\t\t<font>\n\t\t\t<name>bnk0_font</name>\n\t\t\t<filename>bnk0_test.ttf</filename>\n\t\t\t<size>30</size>\n\t\t</font>\n'


def assets():
    from PIL import Image, ImageDraw
    media = os.path.join(DST, 'resources', 'skins', 'Default', 'media')
    os.makedirs(media, exist_ok=True)
    Image.new('RGBA', (8, 8), (255, 255, 255, 255)).save(os.path.join(media, 'bn_white.png'))
    big = Image.new('L', (56 * 4, 56 * 4), 0)                      # 56x56, radius 24, drawn at 4x for clean edges
    ImageDraw.Draw(big).rounded_rectangle((0, 0, 56 * 4 - 1, 56 * 4 - 1), radius=24 * 4, fill=255)
    m = Image.new('RGBA', (56, 56), (255, 255, 255, 0))
    m.putalpha(big.resize((56, 56), Image.LANCZOS))
    m.save(os.path.join(media, 'bn_mask.png'))
    big = Image.new('L', (80 * 4, 80 * 4), 0)                      # 80x80 ring, radius 36, stroke 12
    ImageDraw.Draw(big).rounded_rectangle((0, 0, 80 * 4 - 1, 80 * 4 - 1), radius=36 * 4, outline=255, width=12 * 4)
    r = Image.new('RGBA', (80, 80), (255, 255, 255, 0))
    r.putalpha(big.resize((80, 80), Image.LANCZOS))
    r.save(os.path.join(media, 'bn_ring.png'))
    big = Image.new('L', (340 * 2, 510 * 2), 0)                    # mask in the poster slot's own shape
    ImageDraw.Draw(big).rounded_rectangle((0, 0, 679, 1019), radius=48, fill=255)
    m = Image.new('RGBA', (340, 510), (255, 255, 255, 0))
    m.putalpha(big.resize((340, 510), Image.LANCZOS))
    m.save(os.path.join(media, 'bn_mask_poster.png'))
    for i in range(8):                                             # posters 340x510 (2x of the 170x255 slot)
        im = Image.new('RGB', (340, 510))
        d = ImageDraw.Draw(im)
        for y in range(510):
            d.line((0, y, 340, y), fill=(40 + 25 * i, min(255, 60 + y // 4 + 8 * i), max(0, 200 - y // 5 - 12 * i)))
        d.rectangle((0, 0, 60, 60), fill=(255, 255, 255))
        d.rectangle((280, 450, 339, 509), fill=(255, 0, 0))
        im.save(os.path.join(media, 'bnk0_poster%d.png' % i))


def rmtree(path):
    for _ in range(10):                                            # Kodi lets go of its files a moment after exit
        for dp, dn, fn in os.walk(path):                           # copytree keeps the read-only bit of the repo folders
            for n in dn + fn:
                try:
                    os.chmod(os.path.join(dp, n), 0o700)
                except OSError:
                    pass
        shutil.rmtree(path, ignore_errors=True)
        if not os.path.exists(path):
            return
        time.sleep(1)


def setup():
    if K.alive():
        sys.exit('Kodi is already running - quit it first (the spike starts and stops its own Kodi)')
    rmtree(DST)
    shutil.copytree(os.path.join(HERE, 'addon'), DST, ignore=shutil.ignore_patterns('__pycache__'), dirs_exist_ok=True)
    assets()
    fonts = os.path.join(DST, 'resources', 'skins', 'Default', 'fonts')
    os.makedirs(fonts, exist_ok=True)
    shutil.copyfile(FONT_SRC, os.path.join(fonts, 'bnk0_test.ttf'))
    rmtree(TMP)
    os.makedirs(TMP)
    clip = os.path.join(TMP, 'clip.mp4')
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=1280x720:rate=25', '-f', 'lavfi',
                    '-i', 'sine=frequency=440:sample_rate=44100', '-t', '30', '-c:v', 'libx264', '-preset', 'veryfast',
                    '-g', '25', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-movflags', '+faststart', clip], check=True)
    shutil.copyfile(clip, os.path.join(TMP, 'clip2.mp4'))
    if '--fontpatch' in sys.argv:
        fx = os.path.join(SKIN, 'xml', 'Font.xml')
        if not os.path.exists(fx + '.bnk0bak'):
            shutil.copyfile(fx, fx + '.bnk0bak')
        with open(fx + '.bnk0bak', encoding='utf-8') as f:
            lines = f.readlines()
        out, n = [], 0
        for ln in lines:
            out.append(ln)
            if '<fontset' in ln:
                out.append(FONT_ENTRY)
                n += 1
        with open(fx, 'w', encoding='utf-8', newline='') as f:
            f.writelines(out)
        shutil.copyfile(FONT_SRC, os.path.join(SKIN, 'fonts', 'bnk0_test.ttf'))
        print('fontpatch: %d fontset(s) got bnk0_font' % n)
    subprocess.Popen([K.KODI_EXE], close_fds=True)
    for _ in range(90):
        time.sleep(2)
        if K.alive():
            break
    else:
        sys.exit('Kodi started but 9090 never answered')
    time.sleep(40)
    d = K.rpc('Addons.GetAddonDetails', {'addonid': ID, 'properties': ['enabled', 'version']}, 15)
    print('addon details:', json.dumps(d.get('result') or d.get('error')))
    if not ((d.get('result') or {}).get('addon') or {}).get('enabled'):
        print('enable:', json.dumps(K.rpc('Addons.SetAddonEnabled', {'addonid': ID, 'enabled': True}, 20)))
        time.sleep(3)
        d = K.rpc('Addons.GetAddonDetails', {'addonid': ID, 'properties': ['enabled', 'version']}, 15)
        print('addon details:', json.dumps(d.get('result') or d.get('error')))
    print(json.dumps(K.rpc('XBMC.GetInfoLabels', {'labels': [
        'System.BuildVersion', 'System.ScreenResolution', 'Skin.Name', 'System.AddonVersion(plugin.video.nova)',
        'System.AddonVersion(plugin.video.telescope)']}, 10).get('result')))


def collect(tag):
    out = os.path.join(OUT, tag)
    os.makedirs(out, exist_ok=True)
    for name in ('results.json', 'events.jsonl'):
        if os.path.exists(os.path.join(TMP, name)):
            shutil.copyfile(os.path.join(TMP, name), os.path.join(out, name))
    sh = os.path.join(TMP, 'shots')
    for f in (os.listdir(sh) if os.path.isdir(sh) else []):
        shutil.copyfile(os.path.join(sh, f), os.path.join(out, f))
    return out


def run(tag):
    if not K.idle():
        sys.exit('something is playing - nothing is touched')
    for name in ('results.json', 'events.jsonl'):
        if os.path.exists(os.path.join(TMP, name)):
            os.remove(os.path.join(TMP, name))
    shutil.rmtree(os.path.join(TMP, 'shots'), ignore_errors=True)
    print('start:', json.dumps(K.rpc('Files.GetDirectory', {'directory': 'plugin://%s/?a=run' % ID}, 30))[:200])
    res, fin = os.path.join(TMP, 'results.json'), False
    for _ in range(150):
        time.sleep(2)
        try:
            with open(res, encoding='utf-8') as f:
                fin = json.load(f).get('finished')
        except (OSError, ValueError):
            fin = False
        if fin:
            break
    time.sleep(2)
    print('finished' if fin else 'NOT finished (timeout)', '->', collect(tag))


def direct(tag):
    if not K.idle():
        sys.exit('something is playing - nothing is touched')
    t0 = time.time()
    r = K.rpc('Files.GetDirectory', {'directory': 'plugin://%s/?a=win_direct' % ID}, 30)
    print('rpc answered after %d ms: %s' % ((time.time() - t0) * 1000, json.dumps(r)[:200]))
    time.sleep(1)
    print('window while open:', json.dumps(K.window()))
    time.sleep(4)
    print('window after:', json.dumps(K.window()))
    collect(tag)


def cleanup():
    if K.alive():
        print('disable:', json.dumps(K.rpc('Addons.SetAddonEnabled', {'addonid': ID, 'enabled': False}, 20)))
        if K.idle():
            K.rpc('GUI.ActivateWindow', {'window': 'home'}, 20)
            K.rpc('Application.Quit', timeout=15)
            for _ in range(30):
                time.sleep(1)
                if 'kodi.exe' not in subprocess.run(['tasklist', '/FI', 'IMAGENAME eq kodi.exe'], capture_output=True,
                                                    text=True).stdout.lower():
                    break
            time.sleep(2)
        else:
            print('something plays: Kodi is left running')
    fx = os.path.join(SKIN, 'xml', 'Font.xml')
    if os.path.exists(fx + '.bnk0bak'):
        shutil.copyfile(fx + '.bnk0bak', fx)
        os.remove(fx + '.bnk0bak')
        print('Font.xml restored')
    f = os.path.join(SKIN, 'fonts', 'bnk0_test.ttf')
    if os.path.exists(f):
        os.remove(f)
    rmtree(DST)
    rmtree(TMP)
    print('removed:', not os.path.exists(DST), not os.path.exists(TMP))


if __name__ == '__main__':
    cmd = sys.argv[1] if len(sys.argv) > 1 else ''
    arg = [a for a in sys.argv[2:] if not a.startswith('--')]
    if cmd == 'setup':
        setup()
    elif cmd == 'run':
        run(arg[0] if arg else 'run')
    elif cmd == 'direct':
        direct(arg[0] if arg else 'run')
    elif cmd == 'cleanup':
        cleanup()
    else:
        sys.exit(__doc__)
