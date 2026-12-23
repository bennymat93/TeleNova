import UIKit
import AVFoundation
import MobileVLCKit

// 11.2.x: the app's own player (MobileVLCKit 3.x, the vendored framework of build.sh) for what WebKit cannot decode:
// MKV, HEVC 10-bit, AC-3 / E-AC-3 / DTS / TrueHD, AVI, WMV, FLAC, embedded subtitles incl. PGS (VLC draws them).
// The page drives it through window.TeleNovaNative.player (bridge.js), the same contract as Android's NativePlayer
// (web/nativeplay.js): open -> {id}, cmd(id, name, value), events 'tn-nplayer' {id, ev, ...}, every time in seconds.
// It is a full-screen view controller with our own controls; the page keeps the clock (time events every 0.5 s: the
// resume store and the AI subtitles stay in sync), and its subtitle lines (external / AI, drawn by nativeplay.js in
// .np-cues) are mirrored here by bridge.js (op npCues). Back closes this view and the page's player.
final class NativePlayerController: UIViewController, UIGestureRecognizerDelegate {
    let id: Int
    var emit: (([String: Any]) -> Void)?
    var onBack: (() -> Void)?
    var onPageKey: ((String) -> Void)?       // 23/12: next / previous / stop of the system's media controls, for the page

    private let player = VLCMediaPlayer()
    private let media: VLCMedia
    private let live: Bool
    private var wantPaused: Bool
    private let titleText: String

    private let videoView = UIView()
    private let controls = UIView()
    private let topBar = UIView()
    private let bottomBar = UIView()
    private let backButton = WideButton(type: .system)
    private let titleLabel = UILabel()
    private let playButton = WideButton(type: .system)
    private let backTen = WideButton(type: .system)
    private let fwdTen = WideButton(type: .system)
    private let audioButton = WideButton(type: .system)
    private let subButton = WideButton(type: .system)
    private let slider = UISlider()
    private let posLabel = UILabel()
    private let durLabel = UILabel()
    private let cueLabel = UILabel()
    private let spinner = UIActivityIndicatorView(style: .large)

    private var timer: Timer?
    private var hideAt = Date().addingTimeInterval(4)
    private let opened = Date()
    private var readySent = false, frameSent = false, closed = false
    private var lastState = ""
    private var lastTimeEmit = Date.distantPast
    private var seekTarget: Double?
    private var dragging = false
    private var trackSig = ""
    private var extraSubs: [URL] = []
    private var nowPlaying: NowPlaying?      // 23/12: lock screen, Control Center, AirPods, a car, CarPlay's Now Playing

    init(id: Int, url: URL, at: Double, live: Bool, paused: Bool, title: String, options: [String]) {
        self.id = id
        self.live = live
        wantPaused = paused
        titleText = title
        let m = VLCMedia(url: url)
        for o in options { m.addOption(o) }
        m.addOption(":network-caching=3000")
        if at > 0 && !live { m.addOption(":start-time=" + String(format: "%.3f", at)) }
        media = m
        super.init(nibName: nil, bundle: nil)
        modalPresentationStyle = .fullScreen
    }

    required init?(coder: NSCoder) { fatalError("not used") }

    override var prefersStatusBarHidden: Bool { true }
    override var prefersHomeIndicatorAutoHidden: Bool { true }
    override var supportedInterfaceOrientations: UIInterfaceOrientationMask {
        UIDevice.current.userInterfaceIdiom == .pad ? .all : .allButUpsideDown
    }

    // ------------------------------------------------------------------ view
    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .black
        try? AVAudioSession.sharedInstance().setCategory(.playback, mode: .moviePlayback, options: [])
        try? AVAudioSession.sharedInstance().setActive(true)

        videoView.frame = view.bounds
        videoView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        videoView.backgroundColor = .black
        view.addSubview(videoView)

