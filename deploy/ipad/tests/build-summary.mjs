// Verify the packaged iPad UI against ordinary legal build options. The three
// candidates match a cash-only turn with two copies of the same facility.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { expect } from "@playwright/test";
import { snapshotRow } from "../../../apps/server/src/history.ts";
import {
  FACILITY_BY_ID,
  facilityText,
} from "../../../packages/rules/src/data.ts";
import {
  applyCommand,
  createGame,
} from "../../../packages/rules/src/engine.ts";
import { isolated, launch, origin } from "./browser.mjs";

function record(count, declared) {
  const seats = Array.from({ length: 4 }, (_, i) => ({
    id: "player" + i,
    name: "拓荒者" + (i + 1),
    ready: true,
  }));
  let game = createGame(seats, { seed: 52, first: 0, expansion: false });
  while (game.phase !== "actions") {
    const { playerId, options } = game.decision;
    game = applyCommand(game, playerId, {
      type: "choose",
      optionId: options[0].id,
    });
  }
  const me = game.players[0];
  if (declared) {
    me.built[7] = { cardId: "core", used: true };
    me.built[8] = { cardId: "smelter-red", used: true };
  }
  me.wallet =
    count === 3
      ? { rock: 7, ore: 0, iron: 3, prime: 0, cash: 13, score: 3 }
      : { rock: 25, ore: 25, iron: 25, prime: 3, cash: 100, score: 3 };
  game.market = [
    "excavator@0",
    "quarry-red@1",
    "excavator@2",
    "industrial@3",
    "power@4",
    "smelter-red@5",
  ].slice(0, count);
  const at = new Date().toISOString();
  return {
    format: "nomad-record",
    version: 1,
    room: {
      id: (declared ? "USED0" : "BUIL0") + count,
      hostId: me.id,
      seats,
      game,
      revision: 1,
      expansion: false,
      createdAt: at,
      updatedAt: at,
    },
    saves: [],
    rows: [{ seq: 1, ...snapshotRow("start", game) }],
  };
}
const browser = await launch();
const lab = await isolated(browser, "Five/build-summary", true);
const { page, dir } = lab;
const shot = (name) =>
  page.screenshot({
    path: resolve(dir, name + ".png"),
    animations: "disabled",
  });
