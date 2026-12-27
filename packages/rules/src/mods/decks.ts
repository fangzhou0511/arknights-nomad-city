/** Custom piles are data only. The queue holds choices and resumes; card
 * effects run as the existing checked parts of the owning module. */
import type { Block, BlockDef, FieldDef, Run } from "./blocks.ts";
import type { ModuleDef } from "./compile.ts";
import type { Env } from "./library.ts";
import type { FanModule, FanContext } from "../fan/types.ts";
import type { Player, Step } from "../types.ts";
import { PackError } from "./formula.ts";
export type DeckCardDef = {
  id: string;
  name: string;
  text?: string;
  image?: string;
  copies: number;
  weight?: number;
  draw?: string;
  use?: string;
  discard?: string;
  uses?: number;
  after?: "discard" | "bottom" | "remove" | "keep";
};
export type DeckDef = {
  id: string;
  name: string;
  scope: "table" | "player";
  see: "all" | "self" | "hidden";
  order: "top" | "random" | "weighted";
  recycle?: boolean;
  cards: DeckCardDef[];
};
const prefix = ".custom-deck.";
const keyOf = (id: string) => prefix + id;
type Copy = {
  id: string;
  origin: string;
  serial: number;
  used: number;
  shown?: true;
};
type Pile = { stock: Copy[]; discard: Copy[] };
type Stored = { see: DeckDef["see"]; hand: Copy[]; pile?: Pile };
type Visible = {
  held: number;
  visible: { id: string; used: number; shown: boolean }[];
  left?: number;
  spent?: number;
};
const dataOf = (player: Player, module: string, id: string) =>
  player.fanState?.[module]?.[keyOf(id)] as Stored | undefined;
const visible = (copy: Copy, see: DeckDef["see"], own: boolean) =>
  copy.shown || see === "all" || (see === "self" && own);
const cardOf = (deck: DeckDef, id: string) =>
  deck.cards.find((c) => c.id === id)!;
const alias = (key: string) => key.slice(prefix.length);

export const deckFunctions = {
  deckCount: {
    label: "自己持有的自定义牌数量",
    use: "deckCount('牌堆编号')",
    run: (env: Env, id: unknown) =>
      dataOf(env.me, env.module, String(id))?.hand.length ?? 0,
  },
  deckHeld: {
    label: "自己持有的指定自定义牌数量（仅自己看得见的牌）",
    use: "deckHeld('牌堆编号', '牌编号')",
    run: (env: Env, id: unknown, card: unknown) => {
      const zone = dataOf(env.me, env.module, String(id));
      return (
        zone?.hand.filter((c) => c.id === card && visible(c, zone.see, true))
          .length ?? 0
      );
    },
  },
};

/** Redact unapplied order, discard identities, origin ids and unrevealed faces
 * even when the original pack isn't available in the current catalogue. */
export function deckView(
  module: FanModule | undefined,
  key: string,
  value: unknown,
  own: boolean,
): unknown {
  if (!key.startsWith(prefix)) return value;
  const deck = module?.decks?.find((d) => d.id === alias(key));
  const kept = value as Stored;
  if (!deck || !Array.isArray(kept?.hand)) return {};
  const view: Visible = {
    held: kept.hand.length,
    visible: kept.hand
      .filter((c) => visible(c, deck.see, own))
      .map((c) => ({ id: c.id, used: c.used, shown: !!c.shown })),
    ...(kept.pile
      ? { left: kept.pile.stock.length, spent: kept.pile.discard.length }
      : {}),
  };
  return view;
}
export function deckLabels(
  module: FanModule | undefined,
  notes: Record<string, unknown>,
): { label: string; value: string; note: string; items: unknown[] }[] {
  return (module?.decks ?? []).flatMap((deck) => {
    const key = keyOf(deck.id);
    const note = notes[key] as Visible | Stored | undefined;
    if (!note) return [];
    const view = (
      "hand" in note ? deckView(module, key, note, false) : note
    ) as Visible;
    if (!Array.isArray(view.visible)) return [];
    const details = view.visible.map((c) => {
      const card = cardOf(deck, c.id);
      if (!card) return "未知牌";
      const times =
        card.after === "keep"
          ? ""
          : card.uses && card.uses > 1
            ? "（还可用 " + (card.uses - c.used) + " 次）"
            : "";
      return (
        (c.shown ? "已展示 · " : "") +
        card.name +
        times +
        (card.text ? "　" + card.text : "")
      );
    });
    const unseen = view.held - details.length;
    if (unseen) details.push("暗牌 " + unseen + " 张");
    if (view.left !== undefined)
      details.unshift(
        (deck.scope === "table" ? "全桌" : "个人") +
          "牌堆剩 " +
          view.left +
          " 张，弃牌 " +
          view.spent +
          " 张",
      );
    return [
      {
        label: deck.name,
        value: "持有 " + view.held,
        note: details.join("\n"),
        items: [],
      },
    ];
  });
}

