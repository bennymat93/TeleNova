#!/bin/bash
# android.sh <kodi.apk> <payload dir> <out.apk> <apktool.jar>
# Kodi 21.3's Android app turned into BN Stream: its own package (installs beside Kodi and beside today's BN Stream
# app, with its own data), name, icons and TV banner, and the BN Stream payload inside its assets.
#
# Kodi's native code keeps its Java classes under org.xbmc.kodi (compiled in), so the classes stay there; only the
# application package changes. Places in Kodi that read the package name at run time are handled:
#   - class names built from it ("<package>.XBMCBroadcastReceiver", libandroidjni's "/XBMCInputDeviceListener"):
#     one-line subclasses of Kodi's classes are added under the new package (see below);
#   - resources.getIdentifier("VideoLayout", "id", <package>): the resource table takes the new package name too.
# Content-provider authorities (media, file, ytdl) are renamed in the manifest and in the code that builds their URIs,
# so Android accepts the app next to a stock Kodi.
# Signing happens after this script (zipalign + apksigner in the workflow).
set -euo pipefail
in=$1; payload=$2; out=$3; apktool=$4
PKG=io.github.bennymat93.bnstream
OLD=org.xbmc.kodi
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/.." && pwd)
work=$(mktemp -d)
java -jar "$apktool" d -f "$in" -o "$work/dec" >/dev/null
d="$work/dec"
grep -q "package=\"$OLD\"" "$d/AndroidManifest.xml" || { echo "::error::unexpected manifest package"; exit 1; }

python3 - "$d" "$PKG" "$OLD" <<'PY'
import io, os, re, sys
d, pkg, old = sys.argv[1:4]
m = os.path.join(d, 'AndroidManifest.xml')
s = io.open(m, encoding='utf-8').read()
# component names relative to the package (".Main") become absolute before the package changes
s = re.sub(r'(android:(?:name|targetActivity)=")\.', r'\g<1>%s.' % old, s)
s = s.replace('package="%s"' % old, 'package="%s"' % pkg, 1)
n = 0
for tail in ('media', 'file', 'ytdl'):
    a, b = 'android:authorities="%s.%s"' % (old, tail), 'android:authorities="%s.%s"' % (pkg, tail)
    n += s.count(a)
    s = s.replace(a, b)
io.open(m, 'w', encoding='utf-8').write(s)
print('manifest: package %s, %d authorities' % (pkg, n))
# the code that builds the authorities' URIs
hits = 0
for dp, _dn, fn in os.walk(d):
    if '/smali' not in dp.replace('\\', '/'):
        continue
    for f in fn:
        if not f.endswith('.smali'):
            continue
        p = os.path.join(dp, f)
        t = io.open(p, encoding='utf-8').read()
        u = t
        for tail in ('media', 'file', 'ytdl'):
            u = re.sub(r'"%s\.%s(["/])' % (re.escape(old), tail), r'"%s.%s\1' % (pkg, tail), u)
        u = u.replace('"content://%s.' % old, '"content://%s.' % pkg)
        if p.replace('\\', '/').endswith('/content/XBMCContentProvider.smali'):
            u = u.replace('const-string v0, "%s"' % old, 'const-string v0, "%s"' % pkg)
            u = re.sub(r'(const-string [vp]\d+, )"%s"' % re.escape(old), r'\1"%s"' % pkg, u)
        if u != t:
            hits += 1
            io.open(p, 'w', encoding='utf-8').write(u)
print('smali: %d files point at the new authorities' % hits)
# app name
names = 0
for dp, _dn, fn in os.walk(os.path.join(d, 'res')):
    for f in fn:
        if f == 'strings.xml':
            p = os.path.join(dp, f)
            t = io.open(p, encoding='utf-8').read()
            u = re.sub(r'(<string name="app_name">)[^<]*(</string>)', r'\1BN Stream\2', t)
            if u != t:
                names += 1
                io.open(p, 'w', encoding='utf-8').write(u)
print('app_name set in %d strings.xml' % names)
PY

# Classes Kodi's native code builds from the package name at run time ("<package>.XBMCBroadcastReceiver", and
# libandroidjni's relative "/XBMCInputDeviceListener" and the like): every plain public class under org.xbmc.kodi
# with a public no-argument constructor gets a one-line subclass at the same place under the new package, so any of
# them resolves whichever way Kodi spells it.
python3 - "$d" "$PKG" "$OLD" <<'PY'
import io, os, re, sys
d, pkg, old = sys.argv[1:4]
oldp, newp = old.replace('.', '/'), pkg.replace('.', '/')
dirs = sorted(x for x in os.listdir(d) if x.startswith('smali'))
made = []
for sd in dirs:
    base = os.path.join(d, sd, *oldp.split('/'))
    for dp, _dn, fn in os.walk(base):
        for f in fn:
            if not f.endswith('.smali') or '$' in f:
                continue
            t = io.open(os.path.join(dp, f), encoding='utf-8').read()
            head = t.split('\n', 1)[0]
            m = re.match(r'\.class (.*)L(%s/[^;]+);' % re.escape(oldp), head)
            if not m:
                continue
            flags = m.group(1).split()
            if 'public' not in flags or set(flags) & {'final', 'abstract', 'interface', 'enum', 'annotation'}:
                continue
            if not re.search(r'^\.method public constructor <init>\(\)V', t, re.M):
                continue
            cls = m.group(2)
            rel = cls[len(oldp):]
            ncls = newp + rel
            out = os.path.join(d, dirs[0], *ncls.split('/')) + '.smali'
            os.makedirs(os.path.dirname(out), exist_ok=True)
            io.open(out, 'w', encoding='utf-8').write(
                '.class public L%s;\n.super L%s;\n\n.method public constructor <init>()V\n'
                '    .registers 1\n    invoke-direct {p0}, L%s;-><init>()V\n    return-void\n.end method\n'
                % (ncls, cls, cls))
            made.append(rel.lstrip('/'))
need = {'XBMCBroadcastReceiver', 'XBMCInputDeviceListener'}
miss = need - set(made)
if miss:
    sys.exit('::error::no subclass for %s' % ', '.join(sorted(miss)))
print('subclasses under %s: %s' % (pkg, ', '.join(sorted(made))))
PY

# icons, banner, payload
python3 "$root/src/tools/kodi_bn_pack.py" repaint "$d/res"
python3 "$root/src/tools/kodi_bn_pack.py" apply "$d/assets" "$payload"

java -jar "$apktool" b "$d" -o "$work/unsigned.apk" >/dev/null
cp "$work/unsigned.apk" "$out"
rm -rf "$work"
echo "android: $out ($PKG)"
