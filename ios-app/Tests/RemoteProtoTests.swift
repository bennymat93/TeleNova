import XCTest

// 11.5 phone remote: RemoteProto.swift rules (pure, Foundation + CryptoKit). Run on a Mac: ./build.sh test
// Frames / handshake / local addresses / pairing (docs/PHONE_REMOTE.md 1.4, 1.5). The same frame bytes are checked in
// node by tests/remote/fake_host.test.mjs, so the Swift host and the node fake host agree.
final class RemoteProtoTests: XCTestCase {
    func testAcceptKeyRfc6455() {
        XCTAssertEqual(RemoteProto.acceptKey("dGhlIHNhbXBsZSBub25jZQ=="), "s3pPLMBiTxaQ9kYGzzhZRbK+xOo=")
    }

    func testLocalAddresses() {
        for a in ["192.168.1.20", "10.0.0.5", "172.16.3.4", "172.31.255.1", "127.0.0.1", "100.101.102.103",
                  "169.254.9.9", "::1", "fe80::1%en0", "fd7a:115c:a1e0::1", "::ffff:192.168.0.2"] {
            XCTAssertTrue(RemoteProto.isLocal(a), a)
        }
        for a in ["8.8.8.8", "172.32.0.1", "100.128.0.1", "192.169.0.1", "2001:4860::8888", "", "example.com", "1.2.3"] {
            XCTAssertFalse(RemoteProto.isLocal(a), a)
        }
    }

    func testFrameRoundTrip() {
        for n in [0, 5, 125, 126, 300, 70000] {
            let p = Data((0..<n).map { UInt8($0 & 0xFF) })
            let f = RemoteProto.encodeMasked(0x1, p)
            guard case let .frame(fr, used) = RemoteProto.parse(f) else { return XCTFail("len \(n)") }
            XCTAssertEqual(used, f.count)
            XCTAssertEqual(fr.payload, p)
            XCTAssertTrue(fr.fin)
            XCTAssertEqual(fr.op, 1)
            XCTAssertEqual(RemoteProto.parse(f.prefix(f.count - 1)), .need)
        }
    }

    func testFrameRules() {
        XCTAssertEqual(RemoteProto.parse(RemoteProto.encode(0x1, Data("x".utf8))), .bad("unmasked"))
        let big = RemoteProto.encodeMasked(0x1, Data(count: RemoteProto.maxFrame + 1))
        XCTAssertEqual(RemoteProto.parse(big), .bad("too big"))
        // server frame header: 126 -> 2-byte length, 127 -> 8-byte length
        XCTAssertEqual([UInt8](RemoteProto.encode(0x1, Data(count: 200)).prefix(4)), [0x81, 126, 0, 200])
        XCTAssertEqual([UInt8](RemoteProto.encode(0x2, Data(count: 70000)).prefix(2)), [0x82, 127])
        XCTAssertEqual([UInt8](RemoteProto.viewFrame(type: 1, seq: 258, image: Data([9]))), [1, 0, 0, 1, 2, 9])
    }

    func testPairing() {
        var saved: [String: String] = [:]
        var t = Date(timeIntervalSince1970: 1000)
        let p = RemotePairing { saved = $0 }
        p.now = { t }
        XCTAssertEqual(p.check(pair: "x", key: nil, name: "A", from: "a"), .deny("badPair"))   // nothing issued yet
        p.renew()
        XCTAssertEqual(p.token.count, 32)
        XCTAssertEqual(p.pin.count, 6)
        let token = p.token
        guard case let .ok(key, how) = p.check(pair: token, key: nil, name: "Pixel", from: "b") else { return XCTFail() }
        XCTAssertEqual(how, .token)
        XCTAssertEqual(key.count, 64)
        XCTAssertEqual(saved.values.first, "Pixel")
        XCTAssertFalse(saved.keys.contains(key))                                   // only the hash is kept
        XCTAssertEqual(p.check(pair: token, key: nil, name: "X", from: "c"), .deny("badPair"))  // single use
        XCTAssertEqual(p.check(pair: nil, key: key, name: "Pixel", from: "b"), .ok(key: key, how: .key))
        // PIN expires after 5 minutes
        p.renew()
        let pin = p.pin
        t = t.addingTimeInterval(301)
        XCTAssertEqual(p.check(pair: pin, key: nil, name: "A", from: "d"), .deny("badPair"))
        // 5 wrong -> locked for 60 s, even with the right PIN
        p.renew()
        for _ in 0..<5 { _ = p.check(pair: "000000x", key: nil, name: "A", from: "e") }
        XCTAssertEqual(p.check(pair: p.pin, key: nil, name: "A", from: "e"), .deny("locked"))
        t = t.addingTimeInterval(61)
        guard case let .ok(k2, how2) = p.check(pair: p.pin, key: nil, name: "Tab", from: "e") else { return XCTFail() }
        XCTAssertEqual(how2, .pin)
        p.forget(key: k2)
        XCTAssertEqual(p.check(pair: nil, key: k2, name: "Tab", from: "e"), .deny("badPair"))
        p.revoke(RemoteProto.sha256Hex(key))
        XCTAssertTrue(saved.isEmpty)
    }

    func testRate() {
        var r = RemoteRate()
        XCTAssertTrue((0..<10).allSatisfy { _ in r.allow(10, now: 5.0) })
        XCTAssertFalse(r.allow(10, now: 5.5))
        XCTAssertTrue(r.allow(10, now: 6.0))
    }

    func testJsString() {
        XCTAssertEqual(RemoteProto.jsString("a\"b\n\u{2028}"), "\"a\\\"b\\n\\u2028\"")
    }
}
