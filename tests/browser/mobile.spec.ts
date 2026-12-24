import { openHomeLobby } from "./fixtures/rooms.ts";
import { test, expect, type Page, type Locator } from "@playwright/test";
import { fixture } from "./fixtures/table.ts";
import { RoomStore } from "../../apps/server/src/store.ts";
import { applyCommand } from "../../packages/rules/src/engine.ts";

async function skipWelcome(page: Page) {
  await page.addInitScript(() =>
    sessionStorage.setItem("nomad:fullscreen-prompt:1", "1"),
  );
}
function read(id: string) {
  const store = new RoomStore(process.env.E2E_DATABASE_PATH!);
  try {
    return store.get(id)!;
  } finally {
    store.close();
  }
}
async function fits(page: Page, element: Locator) {
  await element.evaluate(async (node) => {
    node.getBoundingClientRect();
    await Promise.all(
      node
        .getAnimations()
        .filter(
          (animation) =>
            animation.effect?.getComputedTiming().iterations !== Infinity,
        )
        .map((animation) => animation.finished.catch(() => {})),
    );
  });
  const box = (await element.boundingBox())!;
  const viewport = page.viewportSize()!;
  expect(box.x).toBeGreaterThanOrEqual(-1);
  expect(box.y).toBeGreaterThanOrEqual(-1);
  expect(box.x + box.width).toBeLessThanOrEqual(viewport.width + 1);
  expect(box.y + box.height).toBeLessThanOrEqual(viewport.height + 1);
}
async function tapCard(page: Page, card: Locator) {
  await page.locator(".hand-cards").evaluate(async (node) => {
    node.getBoundingClientRect();
    await Promise.all(
      node
        .getAnimations()
        .map((animation) => animation.finished.catch(() => {})),
    );
  });
  const point = await card.evaluate((element) => {
    const b = element.getBoundingClientRect();
    for (
      let y = Math.max(0, b.top) + 8;
      y < Math.min(innerHeight, b.bottom) - 8;
      y += 8
    )
      for (
        let x = Math.max(0, b.left) + 8;
        x < Math.min(innerWidth, b.right) - 8;
        x += 8
      )
        if (document.elementFromPoint(x, y)?.closest(".hand-card") === element)
          return { x, y };
    return null;
  });
  expect(point).toBeTruthy();
  await page.touchscreen.tap(point!.x, point!.y);
}
test("手机启程提示和表单适配竖屏与横屏，取消后可直接建房", async ({
  page,
}, info) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await expect(page.locator(".phone-layout")).toBeVisible();
  const welcome = page.getByRole("dialog", { name: "全屏体验更佳" });
  await fits(page, welcome);
  const enter = welcome.getByRole("button", { name: /全屏体验/ });
  await enter.scrollIntoViewIfNeeded();
  await fits(page, enter);
  await page.screenshot({
    path: info.outputPath("phone-welcome.png"),
    animations: "disabled",
  });
  await welcome.getByRole("button", { name: "窗口进入", exact: true }).tap();
  await openHomeLobby(page);
  await page.getByLabel("企业家昵称").fill("手机上的企业家");
  await expect(page.getByLabel("企业家昵称")).toHaveCSS("font-size", "16px");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - innerWidth,
    ),
  ).toBeLessThanOrEqual(1);
  await page.getByRole("button", { name: "创建新房间", exact: true }).tap();
  await expect(page.locator(".assembly-seat.is-mine")).toContainText(
    "手机上的企业家",
  );
  await expect(page.locator(".scene-transition")).toHaveCount(0);
  await page.screenshot({
    path: info.outputPath("phone-lobby.png"),
    animations: "disabled",
  });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - innerWidth,
    ),
  ).toBeLessThanOrEqual(1);
  expect(errors).toEqual([]);
});

