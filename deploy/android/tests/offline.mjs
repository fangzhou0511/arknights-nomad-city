// Run after node deploy/android/build-web.mjs. A fresh context serves only APK files.
// No listener, device, user profile or network connection is needed.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { chromium } from "@playwright/test";
import { EXAMPLES } from "../../../packages/rules/src/mods/examples.ts";
import {
  PACK_FORMAT,
  packHash,
} from "../../../packages/rules/src/mods/pack.ts";

const origin = "https://appassets.androidplatform.net";
const www = fileURLToPath(
  new URL("../../../.data/android/www/", import.meta.url),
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
  new URL("../native/src/LocalAssets.java", import.meta.url),
  "utf8",
)
  .split("String CSP =")[1]
  .split("static String path")[0]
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
  if (denyStorage && pathname === "/offline/server.js") {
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
async function lobby() {
  await page.locator(".departure-stage:not(.is-arriving)").waitFor();
  await page.locator(".entry-bootstrap").waitFor({ state: "detached" });
  if (
    (await page.locator(".departure-stage").getAttribute("data-scene")) ===
    "hero"
  )
    await page.getByRole("button", { name: "开始拓荒", exact: true }).tap();
  await page.locator(".home-lobby:not([inert])").waitFor();
}

try {
  await page.goto(origin);
  await page.locator(".departure-stage").waitFor();
  assert.equal(await page.evaluate(() => "body" in Request.prototype), false);
  assert.equal((await api("/api/health"))[1].status, "ok");
  assert.equal((await api("/api/rooms", { name: "" }))[0], 400);
  assert.equal((await api("/api/feedback", {}))[0], 503);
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
    "PASS local HTTP without Request.body, invalid nickname and pack rejected, offline feedback",
  );
  console.log(
    "PASS valid custom pack, upstream MOD inventory enforced, installed seat accepted",
  );
  await lobby();
  await page.locator("#nickname").fill("离线拓荒");
  assert.equal(
    await page
      .locator(
        ".permit-discovery:visible,.permit-join:visible,.recruitment-visibility:visible",
      )
      .count(),
    0,
  );
  await page.locator(".permit-submit").tap();
  const arrange = page.locator(".room-toolbar [data-offline-invite]");
  const close = () =>
    page.locator('dialog[open] [aria-label="关闭弹窗"]').first().tap();
  await arrange.waitFor();
  assert.match(await arrange.innerText(), /安排人机/);
  assert.match(
    await page.locator(".room-recruitment-heading").innerText(),
    /本机离线/,
  );
  await page.getByRole("button", { name: "人数设置" }).tap();
  await page.locator("dialog[open] .recruitment-count select").waitFor();
  assert.equal(
    await page.locator(".recruitment-visibility:visible").count(),
    0,
  );
  await close();
  await arrange.tap();
  await page.locator(".invitation-add-bot").waitFor();
  await close();
  await page.locator(".assembly-open-seat").first().tap();
  await page.locator(".invitation-add-bot").tap();
  await page.locator(".invitation-bot-seat").waitFor();
  const id = new URL(page.url()).pathname.split("/")[2];
  assert.match(id, /^[A-Z0-9]{6}$/);
  await close();
  await page.locator(".assembly-actions .secondary-button").tap();
  await page.locator(".assembly-actions .primary-button").tap();
  await page.locator(".game-layout").waitFor();
  assert.equal(await arrange.isVisible(), false);
  await page.locator(".room-back").tap();
  await arrange.waitFor();
  assert.match(await arrange.innerText(), /查看席位/);
  await arrange.tap();
  await page.getByText(/席位已锁定。关闭后/).waitFor();
  assert.equal(await page.locator(".invite-url:visible").count(), 0);
  await close();
  await page.locator(".assembly-actions .primary-button").tap();
  await page.locator(".game-layout").waitFor();
  assert.equal(await arrange.isVisible(), false);
  console.log(
    "PASS room setup, table controls, locked seat view and return without online invitations",
  );
  console.log("PASS touch: create room, assign bot, ready and start");
  await page.goto(origin);
  await page.locator(".departure-stage").waitFor();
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
  assert.ok(scripts.has("/offline/bot.js"));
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
    .find((w) => w.url().endsWith("/offline/server.js"));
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
  await page.locator(".departure-stage").waitFor();
  assert.equal((await connect()).saves, 1);
  console.log(
    "PASS failed write gets no ACK, halts service, rolls back, reload preserves old save",
  );
  await page.reload();
  await lobby();
  await page.locator(".my-games li button").filter({ hasText: id }).tap();
  await page.locator(".game-layout").waitFor();
  assert.ok(
    scripts.has("/offline/server.js") && scripts.has("/offline/bot.js"),
  );
  assert.equal(await page.locator("#offline-warning").count(), 0);
  assert.deepEqual(blocked, []);
  assert.deepEqual(errors, []);
  console.log(
    "PASS stale command rejected, persisted receipt, no duplicate save, load-save, resume via 我的对局",
  );
  denyStorage = true;
  await page.goto(origin);
  const warning = page
    .getByRole("alert")
    .filter({ hasText: "无法打开本地游戏服务" });
  await warning.waitFor();
  await warning.getByRole("button", { name: "关闭" }).tap();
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
