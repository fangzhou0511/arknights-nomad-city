// 选择窗口里的「来源」：这个收益是哪家企业、哪张牌、哪位企业家给的。
// 规则引擎排效果时本来不记来源，这里给每个排队的效果补一个 from，弹出选择时跟着交给界面。
// 只有手机里的本机服务用（build-web.mjs 打包时用 source-plugin.mjs 接进去），规则怎么算、人机怎么想都不变。
// 旧存档里没有 from，就按当时正在进行的行动（cause）来说。
import {
  ENTERPRISE_NAMES,
  EVENT_BY_ID,
  FACILITY_BY_ID,
  PATTERN_BY_ID,
  ROLE_BY_ID,
} from "@pkg/packages/rules/src/data.ts";
import { ALL_ENTREPRENEURS } from "@pkg/packages/rules/src/oripathy-data.ts";
import { dilemmaDescription } from "@pkg/packages/rules/src/oripathy-experts.ts";
import type {
  Decision,
  GameState,
  Step,
} from "@pkg/packages/rules/src/types.ts";

export type Source = {
  /** 「艾玛·霍普金斯 · 深化合作」 */
  text: string;
  /** 是谁的效果。 */
  who?: string;
  /** 为什么现在触发：「你的喀兰贸易升了 1 级」。 */
  why?: string;
  /** 自己刚点的主要行动，不用再告诉自己一遍。 */
  plain?: true;
};
type Marked = Step & { from?: Source };

let current: Source | null = null;
export const now = () => current;
export const set = (source: Source | null) => void (current = source);

/** 新指令开始：选择题沿用题目的来源，别的指令看它自己写的 cause。 */
export function begin(s: GameState, type: string) {
  current =
    type === "choose" && !s.parallel
      ? ((s.decision as { from?: Source } | null)?.from ?? null)
      : null;
}

const add = (step: Step, from: Source | null): Step =>
  ((step as Marked).from || !from ? step : { ...step, from }) as Step;
/** 排进队伍的效果，没写来源的都算在正在结算的这一个头上。 */
export const stamp = (steps: Step[]) => steps.map((step) => add(step, current));
export const mark = (steps: Step[], from: Source | null) =>
  steps.map((step) => add(step, from));

const side = (mode: string) => (mode === "strategy" ? "策略" : "计谋");
export const role = (
  steps: Step[] | null,
  id: string,
  roleId: string,
  mode: string,
) =>
  steps &&
  mark(steps, {
    text: `${ROLE_BY_ID[roleId]?.name ?? roleId} · ${side(mode)}`,
    who: id,
  });
export const entry = (steps: Step[], id: string, cardId: string) =>
  mark(steps, {
    text: `${FACILITY_BY_ID[cardId]?.name ?? cardId} · 入场效果`,
    who: id,
  });
export const company = (
  steps: Step[],
  id: string,
  key: string,
  level: number,
) =>
  mark(steps, {
    text: `${ENTERPRISE_NAMES[key] ?? key} · ${level} 级特效`,
    who: id,
  });
export const upgrade = (
  steps: Step[],
  id: string,
  key: string,
  level: number,
) =>
  mark(steps, {
    text: `${ENTERPRISE_NAMES[key] ?? key} · ${level} 级奖励`,
    who: id,
  });
export function reaction(s: GameState, steps: Step[], id: string) {
  const lasting = s.players
    .find((p) => p.id === id)!
    .persistent.filter((v) => v.roleId.startsWith("fan-"));
  const text =
    lasting.length === 1 ? (ROLE_BY_ID[lasting[0].roleId]?.name ?? "") : "";
  return mark(steps, {
    text: text ? `${text} · 持续效果` : "角色持续效果",
    who: id,
  });
}
/** 收尾：效果自己没写来源的，用收尾列表里的名字。 */
export const cleanup = (steps: Step[], label: (step: Step) => string) =>
  steps.map((step) => {
    const text = label(step);
    return text === "结算收尾效果"
      ? step
      : add(step, {
          text: `${text.split("：")[text.startsWith("企业家收尾") ? 1 : 0]} · 收尾`,
          who: step.actor,
        });
  });

