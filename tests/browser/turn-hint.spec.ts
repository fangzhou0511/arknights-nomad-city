import { test, expect } from "./fixtures/test.ts";
import { RoomStore } from "../../apps/server/src/store.ts";
import { fixture } from "./fixtures/table.ts";

test("轮到自己时，地图提示写明还能做主要行动和特殊行动，不只说放置影响力", async ({
  page,
}, info) => {
  const { id } = await fixture(page, "actions", 2);
  const store = new RoomStore(process.env.E2E_DATABASE_PATH!);
  try {
    const room = store.get(id)!;
    const g = room.game!;
    g.players[0].claims = [
      { patternId: "command-center", cooldown: 0, uses: 2 },
    ];
    if (!g.patterns.includes("command-center"))
      g.patterns.push("command-center");
    g.decision = null;
    room.revision++;
    store.save(room);
  } finally {
    store.close();
  }
  await page.reload();
  const title = page.locator(".map-prompt .map-decision-title");
  await expect(title).toContainText("可以行动了：主要、特殊");
  await expect(title).toContainText("点地图高亮处可直接放影响力");
  await expect(title).not.toHaveText("点击地图高亮位置，放置影响力");
  await page.locator(".map-prompt").screenshot({
    path: `test-results/${info.project.name}-turn-hint.png`,
  });
});
