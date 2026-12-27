import { FAN_CARDS, fanReady } from "../../packages/shared/fan-cards.ts";
import { test, expect } from "./fixtures/test.ts";
import { openHomeLobby, clickRoomButton } from "./fixtures/rooms.ts";
import { RoomStore } from "../../apps/server/src/store.ts";

test("空注册表下只能查看同人牌面，不能选卡或开启扩展", async ({ page }) => {
  test.skip(
    FAN_CARDS.some((card) => fanReady(card.id)),
    "仅在移除插件的副本中检查",
  );
  await page.goto("/");
  await openHomeLobby(page);
  const toggle = page.getByLabel("创建房间时启用感染者扩展");
  const before = await toggle.isChecked();
  await page.getByRole("button", { name: /应用同人/ }).click();
  const dialog = page.getByRole("dialog", { name: "应用同人" });
  await expect(dialog.locator(".fan-card").first()).toBeDisabled();
  await expect(
    dialog.getByRole("button", { name: /全选企业家/ }),
  ).toBeDisabled();
  await expect(dialog.locator(".fan-view").first()).toBeEnabled();
  await dialog.getByRole("button", { name: "选好了" }).click();
  expect(await toggle.isChecked()).toBe(before);
});

test("应用同人：各类分开挑选，选择显示在许可上并随房间保存", async ({
  page,
}, info) => {
  test.setTimeout(90000);
  await page.goto("/");
  await openHomeLobby(page);
  const entry = page.getByRole("button", { name: /应用同人/ });
  await expect(entry).toContainText(
    "挑选同人企业家、合作企业、角色、设施、城市样式与剧本",
  );
  await entry.click();
  const dialog = page.getByRole("dialog", { name: "应用同人" });
  const tabs = dialog.getByRole("group", { name: "同人卡分类" });
  await expect(tabs.getByRole("button")).toHaveText([
    /企业家\s*0 \/ 4/,
    /合作企业\s*0 \/ 1/,
    /角色\s*0 \/ 11/,
    /设施\s*0 \/ 6/,
    /城市样式\s*0 \/ 6/,
    /剧本\s*0 \/ 0/,
  ]);
  const shot = (name: string) =>
    page.screenshot({
      path: `test-results/${info.project.name}-fan-${name}.png`,
      animations: "disabled",
    });

  await expect(dialog.locator(".fan-toolbar")).toContainText("感染者专家规则");
  await dialog.getByRole("button", { name: /^开斯特公爵代理人/ }).click();
  await shot("entrepreneurs");
  for (const [who, total] of [
    ["艾玛·霍普金斯", 10],
    ["伊万杰利斯塔十一世", 9],
  ] as const) {
    await dialog.getByRole("button", { name: "查看" + who + "大图" }).click();
    const view = page.getByRole("dialog", { name: who });
    await expect(view.locator("figure")).toHaveCount(total);
    for (const img of await view.locator("figure img").all()) {
      await img.scrollIntoViewIfNeeded();
      await expect
        .poll(() => img.evaluate((el: HTMLImageElement) => el.naturalWidth))
        .toBeGreaterThan(0);
    }
    await view.getByRole("button", { name: "关闭弹窗" }).click();
  }
  await dialog
    .getByRole("button", { name: "查看开斯特公爵代理人大图" })
    .click();
  const viewer = page.getByRole("dialog", { name: "开斯特公爵代理人" });
  await expect(viewer.locator("figure")).toHaveCount(12);
  await shot("viewer");
  await viewer.getByRole("button", { name: "关闭弹窗" }).click();
  await expect(viewer).toHaveCount(0);
  await expect(dialog).toBeVisible();

  await tabs.getByRole("button", { name: /合作企业/ }).click();
  await expect(dialog.locator(".fan-card")).toHaveAccessibleName(/^巴别塔/);
  await dialog.getByRole("button", { name: "查看巴别塔大图" }).click();
  const sheet = page.getByRole("dialog", { name: "巴别塔" });
  await expect(sheet.locator("figure")).toHaveCount(12);
  for (const image of await sheet.locator("figure img").all()) {
    await image.scrollIntoViewIfNeeded();
    await expect
      .poll(() => image.evaluate((el: HTMLImageElement) => el.naturalWidth))
      .toBeGreaterThan(0);
  }
  await sheet.getByRole("button", { name: "关闭弹窗" }).click();
  await dialog.getByRole("button", { name: "全选合作企业" }).click();
  await expect(dialog.locator(".fan-footer")).toContainText("合作企业 1 家");
  await dialog.locator(".fan-card").first().click();
  await tabs.getByRole("button", { name: /角色/ }).click();
  await dialog.getByRole("button", { name: "全选角色" }).click();
  const role = dialog.getByRole("button", { name: /^温米/ });
  await role.click();
  await expect(role).toHaveAttribute("aria-pressed", "false");
  await expect(tabs.getByRole("button", { name: /角色/ })).toContainText(
    "10 / 11",
  );
  await shot("roles");
  await tabs.getByRole("button", { name: /设施/ }).click();
  await dialog.getByRole("button", { name: "全选设施" }).click();
  await shot("facilities");
  await dialog.getByRole("button", { name: "清空" }).click();
  await tabs.getByRole("button", { name: /城市样式/ }).click();
  await dialog.getByRole("button", { name: /^城建开拓区（同人）/ }).click();
  await shot("patterns");
  await dialog
    .getByRole("button", { name: "查看城建开拓区（同人）大图" })
    .click();
  await shot("pattern-viewer");
  await page.keyboard.press("Escape");
  await expect(dialog.locator(".fan-footer")).toContainText(
    "已选：企业家 1 位 · 角色 10 张 · 城市样式 1 张",
  );
  expect(
    await dialog.evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBeLessThanOrEqual(0);
  await dialog.getByRole("button", { name: "选好了" }).click();
  await expect(dialog).toHaveCount(0);

  await expect(entry).toContainText("已选 12");
  // The entrepreneur switched on everything it needs; without the expert
  // rules it cannot be used, so it leaves the selection again.
  // The permit selects one edition. Infected already includes Enterprise.
  await expect(page.getByLabel("创建房间时启用企业扩展")).not.toBeChecked();
  await expect(page.getByLabel("创建房间时启用感染者扩展")).toBeChecked();
  const expert = page.locator(".permit-expert input");
  await expect(expert).toBeChecked();
  await expert.uncheck();
  await expect(entry).toContainText("已选 11");
  await entry.scrollIntoViewIfNeeded();
  await shot("permit");
  await page.getByLabel("企业家昵称").fill("同人建房验收");
  await clickRoomButton(page, "创建新房间");
  await expect(page.locator(".dossier-fan")).toContainText("霍尔海雅");
  await expect(page.locator("dialog.scene-room")).toHaveCount(0, {
    timeout: 12000,
  });
  const details = page.getByRole("button", { name: /拓荒档案/ });
  if (await details.isVisible()) await details.click();
  await page.locator(".dossier-fan").scrollIntoViewIfNeeded();
  await shot("room");
  const store = new RoomStore(process.env.E2E_DATABASE_PATH!);
  try {
    const { fanCards, expansion, oripathy } = store.get(
      page.url().split("/").at(-1)!,
    )!;
    expect(expansion).toBe(true);
    expect(oripathy).toBe(true);
    expect(fanCards).toHaveLength(11);
    expect(fanCards).not.toContain("entrepreneur-caster-agent");
    expect(fanCards).not.toContain("role-191");
  } finally {
    store.close();
  }
});
