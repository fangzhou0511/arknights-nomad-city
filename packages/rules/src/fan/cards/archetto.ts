import type { FanModule } from "../types.ts";

const ROLE_ID = "fan-archetto";
const SOURCE = "空弦 · 策略";

export const archetto: FanModule = {
  id: "role-193",
  roles: [
    {
      card: {
        id: ROLE_ID,
        name: "空弦",
        image: "/assets/fan/193.webp",
        strategy:
          "依次掷骰两次。1 获得 9 金券；2–3 放置或移除；4–5 提升一家企业；6 可支付 2 金券触发一家企业。",
        tactic:
          "持续。每次建设获得 2 金券，每提升一级合作等级或触发一次企业特效获得 1 金券。",
      },
      dice: { pattern: /^空弦掷出 (\d)$/, side: "strategy" },
      skills: ["创新求变", "虔诚筹款"],
      strategy: ({ step }) => [step("roll", { count: 2 })],
      tactic: ({ api, id }) => [
        api.task("persistent", id, { role: ROLE_ID, markers: 0 }),
      ],
      lasting: {
        status: () => "建设得 2 金券；每提升一级或触发一次企业特效得 1 金券。",
        react: ({ api, id }, event) => {
          switch (event.kind) {
            case "built":
              return [api.gain(id, { cash: 2 })];
            case "upgraded":
              return [api.gain(id, { cash: event.count })];
            case "triggered":
              return [api.gain(id, { cash: 1 })];
            default:
              return [];
          }
        },
      },
    },
  ],
  steps: {
    roll: ({ state, player, id, data, api, step }) => {
      const count = Number(data.count);
      if (count <= 0) return;
      const die = 1 + Math.floor(api.random(state) * 6);
      api.log(state, id, `空弦掷出 ${die}`);
      const next = count > 1 ? [step("roll", { count: count - 1 })] : [];
      if (die === 1) {
        api.prepend(state, [api.gain(id, { cash: 9 }), ...next]);
      } else if (die <= 3) {
        const options = [];
        if (api.emptySlots(state, id).length)
          options.push(
            api.option("place", "放置 1 个影响力", [
              api.task("place", id),
              ...next,
            ]),
          );
        if (api.occupied(state, "any", id).length)
          options.push(
            api.option("remove", "移除 1 个影响力", [
              api.task("remove", id, { source: SOURCE }),
              ...next,
            ]),
          );
        if (options.length)
          api.decide(
            state,
            id,
            `${SOURCE} · 放置或移除`,
            options,
            "blacksteel",
          );
        else api.prepend(state, next);
      } else if (die <= 5) {
        api.prepend(state, [
          api.task("upgrade", id, { source: SOURCE }),
          ...next,
        ]);
      } else if (
        player.wallet.cash >= 2 &&
        state.activeEnterprises.some((company) =>
          Array.from(
            { length: api.triggerLevel(player, company) },
            (_, i) => i + 1,
          ).some((level) => api.unlocked(company, level)),
        )
      ) {
        api.decide(
          state,
          id,
          `${SOURCE} · 付费触发企业`,
          [
            api.option("yes", "支付 2 金券", [
              api.pay(id, { cash: 2 }),
              api.task("trigger", id, { source: SOURCE }),
              ...next,
            ]),
            api.option("skip", "不执行", next),
          ],
          "conditional",
        );
      } else api.prepend(state, next);
    },
  },
};
