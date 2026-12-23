import Cocoa
import VLCKit

// 11.4.0: the app's own player on the Mac (VLCKit 3.x for macOS, the vendored framework of build.sh), for what WebKit
// cannot decode: MKV, HEVC 10-bit, AC-3 / E-AC-3 / DTS / TrueHD, AVI, WMV, FLAC, embedded subtitles incl. PGS.
// The same contract as the iOS app (ios-app/Sources/NativePlayer.swift) and Android: the page drives it through
// window.TeleNovaNative.player (Resources/bridge.js): open -> {id}, cmd(id, name, value), events 'tn-nplayer'
// {id, ev, ...}, every time in seconds. It is a view laid over the page in the same window (like OfficialPlayerView),
// with its own bar; keys: space = play / pause, left / right = 10 s, up / down = volume, Esc = back, f = full screen.
final class NativePlayerView: NSView {
    let id: Int
    var emit: (([String: Any]) -> Void)?
    var onBack: (() -> Void)?
    var onPageKey: ((String) -> Void)?       // 23/12: next / previous / stop of the system's media controls, for the page

    private let player = VLCMediaPlayer()
    private let media: VLCMedia
    private let live: Bool
    private var wantPaused: Bool

    private let videoView = VLCVideoView()
    private let bar = NSVisualEffectView()
    private let backButton = NSButton()
    private let titleField = NSTextField(labelWithString: "")
    private let playButton = NSButton()
    private let rewButton = NSButton()
    private let fwdButton = NSButton()
    private let audioButton = NSPopUpButton(frame: .zero, pullsDown: true)
    private let subButton = NSPopUpButton(frame: .zero, pullsDown: true)
    private let slider = NSSlider(value: 0, minValue: 0, maxValue: 1, target: nil, action: nil)
    private let posField = NSTextField(labelWithString: "0:00")
    private let durField = NSTextField(labelWithString: "0:00")
    private let cueField = NSTextField(wrappingLabelWithString: "")
    private let spinner = NSProgressIndicator()

    private var timer: Timer?
    private var hideAt = Date().addingTimeInterval(4)
    private let opened = Date()
    private var readySent = false, frameSent = false, closed = false
    private var lastState = ""
    private var lastTimeEmit = Date.distantPast
    private var seekTarget: Double?
    private var trackSig = ""
    private var tracking: NSTrackingArea?
    private var nowPlaying: NowPlaying?      // 23/12: the Mac's media keys, Touch Bar, Control Center, AirPods

    init(frame: NSRect, id: Int, url: URL, at: Double, live: Bool, paused: Bool, title: String, options: [String]) {
        self.id = id
        self.live = live
        wantPaused = paused
        let m = VLCMedia(url: url)
        for o in options { m.addOption(o) }
        m.addOption(":network-caching=3000")
        if at > 0 && !live { m.addOption(":start-time=" + String(format: "%.3f", at)) }
        media = m
        super.init(frame: frame)
        autoresizingMask = [.width, .height]
        wantsLayer = true
        layer?.backgroundColor = NSColor.black.cgColor
        titleField.stringValue = title
        build()
        player.drawable = videoView
        player.media = media
        player.play()
        timer = Timer.scheduledTimer(withTimeInterval: 0.25, repeats: true) { [weak self] _ in self?.tick() }
        // 23/12: the system's media controls drive this player (before: F8 / AirPods / the Touch Bar reached nothing)
        nowPlaying = NowPlaying(live: live, NowPlaying.Actions(
            play: { [weak self] in self?.poke(); self?.play() },
            pause: { [weak self] in self?.poke(); self?.pause() },
            toggle: { [weak self] in self?.toggle() },
            skip: { [weak self] d in self?.skipBy(d) },
            seek: { [weak self] t in self?.poke(); self?.seek(to: t) },
            pageKey: { [weak self] k in self?.onPageKey?(k) }))
    }

    required init?(coder: NSCoder) { fatalError("not used") }

    override var acceptsFirstResponder: Bool { true }

