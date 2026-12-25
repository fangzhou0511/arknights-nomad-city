import { describe, expect, it } from "vitest";
import {
  applyCommand,
  getLegalActions,
  projectView,
} from "../packages/rules/src/engine.ts";
import { chooseBotCommand } from "../packages/rules/src/bot.ts";
import { payWays, wayText } from "../packages/rules/src/fan/swaps.ts";
import type { Block } from "../packages/rules/src/mods/blocks.ts";
import type {
  ActionDef,
  ExpertDef,
  ModuleDef,
} from "../packages/rules/src/mods/compile.ts";
import { inspect } from "../packages/rules/src/mods/pack.ts";
import type { GameState } from "../packages/rules/src/types.ts";
import {
  fanApiFor,
  fanExpert,
  fanNotes,
} from "../packages/rules/src/fan/index.ts";
import {
  actor,
  expert,
  go,
  packOf,
  player,
  settle,
  table,
  wallet,
} from "./fixtures/pack-table.ts";

const open = (more: Partial<ActionDef> & { do: Block[] }): ActionDef => ({
  id: "open",
  label: "给大家的行动",
  who: "opponent",
  timing: "quick",
  ...more,
});
const withActions = (...actions: ActionDef[]) => expert({}, [], { actions });
const offered = (g: GameState, id: string) =>
  getLegalActions(g, id).filter((a) => a.label.includes("给大家的行动"));
/** The turn goes on to the next player without the present one doing anything. */
const pass = (g: GameState) => {
  const next = structuredClone(g);
  next.active = (next.active + 1) % next.players.length;
  Object.assign(next, { mainDone: false, mainRemaining: 1, extraOnly: false });
  return next;
};
const rivalOf = (g: GameState, me: string) =>
  g.players.find((p) => p.id !== me)!.id;
/** Plays the whole game with bots and tells what the log had to say. */
function heard(card: ModuleDef, seeds: number[], words: RegExp) {
  const out: string[] = [];
  for (const seed of seeds) {
    let { g } = table(card, seed);
    for (let n = 0; g.phase !== "finished" && n < 5000; n++) {
      const id = actor(g)!;
      g = applyCommand(g, id, chooseBotCommand(projectView(g, id))!);
    }
    expect(g.phase).toBe("finished");
    for (const v of g.log) {
      const m = words.exec(v.text);
      if (m) out.push(m[0]);
    }
  }
  return out;
}

describe("谁做了什么", () => {
  it("移动影响力、盖牌、主要行动、轮到谁，都分得出是我、对手还是任何人", () => {
    const events = [
      "ownMoved",
      "ownActed",
      "ownTurn",
      "rivalMoved",
      "rivalCovered",
      "rivalActed",
      "rivalTurn",
      "anyGained",
      "anyPaid",
      "anyBuilt",
      "anyPlaced",
      "anyMoved",
      "anyRemoved",
      "anyExplored",
      "anyHarvested",
      "anyCityMoved",
      "anyCovered",
      "anySkill",
      "anyActed",
      "anyTurn",
    ];
    const said = heard(
      expert({}, [], {
        on: Object.fromEntries(
          events.map((k) => [
            k,
            [
              { do: "log", text: `{actor == me ? '我' : '别人'}@${k}` },
            ] as Block[],
          ]),
        ),
      }),
      [9, 10],
      /(我|别人)@\w+/,
    );
    const seen = new Set(said);
    expect(
      events.filter((k) => k.startsWith("rival") && seen.has(`我@${k}`)),
    ).toEqual([]);
    expect(
      events.filter((k) => k.startsWith("own") && seen.has(`别人@${k}`)),
    ).toEqual([]);
    expect(
      events.filter((k) => !seen.has(`我@${k}`) && !seen.has(`别人@${k}`)),
    ).toEqual([]);
    // 任何人：我和别人的都听得到
    for (const k of ["anyGained", "anyCovered", "anyActed", "anyTurn"])
      expect([seen.has(`我@${k}`), seen.has(`别人@${k}`)]).toEqual([
        true,
        true,
      ]);
  }, 60000);

  it("主要行动说得出是哪一种，动过的影响力说得出从哪到哪", () => {
    const said = heard(
      expert({}, [], {
        on: {
          anyActed: [{ do: "log", text: "做了@{action}" }],
          anyMoved: [
            {
              do: "log",
              text: "动了@{from.region != null || true}{to != from}",
            },
          ],
        },
      }),
      [9, 11],
      /(做了|动了)@\w+/,
    );
    const seen = new Set(said);
    for (const k of ["deploy", "build", "explore"])
      expect([k, seen.has(`做了@${k}`)]).toEqual([k, true]);
    for (const v of seen)
      expect(v).toMatch(
        /^动了|@(?:deploy|shift|explore|city|build|special|expert)$/,
      );
    expect(seen.has("动了@truetrue")).toBe(true);
  }, 60000);
});

