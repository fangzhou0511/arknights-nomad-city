import Foundation

func require(_ okay: Bool) { precondition(okay) }
let endpoint = "127.0.0.1:18105"
func upgrade() throws -> HostProtocol {
  var wire = HostProtocol()
  wire.append(
    Data(
      ("GET /ws HTTP/1.1\r\nHost: " + endpoint
        + "\r\nUpgrade: websocket\r\nConnection: keep-alive, Upgrade\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n")
        .utf8))
  guard case .upgrade(let reply) = try wire.next(authority: endpoint) else { fatalError() }
  require(String(decoding: reply, as: UTF8.self).contains("s3pPLMBiTxaQ9kYGzzhZRbK+xOo="))
  return wire
}
func packet(_ code: UInt8, _ value: String, more: Bool = false) -> Data {
  var packet = HostProtocol.packet(code, Data(value.utf8))
  packet[1] |= 128
  if more { packet[0] &= 127 }
  let index = packet.count - value.utf8.count
  let mask: [UInt8] = [7, 8, 9, 10]
  packet.insert(contentsOf: mask, at: index)
  for i in 0..<value.utf8.count { packet[index + 4 + i] ^= mask[i % 4] }
  return packet
}
var wire = try upgrade()
for length in [0, 1, 125, 126, 255, 65535, 65536] {
  let message = String(repeating: "x", count: length)
  let bytes = packet(1, message)
  wire.append(bytes.prefix(3))
  require(try wire.next(authority: endpoint) == nil)
  wire.append(bytes.dropFirst(3))
  guard case .text(message) = try wire.next(authority: endpoint) else { fatalError() }
}
print("PASS RFC 6455 handshake, masked messages, incremental reads, 7/16/64-bit lengths")
wire.append(packet(1, "游", more: true) + packet(9, "hey") + packet(0, "城"))
guard case .skip = try wire.next(authority: endpoint),
  case .ping(Data("hey".utf8)) = try wire.next(authority: endpoint),
  case .text("游城") = try wire.next(authority: endpoint)
else { fatalError() }
print("PASS interleaved ping and UTF-8 text fragments")
for packet in [
  Data([0x81, 0]), Data([0x09, 0x80]), Data([0x83, 0x80, 0, 0, 0, 0]),
  Data([0x81, 0xff, 255, 255, 255, 255, 255, 255, 255, 255, 0, 0, 0, 0]),
] {
  var bad = try upgrade()
  bad.append(packet)
  do {
    _ = try bad.next(authority: endpoint)
    fatalError()
  } catch HostProtocol.Invalid.frame {}
}
print("PASS invalid/oversized frame rejected")
let req = "GET /api/rooms/AB12CD HTTP/1.1\r\nHost: \(endpoint)\r\n"
for invalid in [
  req + "Origin: http://unexpected\r\n", req + "Transfer-Encoding: chunked\r\n",
  req + "Host: duplicate\r\n",
  req.replacingOccurrences(of: "/api/rooms/AB12CD", with: "/index.html"),
  req + "Content-Length: 2000001\r\n",
] {
  var bad = HostProtocol()
  bad.append(Data((invalid + "\r\n").utf8))
  do {
    _ = try bad.next(authority: endpoint)
    fatalError()
  } catch HostProtocol.Invalid.request {}
}
print(
  "PASS external origins, chunked request, duplicate host, non-API route and oversize HTTP rejected"
)
var post = HostProtocol()
post.append(
  Data(
    "POST /api/rooms/AB12CD/join HTTP/1.1\r\nHost: \(endpoint)\r\nContent-Length: 2\r\nContent-Type: application/json\r\n\r\n{"
      .utf8))
require(try post.next(authority: endpoint) == nil)
post.append(Data("}".utf8))
guard case .ask("POST", "/api/rooms/AB12CD/join", "", "{}") = try post.next(authority: endpoint)
else { fatalError() }
print("PASS incremental join request")
