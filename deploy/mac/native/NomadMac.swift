import SwiftUI
import WebKit

@main
struct NomadMac: App {
    @StateObject private var table = GameController()
    @NSApplicationDelegateAdaptor(AppDelegate.self) private var delegate

    var body: some Scene {
        Window("游城拓荒", id: "table") {
            Table(controller: table)
                .frame(minWidth: 1024, minHeight: 690)
                .background(Color(red: 0.14, green: 0.137, blue: 0.13))
        }
        .defaultSize(width: 1376, height: 868)
        .windowResizability(.contentMinSize)
        .commands {
            CommandMenu("棋桌") {
                Button("放大棋盘") { table.command("larger") }.keyboardShortcut("=")
                Button("缩小棋盘") { table.command("smaller") }.keyboardShortcut("-")
                Button("显示完整棋盘") { table.command("fit") }.keyboardShortcut("0")
                Divider()
                Button("打开拓荒日志") { table.command("journal") }.keyboardShortcut("l")
            }
        }
    }
}

private final class AppDelegate: NSObject, NSApplicationDelegate {
    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }
}

private struct Table: NSViewRepresentable {
    let controller: GameController
    func makeNSView(context: Context) -> WKWebView { controller.makeView() }
    func updateNSView(_ nsView: WKWebView, context: Context) {}
}

@MainActor
final class GameController: NSObject, ObservableObject, WKNavigationDelegate, WKUIDelegate {
    private var site: LocalSite?
    private weak var web: WKWebView?
    private let exports = Exports()
    private let guest = Guest()
    private let host = Host()
    private var retrying = false

    func makeView() -> WKWebView {
        let config = WKWebViewConfiguration()
        config.preferences.isElementFullscreenEnabled = true
        config.websiteDataStore = .default()
        config.userContentController.addScriptMessageHandler(exports, contentWorld: .page, name: "nomadExport")
        config.userContentController.addScriptMessageHandler(guest, contentWorld: .page, name: "nomadGuest")
        config.userContentController.addScriptMessageHandler(host, contentWorld: .page, name: "nomadHost")
        let view = WKWebView(frame: .zero, configuration: config)
        view.navigationDelegate = self
        view.uiDelegate = self
        view.underPageBackgroundColor = NSColor(red: 0.14, green: 0.137, blue: 0.13, alpha: 1)
        web = view
        exports.owner = view
        host.web = view
        // Switching to Finder (including a file picker) must not close a table.
        for name in [NSWindow.didMiniaturizeNotification, NSApplication.didHideNotification] {
            NotificationCenter.default.addObserver(self, selector: #selector(suspendHost), name: name, object: nil)
        }
        NSWorkspace.shared.notificationCenter.addObserver(self, selector: #selector(suspendHost),
            name: NSWorkspace.willSleepNotification, object: nil)
        start()
        return view
    }

    @objc private func suspendHost(_ note: Notification) {
        if let window = note.object as? NSWindow, window !== web?.window { return }
        host.reset()
        web?.evaluateJavaScript("window.dispatchEvent(new Event('nomad-background'))")
    }

    func command(_ action: String) {
        guard web?.window?.attachedSheet == nil else { return }
        web?.callAsyncJavaScript("window.dispatchEvent(new CustomEvent('nomad-mac-command', {detail: action}))",
                                 arguments: ["action": action], in: nil, in: .page, completionHandler: nil)
    }

    private func start() {
        do {
            let server = try LocalSite()
            site = server
            server.start { [weak self, weak server] ready in
                guard let self, let server, self.site === server else { return }
                if ready {
                    self.web?.load(URLRequest(url: LocalSite.home))
                } else {
                    self.site = nil
                    self.retry("本机端口 39718 暂时不可用。请关闭其他游城拓荒 Mac 窗口后重试。")
                }
            }
        } catch {
            retry("无法读取随包网页。请重新构建应用，原存档会保留。")
        }
    }

    private func retry(_ message: String) {
        #if DEBUG
        if Smoke.enabled { Smoke.fail(message) }
        #endif
        guard !retrying else { return }
        retrying = true
        let alert = NSAlert()
        alert.messageText = "无法打开对局"
        alert.informativeText = message
        alert.addButton(withTitle: "重新加载")
        alert.addButton(withTitle: "退出")
        let result = alert.runModal()
        retrying = false
        guard result == .alertFirstButtonReturn else { NSApp.terminate(nil); return }
        if site == nil { start() } else { web?.load(URLRequest(url: LocalSite.home)) }
    }

    func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) {
        guest.reset()
        host.reset()
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        if (error as NSError).code != NSURLErrorCancelled { retry("本机游戏服务连接失败。") }
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        guest.reset()
        host.reset()
        retry("系统已回收页面。请重新打开并从上次保存的进度继续。")
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
        guard site != nil, let url = action.request.url, action.targetFrame?.isMainFrame == true else {
            return .cancel
        }
        if action.shouldPerformDownload && action.sourceFrame.isMainFrame &&
            url.absoluteString.hasPrefix("blob:" + LocalSite.home.absoluteString) {
            return .download
        }
        guard url.scheme == "http", url.host == LocalSite.host, url.port == Int(LocalSite.port),
              url.user == nil, url.password == nil else { return .cancel }
        return .allow
    }

    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) {
        download.delegate = exports
    }

    func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void) {
        guard frame.isMainFrame, let window = webView.window, window.attachedSheet == nil else {
            return completionHandler(nil)
        }
        let panel = NSOpenPanel()
        panel.canChooseDirectories = parameters.allowsDirectories
        panel.allowsMultipleSelection = parameters.allowsMultipleSelection
        panel.beginSheetModal(for: window) { response in
            completionHandler(response == .OK ? panel.urls : nil)
        }
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        guard frame.isMainFrame, let window = webView.window, window.attachedSheet == nil else {
            return completionHandler(false)
        }
        let alert = NSAlert()
        alert.messageText = "游城拓荒"
        alert.informativeText = message
        alert.addButton(withTitle: "取消")
        alert.addButton(withTitle: "确认")
        alert.beginSheetModal(for: window) { completionHandler($0 == .alertSecondButtonReturn) }
    }
}
