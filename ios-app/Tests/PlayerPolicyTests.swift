import XCTest

// 24/12: PlayerPolicy.swift rules (pure, Foundation only) of the apps' own player. Run on a Mac: ./build.sh test
final class PlayerPolicyTests: XCTestCase {
    func testForcedWords() {
        XCTAssertTrue(PlayerPolicy.isForced("Forced - [English]"))
        XCTAssertTrue(PlayerPolicy.isForced("Track 3", "FORCED"))
        XCTAssertTrue(PlayerPolicy.isForced("עברית כפוי"))
        XCTAssertFalse(PlayerPolicy.isForced("Track 2 - [Hebrew]", "SDH"))
    }

    func testLanguage() {
        XCTAssertEqual(PlayerPolicy.langCode(info: "heb", name: "Track 2 - [Hebrew]"), "heb")
        XCTAssertEqual(PlayerPolicy.langCode(info: "en-US", name: ""), "en")
        XCTAssertEqual(PlayerPolicy.langCode(info: "und", name: "Track 1 - [Hebrew]"), "Hebrew")
        XCTAssertEqual(PlayerPolicy.langCode(info: "", name: "English (AC3 5.1)"), "English (AC3 5.1)")
        XCTAssertEqual(PlayerPolicy.bracketLang("Track 2 - [Russian]"), "Russian")
    }

    func testEntry() {
        let e = PlayerPolicy.entry(id: 4, type: "sub", name: "Track 4 - [English]", infoLang: "eng", desc: "Forced", on: true)
        XCTAssertEqual(e["lang"] as? String, "eng")
        XCTAssertEqual(e["forced"] as? Bool, true)
        XCTAssertTrue((e["title"] as? String ?? "").contains("Forced"))
        let a = PlayerPolicy.entry(id: 1, type: "audio", name: "Track 1 - [Hebrew]", infoLang: "", desc: "", on: false)
        XCTAssertEqual(a["lang"] as? String, "Hebrew")
        XCTAssertEqual(a["forced"] as? Bool, false)
        XCTAssertEqual(PlayerPolicy.title(name: "", desc: "SDH", forced: false), "SDH")
    }

    func testAutoSubOff() {
        XCTAssertTrue(PlayerPolicy.autoSubOff(current: 3, chosen: false))
        XCTAssertFalse(PlayerPolicy.autoSubOff(current: 3, chosen: true))
        XCTAssertFalse(PlayerPolicy.autoSubOff(current: -1, chosen: false))
    }

    func testRatesAndWaits() {
        XCTAssertEqual(PlayerPolicy.kbps(0.25), 2000)          // 0.25 bytes / µs = 250 kB/s = 2000 kbit/s
        XCTAssertEqual(PlayerPolicy.kbps(0), 0)
        XCTAssertEqual(PlayerPolicy.kbps(.nan), 0)
        XCTAssertTrue(PlayerPolicy.waiting(wantPlay: true, sinceAdvance: 2, engineBusy: true))
        XCTAssertFalse(PlayerPolicy.waiting(wantPlay: true, sinceAdvance: 0.5, engineBusy: true))
        XCTAssertFalse(PlayerPolicy.waiting(wantPlay: false, sinceAdvance: 9, engineBusy: true))
        XCTAssertFalse(PlayerPolicy.waiting(wantPlay: true, sinceAdvance: 9, engineBusy: false))
        XCTAssertLessThanOrEqual(PlayerPolicy.plan(cacheMs: 6000, retry: 3).count, 24)
        XCTAssertEqual(PlayerPolicy.cacheMs(retry: 0), 1500)
        XCTAssertEqual(PlayerPolicy.cacheMs(retry: 1), 6000)
    }

