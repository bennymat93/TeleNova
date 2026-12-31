import Foundation
#if os(macOS)
import Cocoa
import VLCKit
typealias NativePlayerBase = NSView
#else
import UIKit
import AVFoundation
import MobileVLCKit
typealias NativePlayerBase = UIView
#endif

// 12.0 (owner 31/12: "every link plays in the built-in player and there is only one"): the picture engine of the app's
// player, one file for the iPhone, the iPad and the Mac (mac-app/project.yml). libVLC 3 (MobileVLCKit / VLCKit, the vendored
// frameworks of build.sh) plays what WebKit cannot decode: MKV, HEVC 10-bit, AC-3 / E-AC-3 / DTS / TrueHD, AVI, WMV, FLAC,
// embedded subtitles incl. PGS. It is ONLY a picture: a view UNDER the web view, which turns see-through while it plays
// (html.nplay in web/player.css), exactly as in the Android app. Every button, line of subtitles, popup, gesture, key and
// game pad press is the page's own player (web/player.js), so an MKV looks and works like any other link. Before 12.0 this
// was a second full-screen player with its own controls.
// The page drives it through window.TeleNovaNative.player (bridge.js), the same contract as Android's NativePlayer
// (web/nativeplay.js): open -> {id}, cmd(id, name, value), events 'tn-nplayer' {id, ev, ...}, every time in seconds.
//  * the track list has ISO languages and the forced flag; libVLC's own subtitle pick is off until the page chooses;
//  * buf / kbps / net on every 'time' tick (the page's spinner and the stall line of the fault log);
//  * a dropped line is opened again where it stopped (PlayerPolicy.swift); links over https are read by MediaProxy.swift,
//    which replaces a frozen connection before the picture stops.
final class NativePlayerView: NativePlayerBase {
    let id: Int
    var emit: (([String: Any]) -> Void)?
    var onPageKey: ((String) -> Void)?       // 23/12: next / previous / stop of the system's media controls, for the page

    private let player = VLCMediaPlayer()
    private var media: VLCMedia
    private let url: URL
    private let baseOptions: [String]
    private let live: Bool
    private var wantPaused: Bool
    private let titleText: String
#if os(macOS)
    private let videoView = VLCVideoView()
#else
    private let videoView = UIView()
#endif
    private var cover = false                        // the viewer's "fill the screen" (web/player.js pl-cover)
    private var picture = CGSize.zero

    private var timer: Timer?
    private let opened = Date()
    private var readySent = false, frameSent = false, closed = false
    private var lastState = ""
    private var lastTimeEmit = Date.distantPast
    private var seekTarget: Double?
    private var trackSig = ""
    private var extraSubs: [URL] = []
    private var nowPlaying: NowPlaying?      // 23/12: lock screen, Control Center, AirPods, a car, a Mac's media keys
    // 24/12: the state behind buf / the reopen of a dropped line / one subtitle renderer (PlayerPolicy.swift)
    private var userPaused = false
    private var lastPos = 0.0, lastGoodPos = 0.0
    private var lastAdvance = Date()
    private var playStateAt: Date?
    private var retries = 0
    private var recovering = false
    private var holdPos: Double?
    private var goodSince = Date()
    private var subChosen = false                    // the page chose a subtitle track (or none)
    private var chosenAudio: Int?, chosenSub: Int?
    private var restorePending = false

