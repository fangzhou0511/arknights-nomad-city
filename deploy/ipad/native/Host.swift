import Darwin
import Network
import WebKit

/// A foreground game table, separate from LocalSite. Never bind wildcard interfaces.
@MainActor
final class Host: NSObject, WKScriptMessageHandlerWithReply {
    weak var web: WKWebView?
    private var listener: NWListener?
    private var clients = [Int: Peer]()
    private var sequence = 0
    private var timer: Timer?
    private var activeAddress: Address?

    private struct Address: Equatable {
        let ip: IPv4Address
        let mask: UInt32
        var name: String { ip.rawValue.map(String.init).joined(separator: ".") }

        static func current() -> Address? {
            #if targetEnvironment(simulator)
            return Address(ip: .loopback, mask: UInt32.max)
            #else
            var list: UnsafeMutablePointer<ifaddrs>?
            guard getifaddrs(&list) == 0, let first = list else { return nil }
            defer { freeifaddrs(first) }
            for link in Swift.sequence(first: first, next: { $0.pointee.ifa_next }) {
                let entry = link.pointee
                let interface = String(cString: entry.ifa_name)
                #if os(macOS)
                // Wi-Fi and wired adapters on Mac need not be en0. Skip tunnels and bridges.
                guard interface.range(of: #"^en[0-9]+$"#, options: .regularExpression) != nil else { continue }
                #else
                guard interface == "en0" else { continue }
                #endif
                guard entry.ifa_flags & UInt32(IFF_UP) != 0,
                      let addr = entry.ifa_addr, addr.pointee.sa_family == AF_INET,
                      let netmask = entry.ifa_netmask else { continue }
                func read(_ ptr: UnsafeMutablePointer<sockaddr>) -> UInt32 {
                    ptr.withMemoryRebound(to: sockaddr_in.self, capacity: 1) { $0.pointee.sin_addr.s_addr }
                }
                let mask = read(netmask)
                guard mask.nonzeroBitCount >= 8,
                      let ip = withUnsafeBytes(of: read(addr), { IPv4Address(Data($0)) }),
                      isPrivate(ip) else { continue }
                return Address(ip: ip, mask: mask)
            }
            return nil
            #endif
        }

        static func isPrivate(_ address: IPv4Address) -> Bool {
            let a = address.rawValue
            return a[0] == 10 || (a[0] == 172 && (16...31).contains(a[1])) || (a[0] == 192 && a[1] == 168)
        }

        func allows(_ other: IPv4Address) -> Bool {
            if ip == .loopback { return other == .loopback }
            func network(_ address: IPv4Address) -> UInt32 {
                address.rawValue.withUnsafeBytes { $0.loadUnaligned(as: UInt32.self) } & mask
            }
            return Self.isPrivate(other) && network(other) == network(ip)
        }
    }

    func reset() {
        timer?.invalidate()
        timer = nil
        listener?.cancel()
        listener = nil
        activeAddress = nil
        for client in Array(clients.values) { client.close(4010, "Host closed the table") }
    }

    private func fail() {
        reset()
        tell("host-failed", 0, "无法开房，请检查无线局域网、系统本地网络权限和端口占用。")
    }

    private func announce() {
        guard let address = activeAddress, let port = listener?.port else { return }
        guard Address.current() == address else { return fail() }
        tell("hosting", Int(port.rawValue), address.name)
    }

    private func start(_ port: UInt16) {
        if listener != nil { return announce() }
        guard let address = Address.current() else { return fail() }
        let parameters = NWParameters.tcp
        parameters.requiredLocalEndpoint = .hostPort(host: .ipv4(address.ip), port: .init(rawValue: port)!)
        guard let socket = try? NWListener(using: parameters) else { return fail() }
        listener = socket
        activeAddress = address
        // Both listener and accepted connections deliver callbacks on DispatchQueue.main.
        socket.stateUpdateHandler = { [weak self, weak socket] state in
            MainActor.assumeIsolated {
                guard let self, let socket, self.listener === socket else { return }
                switch state {
                case .ready: self.announce()
                case .failed, .waiting: self.fail()
                default: break
                }
            }
        }
        socket.newConnectionHandler = { [weak self, weak socket] connection in
            MainActor.assumeIsolated {
                guard let self, let socket, self.listener === socket, self.clients.count < 16,
                      case let .hostPort(.ipv4(ip), _) = connection.endpoint, address.allows(ip)
                else { connection.cancel(); return }
                self.sequence += 1
                let peer = Peer(connection, id: self.sequence, owner: self,
                                ip: ip.rawValue.map(String.init).joined(separator: "."),
                                authority: address.name + ":" + String(port))
                self.clients[self.sequence] = peer
                peer.begin()
            }
        }
        socket.start(queue: .main)
        timer = Timer.scheduledTimer(withTimeInterval: 2, repeats: true) { [weak self] _ in
            Task { @MainActor in self?.tick() }
        }
    }

    private func tick() {
        if activeAddress != Address.current() || web == nil { return fail() }
        for client in Array(clients.values) { client.tick() }
    }

