import { describe, expect, it } from "vitest";
import { blockEffects } from "../packages/rules/src/bot-effect-blocks.ts";
import {
  applyCommand,
  createGame,
  projectView,
} from "../packages/rules/src/engine.ts";
import type { Block } from "../packages/rules/src/mods/blocks.ts";
import { compile } from "../packages/rules/src/mods/compile.ts";
import { installModules } from "../packages/rules/src/mods/register.ts";
import type { Reward } from "../packages/rules/src/types.ts";

function game() {
  const s = createGame(
    ["a", "b", "c"].map((id) => ({ id, name: id })),
    { seed: 30 },
  );
  s.phase = "actions";
  s.parallel = null;
  s.queue = [];
  s.round = 4;
  s.players[0].wallet = {
    cash: 1,
    rock: 0,
    ore: 0,
    iron: 0,
    prime: 0,
    score: 0,
  };
  return s;
}
const view = () => projectView(game(), "a");
const gain = (reward: Reward) => ({ kind: "gain", reward });
const chain: Block[] = [
  { do: "gain", res: { cash: "min(round, 5)" } },
  {
    do: "if",
    if: "canPay({cash: 5})",
    then: [
      { do: "pay", res: { cash: 5, score: 1 } },
      {
        do: "gain",
        when: "me.cash == 0 && me.score < 0",
        res: { score: "playerCount + 1" },
      },
    ],
    else: [{ do: "gain", res: { rock: 1 } }],
  },
  {
    do: "repeat",
    times: 2,
    as: "i",
    body: [{ do: "gain", res: { cash: "i + iNo" } }],
  },
  {
    do: "while",
    while: "me.cash >= 2",
    body: [
      { do: "pay", res: { cash: 2 } },
      { do: "gain", res: { iron: 1 } },
    ],
  },
  { do: "pay", res: { prime: 1 } },
  { do: "gain", res: { score: 99 } },
];
describe("工坊公开积木预估", () => {
  it("支付、可负分、循环序号及中途断费与真实积木结算一致", () => {
    const s = game();
    const v = projectView(s, "a");
    const before = structuredClone(v);
    const effects = blockEffects(v, chain);
    expect(effects).toEqual([
      gain({ cash: 4 }),
      gain({ cash: -5, score: -1 }),
      gain({ score: 4 }),
      gain({ cash: 1 }),
      gain({ cash: 3 }),
      gain({ cash: -2 }),
      gain({ iron: 1 }),
      gain({ cash: -2 }),
      gain({ iron: 1 }),
    ]);
    expect(v).toEqual(before);
    const id = "bot-effect-preview";
    installModules([
      compile(
        { id, kind: "role", name: "积木核对", parts: { chain } },
        { module: id, id: (name) => name },
      ),
    ]);
    s.decision = {
      kind: "test",
      playerId: "a",
      title: "积木核对",
      options: [
        {
          id: "go",
          label: "确认",
          steps: [
            {
              kind: "fan:" + id + ":run",
              actor: "a",
              data: { f: [{ p: "parts.chain", i: 0 }], v: {} },
            },
          ],
        },
      ],
    };
    const after = applyCommand(s, "a", { type: "choose", optionId: "go" });
    expect(after.players[0].wallet).toEqual({
      ...v.players[0].wallet,
      cash: 0,
      score: 3,
      iron: 2,
    });
  });
  it("无钱支付不会凭空算后续的分数，付款分支不成立时执行否则", () => {
    expect(
      blockEffects(view(), [
        { do: "pay", res: { cash: 2 } },
        { do: "gain", res: { score: 4 } },
      ]),
    ).toEqual([]);
    expect(blockEffects(view(), chain.slice(1, 2))).toEqual([
      gain({ rock: 1 }),
    ]);
  });
  it("按公开玩家列表与基础资源顺序遍历，保留局部计数和跳出语义", () => {
    expect(
      blockEffects(view(), [
        { do: "set", name: "n", to: "count(filter(others,p => p.cash >= 0))" },
        {
          do: "each",
          in: "basics",
          as: "r",
          body: [
            { do: "break", when: "rNo == n" },
            { do: "gain", res: "some(r, rNo+1)" },
          ],
        },
        { do: "gain", res: { score: "me.basicTotal" } },
        { do: "stop" },
        { do: "dice" },
      ]),
    ).toEqual([gain({ rock: 1 }), gain({ ore: 2 }), gain({ score: 3 })]);
  });
  it("设施、角色、企业与企业家抉择只读调用方提供的上下文", () => {
    const v = view();
    v.players[0].enterprise.bank = 2;
    expect(
      blockEffects(
        v,
        [
          {
            do: "gain",
            when: "self == 'agent' && side == 'B' && round == 7 && cell == 'c'",
            res: { cash: "level(company)" },
          },
        ],
        { role: "agent", side: "B", round: 7, cell: "c", company: "bank" },
      ),
    ).toEqual([gain({ cash: 2 })]);
    expect(
      blockEffects(v, [{ do: "gain", res: { score: "count(market)" } }], {
        cell: "c",
      }),
    ).toBeUndefined();
  });
  it("可估算基本放置、移除、升级，若后续读取变动后的未知状态就回退", () => {
    const steps = [
      { do: "place", count: "playerCount-1" },
      { do: "remove", whose: "opponent" },
      { do: "upgrade", count: 2 },
    ];
    expect(blockEffects(view(), steps)).toEqual([
      { kind: "place", count: 2 },
      { kind: "remove", count: 1, who: "opponent" },
      { kind: "upgrade", count: 2 },
    ]);
    for (const key of ["me.stock", "level('bank')", "me.cash"])
      expect(
        blockEffects(view(), [...steps, { do: "gain", res: { score: key } }]),
      ).toBeUndefined();
  });
  it("可能用标记代付时不假定具体支付方式", () => {
    const v = view();
    v.players[0].persistent.push({
      roleId: "passenger",
      markers: 1,
      stash: [],
    });
    expect(
      blockEffects(v, [
        { do: "gain", when: "canPay({rock:1})", res: { cash: 1 } },
      ]),
    ).toEqual([gain({ cash: 1 })]);
    expect(blockEffects(v, [{ do: "pay", res: { rock: 1 } }])).toBeUndefined();
  });
  it("不读盖牌或手牌，不把未知的后半段当零收益", () => {
    const v = view();
    let reads = 0;
    for (const p of v.players)
      for (const key of ["hand", "selected"])
        Object.defineProperty(p, key, {
          get() {
            reads++;
            throw new Error("不能读暗牌");
          },
        });
    expect(blockEffects(v, [{ do: "gain", res: { cash: "me.cash" } }])).toEqual(
      [gain({ cash: 1 })],
    );
    for (const b of [
      { do: "dice" },
      { do: "choose" },
      { do: "gain", who: "others", res: { cash: 2 } },
      { do: "place", at: "nodes" },
      { do: "upgrade", all: true },
      { do: "if", if: true, every: 2, then: [] },
      { do: "gain", res: { score: "count(me.hand)" } },
      { do: "gain", res: { score: "first(others).selected == 'a' ? 1 : 0" } },
      { do: "gain", res: { score: "notAFunction()" } },
    ])
      expect(
        blockEffects(v, [{ do: "gain", res: { cash: 5 } }, b]),
      ).toBeUndefined();
    expect(reads).toBe(0);
  });
  it("限制循环次数、嵌套、总步数与表达式规模", () => {
    const cycle: Block[] = [];
    cycle.push({ do: "if", if: true, then: cycle });
    for (const steps of [
      cycle,
      [{ do: "while", while: true, body: [] }],
      [{ do: "repeat", times: 1000000, body: [] }],
      [
        {
          do: "repeat",
          times: 10,
          body: [
            {
              do: "repeat",
              times: 10,
              body: [{ do: "gain", res: { cash: 1 } }],
            },
          ],
        },
      ],
      [{ do: "gain", res: { cash: "1+".repeat(200) + "1" } }],
    ])
      expect(blockEffects(view(), steps)).toBeUndefined();
  });
});
