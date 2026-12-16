import type { FanRole, FanModule } from "../../types.ts";
const role = "fan-babel-logos";

export const logos: { role: FanRole; steps: NonNullable<FanModule["steps"]> } =
  {
    role: {
      card: {
        id: role,
        name: "逻各斯",
        image: "/assets/fan/155.webp",
        strategy: "结算供应区或自己城市一张黄色或蓝色设施的分数和入场效果。",
        tactic:
          "选择影响力不少于每个对手的区块，收尾清除该区块对手影响力。一次性。",
      },
      skills: ["语汇演化", "沦殁亡灭"],
      strategy: ({ step }) => [step("copy")],
      tactic: ({ step }) => [step("zone")],
    },
    steps: {
      copy({ state: s, id, player: p, api }) {
        const pool = [
          ...s.market.map((v) => ["", v.split("@")[0]]),
          ...Object.entries(p.built).map(([k, v]) => [k, v.cardId]),
        ];
        api.decide(
          s,
          id,
          "语汇演化 · 结算分数与入场效果",
          pool.flatMap(([cell, key], i) => {
            const f = api.facility(key);
            return ["yellow", "blue"].includes(f.color) && !f.special
              ? [
                  api.option(
                    String(i),
                    (cell ? "城市 " + (+cell + 1) : "供应区") + " · " + f.name,
                    [
                      api.gain(id, { score: f.points }),
                      ...api.entrySteps(s, id, key, cell),
                    ],
                    undefined,
                    f.image,
                  ),
                ]
              : [];
          }),
          "fan-copy",
        );
      },
      zone({ api, state: s, id, step }) {
        api.decide(
          s,
          id,
          "沦殁亡灭 · 选择收尾清除的区块",
          api
            .regions(s)
            .flatMap((r) =>
              r.leaders.includes(id) &&
              api
                .occupied(s, "opponent", id, r.sites)
                .some((k) => !s.oripathy?.security.includes(k))
                ? [
                    api.option(r.region, r.region + " 区", [
                      step("mark", { region: r.region }),
                      api.task("retire-role", id, { role }),
                    ]),
                  ]
                : [],
            ),
          "fan-region",
        );
      },
      mark({ state: s, id, api, data, step }) {
        (s.regionWarnings ??= []).push({
          region: data.region,
          owner: id,
          role,
        });
        api.prepend(s, [
          api.task("schedule", id, {
            at: "cleanup",
            step: step("sweep", data),
          }),
        ]);
      },
      sweep({ state: s, id, api, data }) {
        s.regionWarnings = s.regionWarnings?.filter(
          (w) => w.role !== role || w.owner !== id,
        );
        const sites = api
          .regions(s)
          .find((r) => r.region === data.region)!.sites;
        api.prepend(
          s,
          api
            .occupied(s, "opponent", id, sites)
            .filter((slot) => !s.oripathy?.security.includes(slot))
            .map((slot) => api.task("remove-at", id, { slot })),
        );
      },
    },
  };
