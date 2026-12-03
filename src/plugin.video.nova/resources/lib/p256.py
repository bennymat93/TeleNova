# -*- coding: utf-8 -*-
"""7.0.1: ECDH on NIST P-256 in pure Python (the Transfer & Sync tool, design_transfer B2). The web side uses
WebCrypto (`crypto.subtle` ECDH P-256, raw uncompressed points); both sides must agree byte for byte, so the
formats are the WebCrypto ones:
  public key = 65 bytes 0x04 || X(32) || Y(32)       (uncompressed SEC1)
  shared     = X coordinate of d*Q, 32 bytes          (what deriveBits(256) returns)
Every received point is checked to be on the curve and not the point at infinity (invalid-curve attacks).
Not constant time: fine for a one-off key per session that never leaves memory. No Kodi import."""
import os

P = 0xffffffff00000001000000000000000000000000ffffffffffffffffffffffff
A = P - 3
B = 0x5ac635d8aa3a93e7b3ebbd55769886bc651d06b0cc53b0f63bce3c3e27d2604b
N = 0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551
GX = 0x6b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296
GY = 0x4fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5


def on_curve(pt):
    if pt is None:
        return False
    x, y = pt
    if not (0 <= x < P and 0 <= y < P):
        return False
    return (y * y - (x * x * x + A * x + B)) % P == 0


# Jacobian coordinates (X, Y, Z); Z == 0 is infinity
def _dbl(p):
    X1, Y1, Z1 = p
    if Z1 == 0 or Y1 == 0:
        return (0, 1, 0)
    YY = Y1 * Y1 % P
    S = 4 * X1 * YY % P
    ZZ = Z1 * Z1 % P
    M = 3 * (X1 - ZZ) * (X1 + ZZ) % P          # a = -3
    X3 = (M * M - 2 * S) % P
    Y3 = (M * (S - X3) - 8 * YY * YY) % P
    Z3 = 2 * Y1 * Z1 % P
    return (X3, Y3, Z3)


def _add(p, q):
    if p[2] == 0:
        return q
    if q[2] == 0:
        return p
    X1, Y1, Z1 = p
    X2, Y2, Z2 = q
    Z1Z1, Z2Z2 = Z1 * Z1 % P, Z2 * Z2 % P
    U1, U2 = X1 * Z2Z2 % P, X2 * Z1Z1 % P
    S1, S2 = Y1 * Z2 * Z2Z2 % P, Y2 * Z1 * Z1Z1 % P
    if U1 == U2:
        return _dbl(p) if S1 == S2 else (0, 1, 0)
    H = (U2 - U1) % P
    R = (S2 - S1) % P
    HH = H * H % P
    HHH = H * HH % P
    V = U1 * HH % P
    X3 = (R * R - HHH - 2 * V) % P
    Y3 = (R * (V - X3) - S1 * HHH) % P
    Z3 = H * Z1 * Z2 % P
    return (X3, Y3, Z3)


def _affine(p):
    if p[2] == 0:
        return None
    zi = pow(p[2], P - 2, P)
    zi2 = zi * zi % P
    return (p[0] * zi2 % P, p[1] * zi2 * zi % P)


def mul(k, pt):
    """k * pt (affine in, affine out; None = infinity)"""
    k %= N
    r = (0, 1, 0)
    q = (pt[0], pt[1], 1)
    while k:
        if k & 1:
            r = _add(r, q)
        q = _dbl(q)
        k >>= 1
    return _affine(r)


def encode(pt):
    return b'\x04' + pt[0].to_bytes(32, 'big') + pt[1].to_bytes(32, 'big')


def decode(raw):
    """65-byte uncompressed point -> (x, y); ValueError when malformed or not on the curve"""
    raw = bytes(raw or b'')
    if len(raw) != 65 or raw[0:1] != b'\x04':
        raise ValueError('bad point')
    pt = (int.from_bytes(raw[1:33], 'big'), int.from_bytes(raw[33:], 'big'))
    if not on_curve(pt):
        raise ValueError('point not on curve')
    return pt


def private_from(raw):
    d = int.from_bytes(bytes(raw), 'big')
    if not 1 <= d < N:
        raise ValueError('bad private key')
    return d


def keypair(rand=os.urandom):
    """-> (private int, 65-byte public)"""
    while True:
        d = int.from_bytes(rand(32), 'big')
        if 1 <= d < N:
            return d, encode(mul(d, (GX, GY)))


def public_of(d):
    return encode(mul(d, (GX, GY)))


def shared(d, peer_raw):
    """32-byte X of d * peer (WebCrypto deriveBits(…, 256)); ValueError on a bad peer point"""
    q = mul(d, decode(peer_raw))
    if q is None:
        raise ValueError('infinity')
    return q[0].to_bytes(32, 'big')
