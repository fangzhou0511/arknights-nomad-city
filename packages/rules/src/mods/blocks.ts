/**
 * The blocks an effect is put together from. One table drives the game, the
 * checker, the plain-words description and the editor, so a block cannot work
 * in one of them and be missing in another.
 */
import { signalSteps } from "./signals.ts";
import { modifierBlocks } from "./overrides.ts";
import { terrainBlocks } from "./terrain.ts";
import { statusBlocks } from "./status.ts";
import { entityBlocks } from "./entities.ts";
import { deckBlocks } from "./decks.ts";
import { economyBlocks } from "./economy.ts";
import { BASIC, RESOURCE_NAMES } from "../data.ts";
import { pieceAt, pieceKind, piecesLeft } from "../fan/pieces.ts";
import { changeGood, goodOf } from "../fan/script.ts";
import type { FanContext } from "../fan/types.ts";
import type {
  Option,
  Persistent,
  Player,
  Resource,
  Reward,
  Step,
  TradeOffers,
} from "../types.ts";
import { changeVariable, variableText } from "./variable-data.ts";
import { holder, storedValue, valueError, variableHome } from "./variables.ts";
import { describeChange, tracing, idleOption } from "./trace.ts";
import type { ModuleDef } from "./compile.ts";
import {
  checkedValue,
  TEXT_LIMIT,
  evaluate,
  formula,
  PackError,
  template,
  type Scope,
} from "./formula.ts";
import {
  asList,
  asReward,
  buildFrom,
  kindOf,
  ownPieces,
  library,
  seatOf,
  zoneValue,
  type Env,
} from "./library.ts";

/** A number, a yes/no, or a formula in words. */
export type Field = string | number | boolean | null;
export type Block = { do: string; when?: Field; [field: string]: any };
export type Choice = {
  id?: string;
  label?: string;
  when?: Field;
  each?: Field;
  as?: string;
  image?: Field;
  target?: Field;
  /** Does nothing by itself: a question with only such answers is skipped. */
  idle?: boolean;
  /** What is kept of an answer given together with others; its label if blank. */
  value?: Field;
  then?: Block[];
  /** Answers worked out again for every item of `each`. */
  options?: Choice[];
};

export type FieldType =
  | "num"
  | "cond"
  | "list"
  | "id"
  | "who"
  | "text"
  | "res"
  | "value"
  | "blocks"
  | "choices"
  /** Choices that only keep an answer, for a question put to several at once. */
  | "answers"
  /** One of the pack's sounds. */
  | "sound"
  /** One of the scenario's own resources, or with `coin` a printed one too. */
  | "good"
  | "coin"
  /** One of this card's kinds of special influence. */
  | "piece"
  | "enum"
  | "flag"
  | "name"
  | "card";
export type FieldDef = {
  type: FieldType;
  label: string;
  optional?: boolean;
  start?: any;
  options?: [string, string][];
  hint?: string;
};
export type BlockDef = {
  label: string;
  group: string;
  /** 1 everyday, 2 conditions and loops, 3 changes other rules. */
  layer: 1 | 2 | 3;
  /** Its line in the card's description; `[field]` is filled in. */
  say: string;
  fields: Record<string, FieldDef>;
  run?: (r: Run, b: Block) => Outcome;
};
export type Outcome = void | "yield" | "stop" | "break" | "wait" | Step[];

/** Where an effect has got to: a list of blocks and the next one in it. */
export type Frame = {
  p: string;
  i: number;
  /** Items still to come, for a loop over them. */
  each?: { as: string; rest: unknown[]; no: number };
  while?: string;
  component?: { caller: Scope; name: string; as?: string };
  restoreArg?: { value?: number };
};
export type RunData = {
  f: Frame[];
  v: Scope;
  /** The role card, by its name in the pack. */
  c?: string;
  /** Steps so far. */
  n?: number;
  cleanupText?: string;
  responding?: boolean;
};

/** What a block may use while it runs. */
export class Run {
  ctx: FanContext;
  env: Env;
  vars: Scope;
  frames: Frame[];
  data: RunData;
  root: unknown;
  constructor(
    ctx: FanContext,
    env: Env,
    vars: Scope,
    frames: Frame[],
    data: RunData,
    root: unknown,
  ) {
    this.ctx = ctx;
    this.env = env;
    this.vars = vars;
    this.frames = frames;
    this.data = data;
    this.root = root;
  }
  val(v: unknown, vars = this.vars): any {
    return value(v, vars, this.env);
  }
  num(v: unknown, fallback = 0): number {
    if (v === undefined || v === null || v === "") return fallback;
    const n = Math.floor(Number(this.val(v)));
    if (!Number.isFinite(n)) throw new PackError("这里应该是一个数");
    return n;
  }
  yes(v: unknown, vars = this.vars): boolean {
    return v === undefined || v === null || v === "" || !!this.val(v, vars);
  }
  text(v: unknown, vars = this.vars): string {
    return words(v, vars, this.env);
  }
  who(v: unknown): string {
    return seatOf(this.env, blank(v) ? undefined : this.val(v)).id;
  }
  /** One player or several, in order. */
  whom(v: unknown): string[] {
    if (blank(v)) return [this.env.id];
    const found = this.val(v);
    return (Array.isArray(found) ? found : [found]).map(
      (id) => seatOf(this.env, id).id,
    );
  }
  res(v: unknown): Reward {
    if (typeof v === "string") return asReward(this.val(v));
    if (!v || typeof v !== "object") throw new PackError("没有写资源");
    return asReward(
      Object.fromEntries(Object.entries(v).map(([k, n]) => [k, this.num(n)])),
    );
  }
  /** Engine data without the parts nobody filled in. */
  with(data: Record<string, unknown>) {
    return Object.fromEntries(
      Object.entries(data).filter(([, v]) => v !== undefined && v !== false),
    );
  }
  source(b: Block) {
    return blank(b.source) ? undefined : this.text(b.source);
  }
  list(v: unknown): string[] | undefined {
    return blank(v) ? undefined : asList(this.val(v));
  }
  task(kind: string, id: string, data?: Record<string, unknown>): Step {
    return this.ctx.api.task(kind, id, data);
  }
  role(v: unknown): string {
    const id = blank(v) ? this.env.self : this.val(v);
    if (!id) throw new PackError("没有指明是哪张角色牌");
    return String(id);
  }
  /** The rest of this effect, picked up later from `frames`. */
  resume(frames: Frame[], vars = this.vars): Step {
    return this.ctx.step("run", {
      f: frames,
      v: { ...vars },
      ...(this.data.c ? { c: this.data.c } : {}),
      n: (this.data.n ?? 0) + 1,
      ...(this.data.responding ? { responding: true } : {}),
    });
  }
  /** The frame of a list that belongs to the block now running. */
  inside(field: string): Frame {
    const { p, i } = this.frames[0];
    return { p: `${p}.${i}.${field}`, i: 0 };
  }
  /** What is left once the block now running is done. */
  after(): Frame[] {
    const [here, ...outer] = this.frames;
    return [{ ...here, i: here.i + 1 }, ...outer];
  }
}
export const blank = (v: unknown) => v === undefined || v === null || v === "";
export function value(v: unknown, vars: Scope, env: Env): any {
  return typeof v === "string" ? evaluate(formula(v), vars, env, library) : v;
}
export function words(v: unknown, vars: Scope, env: Env): string {
  if (typeof v !== "string") return checkedValue(String(v ?? ""), env.fuel);
  let text = "";
  for (const part of template(v)) {
    const next =
      typeof part === "string" ? part : evaluate(part, vars, env, library);
    text += String(next ?? "");
    if (text.length > TEXT_LIMIT) throw new PackError("文字太长");
  }
  return checkedValue(text, env.fuel);
}

const who: FieldDef = { type: "who", label: "谁", optional: true };
const source: FieldDef = {
  type: "text",
  label: "提示里写的来源",
  optional: true,
};
const times = (start: number): FieldDef => ({
  type: "num",
  label: "几次",
  optional: true,
  start,
});
const whose: FieldDef = {
  type: "enum",
  label: "谁的影响力",
  optional: true,
  options: [
    ["any", "任何人"],
    ["self", "自己"],
    ["opponent", "对手"],
  ],
};
const at: FieldDef = { type: "list", label: "只限这些位置", optional: true };
const company: FieldDef = { type: "id", label: "哪家企业" };
const piece: FieldDef = { type: "piece", label: "哪一种", start: "" };
const flag = (label: string): FieldDef => ({
  type: "flag",
  label,
  optional: true,
});
/** A fixed word such as `self`, or a formula that gives a player. */
const owner = (r: Run, v: unknown) =>
  blank(v)
    ? undefined
    : ["any", "self", "opponent"].includes(String(v))
      ? String(v)
      : r.who(v);
const stay = (r: Run, role: string): [Persistent[], number] => {
  const list = r.ctx.player.persistent;
  return [list, list.findIndex((v) => v.roleId === role)];
};
const drop = (list: string[], item: string) => {
  const i = list.indexOf(item);
  if (i >= 0) list.splice(i, 1);
  return i >= 0;
};

const sharedEffects = {
  ...modifierBlocks,
  ...terrainBlocks,
  ...statusBlocks,
  ...entityBlocks,
  ...deckBlocks,
  ...economyBlocks,
};

/** Check nested branches and named parts too. An effect can yield at any block. */
export function usesSharedEffects(value: unknown): boolean {
  if (!value || typeof value !== "object") return false;
  if (
    "do" in value &&
    typeof value.do === "string" &&
    (value.do === "signal" || Object.hasOwn(sharedEffects, value.do))
  )
    return true;
  return Object.values(value).some(usesSharedEffects);
}

