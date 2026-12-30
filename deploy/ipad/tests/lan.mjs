// Protocol prototype only. Both devices use the loopback-only Java TableBench
// transport. This does not exercise Swift networking or device permissions.
import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { serve } from "../../android/full/serve.mjs";
import { www } from "./browser.mjs";
process.env.BROWSER_CHANNEL ||= "chrome";
const { browser, phone, look, network, send, step, until, wait, NET } =
  await import("../../android/full/tests/联机台.mjs");
const android = resolve(www, "../../android/full-www");

async function device(web) {
  const server = serve(web);
  await once(server, "listening");
  const home = "http://127.0.0.1:" + server.address().port;
  const it = await phone({ web, home });
  const dispose = async () => {
    if (it.java) await it.kill();
    await it.context.close();
    server.close();
  };
  try {
    await it.context.route("**/*", (route) =>
      new URL(route.request().url()).origin === home
        ? route.continue()
        : route.abort(),
    );
    await it.start();
    if (web === www)
      await it.page
        .locator("html[data-ipad=ready]")
        .waitFor({ timeout: 20000 });
    it.page.setDefaultTimeout(16000);
    it.nearby = false;
    return { ...it, dispose };
  } catch (error) {
    await dispose();
    throw error;
  }
}

async function game(ipadHost) {
  const dir = resolve(www, "../reports", ipadHost ? "IP14" : "IP13");
  mkdirSync(dir, { recursive: true });
  const checks = [];
  function pass(test) {
    checks.push(test);
    console.log(ipadHost ? "IP14" : "IP13", "PASS", test);
  }
  const devices = [];
  try {
    const host = await device(ipadHost ? www : android);
    devices.push(host);
    const app = await device(ipadHost ? android : www);
    devices.push(app);
    const a = host.page,
      b = app.page;
    // The shared Android test bridge exposes the join UI at compact widths.
    for (const page of [a, b])
      await page.getByRole("button", { name: /和朋友玩/ }).tap();
    await a.getByRole("tab", { name: "开房" }).tap();
    await a.locator(".together-name input").fill("测试房主");
    await a.getByRole("button", { name: "开房", exact: true }).tap();
    await a.locator(".qr-code").waitFor();
    const [, port, address] = await until("回环监听", () =>
      host.heard.find(([t]) => t === "hosting"),
    );
    assert.equal(address, "127.0.0.1");
    const line = await network(port);
    await b.locator(".together-name input").fill("测试来宾");
    await b.getByLabel("房主的地址").fill("http://127.0.0.1:" + line.port);
    await b.locator(".together form button[type=submit]").tap();
    await b.locator(".social-window").waitFor();
    assert.ok(
      (await b.locator(".social-window").innerText()).includes("测试房主"),
    );
    await b.getByRole("button", { name: "确认加入", exact: true }).tap();
    await until("两端入座", async () => {
      const [x, y] = await Promise.all([look(a), look(b)]);
      return (
        x?.status === "online" &&
        y?.status === "online" &&
        x.seats.length === 2 &&
        y.seats.length === 2
      );
    });
    pass("address, preview, confirmation and seats");
    await a.evaluate(() => window.nomadBack());
    await (ipadHost ? a : b).setViewportSize({ width: 1194, height: 834 });
    await wait(350);
    for (const page of [a, b]) await send(page, "ready", { ready: true });
    await until("双方准备", async () =>
      (await look(a)).seats.every((s) => s[2]),
    );
    await send(a, "start");
    const assigned = await b.evaluate(NET + ".room.me");
    assert.ok(assigned);
    await until(
      "双方出牌后进入行动",
      async () => {
        const [x, y] = await Promise.all([look(a), look(b)]);
        if (
          x.phase === "actions" &&
          y.phase === "actions" &&
          x.at === y.at &&
          !x.busy &&
          !y.busy
        )
          return true;
        for (const page of [a, b]) await step(page);
        return false;
      },
      45000,
    );
    const before = (await look(a)).at;
    pass("start and play through role selection");
    line.cut();
    await until(
      "房主看到断线",
      async () =>
        (await look(a)).seats.some((s) => s[0] === "测试来宾" && !s[1]),
      15000,
    );
    line.heal();
    await until(
      "恢复房间与席位",
      async () => {
        const [x, y] = await Promise.all([look(a), look(b)]);
        return (
          x.seats.every((s) => s[1]) &&
          y.status === "online" &&
          !y.away &&
          x.at === y.at &&
          x.at === before
        );
      },
      30000,
    );
    assert.equal(await b.evaluate(NET + ".room.me"), assigned);
    pass("cut, reconnect, same guest and revision");
    await until("断线恢复后行动", async () => {
      const [x, y] = await Promise.all([look(a), look(b)]);
      if (x.at > before && x.at === y.at) return true;
      if (x.at === before && y.at === before) await step(x.turn ? a : b);
      return false;
    });
    pass("resumed action acknowledged on both ends");
    // Go through the host's confirmation UI. Calling the wire directly makes
    // the shared host hook assume an unintentional interruption and reopen it.
    await a.evaluate(() => window.dispatchEvent(new Event("share65")));
    await a.getByRole("button", { name: "关房", exact: true }).tap();
    await a.getByRole("button", { name: "确认关房", exact: true }).tap();
    await until("关房", () => host.heard.some(([t]) => t === "unhosted"));
    await until("来宾收到关房", () =>
      app.heard.some(([t, , code]) => t === "lost" && code === "4010"),
    );
    assert.equal(await a.evaluate(() => window.nomadTable.get().room), null);
    pass("host closed; guest notified");
    for (const device of devices) assert.deepEqual(device.errors, []);
  } finally {
    writeFileSync(
      resolve(dir, "loopback.json"),
      JSON.stringify(
        { transport: "TableBench.java on 127.0.0.1", ipadHost, checks },
        null,
        2,
      ),
    );
    for (const device of devices.reverse()) await device.dispose();
  }
}
try {
  for (const host of [false, true]) {
    try {
      await game(host);
    } catch (e) {
      console.error(e.message);
      process.exitCode = 1;
    }
  }
} finally {
  await browser.close();
}