test("全屏授权后才申请横屏，旋转保留输入，退出释放方向", async ({ page }) => {
  await page.addInitScript(() => {
    let full = false;
    (window as any).__displayCalls = [];
    Object.defineProperty(document, "fullscreenElement", {
      configurable: true,
      get: () => (full ? document.documentElement : null),
    });
    Element.prototype.requestFullscreen = async () => {
      (window as any).__displayCalls.push("fullscreen");
      full = true;
      document.dispatchEvent(new Event("fullscreenchange"));
    };
    document.exitFullscreen = async () => {
      full = false;
      document.dispatchEvent(new Event("fullscreenchange"));
    };
    Object.defineProperty(screen, "orientation", {
      configurable: true,
      value: {
        lock: async (direction: string) => {
          (window as any).__displayCalls.push(direction);
        },
        unlock: () => {
          (window as any).__displayCalls.push("unlock");
        },
      },
    });
  });
  await page.goto("/");
  expect(await page.evaluate(() => (window as any).__displayCalls)).toEqual([]);
  await page.getByRole("button", { name: /全屏体验/ }).tap();
  await expect(page.locator(".fullscreen-welcome")).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).__displayCalls)).toEqual([
    "fullscreen",
    "landscape",
  ]);
  await openHomeLobby(page);
  await page.getByLabel("企业家昵称").fill("旋转保留名字");
  await page.setViewportSize({ width: 844, height: 390 });
  await expect(page.getByLabel("企业家昵称")).toHaveValue("旋转保留名字");
  await expect(page.locator(".phone-rotate-hint")).toHaveCount(0);
  await page.getByRole("button", { name: "退出全屏", exact: true }).tap();
  expect(await page.evaluate(() => (window as any).__displayCalls)).toEqual([
    "fullscreen",
    "landscape",
    "unlock",
  ]);
});

for (const denied of ["lock", "fullscreen"] as const)
  test(denied + " 被拒绝时继续游戏，横放后自动适配", async ({ page }) => {
    await page.addInitScript((denied) => {
      let full = false;
      Object.defineProperty(document, "fullscreenElement", {
        configurable: true,
        get: () => (full ? document.documentElement : null),
      });
      Element.prototype.requestFullscreen = async () => {
        if (denied === "fullscreen")
          throw new DOMException("Not supported", "NotSupportedError");
        full = true;
        document.dispatchEvent(new Event("fullscreenchange"));
      };
      Object.defineProperty(screen, "orientation", {
        configurable: true,
        value: {
          lock: async () => {
            throw new DOMException("Denied", "NotSupportedError");
          },
          unlock: () => {},
        },
      });
    }, denied);
    await page.goto("/");
    await page.getByRole("button", { name: /全屏体验/ }).tap();
    await expect(page.locator(".fullscreen-welcome")).toHaveCount(0);
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.locator(".phone-rotate-hint")).toContainText("横放手机");
    await page.setViewportSize({ width: 844, height: 390 });
    await expect(page.locator(".phone-rotate-hint")).toHaveCount(0);
    await expect(
      page.getByRole("heading", { name: "明日方舟 游城拓荒" }),
    ).toBeVisible();
  });

test("手机交易零金券先卖再买，刷新后只结算一次", async ({ page }, info) => {
  await skipWelcome(page);
  const { id } = await fixture(page, "actions", 2, (g) => {
    const me = g.players[0];
    g.market = ["fan-trade-street@t"];
    me.wallet = { rock: 0, ore: 0, iron: 1, prime: 0, cash: 12, score: 0 };
    const start = applyCommand(g, me.id, { type: "main", action: "build" });
    return applyCommand(start, me.id, {
      type: "choose",
      optionId: "fan-trade-street@t:0:cash",
    });
  });
  const desk = page.locator(".trade-desk");
  await expect(desk).toBeVisible({ timeout: 20000 });
  const before = read(id).game!.revision;
  const buy = desk.getByRole("button", { name: "买入 1 源岩" });
  await expect(buy).toBeDisabled();
  await desk.getByRole("button", { name: "卖出 1 异铁" }).tap();
  await buy.tap();
  await expect(desk).toContainText("金券 0 → 1");
  const confirm = desk.getByRole("button", { name: /确认交易/ });
  await fits(page, confirm);
  await page.screenshot({
    path: info.outputPath("trade.png"),
    animations: "disabled",
  });
  await confirm.tap();
  await expect(desk).toHaveCount(0);
  await page.reload();
  await expect(page.locator(".connection")).toContainText("已连接");
  const after = read(id).game!;
  expect(after.revision).toBe(before + 1);
  expect(after.players[0].wallet).toMatchObject({ rock: 1, iron: 0, cash: 1 });
});

