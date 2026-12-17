#!/bin/bash
# fetch_kodi.sh <mirror folder under releases/> <file-name regex> <out file>
# Downloads the Kodi 21.3 release file whose name matches the regex from Kodi's official mirror and checks it against
# the SHA-256 that the mirror itself publishes (mirrorbits: <url>?sha256).
set -euo pipefail
dir=$1; rx=$2; out=$3
base="https://mirrors.kodi.tv/releases/$dir/"
names=$(curl -fsSL --retry 3 "$base" | grep -oE 'href="[^"]+"' | sed 's/^href="//; s/"$//; s#.*/##' | sort -u || true)
name=$(echo "$names" | grep -E "$rx" | tail -1 || true)
if [ -z "$name" ]; then   # show what the folder does hold, so a renamed file is easy to spot in the log
  echo "::error::no file matching $rx in $base"; echo "$names" | grep -iE 'kodi-2[01]\.' | tail -15; exit 1
fi
echo "Kodi: $base$name"
curl -fL --retry 3 -o "$out" "$base$name"
want=$(curl -fsSL --retry 3 "$base$name?sha256" | grep -oE '[0-9a-f]{64}' | head -1 || true)
got=$(sha256sum "$out" 2>/dev/null | cut -d' ' -f1 || shasum -a 256 "$out" | cut -d' ' -f1)
if [ -n "$want" ]; then
  [ "$want" = "$got" ] || { echo "::error::sha256 mismatch for $name"; exit 1; }
  echo "sha256 ok $got"
else
  echo "::warning::the mirror gave no sha256 for $name (got $got)"
fi
echo "$name" > "$out.name"
