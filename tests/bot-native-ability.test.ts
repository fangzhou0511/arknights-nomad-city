import { describe, it, expect } from "vitest";
import {
  applyCommand,
  createGame,
  projectView,
  scoreGame,
} from "../packages/rules/src/engine.ts";
import {
  rankBotActions,
  chooseBotAction,
  planBotTurn,
} from "../packages/rules/src/bot.ts";
import { compareScripts } from "../packages/rules/src/bot-adaptive.ts";
import { lookahead } from "../packages/rules/src/bot-lookahead.ts";
import {
  nativeBonus,
  nativeTable,
} from "../packages/rules/src/bot-native-ability.ts";
import type { GameState } from "../packages/rules/src/types.ts";

function setup(who: string) {
  const s = createGame(
    ["a", "b", "c"].map((id) => ({ id, name: id })),
    {
      seed: 192,
      oripathy: true,
      expert: true,
      expansion: true,
      fanCards: ["entrepreneur-" + who],
    },
  );
  s.phase = "actions";
  s.active = 0;
  s.round = 8;
  s.lap = 2;
  s.decision = null;
  s.queue = [];
  s.mainDone = true;
  s.patterns = [];
  const p = s.players[0];
  p.oripathy!.entrepreneur = "fan-" + who;
  p.selected = null;
  p.wallet = { score: 5, prime: 0, cash: 16, rock: 1, ore: 1, iron: 1 };
  const take = (round: number, side: "A" | "B") => {
    p.oripathy!.dilemmas.push({ round, side, used: false, marker: true });
  };
  return { s, p, take };
}
function rank(s: GameState, trial = true) {
  const v = projectView(s, "a");
  const style = {
    persona: "balanced",
    difficulty: "normal",
    insight: true,
  } as const;
  const rows = rankBotActions(v, style, s);
  if (trial) compareScripts(s, v, rows, (n) => chooseBotAction(n, style));
  return rows;
}
function mizuki(n: number) {
  const { s, p, take } = setup("mizuki");
  take(7, "A");
  p.instructions = {
    7: {
      roles: [],
      facilities: [],
      owners: Array<string>(n).fill("a"),
      spent: [],
      resources: [],
    },
  };
  return { s, p, take };
}

