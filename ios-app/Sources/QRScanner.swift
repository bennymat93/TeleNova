import UIKit
import AVFoundation

// Reads one QR code with the camera: the pairing code the Kodi build shows (<site>/web/#pair=...), and since 7.0.1
// the code of the Transfer & Sync tool (TeleNovaNative.scanQr, the text goes back to the page as it is).
final class QRScannerController: UIViewController, AVCaptureMetadataOutputObjectsDelegate {
    var onCode: ((String) -> Void)?
    var onCancel: (() -> Void)?
    var heading = "סריקת קוד צימוד"
    private let session = AVCaptureSession()
    private var preview: AVCaptureVideoPreviewLayer?
    private var done = false

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .black
        title = heading
        navigationItem.leftBarButtonItem = UIBarButtonItem(barButtonSystemItem: .cancel, target: self, action: #selector(close))
        guard let cam = AVCaptureDevice.default(for: .video), let input = try? AVCaptureDeviceInput(device: cam),
              session.canAddInput(input) else {
            let l = UILabel()
            l.text = "אין מצלמה זמינה, או שלא ניתנה הרשאת מצלמה (הגדרות > BN Stream)."
            l.textColor = .white
            l.numberOfLines = 0
            l.textAlignment = .center
            l.translatesAutoresizingMaskIntoConstraints = false
            view.addSubview(l)
            NSLayoutConstraint.activate([
                l.centerYAnchor.constraint(equalTo: view.centerYAnchor),
                l.leadingAnchor.constraint(equalTo: view.leadingAnchor, constant: 24),
                l.trailingAnchor.constraint(equalTo: view.trailingAnchor, constant: -24)])
            return
        }
        session.addInput(input)
        let out = AVCaptureMetadataOutput()
        guard session.canAddOutput(out) else { return }
        session.addOutput(out)
        out.setMetadataObjectsDelegate(self, queue: .main)
        if out.availableMetadataObjectTypes.contains(.qr) { out.metadataObjectTypes = [.qr] }
        let p = AVCaptureVideoPreviewLayer(session: session)
        p.videoGravity = .resizeAspectFill
        p.frame = view.bounds
        view.layer.addSublayer(p)
        preview = p
    }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        preview?.frame = view.bounds
    }

    override func viewWillAppear(_ animated: Bool) {
        super.viewWillAppear(animated)
        if !session.inputs.isEmpty && !session.isRunning {
            let s = session
            DispatchQueue.global(qos: .userInitiated).async { s.startRunning() }
        }
    }

    override func viewWillDisappear(_ animated: Bool) {
        super.viewWillDisappear(animated)
        if session.isRunning { session.stopRunning() }
    }

    // 11.5.2: closed some other way (another screen took its place): the page still gets its answer
    override func viewDidDisappear(_ animated: Bool) {
        super.viewDidDisappear(animated)
        if let c = onCancel, navigationController?.presentingViewController == nil || isBeingDismissed || navigationController?.isBeingDismissed == true {
            onCancel = nil; onCode = nil; c()
        }
    }

    @objc private func close() {
        let c = onCancel
        onCancel = nil
        onCode = nil
        dismiss(animated: true) { c?() }
    }

    func metadataOutput(_ output: AVCaptureMetadataOutput, didOutput metadataObjects: [AVMetadataObject],
                        from connection: AVCaptureConnection) {
        guard !done, let o = metadataObjects.first as? AVMetadataMachineReadableCodeObject,
              let s = o.stringValue, !s.isEmpty else { return }
        done = true
        onCancel = nil
        session.stopRunning()
        dismiss(animated: true) { [onCode] in onCode?(s) }
    }
}