export const BLOCKS: Record<string, BlockDef> = {
  ...sharedEffects,
  gain: {
    label: "获得资源或分数",
    group: "资源",
    layer: 1,
    say: "[who]获得 [res]",
    fields: {
      res: { type: "res", label: "获得", start: { cash: 3 } },
      who,
      harvest: flag("算作采集"),
    },
    run: (r, b) => {
      const reward = r.res(b.res);
      return r
        .whom(b.who)
        .map((id) =>
          b.harvest
            ? r.task("gain", id, { harvest: true, reward })
            : r.ctx.api.gain(id, reward),
        );
    },
  },
  pay: {
    label: "支付资源或失去分数",
    group: "资源",
    layer: 1,
    say: "[who]支付 [res]",
    fields: {
      res: { type: "res", label: "支付", start: { cash: 3 } },
      who,
      plain: flag("只能付资源本身，不能用角色牌上的标记代替"),
    },
    run: (r, b) => {
      const cost = r.res(b.res);
      const { api, state } = r.ctx;
      const ids = r.whom(b.who);
      const poor = ids.find((id) => !api.canPay(api.player(state, id), cost));
      if (poor) {
        if (tracing()) {
          const wallet = api.player(state, poor).wallet;
          const missing = (Object.keys(RESOURCE_NAMES) as Resource[]).flatMap((key) => {
            const need = cost[key] ?? 0;
            // Do not quote a computed amount from a hidden formula.
            return typeof b.res?.[key] === "number" && need > wallet[key]
              ? [RESOURCE_NAMES[key] + " 实有 " + wallet[key] + "，需要 " + need + "，缺 " + (need - wallet[key])]
              : [];
          });
          describeChange(["资源不足，效果没有继续", ...missing].join(" · "));
        }
        api.log(state, poor, "资源不足，效果没有继续");
        return "stop";
      }
      return ids.map((id) =>
        b.plain ? r.task("pay-plain", id, { cost }) : api.pay(id, cost),
      );
    },
  },
  payBasic: {
    label: "支付任意基础资源",
    group: "资源",
    layer: 1,
    say: "支付合计 [count] 个基础资源",
    fields: {
      count: { type: "num", label: "合计几个", start: 3 },
      source,
      who,
    },
    run: (r, b) => {
      const id = r.who(b.who);
      const wallet = r.ctx.api.player(r.ctx.state, id).wallet;
      const count = r.num(b.count, 1);
      if (BASIC.reduce((n, k) => n + wallet[k], 0) < count) {
        r.ctx.api.log(r.ctx.state, id, "基础资源不足，效果没有继续");
        return "stop";
      }
      return [r.task("pay-basic", id, r.with({ count, source: r.source(b) }))];
    },
  },
  allocate: {
    label: "自选基础资源",
    group: "资源",
    layer: 1,
    say: "[who]获得合计 [count] 个基础资源",
    fields: { count: { type: "num", label: "合计几个", start: 3 }, who },
    run: (r, b) =>
      r
        .whom(b.who)
        .map((id) => r.task("allocate", id, { count: r.num(b.count, 1) })),
  },
  sell: {
    label: "按单价卖出资源",
    group: "资源",
    layer: 1,
    say: "可按单价卖出资源",
    fields: {
      prices: {
        type: "res",
        label: "每种卖几金券",
        start: { rock: 3, ore: 3, iron: 4, prime: 15 },
      },
    },
    run: (r, b) => [r.task("sell", r.env.id, { prices: r.res(b.prices) })],
  },

  exchange: {
    label: "资源转换",
    group: "资源",
    layer: 1,
    say: "[who]可以把 [from] 换成 [to]",
    fields: {
      from: { type: "res", label: "付出", start: { score: 1 } },
      to: { type: "res", label: "换来", start: { prime: 1 } },
      most: {
        type: "num",
        label: "最多换几次",
        optional: true,
        start: 1,
        hint: "写 1 就是换或不换；写多了，玩家自己选换几次。",
      },
      who: { ...who, label: "谁来换" },
      must: flag("一定要换，不能不换"),
    },
    run: (r, b) => {
      const data = {
        from: r.res(b.from),
        to: r.res(b.to),
        most: Math.min(99, r.num(b.most, 1)),
        ...(b.must ? { must: true } : {}),
      };
      return data.most < 1
        ? []
        : r.whom(b.who).map((id) => r.ctx.step("exchange", { ...data, id }));
    },
  },
  gainGood: {
    label: "获得自定资源",
    group: "资源",
    layer: 1,
    say: "[who]获得 [count] [good]",
    fields: {
      good: { type: "good", label: "哪一种", start: "" },
      count: { type: "num", label: "几个", start: 1 },
      who,
    },
    run: (r, b) => {
      const count = r.num(b.count, 1);
      if (count > 0) moveGood(r, String(b.good), r.whom(b.who), count);
      return "yield";
    },
  },
  payGood: {
    label: "支付自定资源",
    group: "资源",
    layer: 1,
    say: "[who]支付 [count] [good]",
    fields: {
      good: { type: "good", label: "哪一种", start: "" },
      count: { type: "num", label: "几个", start: 1 },
      who,
    },
    run: (r, b) => {
      const id = String(b.good);
      const count = r.num(b.count, 1);
      const ids = r.whom(b.who);
      const poor = ids.find((p) => holds(r, p, id) < count);
      if (poor) {
        r.ctx.api.log(
          r.ctx.state,
          poor,
          `${goodOf(r.ctx.state, id)?.name ?? "资源"}不足，效果没有继续`,
        );
        return "stop";
      }
      if (count > 0) moveGood(r, id, ids, -count);
      return "yield";
    },
  },

  place: {
    label: "放置影响力",
    group: "影响力",
    layer: 1,
    say: "[who]放置 [count] 个影响力",
    fields: {
      count: times(1),
      who,
      at,
      source,
      ordinary: flag("只能放普通影响力"),
    },
    run: (r, b) => {
      const data = r.with({
        count: blank(b.count) ? undefined : r.num(b.count),
        targets: r.list(b.at),
        source: r.source(b),
        piece: b.ordinary ? "" : undefined,
      });
      return r.whom(b.who).map((id) => r.task("place", id, data));
    },
  },
  placeAt: {
    label: "放到指定的格子",
    group: "影响力",
    layer: 2,
    say: "把影响力放到选中的格子",
    fields: {
      slot: { type: "id", label: "哪个格子", start: "slot" },
      who,
      piece: {
        ...piece,
        label: "用哪一种特殊影响力",
        optional: true,
        start: undefined,
      },
      ordinary: flag("只能放普通影响力"),
    },
    run: (r, b) => {
      const id = r.who(b.who);
      const slot = String(r.val(b.slot));
      const kind = !blank(b.piece)
        ? kindOf(r.env, b.piece)
        : b.ordinary
          ? ""
          : undefined;
      return r.ctx.api
        .emptySlots(r.ctx.state, id, undefined, {
          piece: kind || undefined,
          normal: kind === "",
        })
        .includes(slot)
        ? [r.task("place-at", id, r.with({ slot, piece: kind }))]
        : undefined;
    },
  },
  remove: {
    label: "移除影响力",
    group: "影响力",
    layer: 1,
    say: "移除 [count] 个[whose]影响力",
    fields: { count: times(1), whose, at, source, who },
    run: (r, b) => [
      r.task(
        "remove",
        r.who(b.who),
        r.with({
          count: blank(b.count) ? undefined : r.num(b.count),
          who: owner(r, b.whose),
          targets: r.list(b.at),
          source: r.source(b),
        }),
      ),
    ],
  },
  removeAt: {
    label: "移除指定的影响力",
    group: "影响力",
    layer: 2,
    say: "移除选中的影响力",
    fields: { slot: { type: "id", label: "哪一个", start: "slot" } },
    run: (r, b) => {
      const slot = String(r.val(b.slot));
      return r.ctx.api
        .occupied(r.ctx.state, "any", r.env.id)
        .concat(r.ctx.api.occupied(r.ctx.state, "self", r.env.id))
        .includes(slot)
        ? [
            r.task("remove-at", r.env.id, {
              slot,
              ...(r.ctx.state.modReactions?.length
                ? { modProtectable: true }
                : {}),
            }),
          ]
        : undefined;
    },
  },
  shift: {
    label: "移动影响力",
    group: "影响力",
    layer: 1,
    say: "移动 [count] 个[whose]影响力",
    fields: {
      count: times(1),
      whose: {
        ...whose,
        options: [
          ["self", "自己"],
          ["opponent", "对手"],
        ],
      },
      source,
      who,
    },
    run: (r, b) => {
      const whose = owner(r, b.whose);
      return [
        r.task(
          "shift",
          r.who(b.who),
          r.with({
            count: blank(b.count) ? undefined : r.num(b.count),
            owner: whose === "self" ? undefined : whose,
            source: r.source(b),
          }),
        ),
      ];
    },
  },
  shiftAt: {
    label: "把指定的影响力移到指定的格子",
    group: "影响力",
    layer: 2,
    say: "把选中的影响力移到选中的格子",
    fields: {
      from: { type: "id", label: "从哪个格子", start: "from" },
      to: { type: "id", label: "到哪个格子", start: "to" },
    },
    run: (r, b) => {
      const { api, state } = r.ctx;
      const from = String(r.val(b.from));
      const to = String(r.val(b.to));
      const cut = from.lastIndexOf(":");
      const whose =
        state.sites[from.slice(0, cut)]?.slots[+from.slice(cut + 1)];
      return whose && api.destinations(state, whose, from).includes(to)
        ? [r.task("shift-at", r.env.id, { owner: whose, from, to })]
        : undefined;
    },
  },
  replace: {
    label: "替换影响力",
    group: "影响力",
    layer: 1,
    say: "替换 [count] 个影响力",
    fields: {
      count: times(1),
      nodesOnly: flag("只限资源点上的"),
      ordinary: flag("只能换成普通影响力"),
    },
    run: (r, b) => {
      const data = r.with({ resourceOnly: b.nodesOnly, normal: b.ordinary });
      return Array.from({ length: Math.min(20, r.num(b.count, 1)) }, () =>
        r.task(
          "replace",
          r.env.id,
          Object.keys(data).length ? data : undefined,
        ),
      );
    },
  },
  placeOrRemove: {
    label: "放置或移除影响力",
    group: "影响力",
    layer: 1,
    say: "执行 [count] 次：放置或移除影响力",
    fields: { count: times(1), source },
    run: (r, b) => [
      r.task(
        "blacksteel-action",
        r.env.id,
        r.with({ count: r.num(b.count, 1), sourceName: r.source(b) }),
      ),
    ],
  },
  moveFrom: {
    label: "移动指定的影响力，去哪里由玩家选",
    group: "影响力",
    layer: 2,
    say: "移动选中的影响力",
    fields: { slot: { type: "id", label: "哪一个", start: "slot" }, source },
    run: (r, b) => {
      const { state } = r.ctx;
      const slot = String(r.val(b.slot));
      if (state.oripathy?.security.includes(slot))
        return [r.task("o:security-destination", r.env.id, { slot, count: 1 })];
      const cut = slot.lastIndexOf(":");
      const whose =
        state.sites[slot.slice(0, cut)]?.slots[+slot.slice(cut + 1)] ??
        pieceAt(state, slot)?.by;
      return whose
        ? [
            r.task(
              "shift-target",
              r.env.id,
              r.with({ slot, owner: whose, count: 1, source: r.source(b) }),
            ),
          ]
        : undefined;
    },
  },
  placePiece: {
    label: "放置特殊影响力",
    group: "特殊影响力",
    layer: 1,
    say: "[who]放置 [count] 个「[piece]」",
    fields: { piece, count: times(1), who, at, source },
    run: (r, b) => {
      const data = r.with({
        count: blank(b.count) ? undefined : r.num(b.count),
        targets: r.list(b.at),
        source: r.source(b),
        piece: kindOf(r.env, b.piece),
      });
      return r.whom(b.who).map((id) => r.task("place", id, data));
    },
  },
  removePiece: {
    label: "移除特殊影响力",
    group: "特殊影响力",
    layer: 1,
    say: "移除一个[whose]的「[piece]」",
    fields: { piece, whose, at, source },
    run: (r, b) =>
      pickPiece(r, b, "移除", (slot) =>
        r.task("remove-at", r.env.id, { slot }),
      ),
  },
  movePiece: {
    label: "移动特殊影响力",
    group: "特殊影响力",
    layer: 1,
    say: "移动一个[whose]的「[piece]」",
    fields: { piece, whose, at, source },
    run: (r, b) => {
      const { api, state } = r.ctx;
      return pickPiece(r, b, "移动", (slot, by) =>
        api.destinations(state, by, slot).length
          ? r.task("shift-target", r.env.id, { slot, owner: by, count: 1 })
          : undefined,
      );
    },
  },
  turnPiece: {
    label: "把影响力换成特殊影响力",
    group: "特殊影响力",
    layer: 2,
    say: "把选中的影响力换成「[piece]」",
    fields: {
      slot: { type: "id", label: "哪一个", start: "slot" },
      piece: {
        ...piece,
        label: "换成哪一种（不选就换回普通的）",
        optional: true,
        start: undefined,
      },
    },
    run: (r, b) => {
      const { api, state } = r.ctx;
      const slot = String(r.val(b.slot));
      const cut = slot.lastIndexOf(":");
      const owner =
        state.sites[slot.slice(0, cut)]?.slots[+slot.slice(cut + 1)];
      const now = pieceAt(state, slot);
      if (!owner || now?.piece.neutral) return;
      const kind = blank(b.piece) ? undefined : kindOf(r.env, b.piece);
      if (now?.kind === kind) return;
      const next = kind ? pieceKind(kind) : undefined;
      if (next?.neutral)
        throw new PackError(`「${next.label}」不属于任何人，不能这样换`);
      if (kind && !piecesLeft(state, owner, kind)) return;
      // A piece of a supply of its own gives a player marker back, or takes one.
      const own = (v?: { marker?: boolean }) => !v || !!v.marker;
      if (own(next) && !own(now?.piece) && api.stock(state, owner) <= 0) return;
      const before = api.ownedSlotText(state, slot);
      if (kind) (state.pieces ??= {})[slot] = { kind, by: owner };
      else delete state.pieces![slot];
      api.log(state, r.env.id, `${before} 换成${next?.label ?? "普通影响力"}`);
      return "yield";
    },
  },
  security: {
    label: "岩蹄安保的影响力",
    group: "特殊影响力",
    layer: 2,
    say: "[what]",
    fields: {
      what: {
        type: "enum",
        label: "做什么",
        start: "place",
        options: [
          ["place", "放置安保影响力"],
          ["move", "移动安保影响力"],
          ["contract", "拿一份终身安保合约"],
        ],
      },
      count: times(1),
    },
    run: (r, b) => {
      if (!r.ctx.state.oripathy) return;
      const count = r.num(b.count, 1);
      return [
        b.what === "contract"
          ? r.task("o:security-contract", r.env.id)
          : r.task(
              b.what === "move" ? "o:security-shift" : "o:security-place",
              r.env.id,
              { count },
            ),
      ];
    },
  },
  lockRegion: {
    label: "锁定一个区块",
    group: "影响力",
    layer: 2,
    say: "锁定选中的区块，直到自己下次行动",
    fields: {
      region: { type: "id", label: "哪个区块", start: "me.city.region" },
    },
    run: (r, b) => {
      const { state, api } = r.ctx;
      const region = r.val(b.region);
      if (!state.oripathy || blank(region)) return;
      state.oripathy.lock = {
        owner: r.env.id,
        turn: state.oripathy.turn,
        region: String(region),
      };
      api.log(
        state,
        r.env.id,
        `锁定 ${region} 区块，谁都不能在里面放置影响力，下一次轮到自己行动时解除`,
      );
      return "yield";
    },
  },
  publicRoad: {
    label: "航道改公路",
    group: "影响力",
    layer: 1,
    say: "将一条航道改造为公路",
    fields: {
      road: { type: "id", label: "哪条航道", optional: true },
      noCompensation: flag("不给被移除的玩家补分"),
    },
    run: (r, b) => {
      if (blank(b.road)) return [r.task("public-road", r.env.id)];
      const road = String(r.val(b.road));
      return r.ctx.state.board.roads.some((v) => v.id === road)
        ? [
            r.task(
              "public-road-at",
              r.env.id,
              r.with({ road, noCompensation: b.noCompensation }),
            ),
          ]
        : undefined;
    },
  },

  upgrade: {
    label: "提升企业",
    group: "企业",
    layer: 1,
    say: "[who]选择一家企业，提升 [count] 级",
    fields: {
      count: { type: "num", label: "几级", optional: true, start: 1 },
      all: flag("所有玩家一起提升"),
      except: { ...company, label: "不能选哪家企业", optional: true },
      source,
      who,
    },
    run: (r, b) => {
      const data = r.with({
        count: blank(b.count) ? undefined : r.num(b.count),
        all: b.all,
        exclude: blank(b.except) ? undefined : String(r.val(b.except)),
        source: r.source(b),
      });
      return r.whom(b.who).map((id) => r.task("upgrade", id, data));
    },
  },
  upgradeAt: {
    label: "提升指定的企业",
    group: "企业",
    layer: 2,
    say: "把选中的企业提升 [count] 级",
    fields: {
      company: { ...company, start: "company" },
      count: { type: "num", label: "几级", optional: true, start: 1 },
      who,
    },
    run: (r, b) => {
      const key = String(r.val(b.company));
      return r
        .whom(b.who)
        .filter((id) => key in r.ctx.api.player(r.ctx.state, id).enterprise)
        .map((id) =>
          r.task("upgrade-at", id, { company: key, count: r.num(b.count, 1) }),
        );
    },
  },
  trigger: {
    label: "触发企业特效",
    group: "企业",
    layer: 1,
    say: "[who]触发一个已解锁的企业特效",
    fields: {
      company: { ...company, optional: true },
      source,
      who,
      borrow: { type: "who", label: "用谁的合作等级", optional: true },
    },
    run: (r, b) => [
      r.task(
        "trigger",
        r.who(b.who),
        r.with({
          company: blank(b.company) ? undefined : String(r.val(b.company)),
          borrowFrom: blank(b.borrow) ? undefined : r.who(b.borrow),
          source: r.source(b),
        }),
      ),
    ],
  },
  triggerAt: {
    label: "触发指定的那一级特效",
    group: "企业",
    layer: 2,
    say: "触发选中企业的 [level] 级特效",
    fields: {
      company: { ...company, start: "company" },
      level: { type: "num", label: "哪一级", start: "level" },
      who,
    },
    run: (r, b) => {
      const { api, state } = r.ctx;
      const key = String(r.val(b.company));
      const level = r.num(b.level, 1);
      return api.unlocked(key, level)
        ? api.enterpriseSteps(state, r.who(b.who), key, level)
        : undefined;
    },
  },
  award: {
    label: "拿一张授勋牌",
    group: "企业",
    layer: 2,
    say: "从剩下的授勋牌里选一张",
    fields: {},
    run: (r) =>
      r.ctx.state.oripathy
        ? [
            r.task(
              r.ctx.state.script ? "award-select" : "o:award-select",
              r.env.id,
            ),
          ]
        : undefined,
  },
  upgradeTrigger: {
    label: "提升并触发同一家企业",
    group: "企业",
    layer: 1,
    say: "选择一家企业，提升 1 级并触发",
    fields: { source },
    run: (r, b) => [
      r.task("upgrade-trigger", r.env.id, r.with({ source: r.source(b) })),
    ],
  },
  downgrade: {
    label: "降低企业等级",
    group: "企业",
    layer: 2,
    say: "把选中的企业降低 [count] 级",
    fields: { company, count: times(1), who },
    run: (r, b) => {
      const key = String(r.val(b.company));
      for (const id of r.whom(b.who)) {
        const p = r.ctx.api.player(r.ctx.state, id);
        if (!(key in p.enterprise)) continue;
        p.enterprise[key] = Math.max(0, p.enterprise[key] - r.num(b.count, 1));
        r.ctx.api.log(
          r.ctx.state,
          id,
          `${r.ctx.api.enterpriseName(key)} 合作等级降低至 ${p.enterprise[key]}`,
        );
      }
      return "yield";
    },
  },
  joinCompany: {
    label: "让一家企业加入本局",
    group: "企业",
    layer: 3,
    say: "选中的企业加入本局",
    fields: { company, who },
    run: (r, b) => {
      const { state, api } = r.ctx;
      const key = String(r.val(b.company));
      if (!api.companies.includes(key) || state.activeEnterprises.includes(key))
        return;
      state.activeEnterprises.push(key);
      state.enterpriseDeck = state.enterpriseDeck.filter((v) => v !== key);
      const ids = r.whom(b.who);
      for (const id of ids) api.player(state, id).enterprise[key] ??= 0;
      return key === "rhine"
        ? [r.task("switch-lab", ids[0], { initial: true })]
        : "yield";
    },
  },
  openCompany: {
    label: "让玩家可以和这家企业合作",
    group: "企业",
    layer: 3,
    say: "[who]可以和选中的企业合作",
    fields: { company, who },
    run: (r, b) => {
      const key = String(r.val(b.company));
      for (const id of r.whom(b.who))
        r.ctx.api.player(r.ctx.state, id).enterprise[key] ??= 0;
      return "yield";
    },
  },
  operative: {
    label: "干员特派",
    group: "企业",
    layer: 1,
    say: "进行一次干员特派",
    fields: { select: flag("从整副牌里挑") },
    run: (r, b) => [
      r.task("operative-draw", r.env.id, r.with({ select: b.select })),
    ],
  },

  build: {
    label: "建设设施",
    group: "城市",
    layer: 1,
    say: "建设一张设施",
    fields: {
      from: {
        type: "enum",
        label: "从哪里选",
        optional: true,
        options: [
          ["market", "供应区"],
          ["deck", "牌堆"],
          ["plans", "自己的图纸"],
        ],
      },
      only: {
        type: "id",
        label: "指定建哪张设施（不用在供应区里）",
        optional: true,
      },
      free: flag("免费"),
      basicDiscount: {
        type: "num",
        label: "少付几个基础资源",
        optional: true,
      },
      cashDiscount: { type: "num", label: "少付几金券", optional: true },
      maximumCashPrice: {
        type: "num",
        label: "金券价格不超过",
        optional: true,
      },
      colouredOnly: flag("只能建非彩色设施"),
      nonWild: flag("只能把非彩色设施建在空位上"),
      marketOnly: flag("只能建供应区里的，留在牌上的和图纸都不行"),
      note: { type: "text", label: "提示里写的说明", optional: true },
    },
    run: (r, b) => {
      const n = (v: unknown) => (blank(v) ? undefined : r.num(v));
      const only = blank(b.only) ? undefined : String(r.val(b.only));
      if (only !== undefined && !r.ctx.api.facility(only))
        throw new PackError(`没有「${only}」这张设施`);
      if (only && /^(extension-|core$)/.test(only))
        throw new PackError(
          "官方的核心指挥塔和延伸枢纽有自己的积木：「多建一座核心指挥塔」「建设延伸枢纽」",
        );
      const data = r.with({
        cards: only && [`${only}@0`],
        source: only
          ? "special"
          : b.from === "deck"
            ? "deck"
            : b.from === "plans"
              ? "blueprint"
              : undefined,
        free: b.free,
        colouredOnly: b.colouredOnly,
        nonWild: b.nonWild,
        marketOnly: b.marketOnly,
        basicDiscount: n(b.basicDiscount),
        cashDiscount: n(b.cashDiscount),
        maximumCashPrice: n(b.maximumCashPrice),
        note: r.text(b.note) || undefined,
      });
      return [r.task("build", r.env.id, data)];
    },
  },
  buildChoose: {
    label: "从几处一起选设施建设",
    group: "城市",
    layer: 2,
    say: "选择并建设一张设施",
    fields: {
      title: {
        type: "text",
        label: "问题文字（给玩家看）",
        start: "选择要建设的设施",
      },
      from: {
        type: "value",
        label: "从哪些地方选",
        start: "[{marketOnly: true}, {source: 'deck'}]",
        hint: "可写 source、cards、marketOnly、free、basicDiscount、cashDiscount",
      },
      secret: flag("只有自己看得到选项"),
      pay: { type: "res", label: "选好以后另付", optional: true },
      keep: flag("建好后这张角色牌留场，并记住建的是哪张"),
    },
    run: (r, b) => {
      const { api, state } = r.ctx;
      const cost = blank(b.pay) ? undefined : r.res(b.pay);
      if (cost && !api.canPay(r.ctx.player, cost)) return;
      const options = asList(r.val(b.from))
        .flatMap((v) =>
          api.buildOptions(state, r.env.id, {
            ...buildFrom(v),
            ...(b.keep ? { mortgage: r.role(undefined) } : {}),
          }),
        )
        .map((v) =>
          cost ? { ...v, steps: [api.pay(r.env.id, cost), ...v.steps] } : v,
        );
      if (!options.length) return;
      api.decide(
        state,
        r.env.id,
        r.text(b.title),
        options,
        "build",
        !!b.secret,
      );
      return "wait";
    },
  },
  shuffleDeck: {
    label: "洗混设施牌堆",
    group: "城市",
    layer: 1,
    say: "洗混设施牌堆",
    fields: {},
    run: (r) => [r.task("shuffle-facilities", r.env.id)],
  },
  refreshMarket: {
    label: "重抽供应区",
    group: "城市",
    layer: 1,
    say: "洗回并重抽设施供应",
    fields: {},
    run: (r) => [r.task("refresh-market", r.env.id)],
  },
  takeMarket: {
    label: "移走供应区的设施",
    group: "城市",
    layer: 1,
    say: "移走供应区的 [count] 张设施",
    fields: {
      count: times(1),
      bottom: flag("放到牌堆底"),
      different: flag("要不同的"),
      upTo: flag("可以少选"),
      keep: flag("放到这张留场牌上，以后建设时可以从牌上建；建完就离场"),
    },
    run: (r, b) => [
      r.task(
        "market-remove",
        r.env.id,
        r.with({
          count: r.num(b.count, 1),
          stash:
            b.keep && stay(r, r.role(undefined))[1] >= 0
              ? r.role(undefined)
              : undefined,
          bottom: b.bottom,
          different: b.different,
          upTo: b.upTo,
        }),
      ),
    ],
  },
  entry: {
    label: "结算一张设施的入场效果",
    group: "城市",
    layer: 2,
    say: "结算选中设施的入场效果",
    fields: {
      facility: { type: "id", label: "哪张设施" },
      cell: { type: "id", label: "在哪个城市格", optional: true },
      who: { ...who, label: "谁来结算" },
    },
    run: (r, b) =>
      r.ctx.api.entrySteps(
        r.ctx.state,
        r.who(b.who),
        String(r.val(b.facility)),
        blank(b.cell) ? "" : String(r.val(b.cell)),
      ),
  },
  demolish: {
    label: "拆掉城市里的设施",
    group: "城市",
    layer: 1,
    say: "拆掉自己城市的一张设施（叠建的只拆最上层）",
    fields: {
      cell: {
        type: "id",
        label: "哪个城市格（不填就由玩家选）",
        optional: true,
      },
      keepCore: flag("不能拆核心指挥塔"),
    },
    run: (r, b) => {
      const { api, state, player } = r.ctx;
      const gone = (cell: string) => r.ctx.step("demolish", { cell });
      if (!blank(b.cell)) return [gone(String(r.val(b.cell)))];
      const options = Object.entries(player.built)
        .filter(([, v]) => !b.keepCore || v.cardId !== "core")
        .map(([cell, v]) => {
          const card = api.facility(v.cardId);
          return api.option(
            cell,
            card.name,
            [gone(cell)],
            undefined,
            card.image,
          );
        });
      if (!options.length) return;
      api.decide(state, r.env.id, "选择要拆掉的设施", options, "demolish");
      return "wait";
    },
  },
  addCore: {
    label: "多建一座核心指挥塔",
    group: "城市",
    layer: 1,
    say: "在城市空格里多放一座核心指挥塔",
    fields: {},
    run: (r) =>
      r.ctx.state.oripathy ? [r.task("o:core", r.env.id)] : undefined,
  },
  extension: {
    label: "建设延伸枢纽",
    group: "城市",
    layer: 1,
    say: "可以建设一张延伸枢纽",
    fields: {},
    run: (r) => [r.task("extend", r.env.id)],
  },

  planMove: {
    label: "图纸和供应区交换或叠放",
    group: "图纸",
    layer: 1,
    say: "[mode]",
    fields: {
      mode: {
        type: "enum",
        label: "怎么放",
        start: "swap",
        options: [
          ["swap", "一张图纸与供应区的设施互换"],
          ["below", "一张图纸放到供应区的设施下方"],
          ["above", "一张图纸盖在供应区的设施上方"],
        ],
      },
      anyColour: flag("颜色可以不同"),
    },
    run: (r, b) => {
      const { api, state, player } = r.ctx;
      const plans = player.oripathy?.blueprint ?? [];
      const card = (v: string) => api.facility(v.split("@")[0]);
      const name = (v: string) => `${COLOURS[card(v).color]}色${card(v).name}`;
      const { mode } = b as { mode?: keyof typeof PLAN_TITLES };
      const way = mode && Object.hasOwn(PLAN_TITLES, mode) ? mode : "swap";
      const options = state.market
        .filter((v) => b.anyColour || card(v).color !== "wild")
        .flatMap((market) =>
          plans
            .filter((v) => b.anyColour || card(v).color === card(market).color)
            .map((blueprint) =>
              api.option(
                `${market}|${blueprint}`,
                way === "swap"
                  ? `${name(blueprint)} ↔ ${name(market)}`
                  : `${name(blueprint)} → ${way === "below" ? "放到" : "盖在"} ${name(market)} ${way === "below" ? "下方" : "上方"}`,
                [
                  r.task("o:blueprint-change", r.env.id, {
                    market,
                    blueprint,
                    swap: way === "swap",
                    below: way === "below",
                  }),
                ],
                undefined,
                card(blueprint).image,
              ),
            ),
        );
      if (!options.length) return;
      api.decide(
        state,
        r.env.id,
        `${(r.root as { name: string }).name}：${b.anyColour ? PLAN_TITLES[way].replace("同色", "") : PLAN_TITLES[way]}`,
        options,
        way === "swap" ? "o:blueprint-swap" : "o:blueprint-stack",
      );
      return "wait";
    },
  },
  planGain: {
    label: "获得图纸",
    group: "图纸",
    layer: 1,
    say: "[from]，作为自己的图纸",
    fields: {
      from: {
        type: "enum",
        label: "从哪里来",
        start: "market",
        options: [
          ["market", "从供应区拿设施"],
          ["deck", "翻牌堆顶的设施"],
          ["card", "从游戏盒拿指定的设施"],
        ],
      },
      card: { type: "id", label: "指定哪张设施", optional: true },
      count: { ...times(1), label: "几张" },
    },
    run: (r, b) => {
      const { api, state, player } = r.ctx;
      const own = player.oripathy?.blueprint;
      const count = Math.min(9, r.num(b.count, 1));
      if (!own || count <= 0) return;
      if (b.from === "deck") {
        const top = state.facilityDeck.splice(0, count);
        own.push(...top);
        if (top.length)
          api.log(
            state,
            r.env.id,
            `获得图纸 ${top.map((v) => api.facility(v.split("@")[0]).name).join("、")}`,
          );
        return "yield";
      }
      if (b.from === "card") {
        const id = String(r.val(b.card));
        if (!api.facility(id)) throw new PackError(`没有「${id}」这张设施`);
        own.push(...freshPlans(state, id, r.env.id, count));
        api.log(
          state,
          r.env.id,
          `获得 ${count} 张图纸 ${api.facility(id).name}`,
        );
        return "yield";
      }
      return [r.task("market-remove", r.env.id, { count, plans: true })];
    },
  },
  planDrop: {
    label: "弃掉图纸",
    group: "图纸",
    layer: 1,
    say: "弃掉一张图纸",
    fields: { bottom: flag("放到牌堆底") },
    run: (r, b) => {
      const { api, state, player } = r.ctx;
      const own = player.oripathy?.blueprint ?? [];
      if (!own.length) return;
      api.decide(
        state,
        r.env.id,
        b.bottom ? "选择放到牌堆底的图纸" : "选择弃掉的图纸",
        own.map((v) => {
          const card = api.facility(v.split("@")[0]);
          return api.option(
            v,
            `${COLOURS[card.color]}色${card.name}`,
            [r.ctx.step("plan-drop", { plan: v, bottom: !!b.bottom })],
            undefined,
            card.image,
          );
        }),
        "plan-drop",
      );
      return "wait";
    },
  },
  city: {
    label: "移动城市",
    group: "城市",
    layer: 1,
    say: "移动城市",
    fields: {
      free: flag("免费"),
      placeRoad: flag("经过的航道也放影响力"),
      requiredOwn: flag("只能去有自己影响力的地方"),
      pushAway: flag("对手的影响力不移除，改由自己移走"),
    },
    run: (r, b) => [
      r.task(
        "city",
        r.env.id,
        r.with({
          free: b.free,
          placeRoad: b.placeRoad,
          requiredOwn: b.requiredOwn,
          eunectes: b.pushAway,
        }),
      ),
    ],
  },
  leaveMap: {
    label: "城市离开地图",
    group: "城市",
    layer: 3,
    say: "城市离开地图",
    fields: {},
    run: (r) => {
      r.ctx.player.city = null;
      return "yield";
    },
  },
  dock: {
    label: "城市停到指定的资源点",
    group: "城市",
    layer: 3,
    say: "城市停靠到选中的资源点",
    fields: {
      to: { type: "id", label: "哪个资源点", start: "place" },
      asMove: flag("算作移动城市"),
      placeIfCleared: flag("那里有别人的影响力时，停好后多放一个自己的"),
    },
    run: (r, b) => {
      const to = String(r.val(b.to));
      return r.ctx.api.canDock(r.ctx.state, r.env.id, to)
        ? [
            r.task(
              "relocate",
              r.env.id,
              r.with({ to, dock: !b.asMove, gavial: b.placeIfCleared }),
            ),
          ]
        : undefined;
    },
  },
  explore: {
    label: "探索",
    group: "行动",
    layer: 1,
    say: "执行一次探索",
    fields: {},
    run: (r) => [r.task("explore", r.env.id)],
  },
  harvest: {
    label: "采集",
    group: "行动",
    layer: 1,
    say: "执行一次采集",
    fields: {
      free: flag("不付路费"),
      region: { type: "id", label: "只限哪个区块", optional: true },
    },
    run: (r, b) => [
      r.task(
        "harvest",
        r.env.id,
        r.with({
          free: b.free,
          region: blank(b.region) ? undefined : String(r.val(b.region)),
        }),
      ),
    ],
  },
  extraMain: {
    label: "额外的主要行动",
    group: "行动",
    layer: 1,
    say: "本轮额外执行 1 次主要行动",
    fields: { special: flag("可以是特殊行动") },
    run: (r, b) => [
      r.task("extra-main", r.env.id, b.special ? { special: true } : undefined),
    ],
  },
  actNow: {
    label: "马上执行一次主要行动",
    group: "行动",
    layer: 2,
    say: "立即执行一次主要行动",
    fields: { special: flag("可以是特殊行动") },
    run: (r, b) =>
      r.ctx.state.oripathy
        ? [
            r.task(
              "o:extra-action",
              r.env.id,
              b.special ? { special: true } : {},
            ),
          ]
        : [
            r.task(
              "extra-main",
              r.env.id,
              b.special ? { special: true } : undefined,
            ),
          ],
  },
  firstPlayer: {
    label: "成为起始玩家",
    group: "行动",
    layer: 1,
    say: "下回合成为起始玩家",
    fields: {},
    run: (r) => [r.task("override-first", r.env.id)],
  },
  dual: {
    label: "下回合可以双用角色牌",
    group: "行动",
    layer: 1,
    say: "下一回合盖放的角色牌可以使用策略和计谋",
    fields: { source: { ...source, optional: false, start: "双用" } },
    run: (r, b) => {
      r.ctx.player.fanDual = {
        round: r.ctx.state.round + 1,
        source: r.text(b.source),
      };
      return "yield";
    },
  },
  declare: {
    label: "宣告城市样式",
    group: "行动",
    layer: 2,
    say: "宣告选中的城市样式",
    fields: { pattern: { type: "id", label: "哪个样式" }, who },
    run: (r, b) => [
      r.task("pattern-declare", r.who(b.who), {
        pattern: String(r.val(b.pattern)),
      }),
    ],
  },
  declareFree: {
    label: "不用设施，直接宣告样式",
    group: "行动",
    layer: 3,
    say: "直接宣告选中的样式",
    fields: {
      pattern: { type: "id", label: "哪个样式" },
      cash: { type: "num", label: "不得分，改得几金券", optional: true },
      who,
    },
    run: (r, b) => {
      const id = r.who(b.who);
      const pattern = String(r.val(b.pattern));
      return r.ctx.api.stock(r.ctx.state, id) > 0 && r.ctx.api.pattern(pattern)
        ? [
            r.task(
              "pattern-declare-at",
              id,
              r.with({
                pattern,
                cells: [],
                extraCash: blank(b.cash) ? undefined : r.num(b.cash),
              }),
            ),
          ]
        : undefined;
    },
  },
  patternAction: {
    label: "发动一张样式的特殊行动",
    group: "行动",
    layer: 2,
    say: "发动选中样式的特殊行动",
    fields: { pattern: { type: "id", label: "哪个样式" } },
    run: (r, b) => {
      const { api, state, player } = r.ctx;
      const pattern = String(r.val(b.pattern));
      return api.pattern(pattern) && api.specialReady(player, pattern)
        ? [r.task("special", r.env.id, { pattern, borrowed: true })]
        : undefined;
    },
  },
  claim: {
    label: "增减样式上的标记",
    group: "行动",
    layer: 3,
    say: "在选中的样式上增减 1 个标记",
    fields: {
      pattern: { type: "id", label: "哪个样式" },
      add: {
        type: "enum",
        label: "增还是减",
        options: [
          ["add", "放 1 个"],
          ["remove", "拿走 1 个"],
        ],
        start: "add",
      },
      who,
    },
    run: (r, b) => {
      const { api, state } = r.ctx;
      const p = api.player(state, r.who(b.who));
      const key = String(r.val(b.pattern));
      const own = p.claims.filter((v) => v.patternId === key);
      if (b.add === "remove") {
        const i = p.claims.map((v) => v.patternId).lastIndexOf(key);
        if (i >= 0) p.claims.splice(i, 1);
      } else if (api.stock(state, p.id) > 0 && api.pattern(key))
        p.claims.push({
          patternId: key,
          cells: [],
          cooldown: own.some((v) => v.cooldown) ? 1 : 0,
          uses: api.pattern(key).level === 2 ? (own.length ? 0 : 2) : -1,
        });
      return "yield";
    },
  },

  stay: {
    label: "这张角色牌留场",
    group: "角色牌",
    layer: 1,
    say: "持续",
    fields: {
      marks: { type: "num", label: "至多放几个标记", optional: true, start: 0 },
      fixed: flag("必须放满"),
      source,
    },
    run: (r, b) => {
      const role = r.role(undefined);
      return [
        r.task(
          "persistent",
          r.env.id,
          r.with({
            role,
            markers: r.num(b.marks),
            fixed: b.fixed,
            discardAtZero:
              r.num(b.marks) > 0 &&
              !b.fixed &&
              r.ctx.api.discardWhenEmpty(role),
            source: r.source(b),
          }),
        ),
      ];
    },
  },
  marks: {
    label: "增减留场牌上的标记",
    group: "角色牌",
    layer: 1,
    say: "这张牌上的标记 [add]",
    fields: {
      add: { type: "num", label: "加几个（减少写负数）", start: 1 },
      role: { type: "id", label: "哪张留场牌", optional: true },
    },
    run: (r, b) => {
      const { api, state, player } = r.ctx;
      const role = r.role(b.role);
      const [list, i] = stay(r, role);
      if (i < 0) return;
      const add = r.num(b.add);
      const cap = api.markerCap(role) || (role === r.env.self ? Infinity : 0);
      const card = list[i];
      card.markers = Math.max(
        0,
        card.markers +
          Math.min(
            add,
            Math.max(0, api.stock(state, r.env.id)),
            Math.max(0, cap - card.markers),
          ),
      );
      if (add < 0 && !card.markers && api.discardWhenEmpty(role)) {
        list.splice(i, 1);
        player.discard.push(role);
      }
      return "yield";
    },
  },
  guestMark: {
    label: "对手的标记放到这张留场牌上，或者还回去",
    group: "角色牌",
    layer: 2,
    say: "[who]的标记：[add]",
    fields: {
      who: { type: "who", label: "谁的标记", start: "x" },
      add: {
        type: "enum",
        label: "放还是还",
        start: "add",
        options: [
          ["add", "放 1 个上去"],
          ["remove", "还回去 1 个"],
        ],
      },
    },
    run: (r, b) => {
      const { api, state } = r.ctx;
      const [list, i] = stay(r, r.role(undefined));
      if (i < 0) return;
      const id = r.who(b.who);
      const owners = [...(list[i].owners ?? [])];
      if (b.add === "remove") {
        if (!drop(owners, id)) return;
      } else if (api.stock(state, id) > 0) owners.push(id);
      else return;
      list[i].owners = owners;
      return "yield";
    },
  },
  oncePerRound: {
    label: "记下这张留场牌本回合用过了",
    group: "角色牌",
    layer: 2,
    say: "每回合一次",
    fields: {},
    run: (r) => {
      const [list, i] = stay(r, r.role(undefined));
      if (i >= 0) list[i].usedRound = r.ctx.state.round;
    },
  },
  endStay: {
    label: "结束留场",
    group: "角色牌",
    layer: 1,
    say: "这张牌结束留场，进入弃牌区",
    fields: {
      role: { type: "id", label: "哪张留场牌", optional: true },
      to: {
        type: "enum",
        label: "放到哪里",
        optional: true,
        options: [
          ["discard", "弃牌区"],
          ["hand", "手牌"],
        ],
      },
    },
    run: (r, b) => {
      const role = r.role(b.role);
      const [list, i] = stay(r, role);
      if (i < 0) return;
      list.splice(i, 1);
      r.ctx.player[b.to === "hand" ? "hand" : "discard"].push(role);
      return "yield";
    },
  },
  retire: {
    label: "角色牌移出游戏（一次性）",
    group: "角色牌",
    layer: 1,
    say: "此牌用后放回游戏盒",
    fields: { role: { type: "id", label: "哪张角色牌", optional: true } },
    run: (r, b) => {
      const role = r.role(b.role);
      const [list, i] = stay(r, role);
      if (i >= 0) list.splice(i, 1);
      drop(r.ctx.player.hand, role);
      return [
        r.task(
          "retire-role",
          r.env.id,
          i >= 0 || role !== r.env.self ? { role, lastingEnd: true } : { role },
        ),
      ];
    },
  },
  boxRole: {
    label: "把角色牌从所有人那里收走",
    group: "角色牌",
    layer: 3,
    say: "选中的角色牌放回游戏盒，不管它在谁那里",
    fields: { role: { type: "id", label: "哪张角色牌", start: "role" } },
    run: (r, b) => {
      const role = String(r.val(b.role));
      for (const p of r.ctx.state.players) {
        while (drop(p.hand, role) || drop(p.discard, role));
        if (p.selected === role) p.selected = null;
        if (p.coveredFlows)
          p.coveredFlows = p.coveredFlows.filter((v) => v !== role);
        p.persistent = p.persistent.filter((v) => v.roleId !== role);
      }
      if (!r.ctx.player.removed.includes(role)) r.ctx.player.removed.push(role);
      return "yield";
    },
  },
  moveRole: {
    label: "移动角色牌",
    group: "角色牌",
    layer: 2,
    say: "把选中的角色牌放到[to]",
    fields: {
      role: { type: "id", label: "哪张角色牌", start: "role" },
      to: {
        type: "enum",
        label: "放到哪里",
        start: "hand",
        options: [
          ["hand", "手牌"],
          ["discard", "弃牌区"],
          ["covered", "额外盖放"],
          ["selected", "盖放，换下现在盖放的那张"],
          ["field", "留场，不发动技能"],
          ["none", "拿在一边"],
        ],
      },
      from: {
        type: "enum",
        label: "从哪里拿",
        optional: true,
        options: [
          ["hand", "手牌"],
          ["discard", "弃牌区"],
          ["covered", "额外盖放的牌"],
          ["field", "留场"],
          ["selected", "本回合盖放或正在用的"],
          ["none", "本来就在一边"],
        ],
      },
      who: { ...who, label: "从谁那里拿" },
      toWho: { ...who, label: "给谁" },
      single: flag("盖放后只能用一个技能"),
      label: { type: "text", label: "留场的来源", optional: true },
      short: { type: "text", label: "来源简称", optional: true },
    },
    run: (r, b) => {
      const { api, state } = r.ctx;
      const role = String(r.val(b.role));
      const giver = api.player(state, r.who(b.who));
      const taker = blank(b.toWho) ? giver : api.player(state, r.who(b.toWho));
      const zones = {
        hand: () => drop(giver.hand, role),
        discard: () => drop(giver.discard, role),
        covered: () => {
          if (!giver.coveredFlows?.includes(role)) return false;
          giver.coveredFlows = giver.coveredFlows.filter((v) => v !== role);
          return true;
        },
        field: () => {
          const i = giver.persistent.findIndex((v) => v.roleId === role);
          if (i >= 0) giver.persistent.splice(i, 1);
          return i >= 0;
        },
        selected: () => {
          if (giver.selected !== role) return false;
          giver.selected = null;
          return true;
        },
      };
      const from = blank(b.from)
        ? (["hand", "discard", "covered", "field"] as const)
        : b.from === "none"
          ? []
          : [b.from as keyof typeof zones];
      if (from.length && !from.some((zone) => zones[zone]())) return;
      if (b.to === "hand") taker.hand.push(role);
      if (b.to === "discard") taker.discard.push(role);
      if (b.to === "covered") {
        (taker.coveredFlows ??= []).push(role);
        if (b.single) (taker.singleCovered ??= []).push(role);
      }
      if (b.to === "selected") {
        if (taker.selected) taker.discard.push(taker.selected);
        taker.selected = role;
        taker.revealed = false;
      }
      if (b.to === "field")
        taker.persistent.push({
          roleId: role,
          markers: 0,
          stash: [],
          ...(blank(b.label)
            ? {}
            : { sourceLabel: r.text(b.label), sourceShort: r.text(b.short) }),
        });
      return "yield";
    },
  },
  coverRole: {
    label: "盖放一张角色牌",
    group: "角色牌",
    layer: 1,
    say: "[who]给[to]盖放 1 张[from]",
    fields: {
      who: { ...who, label: "谁来盖" },
      from: {
        type: "enum",
        label: "盖哪里的牌",
        start: "attached",
        options: [
          ["attached", "我的专属角色牌"],
          ["hand", "自己的手牌"],
          ["discard", "自己弃牌区的牌"],
          ["both", "自己的手牌或弃牌"],
        ],
      },
      to: {
        type: "enum",
        label: "盖给谁",
        start: "rival",
        options: [
          ["rival", "一名对手"],
          ["self", "自己"],
          ["any", "任意一名玩家"],
          ["actor", "那位玩家"],
        ],
      },
      cost: { type: "res", label: "先支付", optional: true },
      only: {
        type: "cond",
        label: "只限这样的牌",
        optional: true,
        hint: "用「正在看的那张角色牌」来说条件。",
      },
      taker: {
        type: "cond",
        label: "只能给这样的玩家",
        optional: true,
        hint: "用「被选的那位玩家」来说条件。",
      },
      single: flag("只能用其中一个技能"),
      must: flag("一定要盖，不能不盖"),
    },
    run: (r, b) => {
      const id = r.who(b.who);
      const { api, state } = r.ctx;
      const cost = blank(b.cost) ? {} : r.res(b.cost);
      if (!canGive(api, api.player(state, id), cost)) return;
      const from = String(b.from ?? "attached");
      const roles = cardsIn(r, id, from).filter(
        ({ role }) => blank(b.only) || r.val(b.only, { ...r.vars, role }),
      );
      const to = String(b.to ?? "rival");
      const takers = (
        to === "self"
          ? [id]
          : to === "actor"
            ? [String(r.vars.actor ?? id)]
            : state.players
                .map((p) => p.id)
                .filter((v) => to === "any" || v !== id)
      ).filter(
        (v) => blank(b.taker) || r.val(b.taker, { ...r.vars, taker: v }),
      );
      if (!roles.length || !takers.length) return;
      return [
        r.ctx.step("cover-role", {
          id,
          takers,
          roles,
          cost,
          ...(b.single ? { single: true } : {}),
          ...(b.must ? { must: true } : {}),
        }),
      ];
    },
  },
  letRole: {
    label: "使用一张角色牌的技能",
    group: "角色牌",
    layer: 1,
    say: "[who]使用[from]的[side]",
    fields: {
      who: { ...who, label: "谁来用" },
      from: {
        type: "enum",
        label: "用哪里的牌",
        start: "selected",
        options: [
          ["selected", "本回合盖放的那张牌"],
          ["covered", "一张额外盖放的牌"],
          ["hand", "一张手牌"],
          ["discard", "弃牌区的一张牌"],
          ["field", "一张留场的牌"],
          ["both", "一张手牌或弃牌"],
          ["all", "一张手牌、弃牌或留场的牌"],
          ["attached", "我的一张专属角色牌"],
        ],
      },
      side: {
        type: "enum",
        label: "用哪个技能",
        start: "one",
        options: [
          ["one", "策略或计谋"],
          ["strategy", "策略"],
          ["tactic", "计谋"],
          ["both", "策略和计谋"],
        ],
      },
      cost: { type: "res", label: "先支付", optional: true },
      toOwner: flag("支付的东西归我（不勾就是付给银行）"),
      only: {
        type: "cond",
        label: "只限这样的牌",
        optional: true,
        hint: "用「正在看的那张角色牌」来说条件，例如「是不是初始角色」。",
      },
      after: {
        type: "enum",
        label: "用完以后",
        optional: true,
        start: "discard",
        options: [
          ["discard", "放进弃牌区"],
          ["stay", "留在原处"],
        ],
      },
      must: flag("一定要用，不能不用"),
    },
    run: (r, b) => {
      const id = r.who(b.who);
      const { api, state } = r.ctx;
      const cost = blank(b.cost) ? {} : r.res(b.cost);
      if (!canGive(api, api.player(state, id), cost)) return;
      const both = b.side === "both";
      const sides = (["strategy", "tactic"] as const).filter(
        (v) => blank(b.side) || b.side === "one" || both || b.side === v,
      );
      const may = (role: string, side: string) =>
        r.val("canPlay(role, side, user)", { role, side, user: id }) &&
        !(
          side === "tactic" &&
          r.val("role in user.bannedTactics", { role, user: id })
        );
      const uses = cardsIn(r, id, String(b.from ?? "selected"))
        .filter(
          ({ role }) => blank(b.only) || r.val(b.only, { ...r.vars, role }),
        )
        .flatMap((card) => {
          const open = sides.filter((v) => may(card.role, v));
          return both
            ? open.length
              ? [{ ...card, sides: open }]
              : []
            : open.map((v) => ({ ...card, sides: [v] }));
        });
      if (!uses.length) return;
      return [
        r.ctx.step("let-role", {
          id,
          uses,
          cost,
          ...(b.toOwner && id !== r.env.id ? { owner: r.env.id } : {}),
          ...(b.after === "stay" ? { stay: true } : {}),
          ...(b.must ? { must: true } : {}),
        }),
      ];
    },
  },
  useRole: {
    label: "使用另一张角色牌的一面",
    group: "角色牌",
    layer: 2,
    say: "使用选中角色牌的策略或计谋",
    fields: {
      role: { type: "id", label: "哪张角色牌", start: "role" },
      side: {
        type: "id",
        label: "哪一面",
        start: "'strategy'",
        hint: "'strategy' 是策略，'tactic' 是计谋",
      },
      who,
      finish: flag("用完放进弃牌区"),
    },
    run: (r, b) => {
      const id = r.who(b.who);
      const role = String(r.val(b.role));
      const side = r.val(b.side) === "tactic" ? "tactic" : "strategy";
      if (!r.ctx.api.roleCard(role)) return;
      return [
        r.task("fan-use-role", id, { role, side }),
        ...(b.finish ? [r.task("finish-extra-role", id, { role })] : []),
      ];
    },
  },
  roleEffect: {
    label: "只执行另一张角色牌的效果",
    group: "角色牌",
    layer: 2,
    say: "执行选中角色牌的策略或计谋",
    fields: {
      role: { type: "id", label: "哪张角色牌", start: "role" },
      side: { type: "id", label: "哪一面", start: "'strategy'" },
      who,
    },
    run: (r, b) => {
      const role = String(r.val(b.role));
      const side = r.val(b.side) === "tactic" ? "tactic" : "strategy";
      return r.ctx.api.roleCard(role)
        ? r.ctx.api.roleSteps(r.ctx.state, r.who(b.who), role, side)
        : undefined;
    },
  },

  if: {
    label: "如果…否则…",
    group: "流程",
    layer: 2,
    say: "如果[if]",
    fields: {
      if: { type: "cond", label: "条件", start: "me.cash >= 3" },
      every: {
        type: "num",
        label: "每累计满足几次才做",
        optional: true,
        hint: "写 2 就是满足到第 2 次才做，然后从头数。整局接着数，不随回合清零。",
      },
      then: { type: "blocks", label: "满足时", start: [] },
      else: { type: "blocks", label: "不满足时", optional: true },
    },
  },
  choose: {
    label: "让玩家选择",
    group: "流程",
    layer: 1,
    say: "选择：",
    fields: {
      title: {
        type: "text",
        label: "问题文字（给玩家看）",
        start: "选择一项",
        hint: "只是问的时候显示的一句话，写什么都不影响效果。选了以后做什么，看每个选项里的积木。",
      },
      options: {
        type: "choices",
        label: "选项",
        start: [
          { label: "执行", then: [] },
          { label: "跳过", idle: true, then: [] },
        ],
      },
      who: { ...who, label: "谁来选" },
      secret: flag("只有选的人看得到"),
      none: { type: "blocks", label: "没有可选的时候", optional: true },
      kind: { type: "name", label: "界面样式", optional: true },
    },
  },
  together: {
    label: "大家同时选择",
    group: "流程",
    layer: 2,
    say: "同时选择：",
    fields: {
      title: {
        type: "text",
        label: "问题文字（给玩家看）",
        start: "同时选一项",
      },
      options: {
        type: "answers",
        label: "选项",
        start: [{ label: "同意" }, { label: "反对" }],
      },
      who: { type: "list", label: "哪些人选", optional: true },
      as: { type: "name", label: "大家的回答记作", start: "answers" },
      quiet: flag("不公布谁选了什么"),
    },
  },
  auction: {
    label: "拍卖",
    group: "流程",
    layer: 2,
    say: "拍卖：",
    fields: {
      title: { type: "text", label: "拍什么", start: "拍卖" },
      style: {
        type: "enum",
        label: "怎么拍",
        start: "sealed",
        options: [
          ["sealed", "暗拍：同时出价，一起亮出"],
          ["open", "明拍：轮流加价，放弃就退出"],
        ],
      },
      coin: { type: "coin", label: "用什么出价", start: "cash" },
      min: { type: "num", label: "最低出几个", optional: true, start: 1 },
      step: { type: "num", label: "每次至少加几个", optional: true, start: 1 },
      who: { type: "list", label: "哪些人参加", optional: true },
      pays: {
        type: "enum",
        label: "谁付出价",
        optional: true,
        options: [
          ["winner", "只有赢的人"],
          ["all", "每个人都付自己出的价"],
          ["none", "都不付"],
        ],
      },
      winner: { type: "name", label: "赢的人记作", start: "winner" },
      price: { type: "name", label: "价钱记作", start: "price" },
      won: { type: "blocks", label: "有人拍下时", start: [] },
      none: { type: "blocks", label: "没人出价时", optional: true },
    },
  },
  repeat: {
    label: "重复几次",
    group: "流程",
    layer: 2,
    say: "重复 [times] 次",
    fields: {
      times: { type: "num", label: "几次", start: 2 },
      body: { type: "blocks", label: "每次做什么", start: [] },
      as: { type: "name", label: "第几次记作", optional: true },
    },
  },
  each: {
    label: "对每一个都做一遍",
    group: "流程",
    layer: 2,
    say: "对[in]依次执行",
    fields: {
      in: { type: "list", label: "哪一组", start: "others" },
      as: { type: "name", label: "每一个记作", start: "x" },
      body: { type: "blocks", label: "做什么", start: [] },
    },
  },
  letDo: {
    label: "让别人来做",
    group: "流程",
    layer: 1,
    say: "由[who]来做",
    fields: {
      who: {
        type: "who",
        label: "谁来做",
        start: "others",
        hint: "里面不写「谁」的，都是这名玩家自己做；这张牌的主人叫「我（本角色）」，写作 host。有好几名就按座位轮流做，各做一遍。",
      },
      body: { type: "blocks", label: "做什么", start: [] },
    },
  },
  while: {
    label: "只要满足就一直做",
    group: "流程",
    layer: 2,
    say: "只要[while]就重复",
    fields: {
      while: { type: "cond", label: "条件", start: "me.cash >= 3" },
      body: { type: "blocks", label: "做什么", start: [] },
    },
  },
  break: {
    label: "跳出重复",
    group: "流程",
    layer: 2,
    say: "不再重复",
    fields: {},
    run: () => "break",
  },
  stop: {
    label: "效果到此为止",
    group: "流程",
    layer: 2,
    say: "效果到此为止",
    fields: {},
    run: () => "stop",
  },
  invoke: {
    label: "调用逻辑组件",
    group: "流程",
    layer: 2,
    say: "调用「[name]」[args] [as]",
    fields: {
      name: { type: "name", label: "哪个组件" },
      args: { type: "value", label: "传参对象", optional: true, hint: "例如 {基础: 3, 目标: commandTarget}，未填项使用组件默认值。" },
      as: { type: "name", label: "结果记作", optional: true, hint: "留空则忽略返回值。" },
    },
  },
  call: {
    label: "执行写好的一段",
    group: "流程",
    layer: 2,
    say: "执行「[name]」",
    fields: {
      name: { type: "name", label: "哪一段" },
      argument: {
        type: "num",
        label: "传入整数",
        optional: true,
        hint: "在段落里用 param 读取。",
      },
    },
  },
  signal: {
    label: "发出自定义事件",
    group: "流程",
    layer: 3,
    say: "发出事件「[name]」",
    fields: {
      name: { type: "name", label: "事件名" },
      argument: {
        type: "num",
        label: "传入整数",
        optional: true,
        hint: "接收段落通过 param 读取，省略时为 0。",
      },
      payload: {
        type: "value",
        label: "事件参数对象",
        optional: true,
        hint: "例如 {货物: 2, 目的地: commandSite}。接收时用 at(eventData, '货物') 读取。",
      },
    },
    run: (r, b) => {
      const param = blank(b.argument) ? 0 : r.val(b.argument);
      if (!Number.isSafeInteger(param)) throw new PackError("事件参数需要整数");
      return signalSteps(
        r.ctx.state,
        r.env.module,
        r.ctx.id,
        String(b.name),
        blank(b.payload) ? undefined : r.val(b.payload),
        param,
      );
    },
  },
  set: {
    label: "记一个数或一组东西",
    group: "流程",
    layer: 2,
    say: "",
    fields: {
      name: { type: "name", label: "记作", start: "n" },
      to: { type: "value", label: "是什么", start: "1" },
    },
    run: (r, b) => {
      const kept = r.val(b.to);
      if (typeof kept === "function") throw new PackError("不能记下一段算法");
      r.vars[String(b.name)] = kept;
    },
  },
  dice: {
    label: "掷骰子",
    group: "流程",
    layer: 1,
    say: "掷一次骰子",
    fields: {
      sides: { type: "num", label: "几面", start: 6 },
      as: { type: "name", label: "点数记作", start: "die" },
      log: { type: "text", label: "对局记录里写", start: "掷出 {die}" },
    },
    run: (r, b) => {
      const { api, state } = r.ctx;
      const sides = Math.min(100, Math.max(1, r.num(b.sides, 6)));
      r.vars[String(b.as)] = 1 + Math.floor(api.random(state) * sides);
      if (!blank(b.log)) api.log(state, r.env.id, r.text(b.log));
      return "yield";
    },
  },
  later: {
    label: "收尾时再做",
    group: "流程",
    layer: 1,
    say: "收尾：",
    fields: {
      body: { type: "blocks", label: "做什么", start: [] },
      text: { type: "text", label: "收尾时显示的说明", optional: true },
    },
    run: (r, b) => {
      const id = r.env.id;
      const list = b.body as Block[] | undefined;
      const only = list?.length === 1 ? list[0] : undefined;
      const def = only && BLOCKS[only.do];
      let direct: Outcome = undefined;
      // One plain action is queued as itself, so the cleanup list can name it.
      if (only && blank(only.when) && def?.run && blank(b.text))
        if (DIRECT.has(only.do)) direct = def.run(r, only);
      const step =
        Array.isArray(direct) && direct.length === 1
          ? direct[0]
          : {
              ...r.resume([r.inside("body")]),
              ...(blank(b.text)
                ? {}
                : {
                    data: {
                      ...r.resume([r.inside("body")]).data,
                      cleanupText: r.text(b.text),
                    },
                  }),
            };
      return [r.task("schedule", id, { at: "cleanup", step })];
    },
  },
  log: {
    label: "写进对局记录",
    group: "流程",
    layer: 2,
    say: "",
    fields: {
      text: { type: "text", label: "写什么", start: "" },
      who,
      only: { type: "list", label: "只有谁看得到", optional: true },
    },
    run: (r, b) => {
      r.ctx.api.log(r.ctx.state, r.who(b.who), r.text(b.text), r.list(b.only));
    },
  },
  sound: {
    label: "播放音效",
    group: "流程",
    layer: 1,
    say: "",
    fields: {
      name: { type: "sound", label: "哪个音效", start: "" },
      text: { type: "text", label: "对局记录里写", optional: true },
      who,
    },
    run: (r, b) => {
      const { api, state } = r.ctx;
      const name = String(b.name);
      api.log(
        state,
        r.who(b.who),
        blank(b.text) ? `♪ ${name}` : r.text(b.text),
      );
      const hash = /^mod-([0-9a-z]+)-/.exec(r.env.module)?.[1];
      const entry = state.log.at(-1);
      if (hash && entry) entry.sound = `${hash}/${name}`;
    },
  },
  cause: {
    label: "换一个效果来源的叫法",
    group: "流程",
    layer: 3,
    say: "",
    fields: { text: { type: "text", label: "来源", start: "" } },
    run: (r, b) => {
      r.ctx.state.cause = { actor: r.env.id, text: r.text(b.text) };
    },
  },
  variable: {
    label: "改变变量",
    group: "记录",
    layer: 2,
    say: "[who]的变量「[name]」[op] [key] [to]",
    fields: {
      name: { type: "name", label: "哪个变量" },
      op: {
        type: "enum",
        label: "操作",
        options: [
          ["set", "设为"],
          ["add", "增加"],
          ["sub", "减少"],
          ["append", "追加一项"],
          ["put", "写入指定项"],
          ["remove", "删除指定项"],
          ["reset", "恢复初值"],
        ],
        start: "set",
      },
      key: {
        type: "value",
        label: "下标或键名",
        optional: true,
        hint: "列表从 0 数，字典和对象的键名加引号，如 '耐久'。",
      },
      to: {
        type: "value",
        label: "值或式子",
        optional: true,
        hint: "开关用 true 或 false，文本加引号。old 是修改前的值。",
      },
      who,
    },
    run: (r, b) => {
      const name = String(b.name),
        z = r.env.zones[name],
        v = z?.variable;
      if (!v) throw new PackError("没有找到变量「" + name + "」");
      const ids =
        v.scope === "table" ? [r.ctx.id] : [...new Set(r.whom(b.who))];
      const updates = ids.map((id) => {
        const p = r.ctx.api.player(r.ctx.state, id);
        const old = zoneValue(r.env, p, name);
        const scope = { ...r.vars, old };
        const key =
          b.op === "put" || b.op === "remove" ? r.val(b.key, scope) : undefined;
        const input =
          b.op === "reset"
            ? z.start
            : b.op === "remove"
              ? undefined
              : r.val(b.to, scope);
        const value = changeVariable(v, b.op, old, input, key);
        const error = valueError(v, value, r.ctx.state, r.env.module);
        if (error) throw new PackError("「" + name + "」" + error);
        return { p: holder(r.ctx.state, p, v), old, value };
      });
      for (const { p, value } of updates)
        ((p.fanState ??= {})[
          variableHome(r.ctx.state, r.env.module, name, v)
        ] ??= {})[name] = storedValue(r.ctx.state, v, value);
      if (tracing())
        describeChange(
          (z.label || name) +
            " · " +
            (z.see === "self"
              ? "私密变量"
              : updates
                  .map(
                    ({ p, old, value }) =>
                      (v.scope === "table" ? "全桌" : p.name) +
                      " " +
                      variableText(old) +
                      " → " +
                      variableText(value),
                  )
                  .join("，") || "没有目标"),
        );
      return "yield";
    },
  },
  note: {
    label: "改自己定的记录",
    group: "记录",
    layer: 3,
    say: "「[name]」变为 [to]",
    fields: {
      name: { type: "name", label: "哪个记录" },
      to: { type: "value", label: "改成", start: "note('名字') + 1" },
      who,
    },
    run: (r, b) => {
      const name = String(b.name);
      if (r.env.zones[name]?.variable)
        throw new PackError("请用「改变变量」修改变量");
      for (const id of r.whom(b.who)) {
        const p = r.ctx.api.player(r.ctx.state, id);
        const old = zoneValue(r.env, p, name);
        const kept = r.val(b.to, { ...r.vars, old });
        if (JSON.stringify(kept ?? null).length > 4000)
          throw new PackError("记录里放的东西太多");
        ((p.fanState ??= {})[r.env.module] ??= {})[name] = kept ?? null;
      }
      return "yield";
    },
  },
  flag: {
    label: "改玩家或本轮的状态",
    group: "记录",
    layer: 3,
    say: "[set]",
    fields: {
      set: {
        type: "enum",
        label: "哪个状态",
        start: "roleUsed",
        options: [
          ["roleUsed", "算作本轮用过角色"],
          ["revealed", "公开盖放的角色牌"],
          ["roleBlocked", "本轮不能再用角色"],
          ["turnBlocked", "盖放的角色这一轮不能用"],
          ["dualNow", "本轮用角色时可以连用策略和计谋"],
          ["lab", "切换莱茵生命科室"],
        ],
      },
      who,
    },
    run: (r, b) => {
      const p = r.ctx.api.player(r.ctx.state, r.who(b.who));
      if (b.set === "roleUsed") p.roleUsedThisTurn = true;
      if (b.set === "revealed") p.revealed = true;
      if (b.set === "roleBlocked") r.ctx.state.roleBlocked = true;
      if (b.set === "turnBlocked")
        if (p.oripathy) p.oripathy.turnBlocked = true;
        else r.ctx.state.roleBlocked = true;
      if (b.set === "dualNow") r.ctx.state.roleDualThisTurn = true;
      if (b.set === "lab" && r.ctx.state.activeEnterprises.includes("rhine"))
        return [r.task("switch-lab", p.id)];
      return "yield";
    },
  },
  asQuick: {
    label: "算作一次快速行动",
    group: "行动",
    layer: 3,
    say: "[who]算作执行了一次快速行动",
    fields: { who },
    run: (r, b) => [
      r.task("fan-role-event", r.who(b.who), { event: { kind: "quick-used" } }),
    ],
  },
  expertMarks: {
    label: "增减企业家牌上的标记",
    group: "记录",
    layer: 3,
    say: "企业家牌上的标记 [add]",
    fields: {
      add: { type: "num", label: "加几个（减少写负数）", start: 1 },
      retire: flag("用掉的玩家标记放回盒子，不再还给玩家"),
    },
    run: (r, b) => {
      const add = r.num(b.add);
      if (!r.ctx.state.oripathy || !add) return;
      if (add < 0 && (r.ctx.player.oripathy?.markers ?? 0) < -add)
        return "stop";
      return [
        add > 0
          ? r.task("o:markers-gain", r.env.id, { count: add })
          : r.task(
              "o:markers-spend",
              r.env.id,
              r.with({ count: -add, retire: b.retire }),
            ),
      ];
    },
  },
  dilemmaUsed: {
    label: "标记抉择行动本回合用过了",
    group: "记录",
    layer: 3,
    say: "",
    fields: { round: { type: "num", label: "第几回合的抉择", start: 1 } },
    run: (r, b) => {
      const d = r.ctx.player.oripathy?.dilemmas.find(
        (v) => v.round === r.num(b.round),
      );
      if (!d || !d.marker || d.used) return "stop";
      d.used = true;
    },
  },
  mapMark: {
    label: "在资源点上放这张牌的指示物",
    group: "记录",
    layer: 2,
    say: "指示物放到选中的资源点",
    fields: {
      place: {
        type: "id",
        label: "哪个资源点（不填就收走）",
        optional: true,
      },
    },
    run: (r, b) => {
      const { state } = r.ctx;
      const role = r.role(undefined);
      const rest = (state.placeMarks ?? []).filter(
        (v) => v.role !== role || v.owner !== r.env.id,
      );
      const place = blank(b.place) ? "" : String(r.val(b.place));
      if (place && !state.board.nodes.some((v) => v.id === place)) return;
      state.placeMarks = place
        ? [...rest, { place, owner: r.env.id, role }]
        : rest;
      return "yield";
    },
  },
  warnRegion: {
    label: "在地图上标出区块",
    group: "记录",
    layer: 3,
    say: "",
    fields: {
      region: { type: "id", label: "哪个区块", optional: true },
    },
    run: (r, b) => {
      const { state } = r.ctx;
      const role = r.role(undefined);
      if (blank(b.region))
        state.regionWarnings = state.regionWarnings?.filter(
          (v) => v.role !== role || v.owner !== r.env.id,
        );
      else
        (state.regionWarnings ??= []).push({
          region: String(r.val(b.region)),
          owner: r.env.id,
          role,
        });
      return "yield";
    },
  },
};
const COLOURS: Record<string, string> = {
  red: "红",
  yellow: "黄",
  blue: "蓝",
  wild: "彩",
};
/** The table shows its own window for a question that ends like this. */
export const PLAN_TITLES = {
  swap: "建设图纸与同色供应设施互换",
  below: "把建设图纸叠放到同色供应设施下方",
  above: "把建设图纸盖在同色供应设施上方",
} as const;
/** Copies from the box, under names no other card on the table has. */
function freshPlans(
  s: FanContext["state"],
  card: string,
  id: string,
  count: number,
) {
  const used = new Set([
    ...s.market,
    ...s.facilityDeck,
    ...Object.values(s.oripathy?.marketUnder ?? {}).flat(),
    ...s.players.flatMap((p) => [
      ...(p.oripathy?.blueprint ?? []),
      ...p.persistent.flatMap((v) => v.stash),
    ]),
  ]);
  const out: string[] = [];
  for (let i = 0; out.length < count; i++)
    if (!used.has(`${card}@${id}-${i}`)) out.push(`${card}@${id}-${i}`);
  return out;
}
function pickPiece(
  r: Run,
  b: Block,
  what: string,
  then: (slot: string, by: string) => Step | undefined,
): Outcome {
  const { api, state } = r.ctx;
  const sites = r.list(b.at);
  const whose = owner(r, b.whose) ?? "self";
  const options = ownPieces(r.env, b.piece, whose).flatMap((slot) => {
    const place = slot.slice(0, slot.lastIndexOf(":"));
    const { by, piece } = pieceAt(state, slot)!;
    if (sites && !sites.includes(place)) return [];
    if (by !== r.env.id && piece.safe?.(state, api.player(state, by)))
      return [];
    const step = then(slot, by);
    return step
      ? [api.option(slot, api.ownedSlotText(state, slot), [step], place)]
      : [];
  });
  if (!options.length) return;
  const source = r.source(b);
  api.decide(
    state,
    r.env.id,
    `${source ? `${source} · ` : ""}选择要${what}的${pieceKind(kindOf(r.env, b.piece))!.label}`,
    options,
    what === "移除" ? "remove" : "piece-move",
  );
  return "wait";
}
/** Blocks that are exactly one engine step. */
const DIRECT = new Set([
  "remove",
  "place",
  "shift",
  "upgrade",
  "trigger",
  "replace",
]);