test("手机建造可以点选设施和格子预览余额", async ({ page }, info) => {
  await skipWelcome(page);
  await fixture(page, "actions", 2, (g) =>
    applyCommand(g, g.players[0].id, { type: "main", action: "build" }),
  );
  const picker = page.locator(".build-picker");
  await expect(picker).toBeVisible({ timeout: 20000 });
  await picker.locator("[data-build-id]").first().tap();
  await picker.locator(".build-city-grid button:enabled").first().tap();
  const payment = picker.locator(".payment-options button").last();
  await expect(payment).toBeVisible();
  await payment.tap();
  await page.screenshot({
    path: info.outputPath("touch-build.png"),
    animations: "disabled",
  });
  await expect(page.getByRole("button", { name: /确认选择/ })).toBeEnabled();
});

test("手机调度可逐次放弃移动，刷新后保留剩余次数与原棋子", async ({ page }) => {
  await skipWelcome(page);
  const { id } = await fixture(page, "actions", 3, (game) => {
    const me = game.players[0];
    game.sites[me.city!].slots[0] = me.id;
    return applyCommand(game, me.id, { type: "main", action: "shift" });
  });
  const before = read(id).game!;
  for (const remaining of [1, 0]) {
    await expect(page.locator(".connection")).toContainText("已连接");
    const panel = page.locator(".window-composer");
    if (!(await panel.isVisible()))
      await page.getByRole("button", { name: "进行行动" }).tap();
    const skip = panel.getByRole("button", { name: /不移动影响力/ });
    await expect(skip).toBeVisible();
    await fits(page, skip);
    await skip.tap();
    const confirm = panel.getByRole("button", { name: /^确认/ });
    await fits(page, confirm);
    await confirm.tap();
    await expect
      .poll(() => read(id).game!.decision?.title ?? "")
      .toBe(remaining ? "移动影响力 · 剩 1 次" : "");
    if (remaining) await page.reload();
  }
  const after = read(id).game!;
  expect(after.sites).toEqual(before.sites);
  expect(after.log.slice(before.log.length).map((e) => e.text)).toEqual([
    "不移动影响力",
    "不移动影响力",
  ]);
});

test("手机配件盘查看未抵押的留场角色", async ({ page }, info) => {
  await skipWelcome(page);
  await fixture(page, "actions", 2, (game) => {
    game.players[0].persistent = [
      {
        roleId: "o-jessica",
        markers: 0,
        stash: [],
        sourceLabel: "历法角色",
        sourceShort: "历法",
      },
    ];
    return game;
  });
  await page.getByRole("button", { name: "查看资源、玩家与城市" }).tap();
  await page.locator(".game-sidebar .lasting-chip[data-role=o-jessica]").tap();
  const pop = page.locator(".lasting-popover");
  await expect(pop.locator(".lasting-popover-state")).toContainText(
    "尚未抵押设施",
  );
  await expect(pop.locator(".lasting-source")).toHaveText("历法角色");
  await fits(page, pop);
  await page.screenshot({
    path: info.outputPath("phone.png"),
    animations: "disabled",
  });
});

test("手机配件盘点开角色牌，策略与计谋分别展示对手的损益", async ({ page }) => {
  await skipWelcome(page);
  const { id } = await fixture(page, "actions", 4, (game) => {
    const [me, friend] = game.players;
    me.selected = null;
    me.revealed = true;
    me.played = [
      {
        role: "passenger",
        mode: "strategy",
        hits: [
          {
            side: "strategy",
            target: friend.id,
            wallet: { ore: -3, score: 1 },
          },
        ],
      },
      {
        role: "liskarm",
        mode: "strategy-tactic",
        hits: [{ side: "tactic", target: friend.id, removed: ["B-2"] }],
      },
    ];
    return game;
  });
  const friend = read(id).game!.players[1].name;
  await page.getByRole("button", { name: "查看资源、玩家与城市" }).tap();
  await page
    .locator(".game-sidebar .player-row")
    .first()
    .locator(".role-slot")
    .tap();
  const dialog = page.getByRole("dialog", { name: /回合的角色牌$/ });
  await expect(dialog).toBeVisible();
  await fits(page, dialog);
  const hits = dialog.locator(".role-hits li");
  await expect(hits).toHaveText([
    `${friend}被取走 3 源石，获得 1 分`,
    `${friend}B-2 的影响力被移除`,
  ]);
  for (const hit of await hits.all()) {
    await hit.scrollIntoViewIfNeeded();
    await fits(page, hit);
  }
});

