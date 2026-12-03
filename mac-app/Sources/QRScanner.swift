import Cocoa
import AVFoundation
import Vision

// 7.0.1: one QR code from the Mac's camera for the Transfer & Sync tool (TeleNovaNative.scanQr). macOS has no
// AVCaptureMetadataOutput for QR, so frames go through Vision (VNDetectBarcodesRequest). Shown as a sheet on the
// main window; the text goes back to the page as it is, nil = cancelled / no camera.
final class QRScanSheet: NSViewController, AVCaptureVideoDataOutputSampleBufferDelegate {
    private var onDone: ((String?) -> Void)?
    private let session = AVCaptureSession()
    private let frames = DispatchQueue(label: "tn.qr.frames")
    private var busy = false                            // touched on `frames` only
    private var finished = false                        // main thread only
    private let note = NSTextField(wrappingLabelWithString: "")

    init(done: @escaping (String?) -> Void) {
        onDone = done
        super.init(nibName: nil, bundle: nil)
    }
    required init?(coder: NSCoder) { fatalError("not used") }

    override func loadView() {
        let v = NSView(frame: NSRect(x: 0, y: 0, width: 520, height: 440))
        v.wantsLayer = true
        v.layer?.backgroundColor = NSColor.black.cgColor
        note.textColor = .white
        note.alignment = .center
        note.stringValue = "הציגו למצלמה את קוד ה-QR שמופיע במכשיר השני"
        let cancel = NSButton(title: "ביטול", target: self, action: #selector(cancelTapped))
        cancel.keyEquivalent = "\u{1b}"
        for x in [note, cancel] as [NSView] { x.translatesAutoresizingMaskIntoConstraints = false; v.addSubview(x) }
        NSLayoutConstraint.activate([
            note.leadingAnchor.constraint(equalTo: v.leadingAnchor, constant: 16),
            note.trailingAnchor.constraint(equalTo: v.trailingAnchor, constant: -16),
            note.bottomAnchor.constraint(equalTo: cancel.topAnchor, constant: -10),
            cancel.centerXAnchor.constraint(equalTo: v.centerXAnchor),
            cancel.bottomAnchor.constraint(equalTo: v.bottomAnchor, constant: -14)])
        view = v
    }

    override func viewDidAppear() {
        super.viewDidAppear()
        switch AVCaptureDevice.authorizationStatus(for: .video) {
        case .authorized: start()
        case .notDetermined:
            AVCaptureDevice.requestAccess(for: .video) { ok in DispatchQueue.main.async { ok ? self.start() : self.noCamera() } }
        default: noCamera()
        }
    }

    private func noCamera() {
        note.stringValue = "אין מצלמה זמינה, או שלא ניתנה הרשאת מצלמה (הגדרות המערכת > פרטיות ואבטחה > מצלמה > BN Stream)."
    }

    private func start() {
        guard !finished, let cam = AVCaptureDevice.default(for: .video), let input = try? AVCaptureDeviceInput(device: cam),
              session.canAddInput(input) else { noCamera(); return }
        session.beginConfiguration()
        session.sessionPreset = .high
        session.addInput(input)
        let out = AVCaptureVideoDataOutput()
        out.alwaysDiscardsLateVideoFrames = true
        out.setSampleBufferDelegate(self, queue: frames)
        if session.canAddOutput(out) { session.addOutput(out) }
        session.commitConfiguration()
        let p = AVCaptureVideoPreviewLayer(session: session)
        p.videoGravity = .resizeAspectFill
        p.frame = view.bounds
        p.autoresizingMask = [.layerWidthSizable, .layerHeightSizable]
        view.layer?.insertSublayer(p, at: 0)
        let s = session
        DispatchQueue.global(qos: .userInitiated).async { s.startRunning() }
    }

    func captureOutput(_ output: AVCaptureOutput, didOutput sampleBuffer: CMSampleBuffer, from connection: AVCaptureConnection) {
        guard !busy, let px = CMSampleBufferGetImageBuffer(sampleBuffer) else { return }
        busy = true
        defer { busy = false }
        let req = VNDetectBarcodesRequest()
        req.symbologies = [.qr]
        try? VNImageRequestHandler(cvPixelBuffer: px, options: [:]).perform([req])
        guard let text = (req.results as? [VNBarcodeObservation])?.compactMap({ $0.payloadStringValue }).first(where: { !$0.isEmpty })
        else { return }
        DispatchQueue.main.async { self.finish(text) }
    }

    @objc private func cancelTapped() { finish(nil) }

    private func finish(_ text: String?) {
        if finished { return }
        finished = true
        let s = session
        DispatchQueue.global(qos: .userInitiated).async { if s.isRunning { s.stopRunning() } }
        let d = onDone
        onDone = nil
        dismiss(self)                                   // presented with presentAsSheet
        d?(text)
    }
}
