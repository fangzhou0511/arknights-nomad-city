import assert from "node:assert/strict";
import { resolve } from "node:path";
import { chromium, expect } from "@playwright/test";
import {
  applyCommand,
  createGame,
} from "../../../packages/rules/src/engine.ts";
import { snapshotRow } from "../../../apps/server/src/history.ts";
import { isolated, origin } from "./browser.mjs";
import { record, room, seats } from "./four-record.mjs";
import { snapshot } from "./save-tools.mjs";

const browser = await chromium.launch({
  channel: process.env.BROWSER_CHANNEL || "chrome",
  headless: true,
  args: ["--mute-audio", "--disable-background-networking"],
});
const lab = await isolated(
  browser,
  "Journal",
  true,
  process.argv[2] ? resolve(process.argv[2]) : undefined,
);
const { page } = lab;
const dialog = page.locator(".ipad-journal");
const list = dialog.locator(".journal");
const rows = list.locator(".journal-entry");
const jump = dialog.locator(".journal-jump");
const chips = dialog.getByRole("group", { name: "筛选日志" });
const search = dialog.getByLabel("搜索拓荒日志");
const match = dialog.locator(".is-find-current");
const output = dialog.locator(".journal-find output");
const shot = (name) =>
  page.screenshot({
    path: lab.dir + "/" + page.viewportSize().width + "-" + name + ".png",
    animations: "disabled",
  });
const load = (save) =>
  page.evaluate(
    (value) => window.nomadRecord.load(new Blob([JSON.stringify(value)])),
    save,
  );
async function open(id, width, height) {
  await page.setViewportSize({ width, height });
  await page.goto(origin + "/room/" + id);
  await lab.ready();
  await page
    .locator(".ipad-tools .map-dock button")
    .filter({ hasText: "拓荒日志" })
    .tap();
  await expect(dialog).toBeVisible();
  await latest();
}
async function latest() {
  await expect
    .poll(() =>
      list.evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight),
    )
    .toBeLessThan(2);
  await expect(jump).toHaveCount(0);
}
async function hit(selector) {
  const items = dialog.locator(selector);
  await expect(items.first()).toBeVisible();
  const misses = await items.evaluateAll((buttons) =>
    buttons
      .filter((b) => {
        const { width, height, left, top } = b.getBoundingClientRect();
        return (
          width < 44 ||
          height < 44 ||
          !b.contains(
            document.elementFromPoint(left + width / 2, top + height / 2),
          )
        );
      })
      .map((b) => b.getAttribute("aria-label") ?? b.textContent),
  );
  assert.deepEqual(misses, []);
}
const select = async (label) => {
  const chip = chips.getByRole("button", { name: label, exact: true });
  await chip.tap();
  await expect(chip).toHaveAttribute("aria-pressed", "true");
};
async function searchResults() {
  await expect(output).toHaveText(/^1\/\d+$/);
  await expect(match).toBeInViewport();
  await hit(".journal-find button, .journal-jump");
  await dialog.getByLabel("下一个结果").tap();
  await expect(output).toHaveText(/^2\/\d+$/);
  await expect(match).toBeInViewport();
  await dialog.getByLabel("上一个结果").tap();
  await expect(output).toHaveText(/^1\/\d+$/);
}
try {
  await lab.context.setOffline(true);
  await page.goto(origin);
  await lab.ready();
  await load(record);
  const before = await snapshot(page, room.id);
  for (const [width, height] of [
    [1024, 768],
    [1194, 785],
    [1376, 968],
  ]) {
    await open(room.id, width, height);
    await hit(
      ".journal-filter-chips button, .floating-heading button, .journal-find button",
    );
    const total = await rows.count();
    assert.ok(total > 200);
    await shot("end");
    for (const label of ["角色", "建设", "影响力", "地点"]) {
      await select(label);
      await latest();
      const n = await rows.count();
      assert.ok(n > 0 && n < total, label);
      if (label === "影响力")
        assert.ok(
          (await rows.allTextContents()).every((text) =>
            text.includes("影响力"),
          ),
        );
      if (label === "地点")
        assert.ok(
          (await rows.allTextContents()).every((text) =>
            /[A-GR]-\d/.test(text),
          ),
        );
    }
    await select("全部");
    await search.tap();
    await page.keyboard.insertText("影响力");
    await searchResults();
    await select("影响力");
    await searchResults();
    await shot("find");
    await jump.tap();
    await latest();
    await search.fill("查无此条记录");
    await expect(output).toHaveText("无结果");
    await dialog.getByLabel("清空搜索").tap();
    await expect(search).toHaveValue("");
    await expect(output).toHaveCount(0);
    await select("全部");
    await latest();
    const target = rows.nth(-6);
    await target.tap();
    await expect(target).toHaveAttribute("aria-pressed", "true");
    await dialog.getByLabel("关闭窗口").tap();
    await page.getByRole("button", { name: "退出复盘" }).tap();
    await page.locator(".ipad-score-key").waitFor();
    assert.deepEqual(await snapshot(page, room.id), before);
    console.log(
      "PASS 四人终局日志、筛选、搜索、只读复盘",
      width,
      height,
      total,
    );
  }
  // Deterministic four-seat turn. A command on the same local server adds a
  // new entry while the player is reading an earlier one in the open log.
  let game = createGame(seats, { seed: 52, first: 0 });
  while (game.phase !== "select")
    game = applyCommand(game, game.decision.playerId, {
      type: "choose",
      optionId: game.decision.options[0].id,
    });
  const id = "LOG044";
  await load({
    ...record,
    room: { ...room, id, oripathy: false, expert: false, game, revision: 1 },
    rows: [{ seq: 1, ...snapshotRow("start", game) }],
  });
  await open(id, 1194, 785);
  await select("建设");
  await expect(list.locator(".journal-filter-empty")).toBeVisible();
  await select("全部");
  await latest();
  const frame = await dialog.boundingBox();
  await page.mouse.move(frame.x + 52, frame.y + 23);
  await page.mouse.down();
  await page.mouse.move(72, 73, { steps: 8 });
  await page.mouse.up();
  await expect
    .poll(async () => (await dialog.boundingBox()).x)
    .toBeLessThan(30);
  await list.evaluate((el) => (el.scrollTop = 20));
  await expect(jump).toBeVisible();
  const pos = await list.evaluate((el) => el.scrollTop);
  if (!(await page.locator(".fan-confirm").isVisible()))
    await page.locator(".fan-toggle").tap();
  await page.locator(".hand-card.playable").last().tap();
  await page.locator(".fan-confirm .primary-button").tap();
  await expect(jump).toContainText("条新记录");
  assert.equal(await list.evaluate((el) => el.scrollTop), pos);
  await hit(".journal-jump");
  await shot("unread");
  await jump.tap();
  await latest();
  await shot("live");
  await page.setViewportSize({ width: 600, height: 800 });
  await expect(dialog).toHaveCount(0);
  assert.deepEqual(lab.errors, []);
  assert.deepEqual(lab.blocked, []);
  console.log(
    "PASS 进行中日志空分类、保留阅读位置、新记录提示、回到最新、窄屏退出专属样式",
  );
} catch (error) {
  await shot("debug");
  throw error;
} finally {
  await lab.close();
  await browser.close();
}
