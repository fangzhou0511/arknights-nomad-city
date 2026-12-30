// Exercise only the CSS and JS shipped in the current iPad build.
import assert from "node:assert/strict";
import { expect } from "@playwright/test";
import { resolve } from "node:path";
import { isolated, launch, origin } from "./browser.mjs";

const browser = await launch();
const lab = await isolated(browser, "Pro/lobby/after", true);
const { page, dir } = lab;
const widths = [
  [1024, 768],
  [1194, 834],
  [1376, 1032],
];
const picture = (name) =>
  page.screenshot({
    path: resolve(dir, name + ".png"),
    animations: "disabled",
  });
const start = page.locator(".dusk-launch");
const quick = page.locator(".quick-start");
const create = page.locator(".permit-submit");
const board = page.locator(".board-viewport");
async function home() {
  await page.goto(origin);
  await lab.ready();
  await start.waitFor();
  assert.equal(await page.evaluate(() => navigator.onLine), false);
}
async function resize(width, height) {
  await page.setViewportSize({ width, height });
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise((ok) =>
      requestAnimationFrame(() => requestAnimationFrame(ok)),
    );
  });
}
// Playwright automatically scrolls during a tap. Test visibility before it can.
async function targets(selector, minHeight = 44) {
  const bad = () =>
    page.locator(selector).evaluateAll(
      (elements, min) =>
        elements
          .filter((el) => {
            const { x, y, width, height, right, bottom } =
              el.getBoundingClientRect();
            return (
              height < min ||
              width < 44 ||
              x < 0 ||
              y < 0 ||
              right > innerWidth + 1 ||
              bottom > innerHeight + 1 ||
              !el.contains(
                document.elementFromPoint(x + width / 2, y + height / 2),
              )
            );
          })
          .map((el) => el.className || el.tagName),
      minHeight,
    );
  await expect
    .poll(bad, { message: selector + " at " + page.viewportSize().width })
    .toEqual([]);
}
try {
  await lab.context.setOffline(true);
  await home();
  await start.tap();
  await quick.waitFor();
  await expect(quick.locator(".primary-button")).toBeEnabled();
  await page.locator(".album-name input").tap();
  await page.locator(".album-name input").fill("测试房主");
  await expect(create).toBeEnabled();
  await page.locator(".edition-card").last().tap();
  await expect(page.locator(".permit-expert")).toBeVisible();
  for (const [width, height] of [...widths, [834, 1194]]) {
    await resize(width, height);
    await targets(
      ".quick-start button, .lobby-return, .edition-card, .permit-fan, .album-name input, .permit-expert, .permit-submit, .album-recruitment label",
    );
    await expect(page.locator(".edition-card small").first()).toBeVisible();
    if (width >= 1100)
      await expect(page.locator(".permit-fan small").first()).toBeVisible();
    await picture("expert-" + width);
    console.log("PASS setup and expert options", width);
  }
  await resize(600, 800);
  await quick.getByRole("button", { name: "1 个" }).tap();
  await expect(quick.getByRole("button", { name: "1 个" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await picture("split-600");
  await resize(1194, 834);
  await page.locator(".edition-card").first().tap();
  await expect(quick.locator("small")).toContainText("基础版");
  await picture("1194");
  await create.tap();
  await page.locator(".assembly-lobby").waitFor();
  for (const [width, height] of widths) {
    await resize(width, height);
    await expect(page.locator(".assembly-dossier .dossier-map")).toBeInViewport(
      { ratio: 1 },
    );
    await targets(
      ".assembly-actions button, .assembly-open-seat, .room-recruitment button:visible",
    );
    await picture("ready-" + width);
    console.log("PASS dossier, seats and actions", width);
  }
  await page.locator(".assembly-open-seat").first().tap();
  const dialog = page.locator(".invitation-window");
  await dialog.locator(".invitation-bot-style").first().waitFor();
  await dialog.getByText("建设型", { exact: true }).tap();
  await dialog.getByText("简单", { exact: true }).tap();
  await dialog.locator(".invitation-add-bot").tap();
  await expect(dialog.locator(".invitation-bot-seat")).toContainText("简单");
  for (const [width, height] of widths) {
    await resize(width, height);
    await targets(
      ".invitation-bot-style button, .invitation-bot-seat button, .invitation-add-bot",
    );
    await picture("bots-added-" + width);
  }
  await dialog.locator(".modal-heading .icon-button").tap();
  await page.locator(".assembly-actions .secondary-button").tap();
  await expect(page.locator(".assembly-actions .primary-button")).toBeEnabled();
  await picture("ready-to-start");
  await page.locator(".assembly-actions .primary-button").tap();
  await board.waitFor();
  console.log("PASS add bot, ready and start");

  await home();
  await start.tap();
  await quick.getByRole("button", { name: "1 个" }).tap();
  await quick.getByRole("button", { name: "简单" }).tap();
  await quick.locator(".primary-button").tap();
  await board.waitFor();
  const first = page.url();
  await home();
  const recent = page.locator(".v71-recent");
  await expect(recent.locator("button")).toHaveCount(2);
  for (const [width, height] of [...widths, [834, 1194], [600, 800]]) {
    await resize(width, height);
    await targets(".v71-recent button, .dusk-menu button");
    if (height > width) {
      const recentBox = await recent.boundingBox();
      const menu = await page.locator(".dusk-menu").boundingBox();
      assert.ok(
        recentBox.y + recentBox.height <= menu.y,
        "recent games overlap the menu",
      );
    }
    await picture("recent-" + width);
  }
  await resize(1376, 1032);
  await recent.getByText("继续上一局", { exact: true }).tap();
  await board.waitFor();
  assert.ok(page.url() === first, "resume opened another room");
  await home();
  await recent.getByText("照上次开一局", { exact: true }).tap();
  await board.waitFor();
  assert.ok(page.url() !== first, "new game reused previous room");
  assert.deepEqual(lab.blocked, []);
  assert.deepEqual(lab.errors, []);
  console.log("PASS quick start, resume and repeat with independent rooms");
} catch (error) {
  await picture("failure");
  throw error;
} finally {
  await lab.close();
  await browser.close();
}
