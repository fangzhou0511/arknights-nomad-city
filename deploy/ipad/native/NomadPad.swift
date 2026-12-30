import SwiftUI
import WebKit

@main
struct NomadPad: App {
    var body: some Scene {
        WindowGroup {
            Table().background(Color(red: 0.14, green: 0.137, blue: 0.13).ignoresSafeArea())
        }
    }
}

private struct Table: UIViewControllerRepresentable {
    func makeUIViewController(context: Context) -> GameController { GameController() }
    func updateUIViewController(_ controller: GameController, context: Context) {}
}

final class GameController: UIViewController, WKNavigationDelegate, WKUIDelegate {
    private var site: LocalSite?
    private var web: WKWebView!
    private let exports = Exports()
    private let guest = Guest()
    private let host = Host()

    override func loadView() {
        let config = WKWebViewConfiguration()
        exports.owner = self
        config.userContentController.addScriptMessageHandler(exports, contentWorld: .page, name: "nomadExport")
        config.userContentController.addScriptMessageHandler(guest, contentWorld: .page, name: "nomadGuest")
        config.userContentController.addScriptMessageHandler(host, contentWorld: .page, name: "nomadHost")
        config.websiteDataStore = .default()
        config.allowsInlineMediaPlayback = true
        web = WKWebView(frame: .zero, configuration: config)
        host.web = web
        web.navigationDelegate = self
        web.uiDelegate = self
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.scrollView.bounces = false
        web.isOpaque = false
        view = web
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        NotificationCenter.default.addObserver(self, selector: #selector(suspendHost),
                                               name: UIApplication.didEnterBackgroundNotification, object: nil)
        start()
    }

    @objc private func suspendHost() {
        host.reset()
        web.evaluateJavaScript("window.dispatchEvent(new Event('nomad-background'))")
    }

    func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) {
        guest.reset()
        host.reset()
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        guard frame.isMainFrame, presentedViewController == nil else { return completionHandler(false) }
        let alert = UIAlertController(title: "游城拓荒", message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "取消", style: .cancel) { _ in completionHandler(false) })
        alert.addAction(UIAlertAction(title: "确认", style: .default) { _ in completionHandler(true) })
        present(alert, animated: true)
    }

    private func start() {
        do {
            let server = try LocalSite()
            site = server
            server.start { [weak self, weak server] ready in
                guard let self, let server, site === server else { return }
                if ready {
                    web.load(URLRequest(url: LocalSite.home))
                } else {
                    site = nil
                    retry("本机端口暂时不可用。请关闭其他测试窗口后重试，原进度会保留。")
                }
            }
        } catch {
            retry("无法加载游戏资源。请重新构建网页并覆盖安装，保留现有存档。")
        }
    }

    private var waitingToRetry = false
    private func retry(_ message: String) {
        guard !waitingToRetry else { return }
        if presentedViewController != nil || view.window == nil {
            waitingToRetry = true
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { [weak self] in
                guard let self else { return }
                waitingToRetry = false
                retry(message)
            }
            return
        }
        let alert = UIAlertController(title: "无法打开对局", message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "重新加载", style: .default) { [weak self] _ in
            guard let self else { return }
            if site == nil { start() } else { web.load(URLRequest(url: LocalSite.home)) }
        })
        present(alert, animated: true)
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        if (error as NSError).code != NSURLErrorCancelled { retry("本机游戏服务连接失败。") }
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        guest.reset()
        host.reset()
        retry("系统已回收页面。请重新打开并从上次保存的进度继续。")
    }

    // No external pages, frames or downloads from arbitrary URLs.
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
}
