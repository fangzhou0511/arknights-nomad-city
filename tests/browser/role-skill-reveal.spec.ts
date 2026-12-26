import { test, expect, type Page } from "./fixtures/test.ts";
import { fixture } from "./fixtures/table.ts";
import { observeSocket } from "./fixtures/state-observer.ts";
import { DatabaseSync } from "node:sqlite";
import type { Room } from "../../apps/server/src/store.ts";
import type { RoomView } from "../../apps/web/src/network.ts";

async function prepare(page: Page) {
  await page.addInitScript(observeSocket);
  const result = await fixture(page);
  const db = new DatabaseSync(process.env.E2E_DATABASE_PATH!, {
    timeout: 5000,
  });
  try {
    const row = db
      .prepare("SELECT body FROM rooms WHERE id = ?")
      .get(result.id)!;
    const room = JSON.parse(row.body as string) as Room;
    room.game!.active = room.game!.first = 0;
    room.game!.players[0].selected = "liskarm";
    room.game!.players[0].roleUsedThisTurn = false;
    room.revision++;
    db.prepare("UPDATE rooms SET revision = ?, body = ? WHERE id = ?").run(
      room.revision,
      JSON.stringify(room),
      result.id,
    );
  } finally {
    db.close();
  }
  await page.reload();
  await expect(page.locator(".connection")).toContainText("已连接");
  await expect(page.locator(".role-zones")).toBeVisible();
  return result;
}
async function cast(page: Page) {
  await page.evaluate(() => {
    const observed = window as unknown as {
      __gameSocket: WebSocket;
      __gameRoom: RoomView;
    };
    const socket = observed.__gameSocket;
    const room = observed.__gameRoom;
    socket.send(
      JSON.stringify({
        type: "command",
        requestId: crypto.randomUUID(),
        revision: room.revision,
        command: { type: "role", mode: "strategy-tactic" },
      }),
    );
  });
}

test("公开技能展示半身与技能名，保留焦点和地图交互，刷新不重播", async ({
  page,
}, info) => {
  await prepare(page);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const marker = page.locator(".active-entrepreneur .president-face");
  await expect(marker).toHaveAttribute("src", /president-sculpture/);
  await expect(marker).toHaveJSProperty("naturalWidth", 360);
  await expect(marker).toHaveJSProperty("naturalHeight", 520);
  const statue = (await marker.getAttribute("src"))!;
  const seat = page.locator(".player-row .president-face");
  await expect(seat).toHaveCount(1);
  await expect(seat).toHaveAttribute("src", statue);
  const isPhone =
    info.project.name.startsWith("android") ||
    info.project.name.startsWith("iphone");
  if (isPhone) {
    const seal = page.locator(".phone-phase-bar .phone-president");
    await expect(seal).toBeInViewport({ ratio: 0.99 });
    await expect(seal.locator("img")).toHaveAttribute("src", statue);
    await page.screenshot({ path: info.outputPath("president-phone.png") });
  } else {
    const size = await marker.boundingBox();
    expect(size!.height).toBeGreaterThan(170);
    const row = page.locator(".player-row").first();
    const figure = await seat.boundingBox();
    const score = await row
      .locator(".entrepreneur-score .flip-number")
      .boundingBox();
    expect(figure!.y + figure!.height).toBeLessThanOrEqual(score!.y);
    await page.screenshot({ path: info.outputPath("president-table.png") });
  }
  // An open modal must remain focused while the presentation uses the top layer.
  await page.getByRole("button", { name: "进行行动", exact: true }).click();
  await page.getByRole("button", { name: "关闭弹窗" }).focus();
  await cast(page);
  const reveal = page.locator(".role-skill-layer");
  await expect(reveal).toBeVisible();
  await expect(reveal.locator(".role-skill-name")).toHaveText("雷蛇");
  await expect(reveal).toContainText("安保协议");
  await expect(reveal).toContainText("控制阵地");
  await expect(reveal).toBeInViewport({ ratio: 0.99 });
  expect(
    await reveal.evaluate((el) => getComputedStyle(el).pointerEvents),
  ).toBe("none");
  expect(await reveal.evaluate((el) => el.matches(":popover-open"))).toBe(true);
  expect(
    await page.evaluate(
      () => document.activeElement?.closest(".role-skill-layer") !== null,
    ),
  ).toBe(false);
  await expect(reveal.locator("img")).toHaveJSProperty("complete", true);
  await page.screenshot({ path: info.outputPath("role-skill-banner.png") });
  // Clicking a visible control while the banner is present still works.
  const close = page.getByRole("button", { name: "关闭弹窗" });
  if (await close.isVisible()) await close.click();
  await expect(reveal).toHaveCount(0, { timeout: 5000 });
  await page.reload();
  await expect(page.locator(".connection")).toContainText("已连接");
  await expect(reveal).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("双人地图为大总统、玩家名与回合轨道留出独立空间", async ({
  page,
}, info) => {
  test.skip(info.project.use.isMobile === true, "手机使用回合栏头像");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 1280, height: 800 });
  await fixture(page, "actions", 2, (game) => {
    game.active = game.first = 0;
    return game;
  });
  const badge = page.locator(".active-entrepreneur .president-badge");
  await expect(badge).toBeVisible();
  await expect
    .poll(async () => {
      const marker = (await badge.boundingBox())!;
      const rail = (await page.locator(".round-rail").boundingBox())!;
      const caption = (await page
        .locator(".active-entrepreneur-caption")
        .boundingBox())!;
      return (
        marker.x + marker.width <= rail.x &&
        marker.y + marker.height <= caption.y
      );
    })
    .toBe(true);
  await page.setViewportSize({ width: 1200, height: 900 });
  await expect(badge).toBeHidden();
  await expect(page.locator(".player-row .president-face")).toBeVisible();
  await page.setViewportSize({ width: 1366, height: 768 });
  await expect(badge).toBeVisible();
});

