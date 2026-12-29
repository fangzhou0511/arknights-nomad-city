import { readFileSync } from "node:fs";
import { test, expect } from "./fixtures/test.ts";
import { emptyPack, newCard } from "../../apps/web/src/creator/model.ts";
import { mark } from "../../apps/web/src/creator/versions.ts";

const file = (value: unknown) => ({
  name: "草稿.json",
  mimeType: "application/json",
  buffer: Buffer.from(JSON.stringify(value)),
});

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".entry-bootstrap")).toHaveCount(0);
  await page.getByRole("button", { name: "模组工坊" }).click();
  await page
    .getByRole("button", { name: /创作台/ })
    .first()
    .click();
});

test("仅测试改动也记为版本，含历史的备份可另存并完整恢复", async ({
  page,
}, info) => {
  const pack = emptyPack("手作卡");
  pack.cards.push(newCard(pack, "role"));
  pack.images.portrait = "data:image/png;base64,AAAA";
  pack.sounds = { 获得: "data:audio/wav;base64,AAAA" };
  const saved = {
    name: "试走",
    card: pack.cards[0].id,
    hash: "a",
    setup: {},
    moves: [],
    expect: [],
  };
  const input = page.locator('.mk-start input[type="file"]');
  await input.setInputFiles(
    file({ format: "nomad-draft/1", drafts: [{ pack, tests: [saved] }] }),
  );
  const status = page.locator(".mk-desk > header").getByRole("status");
  await expect(page.locator(".mk-desk")).toBeVisible();
  await page.keyboard.press("ControlOrMeta+s");
  await expect(status).toContainText("记下了这个版本");
  await page.keyboard.press("ControlOrMeta+s");
  await expect(status).toContainText("和上一个版本一样");
  await page.getByRole("button", { name: /^检查/ }).first().click();
  await page.getByRole("button", { name: "删除测试试走" }).click();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.keyboard.press("ControlOrMeta+s");
  await expect(status).toContainText("记下了这个版本");
  await page.getByRole("button", { name: /← 草稿/ }).click();
  const backup = async () => {
    const [made] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: "备份全部草稿" }).click(),
    ]);
    return JSON.parse(readFileSync(await made.path(), "utf8"));
  };
  expect((await backup()).drafts[0].history).toBeUndefined();
  await page.getByLabel("备份时带上历史版本").check();
  const full = await backup();
  const history = full.drafts[0].history;
  expect(history.versions).toHaveLength(2);
  expect(history.versions.map((v: { tests: unknown[] }) => v.tests)).toEqual([
    [saved],
    [],
  ]);
  expect(history.versions[0]).not.toHaveProperty("draft");
  expect(Object.values(history.media)).toEqual(
    expect.arrayContaining([pack.images.portrait, pack.sounds.获得]),
  );
  await input.setInputFiles(file(full));
  const notice = page.locator(".mk-start").getByRole("status");
  await expect(notice).toContainText("恢复了 2 个历史版本");
  const rows = page.locator(".mk-drafts article > button");
  await expect(rows).toHaveCount(2);
  await page.screenshot({ path: info.outputPath("backup.png") });
  const again = await backup();
  expect(again.drafts.map((v: { history: unknown }) => v.history)).toEqual([
    history,
    history,
  ]);
  await rows.first().click();
  await page.getByRole("button", { name: "版本", exact: true }).click();
  await page
    .locator(".mk-version-list")
    .getByRole("button", { name: /1 个测试/ })
    .click();
  await page.getByRole("button", { name: "另开一份草稿" }).click();
  await page.getByRole("button", { name: /^检查/ }).first().click();
  await expect(
    page.getByRole("button", { name: "删除测试试走" }),
  ).toBeVisible();
});

test("恢复草稿失败会清理对应历史和媒体，其他草稿仍能恢复", async ({ page }) => {
  const sound = "data:audio/wav;base64,CCCC";
  const draft = (name: string, data: string) => {
    const pack = emptyPack(name);
    pack.cards.push(newCard(pack, "role"));
    return {
      pack,
      history: {
        versions: [
          {
            name,
            at: 100,
            tests: [],
            pack: {
              ...pack,
              images: { portrait: mark(data) },
              sounds: { 获得: mark(sound) },
            },
          },
        ],
        media: { [mark(data)]: data, [mark(sound)]: sound },
      },
    };
  };
  const failed = draft("失败", "data:image/png;base64,AAAA");
  const good = draft("成功", "data:image/png;base64,BBBB");
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args) {
      if (this.name === "drafts" && args[0].pack.name === "失败")
        throw new DOMException("full", "QuotaExceededError");
      return put.apply(this, args);
    };
  });
  await page
    .locator('.mk-start input[type="file"]')
    .setInputFiles(file({ format: "nomad-draft/1", drafts: [good, failed] }));
  const notice = page.locator(".mk-start").getByRole("status");
  await expect(notice).toContainText("「失败」没有存下来");
  await expect(notice).toContainText("放进来 1 份草稿");
  await expect(notice).toContainText("恢复了 1 个历史版本");
  await expect(page.locator(".mk-drafts article > button")).toHaveText([
    /成功/,
  ]);
  const result = await page.evaluate(async () => {
    const read = <T>(req: IDBRequest<T>) =>
      new Promise<T>((resolve, reject) => {
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    const db = await read(indexedDB.open("nomad-creator"));
    const tx = db.transaction(["versions", "pictures"]);
    const result = await Promise.all([
      read(tx.objectStore("versions").count()),
      read(tx.objectStore("pictures").getAll()),
    ]);
    db.close();
    return result;
  });
  expect(result[0]).toBe(1);
  expect(result[1].sort()).toEqual(Object.values(good.history.media).sort());

  // Both picture and sound came solely from this backup's history.
  await page.reload();
  await page.locator(".mk-drafts article > button").click();
  await page.getByRole("button", { name: "版本", exact: true }).click();
  await page.getByRole("button", { name: "另开一份草稿" }).click();
  await page.getByRole("button", { name: "导出 ▾" }).click();
  const [copy] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("menuitem", { name: /^草稿/ }).click(),
  ]);
  const out = JSON.parse(readFileSync(await copy.path(), "utf8")).drafts[0];
  expect(out.history).toBeUndefined();
  expect(out.pack.images.portrait).toBe("data:image/png;base64,BBBB");
  expect(out.pack.sounds.获得).toBe(sound);
});
