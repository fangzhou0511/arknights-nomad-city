import type { FanModule } from "../types.ts";

const ROLE_ID = "fan-theresa";
const STRATEGY = "魔王 · 策略";
const TACTIC = "魔王 · 计谋";
const DISCOUNT = { basicDiscount: 3, cashDiscount: 10, note: STRATEGY };

export const theresa: FanModule = {
  id: "role-217",
  roles: [
    {
      card: {
        id: ROLE_ID,
        name: "魔王",
        image: "/assets/fan/217.webp",
        strategy:
          "可移除 1 个自己的影响力以建设。资源付款减免合计 3 个基础资源，金券付款减免 10 金券。",
        tactic:
          "持续。每次使用一张结算后未留场的角色牌，可放 1 个标记，双用只计一次。收尾可花 3 个标记，让下一回合盖放的角色牌可使用策略和计谋。",
      },
      skills: ["驻留往昔", "赠与未来"],
      strategy: ({ step }) => [step("build")],
      tactic: ({ id, api }) => [
        api.task("persistent", id, { role: ROLE_ID, markers: 0 }),
      ],
      lasting: {
        cap: Number.MAX_SAFE_INTEGER,
        status: (effect) =>
          `已存 ${effect.markers} 个标记。收尾可花 3 个标记获得下一回合的角色牌双用机会。`,
        cleanup: ({ step }) => step("cleanup"),
        cleanupText: `${TACTIC} · 获得下回合双用机会`,
        react: ({ player, step }, event) =>
          event.kind === "role-used" &&
          event.role !== ROLE_ID &&
          !player.persistent.some((effect) => effect.roleId === event.role)
            ? [step("offer-marker")]
            : [],
      },
    },
  ],
  steps: {
    build: ({ state, id, api }) => {
      const targets = api.occupied(state, "self", id).filter((slot) => {
        const split = slot.lastIndexOf(":");
        const projected = structuredClone(state);
        projected.sites[slot.slice(0, split)].slots[
          Number(slot.slice(split + 1))
        ] = null;
        return api.buildOptions(projected, id, DISCOUNT).length > 0;
      });
      if (!targets.length) return;
      api.decide(
        state,
        id,
        `${STRATEGY} · 移除自己的影响力以建设`,
        [
          ...targets.map((slot) =>
            api.option(
              slot,
              api.ownedSlotText(state, slot),
              [
                api.task("remove-at", id, { slot }),
                api.task("build", id, DISCOUNT),
              ],
              slot.slice(0, slot.lastIndexOf(":")),
            ),
          ),
          api.option("skip", "不执行", []),
        ],
        "remove",
      );
    },
    "offer-marker": ({ state, id, player, api, step }) => {
      if (
        api.stock(state, id) <= 0 ||
        !player.persistent.some((effect) => effect.roleId === ROLE_ID)
      )
        return;
      api.decide(
        state,
        id,
        `${TACTIC} · 放置标记`,
        [
          api.option("yes", "在魔王上放 1 个标记", [step("mark")]),
          api.option("skip", "不放置", []),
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
    cleanup: ({ state, id, player, api, step }) => {
      const effect = player.persistent.find(
        (entry) => entry.roleId === ROLE_ID,
      );
      if (!effect || effect.markers < 3 || state.round >= api.lastRound(state))
        return;
      api.decide(
        state,
        id,
        `${TACTIC} · 收尾`,
        [
          api.option("yes", "移除 3 个标记，获得下回合双用机会", [
            step("grant-dual"),
          ]),
          api.option("skip", "不执行", []),
        ],
        "conditional",
      );
    },
    "grant-dual": ({ state, player }) => {
      const effect = player.persistent.find(
        (entry) => entry.roleId === ROLE_ID,
      );
      if (!effect || effect.markers < 3) return;
      effect.markers -= 3;
      player.fanDual = { round: state.round + 1, source: "魔王 · 赠与未来" };
    },
  },
};
