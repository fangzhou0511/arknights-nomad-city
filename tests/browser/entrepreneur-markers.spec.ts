import { test, expect } from "./fixtures/test.ts";
import { RoomStore } from "../../apps/server/src/store.ts";
import { fixture } from "./fixtures/table.ts";

test("侧栏企业家卡片显示声望、指令、收集标记与剩余帮派影响力", async ({
  page,
}, info) => {
  const { id } = await fixture(page, "actions", 4);
  const store = new RoomStore(process.env.E2E_DATABASE_PATH!);
  try {
    const room = store.get(id)!;
    const setups = [
      { entrepreneur: "thiago", markers: 3, gangSlots: [] },
      { entrepreneur: "agnes", markers: 4, gangSlots: [] },
      { entrepreneur: "pioneer", markers: 2, gangSlots: [] },
      { entrepreneur: "paul", markers: 0, gangSlots: ["A-1:0"] },
    ];
    room.game!.players.forEach((p, i) => {
      p.oripathy = {
        dilemmas: [],
        awards: [],
        blueprint: [],
        ...setups[i],
      };
    });
    room.revision++;
    store.save(room);
  } finally {
    store.close();
  }
  await page.reload();
  const rows = page.locator(".game-sidebar .player-row");
  await expect(rows.nth(0).locator(".entrepreneur-special")).toHaveText(
    "声望 3",
  );
  await expect(rows.nth(1).locator(".entrepreneur-special")).toHaveText(
    "指令 4",
  );
  await expect(rows.nth(2).locator(".entrepreneur-special")).toHaveText(
    "收集标记 2",
  );
  await expect(rows.nth(3).locator(".entrepreneur-special")).toHaveText(
    "帮派影响力 剩 3/4",
  );
  await page.locator(".game-sidebar").screenshot({
    path: `test-results/${info.project.name}-entrepreneur-markers.png`,
  });
});
