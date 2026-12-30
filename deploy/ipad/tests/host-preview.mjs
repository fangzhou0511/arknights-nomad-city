import assert from "node:assert/strict";
import { isolated, launch, origin } from "./browser.mjs";
const browser = await launch();
const lab = await isolated(browser, "IP14/preview", true);
const { page, dir } = lab;
try {
  await page.addInitScript(() => {
    const actions = (window.tableActions = []);
    window.webkit = {
      messageHandlers: {
        nomadGuest: {
          async postMessage() {
            throw Error("unexpected outgoing request");
          },
        },
        nomadHost: {
          async postMessage({ action, a }) {
            actions.push(action);
            if (action === "host")
              queueMicrotask(() =>
                window.nomadHeard("hosting", Number(a), "192.168.1.8", "", ""),
              );
            return true;
          },
        },
      },
    };
  });
  await page.goto(origin);
  await lab.ready();
  const plans = page.getByRole("button", { name: "开局方案", exact: true });
  await plans.waitFor();
  for (const [width, height] of [
    [600, 800],
    [834, 1194],
    [1024, 768],
    [1366, 1024],
    [1194, 834],
  ]) {
    await page.setViewportSize({ width, height });
    await page.screenshot({
      path: dir + "/home-" + width + ".png",
      animations: "disabled",
    });
    assert.equal(
      await page.locator(".dusk-menu button").evaluateAll((buttons) =>
        buttons.every((button) => {
          const { x, y, width, height, bottom } =
            button.getBoundingClientRect();
          return (
            height >= 44 &&
            x >= 0 &&
            bottom <= innerHeight &&
            button.contains(
              document.elementFromPoint(x + width / 2, y + height / 2),
            )
          );
        }),
      ),
      true,
      "home tap targets at " + width,
    );
  }
  await plans.tap();
  await page.getByText("常用开局方案", { exact: true }).waitFor();
  await page.keyboard.press("Escape");
  await page
    .getByText("常用开局方案", { exact: true })
    .waitFor({ state: "hidden" });
  console.log(
    "PASS home actions in five viewports and host plan dialog without starting a listener",
  );
  await page.getByRole("button", { name: "和朋友玩", exact: true }).tap();
  assert.deepEqual(await page.evaluate(() => window.tableActions), []);
  await page.getByRole("tab", { name: "开房" }).tap();
  await page.locator(".together-name input").fill("前台测试");
  await page.getByRole("button", { name: "开房", exact: true }).tap();
  await page.locator(".qr-code").waitFor();
  await page.screenshot({ path: dir + "/host.png" });
  assert.equal(
    await page.evaluate(
      () => window.tableActions.filter((a) => a === "host").length,
    ),
    1,
  );
  await page.evaluate(() =>
    window.dispatchEvent(new Event("nomad-background")),
  );
  await page.getByRole("button", { name: /切入后台已停止/ }).waitFor();
  assert.ok(
    await page.evaluate(
      () =>
        window.tableActions.includes("unhost") && !window.nomadTable.get().room,
    ),
  );
  await page.evaluate(() =>
    localStorage.setItem(
      "nomad:hosting",
      JSON.stringify({ room: location.pathname.split("/")[2], port: 18105 }),
    ),
  );
  await page.reload();
  await lab.ready();
  await page.locator(".room-toolbar").waitFor();
  assert.equal(
    await page.evaluate(
      () =>
        window.tableActions.includes("host") ||
        !!localStorage.getItem("nomad:hosting"),
    ),
    false,
  );
  assert.deepEqual(lab.errors, []);
  assert.deepEqual(lab.blocked, []);
  console.log(
    "PASS foreground-only UI, background stops host, no automatic listener on reload",
  );
} catch (error) {
  await page.screenshot({ path: dir + "/error.png" });
  throw error;
} finally {
  await lab.close();
  await browser.close();
}
