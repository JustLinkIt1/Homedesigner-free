import UIKit
import Capacitor
import RoomPlan

/// LiDAR room scan with Apple's RoomPlan (iPhone/iPad Pro, iOS 16+).
///
/// `scan()` shows RoomPlan's own capture screen full screen. The user walks the
/// room, taps Done, sees RoomPlan's finished model and taps "Use scan". The
/// walls, doors, windows and empty doorways go back to the web app as plain
/// numbers (metres); src/lib/roomScan.ts turns them into a plan.
///
/// RoomPlan is weak-linked (OTHER_LDFLAGS -weak_framework RoomPlan), so the app
/// still opens on iOS 15, where `isSupported` answers false.
@objc(RoomScanPlugin)
public class RoomScanPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "RoomScanPlugin"
    public let jsName = "RoomScan"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "isSupported", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "scan", returnType: CAPPluginReturnPromise),
    ]

    @objc func isSupported(_ call: CAPPluginCall) {
        if #available(iOS 16.0, *) {
            call.resolve(["supported": RoomCaptureSession.isSupported])
        } else {
            call.resolve(["supported": false])
        }
    }

    @objc func scan(_ call: CAPPluginCall) {
        guard #available(iOS 16.0, *), RoomCaptureSession.isSupported else {
            call.reject("This device has no LiDAR scanner", "UNSUPPORTED")
            return
        }
        DispatchQueue.main.async {
            guard let host = self.bridge?.viewController else {
                call.reject("No view to show the scanner in", "NO_VIEW")
                return
            }
            let scanner = RoomScanViewController()
            scanner.onFinish = { room in
                if let room = room {
                    call.resolve(RoomScanPlugin.payload(room))
                } else {
                    call.resolve(["cancelled": true])
                }
            }
            scanner.onError = { message in
                call.reject(message, "SCAN_FAILED")
            }
            scanner.modalPresentationStyle = .fullScreen
            host.present(scanner, animated: true)
        }
    }

    @available(iOS 16.0, *)
    static func payload(_ room: CapturedRoom) -> [String: Any] {
        return [
            "walls": room.walls.map { surface($0, parent: nil) },
            "doors": room.doors.map { surface($0, parent: parentId($0)) },
            "windows": room.windows.map { surface($0, parent: parentId($0)) },
            "openings": room.openings.map { surface($0, parent: parentId($0)) },
        ]
    }

    @available(iOS 16.0, *)
    static func parentId(_ s: CapturedRoom.Surface) -> String? {
        if #available(iOS 17.0, *) {
            return s.parentIdentifier?.uuidString
        }
        return nil
    }

    /// Centre, the direction of the surface's width (its local x axis) and its
    /// size. A RoomPlan surface's local x runs along its width, y is up.
    @available(iOS 16.0, *)
    static func surface(_ s: CapturedRoom.Surface, parent: String?) -> [String: Any] {
        let t = s.transform
        var out: [String: Any] = [
            "id": s.identifier.uuidString,
            "x": Double(t.columns.3.x),
            "y": Double(t.columns.3.y),
            "z": Double(t.columns.3.z),
            "ax": Double(t.columns.0.x),
            "az": Double(t.columns.0.z),
            "w": Double(s.dimensions.x),
            "h": Double(s.dimensions.y),
        ]
        if let parent = parent { out["parent"] = parent }
        return out
    }
}

/// RoomPlan's capture view with a Cancel and a Done / Use scan button.
@available(iOS 16.0, *)
final class RoomScanViewController: UIViewController, RoomCaptureViewDelegate {
    var onFinish: ((CapturedRoom?) -> Void)?
    var onError: ((String) -> Void)?

    private var captureView: RoomCaptureView!
    private var result: CapturedRoom?
    private var stopped = false
    private var answered = false
    private let doneButton = UIButton(type: .system)
    private let cancelButton = UIButton(type: .system)
    private let hint = UILabel()

    init() {
        super.init(nibName: nil, bundle: nil)
    }

