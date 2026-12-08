import AppKit
import WebKit

private let homeURL: URL = {
    let raw =
        ProcessInfo.processInfo.environment["AUSPEX_URL"]
        ?? (Bundle.main.object(forInfoDictionaryKey: "AUSPEXBaseURL") as? String)
        ?? UserDefaults.standard.string(forKey: "AUSPEXBaseURL")
        ?? "https://auspex.linlee.com.cn"
    return URL(string: raw.trimmingCharacters(in: .whitespacesAndNewlines))
        ?? URL(string: "https://auspex.linlee.com.cn")!
}()

final class AppDelegate: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKUIDelegate {
    private var window: NSWindow!
    private var webView: WKWebView!

    func applicationDidFinishLaunching(_ notification: Notification) {
        configureMenus()

        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = .default()
        configuration.preferences.javaScriptCanOpenWindowsAutomatically = true
        configuration.applicationNameForUserAgent = "AUSPEX/1.0.2"

        webView = WKWebView(frame: .zero, configuration: configuration)
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.allowsMagnification = true
        webView.underPageBackgroundColor = NSColor(calibratedRed: 0.906, green: 0.910, blue: 0.890, alpha: 1)

        window = NSWindow(
            contentRect: NSRect(x: 0, y: 0, width: 1240, height: 820),
            styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView],
            backing: .buffered,
            defer: false
        )
        window.title = "AUSPEX"
        window.titlebarAppearsTransparent = false
        window.minSize = NSSize(width: 820, height: 620)
        window.contentView = webView
        window.setFrameAutosaveName("AUSPEXMainWindow")
        window.center()
        window.makeKeyAndOrderFront(nil)

        loadHome()
        NSApp.activate(ignoringOtherApps: true)
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool {
        return true
    }

    private func loadHome() {
        webView.load(URLRequest(url: homeURL, cachePolicy: .useProtocolCachePolicy, timeoutInterval: 60))
    }

