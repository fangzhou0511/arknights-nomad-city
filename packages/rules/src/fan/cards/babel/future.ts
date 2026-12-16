import type { FanFacility } from "../../types.ts";
export const future: FanFacility[] = ["建设", "影响力", "企业合作"].map(
  (name, i) => ({
    card: {
      id: "fan-future-" + i,
      name: "未来 · " + name,
      image: "/assets/fan/" + (137 + i) + ".webp",
      color: "wild",
      special: true,
      copies: 0,
      points: 1,
      cost: { rock: 1, ore: 1, iron: 1 },
      cashCost: 10,
    },
    note: "阿米娅专属设施，不能用于宣告城市样式。",
    text: [
      "建设一次。",
      "放置或移除影响力两次，本回合收尾移动自己的一个影响力。",
      "触发一家企业特效，本回合收尾提升一家企业。",
    ][i],
    entry: ({ api, id }) =>
      i === 0
        ? [api.task("build", id)]
        : [
            i === 1
              ? api.task("blacksteel-action", id, {
                  count: 2,
                  sourceName: "未来",
                })
              : api.task("trigger", id),
            api.task("schedule", id, {
              at: "cleanup",
              step: api.task(i === 1 ? "shift" : "upgrade", id, {
                source: "未来",
              }),
            }),
          ],
  }),
);