describe("给别人用的行动", () => {
  it("只有对手看得到按钮；每人每回合一次；费用付给我", () => {
    const { g, me } = table(
      withActions(
        open({
          do: [
            { do: "pay", res: { cash: 2 }, who: "actor" },
            { do: "gain", res: { cash: 2 } },
            { do: "gain", res: { score: 1 }, who: "actor" },
          ],
        }),
      ),
    );
    expect(offered(g, me)).toEqual([]);
    const turn = pass(g);
    const [, one, two] = [0, 1, 2].map((i) => g.players[(g.active + i) % 3].id);
    const [act] = offered(turn, one);
    expect(act).toMatchObject({
      group: "quick",
      label: "测试员 · 给大家的行动",
    });
    const before = [me, one].map((id) => ({ ...wallet(turn, id) }));
    const after = applyCommand(turn, one, act.command);
    expect(wallet(after, me).cash - before[0].cash).toBe(2);
    expect(wallet(after, one).cash - before[1].cash).toBe(-2);
    expect(wallet(after, one).score - before[1].score).toBe(1);
    // 用过的人这回合不能再用，另一位还能用
    expect(offered(after, one)).toEqual([]);
    expect(offered(pass(after), two)).toHaveLength(1);
    // 下一回合又能用
    const later = structuredClone(after);
    later.round++;
    expect(offered(later, one)).toHaveLength(1);
  });

  it("可以给所有人；可以占用主要行动；可以整局一次；条件里能看是谁", () => {
    const { g, me } = table(
      withActions(
        open({
          who: "any",
          timing: "main",
          once: true,
          when: "actor.cash >= 5",
          do: [{ do: "gain", res: { score: 1 }, who: "actor" }],
        }),
      ),
    );
    const [act] = offered(g, me);
    expect(act.group).toBe("main");
    const done = applyCommand(g, me, act.command);
    expect(done.mainDone).toBe(true);
    expect(wallet(done, me).score - wallet(g, me).score).toBe(1);
    const next = pass(done);
    next.round++;
    const other = next.players[next.active].id;
    player(next, other).wallet.cash = 4;
    expect(offered(next, other)).toEqual([]);
    player(next, other).wallet.cash = 5;
    const [too] = offered(next, other);
    const last = applyCommand(next, other, too.command);
    expect(wallet(last, other).score - wallet(next, other).score).toBe(1);
    const again = pass(pass(pass(last)));
    again.round++;
    expect(offered(again, other)).toEqual([]);
  });

  it("带标识的，几个人合起来每回合一次", () => {
    const card = withActions(
      open({ uses: 1, side: "A", do: [{ do: "gain", res: { cash: 1 } }] }),
    );
    card.expert!.dilemmas[0].marked = ["A"];
    const { g, me } = table(card);
    player(g, me).oripathy!.dilemmas = [
      { round: 1, side: "A", marker: true, used: false },
    ];
    const turn = pass(g);
    const one = turn.players[turn.active].id;
    const after = applyCommand(turn, one, offered(turn, one)[0].command);
    const next = pass(after);
    expect(offered(next, next.players[next.active].id)).toEqual([]);
  });

  it("两个技能各有标识：选这一面时各拿 1 个影响力，各算各的", () => {
    const stamped = (id: string, own: boolean) =>
      open({
        id,
        label: `给大家的行动${id}`,
        who: "any",
        uses: 1,
        side: "A",
        ...(own ? { own: true, stamp: true } : {}),
        do: [{ do: "gain", res: { cash: 1 } }],
      });
    const card = withActions(stamped("one", false), stamped("two", true));
    card.expert!.dilemmas[0].marked = ["A"];
    const { g, me } = table(card);
    const p = player(g, me);
    p.oripathy!.dilemmas = [];
    const before = fanApiFor(g).stock(g, me);
    // 正在选第 1 回合的抉择，点 A
    const pick = {
      kind: "o:dilemma-at",
      actor: me,
      data: { round: 1, side: "A" },
    };
    g.decision = {
      playerId: me,
      title: "抉择",
      kind: "o:dilemma",
      options: [{ id: "A", label: "A", steps: [pick] }],
    };
    const chosen = applyCommand(g, me, getLegalActions(g, me)[0].command);
    expect(fanApiFor(chosen).stock(chosen, me)).toBe(before - 2);
    const shown = (s: GameState) => fanNotes(player(s, me)).map((v) => v.value);
    expect(shown(chosen)).toEqual(["未使用"]);
    const turn = chosen;
    const both = offered(turn, me);
    expect(both).toHaveLength(2);
    // 用掉一个，另一个还在
    const after = applyCommand(turn, me, both[1].command);
    expect(offered(after, me).map((v) => v.id)).toEqual([both[0].id]);
    expect(shown(after)).toEqual(["已使用"]);
    // 标识只有一个：对手也不能再用这个技能
    expect(
      offered(pass(after), rivalOf(after, me)).map((v) => v.label),
    ).toEqual(["测试员 · 给大家的行动one"]);
    expect(player(after, me).oripathy!.dilemmas[0].used).toBe(false);
    const done = applyCommand(after, me, offered(after, me)[0].command);
    expect(offered(done, me)).toEqual([]);
    // 回合结束移回「未使用」，影响力一直占着
    fanExpert(player(done, me).oripathy!.entrepreneur)!.endRound!(
      player(done, me),
    );
    expect(shown(done)).toEqual(["未使用"]);
    expect(fanApiFor(done).stock(done, me)).toBe(before - 2);
  });

  it("人机会用，也打得完", () => {
    heard(
      withActions(
        open({ who: "any", do: [{ do: "gain", res: { cash: 1 } }] }),
        open({
          id: "second",
          timing: "main",
          do: [{ do: "gain", res: { score: 1 }, who: "actor" }],
        }),
      ),
      [9],
      /不看/,
    );
  }, 30000);
});

