import Foundation

// 24/12: the pure rules of the apps' own player (iOS NativePlayer.swift, Mac NativePlayerView), kept apart from VLCKit so
// they are unit-tested (Tests/PlayerPolicyTests.swift, ./build.sh test) and shared by the iOS and the Mac target.
//  * the track list the page reads first (web/player.js subsBuiltin: the file's own Hebrew track before the sources and
//    the AI): an ISO language code, a readable title and the word "Forced" for a forced track (player.js embForced);
//  * one subtitle renderer: a subtitle track libVLC picks by itself (a default / forced flag) is switched off until the
//    page or the viewer chooses one (the page draws its own subtitles / the AI in the viewer's style);
//  * the stall line of the fault log: buf (waits for data now), kbps (the stream's rate), net (the line);
//  * a dropped connection: the same link opened again where it stopped (like the Android app's loader retries);
//  * the page's subtitle style for the app's cue line (web/subs.js cueCss: size / colour / box, and the place).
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

    /// the network cache of an open: 3 s for a quick start, 6 s once the line has dropped (fewer stalls after that)
    static func cacheMs(retry: Int) -> Int { retry > 0 ? 6000 : 3000 }

    // ------------------------------------------------------------------ a dropped connection
    enum Recover: Equatable { case leave, reopen(at: Double, after: Double), fail }

    static let maxRetries = 4
    static let stallSeconds: TimeInterval = 30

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

    // ------------------------------------------------------------------ the page's subtitle style (web/subs.js cueCss)
    struct RGBA: Equatable { var r: Double; var g: Double; var b: Double; var a: Double }

    /// "#fff" | "#ffeb3b" | "rgba(0,0,0,.55)" | "rgb(1,2,3)" | "transparent" -> colour; nil = not understood
    static func color(_ text: String) -> RGBA? {
        let s = text.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        if s == "transparent" || s == "none" { return RGBA(r: 0, g: 0, b: 0, a: 0) }
        if s.hasPrefix("#") {
            let hex = String(s.dropFirst())
            guard hex.allSatisfy({ $0.isHexDigit }) else { return nil }
            var digits = hex
            if hex.count == 3 || hex.count == 4 { digits = hex.map { "\($0)\($0)" }.joined() }
            guard digits.count == 6 || digits.count == 8, let v = UInt64(digits, radix: 16) else { return nil }
            if digits.count == 6 {
                return RGBA(r: Double((v >> 16) & 255) / 255, g: Double((v >> 8) & 255) / 255, b: Double(v & 255) / 255, a: 1)
            }
            return RGBA(r: Double((v >> 24) & 255) / 255, g: Double((v >> 16) & 255) / 255, b: Double((v >> 8) & 255) / 255,
                        a: Double(v & 255) / 255)
        }
        if s.hasPrefix("rgb"), let open = s.firstIndex(of: "("), let close = s.lastIndex(of: ")"), open < close {
            let parts = s[s.index(after: open)..<close].split(whereSeparator: { $0 == "," || $0 == " " || $0 == "/" })
                .map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }
            guard parts.count == 3 || parts.count == 4 else { return nil }
            var n: [Double] = []
            for (i, p) in parts.enumerated() {
                let pct = p.hasSuffix("%")
                guard let v = Double(pct ? String(p.dropLast()) : p) else { return nil }
                if i < 3 { n.append(max(0, min(255, pct ? v * 2.55 : v)) / 255) } else { n.append(max(0, min(1, pct ? v / 100 : v))) }
            }
            return RGBA(r: n[0], g: n[1], b: n[2], a: n.count == 4 ? n[3] : 1)
        }
        return nil
    }

    /// "130%" -> 1.3 (0.5 ... 2.5); anything else 1
    static func scale(_ text: String) -> Double {
        let s = text.trimmingCharacters(in: .whitespaces)
        guard s.hasSuffix("%"), let v = Double(String(s.dropLast())), v > 0 else { return 1 }
        return max(0.5, min(2.5, v / 100))
    }

    /// the place the viewer chose (a share of the player's height from its bottom) -> points from the bottom of a view
    /// of this height; nil = the app's own place. Never under the home indicator, never above the middle.
    static func cueBottom(share: Double?, height: Double, minimum: Double) -> Double? {
        guard let f = share, f.isFinite, f > 0, height > 0 else { return nil }
        return max(minimum, min(height * 0.5, f * height))
    }
}
