import type { FanModule } from "../types.ts";

const NAME = "改良动力燃烧室";
const BASIC = [
  ["rock", "源岩"],
  ["ore", "源石"],
  ["iron", "异铁"],
] as const;

/** No special action: once declared, every city move of its owner pays out. */
export const improvedBurner: FanModule = {
  id: "pattern-085-2",
  patterns: [
    {
      card: {
        id: "fan-improved-burner",
        name: NAME,
        score: 2,
        level: 1,
        expansion: true,
        image: "/assets/fan/085-2.webp",
        shape: [
          [0, 0, "yellow"],
          [1, 1, "red"],
        ],
        effect: "fan-improved-burner",
        description:
          "没有特殊行动。每次自己城市移动之后，此样式上自己每有 1 个标记，获得 2 金券和任意 1 个基础资源。",
      },
      // Main action or a free move from a card alike; re-docking is no move.
      afterCityMove: ({ markers, step }) => [step("income", { markers })],
      declaredText: (markers) =>
        `城市移动后得 ${2 * markers} 金券和 ${markers} 个基础资源`,
    },
  ],
  steps: {
    income: ({ state, id, data, api, step }) => {
      const markers = Number(data.markers);
      api.log(state, id, `${NAME}：城市移动后，按 ${markers} 个标记获得奖励`);
      api.prepend(state, [
        api.gain(id, { cash: 2 * markers }),
        ...Array.from({ length: markers }, (_, i) =>
          step("resource", { n: i + 1, of: markers }),
        ),
      ]);
    },
    resource: ({ state, id, data, api }) => {
      const { n, of } = data;
      api.decide(
        state,
        id,
        `${NAME}：选择 1 个基础资源${of > 1 ? `（第 ${n} 个，共 ${of} 个）` : ""}`,
        BASIC.map(([r, name]) =>
          api.option(r, `1 ${name}`, [api.gain(id, { [r]: 1 })]),
        ),
        "fan:resource",
      );
    },
  },
};
