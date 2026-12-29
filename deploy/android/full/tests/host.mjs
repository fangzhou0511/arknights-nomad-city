// Run after node deploy/android/full/build-web.mjs. A fresh context serves only APK files.
// No listener, device, user profile or network connection is needed.
import { play } from "./page-tools.mjs";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { chromium } from "@playwright/test";
import { EXAMPLES } from "../../../../packages/rules/src/mods/examples.ts";
import {
  PACK_FORMAT,
  packHash,
} from "../../../../packages/rules/src/mods/pack.ts";

const origin = "https://appassets.androidplatform.net";
const www = fileURLToPath(
  new URL("../../../../.data/android/full-www/", import.meta.url),
);
const demo = {
  format: PACK_FORMAT,
  name: "本机检查",
  cards: [EXAMPLES["role-221"]],
  images: {},
};
const hash = packHash(demo);
const modId = "mod-" + hash + "-" + demo.cards[0].id;
const errors = [];
const blocked = [];
const browser = await chromium.launch({
  channel: process.env.BROWSER_CHANNEL || undefined,
});
const context = await browser.newContext({
  viewport: { width: 915, height: 412 },
  hasTouch: true,
  reducedMotion: "reduce",
  serviceWorkers: "block",
});
const page = await context.newPage();
// A WebView 101 Request exposes text() but has no body getter.
await page.addInitScript(() => {
  delete Request.prototype.body;
  window.answers = {};
  window.nomadWire = {
    send(what, id, a, b) {
      if (what === "answer")
        window.answers[id] = { status: Number(a), body: JSON.parse(b) };
      if (what === "host") window.testPort = Number(a);
    },
  };
  const save = (name, base64) => {
    window.exported = { name, base64 };
    return "";
  };
  window.nomadShell = {
    cutout: () => "0,0,0,0",
    keepEdges() {},
    saveFile: save,
    shareFile: save,
    device: () => "{}",
  };
});
page.setDefaultTimeout(12000);
const scripts = new Set();
let denyStorage = false;
page.on("pageerror", (e) => errors.push(e.message));
page.on("console", (msg) => {
  if (
    msg.type() === "error" ||
    /bot-worker-failed|room-command-failed/.test(msg.text())
  )
    errors.push(msg.text().slice(0, 160));
});
page.on("worker", (w) => scripts.add(new URL(w.url()).pathname));
const csp = readFileSync(
  new URL(
    "../native/java/cn/nomadcity/v71preview/MainActivity.java",
    import.meta.url,
  ),
  "utf8",
)
  .split("String CSP =")[1]
  .split("private static boolean local")[0]
  .match(/"[^"]*"/g)
  .map(JSON.parse)
  .join("");
await context.route("**/*", async (route) => {
  const { origin: host, pathname } = new URL(route.request().url());
  const relative =
    pathname === "/" || /^\/room\/[A-Z0-9]{6}$/.test(pathname)
      ? "index.html"
      : decodeURIComponent(pathname.slice(1));
  const path = resolve(www, relative);
  if (host !== origin || !path.startsWith(www) || !existsSync(path)) {
    blocked.push(pathname);
    return route.abort();
  }
  // Simulate a device denying storage only on the last isolated reload.
  if (denyStorage && pathname === "/local/server.js") {
    return route.fulfill({
      contentType: "text/javascript",
      headers: { "Content-Security-Policy": csp },
      body:
        'indexedDB.open=()=>{throw new DOMException("Storage denied","SecurityError")};\n' +
        readFileSync(path, "utf8"),
    });
  }
  return route.fulfill({
    path,
    headers: { "Content-Security-Policy": csp, "Cache-Control": "no-store" },
  });
});
const api = async (url, body) =>
  page.evaluate(
    async ([url, body]) => {
      const r = await fetch(
        url,
        body === undefined
          ? {}
          : {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(body),
            },
      );
      return [r.status, await r.json()];
    },
    [url, body],
  );
