import { test, expect } from "./fixtures/test.ts";
import { RoomStore } from "../../apps/server/src/store.ts";
import { fixture } from "./fixtures/table.ts";
import { applyCommand } from "../../packages/rules/src/engine.ts";
import { FACILITIES, PATTERNS } from "../../packages/rules/src/data.ts";

test("对手移除我的影响力时地图上提醒，悬停时保留；日志上滑后停住并可一键到底", async ({
  page,
}, info) => {
  const { id } = await fixture(page, "actions", 2);
  const slot = "A-02:0";
  const store = new RoomStore(process.env.E2E_DATABASE_PATH!);
  try {
    const room = store.get(id)!;
    const game = room.game!;
    const [me, rival] = game.players;
    game.sites["A-02"].slots[0] = me.id;
    game.decision = {
      playerId: me.id,
      kind: "fixture",
      title: "受控移除",
      options: [
        {
          id: "lose",
          label: "让对手移除",
          // The rival takes the piece, so the journal names the rival.
          steps: [{ kind: "remove-at", actor: rival.id, data: { slot } }],
        },
      ],
    };
    room.revision++;
    store.save(room);
  } finally {
    store.close();
  }
  await page.reload();

  // Scrolled up, the journal stays where the reader is.
  await page.getByRole("button", { name: "关闭弹窗" }).click();
  await page.getByRole("button", { name: "拓荒日志", exact: true }).click();
  const journal = page.locator(".journal-window .journal");
  await expect(journal).toBeVisible();
  // Opening follows the latest entry; wait for that before scrolling up.
  await expect
    .poll(() =>
      journal.evaluate((n) => n.scrollHeight - n.scrollTop - n.clientHeight),
    )
    .toBeLessThan(24);
  await page.waitForTimeout(400);
  await journal.evaluate((n) => (n.scrollTop = 0));
  await expect(page.locator(".journal-jump")).toHaveText("↓ 回到最新");

  await page.getByRole("button", { name: "进行行动" }).click();
  await page.getByRole("button", { name: "让对手移除", exact: true }).click();
  await page.getByRole("button", { name: "确认选择" }).click();

  const alert = page.locator(".removal-alert");
  await expect(alert).toHaveCount(1);
  await expect(alert).toHaveAttribute("aria-label", /移除了你的影响力/);
  await expect(page.locator(".journal-jump")).toContainText("条新记录");
  expect(await journal.evaluate((n) => n.scrollTop)).toBe(0);

  // Held while the pointer is on it, gone a second after it leaves.
  await alert.locator(".removal-ring").hover({ force: true });
  await page.waitForTimeout(5600);
  await expect(alert).toHaveCount(1);
  await page.screenshot({
    path: `test-results/${info.project.name}-removal-alert.png`,
  });
  await page.mouse.move(5, 5);
  await expect(alert).toHaveCount(0, { timeout: 1800 });

  await page.locator(".journal-jump").click();
  await expect(page.locator(".journal-jump")).toHaveCount(0);
  await expect
    .poll(() =>
      journal.evaluate((n) => n.scrollHeight - n.scrollTop - n.clientHeight),
    )
    .toBeLessThan(24);
  await page.screenshot({
    path: `test-results/${info.project.name}-journal-latest.png`,
  });
});

test("对手没动我的影响力时，提醒五秒后自己消失", async ({ page }) => {
  const { id } = await fixture(page, "actions", 2);
  const store = new RoomStore(process.env.E2E_DATABASE_PATH!);
  try {
    const room = store.get(id)!;
    const game = room.game!;
    const [me, rival] = game.players;
    game.sites["A-02"].slots[0] = me.id;
    game.decision = {
      playerId: me.id,
      kind: "fixture",
      title: "受控移除",
      options: [
        {
          id: "lose",
          label: "让对手移除",
          steps: [
            { kind: "remove-at", actor: rival.id, data: { slot: "A-02:0" } },
          ],
        },
      ],
    };
    room.revision++;
    store.save(room);
  } finally {
    store.close();
  }
  await page.reload();
  await page.getByRole("button", { name: "让对手移除", exact: true }).click();
  await page.getByRole("button", { name: "确认选择" }).click();
  const alert = page.locator(".removal-alert");
  await expect(alert).toHaveCount(1);
  await page.waitForTimeout(4000);
  await expect(alert).toHaveCount(1);
  await expect(alert).toHaveCount(0, { timeout: 2000 });
});

