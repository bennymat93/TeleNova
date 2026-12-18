#!/bin/bash
# sign_apk.sh <in.apk> <out.apk>: zipalign + apksigner with the TN_* key when its secrets are set (KEY_B64, KS_PASS,
# KEY_ALIAS, KEY_PASS), otherwise a throwaway key. The key is never printed and is removed afterwards.
set -euo pipefail
in=$1; out=$2
BT="$ANDROID_HOME/build-tools/$(ls "$ANDROID_HOME/build-tools" | sort -V | tail -1)"
k=$(mktemp -d)
"$BT/zipalign" -P 16 -f 4 "$in" "$k/aligned.apk"
mkdir -p "$(dirname "$out")"
if [ -n "${KEY_B64:-}" ]; then
  printf '%s' "$KEY_B64" | base64 -d > "$k/release.jks"
  "$BT/apksigner" sign --ks "$k/release.jks" --ks-pass env:KS_PASS --ks-key-alias "$KEY_ALIAS" --key-pass env:KEY_PASS --out "$out" "$k/aligned.apk"
else
  echo "::warning::no signing secrets: signed with a throwaway key (an update later needs the same key)"
  keytool -genkeypair -keystore "$k/tmp.jks" -storepass android -keypass android -alias tmp -keyalg RSA -keysize 2048 -validity 3650 -dname "CN=BN Stream test" >/dev/null 2>&1
  "$BT/apksigner" sign --ks "$k/tmp.jks" --ks-pass pass:android --out "$out" "$k/aligned.apk"
fi
rm -rf "$k"
"$BT/apksigner" verify "$out"
# the class Kodi builds from the new package name must be in the app's code
"$BT/dexdump" "$out" 2>/dev/null | grep -E "Class descriptor *: 'Lio/github/bennymat93/bnstream/" | sort -u
for c in XBMCBroadcastReceiver XBMCInputDeviceListener; do
  "$BT/dexdump" "$out" 2>/dev/null | grep -q "Lio/github/bennymat93/bnstream/$c;" || { echo "::error::$c missing under the new package"; exit 1; }
done
ls -la "$out"
