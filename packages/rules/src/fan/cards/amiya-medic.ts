import type { FanModule } from "../types.ts";

const ROLE_ID = "fan-amiya-medic";
const STRATEGY = "阿米娅·医疗 · 策略";
const TACTIC = "阿米娅·医疗 · 计谋";

export const amiyaMedic: FanModule = {
  id: "role-237",
  roles: [
    {
      card: {
        id: ROLE_ID,
        name: "阿米娅·医疗",
        image: "/assets/fan/237.webp",
        strategy:
          "获得 2 源岩、2 源石、2 异铁；可弃至多 1 张手牌，再从弃牌区收回至多 1 张角色牌。",
        tactic:
          "可支付合计 6 个基础资源，将手牌或弃牌区的 2 张不同初始角色牌放进弃牌区，并分别使用其策略或计谋。此牌用后放回游戏盒。",
      },
      skills: ["诚挚期许", "慈悲愿景"],
      strategy: ({ id, api, step }) => [
        api.gain(id, { rock: 2, ore: 2, iron: 2 }),
        step("exchange", { fromHand: true }),
        step("exchange"),
      ],
      tactic: ({ id, api, step }) => [
        step("tactic"),
        api.task("retire-role", id, { role: ROLE_ID }),
      ],
    },
  ],
  steps: {
    exchange: ({ state, id, player, data, api, step }) => {
      const fromHand = !!data.fromHand;
      const cards = fromHand ? player.hand : api.recallable(player);
      if (!cards.length) return;
      api.decide(
        state,
        id,
        `${STRATEGY} · ${fromHand ? "弃置一张手牌" : "收回一张弃牌"}`,
        [
          ...cards.map((role) => {
            const card = api.roleCard(role);
            return api.option(
              role,
              card?.name ?? role,
              [step("exchange-at", { role, fromHand })],
              undefined,
              card?.image,
            );
          }),
          api.option("skip", "不执行", []),
        ],
        "medic-exchange",
        fromHand,
      );
    },
    "exchange-at": ({ player, data }) => {
      const source = data.fromHand ? player.hand : player.discard;
      const target = data.fromHand ? player.discard : player.hand;
      const role: string = data.role;
      const index = source.indexOf(role);
      if (index < 0) return;
      source.splice(index, 1);
      target.push(role);
    },
    tactic: ({ state, id, player, api, step }) => {
      const roles = new Set(
        [...player.hand, ...player.discard].filter(api.startingRole),
      );
      const { rock, ore, iron } = player.wallet;
      if (roles.size < 2 || rock + ore + iron < 6) return;
      api.decide(
        state,
        id,
        `${TACTIC} · 支付费用`,
        [
          api.option("yes", "支付合计 6 个基础资源", [
            api.task("pay-basic", id, { count: 6, source: TACTIC }),
            step("pick", { chosen: [] }),
          ]),
          api.option("skip", "不执行", []),
        ],
        "conditional",
      );
    },
    pick: ({ state, id, player, data, api, step }) => {
      const chosen: string[] = data.chosen;
      const available = [
        ...new Set([...player.hand, ...player.discard]),
      ].filter((role) => api.startingRole(role) && !chosen.includes(role));
      api.decide(
        state,
        id,
        `${TACTIC} · 选择第 ${chosen.length + 1} 张初始角色`,
        available.map((role) => {
          const next = [...chosen, role];
          const card = api.roleCard(role);
          return api.option(
            role,
            card?.name ?? role,
            [
              next.length === 2
                ? step("discard-two", { chosen: next })
                : step("pick", { chosen: next }),
            ],
            undefined,
            card?.image,
          );
        }),
        "medic-role",
        true,
      );
    },
    "discard-two": ({ state, player, data, api, step }) => {
      const chosen: string[] = data.chosen;
      for (const role of chosen) {
        const index = player.hand.indexOf(role);
        if (index < 0) continue;
        player.hand.splice(index, 1);
        player.discard.push(role);
      }
      api.prepend(
        state,
        chosen.map((role) => step("use", { role })),
      );
    },
    use: ({ state, id, data, api, player }) => {
      const role: string = data.role;
      const card = api.roleCard(role);
      api.decide(
        state,
        id,
        `${TACTIC} · 使用${card?.name ?? role}`,
        (player.disabledTactics?.includes(role)
          ? ["strategy"]
          : ["strategy", "tactic"]
        ).map((side) =>
          api.option(side, side === "strategy" ? "使用策略" : "使用计谋", [
            api.task("fan-use-role", id, { role, side }),
          ]),
        ),
        "medic-mode",
      );
    },
  },
};
