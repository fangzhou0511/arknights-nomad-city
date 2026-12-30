import { catalogue } from "../../apps/web/src/diy.ts";
import { test, expect, type Page } from "./fixtures/test.ts";
import { RoomStore } from "../../apps/server/src/store.ts";
import { fixture } from "./fixtures/table.ts";

// MOD rooms admit only browsers that installed the cards (v0.32.0).
test.beforeEach(async ({ page }) => {
  await page.addInitScript(
    (pack) => localStorage.setItem("nomad:diy:1", JSON.stringify([pack])),
    catalogue,
  );
});

const HEIDI = "fan-heidi";
const HOOLHEYAK = "fan-hoolheyak";
const FIAMMETTA = "fan-fiammetta";
const ARCHETTO = "fan-archetto";
test.use({ actionTimeout: 10000 });

async function openPrompt(page: Page) {
  const title = page.locator(
      "dialog.interaction-window .modal-heading h2, .decision-title",
    );
  // The window may also open by itself, so a blocked click is tried again.
  await expect(async () => {
    if (!(await title.isVisible()))
      await page
        .getByRole("button", { name: "进行行动" })
        .click({ timeout: 1000 });
    await expect(title).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 15000 });
  return title;
}

test("同人角色菲亚梅塔：持续上场与收尾移除航道影响力", async ({
  page,
}, info) => {
  const { id } = await fixture(page, "actions", 2);
  const store = new RoomStore(process.env.E2E_DATABASE_PATH!);
  let roadId: string;
  try {
    const room = store.get(id)!;
    const g = room.game!;
    const [me, opponent] = g.players;
    const road = g.board.roads[0];
    roadId = road.id;
    room.expansion = g.expansion = true;
    room.fanCards = ["role-335"];
    g.active = g.first = 0;
    me.city = road.nodes[0];
    me.selected = FIAMMETTA;
    me.revealed = false;
    me.roleUsedThisTurn = false;
    for (const site of Object.values(g.sites)) site.slots.fill(null);
    g.sites[roadId].slots[0] = opponent.id;
    g.decision = null;
    room.revision++;
    store.save(room);

    await page.reload();
    await expect(page.locator(".connection")).toContainText("已连接");
    await page.getByRole("button", { name: "进行行动" }).click();
    await page.getByRole("button", { name: /角色计谋/ }).click();
    await page.getByRole("button", { name: "执行行动 →" }).click();
    await expect(page.locator(".role-skill-layer")).toContainText("你需偿还");
    const dashboard = page.getByRole("button", {
      name: "查看资源、玩家与城市",
    });
    const compact = await dashboard.isVisible();
    if (compact) await dashboard.click();
    await expect(
      page.getByRole("button", { name: /查看.*持续角色菲亚梅塔/ }),
    ).toBeVisible();
    if (compact) await page.getByRole("button", { name: "关闭配件盘" }).click();

    const after = store.get(id)!;
    const game = after.game!;
    game.phase = "cleanup";
    game.queue = [];
    game.decision = {
      playerId: me.id,
      title: "进入收尾",
      kind: "test",
      options: [
        {
          id: "cleanup",
          label: "结算收尾",
          steps: [{ kind: "cleanup", actor: me.id }],
        },
      ],
    };
    after.revision++;
    store.save(after);
  } finally {
    store.close();
  }

  await page.reload();
  await openPrompt(page);
  const confirm = page.getByRole("button", { name: /^确认选择/ });
  await page.getByRole("button", { name: /结算收尾/ }).click();
  await confirm.click();
  await expect(await openPrompt(page)).toContainText(
    "菲亚梅塔 · 计谋 · 移除影响力",
  );
  await page.screenshot({
    path: info.outputPath("fiammetta-cleanup.png"),
    animations: "disabled",
  });
  await page
    .locator(".action-window")
    .getByRole("button", { name: new RegExp(`影响力 · ${roadId} ·`) })
    .click();
  await confirm.click();
  const check = new RoomStore(process.env.E2E_DATABASE_PATH!);
  try {
    await expect
      .poll(() => check.get(id)?.game?.sites[roadId].slots[0])
      .toBeNull();
  } finally {
    check.close();
  }
});

