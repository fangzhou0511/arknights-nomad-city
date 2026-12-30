import { withPhoneTree } from "../source-tree.mjs";
import { cpSync, mkdirSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { resolve, join } from "node:path";
const out = resolve(process.env.UI_LOG || ".data/card-audit");
mkdirSync(out, { recursive: true });
await withPhoneTree(
  async (work) => {
    for (const f of [
      "tests",
      "vitest.config.ts",
      "tsconfig.json",
      "docs",
      "apps/web/public/assets",
    ])
      cpSync(f, join(work, f), { recursive: true });
    writeFileSync(
      join(work, "tsconfig.settle.json"),
      JSON.stringify({
        extends: "./tsconfig.json",
        include: [
          "packages",
          "apps/server/src",
          "apps/web/src/main.tsx",
          "apps/web/src/piece-assets.d.ts",
        ],
      }),
    );
    for (const [name, mod, args] of [
      ["类型", "typescript/bin/tsc", ["-p", "tsconfig.settle.json"]],
      [
        "结算回归",
        "vitest/vitest.mjs",
        [
          "run",
          "--maxWorkers=4",
          "--reporter=json",
          "--outputFile=" + join(out, "suite.json"),
          "tests/cleanup-order",
          "tests/rules.test",
          "tests/region-breakdown",
          "tests/score-breakdown",
          "tests/game-invariants",
          "tests/harvest-routes",
          "tests/composite-move",
          "tests/parallel-phases",
          "tests/card-audit",
          "tests/card-effects",
          "tests/oripathy",
          "tests/history",
          "tests/fan-",
          "tests/original-labs",
          "tests/role-status",
          "tests/batch-choices",
          "tests/rollback",
        ],
      ],
    ]) {
      const r = spawnSync(
        process.execPath,
        [resolve("node_modules", mod), ...args],
        { cwd: work, encoding: "utf8", maxBuffer: 4e6 },
      );
      writeFileSync(join(out, name + ".log"), r.stdout + r.stderr);
      console.log(name, r.status, (r.stdout + r.stderr).slice(0, 330));
      if (r.status) process.exitCode = 1;
    }
  },
  { includePublic: false },
);