/** How many of a printed resource or one of the scenario's own a player has. */
const holds = (r: Run, id: string, coin: string): number => {
  const p = r.ctx.api.player(r.ctx.state, id);
  return Object.hasOwn(p.wallet, coin)
    ? p.wallet[coin as Resource]
    : (p.goods?.[coin] ?? 0);
};
export const coinName = (r: Run, coin: string) =>
  goodOf(r.ctx.state, coin)?.name ?? RESOURCE_NAMES[coin as Resource] ?? coin;
function moveGood(r: Run, id: string, who: string[], n: number) {
  const { api, state } = r.ctx;
  for (const p of who) {
    const before = holds(r, p, id);
    changeGood(state, api.player(state, p), id, n);
    const moved = holds(r, p, id) - before;
    api.log(
      state,
      p,
      moved
        ? `${moved > 0 ? "获得" : "支付"} ${Math.abs(moved)} ${coinName(r, id)}`
        : `${coinName(r, id)}已经放满`,
    );
  }
}
/** The same effect as seen by somebody else at the table. */
const seen = (r: Run, id: string): Env => ({
  ...r.env,
  id,
  me: r.ctx.api.player(r.ctx.state, id),
});
const bidders = (r: Run, v: unknown) => [
  ...new Set(
    blank(v)
      ? (r.val("turnOrder") as string[])
      : asList(r.val(v)).map((id) => seatOf(r.env, id).id),
  ),
];

