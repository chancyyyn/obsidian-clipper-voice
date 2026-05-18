import AppKit

final class AppDelegate: NSObject, NSApplicationDelegate {
    private var window: NSWindow!
    private let urlField = NSTextField()
    private let outputDirectoryField = NSTextField()
    private let outputFilenameField = NSTextField()
    private let providerPopup = NSPopUpButton()
    private let languageField = NSTextField()
    private let modelField = NSTextField()
    private let baseURLField = NSTextField()
    private let apiKeyField = NSSecureTextField()
    private let keepTempButton = NSButton(checkboxWithTitle: "保留下载音频和切分文件", target: nil, action: nil)
    private let startButton = NSButton(title: "开始", target: nil, action: nil)
    private let chooseOutputButton = NSButton(title: "选择...", target: nil, action: nil)
    private let progress = NSProgressIndicator()
    private let statusLabel = NSTextField(labelWithString: "准备就绪")
    private let logView = NSTextView()
    private var runningProcess: Process?
    private let lastOutputDirectoryKey = "lastOutputDirectory"

    private let openAIBaseURL = "https://api.openai.com/v1/audio/transcriptions"
    private let siliconFlowBaseURL = "https://api.siliconflow.cn/v1/audio/transcriptions"
    private let openAIModel = "gpt-4o-mini-transcribe"
    private let siliconFlowModel = "FunAudioLLM/SenseVoiceSmall"

