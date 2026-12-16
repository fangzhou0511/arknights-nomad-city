import type { FanModule } from "../types.ts";

export const artificialBeach: FanModule = {
  id: "facility-artificial-beach",
  facilities: [
    {
      card: {
        id: "fan-artificial-beach",
        name: "人工海滩",
        color: "blue",
        cost: { prime: 1, cash: 8 },
        cashCost: 24,
        points: 2,
        copies: 1,
        image: "/assets/fan/316.webp",
      },
      // Kinds go by name; the core tower is one of them.
      cost: ({ cash = 0, ...rest }, city) => {
        const kinds = new Set(
          city
            .filter((v) => v.color === "wild" && !v.special)
            .map((v) => v.name),
        ).size;
        const left = Math.max(0, cash - 2 * kinds);
        return left ? { ...rest, cash: left } : rest;
      },
      note: "城市里每有 1 种彩色设施（核心指挥塔也算），建造费用减少 2 金券，两种付款方式都减，最低减到 0。",
    },
  ],
};