/** Puts one question to several players at once; their answers go on in `as`. */
export function askTogether(r: Run, b: Block): Step[] {
  const asked = bidders(r, b.who).map((id) => {
    const own = seen(r, id);
    const answers: {
      id: string;
      label: string;
      value: unknown;
      image?: string;
    }[] = [];
    (b.options as Choice[]).forEach((choice, index) => {
      const items = blank(choice.each)
        ? [undefined]
        : asList(value(choice.each, r.vars, own));
      const name = choice.as || "x";
      items.forEach((item, no) => {
        const vars = blank(choice.each)
          ? r.vars
          : { ...r.vars, [name]: item, [`${name}No`]: no };
        if (!blank(choice.when) && !value(choice.when, vars, own)) return;
        if (answers.length >= 200) throw new PackError("选项太多");
        const label = words(choice.label, vars, own) || String(item ?? index);
        const image = blank(choice.image)
          ? undefined
          : value(choice.image, vars, own);
        answers.push({
          id: blank(choice.each) ? String(index) : `${index}-${no}`,
          label,
          value: blank(choice.value)
            ? blank(choice.each)
              ? label
              : item
            : value(choice.value, vars, own),
          ...(image ? { image: String(image) } : {}),
        });
      });
    });
    return { id, title: words(b.title, r.vars, own), answers };
  });
  const as = String(b.as || "answers");
  return [
    r.task("together", r.env.id, {
      asked,
      title: r.text(b.title),
      as,
      then: r.ctx.step("answered", {
        ...r.resume(r.after()).data,
        as,
        asked,
        quiet: !!b.quiet,
      }),
    }),
  ];
}
/** Tells the table what everybody answered, then goes on. */
export function answered(ctx: FanContext) {
  const { as, asked, quiet, ...rest } = ctx.data;
  if (!quiet)
    for (const { id, title, answers } of asked as {
      id: string;
      title: string;
      answers: { label: string; value: unknown }[];
    }[]) {
      const found = answers.find((v) => v.value === rest.v[as][id]);
      if (found) ctx.api.log(ctx.state, id, `${title} → ${found.label}`);
    }
  ctx.api.prepend(ctx.state, [ctx.step("run", rest)]);
}