describe("开斯特：把专属角色牌盖给别人", () => {
  const agent = (block: Partial<Block> = {}, more: Partial<ExpertDef> = {}) => {
    const card = expert(
      {},
      [{ do: "coverRole", from: "attached", to: "rival", ...block }],
      { attached: ["hat"], back: { label: "灰礼帽" }, ...more },
    );
    return {
      ...card,
      roles: [
        {
          id: "hat",
          name: "灰礼帽",
          image: "/assets/oripathy/1403.webp",
          strategyText: "获得 10 金券。",
          tacticText: "获得 1 分。",
          strategy: [{ do: "gain", res: { cash: 10 } }],
          tactic: [{ do: "gain", res: { score: 1 } }],
        },
      ],
    } as ModuleDef;
  };
  const deal = (card: ModuleDef) => {
    const t = table(card);
    const hat = `fan-m${t.hash}-hat`;
    if (!player(t.g, t.me).hand.includes(hat)) player(t.g, t.me).hand.push(hat);
    for (const p of t.g.players)
      if (p.id !== t.me) p.hand = p.hand.filter((r) => r !== hat);
    return { ...t, hat };
  };

  it("选一名对手、付钱、他多一张盖着的牌，轮到他时能用一个技能", () => {
    const { g, me, hat } = deal(agent({ cost: { cash: 2 } }));
    const rival = rivalOf(g, me);
    const { g: next, asked } = go(g, me, player(g, rival).name, "灰礼帽");
    expect(asked).toHaveLength(2);
    expect(asked[0]).toContain("支付 2 金券，给谁额外盖放");
    expect(wallet(next, me).cash - wallet(g, me).cash).toBe(-2);
    expect(player(next, me).hand).not.toContain(hat);
    expect(player(next, rival).coveredFlows).toContain(hat);
    // 别人不知道盖的是哪张
    const third = g.players.find((p) => p.id !== me && p.id !== rival)!.id;
    const says = (id: string) =>
      projectView(next, id).log.some((v) => v.text.includes("盖放的是灰礼帽"));
    expect([says(me), says(rival), says(third)]).toEqual([true, true, false]);

    const turn = structuredClone(next);
    turn.active = player(turn, rival).seat;
    const modes = getLegalActions(turn, rival).filter((a) =>
      a.label.startsWith("灰礼帽"),
    );
    expect(modes.map((a) => a.label)).toEqual([
      "灰礼帽 · 策略",
      "灰礼帽 · 计谋",
    ]);
    const used = applyCommand(turn, rival, modes[0].command);
    expect(wallet(used, rival).cash - wallet(turn, rival).cash).toBe(10);
  });

  it("可以不盖；没钱、没牌、条件不对就不问", () => {
    const { g, me, hat } = deal(agent({ cost: { cash: 2 } }));
    const no = go(g, me, "不盖放");
    expect(player(no.g, me).hand).toContain(hat);
    expect(wallet(no.g, me).cash).toBe(wallet(g, me).cash);
    const poor = structuredClone(g);
    player(poor, me).wallet.cash = 1;
    expect(go(poor, me).asked).toEqual([]);
    const picky = deal(agent({ taker: "taker.cash > 999" }));
    expect(go(picky.g, picky.me).asked).toEqual([]);
  });

  it("对手做了某件事，直接给那位玩家盖", () => {
    const card = agent(
      {},
      {
        actions: [
          open({
            timing: "quick",
            do: [
              { do: "coverRole", from: "attached", to: "actor", must: true },
            ],
          }),
        ],
      },
    );
    const { g, me, hat } = deal(card);
    const turn = pass(g);
    const one = turn.players[turn.active].id;
    const { g: next } = settle(
      applyCommand(turn, one, offered(turn, one)[0].command),
      "灰礼帽",
    );
    expect(player(next, me).hand).not.toContain(hat);
    expect(player(next, one).coveredFlows).toContain(hat);
  });
});

