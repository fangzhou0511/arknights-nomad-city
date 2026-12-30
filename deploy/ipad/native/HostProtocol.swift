import CryptoKit
import Foundation

/// One bounded HTTP request per TCP connection, or an RFC 6455 upgrade on /ws.
/// No file serving, proxying, chunked bodies or negotiated WebSocket extensions.
struct HostProtocol {
    enum Input {
        case ask(String, String, String, String)
        case upgrade(Data)
        case text(String)
        case ping(Data)
        case close(Data)
        case skip
    }
    enum Invalid: Error { case request, frame }
    private var bytes = Data()
    private var fragments: Data?
    private var upgraded = false
    private static let maxMessage = 2_000_000

    mutating func append(_ data: Data) { bytes.append(data) }

    mutating func next(authority: String) throws -> Input? {
        if upgraded { return try frame() }
        guard let end = bytes.range(of: Data("\r\n\r\n".utf8)) else {
            if bytes.count > 16_384 { throw Invalid.request }
            return nil
        }
        guard end.upperBound <= 16_384,
              let headers = String(data: bytes[..<end.lowerBound], encoding: .ascii) else { throw Invalid.request }
        let lines = headers.components(separatedBy: "\r\n")
        let request = lines[0].components(separatedBy: " ")
        guard request.count == 3, request[2] == "HTTP/1.1" else { throw Invalid.request }
        let method = request[0], url = request[1]
        var fields: [String: String] = [:]
        for line in lines.dropFirst() {
            guard let colon = line.firstIndex(of: ":"), !line.hasPrefix(" "), !line.hasPrefix("\t") else {
                throw Invalid.request
            }
            let name = line[..<colon].lowercased()
            let value = line[line.index(after: colon)...].trimmingCharacters(in: .whitespaces)
            guard !name.isEmpty, !name.contains(" "), !name.contains("\t"), fields[name] == nil,
                  !value.contains("\r"), !value.contains("\n") else { throw Invalid.request }
            fields[name] = value
        }
        let length = fields["content-length"] ?? "0"
        let auth = fields["authorization"] ?? ""
        guard fields["host"] == authority, fields["transfer-encoding"] == nil,
              fields["origin"] == nil || fields["origin"] == "http://" + authority,
              fields["sec-fetch-site"] != "cross-site", auth.utf8.count <= 512,
              let count = Int(length), (0...Self.maxMessage).contains(count), String(count) == length,
              method == "POST" || (method == "GET" && count == 0) else { throw Invalid.request }

        if url == "/ws", method == "GET" {
            let tokens = fields["connection"]?.lowercased().split(separator: ",")
            guard fields["upgrade"]?.lowercased() == "websocket",
                  tokens?.contains(where: { $0.trimmingCharacters(in: .whitespaces) == "upgrade" }) == true,
                  fields["sec-websocket-version"] == "13", let key = fields["sec-websocket-key"],
                  Data(base64Encoded: key)?.count == 16 else { throw Invalid.request }
            // RFC 6455 §4.2.2 mandates this SHA-1 handshake. It does not authenticate the peer.
            let material = Data((key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").utf8)
            let accept = Data(Insecure.SHA1.hash(data: material)).base64EncodedString()
            upgraded = true
            bytes.removeSubrange(..<end.upperBound)
            return .upgrade(Data(("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\n"
                + "Connection: Upgrade\r\nSec-WebSocket-Accept: " + accept + "\r\n\r\n").utf8))
        }
        // The page and server Worker further restrict these to the currently hosted room.
        let read = #"^/api/(table|health|platform(/rooms/[A-Z0-9]{6})?|rooms/[A-Z0-9]{6}(/claim)?|packs/[0-9a-f]{16})(\?[A-Za-z0-9_=&.-]+)?\z"#
        let write = #"^/api/rooms/[A-Z0-9]{6}/(join|leave|claim|invite-status)\z"#
        guard url.utf8.count < 2048, url.range(of: method == "POST" ? write : read, options: .regularExpression) != nil,
              method != "POST" || fields["content-type"]?.lowercased().split(separator: ";").first == "application/json"
        else { throw Invalid.request }
        if bytes.count < end.upperBound + count { return nil }
        guard bytes.count == end.upperBound + count, let body = String(data: bytes[end.upperBound...], encoding: .utf8)
        else { throw Invalid.request }
        bytes.removeAll()
        return .ask(method, url, auth, body)
    }

    private mutating func frame() throws -> Input? {
        guard bytes.count >= 2 else { return nil }
        let first = Array(bytes.prefix(14))
        let final = first[0] & 128 != 0, opcode = first[0] & 15
        let size = Int(first[1] & 127)
        guard first[0] & 112 == 0, first[1] & 128 != 0, opcode < 8 || (final && size < 126)
        else { throw Invalid.frame }
        let mask = size == 127 ? 10 : size == 126 ? 4 : 2
        guard first.count >= mask + 4 else { return nil }
        let length = mask == 2 ? UInt64(size) : first[2..<mask].reduce(UInt64(0)) { ($0 << 8) | UInt64($1) }
        guard (size != 126 || length >= 126), (size != 127 || length > 65535),
              length <= Self.maxMessage else { throw Invalid.frame }
        let total = mask + 4 + Int(length)
        guard bytes.count >= total else { return nil }
        var payload = Data(bytes.prefix(total).dropFirst(mask + 4))
        bytes.removeFirst(total)
        for i in payload.indices { payload[i] ^= first[mask + (i & 3)] }
        switch opcode {
        case 8:
            guard payload.count != 1 else { throw Invalid.frame }
            if payload.count >= 2 {
                let code = Int(payload[0]) * 256 + Int(payload[1])
                guard validClose(code), String(data: payload.dropFirst(2), encoding: .utf8) != nil else { throw Invalid.frame }
            }
            return .close(payload)
        case 9: return .ping(payload)
        case 10: return .skip
        case 1 where fragments == nil: fragments = payload
        case 0 where fragments != nil:
            guard (fragments?.count ?? 0) + payload.count <= Self.maxMessage else { throw Invalid.frame }
            fragments?.append(payload)
        default: throw Invalid.frame
        }
        if !final { return .skip }
        defer { fragments = nil }
        guard let message = fragments, let text = String(data: message, encoding: .utf8) else { throw Invalid.frame }
        return .text(text)
    }

    static func packet(_ opcode: UInt8, _ data: Data = Data()) -> Data {
        var frame = Data([128 | opcode])
        if data.count < 126 { frame.append(UInt8(data.count)) }
        else {
            frame.append(data.count <= 65535 ? 126 : 127)
            withUnsafeBytes(of: UInt64(data.count).bigEndian) { frame.append(contentsOf: $0.suffix(data.count <= 65535 ? 2 : 8)) }
        }
        frame.append(data)
        return frame
    }
}

private func validClose(_ code: Int) -> Bool {
    (1000...1014).contains(code) && ![1004, 1005, 1006].contains(code) || (3000...4999).contains(code)
}

extension HostProtocol {
    static func closing(_ code: Int, _ reason: String) -> Data {
        let value = validClose(code) ? code : 1002
        var bytes = Data([UInt8(value >> 8), UInt8(value & 255)])
        if reason.utf8.count <= 123 { bytes.append(Data(reason.utf8)) }
        return packet(8, bytes)
    }
}
