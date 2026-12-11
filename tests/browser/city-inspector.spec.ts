import { test, expect, type Page } from "./fixtures/test.ts";
import { RoomStore } from "../../apps/server/src/store.ts";
import {
  FACILITIES,
  FACILITY_BY_ID,
  RESOURCES,
  RESOURCE_NAMES,
} from "../../packages/rules/src/data.ts";
import type { Wallet } from "../../packages/rules/src/types.ts";
import { fixture } from "./fixtures/table.ts";

async function cityFixture(page: Page) {
  const result = await fixture(page);
  const store = new RoomStore(process.env.E2E_DATABASE_PATH!);
  try {
    const room = store.get(result.id)!;
    const game = room.game!;
    const me = game.players[0];
    const friend = game.players[1];
    const placements = [
      [0, "industrial"],
      [1, "energy"],
      [2, "camp"],
      [3, "federal"],
      [5, "administration"],
      [
        8,
        FACILITIES.find(
          (f) =>
            f.color === "red" && !f.id.startsWith("extension-") && !f.expansion,
        )!.id,
      ],
    ] as const;
    for (const [cell, id] of placements) {
      const source = game.market.some(
        (instance) => instance.split("@")[0] === id,
      )
        ? game.market
        : game.facilityDeck;
      const index = source.findIndex(
        (instance) => instance.split("@")[0] === id,
      );
      if (index < 0) throw new Error(`Missing facility ${id}`);
      source.splice(index, 1);
      me.built[cell] = { cardId: id, used: cell === 0 };
    }
    me.wallet = { rock: 20, ore: 0, iron: 8, prime: 3, cash: 1000, score: 24 };
    friend.wallet = {
      rock: 0,
      ore: 36,
      iron: 15,
      prime: 1,
      cash: 55,
      score: 7,
    };
    game.players[3].name = "名字稍长的第四位拓荒企业家";
    game.active = 1;
    game.mainDone = false;
    friend.selected = "texas";
    friend.revealed = true;
    room.revision++;
    store.save(room);
    await page.reload();
    await expect(page.locator(".room-toolbar")).toHaveAttribute(
      "data-revision",
      String(room.revision),
    );
    return {
      ...result,
      own: me,
      friend,
      before: JSON.stringify(room.game),
      revision: room.revision,
    };
  } finally {
    store.close();
  }
}

async function expectWallet(page: Page, name: string, wallet: Wallet) {
  const tray = page.getByRole("region", { name: `${name}的资源`, exact: true });
  for (const r of RESOURCES) {
    const cell = tray.locator(`[data-resource="${r}"]`);
    await expect(cell).toHaveAttribute(
      "aria-label",
      `${RESOURCE_NAMES[r]} ${wallet[r]}`,
    );
    await expect(cell.locator(".flip-number > strong")).toHaveText(
      String(wallet[r]),
    );
    const art = cell.locator("img");
    if (r === "prime" || r === "cash" || r === "score") {
      await expect(art).toHaveClass(/wallet-piece/);
      await expect(art).toHaveJSProperty(
        "naturalWidth",
        { prime: 144, cash: 120, score: 96 }[r],
      );
      await expect(art).toHaveCSS("clip-path", "none");
    } else {
      await expect(art).toHaveAttribute("src", `/assets/resource-${r}.webp`);
    }
  }
}

