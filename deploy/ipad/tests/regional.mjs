import assert from "node:assert/strict";
import { expect } from "@playwright/test";
import {
  createGame,
  applyCommand,
} from "../../../packages/rules/src/engine.ts";
import { snapshotRow } from "../../../apps/server/src/history.ts";
import { isolated, launch, origin } from "./browser.mjs";
import { snapshot } from "./save-tools.mjs";
const seats = ["拓荒者", "人机企业家 1", "人机企业家 2", "人机企业家 3"].map(
  (name, i) => ({ id: "player" + i, name, ready: true, bot: i > 0 }),
);
let game = createGame(seats, { seed: 52, first: 0 });
while (game.phase !== "actions") {
  const { playerId, options } = game.decision;
  game = applyCommand(game, playerId, {
    type: "choose",
    optionId: options[0].id,
  });
}
const me = seats[0].id;
const at = new Date().toISOString(),
  id = "RAIL04";
const record = {
  format: "nomad-record",
  version: 1,
  saves: [],
  room: {
    id,
    seats,
    hostId: me,
    revision: 1,
    game,
    expansion: false,
    createdAt: at,
    updatedAt: at,
  },
  rows: [{ seq: 1, ...snapshotRow("start", game) }],
};
const browser = await launch(),
  lab = await isolated(browser, "Five/regional", true);
const { page, dir } = lab;
const shot = (name) =>
  page.screenshot({ path: dir + "/" + name + ".png", animations: "disabled" });
page.setDefaultTimeout(20000);
try {
  await lab.context.setOffline(true);
  await page.goto(origin);
  await lab.ready();
  await page.evaluate(
    (record) => window.nomadRecord.load(new Blob([JSON.stringify(record)])),
    record,
  );
  const before = await snapshot(page, id);
  await page.goto(origin + "/room/" + id);
  await lab.ready();
  const toggle = page.locator(".region-influence-toggle"),
    dock = page.locator(".ipad-region-dock"),
    panel = dock.locator(".region-influence"),
    summary = panel.locator(".ipad-region-detail"),
    board = page.locator(".board-surface svg[data-ipad-map]"),
    side = page.locator(".game-sidebar");
  for (const [width, height] of [
    [1376, 980],
    [1194, 785],
    [1024, 730],
  ]) {
    await page.setViewportSize({ width, height });
    await expect(board).toBeVisible();
    await expect(toggle).toBeVisible();
    await page.evaluate(() => document.fonts.ready.then(() => true));
    const original = await board.boundingBox();
    await toggle.tap();
    await expect(panel).toBeVisible();
    await expect(panel.locator(".ipad-region-totals")).toContainText(
      "人机企业家 3",
    );
    const cells = panel.locator(".ipad-region-cell");
    await expect(cells).toHaveCount(32);
    const rect = await dock.boundingBox();
    assert(rect.x >= original.x + original.width - 1, "表格遮住地图");
    const check = await cells.evaluateAll((buttons) =>
      buttons.map((button) => {
        const r = button.getBoundingClientRect();
        return (
          r.width >= 43 &&
          r.height >= 44 &&
          button.contains(
            document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2),
          )
        );
      }),
    );
    assert(check.every(Boolean), "数值未完整可点");
    await shot("standings-" + width);
    const city = panel
      .locator('td[data-player="player0"] button[aria-label*="城市 2"]')
      .first();
    const row = city.locator("xpath=ancestor::tr");
    const region = await row.getAttribute("data-region");
    const cityId = (await city.getAttribute("aria-label")).match(
      /城市 2（([^）]+)）/,
    )[1];
    await city.tap();
    await expect(board).toHaveAttribute("data-region-focus", region);
    await expect(summary).toContainText(cityId);
    await expect(summary).toContainText("拓荒者");
    await expect(summary).toContainText("合计");
    await expect(page.locator(".region-tip")).toHaveCount(0);
    await expect(
      board.locator(".city-position.region-focus-piece"),
    ).toHaveCount(1);
    assert.deepEqual(await board.boundingBox(), original);
    await shot("pinned-" + width);
    await row.locator('td[data-player="player1"] button').tap();
    await expect(summary).toContainText("人机企业家 1");
    await expect(city).toHaveAttribute("aria-pressed", "false");
    await row.locator('td[data-player="player1"] button').tap();
    await expect(board).not.toHaveAttribute("data-region-focus", region);
    await row.locator(".region-chip").tap();
    await expect(board).toHaveAttribute("data-region-focus", region);
    await page.keyboard.press("Escape");
    await expect(board).not.toHaveAttribute("data-region-focus", region);
    await city.tap();
    await panel.getByRole("button", { name: "关闭区域影响力" }).tap();
    await expect(panel).toHaveCount(0);
    await expect(side).toBeVisible();
    await expect(board.locator(".region-focus-frame")).toHaveCount(0);
    assert.deepEqual(await snapshot(page, id), before);
    console.log(
      "PASS",
      width,
      "32 targets, city +2, switch player, release, map unchanged, save unchanged",
    );
  }
  await toggle.tap();
  await page.setViewportSize({ width: 834, height: 1194 });
  await expect(dock).toHaveCount(0);
  await expect(page.locator(".ipad-region-cell")).toHaveCount(0);
  await page.setViewportSize({ width: 1376, height: 980 });
  await expect(toggle).toBeVisible();
  assert.deepEqual(await snapshot(page, id), before);
  assert.deepEqual(lab.errors, []);
  assert.deepEqual(lab.blocked, []);
  console.log("PASS portrait fallback and return");
} catch (e) {
  await shot("debug");
  throw e;
} finally {
  await lab.close();
  await browser.close();
}