test("同人角色空弦：同一次指令结算的两颗骰子都显示", async ({ page }, info) => {
  const { id } = await fixture(page, "actions", 2);
  const store = new RoomStore(process.env.E2E_DATABASE_PATH!);
  try {
    const room = store.get(id)!;
    const game = room.game!;
    const me = game.players[0];
    room.expansion = game.expansion = true;
    room.fanCards = ["role-193"];
    game.active = game.first = 0;
    game.randomState = 1;
    game.decision = null;
    me.selected = ARCHETTO;
    me.revealed = false;
    me.roleUsedThisTurn = false;
    const cash = me.wallet.cash;
    room.revision++;
    store.save(room);

    await page.reload();
    await expect(page.locator(".connection")).toContainText("已连接");
    await page.getByRole("button", { name: "进行行动" }).click();
    await page.getByRole("button", { name: /角色策略/ }).click();
    await page.getByRole("button", { name: "执行行动 →" }).click();

    const notice = page.locator(".dice-notice");
    for (const index of [1, 2]) {
      await expect(notice).toContainText("空弦 · 策略掷骰");
      await expect(notice.locator("h3")).toContainText("掷出 1 点");
      await expect(notice.locator(".dice-band.is-rolled")).toContainText(
        "获得 9 金券",
      );
      if (index === 1)
        await page.screenshot({ path: info.outputPath("archetto-die.png") });
      await notice.getByRole("button", { name: "知道了" }).click();
    }
    await expect(notice).toBeHidden();
    await expect
      .poll(() => store.get(id)?.game?.players[0].wallet.cash)
      .toBe(cash + 18);
  } finally {
    store.close();
  }
});

