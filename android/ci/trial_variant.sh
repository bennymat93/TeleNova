#!/bin/sh
# TRIAL ONLY (reverted right after): grad* = as committed; nobars = also without the bars' new geometry
set -e
case "$1" in
  nobars*) grep -vE '\.pl-root.*\.pl-(top|bottom)[^a-z]' web/cinema.css > c.tmp; mv c.tmp web/cinema.css ;;
esac
git diff --stat HEAD -- web | tail -3
