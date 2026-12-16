import type { FanRole, FanModule } from "../../types.ts";
const role = "fan-babel-ascalon";

export const ascalon: {
  role: FanRole;
  steps: NonNullable<FanModule["steps"]>;
} = {
  role: {
    card: {
      id: role,
      name: "阿斯卡纶",
      image: "/assets/fan/157.webp",
      strategy: "放置两个影响力，移动自己的一个影响力。",
      tactic:
        "放至多3个标记。每收尾一次，移除至多3个标记，移除本回合移除或替换过你影响力的一名对手等量影响力。",
    },
    skills: ["死亡拘审", "血债血偿"],
    strategy: ({ api, id }) => [
      api.task("place", id, { count: 2 }),
      api.task("shift", id),
    ],
    tactic: ({ api, id }) => [
      api.task("persistent", id, { role, markers: 3, discardAtZero: true }),
    ],
    lasting: {
      cap: 3,
      discardAtZero: true,
      status: (e) => "反击剩余 " + e.markers,
      cleanupText: "血债血偿 · 反击",
      cleanup: ({ step }) => step("revenge"),
    },
  },
  steps: {
    revenge({ api, state: s, player: p, id, step }) {
      const e = p.persistent.find((v) => v.roleId === role);
      if (!e) return;
      const opts = s.players.flatMap((v) =>
        p.removedBy?.includes(v.id)
          ? Array.from(
              {
                length: Math.min(
                  3,
                  e.markers,
                  api.occupied(s, v.id, id).length,
                ),
              },
              (_, i) =>
                api.option(
                  v.id + ":" + i,
                  "移除 " + v.name + " 的 " + (i + 1) + " 个影响力",
                  [
                    step("spend", { n: i + 1 }),
                    api.task("remove", id, { who: v.id, count: i + 1 }),
                  ],
                ),
            )
          : [],
      );
      if (opts.length)
        api.decide(
          s,
          id,
          "血债血偿 · 选择反击对象与数量",
          [...opts, api.option("skip", "保留标记", [])],
          "fan-revenge",
        );
    },
    spend({ player: p, data: { n } }) {
      const e = p.persistent.find((v) => v.roleId === role)!;
      e.markers -= n;
      if (!e.markers) {
        p.persistent = p.persistent.filter((v) => v !== e);
        p.discard.push(role);
      }
    },
  },
};
