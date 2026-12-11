import { describe, expect, it } from "vitest";
import { lostInfluence } from "../apps/web/src/lost-influence.ts";
import type { PlayerView } from "../packages/rules/src/types.ts";

type Entry = { actor: string | null; text: string };
/** Just the parts lostInfluence reads: my id, the sites and the journal. */
function view(sites: Record<string, (string | null)[]>, log: Entry[]) {
  return {
    me: "me",
    sites: Object.fromEntries(
      Object.entries(sites).map(([id, slots]) => [id, { slots }]),
    ),
    log: log.map((e, i) => ({ ...e, seq: i + 1 })),
  } as unknown as PlayerView;
}
const start: Entry[] = [{ actor: null, text: "第 7 回合收尾" }];

describe("地图上的移除提示", () => {
  it("自己移除自己的影响力，即使随后对手分到收获，也不提示", () => {
    const before = view({ "G-04": ["me"] }, start);
    const after = view({ "G-04": [null] }, [
      ...start,
      { actor: "me", text: "选择收获并移除的帮派影响力" },
      { actor: "me", text: "移除 G-04 的影响力" },
      { actor: "me", text: "获得 1 至纯源石" },
      { actor: "p3", text: "获得 1 至纯源石" },
    ]);
    expect(lostInfluence(before, after)).toEqual([]);
  });

  it("记在移除那一格的人头上，而不是最后一个写日志的对手", () => {
    const before = view({ "A-01": ["me"], "B-02": ["me"] }, start);
    const after = view({ "A-01": [null], "B-02": [null] }, [
      ...start,
      { actor: "p1", text: "移除 A-01 的影响力" },
      { actor: "p2", text: "移除 B-02 的影响力" },
      { actor: "p3", text: "获得 1 源岩" },
    ]);
    expect(lostInfluence(before, after)).toEqual([
      { slot: "A-01:0", by: "p1" },
      { slot: "B-02:0", by: "p2" },
    ]);
  });

  it("没有逐格移除记录时（城市开进来清场），仍记在对手头上", () => {
    const before = view({ "C-01": ["me"] }, start);
    const after = view({ "C-01": ["p2"] }, [
      ...start,
      { actor: "p2", text: "城市从 C-02 移动到 C-01" },
    ]);
    expect(lostInfluence(before, after)).toEqual([
      { slot: "C-01:0", by: "p2" },
    ]);
  });
});
