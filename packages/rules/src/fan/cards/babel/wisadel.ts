import type { FanRole, FanModule, FanContext } from "../../types.ts";
const role = "fan-babel-wisadel";
function near({ state: s }: FanContext, city: string) {
  return [
    ...new Set([
      city,
      ...s.board.roads
        .filter((r) => r.nodes.includes(city))
        .flatMap((r) => [r.id, ...r.nodes]),
    ]),
  ];
}
export const wisadel: {
  role: FanRole;
  steps: NonNullable<FanModule["steps"]>;
} = {
  role: {
    card: {
      id: role,
      name: "维什戴尔",
      image: "/assets/fan/153.webp",
      strategy: "放置或移除影响力，执行3次。",
      tactic:
        "移除自己城市附近任意数量的己方影响力，在一名对手城市附近移除该对手等量加3个影响力。一次性。",
    },
    skills: ["定点清算", "祖宗发射"],
    strategy: ({ api, id }) => [
      api.task("blacksteel-action", id, { count: 3, sourceName: "定点清算" }),
    ],
    canTactic: ({ state, player }) =>
      !!player.city && state.players.some((p) => p !== player && p.city),
    tactic: ({ step }) => [step("blast", { n: 0 })],
  },
  steps: {
    blast(ctx) {
      const {
        api,
        state: s,
        id,
        player: p,
        step,
        data: { n },
      } = ctx;
      if (!p.city) return;
      api.decide(
        s,
        id,
        "祖宗发射 · 已移除 " + n + " 个，选对手移除至多 " + (n + 3) + " 个",
        [
          ...api
            .occupied(s, "self", id, near(ctx, p.city))
            .map((slot) =>
              api.option(slot, "移除 " + api.slotText(slot), [
                api.task("remove-at", id, { slot }),
                step("blast", { n: n + 1 }),
              ]),
            ),
          ...s.players.flatMap((v) =>
            v !== p && v.city
              ? [
                  api.option(v.id, "选定 " + v.name, [
                    api.task("remove", id, {
                      who: v.id,
                      count: n + 3,
                      targets: near(ctx, v.city),
                    }),
                    api.task("retire-role", id, { role }),
                  ]),
                ]
              : [],
          ),
        ],
        "fan-blast",
      );
    },
  },
};