        cueLabel.numberOfLines = 0
        cueLabel.textAlignment = .center
        cueLabel.textColor = .white
        cueLabel.font = UIFont.systemFont(ofSize: UIDevice.current.userInterfaceIdiom == .pad ? 30 : 20, weight: .semibold)
        cueLabel.shadowColor = .black
        cueLabel.shadowOffset = CGSize(width: 0, height: 1)
        cueLabel.backgroundColor = UIColor(white: 0, alpha: 0.45)
        cueLabel.layer.cornerRadius = 6
        cueLabel.clipsToBounds = true
        cueLabel.isHidden = true
        cueLabel.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(cueLabel)

        spinner.color = .white
        spinner.hidesWhenStopped = true
        spinner.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(spinner)
        spinner.startAnimating()

        controls.frame = view.bounds
        controls.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        view.addSubview(controls)
        buildControls()

        NSLayoutConstraint.activate([
            spinner.centerXAnchor.constraint(equalTo: view.centerXAnchor),
            spinner.centerYAnchor.constraint(equalTo: view.centerYAnchor),
            cueLabel.centerXAnchor.constraint(equalTo: view.centerXAnchor),
            cueLabel.widthAnchor.constraint(lessThanOrEqualTo: view.widthAnchor, multiplier: 0.9),
            cueLabel.bottomAnchor.constraint(equalTo: view.safeAreaLayoutGuide.bottomAnchor, constant: -70)
        ])

        // 11.14.1 (owner: "after the player's controls go down there is no way to bring them back, a tap on the screen does
        // nothing"): VLC's video output puts its own tap recognizer on the drawable (for disc menus), which won every tap
        // on the picture once the controls were hidden (a view at alpha 0 is not hit-tested, so only the picture was
        // left). The picture takes no touches now, and our tap is recognized together with any other recognizer.
        videoView.isUserInteractionEnabled = false
        let tap = UITapGestureRecognizer(target: self, action: #selector(tapped))
        tap.cancelsTouchesInView = false
        tap.delegate = self
        view.addGestureRecognizer(tap)

        player.drawable = videoView
        player.media = media
        player.play()
        timer = Timer.scheduledTimer(withTimeInterval: 0.25, repeats: true) { [weak self] _ in self?.tick() }
        // 23/12: the system's media controls drive this player (before: they reached nothing while it played)
        nowPlaying = NowPlaying(live: live, NowPlaying.Actions(
            play: { [weak self] in self?.poke(); self?.play() },
            pause: { [weak self] in self?.poke(); self?.pause() },
            toggle: { [weak self] in self?.toggle() },
            skip: { [weak self] d in self?.skipBy(d) },
            seek: { [weak self] t in self?.poke(); self?.seek(to: t) },
            pageKey: { [weak self] k in self?.onPageKey?(k) }))
    }

