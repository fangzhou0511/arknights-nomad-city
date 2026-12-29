import { expect, it } from "vitest";
import { projectView, regionStandings } from "../packages/rules/src/engine.ts";
import { describeRule } from "../packages/rules/src/mods/overrides.ts";
import { inspect } from "../packages/rules/src/mods/pack.ts";
import type { GameState } from "../packages/rules/src/types.ts";
import { expert, go, packOf, player, table } from "./fixtures/pack-table.ts";
import { install, start, until } from "./fixtures/scenario-pack.ts";

const fuel = { id: "fuel", name: "燃料", min: 0, max: 9, start: 3 };

it("组合费用只扣选中的付法，缺少任一项时整组不扣也不发奖励", () => {
  const card = expert({}, [
    { do: "payBasket", name: "通行" },
    { do: "gain", res: { score: 2 } },
  ]);
  card.economy = {
    goods: [fuel],
    baskets: [
      {
        name: "通行",
        choices: [
          { fuel: 3, cash: 4 },
          { fuel: 1, iron: 5 },
        ],
      },
    ],
  };
  const { g, me } = table(card);
  const p = player(g, me);
  expect(p.goods?.fuel).toBe(3);
  const paid = go(g, me, "异铁");
  expect(paid.asked).toEqual([me + "|选择「通行」的付法"]);
  expect(player(paid.g, me)).toMatchObject({
    goods: { fuel: 2 },
    wallet: { ...p.wallet, iron: p.wallet.iron - 5, score: p.wallet.score + 2 },
  });
  p.wallet.iron = 4;
  const automatic = go(g, me);
  expect(automatic.asked).toEqual([]);
  expect(player(automatic.g, me)).toMatchObject({
    goods: { fuel: 0 },
    wallet: { ...p.wallet, cash: p.wallet.cash - 4, score: p.wallet.score + 2 },
  });
  p.goods!.fuel = 2;
  const short = go(g, me).g;
  expect(player(short, me).goods).toEqual({ fuel: 2 });
  expect(player(short, me).wallet).toEqual(p.wallet);
  expect(short.log.some((e) => e.text.includes("付不起「通行」"))).toBe(true);
});

it("回合产量向下取整，刚兑换的资源到下回合才参与下一次兑换", () => {
  const cards = install(
    { rules: { rounds: 5 } },
    {
      economy: {
        goods: [
          {
            ...fuel,
            start: 0,
            growth: 3,
            yield: 150,
            convert: { take: 2, to: "steam", give: 1 },
          },
          {
            ...fuel,
            id: "steam",
            name: "蒸汽",
            start: 0,
            convert: { take: 2, to: "power", give: 1 },
          },
          { ...fuel, id: "power", name: "电力", start: 0 },
        ],
      },
    },
  );
  const turn = (g: GameState, round: number) =>
    until(g, (s) => s.phase === "actions" && s.round === round && !s.decision);
  const first = turn(start(2, cards), 1);
  const second = turn(first, 2);
  const third = turn(second, 3);
  for (const p of first.players) {
    expect(p.goods).toEqual({ fuel: 0, steam: 0, power: 0 });
    expect(player(second, p.id).goods).toEqual({ fuel: 0, steam: 2, power: 0 });
    expect(player(third, p.id).goods).toEqual({ fuel: 0, steam: 2, power: 1 });
  }
  expect(turn(JSON.parse(JSON.stringify(second)), 3)).toEqual(third);
});

it("两个冲突的城市控制力覆盖按优先级生效，只影响指定座位和回合", () => {
  const cards = install(
    { rules: { rounds: 5 } },
    {
      overrides: [
        {
          key: "control",
          mode: "set",
          value: 6,
          priority: 1,
          seat: 1,
          through: 2,
        },
        {
          key: "control",
          mode: "set",
          value: 4,
          priority: 2,
          seat: 1,
          from: 2,
          through: 2,
        },
      ],
    },
  );
  const g = start(2, cards);
  g.players[0].city = "A-01";
  g.players[1].city = "A-02";
  for (const [round, strength] of [
    [1, 6],
    [2, 4],
    [3, 2],
  ]) {
    g.round = round;
    const a = regionStandings(g).find((row) => row.region === "A")!;
    expect(a.players.map((p) => p.city)).toEqual([strength, 2]);
    expect(a.winner).toBe(round === 3 ? null : "a");
    expect(
      projectView(g, "b").regionStandings?.find((row) => row.region === "A"),
    ).toEqual(a);
    const detail = describeRule(g, "control", 2, { owner: "a" });
    expect(detail.result).toBe(strength);
    if (round === 2)
      expect(
        detail.rows.find((r) => r.source.priority === 1)?.reason,
      ).toContain("更高优先");
  }
});

it("导入时拒绝自动兑换循环、无效分母和没有定义的付费组合", () => {
  const card = expert({}, [{ do: "payBasket", name: "未知" }]);
  card.economy = {
    goods: [
      { ...fuel, convert: { take: 1, to: "steam", give: 2 } },
      {
        ...fuel,
        id: "steam",
        name: "蒸汽",
        convert: { take: 2, to: "fuel", give: 1 },
      },
    ],
  };
  card.overrides = [{ key: "control", priority: 2, mode: "div", value: 0 }];
  const problems = inspect(packOf(card));
  expect(problems).toContainEqual({
    at: "cards.0.economy.goods",
    text: expect.stringContaining("兑换存在循环"),
  });
  expect(problems).toContainEqual({
    at: "cards.0.expert.actions.0.do.0.name",
    text: expect.stringContaining("组合费用"),
  });
  expect(problems).toContainEqual({
    at: "cards.0.overrides.0.value",
    text: expect.stringContaining("1～99"),
  });
});