test("触控棋桌占满视野，配件盘查看城市后可直接部署", async ({ page }, info) => {
  await skipWelcome(page);
  const { id } = await fixture(page);
  const before = read(id);
  await fits(page, page.locator(".game-layout"));
  await fits(page, page.locator(".board-viewport"));
  expect(
    (await page.locator(".board-viewport").boundingBox())!.height,
  ).toBeGreaterThan(150);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollHeight - innerHeight,
    ),
  ).toBeLessThanOrEqual(1);
  await expect(page.locator(".phone-phase-bar")).toContainText("第 1/8 回合");
  await expect(page.locator(".entrepreneur-station .map-prompt")).toBeHidden();
  await expect(page.locator(".active-entrepreneur")).toBeHidden();
  const score = page.getByRole("button", {
    name: "回合与终局计分 ▾",
    exact: true,
  });
  await fits(page, score);
  await score.tap();
  const reference = page.getByRole("dialog", {
    name: "回合与终局计分",
    exact: true,
  });
  await fits(page, reference);
  await expect(reference.locator(".round-track .current")).toHaveText("1");
  await expect(reference.locator("img")).toBeVisible();
  await reference.getByRole("button", { name: "关闭计分说明" }).tap();
  await expect(page.locator(".turn-announcement")).toHaveCount(0);
  await page.screenshot({
    path: info.outputPath("phone-complete-table.png"),
    animations: "disabled",
    scale: "css",
  });
  await expect(page.locator(".game-sidebar")).toBeHidden();
  await expect(page.locator(".board-toolbar")).toBeHidden();
  await expect(page.getByRole("button", { name: "调整棋盘视野" })).toHaveCount(
    0,
  );
  await fits(page, page.locator(".board-surface"));
  await expect(page.locator(".phone-resource-hud [data-resource]")).toHaveCount(
    6,
  );
  await page.getByRole("button", { name: "查看资源、玩家与城市" }).tap();
  await expect(page.locator(".game-sidebar")).toBeVisible();
  await fits(page, page.locator(".game-sidebar"));
  await page.getByRole("button", { name: "我的城市", exact: true }).tap();
  const city = page.locator(".city-window");
  await expect(city).toBeVisible();
  await fits(page, city);
  await city.getByRole("button", { name: "关闭弹窗" }).tap();
  if (await page.locator(".game-sidebar").isVisible())
    await page.getByRole("button", { name: "关闭配件盘" }).tap();
  await page.locator(".deployment-slot").first().tap();
  await expect(page.locator(".placement-panel")).toBeVisible();
  await fits(page, page.locator(".placement-panel"));
  const placementBox = (await page.locator(".placement-panel").boundingBox())!,
    phaseBox = (await page.locator(".phone-phase-bar").boundingBox())!;
  expect(placementBox.y).toBeGreaterThanOrEqual(phaseBox.y + phaseBox.height);
  await expect(page.locator(".map-dock")).toBeHidden();
  await expect(page.locator(".fan-hand.is-folded .hand-cards")).toBeHidden();
  expect(read(id).revision).toBe(before.revision);
  await fits(page, page.getByRole("button", { name: /确认放置/ }));
  await page.screenshot({
    path: info.outputPath("phone-deployment.png"),
    animations: "disabled",
  });
  await page.getByRole("button", { name: /确认放置/ }).tap();
  await expect(page.locator(".room-toolbar")).toHaveAttribute(
    "data-revision",
    String(before.revision + 2),
  );
  await page.getByRole("button", { name: "声音设置" }).tap();
  const audio = page.getByRole("dialog", { name: "声音与音乐" });
  await fits(page, audio);
  await audio.getByRole("button", { name: "关闭弹窗" }).tap();
});

