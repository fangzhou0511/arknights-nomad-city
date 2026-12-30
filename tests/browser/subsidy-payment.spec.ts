import { test, expect } from "./fixtures/test.ts";
import { RoomStore } from "../../apps/server/src/store.ts";
import { fixture } from "./fixtures/table.ts";
import { applyCommand } from "../../packages/rules/src/engine.ts";
import { payWays } from "../../packages/rules/src/fan/swaps.ts";

test("马丁技术补贴的付款选项开头用资源图标标出金券替代了哪种资源，账单也用图标", async ({
  page,
}, info) => {
  const { id } = await fixture(page, "actions", 2);
  const store = new RoomStore(process.env.E2E_DATABASE_PATH!);
  try {
    const room = store.get(id)!;
    let g = room.game!;
    const me = g.players[0].id;
    g.oripathy = {
      expert: false,
      entrepreneurs: [],
      security: [],
      contracts: [],
      awards: [],
      flows: [],
      lock: null,
      gavial: null,
      turn: 0,
      marketUnder: {},
    } as never;
    g.players[0].wallet = {
      rock: 9,
      ore: 9,
      iron: 9,
      prime: 0,
      cash: 9,
      score: 0,
    };
    g.decision = {
      playerId: me,
      kind: "fixture",
      title: "规则场景",
      options: [
        {
          id: "run",
          label: "执行",
          steps: [
            {
              kind: "o:build-payment",
              actor: me,
              data: { cost: { rock: 2, ore: 1, iron: 2 }, steps: [] },
            },
          ],
        },
      ],
    };
    g = applyCommand(g, me, { type: "choose", optionId: "run" });
    room.game = g;
    room.revision++;
    store.save(room);
  } finally {
    store.close();
  }
  await page.reload();
  const composer = page.locator(".composer-body");
  await expect(page.locator(
      "dialog.interaction-window .modal-heading h2, .decision-title",
    )).toContainText(
    "马丁技术补贴",
    { timeout: 20000 },
  );
  const options = composer.locator(".subsidy-payment");
  await expect(options).toHaveCount(4);

  // Plain payment first, then one per resource the 金券 can stand in for.
  await expect(options.nth(0).locator(".subsidy-lead")).toHaveText("照常支付");
  const swaps = composer.locator(".subsidy-lead.is-swap");
  await expect(swaps).toHaveCount(3);
  expect(
    await swaps.evaluateAll((v) => v.map((e) => e.getAttribute("data-swap"))),
  ).toEqual(["rock", "ore", "iron"]);
  // The lead names it with tokens: 1 金券 for 1 源石.
  const ore = swaps.nth(1);
  expect(
    await ore
      .locator("img")
      .evaluateAll((v) => v.map((e) => (e as HTMLImageElement).src)),
  ).toEqual([
    expect.stringContaining("resource-cash"),
    expect.stringContaining("resource-ore"),
  ]);
  // The bill: tokens and amounts, the changed ones marked, zero dimmed.
  const bill = options.nth(2).locator(".subsidy-part");
  await expect(bill).toHaveText(["2", "0", "2", "1"]);
  await expect(bill.nth(1)).toHaveClass(/is-none/);
  await expect(bill.nth(1)).toHaveClass(/is-changed/);
  await expect(bill.nth(3)).toHaveClass(/is-changed/);
  await expect(bill.nth(0)).not.toHaveClass(/is-changed/);
  // The button still reads out the full payment.
  await expect(
    composer.getByRole("button", {
      name: "1 金券替代 1 源石：2 源岩、0 源石、2 异铁、1 金券",
    }),
  ).toBeVisible();
  await composer.locator(".action-list").screenshot({
    path: info.outputPath("subsidy-payment.png"),
  });

  await options.nth(2).click();
  await page.getByRole("button", { name: /^确认/ }).first().click();
  await expect(options).toHaveCount(0);
});

test("卡包里的付法：两份、至纯源石、分数都画成图标", async ({ page }, info) => {
  const { id } = await fixture(page, "actions", 2);
  const store = new RoomStore(process.env.E2E_DATABASE_PATH!);
  try {
    const room = store.get(id)!;
    let g = room.game!;
    const me = g.players[0].id;
    Object.assign(g.players[0].wallet, { rock: 9, ore: 9, iron: 9 });
    Object.assign(g.players[0].wallet, { prime: 2, cash: 9, score: 5 });
    const swap = { owner: g.players[1].id, source: "测试员", most: 2 };
    const ways = payWays({ rock: 2, iron: 1 }, [
      { ...swap, index: 0, pay: { cash: 2 }, for: { basic: 1 } },
      { ...swap, index: 1, pay: { prime: 1, score: 1 }, for: { basic: 3 } },
    ]);
    g.decision = {
      playerId: me,
      kind: "fixture",
      title: "规则场景",
      options: [
        {
          id: "run",
          label: "执行",
          steps: [
            {
              kind: "swap-payment",
              actor: me,
              data: { ways, facility: "o-urban-red", steps: [] },
            },
          ],
        },
      ],
    };
    g = applyCommand(g, me, { type: "choose", optionId: "run" });
    room.game = g;
    room.revision++;
    store.save(room);
  } finally {
    store.close();
  }
  await page.reload();
  const composer = page.locator(".composer-body");
  await expect(page.locator(
      "dialog.interaction-window .modal-heading h2, .decision-title",
    )).toContainText(
    "可以换一种付法",
    { timeout: 20000 },
  );
  const leads = composer.locator(".subsidy-lead");
  await expect(leads).toHaveCount(6);
  await expect(leads.nth(3)).toHaveText("4替2");
  await expect(leads.last()).toHaveText("11替21");
  await expect(leads.last().locator("img")).toHaveCount(4);
  await composer.locator(".action-list").screenshot({
    path: info.outputPath("swap-payment.png"),
  });
  await leads.last().click();
  await page.getByRole("button", { name: /^确认/ }).first().click();
  await expect(leads).toHaveCount(0);
});
