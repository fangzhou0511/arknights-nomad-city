import { test, expect } from "./fixtures/test.ts";
import { RoomStore } from "../../apps/server/src/store.ts";
import { applyCommand, projectView } from "../../packages/rules/src/engine.ts";
import type { GameState } from "../../packages/rules/src/types.ts";
import { fixture } from "./fixtures/table.ts";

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

test("区域影响力表在最下层：与采集路线框重叠时被它盖住", async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  const { id } = await fixture(page, "actions", 4);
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
  await expect(route).toBeVisible({ timeout: 20000 });
  const table = page.locator(".region-influence");
  // On a narrow board the toggle sits under the route panel too, so open the
  // table without clicking through it.
  if (!(await table.isVisible()))
    await page
      .getByRole("button", { name: /区域影响力/ })
      .dispatchEvent("click");
  await expect(table).toBeVisible();
  // Lay the table right over the route panel, wherever each was placed.
  const box = (await route.boundingBox())!;
  await table.evaluate((el, b) => {
    const parent = (el as HTMLElement).offsetParent!.getBoundingClientRect();
    Object.assign((el as HTMLElement).style, {
      top: `${b.y - parent.top}px`,
      left: `${b.x - parent.left}px`,
      right: "auto",
    });
  }, box);
  const covered = await page.evaluate(() => {
    const table = document.querySelector(".region-influence")!;
    const route = document.querySelector(".route-panel")!;
    const a = table.getBoundingClientRect(),
      b = route.getBoundingClientRect();
    const points: string[] = [];
    let overlap = 0;
    for (
      let y = Math.max(a.top, b.top) + 4;
      y < Math.min(a.bottom, b.bottom) - 4;
      y += 12
    )
      for (
        let x = Math.max(a.left, b.left) + 4;
        x < Math.min(a.right, b.right) - 4;
        x += 12
      ) {
        overlap++;
        if (table.contains(document.elementFromPoint(x, y)))
          points.push(`${Math.round(x)},${Math.round(y)}`);
      }
    return { overlap, points };
  });
  expect(covered.overlap).toBeGreaterThan(20);
  // Not one overlapping point shows the table above the route panel.
  expect(covered.points).toEqual([]);
  await page.screenshot({
    path: `test-results/${info.project.name}-region-influence-layer.png`,
  });
});
