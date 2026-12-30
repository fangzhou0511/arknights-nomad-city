import { expect } from "@playwright/test";
import assert from "node:assert/strict";
import { createGame } from "../../../packages/rules/src/engine.ts";
import {
  FACILITY_BY_ID,
  RESOURCE_NAMES,
} from "../../../packages/rules/src/data.ts";
import { snapshotRow } from "../../../apps/server/src/history.ts";
import { isolated, origin, launch } from "./browser.mjs";
import { snapshot } from "./save-tools.mjs";

const seats = [1, 2, 3, 4].map((n) => ({
  id: "seat" + n,
  name: "测试" + n,
  ready: true,
  bot: n !== 1,
}));
const mode = { expansion: false, expert: false, oripathy: false, fanCards: [] };
const game = createGame(seats, { ...mode, seed: 1, first: 0 });
game.players[0].wallet = {
  rock: 2,
  ore: 4,
  iron: 0,
  prime: 1,
  cash: 12,
  score: 0,
};
const at = new Date().toISOString();
const room = {
  ...mode,
  id: "MARKET",
  seats,
  hostId: seats[0].id,
  game,
  createdAt: at,
  updatedAt: at,
  revision: 1,
};
const record = {
  format: "nomad-record",
  version: 1,
  room,
  saves: [],
  rows: [{ ...snapshotRow("start", game), seq: 1 }],
};
const browser = await launch();
const lab = await isolated(browser, "Polish/facilities", true);
const { page, dir } = lab;
const shot = (name) =>
  page.screenshot({ path: dir + "/" + name + ".png", animations: "disabled" });
page.setDefaultTimeout(4500);
try {
  await lab.context.setOffline(true);
  await page.goto(origin);
  await lab.ready();
  await page.evaluate(
    (record) => window.nomadRecord.load(new Blob([JSON.stringify(record)])),
    record,
  );
  const before = await snapshot(page, room.id);
  await page.goto(origin + "/room/" + room.id);
  await lab.ready();
  const offers = page.locator(".ipad-offers button");
  await expect(offers).toHaveCount(6);
  const panel = page.locator(".ipad-facility");
  const dialog = page.locator("dialog[open]").filter({ has: panel });
  const next = panel.getByRole("button", { name: /下一张/ });
  const prev = panel.getByRole("button", { name: /上一张/ });
  for (const [width, height] of [
    [1376, 980],
    [1194, 785],
    [1024, 768],
  ]) {
    await page.setViewportSize({ width, height });
    await page.evaluate(() => document.fonts.ready.then(() => true));
    await shot(width + "-board");
    await offers.first().tap();
    await panel.waitFor();
    let y;
    for (const [i, id] of game.market.entries()) {
      const c = FACILITY_BY_ID[id.split("@")[0]];
      await expect(dialog.locator(".modal-heading")).toContainText(c.name);
      await expect(offers.nth(i)).toHaveAccessibleName(
        new RegExp(c.name + ".*" + c.cashCost + " 金券，" + c.points + " 分"),
      );
      const costs = [
        ...Object.entries(c.cost).filter(([, v]) => v),
        ["cash", c.cashCost],
      ];
      const rows = panel.locator("tbody tr:has(td)");
      await expect(rows).toHaveCount(costs.length);
      for (const [j, [key, v]] of costs.entries()) {
        const stock = game.players[0].wallet[key];
        await expect(rows.nth(j).locator("th,td")).toHaveText([
          RESOURCE_NAMES[key],
          String(v),
          String(stock),
          stock < v ? "缺 " + (v - stock) : "足够",
        ]);
      }
      if (i < 2) await shot(width + "-offer-" + i);
      const box = await next.boundingBox();
      assert(
        box.height >= 44 &&
          box.x + box.width <= width &&
          box.y + box.height <= height,
      );
      if (y == null) y = box.y;
      assert(Math.abs(box.y - y) <= 1, "navigation shifted by " + (box.y - y));
      await next.tap();
    }
    await expect(panel.locator("nav")).toContainText("1 / 6");
    await prev.tap();
    await expect(panel.locator("nav")).toContainText("6 / 6");
    const zoom = dialog.locator(".card-artwork button").first();
    const art = dialog.locator(".artwork-viewport img").first();
    const normal = await art.boundingBox();
    await zoom.tap();
    await expect(zoom).toHaveAttribute("aria-pressed", "true");
    assert(
      (await art.boundingBox()).height > normal.height,
      "zoom should enlarge card",
    );
    await expect(panel).toBeHidden();
    if (width === 1376) await shot("enlarged");
    await zoom.tap();
    await expect(panel).toBeVisible();
    if (width === 1376) {
      for (const [w, h] of [
        [834, 1194],
        [600, 800],
        [420, 750],
        [1376, 980],
      ]) {
        await page.setViewportSize({ width: w, height: h });
        await expect(panel.locator("nav")).toContainText("6 / 6");
        await shot("rotate-" + w);
        assert(
          await panel.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
          "overflow at " + w,
        );
      }
    }
    await dialog.getByRole("button", { name: "关闭弹窗" }).tap();
    await dialog.waitFor({ state: "hidden" });
    assert.deepEqual(await snapshot(page, room.id), before);
    console.log(
      "PASS",
      width,
      "all 6 supply cards, costs, stock, gaps, navigation, zoom and unchanged game",
    );
  }
  assert.deepEqual(lab.errors, []);
  assert.deepEqual(lab.blocked, []);
} catch (e) {
  await shot("debug");
  throw e;
} finally {
  await lab.close();
  await browser.close();
}
