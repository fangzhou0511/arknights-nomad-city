import { test, expect } from "./fixtures/test.ts";
import { RoomStore } from "../../apps/server/src/store.ts";
import { fixture } from "./fixtures/table.ts";
import { applyCommand } from "../../packages/rules/src/engine.ts";

test("建造时设施很多，选了列表靠下的设施后，城市格和付款方式仍在眼前，不用往回翻", async ({
  page,
}, info) => {
  const { id } = await fixture(page, "actions", 2);
  const store = new RoomStore(process.env.E2E_DATABASE_PATH!);
  try {
    const room = store.get(id)!;
    let g = room.game!;
    const me = g.players[0].id;
    // A supply as long as Martin's with blueprints: far more than one screen.
    g.market = [...g.market, ...g.facilityDeck.splice(0, 14)];
    g.players[0].wallet = {
      rock: 30,
      ore: 30,
      iron: 30,
      prime: 5,
      cash: 200,
      score: 0,
    };
    g = applyCommand(g, me, { type: "main", action: "build" });
    room.game = g;
    room.revision++;
    store.save(room);
  } finally {
    store.close();
  }
  await page.reload();
  const picker = page.locator(".build-picker");
  await expect(picker).toBeVisible({ timeout: 20000 });
  const cards = picker.locator(".build-card > button:first-child");
  expect(await cards.count()).toBeGreaterThan(12);
  // Before a card is chosen, the city is there and says what comes next.
  await expect(picker.locator(".build-steps-hint")).toBeVisible();
  await expect(picker.locator(".build-city-grid")).toBeVisible();

  const last = cards.last();
  await last.scrollIntoViewIfNeeded();
  await last.click();
  const grid = picker.locator(".build-city-grid");
  await expect(grid).toBeInViewport();
  await grid.locator("button:not(:disabled)").first().click();
  const payment = picker.locator(".payment-options button").first();
  await expect(payment).toBeInViewport();
  // The city sits beside the cards, not below the whole list.
  const cardBox = (await picker.locator(".build-cards").boundingBox())!;
  const gridBox = (await grid.boundingBox())!;
  expect(gridBox.x).toBeGreaterThanOrEqual(cardBox.x + cardBox.width - 1);
  await page.screenshot({
    path: info.outputPath("build-picker-long.png"),
    animations: "disabled",
  });
  await payment.click();
  // Scrolled down to the pattern list, the steps column stays above it
  // instead of sticking over it.
  const patterns = picker.locator(".build-patterns");
  await patterns.scrollIntoViewIfNeeded();
  const steps = (await picker.locator(".build-steps").boundingBox())!;
  const listed = (await patterns.boundingBox())!;
  expect(steps.y + steps.height).toBeLessThanOrEqual(listed.y + 1);
  await expect(page.locator(".commit-tray strong")).not.toHaveText(
    "选择设施 → 城市格 → 付款方式",
  );
});
