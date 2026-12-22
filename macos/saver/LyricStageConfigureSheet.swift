import AppKit
import ScreenSaver

/// Native macOS Screen Saver Options sheet for configuring Lyric Stage idle duration and exit rules.
final class LyricStageConfigureSheet: NSObject {
    let window: NSWindow
    private let defaults: ScreenSaverDefaults
    private let onSave: () -> Void

    private let urlField = NSTextField()
    private let minutesField = NSTextField()
    private let exitMouseCheckbox = NSButton(checkboxWithTitle: "Exit immediately on mouse movement", target: nil, action: nil)
    private let exitKeyCheckbox = NSButton(checkboxWithTitle: "Exit immediately on keystrokes", target: nil, action: nil)
    private let thresholdPopup = NSPopUpButton()

    init(defaults: ScreenSaverDefaults, onSave: @escaping () -> Void) {
        self.defaults = defaults
        self.onSave = onSave
        self.window = NSWindow(
            contentRect: NSRect(x: 0, y: 0, width: 440, height: 270),
            styleMask: [.titled],
            backing: .buffered,
            defer: false
        )
        super.init()
        buildUI()
        populate()
    }

    private func buildUI() {
        window.title = "Lyric Stage Options"
        guard let content = window.contentView else { return }

        let stack = NSStackView()
        stack.orientation = .vertical
        stack.alignment = .leading
        stack.spacing = 12
        stack.translatesAutoresizingMaskIntoConstraints = false
        content.addSubview(stack)

        NSLayoutConstraint.activate([
            stack.topAnchor.constraint(equalTo: content.topAnchor, constant: 20),
            stack.leadingAnchor.constraint(equalTo: content.leadingAnchor, constant: 24),
            stack.trailingAnchor.constraint(equalTo: content.trailingAnchor, constant: -24),
            stack.bottomAnchor.constraint(equalTo: content.bottomAnchor, constant: -20),
        ])

        let urlLabel = NSTextField(labelWithString: "Hosted Lyric Stage URL:")
        urlField.placeholderString = "https://your-lyric-stage-url.run.app/stage?saver=1"
        urlField.translatesAutoresizingMaskIntoConstraints = false
        urlField.widthAnchor.constraint(equalToConstant: 392).isActive = true

        let idleLabel = NSTextField(labelWithString: "Idle duration (minutes):")
        minutesField.widthAnchor.constraint(equalToConstant: 80).isActive = true

        let thresholdLabel = NSTextField(labelWithString: "Mouse sensitivity:")
        thresholdPopup.addItems(withTitles: ["Immediate (4px)", "Low (28px)", "Medium (72px)"])

        let buttons = NSStackView()
        buttons.orientation = .horizontal
        buttons.spacing = 10
        let cancelBtn = NSButton(title: "Cancel", target: self, action: #selector(handleCancel))
        let saveBtn = NSButton(title: "Save", target: self, action: #selector(handleSave))
        saveBtn.keyEquivalent = "\r"
        buttons.addArrangedSubview(cancelBtn)
        buttons.addArrangedSubview(saveBtn)

        stack.addArrangedSubview(urlLabel)
        stack.addArrangedSubview(urlField)
        stack.addArrangedSubview(idleLabel)
        stack.addArrangedSubview(minutesField)
        stack.addArrangedSubview(exitMouseCheckbox)
        stack.addArrangedSubview(exitKeyCheckbox)
        stack.addArrangedSubview(thresholdLabel)
        stack.addArrangedSubview(thresholdPopup)
        stack.addArrangedSubview(buttons)
    }

    private func populate() {
        urlField.stringValue = defaults.string(forKey: "stageUrl") ?? "http://localhost:3000/stage?saver=1"
        let sec = defaults.integer(forKey: "idleDurationSec")
        minutesField.stringValue = String(max(1, (sec > 0 ? sec : 300) / 60))
        exitMouseCheckbox.state = (defaults.object(forKey: "exitOnMouseMove") as? Bool ?? true) ? .on : .off
        exitKeyCheckbox.state = (defaults.object(forKey: "exitOnKeypress") as? Bool ?? true) ? .on : .off
        let px = defaults.integer(forKey: "mouseThresholdPx")
        thresholdPopup.selectItem(at: px == 4 ? 0 : px == 72 ? 2 : 1)
    }

    @objc private func handleCancel() {
        window.sheetParent?.endSheet(window, returnCode: .cancel)
    }

    @objc private func handleSave() {
        let mins = max(1, Int(minutesField.stringValue) ?? 5)
        let pxValues = [4, 28, 72]
        let selectedPx = pxValues[max(0, min(2, thresholdPopup.indexOfSelectedItem))]

        defaults.set(urlField.stringValue.trimmingCharacters(in: .whitespaces), forKey: "stageUrl")
        defaults.set(mins * 60, forKey: "idleDurationSec")
        defaults.set(exitMouseCheckbox.state == .on, forKey: "exitOnMouseMove")
        defaults.set(exitKeyCheckbox.state == .on, forKey: "exitOnKeypress")
        defaults.set(selectedPx, forKey: "mouseThresholdPx")
        defaults.synchronize()

        onSave()
        window.sheetParent?.endSheet(window, returnCode: .OK)
    }
}
