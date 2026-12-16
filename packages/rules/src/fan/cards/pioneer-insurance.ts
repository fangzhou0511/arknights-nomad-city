import type { FanModule } from "../types.ts";

export const pioneerInsurance: FanModule = {
  id: "pattern-085-6",
  patterns: [
    {
      card: {
        id: "fan-pioneer-insurance",
        name: "拓荒保障机构",
        score: 3,
        level: 1,
        expansion: true,
        image: "/assets/fan/085-6.webp",
        // The rainbow square takes any wild facility, the core tower included.
        shape: [
          [0, 0, "yellow"],
          [0, 1, "wild"],
          [0, 2, "blue"],
        ],
        effect: "fan-pioneer-insurance",
        description:
          "彩虹格须为任意彩色设施。支付 13 金券，获得 1 分，并执行一次非特殊主要行动。",
      },
      // Offered only to a player who can pay; using it pays.
      cost: { cash: 13 },
      special: ({ id, api }) => [
        api.gain(id, { score: 1 }),
        api.task("extra-main", id),
      ],
      specialText: () => "付 13 金券，获得 1 分，再执行一次非特殊主要行动",
    },
  ],
};