test("城市缩略盘保持三列四行，悬停和键盘查看建筑，切换玩家仅查看公开状态", async ({
  page,
}, info) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const state = await cityFixture(page);
  await page.evaluate(() => document.fonts.ready);
  expect(
    await page.evaluate(() =>
      Array.from(document.fonts).some(
        (face) =>
          face.family.includes("Nomad Resource Hand") &&
          face.status === "loaded",
      ),
    ),
  ).toBe(true);
  const seatNote = page.locator(".entrepreneur-info > small").first();
  await expect(seatNote).toHaveCSS("font-family", /Nomad Resource Hand/);
  expect(
    await seatNote.evaluate((el) => parseFloat(getComputedStyle(el).fontSize)),
  ).toBeGreaterThanOrEqual(13);
  const walletFits = await page
    .locator(".resource-tray .stock-cell")
    .evaluateAll((cells) =>
      cells.every((cell) => {
        const bounds = cell.getBoundingClientRect();
        const number = cell
          .querySelector(".flip-number > strong")!
          .getBoundingClientRect();
        const icon = cell.querySelector("img")!.getBoundingClientRect();
        const caption = cell
          .querySelector(".stock-hand-label")!
          .getBoundingClientRect();
        return (
          (number.left >= icon.right || number.top >= icon.bottom) &&
          (number.top >= caption.bottom || caption.top >= number.bottom) &&
          caption.left >= bounds.left &&
          caption.right <= bounds.right &&
          number.right <= bounds.right &&
          number.left >= bounds.left &&
          number.bottom <= bounds.bottom
        );
      }),
    );
  expect(walletFits).toBe(true);
  await expect(page.locator(".resource-tray .stock-hand-label")).toHaveText(
    RESOURCES.map((type) => RESOURCE_NAMES[type]),
  );
  const bank = page.locator(".resource-tray .mineral-bank");
  await expect(bank.locator(".counter-wheel")).toHaveCount(6);
  await expect(bank.locator(".stock-rock strong i")).toHaveText(["2", "0"]);
  await expect(bank.locator(".stock-iron strong i")).toHaveText(["", "8"]);
  // Each mineral is a toggle that lights the sites where you can harvest it.
  await expect(bank.getByRole("button")).toHaveCount(3);
  await expect(bank.getByRole("button", { pressed: true })).toHaveCount(0);
  await page.getByRole("button", { name: "我的城市", exact: true }).click();
  const modal = page.locator(".city-window");
  await expect(modal.locator(".city-board-hint")).toHaveCSS(
    "font-family",
    /system-ui/,
  );
  const slots = modal.locator(".city-grid .city-cell");
  await expect(slots).toHaveCount(12);
  await expectWallet(page, state.own.name, state.own.wallet);
  const geometry = await slots.evaluateAll((nodes) =>
    nodes.map((node) => {
      const r = node.getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width, height: r.height };
    }),
  );
  expect(new Set(geometry.map((r) => Math.round(r.x))).size).toBe(3);
  expect(new Set(geometry.map((r) => Math.round(r.y))).size).toBe(4);
  expect(geometry[11].y + geometry[11].height).toBeLessThan(
    page.viewportSize()!.height - 15,
  );
  expect(geometry[0].height).toBeLessThanOrEqual(100);
  expect(geometry[1].x).toBeGreaterThan(geometry[0].x);
  expect(geometry[3].y).toBeGreaterThan(geometry[0].y);
  await slots.nth(0).hover();
  const preview = page.getByRole("region", { name: "建筑详情", exact: true });
  await expect(preview.getByRole("heading", { level: 3 })).toHaveText(
    FACILITY_BY_ID.industrial.name,
  );
  await expect(preview).toContainText("最多降低 3 源岩");
  await expect(preview).toContainText("已用于样式");
  await expect(preview.locator(".building-preview-art img")).toHaveAttribute(
    "src",
    FACILITY_BY_ID.industrial.image,
  );
  await page.screenshot({
    path: `test-results/${info.project.name}-city-inspector.png`,
    animations: "disabled",
  });
  await slots.nth(4).focus();
  await expect(preview).toContainText("空闲格位");
  await page.keyboard.press("ArrowDown");
  await expect(slots.nth(7)).toBeFocused();
  await expect(preview).toContainText("核心指挥塔");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowUp");
  await expect(slots.nth(1)).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(slots.nth(1)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("dialog", { name: "附属能源设施", exact: true }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(modal).toBeVisible();
  await expect(slots.nth(1)).toBeFocused();
  await page
    .getByRole("button", {
      name: `查看${state.friend.name}的城市`,
      exact: true,
    })
    .click();
  await expectWallet(page, state.friend.name, state.friend.wallet);
  await expect(preview.getByRole("heading", { level: 3 })).toHaveText(
    "核心指挥塔",
  );
  await expect(modal.locator(".number-up, .number-down")).toHaveCount(0);
  await expect(modal.locator(".city-grid .built")).toHaveCount(1);
  await page
    .getByRole("button", { name: `查看${state.own.name}的城市`, exact: true })
    .click();
  await expectWallet(page, state.own.name, state.own.wallet);
  await expect(modal.locator(".city-grid .built")).toHaveCount(7);
  await page.keyboard.press("Escape");
  await expect(modal).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "我的城市", exact: true }),
  ).toBeFocused();
  await page.screenshot({
    path: `test-results/${info.project.name}-public-resources.png`,
    animations: "disabled",
  });
  await expect(page.locator(".room-toolbar")).toHaveAttribute(
    "data-revision",
    String(state.revision),
  );
  const store = new RoomStore(process.env.E2E_DATABASE_PATH!);
  try {
    expect(JSON.stringify(store.get(state.id)!.game)).toBe(state.before);
  } finally {
    store.close();
  }
  expect(errors).toEqual([]);
});

