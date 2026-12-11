import { test, expect } from "./fixtures/test.ts";
import { RoomStore } from "../../apps/server/src/store.ts";
import { fixture } from "./fixtures/table.ts";

test("拓荒指挥中枢：使用后行动窗口留在其余主要行动上，日志写明使用了哪个样式", async ({
  page,
}, info) => {
  const { id } = await fixture(page, "actions", 2);
  const store = new RoomStore(process.env.E2E_DATABASE_PATH!);
  try {
    const room = store.get(id)!;
    const g = room.game!;
    const me = g.players[0];
    me.claims = [{ patternId: "command-center", cooldown: 0, uses: 2 }];
    if (!g.patterns.includes("command-center"))
      g.patterns.push("command-center");
    g.decision = null;
    room.revision++;
    store.save(room);
  } finally {
    store.close();
  }
  await page.reload();
  await page.getByRole("button", { name: "进行行动" }).click();
  await page
    .locator(".special-action-label")
    .filter({ hasText: "拓荒指挥中枢" })
    .click();
  await page.getByRole("button", { name: "执行行动 →" }).click();

  // The window comes back on the main actions still open, not only the map.
  const build = page.getByRole("button", { name: /建设/ }).first();
  await expect(build).toBeVisible();
  await expect(page.locator(".special-action-label")).toHaveCount(0);
  await page.screenshot({
    path: `test-results/${info.project.name}-command-center-next.png`,
  });
  await page.keyboard.press("Escape");
  await expect(page.locator(".map-decision-title")).toContainText(
    "还可执行 1 次主要行动",
  );
  await page.getByRole("button", { name: "拓荒日志" }).click();
  await expect(
    page.locator(".journal-entry").filter({ hasText: "拓荒指挥中枢" }),
  ).toContainText("使用 特殊行动 · 拓荒指挥中枢");
});
