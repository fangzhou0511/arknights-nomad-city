import { test, expect, type Page } from "./fixtures/test.ts";
import { RoomStore } from "../../apps/server/src/store.ts";
import { applyCommand, projectView } from "../../packages/rules/src/engine.ts";
import { FACILITY_BY_ID, ROLE_BY_ID } from "../../packages/rules/src/data.ts";
import type { GameState } from "../../packages/rules/src/types.ts";
import { fixture } from "./fixtures/table.ts";

async function seed(page: Page, id: string, edit: (g: GameState) => GameState) {
  const store = new RoomStore(process.env.E2E_DATABASE_PATH!);
  let names: string[] = [];
  try {
    const room = store.get(id)!;
    room.game = edit(room.game!);
    names = room.game.players.map((p) => p.name);
    room.revision++;
    store.save(room);
  } finally {
    store.close();
  }
  await page.reload();
  return names;
}

/** Plays on with simple choices until the given round begins. */
function playTo(game: GameState, round: number) {
  for (let i = 0; i < 3000 && game.round < round; i++) {
    const parallel = game.parallel;
    const actor = parallel
      ? parallel.order.find((id) => !parallel.players[id].ready)!
      : (game.decision?.playerId ?? game.players[game.active].id);
    const actions = projectView(game, actor).actions;
    const action =
      game.decision || parallel
        ? (actions.find((a) => a.id === "done") ?? actions[0])
        : (actions.find((a) => a.id === "build") ??
          actions.find((a) => a.id === "deploy") ??
          actions.find((a) => a.id === "end") ??
          actions[0]);
    game = applyCommand(game, actor, action.command);
  }
  return game;
}

const texas = ROLE_BY_ID.texas.name;
const dorothy = ROLE_BY_ID.dorothy.name;

test("角色牌影响到别人时写明是谁、拿走什么；自己的影响力不写", async ({
  page,
}, info) => {
  const { id } = await fixture(page, "actions", 2);
  const [me, friend] = await seed(page, id, (g) => {
    const [a, b] = g.players;
    a.selected = null;
    a.revealed = true;
    a.played = [
      {
        role: "passenger",
        mode: "strategy",
        hits: [
          { side: "strategy", target: b.id, wallet: { ore: -3, score: 1 } },
        ],
      },
      {
        role: "liskarm",
        mode: "strategy-tactic",
        hits: [{ side: "tactic", target: b.id, removed: ["B-2"] }],
      },
    ];
    return g;
  });
  await page
    .locator(".game-sidebar .player-row")
    .first()
    .locator(".role-slot")
    .click();
  const cards = page
    .getByRole("dialog", { name: new RegExp(`^${me}第 \\d+ 回合的角色牌$`) })
    .locator(".role-popover-card");
  await expect(cards.nth(0).locator(".role-hits li")).toHaveText([
    `${friend}被取走 3 源石，获得 1 分`,
  ]);
  // 雷蛇's own placements say nothing; only the tactic's removal does.
  await expect(cards.nth(1).locator(".role-hits li")).toHaveText([
    `${friend}B-2 的影响力被移除`,
  ]);
  await page.screenshot({
    path: `test-results/${info.project.name}-role-hits.png`,
  });
});

test("头像左侧的角色牌位可点：翻开后显示用过的牌和策略或计谋，盖着时只说卡背", async ({
  page,
}, info) => {
  const { id } = await fixture(page, "actions", 2);
  const [me, friend] = await seed(page, id, (g) => {
    const [a, b] = g.players;
    a.selected = null;
    a.revealed = true;
    a.played = [{ role: "texas", mode: "tactic" }];
    b.selected = "w";
    b.revealed = false;
    return g;
  });
  const rows = page.locator(".game-sidebar .player-row");
  await expect(rows).toHaveCount(2, { timeout: 20000 });
  const slot = (row: number) => rows.nth(row).locator(".role-slot");

  // Used: face up, marked 计, and the slot is wider than a single back.
  await expect(slot(0)).toHaveAttribute("data-state", "played");
  await expect(slot(0).locator(".played-role b")).toHaveText("计");
  await expect(slot(0)).toHaveAttribute(
    "aria-label",
    new RegExp(`已用 ${texas}（计谋）`),
  );
  await expect(slot(0)).toHaveCSS("cursor", "pointer");
  // Still face down: a back, never the name.
  await expect(slot(1)).toHaveAttribute("data-state", "covered");
  await expect(slot(1).locator(".covered-back")).toHaveCount(1);
  await expect(rows.nth(1)).not.toContainText(ROLE_BY_ID.w.name);
  await rows.nth(0).screenshot({
    path: `test-results/${info.project.name}-role-slot.png`,
  });

  // The small card already shows what was used; the note only says to click.
  const tip = page.locator(".compact-tip");
  await slot(0).hover();
  await expect(tip).toHaveText("点击查看详细");
  await page.screenshot({
    path: `test-results/${info.project.name}-role-tip.png`,
  });

  const mine = page.getByRole("dialog", {
    name: new RegExp(`^${me}第 \\d+ 回合的角色牌$`),
  });
  await slot(0).click();
  await expect(mine).toBeVisible();
  await expect(tip).toHaveCount(0);
  // The slot opens the card, not the seat's city.
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await expect(mine).toContainText(texas);
  await expect(mine.locator(".role-popover-mode")).toHaveText("计谋");
  await expect(mine.locator("p.is-used")).toContainText("计谋 · 已发动");
  await expect(mine.locator("p.is-unused")).toContainText("策略");
  await page.screenshot({
    path: `test-results/${info.project.name}-role-popover.png`,
  });
  // Leaving it with the pointer closes it.
  const box = (await mine.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height + 60, {
    steps: 4,
  });
  await expect(mine).toBeHidden();

  await slot(1).click();
  const theirs = page.getByRole("dialog", { name: new RegExp(`^${friend}第`) });
  await expect(theirs).toContainText("本回合还没有翻开使用角色牌");
  await expect(theirs).toContainText("翻开使用前看不到是哪张");
  await expect(theirs).not.toContainText(ROLE_BY_ID.w.name);
  await theirs.getByRole("button", { name: "关闭" }).click();
  await expect(theirs).toBeHidden();
});

