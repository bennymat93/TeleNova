import UIKit
import AVFoundation
import Speech

// 24/12: voice search for the page (web/device.js: where TeleNovaNative.voice exists the search box gets a microphone
// button). WKWebView has no Web Speech API, so the app listens itself: Apple's speech recognizer in the page's language
// (he / en / ru / ar), a small sheet "Listening..." with the words so far, Done / Cancel. It ends by itself 1.6 s after the
// last word or after 12 s. Answers the words heard, or nil (cancelled, nothing heard, no permission, no microphone).
// Nothing is kept: the words go to the page's search box and nowhere else.
final class VoiceSearch {
    static let shared = VoiceSearch()

    private var engine: AVAudioEngine?
    private var request: SFSpeechAudioBufferRecognitionRequest?
    private var task: SFSpeechRecognitionTask?
    private var answer: ((String?) -> Void)?
    private var heard = ""
    private var quiet: Timer?
    private var limit: Timer?
    private weak var sheet: UIAlertController?
    private var session: (category: AVAudioSession.Category, mode: AVAudioSession.Mode)?

    static func locale(_ lang: String) -> Locale {
        let l = lang.lowercased().prefix(2)
        let id = ["he": "he-IL", "iw": "he-IL", "en": "en-US", "ru": "ru-RU", "ar": "ar-SA", "fr": "fr-FR", "es": "es-ES", "de": "de-DE"][String(l)] ?? "he-IL"
        return Locale(identifier: id)
    }

    func listen(lang: String, from host: UIViewController, done: @escaping (String?) -> Void) {
        if answer != nil { done(nil); return }                 // one at a time
        answer = done
        heard = ""
        SFSpeechRecognizer.requestAuthorization { status in
            DispatchQueue.main.async {
                guard status == .authorized else { self.denied(host); return }
                AVAudioSession.sharedInstance().requestRecordPermission { ok in
                    DispatchQueue.main.async {
                        guard ok else { self.denied(host); return }
                        self.start(lang: lang, host: host)
                    }
                }
            }
        }
    }

    private func start(lang: String, host: UIViewController) {
        guard let rec = SFSpeechRecognizer(locale: VoiceSearch.locale(lang)), rec.isAvailable else { finish(nil); return }
        let audio = AVAudioSession.sharedInstance()
        session = (audio.category, audio.mode)
        do {
            try audio.setCategory(.record, mode: .measurement, options: [.duckOthers])
            try audio.setActive(true, options: .notifyOthersOnDeactivation)
        } catch { finish(nil); return }
        let eng = AVAudioEngine()
        let input = eng.inputNode
        let format = input.outputFormat(forBus: 0)
        guard format.sampleRate > 0, format.channelCount > 0 else { finish(nil); return }     // no microphone (simulator)
        let req = SFSpeechAudioBufferRecognitionRequest()
        req.shouldReportPartialResults = true
        input.installTap(onBus: 0, bufferSize: 1024, format: format) { buf, _ in req.append(buf) }
        eng.prepare()
        do { try eng.start() } catch { input.removeTap(onBus: 0); finish(nil); return }
        engine = eng
        request = req
        task = rec.recognitionTask(with: req) { [weak self] result, error in
            DispatchQueue.main.async {
                guard let self = self, self.answer != nil else { return }
                if let r = result {
                    self.heard = r.bestTranscription.formattedString
                    self.sheet?.message = self.heard.isEmpty ? nil : "“" + self.heard + "”"
                    self.quiet?.invalidate()
                    self.quiet = Timer.scheduledTimer(withTimeInterval: 1.6, repeats: false) { [weak self] _ in self?.finish(self?.heard) }
                    if r.isFinal { self.finish(self.heard) }
                } else if error != nil {
                    self.finish(self.heard)
                }
            }
        }
        limit = Timer.scheduledTimer(withTimeInterval: 12, repeats: false) { [weak self] _ in self?.finish(self?.heard) }
        let he = lang.lowercased().hasPrefix("he") || lang.lowercased().hasPrefix("iw")
        let a = UIAlertController(title: he ? "מקשיב…" : "Listening…", message: nil, preferredStyle: .alert)
        a.addAction(UIAlertAction(title: he ? "ביטול" : "Cancel", style: .cancel) { [weak self] _ in self?.finish(nil) })
        a.addAction(UIAlertAction(title: he ? "חיפוש" : "Search", style: .default) { [weak self] _ in self?.finish(self?.heard) })
        sheet = a
        var top = host
        while let p = top.presentedViewController, !p.isBeingDismissed { top = p }
        top.present(a, animated: true)
    }

    private func denied(_ host: UIViewController) {
        finish(nil)
        let a = UIAlertController(title: nil, message: "כדי לחפש בקול יש לאשר גישה למיקרופון ולזיהוי דיבור: הגדרות › BN Stream.",
                                  preferredStyle: .alert)
        a.addAction(UIAlertAction(title: "הגדרות", style: .default) { _ in
            if let u = URL(string: UIApplication.openSettingsURLString) { UIApplication.shared.open(u) }
        })
        a.addAction(UIAlertAction(title: "סגירה", style: .cancel))
        var top = host
        while let p = top.presentedViewController, !p.isBeingDismissed { top = p }
        top.present(a, animated: true)
    }

    private func finish(_ text: String?) {
        guard let done = answer else { return }
        answer = nil
        quiet?.invalidate(); quiet = nil
        limit?.invalidate(); limit = nil
        if let e = engine {
            e.stop()
            e.inputNode.removeTap(onBus: 0)
        }
        engine = nil
        request?.endAudio(); request = nil
        task?.cancel(); task = nil
        // the sound of the app as it was (the page's video / radio plays again at full volume)
        let audio = AVAudioSession.sharedInstance()
        if let s = session { try? audio.setCategory(s.category, mode: s.mode, options: []) }
        else { try? audio.setCategory(.playback, mode: .default, options: []) }
        try? audio.setActive(true, options: [])
        session = nil
        if let a = sheet, a.presentingViewController != nil, !a.isBeingDismissed { a.dismiss(animated: true) }
        sheet = nil
        let t = (text ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        done(t.isEmpty ? nil : t)
    }
}
