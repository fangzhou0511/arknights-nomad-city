import { test, expect } from "./fixtures/test.ts";
import { RoomStore } from "../../apps/server/src/store.ts";
import { fixture } from "./fixtures/table.ts";

test("同人设施：人工海滩减价、黑市购买、写字楼提升企业、城防炮移除、商贸大街买卖", async ({
  page,
}, info) => {
  test.setTimeout(90000);
  const { id } = await fixture(page, "actions", 2);
  const store = new RoomStore(process.env.E2E_DATABASE_PATH!);
  try {
    const room = store.get(id)!;
    const g = room.game!;
    const me = g.players[0];
    g.market = [
      "fan-office-tower-blue@t",
      "fan-office-tower-red@t",
      "fan-black-market@t",
      "fan-city-cannon@t",
      "fan-command-annex@t",
      "fan-artificial-beach@t",
      "fan-trade-street@t",
    ];
    g.mainRemaining = 5;
    g.expansion = true;
    room.expansion = true;
    g.activeEnterprises = ["rhine", "bank", "rhodes", "heide"];
    for (const p of g.players)
      p.enterprise = { rhine: 0, bank: 0, rhodes: 0, heide: 0 };
    me.built = {
      "7": { cardId: "core", used: false },
      "4": { cardId: "camp", used: false },
    };
    me.wallet = { rock: 9, ore: 9, iron: 9, prime: 2, cash: 99, score: 10 };
    const sites = Object.values(g.sites).filter((v) => v.slots.length);
    for (const site of sites.slice(0, 3)) site.slots[0] = g.players[1].id;
    g.decision = null;
    room.revision++;
    store.save(room);
  } finally {
    store.close();
  }
  await page.reload();
  const shot = (name: string) =>
    page.screenshot({
      path: `test-results/${info.project.name}-fan-facility-${name}.png`,
      animations: "disabled",
    });
  const picker = page.locator(".build-picker");
  const payments = page.locator(".payment-options button");
  const title = page.locator(".decision-title");
  const confirm = page.getByRole("button", { name: /^确认选择/ });
  const build = async (name: string, shown?: () => Promise<void>) => {
    const action = page.getByRole("button", { name: /^建设/ });
    await page.waitForTimeout(800);
    if (!(await action.isVisible()))
      await page.getByRole("button", { name: "进行行动" }).click();
    await action.click();
    await page.getByRole("button", { name: "执行行动 →" }).click();
    await expect(picker).toBeVisible();
    await picker
      .locator(".build-card")
      .filter({ hasText: name })
      .first()
      .locator("button")
      .first()
      .click();
    await picker
      .locator(".build-city-grid button:not(:disabled)")
      .first()
      .click();
    await shown?.();
    await payments.last().click();
    await confirm.click();
    const placed = page.getByRole("dialog", { name: "设施已落位" });
    await expect(placed).toBeVisible();
    await page.getByRole("button", { name: "继续拓荒" }).click();
    await expect(placed).toHaveCount(0);
  };

  // Two kinds of wild facility stand in the city: 4 金券 off either price.
  await build("人工海滩", async () => {
    await expect(payments).toHaveCount(2);
    await expect(payments.first()).toContainText("4 金券");
    await expect(payments.last()).toContainText("20 金券");
    await shot("beach");
  });

  await build("“非法”黑市");
  await expect(title).toContainText("黑市");
  await shot("market");
  await page
    .getByRole("button", { name: /^获得 3 异铁，支付 12 金券/ })
    .click();
  await confirm.click();
  await page.getByRole("button", { name: /^完成购买/ }).click();
  await confirm.click();
  await expect(title).not.toContainText("黑市");

  await build("高档写字楼");
  await expect(title).toContainText("选择提升合作等级的企业");
  await shot("office");
  await page
    .getByRole("button", { name: /富森银行/ })
    .first()
    .click();
  await confirm.click();

  await build("城防炮");
  // Chosen on the map, or from the list behind 「行动」 used here.
  for (const left of [2, 1]) {
    const prompt = `城防炮 · 移除影响力 · 剩 ${left} 次`;
    await expect(page.locator(".map-decision-title")).toHaveText(prompt);
    await page.getByRole("button", { name: "进行行动" }).click();
    await expect(title).toContainText(prompt);
    if (left === 2) await shot("cannon");
    await page
      .getByRole("button", { name: /拓荒朋友 1/ })
      .last()
      .click();
    await confirm.click();
  }
  await expect(page.locator(".map-decision-title")).not.toContainText("城防炮");

  await build("商贸大街");
  await expect(title).toContainText("商贸大街");
  await shot("street");
  await page.getByRole("button", { name: /^卖出 2 源岩，获得 6 金券/ }).click();
  await confirm.click();
  await expect(title).toContainText("商贸大街");
  // What was just sold cannot be bought back on this visit.
  await expect(page.getByRole("button", { name: /^买入 1 源岩/ })).toHaveCount(
    0,
  );
  await page.getByRole("button", { name: /^买入 1 异铁，支付 4 金券/ }).click();
  await confirm.click();
  await page.getByRole("button", { name: /^完成交易/ }).click();
  await confirm.click();
  await expect(title.filter({ hasText: "商贸大街" })).toHaveCount(0);
});
