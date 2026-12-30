import { expect } from "@playwright/test";
import assert from "node:assert/strict";
import {
  applyCommand,
  createGame,
  patternMatches,
} from "../../../packages/rules/src/engine.ts";
import { snapshotRow } from "../../../apps/server/src/history.ts";
import { isolated, origin, launch } from "./browser.mjs";
import { snapshot } from "./save-tools.mjs";

const seats = [1, 2, 3, 4].map((n) => ({
  id: "seat" + n,
  name: "测试" + n,
  ready: true,
  bot: n !== 1,
}));
const mode = { expansion: false, expert: false, oripathy: false, fanCards: [] };
const game = createGame(seats, { ...mode, seed: 1, first: 0 });
game.patterns = [
  "military",
  "relay",
  "mobilize",
  "composite",
  "outpost",
  "city-expansion",
];
const host = game.players[0];
host.built = {
  3: { cardId: "refinery-blue", used: false },
  4: { cardId: "smelter-red", used: false },
  5: { cardId: "excavator", used: false },
  7: { cardId: "core", used: true },
  8: { cardId: "smelter-red", used: true },
};
host.claims = [
  { patternId: "military", cooldown: 0, uses: 1, cells: [8, "7"] },
];
const groups = patternMatches(host, "military");
assert.equal(groups.length, 2);
const at = new Date().toISOString();
const room = {
  ...mode,
  id: "CITY88",
  seats,
  hostId: seats[0].id,
  game,
  createdAt: at,
  updatedAt: at,
  revision: 1,
};
const record = {
  format: "nomad-record",
  version: 1,
  room,
  saves: [],
  rows: [{ ...snapshotRow("start", game), seq: 1 }],
};
const browser = await launch();
const lab = await isolated(browser, "City/patterns", true);
const { page, dir } = lab;
const shot = (name) =>
  page.screenshot({ path: dir + "/" + name + ".png", animations: "disabled" });
