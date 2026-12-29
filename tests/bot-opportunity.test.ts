import { describe, it, expect } from "vitest";
import { expert, table } from "./fixtures/pack-table.ts";
import {
  applyCommand,
  projectView,
  scoreGame,
} from "../packages/rules/src/engine.ts";
import { rankBotActions } from "../packages/rules/src/bot.ts";
import { registerCards } from "../packages/rules/src/mods/register.ts";
import type { GameState, PlayerView } from "../packages/rules/src/types.ts";

registerCards("opportunity", [
  {
    id: "plant",
    name: "厂",
    kind: "facility",
    facilities: [
      {
        id: "plant",
        name: "厂",
        image: "",
        color: "yellow",
        cashCost: 1,
        points: 0,
        copies: 1,
        cost: { rock: 1 },
        entry: [{ do: "gain", res: { cash: 1 } }],
      },
    ],
  },
]);
function setup() {
  const { g, me } = table(
    expert({}, [], {
      actions: [
        {
          id: "low",
          label: "甲",
          timing: "main",
          again: true,
          do: [{ do: "gain", res: { score: 1 } }],
        },
        {
          id: "high",
          label: "乙",
          timing: "main",
          do: [{ do: "gain", res: { score: 6 } }],
        },
        {
          id: "paid",
          label: "丙",
          timing: "main",
          do: [
            { do: "pay", res: { score: 3 } },
            { do: "gain", res: { score: 4 } },
          ],
        },
        {
          id: "cycle",
          label: "丁",
          timing: "free",
          again: true,
          do: [
            { do: "pay", res: { cash: 4 } },
            { do: "gain", res: { cash: 4 } },
          ],
        },
        {
          id: "loss",
          label: "戊",
          timing: "quick",
          do: [{ do: "pay", res: { prime: 1 } }],
        },
        {
          id: "use",
          label: "己",
          timing: "quick",
          do: [
            { do: "pay", res: { cash: 4 } },
            { do: "gain", res: { score: 1 } },
          ],
        },
      ],
    }),
  );
  const p = g.players.find((p) => p.id === me)!;
  g.round = 8;
  g.patterns = [];
  p.selected = null;
  p.wallet = { rock: 0, ore: 0, iron: 0, cash: 35, prime: 1, score: 0 };
  g.market = ["administration@one"];
  function menu(...actions: string[]) {
    const view = projectView(g, me);
    view.actions = view.actions.filter((a) => actions.includes(a.id));
    expect(view.actions.length).toBe(actions.length);
    return view;
  }
  return { g, p, me, menu };
}
function rank(
  view: PlayerView,
  state?: GameState,
  difficulty: "easy" | "normal" | "hard" = "normal",
) {
  return rankBotActions(
    view,
    { persona: "balanced", difficulty, insight: true },
    state,
  );
}

describe("主要技能与同一行动机会的用途", () => {
  it("能建三分设施时保留主行动，技能净得六分时反选技能", () => {
    const { g, me, menu } = setup();
    const v = menu("build", "expert:low", "expert:paid");
    const before = structuredClone(g);
    const rows = rank(v, g);
    expect(rows[0].action.id).toBe("build");
    expect(rows[1].score).toBeCloseTo(rows[2].score);
    expect(rank(menu("build", "expert:high"), g, "hard")[0].action.id).toBe(
      "expert:high",
    );
    expect(g).toEqual(before);
    const s = applyCommand(g, me, rows[0].action.command);
    const bought = applyCommand(s, me, projectView(s, me).actions[0].command);
    const score = (state: GameState) =>
      scoreGame(state).find((x) => x.playerId === me)!.total;
    expect(score(bought) - score(g)).toBe(3);
  });
  it("不可负担的高分牌不挤掉真实得分；同桌低收益建设可让位", () => {
    const { g, p, menu } = setup();
    p.wallet.cash = 1;
    g.market.push("fan-mopportunity-plant@a");
    const v = menu("build", "expert:low");
    expect(rank(v, g)[0].action.id).toBe("expert:low");
    expect(rank(v, g, "easy")[0].action.id).toBe("build");
  });
  it("末轮合法放置能直接赢区时优先争区，已控制时改拿分", () => {
    const { g, menu, me } = setup();
    for (const p of g.players) p.city = null;
    for (const site of Object.values(g.sites)) {
      site.slots.fill(null);
      site.amount = 0;
    }
    const v = menu("deploy", "expert:low");
    const slot = v.influencePlacements![0];
    v.influencePlacements = [slot];
    expect(rank(v, g)[0].action.id).toBe("deploy");
    const region = v.regionStandings!.find((r) =>
      r.sites.includes(slot.target),
    )!;
    const other = region.sites.find(
      (id) => id !== slot.target && g.sites[id].slots.length,
    )!;
    g.sites[other].slots[0] = me;
    const won = menu("deploy", "expert:low");
    won.influencePlacements = [slot];
    expect(rank(won, g)[0].action.id).toBe("expert:low");
  });
  it("探索能放影响力与无标记时不同，不因事件牌顺序变化", () => {
    const { g, p, menu } = setup();
    for (const v of g.players) if (v !== p) v.city = null;
    for (const site of Object.values(g.sites)) site.slots.fill(null);
    const v = menu("explore", "expert:low");
    const skill = (v: PlayerView) =>
      rank(v, g).find((r) => r.action.id === "expert:low")!.score;
    const initial = skill(v);
    for (const deck of Object.values(g.eventDecks)) deck.reverse();
    expect(skill(v)).toBe(initial);
    const none = structuredClone(v);
    none.players.find((x) => x.id === p.id)!.availableMarkers = 0;
    expect(skill(none)).toBeGreaterThan(initial);
  });
  it("可结束时不重复付费换回原数、纯亏或支付失败，仍会发动有利技能", () => {
    const { g, p, menu } = setup();
    g.mainDone = true;
    const v = menu("end", "expert:cycle", "expert:loss", "expert:use");
    const rows = rank(v, g);
    expect(rows[0].action.id).toBe("expert:use");
    expect(rows[1].action.id).toBe("end");
    p.wallet.cash = 0;
    expect(
      rank(menu("end", "expert:cycle", "expert:use"), g)[0].action.id,
    ).toBe("end");
  });
});
