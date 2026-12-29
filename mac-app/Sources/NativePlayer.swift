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
    var onNext: ((Bool) -> Void)?            // 11.17.0: the next-episode popup: true = play it, false = its x
    var onPageKey: ((String) -> Void)?       // 23/12: next / previous / stop of the system's media controls, for the page

    private let player = VLCMediaPlayer()
    private var media: VLCMedia
    private let url: URL
    private let baseOptions: [String]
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
    private let nextBox = NSView()                       // 11.17.0: the small popup of the next episode
    private let nextText = NSTextField(labelWithString: "")
    private let nextName = NSTextField(labelWithString: "")
    private let nextPlay = NSButton()
    private let nextClose = NSButton()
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
    // 24/12: as on iOS (ios-app/Sources/NativePlayer.swift, PlayerPolicy.swift): buf / kbps / net on every tick, a dropped
    // line opened again where it stopped, libVLC's own subtitle pick off until the page / the viewer chooses, the page's style
    private var userPaused = false
    private var lastPos = 0.0, lastGoodPos = 0.0
    private var lastAdvance = Date()
    private var playStateAt: Date?
    private var retries = 0
    private var recovering = false
    private var holdPos: Double?
    private var goodSince = Date()
    private var subChosen = false
    private var chosenAudio: Int?, chosenSub: Int?
    private var restorePending = false

    init(frame: NSRect, id: Int, url: URL, at: Double, live: Bool, paused: Bool, title: String, options: [String]) {
        self.id = id
        self.url = url
        self.live = live
        let opts = options + [":http-reconnect"]
        baseOptions = opts
        wantPaused = paused
        userPaused = paused
        media = NativePlayerView.makeMedia(url, opts, at: at, live: live, retry: 0)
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

    private static func makeMedia(_ url: URL, _ options: [String], at: Double, live: Bool, retry: Int) -> VLCMedia {
        let m = VLCMedia(url: url)
        for o in options { m.addOption(o) }
        m.addOption(":network-caching=\(PlayerPolicy.cacheMs(retry: retry))")
        if at > 0 && !live { m.addOption(":start-time=" + String(format: "%.3f", at)) }
        return m
    }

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
        let now = Date()
        if abs(pos - lastPos) > 0.05 { lastPos = pos; lastAdvance = now }
        if player.isPlaying && pos > 0 && !recovering { lastGoodPos = pos }
        if recovering {                                     // 24/12: a dropped line is being opened again
            if player.isPlaying && pos > 0 && (st == "playing" || st == "paused") {
                recovering = false
                holdPos = nil
                goodSince = now
                lastState = ""
            } else {
                if now.timeIntervalSince(lastTimeEmit) >= 0.5 {
                    lastTimeEmit = now
                    let p = holdPos ?? lastGoodPos
                    send("time", ["pos": p, "buffered": p, "playing": !wantPaused, "buf": !wantPaused, "kbps": 0, "net": 0])
                }
                drawControls(holdPos ?? lastGoodPos)
                return
            }
        }
        if st != lastState {
            lastState = st
            switch st {
            case "playing":
                spinner.stopAnimation(nil)
                if playStateAt == nil { playStateAt = now }
                if wantPaused { wantPaused = false; player.pause(); send("state", ["state": "paused"]) }
                else { send("state", ["state": "playing"]) }
            case "paused":
                spinner.stopAnimation(nil)
                if playStateAt == nil { playStateAt = now }
                send("state", ["state": "paused"])
            case "buffering": spinner.startAnimation(nil); send("state", ["state": "buffering"])
            case "ended":
                if !trouble("ended") { send("ended", [:]) }
            case "error":
                spinner.stopAnimation(nil)
                if !trouble("error") { send("error", ["code": "vlc", "detail": "the file could not be opened"]) }
            default: break
            }
            if recovering { return }
        }
        let listed = player.numberOfAudioTracks > 0 || player.hasVideoOut || now.timeIntervalSince(playStateAt ?? now) >= 1.5
        if !readySent && (st == "playing" || st == "paused") && (duration > 0 || live || pos > 0) && listed { sendReady() }
        if readySent && !frameSent && (player.hasVideoOut || pos > 0) {
            frameSent = true
            goodSince = now
            send("firstframe", ["ms": Int(now.timeIntervalSince(opened) * 1000)])
        }
        if readySent { refreshTracks() }
        if let to = seekTarget, abs(pos - to) < 1.5 || st == "paused" {
            seekTarget = nil
            lastAdvance = now
            send("state", ["state": "seeked"])
        }
        let wantPlay = !userPaused && !wantPaused && st != "ended" && st != "error"
        if retries > 0 && player.isPlaying && now.timeIntervalSince(goodSince) > 60 { retries = 0 }
        if frameSent && wantPlay && seekTarget == nil && now.timeIntervalSince(lastAdvance) > PlayerPolicy.stallSeconds {
            lastAdvance = now
            if trouble("stall") { return }
        }
        if now.timeIntervalSince(lastTimeEmit) >= 0.5 {
            lastTimeEmit = now
            let stats = media.statistics
            let waits = PlayerPolicy.waiting(wantPlay: wantPlay && seekTarget == nil, sinceAdvance: now.timeIntervalSince(lastAdvance),
                                             engineBusy: st != "ended" && st != "error" && st != "stopped")
            if waits { spinner.startAnimation(nil) } else if player.isPlaying { spinner.stopAnimation(nil) }
            let ahead = NativePlayerView.ahead(read: stats.readBytes, demuxed: stats.demuxReadBytes, rate: stats.demuxBitrate)
            send("time", ["pos": seekTarget ?? pos, "buffered": (seekTarget ?? pos) + ahead, "playing": player.isPlaying || st == "buffering" && !wantPaused,
                          "buf": waits, "kbps": PlayerPolicy.kbps(stats.demuxBitrate), "net": PlayerPolicy.kbps(stats.inputBitrate)])
        }
        drawControls(pos)
        nowPlaying?.update(title: titleField.stringValue, position: seekTarget ?? pos, duration: duration, playing: player.isPlaying, live: live)
        if Date() > hideAt && player.isPlaying && bar.alphaValue > 0 {
            NSAnimationContext.runAnimationGroup { $0.duration = 0.25; bar.animator().alphaValue = 0 }
            NSCursor.setHiddenUntilMouseMoves(true)
        }
    }

    /// what libVLC has read past the demuxer, in seconds of the stream's own rate; 0 when unknown
    static func ahead(read: Int32, demuxed: Int32, rate r: Float) -> Double {
        let rate = Double(r) * 1_000_000
        let bytes = Double(read &- demuxed)
        guard rate > 1000, bytes > 0, bytes.isFinite else { return 0 }
        return min(600, bytes / rate)
    }

    @discardableResult
    private func trouble(_ kind: String) -> Bool {
        switch PlayerPolicy.recover(kind: kind, pos: lastGoodPos, dur: duration, live: live, played: frameSent, tries: retries) {
        case .leave: return false
        case .fail:
            if kind == "stall" { spinner.stopAnimation(nil); send("error", ["code": "stall", "detail": "no data from the line"]); return true }
            return false
        case .reopen(let at, let after):
            retries += 1
            recovering = true
            holdPos = live ? nil : at
            spinner.startAnimation(nil)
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

    static func lang(_ name: String) -> String { PlayerPolicy.bracketLang(name) }

    private func signature() -> String {
        "\(player.numberOfAudioTracks)/\(player.numberOfSubtitlesTracks)/\(player.currentAudioTrackIndex)/\(player.currentVideoSubTitleIndex)"
    }

    private func readyInfo(_ list: [[String: Any]]) -> [String: Any] {
        let size = player.videoSize
        return ["dur": live ? 0 : duration, "w": Int(size.width), "h": Int(size.height), "tracks": list, "engine": "vlc",
                "plan": PlayerPolicy.plan(cacheMs: PlayerPolicy.cacheMs(retry: retries), retry: retries)]
    }

    private func sendReady() {
        readySent = true
        settleSubs()
        trackSig = signature()
        send("ready", readyInfo(tracks()))
        rebuildMenus()
    }

    private func refreshTracks() {
        let s = signature()
        if s == trackSig { return }
        settleSubs()
        trackSig = signature()
        send("ready", readyInfo(tracks()))
        rebuildMenus()
    }

    /// 24/12: one subtitle renderer (PlayerPolicy.autoSubOff); after a reopen the chosen tracks come back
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
        if type == "audio" { chosenAudio = tid; player.currentAudioTrackIndex = Int32(tid) }
        else { subChosen = true; chosenSub = tid; player.currentVideoSubTitleIndex = Int32(tid) }
        trackSig = ""
        poke()
    }

    private func poke() {
        hideAt = Date().addingTimeInterval(4)
        if bar.alphaValue < 1 { NSAnimationContext.runAnimationGroup { $0.duration = 0.2; bar.animator().alphaValue = 1 } }
    }

    @objc private func toggle() { poke(); if player.isPlaying || (recovering && !wantPaused) { pause() } else { play() } }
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
        let p = recovering ? (holdPos ?? lastGoodPos) : (position > 0 ? position : lastGoodPos)
        send("time", ["pos": p, "buffered": p, "playing": false])     // the last position, for resume
        let cb = onBack
        finish { cb?() }
    }

    // ------------------------------------------------------------------ commands of the page (nativeplay.js cmd)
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
        case "subUrl":
            if let s = value as? String, let u = URL(string: s), let sc = u.scheme?.lowercased(), sc == "https" || sc == "http" {
                subChosen = true
                _ = player.addPlaybackSlave(u, type: .subtitle, enforce: true)
                trackSig = ""
            }
        case "close": finish(nil)
        default: break
        }
    }

    // 24/12: in the viewer's subtitle style of the page (web/subs.js cueCss: size / colour / box)
    func showCues(_ text: String, style: [String: Any] = [:]) {
        let t = text.trimmingCharacters(in: .whitespacesAndNewlines)
        cueField.stringValue = t.isEmpty ? "" : " " + t.replacingOccurrences(of: "\n", with: " \n ") + " "
        cueField.isHidden = t.isEmpty
        cueField.font = NSFont.systemFont(ofSize: CGFloat(26 * PlayerPolicy.scale((style["size"] as? String) ?? "")), weight: .semibold)
        if let c = PlayerPolicy.color((style["color"] as? String) ?? "") {
            cueField.textColor = NSColor(srgbRed: CGFloat(c.r), green: CGFloat(c.g), blue: CGFloat(c.b), alpha: max(0.4, CGFloat(c.a)))
        } else { cueField.textColor = .white }
        if let b = PlayerPolicy.color((style["bg"] as? String) ?? "") {
            cueField.backgroundColor = NSColor(srgbRed: CGFloat(b.r), green: CGFloat(b.g), blue: CGFloat(b.b), alpha: CGFloat(b.a))
        } else { cueField.backgroundColor = NSColor(white: 0, alpha: 0.5) }
    }

    // ------------------------------------------------------------------ the next episode (11.17.0)
    /// the page's popup (web/player.js nextCard) over the film: this view covers the page's own. An empty text hides it.
    func showNext(text: String, name: String, play: String, close: String) {
        guard !closed else { return }
        if text.isEmpty { nextBox.isHidden = true; return }
        if nextBox.superview == nil { buildNext() }
        nextText.stringValue = text
        nextName.stringValue = name
        nextName.isHidden = name.isEmpty
        nextPlay.title = play
        nextClose.title = close
        nextBox.isHidden = false
    }

    private func buildNext() {
        nextBox.wantsLayer = true
        nextBox.layer?.backgroundColor = NSColor(srgbRed: 0.07, green: 0.08, blue: 0.11, alpha: 0.94).cgColor
        nextBox.layer?.cornerRadius = 14
        nextBox.translatesAutoresizingMaskIntoConstraints = false
        nextText.textColor = .white
        nextText.font = NSFont.systemFont(ofSize: 15, weight: .semibold)
        nextName.textColor = NSColor(white: 1, alpha: 0.75)
        nextName.font = NSFont.systemFont(ofSize: 13)
        nextName.lineBreakMode = .byTruncatingTail
        nextName.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        for b in [nextPlay, nextClose] {
            b.bezelStyle = .rounded
            b.controlSize = .large
            b.target = self
        }
        nextPlay.bezelColor = .controlAccentColor
        nextPlay.action = #selector(nextTap)
        nextClose.action = #selector(nextShut)
        let row = NSStackView(views: [nextPlay, nextClose])
        row.spacing = 8
        let col = NSStackView(views: [nextText, nextName, row])
        col.orientation = .vertical
        col.alignment = .leading
        col.spacing = 7
        col.translatesAutoresizingMaskIntoConstraints = false
        nextBox.addSubview(col)
        addSubview(nextBox)
        NSLayoutConstraint.activate([
            col.leadingAnchor.constraint(equalTo: nextBox.leadingAnchor, constant: 14),
            col.trailingAnchor.constraint(equalTo: nextBox.trailingAnchor, constant: -14),
            col.topAnchor.constraint(equalTo: nextBox.topAnchor, constant: 12),
            col.bottomAnchor.constraint(equalTo: nextBox.bottomAnchor, constant: -12),
            nextBox.widthAnchor.constraint(equalToConstant: 280),
            nextBox.trailingAnchor.constraint(equalTo: trailingAnchor, constant: -20),
            nextBox.bottomAnchor.constraint(equalTo: bar.topAnchor, constant: -20)
        ])
    }

    @objc private func nextTap() { nextBox.isHidden = true; onNext?(true) }
    @objc private func nextShut() { nextBox.isHidden = true; onNext?(false) }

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
