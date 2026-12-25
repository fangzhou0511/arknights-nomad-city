import { describe, expect, it } from "vitest";
import {
  applyCommand,
  getLegalActions,
  projectView,
} from "../packages/rules/src/engine.ts";
import { walletAfterBuild } from "../apps/web/src/build-preview.ts";
import { chooseBotCommand } from "../packages/rules/src/bot.ts";
import { payWays, wayText } from "../packages/rules/src/fan/swaps.ts";
import type { Block } from "../packages/rules/src/mods/blocks.ts";
import { inspect } from "../packages/rules/src/mods/pack.ts";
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

const trade = { do: "exchange", from: { score: 1 }, to: { prime: 1 } };

describe("资源转换", () => {
  it("得到分数时，可以把分数换成至纯源石；换不换由得到的人决定", () => {
    const { g, me } = table(
      expert({}, [{ do: "gain", res: { score: 2 }, who: "players" }], {
        on: {
          rivalGained: [
            {
              do: "if",
              if: "reward.score >= 1",
              then: [{ ...trade, who: "actor", most: "reward.score" }],
            },
          ],
        },
      }),
    );
    const [one, two] = g.players.filter((p) => p.id !== me).map((p) => p.id);
    const { g: next, asked } = go(g, me, "获得 2 至纯源石");
    // 自己得到的不问，两个对手各问一次
    expect(asked).toHaveLength(2);
    const got = [one, two].map((id) => [
      wallet(next, id).score - wallet(g, id).score,
      wallet(next, id).prime - wallet(g, id).prime,
    ]);
    expect(got.sort()).toEqual([
      [0, 2],
      [2, 0],
    ]);
    expect(wallet(next, me).score - wallet(g, me).score).toBe(2);
  });

  it("没有那么多就不问；一定要换的直接换；换几次可以自己选", () => {
    const must = table(
      expert({}, [
        { ...trade, from: { cash: 10 }, to: { iron: 1 }, most: 3, must: true },
      ]),
    );
    player(must.g, must.me).wallet.cash = 25;
    const a = go(must.g, must.me);
    expect(a.asked).toEqual([]);
    expect(wallet(a.g, must.me)).toMatchObject({ cash: 5, iron: 11 });

    const may = table(
      expert({}, [{ ...trade, from: { rock: 2 }, to: { cash: 5 }, most: 9 }]),
    );
    const before = wallet(may.g, may.me).cash;
    const b = go(may.g, may.me, "支付 6 源岩");
    expect(b.asked[0]).toContain("最多 4 次");
    expect(wallet(b.g, may.me)).toMatchObject({ rock: 3, cash: before + 15 });

    player(may.g, may.me).wallet.rock = 1;
    expect(go(may.g, may.me).asked).toEqual([]);
  });

  it("整笔出售时中途被技能问到，卖掉的算数，答完接着卖", () => {
    const { g, me } = table(
      expert({}, [{ do: "sell", prices: { rock: 3, iron: 4 } }], {
        on: {
          gained: [
            {
              do: "if",
              if: "reward.cash >= 1",
              then: [{ ...trade, from: { cash: 3 }, to: { prime: 1 } }],
            },
          ],
        },
      }),
    );
    Object.assign(wallet(g, me), { rock: 4, iron: 4, cash: 0, prime: 0 });
    let s = applyCommand(
      g,
      me,
      getLegalActions(g, me).find((a) => a.command.type === "ability")!.command,
    );
    while (s.decision && s.decision.kind !== "sell")
      s = applyCommand(s, me, {
        type: "choose",
        optionId: s.decision.options[0].id,
      });
    const sell = (from: typeof s, amounts: Record<string, number>) =>
      applyCommand(from, me, { type: "trade", trade: amounts });
    const asked = sell(s, { rock: -2, iron: -1 });
    expect(asked.revision).toBe(s.revision + 1);
    expect(asked.decision).toMatchObject({ playerId: me });
    expect(asked.decision!.kind).not.toBe("sell");
    // 两种一起卖，先成交的留下，另一种还没卖
    const sold = [4 - wallet(asked, me).rock, 4 - wallet(asked, me).iron];
    expect(sold).toEqual([2, 0]);
    let after = asked;
    while (after.decision && after.decision.kind !== "sell")
      after = applyCommand(after, me, {
        type: "choose",
        optionId: after.decision.options[0].id,
      });
    expect(after.decision?.trade?.iron).toMatchObject({ price: 4, sell: 4 });
    expect(wallet(sell(after, { iron: -1 }), me).iron).toBe(3);
  });

  it("自己得到东西又得到东西，不会没完没了", () => {
    const { g, me } = table(
      expert({}, [{ do: "gain", res: { rock: 1 } }], {
        on: { gained: [{ do: "gain", res: { rock: 1, cash: 1 } }] },
      }),
    );
    const before = { ...wallet(g, me) };
    let next = go(g, me).g;
    expect(wallet(next, me).rock).toBe(before.rock + 2);
    expect(wallet(next, me).cash).toBe(before.cash + 1);
    // 下一次照样触发
    expect(
      Object.keys(player(next, me).fanState ?? {}).flatMap((k) =>
        Object.keys(player(next, me).fanState![k]).filter((v) =>
          v.startsWith("busy"),
        ),
      ),
    ).toEqual([]);
  });
});

