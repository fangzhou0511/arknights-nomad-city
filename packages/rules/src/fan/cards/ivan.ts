import type { FanModule, FanContext } from "../types.ts";
import type { GameState, Player, Step, Option } from "../../types.ts";

const side = (p: Player, n: number) =>
  p.oripathy?.dilemmas.find((d) => d.round === n)?.side;
const count = (p: Player) => p.revelation?.count ?? 0;
const supply = (s: GameState) =>
  13 - s.players.reduce((a, p) => a + count(p), 0);
const name = "伊万杰利斯塔十一世";
const text: Record<string, string> = {
  "1A": "真实 · 先干员特派，再额外盖放一张手牌（只能用一个技能）。每发动一个角色技能，给对手1启示，再在企业家之间移动1启示。",
  "1B": "历法 · 先干员特派，再将一张手牌留场，不发动技能，保留持续效果。每发动一个角色技能，分配2启示给对手，不足2个不发。",
  "3A": "言语 · 失去1分。触发箴言时发动者得3金券，你得4金券。可强制对手支付并发动，不占主动次数。",
  "3B": "价值 · 失去1分。收尾每人按自己的启示得金券，最多5。快速行动归还1启示，再分别调动启示或持续牌上的玩家标记，合计3个。",
  "5A": "规则 · 失去1分并从整堆挑选干员。箴言可用自己的弃牌。特殊行动归还自己企业家上的启示以发动箴言。",
  "5B": "意义 · 失去1分并从整堆挑选干员。箴言可用自己的留场角色，除一次性技能外保留。特殊行动从对手移入等量启示。",
  "7A": "尊严 · 立即移动场上启示发动箴言。各对手每4启示得1分，你得2分；自身没有启示再得2分。快速行动归还3启示额外盖牌。",
  "7B": "在光明中行 · 各人向你展示一张手牌并决定留场或让你得1分。对手无需许可。自己每4启示得1分，集齐再得2分。归还5启示使下次特殊行动变为快速行动。",
};
type Zone = "hand" | "discard" | "field";
function cards(owner: Player, p: Player) {
  const list: { role: string; zone: Zone }[] = p.hand.map((role) => ({
    role,
    zone: "hand",
  }));
  if (side(owner, 5) === "A")
    for (const role of p.discard) list.push({ role, zone: "discard" });
  if (side(owner, 5) === "B")
    for (const v of p.persistent) list.push({ role: v.roleId, zone: "field" });
  return list;
}
function usable(
  s: GameState,
  owner: Player,
  p: Player,
  limit: number,
  initial: (r: string) => boolean,
) {
  return (
    limit >= 3 &&
    !p.oripathy?.turnBlocked &&
    !(s.roleBlocked && s.players[s.active].id === p.id) &&
    cards(owner, p).some((v) => limit >= 4 || initial(v.role))
  );
}
function movement(
  ctx: FanContext,
  from: Player | undefined,
  to: Player | undefined,
  n: number,
) {
  const { api, state, id } = ctx;
  if (!n || from === to || (from ? count(from) : supply(state)) < n)
    throw Error("启示数量不足");
  if (from) from.revelation!.count -= n;
  if (to) (to.revelation ??= { count: 0 }).count += n;
  api.log(
    state,
    id,
    (from?.name ?? "供应堆") +
      " → " +
      (to?.name ?? "供应堆") +
      " · " +
      n +
      "启示",
  );
}
function chooseCard(
  ctx: FanContext,
  actor: Player,
  roles: string[],
  title: string,
  action: string,
  source?: { sourceLabel: string; sourceShort: string },
) {
  const { api, state, step } = ctx;
  api.decide(
    state,
    actor.id,
    title,
    roles.map((role) =>
      api.option(
        role,
        api.roleCard(role)!.name,
        [
          step(action, {
            actor: actor.id,
            role,
            ...source,
          }),
        ],
        undefined,
        api.roleCard(role)!.image,
      ),
    ),
    "fan-role-pick",
    true,
  );
}
function take(list: string[], role: string) {
  const i = list.indexOf(role);
  if (i < 0) throw Error("角色已不在该区域");
  list.splice(i, 1);
}
function cover(p: Player, r: string, single = false) {
  (p.coveredFlows ??= []).push(r);
  if (single) (p.singleCovered ??= []).push(r);
}
function install(
  p: Player,
  r: string,
  sourceLabel?: string,
  sourceShort?: string,
) {
  take(p.hand, r);
  p.persistent.push({
    roleId: r,
    markers: 0,
    stash: [],
    ...(sourceLabel && { sourceLabel, sourceShort }),
  });
}
function sources(s: GameState, p: Player, method: string) {
  if (method === "return") return [p];
  // By id: working out what can be converted hands in a copy of the player.
  if (method === "collect")
    return s.players.filter((v) => (s.legacyFan ? v !== p : v.id !== p.id));
  return s.players;
}
function payments(
  ctx: FanContext,
  actor: Player,
  method: string,
  forced = false,
) {
  const { api, state: s, player: p, step } = ctx;
  const max =
    method === "guest"
      ? count(actor)
      : sources(s, p, method).reduce((n, v) => n + count(v), 0);
  const opts: Option[] = [];
  for (const n of [3, 4]) {
    if (max < n || !usable(s, p, actor, n, api.startingRole)) continue;
    opts.push(
      api.option(
        String(n),
        n === 3
          ? "3启示 · 初始角色 · 教宗得1分"
          : "4启示 · 任意角色 · 教宗得1分、4金券",
        [step("select", { method, actor: actor.id, n, forced })],
      ),
    );
  }
  api.decide(
    s,
    actor.id,
    "启示箴言 · 选择费用，只发动一个技能",
    opts,
    "fan-sermon",
  );
}
function eligible(
  s: GameState,
  p: Player,
  actor: Player,
  initial: (r: string) => boolean,
) {
  return p.id !== actor.id && usable(s, p, actor, count(actor), initial);
}
export const ivan: FanModule = {
  id: "entrepreneur-ivan",
  expert: {
    id: "fan-ivan",
    name,
    face: "fan/499",
    dilemmas: ["fan/498/536", "fan/497/535", "fan/496/534", "fan/495/533"],
    portraits: {
      avatar: "/assets/fan/entrepreneur-ivan-avatar.webp",
      bust: "/assets/fan/entrepreneur-ivan-bust.webp",
    },
    marked: (n) => n > 1,
    describe: (n, b) => text[n + b],
    tableState: (p) =>
      p.revelation
        ? {
            revelation: {
              count: p.revelation.count,
              supply: p.revelation.supply,
              used: p.revelation.used,
              quick: p.revelation.quick,
            },
          }
        : {},
    presentation: {
      tableMarkers: (p) =>
        p.revelation
          ? [
              {
                label: "启示",
                value:
                  String(p.revelation.count) +
                  (p.revelation.supply != null
                    ? " · 库存 " + p.revelation.supply
                    : ""),
                note:
                  "13个专用标记。支付3个发动初始角色或4个发动任意角色的一个技能。" +
                  (p.revelation.used ? "本回合已主动发动。" : "") +
                  (p.revelation.quick ? "下次特殊行动为快速行动。" : ""),
              },
            ]
          : [],
    },
    endRound(p) {
      if (p.revelation) {
        delete p.revelation.quick;
      }
    },
    reconcile(s, p) {
      for (const v of s.players) v.revelation ??= { count: 0 };
      p.revelation!.supply = supply(s);
    },
    guestAction(s, p, v, initial) {
      if (!v.revelation?.used && eligible(s, p, v, initial))
        return (
          "启示箴言 · " +
          (side(p, 7) === "B"
            ? "支付启示发动一个技能"
            : "向教宗申请发动一个技能")
        );
    },
    convertSpecial: (p) =>
      p.revelation?.quick
        ? {
            label: "在光明中行 · 快速执行特殊行动",
            required: 0,
            forced: true,
            badge: "光明",
          }
        : undefined,
    actions(p, add, s, _available, _canPay, _canDock, initial) {
      for (const d of p.oripathy!.dilemmas) {
        if (!d.marker || d.used) continue;
        const a = d.side === "A";
        if (d.round === 3) {
          if (a && s.players.some((v) => eligible(s, p, v, initial)))
            add("dilemma:3:quick", "言语 · 强制对手发动箴言（不占主动次数）");
          if (!a && count(p))
            add("dilemma:3:quick", "价值 · 归还1启示并调动3个标记");
        }
        if (
          d.round === 5 &&
          usable(
            s,
            p,
            p,
            sources(s, p, a ? "return" : "collect").reduce(
              (n, v) => n + count(v),
              0,
            ),
            initial,
          )
        )
          add(
            "dilemma:5:main",
            a ? "规则 · 归还启示发动箴言" : "意义 · 从对手收取启示发动箴言",
            true,
          );
        if (d.round === 7) {
          if (a && count(p) >= 3 && (p.hand.length || p.discard.length))
            add("dilemma:7:quick", "尊严 · 归还3启示，额外盖放角色");
          if (!a && count(p) >= 5)
            add(
              "dilemma:7:quick",
              "在光明中行 · 归还5启示，下次特殊行动改为快速行动",
            );
        }
      }
    },
    score(p, s) {
      const out: Record<string, number> = {};
      if (side(p, 7) === "A")
        out["尊严"] = s.players
          .filter((v) => v !== p)
          .reduce((n, v) => n + 2 * Math.floor(count(v) / 4), count(p) ? 0 : 2);
      if (side(p, 7) === "B")
        out["在光明中行"] =
          Math.floor(count(p) / 4) + (count(p) === 13 ? 2 : 0);
      return out;
    },
    scoreOther(p, v) {
      return side(p, 7) === "A" && p !== v
        ? { "尊严 · 启示": Math.floor(count(v) / 4) }
        : ({} as Record<string, number>);
    },
  },
  steps: {
    dilemma(ctx) {
      const {
        state: s,
        id,
        player: p,
        api,
        data: { round, side: b },
        step,
      } = ctx;
      const a = b === "A";
      if (round === 1) {
        api.prepend(s, [
          api.task("operative-draw", id),
          step("after-dispatch", { side: b }),
        ]);
      }
      if (round === 3 || round === 5)
        api.prepend(s, [
          api.gain(id, { score: -1 }),
          ...(round === 5
            ? [api.task("operative-draw", id, { select: true })]
            : []),
        ]);
      if (round === 7) {
        if (a) payments(ctx, p, "move");
        else
          api.prepend(
            s,
            s.players.map((v) => step("show", { actor: v.id })),
          );
      }
    },
    "after-dispatch"(ctx) {
      const { player, data } = ctx;
      const a = data.side === "A";
      chooseCard(
        ctx,
        player,
        player.hand,
        a
          ? "真实 · 额外盖放，只能发动一个技能"
          : "历法 · 留场不发动技能，持续效果保留",
        a ? "cover" : "install",
        a ? undefined : { sourceLabel: "历法角色", sourceShort: "历法" },
      );
    },
    cover({ player: p, data }) {
      if (!data.role) return;
      take(data.discard ? p.discard : p.hand, data.role);
      cover(p, data.role, !data.extra);
    },
    install({ state: s, data, api }) {
      const p = api.player(s, data.actor);
      install(p, data.role, data.sourceLabel, data.sourceShort);
      api.log(
        s,
        p.id,
        api.roleCard(data.role)!.name + " 留场，未发动技能，持续效果保留",
      );
    },
    show(ctx) {
      const p = ctx.api.player(ctx.state, ctx.data.actor);
      chooseCard(ctx, p, p.hand, "在光明中行 · 向教宗展示一张手牌", "shown");
    },
    shown({ api, state: s, id, data, step }) {
      const p = api.player(s, data.actor),
        r = api.roleCard(data.role)!;
      api.log(s, p.id, "向教宗展示 " + r.name, [id, p.id]);
      api.decide(
        s,
        p.id,
        "在光明中行 · " + r.name,
        [
          api.option("keep", "留场，不发动技能，保留持续效果", [
            step("install", {
              ...data,
              sourceLabel: "在光明中行",
              sourceShort: "光明",
            }),
          ]),
          api.option("point", "保留手牌，教宗获得1分", [
            api.gain(id, { score: 1 }),
          ]),
        ],
        "fan-show",
        true,
      );
    },
    skill({ state: s, player: p, api, step }) {
      const b = side(p, 1);
      if (b === "A")
        api.prepend(s, [
          ...(supply(s) ? [step("give", { left: 1 })] : []),
          step("move", { left: 1, method: "move" }),
        ]);
      if (b === "B" && supply(s) >= 2)
        api.prepend(s, [step("give", { left: 2 })]);
    },
    give({ state: s, id, data, api, step }) {
      api.decide(
        s,
        id,
        "分配启示 · 剩 " + data.left + " 个",
        s.players
          .filter((v) => v.id !== id)
          .map((v) =>
            api.option(v.id, v.name + " · 已有 " + count(v), [
              step("transfer", { to: v.id }),
              ...(data.left > 1 ? [step("give", { left: data.left - 1 })] : []),
            ]),
          ),
        "fan-revelation",
      );
    },
    transfer(ctx) {
      const { data, api, state } = ctx;
      movement(
        ctx,
        data.from ? api.player(state, data.from) : undefined,
        data.to ? api.player(state, data.to) : undefined,
        1,
      );
    },
    move({ state: s, player: p, id, data, api, step }) {
      const choices: Option[] = [];
      for (const from of sources(s, p, data.method)) {
        const available = data.remaining?.[from.id] ?? count(from);
        if (!available) continue;
        for (const to of data.method === "collect" ? [p] : s.players) {
          if (from === to) continue;
          const remaining =
            data.remaining ??
            Object.fromEntries(s.players.map((v) => [v.id, count(v)]));
          choices.push(
            api.option(
              from.id + ":" + to.id,
              from.name + "（可移 " + available + "） → " + to.name,
              [
                step("transfer", { from: from.id, to: to.id }),
                ...(data.left > 1
                  ? [
                      step("move", {
                        ...data,
                        left: data.left - 1,
                        remaining: { ...remaining, [from.id]: available - 1 },
                      }),
                    ]
                  : []),
              ],
            ),
          );
        }
      }
      api.decide(
        s,
        id,
        "移动启示 · 剩 " + data.left + " 个",
        choices,
        "fan-transfer",
      );
    },
    guest({ state: s, player: p, api, id, data, step }) {
      if (side(p, 7) === "B") {
        api.prepend(s, [step("approved", data)]);
        return;
      }
      api.decide(
        s,
        id,
        api.player(s, data.actor).name + " 申请发动启示箴言",
        [
          api.option("yes", "允许", [step("approved", data)]),
          api.option("no", "拒绝，不扣启示或次数", []),
        ],
        "fan-permission",
      );
    },
    approved(ctx) {
      payments(ctx, ctx.api.player(ctx.state, ctx.data.actor), "guest");
    },
    select({ state: s, player: p, data, api, step }) {
      const actor = api.player(s, data.actor);
      const zones = { hand: "手牌", discard: "弃牌", field: "留场" };
      api.decide(
        s,
        actor.id,
        "启示箴言 · 选择角色与一个技能",
        cards(p, actor)
          .filter(({ role }) => data.n === 4 || api.startingRole(role))
          .flatMap(({ role, zone }) =>
            ["strategy", "tactic"]
              .filter((mode) => api.canPlayRole(actor.id, role, mode))
              .filter(
                (b) =>
                  b === "strategy" || !actor.disabledTactics?.includes(role),
              )
              .map((b) =>
                api.option(
                  zone + ":" + role + ":" + b,
                  zones[zone] +
                    " · " +
                    api.roleCard(role)!.name +
                    " · " +
                    (b === "strategy" ? "策略" : "计谋"),
                  [step("cast", { ...data, zone, role, side: b })],
                  undefined,
                  api.roleCard(role)!.image,
                ),
              ),
          ),
        "fan-sermon-role",
        true,
      );
    },
    cast(ctx) {
      const { state: s, player: p, id, api, data, step } = ctx;
      const { actor, role, zone, n, method } = data,
        v = api.player(s, actor),
        steps: Step[] = [];
      if (method === "guest") {
        movement(ctx, v, p, n);
        if (!data.forced) v.revelation!.used = true;
      } else if (method === "return") movement(ctx, p, undefined, n);
      else steps.push(step("move", { left: n, method }));
      if (zone !== "field") take(zone === "hand" ? v.hand : v.discard, role);
      v.roleUsedThisTurn = true;
      steps.push(
        api.task("fan-use-role", actor, { role, side: data.side }),
        api.task("finish-extra-role", actor, { role }),
        api.gain(id, { score: 1, ...(n === 4 ? { cash: 4 } : {}) }),
      );
      if (side(p, 3) === "A")
        steps.push(api.gain(actor, { cash: 3 }), api.gain(id, { cash: 4 }));
      if (method === "guest" && !data.forced)
        steps.push(
          api.task("fan-role-event", actor, { event: { kind: "quick-used" } }),
        );
      api.prepend(s, steps);
    },
    cleanup({ state: s, api, player: p }) {
      if (side(p, 3) === "B")
        api.prepend(
          s,
          s.players
            .filter((v) => count(v) > 0)
            .map((v) => api.gain(v.id, { cash: Math.min(5, count(v)) })),
        );
    },
    round({ state: s }) {
      for (const v of s.players) if (v.revelation) delete v.revelation.used;
    },

    convert({ player: p }) {
      delete p.revelation!.quick;
    },
    ability(ctx) {
      const { player: p, api, state: s, id, data, step } = ctx;
      const n = Number(data.action.split(":")[1]),
        d = p.oripathy!.dilemmas.find((v) => v.round === n)!;
      if (!d.marker || d.used) throw Error("抉择不可用");
      d.used = true;
      const a = d.side === "A";
      if (n === 3 && a)
        api.decide(
          s,
          id,
          "言语 · 强制发动，不占对手主动次数",
          s.players
            .filter((v) => eligible(s, p, v, api.startingRole))
            .map((v) =>
              api.option(v.id, v.name, [step("force", { actor: v.id })]),
            ),
          "fan-force",
        );
      if (n === 3 && !a) {
        movement(ctx, p, undefined, 1);
        api.prepend(s, [step("adjust", { left: 3 })]);
      }
      if (n === 5) payments(ctx, p, a ? "return" : "collect");
      if (n === 7) {
        movement(ctx, p, undefined, a ? 3 : 5);
        if (!a) p.revelation!.quick = true;
        else
          api.decide(
            s,
            id,
            "尊严 · 从手牌或弃牌中额外盖放一张",
            [...p.hand, ...p.discard].map((role) =>
              api.option(
                role,
                (p.hand.includes(role) ? "手牌" : "弃牌") +
                  " · " +
                  api.roleCard(role)!.name,
                [
                  step("cover", {
                    role,
                    discard: p.discard.includes(role),
                    extra: true,
                  }),
                ],
                undefined,
                api.roleCard(role)!.image,
              ),
            ),
            "fan-cover",
            true,
          );
      }
    },
    force(ctx) {
      payments(ctx, ctx.api.player(ctx.state, ctx.data.actor), "guest", true);
    },
    adjust({ state: s, id, player: p, data, api, step }) {
      const options: Option[] = [];
      const add = (label: string, action: Step) =>
        options.push(
          api.option(String(options.length), label, [
            action,
            ...(data.left > 1 ? [step("adjust", { left: data.left - 1 })] : []),
          ]),
        );
      if (supply(s))
        add("启示供应堆 → 自己的企业家", step("transfer", { to: id }));
      if (count(p))
        add("自己的企业家 → 启示供应堆", step("transfer", { from: id }));
      for (const e of p.persistent) {
        const role = e.roleId,
          title = api.roleCard(role)!.name;
        const cap = api.markerCap(role);
        if (cap && e.markers < cap && api.stock(s, id) > 0)
          add("玩家标记供应堆 → " + title, step("adjust-role", { role, n: 1 }));
        if (e.markers > 0)
          add(
            title + " → 玩家标记供应堆",
            step("adjust-role", { role, n: -1 }),
          );
      }
      api.decide(
        s,
        id,
        "价值 · 移动标记，剩 " + data.left + " 个",
        options,
        "fan-adjust",
      );
    },
    "adjust-role"({ player: p, data, api, id, state: s }) {
      const v = p.persistent.find((e) => e.roleId === data.role)!;
      v.markers += data.n;
      if (v.markers === 0 && api.discardWhenEmpty(v.roleId)) {
        p.discard.push(v.roleId);
        p.persistent = p.persistent.filter((e) => e !== v);
      }
      api.log(s, id, api.roleCard(v.roleId)!.name + " 的标记剩 " + v.markers);
    },
  },
};
