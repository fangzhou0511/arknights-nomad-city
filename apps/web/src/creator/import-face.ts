/**
 * Takes what an official card does and says over to a card of the author's
 * own, and leaves the name, the colours and the pictures as they are. What a
 * side of an entrepreneur cannot do without, such as blueprints of one's own,
 * is told beforehand and comes along if wanted.
 */
import type { Block } from "../../../../packages/rules/src/mods/blocks.ts";
import type { ModuleDef } from "../../../../packages/rules/src/mods/compile.ts";
import type { Ast } from "../../../../packages/rules/src/mods/formula.ts";
import type { CardPack } from "../../../../packages/rules/src/mods/pack.ts";
import type { CardTemplate } from "../../../../packages/shared/card-templates.ts";
import { clipBlocks, clipSkill, type BlockClip } from "./clip.ts";
import { dilemmaPath, ROUNDS, sideName, type SideOf } from "./dilemma.ts";
import { textPath } from "./follow-words.ts";
import { at, put } from "./model.ts";
import {
  dropSkill,
  mentionsOf,
  pasteSkill,
  isShared,
  skillsOf,
  takeSkill,
  type SkillData,
} from "./skills.ts";
import { print, read } from "./words.ts";

/** Something a side needs from its entrepreneur. */
export type Need = {
  key: string;
  label: string;
  /** What it is for. */
  why: string;
  /** The card has one already. */
  have: boolean;
};
const EXTRAS = ["zones", "parts", "formulas", "pieces"] as const;
const isRecord = (v: unknown): v is Record<string, any> =>
  !!v && typeof v === "object" && !Array.isArray(v);
const lit = (v: unknown): Ast => ["lit", v];
const known = (a: Ast, v: unknown) => a[0] === "lit" && a[1] === v;