describe("对手做了什么以后", () => {
  it("对手付钱、放影响力、探索、触发特效都会通知，自己的不算", () => {
    const seen = [
      "rivalPaid",
      "rivalPlaced",
      "rivalBuilt",
      "rivalExplored",
      "rivalUpgraded",
      "rivalTriggered",
      "rivalSkill",
      "rivalCityMoved",
      "rivalHarvested",
      "rivalDeclared",
      "rivalRemoved",
      "rivalGained",
      "gained",
      "paid",
      "placed",
      "explored",
      "ownUpgraded",
      "ownTriggered",
      "ownDeclared",
    ];
    const card = expert({}, [], {
      on: Object.fromEntries(
        seen.map((k) => [
          k,
          [
            { do: "log", text: `{actor == me ? '我' : '别人'}@${k}` },
          ] as Block[],
        ]),
      ),
    });
    const heard = new Set<string>();
    let wrong = 0;
    for (const seed of [9, 10]) {
      let { g } = table(card, seed);
      for (let n = 0; g.phase !== "finished" && n < 5000; n++) {
        const id = actor(g)!;
        g = applyCommand(g, id, chooseBotCommand(projectView(g, id))!);
        for (const v of g.log) {
          const m = /(我|别人)@(\w+)/.exec(v.text);
          if (!m) continue;
          heard.add(m[2]);
          if ((m[1] === "别人") !== m[2].startsWith("rival")) wrong++;
        }
      }
      expect(g.phase).toBe("finished");
    }
    expect(wrong).toBe(0);
    expect(seen.filter((v) => !heard.has(v))).toEqual([]);
  }, 60000);
});

describe("建设时换一种付法", () => {
  it("算得出每一种账单，一样的不重复", () => {
    const swap = {
      index: 0,
      owner: "a",
      source: "测试员",
      pay: { cash: 2 },
      for: { basic: 1 },
      most: 2,
    };
    const ways = payWays({ rock: 2, iron: 1 }, [swap]);
    expect(ways.map(wayText)).toEqual([
      "照常支付：2 源岩、0 源石、1 异铁、0 金券",
      "2 金券替代 1 源岩：1 源岩、0 源石、1 异铁、2 金券",
      "2 金券替代 1 异铁：2 源岩、0 源石、0 异铁、2 金券",
      "4 金券替代 2 源岩：0 源岩、0 源石、1 异铁、4 金券",
      "4 金券替代 1 源岩、1 异铁：1 源岩、0 源石、0 异铁、4 金券",
    ]);
    expect(
      payWays({ cash: 7 }, [
        { ...swap, pay: { prime: 1 }, for: { cash: 5 }, most: 3 },
      ]).map(wayText)[1],
    ).toBe("1 至纯源石替代 5 金券：0 源岩、0 源石、0 异铁、2 金券、1 至纯源石");
  });

  const build = [{ do: "build", from: "market" }] as Block[];
  it("对手付给我；用过以后我做自己的事；条件里能看是哪张设施", () => {
    const card = expert({}, [], {
      swaps: [
        {
          pay: { cash: 3 },
          for: { basic: 2 },
          toOwner: true,
          when: "facility != ''",
          do: [{ do: "gain", res: { score: "count" } }],
        },
      ],
    });
    const { g, me } = table(card);
    // 轮到一名对手，基础资源一个都没有，只有金券
    const rival = g.players[(g.active + 1) % 3];
    g.active = rival.seat;
    Object.assign(rival.wallet, {
      rock: 1,
      ore: 1,
      iron: 1,
      prime: 0,
      cash: 30,
    });
    const offers = getLegalActions(g, rival.id).filter((a) =>
      /建设/.test(a.label),
    );
    expect(offers.length).toBeGreaterThan(0);
    let next = applyCommand(g, rival.id, offers[0].command);
    const way = next.decision!.options.find((o) =>
      / · (?!.*金券)/.test(o.label),
    )!;
    expect(way).toBeTruthy();
    const before = { ...wallet(g, me) };
    const done = settle(next, way.label, "3 金券替代 2");
    expect(done.asked.some((v) => v.includes("可以换一种付法"))).toBe(true);
    expect(wallet(done.g, me).cash - before.cash).toBe(3);
    expect(wallet(done.g, me).score - before.score).toBe(1);
    // 我自己不能用给对手的付法
    expect(
      walletAfterBuild(projectView(g, rival.id), "1 源岩", "resources"),
    ).toBeNull();
    expect(
      walletAfterBuild(projectView(g, me), "1 源岩", "resources"),
    ).toBeTruthy();
  });

  it("写错的付法会被检查出来；人机能打完整局", () => {
    const bad = expert({}, build, {
      swaps: [{ pay: { gold: 1 } as never, for: {}, most: 0 }],
    });
    expect(inspect(packOf(bad)).map((v) => v.at)).toEqual([
      "cards.0.expert.swaps.0.for",
      "cards.0.expert.swaps.0.pay",
      "cards.0.expert.swaps.0.most",
    ]);
    let { g } = table(
      expert({}, build, {
        swaps: [
          { who: "any", pay: { cash: 2 }, for: { basic: 1 }, most: 3 },
          { who: "self", pay: { prime: 1 }, for: { cash: 6 }, do: [trade] },
        ],
        subsidy: "round >= 3",
        on: { gained: [{ ...trade, when: "reward.score >= 1" }] },
      }),
      9,
    );
    for (let n = 0; g.phase !== "finished" && n < 5000; n++) {
      const id = actor(g)!;
      g = applyCommand(g, id, chooseBotCommand(projectView(g, id))!);
    }
    expect(g.phase).toBe("finished");
  }, 30000);
});
