import { describe, expect, it } from "vitest";
import {
  applyCommand,
  createGame,
  getLegalActions,
} from "../packages/rules/src/engine.ts";
import { specialEffectText } from "../packages/rules/src/special-label.ts";
import type { GameState, Player } from "../packages/rules/src/types.ts";

function claim(patternId: string, uses = -1) {
  return { patternId, cooldown: 0, uses };
}
function player(claims: Player["claims"]): Player {
  return { claims } as Player;
}
function ready(): GameState {
  let s = createGame(
    [
      { id: "p0", name: "玩家0" },
      { id: "p1", name: "玩家1" },
    ],
    { expansion: true, oripathy: false, expert: false, seed: 42 },
  );
  for (let i = 0; s.phase !== "actions"; i++) {
    expect(i).toBeLessThan(300);
    const d = s.decision!;
    const o =
      d.options.find((v) => ["done", "skip", "no", "keep"].includes(v.id)) ??
      d.options[0];
    s = applyCommand(s, d.playerId, { type: "choose", optionId: o.id });
  }
  return s;
}

describe("特殊行动标出这次能做什么", () => {
  it("军工化区域按宣告次数写出放几个影响力，最多 3 个", () => {
    expect(specialEffectText(player([claim("military")]), "military")).toBe(
      "放置 1 个影响力（再宣告一次可放 2 个）",
    );
    expect(
      specialEffectText(
        player([claim("military"), claim("military"), claim("military")]),
        "military",
      ),
    ).toBe("放置 3 个影响力（已达上限 3）");
  });
  it("拓荒者据点按宣告次数写出移动几个影响力", () => {
    expect(
      specialEffectText(
        player([claim("outpost"), claim("outpost")]),
        "outpost",
      ),
    ).toBe("城市资源点放置 2 个影响力，再移动 2 个影响力");
  });
  it("动员配套体系写明是替换影响力", () => {
    expect(specialEffectText(player([claim("mobilize")]), "mobilize")).toBe(
      "替换 1 个影响力",
    );
  });
  it("高级样式写出还剩几次", () => {
    expect(
      specialEffectText(
        player([claim("security", 1), claim("security", 0)]),
        "security",
      ),
    ).toBe("执行两次替换/放置/移除行动 · 剩 1 次");
  });
  it("行动列表里的特殊行动带上效果", () => {
    const s = ready();
    const me = s.players[s.active];
    me.claims = [claim("military"), claim("military"), claim("military")];
    const action = getLegalActions(s, me.id).find(
      (a) => a.id === "special:military",
    );
    expect(action?.label).toBe(
      "特殊行动 · 军工化区域 · 放置 3 个影响力（已达上限 3）",
    );
  });
});
