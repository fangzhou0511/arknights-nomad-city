import assert from "node:assert/strict";
import { expect } from "@playwright/test";
import { resolve } from "node:path";
import { isolated, launch, origin } from "../../ipad/tests/browser.mjs";
import { play } from "../../android/full/tests/page-tools.mjs";
import { snapshot } from "../../ipad/tests/save-tools.mjs";

const browser = await launch();
const lab = await isolated(
  browser,
  "desktop",
  false,
  resolve(".data/mac/www"),
  false,
);
const { page } = lab;
const shot = (name) =>
  page.screenshot({
    path: lab.dir + "/" + name + ".png",
    animations: "disabled",
  });
const menu = (action) =>
  page.evaluate(
    (detail) =>
      window.dispatchEvent(new CustomEvent("nomad-mac-command", { detail })),
    action,
  );
const zoom = page.locator(".zoom-controls span");
const board = page.locator(".board-viewport");
try {
  await lab.context.setOffline(true);
  await page.goto(origin);
  await lab.ready();
  await page.locator(".dusk-workshop").waitFor();
  await expect(page.locator("html")).toHaveAttribute("data-client", "mac");
  assert.ok(
    await page.evaluate(
      () => matchMedia("(pointer:fine)").matches && !navigator.onLine,
    ),
  );
  await shot("home");
  await page.getByRole("button", { name: "实操演习", exact: true }).click();
  const guide = page.locator(".practice-guide");
  await guide.getByRole("button", { name: "专项练习" }).click();
  await page.locator(".hand-card.playable").last().click();
  await page.locator(".fan-confirm .primary-button").click();
  await expect(guide).toHaveClass(/is-complete/);
  await page.getByRole("button", { name: "退出练习" }).click();
  await page.locator(".dusk-workshop").waitFor();
  console.log("PASS mouse card selection and practice");
  const run = async (until) => {
    const result = await page.evaluate(play, {
      until,
      bots: 3,
      waitForPaint: true,
      botDelay: 40,
      limit: 180000,
      prefer:
        "(g,a)=>a.find(x=>x.command.type==='end')??a.find(x=>x.command.type==='main')??a.find(x=>x.command.type!=='undo')",
    });
    assert.deepEqual(result.errors, []);
    assert.equal(result.why, "hit");
    await page.goto(origin + "/room/" + result.id);
    await lab.ready();
    return result.id;
  };
  await page.setViewportSize({ width: 1024, height: 690 });
  await run("g=>g.phase==='select' && g.actions.length");
  const hand = page.locator(".hand-card.playable");
  await expect(hand).toHaveCount(5);
  await hand.nth(2).click();
  for (const card of await hand.all()) {
    await card.click({ trial: true });
  }
  await hand.nth(3).click();
  await expect(hand.nth(3)).toHaveClass(/picked/);
  await shot("switch-role");
  await page.goto(origin);
  await lab.ready();
  console.log("PASS five role targets at minimum size");
  const id = await run(
    "g=>g.phase==='actions' && !g.parallel && g.actions.length",
  );
  await page.locator(".board-hit").first().waitFor();
  await expect(page.locator(".ipad-offers button")).toHaveCount(6);
  const initial = await snapshot(page, id);
  for (const [width, height] of [
    [1024, 690],
    [1280, 720],
    [1440, 900],
    [1920, 1080],
    [1376, 868],
  ]) {
    await page.setViewportSize({ width, height });
    await expect(page.locator("[data-ipad-wide] .ipad-tools")).toBeVisible();
    await expect(page.locator(".zoom-controls")).toBeVisible();
    await expect
      .poll(() =>
        page.evaluate(() => {
          const rect = (selector) =>
            document.querySelector(selector).getBoundingClientRect();
          const left = rect(".ipad-tools"),
            map = rect(".board-viewport"),
            right = rect(".game-sidebar");
          const svg = rect(".board-surface svg[data-ipad-map]");
          return (
            left.right <= map.left &&
            map.right <= right.left &&
            right.right <= innerWidth &&
            svg.top >= map.top - 1 &&
            svg.bottom <= map.bottom + 1 &&
            svg.left >= map.left - 1 &&
            svg.right <= map.right + 1 &&
            document.documentElement.scrollWidth <= innerWidth
          );
        }),
      )
      .toBeTruthy();
    if (height <= 780) {
      const names = page.locator(".ipad-offers button span");
      await expect(names).toHaveCount(6);
      const available = await names.evaluateAll((spans) =>
        spans.every(
          (span) =>
            span.clientWidth >=
              7 * parseFloat(getComputedStyle(span).fontSize) &&
            span.scrollWidth <= span.clientWidth,
        ),
      );
      assert.ok(available, "seven-character facility names at " + width);
    }
    await shot("table-" + width);
    const clipped = await page.locator(".game-sidebar").evaluate((sidebar) => {
      const limits = sidebar.getBoundingClientRect();
      return [...sidebar.querySelectorAll(".ipad-offers button")].filter(
        (button) => {
          const box = button.getBoundingClientRect();
          return (
            box.bottom > limits.bottom + 1 ||
            !button.contains(
              document.elementFromPoint(
                box.x + box.width / 2,
                box.y + box.height / 2,
              ),
            )
          );
        },
      ).length;
    });
    assert.equal(clipped, 0, "market " + width);
  }
  await menu("larger");
  await expect(zoom).toHaveText("125%");
  await board.hover();
  await page.keyboard.down("Meta");
  await page.mouse.wheel(0, -60);
  await page.keyboard.up("Meta");
  await expect(zoom).toHaveText("150%");
  await menu("smaller");
  await expect(zoom).toHaveText("125%");
  await menu("fit");
  await expect(zoom).toHaveText("100%");
  await page.getByRole("button", { name: "全屏棋桌", exact: true }).click();
  await page.getByRole("button", { name: "退出全屏", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "全屏棋桌", exact: true }),
  ).toBeVisible();
  await menu("journal");
  await page.locator(".ipad-journal").waitFor();
  await page.getByLabel("搜索拓荒日志").fill("拓荒");
  await menu("larger");
  await expect(zoom).toHaveText("100%");
  await shot("journal");
  await page.reload();
  await lab.ready();
  await board.waitFor();
  assert.deepEqual(await snapshot(page, id), initial);
  console.log(
    "PASS 5 desktop sizes, zoom, wheel, fullscreen, journal and unchanged save",
  );
  await page.goto(origin);
  await lab.ready();
  const ended = await run("g=>g.phase==='finished'");
  await expect(page.locator(".ipad-score-row")).toHaveCount(4);
  const final = await snapshot(page, ended);
  assert.equal(final.scores, 4);
  await shot("result");
  await page.reload();
  await lab.ready();
  await page.locator(".ipad-score-key").waitFor();
  assert.deepEqual(await snapshot(page, ended), final);
  assert.deepEqual(lab.blocked, []);
  assert.deepEqual(lab.errors, []);
  console.log("PASS 4 seats, round", final.round, "final scores and reload");
} catch (error) {
  await shot("failure");
  throw error;
} finally {
  await lab.close();
  await browser.close();
}
