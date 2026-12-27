import { describe, expect, it } from "vitest";
import { createGame, projectView } from "../packages/rules/src/engine.ts";
import { chooseBotAction } from "../packages/rules/src/bot.ts";
import {
  openingBuild,
  openingPlay,
} from "../packages/rules/src/bot-dual-plan.ts";
import { effectRollout } from "../packages/rules/src/bot-effect-rollout.ts";
import { seats } from "./fixtures/table-rules.ts";
import { until } from "./fixtures/scenario-pack.ts";

function opening() {
  const s = until(
    createGame(seats(2), { seed: 2 }),
    (g) => g.phase === "actions" && !g.decision && !g.parallel,
  );
  const p = s.players[s.first];
  p.hand = [];
  p.selected = "texas";
  p.wallet.cash = 7;
  return { s, p };
}

describe("首轮角色与下一次建设", () => {
  it.each(["strategy-tactic", "tactic-strategy"])(
    "%s 结算确定的收支，隐藏随机补入的设施",
    (mode) => {
      const { s, p } = opening();
      const run = (extended: boolean) => {
        const view = projectView(s, p.id);
        const action = view.actions.find((a) => a.command.mode === mode)!;
        const markets: string[][] = [];
        let cash: number | undefined;
        const gain = effectRollout(
          s,
          view,
          action,
          (v) => {
            markets.push(v.market);
            return chooseBotAction(v);
          },
          (before, after, net) => {
            cash = after.players[s.first].wallet.cash;
            markets.push(after.market);
            return openingPlay(before, after, net, p.id, chooseBotAction);
          },
          false,
          extended,
        );
        return { gain, markets, cash };
      };
      const original = structuredClone(s);
      expect(run(false).gain).toBeUndefined();
      const result = run(true);
      expect(result.gain).toBeTypeOf("number");
      expect(result.cash).toBeGreaterThan(p.wallet.cash);
      expect(result.markets.at(-1)).toHaveLength(s.market.length - 1);
      expect(result.markets.flat().every((id) => s.market.includes(id))).toBe(
        true,
      );
      expect(s).toEqual(original);
      s.facilityDeck.reverse();
      s.players[1 - s.first].hand.reverse();
      expect(run(true)).toEqual(result);
      s.round = 2;
      expect(run(true).gain).toBeUndefined();
    },
  );
  it("有采集时折价考虑下轮付得起的建设，不叠加两次建设", () => {
    const { s, p } = opening();
    p.wallet = { cash: 0, score: 0, prime: 0, rock: 0, ore: 0, iron: 0 };
    for (const node of s.board.nodes) s.sites[node.id].resource = null;
    const site = s.sites[p.city!];
    Object.assign(site, { resource: "cash", amount: 8 });
    const later = openingBuild(s, p.id);
    expect(later).toBeGreaterThan(0);
    site.modLocked = true;
    expect(openingBuild(s, p.id)).toBe(0);
    p.wallet.cash = 8;
    expect(openingBuild(s, p.id)).toBeCloseTo(2 * later);
    s.mainDone = true;
    expect(openingBuild(s, p.id)).toBe(0);
  });
});