    private func configureMenus() {
        let mainMenu = NSMenu()

        let appMenuItem = NSMenuItem()
        mainMenu.addItem(appMenuItem)
        let appMenu = NSMenu()
        appMenu.addItem(withTitle: "关于 AUSPEX", action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: "")
        appMenu.addItem(NSMenuItem.separator())
        let quitItem = NSMenuItem(title: "退出 AUSPEX", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        appMenu.addItem(quitItem)
        appMenuItem.submenu = appMenu

        let editItem = NSMenuItem()
        mainMenu.addItem(editItem)
        let editMenu = NSMenu(title: "编辑")
        editMenu.addItem(withTitle: "撤销", action: Selector(("undo:")), keyEquivalent: "z")
        let redoItem = NSMenuItem(title: "重做", action: Selector(("redo:")), keyEquivalent: "z")
        redoItem.keyEquivalentModifierMask = [.command, .shift]
        editMenu.addItem(redoItem)
        editMenu.addItem(NSMenuItem.separator())
        editMenu.addItem(withTitle: "剪切", action: #selector(NSText.cut(_:)), keyEquivalent: "x")
        editMenu.addItem(withTitle: "复制", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
        editMenu.addItem(withTitle: "粘贴", action: #selector(NSText.paste(_:)), keyEquivalent: "v")
        editMenu.addItem(NSMenuItem.separator())
        editMenu.addItem(withTitle: "全选", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")
        editItem.submenu = editMenu

        let navigationItem = NSMenuItem()
        mainMenu.addItem(navigationItem)
        let navigationMenu = NSMenu(title: "导航")
        navigationMenu.addItem(withTitle: "返回", action: #selector(goBack(_:)), keyEquivalent: "[")
        navigationMenu.addItem(withTitle: "前进", action: #selector(goForward(_:)), keyEquivalent: "]")
        navigationMenu.addItem(withTitle: "重新载入", action: #selector(reloadPage(_:)), keyEquivalent: "r")
        navigationMenu.addItem(NSMenuItem.separator())
        navigationMenu.addItem(withTitle: "返回 AUSPEX 首页", action: #selector(goHome(_:)), keyEquivalent: "h")
        navigationMenu.addItem(withTitle: "用默认浏览器打开", action: #selector(openInBrowser(_:)), keyEquivalent: "o")
        navigationItem.submenu = navigationMenu

        let viewItem = NSMenuItem()
        mainMenu.addItem(viewItem)
        let viewMenu = NSMenu(title: "显示")
        viewMenu.addItem(withTitle: "放大", action: #selector(zoomIn(_:)), keyEquivalent: "+")
        viewMenu.addItem(withTitle: "缩小", action: #selector(zoomOut(_:)), keyEquivalent: "-")
        viewMenu.addItem(withTitle: "实际大小", action: #selector(resetZoom(_:)), keyEquivalent: "0")
        viewMenu.addItem(NSMenuItem.separator())
        let fullScreenItem = NSMenuItem(title: "进入全屏幕", action: #selector(NSWindow.toggleFullScreen(_:)), keyEquivalent: "f")
        fullScreenItem.keyEquivalentModifierMask = [.command, .control]
        viewMenu.addItem(fullScreenItem)
        viewItem.submenu = viewMenu

        let windowItem = NSMenuItem()
        mainMenu.addItem(windowItem)
        let windowMenu = NSMenu(title: "窗口")
        windowMenu.addItem(withTitle: "最小化", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
        windowMenu.addItem(withTitle: "关闭", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
        windowItem.submenu = windowMenu
        NSApp.windowsMenu = windowMenu

        NSApp.mainMenu = mainMenu
    }

    @objc private func goBack(_ sender: Any?) {
        if webView.canGoBack { webView.goBack() }
    }

    @objc private func goForward(_ sender: Any?) {
        if webView.canGoForward { webView.goForward() }
    }

    @objc private func reloadPage(_ sender: Any?) {
        webView.reload()
    }

    @objc private func goHome(_ sender: Any?) {
        loadHome()
    }

    @objc private func openInBrowser(_ sender: Any?) {
        NSWorkspace.shared.open(webView.url ?? homeURL)
    }

    @objc private func zoomIn(_ sender: Any?) {
        webView.pageZoom = min(webView.pageZoom + 0.1, 2.0)
    }

    @objc private func zoomOut(_ sender: Any?) {
        webView.pageZoom = max(webView.pageZoom - 0.1, 0.5)
    }

    @objc private func resetZoom(_ sender: Any?) {
        webView.pageZoom = 1.0
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        let title = (webView.title ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        if title.isEmpty {
            window.title = "AUSPEX"
        } else if title.contains("AUSPEX") {
            window.title = title
        } else {
            window.title = "\(title) — AUSPEX"
        }
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        presentLoadError(error)
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        presentLoadError(error)
    }

    private func presentLoadError(_ error: Error) {
        let nsError = error as NSError
        if nsError.code == NSURLErrorCancelled { return }

        let alert = NSAlert()
        alert.alertStyle = .warning
        alert.messageText = "暂时无法连接 AUSPEX"
        alert.informativeText = "请检查网络连接后重试。\n\n\(nsError.localizedDescription)"
        alert.addButton(withTitle: "重试")
        alert.addButton(withTitle: "取消")
        if alert.runModal() == .alertFirstButtonReturn {
            if webView.url != nil {
                webView.reload()
            } else {
                loadHome()
            }
        }
    }

    func webView(
        _ webView: WKWebView,
        runOpenPanelWith parameters: WKOpenPanelParameters,
        initiatedByFrame frame: WKFrameInfo,
        completionHandler: @escaping ([URL]?) -> Void
    ) {
        let panel = NSOpenPanel()
        panel.canChooseFiles = true
        panel.canChooseDirectories = parameters.allowsDirectories
        panel.allowsMultipleSelection = parameters.allowsMultipleSelection
        panel.beginSheetModal(for: window) { response in
            completionHandler(response == .OK ? panel.urls : nil)
        }
    }

    func webView(
        _ webView: WKWebView,
        createWebViewWith configuration: WKWebViewConfiguration,
        for navigationAction: WKNavigationAction,
        windowFeatures: WKWindowFeatures
    ) -> WKWebView? {
        if navigationAction.targetFrame == nil, let targetURL = navigationAction.request.url {
            if targetURL.host == homeURL.host {
                webView.load(navigationAction.request)
            } else if ["https", "http"].contains(targetURL.scheme?.lowercased() ?? "") {
                NSWorkspace.shared.open(targetURL)
            }
        }
        return nil
    }

    func webView(
        _ webView: WKWebView,
        decidePolicyFor navigationAction: WKNavigationAction,
        decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
    ) {
        guard let url = navigationAction.request.url else {
            decisionHandler(.cancel)
            return
        }

        if let scheme = url.scheme?.lowercased(), !["http", "https", "about"].contains(scheme) {
            NSWorkspace.shared.open(url)
            decisionHandler(.cancel)
            return
        }
        decisionHandler(.allow)
    }
}

let application = NSApplication.shared
let delegate = AppDelegate()
_ = Unmanaged.passRetained(delegate)
application.delegate = delegate
application.setActivationPolicy(.regular)
application.run()
