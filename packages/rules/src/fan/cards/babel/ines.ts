import type { FanRole, FanModule } from "../../types.ts";
const role = "fan-babel-ines";

export const ines: { role: FanRole; steps: NonNullable<FanModule["steps"]> } = {
  role: {
    card: {
      id: role,
      name: "伊内丝",
      image: "/assets/fan/156.webp",
      strategy: "获得合计3个基础资源，触发一次企业特效。",
      tactic: "每回合首次放置或替换影响力时获得8金券。",
    },
    skills: ["独影归途", "暗夜无明"],
    strategy: ({ id, api }) => [
      api.task("allocate", id, { count: 3 }),
      api.task("trigger", id),
    ],
    tactic: ({ id, api }) => [api.task("persistent", id, { role, markers: 0 })],
    lasting: {
      status: () => "每回合首次放置或替换获得8金券",
      react: ({ step }, ev) => (ev.kind === "placed" ? [step("reward")] : []),
    },
  },
  steps: {
    reward({ api, player, state, id }) {
      const e = player.persistent.find((v) => v.roleId === role);
      if (e && e.usedRound !== state.round) {
        e.usedRound = state.round;
        api.prepend(state, [api.gain(id, { cash: 8 })]);
      }
    },
  },
};
