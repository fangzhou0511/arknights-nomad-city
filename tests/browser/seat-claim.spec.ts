import { test, expect } from "./fixtures/test.ts";
import { openHomeLobby } from "./fixtures/rooms.ts";
import { fixture } from "./fixtures/table.ts";

test("换了浏览器和名字后认领上次的席位，房主同意后回到对局", async ({
  page,
  browser,
}, info) => {
  const { id, friendToken } = await fixture(page, "actions", 2);
  const context = await browser.newContext({
    viewport: info.project.use.viewport,
  });
  try {
    const friend = await context.newPage();
    await friend.goto(`/room/${id}`);
    await openHomeLobby(friend);
    await friend.getByLabel("企业家昵称").fill("换了名字的朋友");
    await friend.getByRole("button", { name: "加入这场拓荒" }).click();
    const dialog = friend.getByRole("dialog", { name: "继续上次的对局" });
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: /拓荒朋友 1/ }).click();
    await expect(dialog).toContainText("正在请");
    // The browser made the credential; it waits in this tab, never in a URL.
    const pending = await friend.evaluate(
      (room) => sessionStorage.getItem(`nomad:claim:${room}`),
      id,
    );
    expect(JSON.parse(pending!).token).toMatch(/^[a-f0-9]{64}$/);
    expect(friend.url()).not.toContain(JSON.parse(pending!).token);

    // A refresh keeps the request going.
    await friend.reload();
    await openHomeLobby(friend);
    await friend.getByLabel("企业家昵称").fill("换了名字的朋友");
    await friend.getByRole("button", { name: "加入这场拓荒" }).click();
    await expect(dialog).toContainText("正在请");

    const prompt = page.getByRole("dialog", { name: "有人要接管席位" });
    await expect(prompt).toContainText("换了名字的朋友");
    await prompt.getByRole("button", { name: "同意接管" }).click();
    await expect(friend.locator(".connection")).toContainText("已连接");
    await expect(friend.locator(".board-surface")).toBeVisible();
    expect(
      await friend.evaluate(
        (room) => sessionStorage.getItem(`nomad:claim:${room}`),
        id,
      ),
    ).toBeNull();
    // The old credential no longer opens the seat.
    const old = await browser.newContext({
      viewport: info.project.use.viewport,
    });
    try {
      await old.addInitScript(
        ({ room, token }) => localStorage.setItem(`nomad:seat:${room}`, token),
        { room: id, token: friendToken },
      );
      const stale = await old.newPage();
      await stale.goto(`/room/${id}`);
      await expect(stale.locator(".board-surface")).toHaveCount(0);
    } finally {
      await old.close();
    }
  } finally {
    await context.close();
  }
});
