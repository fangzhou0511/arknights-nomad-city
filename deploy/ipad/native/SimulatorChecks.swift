#if DEBUG && targetEnvironment(simulator)
import WebKit

extension GameController {
    // Only the simulator smoke test provides this flag. No save or user identity leaves the device.
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        let args = ProcessInfo.processInfo.arguments
        if let flag = args.firstIndex(of: "--ip14-host"), args.indices.contains(flag + 1),
           Bundle.main.bundleIdentifier == "app.nomadcity.ipad.preview.host" {
            Task { await testHost(webView, name: args[flag + 1]) }
            return
        }
        if let flag = args.firstIndex(of: "--ip13-guest"), args.indices.contains(flag + 1) {
            Task { await testGuest(webView, roomID: args[flag + 1]) }
            return
        }
        if args.contains("--ip08-export") {
            webView.evaluateJavaScript("""
                (async () => {
                    const send = request => window.webkit.messageHandlers.nomadExport.postMessage(request);
                    const sample = { action: "save", id: crypto.randomUUID(), name: "游城拓荒-换机-1.json.gz",
                        base64: "H4sIAAAAAAAAE6tWSssvyk0sUbJSysvPTUzRzc0vS9U3VNJRyixJzS1WsoqOrQUA2lhRtSQAAAA=" };
                    const rejected = request => send(request).then(() => false, () => true);
                    for (const wrong of [{action:"open"}, {name:"../invalid"}, {base64:"invalid"}]) {
                        if (!await rejected({...sample, ...wrong})) return;
                    }
                    const first = send(sample);
                    if (!await rejected({...sample, id:crypto.randomUUID()})) return;
                    const save = await first;
                    if (save.id !== sample.id || save.status !== "cancelled" || !await rejected(sample)) return;
                    const button = document.createElement("button");
                    button.textContent = "Test sharing";
                    button.onclick = async () => {
                        const id = crypto.randomUUID();
                        const share = await send({...sample, action:"share", id});
                        if (share.id === id && share.status === "cancelled") {
                            button.replaceWith(document.createTextNode("Cancelled twice"));
                        }
                    };
                    const dialog = document.createElement("dialog");
                    dialog.append(button);
                    document.body.append(dialog);
                    dialog.showModal();
                })();
                """)
            return
        }
        guard let flag = args.firstIndex(of: "--ip03-smoke"), args.indices.contains(flag + 1) else { return }
        let token = args[flag + 1]
        let phase = args.contains("--upgrade") ? "upgrade" : "smoke"
        guard phase != "upgrade" || Bundle.main.bundleIdentifier == "app.nomadcity.ipad.preview.upgrade" else { return }
        Task {
            var report: String
            do {
                let value = try await webView.callAsyncJavaScript("""
                    for (let i = 0; i < 200; i++) {
                      if (document.documentElement.dataset.ipad === 'ready' && document.querySelector('.dusk-workshop')) break;
                      await new Promise(r => setTimeout(r, 100));
                    }
                    const db = await new Promise((ok, fail) => {
                      const req = indexedDB.open('ipad-diagnostics', 1);
                      req.onupgradeneeded = () => req.result.createObjectStore('probe');
                      req.onerror = () => fail(req.error);
                      req.onsuccess = () => ok(req.result);
                    });
                    function access(write) {
                      return new Promise((ok, fail) => {
                        const tx = db.transaction('probe', write ? 'readwrite' : 'readonly');
                        const store = tx.objectStore('probe');
                        const req = write ? store.put(token, 'marker') : store.get('marker');
                        tx.oncomplete = () => ok(req.result);
                        tx.onabort = () => fail(tx.error);
                      });
                    }
                    const prior = await access(false);
                    await access(true);
                    const after = await access(false);
                    db.close();
                    const check = {
                      origin: location.origin,
                      ready: document.documentElement.dataset.ipad === 'ready',
                      ui: !!document.querySelector('.dusk-workshop'),
                      restored: prior === token, written: after === token,
                      error: document.getElementById('ipad-failure')?.textContent,
                      resources: performance.getEntriesByType('resource').map(r => new URL(r.name).pathname)
                    };
                    if (phase === "smoke" && check.ready) {
                      const {voices} = await (await fetch("/audio/voices.json")).json();
                      const clips = ["/audio/sfx/click.mp3",
                        ...["zh","ja"].map(language => voices.find(v => v.language === language).src)];
                      const range = await fetch(clips[0], {headers:{Range:"bytes=0-1"}});
                      check.range = range.status === 206 && (await range.arrayBuffer()).byteLength === 2;
                      const audio = new OfflineAudioContext(1, 48000, 48000);
                      check.decoded = 0;
                      for (const src of clips) {
                        const bytes = await (await fetch(src)).arrayBuffer();
                        if ((await audio.decodeAudioData(bytes)).duration > 0) check.decoded++;
                      }
                      const {tracks} = await (await fetch("/audio/music.json")).json();
                      check.songs = 0;
                      for (const track of tracks) {
                        const response = await fetch(track.src, {headers:{Range:"bytes=0-1"}});
                        const cover = new Image();
                        cover.src = track.cover;
                        await cover.decode();
                        if (response.status === 206 && (await response.arrayBuffer()).byteLength === 2 &&
                            cover.naturalWidth && cover.naturalHeight) check.songs++;
                      }
                    }
                    if (phase === "upgrade" && check.ready) {
                      const previous = JSON.parse(localStorage.getItem("ipad:upgrade") || "null");
                      let id;
                      if (prior !== token) {
                        const response = await fetch("/api/rooms", {
                          method:"POST", headers:{"Content-Type":"application/json"},
                          body:JSON.stringify({name:"升级测试", isPublic:false})
                        });
                        const created = await response.json();
                        id = created.room.id;
                        localStorage.setItem("nomad:seat:" + id, created.token);
                      } else {
                        id = previous.id;
                      }
                      const ws = new WebSocket("ws");
                      const live = await new Promise((ok, no) => {
                        const stop = setTimeout(() => no(Error("room timed out")), 25000);
                        const send = m => ws.send(JSON.stringify(m));
                        ws.onopen = () => send({type:"hello", roomId:id,
                          token:localStorage.getItem("nomad:seat:" + id), installed:[]});
                        let waiting = false, room, last = -1;
                        ws.onmessage = event => {
                          const m = JSON.parse(event.data);
                          if (m.type === "error") return no(Error("command failed"));
                          if (m.type === "state") room = m.room;
                          if (m.type === "ack") waiting = false;
                          if (!room || waiting || room.revision === last) return;
                          const request = (type, body = {}) => {
                            waiting = true;
                            last = room.revision;
                            send({type, ...body, requestId:crypto.randomUUID(), revision:room.revision});
                          };
                          if (!room.game) {
                            if (prior === token) return no(Error("missing game"));
                            if (room.seats.length < 2) return request("add-bot", {persona:"balanced", difficulty:"easy"});
                            if (!room.seats.find(s => s.id === room.me).ready) return request("ready", {ready:true});
                            return request("start");
                          }
                          if (!room.game.actions?.length) return;
                          if (!room.saves?.length && prior !== token) return request("save-game");
                          clearTimeout(stop);
                          ok(room);
                        };
                      });
                      ws.close();
                      const {room, rows, saves} = await window.nomadRecord.portable68(id);
                      const snapshot = JSON.stringify({seats:room.seats, game:room.game, rows, saves});
                      if (prior !== token) localStorage.setItem("ipad:upgrade", JSON.stringify({id, snapshot}));
                      check.slots = saves.length;
                      check.resumed = prior === token && id === previous.id && snapshot === previous.snapshot;
                      check.hasTurn = !!live.game.actions.length;
                      // An empty project in this test app only. Use the real editor after upgrading.
                      const shelf = await new Promise((ok, no) => {
                        const req = indexedDB.open("nomad-card-packs", 1);
                        req.onupgradeneeded = () => req.transaction.abort();
                        req.onsuccess = () => ok(req.result);
                        req.onerror = () => no(req.error);
                      });
                      const name = "升级" + token.slice(0,8);
                      const draft = create => new Promise((ok, no) => {
                        const tx = shelf.transaction("drafts", create ? "readwrite" : "readonly");
                        const store = tx.objectStore("drafts");
                        if (create) store.add({ id:token, updated:Date.now(),
                          pack:{format:"nomad-diy/2", name, images:{}, cards:[]} }, token);
                        const req = store.get(token);
                        tx.oncomplete = () => ok(req.result);
                        tx.onabort = () => no(tx.error);
                      });
                      try {
                        const before = await draft(prior !== token);
                        check.draft = before?.id === token && before.pack.name === name;
                        if (check.draft && prior === token) {
                          const find = async (selector, text = "") => {
                            for (let i = 0; i < 80; i++) {
                              const item = [...document.querySelectorAll(selector)].find(el =>
                                el.getClientRects().length && (!text || el.textContent.trim() === text));
                              if (item) return item;
                              await new Promise(r => setTimeout(r, 100));
                            }
                            throw Error(selector);
                          };
                          try {
                            (await find(".dusk-workshop")).click();
                            (await find(".diy-window button", "创作台")).click();
                            (await find(".works-open .works-copy strong", name)).closest(".works-open").click();
                            (await find(".mk-name")).click();
                            const input = await find(".mk-setup input");
                            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(input, name+"新");
                            input.dispatchEvent(new Event("input", {bubbles:true}));
                            for (let i = 0; i < 60; i++) {
                              const after = await draft(false);
                              if (after?.id === token && after.pack.name === name+"新" && after.updated > before.updated) {
                                check.edited = true;
                                break;
                              }
                              await new Promise(r => setTimeout(r,100));
                            }
                          } catch { check.edited = false; }
                        }
                      } finally { shelf.close(); }
                    }
                    return JSON.stringify(check);
                    """, arguments: ["token": token, "phase": phase], in: nil, contentWorld: .page)
                report = value as? String ?? "{}"
            } catch { report = "{\"error\":\"IndexedDB or page probe failed\"}" }
            let file = URL.cachesDirectory.appendingPathComponent("ip03.json")
            try? report.write(to: file, atomically: true, encoding: .utf8)
        }
    }
    // The simulator listener binds loopback. The Node guest waits for this run's random name.
    private func testHost(_ web: WKWebView, name: String) async {
        var report: String
        do {
            let result = try await web.callAsyncJavaScript("""
                const report = {stage:"boot", moves:0, stale:0};
                const sleep = ms => new Promise(ok => setTimeout(ok, ms));
                let table, key, ws;
                try {
                  for (let i = 0; i < 200 && document.documentElement.dataset.ipad !== "ready"; i++)
                    await sleep(100);
                  table = window.nomadTable;
                  if (!table || document.documentElement.dataset.ipad !== "ready") throw Error();
                  report.stage = "create";
                  const response = await fetch("/api/rooms", {
                    method:"POST", headers:{"Content-Type":"application/json"},
                    body:JSON.stringify({name, isPublic:false, installed:[]})
                  });
                  const {room, token} = await response.json();
                  if (!response.ok || !room?.id || !token) throw Error();
                  key = "nomad:seat:" + room.id;
                  localStorage.setItem(key, token);
                  report.stage = "listen";
                  table.open(room.id);
                  for (let i = 0; i < 100 && !table.get().ready && !table.get().problem; i++) await sleep(100);
                  const {ready, port, addresses} = table.get();
                  if (!ready || port !== 18105 || addresses.join() !== "127.0.0.1") throw Error();
                  report.stage = "hello";
                  await new Promise((ok, no) => {
                    ws = new WebSocket("ws");
                    const send = msg => ws.send(JSON.stringify(msg));
                    ws.onopen = () => send({type:"hello", roomId:room.id, token, installed:[]});
                    ws.onclose = () => no(Error());
                    let pending, current, last = -1;
                    ws.onmessage = event => {
                      const msg = JSON.parse(event.data);
                      if (msg.type === "error") {
                        if (!msg.message.startsWith("房间状态已更新")) return no(Error());
                        report.stale++;
                        pending = null;
                      }
                      if (msg.type === "state") current = msg.room;
                      if (msg.type === "ack" && msg.requestId === pending?.requestId) {
                        if (pending.type === "command") report.moves++;
                        pending = null;
                      }
                      if (!current || current.me !== current.hostId) return;
                      // Wait for the guest's receipt so closing the socket cannot discard its last state.
                      if (msg.type === "chat" && msg.line.text === "已收到结算" &&
                          msg.line.playerId !== current.me && current.game?.phase === "finished") return ok();
                      if (pending || current.revision === last) return;
                      last = current.revision;
                      const request = (type, fields) => {
                        pending = {type, ...fields, revision:last, requestId:crypto.randomUUID()};
                        send(pending);
                      };
                      const game = current.game;
                      if (!game) {
                        report.stage = "ready";
                        if (current.seats.length !== 2 || !current.seats.find(s => s.id !== current.me)?.ready) return;
                        if (!current.seats.find(s => s.id === current.me).ready) return request("ready", {ready:true});
                        return request("start");
                      }
                      report.stage = game.phase;
                      report.rounds = game.round;
                      if (game.phase === "finished") return;
                      const choices = game.actions.filter(a => a.command.type !== "undo");
                      const action = choices.find(a => a.command.type === "end") || choices[0];
                      if (action) request("command", {command:action.command, choiceToken:game.parallel?.choiceToken});
                    };
                  });
                  report.stage = "close";
                  table.close();
                  for (let i = 0; i < 50 && table.get().guests; i++) await sleep(100);
                  if (table.get().ready || table.get().room || table.get().guests) throw Error();
                  report.stage = "closed";
                } catch {
                  report.failed = true;
                } finally {
                  if (table?.get().room) table.close();
                  ws?.close();
                  if (key) localStorage.removeItem(key);
                }
                return JSON.stringify(report);
                """, arguments: ["name": name], in: nil, contentWorld: .page)
            report = result as? String ?? "{}"
        } catch { report = "{\"stage\":\"bridge\"}" }
        try? report.write(to: URL.cachesDirectory.appendingPathComponent("ip14.json"), atomically: true, encoding: .utf8)
    }

    // Uses only the loopback fixture in deploy/ipad/tests/guest.mjs, never a LAN host.
    private func testGuest(_ web: WKWebView, roomID: String) async {
        var report = "{}"
        do {
            let result = try await web.callAsyncJavaScript("""
                const base = "http://127.0.0.1:3011";
                const report = { stage: "boot", moves: 0, mismatches: 0, stale: 0 };
                const key = "nomad:seat:" + id;
                let current;
                try {
                  for (let i = 0; i < 200 && document.documentElement.dataset.ipad !== "ready"; i++)
                    await new Promise(ok => setTimeout(ok, 100));
                  if (document.documentElement.dataset.ipadGuest !== "true") throw Error();
                  const table = window.nomadTable;
                  report.stage = "checkBuild";
                  for (const expected of ["版本", "规则", "资源"]) {
                    try { await table.probe(base, id); }
                    catch (error) {
                      if (!String(error.message).includes(expected)) throw Error();
                      report.mismatches++;
                    }
                  }
                  report.stage = "probe";
                  const found = await table.probe(base, id);
                  if (found.room.id !== id || found.app) throw Error();
                  report.stage = "reach";
                  await table.reach(base, id);
                  report.stage = "join";
                  const response = await fetch("/api/rooms/" + id + "/join", {
                    method: "POST", headers: {"Content-Type":"application/json"},
                    body: JSON.stringify({name:"平板来宾", installed:[]})
                  });
                  const join = await response.json();
                  if (!response.ok || join.room.seats.length !== 2 || !join.token) throw Error();
                  localStorage.setItem(key, join.token);
                  function seat(resume) {
                    return new Promise((ok, no) => {
                      const ws = new WebSocket("ws://" + location.host + "/ws?room=" + id);
                      current = ws;
                      const send = msg => ws.send(JSON.stringify(msg));
                      ws.onopen = () => send({ type:"hello", roomId:id,
                        token:localStorage.getItem(key), installed:[] });
                      let waiting = false, room, last = -1;
                      ws.onclose = e => {
                        if (current === ws && report.stage !== "finished") report.closeCode = e.code;
                        no(Error());
                      };
                      ws.onmessage = event => {
                        const msg = JSON.parse(event.data);
                        if (msg.type === "error") {
                          if (!msg.message.startsWith("房间状态已更新")) return no(Error());
                          // A parallel command already advanced the room. Only choose again
                          // from the next received revision, never resend a stale command.
                          report.stale++;
                          waiting = false;
                        }
                        if (msg.type === "state") room = msg.room;
                        if (msg.type === "ack") waiting = false;
                        if (!room || waiting || room.revision === last) return;
                        last = room.revision;
                        if (!room.me || room.me === room.hostId) return no(Error());
                        if (!resume) {
                          ws.onclose = null;
                          return ok(room.me);
                        }
                        if (room.me !== resume) return no(Error());
                        report.reconnected = true;
                        const request = (type, fields) => {
                          waiting = true;
                          send({type, ...fields, revision:room.revision, requestId:crypto.randomUUID()});
                        };
                        if (!room.game) {
                          report.stage = "ready";
                          if (!room.seats.find(s => s.id === room.me)?.ready) request("ready", {ready:true});
                          return;
                        }
                        report.stage = "play";
                        const game = room.game;
                        if (game.phase === "finished") {
                          report.rounds = game.round;
                          return ok();
                        }
                        const actions = game.actions.filter(a => a.command.type !== "undo");
                        const next = actions.find(a => a.command.type === "end") || actions[0];
                        if (next) {
                          report.moves++;
                          request("command", {command:next.command, choiceToken:game.parallel?.choiceToken});
                        }
                      };
                    });
                  }
                  report.stage = "hello";
                  const first = await seat();
                  current.close();
                  report.stage = "reconnect";
                  await table.reach(base, id);
                  await seat(first);
                  report.stage = "finished";
                } catch {
                  report.failed = true;
                } finally {
                  current?.close();
                  if (current) {
                    window.nomadTable.forget(id);
                    localStorage.removeItem(key);
                  }
                }
                return JSON.stringify(report);
                """, arguments: ["id": roomID], in: nil, contentWorld: .page)
            report = result as? String ?? "{}"
        } catch { report = "{\"stage\":\"bridge\"}" }
        try? report.write(to: URL.cachesDirectory.appendingPathComponent("ip13.json"), atomically: true, encoding: .utf8)
    }
}
#endif
