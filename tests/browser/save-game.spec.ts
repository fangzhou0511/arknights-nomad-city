import { test, expect } from "./fixtures/test.ts";
import { RoomStore } from "../../apps/server/src/store.ts";
import { fixture } from "./fixtures/table.ts";

function read(id: string) {
  const store = new RoomStore(process.env.E2E_DATABASE_PATH!);
  try {
    return store.get(id)!;
  } finally {
    store.close();
  }
}

test("存档界面保存后出现存档，房主结束需朋友同意，读取存档继续", async ({
  page,
  browser,
}, info) => {
  const { id, friendToken } = await fixture(page, "actions", 2);
  const context = await browser.newContext({
    viewport: info.project.use.viewport,
  });
  try {
    await context.addInitScript(
      ({ room, token }) => localStorage.setItem(`nomad:seat:${room}`, token),
      { room: id, token: friendToken },
    );
    const friend = await context.newPage();
    await friend.goto(`/room/${id}`);
    await expect(friend.locator(".connection")).toContainText("已连接");

    await page.getByRole("button", { name: "存档", exact: true }).click();
    const screen = page.getByRole("dialog", { name: "存档" });
    await expect(screen.locator(".save-slot")).toHaveCount(12);
    await expect(screen.locator(".save-slot.is-empty")).toHaveCount(12);
    await screen.getByRole("button", { name: "保存", exact: true }).click();
    const slot = screen.locator(".save-slot:not(.is-empty)");
    await expect(slot).toHaveCount(1);
    await expect(slot).toHaveClass(/is-new/);
    await expect(slot).toContainText("No.01");
    await expect(slot).toContainText(`第 ${read(id).game!.round} 回合`);
    await expect(slot).toContainText("亲自落子的企业家 保存");
    await page.screenshot({
      path: `test-results/${info.project.name}-save-screen.png`,
      animations: "disabled",
    });
    await screen.getByRole("button", { name: "关闭" }).first().click();

    // The friend sees the same slot.
    await friend.getByRole("button", { name: "存档", exact: true }).click();
    const theirs = friend.getByRole("dialog", { name: "存档" });
    await expect(theirs.locator(".save-slot:not(.is-empty)")).toHaveCount(1);
    await expect(
      theirs.getByRole("button", { name: "结束游戏" }),
    ).toBeDisabled();
    await theirs.getByRole("button", { name: "关闭" }).first().click();

    // Ending asks whether to save first; ending outright waits for the friend.
    await page.getByRole("button", { name: "结束游戏", exact: true }).click();
    const ask = page.getByRole("dialog", { name: "结束游戏" });
    await expect(ask).toContainText("结束前要保存当前进度吗？");
    await ask.getByRole("button", { name: "否，直接结束" }).click();
    await expect(page.locator(".table-request")).toContainText(
      "等待其他玩家确认结束本局",
    );
    const vote = friend.getByRole("dialog", { name: "房主想结束本局" });
    await vote.getByRole("button", { name: "同意", exact: true }).click();
    await expect.poll(() => !!read(id).ended).toBe(true);
    const notice = page.getByRole("dialog", { name: "本局已结束" });
    await expect(notice).toContainText("亲自落子的企业家");
    await expect(
      friend.getByRole("dialog", { name: "本局已结束" }),
    ).toBeVisible();

    // Loading the save brings the game back for everyone.
    await notice.getByRole("button", { name: "查看存档" }).click();
    await expect(
      screen.getByRole("button", { name: "返回首页" }),
    ).toBeVisible();
    await screen.getByRole("button", { name: "读取", exact: true }).click();
    await expect.poll(() => read(id).ended ?? null).toBeNull();
    await expect(page.locator(".table-request")).toHaveCount(0);
    await expect(
      screen.getByRole("button", { name: "结束游戏" }),
    ).toBeEnabled();
  } finally {
    await context.close();
  }
});

test("没人在线时先存档再结束，结束后可返回首页", async ({ page }) => {
  const { id } = await fixture(page, "actions", 2);
  await page.getByRole("button", { name: "结束游戏", exact: true }).click();
  await page
    .getByRole("dialog", { name: "结束游戏" })
    .getByRole("button", { name: "是，去存档" })
    .click();
  const screen = page.getByRole("dialog", { name: "存档" });
  await screen.getByRole("button", { name: "保存", exact: true }).click();
  await expect(screen.locator(".save-slot:not(.is-empty)")).toHaveCount(1);
  await screen.getByRole("button", { name: "结束游戏" }).click();
  await expect.poll(() => !!read(id).ended).toBe(true);
  await expect(screen.locator(".save-status")).toContainText("本局已由");
  await screen.getByRole("button", { name: "返回首页" }).click();
  await expect(page).toHaveURL(/\/$/);
});