test("遮暗棋桌的弹窗开着时提醒不计时，关闭后才开始五秒", async ({ page }) => {
  const { id } = await fixture(page, "actions", 2);
  const store = new RoomStore(process.env.E2E_DATABASE_PATH!);
  try {
    const room = store.get(id)!;
    const game = room.game!;
    const [me, rival] = game.players;
    game.sites["A-02"].slots[0] = me.id;
    game.decision = {
      playerId: me.id,
      kind: "fixture",
      title: "受控移除",
      options: [
        {
          id: "lose",
          label: "让对手移除",
          // A follow-up choice keeps the action window open after the removal.
          steps: [
            { kind: "remove-at", actor: rival.id, data: { slot: "A-02:0" } },
            { kind: "pay-basic", actor: me.id, data: { count: 1 } },
          ],
        },
      ],
    };
    room.revision++;
    store.save(room);
  } finally {
    store.close();
  }
  await page.reload();
  await page.getByRole("button", { name: "让对手移除", exact: true }).click();
  await page.getByRole("button", { name: "确认选择" }).click();
  const alert = page.locator(".removal-alert");
  await expect(alert).toHaveCount(1);
  await expect(page.locator("dialog.modal[open]")).toHaveCount(1);
  await page.waitForTimeout(5800);
  await expect(alert).toHaveCount(1);
  await page.getByRole("button", { name: "关闭弹窗" }).click();
  await expect(page.locator("dialog.modal[open]")).toHaveCount(0);
  await page.waitForTimeout(4000);
  await expect(alert).toHaveCount(1);
  await expect(alert).toHaveCount(0, { timeout: 2000 });
});

test("建设时城市格标出已用于宣告的设施", async ({ page }, info) => {
  const { id } = await fixture(page, "actions", 2);
  const store = new RoomStore(process.env.E2E_DATABASE_PATH!);
  try {
    const room = store.get(id)!;
    let g = room.game!;
    const me = g.players[0];
    me.wallet = { rock: 30, ore: 30, iron: 30, prime: 5, cash: 200, score: 0 };
    const [a, b] = FACILITIES.slice(0, 2).map((f) => f.id);
    me.built = {
      "7": { cardId: a, used: true },
      "8": { cardId: b, used: false },
    };
    g = applyCommand(g, me.id, { type: "main", action: "build" });
    room.game = g;
    room.revision++;
    store.save(room);
  } finally {
    store.close();
  }
  await page.reload();
  const picker = page.locator(".build-picker");
  await expect(picker).toBeVisible({ timeout: 20000 });
  await picker.locator(".build-card > button:first-child").first().click();
  const grid = picker.locator(".build-city-grid");
  await expect(grid.locator("button.is-declared")).toHaveCount(1);
  await expect(grid.locator("button").nth(7)).toHaveClass(/is-declared/);
  await expect(grid.locator("button").nth(7)).toContainText("已宣告");
  await expect(grid.locator("button").nth(8)).not.toContainText("已宣告");
  await expect(picker.locator(".declared-hint")).toBeVisible();
  await page.screenshot({
    path: `test-results/${info.project.name}-declared-cells.png`,
    animations: "disabled",
  });
});

test("点已宣告的样式高亮它的设施，放回牌盒的格子也标出来", async ({
  page,
}, info) => {
  const { id } = await fixture(page, "actions", 2);
  const store = new RoomStore(process.env.E2E_DATABASE_PATH!);
  try {
    const room = store.get(id)!;
    const g = room.game!;
    const me = g.players[0];
    const [a, b] = FACILITIES.slice(0, 2).map((f) => f.id);
    // Cell 9 held a 临时聚居点 that went back to the box after the claim.
    me.built = {
      "7": { cardId: a, used: true },
      "10": { cardId: b, used: true },
    };
    me.claims = [
      {
        patternId: PATTERNS[0].id,
        cooldown: 0,
        uses: -1,
        cells: ["7", "9", "10"],
      },
    ];
    g.decision = null;
    room.revision++;
    store.save(room);
  } finally {
    store.close();
  }
  await page.reload();
  await page.getByRole("button", { name: "我的城市", exact: true }).click();
  const modal = page.locator(".city-window");
  await modal.locator(".claim-card-face").first().click();
  const members = modal.locator(".city-cell.claim-member");
  await expect(members).toHaveCount(3);
  await expect(modal.locator('.city-cell[data-cell="9"]')).toContainText(
    "设施已移出城市",
  );
  // The details button keeps readable text when the pointer is on it.
  const details = modal.getByRole("button", { name: "查看组合条件" }).first();
  await details.hover();
  await expect(details).toHaveCSS("color", "rgb(47, 36, 20)");
  await page.screenshot({
    path: `test-results/${info.project.name}-claim-focus.png`,
    animations: "disabled",
  });
});

