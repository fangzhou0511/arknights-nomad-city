import { test, expect } from "./fixtures/test.ts";
import { RoomStore } from "../../apps/server/src/store.ts";
import { applyCommand, createGame } from "../../packages/rules/src/engine.ts";
import { fixture } from "./fixtures/table.ts";

test("供应叠层的说明文字清晰可读", async ({ page }, info) => {
  const { id } = await fixture(page);
  const store = new RoomStore(process.env.E2E_DATABASE_PATH!);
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
    // A facility stacked on top of another in the supply.
    const top = game.market[0];
    game.oripathy!.marketUnder[top] = ["quarry-yellow@7", "escort@8"];
    room.game = game;
    room.revision++;
    store.save(room);
  } finally {
    store.close();
  }
  await page.reload();
  await page
    .getByRole("button", { name: "设施供应与城市样式", exact: true })
    .click();
  const label = page.locator(".supply-stack > small").first();
  await expect(label).toHaveText("供应叠层 只能建设最上层");
  // Readable on its panel: at least a 4.5 : 1 contrast.
  const ratio = await label.evaluate((el) => {
    const rgb = (v: string) => v.match(/\d+/g)!.slice(0, 3).map(Number);
    const lum = ([r, g, b]: number[]) => {
      const f = (c: number) => {
        c /= 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    };
    const fg = lum(rgb(getComputedStyle(el).color));
    const bg = lum(rgb(getComputedStyle(el.parentElement!).backgroundColor));
    return (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05);
  });
  expect(ratio).toBeGreaterThan(4.5);
  // A plain reading font, not the table's handwriting.
  expect(
    await label.evaluate((el) => getComputedStyle(el).fontFamily),
  ).not.toContain("Nomad Resource Hand");
  // One row per layer, with its face and name; a click shows the card.
  const rows = page.locator(".supply-stack button");
  await expect(rows).toHaveCount(2);
  await expect(rows.first().locator("small")).toHaveText("下层 1");
  await expect(rows.first().locator("img")).toBeVisible();
  await page
    .locator(".supply-card", { has: page.locator(".supply-stack") })
    .screenshot({
      path: `test-results/${info.project.name}-supply-stack.png`,
    });
});