    required init?(coder: NSCoder) {
        super.init(coder: coder)
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .black

        captureView = RoomCaptureView(frame: view.bounds)
        captureView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        captureView.delegate = self
        view.addSubview(captureView)

        style(cancelButton, title: "Cancel", primary: false)
        cancelButton.addTarget(self, action: #selector(cancelTapped), for: .touchUpInside)
        style(doneButton, title: "Done", primary: true)
        doneButton.addTarget(self, action: #selector(doneTapped), for: .touchUpInside)

        hint.text = "Move slowly and point the camera at every wall, door and window."
        hint.textColor = .white
        hint.font = .systemFont(ofSize: 15, weight: .medium)
        hint.numberOfLines = 0
        hint.textAlignment = .center
        hint.backgroundColor = UIColor.black.withAlphaComponent(0.45)
        hint.layer.cornerRadius = 10
        hint.clipsToBounds = true

        for v in [cancelButton, doneButton, hint] as [UIView] {
            v.translatesAutoresizingMaskIntoConstraints = false
            view.addSubview(v)
        }
        let guide = view.safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            cancelButton.leadingAnchor.constraint(equalTo: guide.leadingAnchor, constant: 16),
            cancelButton.topAnchor.constraint(equalTo: guide.topAnchor, constant: 12),
            doneButton.trailingAnchor.constraint(equalTo: guide.trailingAnchor, constant: -16),
            doneButton.topAnchor.constraint(equalTo: guide.topAnchor, constant: 12),
            hint.leadingAnchor.constraint(equalTo: guide.leadingAnchor, constant: 24),
            hint.trailingAnchor.constraint(equalTo: guide.trailingAnchor, constant: -24),
            hint.bottomAnchor.constraint(equalTo: guide.bottomAnchor, constant: -20),
            hint.heightAnchor.constraint(greaterThanOrEqualToConstant: 44),
        ])
    }

    private func style(_ b: UIButton, title: String, primary: Bool) {
        b.setTitle(title, for: .normal)
        b.titleLabel?.font = .systemFont(ofSize: 17, weight: primary ? .semibold : .regular)
        b.setTitleColor(.white, for: .normal)
        b.setTitleColor(UIColor.white.withAlphaComponent(0.4), for: .disabled)
        b.backgroundColor = primary ? UIColor.systemBlue : UIColor.black.withAlphaComponent(0.45)
        b.layer.cornerRadius = 18
        b.contentEdgeInsets = UIEdgeInsets(top: 8, left: 18, bottom: 8, right: 18)
    }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        captureView.captureSession.run(configuration: RoomCaptureSession.Configuration())
        UIApplication.shared.isIdleTimerDisabled = true
    }

    override func viewWillDisappear(_ animated: Bool) {
        super.viewWillDisappear(animated)
        UIApplication.shared.isIdleTimerDisabled = false
        if !stopped {
            stopped = true
            captureView.captureSession.stop()
        }
    }

    @objc private func doneTapped() {
        if let room = result {
            finish(room)
            return
        }
        guard !stopped else { return }
        stopped = true
        captureView.captureSession.stop()
        doneButton.isEnabled = false
        doneButton.setTitle("Processing…", for: .normal)
        hint.text = "Putting the room together…"
    }

    @objc private func cancelTapped() {
        finish(nil)
    }

    private func finish(_ room: CapturedRoom?) {
        guard !answered else { return }
        answered = true
        dismiss(animated: true) { [onFinish] in onFinish?(room) }
    }

    private func fail(_ message: String) {
        guard !answered else { return }
        answered = true
        dismiss(animated: true) { [onError] in onError?(message) }
    }

    // MARK: RoomCaptureViewDelegate

    func captureView(shouldPresent roomDataForProcessing: CapturedRoomData, error: Error?) -> Bool {
        return true
    }

    func captureView(didPresent processedResult: CapturedRoom, error: Error?) {
        if let error = error {
            fail(error.localizedDescription)
            return
        }
        result = processedResult
        doneButton.isEnabled = true
        doneButton.setTitle("Use scan", for: .normal)
        hint.text = "\(processedResult.walls.count) walls, \(processedResult.doors.count + processedResult.openings.count) doors, \(processedResult.windows.count) windows"
    }
}
