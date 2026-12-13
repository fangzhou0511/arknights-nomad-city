import { test, expect, type Page, type Locator } from "./fixtures/test.ts";
import { openHomeLobby, clickRoomButton } from "./fixtures/rooms.ts";
import { fixture } from "./fixtures/table.ts";
import { RoomStore } from "../../apps/server/src/store.ts";
import { applyCommand, createGame } from "../../packages/rules/src/engine.ts";
import { ENTREPRENEURS } from "../../packages/rules/src/oripathy-data.ts";
import type { GameState } from "../../packages/rules/src/types.ts";
import { paulHarvest } from "../fixtures/parallel.ts";

test("五位企业家完整展示，第五号可确认，已选身份保留在名册中", async ({
  page,
}, info) => {
  test.setTimeout(120000);
  const { id, seatTokens } = await fixture(page);
  const store = new RoomStore(process.env.E2E_DATABASE_PATH!);
  let names: string[] = [];
  try {
    const room = store.get(id)!;
    room.game = createGame(room.seats, {
      oripathy: true,
      expert: true,
      seed: 42,
    });
    names = room.seats.map((s) => s.name);
    room.oripathy = true;
    room.expert = true;
    room.expansion = true;
    room.revision++;
    store.save(room);
  } finally {
    store.close();
  }
  await page.addInitScript(
    ({ id, token }) => localStorage.setItem("nomad:seat:" + id, token),
    { id, token: seatTokens[3] },
  );
  await page.reload();
  const modal = page.getByRole("dialog", { name: "行动安排", exact: true });
  await expect(modal).toBeVisible();
  await expect(modal.locator(".entrepreneur-choices article")).toHaveCount(5);
  await expect(modal.locator(".oripathy-choice-art:enabled")).toHaveCount(5);
  await expect(modal.locator(".identity-offer-summary")).toContainText(
    "剩余 5 位可选",
  );
  const pioneer = modal.locator(
    '[data-identity="pioneer"] .oripathy-choice-art',
  );
  await pioneer.scrollIntoViewIfNeeded();
  await pioneer.click();
  await expect(pioneer).toHaveAttribute("aria-pressed", "true");
  await fits(page, modal);
  await page.screenshot({
    path: `test-results/${info.project.name}-entrepreneur-all-five.png`,
    animations: "disabled",
  });
  await modal.getByRole("button", { name: "确认选择 →", exact: true }).click();
  await expect(
    page.locator(".player-row").nth(3).locator(".entrepreneur-image"),
  ).toHaveAttribute("data-entrepreneur", "pioneer");
  await page.addInitScript(
    ({ id, token }) => localStorage.setItem("nomad:seat:" + id, token),
    { id, token: seatTokens[2] },
  );
  await page.reload();
  await expect(modal).toBeVisible();
  await expect(modal.locator(".entrepreneur-choices article")).toHaveCount(5);
  await expect(modal.locator(".oripathy-choice-art:enabled")).toHaveCount(4);
  await expect(modal.locator('[data-identity="pioneer"]')).toContainText(
    names[3] + "已选",
  );
  await expect(
    modal.locator('[data-identity="pioneer"] .oripathy-choice-art'),
  ).toBeDisabled();
  await expect(modal.locator(".identity-offer-summary")).toContainText(
    "剩余 4 位可选",
  );
});

