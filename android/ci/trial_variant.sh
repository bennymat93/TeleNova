#!/bin/sh
# TRIAL ONLY (reverted right after): one small change of web/ per emulator job, to find what hangs the Android 15 phone
set -e
case "$1" in
  same1|same2) ;;
  nocss) : > web/cinema.css ;;
  nojs) : > web/cinema.js ;;
  noplayer) grep -v '\.pl-root' web/cinema.css > c.tmp; mv c.tmp web/cinema.css ;;
  nofonts) grep -v '@font-face' web/cinema.css > c.tmp; mv c.tmp web/cinema.css; sed -i 's/Heebo-he.woff2/Rubik-Regular.woff2/' web/theme.js ;;
  base1|base2) git fetch -q --depth 1 origin 77ffd9f1884cb04f3bcd0122a7fe11647a279724; rm -rf web; git checkout -q FETCH_HEAD -- web ;;
esac
git diff --stat HEAD -- web | tail -3
