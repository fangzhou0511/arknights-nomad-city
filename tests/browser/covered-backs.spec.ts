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
  await expect(rows.nth(1).locator(".role-slot")).toHaveAttribute(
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
test("盖放流形丙又额外盖放流形甲时，右下角一条不压住手牌，能力按钮不折行", async ({
  page,
}, info) => {
  const { id } = await fixture(page, "actions", 3);
  await seed(page, id, (g) => {
    const a = g.players[0];
    a.selected = "o-flow-c";
    a.revealed = false;
    a.coveredFlows = ["o-flow-a"];
  });
  const strip = page.locator(".fan-hand .selected-role-summary");
  await expect(strip.locator(".selected-role")).toHaveCount(2);
  // Both Flows look alike: face up, in the Flow colour.
  await expect(strip.locator(".selected-role.covered-flow")).toHaveCount(2);
  await expect(strip.locator(".selected-role").first()).toContainText(
    "秘密盖放 · 流形",
  );
  await expect(strip.locator(".selected-role img").first()).toHaveAttribute(
    "src",
    /1091/,
  );
  const links = strip.locator(".role-ability-link");
  await expect(links).toHaveCount(2);
  for (const box of await links.evaluateAll((els) =>
    els.map((e) => e.getBoundingClientRect().height),
  ))
    expect(box).toBeLessThan(24);
  const s = (await strip.boundingBox())!;
  for (const card of await page.locator(".fan-hand .hand-lift").all()) {
    const c = (await card.boundingBox())!;
    const overlaps =
      c.x < s.x + s.width &&
      s.x < c.x + c.width &&
      c.y < s.y + s.height &&
      s.y < c.y + c.height;
    expect(overlaps).toBe(false);
  }
  await strip.screenshot({
    path: info.outputPath("covered-flows.png"),
  });
  const tip = strip.getByRole("tooltip");
  for (const card of await strip.locator(".selected-role").all()) {
    const name = await card.locator("strong").innerText();
    await card.hover();
    await expect(tip.locator("img")).toHaveAttribute("alt", name);
    await expect(tip.locator("p")).toHaveCount(2);
  }
  await links.first().hover();
  await expect(tip).toHaveCount(0);
});