test("未抵押的留场角色在悬停、详情和城市列表都不虚构位置", async ({
  page,
}, info) => {
  const { id } = await fixture(page, "actions", 2);
  await seed(page, id, (g) => {
    g.players[0].persistent = [
      {
        roleId: "o-jessica",
        markers: 0,
        stash: [],
        sourceLabel: "历法角色",
        sourceShort: "历法",
      },
      {
        roleId: "mountain",
        markers: 0,
        stash: [],
        sourceLabel: "在光明中行",
        sourceShort: "光明",
      },
      {
        roleId: "o-gavial",
        markers: 0,
        stash: [],
        sourceLabel: "历法角色",
        sourceShort: "历法",
      },
    ];
    return g;
  });
  const chip = page.locator(".game-sidebar .lasting-chip[data-role=o-jessica]");
  await chip.hover();
  await expect(page.locator(".lasting-tip-status")).toHaveText("尚未抵押设施");
  await chip.click();
  const pop = page.locator(".lasting-popover");
  await expect(pop.locator(".lasting-popover-state")).toContainText(
    "尚未抵押设施",
  );
  await pop.screenshot({
    path: info.outputPath("mortgage.png"),
    animations: "disabled",
  });
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "我的城市", exact: true }).click();
  const list = page.locator(".persistent-effects");
  await expect(list).toContainText("尚未抵押设施");
  await expect(list).toContainText("留场时未发动技能");
  await expect(list).toContainText("尚未放置指示物");
  await expect(list).not.toContainText("NaN");
  await list.screenshot({
    path: info.outputPath("stays.png"),
    animations: "disabled",
  });
});

test("历法角色在侧栏区分来源，悬停和详情展示来源", async ({ page }, info) => {
  const { id } = await fixture(page, "actions", 2);
  await seed(page, id, (g) => {
    g.players[0].persistent = [
      {
        roleId: "fan-archetto",
        markers: 0,
        stash: [],
        sourceLabel: "历法角色",
      },
      { roleId: "dorothy", markers: 2, stash: [] },
      {
        roleId: "mountain",
        markers: 0,
        stash: [],
        sourceLabel: "在光明中行",
        sourceShort: "光明",
      },
    ];
    return g;
  });
  const row = page.locator(".game-sidebar .player-row").first();
  const chip = row.locator(".lasting-chip[data-role=fan-archetto]");
  const light = row.locator(".lasting-chip[data-role=mountain]");
  await expect(light.locator(".lasting-source")).toHaveText("光明");
  await expect(chip.locator(".lasting-source")).toHaveText("历法");
  const ordinary = row.locator(".lasting-chip[data-role=dorothy]");
  const size = await ordinary.evaluate((el) => getComputedStyle(el).fontSize);
  await expect(chip).toHaveCSS("font-size", size);
  await expect(chip.locator(".lasting-source")).toHaveCSS("font-size", size);
  await row.screenshot({
    path: info.outputPath("seat.png"),
    animations: "disabled",
  });
  await expect(chip).toContainText("空弦");
  await expect(chip).not.toHaveAttribute("title", /.+/);
  await chip.hover();
  const tip = page.locator(".hover-tip:has(.lasting-tip-status)");
  await expect(tip).toContainText("历法角色");
  await expect(tip).toContainText("建设得 2 金券");
  await expect(tip).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: info.outputPath("lasting-tip.png") });
  await chip.click();
  await expect(tip).toBeHidden();
  const detail = page.locator(".lasting-popover");
  await expect(detail.locator(".lasting-source")).toHaveText("历法角色");
  await detail.screenshot({ path: info.outputPath("lasting-source.png") });
  await page.keyboard.press("Escape");
  await light.click();
  await expect(detail.locator(".lasting-source")).toHaveText("在光明中行");
  await page.keyboard.press("Escape");
  await ordinary.hover();
  await expect(tip).toContainText("标记 2 / 4");
  await expect(tip).not.toContainText("历法角色");
  await page.getByRole("button", { name: "我的城市", exact: true }).click();
  const list = page.locator(".persistent-effects");
  await expect(list.locator(".lasting-source")).toHaveText([
    "历法角色",
    "在光明中行",
  ]);
  await list.screenshot({
    path: info.outputPath("roles.png"),
    animations: "disabled",
  });
  await list.locator(".persistent-role").first().click();
  const modal = page.getByRole("dialog", { name: "空弦", exact: true });
  await expect(modal.locator(".lasting-source")).toHaveText("历法角色");
  await modal.screenshot({
    path: info.outputPath("detail.png"),
    animations: "disabled",
  });
});

