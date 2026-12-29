import UIKit
import AVFoundation
import GameController
import MobileVLCKit

// 11.2.x: the app's own player (MobileVLCKit 3.x, the vendored framework of build.sh) for what WebKit cannot decode:
// MKV, HEVC 10-bit, AC-3 / E-AC-3 / DTS / TrueHD, AVI, WMV, FLAC, embedded subtitles incl. PGS (VLC draws them).
// The page drives it through window.TeleNovaNative.player (bridge.js), the same contract as Android's NativePlayer
// (web/nativeplay.js): open -> {id}, cmd(id, name, value), events 'tn-nplayer' {id, ev, ...}, every time in seconds.
// It is a full-screen view controller with our own controls; the page keeps the clock (time events every 0.5 s: the
// resume store and the AI subtitles stay in sync), and its subtitle lines (external / AI, drawn by nativeplay.js in
// .np-cues) are mirrored here by bridge.js (op npCues). Back closes this view and the page's player.
// 24/12 (web parity, PlayerPolicy.swift): the track list with ISO languages and the forced flag (the page's built-in
// subtitle first), libVLC's own subtitle pick switched off until the page / the viewer chooses (one renderer), buf / kbps /
// net on every 'time' tick (the page's spinner and the stall line of the fault log), a dropped line opened again where it
// stopped, the page's subtitle style and place on the cue line, game controllers and the iPad pointer. Shown over the
// page (overFullScreen): the page underneath stays a visible page, so its timers, the AI subtitles and the cue mirror
// run at full speed (a page taken out of the window is throttled by WebKit).
final class NativePlayerController: UIViewController, UIGestureRecognizerDelegate {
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
    private let nextBox = UIView()                       // 11.17.0: the small popup of the next episode
    private let nextText = UILabel()
    private let nextName = UILabel()
    private let nextPlay = UIButton(type: .system)
    private let nextClose = UIButton(type: .system)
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
    // 24/12: the state behind buf / the reopen of a dropped line / one subtitle renderer (PlayerPolicy.swift)
    private var userPaused = false
    private var lastPos = 0.0, lastGoodPos = 0.0
    private var lastAdvance = Date()
    private var playStateAt: Date?
    private var retries = 0
    private var recovering = false
    private var holdPos: Double?
    private var goodSince = Date()
    private var subChosen = false                    // the page or the viewer chose a subtitle track (or none)
    private var chosenAudio: Int?, chosenSub: Int?
    private var restorePending = false
    private var cueBottom: NSLayoutConstraint?
    private var cueShare: Double?                    // the viewer's subtitle place, a share of the height from the bottom
    private var pads: [GCExtendedGamepad] = []
    /// the page's orientation rule (WebViewController: a landscape film turns an iPhone sideways); nil = all but upside down
    var orientations: (() -> UIInterfaceOrientationMask)?

    init(id: Int, url: URL, at: Double, live: Bool, paused: Bool, title: String, options: [String]) {
        self.id = id
        self.url = url
        self.live = live
        let opts = options + [":http-reconnect"]          // 24/12: libVLC's http access picks a dropped line up again
        baseOptions = opts
        wantPaused = paused
        userPaused = paused
        titleText = title
        media = NativePlayerController.makeMedia(url, opts, at: at, live: live, retry: 0)
        super.init(nibName: nil, bundle: nil)
        modalPresentationStyle = .overFullScreen
        modalPresentationCapturesStatusBarAppearance = true
    }

    required init?(coder: NSCoder) { fatalError("not used") }

    private static func makeMedia(_ url: URL, _ options: [String], at: Double, live: Bool, retry: Int) -> VLCMedia {
        let m = VLCMedia(url: url)
        for o in options { m.addOption(o) }
        m.addOption(":network-caching=\(PlayerPolicy.cacheMs(retry: retry))")
        if at > 0 && !live { m.addOption(":start-time=" + String(format: "%.3f", at)) }
        return m
    }

