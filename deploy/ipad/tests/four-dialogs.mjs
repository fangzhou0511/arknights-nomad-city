// @ts-check
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { expect } from "@playwright/test";
import { snapshotRow } from "../../../apps/server/src/history.ts";
import {
  applyCommand,
  createGame,
} from "../../../packages/rules/src/engine.ts";
import { isolated, launch, origin } from "./browser.mjs";

/** @typedef {"event" | "build" | "declare" | "targets"} Scenario */
/** @param {Scenario} scenario */
function fixture(scenario) {
  const seats = [
    { id: "host", name: "测试房主", ready: true },
    ...[1, 2, 3].map((n) => ({
      id: "bot" + n,
      name: "测试队友" + n,
      ready: true,
      bot: true,
      botProfile: { persona: "balanced", difficulty: "easy" },
    })),
  ];
  let game = createGame(seats, { seed: 52, first: 0, expansion: false });
  while (scenario !== "targets" && game.phase !== "actions") {
    assert.ok(game.decision);
    const { playerId, options } = game.decision;
    game = applyCommand(game, playerId, {
      type: "choose",
      optionId: options[0].id,
    });
  }
  const me = game.players[0];
  me.wallet = { rock: 20, ore: 20, iron: 20, prime: 2, cash: 100, score: 10 };
  if (scenario === "event") {
    const actor = me.id;
    const node = game.board.nodes.find(
      (n) => n.tier === "green" && !game.sites[n.id].resource,
    );
    assert.ok(node);
    game.sites[node.id].slots[0] = game.players[1].id;
    game.eventDecks.green = [
      "green-0",
      ...game.eventDecks.green.filter((id) => id !== "green-0"),
    ];
    game.queue = [];
    game.decision = {
      playerId: actor,
      kind: "fixture",
      title: "探索准备",
      options: [
        {
          id: "reveal",
          label: "探索事件",
          steps: [{ kind: "discover", actor, data: { node: node.id } }],
        },
      ],
    };
    game = applyCommand(game, actor, { type: "choose", optionId: "reveal" });
    assert.equal(game.decision?.kind, "event");
  } else if (scenario === "declare") {
    me.built = {
      0: { cardId: "industrial", used: false },
      3: { cardId: "escort", used: false },
      4: { cardId: "industrial", used: false },
    };
    if (!game.patterns.includes("composite")) game.patterns.push("composite");
    game = applyCommand(game, me.id, {
      type: "declare",
      patternId: "composite",
    });
  }
  const at = new Date().toISOString();
  return {
    format: "nomad-record",
    version: 1,
    room: {
      id: {
        event: "FOUR01",
        build: "FOUR02",
        declare: "FOUR03",
        targets: "FOUR04",
      }[scenario],
      hostId: me.id,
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
const browser = await launch();
const lab = await isolated(browser, "Four/dialogs/after", true);
const { page, dir } = lab;
page.setDefaultTimeout(5000);
/** @param {Scenario} scenario */
async function open(scenario) {
  const { id } = await page.evaluate(
    /** @param {ReturnType<typeof fixture>} record */ (record) => {
      const client =
        /** @type {Window & {nomadRecord?:{load(blob:Blob):Promise<{id:string}>}}} */ (
          window
        );
      if (!client.nomadRecord) throw Error("无法导入测试对局");
      return client.nomadRecord.load(new Blob([JSON.stringify(record)]));
    },
    fixture(scenario),
  );
  await page.goto(origin + "/room/" + id);
  await lab.ready();
}
/** @param {string} name */
async function shot(name) {
  await page.screenshot({
    path: resolve(dir, name + ".png"),
    animations: "disabled",
  });
}
const viewport = async (width = 1376, height = 968) => {
  await page.setViewportSize({ width, height });
  await page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      ),
  );
};
/** @param {string} selector */
async function rect(selector) {
  const box = await page.locator(selector).boundingBox();
  assert.ok(box, selector);
  return box;
}
try {
  await lab.context.setOffline(true);
  await viewport();
  await page.goto(origin);
  await lab.ready();
  await open("targets");
  await page
    .getByRole("button", { name: /目标列表/ })
    .first()
    .tap();
  const targets = page.locator(".window-composer .action-row .action-button");
  await expect(targets.first()).toBeVisible();
  await shot("targets");
  await targets.first().tap();
  await expect(targets.first()).toHaveAttribute("aria-pressed", "true");
  await page.locator(".return-to-map").tap();
  await open("event");
  const event = page.locator(".event-card-window");
  await expect(event).toBeVisible();
  await event
    .locator(".event-art img")
    .evaluate(/** @param {HTMLImageElement} img */ (img) => img.decode());
  await page.evaluate(() => document.fonts.ready);
  for (const [width, height] of [
    [1376, 968],
    [1194, 785],
    [1024, 730],
    [834, 1194],
    [600, 800],
  ]) {
    await viewport(width, height);
    await shot("event-" + width);
    const modal = await rect(".event-card-window"),
      footer = await rect(".event-resolution");
    const gap = modal.y + modal.height - footer.y - footer.height;
    console.log({ width, height, modal, gap });
    assert.ok(Math.abs(gap) < 3);
    assert.ok(Math.abs(modal.y + modal.height / 2 - height / 2) < 3);
    assert.ok(modal.y >= 5);
    await expect(event.locator(".event-option").last()).toBeInViewport({
      ratio: 0.95,
    });
    assert.ok(
      (await rect(".event-confirm-buttons .primary-button")).height >= 44,
    );
  }
  await expect(page.locator(".playing-table")).toHaveClass(/phone-layout/);
  const choice = event.locator(".event-option").last();
  await choice.tap();
  await expect(choice).toHaveAttribute("aria-pressed", "true");
  await viewport();
  await expect(choice).toHaveAttribute("aria-pressed", "true");
  await shot("picked");
  await event.locator(".event-confirm-buttons .primary-button").tap();
  await expect(event).toBeHidden();
  await open("build");
  await page.locator(".map-dock button").first().tap();
  await expect(page.locator(".helm-controls")).toBeVisible();
  await shot("actions");
  await page
    .locator(".helm-controls .action-button")
    .filter({ hasText: "建设" })
    .first()
    .tap();
  await page.locator(".commit-tray .primary-button").tap();
  const picker = page.locator(".build-picker");
  await expect(picker).toBeVisible();
  await picker.locator(".build-card [data-build-id]").first().tap();
  await picker.locator(".build-city-grid button:enabled").first().tap();
  const payment = picker.locator(".payment-options button").first();
  await payment.tap();
  await expect(payment).toHaveAttribute("aria-pressed", "true");
  await shot("payment");
  for (const [width, height] of [
    [1024, 730],
    [1194, 785],
  ]) {
    await viewport(width, height);
    await shot("payment-" + width);
    const cards = await rect(".build-cards"),
      tray = await rect(".commit-tray");
    console.log({ width, height, cards, tray });
    assert.ok(cards.y + cards.height <= tray.y);
  }
  await page.locator(".commit-tray .primary-button").tap();
  await expect(page.locator(".table-receipt")).toBeVisible();
  await shot("receipt");
  const receipt = await rect("dialog:has(.table-receipt)");
  console.log({ receipt });
  assert.ok(receipt.width <= 780);
  await page.locator(".table-receipt .primary-button").tap();
  await expect(page.locator(".table-receipt")).toBeHidden();
  await open("declare");
  const pattern = page.locator(".pattern-combinations button").first();
  await pattern.tap();
  await expect(page.locator(".pattern-city-grid .matched")).toHaveCount(3);
  await shot("pattern");
  await page.locator(".commit-tray .primary-button").tap();
  await expect(page.locator(".table-receipt")).toContainText("+3");
  await shot("declared");
  await page.locator(".table-receipt .primary-button").tap();
  assert.deepEqual(lab.errors, []);
  assert.deepEqual(lab.blocked, []);
} catch (e) {
  console.log((await page.locator("body").innerText()).slice(-580));
  await shot("failure");
  throw e;
} finally {
  await lab.close();
  await browser.close();
}