test("特殊行动写出这次的效果，例如军工化区域放几个影响力", async ({
  page,
}, info) => {
  const { id } = await fixture(page, "actions", 2);
  const store = new RoomStore(process.env.E2E_DATABASE_PATH!);
  try {
    const room = store.get(id)!;
    const g = room.game!;
    const me = g.players[0];
    me.claims = [0, 1, 2].map(() => ({
      patternId: "military",
      cooldown: 0,
      uses: -1,
    }));
    if (!g.patterns.includes("military")) g.patterns.push("military");
    g.decision = null;
    room.revision++;
    store.save(room);
  } finally {
    store.close();
  }
  await page.reload();
  await page.getByRole("button", { name: "进行行动" }).click();
  const special = page.locator(".special-action-label").filter({
    hasText: "军工化区域",
  });
  await expect(special.locator(".special-effect")).toHaveText(
    "放置 3 个影响力（已达上限 3）",
  );
  await special.scrollIntoViewIfNeeded();
  await page.screenshot({
    path: `test-results/${info.project.name}-special-effect.png`,
  });
});

test("收尾顺序的选项标出来源，例如 W 策略的收尾移除", async ({
  page,
}, info) => {
  const { id } = await fixture(page, "actions", 2);
  const store = new RoomStore(process.env.E2E_DATABASE_PATH!);
  try {
    const room = store.get(id)!;
    const game = room.game!;
    const me = game.players[0];
    // Only cleanups that can change something are listed.
    game.sites["A-02"].slots[0] = me.id;
    game.sites["B-01"].slots[0] = me.id;
    me.wallet.rock = 2;
    game.decision = {
      playerId: me.id,
      kind: "fixture",
      title: "进入收尾",
      options: [
        {
          id: "cleanup",
          label: "进入收尾",
          steps: [
            {
              kind: "cleanup-order",
              actor: me.id,
              data: {
                effects: [
                  {
                    kind: "remove",
                    actor: me.id,
                    data: { count: 2, who: "self", source: "W · 策略" },
                  },
                  {
                    kind: "conditional",
                    actor: me.id,
                    data: {
                      cost: { rock: 2 },
                      steps: [
                        { kind: "place", actor: me.id, data: { count: 1 } },
                      ],
                    },
                  },
                ],
              },
            },
          ],
        },
      ],
    };
    room.revision++;
    store.save(room);
  } finally {
    store.close();
  }
  await page.reload();
  await page.getByRole("button", { name: "进入收尾", exact: true }).click();
  await page.getByRole("button", { name: /确认选择/ }).click();
  const options = page.locator(".action-button");
  await expect(
    options.filter({ hasText: "W · 策略：收回 2 个临时放置的影响力" }),
  ).toHaveCount(1);
  await options.filter({ hasText: "W · 策略" }).click();
  await page.screenshot({
    path: `test-results/${info.project.name}-cleanup-source.png`,
  });
});

test("设施供应里查看城市时也标出已宣告的设施", async ({ page }, info) => {
  const { id } = await fixture(page, "actions", 2);
  const store = new RoomStore(process.env.E2E_DATABASE_PATH!);
  try {
    const room = store.get(id)!;
    const g = room.game!;
    const [a, b] = FACILITIES.slice(0, 2).map((f) => f.id);
    g.players[0].built = {
      ...g.players[0].built,
      "6": { cardId: a, used: true },
      "9": { cardId: b, used: false },
      "10": {
        cardId: FACILITIES.find((f) => f.color === "wild")!.id,
        used: false,
      },
    };
    g.decision = null;
    room.revision++;
    store.save(room);
  } finally {
    store.close();
  }
  await page.reload();
  await page.getByRole("button", { name: "设施供应与城市样式" }).click();
  await page.locator(".supply-city-toggle").click();
  const peek = page.locator(".supply-city-peek");
  await expect(peek.locator(".supply-city-cell.is-used")).toHaveCount(1);
  await expect(peek.locator(".supply-declared")).toHaveText(["已宣告"]);
  await expect(peek.locator(".supply-declared-hint")).toContainText("1 座");
  await peek.scrollIntoViewIfNeeded();
  await page.screenshot({
    path: `test-results/${info.project.name}-supply-declared.png`,
  });
  // Resting on a facility shows what it does in a styled note, above the
  // window, in place of the browser's own tooltip.
  const cell = peek.locator(".supply-city-cell.is-used");
  await expect(cell).not.toHaveAttribute("title");
  await cell.hover();
  const tip = page.locator(".facility-tip");
  await expect(tip.locator("header b")).toHaveText(FACILITIES[0].name);
  await expect(tip.locator("p").first()).toHaveText(/^入场.+/);
  await expect(tip.locator("footer")).toContainText("已用于宣告");
  expect(await tip.evaluate((el) => el.matches(":popover-open"))).toBe(true);
  await page.screenshot({
    path: `test-results/${info.project.name}-facility-tip.png`,
  });
  await page.mouse.move(2, 2);
  await expect(tip).toHaveCount(0);
});
