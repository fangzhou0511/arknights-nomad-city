import type { FanModule } from "../types.ts";

const ROLE_ID = "fan-warmie";
const STRATEGY = "温米 · 策略";

export const warmie: FanModule = {
  id: "role-191",
  roles: [
    {
      card: {
        id: ROLE_ID,
        name: "温米",
        image: "/assets/fan/191.webp",
        strategy: "获得 18 金券；从弃牌区收回任意张角色牌。",
        tactic:
          "持续。主要行动移动城市少付 1 源石，且在经过的航道放置 1 个影响力。本回合因移动城市移除至少 3 个影响力时，收尾将此牌放回游戏盒。",
      },
      skills: ["美味佳肴", "炉火光明"],
      strategy: ({ id, api, step }) => [
        api.gain(id, { cash: 18 }),
        step("recover"),
      ],
      tactic: ({ id, api }) => [
        api.task("persistent", id, { role: ROLE_ID, markers: 0 }),
      ],
      lasting: {
        status: () =>
          "主要行动移动城市少付 1 源石，并在经过的航道放置 1 个影响力。",
        cityMove: { oreDiscount: 1, placeRoad: true },
        cleanup: ({ step }) => step("cleanup"),
        cleanupText: "温米 · 计谋 · 检查移动城市移除的影响力",
      },
    },
  ],
  steps: {
    recover: ({ state, id, player, api, step }) => {
      if (!api.recallable(player).length) return;
      api.decide(
        state,
        id,
        `${STRATEGY} · 收回弃牌`,
        [
          ...api.recallable(player).map((role) => {
            const card = api.roleCard(role);
            return api.option(
              role,
              card?.name ?? role,
              [step("recover-at", { role }), step("recover")],
              undefined,
              card?.image,
            );
          }),
          api.option("done", "完成", []),
        ],
        "rhodes-recall",
      );
    },
    "recover-at": ({ player, data }) => {
      const role: string = data.role;
      const index = player.discard.indexOf(role);
      if (index < 0) return;
      player.discard.splice(index, 1);
      player.hand.push(role);
    },
    cleanup: ({ state, id, player, api }) => {
      if ((player.fanCityRemovals ?? 0) < 3) return;
      player.persistent = player.persistent.filter(
        (effect) => effect.roleId !== ROLE_ID,
      );
      api.prepend(state, [
        api.task("retire-role", id, { role: ROLE_ID, lastingEnd: true }),
      ]);
    },
  },
};
