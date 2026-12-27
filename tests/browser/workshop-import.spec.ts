import { test, expect, type Page } from "./fixtures/test.ts";
import { EXAMPLES } from "../../packages/rules/src/mods/examples.ts";
import { moduleId } from "../../packages/rules/src/mods/register.ts";
import {
  PACK_FORMAT,
  packHash,
  type CardPack,
} from "../../packages/rules/src/mods/pack.ts";

const pack = (name: string, note = ""): CardPack => ({
  format: PACK_FORMAT,
  name,
  note,
  images: {},
  cards: [EXAMPLES["pattern-325"]],
});
const list = { format: "nomad-diy/1", name: "普通清单", cards: ["role-191"] };
const original = pack("甲");
const revised = pack("甲", "改过说明");
const second = pack("乙");
const dialog = (page: Page) => page.getByRole("dialog", { name: "模组工坊" });
async function open(page: Page) {
  await page.goto("/");
  await expect(page.locator(".entry-bootstrap")).toHaveCount(0);
  await page.getByRole("button", { name: "模组工坊" }).click();
}
async function upload(page: Page, ...files: unknown[]) {
  await dialog(page)
    .locator("input[type=file]")
    .setInputFiles(
      files.map((v, i) => ({
        name: i + ".json",
        mimeType: "application/json",
        buffer: Buffer.from(JSON.stringify(v)),
      })),
    );
}
const status = (page: Page) => dialog(page).getByRole("status");
const library = (page: Page) =>
  page.evaluate(() =>
    JSON.parse(localStorage.getItem("nomad:diy:1") ?? "null"),
  );
const keys = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<IDBValidKey[]>((resolve, reject) => {
        const req = indexedDB.open("nomad-card-packs");
        req.onsuccess = () => {
          const db = req.result;
          const got = db.transaction("packs").objectStore("packs").getAllKeys();
          got.onsuccess = () => resolve(got.result);
          got.onerror = () => reject(got.error);
          db.close();
        };
        req.onerror = () => reject(req.error);
      }),
  );

test.beforeEach(async ({ page }) => {
  await open(page);
  await upload(page, original);
  await expect(status(page)).toContainText("已导入 1 组");
});

test("下载示例和导出单个卡包都提示实际文件名", async ({ page }) => {
  const w = dialog(page);
  for (const [action, name] of [
    ["下载示例", "nomad-diy.json"],
    ["导出", "甲.json"],
  ]) {
    if (action === "导出")
      await w.getByLabel("选择 甲", { exact: true }).check();
    const [file] = await Promise.all([
      page.waitForEvent("download"),
      w.getByRole("button", { name: action, exact: true }).click(),
    ]);
    expect(file.suggestedFilename()).toBe(name);
    await expect(status(page)).toContainText(name);
  }
});

test("整批先检查，后面的清单、卡包或容量出错都不能覆盖前面的包", async ({
  page,
}) => {
  const before = await library(page);
  await upload(page, revised, { ...list, cards: ["missing"] });
  await expect(status(page)).toContainText("未支持");
  await upload(page, second, { ...revised, cards: [] });
  await expect(status(page)).toContainText("还没有卡");
  await upload(page, [second, pack(" 乙 ")]);
  await expect(status(page)).toContainText("重名");
  await upload(page, second, { ...list, name: "甲" });
  await expect(status(page)).toContainText("模组重名");
  await upload(page, revised, { ...list, name: "a".repeat(32768) });
  await expect(status(page)).toContainText("32 KB");
  await upload(
    page,
    Array.from({ length: 32 }, (_, i) => pack("包" + i)),
  );
  await expect(status(page)).toContainText("最多安装");
  expect(await library(page)).toEqual(before);
  expect(await keys(page)).toEqual([packHash(original)]);
});