type Auction = {
  title: string;
  coin: string;
  min: number;
  step: number;
  pays: "winner" | "all" | "none";
  winner: string;
  price: string;
  /** Where the blocks for either ending are, with what comes after them. */
  won: Frame[];
  none: Frame[];
  /** Still in, the next to speak first. */
  in: string[];
  bids: Record<string, number>;
};
const LADDER = 120;
const bidsFrom = (low: number, have: number, step: number) =>
  Array.from(
    { length: Math.min(LADDER, Math.floor((have - low) / step) + 1) },
    (_, i) => low + i * step,
  );
export function startAuction(r: Run, b: Block): Step[] {
  const coin = String(b.coin || "cash");
  const ending = (field: string) => [
    ...(b[field]?.length ? [r.inside(field)] : []),
    ...r.after(),
  ];
  const sale: Auction = {
    title: r.text(b.title),
    coin,
    min: Math.max(1, r.num(b.min, 1)),
    step: Math.max(1, r.num(b.step, 1)),
    pays: b.pays || "winner",
    winner: String(b.winner || "winner"),
    price: String(b.price || "price"),
    won: ending("won"),
    none: ending("none"),
    in: bidders(r, b.who),
    bids: {},
  };
  const { f: _, ...rest } = r.resume([]).data as RunData;
  if (b.style === "open") return [r.ctx.step("raise", { ...rest, sale })];
  const title = `${sale.title} · 出价`;
  return [
    r.task("together", r.env.id, {
      title,
      as: "bids",
      then: r.ctx.step("bids", { ...rest, sale }),
      asked: sale.in.map((id) => ({
        id,
        title,
        look: "auction",
        answers: [
          { id: "0", label: "不出价", value: 0 },
          ...bidsFrom(sale.min, holds(r, id, coin), sale.step).map((n) => ({
            id: String(n),
            label: `出 ${n} ${coinName(r, coin)}`,
            value: n,
          })),
        ],
      })),
    }),
  ];
}
/** Every sealed bid is in. */
export function openBids(r: Run) {
  const sale = r.ctx.data.sale as Auction;
  const bids = r.vars.bids as Record<string, number>;
  delete r.vars.bids;
  for (const id of sale.in)
    r.ctx.api.log(
      r.ctx.state,
      id,
      bids[id]
        ? `${sale.title} · 出价 ${bids[id]} ${coinName(r, sale.coin)}`
        : `${sale.title} · 没有出价`,
    );
  knock(r, { ...sale, bids });
}
/** The next one still in raises the bid or leaves. */
export function raiseBid(r: Run) {
  const { api, state } = r.ctx;
  let sale = r.ctx.data.sale as Auction;
  const again = (next: Auction) => {
    const { f: _, ...rest } = r.resume([]).data as RunData;
    return r.ctx.step("raise", { ...rest, sale: next });
  };
  while (sale.in.length) {
    const [id, ...others] = sale.in;
    const high = Math.max(0, ...Object.values(sale.bids));
    // Everybody else has left the one with the highest bid.
    if (high && sale.bids[id] === high) break;
    const name = coinName(r, sale.coin);
    const open = bidsFrom(
      high ? high + sale.step : sale.min,
      holds(r, id, sale.coin),
      sale.step,
    );
    if (!open.length) {
      api.log(state, id, `${sale.title} · 出不起更高的价，退出`);
      sale = { ...sale, in: others };
      continue;
    }
    api.decide(
      state,
      id,
      `${sale.title} · ${
        high
          ? `现在 ${high} ${name}，${
              api.player(
                state,
                Object.keys(sale.bids).find((v) => sale.bids[v] === high)!,
              ).name
            }出的`
          : "还没人出价"
      }`,
      [
        api.option("0", high ? "放弃" : "不出价", [
          again({ ...sale, in: others }),
        ]),
        ...open.map((n) =>
          api.option(String(n), `出 ${n} ${name}`, [
            again({
              ...sale,
              in: [...others, id],
              bids: { ...sale.bids, [id]: n },
            }),
          ]),
        ),
      ],
      "auction",
    );
    return;
  }
  knock(r, sale);
}
function knock(r: Run, sale: Auction) {
  const { api, state } = r.ctx;
  const high = Math.max(0, ...Object.values(sale.bids));
  // The first in turn order wins between equal bids.
  const order = r.val("turnOrder") as string[];
  const winner = high ? order.find((id) => sale.bids[id] === high)! : null;
  const pays =
    sale.pays === "none"
      ? []
      : sale.pays === "all"
        ? order.filter((id) => sale.bids[id])
        : winner
          ? [winner]
          : [];
  api.log(
    state,
    winner,
    winner
      ? `${sale.title} · ${high} ${coinName(r, sale.coin)}拍下`
      : `${sale.title} · 没有人出价`,
  );
  const steps = pays.flatMap((id) => {
    const n = sale.bids[id];
    if (goodOf(state, sale.coin)) {
      moveGood(r, sale.coin, [id], -n);
      return [];
    }
    return [api.pay(id, { [sale.coin]: n })];
  });
  r.vars[sale.winner] = winner;
  r.vars[sale.price] = high;
  api.prepend(state, [...steps, r.resume(winner ? sale.won : sale.none)]);
}

