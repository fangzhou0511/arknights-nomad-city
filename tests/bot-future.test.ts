import { describe, expect, it } from "vitest";
import {
  createGame,
  projectView,
  applyCommand,
} from "../packages/rules/src/engine.ts";
import { defaultValues } from "../packages/rules/src/bot-enterprise.ts";
import { futureBonus } from "../packages/rules/src/bot-future.ts";
import { registerCards } from "../packages/rules/src/mods/register.ts";
import type { Block } from "../packages/rules/src/mods/blocks.ts";
import type { ExpertDef, RoleDef } from "../packages/rules/src/mods/compile.ts";
import type { LegalAction, PlayerView } from "../packages/rules/src/types.ts";

const prices = defaultValues();
const gain = (score: number | string): Block => ({
  do: "gain",
  res: { score },
});
const role = (
  id: string,
  strategy: Block[],
  cleanup?: Block[],
  extra: Partial<RoleDef> = {},
): RoleDef => ({
  id,
  name: id,
  image: "",
  strategyText: "",
  tacticText: "",
  strategy,
  tactic: [],
  ...(cleanup ? { lasting: { cleanup } } : {}),
  ...extra,
});
const stay = { do: "stay" };
const chosen = (id: string) => "fan-mfuture-" + id;
const expert = (id: string, partial: Partial<ExpertDef>): ExpertDef => {
  const d = { a: "甲", b: "乙", image: "", marked: ["A" as const] };
  return { id, name: id, image: "", dilemmas: [d, d, d, d], ...partial };
};
registerCards("future", [
  {
    id: "future",
    name: "持续收益",
    kind: "role",
    roles: [
      role("stream", [gain(2), stay], [gain(1)]),
      role("instant", [gain(3)]),
      role("limited", [{ do: "stay", fixed: true, marks: 2 }], undefined, {
        lasting: {
          cap: 2,
          discardAtZero: true,
          cleanup: [gain(1), { do: "marks", add: -1 }],
        },
      }),
      role("cost", [stay], [{ do: "pay", res: { cash: 2 } }, gain(1)]),
      role("once", [stay], [gain(1), { do: "endStay" }]),
      role("defer", [
        { do: "set", name: "saved", to: "me.cash" },
        { do: "later", body: [gain("saved")] },
        { do: "pay", res: { cash: 2 } },
        { do: "later", body: [gain("me.cash")] },
      ]),
      role(
        "chain",
        [stay],
        [
          { do: "gain", when: "round < totalRounds", res: { rock: 1 } },
          {
            do: "if",
            if: "round == totalRounds",
            then: [{ do: "pay", res: { rock: 2 } }, gain(2)],
          },
        ],
      ),
      role(
        "opaque",
        [stay],
        [{ do: "gain", res: { score: "count(me.hand)" } }],
      ),
      role("split", [stay], [gain(1)], { tactic: [gain(2)] }),
    ],
  },
  ...[
    expert("unlock", {
      actions: [
        {
          id: "repeat",
          uses: 7,
          side: "A",
          timing: "quick",
          label: "每轮",
          do: [gain(1)],
        },
        {
          id: "other",
          uses: 7,
          side: "A",
          timing: "free",
          label: "共享",
          do: [gain(1)],
        },
        {
          id: "once",
          uses: 7,
          side: "B",
          own: true,
          once: true,
          timing: "quick",
          label: "一次",
          do: [gain(1)],
        },
      ],
    }),
    expert("income", {
      on: {
        dilemma: [gain(2)],
        cleanup: [
          gain(1),
          {
            do: "gain",
            when: "side(7) == 'B' && round == totalRounds",
            res: { score: 1 },
          },
        ],
      },
      scores: [{ name: "结算", when: "side(7) == 'A'", points: 2 }],
    }),
    expert("deferred", {
      actions: [
        {
          id: "gated",
          uses: 7,
          side: "A",
          timing: "quick",
          label: "末轮",
          when: "ready(7) && round == totalRounds",
          do: [
            {
              do: "later",
              body: [{ do: "gain", when: "!ready(7)", res: { score: 1 } }],
            },
          ],
        },
      ],
    }),
  ].map((e) => ({
    id: e.id,
    kind: "entrepreneur" as const,
    name: e.name,
    expert: e,
  })),
]);

