import Foundation

// 24/12: the pure rules of the apps' own player (iOS NativePlayer.swift, Mac NativePlayerView), kept apart from VLCKit so
// they are unit-tested (Tests/PlayerPolicyTests.swift, ./build.sh test) and shared by the iOS and the Mac target.
//  * the track list the page reads first (web/player.js subsBuiltin: the file's own Hebrew track before the sources and
//    the AI): an ISO language code, a readable title and the word "Forced" for a forced track (player.js embForced);
//  * one subtitle renderer: a subtitle track libVLC picks by itself (a default / forced flag) is switched off until the
//    page or the viewer chooses one (the page draws its own subtitles / the AI in the viewer's style);
//  * the stall line of the fault log: buf (waits for data now), kbps (the stream's rate), net (the line);
//  * a dropped connection: the same link opened again where it stopped (like the Android app's loader retries);
//  * the reading of a link in MediaProxy.swift: when a silent connection is replaced, which links it may read.
enum PlayerPolicy {
    // ------------------------------------------------------------------ tracks
    /// a forced track carries only the lines of foreign speech: the same words as web/player.js embForced
    static func isForced(_ texts: String...) -> Bool {
        let s = texts.joined(separator: " ")
        return s.range(of: "forced|כפוי|форсир", options: [.regularExpression, .caseInsensitive]) != nil
    }

    /// "Track 2 - [Hebrew]" / "English (AC3 5.1)" -> the part a person reads as the language
    static func bracketLang(_ name: String) -> String {
        if let a = name.range(of: "["), let b = name.range(of: "]", range: a.upperBound..<name.endIndex) {
            return String(name[a.upperBound..<b.lowerBound])
        }
        return name
    }

    /// the language the page matches (player.js embLangOf takes a 2-3 letter code first, then a name):
    /// the container's code (libVLC's track information: "heb", "he", "en-US"), else the bracket of the name
    static func langCode(info: String, name: String) -> String {
        let raw = info.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        let head = raw.split(whereSeparator: { $0 == "-" || $0 == "_" || $0 == " " }).first.map(String.init) ?? ""
        if head.count >= 2 && head.count <= 3 && head.allSatisfy({ $0 >= "a" && $0 <= "z" }) && !["und", "mul", "zxx", "mis", "unk"].contains(head) {
            return head
        }
        return bracketLang(name)
    }

    /// what the page and the app's menus show: libVLC's own name, with "Forced" when only the flag / the track's
    /// description said so (the page skips a forced track by this word)
    static func title(name: String, desc: String, forced: Bool) -> String {
        var t = name.trimmingCharacters(in: .whitespacesAndNewlines)
        let d = desc.trimmingCharacters(in: .whitespacesAndNewlines)
        if t.isEmpty { t = d }
        if !d.isEmpty && !t.localizedCaseInsensitiveContains(d) && d.count <= 40 { t += " · " + d }
        if forced && !isForced(t) { t += " · Forced" }
        return t
    }

    /// one entry of the list the page reads ('ready' tracks: {id, type, lang, title, on, forced})
    static func entry(id: Int, type: String, name: String, infoLang: String, desc: String, on: Bool) -> [String: Any] {
        let forced = type == "sub" && isForced(name, desc)
        return ["id": id, "type": type, "lang": langCode(info: infoLang, name: name),
                "title": title(name: name, desc: desc, forced: forced), "on": on, "forced": forced]
    }

    /// libVLC chose a subtitle track by itself (a default / forced flag; no page / viewer choice yet): switch it off. The
    /// page picks every subtitle (web/player.js embOn: the file's track in the viewer's language, never a forced one), as
    /// in the Android app (no text track of its own) - so libVLC never draws one beside the page's.
    static func autoSubOff(current: Int, chosen: Bool) -> Bool {
        current >= 0 && !chosen
    }

    // ------------------------------------------------------------------ rates and stalls
    /// libVLC's bitrates are bytes per microsecond -> kbit/s (0 = unknown)
    static func kbps(_ bytesPerMicro: Float) -> Int {
        guard bytesPerMicro.isFinite, bytesPerMicro > 0 else { return 0 }
        return Int((Double(bytesPerMicro) * 8000).rounded())
    }

    /// waits for data now: wants to play, no stop of the viewer, and the clock has not moved for a while while the engine
    /// opens / buffers (or says it does not play)
    static func waiting(wantPlay: Bool, sinceAdvance: TimeInterval, engineBusy: Bool) -> Bool {
        wantPlay && engineBusy && sinceAdvance >= 1.2
    }

    /// the plan line of the fault log ('ready' plan, at most 24 characters)
    static func plan(cacheMs: Int, retry: Int) -> String {
        String((retry > 0 ? "vlc \(cacheMs)ms r\(retry)" : "vlc \(cacheMs)ms").prefix(24))
    }

