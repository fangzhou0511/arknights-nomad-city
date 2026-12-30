// pnpm build:android:full && pnpm build:ipad && node deploy/ipad/tests/migration.mjs
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve, sep } from "node:path";
import { zipSync, strToU8 } from "fflate";
import { previewDesktop } from "../web/migration-desktop.ts";
import { launch, origin, www } from "./browser.mjs";
import { game, openTest, snapshot } from "./save-tools.mjs";

const b64 = (bytes) => Buffer.from(bytes).toString("base64");
const digest = (data, format = "base64") =>
  createHash("sha256").update(data).digest(format);

// Run the original Windows profile adapter at its required test origin. This
// exercises profile content and builds the envelope as written by Migration.cs.
// Windows SQLite import and the .NET UI are deliberately outside this test.
async function desktop(browser, ipad) {
  const pc = await browser.newPage();
  await pc.route("**/*", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: "<title>local-transfer</title>",
    }),
  );
  await pc.goto("http://127.0.0.1:3000/");
  await pc.addScriptTag({
    path: resolve("deploy/windows/portable/客户端工程/transfer.js"),
  });
  const profiles = await pc.evaluate(async () => {
    localStorage.setItem("nomad:nickname", "合成玩家");
    localStorage.setItem("nomad:audio:1", '{"volume":0.5}');
    return window.exportProfile(["player", "settings", "mods", "creator"]);
  });
  const source = {
    format: strToU8("nomad-desktop-move/1"),
    version: strToU8("IP11"),
  };
  for (const [key, value] of Object.entries(profiles)) {
    source[key] = strToU8(JSON.stringify(value));
    source[key + ".sha256"] = strToU8(digest(source[key]));
  }
  // A header-only test double, never opened as a database.
  const db = new Uint8Array(512);
  db.set(strToU8("SQLite format 3\0"));
  source.rooms = zipSync({
    "nomad-city.sqlite": db,
    "sha256.txt": strToU8(digest(db, "hex").toUpperCase()),
  });
  source["rooms.sha256"] = strToU8(digest(source.rooms));
  const bytes = zipSync(source);
  const preview = await previewDesktop(new Blob([bytes]));
  assert.deepEqual(preview.labels, [
    "对局",
    "玩家与身份",
    "工坊",
    "模组与战役",
    "偏好",
  ]);
  for (const changed of [
    { format: strToU8("nomad-desktop-move/2") },
    { player: strToU8("{}") },
    { "settings.sha256": strToU8("bad") },
    { unknown: strToU8("unknown") },
  ])
    await assert.rejects(
      previewDesktop(new Blob([zipSync({ ...source, ...changed })])),
    );
  const missing = { ...source };
  delete missing["mods.sha256"];
  await assert.rejects(previewDesktop(new Blob([zipSync(missing)])));
  await assert.rejects(previewDesktop(new Blob([new Uint8Array(30000001)])));
  const nickname = await ipad.evaluate(() =>
    localStorage.getItem("nomad:nickname"),
  );
  await ipad.evaluate((data) => {
    const file = new File(
      [Uint8Array.from(atob(data), (c) => c.charCodeAt(0))],
      "合成.nomadmove",
    );
    window.dispatchEvent(new CustomEvent("file67", { detail: file }));
  }, b64(bytes));
  const dialog = ipad.getByRole("dialog", { name: "电脑换机包预览" });
  await dialog.getByText(/暂不导入电脑资料/).waitFor();
  assert.doesNotMatch(await dialog.innerText(), /合成玩家/);
  await dialog.getByRole("button").tap();
  assert.equal(
    await ipad.evaluate(() => localStorage.getItem("nomad:nickname")),
    nickname,
  );
  await pc.close();
  console.log(
    "PASS desktop read-only categories, digest checks and limits; no SQLite import",
  );
}

async function android(browser) {
  const root = resolve(www, "../../android/full-www");
  const page = await browser.newPage({
    offline: true,
    serviceWorkers: "block",
  });
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    const file = resolve(
      root,
      url.pathname === "/"
        ? "index.html"
        : decodeURIComponent(url.pathname.slice(1)),
    );
    if (url.origin !== origin || !file.startsWith(root + sep))
      return route.abort();
    return route.fulfill({ path: file });
  });
  await page.addInitScript(() => {
    window.nomadShell = {
      cutout: () => "0,0,0,0",
      keepEdges() {},
      device: () => "{}",
      saveFile(name, data) {
        window.saved = data;
        return "";
      },
    };
  });
  await page.goto(origin);
  await page.locator(".dusk-workshop").waitFor();
  return page;
}