test("同名更新可以取消整批，确认后保留收藏、停用和预设，刷新仍能读", async ({
  page,
}, info) => {
  const w = dialog(page);
  await w.getByLabel("收藏 甲").click();
  await w.getByText("管理预设").click();
  await page.getByLabel("预设名称").fill("常用");
  await page.getByText("存为预设").click();
  await w.getByRole("switch", { name: "启用 甲" }).click();
  await w.getByText("保存", { exact: true }).click();
  const before = await library(page);
  const batch = [second, revised, list];
  await upload(page, batch);
  const question = page.getByRole("alertdialog");
  await expect(question).toContainText("「甲」改了 1 项");
  await page.screenshot({
    path: info.outputPath("update.png"),
    animations: "disabled",
  });
  await question.getByText("取消整批").click();
  await expect(status(page)).toContainText("已取消");
  expect(await library(page)).toEqual(before);
  expect(await keys(page)).toEqual([packHash(original)]);
  await upload(page, ...batch);
  await question.getByText("更新并导入").click();
  await expect(status(page)).toContainText("已导入 3 组");
  expect(await keys(page)).toEqual(
    [packHash(revised), packHash(second)].sort(),
  );
  expect(await library(page)).toMatchObject({
    enabled: ["乙"],
    stars: ["甲"],
    presets: [{ name: "常用", enabled: ["甲"] }],
  });
  await open(page);
  await expect(w.getByRole("switch")).toHaveCount(3);
  await expect(w.getByRole("switch", { name: "启用 甲" })).not.toBeChecked();
  await expect(w.getByRole("switch", { name: "启用 乙" })).toBeChecked();
  await upload(page, revised);
  await expect(status(page)).toContainText("已有内容相同");
});

test("临时卡包不能单独存清单，同批引用可以恢复，选卡清单不会被整包覆盖", async ({
  page,
}) => {
  const two = { ...second, cards: [...second.cards, EXAMPLES["role-221"]] };
  const subset = { ...list, cards: [moduleId(packHash(two), two.cards[0].id)] };
  await upload(page, revised, two, subset);
  await page.getByText("取消整批").click();
  await upload(page, subset);
  await expect(status(page)).toContainText("缺少对应的卡包");
  await upload(page, subset, two);
  await expect(status(page)).toContainText("已导入 2 组");
  await open(page);
  await expect(dialog(page).getByRole("switch")).toHaveCount(3);
  await upload(page, pack(list.name));
  await expect(status(page)).toContainText("模组重名");
  expect((await library(page)).packs).toContainEqual(subset);
});

test("窄屏一次列出多个同名更新，按 Esc 取消整批", async ({ page }, info) => {
  await upload(page, second);
  await expect(dialog(page).getByRole("switch")).toHaveCount(2);
  const before = await library(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await upload(page, revised, pack("乙", "新说明"), list);
  const ask = page.getByRole("alertdialog");
  await expect(ask).toContainText("更新 2 个同名卡包");
  await expect(ask).toContainText("「甲」改了 1 项；「乙」改了 1 项");
  await expect(ask.getByText("取消整批")).toBeInViewport({ ratio: 1 });
  await expect(ask.getByText("更新并导入")).toBeInViewport({ ratio: 1 });
  await page.screenshot({
    path: info.outputPath("narrow.png"),
    animations: "disabled",
  });
  await page.keyboard.press("Escape");
  await expect(status(page)).toContainText("已取消");
  expect(await library(page)).toEqual(before);
});

test("确认时另一页已改库，停止本次导入", async ({ page }) => {
  await upload(page, revised, second);
  await expect(page.getByRole("alertdialog")).toBeVisible();
  const other = await page.context().newPage();
  await open(other);
  await upload(other, list);
  await expect(status(other)).toContainText("已导入 1 组");
  const changed = await library(other);
  await other.close();
  await page.getByText("更新并导入").click();
  await expect(status(page)).toContainText("本地库已更新");
  expect(await library(page)).toEqual(changed);
  expect(await keys(page)).toEqual([packHash(original)]);
});

for (const fail of ["目录", "卡包"])
  test(fail + "写入失败时保留旧卡包，清掉本次新增的数据", async ({ page }) => {
    const before = await library(page);
    await page.evaluate((fail) => {
      if (fail === "目录") {
        const write = Storage.prototype.setItem;
        Storage.prototype.setItem = function (k, v) {
          if (k === "nomad:diy:1")
            throw new DOMException("满了", "QuotaExceededError");
          return write.call(this, k, v);
        };
      } else {
        const add = IDBObjectStore.prototype.add;
        let n = 0;
        IDBObjectStore.prototype.add = function (value, key) {
          if (this.name === "packs" && ++n === 2)
            throw new DOMException("满了", "QuotaExceededError");
          return add.call(this, value, key);
        };
      }
    }, fail);
    await upload(page, revised, second);
    await page.getByText("更新并导入").click();
    await expect(status(page)).toContainText(/无法写入本地库|卡包没有存下来/);
    expect(await library(page)).toEqual(before);
    expect(await keys(page)).toEqual([packHash(original)]);
    await open(page);
    await expect(
      dialog(page).getByRole("switch", { name: "启用 甲" }),
    ).toBeChecked();
    await expect(dialog(page).getByRole("switch")).toHaveCount(1);
  });
