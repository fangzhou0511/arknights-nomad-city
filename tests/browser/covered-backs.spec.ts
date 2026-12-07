import { test, expect, type Page } from "./fixtures/test.ts";
import { RoomStore } from "../../apps/server/src/store.ts";
import { fixture } from "./fixtures/table.ts";
import type { GameState } from "../../packages/rules/src/types.ts";

async function seed(page: Page, id: string, edit: (g: GameState) => void) {
  const store = new RoomStore(process.env.E2E_DATABASE_PATH!);
  try {
    const room = store.get(id)!;
    edit(room.game!);
    room.revision++;
    store.save(room);
  } finally {
    store.close();
  }
  await page.reload();
}

test("玩家状态行左侧显示盖放角色牌的卡背，区分普通、罗德岛与流形，不露出牌名", async ({
  page,
}, info) => {
  const { id } = await fixture(page, "actions", 3);
  await seed(page, id, (g) => {
    const [a, b, c] = g.players;
    a.selected = "texas";
    a.revealed = false;
    b.selected = "w";
    b.revealed = false;
    b.coveredFlows = ["o-flow-a"];
    c.selected = "liskarm";
    c.revealed = true;
  });
  const rows = page.locator(".game-sidebar .player-row");
  await expect(rows).toHaveCount(3, { timeout: 20000 });
  const backs = (row: number) => rows.nth(row).locator(".covered-back");
  await expect(backs(0)).toHaveCount(1);
  await expect(backs(0)).toHaveAttribute("data-back", "role");
  await expect(backs(1)).toHaveCount(2);
  await expect(backs(1).nth(0)).toHaveAttribute("data-back", "rhodes");
  await expect(backs(1).nth(1)).toHaveAttribute("data-back", "flow");
  await expect(rows.nth(1).locator(".covered-backs")).toHaveAttribute(
    "aria-label",
    /盖放了 1 张罗德岛特派、1 张流形/,
  );
  // A revealed role is no longer face down.
  await expect(backs(2)).toHaveCount(0);
  // Backs never name the card.
  await expect(rows.nth(1)).not.toContainText("W");
  // Left of the portrait, inside the row, clear of the name and status.
  for (const row of [0, 1]) {
    const back = (await rows.nth(row).locator(".covered-backs").boundingBox())!;
    const portrait = (await rows
      .nth(row)
      .locator(".entrepreneur-portrait")
      .boundingBox())!;
    const name = (await rows
      .nth(row)
      .locator(".entrepreneur-info")
      .boundingBox())!;
    const box = (await rows.nth(row).boundingBox())!;
    expect(back.x + back.width).toBeLessThanOrEqual(portrait.x + 1);
    expect(back.x).toBeGreaterThanOrEqual(box.x);
    expect(back.x + back.width).toBeLessThanOrEqual(name.x);
  }
  await rows.nth(1).screenshot({
    path: `test-results/${info.project.name}-covered-backs.png`,
  });
  await page.locator(".game-sidebar .player-panel").screenshot({
    path: `test-results/${info.project.name}-covered-backs-panel.png`,
  });
});
