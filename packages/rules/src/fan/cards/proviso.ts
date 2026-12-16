import type { FanModule } from "../types.ts";

const ROLE_ID = "fan-proviso";
const STRATEGY = "但书 · 策略";
const TACTIC = "但书 · 计谋";

export const proviso: FanModule = {
  id: "role-225",
  roles: [
    {
      card: {
        id: ROLE_ID,
        name: "但书",
        image: "/assets/fan/225.webp",
        strategy:
          "你放置 1 个影响力，然后所有玩家各放置 1 个。若你这次放置的位置有对手的影响力，获得 1 分，每名符合条件的对手各获得 5 金券。",
        tactic:
          "持续。收尾可付 2 金券存 1 个标记。执行其他快速行动后，可花 1 个标记提升并触发同一家企业，然后将此牌放回游戏盒。",
      },
      skills: ["理想星空", "致胜立论"],
      strategy: ({ step }) => [step("own-place", { index: -1, sites: [] })],
      tactic: ({ id, api }) => [
        api.task("persistent", id, { role: ROLE_ID, markers: 0 }),
      ],
      lasting: {
        cap: Number.MAX_SAFE_INTEGER,
        status: (effect) =>
          `已存 ${effect.markers} 个标记。执行其他快速行动后可花 1 个标记提升并触发同一家企业。`,
        cleanup: ({ step }) => step("cleanup"),
        cleanupText: `${TACTIC} · 付费放置标记`,
        react: ({ step }, event) =>
          event.kind === "quick-used" ? [step("quick")] : [],
      },
    },
  ],
  steps: {
    "own-place": ({ state, id, data, api, step }) => {
      const index = Number(data.index);
      const sites: string[] = data.sites;
      const options = api.emptySlots(state, id).map((slot) => {
        const target = slot.slice(0, slot.lastIndexOf(":"));
        return api.option(
          slot,
          api.slotText(slot),
          [
            api.task("place-at", id, { slot }),
            step("all-place", { index: index + 1, sites: [...sites, target] }),
          ],
          target,
        );
      });
      if (options.length)
        api.decide(state, id, `${STRATEGY} · 放置影响力`, options, "place");
      else api.prepend(state, [step("all-place", { index: index + 1, sites })]);
    },
    "all-place": ({ state, id, data, api, step }) => {
      const index = Number(data.index);
      if (index >= state.players.length) {
        const opponents = new Set<string>();
        for (const site of data.sites as string[])
          for (const owner of state.sites[site].slots)
            if (owner && owner !== id) opponents.add(owner);
        if (opponents.size)
          api.prepend(state, [
            api.gain(id, { score: 1 }),
            ...Array.from(opponents, (owner) => api.gain(owner, { cash: 5 })),
          ]);
        return;
      }
      const actor =
        state.players[(state.first + index) % state.players.length].id;
      api.prepend(
        state,
        actor === id
          ? [step("own-place", { index, sites: data.sites })]
          : [
              api.task("place", actor, { source: STRATEGY }),
              step("all-place", { index: index + 1, sites: data.sites }),
            ],
      );
    },
    cleanup: ({ state, id, player, api, step }) => {
      if (
        !player.persistent.some((effect) => effect.roleId === ROLE_ID) ||
        player.wallet.cash < 2 ||
        api.stock(state, id) <= 0
      )
        return;
      api.decide(
        state,
        id,
        `${TACTIC} · 收尾`,
        [
          api.option("yes", "支付 2 金券并在但书上放 1 个标记", [
            api.pay(id, { cash: 2 }),
            step("mark"),
          ]),
          api.option("skip", "不执行", []),
        ],
        "conditional",
      );
    },
    mark: ({ state, id, player, api }) => {
      const effect = player.persistent.find(
        (entry) => entry.roleId === ROLE_ID,
      );
      if (effect && api.stock(state, id) > 0) effect.markers++;
    },
    quick: ({ state, id, player, api, step }) => {
      const effect = player.persistent.find(
        (entry) => entry.roleId === ROLE_ID,
      );
      if (!effect?.markers || !state.activeEnterprises.length) return;
      api.decide(
        state,
        id,
        `${TACTIC} · 快速行动后`,
        [
          api.option("yes", "移除 1 个标记，提升并触发同一家企业", [
            step("spend"),
          ]),
          api.option("skip", "留到以后", []),
        ],
        "conditional",
      );
    },
    spend: ({ state, id, player, api, step }) => {
      const effect = player.persistent.find(
        (entry) => entry.roleId === ROLE_ID,
      );
      if (!effect?.markers) return;
      effect.markers--;
      api.prepend(state, [
        api.task("upgrade-trigger", id, { source: TACTIC }),
        step("retire"),
      ]);
    },
    retire: ({ state, id, player, api }) => {
      player.persistent = player.persistent.filter(
        (effect) => effect.roleId !== ROLE_ID,
      );
      api.prepend(state, [
        api.task("retire-role", id, { role: ROLE_ID, lastingEnd: true }),
      ]);
    },
  },
};