describe("十一世：让别人用一次盖着的角色牌", () => {
  const pope = (block: Partial<Block> = {}) =>
    withActions(
      open({
        do: [
          {
            do: "letRole",
            who: "actor",
            from: "selected",
            side: "one",
            cost: { cash: 4 },
            toOwner: true,
            ...block,
          },
          { do: "gain", res: { score: 1 } },
        ],
      }),
    );
  const ready = (card: ModuleDef) => {
    const t = table(card);
    const g = pass(t.g);
    const one = g.players[g.active];
    for (const p of g.players) {
      p.hand = p.hand.filter((r) => r !== "elysium");
      p.discard = p.discard.filter((r) => r !== "elysium");
      if (p.selected === "elysium") p.selected = null;
    }
    one.selected = "elysium";
    one.revealed = false;
    one.wallet.cash = 20;
    return { ...t, g, one: one.id };
  };

  it("对手自己按，选一个技能，钱付给我，用完进弃牌", () => {
    const { g, me, one } = ready(pope());
    const [act] = offered(g, one);
    const asked = applyCommand(g, one, act.command);
    expect(asked.decision!.playerId).toBe(one);
    expect(asked.decision!.title).toContain("支付 4 金券");
    expect(asked.decision!.options.map((o) => o.label)).toEqual([
      "本回合盖放 · 极境 · 策略",
      "本回合盖放 · 极境 · 计谋",
      "不使用",
    ]);
    const { g: next } = settle(asked, "策略");
    expect(player(next, one).selected).toBeNull();
    expect(
      [
        player(next, one).discard,
        player(next, one).persistent.map((v) => v.roleId),
      ]
        .flat()
        .filter((r) => r === "elysium"),
    ).toHaveLength(1);
    expect(wallet(next, me).cash - wallet(g, me).cash).toBeGreaterThanOrEqual(
      4,
    );
    expect(wallet(next, me).score - wallet(g, me).score).toBe(1);
  });

  it("可以留在原处；可以两个技能都用；可以只限某种牌", () => {
    const stay = ready(pope({ after: "stay", side: "tactic" }));
    const a = settle(
      applyCommand(stay.g, stay.one, offered(stay.g, stay.one)[0].command),
      "计谋",
    );
    const p = player(a.g, stay.one);
    expect(
      [p.selected, ...p.discard, ...p.persistent.map((v) => v.roleId)].filter(
        (r) => r === "elysium",
      ),
    ).toHaveLength(1);
    const both = ready(pope({ side: "both" }));
    const b = applyCommand(
      both.g,
      both.one,
      offered(both.g, both.one)[0].command,
    );
    expect(b.decision!.options[0].label).toContain("策略和计谋");
    const none = ready(pope({ only: "!role.isStarting && role.isStarting" }));
    const c = applyCommand(
      none.g,
      none.one,
      offered(none.g, none.one)[0].command,
    );
    expect(c.decision).toBeNull();
  });

  it("别人看不到他有哪些牌", () => {
    const { g, me, one } = ready(pope({ from: "hand" }));
    const asked = applyCommand(g, one, offered(g, one)[0].command);
    expect(
      JSON.stringify(projectView(asked, me).decision ?? null),
    ).not.toContain("手牌 ·");
  });
});

