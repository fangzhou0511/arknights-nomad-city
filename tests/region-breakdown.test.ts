import { describe, expect, it } from "vitest";
import { breakdown } from "../apps/web/src/components/RegionInfluence.tsx";

describe("区域影响力提示写明每一项来自哪里", () => {
  it("列出影响力所在格位、帮派、城市位置和加成名称", () => {
    expect(
      breakdown({
        playerId: "p1",
        influence: 2,
        city: 2,
        other: 1,
        total: 5,
        detail: {
          sites: ["A-02", "A-1"],
          gang: ["A-1"],
          city: "A-02",
          bonuses: [{ name: "保罗帮派加成", value: 1 }],
        },
      }),
    ).toBe("影响力 2（A-02、A-1 帮派） + 城市 2（A-02） + 保罗帮派加成 1");
  });
  it("同一格的两个影响力合并写成 ×2", () => {
    expect(
      breakdown({
        playerId: "p2",
        influence: 4,
        city: 0,
        other: 0,
        total: 4,
        detail: {
          sites: ["A-01", "A-01", "A-03", "A-2"],
          gang: [],
          city: null,
          bonuses: [],
        },
      }),
    ).toBe("影响力 4（A-01 ×2、A-03、A-2）");
  });
});
