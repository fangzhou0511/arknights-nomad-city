/** Compare the working tree with upstream and a physical copy with no fan plugins. */
import { execFileSync } from "node:child_process";
import { deepStrictEqual, ok } from "node:assert/strict";
import {
  copyFileSync,
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import * as current from "../packages/rules/src/engine.ts";
import type { GameState } from "../packages/rules/src/types.ts";

const root = realpathSync(process.cwd());
const ref = process.env.FAN_BASE ?? "a2e4fb32d7ef8cc65ef153860822dce24d7ff2c6";
const git = (...args: string[]) =>
  execFileSync("git", args, { cwd: root, encoding: "utf8" });
const commit = git(
  "rev-parse",
  "--verify",
  "--end-of-options",
  ref + "^{commit}",
).trim();
const data = join(root, ".data");
mkdirSync(data, { recursive: true });
ok(realpathSync(data) === data, "隔离目录不能是链接");
const temp = mkdtempSync(join(data, "fan-audit-"));
const base = join(temp, "base"),
  empty = join(temp, "empty");
const url = (dir: string, file: string) =>
  pathToFileURL(join(dir, "packages/rules/src", file + ".ts")).href;
const run = (file: string, ...args: string[]) =>
  execFileSync(process.execPath, [join(root, "node_modules", file), ...args], {
    cwd: empty,
    stdio: "inherit",
    env: {
      ...process.env,
      E2E_PORT: process.env.FAN_AUDIT_PORT ?? "3045",
      E2E_REUSE_SERVER: "0",
      E2E_DATABASE_PATH: join(temp, "test.sqlite"),
      E2E_WEB_ROOT: join(empty, "apps/web/dist"),
    },
  });
try {
  console.log("原版提交", commit);
  mkdirSync(base);
  const archive = join(temp, "base.tar");
  git("archive", "-o", archive, commit, "packages", "assets", "package.json");
  execFileSync("tar", ["-xf", archive, "-C", base]);
  const registry = "packages/rules/src/fan/registry.ts";
  const files = git(
    "ls-files",
    "-co",
    "--exclude-standard",
    "-z",
    "--",
    "apps",
    "packages",
    "assets",
    "tests",
    "tools",
    "*.config.ts",
    "package.json",
    "tsconfig.json",
  );
  for (const path of files.split("\0")) {
    if (
      !path ||
      path.startsWith("packages/rules/src/fan/cards/") ||
      path === registry ||
      !existsSync(path)
    )
      continue;
    const target = join(empty, path);
    mkdirSync(dirname(target), { recursive: true });
    copyFileSync(path, target);
  }
  writeFileSync(
    join(empty, registry),
    'import type { FanModule } from "./types.ts";\nexport const FAN_MODULES: FanModule[] = [];\n',
  );
  ok(!existsSync(join(empty, "packages/rules/src/fan/cards")));
  run("typescript/bin/tsc", "--noEmit");
  const upstream: typeof current = await import(url(base, "engine"));
  const stripped: typeof current = await import(url(empty, "engine"));
  const bot: typeof import("../packages/rules/src/bot.ts") = await import(
    url(base, "bot")
  );
  const engines = [upstream, current, stripped];
  // 基线之后有意改过的原版规则：拓荒企业家 1B 只放 1 个影响力，收尾不列无效的效果，
  // 马丁黄色城市化区域、银灰计谋、岩蹄安保四级和艾格尼丝第一回合改按牌面。
  // 用旧对局回看的开关让工作区按旧规则走，其余部分仍逐步对照。
  const asBefore = (game: GameState): GameState => ({
    ...game,
    listIdleCleanup: true,
    legacyCards: true,
    ...(game.oripathy && {
      oripathy: { ...game.oripathy, firstPlacesTwo: true },
    }),
  });
  // 只忽略这些：「返回行动选择」的存档点（原版没有的通用机制）、上面三个开关，
  // 以及拓荒 1B 和艾格尼丝 3A 战术改掉的那两句文字。
  const oldText = (text: string) =>
    text
      .replace("B 方案 · 部署一次", "B 方案 · 部署两次")
      .replace(
        "放置或移除 1 个影响力，得 1 个基础资源",
        "执行黑钢行动，得 1 份基础资源",
      );
  const plain = (game: GameState) => ({
    ...game,
    rollback: undefined,
    listIdleCleanup: undefined,
    legacyCards: undefined,
    oripathy: game.oripathy && { ...game.oripathy, firstPlacesTwo: undefined },
    cause: game.cause && { ...game.cause, text: oldText(game.cause.text) },
    decision: game.decision && {
      ...game.decision,
      options: game.decision.options.map((o) => ({
        ...o,
        label: oldText(o.label),
      })),
    },
    log: game.log.map((e) => ({ ...e, text: oldText(e.text) })),
  });
  for (const mode of [
    {},
    { expansion: true },
    { oripathy: true, expert: true },
  ]) {
    let games = engines.map((e, i) => {
      const game = e.createGame(
        ["a", "b", "c"].map((id) => ({ id, name: id })),
        { seed: 42, ...mode },
      );
      return i ? asBefore(game) : game;
    });
    for (let n = 0; ; n++) {
      ok(n < 3000, "未能结束对局");
      const g = games[0];
      for (const i of [1, 2])
        deepStrictEqual(
          plain(games[i]),
          plain(g),
          `${JSON.stringify(mode)} 第 ${n} 步，${i === 1 ? "未选" : "移除"}插件后状态与原版不同`,
        );
      if (g.phase === "finished") {
        console.log(mode, n, "步，状态与原版一致");
        break;
      }
      const id = g.decision?.playerId ?? g.players[g.active].id;
      const choices = engines.map((e, i) =>
        e.getLegalActions(games[i], id).map((a) => a.command),
      );
      for (const i of [1, 2])
        deepStrictEqual(choices[i], choices[0], `第 ${n} 步合法指令不同`);
      const cmd = bot.chooseBotCommand(upstream.projectView(g, id));
      ok(cmd);
      games = engines.map((e, i) => e.applyCommand(games[i], id, cmd));
    }
  }
  run(
    "vitest/vitest.mjs",
    "run",
    "tests/game-invariants.test.ts",
    "tests/oripathy-invariants.test.ts",
    "--maxWorkers=2",
  );
  if (process.argv.includes("--browser")) {
    cpSync(join(root, "apps/web/public"), join(empty, "apps/web/public"), {
      recursive: true,
      filter: (path) =>
        basename(path) !== "fan" && !lstatSync(path).isSymbolicLink(),
    });
  }
  run("vite/bin/vite.js", "build", "--config", "apps/web/vite.config.ts");
  if (process.argv.includes("--browser")) {
    run(
      "@playwright/test/cli.js",
      "test",
      "fan-cards.spec.ts",
      "supply-stack.spec.ts",
      "oripathy.spec.ts",
      "-g",
      "空注册表|首页感染者选项|供应叠层",
      "--project=" + (process.env.FAN_AUDIT_PROJECT ?? "edge-1366"),
    );
  }
} finally {
  ok(
    dirname(realpathSync(temp)) === data &&
      basename(temp).startsWith("fan-audit-") &&
      !lstatSync(temp).isSymbolicLink(),
  );
  rmSync(temp, { recursive: true, force: true, maxRetries: 3 });
}