test("五种身份的侧栏、半身图、手机回合条与档案保持一致", async ({
  page,
}, info) => {
  test.setTimeout(150000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const { id } = await infectionFixture(page);
  const indices: Record<string, number> = {
    thiago: 0,
    martin: 1,
    paul: 2,
    agnes: 3,
  };
  for (const [index, who] of ENTREPRENEURS.entries()) {
    const store = new RoomStore(process.env.E2E_DATABASE_PATH!);
    try {
      const room = store.get(id)!,
        s = room.game!;
      s.players.forEach(
        (p, i) =>
          (p.oripathy!.entrepreneur = ENTREPRENEURS[(index + i) % 5].id),
      );
      s.active = 0;
      s.first = 0;
      s.parallel = null;
      s.decision = null;
      s.queue = [];
      s.phase = "actions";
      room.revision++;
      store.save(room);
    } finally {
      store.close();
    }
    await page.reload();
    await expect(page.locator(".entrepreneur-bust")).toHaveAttribute(
      "data-entrepreneur",
      who.id,
    );
    const portrait = page
      .locator(".player-row")
      .first()
      .locator(".entrepreneur-image");
    await expect(portrait).toHaveAttribute("data-entrepreneur", who.id);
    if (who.id === "pioneer")
      await expect(portrait.locator("image")).toHaveAttribute(
        "href",
        "/assets/oripathy/1402.webp",
      );
    else
      await expect(portrait).toHaveAttribute(
        "src",
        `/assets/avatar-${indices[who.id]}.webp`,
      );
    await expect(page.locator(".active-entrepreneur-caption")).toContainText(
      who.name,
    );
    if (await page.locator(".phone-phase-bar").count())
      await expect(
        page.locator(".phone-phase-bar .entrepreneur-image"),
      ).toHaveAttribute("data-entrepreneur", who.id);
    await page.getByRole("button", { name: "感染者档案", exact: true }).click();
    const modal = page.getByRole("dialog", {
      name: "感染者 · 企业家档案",
      exact: true,
    });
    await expect(modal.locator("h3")).toContainText(who.name);
    await expect(
      modal.locator(".dossier-identity .oripathy-reference img"),
    ).toHaveAttribute("src", `/assets/oripathy/${who.face}.webp`);
    await modal.getByRole("button", { name: "关闭弹窗", exact: true }).click();
  }
  await page.screenshot({
    path: `test-results/${info.project.name}-entrepreneur-pioneer.png`,
    animations: "disabled",
  });
  expect(errors).toEqual([]);
});

async function fits(page: Page, el: Locator) {
  await el.evaluate(async (node) => {
    node.getBoundingClientRect();
    await Promise.all(
      node
        .getAnimations()
        .filter((a) => a.effect?.getComputedTiming().iterations !== Infinity)
        .map((a) => a.finished.catch(() => {})),
    );
  });
  const box = (await el.boundingBox())!,
    v = page.viewportSize()!;
  expect(box.x).toBeGreaterThanOrEqual(-1);
  expect(box.y).toBeGreaterThanOrEqual(-1);
  expect(box.x + box.width).toBeLessThanOrEqual(v.width + 1);
  expect(box.y + box.height).toBeLessThanOrEqual(v.height + 1);
}
async function infectionFixture(page: Page, dilemma = false) {
  const result = await fixture(page);
  const store = new RoomStore(process.env.E2E_DATABASE_PATH!);
  try {
    const room = store.get(result.id)!;
    let game = createGame(room.seats, {
      oripathy: true,
      expert: true,
      seed: 42,
    });
    for (let n = 0; game.phase !== "actions"; n++) {
      expect(n).toBeLessThan(250);
      game = applyCommand(game, game.decision!.playerId, {
        type: "choose",
        optionId: game.decision!.options[0].id,
      });
    }
    const p = game.players[0];
    expect(p.oripathy!.entrepreneur).toBe("martin");
    p.wallet = { cash: 100, rock: 30, ore: 30, iron: 30, prime: 5, score: 0 };
    p.built["0"] = {
      cardId: "administration",
      used: false,
      layers: [{ cardId: "quarry-yellow", used: true }],
    };
    game.activeEnterprises = ["rhodes", "stonehoove", "maylander", "bank"];
    for (const p of game.players)
      p.enterprise = { rhodes: 3, stonehoove: 2, maylander: 4, bank: 1 };
    if (dilemma) {
      game.round = 3;
      game.queue = [];
      game.parallel = null;
      game.decision = {
        playerId: p.id,
        kind: "fixture",
        title: "抉择展示准备",
        options: [
          {
            id: "go",
            label: "准备",
            steps: [{ kind: "o:dilemma", actor: p.id }],
          },
        ],
      };
      game = applyCommand(game, p.id, { type: "choose", optionId: "go" });
    }
    room.game = game;
    room.oripathy = true;
    room.expert = true;
    room.expansion = true;
    room.revision++;
    store.save(room);
  } finally {
    store.close();
  }
  await page.reload();
  await expect(page.locator(".room-toolbar")).toContainText("感染者");
  return result;
}

function setInfectionGame(id: string, update: (game: GameState) => GameState) {
  const store = new RoomStore(process.env.E2E_DATABASE_PATH!);
  try {
    const room = store.get(id)!;
    room.game = update(room.game!);
    room.revision++;
    store.save(room);
  } finally {
    store.close();
  }
}

test("保罗的帮派免路费在棋桌显示，刷新后可以零金券确认采集", async ({
  page,
}) => {
  const { id } = await infectionFixture(page);
  setInfectionGame(id, (game) => paulHarvest(game, "B", 0));
  await page.reload();
  const route = page.getByRole("region", { name: "地图路线与支付" });
  const gang = route.getByRole("button", { name: /A-02.*帮派免路费/ });
  await expect(gang).toBeVisible();
  await expect(route.getByRole("button", { name: /A-03/ })).toHaveCount(0);
  // A site the gang makes free costs nothing, so it is picked by itself.
  await expect(gang).toHaveClass("picked");
  await expect(route.locator(".route-total")).toContainText(
    "1 个资源点 · 0 金券",
  );
  await page.reload();
  await expect(gang).toHaveClass("picked");
  await expect(route.locator(".route-total")).toContainText(
    "1 个资源点 · 0 金券",
  );
  await route.getByRole("button", { name: "核对路费与采集" }).click();
  await route
    .getByRole("button", { name: "确认采集方案 →", exact: true })
    .click();
  await expect(
    page.getByText("采集方案已确认", { exact: true }).filter({ visible: true }),
  ).toBeVisible();
});

test("保罗使用雷蛇策略连续两次从地图放置帮派标记", async ({ page }) => {
  const { id } = await infectionFixture(page);
  setInfectionGame(id, (game) => {
    const p = game.players[0];
    game.active = 0;
    p.selected = "liskarm";
    p.oripathy!.entrepreneur = "paul";
    p.oripathy!.dilemmas = [
      { round: 3, side: "B", used: false, marker: false },
    ];
    p.oripathy!.gangSlots = ["A-1:0", "D-1:0"];
    for (const road of ["A-1", "D-1"]) game.sites[road].slots[0] = p.id;
    for (const road of ["C-2", "A-2"]) game.sites[road].slots[0] = null;
    return applyCommand(game, p.id, { type: "role", mode: "strategy" });
  });
  await page.reload();
  for (const [remaining, slot] of [
    [2, "C-2:0"],
    [1, "A-2:0"],
  ] as const) {
    await page.locator(`[data-placement-slot="${slot}"]`).click();
    const panel = page.getByRole("region", { name: "影响力放置确认" });
    await expect(panel).toContainText(`剩 ${remaining} 次`);
    await expect(panel).toContainText(
      `帮派标记 · 储备 ${remaining} → ${remaining - 1}`,
    );
    await panel
      .getByRole("button", { name: "确认放置 →", exact: true })
      .click();
    const modal = page.getByRole("dialog", { name: "行动安排", exact: true });
    await modal
      .getByRole("button", { name: "帮派影响力", exact: true })
      .click();
    await modal
      .getByRole("button", { name: "确认选择 →", exact: true })
      .click();
    await expect(modal).toHaveCount(0);
  }
  const store = new RoomStore(process.env.E2E_DATABASE_PATH!);
  try {
    const p = store.get(id)!.game!.players[0];
    expect(p.oripathy!.gangSlots).toEqual(["A-1:0", "D-1:0", "C-2:0", "A-2:0"]);
  } finally {
    store.close();
  }
});

test("首页感染者选项包含企业扩展，专家开关随建房配置保存", async ({
  page,
}, info) => {
  test.setTimeout(90000);
  await page.goto("/");
  await openHomeLobby(page);
  await page.getByLabel("创建房间时启用感染者扩展").check();
  await expect(page.getByLabel("创建房间时启用企业扩展")).toBeChecked();
  await expect(page.locator(".permit-expert")).toBeVisible();
  await expect(page.locator(".permit-expert")).toContainText("企业家与抉择");
  await page.locator(".permit-expert input").uncheck();
  await page.getByLabel("企业家昵称").fill("感染者建房验收");
  await page.screenshot({
    path: `test-results/${info.project.name}-oripathy-permit.png`,
    animations: "disabled",
  });
  await clickRoomButton(page, "创建新房间");
  await expect(page.locator(".room-toolbar")).toContainText(
    "感染者 · 常规玩法",
  );
  const store = new RoomStore(process.env.E2E_DATABASE_PATH!);
  try {
    const room = store.get(page.url().split("/").at(-1)!)!;
    expect(room).toMatchObject({
      oripathy: true,
      expert: false,
      expansion: true,
    });
  } finally {
    store.close();
  }
});

test("抉择以完整 A/B 牌展示，查看与预选不提交，确认后保留选择", async ({
  page,
}, info) => {
  test.setTimeout(90000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const { id } = await infectionFixture(page, true);
  const modal = page.getByRole("dialog", { name: "行动安排", exact: true });
  await expect(modal).toBeVisible();
  await expect(page.locator(".dilemma-choices article")).toHaveCount(2);
  await fits(page, modal);
  const before = await page
    .locator(".room-toolbar")
    .getAttribute("data-revision");
  await page.locator(".oripathy-choice-art").nth(1).click();
  await expect(page.locator(".room-toolbar")).toHaveAttribute(
    "data-revision",
    before!,
  );
  await page.locator(".oripathy-face-detail").nth(1).click();
  await expect(
    page.getByRole("dialog").last().locator(".card-artwork"),
  ).toBeVisible();
  await page
    .getByRole("dialog")
    .last()
    .getByRole("button", { name: "关闭弹窗", exact: true })
    .click();
  await page.screenshot({
    path: `test-results/${info.project.name}-oripathy-dilemma.png`,
    animations: "disabled",
  });
  await modal.getByRole("button", { name: "确认选择 →", exact: true }).click();
  await expect(page.locator(".room-toolbar")).not.toHaveAttribute(
    "data-revision",
    before!,
  );
  const store = new RoomStore(process.env.E2E_DATABASE_PATH!);
  try {
    expect(store.get(id)!.game!.players[0].oripathy!.dilemmas).toContainEqual(
      expect.objectContaining({ round: 3, side: "B" }),
    );
  } finally {
    store.close();
  }
  expect(errors).toEqual([]);
});

test("档案、叠层与新版企业板可查看，桌面和横屏关键按钮可达", async ({
  page,
}, info) => {
  test.setTimeout(90000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await infectionFixture(page);
  await page.getByRole("button", { name: "感染者档案", exact: true }).click();
  let modal = page.getByRole("dialog", {
    name: "感染者 · 企业家档案",
    exact: true,
  });
  await expect(modal).toContainText("马丁·费舍尔");
  await expect(
    modal.locator(".oripathy-reference-list .oripathy-reference"),
  ).toHaveCount(9);
  await fits(page, modal);
  await page.screenshot({
    path: `test-results/${info.project.name}-oripathy-dossier.png`,
    animations: "disabled",
  });
  await modal.getByRole("button", { name: "关闭弹窗", exact: true }).click();
  const enterprise = page.getByRole("button", {
    name: "合作企业",
    exact: true,
  });
  if (!(await enterprise.isVisible())) {
    await page
      .getByRole("button", { name: "查看资源、玩家与城市", exact: true })
      .click();
  }
  await enterprise.click();
  modal = page.getByRole("dialog", { name: "合作企业", exact: true });
  await expect(modal).toBeVisible();
  await expect(
    page.locator('.enterprise-original-board img[alt$="企业板"]'),
  ).toHaveAttribute("src", /oripathy\/1072/);
  await expect(page.locator('.enterprise-step[data-level="4"]')).toContainText(
    "从干员牌堆直接选择",
  );
  await fits(page, modal);
  expect(errors).toEqual([]);
});

test("淬羽赫默锁定的区块：锁标记压在航道上也清楚，指向或点一下弹出效果，移开后消失", async ({
  page,
}, info) => {
  const { id } = await fixture(page);
  const store = new RoomStore(process.env.E2E_DATABASE_PATH!);
  let region = "";
  let owner = "";
  try {
    const room = store.get(id)!;
    let game = createGame(room.seats, { oripathy: true, seed: 42 });
    while (game.phase !== "actions")
      game = applyCommand(game, game.decision!.playerId, {
        type: "choose",
        optionId: game.decision!.options[0].id,
      });
    region = "E";
    owner = room.seats[1].name;
    game.oripathy!.lock = {
      owner: room.seats[1].id,
      turn: game.oripathy!.turn,
      region,
    };
    room.game = game;
    room.oripathy = true;
    room.revision++;
    store.save(room);
  } finally {
    store.close();
  }
  await page.reload();
  const locks = page.getByRole("button", {
    name: `${region} 区已被锁定，查看效果`,
  });
  await expect(locks.first()).toBeVisible();
  const tip = page.locator(".map-marker-tip");
  await expect(tip).toHaveCount(0);
  await locks.first().hover();
  await expect(tip).toContainText(`${region} 区已锁定 · 淬羽赫默`);
  await expect(tip).toContainText("所有玩家不能在本区放置影响力");
  await expect(tip).toContainText(`${owner}的下一个行动轮开始时解除`);
  const box = (await locks.first().boundingBox())!;
  await page.screenshot({
    path: `test-results/${info.project.name}-region-lock-tip.png`,
    clip: {
      x: Math.max(0, box.x - 160),
      y: Math.max(0, box.y - 120),
      width: 340,
      height: 260,
    },
  });
  // Moving away hides it; a click shows it again.
  await page.mouse.move(5, 5);
  await expect(tip).toHaveCount(0);
  await locks.first().click();
  await expect(tip).toBeVisible();
  await page.mouse.move(5, 5);
  await expect(tip).toHaveCount(0);
});

test("嘉维尔指示物：用立绘棋子标出位置与所属玩家，指向、点按或聚焦时说明效果", async ({
  page,
}, info) => {
  const { id } = await infectionFixture(page);
  let owner = "";
  let nodes: string[] = [];
  const put = (node: string, seat: number) =>
    setInfectionGame(id, (game) => {
      owner = game.players[seat].name;
      nodes = game.board.nodes.map((n) => n.id);
      game.oripathy!.gavial = { owner: game.players[seat].id, node };
      return game;
    });
  put("A-01", 1);
  await page.reload();
  const token = page.getByRole("button", { name: /百炼嘉维尔指示物/ });
  await expect(token).toHaveAccessibleName(/位于 A-01/);
  await expect(token.locator("image")).toHaveAttribute("href", /1323/);
  const ring = token.locator(".gavial-owner");
  const other = await ring.getAttribute("stroke");
  const tip = page.locator(".map-marker-tip");
  await expect(tip).toHaveCount(0);
  await token.hover();
  await expect(tip).toContainText("嘉维尔指示物 · 撼地巨斧");
  await expect(tip).toContainText(
    "每个收尾阶段一次：转移到相邻资源点，再移动那里的 1 个影响力",
  );
  await expect(tip).toContainText(`现在位于 A-01 · 由${owner}放置并执行`);
  const shot = async (name: string) => {
    const box = (await token.boundingBox())!;
    await page.screenshot({
      path: `test-results/${info.project.name}-gavial-${name}.png`,
      clip: {
        x: Math.max(0, box.x - 170),
        y: Math.max(0, box.y - 130),
        width: 360,
        height: 300,
      },
    });
  };
  await shot("a01");
  await page.mouse.move(5, 5);
  await expect(tip).toHaveCount(0);
  await token.click();
  await expect(tip).toBeVisible();
  await page.mouse.move(5, 5);
  await expect(tip).toHaveCount(0);
  await token.blur();
  await token.focus();
  await expect(tip).toBeVisible();

  // Your own token says so, and the note stays in the window on every site.
  for (const node of nodes) {
    put(node, 0);
    await page.reload();
    await expect(token).toHaveAccessibleName(new RegExp(`位于 ${node}`));
    await page.mouse.move(5, 5);
    await token.hover();
    await expect(tip).toContainText(`现在位于 ${node} · 由你放置并执行`);
    const box = (await tip.boundingBox())!;
    const { width, height } = page.viewportSize()!;
    expect(box.x, node).toBeGreaterThanOrEqual(0);
    expect(box.y, node).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width, node).toBeLessThanOrEqual(width);
    expect(box.y + box.height, node).toBeLessThanOrEqual(height);
    if (process.env.GAVIAL_SHOTS) await shot(node);
  }
  expect(await ring.getAttribute("stroke")).not.toBe(other);
  await shot("last");
});

test("梅兰德 4 级列出剩余授勋牌，已被取走的标出去向", async ({
  page,
}, info) => {
  const { id } = await infectionFixture(page);
  const names: string[] = [];
  setInfectionGame(id, (game) => {
    const [a, b, c] = game.players;
    names.push(a.name, b.name, c.name);
    game.oripathy!.awards = ["1185"];
    // A recorded taker, and one from an older save that only shows in hand.
    game.oripathy!.awardsTaken = { "1186": c.id, "1187": a.id };
    b.oripathy!.awards = ["1184"];
    return game;
  });
  await page.reload();
  await expect(page.locator(".room-toolbar")).toContainText("感染者");
  const enterprise = page.getByRole("button", {
    name: "合作企业",
    exact: true,
  });
  if (!(await enterprise.isVisible())) {
    await page
      .getByRole("button", { name: "查看资源、玩家与城市", exact: true })
      .click();
  }
  await enterprise.click();
  await page.getByRole("button", { name: "查看梅兰德基金会企业板" }).click();
  const pile = page.getByLabel("梅兰德授勋牌");
  await expect(page.locator(".award-pile-left")).toHaveText("剩余授勋 1 / 4");
  await expect(pile.locator('[data-award="1185"]')).not.toHaveClass(/is-taken/);
  await expect(pile.locator('[data-award="1184"]')).toContainText(names[1]);
  await expect(pile.locator('[data-award="1186"]')).toContainText(names[2]);
  await expect(pile.locator('[data-award="1187"]')).toContainText(names[0]);
  await pile.locator('[data-award="1186"]').hover();
  await expect(pile.locator('[data-award="1186"] .award-tip')).toBeVisible();
  await expect(pile.locator('[data-award="1186"] .award-tip')).toContainText(
    "立即获得 20 金券，并把两条航道改为公路",
  );
  await page.locator(".enterprise-track").screenshot({
    path: `test-results/${info.project.name}-maylander-awards.png`,
  });
  await pile.locator('[data-award="1187"] button').click();
  const detail = page.getByRole("dialog", { name: /持续收尾奖励/ });
  await expect(detail).toContainText("每回合收尾时获得 3 金券");
  await expect(detail.locator("img")).toHaveAttribute("src", /oripathy\/1187/);
});

test("保罗档案的帮派影响力：已放数量与上限在圆章里同一行居中", async ({
  page,
}, info) => {
  const { id } = await infectionFixture(page);
  setInfectionGame(id, (game) => {
    const p = game.players[0];
    p.oripathy!.entrepreneur = "paul";
    p.oripathy!.gangSlots = Object.entries(game.sites)
      .filter(([, s]) => s.slots.length >= 2 && !s.publicRoad)
      .slice(0, 3)
      .map(([sid, s]) => {
        s.slots[1] = p.id;
        return `${sid}:1`;
      });
    return game;
  });
  await page.reload();
  await page.getByRole("button", { name: "感染者档案", exact: true }).click();
  const badge = page.locator(".dossier-counter-limit");
  await badge.scrollIntoViewIfNeeded();
  await expect(page.locator(".dossier-counter > span")).toHaveText(
    "场上帮派影响力",
  );
  await expect(badge).toHaveText("3/ 4");
  const { ring, text, limit } = await badge.evaluate((b) => {
    const box = (r: DOMRect) => ({
      x: r.x,
      y: r.y,
      right: r.right,
      mid: r.y + r.height / 2,
      centre: r.x + r.width / 2,
    });
    const range = document.createRange();
    range.selectNodeContents(b);
    return {
      ring: box(b.getBoundingClientRect()),
      text: box(range.getBoundingClientRect()),
      limit: box(b.querySelector("small")!.getBoundingClientRect()),
    };
  });
  expect(Math.abs(limit.mid - ring.mid)).toBeLessThan(4);
  expect(Math.abs(text.centre - ring.centre)).toBeLessThan(2);
  expect(text.x).toBeGreaterThan(ring.x + 3);
  expect(text.right).toBeLessThan(ring.right - 3);
  // What the companies have left to give is on their own boards.
  await expect(page.locator(".oripathy-dossier")).not.toContainText("剩余授勋");
  await expect(page.locator(".oripathy-dossier")).not.toContainText(
    "可签安保合约",
  );
  await page.screenshot({
    path: `test-results/${info.project.name}-paul-dossier.png`,
    animations: "disabled",
  });
});

test("岩蹄安保企业板写明安保影响力和终身合约还剩多少", async ({
  page,
}, info) => {
  const { id } = await infectionFixture(page);
  let holder = "";
  setInfectionGame(id, (game) => {
    const sites = Object.entries(game.sites)
      .filter(([, s]) => s.slots.length >= 2 && !s.publicRoad)
      .slice(0, 3);
    for (const [, s] of sites) s.slots[1] = null;
    game.oripathy!.security = sites.map(([sid]) => `${sid}:1`);
    game.oripathy!.contracts = [game.players[0].id];
    holder = game.players[0].name;
    return game;
  });
  await page.reload();
  await expect(page.locator(".room-toolbar")).toContainText("感染者");
  const enterprise = page.getByRole("button", {
    name: "合作企业",
    exact: true,
  });
  if (!(await enterprise.isVisible())) {
    await page
      .getByRole("button", { name: "查看资源、玩家与城市", exact: true })
      .click();
  }
  await enterprise.click();
  await page.getByRole("button", { name: "查看岩蹄安保企业板" }).click();
  const supply = page.getByLabel("岩蹄安保供应");
  await expect(supply).toContainText("安保影响力5/ 8 供应剩余 · 场上 3");
  await expect(supply).toContainText(`终身安保合约1/ 2 剩余 · 持有：${holder}`);
  await expect(supply.locator(".named-player")).toHaveText(holder);
  await expect(supply.locator(".named-player")).toHaveCSS(
    "color",
    /rgb\((?!93, 70, 53)/,
  );
  await page.locator(".enterprise-desk").screenshot({
    path: `test-results/${info.project.name}-stonehoove-supply.png`,
  });
  const term = page.locator(".enterprise-track .rule-term", {
    hasText: "终身安保合约",
  });
  const tip = term.locator(".rule-term-tip");
  await expect(tip).toBeHidden();
  await term.hover();
  await expect(tip).toBeVisible();
  await expect(tip).toContainText("回合末常规采集");
  await expect(tip).toContainText("立即采集（如雷姆必拓 4 级）不受合约影响");
  await page.locator(".enterprise-desk").screenshot({
    path: `test-results/${info.project.name}-contract-tip.png`,
  });
  await page.mouse.move(5, 5);
  await expect(tip).toBeHidden();
});
