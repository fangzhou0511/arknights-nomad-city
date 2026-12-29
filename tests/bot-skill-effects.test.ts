import { describe, expect, it } from "vitest";
import { expert, table } from "./fixtures/pack-table.ts";
import {
  applyCommand,
  createGame,
  projectView,
} from "../packages/rules/src/engine.ts";
import {
  skillEffects,
  isSkillCandidate,
} from "../packages/rules/src/bot-skill-effects.ts";
import { registerCards } from "../packages/rules/src/mods/register.ts";
import type { GameState, PlayerView } from "../packages/rules/src/types.ts";

const role = "fan-mskills-role";
const facility = "fan-mskills-plant";
registerCards("skills", [
  {
    id: "cards",
    kind: "role",
    name: "测试角色",
    roles: [
      {
        id: "role",
        name: "次序",
        image: "",
        strategyText: "无关",
        tacticText: "无关",
        strategy: [{ do: "gain", res: { cash: 3 } }],
        tactic: [
          { do: "pay", res: { cash: 3 } },
          { do: "gain", res: { score: 2 } },
        ],
      },
      {
        id: "gated",
        name: "限制",
        image: "",
        strategyText: "无关",
        tacticText: "无关",
        canStrategy: "me.cash >= 8",
        strategy: [{ do: "gain", res: { score: 99 } }],
        tactic: [{ do: "gain", res: { score: 1 } }],
      },
    ],
  },
  {
    id: "build",
    kind: "facility",
    name: "测试设施",
    facilities: [
      {
        id: "plant",
        name: "测试",
        image: "",
        copies: 1,
        color: "yellow",
        points: 2,
        cashCost: 6,
        cost: { rock: 3 },
        entry: [
          {
            do: "if",
            if: "me.cash >= 3 && me.score >= 2",
            then: [{ do: "gain", res: { prime: 2 } }],
            else: [{ do: "gain", res: { iron: 1 } }],
          },
        ],
      },
    ],
  },
  {
    id: "custom",
    kind: "role",
    name: "自定义公式",
    formulas: { round: "23" },
    roles: [
      {
        id: "opaque",
        name: "自定义",
        image: "",
        strategyText: "",
        tacticText: "",
        strategy: [{ do: "gain", res: { score: "round" } }],
        tactic: [],
      },
    ],
  },
]);

function base() {
  let g = createGame(
    ["a", "b"].map((id) => ({ id, name: id })),
    { seed: 43, expansion: true },
  );
  while (g.phase !== "actions")
    g = applyCommand(g, g.decision!.playerId, {
      type: "choose",
      optionId: g.decision!.options[0].id,
    });
  const p = g.players[g.active];
  p.wallet.cash = 0;
  p.selected = role;
  g.first = g.active;
  return { g, p };
}
function start(g: GameState, me: string, kind: string) {
  g.decision = {
    kind: "test",
    title: "test",
    playerId: me,
    options: [{ id: "go", label: "go", steps: [{ kind, actor: me }] }],
  };
  return applyCommand(g, me, { type: "choose", optionId: "go" });
}
const action = (v: PlayerView, id: string) =>
  v.actions.find((a) => a.id === id)!;
const gain = (reward: Record<string, number>) => ({ kind: "gain", reward });

