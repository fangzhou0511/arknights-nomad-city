import type { FanRole, FanModule, FanContext } from "../../types.ts";
const role = "fan-babel-theresa";
function moves({ state: s, id, api, player: p }: FanContext) {
  const region = s.board.nodes.find((n) => n.id === p.city)?.region;
  if (!region) return [];
  const outside = [...s.board.nodes, ...s.board.roads]
    .filter((n) => n.region !== region)
    .map((n) => n.id);
  return api.occupied(s, "self", id, outside).flatMap((from) => {
    const to = api
      .destinations(s, id, from)
      .find((k) => k.startsWith(p.city + ":"));
    return to ? [[from, to]] : [];
  });
}
export const theresa: {
  role: FanRole;
  steps: NonNullable<FanModule["steps"]>;
} = {
  role: {
    card: {
      id: role,
      name: "特蕾西娅",
      image: "/assets/fan/152.webp",
      strategy:
        "从其他区块移动2个自己的影响力到城市所在资源点。至少移入1个才可额外执行主要行动或采集该点两次。收尾移除自己的1个影响力。",
      tactic:
        "从牌堆或供应区建设一张设施，供应区可减免合计2个基础资源。洗混牌堆。一次性。",
    },
    skills: ["争斗止歇", "筚路蓝缕"],
    canStrategy: (ctx) => moves(ctx).length > 0,
    strategy: ({ step }) => [step("move", { n: 0 })],
    tactic: ({ step }) => [step("construct")],
  },
  steps: {
    move(ctx) {
      const {
        api,
        state: s,
        player: p,
        id,
        step,
        data: { n },
      } = ctx;
      const choices = n < 2 ? moves(ctx) : [];
      if (choices.length) {
        api.decide(
          s,
          id,
          "争斗止歇 · 至少移入1个，最多2个 · 已移入" + n,
          choices.map(([from, to]) =>
            api.option(from, api.slotText(from) + " → " + api.slotText(to), [
              api.task("shift-at", id, { owner: id, from, to }),
              step("move", { n: n + 1 }),
            ]),
          ),
          "fan-move",
        );
        return;
      }
      if (!n || !p.city) return;
      const site = s.sites[p.city];
      api.prepend(s, [
        api.task("schedule", id, {
          at: "cleanup",
          step: api.task("remove", id, { who: "self", source: "争斗止歇" }),
        }),
      ]);
      api.decide(
        s,
        id,
        "争斗止歇 · 选择收益",
        [
          api.option("main", "额外一次主要行动", [api.task("extra-main", id)]),
          ...(site.resource
            ? [
                api.option(
                  "harvest",
                  "采集 " + p.city + " 两次",
                  [1, 2].map(() =>
                    api.task("gain", id, {
                      harvest: true,
                      reward: { [site.resource!]: site.amount },
                    }),
                  ),
                ),
              ]
            : []),
        ],
        "fan-reward",
      );
    },
    construct({ state: s, id, api }) {
      const options = [
        ...api.buildOptions(s, id, { marketOnly: true, basicDiscount: 2 }),
        ...api.buildOptions(s, id, { source: "deck" }),
      ];
      api.decide(
        s,
        id,
        "筚路蓝缕 · 供应区减免2资源，牌堆原价",
        options,
        "build",
        true,
      );
      api.prepend(s, [
        api.task("shuffle-facilities", id),
        api.task("retire-role", id, { role }),
      ]);
    },
  },
};
