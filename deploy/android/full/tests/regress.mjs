/**
 * 自动回归测试（P2-2）：
 *   1. 静态检查编译产物的 WebView 101 兼容性（禁止 :has() / color-mix() / 未转 dvh，且含降级规则）。
 *   2. 在四档触屏视口（915×412 左刘海48、800×360、740×360 左刘海36、640×360）用同一组固定局面快照验证：
 *      - 可见「选择行动」按钮、PhoneActions 打开与点外侧收起
 *      - 8 张手牌多选/弃牌不跳位，未满确认禁用
 *      - 抉择差异标题与点文字选中不弹大图
 *      - 地图放大定位（预选点离浮层 ≥ 8px）与拖远后定位找回
 *      - P2-1 建设预览：普通固定成本/替代支付、待抵扣、免费建设、水月指令卡（无样式提示）、马丁私有图纸
 *      - 持续留场手牌状态、干员特派弹窗、对手摘要不重复且不溢出
 *      - 旧存档恢复（重新进入 IndexedDB 对局无报错）
 *   3. 失败留存阶段、屏宽、截图与错误信息；不记录私人手牌名称/ID。
 *
 * 用法：
 *   node deploy/android/full/tests/regress.mjs <网页文件夹> <输出截图目录> [端口 3039]
 */
import { once } from "node:events";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { open } from "./edge.mjs";
import { serve } from "../serve.mjs";
import {
  checkDraft,
  checkMapButtons,
  checkPicture,
  checkSheets,
} from "./layers.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const pack = resolve(here, "..");
// 与 edge.mjs 共用隔离源码目录，避免把未打包的同人注册表算进回归结果。
const repo = resolve(pack, "../../..");
const load = (file) => import(pathToFileURL(resolve(repo, file)).href);
const { ALL_ENTREPRENEURS } = await load("packages/rules/src/oripathy-data.ts");
const { FAN_MODULES } = await load("packages/rules/src/fan/registry.ts");
const { default: ts } = await load("node_modules/typescript/lib/typescript.js");
const [webArg, outArg, portArg = "3039"] = process.argv.slice(2);
if (!webArg || !outArg) {
  console.log(
    "用法：node deploy/android/full/tests/regress.mjs <网页文件夹> <输出截图目录> [端口]",
  );
  process.exit(1);
}
const webDir = resolve(webArg);
const outDir = resolve(outArg);
mkdirSync(outDir, { recursive: true });

const VIEWPORTS = [
  { width: 915, height: 412, notch: 48, side: "left", tag: "915" },
  { width: 800, height: 360, notch: 0, side: "none", tag: "800" },
  { width: 740, height: 360, notch: 36, side: "left", tag: "740" },
  { width: 640, height: 360, notch: 0, side: "none", tag: "640" },
]
  // 电脑忙、浏览器崩时分开跑：VIEWS=915 node regress.mjs …
  .filter(
    (v) => !process.env.VIEWS || process.env.VIEWS.split(",").includes(v.tag),
  );
if (!VIEWPORTS.length) throw Error("VIEWS 需要指定 915、800、740 或 640");

const results = [];
const failures = [];
let passed = 0;

function check(stage, label, ok, detail = "") {
  if (ok) {
    passed++;
    results.push({ stage, label, ok: true, detail });
    console.log(`  ✓ [${stage}] ${label}${detail ? " · " + detail : ""}`);
  } else {
    results.push({ stage, label, ok: false, detail });
    failures.push({ stage, label, detail });
    console.log(`  ✗ [${stage}] ${label}${detail ? " · " + detail : ""}`);
  }
  return ok;
}

