import type { FanModule } from "../types.ts";

const ROLE_ID = "fan-fiammetta";
const STRATEGY = "菲亚梅塔 · 策略";
const TACTIC = "菲亚梅塔 · 计谋";

export const fiammetta: FanModule = {
  id: "role-335",
  roles: [
    {
      card: {
        id: ROLE_ID,
        name: "菲亚梅塔",
        image: "/assets/fan/335.webp",
        strategy:
          "放置 1 个影响力；收回 1 张角色弃牌；选择一家企业提升合作等级。",
        tactic:
          "持续。每收尾阶段一次，选择你的城市停靠的资源点或有你影响力的资源点，移除其相邻航道上的 1 个影响力。",
      },
      skills: ["患难之交", "“你需偿还”"],
      strategy: ({ id, api, step }) => [
        api.task("place", id, { source: STRATEGY }),
        step("recover"),
        api.task("upgrade", id, { source: STRATEGY }),
      ],
      tactic: ({ id, api }) => [
        api.task("persistent", id, { role: ROLE_ID, markers: 0 }),
      ],
      lasting: {
        status: () => "每收尾阶段一次，移除符合条件的相邻航道上的 1 个影响力。",
        cleanup: ({ step }) => step("cleanup"),
        cleanupText: `${TACTIC} · 移除相邻航道的影响力`,
      },
    },
  ],
  steps: {
    recover: ({ state, id, player, api, step }) => {
      api.decide(
        state,
        id,
        `${STRATEGY} · 收回一张角色牌`,
        api.recallable(player).map((role) => {
          const card = api.roleCard(role);
          return api.option(
            role,
            card?.name ?? role,
            [step("recover-at", { role })],
            undefined,
            card?.image,
          );
        }),
        "rhodes-recall",
      );
    },
    "recover-at": ({ state, id, player, data, api }) => {
      const role: string = data.role;
      const index = player.discard.indexOf(role);
      if (index < 0) return;
      player.discard.splice(index, 1);
      player.hand.push(role);
      api.log(
        state,
        id,
        `${STRATEGY} · 收回 ${api.roleCard(role)?.name ?? role}`,
      );
    },
    cleanup: ({ state, id, player, api }) => {
      if (!player.persistent.some((effect) => effect.roleId === ROLE_ID))
        return;
      const targets = state.board.roads
        .filter((road) =>
          road.nodes.some(
            (node) =>
              node === player.city || state.sites[node].slots.includes(id),
          ),
        )
        .map((road) => road.id);
      api.prepend(state, [api.task("remove", id, { targets, source: TACTIC })]);
    },
  },
};