test("朋友资源常驻侧栏，行动后城市窗口实时翻数且保留正在看的建筑", async ({
  page,
  browser,
}) => {
  const state = await cityFixture(page);
  const row = page.getByRole("button", {
    name: `查看${state.friend.name}的城市与资源`,
    exact: true,
  });
  for (const r of RESOURCES.filter((r) => r !== "score")) {
    await expect(row.locator(`[data-resource="${r}"]`)).toHaveAttribute(
      "aria-label",
      `${RESOURCE_NAMES[r]} ${state.friend.wallet[r]}`,
    );
  }
  await row.click();
  await expectWallet(page, state.friend.name, state.friend.wallet);
  await page.locator(".city-grid .city-cell").nth(0).hover();
  await expect(page.locator(".building-empty-preview")).toBeVisible();
  const context = await browser.newContext({ viewport: page.viewportSize()! });
  try {
    await context.addInitScript(
      ({ id, token }) => localStorage.setItem(`nomad:seat:${id}`, token),
      { id: state.id, token: state.friendToken },
    );
    const friend = await context.newPage();
    await friend.goto(`/room/${state.id}`);
    await expect(friend.locator(".connection")).toContainText("已连接");
    await friend.getByRole("button", { name: "进行行动", exact: true }).click();
    await friend.getByRole("button", { name: "角色策略", exact: true }).click();
    await friend.getByRole("button", { name: "执行行动" }).click();
    await expect(
      page.locator(
        '.city-resource-tray [data-resource="cash"] .flip-number > strong',
      ),
    ).toHaveText("67");
    await expect(
      page.locator('.city-resource-tray [data-resource="cash"] .number-up'),
    ).toHaveCount(1);
    await expect(
      page.locator('.city-resource-tray [data-resource="cash"] .number-delta'),
    ).toHaveText("+12");
    await expect(page.locator(".building-empty-preview")).toBeVisible();
    await expectWallet(page, state.friend.name, {
      ...state.friend.wallet,
      cash: 67,
    });
    await page.keyboard.press("Escape");
    await expect(row.locator('[data-resource="cash"]')).toHaveAttribute(
      "aria-label",
      "金券 67",
    );
    await page.getByRole("button", { name: "我的城市", exact: true }).click();
    await expectWallet(page, state.own.name, state.own.wallet);
    await page.reload();
    await expect(row.locator('[data-resource="cash"]')).toHaveAttribute(
      "aria-label",
      "金券 67",
    );
  } finally {
    await context.close();
  }
});

test("马丁的叠放设施：层数不被「已宣告」遮住，格子里写明下层设施", async ({
  page,
}, info) => {
  const { id } = await fixture(page);
  const store = new RoomStore(process.env.E2E_DATABASE_PATH!);
  try {
    const room = store.get(id)!;
    const me = room.game!.players[0];
    me.built[3] = {
      cardId: "federal",
      used: true,
      layers: [{ cardId: "camp", used: false }],
    };
    me.built[4] = {
      cardId: "administration",
      used: false,
      layers: [
        { cardId: "energy", used: false },
        { cardId: "industrial", used: false },
      ],
    };
    room.revision++;
    store.save(room);
  } finally {
    store.close();
  }
  await page.reload();
  await page.getByRole("button", { name: "我的城市", exact: true }).click();
  const modal = page.locator(".city-window");
  const used = modal.locator('.city-cell[data-cell="3"]');
  const deep = modal.locator('.city-cell[data-cell="4"]');
  await expect(used.locator(".city-layer-count")).toHaveText("2 层");
  await expect(used.locator(".city-cell-buried")).toHaveText(
    `下层 ${FACILITY_BY_ID.camp.name}`,
  );
  await expect(deep.locator(".city-layer-count")).toHaveText("3 层");
  await expect(deep).toHaveAttribute(
    "aria-label",
    new RegExp(
      `下层 ${FACILITY_BY_ID.energy.name}、${FACILITY_BY_ID.industrial.name}`,
    ),
  );
  // The count and the 已宣告 badge sit apart, both fully inside the cell.
  const boxes = await used.evaluate((cell) => {
    const r = (sel: string) => cell.querySelector(sel)!.getBoundingClientRect();
    const count = r(".city-layer-count"),
      badge = r(".city-cell-used"),
      buried = r(".city-cell-buried"),
      own = cell.getBoundingClientRect();
    return {
      apart: count.right <= badge.left || count.bottom <= badge.top,
      inside: buried.left >= own.left && buried.right <= own.right + 0.5,
    };
  });
  expect(boxes).toEqual({ apart: true, inside: true });
  await modal.locator(".city-grid").screenshot({
    path: `test-results/${info.project.name}-city-stacks.png`,
    animations: "disabled",
  });
});

