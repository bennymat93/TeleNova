#!/bin/bash
# android.sh <kodi.apk> <payload dir> <out.apk> <apktool.jar>
# Kodi 21.3's Android app turned into BN Stream: its own package (installs beside Kodi and beside today's BN Stream
# app, with its own data), name, icons and TV banner, and the BN Stream payload inside its assets.
#
# Kodi's native code keeps its Java classes under org.xbmc.kodi (compiled in), so the classes stay there; only the
# application package changes. Two places in Kodi read the package name at run time, and both are handled:
#   - XBMCApp builds "<package>.XBMCBroadcastReceiver" as a class name: a one-line subclass is added under the new
#     package (smali/io/github/bennymat93/bnstream/XBMCBroadcastReceiver.smali);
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

# the class name XBMCApp builds from the package name
smali=$(ls -d "$d"/smali* | head -1)
mkdir -p "$smali/io/github/bennymat93/bnstream"
cat > "$smali/io/github/bennymat93/bnstream/XBMCBroadcastReceiver.smali" <<'SMALI'
.class public Lio/github/bennymat93/bnstream/XBMCBroadcastReceiver;
.super Lorg/xbmc/kodi/XBMCBroadcastReceiver;
.source "XBMCBroadcastReceiver.java"

.method public constructor <init>()V
    .registers 1
    invoke-direct {p0}, Lorg/xbmc/kodi/XBMCBroadcastReceiver;-><init>()V
    return-void
.end method
SMALI

# icons, banner, payload
python3 "$root/src/tools/kodi_bn_pack.py" repaint "$d/res"
python3 "$root/src/tools/kodi_bn_pack.py" apply "$d/assets" "$payload"

java -jar "$apktool" b "$d" -o "$work/unsigned.apk" >/dev/null
cp "$work/unsigned.apk" "$out"
rm -rf "$work"
echo "android: $out ($PKG)"
