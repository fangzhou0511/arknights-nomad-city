import { test, expect, type Page } from "./fixtures/test.ts";
import { RoomStore } from "../../apps/server/src/store.ts";
import { fixture } from "./fixtures/table.ts";

/** Martin for this seat, Agnes for the friend, with a few dilemmas taken. */
async function seedExperts(page: Page, id: string) {
  const store = new RoomStore(process.env.E2E_DATABASE_PATH!);
  try {
    const room = store.get(id)!;
    const g = room.game!;
    g.oripathy = {
      expert: true,
      entrepreneurs: [],
      security: [],
      contracts: [],
      awards: [],
      flows: [],
      lock: null,
      gavial: null,
      turn: 0,
      marketUnder: {},
    };
    g.round = 6;
    const base = { awards: [], blueprint: [], gangSlots: [] };
    g.players[0].oripathy = {
      ...base,
      entrepreneur: "martin",
      markers: 0,
      dilemmas: [
        { round: 1, side: "A", marker: true, used: false },
        { round: 3, side: "A", marker: false, used: false },
        { round: 5, side: "A", marker: true, used: true },
      ],
    };
    g.players[1].oripathy = {
      ...base,
      entrepreneur: "agnes",
      markers: 3,
      dilemmas: [
        { round: 1, side: "A", marker: true, used: true },
        { round: 3, side: "B", marker: true, used: false },
      ],
    };
    room.revision++;
    store.save(room);
  } finally {
    store.close();
  }
  await page.reload();
}

test("抉择牌标出可用、已使用与持续效果，自己可用的牌能在档案里直接发动，别人的使用情况在侧栏可见", async ({
  page,
}, info) => {
  const { id } = await fixture(page, "actions", 2);
  await seedExperts(page, id);
  // Sidebar: everyone's dilemmas, with a glyph beside the colour.
  const rows = page.locator(".game-sidebar .player-row");
  const chips = (row: number) => rows.nth(row).locator(".dilemma-chip");
  await expect(chips(0)).toHaveCount(3, { timeout: 20000 });
  await expect(chips(0).nth(0)).toHaveAttribute("data-state", "ready");
  await expect(chips(0).nth(0)).toHaveText("1A●");
  await expect(chips(0).nth(1)).toHaveAttribute("data-state", "passive");
  await expect(chips(0).nth(2)).toHaveAttribute("data-state", "used");
  await expect(chips(1).nth(0)).toHaveText("1A✓");
  await expect(rows.nth(1).locator(".dilemma-strip")).toHaveAttribute(
    "aria-label",
    /第 1 回合 A 本回合已使用，第 3 回合 B 本回合可使用/,
  );
  // The special counter says what it is for.
  await expect(
    rows.nth(1).locator(".entrepreneur-special span").first(),
  ).toHaveAttribute("title", /指令/);

  // The action window: entrepreneur skills apart from main and quick actions.
  await page.getByRole("button", { name: "进行行动", exact: true }).click();
  const window = page.getByRole("dialog", { name: "行动安排", exact: true });
  await expect(window).toBeVisible();
  await page.waitForTimeout(600);
  const expert = page.locator('.action-button[data-action-kind="expert"]');
  await expect(expert).toHaveCount(1);
  await expect(expert).toContainText("马丁 · 技术与拓荒");
  await expect(expert.locator(".action-kind-tag")).toHaveText(
    "企业家技能 · 主要",
  );
  await expect(
    page.locator('.action-section-title[data-action-kind="main"]'),
  ).toHaveText("主要行动");
  await expect(
    page.locator('.action-section-title[data-action-kind="expert"]'),
  ).toContainText("企业家技能");
  const colours = await page
    .locator(".action-button[data-action-kind]")
    .evaluateAll((all) => [
      ...new Set(all.map((el) => getComputedStyle(el).borderLeftColor)),
    ]);
  expect(colours.length).toBeGreaterThanOrEqual(2);
  await page.screenshot({
    path: `test-results/${info.project.name}-action-kinds.png`,
  });
  await page.keyboard.press("Escape");

  // The dossier: state on each card, and a button for what can be used now.
  await page.getByRole("button", { name: /感染者档案/ }).click();
  const dossier = page.getByRole("dialog", { name: /企业家档案/ });
  const slot = (state: string) =>
    dossier.locator(`.dossier-decision-slot[data-dilemma-state="${state}"]`);
  await expect(slot("ready")).toContainText("本回合可使用");
  await expect(slot("used")).toContainText("本回合已使用");
  await expect(slot("used").locator(".dossier-used-stamp")).toBeVisible();
  await expect(slot("passive")).toContainText("持续效果");
  await expect(
    dossier.locator(".dossier-counter-note.is-general"),
  ).toBeVisible();
  const use = slot("ready").getByRole("button", { name: /去使用/ });
  await expect(use).toContainText("马丁 · 技术与拓荒");
  await expect(use).toContainText("主要行动");
  await page.screenshot({
    path: `test-results/${info.project.name}-dilemma-dossier.png`,
  });
  await use.click();
  await expect(dossier).toHaveCount(0);
  await expect(
    page.locator('.action-button[data-action-kind="expert"]'),
  ).toHaveAttribute("aria-pressed", "true");

  // Another player's dossier shows their states but no use buttons.
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: /感染者档案/ }).click();
  await dossier.getByRole("button", { name: /拓荒朋友 1/ }).click();
  await expect(slot("used")).toHaveCount(1);
  await expect(dossier.getByRole("button", { name: /去使用/ })).toHaveCount(0);
  await expect(dossier.locator(".dossier-counter-note").first()).toContainText(
    "支付 2 指令",
  );
});