const scaled = (v: Reward, n: number): Reward =>
  Object.fromEntries(Object.entries(v).map(([k, x]) => [k, (x ?? 0) * n]));
const amounts = (v: Reward) =>
  (Object.keys(RESOURCE_NAMES) as Resource[])
    .filter((k) => v[k])
    .map((k) => `${v[k]} ${k === "score" ? "分" : RESOURCE_NAMES[k]}`)
    .join("、") || "什么都不付";
const canGive = (api: FanContext["api"], p: Player, cost: Reward) =>
  api.canPay(p, cost) && p.wallet.score >= (cost.score ?? 0);
/** A role card somewhere before or in the hand of a player. */
type Held = { role: string; at: string; holder: string };
const ZONES: Record<string, string> = {
  hand: "手牌",
  discard: "弃牌",
  field: "留场",
  covered: "额外盖放",
  selected: "本回合盖放",
};
/** The cards an author means by a word such as 「手牌或弃牌」. */
function cardsIn(r: Run, id: string, from: string): Held[] {
  const { api, state } = r.ctx;
  const p = api.player(state, id);
  const some = (at: string, roles: string[], holder = id) =>
    [...new Set(roles)].map((role) => ({ role, at, holder }));
  const zones: Record<string, () => Held[]> = {
    hand: () => some("hand", p.hand),
    discard: () => some("discard", p.discard),
    field: () =>
      some(
        "field",
        p.persistent.map((v) => v.roleId),
      ),
    covered: () => some("covered", p.coveredFlows ?? []),
    selected: () => some("selected", p.selected ? [p.selected] : []),
    attached: () => {
      const own = ((r.root as ModuleDef).expert?.attached ?? []).map((name) =>
        String(r.val(`card('${name}')`)),
      );
      return some(
        "hand",
        r.ctx.player.hand.filter((v) => own.includes(v)),
        r.env.id,
      );
    },
  };
  return (
    {
      both: ["hand", "discard"],
      all: ["hand", "discard", "field"],
    }[from] ?? [from]
  ).flatMap((zone) => zones[zone]?.() ?? []);
}
/** Takes a card from where it lies; false if it is no longer there. */
function lift(p: Player, { role, at }: Held) {
  if (at === "hand") return drop(p.hand, role);
  if (at === "discard") return drop(p.discard, role);
  if (at === "covered") return drop((p.coveredFlows ??= []), role);
  if (at === "selected") {
    if (p.selected !== role) return false;
    p.selected = null;
    return true;
  }
  const i = p.persistent.findIndex((v) => v.roleId === role);
  if (i >= 0) p.persistent.splice(i, 1);
  return i >= 0;
}
const costs = (v: Reward) =>
  Object.values(v).some(Boolean) ? `支付 ${amounts(v)}，` : "";
