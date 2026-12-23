"""python src/tools/pc_server/test_hafind.py - Home Assistant discovery on the tailnet (hafind.py) with fakes."""
import json
import os
import socket
import sys
import threading
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import hafind  # noqa: E402

ST = {'Self': {'HostName': 'pc', 'DNSName': 'pc.tailabc.ts.net.', 'TailscaleIPs': ['100.64.0.1', 'fd7a::1'], 'Online': True},
      'Peer': {'k1': {'HostName': 'tvbox', 'DNSName': 'tvbox.tailabc.ts.net.', 'TailscaleIPs': ['100.64.0.7'], 'Online': True},
               'k2': {'HostName': 'phone', 'DNSName': 'phone.tailabc.ts.net.', 'TailscaleIPs': ['100.64.0.9'], 'Online': True},
               'k3': {'HostName': 'old', 'DNSName': 'old.tailabc.ts.net.', 'TailscaleIPs': ['100.64.0.5'], 'Online': False}}}


def fake_get(ip, port, scheme, path, socks=None):
    if ip == '100.64.0.7' and port == 8123 and scheme == 'http':
        if path == '/manifest.json':
            return 200, b'{"name":"Home Assistant","short_name":"Assistant"}'
    if ip == '100.64.0.9' and port == 443 and path == '/api/':
        return 401, b''
    if ip == '100.64.0.1':
        raise OSError('refused')
    return 404, b''


class HaFindTest(unittest.TestCase):
    def test_hosts_online_ipv4(self):
        hs = hafind.hosts(ST)
        self.assertEqual([h['ip'] for h in hs], ['100.64.0.1', '100.64.0.7', '100.64.0.9'])
        self.assertEqual(hs[1]['dns'], 'tvbox.tailabc.ts.net')

    def test_find(self):
        r = hafind.find(ST, fake_get, None)
        self.assertEqual(r['peers'], 3)
        self.assertEqual(r['found'][0], {'url_ip': 'http://100.64.0.7:8123', 'url_dns': 'http://tvbox.tailabc.ts.net:8123', 'host': 'tvbox'})
        self.assertEqual(r['found'][1]['url_ip'], 'https://100.64.0.9')
        self.assertEqual(len(r['found']), 2)

    def test_status_from_cli(self):
        os.environ['TAILSCALE_EXE'] = 'ts-fake'
        try:
            seen = []
            st = hafind.status(lambda cmd: seen.append(cmd) or json.dumps(ST))
            self.assertEqual(seen[0][:1], ['ts-fake'])
            self.assertIn('k1', st['Peer'])
            self.assertEqual(hafind.status(lambda cmd: 'garbage'), {})
        finally:
            del os.environ['TAILSCALE_EXE']

    def test_cache(self):
        n = []
        f = lambda: n.append(1) or {'found': [{'url_ip': 'http://100.64.0.7:8123'}], 'at': 0, 'peers': 1}  # noqa: E731  # 11.6.0: a found answer
        hafind._cache.update(at=0, body=None)
        hafind.cached(finder=f, now=1000)
        hafind.cached(finder=f, now=1000 + 300)
        self.assertEqual(len(n), 1)
        hafind.cached(finder=f, now=1000 + 700)
        hafind.cached(True, finder=f, now=1000 + 701)
        self.assertEqual(len(n), 3)

    def test_cache_empty_is_short(self):
        # 11.6.0: "nothing found" is asked again after CACHE_EMPTY_S, a found answer is kept CACHE_S
        n = []
        f = lambda: n.append(1) or {'found': [], 'at': 0, 'peers': 0}  # noqa: E731
        hafind._cache.update(at=0, body=None)
        hafind.cached(finder=f, now=5000)
        hafind.cached(finder=f, now=5000 + hafind.CACHE_EMPTY_S - 1)
        self.assertEqual(len(n), 1)
        hafind.cached(finder=f, now=5000 + hafind.CACHE_EMPTY_S + 1)
        self.assertEqual(len(n), 2)
        g = lambda: n.append(1) or {'found': [{'url_ip': 'http://100.64.0.7:8123'}], 'at': 0, 'peers': 1}  # noqa: E731
        hafind.cached(True, finder=g, now=6000)
        hafind.cached(finder=f, now=6000 + hafind.CACHE_EMPTY_S + 60)
        self.assertEqual(len(n), 3)
        hafind._cache.update(at=0, body=None)

    def test_socks_and_http(self):
        """a real tiny SOCKS5 proxy + HTTP server on localhost: the GET goes through the proxy."""
        web = socket.socket(); web.bind(('127.0.0.1', 0)); web.listen(1)
        px = socket.socket(); px.bind(('127.0.0.1', 0)); px.listen(1)
        wport = web.getsockname()[1]

        def serve_web():
            c, _ = web.accept(); c.recv(4096)
            c.sendall(b'HTTP/1.0 200 OK\r\n\r\n{"name": "Home Assistant"}'); c.close()

        def serve_px():
            c, _ = px.accept()
            c.recv(3); c.sendall(b'\x05\x00')
            req = c.recv(10)
            port = int.from_bytes(req[8:10], 'big')
            c.sendall(b'\x05\x00\x00\x01\x00\x00\x00\x00\x00\x00')
            u = socket.create_connection(('127.0.0.1', port))
            u.sendall(c.recv(4096)); data = u.recv(4096); c.sendall(data); c.close(); u.close()
        for fn in (serve_web, serve_px):
            threading.Thread(target=fn, daemon=True).start()
        self.assertTrue(hafind.is_ha('127.0.0.1', wport, 'http', px.getsockname()))
        web.close(); px.close()

    def test_handle(self):
        class H(object):
            path = '/ha/find'
            def _guard(self): return True
            def _send(self, code, body): self.code, self.body = code, body
        hafind._cache.update(at=10 ** 12, body={'found': [1], 'at': 1, 'peers': 1})
        h = H(); hafind.handle(h)
        self.assertEqual((h.code, h.body['found']), (200, [1]))
        hafind._cache.update(at=0, body=None)

    def test_status_hebrew_names_any_codepage(self):
        # 23/12: `tailscale status --json` is UTF-8; it was read in the PC's code page (cp1255 / cp1252), so a device
        # with a Hebrew name made every read fail and nothing was found
        st = {'Self': ST['Self'], 'Peer': {'k1': dict(ST['Peer']['k1'], HostName='\u05d4\u05de\u05d7\u05e9\u05d1 \u05e9\u05dc\u05da')}}
        raw = json.dumps(st, ensure_ascii=False).encode('utf-8')

        class R:
            stdout = raw

        real_run, real_cmds = hafind.subprocess.run, hafind._tailscale_cmds

        def fake_run(cmd, **kw):
            self.assertFalse(kw.get('text') or kw.get('universal_newlines') or kw.get('encoding'), 'decoded by the code page')
            return R()
        hafind.subprocess.run, hafind._tailscale_cmds = fake_run, lambda: [['tailscale']]
        try:
            got = hafind.status()
        finally:
            hafind.subprocess.run, hafind._tailscale_cmds = real_run, real_cmds
        self.assertEqual(got['Peer']['k1']['HostName'], '\u05d4\u05de\u05d7\u05e9\u05d1 \u05e9\u05dc\u05da')
        self.assertEqual([h['ip'] for h in hafind.hosts(got)], ['100.64.0.1', '100.64.0.7'])
        # and what text=True did on a Hebrew Windows: the same bytes are not cp1255 text
        with self.assertRaises(UnicodeDecodeError):
            raw.decode('cp1255')


if __name__ == '__main__':
    unittest.main()
