import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { launch, origin, isolated } from "../ipad/tests/browser.mjs";
const site = fileURLToPath(new URL("../../.data/iphone/www/", import.meta.url));
const browser = await launch();
try {
  const lab = await isolated(browser, "four", true, site);
  const { page } = lab;
  try {
    page.setDefaultTimeout(8000);
    await page.setViewportSize({ width: 750, height: 382 });
    await lab.context.setOffline(true);
    await page.goto(origin);
    await lab.ready();
    await page.locator(".dusk-launch").tap();
    await page
      .locator(".quick-start")
      .getByRole("button", { name: "3 个" })
      .tap();
    await page.getByLabel("创建房间时启用感染者扩展", { exact: true }).tap();
    const expert = page.getByLabel("感染者专家规则：企业家与抉择", {
      exact: true,
    });
    if (!(await expert.isChecked())) await expert.tap();
    await page.locator(".quick-start .primary-button").tap();
    await page.locator(".entrepreneur-draft").waitFor();
    await page.evaluate(() => document.fonts.ready.then(() => true));
    for (const [width, height] of [
      [750, 382],
      [667, 375],
      [734, 354],
      [754, 381],
      [818, 419],
    ]) {
      await page.setViewportSize({ width, height });
      await page.screenshot({
        path: lab.dir + "/" + width + ".png",
        animations: "disabled",
      });
      const report = await page.evaluate(() => {
        const rects = (selector) =>
          Array.from(document.querySelectorAll(selector), (el) => {
            const { x, y, width: w, height: h } = el.getBoundingClientRect();
            return [x, y, w, h].map(Math.round);
          });
        return {
          faces: rects(".draft-faces button > span"),
          seats: rects(".phone-opponents button"),
          photos: rects(".phone-opponents .entrepreneur-image"),
          action: rects("dialog[open] .primary-button"),
        };
      });
      assert.equal(report.faces.length, 5);
      assert.equal(report.seats.length, 3);
      assert.equal(report.photos.length, 3);
      for (const [x, y, w, h] of [...report.faces, ...report.photos]) {
        assert.equal(w, h);
        assert.ok(
          w >= 28 && x >= 0 && y >= 0 && x + w <= width && y + h <= height,
        );
      }
      for (const [i, [x, y, w, h]] of report.seats.entries()) {
        assert.ok(h >= 44 && x + w <= width && y + h <= height);
        if (i) assert.ok(y >= report.seats[i - 1][1] + report.seats[i - 1][3]);
      }
      assert.ok(
        report.action.some(
          ([x, y, w, h]) =>
            h >= 44 && x >= 0 && y >= 0 && x + w <= width && y + h <= height,
        ),
      );
      console.log("PASS four", width, height);
    }
    assert.deepEqual(lab.blocked, []);
    assert.deepEqual(lab.errors, []);
  } finally {
    await lab.close();
  }
} finally {
  await browser.close();
}
