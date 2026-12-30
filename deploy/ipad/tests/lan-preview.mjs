// Exercise the native guest contract with synthetic replies, without opening a socket.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { launch, isolated, origin } from "./browser.mjs";
const browser = await launch();
const lab = await isolated(browser, "IP13/preview", true);
const { page, dir } = lab;
try {
  await page.addInitScript(() => {
    window.testGuest = { mode: "denied", actions: [], posts: 0 };
    const bridge = {
      async postMessage({ action, id, a }) {
        const lab = window.testGuest;
        lab.actions.push(action);
        if (action !== "fetch" || !Number.isInteger(id))
          throw Error("unexpected packet");
        const [method, url] = a.split(" ");
        if (method !== "GET") lab.posts++;
        const path = new URL(url).pathname;
        if (lab.mode === "denied") throw Error("no network");
        const reply = (value, status = 200) => ({
          status,
          body: JSON.stringify(value),
        });
        if (path === "/api/table") return reply({}, 404);
        const build = structuredClone(window.nomadRecord.build.platform);
        const room = {
          id: "PAD123",
          oripathy: false,
          fanCards: [],
          rulesVersion: build.rules.founders,
        };
        if (path === "/api/platform/rooms/PAD123") {
          if (lab.mode === "version") build.version = "0.40.0";
          if (lab.mode === "rules") build.rules.digest = "0".repeat(64);
          if (lab.mode === "sync") build.stateSync++;
          if (lab.mode === "resources") build.resources = null;
          if (lab.mode === "mods") room.fanCards = [42];
          if (lab.mode === "different") room.fanCards = ["role-191"];
          return reply({ build, room });
        }
        if (path === "/api/rooms/PAD123")
          return reply({
            ...room,
            hostId: "host",
            phase: "lobby",
            seats: [{ id: "host", name: "联机验收房主", connected: true }],
          });
        throw Error("unexpected path");
      },
    };
    window.webkit = { messageHandlers: { nomadGuest: bridge } };
  });
  await page.goto(origin);
  await lab.ready();
  await page.locator(".dusk-workshop").waitFor();
  const open = page.getByRole("button", { name: "和朋友玩", exact: true });
  await open.waitFor({ timeout: 5000 });
  assert.equal(await page.locator(".plan66").isVisible(), false);
  await page.screenshot({
    path: resolve(dir, "home.png"),
    animations: "disabled",
  });
  await open.tap();
  const description = page.getByLabel("连接说明");
  await description.waitFor();
  assert.match(await description.innerText(), /本地网络权限/);
  assert.equal(await page.getByRole("tab", { name: "开房" }).count(), 0);
  assert.equal(await page.locator(".together-scan").isVisible(), false);
  await page.screenshot({
    path: resolve(dir, "manual.png"),
    animations: "disabled",
  });
  await page.locator(".together-name input").fill("测试来宾");
  await page.getByLabel("房主的地址").fill("192.168.1.8:18105");
  await page.getByLabel("房间码", { exact: true }).fill("pad123");
  const submit = page.locator(".together form button[type=submit]");
  for (const [mode, error] of [
    ["denied", /没连上/],
    ["version", /0\.40\.0/],
    ["rules", /规则或同步协议不同/],
    ["resources", /资源缺失/],
    ["mods", /房间资料不完整/],
    ["different", /房间信息无效/],
    ["sync", /规则或同步协议不同/],
  ]) {
    await page.evaluate((mode) => (window.testGuest.mode = mode), mode);
    await submit.tap();
    await page
      .locator(".together-trouble")
      .filter({ hasText: error })
      .waitFor({ timeout: 4500 });
    assert.equal(await page.locator(".social-window").count(), 0);
    assert.equal(
      await page.evaluate(() => window.nomadTable.awayOf("PAD123") || null),
      null,
    );
    console.log("PASS rejected", mode);
  }
  await page.evaluate(() => (window.testGuest.mode = "ok"));
  await page
    .getByLabel("房主的地址")
    .fill("http://192.168.1.8:18105/room/PAD123");
  await submit.tap();
  await page.locator(".social-window").waitFor();
  assert.match(
    await page.locator(".social-window").innerText(),
    /联机验收房主/,
  );
  assert.ok(
    await page
      .getByRole("button", { name: "确认加入", exact: true })
      .isEnabled(),
  );
  await page.screenshot({
    path: resolve(dir, "preview.png"),
    animations: "disabled",
  });
  await page.locator(".social-window .modal-back").tap();
  const state = await page.evaluate(() => window.testGuest);
  assert.equal(state.posts, 0);
  assert.deepEqual([...new Set(state.actions)], ["fetch"]);
  assert.equal(
    await page.evaluate(async () => (await fetch("/api/health")).ok),
    true,
  );
  console.log(
    "PASS manual address and invite preview; local health intact; no join or socket before confirmation",
  );
  assert.deepEqual(lab.blocked, []);
  assert.deepEqual(lab.errors, []);
} catch (error) {
  await page.screenshot({ path: resolve(dir, "failure.png") });
  throw error;
} finally {
  await lab.close();
  await browser.close();
}
