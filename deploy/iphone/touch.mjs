import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { launch, origin, isolated } from "../ipad/tests/browser.mjs";

const site = fileURLToPath(new URL("../../.data/iphone/www/", import.meta.url));
const browser = await launch();
try {
  for (const [width, height] of [
    [667, 375],
    [734, 354],
    [750, 382],
    [754, 381],
    [818, 419],
  ]) {
    const lab = await isolated(browser, String(width), true, site);
    const { page } = lab;
    const shot = (name) =>
      page.screenshot({
        path: lab.dir + "/" + name + ".png",
        animations: "disabled",
      });
    try {
      await page.setViewportSize({ width, height });
      await lab.context.setOffline(true);
      await page.goto(origin);
      await lab.ready();
      await page.getByRole("button", { name: /实操演习/ }).waitFor();
      await shot("home");
      await page.getByRole("button", { name: /实操演习/ }).tap();
      await page.locator(".phone-layout").waitFor();
      await page.getByText("专项练习", { exact: true }).tap();
      await page.getByText("重练本课", { exact: true }).tap({ timeout: 4000 });
      await page.locator(".board-surface .board-art").first().waitFor();
      await page
        .locator(".board-surface .board-art")
        .first()
        .evaluate((img) => img.decode());
      const geometry = await page.evaluate(() => {
        const board = document.querySelector(".board-surface");
        const svg = board.querySelector("svg");
        const view = svg.viewBox.baseVal;
        const shape = svg.getBoundingClientRect();
        const art = board.querySelector(".board-art");
        const bounds = art.getBoundingClientRect();
        const portraits = [
          ...document.querySelectorAll(
            ".phone-phase-bar .entrepreneur-image, .phone-opponents .entrepreneur-image",
          ),
        ]
          .map((img) => img.getBoundingClientRect())
          .filter((r) => r.width);
        return {
          mapError: Math.abs(
            (shape.height * view.width) / view.height - shape.width,
          ),
          artError: Math.abs(
            (bounds.height * art.naturalWidth) / art.naturalHeight -
              bounds.width,
          ),
          portraits: portraits.map((r) => Math.abs(r.width - r.height)),
        };
      });
      assert.ok(geometry.mapError < 1, JSON.stringify(geometry));
      assert.ok(geometry.artError < 1, JSON.stringify(geometry));
      assert.ok(geometry.portraits.every((error) => error < 1));
      await shot("table");
      await page
        .getByRole("button", { name: /角色手牌/ })
        .first()
        .tap();
      const card = page.locator('[aria-label^="选择角色 "]:visible').first();
      await card.waitFor();
      await shot("hand");
      const box = await card.boundingBox();
      await card.tap({ position: { x: box.width / 2, y: box.height * 0.78 } });
      await page
        .getByRole("button", { name: /确认盖放/ })
        .first()
        .tap({ timeout: 4000 });
      await shot("played");
      assert.deepEqual(lab.blocked, []);
      assert.deepEqual(lab.errors, []);
      console.log("PASS", width, height);
    } catch (err) {
      await shot("failure");
      throw err;
    } finally {
      await lab.close();
    }
  }
} finally {
  await browser.close();
}