async function roundTrip(browser, page) {
  const source = await android(browser);
  const id = await game(
    source,
    "g=>g.phase==='actions'&&!g.parallel&&g.actions.length",
  );
  const before = await snapshot(source, id);
  const bundle = await source.evaluate(async (id) => {
    const api = window.nomadRecord;
    await api.bundle68(
      [{ group: 0, kind: "game", name: id, body: await api.portable68(id) }],
      false,
    );
    return window.saved;
  }, id);
  await page.evaluate((data) => {
    const file = new File(
      [Uint8Array.from(atob(data), (c) => c.charCodeAt(0))],
      "合成.json.gz",
    );
    dispatchEvent(new CustomEvent("file67", { detail: file }));
  }, bundle);
  await page.getByRole("button", { name: "恢复选中项" }).tap();
  await page.getByText(/恢复 1 项/).waitFor();
  await page.getByRole("button", { name: "完成", exact: true }).tap();
  assert.deepEqual(await snapshot(page, id), before);
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.evaluate(async (id) => {
      const api = window.nomadRecord;
      await api.bundle68(
        [{ group: 0, kind: "game", name: id, body: await api.portable68(id) }],
        false,
      );
    }, id),
  ]);
  const target = await android(browser);
  await target.evaluate(
    async (data) => {
      const file = new Blob([
        Uint8Array.from(atob(data), (c) => c.charCodeAt(0)),
      ]);
      const api = window.nomadRecord;
      const { bundle } = await api.inspect67(file);
      await api.load(new Blob([JSON.stringify(bundle[0].body)]));
    },
    b64(await readFile(await download.path())),
  );
  assert.deepEqual(await snapshot(target, id), before);
  await source.close();
  await target.close();
  console.log(
    "PASS Android web → iPad web → fresh Android web; one offline game, seat, hand and history",
  );
  return id;
}

async function confirmBackup(page) {
  const warnings = [];
  let approve = false;
  const onDialog = async (dialog) => {
    warnings.push([dialog.type(), dialog.message()]);
    if (approve) await dialog.accept();
    else await dialog.dismiss();
  };
  page.on("dialog", onDialog);
  try {
    const setting = { group: 5, kind: "setting", name: "haptics", body: "off" };
    const game = { group: 0, kind: "game", name: "合成测试" };
    const results = await page.evaluate(
      async ({ setting, game }) => {
        let calls = 0;
        const original = window.webkit;
        window.webkit = {
          messageHandlers: {
            nomadExport: {
              postMessage: async ({ id }) => {
                calls++;
                return { id, status: "saved" };
              },
            },
          },
        };
        try {
          const api = window.nomadRecord;
          const messages = [
            await api.bundle68([game, setting], false),
            await api.bundle68([setting], true),
            await api.bundle68(
              [{ ...game, body: { packs: { test: "test" } } }],
              false,
            ),
            await api.bundle68(
              [{ ...game, body: { room: { fanCards: ["mod-test"] } } }],
              true,
            ),
          ];
          return { calls, messages };
        } finally {
          window.webkit = original;
        }
      },
      { setting, game },
    );
    assert.equal(results.calls, 0);
    assert.deepEqual(results.messages, Array(4).fill("已取消"));
    approve = true;
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.evaluate(
        (item) => window.nomadRecord.bundle68([item], false),
        setting,
      ),
    ]);
    assert.match(download.suggestedFilename(), /换机-.*\.json\.gz$/);
    assert.equal(warnings.length, 5);
    for (const [type, warning] of warnings) {
      assert.equal(type, "confirm");
      assert.match(warning, /仅供安卓端恢复.*iPad 无法恢复.*保留原应用/);
    }
    console.log(
      "PASS Android-only backup warning, four cancellations without file writes and one confirmed download",
    );
  } finally {
    page.off("dialog", onDialog);
  }
}

