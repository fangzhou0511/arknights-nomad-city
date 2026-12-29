import { describe, expect, it } from "vitest";
import { expert, table } from "./fixtures/pack-table.ts";
import {
  applyCommand,
  createGame,
  getLegalActions,
  projectView,
  scoreGame,
} from "../packages/rules/src/engine.ts";
import { rankBotActions, type BotStyle } from "../packages/rules/src/bot.ts";
import type { GameState, PlayerView } from "../packages/rules/src/types.ts";
import { expertStep } from "../packages/rules/src/fan/index.ts";

function choices(view: PlayerView, difficulty: BotStyle["difficulty"]) {
  return rankBotActions(view, {
    persona: "balanced",
    insight: true,
    difficulty,
  });
}
const pick = (
  view: PlayerView,
  difficulty: BotStyle["difficulty"] = "normal",
) => choices(view, difficulty)[0].action.command.optionId;
function run(g: GameState, me: string, kind: string, data = {}) {
  g.decision = {
    playerId: me,
    kind: "test",
    title: "test",
    options: [{ id: "go", label: "go", steps: [{ actor: me, kind, data }] }],
  };
  return applyCommand(g, me, { type: "choose", optionId: "go" });
}
function fan(who: string, round: number) {
  const g = createGame(
    ["a", "b", "c"].map((id) => ({ id, name: id })),
    {
      expansion: true,
      oripathy: true,
      expert: true,
      seed: 42,
      fanCards: ["entrepreneur-" + who],
    },
  );
  g.queue = [];
  g.phase = "actions";
  g.active = 0;
  g.round = round;
  const p = g.players[0];
  p.oripathy!.entrepreneur = "fan-" + who;
  return { g, p };
}

describe("同人企业家的公开信息", () => {
  it("艾玛第七轮看满级普通企业和唯一设施，确认实际终局分", () => {
    const { g, p } = fan("emma", 7);
    p.enterprise = { bank: 5, rhine: 5 };
    const s = run(g, p.id, "o:dilemma");
    expect(s.decision?.kind).toBe("o:dilemma");
    expect(pick(projectView(s, p.id))).toBe("A");
    s.players[0].enterprise = { bank: 1 };
    s.players[0].built["1"] = { cardId: "administration", used: false };
    const v = projectView(s, p.id);
    expect(pick(v, "hard")).toBe("B");
    const next = applyCommand(s, p.id, { type: "choose", optionId: "B" });
    expect(scoreGame(next)[0].expert!["产业集群"]).toBeGreaterThan(0);
  });
  it("伊万按公开启示判断第七轮两面，无需对手手牌", () => {
    const { g, p } = fan("ivan", 7);
    // Isolate the end bonus from the extra cover that can spend the same stock.
    const hand = p.hand;
    p.hand = [];
    g.players[1].revelation = { count: 8 };
    const s = run(g, p.id, "o:dilemma");
    expect(pick(projectView(s, p.id))).toBe("A");
    s.players[0].revelation = { count: 8, supply: 5 };
    s.players[1].revelation = { count: 0 };
    expect(pick(projectView(s, p.id))).toBe("B");
    s.players[0].hand = hand;
    const before = choices(projectView(s, p.id), "normal");
    expect(before[0].action.command.optionId).toBe("A");
    s.players[1].hand[0] = "silverash";
    expect(choices(projectView(s, p.id), "normal")).toEqual(before);
  });
  it("代理人能换分时优先换分，差一个情报时留到下回合", () => {
    const { g, p } = fan("caster-agent", 8);
    p.oripathy!.dilemmas.push({
      round: 3,
      side: "B",
      marker: true,
      used: false,
    });
    p.oripathy!.markers = 5;
    const [step] = expertStep(p, "cleanup");
    const s = run(g, p.id, step.kind);
    const v = projectView(s, p.id);
    expect(v.decision?.kind).toBe("fan-cleanup");
    expect(pick(v)).toBe("convert");
    const next = applyCommand(s, p.id, { type: "choose", optionId: "convert" });
    expect(next.players[0].wallet.score).toBe(p.wallet.score + 1);
    g.round = 6;
    p.oripathy!.markers = 4;
    const wait = projectView(run(g, p.id, step.kind), p.id);
    expect(pick(wait, "easy")).toBe("cash");
    expect(pick(wait)).toBe("skip");
  });
  it("水月有足够企业等级时能直接进食，缺少高等级时考虑建设", () => {
    const { g, p } = fan("mizuki", 5);
    p.enterprise = { bank: 3 };
    p.wallet.cash = 100;
    const s = run(g, p.id, "o:dilemma");
    expect(pick(projectView(s, p.id))).toBe("A");
    s.players[0].enterprise.bank = 1;
    expect(pick(projectView(s, p.id))).toBe("B");
  });
  it("五位官方企业家的抉择表和原评分一致", () => {
    for (const who of ["paul", "martin", "agnes", "thiago", "pioneer"]) {
      const { g, p } = fan("emma", 7);
      p.oripathy!.entrepreneur = who;
      const view = projectView(run(g, p.id, "o:dilemma"), p.id);
      expect(choices(view, "normal")).toEqual(choices(view, undefined));
    }
  });
});