/** Leaves out what a settled condition has decided. */
function fold(ast: Ast): Ast {
  switch (ast[0]) {
    case "un": {
      const v = fold(ast[2]);
      return ast[1] === "!" && v[0] === "lit" ? lit(!v[1]) : ["un", ast[1], v];
    }
    case "if": {
      const [c, a, b] = [fold(ast[1]), fold(ast[2]), fold(ast[3])];
      return c[0] === "lit" ? (c[1] ? a : b) : ["if", c, a, b];
    }
    case "bin": {
      const [op, a, b] = [ast[1], fold(ast[2]), fold(ast[3])];
      if (op === "&&") {
        if (known(a, false) || known(b, false)) return lit(false);
        if (known(a, true)) return b;
        if (known(b, true)) return a;
      }
      if (op === "||") {
        if (known(a, true) || known(b, true)) return lit(true);
        if (known(a, false)) return b;
        if (known(b, false)) return a;
      }
      if (op === "+" && known(a, 0)) return b;
      if ((op === "+" || op === "-") && known(b, 0)) return a;
      return ["bin", op, a, b];
    }
    case "list":
      return ["list", ast[1].map(fold)];
    case "rec":
      return ["rec", ast[1].map(([k, v]): [string, Ast] => [k, fold(v)])];
    case "get":
      return ["get", fold(ast[1]), ast[2]];
    case "call":
      return ["call", ast[1], ast[2].map(fold)];
    case "fn":
      return ["fn", ast[1], fold(ast[2])];
    default:
      return ast;
  }
}
/** Other sides of the official card never were chosen here. */
function turned(ast: Ast, from: SideOf, to: SideOf): Ast {
  const go = (v: Ast) => turned(v, from, to);
  const letter = (s: SideOf) => s.half.toUpperCase();
  if (ast[0] === "bin" && (ast[1] === "==" || ast[1] === "!=")) {
    const [, op, l, r] = ast;
    if (l[0] === "call" && l[1] === "side" && r[0] === "lit") {
      const here = known(l[2][0], from.round);
      const chosen: Ast = [
        "bin",
        "==",
        ["call", "side", [lit(to.round)]],
        lit(letter(to)),
      ];
      // `side(5) == 'A'` and `side(5) != null` both mean: this one is there.
      const yes = r[1] === null ? op === "!=" : op === "==";
      const mine = here && (r[1] === null || r[1] === letter(from));
      if (!mine) return lit(!yes);
      return yes ? chosen : ["bin", "!=", chosen[2] as Ast, chosen[3] as Ast];
    }
    // The round of a tactic, by its number.
    if (l[0] === "id" && l[1] === "r" && r[0] === "lit" && op === "==")
      return known(r, from.round)
        ? ["bin", "==", l, lit(to.round)]
        : lit(false);
  }
  switch (ast[0]) {
    case "un":
      return ["un", ast[1], go(ast[2])];
    case "if":
      return ["if", go(ast[1]), go(ast[2]), go(ast[3])];
    case "bin":
      return ["bin", ast[1], go(ast[2]), go(ast[3])];
    case "list":
      return print(ast) === "[1, 3, 5]"
        ? ["list", [lit(to.round)]]
        : ["list", ast[1].map(go)];
    case "rec":
      return ["rec", ast[1].map(([k, v]): [string, Ast] => [k, go(v)])];
    case "get":
      return ["get", go(ast[1]), ast[2]];
    case "call":
      return ["call", ast[1], ast[2].map(go)];
    case "fn":
      return ["fn", ast[1], go(ast[2])];
    default:
      return ast;
  }
}
/** Blocks that can never happen, and conditions that always hold, go. */
function tidied(v: unknown): unknown {
  if (Array.isArray(v))
    return v.map(tidied).filter((x) => {
      if (!isRecord(x)) return true;
      if (x.when === false || x.when === "false") return false;
      return !(
        x.do === "if" &&
        (x.if === false || x.if === "false") &&
        !x.else?.length
      );
    });
  if (!isRecord(v)) return v;
  return Object.fromEntries(
    Object.entries(v)
      .filter(([k, x]) => !(k === "when" && (x === true || x === "true")))
      .map(([k, x]) => [k, tidied(x)]),
  );
}
/** All formulas in something, for the new place. */
export function retarget<T>(value: T, from: SideOf, to: SideOf): T {
  const go = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(go);
    if (isRecord(v))
      return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, go(x)]));
    if (typeof v !== "string") return v;
    if (!/side\(|\br ==|\[1, 3, 5\]/.test(v))
      return v.replace(`第 ${from.round} 回合`, `第 ${to.round} 回合`);
    const ast = read(v);
    return ast ? print(fold(turned(ast, from, to))) : v;
  };
  return tidied(go(value)) as T;
}

const number = (v: string) => {
  const ast = read(v);
  const real = (a: Ast): boolean =>
    a[0] === "bin"
      ? /^[-+*/]$/.test(a[1])
      : a[0] === "if"
        ? real(a[2])
        : a[0] === "lit" && typeof a[1] === "number";
  return !!ast && real(ast);
};
/**
 * A thing of the card that several imported sides change, each in its way:
 * `mine` goes on as it is, and with the new side it is as `theirs` says.
 */
