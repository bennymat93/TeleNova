#!/usr/bin/env python3
"""V10 (track I): the checks of the iOS app that run WITHOUT a Mac (Windows / Linux, node + PyYAML).

    python ios-app/Tests/check.py

1. project.yml parses, every path a target names exists (except build/*, made by build.sh prepare), the test target
   compiles only pure files (no UIKit import in them);
2. Resources/bridge.js: node --check, then Tests/t_bridge_device.js (the device part in a fake page);
3. Tests/device_sample.json parses and has the Android profile's fields;
4. Swift sources: balanced (), [], {} outside strings and comments - a cheap guard against a broken edit, not a compiler.
Compiling and the XCTest run need Xcode: ./build.sh test on a Mac.
"""
import json
import os
import re
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
APP = os.path.dirname(HERE)
fails = []


def check(ok, what):
    print(("ok   " if ok else "FAIL ") + what)
    if not ok:
        fails.append(what)


def project():
    try:
        import yaml
    except ImportError:
        check(False, "PyYAML missing (pip install pyyaml)")
        return
    with open(os.path.join(APP, "project.yml"), encoding="utf-8") as f:
        d = yaml.safe_load(f)
    targets = d.get("targets", {})
    check("TeleNova" in targets and "info" in targets["TeleNova"], "project.yml: app target with its Info.plist keys")
    for name, t in targets.items():
        for s in t.get("sources", []):
            p = s["path"] if isinstance(s, dict) else s
            if p.startswith("build/"):
                continue
            check(os.path.exists(os.path.join(APP, p)), "project.yml: %s source %s exists" % (name, p))
    tt = targets.get("TeleNovaTests")
    check(bool(tt) and tt.get("type") == "bundle.unit-test", "project.yml: unit-test target")
    for s in (tt or {}).get("sources", []):
        p = os.path.join(APP, s["path"])
        if p.endswith(".swift") and "/Sources/" in p.replace("\\", "/"):
            with open(p, encoding="utf-8") as f:
                src = f.read()
            check(not re.search(r"^import (UIKit|WebKit|AVFoundation|GameController)", src, re.M),
                  "test target: %s is pure (Foundation only)" % s["path"])


def node(args, what):
    r = subprocess.run(["node"] + args, capture_output=True, text=True)
    out = (r.stdout + r.stderr).strip()
    check(r.returncode == 0, what + (": " + out.splitlines()[-1] if out else ""))


def sample():
    with open(os.path.join(HERE, "device_sample.json"), encoding="utf-8") as f:
        d = json.load(f)
    keys = ["v", "type", "cls", "tv", "confidence", "input", "inputs", "form", "folded", "scale", "touchMin", "screen",
            "safe", "insets", "policy", "reasons", "build"]
    check(d.get("v") == 1 and all(k in d for k in keys), "device_sample.json: the Android profile's fields, v 1")


def balanced(path):
    s = open(path, encoding="utf-8").read()
    # strip string literals and comments in ONE left-to-right pass ("http://" is not a comment), keeping line breaks
    tok = re.compile(r'"""[\s\S]*?"""|"(?:\\.|[^"\\\n])*"|//[^\n]*|/\*[\s\S]*?\*/')
    s = tok.sub(lambda m: "\n" * m.group(0).count("\n"), s)
    pairs, stack = {")": "(", "]": "[", "}": "{"}, []
    for i, ch in enumerate(s):
        if ch in "([{":
            stack.append((ch, i))
        elif ch in ")]}":
            if not stack or stack.pop()[0] != pairs[ch]:
                print("     unbalanced %r near line %d" % (ch, s[:i].count("\n") + 1))
                return False
    if stack:
        print("     unclosed %r from line %d" % (stack[-1][0], s[:stack[-1][1]].count("\n") + 1))
    return not stack


def main():
    project()
    node(["--check", os.path.join(APP, "Resources", "bridge.js")], "bridge.js syntax")
    node([os.path.join(HERE, "t_bridge_device.js")], "t_bridge_device.js")
    node([os.path.join(HERE, "t_bridge_player.js")], "t_bridge_player.js")
    # 11.4.0: the Mac app has the same player contract (mac-app/Resources/bridge.js) and Swift sources
    mac = os.path.join(os.path.dirname(APP), "mac-app")
    node(["--check", os.path.join(mac, "Resources", "bridge.js")], "mac bridge.js syntax")
    node([os.path.join(HERE, "t_bridge_player.js"), os.path.join(mac, "Resources", "bridge.js")], "t_bridge_player.js (mac)")
    for n in sorted(os.listdir(os.path.join(mac, "Sources"))):
        if n.endswith(".swift"):
            check(balanced(os.path.join(mac, "Sources", n)), "brackets balanced: mac-app/Sources/" + n)
    for p in (os.path.join(APP, "VERSION"), os.path.join(mac, "VERSION")):
        check(open(p).read().strip() == open(os.path.join(APP, "VERSION")).read().strip(), "one version: " + p)
    sample()
    for d in ("Sources", "Tests"):
        for n in sorted(os.listdir(os.path.join(APP, d))):
            if n.endswith(".swift"):
                check(balanced(os.path.join(APP, d, n)), "brackets balanced: %s/%s" % (d, n))
    print("%d failed" % len(fails) if fails else "all checks passed")
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main())
