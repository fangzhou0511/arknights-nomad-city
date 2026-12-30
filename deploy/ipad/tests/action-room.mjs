// Offline four-seat game. Exercise the action picker without committing a role.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { expect } from "@playwright/test";
import { snapshotRow } from "../../../apps/server/src/history.ts";
import {
  applyCommand,
  createGame,
} from "../../../packages/rules/src/engine.ts";
import { ROLE_BY_ID } from "../../../packages/rules/src/data.ts";
import { ROLE_TITLES } from "../../../packages/shared/role-titles.ts";
import { isolated, launch, origin } from "./browser.mjs";
const browser = await launch();
const test = await isolated(browser, "Five/action-room", true);
const { page, dir } = test;
const sizes = [
  [1376, 980],
  [1194, 785],
  [1024, 730],
];
const shot = (name) =>
  page.screenshot({
    path: resolve(dir, name + ".png"),
    animations: "disabled",
  });
const dialog = page.locator("dialog.action-window[open]");
const controls = dialog.locator(".helm-controls");
const role = ROLE_BY_ID.liskarm;
const revision = page.locator(".room-toolbar");
page.setDefaultTimeout(20000);
async function resize(width, height) {
  await page.setViewportSize({ width, height });
  await page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      ),
  );
}
async function open(kind) {
  const seats = Array.from({ length: 4 }, (_, i) => ({
    id: "player" + i,
    name: "拓荒者" + (i + 1),
    ready: true,
  }));
  let game = createGame(seats, { seed: 52, first: 0, expansion: false });
  if (kind !== "start") {
    while (game.phase !== "actions") {
      const { playerId, options } = game.decision;
      game = applyCommand(game, playerId, {
        type: "choose",
        optionId: options[0].id,
      });
    }
    const me = game.players[0];
    assert.equal(me.selected, role.id);
    if (kind === "merchant") {
      me.hand = me.hand.map((id) => (id === "cannott" ? me.selected : id));
      me.selected = "cannott";
      me.wallet.rock = 10;
    }
    if (kind === "special") {
      me.claims = [{ patternId: "military", cooldown: 0, uses: -1 }];
      me.wallet.ore = 12;
      game.sites["G-1"].slots[0] = me.id;
    }
  }
  const at = new Date().toISOString();
  const record = {
    format: "nomad-record",
    version: 1,
    room: {
      id: {
        start: "HELMAA",
        regular: "HELMAB",
        special: "HELMAC",
        merchant: "HELMAD",
      }[kind],
      hostId: seats[0].id,
      seats,
      revision: 1,
      game,
      expansion: false,
      createdAt: at,
      updatedAt: at,
    },
    saves: [],
    rows: [{ seq: 1, ...snapshotRow("start", game) }],
  };
  const { id } = await page.evaluate(
    (r) => window.nomadRecord.load(new Blob([JSON.stringify(r)])),
    record,
  );
  await page.goto(origin + "/room/" + id);
  await test.ready();
  await page.locator(".board-hit").first().waitFor();
  await page.locator(".turn-announcement").waitFor({ state: "hidden" });
  await page.evaluate(() => document.fonts.ready);
}
async function checkSheet(detail, card) {
  const sheet = detail.locator(".ipad-role-sheet");
  // The platform tap highlight on the previous dialog outlives its focus.
  // Wait for it to fade before recording the first comparison image.
  await page.waitForTimeout(400);
  await expect(sheet).toHaveCount(1);
  for (const text of [...ROLE_TITLES[card.id], card.strategy, card.tactic])
    await expect(sheet).toContainText(text);
  const zoom = detail.getByRole("button", { name: "放大牌面" });
  for (const [w, h] of sizes) {
    await resize(w, h);
    await detail
      .locator(".artwork-viewport img")
      .evaluate((img) => img.decode());
    const m = await sheet.evaluate((el) => {
      const panel = el.parentElement,
        body = el.closest("dialog");
      const button = body.querySelector(".card-artwork button");
      const r = button.getBoundingClientRect();
      return {
        overflow: panel.scrollHeight - panel.clientHeight,
        hit: button.contains(
          document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2),
        ),
        height: r.height,
        horizontal: body.scrollWidth - body.clientWidth,
      };
    });
    console.log("role", card.id, w, JSON.stringify(m));
    await shot(card.id + "-sheet-" + w);
    assert.ok(m.hit && m.height >= 44 && m.horizontal <= 1 && m.overflow <= 1);
  }
  await zoom.tap();
  await expect(sheet).toBeHidden();
  await detail.getByRole("button", { name: "适应窗口" }).tap();
  await expect(sheet).toBeVisible();
}
async function measure(name) {
  const metrics = await dialog.evaluate((d) => {
    const rect = (e) => e.getBoundingClientRect();
    const list = d.querySelector(".composer-body"),
      tray = d.querySelector(".commit-tray");
    const hit = [
      ...d.querySelectorAll(".action-button,.commit-tray button"),
    ].filter((b) => b.getClientRects().length);
    const bad = hit
      .filter((b) => {
        const r = rect(b);
        return (
          r.height < 44 ||
          r.width < 44 ||
          r.bottom > innerHeight ||
          r.top < 0 ||
          !b.contains(
            document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2),
          ) ||
          (list.contains(b) &&
            (r.bottom > rect(list).bottom + 1 ||
              r.top < rect(list).top - 1 ||
              r.bottom > rect(tray).top + 1))
        );
      })
      .map((b) => b.innerText);
    const preview = d.querySelector(".ipad-action-preview");
    const explanation = preview?.querySelector(".action-explanation");
    const art = preview?.querySelector(".ipad-role-art img");
    return {
      height: Math.round(rect(d).height),
      list: list.clientHeight,
      content: list.scrollHeight,
      cut: list.scrollWidth - list.clientWidth,
      explanation: explanation
        ? explanation.scrollHeight - explanation.clientHeight
        : 0,
      card: art ? Math.round(rect(art).height) : undefined,
      count: hit.length,
      bad,
    };
  });
  console.log(name, JSON.stringify(metrics));
  await shot(name);
  assert.ok(metrics.count >= 5);
  assert.deepEqual(metrics.bad, []);
  assert.ok(metrics.cut <= 1);
  assert.ok(metrics.explanation <= 1);
  if (metrics.card != null) assert.ok(metrics.card >= 90);
}
try {
  await test.context.setOffline(true);
  await resize(...sizes[0]);
  await page.goto(origin);
  await test.ready();
  await open("start");
  await page
    .getByRole("button", { name: /目标列表/ })
    .first()
    .tap();
  const start = dialog.locator("[data-ipad-start] .action-button");
  await expect(dialog.locator(".interaction-hint")).toContainText(
    "下方的资源点",
  );
  await expect(start.first()).toBeVisible();
  await start.first().tap();
  await expect(start.first()).toHaveAttribute("aria-pressed", "true");
  await measure("targets");
  await dialog.locator(".return-to-map").tap();
  for (const kind of ["regular", "special"]) {
    await resize(...sizes[0]);
    await open(kind);
    const rev = await revision.getAttribute("data-revision");
    await page.getByRole("button", { name: "快捷探索" }).tap();
    await expect(controls.locator(".picked")).toContainText("探索");
    await expect(
      dialog.locator(".ipad-action-preview .action-explanation"),
    ).toContainText("路费");
    if (kind === "special") await expect(controls).toContainText("军工化区域");
    await measure(kind + "-main");
    const dual = controls.getByRole("button", {
      name: "先策略后计谋",
      exact: true,
    });
    const old = await dual.boundingBox();
    await dual.tap();
    await expect(dual).toHaveAttribute("aria-pressed", "true");
    const art = dialog.locator(".ipad-role-art");
    await art.locator("img").evaluate((img) => img.decode());
    const text = dialog.locator(".ipad-action-preview .action-explanation");
    await expect(text).toContainText(role.strategy);
    await expect(text).toContainText(role.tactic);
    assert.deepEqual(await dual.boundingBox(), old);
    for (const [w, h] of sizes) {
      await resize(w, h);
      await measure(kind + "-role-" + w);
    }
    await art.tap();
    const detail = page.locator("dialog[open]:has(.card-detail)").last();
    await expect(detail).toContainText(role.name);
    await expect(detail).toContainText(role.strategy);
    await checkSheet(detail, role);
    await shot(kind + "-detail");
    await detail.getByRole("button", { name: "关闭弹窗" }).tap();
    await expect(dual).toHaveAttribute("aria-pressed", "true");
    await dialog.locator(".commit-tray .secondary-button").tap();
    await expect(controls.locator(".picked")).toHaveCount(0);
    await expect(dialog.locator(".commit-tray .primary-button")).toBeDisabled();
    await expect(revision).toHaveAttribute("data-revision", rev);
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await page.getByRole("button", { name: "快捷探索" }).tap();
    await dialog.locator(".commit-tray .primary-button").tap();
    await expect(dialog).toBeHidden();
    await expect(page.locator(".ipad-prompt .route-panel")).toBeVisible();
    console.log(kind, "PASS role detail, cancel, confirm exploration");
  }
  await resize(...sizes[0]);
  await open("merchant");
  const before = await revision.getAttribute("data-revision");
  await page.getByRole("button", { name: "快捷部署" }).tap();
  const strategy = controls.getByRole("button", {
    name: "角色策略",
    exact: true,
  });
  await strategy.tap();
  await dialog.locator(".ipad-role-art").tap();
  const merchant = page.locator("dialog[open]:has(.card-detail)").last();
  await checkSheet(merchant, ROLE_BY_ID.cannott);
  await merchant.getByRole("button", { name: "返回上一级" }).tap();
  await expect(strategy).toHaveAttribute("aria-pressed", "true");
  await expect(revision).toHaveAttribute("data-revision", before);
  assert.deepEqual(test.errors, []);
  assert.deepEqual(test.blocked, []);
} catch (error) {
  console.error(error);
  await shot("failure");
  throw error;
} finally {
  await test.close();
  await browser.close();
}
