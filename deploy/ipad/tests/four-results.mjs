import { expect, chromium } from "@playwright/test";
import assert from "node:assert/strict";
import { game, record, room, seats } from "./four-record.mjs";
import { isolated, origin } from "./browser.mjs";
import { snapshot } from "./save-tools.mjs";

const browser = await chromium.launch({
  channel: process.env.BROWSER_CHANNEL || "chrome",
  headless: true,
  args: ["--mute-audio", "--disable-background-networking"],
});
const lab = await isolated(browser, "Four/results/after", true);
const { page } = lab;
page.setDefaultTimeout(5000);
const shot = (label) =>
  page.screenshot({
    path: lab.dir + "/" + page.viewportSize().width + "-" + label + ".png",
    animations: "disabled",
  });
async function tapTargets(selector, count) {
  const targets = page.locator(selector);
  await expect(targets).toHaveCount(count);
  await expect
    .poll(
      () =>
        targets.evaluateAll((nodes) =>
          nodes.every((node) => {
            const { x, y, width, height, right, bottom } =
              node.getBoundingClientRect();
            return (
              width >= 44 &&
              height >= 44 &&
              x >= 0 &&
              y >= 0 &&
              right <= innerWidth + 1 &&
              bottom <= innerHeight + 1 &&
              node.contains(
                document.elementFromPoint(x + width / 2, y + height / 2),
              )
            );
          }),
        ),
      { message: selector },
    )
    .toBeTruthy();
}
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
  for (const [width, height] of [
    [1376, 968],
    [1194, 785],
    [1024, 768],
  ]) {
    await page.setViewportSize({ width, height });
    await page.locator(".ipad-score-key").waitFor();
    await tapTargets(".ipad-score-row", 4);
    await expect(page.locator(".ipad-tools .phone-main-action")).toBeHidden();
    await shot("final");
    const dialog = page.locator(".score-window");
    const close = () => dialog.getByRole("button", { name: "关闭弹窗" }).tap();
    for (const s of game.finalScores) {
      const name = seats.find((p) => p.id === s.playerId).name;
      const row = page.locator(".ipad-score-row").filter({ hasText: name });
      await expect(row.locator("b").first()).toContainText("总分 " + s.total);
      await expect(row.locator("small").last()).toContainText(
        "对局 " + s.ongoing,
      );
      await row.tap();
      await expect(
        dialog.locator(".city-owner[aria-pressed=true]"),
      ).toContainText(name);
      await expect(dialog.locator(".score-detail-total b")).toHaveText(
        String(s.total),
      );
      await tapTargets(".score-window .city-owner", 4);
      if (s.playerId === room.hostId) await shot("details");
      await close();
      await dialog.waitFor({ state: "hidden" });
    }
    await page.locator(".ipad-score-open").tap();
    const roster = dialog.locator(".city-owner");
    await expect(roster.first()).toBeVisible();
    const top = (await roster.first().boundingBox()).y;
    for (const [i, seat] of seats.entries()) {
      await roster.nth(i).tap();
      await expect(roster.nth(i)).toHaveAttribute("aria-pressed", "true");
      await expect(dialog.locator(".score-detail-total b")).toHaveText(
        String(game.finalScores.find((s) => s.playerId === seat.id).total),
      );
      assert.ok(
        Math.abs((await roster.first().boundingBox()).y - top) < 1,
        "Switching players should not move the roster",
      );
    }
    await close();
    await page
      .locator(".map-dock button")
      .filter({ hasText: "拓荒日志" })
      .tap();
    await page.locator(".journal-summary-link").last().tap();
    const summary = page.locator("dialog.round-summary[open]");
    await expect(summary.locator(".round-summary-net tbody tr")).toHaveCount(4);
    await expect(summary.locator(".round-summary-role-table")).toBeVisible();
    const rows = await summary
      .locator(".round-summary-role-table tr")
      .evaluateAll((list) =>
        list.map((row) => {
          const rect = row.getBoundingClientRect();
          return { left: rect.left, right: rect.right, top: rect.top };
        }),
      );
    assert.ok(
      rows.length >= 2 &&
        rows
          .slice(1)
          .every(
            (row, i) =>
              Math.abs(row.top - rows[0].top) < 2 && row.left >= rows[i].right,
          ),
      "late role histories should be side by side",
    );
    assert.ok(
      await summary.evaluate(
        (node) => node.scrollWidth <= node.clientWidth + 1,
      ),
      "summary extends outside window",
    );
    await shot("summary");
    await summary.getByRole("button", { name: "关闭弹窗" }).tap();
    await expect(summary).toHaveCount(0);
    const entry = page.locator(".journal-entry.is-reviewable").nth(-9);
    await entry.tap();
    await expect(entry).toHaveAttribute("aria-pressed", "true");
    await page.keyboard.press("Escape");
    const bar = page.getByRole("region", { name: "复盘" });
    await bar.waitFor();
    await expect(bar.locator(".review-loading")).toHaveCount(0);
    await tapTargets(".review-controls button", 4);
    const y = await bar.evaluate((el) => el.getBoundingClientRect().bottom);
    for (const selector of [".ipad-tools", ".table-area", ".game-sidebar"]) {
      const item = page.locator(".game-layout > " + selector);
      await expect(item).toBeVisible();
      assert.ok((await item.boundingBox()).y >= y, selector);
    }
    await shot("review");
    const hints = page.locator("[data-ipad-wide] .board-edge-hints");
    const sheet = hints.locator(".edge-hint-sheet");
    const toggle = hints.locator("button").first();
    await toggle.hover();
    await expect(sheet).toBeHidden();
    await toggle.tap();
    await expect(sheet).toBeVisible();
    await toggle.tap();
    await expect(sheet).toBeHidden();
    const marker = await bar.locator(".review-entry b").innerText();
    await bar.getByRole("button", { name: /上一条/ }).tap();
    await expect(bar.locator(".review-entry b")).not.toHaveText(marker);
    await bar.getByRole("button", { name: /下一条/ }).tap();
    await expect(bar.locator(".review-entry b")).toHaveText(marker);
    await bar.getByRole("button", { name: "退出复盘" }).tap();
    await page.locator(".ipad-score-key").waitFor();
    assert.deepEqual(await snapshot(page, room.id), before);
    console.log(
      "PASS 四人专家局总分、逐人明细、复盘导航与只读校验",
      width,
      height,
    );
  }
  assert.deepEqual(lab.errors, []);
  assert.deepEqual(lab.blocked, []);
} catch (error) {
  await shot("debug");
  throw error;
} finally {
  await lab.close();
  await browser.close();
}
