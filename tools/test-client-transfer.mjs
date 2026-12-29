import { chromium } from "@playwright/test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH,
});
try {
  const page = await browser.newPage();
  await page.route("**/*", (route) =>
    route.fulfill({
      status: 200,
      contentType: "text/html",
      body: "<title>local-transfer</title>",
    }),
  );
  await page.goto("http://127.0.0.1:3000/");
  await page.addScriptTag({
    path: resolve("deploy/windows/portable/客户端工程/transfer.js"),
  });
  const results = await page.evaluate(async () => {
    const pack = {
      format: "nomad-diy/2",
      name: "测试包",
      cards: [],
      images: {},
    };
    const hash = await window.reviewDigest(pack, 8);
    const p = {
      id: "demo",
      name: "战役",
      campaign: "road",
      hash,
      rev: 1,
      chapters: [{ id: "a", scenario: "origin", carry: {} }],
      log: [],
    };
    const blank = { local: [], packs: [], archives: [], copies: [] };
    const incoming = {
      ...blank,
      archives: [[p.id, p]],
      copies: [[hash, pack]],
    };
    const read = async () => (await window.exportProfile(["mods"])).mods;
    const write = async (mods) => window.importProfile({ mods }, ["mods"]);
    await write(incoming);
    const original = await read();
    const { stamp, rows } = await window.exportList("mods", original, null);
    const partial = await window.selectedExport(
      "mods",
      original,
      ["campaign:demo"],
      stamp,
    );
    await write(blank);
    const full = await window.selectedExport(
      "mods",
      original,
      rows.map((r) => r[0]),
      stamp,
    );
    await write(full);
    const fresh = await read();
    await write({ local: [], packs: [] });
    const legacy = await read();
    const conflict = { ...incoming, archives: [[p.id, { ...p, rev: 2 }]] };
    const plan = await window.modPlan(conflict);
    await window.mergeMods(conflict, ["campaign:demo"], plan.stamp);
    const both = await read();
    let errors = 0;
    for (const invalid of [
      { ...incoming, archives: [["wrong", p]] },
      { ...incoming, copies: [[hash, { ...pack, name: "改名" }]] },
    ]) {
      try {
        await write(invalid);
      } catch {
        errors++;
      }
    }
    return {
      original,
      fresh,
      legacy,
      partial,
      both,
      errors,
      after: await read(),
    };
  });
  assert.deepEqual(results.fresh, results.original);
  assert.deepEqual(results.legacy, results.original);
  assert.deepEqual(results.partial, results.original);
  assert.equal(results.both.archives.length, 2);
  assert.equal(results.errors, 2);
  assert.deepEqual(results.after, results.both);
  console.log("战役和历史全量、选择性迁移、旧文件、进度冲突、无效数据保护通过");
} finally {
  await browser.close();
}
