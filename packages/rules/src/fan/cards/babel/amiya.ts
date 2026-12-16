import type { FanRole, FanModule, FanContext } from "../../types.ts";
const role = "fan-babel-amiya";
const options = ({ api, state, id }: FanContext) =>
  api.buildOptions(state, id, {
    source: "special",
    marketOnly: true,
    cards: [0, 1, 2].map((i) => "fan-future-" + i + "@0"),
  });
export const amiya: { role: FanRole; steps: NonNullable<FanModule["steps"]> } =
  {
    role: {
      card: {
        id: role,
        name: "阿米娅·巴别塔",
        image: "/assets/fan/154-2.webp",
        strategy:
          "从你开始，每人放置一次影响力，再每人提升一家企业。每项有对手成功时，你额外执行一次。获得合计4个基础资源。",
        tactic: "选择并建设一张未来，不可用于宣告城市样式。一次性。",
      },
      skills: ["未尽之事", "未完童话"],
      details: ["fan-future-0", "fan-future-1", "fan-future-2"],
      canTactic: (ctx) => options(ctx).length > 0,
      strategy: ({ api, id, step }) => [
        step("cycle", { action: "place" }),
        step("cycle", { action: "upgrade" }),
        api.task("allocate", id, { count: 4 }),
      ],
      tactic: ({ step }) => [step("future")],
    },
    steps: {
      future(ctx) {
        const { api, state, id } = ctx;
        const ops = options(ctx);
        if (ops.length) {
          api.decide(
            state,
            id,
            "未完童话 · 选择未来、位置及费用",
            ops,
            "build",
          );
          api.prepend(state, [api.task("retire-role", id, { role })]);
        }
      },
      cycle({ api, state: s, player: p, id, data, step }) {
        const { action, index = 0, success = false } = data;
        if (index >= s.players.length) {
          if (success) api.prepend(s, [api.task(action, id)]);
          return;
        }
        const v = s.players[(p.seat + index) % s.players.length];
        const possible =
          action === "place"
            ? api.emptySlots(s, v.id).length > 0
            : s.activeEnterprises.some(
                (c) => v.enterprise[c] < api.companyLimit(c),
              );
        api.prepend(s, [
          ...(possible ? [api.task(action, v.id, { source: "未尽之事" })] : []),
          step("cycle", {
            action,
            index: index + 1,
            success: success || (possible && v.id !== id),
          }),
        ]);
      },
    },
  };
