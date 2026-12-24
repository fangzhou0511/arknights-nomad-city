import { test, expect, type Page } from "./fixtures/test.ts";
import { RoomStore } from "../../apps/server/src/store.ts";
import { fixture } from "./fixtures/table.ts";
import { FACILITIES } from "../../packages/rules/src/data.ts";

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
        { round: 5, side: "B", marker: true, used: false },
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
  const hint = page.locator(".dilemma-tip");
  const passive = chips(0).nth(1);
  await expect(passive).not.toHaveAttribute("title", /.+/);
  await passive.hover();
  await expect(hint).toContainText("持续效果");
  await expect(hint).toBeInViewport({ ratio: 1 });
  await page.screenshot({
    path: info.outputPath("dilemma-hint.png"),
    animations: "disabled",
  });
  await passive.click();
  await expect(hint).toHaveCount(0);
  await expect(page.locator(".dilemma-popover")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator(".dilemma-popover")).toHaveCount(0);
  await chips(0).nth(0).hover();
  await expect(hint).toContainText("本回合可使用");
  await chips(1).first().hover();
  await expect(hint).toContainText("本回合已使用");
  await page.mouse.move(0, 0);
  await expect(hint).toHaveCount(0);
  await passive.focus();
  await page.keyboard.press("Tab");
  await expect(hint).toContainText("本回合已使用");
  await page.keyboard.press("Escape");
  await expect(hint).toHaveCount(0);
  // The special counter says what it is for.
  await expect(
    rows.nth(1).locator(".entrepreneur-special span").first(),
  ).toHaveAttribute("aria-label", /指令.*支付 2 指令/);

  // The action window: entrepreneur skills apart from main and quick actions.
  await page.getByRole("button", { name: "进行行动", exact: true }).click();
  const window = page.getByRole("dialog", { name: "行动安排", exact: true });
  await expect(window).toBeVisible();
  await page.waitForTimeout(600);
  const expert = page.locator('.action-button[data-action-kind="expert"]');
  await expect(expert).toHaveCount(1);
  await expect(expert).toContainText("马丁 · 技术与拓荒");
  await expect(expert.locator(".skill-way")).toHaveText("主要行动");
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
  const card = dossier.getByAltText("第 5 回合 B 方案牌面");
  await expect(card).toHaveAttribute("src", /^blob:/);
  const src = await card.getAttribute("src");
  expect(
    await card.evaluate(async (img: HTMLImageElement) => {
      await img.decode();
      return img.naturalWidth;
    }),
  ).toBe(1200);
  await card.click();
  const enlarged = page.locator(`img[src="${src}"]`).last();
  await expect(page.locator(`img[src="${src}"]`)).toHaveCount(2);
  await enlarged.screenshot({
    path: `test-results/${info.project.name}-task-force.png`,
  });
  await page.keyboard.press("Escape");
  await expect(dossier.getByRole("button", { name: /去使用/ })).toHaveCount(0);
  await expect(dossier.locator(".dossier-counter-note").first()).toContainText(
    "支付 2 指令",
  );
});

