#!/usr/bin/env python3
"""V10 (track I): the checks of the iOS app that run WITHOUT a Mac (Windows / Linux, node + PyYAML).

    python ios-app/Tests/check.py

1. project.yml parses, every path a target names exists (except build/*, made by build.sh prepare), the test target
   compiles only pure files (no UIKit import in them);
2. Resources/bridge.js: node --check, then Tests/t_bridge_device.js (the device part in a fake page);
3. Tests/device_sample.json parses and has the Android profile's fields;
4. Swift sources: balanced (), [], {} outside strings and comments - a cheap guard against a broken edit, not a compiler.
5. 11.5 phone remote host: Tests/t_bridge_remote.js (iOS + Mac bridge.js), the Info.plist keys (local network, Bonjour),
   both apps compile RemoteHost.swift + RemoteProto.swift and both controllers register the tnRemote handler,
   tests/remote/fake_host.test.mjs (protocol fixtures + fake TV host end to end) and tests/remote/agent.test.mjs.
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


def remote(mac):
    """11.5 phone remote host (docs/PHONE_REMOTE.md 1.11)."""
    try:
        import yaml
    except ImportError:
        return
    for app, target, srcs in ((APP, "TeleNova", ["Sources"]),
                              (mac, "BNStream", ["../ios-app/Sources/RemoteHost.swift", "../ios-app/Sources/RemoteProto.swift"])):
        with open(os.path.join(app, "project.yml"), encoding="utf-8") as f:
            d = yaml.safe_load(f)
        t = d.get("targets", {}).get(target) or next(iter(d.get("targets", {}).values()))
        info = t.get("info", {}).get("properties", {})
        name = os.path.basename(app)
        check(bool(info.get("NSLocalNetworkUsageDescription")), name + ": NSLocalNetworkUsageDescription")
        check("_telenova._tcp" in (info.get("NSBonjourServices") or []), name + ": NSBonjourServices _telenova._tcp")
        check((info.get("NSAppTransportSecurity") or {}).get("NSAllowsLocalNetworking") is True, name + ": NSAllowsLocalNetworking")
        paths = [s["path"] if isinstance(s, dict) else s for s in t.get("sources", [])]
        check(all(p in paths for p in srcs), name + ": target compiles the remote host sources")
    tt = yaml.safe_load(open(os.path.join(APP, "project.yml"), encoding="utf-8"))["targets"].get("TeleNovaTests", {})
    tp = [s["path"] for s in tt.get("sources", [])]
    check("Sources/RemoteProto.swift" in tp and "Tests/RemoteProtoTests.swift" in tp, "test target: RemoteProto + its tests")
    for p in (os.path.join(APP, "Sources", "WebViewController.swift"), os.path.join(mac, "Sources", "MacWebController.swift")):
        src = open(p, encoding="utf-8").read()
        check('name: "tnRemote"' in src and "RemoteHost.shared.attach(" in src and "RemoteHost.shared.fromPage(" in src,
              os.path.basename(p) + ": tnRemote handler wired")
    src = open(os.path.join(APP, "Sources", "RemoteProto.swift"), encoding="utf-8").read()
    check(not re.search(r"^import (UIKit|WebKit|AppKit|Network)", src, re.M), "RemoteProto.swift is pure")
    fx = json.load(open(os.path.join(os.path.dirname(APP), "tests", "remote", "protocol_fixtures.json"), encoding="utf-8"))
    check(fx.get("version") == 1 and fx.get("service") == "_telenova._tcp" and fx["ports"] == [47900, 47909],
          "protocol_fixtures.json: v1, service, ports match RemoteProto.swift")
    for n in ("47900", "47909", "_telenova._tcp", "256 * 1024", "maxControllers = 4"):
        check(n in src, "RemoteProto.swift constant " + n)


def main():
    project()
    node(["--check", os.path.join(APP, "Resources", "bridge.js")], "bridge.js syntax")
    node([os.path.join(HERE, "t_bridge_device.js")], "t_bridge_device.js")
    node([os.path.join(HERE, "t_bridge_player.js")], "t_bridge_player.js")
    # 11.4.0: the Mac app has the same player contract (mac-app/Resources/bridge.js) and Swift sources
    mac = os.path.join(os.path.dirname(APP), "mac-app")
    node(["--check", os.path.join(mac, "Resources", "bridge.js")], "mac bridge.js syntax")
    node([os.path.join(HERE, "t_bridge_player.js"), os.path.join(mac, "Resources", "bridge.js")], "t_bridge_player.js (mac)")
    # 11.18.0: the sleep watch's sensor and the VPN question, in both apps
    node([os.path.join(HERE, "t_bridge_sleep.js")], "t_bridge_sleep.js")
    node([os.path.join(HERE, "t_bridge_sleep.js"), os.path.join(mac, "Resources", "bridge.js")], "t_bridge_sleep.js (mac)")
    for a, c in ((APP, "WebViewController.swift"), (mac, "MacWebController.swift")):
        y = open(os.path.join(a, "project.yml"), encoding="utf-8").read()
        check("NSBluetoothAlwaysUsageDescription" in y, os.path.basename(a) + ": NSBluetoothAlwaysUsageDescription")
        src = open(os.path.join(a, "Sources", c), encoding="utf-8").read()
        check(all('case "%s"' % o in src for o in ("hrStart", "hrStop", "vpn")), c + ": hrStart, hrStop, vpn answered")
    for n in sorted(os.listdir(os.path.join(mac, "Sources"))):
        if n.endswith(".swift"):
            check(balanced(os.path.join(mac, "Sources", n)), "brackets balanced: mac-app/Sources/" + n)
    for p in (os.path.join(APP, "VERSION"), os.path.join(mac, "VERSION")):
        check(open(p).read().strip() == open(os.path.join(APP, "VERSION")).read().strip(), "one version: " + p)
    sample()
    node([os.path.join(HERE, "t_bridge_remote.js")], "t_bridge_remote.js")
    node([os.path.join(HERE, "t_bridge_remote.js"), os.path.join(mac, "Resources", "bridge.js")], "t_bridge_remote.js (mac)")
    remote(mac)
    tests = os.path.join(os.path.dirname(APP), "tests", "remote")
    node([os.path.join(tests, "fake_host.test.mjs")], "tests/remote/fake_host.test.mjs")
    node([os.path.join(tests, "agent.test.mjs")], "tests/remote/agent.test.mjs")
    for d in ("Sources", "Tests"):
        for n in sorted(os.listdir(os.path.join(APP, d))):
            if n.endswith(".swift"):
                check(balanced(os.path.join(APP, d, n)), "brackets balanced: %s/%s" % (d, n))
    print("%d failed" % len(fails) if fails else "all checks passed")
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main())
