import { test, expect } from "./fixtures/test.ts";
import { RoomStore } from "../../apps/server/src/store.ts";
import { applyCommand, projectView } from "../../packages/rules/src/engine.ts";
import type { GameState } from "../../packages/rules/src/types.ts";
import { fixture } from "./fixtures/table.ts";

function read(id: string) {
  const store = new RoomStore(process.env.E2E_DATABASE_PATH!);
  try {
    return store.get(id)!;
  } finally {
    store.close();
  }
}

/** Plays the action phase with deployments until everyone plans a harvest. */
function toHarvest(game: GameState) {
  for (let i = 0; i < 400 && game.parallel?.kind !== "harvest"; i++) {
    const actor = game.decision?.playerId ?? game.players[game.active].id;
    const actions = projectView(game, actor).actions;
    const action = game.decision
      ? actions[0]
      : (actions.find((a) => a.id === "deploy") ??
        actions.find((a) => a.id === "end") ??
        actions[0]);
    game = applyCommand(game, actor, action.command);
  }
  return game;
}

test("采集路线按路费排序且位置固定，免路费的资源点自动选上、可手动撤回", async ({
  page,
}) => {
  const { id } = await fixture(page, "actions", 2);
  const store = new RoomStore(process.env.E2E_DATABASE_PATH!);
  try {
    const room = store.get(id)!;
    room.game = toHarvest(room.game!);
    room.revision++;
    store.save(room);
  } finally {
    store.close();
  }
  await page.reload();
  const route = page.getByRole("region", { name: "地图路线与支付" });
  const buttons = route.locator(".route-target-list button");
  await expect(buttons.first()).toBeVisible();
  const labels = await buttons.allTextContents();
  const cost = (text: string) =>
    /免路费|帮派免路费/.test(text)
      ? 0
      : Number(/路费 (\d+)/.exec(text)?.[1] ?? 99);
  const costs = labels.map(cost);
  expect([...costs].sort((a, b) => a - b)).toEqual(costs);
  const free = labels.filter((t) => cost(t) === 0).length;
  expect(free).toBeGreaterThan(0);
  // Free sites are picked by themselves.
  await expect(route.locator(".route-target-list .picked")).toHaveCount(free);
  const order = (await buttons.allTextContents()).map((t) =>
    t.replace(/^[✓+]\s*/, ""),
  );
  // Dropping one leaves it dropped, and nothing moves.
  await buttons.first().click();
  await expect(route.locator(".route-target-list .picked")).toHaveCount(
    free - 1,
  );
  await page.waitForTimeout(800);
  await expect(route.locator(".route-target-list .picked")).toHaveCount(
    free - 1,
  );
  expect(
    (await buttons.allTextContents()).map((t) => t.replace(/^[✓+]\s*/, "")),
  ).toEqual(order);
  expect(read(id).game!.parallel?.kind).toBe("harvest");
});
