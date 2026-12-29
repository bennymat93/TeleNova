#!/bin/sh
# TRIAL ONLY (reverted right after): fix* = as committed; nopad / padonly = one half of the old rules back on the phone;
# base* = the web/ of 11.16.1
set -e
P='html:root:root:root:root[data-ui="v10"][data-shell="phone"] .pl-root'
case "$1" in
  fix*) ;;
  nopad) printf '%s\n' "$P .pl-top{background:linear-gradient(to bottom,rgba(0,0,0,.72) 0%,rgba(0,0,0,.42) 45%,rgba(0,0,0,.14) 78%,rgba(0,0,0,0) 100%)}" "$P:not(.pl-embed-basic) .pl-bottom{background:linear-gradient(to top,rgba(0,0,0,.86) 0%,rgba(0,0,0,.66) 38%,rgba(0,0,0,.3) 72%,rgba(0,0,0,0) 100%)}" >> web/cinema.css ;;
  padonly) echo "$P .pl-top{padding-bottom:44px}" >> web/cinema.css ;;
  base*) git fetch -q --depth 1 origin 77ffd9f1884cb04f3bcd0122a7fe11647a279724; rm -rf web; git checkout -q FETCH_HEAD -- web ;;
esac
git diff --stat HEAD -- web | tail -3
