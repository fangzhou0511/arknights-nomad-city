import { expect, it } from "vitest";
import {
  evaluate,
  formula,
  PackError,
} from "../packages/rules/src/mods/formula.ts";
import { library, type Env } from "../packages/rules/src/mods/library.ts";
import { words } from "../packages/rules/src/mods/blocks.ts";
const env = () => ({ fuel: { left: 60_000 } }) as Env;
const run = (expr: string, x: unknown) =>
  evaluate(formula(expr), { x }, env(), library);
it("限制共享列表、记录与文字的展开量", () => {
  for (const [expr, start] of [
    ["x+x", [1]],
    ["x+x", "字"],
    ["[x,x]", 1],
    ["{a:x,b:x}", 1],
  ] as const) {
    let x: unknown = start;
    expect(() => {
      for (let i = 0; i < 36; i++) x = run(expr, x);
    }).toThrow(/太多|太长/);
  }
});
it("允许边界值，限制函数返回、拼接和模板，并为结果扣除预算", () => {
  expect(run("x+x", Array(300).fill(1))).toHaveLength(600);
  expect(run("x+x", "字".repeat(1000))).toHaveLength(2000);
  expect(() => run("copies(x,600)", "字".repeat(100))).toThrow(PackError);
  expect(() =>
    run("flat(x)", [Array(301).fill(1), Array(300).fill(2)]),
  ).toThrow(/太多/);
  expect(() => words("{x}{x}", { x: "字".repeat(1001) }, env())).toThrow(
    /太长/,
  );
  const e = env();
  evaluate(formula("copies(1,600)"), {}, e, library);
  expect(e.fuel.left).toBeLessThanOrEqual(59400);
});
