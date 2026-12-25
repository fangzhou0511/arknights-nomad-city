import { describe, expect, it } from "vitest";
import {
  inspectRules,
  officialRules,
  tidyRules,
} from "../packages/rules/src/scenario.ts";
import { firstDifference, MODES } from "./fixtures/table-rules.ts";

describe("官方规则写成剧本，和没有剧本时逐步一致", () => {
  it("写全的官方规则没有错误，也没有差别", () => {
    expect(inspectRules(officialRules())).toEqual([]);
    expect(tidyRules(officialRules())).toBeUndefined();
  });
  const games = Object.keys(MODES).flatMap((mode) =>
    [2, 3, 4].map((n) => [mode, n] as const),
  );
  it.each(games)(
    "%s，%i 人",
    (mode, players) => {
      for (const seed of [1, 2]) {
        const result = firstDifference(
          players,
          MODES[mode as keyof typeof MODES],
          officialRules(),
          seed,
        );
        expect(result).toMatchObject({ end: "finished", at: null });
        expect(result.steps).toBeGreaterThan(100);
      }
    },
    60000,
  );
});
