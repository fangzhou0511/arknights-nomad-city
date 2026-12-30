// Actual packaged quick start, including random turn order and a real six-card market.
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { expect } from "@playwright/test";
import { isolated, launch, origin } from "./browser.mjs";

const browser = await launch();
const lab = await isolated(browser, "Four/sidebar/after", true);
const { page, dir } = lab;
const sidebar = page.locator("[data-ipad-wide] > .game-sidebar");
const picture = (name) =>
  page.screenshot({
    path: resolve(dir, name + ".png"),
    animations: "disabled",
  });

// Tapping through Playwright may auto-scroll. Measure every target before interacting.
async function measure() {
  return sidebar.evaluate((rail) => {
    const bounds = rail.getBoundingClientRect();
    const group = (selector) => {
      const elements = [...rail.querySelectorAll(selector)];
      let visible = 0,
        clear = 0;
      const rects = elements.map((e) => {
        const r = e.getBoundingClientRect();
        if (
          r.x >= bounds.left - 1 &&
          r.y >= bounds.top - 1 &&
          r.right <= Math.min(innerWidth, bounds.right) + 1 &&
          r.bottom <= Math.min(bounds.bottom, innerHeight) + 1
        )
          visible++;
        if (
          e.contains(
            document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2),
          )
        )
          clear++;
        return r;
      });
      return {
        count: elements.length,
        visible,
        clear,
        minHeight: Math.floor(Math.min(...rects.map((r) => r.height))),
        minWidth: Math.floor(Math.min(...rects.map((r) => r.width))),
      };
    };
    return {
      width: innerWidth,
      height: innerHeight,
      available: rail.clientHeight,
      required: rail.scrollHeight,
      scrollTop: rail.scrollTop,
      resources: group(".resource-tray .stock-cell"),
      players: group(".player-panel .player-row"),
      holdings: group(".player-row .player-stock"),
      scores: group(".player-row .entrepreneur-score"),
      firstPlayer: group(".player-row .president-badge"),
      overview: group(".table-thumbnail"),
      allOffers: group(".ipad-supply > button"),
      market: group(".ipad-offers button"),
      toolbar: group(".zoom-controls button"),
    };
  });
}
async function openAndClose(target) {
  await target.tap();
  const dialog = page.locator("dialog[open]");
  await dialog.last().waitFor();
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
}
try {
  await lab.context.setOffline(true);
  await page.setViewportSize({ width: 1376, height: 968 });
  await page.goto(origin);
  await lab.ready();
  await page.locator(".dusk-launch").tap();
  const three = page
    .locator(".quick-start")
    .getByRole("button", { name: "3 个" });
  await three.tap();
  await expect(three).toHaveAttribute("aria-pressed", "true");
  await page.locator(".quick-start .primary-button").tap();
  await expect(sidebar.locator(".player-row")).toHaveCount(4);
  await expect(sidebar.locator(".ipad-offers button")).toHaveCount(6);
  await page.evaluate(() => document.fonts.ready.then(() => true));
  for (const [width, height] of [
    [1376, 968],
    [1194, 785],
  ]) {
    await page.setViewportSize({ width, height });
    await expect.poll(async () => (await measure()).players.clear).toBe(4);
    await picture(String(width));
    const report = await measure();
    await writeFile(
      resolve(dir, width + ".json"),
      JSON.stringify(report, null, 2) + "\n",
    );
    assert.equal(report.scrollTop, 0);
    assert.equal(report.available, report.required);
    for (const [key, count] of Object.entries({
      resources: 6,
      players: 4,
      holdings: 20,
      scores: 4,
      firstPlayer: 1,
      overview: 2,
      allOffers: 1,
      market: 6,
      toolbar: 4,
    })) {
      const block = report[key];
      assert.equal(block.count, count, key);
      assert.equal(block.visible, count, key);
      assert.equal(block.clear, count, key);
      if (["holdings", "scores", "firstPlayer"].includes(key)) continue;
      assert.ok(
        block.minWidth >= 44 && block.minHeight >= 44,
        key + " touch size",
      );
    }
    console.log(
      "PASS",
      width,
      height,
      "six resources, four seats, 20 stock values, 6 offers, no scroll",
    );
    await openAndClose(sidebar.locator(".ipad-offers button").last());
    await openAndClose(sidebar.locator(".player-row").last());
    await openAndClose(sidebar.locator(".facility-thumbnail"));
    console.log("PASS final offer, fourth player and supply details", width);
  }
  assert.deepEqual(lab.errors, []);
  assert.deepEqual(lab.blocked, []);
} catch (e) {
  await picture("failure");
  throw e;
} finally {
  await lab.close();
  await browser.close();
}
