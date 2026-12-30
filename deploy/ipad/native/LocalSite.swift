import Foundation
import Network

/// Serve only the signed bundle. No game API, save files or LAN listener.
/// The port is part of the IndexedDB origin. Never fall back to a random port.
final class LocalSite {
    static let host = "127.0.0.1"
    #if os(macOS)
    static let port: UInt16 = 39718
    #elseif NOMAD_PHONE
    static let port: UInt16 = 39717
    #else
    static let port: UInt16 = 39716
    #endif
    static let authority = "\(host):\(port)"
    static let home = URL(string: "http://\(authority)/")!
    private static let policy = [
        "default-src 'self'", "connect-src 'self'", "img-src 'self' data: blob:",
        "media-src 'self' blob:", "style-src 'self' 'unsafe-inline'", "script-src 'self'",
        "worker-src 'self'", "object-src 'none'", "frame-src 'none'", "frame-ancestors 'none'",
        "base-uri 'self'", "form-action 'self'"
    ].joined(separator: "; ")
    private static let types = [
        "html": "text/html; charset=utf-8", "css": "text/css", "js": "text/javascript",
        "json": "application/json", "txt": "text/plain", "woff2": "font/woff2",
        "svg": "image/svg+xml", "png": "image/png", "jpg": "image/jpeg",
        "webp": "image/webp", "mp3": "audio/mpeg"
    ]

    private let queue = DispatchQueue(label: "NomadPad.LocalSite")
    private let root: URL
    private let listener: NWListener

    init() throws {
        guard let root = Bundle.main.url(forResource: "www", withExtension: nil),
              FileManager.default.fileExists(atPath: root.appendingPathComponent("index.html").path) else {
            throw CocoaError(.fileNoSuchFile)
        }
        self.root = root.resolvingSymlinksInPath()
        let options = NWParameters.tcp
        options.requiredLocalEndpoint = .hostPort(host: .ipv4(.loopback), port: .init(rawValue: Self.port)!)
        listener = try NWListener(using: options)
    }

    func start(onState: @escaping (Bool) -> Void) {
        listener.stateUpdateHandler = { state in
            switch state {
            case .ready: DispatchQueue.main.async { onState(true) }
            case .failed, .waiting: DispatchQueue.main.async { onState(false) }
            default: break
            }
        }
        listener.newConnectionHandler = { [weak self] connection in
            guard let self else { connection.cancel(); return }
            connection.start(queue: queue)
            queue.asyncAfter(deadline: .now() + 15) { [weak connection] in connection?.cancel() }
            read(connection, Data())
        }
        listener.start(queue: queue)
    }

    deinit { listener.cancel() }

    private func read(_ connection: NWConnection, _ prior: Data) {
        connection.receive(minimumIncompleteLength: 1, maximumLength: 16384) { [weak self] bytes, _, eof, error in
            guard let self, error == nil, let bytes, prior.count + bytes.count <= 16384 else {
                connection.cancel()
                return
            }
            let data = prior + bytes
            if let end = data.range(of: Data("\r\n\r\n".utf8)) {
                respond(connection, headers: String(decoding: data[..<end.lowerBound], as: UTF8.self))
            } else if eof {
                connection.cancel()
            } else {
                read(connection, data)
            }
        }
    }

    private func respond(_ connection: NWConnection, headers: String) {
        let lines = headers.components(separatedBy: "\r\n")
        let request = lines[0].split(separator: " ")
        func finish(_ status: String, type: String = "text/plain", body: Data = Data(), range: String? = nil) {
            var fields = [
                "HTTP/1.1 " + status, "Connection: close", "Cache-Control: no-store",
                "X-Content-Type-Options: nosniff", "Content-Security-Policy: " + Self.policy,
                "Accept-Ranges: bytes", "Content-Type: " + type, "Content-Length: \(body.count)"
            ]
            if let range { fields.append("Content-Range: bytes " + range) }
            var payload = Data((fields.joined(separator: "\r\n") + "\r\n\r\n").utf8)
            if request.first == "GET" { payload.append(body) }
            connection.send(content: payload, completion: .contentProcessed { _ in connection.cancel() })
        }
        guard request.count == 3, ["GET", "HEAD"].contains(request[0]),
              lines.contains(where: { $0.lowercased() == "host: " + Self.authority }),
              let path = request[1].split(separator: "?", maxSplits: 1).first?.removingPercentEncoding,
              path.hasPrefix("/"), !path.contains("\0"), !path.contains("\\"),
              !path.split(separator: "/").contains(where: { $0.hasPrefix(".") }) else {
            return finish("400 Bad Request")
        }
        let route = path == "/" || path.range(of: "^/room/[A-Z0-9]{6}$", options: .regularExpression) != nil
        let file = root.appendingPathComponent(route ? "index.html" : path).resolvingSymlinksInPath()
        guard file.path.hasPrefix(root.path + "/"), let type = Self.types[file.pathExtension],
              let body = try? Data(contentsOf: file, options: .mappedIfSafe) else {
            return finish("404 Not Found")
        }
        // WebKit probes audio with a two-byte range before requesting the stream.
        if let header = lines.first(where: { $0.lowercased().hasPrefix("range: bytes=") }) {
            let bounds = header.dropFirst("range: bytes=".count).split(separator: "-", omittingEmptySubsequences: false)
            guard bounds.count == 2, let first = Int(bounds[0]), body.indices.contains(first),
                  let last = bounds[1].isEmpty ? body.count - 1 : Int(bounds[1]), last >= first else {
                return finish("416 Range Not Satisfiable", range: "*/\(body.count)")
            }
            let end = min(last, body.count - 1)
            return finish("206 Partial Content", type: type, body: body[first...end], range: "\(first)-\(end)/\(body.count)")
        }
        finish("200 OK", type: type, body: body)
    }
}