test("手指选牌、收放扇面与确认盖放，旋转刷新不丢席位", async ({
  page,
}, info) => {
  await skipWelcome(page);
  const { id } = await fixture(page, "select");
  await expect(page.locator(".fan-hand")).toHaveClass(/is-expanded/);
  const card = page.locator(".hand-card.playable").first();
  const initial = read(id);
  await tapCard(page, card);
  await expect(card).toHaveAttribute("aria-pressed", "true");
  expect(read(id).revision).toBe(initial.revision);
  await fits(page, page.getByRole("button", { name: "确认盖放", exact: true }));
  await page.screenshot({
    path: info.outputPath("phone-role-hand.png"),
    animations: "disabled",
  });
  await page.locator(".fan-toggle").tap();
  await expect(page.locator(".fan-hand")).toHaveClass(/is-folded/);
  await page.locator(".fan-toggle").tap();
  await page.getByRole("button", { name: "确认盖放", exact: true }).tap();
  await expect(page.locator(".room-toolbar")).not.toHaveAttribute(
    "data-revision",
    String(initial.revision),
  );
  const covered = read(id).game!.players[0].selected;
  expect(covered).toBeTruthy();
  await page.setViewportSize({ width: 844, height: 390 });
  await page.reload();
  await expect(page.locator(".connection")).toContainText("已连接");
  expect(read(id).game!.players[0].selected).toBe(covered);
  await expect(page.locator(".selected-role")).toBeVisible();
});

test("双指手势保持完整棋盘，结束手势不误放棋子", async ({
  page,
  browserName,
}) => {
  test.skip(
    browserName !== "chromium",
    "Native multi-touch injection is provided by Chromium CDP",
  );
  await skipWelcome(page);
  const { id } = await fixture(page);
  const before = read(id);
  const rect = (await page.locator(".board-viewport").boundingBox())!;
  const cx = rect.x + rect.width / 2,
    cy = rect.y + rect.height / 2;
  const session = await page.context().newCDPSession(page);
  const points = (gap: number) => [
    { x: cx - gap, y: cy, id: 0 },
    { x: cx + gap, y: cy, id: 1 },
  ];
  await session.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: points(24),
  });
  for (const gap of [32, 44, 56])
    await session.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: points(gap),
    });
  await session.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });
  await expect(page.locator(".board-viewport")).not.toHaveClass(/can-pan/);
  await fits(page, page.locator(".board-surface"));
  expect(
    await page
      .locator(".board-viewport")
      .evaluate((el) => ({ left: el.scrollLeft, top: el.scrollTop })),
  ).toEqual({ left: 0, top: 0 });
  expect(read(id).revision).toBe(before.revision);
  await expect(
    page.locator(
      ".placement-panel, .influence-preview, .route-panel, dialog[open]",
    ),
  ).toHaveCount(0);
});

