#!/bin/bash
# mac.sh <kodi.dmg> <payload dir> <out.zip>
# Kodi 21.3 for Mac turned into "BN Stream.app": own bundle id, name and icon, the BN Stream payload inside, and its
# own data folder (~/Library/Application Support/BN Stream), so it sits beside a stock Kodi and beside today's
# BN Stream for Mac. Kodi takes its data folder from $HOME, so the app's executable is a small launcher that sets HOME
# to that folder and starts Kodi. Signed ad hoc (no developer certificate), like today's Mac app.
set -euo pipefail
dmg=$1; payload=$2; out=$3
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/.." && pwd)
PKG=io.github.bennymat93.bnstream
work=$(mktemp -d)
mnt="$work/mnt"
mkdir -p "$mnt"
hdiutil attach -nobrowse -readonly -mountpoint "$mnt" "$dmg" >/dev/null
src=$(ls -d "$mnt"/*.app | head -1)
app="$work/BN Stream.app"
ditto "$src" "$app"
hdiutil detach "$mnt" >/dev/null

python3 "$root/src/tools/kodi_bn_pack.py" apply "$app/Contents/Resources/Kodi" "$payload"
python3 "$root/src/tools/kodi_bn_pack.py" icons "$work/icons"
cp "$work/icons/bnstream.icns" "$app/Contents/Resources/bnstream.icns"

pl="$app/Contents/Info.plist"
real_exe=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleExecutable' "$pl")
set_key() { /usr/libexec/PlistBuddy -c "Set :$1 $2" "$pl" 2>/dev/null || /usr/libexec/PlistBuddy -c "Add :$1 string $2" "$pl"; }
set_key CFBundleIdentifier "$PKG"
set_key CFBundleName "BN Stream"
set_key CFBundleDisplayName "BN Stream"
set_key CFBundleIconFile bnstream
set_key CFBundleExecutable bnstream

cat > "$app/Contents/MacOS/bnstream" <<SH
#!/bin/bash
# BN Stream: Kodi with its own data folder, beside a stock Kodi
export HOME="\$HOME/Library/Application Support/BN Stream"
mkdir -p "\$HOME"
exec "\$(dirname "\$0")/$real_exe" "\$@"
SH
chmod +x "$app/Contents/MacOS/bnstream"

codesign --force --deep --sign - "$app"
codesign --verify --deep "$app" && echo "codesign ok (ad hoc)"
rm -f "$out"
ditto -c -k --sequesterRsrc --keepParent "$app" "$out"
echo "$app" > "$out.app"
echo "mac: $out ($PKG, executable $real_exe via launcher)"