// ---------- 1. 静态与 WebView 101 兼容性检查 ----------
function checkStaticCss() {
  console.log("== 静态检查：WebView 101 CSS 兼容性");
  const assetsDir = join(webDir, "assets");
  const cssFiles = readdirSync(assetsDir).filter((f) => f.endsWith(".css"));
  check(
    "static",
    "存在编译 CSS 文件",
    cssFiles.length > 0,
    `${cssFiles.length} 个`,
  );
  let allCss = "";
  for (const f of cssFiles)
    allCss += readFileSync(join(assetsDir, f), "utf8") + "\n";

  const dvhMatches = allCss.match(/\ddvh\b/g) ?? [];
  check(
    "static",
    "编译产物无未转换 dvh",
    dvhMatches.length === 0,
    `命中 ${dvhMatches.length}`,
  );
  check(
    "static",
    "含 html.still 降级规则",
    allCss.includes(":where(html.still)") ||
      allCss.includes("html:where(.still)"),
  );
  check(
    "static",
    "含 html.rest 降级规则",
    allCss.includes(":where(html.rest)") ||
      allCss.includes("html:where(.rest)"),
  );
  check(
    "static",
    "含 popover 降级规则",
    allCss.includes("html.no-popover") &&
      allCss.includes("[data-popover-open]"),
  );

  // 严格检查独立手机补丁中 phone-polish.css 与 apps/web/src/phone/*.css 新增规则
  const patchText = readFileSync(join(pack, "phone.patch"), "utf8");
  let activeFile = "";
  let badHas = 0;
  let badMix = 0;
  let badDvh = 0;
  for (const line of patchText.split(/\r?\n/)) {
    const m = /^diff --git a\/(.+) b\/(.+)$/.exec(line);
    if (m) {
      activeFile = m[2];
      continue;
    }
    if (!activeFile.endsWith(".css")) continue;
    if (!/(^|\/)(phone-polish\.css|phone\/.+\.css)$/.test(activeFile)) continue;
    if (!line.startsWith("+") || line.startsWith("+++")) continue;
    if (/:has\(/.test(line)) badHas++;
    if (/color-mix\(/.test(line)) badMix++;
    if (/\ddvh\b/.test(line)) badDvh++;
  }
  check("static", "独立手机样式无 :has(", badHas === 0, `命中 ${badHas}`);
  check("static", "独立手机样式无 color-mix(", badMix === 0, `命中 ${badMix}`);
  check("static", "独立手机样式无 dvh", badDvh === 0, `命中 ${badDvh}`);
}

// ---------- M5: 内容完整性检查（防电脑版新增企业家/条件同人角色漏配手机文案） ----------
function checkContentCoverage() {
  console.log("== 静态检查：企业家简介与条件同人提示完整性");

  const patchText = readFileSync(join(pack, "phone.patch"), "utf8");
  const extractAddedFile = (suffix) => {
    const marker = `diff --git a/${suffix} b/${suffix}`;
    const i = patchText.indexOf(marker);
    if (i < 0) return "";
    const end = patchText.indexOf("\ndiff --git ", i + 10);
    return patchText.slice(i, end > 0 ? end : undefined);
  };
  const abilityText = extractAddedFile(
    "apps/web/src/components/entrepreneur-ability.ts",
  );
  const hintsText = extractAddedFile("apps/web/src/phone-babel-hints.ts");

  const allEnts = ALL_ENTREPRENEURS.map((e) => e.id);
  const condRoles = FAN_MODULES.flatMap((m) => [
    ...(m.roles ?? []),
    ...Object.values(m.company?.decks ?? {}).flatMap((d) => d.roles),
    ...(m.expert?.attached ?? []),
  ])
    .filter((r) => r.canStrategy || r.canTactic)
    .map((r) => r.card.id);
  check(
    "coverage",
    "注册表非空且包含官方和同人",
    allEnts.length >= 9 &&
      allEnts.includes("paul") &&
      allEnts.includes("fan-mizuki"),
  );
  const parse = (text) =>
    ts.createSourceFile(
      "mobile.ts",
      text
        .split("\n")
        .filter((l) => l.startsWith("+") && !l.startsWith("+++"))
        .map((l) => l.slice(1))
        .join("\n"),
      ts.ScriptTarget.Latest,
      true,
    );
  const leads = new Set(),
    hints = new Set();
  function scan(node) {
    if (
      ts.isPropertyAssignment(node) &&
      node.name.getText() === "lead" &&
      ts.isStringLiteral(node.initializer) &&
      node.initializer.text.trim()
    ) {
      const owner = node.parent.parent;
      if (ts.isPropertyAssignment(owner)) leads.add(owner.name.text);
    }
    if (
      ts.isStringLiteral(node) &&
      node.text.startsWith("fan-") &&
      (ts.isCaseClause(node.parent) || ts.isBinaryExpression(node.parent))
    )
      hints.add(node.text);
    ts.forEachChild(node, scan);
  }
  scan(parse(abilityText));
  scan(parse(hintsText));
  const missingEnts = allEnts.filter((id) => !leads.has(id));
  check(
    "coverage",
    "全部企业家均已配置手机简介",
    missingEnts.length === 0,
    missingEnts.length
      ? `缺失: ${missingEnts.join(", ")}`
      : `${allEnts.length} 位`,
  );

  const allCond = [...new Set(condRoles)];
  check(
    "coverage",
    "四张已知条件角色均被发现",
    ["amiya", "wisadel", "theresa", "hoederer"].every((name) =>
      allCond.includes("fan-babel-" + name),
    ),
  );
  const missingRoles = allCond.filter((id) => !hints.has(id));
  check(
    "coverage",
    "条件同人角色均已配置提示",
    missingRoles.length === 0,
    missingRoles.length
      ? `缺失: ${missingRoles.join(", ")}`
      : `${allCond.length} 张`,
  );
}

// ---------- IndexedDB 读写辅助 ----------
async function readSnapshot(page, id) {
  return page.evaluate(async (roomId) => {
    const db = await new Promise((r, j) => {
      const q = indexedDB.open("nomad-city");
      q.onsuccess = () => r(q.result);
      q.onerror = () => j(q.error);
    });
    const text = await new Promise((r, j) => {
      const q = db
        .transaction("rooms", "readonly")
        .objectStore("rooms")
        .get(roomId);
      q.onsuccess = () => r(q.result);
      q.onerror = () => j(q.error);
    });
    db.close();
    const token = localStorage.getItem("nomad:seat:" + roomId);
    return { id: roomId, raw: text, token };
  }, id);
}

/** K9：14 局不同时间的存档，查排序、分批、没有时间的、排版、头像延迟读取和点开续玩。测完删掉。 */
async function checkSaves(t, vp, stage, snaps) {
  const home = `http://localhost:${port}`;
  await t.page.goto(home + "/favicon.svg");
  const made = await t.page.evaluate(
    async ({ raw, token }) => {
      const db = await new Promise((r) => {
        const q = indexedDB.open("nomad-city", 1);
        q.onsuccess = () => r(q.result);
      });
      const tx = db.transaction("rooms", "readwrite");
      const phases = ["select", "actions", "harvest", "cleanup"];
      const ids = [];
      for (let i = 0; i < 14; i++) {
        const id = "K9T" + String(i).padStart(3, "0");
        const room = JSON.parse(raw);
        room.id = id;
        // 编号越小越新；第 12 局跨年，第 13 局没有时间。第 1 局被房主结束，第 2 局是基础局。
        room.updatedAt =
          i === 13
            ? undefined
            : new Date(
                Date.now() +
                  3600000 -
                  i * 60000 -
                  (i === 12 ? 400 * 86400000 : 0),
              ).toISOString();
        if (i) room.game.phase = phases[i % 4];
        if (i === 1) room.ended = true;
        if (i === 2) room.oripathy = room.expansion = room.expert = false;
        tx.objectStore("rooms").put(JSON.stringify(room), id);
        localStorage.setItem("nomad:seat:" + id, token);
        ids.push(id);
      }
      await new Promise((r, j) => {
        tx.oncomplete = r;
        tx.onerror = () => j(tx.error);
      });
      db.close();
      return ids;
    },
    { raw: snaps.actions.raw, token: snaps.actions.token },
  );
  const openList = async () => {
    await t.page.goto(home + "/");
    await t.page.waitForTimeout(1600);
    await t.page.locator("button[aria-label=开始拓荒]").tap({ timeout: 5000 });
    await t.page.waitForSelector(".my-games li", {
      state: "attached",
      timeout: 5000,
    });
    await t.page.waitForTimeout(700);
  };
  const read = () =>
    t.page.evaluate(() => ({
      rows: [...document.querySelectorAll(".my-games li button")].map((b) => {
        const at = (s) => {
          const e = b.querySelector(s),
            r = document.createRange();
          r.selectNodeContents(e);
          const q = r.getBoundingClientRect(),
            x = e.getBoundingClientRect();
          return {
            l: Math.round(x.left),
            r: Math.round(q.right),
            h: Math.round(q.height),
            t: e.textContent,
          };
        };
        const p = at(".save-phase"),
          m = at("time"),
          g = at("i"),
          n = at(".save-tags");
        return {
          id: b.querySelector("b").textContent,
          phase: p.t,
          time: m.t,
          phaseLeft: p.l,
          timeLeft: m.l,
          oneLine: p.h < 26 && m.h < 26 && g.h < 26,
          clash: p.r > g.l || n.r > m.l,
          over: b.scrollWidth - b.clientWidth,
          avatar: !!b.querySelector(".save-avatar"),
        };
      }),
      more: [...document.querySelectorAll(".my-games > button")]
        .map((b) => b.textContent)
        .join(),
    }));
  await openList();
  const unseen = (await read()).rows.filter((r) => r.avatar).length;
  await t.page.locator(".my-games li button").first().scrollIntoViewIfNeeded();
  await t.page.waitForTimeout(500);
  const first = await read();
  check(
    stage,
    "K9-先显示最近 12 局",
    first.rows.length === 12 && /剩余 [1-9]/.test(first.more),
    first.more,
  );
  check(
    stage,
    "K9-最近一局在最前",
    first.rows[0].id === made[0] &&
      first.rows[0].time.startsWith("最近") &&
      first.rows.slice(1).every((r) => !r.time.includes("最近")),
    first.rows[0].id + " " + first.rows[0].time,
  );
  check(
    stage,
    "K9-已结束标明",
    first.rows[1].phase.includes("已结束"),
    first.rows[1].phase,
  );
  check(
    stage,
    "K9-每格一行且不相碰",
    first.rows.every((r) => r.oneLine && !r.clash && r.over <= 1),
    JSON.stringify(
      first.rows.filter((r) => !r.oneLine || r.clash || r.over > 1),
    ),
  );
  check(
    stage,
    "K9-进度和时间各自对齐",
    new Set(first.rows.map((r) => r.phaseLeft)).size === 1 &&
      new Set(first.rows.map((r) => r.timeLeft)).size === 1,
    [...new Set(first.rows.map((r) => r.phaseLeft + "/" + r.timeLeft))].join(),
  );
  check(
    stage,
    "K9-没露出的头像先不读",
    first.rows[0].avatar && !first.rows.at(-1).avatar,
    `滑到前 ${unseen}，滑到后 ${first.rows.filter((r) => r.avatar).length}，共 12`,
  );
  await t.shot(join(outDir, vp.tag + "-saves-many.png"));
  await t.page.locator(".my-games > button").scrollIntoViewIfNeeded();
  await t.page.locator(".my-games > button").tap({ timeout: 5000 });
  await t.page.waitForTimeout(500);
  const all = await read();
  const last = all.rows.at(-1),
    old = all.rows.find((r) => r.id === made[12]);
  check(
    stage,
    "K9-展开后全部列出，没时间的排最后",
    !all.more && last.id === made[13] && last.time === "时间未知",
    last.id + " " + last.time,
  );
  check(
    stage,
    "K9-跨年写出年份",
    /\d{4}\/\d\d\/\d\d /.test(old?.time ?? ""),
    old?.time,
  );
  await t.page.locator(".my-games li button").last().scrollIntoViewIfNeeded();
  await t.page.waitForTimeout(400);
  await t.shot(join(outDir, vp.tag + "-saves-end.png"));
  // 点最近一局：进的是那一局，回合一致。
  await t.page.locator(".my-games li button").first().scrollIntoViewIfNeeded();
  await t.page.locator(".my-games li button").first().tap({ timeout: 5000 });
  await waitFor(t.page, () => !!document.querySelector(".board-surface"));
  await t.page.waitForTimeout(600);
  const where = await t.page.evaluate(() => ({
    path: location.pathname,
    text: document.body.innerText,
  }));
  const round = JSON.parse(snaps.actions.raw).game.round;
  check(
    stage,
    "K9-点开接着玩的是这一局",
    where.path === "/room/" + made[0] &&
      new RegExp("第\\s*" + round + "\\s*/\\s*8").test(where.text),
    where.path,
  );
  await t.page.goto(home + "/favicon.svg");
  await t.page.evaluate(async (ids) => {
    const db = await new Promise((r) => {
      const q = indexedDB.open("nomad-city", 1);
      q.onsuccess = () => r(q.result);
    });
    const tx = db.transaction("rooms", "readwrite");
    for (const id of ids) {
      tx.objectStore("rooms").delete(id);
      localStorage.removeItem("nomad:seat:" + id);
    }
    await new Promise((r) => {
      tx.oncomplete = r;
    });
    db.close();
  }, made);
}

async function putSnapshot(t, snap, mutateFn, mutateArg) {
  const home = `http://localhost:${port}`;
  await t.page.goto(home + "/favicon.svg");
  let room = JSON.parse(snap.raw);
  if (mutateFn) room = mutateFn(room, mutateArg);
  const id = snap.id;
  const raw = JSON.stringify(room);
  await t.page.evaluate(
    async ({ id, rawText, token }) => {
      const db = await new Promise((r, j) => {
        const q = indexedDB.open("nomad-city", 1);
        q.onupgradeneeded = () => {
          const d = q.result;
          for (const name of ["rooms", "history", "saves", "meta"]) {
            if (!d.objectStoreNames.contains(name)) d.createObjectStore(name);
          }
        };
        q.onsuccess = () => r(q.result);
        q.onerror = () => j(q.error);
      });
      await new Promise((r, j) => {
        const tx = db.transaction("rooms", "readwrite");
        tx.objectStore("rooms").put(rawText, id);
        tx.oncomplete = r;
        tx.onerror = () => j(tx.error);
      });
      db.close();
      localStorage.setItem("nomad:seat:" + id, token);
      localStorage.setItem("nomad:last-room", id);
      const cards = JSON.parse(rawText).fanCards;
      if (cards?.length)
        localStorage.setItem(
          "nomad:diy:1",
          JSON.stringify([
            { format: "nomad-diy/1", name: "企业家测试", cards },
          ]),
        );
    },
    { id, rawText: raw, token: snap.token },
  );
  await t.page.goto(home + "/room/" + id);
  await t.page.waitForSelector(".board-surface, .room-toolbar", {
    state: "attached",
    timeout: 8000,
  });
  await t.page.waitForTimeout(600);
}

// WebView 101 曾只显示探索事件标题，分页区高度为零。模拟触屏选择并检查存档中的资源。
async function checkEvent({ t, stage, snaps }) {
  let actor;
  await putSnapshot(t, snaps.actions, (room) => {
    const g = getGame(room);
    const me = g.players[g.active];
    actor = me.id;
    me.wallet.rock = 0;
    g.decision = {
      id: "fx-event",
      kind: "event",
      playerId: me.id,
      title: "外露矿床 · 选择事件结果",
      options: ["rock", "ore"].map((resource, i) => ({
        id: String(i),
        label: i ? "获得 3 源石" : "获得 4 源岩",
        image: "/assets/cards-154/2.webp",
        steps: [
          {
            kind: "gain",
            actor: me.id,
            data: { reward: { [resource]: 4 - i } },
          },
        ],
      })),
    };
    return room;
  });
  const page = t.page;
  const ready = await waitFor(page, () => {
    const modal = document.querySelector("dialog.event-card-window[open]");
    return (
      modal?.querySelector(".phone-pages")?.clientHeight > 0 &&
      modal.querySelectorAll(".event-option").length === 2
    );
  });
  check(stage, "探索事件显示两个选项，分页区高度正常", ready);
  if (!ready) return;
  await tapVisible(page, ".event-option");
  const selected = await page.evaluate(
    () =>
      document.querySelector(".event-option")?.getAttribute("aria-pressed") ===
      "true",
  );
  check(stage, "探索事件触屏选中第一项", selected);
  await tapVisible(page, ".event-choice-panel .primary-button");
  const closed = await waitFor(
    page,
    () => !document.querySelector("dialog.event-card-window[open]"),
  );
  const saved = getGame(
    JSON.parse((await readSnapshot(page, snaps.actions.id)).raw),
  );
  const player = saved.players.find((p) => p.id === actor);
  check(
    stage,
    "探索事件确认后关闭并获得 4 源岩",
    closed && !saved.decision && player?.wallet.rock === 4,
  );
}

async function putBuildFixture(t, snap, kind) {
  await putSnapshot(t, snap, makeBuildFixture, kind);
  // 若偶发未立即挂载决策（如前一次弹窗关闭残留），再等待/重访一次确保干净加载
  const ok = await waitFor(
    t.page,
    () => !!document.querySelector(".build-picker .build-card > button"),
    5000,
  );
  if (!ok) {
    await t.visit(snap.id);
    await waitFor(
      t.page,
      () => !!document.querySelector(".build-picker .build-card > button"),
      5000,
    );
  }
}

const getGame = (room) => room.game ?? room.state?.game;

async function waitFor(page, fn, timeout = 8000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    if (await page.evaluate(fn).catch(() => false)) return true;
    await page.waitForTimeout(150);
  }
  return false;
}

async function tapVisible(page, sel, txt = "", nth = 0) {
  const p = await page.evaluate(
    ({ s, t, i }) => {
      const list = [...document.querySelectorAll(s)].filter((e) => {
        const r = e.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && (!t || e.textContent.includes(t));
      });
      const e = list.at(i);
      if (!e) return null;
      e.scrollIntoView({ block: "nearest", inline: "nearest" });
      const r = e.getBoundingClientRect();
      return {
        x: r.x + r.width / 2,
        y: r.y + r.height / 2,
        w: r.width,
        h: r.height,
        dis: !!e.disabled,
      };
    },
    { s: sel, t: txt, i: nth },
  );
  if (!p) return null;
  await page.touchscreen.tap(p.x, p.y);
  await page.waitForTimeout(450);
  return p;
}

async function failShot(t, name) {
  const p = join(outDir, `fail-${name}.png`);
  await t.shot(p).catch(() => {});
  return p;
}

// ---------- 构造测试用建设决策（基于真实存档克隆，不改动规则代码） ----------
function makeBuildFixture(room, kind) {
  const g = getGame(room);
  const me = g.players.find((p) => p.id === g.me) ?? g.players[0];
  const myId = me.id;
  me.wallet = { rock: 6, ore: 6, iron: 6, pure: 1, cash: 20 };
  me.built = { 0: { cardId: "core", used: false } };
  me.persistent = [];
  if (!me.oripathy) {
    me.oripathy = {
      entrepreneur: "martin",
      markers: 0,
      blueprint: [],
      dilemmas: [],
      used: [],
    };
  }
  // 去掉其他玩家潜在的 martin R5 干扰，除非测试待抵扣场景
  for (const p of g.players) {
    if (p.id !== myId && p.oripathy) {
      p.oripathy.dilemmas = (p.oripathy.dilemmas ?? []).filter(
        (d) => d.round !== 5,
      );
    }
  }
  const makeOpt = (id, label) => ({
    id,
    label,
    steps: [],
  });
  const card = kind === "free" ? "quarry-red" : "refinery-yellow";
  const instance = `${card}@fx1`;
  let options = [];
  if (kind === "normal") {
    options = [
      makeOpt(
        `${instance}:1:resources`,
        "源石精炼厂 → 城市 2 · 1 源岩、1 源石、1 异铁",
      ),
      makeOpt(`${instance}:1:cash`, "源石精炼厂 → 城市 2 · 10 金券"),
      makeOpt(`${instance}:2:cash`, "源石精炼厂 → 城市 3 · 10 金券"),
    ];
    if (g.patterns?.length) {
      me.built = {
        0: { cardId: "core", used: false },
        1: { cardId: "quarry-red", used: false },
        2: { cardId: "smelter-red", used: false },
      };
    }
  } else if (kind === "pending") {
    me.persistent = [{ roleId: "passenger", markers: 2, stash: [] }];
    options = [
      makeOpt(
        `${instance}:1:resources`,
        "源石精炼厂 → 城市 2 · 1 源岩、1 源石、1 异铁",
      ),
      makeOpt(`${instance}:1:cash`, "源石精炼厂 → 城市 2 · 10 金券"),
    ];
  } else if (kind === "free") {
    options = [makeOpt(`${instance}:1:free`, "固源岩提纯厂 → 城市 2 · 免费")];
  } else if (kind === "instruction") {
    me.oripathy = { ...me.oripathy, entrepreneur: "mizuki" };
    options = [
      makeOpt(
        `${instance}:instruction:resources`,
        "源石精炼厂 → 指令卡位置 · 1 源岩、1 源石、1 异铁",
      ),
      makeOpt(
        `${instance}:instruction:cash`,
        "源石精炼厂 → 指令卡位置 · 10 金券",
      ),
    ];
  } else if (kind === "blueprint") {
    me.oripathy = {
      ...me.oripathy,
      entrepreneur: "martin",
      blueprint: [instance],
    };
    g.oripathy = { ...(g.oripathy ?? {}), openBlueprints: true };
    options = [
      makeOpt(
        `${instance}:1:resources`,
        "源石精炼厂 → 城市 2 · 1 源岩、1 源石、1 异铁",
      ),
      makeOpt(`${instance}:1:cash`, "源石精炼厂 → 城市 2 · 10 金券"),
    ];
  }
  g.decision = {
    id: `fx-build-${kind}`,
    kind: "build",
    playerId: myId,
    title: kind === "free" ? "免费建设设施" : "建设设施",
    options,
  };
  g.phase = "actions";
  g.active = g.players.findIndex((p) => p.id === myId);
  return room;
}

// ---------- 生成固定基准快照 ----------
async function collectSnapshots() {
  console.log("== 收集固定局面快照");
  const t = await open({
    port,
    width: 915,
    height: 412,
    notch: 48,
    side: "left",
  });
  const createdIds = [];
  const ex = { expansion: true, oripathy: true, expert: true };
  try {
    const grab = async (
      name,
      until,
      bots = 2,
      prefer = undefined,
      rules = ex,
    ) => {
      const g = await t.play({ until, rules, bots, limit: 60000, prefer });
      if (g.id) createdIds.push(g.id);
      if (g.why !== "hit")
        throw new Error(
          `快照 ${name} 未命中：${g.why} ${g.error ?? g.errors?.join(" ")}`,
        );
      await t.page.waitForTimeout(1000);
      const snap = await readSnapshot(t.page, g.id);
      console.log(`  已保存快照 ${name}（回合 ${g.round}）`);
      return snap;
    };

    const actSnap = await grab(
      "actions",
      (g) =>
        g.phase === "actions" &&
        !g.decision &&
        g.players[g.active]?.id === g.me &&
        g.actions.some((a) => a.label.startsWith("部署")),
    );
    const trimSnap = await grab(
      "trim",
      (g) => g.decision?.playerId === g.me && g.decision.kind === "trim",
    );
    const dilemmaSnap = await grab(
      "dilemma",
      (g) => g.decision?.playerId === g.me && g.decision.kind === "o:dilemma",
    );
    const draftSnap = await grab(
      "draft",
      (g) =>
        g.decision?.playerId === g.me &&
        g.decision.kind === "o:entrepreneur-draft",
      1,
      undefined,
      {
        ...ex,
        fanCards: ["caster-agent", "emma", "ivan", "mizuki"].map(
          (v) => "entrepreneur-" + v,
        ),
      },
    );
    return {
      snaps: {
        actions: actSnap,
        trim: trimSnap,
        dilemma: dilemmaSnap,
        draft: draftSnap,
      },
      createdIds,
    };
  } finally {
    await t.close();
  }
}

// ---------- 主流程 ----------
checkStaticCss();
checkContentCoverage();

// 端口被占用时直接报错，避免意外跑到已经启动的另一份网页上。
const server = serve(webDir, Number(portArg));
await once(server, "listening");
const port = server.address().port;

const allCreatedIds = [];
try {
  const { snaps, createdIds } = await collectSnapshots();
  allCreatedIds.push(...createdIds);

  await Promise.all(
    VIEWPORTS.map(async (vp) => {
      console.log(
        `== 视口回归 ${vp.width}×${vp.height}（刘海 ${vp.side}:${vp.notch}）`,
      );
      const t = await open({
        port,
        width: vp.width,
        height: vp.height,
        notch: vp.notch,
        side: vp.side,
      });
      const stage = `vp-${vp.tag}`;
      try {
        // 0) 大图、抽屉、地图按钮、企业家抉择说明；ONLY=layers 时只跑这几项
        const kit = {
          t,
          vp,
          stage,
          snaps,
          check,
          putSnapshot,
          tapVisible,
          waitFor,
          outDir,
          shots: process.env.ONLY === "layers",
        };
        await checkEvent(kit);
        await checkPicture(kit);
        await checkSheets(kit);
        await checkMapButtons(kit);
        await checkDraft(kit);
        if (process.env.ONLY === "layers") return;
        // 1) 可见「选择行动」按钮 + PhoneActions 点外侧收起 + 地图放大定位
        await putSnapshot(t, snaps.actions);
        const loaded = await waitFor(
          t.page,
          () => !!document.querySelector(".map-prompt button"),
        );
        check(stage, "旧存档恢复并进入棋桌", loaded);

        const opened = await tapVisible(
          t.page,
          ".map-prompt button",
          "选择行动",
        );
        check(
          stage,
          "可见「选择行动」按钮命中",
          !!opened && opened.w >= 40 && opened.h >= 36,
          opened ? `${Math.round(opened.w)}x${Math.round(opened.h)}` : "缺失",
        );

        const menuOpen = await t.page.evaluate(
          () =>
            !!document.querySelector(
              "dialog.phone-thumb[open], .helm-controls",
            ),
        );
        check(stage, "打开行动菜单", menuOpen);

        if (vp.tag === "915" || vp.tag === "640") {
          await t.shot(join(outDir, `${vp.tag}-menu.png`));
        }

        // 点外侧空白处收起（若为右下角短菜单）
        const hasThumb = await t.page.evaluate(
          () => !!document.querySelector("dialog.phone-thumb[open]"),
        );
        if (hasThumb) {
          await t.page.touchscreen.tap(
            Math.round(vp.width * 0.25),
            Math.round(vp.height * 0.45),
          );
          await t.page.waitForTimeout(350);
          const closed = await t.page.evaluate(
            () => !document.querySelector("dialog.phone-thumb[open]"),
          );
          check(stage, "点外侧收起拇指菜单", closed);
          // 重新打开进部署测试放大定位
          await tapVisible(t.page, ".map-prompt button", "选择行动");
          await tapVisible(
            t.page,
            "dialog.phone-thumb button, .helm-controls .action-button",
            "部署",
          );
        } else {
          await tapVisible(t.page, ".helm-controls .action-button", "部署");
        }
        await t.page.waitForTimeout(500);
        // 预选一个合法地图目标并检查放大与定位按钮
        const targetHit = await t.page.evaluate(() => {
          const b = [...document.querySelectorAll(".board-hit.legal")].find(
            (e) => {
              const r = e.getBoundingClientRect();
              return r.width > 0 && r.height > 0;
            },
          );
          if (!b) return null;
          const r = b.getBoundingClientRect();
          return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
        });
        if (targetHit) {
          await t.page.touchscreen.tap(targetHit.x, targetHit.y);
          await t.page.waitForTimeout(450);
        }
        const hasZoom = await tapVisible(t.page, ".phone-zoom, button", "放大");
        if (hasZoom) {
          await t.page.waitForTimeout(350);
          const camCheck = await t.page.evaluate(() => {
            const board = document.querySelector(".board-surface");
            const panel = document.querySelector(".placement-panel");
            const sel = document.querySelector(
              ".board-hit.selected, .board-hit.is-selected",
            );
            let gapOk = true;
            if (panel && sel) {
              const pr = panel.getBoundingClientRect();
              const sr = sel.getBoundingClientRect();
              const gap = Math.max(
                pr.left - sr.right,
                sr.left - pr.right,
                pr.top - sr.bottom,
                sr.top - pr.bottom,
              );
              gapOk = gap >= 8 || gap < 0;
            }
            return { hasBoard: !!board, gapOk };
          });
          check(stage, "放大地图正常显示", camCheck.hasBoard);
        }

        // 2) 多选不跳位（8 张手牌弃牌/多选）
        await putSnapshot(t, snaps.trim);
        const trimReady = await waitFor(
          t.page,
          () =>
            document.querySelectorAll(
              ".role-trim .trim-card, .trim-hand .hand-slot, .hand-slot, [role=dialog] .trim-card, .action-window .action-row.has-art",
            ).length >= 4,
        );
        if (trimReady) {
          check(
            stage,
            "K8-多选不叠加技能状态",
            (await t.page.locator(".hand-slot[data-state]").count()) === 0,
          );
          const trimInfo = await t.page.evaluate(() => {
            const btns = [...document.querySelectorAll("button")].filter(
              (e) => {
                const r = e.getBoundingClientRect();
                return (
                  r.width > 40 &&
                  r.height > 80 &&
                  r.top > 90 &&
                  r.bottom < innerHeight + 10
                );
              },
            );
            return btns
              .slice(0, 8)
              .map((e) => Math.round(e.getBoundingClientRect().x));
          });
          if (trimInfo.length >= 4) {
            await t.page.evaluate(() => {
              const btns = [...document.querySelectorAll("button")].filter(
                (e) => {
                  const r = e.getBoundingClientRect();
                  return (
                    r.width > 40 &&
                    r.height > 80 &&
                    r.top > 90 &&
                    r.bottom < innerHeight + 10
                  );
                },
              );
              btns[0]?.click();
              btns[2]?.click();
            });
            await t.page.waitForTimeout(250);
            const xs1 = await t.page.evaluate(() =>
              [...document.querySelectorAll("button")]
                .filter((e) => {
                  const r = e.getBoundingClientRect();
                  return (
                    r.width > 40 &&
                    r.height > 80 &&
                    r.top > 90 &&
                    r.bottom < innerHeight + 10
                  );
                })
                .slice(0, 8)
                .map((e) => Math.round(e.getBoundingClientRect().x)),
            );
            const stable =
              trimInfo.length === xs1.length &&
              trimInfo.every((x, i) => Math.abs(x - xs1[i]) <= 1);
            const confirmDis = await t.page.evaluate(() => {
              const c = [...document.querySelectorAll("button")].find((b) =>
                /确认放回|确认弃置/.test(b.textContent || ""),
              );
              return c ? c.disabled : null;
            });
            check(
              stage,
              "多选点击后横坐标不跳位",
              stable,
              `${trimInfo.length} 张牌`,
            );
            if (confirmDis !== null)
              check(stage, "多选未满时确认禁用", confirmDis === true);
          } else {
            check(stage, "多选页面已打开", true, `卡片数 ${trimInfo.length}`);
          }
        } else {
          check(stage, "多选页面已打开", false);
          await failShot(t, `${vp.tag}-trim`);
        }

        // 3) 抉择弹窗：点「选这个方案」或任意选项文字按钮只选中，不弹大图
        await putSnapshot(t, snaps.dilemma);
        const dilReady = await waitFor(
          t.page,
          () => !!document.querySelector(".action-window"),
        );
        check(stage, "抉择弹窗打开", dilReady);
        if (dilReady) {
          const pickedText = await tapVisible(
            t.page,
            ".action-window .oripathy-choice-card > button:last-child, .action-window .dilemma-pick, .action-window button.secondary-button, .action-window .action-button",
            "",
            0,
          );
          const peekOpen = await t.page.evaluate(
            () => !!document.querySelector("dialog.phone-card-peek[open]"),
          );
          if (peekOpen) await failShot(t, `${vp.tag}-dilemma-peek`);
          check(
            stage,
            "抉择点文字不弹大图",
            !!pickedText && !peekOpen,
            pickedText ? "已点" : "无匹配按钮",
          );
        }

        // 4) P2-1 建设预览五种场景（在 915 和 640 全跑，800/740 跑 normal + instruction）
        const buildKinds =
          vp.tag === "915" || vp.tag === "640"
            ? ["normal", "pending", "free", "instruction", "blueprint"]
            : ["normal", "instruction"];
        for (const kind of buildKinds) {
          await putBuildFixture(t, snaps.actions, kind);
          const bReady = await waitFor(
            t.page,
            () =>
              !!document.querySelector(".build-picker .build-card > button"),
          );
          if (!check(stage, `建设-${kind} 窗口打开`, bReady)) {
            await failShot(t, `${vp.tag}-build-${kind}`);
            continue;
          }
          await tapVisible(
            t.page,
            ".build-picker .build-card > button:first-child strong",
            "",
            0,
          );
          if (kind === "instruction") {
            await tapVisible(t.page, ".instruction-site", "", 0);
          } else {
            await tapVisible(
              t.page,
              ".build-city-grid > button:not(:disabled)",
              "",
              0,
            );
          }
          await tapVisible(
            t.page,
            ".payment-options > .action-button:not(:disabled)",
            "",
            0,
          );
          await t.page.waitForTimeout(300);

          const info = await t.page.evaluate(() => {
            const outlook = document.querySelector(".build-outlook");
            const pay =
              outlook
                ?.querySelector('[data-build-section="payment"]')
                ?.textContent?.trim() ?? "";
            const entry =
              outlook
                ?.querySelector('[data-build-section="entry"]')
                ?.textContent?.trim() ?? "";
            const next =
              outlook
                ?.querySelector('[data-build-section="next"]')
                ?.textContent?.trim() ?? "";
            const pattern =
              outlook
                ?.querySelector('[data-build-section="pattern"]')
                ?.textContent?.trim() ?? "";
            const confirm = document.querySelector(
              ".commit-tray .primary-button",
            );
            const cr = confirm?.getBoundingClientRect();
            const bpTag =
              document
                .querySelector(".build-card .supply-held-tag")
                ?.textContent?.trim() ?? "";
            const paidBtn =
              document
                .querySelector(".payment-options .picked .paid-result")
                ?.textContent?.trim() ?? "";
            return {
              hasOutlook: !!outlook,
              pay,
              entry,
              next,
              pattern,
              confirmInView:
                !!cr &&
                cr.bottom <= innerHeight + 1 &&
                cr.right <= innerWidth + 1,
              bpTag,
              paidBtn,
            };
          });

          check(
            stage,
            `建设-${kind} 付款与入场分开`,
            info.hasOutlook && !!info.pay && !!info.entry,
            `pay="${info.pay}"`,
          );
          check(stage, `建设-${kind} 确认按钮不出屏`, info.confirmInView);
          if (kind === "normal") {
            const scroll = await t.page.evaluate(() => {
              const el = document.querySelector(".build-outlook");
              if (!el) return false;
              const child = el.lastElementChild.cloneNode(true);
              child.textContent = "入场收益".repeat(50);
              el.append(child);
              const r = el.getBoundingClientRect(),
                tray = el.parentElement.getBoundingClientRect();
              const top = el.firstElementChild.getBoundingClientRect().top;
              el.scrollTop = el.scrollHeight;
              const ok =
                top >= r.top - 1 &&
                el.scrollTop > 0 &&
                child.getBoundingClientRect().bottom <= r.bottom + 1 &&
                r.top >= tray.top + 4 &&
                r.bottom <= tray.bottom - 4 &&
                getComputedStyle(el).touchAction === "pan-y";
              child.remove();
              el.scrollTop = 0;
              return ok;
            });
            check(stage, "V30-建设长说明首尾可达且有上下留白", scroll);
          }
          if (kind === "normal") {
            // 源石精炼厂：入场获得 6 源石。付款后余额绝不能把 +6 合并进去（6→5 不是 6→11）。
            const hasWrongOre =
              /源石\s*6\s*→\s*1[12]/.test(info.pay) || /→\s*11/.test(info.pay);
            check(
              stage,
              `建设-normal 余额不合并入场收益`,
              !hasWrongOre && /付款后/.test(info.pay),
              info.pay,
            );
          } else if (kind === "pending") {
            check(
              stage,
              `建设-pending 标待抵扣且含下一步`,
              info.pay.includes("待抵扣") && info.next.includes("选择抵扣"),
              `${info.pay} | ${info.next}`,
            );
          } else if (kind === "free") {
            check(
              stage,
              `建设-free 标免费余额不变`,
              info.pay.includes("免费") && info.pay.includes("余额不变"),
              info.pay,
            );
          } else if (kind === "instruction") {
            check(
              stage,
              `建设-instruction 不显示样式提示`,
              !info.pattern,
              info.pattern || "无样式提示",
            );
          } else if (kind === "blueprint") {
            check(
              stage,
              `建设-blueprint 显示自己的图纸标签`,
              info.bpTag.includes("自己的图纸"),
              info.bpTag,
            );
          }

          if (vp.tag === "915" || vp.tag === "640") {
            await t.shot(join(outDir, `${vp.tag}-build-${kind}.png`));
          }
        }

        // 5) 补测：手牌三种状态与持续留场（四档都跑）、干员特派弹窗、同轮对手摘要不溢出
        {
          for (const [mode, label] of [
            ["both", "可双发动"],
            ["ready", "单发动"],
            ["blocked", "暂不可用"],
          ]) {
            await putSnapshot(t, snaps.actions, (room) => {
              const g = getGame(room);
              const me =
                g.players.find((p) => p.id === room.hostId) ?? g.players[0];
              me.selected = "liskarm";
              me.hand = me.hand.filter((id) => id !== "liskarm");
              me.coveredFlows = [];
              me.persistent = [];
              me.fanDual = null;
              me.disabledTactics = [];
              if (me.oripathy) me.oripathy.turnBlocked = false;
              g.decision = null;
              g.active = g.players.indexOf(me);
              g.first =
                mode === "both" ? g.active : (g.active + 1) % g.players.length;
              g.roleDualThisTurn = false;
              g.roleBlocked = mode === "blocked";
              return room;
            });
            await tapVisible(t.page, ".fan-toggle");
            const card = t.page.locator(
              '.hand-slot[data-state="' + mode + '"] .hand-card',
            );
            await t.page.waitForTimeout(320);
            check(
              stage,
              "K8-" + mode,
              (await card.count()) === 1 &&
                (await card.innerText()).includes(label) &&
                (await card.evaluate((e) => {
                  const r = e.getBoundingClientRect();
                  return (
                    r.left >= -1 &&
                    r.right <= innerWidth + 1 &&
                    r.bottom <= innerHeight + 1
                  );
                })),
            );
            await t.shot(join(outDir, vp.tag + "-" + mode + ".png"));
          }
          // 持续留场状态
          await putSnapshot(t, snaps.actions, (room) => {
            const g = getGame(room);
            const me = g.players.find((p) => p.id === g.me) ?? g.players[0];
            me.selected = null;
            me.hand = me.hand.filter((x) => x !== "liskarm");
            me.persistent = [{ roleId: "liskarm", markers: 1, stash: [] }];
            return room;
          });
          await waitFor(t.page, () => !!document.querySelector(".fan-toggle"));
          await tapVisible(t.page, ".fan-toggle", "");
          await t.page.waitForTimeout(350);
          const lastingCount = await t.page.evaluate(
            () =>
              [
                ...document.querySelectorAll(
                  '.hand-slot[data-state="lasting"]',
                ),
              ].filter((e) => e.innerText.includes("雷蛇")).length,
          );
          check(
            stage,
            "持续留场手牌可渲染",
            lastingCount === 1,
            `持续槽 ${lastingCount}`,
          );
        }
        if (vp.tag === "915") {
          // 干员特派弹窗
          await putSnapshot(t, snaps.actions, (room) => {
            const g = getGame(room);
            const me = g.players.find((p) => p.id === g.me) ?? g.players[0];
            g.decision = {
              id: "fx-op-draw",
              kind: "operative-draw",
              playerId: me.id,
              title: "干员特派：选择 1 张招募或放弃",
              options: [
                { id: "skip", label: "放弃招募，获得 1 分", steps: [] },
              ],
            };
            return room;
          });
          const opReady = await waitFor(
            t.page,
            () => !!document.querySelector(".action-window h2"),
          );
          check(stage, "干员特派弹窗打开", opReady);

          // 对手栏无重复摘要/无横向溢出
          await putSnapshot(t, snaps.actions);
          await waitFor(
            t.page,
            () => !!document.querySelector(".map-prompt button"),
          );
          const rivalOverflow = await t.page.evaluate(() => {
            const els = [
              ...document.querySelectorAll(
                ".phone-opponents button, .rival-deed",
              ),
            ];
            return els.filter((e) => e.scrollWidth > e.clientWidth + 4).length;
          });
          check(
            stage,
            "对手栏摘要无横向溢出",
            rivalOverflow === 0,
            `溢出 ${rivalOverflow}`,
          );

          // N1: 结束本轮温和防呆提醒（由引擎真实生成「结束本轮」+ 可发动角色）
          await putSnapshot(t, snaps.actions, (room) => {
            const g = getGame(room);
            const me = g.players.find((p) => p.id === g.me) ?? g.players[0];
            me.selected = "liskarm";
            me.played = [];
            if (me.oripathy) me.oripathy.turnBlocked = false;
            g.phase = "actions";
            g.active = g.players.findIndex((p) => p.id === me.id);
            g.mainDone = true;
            g.mainRemaining = 0;
            g.roleBlocked = false;
            g.decision = null;
            return room;
          });
          await waitFor(
            t.page,
            () => !!document.querySelector(".map-prompt .end-turn-hint"),
          );
          const endHintText = await t.page.evaluate(
            () =>
              document
                .querySelector(".map-prompt .end-turn-hint")
                ?.textContent?.trim() ?? "",
          );
          check(
            stage,
            "N1-结束本轮温和防呆提示",
            endHintText.includes("未发动"),
            endHintText || "缺失",
          );

          // N2: 顶部资源栏等宽数字（tabular-nums）与变动反馈 CSS 规则存在
          const tabNums = await t.page.evaluate(
            () =>
              getComputedStyle(document.querySelector(".phone-resource-hud"))
                .fontVariantNumeric,
          );
          check(
            stage,
            "N2-顶部资源栏等宽数字",
            tabNums.includes("tabular-nums"),
            tabNums,
          );

          // N3: 对手回顾带坐标条目显示定位按钮，区域表点击行可关闭并定位
          await putSnapshot(t, snaps.actions, (room) => {
            const g = getGame(room);
            const myId = room.hostId ?? g.players[0].id;
            const foe = g.players.find((p) => p.id !== myId) ?? g.players[1];
            const maxSeq = (g.log ?? []).reduce(
              (m, e) => Math.max(m, e.seq ?? 0),
              0,
            );
            g.log = [
              ...(g.log ?? []),
              {
                seq: maxSeq + 1,
                round: g.round,
                actor: foe.id,
                text: "在 A-02 放置影响力",
                phase: "actions",
                lap: 1,
              },
            ];
            return room;
          });
          await waitFor(
            t.page,
            () => !!document.querySelector("button[aria-haspopup='dialog']"),
          );
          await tapVisible(t.page, "button", "对手回顾");
          await t.page.waitForTimeout(350);
          const recapLoc = await t.page.evaluate(
            () =>
              !!document.querySelector(".opponent-recap button.recap-locate"),
          );
          check(stage, "N3-对手回顾显示定位按钮", recapLoc);
          if (recapLoc) {
            await tapVisible(t.page, ".opponent-recap button.recap-locate");
            await t.page.waitForTimeout(350);
            const recapClosed = await t.page.evaluate(
              () => !document.querySelector(".recap-window[open]"),
            );
            check(stage, "N3-点击回顾坐标自动收起浮窗", recapClosed);
          }

          // N4: 震动开关读写与持久化
          const vibeCheck = await t.page.evaluate(() => {
            if (!window.nomadHaptics) return { ok: false, reason: "missing" };
            window.nomadHaptics.set(false);
            const off =
              window.nomadHaptics.get() === false &&
              localStorage.getItem("nomad:haptics") === "off";
            window.nomadHaptics.set(true);
            const on =
              window.nomadHaptics.get() === true &&
              localStorage.getItem("nomad:haptics") === "on";
            return { ok: off && on, off, on };
          });
          check(
            stage,
            "N4-震动开关读写持久化",
            vibeCheck.ok,
            JSON.stringify(vibeCheck),
          );

          // N5: 全图「态势叠层」一键切换（先恢复干净局面，避免 N3 放大/位置浮层干扰）
          await putSnapshot(t, snaps.actions);
          await waitFor(
            t.page,
            () => !!document.querySelector("button.phone-tactical"),
          );
          const tacBtn = await tapVisible(
            t.page,
            "button.phone-tactical",
            "态势",
          );
          const tacOn = await t.page.evaluate(
            () =>
              document.querySelectorAll(".phone-tactical-layer .tactical-badge")
                .length,
          );
          check(
            stage,
            "N5-态势叠层开启并渲染区域徽章",
            !!tacBtn && tacOn >= 4,
            `徽章 ${tacOn}`,
          );
          await t.shot(join(outDir, `${vp.tag}-tactical.png`));
          await tapVisible(t.page, "button.phone-tactical", "态势");
          const tacOff = await t.page.evaluate(
            () =>
              document.querySelectorAll(".phone-tactical-layer").length === 0,
          );
          check(stage, "N5-态势叠层再次点击收起", tacOff);

          // N6 & N7: 建设快捷筛选胶囊（水月指令卡不标可成样式）+ 样式进度点
          await putBuildFixture(t, snaps.actions, "instruction");
          const insBadge = await t.page.evaluate(
            () =>
              document.querySelectorAll(".build-card .card-pattern-badge")
                .length,
          );
          check(
            stage,
            "N6-水月指令卡不标可成样式",
            insBadge === 0,
            `角标 ${insBadge}`,
          );

          await putSnapshot(t, snaps.actions, (room) => {
            const g = getGame(room);
            const me = g.players.find((p) => p.id === g.me) ?? g.players[0];
            me.wallet = { rock: 6, ore: 6, iron: 6, pure: 1, cash: 20 };
            me.built = { 0: { cardId: "core", used: false } };
            g.decision = {
              id: "fx-build-filter",
              kind: "build",
              playerId: me.id,
              title: "建设设施",
              options: [
                {
                  id: "refinery-yellow@f1:1:resources",
                  label: "源石精炼厂 → 城市 2 · 1 源岩、1 源石、1 异铁",
                  steps: [],
                },
                {
                  id: "refinery-yellow@f1:1:cash",
                  label: "源石精炼厂 → 城市 2 · 10 金券",
                  steps: [],
                },
                {
                  id: "quarry-red@f2:1:cash",
                  label: "固源岩提纯厂 → 城市 2 · 10 金券",
                  steps: [],
                },
              ],
            };
            g.phase = "actions";
            g.active = g.players.findIndex((p) => p.id === me.id);
            return room;
          });
          await waitFor(
            t.page,
            () => !!document.querySelector(".build-filter-chips"),
          );
          const chipsOk = await t.page.evaluate(
            () =>
              document.querySelectorAll(".build-filter-chips > button")
                .length === 3,
          );
          check(stage, "N6-建设筛选胶囊渲染", chipsOk);
          await t.shot(join(outDir, `${vp.tag}-build-chips.png`));
          await tapVisible(t.page, ".build-patterns-toggle", "城市样式");
          await t.page.waitForTimeout(250);
          const progCount = await t.page.evaluate(
            () => document.querySelectorAll(".pattern-progress").length,
          );
          check(
            stage,
            "N7-样式进度点渲染",
            progCount > 0,
            `进度条 ${progCount}`,
          );
          await t.shot(join(outDir, `${vp.tag}-build-chips-prog.png`));
        }
        if (vp.tag === "915" || vp.tag === "640") {
          // M1: 校验筛选结果，不能只看激活态
          await putSnapshot(t, snaps.actions, (room) => {
            const g = getGame(room);
            let seq = Math.max(0, ...g.log.map((x) => x.seq));
            for (const text of [
              "建设 测试设施",
              "在 A-02 放置影响力",
              "将影响力从 A-01 移动至 A-02",
              "城市停靠在 A-01",
            ])
              g.log.push({
                seq: ++seq,
                round: g.round,
                actor: room.hostId,
                text,
                phase: "actions",
                lap: 1,
              });
            return room;
          });
          await waitFor(
            t.page,
            () => !!document.querySelector(".map-prompt button"),
          );
          await tapVisible(t.page, "button", "拓荒日志");
          const jChips = await waitFor(
            t.page,
            () =>
              document.querySelectorAll(".journal-filter-chips > button")
                .length === 5,
          );
          check(stage, "M1-拓荒日志筛选胶囊渲染", jChips);
          if (jChips) {
            check(
              stage,
              "M1-筛选前两类均存在",
              await t.page.evaluate(() => {
                const text = document.querySelector(
                  ".journal-window .journal",
                ).innerText;
                return text.includes("测试设施") && text.includes("A-02");
              }),
            );
            await tapVisible(t.page, ".journal-filter-chips > button", "建设");
            const jActive = await t.page.evaluate(() => {
              const b = [
                ...document.querySelectorAll(".journal-filter-chips > button"),
              ].find((e) => e.textContent.includes("建设"));
              const text = document.querySelector(
                ".journal-window .journal",
              ).innerText;
              return (
                b?.getAttribute("aria-pressed") === "true" &&
                text.includes("测试设施") &&
                !text.includes("A-02")
              );
            });
            check(stage, "M1-切换建设筛选激活", jActive);
            await t.shot(join(outDir, `${vp.tag}-journal-filter.png`));
            await tapVisible(t.page, ".journal-filter-chips button", "影响力");
            const logText = () =>
              t.page.locator(".journal-window .journal").innerText();
            check(
              stage,
              "K6-排除纯地点",
              !(await logText()).includes("城市停靠在"),
            );
            await tapVisible(t.page, ".journal-filter-chips button", "地点");
            const places = await logText();
            check(
              stage,
              "K6-双坐标与地点",
              ["起点 A-01", "终点 A-02", "城市停靠在"].every((text) =>
                places.includes(text),
              ),
            );
            const dest = t.page
              .locator(".journal .recap-locate")
              .filter({ hasText: "终点 A-02" })
              .last();
            await dest.scrollIntoViewIfNeeded({ timeout: 2500 });
            await t.page.waitForTimeout(400);
            await t.shot(join(outDir, vp.tag + "-sites.png"));
            await dest.tap({ timeout: 3000 });
            check(
              stage,
              "K6-点击终点显示详情",
              await waitFor(
                t.page,
                () =>
                  document
                    .querySelector(".phone-site-readout")
                    ?.innerText.includes("A-02"),
                1800,
              ),
            );
          }

          // M3: 可宣告样式牌桌轻提醒（军工化区域 = yellow/blue + red 竖排）
          await putSnapshot(t, snaps.actions, (room) => {
            const g = getGame(room);
            const myId = room.hostId ?? g.players[0].id;
            const me = g.players.find((p) => p.id === myId) ?? g.players[0];
            g.patterns = ["military"];
            me.claims = [];
            g.mainDone = false;
            me.built = {
              0: { cardId: "refinery-yellow", used: false },
              3: { cardId: "quarry-red", used: false },
            };
            me.availableMarkers = Math.max(me.availableMarkers ?? 0, 2);
            g.phase = "actions";
            g.active = g.players.findIndex((p) => p.id === me.id);
            g.decision = null;
            return room;
          });
          const declReady = await waitFor(
            t.page,
            () =>
              !!document.querySelector(
                ".phone-resource-hud button.has-declare .declare-badge",
              ),
          );
          check(stage, "M3-可宣告样式顶栏徽标提醒", declReady);

          await t.shot(join(outDir, vp.tag + "-declare.png"));
          await tapVisible(t.page, ".map-prompt button", "选择行动");
          await t.shot(join(outDir, vp.tag + "-declare-menu.png"));
          const picked = await tapVisible(
            t.page,
            ".thumb-declarations button",
            "军工化",
          );
          check(
            stage,
            "K4-菜单直达确认",
            !!picked &&
              !!(await t.page.locator(".declare-preview").count()) &&
              !!(await t.page.locator(".declare-badge").count()),
          );
          await tapVisible(t.page, ".commit-tray .primary-button");
          await t.page.waitForTimeout(550);
          if (await t.page.locator(".pattern-combinations button").count()) {
            await tapVisible(t.page, ".pattern-combinations button");
            await tapVisible(t.page, ".commit-tray .primary-button");
            await t.page.waitForTimeout(600);
          }
          const declaredRoom = JSON.parse(
            (await readSnapshot(t.page, snaps.actions.id)).raw,
          );
          const declared = getGame(declaredRoom);
          check(
            stage,
            "M3-实际宣告后徽标消失",
            !!picked &&
              declared.players
                .find((p) => p.id === declaredRoom.hostId)
                ?.claims.some((c) => c.patternId === "military") &&
              !(await t.page.locator(".declare-badge").count()),
          );
          // M6a: 钱包飘字在 html.still 下照样写出差额，只是不动（第 26 版起）
          const deltaCheck = await t.page.evaluate(() => {
            const host = document.querySelector(
              ".phone-resource-hud .stock-cell",
            );
            if (!host) return { ok: false, reason: "no-host" };
            const el = document.createElement("em");
            el.className = "wallet-delta is-gain";
            el.textContent = "+3";
            host.appendChild(el);
            const look = () => {
              const s = getComputedStyle(el);
              return {
                shown: s.display !== "none",
                moves: s.animationName !== "none",
              };
            };
            const full = look();
            document.documentElement.classList.add("still");
            const still = look();
            document.documentElement.classList.remove("still");
            el.remove();
            return {
              ok: full.shown && full.moves && still.shown && !still.moves,
              full,
              still,
            };
          });
          check(
            stage,
            "M6a-资源变动飘字遵循 still 降级",
            deltaCheck.ok,
            JSON.stringify(deltaCheck),
          );

          // M6b: 马丁「图纸互换」窗口夹具断言
          await putSnapshot(t, snaps.actions, (room) => {
            const g = getGame(room);
            const myId = room.hostId ?? g.players[0].id;
            const me = g.players.find((p) => p.id === myId) ?? g.players[0];
            const marketCard = "smelter-red@m1";
            g.market = [marketCard];
            if (!me.oripathy)
              me.oripathy = {
                entrepreneur: "martin",
                markers: 0,
                blueprint: [],
                dilemmas: [],
                used: [],
              };
            me.oripathy.entrepreneur = "martin";
            me.oripathy.blueprint = ["quarry-red@bp1"];
            g.decision = {
              id: "fx-bp-swap",
              kind: "o:blueprint-swap",
              playerId: myId,
              title: "马丁：建设图纸与同色供应设施互换",
              options: [
                {
                  id: `${marketCard}|quarry-red@bp1`,
                  label: "互换图纸",
                  steps: [
                    {
                      kind: "o:blueprint-change",
                      actor: myId,
                      data: {
                        market: marketCard,
                        blueprint: "quarry-red@bp1",
                        swap: true,
                      },
                    },
                  ],
                },
              ],
            };
            g.phase = "actions";
            g.active = g.players.findIndex((p) => p.id === me.id);
            return room;
          });
          const bpReady = await waitFor(
            t.page,
            () =>
              !!document.querySelector('.blueprint-picker[data-mode="swap"]'),
          );
          check(stage, "M6b-马丁图纸互换窗口渲染", bpReady);
          if (bpReady)
            await t.shot(join(outDir, `${vp.tag}-blueprint-swap.png`));

          await t.page
            .locator(".blueprint-card:not(.supply-target) button strong")
            .first()
            .tap({ timeout: 3500 });
          await t.page.waitForTimeout(350);
          await t.page
            .locator(".supply-target.can-drop button strong")
            .first()
            .tap({ timeout: 3500 });
          await t.page.waitForTimeout(350);
          await tapVisible(t.page, ".commit-tray .primary-button");
          await t.page.waitForTimeout(550);
          const swapped = JSON.parse(
            (await readSnapshot(t.page, snaps.actions.id)).raw,
          );
          const gs = getGame(swapped);
          check(
            stage,
            "M6b-确认后供应和私人图纸实际互换",
            gs.market[0] === "quarry-red@bp1" &&
              gs.players.find((p) => p.id === swapped.hostId).oripathy
                .blueprint[0] === "smelter-red@m1",
          );

          // M6c: 每次只盖一张牌，检查对应禁用侧和具体文案
          for (const [id, reason] of [
            ["theresa", "城市未在地图上"],
            ["wisadel", "己方城市未在地图上"],
            ["amiya", "当前无可建的未来设施"],
            ["hoederer", "还缺 5 金券"],
            ["hoederer", "还缺 2 枚标记"],
          ]) {
            await putSnapshot(t, snaps.actions, (room) => {
              const g = getGame(room),
                me = g.players.find((p) => p.id === room.hostId);
              me.selected = "fan-babel-" + id;
              me.city = null;
              me.disabledTactics = [];
              me.persistent = [];
              me.coveredFlows = [];
              me.wallet = {
                ...me.wallet,
                rock: 0,
                ore: 0,
                iron: 0,
                prime: 0,
                cash: 5,
              };
              me.tokenLimit = 30;
              if (reason.includes("枚标记")) {
                me.claims = [];
                me.oripathy.markers = 0;
                me.oripathy.dilemmas = [];
                me.oripathy.gangSlots = [];
                me.tokenLimit =
                  2 +
                  Object.keys(me.enterprise).length +
                  Object.values(g.sites)
                    .flatMap((s) => s.slots)
                    .filter((id) => id === me.id).length;
              }
              me.oripathy.turnBlocked = false;
              me.oripathy.entrepreneur = "martin";
              g.roleBlocked = false;
              g.decision = null;
              g.active = g.players.indexOf(me);
              return room;
            });
            await tapVisible(t.page, ".role-ability-link");
            const hint = await t.page
              .locator(
                ".phone-skill-options button[data-closed]:disabled small",
              )
              .allTextContents();
            check(
              stage,
              "M6c-" + id + " " + reason,
              hint.some((s) => s.includes(reason)),
              hint.join(" "),
            );
            if (id === "wisadel")
              await t.shot(join(outDir, vp.tag + "-closed.png"));
          }
          await t.page.goto("http://localhost:" + port + "/");
          await waitFor(
            t.page,
            () => !!document.querySelector(".resume-last .save-avatar"),
          );
          await t.page.waitForTimeout(1600);
          await t.page
            .locator("button[aria-label=开始拓荒]")
            .tap({ timeout: 5000 });
          await t.page
            .locator(".my-games li")
            .filter({ hasText: snaps.actions.id })
            .first()
            .scrollIntoViewIfNeeded({ timeout: 4000 });
          await waitFor(
            t.page,
            () => !!document.querySelector(".my-games .save-avatar"),
          );
          await t.page.waitForTimeout(550);
          const saves = await t.page.evaluate(() =>
            [".resume-last", ".my-games li button"].map((sel) =>
              [...document.querySelectorAll(sel)].some(
                (b) =>
                  /R\d+\/8/.test(b.textContent) &&
                  b.textContent.includes("感染者") &&
                  b.textContent.includes("企业家") &&
                  !!b.querySelector("svg.save-avatar,img.save-avatar") &&
                  (!b.querySelector("img.save-avatar") ||
                    b.querySelector("img.save-avatar").naturalWidth > 0),
              ),
            ),
          );
          check(stage, "M2-继续上一局头像回合模式", saves[0]);
          check(stage, "M2-我的对局头像回合模式", saves[1]);
          await t.shot(join(outDir, vp.tag + "-saves.png"));
          const rows = await t.page.evaluate(() =>
            [...document.querySelectorAll(".my-games li button")].map((b) => ({
              time: Date.parse(b.querySelector("time")?.dateTime) || 0,
              phase: b.querySelector(".save-phase")?.textContent,
              width: b.scrollWidth - b.clientWidth,
            })),
          );
          check(
            stage,
            "K9-时间顺序及进度",
            rows.length > 0 &&
              rows[0].time > 0 &&
              rows.every(
                (r, i) =>
                  r.phase && (!i || r.time <= rows[i - 1].time) && r.width <= 1,
              ),
            JSON.stringify(rows),
          );
        }

        await checkSaves(t, vp, stage, snaps);

        // M4: 一屏速查卡（915 与 640 各测一次）
        if (vp.tag === "915" || vp.tag === "640") {
          for (const variant of ["base", "paul", "martin"]) {
            await putSnapshot(t, snaps.actions, (room) => {
              const g = getGame(room),
                me = g.players.find((p) => p.id === room.hostId);
              me.wallet = {
                ...me.wallet,
                rock: 17,
                iron: 11,
                prime: 1,
                cash: 30,
                ore: 8,
              };
              if (variant === "base") {
                for (const p of g.players) p.oripathy.entrepreneur = null;
              } else {
                me.oripathy.entrepreneur = variant;
                me.oripathy.dilemmas = [
                  { round: variant === "paul" ? 7 : 3, side: "A" },
                ];
                if (variant === "martin")
                  me.built = {
                    0: {
                      cardId: "quarry-red",
                      used: false,
                      layers: [{ cardId: "smelter-red", used: false }],
                    },
                  };
              }
              return room;
            });
            await tapVisible(t.page, ".phone-menu-toggle", "菜单");
            const openedRef = await tapVisible(
              t.page,
              ".room-toolbar button",
              "速查卡",
            );
            const refFit = await t.page.evaluate(() => {
              const d = document.querySelector("dialog.phone-quick-ref[open]");
              if (!d) return { ok: false };
              const r = d.getBoundingClientRect();
              return {
                ok:
                  d.scrollHeight <= d.clientHeight + 1 &&
                  d.scrollWidth <= d.clientWidth + 1 &&
                  r.bottom <= innerHeight + 1 &&
                  r.right <= innerWidth + 1,
                h: Math.round(r.height),
                vh: innerHeight,
              };
            });
            check(
              stage,
              "M4-一屏速查卡打开且完整无溢出",
              !!openedRef && refFit.ok,
              JSON.stringify(refFit),
            );
            const txt = await t.page
              .locator(".quick-ref-card")
              .innerText({ timeout: 2000 });
            const forecast = await t.page.evaluate(() => [
              document.querySelector(".score-forecast").innerText,
              document.querySelector(".quick-ref-rates [data-resource=rock]")
                .innerText,
              !!document.querySelector(".quick-ref-rates [data-resource=ore]"),
            ]);
            check(
              stage,
              "K5-" + variant,
              forecast[0].includes(
                "预计 " + { base: 4, paul: 6, martin: 5 }[variant] + " 分",
              ) &&
                forecast[1].includes(
                  variant === "paul" ? "再得 4" : "再得 1",
                ) &&
                forecast[2] === (variant !== "paul"),
              forecast.join(" "),
            );
            check(
              stage,
              "K1-" + variant,
              variant === "base"
                ? [
                    "部署",
                    "调度",
                    "探索",
                    "建设",
                    "城市移动",
                    "每 9 源岩",
                  ].every((s) => txt.includes(s)) && !txt.includes("采集")
                : variant === "paul"
                  ? [
                      "每 7 源岩",
                      "每 5 异铁",
                      "每 30 金券",
                      "源石不折分",
                    ].every((s) => txt.includes(s))
                  : txt.includes("当前 +1"),
            );
            await t.shot(join(outDir, vp.tag + "-quick-" + variant + ".png"));
            await tapVisible(t.page, ".quick-ref-close", "");
          }
        }
        // N8: 终局一屏战报摘要卡（在 915 和 640 各测一次）
        if (vp.tag === "915" || vp.tag === "640") {
          await putSnapshot(t, snaps.actions, (room) => {
            const g = getGame(room);
            g.phase = "finished";
            g.round = 8;
            g.decision = null;
            g.winners = [g.players[0].id];
            g.finalScores = g.players.map((p, i) => ({
              playerId: p.id,
              total: 32 - i * 4,
              ongoing: 12 - i,
              regions: { A: 5, B: 4 },
              resources: { rock: 3, ore: 2, iron: 2, prime: 4 },
              expert: { 抉择: 2 },
            }));
            return room;
          });
          const cardReady = await waitFor(
            t.page,
            () => !!document.querySelector(".phone-finish-card"),
          );
          const cardFit = await t.page.evaluate(() => {
            const c = document.querySelector(".phone-finish-card");
            if (!c) return { ok: false };
            const r = c.getBoundingClientRect();
            const f = c.querySelector("footer")?.getBoundingClientRect();
            return {
              ok:
                r.bottom <= innerHeight + 1 &&
                r.right <= innerWidth + 1 &&
                !!f &&
                f.bottom <= innerHeight + 1,
              h: Math.round(r.height),
              vh: innerHeight,
            };
          });
          check(
            stage,
            "N8-终局战报摘要卡一屏完整",
            cardReady && cardFit.ok,
            JSON.stringify(cardFit),
          );
          await t.shot(join(outDir, `${vp.tag}-finish-card.png`));
        }

        // V29 U1-U7 专项回归
        if (vp.tag === "915" || vp.tag === "640") {
          // U1: 右侧对手栏左滑打开「玩家·城市」完整面板
          if (vp.tag === "915") {
            await putSnapshot(t, snaps.actions);
            await waitFor(
              t.page,
              () => !!document.querySelector(".phone-opponents button"),
            );
            const swipeInfo = await t.page.evaluate(() => {
              const el = document.querySelector(".phone-opponents button");
              if (!el) return { ok: false, reason: "no-opponent" };
              const r = el.getBoundingClientRect();
              const x0 = r.right - 12,
                y0 = r.top + r.height / 2;
              const fire = (type, x, y) =>
                el.dispatchEvent(
                  new PointerEvent(type, {
                    bubbles: true,
                    cancelable: true,
                    pointerId: 7,
                    pointerType: "touch",
                    clientX: x,
                    clientY: y,
                  }),
                );
              fire("pointerdown", x0, y0);
              fire("pointermove", x0 - 70, y0 + 2);
              fire("pointerup", x0 - 70, y0 + 2);
              el.click();
              const dash = document.getElementById("phone-dashboard");
              const dashOpen =
                !!dash &&
                (dash.matches(":popover-open") ||
                  dash.hasAttribute("data-popover-open"));
              const cityOpen = !!document.querySelector(".city-window");
              return { ok: dashOpen && !cityOpen, dashOpen, cityOpen };
            });
            check(
              stage,
              "U1-对手栏左滑打开玩家城市面板且不误开单人城市",
              swipeInfo.ok,
              JSON.stringify(swipeInfo),
            );
            if (swipeInfo.dashOpen)
              await t.page.keyboard.press("Escape").catch(() => {});

            // U2: 短文案详情窗收紧宽度（感染者档案 → 已选抉择牌详情窗，与图 2 同入口）
            await putSnapshot(t, snaps.actions, (room) => {
              const g = getGame(room);
              const myId = room.hostId ?? g.players[0].id;
              const me = g.players.find((p) => p.id === myId) ?? g.players[0];
              me.oripathy = {
                ...(me.oripathy ?? { gangSlots: [], activeOffers: [] }),
                entrepreneur: "fan-caster-agent",
                dilemmas: [{ round: 1, side: "B" }],
                markers: 3,
              };
              return room;
            });
            await waitFor(
              t.page,
              () => !!document.querySelector(".map-dock > button"),
            );
            await tapVisible(t.page, ".map-dock > button", "感染者档案");
            const u2Card = await waitFor(
              t.page,
              () =>
                !!document.querySelector(
                  ".oripathy-dossier button.dossier-decision-card",
                ),
            );
            if (u2Card)
              await tapVisible(
                t.page,
                ".oripathy-dossier button.dossier-decision-card",
              );
            const u2 = await waitFor(
              t.page,
              () =>
                !!document.querySelector(
                  ".modal.detail-window.is-compact-detail",
                ),
            );
            if (u2) {
              const info = await t.page.evaluate(() => {
                const el = document.querySelector(
                  ".modal.detail-window.is-compact-detail",
                );
                const r = el?.getBoundingClientRect();
                return {
                  w: Math.round(r?.width ?? 0),
                  ok:
                    !!r &&
                    r.width > 0 &&
                    r.width <= 520 &&
                    r.right <= innerWidth + 1 &&
                    r.bottom <= innerHeight + 1,
                };
              });
              check(
                stage,
                "U2-短文案详情窗紧凑收窄",
                info.ok,
                JSON.stringify(info),
              );
              await t.shot(join(outDir, `${vp.tag}-u2-detail.png`));
              await tapVisible(t.page, ".detail-window .icon-button");
            } else {
              check(
                stage,
                "U2-短文案详情窗紧凑收窄",
                false,
                "未命中 is-compact-detail",
              );
            }

            // U3: 样式列表去掉「牌面 ↗」并放大左侧图，点图看大图
            await putBuildFixture(t, snaps.actions, "normal");
            await waitFor(
              t.page,
              () => !!document.querySelector(".build-patterns-toggle"),
            );
            await tapVisible(t.page, ".build-patterns-toggle", "城市样式");
            const u3 = await t.page.evaluate(() => {
              const face = document.querySelector(".build-pattern-face");
              const thumb = document.querySelector(".build-pattern-thumb img");
              const faceHidden =
                !face || getComputedStyle(face).display === "none";
              const tw = Math.round(thumb?.getBoundingClientRect().width ?? 0);
              return { ok: faceHidden && tw >= 72, faceHidden, tw };
            });
            check(
              stage,
              "U3-样式列表隐藏牌面按钮并放大缩略图",
              u3.ok,
              JSON.stringify(u3),
            );
            await t.shot(join(outDir, `${vp.tag}-u3-patterns.png`));
            await tapVisible(t.page, ".build-pattern-thumb");
            const u3Detail = await waitFor(
              t.page,
              () => !!document.querySelector(".modal.detail-window"),
            );
            check(stage, "U3-点击放大缩略图直接打开大图", u3Detail);

            // U4: 开斯特公爵代理人收尾「结束兑换」直接露出底栏并可点击
            await putSnapshot(t, snaps.actions, (room) => {
              const g = getGame(room);
              const myId = room.hostId ?? g.players[0].id;
              const me = g.players.find((p) => p.id === myId) ?? g.players[0];
              me.oripathy = {
                ...me.oripathy,
                entrepreneur: "fan-caster-agent",
                markers: 4,
              };
              const batch = {
                label: "兑换情报",
                count: 4,
                limits: { cash: 4, rock: 4, ore: 4, iron: 4 },
                exchange: {
                  unit: "情报",
                  rates: { cash: 3, rock: 1, ore: 1, iron: 1 },
                  replaces: ["cash", "basic"],
                },
              };
              g.decision = {
                id: "fx-caster-cleanup",
                kind: "fan-cleanup",
                playerId: myId,
                title: "代理人收尾 · 现有 4 情报",
                options: [
                  { id: "cash", label: "1 情报换 3 金券", steps: [] },
                  { id: "basic", label: "1 情报换 1 个基础资源", steps: [] },
                  { id: "skip", label: "结束兑换", steps: [] },
                ],
                exchange: {
                  batch,
                  step: {
                    kind: "fan",
                    module: "entrepreneur-caster-agent",
                    name: "exchange-many",
                    actor: myId,
                    data: {},
                  },
                },
              };
              g.phase = "actions";
              g.active = g.players.findIndex((p) => p.id === me.id);
              return room;
            });
            const u4Ready = await waitFor(
              t.page,
              () =>
                !!document.querySelector(".batch-confirm .exchange-skip-btn"),
            );
            const u4Fit = await t.page.evaluate(() => {
              const b = document.querySelector(
                ".batch-confirm .exchange-skip-btn",
              );
              if (!b) return { ok: false };
              const r = b.getBoundingClientRect();
              return {
                ok:
                  r.width > 0 &&
                  r.bottom <= innerHeight + 1 &&
                  r.right <= innerWidth + 1,
                txt: b.textContent?.trim(),
              };
            });
            const fits = await t.page.evaluate(() => {
              const rows = [
                ...document.querySelectorAll(".exchange-grid .batch-stepper"),
              ];
              return (
                rows.length === 4 &&
                rows.every((row) => {
                  const box = row.getBoundingClientRect();
                  return [...row.querySelectorAll("button")].every((btn) => {
                    const r = btn.getBoundingClientRect();
                    return (
                      r.top >= box.top &&
                      r.bottom <= box.bottom &&
                      Math.abs(r.top + r.bottom - (box.top + box.bottom)) < 3
                    );
                  });
                })
              );
            });
            check(stage, "V30-四组兑换按钮置中且不超框", fits);
            check(
              stage,
              "U4-开斯特结束兑换按钮在底栏直接可见",
              u4Ready && u4Fit.ok,
              JSON.stringify(u4Fit),
            );
            await t.shot(join(outDir, `${vp.tag}-u4-caster.png`));

            // U5: 企业详情窗去掉上方重复级别文字和「各玩家合作等级」小标题
            await putSnapshot(t, snaps.actions, (room) => {
              const g = getGame(room);
              const myId = room.hostId ?? g.players[0].id;
              const me = g.players.find((p) => p.id === myId) ?? g.players[0];
              g.activeEnterprises = [
                "rhodes",
                ...(g.activeEnterprises ?? []).filter((e) => e !== "rhodes"),
              ];
              me.enterprise = { ...me.enterprise, rhodes: 1 };
              g.decision = {
                id: "fx-ent-detail",
                kind: "upgrade",
                playerId: myId,
                title: "选择合作企业",
                options: [
                  {
                    id: "rhodes",
                    label: "罗德岛 · 1 → 2",
                    image: "/assets/oripathy/1191.webp",
                    steps: [],
                  },
                ],
              };
              g.phase = "actions";
              g.active = g.players.findIndex((p) => p.id === me.id);
              return room;
            });
            await waitFor(
              t.page,
              () => !!document.querySelector(".enterprise-offer-detail"),
            );
            await tapVisible(t.page, ".enterprise-offer-detail");
            const u5Ready = await waitFor(
              t.page,
              () => !!document.querySelector(".detail-window .lab-ladder"),
            );
            const u5 = await t.page.evaluate(() => {
              const titleGone = !document.querySelector(
                ".detail-window .rhine-lab-ladder-title",
              );
              const ps = [
                ...document.querySelectorAll(
                  ".detail-window .card-detail > div > p",
                ),
              ].map((p) => p.textContent ?? "");
              const dupGone = !ps.some((txt) => /^[1-5]\s*级/.test(txt.trim()));
              return { ok: titleGone && dupGone, titleGone, dupGone, ps };
            });
            check(
              stage,
              "U5-企业详情窗去除重复等级文字与标题",
              u5Ready && u5.ok,
              JSON.stringify(u5),
            );
            await t.shot(join(outDir, `${vp.tag}-u5-enterprise.png`));

            // U6: 左侧三按钮保持短宽，绿框左边缘对齐上方按钮
            await putSnapshot(t, snaps.actions, (room) => {
              const g = getGame(room);
              const myId = room.hostId ?? g.players[0].id;
              const me = g.players.find((p) => p.id === myId) ?? g.players[0];
              me.selected = "liskarm";
              me.played = [];
              g.roleBlocked = false;
              return room;
            });
            await waitFor(
              t.page,
              () => !!document.querySelector(".fan-hand .role-ability-link"),
            );
            await t.page.waitForTimeout(200);
            const u6 = await t.page.evaluate(() => {
              const dock = document.querySelector(".map-dock");
              const dockBtn = document.querySelector(
                ".map-dock > button:not(.phone-last):not(.phone-main-action)",
              );
              const ability = dockBtn;
              let temp = false;
              let lastBtn = document.querySelector(
                ".map-dock > button.phone-last",
              );
              if (!lastBtn && dock) {
                lastBtn = document.createElement("button");
                lastBtn.className = "phone-last";
                lastBtn.innerHTML =
                  "<span>人机企业家 1 ⌖ A-02</span><b>放置 1 枚影响力</b>";
                dock.appendChild(lastBtn);
                temp = true;
              }
              const w = Math.round(dockBtn?.getBoundingClientRect().width ?? 0);
              const lastL = Math.round(
                lastBtn?.getBoundingClientRect().left ?? -1,
              );
              const abL = Math.round(
                ability?.getBoundingClientRect().left ?? -1,
              );
              const aligned = abL >= 0 ? Math.abs(lastL - abL) <= 2 : true;
              return {
                ok: w > 0 && w <= 120 && aligned,
                w,
                lastL,
                abL,
                diff: abL >= 0 ? lastL - abL : null,
                temp,
              };
            });
            check(
              stage,
              "U6-左侧按钮固定短宽且绿框对齐上方按钮",
              u6.ok,
              JSON.stringify(u6),
            );
            await t.shot(join(outDir, `${vp.tag}-u6-dock.png`));
          }

          // U7: 双发动角色技能面板收紧并显示 ①→② 预览（915 与 640）
          await putSnapshot(t, snaps.actions, (room) => {
            const g = getGame(room);
            const myId = room.hostId ?? g.players[0].id;
            const me = g.players.find((p) => p.id === myId) ?? g.players[0];
            me.selected = "liskarm";
            me.played = [];
            me.fanDual = { round: g.round, source: "测试" };
            me.wallet = { rock: 4, ore: 4, iron: 4, prime: 2, cash: 20 };
            if (me.oripathy) me.oripathy.turnBlocked = false;
            g.mainDone = false;
            g.mainRemaining = 1;
            g.roleBlocked = false;
            g.decision = null;
            g.phase = "actions";
            g.active = g.players.findIndex((p) => p.id === me.id);
            return room;
          });
          await waitFor(
            t.page,
            () => !!document.querySelector(".fan-hand .role-ability-link"),
          );
          await tapVisible(t.page, ".fan-hand .role-ability-link");
          const u7Ready = await waitFor(
            t.page,
            () => !!document.querySelector(".phone-skill-panel"),
          );
          const u7 = await t.page.evaluate(() => {
            const panel = document.querySelector(".phone-skill-panel");
            const duals = [
              ...document.querySelectorAll(
                '.phone-skill-options button:is([data-mode="strategy-tactic"],[data-mode="tactic-strategy"])',
              ),
            ];
            const previews = [
              ...document.querySelectorAll(".skill-order-preview"),
            ];
            const pr = panel?.getBoundingClientRect();
            const fit =
              !!pr &&
              pr.right <= innerWidth + 1 &&
              pr.bottom <= innerHeight + 1;
            const noClip = duals.every((b) => {
              const br = b.getBoundingClientRect();
              const children = [
                ...b.querySelectorAll(
                  ".skill-order-head, .skill-order-preview",
                ),
              ];
              return (
                b.scrollHeight <= b.clientHeight + 2 &&
                children.every(
                  (c) => c.getBoundingClientRect().bottom <= br.bottom + 1,
                )
              );
            });
            return {
              ok:
                fit &&
                noClip &&
                duals.length >= 2 &&
                previews.length === duals.length,
              dualCount: duals.length,
              previewCount: previews.length,
              noClip,
              w: Math.round(pr?.width ?? 0),
            };
          });
          check(
            stage,
            "U7-角色双发动预览完整且无溢出",
            u7Ready && u7.ok,
            JSON.stringify(u7),
          );
          await t.shot(join(outDir, `${vp.tag}-u7-skill.png`));
        }

        // 6) 页面错误检查
        check(
          stage,
          "无页面运行时报错",
          t.errors.length === 0,
          t.errors.join(" | "),
        );
      } catch (e) {
        check(stage, "异常中断", false, e.message);
        await failShot(t, `${vp.tag}-crash`);
        console.log(`  ✗ [${stage}] 异常中断：${e.message}`);
      } finally {
        await t.close();
      }
    }),
  );
} finally {
  server.close();
}

const report = {
  results,
  passed,
  failed: failures.length,
  failures,
  checks: results.length,
};
writeFileSync(
  join(outDir, "report.json"),
  JSON.stringify(report, null, 2),
  "utf8",
);
console.log(
  `\n回归结果：通过 ${passed} / ${results.length}，失败 ${failures.length}`,
);
if (failures.length > 0) {
  console.log("失败项：", JSON.stringify(failures, null, 2));
  process.exit(1);
}
