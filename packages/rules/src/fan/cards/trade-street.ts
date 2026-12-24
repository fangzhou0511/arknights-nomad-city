import type { FanModule } from "../types.ts";

const GOODS = [
  { id: "rock", name: "源岩", price: 3 },
  { id: "ore", name: "源石", price: 3 },
  { id: "iron", name: "异铁", price: 4 },
] as const;
/** A few amounts and the most there is: a list of every number would be long. */
const amounts = (most: number) =>
  [1, 2, 3, 4, 5, most].filter(
    (n, i, all) => n > 0 && n <= most && all.indexOf(n) === i,
  );

export const tradeStreet: FanModule = {
  id: "facility-trade-street",
  facilities: [
    {
      card: {
        id: "fan-trade-street",
        name: "商贸大街",
        color: "blue",
        cost: { rock: 1, ore: 2, iron: 1 },
        cashCost: 12,
        points: 1,
        copies: 1,
        image: "/assets/fan/318.webp",
      },
      entry: ({ step }) => [step("trade")],
      text: "入场：可按单价买入或卖出任意数量的资源，买卖可以穿插，源岩／源石／异铁单价分别为 3／3／4 金券。同一种资源这次只能买或只能卖。",
    },
  ],
  steps: {
    // Comes back after every deal until the player stops or has nothing to deal.
    // Each resource goes one way per visit: buying back what was just sold at
    // the same price changes nothing, and any mix of deals can be made by
    // selling first. So the dealing always comes to an end.
    trade: ({ state, id, player, data, api, step }) => {
      const { wallet } = player;
      const bought: string[] = data.bought ?? [];
      const sold: string[] = data.sold ?? [];
      const again = (deal: { bought?: string; sold?: string }) =>
        step("trade", {
          again: true,
          bought: deal.bought ? [...bought, deal.bought] : bought,
          sold: deal.sold ? [...sold, deal.sold] : sold,
        });
      const deals = GOODS.flatMap(({ id: resource, name, price }) => [
        ...amounts(
          sold.includes(resource) ? 0 : Math.floor(wallet.cash / price),
        ).map((n) =>
          api.option(
            `buy:${resource}:${n}`,
            `买入 ${n} ${name}，支付 ${n * price} 金券`,
            [
              api.pay(id, { cash: n * price }),
              api.gain(id, { [resource]: n }),
              again({ bought: resource }),
            ],
          ),
        ),
        ...amounts(bought.includes(resource) ? 0 : wallet[resource]).map((n) =>
          api.option(
            `sell:${resource}:${n}`,
            `卖出 ${n} ${name}，获得 ${n * price} 金券`,
            [
              api.pay(id, { [resource]: n }),
              api.gain(id, { cash: n * price }),
              again({ sold: resource }),
            ],
          ),
        ),
      ]);
      if (deals.length) {
        api.decide(
          state,
          id,
          "商贸大街：按单价买入或卖出资源，可多次交易",
          [api.option("done", "完成交易", []), ...deals],
          "fan:trade",
        );
        state.decision!.trade = Object.fromEntries(
          GOODS.map(({ id, price }) => [
            id,
            {
              price,
              buy: !sold.includes(id),
              sell: bought.includes(id) ? 0 : wallet[id],
            },
          ]),
        );
      } else if (!data.again)
        api.log(state, id, "没有金券和基础资源，没有在商贸大街交易");
    },
  },
};
