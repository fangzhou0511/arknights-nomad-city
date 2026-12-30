import assert from "node:assert/strict";
import { expect } from "@playwright/test";
import { resolve } from "node:path";
import { rankedScores } from "../../../packages/rules/src/engine.ts";
import { isolated, launch, origin } from "./browser.mjs";
import { record, room, seats, game } from "./four-record.mjs";
import { snapshot } from "./save-tools.mjs";

const browser = await launch();
const lab = await isolated(browser, "Library/after", true);
const { page, dir } = lab;
page.setDefaultTimeout(5000);
const dialog = page.locator("dialog.library-window[open]");
const rows = dialog.locator(".game-library > ul > li");
const first = rows.first();
const scores = first.locator(".library-facts ol > li");
const search = dialog.getByRole("searchbox");
const tabs = dialog.locator(".library-tabs");
const shot = (label) =>
  page.screenshot({
    path: resolve(dir, label + ".png"),
    animations: "disabled",
  });
async function open() {
  await page.locator(".shortcut-library").tap();
  await expect(dialog).toBeVisible();
}
async function resize(width, height) {
  await page.setViewportSize({ width, height });
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(resolve)),
    );
  });
}
async function populate() {
  // Keep the first game intact for a real replay. Give the other copies
  // distinct times, labels and display names to exercise wrapping and search.
  return page.evaluate(async (record) => {
    const total = 8;
    for (let i = 0; i < total; i++) {
      const copy = structuredClone(record),
        { room } = copy;
      if (i) {
        room.id = "PAD00" + i;
        room.createdAt = room.updatedAt = new Date(
          Date.parse(room.updatedAt) - i * 3660000,
        ).toISOString();
        room.seats[2].name =
          i === 1 ? "维多利亚工程队第十二分队" : "工程队" + i;
        room.seats[3].name = i === 1 ? "FrontierExpedition" : "拓荒者" + i;
        room.seats[1].bot = true;
        if (i === 1)
          localStorage.setItem(
            "nomad:alias66:" + room.id + ":" + room.createdAt,
            "北部荒野联合探险队的第三次远征",
          );
      }
      const result = await window.nomadRecord.load(
        new Blob([JSON.stringify(copy)]),
      );
      if (result.had || result.id !== room.id) throw Error("加载测试对局失败");
    }
    return total;
  }, record);
}
async function checkTargets(root, selector) {
  const result = await root.locator(selector).evaluateAll((nodes) =>
    nodes.flatMap((node) => {
      const { width, height, left, top } = node.getBoundingClientRect();
      return width < 44 ||
        height < 44 ||
        !node.contains(
          document.elementFromPoint(left + width / 2, top + height / 2),
        )
        ? [{ text: node.textContent, width, height }]
        : [];
    }),
  );
  assert.deepEqual(result, [], selector);
}
try {
  await lab.context.setOffline(true);
  await page.goto(origin);
  await lab.ready();
  const total = await populate();
  const before = await snapshot(page, room.id);
  await open();
  await expect(rows).toHaveCount(total);
  const ranked = rankedScores(game);
  await expect(scores).toHaveCount(4);
  for (const [i, s] of ranked.entries()) {
    const name = seats.find((p) => p.id === s.playerId).name;
    await expect(scores.nth(i)).toContainText(name);
    await expect(scores.nth(i).locator("b")).toHaveText(String(s.total));
  }
  await expect(first.locator("[data-mine]")).toContainText(seats[0].name);
  for (const [w, h] of [
    [1376, 968],
    [1194, 785],
    [1024, 625],
    [834, 1194],
    [600, 800],
    [420, 709],
  ]) {
    await resize(w, h);
    await shot("library-" + w);
    console.log(w, await first.boundingBox(), await tabs.boundingBox());
    await checkTargets(
      dialog,
      ".library-tabs button,.library-import,.search64 input",
    );
    await checkTargets(
      first,
      ".library-star,.library-actions:not([hidden]) > button",
    );
    assert.ok(
      await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    );
    const points = await scores.evaluateAll((nodes) =>
      nodes.map((n) => n.getBoundingClientRect().top),
    );
    assert.equal(new Set(points).size, w > 780 ? 1 : w > 500 ? 2 : 4);
    assert.ok(
      await rows
        .nth(1)
        .evaluate((row) =>
          [row, ...row.querySelectorAll(".library-facts ol li")].every(
            (el) => el.scrollWidth <= el.clientWidth + 1,
          ),
        ),
    );
    const remove = await first
      .getByRole("button", { name: "删除", exact: true })
      .boundingBox();
    const replay = await first
      .getByRole("button", { name: "回看" })
      .boundingBox();
    assert.ok(replay.x - remove.x - remove.width >= 44);
  }
  await resize(1194, 785);
  await rows.last().getByRole("button", { name: "收藏" }).tap();
  await shot("scrolled");
  await checkTargets(dialog, ".library-tabs button,.search64 input");
  const favourite = tabs.getByRole("tab", { name: /收藏/ });
  await expect(favourite).toContainText("1");
  await favourite.tap();
  await expect(rows).toHaveCount(1);
  await expect(first.locator(".library-star")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await shot("favourite");
  await tabs.getByRole("tab", { name: /历史对局/ }).tap();
  await search.fill("北部荒野");
  await expect(rows).toHaveCount(1);
  await shot("search");
  await first.getByRole("button", { name: "删除", exact: true }).tap();
  await expect(first.getByRole("button", { name: "确定删除" })).toBeVisible();
  await shot("confirm");
  await first.getByRole("button", { name: "不删" }).tap();
  await dialog.getByRole("button", { name: "清空" }).tap();
  await expect(rows).toHaveCount(total);
  await first.getByRole("button", { name: "回看" }).tap();
  await expect(page.locator(".ipad-score-key")).toBeVisible();
  assert.deepEqual(await snapshot(page, room.id), before);
  assert.deepEqual(lab.errors, []);
  assert.deepEqual(lab.blocked, []);
  console.log("PASS 列表、名次、长昵称、分屏、收藏、筛选、取消删除及回看");
} catch (e) {
  await shot("failure");
  throw e;
} finally {
  await lab.close();
  await browser.close();
}
