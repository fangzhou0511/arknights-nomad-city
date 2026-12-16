import type { FanModule } from "../types.ts";

const ROLE_ID = "fan-vigil";
const STRATEGY = "伺夜 · 策略";
const TACTIC = "伺夜 · 计谋";

export const vigil: FanModule = {
  id: "role-229",
  roles: [
    {
      card: {
        id: ROLE_ID,
        name: "伺夜",
        image: "/assets/fan/229.webp",
        strategy: "放置 1 个影响力；执行三次：获得 1 异铁，或移动 1 个影响力。",
        tactic:
          "持续，至多放 3 个标记。每收尾阶段至多三次，支付 1 异铁并移除 1 个牌上标记，移除 1 个影响力。无标记时移至角色弃牌区。",
      },
      skills: ["狼群领袖", "狼群天性"],
      strategy: ({ id, api, step }) => [
        api.task("place", id, { source: STRATEGY }),
        step("strategy", { count: 3 }),
      ],
      tactic: ({ id, api }) => [
        api.task("persistent", id, {
          role: ROLE_ID,
          markers: 3,
          discardAtZero: true,
          source: TACTIC,
        }),
      ],
      lasting: {
        cap: 3,
        discardAtZero: true,
        status: (effect) =>
          `剩 ${effect.markers} 个标记。每收尾阶段至多三次，支付 1 异铁和 1 个标记以移除 1 个影响力。`,
        cleanup: ({ step }) => step("cleanup", { count: 3 }),
        cleanupText: `${TACTIC} · 付费移除影响力`,
      },
    },
  ],
  steps: {
    strategy: ({ state, id, data, api, step }) => {
      const count = Number(data.count);
      if (count <= 0) return;
      const next = step("strategy", { count: count - 1 });
      const options = [
        api.option("iron", "获得 1 异铁", [api.gain(id, { iron: 1 }), next]),
      ];
      if (api.canMoveInfluence(state, id))
        options.push(
          api.option("shift", "移动 1 个影响力", [
            api.task("shift", id, { source: STRATEGY }),
            next,
          ]),
        );
      api.decide(
        state,
        id,
        `${STRATEGY} · 剩 ${count} 次`,
        options,
        "vigil-strategy",
      );
    },
    cleanup: ({ state, id, player, data, api, step }) => {
      const count = Number(data.count);
      const effect = player.persistent.find(
        (entry) => entry.roleId === ROLE_ID,
      );
      if (
        count <= 0 ||
        !effect?.markers ||
        !player.wallet.iron ||
        !api.occupied(state, "any", id).length
      )
        return;
      api.decide(
        state,
        id,
        `${TACTIC} · 付费移除影响力 · 剩 ${count} 次`,
        [
          api.option("pay", "支付 1 异铁和 1 个标记", [
            api.pay(id, { iron: 1 }),
            step("spend"),
            api.task("remove", id, { source: TACTIC }),
            step("cleanup", { count: count - 1 }),
          ]),
          api.option("skip", "不再执行", []),
        ],
        "conditional",
      );
    },
    spend: ({ player }) => {
      const index = player.persistent.findIndex(
        (entry) => entry.roleId === ROLE_ID,
      );
      const effect = player.persistent[index];
      if (!effect?.markers) return;
      if (--effect.markers > 0) return;
      player.persistent.splice(index, 1);
      player.discard.push(ROLE_ID);
    },
  },
};
