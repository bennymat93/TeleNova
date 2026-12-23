# -*- coding: utf-8 -*-
"""Find Home Assistant on the owner's tailnet, for the app's sign-in (web/ha.js) - on the PC subtitle server.

Canonical copy lives in the repo (src/tools/pc_server/hafind.py); the running server loads the copy next to
nova_subs.py (C:\\Users\\<user>\\kodi-build\\server\\hafind.py). Hook in nova_subs.py do_GET, first lines:

    if self.path.split('?')[0].rstrip('/') == '/ha/find':      # 11.4.4: Home Assistant on the tailnet (hafind.py)
        import hafind
        return hafind.handle(self)

  GET /ha/find[?fresh=1] -> {"found": [{"url_dns": "http://box.tailXXXX.ts.net:8123", "url_ip": "http://100.x.y.z:8123",
                             "host": "box"}], "at": <unix time>, "peers": <count probed>}
Reads `tailscale status --json` (TAILSCALE_EXE / TAILSCALE_SOCKET env, the per-user userspace install, or plain
`tailscale` on PATH), probes every online peer (and this PC) on 8123 (http) and 443 / 8443 (https) for Home Assistant
(/manifest.json names Home Assistant, or /api/ answers 401). Userspace Tailscale has no tun: peers are reached through
its SOCKS5 proxy (HAFIND_SOCKS, default 127.0.0.1:1055, used when it accepts a connection). Answer cached 10 minutes.
The server's guard (home network / tailnet / token) applies. No secrets: only tailnet addresses the caller can see anyway.
Python 3.8+, stdlib only.
"""
import json
import os
import shutil
import socket
import ssl
import struct
import subprocess
import threading
import time

CACHE_S = 600
CACHE_EMPTY_S = 30   # 11.6.0: "nothing found" is kept only briefly (see cached())
TIMEOUT = 2.0
PORTS = ((8123, 'http'), (443, 'https'), (8443, 'https'))
_cache = {'at': 0, 'body': None}
_lock = threading.Lock()


def _tailscale_cmds():
    exe = os.environ.get('TAILSCALE_EXE', '')
    sock = os.environ.get('TAILSCALE_SOCKET', '')
    out = []
    if exe:
        out.append([exe] + (['--socket=' + sock] if sock else []))
    local = os.environ.get('LOCALAPPDATA', '')
    user_exe = os.path.join(local, 'TailscaleUser', 'tailscale.exe') if local else ''
    if user_exe and os.path.isfile(user_exe):
        name = os.environ.get('USERNAME', '')
        out.append([user_exe, '--socket=\\\\.\\pipe\\tailscaled-user-' + name] if name else [user_exe])
    plain = shutil.which('tailscale')
    if plain:
        out.append([plain])
    return out