    func testRecover() {
        // an error before the first picture is the page's (its next engine)
        XCTAssertEqual(PlayerPolicy.recover(kind: "error", pos: 0, dur: 0, live: false, played: false, tries: 0), .fail)
        XCTAssertEqual(PlayerPolicy.recover(kind: "stall", pos: 0, dur: 0, live: false, played: false, tries: 0), .leave)
        // a dropped line in the middle of a film: back where it stopped (2 s before), with a growing pause
        XCTAssertEqual(PlayerPolicy.recover(kind: "error", pos: 600, dur: 5400, live: false, played: true, tries: 0), .reopen(at: 598, after: 1))
        XCTAssertEqual(PlayerPolicy.recover(kind: "stall", pos: 600, dur: 5400, live: false, played: true, tries: 2), .reopen(at: 598, after: 4))
        XCTAssertEqual(PlayerPolicy.recover(kind: "error", pos: 600, dur: 5400, live: false, played: true, tries: 4), .fail)
        // an early end is a dropped line; the real end is the end
        XCTAssertEqual(PlayerPolicy.recover(kind: "ended", pos: 600, dur: 5400, live: false, played: true, tries: 0), .reopen(at: 598, after: 1))
        XCTAssertEqual(PlayerPolicy.recover(kind: "ended", pos: 5395, dur: 5400, live: false, played: true, tries: 0), .leave)
        XCTAssertEqual(PlayerPolicy.recover(kind: "ended", pos: 600, dur: 0, live: false, played: true, tries: 0), .leave)
        XCTAssertEqual(PlayerPolicy.recover(kind: "ended", pos: 600, dur: 5400, live: false, played: true, tries: 4), .leave)
        // a live channel starts again from now
        XCTAssertEqual(PlayerPolicy.recover(kind: "error", pos: 50, dur: 0, live: true, played: true, tries: 1), .reopen(at: 0, after: 2))
    }

    func testPicturePlace() {
        let v = CGSize(width: 800, height: 400)
        XCTAssertEqual(PlayerPolicy.pictureFrame(view: v, picture: CGSize(width: 1920, height: 1080), cover: false), CGRect(x: 0, y: 0, width: 800, height: 400))
        XCTAssertEqual(PlayerPolicy.pictureFrame(view: v, picture: .zero, cover: true), CGRect(x: 0, y: 0, width: 800, height: 400))
        XCTAssertEqual(PlayerPolicy.pictureFrame(view: v, picture: CGSize(width: 1600, height: 900), cover: true), CGRect(x: 0, y: -25, width: 800, height: 450))
    }

    func testReadingALink() {
        XCTAssertEqual(PlayerPolicy.silence(tries: 0), 5)
        XCTAssertEqual(PlayerPolicy.silence(tries: 99), 14)
        XCTAssertTrue(PlayerPolicy.readsLink(url: "https://a.b/film.mkv?x=1", mime: "", live: false, needsHeaders: false))
        XCTAssertFalse(PlayerPolicy.readsLink(url: "https://a.b/film.mkv", mime: "", live: true, needsHeaders: false))
        XCTAssertFalse(PlayerPolicy.readsLink(url: "https://a.b/x.m3u8?t=.mkv", mime: "", live: false, needsHeaders: false))
        XCTAssertFalse(PlayerPolicy.readsLink(url: "https://a.b/x", mime: "application/vnd.apple.mpegurl", live: false, needsHeaders: false))
        XCTAssertFalse(PlayerPolicy.readsLink(url: "http://192.168.1.5/film.mkv", mime: "", live: false, needsHeaders: false))
        XCTAssertTrue(PlayerPolicy.readsLink(url: "http://192.168.1.5/film.mkv", mime: "", live: true, needsHeaders: true))
        XCTAssertEqual(PlayerPolicy.contentRange("bytes 100-199/1000")?.start, 100)
        XCTAssertEqual(PlayerPolicy.contentRange("bytes 100-199/1000")?.total, 1000)
        XCTAssertNil(PlayerPolicy.contentRange("none"))
    }

    func testTelegramPieces() {
        XCTAssertEqual(PlayerPolicy.tgPieceEnd(at: 0, first: true, last: 9_999_999), 524_287)
        XCTAssertEqual(PlayerPolicy.tgPieceEnd(at: 600_000, first: true, last: 9_999_999), 1_048_575)
        XCTAssertEqual(PlayerPolicy.tgPieceEnd(at: 524_288, first: false, last: 9_999_999), 1_572_863)
        XCTAssertEqual(PlayerPolicy.tgPieceEnd(at: 0, first: true, last: 100), 100)
    }
}