describe("工坊技能匹配公开行动", () => {
  it("两种连续技顺序不同，前段支付失败不吞掉另一侧技能", () => {
    const { g, p } = base();
    const v = projectView(g, p.id);
    const a = action(v, "role:strategy-tactic"),
      b = action(v, "role:tactic-strategy");
    expect(isSkillCandidate(v, a)).toBe(true);
    expect(skillEffects(v, a)).toEqual([
      gain({ cash: 3 }),
      gain({ cash: -3 }),
      gain({ score: 2 }),
    ]);
    expect(skillEffects(v, b)).toEqual([gain({ cash: 3 })]);
    const result = (id: string) =>
      applyCommand(g, p.id, action(v, id).command).players[g.active].wallet;
    expect(result(a.id).score - result(b.id).score).toBe(2);
    expect(result(b.id).cash).toBe(3);
  });
  it("盖牌按当前能发动的一面估价，额外盖放独立取牌", () => {
    const { g, p } = base();
    const gated = "fan-mskills-gated";
    p.hand = [role, gated];
    p.coveredFlows = [gated];
    const v = projectView(g, p.id);
    expect(
      skillEffects(v, action(v, "role:flow:" + gated + ":tactic")),
    ).toEqual([gain({ score: 1 })]);
    const pick = projectView(start(g, p.id, "select-role"), p.id);
    expect(skillEffects(pick, action(pick, gated))).toEqual([
      gain({ score: 1 }),
    ]);
    expect(skillEffects(pick, action(pick, role))).toEqual([gain({ cash: 3 })]);
  });
  it("建造按付款后余额和印刷分判断，含糊费用不猜测", () => {
    const { g, p } = base();
    Object.assign(p.wallet, { rock: 3, cash: 6, score: 0 });
    g.market = [facility + "@trial"];
    const s = applyCommand(g, p.id, { type: "main", action: "build" });
    const v = projectView(s, p.id);
    const before = JSON.stringify(v);
    const cash = v.actions.find((a) => a.id.endsWith(":cash"))!;
    const resources = v.actions.find((a) => a.id.endsWith(":resources"))!;
    expect(isSkillCandidate(v, cash)).toBe(true);
    expect(skillEffects(v, cash)).toEqual([gain({ iron: 1 })]);
    expect(skillEffects(v, resources)).toEqual([gain({ prime: 2 })]);
    expect(
      skillEffects(v, { ...cash, label: "选择减免后的付款" }),
    ).toBeUndefined();
    expect(JSON.stringify(v)).toBe(before);
    expect(before).not.toContain("me.cash >=");
    expect(JSON.stringify(s)).not.toContain("me.cash >=");
    const actual = applyCommand(s, p.id, resources.command);
    expect(actual.players[g.active].wallet.prime).toBe(p.wallet.prime + 2);
  });
  it("企业家同名技能按已选面、动态时机与真实费用判断", () => {
    const card = expert({}, [], {
      actions: [
        {
          id: "op",
          label: "无关",
          uses: 3,
          side: "A",
          timing: "quick",
          do: [{ do: "gain", res: { score: 10 } }],
        },
        {
          id: "op",
          label: "无关",
          uses: 3,
          side: "B",
          timing: "main",
          turns: [{ when: "me.cash >= 3", timing: "quick" }],
          do: [
            { do: "pay", res: { cash: 3 } },
            { do: "gain", res: { score: 2 } },
          ],
        },
      ],
    });
    card.expert!.dilemmas[1].marked = ["A", "B"];
    const { g, me } = table(card);
    const p = g.players.find((p) => p.id === me)!;
    p.oripathy!.dilemmas.push({
      round: 3,
      side: "B",
      marker: true,
      used: false,
    });
    const v = projectView(g, me);
    const a = action(v, "expert:op");
    expect(a.group).toBe("quick");
    expect(skillEffects(v, a)).toEqual([
      gain({ cash: -3 }),
      gain({ score: 2 }),
    ]);
    const next = applyCommand(g, me, a.command);
    expect(next.players.find((p) => p.id === me)!.wallet.score).toBe(
      p.wallet.score + 2,
    );
    expect(skillEffects(projectView(next, me), a)).toBeUndefined();
  });
  it("抉择按实际积木、side 与轮次估价，不把文案当收益", () => {
    const card = expert({}, [], {
      on: {
        dilemma: [
          {
            do: "if",
            if: "round == 3 && side == 'B'",
            then: [{ do: "gain", res: { score: 4 } }],
          },
        ],
      },
    });
    card.expert!.dilemmas[1].a = "获得99分";
    card.expert!.dilemmas[1].b = "看牌";
    const { g, me } = table(card);
    g.round = 3;
    const s = start(g, me, "o:dilemma"),
      v = projectView(s, me);
    expect(skillEffects(v, action(v, "A"))).toEqual([]);
    expect(skillEffects(v, action(v, "B"))).toEqual([gain({ score: 4 })]);
    const next = applyCommand(s, me, action(v, "B").command);
    expect(next.players.find((p) => p.id === me)!.wallet.score).toBe(
      s.players.find((p) => p.id === me)!.wallet.score + 4,
    );
  });
  it("同名覆盖公式或手写插件留给真实推演，官方角色不触发", () => {
    const { g, p } = base();
    for (const id of ["fan-mskills-opaque", "fan-hat-1", "texas"]) {
      p.selected = id;
      const v = projectView(g, p.id),
        a = action(v, "role:strategy");
      expect(isSkillCandidate(v, a)).toBe(id !== "texas");
      expect(skillEffects(v, a)).toBeUndefined();
    }
  });
});
