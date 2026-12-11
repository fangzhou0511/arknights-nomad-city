import { describe, expect, it } from "vitest";
import {
  dilemmaPathPlace,
  rhineGain,
  scoreChoice,
} from "../packages/rules/src/bot-choices.ts";
import type {
  LegalAction,
  PlayerView,
  Resource,
} from "../packages/rules/src/types.ts";

const value: Record<Resource, number> = {
  rock: 1.1,
  ore: 1.5,
  iron: 1.7,
  cash: 0.4,
  prime: 6,
  score: 7,
};
function view(over: {
  rhine?: number;
  activeLab?: number | null;
  who?: string;
  round?: number;
  taken?: { round: number; side: "A" | "B" }[];
  markers?: number;
}) {
  return {
    me: "p0",
    round: over.round ?? 1,
    market: ["a@1", "b@2"],
    activeLab: over.activeLab ?? 0,
    decision: null,
    players: [
      {
        id: "p0",
        enterprise: { rhine: over.rhine ?? 0 },
        availableMarkers: over.markers ?? 10,
        oripathy: {
          entrepreneur: over.who ?? "thiago",
          dilemmas: (over.taken ?? []).map((d) => ({
            ...d,
            used: false,
            marker: false,
          })),
        },
      },
    ],
  } as unknown as PlayerView;
}
const score = (v: PlayerView, kind: string, id: string) =>
  scoreChoice({
    view: v,
    action: { id, label: id, command: { optionId: id } } as LegalAction,
    kind,
    id,
    value,
    siteValue: () => 0,
  })!;

describe("人机莱茵生命玩法", () => {
  it("切换科室时按自己当前等级挑奖励最高的科室", () => {
    // 3 级：工程科 2 异铁，防卫科可选付费行动，结构科 1 分。
    const v = view({ rhine: 3, activeLab: 1 });
    expect(score(v, "lab", "2")).toBeGreaterThan(score(v, "lab", "0"));
    // 2 级：工程科 3 源岩不如结构科 3 源石。
    const low = view({ rhine: 2, activeLab: 1 });
    expect(score(low, "lab", "2")).toBeGreaterThan(score(low, "lab", "0"));
  });
  it("触发莱茵生命计入切换科室的即时奖励，1 级以下没有", () => {
    expect(rhineGain(view({ rhine: 3, activeLab: 0 }), "trigger", value)).toBe(
      7,
    );
    expect(rhineGain(view({ rhine: 0 }), "trigger", value)).toBe(0);
    // 升级到 3 级时按当前激活的结构科得 1 分。
    expect(rhineGain(view({ rhine: 2, activeLab: 2 }), "upgrade", value)).toBe(
      7,
    );
  });
});

describe("人机企业家抉择按路线规划", () => {
  it("蒂亚戈第一回合倾向 B 面", () => {
    const v = view({ who: "thiago", round: 1 });
    expect(score(v, "o:dilemma", "B")).toBeGreaterThan(
      score(v, "o:dilemma", "A"),
    );
  });
  it("一面的价值取决于已选的面和之后能接的最好路线", () => {
    for (const who of ["thiago", "agnes", "paul", "martin", "pioneer"])
      for (const side of ["A", "B"] as const) {
        const first = dilemmaPathPlace(who, {}, 1, side);
        // Fixing a later round can only make the best path worse or equal.
        expect(
          dilemmaPathPlace(who, { 1: side }, 3, "A"),
        ).toBeGreaterThanOrEqual(first - 1e-9);
      }
  });
  it("缺少玩家标记时，需要放置影响力的面让位", () => {
    const full = view({ who: "pioneer", round: 7, markers: 10 });
    const none = view({ who: "pioneer", round: 7, markers: 0 });
    expect(score(none, "o:dilemma", "B")).toBeLessThan(
      score(full, "o:dilemma", "B"),
    );
  });
});