try {
  await page.goto(origin);
  await page.locator(".dusk-workshop").waitFor();
  assert.equal(await page.evaluate(() => "body" in Request.prototype), false);
  assert.equal((await api("/api/health"))[1].status, "ok");
  assert.equal((await api("/api/rooms", { name: "" }))[0], 400);

  assert.equal((await api("/api/packs/check", { hashes: ["bad"] }))[0], 400);
  assert.equal((await api("/api/packs", { name: "bad" }))[0], 400);
  assert.equal(
    (
      await api("/api/rooms", {
        name: "测试",
        fanCards: [modId],
      })
    )[0],
    400,
  );
  assert.deepEqual(await api("/api/packs", demo), [201, { hash }]);
  assert.deepEqual(await api("/api/packs/check", { hashes: [hash] }), [
    200,
    { missing: [] },
  ]);
  const [created, { room }] = await api("/api/rooms", {
    name: "房主",
    fanCards: ["role-191", modId],
  });
  assert.equal(created, 201);
  assert.deepEqual(room.fanCards.sort(), [modId, "role-191"]);
  const join = "/api/rooms/" + room.id + "/join";
  const [rejected, missing] = await api(join, { name: "访客", installed: [] });
  assert.equal(rejected, 400);
  assert.match(missing.error, /模组工坊/);
  const [, accepted] = await api(join, {
    name: "访客",
    installed: ["role-191"],
  });
  assert.equal(accepted.room.seats.length, 2);
  console.log(
    "PASS local HTTP without Request.body, invalid nickname and pack rejected",
  );
  console.log(
    "PASS valid custom pack, upstream MOD inventory enforced, installed seat accepted",
  );

  assert.equal(await page.evaluate(() => typeof window.nomadBack), "function");
  const game = await page.evaluate(play, {
    bots: 1,
    difficulty: "normal",
    until: "g=>g.actions?.length",
    limit: 30000,
  });
  assert.equal(game.why, "hit");
  assert.deepEqual(game.errors, []);
  const id = game.id;
  const wire = await page.evaluate(async (id) => {
    const t = window.nomadTable;
    const parsed = t.readAddress(
      "nomadcitypreview://join?at=192.168.1.7:3000&room=" + id,
    );
    const bare = t.readAddress("192.168.1.8");
    t.open(id);
    window.nomadHeard("ask", 81, "GET 127.0.0.1 /api/health", "", "");
    window.nomadHeard("ask", 82, "GET 127.0.0.1 /api/table", "", "");
    window.nomadHeard("ask", 83, "GET 127.0.0.1 /api/rooms/NOPE00", "", "");
    for (let i = 0; i < 60 && !window.answers[82]; i++)
      await new Promise((r) => setTimeout(r, 50));
    t.close();
    const a = window.answers;
    return {
      parsed,
      bare,
      port: window.testPort,
      health: a[81],
      room: a[82]?.body.room,
      compatible: a[82]?.body.rules === window.nomadRecord.build.rules,
      other: a[83]?.status,
    };
  }, id);
  assert.equal(wire.port, 18105);
  assert.equal(wire.health.body.status, "ok");
  assert.equal(wire.room, id);
  assert.ok(wire.compatible);
  assert.equal(wire.other, 404);
  assert.equal(wire.parsed.base, "http://192.168.1.7:3000");
  assert.equal(wire.bare.base, "http://192.168.1.8:18105");
  console.log(
    "PASS local bot, preview links, room boundary, health and LAN card via simulated Java wire",
  );
  await page.goto(origin);
  await page.locator(".dusk-workshop").waitFor();
  assert.deepEqual(await api("/api/packs/check", { hashes: [hash] }), [
    200,
    { missing: [] },
  ]);
  assert.equal((await api("/api/packs/" + hash))[1].name, demo.name);
  assert.equal(
    (await api("/api/games", { seats: [{ id, token: "incorrect" }] }))[1].games
      .length,
    0,
  );
  const connect = async () =>
    page.evaluate(async (id) => {
      const token = localStorage.getItem("nomad:seat:" + id);
      if (!token) throw Error("No offline seat");
      const ws = new WebSocket("wss://" + location.host + "/ws");
      let room;
      const replies = new Map();
      ws.onopen = () =>
        ws.send(JSON.stringify({ type: "hello", roomId: id, token }));
      ws.onmessage = (e) => {
        const m = JSON.parse(e.data);
        if (m.type === "state") room = m.room;
        if (m.requestId) replies.set(m.requestId, m);
      };
      async function until(fn) {
        const end = Date.now() + 18000;
        while (!fn()) {
          if (Date.now() > end) throw Error("No reply from local worker");
          await new Promise((done) => setTimeout(done, 35));
        }
      }
      await until(() => room?.game);
      window.sessionCheck = {
        current: () => room,
        async interruptedSave() {
          const requestId = crypto.randomUUID();
          ws.send(
            JSON.stringify({
              type: "save-game",
              requestId,
              revision: room.revision,
            }),
          );
          await until(
            () =>
              ws.readyState === WebSocket.CLOSED ||
              replies.get(requestId)?.type === "ack",
          );
          return {
            response: replies.get(requestId)?.type,
            saves: room.saves.length,
            closed: ws.readyState === WebSocket.CLOSED,
          };
        },
        async stale() {
          const requestId = crypto.randomUUID();
          ws.send(
            JSON.stringify({
              type: "command",
              requestId,
              revision: -1,
              command: {},
            }),
          );
          await until(() => replies.has(requestId));
          return replies.get(requestId);
        },
        async command(type, params = {}, requestId = crypto.randomUUID()) {
          const revision = room.revision;
          replies.delete(requestId);
          ws.send(JSON.stringify({ type, requestId, revision, ...params }));
          await until(() => replies.has(requestId));
          const result = replies.get(requestId);
          if (result.type !== "ack") throw Error(result.message);
          await until(() => room.revision >= result.revision);
          return result.revision;
        },
        until,
      };
      return { revision: room.revision, saves: room.saves?.length ?? 0 };
    }, id);
  const restored = await connect();
  assert.ok(restored.revision >= 3);
  const stale = await page.evaluate(() => window.sessionCheck.stale());
  assert.equal(stale.type, "error");
  assert.match(stale.message, /房间状态已更新/);
  const revision = await page.evaluate(async () => {
    const { current, command, until } = window.sessionCheck;
    // The first seat is random. Drive the human side until a non-human
    // command has actually advanced the server revision too.
    const start = current().revision;
    let sent = 0;
    for (let i = 0; i < 25; i++) {
      await until(
        () =>
          current().game.actions.length || current().revision > start + sent,
      );
      if (sent > 0 && current().revision > start + sent) break;
      if (!current().game.actions.length)
        await until(() => current().game.actions.length);
      await command("command", { command: current().game.actions[0].command });
      sent++;
    }
    const r = current().revision;
    if (!sent || r <= start + sent) throw Error("Bot did not advance the game");
    await command("save-game", {}, "android-snapshot");
    return r;
  });
  assert.ok(revision > restored.revision);
  assert.ok(scripts.has("/local/bot.js"));
  console.log(
    "PASS cold start, seat credential, stored pack, legal move, bot worker and manual save",
  );
  await page.reload();
  const resumed = await connect();
  assert.equal(resumed.saves, 1);
  assert.ok(resumed.revision >= revision);
  const savedRevision = await page.evaluate(() =>
    window.sessionCheck.command("save-game", {}, "android-snapshot"),
  );
  assert.ok(savedRevision <= resumed.revision);
  assert.equal(
    await page.evaluate(() => window.sessionCheck.current().saves.length),
    1,
  );
  await page.evaluate(async () => {
    const { current, command } = window.sessionCheck;
    await command("load-save", { saveId: current().saves[0].id });
  });
  // Fail a request *after* IndexedDB has already accepted part of the batch.
  // The local service must abort the whole transaction and never acknowledge it.
  const worker = page
    .workers()
    .find((w) => w.url().endsWith("/local/server.js"));
  await worker.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args) {
      const request = put.apply(this, args);
      if (this.name === "saves")
        throw new DOMException("Storage full", "QuotaExceededError");
      return request;
    };
  });
  const interrupted = await page.evaluate(() =>
    window.sessionCheck.interruptedSave(),
  );
  assert.notEqual(interrupted.response, "ack");
  assert.equal(interrupted.closed, true);
  assert.equal(interrupted.saves, 1);
  const fatal = page.getByRole("alertdialog").filter({ hasText: "写入失败" });
  await fatal.waitFor();
  await page.keyboard.press("Escape");
  assert.ok(await fatal.isVisible());
  await assert.rejects(api("/api/health"));
  await fatal.getByRole("button", { name: "重新加载" }).tap();
  await page.locator(".dusk-workshop").waitFor();
  assert.equal((await connect()).saves, 1);
  console.log(
    "PASS failed write gets no ACK, halts service, rolls back, reload preserves old save",
  );
  await page.reload();

  await page.locator(".dusk-workshop").waitFor();
  const copy = await page.evaluate(async (id) => {
    const recorder = window.nomadRecord;
    await recorder.save(id, "", "save", false);
    const file = new Blob([
      Uint8Array.from(atob(window.exported.base64), (c) => c.charCodeAt(0)),
    ]);
    const before = await recorder.inspect67(file);
    const portable = await recorder.portable68(id);
    const saved = await recorder.load(file, "copy");
    const after = await recorder.portable68(saved.id);
    const token = localStorage.getItem("nomad:seat:" + saved.id);
    const fresh = token && token !== localStorage.getItem("nomad:seat:" + id);
    await window.nomadDeleteSave(saved.id, after.saves[0].id);
    const cleared = await recorder.portable68(saved.id);
    await window.nomadDeleteSave(saved.id);
    await recorder.bundle68(
      [{ name: "本机", kind: "game", group: 0, body: portable }],
      false,
    );
    const bundle = await recorder.inspect67(
      new Blob([
        Uint8Array.from(atob(window.exported.base64), (c) => c.charCodeAt(0)),
      ]),
    );
    return {
      had: before.had,
      slots: after.saves.length,
      cleared: cleared.saves.length,
      scrubbed: !portable.room.seats.some((seat) => seat.tokenHash),
      fresh,
      items: bundle.bundle.length,
    };
  }, id);
  assert.deepEqual(copy, {
    had: true,
    slots: 1,
    cleared: 0,
    scrubbed: true,
    fresh: true,
    items: 1,
  });
  await page.goto(origin + "/room/" + id);
  await page.locator(".game-layout").waitFor();
  assert.deepEqual(blocked, []);
  assert.deepEqual(errors, []);
  console.log(
    "PASS cold start and room, gzip export, copy with fresh seat, delete, transfer via simulated file bridge",
  );
  // Async IDB abort after a successful put must fail the originating HTTP
  // request and stop sharing, as well as leaving the previously saved room.
  await page.goto(origin);
  await page.locator(".dusk-workshop").waitFor();
  await api("/api/health");
  const countRooms = () =>
    page.evaluate(async () => {
      const db = await new Promise((ok, no) => {
        const req = indexedDB.open("nomad-city");
        req.onsuccess = () => ok(req.result);
        req.onerror = () => no(req.error);
      });
      try {
        return await new Promise((ok, no) => {
          const req = db.transaction("rooms").objectStore("rooms").count();
          req.onsuccess = () => ok(req.result);
          req.onerror = () => no(req.error);
        });
      } finally {
        db.close();
      }
    });
  const before = await countRooms();
  await page.evaluate((id) => window.nomadTable.open(id), id);
  await page
    .workers()
    .find((w) => w.url().endsWith("/local/server.js"))
    .evaluate(() => {
      const put = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function (...args) {
        const request = put.apply(this, args);
        if (this.name === "rooms")
          request.onsuccess = () => this.transaction.abort();
        return request;
      };
    });
  await assert.rejects(api("/api/rooms", { name: "失败的临时房间" }));
  await fatal.waitFor();
  assert.equal(await page.evaluate(() => window.nomadTable.get().room), null);
  await fatal.getByRole("button", { name: "重新加载" }).tap();
  await page.locator(".dusk-workshop").waitFor();
  assert.equal(await countRooms(), before);
  assert.equal((await connect()).saves, 1);
  console.log(
    "PASS aborted transaction rejected, no new room persisted, sharing stopped, old save intact",
  );
  denyStorage = true;
  await page.goto(origin);

  const warning = page
    .locator(".local-notice")
    .filter({ hasText: "无法打开本地游戏服务" });
  await warning.waitFor();
  await warning.tap();
  await warning.waitFor({ state: "detached" });
  assert.deepEqual(blocked, []);
  assert.deepEqual(errors, []);
  console.log(
    "PASS unavailable storage reported, no external requests or page errors",
  );
} catch (error) {
  console.error(
    "Worker scripts",
    [...scripts],
    "Blocked",
    blocked.slice(0, 10),
    "Page errors",
    errors.slice(0, 6),
  );
  console.error(
    "Current view",
    await page
      .evaluate(() => document.body.innerText.slice(-300))
      .catch(() => "unavailable"),
  );
  throw error;
} finally {
  await browser.close();
}