page.setDefaultTimeout(4500);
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
  const city = page.locator(".city-window");
  const plans = city.locator(".ipad-city-plans");
  const open = city.getByRole("button", { name: "样式组合", exact: true });
  const choices = plans.locator(".ipad-plan-choices button");
  const marked = async () =>
    city
      .locator("[data-plan-cell]")
      .evaluateAll((es) => es.map((e) => e.dataset.cell).sort());
  const closeDetail = async () =>
    page
      .locator("dialog.dossier-window[open]")
      .getByRole("button", { name: "关闭弹窗" })
      .tap();
  for (const [width, height] of [
    [1376, 980],
    [1194, 785],
    [1024, 730],
  ]) {
    await page.setViewportSize({ width, height });
    await page.locator(".player-row .entrepreneur-portrait").first().tap();
    await expect(open).toBeVisible();
    await shot(width + "-detail");
    await open.tap();
    await expect(choices).toHaveCount(6);
    await choices.filter({ hasText: "军工化区域" }).tap();
    await expect(plans).not.toContainText("当前可宣告");
    assert.deepEqual(await marked(), [...groups[0]].sort());
    await shot(width + "-matches");
    await plans.getByRole("button", { name: "下一组" }).tap();
    assert.deepEqual(await marked(), [...groups[1]].sort());
    await plans.getByRole("button", { name: "上一组" }).tap();
    await plans.getByRole("button", { name: /查看牌面/ }).tap();
    await expect(page.locator("dialog[open]")).toHaveCount(2);
    const caption = page.locator("dialog[open] .ipad-pattern-caption");
    await expect(caption).toContainText("组合要求 · 2 座未宣告设施");
    await expect(caption).toContainText("2 分");
    await expect(caption.locator(".ipad-shape i")).toHaveCount(2);
    await shot(width + "-card");
    await closeDetail();
    await expect(plans).toBeVisible();
    await choices.filter({ hasText: "复合动力系统" }).tap();
    const gap = await city
      .locator("[data-plan-cell=gap]")
      .getAttribute("data-cell");
    assert(!host.built[gap]);
    const potential = patternMatches(
      {
        ...host,
        built: { ...host.built, [gap]: { cardId: "core", used: false } },
      },
      "composite",
    );
    assert.deepEqual(await marked(), potential[0].sort());
    await expect(plans).toContainText("第 " + (Number(gap) + 1) + " 格补");
    await shot(width + "-gap");
    assert(await plans.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
    if (width === 1376) {
      await page.setViewportSize({ width: 600, height: 800 });
      await expect(open).toHaveCount(0);
      await expect(plans).toHaveCount(0);
      await page.setViewportSize({ width, height });
      await expect(plans).toBeVisible();
      assert.deepEqual(await marked(), potential[0].sort());
    }
    await expect(city.locator(".claim-card-face")).toContainText("第 8、9 格");
    await city.locator(".claim-card-face").tap();
    await expect(city.locator(".claim-member")).toHaveCount(2);
    await expect(city.locator(".building-preview-heading")).toContainText(
      "军工化区域 · 第 8、9 格",
    );
    await expect(city.locator(".is-inspected")).toHaveAttribute(
      "data-cell",
      "8",
    );
    await expect(plans).toBeHidden();
    await open.tap();
    await expect(city.locator(".claim-member")).toHaveCount(0);
    await city.locator('.city-cell[data-cell="4"]').tap();
    await expect(plans).toBeHidden();
    await city.locator(".building-preview-art").tap();
    await expect(caption).toHaveCount(0);
    await expect(page.locator("dialog[open]")).toHaveCount(2);
    await closeDetail();
    await open.tap();
    await city.locator(".city-owner").nth(1).tap();
    await expect(plans).toBeHidden();
    await open.tap();
    // A new city has the wild core at 8, with four adjacent empty spaces.
    assert.deepEqual(await marked(), ["4", "7"]);
    await expect(plans).toContainText("1 / 4");
    await expect(plans).not.toContainText("当前可宣告");
    await shot(width + "-wild");
    await choices.filter({ hasText: "动员配套体系" }).tap();
    assert.deepEqual(await marked(), []);
    await expect(plans).toContainText("组合要求 · 3 座未宣告设施");
    await shot(width + "-incomplete");
    await city.getByRole("button", { name: "关闭弹窗" }).tap();
    await expect(city).toBeHidden();
    assert.deepEqual(await snapshot(page, room.id), before);
    console.log(
      "PASS",
      width,
      "combinations, gap, claims, facilities, seats and unchanged save",
    );
  }
  // Check the affirmative badge against actions offered by the local engine.
  let active = createGame(seats, { ...mode, seed: 1, first: 0 });
  while (active.phase !== "actions") {
    active = applyCommand(active, active.decision.playerId, {
      type: "choose",
      optionId: active.decision.options[0].id,
    });
  }
  assert.equal(active.active, 0);
  active.players[0].built = host.built;
  active.patterns = game.patterns;
  const id = "CITY89";
  await page.goto(origin);
  await lab.ready();
  await page.evaluate(
    (r) => window.nomadRecord.load(new Blob([JSON.stringify(r)])),
    {
      ...record,
      room: { ...room, id, game: active },
      rows: [{ ...snapshotRow("start", active), seq: 1 }],
    },
  );
  const saved = await snapshot(page, id);
  await page.goto(origin + "/room/" + id);
  await lab.ready();
  await page.locator(".player-row .entrepreneur-portrait").first().tap();
  await open.tap();
  await expect(plans).toContainText("当前可宣告");
  await shot("ready");
  await choices.filter({ hasText: "复合动力系统" }).tap();
  await expect(plans).not.toContainText("当前可宣告");
  assert.deepEqual(await snapshot(page, id), saved);
  console.log(
    "PASS only currently legal pattern displays the declaration badge",
  );
  assert.deepEqual(lab.errors, []);
  assert.deepEqual(lab.blocked, []);
} catch (e) {
  await shot("debug");
  throw e;
} finally {
  await lab.close();
  await browser.close();
}
