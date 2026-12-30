// Touchable board fixtures in a fresh profile. No server, personal data or device needed.
import { launch, isolated, origin } from "./browser.mjs";
import {
  applyCommand,
  createGame,
} from "../../../packages/rules/src/engine.ts";
import assert from "node:assert/strict";
import { resolve } from "node:path";

const browser = await launch();
const lab = await isolated(browser, "IP06", true);
const { page, dir: out, errors } = lab;
async function scenario(id, seats, phase) {
  let game = createGame(seats, { seed: 52, expansion: false });
  while (
    phase === "select"
      ? game.decision?.kind !== "select-role"
      : game.phase !== "actions"
  )
    game = applyCommand(game, game.decision.playerId, {
      type: "choose",
      optionId: game.decision.options[0].id,
    });
  game.players[0].wallet = {
    rock: 20,
    ore: 20,
    iron: 20,
    prime: 2,
    cash: 100,
    score: 0,
  };
  if (phase === "build")
    game = applyCommand(game, game.players[0].id, {
      type: "main",
      action: "build",
    });
  // Never update the saved fixture while its service Worker is running.
  await page.goto(origin + "/favicon.svg");
  await page.evaluate(
    async ({ id, game }) => {
      const db = await new Promise((ok, no) => {
        const open = indexedDB.open("nomad-city");
        open.onsuccess = () => ok(open.result);
        open.onerror = () => no(open.error);
      });
      await new Promise((ok, no) => {
        const tx = db.transaction("rooms", "readwrite");
        tx.oncomplete = ok;
        tx.onabort = () => no(tx.error);
        const store = tx.objectStore("rooms"),
          req = store.get(id);
        req.onsuccess = () => {
          const room = JSON.parse(req.result);
          room.game = game;
          room.revision++;
          store.put(JSON.stringify(room), id);
        };
      });
      db.close();
    },
    { id, game },
  );
  await page.goto(origin + "/room/" + id);
  await lab.ready();
  await page.locator(".board-viewport").waitFor();
}
async function picture(name) {
  await page.screenshot({
    path: resolve(out, name + ".png"),
    animations: "disabled",
  });
}
async function layout() {
  const rects = await page.evaluate(() => {
    const selectors = [
      ".app-shell",
      ".game-layout",
      ".table-area",
      ".board-viewport",
      ".game-sidebar",
      ".fan-toggle",
      ".room-toolbar.in-game",
      ".topbar.in-game",
      ".map-dock",
      ".map-prompt",
    ];
    return Object.fromEntries(
      selectors.map((s) => {
        const e = document.querySelector(s);
        return [
          s,
          e
            ? ["x", "y", "width", "height"].map((k) =>
                Math.round(e.getBoundingClientRect()[k]),
              )
            : null,
        ];
      }),
    );
  });
  const { width, height } = page.viewportSize();
  const compact = width <= 700;
  const visible = [
    ".game-layout",
    ".table-area",
    ".board-viewport",
    ".fan-toggle",
    ".map-dock",
    ".map-prompt",
  ];
  if (!compact)
    visible.push(".game-sidebar", ".room-toolbar.in-game", ".topbar.in-game");
  for (const selector of visible) {
    const [x, y, w, h] = rects[selector];
    assert.ok(
      x >= -1 &&
        y >= -1 &&
        w > 0 &&
        h > 0 &&
        x + w <= width + 1 &&
        y + h <= height + 1,
      selector + " outside viewport: " + rects[selector],
    );
  }
  const board = rects[".board-viewport"];
  assert.ok(board[3] > height / 2, "board too short");
  if (!compact && height > width)
    assert.ok(
      rects[".game-sidebar"][1] >= board[1] + board[3],
      "sidebar covers map",
    );
  assert.ok(rects[".fan-toggle"][3] >= 44);
  console.log("PASS", width, height, "board", board);
}
try {
  await page.goto(origin);
  await lab.ready();
  await page.locator(".dusk-workshop").waitFor();
  const { id, seats } = await page.evaluate(async () => {
    async function post(path, name) {
      const res = await fetch(path, {
        method: "POST",
        body: JSON.stringify({ name, isPublic: false, installed: [] }),
        headers: { "Content-Type": "application/json" },
      });
      const json = await res.json();
      if (!res.ok) throw Error(json.error);
      return json;
    }
    const { room, token } = await post("/api/rooms", "测试房主");
    localStorage.setItem("nomad:seat:" + room.id, token);
    return (await post("/api/rooms/" + room.id + "/join", "测试队友")).room;
  });
  await scenario(id, seats, "actions");
  await page.setViewportSize({ width: 1376, height: 980 });
  await page.locator(".ipad-events").waitFor();
  const order = page.getByRole("button", { name: "快捷部署", exact: true });
  await order.waitFor();
  const beforeOrder = await page
    .locator(".room-toolbar")
    .getAttribute("data-revision");
  for (const box of await page
    .locator(".ipad-orders button")
    .evaluateAll((nodes) => nodes.map((b) => [b.offsetWidth, b.offsetHeight])))
    assert.ok(Math.min(...box) >= 44, "small order " + box);
  await order.tap();
  const composer = page.locator("dialog[open]").last();
  await composer.locator(".action-button.picked").waitFor();
  assert.ok(
    (await composer.locator(".action-button.picked").innerText()).includes(
      "部署",
    ),
  );
  await picture("quick-deploy");
  await page.keyboard.press("Escape");
  await page.locator("dialog[open]").waitFor({ state: "hidden" });
  assert.equal(
    await page.locator(".room-toolbar").getAttribute("data-revision"),
    beforeOrder,
  );
  console.log("PASS shortcut targets, preview and cancel without submission");
  const offers = page.locator(".ipad-offers button");
  assert.equal(await offers.count(), 6);
  await offers.first().tap();
  await page.locator("dialog[open]").last().waitFor();
  await page.keyboard.press("Escape");
  await page.locator("dialog[open]").waitFor({ state: "hidden" });
  await page.locator(".ipad-events").tap();
  await page.locator(".journal-panel").waitFor();
  await page.keyboard.press("Escape");
  await page.locator(".journal-panel").waitFor({ state: "hidden" });
  console.log("PASS wide market, facility details and recent actions");

  for (const [width, height] of [
    [1024, 768],
    [1194, 834],
    [1366, 1024],
    [834, 1194],
    [600, 800],
  ]) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(450);
    await layout();
    const wide = width >= 1024;
    assert.equal(await page.locator(".ipad-tools").count(), wide ? 1 : 0);
    if (wide) {
      const board = await page.locator(".board-viewport").boundingBox();
      const surface = await page.locator(".board-surface").boundingBox();
      const [w, h] = await page
        .locator(".board-surface")
        .evaluate((e) => e.style.aspectRatio.split("/").map(Number));
      assert.ok(
        Math.abs((surface.width * h) / w - surface.height) < 1,
        "map art aspect ratio",
      );
      for (const name of [".region-influence-toggle", ".ipad-music"]) {
        const box = await page.locator(name).boundingBox();
        assert.ok(box.y + box.height <= board.y + 1, name + " covers board");
      }
      const zones = await page
        .locator(".ipad-tools button[data-zone]")
        .evaluateAll((buttons) =>
          buttons.map((button) => {
            const rect = button.getBoundingClientRect();
            const label = button
              .querySelector(".zone-description")
              .getBoundingClientRect();
            return (
              label.top >= rect.top &&
              label.bottom <= rect.bottom &&
              rect.height >= 44
            );
          }),
        );
      assert.deepEqual(zones, [true, true]);
    }
    await picture(width + "x" + height);
  }
  await page.locator(".phone-menu-toggle").tap();
  await page.locator(".room-toolbar .room-back").waitFor();
  await picture("narrow-menu");
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.locator(".map-dock button").filter({ hasText: "拓荒日志" }).tap();
  await page.locator(".journal-panel").waitFor();
  await picture("journal");
  const search = page.getByLabel("搜索拓荒日志");
  await search.tap();
  await page.keyboard.insertText("测试房主");
  assert.equal(await search.inputValue(), "测试房主");
  await page.keyboard.press("Enter");
  await page.locator(".journal-find output").waitFor();
  assert.notEqual(
    await page.locator(".journal-find output").innerText(),
    "无结果",
  );
  await page.keyboard.press("Escape");
  await page.locator(".journal-panel").waitFor({ state: "hidden" });
  await page
    .locator(".map-dock button")
    .filter({ hasText: "拓荒日志" })
    .click();
  await page.locator(".journal-panel").waitFor();
  await page.keyboard.press("Escape");
  await page.locator(".journal-panel").waitFor({ state: "hidden" });
  console.log("PASS Chinese search, Enter, Escape, touch and mouse");

  await page.setViewportSize({ width: 1376, height: 980 });
  await scenario(id, seats, "select");
  await page.locator(".fan-confirm").waitFor();
  await page.waitForTimeout(450);
  const positions = await page
    .locator(".hand-slot")
    .evaluateAll((cards) =>
      cards.map((el) => el.getBoundingClientRect().toJSON()),
    );
  assert.equal(positions.length, 5);
  for (let i = 1; i < positions.length; i++)
    assert.ok(positions[i].left > positions[i - 1].right, "overlapping cards");
  await picture("select");
  const hand = page.locator(".hand-card.playable").last();
  await hand.tap();
  assert.equal(await hand.getAttribute("aria-pressed"), "true");
  const selected = await hand.getAttribute("aria-label");
  for (const [width, height] of [
    [834, 1194],
    [600, 800],
    [1024, 768],
  ]) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(450);
    const selectedCard = page.locator(".hand-card.playable[aria-pressed=true]");
    assert.equal(await selectedCard.count(), 1);
    assert.equal(await selectedCard.getAttribute("aria-label"), selected);
  }
  console.log("PASS rotation, compact split view, restored selection");
  await page.locator(".fan-confirm .subtle-button").tap();
  await page.locator("dialog[open]").last().waitFor();
  await picture("details");
  await page.locator("dialog[open] .modal-back").last().tap();
  await page.locator("dialog[open]").waitFor({ state: "hidden" });
  await page.waitForTimeout(380);
  assert.ok(
    await page.locator(".fan-confirm").isVisible(),
    "opening details folded the hand",
  );
  await page.locator(".fan-confirm .secondary-button").tap();
  assert.equal(await hand.getAttribute("aria-pressed"), "false");
  // Cancelling can blur the disabled button and fold the fan after 180 ms.
  // Keep this second selection outside the double-tap shortcut interval.
  await page.waitForTimeout(450);
  if ((await page.locator(".fan-confirm").count()) === 0)
    await page.locator(".fan-toggle").tap();
  const reselected = page.locator(".hand-card.playable").last();
  await reselected.tap();
  assert.equal(await reselected.getAttribute("aria-pressed"), "true");
  await page.locator(".fan-confirm .primary-button").tap();
  await page.locator(".fan-confirm").waitFor({ state: "hidden" });
  console.log("PASS role selection, details, cancel, commit");
  await scenario(id, seats, "build");
  await page.locator(".build-picker").waitFor();
  await picture("build");
  // This facility has no follow-up choice, so ending the turn is legal.
  await page
    .getByRole("button", { name: /^选择设施 附属能源设施/ })
    .first()
    .tap();
  await page.locator(".build-city-grid button:not(:disabled)").first().tap();
  await page.locator(".payment-options button").first().tap();
  await picture("pay");
  await page.locator(".commit-tray .primary-button").tap();
  await page.locator(".build-picker").waitFor({ state: "hidden" });
  console.log("PASS building");
  await page
    .getByText(/2 *\/ *12 设施/)
    .first()
    .waitFor();
  await page.waitForTimeout(750);
  await picture("built");
  if (await page.locator(".receipt-window").isVisible())
    await page.getByRole("button", { name: /继续拓荒/ }).tap();
  const beforeEnd = await page
    .locator(".room-toolbar")
    .getAttribute("data-revision");
  await page.locator(".map-dock button").first().tap();
  await page
    .getByRole("button", { name: /结束本轮行动/ })
    .first()
    .tap();
  await picture("end");
  await page.locator(".commit-tray .primary-button").tap();
  await page.locator(".commit-tray").waitFor({ state: "hidden" });
  await page.waitForFunction(
    (rev) => document.querySelector(".room-toolbar")?.dataset.revision !== rev,
    beforeEnd,
  );
  assert.ok(
    Number(await page.locator(".room-toolbar").getAttribute("data-revision")) >
      Number(beforeEnd),
  );
  console.log("PASS end");
  assert.deepEqual(errors, []);
  assert.deepEqual(lab.blocked, []);
} catch (error) {
  console.error(
    errors,
    await page
      .locator("body")
      .innerText()
      .then((text) => text.slice(-600)),
  );
  await picture("failed");
  throw error;
} finally {
  await lab.close();
  await browser.close();
}
