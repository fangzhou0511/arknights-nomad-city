import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { chromium, expect } from "@playwright/test";
import { origin, isolated } from "./browser.mjs";
import {
  applyCommand,
  createGame,
} from "../../../packages/rules/src/engine.ts";
import { snapshotRow } from "../../../apps/server/src/history.ts";

// Use the ordinary table, plus the public card-back combinations from
// tests/browser/covered-backs.spec.ts. Never import an existing player's data.
const seats = [
  "维多利亚城市计划总监",
  "移动城市勘探小分队",
  "工程师",
  "后勤部",
].map((name, i) => ({ id: "seat" + i, name, ready: true }));
let game = createGame(seats, { seed: 52, first: 0 });
while (game.phase !== "actions") {
  const d = game.decision;
  game = applyCommand(game, d.playerId, {
    type: "choose",
    optionId: d.options[0].id,
  });
}
game.players[1].selected = "w";
game.players[1].coveredFlows = ["o-flow-a"];
game.players[2].revealed = true;
game.players[2].played = [{ role: "liskarm", mode: "tactic" }];
game.players[3].revealed = true;
game.players[3].played = [
  { role: "liskarm", mode: "strategy" },
  { role: "o-flow-a", mode: "tactic" },
];
for (const [i, p] of game.players.entries()) {
  p.wallet.cash = 35 + i;
  p.wallet.score = 14 + i;
}
const at = new Date().toISOString();
const room = {
  id: "COVER4",
  seats,
  hostId: seats[0].id,
  game,
  fanCards: [],
  expansion: false,
  revision: 1,
  createdAt: at,
  updatedAt: at,
};
const record = {
  format: "nomad-record",
  version: 1,
  room,
  rows: [{ seq: 1, ...snapshotRow("start", game) }],
  saves: [],
};
const browser = await chromium.launch({
  channel: process.env.BROWSER_CHANNEL || "chrome",
  headless: true,
  args: ["--mute-audio", "--disable-background-networking"],
});
const lab = await isolated(browser, "Covers", true);
const { page, dir } = lab;
const side = page.locator("[data-ipad-wide] > .game-sidebar");
const rows = side.locator(".player-row");
const shot = (label) =>
  page.screenshot({
    path: dir + "/" + page.viewportSize().width + "-" + label + ".png",
    animations: "disabled",
  });
page.setDefaultTimeout(3800);
async function measure() {
  return side.evaluate((panel) => {
    const box = (e) => {
      const b = e.getBoundingClientRect();
      return [b.x, b.y, b.width, b.height].map(Math.round);
    };
    const elem = (row, sel) => row.querySelector(sel);
    return {
      viewport: [innerWidth, innerHeight],
      height: [panel.clientHeight, panel.scrollHeight],
      width: [panel.clientWidth, panel.scrollWidth],
      rows: [...panel.querySelectorAll(".player-row")].map((row) => {
        const slot = elem(row, ".role-slot");
        const { left, right, top, bottom } = slot.getBoundingClientRect();
        return {
          row: box(row),
          slot: box(slot),
          hit: [left + 3, right - 3].every((x) =>
            [top + 3, bottom - 3].every((y) =>
              slot.contains(document.elementFromPoint(x, y)),
            ),
          ),
          cards: [...slot.querySelectorAll(".played-role, .covered-back")].map(
            box,
          ),
          portrait: box(elem(row, ".entrepreneur-portrait")),
          text: box(elem(row, ".entrepreneur-info > strong")),
          stat: box(elem(row, ".entrepreneur-info > small")),
          stock: box(elem(row, ".player-stock-strip")),
          score: box(elem(row, ".entrepreneur-score")),
        };
      }),
    };
  });
}
try {
  await lab.context.setOffline(true);
  await page.goto(origin);
  await lab.ready();
  await page.evaluate(
    (record) => window.nomadRecord.load(new Blob([JSON.stringify(record)])),
    record,
  );
  await page.goto(origin + "/room/" + room.id);
  await lab.ready();
  await expect(rows.locator(".role-slot")).toHaveCount(4);
  await page.evaluate(() => document.fonts.ready.then(() => true));
  for (const [width, height] of [
    [1376, 968],
    [1194, 785],
    [1024, 768],
  ]) {
    await page.setViewportSize({ width, height });
    await page.evaluate(
      () =>
        new Promise((done) =>
          requestAnimationFrame(() => requestAnimationFrame(() => done(true))),
        ),
    );
    const report = await measure();
    writeFileSync(dir + "/" + width + ".json", JSON.stringify(report, null, 2));
    await shot("seats");
    assert.equal(report.height[0], report.height[1], "侧栏出现纵向滚动");
    assert.equal(report.width[0], report.width[1], "侧栏出现横向滚动");
    assert.deepEqual(
      report.rows.map((r) => r.cards.length),
      [1, 2, 1, 2],
    );
    await expect(side.locator(".ipad-offers button")).toHaveCount(6);
    await expect(side.locator(".ipad-offers button").last()).toBeInViewport({
      ratio: 1,
    });
    for (const r of report.rows) {
      const [x, y, w, h] = r.slot;
      assert.ok(r.hit && w >= 44 && h >= 44, "角色牌四角均可点按");
      assert.ok(
        x + w < r.portrait[0] && r.portrait[0] + r.portrait[2] <= r.text[0],
        "角色区与城市入口重叠",
      );
      assert.ok(r.text[0] + r.text[2] <= r.score[0] + 1, "昵称覆盖分数");
      assert.ok(r.stat[1] + r.stat[3] <= r.stock[1] + 1, "席位状态覆盖资源");
      for (const [cx, cy, cw, ch] of r.cards)
        assert.ok(
          cx >= x - 1 &&
            cy >= y - 1 &&
            cx + cw <= x + w + 1 &&
            cy + ch <= y + h + 1,
          "卡片超出点击区域",
        );
    }
    const second = rows.nth(1);
    await expect(second.locator(".role-slot")).toHaveAttribute(
      "aria-label",
      /1 张罗德岛特派、1 张流形/,
    );
    for (const i of [0, 1, 2, 3]) {
      const row = rows.nth(i),
        slot = row.locator(".role-slot");
      await slot.tap({ position: { x: 3, y: 5 } });
      const pop = page.locator(".role-popover");
      await expect(pop).toBeVisible();
      await expect(pop).toContainText(seats[i].name);
      await expect(page.locator(".city-window")).toHaveCount(0);
      if (i === 1) {
        await expect(pop).toContainText("1 张罗德岛特派、1 张流形");
        await expect(pop).not.toContainText(/W|流形甲/);
        await expect(pop.locator(".role-popover-card")).toHaveCount(0);
        await shot("pair");
      }
      await slot.tap();
      await expect(pop).toBeHidden();
      await row.locator(".entrepreneur-portrait").tap();
      const city = page.locator(".city-window");
      await expect(city).toBeVisible();
      await expect(
        city.locator(".city-owner[aria-pressed=true]"),
      ).toContainText(seats[i].name);
      await expect(pop).toBeHidden();
      await city.getByRole("button", { name: "关闭弹窗" }).tap();
      await expect(city).toBeHidden();
    }
    console.log(
      "PASS",
      width,
      height,
      "四席单牌和双牌、暗牌保密、角色与城市独立点按、右栏无滚动",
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