test("城市与企业窗口的玩家页签用本局所选企业家的头像，而不是大厅座位头像", async ({
  page,
}, info) => {
  const { id } = await fixture(page, "actions", 4);
  const picks = ["thiago", "pioneer", "agnes", "martin"];
  const store = new RoomStore(process.env.E2E_DATABASE_PATH!);
  try {
    const room = store.get(id)!;
    room.game!.players.forEach((p, i) => {
      p.oripathy = {
        entrepreneur: picks[i],
        markers: 0,
        gangSlots: [],
        dilemmas: [],
        awards: [],
        blueprint: [],
      };
    });
    room.revision++;
    store.save(room);
  } finally {
    store.close();
  }
  await page.reload();
  await page.getByRole("button", { name: "我的城市", exact: true }).click();
  const tabs = page.locator(".city-window .city-owner");
  await expect(tabs).toHaveCount(4);
  for (const [i, who] of picks.entries()) {
    await expect(tabs.nth(i).locator(".entrepreneur-image")).toHaveAttribute(
      "data-entrepreneur",
      who,
    );
  }
  // Seat 4 plays Martin: his face, and the tooltip names him.
  await expect(tabs.nth(3).locator("img")).toHaveAttribute(
    "src",
    /entrepreneur|avatar-1\.webp/,
  );
  await expect(tabs.nth(3)).toHaveAttribute("title", /· 马丁/);
  // The pioneer keeps the printed silhouette instead of a founder's face.
  await expect(tabs.nth(1).locator("svg.entrepreneur-image")).toHaveCount(1);
  const size = await tabs
    .nth(3)
    .locator(".entrepreneur-image")
    .evaluate((el) => [el.clientWidth, el.clientHeight]);
  expect(size[0]).toBeGreaterThan(20);
  expect(size[0]).toBe(size[1]);
  await page.locator(".city-window .city-roster").screenshot({
    path: `test-results/${info.project.name}-city-roster.png`,
  });
});

test("分数格的详情按钮列出加分和扣分的来源", async ({ page }, info) => {
  const { id } = await fixture(page);
  const store = new RoomStore(process.env.E2E_DATABASE_PATH!);
  let name = "";
  try {
    const room = store.get(id)!;
    const game = room.game!;
    const me = game.players[0];
    name = me.name;
    const at = (score: number) => ({
      [me.id]: { ...me.wallet, score },
    });
    const entry = (text: string, score?: number) => ({
      seq: game.log.length + 1,
      round: game.round,
      actor: me.id,
      text,
      phase: "actions" as const,
      ...(score === undefined ? {} : { wallets: at(score) }),
    });
    game.log.push(
      entry("宣告 物资中继站，获得 2 分", 2),
      entry("支付 2 源岩、1 源石"),
      entry("建设 简陋工程营，获得 -1 分", 1),
      entry("使用 山 · 策略后计谋"),
      entry("获得 1 分数", 2),
      entry("获得 1 分数", 3),
      entry("岩蹄安保 合作等级提升至 3"),
      entry("获得 1 分数", 4),
      entry("第 5 回合 · 保罗·蒂尔曼的抉择 → A 方案 · 取得资金"),
      entry("获得 1 至纯源石、15 金券、-2 分数", 2),
      entry("宣告 拓荒指挥中枢，获得 7 分", 9),
    );
    me.wallet.score = 9;
    room.revision++;
    store.save(room);
  } finally {
    store.close();
  }
  await page.reload();
  await page.getByRole("button", { name: "我的城市", exact: true }).click();
  const tray = page.getByRole("region", { name: `${name}的资源`, exact: true });
  await tray.locator('[data-resource="score"]').screenshot({
    path: `test-results/${info.project.name}-score-cell.png`,
  });
  await tray.getByRole("button", { name: "详情" }).click();
  const detail = page.getByRole("dialog", { name: `${name}的分数组成` });
  await expect(detail.locator("header")).toContainText("加分 +12");
  await expect(detail.locator("header")).toContainText("扣分 −3");
  const bars = detail.locator(".score-bars li");
  await expect(bars.filter({ hasText: "宣告样式" })).toContainText("+9");
  await expect(bars.filter({ hasText: "建设设施" })).toContainText("−1");
  await expect(detail.locator(".score-detail-log")).toContainText(
    "建设 简陋工程营−1",
  );
  await page.locator(".city-resource-tray").screenshot({
    path: `test-results/${info.project.name}-score-detail.png`,
  });
  await detail.getByRole("button", { name: "关闭" }).click();
  await expect(detail).toBeHidden();
});