const picker = page.locator(".build-picker");
const cards = picker.locator(".build-card [data-build-id]");
const cells = picker.locator(".build-city-grid button");
const payment = picker.locator(".payment-options button");
const tray = page.locator("dialog[open]:has(.build-picker) .commit-tray");
const note = picker.locator(".ipad-build-summary");
const revision = page.locator(".room-toolbar");
const sizes = [
  [1376, 980],
  [1194, 785],
  [1024, 730],
  ...(process.env.NOMAD_TEST_CLIENT === "mac" ? [[1024, 690]] : []),
];
async function viewport(width, height) {
  await page.setViewportSize({ width, height });
  await page.evaluate(
    () =>
      new Promise((done) =>
        requestAnimationFrame(() => requestAnimationFrame(done)),
      ),
  );
}
async function open(count, declared = false) {
  await viewport(...sizes[0]);
  const { id } = await page.evaluate(
    (r) => window.nomadRecord.load(new Blob([JSON.stringify(r)])),
    record(count, declared),
  );
  await page.goto(origin + "/room/" + id);
  await lab.ready();
  await page.locator(".board-hit").first().waitFor();
  await page.locator(".turn-announcement").waitFor({ state: "hidden" });
  await page.getByRole("button", { name: "快捷建设" }).tap();
  await page.locator(".commit-tray .primary-button").tap();
  await expect(cards).toHaveCount(count);
  await expect(cells).toHaveCount(12);
  await expect(note).toHaveCount(0);
  await page.evaluate(() => document.fonts.ready.then(() => true));
  return revision.getAttribute("data-revision");
}
async function verify(name) {
  const report = await picker.locator(".build-main").evaluate((main) => {
    const box = (selector) =>
      main.querySelector(selector).getBoundingClientRect();
    const left = box(".build-choice"),
      right = box(".build-steps");
    const card = box(".build-cards"),
      grid = box(".build-city-grid");
    const footer = main
      .closest("dialog")
      .querySelector(".commit-tray")
      .getBoundingClientRect();
    const summary = main
      .querySelector(".ipad-build-summary")
      ?.getBoundingClientRect();
    const blocked = [
      ...main.querySelectorAll(
        ".build-city-grid button:enabled,.payment-options button",
      ),
    ].filter((button) => {
      const r = button.getBoundingClientRect();
      return (
        r.bottom > footer.top + 1 ||
        !button.contains(
          document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2),
        )
      );
    });
    return {
      grows:
        main.getBoundingClientRect().height -
        Math.max(left.height, right.height),
      space: Math.round(right.height - left.height),
      summary: summary?.height ?? 0,
      clear:
        !summary?.height ||
        (summary.top >= card.bottom - 1 &&
          summary.right <= grid.left &&
          summary.bottom <= footer.top + 1),
      blocked: blocked.map((button) => button.innerText),
      cardsClear: card.bottom <= footer.top + 1,
    };
  });
  console.log(name, JSON.stringify(report));
  await shot(name);
  assert.ok(Math.abs(report.grows) < 2, "摘要不应改变原有两列的高度");
  assert.ok(report.clear && report.cardsClear);
  assert.deepEqual(report.blocked, []);
}
async function checkCard(id) {
  const card = FACILITY_BY_ID[id];
  await expect(note).toBeVisible();
  await expect(note.locator("header strong")).toHaveText(card.name);
  await expect(note.locator("header span")).toHaveText(
    "卡面价 " + card.cashCost + " 金券",
  );
  await expect(note.locator("header b")).toContainText(card.points + " 分");
  await expect(note.locator("p")).toBeVisible();
  await expect(note.locator("p")).toHaveText(facilityText(id));
}
try {
  await lab.context.setOffline(true);
  await page.goto(origin);
  await lab.ready();
  const before = await open(3);
  await cards.first().tap();
  await expect(cards.first()).toHaveAttribute("aria-pressed", "true");
  await verify("choose");
  await cells.nth(4).tap();
  await expect(payment).toHaveCount(1);
  await expect(payment).toContainText("支付金券");
  await checkCard("excavator");
  await expect(note.locator(".ipad-build-materials")).toContainText("2 源石");
  await payment.tap();
  await expect(payment).toHaveAttribute("aria-pressed", "true");
  for (const [w, h] of sizes) {
    await viewport(w, h);
    await expect(note).toBeVisible();
    await verify("payment-" + w + (h === 690 ? "-min" : ""));
  }
  await viewport(...sizes[0]);
  await cards.nth(1).tap();
  await expect(payment).toHaveCount(0);
  await expect(tray.locator(".primary-button")).toBeDisabled();
  await cells.nth(4).tap();
  await checkCard("quarry-red");
  await verify("changed");
  await expect(revision).toHaveAttribute("data-revision", before);
  await cards.last().tap();
  await expect(cards.last()).toHaveAttribute("aria-pressed", "true");
  await expect(cards.first()).toHaveAttribute("aria-pressed", "false");
  await cells.nth(4).tap();
  await checkCard("excavator");
  await payment.tap();
  await tray.locator(".primary-button").tap();
  await expect(page.locator(".table-receipt")).toBeVisible();
  await expect(revision).not.toHaveAttribute("data-revision", before);
  await open(6);
  await cards.first().tap();
  await cells.nth(4).tap();
  await expect(payment).toHaveCount(2);
  await expect(picker.locator(".ipad-build-space")).toHaveCount(0);
  for (const [w, h] of sizes) {
    await viewport(w, h);
    await verify("six-" + w + (h === 690 ? "-min" : ""));
  }
  if (process.env.NOMAD_TEST_CLIENT === "mac") {
    await open(6, true);
    await cards.first().tap();
    await cells.nth(4).tap();
    await expect(payment).toHaveCount(2);
    await viewport(1024, 690);
    await expect(picker.locator(".declared-hint")).toBeVisible();
    await verify("declared-min");
  }
  assert.deepEqual(lab.errors, []);
  assert.deepEqual(lab.blocked, []);
} catch (error) {
  await shot("failure");
  throw error;
} finally {
  await lab.close();
  await browser.close();
}
