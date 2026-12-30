import assert from "node:assert/strict";
import { chromium, expect } from "@playwright/test";
import {
  applyCommand,
  createGame,
} from "../../../packages/rules/src/engine.ts";
import { snapshotRow } from "../../../apps/server/src/history.ts";
import { isolated, origin } from "./browser.mjs";

// Keep one game in three consecutive states, all in an isolated offline profile.
const seats = ["本地席", "工程师", "测绘师", "勘探员"].map((name, i) => ({
  name,
  id: "seat" + i,
  ready: true,
}));
let actions = createGame(seats, { seed: 52, first: 0 });
const choose = (game) =>
  applyCommand(game, game.decision.playerId, {
    type: "choose",
    optionId: game.decision.options[0].id,
  });
while (actions.phase !== "select") actions = choose(actions);
const together = actions,
  waiting = choose(together);
while (actions.phase !== "actions") actions = choose(actions);
const browser = await chromium.launch({
  channel: process.env.BROWSER_CHANNEL || "chrome",
  headless: true,
  args: ["--mute-audio", "--disable-background-networking"],
});
const lab = await isolated(browser, "Cue", true);
const { page } = lab;
const cue = page.locator(".turn-announcement");
const shot = (label) =>
  page.screenshot({ path: lab.dir + "/" + label + ".png" });
page.setDefaultTimeout(5000);
async function save(id, game) {
  const at = new Date().toISOString();
  const room = {
    id,
    seats,
    hostId: seats[0].id,
    createdAt: at,
    updatedAt: at,
    game,
    revision: 1,
    fanCards: [],
    expansion: false,
  };
  await page.evaluate(
    (record) => window.nomadRecord.load(new Blob([JSON.stringify(record)])),
    {
      format: "nomad-record",
      version: 1,
      room,
      saves: [],
      rows: [{ seq: 1, ...snapshotRow("start", game) }],
    },
  );
}
async function enter(id, width, height, motion) {
  await page.setViewportSize({ width, height });
  await page.emulateMedia({
    reducedMotion: motion === "reduce" ? "reduce" : "no-preference",
  });
  await page.evaluate(
    (value) => window.nomadDisplay.set({ motion: value }),
    motion === "reduce" ? "full" : motion,
  );
  await page.goto(origin + "/room/" + id, { waitUntil: "domcontentloaded" });
  await lab.ready();
  // The startup screen and room connection also use timers.
  await expect
    .poll(
      async () => {
        await page.clock.runFor(100);
        return cue.isVisible();
      },
      { intervals: [20, 40, 80], timeout: 15000 },
    )
    .toBe(true);
  await page.clock.runFor(100);
}
const rail = page.locator(".ipad-progress");
const dock = page.locator(".ipad-tools .map-dock");
async function wide(id, width, height, motion, message) {
  await enter(id, width, height, motion);
  await expect(
    rail.locator(
      '.turn-announcement[role="status"][aria-live="polite"] > strong',
    ),
  ).toHaveText(message);
  if (id !== "CUE001")
    await expect(cue.locator("span")).toContainText(
      id === "CUE003" ? "已确认 1/4" : "已确认 0/4",
    );
  await expect(cue.locator("small")).not.toHaveText("");
  const before = await dock.boundingBox();
  const rect = await cue.boundingBox();
  const head = await rail.boundingBox();
  const board = await page.locator(".board-viewport").boundingBox();
  assert.ok(
    rect.x >= head.x &&
      rect.y >= head.y &&
      rect.x + rect.width <= head.x + head.width + 1 &&
      rect.y + rect.height <= head.y + head.height + 1,
  );
  assert.ok(rect.x + rect.width <= board.x && rect.y + rect.height <= before.y);
  const css = await cue.evaluate((e) => ({
    pointer: getComputedStyle(e).pointerEvents,
    animation: getComputedStyle(e).animationName,
  }));
  assert.equal(css.pointer, "none");
  assert.equal(
    css.animation,
    ["reduce", "off"].includes(motion) ? "none" : "ipad-turn-light",
  );
  await expect(page.locator(".role-skill-layer")).toHaveCount(0);
  await shot(id + "-" + width);
  await page.clock.runFor(1000);
  await expect(cue).toHaveCount(0);
  assert.deepEqual(await dock.boundingBox(), before, "提示收起后操作区移动");
  console.log("PASS", width, motion, message, "提示不挡地图、无按钮跳动");
}
try {
  await lab.context.setOffline(true);
  await page.goto(origin);
  await lab.ready();
  await save("CUE001", actions);
  await save("CUE002", together);
  await save("CUE003", waiting);
  // The cue is live for 960 ms. Let the same duration elapse on Playwright's
  // clock even when a simulator is compiling during these geometry checks.
  const now = Date.now();
  await page.clock.install({ time: now });
  await page.clock.pauseAt(now + 2000);
  await wide("CUE002", 1194, 785, "reduce", "同时盖放角色");
  await wide("CUE003", 1024, 768, "off", "等待全员确认");
  await enter("CUE001", 834, 1194, "reduce");
  await expect(rail).toHaveCount(0);
  await expect(cue).toHaveCSS("position", "fixed");
  await expect(cue).toContainText("你的回合");
  await shot("portrait");
  await page.clock.runFor(1000);
  await expect(cue).toHaveCount(0);
  await page.setViewportSize({ width: 1194, height: 785 });
  await dock.waitFor();
  await expect(cue).toHaveCount(0);
  await wide("CUE001", 1194, 785, "calm", "你的回合");
  await wide("CUE001", 1376, 968, "full", "你的回合");
  await page.clock.resume();
  // An actual double ability should still show the independent public banner.
  await page.getByRole("button", { name: /安排角色能力/ }).tap();
  await page
    .locator(".action-button")
    .filter({ hasText: "先策略后计谋" })
    .tap();

  await page.getByRole("button", { name: /执行行动/ }).tap();
  const skill = page.locator(".role-skill-layer");
  await expect(skill).toBeVisible();
  await expect(rail.locator(".role-skill-layer")).toHaveCount(0);
  await expect(skill.locator(".role-skill-title")).toHaveClass([
    /strategy/,
    /tactic/,
  ]);
  await expect(page.locator(".ipad-prompt")).toContainText("放置影响力");
  await expect(skill).toHaveCSS("pointer-events", "none");
  await shot("public");
  console.log("PASS 竖屏、调整大小、公开角色双技能横幅");
  assert.deepEqual(lab.errors, []);
  assert.deepEqual(lab.blocked, []);
} catch (error) {
  await shot("debug");
  throw error;
} finally {
  await lab.close();
  await browser.close();
}