function joined(mine: any, theirs: any, bare: any, to: SideOf): unknown {
  const same = (a: unknown, b: unknown) =>
    JSON.stringify(a) === JSON.stringify(b);
  if (mine === undefined || same(mine, bare)) return theirs;
  if (same(mine, theirs) || same(theirs, bare)) return mine;
  const here = `side(${to.round}) == '${to.half.toUpperCase()}'`;
  if (typeof mine === "string" && typeof theirs === "string") {
    // Brought here before.
    if (mine.includes(here)) return mine;
    const text =
      number(mine) && number(theirs)
        ? `${mine} + (${here} ? ${theirs} - (${bare ?? 0}) : 0)`
        : `${here} ? ${theirs} : ${mine}`;
    const ast = read(text);
    return ast ? print(fold(ast)) : mine;
  }
  if (Array.isArray(mine) && Array.isArray(theirs)) {
    if (JSON.stringify(mine).includes(here)) return mine;
    return [{ do: "if", if: here, then: theirs, else: mine }];
  }
  if (isRecord(mine) && isRecord(theirs))
    return Object.fromEntries(
      [...new Set([...Object.keys(mine), ...Object.keys(theirs)])]
        .map((k) => [k, joined(mine[k], theirs[k], bare?.[k], to)] as const)
        .filter(([, v]) => v !== undefined),
    );
  return mine;
}
/** Everything the side speaks of, however far away. */
const companyOf = (card: ModuleDef, from: SideOf, more: unknown[] = []) => {
  const names = mentionsOf(card, from).flatMap((v) =>
    /^(formulas|parts|pieces)\./.test(v) ? [v.replace(/^\w+\./, "")] : [],
  );
  const skills = skillsOf(card, from).map((v) => takeSkill(card, from, v));
  return clipBlocks(EMPTY, card, [
    { do: "log", text: "", names, skills, more } as unknown as Block,
  ]);
};
const EMPTY = { images: {}, cards: [] } as unknown as CardPack;
/** Skills of the entrepreneur itself that this side only changes. */
const ownOf = (card: ModuleDef, from: SideOf) => {
  const names = new Set(
    mentionsOf(card, from).map((v) => v.replace(/^\w+\./, "")),
  );
  if (!names.size) return [];
  return skillsOf(card).filter((v) => {
    const clip = clipSkill(EMPTY, card, takeSkill(card, undefined, v));
    return (["formulas", "parts"] as const).some((k) =>
      Object.keys(clip[k] ?? {}).some((n) => names.has(n)),
    );
  });
};
const alike = (a: SkillData, b: SkillData) =>
  a.type === b.type && JSON.stringify(a.blocks) === JSON.stringify(b.blocks);

