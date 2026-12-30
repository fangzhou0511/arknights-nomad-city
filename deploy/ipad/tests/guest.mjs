// Requires the current iPad web build. Never opens a LAN listener or uses the desktop database.
import { execFile } from "node:child_process";
import { once } from "node:events";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { promisify } from "node:util";
import { createGameServer } from "../../../apps/server/src/server.ts";
import { platformBuild } from "../../../apps/server/src/platform-build.ts";

const device = process.env.IPAD_SIMULATOR ?? "iPad Air 11-inch (M4)";
const data = resolve(".data/ipad");
const output = resolve(data, "reports/IP13");
const bundle = "app.nomadcity.ipad.preview.guest";
const run = promisify(execFile);
const sim = (...args) => run("xcrun", ["simctl", ...args]);
const base = "http://127.0.0.1:3011";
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
    resolve(data, "GuestData"),
    "PRODUCT_BUNDLE_IDENTIFIER=" + bundle,
    "build",
  ],
  { maxBuffer: 32_000_000 },
);
assert.ok(compiled.stdout.includes("BUILD SUCCEEDED"));
await sim(
  "install",
  device,
  resolve(data, "GuestData/Build/Products/Debug-iphonesimulator/NomadPad.app"),
);
const cache = resolve(
  (await sim("get_app_container", device, bundle, "data")).stdout.trim(),
  "Library/Caches/ip13.json",
);
await rm(cache, { force: true });
const platform = platformBuild(resolve(data, "www"));
assert.ok(platform.resources);
const profile = structuredClone(platform);
const server = createGameServer({ database: ":memory:", platform: profile });
let profiles = 0,
  joins = 0,
  connections = 0;
server.http.prependListener("request", (req) => {
  if (req.url.endsWith("/join")) joins++;
  if (!req.url.startsWith("/api/platform/rooms/")) return;
  // Only the first three probes advertise deliberately incompatible builds.
  Object.assign(profile, structuredClone(platform));
  switch (++profiles) {
    case 1:
      profile.version = "0.40.0";
      break;
    case 2:
      profile.rules.digest = "0".repeat(64);
      break;
    case 3:
      profile.resources = null;
      break;
  }
});
server.wsServer.on("connection", () => connections++);
let host,
  hostError = false,
  hostMoves = 0;
try {
  server.http.listen(3011, "127.0.0.1");
  await once(server.http, "listening");
  const response = await fetch(base + "/api/rooms", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "电脑房主", isPublic: false }),
  });
  assert.equal(response.status, 201);
  const { room, token } = await response.json();
  host = new WebSocket("ws://127.0.0.1:3011/ws");
  const send = (msg) => host.send(JSON.stringify(msg));
  host.onopen = () =>
    send({ type: "hello", roomId: room.id, token, installed: [] });
  let waiting = false,
    view,
    last = -1;
  host.onmessage = (event) => {
    const msg = JSON.parse(event.data);
    if (msg.type === "error") {
      if (msg.message.startsWith("房间状态已更新")) waiting = false;
      else hostError = true;
    }
    if (msg.type === "state") view = msg.room;
    if (msg.type === "ack") waiting = false;
    if (!view || waiting || last === view.revision) return;
    last = view.revision;
    const request = (type, fields = {}) => {
      waiting = true;
      send({
        type,
        ...fields,
        revision: view.revision,
        requestId: crypto.randomUUID(),
      });
    };
    if (!view.game) {
      if (
        view.seats.length === 2 &&
        view.seats.find((s) => s.id !== view.me).ready
      ) {
        if (!view.seats.find((s) => s.id === view.me).ready)
          return request("ready", { ready: true });
        request("start");
      }
      return;
    }
    if (view.game.phase === "finished") return;
    const actions = view.game.actions.filter((a) => a.command.type !== "undo");
    const next = actions.find((a) => a.command.type === "end") || actions[0];
    if (next) {
      hostMoves++;
      request("command", {
        command: next.command,
        choiceToken: view.game.parallel?.choiceToken,
      });
    }
  };
  await sim(
    "launch",
    "--terminate-running-process",
    device,
    bundle,
    "--ip13-guest",
    room.id,
  );
  let guest;
  for (let i = 0; i < 180 && !hostError; i++) {
    await wait(500);
    try {
      guest = JSON.parse(await readFile(cache, "utf8"));
      break;
    } catch (e) {
      if (e.code !== "ENOENT") throw e;
    }
  }
  const result = {
    guest,
    hostMoves,
    joins,
    connections,
    profiles,
    hostError,
    phase: view?.game?.phase,
  };
  await writeFile(
    resolve(output, "guest.json"),
    JSON.stringify(result, null, 2) + "\n",
  );
  console.log(result);
  assert.equal(guest?.stage, "finished");
  assert.equal(guest.rounds, 8);
  assert.equal(guest.mismatches, 3);
  assert.equal(guest.reconnected, true);
  assert.equal(joins, 1);
  assert.equal(connections, 3);
  assert.ok(!hostError && hostMoves > 0 && guest.moves > 0);
  assert.equal(result.phase, "finished");
} finally {
  host?.close();
  await server.close();
  await sim("terminate", device, bundle).catch(() => {});
}
