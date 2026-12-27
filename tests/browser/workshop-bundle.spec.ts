import { readFile } from "node:fs/promises";
import { test, expect, type Page } from "./fixtures/test.ts";
import { EXAMPLES } from "../../packages/rules/src/mods/examples.ts";
import { packHash, type CardPack } from "../../packages/rules/src/mods/pack.ts";
const pack: CardPack = {
  format: "nomad-diy/2",
  name: "实测卡包",
  images: {},
  cards: [EXAMPLES["pattern-325"]],
};
async function open(p: Page, url: string) {
  await p.goto(url);
  await expect(p.locator(".entry-bootstrap")).toHaveCount(0);
  await p.getByRole("button", { name: "模组工坊" }).click();
}
async function upload(p: Page, v: unknown) {
  await p
    .locator(".diy-window input[type=file]")
    .setInputFiles({
      name: "test.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(v)),
    });
}
const state = (p: Page) =>
  p.evaluate(() => JSON.parse(localStorage.getItem("nomad:diy:1") ?? "null"));
test("从工坊导出含授权卡包的整合包，空库先预览再套用", async ({
  page,
  browser,
}, info) => {
  await open(page, "/");
  await upload(page, pack);
  await expect(page.getByText("已导入 1 组")).toBeVisible();
  await page.getByText("管理预设").click();
  await page.getByText("分享当前整合包").click();
  const share = page.getByRole("dialog", { name: "分享整合包" });
  await share.getByLabel("版本", { exact: true }).fill("2");
  await expect(share.getByRole("checkbox")).not.toBeChecked();
  await share.getByRole("checkbox").check();
  await page.screenshot({ path: info.outputPath("share.png") });
  const [file] = await Promise.all([
    page.waitForEvent("download"),
    share.getByText("导出整合包").click(),
  ]);
  const data = JSON.parse(await readFile(await file.path(), "utf8"));
  expect(data.dependencies[0].hash).toBe(packHash(pack));
  const guest = await browser.newContext();
  try {
    const p = await guest.newPage();
    await open(p, page.url());
    await upload(p, data);
    const dialog = p.getByRole("alertdialog");
    await expect(dialog).toContainText(packHash(pack));
    await dialog.getByText("取消整批").click();
    await expect(p.getByText(/已取消，本次/)).toBeVisible();
    expect(await state(p)).toBeNull();
    await upload(p, data);
    await dialog.getByRole("button", { name: "导入并套用" }).click();
    await expect(p.getByText(/已导入并套用/)).toBeVisible();
    expect((await state(p)).packs).toEqual((await state(page)).packs);
    await open(p, page.url());
    await expect(p.getByRole("switch")).toBeChecked();
    await p.locator(".wm-preview").click();
    await expect(p.getByText(/内容编号/)).toContainText(packHash(pack));
  } finally {
    await guest.close();
  }
});
test("两组剧本同装时保留首组，手动开启第二组时提示冲突", async ({
  page,
}, info) => {
  await open(page, "/");
  await upload(
    page,
    ["甲", "乙"].map((name) => ({
      ...pack,
      name,
      cards: [
        {
          kind: "scenario",
          id: "test",
          name: "剧情",
          scenario: { rules: { rounds: 4 } },
        },
      ],
    })),
  );
  await expect(page.getByRole("switch", { name: "启用 乙" })).not.toBeChecked();
  await page.getByRole("switch", { name: "启用 乙" }).click();
  await expect(page.getByText(/一局只能用一个剧本/)).toBeVisible();
  await expect(
    page.getByRole("button", { name: "保存", exact: true }),
  ).toBeDisabled();
  await page.screenshot({ path: info.outputPath("conflict.png") });
});
