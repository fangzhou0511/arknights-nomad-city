import type { FanModule } from "../types.ts";

const builds = (markers: number) => Math.min(2, markers);

/** Plays beside the official 城建开拓区, which has another shape and effect. */
export const cityExpansion: FanModule = {
  id: "pattern-086-4",
  patterns: [
    {
      card: {
        id: "fan-city-expansion",
        name: "城建开拓区（同人）",
        score: 3,
        level: 1,
        expansion: true,
        image: "/assets/fan/086-4.webp",
        shape: [
          [0, 0, "blue"],
          [1, 0, "yellow"],
          [1, 1, "red"],
        ],
        effect: "fan-city-expansion",
        description:
          "失去 1 分，从牌堆选择并付费建造非彩色设施，张数等于自己在该样式上的标记数量，最多 2 张；之后洗牌。",
      },
      special: ({ id, api, markers }) => {
        const count = builds(markers);
        return [
          api.pay(id, { score: 1 }),
          // One after the other: what the first brings can pay for the second.
          ...Array.from({ length: count }, (_, i) =>
            api.task("build", id, {
              source: "deck",
              colouredOnly: true,
              ...(count > 1 ? { note: `第 ${i + 1} 张，共 ${count} 张` } : {}),
            }),
          ),
          api.task("shuffle-facilities", id),
        ];
      },
      specialText: (markers) =>
        `失去 1 分，从牌堆选 ${builds(markers)} 张非彩色设施付费建造${markers === 1 ? "（再宣告一次可建 2 张）" : markers > 1 ? "（已达上限 2）" : ""}`,
      declaredText: (markers) => `执行建造 ${builds(markers)} 张`,
    },
  ],
};
