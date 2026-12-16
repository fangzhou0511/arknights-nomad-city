import type { FanModule } from "../types.ts";

const ROLE_ID = "fan-heidi";

export const heidi: FanModule = {
  id: "role-221",
  roles: [
    {
      card: {
        id: ROLE_ID,
        name: "海蒂",
        image: "/assets/fan/221.webp",
        strategy:
          "选择一家企业，触发其一个已解锁特效；收尾阶段选择一家企业提升合作等级。",
        tactic: "选择三家不同企业提升合作等级；一次性。",
      },
      skills: ["私人信使", "情报分享"],
      strategy: ({ id, api }) => [
        api.task("trigger", id, { source: "海蒂 · 策略" }),
        api.task("schedule", id, {
          at: "cleanup",
          step: api.task("upgrade", id, { source: "海蒂 · 策略" }),
        }),
      ],
      tactic: ({ id, api, step }) => [
        step("distinct-upgrade", { count: 3, excluded: [] }),
        api.task("retire-role", id, { role: ROLE_ID }),
      ],
    },
  ],
  steps: {
    "distinct-upgrade": ({ state, id, player, data, api, step }) => {
      const count = Number(data.count ?? 0);
      if (count <= 0) return;
      const excluded: string[] = data.excluded ?? [];
      const companies = state.activeEnterprises.filter(
        (c) =>
          player.enterprise[c] < api.companyLimit(c) && !excluded.includes(c),
      );
      api.decide(
        state,
        id,
        `海蒂 · 计谋 · 选择提升的不同企业 · 剩 ${Math.min(count, companies.length)} 次`,
        companies.map((c) =>
          api.option(
            c,
            `${api.enterpriseName(c)} · ${player.enterprise[c]} → ${player.enterprise[c] + 1}`,
            [
              api.task("upgrade-at", id, { company: c, count: 1 }),
              step("distinct-upgrade", {
                count: count - 1,
                excluded: [...excluded, c],
              }),
            ],
            undefined,
            api.enterpriseImage(state, c),
          ),
        ),
        "upgrade",
      );
    },
  },
};
