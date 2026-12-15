"""Signed release APK without PowerShell (build.ps1 hangs on some PCs).

    python android\\build_release.py 10.0.2            (web/ from the last commit, like -Committed)
    python android\\build_release.py 10.0.2 --dry-run  (only checks, builds nothing)
    python android/build_release.py next             (one above apk/version.json; also on Linux / GitHub Actions)

Same steps as build.ps1 -Version X.Y.Z -Committed, but no gh call (the version is given).
The signing key is never read here: Gradle takes it from %USERPROFILE%\\.telenova-keys\\keystore.properties
or the TN_KEYSTORE_* / TN_KEY_PROPS environment (see app/build.gradle).
"""
import hashlib, json, os, re, shutil, subprocess, sys, zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)


def die(msg):
    print("ERROR: " + msg)
    sys.exit(1)


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    dry = "--dry-run" in sys.argv
    pub = os.path.join(ROOT, "apk", "version.json")
    if args == ["next"] and os.path.exists(pub):              # 10.0.7: the patch number after the published APK
        with open(pub, encoding="utf-8") as f:
            pmaj, pmin, ppat = map(int, json.load(f)["versionName"].split("."))
        args = ["%d.%d.%d" % (pmaj, pmin, ppat + 1)]
        # 11.0: a web version above the published APK names the app too (web 11.0.0 -> APK 11.0.0, not 10.0.9)
        wv = re.search(r"WEB_VERSION\s*=\s*'(\d+)\.(\d+)\.(\d+)'", open(os.path.join(ROOT, "web", "version.js"), encoding="utf-8").read())
        if wv and tuple(map(int, wv.groups())) > (pmaj, pmin, ppat):
            args = ["%s.%s.%s" % wv.groups()]
        # 11.4.0: a new series in android/VERSION (e.g. 11.4 over a published 11.0.x) starts at <series>.0
        try:
            sm = re.match(r"^\s*(\d+)\.(\d+)", open(os.path.join(HERE, "VERSION"), encoding="utf-8").read())
        except OSError:
            sm = None
        if sm:
            first = (int(sm.group(1)), int(sm.group(2)), 0)
            cur = tuple(map(int, args[0].split(".")))
            if first > cur:
                args = ["%d.%d.%d" % first]
    if len(args) != 1 or not re.match(r"^\d+\.\d+\.\d+$", args[0]):
        die("usage: python android\\build_release.py X.Y.Z|next [--dry-run]")
    major, minor, patch = map(int, args[0].split("."))
    vname, vcode = args[0], major * 10000 + minor * 100 + patch
    print("Version %s (code %d)" % (vname, vcode), flush=True)

    if os.path.exists(pub):
        with open(pub, encoding="utf-8") as f:
            pcode = int(json.load(f)["versionCode"])
        if vcode <= pcode:
            die("versionCode %d is not greater than the published %d (apk/version.json)" % (vcode, pcode))

    home = os.environ.get("USERPROFILE", os.path.expanduser("~"))
    key_given = (os.environ.get("TN_KEYSTORE_FILE")
                 or (os.environ.get("TN_KEY_PROPS") and os.path.exists(os.environ["TN_KEY_PROPS"]))
                 or os.path.exists(os.path.join(home, ".telenova-keys", "keystore.properties")))
    if not key_given:
        die("the release key is missing (%USERPROFILE%\\.telenova-keys\\keystore.properties)")

    env = dict(os.environ)
    win = os.name == "nt"
    if win:
        env.setdefault("JAVA_HOME", r"C:\Program Files\Android\Android Studio\jbr")
    java = os.path.join(env.get("JAVA_HOME", ""), "bin", "java.exe" if win else "java")
    if not os.path.exists(java):
        die("Java not found in JAVA_HOME (%s) - install Android Studio" % env.get("JAVA_HOME", ""))
    sdk = env.get("ANDROID_HOME") or os.path.join(env.get("LOCALAPPDATA", ""), "Android", "Sdk")
    lp = os.path.join(HERE, "local.properties")
    if not os.path.exists(lp):
        with open(lp, "w", encoding="ascii") as f:
            f.write("sdk.dir=" + sdk.replace("\\", "/").replace(":", "\\:") + "\n")
    print("Checks OK", flush=True)
    if dry:
        return

    gfile = os.path.join(HERE, "app", "build.gradle")
    with open(gfile, encoding="utf-8") as f:
        g = f.read()
    g = re.sub(r"versionCode \d+", "versionCode %d" % vcode, g)
    g = re.sub(r"versionName '[^']*'", "versionName '%s'" % vname, g)
    with open(gfile, "w", encoding="utf-8", newline="") as f:
        f.write(g)

    build_root = env.get("TN_BUILD_DIR") or os.path.join(home, ".telenova-build")
    tmp = os.path.join(build_root, "web-committed")
    shutil.rmtree(tmp, ignore_errors=True)
    os.makedirs(tmp)
    zpath = os.path.join(tmp, "web.zip")
    print("Copying web/ from the last commit...", flush=True)
    subprocess.check_call(["git", "-C", ROOT, "archive", "--format=zip", "-o", zpath, "HEAD", "web"])
    with zipfile.ZipFile(zpath) as z:
        z.extractall(tmp)
    os.remove(zpath)
    web_dir = os.path.join(tmp, "web")
    env["TN_WEB_DIR"] = web_dir

    print("Gradle assembleRelease (first run can take 5-10 minutes)...", flush=True)
    gradle = ["cmd", "/c", "gradlew.bat"] if win else ["sh", "./gradlew"]
    rc = subprocess.call(gradle + ["--console=plain", "--no-daemon", "assembleRelease"],
                         cwd=HERE, env=env, stdin=subprocess.DEVNULL)
    if rc != 0:
        die("Gradle failed (%d)" % rc)

    apk = os.path.join(build_root, "app", "outputs", "apk", "release", "app-release.apk")
    out = os.path.join(ROOT, "apk")
    os.makedirs(out, exist_ok=True)
    dst = os.path.join(out, "TeleNova.apk")
    shutil.copyfile(apk, dst)
    with open(os.path.join(web_dir, "version.js"), encoding="utf-8") as f:
        m = re.search(r"WEB_VERSION\s*=\s*'([^']+)'", f.read())
    web = m.group(1) if m else ""
    h = hashlib.sha256()
    with open(dst, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    data = {"versionName": vname, "versionCode": vcode, "webVersion": web,
            "file": "TeleNova.apk", "sha256": h.hexdigest()}
    with open(os.path.join(out, "version.json"), "w", encoding="utf-8", newline="\n") as f:
        f.write(json.dumps(data) + "\n")
    print("OK: apk/TeleNova.apk  (app %s, web %s)" % (vname, web))


if __name__ == "__main__":
    main()