    // ------------------------------------------------------------------ view
    private func button(_ b: NSButton, _ symbol: String, _ tip: String, _ action: Selector) {
        b.bezelStyle = .regularSquare
        b.isBordered = false
        b.image = NSImage(systemSymbolName: symbol, accessibilityDescription: tip)
        b.contentTintColor = .white
        b.toolTip = tip
        b.target = self
        b.action = action
        b.translatesAutoresizingMaskIntoConstraints = false
    }

    private func build() {
        videoView.frame = bounds
        videoView.autoresizingMask = [.width, .height]
        videoView.backColor = .black
        addSubview(videoView)

        cueField.alignment = .center
        cueField.textColor = .white
        cueField.font = NSFont.systemFont(ofSize: 26, weight: .semibold)
        cueField.drawsBackground = true
        cueField.backgroundColor = NSColor(white: 0, alpha: 0.5)
        cueField.isHidden = true
        cueField.translatesAutoresizingMaskIntoConstraints = false
        addSubview(cueField)

        spinner.style = .spinning
        spinner.controlSize = .regular
        spinner.isDisplayedWhenStopped = false
        spinner.appearance = NSAppearance(named: .darkAqua)
        spinner.translatesAutoresizingMaskIntoConstraints = false
        addSubview(spinner)
        spinner.startAnimation(nil)

        bar.material = .hudWindow
        bar.blendingMode = .withinWindow
        bar.state = .active
        bar.appearance = NSAppearance(named: .darkAqua)
        bar.translatesAutoresizingMaskIntoConstraints = false
        addSubview(bar)

        button(backButton, "chevron.backward", "Back (Esc)", #selector(back))
        button(rewButton, "gobackward.10", "-10 s", #selector(rew))
        button(playButton, "pause.fill", "Play / pause (space)", #selector(toggle))
        button(fwdButton, "goforward.10", "+10 s", #selector(fwd))
        titleField.textColor = .white
        titleField.lineBreakMode = .byTruncatingTail
        titleField.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        for p in [audioButton, subButton] {
            p.translatesAutoresizingMaskIntoConstraints = false
            p.bezelStyle = .texturedRounded
            p.target = self
        }
        audioButton.action = #selector(pickAudio(_:))
        subButton.action = #selector(pickSub(_:))
        slider.target = self
        slider.action = #selector(sliderMoved)
        slider.isContinuous = false
        for f in [posField, durField] {
            f.textColor = .white
            f.font = NSFont.monospacedDigitSystemFont(ofSize: 12, weight: .medium)
        }
        let row = NSStackView(views: [backButton, rewButton, playButton, fwdButton, posField, slider, durField, audioButton, subButton])
        row.spacing = 12
        row.alignment = .centerY
        row.translatesAutoresizingMaskIntoConstraints = false
        let col = NSStackView(views: [titleField, row])
        col.orientation = .vertical
        col.alignment = .leading
        col.spacing = 4
        col.translatesAutoresizingMaskIntoConstraints = false
        bar.addSubview(col)
        NSLayoutConstraint.activate([
            spinner.centerXAnchor.constraint(equalTo: centerXAnchor),
            spinner.centerYAnchor.constraint(equalTo: centerYAnchor),
            bar.leadingAnchor.constraint(equalTo: leadingAnchor),
            bar.trailingAnchor.constraint(equalTo: trailingAnchor),
            bar.bottomAnchor.constraint(equalTo: bottomAnchor),
            col.leadingAnchor.constraint(equalTo: bar.leadingAnchor, constant: 16),
            col.trailingAnchor.constraint(equalTo: bar.trailingAnchor, constant: -16),
            col.topAnchor.constraint(equalTo: bar.topAnchor, constant: 8),
            col.bottomAnchor.constraint(equalTo: bar.bottomAnchor, constant: -10),
            row.widthAnchor.constraint(equalTo: col.widthAnchor),
            slider.widthAnchor.constraint(greaterThanOrEqualToConstant: 120),
            audioButton.widthAnchor.constraint(lessThanOrEqualToConstant: 180),
            subButton.widthAnchor.constraint(lessThanOrEqualToConstant: 180),
            cueField.centerXAnchor.constraint(equalTo: centerXAnchor),
            cueField.widthAnchor.constraint(lessThanOrEqualTo: widthAnchor, multiplier: 0.85),
            cueField.bottomAnchor.constraint(equalTo: bar.topAnchor, constant: -16)
        ])
        rebuildMenus()
    }

    override func updateTrackingAreas() {
        super.updateTrackingAreas()
        if let t = tracking { removeTrackingArea(t) }
        let t = NSTrackingArea(rect: bounds, options: [.mouseMoved, .activeInKeyWindow, .inVisibleRect], owner: self, userInfo: nil)
        addTrackingArea(t)
        tracking = t
    }

    override func mouseMoved(with event: NSEvent) { poke() }
    override func mouseDown(with event: NSEvent) {
        if event.clickCount == 2 { window?.toggleFullScreen(nil) } else { poke() }
    }

    override func keyDown(with event: NSEvent) {
        poke()
        switch event.keyCode {
        case 49: toggle()                                   // space
        case 123: rew()                                     // left
        case 124: fwd()                                     // right
        case 126: volume(+10)                               // up
        case 125: volume(-10)                               // down
        case 53:                                            // Esc: leave full screen first, then back
            if let w = window, w.styleMask.contains(.fullScreen) { w.toggleFullScreen(nil) } else { back() }
        default:
            if event.charactersIgnoringModifiers?.lowercased() == "f" { window?.toggleFullScreen(nil) }
            else { super.keyDown(with: event) }
        }
    }

    private func volume(_ d: Int32) {
        guard let a = player.audio as VLCAudio? else { return }
        a.volume = max(0, min(200, a.volume + d))
    }

    // ------------------------------------------------------------------ the clock (polling, as on iOS)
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
        if st != lastState {
            lastState = st
            switch st {
            case "playing":
                spinner.stopAnimation(nil)
                if wantPaused { wantPaused = false; player.pause(); send("state", ["state": "paused"]) }
                else { send("state", ["state": "playing"]) }
            case "paused": spinner.stopAnimation(nil); send("state", ["state": "paused"])
            case "buffering": spinner.startAnimation(nil); send("state", ["state": "buffering"])
            case "ended": send("ended", [:])
            case "error":
                spinner.stopAnimation(nil)
                send("error", ["code": "vlc", "detail": "the file could not be opened"])
            default: break
            }
        }
        if !readySent && (st == "playing" || st == "paused") && (duration > 0 || live || pos > 0) { sendReady() }
        if readySent && !frameSent && (player.hasVideoOut || pos > 0) {
            frameSent = true
            send("firstframe", ["ms": Int(Date().timeIntervalSince(opened) * 1000)])
        }
        if readySent { refreshTracks() }
        if let to = seekTarget, abs(pos - to) < 1.5 || st == "paused" {
            seekTarget = nil
            send("state", ["state": "seeked"])
        }
        if Date().timeIntervalSince(lastTimeEmit) >= 0.5 {
            lastTimeEmit = Date()
            send("time", ["pos": seekTarget ?? pos, "buffered": pos, "playing": player.isPlaying || st == "buffering" && !wantPaused])
        }
        drawControls(pos)
        nowPlaying?.update(title: titleField.stringValue, position: seekTarget ?? pos, duration: duration, playing: player.isPlaying, live: live)
        if Date() > hideAt && player.isPlaying && bar.alphaValue > 0 {
            NSAnimationContext.runAnimationGroup { $0.duration = 0.25; bar.animator().alphaValue = 0 }
            NSCursor.setHiddenUntilMouseMoves(true)
        }
    }

    private func tracks() -> [[String: Any]] {
        var out: [[String: Any]] = []
        func add(_ type: String, _ names: [Any]?, _ idx: [Any]?, _ cur: Int32) {
            let n = names ?? [], i = idx ?? []
            for k in 0..<min(n.count, i.count) {
                guard let num = i[k] as? NSNumber, num.intValue >= 0 else { continue }      // -1: the "Disabled" entry
                let name = String(describing: n[k])
                out.append(["id": num.intValue, "type": type, "lang": NativePlayerView.lang(name), "title": name,
                            "on": num.int32Value == cur])
            }
        }
        add("audio", player.audioTrackNames as [Any]?, player.audioTrackIndexes as [Any]?, player.currentAudioTrackIndex)
        add("sub", player.videoSubTitlesNames as [Any]?, player.videoSubTitlesIndexes as [Any]?, player.currentVideoSubTitleIndex)
        return out
    }

    static func lang(_ name: String) -> String {
        if let a = name.range(of: "["), let b = name.range(of: "]", range: a.upperBound..<name.endIndex) {
            return String(name[a.upperBound..<b.lowerBound])
        }
        return name
    }

    private func signature() -> String {
        "\(player.numberOfAudioTracks)/\(player.numberOfSubtitlesTracks)/\(player.currentAudioTrackIndex)/\(player.currentVideoSubTitleIndex)"
    }

    private func sendReady() {
        readySent = true
        trackSig = signature()
        let size = player.videoSize
        send("ready", ["dur": live ? 0 : duration, "w": Int(size.width), "h": Int(size.height), "tracks": tracks()])
        rebuildMenus()
    }

    private func refreshTracks() {
        let s = signature()
        if s == trackSig { return }
        trackSig = s
        let size = player.videoSize
        send("ready", ["dur": live ? 0 : duration, "w": Int(size.width), "h": Int(size.height), "tracks": tracks()])
        rebuildMenus()
    }

    private func send(_ ev: String, _ extra: [String: Any]) {
        var d = extra
        d["id"] = id
        d["ev"] = ev
        emit?(d)
    }

    // ------------------------------------------------------------------ controls
    private static func clock(_ s: Double) -> String {
        let t = Int(max(0, s.isFinite ? s : 0))
        return t >= 3600 ? String(format: "%d:%02d:%02d", t / 3600, t / 60 % 60, t % 60) : String(format: "%d:%02d", t / 60, t % 60)
    }

    private func drawControls(_ pos: Double) {
        playButton.image = NSImage(systemSymbolName: player.isPlaying ? "pause.fill" : "play.fill", accessibilityDescription: "Play / pause")
        let dur = duration
        durField.stringValue = live ? "LIVE" : NativePlayerView.clock(dur)
        slider.isEnabled = !live && dur > 0
        posField.stringValue = NativePlayerView.clock(seekTarget ?? pos)
        if !(slider.cell?.isHighlighted ?? false) { slider.doubleValue = dur > 0 ? (seekTarget ?? pos) / dur : 0 }
    }

    private func rebuildMenus() {
        let all = tracks()
        func fill(_ p: NSPopUpButton, _ type: String, _ head: String, off: Bool) {
            p.removeAllItems()
            p.addItem(withTitle: head)                          // a pull-down shows its first item as the title
            let list = all.filter { ($0["type"] as? String) == type }
            if off {
                p.addItem(withTitle: "Off")
                p.lastItem?.tag = -1
                p.lastItem?.state = list.contains { ($0["on"] as? Bool) == true } ? .off : .on
            }
            for t in list {
                p.addItem(withTitle: (t["title"] as? String) ?? "-")
                p.lastItem?.tag = (t["id"] as? Int) ?? -1
                p.lastItem?.state = (t["on"] as? Bool) == true ? .on : .off
            }
            p.isEnabled = !list.isEmpty || off
        }
        fill(audioButton, "audio", "Audio", off: false)
        fill(subButton, "sub", "Subtitles", off: true)
    }

    @objc private func pickAudio(_ p: NSPopUpButton) { if let i = p.selectedItem, p.indexOfSelectedItem > 0 { pick("audio", i.tag) } }
    @objc private func pickSub(_ p: NSPopUpButton) { if let i = p.selectedItem, p.indexOfSelectedItem > 0 { pick("sub", i.tag) } }

    private func pick(_ type: String, _ tid: Int) {
        if type == "audio" { player.currentAudioTrackIndex = Int32(tid) } else { player.currentVideoSubTitleIndex = Int32(tid) }
        trackSig = ""
        poke()
    }

    private func poke() {
        hideAt = Date().addingTimeInterval(4)
        if bar.alphaValue < 1 { NSAnimationContext.runAnimationGroup { $0.duration = 0.2; bar.animator().alphaValue = 1 } }
    }

    @objc private func toggle() { poke(); if player.isPlaying { pause() } else { play() } }
    @objc private func rew() { poke(); seek(to: max(0, (seekTarget ?? position) - 10)) }
    private func skipBy(_ d: Double) {                   // 23/12: the system's ±10 s
        poke()
        let t = (seekTarget ?? position) + d, len = duration
        seek(to: max(0, len > 0 ? min(len - 1, t) : t))
    }
    @objc private func fwd() {
        poke()
        let d = duration
        seek(to: d > 0 ? min(d - 1, (seekTarget ?? position) + 10) : (seekTarget ?? position) + 10)
    }
    @objc private func sliderMoved() { poke(); seek(to: slider.doubleValue * duration) }

    @objc private func back() {
        send("time", ["pos": position, "buffered": position, "playing": false])     // the last position, for resume
        let cb = onBack
        finish { cb?() }
    }

    // ------------------------------------------------------------------ commands of the page (nativeplay.js cmd)
    func play() { wantPaused = false; player.play() }
    func pause() { if player.isPlaying { player.pause() } else { wantPaused = true } }

    func seek(to s: Double) {
        guard !live else { return }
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
        case "subUrl":
            if let s = value as? String, let u = URL(string: s), let sc = u.scheme?.lowercased(), sc == "https" || sc == "http" {
                _ = player.addPlaybackSlave(u, type: .subtitle, enforce: true)
                trackSig = ""
            }
        case "close": finish(nil)
        default: break
        }
    }

    func showCues(_ text: String) {
        let t = text.trimmingCharacters(in: .whitespacesAndNewlines)
        cueField.stringValue = t.isEmpty ? "" : " " + t.replacingOccurrences(of: "\n", with: " \n ") + " "
        cueField.isHidden = t.isEmpty
    }

    func finish(_ then: (() -> Void)?) {
        if closed { then?(); return }
        closed = true
        timer?.invalidate()
        timer = nil
        nowPlaying?.stop()                                  // 23/12: the system's controls go back to WebKit / nobody
        nowPlaying = nil
        player.stop()
        player.drawable = nil
        NSCursor.setHiddenUntilMouseMoves(false)
        removeFromSuperview()
        then?()
    }

    deinit { timer?.invalidate() }
}

// what the Mac player takes (web/nativeplay.js caps v1); headers as on iOS (user agent / referrer as VLC options,
// anything else through the loopback proxy MediaProxy.swift, shared with the iOS app)
enum NativePlayerHub {
    static let caps: [String: Any] = [
        "v": 1, "engine": "vlc",
        "containers": ["mp4", "m4v", "mov", "mkv", "mka", "webm", "ts", "m2ts", "mpegts", "flv", "avi", "wmv", "asf", "ogg", "ogv",
                       "mp3", "aac", "flac", "wav", "hls", "dash"],
        "video": ["h264", "hevc", "vp8", "vp9", "av1", "mpeg4", "mpeg2", "vc1", "wmv"],
        "audio": ["aac", "mp3", "opus", "vorbis", "flac", "pcm", "ac3", "eac3", "dts", "truehd", "wma"],
        "subs": ["srt", "ass", "ssa", "webvtt", "ttml", "tx3g", "pgs", "vobsub", "dvb"],
        "tenbit": true, "tg": true, "pip": false, "fullscreen": true
    ]

    static func plan(_ headers: [String: String]) -> (options: [String], proxy: Bool) {
        var opts: [String] = []
        var proxy = false
        for (k, v) in headers {
            switch k.lowercased() {
            case "user-agent": opts.append(":http-user-agent=" + v)
            case "referer", "referrer": opts.append(":http-referrer=" + v)
            case "range", "accept", "accept-encoding", "connection", "host": break
            default: proxy = true
            }
        }
        return (opts, proxy)
    }
}