describe("已注册的自制企业家卡", () => {
  it("按实际选择文案比较净收益，支付的组合费用不会算成收入", () => {
    const card = expert({}, [
      {
        do: "choose",
        title: "兑换",
        options: [
          {
            id: "loss",
            label: "支付4源岩、4异铁，获得1分",
            then: [
              { do: "pay", res: { rock: 4, iron: 4 } },
              { do: "gain", res: { score: 1 } },
            ],
          },
          {
            id: "gain",
            label: "支付1金券，获得2分",
            then: [
              { do: "pay", res: { cash: 1 } },
              { do: "gain", res: { score: 2 } },
            ],
          },
          { id: "skip", label: "跳过", then: [] },
        ],
      },
    ]);
    const { g, me } = table(card);
    const a = getLegalActions(g, me).find((a) => a.label === "试一下")!;
    const s = applyCommand(g, me, a.command);
    const view = projectView(s, me);
    expect(view.decision?.kind).toBe("conditional");
    expect(pick(view, "easy")).toBe("skip");
    expect(pick(view)).toBe("gain");
    const end = applyCommand(s, me, { type: "choose", optionId: "gain" });
    const p = s.players.find((p) => p.id === me)!;
    expect(end.players.find((p) => p.id === me)!.wallet).toMatchObject({
      score: p.wallet.score + 2,
      cash: p.wallet.cash - 1,
    });
  });
  it("抉择按公开步骤和支付能力评估，改写文案不改变结果", () => {
    const card = expert({}, [], {
      on: {
        dilemma: [
          {
            do: "if",
            if: "round == 7 && side == 'A'",
            then: [{ do: "gain", res: { cash: 1 } }],
          },
          {
            do: "if",
            if: "round == 7 && side == 'B'",
            then: [
              { do: "pay", res: { cash: 1 } },
              { do: "gain", res: { score: 3 } },
            ],
          },
        ],
      },
    });
    card.expert!.dilemmas[3].a = "获得1金券";
    card.expert!.dilemmas[3].b = "支付1金券，获得3分";
    const { g, me } = table(card);
    g.round = 7;
    const s = run(g, me, "o:dilemma");
    const v = projectView(s, me);
    expect(pick(v)).toBe("B");
    const end = applyCommand(s, me, { type: "choose", optionId: "B" });
    expect(end.players.find((p) => p.id === me)!.wallet.score).toBe(
      s.players.find((p) => p.id === me)!.wallet.score + 3,
    );
    const short = structuredClone(s);
    const wallet = short.players.find((p) => p.id === me)!.wallet;
    wallet.cash = 0;
    expect(pick(projectView(short, me), "hard")).toBe("A");
    const failed = applyCommand(short, me, { type: "choose", optionId: "B" });
    expect(failed.players.find((p) => p.id === me)!.wallet.score).toBe(
      wallet.score,
    );
    const before = choices(v, "normal").map((x) => x.score);
    v.actions[0].label = "对手获得99分";
    expect(choices(v, "normal").map((x) => x.score)).toEqual(before);
    expect(pick(v, "normal")).toBe("B");
  });
  it("亏损快速能力让位于结束，公开积木优先，未知效果仍回退", () => {
    const card = expert({}, [], {
      actions: [
        {
          id: "loss",
          timing: "quick",
          label: "支付2异铁，获得1金券",
          do: [
            { do: "pay", res: { iron: 2 } },
            { do: "gain", res: { cash: 1 } },
          ],
        },
        {
          id: "special",
          timing: "quick",
          label: "若对手拥有3金券就移动城市",
          do: [{ do: "gain", res: { cash: 1 } }],
        },
        {
          id: "opaque",
          timing: "quick",
          label: "特殊行动",
          do: [{ do: "build" }],
        },
      ],
    });
    const { g, me } = table(card);
    const v = projectView(g, me);
    const score = (id: string, difficulty: BotStyle["difficulty"]) =>
      choices(v, difficulty).find((x) => x.action.id === id)!.score;
    expect(score("expert:loss", "hard")).toBeLessThan(-100);
    expect(score("expert:special", "hard")).toBeGreaterThan(0);
    const action = v.actions.find((a) => a.id === "expert:special")!;
    const next = applyCommand(g, me, action.command);
    expect(next.players.find((p) => p.id === me)!.wallet.cash).toBe(
      g.players.find((p) => p.id === me)!.wallet.cash + 1,
    );
    expect(score("expert:opaque", "hard")).toBe(
      score("expert:opaque", undefined),
    );
  });
});
