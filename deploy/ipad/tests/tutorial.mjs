// Use the shipped practice route and touch gestures without replacing app state.
import { expect } from "@playwright/test";
import assert from "node:assert/strict";
import { launch, origin, isolated } from "./browser.mjs";
import { rooms } from "../../android/full/tests/page-tools.mjs";
const browser = await launch();
const lab = await isolated(browser, "IP07/tutorial", true);
const { page } = lab;
const button = (name, scope = page) =>
  scope.getByRole("button", { name, exact: true }).first();
const guide = page.locator(".practice-guide");
const shot = (label) =>
  page.screenshot({
    path: lab.dir + "/" + label + ".png",
    animations: "disabled",
  });
const saved = () =>
  page.evaluate(() => JSON.parse(localStorage.getItem("nomad:practice:1")));
page.setDefaultTimeout(5500);
try {
  await lab.context.setOffline(true);
  await page.goto(origin);
  await lab.ready();
  const original = await page.evaluate(rooms);
  await button("实操演习").tap();
  await expect(guide).toBeVisible();
  await shot("start");
  await button("专项练习", guide).tap();
  await expect(guide).toContainText("展开「角色手牌」，点选一张牌");
  await page.locator(".hand-card.playable").last().tap();
  await page.locator(".fan-confirm .primary-button").tap();
  await expect(guide).toHaveClass(/is-complete/);
  await button(/下一课/, guide).tap();
  await page.locator(".deployment-slot").first().tap();
  await button("重练本课", guide).tap();
  await expect(page.locator(".placement-panel")).toHaveCount(0);
  await page.locator(".deployment-slot").first().tap();
  await page
    .getByRole("button", { name: /确认放置|^放置$/ })
    .first()
    .tap();
  await expect(guide).toHaveClass(/is-complete/);
  const checkpoint = await saved();
  await page.reload();
  await lab.ready();
  await expect(guide).toHaveClass(/is-complete/);
  assert.deepEqual((await saved()).game, checkpoint.game);
  await shot("resumed");
  await button("退出练习").tap();
  await button("实操演习").waitFor();
  assert.deepEqual(await page.evaluate(rooms), original);
  assert.deepEqual(lab.errors, []);
  assert.deepEqual(lab.blocked, []);
  console.log(
    "PASS offline tutorial, choose and cover a card, deploy, retry, reload, exit; rooms unchanged",
  );
} catch (error) {
  console.log((await page.locator("body").innerText()).slice(-470));
  await shot("debug");
  throw error;
} finally {
  await lab.close();
  await browser.close();
}