    // 23/12: a hardware keyboard (iPad, iPhone) - the page's player keys, which this view covers: Space = play / pause,
    // left / right = 10 s, up / down = the controls, Esc = Back. Before, only the page under this view had keys.
    override var canBecomeFirstResponder: Bool { true }
    override func viewDidAppear(_ animated: Bool) { super.viewDidAppear(animated); becomeFirstResponder() }
    override var keyCommands: [UIKeyCommand]? {
        func key(_ input: String, _ action: Selector, _ title: String) -> UIKeyCommand {
            let c = UIKeyCommand(title: title, image: nil, action: action, input: input, modifierFlags: [], propertyList: nil)
            c.wantsPriorityOverSystemBehavior = true       // iOS 15: the arrows / Space are ours, not the focus system's
            return c
        }
        return [key(" ", #selector(toggle), "Play / Pause"),
                key(UIKeyCommand.inputLeftArrow, #selector(rew), "Back 10 s"),
                key(UIKeyCommand.inputRightArrow, #selector(fwd), "Forward 10 s"),
                key(UIKeyCommand.inputUpArrow, #selector(showControls), "Controls"),
                key(UIKeyCommand.inputDownArrow, #selector(showControls), "Controls"),
                key(UIKeyCommand.inputEscape, #selector(back), "Back")]
    }
    @objc private func showControls() { poke() }

    private func icon(_ b: UIButton, _ name: String, _ size: CGFloat = 22) {
        b.setImage(UIImage(systemName: name, withConfiguration: UIImage.SymbolConfiguration(pointSize: size, weight: .semibold)), for: .normal)
        b.tintColor = .white
    }

    private func buildControls() {
        for bar in [topBar, bottomBar] {
            bar.backgroundColor = UIColor(white: 0, alpha: 0.55)
            bar.translatesAutoresizingMaskIntoConstraints = false
            controls.addSubview(bar)
        }
        icon(backButton, "chevron.backward")
        backButton.accessibilityLabel = "Back"
        backButton.addTarget(self, action: #selector(back), for: .touchUpInside)
        titleLabel.text = titleText
        titleLabel.textColor = .white
        titleLabel.font = UIFont.systemFont(ofSize: 16, weight: .semibold)
        icon(audioButton, "speaker.wave.2")
        audioButton.accessibilityLabel = "Audio"
        audioButton.showsMenuAsPrimaryAction = true
        icon(subButton, "captions.bubble")
        subButton.accessibilityLabel = "Subtitles"
        subButton.showsMenuAsPrimaryAction = true
        icon(backTen, "gobackward.10", 26)
        backTen.addTarget(self, action: #selector(rew), for: .touchUpInside)
        icon(fwdTen, "goforward.10", 26)
        fwdTen.addTarget(self, action: #selector(fwd), for: .touchUpInside)
        icon(playButton, "pause.fill", 34)
        playButton.addTarget(self, action: #selector(toggle), for: .touchUpInside)
        slider.minimumTrackTintColor = UIColor(red: 0.29, green: 0.56, blue: 1, alpha: 1)
        slider.addTarget(self, action: #selector(sliderDown), for: .touchDown)
        slider.addTarget(self, action: #selector(sliderMoved), for: .valueChanged)
        slider.addTarget(self, action: #selector(sliderUp), for: [.touchUpInside, .touchUpOutside, .touchCancel])
        for l in [posLabel, durLabel] {
            l.textColor = .white
            l.font = UIFont.monospacedDigitSystemFont(ofSize: 13, weight: .medium)
            l.text = "0:00"
        }
        let top = UIStackView(arrangedSubviews: [backButton, titleLabel, UIView(), audioButton, subButton])
        top.spacing = 16
        top.alignment = .center
        let mid = UIStackView(arrangedSubviews: [backTen, playButton, fwdTen])
        mid.spacing = 48
        mid.alignment = .center
        let seek = UIStackView(arrangedSubviews: [posLabel, slider, durLabel])
        seek.spacing = 10
        seek.alignment = .center
        for s in [top, mid, seek] { s.translatesAutoresizingMaskIntoConstraints = false }
        topBar.addSubview(top)
        controls.addSubview(mid)
        bottomBar.addSubview(seek)
        let g = controls.safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            topBar.leadingAnchor.constraint(equalTo: controls.leadingAnchor),
            topBar.trailingAnchor.constraint(equalTo: controls.trailingAnchor),
            topBar.topAnchor.constraint(equalTo: controls.topAnchor),
            top.leadingAnchor.constraint(equalTo: g.leadingAnchor, constant: 14),
            top.trailingAnchor.constraint(equalTo: g.trailingAnchor, constant: -14),
            top.topAnchor.constraint(equalTo: g.topAnchor, constant: 6),
            top.bottomAnchor.constraint(equalTo: topBar.bottomAnchor, constant: -8),
            top.heightAnchor.constraint(equalToConstant: 44),
            mid.centerXAnchor.constraint(equalTo: controls.centerXAnchor),
            mid.centerYAnchor.constraint(equalTo: controls.centerYAnchor),
            bottomBar.leadingAnchor.constraint(equalTo: controls.leadingAnchor),
            bottomBar.trailingAnchor.constraint(equalTo: controls.trailingAnchor),
            bottomBar.bottomAnchor.constraint(equalTo: controls.bottomAnchor),
            seek.leadingAnchor.constraint(equalTo: g.leadingAnchor, constant: 16),
            seek.trailingAnchor.constraint(equalTo: g.trailingAnchor, constant: -16),
            seek.topAnchor.constraint(equalTo: bottomBar.topAnchor, constant: 8),
            seek.bottomAnchor.constraint(equalTo: g.bottomAnchor, constant: -8),
            seek.heightAnchor.constraint(equalToConstant: 40)
        ])
        posLabel.setContentHuggingPriority(.required, for: .horizontal)
        durLabel.setContentHuggingPriority(.required, for: .horizontal)
        rebuildMenus()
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
        if st != lastState {
            lastState = st
            switch st {
            case "playing":
                spinner.stopAnimating()
                if wantPaused { wantPaused = false; player.pause(); send("state", ["state": "paused"]) }
                else { send("state", ["state": "playing"]) }
            case "paused": spinner.stopAnimating(); send("state", ["state": "paused"])
            case "buffering": spinner.startAnimating(); send("state", ["state": "buffering"])
            case "ended": send("ended", [:])
            case "error":
                spinner.stopAnimating()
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
        nowPlaying?.update(title: titleText, position: seekTarget ?? pos, duration: duration, playing: player.isPlaying, live: live)
        if Date() > hideAt && player.isPlaying && !dragging && controls.alpha > 0 {
            UIView.animate(withDuration: 0.25) { self.controls.alpha = 0 }
        }
    }

    private func tracks() -> [[String: Any]] {
        var out: [[String: Any]] = []
        func add(_ type: String, _ names: [Any]?, _ idx: [Any]?, _ cur: Int32) {
            let n = names ?? [], i = idx ?? []
            for k in 0..<min(n.count, i.count) {
                guard let num = i[k] as? NSNumber, num.intValue >= 0 else { continue }      // -1: the "Disabled" entry
                let name = String(describing: n[k])
                out.append(["id": num.intValue, "type": type, "lang": NativePlayerController.lang(name), "title": name,
                            "on": num.int32Value == cur])
            }
        }
        add("audio", player.audioTrackNames as [Any]?, player.audioTrackIndexes as [Any]?, player.currentAudioTrackIndex)
        add("sub", player.videoSubTitlesNames as [Any]?, player.videoSubTitlesIndexes as [Any]?, player.currentVideoSubTitleIndex)
        return out
    }

    // "Track 2 - [Hebrew]" / "English (AC3 5.1)" -> the part a person reads as the language
    static func lang(_ name: String) -> String {
        if let a = name.range(of: "["), let b = name.range(of: "]", range: a.upperBound..<name.endIndex) {
            return String(name[a.upperBound..<b.lowerBound])
        }
        return name
    }

    private func sendReady() {
        readySent = true
        let size = player.videoSize
        trackSig = signature()
        send("ready", ["dur": live ? 0 : duration, "w": Int(size.width), "h": Int(size.height), "tracks": tracks()])
        rebuildMenus()
    }

    private func signature() -> String {
        "\(player.numberOfAudioTracks)/\(player.numberOfSubtitlesTracks)/\(player.currentAudioTrackIndex)/\(player.currentVideoSubTitleIndex)"
    }

    private func refreshTracks() {
        let s = signature()
        if s == trackSig { return }
        trackSig = s
        // the page learns new / changed tracks through a second 'ready' (nativeplay.js takes it as fresh metadata)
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
        icon(playButton, player.isPlaying ? "pause.fill" : "play.fill", 34)
        let dur = duration
        durLabel.text = live ? "LIVE" : NativePlayerController.clock(dur)
        slider.isEnabled = !live && dur > 0
        if !dragging {
            posLabel.text = NativePlayerController.clock(seekTarget ?? pos)
            slider.value = dur > 0 ? Float((seekTarget ?? pos) / dur) : 0
        }
    }

    private func rebuildMenus() {
        let all = tracks()
        func menu(_ type: String, off: Bool) -> UIMenu {
            var items: [UIMenuElement] = []
            let list = all.filter { ($0["type"] as? String) == type }
            if off {
                let none = !list.contains { ($0["on"] as? Bool) == true }
                items.append(UIAction(title: "Off", state: none ? .on : .off) { [weak self] _ in self?.pick(type, -1) })
            }
            for t in list {
                let tid = (t["id"] as? Int) ?? -1
                items.append(UIAction(title: (t["title"] as? String) ?? "\(tid)", state: (t["on"] as? Bool) == true ? .on : .off) { [weak self] _ in
                    self?.pick(type, tid)
                })
            }
            if items.isEmpty { items.append(UIAction(title: "-", attributes: .disabled) { _ in }) }
            return UIMenu(title: "", children: items)
        }
        audioButton.menu = menu("audio", off: false)
        subButton.menu = menu("sub", off: true)
    }

    private func pick(_ type: String, _ tid: Int) {
        if type == "audio" { player.currentAudioTrackIndex = Int32(tid) } else { player.currentVideoSubTitleIndex = Int32(tid) }
        trackSig = ""          // the next tick reports the change to the page and redraws the menus
        poke()
    }

    private func poke() {
        hideAt = Date().addingTimeInterval(4)
        if controls.alpha < 1 { UIView.animate(withDuration: 0.2) { self.controls.alpha = 1 } }
    }

    func gestureRecognizer(_ g: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer) -> Bool { true }

    @objc private func tapped(_ g: UITapGestureRecognizer) {
        let p = g.location(in: view)
        if controls.alpha > 0, topBar.frame.contains(p) || bottomBar.frame.contains(p) { poke(); return }
        if controls.alpha > 0 && player.isPlaying { hideAt = .distantPast; UIView.animate(withDuration: 0.2) { self.controls.alpha = 0 } }
        else { poke() }
    }

    @objc private func toggle() {
        poke()
        if player.isPlaying { pause() } else { play() }
    }

    @objc private func rew() { poke(); seek(to: max(0, (seekTarget ?? position) - 10)) }
    private func skipBy(_ d: Double) {                   // 23/12: the system's ±10 s (a headset / car may ask for another step)
        poke()
        let t = (seekTarget ?? position) + d, len = duration
        seek(to: max(0, len > 0 ? min(len - 1, t) : t))
    }
    @objc private func fwd() {
        poke()
        let d = duration
        seek(to: d > 0 ? min(d - 1, (seekTarget ?? position) + 10) : (seekTarget ?? position) + 10)
    }
    @objc private func sliderDown() { dragging = true; poke() }
    @objc private func sliderMoved() {
        poke()
        posLabel.text = NativePlayerController.clock(Double(slider.value) * duration)
    }
    @objc private func sliderUp() {
        dragging = false
        seek(to: Double(slider.value) * duration)
    }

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
        case "subUrl":                                       // an external subtitle file (srt / ass / vtt) by address
            if let s = value as? String, let u = URL(string: s), let sc = u.scheme?.lowercased(), sc == "https" || sc == "http" {
                extraSubs.append(u)
                _ = player.addPlaybackSlave(u, type: .subtitle, enforce: true)
                trackSig = ""
            }
        case "close": finish(nil)
        default: break
        }
    }

    // the page's own subtitle lines (external / AI), mirrored from its .np-cues layer
    func showCues(_ text: String) {
        let t = text.trimmingCharacters(in: .whitespacesAndNewlines)
        cueLabel.text = t.isEmpty ? nil : " " + t.replacingOccurrences(of: "\n", with: " \n ") + " "
        cueLabel.isHidden = t.isEmpty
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
        if presentingViewController != nil { dismiss(animated: true) { then?() } } else { then?() }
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
        "tenbit": true, "tg": true, "pip": false, "fullscreen": true
    ]

    /// user agent and referrer are VLC options; any other header needs the loopback proxy (MediaProxy.swift)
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