    func applicationDidFinishLaunching(_ notification: Notification) {
        NSApp.setActivationPolicy(.regular)
        buildMenu()
        buildWindow()
        restoreLastOutputPath()
        updateProviderDefaults()
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool {
        true
    }

    private func buildWindow() {
        window = NSWindow(
            contentRect: NSRect(x: 0, y: 0, width: 760, height: 640),
            styleMask: [.titled, .closable, .miniaturizable, .resizable],
            backing: .buffered,
            defer: false
        )
        window.title = "文案提取"
        window.center()

        guard let content = window.contentView else { return }

        let root = NSStackView()
        root.orientation = .vertical
        root.spacing = 12
        root.edgeInsets = NSEdgeInsets(top: 18, left: 18, bottom: 18, right: 18)
        root.translatesAutoresizingMaskIntoConstraints = false
        content.addSubview(root)

        NSLayoutConstraint.activate([
            root.leadingAnchor.constraint(equalTo: content.leadingAnchor),
            root.trailingAnchor.constraint(equalTo: content.trailingAnchor),
            root.topAnchor.constraint(equalTo: content.topAnchor),
            root.bottomAnchor.constraint(equalTo: content.bottomAnchor),
        ])

        let title = NSTextField(labelWithString: "文案提取")
        title.font = .boldSystemFont(ofSize: 22)
        root.addArrangedSubview(title)

        urlField.placeholderString = "粘贴网页或视频链接"
        root.addArrangedSubview(row(label: "链接", view: urlField))

        outputDirectoryField.placeholderString = "选择输出文件夹"
        let outputRow = NSStackView()
        outputRow.orientation = .horizontal
        outputRow.spacing = 8
        outputRow.addArrangedSubview(outputDirectoryField)
        outputRow.addArrangedSubview(chooseOutputButton)
        chooseOutputButton.target = self
        chooseOutputButton.action = #selector(chooseOutput)
        root.addArrangedSubview(row(label: "输出文件夹", view: outputRow))

        outputFilenameField.placeholderString = "output.md"
        outputFilenameField.stringValue = "output.md"
        root.addArrangedSubview(row(label: "文件名", view: outputFilenameField))

        providerPopup.addItems(withTitles: ["openai", "siliconflow"])
        providerPopup.target = self
        providerPopup.action = #selector(providerChanged)
        root.addArrangedSubview(row(label: "服务", view: providerPopup))

        languageField.stringValue = "zh"
        root.addArrangedSubview(row(label: "语言", view: languageField))

        root.addArrangedSubview(row(label: "模型", view: modelField))
        root.addArrangedSubview(row(label: "API 地址", view: baseURLField))

        apiKeyField.placeholderString = "正文或字幕能提取成功时可留空；音频转写时必填"
        root.addArrangedSubview(row(label: "API Key", view: apiKeyField))

        root.addArrangedSubview(keepTempButton)

        let actionRow = NSStackView()
        actionRow.orientation = .horizontal
        actionRow.spacing = 12
        progress.style = .spinning
        progress.isDisplayedWhenStopped = false
        actionRow.addArrangedSubview(startButton)
        actionRow.addArrangedSubview(progress)
        actionRow.addArrangedSubview(statusLabel)
        actionRow.setHuggingPriority(.required, for: .vertical)
        startButton.target = self
        startButton.action = #selector(startTask)
        root.addArrangedSubview(actionRow)

        logView.isEditable = false
        logView.font = .monospacedSystemFont(ofSize: 12, weight: .regular)
        let scroll = NSScrollView()
        scroll.hasVerticalScroller = true
        scroll.borderType = .bezelBorder
        scroll.documentView = logView
        scroll.translatesAutoresizingMaskIntoConstraints = false
        scroll.heightAnchor.constraint(greaterThanOrEqualToConstant: 220).isActive = true
        root.addArrangedSubview(scroll)
    }

    private func row(label: String, view: NSView) -> NSStackView {
        let labelView = NSTextField(labelWithString: label)
        labelView.alignment = .right
        labelView.widthAnchor.constraint(equalToConstant: 72).isActive = true

        let stack = NSStackView()
        stack.orientation = .horizontal
        stack.spacing = 10
        stack.alignment = .centerY
        stack.addArrangedSubview(labelView)
        stack.addArrangedSubview(view)
        view.setContentHuggingPriority(.defaultLow, for: .horizontal)
        return stack
    }

    private func buildMenu() {
        let mainMenu = NSMenu()
        let appMenuItem = NSMenuItem()
        mainMenu.addItem(appMenuItem)
        let appMenu = NSMenu()
        appMenu.addItem(withTitle: "退出 文案提取", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        appMenuItem.submenu = appMenu

        let editMenuItem = NSMenuItem()
        mainMenu.addItem(editMenuItem)
        let editMenu = NSMenu(title: "编辑")
        editMenu.addItem(withTitle: "撤销", action: Selector(("undo:")), keyEquivalent: "z")
        editMenu.addItem(withTitle: "重做", action: Selector(("redo:")), keyEquivalent: "Z")
        editMenu.addItem(NSMenuItem.separator())
        editMenu.addItem(withTitle: "剪切", action: #selector(NSText.cut(_:)), keyEquivalent: "x")
        editMenu.addItem(withTitle: "复制", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
        editMenu.addItem(withTitle: "粘贴", action: #selector(NSText.paste(_:)), keyEquivalent: "v")
        editMenu.addItem(withTitle: "全选", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")
        editMenuItem.submenu = editMenu

        NSApp.mainMenu = mainMenu
    }

    @objc private func providerChanged() {
        updateProviderDefaults()
    }

    private func updateProviderDefaults() {
        if providerPopup.titleOfSelectedItem == "siliconflow" {
            modelField.stringValue = siliconFlowModel
            baseURLField.stringValue = siliconFlowBaseURL
        } else {
            modelField.stringValue = openAIModel
            baseURLField.stringValue = openAIBaseURL
        }
    }

    @objc private func chooseOutput() {
        let panel = NSOpenPanel()
        panel.canChooseFiles = false
        panel.canChooseDirectories = true
        panel.canCreateDirectories = true
        panel.allowsMultipleSelection = false
        panel.prompt = "选择"
        panel.message = "选择 Markdown 输出文件夹"
        let currentDirectory = outputDirectoryField.stringValue.trimmingCharacters(in: .whitespacesAndNewlines)
        if !currentDirectory.isEmpty {
            panel.directoryURL = URL(fileURLWithPath: currentDirectory)
        }
        if panel.runModal() == .OK, let url = panel.url {
            outputDirectoryField.stringValue = url.path
            UserDefaults.standard.set(url.path, forKey: lastOutputDirectoryKey)
        }
    }

    @objc private func startTask() {
        let inputURL = urlField.stringValue.trimmingCharacters(in: .whitespacesAndNewlines)
        let outputDirectory = outputDirectoryField.stringValue.trimmingCharacters(in: .whitespacesAndNewlines)
        let outputFilename = normalizedOutputFilename()
        guard !inputURL.isEmpty else {
            showAlert("请先填写链接。")
            return
        }
        guard !outputDirectory.isEmpty else {
            showAlert("请先选择输出文件夹。")
            return
        }
        guard !outputFilename.isEmpty else {
            showAlert("请先填写文件名。")
            return
        }
        let outputPath = URL(fileURLWithPath: outputDirectory).appendingPathComponent(outputFilename).path

        logView.string = ""
        UserDefaults.standard.set(outputDirectory, forKey: lastOutputDirectoryKey)
        appendLog("开始处理...\n")
        setRunning(true)

        let provider = providerPopup.titleOfSelectedItem ?? "openai"
        let appPath = Bundle.main.bundlePath
        let projectRoot = URL(fileURLWithPath: appPath).deletingLastPathComponent().path
        let bundledSrc = "\(appPath)/Contents/Resources/python/src"
        let bundledSitePackages = "\(appPath)/Contents/Resources/python/site-packages"

        var args = ["-m", "link2txt", inputURL, "-o", outputPath, "--provider", provider]
        appendIfPresent("--language", languageField.stringValue, to: &args)
        appendIfPresent("--model", modelField.stringValue, to: &args)
        appendIfPresent("--base-url", baseURLField.stringValue, to: &args)
        if keepTempButton.state == .on {
            args.append("--keep-temp")
        }

        let process = Process()
        process.executableURL = URL(fileURLWithPath: pythonPath())
        process.arguments = args
        var environment = ProcessInfo.processInfo.environment
        environment["PATH"] = "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"
        environment["LINK2TXT_SKIP_ENV"] = "1"
        environment["PYTHONPATH"] = "\(bundledSrc):\(bundledSitePackages)"
        environment[provider == "siliconflow" ? "SILICONFLOW_API_KEY" : "OPENAI_API_KEY"] = apiKeyField.stringValue
        process.environment = environment
        process.currentDirectoryURL = URL(fileURLWithPath: projectRoot)

        let pipe = Pipe()
        process.standardOutput = pipe
        process.standardError = pipe
        pipe.fileHandleForReading.readabilityHandler = { [weak self] handle in
            let data = handle.availableData
            guard !data.isEmpty, let text = String(data: data, encoding: .utf8) else { return }
            DispatchQueue.main.async {
                self?.appendLog(text)
            }
        }
        process.terminationHandler = { [weak self] proc in
            DispatchQueue.main.async {
                pipe.fileHandleForReading.readabilityHandler = nil
                self?.setRunning(false)
                if proc.terminationStatus == 0 {
                    self?.statusLabel.stringValue = "完成"
                    self?.appendLog("\n完成。\n")
                } else {
                    self?.statusLabel.stringValue = "失败"
                    self?.appendLog("\n任务失败，退出码：\(proc.terminationStatus)\n")
                }
            }
        }

        do {
            runningProcess = process
            try process.run()
        } catch {
            setRunning(false)
            appendLog("启动失败：\(error.localizedDescription)\n")
        }
    }

    private func appendIfPresent(_ option: String, _ value: String, to args: inout [String]) {
        let trimmed = value.trimmingCharacters(in: .whitespacesAndNewlines)
        if !trimmed.isEmpty {
            args.append(option)
            args.append(trimmed)
        }
    }

    private func pythonPath() -> String {
        for path in ["/opt/homebrew/bin/python3", "/usr/local/bin/python3", "/usr/bin/python3"] {
            if FileManager.default.isExecutableFile(atPath: path) {
                return path
            }
        }
        return "/usr/bin/python3"
    }

    private func setRunning(_ running: Bool) {
        startButton.isEnabled = !running
        if running {
            statusLabel.stringValue = "运行中"
            progress.startAnimation(nil)
        } else {
            progress.stopAnimation(nil)
        }
    }

    private func appendLog(_ text: String) {
        logView.textStorage?.append(NSAttributedString(string: text))
        logView.scrollToEndOfDocument(nil)
    }

    private func showAlert(_ message: String) {
        let alert = NSAlert()
        alert.messageText = message
        alert.runModal()
    }

    private func restoreLastOutputPath() {
        if let directory = UserDefaults.standard.string(forKey: lastOutputDirectoryKey), !directory.isEmpty {
            outputDirectoryField.stringValue = directory
        }
        providerPopup.selectItem(withTitle: "siliconflow")
    }

    private func normalizedOutputFilename() -> String {
        let raw = outputFilenameField.stringValue.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !raw.isEmpty else { return "" }
        if raw.lowercased().hasSuffix(".md") || raw.lowercased().hasSuffix(".markdown") {
            return raw
        }
        return "\(raw).md"
    }
}

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.run()