/** 抉择的名字：「深化合作」。官方的没有名字，写第几回合。 */
function dilemma(who: string, round: number, face: string) {
  const text = dilemmaDescription(who, round, face) ?? "";
  return who.startsWith("fan-") ? text.split(" · ")[0] : `第 ${round} 回合抉择`;
}
/** 同人企业家的哪个效果出自哪一项抉择。没列的只写企业家的名字。 */
const ROUNDS: Record<string, number> = {
  "entrepreneur-emma:upgraded": 1,
  "entrepreneur-emma:triggered": 5,
  "entrepreneur-emma:grant": 3,
  "entrepreneur-emma:offer": 3,
  "entrepreneur-mizuki:harvested": 1,
};

function expert(s: GameState, step: Step, held: Source | null): Source | null {
  const p = s.players.find((v) => v.id === step.actor)!;
  const who = p.oripathy?.entrepreneur;
  const name = ALL_ENTREPRENEURS.find((v) => v.id === who)?.name;
  if (!who || !name) return held;
  const data = (step.data ?? {}) as Record<string, any>;
  const [, module, kind] = step.kind.split(":");
  const round =
    step.kind === "o:dilemma-at" ||
    kind === "dilemma" ||
    step.kind === "o:tactical"
      ? Number(data.round)
      : Number(
          /^dilemma:(\d)/.exec(String(data.action ?? ""))?.[1] ??
            ROUNDS[`${module}:${kind}`] ??
            0,
        );
  const face =
    data.side ?? p.oripathy!.dilemmas.find((v) => v.round === round)?.side;
  // 企业家自己的后续步骤沿用前一步写好的抉择。
  if (!(round && face) && held?.who === p.id && held.text.startsWith(name))
    return held;
  const text =
    step.kind === "o:tactical"
      ? `${name} · 第 ${round} 回合战术`
      : round && face
        ? `${name} · ${dilemma(who, round, face)}`
        : name;
  const actor = s.players.find((v) => v.id === data.actor);
  const firm = data.company && (ENTERPRISE_NAMES[data.company] ?? data.company);
  const why =
    actor && firm && kind === "upgraded"
      ? `${actor.name}的${firm}升了 ${data.count ?? 1} 级`
      : actor && firm && kind === "triggered"
        ? `${actor.name}触发了${firm}`
        : undefined;
  return { text, who: p.id, ...(why ? { why } : {}) };
}

/** 开始执行一个效果：它自己是新来源就换成它，不是就沿用排队时记下的。 */
export function enter(s: GameState, step: Step) {
  const data = (step.data ?? {}) as Record<string, any>;
  const held =
    (step as Marked).from ??
    (s.phase === "setup"
      ? { text: "开局布置" }
      : s.phase === "actions" && s.cause
        ? {
            text: s.cause.text,
            who: s.cause.actor,
            ...(/[· ]/.test(s.cause.text) ? {} : { plain: true as const }),
          }
        : null);
  current = held;
  if (
    step.kind.startsWith("fan:entrepreneur-") ||
    step.kind === "o:dilemma-at" ||
    step.kind === "o:tactical"
  )
    current = expert(s, step, held);
  else if (step.kind === "special" && PATTERN_BY_ID[data.pattern])
    current = {
      text: `${PATTERN_BY_ID[data.pattern].name} · 特殊行动`,
      who: step.actor,
    };
  else if (step.kind === "discover") {
    const node = s.board.nodes.find((v) => v.id === data.node);
    const event = node && EVENT_BY_ID[s.eventDecks[node.tier][0]];
    if (event) current = { text: `探索事件 · ${event.name}`, who: step.actor };
  }
}

