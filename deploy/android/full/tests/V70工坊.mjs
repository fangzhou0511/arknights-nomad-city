// node deploy/android/full/tests/V70工坊.mjs <截图目录> <旧版草稿.json> [网页目录] [视口宽度] [--ipad]
// 省略网页目录则使用 MuMu 触屏。TOUCH70=dom 可直接调用 WebView 按钮。
// 工坊使用带本轮唯一前缀的临时存储，不修改原有作品。
import assert from "node:assert/strict";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { connect } from "./mumu.mjs";
import { open } from "./edge.mjs";
import { serve } from "../serve.mjs";

const [
  out,
  fixture = fileURLToPath(new URL("./V69-draft.json", import.meta.url)),
  web,
  width = "640",
] = process.argv.slice(2);
if (!out) throw Error("请提供截图目录");
mkdirSync(out, { recursive: true });
const old = readFileSync(fixture, "utf8");
const ipad = !!web && process.argv.includes("--ipad");
const name = ipad ? "iPad" + width : web ? "Edge" + width : "MuMu";
const touch = !web && process.env.TOUCH70 !== "dom";
const server = web ? serve(web, ipad ? 3011 : 0) : null;
if (server) {
  await once(server, "listening");
  server.unref();
}
const port = server?.address().port;
const client = web
  ? await open({
      port,
      width: Number(width),
      height: ipad ? 768 : 360,
      notch: 0,
    })
  : await connect();
const cdp = web ? client.cdp.send.bind(client.cdp) : client.cdp;
const js = web ? (s) => client.page.evaluate(s) : client.js;
const page = (f, o) =>
  js("(" + f.toString() + ")(" + (JSON.stringify(o) ?? "") + ")");
const prefix = "smoke70-" + randomUUID() + "-";
const home = web
  ? "http://localhost:" + port + "/"
  : "https://appassets.androidplatform.net/";
const settle = web ? 230 : 480;
let hook;
const shot = async (file) => {
  await wait(settle);
  const result = await cdp("Page.captureScreenshot", { format: "png" });
  writeFileSync(
    resolve(out, name + "-" + file + ".png"),
    Buffer.from(result.data, "base64"),
  );
};
const until = async (f, label) => {
  for (let i = 0; i < 50; i++) {
    if (await f()) return;
    await wait(240);
  }
  throw Error("超时 " + label);
};
const visible = (sel) =>
  page(
    (s) =>
      [...document.querySelectorAll(s)].some((n) => n.getClientRects().length),
    sel,
  );
const has = (text, sel = "body") =>
  page(
    ([s, t]) => document.querySelector(s)?.innerText.includes(t),
    [sel, text],
  );
const tap = async (text, sel = "button", exact = false) => {
  await until(
    () =>
      page(
        ([s, t, exact]) => {
          document
            .querySelector("[data-v70-target]")
            ?.removeAttribute("data-v70-target");
          const node = [...document.querySelectorAll(s)].find(
            (n) =>
              n.getClientRects().length &&
              !n.disabled &&
              (!t ||
                (exact ? n.innerText.trim() === t : n.innerText.includes(t))),
          );
          if (!node) return false;
          node.scrollIntoView({
            block: "center",
            inline: "nearest",
            behavior: "instant",
          });
          node.setAttribute("data-v70-target", "");
          return true;
        },
        [sel, text, exact],
      ),
    "查找 " + text + " " + sel,
  );
  await wait(settle);
  const ok = await page(() => {
    const node = document.querySelector("[data-v70-target]");
    if (!node) return false;
    const r = node.getBoundingClientRect();
    return node.contains(
      document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2),
    );
  });
  assert.ok(ok, "按钮中心被遮挡 " + text + " " + sel);
  if (web) await client.page.locator("[data-v70-target]").tap();
  else if (touch) {
    const point = await page(() => {
      const box = document
        .querySelector("[data-v70-target]")
        .getBoundingClientRect();
      return {
        x: box.x + box.width / 2,
        y: box.y + box.height / 2,
        force: 1,
        id: 1,
        radiusX: 4,
        radiusY: 4,
      };
    });
    await cdp("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [point],
    });
    await wait(80);
    await cdp("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
  } else await js('document.querySelector("[data-v70-target]").click()');
  await wait(settle);
  console.log("✓ 点击", text || sel);
};
const fill = (sel, value) =>
  page(
    ([s, v]) => {
      const el = document.querySelector(s);
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      ).set.call(el, v);
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
    },
    [sel, value],
  );
