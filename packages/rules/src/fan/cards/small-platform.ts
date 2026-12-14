import type { FanModule } from "../types.ts";

export const smallPlatform: FanModule = {
  id: "pattern-325",
  patterns: [
    {
      card: {
        id: "fan-small-platform",
        name: "小型采集平台",
        score: 3,
        level: 1,
        expansion: true,
        image: "/assets/fan/325.webp",
        // The rainbow square takes any wild facility, the core tower included.
        shape: [
          [0, 0, "yellow"],
          [1, 0, "wild"],
          [1, 1, "blue"],
        ],
        effect: "fan-small-platform",
        description:
          "彩虹格须为任意彩色设施。失去 1 分，进行一次免费采集（不付路费）。",
      },
      special: ({ id, api }) => [
        api.pay(id, { score: 1 }),
        api.task("harvest", id, { free: true }),
      ],
      specialText: () => "失去 1 分，免费采集一次",
    },
  ],
};