test("持续角色在侧栏有小标和标记数，人人可点开看牌面与标记，移出或按 Esc 关闭", async ({
  page,
}, info) => {
  const { id } = await fixture(page, "actions", 2);
  const [, friend] = await seed(page, id, (g) => {
    g.players[1].persistent = [
      { roleId: "dorothy", markers: 3, stash: [] },
      { roleId: "closure", markers: 0, stash: ["garage@0"] },
    ];
    return g;
  });
  const rows = page.locator(".game-sidebar .player-row");
  const chips = rows.nth(1).locator(".lasting-chip");
  await expect(chips).toHaveCount(2, { timeout: 20000 });
  await expect(chips.nth(0)).toContainText(dorothy);
  await expect(chips.nth(0).locator("b")).toHaveText("3");
  await expect(chips.nth(1).locator("b")).toHaveText("1");
  await expect(rows.nth(0).locator(".lasting-chip")).toHaveCount(0);
  await rows.nth(1).screenshot({
    path: `test-results/${info.project.name}-lasting-chips.png`,
  });

  await chips.nth(0).click();
  const card = page.getByRole("dialog", {
    name: `${friend}的持续角色：${dorothy}`,
  });
  await expect(card).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(1);
  // The whole card stays on screen, lifted above the seat if it must be.
  await expect
    .poll(async () => {
      const b = (await card.boundingBox())!;
      return b.y + b.height;
    })
    .toBeLessThanOrEqual(page.viewportSize()!.height);
  await expect(card).toContainText("标记 3 / 4");
  await expect(card.locator(".lasting-markers span")).toHaveCount(4);
  await expect(
    card.locator('.lasting-markers span[data-filled="true"]'),
  ).toHaveCount(3);
  await expect(card).toContainText(ROLE_BY_ID.dorothy.tactic);
  await page.screenshot({
    path: `test-results/${info.project.name}-lasting-popover.png`,
  });
  await page.keyboard.press("Escape");
  await expect(card).toBeHidden();

  await chips.nth(1).click();
  const closure = page.getByRole("dialog", { name: /的持续角色：/ });
  await expect(closure).toContainText("待建设施 1 张");
  // What the held facilities are, and each one's card a click away.
  await expect(closure).toContainText(
    `只有 ${friend} 能在建设时选用，公共供应里已经没有这几张`,
  );
  const garage = FACILITY_BY_ID.garage.name;
  await closure.getByRole("button", { name: `查看${garage}的牌面` }).click();
  const face = page.getByRole("dialog", { name: garage, exact: true });
  await expect(face).toBeVisible();
  await page.screenshot({
    path: `test-results/${info.project.name}-closure-stash.png`,
  });
  await page.keyboard.press("Escape");
  await expect(face).toBeHidden();
  if (!(await closure.isVisible())) await chips.nth(1).click();
  await expect(closure).toBeVisible();
  const box = (await closure.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height + 60, {
    steps: 4,
  });
  await expect(closure).toBeHidden();
});

test("回合小结列出本回合离场的角色牌", async ({ page }, info) => {
  const { id } = await fixture(page, "actions", 2);
  await expect(page.locator(".room-toolbar")).toBeVisible();
  await seed(page, id, (g) => {
    const me = g.players[0].id;
    g.players[0].persistent = [{ roleId: "closure", markers: 0, stash: [] }];
    g.decision = {
      playerId: me,
      kind: "fixture",
      title: "规则场景",
      options: [
        {
          id: "run",
          label: "执行",
          steps: [
            { kind: "close-empty-stash", actor: me, data: { role: "closure" } },
            { kind: "retire-role", actor: me, data: { role: "kaltsit" } },
          ],
        },
      ],
    };
    return playTo(applyCommand(g, me, { type: "choose", optionId: "run" }), 2);
  });
  await page.getByRole("button", { name: "拓荒日志" }).click();
  const journal = page.getByRole("dialog", { name: "拓荒日志" });
  await journal.getByRole("button", { name: "第 1 回合小结 ↗" }).click();
  const summary = page.getByRole("dialog", { name: "第 1 回合小结" });
  const moves = summary.locator(".round-summary-role-moves");
  await expect(moves).toContainText(
    `${ROLE_BY_ID.closure.name} 的持续效果结束，角色牌进入弃牌`,
  );
  await expect(moves.locator("li.is-exit")).toHaveCount(2);
  await expect(moves).toContainText(`${ROLE_BY_ID.kaltsit.name} 移出游戏`);
  await moves.screenshot({
    path: `test-results/${info.project.name}-round-summary-role-moves.png`,
  });
});
