"""The tail of a log as one ::error:: annotation, readable from the check run without the Actions log page.

    python android/ci/annotate.py <log> <title>
"""
import sys

with open(sys.argv[1], encoding="utf-8", errors="replace") as f:
    lines = f.read().splitlines()
keep = [l for l in lines if any(k in l for k in ("FAIL", "error", "Error", "What went wrong", "wrong:", "> ", "Exception"))][-25:]
tail = keep + ["--- last lines ---"] + lines[-25:]
text = "\n".join(tail)[-6000:]
text = text.replace("%", "%25").replace("\r", "").replace("\n", "%0A")
print("::error title=%s::%s" % (sys.argv[2], text))
