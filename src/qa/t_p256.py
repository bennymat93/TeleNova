# -*- coding: utf-8 -*-
"""7.0.1: pure-Python P-256 ECDH (nova p256.py) - RFC 5903 8.1 vectors + the WebCrypto byte formats, on-curve checks.
The same vectors are in data/xfer_vectors_kodi.json for the web test (WebCrypto must give the same bytes)."""
import importlib.util, io, json, os, sys
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8', errors='replace')
HERE = os.path.dirname(os.path.abspath(__file__))
sp = importlib.util.spec_from_file_location('p256', os.path.join(HERE, '..', 'plugin.video.nova', 'resources', 'lib', 'p256.py'))
p = importlib.util.module_from_spec(sp)
sp.loader.exec_module(p)
bad = []


def check(c, what):
    print(('ok   ' if c else 'FAIL ') + what)
    if not c:
        bad.append(what)


# RFC 5903 section 8.1 (ECDH with 256-bit random ECP group)
I = 0xC88F01F510D9AC3F70A292DAA2316DE544E9AAB8AFE84049C62A9C57862D1433
R = 0xC6EF9C5D78AE012A011164ACB397CE2088685D8F06BF9BE0B283AB46476BEE53
GI = '04dad0b65394221cf9b051e1feca5787d098dfe637fc90b9ef945d0c37725811805271a0461cdb8252d61f1c456fa3e59ab1f45b33accf5f58389e0577b8990bb3'
GR = '04d12dfb5289c8d4f81208b70270398c342296970a0bccb74c736fc7554494bf6356fbf3ca366cc23e8157854c13c58d6aac23f046ada30f8353e74f33039872ab'
Z = 'd6840f6b42f6edafd13116e0e12565202fef8e9ece7dce03812464d04b9442de'
check(p.public_of(I).hex() == GI, 'RFC 5903: g^i')
check(p.public_of(R).hex() == GR, 'RFC 5903: g^r')
check(p.shared(I, bytes.fromhex(GR)).hex() == Z and p.shared(R, bytes.fromhex(GI)).hex() == Z, 'RFC 5903: shared X both ways')
check(p.on_curve((p.GX, p.GY)), 'G on the curve')
check(p.mul(p.N, (p.GX, p.GY)) is None, 'n*G = infinity')
for name, raw in (('short', bytes.fromhex(GI)[:64]), ('compressed tag', b'\x02' + bytes.fromhex(GI)[1:]),
                  ('off curve', bytes.fromhex(GI)[:-1] + bytes([bytes.fromhex(GI)[-1] ^ 1])),
                  ('x >= p', b'\x04' + b'\xff' * 64)):
    try:
        p.shared(I, raw)
        check(False, 'bad point refused: %s' % name)
    except ValueError:
        check(True, 'bad point refused: %s' % name)
d1, y1 = p.keypair()
d2, y2 = p.keypair()
check(len(y1) == 65 and p.shared(d1, y2) == p.shared(d2, y1), 'random keypairs agree')
try:
    p.private_from(b'\x00' * 32)
    check(False, 'zero private key refused')
except ValueError:
    check(True, 'zero private key refused')
print('P256 TESTS OK' if not bad else 'P256 TESTS: %d problems' % len(bad))
sys.exit(1 if bad else 0)
