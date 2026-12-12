import { test, expect } from "./fixtures/test.ts";
import { RoomStore } from "../../apps/server/src/store.ts";
import { applyCommand, createGame } from "../../packages/rules/src/engine.ts";
import { FACILITY_BY_ID } from "../../packages/rules/src/data.ts";
import { fixture } from "./fixtures/table.ts";

test("马丁建设选城市格时，已经叠建过的格子标出层数并写明下层设施", async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  const { id } = await fixture(page);
  const store = new RoomStore(process.env.E2E_DATABASE_PATH!);
  // A stacked build needs more points than the facility it covers.
  const plain = Object.values(FACILITY_BY_ID)
    .filter((v) => !/^(o-|extension-|core$)/.test(v.id))
    .sort((a, b) => a.points - b.points)
    .map((v) => v.id);
  const [single, top, below] = plain;
  const best = plain.at(-1)!;
  try {
    const room = store.get(id)!;
    let game = createGame(room.seats, {
      oripathy: true,
      expert: true,
      seed: 42,
    });
    while (game.phase !== "actions")
      game = applyCommand(game, game.decision!.playerId, {
        type: "choose",
        optionId: game.decision!.options[0].id,
      });
    const me = game.players.find((p) => p.id === room.seats[0].id)!;
    me.oripathy!.entrepreneur = "martin";
    me.city = "B-01";
    me.wallet = {
      rock: 30,
      ore: 30,
      iron: 30,
      prime: 5,
      cash: 200,
      score: 0,
    };
    me.built = {
      0: { cardId: single, used: false },
      9: { cardId: top, used: true, layers: [{ cardId: below, used: false }] },
    };
    // It also takes one of your influence off the map.
    game.sites["A-1"].slots[0] = me.id;
    game.market = [best];
    game.active = game.players.indexOf(me);
    game.mainDone = false;
    room.game = applyCommand(game, me.id, { type: "main", action: "build" });
    room.revision++;
    store.save(room);
  } finally {
    store.close();
  }
  await page.reload();
  const picker = page.locator(".build-picker");
  await expect(picker).toBeVisible({ timeout: 20000 });
  await picker.locator(".build-card > button:first-child").first().click();
  const cells = picker.locator(".build-city-grid button");
  await expect(cells.nth(9).locator(".stacked-label")).toHaveText("已叠 2 层");
  await expect(cells.nth(9)).toHaveAccessibleName(
    new RegExp(`已叠建 2 层，下层${FACILITY_BY_ID[below].name}`),
  );
  await expect(picker.locator(".stacked-label")).toHaveCount(1);
  await expect(picker.locator(".stacked-hint")).toContainText(
    `10 号格「${FACILITY_BY_ID[top].name}」下面压着「${FACILITY_BY_ID[below].name}」`,
  );
  // The three labels of one cell never cover each other.
  await expect(cells.nth(0).locator(".overbuild-label")).toHaveText("可叠建");
  const boxes = await cells
    .nth(9)
    .locator(".declared-label, .stacked-label, .overbuild-label")
    .evaluateAll((all) =>
      all.map((el) => {
        const { left, right, top, bottom } = el.getBoundingClientRect();
        return { left, right, top, bottom };
      }),
    );
  for (const [i, a] of boxes.entries())
    for (const b of boxes.slice(i + 1))
      expect(
        a.right <= b.left ||
          b.right <= a.left ||
          a.bottom <= b.top ||
          b.bottom <= a.top,
      ).toBe(true);
  await page.screenshot({
    path: info.outputPath("build-stacked.png"),
    animations: "disabled",
  });
});
