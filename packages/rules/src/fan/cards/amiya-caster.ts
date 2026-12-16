import type { FanModule } from "../types.ts";

const ROLE_ID = "fan-amiya-caster";
const TACTIC = "阿米娅·术士 · 计谋";

export const amiyaCaster: FanModule = {
  id: "role-238",
  roles: [
    {
      card: {
        id: ROLE_ID,
        name: "阿米娅·术士",
        image: "/assets/fan/238.webp",
        strategy: "获得 10 金券；选择一家企业触发。",
        tactic:
          "可支付 10 金券提升一家企业。持续，每收尾阶段一次，可支付合计 3 个基础资源或 10 金券提升一家企业。",
      },
      skills: ["情绪感知", "合作协议"],
      strategy: ({ id, api }) => [
        api.gain(id, { cash: 10 }),
        api.task("trigger", id, { source: "阿米娅·术士 · 策略" }),
      ],
      tactic: ({ id, api, step }) => [
        step("upgrade", { initial: true }),
        api.task("persistent", id, { role: ROLE_ID, markers: 0 }),
      ],
      lasting: {
        status: () =>
          "每收尾阶段一次，可支付 3 个基础资源或 10 金券提升一家企业。",
        cleanup: ({ step }) => step("upgrade"),
        cleanupText: `${TACTIC} · 付费提升企业`,
      },
    },
  ],
  steps: {
    upgrade: ({ state, id, player, data, api }) => {
      if (
        !data.initial &&
        !player.persistent.some((effect) => effect.roleId === ROLE_ID)
      )
        return;
      if (
        !state.activeEnterprises.some(
          (company) => player.enterprise[company] < api.companyLimit(company),
        )
      )
        return;
      const upgrade = api.task("upgrade", id, { source: TACTIC });
      const options = [];
      if (player.wallet.cash >= 10)
        options.push(
          api.option("cash", "支付 10 金券", [
            api.pay(id, { cash: 10 }),
            upgrade,
          ]),
        );
      const { rock, ore, iron } = player.wallet;
      if (!data.initial && rock + ore + iron >= 3)
        options.push(
          api.option("basic", "支付 3 个基础资源", [
            api.task("pay-basic", id, { count: 3, source: TACTIC }),
            upgrade,
          ]),
        );
      if (!options.length) return;
      api.decide(
        state,
        id,
        `${TACTIC} · 付费提升企业`,
        [...options, api.option("skip", "不执行", [])],
        "conditional",
      );
    },
  },
};
