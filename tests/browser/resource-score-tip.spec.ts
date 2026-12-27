import { test, expect } from "./fixtures/test.ts";
import { RoomStore } from "../../apps/server/src/store.ts";
import { fixture } from "./fixtures/table.ts";

test("悬停资源储备显示终局换分规则、各资源现得分数与下一分还差多少", async ({
  page,
}, info) => {
  const { id } = await fixture(page, "actions", 2);
  const store = new RoomStore(process.env.E2E_DATABASE_PATH!);
  try {
    const room = store.get(id)!;
    const me = room.game!.players[0];
    me.wallet = { ...me.wallet, rock: 19, ore: 19, iron: 26, prime: 12 };
    room.revision++;
    store.save(room);
  } finally {
    store.close();
  }
  await page.reload();
  const tray = page.getByRole("region", { name: "我的资源配件盘" });
  const tip = page.getByRole("tooltip");
  await expect(tip).toHaveCount(0);
  await tray.hover();
  await expect(tip).toBeVisible();
  for (const selector of [
    "strong",
    "p",
    "thead th",
    "tbody th",
    "tbody td",
    ".resource-score-total b",
  ]) {
    await expect(tip.locator(selector).first()).toHaveCSS(
      "font-family",
      /Nomad Resource Hand/,
    );
  }
  await expect(tip).toContainText("源岩每 9 个计 1 分");
  const row = (resource: string) =>
    tip.locator(`tr[data-resource=${resource}]`);
  await expect(row("rock")).toContainText("19");
  await expect(row("rock")).toContainText("2 分");
  await expect(row("rock")).toContainText("还差 8 个");
  await expect(row("ore")).toContainText("还差 5 个");
  await expect(row("iron")).toContainText("4 分");
  await expect(row("iron")).toContainText("还差 4 个");
  await expect(row("prime")).toContainText("12 分");
  await expect(tip.locator(".resource-score-total")).toHaveText(
    "资源合计 20 分",
  );
  // Fully on screen, beside the tray rather than over it.
  const box = (await tip.boundingBox())!;
  const viewport = page.viewportSize()!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
  const trayBox = (await tray.boundingBox())!;
  expect(
    box.x + box.width <= trayBox.x || box.x >= trayBox.x + trayBox.width,
  ).toBe(true);
  await page.screenshot({
    path: `test-results/${info.project.name}-resource-score-tip.png`,
  });
  // Gone once the pointer leaves.
  await page.mouse.move(5, 5);
  await expect(tip).toHaveCount(0);
});
