import { describe, expect, it } from "vitest";
import {
  evaluate,
  formula,
  LIST_LIMIT,
} from "../packages/rules/src/mods/formula.ts";
import { library, type Env } from "../packages/rules/src/mods/library.ts";
import { words } from "../packages/rules/src/mods/blocks.ts";

const table = (formulas: Record<string, string> = {}) =>
  ({ fuel: { left: 60_000 }, formulas }) as unknown as Env;
const work = (text: string, env = table()) =>
  evaluate(formula(text), {}, env, library);
/** The same formula wrapped around a start again and again. */
const nest = (start: string, times: number) =>
  "again(".repeat(times) + start + ")".repeat(times);

describe("卡包公式的大小上限", () => {
  it.each([
    ["一组接一组", "x => x + x", "range(1, 500)"],
    ["一组套一组", "x => [x, x]", "[1]"],
    ["记录套记录", "x => {a: x, b: x}", "[1]"],
    ["改记录", "x => put(put({}, 'a', x), 'b', x)", "[1]"],
    ["同样的来几个", "x => copies(x, 9)", "[1]"],
    ["文字接文字", "x => x + x", "'拓荒'"],
  ])("%s翻倍时停下", (_, again, start) => {
    const before = process.memoryUsage().heapUsed;
    expect(() => work(nest(start, 36), table({ again }))).toThrow(/太多|太长/);
    expect(process.memoryUsage().heapUsed - before).toBeLessThan(200e6);
  });
  it("平常的用法照旧", () => {
    expect(work(`range(1, ${LIST_LIMIT})`)).toHaveLength(LIST_LIMIT);
    expect(work("range(1, 300) + range(1, 300)")).toHaveLength(600);
    expect(work("[1, 2] + 3")).toEqual([1, 2, 3]);
    expect(work("'得 ' + 3 + ' 分'")).toBe("得 3 分");
    expect(work("map(range(1, 12), x => {id: x, of: [x, x]})")).toHaveLength(
      12,
    );
  });
  it("长文字也算工作量", () => {
    const env = table();
    words("拓".repeat(640), {}, env);
    expect(env.fuel.left).toBe(59_990);
  });
});
