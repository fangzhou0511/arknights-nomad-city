import { test, expect, type Page } from "./fixtures/test.ts";
import { RoomStore } from "../../apps/server/src/store.ts";
import { fixture } from "./fixtures/table.ts";
import type { GameState } from "../../packages/rules/src/types.ts";

async function scenario(
  page: Page,
  id: string,
  change: (g: GameState) => void,
) {
  const store = new RoomStore(process.env.E2E_DATABASE_PATH!);
  try {
    const room = store.get(id)!;
    change(room.game!);
    room.revision++;
    store.save(room);
  } finally {
    store.close();
  }
  await page.reload();
  await expect(page.locator(".connection")).toContainText("已连接");
}

test("地图左边竖着一条回合轨，标出当前回合、红区回合与终局", async ({
  page,
}, info) => {
  const { id } = await fixture(page, "actions", 3);
  await scenario(page, id, (g) => {
    g.round = 3;
  });
  const rail = page.locator(".round-rail");
  await expect(rail).toBeVisible();
  await expect(rail).toHaveAttribute("aria-label", "回合轨：第 3 / 8 回合");
  await expect(rail.locator("li")).toHaveCount(9);
  await expect(rail.locator('li[aria-current="step"]')).toHaveText("3");
  await expect(rail.locator("li.past")).toHaveCount(2);
  await expect(rail.locator("li.red-start")).toHaveCount(1);

  // It stands at the map's left edge, as tall as the map.
  const map = (await page.locator(".board-surface").boundingBox())!;
  const box = (await rail.boundingBox())!;
  expect(box.x + box.width).toBeLessThanOrEqual(map.x);
  expect(map.x - (box.x + box.width)).toBeLessThan(12);
  expect(Math.abs(box.height - map.height)).toBeLessThan(3);
  await expect(page.locator(".board-surface")).toBeInViewport({ ratio: 0.95 });
  await page.screenshot({ path: info.outputPath("round-rail.png") });
});

test("拓荒结算时点开回合与终局计分，再点一次或点别处都能收起", async ({
  page,
}, info) => {
  const { id } = await fixture(page, "actions", 3);
  await scenario(page, id, (g) => {
    g.round = 8;
    g.phase = "finished";
  });
  const rail = page.locator(".round-rail");
  await expect(rail).toHaveAttribute("aria-label", "回合轨：已到终局");
  await expect(rail.locator('li[aria-current="step"]')).toHaveText("终");

  const sheet = page.locator(".edge-hint-sheet");
  const tab = page.getByRole("button", { name: "回合与终局计分" });
  await tab.click();
  await expect(tab).toHaveAttribute("aria-expanded", "true");
  await page.mouse.move(3, 3);
  await expect(sheet).toBeVisible();
  await page.screenshot({ path: info.outputPath("hints-open.png") });
  // Clicking the tab again closes it, though the tab keeps focus.
  await tab.click();
  await page.mouse.move(3, 3);
  await expect(tab).toBeFocused();
  await expect(sheet).toBeHidden();

  // A press elsewhere closes it too, and so does Esc.
  await tab.click();
  await page.mouse.move(3, 3);
  await expect(sheet).toBeVisible();
  await page.mouse.click(3, 300);
  await expect(sheet).toBeHidden();
  await tab.click();
  await page.mouse.move(3, 3);
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
});

test("改了规则的局，回合轨、尘雾、提示和供应区都按本局的来", async ({
  page,
}, info) => {
  const { id } = await fixture(page, "actions", 3);
  await scenario(page, id, (g) => {
    g.rules = { rounds: 12, supply: 8, redZone: { 3: 9 } };
    g.round = 7;
    while (g.market.length < 8) g.market.push(g.facilityDeck.pop()!);
  });
  const rail = page.locator(".round-rail");
  await expect(rail).toHaveAttribute("aria-label", "回合轨：第 7 / 12 回合");
  await expect(rail.locator("li")).toHaveCount(13);
  await expect(rail.locator("li.red-start")).toHaveText("9");
  await expect(page.locator(".originium-fog")).toHaveAttribute(
    "data-opens-at",
    "9",
  );
  await page.screenshot({ path: info.outputPath("changed-table.png") });
  await page.getByRole("button", { name: /回合与终局计分/ }).click();
  await expect(page.locator(".edge-hint-rules")).toContainText(
    "总回合数 12 回合",
  );
  await page.screenshot({ path: info.outputPath("changed-hints.png") });
});