async function gameSizeBoundary(page, id) {
  const result = await page.evaluate(async (id) => {
    const api = window.nomadRecord;
    const record = await api.portable68(id);
    // Highly compressible multi-byte text distinguishes UTF-8 bytes from
    // JS string length, and the per-game limit from the gzip limit.
    record.padding = "";
    const bytesLeft = 30_000_000 - new Blob([JSON.stringify(record)]).size;
    record.padding =
      "验".repeat(Math.floor(bytesLeft / 3)) + "x".repeat(bytesLeft % 3);
    const item = { kind: "game", group: 0, name: id, body: record };
    const prior = window.webkit;
    const writes = [];
    window.webkit = {
      messageHandlers: {
        nomadExport: {
          async postMessage({ id, base64 }) {
            writes.push(base64);
            return { id, status: "saved" };
          },
        },
      },
    };
    try {
      await api.bundle68([item], false);
      const file = new Blob([
        Uint8Array.from(atob(writes[0]), (c) => c.charCodeAt(0)),
      ]);
      const { bundle } = await api.inspect67(file);
      const accepted = new Blob([JSON.stringify(bundle[0].body)]).size;
      record.padding += "x";
      const message = await api
        .bundle68([item], true)
        .catch((error) => error.message);
      return { accepted, message, writes: writes.length };
    } finally {
      window.webkit = prior;
    }
  }, id);
  assert.equal(result.accepted, 30_000_000);
  assert.match(result.message, /单局原文超过 30 MB/);
  assert.equal(result.writes, 1);
  console.log(
    "PASS nested UTF-8 game at 30,000,000 bytes round-trips; one extra byte refused before writing",
  );
}

async function conflicts(page, id) {
  const checked = await page.evaluate(async (id) => {
    const api = window.nomadRecord,
      original = await api.portable68(id);
    const encode = (x) => new Blob([JSON.stringify(x)]);
    const file = encode(original),
      preview = await api.inspect67(file);
    if (!preview.had || !preview.canUpdate) throw Error("缺少同局冲突预览");
    for (const broken of [
      { ...original, version: 2 },
      { ...original, rows: undefined },
      { ...original, room: { ...original.room, hostId: "missing" } },
      {
        format: "nomad-move/1",
        items: [{ kind: "setting", group: 5, name: "haptics", body: "off" }],
      },
      {
        format: "nomad-move/1",
        items: Array(5001).fill({ kind: "game", group: 0, name: "test" }),
      },
    ]) {
      let failed = false;
      try {
        await api.inspect67(encode(broken));
      } catch {
        failed = true;
      }
      if (!failed) throw Error("错误版本、损坏或跨库内容不应进入写入流程");
    }
    const seats = () =>
      Object.keys(localStorage).filter((k) => k.startsWith("nomad:seat:"))
        .length;
    const count = seats(),
      token = localStorage.getItem("nomad:seat:" + id);
    const add = IDBObjectStore.prototype.add;
    IDBObjectStore.prototype.add = function (...args) {
      const request = add.apply(this, args);
      if (this.name === "rooms" && args[1] === id)
        request.onsuccess = () => this.transaction.abort();
      return request;
    };
    let interrupted = false;
    try {
      await api.load(file, "update");
    } catch {
      interrupted = true;
    } finally {
      IDBObjectStore.prototype.add = add;
    }
    if (!interrupted || seats() !== count) throw Error("更新中断后未回滚");
    const preserved = await api.portable68(id);
    if (JSON.stringify(preserved.room) !== JSON.stringify(original.room))
      throw Error("原局被更改");
    const result = await api.load(file, "update");
    const backup = await api.portable68(result.backup);
    return {
      kept: !!token && token === localStorage.getItem("nomad:seat:" + id),
      copy: !!result.backup && result.backup !== id && seats() === count + 1,
      game:
        JSON.stringify(original.room.game) === JSON.stringify(backup.room.game),
      rows: JSON.stringify(original.rows) === JSON.stringify(backup.rows),
    };
  }, id);
  assert.deepEqual(checked, { kept: true, copy: true, game: true, rows: true });
  console.log(
    "PASS bad fields/version and unsafe bundle refused, conflict preview, rollback and protected copy",
  );
}

const browser = await launch();
try {
  const { page, finish } = await openTest(browser, "IP11");
  await desktop(browser, page);
  await confirmBackup(page);
  const id = await roundTrip(browser, page);
  await gameSizeBoundary(page, id);
  await conflicts(page, id);
  await finish();
} finally {
  await browser.close();
}