test("手机房间与长说明固定一屏，翻页可到末尾并返回", async ({ page }, info) => {
  await skipWelcome(page);
  const { id } = await fixture(page);
  await page.getByRole("button", { name: "返回房间大厅", exact: true }).tap();
  await fits(page, page.locator(".assembly-lobby"));
  await fits(page, page.getByRole("button", { name: /返回棋桌/ }));
  for (const seat of await page.locator(".assembly-seat").all())
    await fits(page, seat);
  await page.getByRole("button", { name: /拓荒档案/ }).tap();
  const dossier = page.locator("#phone-room-dossier");
  await fits(page, dossier);
  await page.getByRole("button", { name: "关闭拓荒档案" }).tap();
  await page.getByRole("button", { name: /返回棋桌/ }).tap();
  await page.getByRole("button", { name: "声音设置" }).tap();
  const sheet = page.getByRole("dialog", { name: "声音与音乐" });
  await fits(page, sheet);
  await fits(page, sheet.locator(".music-sleeve"));
  await expect(sheet.locator(".music-sleeve")).toBeInViewport({ ratio: 1 });
  await fits(page, sheet.getByRole("button", { name: "下一首", exact: true }));
  await page.screenshot({
    path: info.outputPath("phone-music-player.png"),
    animations: "disabled",
    scale: "css",
  });
  await sheet.getByRole("button", { name: "音量与音效", exact: true }).tap();
  await expect(sheet.getByRole("slider", { name: "总音量" })).toBeVisible();
  await sheet.getByRole("button", { name: "角色语音", exact: true }).tap();
  await expect(sheet.getByRole("combobox", { name: "语音语言" })).toBeVisible();
  await sheet.getByRole("button", { name: "关闭弹窗" }).tap();
  const store = new RoomStore(process.env.E2E_DATABASE_PATH!);
  try {
    const room = store.get(id)!;
    room.game!.log = Array.from({ length: 40 }, (_, i) => ({
      seq: i + 1,
      round: 1,
      actor: null,
      text: `翻页验收记录 ${i + 1}`,
    }));
    room.revision++;
    store.save(room);
  } finally {
    store.close();
  }
  await page.reload();
  await page.getByRole("button", { name: "拓荒日志", exact: true }).tap();
  const journal = page.getByRole("dialog", { name: "拓荒日志" });
  const next = journal.getByRole("button", { name: "下一页 →", exact: true });
  const view = journal.locator(".journal");
  const previous = journal.getByRole("button", {
    name: "← 上一页",
    exact: true,
  });
  await expect(next).toBeVisible();
  // The floating journal follows the latest entry when it opens.
  await expect(previous).toBeEnabled();
  await expect(next).toBeDisabled();
  const initial = await view.evaluate((el) => el.scrollTop);
  await previous.tap();
  await expect(next).toBeEnabled();
  expect(await view.evaluate((el) => el.scrollTop)).toBeLessThan(initial);
  await page.screenshot({
    path: info.outputPath("phone-paged-journal.png"),
    animations: "disabled",
    scale: "css",
  });
  while (await next.isEnabled()) await next.tap();
  await fits(page, journal.getByRole("button", { name: "关闭窗口" }));
  const lastEntry = journal.locator(".journal-entry").last();
  await fits(page, lastEntry);
  // WebKit rounds the clipped border to a fractional pixel (e.g. 0.9996).
  // Keep the entire row visible without requiring an exact floating-point 1.
  await expect(lastEntry).toBeInViewport({ ratio: 0.999 });
  while (await previous.isEnabled()) await previous.tap();
  expect(await view.evaluate((el) => el.scrollTop)).toBe(0);
  expect(
    await page.evaluate(() => ({
      x: scrollX,
      y: scrollY,
      width: document.documentElement.scrollWidth - innerWidth,
      height: document.documentElement.scrollHeight - innerHeight,
    })),
  ).toEqual({ x: 0, y: 0, width: 0, height: 0 });
  expect(read(id).game!.phase).toBe("actions");
});

test("手机事件卡、结果按钮与合作企业长内容可查看和关闭", async ({
  page,
}, info) => {
  await skipWelcome(page);
  const { id } = await fixture(page);
  const store = new RoomStore(process.env.E2E_DATABASE_PATH!);
  try {
    const room = store.get(id)!,
      game = room.game!;
    const actor = game.players[0].id;
    const node = game.board.nodes.find(
      (node) => node.tier === "green" && !game.sites[node.id].resource,
    )!;
    game.expansion = room.expansion = true;
    game.activeEnterprises = ["bank", "heide"];
    for (const player of game.players)
      player.enterprise = { bank: 0, heide: 0 };
    game.eventDecks.green = [
      "green-1",
      ...game.eventDecks.green.filter((id) => id !== "green-1"),
    ];
    game.queue = [];
    game.decision = {
      playerId: actor,
      kind: "fixture",
      title: "手机探索准备",
      options: [
        {
          id: "reveal",
          label: "探索事件",
          steps: [{ kind: "discover", actor, data: { node: node.id } }],
        },
      ],
    };
    room.game = applyCommand(game, actor, {
      type: "choose",
      optionId: "reveal",
    });
    room.revision++;
    store.save(room);
  } finally {
    store.close();
  }
  await page.reload();
  const event = page.getByRole("dialog", { name: "探索事件", exact: true });
  await expect(event).toBeVisible();
  await fits(page, event);
  await event.locator(".event-option").first().tap();
  const confirm = event.getByRole("button", { name: /确认选择/ });
  await confirm.scrollIntoViewIfNeeded();
  await fits(page, confirm);
  await page.screenshot({
    path: info.outputPath("phone-event.png"),
    animations: "disabled",
    scale: "css",
  });
  await confirm.tap();
  await expect(event).toHaveCount(0);
  await page.getByRole("button", { name: "查看资源、玩家与城市" }).tap();
  await page.getByRole("button", { name: "合作企业", exact: true }).tap();
  const companies = page.locator(".enterprise-window");
  await expect(companies).toBeVisible();
  await fits(page, companies);
  expect(
    await companies.evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBeLessThanOrEqual(2);
  await companies.getByRole("button", { name: "关闭弹窗" }).tap();
});
