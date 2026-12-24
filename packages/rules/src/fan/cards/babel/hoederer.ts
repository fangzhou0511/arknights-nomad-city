import type { FanRole, FanModule, FanContext } from "../../types.ts";
const role = "fan-babel-hoederer";
const ready = ({ api, state, player, id }: FanContext) =>
  api.stock(state, id) >= 4 &&
  api.canPay(player, { cash: 10 }) &&
  !player.persistent.some((e) => e.roleId === role);
const linger = (ctx: FanContext) =>
  ready(ctx)
    ? [
        ctx.api.pay(ctx.id, { cash: 10 }),
        ctx.api.task("persistent", ctx.id, {
          role,
          markers: 4,
          fixed: true,
        }),
      ]
    : [];
export const hoederer: {
  role: FanRole;
  steps: NonNullable<FanModule["steps"]>;
} = {
  role: {
    card: {
      id: role,
      name: "赫德雷",
      image: "/assets/fan/158.webp",
      strategy: "获得10金券和1分。",
      tactic:
        "支付10金券放置4个标记。每回合一次，其他玩家建设非彩色非专属设施结算入场后，可移除2个标记复制入场效果。",
    },
    skills: ["余烬重荷", "死境硝烟"],
    strategy: ({ api, id }) => [api.gain(id, { cash: 10, score: 1 })],
    canTactic: ready,
    // Used after the strategy, its 10 金券 have to arrive before the payment
    // is looked at; old replays looked at it when the card was played.
    tactic: (ctx) => (ctx.state.legacyFan ? linger(ctx) : [ctx.step("linger")]),
    lasting: {
      cap: 4,
      discardAtZero: true,
      status: (e) => "剩余 " + e.markers + " 个标记",
      react: ({ step, id }, ev) =>
        ev.kind === "other-built" && id !== ev.actor
          ? [step("imitate", ev)]
          : [],
    },
  },
  steps: {
    linger(ctx) {
      ctx.api.prepend(ctx.state, linger(ctx));
    },
    imitate({ state: s, player: p, api, step, id, data }) {
      const e = p.persistent.find((v) => v.roleId === role);
      if (!e || e.markers < 2 || e.usedRound === s.round) return;
      const f = api.facility(data.cardId);
      if (f.special || f.color === "wild" || f.effect === "none") return;
      api.decide(
        s,
        id,
        "死境硝烟 · 消耗2个标记复制" + f.name + "的入场效果？",
        [
          api.option(
            "yes",
            "复制入场效果",
            [step("imitated", data)],
            undefined,
            f.image,
          ),
          api.option("skip", "等待下一次", []),
        ],
        "fan-imitate",
      );
    },
    imitated({ state: s, player: p, api, id, data }) {
      const e = p.persistent.find((v) => v.roleId === role)!;
      e.markers -= 2;
      e.usedRound = s.round;
      if (!e.markers) {
        p.persistent = p.persistent.filter((v) => v !== e);
        p.discard.push(role);
      }
      api.prepend(s, api.entrySteps(s, id, data.cardId, data.cell));
    },
  },
};
