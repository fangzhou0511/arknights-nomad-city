import assert from "node:assert/strict";
import { launch, isolated, origin } from "./browser.mjs";

const browser = await launch();
const lab = await isolated(browser, "IP09");
try {
  const { page, context } = lab;
  await page.goto(origin);
  await lab.ready();
  const id = await page.evaluate(async () => {
    const r = await fetch("/api/rooms", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "测试窗口" }),
    });
    const { room, token } = await r.json();
    localStorage.setItem("nomad:seat:" + room.id, token);
    return room.id;
  });
  const other = await context.newPage();
  await other.goto(origin + "/room/" + id);
  await other.getByText(/另一窗口正在使用/).waitFor({ timeout: 5000 });
  assert.equal(other.workers().length, 0);
  assert.equal(await other.evaluate(() => !!window.nomadRecord), false);
  console.log("PASS second window cannot start service or storage writer");
  await page.close();
  await other.getByRole("button", { name: "重新加载" }).tap();
  await other.locator("html[data-ipad=ready]").waitFor({ state: "attached" });
  assert.equal(
    await other.evaluate(
      async (id) => (await fetch("/api/rooms/" + id)).ok,
      id,
    ),
    true,
  );
  console.log("PASS lock transferred after close, original room readable");
  assert.deepEqual(lab.errors, []);
} finally {
  await lab.close();
  await browser.close();
}
