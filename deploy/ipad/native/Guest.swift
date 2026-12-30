import WebKit

// Only user-selected game endpoints on a private LAN. Never redirect a seat
// credential to another host or carry cookies between rooms.
private final class NoRedirect: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(nil)
    }
}

@MainActor
final class Guest: NSObject, WKScriptMessageHandlerWithReply {
    private var sockets: [Int: URLSessionWebSocketTask] = [:]
    private let session: URLSession = {
        let config = URLSessionConfiguration.ephemeral
        config.httpCookieStorage = nil
        config.urlCredentialStorage = nil
        config.timeoutIntervalForRequest = 12
        config.waitsForConnectivity = false
        return URLSession(configuration: config, delegate: NoRedirect(), delegateQueue: nil)
    }()

    func reset() {
        for socket in sockets.values { socket.cancel(with: .goingAway, reason: nil) }
        sockets.removeAll()
    }

    // Keep this narrower than the address parser shared with Android.
    static func endpoint(_ raw: String, socket: Bool) -> URL? {
        guard raw.utf8.count < 2048, let url = URL(string: raw),
              url.scheme == (socket ? "ws" : "http"), let host = url.host,
              url.user == nil, url.password == nil, url.fragment == nil,
              let port = url.port, (1...65535).contains(port),
              !raw.contains("%2f"), !raw.contains("%2F"), !raw.contains("..") else { return nil }
        let octets = host.split(separator: ".").compactMap { UInt8($0) }
        guard octets.count == 4, octets.map(String.init).joined(separator: ".") == host else { return nil }
        var local = octets[0] == 10 || (octets[0] == 192 && octets[1] == 168)
            || (octets[0] == 172 && (16...31).contains(octets[1]))
        #if DEBUG && targetEnvironment(simulator)
        local = local || (host == "127.0.0.1" && port == 3011)
        #endif
        guard local else { return nil }
        if socket { return url.path == "/ws" && url.query == nil ? url : nil }
        let allowed = #"^/api/(table|platform/rooms/[A-Z0-9]{6}|rooms/[A-Z0-9]{6}(/[a-z0-9-]+)?|packs/[a-f0-9]{16})\z"#
        return url.path.range(of: allowed, options: .regularExpression) != nil ? url : nil
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage,
                               replyHandler: @escaping (Any?, String?) -> Void) {
        let origin = message.frameInfo.securityOrigin
        guard message.name == "nomadGuest", message.frameInfo.isMainFrame, origin.protocol == "http",
              origin.host == LocalSite.host, origin.port == Int(LocalSite.port),
              let data = message.body as? [String: Any], let id = data["id"] as? Int, id > 0,
              let action = data["action"] as? String,
              let a = data["a"] as? String, a.utf8.count <= 2_000_000 else {
            return replyHandler(nil, "无效的联机请求")
        }
        func fail() { replyHandler(nil, "无法连接，请核对同一局域网、房主地址与本地网络权限") }
        switch action {
        case "fetch":
            let parts = a.split(separator: " ", maxSplits: 1)
            guard parts.count == 2, ["GET","POST"].contains(parts[0]),
                  let url = Self.endpoint(String(parts[1]), socket: false),
                  let auth = data["b"] as? String, auth.utf8.count < 512,
                  !auth.contains("\r"), !auth.contains("\n"),
                  let body = data["c"] as? String, body.utf8.count <= 2_000_000 else { return fail() }
            var request = URLRequest(url: url)
            request.httpMethod = String(parts[0])
            if !auth.isEmpty { request.setValue(auth, forHTTPHeaderField: "Authorization") }
            if parts[0] == "POST" {
                request.httpBody = Data(body.utf8)
                request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            }
            Task {
                do {
                    let (stream, response) = try await session.bytes(for: request)
                    guard let http = response as? HTTPURLResponse, http.expectedContentLength <= 16_000_000 else { return fail() }
                    var bytes = Data()
                    for try await byte in stream {
                        guard bytes.count < 16_000_000 else { return fail() }
                        bytes.append(byte)
                    }
                    replyHandler(["status": http.statusCode, "body": String(decoding: bytes, as: UTF8.self)], nil)
                } catch { fail() }
            }
        case "dial":
            guard sockets.count < 4, sockets[id] == nil, let url = Self.endpoint(a, socket: true) else { return fail() }
            let ws = session.webSocketTask(with: url)
            ws.maximumMessageSize = 8_000_000
            sockets[id] = ws
            ws.resume()
            ws.sendPing { error in
                DispatchQueue.main.async {
                    if error == nil { replyHandler(true, nil) } else { fail() }
                }
            }
        case "tell", "receive":
            guard let ws = sockets[id] else { return fail() }
            Task {
                do {
                    if action == "tell" {
                        try await ws.send(.string(a))
                        replyHandler(true, nil)
                    } else if case let .string(text) = try await ws.receive() {
                        replyHandler(text, nil)
                    } else { fail() }
                } catch {
                    let code = ws.closeCode.rawValue
                    replyHandler(["code": code > 0 ? code : 1006], nil)
                }
            }
        case "drop":
            sockets.removeValue(forKey: id)?.cancel(with: .normalClosure, reason: nil)
            replyHandler(true, nil)
        default: fail()
        }
    }
}
