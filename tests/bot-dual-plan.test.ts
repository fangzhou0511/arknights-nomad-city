import { describe, it, expect } from "vitest";
import {
  applyCommand,
  createGame,
  projectView,
} from "../packages/rules/src/engine.ts";
import { chooseBotAction, rankBotActions } from "../packages/rules/src/bot.ts";
import { compareDualPlans } from "../packages/rules/src/bot-dual-plan.ts";
import type { GameState, PlayerView } from "../packages/rules/src/types.ts";
import { seats } from "./fixtures/table-rules.ts";

function opening() {
  let s = createGame(seats(2), { seed: 21 });
  for (let i = 0; i < 25 && !s.parallel; i++) {
    const v = s.players
      .map((p) => projectView(s, p.id))
      .find((v) => v.actions.length)!;
    s = applyCommand(s, v.me, chooseBotAction(v)!.command);
  }
  expect(s.parallel?.kind).toBe("select-role");
  const p = s.players[s.first];
  p.wallet.cash = 7;
  p.hand = ["liskarm", "tinman", "elysium"];
  p.discard = ["mountain"];
  const d = s.parallel!.players[p.id].decision!;
  d.options = d.options.filter((a) => p.hand.includes(a.id));
  return s;
}
const style = {
  persona: "balanced",
  insight: true,
  difficulty: "hard",
} as const;
const choose = (v: PlayerView) => chooseBotAction(v, style);
function rank(s: GameState, follow = choose) {
  const v = projectView(s, s.players[s.first].id);
  const rows = rankBotActions(v, style, s);
  compareDualPlans(s, v, rows, follow);
  return rows.map((r) => [r.action.id, r.score]);
}
describe("先手选角双面规划", () => {
  it.each(["normal", "hard"] as const)(
    "首轮 %s 比较建设组合，没有组合时按可用标记选择双技能",
    (difficulty) => {
      const s = opening();
      const pick = () => {
        const v = projectView(s, s.players[s.first].id);
        const current = { ...style, difficulty };
        const rows = rankBotActions(v, current, s);
        expect(rows[0].action.id).not.toBe("liskarm");
        compareDualPlans(s, v, rows, (w) => chooseBotAction(w, current));
        return rows[0].action.id;
      };
      // Spending cash on the role gives up an affordable pattern here.
      expect(pick()).toBe("tinman");
      s.patterns = [];
      expect(pick()).toBe("liskarm");
      s.players[s.first].tokenLimit = 0;
      expect(pick()).toBe("tinman");
    },
  );
  it("两序都实际结算，回收补足12金券才可购买，收尾归还不重算既有排程", () => {
    const s = opening();
    const before = structuredClone(s);
    const paid = new Set<string>();
    const returns = new Set<string>();
    const result = rank(s, (v) => {
      const p = v.players[v.first];
      const play = p.played?.at(-1);
      if (
        play?.role === "tinman" &&
        v.decision?.kind === "optional" &&
        choose(v)?.id === "yes"
      )
        paid.add(play.mode);
      if (play?.role === "liskarm" && v.decision?.kind === "remove")
        returns.add(play.mode);
      return choose(v);
    });
    expect(paid).toEqual(new Set(["tactic-strategy"]));
    expect(returns).toEqual(new Set(["strategy-tactic", "tactic-strategy"]));
    expect(s).toEqual(before);
    s.scheduled.push({
      at: "cleanup",
      step: {
        actor: s.players[s.first].id,
        kind: "remove",
        data: { who: "self", count: 1 },
      },
    });
    expect(rank(s)).toEqual(result);
  });
  it("对手同时选角先提交不同选择、调换暗牌和牌序都不改变排名", () => {
    const s = opening();
    const other = s.players[1 - s.first].id;
    const baseline = rank(s);
    for (const a of projectView(s, other).actions.slice(0, 2)) {
      const t = applyCommand(s, other, a.command);
      t.players[1 - s.first].hand.reverse();
      t.operativeDeck.reverse();
      t.facilityDeck.reverse();
      t.randomState++;
      let leaked = false;
      const result = rank(t, (v) => {
        const rival = v.players[1 - s.first];
        if (
          v.me === other ||
          v.decision?.private ||
          rival.selected ||
          rival.hand.length
        )
          leaked = true;
        return choose(v);
      });
      expect(leaked).toBe(false);
      expect(result).toEqual(baseline);
    }
  });
  it("临时落子不能结算时保留该牌原评分", () => {
    const s = opening();
    const v = projectView(s, s.players[s.first].id);
    const prior = rankBotActions(v, style, s).find(
      (r) => r.action.id === "liskarm",
    )!.score;
    const unresolved = rank(s, (v) =>
      v.decision?.kind === "remove" ? null : choose(v),
    );
    expect(unresolved.find(([id]) => id === "liskarm")?.[1]).toBe(prior);
  });
  it("后手、过期菜单和已封禁角色不试走", () => {
    const s = opening();
    const v = projectView(s, s.players[s.first].id);
    const other = projectView(s, s.players[1 - s.first].id);
    for (const w of [other, { ...v, revision: v.revision + 1 }, v]) {
      if (w === v) s.roleBlocked = true;
      const rows = rankBotActions(w, style, s);
      const prior = structuredClone(rows);
      let calls = 0;
      compareDualPlans(s, w, rows, () => {
        calls++;
        return null;
      });
      expect(calls).toBe(0);
      expect(rows).toEqual(prior);
    }
  });
});