const deckField: FieldDef = { type: "name", label: "哪个牌堆", start: "" };
const itemField: FieldDef = {
  type: "name",
  label: "指定牌编号",
  optional: true,
  hint: "留空时由持牌人选择，检索时只展示牌种。",
};
const who: FieldDef = { type: "who", label: "哪位玩家", optional: true };
const commands = {
  deckDraw: "从牌堆抽牌",
  deckSearch: "检索一张牌",
  deckReveal: "展示持有的牌",
  deckGive: "交给另一位玩家",
  deckSwap: "与玩家交换牌",
  deckDiscard: "弃掉持有的牌",
  deckUse: "使用持有的牌",
  deckShuffle: "洗混剩余牌",
  deckRecycle: "弃牌洗回牌堆",
} as const;
type Command = keyof typeof commands;
type Request = {
  module: string;
  deck: string;
  op: Command;
  item?: string;
  other?: string;
  amount: number;
  auto?: boolean;
  optional?: boolean;
  depth: number;
  responding?: boolean;
  selected?: number;
  offered?: number;
  offerer?: string;
};
const optional: FieldDef = { type: "flag", label: "可以放弃", optional: true };
const auto: FieldDef = {
  type: "flag",
  label: "自动取首张符合的牌",
  optional: true,
};
const choose = { item: itemField, auto, optional };
function operation(
  op: Command,
  fields: Record<string, FieldDef>,
  say: string,
): BlockDef {
  return {
    label: commands[op],
    group: "记录",
    layer: 2,
    fields: { deck: deckField, ...fields },
    say,
    run: (r: Run, b: Block) => {
      const deck = (r.root as ModuleDef).decks?.find((d) => d.id === b.deck);
      if (!deck) throw new PackError("本卡没有这个牌堆");
      const depth = (r.data.n ?? 0) + 1;
      if (depth > 400) throw new PackError("牌堆效果循环太久，已停下");
      const exchange = op === "deckGive" || op === "deckSwap";
      const who = fields.who ? r.who(b.who) : r.ctx.id;
      if (exchange && who === r.ctx.id)
        throw new PackError("交牌或交换需要另一位玩家");
      const amount = op === "deckDraw" ? r.num(b.count, 1) : 1;
      if (amount < 0 || amount > 40) throw new PackError("一次请抽 0～40 张");
      if (!amount) return;
      const request: Request = {
        module: r.env.module,
        deck: deck.id,
        op,
        amount,
        depth,
        ...(exchange ? { other: who } : {}),
        ...(b.item ? { item: String(b.item) } : {}),
        ...(b.optional ? { optional: true } : {}),
        ...(b.auto ? { auto: true } : {}),
        ...(r.data.responding ? { responding: true } : {}),
      };
      return [
        {
          ...r.ctx.step("deck-act", request),
          actor: exchange ? r.ctx.id : who,
        },
      ];
    },
  };
}
export const deckBlocks: Record<string, BlockDef> = {
  deckDraw: operation(
    "deckDraw",
    { who, count: { type: "num", label: "张数", start: 1 } },
    "[who]从「[deck]」抽 [count] 张牌",
  ),
  deckSearch: operation(
    "deckSearch",
    { who, ...choose },
    "[who]在「[deck]」检索一张牌",
  ),
  deckReveal: operation("deckReveal", { ...choose }, "展示一张「[deck]」的牌"),
  deckGive: operation(
    "deckGive",
    { ...choose, who: { ...who, label: "给谁", optional: false } },
    "将一张「[deck]」的牌交给[who]",
  ),
  deckSwap: operation(
    "deckSwap",
    { ...choose, who: { ...who, label: "与谁交换", optional: false } },
    "与[who]交换一张「[deck]」的牌",
  ),
  deckDiscard: operation(
    "deckDiscard",
    { ...choose },
    "弃掉一张「[deck]」的牌",
  ),
  deckUse: operation("deckUse", { ...choose }, "使用一张「[deck]」的牌"),
  deckShuffle: operation("deckShuffle", { who }, "洗混「[deck]」牌堆"),
  deckRecycle: operation("deckRecycle", { who }, "将「[deck]」的弃牌洗回牌堆"),
};
function operate(
  ctx: FanContext,
  def: ModuleDef,
  picture: (s: string) => string,
) {
  const { id, api, state, player, step } = ctx;
  const req = ctx.data as Request;
  const { module, op } = req;
  const deck = def.decks?.find((d) => d.id === req.deck);
  if (!deck) return;
  const key = keyOf(deck.id);
  const zone = (p: Player): Stored => {
    const notes = ((p.fanState ??= {})[module] ??= {});
    return (notes[key] ??= { see: deck.see, hand: [] }) as Stored;
  };
  const pileOf = (owner: Player): Pile => {
    const p = deck.scope === "table" ? state.players[0] : owner;
    const data = zone(p);
    if (!data.pile) {
      let serial = 0;
      data.pile = {
        stock: deck.cards.flatMap((c) =>
          Array.from({ length: c.copies }, () => ({
            id: c.id,
            origin: p.id,
            serial: serial++,
            used: 0,
          })),
        ),
        discard: [],
      };
    }
    return data.pile;
  };
  const shuffle = (pile: Pile, includeDiscard: boolean) => {
    if (includeDiscard) pile.stock.push(...pile.discard.splice(0));
    for (let i = pile.stock.length - 1; i > 0; i--) {
      const j = Math.floor(api.random(state) * (i + 1));
      [pile.stock[i], pile.stock[j]] = [pile.stock[j], pile.stock[i]];
    }
  };
  const schedule = (part: string | undefined, param: number): Step[] =>
    part
      ? [
          step("run", {
            f: [{ p: "parts." + part, i: 0 }],
            v: { param },
            n: req.depth,
            ...(req.responding ? { responding: true } : {}),
          }),
        ]
      : [];
  const owner = zone(player);
  const pile = () => pileOf(player);
  if (op === "deckShuffle" || op === "deckRecycle") {
    shuffle(pile(), op === "deckRecycle");
    api.log(state, id, commands[op] + " · " + deck.name);
    return;
  }
  const draw = (index: number) => {
    const [copy] = pile().stock.splice(index, 1);
    if (!copy) return;
    owner.hand.push(copy);
    const card = cardOf(deck, copy.id);
    if (deck.see === "all")
      api.log(state, id, "从「" + deck.name + "」抽到「" + card.name + "」");
    else {
      api.log(state, id, "从「" + deck.name + "」抽了 1 张牌");
      if (deck.see === "self")
        api.log(state, id, "抽到「" + card.name + "」", [id]);
    }
    const more = schedule(card.draw, owner.hand.length);
    if (req.amount > 1)
      more.push(step("deck-act", { ...req, amount: req.amount - 1 }));
    if (more.length) api.prepend(state, more);
  };
  const noChoice = (what: string) =>
    api.log(state, id, "「" + deck.name + "」" + what, [id]);
  if (op === "deckDraw") {
    const source = pile();
    if (!source.stock.length && deck.recycle && source.discard.length)
      shuffle(source, true);
    if (!source.stock.length) return noChoice("已经抽空");
    let index = 0;
    if (deck.order === "random")
      index = Math.floor(api.random(state) * source.stock.length);
    if (deck.order === "weighted") {
      const weights = source.stock.map((c) => cardOf(deck, c.id).weight ?? 1);
      let ticket = Math.floor(
        api.random(state) * weights.reduce((a, b) => a + b, 0),
      );
      while (index < weights.length - 1 && ticket >= weights[index])
        ticket -= weights[index++];
    }
    draw(index);
    return;
  }
  if (
    req.other &&
    op === "deckSwap" &&
    !zone(api.player(state, req.other)).hand.length
  )
    return noChoice("对方没有可交换的牌");
  const search = op === "deckSearch";
  const source = search ? pile().stock : owner.hand;
  const available = source
    .map((c, index) => ({ c, index }))
    .filter(
      ({ c }) =>
        (!req.item || c.id === req.item) &&
        (op !== "deckReveal" || !(c.shown || deck.see === "all")),
    );
  if (!available.length) return noChoice("没有符合条件的牌");
  // Search choices use definition order. Hand choices only expose the face to
  // its holder when the deck permits it. Option ids never include card ids.
  const choices = search
    ? deck.cards.flatMap((card) => {
        const first = available.find(({ c }) => c.id === card.id);
        return first ? [first] : [];
      })
    : available;
  let selected = req.selected;
  if (search && deck.see === "hidden" && !req.item)
    return noChoice("全暗检索需要指定牌编号");
  if (
    selected === undefined &&
    (req.auto || (choices.length === 1 && !req.optional))
  )
    selected = choices[0].index;
  if (selected === undefined) {
    const opts = choices.map(({ c, index }, i) => {
      const card = cardOf(deck, c.id);
      const canSee = search
        ? deck.see !== "hidden"
        : visible(c, deck.see, true);
      const remaining =
        card.after !== "keep" && card.uses && card.uses > 1
          ? " · 余 " + (card.uses - c.used) + " 次"
          : "";
      return api.option(
        "deck-" + i,
        canSee
          ? card.name + remaining + (card.text ? " · " + card.text : "")
          : "暗牌 " + (index + 1),
        [step("deck-act", { ...req, selected: index })],
        undefined,
        canSee && card.image ? picture(card.image) : undefined,
      );
    });
    if (req.optional) opts.push(api.option("deck-pass", "放弃", []));
    api.decide(
      state,
      id,
      commands[op] + " · " + deck.name,
      opts,
      "conditional",
      true,
    );
    return;
  }
  const chosen = choices.find((v) => v.index === selected);
  if (!chosen) return;
  if (search) return draw(selected);
  const { c: copy } = chosen;
  const card = cardOf(deck, copy.id);
  if (op === "deckReveal") {
    copy.shown = true;
    api.log(
      state,
      id,
      "展示「" +
        deck.name +
        "」中的「" +
        card.name +
        "」" +
        (card.text ? " · " + card.text : ""),
    );
    return;
  }
  if (op === "deckGive" && req.other) {
    const receiver = api.player(state, req.other);
    const target = zone(receiver);
    owner.hand.splice(selected, 1);
    target.hand.push(copy);
    api.log(state, id, "将「" + deck.name + "」的一张牌交给" + receiver.name);
    return;
  }
  if (op === "deckSwap") {
    if (req.other) {
      // Reserve by index only. Nobody loses a card if the second player passes.
      const next: Request = {
        module,
        deck: req.deck,
        op,
        amount: 1,
        depth: req.depth,
        offered: selected,
        offerer: id,
        ...(req.optional ? { optional: true } : {}),
        ...(req.auto ? { auto: true } : {}),
      };
      api.prepend(state, [{ ...step("deck-act", next), actor: req.other }]);
      return;
    }
    if (req.offered === undefined || !req.offerer) return;
    const original = api.player(state, req.offerer);
    const offered = zone(original).hand;
    if (!offered[req.offered]) return;
    owner.hand[selected] = offered[req.offered];
    offered[req.offered] = copy;
    api.log(
      state,
      id,
      "与" + original.name + "交换了一张「" + deck.name + "」的牌",
    );
    return;
  }
  const type = op === "deckUse" ? "使用" : "弃置";
  const shown = deck.see === "all" || copy.shown;
  api.log(
    state,
    id,
    type +
      "「" +
      deck.name +
      "」" +
      (shown ? "中的「" + card.name + "」" : "的一张牌"),
  );
  const steps: Step[] = [];
  let after: DeckCardDef["after"] = "discard";
  if (op === "deckUse") {
    copy.used++;
    steps.push(...schedule(card.use, copy.used));
    after = copy.used < (card.uses ?? 1) ? "keep" : (card.after ?? "discard");
  }
  if (after !== "keep") {
    owner.hand.splice(selected, 1);
    if (after !== "remove") {
      const origin = pileOf(api.player(state, copy.origin));
      copy.used = 0;
      delete copy.shown;
      if (after === "bottom") origin.stock.push(copy);
      else {
        origin.discard.push(copy);
        steps.push(...schedule(card.discard, origin.discard.length));
      }
    }
  }
  if (steps.length) api.prepend(state, steps);
}
export function deckSteps(
  def: ModuleDef,
  picture: (s: string) => string = (s) => s,
): NonNullable<FanModule["steps"]> {
  return { "deck-act": (ctx) => operate(ctx, def, picture) };
}
type Say = (at: string, text: string) => void;
const isObject = (v: unknown): v is Record<string, any> =>
  !!v && typeof v === "object" && !Array.isArray(v);
