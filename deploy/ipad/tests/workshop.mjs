// Complement the V70 drafting test with destructive-action guardrails in an
// empty browser profile. Exercise the same multi-file importer as the client.
import { expect } from "@playwright/test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { EXAMPLES } from "../../../packages/rules/src/mods/examples.ts";
import {
  PACK_FORMAT,
  packHash,
} from "../../../packages/rules/src/mods/pack.ts";
import { launch, origin, isolated } from "./browser.mjs";

const browser = await launch();
const lab = await isolated(browser, "IP10/import");
const { page } = lab;
const shop = page.getByRole("dialog", { name: "模组工坊" });
const status = shop.getByRole("status");
const original = {
  format: PACK_FORMAT,
  name: "合成工坊",
  images: {},
  cards: [EXAMPLES["pattern-325"]],
};
const revised = { ...original, note: "不同版本" };
const files = (...values) =>
  shop.locator("input[type=file]").setInputFiles(
    values.map((value, i) => ({
      name: i + ".json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(value)),
    })),
  );
const state = () =>
  page.evaluate(async () => {
    const db = await new Promise((ok, no) => {
      const q = indexedDB.open("nomad-card-packs");
      q.onsuccess = () => ok(q.result);
      q.onerror = () => no(q.error);
    });
    try {
      const keys = await new Promise((ok, no) => {
        const q = db.transaction("packs").objectStore("packs").getAllKeys();
        q.onsuccess = () => ok(q.result);
        q.onerror = () => no(q.error);
      });
      return { keys, config: localStorage.getItem("nomad:diy:1") };
    } finally {
      db.close();
    }
  });
try {
  await lab.context.setOffline(true);
  await page.goto(origin);
  await lab.ready();
  await page.locator(".dusk-workshop").tap();
  await files(original);
  await expect(status).toContainText("已导入 1 组");
  const toggle = shop.getByRole("switch", { name: "启用 合成工坊" });
  const active = await toggle.getAttribute("aria-checked");
  await toggle.tap();
  await expect(toggle).toHaveAttribute(
    "aria-checked",
    String(active !== "true"),
  );
  await toggle.tap();
  await expect(toggle).toHaveAttribute("aria-checked", active);
  const before = await state();
  assert.deepEqual(before.keys, [packHash(original)]);
  const hash = packHash(revised);
  const incomplete = {
    format: "nomad-bundle/1",
    preset: { name: "依赖核对" },
    groups: [
      {
        format: "nomad-diy/1",
        name: "清单",
        cards: ["mod-" + hash + "-pattern-325"],
      },
    ],
    dependencies: [{ name: revised.name, hash }],
  };
  for (const [input, warning] of [
    [[incomplete], "缺少依赖"],
    [[revised, { ...original, name: "空包", cards: [] }], "还没有卡"],
    [[[original, revised]], "重名"],
  ]) {
    await files(...input);
    await expect(status).toContainText(warning);
    assert.deepEqual(await state(), before);
  }
  await files(revised);
  await page.getByRole("button", { name: "取消整批" }).tap();
  await expect(status).toContainText("已取消");
  assert.deepEqual(await state(), before);
  console.log(
    "PASS toggle, missing dependency, damaged batch, duplicate name and cancelled update; original retained",
  );
  await shop.getByLabel("选择 合成工坊", { exact: true }).check();
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    shop.getByRole("button", { name: "导出", exact: true }).tap(),
  ]);
  assert.equal(download.suggestedFilename(), "合成工坊.json");
  assert.equal(
    packHash(JSON.parse(await readFile(await download.path(), "utf8"))),
    packHash(original),
  );
  await page.screenshot({
    path: lab.dir + "/export.png",
    animations: "disabled",
  });
  assert.deepEqual(lab.blocked, []);
  assert.deepEqual(lab.errors, []);
  console.log("PASS exported JSON hash matches installed pack");
} finally {
  await lab.close();
  await browser.close();
}
