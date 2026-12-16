import type { FanModule } from "../types.ts";

export const investmentZoning: FanModule = {
  id: "pattern-085-5",
  patterns: [
    {
      card: {
        id: "fan-investment-zoning",
        name: "产业投资区划",
        score: 3,
        level: 1,
        expansion: true,
        image: "/assets/fan/085-5.webp",
        // The rainbow square takes any wild facility, the core tower included.
        shape: [
          [0, 0, "red"],
          [0, 1, "wild"],
          [0, 2, "blue"],
        ],
        effect: "fan-investment-zoning",
        description:
          "彩虹格须为任意彩色设施。支付 6 金券，选择一家企业提升 1 级，并执行一次非特殊主要行动。",
      },
      // Offered only to a player who can pay; using it pays.
      cost: { cash: 6 },
      special: ({ id, api }) => [
        api.task("upgrade", id, { source: "产业投资区划" }),
        api.task("extra-main", id),
      ],
      specialText: () => "付 6 金券，提升一家企业，再执行一次非特殊主要行动",
    },
  ],
};
