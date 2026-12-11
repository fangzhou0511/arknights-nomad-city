import { test, expect, type Page } from "./fixtures/test.ts";
import { RoomStore } from "../../apps/server/src/store.ts";
import { fixture } from "./fixtures/table.ts";
import type { GameState } from "../../packages/rules/src/types.ts";

/** Clear the influence off the board, then put pieces where the test wants them. */
async function seed(
  page: Page,
  id: string,
  edit: (g: GameState, seat: string[]) => void,
) {
  let seat: string[] = [];
  const store = new RoomStore(process.env.E2E_DATABASE_PATH!);
  try {
    const room = store.get(id)!;
    const g = room.game!;
    for (const site of Object.values(g.sites)) site.slots.fill(null);
    // Cities stay on the board (the active seat needs one): C, D, E, B.
    g.players.forEach((p, i) => (p.city = ["C-01", "D-01", "E-01", "B-03"][i]));
    seat = g.players.map((p) => p.id);
    edit(g, seat);
    room.revision++;
    store.save(room);
  } finally {
    store.close();
  }
  await page.reload();
  return seat;
}

/** Docked beside a wide map; behind a button when the map leaves no room. */
async function openPanel(page: Page) {
  const toggle = page.locator(".region-influence-toggle");
  const docked = page.getByRole("complementary", { name: "区域影响力" });
  await expect(toggle.or(docked)).toBeVisible({ timeout: 20000 });
  if (await toggle.isVisible()) await toggle.click();
  const dialog = page.getByRole("dialog", { name: "区域影响力" });
  await expect(docked.or(dialog)).toBeVisible();
  return docked.or(dialog);
}

test("区域影响力表按终局计分统计各区影响力，指向一格在地图上标出该区与该玩家的棋子", async ({
  page,
}, info) => {
  const { id } = await fixture(page, "actions", 3);
  const seat = await seed(page, id, (g, seat) => {
    g.sites["A-01"].slots[0] = seat[0];
    g.sites["A-02"].slots[0] = seat[0];
    g.sites["A-03"].slots[0] = seat[1];
    g.sites["B-01"].slots[0] = seat[0];
    g.sites["B-02"].slots[0] = seat[1];
  });
  const panel = await openPanel(page);
  const row = (region: string) => panel.locator(`tr[data-region="${region}"]`);
  const cell = (region: string, player: string) =>
    row(region).locator(`td[data-player="${player}"]`);
  await expect(cell("A", seat[0])).toHaveText("2");
  await expect(cell("A", seat[1])).toHaveText("1");
  await expect(cell("A", seat[0])).toHaveClass(/is-scorer/);
  await expect(row("A").locator(".region-owner")).toContainText("3 分");
  await expect(cell("B", seat[0])).toHaveClass(/is-tied/);
  await expect(cell("B", seat[1])).toHaveClass(/is-tied/);
  await expect(row("B").locator(".region-owner")).toHaveText("平局");
  await expect(row("B").locator(".region-owner")).toHaveAttribute(
    "aria-label",
    "平局，无人得分",
  );
  // A city parked in a region counts 2, and E scores 4.
  await expect(cell("E", seat[2])).toHaveText("2");
  // The hover text names where the city is parked.
  await expect(cell("E", seat[2])).toHaveAttribute(
    "aria-label",
    /城市 2（E-\d+）/,
  );
  await expect(cell("E", seat[2])).not.toHaveAttribute("title");
  // Resting on the cell shows the same note, styled; leaving hides it.
  await cell("E", seat[2]).hover();
  const tip = page.locator(".region-tip");
  await expect(tip).toBeVisible();
  await expect(tip).toContainText("E 区");
  await expect(tip.locator("li").filter({ hasText: "城市" })).toContainText(
    /E-\d+2/,
  );
  await expect(tip.locator("footer")).toHaveText("合计2");
  await page.screenshot({
    path: `test-results/${info.project.name}-region-tip.png`,
  });
  await page.mouse.move(5, 5);
  await expect(tip).toHaveCount(0);
  await expect(row("E").locator(".region-owner")).toContainText("4 分");

  const map = page.locator("svg[data-region-focus]");
  await expect(map).toHaveCount(0);
  await cell("A", seat[1]).hover();
  await expect(page.locator('svg[data-region-focus="A"]')).toHaveCount(1);
  await expect(page.locator(".region-focus-frame").first()).toBeVisible();
  await expect(page.locator(".influence-piece.region-focus-piece")).toHaveCount(
    1,
  );
  await expect(cell("A", seat[1])).toHaveClass(/is-focus/);
  await cell("A", seat[0]).hover();
  await expect(page.locator(".influence-piece.region-focus-piece")).toHaveCount(
    2,
  );
  await page.screenshot({
    path: `test-results/${info.project.name}-region-influence.png`,
  });
  // Leaving the table clears the map; a click pins the pick.
  await page.mouse.move(5, 5);
  await expect(page.locator("svg[data-region-focus]")).toHaveCount(0);
  await cell("B", seat[1]).click();
  await page.mouse.move(5, 5);
  await expect(page.locator('svg[data-region-focus="B"]')).toHaveCount(1);
  await cell("B", seat[1]).click();
  await page.mouse.move(5, 5);
  await expect(page.locator("svg[data-region-focus]")).toHaveCount(0);
});