    override var prefersStatusBarHidden: Bool { true }
    override var prefersHomeIndicatorAutoHidden: Bool { true }
    override var supportedInterfaceOrientations: UIInterfaceOrientationMask {
        if let o = orientations?() { return o }
        return UIDevice.current.userInterfaceIdiom == .pad ? .all : .allButUpsideDown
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
        ])
        let cb = cueLabel.bottomAnchor.constraint(equalTo: view.bottomAnchor, constant: -defaultCueBottom())
        cb.isActive = true
        cueBottom = cb

        // 11.14.1 (owner: "after the player's controls go down there is no way to bring them back, a tap on the screen does
        // nothing"): VLC's video output puts its own tap recognizer on the drawable (for disc menus), which won every tap
        // on the picture once the controls were hidden (a view at alpha 0 is not hit-tested, so only the picture was
        // left). The picture takes no touches now, and our tap is recognized together with any other recognizer.
        videoView.isUserInteractionEnabled = false
        let tap = UITapGestureRecognizer(target: self, action: #selector(tapped))
        tap.cancelsTouchesInView = false
        tap.delegate = self
        view.addGestureRecognizer(tap)
        // 24/12: an iPad pointer (trackpad / mouse) over the picture brings the controls, as a tap does
        let hover = UIHoverGestureRecognizer(target: self, action: #selector(hovered(_:)))
        view.addGestureRecognizer(hover)
        for b in [backButton, playButton, backTen, fwdTen, audioButton, subButton] { b.isPointerInteractionEnabled = true }
        // 24/12: game controllers drive this player (the page's own game pad keys never reach it under this view)
        for c in GCController.controllers() { attachPad(c) }
        NotificationCenter.default.addObserver(self, selector: #selector(padConnected(_:)), name: .GCControllerDidConnect, object: nil)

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
                drawControls(holdPos ?? lastGoodPos)
                return
            }
        }
        if st != lastState {
            lastState = st
            switch st {
            case "playing":
                spinner.stopAnimating()
                if playStateAt == nil { playStateAt = now }
                if wantPaused { wantPaused = false; player.pause(); send("state", ["state": "paused"]) }
                else { send("state", ["state": "playing"]) }
            case "paused":
                spinner.stopAnimating()
                if playStateAt == nil { playStateAt = now }
                send("state", ["state": "paused"])
            case "buffering": spinner.startAnimating(); send("state", ["state": "buffering"])
            case "ended":
                if !trouble("ended") { send("ended", [:]) }
            case "error":
                spinner.stopAnimating()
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
        if readySent { refreshTracks() }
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
            if waits { spinner.startAnimating() } else if player.isPlaying { spinner.stopAnimating() }
            let ahead = NativePlayerController.ahead(read: stats.readBytes, demuxed: stats.demuxReadBytes, rate: stats.demuxBitrate)
            send("time", ["pos": seekTarget ?? pos, "buffered": (seekTarget ?? pos) + ahead, "playing": player.isPlaying || st == "buffering" && !wantPaused,
                          "buf": waits, "kbps": PlayerPolicy.kbps(stats.demuxBitrate), "net": PlayerPolicy.kbps(stats.inputBitrate)])
        }
        drawControls(pos)
        nowPlaying?.update(title: titleText, position: seekTarget ?? pos, duration: duration, playing: player.isPlaying, live: live)
        if Date() > hideAt && player.isPlaying && !dragging && controls.alpha > 0 {
            UIView.animate(withDuration: 0.25) { self.controls.alpha = 0 }
            placeCues()
        }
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
            if kind == "stall" { spinner.stopAnimating(); send("error", ["code": "stall", "detail": "no data from the line"]); return true }
            return false
        case .reopen(let at, let after):
            retries += 1
            recovering = true
            holdPos = live ? nil : at
            spinner.startAnimating()
            send("state", ["state": "buffering"])
            DispatchQueue.main.asyncAfter(deadline: .now() + after) { [weak self] in self?.reopen() }
            return true
        }
    }

    private func reopen() {
        guard !closed, recovering else { return }
        let at = live ? 0 : (holdPos ?? lastGoodPos)
        player.stop()
        media = NativePlayerController.makeMedia(url, baseOptions, at: at, live: live, retry: retries)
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
        rebuildMenus()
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
        if type == "audio" { chosenAudio = tid; player.currentAudioTrackIndex = Int32(tid) }
        else { subChosen = true; chosenSub = tid; player.currentVideoSubTitleIndex = Int32(tid) }
        trackSig = ""          // the next tick reports the change to the page and redraws the menus
        poke()
    }

    private func poke() {
        hideAt = Date().addingTimeInterval(4)
        if controls.alpha < 1 { UIView.animate(withDuration: 0.2) { self.controls.alpha = 1 } }
        placeCues()
    }

    func gestureRecognizer(_ g: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer) -> Bool { true }

    @objc private func tapped(_ g: UITapGestureRecognizer) {
        let p = g.location(in: view)
        if controls.alpha > 0, topBar.frame.contains(p) || bottomBar.frame.contains(p) { poke(); return }
        if controls.alpha > 0 && player.isPlaying { hideAt = .distantPast; UIView.animate(withDuration: 0.2) { self.controls.alpha = 0 }; placeCues() }
        else { poke() }
    }

    // 24/12: the iPad pointer moving over the picture shows the controls
    @objc private func hovered(_ g: UIHoverGestureRecognizer) {
        if g.state == .began || g.state == .changed { poke() }
    }

    // ------------------------------------------------------------------ 24/12: game controllers
    // The page's game pad keys (web: X / Y play, LB / RB / LT / RT seek, Start = menu) on this player: A / X / Y play /
    // pause, B back, the pad's left / right and LB / RB 10 s, LT / RT 30 s, up / down / Menu the controls. While this
    // view is up the page does not read the pads (bridge.js), so a press is never handled twice.
    @objc private func padConnected(_ n: Notification) {
        if let c = n.object as? GCController { attachPad(c) }
    }

    private func attachPad(_ c: GCController) {
        guard !closed, let g = c.extendedGamepad, !pads.contains(where: { $0 === g }) else { return }
        pads.append(g)
        func on(_ b: GCControllerButtonInput?, _ f: @escaping () -> Void) {
            b?.pressedChangedHandler = { [weak self] _, _, pressed in
                guard pressed, let self = self, !self.closed else { return }
                f()
            }
        }
        on(g.buttonA) { [weak self] in self?.toggle() }
        on(g.buttonX) { [weak self] in self?.toggle() }
        on(g.buttonY) { [weak self] in self?.toggle() }
        on(g.buttonB) { [weak self] in self?.back() }
        on(g.dpad.left) { [weak self] in self?.skipBy(-10) }
        on(g.dpad.right) { [weak self] in self?.skipBy(10) }
        on(g.leftShoulder) { [weak self] in self?.skipBy(-10) }
        on(g.rightShoulder) { [weak self] in self?.skipBy(10) }
        on(g.leftTrigger) { [weak self] in self?.skipBy(-30) }
        on(g.rightTrigger) { [weak self] in self?.skipBy(30) }
        on(g.dpad.up) { [weak self] in self?.poke() }
        on(g.dpad.down) { [weak self] in self?.poke() }
        on(g.buttonMenu) { [weak self] in self?.poke() }
    }

    private func detachPads() {
        for g in pads {
            for b in [g.buttonA, g.buttonB, g.buttonX, g.buttonY, g.leftShoulder, g.rightShoulder, g.leftTrigger, g.rightTrigger,
                      g.dpad.left, g.dpad.right, g.dpad.up, g.dpad.down, g.buttonMenu] as [GCControllerButtonInput] {
                b.pressedChangedHandler = nil
            }
        }
        pads = []
    }

    @objc private func toggle() {
        poke()
        if player.isPlaying || (recovering && !wantPaused) { pause() } else { play() }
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
        case "subUrl":                                       // an external subtitle file (srt / ass / vtt) by address
            if let s = value as? String, let u = URL(string: s), let sc = u.scheme?.lowercased(), sc == "https" || sc == "http" {
                extraSubs.append(u)
                subChosen = true
                _ = player.addPlaybackSlave(u, type: .subtitle, enforce: true)
                trackSig = ""
            }
        case "close": finish(nil)
        default: break
        }
    }

    // the page's own subtitle lines (external / AI), mirrored from its .np-cues layer
    // 24/12: in the viewer's style of the page (web/subs.js cueCss: size, colour, box) and at the place they chose
    func showCues(_ text: String, style: [String: Any] = [:]) {
        let t = text.trimmingCharacters(in: .whitespacesAndNewlines)
        cueLabel.text = t.isEmpty ? nil : " " + t.replacingOccurrences(of: "\n", with: " \n ") + " "
        cueLabel.isHidden = t.isEmpty
        let base: CGFloat = UIDevice.current.userInterfaceIdiom == .pad ? 30 : 20
        let k = CGFloat(PlayerPolicy.scale((style["size"] as? String) ?? ""))
        cueLabel.font = UIFont.systemFont(ofSize: base * k, weight: .semibold)
        if let c = PlayerPolicy.color((style["color"] as? String) ?? "") {
            cueLabel.textColor = UIColor(red: CGFloat(c.r), green: CGFloat(c.g), blue: CGFloat(c.b), alpha: max(0.4, CGFloat(c.a)))
        } else { cueLabel.textColor = .white }
        if let b = PlayerPolicy.color((style["bg"] as? String) ?? "") {
            cueLabel.backgroundColor = UIColor(red: CGFloat(b.r), green: CGFloat(b.g), blue: CGFloat(b.b), alpha: CGFloat(b.a))
        } else { cueLabel.backgroundColor = UIColor(white: 0, alpha: 0.45) }
        cueShare = (style["pos"] as? NSNumber)?.doubleValue
        placeCues()
    }

    // ------------------------------------------------------------------ the next episode (11.17.0)
    /// the page's popup (web/player.js nextCard) over the film: this window covers the page's own. An empty text hides it.
    func showNext(text: String, name: String, play: String, close: String) {
        guard isViewLoaded, !closed else { return }
        if text.isEmpty { nextBox.isHidden = true; return }
        if nextBox.superview == nil { buildNext() }
        nextText.text = text
        nextName.text = name
        nextName.isHidden = name.isEmpty
        nextPlay.setTitle(play, for: .normal)
        nextClose.setTitle(close, for: .normal)
        view.bringSubviewToFront(nextBox)
        nextBox.isHidden = false
    }

    private func buildNext() {
        nextBox.backgroundColor = UIColor(red: 0.07, green: 0.08, blue: 0.11, alpha: 0.94)
        nextBox.layer.cornerRadius = 14
        nextBox.layer.borderWidth = 1
        nextBox.layer.borderColor = UIColor(white: 1, alpha: 0.14).cgColor
        nextBox.translatesAutoresizingMaskIntoConstraints = false
        nextText.textColor = .white
        nextText.font = UIFont.systemFont(ofSize: 15, weight: .semibold)
        nextName.textColor = UIColor(white: 1, alpha: 0.75)
        nextName.font = UIFont.systemFont(ofSize: 13)
        nextName.lineBreakMode = .byTruncatingTail
        for (b, main) in [(nextPlay, true), (nextClose, false)] {
            b.titleLabel?.font = UIFont.systemFont(ofSize: 15, weight: .semibold)
            b.setTitleColor(main ? .black : .white, for: .normal)
            b.backgroundColor = main ? .white : UIColor(white: 1, alpha: 0.16)
            b.layer.cornerRadius = 10
            b.heightAnchor.constraint(equalToConstant: 44).isActive = true
            b.isPointerInteractionEnabled = true
        }
        nextPlay.addTarget(self, action: #selector(nextTap), for: .touchUpInside)
        nextClose.addTarget(self, action: #selector(nextShut), for: .touchUpInside)
        let row = UIStackView(arrangedSubviews: [nextPlay, nextClose])
        row.spacing = 8
        row.distribution = .fillEqually
        let col = UIStackView(arrangedSubviews: [nextText, nextName, row])
        col.axis = .vertical
        col.spacing = 6
        col.setCustomSpacing(10, after: nextName)
        col.translatesAutoresizingMaskIntoConstraints = false
        nextBox.addSubview(col)
        view.addSubview(nextBox)
        let g = view.safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            col.leadingAnchor.constraint(equalTo: nextBox.leadingAnchor, constant: 14),
            col.trailingAnchor.constraint(equalTo: nextBox.trailingAnchor, constant: -14),
            col.topAnchor.constraint(equalTo: nextBox.topAnchor, constant: 12),
            col.bottomAnchor.constraint(equalTo: nextBox.bottomAnchor, constant: -12),
            nextBox.widthAnchor.constraint(equalToConstant: 260),
            nextBox.trailingAnchor.constraint(equalTo: g.trailingAnchor, constant: -16),
            nextBox.topAnchor.constraint(equalTo: g.topAnchor, constant: 64)       // (at the bottom it lay over the subtitles)
        ])
    }

    @objc private func nextTap() { nextBox.isHidden = true; onNext?(true) }
    @objc private func nextShut() { nextBox.isHidden = true; onNext?(false) }

    private func defaultCueBottom() -> CGFloat { view.safeAreaInsets.bottom + 70 }

    /// the viewer's place (a share of the height), above the bottom bar while the controls show
    private func placeCues() {
        guard let c = cueBottom, isViewLoaded else { return }
        let h = Double(view.bounds.height), minimum = Double(view.safeAreaInsets.bottom) + 16
        var b = CGFloat(PlayerPolicy.cueBottom(share: cueShare, height: h, minimum: minimum) ?? Double(defaultCueBottom()))
        if controls.alpha > 0 { b = max(b, view.bounds.height - bottomBar.frame.minY + 10) }
        if abs(c.constant + b) > 0.5 { c.constant = -b }
    }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        placeCues()
    }

    func finish(_ then: (() -> Void)?) {
        if closed { then?(); return }
        closed = true
        timer?.invalidate()
        timer = nil
        nowPlaying?.stop()                                  // 23/12: the system's controls go back to WebKit / nobody
        nowPlaying = nil
        detachPads()                                        // 24/12
        NotificationCenter.default.removeObserver(self, name: .GCControllerDidConnect, object: nil)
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