test("弃牌沿弧线落叠，点击弃牌区查看角色", async ({ page }) => {
  await prepare(page);
  const send = async (command: object) =>
    page.evaluate((cmd) => {
      const { __gameSocket, __gameRoom } = window as unknown as {
        __gameSocket: WebSocket;
        __gameRoom: RoomView;
      };
      __gameSocket.send(
        JSON.stringify({
          type: "command",
          requestId: crypto.randomUUID(),
          revision: __gameRoom.revision,
          command: cmd,
        }),
      );
    }, command);
  await send({ type: "role", mode: "tactic" });
  await page.waitForFunction(
    () =>
      (window as unknown as { __gameRoom: RoomView }).__gameRoom.game?.decision
        ?.kind === "optional",
  );
  await send({ type: "choose", optionId: "no" });
  const flight = page.locator(".role-travel > div");
  await expect(flight).toHaveCount(1);
  await expect(flight).toHaveCount(0);
  const pile = page.locator('[data-zone="discard"]');
  await expect(pile).toHaveAttribute("aria-label", /弃牌区 · [1-9]/);
  await expect(pile).toBeVisible();
  await pile.click();
  await expect(
    page
      .getByRole("dialog", { name: /弃牌区/ })
      .getByRole("button", { name: "雷蛇" }),
  ).toBeVisible();
});

test("减少动态效果时保留技能信息且不播放横移或缩放", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await prepare(page);
  await cast(page);
  const reveal = page.locator(".role-skill-reveal");
  await expect(reveal).toBeVisible();
  expect(
    await reveal.evaluate((el) => getComputedStyle(el).animationName),
  ).toBe("none");
  await expect(reveal).toContainText("安保协议");
});

test("另一席公开发动时展示一致，已打开的窗口保留键盘焦点", async ({
  page,
  browser,
}, info) => {
  test.skip(
    !/^(chrome|edge|firefox)/.test(info.project.name),
    "跨席焦点在桌面浏览器验证",
  );
  const { id, friendToken } = await prepare(page);
  const context = await browser.newContext({ viewport: page.viewportSize()! });
  try {
    await context.addInitScript(
      ({ id, token }) => localStorage.setItem(`nomad:seat:${id}`, token),
      { id, token: friendToken },
    );
    const friend = await context.newPage();
    await friend.goto(page.url());
    await expect(friend.locator(".connection")).toContainText("已连接");
    await friend
      .getByRole("button", { name: "设施供应与城市样式", exact: true })
      .click();
    const close = friend.getByRole("button", { name: "关闭弹窗" });
    await close.focus();
    await cast(page);
    for (const tab of [page, friend]) {
      const banner = tab.locator(".role-skill-layer");
      await expect(banner).toBeVisible();
      await expect(banner).toContainText("安保协议");
      await expect(banner).toContainText("控制阵地");
    }
    await expect(close).toBeFocused();
    await close.click();
    await expect(friend.getByRole("dialog")).toHaveCount(0);
  } finally {
    await context.close();
  }
});