    init(frame: CGRect, id: Int, url: URL, at: Double, live: Bool, paused: Bool, title: String, options: [String]) {
        self.id = id
        self.url = url
        self.live = live
        let opts = options + [":http-reconnect", ":prefetch-buffer-size=\(PlayerPolicy.prefetchKiB)"]
        baseOptions = opts
        wantPaused = paused
        userPaused = paused
        titleText = title
        media = NativePlayerView.makeMedia(url, opts, at: at, live: live, retry: 0)
        super.init(frame: frame)
#if os(macOS)
        wantsLayer = true
        layer?.backgroundColor = NSColor.black.cgColor
        layer?.masksToBounds = true
        videoView.backColor = .black
#else
        backgroundColor = .black
        clipsToBounds = true
        isUserInteractionEnabled = false              // every touch is the page's (11.14.1: libVLC's own tap recognizer took them)
        videoView.backgroundColor = .black
        try? AVAudioSession.sharedInstance().setCategory(.playback, mode: .moviePlayback, options: [])
        try? AVAudioSession.sharedInstance().setActive(true)
        NotificationCenter.default.addObserver(self, selector: #selector(interrupted(_:)), name: AVAudioSession.interruptionNotification, object: nil)
        NotificationCenter.default.addObserver(self, selector: #selector(routeChanged(_:)), name: AVAudioSession.routeChangeNotification, object: nil)
#endif
        addSubview(videoView)
        placeVideo()
        player.drawable = videoView
        player.media = media
        player.play()
        let t = Timer(timeInterval: 0.25, repeats: true) { [weak self] _ in self?.tick() }
        RunLoop.main.add(t, forMode: .common)         // also while a finger scrolls a panel of the page
        timer = t
        // 23/12: the system's media controls drive this player
        nowPlaying = NowPlaying(live: live, NowPlaying.Actions(
            play: { [weak self] in self?.play() },
            pause: { [weak self] in self?.pause() },
            toggle: { [weak self] in self?.toggle() },
            skip: { [weak self] d in self?.skipBy(d) },
            seek: { [weak self] t in self?.seek(to: t) },
            pageKey: { [weak self] k in self?.onPageKey?(k) }))
    }

    required init?(coder: NSCoder) { fatalError("not used") }

    private static func makeMedia(_ url: URL, _ options: [String], at: Double, live: Bool, retry: Int) -> VLCMedia {
        let m = VLCMedia(url: url)
        for o in options { m.addOption(o) }
        m.addOption(":network-caching=\(PlayerPolicy.cacheMs(retry: retry))")
        if at > 0 && !live { m.addOption(":start-time=" + String(format: "%.3f", at)) }
        return m
    }

    // ------------------------------------------------------------------ the picture's place
#if os(macOS)
    override var isFlipped: Bool { true }
    override func hitTest(_ point: NSPoint) -> NSView? { nil }        // every click is the page's
    override func layout() { super.layout(); placeVideo() }
#else
    override func layoutSubviews() { super.layoutSubviews(); placeVideo() }
#endif

    /// libVLC keeps the film's shape inside its view; "fill the screen" gives it a view larger than the screen (cut here)
    private func placeVideo() {
        let f = PlayerPolicy.pictureFrame(view: bounds.size, picture: picture, cover: cover)
        if videoView.frame != f { videoView.frame = f }
    }

    // ------------------------------------------------------------------ the clock (polling: no delegate signatures)
    private func seconds(_ t: VLCTime?) -> Double {
        guard let t = t else { return 0 }
        return Double(t.intValue) / 1000
    }

    private var position: Double { seconds(player.time as VLCTime?) }
    private var duration: Double {
        guard let m = player.media as VLCMedia? else { return 0 }
        return max(0, seconds(m.length as VLCTime?))
    }

    private func stateName() -> String {
        switch player.state {
        case .playing: return "playing"
        case .paused: return "paused"
        case .buffering, .opening: return player.isPlaying ? "playing" : "buffering"
        case .ended: return "ended"
        case .error: return "error"
        case .stopped: return "stopped"
        default: return lastState
        }
    }

    private func tick() {
        if closed { return }
        let st = stateName()
        let pos = position
        let now = Date()
        if abs(pos - lastPos) > 0.05 { lastPos = pos; lastAdvance = now }
        if player.isPlaying && pos > 0 && !recovering { lastGoodPos = pos }
        // 24/12: a dropped line is being opened again: libVLC's stop / open states are ours, the page keeps its clock
        if recovering {
            if player.isPlaying && pos > 0 && (st == "playing" || st == "paused") {
                recovering = false
                holdPos = nil
                goodSince = now
                lastState = ""                              // the state below is told to the page again
            } else {
                if now.timeIntervalSince(lastTimeEmit) >= 0.5 {
                    lastTimeEmit = now
                    let p = holdPos ?? lastGoodPos
                    send("time", ["pos": p, "buffered": p, "playing": !wantPaused, "buf": !wantPaused, "kbps": 0, "net": 0])
                }
                return
            }
        }
        if st != lastState {
            lastState = st
            switch st {
            case "playing":
                if playStateAt == nil { playStateAt = now }
                if wantPaused { wantPaused = false; player.pause(); send("state", ["state": "paused"]) }
                else { send("state", ["state": "playing"]) }
            case "paused":
                if playStateAt == nil { playStateAt = now }
                send("state", ["state": "paused"])
            case "buffering": send("state", ["state": "buffering"])
            case "ended":
                if !trouble("ended") { send("ended", [:]) }
            case "error":
                if !trouble("error") { send("error", ["code": "vlc", "detail": "the file could not be opened"]) }
            default: break
            }
            if recovering { return }
        }
        // 24/12: the first 'ready' waits until libVLC listed the file's streams (the page decides on its own Hebrew track
        // from this list before it asks the subtitle sources): audio listed, a picture out, or 1.5 s of play
        let listed = player.numberOfAudioTracks > 0 || player.hasVideoOut || now.timeIntervalSince(playStateAt ?? now) >= 1.5
        if !readySent && (st == "playing" || st == "paused") && (duration > 0 || live || pos > 0) && listed { sendReady() }
        if readySent && !frameSent && (player.hasVideoOut || pos > 0) {
            frameSent = true
            goodSince = now
            send("firstframe", ["ms": Int(now.timeIntervalSince(opened) * 1000)])
        }
        if readySent {
            refreshTracks()
            // 12.0: the picture's size may come after the first 'ready': the page's facts and "fill the screen" need it
            let size = player.videoSize
            if size.width > 0 && size.height > 0 && size != picture { send("ready", readyInfo(tracks())) }
        }
        if let to = seekTarget, abs(pos - to) < 1.5 || st == "paused" {
            seekTarget = nil
            lastAdvance = now
            send("state", ["state": "seeked"])
        }
        let wantPlay = !userPaused && !wantPaused && st != "ended" && st != "error"
        if retries > 0 && player.isPlaying && now.timeIntervalSince(goodSince) > 60 { retries = 0 }   // well again
        // 24/12: a line that sends nothing for 30 s while the viewer wants the film: opened again where it stopped
        if frameSent && wantPlay && seekTarget == nil && now.timeIntervalSince(lastAdvance) > PlayerPolicy.stallSeconds {
            lastAdvance = now
            if trouble("stall") { return }
        }
        if now.timeIntervalSince(lastTimeEmit) >= 0.5 {
            lastTimeEmit = now
            let stats = media.statistics
            let waits = PlayerPolicy.waiting(wantPlay: wantPlay && seekTarget == nil, sinceAdvance: now.timeIntervalSince(lastAdvance),
                                             engineBusy: st != "ended" && st != "error" && st != "stopped")
            let ahead = NativePlayerView.ahead(read: stats.readBytes, demuxed: stats.demuxReadBytes, rate: stats.demuxBitrate)
            send("time", ["pos": seekTarget ?? pos, "buffered": (seekTarget ?? pos) + ahead, "playing": player.isPlaying || st == "buffering" && !wantPaused,
                          "buf": waits, "kbps": PlayerPolicy.kbps(stats.demuxBitrate), "net": PlayerPolicy.kbps(stats.inputBitrate)])
        }
        nowPlaying?.update(title: titleText, position: seekTarget ?? pos, duration: duration, playing: player.isPlaying, live: live)
    }

    /// what libVLC has read past the demuxer (its read-ahead), in seconds of the stream's own rate; 0 when unknown
    static func ahead(read: Int32, demuxed: Int32, rate r: Float) -> Double {
        let rate = Double(r) * 1_000_000                                    // bytes per second
        let bytes = Double(read &- demuxed)                                 // (int counters: the difference survives a wrap)
        guard rate > 1000, bytes > 0, bytes.isFinite else { return 0 }
        return min(600, bytes / rate)
    }

    /// 24/12: an error / an early end / a long stall of a link that played -> opened again where it stopped (true), or
    /// the caller tells the page (false). An error before the first picture stays the page's (its next engine).
    @discardableResult
    private func trouble(_ kind: String) -> Bool {
        switch PlayerPolicy.recover(kind: kind, pos: lastGoodPos, dur: duration, live: live, played: frameSent, tries: retries) {
        case .leave: return false
        case .fail:
            if kind == "stall" { send("error", ["code": "stall", "detail": "no data from the line"]); return true }
            return false
        case .reopen(let at, let after):
            retries += 1
            recovering = true
            holdPos = live ? nil : at
            send("state", ["state": "buffering"])
            DispatchQueue.main.asyncAfter(deadline: .now() + after) { [weak self] in self?.reopen() }
            return true
        }
    }

    private func reopen() {
        guard !closed, recovering else { return }
        let at = live ? 0 : (holdPos ?? lastGoodPos)
        player.stop()
        media = NativePlayerView.makeMedia(url, baseOptions, at: at, live: live, retry: retries)
        player.media = media
        restorePending = true
        lastAdvance = Date()
        player.play()
    }

    private func tracks() -> [[String: Any]] {
        // the container's own language code and track description (libVLC's track information, by stream id)
        var info: [Int: (lang: String, desc: String)] = [:]
        for case let d as [AnyHashable: Any] in media.tracksInformation {
            guard let tid = (d[VLCMediaTracksInformationId] as? NSNumber)?.intValue else { continue }
            info[tid] = ((d[VLCMediaTracksInformationLanguage] as? String) ?? "", (d[VLCMediaTracksInformationDescription] as? String) ?? "")
        }
        var out: [[String: Any]] = []
        func add(_ type: String, _ names: [Any]?, _ idx: [Any]?, _ cur: Int32) {
            let n = names ?? [], i = idx ?? []
            for k in 0..<min(n.count, i.count) {
                guard let num = i[k] as? NSNumber, num.intValue >= 0 else { continue }      // -1: the "Disabled" entry
                let name = String(describing: n[k]), x = info[num.intValue]
                out.append(PlayerPolicy.entry(id: num.intValue, type: type, name: name, infoLang: x?.lang ?? "", desc: x?.desc ?? "",
                                              on: num.int32Value == cur))
            }
        }
        add("audio", player.audioTrackNames as [Any]?, player.audioTrackIndexes as [Any]?, player.currentAudioTrackIndex)
        add("sub", player.videoSubTitlesNames as [Any]?, player.videoSubTitlesIndexes as [Any]?, player.currentVideoSubTitleIndex)
        return out
    }

    // "Track 2 - [Hebrew]" / "English (AC3 5.1)" -> the part a person reads as the language
    static func lang(_ name: String) -> String { PlayerPolicy.bracketLang(name) }

    private func readyInfo(_ list: [[String: Any]]) -> [String: Any] {
        let size = player.videoSize
        if size.width > 0 && size.height > 0 && size != picture { picture = size; placeVideo() }
        return ["dur": live ? 0 : duration, "w": Int(size.width), "h": Int(size.height), "tracks": list, "engine": "vlc",
                "plan": PlayerPolicy.plan(cacheMs: PlayerPolicy.cacheMs(retry: retries), retry: retries)]
    }

    private func sendReady() {
        readySent = true
        settleSubs()
        trackSig = signature()
        send("ready", readyInfo(tracks()))
    }

    private func signature() -> String {
        "\(player.numberOfAudioTracks)/\(player.numberOfSubtitlesTracks)/\(player.currentAudioTrackIndex)/\(player.currentVideoSubTitleIndex)"
    }

    private func refreshTracks() {
        let s = signature()
        if s == trackSig { return }
        settleSubs()
        trackSig = signature()
        // the page learns new / changed tracks through a second 'ready' (nativeplay.js takes it as fresh metadata)
        send("ready", readyInfo(tracks()))
    }

    /// 24/12: one subtitle renderer. A track libVLC turned on by itself (a default flag) goes off until the page or the
    /// viewer chooses (the page picks every subtitle, as on Android); after a reopen the chosen tracks come back.
    private func settleSubs() {
        if restorePending && player.numberOfAudioTracks + player.numberOfSubtitlesTracks > 0 {
            restorePending = false
            if let a = chosenAudio, a != Int(player.currentAudioTrackIndex) { player.currentAudioTrackIndex = Int32(a) }
            if let t = chosenSub, t != Int(player.currentVideoSubTitleIndex) { player.currentVideoSubTitleIndex = Int32(t) }
        }
        if PlayerPolicy.autoSubOff(current: Int(player.currentVideoSubTitleIndex), chosen: subChosen) { player.currentVideoSubTitleIndex = -1 }
    }

    private func send(_ ev: String, _ extra: [String: Any]) {
        var d = extra
        d["id"] = id
        d["ev"] = ev
        emit?(d)
    }

    // ------------------------------------------------------------------ commands of the page (nativeplay.js cmd)
    private func pick(_ type: String, _ tid: Int) {
        if type == "audio" { chosenAudio = tid; player.currentAudioTrackIndex = Int32(tid) }
        else { subChosen = true; chosenSub = tid; player.currentVideoSubTitleIndex = Int32(tid) }
        trackSig = ""          // the next tick reports the change to the page
    }

    private func toggle() { if player.isPlaying || (recovering && !wantPaused) { pause() } else { play() } }

    private func skipBy(_ d: Double) {                   // 23/12: the system's ±10 s (a headset / car may ask for another step)
        let t = (seekTarget ?? position) + d, len = duration
        seek(to: max(0, len > 0 ? min(len - 1, t) : t))
    }

    func play() { wantPaused = false; userPaused = false; lastAdvance = Date(); if !recovering { player.play() } }
    func pause() { userPaused = true; if player.isPlaying && !recovering { player.pause() } else { wantPaused = true } }

    func seek(to s: Double) {
        guard !live else { return }
        if recovering {                                  // 24/12: the reopen starts there instead
            holdPos = max(0, s)
            send("time", ["pos": s, "buffered": s, "playing": !wantPaused])
            send("state", ["state": "seeked"])
            return
        }
        lastAdvance = Date()
        seekTarget = s
        player.time = VLCTime(int: Int32(max(0, min(s, 2_000_000)) * 1000))
        send("time", ["pos": s, "buffered": s, "playing": player.isPlaying])
    }

    func command(_ name: String, _ value: Any?) {
        let num = (value as? NSNumber)?.doubleValue ?? Double(String(describing: value ?? "")) ?? 0
        switch name {
        case "play": play()
        case "pause": pause()
        case "seek": seek(to: num)
        case "rate": player.rate = Float(max(0.25, min(4, num == 0 ? 1 : num)))
        case "volume": if let a = player.audio as VLCAudio? { a.volume = Int32(max(0, min(1, num)) * 100) }
        case "mute": if let a = player.audio as VLCAudio? { a.isMuted = (value as? Bool) ?? (num != 0) }
        case "audio": pick("audio", Int(num))
        case "sub": pick("sub", Int(num))
        case "fit": cover = (value as? String) == "cover"; placeVideo()
        case "subUrl":                                       // an external subtitle file (srt / ass / vtt) by address
            if let s = value as? String, let u = URL(string: s), let sc = u.scheme?.lowercased(), sc == "https" || sc == "http" {
                extraSubs.append(u)
                subChosen = true
                _ = player.addPlaybackSlave(u, type: .subtitle, enforce: true)
                trackSig = ""
            }
        case "close": finish()
        default: break
        }
    }

#if !os(macOS)
    /// a phone call / another app's sound: held, and on again when the system says so; headphones pulled out: held
    private var heldBySystem = false
    @objc private func interrupted(_ n: Notification) {
        let raw = (n.userInfo?[AVAudioSessionInterruptionTypeKey] as? NSNumber)?.uintValue ?? 0
        let opt = (n.userInfo?[AVAudioSessionInterruptionOptionKey] as? NSNumber)?.uintValue ?? 0
        DispatchQueue.main.async { [weak self] in
            guard let self = self, !self.closed else { return }
            if raw == AVAudioSession.InterruptionType.began.rawValue {
                if self.player.isPlaying { self.heldBySystem = true; self.pause() }
            } else if self.heldBySystem {
                self.heldBySystem = false
                try? AVAudioSession.sharedInstance().setActive(true)
                if AVAudioSession.InterruptionOptions(rawValue: opt).contains(.shouldResume) { self.play() }
            }
        }
    }

    @objc private func routeChanged(_ n: Notification) {
        let raw = (n.userInfo?[AVAudioSessionRouteChangeReasonKey] as? NSNumber)?.uintValue ?? 0
        guard raw == AVAudioSession.RouteChangeReason.oldDeviceUnavailable.rawValue else { return }
        DispatchQueue.main.async { [weak self] in
            if let self = self, !self.closed, self.player.isPlaying { self.pause() }
        }
    }
#endif

    func finish() {
        if closed { return }
        closed = true
        timer?.invalidate()
        timer = nil
        nowPlaying?.stop()                                  // 23/12: the system's controls go back to WebKit / nobody
        nowPlaying = nil
        NotificationCenter.default.removeObserver(self)
        player.stop()
        player.drawable = nil
        removeFromSuperview()
    }

    deinit { timer?.invalidate() }
}

// what the app's player takes (web/nativeplay.js caps v1) and how a link's request headers reach VLC
enum NativePlayerHub {
    static let caps: [String: Any] = [
        "v": 1, "engine": "vlc",
        "containers": ["mp4", "m4v", "mov", "mkv", "mka", "webm", "ts", "m2ts", "mpegts", "flv", "avi", "wmv", "asf", "ogg", "ogv",
                       "mp3", "aac", "flac", "wav", "hls", "dash"],
        "video": ["h264", "hevc", "vp8", "vp9", "av1", "mpeg4", "mpeg2", "vc1", "wmv"],
        "audio": ["aac", "mp3", "opus", "vorbis", "flac", "pcm", "ac3", "eac3", "dts", "truehd", "wma"],
        "subs": ["srt", "ass", "ssa", "webvtt", "ttml", "tx3g", "pgs", "vobsub", "dvb"],
        "tenbit": true, "tg": true, "pip": false, "under": true
    ]

    /// who reads the link: the app (MediaProxy.swift: request headers, and every file over https - a frozen connection is
    /// replaced) or libVLC itself (live channels, playlists, plain http; user agent and referrer are its own options)
    static func plan(_ headers: [String: String], url: String, mime: String, live: Bool) -> (options: [String], proxy: Bool) {
        var opts: [String] = []
        var needs = false
        for (k, v) in headers {
            switch k.lowercased() {
            case "user-agent": opts.append(":http-user-agent=" + v)
            case "referer", "referrer": opts.append(":http-referrer=" + v)
            case "range", "accept", "accept-encoding", "connection", "host": break
            default: needs = true
            }
        }
        return (opts, PlayerPolicy.readsLink(url: url, mime: mime, live: live, needsHeaders: needs))
    }
}