/** Whom an extra card is covered for. */
export function coverTaker({ api, state, data, step }: FanContext) {
  const { id, takers, cost, must } = data;
  const next = (taker: string) => step("cover-pick", { ...data, taker });
  if (takers.length === 1) return api.prepend(state, [next(takers[0])]);
  api.decide(
    state,
    id,
    `${costs(cost)}给谁额外盖放一张角色牌？`,
    [
      ...takers.map((v: string) =>
        api.option(v, v === id ? "自己" : api.player(state, v).name, [next(v)]),
      ),
      ...(must ? [] : [api.option("no", "不盖放", [])]),
    ],
    "cover-role",
  );
}
export function coverPick({ api, state, data, step }: FanContext) {
  const { id, taker, roles, cost, must } = data;
  api.decide(
    state,
    id,
    `${costs(cost)}给${taker === id ? "自己" : api.player(state, taker).name}盖放哪张角色牌？`,
    [
      ...(roles as Held[]).map((v) =>
        api.option(
          `${v.at}:${v.role}`,
          `${ZONES[v.at]} · ${api.roleCard(v.role)!.name}`,
          [
            ...(costs(cost) ? [api.pay(id, cost)] : []),
            step("cover-at", { id, taker, ...v, single: data.single }),
          ],
          undefined,
          api.roleCard(v.role)!.image,
        ),
      ),
      ...(must ? [] : [api.option("no", "不盖放", [])]),
    ],
    "cover-role",
    true,
  );
}
export function coverAt({ api, state, data }: FanContext) {
  const { id, taker, role, holder } = data as Held & {
    id: string;
    taker: string;
  };
  if (!lift(api.player(state, holder), data as Held)) return;
  const p = api.player(state, taker);
  (p.coveredFlows ??= []).push(role);
  if (data.single) (p.singleCovered ??= []).push(role);
  api.log(state, id, `为${p.name}额外盖放了一张角色牌`);
  api.log(state, id, `盖放的是${api.roleCard(role)!.name}`, [id, taker]);
}
/** Which card and skill a player uses beside the ordinary ones. */
export function letRole({ api, state, data, step }: FanContext) {
  const { id, uses, cost, owner, must } = data;
  api.decide(
    state,
    id,
    `${costs(cost)}使用哪张角色牌的技能？`,
    [
      ...(uses as (Held & { sides: string[] })[]).map((v) =>
        api.option(
          `${v.at}:${v.role}:${v.sides.join("-")}`,
          `${ZONES[v.at]} · ${api.roleCard(v.role)!.name} · ${v.sides
            .map((x) => (x === "tactic" ? "计谋" : "策略"))
            .join("和")}`,
          [
            ...(costs(cost) ? [api.pay(id, cost)] : []),
            ...(costs(cost) && owner ? [api.gain(owner, cost)] : []),
            step("let-at", { ...v, id, stay: data.stay }),
          ],
          undefined,
          api.roleCard(v.role)!.image,
        ),
      ),
      ...(must ? [] : [api.option("no", "不使用", [])]),
    ],
    "let-role",
    true,
  );
}
export function letAt({ api, state, data, step }: FanContext) {
  const { id, role, holder, sides, stay } = data;
  // Off its place while it works, as when it is played.
  if (!stay && !lift(api.player(state, holder), data as Held)) return;
  api.prepend(state, [
    ...sides.map((side: string) =>
      api.task("fan-use-role", id, { role, side }),
    ),
    step("let-over", data),
  ]);
}
export function letOver({ api, state, data }: FanContext) {
  const { role, holder, stay, id } = data as Held & {
    stay?: boolean;
    id: string;
  };
  // Everybody has their own copy of the starting roles.
  const near = state.players.filter((p) => p.id === holder || p.id === id);
  const places = near.flatMap((p) =>
    (["hand", "discard", "covered", "selected", "field"] as const).filter(
      (at) =>
        at === "field"
          ? p.persistent.some((v) => v.roleId === role)
          : at === "covered"
            ? p.coveredFlows?.includes(role)
            : at === "selected"
              ? p.selected === role
              : p[at].includes(role),
    ),
  );
  const gone = near.some((p) => p.removed.includes(role));
  const p = api.player(state, holder);
  // Its own effect kept it on the table or took it out of the game.
  if (stay) {
    if (places.length > 1 || gone) lift(p, data as Held);
  } else if (!places.length && !gone) p.discard.push(role);
}
/** One player may turn some of what they have into something else. */
export function askExchange({ api, state, data }: FanContext) {
  const { from, to, most, must, id } = data as {
    from: Reward;
    to: Reward;
    most: number;
    must?: boolean;
    id: string;
  };
  const p = api.player(state, id);
  const can = (n: number) =>
    api.canPay(p, scaled(from, n)) && p.wallet.score >= (from.score ?? 0) * n;
  let last = 0;
  while (last < most && can(last + 1)) last++;
  if (!last) return;
  const swap = (n: number) => [
    api.pay(id, scaled(from, n)),
    api.gain(id, scaled(to, n)),
  ];
  if (must) return api.prepend(state, swap(last));
  api.decide(
    state,
    id,
    `是否把 ${amounts(from)} 换成 ${amounts(to)}${last > 1 ? `（最多 ${last} 次）` : ""}`,
    [
      ...Array.from({ length: last }, (_, i) =>
        api.option(
          String(i + 1),
          `支付 ${amounts(scaled(from, i + 1))}，获得 ${amounts(scaled(to, i + 1))}`,
          swap(i + 1),
        ),
      ),
      api.option("no", "不换", []),
    ],
    "conditional",
  );
}
type Dealt = { id: string; choice: Choice; vars: Scope };
/** Which way a deal goes, what is dealt in and how much of it, by its answer. */
const DEAL = /^(?:(buy|sell):)?(rock|ore|iron|prime):(\d+)$/;
/**
 * What a shop that keeps asking offers in all, so that its window can take
 * every resource at once. `rich` is what it would offer to a player with
 * plenty of everything: from that come the goods and their prices.
 */