def status(run=None):
    """-> the parsed `tailscale status --json` ({} when none answers). run(cmd) -> stdout text (tests)."""
    def _run(cmd):
        # 23/12: the JSON is UTF-8. text=True read it in the PC's own code page (cp1255 on a Hebrew Windows, cp1252 on
        # an English one): a device with a Hebrew name on the tailnet ("ך" = bytes D7 9A, 0x9A has no cp1255 letter)
        # raised UnicodeDecodeError, every candidate failed and Home Assistant was never found
        r = subprocess.run(cmd, capture_output=True, timeout=8,
                           creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
        return (r.stdout or b'').decode('utf-8', 'replace')
    run = run or _run
    for base in _tailscale_cmds():
        try:
            j = json.loads(run(base + ['status', '--json']) or '{}')
            if isinstance(j, dict) and (j.get('Peer') or j.get('Self')):
                return j
        except Exception:  # noqa: BLE001 - next candidate
            continue
    return {}


def hosts(st):
    """-> [{"host", "dns", "ip"}] for this PC and every online peer with a 100.x address."""
    out = []
    nodes = [st.get('Self') or {}] + list((st.get('Peer') or {}).values())
    for i, p in enumerate(nodes):
        if not isinstance(p, dict) or (i and not p.get('Online')):
            continue
        ips = [a for a in (p.get('TailscaleIPs') or []) if a.count('.') == 3]
        if not ips:
            continue
        out.append({'host': str(p.get('HostName') or ''), 'dns': str(p.get('DNSName') or '').rstrip('.').lower(), 'ip': ips[0]})
    return out


def _socks_addr():
    v = os.environ.get('HAFIND_SOCKS', '127.0.0.1:1055')
    if not v or v == 'off':
        return None
    h, _, p = v.rpartition(':')
    try:
        socket.create_connection((h, int(p)), 0.5).close()
        return (h, int(p))
    except (OSError, ValueError):
        return None


def connect(ip, port, socks=None, timeout=TIMEOUT):
    """A TCP socket to ip:port, directly or through a SOCKS5 proxy (no auth)."""
    if not socks:
        return socket.create_connection((ip, port), timeout)
    s = socket.create_connection(socks, timeout)
    try:
        s.sendall(b'\x05\x01\x00')
        if s.recv(2) != b'\x05\x00':
            raise OSError('socks auth')
        s.sendall(b'\x05\x01\x00\x01' + socket.inet_aton(ip) + struct.pack('>H', port))
        rep = s.recv(10)
        if len(rep) < 2 or rep[1] != 0:
            raise OSError('socks connect')
        return s
    except Exception:
        s.close()
        raise


def get(ip, port, scheme, path, socks=None, timeout=TIMEOUT):
    """-> (status, body bytes) of a GET (HTTP/1.0, at most 64 KB read)."""
    s = connect(ip, port, socks, timeout)
    try:
        s.settimeout(timeout)
        if scheme == 'https':
            ctx = ssl.create_default_context()
            ctx.check_hostname = False
            ctx.verify_mode = ssl.CERT_NONE
            s = ctx.wrap_socket(s, server_hostname=None)
        s.sendall(('GET %s HTTP/1.0\r\nHost: %s:%d\r\nAccept: */*\r\nConnection: close\r\n\r\n' % (path, ip, port)).encode())
        data = b''
        while len(data) < 65536:
            c = s.recv(8192)
            if not c:
                break
            data += c
    finally:
        s.close()
    head, _, body = data.partition(b'\r\n\r\n')
    try:
        code = int(head.split(b' ', 2)[1])
    except (IndexError, ValueError):
        code = 0
    return code, body


def is_ha(ip, port, scheme, socks=None, getter=None):
    getter = getter or get
    try:
        code, body = getter(ip, port, scheme, '/manifest.json', socks)
        if code == 200 and b'home assistant' in body.lower():
            return True
        code, _ = getter(ip, port, scheme, '/api/', socks)
        return code == 401
    except Exception:  # noqa: BLE001 - not here
        return False


def find(st=None, getter=None, socks=False):
    """-> {"found": [...], "at", "peers"}; st / getter / socks injectable for tests (socks False = autodetect)."""
    st = status() if st is None else st
    if socks is False:
        socks = _socks_addr()
    hs = hosts(st)
    found, threads, lock = [], [], threading.Lock()

    def one(h, port, scheme):
        if is_ha(h['ip'], port, scheme, socks, getter):
            dflt = (scheme == 'https' and port == 443)
            tail = '' if dflt else ':%d' % port
            row = {'url_ip': '%s://%s%s' % (scheme, h['ip'], tail), 'url_dns': ('%s://%s%s' % (scheme, h['dns'], tail)) if h['dns'] else '',
                   'host': h['host'], '_k': (hs.index(h), [p for p, _ in PORTS].index(port))}
            with lock:
                found.append(row)
    for h in hs:
        for port, scheme in PORTS:
            t = threading.Thread(target=one, args=(h, port, scheme), daemon=True)
            t.start()
            threads.append(t)
    end = time.time() + TIMEOUT * 3 + 1
    for t in threads:
        t.join(max(0.0, end - time.time()))
    with lock:
        rows = sorted(found, key=lambda r: r['_k'])
    for r in rows:
        r.pop('_k', None)
    return {'found': rows, 'at': int(time.time()), 'peers': len(hs)}


def cached(fresh=False, finder=None, now=None):
    now = time.time() if now is None else now
    with _lock:
        # 11.6.0: an empty answer (Home Assistant or Tailscale not up yet, CLI not answering) was kept 10 minutes; the app
        # never asks fresh=1, so after the owner fixed it every sign-in still got "not found" until it ran out
        body = _cache['body']
        ttl = CACHE_S if (isinstance(body, dict) and body.get('found')) else CACHE_EMPTY_S
        if not fresh and body is not None and now - _cache['at'] < ttl:
            return body
    body = (finder or find)()
    with _lock:
        _cache['at'], _cache['body'] = now, body
    return body


def handle(h):
    """h = nova_subs.Handler. GET /ha/find."""
    if not h._guard():
        return None
    fresh = 'fresh=1' in (h.path.split('?', 1) + [''])[1]
    try:
        return h._send(200, cached(fresh))
    except Exception as e:  # noqa: BLE001
        return h._send(500, {'error': str(e)[:200], 'found': []})