describe("现有同人主动技能", () => {
  it("第三个标记直接给四分，计入额外得分且只计一次", () => {
    const { s, p } = mizuki(2);
    const original = structuredClone(s);
    const row = rank(s)[0];
    expect(row.action.id).toBe("expert:dilemma:7:quick");
    expect(row.score).toBe(28);
    expect(s).toEqual(original);
    const next = applyCommand(s, p.id, row.action.command);
    expect(next.players[0].wallet.score).toBe(p.wallet.score);
    expect(nativeBonus(s, next, p.id)).toBe(4);
    expect(scoreGame(next)[0].total - scoreGame(s)[0].total).toBe(4);
  });
  it("冻结会用掉最后一个空余标记时先保留正常得分机会", () => {
    const { s, p } = mizuki(2);
    p.tokenLimit -= projectView(s, p.id).players[0].availableMarkers - 1;
    s.mainDone = false;
    p.wallet.cash = 30;
    s.market = ["administration@t"];
    const freeze = (s: GameState) =>
      rank(s).find((r) => r.action.id === "expert:dilemma:7:quick")!;
    expect(freeze(s).score).toBeLessThan(-100);
    s.mainDone = true;
    expect(freeze(s).score).toBe(28);
  });
  it("绑定未来使用权的付费技能保留原策略", () => {
    const { s, p, take } = setup("ivan");
    take(7, "B");
    p.revelation = { count: 5 };
    p.claims = [{ patternId: "military", cooldown: 0, uses: -1 }];
    expect(rank(s)).toEqual(rank(s, false));
    const a = rank(s)[0].action;
    expect(a.id).toBe("expert:dilemma:7:quick");
    const next = applyCommand(s, p.id, a.command);
    expect(next.players[0].revelation?.quick).toBe(true);
    expect(
      projectView(next, p.id).actions.some(
        (a) => a.command.action === "convert-special",
      ),
    ).toBe(true);
  });
  it("没有能转换的特殊行动，末次行动保留启示分，困难搜索也不浪费", () => {
    const { s, p, take } = setup("ivan");
    take(7, "B");
    p.revelation = { count: 5 };
    const v = projectView(s, p.id);
    const blind = rank(s, false)[0].action;
    const spent = applyCommand(s, p.id, blind.command);
    expect(scoreGame(spent)[0].total - scoreGame(s)[0].total).toBe(-1);
    expect(rank(s)[0].action.id).toBe("end");
    expect(
      planBotTurn(
        v,
        { difficulty: "hard", persona: "balanced" },
        undefined,
        "test",
        s,
      ).action?.id,
    ).toBe("end");
  });
  it("倒数第二回合可再发动一次达到计分门槛，末回合则先拿建设分", () => {
    const { s, p } = mizuki(0);
    s.mainDone = false;
    p.wallet.cash = 15;
    s.market = ["smelter-blue@t"];
    // No one-piece deployment can immediately win a fresh region here.
    for (const r of projectView(s, p.id).regionStandings!) {
      const slots = r.sites.flatMap((id) =>
        s.sites[id].slots.map((_, i) => ({ id, i })),
      );
      for (const { id, i } of slots.slice(0, 2)) s.sites[id].slots[i] = "b";
    }
    const find = () =>
      rank(s).find((row) => row.action.id === "expert:dilemma:7:quick")!;
    expect(find().score).toBeLessThan(-100);
    const hard = () =>
      planBotTurn(
        projectView(s, p.id),
        { difficulty: "hard", persona: "balanced" },
        undefined,
        "test",
        s,
      );
    expect(hard().action?.id).toBe("build");
    s.round = 7;
    expect(find().score).toBeGreaterThan(
      rank(s).find((row) => row.action.id === "build")!.score,
    );
    expect(find()).toMatchObject({
      projectedGain: { points: 4, against: { id: "build" } },
    });
    expect(hard().action?.id).toBe("expert:dilemma:7:quick");
  });
  it("困难搜索保留下轮收益的正负号，未参与比较的动作不提供加分", () => {
    const { s, p } = mizuki(0);
    s.round = 7;
    s.mainDone = false;
    p.wallet.cash = 15;
    s.market = ["smelter-blue@t"];
    const v = projectView(s, p.id);
    const quick = v.actions.find((a) => a.id === "expert:dilemma:7:quick")!;
    const build = v.actions.find((a) => a.id === "build")!;
    const deploy = v.actions.find((a) => a.id === "deploy")!;
    const result = (gain: number, against = build, cost = 0) =>
      lookahead(
        s,
        v,
        [
          {
            action: quick,
            score: 40,
            projectedGain: { points: gain, against, prior: 10 },
          },
          {
            action: build,
            score: 10,
            projectedGain: { points: cost, against: quick, prior: 10 },
          },
        ],
        { persona: "balanced", difficulty: "hard", insight: true },
        chooseBotAction,
        175,
        { samples: 1, width: 2, budgetMs: 1500, maxSteps: 40 },
        0.5,
      );
    expect(result(0)).toBe(build);
    expect(result(4)).toBe(quick);
    expect(result(4, deploy)).toBe(build);
    expect(result(0, build, -4)).toBe(quick);
  });
  it("没有符合条件的设施时不花主要行动降低企业等级", () => {
    const { s, p, take } = setup("emma");
    take(7, "B");
    p.exclusiveCompany = "bank";
    p.enterprise.bank = 3;
    s.mainDone = false;
    const a = rank(s).find((r) => r.action.id === "expert:dilemma:7:main")!;
    expect(a.score).toBeLessThan(-100);
    const next = applyCommand(s, p.id, a.action.command);
    expect(next.players[0].enterprise.bank).toBe(2);
    expect(next.players[0].wallet).toEqual(p.wallet);
  });
  it("可结算的主技能与建设比较，改变对手暗牌不改变估价", () => {
    const { s, p, take } = setup("emma");
    take(5, "B");
    p.exclusiveCompany = "bank";
    p.enterprise.bank = 1;
    s.mainDone = false;
    p.wallet.cash = 30;
    s.market = ["administration@t"];
    const r = rank(s);
    const ability = r.find((row) => row.action.id === "expert:dilemma:5:main")!;
    expect(ability.score).toBeLessThan(
      r.find((row) => row.action.id === "build")!.score,
    );
    expect(ability.score).not.toBe(
      rank(s, false).find((row) => row.action.id === ability.action.id)!.score,
    );
    s.players[1].hand.reverse();
    s.operativeDeck.reverse();
    expect(rank(s)).toEqual(r);
  });
  it("拒绝对混入工坊企业家或剧本的采样副本调用额外计分", () => {
    const { s } = mizuki(2);
    expect(nativeTable(s)).toBe(true);
    const changed = structuredClone(s);
    changed.players[1].oripathy!.entrepreneur = "fan-mtesting-custom";
    expect(nativeBonus(s, changed, "a")).toBeUndefined();
    expect(nativeTable({ ...s, script: "mod-scenario" })).toBe(false);
  });
});