describe("马丁：建造时少付、换着付", () => {
  const swap = { index: 0, owner: "a", source: "测试员", most: 1 };
  it("减免不用问要不要：只剩付得最少的账单", () => {
    expect(
      payWays({ rock: 2, iron: 1 }, [
        { ...swap, pay: {}, for: { basic: 1 }, most: 2 },
      ]).map(wayText),
    ).toEqual([
      "少付 2 源岩：0 源岩、0 源石、1 异铁、0 金券",
      "少付 1 源岩、1 异铁：1 源岩、0 源石、0 异铁、0 金券",
    ]);
    // 造价没那么多，就减到零
    expect(
      payWays({ cash: 2 }, [{ ...swap, pay: {}, for: { cash: 5 } }]).map(
        wayText,
      ),
    ).toEqual(["少付 2 金券：0 源岩、0 源石、0 异铁、0 金券"]);
    // 没有可减的，照原价
    expect(
      payWays({ cash: 2 }, [{ ...swap, pay: {}, for: { basic: 1 } }]).map(
        wayText,
      ),
    ).toEqual(["照常支付：0 源岩、0 源石、0 异铁、2 金券"]);
  });

  it("减免和人机", () => {
    heard(
      expert({}, [], {
        swaps: [{ who: "any", pay: {}, for: { basic: 1, cash: 2 } }],
      }),
      [9],
      /不看/,
    );
  }, 30000);
});

it("写错了会指出来", () => {
  const bad = expert(
    {},
    [
      { do: "coverRole", from: "attached", to: "rival", cost: { gold: 1 } },
      { do: "letRole", from: "nowhere", side: "one", after: "discard" },
    ],
    {
      actions: [open({ who: "nobody" as never, do: [] })],
    },
  );
  expect(inspect(packOf(bad)).map((v) => v.at)).toContain(
    "cards.0.expert.actions.0.who",
  );
});
