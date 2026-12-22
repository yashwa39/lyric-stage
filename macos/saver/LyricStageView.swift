import ScreenSaver
import WebKit
import CoreGraphics
import AppKit

/// Native macOS ScreenSaverView embedding Lyric Stage kinetic typography.
/// Monitors system-wide idle time via CGEventSource and exposes a native Configure Sheet.
@objc(LyricStageView)
final class LyricStageView: ScreenSaverView {
    private var webView: WKWebView?
    private let defaults = ScreenSaverDefaults(forModuleWithName: "com.lyricstage.saver")!
    private var configSheet: LyricStageConfigureSheet?

    private var stageUrl: String {
        defaults.string(forKey: "stageUrl") ?? "http://localhost:3000/stage?saver=1"
    }

    private var idleDurationSec: Int {
        let v = defaults.integer(forKey: "idleDurationSec")
        return v > 0 ? v : 300
    }

    private var exitOnMouseMove: Bool {
        defaults.object(forKey: "exitOnMouseMove") as? Bool ?? true
    }

    private var exitOnKeypress: Bool {
        defaults.object(forKey: "exitOnKeypress") as? Bool ?? true
    }

    private var mouseThresholdPx: Int {
        let v = defaults.integer(forKey: "mouseThresholdPx")
        return v > 0 ? v : 28
    }

    override init?(frame: NSRect, isPreview: Bool) {
        super.init(frame: frame, isPreview: isPreview)
        self.animationTimeInterval = 1.0 / 30.0
        setupWebView()
    }

    required init?(coder: NSCoder) {
        super.init(coder: coder)
        self.animationTimeInterval = 1.0 / 30.0
        setupWebView()
    }

    private func setupWebView() {
        let cfg = WKWebViewConfiguration()
        cfg.mediaTypesRequiringUserActionForPlayback = []
        let wv = WKWebView(frame: bounds, configuration: cfg)
        wv.autoresizingMask = [.width, .height]
        wv.setValue(false, forKey: "drawsBackground")
        addSubview(wv)
        self.webView = wv
        loadStage()
    }

    private func loadStage() {
        let sep = stageUrl.contains("?") ? "&" : "?"
        let full = "\(stageUrl)\(sep)exitMouse=\(exitOnMouseMove)&exitKey=\(exitOnKeypress)&mouseThreshold=\(mouseThresholdPx)&idleSec=\(idleDurationSec)"
        if let url = URL(string: full) {
            webView?.load(URLRequest(url: url))
        }
    }

    /// Reads real macOS system HID idle time in seconds.
    static func systemIdleSeconds() -> TimeInterval {
        let types: [CGEventType] = [.mouseMoved, .keyDown, .leftMouseDown, .scrollWheel]
        let times = types.map {
            CGEventSource.secondsSinceLastEventType(.combinedSessionState, eventType: $0)
        }
        return times.min() ?? 0
    }

    override func startAnimation() {
        super.startAnimation()
        loadStage()
    }

    override func draw(_ rect: NSRect) {
        NSColor(calibratedRed: 31.0 / 255.0, green: 0, blue: 4.0 / 255.0, alpha: 1).setFill()
        rect.fill()
    }

    override var hasConfigureSheet: Bool { true }

    override var configureSheet: NSWindow? {
        if configSheet == nil {
            configSheet = LyricStageConfigureSheet(defaults: defaults) { [weak self] in
                self?.loadStage()
            }
        }
        return configSheet?.window
    }
}
