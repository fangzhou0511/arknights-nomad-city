import type { FanModule, FanRole, FanContext } from "../types.ts";
import type { Player, Resource, Reward } from "../../types.ts";

const hats: FanRole[] = [
  {
    card: {
      id: "fan-hat-1",
      name: "灰礼帽之一",
      image: "/assets/fan/404.webp",
      strategy: "获得 10 金券。",
      tactic: "获得合计 3 个基础资源。",
    },
    skills: ["获得金券", "获得基础资源"],
    strategy: ({ api, id }) => [api.gain(id, { cash: 10 })],
    tactic: ({ api, id }) => [api.task("allocate", id, { count: 3 })],
  },
  {
    card: {
      id: "fan-hat-2",
      name: "灰礼帽之二",
      image: "/assets/fan/403.webp",
      strategy: "放置 1 个影响力。",
      tactic: "移除 1 个影响力。",
    },
    skills: ["放置影响力", "移除影响力"],
    strategy: ({ api, id }) => [api.task("place", id)],
    tactic: ({ api, id }) => [api.task("remove", id)],
  },
  {
    card: {
      id: "fan-hat-3",
      name: "灰礼帽之三",
      image: "/assets/fan/402.webp",
      strategy: "选择一家企业提升合作等级。",
      tactic: "支付 5 金券，获得 1 分。",
    },
    skills: ["提升合作等级", "支付金券得分"],
    strategy: ({ api, id }) => [api.task("upgrade", id)],
    tactic: ({ api, id }) => [
      api.task("conditional", id, {
        cost: { cash: 5 },
        steps: [api.gain(id, { score: 1 })],
      }),
    ],
  },
];
const isHat = (role: string) => hats.some((h) => h.card.id === role);
const remaining = (p: Player) =>
  hats.map((h) => h.card.id).filter((r) => !p.removed.includes(r));
const side = (p: Player, round: number) =>
  p.oripathy!.dilemmas.find((d) => d.round === round)?.side;
const discount = (p: Player) => (side(p, 7) === "B" ? 1 : 0);
const price = (p: Player, round: number) =>
  round === 1 ? 2 : (side(p, 3) === "A" ? 6 : 8) - discount(p);
