import { readFileSync } from "node:fs";
import { test, expect, type Page } from "./fixtures/test.ts";
import { emptyPack, newCard } from "../../apps/web/src/creator/model.ts";

const saved = (page: Page) =>
  expect(page.locator(".mk-name")).toContainText("已保存");
const name = (page: Page) => page.getByLabel("名字", { exact: true });
const back = (page: Page) =>
  page.getByRole("button", { name: "返回草稿", exact: true }).click();
async function reopen(page: Page) {
  await page.reload();
  await page.locator(".mk-drafts article > button").first().click();
}

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".entry-bootstrap")).toHaveCount(0);
  await page.getByRole("button", { name: "模组工坊" }).click();
  await page
    .getByRole("button", { name: /创作台/ })
    .first()
    .click();
  // A draft made from a file has no tests field until the first one is saved.
  const pack = emptyPack();
  pack.cards.push(newCard(pack, "role"));
  await page.locator('.mk-start input[type="file"]').setInputFiles({
    name: "role.json",
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify({ format: "nomad-draft/1", drafts: [{ pack }] }),
    ),
  });
  await expect(name(page)).toHaveValue("新角色");
});

test("只存下第一次试玩，不改卡，刷新后仍能重走测试", async ({ page }) => {
  await page.getByRole("button", { name: /▶ 试玩/ }).click();
  const bench = page.locator(".mk-bench");
  await bench.getByRole("button", { name: "走一步" }).click();
  await bench.getByRole("button", { name: "把这几步存成测试" }).click();
  await bench.getByRole("button", { name: "← 回创作台" }).click();
  await saved(page);
  await reopen(page);
  await page.getByRole("button", { name: /^检查/ }).click();
  await expect(page.locator(".mk-test")).toHaveCount(1);
  await page.getByRole("button", { name: /全部重走一遍/ }).click();
  await expect(page.locator(".mk-test")).toContainText("✓");
  await page.getByRole("button", { name: /删除测试/ }).click();
  await page.keyboard.press("Escape");
  await saved(page);
  await reopen(page);
  await page.getByRole("button", { name: /^检查/ }).click();
  await expect(page.getByRole("dialog")).toContainText("存下的测试");
  await expect(page.locator(".mk-test")).toHaveCount(0);
});

test("改名保存后撤销到打开时的样子，立即返回也能写入", async ({ page }) => {
  await name(page).fill("改过的角色");
  await saved(page);
  await page.getByRole("button", { name: "撤销", exact: true }).click();
  await expect(name(page)).toHaveValue("新角色");
  await back(page);
  await reopen(page);
  await expect(name(page)).toHaveValue("新角色");
});

async function failSaves(page: Page) {
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args) {
      if (this.name === "drafts" && !sessionStorage.getItem("allowDraft"))
        throw new DOMException("full", "QuotaExceededError");
      return put.apply(this, args);
    };
  });
  await name(page).fill("没有保存的角色");
  await expect(page.locator(".mk-name")).toContainText("保存失败");
}

test("保存失败能留下、导出和重试，浏览器返回也会先问", async ({ page }) => {
  await failSaves(page);
  for (let i = 0; i < 2; i++) {
    await page.goBack();
    const ask = page.getByRole("alertdialog");
    await ask.getByRole("button", { name: "留下来" }).click();
    await expect(page).toHaveURL(/#maker$/);
  }
  await expect(name(page)).toHaveValue("没有保存的角色");
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "导出草稿" }).click(),
  ]);
  const file = JSON.parse(readFileSync(await download.path(), "utf8"));
  expect(file.drafts[0].pack.cards[0].name).toBe("没有保存的角色");
  await page.evaluate(() => sessionStorage.setItem("allowDraft", "1"));
  await page.getByRole("button", { name: "重试保存" }).click();
  await saved(page);
  await reopen(page);
  await expect(name(page)).toHaveValue("没有保存的角色");
});

test("关闭页面先提醒，放弃改动时保留上次存好的草稿", async ({ page }, info) => {
  await failSaves(page);
  const closing = page.waitForEvent("dialog");
  await page.close({ runBeforeUnload: true });
  const warning = await closing;
  expect(warning.type()).toBe("beforeunload");
  await warning.dismiss();
  await page.screenshot({ path: info.outputPath("save-failed.png") });
  await back(page);
  await expect(page.getByRole("alertdialog")).toBeVisible();
  await page.screenshot({
    path: info.outputPath("discard.png"),
    animations: "disabled",
  });
  await page.getByRole("button", { name: "放弃改动并离开" }).click();
  await reopen(page);
  await expect(name(page)).toHaveValue("新角色");
});
