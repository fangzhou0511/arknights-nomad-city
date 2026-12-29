// 临时浏览器独立库，验证卡包、草稿、坏项重试。
import { browser, phone, wait } from "./联机台.mjs";

const [web, port, pic] = process.argv.slice(2);
const { EXAMPLES } =
  await import("../../../../packages/rules/src/mods/examples.ts");
const pack = {
  format: "nomad-diy/2",
  name: "入门",
  images: {},
  cards: [EXAMPLES["pattern-325"], EXAMPLES["role-221"]],
};
const it = await phone({ web, home: "http://localhost:" + port });
const assert = (b, t) => {
  if (!b) throw Error(t);
  console.log("✓", t);
};
try {
  const p = await it.start();
  await p.locator(".shortcut-library").waitFor({ timeout: 40000 });
  const items = [
    { kind: "packs", group: 2, name: "入门", body: pack },
    { kind: "drafts", group: 2, name: "创作草稿", body: { pack } },
    { kind: "setting", name: "haptics", group: 5, body: "off" },
    { kind: "setting", name: "nomad:seat:test", group: 5, body: "blocked" },
  ];
  await p.evaluate(
    (a) =>
      dispatchEvent(
        new CustomEvent("file67", {
          detail: new Blob([
            JSON.stringify({ format: "nomad-move/1", items: a }),
          ]),
        }),
      ),
    items,
  );
  await p.getByText("恢复选中项", { exact: true }).tap();
  const retry = p.getByText("只重试失败项", { exact: true });
  await retry.waitFor({ timeout: 18000 });
  console.log(await p.locator(".backup68").innerText());
  const counts = () =>
    p.evaluate(async () => {
      const db = await new Promise((r) => {
        const q = indexedDB.open("nomad-card-packs");
        q.onsuccess = () => r(q.result);
      });
      const rows = await Promise.all(
        ["packs", "drafts"].map(
          (name) =>
            new Promise((r) => {
              const q = db.transaction(name).objectStore(name).count();
              q.onsuccess = () => r(q.result);
            }),
        ),
      );
      db.close();
      return rows.join();
    });
  assert((await counts()) === "1,1", "卡包与草稿各恢复一次");
  assert(
    await p.evaluate(
      () =>
        localStorage.getItem("nomad:haptics") === "off" &&
        !localStorage.getItem("nomad:nomad:seat:test"),
    ),
    "恢复游戏设置，阻止白名单外写入",
  );
  await retry.tap();
  await wait(800);
  assert(
    (await counts()) === "1,1" &&
      (await p.locator(".backup68").innerText()).includes("恢复 0 项"),
    "重试失败项不重复恢复成功记录",
  );
  await p.screenshot({ path: pic + "失败重试.png" });
} finally {
  await it.kill();
  await browser.close();
}