const valid = (s: unknown) =>
  typeof s === "string" &&
  /^[\p{L}\p{N}_-]{1,24}$/u.test(s) &&
  s !== "__proto__";
const integer = (v: number, max: number) =>
  Number.isSafeInteger(v) && v >= 1 && v <= max;
export function checkDecks(
  def: ModuleDef,
  base: string,
  say: Say,
  picture?: (v: unknown, at: string) => void,
) {
  const definitions = new Map<string, Set<string>>();
  const fail = (at: string, text: string) => say(base + "." + at, text);
  const keys = (o: Record<string, unknown>, list: string[], at: string) => {
    for (const key of Object.keys(o))
      if (!list.includes(key)) fail(at, "牌堆不支持字段「" + key + "」");
  };
  if (def.decks !== undefined) {
    if (!Array.isArray(def.decks) || def.decks.length > 8)
      return fail("decks", "每张卡最多定义 8 个牌堆");
    def.decks.forEach((d, i) => {
      const at = "decks." + i;
      if (!isObject(d)) return fail(at, "牌堆定义不完整");
      keys(d, ["id", "name", "scope", "see", "order", "recycle", "cards"], at);
      if (!valid(d.id) || definitions.has(d.id))
        return fail(
          at + ".id",
          "牌堆编号需要 1～24 个文字、数字、下划线或短横线，不能重复",
        );
      if (typeof d.name !== "string" || !d.name.trim() || d.name.length > 24)
        fail(at + ".name", "请填写 1～24 字牌堆名称");
      if (
        !["table", "player"].includes(d.scope) ||
        !["all", "self", "hidden"].includes(d.see) ||
        !["top", "random", "weighted"].includes(d.order)
      )
        fail(at, "请检查归属、可见范围和抽取方式");
      if (d.recycle !== undefined && typeof d.recycle !== "boolean")
        fail(at + ".recycle", "自动回收需要开关值");
      const ids = new Set<string>();
      definitions.set(d.id, ids);
      if (!Array.isArray(d.cards) || !d.cards.length || d.cards.length > 60)
        return fail(at + ".cards", "每个牌堆需要 1～60 张牌");
      let total = 0;
      d.cards.forEach((c, j) => {
        const there = at + ".cards." + j;
        if (!isObject(c)) return fail(there, "牌的内容不完整");
        keys(
          c,
          [
            "id",
            "name",
            "text",
            "image",
            "copies",
            "weight",
            "draw",
            "use",
            "discard",
            "uses",
            "after",
          ],
          there,
        );
        if (!valid(c.id) || ids.has(c.id))
          fail(there + ".id", "请填写不重复的牌编号，最多 24 字");
        ids.add(c.id);
        if (typeof c.name !== "string" || !c.name.trim() || c.name.length > 24)
          fail(there + ".name", "请填写 1～24 字牌名");
        if (
          c.text !== undefined &&
          (typeof c.text !== "string" || c.text.length > 140)
        )
          fail(there + ".text", "牌面说明最多 140 字");
        if (c.image !== undefined)
          picture?.(c.image, base + "." + there + ".image");
        if (!integer(c.copies, 60)) fail(there + ".copies", "每种牌 1～60 张");
        else total += c.copies;
        if (c.weight !== undefined && !integer(c.weight, 999))
          fail(there + ".weight", "每张权重应为 1～999");
        if (c.uses !== undefined && !integer(c.uses, 99))
          fail(there + ".uses", "可用次数应为 1～99");
        if (
          c.after !== undefined &&
          !["discard", "bottom", "remove", "keep"].includes(c.after)
        )
          fail(there + ".after", "请选择用完后放在哪里");
        for (const k of ["draw", "use", "discard"] as const) {
          const name = c[k];
          if (
            name !== undefined &&
            (typeof name !== "string" || !Object.hasOwn(def.parts ?? {}, name))
          )
            fail(there + "." + k, "请指定本卡已经写好的段落");
        }
      });
      if (total > 60) fail(at + ".cards", "一堆连同重复牌最多 60 张");
    });
  }
  function visit(value: unknown, path: string, depth: number) {
    if (!value || typeof value !== "object" || depth > 80) return;
    if (
      isObject(value) &&
      typeof value.do === "string" &&
      Object.hasOwn(deckBlocks, value.do)
    ) {
      const ids = definitions.get(value.deck);
      if (!ids) fail(path + ".deck", "请先在这张卡里建立并选定牌堆");
      else if (value.item && !ids.has(value.item))
        fail(path + ".item", "这个牌堆里没有该编号的牌");
      if (
        value.do === "deckSearch" &&
        !value.item &&
        def.decks?.some((d) => d?.id === value.deck && d?.see === "hidden")
      )
        fail(path + ".item", "全暗牌堆需要指定检索的牌编号");
      if (
        value.do === "deckDraw" &&
        typeof value.count === "number" &&
        (!Number.isInteger(value.count) || value.count < 0 || value.count > 40)
      )
        fail(path + ".count", "一次请抽 0～40 张");
    }
    for (const [key, child] of Object.entries(value))
      visit(child, path ? path + "." + key : key, depth + 1);
  }
  visit(def, "", 0);
}
