import XCTest

// 11.18.0: HrParse.swift and VpnCheck.isTunnel (pure). The same packets as Android's DeviceProfileTest.java
final class HrParseTests: XCTestCase {
    func testPackets() {
        XCTAssertEqual(HrParse.json([0x16, 61, 0x00, 0x04], battery: -1), "{\"hr\":61,\"contact\":true,\"rr\":[1000],\"battery\":null}")
        XCTAssertEqual(HrParse.json([0x09, 0x2c, 0x01, 0x10, 0x00], battery: 80), "{\"hr\":300,\"contact\":null,\"rr\":[],\"battery\":80}")
        XCTAssertEqual(HrParse.json([0x04, 70], battery: 120), "{\"hr\":70,\"contact\":false,\"rr\":[],\"battery\":100}")
        XCTAssertNil(HrParse.json([0x01], battery: -1))
        XCTAssertNil(HrParse.json([0x01, 60], battery: -1))
        XCTAssertNil(HrParse.json([], battery: -1))
    }

    func testBars() {
        XCTAssertEqual([-40, -70, -85, -99].map(HrParse.bars), [3, 2, 1, 0])
    }

    func testTunnels() {
        for n in ["utun3", "ipsec0", "ppp0", "tun0", "tap0"] { XCTAssertTrue(VpnCheck.isTunnel(n), n) }
        for n in ["en0", "pdp_ip0", "awdl0", "bridge100", "lo0"] { XCTAssertFalse(VpnCheck.isTunnel(n), n) }
    }
}