test("终局后区域影响力表标出每区的得分者与所得分数", async ({ page }) => {
  const { id } = await fixture(page, "actions", 2);
  const seat = await seed(page, id, (g, seat) => {
    g.sites["F-01"].slots[0] = seat[1];
    g.phase = "finished";
  });
  const panel = await openPanel(page);
  const f = panel.locator('tr[data-region="F"]');
  await expect(f.locator(`td[data-player="${seat[1]}"]`)).toHaveClass(
    /is-scorer/,
  );
  await expect(f.locator(".region-owner")).toContainText("+4");
  await expect(panel.locator("thead")).toContainText("得分");
});

test.describe("宽屏", () => {
  test.use({ viewport: { width: 1920, height: 1080 } });
  test("地图右侧有空位时区域影响力表常驻在空位里，不挡棋盘与缩放栏", async ({
    page,
  }, info) => {
    const { id } = await fixture(page, "actions", 4);
    await seed(page, id, (g, seat) => {
      g.sites["G-01"].slots[0] = seat[3];
    });
    const panel = page.getByRole("complementary", { name: "区域影响力" });
    await expect(panel).toBeVisible({ timeout: 20000 });
    await expect(page.locator(".region-influence-toggle")).toHaveCount(0);
    await expect(panel.locator('tr[data-region="G"]')).toBeVisible();
    // Every column fits: the table is no wider than its panel.
    const table = (await panel.locator("table").boundingBox())!;
    const owner = (await panel
      .locator('tr[data-region="G"] .region-owner')
      .boundingBox())!;
    expect(owner.x + owner.width).toBeLessThanOrEqual(
      table.x + table.width + 1,
    );
    const box = (await panel.boundingBox())!;
    const board = (await page
      .getByRole("group", { name: /拓荒区棋盘/ })
      .boundingBox())!;
    const toolbar = (await page.locator(".board-toolbar").boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(board.x + board.width - 1);
    expect(table.x + table.width).toBeLessThanOrEqual(box.x + box.width + 1);
    expect(box.y).toBeGreaterThanOrEqual(toolbar.y + toolbar.height);
    await page.screenshot({
      path: `test-results/${info.project.name}-region-influence-docked.png`,
    });
  });
});

for (const finished of [false, true]) {
  test.describe(finished ? "宽屏 · 终局" : "宽屏 · 对局中", () => {
    test.use({ viewport: { width: 1920, height: 1080 } });
    test(`点选一格后固定不随指向变化，点别的格切换，点表格以外任意处或按 Esc 取消（${finished ? "终局" : "对局中"}）`, async ({
      page,
    }) => {
      const { id } = await fixture(page, "actions", 2);
      const seat = await seed(page, id, (g, seat) => {
        g.sites["A-01"].slots[0] = seat[0];
        g.sites["F-01"].slots[0] = seat[1];
        if (finished) g.phase = "finished";
      });
      const panel = await openPanel(page);
      const cell = (region: string, player: string) =>
        panel.locator(
          `tr[data-region="${region}"] td[data-player="${player}"]`,
        );
      const focus = page.locator("svg[data-region-focus]");
      // Click a cell: it stays picked after the pointer leaves the table,
      // and pointing at other cells no longer moves it.
      await cell("A", seat[0]).click();
      await cell("F", seat[1]).hover();
      await expect(page.locator('svg[data-region-focus="A"]')).toHaveCount(1);
      await expect(cell("F", seat[1])).not.toHaveClass(/is-focus/);
      await page.mouse.move(5, 5);
      await expect(page.locator('svg[data-region-focus="A"]')).toHaveCount(1);
      await expect(cell("A", seat[0])).toHaveClass(/is-focus/);
      // Clicking another cell moves the pick there.
      await cell("F", seat[1]).click();
      await cell("A", seat[0]).hover();
      await expect(page.locator('svg[data-region-focus="F"]')).toHaveCount(1);
      await cell("A", seat[0]).click();
      await expect(page.locator('svg[data-region-focus="A"]')).toHaveCount(1);
      // A click anywhere else lets it go.
      const side = (await page.locator(".game-sidebar").boundingBox())!;
      await page.mouse.click(
        side.x + side.width / 2,
        side.y + side.height - 40,
      );
      await expect(focus).toHaveCount(0);
      await expect(cell("A", seat[0])).not.toHaveClass(/is-focus/);
      // Clicking inside the table picks another cell, Escape lets it go.
      await cell("F", seat[1]).click();
      await page.mouse.move(5, 5);
      await expect(page.locator('svg[data-region-focus="F"]')).toHaveCount(1);
      await page.keyboard.press("Escape");
      await expect(focus).toHaveCount(0);
    });
  });
}