export function needsOf(
  def: ModuleDef,
  { card, name }: CardTemplate,
  from: SideOf,
): Need[] {
  const e = def.expert!;
  const theirs = card.expert!;
  const own = ownOf(card, from);
  const said = JSON.stringify(
    companyOf(
      card,
      from,
      own.map((v) => takeSkill(card, undefined, v)),
    ),
  );
  const out: Need[] = [];
  if (theirs.counter && /expertMarks/.test(said))
    out.push({
      key: "counter",
      label: `牌上的标记「${theirs.counter.label}」`,
      why: "这一面要获得或支付它",
      have: !!e.counter,
    });
  if (theirs.plans?.length && /"planMove"|"from":"plans"/.test(said))
    out.push({
      key: "plans",
      label: `自己的图纸 ${theirs.plans.reduce((n, v) => n + v.copies, 0)} 张`,
      why: "没有图纸，这一面的技能什么也做不了",
      have: !!e.plans?.length,
    });
  if (theirs.stack && /stacks|height\(/.test(said))
    out.push({
      key: "stack",
      label: "在已有的设施上叠建",
      why: "这一面按叠了几层来计分",
      have: !!e.stack,
    });
  const mine = skillsOf(def).map((v) => takeSkill(def, undefined, v));
  for (const v of own) {
    const data = takeSkill(card, undefined, v);
    out.push({
      key: `own:${v.tab}`,
      label: `${name}本身的技能：${v.name}`,
      why: "这一面只是改变它，没有它就看不出效果",
      have: mine.some((x) => alike(x, data)),
    });
  }
  return out;
}
/** What cannot be the same anywhere else. */
export const caveatOf = ({ id }: CardTemplate, from: SideOf) =>
  id === "agnes" && from.round === 5 && from.half === "b"
    ? "官方这一面收尾时能用前面几面的战术；导入后只会用到这一面自己的战术。"
    : undefined;
/** The names of pieces and the like that come along in any case. */
export function comesWith(def: ModuleDef, card: ModuleDef, from: SideOf) {
  const clip = companyOf(card, from);
  return Object.entries(clip.pieces ?? {}).flatMap(([k, v]) =>
    def.pieces?.[k] ? [] : [v.label],
  );
}

const placed = (
  def: ModuleDef,
  clip: Omit<BlockClip, "kind" | "blocks">,
  bare: Omit<BlockClip, "kind" | "blocks">,
  to: SideOf,
): ModuleDef => {
  const next: any = { ...def };
  for (const key of EXTRAS)
    for (const [name, v] of Object.entries(clip[key] ?? {}))
      next[key] = {
        ...next[key],
        [name]: joined(next[key]?.[name], v, (bare as any)[key]?.[name], to),
      };
  return next;
};
/** No side at all: what a formula is worth before anything is chosen. */
const NOWHERE = { round: 0, half: "a" } as SideOf;

/** One official side in the place of a side of this card. */
export function importSide(
  def: ModuleDef,
  to: SideOf,
  { card }: CardTemplate,
  from: SideOf,
  { needs, story }: { needs: ReadonlySet<string>; story?: boolean },
): ModuleDef {
  let next = def;
  // One after another, as their places move up.
  for (let n = 0; n < 60; n++) {
    const old = skillsOf(next, to).find((v) => v.type !== "now");
    if (!old) break;
    next = dropSkill(next, to, old);
  }
  next = dropSkill(next, to, skillsOf(next, to)[0]);
  const path = dilemmaPath(to.round);
  const S = to.half.toUpperCase() as "A" | "B";
  if (at(next, `${path}.face.order.${S}`))
    next = put(next, `${path}.face.order.${S}`, undefined);

  const own = ownOf(card, from).filter((v) => needs.has(`own:${v.tab}`));
  const company = companyOf(
    card,
    from,
    own.map((v) => takeSkill(card, undefined, v)),
  );
  next = placed(
    next,
    retarget(company, from, to),
    retarget(company, NOWHERE, to),
    to,
  );
  // Two ways to use one marker stay that.
  const shares =
    (card.expert!.actions ?? []).filter(
      (a) =>
        a.uses === from.round &&
        (!a.side || a.side === from.half.toUpperCase()) &&
        isShared(a),
    ).length > 1;
  for (const v of skillsOf(card, from)) {
    const data = retarget(takeSkill(card, from, v), from, to);
    if (shares && data.action && !data.bare) data.shares = true;
    if (v.type === "now" && !data.blocks?.length) continue;
    if (data.action)
      data.action.label = data.action.label
        .replace(/^[^·]{1,6} · /, "")
        .replace(/^战术 \d[AB] · /, "");
    next = pasteSkill(next, to, data).def;
  }
  const { counter, plans, stack } = card.expert!;
  const e = { ...next.expert! };
  if (needs.has("counter")) e.counter = structuredClone(counter);
  if (needs.has("plans")) e.plans = structuredClone(plans);
  if (needs.has("stack")) e.stack = structuredClone(stack);
  next = { ...next, expert: e };
  for (const v of own)
    next = pasteSkill(next, undefined, takeSkill(card, undefined, v)).def;

  const theirs = dilemmaPath(from.round);
  const F = from.half.toUpperCase() as "A" | "B";
  next = put(
    next,
    textPath(to),
    String(at(card, textPath(from))).replaceAll(
      `第 ${from.round} 回合`,
      `第 ${to.round} 回合`,
    ),
  );
  const face = `${path}.face.print`;
  next = put(next, `${face}.${to.half}`, undefined);
  next = put(
    next,
    `${face}.title${S}`,
    at(card, `${theirs}.face.print.title${F}`),
  );
  if (story)
    next = put(
      next,
      `${face}.story${S}`,
      at(card, `${theirs}.face.print.story${F}`),
    );
  const marks: string[] = (at(next, `${path}.marked`) ?? []).filter(
    (v: string) => v !== S,
  );
  if (at(card, `${theirs}.marked`)?.includes(F)) marks.push(S);
  return put(
    next,
    `${path}.marked`,
    marks.length ? marks.sort() : undefined,
  ) as ModuleDef;
}

/** What an official entrepreneur does whichever sides are chosen. */
export function importExpert(
  def: ModuleDef,
  { card }: CardTemplate,
): ModuleDef {
  let next = def;
  for (let n = 0; n < 60; n++) {
    const [old] = skillsOf(next);
    if (!old) break;
    next = dropSkill(next, undefined, old);
  }
  next = put(next, "expert.face.order.own", undefined);
  const own = skillsOf(card).map((v) => takeSkill(card, undefined, v));
  const company = retarget(
    clipBlocks(EMPTY, card, [{ do: "log", text: "", own } as unknown as Block]),
    NOWHERE,
    NOWHERE,
  );
  const { parts, formulas, pieces, zones } = company;
  next = placed(
    next,
    { parts, formulas, pieces, zones, sounds: {} },
    { sounds: {} },
    NOWHERE,
  );
  for (const v of own)
    next = pasteSkill(next, undefined, retarget(v, NOWHERE, NOWHERE)).def;
  const { counter, plans, stack } = structuredClone(card.expert!);
  const face = { ...next.expert!.face, sub: card.expert!.face?.sub };
  const { text: _, sub: __, ...print } = face.print ?? {};
  if (Object.keys(print).length) face.print = print;
  else delete face.print;
  return {
    ...next,
    note: card.note,
    expert: {
      ...next.expert!,
      face,
      ...(counter ? { counter } : {}),
      ...(plans ? { plans } : {}),
      ...(stack ? { stack } : {}),
    },
  };
}
/** What makes a card itself, whatever it does. */
const STAYS: Record<string, string[]> = {
  roles: ["id", "name", "image", "face", "skills", "extra"],
  facilities:
    "id name image face color cost cashCost points copies unique special".split(
      " ",
    ),
  patterns: ["id", "name", "image", "face", "level", "score", "shape"],
  company: ["id", "name", "image", "face"],
};
/** The effects and texts of an official card of another kind. */
export function importCard(
  def: ModuleDef,
  path: string,
  { card }: CardTemplate,
): ModuleDef {
  const list = path.split(".")[0];
  const from = list === "company" ? "company" : `${list}.0`;
  const mine = at(def, path);
  const theirs = at(card, from);
  const stays = STAYS[list];
  const keep = (v: Record<string, unknown>, own: boolean) =>
    Object.fromEntries(
      Object.entries(v).filter(([k]) => stays.includes(k) === own),
    );
  const clip = clipBlocks(EMPTY, card, [keep(theirs, false) as Block]);
  let next: any = { ...def };
  for (const key of EXTRAS)
    if (clip[key]) next[key] = { ...clip[key], ...next[key] };
  next = put(next, path, { ...keep(mine, true), ...clip.blocks[0] });
  // Cards it hands out, such as those of 缪尔赛思, come too.
  for (const key of ["roles", "facilities", "patterns"] as const) {
    const more = ((card[key] ?? []) as { id: string }[]).filter(
      (v, i) =>
        `${key}.${i}` !== from &&
        !(next[key] ?? []).some((x: { id: string }) => x.id === v.id),
    );
    if (more.length)
      next[key] = [...(next[key] ?? []), ...structuredClone(more)];
  }
  // A wording of the old text would hide the new one.
  const print = at(next, `${path}.face.print`);
  if (print) {
    const { sub, story } = print;
    const rest = { ...(sub ? { sub } : {}), ...(story ? { story } : {}) };
    next = put(
      next,
      `${path}.face.print`,
      Object.keys(rest).length ? rest : undefined,
    );
  }
  return next;
}
export const officialSides = ROUNDS.flatMap((round) =>
  (["a", "b"] as const).map((half) => ({
    round,
    half,
    label: sideName({ round, half }),
  })),
);
