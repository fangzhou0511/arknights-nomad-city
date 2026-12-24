import { catalogue } from "../../apps/web/src/diy.ts";
import { test, expect } from "./fixtures/test.ts";
import { fixture } from "./fixtures/table.ts";
import { RoomStore } from "../../apps/server/src/store.ts";
import { createGame, applyCommand } from "../../packages/rules/src/engine.ts";

// MOD rooms admit only browsers that installed the cards (v0.32.0).
test.beforeEach(async ({ page }) => {
  await page.addInitScript(
    (pack) => localStorage.setItem("nomad:diy:1", JSON.stringify([pack])),
    catalogue,
  );
});

test("巴别塔 · 锁定提示、私密库存与持有人设施入口", async ({ page }, info) => {
  const { id } = await fixture(page, "actions", 3);
  const store = new RoomStore(process.env.E2E_DATABASE_PATH!);
  try {
    const room = store.get(id)!;
    room.fanCards = ["company-babel"];
    room.expansion = true;
    let g = createGame(room.seats, {
      seed: 42,
      expansion: true,
      fanCards: room.fanCards,
    });
    while (g.decision)
      g = applyCommand(g, g.decision.playerId, {
        type: "choose",
        optionId: g.decision.options[0].id,
      });
    if (!g.activeEnterprises.includes("fan-babel"))
      g.activeEnterprises[0] = "fan-babel";
    for (const v of g.players) v.enterprise["fan-babel"] = 1;
    g.players[0].hand.unshift("fan-babel-amiya");
    g.regionWarnings = [
      {
        role: "fan-babel-logos",
        owner: g.players[0].id,
        region: g.board.nodes[0].region,
      },
    ];
    g.active = g.first = 0;
    room.game = g;
    room.revision++;
    store.save(room);
    await page.reload();
    await expect(page.locator(".region-warning").first()).toBeAttached();
    await page.getByRole("button", { name: "合作企业", exact: true }).click();
    await page.getByRole("button", { name: "查看巴别塔企业板" }).click();
    await expect(page.locator(".enterprise-track")).toContainText(
      "第 4 回合开放",
    );
    await expect(page.locator(".enterprise-track")).not.toContainText("未来");
    await page.screenshot({ path: info.outputPath("babel.png") });
    await page.keyboard.press("Escape");
    await page
      .locator(".hand-detail[aria-label*='阿米娅·巴别塔']")
      .evaluate((el: HTMLElement) => el.click());
    await expect(page.locator(".related-facilities summary")).toHaveCount(3);
    await page.locator(".related-facilities summary").first().click();
    await expect(page.locator(".related-facilities img").first()).toBeVisible();
    await page.screenshot({ path: info.outputPath("future.png") });
  } finally {
    store.close();
  }
});
