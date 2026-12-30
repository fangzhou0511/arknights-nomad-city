// The two calibrated printed boards, in an offline touch context.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { expect } from "@playwright/test";
import { snapshotRow } from "../../../apps/server/src/history.ts";
import {
  createGame,
  applyCommand,
} from "../../../packages/rules/src/engine.ts";
import { redZoneOpensAt } from "../../../packages/rules/src/data.ts";
import { isolated, launch, origin } from "./browser.mjs";

const browser = await launch();
const lab = await isolated(browser, "Map/after", true);
const { page, dir } = lab;
const sizes = [
  [1376, 968],
  [1194, 785],
  [1024, 730],
];
const shot = (name) =>
  page.screenshot({
    path: resolve(dir, name + ".png"),
    animations: "disabled",
  });
const board = page.locator(".board-surface svg[data-ipad-map]");
function fixture(count, opening) {
  const seats = Array.from({ length: count }, (_, i) => ({
    id: "seat" + i,
    name: "开拓者" + (i + 1),
    ready: true,
  }));
  let game = createGame(seats, { seed: 52, first: 0, expansion: false });
  if (!opening) {
    while (game.phase !== "actions") {
      const { playerId, options } = game.decision;
      game = applyCommand(game, playerId, {
        type: "choose",
        optionId: options[0].id,
      });
    }
    game.round = redZoneOpensAt(count);
  }
  const at = new Date().toISOString();
  return {
    format: "nomad-record",
    version: 1,
    room: {
      id: "MAP0" + count + Number(opening),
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
}
async function open(count, opening) {
  const record = fixture(count, opening);
  const game = record.room.game;
  const { id } = await page.evaluate(
    (record) => window.nomadRecord.load(new Blob([JSON.stringify(record)])),
    record,
  );
  await page.goto(origin + "/room/" + id);
  await lab.ready();
  await page.locator(".board-hit").first().waitFor();
  await page.evaluate(() => document.fonts.ready.then(() => true));
  await page.locator(".turn-announcement").waitFor({ state: "hidden" });
  const sites = game.board.nodes
    .filter((n) => !opening || n.tier !== "red")
    .map((n) => n.id);
  await expect(board.locator(".ipad-site-label")).toHaveCount(sites.length);
  const ids = await board.locator(".ipad-site-label text").allTextContents();
  assert.deepEqual(ids.sort(), sites.sort());
  if (opening) {
    const choices = game.decision.options.map((o) => o.label);
    const legal = await board
      .locator(".board-hit.legal")
      .evaluateAll((nodes) => nodes.map((n) => n.dataset.siteId));
    assert.deepEqual(legal.sort(), choices.sort());
  }
}
async function resize(width, height) {
  await page.setViewportSize({ width, height });
  await page.evaluate(
    () =>
      new Promise((done) =>
        requestAnimationFrame(() => requestAnimationFrame(done)),
      ),
  );
}
async function inspect(label) {
  const report = await board.evaluate((svg) => {
    const errors = [];
    const box = (e) => e.getBoundingClientRect();
    const within = (a, b, slop = 1) =>
      a.left >= b.left - slop &&
      a.top >= b.top - slop &&
      a.right <= b.right + slop &&
      a.bottom <= b.bottom + slop;
    const viewport = box(svg.closest(".board-viewport"));
    const scale = svg.getScreenCTM().a;
    const tags = [...svg.querySelectorAll(".ipad-site-label")];
    const tokens = [...svg.querySelectorAll(".map-resource-token")];
    const hits = [...svg.querySelectorAll(".board-hit")];
    let visible = 0;
    for (const tag of tags) {
      const own = tag.parentElement.querySelector(".board-hit");
      const id = own.dataset.siteId;
      const plate = box(tag.querySelector("rect")),
        text = box(tag.querySelector("text"));
      if (
        !within(plate, box(own), scale * 1.1) ||
        !within(text, plate, scale * 2 + 0.5)
      )
        errors.push([id, "label bounds", plate, text]);
      if (
        tag.textContent !== id ||
        getComputedStyle(tag).pointerEvents !== "none"
      )
        errors.push([id, "label"]);
      if (within(plate, viewport, 0)) {
        visible++;
        if (
          document.elementFromPoint(
            plate.x + plate.width / 2,
            plate.y + plate.height / 2,
          ) !== own
        )
          errors.push([id, "tap"]);
      }
      for (const hit of hits) {
        if (hit === own) continue;
        const r = box(hit);
        if (
          r.left < plate.right &&
          r.right > plate.left &&
          r.top < plate.bottom &&
          r.bottom > plate.top
        )
          errors.push([id, "overlap", hit.dataset.siteId]);
      }
    }
    for (const token of tokens) {
      const border = box(token.querySelector("rect"));
      for (const item of token.querySelectorAll(
        ":scope > image,:scope > .count",
      )) {
        const rect = box(item);
        if (!within(rect, border, scale * 2))
          errors.push(["token", rect, border]);
      }
    }
    return {
      scale,
      visible,
      labels: tags.length,
      resources: tokens.length,
      errors,
    };
  });
  console.log(label, JSON.stringify(report));
  await shot(label);
  assert.deepEqual(report.errors, []);
  return report;
}
async function zoom(n) {
  for (let i = 0; i < n; i++)
    await page.getByRole("button", { name: "放大棋盘" }).tap();
  await expect(page.locator(".zoom-controls span")).toHaveText(
    100 + n * 25 + "%",
  );
}
try {
  await lab.context.setOffline(true);
  await resize(...sizes[0]);
  await page.goto(origin);
  await lab.ready();
  await open(4, true);
  const revision = await page
    .locator(".room-toolbar")
    .getAttribute("data-revision");
  for (const [i, [w, h]] of sizes.entries()) {
    await resize(w, h);
    const report = await inspect("targets-" + w);
    assert.equal(report.visible, report.labels);
    const id = ["A-01", "G-01", "B-01"][i];
    const hit = board.locator('[data-site-id="' + id + '"]');
    const plate = await hit
      .locator("..")
      .locator(".ipad-site-label")
      .boundingBox();
    await page.touchscreen.tap(
      plate.x + plate.width / 2,
      plate.y + plate.height / 2,
    );
    await expect(hit).toHaveClass(/selected/);
    const hint = board.locator(".placement-preview .ipad-place-hint");
    await expect(hint).toHaveText("待确认");
    const box = await hit.boundingBox(),
      text = await hint.boundingBox();
    assert.ok(
      text.x >= box.x &&
        text.x + text.width <= box.x + box.width + 1 &&
        text.y >= box.y &&
        text.y + text.height <= box.y + box.height,
    );
    await shot("selected-" + w);
    if (process.env.NOMAD_TEST_CLIENT === "mac" && id === "B-01") {
      await zoom(4);
      await expect
        .poll(async () => {
          const viewport = await page.locator(".board-viewport").boundingBox();
          const target = await hit.boundingBox();
          return (
            target.x >= viewport.x &&
            target.y >= viewport.y &&
            target.x + target.width <= viewport.x + viewport.width &&
            target.y + target.height <= viewport.y + viewport.height
          );
        })
        .toBeTruthy();
      await shot("selected-200");
      await page.locator("[data-fit-map]").tap();
      await expect(page.locator(".zoom-controls span")).toHaveText("100%");
    }
    assert.equal(
      await page.locator(".room-toolbar").getAttribute("data-revision"),
      revision,
    );
  }
  await open(4, false);
  for (const [w, h] of sizes) {
    await resize(w, h);
    const report = await inspect("resources-" + w);
    assert.ok(report.resources >= 4);
  }
  await resize(...sizes[1]);
  const normal = await inspect("normal");
  await zoom(8);
  const magnified = await inspect("zoom");
  assert.ok(Math.abs(normal.scale * 3 - magnified.scale) < 0.01);
  await page.locator(".zoom-controls").getByText("复位").tap();
  await expect(page.locator(".zoom-controls span")).toHaveText("100%");
  // At normal size, preview in the same rail as the action prompt. Keep
  // the actual slot selected even if the iPad window becomes compact.
  const slot = (id) => board.locator('[data-placement-slot="' + id + ':0"]');
  const pieces = (id) =>
    board
      .locator('[data-site-id="' + id + '"]')
      .locator("..")
      .locator(".influence-piece");
  const panel = page.locator(".ipad-prompt > .placement-panel");
  const toolbar = page.locator(".room-toolbar");
  const state = await toolbar.getAttribute("data-revision");
  await expect(pieces("A-01")).toHaveCount(0);
  await slot("A-01").tap();
  for (const [w, h] of sizes) {
    await resize(w, h);
    await expect(panel).toBeVisible();
    await expect(panel.locator("h3 span")).toHaveText("A-01");
    await expect(slot("A-01")).toHaveAttribute("aria-pressed", "true");
    const metrics = await panel.evaluate((p) => {
      const rail = p.closest(".ipad-tools");
      const r = rail.getBoundingClientRect(),
        b = p.getBoundingClientRect();
      const map = document
        .querySelector(".board-viewport")
        .getBoundingClientRect();
      const dock = rail.querySelector(".ipad-dock").getBoundingClientRect();
      const buttons = [
        ...rail.querySelectorAll(
          ".placement-controls button,.ipad-dock button,.ipad-events",
        ),
      ].filter((e) => e.getClientRects().length);
      const blocked = buttons
        .filter((e) => {
          const box = e.getBoundingClientRect();
          return !e.contains(
            document.elementFromPoint(
              box.x + box.width / 2,
              box.y + box.height / 2,
            ),
          );
        })
        .map((e) => e.className);
      return {
        fits:
          b.top >= dock.bottom &&
          b.bottom <= r.bottom &&
          b.left >= r.left &&
          b.right <= r.right &&
          b.right <= map.left &&
          p.scrollWidth <= p.clientWidth,
        heights: [...p.querySelectorAll("button")].map(
          (e) => e.getBoundingClientRect().height,
        ),
        controls: buttons.length,
        blocked,
      };
    });
    console.log("deployment", w, JSON.stringify(metrics));
    assert.ok(metrics.fits && metrics.controls >= 6);
    assert.ok(
      metrics.heights.length === 2 && metrics.heights.every((n) => n >= 44),
    );
    assert.deepEqual(metrics.blocked, []);
    await expect(toolbar).toHaveAttribute("data-revision", state);
    await shot("deployment-" + w);
  }
  await resize(1024, 690);
  // At 690px height the Mac still has a mouse and keeps the preview in the rail.
  await expect(
    process.env.NOMAD_TEST_CLIENT === "mac"
      ? panel
      : page.locator(".entrepreneur-station .placement-panel"),
  ).toBeVisible();
  await expect(page.locator(".placement-panel h3 span")).toHaveText("A-01");
  await resize(...sizes[1]);
  await expect(panel).toBeVisible();
  await expect(slot("A-01")).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await expect(toolbar).toHaveAttribute("data-revision", state);
  await slot("A-01").tap();
  await expect(panel).toBeVisible();
  // This exact western slot used to be under the preview.
  await slot("E-1").tap();
  await expect(panel.locator("h3 span")).toHaveText("E-1");
  await expect(slot("E-1")).toHaveAttribute("aria-pressed", "true");
  await shot("deployment");
  await panel.getByRole("button", { name: "取消放置" }).tap();
  await expect(panel).toBeHidden();
  await expect(slot("E-1")).toHaveAttribute("aria-pressed", "false");
  await expect(toolbar).toHaveAttribute("data-revision", state);
  await expect(pieces("E-1")).toHaveCount(0);
  await slot("A-01").tap();
  await expect(panel.locator("h3 span")).toHaveText("A-01");
  await expect(pieces("A-01")).toHaveCount(0);
  await panel.getByRole("button", { name: "确认放置" }).tap();
  await expect(panel).toBeHidden();
  await expect(toolbar).not.toHaveAttribute("data-revision", state);
  await expect(pieces("A-01")).toHaveCount(1);
  await expect(pieces("E-1")).toHaveCount(0);
  await expect(page.locator(".ipad-tools .map-prompt")).toBeVisible();
  await shot("placed");
  console.log("placement OK: compact, escape, retarget, cancel, confirm A-01");
  await open(3, false);
  await inspect("three");
  await resize(834, 1194);
  await expect(page.locator(".board-surface .ipad-site-label")).toHaveCount(0);
  assert.deepEqual(lab.blocked, []);
  assert.deepEqual(lab.errors, []);
} catch (error) {
  await shot("failure");
  throw error;
} finally {
  await lab.close();
  await browser.close();
}
