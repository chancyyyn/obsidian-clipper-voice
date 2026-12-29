import AppKit
import SafariServices

@MainActor
final class ClipperApp: NSObject, NSApplicationDelegate {
    private let identifier = Bundle.main.bundleIdentifier! + ".Extension"
    private let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 460, height: 310),
                                  styleMask: [.titled, .closable, .miniaturizable],
                                  backing: .buffered, defer: false)
    private let status = NSTextField(labelWithString: "正在检查 Safari 扩展…")
    private let hint = NSTextField(wrappingLabelWithString: "")

    func applicationDidFinishLaunching(_ notification: Notification) {
        let menu = NSMenu()
        let item = menu.addItem(withTitle: "", action: nil, keyEquivalent: "")
        item.submenu = NSMenu()
        item.submenu?.addItem(withTitle: "退出 Obsidian Clipper Voice",
                              action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        NSApp.mainMenu = menu
        window.title = "Obsidian Clipper Voice"
        window.titlebarAppearsTransparent = true
        window.titleVisibility = .hidden
        window.isReleasedWhenClosed = false
        let icon = NSImageView(image: NSApp.applicationIconImage)
        icon.imageScaling = .scaleProportionallyUpOrDown
        let heading = NSTextField(labelWithString: "Obsidian Clipper Voice")
        heading.font = .systemFont(ofSize: 23, weight: .semibold)
        status.font = .systemFont(ofSize: 14, weight: .medium)
        hint.alignment = .center
        hint.textColor = .secondaryLabelColor
        hint.font = .systemFont(ofSize: 13)
        let button = NSButton(title: "打开 Safari 扩展设置", target: self, action: #selector(openSettings))
        button.bezelStyle = .rounded
        button.controlSize = .large
        button.keyEquivalent = "\r"
        let stack = NSStackView(views: [icon, heading, status, hint, button])
        stack.orientation = .vertical
        stack.alignment = .centerX
        stack.spacing = 10
        stack.setCustomSpacing(19, after: hint)
        stack.translatesAutoresizingMaskIntoConstraints = false
        let parent = window.contentView!
        parent.addSubview(stack)
        NSLayoutConstraint.activate([
            icon.widthAnchor.constraint(equalToConstant: 80),
            icon.heightAnchor.constraint(equalToConstant: 80),
            hint.widthAnchor.constraint(equalToConstant: 380),
            stack.centerXAnchor.constraint(equalTo: parent.centerXAnchor),
            stack.centerYAnchor.constraint(equalTo: parent.centerYAnchor, constant: -6)
        ])
        window.center()
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
        refresh()
    }

    func applicationDidBecomeActive(_ notification: Notification) { refresh() }
    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }
    private func refresh() {
        SFSafariExtensionManager.getStateOfSafariExtension(withIdentifier: identifier) { state, _ in
            let enabled = state?.isEnabled
            DispatchQueue.main.async {
                self.status.stringValue = enabled == true ? "Safari 扩展已启用" :
                    (enabled == nil ? "请在 Safari 中确认扩展状态" : "Safari 扩展尚未启用")
                self.hint.stringValue = enabled == true ?
                    "在 Safari 工具栏中点击扩展即可剪藏和转写。\n可以关闭此窗口，请保留「应用程序」中的 App。" :
                    "在 Safari 的「扩展」中勾选 Obsidian Clipper Voice。\n首次使用时，请允许访问需要剪藏的网站。"
            }
        }
    }

    @objc private func openSettings() {
        SFSafariApplication.showPreferencesForExtension(withIdentifier: identifier) { error in
            if error != nil {
                DispatchQueue.main.async { self.status.stringValue = "请手动打开 Safari → 设置 → 扩展" }
            }
        }
    }
}

MainActor.assumeIsolated {
    let app = NSApplication.shared
    let delegate = ClipperApp()
    app.delegate = delegate
    app.setActivationPolicy(.regular)
    withExtendedLifetime(delegate) { app.run() }
}