const predictions: Record<string, string> = {
  deploy: "部署",
  shift: "调度",
  explore: "探索",
  city: "城市移动",
  build: "建设",
  special: "使用城市样式",
  expert: "企业家主要行动",
};
const descriptions: Record<number, string[]> = {
  1: [
    "锅匠 · 获得 3 情报，盖牌时可付 2 金券送出灰礼帽。快速行动支付 2 情报放置影响力",
    "裁缝 · 获得 3 情报，盖牌时可付 2 金券送出灰礼帽。快速行动支付 2 情报提升一家企业",
  ],
  3: [
    "士兵 · 收尾每 5 情报换 1 至纯源石。快速行动支付 6 情报触发企业特效",
    "水手 · 收尾每 5 情报换 1 分。快速行动支付 8 情报额外执行主要行动",
  ],
  5: [
    "老总 · 盖牌时可再付 5 金券送出一张灰礼帽",
    "乞丐 · 盖牌时可支付 1 个基础资源获得 3 情报",
  ],
  7: [
    "邦德 · 每次盖牌可查看一名收到灰礼帽的对手的原盖牌，可付 1 情报公示。每次收尾可将一张灰礼帽放回游戏盒，执行策略和计谋，再获得至多 2 情报。可先兑换，结束收尾将放弃本次机会。",
    "博士 · 盖牌时获得 2 情报，士兵或水手每次少付 1 情报",
  ],
};
function spend({ api, id }: FanContext, count: number) {
  return api.task("o:markers-spend", id, { count });
}
// Keep the individual choices for bots, replays and older clients.
const exchangeRates: Reward = { cash: 3, rock: 1, ore: 1, iron: 1 };
function offerExchange(
  { state, player, step, data }: FanContext,
  cleanup = false,
) {
  const count = player.oripathy!.markers;
  if (!count || !state.decision) return;
  const rates = { ...exchangeRates };
  state.decision.exchange = {
    batch: {
      label: "兑换情报",
      count,
      limits: Object.fromEntries(Object.keys(rates).map((key) => [key, count])),
      exchange: { unit: "情报", rates, replaces: ["cash", "basic"] },
    },
    step: step("exchange-many", cleanup ? { resume: data } : {}),
  };
}
function exchange(ctx: FanContext) {
  const { api, id } = ctx;
  return [
    api.option("cash", "1 情报换 3 金券", [
      spend(ctx, 1),
      api.gain(id, { cash: 3 }),
    ]),
    api.option("basic", "1 情报换 1 个基础资源", [
      spend(ctx, 1),
      api.task("allocate", id),
    ]),
  ];
}
export const casterAgent: FanModule = {
  id: "entrepreneur-caster-agent",
  expert: {
    id: "fan-caster-agent",
    portraits: {
      avatar: "/assets/fan/entrepreneur-caster-agent-avatar.webp",
      bust: "/assets/fan/entrepreneur-caster-agent-bust.webp",
    },
    name: "开斯特公爵代理人",
    face: "fan/405",
    dilemmas: ["fan/410/524", "fan/409/523", "fan/408/522", "fan/407/521"],
    describe: (round, s) => descriptions[round][s === "A" ? 0 : 1],
    marked: (round) => round === 1 || round === 3,
    onMainAction({ player, step }, { actor, action, steps }) {
      if (player.id === actor || player.prediction?.action !== action)
        return [];
      const hit = step("hit", { actor });
      // Older saves may already have queued the hit in a pending extra action.
      return steps.some((s) => s.kind === hit.kind && s.actor === player.id)
        ? []
        : [hit];
    },
    endRound(p) {
      delete p.prediction;
    },
    visibleState(p, viewer) {
      return p.prediction && (p.id === viewer || p.prediction.public)
        ? { prediction: p.prediction }
        : {};
    },
    attached: hats,
    separateAttachedRecall: true,
    back: {
      id: "hat",
      label: "灰礼帽",
      short: (name) => "帽" + name.slice(-1),
    },
    presentation: {
      handLabel: "开斯特公爵",
      counter: {
        label: "情报",
        note: "每点情报占用一个玩家标记。自己行动或收尾时，1 情报可换 3 金券或 1 个基础资源。",
      },
      markers: ({ prediction }) =>
        prediction
          ? [
              {
                label: "预言",
                value: prediction.label,
                note: prediction.public
                  ? "已公开，每次命中可获得 1 情报"
                  : "仅自己可见，首次命中后公开",
              },
            ]
          : [],
    },
    actions(p, add) {
      const e = p.oripathy!;
      if (e.markers)
        add("exchange", "兑换情报 · 1 情报换 3 金券或 1 个基础资源", "free");
      for (const d of e.dilemmas) {
        if (!d.marker || d.used || e.markers < price(p, d.round)) continue;
        const action =
          d.round === 1
            ? d.side === "A"
              ? "锅匠 · 放置影响力"
              : "裁缝 · 提升合作等级"
            : d.side === "A"
              ? "士兵 · 触发企业特效"
              : "水手 · 额外执行主要行动";
        add(
          `dilemma:${d.round}:quick`,
          action + ` · ${price(p, d.round)} 情报`,
        );
      }
    },
    reconcile(s, p, log) {
      const live = remaining(p);
      if (
        !live.length ||
        !live.every((r) => s.players.some((v) => v.discard.includes(r)))
      )
        return;
      for (const v of s.players)
        v.discard = v.discard.filter((r) => !live.includes(r));
      p.hand.push(...live);
      log(s, p.id, `剩余灰礼帽均已弃置，收回 ${live.length} 张灰礼帽`);
    },
  },
  steps: {
    dilemma({ state, data, api, step }) {
      if (data.round === 1) api.prepend(state, [step("intel", { count: 3 })]);
    },
    intel({ state, id, api, data, player }) {
      const max = Math.min(api.stock(state, id), data.count);
      if (max <= 0) {
        api.log(state, id, "没有可用玩家标记，无法获得情报");
        return;
      }
      api.decide(
        state,
        id,
        `现有 ${player.oripathy!.markers} 情报，可获得至多 ${max} 情报`,
        Array.from({ length: max + 1 }, (_, i) => {
          const count = max - i;
          return api.option(
            String(count),
            count ? `获得 ${count} 情报` : "不获得情报",
            count ? [api.task("o:markers-gain", id, { count })] : [],
          );
        }),
        "fan-intel",
      );
    },
    cover({ state, id, api, step, player }) {
      api.prepend(state, [
        step("predict"),
        step("send", { cash: 2 }),
        ...(side(player, 5) === "A"
          ? [step("send", { cash: 5 })]
          : side(player, 5) === "B"
            ? [step("beggar")]
            : []),
        ...(side(player, 7) === "A"
          ? [step("inspect")]
          : side(player, 7) === "B"
            ? [step("intel", { count: 2 })]
            : []),
      ]);
    },
    predict({ state, id, api, step }) {
      api.decide(
        state,
        id,
        "秘密预言一项主要行动 · 首次命中后公开",
        Object.entries(predictions).map(([action, label]) =>
          api.option(action, label, [step("predict-at", { action })]),
        ),
        "fan-predict",
        true,
      );
    },
    "predict-at"({ player, data }) {
      player.prediction = {
        action: data.action,
        label: predictions[data.action],
        public: false,
      };
    },
    hit({ state, player, id, api, step, data }) {
      const prediction = player.prediction!;
      prediction.public = true;
      api.log(
        state,
        id,
        `预言命中 · ${api.player(state, data.actor).name}执行了${prediction.label}`,
      );
      api.prepend(state, [step("intel", { count: 1 })]);
    },
    send({ state, id, api, player, step, data }) {
      const targets = state.players.filter(
        (p) => p.id !== id && !p.discard.some(isHat),
      );
      if (
        !player.hand.some(isHat) ||
        !targets.length ||
        !api.canPay(player, { cash: data.cash })
      )
        return;
      api.decide(
        state,
        id,
        `${data.cash === 5 ? "老总 · " : ""}支付 ${data.cash} 金券，给一名对手额外盖放灰礼帽`,
        [
          ...targets.map((p) =>
            api.option(p.id, p.name, [
              step("pick", { cash: data.cash, target: p.id }),
            ]),
          ),
          api.option("skip", "不盖放", []),
        ],
        "fan-send",
        true,
      );
    },
    pick({ state, id, api, player, step, data }) {
      api.decide(
        state,
        id,
        `给${api.player(state, data.target).name}盖放哪张灰礼帽？`,
        [
          ...player.hand
            .filter(isHat)
            .map((role) =>
              api.option(
                role,
                api.roleCard(role)!.name,
                [
                  api.pay(id, { cash: data.cash }),
                  step("send-at", { ...data, role }),
                ],
                undefined,
                api.roleCard(role)!.image,
              ),
            ),
          api.option("skip", "不盖放", []),
        ],
        "fan-hat",
        true,
      );
    },
    "send-at"({ state, id, api, player, data }) {
      const target = api.player(state, data.target);
      player.hand = player.hand.filter((r) => r !== data.role);
      (target.coveredFlows ??= []).push(data.role);
      api.log(state, id, `为${target.name}额外盖放一张灰礼帽`);
      api.log(state, id, `盖放的是${api.roleCard(data.role)!.name}`, [
        id,
        target.id,
      ]);
    },
    beggar({ state, id, api, player, step }) {
      const { rock, iron, ore } = player.wallet;
      if (rock + iron + ore < 1 || api.stock(state, id) < 1) return;
      api.decide(
        state,
        id,
        "乞丐 · 支付 1 个基础资源获得至多 3 情报",
        [
          api.option("pay", "支付", [
            api.task("pay-basic", id),
            step("intel", { count: 3 }),
          ]),
          api.option("skip", "跳过", []),
        ],
        "fan-beggar",
      );
    },
    inspect({ state, id, api, step }) {
      const targets = state.players.filter(
        (v) => v.id !== id && v.selected && v.coveredFlows?.some(isHat),
      );
      if (!targets.length) return;
      api.decide(
        state,
        id,
        "邦德 · 查看一名收到灰礼帽的对手的盖牌",
        [
          ...targets.map((v) =>
            api.option(v.id, v.name, [step("peek", { target: v.id })]),
          ),
          api.option("skip", "跳过", []),
        ],
        "fan-inspect",
        true,
      );
    },
    peek(ctx) {
      const { state, id, api, step, player, data } = ctx;
      const target = api.player(state, data.target),
        card = api.roleCard(target.selected!)!;
      api.decide(
        state,
        id,
        `邦德 · ${target.name}盖放了${card.name}`,
        [
          api.option("skip", "保持秘密", [], undefined, card.image),
          ...(player.oripathy!.markers
            ? [
                api.option("show", "支付 1 情报公示", [
                  spend(ctx, 1),
                  step("show", { target: target.id }),
                ]),
              ]
            : []),
        ],
        "fan-peek",
        true,
      );
    },
    show({ state, id, api, data }) {
      const target = api.player(state, data.target);
      target.revealed = true;
      api.log(
        state,
        id,
        `邦德公示了${target.name}的盖牌 · ${api.roleCard(target.selected!)!.name}`,
      );
    },
    flip({ state, step, api }) {
      api.prepend(state, [step("intel", { count: 1 })]);
    },
    copy({ state, id, api, data }) {
      api.log(
        state,
        id,
        `跟随触发${api.roleCard(data.role)!.name}的${data.mode === "strategy" ? "策略" : "计谋"}`,
      );
      state.cause = {
        actor: id,
        text: "跟随触发" + api.roleCard(data.role)!.name,
      };
      api.prepend(state, api.roleSteps(state, id, data.role, data.mode));
    },
    unused({ state, id, api, step }) {
      const target = state.players.find(
        (v) => v.id !== id && v.coveredFlows?.some(isHat),
      );
      if (!target) return;
      const role = target.coveredFlows!.find(isHat)!;
      target.coveredFlows = target.coveredFlows!.filter((r) => r !== role);
      target.discard.push(role);
      api.log(
        state,
        id,
        `${target.name}未使用${api.roleCard(role)!.name}，翻开并弃置`,
      );
      api.prepend(state, [
        step("flip"),
        step("intel", { count: 4 }),
        step("unused"),
      ]);
    },
    ability(ctx) {
      const { state, id, player, api, data } = ctx;
      if (data.action === "exchange") {
        api.decide(
          state,
          id,
          "选择情报兑换方式",
          exchange(ctx),
          "fan-exchange",
        );
        offerExchange(ctx);
        return;
      }
      const round = Number(data.action.split(":")[1]);
      const d = player.oripathy!.dilemmas.find((v) => v.round === round)!;
      if (!d.marker || d.used) throw Error("该抉择本轮无法发动");
      d.used = true;
      const effect =
        round === 1
          ? d.side === "A"
            ? "place"
            : "upgrade"
          : d.side === "A"
            ? "trigger"
            : "o:extra-action";
      api.prepend(state, [
        spend(ctx, price(player, round)),
        api.task(
          effect,
          id,
          effect === "o:extra-action" ? { special: true } : {},
        ),
      ]);
    },
    cleanup(ctx) {
      const { state, id, player, api, step, data } = ctx;
      const n = player.oripathy!.markers,
        cost = 5 - discount(player);
      const options = n ? exchange(ctx) : [];
      if (side(player, 3) && n >= cost) {
        const soldier = side(player, 3) === "A";
        options.push(
          api.option(
            "convert",
            `${cost} 情报换 1 ${soldier ? "至纯源石" : "分"}`,
            [
              spend(ctx, cost),
              api.gain(id, soldier ? { prime: 1 } : { score: 1 }),
            ],
          ),
        );
      }
      for (const o of options) o.steps.push(step("cleanup", { ...data }));
      if (!data.used && side(player, 7) === "A") {
        for (const role of remaining(player)) {
          const card = api.roleCard(role)!;
          options.push(
            api.option(
              role,
              `邦德 · 移出${card.name}，执行策略与计谋，获得至多 2 情报`,
              [step("retire", { role }), step("cleanup", { used: true })],
              undefined,
              card.image,
            ),
          );
        }
      }
      if (options.length)
        api.decide(
          state,
          id,
          `代理人收尾 · 现有 ${n} 情报`,
          [...options, api.option("skip", "结束兑换", [])],
          "fan-cleanup",
        );
      offerExchange(ctx, true);
    },
    "exchange-many"(ctx) {
      const { api, state, id, data, step, player } = ctx;
      const ids: Resource[] = data.ids;
      if (ids.length > player.oripathy!.markers) throw Error("情报不足");
      const reward: Reward = {};
      for (const key of ids) {
        const rate = exchangeRates[key];
        if (!rate) throw Error("该资源不可兑换");
        reward[key] = (reward[key] ?? 0) + rate;
      }
      api.log(state, id, `兑换资源，支付 ${ids.length} 情报`);
      api.prepend(state, [
        spend(ctx, ids.length),
        api.gain(id, reward),
        ...(data.resume ? [step("cleanup", data.resume)] : []),
      ]);
    },
    retire({ state, id, player, api, data, step }) {
      const role = data.role;
      for (const v of state.players) {
        v.hand = v.hand.filter((r) => r !== role);
        v.discard = v.discard.filter((r) => r !== role);
        if (v.selected === role) v.selected = null;
        if (v.coveredFlows)
          v.coveredFlows = v.coveredFlows.filter((r) => r !== role);
      }
      state.cause = { actor: id, text: "邦德 · " + api.roleCard(role)!.name };
      player.removed.push(role);
      api.log(state, id, `邦德将${api.roleCard(role)!.name}放回游戏盒`);
      api.prepend(state, [
        ...api.roleSteps(state, id, role, "strategy"),
        ...api.roleSteps(state, id, role, "tactic"),
        step("intel", { count: 2 }),
      ]);
    },
  },
};
