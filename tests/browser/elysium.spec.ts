import { test, expect } from "./fixtures/test.ts";
import { RoomStore } from "../../apps/server/src/store.ts";
import { fixture } from "./fixtures/table.ts";

test("极境策略选项后用图标标出将获得的最少资源", async ({ page }, info) => {
  const { id } = await fixture(page, "actions", 2);
  const store = new RoomStore(process.env.E2E_DATABASE_PATH!);
  try {
    const room = store.get(id)!;
    const me = room.game!.players[0];
    me.selected = "elysium";
    me.wallet = { ...me.wallet, rock: 3, ore: 9, iron: 9 };
    room.revision++;
    store.save(room);
  } finally {
    store.close();
  }
  await page.reload();
  // The only ability link is as tall as the covered card beside it.
  const link = page.getByRole("button", { name: "安排角色能力 →" });
  const strip = page.locator(".selected-role-summary");
  const height = async (l: typeof link) => (await l.boundingBox())!.height;
  expect(await height(link)).toBeCloseTo(
    await height(strip.locator(".selected-role")),
    0,
  );
  await strip.screenshot({ path: info.outputPath("role-link.png") });
  await link.click();
  const strategy = page.locator(".action-button", { hasText: "角色策略" });
  await expect(strategy.locator(".role-gain")).toHaveAttribute(
    "aria-label",
    "获得 4 源岩",
  );
  await expect(strategy.locator(".role-gain .stock-token")).toHaveCount(1);
  await expect(
    page
      .locator(".action-button", { hasText: "角色计谋" })
      .locator(".role-gain"),
  ).toHaveCount(0);
  await page.screenshot({
    path: `test-results/${info.project.name}-elysium.png`,
    animations: "disabled",
  });
});