test("艾格尼丝的战术：同一战术的两种用法并排，主要在左、快速在右，按钮里第二行写明用法与代价", async ({
  page,
}, info) => {
  const { id } = await fixture(page, "actions", 2);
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
    g.round = 7;
    g.players[0].wallet.prime = 2;
    g.players[0].wallet.ore = 4;
    g.players[0].oripathy = {
      awards: [],
      blueprint: [],
      gangSlots: [],
      entrepreneur: "agnes",
      markers: 3,
      dilemmas: [
        { round: 1, side: "A", marker: true, used: false },
        { round: 3, side: "B", marker: true, used: false },
        { round: 7, side: "B", marker: true, used: false },
      ],
    };
    room.revision++;
    store.save(room);
  } finally {
    store.close();
  }
  await page.reload();
  await page.getByRole("button", { name: "进行行动", exact: true }).click();
  await expect(
    page.getByRole("dialog", { name: "行动安排", exact: true }),
  ).toBeVisible();
  await page.waitForTimeout(600);
  const skill = (name: RegExp) =>
    page.locator(".action-row").filter({
      has: page.locator('.action-button[data-action-kind="expert"]', {
        hasText: name,
      }),
    });
  for (const tactic of ["1A", "3B"]) {
    const main = skill(new RegExp(`战术 ${tactic}.*另得 10 金券`));
    const quick = skill(new RegExp(`战术 ${tactic}.*付 2 指令`));
    const m = (await main.boundingBox())!;
    const q = (await quick.boundingBox())!;
    expect(Math.abs(m.y - q.y)).toBeLessThan(2);
    expect(m.x).toBeLessThan(q.x);
    // The effect on top, the way and its cost on a line of their own.
    await expect(main.locator(".skill-way")).toHaveText(
      "主要行动 · 另得 10 金券",
    );
    await expect(quick.locator(".skill-way")).toHaveText(
      "快速行动 · 付 2 指令",
    );
    await expect(main.locator(".skill-label")).not.toContainText("（");
  }
  await expect(skill(/连续城市移动/).locator(".skill-way")).toHaveText(
    "主要行动",
  );
  // Coloured like the main and quick action sections above.
  const colour = (row: ReturnType<typeof skill>) =>
    row.locator(".skill-way").evaluate((e) => getComputedStyle(e).color);
  const section = (kind: string) =>
    page
      .locator(`.action-button[data-action-kind="${kind}"]`)
      .first()
      .evaluate((e) => getComputedStyle(e).borderLeftColor);
  expect(await colour(skill(/战术 1A.*另得 10 金券/))).toBe(
    await section("main"),
  );
  expect(await colour(skill(/战术 1A.*付 2 指令/))).not.toBe(
    await colour(skill(/战术 1A.*另得 10 金券/)),
  );
  await page
    .locator(".action-row")
    .filter({ hasText: "连续城市移动" })
    .scrollIntoViewIfNeeded();
  await page.screenshot({
    path: `test-results/${info.project.name}-agnes-tactics.png`,
  });
});

test("城市拼出样式但标记用完时，行动窗口说明为什么不能宣告；腾出标记后宣告出现、说明消失", async ({
  page,
}) => {
  const { id } = await fixture(page, "actions", 2);
  const seed = (free: number) => {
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
      g.round = 7;
      g.patterns = ["outpost", ...g.patterns.filter((v) => v !== "outpost")];
      const me = g.players[0];
      const card = (color: string) =>
        FACILITIES.find((c) => c.color === color)!.id;
      // 拓荒者据点: a blue facility, and a yellow one down and to its right.
      me.built = {
        "0": { cardId: card("blue"), used: false },
        "4": { cardId: card("yellow"), used: false },
      };
      me.claims = [];
      me.enterprise = {};
      me.persistent = [];
      me.oripathy = {
        awards: [],
        blueprint: [],
        gangSlots: [],
        entrepreneur: "agnes",
        markers: 2,
        dilemmas: [{ round: 1, side: "A", marker: true, used: false }],
      };
      const onBoard = Object.values(g.sites).reduce(
        (n, s) => n + s.slots.filter((v) => v === me.id).length,
        0,
      );
      me.tokenLimit = onBoard + 2 + 1 + free;
      room.revision++;
      store.save(room);
    } finally {
      store.close();
    }
  };
  seed(0);
  await page.reload();
  await page.getByRole("button", { name: "进行行动", exact: true }).click();
  const note = page.locator(".declare-blocked");
  await expect(note).toContainText("已拼出「拓荒者据点」，但暂时不能宣告");
  await expect(note).toContainText("支付指令会把标记退回手里");
  await page.waitForTimeout(500);
  await page.screenshot({ path: "test-results/edge-1366-declare-blocked.png" });
  await expect(
    page.locator(".action-button", { hasText: "宣告 · 拓荒者据点" }),
  ).toHaveCount(0);

  seed(1);
  await page.reload();
  await page.getByRole("button", { name: "进行行动", exact: true }).click();
  await expect(
    page.locator(".action-button", { hasText: "宣告 · 拓荒者据点" }),
  ).toBeVisible();
  await expect(note).toHaveCount(0);
});
