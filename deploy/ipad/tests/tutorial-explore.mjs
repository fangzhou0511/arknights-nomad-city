// Resume a synthetic tutorial at the exploration route picker. All subsequent
// changes use real taps on the offline table.
import assert from "node:assert/strict";
import { expect } from "@playwright/test";
import {
  applyPractice,
  createPractice,
  LEARNER,
  PRACTICE_KEY,
  practiceView,
} from "../../../apps/web/src/practice.ts";
import { launch, origin, isolated } from "./browser.mjs";

const lesson = createPractice(3);
const route = applyPractice(
  lesson,
  LEARNER,
  practiceView(lesson).actions[0].command,
);
const target = practiceView(route).actions[0].target;
const cash = route.game.players[0].wallet.cash;
const browser = await launch();
const lab = await isolated(browser, "IP07/explore", true);
const { page } = lab;
page.setDefaultTimeout(6000);
const picture = (name) =>
  page.screenshot({
    path: lab.dir + "/" + name + ".png",
    animations: "disabled",
  });
try {
  await lab.context.setOffline(true);
  await page.goto(origin);
  await lab.ready();
  await page.evaluate(
    ([key, snapshot]) => localStorage.setItem(key, JSON.stringify(snapshot)),
    [PRACTICE_KEY, route],
  );
  await page.goto(origin + "/#practice");
  await page.locator(".route-panel").waitFor();
  await page
    .locator('.board-hit[data-site-id="' + target + '"]')
    .tap({ position: { x: 8, y: 8 } });
  await page.getByRole("button", { name: /确认路费并探索/ }).tap();
  const event = page.getByRole("button", { name: /获得 7 金券/ }).first();
  await event.waitFor();
  await page.reload();
  await lab.ready();
  await event.waitFor();
  await picture("event");
  await event.tap();
  await page
    .getByRole("button", { name: /确认选择/ })
    .first()
    .tap();
  await expect(page.locator(".practice-guide")).toHaveClass(/is-complete/);
  const after = await page.evaluate(
    (key) => JSON.parse(localStorage.getItem(key)),
    PRACTICE_KEY,
  );
  assert.equal(after.game.players[0].wallet.cash, cash - 2 + 7);
  assert.ok(after.game.sites[target].slots.includes(LEARNER));
  assert.deepEqual(lab.blocked, []);
  assert.deepEqual(lab.errors, []);
  console.log(
    "PASS charge 2, resume pending exploration, choose +7, influence placed and net +5",
  );
} catch (error) {
  console.log((await page.locator("body").innerText()).slice(-600));
  await picture("debug");
  throw error;
} finally {
  await lab.close();
  await browser.close();
}
