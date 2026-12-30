import assert from "node:assert/strict";
import { isolated, launch, origin } from "./browser.mjs";
const browser = await launch();
const lab = await isolated(browser, "IP02");
const { page, ready, faults, context, requested } = lab;
try {
  await context.setOffline(true);
  await page.goto(origin);
  await ready();
  await page.reload();
  await ready();
  await page.locator(".dusk-workshop").waitFor();
  assert.equal(await page.evaluate(() => navigator.onLine), false);
  const created = await page.evaluate(async () => {
    const r = await fetch("/api/rooms", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "离线自检", isPublic: false }),
    });
    const { room, token } = await r.json();
    return r.status === 201 && room.seats.length === 1 && !!token;
  });
  assert.ok(created);
  await page.screenshot({ path: lab.dir + "/home.png" });
  console.log("PASS offline reload, UI, room and seat");
  for (const path of [
    "/assets/role-1307.webp",
    "/local/bot.js",
    "/local/server.js",
  ]) {
    assert.ok(requested.filter((p) => p === path).length >= 2, path);
    faults.add(path);
    await page.reload();
    const dialog = page.locator("#ipad-failure");
    await dialog.waitFor();
    assert.ok((await dialog.innerText()).includes(path));
    faults.clear();
    await dialog.getByRole("button").tap();
    await ready();
    console.log("PASS fault and retry", path);
  }
  assert.deepEqual(lab.blocked, []);
  assert.deepEqual(lab.errors, []);
  console.log("PASS no external requests or page errors");
} finally {
  await lab.close();
  await browser.close();
}