const count = (db, store) =>
  page(
    ([db, store]) =>
      new Promise((yes, no) => {
        const q = indexedDB.open(db);
        q.onerror = () => no(q.error);
        q.onsuccess = () => {
          const sql = q.result.transaction(store).objectStore(store).count();
          sql.onsuccess = () => yes(sql.result);
          sql.onerror = () => no(sql.error);
          q.result.close();
        };
      }),
    [db, store],
  );
const checkDrafts = (n) =>
  until(
    async () => (await count("nomad-card-packs", "drafts")) === n,
    "草稿数 " + n,
  );
let original;
try {
  assert.equal(
    await js('location.pathname === "/" && !window.nomadTable?.get().room'),
    true,
    "需要无联机的首页",
  );
  // iPad starts its host asynchronously after acquiring the Web Lock.
  if (ipad) await client.page.waitForSelector("html[data-ipad=ready]");
  original = await client.rooms({});
  const source =
    "(" +
    ((prefix) => {
      if (window.top !== window) return;
      const open = indexedDB.open.bind(indexedDB);
      indexedDB.open = (n, ...args) =>
        open(
          [
            "nomad-card-packs",
            "nomad-creator",
            "nomad-workshop-history",
            "nomad-campaigns",
          ].includes(n)
            ? prefix + n
            : n,
          ...args,
        );
      const localKey = (k) =>
        /^nomad:(creator|studio-guide|trial-layout|branch-map|work-gallery|diy:|maker)/.test(
          k,
        );
      for (const fn of ["getItem", "removeItem", "setItem"]) {
        const original = Storage.prototype[fn];
        Storage.prototype[fn] = function (key, ...args) {
          return original.call(
            this,
            this === localStorage && localKey(key) ? prefix + key : key,
            ...args,
          );
        };
      }
      window.suite70 = prefix;
    }).toString() +
    ")(" +
    JSON.stringify(prefix) +
    ")";
  await cdp("Page.enable");
  hook = await cdp("Page.addScriptToEvaluateOnNewDocument", { source });
  await cdp("Page.reload", { ignoreCache: true });
  await wait(web ? 1300 : 4000);
  if (ipad) await client.page.waitForSelector("html[data-ipad=ready]");
  assert.equal(await js("window.suite70"), prefix);
  console.log(
    "视口",
    await js("[innerWidth, innerHeight]"),
    "构建",
    await js("nomadRecord.build.commit"),
    web
      ? ipad
        ? "iPad 网页触屏模拟"
        : "Edge 触屏模拟"
      : touch
        ? "MuMu WebView CDP 触屏"
        : "MuMu WebView 校验中心可见后调用页面按钮",
  );
  await tap("", ".dusk-workshop");
  await until(() => visible(".diy-window .wm"), "工坊");
  await shot("01模组工坊");
  await tap("创作台", ".diy-window button", true);
  await tap("从玩法向导开始");
  await until(() => visible(".mk-project-wizard"), "玩法向导");
  await fill(".mk-project-wizard input[maxlength='14']", "北境救援");
  assert.ok(
    await js(
      "document.querySelectorAll('.mk-project-systems label[data-selected]').length > 0",
    ),
  );
  await shot("02玩法向导");
  await tap("生成预览");
  await until(() => has("新增", ".mk-project-wizard"), "预览清单");
  await shot("03生成预览");
  await tap("应用并编辑");
  await until(() => visible(".mk-name[data-saved]"), "自动保存");
  await tap("", ".mk-name");
  await until(() => visible(".mk-setup input"), "卡包信息");
  await fill(".mk-setup input", "北境救援试作");
  await wait(1300);
  await tap("", '.mk-setup [aria-label="关闭弹窗"]');
  await until(() => has("北境救援试作", ".mk-name"), "标题已更新");
  await checkDrafts(1);
  // 宽屏初始可见时先验证收起，再与窄屏一样检查打开行为。
  if (await visible(".project-tree")) {
    await tap("", ".project-toggle");
    await until(
      async () => !(await visible(".project-tree")),
      "收起已展开的目录",
    );
  }
  await tap("", ".project-toggle");
  await until(() => visible(".project-tree"), "项目目录");
  assert.ok(await has("北境救援", ".project-tree"));
  await shot("04项目目录");
  await tap("", '[aria-label="收起项目目录"]');
  await tap("", '[aria-label="返回草稿"]');
  await tap("", '[aria-label="草稿北境救援试作的更多操作"]');
  await tap("删除", "button", true);
  await checkDrafts(0);
  await tap("回收站（");
  await shot("05回收站");
  await tap("拿回来", ".mk-binned button");
  await checkDrafts(1);
  await tap("北境救援试作", ".works-open");
  await until(() => has("北境救援试作", ".mk-name"), "恢复后重新打开");
  await shot("06恢复草稿");
  await tap("", '[aria-label="返回草稿"]');
  await until(() => visible(".mk-start"), "草稿页");
  await page((data) => {
    const e = document.querySelector(".mk-start input[type=file]");
    const dt = new DataTransfer();
    dt.items.add(new File([data], "V69.json", { type: "application/json" }));
    e.files = dt.files;
    e.dispatchEvent(new Event("change", { bubbles: true }));
  }, old);
  await until(() => has("恢复了 3 个历史版本"), "V69 三份历史恢复");
  console.log("✓ 导入 V69 草稿，恢复 3 个历史版本");
  await checkDrafts(2);
  await shot("07旧版草稿");
  await tap("我的卡包", ".works-open");
  await tap("▶ 试玩", ".mk-desk > header button");
  await until(() => has("雪原领航员", ".mk-bench"), "旧草稿试玩");
  if (!(await visible(".mk-bench-row")))
    await tap("", ".mk-bench .practice-guide-heading");
  await tap("走完效果", ".mk-bench button", true);
  await until(
    () => visible(".mk-bench-row button:first-child:not(:disabled)"),
    "指令生效，可退一步",
  );
  await shot("08旧卡试玩");
  await tap("触发记录", ".mk-bench button");
  await until(() => has("触发记录", "dialog[open]"), "触发记录");
  await until(() => has("金券 +3", "dialog[open]"), "雪原领航员金券效果");
  await wait(1400);
  await shot("09触发记录");
  console.log(
    "✓ 生成项目、改名保存、目录、回收恢复、旧版三份历史、实战试玩及触发记录通过",
  );
} catch (e) {
  console.log("中断画面", await js("document.body.innerText.slice(-390)"));
  await shot("中断");
  throw e;
} finally {
  try {
    if (hook) {
      await cdp("Page.removeScriptToEvaluateOnNewDocument", hook);
      await cdp("Page.navigate", { url: home });
      await wait(web ? 1800 : 4000);
      if (ipad) await client.page.waitForSelector("html[data-ipad=ready]");
      await page(async (prefix) => {
        for (const key of Object.keys(localStorage))
          if (key.startsWith(prefix)) localStorage.removeItem(key);
        for (const { name } of await indexedDB.databases())
          if (name.startsWith(prefix))
            await new Promise((yes, no) => {
              const q = indexedDB.deleteDatabase(name);
              q.onsuccess = () => yes();
              q.onerror = () => no(q.error);
              q.onblocked = () => no(Error("临时草稿仍被打开"));
            });
      }, prefix);
      assert.deepEqual(await client.rooms({}), original);
      console.log("✓ 已移除独立测试库，原对局列表一致");
    }
  } finally {
    await client.close();
    server?.close();
  }
}
