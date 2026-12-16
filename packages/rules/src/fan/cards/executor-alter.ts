import type { FanModule } from "../types.ts";

const ROLE_ID = "fan-executor-alter";
const STRATEGY = "圣约送葬人 · 策略";
const TACTIC = "圣约送葬人 · 计谋";

export const executorAlter: FanModule = {
  id: "role-224",
  roles: [
    {
      card: {
        id: ROLE_ID,
        name: "圣约送葬人",
        image: "/assets/fan/224.webp",
        strategy:
          "执行两次：移除 1 个影响力；若在航道上，获得 4 金券；若在资源点上，获得指示物标示的基础资源。",
        tactic:
          "持续。每次移除或替换影响力，可放 1 个标记，至多 7 个。收尾可清空标记并将牌放回游戏盒。每 2 个标记可放置或移除一次，每 3 个可替换一次或触发一家企业，剩余额度作废。",
      },
      skills: ["遗嘱执行", "圣约裁决"],
      strategy: ({ step }) => [step("remove", { count: 2 })],
      tactic: ({ id, api }) => [
        api.task("persistent", id, { role: ROLE_ID, markers: 0 }),
      ],
      lasting: {
        cap: 7,
        status: (effect) =>
          `已存 ${effect.markers} 个标记。收尾可放回游戏盒并用标记额度结算行动。`,
        cleanup: ({ step }) => step("cleanup"),
        cleanupText: `${TACTIC} · 用标记执行行动`,
        react: ({ step }, event) =>
          event.kind === "removed" ? [step("offer-marker")] : [],
      },
    },
  ],
  steps: {
    remove: ({ state, id, data, api, step }) => {
      const count = Number(data.count);
      if (count <= 0) return;
      const options = api.occupied(state, "any", id).map((slot) => {
        const target = slot.slice(0, slot.lastIndexOf(":"));
        const { resource, amount } = state.sites[target];
        const reward = state.board.roads.some((road) => road.id === target)
          ? [api.gain(id, { cash: 4 })]
          : resource === "rock" || resource === "ore" || resource === "iron"
            ? [api.gain(id, { [resource]: amount })]
            : [];
        return api.option(
          slot,
          api.ownedSlotText(state, slot),
          [
            api.task("remove-at", id, { slot }),
            ...reward,
            ...(count > 1 ? [step("remove", { count: count - 1 })] : []),
          ],
          target,
        );
      });
      api.decide(
        state,
        id,
        `${STRATEGY} · 移除影响力 · 剩 ${count} 次`,
        options,
        "remove",
      );
    },
    "offer-marker": ({ state, id, player, api, step }) => {
      const effect = player.persistent.find(
        (entry) => entry.roleId === ROLE_ID,
      );
      if (!effect || effect.markers >= 7 || api.stock(state, id) <= 0) return;
      api.decide(
        state,
        id,
        `${TACTIC} · 放置标记`,
        [
          api.option("yes", "在圣约送葬人上放 1 个标记", [step("mark")]),
          api.option("skip", "不放置", []),
        ],
        "conditional",
      );
    },
    mark: ({ state, id, player, api }) => {
      const effect = player.persistent.find(
        (entry) => entry.roleId === ROLE_ID,
      );
      if (effect && effect.markers < 7 && api.stock(state, id) > 0)
        effect.markers++;
    },
    cleanup: ({ state, id, player, api, step }) => {
      const effect = player.persistent.find(
        (entry) => entry.roleId === ROLE_ID,
      );
      if (!effect) return;
      api.decide(
        state,
        id,
        `${TACTIC} · 收尾`,
        [
          api.option("yes", `清空 ${effect.markers} 个标记并将此牌放回游戏盒`, [
            step("retire"),
          ]),
          api.option("skip", "留到以后", []),
        ],
        "conditional",
      );
    },
    retire: ({ state, id, player, api, step }) => {
      const index = player.persistent.findIndex(
        (entry) => entry.roleId === ROLE_ID,
      );
      if (index < 0) return;
      const [effect] = player.persistent.splice(index, 1);
      api.prepend(state, [
        api.task("retire-role", id, { role: ROLE_ID, lastingEnd: true }),
        step("spend", { count: effect.markers }),
      ]);
    },
    spend: ({ state, id, player, data, api, step }) => {
      const count = Number(data.count);
      if (count < 2) return;
      const options = [];
      const removable = api.occupied(state, "any", id).length > 0;
      if (api.emptySlots(state, id).length)
        options.push(
          api.option("place", "2 个标记 · 放置 1 个影响力", [
            api.task("place", id),
            step("spend", { count: count - 2 }),
          ]),
        );
      if (removable) {
        options.push(
          api.option("remove", "2 个标记 · 移除 1 个影响力", [
            api.task("remove", id, { source: TACTIC }),
            step("spend", { count: count - 2 }),
          ]),
        );
        if (count >= 3)
          options.push(
            api.option("replace", "3 个标记 · 替换 1 个影响力", [
              api.task("replace", id),
              step("spend", { count: count - 3 }),
            ]),
          );
      }
      if (
        count >= 3 &&
        state.activeEnterprises.some((company) =>
          Array.from(
            { length: api.triggerLevel(player, company) },
            (_, i) => i + 1,
          ).some((level) => api.unlocked(company, level)),
        )
      )
        options.push(
          api.option("trigger", "3 个标记 · 触发一家企业", [
            api.task("trigger", id, { source: TACTIC }),
            step("spend", { count: count - 3 }),
          ]),
        );
      if (options.length)
        api.decide(
          state,
          id,
          `${TACTIC} · 剩 ${count} 个标记额度`,
          [...options, api.option("done", "结束", [])],
          "executor-spend",
        );
    },
  },
};