    private func tell(_ what: String, _ id: Int, _ a: String = "", _ b: String = "", _ c: String = "",
                      then: ((Bool) -> Void)? = nil) {
        guard let web else { then?(false); return }
        web.callAsyncJavaScript("window.nomadHeard(what, id, a, b, c)",
                                arguments: ["what": what, "id": id, "a": a, "b": b, "c": c],
                                in: nil, in: .page) { result in
            if case .success = result { then?(true) } else { then?(false) }
        }
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage,
                               replyHandler: @escaping (Any?, String?) -> Void) {
        let origin = message.frameInfo.securityOrigin
        guard message.name == "nomadHost", message.frameInfo.isMainFrame, message.webView === web,
              origin.protocol == "http", origin.host == LocalSite.host, origin.port == Int(LocalSite.port),
              let packet = message.body as? [String: Any], let action = packet["action"] as? String,
              let id = packet["id"] as? Int, let a = packet["a"] as? String, let b = packet["b"] as? String
        else { return replyHandler(nil, "无效的房主请求") }
        switch action {
        case "host":
            #if os(macOS)
            let foreground = web?.window?.isVisible == true && web?.window?.isMiniaturized == false
            #else
            let foreground = UIApplication.shared.applicationState != .background
            #endif
            guard foreground else {
                return replyHandler(nil, "请回到前台再开房")
            }
            guard let port = UInt16(a), port >= 1024, port != LocalSite.port else {
                return replyHandler(nil, "端口无效")
            }
            start(port)
        case "unhost": reset()
        case "where": announce()
        case "say": clients[id]?.say(a)
        case "hang": clients[id]?.close(Int(a) ?? 1000, b)
        case "answer":
            guard let status = Int(a), (200...599).contains(status) else { return replyHandler(nil, "状态无效") }
            clients[id]?.answer(status, b)
        default: return replyHandler(nil, "未知房主指令")
        }
        replyHandler(true, nil)
    }

    @MainActor
    private final class Peer {
        weak var owner: Host?
        let wire: NWConnection
        let id: Int
        let address: String
        let authority: String
        var parser = HostProtocol()
        var upgraded = false
        var pending = false
        var closed = false
        var queued = 0
        var packets = 0
        var last = ProcessInfo.processInfo.systemUptime
        var ping = ProcessInfo.processInfo.systemUptime

        init(_ connection: NWConnection, id: Int, owner: Host, ip: String, authority: String) {
            wire = connection
            self.owner = owner
            self.id = id
            self.address = ip
            self.authority = authority
        }

        func begin() {
            wire.start(queue: .main)
            pump()
        }

        func tick() {
            let now = ProcessInfo.processInfo.systemUptime
            if now - last > (upgraded ? 45 : 12) { return close(1001, "Timed out") }
            packets = 0
            if upgraded && now - ping > 12 {
                send(HostProtocol.packet(9))
                ping = now
            }
        }

        func answer(_ status: Int, _ body: String) {
            guard pending, body.utf8.count <= 16_000_000 else { return }
            let head = "HTTP/1.1 \(status) Response\r\nConnection: close\r\nCache-Control: no-store\r\n"
                + "Content-Type: application/json; charset=utf-8\r\nContent-Length: \(body.utf8.count)\r\n\r\n"
            finish(Data(head.utf8) + Data(body.utf8))
        }

        func say(_ text: String) {
            guard upgraded else { return }
            if text.utf8.count > 8_000_000 { return close(1009, "Message too large") }
            send(HostProtocol.packet(1, Data(text.utf8)))
        }

        func close(_ code: Int, _ reason: String) {
            finish(upgraded ? HostProtocol.closing(code, reason) : nil)
        }

        private func finish(_ data: Data?) {
            if closed { return }
            closed = true
            owner?.clients[id] = nil
            if upgraded { owner?.tell("gone", id) }
            guard let data else { wire.cancel(); return }
            let connection = wire
            connection.send(content: data, completion: .contentProcessed { _ in connection.cancel() })
            DispatchQueue.main.asyncAfter(deadline: .now() + 3) { [weak connection] in connection?.cancel() }
        }

        private func send(_ bytes: Data) {
            if closed { return }
            queued += bytes.count
            if queued > 16_000_000 { return close(1009, "Slow receiver") }
            let count = bytes.count
            wire.send(content: bytes, completion: .contentProcessed { [weak self] error in
                MainActor.assumeIsolated {
                    self?.queued -= count
                    if error != nil { self?.finish(nil) }
                }
            })
        }

        // Wait for the page to consume each message before accepting another. This
        // keeps open/data ordered, and a slow WKWebView applies TCP backpressure.
        private func forward(_ what: String, _ text: String) {
            owner?.tell(what, id, text) { [weak self] ok in
                if ok { self?.pump() } else { self?.finish(nil) }
            }
        }

        private func pump() {
            guard !closed, let owner else { return }
            do {
                while let input = try parser.next(authority: authority) {
                    packets += 1
                    guard packets <= 128 else { return close(1008, "Too many messages") }
                    last = ProcessInfo.processInfo.systemUptime
                    switch input {
                    case let .ask(method, url, auth, body):
                        pending = true
                        owner.tell("ask", id, method + " " + address + " " + url, auth, body)
                        return
                    case let .upgrade(header):
                        guard owner.clients.values.filter({ $0.upgraded }).count < 6 else { return finish(nil) }
                        upgraded = true
                        send(header)
                        return forward("open", address)
                    case let .text(text): return forward("data", text)
                    case let .ping(bytes): send(HostProtocol.packet(10, bytes))
                    case let .close(bytes): return finish(HostProtocol.packet(8, bytes))
                    case .skip: break
                    }
                }
            } catch {
                if upgraded { return close(1002, "Invalid WebSocket frame") }
                pending = true
                return answer(400, "{}")
            }
            wire.receive(minimumIncompleteLength: 1, maximumLength: 65536) { [weak self] data, _, _, error in
                MainActor.assumeIsolated {
                    guard let self else { return }
                    guard let data, !data.isEmpty, error == nil else { return self.finish(nil) }
                    self.parser.append(data)
                    self.pump()
                }
            }
        }
    }
}
