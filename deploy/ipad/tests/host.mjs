// Debug simulator only. No system permissions, discovery or off-device requests.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { createConnection } from "node:net";
import { resolve } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { promisify } from "node:util";
import { platformBuild } from "../../../apps/server/src/platform-build.ts";
import { checkBuild, checkRoom } from "../../../packages/shared/platform.ts";

const device = process.env.IPAD_SIMULATOR ?? "iPad Air 11-inch (M4)";
const data = resolve(".data/ipad");
const output = resolve(data, "reports/IP14");
const bundle = "app.nomadcity.ipad.preview.host";
const name = "IP14" + crypto.randomUUID().slice(0, 8);
const run = promisify(execFile);
const sim = (...args) => run("xcrun", ["simctl", ...args]);
const base = "http://127.0.0.1:18105";
const platform = platformBuild(resolve(data, "www"));
assert.ok(platform.resources);
await mkdir(output, { recursive: true });
await sim("bootstatus", device, "-b");
const compiled = await run(
  "xcodebuild",
  [
    "-project",
    "deploy/ipad/native/NomadPad.xcodeproj",
    "-scheme",
    "NomadPad",
    "-configuration",
    "Debug",
    "-destination",
    "platform=iOS Simulator,name=" + device,
    "-derivedDataPath",
    resolve(data, "HostData"),
    "PRODUCT_BUNDLE_IDENTIFIER=" + bundle,
    "build",
  ],
  { maxBuffer: 32_000_000 },
).catch((error) => {
  const issues = error.stdout?.split("\n").filter((s) => s.includes("error:"));
  if (issues?.length) throw Error(issues.join("\n"));
  throw error;
});
assert.ok(compiled.stdout.includes("BUILD SUCCEEDED"));
await sim(
  "install",
  device,
  resolve(data, "HostData/Build/Products/Debug-iphonesimulator/NomadPad.app"),
);
const cache = resolve(
  (await sim("get_app_container", device, bundle, "data")).stdout.trim(),
  "Library/Caches/ip14.json",
);
await rm(cache, { force: true });

async function report() {
  try {
    return JSON.parse(await readFile(cache, "utf8"));
  } catch (e) {
    if (e.code !== "ENOENT") throw e;
  }
}
function listening() {
  return new Promise((ok, no) => {
    const socket = createConnection({ host: "127.0.0.1", port: 18105 });
    socket.once("connect", () => {
      socket.destroy();
      ok(true);
    });
    socket.once("error", (e) =>
      e.code === "ECONNREFUSED" ? ok(false) : no(e),
    );
  });
}
const ask = (path, options) =>
  fetch(base + path, {
    signal: AbortSignal.timeout(5000),
    redirect: "error",
    ...options,
  });
async function read(path) {
  const reply = await ask(path);
  assert.equal(reply.status, 200);
  return reply.json();
}
async function waitForHost() {
  for (let i = 0; i < 150; i++) {
    await wait(250);
    const early = await report();
    assert.equal(early, undefined, "host stopped at " + early?.stage);
    try {
      const card = await read("/api/table");
      assert.equal(card.app, "nomad-city");
      assert.equal(card.host, name);
      assert.match(card.room, /^[A-Z0-9]{6}$/);
      assert.equal(card.seats, 1);
      return card.room;
    } catch (e) {
      if (e.cause?.code !== "ECONNREFUSED") throw e;
    }
  }
  assert.fail("simulator host did not open");
}

const result = { guestMoves: 0, stale: 0 };
function play(id, token, previous) {
  return new Promise((ok, no) => {
    const ws = new WebSocket("ws://127.0.0.1:18105/ws");
    const timeout = setTimeout(() => {
      ws.close();
      no(Error("guest timed out"));
    }, 90000);
    const send = (msg) => ws.send(JSON.stringify(msg));
    let view,
      pending,
      last = -1;
    ws.onopen = () => send({ type: "hello", roomId: id, token, installed: [] });
    ws.onerror = () => no(Error("guest socket error"));
    ws.onclose = (event) => {
      clearTimeout(timeout);
      if (!view?.me) return no(Error("no seat received"));
      if (previous) result.closeCode = event.code;
      ok(view.me);
    };
    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data);
        if (msg.type === "error") {
          assert.match(msg.message, /^房间状态已更新/);
          result.stale++;
          pending = null;
        }
        if (msg.type === "ack") {
          assert.equal(msg.requestId, pending?.requestId);
          if (pending.type === "command") result.guestMoves++;
          pending = null;
        }
        if (msg.type === "state") view = msg.room;
        if (!view || pending || last === view.revision) return;
        last = view.revision;
        assert.ok(
          view.me && view.me !== view.hostId && view.seats.length === 2,
        );
        // Disconnect before ready. Reconnect using only the original seat token.
        if (!previous) return ws.close(1000);
        assert.equal(view.me, previous);
        result.reconnected = true;
        const request = (type, fields) => {
          pending = {
            type,
            ...fields,
            revision: last,
            requestId: crypto.randomUUID(),
          };
          send(pending);
        };
        const game = view.game;
        if (!game) {
          if (!view.seats.find((s) => s.id === view.me).ready)
            request("ready", { ready: true });
          return;
        }
        if (game.phase === "finished") {
          result.rounds = game.round;
          return send({ type: "chat", text: "已收到结算" });
        }
        const choices = game.actions.filter((a) => a.command.type !== "undo");
        const next =
          choices.find((a) => a.command.type === "end") || choices[0];
        if (next)
          request("command", {
            command: next.command,
            choiceToken: game.parallel?.choiceToken,
          });
      } catch (error) {
        ws.close();
        no(error);
      }
    };
  });
}

assert.equal(await listening(), false, "loopback port 18105 already in use");
try {
  await sim(
    "launch",
    "--terminate-running-process",
    device,
    bundle,
    "--ip14-host",
    name,
  );
  const id = await waitForHost();
  assert.equal((await read("/api/health")).status, "ok");
  const profile = await read("/api/platform/rooms/" + id);
  checkBuild(platform, profile.build);
  assert.deepEqual(checkRoom(platform, id, profile.room), []);
  result.compatible = true;
  const other = id === "ABC123" ? "XYZ456" : "ABC123";
  result.otherRoomStatus = (await ask("/api/rooms/" + other)).status;
  assert.equal(result.otherRoomStatus, 404);
  const response = await ask("/api/rooms/" + id + "/join", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "回环来宾", installed: [] }),
  });
  assert.ok(response.ok, "join failed " + response.status);
  const { room, token } = await response.json();
  assert.ok(room.id === id && room.seats.length === 2 && token);
  const first = await play(id, token);
  await play(id, token, first);
  for (let i = 0; i < 80 && !result.host; i++) {
    await wait(100);
    result.host = await report();
  }
  result.listenerStopped = !(await listening());
  assert.equal(result.host?.stage, "closed");
  assert.equal(result.host.rounds, 8);
  assert.equal(result.rounds, 8);
  assert.ok(result.host.moves > 0 && result.guestMoves > 0);
  assert.equal(result.reconnected, true);
  assert.equal(result.closeCode, 4010);
  assert.equal(result.listenerStopped, true);
  result.passed = true;
} finally {
  await sim("terminate", device, bundle).catch(() => {});
  result.host ??= await report();
  await writeFile(
    resolve(output, "host.json"),
    JSON.stringify(result, null, 2) + "\n",
  );
  console.log(result);
}
