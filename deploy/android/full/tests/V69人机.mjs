// 独立设备运行V71 增强版后，再设置 ADB 与 MUMU_SERIAL。参数为截图目录。
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { connect } from "./mumu.mjs";

const [out] = process.argv.slice(2);
const pkg = fileURLToPath(new URL("../../../../", import.meta.url));
if (!out) throw Error("请提供截图目录");
const source = (name) =>
  import(pathToFileURL(resolve(pkg, "packages/rules/src", name)).href);
const { createGame, projectView, applyCommand } = await source("engine.ts");
const { planBotTurn } = await source("bot.ts");
const phone = await connect();
const page = (fn, arg) =>
  phone.js("(" + fn + ")(" + (JSON.stringify(arg) ?? "") + ")");
const shot = async (name) => {
  const { data } = await phone.cdp("Page.captureScreenshot", { format: "png" });
  writeFileSync(resolve(out, name + ".png"), Buffer.from(data, "base64"));
};

// 逐条调用 APK 内建的人机线程，不借助服务端的超时兜底。以本工作树源码计算参考值。
async function compare() {
  const profile = { persona: "balanced", difficulty: "normal" };
  const roomId = "TEST69";
  let game = createGame(
    [
      { id: "a", name: "a" },
      { id: "b", name: "b" },
    ],
    { seed: 69 },
  );
  const names = [];
  await phone.js('window.v69Worker = new Worker("/local/bot.js");true');
  try {
    for (let n = 0; n < 24; n++) {
      const view = game.players
        .map((p) => projectView(game, p.id))
        .find((v) => v.actions.length);
      const expected = planBotTurn(
        view,
        profile,
        undefined,
        roomId,
        game,
      ).action;
      const reply = await page(
        (msg) =>
          new Promise((ok, no) => {
            const w = window.v69Worker;
            const timer = setTimeout(() => no(Error("人机线程超时")), 30000);
            w.onmessage = ({ data }) => {
              clearTimeout(timer);
              if (data.error) no(Error(data.error));
              else ok(data.plan?.action?.command);
            };
            w.onerror = (e) => {
              clearTimeout(timer);
              no(Error(e.message));
            };
            w.postMessage(msg);
          }),
        { id: n + 1, request: { game, playerId: view.me, roomId, profile } },
      );
      assert.deepEqual(
        reply,
        JSON.parse(JSON.stringify(expected.command)),
        "第 " + (n + 1) + " 步",
      );
      names.push(expected.id);
      game = applyCommand(game, view.me, reply);
    }
    assert.equal(names[0], "A-01");
    console.log(
      "✓ 双人本体种子 69，24 个独立局面普通均衡决策与当前源码一致且均可执行",
      names.join(" "),
    );
  } finally {
    await phone.js("window.v69Worker.terminate();delete window.v69Worker");
  }
}

// The packaged speed is 650 ms. Keep an explicit 1 ms stress run available.
const botDelay = process.argv.includes("--stress") ? 1 : 650;
console.log("人机间隔", botDelay, "ms");
const original = await phone.rooms({});
const pref = await page(() =>
  Object.fromEntries(
    [
      "nomad:bot-delay",
      "nomad:nickname",
      "nomad:last-room",
      "nomad:recent-tables",
      "nomad:alert:2",
    ].map((k) => [k, localStorage.getItem(k)]),
  ),
);
const ids = [];
try {
  assert.equal(
    await phone.js('location.pathname === "/" && !nomadTable.get().room'),
    true,
    "请先回到首页并结束联机",
  );
  console.log("原局数", original.length);
  console.log("构建", await phone.js("nomadRecord.build"));
  await compare();
  for (const [difficulty, name] of [
    ["normal", "普通"],
    ["hard", "困难"],
  ]) {
    const game = await phone.play({
      difficulty,
      bots: 1,
      botDelay,
      waitForPaint: !process.argv.includes("--unpaced"),
      limit: 150000,
      until: (g) => g.round >= 2 && g.phase === "actions" && g.actions?.length,
    });
    if (game.id && !original.includes(game.id) && /^[A-Z0-9]{6}$/.test(game.id))
      ids.push(game.id);
    assert.equal(
      game.why,
      "hit",
      name + "未到第二回合 " + (game.error ?? game.why),
    );
    assert.deepEqual(game.errors, []);
    await phone.visit(game.id);
    assert.ok(
      await phone.js('!!document.querySelector(".app-shell.phone-layout")'),
    );
    const result = await page(
      (id) => window.nomadCheckBots(id, () => {}),
      game.id,
    );
    assert.equal(result.stopped, undefined);
    assert.ok(result.steps > 0);
    if (difficulty === "normal") assert.equal(result.wrong, 0);
    const summary = await page(
      ({ id, difficulty }) =>
        new Promise((ok, no) => {
          const open = indexedDB.open("nomad-journal");
          open.onerror = () => no(open.error);
          open.onsuccess = () => {
            const db = open.result;
            const q = db.transaction("log").objectStore("log").getAll();
            q.onerror = () => no(q.error);
            q.onsuccess = () => {
              const rows = q.result.filter(
                (r) => r.room === id && r.level === difficulty,
              );
              ok({
                worker: rows.filter((r) => r.kind === "人机" && r.by === "线程")
                  .length,
                fallback: rows.filter(
                  (r) => r.kind === "人机" && r.by !== "线程",
                ).length,
                errors: rows.filter((r) => r.kind === "人机出错").length,
              });
              db.close();
            };
          };
        }),
      { id: game.id, difficulty },
    );
    console.log(name, "线程运行记录", summary);
    assert.ok(summary.worker > 0 && !summary.errors && !summary.fallback);
    console.log(
      "✓",
      name,
      "实战到第",
      game.round,
      "回合，复盘多选步数",
      result.steps,
      difficulty === "normal"
        ? "普通档重算与实际行动一致"
        : "困难档按时限搜索，只核对重放和进度",
    );
    await shot("MuMu-" + name + "人机");
    await phone.cdp("Page.navigate", {
      url: "https://appassets.androidplatform.net/",
    });
    await phone.wait(4000);
  }
} finally {
  try {
    if (await phone.js('location.pathname !== "/"')) {
      await phone.cdp("Page.navigate", {
        url: "https://appassets.androidplatform.net/",
      });
      await phone.wait(4000);
    }
    for (const id of ids) {
      await page(async (id) => {
        await window.nomadDeleteSave(id);
        localStorage.removeItem("nomad:seat:" + id);
        for (const k of Object.keys(localStorage)) {
          if (
            k.startsWith("nomad:slot-note:" + id + ":") ||
            k.startsWith("nomad:alias66:" + id + ":")
          )
            localStorage.removeItem(k);
        }
      }, id);
    }
    await page((pref) => {
      for (const [k, v] of Object.entries(pref)) {
        if (v == null) localStorage.removeItem(k);
        else localStorage.setItem(k, v);
      }
    }, pref);
    await phone.wait(5000);
    assert.deepEqual(await phone.rooms({}), original);
    console.log("✓ 临时局已清理，原存档列表一致");
  } finally {
    phone.close();
  }
}
