import { expect, it } from "vitest";
import { EXAMPLES } from "../packages/rules/src/mods/examples.ts";
import { PACK_FORMAT } from "../packages/rules/src/mods/pack.ts";
import { registerPack } from "../packages/rules/src/mods/register.ts";
import {
  trial,
  stats,
  measure,
  divergence,
  excluded,
} from "../apps/web/src/creator/balance.ts";
import { START } from "../packages/shared/card-bench.ts";
it("pairs identical seeds, measures actual values and excludes failures", () => {
  const def = EXAMPLES["role-221"],
    hash = registerPack({
      format: PACK_FORMAT,
      name: "验证",
      images: {},
      cards: [def],
    });
  function run() {
    const gen = trial({ def, hash }, { ...START, seed: 3 });
    while (true) {
      const next = gen.next();
      if (next.done) return next.value;
    }
  }
  const a = run(),
    b = run();
  expect(a.status).toBe("完成");
  expect(a).toEqual(b);
  expect(divergence({ a, b })).toBe(0);
  expect(excluded({ a, b })).toBe("");
  expect(stats([])).toBeUndefined();
  expect(stats([2, 4])).toEqual({ mean: 3, low: 2, high: 4, sd: 1 });
  expect(excluded({ a, b: { ...b, status: "报错" } })).toBeTruthy();
  expect(excluded({ a, b: { ...b, available: false } })).toBeTruthy();
  expect(excluded({ a, b: { ...b, clipped: true } })).toBeTruthy();
  const row = {
    card: def.name,
    path: "on.placed.0",
    block: "if",
    actor: "甲",
    note: "",
    round: 1,
    phase: "actions",
  };
  const sample = { ...a, triggers: 0, net: {} };
  measure(
    sample,
    [
      { ...row, skipped: true },
      row,
      {
        ...row,
        path: "on.placed.0.then.0",
        block: "gain",
        direct: { score: 1 },
      },
    ],
    def.name,
  );
  expect(sample.triggers).toBe(1);
  expect(sample.net).toEqual({ score: 1 });
}, 60000);
