"""12.0: every kind of file people have, played inside the app's one player on an emulator (called by smoke.py).

The files are made by ios-app/make_samples.sh (the same set as the iPhone and Mac play tests) and served from the CI
machine through `adb reverse`, with Range answers like a real host. A file plays when the clock of the player moves past
1.5 s; how long it took to start is measured too. Run alone with a device attached: smoke.py <apk> <report> --bundled.
"""
import http.server, json, os, re, threading, time

PORT = 8099
MIME = {"mp4": "video/mp4", "mkv": "video/x-matroska", "webm": "video/webm", "mp3": "audio/mpeg", "m4a": "audio/mp4"}
# what a file must do on every emulator; the others are measured and reported (a codec the emulator's CPU cannot keep up with)
MUST = ("mp4_h264_aac.mp4", "mkv_h264_aac.mkv", "mkv_h264_ac3.mkv", "mkv_h264_eac3.mkv", "mkv_h264_dts.mkv", "mkv_h264_truehd.mkv",
        "mkv_hevc_eac3.mkv", "mkv_h264_subs_he.mkv", "avi_mpeg4_mp3.avi", "avi_xvid_ac3.avi", "ts_h264_aac.ts", "webm_vp9_opus.webm",
        "wmv_wmv2_wma.wmv", "mpg_mpeg2_mp2.mpg", "flv_h264_aac.flv", "audio.mp3", "audio.flac")


def handler(folder):
    class H(http.server.BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def log_message(self, *a):
            pass

        def do_HEAD(self):
            self.do_GET(True)

        def do_GET(self, head=False):
            path = os.path.join(folder, os.path.basename(self.path.split("?")[0]))
            if not os.path.isfile(path):
                self.send_response(404)
                self.send_header("Content-Length", "0")
                self.end_headers()
                return
            size = os.path.getsize(path)
            a, b = 0, size - 1
            m = re.match(r"bytes=(\d*)-(\d*)$", self.headers.get("Range", ""))
            if m and m.group(1):
                a, b = int(m.group(1)), min(size - 1, int(m.group(2) or size - 1))
            elif m and m.group(2):
                a = max(0, size - int(m.group(2)))
            if a >= size:
                self.send_response(416)
                self.send_header("Content-Range", "bytes */%d" % size)
                self.send_header("Content-Length", "0")
                self.end_headers()
                return
            self.send_response(206 if m else 200)
            self.send_header("Content-Type", MIME.get(path.rsplit(".", 1)[-1], "application/octet-stream"))
            self.send_header("Accept-Ranges", "bytes")
            self.send_header("Access-Control-Allow-Origin", "*")
            self.send_header("Access-Control-Expose-Headers", "Content-Range, Content-Length, Accept-Ranges")
            self.send_header("Content-Length", str(b - a + 1))
            if m:
                self.send_header("Content-Range", "bytes %d-%d/%d" % (a, b, size))
            self.end_headers()
            if head:
                return
            with open(path, "rb") as f:
                f.seek(a)
                try:
                    self.wfile.write(f.read(b - a + 1))
                except OSError:
                    pass                                   # the player asked for another place

        def do_OPTIONS(self):
            self.send_response(204)
            for k, v in (("Access-Control-Allow-Origin", "*"), ("Access-Control-Allow-Headers", "*"), ("Content-Length", "0")):
                self.send_header(k, v)
            self.end_headers()
    return H


JS = """
const n = %s, wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
const P = await TN.provider('player'), r = {file: n, t: 0, start: 0, native: false, text: ''}, t0 = Date.now();
P.open({url: 'http://127.0.0.1:%d/' + n, title: n});
for (let i = 0; i < 150; i++) {
  await wait(200);
  const v = document.querySelector('.pl-video'), root = document.getElementById('pl-root') || document.querySelector('.pl-root');
  if (v && v.currentTime > r.t) { if (!r.start && v.currentTime > 0.05) r.start = Date.now() - t0; r.t = v.currentTime; }
  if (document.documentElement.classList.contains('nplay')) r.native = true;
  const card = root && root.querySelector('.pl-card');
  if (card && !card.hidden && card.offsetParent) { r.text = (card.innerText || '').replace(/\\s+/g, ' ').slice(0, 160); break; }
  if (r.t > 2) break;
}
r.t = Math.round(r.t * 10) / 10; r.plays = r.t > 1.5;
try { P.close(); } catch (e) { r.close = String(e); }
await wait(600);
return r;
"""


LIMIT = 900       # seconds for all the files together: a page that stops answering must not eat the job


def run(page, adb, folder, check, pkg):
    names = [n for n in json.load(open(os.path.join(folder, "index.json"))) if os.path.isfile(os.path.join(folder, n))]
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", PORT), handler(folder))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    out, end, late = [], time.time() + LIMIT, []
    # 12.0.0: libVLC opens the kinds nothing else here can; a 32-bit x86 install has none (app/build.gradle), and must
    # say so on the page and stay open
    vlc = adb("shell", "getprop", "ro.product.cpu.abi", check=False).strip() != "x86"
    must = [n for n in MUST if vlc or not n.startswith("wmv_")]
    pid = lambda: adb("shell", "pidof", pkg, check=False).strip()
    first = pid()
    try:
        adb("reverse", "tcp:%d" % PORT, "tcp:%d" % PORT)
        for n in names:
            if time.time() > end:
                late.append(n)
                continue
            r = page.js(JS % (json.dumps(n), PORT), 45)
            r = r if isinstance(r, dict) else {"answer": r}
            r["file"] = n
            out.append(r)
            print("  file %-26s %s %s ms%s %s" % (n, "plays" if r.get("plays") else "NO", r.get("start"), " app" if r.get("native") else " page", r.get("text") or r.get("__err") or ""), flush=True)
    finally:
        srv.shutdown()
        adb("reverse", "--remove", "tcp:%d" % PORT, check=False)
    last = pid()
    check("file types: the app stayed open through all of them", bool(first) and first == last, {"pid": [first, last]})
    if late:
        check("file types: every file had its turn", False, {"not tried": late})
    bad = [r for r in out if not r.get("plays")]
    check("file types: all the common kinds play (%d of %d kinds)" % (len(out) - len(bad), len(out)),
          not [r for r in bad if r["file"] in must], {"no": [[r["file"], r.get("text") or r.get("__err") or r.get("t")] for r in bad]})
    ms = sorted(r["start"] for r in out if r.get("plays") and r.get("start"))
    return {"files": out, "startMs": {"median": ms[len(ms) // 2] if ms else 0, "worst": ms[-1] if ms else 0}}
