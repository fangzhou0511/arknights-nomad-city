import type { FanModule } from "../types.ts";

const GOODS = [
  { id: "rock", name: "源岩", price: 3 },
  { id: "ore", name: "源石", price: 3 },
  { id: "iron", name: "异铁", price: 4 },
] as const;

export const blackMarket: FanModule = {
  id: "facility-black-market",
  facilities: [
    {
      card: {
        id: "fan-black-market",
        name: "“非法”黑市",
        color: "red",
        cost: { ore: 1, iron: 1 },
        cashCost: 6,
        points: 0,
        copies: 2,
        image: "/assets/fan/107-4.webp",
      },
      entry: ({ step }) => [step("buy")],
      text: "入场：可用金券购买任意数量的资源，源岩／源石／异铁单价分别为 3／3／4 金券。",
    },
  ],
  steps: {
    // Comes back after every purchase until the player stops or runs out.
    buy: ({ state, id, player, data, api, step }) => {
      const { cash } = player.wallet;
      const offers = GOODS.flatMap(({ id: resource, name, price }) => {
        const most = Math.floor(cash / price);
        // A few amounts and the most affordable: a list of every number
        // would run to ninety entries for a rich player.
        return [1, 2, 3, 4, 5, most]
          .filter((n, i, all) => n > 0 && n <= most && all.indexOf(n) === i)
          .map((n) =>
            api.option(
              `${resource}:${n}`,
              `获得 ${n} ${name}，支付 ${n * price} 金券${n === most ? "（最多）" : ""}`,
              [
                api.pay(id, { cash: n * price }),
                api.gain(id, { [resource]: n }),
                step("buy", { again: true }),
              ],
            ),
          );
      });
      if (offers.length) {
        api.decide(
          state,
          id,
          "“非法”黑市：选择购买的资源，可多次购买",
          [api.option("done", "完成购买", []), ...offers],
          "fan:buy",
        );
        state.decision!.trade = Object.fromEntries(
          GOODS.map(({ id, price }) => [id, { price, buy: true, sell: 0 }]),
        );
      } else if (!data.again)
        api.log(state, id, "金券不足，没有在黑市购买资源");
    },
  },
};
