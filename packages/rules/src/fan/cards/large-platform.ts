import type { FanModule } from "../types.ts";

export const largePlatform: FanModule = {
  id: "pattern-086-1",
  patterns: [
    {
      card: {
        id: "fan-large-platform",
        name: "大型采集平台",
        score: 6,
        level: 2,
        expansion: true,
        image: "/assets/fan/086-1.webp",
        shape: [
          [0, 0, "blue"],
          [1, 0, "red"],
          [1, 1, "blue"],
          [2, 0, "yellow"],
          [2, 1, "yellow"],
          [2, 2, "red"],
        ],
        effect: "fan-large-platform",
        description:
          "本轮禁用角色；支付 16 金券或失去 1 分，立即进行一次免费采集（不付路费），本轮额外执行一次主要行动，可以是特殊行动。",
      },
      special: ({ id, api, step }) => [
        step("payment"),
        api.task("harvest", id, { free: true }),
        api.task("extra-main", id, { special: true }),
      ],
      specialText: () => "付 16 金券或失去 1 分，免费采集，再执行一次主要行动",
    },
  ],
  steps: {
    payment: ({ state, id, player, api }) => {
      const cash = { cash: 16 };
      api.decide(
        state,
        id,
        "大型采集平台：选择支付方式",
        [
          ...(api.canPay(player, cash)
            ? [api.option("cash", "支付 16 金券", [api.pay(id, cash)])]
            : []),
          api.option("score", "失去 1 分", [api.pay(id, { score: 1 })]),
        ],
        "fan:payment",
      );
    },
  },
};