function table(id: string, round = 7) {
  let s = createGame(
    ["a", "b"].map((id) => ({ id, name: id })),
    { seed: 43, expansion: true },
  );
  while (s.phase !== "actions")
    s = applyCommand(s, s.decision!.playerId, {
      type: "choose",
      optionId: s.decision!.options[0].id,
    });
  s.round = round;
  const p = s.players[s.active];
  p.selected = chosen(id);
  p.wallet = { cash: 2, rock: 0, iron: 0, ore: 0, prime: 0, score: 0 };
  return { s, p };
}
function bonus(id: string, round = 7, mutate?: (v: PlayerView) => void) {
  const { s, p } = table(id, round);
  const v = projectView(s, p.id);
  mutate?.(v);
  const a = v.actions.find((a) => a.id === "role:strategy")!;
  const before = structuredClone(v);
  const n = futureBonus(v, a, prices);
  expect(v).toEqual(before);
  return n;
}
function pick(id: string, side: string) {
  const { s, p } = table("instant");
  p.oripathy = {
    entrepreneur: chosen(id),
    dilemmas: [],
    markers: 0,
    gangSlots: [],
    awards: [],
    blueprint: [],
  };
  const v = projectView(s, p.id);
  v.decision = {
    kind: "o:dilemma",
    playerId: p.id,
    title: "抉择",
    options: [],
  };
  const a: LegalAction = {
    id: side,
    label: side,
    group: "choice",
    command: { type: "choose", optionId: side },
  };
  return futureBonus(v, a, prices);
}

describe("公开持续收益", () => {
  it("即时奖励没有重复计入，末轮仅收一次，实际结算与预测一致", () => {
    expect(bonus("instant")).toBe(0);
    expect(bonus("stream", 8)).toBe(prices.score);
    expect(bonus("stream")).toBeCloseTo(prices.score * (1 + 1 / Math.sqrt(2)));
    const { s, p } = table("stream", 8);
    const played = applyCommand(s, p.id, { type: "role", mode: "strategy" });
    expect(played.players[s.active].wallet.score).toBe(2);
    played.decision = {
      kind: "test",
      playerId: p.id,
      title: "结束",
      options: [
        { id: "go", label: "收尾", steps: [{ kind: "cleanup", actor: p.id }] },
      ],
    };
    const end = applyCommand(played, p.id, { type: "choose", optionId: "go" });
    expect(end.players[s.active].wallet.score).toBe(3);
  });
  it("按剧本实际轮数，收尾队列生成后不再兑本轮", () => {
    expect(
      bonus("stream", 4, (v) => (v.rules = { ...v.rules, rounds: 4 })),
    ).toBe(prices.score);
    expect(bonus("stream", 8, (v) => (v.phase = "cleanup"))).toBe(0);
    expect(bonus("stream", 8, (v) => (v.phase = "finished"))).toBe(0);
  });
  it("固定标记耗尽及强制离场及时停止，资源只能支付一次", () => {
    expect(bonus("limited", 3)).toBeCloseTo(bonus("stream", 7));
    expect(bonus("once", 3)).toBe(prices.score);
    expect(bonus("cost", 3)).toBeCloseTo(bonus("cost", 5));
    expect(bonus("cost", 3)).toBeLessThan(prices.score);
    expect(bonus("cost", 3)).toBeGreaterThan(0);
  });
  it("延迟积木保存临时变量，结算时再读取余额，且只兑一次", () => {
    expect(bonus("defer", 3)).toBe(2 * prices.score);
  });
  it("跨轮积累到门槛可兑现，不假设无来源的采集", () => {
    expect(bonus("chain", 6)).toBeGreaterThan(bonus("chain", 7));
    expect(bonus("chain", 8)).toBe(0);
  });
  it("企业家同一标记的动作互斥，整局一次不会每轮重算", () => {
    expect(pick("unlock", "A")).toBeCloseTo(
      prices.score * (1 + 1 / Math.sqrt(2)),
    );
    expect(pick("unlock", "B")).toBe(prices.score);
  });
  it("先检查行动可用，再消耗标记，延迟效果兑现时已用掉标记", () => {
    expect(pick("deferred", "A")).toBeCloseTo(prices.score / Math.sqrt(2));
    expect(pick("deferred", "B")).toBe(0);
  });
  it("选角色只计两面中较优的一面，行动阶段招募要等下回合", () => {
    const { s, p } = table("stream", 8);
    const v = projectView(s, p.id);
    const select = (kind: string, id: string) => {
      v.decision = { kind, title: "选牌", playerId: p.id, options: [] };
      return futureBonus(
        v,
        {
          id,
          label: id,
          group: "choice",
          command: { type: "choose", optionId: chosen(id) },
        },
        prices,
      );
    };
    expect(select("select-role", "split")).toBe(0);
    expect(select("select-role", "stream")).toBe(prices.score / 2);
    expect(select("operative-draw", "stream")).toBe(0);
    v.round = 7;
    expect(select("operative-draw", "stream")).toBe(prices.score / 2);
    expect(select("operative-retire", "stream")).toBe(-prices.score / 2);
  });
  it("抉择不重复计算已有收尾和即时奖，只新增末轮收尾或终局加分", () => {
    expect(pick("income", "A")).toBeCloseTo((2 * prices.score) / Math.sqrt(2));
    expect(pick("income", "B")).toBeCloseTo(prices.score / Math.sqrt(2));
  });
  it("不读暗牌，未知脚本及不属于工坊的角色回退", () => {
    expect(bonus("opaque")).toBe(0);
    expect(
      bonus(
        "instant",
        7,
        (v) => (v.players.find((p) => p.id === v.me)!.selected = "unknown"),
      ),
    ).toBe(0);
  });
});
