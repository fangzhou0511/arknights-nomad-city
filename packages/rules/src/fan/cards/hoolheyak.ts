import type { FanModule } from "../types.ts";

const ROLE_ID = "fan-hoolheyak";
const STRATEGY_SOURCE = "霍尔海雅 · 策略";
const TACTIC_SOURCE = "霍尔海雅 · 计谋";

export const hoolheyak: FanModule = {
  id: "role-236",
  roles: [
    {
      card: {
        id: ROLE_ID,
        name: "霍尔海雅",
        image: "/assets/fan/236.webp",
        strategy:
          "可支付 16 金券或 1 至纯源石，选择一家企业，触发两次其已解锁特效。",
        tactic:
          "可执行两次：移除一个影响力，移动一个对手的影响力；若移除的是自己的影响力，改为移动自己的影响力，提升一家企业，并获得 1 至纯源石。",
      },
      skills: ["文献顾问", "博览风云"],
      strategy: ({ step }) => [step("strategy")],
      tactic: ({ step }) => [step("tactic", { count: 2 })],
    },
  ],
  steps: {
    strategy: ({ state, id, player, api, step }) => {
      const cash = { cash: 16 };
      const prime = { prime: 1 };
      const payments = [
        ...(api.canPay(player, cash)
          ? [
              api.option("cash", "支付 16 金券", [
                api.pay(id, cash),
                step("company"),
              ]),
            ]
          : []),
        ...(api.canPay(player, prime)
          ? [
              api.option("prime", "支付 1 至纯源石", [
                api.pay(id, prime),
                step("company"),
              ]),
            ]
          : []),
      ];
      if (!payments.length) {
        api.log(state, id, "金券与至纯源石不足，没有发动文献顾问");
        return;
      }
      api.decide(
        state,
        id,
        `${STRATEGY_SOURCE} · 选择支付方式`,
        [...payments, api.option("skip", "跳过", [])],
        "fan:payment",
      );
    },
    company: ({ state, id, player, api }) => {
      const companies = state.activeEnterprises.filter((c) =>
        Array.from(
          { length: api.triggerLevel(player, c) },
          (_, i) => i + 1,
        ).some((l) => api.unlocked(c, l)),
      );
      if (!companies.length) {
        api.log(state, id, "没有已解锁的企业特效");
        return;
      }
      api.decide(
        state,
        id,
        `${STRATEGY_SOURCE} · 选择触发两次的企业`,
        companies.map((c) =>
          api.option(
            c,
            api.enterpriseName(c),
            [
              api.task("trigger", id, { company: c, source: STRATEGY_SOURCE }),
              api.task("trigger", id, { company: c, source: STRATEGY_SOURCE }),
            ],
            undefined,
            api.enterpriseImage(state, c),
          ),
        ),
        "trigger-all-company",
      );
    },
    tactic: ({ state, id, data, api, step }) => {
      const count = Number(data.count ?? 0);
      if (count <= 0) return;
      const targets = api.occupied(state, "any", id);
      if (!targets.length) {
        if (!data.acted) api.log(state, id, "场上没有可移除的影响力");
        return;
      }
      const next =
        count > 1 ? [step("tactic", { count: count - 1, acted: true })] : [];
      api.decide(
        state,
        id,
        `${TACTIC_SOURCE} · 移除影响力 · 剩 ${count} 次`,
        [
          ...targets.map((slot) => {
            const cut = slot.lastIndexOf(":");
            const site = slot.slice(0, cut);
            const index = Number(slot.slice(cut + 1));
            const self = state.sites[site].slots[index] === id;
            return api.option(
              slot,
              api.ownedSlotText(state, slot),
              [
                api.task("remove-at", id, { slot }),
                ...(self
                  ? [
                      api.task("shift", id, {
                        count: 1,
                        source: TACTIC_SOURCE,
                      }),
                      api.task("upgrade", id, {
                        count: 1,
                        source: TACTIC_SOURCE,
                      }),
                      api.gain(id, { prime: 1 }),
                    ]
                  : [
                      api.task("shift", id, {
                        count: 1,
                        owner: "opponent",
                        source: TACTIC_SOURCE,
                      }),
                    ]),
                ...next,
              ],
              site,
            );
          }),
          api.option(
            "skip",
            "不移除影响力",
            count > 1
              ? [step("tactic", { count: count - 1, acted: data.acted })]
              : [],
          ),
        ],
        "remove",
      );
    },
  },
};
