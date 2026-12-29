# -*- coding: utf-8 -*-
"""Weeks (rounded up, at least 1) since the build date of the manifest.json on stdin: scales catalog.yml's size limit."""
import calendar
import json
import sys
import time


def weeks(manifest, now=None):
    try:
        then = calendar.timegm(time.strptime(manifest['build'], '%Y-%m-%dT%H:%M:%SZ'))
    except (KeyError, TypeError, ValueError):
        return 1
    secs = int(time.time() if now is None else now) - then
    return max(1, int(-(-secs // (7 * 86400))))


if __name__ == '__main__':
    try:
        man = json.load(sys.stdin)
    except ValueError:
        man = {}
    print(weeks(man))
