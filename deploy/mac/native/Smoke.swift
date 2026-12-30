#if DEBUG
import WebKit
@MainActor
enum Smoke {
    static let enabled = Bundle.main.bundleIdentifier == "app.nomadcity.mac.preview.smoke"
    static func fail(_ message: String) -> Never {
        FileHandle.standardError.write(Data(("FAIL " + message + "\n").utf8))
        exit(1)
    }
}

extension GameController {
    // Only the isolated verification bundle can create test records.
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        guard Smoke.enabled else { return }
        let restoring = ProcessInfo.processInfo.arguments.contains("--resume")
        Task {
            do {
                let result = try await webView.callAsyncJavaScript("""
                    const wait = async (f, name) => {
                      for (let i=0; i<200; i++) {
                        if (f()) return;
                        await new Promise(r => setTimeout(r,100));
                      }
                      throw Error(name);
                    };
                    await wait(() => document.documentElement.dataset.ipad === "ready", "bootstrap");
                    if (location.origin !== "http://127.0.0.1:39718" ||
                        document.documentElement.dataset.client !== "mac" ||
                        !document.documentElement.dataset.ipadHost) throw Error("Mac host");
                    if (location.pathname.startsWith("/room/")) {
                      await wait(() => document.querySelector("[data-ipad-wide] .board-hit"), "board");
                      return "board";
                    }
                    await wait(() => document.querySelector(".dusk-workshop"), "home");
                    const {tracks} = await (await fetch("/audio/music.json")).json();
                    if (tracks.length !== 5) throw Error("music manifest");
                    for (const track of tracks) {
                      const cover = new Image();
                      cover.src = track.cover;
                      await cover.decode();
                      const response = await fetch(track.src, {headers:{Range:"bytes=0-1"}});
                      if (response.status !== 206 || (await response.arrayBuffer()).byteLength !== 2)
                        throw Error("media range");
                    }
                    const rejected = await window.webkit.messageHandlers.nomadExport.postMessage({
                      id: crypto.randomUUID(), name:"../invalid", action:"save", base64:""
                    }).then(() => false, () => true);
                    if (!rejected) throw Error("invalid export");
                    let id = localStorage.getItem("mac-smoke-room");
                    if (!restoring) {
                      const response = await fetch("/api/rooms", {
                        method:"POST", headers:{"Content-Type":"application/json"},
                        body:JSON.stringify({name:"Mac 测试", isPublic:false})
                      });
                      const created = await response.json();
                      id = created.room.id;
                      localStorage.setItem("nomad:seat:" + id, created.token);
                      localStorage.setItem("mac-smoke-room", id);
                    }
                    if (!id) throw Error("missing test room");
                    const ws = new WebSocket("ws");
                    await new Promise((ok,no) => {
                      const timeout = setTimeout(() => no(Error("room timeout")), 30000);
                      const send = m => ws.send(JSON.stringify(m));
                      ws.onopen = () => send({type:"hello", roomId:id,
                        token:localStorage.getItem("nomad:seat:" + id), installed:[]});
                      let waiting = false, room, last = -1;
                      ws.onmessage = event => {
                        const m = JSON.parse(event.data);
                        if (m.type === "error") return no(Error("room request failed"));
                        if (m.type === "state") room = m.room;
                        if (m.type === "ack") waiting = false;
                        if (!room || waiting || room.revision === last) return;
                        const request = (type, more = {}) => {
                          waiting = true;
                          last = room.revision;
                          send({type, ...more, requestId:crypto.randomUUID(), revision:room.revision});
                        };
                        if (!room.game) {
                          if (restoring) return no(Error("missing game"));
                          if (room.seats.length < 4) return request("add-bot", {persona:"balanced", difficulty:"easy"});
                          if (!room.seats.find(s => s.id === room.me).ready) return request("ready", {ready:true});
                          return request("start");
                        }
                        if (!room.game.actions?.length) return;
                        if (!room.saves?.length && !restoring) return request("save-game");
                        clearTimeout(timeout);
                        ok();
                      };
                    });
                    ws.close();
                    const {room, rows, saves} = await window.nomadRecord.portable68(id);
                    const snapshot = JSON.stringify({seats:room.seats,game:room.game,rows,saves});
                    if (room.seats.length !== 4 || saves.length !== 1) throw Error("save");
                    if (!restoring) localStorage.setItem("mac-smoke-snapshot", snapshot);
                    else if (snapshot !== localStorage.getItem("mac-smoke-snapshot")) throw Error("restore");
                    return id;
                    """, arguments: ["restoring": restoring], in: nil, contentWorld: .page)
                guard let id = result as? String else { Smoke.fail("missing result") }
                if id != "board" {
                    webView.load(URLRequest(url: LocalSite.home.appendingPathComponent("room/" + id)))
                    return
                }
                // stdout carries only a PNG of the synthetic local game, never a user's window.
                try await Task.sleep(for: .milliseconds(500))
                let settings = WKSnapshotConfiguration()
                settings.snapshotWidth = NSNumber(value: Double(webView.bounds.width))
                let image = try await webView.takeSnapshot(configuration: settings)
                guard let data = image.tiffRepresentation, let bitmap = NSBitmapImageRep(data: data),
                      let png = bitmap.representation(using: .png, properties: [:]) else {
                    Smoke.fail("missing screenshot")
                }
                FileHandle.standardOutput.write(png)
                command("larger")
                try await Task.sleep(for: .milliseconds(500))
                let zoom = try await webView.evaluateJavaScript("document.querySelector('.zoom-controls span')?.innerText")
                guard zoom as? String == "125%" else { Smoke.fail("menu zoom") }
                let status = restoring ? "restored" : "saved"
                FileHandle.standardError.write(Data("PASS Mac WKWebView, resources, 4 seats, \(status), board and menu zoom\n".utf8))
                NSApp.terminate(nil)
            } catch {
                Smoke.fail(String(describing: error))
            }
        }
    }
}
#endif