test("同人角色海蒂：牌面、技能横幅、地图目标、收尾顺序与三家不同企业提升", async ({
  page,
}, info) => {
  test.setTimeout(90000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const isPhone =
    info.project.name.startsWith("android") ||
    info.project.name.startsWith("iphone");

  const { id } = await fixture(page, "actions", 2);
  const store = new RoomStore(process.env.E2E_DATABASE_PATH!);
  try {
    const room = store.get(id)!;
    const g = room.game!;
    const me = g.players[0];
    room.expansion = true;
    room.fanCards = ["role-221"];
    g.expansion = true;
    g.active = g.first = 0;
    g.activeEnterprises = ["rhodes", "bank", "heide", "blacksteel"];
    for (const p of g.players)
      p.enterprise = { rhodes: 2, bank: 0, heide: 0, blacksteel: 0 };
    me.selected = HEIDI;
    me.revealed = false;
    me.roleUsedThisTurn = false;
    me.hand = [HEIDI, "liskarm"];
    me.persistent = [{ roleId: "mudrock", markers: 2, stash: [] }];
    me.wallet = { rock: 10, ore: 10, iron: 10, prime: 2, cash: 50, score: 5 };
    g.decision = null;
    room.revision++;
    store.save(room);
  } finally {
    store.close();
  }

  await page.reload();
  await expect(page.locator(".connection")).toContainText("已连接");

  const shot = (name: string) =>
    page.screenshot({
      path: `test-results/${info.project.name}-fan-role-heidi-${name}.png`,
      animations: "disabled",
    });

  await page.locator(".fan-toggle").click();
  const handImg = page.locator(`.hand-card img[src*="221.webp"]`).first();
  await expect(handImg).toBeVisible();
  await expect
    .poll(() => handImg.evaluate((el: HTMLImageElement) => el.naturalWidth))
    .toBeGreaterThan(100);
  await shot("hand");
  await page.locator(".fan-toggle").click();

  await page.getByRole("button", { name: "进行行动" }).click();
  await page.getByRole("button", { name: /角色策略/ }).click();
  await page.getByRole("button", { name: "执行行动 →" }).click();

  const reveal = page.locator(".role-skill-layer");
  await expect(reveal).toBeVisible();
  await expect(reveal.locator(".role-skill-name")).toHaveText("海蒂");
  await expect(reveal).toContainText("私人信使");

  const confirm = page.getByRole("button", { name: /^确认选择/ });
  const title = await openPrompt(page);
  await expect(title).toContainText("海蒂 · 策略 · 选择一个已解锁的企业特效");
  await page
    .locator(".enterprise-offer-select", { hasText: "合作 2 级" })
    .click();
  await confirm.click();

  if (!isPhone)
    await expect(page.locator(".map-decision-title")).toContainText("放置");
  await openPrompt(page);
  await shot("map-target");
  await page
    .locator(".action-window")
    .getByRole("button", { name: /^A-1/ })
    .click();
  await confirm.click();

  const store2 = new RoomStore(process.env.E2E_DATABASE_PATH!);
  try {
    const room = store2.get(id)!;
    const g = room.game!;
    g.phase = "cleanup";
    g.decision = {
      playerId: g.players[0].id,
      title: "进入收尾",
      kind: "test",
      options: [
        {
          id: "cleanup",
          label: "结算收尾",
          steps: [{ kind: "cleanup", actor: g.players[0].id }],
        },
      ],
    };
    room.revision++;
    store2.save(room);
  } finally {
    store2.close();
  }
  await page.reload();
  await openPrompt(page);
  await page.getByRole("button", { name: /结算收尾/ }).click();
  await confirm.click();

  await openPrompt(page);
  await expect(title).toContainText("选择收尾效果的执行顺序");
  const heidiCleanup = page.getByRole("button", {
    name: /海蒂 · 策略：选择一家企业提升合作等级/,
  });
  await expect(heidiCleanup).toBeVisible();
  await shot("cleanup-order");
  await heidiCleanup.click();
  await confirm.click();

  await openPrompt(page);
  await expect(title).toContainText("海蒂 · 策略 · 选择提升合作等级的企业");
  await page
    .getByRole("button", { name: /富森银行/ })
    .first()
    .click();
  await confirm.click();

  const store3 = new RoomStore(process.env.E2E_DATABASE_PATH!);
  try {
    const room = store3.get(id)!;
    const g = room.game!;
    const me = g.players[0];
    g.phase = "actions";
    g.active = g.first = 0;
    g.queue = [];
    g.decision = null;
    g.mainRemaining = 1;
    me.selected = HEIDI;
    me.revealed = false;
    me.roleUsedThisTurn = false;
    me.discard = [];
    me.removed = [];
    me.enterprise = { rhodes: 1, bank: 1, heide: 0, blacksteel: 0 };
    room.revision++;
    store3.save(room);
  } finally {
    store3.close();
  }
  await page.reload();
  await expect(page.locator(".connection")).toContainText("已连接");

  await page.getByRole("button", { name: "进行行动" }).click();
  await page.getByRole("button", { name: /角色计谋/ }).click();
  await page.getByRole("button", { name: "执行行动 →" }).click();

  for (const [left, company] of [
    [3, "海德兄弟"],
    [2, "黑钢国际"],
    [1, "富森银行"],
  ] as const) {
    await openPrompt(page);
    await expect(title).toContainText(
      `海蒂 · 计谋 · 选择提升的不同企业 · 剩 ${left} 次`,
    );
    if (left === 3) await shot("tactic-upgrade");
    await page
      .getByRole("button", { name: new RegExp(company) })
      .first()
      .click();
    await confirm.click();
  }

  const store4 = new RoomStore(process.env.E2E_DATABASE_PATH!);
  try {
    const g = store4.get(id)!.game!;
    expect(g.players[0].removed).toContain(HEIDI);
    expect(g.players[0].discard).not.toContain(HEIDI);
    expect(g.players[0].enterprise).toEqual({
      rhodes: 1,
      bank: 2,
      heide: 1,
      blacksteel: 1,
    });
  } finally {
    store4.close();
  }
  expect(errors).toEqual([]);
});

test("同人角色霍尔海雅：付费双触发企业与两遍条件式移除移动", async ({
  page,
}, info) => {
  test.setTimeout(90000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));

  const { id } = await fixture(page, "actions", 3);
  const store = new RoomStore(process.env.E2E_DATABASE_PATH!);
  try {
    const room = store.get(id)!;
    const g = room.game!;
    const me = g.players[0];
    room.expansion = true;
    room.fanCards = ["role-236"];
    g.expansion = true;
    g.active = g.first = 0;
    g.activeEnterprises = ["bank", "heide", "rhodes", "blacksteel"];
    for (const p of g.players)
      p.enterprise = { bank: 3, heide: 0, rhodes: 0, blacksteel: 0 };
    for (const site of Object.values(g.sites)) site.slots.fill(null);
    g.players[0].city = "A-01";
    g.players[1].city = "B-01";
    g.players[2].city = "C-01";
    g.sites["A-1"].slots[0] = g.players[1].id;
    g.sites["B-1"].slots[0] = g.players[2].id;
    g.sites["C-1"].slots[0] = me.id;
    g.sites["F-2"].slots[0] = me.id;
    me.selected = HOOLHEYAK;
    me.revealed = false;
    me.roleUsedThisTurn = false;
    me.hand = [HOOLHEYAK, "liskarm"];
    me.wallet = { rock: 5, ore: 5, iron: 5, prime: 1, cash: 20, score: 5 };
    g.decision = null;
    room.revision++;
    store.save(room);
  } finally {
    store.close();
  }

  await page.reload();
  await expect(page.locator(".connection")).toContainText("已连接");

  const shot = (name: string) =>
    page.screenshot({
      path: `test-results/${info.project.name}-fan-role-hoolheyak-${name}.png`,
      animations: "disabled",
    });
  const confirm = page.getByRole("button", { name: /^确认选择/ });

  await page.locator(".fan-toggle").click();
  const handImg = page.locator(`.hand-card img[src*="236.webp"]`).first();
  await expect(handImg).toBeVisible();
  await expect
    .poll(() => handImg.evaluate((el: HTMLImageElement) => el.naturalWidth))
    .toBeGreaterThan(100);
  await shot("hand");
  await page.locator(".fan-toggle").click();

  await page.getByRole("button", { name: "进行行动" }).click();
  await page.getByRole("button", { name: /角色策略/ }).click();
  await page.getByRole("button", { name: "执行行动 →" }).click();

  const title = await openPrompt(page);
  await expect(title).toContainText("霍尔海雅 · 策略 · 选择支付方式");
  await shot("strategy-pay");
  await page.getByRole("button", { name: /^支付 1 至纯源石/ }).click();
  await confirm.click();

  await openPrompt(page);
  await expect(title).toContainText("霍尔海雅 · 策略 · 选择触发两次的企业");
  await page
    .getByRole("button", { name: /富森银行/ })
    .first()
    .click();
  await confirm.click();

  await openPrompt(page);
  await page
    .locator(".enterprise-offer-select", { hasText: "合作 1 级" })
    .click();
  await confirm.click();

  await openPrompt(page);
  await page
    .locator(".enterprise-offer-select", { hasText: "合作 3 级" })
    .click();
  await confirm.click();

  const store2 = new RoomStore(process.env.E2E_DATABASE_PATH!);
  try {
    const room = store2.get(id)!;
    const g = room.game!;
    const me = g.players[0];
    me.selected = HOOLHEYAK;
    me.revealed = false;
    me.roleUsedThisTurn = false;
    me.discard = [];
    room.revision++;
    store2.save(room);
  } finally {
    store2.close();
  }
  await page.reload();
  await expect(page.locator(".connection")).toContainText("已连接");

  await page.getByRole("button", { name: "进行行动" }).click();
  await page.getByRole("button", { name: /角色计谋/ }).click();
  await page.getByRole("button", { name: "执行行动 →" }).click();

  await openPrompt(page);
  await expect(title).toContainText("霍尔海雅 · 计谋 · 移除影响力 · 剩 2 次");
  await expect(
    page
      .locator(".action-window")
      .getByRole("button", { name: "不移除影响力" }),
  ).toBeVisible();
  await shot("tactic-remove");
  await page
    .locator(".action-window")
    .getByRole("button", { name: /A-1/ })
    .click();
  await confirm.click();

  await openPrompt(page);
  await expect(title).toContainText("霍尔海雅 · 计谋 · 移动影响力 · 剩 1 次");
  await page
    .locator(".action-window")
    .getByRole("button", { name: /B-1/ })
    .click();
  await confirm.click();

  await openPrompt(page);
  await page
    .locator(".action-window")
    .getByRole("button", { name: /^A-1/ })
    .click();
  await confirm.click();

  await openPrompt(page);
  await expect(title).toContainText("霍尔海雅 · 计谋 · 移除影响力 · 剩 1 次");
  await page
    .locator(".action-window")
    .getByRole("button", { name: /C-1/ })
    .click();
  await confirm.click();

  await openPrompt(page);
  await page
    .locator(".action-window")
    .getByRole("button", { name: /F-2/ })
    .click();
  await confirm.click();

  await openPrompt(page);
  await page
    .locator(".action-window")
    .getByRole("button", { name: /^B-1/ })
    .click();
  await confirm.click();

  await openPrompt(page);
  await expect(title).toContainText("霍尔海雅 · 计谋 · 选择提升合作等级的企业");
  await page
    .getByRole("button", { name: /海德兄弟/ })
    .first()
    .click();
  await confirm.click();

  const store3 = new RoomStore(process.env.E2E_DATABASE_PATH!);
  try {
    const me = store3.get(id)!.game!.players[0];
    expect(me.wallet.prime).toBe(1);
    expect(me.enterprise.heide).toBe(1);
    expect(me.discard).toContain(HOOLHEYAK);
  } finally {
    store3.close();
  }
  expect(errors).toEqual([]);
});
