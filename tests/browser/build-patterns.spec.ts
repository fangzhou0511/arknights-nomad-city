import { test, expect } from "./fixtures/test.ts";
import { RoomStore } from "../../apps/server/src/store.ts";
import {
  FACILITY_BY_ID,
  PATTERN_BY_ID,
} from "../../packages/rules/src/data.ts";
import { fixture } from "./fixtures/table.ts";

test("建设窗口内可展开本回合可组成的城市样式，并标出建在哪一格", async ({
  page,
}, info) => {
  const { id } = await fixture(page, "actions", 2);
  // A city one facility short of a pattern, with that facility on offer.
  let target = "";
  let missing = "";
  const store = new RoomStore(process.env.E2E_DATABASE_PATH!);
  try {
    const room = store.get(id)!;
    const game = room.game!;
    const me = game.players[0];
    const pattern = game.patterns
      .map((p) => PATTERN_BY_ID[p])
      .find((p) => p && p.level === 1)!;
    target = pattern.name;
    const offered = game.market.map((m) => FACILITY_BY_ID[m.split("@")[0]]);
    const shape = pattern.shape;
    // Anchor the shape at row 0, column 0 of the 4×3 city (cells r*3+c).
    const cells = shape.map(([r, c]) => String(r * 3 + c));
    const [last, ...rest] = shape.map(([, , color], i) => ({
      cell: cells[i],
      color: color.split("|")[0],
    }));
    const byColor = (color: string) =>
      Object.values(FACILITY_BY_ID).find(
        (f) => f.color === color && !f.unique && f.id !== "core",
      )!;
    me.built = {};
    for (const { cell, color } of rest)
      me.built[cell] = { cardId: byColor(color).id, used: false };
    const card =
      offered.find((f) => f.color === last.color) ?? byColor(last.color);
    if (!offered.includes(card)) game.market[0] = `${card.id}@9`;
    missing = String(Number(last.cell) + 1);
    me.wallet = { rock: 50, ore: 50, iron: 50, prime: 5, cash: 99, score: 0 };
    room.revision++;
    store.save(room);
  } finally {
    store.close();
  }
  await page.reload();
  await page.getByRole("button", { name: /行动/ }).first().click();
  await page.getByRole("button", { name: /^建设/ }).click();
  await page.getByRole("button", { name: "执行行动 →" }).click();
  const toggle = page.getByRole("button", { name: /本回合可组成的城市样式/ });
  await expect(toggle).toBeVisible();
  await toggle.click();
  const list = page.getByRole("list", { name: "城市样式核对" });
  await expect(list).toContainText(target);
  await expect(list).toContainText("先选择设施");
  // Pick a facility of the missing colour: the panel names the cell.
  const cards = page.locator(
    ".build-cards .build-card button.picked, .build-cards .build-card button:not(.subtle-button)",
  );
  const count = await cards.count();
  let found = false;
  for (let i = 0; i < count && !found; i++) {
    await cards.nth(i).click();
    const row = list.locator("li", { hasText: target });
    if ((await row.textContent())?.includes(`建在`)) found = true;
  }
  expect(found).toBe(true);
  await expect(list.locator("li", { hasText: target })).toContainText(missing);
  await page.screenshot({
    path: `test-results/${info.project.name}-build-patterns.png`,
    animations: "disabled",
  });
});
