import { test, expect } from "./fixtures/test.ts";
import { openHomeLobby, clickRoomButton } from "./fixtures/rooms.ts";
test("内容相同的清单沿用已有的一份", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".entry-bootstrap")).toHaveCount(0);
  await page.getByRole("button", { name: "模组工坊" }).click();
  const dialog = page.getByRole("dialog", { name: "模组工坊" });
  const upload = (name: string, cards: string[]) =>
    dialog.locator("input[type=file]").setInputFiles({
      name: "diy.json",
      mimeType: "application/json",
      buffer: Buffer.from(
        JSON.stringify({ format: "nomad-diy/1", name, cards }),
      ),
    });
  await upload("甲", ["role-191"]);
  await expect(dialog).toContainText("已导入 1 组");
  await upload("乙", ["role-191"]);
  await expect(dialog).toContainText("已有内容相同的「甲」，没有重复存");
  await expect(dialog.getByRole("switch")).toHaveCount(1);
  const all = dialog.getByRole("button", { name: /安装全部/ });
  await all.click();
  await expect(dialog.getByRole("switch")).toHaveCount(2);
  await expect(all).toHaveCount(0);
});
test("票签导入、持久化和本地模组建房选择", async ({ page, browser }, info) => {
  test.setTimeout(100000);
  await page.goto("/");
  await expect(page.locator(".entry-bootstrap")).toHaveCount(0);
  const open = page.getByRole("button", { name: "模组工坊" });
  await expect(open).toBeInViewport({ ratio: 0.95 });
  await open.click({ trial: true });
  await page.screenshot({ path: info.outputPath("ticket.png") });
  await open.click();
  const dialog = page.getByRole("dialog", { name: "模组工坊" });
  const upload = async (cards: string[]) =>
    dialog.locator("input[type=file]").setInputFiles({
      name: "diy.json",
      mimeType: "application/json",
      buffer: Buffer.from(
        JSON.stringify({ format: "nomad-diy/1", name: "试用包", cards }),
      ),
    });
  await upload(["unknown"]);
  await expect(dialog).toContainText("未支持");
  await upload(["role-191"]);
  await expect(dialog).toContainText("试用包");
  await page.reload();
  await open.click();
  await expect(dialog).toContainText("试用包");
  await dialog.getByRole("switch", { name: "启用 试用包" }).click();
  await dialog.getByText("管理预设").click();
  await page.getByLabel("预设名称").fill("晚间");
  await page.getByText("存为预设").click();
  await dialog.getByText("保存", { exact: true }).click();
  await dialog.getByLabel("选择 试用包").check();
  await dialog.getByText("停用", { exact: true }).click();
  await expect(dialog.getByRole("switch")).not.toBeChecked();
  await dialog.getByText("保存", { exact: true }).click();
  await page.reload();
  await open.click();
  await expect(dialog.getByRole("switch")).not.toBeChecked();
  await dialog.getByText("管理预设").click();
  await page.getByText("套用", { exact: true }).click();
  await dialog.getByText("保存", { exact: true }).click();
  await page.reload();
  await open.click();
  await expect(dialog.getByRole("switch")).toBeChecked();
  await page.screenshot({ path: info.outputPath("workshop.png") });
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await openHomeLobby(page);
  await page.getByRole("button", { name: /应用同人/ }).click();
  await expect(page.getByLabel("本地模组")).toBeVisible();
  await expect(page.locator(".fan-footer")).toContainText("角色 1 张");
  await page.getByRole("button", { name: "选好了" }).click();
  await page.getByLabel("企业家昵称").fill("测试房主");
  await clickRoomButton(page, "创建新房间");
  await expect(page.locator(".dossier-fan")).toContainText("MOD");
  const invite = page.url();
  const guest = await browser.newContext();
  try {
    const p = await guest.newPage();
    await p.goto(new URL("/", invite).href);
    expect(
      await p.evaluate(() => localStorage.getItem("nomad:diy:1")),
    ).toBeNull();
    const join = async () => {
      await p.goto(invite);
      await openHomeLobby(p);
      await p.getByLabel("企业家昵称").fill("测试访客");
      await p.getByRole("button", { name: "加入这场拓荒" }).click();
    };
    await join();
    await expect(p.getByText(/MOD 房间需先/)).toBeVisible();
    await p.goto(new URL("/", invite).href);
    await expect(p.locator(".entry-bootstrap")).toHaveCount(0);
    await p.getByRole("button", { name: "模组工坊" }).click();
    await p.getByRole("button", { name: /安装全部/ }).click();
    await expect(
      p.getByRole("status").filter({ hasText: "合集已安装" }),
    ).toBeVisible();
    await join();
    await expect(p.locator(".dossier-fan")).toContainText("MOD");
    await p.reload();
    await expect(p.locator(".dossier-fan")).toContainText("MOD");
  } finally {
    await guest.close();
  }
});
