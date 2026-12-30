import { test, expect } from "./fixtures/test.ts";
import { RoomStore } from "../../apps/server/src/store.ts";
import { FACILITIES } from "../../packages/rules/src/data.ts";
import { fixture } from "./fixtures/table.ts";

const SMALL = "fan-small-platform";
const LARGE = "fan-large-platform";
const EXPANSION = "fan-city-expansion";

test("同人城市样式：供应窗口、付费采集、额外主要行动与从牌堆建造", async ({
  page,
}, info) => {
  test.setTimeout(90000);
  const { id } = await fixture(page, "actions", 2);
  const store = new RoomStore(process.env.E2E_DATABASE_PATH!);
  try {
    const room = store.get(id)!;
    const g = room.game!;
    const me = g.players[0];
    g.patterns = [SMALL, EXPANSION, LARGE];
    me.claims = [
      { patternId: LARGE, cooldown: 0, uses: 2 },
      { patternId: EXPANSION, cooldown: 0, uses: -1 },
      { patternId: EXPANSION, cooldown: 0, uses: -1 },
    ];
    me.wallet = { rock: 20, ore: 20, iron: 20, prime: 2, cash: 90, score: 10 };
    // Facilities without an entry effect, so one build follows the other.
    g.facilityDeck = FACILITIES.filter(
      (f) =>
        (f.effect === "none" && !f.id.startsWith("extension-")) ||
        f.color === "wild",
    ).flatMap((f) => [`${f.id}@a`, `${f.id}@b`]);
    g.decision = null;
    room.revision++;
    store.save(room);
  } finally {
    store.close();
  }
  await page.reload();
  const shot = (name: string) =>
    page.screenshot({
      path: `test-results/${info.project.name}-fan-pattern-${name}.png`,
      animations: "disabled",
    });
  const confirm = () =>
    page.getByRole("button", { name: "执行行动 →" }).click();

  await page.getByRole("button", { name: "进行行动" }).click();
  const specials = page.locator(".special-action-label");
  await expect(specials).toHaveCount(2);
  await expect(specials.filter({ hasText: "大型采集平台" })).toContainText(
    "剩 2 次",
  );
  await expect(
    specials.filter({ hasText: "城建开拓区（同人）" }),
  ).toContainText("选 2 张非彩色设施");
  await specials.filter({ hasText: "大型采集平台" }).click();
  await shot("large");
  await confirm();
  await page.getByRole("button", { name: /^支付 16 金券/ }).click();
  await shot("payment");
  await page.getByRole("button", { name: /^确认选择/ }).click();
  // The harvest is free, so the one site is chosen already.
  await page.getByRole("button", { name: "核对路费与采集" }).click();
  await page.getByRole("button", { name: /^确认/ }).click();

  // One more main action, a special one included; the role stays shut.
  const expand = specials.filter({ hasText: "城建开拓区（同人）" });
  await page.waitForTimeout(1500);
  if (!(await expand.isVisible()))
    await page.getByRole("button", { name: "进行行动" }).click();
  await expect(specials).toHaveCount(1);
  await expect(page.getByRole("button", { name: "角色策略" })).toHaveCount(0);
  await shot("extra");
  await expand.click();
  await confirm();

  const picker = page.locator(".build-picker");
  for (const step of ["第 1 张，共 2 张", "第 2 张，共 2 张"]) {
    await expect(page.locator(
      "dialog.interaction-window .modal-heading h2, .decision-title",
    )).toContainText(step);
    await expect(picker).toBeVisible();
    await shot(`build-${step[2]}`);
    await picker.locator(".build-card > button:first-child").first().click();
    await picker
      .locator(".build-city-grid button:not(:disabled)")
      .first()
      .click();
    await page.locator(".payment-options button").first().click();
    await page.getByRole("button", { name: /^确认选择/ }).click();
    const placed = page.getByRole("dialog", { name: "设施已落位" });
    await expect(placed).toBeVisible();
    await page.getByRole("button", { name: "继续拓荒" }).click();
    await expect(placed).toHaveCount(0);
  }
  await expect(picker).toHaveCount(0);
  await page
    .getByRole("button", { name: "设施供应与城市样式", exact: true })
    .click();
  const patterns = page.locator(".supply-patterns");
  await patterns.scrollIntoViewIfNeeded();
  await expect(patterns).toContainText("宣告 2 次 · 执行建造 2 张");
  await shot("supply");
});

test("085 的同人样式：付费特殊行动只在付得起时列出，燃烧室只显示宣告效果", async ({
  page,
}, info) => {
  test.setTimeout(90000);
  const { id } = await fixture(page, "actions", 2);
  const store = new RoomStore(process.env.E2E_DATABASE_PATH!);
  try {
    const room = store.get(id)!;
    const g = room.game!;
    g.patterns = [
      "fan-investment-zoning",
      "fan-pioneer-insurance",
      "fan-improved-burner",
    ];
    g.players[0].claims = [
      { patternId: "fan-investment-zoning", cooldown: 0, uses: -1 },
      { patternId: "fan-pioneer-insurance", cooldown: 0, uses: -1 },
      { patternId: "fan-improved-burner", cooldown: 0, uses: -1 },
      { patternId: "fan-improved-burner", cooldown: 0, uses: -1 },
    ];
    // Enough for 产业投资区划 (6) but not 拓荒保障机构 (13).
    g.players[0].wallet = {
      rock: 5,
      ore: 5,
      iron: 5,
      prime: 0,
      cash: 10,
      score: 10,
    };
    g.decision = null;
    room.revision++;
    store.save(room);
  } finally {
    store.close();
  }
  await page.reload();
  const shot = (name: string) =>
    page.screenshot({
      path: `test-results/${info.project.name}-fan-pattern-085-${name}.png`,
      animations: "disabled",
    });

  await page.getByRole("button", { name: "进行行动" }).click();
  const specials = page.locator(".special-action-label");
  await expect(specials).toHaveCount(1);
  await expect(specials).toContainText("产业投资区划");
  await expect(specials).toContainText("付 6 金券");
  await shot("actions");
  await page.keyboard.press("Escape");
  await page
    .getByRole("button", { name: "设施供应与城市样式", exact: true })
    .click();
  const patterns = page.locator(".supply-patterns");
  await patterns.scrollIntoViewIfNeeded();
  await expect(patterns).toContainText("改良动力燃烧室");
  await expect(patterns).toContainText(
    "宣告 2 次 · 城市移动后得 4 金券和 2 个基础资源",
  );
  await shot("supply");
});
