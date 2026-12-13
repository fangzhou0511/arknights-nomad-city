import { test, expect } from "./fixtures/test.ts";
import { RoomStore } from "../../apps/server/src/store.ts";
import { fixture } from "./fixtures/table.ts";

test("物流中枢标出延伸枢纽还剩哪几张、其余是谁建的", async ({ page }, info) => {
  const { id } = await fixture(page, "actions", 2);
  const edit = (change: (game: any) => void) => {
    const store = new RoomStore(process.env.E2E_DATABASE_PATH!);
    try {
      const room = store.get(id)!;
      change(room.game!);
      room.revision++;
      store.save(room);
    } finally {
      store.close();
    }
  };
  edit((game) => {
    game.market[0] = "logistics@0";
    game.extensions = [];
    game.players[1].name = "人机企业家 2";
    // Covered by a later building, it still belongs to its builder.
    game.players[1].built["0"] = {
      cardId: "quarry-red",
      used: false,
      layers: [{ cardId: "extension-yellow", used: false }],
    };
  });
  const openSupply = async () => {
    await page.reload();
    await page
      .getByRole("button", { name: "设施供应与城市样式", exact: true })
      .click();
  };
  await openSupply();
  const card = page.locator(".supply-card", { hasText: "物流中枢" });
  const hubs = card.locator(".hubs-left");
  await expect(hubs).toContainText("延伸枢纽已建完");
  await expect(hubs.locator("li.is-taken")).toHaveCount(3);

  edit((game) => (game.extensions = ["extension-blue", "extension-red"]));
  await openSupply();
  await expect(hubs).toHaveAttribute("aria-label", "延伸枢纽还剩 2 张：蓝、红");
  await expect(page.locator(".hubs-left")).toHaveCount(1);
  // A long name loses its middle; its end tells two bots apart.
  const taken = hubs.locator("li.is-taken");
  await expect(taken).toHaveText(["已建人机…2"]);
  await expect(taken.locator("b")).toHaveCSS("color", "rgb(102, 168, 157)");
  await taken.hover();
  await expect(page.locator(".compact-tip")).toHaveText(
    "黄色已由 人机企业家 2 建走",
  );
  await page.mouse.move(5, 5);
  await expect(page.locator(".compact-tip")).toHaveCount(0);
  await card.screenshot({
    path: `test-results/${info.project.name}-hubs-left.png`,
  });

  // The same in the build steps, once the card is picked.
  await card.getByRole("button", { name: "筹建这座设施 →" }).click();
  await page.getByRole("button", { name: "执行行动 →" }).click();
  await page.getByRole("button", { name: "选择设施 物流中枢" }).click();
  const steps = page.locator(".build-steps .hubs-left");
  await expect(steps.locator("li.is-taken")).toHaveCount(1);
  await page.screenshot({
    path: `test-results/${info.project.name}-hubs-left-build.png`,
  });
});
