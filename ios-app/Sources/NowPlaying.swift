import Foundation
import MediaPlayer

// 23/12: the app's own player (VLC) answers the system's media controls: the lock screen and Control Center, AirPods / a
// Bluetooth headset or car, CarPlay's Now Playing, a Mac's media keys, Touch Bar and Control Center. WebKit does this by
// itself for the page's own <video>; VLC is not WebKit, so before this those keys reached nothing while the app's player
// played. Next / previous / stop go to the page as its media keys (the next episode / channel, closing the player - the
// same keys as the Android app's steering-wheel keys). One instance per open player; stop() takes every handler off again
// and gives each command back the state it had. One file for the iOS and the Mac app (mac-app/project.yml).
final class NowPlaying {
    struct Actions {
        var play: () -> Void
        var pause: () -> Void
        var toggle: () -> Void
        var skip: (Double) -> Void          // seconds: + forward, - back
        var seek: (Double) -> Void          // to this second
        var pageKey: (String) -> Void       // "MediaTrackNext" / "MediaTrackPrevious" / "MediaStop" for the page's player
    }

    private var targets: [(command: MPRemoteCommand, target: Any, was: Bool)] = []
    private var shownPlaying: Bool?
    private var shownAt = Date.distantPast
    private var shownPos = 0.0
    private var shownTitle = ""

    init(live: Bool, _ a: Actions) {
        let c = MPRemoteCommandCenter.shared()
        var list: [(command: MPRemoteCommand, target: Any, was: Bool)] = []
        func on(_ cmd: MPRemoteCommand, _ f: @escaping (MPRemoteCommandEvent) -> MPRemoteCommandHandlerStatus) {
            let was = cmd.isEnabled
            cmd.isEnabled = true
            list.append((command: cmd, target: cmd.addTarget(handler: f), was: was))
        }
        on(c.playCommand) { _ in a.play(); return .success }
        on(c.pauseCommand) { _ in a.pause(); return .success }
        on(c.togglePlayPauseCommand) { _ in a.toggle(); return .success }
        on(c.stopCommand) { _ in a.pageKey("MediaStop"); return .success }
        on(c.nextTrackCommand) { _ in a.pageKey("MediaTrackNext"); return .success }
        on(c.previousTrackCommand) { _ in a.pageKey("MediaTrackPrevious"); return .success }
        if !live {                          // a live channel has no time line: no ±10 s, no scrubbing
            c.skipForwardCommand.preferredIntervals = [10]
            c.skipBackwardCommand.preferredIntervals = [10]
            on(c.skipForwardCommand) { e in a.skip((e as? MPSkipIntervalCommandEvent)?.interval ?? 10); return .success }
            on(c.skipBackwardCommand) { e in a.skip(-((e as? MPSkipIntervalCommandEvent)?.interval ?? 10)); return .success }
            on(c.changePlaybackPositionCommand) { e in
                guard let p = e as? MPChangePlaybackPositionCommandEvent else { return .commandFailed }
                a.seek(p.positionTime)
                return .success
            }
        }
        targets = list
    }

    /// What plays, for the lock screen / Control Center / CarPlay. Cheap to call on every tick: it writes when the state
    /// or the title changed, the clock jumped (a seek), or every 5 s.
    func update(title: String, position: Double, duration: Double, playing: Bool, live: Bool) {
        let now = Date()
        let expected = shownPos + (shownPlaying == true ? now.timeIntervalSince(shownAt) : 0)
        if shownPlaying == playing && shownTitle == title && abs(position - expected) < 2 && now.timeIntervalSince(shownAt) < 5 { return }
        shownPlaying = playing; shownAt = now; shownPos = position; shownTitle = title
        var info: [String: Any] = [MPMediaItemPropertyTitle: title.isEmpty ? "BN Stream" : title,
                                   MPNowPlayingInfoPropertyElapsedPlaybackTime: max(0, position),
                                   MPNowPlayingInfoPropertyPlaybackRate: playing ? 1.0 : 0.0]
        if live { info[MPNowPlayingInfoPropertyIsLiveStream] = true }
        else if duration > 0 { info[MPMediaItemPropertyPlaybackDuration] = duration }
        MPNowPlayingInfoCenter.default().nowPlayingInfo = info
        #if os(macOS)
        MPNowPlayingInfoCenter.default().playbackState = playing ? .playing : .paused
        #endif
    }

    func stop() {
        for t in targets {
            t.command.removeTarget(t.target)
            t.command.isEnabled = t.was
        }
        targets = []
        MPNowPlayingInfoCenter.default().nowPlayingInfo = nil
        #if os(macOS)
        MPNowPlayingInfoCenter.default().playbackState = .stopped
        #endif
    }

    deinit { if !targets.isEmpty { stop() } }
}
