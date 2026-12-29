#!/bin/sh
# TRIAL ONLY (reverted right after): one small change of web/ per emulator job, to find what hangs the Android 15 phone
set -e
# groups of the player's rules: A = the two gradients, B = the seek line, C = the round keys in the middle, D = panels' shadow
python3 - "$1" <<'P'
import re, sys
mode, g = sys.argv[1].split('-')
f = 'web/cinema.css'
def group(l):
    if '.pl-zc' in l: return 'C'
    if re.search(r'\.pl-(seek|buf|pos|knob)', l): return 'B'
    if re.search(r'\.pl-(top|bottom)', l): return 'A'
    if re.search(r'\.pl-(panel|card)', l): return 'D'
    return '-'
out, n = [], 0
for l in open(f, encoding='utf-8'):
    if '.pl-root' in l and group(l) != '-':
        same = group(l) == g
        if (mode == 'drop') == same: n += 1; continue
    out.append(l)
open(f, 'w', encoding='utf-8').writelines(out)
print(mode, g, 'removed', n, 'rules')
P
git diff --stat HEAD -- web | tail -3