function shopOffers(r: Run, kind: string, now: Dealt[], rich: Dealt[]) {
  const offers: TradeOffers = {};
  const deal = ({ id, choice, vars }: Dealt) => {
    const [, way, resource, n] = DEAL.exec(id) ?? [];
    const paid = (choice.then ?? [])
      .filter((v) => v.do === "pay" || v.do === "gain")
      .map((v) => (v.res?.cash ? Number(r.val(v.res.cash, vars)) : 0))
      .find((v) => v > 0);
    return resource && paid
      ? {
          resource: resource as Resource,
          sells: (way ?? (kind === "sell" ? "sell" : "buy")) === "sell",
          count: Number(n),
          price: paid / Number(n),
        }
      : undefined;
  };
  for (const v of rich.map(deal)) {
    if (!v) continue;
    const offer = (offers[v.resource] ??= {
      price: v.price,
      buy: false,
      sell: 0,
    });
    if (offer.price !== v.price) return undefined;
    if (!v.sells) offer.buy = true;
  }
  for (const v of now.map(deal))
    if (v?.sells && offers[v.resource])
      offers[v.resource]!.sell = Math.max(offers[v.resource]!.sell, v.count);
  return Object.keys(offers).length ? offers : undefined;
}
/** Works out a question's answers and asks it; false when there is nothing to choose. */
export function ask(r: Run, b: Block): boolean {
  const { api, state } = r.ctx;
  let options: Option[] = [];
  let dealt: Dealt[] = [];
  let used = new Set<string>();
  let useful = 0;
  const rest = r.after();
  const add = (list: Choice[], path: string, vars: Scope) =>
    list.forEach((choice, index) => {
      const items = blank(choice.each)
        ? [undefined]
        : asList(r.val(choice.each, vars));
      const name = choice.as || "x";
      items.forEach((item, no) => {
        const own = blank(choice.each)
          ? vars
          : { ...vars, [name]: item, [`${name}No`]: no };
        if (!r.yes(choice.when, own)) return;
        const here = `${path}.${index}`;
        if (choice.options) {
          add(choice.options, `${here}.options`, own);
          return;
        }
        let id = blank(choice.id)
          ? blank(choice.each)
            ? `${path.split(".options.").length > 1 ? here.split(".options.")[1] : index}`
            : typeof item === "object"
              ? `${index}-${no}`
              : String(item)
          : r.text(choice.id, own);
        while (used.has(id)) id += "+";
        used.add(id);
        if (!choice.idle) useful++;
        dealt.push({ id, choice, vars: own });
        if (options.length >= 400) throw new PackError("选项太多");
        const image = blank(choice.image)
          ? undefined
          : r.val(choice.image, own);
        const target = blank(choice.target)
          ? undefined
          : r.val(choice.target, own);
        options.push(
          api.option(
            id.slice(0, 120),
            r.text(choice.label, own) || id,
            [
              r.resume(
                choice.then?.length
                  ? [{ p: `${here}.then`, i: 0 }, ...rest]
                  : rest,
                own,
              ),
            ],
            target ? String(target) : undefined,
            image ? String(image) : undefined,
          ),
        );
      });
    });
  const { p, i } = r.frames[0];
  add(b.options ?? [], `${p}.${i}.options`, r.vars);
  if (!useful) return false;
  api.decide(
    state,
    r.who(b.who),
    r.text(b.title),
    options,
    blank(b.kind) ? "conditional" : String(b.kind),
    !!b.secret,
  );
  if (tracing())
    for (const [i, item] of dealt.entries())
      if (item.choice.idle) idleOption(options[i]);
  if (
    ["sell", "fan:buy", "fan:trade"].includes(b.kind) &&
    rest.some((f) => f.while)
  ) {
    const now = dealt;
    const buyer = api.player(state, r.who(b.who));
    const { wallet } = buyer;
    const fuel = r.env.fuel.left;
    [options, dealt, used] = [[], [], new Set()];
    buyer.wallet = { ...wallet, rock: 9, ore: 9, iron: 9, prime: 9, cash: 999 };
    try {
      add(b.options ?? [], `${p}.${i}.options`, r.vars);
      const offers = shopOffers(r, b.kind, now, dealt);
      if (offers) state.decision!.trade = offers;
    } catch {
      // Not a shop of the usual kind: its answers are given one by one.
    } finally {
      buyer.wallet = wallet;
      r.env.fuel.left = fuel;
    }
  }
  const count = b.exchange ? r.num(b.exchange.count) : 0;
  if (count > 0) {
    const amounts = r.res(b.exchange.rates);
    // Offered in the order the card lists them.
    const rates = Object.fromEntries(
      Object.keys(
        typeof b.exchange.rates === "object" ? b.exchange.rates : amounts,
      )
        .filter((k) => amounts[k as Resource])
        .map((k) => [k, amounts[k as Resource]!]),
    );
    state.decision!.exchange = {
      batch: {
        label: r.text(b.exchange.label),
        count,
        limits: Object.fromEntries(Object.keys(rates).map((k) => [k, count])),
        exchange: {
          unit: r.text(b.exchange.unit),
          rates,
          replaces: b.exchange.replaces ?? [],
        },
      },
      step: r.resume([{ p: `${p}.${i}.exchange.body`, i: 0 }, ...rest], {
        ...r.vars,
        rates,
      }),
    };
  }
  return true;
}
export const rewardWords = (v: unknown): string =>
  !v || typeof v !== "object"
    ? String(v ?? "")
    : Object.entries(v)
        .filter(([, n]) => n)
        .map(([k, n]) => `${n} ${RESOURCE_NAMES[k as "rock"] ?? k}`)
        .join("、");