    /// the network cache of an open: what must be read before the picture starts. 12.0: 1.5 s (it was 3 s, half of the wait
    /// on a phone line); libVLC raises it by itself after a stall, and 6 s once the line has dropped. What keeps the film
    /// going is the read-ahead below, which fills while it plays and does not delay the start
    static func cacheMs(retry: Int) -> Int { retry > 0 ? 6000 : 1500 }

    /// libVLC's read-ahead of a link (its prefetch filter), KiB: 64 MB is about 25 s of a 20 Mbit/s film (its own: 16 MB)
    static let prefetchKiB = 65536

    // ------------------------------------------------------------------ the picture's place
    /// the frame of the engine's view inside the player: the whole of it (the engine keeps the film's shape, bars around
    /// it), or, for "fill the screen", as large as the film needs to cover it (the rest is cut)
    static func pictureFrame(view: CGSize, picture: CGSize, cover: Bool) -> CGRect {
        guard cover, view.width > 0, view.height > 0, picture.width > 0, picture.height > 0 else {
            return CGRect(origin: .zero, size: view)
        }
        let k = max(view.width / picture.width, view.height / picture.height)
        let w = (picture.width * k).rounded(), h = (picture.height * k).rounded()
        return CGRect(x: ((view.width - w) / 2).rounded(), y: ((view.height - h) / 2).rounded(), width: w, height: h)
    }

    // ------------------------------------------------------------------ a dropped connection
    enum Recover: Equatable { case leave, reopen(at: Double, after: Double), fail }

    static let maxRetries = 4
    static let stallSeconds: TimeInterval = 20

    /// what an error / an early end / a long stall of a link that played means.
    /// kind: "error" | "ended" | "stall"; played: the picture was on screen once (an error before that is the page's:
    /// it falls through to its next engine); tries: reopens already made for this run of trouble.
    static func recover(kind: String, pos: Double, dur: Double, live: Bool, played: Bool, tries: Int) -> Recover {
        if !played { return kind == "ended" ? .leave : (kind == "stall" ? .leave : .fail) }
        if kind == "ended" {
            // a film that really ended (or a length nobody knows): the end
            if live { return tries < maxRetries ? .reopen(at: 0, after: backoff(tries)) : .leave }
            guard dur > 60, pos > 0, pos < dur - 20 else { return .leave }
        }
        guard tries < maxRetries else { return kind == "ended" ? .leave : .fail }
        return .reopen(at: live ? 0 : max(0, pos - 2), after: backoff(tries))
    }

    /// 1, 2, 4, 6 s
    static func backoff(_ tries: Int) -> Double {
        let steps: [Double] = [1, 2, 4, 6]
        return steps[max(0, min(3, tries))]
    }

    // ------------------------------------------------------------------ 12.0: reading a link (MediaProxy.swift)
    static let agent = "VLC/3.0.21 LibVLC/3.0.21"          // what libVLC itself says when the page gives no user agent
    static let maxReplace = 8

    /// how long a connection may stay silent while the player waits: 5 s, then 7, 10, 14 s (a slow host is not a dead one)
    static func silence(tries: Int) -> TimeInterval {
        let steps: [TimeInterval] = [5, 7, 10, 14]
        return steps[max(0, min(3, tries))]
    }

    static func isPlaylist(url: String, mime: String) -> Bool {
        let m = mime.lowercased(), path = (url.split(whereSeparator: { $0 == "?" || $0 == "#" }).first.map(String.init) ?? "").lowercased()
        return m.contains("mpegurl") || m.contains("dash+xml") || path.hasSuffix(".m3u8") || path.hasSuffix(".m3u") || path.hasSuffix(".mpd")
    }

    /// a single file over https is read by the app (a frozen connection is replaced); live channels, playlists and plain
    /// http stay libVLC's own unless their headers need the app
    static func readsLink(url: String, mime: String, live: Bool, needsHeaders: Bool) -> Bool {
        if needsHeaders { return true }
        return !live && url.lowercased().hasPrefix("https://") && !isPlaylist(url: url, mime: mime)
    }

    /// "bytes 100-199/1000" -> (100, 1000)
    static func contentRange(_ text: String?) -> (start: Int64, total: Int64)? {
        guard let t = text?.trimmingCharacters(in: .whitespaces).lowercased(), t.hasPrefix("bytes ") else { return nil }
        let parts = t.dropFirst(6).split(separator: "/")
        guard let a = parts.first?.split(separator: "-").first, let start = Int64(a) else { return nil }
        return (start, parts.count > 1 ? Int64(parts[1]) ?? -1 : -1)
    }

    /// a piece of a Telegram file: the first one ends with the Telegram part it starts in (512 KB: the picture starts after
    /// one part), the others are 1 MiB
    static func tgPieceEnd(at: Int64, first: Bool, last: Int64) -> Int64 {
        let part: Int64 = 524_288
        return min(last, first ? (at / part + 1) * part - 1 : at + 2 * part - 1)
    }
}