// 展示本题的公开兑换条件，不把执行步骤发给客户端，也不往存档写新字段。
function saleTerms(d: Decision) {
  const all = d.kind === "forced-sale";
  if (!all && !(d.kind === "target-player" && d.title === "选择出售资源的玩家"))
    return {};
  const first = d.options[0]?.steps[0];
  if (
    all &&
    first?.kind === "forced-sale-player" &&
    typeof first.data?.price === "number"
  )
    return { sale: { all: false, price: first.data.price } };
  for (const option of d.options) {
    for (let i = 0; i < option.steps.length; i += 2) {
      const pay = option.steps[i],
        gain = option.steps[i + 1];
      if (
        pay.kind !== "pay-plain" ||
        gain?.kind !== "gain" ||
        pay.actor !== gain.actor
      )
        return {};
      const cost = pay.data?.cost as Record<string, number> | undefined;
      const cash = (gain.data?.reward as { cash?: number } | undefined)?.cash;
      const resource = Object.keys(cost ?? {})[0];
      if (
        !cost ||
        !["rock", "ore", "iron"].includes(resource) ||
        typeof cash !== "number"
      )
        return {};
      if (cost[resource] > 0)
        return {
          sale: {
            all,
            price: cash / cost[resource],
            ...(!all ? { resource } : {}),
          },
        };
    }
  }
  const resource = Object.keys((first?.data?.cost ?? {}) as object)[0];
  return resource ? { sale: { all, ...(!all ? { resource } : {}) } } : {};
}

// 只摘出本人已选的招募对象或本次操作的性质。同人卡可能沿用相同的选牌窗口，但执行不同的效果。
function choiceInfo(d: Decision) {
  if (!d.options.length) return {};
  if (
    d.kind === "city" &&
    d.options.some((o) =>
      o.steps.some((s) => s.kind === "relocate" && s.data?.eunectes),
    )
  )
    return { cityShifts: true };
  if (d.kind === "operative-retire") {
    const role = d.options[0].steps[1]?.data?.role;
    if (
      typeof role === "string" &&
      ROLE_BY_ID[role] &&
      d.options.every(({ id, steps }) => {
        const [leave, join] = steps;
        return (
          steps.length === 2 &&
          leave.kind === "retire-hand" &&
          leave.actor === d.playerId &&
          leave.data?.role === id &&
          !leave.data.private &&
          join.kind === "operative-recruit-at" &&
          join.actor === d.playerId &&
          join.data?.role === role &&
          join.data.retire === id
        );
      })
    )
      return { recruitRole: role };
  }
  if (
    d.kind === "rhodes-recall" &&
    d.options.every(
      ({ id, steps }) =>
        steps.length === 1 &&
        steps[0].kind === "rhodes-recall-at" &&
        steps[0].actor === d.playerId &&
        steps[0].data?.role === id,
    )
  )
    return { rhodesRecall: true };
  return {};
}

// 只计本人的连续收回奖励。移动或其他效果还没决断时，不预读后面的选择。
function recallInfo(s: GameState, d: Decision) {
  if (s.parallel || d.kind !== "recall" || d.options.length !== 2) return {};
  const [cash, move] = d.options;
  const a = cash.steps[0],
    b = move.steps[0];
  if (
    cash.id !== "cash" ||
    move.id !== "shift" ||
    cash.steps.length !== 1 ||
    move.steps.length !== 1 ||
    a.kind !== "gain" ||
    a.actor !== d.playerId ||
    (a.data?.reward as { cash?: number })?.cash !== 5 ||
    b.kind !== "shift" ||
    b.actor !== d.playerId ||
    b.data?.count !== 1
  )
    return {};
  let recallCount = 1;
  for (const step of s.queue) {
    if (step.kind !== "recall-reward" || step.actor !== d.playerId) break;
    recallCount++;
  }
  return { recallCount };
}

/** 只给要做选择的人看。 */
export const shown = (
  s: GameState,
  decision: Decision & { from?: Source },
  id: string,
) => {
  if (decision.playerId !== id) return {};
  const info =
    decision.kind === "recall" ? recallInfo(s, decision) : choiceInfo(decision);
  const from = decision.from;
  // 开局布置不是谁给的收益，不占一行。
  if (!from || s.phase === "setup" || (from.plain && from.who === id))
    return info;
  const me = s.players.find((p) => p.id === id)!.name;
  return {
    ...info,
    source: {
      text: from.text,
      ...saleTerms(decision),
      ...(from.who && from.who !== id
        ? { owner: s.players.find((p) => p.id === from.who)?.name }
        : {}),
      ...(from.why
        ? {
            why:
              from.why.startsWith(me + "的") || from.why.startsWith(me + "触")
                ? "你" + from.why.slice(me.length)
                : from.why,
          }
        : {}),
    },
  };
};
